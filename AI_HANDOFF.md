# Diablo 1.0.6 Source Handoff

This archive contains the Diablo 1.0.6 application source code.

## Project

- Framework: Expo + React Native + TypeScript
- Android target: Android 14, Samsung Galaxy A06, 4 GB RAM
- AI provider: OpenRouter through the backend proxy
- Core capabilities: text chat, Android voice recording, transcription route, spoken replies, primordial-demon visual theme, top-left menu, OpenRouter settings panel
- Latest managed checkpoint: `740cab0` — `Complete Diablo voice loop and demon theme`

## Run locally

1. Install Node.js and pnpm.
2. From the project root, run `pnpm install`.
3. Configure the protected OpenRouter credential in the backend environment. Do not put the key in the mobile bundle or commit it to Git.
4. Start the development environment with `pnpm dev`.
5. Use Expo Go or the project's Android development build to test native microphone and speech behavior.
6. Run `pnpm check` and `pnpm lint` before making a handoff.

## Important files

- `app/(tabs)/index.tsx` — main Diablo workspace and voice/chat UI
- `server/routers.ts` — tRPC procedures, including OpenRouter chat and transcription routes
- `server/_core/voiceTranscription.ts` — audio transcription backend helper
- `app.config.ts` — Expo app configuration and Android permissions/branding
- `app/_layout.tsx` — root navigation and status-bar behavior
- `theme.config.js` — primordial-demon color system
- `plan.md` — implementation plan
- `TODO.md` — product acceptance criteria and remaining work

## Security note

This archive intentionally excludes dependencies, Git metadata, local Expo state, environment files, and API keys. Any AI agent receiving this archive must configure secrets through a secure environment mechanism rather than hard-coding them.

## 1.0.6 changes (strategy: OpenClaw -> Diablo)

Backend environment (set as secrets, never in the app):
- `OPENROUTER_API_KEY` - chat, the agent loop, and now voice transcription.
- `OPENROUTER_STT_MODEL` - optional, defaults to `openai/whisper-1`.

### Next-update priorities
- **Voice-to-text**: transcription previously depended only on the Manus "Forge" service, so on any other backend it failed with an error whose reason was dropped before reaching the phone. It now uses OpenRouter's `/audio/transcriptions` with the same key as chat, falls back to Forge, and returns an actionable message (`[CODE]` suffix) for: not configured, rejected key, empty/too-short audio, no speech, timeout.
- A transcript is always shown first ("I heard...", editable, 4 s auto-send countdown that can be turned off in Voice settings). Failures send nothing, keep the recording, and offer Play / Retry / Dismiss.
- Safe diagnostics: `lib/voice/diagnostics.ts` (phone, shown in Voice settings) and `[voice]` log lines on the server. They hold stage, size, timing and a short reason only - never audio, transcripts or keys.
- **Conversation view**: auto-follows the newest message; preserves position while the user reads history; jump-to-latest arrow (`components/chat-list.tsx`, logic in `shared/scroll-follow.ts`).
- **No casual clear**: the top-right button now stops speech or repeats the last reply. Deletion lives only in Menu > Data & backup > "Delete conversation history..." with a confirmation dialog.
- **Persistence**: conversation is stored locally (`lib/storage/store.ts`) with a previous-copy fallback and automatic archiving; history survives restarts.
- **Export/import**: versioned JSON (`shared/backup.ts`), validated before applying, merge-only, undoable.

### Phase 1 - agent core
- `server/agent/run.ts`: typed tool loop (`ai.agentStep`), timeouts, retries, tool-less fallback, step budget, rate limit.
- `shared/agent-tools.ts`: registry, default-deny, strict argument validation. Tools: time, calculator (server); notes, tasks, remember/recall/forget (device, local storage). `forget_memory` needs in-app confirmation.
- Web search/fetch intentionally NOT added yet (needs an SSRF-safe fetcher and a search provider choice).

### Phase 2 - memory (foundation)
Profile + long-term layers with provenance and timestamps, relevant slice sent each turn, "remember / what do you remember / forget" via tools, memory viewer in Data & backup. Storage is AsyncStorage JSON for now; SQLite+FTS is the next step.

### Phase 4 (partial)
Local voice commands ("stop", "repeat that"), speech chunking, interrupt by tapping the mic, 60 s recording cap.

### Testing
`tests/*.test.ts` (vitest): scroll-follow, calculator, voice commands, storage/backup, agent loop, transcription. They were run in a sandbox with a minimal stand-in runner; run `pnpm test` and `pnpm check` for real. The UI has not been run on a device.

### Not done yet
Skills (Phase 3), reminders/schedules (Phase 5), channels (Phase 6), audit log and per-skill permissions (Phase 7), file-based export (needs `expo-sharing`/`expo-document-picker` added with `pnpm add`), SQLite memory, web tools.
