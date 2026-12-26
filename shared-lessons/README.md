# Shared lessons

Diablo apps share *lessons* here, never data. A lesson is only a way of saying something, like `set an alarm for {time}`.

- `lessons.json` is read by every Diablo. A lesson gets in as soon as one valid report arrives (pioneering stage, no limits; every Diablo re-tests it itself before use).
- `votes.json` is the Action's tally. `blocked.json` is the kill switch: a lesson listed there is never shared and is removed from every Diablo.
- Reports arrive as issues, are checked by `validate.js`, then closed.
