# Changelog

## Unreleased

- **a draft deleted letter by letter is an erased draft**, as one deleted at once was. One the page takes away itself,
  as after sending, is none.
- **going back to an earlier radio is told.** Pro, Team, then Pro again was told as Pro, then Team: each radio
  remembered that it had been told once. The story ends on Pro now. One taken back with `retract()` can be made again too.
- **a choice made with a mouse or a finger is no longer held back.** A radio, a list, a checkbox, a switch or a file waited a
  third of a second, so Pro chosen on Plan was told as a change on Billing when Billing was opened within that time. It is told
  at once now, on the view where it was made. What is private has to be marked before it is used: such a choice is told by the
  time a page hides its field.
- **a list or radios gone through with the keyboard are one choice, the last,** however long an arrow key is held. That, a
  slider, a color, a number and a date still wait (`settleMs`), and the wait ends when they go on: Tab, Enter, Escape, a pointer, a
  sent form, a view. The same control with the same value twice in a row is still one choice.
- a `page` of your own in place of the built-in one now has to pass on `keyup` too.
- **`clear()` starts a story of its own.** A choice made just before it could still be told after it, and views, sections
  and fields from before counted as seen: the first visit to Billing was "went back to Billing".

## 0.6.0 (2027-01-01)

The story ends on what is true now: seven fixes from [PR #5](https://github.com/jbvsmo/intent/pull/5) by
@computationalcore, and one of ours on the same theme. One thing changes for code: a radio's point is named by its group.

- **with little room, `prompt()` keeps the later of two equal points,** and never a change without the one that undid it.
  On, then off, could be told as "turned Auto-renew on". With enough room nothing changes.
- **what the person said (`stated`) stays in `prompt()` before anything they did.** A change that a pattern rests on could
  take its place.
- **a full packet keeps the last state of a switch.** On, off, on, then off again could leave only "turned Auto-renew on".
- **"after changing something there" is said only when something was changed**: a choice, or a field filled in. After a
  click, a selection or an erased draft it is "went back to Plan after doing something there". The new wording is
  `phrases.reconsideringDid`. Only what was done on that view, and before they came back, counts.
- the points behind that shape (`support`, `evidence`, and the points marked with it) are the visits and the last two things
  done there. When neither is a change, and there was one, it takes the place of the first of the two.
- **undo never brings back what was already too old.** Taking back the second of two clicks left the first in the story,
  also when it was older than the window, and at the place of the second. A repeated point that the packet's cap had
  dropped lost every occurrence at once. It loses the latest now, like any other. A suggestion still on the table follows.
- **a draft erased in a field with a long name (over 48 letters) is counted as one**, no longer as a form left unfinished.
- **a radio choice is named by its group, like a select's**: "chose Pro in Plan tier" has `label` "Plan tier", not "Pro".
  Before, Starter and then Pro were two different things to the cap and to `prompt()`, so a full packet could keep "chose
  Starter" when the person last chose Pro. Another option of the same group is the same thing changed again (the first two
  rules). Code that reads a radio change's `label` gets the group now, and `retract("changed", …)` for a radio takes it.
  The clause and the `detail` are the same as before.
- the README promises under 15 KB minified and gzipped (14 before; this is 14.0).

## 0.5.2 (2026-12-30)

