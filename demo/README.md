# intent demo: an account page that reads what you are doing

A small fictional product page ("Fern", a notes app: Plan, Billing, Security, Help) with
an assistant that reads the **shape** of what you do, not a scripted tour. No build step,
no hosting, nothing is canned: the page imports `../src/index.js` directly.

## Run it

```sh
python3 -m http.server 8000        # from the repository root
# http://localhost:8000/demo/
npm run e2e:demo                   # 47 checks in headless Chrome, desktop + iPhone 14, with a fake model endpoint
```

**With a real model, without touching a key:**

```sh
bash demo/try.sh                   # serves the demo on :8767 and a key proxy on :8769, prints the URL to open
```

The proxy (`scripts/model-proxy.py`, default upstream = the coding-plan endpoint this pi install uses, `https://api.z.ai/api/coding/paas/v4`) reads the key from `MODEL_KEY` or from this pi
installation's `~/.pi/agent/auth.json` (`zai.key`), attaches it server-side, and forwards to
any OpenAI-compatible upstream (`--upstream`, default z.ai). The page gets only the base URL
and model name, through the URL (`?base=…&model=…&use=1`), never the key. One call at a
time, at most one every 3 s, and a 30 s rest after any error (quota, rate limit, junk).

## The assistant's contract

- **No prompt box on the page.** The line to type exists only where it belongs: under a
  question the assistant asked, as "Something else…" on a reading, or behind the product's
  own **Ask Fern** button. Quiet means nothing on screen.

- **Quiet until the moment.** It speaks only when the library says so: a cue, off autopilot
  (you came back to something, paused, erased a draft), never while you type.
- **A guess, shown as one.** "Looks like you're weighing Pro monthly against annual."
  Thin evidence: **Yes / No**, one tap, and the next best guesses as chips if it is No.
  Strong evidence (a change you made, your own words): the next step comes at once.
- **It knows when to stop.** Two wrong guesses in a row and it stops guessing, says so, and
  puts the cursor in the line where you can just say it.
- **Your word beats the trail.** "Tell Fern what you need…" is always there. One line, and
  it outranks everything observed, a plugged-in model included; the trail of whatever
  follows is built on your words. Said again, it is
  heard again.
- **Why not?** Dismissing is one tap with a reason: not now, wrong, or **wasn't on
  purpose** (the premise leaves the story and the suggestion built on it goes).
- **Every step explains itself.** "How was this picked?" lists exactly the points the
  reading rests on, in the order they happened.
- **A plugged-in model is held to the same rules** (`engine.js`, `contract()` and
  `normalizeAnswer()`): its reading is a few words that finish "Looks like you're ..."; its
  step is one of the page's own steps, in the page's own words (the click does what the
  button says); what you settled before, it does not offer again, word for word. Unsure and
  with nothing to offer, it asks you its question, cursor in the line; unsure, it does not
  overrule a reading the page can explain.

## What to try

| Do | The library sees | The assistant |
|---|---|---|
| choose Pro, open Billing, come back to Plan | *went back to Plan after changing something there* | "weighing Pro monthly against annual" → the two options side by side (real numbers, a switch only if you want it) |
| read Refunds, go to another tab | read Refunds | a guess with Yes / No; **No** → other maybes as chips |
| say "No" twice | two wrong guesses | "Not reading this right. What do you need?" |
| type "I want to export my notes" | said "…" | the export step, trail = your words |
| rest on Starter, then Team | *looked at Starter and Team without choosing* | "comparing the plans" → the comparison; dismiss with "wasn't on purpose" and the rests leave |
| click Plan → Billing → Security twice | *going in circles between Plan, Billing and Security* | "Not finding it? What are you looking for?" |
| open Security and leave at once | *opened Security but left right away* | nothing: a wrong turn is not a goal |

## Plug a model

The developer inspector (right column on a desktop, folded under the page on a phone),
tab **Decision**: base URL, model, key of any OpenAI-compatible chat endpoint, "Use the
model". The key stays in this tab's memory and goes nowhere else. The page sends the
library's `narrative()` and `packet()` (shapes included) with a system prompt that is the
page's framing plus one contract (`engine.js` `contract()`): `{ reading, confidence, step: { act,
basedOn } | null, ask }`, at most 8 words, "high" or "low", unsure = the step for a yes and
the question for a no. Whatever comes back is held to it (`normalizeAnswer`): the step's words
are the page's, a step the page cannot perform is no step, and what the person settled before is
not offered again. What the model cites is kept
to ids that really exist (`sanitizeProposal`), so the trail can only list what happened. A
model citing made-up ids gets the honest empty trail; a model answering prose (or nothing)
makes the page fall back to the local engine and say so. The model never replaces what the
person said themselves: their statement keeps its reading and the step their words picked;
only when their words matched no step, and the model is sure and names a step that does
something, does that step follow their words. A local reading the model's answer replaced is
answered with that card: it does not come back at the next moment. Tab **What the library sees**: readiness,
the trail, the narrative, classifier features, the packet, raw counts.

## Files

- `index.html`: markup + styles. Sections and panels carry names so the library can say
  "read Refunds in Help" and "went back to Plan".
- `engine.js`: the local reading engine (shapes in, one decision out, runners-up) and the
  OpenAI-compatible adapter.
- `app.js`: product state and controls, the assistant's flow, the inspector, test hooks.
- `../test/browser/demo.sh`, `../test/browser/fake-model.py`: the browser test and its
  fake model.

## Design rules it keeps (D-0021, and the human's critique of 2026-12-15)

The user-facing side is the assistant: a reading, a step, and a trail on demand. No
telemetry, no timing, nothing that reads as surveillance. Timing lives in the cue system
and is read only through `shouldSuggest()`. Actions are hints, never instructions: the
library records what happened, not why, and the page says so every time it guesses.
