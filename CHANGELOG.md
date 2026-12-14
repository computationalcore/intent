# Changelog

## 0.1.0 (unreleased)

First cut. Zero dependencies, browser ESM, Node >= 20 for the tests.

- Core (DOM-free): actionable points (navigated, revisited, read, clicked, changed,
  filled, selected, considered, edited), merged and capped to the most telling 12;
  `packet()` (JSON), `prompt()` (one line under 600 chars), `propose()` with a snapshot
  of the points used, `reject()` / `accept()` / Esc (a settled suggestion is never
  proposed again), `auditTrail()` / `explain()` ("How this was picked: you opened
  Pricing, read Refunds, and selected “refund policy”"), `readiness()` timing cues.
- Collectors: routes (pushState, hash, poll fallback), tabs and anchors, clicks by
  accessible name, every choice type as one plain sentence, committed text fields by
  name only, text selections, section reading, edit rhythm (pauses, corrections, undo,
  erased drafts, abandoned forms), opt-in hover rests for mouse and pen.
- Hygiene: password, hidden, `autocomplete="cc-*"`, cvv / cvc / ssn / secret fields and
  `[data-signal-ignore]` subtrees are never read; typed content never leaves its field.
- User-facing outputs carry no timestamps, durations, counts or sequence numbers.
- 53 unit checks (`npm test`), 31 real-browser checks (`npm run e2e`).
