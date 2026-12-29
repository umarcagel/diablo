import { isBackupName } from "./memory-box";

/** Tidying Diablo's own locked backups (chats and settings): keep the newest few, remove the rest only after a yes. */
export const KEEP_BACKUPS = 3;
export const ASK_EVERY_DAYS = 7;
/** A question that was asked but not answered stays open this long. */
export const OPEN_FOR_MS = 3 * 86400000;

export type BackupFile = { name: string; size: number };
export type TidyPlan = { all: number; old: BackupFile[]; bytes: number };

const stamp = (n: string): string => {
  const m = /(\d{4}-\d{2}-\d{2})(?: (\d{4}))?/.exec(n);
  return m ? `${m[1]} ${m[2] ?? "0000"}` : "";
};

export function tidyPlan(files: BackupFile[], keep = KEEP_BACKUPS): TidyPlan {
  const mine = files.filter((f) => isBackupName(f.name)).sort((a, b) => stamp(b.name).localeCompare(stamp(a.name)));
  const old = mine.slice(keep);
  return { all: mine.length, old, bytes: old.reduce((s, f) => s + f.size, 0) };
}

export const askDue = (now: number, lastAsked: number, days = ASK_EVERY_DAYS): boolean => now - lastAsked >= days * 86400000;

export const mbText = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1048576))} MB`;

export function tidyQuestion(p: TidyPlan, keep = KEEP_BACKUPS): string {
  return `You have ${p.all} Diablo backups of your chats and settings on this phone. Delete all but the latest ${keep}, which frees about ${mbText(p.bytes)}? Reply yes to delete them, or no to keep everything. Your notes, files and other backups are not touched.`;
}

export const isTidyRequest = (t: string): boolean => /\b(clean|clear|tidy|delete|remove|trim)\b.{0,30}\b(old\s+)?(diablo\s+)?backups?\b/i.test(t) || /\bbackups?\b.{0,20}\b(clean\s?up|tidy|too many)\b/i.test(t);

export const isYes = (t: string): boolean => /^\s*(yes|yeah|yep|yup|ok|okay|sure|go ahead|do it|delete them|confirm)\b/i.test(t);
export const isNo = (t: string): boolean => /^\s*(no|nope|nah|not now|cancel|keep|don'?t)\b/i.test(t);
