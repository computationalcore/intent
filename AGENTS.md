# AGENTS.md — working in the intent repo

`intent` is a zero-dependency browser library: what the user already did on a page
becomes prompt context (`packet()` / `prompt()`) and an on-demand, plain-language audit
trail of how a suggestion was picked (`explain()`). Design rules and the API: README.md,
API.md. Human owner: jbvsmo.

## Where the coordination lives

This repo holds the library only. Tasks, the decision queue, session logs and the
project front live in `~/hustle` (read its AGENTS.md first): project front
`projects/intent/README.md`, umbrella task T-0050, slices T-0052 (demo page) and
T-0053 (eval + preview). Leave handoff notes in those hustle task files and append to
this repo's CHANGELOG.md.

## Rules

1. **Never push, never publish, never create a release** without the human's explicit go
   given in that session. `origin` is `git@github.com:jbvsmo/intent.git` (public, empty,
   created by the human 2026-12-14, default branch `main` on GitHub's side; this repo's
   branch is `master`). `package.json` stays `"private": true` until that go. The npm
   name `intent` is taken (a 0.0.1 placeholder as of 2026-12-14): publishing needs a
   scope (`@jbvsmo/intent`) or another name, the human's call. No license is chosen yet.
2. **Zero runtime dependencies, no build step.** Node's built-in test runner only. The
   browser is not bundled: `src/` is shipped as is (ESM).
3. **D-0021 rules (they override everything else):** the user-facing trail carries
   actionable points only, no timing details, no raw event stream, no processing
   internals, no surveillance framing. Timing lives in the cue system and is read only
   through `readiness()`. Password and payment fields are never read; typed content
   never leaves its field.
4. **Before every commit:** `npm test` (53 checks) green; if `src/page.js` or
   `src/collectors.js` changed, also `npm run e2e` (31 checks, real headless Chrome via
   agent-browser; it refuses to run against a stale server or a broken module). Keep
   browser suites sequential: the box has 2 cores.
5. **Commit per working session** on `master`, message `session: <short goal>`. One
   commit is fine. Pushing is step 1's business, not yours.
6. Small and finished beats big and abandoned. A finished, self-reviewed slice with its
   tests is the unit of work.