A privacy fix from [PR #4](https://github.com/jbvsmo/intent/pull/4) by @computationalcore: a card number and a shown
password stay private, however the field announces it, and also once it stops to.

- **a payment field keeps its value also when `autocomplete` says more than one word.** `billing cc-number`, `section-a
  shipping cc-exp` and `CC-Number` were read as plain fields: under `data-signal-value` the card number was told, and a
  list with `billing cc-exp-month` told its choice without any mark ("chose 04 in Month"). Now every word counts, in any case.
- **a password shown as text is still a password.** A field that was `type="password"` stays private after its eye button
  turned it into text, before or after somebody typed in it. So does a field with `current-password` or `new-password` in its
  `autocomplete`, whatever its `type`, and one that loses such a hint or a card's later.
- a field with `cardnumber`, `card-number` or `card_number` in its `name` is a payment field too, also without `autocomplete`.
- a choice that waits to settle is not told when its field is private by then.

## 0.5.1 (2026-12-26)

One change, on his word ("any non-password field can opt in"): **any field can give its value under `data-signal-value`**,
not only a number, a date or a pick. A text, search, email or URL field, a text area, an ARIA text field: "set Search to
knee braces", read when the field is committed (Enter, or left), never on each key; without the mark it is "filled in
Search", as before. A password, a payment or an ignored field gives no value whatever marks it (`controlOf` checks
`isIgnored` first), and the mark now reaches through a web component, as `data-signal-ignore` does. Unit 128, smoke 42,
demo 58.

## 0.5.0 (2026-12-26)

