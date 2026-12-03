/** Access to the phone's read-aloud service (modules/diablo-reader). Null on builds without it. */
export type NativeReader = {
  extractPdfText(uri: string): Promise<string>;
  /** Newer builds only: the same text with a form-feed between pages. */
  extractPdfPages?(uri: string): Promise<string>;
  readZipText(uri: string, patterns: string[]): Promise<string>;
  start(id: string, title: string, text: string, startChunk: number): boolean;
  resumeDoc(id: string): boolean;
  control(cmd: string): string;
  status(): string;
  library(): string;
  removeDoc(id: string): void;
};

export function nativeReader(): NativeReader | null {
  try {
    const m = (globalThis as unknown as { expo?: { modules?: { DiabloReader?: NativeReader } } }).expo?.modules?.DiabloReader;
    return m ?? null;
  } catch {
    return null;
  }
}
