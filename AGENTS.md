# AGENTS.md — working in the intent repo

`intent` (`@jbvsmo/intent`, MIT) is a zero-dependency browser library: what the user
already did on a page becomes prompt context (`packet()` / `prompt()`) and an
on-demand, plain-language audit trail of how a suggestion was picked (`explain()`).
Design rules and the API: README.md, API.md. Human owner: jbvsmo.

## Where the coordination lives

This repo holds the library only. Tasks, the decision queue, session logs and the
project front live in `~/hustle` (read its AGENTS.md first): project front
`projects/intent/README.md`, umbrella task T-0050, slices T-0052 (demo page) and
T-0053 (eval + preview). Leave handoff notes in those hustle task files and append to
this repo's CHANGELOG.md.

## Rules

1. **Never publish, never tag, never create a release** without the human's explicit go
   given in that session. `origin` is `git@github.com:jbvsmo/intent.git` (public, created
   by the human 2026-12-14); this repo's branch is `master` and was pushed on his go the
   same day ("Push to github"). Pushes of `master` need his word too unless they are
   plain follow-ups he asked for in chat. The npm name is **`@jbvsmo/intent`** (prepared:
   `publishConfig.access: public`, `files` = src + API.md + CHANGELOG.md, verify with
   `npm pack --dry-run`); publishing needs his npm login or a publish token, which the
   box does not have. License: **MIT** (his choice, 2026-12-14).
2. **Zero runtime dependencies, no build step.** Node's built-in test runner only. The
   browser is not bundled: `src/` is shipped as is (ESM).
3. **D-0021 rules (they override everything else):** the user-facing trail carries
   actionable points only, no timing details, no raw event stream, no processing
   internals, no surveillance framing. Timing lives in the cue system and is read only
   through `readiness()`. Password and payment fields are never read; typed content
   never leaves its field.
4. **Before every commit:** `npm test` (61 checks) green; if `src/page.js` or
   `src/collectors.js` changed, also `npm run e2e` (33 checks, real headless Chrome via
   agent-browser; it refuses to run against a stale server or a broken module). Keep
   browser suites sequential: the box has 2 cores.
5. **Commit per working session** on `master`, message `session: <short goal>`. One
   commit is fine. Pushing is step 1's business, not yours.
6. Small and finished beats big and abandoned. A finished, self-reviewed slice with its
   tests is the unit of work.
