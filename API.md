# @jbvsmo/intent — API (v0.6.0)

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
| `packet()` | `{ v, platform, route, points[], patterns[], resolved[] }` | a rule engine, or JSON into a model call |
| `narrative()` | the story in words: the points, then **Patterns:** the shapes they make, then the answers given, then the framing | what a model reads (no length limit) |
| `prompt()` | the same story within `budgetChars` (600 ≈ 150 tokens), or `""` when nothing was done | prepend / inject into any model's context |
| `patterns()` | `[{ kind, label?, context?, text, support: [ids], strength }]` | the shapes: `reconsidering`, `loop`, `dead-end`, `rereading`, `weighing`, `drafts` |
| `features()` | counts for a classifier: views, returns, reads, changes, selections, drafts erased, hover rests, cues fired, shapes per kind | a decision model, never a user |
| `propose({ id, label, basedOn? })` | a suggestion handle (or `null` if that id was settled) | putting a suggestion on the table: it can be explained, and once settled it never comes back. A live id proposed again is refreshed in place |
| `explain(handleOrId)` | `"How this was picked: you opened Pricing, read Refunds and selected “refund policy”."` | the on-demand disclosure next to a suggestion |
| `auditTrail(handleOrId)` | `{ points: [{ kind, label, context?, detail?, text }], total }` | rendering the trail yourself |
| `readiness()` / `shouldSuggest()` | `{ ready, cues, score }` / boolean | *when* to suggest |
| `reject(ref, reason?)` / `accept(ref)` | boolean | the user's answer, as data. Reasons `not-now`, `wrong`, `accidental` get canonical wording; `accidental` also takes the suggestion's premises out of the story (`retract`s its `basedOn`) |
| `withdraw(ref)` | boolean | the suggestion left the table **without** an answer (a better reading replaced it, the user moved on): it leaves the story with no outcome and its id is free again. A settled one stays as it is |
| `sanitizeProposal(output, packet)` | `{ id, label, basedOn? }` or `null` | what a model may hand back: `basedOn` keeps only ids that exist in the packet, so a model can never invent a trail |
| `retract(pointId \| kind, fields)` | the point taken back, or `null` | the user undid something (unpinned a city): it leaves the trail |
| `record(kind, { label, context?, detail? })` | the point (`{ id, kind, label, context?, detail? }`) | your own signals |
| `addCue(name)` / `clearCue(name)` | | your own timing signals |
| `stats()` | `{ pointer, click, scroll, key, delete, total, last }` | raw input counts: diagnostics and demos, opt-in (`counters: true`) |
| `on(type, fn)` / `off(type, fn)` | | `point`, `cue`, `propose`, `resolve`, `retract`, `clear`, `count` |
| `clear()` | | forget everything (rejections included): also what still waits to be recorded, and which views, sections and fields were seen before. The view they are on opens the new story |
| `start()` / `stop()` / `destroy` | | lifecycle; `destroy` also restores `history` |
| `visit(label, context?)` | the instance | the view that is open when the page loads (a tab selected by default), or one your own code switched to: a later click on it counts as going back (`revisited`, `backtrack` cue) |

## Points (what a person did, in plain words)

