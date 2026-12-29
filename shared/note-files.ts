/**
 * Notes, one file per note.
 *
 * Before this, every note lived inside one long stored value. Once that value grew past what Android can open in one go,
 * the whole list looked empty and new notes would not save. Now a note is its own small file, so size never blocks anything.
 *
 * This module is pure: it works through a tiny file interface, so it can be tested without a phone.
 * Nothing is ever hard-deleted here: a note that leaves the list is moved to removed/, and the old single-value copy is never touched.
 */
export type FS = {
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
  move(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  list(dir: string): Promise<string[]>;
  ensureDir(dir: string): Promise<void>;
};

export type NoteFiles = {
  /** The whole list as JSON text (what the single stored value used to hold), or null when there are no notes. */
  load(): Promise<string | null>;
  /** Saves the whole list: only changed notes are written. Throws on text that is not a list of notes. */
  save(text: string): Promise<void>;
};

const safeName = (id: string): string => id.replace(/[^A-Za-z0-9_-]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);

function parseList(text: string): { id: string }[] | null {
  try {
    const v: unknown = JSON.parse(text);
    if (!Array.isArray(v)) return null;
    return v.every((n) => !!n && typeof n === "object" && typeof (n as { id?: unknown }).id === "string") ? (v as { id: string }[]) : null;
  } catch {
    return null;
  }
}

export function createNoteFiles(fs: FS, dir: string, readLegacy: () => Promise<string | null>, now: () => number = Date.now): NoteFiles {
  const file = (id: string) => `${dir}/n-${safeName(id)}.json`;
  const ORDER = `${dir}/_order.json`;
  const MARK = `${dir}/_migrated`;
  const REV = `${dir}/_rev`;
  let cache: Map<string, string> | null = null;
  let order: string[] = [];
  let cachedRev = "";
  let chain: Promise<unknown> = Promise.resolve();
  const turn = <T>(job: () => Promise<T>): Promise<T> => {
    const next = chain.then(job, job);
    chain = next.catch(() => undefined);
    return next;
  };

  const bump = async () => {
    cachedRev = `${now()}-${Math.floor(Math.random() * 1e9)}`;
    await fs.write(REV, cachedRev);
  };

  async function readAll(): Promise<void> {
    const names = await fs.list(dir);
    const byId = new Map<string, string>();
    for (const name of names) {
      const m = /^n-(.+)\.json(\.tmp)?$/.exec(name);
      if (!m) continue;
      if (m[2] && names.includes(`n-${m[1]}.json`)) continue; // an old half-written copy; the real file wins
      const text = await fs.read(`${dir}/${name}`);
      if (!text) continue;
      const note = parseList(`[${text}]`)?.[0];
      if (note) byId.set(note.id, text);
    }
    let saved: string[] = [];
    try {
      const raw = await fs.read(ORDER);
      const v: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(v)) saved = v.filter((x): x is string => typeof x === "string");
    } catch {
      saved = [];
    }
    const ids = saved.filter((id) => byId.has(id));
    const rest = [...byId.keys()].filter((id) => !ids.includes(id)).sort();
    order = [...ids, ...rest];
    cache = byId;
    cachedRev = (await fs.read(REV)) ?? "";
  }

  const assembled = (): string | null => (cache && order.length ? `[${order.map((id) => cache!.get(id)).join(",")}]` : null);

  async function replaceFile(id: string, text: string): Promise<void> {
    const target = file(id);
    const tmp = `${target}.tmp`;
    await fs.write(tmp, text);
    await fs.remove(target);
    await fs.move(tmp, target);
  }

  async function migrate(): Promise<boolean> {
    if ((await fs.read(MARK)) !== null) return true;
    const legacy = await readLegacy(); // an unreadable value throws here: nothing is changed or saved over
    await fs.ensureDir(dir);
    if (legacy === null || !legacy.trim()) {
      await fs.write(MARK, "0");
      return true;
    }
    const list = parseList(legacy);
    if (!list) return false; // damaged old value: leave it alone, the app's recovery copy handles it
    for (const n of list) await fs.write(file(n.id), JSON.stringify(n));
    await fs.write(ORDER, JSON.stringify(list.map((n) => n.id)));
    await bump();
    await readAll();
    if (cache!.size !== new Set(list.map((n) => n.id)).size) throw new Error("Notes were not copied completely, so nothing was switched over.");
    await fs.write(MARK, String(list.length));
    return true;
  }

  return {
    load: () =>
      turn(async () => {
        if (!(await migrate())) return readLegacy();
        const rev = (await fs.read(REV)) ?? "";
        if (!cache || rev !== cachedRev) await readAll();
        return assembled();
      }),
    save: (text) =>
      turn(async () => {
        const list = parseList(text);
        if (!list) throw new Error("That is not a list of notes, so it was not saved.");
        if (!(await migrate())) {
          // The old value is damaged. It stays untouched as a snapshot; the new list starts the files.
          await fs.ensureDir(dir);
          await fs.write(MARK, "0");
        }
        const rev = (await fs.read(REV)) ?? "";
        if (!cache || rev !== cachedRev) await readAll();
        const next = new Map<string, string>();
        for (const n of list) {
          const json = JSON.stringify(n);
          next.set(n.id, json);
          if (cache!.get(n.id) !== json) await replaceFile(n.id, json);
        }
        const gone = [...cache!.keys()].filter((id) => !next.has(id));
        if (gone.length) await fs.ensureDir(`${dir}/removed`);
        for (const id of gone) await fs.move(file(id), `${dir}/removed/${safeName(id)}-${now()}.json`);
        const ids = list.map((n) => n.id);
        if (JSON.stringify(ids) !== JSON.stringify(order)) await fs.write(ORDER, JSON.stringify(ids));
        await bump();
        cache = next;
        order = ids;
      }),
  };
}

/** Some stored values are an object keyed by id, not a list. They are filed as a list of {id, v} and put back as an object. */
export const keyedAdapter = {
  toList: (text: string): string => {
    const o: unknown = JSON.parse(text);
    return o && typeof o === "object" && !Array.isArray(o) ? JSON.stringify(Object.entries(o).map(([id, v]) => ({ id, v }))) : text;
  },
  fromList: (text: string): string => {
    const a = JSON.parse(text) as { id: string; v: unknown }[];
    return JSON.stringify(Object.fromEntries(a.map((e) => [e.id, e.v])));
  },
};
