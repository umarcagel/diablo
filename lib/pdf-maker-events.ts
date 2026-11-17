/** Lets the AI tool (or anything else) ask the screen to open the pictures-to-PDF maker. */
let opener: (() => void) | null = null;
export function setPdfMakerOpener(fn: (() => void) | null): void {
  opener = fn;
}
export function requestPdfMaker(): boolean {
  if (!opener) return false;
  opener();
  return true;
}
