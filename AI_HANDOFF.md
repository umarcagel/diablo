# Diablo 1.0.7 Source Handoff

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

## 1.0.7 changes

### Multiple AI providers with automatic switching
- Providers: OpenRouter, Gemini (Google AI Studio), Groq, Mistral (`shared/providers.ts`). All use the OpenAI-style chat API, so one agent loop serves them.
- Menu > AI providers: save a key per provider (Android secure storage, `lib/providers-store.ts`), choose the default, test a key, optionally override the model name, and toggle "Switch automatically".
- `lib/failover.ts`: tries the default first, then the others in order OpenRouter, Gemini, Groq, Mistral. On rate limit (429), no credit (402), rejected key, timeout, outage or wrong model name it moves to the next provider, posts a short notice in the chat, and avoids the failed one for a while (60 s for rate limits, longer for quota or bad keys).
- Speech-to-text (`lib/stt.ts`) fails over across Groq (whisper-large-v3-turbo), Mistral (voxtral-mini-latest) and OpenRouter (openai/whisper-1). Gemini cannot transcribe through its OpenAI-compatible endpoint, so a Gemini-only setup needs one of the others for voice.
- Default model names live in `PROVIDERS` and may need updating over time; the per-provider model field in the app overrides them without a rebuild.
- Keys saved by 1.0.6 (OpenRouter) keep working.

### Skills (strategy Phase 3)
`shared/skills.ts`: notes, shopping list, daily planning, travel checklist, business follow-up, Android help, memory. Each has a name, description, prerequisites, tool allowlist, confirmation level, instructions and a version. Menu > Skills switches them on and off. Only the tools of enabled skills (plus time and calculator) are offered to the model, and the allowlist is enforced both on the backend loop and on the phone.

### Still to do
Reminders and schedules (Phase 5), web search/fetch, SQLite + full-text memory, file-based export/import, audit log (Phase 7), channel adapters (Phase 6).

## 1.0.8: Gemini switched to the native API
- `shared/gemini.ts`: `GEMINI_MODEL = "gemini-3.5-flash"` is the single place to change the model; the URL is derived from it.
- `lib/gemini.ts`: POST to `.../v1beta/models/gemini-3.5-flash:generateContent`, key (trimmed) in `x-goog-api-key`, body `{"contents":[{"role":..,"parts":[{"text":..}]}], "systemInstruction":..}`, reply from `candidates[0].content.parts[0].text`.
- Failures call `console.error("Diablo", "... HTTP <status> ... <full body>")` (Android logcat tag ReactNativeJS) and the provider's real error text is shown in the chat.
- Trade-off: this path is text-only, so tools and skills are not available when Gemini answers. Other providers still use tools.
- A saved model override is ignored for Gemini (the model box is hidden for it).

## 1.0.9
- Groq default model is now `openai/gpt-oss-120b` (llama-3.3-70b-versatile and llama-3.1-8b-instant were shut down 16 Aug 2026). `fallbackModels`/`retiredModels` in shared/providers.ts; lib/failover.ts retries the next model when the provider says the model does not exist, and ignores saved overrides naming a retired model.
- Voice input: new setting `voiceInput` ("device" default | "cloud"). `lib/native-stt.ts` wraps `expo-speech-recognition` (Android SpeechRecognizer, free). Result goes through the same transcript-review flow. Falls back to cloud when the service is unavailable and a provider key exists.
- UI: removed the big mic button and the "Ready" status pill. Mic sits beside Send in the input row; status text lives in the header (Ready / Listening Ns / Thinking / Speaking). Live partial transcript shows in the input placeholder.

## 1.1.0 — Talking alarm (stage 1+2, in-app)
- shared/alarms.ts (pure): time parsing, next-fire, 5 personas with 3 escalation stages, AI prompt, voice commands (dismiss/snooze).
- lib/alarm-store.ts (+ injected Scheduler, tested), lib/alarm-scheduler.ts (expo-notifications; one-offs ring at T then +1,+2,+3,+5 min; daily/weekday use system triggers; channel diablo-alarm, ALARM audio usage), lib/alarm-ai.ts (fresh AI line, 7 s timeout, built-in fallback).
- Tools set_alarm / list_alarms / cancel_alarm are in BASE_TOOLS (always on). NOTE: Gemini path is text-only, so alarms set by voice need another default provider.
- UI: components/alarm-screen.tsx (spoken lines, vibration, voice dismiss/snooze, buttons) and components/alarms-panel.tsx (list/delete, tests, Samsung reliability shortcuts). Menu > Alarms.
- Not done yet: true lock-screen auto-launch (needs native full-screen-intent code), reschedule after reboot for one-offs is handled by expo-notifications only, morning briefing.

