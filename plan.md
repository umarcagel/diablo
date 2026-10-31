# Diablo Prototype Plan

## Scope

Build an Android-first AI agent for a Samsung Galaxy A06 running Android 14 with 4 GB RAM. The app will use OpenRouter for remote model inference rather than running the main model locally. Interactive voice is a required core capability: the user must be able to speak to the agent and hear spoken responses. Text chat remains available as an option.

The first milestone fixes the starter flow and establishes a usable voice-first workspace. It includes a working Get Started transition, a clear conversation surface, a microphone-centered interaction area, optional text entry, a safe demo response path, and status/error states that can later connect to real OpenRouter and speech services.

## Implementation approach

- Use the existing managed Expo Router / React Native / TypeScript mobile starter.
- Keep the first screen within the existing `(tabs)` route so the current Expo Go entry point continues to work.
- Replace the untouched starter screen with a warm, accessible onboarding screen and a voice-first agent workspace.
- Keep the model provider behind a small service boundary so OpenRouter model selection can be added without redesigning the UI.
- Treat voice states as explicit UI states: idle, listening, processing, speaking, and error.
- Use large touch targets and concise status text for one-handed portrait use on a small Android phone.

## Project structure

- `app/(tabs)/index.tsx`: onboarding, agent workspace, conversation view, voice control, and temporary demo interaction.
- `app/(tabs)/_layout.tsx`: existing Home tab shell and tab-bar configuration.
- `server/routers.ts`: future server procedures for protected OpenRouter proxy calls and safe tools.
- `server/_core/llm.ts`: existing managed LLM abstraction; future OpenRouter adapter belongs behind a server boundary.
- `server/_core/voiceTranscription.ts`: existing transcription helper for the later recording/upload/transcription milestone.
- `components/`: reusable UI and device-safe primitives.
- `plan.md` and `TODO.md`: implementation decisions and outcome criteria.

## Approved design direction: Primordial Demon Console

### Design movement

Primordial Demon Console: a dark anime-fantasy command surface inspired by Diablo's primordial demon-lord identity, with obsidian depth, arcane violet energy, and restrained blood-red accents rather than literal character artwork.

### Core principles

- Voice is the primary invocation and always has an obvious current state.
- High-contrast arcane surfaces make the conversation and active turn easy to read on a small phone.
- Large touch targets and keyboard-safe spacing support one-handed Android use.
- The interface signals power through color and typography while keeping service failures honest and recoverable.

### Color philosophy

Use near-black obsidian for focus, deep plum surfaces for hierarchy, luminous violet for active controls, pale lavender for readable text, and mint-green only for healthy connection states. The result should feel supernatural and powerful without sacrificing legibility.

### Layout paradigm

A vertically staged command console: a compact top status rail, a conversation field that grows with content, and a low thumb-reach control dock that lifts with the keyboard. Avoid dense grids and keep the microphone visually dominant.

### Signature elements

- A violet voice sigil with a live-state dot.
- Obsidian cards with plum borders and restrained arcane glow.
- Short state labels such as Ready, Listening, Transcribing, and Speaking.

### Interaction philosophy

Every primary control gives immediate visible feedback. Get Started transitions to the workspace. The microphone toggles recording, then automatically transcribes and sends the turn. Diablo speaks the returned answer and exposes a stop control while playback is active.

### Animation

Keep motion subtle and low-cost: opacity/scale feedback on press and a small pulsing indicator only while listening or processing. Avoid continuous heavy animations that would waste battery on the Galaxy A06.

### Typography system

Use the starter system sans stack with strong weight contrast: bold display text for onboarding, medium arcane section labels, and regular body copy. Keep important status labels readable and use uppercase tracking only for small brand markers.

### Brand essence

A primordial demon-lord-inspired voice agent for decisive conversations, designed to make remote AI feel immediate, powerful, and understandable. Personality: commanding, protective, precise.

### Brand voice

Headlines should be direct and composed. Primary copy should sound like a loyal high-capability agent rather than a playful mascot. Example lines: “Speak, and Diablo will answer.” and “The voice link is ready.”

### Wordmark and logo

Use the existing app name, Diablo, with a speech-orb identity framed as a violet demon sigil. Native launcher surfaces now use the same obsidian foundation.

### Signature brand color

Arcane violet `#A855F7`, used for the microphone action, active controls, and primary calls to action.

## Later milestones

1. Add one constrained safe tool, then confirmation-gated tools.
2. Test on the Galaxy A06 and optimize request length, audio size, and memory use.

## Accelerated iteration decisions

The bottom Home tab is removed from the user-facing layout. Navigation is consolidated into a top-left menu drawer with Workspace, Model & API, Voice settings, and About destinations. The microphone control requests permission, records a low-quality Android clip, reads it as base64, sends it to the protected transcription service, and forwards the transcript to OpenRouter.

The composer now applies Android keyboard avoidance, safe-area spacing, multiline input, and a capped height so typed text remains visible while the keyboard is open. Model & API opens a secure local OpenRouter key-entry panel using Expo SecureStore.

The protected `OPENROUTER_API_KEY` is injected only into the backend. Diablo's text and transcribed voice turns call a backend tRPC proxy using OpenRouter's `openrouter/auto` route, keep the key out of the Android bundle, and return provider errors as visible assistant messages. Expo Speech reads assistant replies aloud, and the header stop control interrupts playback.
