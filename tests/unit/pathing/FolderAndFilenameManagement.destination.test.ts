import { describe, it, expect, beforeEach } from 'vitest';
import { FolderAndFilenameManagement } from '../../../src/local/FolderAndFilenameManagement';
import { VariableProcessor } from '../../../src/local/VariableProcessor';
import { SupportedImageFormats } from '../../../src/local/SupportedImageFormats';
import { DEFAULT_SETTINGS } from '../../../src/settings/defaults';
import type { LocalConversionSettings, LocalDestinationSettings, LocalFilenameSettings } from '../../../src/settings/types';
import { fakeApp, fakeTFile, fakeVault } from '../../factories/obsidian';

function makeDeps(opts?: { attachmentFolderPath?: string }) {
  const vault = fakeVault({ attachmentFolderPath: opts?.attachmentFolderPath ?? 'attachments' });
  const app = fakeApp({ vault }) as any;
  const supported = new SupportedImageFormats(app);
  const settings = { ...DEFAULT_SETTINGS } as any;
  const vp = new VariableProcessor(app, settings);
  const ffm = new FolderAndFilenameManagement(app, settings, supported, vp);
  return { app, supported, settings, vp, ffm };
}

function installMomentStub() {
  (globalThis as any).moment = ((input?: any) => {
    const api: any = {
      format: (fmt: string) => '2025-01-02',
      add: () => api,
      subtract: () => api,
      startOf: () => api,
      endOf: () => api,
      daysInMonth: () => 31,
      week: () => 1,
      quarter: () => 1,
      calendar: () => '2025-01-02 12:00',
      fromNow: () => 'in a few seconds'
    };
    return api;
  }) as any;
}

