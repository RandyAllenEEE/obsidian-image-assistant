import { PerspectiveEditor } from "./PerspectiveEditor";
import { cropPixels, rotatedSize } from "./PerspectiveGeometry";
import { ImageEditSave } from "./ImageEditSave";
import type { ImageViewContext } from "./contextMenu/utils/ImageViewContextResolver";
import { SliderComponent, TextComponent, ButtonComponent, App, Component, Modal, Notice, TFile } from 'obsidian';
import { t } from '../lang/helpers';
import {
	finalizeCanvasImageOutput,
	getCanvasIntermediateMime
} from '../utils/CanvasImageOutput';
import { getErrorMessage } from '../utils/ErrorUtils';
import type ImageConverterPlugin from '../main';
import { ImageResourceRefreshService } from '../utils/ImageResourceRefreshService';
import { ModalCommitGuard } from '../utils/ModalCommitGuard';
import {
	captureImageFileRevision,
	type ImageFileRevision
} from '../utils/ImageFileRevision';
import { ImageEditCommitService } from '../utils/ImageEditCommitService';
import { isProtectedDrawingFile } from '../drawing/DrawingFileSemantics';
import {
	CanvasEditCapabilityService,
	type CanvasEditCapability
} from '../utils/CanvasEditCapability';


type SupportedImageFormat = 'jpeg' | 'png' | 'webp' | 'avif';

export class Crop extends Modal {
	private componentContainer = new Component();
	private openVersion = 0;
	private readonly commitGuard = new ModalCommitGuard();
	private readonly editSave?: ImageEditSave;
	private readonly commitService: ImageEditCommitService;

	private readonly MODAL_PADDING = 16;
	private readonly HEADER_HEIGHT = 60;
	private readonly FOOTER_HEIGHT = 60;
	private readonly ASPECT_RATIO_HEIGHT = 80;

	// Calculate total chrome height (all UI elements except image)
	private readonly CHROME_HEIGHT = this.HEADER_HEIGHT + this.FOOTER_HEIGHT + this.ASPECT_RATIO_HEIGHT;

	// Minimum dimensions
	private readonly MIN_WIDTH = 320;
	private readonly MIN_HEIGHT = 400;

	private readonly STATIC_DESKTOP_WIDTH_RATIO = 0.9; // 80% of window width
	private readonly STATIC_DESKTOP_HEIGHT_RATIO = 0.9; // 80% of window height


	private imageFile: TFile;
	private originalArrayBuffer: ArrayBuffer | null = null;
	private sourceRevision: ImageFileRevision | null = null;
	private saving = false;
	private saveButton: ButtonComponent | null = null;
	private cropContainer: HTMLDivElement;
	private selectionArea: HTMLDivElement;
	private isDrawing = false;
	private isPanning = false;
	private startX = 0;
	private startY = 0;
	private panStartX = 0;
	private panStartY = 0;
	private currentPanX = 0;
	private currentPanY = 0;
	private originalImage: HTMLImageElement;
	private corrected?: HTMLCanvasElement;
	private perspective?: PerspectiveEditor;
	private syncZoom?: () => void;
	private get photo() { return this.corrected ?? this.originalImage; }
	private originalImageUrl: string | null = null;
	private abortImageLoad: (() => void) | null = null;
	private wasClosed = false;
	private imageScale: { x: number, y: number } = { x: 1, y: 1 };
	private static readonly IMAGE_LOAD_TIMEOUT_MS = 30_000;

	private currentAspectRatio: number | null = null;

	private currentRotation = 0;
	private syncRotation?: () => void;
	private isFlippedX = false;
	private isFlippedY = false;

	private zoom = 1;
	private readonly MIN_ZOOM = 0.1;
	private readonly MAX_ZOOM = 5;
	private readonly ZOOM_STEP = 0.1;

	constructor(
		app: App,
		imageFile: TFile,
		private readonly plugin?: ImageConverterPlugin,
		private readonly suppliedEditCapability?: CanvasEditCapability,
		context?: ImageViewContext | null
	) {
		super(app);
		this.imageFile = imageFile;
		if (plugin && context !== undefined) this.editSave = new ImageEditSave(plugin, context, imageFile);
		this.commitService = new ImageEditCommitService(
			app,
			file => plugin ? isProtectedDrawingFile(plugin, file) : false
		);
		this.containerEl.addClass('crop-tool-modal');
	}

	close(): void {
		if (this.commitGuard.closeLocked) {
			new Notice(t("MSG_IMAGE_EDIT_COMMIT_IN_PROGRESS"));
			return;
		}
		this.commitGuard.cancel();
		super.close();
	}

	private get ownerDocument(): Document {
		return this.modalEl.ownerDocument;
	}

	private get ownerWindow(): Window {
		return this.ownerDocument.defaultView ?? window;
	}

