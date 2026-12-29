"use strict";
/**
 * The Builder's rule sheet, in two layers, plus the lessons it learns.
 * Layer 1 (UNIVERSAL_RULES) applies to every app the Builder makes or changes.
 * Layer 2 is about one app: Diablo's own (DIABLO_RULES) or, for a new app, what the user said about it (RULES.md in that app).
 * Lessons are one-line notes added after a failed check, so the same mistake is not repeated.
 * Pure text helpers, unit tested.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.DIABLO_RULES = exports.UNIVERSAL_RULES = void 0;
exports.layer2FromAbout = layer2FromAbout;
exports.addLesson = addLesson;
exports.lessonFromFailure = lessonFromFailure;
exports.rulesBlock = rulesBlock;
exports.planPrompt = planPrompt;
exports.cleanPlan = cleanPlan;
exports.UNIVERSAL_RULES = [
    "Do exactly what was asked, with the smallest change that works. Keep everything that already works.",
    "Never delete the user's data, and never add automatic deleting. Anything that deletes must ask the user first (confirm) and say what will go.",
    "Never put an arbitrary limit on the user's own text or data: no maxlength, no cutting text short, no cap on how many items they can keep.",
    "Data that can grow (notes, lists, history) is saved one item at a time, never as one huge block. Never save over data you could not read.",
    "Everything stays on the device. Nothing is sent anywhere. Never log or show secrets, keys or private text.",
    "Nothing may depend on a fixed address or a server that could change.",
    "Keep screens simple and clean. Few buttons, small clear icons, big touch targets. Back goes back exactly one step.",
    "Keep the app light: no extra libraries or files that are not needed.",
    "Add or update a test for new logic when the project has tests.",
    "Never claim something works unless it was checked. Say what was built and what was not tested.",
];
exports.DIABLO_RULES = [
    "This is Diablo, a voice-first Android assistant. The app's store name is Diablo AI; the intelligence inside it is simply Diablo.",
    "No AI model is ever put on the phone. Private notes never go to any AI. Activity logs never hold keys, audio or private note text.",
    "Every new feature or menu screen must also be added to desktop/src/features.json in the same change.",
    "Use only the colours and spacing already defined in constants/look.ts and the layout tests. Never touch the data meter overlay.",
    "All data is permanent. Only data the user approves may be deleted, and only after asking.",
];
/** Turns what the user said about a new app into that app's own rule file (Layer 2). */
function layer2FromAbout(title, about) {
    const a = String(about ?? "").trim();
    return [
        `# Rules for ${title.trim() || "this app"}`,
        "",
        "Written by Diablo's builder from what the user said. Change this file to change the rules.",
        "",
        a ? `About this app, in the user's words: ${a}` : "About this app: the user gave no extra rules yet.",
        "",
    ].join("\n");
}
/** One-line lessons, newest first. Adding the same lesson twice keeps one. No cap: the file is the app's memory. */
function addLesson(list, text) {
    const t = text.replace(/\s+/g, " ").trim().slice(0, 300);
    const old = Array.isArray(list) ? list : [];
    if (!t || old.includes(t))
        return [...old];
    return [t, ...old];
}
/** A short lesson from a failed check message, or null when there is nothing useful in it. */
function lessonFromFailure(failure) {
    const line = String(failure ?? "").split("\n").map((l) => l.trim()).find((l) => l && !/^CHECK FAILED$/i.test(l) && !/^Changed files:/i.test(l));
    if (!line)
        return null;
    return `A check failed with: ${line.slice(0, 200)}. Do not repeat this.`;
}
/** The part of every prompt that carries the rules. The newest 15 lessons are included (the prompt must stay small). */
function rulesBlock(layer2, lessons) {
    const l2 = typeof layer2 === "string" ? layer2.trim() : Array.isArray(layer2) ? layer2.join("\n") : "";
    const parts = ["Rules you must follow:", ...exports.UNIVERSAL_RULES.map((r, i) => `${i + 1}. ${r}`)];
    if (l2)
        parts.push("", "Rules for this project:", l2);
    const ls = (lessons ?? []).slice(0, 15);
    if (ls.length)
        parts.push("", "Mistakes made here before (do not repeat):", ...ls.map((x) => `- ${x}`));
    return parts.join("\n");
}
function planPrompt(request, rules, what) {
    return [
        what === "self" ? "You are Diablo's builder. You are about to change Diablo, a React Native (Expo) Android app." :
            what === "change" ? "You are Diablo's builder. You are about to change a small web app." :
                "You are Diablo's builder. You are about to build a small web app that opens from index.html on a phone.",
        "Do not write any code yet. Write the plan for the user, who is not technical.",
        "Reply with 3 to 6 short lines, one per step, in plain words. Say what will change, what will not change, and what the user will see. No code, no file names, no jargon.",
        "",
        rules,
        "",
        "The request:",
        request.trim().slice(0, 2000),
    ].join("\n");
}
/** Cleans the AI's plan: at most 6 short plain lines, no bullets, no code fences. */
function cleanPlan(reply) {
    const lines = String(reply ?? "")
        .replace(/```[\s\S]*?```/g, "")
        .split("\n")
        .map((l) => l.replace(/^[\s\-*•\d.)#]+/, "").replace(/[*_`]/g, "").trim())
        .filter((l) => l.length > 2)
        .slice(0, 6)
        .map((l) => (l.length > 160 ? l.slice(0, 157).trimEnd() + "…" : l));
    return lines.map((l, i) => `${i + 1}. ${l}`).join("\n");
}
