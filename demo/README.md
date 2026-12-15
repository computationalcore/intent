# intent demo: an account page that knows what you already did

A small fictional product page ("Fern", a notes app: Plan, Billing, Security, Help) with
**no model and no hosting**. The library reads what the person does; a baked-in rule engine
in `app.js` (`RULES`, about 60 lines) turns `packet()` into **one suggestion at a time**;
every suggestion answers **"How was this picked?"** on demand from `explain()`. The
developer inspector on the side (or under the page on a phone) shows what the library sees,
live: `prompt()`, `packet()`, `readiness()`, `auditTrail()`, `stats()`.

It imports `../src/index.js` directly (the repository's own source, no build step). Embedded
elsewhere, vendor a copy of `src/` or import `@jbvsmo/intent` from npm; the page changes one
line.

## Run it

```sh
python3 -m http.server 8000        # from the repository root
# http://localhost:8000/demo/
npm run e2e:demo                   # 42 checks in headless Chrome, desktop 1440x900 + iPhone 14
```

## What to try

1. **The tour.** Choose **Pro**, open **Billing**, come back to **Plan**. A suggestion appears
   only on the last step: opening Billing was not the moment (no cue), coming back was (a
   backtrack). "How was this picked?" says: *you chose Pro in Plan tier, opened Billing in
   Account and went back to Plan in Account.* **Switch** does the thing; **×** or Esc
   dismisses it for good (the inspector's prompt shows `dismissed "..."`, so a model would
   not offer it twice).
2. **Reading is a point.** Help, read **Refunds** for a moment, then go to another tab: a
   refund request, prefilled with the plan and the last payment.
3. **Typing rhythm.** In Help, type a few words in **Question** and stop. Nothing while the
   keys flow (autopilot); after the pause, an offer to **attach what you already looked at**
   to the question, in plain words. Nothing typed ever reaches the packet: the inspector
   proves it while you type. Select the words "refund policy" instead: that is a point too.
4. **Undone is gone.** Billing: turn **Auto-renew** off (the offer is to export your notes
   before the plan ends), then on again: the suggestion built on it leaves, because the point
   is taken back (`retract`).
5. **Never read.** Type a card number into Payment method: no point, not even a key count.
6. **Inspector.** The readiness chips name the live cue; `prompt()` is the one line you
   would inject; **Reset** forgets everything, rejections included.

Hover rests ("looked at ...") need a mouse: on a phone nothing is inferred from touch.

## Design rules it keeps (D-0021)

- The user-facing side is the product card: a suggestion, and its trail **on demand**. No
  telemetry bar, no stream, no timing details, nothing that reads as surveillance.
- Timing lives in the cue system and is read only through `shouldSuggest()`: the page never
  shows a suggestion without a cue, and never while the person is typing.
- `explain()` lists exactly the points a rule drew on (`basedOn`), nothing more.
- The inspector is developer chrome: `data-signal-ignore`, like the suggestion's own buttons
  (their clicks are not intent about the task; `accept()` / `reject()` record the answer).
- Page defaults from the coordinating repo: coffee link in the footer, Cloudflare Web
  Analytics beacon (no cookies). Remove the beacon tag when embedding the page in one that
  already has it.

## Files

- `index.html`: markup + styles. Sections carry names (`h3`, `data-signal` on the panels) so
  the library can say "read Refunds in Help".
- `app.js`: product state and rendering, tabs, the rule engine, the suggestion UI, the
  inspector, test hooks (`window.__fern`).
- `../test/browser/demo.sh`: the browser test.