	private setupEventListeners() {
		// Mouse down - start drawing selection
		this.componentContainer.registerDomEvent(this.cropContainer, 'mousedown', (e: MouseEvent) => {
			if (e.target !== this.photo) return;

			if (e.button === 1) {
				e.preventDefault();
				this.isPanning = true;
				this.panStartX = e.clientX;
				this.panStartY = e.clientY;
				this.cropContainer.style.cursor = 'grabbing';
				return;
			}

			if (e.button !== 0) return;

			e.preventDefault();
			this.isDrawing = true;
			const rect = this.cropContainer.getBoundingClientRect();
			this.startX = e.clientX - rect.left;
			this.startY = e.clientY - rect.top;

			this.selectionArea.style.display = 'block';
			this.selectionArea.style.left = `${this.startX}px`;
			this.selectionArea.style.top = `${this.startY}px`;
			this.selectionArea.style.width = '0';
			this.selectionArea.style.height = '0';
		});

		// Mouse move - update selection size
		this.componentContainer.registerDomEvent(this.cropContainer, 'mousemove', (e: MouseEvent) => {
			if (this.isPanning) {
				e.preventDefault();
				this.currentPanX += e.clientX - this.panStartX;
				this.currentPanY += e.clientY - this.panStartY;
				this.panStartX = e.clientX;
				this.panStartY = e.clientY;
				this.applyTransforms();
				return;
			}

			if (!this.isDrawing) return;
			const rect = this.cropContainer.getBoundingClientRect();
			const currentX = e.clientX - rect.left;
			const currentY = e.clientY - rect.top;
			this.updateSelectionSize(currentX, currentY);
		});

		// Mouse up - finish drawing selection
		this.componentContainer.registerDomEvent(this.cropContainer, 'mouseup', (e: MouseEvent) => {
			if (this.isPanning) {
				this.isPanning = false;
				this.cropContainer.style.cursor = '';
				return;
			}

			if (!this.isDrawing || e.button !== 0) return;
			this.isDrawing = false;
			const width = parseFloat(this.selectionArea.style.width || '0');
			const height = parseFloat(this.selectionArea.style.height || '0');
			if (width > 0 && height > 0) {
				this.makeSelectionMovable();
			}
		});

		// Prevent selection from getting stuck if mouse leaves the container
		this.componentContainer.registerDomEvent(this.cropContainer, 'mouseleave', (e: MouseEvent) => {
			this.isDrawing = false;
			this.isPanning = false;
			this.cropContainer.style.cursor = '';
		});
	}

	async onOpen() {
		const openVersion = ++this.openVersion;
		this.commitGuard.reset();
		this.wasClosed = false;
		this.sourceRevision = null;
		this.componentContainer.unload();
		this.componentContainer = new Component();
		this.componentContainer.load();
		const { contentEl } = this;
		contentEl.empty();

		// Add a wrapper div for better control of modal size
		const modalWrapper = contentEl.createDiv('crop-modal-wrapper');

		// Create modal structure
		const modalHeader = modalWrapper.createDiv('crop-modal-header');
		modalHeader.createEl('h2', { text: t("MODAL_CROP_TITLE") });

		// Create main container
		const modalContent = modalWrapper.createDiv('crop-modal-content');
		this.cropContainer = modalContent.createDiv('crop-container');

		// Create selection area
		this.selectionArea = this.cropContainer.createDiv('selection-area');
		this.selectionArea.style.display = 'none';

		// Register events early so drawing works even before image load completes
		this.setupEventListeners();

		// Create buttons - Move this inside modalWrapper
		const buttonContainer = modalWrapper.createDiv('crop-modal-buttons');
		const saveButton = new ButtonComponent(buttonContainer).setButtonText(t("BUTTON_CROP_SAVE"));
		if (this.editSave?.canCopy) {
			new ButtonComponent(buttonContainer).setButtonText(t("EDIT_COPY")).onClick(() => this.saveImage(true));
		}
		this.saveButton = saveButton;
		const cancelButton = new ButtonComponent(buttonContainer).setButtonText(t("BUTTON_CANCEL")).buttonEl;
		const resetButton = new ButtonComponent(buttonContainer).setButtonText(t("BUTTON_CROP_RESET")).buttonEl;

		// Add aspect ratio controls
		const aspectRatioContainer = modalHeader.createDiv('aspect-ratio-controls');

		// Add transform controls
		this.createTransformControls(aspectRatioContainer);
		aspectRatioContainer.createEl('span', { text: ' ' });

		// Create ratio buttons container
		const ratioButtonsContainer = aspectRatioContainer.createDiv('ratio-buttons-container');

		// Add preset ratio buttons
		[
			{ name: 'free', ratio: null, label: t("LABEL_CROP_FREE") },
			{ name: 'square', ratio: 1, label: '1:1' },
			{ name: '16:9', ratio: 16 / 9, label: '16:9' },
			{ name: '4:3', ratio: 4 / 3, label: '4:3' },
		].forEach(({ name, ratio, label }) => {
			const button = new ButtonComponent(ratioButtonsContainer).setButtonText(label).setClass("aspect-ratio-button").buttonEl;

			this.componentContainer.registerDomEvent(button, 'click', () => {
				// Remove active class from all buttons
				aspectRatioContainer.querySelectorAll('.aspect-ratio-button').forEach(btn =>
					btn.removeClass('active'));

				// Add active class to clicked button
				button.addClass('active');

				// Clear custom inputs when selecting a preset
				if (ratio !== null) {
					widthInput.value = '';
					heightInput.value = '';
				}

				this.currentAspectRatio = ratio;

				// If there's an existing selection, adjust it to the new aspect ratio
				if (this.selectionArea.style.display !== 'none') {
					this.adjustSelectionToAspectRatio();
				}
			});

			// Set free as default active
			if (name === 'free') {
				button.addClass('active');
			}
		});

		// Create custom ratio inputs
		const customRatioContainer = aspectRatioContainer.createDiv('custom-ratio-container');

		const widthInput = new TextComponent(customRatioContainer).setPlaceholder("W").inputEl;
		widthInput.type = "number";
		widthInput.addClass("custom-ratio-input");
		widthInput.setAttribute("aria-label", "W");

		customRatioContainer.createEl('span', { text: ':' });

		const heightInput = new TextComponent(customRatioContainer).setPlaceholder("H").inputEl;
		heightInput.type = "number";
		heightInput.addClass("custom-ratio-input");
		heightInput.setAttribute("aria-label", "H");

		// Function to update custom ratio
		const updateCustomRatio = () => {
			const width = widthInput.valueAsNumber;
			const height = heightInput.valueAsNumber;

			if (width > 0 && height > 0) {
				// Remove active class from preset buttons
				aspectRatioContainer.querySelectorAll('.aspect-ratio-button').forEach(btn =>
					btn.removeClass('active'));

				this.currentAspectRatio = width / height;
				if (this.selectionArea.style.display !== 'none') {
					this.adjustSelectionToAspectRatio();
				}
			}
		};

		// Add input event listeners for immediate updates
		this.componentContainer.registerDomEvent(widthInput, 'input', updateCustomRatio);
		this.componentContainer.registerDomEvent(heightInput, 'input', updateCustomRatio);

		// Add image controls (rotation and zoom)
		this.createImageControls(modalHeader);

		// Early Escape key handler so reset works even before image load completes
		this.componentContainer.registerDomEvent(this.ownerDocument, 'keydown', (e: KeyboardEvent) => {
			if (e.key === 'Escape' && !this.perspective && !this.saving) {
				this.resetSelection();
				// keep modal open; prevent default close behavior
				e.stopPropagation();
			}
		});

		try {
			await this.loadImage(openVersion);
			if (this.wasClosed || openVersion !== this.openVersion) return;

			new ButtonComponent(buttonContainer).setButtonText(t("PERSPECTIVE_TITLE"))
				.onClick(() => this.openPerspective());
			// Add button listeners
			this.componentContainer.registerDomEvent(saveButton.buttonEl, 'click', () => this.saveImage());
			this.componentContainer.registerDomEvent(cancelButton, 'click', () => this.close());
			this.componentContainer.registerDomEvent(resetButton, 'click', () => this.resetSelection());
		} catch (error) {
			if (this.wasClosed || openVersion !== this.openVersion) return;
			new Notice(t("MSG_CROP_LOAD_FAIL"));
			console.error('Crop modal error:', error);
			if (!this.wasClosed) this.close();
		}
	}