| kind | clause | recorded when |
|---|---|---|
| `navigated` | opened Pricing | the route or in-page view changed (tabs, `data-signal-nav`, anchors) |
| `revisited` | went back to FAQ | a view (route, tab, in-page view) seen before |
| `reread` | read Refunds again | a section left and read again (weak: weight 1, told in the story only through its shape) |
| `read` | read Refunds in FAQ | a named `<section>`/`<article>`/`[data-signal-section]` was in view ≥ 1.5 s |
| `clicked` | clicked Export CSV in Settings | a button, link or named thing was clicked |
| `changed` | chose Pro in Plan · chose Annual in Billing period · turned Auto-renew off · set Volume to 60 | a select, radio, checkbox, switch, slider, color, file; a number, date or time, and the committed value of a text field, only under `data-signal-value`; ARIA `role="radio"` / `"checkbox"` / `"switch"` / `"slider"` buttons work the same once they dispatch `change`. A radio's point is named by its group (`label` "Billing period"), like a select's; the option is in the clause |
| `filled` | filled in Question | a text, number, date or time field was committed non-empty (the field's name, never its content; under `data-signal-value` its value is told instead, as `changed`) |
| `selected` | selected “refund policy” in FAQ | a text selection (≤ 80 chars; skipped for select-all, in an editor, and across an ignored part) |
| `considered` | looked at Annual plan | the pointer rested ≥ 1.2 s on a named thing (opt-in, mouse/pen only) |
| `edited` | started and erased a draft in Question · started the Contact form and left it unfinished | edit friction, content-free |
| `stated` | said “lower the bill without losing my notes” | **you** call `record("stated", …)` with words the person chose to give you (a line they typed on purpose, a reading they confirmed). Weight 6: outranks everything observed, and leads `explain()` |

Same kind + label + context merge into one point. The packet keeps the 12 most telling
ones (`maxPoints`), with one rule on top: **what a shape rests on is relevant by
definition**, so a point a pattern cites comes back into the packet even when the cap had
evicted it. It makes room only among light facts no shape cites (a navigation, a reading, a
click); never among changes, selections or the person's own words, whatever the returning
point weighs. What the cap keeps out is still told in `patterns[].evidence`. The cap never drops the
state a switch has now while an older one of the same switch stays. `prompt()` drops the least
telling items first until it fits `budgetChars` (600 ≈ 150 tokens): light points, then
shapes by strength, then heavy points; the person's own words are kept whatever else goes, and
a change is never told without the one that undid it; the answers and the framing stay. Points expire
after `windowMs` (2 min); rejections never do.

**Patterns are shapes, not intents.** They name what the actions *look like*, in neutral
words, and they never read content or show timing:

| pattern | text | when |
|---|---|---|
| `reconsidering` | went back to Plan after changing something there · went back to Plan after doing something there · went back to Plan 3 times | a view returned to once after changing something in it (a choice, a field filled in), or after anything else done there (a click, a selection: whether it changed something, nobody can tell), or three times anyway |
| `loop` | were going in circles between Plan, Billing and Security | three or more views, each seen at least twice, and at least nine visits among them |
| `dead-end` | opened Security but left right away | a view opened for the first time and left within `quickMs` (1.5 s) without doing anything there |
| `rereading` | read Refunds more than once | a `reread` on the same stay in its view, or two anyway (coming back to a tab re-reads its section; that alone is not re-reading) |
| `weighing` | looked at Starter and Team without choosing · weighed Starter and Team before choosing · looked at Starter and Team | two or more hover rests on options of one named group (desktop). "Before choosing" only for a choice in that group; when something else was changed after, neither is claimed |
| `drafts` | erased 2 drafts in Question | a draft erased more than once in the same field |

Every pattern lists its `support`: the point ids it rests on. The packet marks each point
with the patterns that cite it, so a model or a rule can rank by shape. The landing view is
never a dead end; a view left in no time at all is the page switching, not the person. The
story (`narrative()`) tells the three strongest shapes, never a re-read as a bare point, and
keeps the framing and the answers whatever the budget. A named block that holds sections
(`data-signal` on a panel) is a container: it gives them their context and is not a thing to
 click. A pointer resting on a tab it just clicked is not weighing anything.

In `explain()`, a run of the same kind is listed once: *"you looked at Venice and
Florence, pinned Rome"*. The list wording is `phrases["group:<kind>"]`, or derived from
the kind's own wording.

**Undone is gone.** `ip.retract(pin.id)`, or `ip.retract("pinned", { label, context, detail })`,
takes a point back when the user undoes the action, so the trail never claims something
that is no longer true. Without `detail` it is the latest one that fits. A point recorded
several times loses the latest, and stands where it was done before that; suggestions still on the table lose it too.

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
a field whose `autocomplete` has a `cc-*`, `current-password` or `new-password` among its words (also `billing cc-number`, in any case), `name` containing cardnum / card-num / card_num / cvv / cvc / ssn / secret. Text field content is
never read: only lengths and key *classes* (printable, Backspace/Delete, undo).
That holds for text areas, `contenteditable` blocks and ARIA text fields too, also when they are read only: their text
is never a name or a selection. Inside one, only a `data-signal` names a thing: an `aria-label`, an `alt` or a `title`
there may have been pasted. That goes for your own buttons there too: "Delete row" in a block editor needs a
`data-signal`. An ignored `<label>` gives no name; the field goes by its placeholder or `name`.

**`data-signal-value`** on a field or anywhere around it says its value is a choice, not a secret, and any field gives it
then: `set Seats to 3`, `set Birthday to 1961-07-09`, `set Search to knee braces`. A field that holds words (a text,
search, email or URL field, a text area, an ARIA text field) is read when it is committed (Enter, or left), never on each
key; without the mark it is `filled in Search`, as before. A password, a payment or an ignored field gives no value,
whatever marks it, also a password that its eye button turned into text, or a card field whose `autocomplete` was taken away later. Like `data-signal-ignore`, the mark holds through a web component.
`<label data-signal-value>Seats <input type="number"></label>`

Of a web component only the component itself is seen (its name, a click on it), never what is typed in it. Put
`data-signal-ignore` on the component or outside it: a mark inside one, around a `<slot>`, does not hold for what the
page puts in the slot. Nothing inside a frame is read.

**What only the page can know.** A name the page shows is read as a name, also when it repeats what somebody typed. Put
`data-signal-ignore` on these, or give them a `data-signal`:
- typed text that is copied into an `aria-label`, a heading, a button or a row of a list
- a suggestion that is clicked: "filled in City" hides the value, a click on the option says "clicked Lisbon"
- a search or a person in the address: `/search/knee-pain` is "opened Search › Knee pain". Use a query string, before or
  after the `#`: it is never read
- a secret that is a part of the path or stands alone after the `#`: `/reset/8TzkeY…`, `/#8TzkeY…`. Nothing tells it from
  a name. Take it out of the address before `intent()` runs (`history.replaceState`), and put none there later.
  `visit(label)` adds a name, the address is still told
- the `id` of an ignored heading, when the address names it before the heading is on the page: give it an `id` that says
  nothing
- a password that was shown before `intent()` ran, or by putting another element in its place: keep `current-password`,
  `new-password` or `data-signal-ignore` on what stays
- a page that is one large editor (`document.designMode = "on"`)
- the person's folders in the address of a desktop app with a scheme of its own (`my-app://c:/Users/maria/…`)

A page opened from the disk (`file:`, `content:`) has the person's folders for an address, so its path is never read: the
view is "Home", or the name after the `#`. Name your screens there with `visit(label)`.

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

`withdraw()` is for a suggestion that left without an answer: the product replaced it with
a better reading, or the person moved on. It is not a dismissal (nothing enters
`resolved[]`), and its id may be proposed again.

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

## What it does not know

It records what happened, never why. "You clicked Refunds" is true even when the cat did
it. The inference belongs to your rule engine or your model, and the library exists to make
that guess cheap to show, cheap to correct and cheap to ignore:

- the story is framed for the model as **hints, not instructions** ("some may be
  accidental; if unsure, ask one short question or offer one small next step, never both");
- the trail shows the premises, so the person can catch a false one;
- a dismissal can say **why** (`not-now`, `wrong`, `accidental`), and `accidental` removes
  the premise the suggestion was built on;
- the person's own words are a point of their own (`stated`) that outranks everything
  observed;
- confidence should scale with the cost of the guess: the library suggests, it never acts.

## Plugging a model

Send `narrative()` and `packet()` to any model; ask for `{ reading, confidence, step: { act,
basedOn } | null, ask }` (the demo's `engine.js` has the contract, `contract()`, and an
OpenAI-compatible adapter). Run what comes back through `sanitizeProposal(output, packet)`
before `propose()`: unknown `basedOn` ids are dropped, so `explain()` can only ever list what
actually happened, and a proposal citing nothing real gets the honest trail "this
suggestion did not use anything you did on this page". Hold the answer to your contract in
code as well as in the prompt: the demo's `normalizeAnswer()` reads any confidence it was not
offered as "low", drops a step its product cannot perform, and drops a reading or step whose
words are already in `packet.resolved` (settled before: never again). Measured on
2026-12-20, `glm-5.3-flash`: 6-7 answers of 20 a run named a step the product could not
perform, and an unsure model sent back the step the person had just dismissed in 3 of 3
such moments. For a classifier, `features()` gives
the counts (views, returns, shapes per kind, cues fired) without a single word of content.

## In Node

`createCore()` has no DOM: feed it `record()` / `addCue()` yourself and use the same
`packet()`, `prompt()`, `propose()`, `explain()`. the browser factory (`intent()` /
`createIntent()`) throws outside a browser.

## Tests

```
npm test          # the size README.md promises (minified + gzip), then node --test, the unit checks (the runner prints its count); no install (Node >= 20)
npm run e2e       # real headless Chrome through agent-browser
npm run size      # the footprint of src/: the source per file, and minified + gzip as an app ships it
```
