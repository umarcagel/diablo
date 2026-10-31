/**
 * Gemini settings in ONE place.
 *
 * Change GEMINI_MODEL here to change the model everywhere Gemini is called.
 * The request URL is derived from it, so the two can never disagree.
 */
export const GEMINI_MODEL = "gemini-3.5-flash";

/** Exactly: https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent */
export const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

/** Header that carries the API key. */
export const GEMINI_KEY_HEADER = "x-goog-api-key";
