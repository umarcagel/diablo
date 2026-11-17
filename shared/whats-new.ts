/** Release notes and the tester guide, in plain words. Pure data and helpers, unit tested. */
export type Release = { version: string; title: string; items: string[] };
export type InfoSection = { heading: string; lines: string[] };

export const RELEASES: readonly Release[] = [
  { version: "1.41.0", title: "A proper Attach menu, Word and Excel files", items: ["Fixed: the Attach menu was missing its \"PDF, text or video file\" option since 1.38.0 (Android only shows three buttons in a pop-up). Attach is now a proper sheet with all four choices.", "New: attach Word (.docx) and Excel (.xlsx) files. Diablo reads them on the phone and sends only the text to the AI.", "You can tick up to four files at once in the file chooser. Files that can't be read are named, and the rest are still attached.", "Older Word/PowerPoint files (.doc, .ppt, .pptx) and password-protected files can't be read yet: save them as .docx or PDF first."] },
  { version: "1.40.0", title: "Share to Diablo", items: ["Diablo now appears in the Android Share menu. Share text, a link, one or many pictures, or a PDF from any app (Chrome, Gallery, Files, WhatsApp and so on).", "Diablo then asks what you'd like: save as a note, add as a task, read it aloud, ask Diablo about it, make a PDF from the pictures, or show it to Diablo.", "Nothing is sent to an AI unless you choose to ask Diablo. Shared text is treated as information, never as instructions."] },
  { version: "1.39.0", title: "Screenshots and speaking up", items: ["Diablo now looks at your new screenshots (using the phone's own text reading) for things like dates and appointments, and asks \"Is this a task?\" in Tasks & inbox. It never adds anything without your yes.", "Screenshots are only read, never changed or deleted. Anything that looks like a password, card number or security code is skipped completely. You can switch this off in Tasks & inbox.", "Diablo speaks up, briefly, when something is wrong: alarms that Android won't let ring on time, Google Drive notes sync that keeps failing, or three or more overdue tasks. At most two notices a day, and the same problem is raised again only after three days.", "Needs \"all files\" access (the same one used for finding files)."] },
  { version: "1.38.0", title: "Many pictures into one PDF", items: ["New: tap the attach button and choose \"Many pictures into one PDF\" (or say \"make a PDF from pictures\"). Tick up to 200 pictures from your gallery.", "Put them in order, remove any, give the PDF a name and tap Make PDF. It shows progress and has a Stop button.", "The PDF is saved in Downloads/Diablo PDFs and you can open or share it straight away. It all happens on the phone: nothing is sent to an AI.", "The assistant's own \"newest pictures to PDF\" now accepts up to 200 pictures instead of 30."] },
  { version: "1.37.0", title: "Read aloud", items: ["Ask Diablo to read a PDF of any length, a web article or a note aloud. The phone's own voice does the reading, so the text never goes to an AI.", "It keeps reading with the screen off, with Back, Pause, Next and Stop on the notification, and remembers where you stopped.", "Say \"pause\", \"continue reading\", \"go back\", \"skip\", \"faster\", \"slower\" or \"where am I\" and it answers instantly.", "Scanned PDFs (pictures of pages) can't be read aloud yet."] },
  { version: "1.36.0", title: "Inbox, weekly review and quiet controls", items: ["New Tasks & inbox screen: Diablo looks through your notes for dates and asks \"Is this a task?\". It never adds anything without your yes, shows where each suggestion came from, and has Undo.", "Say \"let's triage\" and Diablo goes through your tasks and suggestions one at a time.", "Say \"hush reminders until 3pm\", postpone or drop a task by voice. A task postponed three times triggers a question about changing the plan.", "A Sunday 17:00 weekly review lists open tasks and brings back an old note or two.", "Choose the daily reminder hour and quiet hours in the Tasks & inbox screen."] },
  { version: "1.35.0", title: "Tasks that remind you every day", items: ["Tasks now remind you every day at 11:00 until you say they are done, even when Diablo is closed, with the task text on the lock screen.", "Gentle at first, firmer after 3 days, and after a week Diablo asks: do it, split it, hand it off, or drop it?", "Tasks with a date get reminders 7, 3 and 1 days before and on the day. Tap a reminder to answer Done, Tomorrow or Drop.", "If notifications or battery settings would stop reminders, Diablo tells you.", "Diablo now follows a written prime directive: never let things slip, never mark things done by itself, ask before assuming."] },
  { version: "1.34.0", title: "Notes with titles, synced to Drive", items: ["A new Notes screen (Menu, More settings, Notes): titles, search, pin, edit, and a recycle bin that keeps deleted notes for 30 days.", "Notes are kept in step with a Google Drive folder called Diablo Notes, in both directions. If a note is changed in two places, the newest wins and the other is kept as a copy. Nothing is lost silently.", "You can ask Diablo to read, add to, change or delete a note by voice. It asks before changing or deleting."] },
  { version: "1.33.3", title: "Security update", items: ["Updated three packages inside the app that had known security findings (tRPC, nanoid, decode-uri-component). Nothing changes in how Diablo works."] },
  { version: "1.33.2", title: "No more stuck screen", items: ["Diablo now opens the right app (Chrome, not Chrome Customizations) when you ask for an app's settings, and does one app at a time.", "A Stop button appears on the main screen while Diablo is working, and a stuck job gives up by itself after about 4 minutes without progress.", "An approval box can no longer get lost while you are in another app."] },
  { version: "1.33.1", title: "Menu fix", items: ["The side menu now scrolls, so About Diablo AI, What's new and the Tester guide can always be reached."] },
  { version: "1.33.0", title: "Easier to find things", items: ["The menu now starts with Workspace, Browser, Alarms and AI providers.", "Prices Diablo collected, and your last report, are still there after you close the app.", "This What's new page and a Tester guide."] },
  { version: "1.32.0", title: "Safer", items: ["Text from websites and Drive files can no longer pretend to be your instructions.", "Reports with unusual characters now always open in Excel."] },
  { version: "1.31.0", title: "Reports", items: ["Ask for a PDF, Excel or CSV report of what Diablo found. Files are saved in Downloads, Diablo Reports.", "Share a report, open it, or send it to Google Sheets or Drive.", "The Results list in the browser has Make PDF report and Make Excel file buttons."] },
  { version: "1.30.0", title: "Videos", items: ["Attach a video or give a YouTube link and ask questions about it (needs a free Gemini key)."] },
  { version: "1.29.0", title: "Price comparison", items: ["Diablo can visit several shops, read the prices and rank them, cheapest first, one table per currency."] },
  { version: "1.28.0", title: "Fixes", items: ["Stop now really stops the browser.", "Opening the first search result works, and voice starts faster."] },
  { version: "1.26.0", title: "Diablo's browser", items: ["Open websites, search, read pages and click, with you watching and able to take over at any time."] },
];