	private async loadImage(openVersion: number) {
		this.originalArrayBuffer = await this.app.vault.readBinary(this.imageFile);
		if (this.wasClosed || openVersion !== this.openVersion) {
			throw new Error('Image load cancelled');
		}
		const blob = new Blob([this.originalArrayBuffer]);
		const imageUrl = URL.createObjectURL(blob);
		this.originalImageUrl = imageUrl;

		// Create and load the original image
		this.originalImage = this.ownerDocument.createElement('img');
		this.originalImage.className = 'crop-original-image';

		// Append the image element immediately so tests (and UI) can reference it before load
		// The sizing and scale will still be initialized on load below
		if (!this.originalImage.parentElement) {
			this.cropContainer.appendChild(this.originalImage);
		}
		const revisionPromise = captureImageFileRevision(
			this.app,
			this.imageFile,
			this.originalArrayBuffer
		);

		await new Promise<void>((resolve, reject) => {
			let settled = false;
			let timeout: number | null = null;
			const finish = (error?: Error) => {
				if (settled) return;
				settled = true;
				if (timeout !== null) this.ownerWindow.clearTimeout(timeout);
				this.originalImage.onload = null;
				this.originalImage.onerror = null;
				this.abortImageLoad = null;

				if (error || this.wasClosed || openVersion !== this.openVersion) {
					this.releaseOriginalImageUrl();
					reject(error ?? new Error('Image load cancelled'));
					return;
				}

				this.currentPanX = 0;
				this.currentPanY = 0;
				this.applyTransforms();
				this.adjustModalSize();

				// Calculate scaling factors
				this.imageScale.x = this.originalImage.naturalWidth / this.originalImage.clientWidth;
				this.imageScale.y = this.originalImage.naturalHeight / this.originalImage.clientHeight;
				resolve();
			};
			this.abortImageLoad = () => finish(new Error('Image load cancelled'));
			this.originalImage.onload = () => finish();
			this.originalImage.onerror = () => finish(new Error('Failed to load image'));
			timeout = this.ownerWindow.setTimeout(
				() => finish(new Error('Image load timed out')),
				Crop.IMAGE_LOAD_TIMEOUT_MS
			);
			this.originalImage.src = imageUrl;
		});
		const revision = await revisionPromise;
		if (this.wasClosed || openVersion !== this.openVersion) {
			throw new Error('Image load cancelled');
		}
		this.sourceRevision = revision;
	}

	private releaseOriginalImageUrl(): void {
		if (!this.originalImageUrl) return;
		URL.revokeObjectURL(this.originalImageUrl);
		this.originalImageUrl = null;
	}

