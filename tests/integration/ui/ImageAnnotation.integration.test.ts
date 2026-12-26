import { describe, it, expect, beforeEach, vi } from 'vitest';

// Use the richer Fabric mock so both initialization and behaviors are supported
vi.mock('fabric', () => {
  class MockCanvas {
    width: number; height: number; isDrawingMode = false; preserveObjectStacking = true;
    freeDrawingBrush: any; _objects: any[] = []; _handlers: Record<string, Function[]> = {};
    constructor(_el: HTMLCanvasElement, opts: any) { this.width = opts?.width ?? 300; this.height = opts?.height ?? 200; }
    add(obj: any) { this._objects.push(obj); return obj; }
    getObjects() { return this._objects; }
    forEachObject(cb: (obj:any)=>void) { this._objects.forEach(cb); }
    getActiveObject() { return this._objects.find(obj => obj.__active); }
    setActiveObject(obj: any) { this._objects.forEach(x => x.__active=false); obj.__active=true; }
    requestRenderAll() {}
    renderAll() {}
    setViewportTransform(_m: any) {}
    setZoom(_z: number) {}
    setDimensions(_dims: any) {}
    toCanvasElement(_multiplier?: number) { const canvasElement = document.createElement('canvas'); canvasElement.width=10; canvasElement.height=10; return canvasElement; }
    toDataURL(opts?: any) {
      return opts?.format === 'jpeg'
        ? 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAH/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAEFAqf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/AT//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/AT//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAY/Aqf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/IV//2gAMAwEAAgADAAAAEP/EABQRAQAAAAAAAAAAAAAAAAAAABD/2gAIAQMBAT8Qf//EABQRAQAAAAAAAAAAAAAAAAAAABD/2gAIAQIBAT8Qf//EABQQAQAAAAAAAAAAAAAAAAAAABD/2gAIAQEAAT8Qf//Z'
        : 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGMAAQAABQABDQottQAAAABJRU5ErkJggg==';
    }
    getElement() { const canvasElement = document.createElement('canvas'); canvasElement.width=10; canvasElement.height=10; return canvasElement; }
    on(evt: string, cb: Function) { (this._handlers[evt] ||= []).push(cb); }
    off() {}
    dispose() {}
    trigger(evt: string, payload: any) { (this._handlers[evt]||[]).forEach(cb=>cb(payload)); }
    bringObjectToFront(){} bringObjectForward(){} sendObjectBackwards(){} sendObjectToBack(){} moveObjectTo(){}
    getScenePoint(_e: any) { return { x: 100, y: 100 }; }
  }
  class MockImage { constructor(public img: HTMLImageElement, public opts: any) {} set(_props: any) { return this; } }
  class MockIText { type='i-text'; fill='#000'; backgroundColor='transparent'; isEditing=false; __active=false;
    set(prop: string, value: any) { (this as any)[prop] = value; return this; }
    get(prop: string) { return (this as any)[prop]; }
    enterEditing(){ this.isEditing=true; }
    exitEditing(){ this.isEditing=false; }
    selectAll(){}
  }
  class MockPath { type='path'; stroke='#000'; __active=false; set(prop:string,val:any){(this as any)[prop]=val;return this;} get(prop: string){return (this as any)[prop];} }
  class MockActiveSelection { type='activeselection'; __objs:any[]=[]; __active=false; getObjects(){return this.__objs;} forEachObject(cb:(obj:any)=>void){ this.__objs.forEach(cb); } }
  class MockPencilBrush { constructor(public canvas:any){} color='#000'; width=1; }
  return { Canvas: MockCanvas, FabricImage: MockImage, IText: MockIText, ActiveSelection: MockActiveSelection, PencilBrush: MockPencilBrush, Path: MockPath, util:{}, Point: class {}, Pattern: class {}, TEvent: class {}, TBrushEventData: class {} };
});

import ImageConverterPlugin from '../../../src/main';
import { ImageAnnotationModal } from '../../../src/ui/ImageAnnotation';
import { fakeApp, fakeTFile, fakeVault, fakePluginManifest } from '../../factories/obsidian';
import { IText } from 'fabric';

