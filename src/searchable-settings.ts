import { reportApplyError } from "./utils/settings/lifecycle";
import { type App, type Plugin, PluginSettingTab, Setting } from "obsidian";

// The runtime checks below keep older Obsidian versions on the existing display() path.
export type Control =
	| { type: "toggle" }
	| { type: "text" | "textarea"; placeholder?: string; rows?: number }
	| { type: "number"; placeholder?: string; min?: number; max?: number }
	| { type: "dropdown"; options: Record<string, string> }
	| { type: "slider"; min: number; max: number; step: number };

type Field = {
	name: string;
	desc?: string;
	aliases?: string[];
	id: string;
	visible?: () => boolean;
	searchable?: () => boolean;
} & ({ control: Control & { key: string } } | { render: (setting: Setting) => void });
type Group = { type: "group"; id: string; heading?: string; cls?: string; items: Field[] };
type Page = { type: "page"; id: string; name: string; items: Item[] };
type Item = Field | Group | Page;
type Binding = { path?: string; read: () => unknown; write: (value: unknown) => void | Promise<void> };
type Words = (key: string) => string;
export type Value<C> = C extends { type: "toggle" }
	? boolean
	: C extends { type: "number" | "slider" }
	? number
	: string;

export class Fields {
	constructor(
		private readonly tree: SettingsTree,
		private readonly path: string,
		private readonly items: Field[],
		private readonly parent: Item[]
	) {}

	section(key: string, heading = true): Fields {
		return this.tree.group(this.parent, this.path + "/" + key, heading ? key : undefined);
	}

	onHide(cleanup: () => void): void {
		this.tree.cleanup.add(cleanup);
	}
	private label(key: string, desc?: string, aliases: string[] = []) {
		const name = this.tree.local(key);
		const words = [this.tree.english(key), ...aliases].filter((word) => word && word !== name);
		return {
			id: this.path + "/" + key,
			name,
			desc: desc ? this.tree.local(desc) : undefined,
			aliases: Array.from(new Set(words))
		};
	}

	field<C extends Control>(
		key: string,
		desc: string | undefined,
		control: C,
		read: () => Value<C>,
		write: (value: Value<C>) => void | Promise<void>,
		aliases?: string[],
		visible?: () => boolean,
		path?: string
	): void {
		const label = this.label(key, desc, aliases);
		const id = label.id;
		this.tree.bind(id, { path, read, write: (value) => write(value as Value<C>) });
		this.items.push({ ...label, control: { ...control, key: id }, visible, searchable: visible });
	}

	custom(
		key: string,
		desc: string | undefined,
		render: (setting: Setting) => void,
		aliases?: string[],
		visible?: () => boolean
	): void {
		// Obsidian treats a renderer's return value as a disposer. Fluent Setting methods return the row.
		this.items.push({
			...this.label(key, desc, aliases),
			render(row) {
				render(row);
			},
			visible,
			searchable: visible
		});
	}
}

export class SettingsTree {
	readonly cleanup = new Set<() => void>();
	readonly items: Item[] = [];
	readonly bindings = new Map<string, Binding>();

	constructor(readonly local: Words, readonly english: Words) {}

	bind(key: string, binding: Binding): void {
		if (this.bindings.has(key)) throw new Error("Duplicate settings control: " + key);
		this.bindings.set(key, binding);
	}

	page(key: string, parent = this.items): Item[] {
		const items: Item[] = [];
		parent.push({ type: "page", id: key, name: this.local(key), items });
		return items;
	}

	group(parent: Item[], id: string, heading?: string, cls?: string): Fields {
		const items: Field[] = [];
		parent.push({ type: "group", id, heading: heading && this.local(heading), cls, items });
		return new Fields(this, id, items, parent);
	}
}

export abstract class SearchableTab extends PluginSettingTab {
	private readonly writer?: { flush(): Promise<void>; isClosed(): boolean };
	constructor(app: App, owner: Plugin) {
		super(app, owner);
		this.writer = (
			owner as Plugin & { settingsWriter?: { flush(): Promise<void>; isClosed(): boolean } }
		).settingsWriter;
	}
	private tree?: SettingsTree;

	protected abstract defineSettings(): SettingsTree;

	hide(): void {
		this.tree?.cleanup.forEach((cleanup) => cleanup());
		void this.writer?.flush().catch(reportApplyError);
		super.hide();
	}

	getSettingDefinitions(): Item[] {
		const api = PluginSettingTab.prototype as unknown as {
			getSettingDefinitions?: unknown;
			update?: unknown;
			refreshDomState?: unknown;
		};
		if (
			typeof api.getSettingDefinitions !== "function" ||
			typeof api.update !== "function" ||
			typeof api.refreshDomState !== "function"
		)
			return [];
		this.tree = this.defineSettings();
		return this.tree.items;
	}

	getControlValue(key: string): unknown {
		return this.tree?.bindings.get(key)?.read();
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		const binding = this.tree?.bindings.get(key);
		if (this.writer?.isClosed() || !binding || Object.is(binding.read(), value)) return;
		try {
			await binding.write(value);
		} catch (error) {
			reportApplyError(error);
		}
	}

	protected refreshSettings(structure = true): void {
		if (!this.tree) {
			this.display();
			return;
		}
		const api = this as unknown as { update(): void; refreshDomState(): void };
		if (structure) api.update();
		else api.refreshDomState();
	}
}