	private adjustModalSize() {
		if (!this.originalImage) return;

		const modalElement = this.containerEl.querySelector('.modal') as HTMLElement;
		if (!modalElement) return;

		const isMobile = this.ownerWindow.innerWidth <= 768;

		// Get image dimensions
		const imgWidth = this.corrected?.width ?? this.originalImage.naturalWidth;
		const imgHeight = this.corrected?.height ?? this.originalImage.naturalHeight;
		const imgAspectRatio = imgWidth / imgHeight;

		let modalWidth, modalHeight;

		if (isMobile) {
			// Mobile layout: full width with padding
			modalWidth = this.ownerWindow.innerWidth - (this.MODAL_PADDING * 2);
			modalHeight = Math.min(
				this.ownerWindow.innerHeight - (this.MODAL_PADDING * 2),
				modalWidth / imgAspectRatio + this.CHROME_HEIGHT
			);
		} else {
			// Desktop layout: static size at 80% of window
			modalWidth = this.ownerWindow.innerWidth * this.STATIC_DESKTOP_WIDTH_RATIO;
			modalHeight = this.ownerWindow.innerHeight * this.STATIC_DESKTOP_HEIGHT_RATIO;

			// Ensure the image container maintains aspect ratio within these bounds
			const availableImageHeight = modalHeight - this.CHROME_HEIGHT;
			const availableImageWidth = modalWidth;

			// Adjust container size to maintain aspect ratio
			if (imgAspectRatio > availableImageWidth / availableImageHeight) {
				// Image is wider than available space
				modalHeight = (modalWidth / imgAspectRatio) + this.CHROME_HEIGHT;
			} else {
				// Image is taller than available space
				modalWidth = (availableImageHeight * imgAspectRatio);
			}
		}

		// Apply minimum dimensions
		modalWidth = Math.max(this.MIN_WIDTH, modalWidth);
		modalHeight = Math.max(this.MIN_HEIGHT, modalHeight);

		// Apply styles
		modalElement.style.width = `${modalWidth}px`;
		modalElement.style.height = `${modalHeight}px`;
		modalElement.style.top = '50%';
		modalElement.style.left = '50%';
		modalElement.style.transform = 'translate(-50%, -50%)';
	}

	// Flip/ Rotate 
	private createTransformControls(modalHeader: HTMLElement) {
		const transformControls = modalHeader.createDiv({ cls: 'transform-controls' });

		// Rotation controls
		const rotateContainer = transformControls.createDiv({ cls: 'rotate-container' });

		const rotateLeftBtn = new ButtonComponent(rotateContainer).setButtonText('↺').setClass("transform-button").buttonEl;
		rotateLeftBtn.title = t("TOOLTIP_CROP_ROTATE_CCW");

		const rotateRightBtn = new ButtonComponent(rotateContainer).setButtonText('↻').setClass("transform-button").buttonEl;
		rotateRightBtn.title = t("TOOLTIP_CROP_ROTATE_CW");

		// Flip controls
		const flipContainer = transformControls.createDiv({ cls: 'flip-container' });

		const flipHorizontalBtn = new ButtonComponent(flipContainer).setButtonText('↔').setClass("transform-button").buttonEl;
		flipHorizontalBtn.title = t("TOOLTIP_CROP_FLIP_H");

		const flipVerticalBtn = new ButtonComponent(flipContainer).setButtonText('↕').setClass("transform-button").buttonEl;
		flipVerticalBtn.title = t("TOOLTIP_CROP_FLIP_V");

		// Add event listeners
		this.componentContainer.registerDomEvent(rotateLeftBtn, 'click', () => this.rotate(-90));
		this.componentContainer.registerDomEvent(rotateRightBtn, 'click', () => this.rotate(90));
		this.componentContainer.registerDomEvent(flipHorizontalBtn, 'click', () => this.flip('horizontal'));
		this.componentContainer.registerDomEvent(flipVerticalBtn, 'click', () => this.flip('vertical'));
	}

	private rotate(degrees: number) {
		this.currentRotation = (this.currentRotation + degrees + 360) % 360;
		this.syncRotation?.();
		this.applyTransforms();
	}

	private flip(direction: 'horizontal' | 'vertical') {
		if (direction === 'horizontal') {
			this.isFlippedX = !this.isFlippedX;
		} else {
			this.isFlippedY = !this.isFlippedY;
		}
		this.applyTransforms();
	}




