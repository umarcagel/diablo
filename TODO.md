# Diablo Prototype TODO

## Replace the untouched starter screen with a usable first-run experience

- The app must open to a purposeful Diablo onboarding screen instead of the default Expo welcome copy.
- The primary `Get Started` control must respond to a tap and transition into the agent workspace.
- The first milestone must preserve portrait, one-handed use on the Samsung Galaxy A06.

## Establish the voice-first agent workspace

- The workspace must make voice the primary interaction with a large microphone control.
- The interface must show explicit idle, listening, processing, speaking, and error-oriented status copy or structure.
- Text chat must remain available as an optional fallback.
- The workspace must include controls for stopping speech, clearing a conversation, and retrying a response as the real service is connected.

## Keep provider and tool integration extensible

- The app must leave OpenRouter model selection replaceable without redesigning the screen.
- Agent tools must be treated as constrained application functions rather than arbitrary code execution.
- Sensitive actions must have a path for explicit confirmation before execution.

## Connect real services after the starter flow is verified

- OpenRouter requests must use a protected server-side key rather than embedding a provider key in the Android bundle.
- Voice input must be converted to text by the protected transcription route and surfaced in the conversation before the model request.
- Agent responses must be spoken aloud through the device speaker, with a visible stop control while Diablo is speaking.
- Connectivity, API, permission, transcription, and playback failures must be visible and recoverable.

## Apply the primordial-demon visual identity

- The app must use an obsidian, plum, arcane-violet, and pale-lavender palette inspired by a primordial demon-lord command console.
- The Android splash, adaptive icon background, status bar, onboarding screen, workspace, menu, composer, and API panel must use the same dark visual system.
- The visual treatment must remain readable and preserve large one-handed touch targets on the Galaxy A06.

## Consolidate navigation into a top-left menu

- The bottom Home navigation must be removed from the workspace.
- A top-left menu must provide Workspace, Model & API, Voice settings, and About this prototype entries.
- Selecting a non-workspace entry must provide clear feedback while its full destination is implemented.

## Make the microphone control perform real capture

- Tapping the microphone must request microphone permission when needed.
- Tapping once must start an Android voice recording and show a Listening state.
- Tapping again must stop the recording, show Processing feedback, transcribe the captured clip, and send the transcript to Diablo automatically.
- Permission, recording, transcription, and playback failures must show a visible Voice issue state instead of silently doing nothing.

## Keep the composer clear of Android navigation bars and the keyboard

- The text composer and send button must sit above the device's bottom safe-area inset.
- Opening the Android keyboard must lift the composer so the user can see the text being entered.
- The message field must support multiline text with a capped height and visible pale-lavender text on the dark theme.
- The send button must become active when text is present and must remain usable while the keyboard is open.

## Accept an OpenRouter key for testing

- Model & API must open a dedicated key-entry panel from the top-left menu.
- The user must be able to enter an OpenRouter API key and save it in secure storage on the Android phone.
- The UI must show whether a key is saved and allow the saved key to be removed.
- The saved key must not be displayed again and must not be embedded in the app bundle.
- The backend must read the protected `OPENROUTER_API_KEY` and proxy live chat requests to OpenRouter without exposing the key to the Android bundle.
- Text sends must return the OpenRouter response into the Diablo conversation, and provider failures must be visible and recoverable.
- The voice transcription request must send only the recorded audio data and non-sensitive metadata to the backend; the provider key must remain server-side.

## Permanent conversation and memory requirements (from the strategy note)

- The conversation view must stay anchored to the newest message and keep the reader's position when they scroll up; a jump-to-latest arrow appears only when away from the bottom.
- No one-tap control may clear the conversation; deletion only via the labeled settings flow with confirmation.
- History persists across launches without silent loss.
- Memory and conversation are exportable/importable in a versioned, validated, reversible format.
- A successful recording shows a transcript before anything is sent; transcription failures send nothing and are retryable.
