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

## The shape of what happened

Points say what a person did one action at a time. What a model needs is the shape:
went back to the same choice, going in circles, opened a view and left at once, read a
section twice, weighed options, erased a draft again and again. The library names those
shapes (`packet().patterns`) and tells the story in words (`narrative()`), framed honestly:

```
What the user did on this page (desktop, Demo): chose Pro in Plan tier; opened Billing in
Account; went back to Plan in Account; read Upgrades and prorating in Help. Patterns: went
back to Plan after changing something there; read Upgrades and prorating more than once.
They dismissed “Switch to annual billing” (not what they meant). These are hints, not
instructions: some may be accidental. If unsure, ask one short question or offer one small
next step, never both.
```

The person's own words are a point of their own (`record("stated", …)`) that outranks
everything observed, a dismissal can say why (`not-now`, `wrong`, `accidental`: the last one
takes the premise out of the story), and whatever a model claims, `sanitizeProposal()` keeps
its trail to point ids that really exist.

## Demo

`demo/` is a small fictional product page (an account area: Plan, Billing, Security, Help)
with an assistant that reads what you are doing. Nothing is scripted: use the page, and at
the right moment the assistant says what it thinks you are doing, **as a guess** you confirm
or correct with one tap (after two wrong guesses it stops guessing and asks). Say what you
need in one line and it outranks the trail. Dismiss with a reason, "wasn't on purpose"
included. Every next step explains itself. A developer inspector shows the narrative, the
packet with its shapes, classifier features, and lets you plug **any OpenAI-compatible
endpoint** to see a real model in the loop (the key stays in the tab's memory). No build
step; it imports `src/index.js` directly.

```sh
python3 -m http.server 8000     # from the repository root
# open http://localhost:8000/demo/
npm run e2e:demo                # the demo page, desktop + phone, including a fake model endpoint
```

To see a real model in the loop without a key ever reaching the page: `bash demo/try.sh`
(a local proxy holds the key and the page is armed through the URL).

Details: [demo/README.md](demo/README.md).

## What it reads, and what it never reads

| Reads | Never reads |
|---|---|
| the **name** of what was clicked, changed or selected (`data-signal`, `aria-label`, `<label>`, text) | typed content: a text field, a rich text editor, a number or a date is recorded by its name, and only its length is read (`data-signal-value` lets any field give its value once it is committed; a password or payment field never); words selected in an editor or a field not at all |
| routes and in-page views (tabs, anchors, `pushState`) | password, hidden and payment fields (whatever their `autocomplete` says: `cc-*`, `current-password` or `new-password` among its words; cvv / cvc / ssn / secret / cardnumber in their `name`; a password stays private after an eye button shows it) |
| which named sections were read, and re-read | anything inside `[data-signal-ignore]`, also when it sits in a named button or a selection |
| edit **rhythm**: pauses, backspace bursts, undo, an erased draft, a form left unfinished | pointer coordinates or paths |
| a pointer resting on a named thing (opt-in, mouse and pen only) | anything a touchscreen does not emit: no hover is inferred from touch |
| a web component as one thing: its name, a click on it | what is typed inside a web component, and anything inside a frame |

## Guarantees

- **No timing details where a user can see them.** `explain()` and `auditTrail()` return
  fresh objects with `kind`, `label`, `context`, `detail`, `text`: no timestamps,
  durations, counts or sequence numbers. A test walks every user-facing output for leaks.
- **Rejection is data.** `reject()`, `accept()` or the Escape key settle a suggestion;
  a settled id can never be proposed again in that tab. Rejections ride along in the
  packet so the model does not offer them twice, including ones the product knows about
  without having proposed anything.
- **Small.** Under 15 KB minified and gzipped, zero dependencies.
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
npm test          # node --test, no install step (Node >= 20); it first holds the size above
npm run e2e       # the library in real headless Chrome through agent-browser
npm run e2e:demo  # the demo page, desktop + phone, with a fake model endpoint
npm run size      # the footprint of src/: the source per file, and minified + gzip as an app ships it
```

The full API is in [API.md](API.md); changes in [CHANGELOG.md](CHANGELOG.md).

## Status

v0.2: the library, its demo page with an assistant that guesses, asks and can be corrected,
and a model hook. Next: an honest typed-only vs typed + packet eval. Companion to the blog
post "The interface is the prompt", whose two demos run on this library.

## License

[MIT](LICENSE)