	// Zoom / Rotate slider 
	private createImageControls(modalHeader: HTMLElement) {
		const controlsContainer = modalHeader.createDiv({ cls: 'image-controls' });

		// Rotation controls
		const rotationContainer = controlsContainer.createDiv({ cls: 'control-group rotation-controls' });
		rotationContainer.createEl('span', { text: t("LABEL_CROP_ROTATION") + ": ", cls: 'control-label' });

		const rotationValue = rotationContainer.createEl('span', {
			text: '0°',
			cls: 'rotation-value'
		});

		const rotationSlider = new SliderComponent(rotationContainer)
			.setLimits(0, 360, 1).setInstant(true).setValue(this.currentRotation);
		rotationSlider.sliderEl.addClass("rotation-slider");
		rotationSlider.sliderEl.setAttribute("aria-label", t("LABEL_CROP_ROTATION"));
		this.syncRotation = () => {
			rotationSlider.setValue(this.currentRotation);
			rotationValue.textContent = this.currentRotation + "°";
		};

		const zoomContainer = controlsContainer.createDiv({ cls: 'control-group zoom-controls' });
		zoomContainer.createEl('span', { text: t("LABEL_CROP_ZOOM") + ": ", cls: 'control-label' });

		const zoomValue = zoomContainer.createEl('span', {
			text: '100%',
			cls: 'zoom-value'
		});

		const zoomSlider = new SliderComponent(zoomContainer)
			.setLimits(this.MIN_ZOOM * 100, this.MAX_ZOOM * 100, 1).setInstant(true).setValue(this.zoom * 100);
		zoomSlider.sliderEl.addClass("zoom-slider");
		zoomSlider.sliderEl.setAttribute("aria-label", t("LABEL_CROP_ZOOM"));

		this.syncZoom = () => {
			zoomSlider.setValue(this.zoom*100);
			zoomValue.textContent = Math.round(this.zoom*100) + "%";
		};
		rotationSlider.onChange(value => {
			this.currentRotation = value;
			rotationValue.textContent = `${value}°`;
			this.applyTransforms();
		});

		zoomSlider.onChange(value => {
			this.zoom = value / 100;
			zoomValue.textContent = `${value}%`;
			this.applyTransforms();
		});

		// Add mouse wheel zoom
		if (this.cropContainer) {
			this.componentContainer.registerDomEvent(this.cropContainer, 'wheel', (e: WheelEvent) => {
				e.preventDefault();

				const delta = -Math.sign(e.deltaY) * this.ZOOM_STEP;
				const newZoom = Math.max(this.MIN_ZOOM,
					Math.min(this.MAX_ZOOM, this.zoom + delta));

				if (newZoom !== this.zoom) {
					this.zoom = newZoom;
					zoomSlider.setValue(Math.round(this.zoom * 100));
					zoomValue.textContent = `${Math.round(this.zoom * 100)}%`;
					this.applyTransforms();
				}
			});
		}
	}

	private applyTransforms() {
		const transforms: string[] = [];

		if (this.currentPanX !== 0 || this.currentPanY !== 0) {
			transforms.push(`translate(${this.currentPanX}px, ${this.currentPanY}px)`);
		}

		// Add zoom
		if (this.zoom !== 1) {
			transforms.push(`scale(${this.zoom})`);
		}

		// Add rotation
		if (this.currentRotation !== 0) {
			transforms.push(`rotate(${this.currentRotation}deg)`);
		}

		// Add flips
		if (this.isFlippedX) {
			transforms.push('scaleX(-1)');
		}
		if (this.isFlippedY) {
			transforms.push('scaleY(-1)');
		}

		this.photo.style.transform = transforms.join(' ');

		// Adjust container size if needed
		if (Math.abs(this.currentRotation) === 90 ||
			Math.abs(this.currentRotation) === 270 ||
			this.zoom !== 1) {
			this.adjustModalSize();
		}
	}

	private makeSelectionMovable() {
		if (this.selectionArea.querySelector(".resize-handle")) return;
		this.addResizeHandles();
		this.setupResizeHandlers();

		let isDragging = false;
		let dragStartX = 0;
		let dragStartY = 0;
		let initialLeft = 0;
		let initialTop = 0;

		this.componentContainer.registerDomEvent(this.selectionArea, 'mousedown', (e: MouseEvent) => {
			e.stopPropagation(); // Prevent container's mousedown from firing
			isDragging = true;

			// Store the initial positions
			initialLeft = parseInt(this.selectionArea.style.left) || 0;
			initialTop = parseInt(this.selectionArea.style.top) || 0;
			dragStartX = e.clientX;
			dragStartY = e.clientY;

			this.selectionArea.style.cursor = 'move';
		});

		this.componentContainer.registerDomEvent(this.ownerDocument, 'mousemove', (e: MouseEvent) => {
			if (!isDragging) return;

			// Calculate the distance moved from the start position
			const deltaX = e.clientX - dragStartX;
			const deltaY = e.clientY - dragStartY;

			// Calculate new positions
			let newLeft = initialLeft + deltaX;
			let newTop = initialTop + deltaY;

			// Get container boundaries
			const containerRect = this.cropContainer.getBoundingClientRect();
			const selectionRect = this.selectionArea.getBoundingClientRect();

			// Constrain to container boundaries
			newLeft = Math.max(0, Math.min(newLeft, containerRect.width - selectionRect.width));
			newTop = Math.max(0, Math.min(newTop, containerRect.height - selectionRect.height));

			// Apply new position
			this.selectionArea.style.left = `${newLeft}px`;
			this.selectionArea.style.top = `${newTop}px`;
		});

		this.componentContainer.registerDomEvent(this.ownerDocument, 'mouseup', (e: MouseEvent) => {
			isDragging = false;
			this.selectionArea.style.cursor = 'move';
		});
	}

