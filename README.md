# intent

**Zero-dep implicit prompt library for intent management.**

A product already receives a stream of what the user wants: where they went, what they
opened, chose, selected, started typing and erased. `intent` reads that stream on-device
and turns it into two things a model or rule engine can use:

1. a compact **context packet** (`packet()` / `prompt()`), so the product stops asking
   for what it already knows, and
2. the **audit trail behind a suggestion** (`explain()`), on demand, in plain words:
   *"How this was picked: you opened Pricing, read Refunds, and selected “refund
   policy”.*

It also tells the product *when* a suggestion is welcome (`shouldSuggest()`: off
autopilot, after a pause, a backtrack, an undo) and remembers rejections, so a dismissed
suggestion never comes back.

## Quick start

```js
import intent from "intent";            // also: import { createIntent } from "intent"

const ip = intent({ pointer: true });   // one per tab; starts reading right away

ip.on("cue", () => {
  if (!ip.shouldSuggest()) return;
  const s = ip.propose({ id: "refund-help", label: "Open a refund request" });
  show(s, ip.prompt());                 // the packet as one text line, for any model
});

howPicked.onclick = () => { howPicked.textContent = ip.explain(s); };
dismiss.onclick = () => ip.reject(s);
```

Nothing to install beyond the import: no dependencies, no build step, no network calls,
no storage. Everything lives in the tab's memory; `clear()` and `destroy()` are public.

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
  packet so the model does not offer them twice.
- **Small.** About 13.5 KB gzipped with the comments, zero dependencies.
- **Honest about the device.** `platform` is `desktop`, `touch` or `hybrid` once a pointer
  has shown itself; until then the device's own capability hint, or `unknown`.

## Install

Not published yet. Until it is, import `src/index.js` directly.

## Development

```
npm test          # node --test, no install step (Node >= 20)
npm run e2e       # real headless Chrome through agent-browser
npm run size      # bytes and gzip of src/
```

The full API is in [API.md](API.md); changes in [CHANGELOG.md](CHANGELOG.md).

## Status

v0.1: the library. Next: a demo page with the on-demand "How was this picked?" disclosure,
and an honest typed-only vs typed + packet eval. Companion to the blog post
"The interface is the prompt".
