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

1. **Publishing to npm and tagging releases need the human's explicit go** given in that
   session (D-0023 answered TOKEN on 2026-12-14: agents publish this and later versions
   on his word; the first publish, 0.2.0, happened the same day). `origin` is
   `git@github.com:jbvsmo/intent.git` (public, branch `master`, pushed on his go
   2026-12-14); plain follow-up pushes he asks for in chat are fine. The npm name is
   **`@jbvsmo/intent`** (an npm org he owns; the publishing token belongs to his npm user,
   which the registry records as publisher). To publish: `NPM_TOKEN=$(grep '^NPM_TOKEN='
   ~/homelab/.env | cut -d= -f2-) bash scripts/publish.sh` on the agent box (the token is
   in the gitignored `~/homelab/.env`; never print it, never commit it, never put it in
   `~/.npmrc`). Then `git tag v<version>` on the published commit and push the tag.
   License: **MIT** (his choice, 2026-12-14).
2. **Zero runtime dependencies, no build step.** Node's built-in test runner only. The
   browser is not bundled: `src/` is shipped as is (ESM).
3. **D-0021 rules (they override everything else):** the user-facing trail carries
   actionable points only, no timing details, no raw event stream, no processing
   internals, no surveillance framing. Timing lives in the cue system and is read only
   through `readiness()`. Password and payment fields are never read; typed content
   never leaves its field.
4. **Before every commit:** `npm test` (first `scripts/size.mjs`: src/ minified and gzipped under the
   size README.md promises, esbuild pinned and kept in `~/.cache/intent/`, not a dependency; then the
   unit checks; the runner prints its count) green; if `src/page.js` or
   `src/collectors.js` changed, also `npm run e2e` (33 checks, real headless Chrome via
   agent-browser; it refuses to run against a stale server or a broken module). Keep
   browser suites sequential: the box has 2 cores.
5. **Commit per working session** on `master`, message `session: <short goal>`. One
   commit is fine. Pushing is step 1's business, not yours.
6. Small and finished beats big and abandoned. A finished, self-reviewed slice with its
   tests is the unit of work.