	// Add this method to handle aspect ratio constraints during drawing
	private updateSelectionSize(currentX: number, currentY: number) {
		let width = currentX - this.startX;
		let height = currentY - this.startY;

		if (this.currentAspectRatio) {
			// Maintain aspect ratio while drawing
			const absWidth = Math.abs(width);
			const absHeight = Math.abs(height);

			if (absWidth / absHeight > this.currentAspectRatio) {
				// Width is too big, adjust it
				width = Math.sign(width) * absHeight * this.currentAspectRatio;
			} else {
				// Height is too big, adjust it
				height = Math.sign(height) * absWidth / this.currentAspectRatio;
			}
		}

		// Handle negative dimensions (drawing from right to left or bottom to top)
		if (width < 0) {
			this.selectionArea.style.left = `${this.startX + width}px`;
			this.selectionArea.style.width = `${Math.abs(width)}px`;
		} else {
			this.selectionArea.style.left = `${this.startX}px`;
			this.selectionArea.style.width = `${width}px`;
		}

		if (height < 0) {
			this.selectionArea.style.top = `${this.startY + height}px`;
			this.selectionArea.style.height = `${Math.abs(height)}px`;
		} else {
			this.selectionArea.style.top = `${this.startY}px`;
			this.selectionArea.style.height = `${height}px`;
		}
	}

	// Add this method to adjust existing selection to new aspect ratio
	private adjustSelectionToAspectRatio() {
		if (!this.currentAspectRatio) return; // Don't adjust if free form

		const currentWidth = parseInt(this.selectionArea.style.width);
		const currentHeight = parseInt(this.selectionArea.style.height);

		if (currentWidth / currentHeight > this.currentAspectRatio) {
			// Adjust width to match height * ratio
			const newWidth = currentHeight * this.currentAspectRatio;
			this.selectionArea.style.width = `${newWidth}px`;
		} else {
			// Adjust height to match width / ratio
			const newHeight = currentWidth / this.currentAspectRatio;
			this.selectionArea.style.height = `${newHeight}px`;
		}
	}


	private addResizeHandles() {
		this.selectionArea.querySelectorAll('.resize-handle').forEach(handle => handle.remove());

		// Create resize handles for all corners and edges
		const handles = [
			'nw', 'n', 'ne',
			'w', 'e',
			'sw', 's', 'se'
		];

		handles.forEach(position => {
			const handle = this.ownerDocument.createElement('div');
			handle.className = `resize-handle ${position}-resize`;
			this.selectionArea.appendChild(handle);
		});
	}

	private setupResizeHandlers() {
		let isResizing = false;
		let currentHandle: string | null = null;
		let startX = 0;
		let startY = 0;
		let startWidth = 0;
		let startHeight = 0;
		let startLeft = 0;
		let startTop = 0;

		const handles = this.selectionArea.querySelectorAll('.resize-handle');

		handles.forEach(handle => {
			this.componentContainer.registerDomEvent(handle as HTMLElement, 'mousedown', (e: MouseEvent) => {
				e.stopPropagation(); // Prevent dragging from starting
				isResizing = true;
				const [, handleClass] = handle.className.split(' ');
				[currentHandle] = handleClass.split('-'); // Get position (nw, n, ne, etc.)

				startX = e.clientX;
				startY = e.clientY;
				startWidth = this.selectionArea.offsetWidth;
				startHeight = this.selectionArea.offsetHeight;
				startLeft = this.selectionArea.offsetLeft;
				startTop = this.selectionArea.offsetTop;
			});
		});

		this.componentContainer.registerDomEvent(this.ownerDocument, 'mousemove', (e: MouseEvent) => {
			if (!isResizing) return;

			const deltaX = e.clientX - startX;
			const deltaY = e.clientY - startY;

			let newWidth = startWidth;
			let newHeight = startHeight;
			let newLeft = startLeft;
			let newTop = startTop;

			// Calculate new dimensions based on which handle is being dragged
			switch (currentHandle) {
				case 'se':
					newWidth = startWidth + deltaX;
					newHeight = this.currentAspectRatio
						? newWidth / this.currentAspectRatio
						: startHeight + deltaY;
					break;
				case 'sw':
					newWidth = startWidth - deltaX;
					newHeight = this.currentAspectRatio
						? newWidth / this.currentAspectRatio
						: startHeight + deltaY;
					newLeft = startLeft + deltaX;
					break;
				case 'ne':
					newWidth = startWidth + deltaX;
					newHeight = this.currentAspectRatio
						? newWidth / this.currentAspectRatio
						: startHeight - deltaY;
					newTop = startTop + (startHeight - newHeight);
					break;
				case 'nw':
					newWidth = startWidth - deltaX;
					newHeight = this.currentAspectRatio
						? newWidth / this.currentAspectRatio
						: startHeight - deltaY;
					newLeft = startLeft + deltaX;
					newTop = startTop + (startHeight - newHeight);
					break;
				case 'n':
					newHeight = startHeight - deltaY;
					if (this.currentAspectRatio) {
						newWidth = newHeight * this.currentAspectRatio;
						newLeft = startLeft + (startWidth - newWidth) / 2;
					}
					newTop = startTop + deltaY;
					break;
				case 's':
					newHeight = startHeight + deltaY;
					if (this.currentAspectRatio) {
						newWidth = newHeight * this.currentAspectRatio;
						newLeft = startLeft + (startWidth - newWidth) / 2;
					}
					break;
				case 'e':
					newWidth = startWidth + deltaX;
					if (this.currentAspectRatio) {
						newHeight = newWidth / this.currentAspectRatio;
						newTop = startTop + (startHeight - newHeight) / 2;
					}
					break;
				case 'w':
					newWidth = startWidth - deltaX;
					if (this.currentAspectRatio) {
						newHeight = newWidth / this.currentAspectRatio;
						newTop = startTop + (startHeight - newHeight) / 2;
					}
					newLeft = startLeft + deltaX;
					break;
			}

			// Constrain to container boundaries
			const containerRect = this.cropContainer.getBoundingClientRect();
			newWidth = Math.max(20, Math.min(newWidth, containerRect.width - newLeft));
			newHeight = Math.max(20, Math.min(newHeight, containerRect.height - newTop));
			newLeft = Math.max(0, Math.min(newLeft, containerRect.width - newWidth));
			newTop = Math.max(0, Math.min(newTop, containerRect.height - newHeight));

			// Apply new dimensions
			this.selectionArea.style.width = `${newWidth}px`;
			this.selectionArea.style.height = `${newHeight}px`;
			this.selectionArea.style.left = `${newLeft}px`;
			this.selectionArea.style.top = `${newTop}px`;
		});

		this.componentContainer.registerDomEvent(this.ownerDocument, 'mouseup', (e: MouseEvent) => {
			isResizing = false;
			currentHandle = null;
		});
	}


