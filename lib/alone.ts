import { kv } from "./storage";
import { addAI, addTurn, aloneText, dayKey, parseAlone, type AloneDay } from "../shared/alone";

const KEY = "diablo.alone.v1";
let seenTurn = -1, seenAI = -1;
async function load(): Promise<AloneDay[]> { try { return parseAlone(JSON.parse((await kv.getItem(KEY)) ?? "[]")); } catch { return []; } }
const save = (l: AloneDay[]) => kv.setItem(KEY, JSON.stringify(l)).catch(() => undefined);
/** One request from the user (counted once per turn id). */
export async function noteTurn(id: number): Promise<void> { if (id === seenTurn) return; seenTurn = id; await save(addTurn(await load(), dayKey(new Date()))); }
/** This turn needed an AI model (counted once per turn id, however many calls it made). */
export async function noteAI(id: number): Promise<void> { if (id === seenAI) return; seenAI = id; await save(addAI(await load(), dayKey(new Date()))); }
export async function aloneReply(): Promise<string> { return aloneText(await load()); }
