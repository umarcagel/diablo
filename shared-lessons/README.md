# Shared lessons

Diablo apps share *lessons* here, never data. A lesson is only a way of saying something, like `set an alarm for {time}`.

- `lessons.json` is read by every Diablo. A lesson gets in only after 3 separate Diablos report it.
- `votes.json` is the Action's tally. `blocked.json` is the kill switch: a lesson listed there is never shared and is removed from every Diablo.
- Reports arrive as issues, are checked by `validate.js`, then closed.
