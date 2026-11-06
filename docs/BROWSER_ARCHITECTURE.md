# Diablo browser, research and video: architecture note (phase 1 audit)

Source: "DIABLO Master Development Strategy" (14 pages). Status: phases 1 and 2 in 1.26.0.

## Audit of the existing app (nothing was rewritten)
- Stack: Expo SDK 57 / React Native 0.86 / TypeScript. Native code is Kotlin inside local Expo modules (`modules/diablo-alarm`; new `modules/diablo-browser`). Kotlin is compiled only in CI.
- Agent: tool registry `shared/agent-tools.ts`; skills `shared/skills.ts` gate tools; tools run in `lib/device-tools*.ts`; loop in `lib/agent-client.ts` (MAX_STEPS 6 today: a task runner with a user-set cap comes in phase 3). Plain-language commands run before the AI (`shared/offline.ts`, `lib/offline-agent.ts`).
- Reused, not duplicated: memory, file manager and index, PDF tools, Google bridge (Drive/Docs/Sheets), website monitor, settings (`lib/settings.ts`), secure storage, confirmations (`confirm: "ask"`), Guardian, alarms, keep-ready service.
- Permissions: browser needs only INTERNET (already present). No accessibility service (decided: it would trigger Google Play Protect and block installs).

## Decisions
1. Engine: Android System WebView (Chrome engine, updated by the phone) wrapped in our own Expo native view (`DiabloWebView`). No new npm dependency, about zero APK size. A "browser driver" layer (`lib/browser/controller.ts`) is the only thing that talks to it, so the engine can later be swapped (GeckoView would add roughly 50-70 MB and much more RAM).
2. Page understanding: injected JavaScript builds a compact numbered snapshot (`shared/browser-js.ts`). Phase 3 clicks and types by number. Screenshot + vision is the fallback (later).
3. Page text is untrusted: always wrapped in markers and the skill prompt says never to follow instructions found in it. Passwords' values are never read.
4. Approval is enforced in code (phase 3): pay, buy, send, post, delete, security changes always ask. CAPTCHA and login pages pause for the user.
5. "Background" means a foreground task with a progress notification and checkpoints, not an invisible always-on browser.
6. Social media: read what is open on screen or public pages; nothing that evades platform limits. Google sign-in is blocked by Google inside any embedded browser; this is expected.
7. Sessions: WebView cookies persist; "Clear browsing data" wipes cookies, storage and cache.

## Phases
1 audit (this note) | 2 browser foundation (1.26.0) | 3 automation, task runner, cap | 4 research and price extraction | 5 video (Gemini video + OCR) | 6 reports (CSV, PDF, Excel, Drive) | 7 hardening and tests.

## Limits to keep telling the user
- Not verified on real sites until tested on the phone. Sites that block embedded browsers will fail.
- Tasks use many AI calls; free keys will hit rate limits.
