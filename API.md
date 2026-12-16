# @jbvsmo/intent — API (v0.2.2)

Zero-dependency browser ESM. One instance per tab. Everything stays in memory for the
life of the tab; `clear()` and `destroy()` are public.

```js
import intent from "@jbvsmo/intent";                          // also: import { createIntent } from "@jbvsmo/intent"

const ip = intent({ pointer: true });                         // starts collecting right away

ip.on("cue", () => {                                          // a pause, a backtrack, an undo...
  if (ip.shouldSuggest()) {
    const s = ip.propose({ id: "refund-help", label: "Open a refund request" });
    show(s, ip.prompt());                                     // the packet as a text fragment for the model
  }
});
howPicked.onclick = () => { howPicked.textContent = ip.explain(s); };
```

## What it gives you

| Call | Returns | For |
|---|---|---|
| `packet()` | `{ v, platform, route, points[], resolved[] }` | a rule engine, or JSON into a model call |
| `prompt()` | one text line, or `""` when nothing was done | prepend / inject into any model's context |
| `propose({ id, label, basedOn? })` | a suggestion handle (or `null` if that id was settled) | putting a suggestion on the table: it can be explained, and once settled it never comes back. A live id proposed again is refreshed in place |
| `explain(handleOrId)` | `"How this was picked: you opened Pricing, read Refunds and selected “refund policy”."` | the on-demand disclosure next to a suggestion |
| `auditTrail(handleOrId)` | `{ points: [{ kind, label, context?, detail?, text }], total }` | rendering the trail yourself |
| `readiness()` / `shouldSuggest()` | `{ ready, cues, score }` / boolean | *when* to suggest |
| `reject(ref, reason?)` / `accept(ref)` | boolean | the user's answer, as data |
| `retract(pointId \| kind, fields)` | the point taken back, or `null` | the user undid something (unpinned a city): it leaves the trail |
| `record(kind, { label, context?, detail? })` | the point (`{ id, kind, label, context?, detail? }`) | your own signals |
| `addCue(name)` / `clearCue(name)` | | your own timing signals |
| `stats()` | `{ pointer, click, scroll, key, delete, total, last }` | raw input counts: diagnostics and demos, opt-in (`counters: true`) |
| `on(type, fn)` / `off(type, fn)` | | `point`, `cue`, `propose`, `resolve`, `retract`, `clear`, `count` |
| `clear()` | | forget everything (rejections included) |
| `start()` / `stop()` / `destroy` | | lifecycle; `destroy` also restores `history` |
| `visit(label, context?)` | the instance | the view that is open when the page loads (a tab selected by default), or one your own code switched to: a later click on it counts as going back (`revisited`, `backtrack` cue) |

## Points (what a person did, in plain words)

