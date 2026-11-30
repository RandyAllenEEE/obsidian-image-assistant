import { App } from "obsidian";
import { OCRProvider, OCRSettings } from "../OCRSettings";
import { fetchWithTimeout, readResponseTextWithLimit } from "../../utils/NetworkRequestUtils";
import { createOcrImagePayload } from "./ImagePayload";

type TokenLimitParameter = "max_tokens" | "max_completion_tokens";

/**
 * AI Model Converter - LLM Provider
 */
export class AIModelConverter implements OCRProvider {
    private static lastAcceptedTokenLimit?: { endpoint: string; model: string; parameter: TokenLimitParameter };
    private isMultiline: boolean;
    private settings: OCRSettings;
    private promptType: "latex" | "markdown";
    private app: App;

    constructor(app: App, isMultiline: boolean, settings: OCRSettings, promptType: "latex" | "markdown") {
        this.app = app;
        this.isMultiline = isMultiline;
        this.settings = settings;
        this.promptType = promptType;
    }

    private async getSecret(secretId?: string): Promise<string | null> {
        const secretStorage = (this.app as any).secretStorage;
        if (!secretStorage || !secretId) return null;

        const value = await secretStorage.getSecret(secretId);
        return typeof value === "string" && value.length > 0 ? value : null;
    }

    async sendRequest(image: Uint8Array): Promise<string> {
        const imagePayload = await createOcrImagePayload(image);
        // Convert Uint8Array to base64 string
        const base64Image = Buffer.from(imagePayload.data).toString('base64');

        // Select appropriate prompt based on prompt type
        let prompt;
        if (this.promptType === "latex") {
            prompt = this.settings.aiModel.prompts.latex;
        } else {
            prompt = this.settings.aiModel.prompts.markdown;
        }

        // Retrieve API Key using linked ID in settings
        const apiKey = await this.getSecret(this.settings.aiModel.apiKeySecretId);

        if (this.settings.aiModel.providerType === "ollama") {
            // Ollama Native API Payload
            const payload = {
                model: this.settings.aiModel.model,
                messages: [
                    {
                        role: "user",
                        content: prompt,
                        images: [base64Image]
                    }
                ],
                stream: false
            };

            const response = await fetchWithTimeout(this.settings.aiModel.endpoint, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(payload)
            });

            if (!response.ok) {
                throw this.requestError("Ollama", response.status, await this.readErrorBody(response));
            }

            const data = await this.readJsonObject(response, "Ollama");
            // Ollama /api/chat returns 'message': { 'content': ... }
            const message = data.message;
            const result = this.isRecord(message) && typeof message.content === "string"
                ? message.content.trim()
                : "";
            if (!result) throw new Error("Ollama returned empty content");

            return this.processResult(result);
        }

        const { endpoint, model, maxTokens } = this.settings.aiModel;

        const payload = {
            model,
            messages: [
                {
                    role: "user",
                    content: [
                        {
                            type: "text",
                            text: prompt
                        },
                        {
                            type: "image_url",
                            image_url: {
                                url: `data:${imagePayload.mimeType};base64,${base64Image}`
                            }
                        }
                    ]
                }
            ]
        };

        const headers: Record<string, string> = {
            "Content-Type": "application/json"
        };
        if (apiKey) {
            headers["Authorization"] = `Bearer ${apiKey}`;
        }

