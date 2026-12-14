# intent — API (v0.1)

Zero-dependency browser ESM. One instance per tab. Everything stays in memory for the
life of the tab; `clear()` and `destroy()` are public.

```js
import intent from "intent";                                  // also: import { createIntent } from "intent"

const ip = intent({ pointer: true });                          // starts collecting right away

ip.on("cue", () => {                                     // a pause, a backtrack, an undo...
  if (ip.shouldSuggest()) {
    const s = ip.propose({ id: "refund-help", label: "Open a refund request" });
    show(s, ip.prompt());                                // the packet as a text fragment for the model
  }
});
howPicked.onclick = () => { howPicked.textContent = ip.explain(s); };
```

## What it gives you

| Call | Returns | For |
|---|---|---|
| `packet()` | `{ v, platform, route, points[], resolved[] }` | a rule engine, or JSON into a model call |
| `prompt()` | one text line, or `""` when nothing was done | prepend / inject into any model's context |
| `propose({ id, label, basedOn? })` | a suggestion handle (or `null` if that id was settled) | registering a suggestion so it can be explained and never repeated once rejected |
| `explain(handleOrId)` | `"How this was picked: you opened Pricing, read Refunds, and selected “refund policy”."` | the on-demand disclosure next to a suggestion |
| `auditTrail(handleOrId)` | `{ points: [{ kind, label, context?, detail?, text }], total }` | rendering the trail yourself |
| `readiness()` / `shouldSuggest()` | `{ ready, cues, score }` / boolean | *when* to suggest |
| `reject(id, reason?)` / `accept(id)` | boolean | the user's answer, as data |
| `record(kind, { label, context?, detail? })` | the point | your own signals |
| `addCue(name)` / `clearCue(name)` | | your own timing signals |
| `on(type, fn)` / `off(type, fn)` | | `point`, `cue`, `propose`, `resolve`, `clear` |
| `clear()` | | forget everything (rejections included) |
| `start()` / `stop()` / `destroy` | | lifecycle; `destroy` also restores `history` |

## Points (what a person did, in plain words)

| kind | clause | recorded when |
|---|---|---|
| `navigated` | opened Pricing | the route or in-page view changed (tabs, `data-signal-nav`, anchors) |
| `revisited` | went back to FAQ | a view seen before, or a section left and read again |
| `read` | read Refunds in FAQ | a named `<section>`/`<article>`/`[data-signal-section]` was in view ≥ 1.5 s |
| `clicked` | clicked Export CSV in Settings | a button, link or named thing was clicked |
| `changed` | chose Annual in Billing period · turned Auto-renew off · set Volume to 60 | a select, radio, checkbox, switch, slider, date, file |
| `filled` | filled in Question | a text field was committed non-empty (the field's name, never its content) |
| `selected` | selected “refund policy” in FAQ | a text selection (≤ 80 chars, skipped for select-all) |
| `considered` | looked at Annual plan | the pointer rested ≥ 1.2 s on a named thing (opt-in, mouse/pen only) |
| `edited` | started and erased a draft in Question · started the Contact form and left it unfinished | edit friction, content-free |

Same kind + label + context merge into one point. The packet keeps the 12 most telling
ones (`maxPoints`); `prompt()` drops the least telling first until it fits `budgetChars`
(600 ≈ 150 tokens). Points expire after `windowMs` (2 min); rejections never do.

**Naming things.** The library reads the name of the target, never its position:
`data-signal` → `aria-label` → `aria-labelledby` → `<label>` → text → `img alt` →
`title` → `placeholder` → `name`. Sections are named by `data-signal` / `aria-label` /
`data-signal-section="Name"` / their first `h1–h4`. Unnamed targets are dropped.
Put `data-signal="Annual plan"` on a card to name every unnamed thing inside it.

**Never read.** `[data-signal-ignore]` subtrees, `type=password`, `type=hidden`,
`autocomplete="cc-*"`, `name` containing cvv / cvc / ssn / secret. Text field content is
never read: only lengths and key *classes* (printable, Backspace/Delete, undo).

## Timing cues (internal, never shown)

`hesitation` (typing stopped ≥ 2 s), `correction` (≥ 3 deletions in 2 s), `undo`,
`erased` (a draft deleted), `backtrack` (a view revisited), `revisit` (a section re-read).
Each lapses on its own (8–20 s). `readiness()` is `ready` only while a cue is live, the
tab is visible, and the user is not mid-typing (autopilot). Cues never appear in
`packet()`, `prompt()`, `explain()` or `auditTrail()`.

## Rejection is data

`propose()` snapshots the points the suggestion draws on (all current ones, or the
`basedOn` ids you name; `basedOn: []` means "no context used" and `explain()` says so).
`reject()` / `accept()` / the Escape key settle it; a settled id can never be proposed
again in this tab. Rejections ride along in the packet as `resolved[]` ("dismissed “X”")
so the model does not offer it twice.

## Options

Core: `windowMs`, `maxPoints`, `budgetChars`, `maxLabel`, `maxSelection`, `explainPoints`,
`threshold`, `cueTtl`, `phrases` (every wording, e.g. Portuguese), `start: false`.

Collectors: `navigation`, `controls`, `reading`, `edits`, `pointer` (off by default),
`readMs`, `revisitMs`, `pauseMs`, `draftMin`, `minTyped`, `dwellMs`, `settleMs`,
`selectionMs`, `linkMs`, `tickMs`. They sit at the top level or under `collectors: {}`.

Platform-aware: `platform` is `desktop` / `touch` / `hybrid` once a pointer has shown
itself, else the device's own capability hint, else `unknown`. Hover rests only count
for mouse and pen: a touchscreen sends no rest signal and nothing is inferred from it.

## In Node

`createCore()` has no DOM: feed it `record()` / `addCue()` yourself and use the same
`packet()`, `prompt()`, `propose()`, `explain()`. the browser factory (`intent()` / `createIntent()`) throws outside
a browser.

## Tests

```
npm test          # node --test, 53 checks, no install (Node >= 20)
npm run e2e       # real headless Chrome through agent-browser, 31 checks
npm run size     # bytes and gzip of src/
```
