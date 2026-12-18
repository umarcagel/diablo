'use strict';
// What this PC app tells the AI, and the user, about everything Diablo can do (phone, PC, and between them).
// The data is features.json, which the phone app reads too: one list for every part of Diablo.
const features = require('./features.json');

const short = (s) => { const first = String(s).split(/(?<=[.!?])\s/)[0] || String(s); return first.replace(/[.]$/, ''); };
const of = (on) => features.filter((f) => f.on === on).map((f) => f.title + ': ' + short(f.says));

/** The text added to the AI's instructions so it never denies something Diablo can do. */
function aboutText(paired) {
  return [
    'ABOUT DIABLO. Diablo is one system: an Android app and this Windows PC app, working together when paired. When the user asks what you or Diablo can do, answer from this list. Never say you cannot do something listed here. Only claim you did something if a power really did it.',
    'On this PC: ' + of('pc').join('; ') + '.',
    'Between devices: ' + of('link').join('; ') + '.',
    'On the phone app (the user does these on the phone; you can reach a phone only with the phone powers above): ' + of('phone').join('; ') + '.',
    paired ? 'A phone is paired right now.' : 'No phone is paired right now: tell the user to use Add a phone.',
  ].join('\n');
}

/** The "what can you do" answer, built from the same list. */
function whatCanYouDo() {
  const part = (on) => of(on).map((x) => '• ' + x).join('\n');
  return [
    'Here is what Diablo can do. Just say it in your own words.',
    '', 'On this PC:', part('pc'),
    '', 'Between your devices:', part('link'),
    '', 'On your phone:', part('phone'),
    '', 'I ask for a “yes” before closing apps, deleting (to the Recycle Bin only), shutting down or restarting. Moves and renames can be undone: say “undo”. Say “what did you do” to see the log.',
  ].join('\n');
}

module.exports = { aboutText, whatCanYouDo, features };