describe('FolderAndFilenameManagement destination resolution', () => {
  let active: any;
  beforeEach(() => {
    installMomentStub();
    active = fakeTFile({ path: 'Notes/Topic/Active.md', name: 'Active.md', basename: 'Active', parent: { path: 'Notes/Topic', name: 'Topic', parent: { path: 'Notes', name: 'Notes', parent: { path: '/', name: '/', parent: null, children: [] } as any, children: [] } as any, children: [] } as any });
  });

  it("keeps conflict decisions separate from native attachment path selection", async () => {
    const { app, ffm } = makeDeps();
    let calls = 0;
    app.fileManager.getAvailablePathForAttachment = async (filename: string, source: string) => {
      calls++;
      expect([filename, source]).toEqual(["img.png", "Notes/Topic/Active.md"]);
      return "native/folder/img 7.png";
    };
    const file = new File(["test"], "img.png", {type: "image/png"});
    const conversion = { ...DEFAULT_SETTINGS.localProcessing.conversion, outputFormat: "NONE" as const };
    const filename = { ...DEFAULT_SETTINGS.localProcessing.filename, customTemplate: "{imagename}" };
    const batch = {};
    const [result] = await Promise.all([file,file].map(input =>
      ffm.determineDestination(input, active, conversion, filename, {type:"DEFAULT"}, batch)));
    expect(calls).toBe(1);
    expect(result).toMatchObject({destinationPath:"native/folder", newFilename:"img.png"});
  });

  it("uses the same root-relative folders in previews and actual destinations", async () => {
    const { ffm, vp } = makeDeps();
    const file = new File(["test"], "img.png", {type:"image/png"});
    const conversion = { ...DEFAULT_SETTINGS.localProcessing.conversion, outputFormat: "NONE" as const };
    const filename = { ...DEFAULT_SETTINGS.localProcessing.filename, customTemplate: "{folder:2}-{imagename}" };
    const customTemplate = "{directory:2}/附件";
    const dest = await ffm.determineDestination(file, active, conversion, filename, { type: "CUSTOM",customTemplate });
    expect(dest.destinationPath).toBe(vp.previewFolders(customTemplate,active.path,true));
    expect(dest.newFilename).toBe("Topic-img.png");
    await expect(ffm.determineDestination(file,active,conversion,{...filename,customTemplate},{type:"ROOT"}))
      .rejects.toThrow(/directory/);
  });

  it('3.1 DEFAULT uses attachmentFolderPath; resolves relative ./ under active note parent', async () => {
    const { ffm } = makeDeps({ attachmentFolderPath: './assets' });
const file = new File([new Uint8Array([1])], 'img.png', { type: 'image/png' });
    const conv: LocalConversionSettings = { ...DEFAULT_SETTINGS.localProcessing.conversion };
    const fname: LocalFilenameSettings = { customTemplate: '{imagename}', skipRenamePatterns: '', conflictResolution: 'increment' };
    const folder: LocalDestinationSettings = { type: 'DEFAULT' };
    const res = await ffm.determineDestination(file, active as any, conv, fname, folder);
    expect(res.destinationPath).toBe('Notes/Topic/assets');
  });

  it('3.2 ROOT resolves to vault root path', async () => {
    const { ffm } = makeDeps();
    const file = new File([new Uint8Array([1])], 'img.png', { type: 'image/png' });
    const conv: LocalConversionSettings = { ...DEFAULT_SETTINGS.localProcessing.conversion };
    const fname: LocalFilenameSettings = { customTemplate: '{imagename}', skipRenamePatterns: '', conflictResolution: 'increment' };
    const folder: LocalDestinationSettings = { type: 'ROOT' };
    const res = await ffm.determineDestination(file, active as any, conv, fname, folder);
    expect(res.destinationPath).toBe('/');
  });

  it('3.3 CURRENT resolves to active note parent', async () => {
    const { ffm } = makeDeps();
    const file = new File([new Uint8Array([1])], 'img.png', { type: 'image/png' });
    const conv: LocalConversionSettings = { ...DEFAULT_SETTINGS.localProcessing.conversion };
    const fname: LocalFilenameSettings = { customTemplate: '{imagename}', skipRenamePatterns: '', conflictResolution: 'increment' };
    const folder: LocalDestinationSettings = { type: 'CURRENT' };
    const res = await ffm.determineDestination(file, active as any, conv, fname, folder);
    expect(res.destinationPath).toBe('Notes/Topic');
  });

  it('3.4 SUBFOLDER processes template, sanitizes segments, and joins under active parent', async () => {
    const { ffm } = makeDeps();
    const file = new File([new Uint8Array([1])], 'img.png', { type: 'image/png' });
    const conv: LocalConversionSettings = { ...DEFAULT_SETTINGS.localProcessing.conversion };
    const fname: LocalFilenameSettings = { customTemplate: '{imagename}', skipRenamePatterns: '', conflictResolution: 'increment' };
    const folder: LocalDestinationSettings = { type: 'SUBFOLDER', subfolderTemplate: '{notename}/pics:*?' };
    const res = await ffm.determineDestination(file, active as any, conv, fname, folder);
    // Invalid characters :*? mapped to underscores and preserved (no collapsing)
    expect(res.destinationPath).toBe('Notes/Topic/Active/pics___');
  });

  it('3.5 CUSTOM without template falls back to default attachment folder', async () => {
    const { ffm } = makeDeps({ attachmentFolderPath: 'attachments' });
    const file = new File([new Uint8Array([1])], 'img.png', { type: 'image/png' });
    const conv: LocalConversionSettings = { ...DEFAULT_SETTINGS.localProcessing.conversion };
    const fname: LocalFilenameSettings = { customTemplate: '{imagename}', skipRenamePatterns: '', conflictResolution: 'increment' };
    const folder: LocalDestinationSettings = { type: 'CUSTOM' };
    const res = await ffm.determineDestination(file, active as any, conv, fname, folder);
    expect(res.destinationPath).toBe('attachments');
  });

  it('keeps an extensionless image name and derives its real extension in ORIGINAL mode', async () => {
    const { ffm } = makeDeps();
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    );
    const file = new File([png], 'clipboard-image', { type: 'application/octet-stream' });
    const conv: LocalConversionSettings = {
      ...DEFAULT_SETTINGS.localProcessing.conversion,
      outputFormat: 'ORIGINAL'
    };
    const fname: LocalFilenameSettings = {
      customTemplate: '',
      skipRenamePatterns: '',
      conflictResolution: 'increment'
    };

    const res = await ffm.determineDestination(file, active, conv, fname, { type: 'CURRENT' });

    expect(res.newFilename).toBe('clipboard-image.png');
  });

  it('does not create a dot-only hidden filename when converting an extensionless image', async () => {
    const { ffm } = makeDeps();
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'camera', { type: 'image/jpeg' });
    const conv: LocalConversionSettings = {
      ...DEFAULT_SETTINGS.localProcessing.conversion,
      outputFormat: 'WEBP'
    };
    const fname: LocalFilenameSettings = {
      customTemplate: '',
      skipRenamePatterns: '',
      conflictResolution: 'increment'
    };

    const res = await ffm.determineDestination(file, active, conv, fname, { type: 'CURRENT' });

    expect(res.newFilename).toBe('camera.webp');
  });

  it('3.12 combinePath normalizes and handles root base', () => {
    const { ffm } = makeDeps();
    expect(ffm.combinePath('/', 'file.png')).toBe('/file.png');
    expect(ffm.combinePath('Folder', 'file.png')).toBe('Folder/file.png');
  });
});
