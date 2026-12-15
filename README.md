# @jbvsmo/intent

**Zero-dep implicit prompt library for intent management.**

A product already receives a stream of what the user wants: where they went, what they
opened, chose, selected, started typing and erased. `intent` reads that stream on-device
and turns it into two things a model or rule engine can use:

1. a compact **context packet** (`packet()` / `prompt()`), so the product stops asking
   for what it already knows, and
2. the **audit trail behind a suggestion** (`explain()`), on demand, in plain words:
   *"How this was picked: you opened Pricing, read Refunds and selected “refund policy”.*

It also tells the product *when* a suggestion is welcome (`shouldSuggest()`: off
autopilot, after a pause, a backtrack, an undo) and remembers rejections, so a dismissed
suggestion never comes back.

## Quick start

```js
import intent from "@jbvsmo/intent";   // also: import { createIntent } from "@jbvsmo/intent"

const ip = intent({ pointer: true });  // one per tab; starts reading right away

ip.on("cue", () => {
  if (!ip.shouldSuggest()) return;
  const s = ip.propose({ id: "refund-help", label: "Open a refund request" });
  show(s, ip.prompt());                // the packet as one text line, for any model
});

howPicked.onclick = () => { howPicked.textContent = ip.explain(s); };
dismiss.onclick = () => ip.reject(s);
```

Nothing to install beyond the import: no dependencies, no build step, no network calls,
no storage. Everything lives in the tab's memory; `clear()` and `destroy()` are public.

Your product's own signals fit the same vocabulary:

```js
const ip = intent({
  kinds: {
    pinned:   { phrase: "pinned {label}",     weight: 4, context: true },  // "pinned Venice and Florence in Italy"
    ruledOut: { phrase: "ruled out {label}",  weight: 4 },
    explored: { weight: 2 },                                               // the bare label
  },
});
const pin = ip.record("pinned", { label: "Venice", context: "Italy" });
ip.record("explored", { label: "the Alps" });
ip.reject({ id: "city:porto", label: "Porto" }, "ruled out");  // a negative the product knows about
const plan = ip.propose({ id: "plan", label: "Venice, Florence", basedOn: [pin.id] });
// ...the user pins another city: the same id, proposed again, is refreshed in place
```

## Demo

`demo/` is a small fictional product page (an account area: Plan, Billing, Security, Help)
driven by the library, with no model and no hosting: a baked-in rule engine turns `packet()`
into one suggestion at a time, offered only when `shouldSuggest()` says the moment is
welcome, and every suggestion answers "How was this picked?" from `explain()`. A developer
inspector shows `prompt()`, `packet()` and the trail live. No build step; it imports
`src/index.js` directly.

```sh
python3 -m http.server 8000     # from the repository root
# open http://localhost:8000/demo/ and try: choose Pro, open Billing, come back to Plan
```

Details and the other things to try: [demo/README.md](demo/README.md).

## What it reads, and what it never reads

| Reads | Never reads |
|---|---|
| the **name** of what was clicked, changed or selected (`data-signal`, `aria-label`, `<label>`, text) | typed content: a text field is recorded by its name and length only |
| routes and in-page views (tabs, anchors, `pushState`) | password, hidden and payment fields (`autocomplete="cc-*"`, cvv / cvc / ssn / secret) |
| which named sections were read, and re-read | anything inside `[data-signal-ignore]` |
| edit **rhythm**: pauses, backspace bursts, undo, an erased draft, a form left unfinished | pointer coordinates or paths |
| a pointer resting on a named thing (opt-in, mouse and pen only) | anything a touchscreen does not emit: no hover is inferred from touch |

## Guarantees

- **No timing details where a user can see them.** `explain()` and `auditTrail()` return
  fresh objects with `kind`, `label`, `context`, `detail`, `text`: no timestamps,
  durations, counts or sequence numbers. A test walks every user-facing output for leaks.
- **Rejection is data.** `reject()`, `accept()` or the Escape key settle a suggestion;
  a settled id can never be proposed again in that tab. Rejections ride along in the
  packet so the model does not offer them twice, including ones the product knows about
  without having proposed anything.
- **Small.** About 15 KB gzipped with the comments, zero dependencies.
- **Honest about the device.** `platform` is `desktop`, `touch` or `hybrid` once a pointer
  has shown itself; until then the device's own capability hint, or `unknown`.

## Install

```sh
npm install @jbvsmo/intent
```

ESM, no dependencies, no build step. Or import `src/index.js` directly from a copy of the
repository.

## Development

```
npm test          # node --test, no install step (Node >= 20)
npm run e2e       # the library in real headless Chrome through agent-browser
npm run e2e:demo  # the demo page, desktop + phone
npm run size      # bytes and gzip of src/
```

The full API is in [API.md](API.md); changes in [CHANGELOG.md](CHANGELOG.md).

## Status

v0.2: the library, and a demo page (`demo/`) with the on-demand "How was this picked?"
disclosure and a developer inspector. Next: an honest typed-only vs typed + packet eval.
Companion to the blog post "The interface is the prompt", whose two demos run on this
library.

## License

[MIT](LICENSE)
