/** Lets background work tell the person something in the chat ("I wrote a note for you: …"). */
type Fn = (text: string) => void;
let listener: Fn | null = null;
const waiting: string[] = [];
export const announce = (text: string): void => { if (listener) listener(text); else waiting.push(text); };
export const onAnnounce = (fn: Fn | null): void => { listener = fn; if (fn) while (waiting.length) fn(waiting.shift() as string); };