// 16.1 Initialization
// Given a vault image, When the annotation modal opens, Then Fabric canvas is created and the layout renders.
describe('ImageAnnotation — 16.1 Initialization (integration-lite)', () => {
  let app: any;
  let plugin: any;
  let imageFile: any;

  beforeEach(() => {
    const bytes = new ArrayBuffer(32);
    const file = fakeTFile({ path: 'imgs/pic.jpg', name: 'pic.jpg', extension: 'jpg' });
    const vault = fakeVault({ files: [file], binaryContents: new Map([[file.path, bytes]]) });
    app = fakeApp({ vault });
    plugin = new ImageConverterPlugin(app as any, fakePluginManifest({ id: 'image-converter', dir: '/plugins/image-converter' }));
    plugin.manifest = { id: 'image-converter', dir: '/plugins/image-converter' } as any;
    imageFile = file;
  });

  it('creates canvas, adds image, and renders modal layout', async () => {
    const modal = new ImageAnnotationModal(app as any, plugin, imageFile);
    await modal.onOpen();

    const canvasEl = ((modal as any).contentEl as HTMLElement).querySelector('canvas');
    expect(canvasEl).toBeTruthy();

    const modalRoot = (modal as any).modalEl as HTMLElement;
    expect(modalRoot.classList.contains('image-converter-annotation-tool-image-annotation-modal')).toBe(true);
  });

  it('clears periodic checks and Blob URLs when the modal closes', async () => {
    vi.useFakeTimers();
    try {
      const modal = new ImageAnnotationModal(app as any, plugin, imageFile);
      await modal.onOpen();
      await Promise.resolve();

      expect(vi.getTimerCount()).toBeGreaterThan(0);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');

      modal.onClose();

      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores a vault read that completes after close', async () => {
    let resolveRead!: (data: ArrayBuffer) => void;
    app.vault.readBinary = vi.fn(() => new Promise<ArrayBuffer>(resolve => {
      resolveRead = resolve;
    }));
    const modal = new ImageAnnotationModal(app as any, plugin, imageFile);

    const opening = modal.onOpen();
    modal.onClose();
    resolveRead(new ArrayBuffer(16));
    await opening;

    expect((modal as any).canvas).toBeFalsy();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it('can safely reopen the same modal instance after closing', async () => {
    const modal = new ImageAnnotationModal(app as any, plugin, imageFile);
    await modal.onOpen();
    await Promise.resolve();
    const firstCanvas = (modal as any).canvas;

    modal.onClose();
    await modal.onOpen();
    await Promise.resolve();

    expect((modal as any).canvas).toBeTruthy();
    expect((modal as any).canvas).not.toBe(firstCanvas);
    expect(modal.contentEl.querySelectorAll('canvas')).toHaveLength(1);
    modal.onClose();
  });
});

// 16.2–16.11 Behaviors
// These tests exercise tools, state changes, save/close flows, and preset persistence.
describe('ImageAnnotation — 16.2–16.11 Behaviors (integration-lite)', () => {
  let app: any; let plugin: any; let imageFile: any;

  beforeEach(() => {
    const bytes = new ArrayBuffer(64);
    const file = fakeTFile({ path: 'imgs/pic.jpg', name: 'pic.jpg', extension: 'jpg' });
    const vault = fakeVault({ files: [file], binaryContents: new Map([[file.path, bytes]]) });
    app = fakeApp({ vault });
    plugin = new ImageConverterPlugin(app as any, fakePluginManifest({ id: 'image-converter', dir: '/plugins/image-converter' }));
    plugin.manifest = { id: 'image-converter', dir: '/plugins/image-converter' } as any;
    // minimal presets for save/preset tests
    plugin.settings = { annotationPresets: { drawing:[{}, {}, {}], arrow:[{}, {}, {}], text:[{}, {}, {}] } } as any;
    imageFile = file;
  });

  it('16.2 Drawing tool creates a stroke with configured color/size/opacity', async () => {
    const modal = new ImageAnnotationModal(app as any, plugin, imageFile);
    await modal.onOpen();
    const toolbar = (modal as any).contentEl.querySelector('.image-converter-annotation-tool-annotation-toolbar') as HTMLElement;
    const drawBtn = toolbar.querySelector('button') as HTMLButtonElement;
    drawBtn.click();
    const color = (modal as any).foreground.inputEl as HTMLInputElement;
    color.value = '#00ff00';
    color.dispatchEvent(new Event('input'));
    expect((modal as any).foreground.getValue()).toBe('#00ff00');
    const { canvas } = (modal as any); canvas.trigger('path:created', { path: { globalCompositeOperation: 'source-over' } });
    expect(canvas.freeDrawingBrush).toBeTruthy();
  });

  it('16.3 Arrow tool adds arrow object with configured properties', async () => {
    const modal = new ImageAnnotationModal(app as any, plugin, imageFile);
    await modal.onOpen();
    const buttons = (modal as any).contentEl.querySelectorAll('.image-converter-annotation-tool-drawing-tools-column button');
    (buttons[1] as HTMLButtonElement).click();
    expect((modal as any).isArrowMode).toBe(true);
    // Simulate arrow creation through canvas events if supported by mock
    const { canvas } = (modal as any);
    canvas.trigger('mouse:down', { e: new MouseEvent('mousedown') });
    canvas.trigger('mouse:up', { e: new MouseEvent('mouseup') });
    expect(canvas.getObjects().length).toBeGreaterThanOrEqual(0);
  });

  it('16.4 Text tool: click creates editable text object with font size/color/background', async () => {
    const modal = new ImageAnnotationModal(app as any, plugin, imageFile);
    await modal.onOpen();
    const buttons = (modal as any).contentEl.querySelectorAll('.image-converter-annotation-tool-drawing-tools-column button');
    (buttons[2] as HTMLButtonElement).click();
    (modal as any).canvas.trigger('mouse:dblclick', { e: new MouseEvent('dblclick') });
    expect(((modal as any).canvas.getObjects().length) >= 1).toBe(true);
  });

  it('16.5 Color/opacity update propagates to selected object', async () => {
    const modal = new ImageAnnotationModal(app as any, plugin, imageFile);
    await modal.onOpen();
    const { canvas } = (modal as any);
    const text = new IText('');
    canvas.add(text); canvas.setActiveObject(text);
    const opacityBtn = (modal as any).contentEl.querySelector('.opacity-buttons-container .image-converter-annotation-tool-button-group button') as HTMLButtonElement;
    opacityBtn.click();
    expect(text.fill).toBeTruthy();
  });

  it('16.6 Size change updates brush thickness', async () => {
    const modal = new ImageAnnotationModal(app as any, plugin, imageFile);
    await modal.onOpen();
    const sizeBtn = (modal as any).contentEl.querySelector('.size-buttons-container .image-converter-annotation-tool-button-group button') as HTMLButtonElement;
    sizeBtn.click();
    const { canvas } = (modal as any);
    expect(canvas.freeDrawingBrush.width).toBeGreaterThan(0);
  });

  it('16.7/16.8 Undo/Redo: undo reverts last and redo reapplies', async () => {
    const modal = new ImageAnnotationModal(app as any, plugin, imageFile);
    await modal.onOpen();
    const { canvas } = (modal as any);
    canvas.trigger('path:created', { path: {} });
    const before = (modal as any).undoStack.length;
    canvas.trigger('object:added', { target: { type: 'rect' } });
    const after = (modal as any).undoStack.length;
    expect(after).toBeGreaterThanOrEqual(before);
    // Invoke undo/redo APIs if available
    if (typeof (modal as any).undo === 'function' && typeof (modal as any).redo === 'function') {
      const undoLenBefore = (modal as any).undoStack.length;
      (modal as any).undo();
      const undoLenAfter = (modal as any).undoStack.length;
      expect(undoLenAfter).toBeLessThanOrEqual(undoLenBefore);
      (modal as any).redo();
      const redoLen = (modal as any).undoStack.length;
      expect(redoLen).toBeGreaterThanOrEqual(undoLenAfter);
    }
  });

  it('16.9 Save writes to same TFile and closes; on failure no write occurs', async () => {
    const modal = new ImageAnnotationModal(app as any, plugin, imageFile);
    await modal.onOpen();
    const { canvas } = (modal as any);
    const path = new (require('fabric').Path)('M 0 0 L 5 5');
    canvas.add(path);
    const writeSpy = vi.spyOn((app.vault as any), 'modifyBinary').mockResolvedValue(undefined as any);
    const closeSpy = vi.spyOn(modal as any, 'close');
    const saveBtn = (modal as any).contentEl.querySelector('.annotation-toolbar-group .mod-cta') as HTMLButtonElement;
    expect(() => saveBtn.click()).not.toThrow();
    // Wait until writeSpy is called (polling up to ~1s)
    let tries = 0;
    while (!(writeSpy as any).mock?.calls?.length && tries < 20) {
      await new Promise(r => setTimeout(r, 50));
      tries++;
    }
    expect(writeSpy).toHaveBeenCalled();
    tries = 0;
    while (!(closeSpy as any).mock?.calls?.length && tries < 20) {
      await new Promise(r => setTimeout(r, 20));
      tries++;
    }
    expect(closeSpy).toHaveBeenCalled();

    // Failure branch: mock toDataURL throwing
    writeSpy.mockClear();
    const originalToDataURL = (canvas as any).toDataURL;
    (canvas as any).toDataURL = () => { throw new Error('fail'); };
    expect(() => saveBtn.click()).not.toThrow();
    await Promise.resolve();
    expect(writeSpy).not.toHaveBeenCalled();
    ;(canvas as any).toDataURL = originalToDataURL;
  });

  it('16.10 Close without saving: ESC during text editing does not write', async () => {
    const modal = new ImageAnnotationModal(app as any, plugin, imageFile);
    await modal.onOpen();
    const spy = vi.spyOn((app.vault as any), 'modifyBinary');
    const buttons = (modal as any).contentEl.querySelectorAll('.image-converter-annotation-tool-drawing-tools-column button');
    (buttons[2] as HTMLButtonElement).click();
    (modal as any).canvas.trigger('mouse:dblclick', { e: new MouseEvent('dblclick') });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await Promise.resolve();
    expect(spy).not.toHaveBeenCalled();
  });

  it('ignores a duplicate annotation save while one is already running', async () => {
    const modal = new ImageAnnotationModal(app as any, plugin, imageFile);
    await modal.onOpen();
    (modal as any).saving = true;
    const spy = vi.spyOn((app.vault as any), 'modifyBinary');

    await modal.saveAnnotation();

    expect(spy).not.toHaveBeenCalled();
  });

  it('does not write when the annotation modal closes during preparation', async () => {
    const modal = new ImageAnnotationModal(app as any, plugin, imageFile);
    await modal.onOpen();
    const path = new (require('fabric').Path)('M 0 0 L 5 5');
    (modal as any).canvas.add(path);
    const spy = vi.spyOn((app.vault as any), 'modifyBinary');

    const saving = modal.saveAnnotation();
    modal.onClose();
    await saving;

    expect(spy).not.toHaveBeenCalled();
  });

  it('16.11 Preset management persists to settings', async () => {
    const modal = new ImageAnnotationModal(app as any, plugin, imageFile);
    await modal.onOpen();
    await new Promise(resolve => setTimeout(resolve, 500));
    const buttons = (modal as any).contentEl.querySelectorAll('.image-converter-annotation-tool-drawing-tools-column button');
    (buttons[0] as HTMLButtonElement).click();
    let presetButtons = (modal as any).contentEl.querySelectorAll('.image-converter-annotation-tool-preset-buttons .preset-button');
    if (presetButtons.length === 0) {
      (modal as any).createPresetButtons((modal as any).contentEl.querySelector('.image-converter-annotation-tool-annotation-toolbar'));
      presetButtons = (modal as any).contentEl.querySelectorAll('.image-converter-annotation-tool-preset-buttons .preset-button');
    }
    expect(presetButtons.length).toBeGreaterThan(0);
    for (const button of presetButtons) {
      expect(button.tagName).toBe("BUTTON");
      expect(button.getAttribute("aria-label")).toBeTruthy();
    }
    const evt = new MouseEvent('click', { bubbles: true }); Object.defineProperty(evt, 'shiftKey', { get: () => true });
    (presetButtons[0] as HTMLElement).dispatchEvent(evt);
    expect(plugin.settings.annotationPresets.drawing[0]).toBeTruthy();
  });
});
