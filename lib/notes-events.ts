/** Lets the screen and the sync know that notes changed, without the tools knowing about either. */
type Listener = () => void;
const listeners = new Set<Listener>();

export function onNotesChanged(fn: Listener): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function notesChanged(): void {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      // a screen that fails to refresh must not break saving a note
    }
  }
}