	private transformedCanvas() {
		const width = this.corrected?.width ?? this.originalImage.naturalWidth;
		const height = this.corrected?.height ?? this.originalImage.naturalHeight;
		const size = rotatedSize(width, height, this.currentRotation);
		const canvas = this.ownerDocument.createElement("canvas");
		canvas.width = size.width;
		canvas.height = size.height;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error(t("MSG_CROP_LOAD_FAIL"));
		ctx.translate(canvas.width / 2, canvas.height / 2);
		ctx.rotate(this.currentRotation * Math.PI / 180);
		ctx.scale(this.isFlippedX ? -1 : 1, this.isFlippedY ? -1 : 1);
		ctx.drawImage(this.photo, -width / 2, -height / 2);
		return canvas;
	}

	private openPerspective() {
		if (this.saving || this.perspective || !this.sourceRevision) return;
		try {
			const size = rotatedSize(this.corrected?.width ?? this.originalImage.naturalWidth,
				this.corrected?.height ?? this.originalImage.naturalHeight, this.currentRotation);
			if (size.width * size.height > 32_000_000 || Math.max(size.width, size.height) > 16384) {
				throw new Error(t("PERSPECTIVE_INVALID"));
			}
			const modal = new PerspectiveEditor(this.app, this.transformedCanvas(), this.currentAspectRatio,
				(canvas, rect) => {
					if (this.wasClosed || this.saving) return;
					canvas.className = "crop-original-image";
					this.photo.replaceWith(canvas);
					this.corrected = canvas;
					this.resetTransforms();
					const img = canvas.getBoundingClientRect();
					const parent = this.cropContainer.getBoundingClientRect();
					const style = this.selectionArea.style;
					style.left = img.left - parent.left + rect.left*img.width/canvas.width + "px";
					style.top = img.top - parent.top + rect.top*img.height/canvas.height + "px";
					style.width = rect.width*img.width/canvas.width + "px";
					style.height = rect.height*img.height/canvas.height + "px";
					style.display = "block";
					this.makeSelectionMovable();
				}, () => { this.perspective = undefined; });
			this.perspective = modal;
			modal.open();
		} catch {
			this.perspective?.close();
			new Notice(t("PERSPECTIVE_INVALID"));
		}
	}

	private resetTransforms() {
		this.currentPanX = this.currentPanY = this.currentRotation = 0;
		this.isFlippedX = this.isFlippedY = false;
		this.zoom = 1;
		this.syncRotation?.();
		this.syncZoom?.();
		this.applyTransforms();
		this.adjustModalSize();
	}

	private resetSelection() {
		if (this.corrected) {
			this.corrected.replaceWith(this.originalImage);
			this.corrected = undefined;
		}
		if (this.originalImage) this.resetTransforms();
		this.selectionArea.style.display = 'none';
		this.selectionArea.style.width = '0';
		this.selectionArea.style.height = '0';
	}