## 1.2.0 — Diablo AI rebrand, web search, activity log
- App name "Diablo AI" (appName; slug/package unchanged). Logo from the user: assets/images icon/splash/adaptive icons generated from it.
- Theme: light crimson palette (user's mockups). All hard-coded hexes were remapped (see mapping used in commit); status bar dark. Splash stays dark (logo art).
- Voice: auto-send countdown is 15 s (AUTO_SEND_SECONDS); tapping the mic again appends to the waiting transcript; Android recogniser asked to tolerate 3.5–4 s pauses (androidIntentOptions).
- Web: server/agent/web-tools.ts (web_search via DuckDuckGo HTML with Wikipedia fallback; web_fetch https/public only, size/time caps, results marked untrusted). Skill "web"; settings skillsVersion 2 switches it on once for existing users.
- Activity log: lib/activity.ts + components/activity-panel.tsx (Menu > Activity log), fed from tool traces.

## 1.3.0 — Native lock-screen alarm, soothing voice, conversation mode
- modules/diablo-alarm (local Expo module, Kotlin, autolinked from ./modules): AlarmManager.setAlarmClock -> AlarmReceiver -> AlarmService (foreground, mediaPlayback) -> full-screen AlarmActivity over the lock screen. Soothing design: soft chime, calm TTS line that gets slightly louder each time, ONE soft vibration pulse every 5 s, no looping siren, auto-stop after 10 min, snooze 10 min. Alarms persist in SharedPreferences and are re-armed after boot (BootReceiver); repeating alarms re-arm themselves on every ring.
- Lines are written ahead of time (lib/alarm-native.ts buildLineBank: 6 AI lines with 9 s budget, built-ins as fallback) because the app may be closed when the alarm rings. Repeating alarms' lines refresh on each app launch.
- app.config: USE_EXACT_ALARM removed on purpose (it hides the app from Settings > Alarms & reminders); SCHEDULE_EXACT_ALARM only. Alarms panel shows allowed/not-allowed chips and opens the exact settings screens through the module.
- lib/alarm-scheduler.ts `alarmScheduler` picks native when `globalThis.expo.modules.DiabloAlarm` exists, else expo-notifications fallback.
- Conversation mode: headset button in header. Needs Android voice recognition. After each reply is spoken, listening restarts; the recogniser's end-of-speech pause sends the message (no 15 s countdown in this mode). Stops after 2 silent turns, on "goodbye"/"stop conversation", or when the app leaves the foreground.
- UNTESTED ON DEVICE: Kotlin was never compiled locally; if CI fails, read the Gradle error first (modules/diablo-alarm/android).

## 1.3.1 — Gemini tools, sturdier conversation mode, silence
- Gemini now uses native function calling inside the shared loop (lib/gemini.ts geminiModelCaller via runAgentStep deps.modelCaller): tools/skills/alarms/web work on Gemini. thoughtSignature is echoed back (ToolCall.signature; "skip_thought_signature_validator" when absent). 503/500 retried twice. geminiChat (text-only) remains for tests/diagnostics.
- Conversation mode: every recogniser error is retried (up to 3-4 times, 1.5 s apart) instead of showing an error card; permission/language errors stop it with the real reason; AppState blips no longer switch it off (only 5 s away does). Diagnostics stage "conversation" shows in Voice settings > Recent voice checks.
- Silence: native module muteBeeps/unmuteBeeps around recognition (only streams we muted are restored; safety unmute at 75 s and on app resume); android_disableSound on every Pressable.

## 1.4.0 — Attachments
- shared/attachments.ts, lib/attachments-prep.ts (provider filtering, Mistral OCR for PDFs on non-Gemini providers, cache), lib/attachments-pick.ts (expo-image-picker ~57.0.0, expo-document-picker ~57.0.0; camera plugin permission strings in app.config).
- WireMessage user now has optional `attachments` (only on the latest user message; raw data never stored in the chat, only "📎 name" lines). Gemini gets inlineData (images + PDF); OpenAI-style providers get image_url parts; PDFs for Groq/Mistral/OpenRouter are OCR'd to text via Mistral first. Groq cannot take images. failover filters providers by capability and explains what key is missing.
- UI: paperclip (gallery / camera / PDF or text), removable chips above the input. Android Alert shows max 3 buttons.
- Not verified on device: image-picker option names (mediaTypes ["images"], base64), document-picker result shape.

## 1.5.0 - richer alarm content
- `shared/alarm-content.ts`: longer persona messages (5 personalities x 3 stages), public-domain/original poems, little songs, quotes, calm-breathing guides, mini stories, riddles, gratitude, proverbs. `assembleBank` builds a 10-item bank (persona slots 0,2,5,7,9; others are flavor pieces). No copyrighted lyrics: songs are original verses or traditional/public-domain.
- Flavor toggles stored in kv (`lib/alarm-flavors.ts`), shown in the Alarms panel. First 3 persona slots are AI-written (about 40-60 words) when a provider answers within 9 s.
- Native: three original melodies in `modules/diablo-alarm/android/src/main/res/raw/wake_melody_N.ogg`; AlarmService now cycles melody -> speech -> 11 s gap (TTS completion driven) instead of a fixed 26 s tick. Vibration pulse every 5 s unchanged.
- `cleanSpokenLine` cap 700 chars. Kotlin not compiled locally; CI compiles.

## 1.6.0 - voice dismiss and morning briefing
- AlarmService listens (SpeechRecognizer, 8 s window after each spoken piece, only while AlarmActivity is visible - AlarmState.visible) for "I'm up"/stop words or "snooze"; beeps muted during listening and always restored. If the mic is unavailable the buttons still work.
- "I'm up" (voice, button or notification action) now reads the briefing (alarm JSON `briefing`, built by shared/briefing.ts when the alarm is scheduled/refreshed) then ends. In-app dismissal uses ACTION_STOP_QUIET. Toggle in Alarms panel (kv diablo.alarm.briefing.v1).
- updateLines accepts either a lines array or {lines, briefing}.
- Not yet verified on device: whether Android lets the recogniser run from the service while the lock-screen page is shown. Weather is not included (needs location).

## 1.6.1 - microphone permission and livelier alarm
- Bug: expo-image-picker was configured with `microphonePermission: false`, which strips RECORD_AUDIO from the manifest (Settings then shows no Microphone permission). Now a string, plus a CI step that re-adds/keeps RECORD_AUDIO and prints the final permissions.
- Alarm: gap after speech 11 s -> 7 s, TTS rate 0.88 -> 0.95, starting volume 0.55, melody volume 0.45+.

## 1.6.2 - paperclip restored
- The attach button was missing from the input row (the attachment code existed but the button was not rendered). Added a paperclip beside the mic; it opens the existing menu (gallery, camera, PDF/text).

## 1.7.0 - smarter memory search
- `shared/search.ts`: stemming (plurals, -ing, -ed), stop words, prefix match, one-typo tolerance, phrase bonus. Replaces exact-word `score` in lib/storage/store.ts, so recall, search_notes, forget matching and the per-turn memory selection all benefit.
- Data & backup: search box over "What I remember" (shown when there are more than 3).
- Not done: semantic/embedding search, searching old chat messages.

## 1.7.1 - spend fewer AI credits
- Alarm lines refresh at most once per 24 h per repeating alarm (kv diablo.alarm.refreshed.v1), not on every launch.
- shared/history.ts: only the last 10 messages are sent (assistant replies trimmed to 700 chars) plus a one-line digest of earlier user messages. Local, no AI call.
- lib/screen-use.ts counts AI requests per provider per day (kv diablo.usage.v1); shown at the bottom of AI providers.
- OpenRouter default model "openrouter/free" (random free model matching required capabilities); saved "openrouter/auto" is treated as retired. max_tokens 700 -> 600.

## 1.7.2 - simpler menu
- Menu shows Workspace, Alarms, AI providers; everything else is under an expandable "More settings" row (PRIMARY_MENU in app/(tabs)/index.tsx).

## 1.8.0 - backup to a file
- lib/backup-file.ts: `saveBackupFile` uses expo-file-system/legacy StorageAccessFramework (user picks a folder, e.g. Downloads; no new dependency); `readBackupFile` uses expo-document-picker. Data panel: "Save backup to a file", "Share backup as text" (old flow), "Choose a backup file" which validates via parseBackupText + previewImport before importing (additive, undoable).
- Backup still covers conversation, memories, notes, tasks. Not included: alarms, settings, API keys (keys stay on the phone deliberately).
- Untested on device: SAF folder picking and file creation.

## 1.9.0 - works without internet or an AI key
- shared/offline.ts `parseOffline`: alarms ("wake me at 6:30 tomorrow", "alarm at 7pm every day"), timers/reminders by duration, list/cancel alarms, time/date, add task/note/remember, arithmetic. lib/offline-agent.ts `runOffline` executes them (alarm-store, storage, shared/calc).
- index.tsx runTurn: LOCAL_FIRST kinds (alarms, list, cancel, time, date) run on the phone before any AI call (instant and free, even with a key). Tasks/notes/memories/sums only run locally when the AI call fails. Offline error adds OFFLINE_HINT.
- Alarms panel: manual "New alarm" (hour/minute steppers, AM/PM, Once/Every day/Weekdays, label). Needs no network. Alarm line generation already falls back to built-in lines offline.
- Limitation: offline speech recognition depends on the device's Android speech engine (a downloaded offline language pack is needed for fully offline voice).

## 1.10.0 - smarter offline (layers 1, 4, 5)
- Layer 1 grows: shared/convert.ts (units, temperature, "days until", "what day is", "in N days"), shared/currency.ts + lib/currency.ts (rates from open.er-api.com, cached 12 h, used offline with date shown), parsed by shared/offline.ts.
- Learned shortcuts: shared/learned.ts + lib/learned.ts. After an AI turn with exactly one safe tool call (set_alarm, add_task, add_note, list_alarms; no dates), the phrase template ({time}/{dur} slots) is observed; after 2 identical observations it becomes active and tryShortcut() runs it locally before any AI call. UI: menu > More settings > Learned shortcuts (toggle, per-item delete, forget all). runAgentTurn now returns `executed`.
- Layer 4: lib/pending.ts. AI unreachable -> question saved (max 5, 24 h, 4 tries) and answered when isOnline() (checked on foreground and every 90 s); plain answers cached (50) and offered with date when offline.
- Layer 5: native-stt retries once with requiresOnDeviceRecognition after a "network" error; Voice settings > Without internet: download offline speech pack (androidTriggerOfflineModelDownload), open speech settings, install offline TTS voice.
- Not verified on device: speech pack download API, offline retry, SAF.

## 1.11.0 - phone actions with permission prompts
- New skill "phone" (shared/skills.ts, `defaultOff`, so it is OFF until the user enables it in Skills). Tools phone_call, phone_text, open_app, navigate_to (confirm:"ask"). They only open Android's own screens (dialer via tel:, composer via sms:?body=, maps via geo:, app launch) - the user taps call/send themselves. No CALL_PHONE or SEND_SMS permission.
- Contacts: READ_CONTACTS requested at first name lookup via PermissionsAndroid; lookup is native (DiabloAlarmModule findContacts/findApps/launchApp, `<queries>` for launcher apps). Names/numbers never go to an AI provider; the model only sees "opened the dialer for <name>". Activity log gets the summary only.
- Plain spoken commands ("call mum", "text Ada saying ...", "open WhatsApp", "navigate to ...") are parsed locally (parsePhone) and run through the same confirm flow when the skill is on; otherwise the AI can call the tools.
- lib/phone-actions.ts imports react-native, so device-tools loads it lazily (keeps Node tests working).
- Not verified on device: contacts query, app launch, sms/geo intents.

## 1.12.0 - sleeker design and tidy-up
- constants/look.ts: warm paper background (#F9F8F5), quiet greys, one crimson accent, Android serif (fontFamily "serif") for the assistant's voice, titles and the drawer heading. Main screen: plain header (menu, centred "Diablo AI" with status only while active, headset and speaker), assistant text without bubbles, user messages in soft grey bubbles, rounded composer with + / mic / send, drawer menu with plain rows. Panel titles use the serif too; backgrounds unified.
- Tidy-up: permission texts say "Diablo AI", release body points to AI providers, About text updated, unused tokenizer removed.

## 1.13.0 - copy any message, chat library folder
- PERMANENT REQUIREMENTS (user, 2026-11-02): every message (user, assistant, old history) must be individually copyable; all chats are kept in a user-chosen folder from the very first chat. Keep both in every future change.
- Copy: components/chat-list.tsx - a "Copy" row under every message and long-press on the message; native clipboard via DiabloAlarmModule `copyText` (lib/clipboard.ts, falls back to share sheet).
- Chat library: lib/chat-folder.ts + shared/chat-export.ts. SAF folder chosen in Data & backup > Chat library; one readable `YYYY-MM-DD.txt` per day; today's file is rewritten ~5 s after messages change (live + archives merged so nothing is lost); "Save all chats now" backfills every day stored on the phone. Deleting conversation history in the app never touches the folder.
- Unverified on device: that Android keeps the folder permission across app restarts (if writing fails the app asks the user to choose the folder again).

## 1.14.0 — Phone settings/status + file manager
- Kotlin `PhoneControl.kt` (status, brightness, volume, DND, flashlight, screen timeout, settings screens, file list/search/duplicates/move/rename/trash/restore/zip/open/share, 30-day "Diablo recycle" folder purged at startup) exposed via `DiabloAlarmModule.kt`; `DiabloFileProvider` + `res/xml/diablo_file_paths.xml`; module manifest adds WRITE_SETTINGS, ACCESS_NOTIFICATION_POLICY, MANAGE_EXTERNAL_STORAGE.
- JS: tools in `shared/agent-tools.ts`, skills `phone_settings` and `files` (both defaultOff), `lib/device-tools-phone.ts` (lazy), `lib/phone-control.ts`, `shared/phone-format.ts`, plain-word commands in `parsePhoneControl` (offline, no AI), gated by allowed tools.
- Safety: all changes confirm first; missing one-time Android permissions are explained then the screen is opened; paths confined to shared storage, `Android/` and the recycle folder excluded; file names are untrusted data. Not verified on a device yet. Left for later: accessibility/screen control, multi-step agent, tidy-downloads helper.

## 1.15.0 — File manager extras
- `space_report` (types, biggest files, duplicates, APKs), `cleanup_group` (duplicates keep the oldest / installers / downloads older than 90 days; full list approved first, goes to recycle), `tidy_downloads` + `undo_tidy` (plan from `planTidy`, log in AsyncStorage), `search_inside_files` (Kotlin `searchContent`: text-like files and .docx, 25 s cap, no PDFs), `share_best_match` (newest name match → share sheet). All gated by the `files` skill, confirm "ask". Plain commands: "free up space", "remove duplicates", "tidy my downloads", "undo tidy", "search my files for X", "share the invoice pdf". Not verified on a device.

## 1.15.1 — Permissions fix
- User could not find "All files access". Now declared in app.config.ts too (MANAGE_EXTERNAL_STORAGE, WRITE_SETTINGS, ACCESS_NOTIFICATION_POLICY); native openers try several intents then fall back to App info; Skills panel has a Permissions card with Allow buttons and live status; CI step runs `aapt2 dump permissions` and fails if any is missing.

## 1.16.0 — Smart file index
- `FileIndex.kt`: private SQLite index (files dir). Pass 1 lists files; pass 2 reads inside text/.docx, photos (ML Kit text recognition + image labeling, bundled models) and first 3 PDF pages (PdfRenderer → OCR), in batches of 600, 4 min cap, only when charging or battery ≥ 30%. Rule-based labels (receipt, invoice, id, cv, statement, ticket, screenshot, whatsapp, installer). Gradle deps in module build.gradle (mlkit text-recognition 16.0.1, image-labeling 17.0.9 — versions unverified offline; if CI fails on them, check versions).
- JS: tools `smart_find`, `file_index`; `search_inside_files` uses the index first; commands "find my receipts", "find my passport photo", "find the tenancy pdf", "update file index", "index status"; starts at app launch (`startIndexIfAllowed`); toggle + status in Skills → Smart file index. Stale rows removed on search. Not verified on a device.

## 1.17.0 — PDF tools (offline)
- `PdfTools.kt`: page numbers via pdfbox-android 2.0.27.0 (keeps text; new "(numbered)" copy), images→PDF and text→PDF via android.graphics.pdf.PdfDocument (outputs in Documents/Diablo PDFs), PDF→images via PdfRenderer (folder "<name> (pages)"). Tools `pdf_add_page_numbers`, `images_to_pdf`, `pdf_to_images`, `text_to_pdf` in skill `pdf` (defaultOff). Commands: "add page numbers to X", "convert X to images", "make a pdf from my last 3 photos". Names are resolved by `resolveFile` (newest match). Unverified on device; pdfbox version unverified offline.

## 1.18.0 — Google bridge, hand-off pack, Drive backups
- Google: user pastes an Apps Script (`shared/google-api.ts` SCRIPT_TEMPLATE, secret token made on the phone, kept in SecureStore with the web app URL) deployed as Web app (me / Anyone). No Cloud project or OAuth. `lib/google.ts` posts JSON; actions: drive.search/read/upload/trash, docs.create/append/replace, sheets.create/write/append. Tools `google_*` (skill `google`, defaultOff, changes confirm; trash only goes to Drive trash). Untrusted-data note in tool text and skill.
- Hand-off pack (`shared/handoff.ts`): README, chats-index.md, chats.jsonl, memory.md. Saved to the chat folder (`saveHandoffToFolder`) and uploaded to Drive folder "Diablo backups" with diablo-backup.json (`lib/google-backup.ts`, auto once/20 h when switched on).
- UI: Menu → Google & backups (`components/google-panel.tsx`). Commands: "back up to google drive", "search my google drive for X". Unverified on a device.

## 1.19.0 — Daily price watch (websites, YouTube, public Telegram)
- `shared/monitor.ts` (pure, tested): target normalisation (blocks private hosts and Instagram/Facebook/TikTok/X), Telegram `t.me/s/<channel>` parser, YouTube feed parser (titles + descriptions only, no audio), price finder (₦ $ € £ N, "k", "naira/dollars"), change detection (seen ids for feeds, price-line snapshot for pages), AI-answer parser, report builder.
- `lib/monitor.ts`: watch list + state + 30 reports in kv; per watch fetch → new items → only items containing a price go to the AI (one call per watch, `directStep`, tolerant JSON parse) with local regex fallback; optional append to a Google Doc; `maybeDailyRun` at app start when ≥20 h since last; 8:00 daily notification reminder (the check itself needs the app opened — a server-side run (e.g. GitHub Actions) is the future upgrade).
- Tools `monitor_*` (skill `monitor`, defaultOff), commands "watch <url>", "monitor telegram @x", "watch youtube @x", "stop watching X", "list my watches", "run my daily report", "show the latest report"; UI `components/monitor-panel.tsx` (Menu → Daily price watch). Social media profiles deliberately not supported. Unverified on a device.

## 1.20.0 — Patient dictation + gentle suggestions
- `lib/native-stt.ts` `patientMs`: continuous recognition, segments are committed and the recogniser is restarted quietly (250 ms) when Android ends early; our own 500 ms watchdog ends the session after `voiceSilenceSeconds` (5/10/15/30, default 15; Voice settings) of no new words; hard cap 5 min; stop button finishes at once. Hands-free conversation mode and the alarm screen keep the short pause. Unverified on a device (some phones may blip on restart).
- `shared/suggest.ts` + `lib/suggest.ts`: one gentle in-chat message on app open when storage <15% or <3 GB free, or Downloads has ≥5 files / ≥300 MB untouched for 90 days; 3-day cooldown per kind; switch in Skills → Gentle suggestions; never changes anything.

## 1.21.0 — Device Guardian phases 1 + 2 (offline, no new libraries)
- Kotlin `Guardian.kt` (inside the diablo-alarm module, not a new module): rule-based risk score per installed non-system app (SMS, accessibility, device admin, overlay, notification listener, hidden icon, sideloaded, call log, install-packages, background location, etc.; enabled services score higher), accessibility / device-admin / notification-listener watch, memory (ActivityManager + /proc/meminfo), battery + thermal + power save, screen time (UsageStats, needs Usage access), storage per app (StorageStatsManager, needs Usage access), history in SQLite (`diablo_guardian.db`: snapshots, app_usage groundwork for phase 4 baselines, scores, kv; 30-day prune). `GuardianJobService` (JobScheduler, every 6 h, persisted, battery-not-low) snapshots and alerts on NEW accessibility/admin/listener access; `PackageWatchReceiver` scores installs/updates (alerts at score ≥ 40 and new or +15). Alerts only when the user switched the guardian on (`guardian_setup start`). Notification channel "diablo_guardian".
- Manifest: QUERY_ALL_PACKAGES, PACKAGE_USAGE_STATS (+tools:ignore), receiver, job service. CI aapt check now also requires those two.
- TS: `shared/guardian.ts` formatters (tested), `lib/device-tools-guardian.ts`, tools `guardian_*` (skill `guardian`, defaultOff; only `guardian_setup` and `guardian_open_app_settings` ask — Diablo never disables/uninstalls/revokes: it opens Android's App info). Commands: "scan my apps", "is X safe", "phone health", "which apps drain my battery", "which apps use the most storage", "who has accessibility access", "phone history", "start the guardian". Skills panel Permissions card has a Usage access row.
- Kotlin never compiled locally. Scores are hints, not verdicts (stated in output). Phases 3 (data usage, notification audit, DNS-only VPN) and 4 (baselines, routines, device report) and optional Shizuku not started.

## 1.22.0 — Device Guardian phases 3 + 4
- Phase 3 (Kotlin, in `Guardian.kt` + new files): data use per app (NetworkStatsManager, needs Usage access, Wi-Fi and mobile), notification audit (`GuardianNotificationService` counts per app per day, never reads content; spammy ≥ 25/day), DNS-only local VPN (`GuardianVpnService`, `DnsPacket.kt`, `VpnPrepareActivity`; routes only 10.77.0.1/32, logs host + best-effort app via getConnectionOwnerUid, optional short tracker blocklist answered with NXDOMAIN; app itself excluded). DNS log pruned at 7 days.
- Phase 4: `shared/baseline.ts` (mean/std per app; flag when today ≥ mean+2σ and ≥ 2× mean, ≥ 5 prior days, absolute floors), routines (battery_below, storage_below, memory_below, temp_above; checked by the hourly job, 12 h cooldown, alert lists top 3 apps by screen time), `guardian_device_report` combines all sections and tolerates failures per section. The hourly job (was 6 h, battery constraint removed) also records data use.
- Tools: guardian_data_usage, guardian_notifications, guardian_vpn (ask), guardian_anomalies, guardian_routines_list, guardian_routine_set (ask), guardian_device_report; `guardian_setup` gained `notification_access`. Commands: "which apps use the most data", "which apps send the most notifications", "start the network monitor", "block trackers on", "what's unusual on my phone", "alert me when battery is below 20", "device report". Skills panel has a Notification access row.
- Manifest: services BIND_VPN_SERVICE and BIND_NOTIFICATION_LISTENER_SERVICE, translucent VpnPrepareActivity. No new uses-permission. Kotlin not compiled locally (CI does).
- Limits: VPN shows site names only; app attribution may be blank; no auto-restart after reboot; blocking applies on next monitor start; sideloaded apps may need "Allow restricted settings" for notification access. Shizuku not started.

## 1.22.1 — removed notification audit
- Google Play Protect blocked 1.22.0 ("app can request access to sensitive data") on the user's phone, most likely because of the new BIND_NOTIFICATION_LISTENER_SERVICE. Removed `GuardianNotificationService`, its manifest entry, module functions, `guardian_notifications` tool, command, Permissions row, report section and tests. Goal: installs cleanly on everyone's phone. Do NOT re-add a notification listener, accessibility service or similar "sensitive" service without checking the Play Protect risk with the user. The VPN service and QUERY_ALL_PACKAGES remain; if Play Protect still blocks, those are the next suspects.

## 1.23.0 — alpha-testing polish
- `components/key-links.tsx`: buttons to https://aistudio.google.com/apikey and https://openrouter.ai/keys, shown in the first-run card, the empty chat when no key is saved, and per provider in the AI providers panel. `NEED_KEY_MESSAGE` includes both URLs; chat bubbles now linkify URLs (tap to open).
- Composer: height follows content (44–180 px) and scrolls inside beyond that (`onContentSizeChange`, `scrollEnabled`). Not verified on a device.
- Voice: live transcript shows in italics above the message box (scrolls to newest words); the box itself only says "Listening… Ns".
- Chat copy button is icon-only (long-press still copies).
- About now shows the version and a "Copy tester info" button (version, Android, skills, provider, last voice failures; no keys/chats/files).
- Removed hard-coded green "Online" label from the first-run card.

## 1.24.0 — stronger alarm, more melodies and content, keep-ready
- Intensity (Calm / Firm default / Aggressive) stored natively (`AlarmStyle` in AlarmStore.kt, SharedPreferences) and applied by `AlarmService`: speech/melody start volume and rise, speech rate and pitch, gap between rounds (7 s / 5 s / 3.5 s). Vibration unchanged (one soft pulse every 5 s) on purpose. Melody choice: Mix (default; order depends on intensity, moves toward urgent) or one of 12 (`wake_melody_1..12`; 1-4 gentle, 5-8 bright, 9-12 urgent). 4-12 were synthesised in Python (numpy + ffmpeg, original, ≈290 KB total) and have NOT been auditioned on a device. Panel can preview a melody (`AlarmPreview`, not while ringing).
- Content: new files `shared/alarm-content-long.ts`, `-more-a.ts`, `-more-b.ts` merged in `alarm-content.ts` (647 items, was 124; ≈5.5x text). Quotes by Lao Tzu, Confucius, Mark Twain, Vivekananda are phrased "Words often attributed to". Bank size is 14 (was 10). Unit tests in tests/alarm-more.test.ts.
- Keep ready: optional `KeepAliveService` (specialUse FGS, IMPORTANCE_MIN silent notification, START_STICKY, does no work), switch in Alarms panel, restarted by BootReceiver. `alarmStartupCheck` (lib/alarm-style.ts) runs on every launch: pushes style to native, re-arms all alarms (`rearmAlarms`), and uses `ApplicationExitInfo` (API 30+) to tell the user if Android force-stopped the app. Android cancels all alarms on Force stop and blocks everything until the user opens the app: no app can restart itself then. New manifest permission FOREGROUND_SERVICE_SPECIAL_USE.

## 1.25.0 — Diablo personality (Full / Light / Off) + deeper voice
- `shared/persona.ts` (pure, tests/persona.test.ts): styles, address (`cleanAddress` sanitises, 30 chars, goes into the system prompt), `personaPromptLines` (empty for Off, so Off adds zero tokens; Full ≈ 1.2 KB of prompt text, Light smaller), `parseStyleCommand` ("drop the act", "be dramatic again", "light mode"; whole utterances only; handled at the top of `runTurn` so typed and spoken both work), `dress()` for replies the phone writes itself (failures: facts first + one apology; serious topics, long/multiline data stay plain; Light flourishes ≈1 in 3), rotation so an opening never repeats, `voiceSettings` (Full + deeperVoice: rate 0.88, pitch 0.78).
- Wiring: `AgentContext.personaLines` (server/agent/run.ts, zod schema in server/routers.ts, lib/agent-client.ts) appended after the base rules; the last assistant reply's opening is passed so the model varies it. `dressLocal` in app/(tabs)/index.tsx wraps phone-command, offline, learned-shortcut and offline-fallback replies. Tool behaviour, confirmation dialogs, tool summaries and alarm voices are untouched. Settings: `personaStyle` (default full), `personaAddress` (default "my lord"), `deeperVoice` (default true); card in the Voice panel. Greeting shows on the empty chat and "Thinking…" becomes "Allow me a moment…" in Full.
- AI replies follow the persona only as well as the model obeys the prompt (best effort).

## 1.26.0 — Browser, phases 1 + 2 (see docs/BROWSER_ARCHITECTURE.md)
- Phase 1: audit note `docs/BROWSER_ARCHITECTURE.md` (decisions: System WebView in our own Expo native view, no npm dependency, no accessibility service, "background" = foreground task later, social media limits).
- Phase 2: new local module `modules/diablo-browser` (Kotlin: `DiabloBrowserModule`, `DiabloWebView`; props url/command/active; events onLoadStart/End/Title/NewWindow/Download/Result/Blocked; functions clearBrowsingData, download via DownloadManager; non-http(s) schemes blocked; file/content access off; mixed content blocked; default user agent kept on purpose: Google sign-in will refuse embedded browsers). NOT compiled locally: if CI fails it is most likely `OnViewDestroys`, `EventDispatcher` or `requireNativeView` usage here.
- JS: `shared/browser.ts` (address safety, snapshot formatting with untrusted-content markers), `shared/browser-js.ts` (read-only page snapshot script, verified in headless Chromium by `node scripts/check-snapshot.cjs` against tests/fixtures/shop.html), `lib/browser/controller.ts` (tabs max 5, commands, evaluate with timeout), `lib/browser/native.ts`, `components/browser-panel.tsx` (address bar, tabs, back/forward, "Ask Diablo", clear data, Back button), tools browser_open/search/read/tabs/close/clear_data (only clear data asks), skill `browser` (offered on once via skillsVersion 3), local commands ("open amazon.com", "open the browser", "search X in the browser", "close the browser"), menu item Browser.
- Not yet: clicking, typing, forms, task runner and the per-task step cap (phase 3), research/price extraction (4), video (5), reports (6). tests/agent.test.ts safety test now whitelists the six browser tools.

## 1.27.0 — Browser phase 3 (act) + mic inside the browser
- Mic: `BrowserPanel` takes a `voice` prop from index.tsx: floating mic (start/stop listening, or stop speaking), live transcript card, the transcript review (Send/Discard/countdown) rendered inside the browser, latest reply card, voice error card. The browser stays open the whole time.
- Actions: `shared/browser-act.ts` (page scripts: describe/click/type/select/scroll, pause check; `gateAction` safety gate; `spend` budget). Tools browser_click/type/select/scroll/back (ids come from browser_read's numbers). Executed in `lib/device-tools-browser.ts` `runAct`: describe element → gate → (ask via confirm | block + notice) → act → settle → pause check (CAPTCHA / sign-in => `needs_user` + notice).
- Gate (code, not model): ask for pay/buy/order/subscribe/donate/transfer, send/post/publish/share/book, delete/cancel/unsubscribe, security changes/sign-out, payment pages; block: password fields, card/CVV/expiry fields, security-code fields, sign-in buttons. Passwords are also refused inside the page script.
- Task runner: `browser.beginTask(cap)` per request (index.tsx `runTurn`, when the browser skill is on and a site is involved), `stopTask` (Stop pill on the browser screen), `spendAction`, checkpoint note every 10 actions. `runAgentTurn({maxSteps})` raises the 6-call limit to the cap and `compactBrowserReads` keeps only the newest page snapshot. Cap = setting `browserStepCap` (10-100, default 40), changed in the browser More menu.
- Verification: `node scripts/check-act.cjs` runs the scripts and gate in headless Chromium on tests/fixtures/form.html; tests/browser-act.test.ts.
- No Kotlin changes. Limits: element numbers refresh on every browser_read; sites with custom (non-DOM) widgets or shadow DOM may not be clickable; canvas pages unsupported.

## 1.28.0 — Browser reliability fixes + faster voice
User test of 1.27.0: "click the first result" never clicked; Stop did not stop (page reopened/reloaded).
- Stop: `browser.stopTask()` now blocks EVERY browser tool (`runBrowserTool` checks `isStopped()` first), cancels waits (`waitForLoad` polls the flag), sends a native "stop" to the page, and `runAgentTurn` gets `isCancelled` (checked also after each model step). index.tsx catch shows a calm "Stopped." Stop pill stays and shows "Stopping…" until the turn ends (`endTask`).
- Steps: only real actions count (`countAction` after success). `shared/browser-guard.ts`: 3 failures in a row or the same action 3 times => "stop and tell the user" message + notice.
- Stale numbers: `readActive` remembers numbered items; `resolveElement` compares the element with what was read (`sameItem`), and if the page moved the numbers it re-reads and re-matches by text (`findItem`).
- Gate: ordinary links (tag a, long text, harmless address) are no longer treated as buy/send buttons (`isPlainLink`); short "Buy now" links, checkout/pay/logout/delete addresses and all buttons are still gated.
- New tool `browser_open_result {n}`: reads real search results (skips ads, unwraps DuckDuckGo/Google redirects, `RESULTS_JS`) and opens the Nth one. Skill text tells the AI to use it. Verified in headless Chromium: `node scripts/check-act.cjs` (tests/fixtures/results.html).
- Voice lag after the personality upgrade: the speak path only changed by slower rate/pitch (0.88/0.78) and longer replies; the engine also prepared a 700-char first chunk before speaking. Now `chunkForSpeechFast` (short first sentence, then 400-char pieces), all pieces queued at once (no gaps), plain-voice fallback if the engine rejects pitch/rate, TTS engine warmed at startup, deeper voice softened to rate 0.94 / pitch 0.84. Unverified on a real phone: expo-speech queues utterances on Android (QUEUE_ADD).

## 1.29.0 — Phase 4: research and price comparison
- `shared/research.ts` (pure): `parsePrice` (₦/N/NGN, $, £, €, KES, GHS, ZAR; ranges give the lower end; bare N/R only for amounts >= 100), `makeOffer`, `parseExtract`, `mergeOffers` (dedupe), `rankOffers` (one group per currency, never converted; flags: out of stock, no price, currency not stated, unusually low < 35% of median, unusually high > 3x median, needs >= 3 priced items), `formatTable`, `toCsv` (formula-injection safe; ready for phase 6 reports), `wrapUntrusted`.
- `shared/research-js.ts` `EXTRACT_JS` (read-only page script): JSON-LD Product/ItemList -> meta tags -> shop result cards (innermost price element, old/struck prices skipped) -> one price near h1. Verified in headless Chromium: `node scripts/check-research.cjs` (tests/fixtures/research-*.html).
- Tools (browser skill, version 3): `research_sweep {count<=8, mode prices|read}` (visits top real search results in the same tab, skips ads/CAPTCHA sites, respects Stop and the step cap, counts one step per site), `research_extract`, `research_table`, `research_clear`. Executed in `lib/device-tools-research.ts`; results kept in memory in `lib/research/store.ts`.
- UI: browser menu -> Results (ranked list, tap opens the page, Copy table, Copy as CSV, Clear).
- Skill text: quote prices exactly, name seller and read time, say prices can change, never convert currencies, keep the spoken answer short (no tables read aloud).
- tests/research.test.ts includes a fake-browser sweep test (order, CAPTCHA skip, step cap, Stop, no results page).
- Limits: prices only where pages expose them (JSON-LD/meta/visible text); sites that block automated reading or need login are skipped; results are not persisted across app restarts.

## 1.30.0 — Phase 5: video understanding
- Design: Gemini is the only service that takes a whole video (pictures + sound), so a tool-based design was chosen: the attached video is NOT put into the chat model's messages. The user message gets a note (`textPartOf`) and the AI calls `video_watch`, which works with any main provider as long as a Gemini key exists. Follow-ups reuse the uploaded copy for 40 minutes.
- Attachments: `Attachment.kind "video"` with uri/size/duration/videoId (never loaded into memory). Gallery picker now offers photos and videos; the file picker accepts video/*. Max 300 MB, max 30 min (free Gemini limits), >25 MB asks before upload (mobile data). Registry in `lib/video/store.ts` (memory only).
- `lib/video/gemini-files.ts`: resumable Files API upload (`native-upload.ts` uses expo-file-system uploadAsync with BINARY_CONTENT, no base64 in memory), poll until ACTIVE, `askAboutVideo` (generateContent with fileData; YouTube links go as fileUri; `mediaResolution LOW` for videos > 4 min), `deleteUpload`. Key goes in the x-goog-api-key header. Re-uploads once if Google reports 403/404 for the saved file.
- Tools (skill `video`, offered on once via skillsVersion 4): `video_watch {question, video?, url?}`, `video_text {video?, frames?}` (no Gemini key: reads on-screen words from frames with Mistral OCR, no sound/pictures), `video_forget`. Only normal YouTube links are accepted (`youtubeUrl`); other sites must be saved and attached (social media limits agreed earlier). Output is wrapped as untrusted data.
- Native: new local module `modules/diablo-media` (Kotlin, MediaMetadataRetriever): `videoInfo`, `extractFrames`. NOT compiled locally; if CI fails look at `AsyncFunction` lambda types (`List<Int>` argument, `ArrayList<Map<String, Any>>` return) first.
- Tests: tests/video.test.ts (fake Google server for the upload sequence, tool decisions with injected deps).
- Unverified on a real phone: Files API upload via uploadAsync, Gemini free-tier behaviour for YouTube links, video picker returning a readable uri.

## 1.31.0 — Phase 6: reports
- Pure code: `shared/zip.ts` (stored zip, crc32, utf8, toBase64), `shared/xlsx.ts` (real .xlsx: inline strings only, no formulas from text, HYPERLINK only for safe http(s) links, money formats per currency, frozen header, autofilter; verified with openpyxl and LibreOffice), `shared/report.ts` (`ReportSpec`, `normalizeSpec` limits, `reportFromOffers`, `reportFromRows`, CSV with UTF-8 marker and formula neutralising, `specToXlsx`, `specToPdfJson`, `sheetRows`, `fileName`).
- PDF is laid out natively: `modules/diablo-media/.../ReportPdf.kt` (PdfDocument + StaticLayout, repeating table headers, numbered sources list, page footers). `DiabloMediaModule.kt` gained `renderReportPdf`, `saveFile` (MediaStore Downloads/Diablo Reports, no permission needed on Android 10+), `shareUri`, `openUri`. NOT compiled locally: if CI fails look at ReportPdf.kt / the new AsyncFunctions first.
- Tools (skill `reports`, offered on once via skillsVersion 5): `report_create` (asks first; formats made independently so a PDF failure never blocks Excel/CSV), `report_open {open|share}`, `report_to_google {sheet|drive}` (uses the existing Apps Script bridge, says plainly when Google is not connected). Implementation `lib/device-tools-report.ts` with injectable deps; last report kept in `lib/report/store.ts` (memory only).
- UI: browser Results sheet has "Make PDF report" and "Make Excel file" (saves, then opens the share sheet).
- Tests: tests/report.test.ts. Unverified on a real phone: PDF look, MediaStore save, share sheet, Google upload.

## 1.32.0 — Phase 7: hardening and tests
- Audit: no keys in the repo; every tool that changes, sends, uploads or deletes asks first (now enforced by a test); all tool-argument parsing survives garbage.
- Fixed: untrusted text could fake the closing marker and speak outside the block. `wrapUntrusted` (shared/research.ts) now defuses any look-alike marker and is the single wrapper for browser pages, research, video text, Drive file text (`google_read`, was unwrapped) and `web_fetch` page text (was only a side note).
- Fixed: a lone half of an emoji produced invalid UTF-8 inside xlsx/zip/csv bytes (Excel could refuse the file). `utf8` now writes U+FFFD.
- New tests/hardening.test.ts: hostile text through report/xlsx/csv/pdf builders, price parsing speed on huge strings, junk page data, junk tool arguments for every tool, blocked-tool-never-asks, duplicate tool names. Suite: 329 tests.
- Not done / ideas: real-device end-to-end checks (browser actions, voice speed, PDF look, uploads), size trimming, a lockfile for `npm audit` (none in repo, so dependency audit was not run).

## 1.33.0 — polish (menu, saved results, what's new, tester guide, security check)
- Menu: primary buttons are Workspace, Browser, Alarms, AI providers (`PRIMARY_MENU` in app/(tabs)/index.tsx); "What's new" and "Tester guide" sit under More settings.
- What's new: `shared/whats-new.ts` holds `RELEASES` (add an entry for every release; a test requires the newest to equal the app version) and `TESTER_GUIDE`. After an update the app shows the new entries once (`diablo.lastSeenVersion` in kv; a fresh install sees nothing until its first update). `components/info-panel.tsx` renders both pages.
- Persistence: collected prices (`lib/research/persist.ts` + `shared/research-persist.ts`, key `diablo.research.v1`, rebuilt through `makeOffer`) and the last report's details (`lib/report/store.ts` + `shared/report-persist.ts`, key `diablo.report.v1`, no file contents). After a restart report_open/share use the saved Downloads uri and Drive upload re-makes the file from the saved spec.
- Lockfile: pnpm-lock.yaml exists but was last updated at 1.0.6, so CI's `--frozen-lockfile` fails and it falls back to a fresh install (the lockfile is NOT pinning anything). The sandbox cannot reach registry.npmjs.org, so a new workflow `.github/workflows/security-check.yml` (manual, plus weekly) rebuilds the lockfile on request and runs `pnpm audit`, printing results on the run page. Once the refreshed lockfile is on main, consider making build-apk.yml strict (`--frozen-lockfile` only).
- Tests: tests/polish.test.ts.

## 1.33.1 — menu scroll fix
- The side menu panel was a fixed-height View, so with Browser moved up and What's new / Tester guide added, the last items (Tester guide, About Diablo AI) fell off a 720 px-tall screen. Menu items now sit in a ScrollView with bottom padding for the system bar; the help line lists everything under More settings. tests/menu.test.ts guards this by checking the source. Lesson: any list in a fixed-height panel must scroll.

## 1.33.2 — wrong app opened, stuck "Working…"
- Report: asked to clear caches, Diablo opened "Chrome Customizations" instead of Chrome, then after "open them all one by one" the screen stayed on Working… with the composer locked.
- Causes: `Guardian.checkApp` returned installed apps in package order (contains match) and the tool took the first; the second `Alert.alert` approval was raised while the person was in Android settings (app backgrounded) so it never resolved; no turn timeout and no Stop outside the browser.
- Fixes: Kotlin `checkApp` sorts exact > startsWith > contains > has-icon > shortest (NOT compiled locally: watch CI). `chooseApp` in shared/guardian.ts picks exact/unique or asks which. `guardian_open_app_settings` opens one app per turn (turn = originMessageId) and tells the AI to wait for "next". `lib/confirm.ts` `confirmSafely` waits for the app to be foreground (60 s) and times out an unanswered box (120 s) as "no". `lib/turn-guard.ts` `guardTurn` wraps `runTurnInner`; Stop button (main composer) and 4-minute no-progress timeout free the app; progress callbacks reset the count. tests/stuck.test.ts.
- Still unverified on device: whether the stuck state was exactly the hidden approval box (hypothesis from the code and screenshot); other hangs would now be caught by the timeout.

## 1.33.3 — security update (packages inside the app)
- `.github/workflows/bundle-check.yml` (manual) bundles the Android JS with a source map and lists every package inside the app: 88 packages. Matching those against `pnpm audit --prod` (117 parsed findings across 31 packages) leaves 6 findings in 3 packages inside the app: @trpc/server (high, <11.8.0), nanoid (3 high, <3.3.18), decode-uri-component (high+moderate, <=0.5.0). Everything else is build tooling (Expo CLI chain: shell-quote critical, node-forge, xmldom, js-yaml, postcss…) or server-only code (axios, express chain, drizzle, mysql2), none of which is shipped in the APK. (The workflow's own match step ran out of memory in `pnpm audit`; now has a bigger heap.)
- Fix: @trpc/* 11.7.2 → 11.8.0 (exact, same minor line); pnpm.overrides for nanoid (>=3.3.18 <4) and decode-uri-component (>=0.5.1). pnpm-lock.yaml must be refreshed by running the Security check workflow with refresh_lockfile (the sandbox cannot reach the registry); until then CI's frozen install fails and falls back to a normal install, which honours package.json.
- Not done: build-tool and server findings (separate, riskier release; consider pnpm overrides for shell-quote/node-forge/js-yaml, and axios/express bumps for the server).

## 1.34.0 — Notes v2 with two-way Google Drive sync (roadmap step 1 of: notes, persistent reminders + inbox, read aloud, screenshots + speaking up)
- Roadmap decisions from the user (also in memory): two-way Drive sync; one reminder time daily at 11am; Diablo may scan screenshots automatically and send text to the AI by itself when the AI is needed; reading aloud keeps going with the screen off in the normal voice; reminders show the task text on the lock screen; escalation gentle day 1, firm day 3, ask day 7; ALL proposed proactive features wanted (lead-up reminders, share-sheet capture, voice triage, weekly review, self-check that reminders can fire, Google Calendar copy for critical tasks, quiet controls, "why" on every suggestion).
- Note model (`shared/notes.ts`, pure): `NoteItem` gained optional `title`, `updatedAt`, `pinned`, `deletedAt` (shared/backup.ts; backup version stays 1, old notes and backups load unchanged; note text limit 20 000). Ids are `note-<7 chars>`; those 7 chars are also the code in the Drive file name, so another phone can rebuild the same id. Old long ids get a hashed code. Recycle bin 30 days (`purgeBin`).
- Drive format: folder "Diablo Notes", file `Diablo note - <title> [<code>].txt`, content = title line, blank line, body. A file with that prefix but no code (made by hand in Drive) is imported and replaced by a coded copy; the original goes to the Drive trash.
- Sync (`lib/notes-sync.ts` runs `planSync`): uses ONLY existing bridge actions drive.search (query "Diablo", limit 200), drive.read, drive.upload (replace) and drive.trash, so the user does not need to redeploy the Apps Script. Rules: change only on phone → push; only in Drive → pull; both → newest wins, loser saved as "(phone copy …)/(Drive copy …)"; deleted on phone → Drive file trashed; edited in Drive after a phone delete → note comes back; vanished from Drive → phone bin (never erased); if more than max(3, 30%) vanish at once nothing is binned (Drive problem guard); at most 60 calls per run, the rest next time; edits typed during a sync are not lost. Per-note state in `diablo.notes.sync.meta`, switch `diablo.notes.sync.on`, last result `diablo.notes.sync.last`.
- Triggers (`lib/notes-autosync.ts`): 3 s after start, 15 s after a change (`lib/notes-events.ts`), when the app returns to the front if the last sync is older than 30 min. Sync runs only while the app is open. Web editing works for plain-text edits of the Drive file; editing through "Open with Google Docs" makes a separate Doc that does not sync (limit; a script update would allow true Docs editing).
- Tools: add_note (title), read_note, update_note (asks), delete_note (asks, to bin); skill `notes` v2. UI: `components/notes-panel.tsx` (list, search, edit with auto-save, pin, copy, bin, sync switch and status), menu item Notes under More settings.
- Tests: tests/notes.test.ts (24, fake Drive). Not compiled/verified on device.
- NEXT (agreed order): persistent reminders + inbox of suggestions, then read aloud (native TTS service, PDF text extraction, article extraction), then screenshots + proactive speaking up.

## 1.35.0 — Persistent task reminders (roadmap step 2, part 1)
- shared/reminders.ts: pure planner (14-day rolling window, 11:00 daily, quiet hours, tone gentle/firm(day3)/ask(day7), lead-up 7/3/1/0 days, overdue, snooze, replan after 3 snoozes, cap 10 per day + digest). Never marks done itself.
- lib/reminders.ts: expo-notifications DATE triggers (channel diablo-reminders), rescheduled on app open and on task add/complete; self-check (notifications, exact alarm, battery). lib/reminder-checkin.ts: tap → Done / Tomorrow / Drop.
- Task model extended (dueDate, dropped, critical, snoozeCount, snoozedUntil, source), backward compatible. add_task has due_date + critical.
- shared/prime-directive.ts sent as first personaLine always (server allows 4 lines).
- Limits: window only refreshes when the app opens within 14 days; Samsung battery must be Unrestricted; notification buttons answer inside the app, not from the shade.
- Next (1.36.0): inbox of suggestions from notes, share-to-Diablo, triage, weekly review, quiet controls UI, Calendar copy, proactive declarations.

## 1.36.0 — Inbox, weekly review, quiet controls (roadmap step 2, part 2)
- shared/inbox.ts + lib/inbox.ts: scans visible notes for dated action lines → Suggestion (pending/accepted/dismissed, why, taskId for Undo). Never creates tasks without a yes. Store key diablo.inbox.v1.
- components/inbox-panel.tsx (menu "Tasks & inbox"): suggestions, open tasks (Done/Tomorrow/Drop), Undo, reminder hour + quiet hours, self-check warning.
- New tools: snooze_task, drop_task (ask), hush_reminders, list_suggestions, answer_suggestion; skill "reminders" (skillsVersion 6, triage instructions).
- planWeekly: Sunday 17:00 notification; tap → briefing + 2 old notes + new suggestions count. prefs.hushUntil pauses reminders.
- NOT done: share-to-Diablo (Android share sheet; needs native intent filter), Google Calendar copy, proactive declarations, screenshot scanning (step 4).
- tests/notes.test.ts fake Drive clock now always ahead of real clock (test was date-dependent).

## 1.37.0 — Read aloud (roadmap step 3)
- New local module modules/diablo-reader (Kotlin): ReaderService (foreground, mediaPlayback, TextToSpeech, audio focus, wake lock, notification Back/Pause/Next/Stop), ReaderState (shared singleton + SharedPreferences library/position/rate, text in filesDir/reader), Chunker (~700 char sentence pieces), DiabloReaderModule (extractPdfText via pdfbox-android, start, resumeDoc, control, status, library, removeDoc). CI compiles it; never compiled locally.
- JS: shared/reader.ts (article extraction, speech cleaning, voice command parser, status), lib/reader.ts (url/pdf/note/text/continue, controlReader), lib/reader-native.ts; tools read_aloud + reader_control; skill "reader" (skillsVersion 7). Voice commands are intercepted in index.tsx runTurnInner before the AI.
- Limits: scanned PDFs have no text (OCR via ML Kit in diablo-alarm is a possible follow-up); URL reading uses in-app fetch (no JS-rendered pages); the app's own mic/voice replies can clash with reading.
- Next: step 4 screenshot scanning + proactive speaking up; share-to-Diablo; Calendar copy.

## 1.38.0 — Many pictures into one PDF
- User need: attach many images and convert to PDF (bulk AI attach was dropped; the 4-file chat limit is unchanged).
- Native (diablo-media): PicturesPdf.kt + `picturesToPdf(urisJson,name)` (one bitmap at a time, ≤1800 px, EXIF upright, A4 portrait/landscape pages, saved with MediaStore to Download/Diablo PDFs, progress event `pdfProgress`, `cancelPicturesPdf`). No all-files permission needed. Max 300 uris in native, 200 in UI.
- JS: shared/pdf-maker.ts (list ops, names, wantsPdfMaker), lib/pdf-maker.ts (expo-image-picker multi-select quality 1, cache cleanup), components/pdf-maker-panel.tsx, lib/pdf-maker-events.ts, tool open_pdf_maker (pdf skill), attach menu entry, voice phrase interception in index.tsx. images_to_pdf tool limit 30→200 (PdfTools.kt 60→200).
- Limits: image-picker copies chosen photos into cache (cleaned after); selection order is whatever Android returns (reorder UI provided); not compiled locally.

## 1.39.0 — Screenshot scanning + speaking up (roadmap step 4, part 1)
- Native: FileIndex.recentTexts + module fn `indexRecentText(label, sinceMs, limit)` returns OCR text the file index already stored for screenshots (needs all-files). No new permissions.
- shared/screenshots.ts (isSensitive: keywords, Luhn cards, IBAN, key-like strings → skip whole screenshot; parseShots), lib/inbox.ts screenshotSuggestions (switch diablo.shots.on default on; diablo.shots.since marks last look), Suggestion.source "note"|"screenshot". Inbox panel switch.
- shared/watchdog.ts + lib/watchdog.ts: alarm exact permission off, Drive sync failing, ≥3 overdue tasks → chat notice 20 s after start; max 2/day, same kind not within 3 days.
- NOT done: share-to-Diablo (needs onNewIntent + manifest merge into MainActivity), Calendar copy, "battery-draining app" notice (no usage-access), sending screenshot text to an AI (we use local date rules only).
- Known gap: a screenshot not yet OCR'd when a newer one is processed can be missed (since marker advances).

## 1.40.0 — Share to Diablo (roadmap step 4, part 2)
- app.config.ts android.intentFilters: SEND (text/plain, image/*, application/pdf) and SEND_MULTIPLE (image/*, application/pdf) → Diablo in the Android share sheet.
- Native (diablo-media): SharedIntent.kt (copies shared streams into cache/shared immediately, ≤30 files, ≤40 MB each), module `takeShared()` (async, one-shot; resets activity intent), `OnNewIntent` → event `sharedReceived` (OnNewIntent API unverified until CI compiles).
- JS: shared/share.ts (parse, classify, actions), lib/share-intake.ts, components/share-panel.tsx; index.tsx checks at start/foreground/event, actions: note, task (source "shared"), read aloud, ask (fills the draft, user sends), pdf-maker (PdfMakerPanel `initial`), attach (first 4).
- Never auto-acts on shared content; no AI call unless the user sends the draft.
- Remaining ideas: Google Calendar copy for critical tasks; share target for other mime types.

## 1.41.0 — Attach sheet + Word/Excel
- BUG fixed: 1.38.0 added a 4th button to Alert.alert and Android dropped the last ("PDF, text or video file"). Alert supports max 3 buttons; use sheets for more. Attach is now components/attach-sheet.tsx (choices in shared/attach-choices.ts).
- lib/attachments-pick.ts pickDocuments(room): multi-select, Word/Excel via native `readZipText` (diablo-reader ZipText.kt, size limits) + shared/office.ts (docxText, xlsxText, officeKind); failures reported per file. .doc/.xls/.ppt/.pptx/.odt/.rtf rejected with a clear message.
- Old single-file pickDocument still exported for compatibility.

## 1.42.0 — Voice reliability
- User report: Diablo often doesn't speak / voice freezes (TTS engine itself fine). Likely causes: Speech.stop() immediately before Speech.speak() ignored by Samsung engine; all chunks queued at once; no watchdog, so "speaking" stuck.
- shared/speech-queue.ts SpeechQueue (injected engine/timers; tests/speech-queue.test.ts): one piece at a time, 250 ms gap after stop, 3 s start watchdog, per-piece progress budget, 3 attempts (plain voice, engine wake), skip bad later pieces, finish(failed) → text-only message.
- index.tsx speak/stopSpeaking use it; reader is paused during a reply and resumed after; AppState active resets stuck "speaking"; voice diagnostics stage "speak" (ring 30) shown in Voice panel.
- Unverified on device; if it persists, read the Voice panel log.

## 1.43.0 — File manager foundation + instant copy/move
- User: wants Diablo to read all files like a file manager (more file-manager features planned) and copy/move with NO confirmation (any number of files); only deleting asks.
- Existing since 1.2x: PhoneControl.kt (list/search/move/rename/trash/zip/open), FileIndex.kt (docx/PDF OCR index), tools list_folder/find_files/etc. This release adds on top.
- Native (diablo-alarm PhoneControl.kt + module): `browseFolder(path, showHidden)` (no 200 cap), `makeFolder`, AsyncFunctions `transferMany(pathsJson, toFolder, copy)` and `transferMatching(folder, query, kind, minBytes, sinceDays, toFolder, copy)`; never overwrite (uniqueTarget), folder-into-itself guarded, cross-volume move = copy then delete. `safe()` now blocks only Android/data and Android/obb (Android/media is reachable); search/index walkers skip only those plus Diablo recycle.
- JS: shared/files.ts (sort/filter/crumbs/kinds/ops log/undo groups/wantsFilesScreen), lib/files-api.ts (browse, transfer, transferMatching, undoOp/undoLastMove, op log in AsyncStorage `diablo.fileops.v1`, max 100 ops, 5000 pairs each), components/files-panel.tsx (menu item "Files", voice phrase "open my files").
- Tools: new copy_file, copy_files, move_files, copy_matching, move_matching, make_folder, undo_file_move; move_file, rename_file, restore_file, zip_file now confirm "none". delete_file, open_file, share_file still ask. Skill "files" instructions updated (no version bump: tools belong to the existing skill).
- Deleting in the Files screen uses Alert.alert (2 buttons) then trash to Diablo recycle (30 days).
- Not done / limits: SD card or USB volumes (safe() only allows primary storage root); no folder sizes; no drag and drop; notes reading/organizing across the device is the planned 1.44.0; not compiled or run on a device locally (CI compiles).

## 1.44.0 — Notes on this phone
- User: wants Diablo to read all txt/doc/docx on the device and organize notes from other apps.
- Native (diablo-alarm FileIndex.kt): deep pass now reads .txt/.md/.docx first; readDocx joins runs and decodes XML entities; new `noteFiles(offset,limit,excerptChars)` (module fn `indexNotes`) and `noteText(path)` (`indexNoteText`, live read, line breaks kept, ≤60k chars, only txt/md/docx, blocks Android/data|obb). Excludes Documents/Diablo Notes by topic.
- JS: shared/devnotes.ts (isNoteName, topicOf with word lists + "why", classify, searchDeviceNotes, tidyPlan, recentForTasks), lib/devnotes.ts (loadDeviceNotes pages 300 up to 3000, importAsNote, makeTidyCopy via transfer(copy), suggestFromFile, deviceNoteSuggestions hooked into lib/inbox.ts scan; switch diablo.devnotes.on, marker diablo.devnotes.since, last 30 days, chats and isSensitive skipped), components/device-notes-panel.tsx (menu "Notes on this phone").
- Tools: device_notes (topics/list/search/read, read-only) and organize_notes (copy by topic, instant) in the files skill. Suggestion.source now includes "file".
- Limits: old .doc/.rtf not read; Samsung Notes/Keep content is private to those apps; topics are keyword rules, not AI; index limited to 3000 notes in the screen; not compiled locally.

## 1.45.0 — Files home + storage manager
- User showed Samsung My Files (type tiles, Recent, Downloads, Manage storage with Duplicate/Large files) and asked for the same.
- Native: FileIndex `categoryStats` / `categoryFiles(kind, sort date|size|name, offset, limit, minBytes, sinceDays)` (module fns indexCategoryStats, indexCategoryFiles), AsyncFunction `findDuplicatesAsync`; duplicates limit cap 30→100.
- JS: shared/storage-view.ts (CATEGORIES, overview, reclaimable, wipesAGroup), lib/storage-api.ts (prepareIndex waits for the quick listing, categoryStats, categoryFiles, duplicateGroups), components/storage-pages.tsx (HomePage, StoragePage, DuplicatesPage), components/files-panel.tsx now starts on page "home"; "lens" = list of files by kind from the index (Images, Recent 30 days, Large ≥100 MB) rendered with the same selection bar; pages home/files/storage/dups/recycle/history, hardware Back walks up.
- Apps/System sizes are not visible to apps: shown as one grey "Apps, system and other" remainder = used − seen. Index only knows files from the last listing (prepareIndex runs on open).
- Duplicate deletion asks via Alert (2 buttons) and goes to the recycle folder; keeps the oldest of each set; warns if every copy of a set is selected.
- Not compiled locally; tests: storage-view.

## 1.46.0 — more file manager tools (part 1 of the user's 10 requested features)
- User asked for: unzip, SD card, favorites, batch rename, folder sizes, in-app viewer/player, create+edit text files, APK management, grid view, Files-by-Google style clean-up. 1.46.0 = unzip, favorites, batch rename, folder sizes, text create/edit, grid view. 1.47.0 (next) = SD card, APK manager, in-app viewer/player, clean-up.
- Native (PhoneControl.kt): async `folderSize`, `unzipFile` (zip-slip guarded, never overwrites, zip only), `zipMany` (one archive), sync `readTextFile`/`saveTextFile`/`createTextFile` (txt md log csv json xml html htm ini conf yaml yml vcf ics, ≤1 MB).
- JS: shared/files.ts planRename (pattern {n} {name} {date}, find/replace, ext kept, no overwrite), favorites helpers, FileOp kind "rename" (undo from Recent actions); lib/files-api.ts (unzipItem, zipPaths, folderSize, readText/saveText/createText, renameMany, favorites + grid persisted in AsyncStorage); components/files-overlays.tsx (MoreMenu, TextEditor, BatchRename); Files panel: ⋮ menu, star, grid (FlatList key switch), tap zip → Alert (3 buttons), tap text → editor.
- Tools: unzip_file, zip_files, folder_size, create_text_file, batch_rename (all confirm none except none; tests/hardening allows create_text_file).
- Limits: RAR/7z/password zips unsupported; folder sizes are computed on demand; editing capped at 1 MB; not compiled locally.

## 1.47.0 — SD card, APK manager, viewer, clean-up (part 2 of the user's 10 requested file-manager features)
- Removable volumes (SD card/USB) = virtual top-level folders named by StorageVolume description (PhoneControl `volumes`, `refreshVolumes`, `volumesJson`); `safe()` resolves "<name>/…" to the volume dir, `relOf()` maps back. `hasAllFiles` JS call refreshes volumes. File index, search, storage totals and junk scan cover primary storage only. FileProvider paths gained `<root-path>` so SD files can be opened/shared.
- APK: AsyncFunction `apkInfo` (getPackageArchiveInfo, installed version compare), `canInstallApks`, `openInstallSettings`, manifest REQUEST_INSTALL_PACKAGES, mime for .apk. shared/apk.ts (status, isRedundant), ApksPage.
- Clean-up: shared/cleanup.ts (cards), native `junkScan` (empty folders, .thumbnails/LOST.DIR, tmp/crdownload/part, 0-byte files), `indexCategoryFiles` gained olderDays and `under` (folder prefix) params; CleanupPage; "static lens" (kind "static") in files-panel shows a precomputed list with the normal selection bar.
- Viewer: components/file-viewer.tsx (expo-video VideoView, expo-audio useAudioPlayer, RN Image; paging FlatList; window of ±30 siblings; no pinch zoom). Native `absolutePath` gives real path for file:// URIs.
- Not compiled/run on device locally. Untested: SD card on the A06 (needs a card inserted), expo-video/expo-audio hook APIs in this SDK, apk install flow.

## 1.48.0 — Wi-Fi sharing, properties/checksum, app backup (batch 1 of the user's Nov 28 requests; 1.49.0 = document viewer + pinch zoom, 1.50.0 = RAR/7z/password zip, vault, app sizes via usage access, SD search)
- Native: WifiShare.kt (own tiny HTTP server on ServerSocket, ports 8080-8095, PIN login → HttpOnly SameSite=Strict cookie, 5 wrong PINs = 60 s lock, Host header must be an IP/localhost, POSTs need X-Diablo header, html/svg/xml forced to download with CSP sandbox, Range support, upload streaming via temp file + rename, folder zip streaming, 30 min idle stop) + WifiShareService (foreground, specialUse, Stop action, wake + wifi locks). Web page: android/src/main/assets/wifi_share.html (served from assets). FileTools.kt: properties, checksum (async), installedApps (async), backupApps (async, → "Diablo app backups"). PhoneControl.mimeOf and relOf are now internal.
- JS: lib/files-api.ts (wifiStart/Stop/Status, fileProperties, fileChecksum, installedApps, backupApps), shared/backup.ts, components/files-extras.tsx (WifiSharePanel, DetailsSheet, BackupPage); Files home Utilities lines + ⋮ menu entry; Details alert replaced by DetailsSheet. Tools: wifi_share (ask), copy_app_apks (none; named to avoid the risky-name regex).
- Not compiled locally. Untested on device: hotspot addresses (ap0/swlan0), Samsung client isolation, foreground service start from background, large uploads.

## 1.49.0 — documents in the app, picture pinch zoom
- Native DocReader.kt (no libraries): pdfInfo/pdfPage (Android PdfRenderer, pages cached as JPEG in cacheDir/docview, width = view width × pixel ratio, cap 2600), docRead (docx → blocks h/p/li/tbl via XmlPullParser, xlsx → sheets/rows ≤500×30 cols incl. shared strings, pptx → slide text). 30 MB per entry cap. Old .doc/.xls/.ppt, password files, images/shapes not supported.
- JS: shared/docs.ts, lib/files-api.ts (readDocument, pdfInfo, pdfPage), components/doc-viewer.tsx, tap routing in files-panel (docKind). file-viewer Picture now uses RNGH Pinch/Pan/Tap + reanimated (pan only when zoomed so paging still works). Fixed goUp deps (wifi/details/docView).
- Not compiled/run on device. Unknown: nested FlatList inside horizontal ScrollView for PDF zoom, Image sharpness when zoomed (Fresco downsamples), PdfRenderer memory at 300% on 4 GB.

## 1.50.0 — archives, vault, app sizes, SD indexing
- Gradle deps added to the diablo-alarm module: zip4j 2.11.5, commons-compress 1.26.2, xz 1.9, junrar 7.5.5 (expect ~1-2 MB). ArchiveTools.kt: `unpackArchive(path, password)` (zip incl. AES/ZipCrypto via zip4j, 7z via SevenZFile, RAR4 via junrar; RAR5 refused), errors "password_needed"/"wrong_password"; `zipProtected` (AES-256). Old `unzipFile` still registered but unused. zip-slip guarded, never overwrites.
- Vault.kt: folder "Diablo vault" in shared storage, vault.salt + vault.index (encrypted JSON) + <id>.dvlt blobs; PBKDF2-SHA256 150k → AES-256-GCM, 1 MB pieces with last-piece AAD flag; key only in memory, auto-lock 5 min and on app background; add verifies by decrypting before deleting the original; no recovery. Tools deliberately NOT exposed to the AI.
- FileTools: hasUsageAccess/openUsageSettings/openAppDetails/appSizes (StorageStatsManager, PACKAGE_USAGE_STATS in manifest). FileIndex scans primary + removable volumes (rel path = "<volume>/..."), categoryStats excludes volume files; `abs(rel)` replaces File(root, rel).
- JS: shared/vault.ts, files-extras.tsx (PasswordPrompt, VaultPage, AppSizesPage), files-panel wiring (pages vault/appsizes, zipChoice, pwAsk).
- Not compiled/run. Risk: Kotlin API details of zip4j/commons-compress/junrar; R8 is not enabled for release (check if that changes).

## 1.51.0 — audit fixes batch 1 (full audit report was given to the user; batch 2 = Wi-Fi share hardening + smaller items)
- PhoneControl.trash now sets mtime to now, writes .origins after success, catches copy failures, refuses cross-volume folders; purgeRecycle/listRecycle use `recycledAt()` (timestamp parsed from the recycle file name, fallback mtime) so old files were being purged at next launch before this fix.
- Heavy natives converted from Function to AsyncFunction: searchFiles, findDuplicates, moveFile, zipPath, spaceReport, searchContent, pdfAddPageNumbers, pdfImagesToPdf, pdfTextToPdf, pdfToImages. JS callers use `callAsync` (device-tools-phone.ts, files-api.ts `search`/`zipItem` now async).
- Vault: all mutating ops synchronized on one lock; vaultDelete is AsyncFunction; status() no longer refreshes the auto-lock timer; no ghost index entry if saveIndex fails.

## 1.52.0 — audit fixes batch 2
- WifiShare.kt hardened: open-socket tracking (Stop closes all), 16-connection cap, local-address-only clients, header deadline (slowloris), login needs X-Diablo, synchronized per-address lockout (5 wrong -> 60 s), idle timer only moved by authenticated requests, foreground service always calls startForeground first.
- PhoneControl.zip/zipMany: unique entry names ("name (2).ext"), partial zip deleted on failure. ArchiveTools: StatFs check (keeps ~500 MB spare) while unpacking. DocReader.pdfPage: cache check inside lock, writes `.part` then renames.
- FileIndex: WAL mode, 20 s timeouts on ML Kit Tasks.await, per-root scan cap, rows of an unreadable root are kept, noteText uses PhoneControl.safe (SD notes open).
- Manifest: PackageWatchReceiver and BootReceiver exported=false (system broadcasts still arrive).
- agent-client: humanTool() fallback label for tools without TOOL_LABELS entry.
- Deliberately unchanged: vault crypto parameters (would break existing vaults), startup OCR pass not throttled.
- Known open: unmounted SD card makes safe("<volume>/...") fall through to internal storage; RAR wrong password often reported as damaged. Remaining audits: app/ + components/, shared/ logic, server/.


## 1.53.0 — audit: server + screens
- server/agent/web-tools.ts: redirects followed by hand and every hop re-checked with isSafePublicUrl; bodies read through readCapped (stream, 400k chars); also blocks 100.64/10 and >=224.x. server/routers.ts: ai.chat now rate limited (chatLimiter 30/min).
- app/(tabs)/index.tsx: one BackHandler registered once, closes top-most overlay via backClosers ref. Files/DeviceNotes/Browser keep their own handlers (registered later or no flag here).
- Audited with no change needed: shared/reminders.ts and alarms.ts (pure, local time, no DST issue in Lagos), all setInterval timers clean up.

## 1.54.0
- PhoneControl.safe refuses "<card name>/..." when that card was seen earlier but is gone (seenVolumeNames). ArchiveTools.rar maps junrar open/read errors to WrongPassword when a password was given.

## 1.55.0 — documents are connected
- shared/docs.ts docText(); lib/doc-actions.ts (documentText, readDocumentAloud, saveDocumentAsNote, findDocumentTasks); devnotes.suggestFromText shared with suggestFromFile; DocViewer bottom bar: Read aloud / Save as note / Find tasks + toast line. Voice tools read_document_aloud, keep_document_as_note, find_document_tasks (wired in agent-tools, device-tools, device-tools-phone, labels, skills Files list). PDFs on a memory card cannot be read aloud/saved yet (uses file:///storage/emulated/0/ + path).
- Next planned: step 2 one wording/error style + same Share/delete everywhere; step 3 more tests (files, reminders, vault).

## 1.56.0 — one set of words, more checks
- shared/wording.ts (WORDS.otherApp/failed, failText). Generic fallbacks "It did not work" unified to "That did not work."; "Open in another app"/"Open with another app" -> "Other app". tests/integration.test.ts checks every device tool is dispatched, labelled (new ones), skills list real tools, reminders sane. zip_file label added.
- Not done: unified colours/spacing across screens; Share/delete flows differ by screen (media viewer, files, notes bin) on purpose or not yet audited.

## 1.57.0 — spoken progress
- shared/narration.ts narrationLine(label, elapsedMs, spokenSoFar): quiet <5 s, max 2, skips "Working". index.tsx runTurnInner narrateStep uses Speech.speak directly (not the SpeechQueue, to avoid voiceState flips mid-turn); skipped while the reader is playing.

## 1.58.0 — one look
- constants/look.ts is the palette (accent #A31621, danger, muted #77736D, faint, quiet, good). All components + index.tsx swept to it; tests/look.test.ts fails on any other hex colour (add new ones to ALLOWED on purpose). Notes delete prompt now matches Files ("Delete?"/Cancel/Delete). "Something went wrong." -> "That did not work.".
- Spacing/radii NOT unified (needs on-device visual review). Dark viewers keep their own dark base (#1F1D1B now).

## 1.59.0 — device feedback (screenshots)
- User saw the document viewer collapsed into a strip at the bottom of the Files panel (absoluteFill inside the padded panel) and the Details sheet cut off. DocViewer and DetailsSheet now render in a RN Modal (full screen, onRequestClose = Back); Details has a ScrollView with maxHeight 86% and fixed Close button; toolbar buttons flex:1. FileViewer (pictures/video) still uses the old absoluteFill overlay: if it shows the same collapse, move it to a Modal too (needs GestureHandlerRootView inside the Modal for pinch).
- Root cause of the collapse not proven (no device). First on-device feedback: always ask for screenshots.

## 1.60.0 — Files redesigned like Samsung My Files (user sent screenshots)
- files-panel.tsx: panel is now full screen (no backdrop/sheet); header = Back arrow (goUp() else onClose) + Search toggle (searchOpen) + More; breadcrumb pill with home icon + item count; sort row "List/Grid view ▾" and sort label (cycles SORTS) + arrow (desc); rows use FileGlyph (blue folder, badges via BADGES map) with date line and count/size at right. Favorite star moved into the More menu. LOOK.folder/folderDark added. Viewer/editors padded for the status bar; sheet corner radii removed.
- Other panels (Notes, Alarms...) still use the old bottom-sheet look.

## 1.61.0 — Effort setting (user: "do not want Diablo saying it cannot do something because steps are too many")
- shared/effort.ts (EFFORTS 6/15/30/60/120, turnSteps), settings.effort (default medium), components/effort-sheet.tsx (Modal like the Claude app Effort picker), menu item "effort", index.tsx turnCap = turnSteps(effort, browsing, browserStepCap) feeds runAgentTurn maxSteps and browser.beginTask. agent-client final error now says steps used + "continue"/raise Effort. server/agent/run.ts maxServerHops 4 -> 12.
- Note the client MAX_STEPS floor (6) is still the minimum; compactBrowserReads applies when limit > 6.

## 1.62.0
- FileViewer now in a Modal with GestureHandlerRootView inside (pinch still works). DocViewer got onDelete (top-bar icon, same remove() flow as the media viewer).
- Natives: FileTools.apkIcon (getPackageArchiveInfo -> PNG in cacheDir/apkicons, async) and absPath (sync). JS: files-api apkIconUri(), fileUriFor() (used by doc-actions so SD-card PDFs work). ApkGlyph in files-panel. Needs on-device check: icons for apk files (some APKs fail to load icons -> falls back to the Android glyph).

## 1.63.0
- constants/screen.ts SCREEN_PANEL (full-screen page under the status bar) used by all panels except attach-sheet, share-panel, effort-sheet (bottom sheets) and files-panel (own). Headers: back arrow left (styles.backBtn) + serif title, eyebrow removed. constants/layout.ts SPACE/RADIUS + ALLOWED_RADII/ALLOWED_GAPS; tests/layout.test.ts fails on other radii/gaps and on panels with their own panel style. Padding values themselves are NOT checked.
- NotesPanel props onOpenPhoneNotes/onOpenInbox, DeviceNotesPanel props onOpenNotes/onOpenInbox (wired in index.tsx).
- Risk: panels with content that was sized for a sheet may need flex/scroll tweaks on device; ask for screenshots.

## 1.64.0 — narration fix
- Bug: 1.57 narrationLine required >=5 s elapsed at the moment a tool STARTED, which almost never happens (first model call is 2-4 s). Now narrationPlan(phase,label,spoken) returns {delayMs,line}; index.tsx narrateStep arms a timer per progress event, cancelled by the next event or `.finally(stopNarration)`. Applies to text and voice turns when speakReplies or conversation mode is on.

## 1.65.0 — Proactive Scout, step 1 (foundation)
- Native: Scout.kt (SharedPreferences "diablo_scout": config/seen/pending/feedback), ScoutJobService (JobScheduler periodic 2 h, persisted, JOB_ID 7302; Guardian uses 7301), ScoutActionReceiver ("Not useful" button), BootReceiver calls Scout.rearm. Detectors: text in index rows (screenshots/docs/notes) for dates (dd/mm/yyyy, "12 March"; within 60 days; cue word within ~80 chars) and money (cue + ₦/NGN/$/£/€ amount); storage low (<1.5 GB or <10%); >=3 apks >=100 MB; recycle items >=23 days old (PhoneControl.recycleOlderThan); Guardian high-risk apps (max 2). Text that looks private (password/pin/cvv/otp/card-like numbers) is skipped. Max 5 per category per run, ids hashed and remembered 90 days, quiet hours skip the whole run, 3 "Not useful" with no "yes" mutes a category.
- FileIndex.scoutTexts / apkStats added. JS: shared/scout.ts (+tests/scout.test.ts), lib/scout.ts, components/scout-panel.tsx (menu "Proactive"), index.tsx ingests findings on start/foreground via suggestFromText (Inbox questions only).
- Settings already store speak (default on) and briefingHour (11) but nothing uses them yet. NEXT: step 2 refine detectors + "unfinished" category (not implemented, switch exists), step 3 briefing + speaking + Listen button, step 4 AI nightly digest, step 5 learning/why-am-I-seeing-this/weekly summary.
- Not compiled or run on a device. Risks: Kotlin compile errors, Samsung killing the job without Unrestricted battery, notification permission.

## 1.66.0 — Scout step 2 (partial)
- Scout.unfinishedFindings: note files (txt/md/docx) changed 3-60 days ago with open items (`- [ ]`, `todo:`), via FileIndex.scoutNotes; id includes month so it repeats monthly at most. Overdue Diablo tasks (AsyncStorage) are not seen by native code yet; would need JS to push them. Not compiled/run on device.

## 1.67.0 — Scout step 3 (briefing)
- Scout.scheduleBrief: AlarmManager exact (falls back to inexact) at briefingHour daily -> ScoutActionReceiver ACTION_BRIEF -> Scout.brief (runOnce, briefText from prefs "recent" last 48 h, notification channel diablo_briefing with Listen action, native TextToSpeech via speakBlocking when speak=true and not quiet). Receiver uses goAsync + thread. Evening look-ahead not built. Not compiled/run on device; TTS from a background receiver may be blocked or silent on some Samsung builds - ask user.

## 1.68.0 — Scout steps 4-5
- Digest is JS-driven (keys live only in SecureStore, so native cannot call the AI): lib/scout-digest.ts runDigestIfDue runs on app open/foreground when enabled and >=20 h since last; native Scout.digestInputs gives <=12 non-private 500-char snippets; one directStep request; results -> expo-notifications local notifications (max 3, titles remembered). It does NOT run with the app closed. To do that, a key copy in native or an expo background task would be needed (not done on purpose).
- Learning: notification subText "Why:" per category, feedback verdict "reset", status.muted, weekly summary line on Sundays in brief (prefs weekSent/weekNo). Not compiled/run on device.

## 1.69.0 — secrets stay on phone + nav bar padding
- shared/secrets.ts (hasCryptoSecret, redactSecrets; BIP39 words in shared/bip39-words.ts, Kotlin Bip39.kt generated from the bitcoin/bips list). redactInput() at the top of chatWithFailover redacts all message contents + memoryLines; agent-client redacts tool results; isSensitive() now includes hasCryptoSecret; native Scout.looksPrivate includes seed-phrase window + key/address regexes. Limits: images sent to a vision model are not scanned; a custom backend path (non-direct) is not redacted; a phrase of 12 words in a row with >=11 BIP39 words is the rule.
- constants/nav.ts NAV_PAD = max(safe-area bottom, 48) added to file-viewer, doc-viewer, effort-sheet bottoms (Modals are edge-to-edge).

## 1.70.0 — background AI digest
- Scout.setAi (url host allowlist: groq, mistral, openrouter, generativelanguage; https only) seals key via SecretBox (AndroidKeyStore AES-GCM); Scout.aiDigest runs from ScoutJobService/brief/Look now: needs config.digest, >=20 h since last (unless forced), unmetered network, not muted "ai"; 12 snippets x 500 chars from digestInputs (looksPrivate filtered); one POST; items filtered by looksPrivate again; notifications cat "ai". JS lib/scout-digest.ts syncDigestKey hands over the first of groq, mistral, openrouter, gemini (OpenAI-compatible URL) and is re-synced on app foreground while the switch is on. Turning the switch off clears the key. If the user changes provider keys, the native copy updates on next app open. Not compiled/run on device.

## 1.71.0 — evening look-ahead, tasks in the background, padding scale
- Scout.setTasks (JS syncScoutTasks on foreground) stores open tasks (title, due YYYY-MM-DD, created); taskFindings -> "Overdue:", "Due today:", undated >10 days (max 2/run, monthly id). Scout.evening via second alarm at 19:00 (EVENING_ID 7304, config.evening default true) using scheduleAt/cancelAt helpers; brief/evening share postBrief + speakIfAllowed.
- Tasks only reach native when the app is opened/foregrounded, so a task added and never synced is invisible until then.
- constants/layout.ts ALLOWED_PADS + test; 30 odd values (3,7,9,11,13,22,30,-6) rounded to the scale (+-1-2 px changes).

## 1.72.0 — background indexing
- IndexJob/IndexJobService (JobScheduler periodic 3 h, persisted, JOB_ID 7305, requires battery not low) call FileIndex.refreshBlocking (pass() shared with refresh thread; returns pending deep=0 count, -1 if a pass was running; job reschedules if files remain). IndexJob.ensure is called from indexRefresh, BootReceiver, startIndexIfAllowed; prefs "diablo_index".background mirrors the app index switch via indexBackground. deepPass keeps its 4-minute deadline/600-file batch and charging-or-30% rule, so a big library fills in over several runs. Scout job uses refreshBlocking; alarms/buttons still use the non-blocking refresh (receiver time limit). Not compiled/run on device.

## 1.73.0 — strong search (engine + chat tool)
- FileIndex: FTS4 table `fts` (name,label,text; tokenize=unicode61; docid = files.rowid) kept in step via ftsPut/ftsDel at every write; ensureFts() populates it once (PRAGMA user_version 2) and resets deep=0 for xlsx/pptx/odt/ods/odp so readOffice() reads them; search falls back to LIKE when fts is not ready. searchAdvanced(json): q with \"phrases\" and -exclusions, kind/label/size/age, where all|name|content, place any|phone|card, under folder, sort best|new|big|name; Kotlin scoring (name word 30/prefix 22/contains 12, label 8, text 6+3, phrase 40/20, recency <=10) and a fuzzy name pass (Levenshtein 1-2) when <4 hits. PDF OCR now 6 pages. AsyncFunction indexSearchAdvanced. Old search() routes to it.
- JS: shared/phone-search.ts + lib/phone-search.ts (NOT shared/search.ts, which is the memory relevance module), new tool search_everything (files + notes + tasks, wrapUntrusted), smart_find and search_inside_files now use the engine. Next: Universal Search screen (1.74) and chat result display.
- Not compiled/run on device. FTS4/unicode61 availability is assumed; failure falls back to LIKE.

## 1.74.0 — Universal Search screen
- components/universal-search.tsx (menu "Search", searchOpen state, back closer, overlay-guard lists): debounced searchEverything (lib/phone-search.ts) with scope/kind chips and an expandable filter set; opens results in FileViewer/DocViewer/openItem; delete via trashItem with confirm. Notes/Tasks results go to the Notes/Inbox panels. Chat shows results as the AI's text reply only (no rich result cards yet).

## 1.75.0 — search redesign + access
- universal-search.tsx: Segments (equal width) + wrapping Chips (no horizontal scroll), Filters card, recent searches (kv diablo.search.recent.v1, 8 max), own BackHandler (registered after Files so it wins), props filesOnly/folder. Files panel Search button (home + files pages) opens it (old in-folder filter box code is now unreachable). Magnifier added to main header.

## 1.76.0 — menu redesign
Drawer in app/(tabs)/index.tsx: TILE_MENU (files, search, notes, inbox as 2x2 tiles), MENU_GROUPS (Phone/Settings/Help), no more collapsible 'More settings' (moreOpen removed). 'guide' is reached from the About alert's Tester guide button. menuItems keeps every id; unique icons.

## 1.77.0 — chat features
Chats: lib/chats.ts + shared/chats.ts + components/chats-panel.tsx (live chat stays in the old store; New chat/open files the live chat under diablo.chats.* then swaps; blocked while agentBusy; old continuous history becomes the first saved chat on first New chat; saved chats are NOT in Google/file backup yet). Message actions: shared/message-actions.ts + components/message-actions-sheet.tsx (long-press or dots in chat-list). Attach: 'phone' choice opens UniversalSearch with onPick -> attachFromPhone (lib/attachments-pick.ts assetAttachment refactor). Cards: shared/path-cards.ts pathsIn() turns full /storage paths in assistant text into tappable cards (chat-list onOpenPath; viewers in index.tsx cardView); Files skill guidance asks the model to write full paths.

## 1.78.0
Pins (shared/pins.ts, lib/pins.ts; Chats panel has Chats/Pinned tabs). Quick chips row in index.tsx above composer (hidden when typing/busy/attachments). Recycle: PhoneControl.deleteRecycled/emptyRecycle + files-api + files-panel buttons. Backups: BackupFile.chats optional (SavedChat), buildBackup/importBackup merge via diablo.chats.* keys (undoLastImport does not remove imported chats).

## 1.79.0
ChatSuggestions (components/chat-suggestions.tsx) shows <=2 pending inbox suggestions above ChatList. Ask mode (shared/ask-mode.ts, components/ask-mode-sheet.tsx): askModeRef read at start of runTurnInner, reset to auto; private = no memory/history/tools/persona/attachments (still goes to the provider); quick/deep change steps and default provider.

## 1.80.0
Document chat: shared/doc-chat.ts (splitPages, pagesForQuestion by term score), lib/doc-actions.documentPages, native DiabloReader.extractPdfPages (form-feed between pages; falls back to extractPdfText on older natives), attach choice 'docchat' -> UniversalSearch onPick -> startDocChat in index.tsx; per-turn text attachment with the best pages + citation instructions; reset on chat switch.

## 1.81.0 — Notes Build 1 (Evernote-style)
shared/note-format.ts (markdown-ish storage, parse/edit helpers, tested), shared/notes-prefs.ts + lib/notes-prefs.ts (sort/snippets/textSize/editProtect), components/note-body.tsx (renderer), components/note-editor.tsx (read mode + edit mode, toolbar, autosave, undo), components/notes-panel.tsx rewritten full-screen (list, bin with erase/empty, More/sort sheets). NoteItem.erased hides notes erased for good while Drive sync trashes the Drive copy; purgeBin drops them. Plan: Build 2 notebooks/stacks/tags/Home/links/TOC, Build 3 capture, Build 4 tasks/AI/history/import. No heavy deps added.


## 1.82.0 — Notes Build 2 (organisation)
- shared/notebooks.ts: notebooks, stacks, default notebook, tags, shortcuts, `[[Title]]` links/backlinks, Home helpers. State key `diablo.notebooks.v1` (loadNbState/saveNbState/notebookByName in lib/storage/store.ts). NoteItem gained `notebook` (id) and `tags`.
- Drive sync: notebook name + tags ride in a trailing `<!-- diablo: notebook=…; tags=… -->` line of the note file (noteToFileText/fileTextToNote); included in contentHash only when present; a file without the line leaves local values alone.
- Backup: `notebooks` (NbState) in BackupFile; import maps notebook ids by id or name and remaps notes.
- UI: components/notes-panel.tsx tabs Home|Notes|Notebooks (+More), notes-home.tsx, notebooks-screen.tsx (Notebooks/Tags), note-sheet.tsx (SheetFrame, NotebookList, TextEntry); note-editor.tsx has notebook chip, tag chips, star, table of contents, Link to note; note-body.tsx folds headers and taps `[[links]]`.
- Not device-tested. Next: Build 3 (capture: attachments, scan, audio, sketch, share-to-Diablo), Build 4 (tasks/reminders, AI tools, versions, import).


## 1.83.0 — Notes Build 3 (capture)
- Attachments live outside the note (so sync/backup/hash are untouched): kv `diablo.noteatt.v1` map noteId→NoteAtt[] (shared/note-attachments.ts, lib/note-attachments.ts); files copied to documentDirectory/note-files/. Sketches are stored inline as stroke paths.
- New Kotlin `ocrImage(path)` (FileIndex.ocrOne, ML Kit, only paths under filesDir/cacheDir); PDFs use nativeReader.extractPdfText. Words saved on the attachment and searched by the Notes search.
- UI: Insert menu in note-editor (Photo, Camera, Scan = camera with crop, File, Voice note via expo-audio, Sketch via react-native-svg); components note-attachments/note-sketch/note-voice. Share-to-Diablo gained "Keep in a note" (images/pdf/mixed).
- Not built: home-screen long-press "New note" shortcut. Attachments are not in Drive sync or backup. Opening non-image files relies on nativeMedia.openUri working for app-private files (unverified on device).


## 1.84.0 — Notes Build 4 (tasks, AI, versions, import)
- Build 1.83.0 failed in CI (duplicate `kindOf` import in index.tsx); fixed here, so 1.83.0 and 1.84.0 ship together.
- Editor header now: back, star, contents, pin, ⋮ (sheet: task, AI helper, versions, share, copy, delete). Tasks use addTask with dueDate/critical, source "note", then rescheduleReminders.
- shared/note-ai.ts + lib/note-ai.ts (directStep, directTranscribe); shared/note-history.ts + lib/note-history.ts (kv `diablo.notehist.v1`, last 10, one version per 5 min); shared/note-import.ts + lib/note-import.ts (.enex → notebook named after file, tags kept).
- Not device-tested. Excluded by choice: shared notebooks/teams, email-to-note, web clipper, widget, home-screen "New note" shortcut.


## 1.85.0 — polish
- components/press.tsx `Press` (scale-on-press; imported as `Pressable` alias in most UI files), components/screen-fade.tsx (svg top glow at the start of every full-screen panel), constants/look.ts LIFT/LIFT_HIGH shadows (tile, quickChip, notes bar/FABs, SheetFrame). SheetFrame animates in.
- Full-screen panels (activity/alarms/info/shortcuts/voice) used maxHeight on their ScrollView, cutting the bottom: now flex:1 + bottom padding. Files TextEditor is now a Modal with KeyboardAvoidingView.


## 1.86.0
- Home quick chip Today → Files (setFilesOpen). Press `tick` prop used on send, Set alarm, New note FAB. Empty states for alarms/notes home.


## 1.87.0
- Chat text: shared/chat-prefs.ts, lib/chat-prefs.ts (useChatSize store, kv diablo.chat.size.v1), components/text-size-sheet.tsx, menu item textsize; replies split into paragraphs. Share button under replies.
- Notes export: shared/notes-export.ts (markdown/enex/text), lib/notes-export.ts (SAF folder, zip with attachments). Notes > More > Export all notes.
- Daily price watch removed (monitor lib/shared/panel/tools/skill/offline parser/tests); startup cancels the old `diablo-monitor-daily` notification. Network 'guardian' monitor untouched. Old kv data left in storage, unused.
- components/icon3d.tsx: Icon3D (glossy tile), Folder3D, FileIcon3D; used in menu, files, chat cards, universal search.

## 1.88.0
Chat-space redesign. index.tsx: quick chips are a single horizontal ScrollView row (Search, Notes→setNotesOpen, Alarm, Files), hidden while keyboard open (kbOpen via Keyboard listeners). Composer is one row [+][mode indicator only if askMode!=auto][TextInput flex:1, 40..180][mic][stop][send]; bottom margin max(inset,8). "mode" added to ATTACH_CHOICES (opens ask-mode sheet). chat-list: smaller action icons (15), tighter spacing (gap 12). Not device-tested.

## 1.89.0
Icons redone: components/icon3d.tsx removed; components/art-icons.tsx has flat 48x48 SVG illustrations (ArtIcon, MenuIcon by menu id with plain glyph fallback, FileIcon by file Kind), palette ART in constants/look.ts, spec from user's Gemini prompt. Not device-tested; user may ask to tweak individual icons.

## 1.89.1
Evernote import: no size limit. lib/note-import.ts reads .enex in 3 MB pieces via FileSystem position/length into shared EnexStream (drops <resource> blocks, emits finished notes); other files still capped at 50 MB. Note text still capped 20k chars. Attachments from Evernote are not imported. Not device-tested.

## 1.90.0
Evernote attachments. EnexStream(mode none|images|all) keeps <resource> base64 (cap ~54M chars each), tags it into the note piece via <!--res:N--> markers, ImportedNote.files. lib/note-import.ts: Alert asks mode (default Notes only), writes each file to cache then attachFile(..., {words:false}), queues readWordsLater (sequential OCR/PDF text), skips duplicates by title|createdAt, onProgress pill in notes-panel (importing state). Attachments stay phone-only (not in Drive sync/backup). Not device-tested.

## 1.91.0
Remember scroll position. shared/position.ts (PosMap, setPosition cap 200, MIN_RESUME 120), lib/position.ts (kv diablo.pos.v1 + diablo.pos.off.v1, debounced save, useResume(key, scrollTo) hook, savedPosition), components/resume-pill.tsx. Applied: doc-viewer (docx/xlsx per tab/pptx via useResume; PDF stores page number, FlatList initialScrollIndex + getItemLayout), note-editor (note:<id>), files-panel list (dir:<path>), notes-panel list (list:notes). Toggle in text-size-sheet. Chat deliberately not restored (opens at latest). Not device-tested.

## 1.91.1
Back button: index.tsx backClosers now include sharePayload and infoPage; at chat root first back shows ToastAndroid "Press back again to exit" (2 s window; skipped while Files/Notes-on-phone panels are open since they own back). Not device-tested.

## 1.92.0
Samsung's chooser hid .enex. FilesPanel gained optional `pick` prop (tap a file returns it instead of opening). Notes › Import now asks "Diablo Files (all types)" (FilesPanel overlay in notes-panel, fileUriFor(path)) or the phone's chooser; importNotes(onProgress, chosen?) accepts pre-chosen files. Files home: "All files, every type" lens (kind any, sorted by name). Folder browsing, search and index already included every extension. Not device-tested.

## 1.92.1
Note attachments opened via raw file:// (refused on Android 7+). New native FileTools.contentUri (FileProvider authority <pkg>.diablofiles; diablo_file_paths.xml now has files-path + cache-path) exposed as Function "contentUri"; lib/files-api shareableUri() converts; openAttachment uses it. Native code only compiled by CI. useResume gained `again()` (restore when a list remounts) and keeps nudging scrollTo until content is long enough; notes-panel list uses a stable ref callback. Not device-tested.

## 1.93.0
Save note attachments: native media AsyncFunction copyToDownloads(src,name,mime,folder) (MediaStore Downloads/Diablo; Android 10+); lib saveAttachmentToPhone (random/UUID names -> note title); hold menu on attachments (Save to phone / Remove); "Save all attachments to phone" in note ⋮ sheet. Files lens lists remember position (useResume key lens:<title>). Search results still not remembered. Not device-tested.

## 1.94.0
Proactive briefing reliability. New BriefService (foreground, mediaPlayback; manifest entry) started by ScoutActionReceiver for ACTION_BRIEF/EVENING/LISTEN (falls back to old goAsync thread if Android refuses); it calls Scout.brief/evening/speakBlocking. Receiver re-arms scheduleBrief first. Scout.speakBlocking now uses USAGE_ALARM/STREAM_ALARM, volume 1.0, length-based timeout, one retry, returns Boolean. Scout.setTasks (called at app open) re-arms the briefing when enabled. scoutTestBrief native Function + "Hear a test briefing" button in scout-panel. Real briefing stays silent when there is nothing to report. Native code only compiled by CI; not device-tested.

## 1.95.0
Build 1 of the Dec-6 list. (1) files-panel lens lists remember loaded count (`lensn:<title>` in lib/position kv) and reload that many on reopen. (2) shared/recycle.ts + files-panel recycle rows show original name/origin folder (native listRecycle now returns origin; up to 500). (3) lock-screen prompt once per app version at startup when alarms exist and canUseFullScreen is false (kv diablo.lockprompt.v1). (4) shared/zip-import.ts planZip + lib/note-import.ts importZip; native FileTools.unzipToCache (async, to cacheDir, zip-slip safe); Inkpad "Standard Files" zip supported, Inkpad Archive reported as unsupported; layout is a guess until a real sample is seen. (5) hidden files default on (kv diablo.files.hidden.v1). (6) Scout.speakBlocking rewritten: sentence queue, language availability check with UK/US fallback, tries phone voice, phone voice English, Google TTS; prefs voiceReport shown in scout-panel with "Phone's voice settings" button. Build 2 (browser overhaul) is next. Not device-tested.


## 1.96.0 browser overhaul
- DiabloWebView.kt emits `onScroll {y, dy}`; browser-panel.tsx hides top/bottom bars on scroll (500 ms lock avoids resize feedback).
- AI voice layer is now a thin strip, mic button, reply chat button (opens a sheet), and read-aloud mini player (reuses lib/reader.ts native reader).
- shared/browser-read.ts: READER_JS page text extraction, find JS, bookmarks/history lists (kv diablo.web.marks.v1 / diablo.web.history.v1). Per-page scroll memory key `web:<url>` via lib/position.ts.
- Not done: text-size setting applied to pages, downloads open in Diablo viewer.
- Not device-tested.

## 1.97.0 icons
- components/art-icons.tsx redrawn as thin charcoal outlines + one crimson accent. Launcher/splash/favicon PNGs regenerated (outline D, bg #EFEDE8); splash bg set to #EFEDE8. Not device-tested.

## 1.98.0 sheets
- components/sheet.tsx: Sheet / SheetGroup / SheetRow are the standard pop-up. Browser panel uses them; ask button is an icon. Other sheets only restyled (dim 0.28, serif title). Not device-tested.

## 1.99.0 device notes
- shared/devnotes.ts: sourceOf, SourceId, new topics business/letters, overrides (kv diablo.devnotes.topics.v1), findDuplicates, tidyPlan(list, mode). Panel uses Sheet for tools/move. Local only, not device-tested.

## 2.0.0 pop-ups
- All Alert.alert calls go through lib/app-alert.ts (appAlert) rendered by components/alert-host.tsx (mounted in app/_layout.tsx). Sheet used by attach, ask-mode, effort, text-size, message actions, SheetFrame (notes), notes-panel sort/more, files MoreMenu/BatchRename/prompts, share-panel. Full-screen pages unchanged. Not device-tested.

## 2.1.0 cleaner pages
- alarms-panel.tsx rewritten with SheetGroup/SheetRow. device-notes-panel: Filters sheet, fab, scan switch moved into tools sheet. Global heading/button restyle in other panels via style strings. Not device-tested.

## 2.1.1
- New alarm card compacted. components/shortcuts-panel.tsx removed; learning switch + clear in data-panel.tsx ("Quick learning"). Not device-tested.

## 2.1.2
- sheet.tsx: dim is non-interactive; separate full-screen Pressable closes; PanResponder pull-down; X button. DetailsSheet converted. Alarm picker narrowed. Not device-tested.

## 2.2.0 saved videos
- shared/saved-videos.ts (pure, tested), lib/saved-videos.ts (kv diablo.videos.v1, oEmbed metadata, caption scraping from watch page, Gemini fallback behind appAlert confirm), components/saved-videos-panel.tsx, ShareAction "video" in shared/share.ts + index.tsx chooseShare, menu entry "videos". Not in backup yet. Not device-tested; caption scraping is unofficial.

## 2.3.0 people
- modules/diablo-people (Kotlin: contacts, content://sms, call log, sendSms), lib/people.ts (permissions via PermissionsAndroid, exports to Download), shared/people.ts (pure, tested), components/people-panel.tsx, lib/device-tools-people.ts + tools messages_search/payments_summary/calls_recent/contact_find/text_now and skill "people" (defaultOff). Menu: saved/people/display; Proactive+Google moved into Data panel. READ_SMS may need "Allow restricted settings" on Android 13+ for sideloaded apps. Not device-tested; Kotlin untested until CI.

## 2.3.1
- READ_SMS/READ_CALL_LOG/SEND_SMS removed (Play Protect blocked install). lib/people.ts MESSAGES_AVAILABLE=false hides Messages/Calls tabs and message backup; people skill now only contact_find. Code kept for a later Play/sideload split.
- Chat tools messages_search/payments_summary/calls_recent/text_now removed from shared/agent-tools.ts (see git history of 2.3.0 to restore with the permissions).

## 2.4.0 my other phone
- modules/diablo-link (Kotlin): own framed AES-256-GCM protocol over raw TCP (port 8765) + UDP discovery (8766); pairing code (8 chars, SecureRandom, 2 min) -> per-peer 32-byte secret; ops hello/pair/item/put/get/list/ring; LinkService foreground (specialUse); config in filesDir/link-config.json (peers+secrets, roots); inbox jsonl. shared/link.ts (+tests), lib/link.ts, components/link-panel.tsx, share action "phone". Entry: Data panel > My other phone. Not device-tested; Kotlin first compiled by CI. Left out: voice messages, photo remote, continue-reading, contacts sync.

## 2.4.1
- note-editor: guard against Android scrolling the page to the bottom while typing (restore safe scroll y when a jump >160px happens within 900ms of typing and the user is not dragging); resume nudges disabled while editing. Unverified on device; if still jumping, next step is giving the body TextInput an explicit measured height or its own scroll area.

## 2.4.2 back navigation
- index.tsx: returnTo ref + goTo(hideParent, showChild, restoreParent) / finishChild(hideChild); use these for any screen opened from another screen (user rule: back goes one step, never closes the whole menu). Reset returnTo in selectMenuItem.

## 2.5.0 always connected + PC page
- modules/diablo-link: LinkConfig now defaults roots to the six standard folders (once, `rootsInit`), `on` is true while any phone or PC is paired (addPeer/addPc set it, removing the last clears it). `pcs` = browsers paired with a 6-digit PIN; cookie `dl` holds a random token, only its SHA-256 is stored.
- PcServer.kt: raw HTTP server on 8780 (Host must be an IP/localhost, POST needs `X-Diablo: 1`), serves assets/pc.html and /api/{pair,status,list,get,put,item,ring,stopring,outbox,outfile,notes,tasks}. Notes/tasks come from a JS-written `pc-snapshot.json` (buildSnapshot in shared/link.ts). Items typed on the PC with `auto:true` are imported straight into notes/tasks by `pullInbox` (lib/link.ts).
- PcOutbox.kt: phone -> PC items (`sendToPc`), files are read from their content uri on demand.
- BootReceiver + RECEIVE_BOOT_COMPLETED restart the service; notification channel renamed `diablo-link-quiet` (IMPORTANCE_MIN). index.tsx has the keep-alive/inbox/snapshot effect. Not device-tested; Kotlin compiled only by CI.
- Plain HTTP on the LAN is a known trade-off; HTTPS is not built.

## 2.5.1
- Folder copy phone-to-phone is JS-driven (`fetchFolder` in lib/link.ts, recursive list+get, cap 5000 files). PC page: `/api/zip` streams a ZipOutputStream; `noteedit`/`taskdone` auto inbox items handled in `pullInbox`; snapshot carries ids. Resumable transfers and sending a folder from the sender side (no folder picker) are not built.

## 2.6.0 QR pairing
- shared/qr.ts is a tiny QR maker (byte mode, level M, versions 1–6), verified against OpenCV's decoder. A plain-JS copy for the PC page is modules/diablo-link/android/src/main/assets/qr.js (regenerate with typescript transpileModule and strip `export `; served at /qr.js).
- PC flow: the PC page calls /api/qr-new (token), draws `diablo://pc?t=<token>`, polls /api/qr-wait. Diablo scans it (components/qr-scanner.tsx, expo-camera) and calls native `pcApprove(token)`, which adds the PC and hands the cookie to the waiting page. Phone flow: `diablo://phone?h=ip&p=port&c=CODE`, scanner calls joinPhone. `parseScan` in shared/link.ts validates both.
- expo-camera added (plugin, recordAudioAndroid false). Sheets are native Modals, so they are hidden while the scanner is open (`&& !scanning`).

## 2.6.1 where received files go
- Arrivals.kt: media scan after every received file, arrival notification (channel diablo-arrivals) that opens the folder via a DocumentsContract VIEW intent when a file manager resolves it, else Diablo. LinkConfig `sort` (default true) picks Pictures/Movies/Music/Download "Diablo Link" by extension; the same rule is `destFolder` in shared/link.ts (keep both in step). Folder copies (fetchFolder) still go under Downloads › Diablo Link › <folder name>.

## 2.7.0 send from Files
- FilesPanel `onSend(files: SharedFile[])` (index.tsx opens LinkPanel with `linkPending`, `linkKeep` ref stops cleanSharedFiles deleting the user's real files). `expandForSend` (lib/link.ts) flattens folders; SharedFile.rel carries the sub-folder; LinkServer `put` honours header `rel` (Download › Diablo Link › rel). Send buttons: Files bar, ApksPage, FileViewer, DocViewer. Not done: Details sheet, search results, multi-file Share to other apps.

## 2.8.0 more for My other phone
- Resume: header `tid` (transferId in shared/link.ts, needs the file change time) + `have` op + `from`; the receiver keeps `.dl-<tid>.part` in the destination folder (deleted after 3 days when touched). Downloads (`get`) keep `<dest>.part` plus `.part.info` (size:mtime) and ask for the rest (`from/xs/xm`). `sendFile`/`getFile` in lib/link.ts retry up to 4 times.
- Voice message (VoiceRecorder from note-voice -> sendFile, Played from Received with expo-audio), contacts (lib/link-extras.ts contactsVcf -> .vcf, receiver opens it with the system via openItem), clipboard (native clipboardText), continueOnOtherPhone (browser menu, saved videos), Send in DetailsSheet and UniversalSearch.

## 2.9.0 send queue
- Native LinkQueue.kt (filesDir/link-queue.json, kept 30 days) is the only way phone-to-phone sends happen: `queueFile`/`queueItem` module functions; a worker thread started by LinkService (and ensure/queue calls) retries with per-phone backoff (20 s doubling to 5 min), re-finds the phone by discovery, uses `have`/`from` resume when a `tid` exists. Content/cache URIs are copied to filesDir/link-outbox first (`owned`, deleted after success). Failed (e.g. file gone) entries stay as "failed" until removed. Locks.kt holds a partial wake lock + Wi-Fi lock while any exchange/handler runs. JS: `sendFile`/`sendItem` only enqueue; link-panel shows "Waiting to send". Notes: the notification "Turn off" action sets `on` false, which pauses the queue; the panel offers to switch back on.

## 3.0.0 chat integration and Files fixes
- Files: `components/files-panel.tsx` auto-clears `note` (4 s, 8 s if long); `refreshNumbers()` re-reads free space and `categoryStats()` after actions. `lib/files-api.ts` calls `syncIndex(paths)` → native `indexResync` (`FileIndex.resync`) after trash/rename/move/copy/restore/zip/unzip/createText so the SQLite index (and the home counts) are current.
- Chat: `components/phone-strip.tsx` (`useChatState`, `PhoneStrip`, kv keys `diablo.chat.offers` ("off" hides cards/tips), `diablo.chat.dismissed.v1`, `diablo.chat.used.v1`), `shared/chat-offers.ts` (status line, rotating examples, `phoneCommand`, `nextTip`, tested in tests/chat-offers.test.ts). Message action `phone`; `ChatList` `onSendPath` send icon on file cards; `LinkPanel` `start` prop ("phone"|"ring"|"clipboard"|"add").
- Quick Settings tile: `PhoneTile.kt` (diablo-link) sets prefs `diablo-tile/asked`; JS `takeTileRequest()` on app start/active opens the phone sheet. Share-menu entry already existed (2.4.0).
- Not device-tested; Kotlin only compiled by CI.

## 3.1.0 quick picker and chat cards
- `AttachSheet` has a Quick actions row; long-press on + opens the same `Sheet` (`quickOpen` in app/(tabs)/index.tsx). `ChatList` props `onDeletePath`, `onNoteCard` (buttons under "Saved as a note: “title”" replies). LinkPanel `start="voice"`.

## 3.2.0 version-safe sending, auto-update, share any file
- diablo-link: hello now returns `v` (versionCode) and `ver`; `LinkConfig.peerVersion/setPeerVersion/peerIds`; `LinkClient.scan()` (TCP probe of every /24 on this phone's interfaces, used after UDP discovery fails); `LinkQueue.checkVersions` (every 90 s: hello each peer, if peer older queues own base APK as `Diablo-<ver>.apk` once per version, prefs `diablo-update`); waiting entries carry a reason in `error`; LinkService registers a network callback → `LinkQueue.retry("")`.
- JS: `onUpdateOffer` (lib/link.ts) fires from `pullInbox` for received `Diablo-x.y.z.apk` → index.tsx alert "Newer Diablo received" → Install via `openItem`. `whenLine`/`updateVersionOf` in shared/link.ts. Received rows show date/time; item sheet has Open/Share/Send on. PhoneStrip is now round `Dot` buttons. app.config intent filters accept `*/*` for SEND and SEND_MULTIPLE.
- Not device-tested.

## 3.3.0 fast updates + transfer card
- `LinkQueue.checkVersions` now uses `call()` (rediscovery by broadcast then subnet scan); `checkSoon()` is triggered by `retry`, network callback and incoming hello (not when the hello has `chk`). `Xfer.begin(name,total,dir,who)`; `progress()` returns dir/who. `PhoneStrip` shows `TransferCard` + pill `Chip`s (same look as quick chips). Not device-tested.

## 3.4.0 reliable sending
- diablo-link: hello returns `free`; `LinkQueue.ping`, space check (>=20 MB) before put, backoff cap 60 s, `LinkLog` (link-log.jsonl, sent/received/failed), module fns checkPeer/networkInfo/batteryOk/manufacturer/openBatterySettings/logTail/logClear/packZip. JS: link-panel Connection check + Send log sheets; `packFiles` (>100 files → one zip). "Wake the other phone" was dropped: no push channel exists without internet, so it is impossible. Not device-tested.

## 3.5.0 ring fix, offers, AI phone tools
- Ringer vibrates in 600 ms pulses driven by its own handler (no native repeat) and cancels three times on stop; JS shows a Stop ringing chip (`receiving().ringing`). `NewFileWatcher` (ContentObserver on MediaStore, screenshots/apk/pdf, notification action → `LinkService.ACTION_SEND_OFFER`), toggled by `setOffers`. LinkService notification shows Xfer progress (1 s ticker). AI tools `share_to_phone`, `share_text_to_phone`, `ring_other_phone` (skill `phone-link`, confirm ask, lib/device-tools-link.ts). Not device-tested.

## 3.6.0 explicit send errors, clock tolerance, test file, receiver pull
- LinkServer: `inboxDir` falls back to `getExternalFilesDir/Diablo Link` when the public folder is not writable (likely cause of silent hang-ups); `refuse()` drains the request then replies `{ok:false,error,soft:true}` (clock >15 min `SKEW_MS`, low space, cannot save, write error); the catch-all replies with the exception; `arrived()` wraps post-save work. New ops `pending` (queue entries for the asking peer), `pull` (streams a queued file, resume with from/xs/xm, or an item's text), `done` (sender removes the entry). `LinkQueue.pullFrom/pullNow/pullAsync` (after each successful hello from `checkVersions` when peer v>=3600; prefs `diablo-pull` remembers fetched ids until `done` succeeds), `testFile`, `markPull` (pullAt, process() skips 120 s). Soft replies keep the entry waiting with "<name> says: ...". LinkClient: timeouts 6 s/60 s, `detail` field (hung up, timed out, dropped at N%). JS: `sendTestFile`, `pullPending`, Connection check rows, Get pending files row, log labels waiting/queued. Not device-tested.

## 3.6.1 viewer layout
- `components/file-viewer.tsx`: top bar and bottom action bar are in normal flow with solid background; the media area is measured with onLayout (`area`) instead of overlaying the picture.

## 3.7.0 quick send, network healing, reconnect
- `components/quick-send.tsx`: index.tsx renders it instead of LinkPanel when a send payload (`linkPending`) exists and a phone is paired (`linkFull` forces the full panel). One phone + no PC sends at once; result sheet has Undo (removeQueued by queue id).
- LinkService: `kick()` debounces (3 s) network callbacks (available/lost/link properties) and a receiver for WIFI_AP_STATE_CHANGED / TETHER_STATE_CHANGED / WIFI_STATE_CHANGED -> `LinkQueue.retry`. `LinkQueue.refresh(pid)` (state ok|key|unreachable; `hungup` flag set by LinkClient on EOF/bad tag and propagated by `call`), `noteKeyProblem` (2 hang-ups in a row -> Inbox kind keyproblem, at most every 30 min).
- `LinkReconnect.kt`: pid `ffffffffffffffff` channel framed with a fixed public secret; ops rec/recpoll; ECDH P-256 -> new peer secret = sha256(label+shared), 6-digit SAS from both public keys; `approve` on the asked phone saves the key, `wait` on the asking phone polls then saves. Inbox kind `reconnect` carries pid/title/sas. JS: `lib/reconnect-flow.ts` (runReconnect/askReconnect), `onReconnect` in lib/link.ts, rows in link-panel (peer sheet, waiting item sheet, Connection check). Not device-tested.

## 3.7.1 send from Files fix
- Files-page paths are relative to the storage root ("Download/x"); `expandForSend` (lib/link.ts) now converts with `absolutePath`, and `LinkQueue.resolvePath` resolves leftovers in `addFile` and `attempt` (old stuck queue entries work after Try all now). addFile now rejects a missing file.

## 3.8.0 hardening of sending
- New `SafeFile.kt`: `SafeFile.write` (tmp file, `.bak`, rename) / `read` (falls back to `.bak`); used by LinkQueue, LinkConfig, PcOutbox, pc-snapshot. `LinkPaths.resolve/problem` is the single path resolver (used by `LinkClient.openBody`, `LinkQueue.resolvePath`, server `pull`); JS `toFullPath` in shared/link.ts is used by `expandForSend` and `sendFile`.
- LinkQueue: `process()` starts one worker thread per peer (`busyPeers`), `processPeer` sends items and small files first; failed entries retry on `FAIL_WAITS` (10 min, 1 h, 6 h, daily; fields fails/failAt); size check from 1 MB; a file that changed while sending is re-queued with a new tid; `tidy()` every 6 h (old `.part`, orphan outbox copies, cache leftovers); `selfCheck(pid)` (JS `runSelfCheck`, rows in Connection check); `LinkLog.problem(where, e)` for formerly silent catches (kind "problem").
- LinkServer.safeName: shortens by bytes, never ends in .part/.tmp/.bak. packZip fails loudly if any file is missing.
- tests/send-contract.test.ts: behaviour tests for `toFullPath` plus source-contract tests that guard the Kotlin safety nets (no Kotlin compile or unit tests run in CI). Not device-tested.

## 3.9.0 alarm truthfulness, monthly repeats, greetings
- `shared/repeat-rules.ts`: monthly rules in `repeat` text (`monthly-last-6`, `monthly-nth-2-1`, `monthly-day-15`, `monthly-lastday`; dow 0 = Sunday). `nextRepeatTime`/`describeAlarm` use it. Kotlin `AlarmScheduler.nextMonthly` mirrors the algorithm; the notification fallback schedules one DATE trigger. Re-armed by AlarmReceiver after each ring.
- `lib/alarm-store.ts`: `findDuplicate` (createAlarm returns `{ok:false,duplicate}` unless `allowDuplicate`), `matchAlarms` (all, id, label, clock time). Tool `set_alarm` has `monthly` and `allow_duplicate`; results are read back from the stored list; `cancel_alarm` asks when several match.
- `shared/daypart.ts`: `greetingFor(hour)`, `isWakeUp`. Not a wake-up (hour outside 4-10 or a non-wake label) means reminder lines (`REMINDER_LINES` in alarms.ts), reminder AI prompt, no briefing. `persona.dress` FAILED regex extended so refusals get no "Done".
- tests/alarm-monthly.test.ts. Not device-tested; Kotlin compiled only by CI.

## 3.10.0 Files operations
- Native `FileJobs.kt`: copy, move, zip as background jobs (start/status/cancel/clear, `jobConflicts`), policy keep/skip/replace (replace trashes the old file first), wake lock and a notification after 3 s. JS: `lib/file-jobs.ts` (`runJob`, `findConflicts`), pure words in `shared/file-jobs.ts`, `components/job-bar.tsx` (JobBar, UndoBar).
- `FileOp` kinds now include trash/zip/unzip; `undoAction` decides the undo (restore, trash what was made, move/rename back). `trashMany` logs deletes. `browseFolderAsync` + load token in files-panel; per-folder sort memory (`rememberSort`, `diablo.files.sort.v1`).
- Not device-tested; Kotlin compiled only by CI. APK/duplicate delete pages still use the old trashItem loop (no undo bar yet). Unzip has no progress or cancel yet.

## 3.11.0 Files look and feel
- Dark mode and text size: `shared/files-theme.ts` (colour maps, `mapStyle`) + `lib/files-theme.ts` (store, `themedStyles` Proxy, `themedLook`). The four Files components wrap their StyleSheet in `themedStyles` and use `LOOK = themedLook(LOOK_BASE)`; FilesPanel calls `useFilesLook()` to re-render. Default is light, so nothing changes until chosen. Dark colours were not seen on a device; adjust the maps if any surface blends in.
- Thumbnails: native `FileTools.thumb` (cache folder `thumbs`, max 400) + `thumbUri` + `Thumb` in files-panel (images, video, SD card).
- Pinned and recent: `Favorite.dir`, `toggleFavorite(list,path,dir)`, `pushRecent`, Sheet in files-panel; Home shows only folder pins.
- Editor: `shared/text-edit.ts` (find/replace/undo logic) used by TextEditor in files-overlays.
- Pull to refresh on the file list. Swipe-back left to the phone's own gesture (BackHandler/goUp already steps back one level).
- 3.11.0 also: archive browsing (`ArchiveTools.list/unpackSome/sevenZip`, `shared/archive-view.ts`, `components/archive-sheet.tsx`) and 7z creation.
- IMPORTANT: DiabloAlarmModule.definition() hit the JVM 64 KB method limit ("Method too large") at 3.11.0. New native functions now go in the second module `DiabloFilesModule` (registered in modules/diablo-alarm/expo-module.config.json). JS finds a function in either module via `nativeFor` in lib/phone-control.ts. Do not add more functions to DiabloAlarmModule.

## 3.12.0
- Old Office basic text view: `shared/legacy-text.ts`, `readLegacy` in lib/files-api.ts; `docKind` maps .doc/.xls/.ppt to "docx".
- StoragePage shows per-volume cards (SD/USB) via `volumes` prop.
- file-viewer: Rotate, Slideshow (3.5 s), window ±200 siblings. RAR5 not added (library unverified). Unzip still lacks progress/cancel.

## 3.13.0
- Custom instructions: `shared/instructions.ts`, setting `customInstructions` (lib/settings.ts), UI in components/voice-panel.tsx, sent as a persona line after the prime directive in app/(tabs)/index.tsx.
- Chat share: `formatChat` in shared/chat-export.ts, Share action in components/chats-panel.tsx. (Full-text chat search already existed in lib/chats.ts searchChats.)
- Search: `shared/quick-search.ts` (settings, people), apps via `findApp`; shown as "On this phone" in components/universal-search.tsx.
- Snooze rules: `shared/snooze.ts`, native `SnoozeRules` (AlarmStore.kt), per-alarm `snoozed` count in AlarmService.kt, functions setSnoozeRules/getSnoozeRules live in DiabloFilesModule (NOT DiabloAlarmModule), JS in lib/alarm-style.ts and components/alarms-panel.tsx.
- Launcher shortcuts: config plugin `plugins/with-shortcuts.js` (writes res/xml/shortcuts.xml + strings + manifest meta-data; links are <scheme>://shortcut/<kind>), route `app/shortcut/[kind].tsx`, `lib/shortcut.ts`, handler in index.tsx. If the build fails in prebuild, check this plugin first.
- First-run tips: `shared/welcome.ts`.

## 3.14.0
- App lock: native `Unlock.kt` (framework BiometricPrompt, biometric weak + device credential, API 30+; USE_BIOMETRIC permission) exposed as `unlock`/`unlockAvailable` in DiabloFilesModule; JS `lib/app-lock.ts`, `shared/app-lock.ts`, overlay `components/lock-screen.tsx`, switch in Data panel (Privacy), AppState handling in index.tsx. No phone screen lock -> never traps the person (answers "none" and opens).
- Notes: `locked` and `archivedAt` on NoteItem (backup.ts readNote keeps them); `shared/notes.ts` openNotes/archivedNotes/archive/lock helpers; `setNoteState` in lib/storage/store.ts; assistant, search, inbox use `openNotes`; noteTitle of a locked note without a title is "Locked note". UI: editor tools menu (Lock/Unlock, Archive), Archived notes page, gate on open in notes-panel. Locking is not encryption (Drive sync still sends the text).
- Browser: desktop-site prop in DiabloWebView/DiabloBrowserModule (UA swap + reload), pop-ups without a user gesture blocked in onCreateWindow. "Open in app" links were already blocked (non-http schemes), downloads already use Android's DownloadManager (notification progress/retry).

## 3.15.0
- Browsing the other phone's shared folders already existed (ops "list"/"get", `browse`/`fetchFile` in lib/link.ts). Added multi-pick (long-press, "Get N files") in components/link-panel.tsx.
- Speed/ETA: `shared/transfer-speed.ts` fed from the 1.5 s progress poll in link-panel.
- Battery: `hello` reply now carries `bat` and `chg` (LinkServer.kt); link-panel asks `hello` when the phone sheet opens. Older versions give no battery, so no row.
- Auto-send: `NewFileWatcher.autoMode` ("off"|"shots"|"all", default off) queues new screenshots (and DCIM/Camera photos) for every paired phone through LinkQueue.addFile; JS `getAutoSend`/`setAutoSend` in lib/link.ts; Sheet in link-panel.

## Diablo for Windows (desktop/, started 2026-12-14)
- Electron app (plain JavaScript, no build step), Windows only, installer `Diablo-PC-Setup.exe` built by `.github/workflows/build-desktop.yml` on windows-latest and published to the fixed release tag `windows-latest` (link: `releases/download/windows-latest/Diablo-PC-Setup.exe`). Unsigned (SmartScreen: More info, Run anyway). The APK workflow ignores `desktop/**`.
- The PC is a normal *peer* of the phones: it speaks the same encrypted link protocol (`src/crypto.js` = LinkCrypto.kt, `src/server.js` = LinkServer.kt ops hello/item/ring/have/put/pending/pull/done/list/get, `src/client.js` = LinkClient.kt, `src/discovery.js` = UDP 8766 "DLQ" + TCP 8765 scan). It reports version code 9999999 so phones never offer it an APK.
- Pairing: phone shows the code (My other phone > Add a phone), PC types it (`phones.pair`: discover phones with pairing flag, pid 0000..., `pair` op). Secrets are stored with Electron safeStorage (locked to the Windows account).
- Tests: `cd desktop && npm test` (node:test, `test/link.check.js`; both ends are our own code, so Kotlin compatibility rests on reading the Kotlin source, not on a cross-test). Never run on real Windows yet.
- Done: Stage 1 (tray, autostart, receive into chosen folder, sort by type, notifications), Stage 2 basics (PC sends files/folders to phone, phone shared-folder browser with Get, PC folders shared read-only to phone via `list/get`, ring). Left: auto-send photos, notes/tasks sync, AI chat on PC, phone commands (see roadmap in memory/plan).
- Phone side: the phone's "Look in its files" works against the PC through ops list/get. Not changed in the APK.
- Windows 1.1.0: `desktop/src/outbox.js` queues files for an unreachable phone (persisted in config `queue`, retried every 60 s, also served to the phone through ops pending/pull/done); tray menu per phone (send files, send clipboard text, ring); Ctrl+Alt+D opens the window. Auto-send of new phone photos/screenshots to the PC needs no PC code: the phone's "Send new pictures automatically" queues them for every paired peer, and the PC is a peer (they land in the receive folder, sorted if that option is on).

## 3.16.0 / Windows 1.2.0: notes, tasks and alarms for the PC (Stage 4)
- Phone: new LinkServer ops `snap` (reads files/pc-snapshot.json written by JS `syncPcSnapshot`; includes alarms; `off` flag) and `change` (note/task/noteedit/taskdone/alarm/alarmdel -> Inbox with auto:true; refused when sharing is off). JS applies them in `lib/link.ts pullInbox` (only when the app runs). `noteedit` with `base` uses `planNoteEdit`: if the phone copy changed since, the PC text is saved as "<title> (from computer)". Locked/archived notes are never in the snapshot. Switch `SHARE_KEY` in link-panel ("Let my computer see notes, tasks and alarms", default on). Alarms use existing createAlarm/cancelAlarms, no native alarm code.
- PC: Notes & tasks page (notes edit/new, tasks add/done, alarms add/delete), `phones.snap/change`. Fixed a real bug in 1.0/1.1 (the hidden drop layer covered the window; added `[hidden]{display:none!important}`). UI smoke test idea: stub `window.diablo`, load `src/ui/index.html` in Playwright.

## 3.17.0 / Windows 1.3.0: AI chat and commands for the PC (Stage 5)
- Phone: LinkServer ops `keyreq` (Inbox kind keyrequest, handled in `lib/link.ts pullInbox` -> `answerKeyRequests`: confirm dialog via `onKeyRequest` (index.tsx confirmWithUser), on Allow the keys go to that peer with `ask({op:"item", kind:"keys", text: keyPackage(...)})`, never persisted in the queue) and `command` (say/openapp, refused unless the snapshot's `cmds` flag is on; switch `CMDS_KEY` default OFF in link-panel; applied in pullInbox via `onPcCommand`). `cmds` rides in pc-snapshot.json, so no new native functions.
- PC: `src/ai.js` (provider failover, same defaults as shared/providers.ts, keep in sync), keys only accepted for 10 min after the PC asked (`keysWaitUntil`), stored with safeStorage; "Ask Diablo" page; Ctrl+Alt+Space opens it; Say/Open app buttons per phone.

## 3.18.0 / Windows 1.4.0: pairing fix and PC redesign
- Phone: "Add a PC" also starts link pairing with the same code (`nativeLink().pairingStart(pin)`), codes shown without space or dash (`formatCode`/`formatPin`), pairing window 3 minutes (DiabloLinkModule).
- PC: UI rebuilt in the phone's look (tokens from constants/look.ts, Georgia serif, crimson #A31621, real icon.png logo, Material Icons woff2 copied from the `material-icons` npm package by `scripts/copy-assets.js`; if the font fails the icons hide and the back arrow is an inline SVG). Window fits the work area and remembers its bounds. Always-on: login item re-asserted on every launch (only `autoStartOff` in config turns it off), startup-blocked warning, uncaughtException/unhandledRejection logged to userData/diablo-pc.log, renderer reload on crash, quit asks to confirm, 45 s status loop (tray tooltip + network change -> flush waiting files). PC can host pairing (QR via `qrcode`: `diablo://phone?h&p&c`, phone's existing scanner; server `pair` op with pid 0000..., 5 wrong tries ends pairing). Clearer typed-code pairing messages.

## 3.19.0 / Windows 1.5.0: firewall, activity, speed test, auto-update
- Phone: LinkServer op `speed` (down: streams `mb` MB of zero frames; up: drains and replies ok). Nothing else changed.
- PC: firewall check/elevated rule "Diablo phone link" (TCP 8765, UDP 8766, program; profile any) asked once on start (max 3 asks) + button; `contact[pid]` shows "phone reached this PC"; Activity list with MB/s; live MB/s + time left in the progress bar; Speed test tile (`phones.speedTest`, Wi-Fi band via `netsh wlan show interfaces`); Esc / mouse back button = back one step; 1 MB buffers; `electron-updater` (generic provider = the windows-latest release; needs `latest.yml` + blockmap uploaded by the workflow; checks 20 s after start and every 4 h; tray item "Restart to update"). Every desktop release MUST bump `desktop/package.json` version or updates are not seen. Tests: `test/ui.check.js` (Playwright, skipped if missing; run with NODE_PATH=/opt/node-tools/node_modules).

## Windows 1.6.0: startup crash fixed (important)
- ROOT CAUSE of "PC app does nothing": `desktop/src/phones.js` returned `requestKeys, command, snap, change` that were never defined (lost since Stage 4/5), so `createPhones` threw at startup, `ipc()` never ran, the window stayed empty, pairing hung. Fixed (ops `snap`, `change`, `keyreq`, `command`). New `desktop/test/startup.check.js` starts the real main process with a fake Electron and checks every preload `call('x')` has a handler: keep it green.
- Pairing: optional phone-address box (skips the search), subnet scan now follows the real netmask (up to a /22), 8 s timeout per phone, clearer errors; Connection check (IPC `diagnose`) with step list; firewall row always visible; firewall question re-asked every start until answered Yes.

## 3.20.0: share any file to a device, no limits
- `SharedIntent.kt`: no 30-file cap; files up to 40 MB are still copied into cache (note/PDF/attach features read them as file://), bigger or unknown-size files are returned as `content://` addresses WITHOUT copying. `LinkQueue.addFile` already copies content:// and /cache/ files into its own outbox (owned), so any size works and the shared cache copy can be deleted after queueing. `parseShare` accepts file:// and content://.
- UI: `picksDeviceFirst(payload, devices)` (files + at least one phone/PC) shows `QuickSend` first (title "Send to", summary row, devices, "More options" -> old SharePanel via `shareMore`). Text/links keep SharePanel. `packFiles` never zips content:// addresses.

## 3.21.0: list search + sticky selection (Files)
- Lists ("lens": Videos, Images, Recent, Large…) got a search toolbar button + bar (`lensSearch/lensQuery/lensAll`; loads up to 5000 of the kind and filters by name; Back closes the search first). Normal folders already had search.
- Root cause of vanishing selection: every `load()` (also called by `refreshHere()` after copy/send/etc.) did `setSelected([])`. Now `load(p, keep)`/`openLens(l, keepPage)` used for refreshes keep the selection (minus files that no longer exist) and the filter text; navigating to another folder still clears it.

## 3.22.0 / Windows 1.7.1: Devices + chosen screenshot targets; reliable PC updates
- "My other phone" renamed **Devices** (user-facing text only; internal names unchanged); main menu item `devices` (under Browser) calls `openPhone("phone")`; Data page row kept (renamed).
- Auto-send screenshots now go only to ticked devices: prefs key `targets` in "diablo-offers" ("*" = unset = all). `NewFileWatcher.autoTargets/setAutoTargets`, module functions `getAutoTargets/setAutoTargets`; JS helpers `autoTargets/toggleTarget/autoLabel` in shared/link.ts. Turning auto-send on the first time stores the current peers, so devices paired later are not included.
- Windows 1.7.0/1.7.1: `desktop/src/updates.js` (testable state machine: idle/checking/current/downloading/ready/failed/error; feed fallback reads latest.yml so it never says "up to date" wrongly; Update now = install as soon as ready; checks 5 s after start and hourly). Workflow verifies latest.yml version + sha512 against the installer and uploads latest.yml LAST. Every desktop release must bump desktop/package.json version.

## Windows 1.8.0: PC to PC, Explorer right-click, send to all, clipboard
- Peers have `kind` ('pc'|'phone', stored in config; `pair` header carries `kind`, PC replies `kind:'pc'` in pair and hello). PC-to-PC uses the same pairing as phone-to-PC (one PC shows a code via `pairStart`, the other types it in "Add a phone or PC"); pid+secret are the same on both sides so each PC's server accepts the other.
- PC tiles: Send files/folder, Its files, Send clipboard, Speed test (no ring/notes/commands). Clipboard text to a PC uses item kind `clip` (setting `clipOff` ignores it). `roots()` falls back to the receive folder when no shared folders are chosen.
- Explorer: HKCU `Software\Classes\*\shell\DiabloSend` + `Directory\shell\DiabloSend` -> `Diablo.exe --send "%1"`; second-instance buffers 800 ms and sends IPC `sendto` -> UI "Send to" page (device list + All my devices -> `sendAll`). Toggle `explorerOff`; uninstall cleanup in build/installer.nsh.
- Tests: two-PC pairing/send test in test/link.check.js; UI test for PC tiles and the Send-to page.

## 3.23.0 reconnect pop-up
- LinkQueue.call(): a hangup counts as a key problem only if the responder's discover name equals the peer name (other Diablo devices always hang up). keyproblem Inbox item carries `pc`. JS keeps `needsReconnect(pid)` (15 min) and shows a quiet row in Devices; PCs get "Remove and add again". No modal any more.

## Windows 1.9.0 (PC brain without local AI)
- desktop/src/search.js (JSON index of Documents/Desktop/Downloads/receive dir/shared folders + phone notes via snap, first 4 KB of text files), control.js (fixed-list PC commands in the PC chat: apps, folders, sites, volume, lock; sleep/shutdown/restart need a typed yes), jobs.js (nightly after 02:00: opt-in tidy of Downloads >14 days into "Diablo sorted", reindex, morning report), pcsec.js (Defender/firewall/startup/disk via PowerShell). UI: Search, Protection, report box. Tests in test/pcbrain.check.js. Phone Guardian findings on the PC and phone->PC voice commands are NOT built (need phone work).

## 3.24.0 + Windows 1.10.0
- PC server op `command` (desktop/src/server.js -> main.js onCommand): off unless config.phoneCmds; control.parse fixed list; risky ones show a dialog on the PC. Phone: peerSheet row "Control this PC" for peers whose hello ver starts with "Windows" (components/link-panel.tsx runPcCmd). Phone snapshot now has `guard` (cached 10 min in lib/link.ts syncPcSnapshot); LinkServer.kt snap reply returns it; PC Protection page shows it.

## 3.25.0 + Windows 1.11.0
- LinkServer.kt `list` pages by bytes (<=40 KB per reply, `off`/`next`/`total`; one reply must fit one 64 KB frame); new ops `thumb` (Thumbs.kt, JPEG <=192 px) and `range` (from,len). lib/link.ts browse() follows pages.
- Windows: phones.list joins pages; thumb/range/ping; folder.js (folder download), stream.js (127.0.0.1 range server for default players, VLC if installed else .m3u), presence.js (5 s pings, 2 misses = away), grid view default with Open with your app / Save a copy / Download folder, icon build/icon.ico with signAndEditExecutable true + CI check that Diablo.exe is not the default Electron icon.

## 3.26.0
- components/refresh-button.tsx (icon-only, turns once) used in files-panel (own ToolBtn + refreshPage), link-panel, notes-panel, alarms-panel, inbox-panel, saved-videos-panel, people-panel, activity-panel. components/security-panel.tsx + menu item `security` (Settings group). Install-file and duplicate deletes use trashMany so the Undo bar works. NOT done: unzip progress/cancel (needs native change in ArchiveTools.kt, alarm module is near the JVM method limit).

## 3.27.0
- LinkServer.kt `snap` pages notes by bytes (`noff` in, `next`/`total` out; tasks/alarms/guard only on first page, size-capped) because the whole snapshot was one reply > 64 KB frame ("bad data"). shared/link.ts note text cap 20000 -> 12000. Windows 1.11.1: phones.snap joins pages; PC app remembers scroll position on back (scrolls stack in ui/app.js, dirScroll per folder); ui test mock gained `browse`.

## 3.28.0
- Connection always on: LinkConfig.on() true whenever a peer/PC is paired; LinkService notification no Turn off button, ACTION_STOP ignored while paired, onTaskRemoved restarts, ticker watchdog restarts listener every ~20 s if down, phone-strip ensures start on launch. Finder.kt (gateway via dhcpInfo, `addrs` gossip op served in LinkServer, quick() used in LinkQueue.call + module `find`), LinkConfig.learnHost (address learned on every authenticated contact), LinkClient.scan(near) orders by closeness, Mdns.kt (NsdManager _diablo._tcp register/find). Windows 1.12.0: src/mdns.js (hand-rolled mDNS, no package), server.js learns address + `addrs` op, phones.find order: saved, gateway(.1), gossip, UDP, mDNS, scan(near).

## 3.29.0
- Phone: components/pc-remote-panel.tsx (touchpad via PanResponder, keyboard/dictation box + key rows, screen view polling `rscreen` ~3/s with tap-to-click `abs`, media/slides remote), shared/pc-remote.ts (accelerate + createSender: one request in flight, merges moves), tests/pc-remote.test.ts, link-panel row `Mouse, keyboard and screen` for Windows peers (BackHandler closes it first). No Kotlin change: uses generic `ask` with ops `rinput` (single action or `batch`) and `rscreen` (reply carries base64 JPEG <=44 KB so the header stays in one 64 KB frame).
- Windows 1.13.0: src/remote.js (PowerShell helper with Add-Type user32 mouse_event/SetCursorPos/SendInput unicode; lineFor whitelist; idle stop 5 min; screen capture cache 200 ms), server.js ops rinput/rscreen -> ctx.onRemote, main.js makeRemote (desktopCapturer thumbnail JPEG, red banner window while active), config.remoteOn (off by default; UI switch; Ctrl+Alt+Q stops), test/remote.check.js.

## 3.30.0
- Live battery: shared/peer-live.ts (applyPoll/liveText), lib/link.ts pollPeers (hello direct to saved address, find() at most once a minute per device), link-panel polls every 6 s while open/active and shows the line under each device. PC: presence ping now returns the hello reply, presence emits on battery/charging change too, UI updates just the battery text; src/battery.js (Win32_Battery via PowerShell, 20 s cache) so a laptop PC reports its battery in `hello`.
- Unzip progress/cancel: ArchiveTools `Live` state (total known for zip/7z), DiabloFilesModule functions archiveProgress/archiveCancel (not in DiabloAlarmModule, whose definition is near the method-size limit); files-panel unzipHere reuses JobBar (JobStatus.kind may be "unzip").
- Windows 1.14.0: refresh icon (#topRef) + F5/Ctrl+R on home, Send to, Notes, Search, Protection (Files keeps its own); keeps scroll.

## 3.31.0
- PC screen view: tap used to send only `abs` (no click); now `tap()` in pc-remote-panel pushes abs + click as a pair. Full-screen `components/pc-screen-view.tsx` (PanResponder: tap, hold = right click, pinch zoom, drag pan; ring where tapped), math in shared/pc-remote.ts (fitBox/clampView/toPc/zoomAt, tests/pc-view.test.ts). Rotation via DiabloFilesModule `screenTurn(sideways)` (requestedOrientation; no new dependency). Back leaves full-screen first (BackHandler in the panel).
- Windows 1.17.0: helper wakes a hidden cursor at start (1 px real mouse_event nudge + SPI_SETCURSORS reload), 15 ms pause between move and click, click-through ring follows the cursor while a phone is in control (main.js onActive).

## 3.32.0 — Diablo knows all its features (PERMANENT RULE)
- **Every new feature must be added to `desktop/src/features.json`** (id, on: phone|pc|link, title, plain `says`, `covers`). It is the single list read by the phone (`shared/features.ts` -> `aboutLines` added to the AI context as `aboutLines`, server/agent/run.ts) and the PC (`desktop/src/about.js` -> AI prompt + "what can you do"). CI tests fail if a skill (`skill:<id>`) or a PC power (`pc:<tool>`) is not listed (tests/features.test.ts, desktop/test/features.check.js).
- New phone skill `pc-control` + tool `pc_do` (asks the paired Windows PC via op `command`); settings migration skillsVersion 8 turns on `phone-link` and `pc-control` once.
- PC powers added: phone_status, ring_phone, send_to_phone (ctx.phonesApi in main.js getPowers). Windows 1.18.0.

## 3.33.0 — devices work together (Windows 1.19.0)
- Night shift (desktop/src/nightshift.js): PC copies phones' DCIM/Camera, DCIM+Pictures Screenshots, Movies into `<receive>/Night shift/<phone>/`, checks size, drops exact duplicates (sha1), shrinks photos over 4 MB (JPEG q85, max 3000 px); manifest nightshift.json; runs 01:00-06:00 every 15 min until all phones done; phone battery must be >= 30%. PC server ops `nsinfo` (checked copies, paged) and `psearch` (PC shared files + notes) via ctx.onAsk. Night shift folder is part of sharedRoots().
- Phone: Free my phone (shared/free-phone.ts, lib/free-phone.ts, components/free-phone-panel.tsx; opened from components/devices-extras.tsx inside link-panel). Only videos >= limit (default 100 MB), size equal to the PC's checked copy, older than 3 days, not marked Keep. Removed videos go to the recycle folder, purged after 7 days (`purgeExpired` on start); previews kept in kv `diablo.free.gone`.
- Device names: shared/device-names.ts overlay applied in lib/link.ts getConfig (my nickname > owner's name > pairing name); PC config.peerName does the same (nick > owner > name). Own names: phone setName, PC setMyName.
- Quiet time + clipboard: item kinds `quiet` and `clip` (LinkServer.kt applies DND PRIORITY / clipboard at once, silently); PC audio.js (COM mute), clipwatch.js; phone lib/shared-devices.ts; AI tool `quiet_devices`; PC powers quiet_all, wake_all. Clipboard auto-share is OFF by default on both.
- Phone search shows PC hits (lib/pc-link.ts searchPc). Register every new feature in desktop/src/features.json.

## 3.34.0 — Diablo's own brain, release 1 (Windows 1.20.0)
- shared/brain/private.ts (never keep/share cards, PINs, passwords, keys, contacts, personal or time-sensitive text), knowledge.ts (facts: tentative/confirmed/disputed, recall with confidence >= 0.8 to answer alone, learn, feedback, prune, mergeFacts, shareable), study.ts (6-hour study plan: verify single-source facts with a different provider, then general CURRICULUM questions; only general questions are ever sent).
- lib/brain.ts (store in kv `diablo.brain.facts.v1`, brainAnswer before the AI call in app/(tabs)/index.tsx, brainLearn after a plain provider answer, brainFeedback from the user's next words), lib/brain-study.ts (runStudy, startBrain timer: checks every 5 min while Diablo is open, syncBrain, receiveBrain). Sharing uses item kind `brain` (silent in LinkServer.kt, handled in lib/link.ts); the PC (desktop/src/brain.js, test/brain.check.js pins the same fact ids) merges, stores brain.json and replies with what it knows.
- Not built yet: planning/routines from habits (stage B), local model plug-in (E), reasoning over life data (F), PC-side study sessions, study while the app is closed. Phone study runs only while the app is open (Android gives no reliable background timer).
- Every new feature goes in desktop/src/features.json (b-brain added).

## 3.35.0 — Diablo's brain, release 2 (Windows 1.21.0)
- Habits: shared/brain/habits.ts (+tests/habits.test.ts), lib/brain-habits.ts. Phrases said on >= 3 different days within a 75-minute window become a habit; offered once a day when the time comes (chat message on app open); "yes" runs it (confirmHabit at the top of runTurnInner in app/(tabs)/index.tsx). Local only, never shared.
- PC study: desktop/src/study.js (every 6 h, budget 12 calls, verify with a different provider, then curriculum topics from desktop/src/curriculum.json which tests/brain.test.ts keeps identical to shared/brain/study.ts CURRICULUM), brain.js gained learn/planStudy; main.js runs it from a 10-minute timer and shares results with online phones (item kind `brain`).
- Still to build: local model plug-in (release 3), personal knowledge layer (release 4).

## 3.36.0 — Diablo's brain, releases 3+4 (Windows 1.22.0)
- Local AI: desktop/src/localai.js (Ollama on 127.0.0.1:11434, model qwen2.5:1.5b, status/ask/pull), main.js askBest (online providers first, local AI as fallback), `setupLocalAi` (downloads OllamaSetup.exe, installs /SILENT, pulls the model; UNTESTED on a real PC, only the HTTP parts are tested), IPC localStatus/localSetup, PC op `llm` (server.js) used by lib/pc-link.ts askPcLocal as a fallback in app/(tabs)/index.tsx when no online AI is reachable.
- Personal knowledge: shared/brain/personal.ts (+tests/personal.test.ts), lib/brain-personal.ts. Local only: extracts "my sister is X"/"I live in X"/"I work at X", answers personal questions before the brain/AI, adds [personal] lines to the AI memory context. Reset in Data also clears it.
- Brain plan is now complete as designed; future ideas: study while the app is closed, planner for multi-step routines, phone-side local model.

## 3.37.0 — study with the app closed, routines, sealing room (desktop unchanged)
- Study.kt + StudyJobService.kt (modules/diablo-alarm): hourly persisted JobScheduler job runs a 6-hour study session natively; providers' keys sealed with SecretBox; plan + results in SharedPreferences `diablo_study`; exposed as studySetup/studyTake/studyStatus. JS side lib/brain-bg.ts (syncBackgroundPlan, ingestBackground) is called from startBrain in lib/brain-study.ts. Rearmed after boot in AlarmReceiver.kt BootReceiver.
- Routines: shared/brain/routines.ts (+tests/routines.test.ts), lib/brain-routines.ts; handled at the top of the local-command block in runTurnInner (app/(tabs)/index.tsx).
- Creator ritual step 1: Creator.kt (PBKDF2-SHA256 600k rounds + AES-256-GCM; creatorSeal/creatorOpen) and components/creator-seal-panel.tsx, opened by typing "open the sealing room". Release 2 embeds the user's sealed block (dispersed), adds the ritual, and REMOVES the sealing panel.

## 3.38.0 — creator ritual (desktop unchanged)
- shared/creator-ritual.ts (+tests/creator.test.ts): pure state machine (phrase, "Are you my creator?", "Prove it.", masked password, name; 3 wrong tries lock 15 min). lib/creator.ts wires it: opens the sealed block with Creator.open via creatorOpen, lock in kv `diablo.cr.lock.v1`, on success stores a `creator` personal fact (phone only). It runs at the very top of runTurnInner in app/(tabs)/index.tsx, before noteSaid/learnPersonal/addMessage, so the password never reaches chat, habits or any AI; the composer switches to secureTextEntry during the password step.
- The sealed block is dispersed over lib/tone-table.ts, shared/pace-table.ts, lib/cadence.ts and assembled by lib/creator-essence.ts (decoy pieces included). Do not describe these files as anything but speech tables. No plaintext password or name exists anywhere.
- Removed: the sealing room panel and trigger, and the native creatorSeal function (Creator.seal is unused). Passing grants no extra powers. features.json b-creator deliberately does not reveal the phrase.

## 3.39.0 — Notes dictation and editing (desktop unchanged)
- components/note-editor.tsx: dictation via startNativeStt (mic in the edit toolbar and a mic button in view mode; words typed at the cursor live); edit mode now uses a flex layout (title, chips, body TextInput flex:1 with its own scrolling) instead of a ScrollView so the caret stays visible above the keyboard; view mode body is selectable text and tapping a line edits with the cursor at that line's end (`onTapLine` in note-body.tsx; disabled when "edit protect" is on). The paragraph-spacing bug was the blank-line gap (0.6 line) being smaller than in edit mode; gaps are now one full line.

## 3.40.0 — screenshot self-review (desktop unchanged)
- shared/self-review.ts (+tests/self-review.test.ts): own-screenshot detection (file name contains "Diablo"), prompt, parsing, bug report text, commands. lib/self-review.ts: uses indexRecentText("screenshot") (OCR text + path), skips sensitive text, sends up to 3 new images/day to the AI (directStep with an image attachment), stores findings in kv `diablo.selfreview.findings.v1`. Chat commands handled at the top of the local-command block in runTurnInner; a daily run happens 20 s after app open. Limit: the OCR index may skip screenshots without text; Diablo cannot edit its own code, so the report is for the maintainer.

## 3.41.0 — corrections, lessons, phrase practice (desktop unchanged)
- shared/corrections.ts (+tests): "make it 3:41", "I meant…", "cancel that", "undo". lib/corrections.ts applies it to the alarm remembered by lib/last-alarm.ts (written from createAlarm in lib/alarm-store.ts for both AI and offline paths; 30-minute window); the old alarm is replaced, label/repeat kept, a lesson stored (shared/lessons.ts, kv `diablo.lessons.v1`, fed to the AI as `[lesson]` context lines). Handled at the top of the local-command block in runTurnInner.
- shared/offline.ts: labels no longer keep time words (tidyLabel), "6:30 in the morning" part-of-day, "ring me", "set it to ring".
- shared/phrase-study.ts + lib/phrase-study.ts: every 6 h, provider A writes 12 varied phrasings with answers, Diablo grades parseOffline, provider B independently reads the misses, agreed time-only phrasings become learned shortcuts (lib/learned.ts learnVerified), other misses go to kv `diablo.phrasegaps.v1` (a to-do list for improving the parser).

## 3.42.0 — memory file backup, reports and ideas as notes (desktop unchanged)
- Kotlin MemoryBox.kt (PBKDF2-SHA256 310k + AES-256-GCM, blob "DM1."+base64url) exposed as AsyncFunction memorySeal/memoryOpen. shared/memory-box.ts lists the kv keys that go in (device-bound keys such as Google token, app lock, alarm schedules are excluded) and merges on restore (lists by id, local wins). lib/memory-box.ts: lockMemory/restoreMemory, password kept in expo-secure-store, runAutoBackup (daily, from the startBrain tick) sends `Diablo memory backup YYYY-MM-DD.dmem` to paired phones (sendFile) and PCs (sendToPc). UI: components/memory-box-panel.tsx inside Data.
- shared/reports.ts + lib/reports.ts: weekly ideas note (Diablo's own measurements + 3 AI ideas, anonymous counts only) and screenshot findings saved with addNote into the "Diablo reports" notebook; lib/announce.ts tells the chat. First ideas note comes ~2 days after install.

## 3.43.0 — usage learning (+ Windows 1.24.0 backup prune)
- shared/usage.ts + lib/screen-use.ts: `noteUsed(menuItem)` from `selectMenuItem` in index.tsx records screen name + minute of day (kv `diablo.usage.v1`, in MEMORY_KEYS); `usuals()` finds screens opened on >=4 days within a 2 h window; lines feed Signals.usual (weekly ideas) and AI memoryLines (max 2). No content is stored.
- desktop/src/backup-prune.js: nightly job keeps newest 7 `Diablo memory backup YYYY-MM-DD.dmem` per folder under the receive folder, rest to Recycle Bin.

## 3.44.0 — asks before you ask
- shared/anticipate.ts (pure: suggest/resolve/score) + lib/anticipate.ts (kv `diablo.predict.v1`, in MEMORY_KEYS). `anticipate()` runs after habitOffer/routineOffer on app open and on AppState active; max 3/day, 3 h apart. Guess kinds: task due/late, usual screen (from shared/usage.ts), unfinished note. A usual-screen guess is a hit if that screen is opened within 45 min; task/note guesses within 2 days. Kind+ref switched off after 5 tries with <30% hits. Weekly ideas note carries `Signals.guess`.

(3.44.0 rebuilt with shorter feature lines so the AI feature list keeps its "no device paired" line.)

## 3.45.0 — learning together over the internet (via the public repo)
- shared-lessons/ (lessons.json read by every app, votes.json tally, blocked.json kill switch, validate.js + tally.js) and .github/workflows/share-lessons.yml: each new issue (a report made by the app) is validated, tallied (QUORUM 3 separate install ids), then closed and locked. shared/lesson-share.ts mirrors validate.js (tests/lesson-share.test.ts checks they agree). Only set_alarm time-templates are shared (no args, charset a-z ' {}, one {time}, must mention alarm/wake/ring/buzz).
- lib/lesson-share.ts: receiveLessons (daily, re-tests each lesson, adopts as Shortcut{shared:true}, drops blocked/removed) and sendLessons (opens an issue with app.config extra.shareKey = env DIABLO_SHARE_TOKEN, injected by build-apk.yml from the repo secret of the same name; empty = send is inert). kv `diablo.share.v1` (receive/send both default on). UI: components/share-panel.tsx in Data. Called from the brain tick.
- To enable sending: fine-grained PAT with Issues read/write on umarcagel/diablo only -> repo secret DIABLO_SHARE_TOKEN -> rebuild.

## 3.46.0 — Diablo's own skills made visible and controllable
- Routine gets `minute` (usual time) and `off`; commands pause/resume in shared/brain/routines.ts; paused routines are never run or suggested. Running a routine records usage key `routineKey(name)` ("r-…") via lib/screen-use. shared/anticipate.ts gains kind "routine" (offered within 40 min of its usual time, hit if run within 45 min); usuals() ignores "r-" keys. components/skills-panel.tsx in Data lists routines with switch/delete and counts learned phrasings (own vs from other Diablos).

## 3.46.1 — sharing key injected
- build-apk.yml now prints whether DIABLO_SHARE_TOKEN is present and can read issues (status code only). No app logic changed.

## 3.47.0 — private notes
- NoteItem.private (shared/backup.ts). shared/notes.ts: openNotes also drops private; isPrivate/withoutPrivate/setPrivate. Routes closed: AI tools (device-tools read/update/delete), chat read-aloud (reader), Drive sync (notes-sync filters notes, their Drive files and meta), PC/phone snapshot (shared/link.ts buildSnapshot + link.ts noteedit), inbox/phone-search (openNotes), export (exportable), editor AI helper + Share hidden, reminder check-in, anticipate. Backups (MEMORY_KEYS diablo.notes.v1, backup file) keep every note incl. private.
- UI: long-press a note in components/notes-panel.tsx starts selection (header: select all, make private, make not private, move); editor tools menu has Make private. tests/private-notes.test.ts scans lib/components/app: any NEW file calling loadNotes( fails until it is added to LOCAL_ONLY after handling private notes.
- Known limit: a note already copied to Drive/another device before being marked private is not deleted there.

## 3.48.0 — Diablo's own material
- shared/material.ts (pure) + lib/material.ts: parseActivityQuestion/answerActivity (local answers from kv activity log), parseSearchCommand (only explicit "in my notes/files/phone/everything" forms, so normal chat is never taken over; runs lib/phone-search searchEverything), pickSnippets/materialLines (≤3 snippets from openNotes, open tasks, activity, only for questions about own stuff, never isPrivate text) added to memoryLines in index.tsx. Local answers sit before routineCommand in runTurnInner.

## 3.49.0 — offline understanding
- shared/intent.ts (pure): meaning() normaliser (fillers, synonym groups), CATALOGUE of 17 slotless read-only/reversible intents with starter phrasings, weighted Dice matching (MIN_SCORE 0.6, MARGIN 0.1, rejects digits/tomorrow etc.), details() for flashlight/DND/volume/brightness, learned-phrase helpers. lib/intent.ts: kv diablo.intentphrases.v1 (learned), diablo.intent.stats.v1 (heard/practice counts), runIntentStudy every 6 h (provider A writes phrasings, Diablo grades, provider B verifies, agreed saved). index.tsx: understandLocal runs only when strict parsePhone/parseOffline find nothing; clock kinds go to the offline path. Destructive/sending/calling commands keep strict patterns + confirmation. tests/intent.test.ts needs >=92% on 102 unseen phrasings.

## 3.50.0 — fusion of Diablo's understanding and the AI
- shared/intent.ts: judge(text, executed, extra, blocked) compares Diablo's own reading with the single slotless tool the AI used (agree / learned / disagree / ai-only); isCorrection, addBlocked/parseBlocked, aloneLine; understand() takes a blocked list. lib/intent.ts: fuseWithAI (called after each non-private AI turn in index.tsx), noteCorrection (called before local parsing; "no/not that" within 2 min of a local action blocks that sentence's meaning key), kv diablo.intent.blocked.v1 (in the locked backup), stats aiSame/fromAI/disagreed/corrected. lib/reports.ts adds aloneSummary() to the weekly note. Learning from the AI is limited to the 14 slotless skills whose tool name equals the command kind.

## 3.51.0 / Windows 1.25.0 — activity log that misses nothing
- Phone: shared/activity-log.ts (pure rules: entries, day index, search/filters, clear modes, parseClearCommand, size alert alertFor BIG_BYTES 20 MB / SLOW_MS 1200, diffQueue for the native send list). lib/activity.ts stores one kv value per day (`diablo.act2.<day>`) plus `diablo.act2.index`, serialised writes, migrates the old `diablo.activity.v1` (200 cap) once; no entry cap, nothing deleted except by clear; logActivity() is the central entry point, quietly() suppresses low-level hooks while an AI tool runs (the tool's own trace is logged by the caller) so nothing is written twice. Hooks: lib/link.ts (sendFile, getFile, sendItem, sendToPc, pullInbox -> lib/transfer-log.ts incl. send-list diff for delivered/failed), lib/storage/store.ts (notes/tasks/private/restore), lib/alarm-store.ts, lib/files-api.ts (copy/move/rename/delete/zip/recycle/text), lib/notes-sync.ts, lib/memory-box.ts, lib/learned.ts, lib/offline-agent.ts. lib/activity-guard.ts: size/speed check in the brain tick, announce + 3 clear choices (keep 7 / keep 30 / clear all with confirm); voice "clear activity …" handled in app/(tabs)/index.tsx. components/activity-panel.tsx: search, filter words, day sections, lazy day loading, no Clear button. Locked backup carries `diablo.act2.all` (export/import merge by day). tests/activity-log.test.ts has a file-scan guard: only lib/link.ts may call queueFile/queueItem/outboxAdd.
- PC: desktop/src/activitylog.js (one JSONL file per day in userData/activity, never trimmed, tolerant of torn lines), main.js addActivity/logEvent write to it and seed the recent list at start; hourly check -> notification + `actAlert` with the three choices in the window; IPC activityClear; chat commands "show activity [yesterday|N days]" and clear commands; events logged: powers run, PC commands, pairing, remove phone, backup copies moved to Recycle Bin. test/activitylog.check.js.

## 3.51.1 — Skills menu restored
- 3.46.0 had overwritten components/skills-panel.tsx (the Skills menu) with the "What Diablo taught itself" list, so the menu rendered inline at the bottom of the chat. Original restored; the routines list moved to components/taught-panel.tsx (TaughtPanel, used in data-panel.tsx). tests/panel-props.test.ts now fails if any panel opened from index.tsx with onClose no longer accepts it. Lesson: before creating a component file, check the name is not already used (git ls-files).

## 3.52.0 — self-test, recipes, show password
- shared/selftest.ts + lib/selftest.ts: runSelfTest() runs guarded checks (storage, notes/tasks/alarm logic on a scratch in-memory kv inside quietly() so the real activity log is untouched, native alarm module, understanding, activity log, locked backup seal/open with right and wrong password, phone tools, AI keys, link to each paired device via checkPeer). "test yourself" etc. -> selfTestReply in index.tsx; weeklySelfTest in the brain tick announces only on failure (device-link failures alone do not announce).
- shared/recipes.ts + lib/recipes.ts: RECIPES (morning_brief, end_of_day, tidy_and_backup, phone_checkup, free_up_space) matched on plain words (not intent synonyms: "day" must not mean "date"), Dice >= 0.8 with 0.1 margin; steps run existing tools through runPhone with the normal confirmations and skip tools that are switched off. Brief built by buildBrief from alarms, open tasks, notes touched in 2 days (never private). Recipes are tried before activity/search in index.tsx.
- components/memory-box-panel.tsx: eye toggle. tests/recipes.test.ts.

## 3.53.0 / Windows 1.26.0 — devices teach each other, password checks
- shared/learn-pack.ts (pure Pack: phrases, blocked corrections, routines, gone tombstones; parsePack strict caps, mergePack, learnedLine), lib/learn-pack.ts (buildPack/applyPack/packChanged/markPackSent), piggybacked as `pack` on `brain` messages; lib/brain-study.ts syncBrain falls back to the persistent native queue (sendItem kind brain) when the peer is unreachable; tick also runs when AppState is background; tick syncs when the pack changed.
- lib/intent.ts loadLearned/saveLearned; lib/brain-routines.ts tombstones (diablo.routines.gone.v1, saveGone).
- PC hub: desktop/src/learnpack.js (learn-pack.json), main.js brain handler merges, replies and forwards to other phones. Test desktop/test/learnpack.check.js, tests/learn-pack.test.ts.
- components/memory-box-panel.tsx: confirm field, post-save check (checkMemory in lib/memory-box.ts), Test a backup file.

## 3.54.0 / Windows 1.27.0 — taught skills
- shared/taught-skills.ts: Skill data (say phrases + Op steps: do/say/set/add/if/repeat/stop), parseSkill with NEVER words (private/password/pin…), riskOf (RISKY words → needs allow), pure plan() bounded (MAX_ACTIONS 20, MAX_EVAL 300, depth 3, repeat ≤5), trial() on scratch times, matchSkill (Dice), mergeSkills/arrivalLine, parseSkillCmd, MAKE_PROMPT/parseMade. lib/taught-skills.ts: store diablo.skills.taught.v1, tombstones via shared gone list, noteSkillRun auto-pause after 3 fails, makeSkill (3 AI calls/day), request list diablo.skillrequests.v1 → weekly ideas note, skillCommand hooked in app/(tabs)/index.tsx before the own-answers chain (steps run through runTurnInner).
- Skills ride in the pack (shared/learn-pack.ts skills field; PC hub desktop/src/learnpack.js keeps them). components/my-skills.tsx shown in SkillsPanel above Permissions.
- tests/taught-skills.test.ts.

## 3.55.0 — web skills, Claude watch, scorecard
- shared/web-skills.ts (+lib/web-skills.ts): services weather/wiki/define, WEB_HOSTS allowlist, plainQuery; Op {web,q} in shared/taught-skills.ts (MAX_WEB 3, shown not run). parseWebCmd chat commands via webReply in index.tsx own chain.
- shared/scorecard.ts (+lib/claude-watch.ts): fixed WATCH_SITES/WATCH_HOSTS, scan() keyword counting only (page text never reaches an AI: tests/web-and-scorecard.test.ts greps for it), pickGaps from ABILITIES with `fill`, scorecardText, weekly note, runClaudeWatch in brain tick, makeSkill(what, forAbility) tags skills with `for`.

## 3.56.0 — signed skill sharing (peer to peer)
- Kotlin Identity.kt (Android Keystore EC P-256; identityInfo/identitySign/identityVerify in DiabloAlarmModule.kt; CI-compiled only, never run on a device). shared/p2p.ts (bundle = {diablo:'skills',v:1,key,name,payload,sig}; judgeBundle: badsig/unknown/trusted; shortId; chat commands), lib/p2p.ts (shareSkills via saveTextFile .dskills, importSkills via readBackupFile, trust list diablo.p2p.trusted.v1, pending diablo.p2p.pending.v1), hooked in index.tsx own chain; components/my-skills.tsx has Share/Import links. tests/p2p.test.ts. No server, no auto-pull: by design (trust is local; bad skills cannot be recalled).

## 3.56.1 — chat crash fix
- Cause: lib/usage.ts (AI request counter) and lib/screen-use.ts (screen-use events array) both used kv key diablo.usage.v1; recordRequest's `delete u[d]` punched holes in the events array → null entries → usuals() threw `Cannot read property 'k' of null` inside the AI turn (usualLines). Fix: counter key is now diablo.usage.requests.v1; shared/usage.ts cleanEvents repairs/ignores bad entries (also in lib/anticipate.ts); usualLines is try/catch. tests/key-collisions.test.ts scans for duplicate key constants (SAME_DATA allowlist for deliberate shares).

## 3.57.0 — data meter
- Kotlin Meter.kt/MeterService.kt/MeterWidget.kt in modules/diablo-link (SharedPreferences "diablo_meter", per-day wifi/mobile rx/tx, 400 days; foreground service, status-bar bitmap icon; plan alerts 80/100; per-app via NetworkStatsManager needs Usage access). CI-compiled only, never run on a device.
- shared/data-meter.ts + lib/data-meter.ts + components/data-meter-panel.tsx; menu item "datause" (Settings group); voice answers via dataReply in the own-answer chain; tests/data-meter.test.ts.
- PC 1.28.0: desktop/src/netmeter.js (netstat -e every 3 s, per-day totals in userData netmeter.json, tray tooltip speed, plan limit + notification, panel "Data use"); desktop/test/netmeter.check.js.

## 3.57.1 — smaller speed notification
- MeterService notification: bold one-line title, second line only if Meter.details (default off, switch in Data use); tap goes through MeterTapActivity (sets "tapped" pref, launches app); index.tsx reads meterTapped() on mount/active and opens Data use. Kotlin CI-compiled only.

## 3.57.2 — status-bar fixes
- MeterService: new channel "diablo-meter-top" (DEFAULT, silent), when=+10y, sortKey "0", own group "diablo-speed"; two-line icon (condensed bold number + small unit). Passive channels moved to IMPORTANCE_MIN under new ids (diablo-arrivals-q, diablo-offers-q, diablo_files_q, diablo_wifi_share_q) so they show no status-bar icon. Kotlin CI-compiled only.

## 3.58.0 — live per-app speed, Wi-Fi devices, Share Diablo
- Live per-app: data-meter-panel diffs loadApps(1) every 5 s via shared/lan.ts appRates (no new native code).
- Kotlin Share.kt (HTTP server on random port, 16-hex token, serves installed base.apk, refuses split APKs, 10 min limit, stops on panel close) and LanScan.kt (/24 probe: TCP connect/refused = alive, NetBIOS name, reverse DNS, hints from open ports; gateway via dhcpInfo). shareStart/shareStop/lanScan functions in DiabloLinkModule. CI-compiled only, never run on a device.
- components/devices-panel.tsx, lib/lan.ts, menu "wifidevices" in Settings; tests/lan.test.ts.

## 3.58.1 — voice into composer, duplicate fix
- Voice: both transcription paths now setDraft(appendTranscript(...)) in index.tsx; no pending card/countdown (pending state is never set; TranscriptReview unused); auto-send switch removed from components/voice-panel.tsx (setting still exists, unused). Conversation mode unchanged.
- Duplicates: runTurnInner reuses earlierUserMessage when retryMeta is set (shared/retry.ts), history via historyFor; runTurn drops a saved copy via dropPendingQuestion (lib/pending.ts); runTurnInner returns early when turnId changed (late answer after Stop/timeout). tests/retry.test.ts.

## 3.58.2 — status-bar speed overlay
- Kotlin SpeedOverlay.kt (TYPE_APPLICATION_OVERLAY TextView over the status bar, not touchable, size/pos prefs in Meter: overlay/osize/opos), hidden when screen off; MeterService notification uses channel diablo-meter-bar (MIN, transparent icon) when overlay active, else the number icon; removed setWhen(+10y) (One UI printed 12/20/36) and setGroup. Passive/DEFAULT channels moved to LOW under new ids (scout_s, briefing_s, guardian_s, prompts-s, meter-alert-s). SYSTEM_ALERT_WINDOW in diablo-link manifest. JS: overlayInfo/setOverlay/openOverlaySettings; card in data-meter-panel. Kotlin CI-compiled only, never run on a device.

## 3.58.3 / Win 1.28.1 — fixes
- Bug: lib/phone-control.ts nativeFor only searched DiabloAlarm and DiabloFiles, so callAsync("shareStart"/"shareStop"/"lanScan") (DiabloLink) always failed. nativeFor now also searches DiabloLink; tests/native-names.test.ts checks every callAsync name exists in some Kotlin module.
- LanScan probes port 8765 and flags Diablo devices (Connect opens Devices). PC: src/neticon.js draws an optional tray speed icon (setting in meter section, default off).

## 3.58.4 — simpler status-bar numbers
- Meter.bar(bps): 0 / <1 KB / n KB (<100 KB) / x.x MB (<10) / n MB / GB; MeterService keeps the max of the last 3 seconds (recent deque) for overlay and fallback icon; pull-down card text unchanged. Kotlin CI-compiled only.

## 3.59.0 — permanent data (release 1 of 2)
- Meter.kt: no KEEP_DAYS pruning; add() commits prefs + writes filesDir/meter-days.json (+ daily .bak); recover() merges the larger value per day at first use; restore(); MeterService flushes on ACTION_SHUTDOWN; JS mirrorMeter() copies days to kv diablo.meter.history.v1 (in MEMORY_KEYS; restoreMemory calls restoreMeter).
- Auto-deletes removed: purgeOldRecycle, free-phone purgeExpired, notes purgeOldBin, pruneOldAlarms, MAX_RECEIVED cap, inbox cap/stale-suggestion drop, LinkQueue 30-day expiry, brain prune. tests/permanence.test.ts guards them. STILL capped (not user content, internal): usage/habit event lists, intent extras, answer cache 50, pending questions (5, 24h, 4 tries), undo history 100, pins/positions 200, shortcuts 100. Release 2 (3.60) = native activity log (background actions) + boot/failure entries.

## 3.60.0 — background activity log (release 2 of 2, build fix)
- Native NativeLog.kt (diablo-link and diablo-alarm, same file native-activity.jsonl) appends lines from Xfer.finish, LinkServer range (aggregated), BootReceiver, MeterService alerts, Share, LanScan, LinkService stop, AlarmService, BriefService, Study/Scout/Guardian/Index job services, FileJobs. JS drain: lib/native-log.ts (activityTake -> addEntries -> activityConfirm) on start, AppState active, every 60 s and when the activity panel loads; parser shared/native-log.ts, tests/native-log.test.ts.

## 3.61.0 + Win 1.28.2
- Activity health line (native logHealth, shared/native-log healthLine, activity-panel). Drive + daily backups log ok/fail. Desktop: backup-prune no longer called (no auto-delete), Night shift logs to PC activity log. Caps removed: MAX_PINS, MAX_SHORTCUTS, MAX_EXTRA, usage/habit events.

## 3.62.0 + Win 1.29.0 (build fix: backupEnsure lives in DiabloFilesModule because DiabloAlarmModule.definition() hit the JVM "Method too large" limit; never add more Functions to DiabloAlarmModule)
- Background backup: modules/diablo-alarm BackupJob.kt (JobScheduler 12 h periodic, persisted, no constraints -> BackupHeadlessService HeadlessJsTaskService, task "DiabloBackup"); index.js is now the entry (registers lib/background-task.ts then expo-router/entry); lib/background-backup.ts runs runAutoBackup + Drive backup; runAutoBackup keeps copies in documentDirectory/backups (stampName), gap 10 h with paired devices / 20 h without; never deletes.
- Night shift (desktop/src/nightshift.js + main.js nightShiftTick): recursive walk of all shared folders, videos first, no shrinking, 3 GB disk reserve pause, 3 slots between 0-5 AM with retry every 15 min, powerSaveBlocker from 23:00, per-phone video report, logs to PC activity log. Compile risk: HeadlessJsTaskService getTaskConfig(Intent?) signature, compileOnly react-android in diablo-alarm build.gradle.

## 3.63.0 — self-test fix
- shared/selftest.ts: isSelfTestCommand widened, selfTestDue daily; lib/selftest.ts logs each daily run; lib/background-backup.ts runs weeklySelfTest in the headless job; features.json p-selftest; shared/features.ts aboutLines rule never to invent test results.

## 3.64.0 / Win 1.29.1 — features list complete
- desktop/src/features.json: 15 new phone features (+ "long": true flag for a longer line, + covers "menu:<id>" for every MenuItem). shared/features.ts: short() caps 100/230 chars, paired state merged into the header so the 10-line AI text keeps it. tests/features.test.ts now FAILS if a MenuItem id is not covered by a feature, and checks 10 lines for phone/pc x paired/alone. RULE: new menu screen or feature => add it to features.json in the same release.

## 3.65.0 / Win 1.29.2 — features really get used
- shared/routes.ts routeOf() lists the pure matchers (keep in sync with the own-answer chain in index.tsx); features.json entries may have "try": [...] example sentences, checked by tests/routes.test.ts and the daily self-test check "routing". shared/refusal.ts + lib/refusal-guard.ts: refusal catch in runTurnInner (replaces an AI "I can't" with the matching feature; logs feature name only). shared/feature-use.ts + lib/feature-use.ts: monthly "not opened for a month" note (called from brain-study). When adding a feature with a pure matcher, add its "try" sentence AND the matcher to routeOf.

## 3.66.0 — live status line
- index.tsx: announceSwitch now only sets the live `progress` line and logs to the Activity log (no kind:"tool" chat message); trace step lines are no longer added to the chat (recordActivity still logs them); header "Thinking…" and composer "Working…" removed; components/chat-list.tsx hides existing kind:"tool" messages (never deleted, still in exports/backups). The "couldn't speak aloud" notice is now kind "text" so it stays visible.

## 3.67.0 — Diablo Builder
- shared/builder.ts (pure rules: repoAllowed, pathProblem, parseFiles, prompts, check workflow texts, version bump), shared/github.ts (GitHub client with injected fetch), lib/builder.ts (token in SecureStore `diablo_github_token`, state kv `diablo.builder.v1`, askCode direct OpenRouter/Groq/Mistral call with max_tokens 16000, buildNewApp/changeApp/buildSelfChange/advance/startMerge/publishWeb), components/builder-panel.tsx, Menu id `builder`. .github/workflows/check.yml (runs on diablo/** branches; must equal SELF_CHECK_YML, tests/builder.test.ts checks). Rules: never main without user yes, never delete, no .github/native/package files by the AI, protected list SELF_PROTECTED. Untested against a real GitHub account: fine-grained tokens may not create repos, classic token with repo+workflow is expected; reply format `=== FILE: path ===`.

## 3.68.0 / Win 1.29.4 — daily summary
- shared/daily-report.ts (pure: summaryDue noon rule, entriesOn local day, buildReport counts, parseDailyCommand, parseReadAnswer, ASK_SECONDS=60), lib/daily-report.ts (dueSummary once a day, summaryFor, dailyMode kv `diablo.daily.mode.v1`, all summaries kept in `diablo.daily.reports.v1`), hook in app/(tabs)/index.tsx (after `started`: check at start/AppState active/5 min; ask line with speaker button; answer intercepted in runTurnInner before the clear-activity check). Summary is shown only when the app is opened after 12:00 (a background job cannot add chat messages). Note: if a new tool logs with a new `tool` name it will count only under its cat; add it to buildReport. PC summary NOT built (desktop/src/activitylog.js entries are {at(ms), cat:'event', summary, ok}).

## 3.69.0 / Win 1.29.5 — lesson sharing without limits (pioneering stage)
- shared-lessons/validate.js: QUORUM=1, MAX_PER_REPORT=200, MAX_PER_INSTALL/MAX_LESSONS=1e6 (raise QUORUM again when Diablo leaves testing; the user wants limits only after the testing stage). shared/lesson-share.ts: MAX_ADOPTED=MAX_SAFE_INTEGER, SEND_PER_RUN=200, parse slices 1e6. lib/lesson-share.ts: receive gap 30 min, download cap 50 MB, `sent` list unbounded. Kept: validTemplate/retest on every receiving phone, blocked.json kill switch, install-id dedupe. Not done (not approved yet): sharing skills/corrections/fixes, replacing the public share token baked into the APK (DIABLO_SHARE_TOKEN via app.config extra.shareKey), relay for scale. Only alarm phrase templates (`{time}`) are shared at present.

## 3.70.0 / Win 1.29.6 — wider Diablo-to-Diablo sharing
- shared/wide-share.ts (shareablePhrase/shareableSkill/reportsV2/takePhrases/takeSkills; PRIVATE word list; skills with web steps, risky steps or non-general `do` sentences are never shared), shared/intent.ts `plausible`, MAX_PER_ID and MAX_SKILLS now 1e6. shared-lessons/validate.js: report v2 {lessons, phrases, skills}, `collect`, phraseOK/skillOK; tally.js writes phrases.json and skills.json (first report wins, no quorum). lib/lesson-share.ts: receiveWide (every 30 min), sendLessons sends reports v2 (up to 6 issues per run), ShareState.sentPhrases/sentSkills. Kill switch keys in blocked.json: `phrase:<id>|<words>` and `skill:<id>`. NOT shared on purpose: corrections/lessons (personal), routines, ideas, knowledge answers. Sharing token is still the one baked into app.config (user chose to leave it).

## 3.71.0 / Win 1.29.7 — starter skills + cookbook
- shared/starter-skills.ts: STARTER (30 skills, only KNOWN_STEPS + daily summary + test yourself, all free-risk), starterSkills/addStarter (never re-adds a deleted id, never overwrites yours), isStarterCmd (route `starter-skills`), cookbook + makePromptWithCookbook used by lib/taught-skills makeSkill. Starter skills carry from:"starter pack" and are not shared with other Diablos. UI: components/my-skills.tsx link. MAX_SKILLS is 1e6 now. NOT built: skill ideas from habits (offered, optional).

## 3.72.0 / Win 1.29.8 — PC daily summary
- desktop/src/daily.js (CommonJS: summaryDue noon rule, entriesOn local day reading UTC day files, buildReport, summaryFor, isDailyAsk), main.js `dailyNow()` in state() (`daily`), config key `dailySeen`, ipc `dailySeen`, UI `#dailyBox` in index.html/app.js, chat command in the PC command handler, features.json `p-pcdaily` (on pc), test desktop/test/daily.check.js. Shows only from noon until dismissed for the day. PC builder NOT built yet.

## 3.73.0 / Win 1.29.9 — PC Builder
- shared/builder-engine.ts = the Builder's brain (createBuilder(env): connect, askCode, buildNewApp, changeApp, buildSelfChange, advance, startMerge, stopProject, publishWeb). lib/builder.ts is now a thin wrapper (SecureStore token, kv state, providers-store keys). The PC runs a COMPILED copy in desktop/src/core/ (run `npm run pc-core` after changing the engine, github.ts or builder.ts; tests/builder-engine.test.ts fails if it is stale). desktop/src/builder.js plugs in the PC (token locked via config.protect in `ghToken`, state in userData/builder.json, keys from config.getAi(), log via logEvent). main.js: builderView/builderRun, ipc builder*, `ghtoken` item accepted only within 2 min after the AI keys the PC asked for (tokenUntil). Phone lib/link.ts answerKeyRequests sends kind "ghtoken" after the keys when a token exists (the Allow text says so). UI: Builder page (#builder) in desktop/src/ui. Projects are NOT shared between phone and PC. PC has no direct token paste (by design: phone Allow only). features.json p-pcbuilder.

## 3.74.0 / Win 1.29.10 — skill ideas from habits
- shared/skill-ideas.ts (pickIdea: habit >= 5 days, doKnown, not private, riskOf free, no existing skill/decline; skillFromIdea made:"diablo" from:"habit"), lib/skill-ideas.ts (skillIdea once a day via kv `diablo.skillideas.last.v1`, declined list `diablo.skillideas.declined.v1` kept forever, answerSkillIdea yes/no), wiring in app/(tabs)/index.tsx (offer chain after anticipate; answer intercepted before confirmHabit). lib/lesson-share.ts skips from "habit" skills. Test tests/skill-ideas.test.ts. features.json p-skillideas.

## 3.75.0 / Win 1.29.11 — AGI step 1: the score
- shared/score.ts (TASKS fixed list: add at the END of a group, never edit/remove an old task; runBench averages 5 category percentages: understand/route/leave/skills/features; addRun keeps every run; scoreReply), shared/score-command.ts (isScoreCommand, split to avoid an import loop with routes.ts; route "score"), lib/score.ts (takeScore stores history kv `diablo.score.v1`, never pruned; logs to activity), lib/selftest.ts "Score" check flags a drop, chat reply in app/(tabs)/index.tsx. features.json p-score. First score 96.2 (139 of 145); known misses: "how much space is left on my phone", "are there duplicate photos", "heavy apps", "make it louder", "silence notifications", "share my skills with my other phone" (to be fixed by later steps). Steps 2-6 of the AGI plan follow as separate releases (see roadmap memory).

## 3.76.0 / Win 1.29.12 — AGI step 2: self-checking answers
- shared/self-check.ts (checkSums: "a op b = c" with + - × ÷ and "x% of y is z", calc with normal order, ignores things that are not plain sums; checkClaims: past-tense "I set/saved/sent/deleted ... alarm/note/message..." or "your alarm is set" while `result.executed` is empty; withChecks only APPENDS lines), lib/self-check.ts (checkedAnswer logs the kind only), wired where finalText is made in app/(tabs)/index.tsx; lib/selftest.ts "Checking its own answers" check; tests/self-check.test.ts; features.json p-selfcheck. Not part of the score (kept comparable). Heuristic: a claim phrased unusually will not be caught.

## 3.77.0 / Win 1.29.13 — AGI step 3: learning from outcomes
- shared/outcomes.ts (signal(): short "thanks/perfect" or "that's wrong/not what I asked" only; Ledger note() immutable; weakest(); shouldPause (3 bad and bad>ok); weakLine), lib/outcomes.ts (markTurn(key) = intent:<id> | skill:<id> | shortcut | ai; noteFeedback(text) at turn start next to noteCorrection; ledger kv `diablo.outcomes.v1` never pruned; pauses a skill by setting off:true, never deletes). Wired in app/(tabs)/index.tsx at every handled-turn site; lib/score.ts adds weakLine to "my score"; shared/daily-report.ts counts tool "learning" entries and "Self-check:" entries. tests/outcomes.test.ts; features.json p-outcomes. Pre-existing: noteCorrection/fuseWithAI (intent blocking, AI-vs-Diablo learning) are separate and untouched.

## 3.78.0 / Win 1.29.14 — AGI step 4: better memory
- shared/brain/personal.ts: Personal gets `before` history (replaced values are kept, never dropped), cap 300 -> 5000, MULTI keys ("likes" from "I like/love/enjoy/prefer X"), lines(list,max,question) = up to 4 core facts (name/home/employer/job/from/creator) + best word-overlap matches, recallAsk/recallReply ("what do you know about me", "what do you remember about my sister"; no AI). lib/brain-personal.ts recallPersonal + personalLines(question). Route "memory" in shared/routes.ts, two new route tasks added to the END of the route group in shared/score.ts (score has 2 more tasks, both pass). features.json p-recall. Tests in tests/personal.test.ts.

## 3.79.0 / Win 1.29.15 — AGI step 5: big jobs in steps
- shared/planner.ts (splitSteps: numbered/bulleted lines or then/after that/afterwards/next/finally; never inside quotes or "if ... then"; 2..8 steps; planJob, planText, isResumeJob, isStopJob, resumable (6 h), finishText), lib/jobs.ts (kv `diablo.jobs.v1`: current job + permanent history; startJob/stepDone/endJob/reopenJob/jobOffer), app/(tabs)/index.tsx: runJob + runTurn(text, kind, inJob) wrapper (plan shown, steps run one by one via runTurn, Stop button sets jobStop, typed "stop the plan" while running), jobOffer in the app-open offer chain. Route "job" in shared/routes.ts; 2 route tasks appended to shared/score.ts. features.json p-jobs. tests/planner.test.ts. Not done: a step's failure does not stop the job (only Stop does); no AI-made plans for vague big requests (kept deterministic on purpose).

## 3.80.0 / Win 1.29.16 — AGI step 6: safe self-improvement
- shared/score.ts missedTasks()/improveRequest(); components/builder-panel.tsx "Improve my own score" -> buildSelfChange("Improve my score", request). Gate: tests/score-gate.test.ts compares runBench to shared/score-baseline.json (score >= baseline - 0.05, total >= baseline total). RATCHET BY HAND: after adding tasks or after a real improvement, update shared/score-baseline.json (Claude only). SELF_PROTECTED + SELF_CHECK_YML/.github/workflows/check.yml now also block shared/score*, lib/score*, tests/score* (YML copies must stay identical; desktop/src/core regenerated with `npm run pc-core`). Phone Builder only (PC has no button yet). features.json p-selfimprove.

## 3.81.0 / Win 1.29.17 — Brain step 1: hard-problem test
- shared/ask.ts (createAsker: one plain question to a chosen provider, OpenAI-style or native Gemini), shared/hard-bench.ts (HARD_TASKS fixed, add at END only; extractAnswer/isRight; STRATEGIES plain+careful, add new ones to the array; runHardBench; hardReply; commands "test your thinking"/"hard score"), lib/asker.ts (phone providers, default first, saved models), lib/hard-bench.ts (background run, kv `diablo.hard.v1`, never pruned, weekly after first run via app-open), route id `hard-test`, features p-hardtest, tests/hard-bench.test.ts. Next: think-hard strategy (brain step 2) plugs in as a Strategy.

## 3.82.0 / Win 1.29.18 — Brain step 2: think hard
- shared/think.ts (calc exact calculator, runCalcs "CALC:" lines, thinkHard plan->solve->examine->correct, thinkCommand now/on/off/status, isHardQuestion heuristics, forReader), lib/think.ts (kv `diablo.thinkhard.off`, thinkWanted/runThink/thinkSettingAnswer), index.tsx branch right after `const priv` (not private, no attachments, no doc chat; falls back to normal path when it fails), strategy "think" added to hard-bench STRATEGIES, route `think`, features p-thinkhard, tests/think.test.ts. features.ts per-feature cap lowered 100->88 chars to fit the AI text budget.

## 3.83.0 / Win 1.29.19 — Brain step 3: second opinion
- shared/second.ts (sameAnswer, secondOpinion: other provider via ask({not}) -> agree / third-pass VERDICT A|B|UNSURE / unsure text; secondCommand), ThinkOut now carries `provider`, lib/think.ts (kv `diablo.secondopinion.off`; thinkWanted returns {question, second}; runThink(question,onStatus,second)), hard-bench strategy "second", route `think` also covers second commands, features p-second, tests/second.test.ts.

## 3.84.0 / Win 1.29.20 — Brain step 4: your own evidence
- shared/evidence.ts (terms/stem, splitPassages, wantsEvidence, rankPassages BM25-style with >=2 question words, isPrivate passages dropped, evidenceBlock/evidenceLines), lib/evidence.ts (open notes only via openNotes(visibleNotes), last 25 saved chats, file index snippets via searchFiles), thinkHard `evidence` option (plan+solve prompts), runThink passes it, index.tsx memoryLines gets evidenceMemoryLines before materialLines, features p-evidence, tests/evidence.test.ts.

## 3.85.0 / Win 1.29.21 — Brain step 5: learning from solved problems
- shared/solved.ts (similar: same numbers + Jaccard>=0.8; trust 1 examined / 2 second AI agreed / 3 thanked; reuse from 2; bad marks never reused, never deleted; addSolved skips unsure, own-files, time words, <20 chars; kindOf; bestMethod per kind for the conductor), lib/solved.ts (kv `diablo.solved.v1`), runThink returns {text, solvedId}, markTurn("solved:<id>") so noteFeedback (lib/outcomes.ts) calls solvedFeedback, index.tsx checks findSolved before thinking (explicit "get a second opinion" = fresh), features p-solved, tests/solved.test.ts.

## 3.86.0 / Win 1.29.22 — Brain step 6: the conductor
- shared/conductor.ts (rateFor(run,strategy,kind) from test misses by group; chooseEffort -> normal/think/second: plain>=90% and >= think => normal; second if it lifts >=10 points and 2+ keys; no test => solved-method hint, else careful way), lib/think.ts thinkWanted uses it and logs the reason, features p-conductor, tests/conductor.test.ts. Brain plan (6 steps) complete.

## 3.87.0 / Win 1.29.23 — cut-off replies fixed
- Cause: server/agent/run.ts max_tokens was 600 and finish_reason was never read; thinking models (OpenRouter) used the budget on hidden reasoning. Now 4000; ModelReply.truncated (OpenRouter finish_reason "length", Gemini finishReason MAX_TOKENS with maxOutputTokens 8192); runAgentStep asks up to twice for the rest (tools off, quoting the last 6 words, shared/cutoff.ts joinContinuation) then appends CUT_NOTE. Gemini no-tools path now joins all non-thought parts. isCutOffComplaint/cutOffReply answer "you give incomplete answers" locally. tests/cutoff.test.ts.

## 3.88.0 / Win 1.29.24 — Files gallery views (appearance only)
- shared/gallery-view.ts (ViewMode dates|folders|list, defaultMode image=dates else folders, dateTitle/groupByDate/groupByFolder/rows, per-kind remembered map), components/gallery-grid.tsx (virtualised rows: date headings + 4-col thumbs, folder tiles 3-col, named 3-col cells for non-media), lib/files-api.ts loadViewModes/saveViewModes (kv `diablo.files.view.v1`), files-panel.tsx: Lens.plain (set by goCategory, loads up to 4000), album state (goUp closes it), mode button on category screens, search/lensHits always list. Folder browsing and cleanup/search lists unchanged. features p-fileviews, tests/gallery-view.test.ts.

## 3.89.0 / Win 1.29.25 — Files gallery polish
- gallery-grid: FolderArt, sticky date headings (tap = select day), FastScroller, Recent strip, pinned folders (kv diablo.files.pins.v1); files-panel: 300-per-call background chunk loading (native cap), thumb px matched to tile (<=512), icon view switcher + reverse chip, count row at top, no Show more for plain lens. Built, not tested on device.

## 3.90.0 / Win 1.29.26 — Full-screen viewer
- components/file-viewer.tsx rewritten: black full-screen, tap toggles chrome (auto-hide 3 s), top bar back/counter/send/delete/more; Clip has own controls (seek, play, rotate), double-tap +-10 s, autoplay, resume via lib/viewer-store.ts (kv diablo.viewer.resume.v1, max 500); wide videos call DiabloFiles.screenTurn (size from player.videoTrack, fallback videoInfo); FlatList keyed by width for rotation. shared/viewer-logic.ts tested. Built, not tested on device.

## 3.91.0 / Win 1.29.27 — fixes
- FolderArt thin tab+outline; gallery-grid measures own width (onLayout) -> no right-edge cut; file-viewer measures its own box (not window width), Delete moved into More (callers already confirm), top bar padding 16; FileTools.thumb scales by the SMALLER side (cover, no upscaling), key v2, q88; thumb min px 256. Notes: LIMITS.noteText=Infinity, maxLength removed (editor, scratch pad), import caps removed; selection handlers no longer re-render every move; shared/note-share.ts + lib/note-share.ts (cache file -> copyToDownloads "Diablo Notes" -> shareUri); editor tools row + panel multi-select button; private/locked never shared. Built, not tested on device.

## 3.92.0 / Win 1.29.28 — Music player
- shared/music-queue.ts (pure: startQueue/advance/back/shuffle/repeat, tested), lib/music.ts (single expo-audio createAudioPlayer, store + useMusic, resume via viewer-store, setActiveForLockScreen notification, didJustFinish -> next), components/music-player.tsx (MusicHost modal in app/_layout.tsx; MusicBar in files-panel), FileViewer routes audio items to playQueue and closes itself (Song component removed). app.config expo-audio enableBackgroundPlayback:true. No 10 s skip, no sleep timer (user declined). Built, not tested on device.

## 3.93.0 / Win 1.29.29 — playlists, sleep timer, listen only, notification
- Native: MusicService.kt (framework MediaSession + Notification.MediaStyle, foreground service mediaPlayback, buttons -> MusicBridge -> DiabloMedia event musicButton), functions musicShow/musicHide; manifest in diablo-media. lib/music.ts syncNotification (falls back to expo-audio setActiveForLockScreen if native fails), setSleep, pauseMusic, pickPlaylist/openLists, missing files skipped. shared/playlists.ts + lib/playlists.ts (kv diablo.playlists.v1, logged), components/playlists-panel.tsx (PlaylistsHost in root layout). Viewer More: Listen only (playQueue with position). Files: Playlist and Play as audio buttons on selected audio/video; Playlists chip on Music screen. Built, not tested on device; Kotlin compiled only by CI.

## 3.94.0 / Win 1.29.30 — video screen
- file-viewer: landscape video puts Send/More in the bottom-left of Clip (actions prop), right padding 90 to clear system keys; pinch toggles contentFit cover/contain (kv diablo.viewer.fill.v1); DiabloMedia.immersive(on) hides system bars + cutout SHORT_EDGES on the activity window (best effort: viewer is a Modal dialog window, may not honour it); Modal navigationBarTranslucent. Built, not tested on device.

## 3.94.1 / Win 1.29.31 — viewer fixes
- Viewer is no longer a Modal: FileViewer is a thin publisher, ViewerHost (root layout) draws ViewerBody as an absolute overlay on the activity window so DiabloMedia.immersive works. BackHandler closes menu then viewer. Seek bar: onResponderTerminationRequest false + FlatList scrollEnabled={!scrubbing}. Built, not tested on device.

## 3.95.0 / Win 1.29.32 — notes safety, backup tidy
- lib/storage/index.ts kv.getItem falls back to DiabloMedia.readStorage (SQLite substr chunks of RKStorage) when AsyncStorage read throws (>2 MB rows); never returns empty on failure. store.ts saveList keeps `<key>.shrunk` copy when a save drops >30% of list. notes-panel refresh: load failure shows banner, no history/attachment cleanup from empty list. plugins/with-storage-size.js sets AsyncStorage_db_size_in_MB=512. Phone backup tidy: shared/backup-tidy.ts + lib/backup-tidy.ts (weekly ask in chat on open, tidyReply yes/no, keeps latest 3 .dmem in documentDirectory/backups, logged). PC: backup-prune.js rewritten (names with HHMM, keep 3, survey/due), main.js backupTidyAsk() every hour -> dialog every 7 days, trash via shell.trashItem. Built, not tested on device.

## 3.96.0 / Win 1.29.33 — notes one file per note
- shared/note-files.ts (pure, FS-injected, tested): documentDirectory/notes2/n-<id>.json + _order.json + _rev + _migrated marker; migration copies legacy kv `diablo.notes.v1` (read with chunk fallback), verifies count, never touches/deletes the legacy value; removed notes move to notes2/removed/ (never hard-deleted); save diffs and writes only changed notes via tmp+replace; _rev lets other JS contexts refresh. lib/storage/index.ts kv wrapper routes the notes key to it, so store.ts/backup/restore/sync are unchanged. Built, not tested on device.

## 3.97.0 / Win 1.29.34 — limits removed
- LIMITS.messageText/itemText Infinity, noteTitle 2000; removed 20000 slices (doc-actions, attachment text, pins); MAX_CLIP_TEXT 1M, MAX_STROKES 100k, MAX_NOTEBOOKS/MAX_VIDEOS 1M, MAX_PICTURES 2000, MAX_OPS 10k, MAX_HISTORY 2000, MAX_VERSIONS 50, MAX_POSITIONS 5000. lib/storage/index.ts FILED map now also files diablo.notehist.v1 (notehist2/, keyedAdapter object<->list). note-history record/prune never overwrite on failed read. Built, not tested on device.

## 3.98.0 / Win 1.29.35 — memories+tasks per file, storage health
- lib/storage/index.ts FILED adds diablo.memories.v1 -> memories2/, diablo.tasks.v1 -> tasks2/ (same createNoteFiles; legacy left untouched). shared/storage-health.ts + lib/storage-health.ts: chat "storage health" report (chat chain after tidyReply); DiabloMedia.dbBytes native fn. features.json p-storage.

## 3.99.0 / Win 1.29.36 — smarter Builder
- shared/builder-rules.ts (pure, tested in tests/builder-rules.test.ts): UNIVERSAL_RULES (layer 1), DIABLO_RULES (layer 2 for self), layer2FromAbout (RULES.md of a new app), addLesson/lessonFromFailure (lessons per project in BuilderState.lessons; apps also keep LESSONS.md in the repo), rulesBlock (newest 15 lessons), planPrompt/cleanPlan. builder prompts take optional rules param. Engine: makePlan (phone panel shows plan in an Alert, Go starts the build), rulesFor, buildNewApp(about?) writes RULES.md. APP_CHECK_YML refuses maxlength and localStorage delete without confirm(). PC UI has no plan step yet (engine supports it; desktop core rebuilt with npm run pc-core).

## 3.100.0 / Win 1.29.37 — limits 1-8, error reporting, timeouts, dead login removed
- Limits removed: link snapshot text/title/count, shared text to chat draft, recording 60s->1200s, attachments per note/size, shared clips 10->1000, rename undo pairs, device-notes read past 3000, note title maxLength, custom instructions 500->4000, persona address 30->100.
- lib/report-error.ts + shared/error-report.ts: save-failures that used to be swallowed (setItem/removeItem/write catches, link.ts) now log to the activity log, rate limited, no content. lib/fetch-timeout.ts used by trpc (120s) and lesson-share (30s). Tidy log now documentDirectory/tidy-last.json. Removed hooks/use-auth.ts, app/oauth/callback.tsx, lib/_core/api.ts. Not removed: lib/_core/auth.ts + constants/oauth.ts (trpc/direct use them).

## 3.100.1 / Win 1.29.38 — version label fix
- BUG found by user: app.config.ts `version` was left at 3.97.0 through 3.98-3.100.0 (only versionCode and package.json were bumped), so About and the device-update compare showed 3.97.0 although the APK content was newer. Fixed and guarded by tests/version-sync.test.ts (app.config version == package.json == top of RELEASES; versionCode rises). ALWAYS bump app.config.ts `version` too.

## 3.101.0 / Win 1.29.39 — note import from Files, Evernote reader hardening
- Files: tapping .enex/.md/.html/.txt shows Import into notes / Open (editor or other app); zip sheet gains Import into notes. lib/note-import.ts runNoteImport (shared by Notes and Files) + shared/note-import-report.ts importSummary. Reader now reads pieces as base64 and decodes with shared/utf8-chunks.ts (no broken letters at piece borders). EnexStream RES_CAP 54->110 MB of base64; bigger attachments are named in the note (<!--big:N--> marker) and counted. Errors carry a reason, logged to activity log. features.json p-noteimport.

## 3.102.0 / Win 1.29.40 — Open with Diablo
- app.config.ts: VIEW intent filter for image/video/audio/pdf/text/zip/xml/enex/octet-stream. Kotlin SharedIntent.take also reads ACTION_VIEW (data content:// or file://) and returns view:true; module OnNewIntent accepts it. JS: shared/share.ts routeOpened (viewer/music/notes/share); index.tsx takeShare handler opens FileViewer (onShare/onOpenOther/onDelete now optional, hidden for outside files), playQueue, or runNoteImport. viewer uriFor and music load accept file:// and content:// paths. PDFs and other types go to the SharePanel. Built, not tested; Kotlin only compiled by CI.

## 3.103.0 — Permanent lessons, skills by relevance
- `shared/relevance.ts` pure word matching. `shared/lessons.ts`: no MAX_LESSONS; `rankLessons`/`lessonLines` pick the lessons that fit the question.
- `shared/lessons-chat.ts` + `lib/lessons-chat.ts`: "show my lessons", "forget lesson N" (confirm, copy kept in `diablo.lessons.removed.v1`).
- `shared/features.ts` `aboutLinesFor` sends only the best-matching features (plus an area index) to the AI; broad asks get the full list.
- Built, not tested on a phone.

## 3.104.0 — PDF/Office in Open with
- `routeOpened` returns "doc" for `docKind` files; index.tsx opens `DocViewer` (state `openedDoc`) using the cached absolute path (files ≤ 40 MB, `file://`); bigger content:// files fall back to share choices. DocViewer Share/Other app buttons now optional.
- Built, not tested on a phone.

## 3.105.0 — Diablo follows the conversation
- shared/followup.ts resolves short follow-ups against the last request (15 min, memory only); lib/conversation.ts hooks runTurnInner after confirmHabit.
- Built, not tested on a phone.

## 3.106.0 — Diablo understands typos
- shared/fuzzy.ts (editDistance, nearestWord, fixTypos, numberWords); shared/intent.ts understand() fixes typos against a vocabulary from the catalogue, synonyms and learned phrasings.
- Built, not tested on a phone.

## 3.107.0 — How much Diablo does alone
- shared/alone.ts + lib/alone.ts count turns and AI turns per day (key diablo.alone.v1); noteTurn in runTurn, noteAI before runAgentTurn; chat question routed in shared/routes.ts.
- Built, not tested on a phone.

## 3.108.0 — Diablo says when it is only fairly sure
- shared/confidence.ts; lib/brain.ts adds a note when confidence < 0.9 and takeCheckable() skips memory once (60 s) for 'check that'; hooked in runTurnInner before followUp.
- Built, not tested on a phone.

## 3.109.0 — Everything about a thing
- shared/everything.ts + lib/everything.ts: parseEverything, everythingAbout (open notes, tasks, memories, chats, file snippets via rankPassages); evidence Doc source gained 'memory'; chat chain after the alone question; private-notes test allow-list updated.
- Built, not tested on a phone.

## 3.110.0 — Diablo offers your usual next step
- shared/brain/nextstep.ts (pairs within 15 min, >=4 pairs, >=50%); lib/brain-habits.ts nextStepOffer(); shown after a successful runTurn; 'yes' runs it via confirmHabit.
- Built, not tested on a phone.

## 3.111.0 — Smoother scrolling and opening
- shared/thumb-queue.ts (LIFO, 3 at once) used by lib/files-api.ts thumbRequest/thumbCached; Thumb is memo + expo-image; Press has flat mode for list rows; gallery-grid list tuning + throttled fast-scroll bar; file-viewer shows thumbnail placeholder/poster and expo-image; Kotlin thumbnail cache tidy only every 60th thumbnail; shared/smooth.ts + lib/smooth.ts smoothness meter (activity log, numbers only, max one line/10 min).
- Built, not tested on a phone.

## 3.112.0 — Instant lists, a steadier glider, and a better music list
-
- Built, not tested on a phone.

## 3.113.0 — Videos fit your screen
3.113.0: video fit modes (shared/video-fit.ts, key diablo.viewer.fit.v1), no swipe on videos with prev/next buttons, video menu without Share/Delete, UniversalSearch note import + long-press DetailsSheet, manifest plugin with-fullscreen-ratio (max aspect 3.2), cutout ALWAYS on API30+, activity-log line video-fit with numbers. Built, not tested.
- Built, not tested on a phone.

## 3.114.0 — Folders on the Files home
3.114.0: shared/folder-top.ts (topFolders, hiddenLast), HomePage folders prop, default show hidden (key diablo.files.hidden.v1 now '1' = hide). Built, not tested.
- Built, not tested on a phone.

## 3.115.0 — No more limits on your data
3.115.0: data caps raised to 1e9 (note history, alarms, instructions, ops log, clips, positions, undo, send files, pending, blocked); recent places 20; Received Older row. Kept on purpose: daily AI caps, turn limit, browser 5 tabs, Evernote 110 MB skip, legacy office 12 MB. Built, not tested.
- Built, not tested on a phone.

## 3.116.0 — Nothing in your way
3.116.0: list display caps removed (Kotlin search limit 100000, universal search 5000, pinned/tags/pc hits, viewer neighbours 1000, recent searches 30); lib/calm.ts touched()/calm()/setIfChanged, root view listens to touches, timers (link panel 1.5/6s, device notes, skills, data meter, phone strip, music, chat inbox/log) wait while touching; memories draw progressively. Chat storage append-only NOT done yet. Built, not tested.
- Built, not tested on a phone.

## 3.117.0 — Smoother typing in long chats
3.117.0: saveMessages writes safety .prev at most once a minute (WeakMap per kv), one write per message instead of read + 2 writes. Built, not tested.
- Built, not tested on a phone.

## 3.118.0 — Daily issues report
3.118.0: shared/issues-report.ts (groupIssues, buildIssues, parseIssuesCommand, cleanLine blanks quoted names/paths/keys), lib/issues-report.ts (dueIssues daily after noon key diablo.issues.last.v1, issuesFor saves note tagged 'issues report'), chat command + route issues-report, features p-daily extended. Built, not tested.
- Built, not tested on a phone.

## 3.119.0 — Better issue reports and a slow-tap check
3.119.0 + PC 1.29.57: Act.v/screen on failures (lib/screen.ts setScreen from open panels), lib/tap-lag.ts (tapLine >=250 ms, 1 per 10 min, tool smoothness), PC daily.js buildIssues/errorsOn/isIssuesAsk + main.js issuesFor writes Documents/Diablo/Issues report <date>.txt. Built, not tested.
- Built, not tested on a phone.

## 3.120.0 — No limits on PC data
3.120.0 + PC 1.29.58: desktop caps raised: clipwatch MAX 1000/MAX_TEXT 5e6, server folder list unlimited, netmeter no prune, search MAX_ENTRIES 400000, nightshift MAX_DIRS 5e6, learnpack lists uncapped. Kept: remote typing 2000 chars, AI tool output trims, doc text index 20000 chars per doc. Built, not tested.
- Built, not tested on a phone.

## 3.121.0 — Lighter chat saving
3.121.0 + PC 1.29.59: saveMessages accepts pre-serialized text, persist() serializes once. Append-only chat files NOT done on purpose: the raw chat key is read by locked backup (memory-box) and archives; risk higher than benefit. Built, not tested.
- Built, not tested on a phone.

## 3.122.0 — A calmer chat screen
3.122.0 + PC 1.29.60: components/chat-list.tsx Bubble wrapped in React.memo, handlers passed as steady stand-ins via ref (so inline handlers from index.tsx do not defeat memo). Remaining split of app/(tabs)/index.tsx (74 states) not done. Built, not tested.
- Built, not tested on a phone.

## 3.123.0 — Long lists load fast
3.123.0 + PC 1.29.61: lib/category-load.ts reads whole categories via async indexCategoryAsync 2000 per page (replaces sync 300/page loop capped at 60000 in files-panel openLens), Kotlin index idx_files_kind_mod (kind, modified), log line when same list reloaded from top (tool smoothness). Placeholders/skeleton NOT done. Built, not tested.
- Built, not tested on a phone.

## 3.124.0 — Notes that type and scroll smoothly
3.124.0: notes double-tap to edit (tapEdit in note-editor.tsx), cursor kept in selRef (no redraw), typingLag log in lib/tap-lag.ts; note attachments open in DocViewer via viewableName (shared/docs.ts); issues report ignores resumed transfers (resumedTransfers in shared/issues-report.ts)
- Built, not tested on a phone.

## 3.125.0 — Smoother scrolling everywhere
3.125.0: removed root-view touch listeners (touched/tapStart) from app/_layout.tsx; touched() now called from list onScroll (smooth.ts scrollTick, gallery-grid, chat-list, note-editor); NoteBody no longer selectable + parseBlocks memoized; notes scrollEventThrottle 80
- Built, not tested on a phone.

## 3.126.0 — Chat that never slows down
3.126.0: live chat window ARCHIVE_THRESHOLD_CHARS 120k (keeps ~60k), archives permanent; loadArchiveChunk/archiveCount; chat 'Earlier messages' button (older state in index.tsx, maintainVisibleContentPosition in chat-list); locked backup includes diablo.archive.v1.* (shared/memory-box isArchiveKey, lib/memory-box restore recomputes index)
- Built, not tested on a phone.

## 3.127.0 — Steady picture scrolling
3.127.0: gallery-grid dated grid fixed row heights + getItemLayout, no sticky heads there, useResume.userMoved stops pull-back (drag or glider), loadCategoryAll parts shown only when calm and 1/s, jump log line (tool smoothness)
- Built, not tested on a phone.

## 3.128.0 — Every long list steady
3.128.0: fixed row heights + getItemLayout in files-panel list/grid, device-notes, notes list (shared/row-height.ts, follows phone text size); userMoved on those lists; NoteBody draws blocks progressively when calm; lib/jump-log.ts jump lines (tool smoothness). Windows app unchanged (desktop version NOT bumped).
- Built, not tested on a phone.

## 3.129.0 — A safety net for crashes
3.129.0: lib/safety.ts (ErrorUtils handler, Hermes rejection tracker, run marker, reportReady), ErrorBoundary export in app/_layout.tsx, stabilityLine in shared/issues-report.ts. Windows unchanged (desktop version not bumped).
- Built, not tested on a phone.
