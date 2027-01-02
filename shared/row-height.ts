/**
 * Fixed row heights for long lists. A list whose rows all have a height known in advance never has to guess where things are, so the
 * scroll position, the scroll bar and the glider stay exact and nothing shifts while you scroll. The heights follow the text size
 * (the phone's own text size times Diablo's Files text size), so big text is never cut off.
 */
export const ceil1 = (n: number): number => Math.ceil(n);

/** `fixed` is the part that does not grow with text (padding, icons), `text` the part that does, `k` the text factor. */
export const rowHeight = (fixed: number, text: number, k: number): number => ceil1(fixed + text * Math.max(1, k));

/** Where each row starts, for a list of rows with the same height. */
export const evenLayout = (length: number, head = 0) => (_data: unknown, index: number) => ({ length, offset: head + length * index, index });

/** Files list row: a one-line name, a one-line hint, paddings. Never shorter than the old minimum of 68. */
export const fileRowHeight = (k: number): number => Math.max(68, rowHeight(17, 22.1 + 18, k));
/** Files grid cell (three across): a square picture, paddings and a two-line name. */
export const fileCellHeight = (cell: number, k: number): number => ceil1(cell - 14 + 16 + 4 + 31.2 * Math.max(1, k));
/** Phone-notes row: title, two lines of text, a small line. */
export const deviceNoteHeight = (k: number): number => rowHeight(20, 19.5 + 36 + 15.3, k);
/** Notes list row: title, up to three lines of text (when snippets are on), the date. */
export const noteRowHeight = (snippets: boolean, k: number): number => (snippets ? rowHeight(33, 121.3, k) : rowHeight(33, 48.3, k));
