/** Access to the phone's video reader (modules/diablo-media). Returns null on builds without it. */
export type NativeMedia = {
  videoInfo(uri: string): Promise<{ durationMs: number; width: number; height: number }>;
  extractFrames(uri: string, timesMs: number[], maxWidth: number): Promise<{ atMs: number; data: string }[]>;
  /** Lays out a report (shared/report.ts PdfJson as a string) and returns the PDF as base64. */
  renderReportPdf(json: string): Promise<string>;
  /** Copies a private file into Downloads/<folder>. */
  copyToDownloads(src: string, name: string, mime: string, folder: string): Promise<{ uri: string; path: string }>;
  /** Saves a file into Downloads/Diablo Reports. */
  saveFile(name: string, mime: string, base64: string): Promise<{ uri: string; path: string }>;
  /** One PDF from many pictures, saved in Downloads/Diablo PDFs. */
  picturesToPdf(urisJson: string, name: string): Promise<{ uri: string; path: string; pages: number; skipped: number }>;
  cancelPicturesPdf(): void;
  addListener?(event: "pdfProgress", cb: (e: { done: number; total: number }) => void): { remove(): void };
  musicShow?(title: string, artist: string, playing: boolean): boolean;
  musicHide?(): boolean;
  immersive?(on: boolean): boolean;
  readStorage?(key: string): Promise<string | null>;
  dbBytes?(): number;
  addListener?(event: "musicButton", cb: (e: { action: string }) => void): { remove(): void };
  addListener?(event: "sharedReceived", cb: (e: { at: number }) => void): { remove(): void };
  takeShared(): Promise<string>;
  shareUri(uri: string, mime: string, title: string): boolean;
  openUri(uri: string, mime: string): boolean;
};

export function nativeMedia(): NativeMedia | null {
  try {
    const m = (globalThis as unknown as { expo?: { modules?: { DiabloMedia?: NativeMedia } } }).expo?.modules?.DiabloMedia;
    return m ?? null;
  } catch {
    return null;
  }
}