A release with a breaking edge: what a person writes, and what the product marks private, stay out of the story in
every place a page can hold them. Found and fixed in [PR #2](https://github.com/jbvsmo/intent/pull/2) by
@computationalcore (25 commits, the first outside reading of the DOM layer). Three things change for code: a number,
a date or a time gives its value only under `data-signal-value`; a button inside an editor needs a `data-signal` to
be named; a `<select>` without a label is not recorded. The rest closes leaks nobody had to opt into.

- **what a person writes in an editor is never read as a name, a section or a selection** (a text area, a `contenteditable`
  block, `role="textbox"` / `"searchbox"` / `"spinbutton"`, read only or not). Before, an editor without a name was named
  by its text, so a click or a resting pointer recorded the draft, and selecting one's own words recorded them. An unnamed
  text area now takes its `placeholder`.
- **inside an editor only a `data-signal` names a thing.** A link, a picture or a to-do box in a text was named by its
  words, its `alt` or its `title`. Your own buttons in an editor need a `data-signal` now too.
- **an ignored part stays ignored inside something that is read**: its text is left out of the name of the button, label,
  legend, heading or section around it, so is a picture in it, and a selection that touches it is not recorded. A
  `<label>` that is ignored itself no longer names its field.
- **a number, a date or a time is recorded as filled in, no longer with its value** ("filled in Birthday", before "set
  Birthday to 1961-07-09"). Where the value is no secret, `data-signal-value` on the field or around it brings it back:
  "set Seats to 3". Sliders and color fields are unchanged. Without the mark the point is `filled`, with weight 2 and no
  `detail` (before: `changed`, weight 4), so code that looks for `changed` needs it. Typing in such a field now counts as
  typing: it can give the `hesitation` and `correction` cues, it holds suggestions back while it goes on, and `counters`
  counts its keys.
- "was not on purpose" works with the suggestion's id as well as its handle, and takes every occurrence of its points
  out of the story, not one. `retract` fires once for each of them.
- `retract(kind, fields)` finds the choice by its `detail`; without one it takes the latest that fits (before: the
  first, so undoing "Starter" could remove "Pro"). Long selections and statements are found too.
- "weighed Starter and Team before choosing" is said only when the change was in that group. When something else was
  changed after, it is "looked at Starter and Team", no longer "without choosing": nobody can tell. The new wording is `phrases.weighingOther`.
- `stop()` also drops what was still waiting to be recorded. Sections that left the page are let go, so a page that stays
  open all day keeps seeing new ones (before: none after the first 200). `maxSections` now means "at the same time".
- a field with suggestions (`<input role="combobox">`) is "filled in City", or "chose Lisbon in City" under
  `data-signal-value` (before: "chose  in City", with nothing in the gap). A choice without a value is not recorded.
- a `data-signal-ignore` or an editor role on a web component also holds for a selection a script makes inside it, also
  when all of the component is selected.
- a list (`<select>`) without a label is no longer named by all its options; it goes by its `title` or `name`, or by the
  named block around it, and is not recorded without any of them. A label with nothing to read leads on to the placeholder.
- emptying a number, a date or a time to correct it is not "started and erased a draft".
- text selected inside a plain field is left out by the field itself, not only because browsers happen to call that
  selection collapsed (they all do today). Every part of a selection is checked, not the first.
- **a page opened from the disk no longer tells the person's folders.** On a `file:` address (a double click, a desktop
  app) or a `content:` one (a phone's file manager) the route was the path on the disk, so the story for a model could begin with "opened Users › Maria lopes ›
  Private". It is "Home" now, or the name after the `#`. `visit(label)` names a screen there. The path of an
  address on the web is named as before, without the values in it.
- **a form inside an ignored part keeps its name to itself**, also when a field outside belongs to it (`form="…"`): a form
  left half filled is then "started a form and left it unfinished", without the name.
- **what an address marks as a value is never read, also after the `#`.** `#/search?q=knee-pain` was "opened Search?q=knee
  pain", and a sign-in that came back with `#access_token=…` told the token. Now it is "Search", and "Home". The same for
  what follows a `;` (`/cart;jsessionid=…` is "Cart"), for a part of the path with a `=` in it, and for all of these when
  they are encoded (`%3F`, `%3D`). A plain part of the path is still a name: `/search/knee-pain`.
  After the `#`, all that follows a `;` or `?` goes. A `=` before them takes the whole part with it, up to a second `#`.
- a link to a heading in an ignored part or in an editor no longer tells it through its `id` (`#divorce-papers`,
  `#diagn%C3%B3stico`, `#/faq#divorce-papers`), once the heading is on the page. A known limit: an `id` that itself
  holds a `#` can still be told, as in `#loan-#2?next=/home`.
- **Size.** The privacy work costs 1.1 KB minified and gzipped: 13.2 KB (35.2 KB minified), so the README says under
  14 KB, and `npm test` holds it (PR #3). The source as shipped is 78.3 KB (24.4 KB gzipped). Verified on the release
  commit: unit 126, smoke 39, demo 58.

## 0.4.1 (2026-12-24)

A patch release for a bug found by the first outside reader of the code and fixed in
[PR #1](https://github.com/jbvsmo/intent/pull/1) by @computationalcore: undoing one action could take a reason
away from other suggestions. The demo's work since 0.4.0 (in the repository, not in the package) rides along: one
line of its model contract, measured and closed.

- Undoing an action the packet had already dropped no longer takes a reason away from other suggestions. Suggestions
  already answered keep their trail, a live one loses the undone point from `basedOn` too, and `accidental` takes back
  every premise.
- demo: **one look with nothing said is a question, not a step** (one line in the contract, `contract()` in
  `demo/engine.js`): "When they only opened and looked, once each, and said nothing that states what they
  want, there is no guess to confirm: 'low', 'step': null, and one short question", which the page asks.
  Measured on the eval's four thin moments, where the model asked from the typed line alone (3.8 of 4) and
  offered a step once it also had the trail (1 to 3 of 4): now 4 of 4 in 3 of 3 runs on `glm-5.3-flash`
  (3 runs before: 3, 3, 2) and 3 of 4 and 4 of 4 in 2 runs on `glm-5.3`. On `glm-5.3-flash` the ambiguous,
  answered and restraint counts did not fall in any run; on `glm-5.3` restraint was 19 once (a question
  that is a menu) and sufficient 3 of 4 in three of the four runs, where the runs before the line had 20,
  20 and 3 of 3, 3 of 3. The handoff's first line, "`packet.patterns` is empty and they said nothing that
  states what they want", was measured first and moved nothing (thin 3, 3, 2): the model reads one section
  as enough for a guess, and three ambiguous moments have no pattern either.
- demo: **the line lost its first sentence** (2026-12-23). It first read "A guess needs something behind
  it: a pattern in `packet.patterns`, something they chose or changed, a return to something they read, or
  their words. ..." (the same thin counts: 4 of 4 three times and 3 of 4 twice). On the live page that
  sentence was read as licence to be sure whenever a change sits behind the reading. In 15 runs: after
  "chose Pro, looked at Billing, came back" the sure step was `plans` 8 times (`compare` 11 of 12 on the
  contract before the line); after "turned auto-renew off" a sure model replaced the page's "ending the
  subscription" with a restatement of the change ("turning off auto-renewal on their plan", the `plans`
  step) 3 times, 0 of 12 before. A control on the old contract in the same hour: compare 3 of 3, kept 3
  of 3. Without the sentence, on the second of those moments the model sends the same reading with "low"
  nine times of nine, so the page keeps its own; on the first it is sure four times, each with `compare`:
  `plans` 0 of 9, overruled 0 of 9. The eval did not move: `glm-5.3-flash` thin 4, 4, 4, restraint 20
  three times, goal typed + packet 14, 16, 15 (packet minus typed +1, +4, +2); `glm-5.3` thin 3, 4 (with
  the sentence 3, 3). On the live page the model's own question, per 48 moments: 4 before the line, 10.4
  with it, 8 with this one (12 of 72; a difference from 10.4 that 9 runs cannot establish; with the
  sentence the questions came on moments 3 and 6: a read then a dead end, and rests without a choice).
  Raw files: `eval/results/raw-*-20261222-thin{A,B}-run*.json`, `raw-*-20261223-thinC-run*.json`.
- demo: **the line stays without its first sentence** (2026-12-24). Level with the full line, 15 live runs each, the model asks
  less without the sentence: its own question 19 of 120 against 26 of 120 (7.6 against 10.4 per 48 moments, z 1.16); on
  moments 3 and 6 together 9 of 30 against 14 of 30 (moment 3 level, 6 and 6; the gap is moment 6: 3 against 8). The one
  try the handoff allowed was made and measured, then taken back out: the sentence back in the contract, and the page
  holding the contract's first rule in code (a reading whose every word but function words is a word of a change or a
  choice in the trail is no reading; kept, with its tests, as `restatement-rule.patch` in `~/hustle/projects/intent/eval/`).
  Eval, `glm-5.3-flash`, 3 runs: thin 4, 4, 4, goal typed + packet 14, 15, 15 (packet minus typed +1, +2, +3), restraint
  19 once (typed arm, r1: a question that is a menu and names the dismissed step); the rule dropped no answer in any of
  the 29 raw files. Live, 9 runs: after "turned auto-renew off" the page's reading was kept 9 of 9 (the rule held one
  sure restatement, "turning off auto-renewal for Pro"), the model's own question 16 of 72 (10.7 per 48), and after
  "chose Pro, looked at Billing, came back" the sure step was `plans` 5 of 9 (compare 3, kept 1) where the keep rule
  asked for 8 of 9. Those readings are readings ("upgrading to the Pro plan", "comparing plans after choosing Pro",
  "deciding whether to switch to Pro"), not the choice said over again, and the act does not follow the words
  ("comparing plans before switching to Pro" had `compare` in one run and `plans` in another): which step a person wants
  there is the open call on a1. So neither the sentence nor the rule is in the tree. Raw files:
  `eval/results/raw-glm-5.3-flash-20261224-thinD-run{1,2,3}.json` (contract `46bf42e48e0d`, the full line).
- eval: a raw file's `meta` carries `contract`, the first 12 hex of the sha256 of the contract the run
  read, so a run says which line of `demo/engine.js` produced it (before the line: `481b83228555`; with
  its first sentence: `46bf42e48e0d`; now: `24867a0fd31e`).
- **The README's size is the size an app ships** (2026-12-26). "Small" said about 15 KB gzipped with the
  comments, a number from 0.2.0 (0.4.1 is 21.8). [PR #3](https://github.com/jbvsmo/intent/pull/3) by
  @computationalcore made `npm test` hold the promise ("under 30 KB", measured on the source); it now measures
  what a bundler delivers: `scripts/size.mjs` bundles and minifies `src/index.js` (esbuild 0.28.2, pinned, kept
  in `~/.cache/intent/`, not a dependency; `ESBUILD=path` or a local install is used instead) and gzips the
  result: 32.6 KB minified, **12.1 KB gzipped**, so the README says under 13. Measured for comparison, not held:
  terser 11.4 KB, brotli 11.0 KB, the source without its comments 14.8 KB gzipped (the comments are 7.0 KB of
  the 21.8). Cutting every opt-in collector and the diagnostics (`pointer`, `counters`, `stats()`, `features()`,
  `formatPrompt()`) together would save 0.7 KB: the rest is the code.

## 0.4.0 (2026-12-21)

The library can take a suggestion back (`withdraw()`), keeps what a shape rests on when the packet is full, and its
docs say how to hold a model's answer to a contract in code. The demo page (in the repository, not in the package)
gets one contract with a model and page rules that keep the person's word above it; measured against the real model
and in an eval on three models (`glm-5.3-flash`, `glm-5.3`, `glm-4.7`).

- demo: **the contract with a model is one text, and the page holds every answer to it** (`contract()` and
  `normalizeAnswer()` in `demo/engine.js`; `eval/run.mjs` sends the same contract). The reading is a few words that
  finish the page's own sentence, "Looks like you're ..." (at most 8); confidence is exactly "high" or "low"; unsure,
  the reading is shown as a guess to confirm, and the answer carries the step for a yes and the question for a no; a
  step is one of the product's acts (`STEP_ACTS`) and **the words on the button are the product's** (`productStep()`:
  the click does what the button says; before, a model's "Compare Pro with current plan before confirming" opened the
  monthly/annual table). Whatever the model makes of it: a confidence the contract does not offer reads as low
  ("medium" in 14 of 67 answers on 2026-12-19); a step the product cannot perform is no step, never a button that does
  nothing (6-7 of 20 answers a run under the old contract); a sure answer's question is dropped; and **a reading or
  step the person already settled, by its words, is not offered again** (the model was told, and did not always keep
  it: unsure, it sent the step the person had dismissed in 3 of 3 such moments).
- demo: **an unsure model asks.** With nothing to offer and a question, the page asks that question, cursor in the
  line. Before, the question stayed in the inspector and a vague reading was the guess (15 of 23 answers on
  2026-12-19 were of this kind). When the assistant stops guessing (two wrong answers), it asks the model's question
  for that moment when there is one, else its own.
- demo: **an unsure model does not overrule a reading the page can explain** (a change behind it, a step to take):
  the reading and its step stay, and the model's question is kept for when the assistant asks. Measured 2026-12-19:
  the engine's best reading ("ending the subscription", after Auto-renew was turned off) was replaced by an unsure
  one in 3 of 3 runs.
- demo: the story sent to a model ends with the page's own framing (`phrases.tail`): unsure, the reading is shown as
  a guess; send the step that follows if it is right, and one short question for if it is wrong. The library's
  default tail ("ask one short question or offer one small next step, never both") is unchanged.
- eval: the scorer judges what the page would make of each answer (`normalizeAnswer`, in both arms) and prints the
  shape of the answers (reading length, confidences sent, a step with a question, steps by act, what the adapter had
  to change). `one` now faults only a sure answer that carries a question. New `eval/compare.mjs`: several runs side
  by side, because one run of 20 moments moves by several answers from run to run at temperature 0.
- `test/browser/check-summary.py`: several runs of the live check side by side, counted (form on the page,
  confidence, words, acts, what the adapter changed).
- `test/browser/fake-model.py`: `fake-none`, a sure answer whose step is no act the product performs; `fake-bogus` is
  a real act citing only made-up ids.
- `test/browser/demo.sh`: 58 checks (was 47): the step's words are the product's, a step the product cannot perform,
  the unsure model (its question asked; a guess with the step for a yes and the question for a no), a step dismissed
  before, the page surer than the model, a reading settled before that comes back word for word (with the page's
  reading on the table, and with nothing on it). Section 10 now starts from a fresh story: its reset click was on a button in
  a hidden inspector tab, so it ran on a tab that had dismissed the very readings the fake model answers with.
- demo: **their words outrank the model, in the page.** A statement keeps its reading and the step their
  words picked, whatever the model answers (`modelVerdict()` in `demo/engine.js`: agree / keep / step /
  revise). Before, `applyModel()` replaced a `stated` reading with the model's guess as soon as the
  answer landed (with the model at about 3 s, that was every statement; measured 2026-12-19: the
  statement "I want to lower the bill but keep my notes" became "trying to lower the bill by weighing
  Starter vs Team"). The model's reading and question stay out and are shown in the inspector. One
  thing it may add: when their words matched no step of the product and the model is sure and names a
  step that does something, that step follows their words (the reading stays theirs).
- demo: a local reading the model's answer replaced is answered with that card (confirmed, dismissed,
  any reason): it never comes back at the tab. Before it was only withdrawn, so the engine offered it
  again at every later moment that had nothing newer.
- demo: `model: empty answer` is its own error (HTTP 200 with no content, seen once in 11 calls on
  z.ai), apart from `no JSON reading in the answer` (prose). Same fallback: the local reading, a 30 s rest.
- `test/browser/model-check.sh` measures each flow at its own trigger: the first cue of a flow opens a
  moment of its own (a card that is up swallows what follows), so the steps before a trigger are let by
  unmeasured (`pass`) and the trigger finds a quiet page (`calm`: no cue live). Before, moments 4, 5
  and 7 were captured at an earlier click of their own flow. It prints the reading's word count.
- `test/browser/fake-model.py`: `fake-step`, a sure answer whose step does something.
- demo: **a statement said again, word for word, is heard again.** The library merges identical words into one point
  (same id); the page had marked that point as already read after its first reading, so a repeat went nowhere: the text
  vanished, a model call was made, nothing was offered and the line stayed open. Saying it again marks it unread.
- demo: **a model's answer lands unless a newer call was made.** With nothing on the table (the engine had no
  reading), every point under the same live cue opens a newer moment, and a newer moment gets no call while the line is
  busy; the answer in flight used to be discarded for belonging to an older moment, so nothing landed at all (live check
  2026-12-19: 3 of 3 such moments). It is an answer for that cue all the same: it lands. Over a newer call it is still late.
- `test/browser/demo.sh`: 47 checks (was 40): the reading a model's answer replaced, their words against a model
  (kept, a step added, nothing added), a statement said again, and the answer in flight (lands / late). That block runs last and through the page's own
  handlers (the form's submit, the library's Esc, the button's click): placed before sections 11-13, agent-browser 0.43.0's
  real keys and clicks stopped reaching the page after it in 4 of 5 full runs on 2026-12-19 (a fresh page with the same
  steps stays fine; cause not found), and the checks that need real input come first. The real keys and clicks for the
  same paths are in sections 5-10.
- demo: a model's reading now takes the moment whenever the library allowed one and the person
  has not answered yet: when the local engine had nothing (its reading opens the moment), when
  the engine only had a question (the question steps aside), and never after a dismissal, a
  confirmation or a newer cue (`ui.answered` replaces "a card is up" as the test). Before, the
  model could only speak where the local engine had already spoken.
- demo: the model called never again after a first failure in a tab (the rest after an error was
  compared with the time since the last call instead of with the clock); Reset now also ends that
  rest. The local engine no longer offers "weighing Starter monthly against annual" (the free plan
  was compared by display name).
- demo: `test/browser/demo.sh` takes `PORT=` / `MPORT=` so it runs next to the live demo.
- `test/browser/model-check.sh` waits for each moment's own model call (the local reading shows
  at once since 0.3.0, so the old check printed the local engine and dismissed the card before
  the model could answer) and prints what the model was sent and what it did.
- eval: `--no-thinking` (z.ai), `--retries N`, and the raw file is written after every answer, so
  a run cut short keeps what it got.
- `withdraw(ref)`: a live proposal taken off the table without an answer (the product replaced it
  with a better reading, or the person moved on) leaves the story with no outcome, never "they
  dismissed it", and its id may be proposed again. A settled proposal stays as it is.
- Relevance rule tightened: what a shape rests on still comes back into a full packet, but only by
  displacing a light fact (a navigation, a reading, a click: weight 3 or less), never a change, a
  selection or the person's own words, whatever the returning point weighs. What the cap keeps out
  is still told through `packet().patterns[].evidence`.
- demo: the reading and the step a model's answer replaces are withdrawn, not dismissed, so the
  story no longer says "They dismissed X" for a reading the person never answered. Same when they
  type instead, when the card goes quiet and when the engine asks instead.
- demo: the local engine offers a reading **never put on the table** before one already offered and
  left unanswered (a model's reading replaced it); otherwise its order stands. Before, a replaced reading
  came back at every moment that still held its old shape.
- model answers are requested streamed and read as `data:` chunks or as one JSON body
  (`readCompletion(response)` in `demo/engine.js`, used by the eval too).
- demo: `nothink=1` in the URL, or the *No thinking* box in the inspector, asks a reasoning model behind a
  key proxy for the answer only (`noThinking: true`): the page cannot see z.ai behind the proxy, and
  thinking cost 12–36 s per reading against ~3 s without. `demo/try.sh` arms the page with it and no
  longer waits 170 s by default (the page's own 45 s cap).
- `scripts/model-proxy.py` connects IPv4 first: this box resolves `api.z.ai` to IPv6 addresses it
  cannot reach, and trying each in turn until the timeout was the minutes every call seemed to
  take. Default `--timeout` is 60 s; the upstream's content type travels with the body.
- `test/browser/model-check.sh` prints each moment's record base64-encoded (the eval output lost
  the backslashes of the raw answer).

## 0.3.0 (2026-12-16)

The stream becomes a story a model can read, framed honestly, with the person able to answer back.

- **Patterns: the shape of what happened.** `packet().patterns` and `patterns()` name the
  shapes actions make in neutral words (`reconsidering`, `loop`, `dead-end`, `rereading`,
  `weighing`, `drafts`) with the point ids each rests on; the packet marks every point with
  the shapes that cite it. `features()` gives the counts a classifier wants (views, returns,
  shapes per kind, cues fired), never content.
- **`narrative()`**: the story in words for a model (points, then Patterns, then the answers
  given, then the framing); `prompt()` is the same within the budget, dropping light points
  before shapes.
- **Honest framing.** The prompt no longer says "take these as given; do not ask about them
  again". It says these are hints, not instructions, some may be accidental, and to ask one
  short question or offer one small next step when unsure.
- **Relevance rule.** What a shape rests on stays in the packet even when the cap would
  evict it (two hover rests that form "weighing" displace the least telling point no shape
  cites); `retract()` reaches such points too.
- **`stated` kind**: the person's own words (given on purpose) as a point that outranks
  everything observed and leads `explain()`.
- **Reasons.** `reject(ref, "not-now" | "wrong" | "accidental")` with canonical wording;
  `accidental` also retracts the suggestion's premises. `REASONS`.
- **`sanitizeProposal(output, packet)`**: what a model hands back, kept to ids that exist,
  so a model can never invent a trail.
- **`reread` kind**: a section read again is its own fact ("read Refunds again", weight 1),
  no longer a `revisited` ("went back to Refunds"): a route revisited and a section re-read
  were indistinguishable before. Shapes read it cleanly: `rereading` fires on the same stay
  in the view or twice anyway; `reconsidering` without a change needs three returns; `loop`
  needs nine visits among three views.
- The story keeps the framing and the answers whatever the budget (they were being clipped
  on long pages), tells at most three shapes, and never lists a re-read as a bare point.
- A named block that holds sections (`data-signal` on a panel) is a container, not a click
  target: clicking a checkbox inside the Billing panel no longer records "clicked Billing".
- A pointer resting on what it just clicked is not a hover rest ("looked at Plan", "looked
  at Ask Fern").
- `packet().patterns[].evidence`: a shape's support as public points, also when the cap
  keeps them out of `points[]`. A supported point re-enters the packet only by displacing a
  light, uncited fact (never a change, a selection, a navigation).
- **Demo**: no prompt box on the page (the line appears under a question, as "Something
  else…" on a reading, or behind the product's Ask button); URL-armed model config
  (`?base=&model=&use=1`, never a key); one model call at a time, 3 s apart, 30 s rest after
  an error; `demo/try.sh` serves the demo plus a key-holding proxy (`scripts/model-proxy.py`);
  `test/browser/model-check.sh` runs the flows against a real endpoint and prints every
  decision and the narrative it received.
- Sections inside `[data-signal-ignore]` are no longer watched for reading (the demo's own
  assistant card was being "read").
- **Demo rebuilt**: an assistant that shows its reading as a guess (confirm / correct with
  one tap, alternatives as chips), stops guessing after two wrong guesses, takes the
  person's words in one line, records dismissal reasons, and runs a local shape engine or
  any OpenAI-compatible endpoint (key in memory only). `npm run e2e:demo`: 32 checks incl.
  a fake model endpoint. Tests: 83 unit + 33 + 32.

## 0.2.2 (2026-12-15)

- **`visit(label, context?)`** on the browser instance: declare the view that is open when the
  page loads (a tab selected by default), or one your own code switched to, so that a later
  click on it counts as going back (`revisited` + the `backtrack` cue). Found while building
  the demo page: its landing tab never counted as "come back".
- **Counters skip ignored fields.** Keys typed into password, payment or `data-signal-ignore`
  fields are no longer counted: a key count is a length. (Points and cues already ignored them.)
- **Demo page** in `demo/`: a fictional account page driven by the library. A baked-in rule
  engine turns `packet()` into one suggestion at a time, offered only when `shouldSuggest()`
  says so; each has the on-demand "How was this picked?" trail; a developer inspector shows
  `prompt()`, `packet()`, `readiness()`, `auditTrail()` and `stats()` live. Exercises `retract`,
  Esc, ignored fields and `visit()`. `npm run e2e:demo`: 42 checks, desktop + phone.
  Not part of the npm tarball (it imports `src/` from the repository).

## 0.2.1 (2026-12-14)

- **`retract(pointId | kind, fields)`**: an undone action leaves the trail (unpinned a
  city, unticked a box); a point recorded several times loses one. Suggestions still on
  the table lose it too. New `retract` event.
- **Choice groups:** a radio inside an ARIA `radiogroup` (or a `fieldset` legend) reads
  "chose comfort in budget"; a bare one stays "chose Annual". Buttons marked
  `role="radio"` / `role="checkbox"` are read like native controls.
- **Raw counts only inside text fields:** space-to-scroll and shortcuts outside an input
  are no longer "keys typed".
- First version the blog demos run on. 64 unit + 33 real-browser checks.

## 0.2.0 (2026-12-14)

First release on npm as `@jbvsmo/intent` (MIT).

- **Your own kinds:** `kinds: { pinned: { phrase, weight, context, group } }` registers
  the product's vocabulary (pins, exclusions, places explored) and `record()` accepts it
  like any built-in.
- **Standalone rejections:** `reject({ id, label }, reason)` records a negative the
  product knows about without a prior proposal; that id stays off the table.
- **Live refresh:** proposing a live id again updates its label and basis (a plan that
  changes as the user acts stays explainable).
- **Listed runs in `explain()`:** "you looked at Venice and Florence" instead of
  "you looked at Venice, looked at Florence"; the list wording follows each kind's own.
- **Raw counts (opt-in):** `counters: true` + `stats()` (`pointer`, `click`, `scroll`,
  `key`, `delete`, `total`, `last`) and `on("count")`, for diagnostics and demos; never
  part of the packet or any trail.
- SVG targets (`data-signal` on map dots and groups) verified.
- Package `@jbvsmo/intent`, MIT license, `publishConfig.access: public`; tests 61 unit +
  33 real-browser.

## 0.1.0

First cut, 2026-12-14. Zero dependencies, browser ESM, Node >= 20 for the tests.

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