| kind | clause | recorded when |
|---|---|---|
| `navigated` | opened Pricing | the route or in-page view changed (tabs, `data-signal-nav`, anchors) |
| `revisited` | went back to FAQ | a view seen before, or a section left and read again |
| `read` | read Refunds in FAQ | a named `<section>`/`<article>`/`[data-signal-section]` was in view ≥ 1.5 s |
| `clicked` | clicked Export CSV in Settings | a button, link or named thing was clicked |
| `changed` | chose Pro in Plan · chose Annual in Billing period · turned Auto-renew off · set Volume to 60 | a select, radio, checkbox, switch, slider, date, file; ARIA `role="radio"` / `"checkbox"` / `"switch"` / `"slider"` buttons work the same once they dispatch `change` |
| `filled` | filled in Question | a text field was committed non-empty (the field's name, never its content) |
| `selected` | selected “refund policy” in FAQ | a text selection (≤ 80 chars, skipped for select-all) |
| `considered` | looked at Annual plan | the pointer rested ≥ 1.2 s on a named thing (opt-in, mouse/pen only) |
| `edited` | started and erased a draft in Question · started the Contact form and left it unfinished | edit friction, content-free |

Same kind + label + context merge into one point. The packet keeps the 12 most telling
ones (`maxPoints`); `prompt()` drops the least telling first until it fits `budgetChars`
(600 ≈ 150 tokens). Points expire after `windowMs` (2 min); rejections never do.

In `explain()`, a run of the same kind is listed once: *"you looked at Venice and
Florence, pinned Rome"*. The list wording is `phrases["group:<kind>"]`, or derived from
the kind's own wording.

**Undone is gone.** `ip.retract(pin.id)`, or `ip.retract("pinned", { label, context })`,
takes a point back when the user undoes the action, so the trail never claims something
that is no longer true. A point recorded several times loses one; suggestions still on
the table lose it too.

**Your own kinds.** A product has its own vocabulary (pins, exclusions, places explored).
Register it once and `record()` it like any other point:

```js
intent({
  kinds: {
    pinned:   { phrase: "pinned {label}",    weight: 4, context: true },   // list form derived: "pinned Venice and Florence"
    ruledOut: { phrase: "ruled out {label}", weight: 4, group: false },    // no list form
    explored: { weight: 2 },                                              // no wording: the bare label
  },
});
```

`weight` decides what survives a full packet and the prompt budget (built-ins run 1–5,
default 3); `context` makes *"… in Italy"* read after the clause; `group` gives a list
wording of your own (`"pinned {list}, in tap order"`). `ip.kinds` lists every kind the
instance accepts, yours after the built-ins.

**Naming things.** The library reads the name of the target, never its position:
`data-signal` → `aria-label` → `aria-labelledby` → `<label>` → text → `img alt` →
`title` → `placeholder` → `name`. Sections are named by `data-signal` / `aria-label` /
`data-signal-section="Name"` / their first `h1–h4`. Unnamed targets are dropped.
Put `data-signal="Annual plan"` on a card to name every unnamed thing inside it. SVG
works the same way: `data-signal` on a map's dots and groups is enough.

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
A live id proposed again refreshes label and basis, so a plan that changes as the user
acts stays explainable. `reject()` / `accept()` / the Escape key settle it; a settled id
can never be proposed again in this tab. Rejections ride along in the packet as
`resolved[]` ("dismissed “X”") so the model does not offer it twice.

The product often knows a negative without having proposed anything (the user ruled a
city out, closed a tip another system showed). `reject({ id, label }, reason)` records it
the same way, and that id stays off the table too.

## Raw counts (opt-in, for diagnostics and demos)

`counters: true` counts input per channel (pointer moves, clicks, scroll samples, keys,
deletes) and the last pointer type; read them with `stats()` or follow `on("count")`.
Keys and deletes count only inside a text field that may be read: never in a password, payment or `data-signal-ignore` field (a count is a length). They are never turned into points and never ride along in `packet()`. This is the one
place the raw stream is visible: for a teaching demo or a debugging session, not for a
product's user-facing UI.

## Options

Core: `windowMs`, `maxPoints`, `budgetChars`, `maxLabel`, `maxSelection`, `explainPoints`,
`threshold`, `cueTtl`, `phrases` (every wording, e.g. Portuguese), `kinds`, `start: false`.

Collectors: `navigation`, `controls`, `reading`, `edits`, `pointer` (off by default),
`counters` (off by default), `readMs`, `revisitMs`, `pauseMs`, `draftMin`, `minTyped`,
`dwellMs`, `settleMs`, `selectionMs`, `linkMs`, `tickMs`. They sit at the top level or
under `collectors: {}`.

Platform-aware: `platform` is `desktop` / `touch` / `hybrid` once a pointer has shown
itself, else the device's own capability hint, else `unknown`. Hover rests only count
for mouse and pen: a touchscreen sends no rest signal and nothing is inferred from it.

## In Node

`createCore()` has no DOM: feed it `record()` / `addCue()` yourself and use the same
`packet()`, `prompt()`, `propose()`, `explain()`. the browser factory (`intent()` /
`createIntent()`) throws outside a browser.

## Tests

```
npm test          # node --test, 64 checks, no install (Node >= 20)
npm run e2e       # real headless Chrome through agent-browser, 33 checks
npm run size      # bytes and gzip of src/
```