	async saveImage(forceCopy = false) {
		if (this.saving || this.perspective) return;
		const selected = this.selectionArea.style.display !== "none"
			&& parseFloat(this.selectionArea.style.width) > 0 && parseFloat(this.selectionArea.style.height) > 0;
		if (!selected && !this.corrected && !this.isFlippedX && !this.isFlippedY && this.currentRotation % 360 === 0) {
			new Notice(t("EDIT_NO_CHANGE"));
			return;
		}
		const commitToken = this.commitGuard.beginPreparing();
		if (!commitToken) return;
		this.saving = true;
		this.saveButton?.setDisabled(true);
		try {
			const editCapability = await this.getEditCapability();
			if (!this.commitGuard.isCurrent(commitToken)) return;
			const outputMime = getCanvasIntermediateMime(
				this.imageFile.extension,
				editCapability
			);
			if (!outputMime || !editCapability.encodable) {
				throw new Error(t("MSG_IMAGE_EDITOR_FORMAT_UNSUPPORTED", [
					this.imageFile.extension
				]));
			}
			const rotated = this.transformedCanvas();
			let finalCanvas = rotated;
			if (selected) {
				const crop = cropPixels(this.photo.getBoundingClientRect(), this.selectionArea.getBoundingClientRect(),
					rotated.width, rotated.height);
				if (!crop) throw new Error(t("CROP_OUTSIDE"));
				finalCanvas = this.ownerDocument.createElement("canvas");
				finalCanvas.width = crop.width;
				finalCanvas.height = crop.height;
				const ctx = finalCanvas.getContext("2d");
				if (!ctx) throw new Error(t("MSG_CROP_LOAD_FAIL"));
				ctx.drawImage(rotated, crop.left, crop.top, crop.width, crop.height, 0, 0, crop.width, crop.height);
			}

			let outputFormat = (outputMime === 'image/jpeg' ? 'jpeg' : outputMime.replace('image/', '')) as SupportedImageFormat;
			let quality = 1.0;

			switch (outputFormat) {
				case 'jpeg':
					outputFormat = 'jpeg';
					quality = 0.92;
					break;
				case 'webp':
					outputFormat = 'webp';
					quality = 0.92;
					break;
				case 'avif':
					outputFormat = 'avif';
					quality = 0.85;
					break;
				case 'png':
					outputFormat = 'png';
					break;
			}

			const blob = await new Promise<Blob>((resolve, reject) => {
				finalCanvas.toBlob(
					(result) => {
						if (result) {
							resolve(result);
						} else {
							reject(new Error('Failed to create blob from canvas'));
						}
					},
					`image/${outputFormat}`,
					quality
				);
			});
			if (!this.commitGuard.isCurrent(commitToken)) return;

			if (!blob) {
				throw new Error('Failed to create image blob');
			}

			let arrayBuffer = await blob.arrayBuffer();
			if (!this.commitGuard.isCurrent(commitToken)) return;

			if (!arrayBuffer) {
				throw new Error('Failed to create array buffer from blob');
			}
			arrayBuffer = await finalizeCanvasImageOutput(
				arrayBuffer,
				this.imageFile.extension,
				editCapability,
				this.plugin
			);
			if (!this.commitGuard.isCurrent(commitToken)) return;
			if (!this.sourceRevision) {
				throw new Error(t("MSG_IMAGE_SOURCE_REVISION_MISSING"));
			}
			const options = await this.editSave?.prepare(forceCopy, arrayBuffer, () => this.commitGuard.isCurrent(commitToken));
			if (options === null) {
				this.commitGuard.fail(commitToken);
				return;
			}
			if (!this.commitGuard.beginCommitting(commitToken)) return;

			const commitResult = await this.commitService.commit({
				...options,
				file: this.imageFile,
				expectedRevision: this.sourceRevision,
				data: arrayBuffer
			});
			if (!commitResult.success) {
				this.commitGuard.fail(commitToken);
				const message = commitResult.stale
					? t("MSG_IMAGE_SOURCE_CHANGED")
					: t("MSG_CROP_SAVE_FAIL", [commitResult.error ?? t("MSG_UNKNOWN_ERROR")]);
				new Notice(message);
				return;
			}
			if (commitResult.revision) this.sourceRevision = commitResult.revision;
			const refreshed = !!options?.writeCopy || await this.refreshActiveView();
			new Notice(refreshed
				? t("MSG_IMAGE_SAVE_SUCCESS")
				: t("MSG_IMAGE_SAVED_REFRESH_FAILED"));

			this.commitGuard.finish(commitToken);
			this.close();
		} catch (error) {
			if (!this.commitGuard.isCurrent(commitToken)) return;
			this.commitGuard.fail(commitToken);
			console.error('Save error:', error);
			new Notice(t("MSG_CROP_SAVE_FAIL", [getErrorMessage(error)]));
		} finally {
			this.saving = false;
			if (this.saveButton && this.commitGuard.phase === 'idle') {
				this.saveButton.setDisabled(false);
			}
		}
	}

	private async refreshActiveView(): Promise<boolean> {
		try {
			const service = this.plugin?.imageResourceRefreshService
				?? new ImageResourceRefreshService(this.app);
			await service.refreshFile(this.imageFile);
			return true;
		} catch (error) {
			console.warn('Image was saved, but rendered images could not be refreshed', error);
			return false;
		}
	}

	private async getEditCapability(): Promise<CanvasEditCapability> {
		if (this.suppliedEditCapability) return this.suppliedEditCapability;
		const extension = this.imageFile.extension.trim().toLowerCase();
		if (["jpg", "jpeg", "png", "webp"].includes(extension)) {
			return { decodable: true, encodable: true, encoder: "canvas" };
		}
		if (!this.plugin) {
			return { decodable: extension === "avif", encodable: false, encoder: null };
		}
		return new CanvasEditCapabilityService(this.plugin).get(
			extension,
			this.ownerDocument
		);
	}

	// Add these cleanup methods
	onClose() {
		this.commitGuard.cancel();
		this.wasClosed = true;
		this.openVersion++;
		this.perspective?.close();
		this.corrected = undefined;
		this.abortImageLoad?.();
		this.releaseOriginalImageUrl();

		// Clean up canvases
		const canvases = this.containerEl.querySelectorAll('canvas');
		canvases.forEach(canvas => {
			const ctx = canvas.getContext('2d');
			if (ctx) {
				ctx.clearRect(0, 0, canvas.width, canvas.height);
			}
			canvas.width = 0;
			canvas.height = 0;
		});

		// Clear references
		// this.originalImage = null;
		this.originalArrayBuffer = null;
		this.sourceRevision = null;
		this.saveButton = null;

		// Existing cleanup
		this.componentContainer.unload();
		this.contentEl.empty();
	}
}
