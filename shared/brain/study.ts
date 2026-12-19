/**
 * Diablo's study session: every few hours it checks what it has learned and learns more.
 * It re-asks a DIFFERENT provider about answers that only one source has given, and works through a
 * curriculum of general questions it does not know yet. Only general questions are ever sent, never the
 * user's own text. Pure planning and scoring logic, unit tested.
 */
import { goodAnswer, recall, type Fact } from "./knowledge";

export const STUDY_EVERY_MS = 6 * 60 * 60 * 1000;
export const STUDY_BUDGET = 12;

export type StudyState = { last: number; runs: number; learned: number; verified: number; asked: number; cursor: number; sync: number };
export const emptyStudy = (): StudyState => ({ last: 0, runs: 0, learned: 0, verified: 0, asked: 0, cursor: 0, sync: 0 });

export const dueForStudy = (state: StudyState, now = Date.now()): boolean => now - state.last >= STUDY_EVERY_MS;

export type Job = { kind: "verify"; id: string; q: string; avoid: string[] } | { kind: "learn"; q: string };

/** General questions Diablo works through to grow: how things work on phones and PCs, everyday know-how, basics of many fields. */
export const CURRICULUM: readonly string[] = [
  "How do I free up storage space on an Android phone?", "Why does an Android phone battery drain quickly and how can it be improved?", "What is the difference between Wi-Fi and mobile data?",
  "How does a phone hotspot work?", "What does clearing an app's cache do?", "What is an APK file?", "What is Play Protect on Android?", "How can I tell if an app is safe to install?",
  "How do I speed up a slow Android phone?", "What is the difference between RAM and storage?", "How do I back up the photos on a phone?", "What does factory reset do?",
  "How does Bluetooth pairing work?", "What is NFC used for on phones?", "What is two-factor authentication and why is it useful?", "How do I make a strong password?",
  "What is phishing and how do I spot it?", "What is a VPN used for?", "How do I free disk space on a Windows 10 PC?", "What is the difference between sleep and hibernate on Windows?",
  "How do I speed up a slow Windows 10 PC?", "What is a firewall?", "How do I take a screenshot on Windows 10?", "What does an SSD do compared with an HDD?",
  "What is cloud storage?", "What is a PDF and how can I make one?", "What is the difference between a .doc and .docx file?", "How do I compress a video without losing much quality?",
  "What is a zip file and why use one?", "How do I write a polite professional email?", "How do I write a good cover letter?", "How do I summarise a long document quickly?",
  "What is the Pomodoro technique?", "How do I build a daily routine that lasts?", "How do I take better notes?", "What is the best way to learn a new language?",
  "How do I prioritise tasks when everything feels urgent?", "What is compound interest?", "What is inflation?", "What is a budget and how do I start one?",
  "What is the difference between saving and investing?", "How do solar panels produce electricity?", "What is the difference between watts and kilowatt-hours?", "How does a solar inverter work?",
  "What is the difference between AC and DC power?", "How does a battery store energy?", "How does GPS work?", "How does a microphone work?",
  "How does speech recognition work?", "What is machine learning?", "What is a large language model?", "What is an API?", "What is an API key?", "What is the difference between HTTP and HTTPS?",
  "What is an IP address?", "What is a router and how does it work?", "How do I convert kilometres to miles?", "How many days are in a leap year cycle?", "What is the metric system?",
  "How do I calculate a percentage?", "How do I calculate the area of a circle?", "What is the Pythagorean theorem?", "What is the speed of light?", "Why is the sky blue?",
  "How does a rainbow form?", "What causes the seasons?", "What causes tides?", "How do vaccines work?", "Why is sleep important?", "How much water should an adult drink daily?",
  "What is a balanced diet?", "How can I reduce eye strain from screens?", "How can sitting posture be improved at a desk?", "What is the difference between a virus and a bacterium?",
  "How do I make a simple weekly meal plan?", "How do I prepare for a job interview?", "How does polite negotiation of a deal work?", "What makes a good presentation?",
  "How do I learn to touch type?", "What is the difference between a CV and a resume?", "What is a spreadsheet formula?", "How do I use VLOOKUP in a spreadsheet?",
  "What is the difference between RAM and ROM?", "What is a processor core?", "What does 4K resolution mean?", "What is the difference between MP3 and WAV audio?",
  "What is JSON?", "What is open source software?", "What is the difference between a website and a web app?", "What is a QR code and how does it work?",
  "How do I read a map and find directions without internet?", "How do time zones work?", "What is daylight saving time?", "What is the difference between weather and climate?",
];

/** Pick this session's jobs: first the answers only one source has given (verified by another provider), then new topics. */
export function planStudy(facts: Fact[], state: StudyState, providers: string[], budget = STUDY_BUDGET): Job[] {
  const jobs: Job[] = [];
  if (providers.length >= 2) {
    const lonely = facts
      .filter((f) => f.status === "tentative" && f.agree === 0 && f.conflict === 0 && providers.some((p) => !f.by.includes(p)))
      .sort((a, b) => a.updated - b.updated)
      .slice(0, Math.ceil(budget / 2));
    for (const f of lonely) jobs.push({ kind: "verify", id: f.id, q: f.q, avoid: f.by });
  }
  const n = CURRICULUM.length;
  for (let i = 0; i < n && jobs.length < budget; i++) {
    const q = CURRICULUM[(state.cursor + i) % n];
    if (!recall(facts, q) || recall(facts, q)!.similarity < 0.85) jobs.push({ kind: "learn", q });
  }
  return jobs;
}

/** How far the cursor moves after a session so the next one starts on new topics. */
export const nextCursor = (state: StudyState, jobs: Job[]): number => (state.cursor + jobs.filter((j) => j.kind === "learn").length + 3) % CURRICULUM.length;

/** The prompt used for study questions: short, factual, general. */
export const studyPrompt = (q: string): string => `Answer in two to four plain sentences, factual and general, no greeting and no questions back: ${q}`;

export const usableStudyAnswer = (a: string): boolean => goodAnswer(a);