        const send = (parameter: TokenLimitParameter) => fetchWithTimeout(endpoint, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({ ...payload, [parameter]: maxTokens })
        });

        const initialParameter = this.preferredTokenLimit(endpoint, model);
        let parameter = initialParameter;
        let response = await send(parameter);
        if (response.status === 400) {
            const detail = await this.readErrorBody(response);
            if (!this.rejectsTokenLimit(detail, parameter)) {
                throw this.requestError("AI model", response.status, detail);
            }
            parameter = parameter === "max_tokens" ? "max_completion_tokens" : "max_tokens";
            response = await send(parameter);
        }
        if (!response.ok) {
            throw this.requestError("AI model", response.status, await this.readErrorBody(response));
        }

        const data = await this.readJsonObject(response, "AI model");
        const choices = data.choices;
        if (!Array.isArray(choices) || choices.length === 0 || !this.isRecord(choices[0])) {
            throw new Error("AI model returned no choices");
        }
        const message = choices[0].message;
        const result = this.isRecord(message) && typeof message.content === "string"
            ? message.content.trim()
            : "";
        if (!result) throw new Error("AI model returned empty content");

        if (parameter !== initialParameter) {
            AIModelConverter.lastAcceptedTokenLimit = { endpoint, model, parameter };
        }
        return this.processResult(result);
    }

    private preferredTokenLimit(endpoint: string, model: string): TokenLimitParameter {
        const lastAccepted = AIModelConverter.lastAcceptedTokenLimit;
        if (lastAccepted?.endpoint === endpoint && lastAccepted.model === model) {
            return lastAccepted.parameter;
        }
        try {
            if (new URL(endpoint).origin === "https://api.openai.com") return "max_completion_tokens";
        } catch {
            // Leave endpoint validation to the request transport.
        }
        return "max_tokens";
    }

    private rejectsTokenLimit(body: string, parameter: TokenLimitParameter): boolean {
        let message = body;
        try {
            const data: unknown = JSON.parse(body);
            if (!this.isRecord(data) || !this.isRecord(data.error)) return false;
            const { code, param, message: errorMessage } = data.error;
            if (typeof param === "string" && param !== parameter) return false;
            if (param === parameter && (code === "unsupported_parameter" || code === "unknown_parameter")) {
                return true;
            }
            if (typeof errorMessage !== "string") return false;
            message = errorMessage;
        } catch {
            // Some compatible endpoints report request validation errors as plain text.
        }
        const rejected = /^\s*(?:(?:unsupported|unknown|unrecognized)\s+(?:request\s+)?parameter|unrecognized request argument supplied)\s*:?\s*["'`]?([a-z_][\w.]*)\b/i.exec(message);
        return rejected?.[1]?.toLowerCase() === parameter;
    }

    private async readJsonObject(response: Response, provider: string): Promise<Record<string, unknown>> {
        let data: unknown;
        try {
            data = JSON.parse(await readResponseTextWithLimit(response));
        } catch {
            throw new Error(`${provider} returned malformed JSON`);
        }
        if (!this.isRecord(data)) throw new Error(`${provider} returned an invalid response`);
        return data;
    }

    private async readErrorBody(response: Response): Promise<string> {
        try {
            return (await readResponseTextWithLimit(response, 16 * 1024)).trim();
        } catch {
            return "";
        }
    }

    private requestError(provider: string, status: number, detail: string): Error {
        const suffix = detail ? `: ${detail.slice(0, 300)}` : "";
        return new Error(`${provider} request failed with status ${status}${suffix}`);
    }

    private isRecord(value: unknown): value is Record<string, unknown> {
        return typeof value === "object" && value !== null && !Array.isArray(value);
    }

    private processResult(result: string): string {
        // Data cleaning (prevent LLM from outputting $ or $$)
        // Remove possible markdown code blocks ```latex ... ```
        result = result.replace(/^```(latex)?|```$/g, '').trim();
        // Remove leading/trailing $ or $$
        if (result.startsWith('$$') && result.endsWith('$$')) {
            result = result.slice(2, -2).trim();
        } else if (result.startsWith('$') && result.endsWith('$')) {
            result = result.slice(1, -1).trim();
        }

        // Wrap based on user command mode
        if (this.promptType === "markdown") {
            return result; // Markdown mode doesn't wrap
        }

        if (this.isMultiline) {
            // Multiline mode: Use $$ to wrap, and handle multiline line break logic
            if (result.includes("\\\\") && !result.includes("\\begin{")) {
                // If contains line breaks and no environment wrapping, add gather environment
                return `$$\\begin{gather}\n${result}\n\\end{gather}$$`;
            }
            return `$$\n${result}\n$$`;
        } else {
            // Single line mode: Use $ to wrap
            return `$${result}$`;
        }
    }
}