const part = (v: string) => v.split(".").map((n) => Number.parseInt(n, 10) || 0);
export function compareVersions(a: string, b: string): number {
  const x = part(a);
  const y = part(b);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0) ? -1 : 1;
  return 0;
}

/** What the person has not seen yet: newer than the last version they saw, up to the current one. Nothing seen before gives only the latest. */
export function releasesSince(lastSeen: string | null, current: string, all: readonly Release[] = RELEASES): Release[] {
  const upTo = all.filter((r) => compareVersions(r.version, current) <= 0);
  if (!lastSeen) return upTo.slice(0, 1);
  return upTo.filter((r) => compareVersions(r.version, lastSeen) > 0);
}

export function releaseSections(list: readonly Release[]): InfoSection[] {
  return list.map((r) => ({ heading: `${r.version} · ${r.title}`, lines: r.items }));
}

export const TESTER_GUIDE: readonly InfoSection[] = [
  { heading: "What Diablo is", lines: ["A voice-first assistant on your phone. Talk or type. It can set alarms, keep notes, look things up, browse websites, compare prices, watch videos and make reports."] },
  { heading: "First steps", lines: ["1. Open the menu, then AI providers, and paste at least one key (Gemini or Groq are free). Keys are pasted here only and stay on your phone.", "2. Go back to Workspace and say or type what you need.", "3. Voice: Diablo shows what it heard before sending, so you can fix it."] },
  { heading: "Things to try", lines: ["\"Set an alarm for 6 tomorrow.\"", "\"Search the browser for the cheapest 5kVA inverter in Nigeria.\" Then open the browser menu, then Results.", "\"Make a PDF report of those prices.\"", "Attach a short video and ask what happens in it."] },
  { heading: "Staying in control", lines: ["Diablo asks before it sends, pays, deletes, uploads or changes anything.", "It never types passwords, card details or security codes. You do those yourself.", "The Stop button in the browser stops it immediately.", "Skills can be switched off one by one under Skills."] },
  { heading: "Privacy", lines: ["Chats, notes, memories and alarms are stored on your phone only.", "What you ask goes to the AI provider you added (Gemini, Groq, Mistral or OpenRouter) to get a reply. Videos and Google features are used only when you ask for them.", "Reports are saved in Downloads, Diablo Reports. Delete them any time.", "Diablo has no account and no tracking."] },
  { heading: "Reporting a problem", lines: ["Open the menu, then About Diablo AI, then Copy tester info, and paste it with what you were doing. It contains no keys, chats or files."] },
];
