/**
 * When the saved list of the phone's files is read again. It is kept for good; it is walked through again only when the last
 * walk is more than 6 hours old, and in between only files Android says are new are added. Pure code, unit tested.
 */
export const REFRESH_HOURS = 6;
export const dueForRefresh = (last: number, now: number): boolean => !last || now < last || now - last > REFRESH_HOURS * 3_600_000;
/** Seconds to look back for new files: from the last check (a minute earlier to be safe), or a day when there was none. */
export const sinceSeconds = (lastCheck: number, now: number): number => Math.max(0, Math.floor((lastCheck > 0 ? lastCheck - 60_000 : now - 86_400_000) / 1000));
