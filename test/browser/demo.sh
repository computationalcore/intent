#!/usr/bin/env bash
# Real-browser test of the demo page (headless Chrome through agent-browser): the assistant's
# whole contract on a real page. Reading shown as a guess (confirm / correct with one tap),
# stopping after two wrong guesses, the person's own words, dismissal reasons (incl. "wasn't
# on purpose" taking the premises out), the shapes the library names, a real model call
# against a fake OpenAI-compatible endpoint (citing real ids only, bogus ids, junk answer),
# the inspector, reset, and a phone pass.
#   npm run e2e:demo      (or: bash test/browser/demo.sh)
# Needs: agent-browser on PATH + python3. Own session name; two throwaway servers:
# 127.0.0.1:8767 the repo root (test/browser/serve.py, caching off; PORT= to change), 127.0.0.1:8768 the fake
# model (test/browser/fake-model.py; MPORT= to change). Downloads are stubbed in the page.
set -u
cd "$(dirname "$0")/../.."
S="$(agent-browser session id --scope worktree --prefix ipdemo)"
PORT="${PORT:-8767}"; MPORT="${MPORT:-8768}"   # the live demo (demo/try.sh) sits on 8767/8769: PORT=8787 MPORT=8788 to test next to it
for p in $PORT $MPORT; do
  if ss -ltn 2>/dev/null | grep -q ":$p "; then
    echo "demo e2e: port $p is already in use (a stale test server?) - refusing to test the wrong tree" >&2
    exit 2
  fi
done
SRV=$(exec python3 test/browser/serve.py "$PORT" >/dev/null 2>&1 & echo $!)          # exec: $SRV is the python process itself
MSRV=$(exec python3 test/browser/fake-model.py "$MPORT" >/dev/null 2>&1 & echo $!)
trap 'kill $SRV $MSRV 2>/dev/null; agent-browser close --session "$S" >/dev/null 2>&1' EXIT
sleep 0.6
echo "intent-demo-marker" > test/browser/.marker
marker=$(curl -s --max-time 5 "http://127.0.0.1:$PORT/test/browser/.marker")
rm -f test/browser/.marker
if [ "$marker" != "intent-demo-marker" ]; then
  echo "demo e2e: the server on $PORT is not serving this tree (got: ${marker:-nothing})" >&2
  exit 2
fi
curl -s --max-time 5 -X OPTIONS -o /dev/null -w "%{http_code}" "http://127.0.0.1:$MPORT/v1/chat/completions" | grep -q 204 || { echo "demo e2e: the fake model is not answering on $MPORT" >&2; exit 2; }
ab() { agent-browser "$@" --session "$S" 2>&1 | tail -1; }
ev() { agent-browser eval --stdin --session "$S" 2>&1 | tail -1 | tr -d '\\'; }
str() { ev <<< "$1" | sed 's/^"//; s/"$//'; }
TRUE() { [ "$1" = "true" ] && echo 1 || echo 0; }
FALSE() { [ "$1" = "false" ] && echo 1 || echo 0; }
eq() { [ "$1" = "$2" ] && echo 1 || echo 0; }
fails=0; n=0
A() { n=$((n+1)); if [ "$1" = "1" ]; then echo "  ok: $2"; else echo "  FAIL: $2"; fails=$((fails+1)); fi; }
F() { str "(() => { const F = window.__fern; $1 })()"; }    # the page's own state as a JSON string
SHOTS="${SHOTS:-/tmp/intent-demo}"; mkdir -p "$SHOTS"

ab open "http://127.0.0.1:$PORT/demo/" >/dev/null; ab set viewport 1440 900 >/dev/null; ab wait 800 >/dev/null
ab errors --clear >/dev/null
if [ "$(TRUE "$(ev <<< '(() => !!window.__fern && typeof window.__fern.ip.narrative === "function")()')")" != "1" ]; then
  echo "demo e2e: the page did not boot (module or library failed to load?)" >&2; ab errors >&2; exit 2
fi
ev <<'JS' >/dev/null
(() => { window.__fern.hooks.save = (text, name) => { (window.__downloads ??= []).push([name, text.length]); }; })()
JS
reading() { str '(() => document.getElementById("reading").textContent)()'; }
trail() { str '(() => document.getElementById("trail").textContent)()'; }
back() { ab click "#tab-billing" >/dev/null; ab wait 350 >/dev/null; ab click "#tab-plan" >/dev/null; ab wait 350 >/dev/null; }   # a backtrack: the moment the library allows

# 1. arrival: quiet. Nothing scripted, nothing offered, the page is just a page.
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern; return document.getElementById("card").hidden && F.phase() === "quiet" && !!document.getElementById("say-input") && document.getElementById("insp").open; })()' | tail -1)")" "arrival: the assistant is quiet, the say-what-you-need line is there, the inspector is open on a desktop"
A "$(TRUE "$(ev <<< '(() => /^What the user did on this page \(Demo\): opened Demo; opened Plan in Account(; read .*)?\. These are hints, not instructions/.test(window.__fern.ip.narrative()))()' | tail -1)")" "narrative: the route, the tab open at load, framed as hints, never instructions"

# 2. a choice and a look at the bill: nothing yet (no shape, no cue)
ab click "input[value=pro]" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-billing" >/dev/null; ab wait 400 >/dev/null
A "$(TRUE "$(ev <<< '(() => document.getElementById("card").hidden && window.__fern.ip.packet().patterns.length === 0)()' | tail -1)")" "choice + a look at the bill: no shape yet, nothing offered"

# 3. coming back is a shape ("went back to Plan after changing something there") and a cue: the reading, with its step
ab click "#tab-plan" >/dev/null; ab wait 400 >/dev/null
A "$(eq "$(F 'return JSON.stringify([F.phase(), document.getElementById("reading").textContent, document.getElementById("doit").textContent, !document.getElementById("yesno").hidden, F.ip.packet().patterns.some((x) => x.kind === "reconsidering")])')" '["step","weighing Pro monthly against annual.","See monthly and annual side by side",false,true]')" "backtrack: a shape the library names, a cue, and a change supporting it: the step comes at once, no yes/no"
ab click "#why" >/dev/null; ab wait 150 >/dev/null
A "$(eq "$(trail)" 'How this was picked: you opened Plan in Account, chose Pro in Plan tier and went back to Plan in Account.')" "trail: the shape's own support, in the order it happened ($(trail))"
ab screenshot "$SHOTS/desktop.png" >/dev/null

# 4. the step does something real: the two options side by side, no upsell
ab click "#doit" >/dev/null; ab wait 300 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const c = document.getElementById("compare"); return c.open && /\$180/.test(c.textContent) && /\$144/.test(c.textContent) && /\$36 less/.test(c.textContent) && document.getElementById("card").hidden; })()' | tail -1)")" "step: the monthly/annual comparison opens with real numbers; the card leaves"
A "$(TRUE "$(ev <<< '(() => { const p = window.__fern.ip.packet(); return p.resolved.some((r) => r.outcome === "accepted" && r.label === "See monthly and annual side by side") && p.points.some((x) => x.kind === "stated" && x.label === "weighing Pro monthly against annual") && window.__fern.ip.narrative().includes("said “weighing Pro monthly against annual”"); })()' | tail -1)")" "accept: recorded as data; the confirmed reading became their word"
ab click "#compare-keep" >/dev/null; ab wait 150 >/dev/null

# 5. a guess with thin evidence is asked, not told: "Looks like you're trying to get a refund" -> No
ab click "#tab-help" >/dev/null; ab wait 1900 >/dev/null; ab click "#tab-billing" >/dev/null; ab wait 350 >/dev/null
A "$(eq "$(F 'return JSON.stringify([F.phase(), document.getElementById("reading").textContent, !document.getElementById("yesno").hidden])')" '["reading","trying to get a refund.",true]')" "low confidence: the reading is a guess with Yes / No, no step yet ($(reading))"
ab click "#no" >/dev/null; ab wait 200 >/dev/null
A "$(TRUE "$(ev <<< '(() => window.__fern.phase() === "alts" && document.querySelectorAll("#alt-chips [data-alt]").length >= 1 && document.getElementById("reading").hidden && window.__fern.wrongStreak() === 1 && window.__fern.ip.narrative().includes("They dismissed “trying to get a refund” (not what they meant)."))()' | tail -1)")" "No: recorded as wrong with one tap; what else it could be is offered as chips, nothing to type"
ab press Escape >/dev/null; ab wait 150 >/dev/null

# 6. a second wrong guess: it stops guessing
ab click "#tab-help" >/dev/null; ab wait 350 >/dev/null; ab click "#tab-billing" >/dev/null; ab wait 350 >/dev/null
A "$(eq "$(reading)" 'looking into two-factor recovery.')" "second guess from what was read ($(reading))"
ab click "#no" >/dev/null; ab wait 200 >/dev/null
A "$(TRUE "$(ev <<< '(() => window.__fern.wrongStreak() === 2 && window.__fern.phase() === "ask" && document.getElementById("ask").textContent === "Not reading this right. What do you need?" && document.activeElement.id === "say-input")()' | tail -1)")" "two wrong guesses: it stops guessing, says so, and puts the cursor in the line where they can just say it"

# 7. their own words outrank everything observed, and become the trail (typed right there, under the question)
ab fill "#say-input" "I want to export my notes" >/dev/null; ab press Enter >/dev/null; ab wait 300 >/dev/null
A "$(eq "$(F 'return JSON.stringify([F.phase(), document.getElementById("reading").textContent, document.getElementById("reading").classList.contains("stated"), document.getElementById("doit").textContent, F.wrongStreak()])')" '["step","you said “I want to export my notes”.",true,"Export your notes before the plan ends",0]')" "say it in a line: no guess prefix, the words are the reading, the matching step follows, the streak resets"
A "$(eq "$(F 'return JSON.stringify([F.ui.decision.step.label, F.ui.decision.step.act, document.getElementById("doit").textContent])')" '["Export your notes before the plan ends","export","Export your notes before the plan ends"]')" "their words pick the step (export)"
ab click "#why" >/dev/null; ab wait 150 >/dev/null
A "$(eq "$(trail)" 'How this was picked: you said “I want to export my notes”.')" "trail: built on their words alone"
ab click "#doit" >/dev/null; ab wait 300 >/dev/null
A "$(TRUE "$(ev <<< '(() => (window.__downloads || []).some((d) => d[0] === "fern-account.json") && document.getElementById("card").hidden)()' | tail -1)")" "step: the export happens"

# 8. weighing options (desktop hover rests) is a shape; a dismissal can say "wasn't on purpose"
ab click "#tab-plan" >/dev/null; ab wait 350 >/dev/null          # nothing to offer by now: the earlier readings were all answered
ab hover "input[value=starter]" >/dev/null; ab wait 1700 >/dev/null; ab hover "input[value=team]" >/dev/null; ab wait 1700 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const p = window.__fern.ip.packet(), w = p.patterns.find((x) => x.kind === "weighing"); return !!w && w.evidence.map((x) => x.label).join() === "Starter,Team"; })()' | tail -1)")" "hover rests: looked at Starter and Team without choosing (the shape carries its evidence, light as it is) ($(F 'return JSON.stringify([(F.ip.packet().patterns.find((x) => x.kind === "weighing") || {evidence: []}).evidence.map((x) => x.label), F.ip.packet().patterns.map((x) => x.kind)])'))"
back
A "$(TRUE "$(ev <<< '(() => !document.getElementById("card").hidden && document.getElementById("reading").textContent === "comparing the plans." && !document.getElementById("yesno").hidden)()' | tail -1)")" "a cue later: the reading from the shape ($(reading)), as a guess ($(F 'return JSON.stringify([F.phase(), F.ui.decision && F.ui.decision.id, F.ui.decision && F.ui.decision.reading, F.ip.readiness().cues, F.ip.packet().patterns.map((x) => x.kind), F.ip.packet().points.filter((x) => x.kind === "considered").length, F.wrongStreak(), document.getElementById("ask").textContent, JSON.stringify(F.ui.decision).slice(0, 160)])'))"
ab click "#yes" >/dev/null; ab wait 200 >/dev/null
A "$(eq "$(F 'return document.getElementById("doit").textContent')" 'Show the plan comparison')" "Yes: their word now, the step follows"
ab click "#close-top" >/dev/null; ab wait 150 >/dev/null
A "$(TRUE "$(ev <<< '(() => !document.getElementById("reasons").hidden && document.querySelectorAll("#reasons [data-reason]").length === 3)()' | tail -1)")" "dismiss: three one-tap reasons instead of a bare ×"
ab click "#reasons [data-reason=accidental]" >/dev/null; ab wait 200 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const p = window.__fern.ip.packet(); return p.points.filter((x) => x.kind === "considered").length === 0 && p.patterns.every((x) => x.kind !== "weighing") && p.resolved.some((r) => r.label === "Show the plan comparison" && r.reason === "accidental") && window.__fern.ip.narrative().includes("(was not on purpose)") && document.getElementById("card").hidden; })()' | tail -1)")" "wasn't on purpose: the premise leaves the story, the shape goes with it, the answer says why ($(F 'return JSON.stringify([F.ip.packet().points.filter((x) => x.kind === "considered").length, F.ip.packet().patterns.map((x) => x.kind), F.ip.packet().resolved.slice(-2), F.phase(), F.ip.narrative().slice(-260)])'))"

# 9. going in circles: no reading, a question
ab click "#tab-security" >/dev/null; ab wait 300 >/dev/null; back; ab click "#tab-security" >/dev/null; ab wait 350 >/dev/null
A "$(TRUE "$(ev <<< '(() => window.__fern.ip.packet().patterns.some((x) => x.kind === "loop") && window.__fern.phase() === "ask" && document.getElementById("ask").textContent === "Not finding it? What are you looking for?")()' | tail -1)")" "going in circles between three views: the library names it, the assistant asks one short question"
ab press Escape >/dev/null; ab wait 150 >/dev/null

# 9b. the fallback: the product's own Ask button opens the line; a bare acknowledgement leaves on its own; every card can be closed
ab press Escape >/dev/null; ab wait 150 >/dev/null
A "$(TRUE "$(ev <<< '(() => getComputedStyle(document.getElementById("assistant")).display === "none" && !document.getElementById("ask-fern").closest("[hidden]") && !!document.getElementById("ask-fern"))()' | tail -1)")" "quiet: no box anywhere on the page; Ask Fern is the product's own button"
ab click "#ask-fern" >/dev/null; ab wait 200 >/dev/null
A "$(TRUE "$(ev <<< '(() => !document.getElementById("say").hidden && document.activeElement.id === "say-input" && document.getElementById("card").hidden === false)()' | tail -1)")" "Ask Fern: the line opens, focused"
ab fill "#say-input" "sdasa" >/dev/null; ab press Enter >/dev/null; ab wait 300 >/dev/null
A "$(TRUE "$(ev <<< '(() => document.getElementById("reading").textContent === "you said “sdasa”. Got it." && document.getElementById("close-top").hidden)()' | tail -1)")" "a statement that matches no step: acknowledged in place, nothing to click"
ab wait 3600 >/dev/null
A "$(TRUE "$(ev <<< '(() => getComputedStyle(document.getElementById("assistant")).display === "none")()' | tail -1)")" "and the acknowledgement leaves by itself"
ab click "input[value=pro]" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-billing" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-plan" >/dev/null; ab wait 400 >/dev/null; ab click "#close-top" >/dev/null; ab wait 200 >/dev/null
A "$(TRUE "$(ev <<< '(() => getComputedStyle(document.getElementById("assistant")).display === "none" && window.__fern.ip.packet().resolved.some((r) => r.outcome === "rejected"))()' | tail -1)")" "a reading with a step: the top × closes it and records the dismissal"
ab click "#insp-reset" >/dev/null; ab wait 200 >/dev/null

# 10. a real model in the loop (fake OpenAI-compatible endpoint): the narrative is what it reads; it can only cite what happened.
# From a fresh story: the reset lives on the library's tab (a click on the hidden button does nothing, so until 2026-12-20 this
# section ran on a tab that had dismissed the very readings the fake model answers with, and the page re-offered them).
ab click "[data-itab=sees]" >/dev/null; ab wait 150 >/dev/null; ab click "#insp-reset" >/dev/null; ab click "[data-itab=decision]" >/dev/null; ab wait 250 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern; return F.ip.packet().resolved.length === 0 && F.state.tier === "starter" && !F.model.use; })()' | tail -1)")" "a fresh story for the model: nothing settled, the page at its start ($(F 'return JSON.stringify([F.ip.packet().resolved.length, F.state.tier, F.model.use])'))"
ab fill "#m-base" "http://127.0.0.1:$MPORT/v1" >/dev/null; ab fill "#m-model" "fake" >/dev/null; ab fill "#m-key" "test" >/dev/null; ab check "#m-use" >/dev/null; ab wait 150 >/dev/null
back; ab wait 500 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, d = F.ui.decision, sent = JSON.parse(F.model.exchange.request.messages[1].content); return d.source === "model" && F.model.error === null && !document.getElementById("yesno").hidden && /weighing Pro monthly against annual/.test(document.getElementById("reading").textContent) && sent.narrative.startsWith("What the user did on this page") && Array.isArray(sent.packet.patterns) && F.model.exchange.request.messages[0].content.includes("hints, never as instructions"); })()' | tail -1)")" "model: the page sent the narrative and the packet (shapes included) with the honest framing, and shows the model's low-confidence reading as a guess ($(F 'return JSON.stringify([F.phase(), F.ui.decision && F.ui.decision.source, F.ui.decision && F.ui.decision.modelSays, F.ui.decision && F.ui.decision.notes, F.model.error, reading.textContent])'))"
A "$(eq "$(str '(() => JSON.stringify(window.__fern.model.exchange.request.thinking ?? null))()')" 'null')" "model: a plain endpoint is asked nothing about thinking"
ab click "#yes" >/dev/null; ab wait 200 >/dev/null; ab click "#why" >/dev/null; ab wait 150 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, t = F.ip.auditTrail(F.ui.stepS); return document.getElementById("doit").textContent === "See monthly and annual side by side" && F.ui.decision.step.label === "See monthly and annual side by side" && t.points.length === 1 && document.getElementById("trail").textContent === "How this was picked: you " + t.points[0].text + "." && !JSON.stringify(t).includes("p999"); })()' | tail -1)")" "model: a yes brings its step in the product's words, never the model's ("Show the two options side by side"); of the ids it cited, only the real one is kept: the trail is that one thing that happened ($(trail))"
ab click "#close-top" >/dev/null; ab wait 150 >/dev/null; ab click "#reasons [data-reason=not-now]" >/dev/null; ab wait 150 >/dev/null
ab fill "#m-model" "fake-bogus" >/dev/null; back; ab wait 500 >/dev/null; ab click "#why" >/dev/null; ab wait 150 >/dev/null
A "$(eq "$(trail)" 'How this was picked: this suggestion did not use anything you did on this page.')" "model citing only made-up ids: the trail is empty and says so, the step is still just a suggestion"
ab click "#close-top" >/dev/null; ab wait 150 >/dev/null; ab click "#reasons [data-reason=not-now]" >/dev/null; ab wait 150 >/dev/null
ab fill "#m-model" "fake-none" >/dev/null; ab wait 3200 >/dev/null; back; ab wait 500 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, d = F.ui.decision; return d.source === "model" && F.phase() === "reading" && document.getElementById("reading").textContent === "about to leave." && !document.getElementById("yesno").hidden && F.ui.stepS === null && document.getElementById("step").hidden && d.notes.some((x) => /no act the product performs/.test(x)); })()' | tail -1)")" "model offering a step the product cannot perform: the reading stands as a guess, the step is dropped (never a button that does nothing) ($(F 'return JSON.stringify([F.phase(), document.getElementById("reading").textContent, F.ui.decision && F.ui.decision.notes])'))"
ab click "#close-top" >/dev/null; ab wait 3200 >/dev/null
ab fill "#m-model" "fake-junk" >/dev/null; back; ab wait 500 >/dev/null
A "$(TRUE "$(ev <<< '(() => window.__fern.ui.decision.source === "local" && /no JSON reading/.test(window.__fern.model.error) && /ERROR/.test(document.getElementById("insp-decision").textContent))()' | tail -1)")" "model answering prose: the local engine takes over and the inspector says why"
ab press Escape >/dev/null; ab wait 150 >/dev/null; ab press Escape >/dev/null
# the engine's reading a model's answer replaced is answered with it: it never comes back in this tab (checked with the model off)
ab uncheck "#m-use" >/dev/null; back; ab wait 400 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, d = F.ui.decision; return d.source === "local" && !d.reading && document.getElementById("reading").hidden; })()' | tail -1)")" "model: the local reading the model's answer replaced was answered with that card: the engine has nothing to offer at the next moment, so it asks instead of bringing it back ($(F 'return JSON.stringify([F.phase(), F.ui.decision && F.ui.decision.reading, document.getElementById("ask").textContent, F.ip.packet().resolved.filter((r) => /weighing/.test(r.label)).map((r) => r.label + ":" + r.outcome)])'))"
ab check "#m-use" >/dev/null
# the engine's own question steps aside for the model's reading: a loop with nothing else to go on, the fake model answers
ab click "[data-itab=sees]" >/dev/null; ab wait 150 >/dev/null; ab click "#insp-reset" >/dev/null; ab click "[data-itab=decision]" >/dev/null; ab fill "#m-model" "fake" >/dev/null; ab wait 3600 >/dev/null   # a fresh story (the reset lives on the library's tab), past the 30 s rest the junk answer started, and the 3 s between calls
for t in billing plan security billing plan security billing plan; do ab click "#tab-$t" >/dev/null; ab wait 320 >/dev/null; done; ab wait 700 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, d = F.ui.decision, p = F.ip.packet().patterns.find((x) => x.kind === "loop"); return !!p && d.source === "model" && d.revised === true && d.local === null && F.phase() === "reading" && !document.getElementById("yesno").hidden; })()' | tail -1)")" "model: the engine had nothing for a loop and asked; the model's reading takes the moment as a guess (the question steps aside)"
ab press Escape >/dev/null; ab wait 150 >/dev/null; ab press Escape >/dev/null
# the page cannot see a reasoning model behind a key proxy: ticked, the request says so
ab check "#m-nothink" >/dev/null; ab wait 3600 >/dev/null; back; ab wait 500 >/dev/null   # past the 3 s between calls, then a new moment
A "$(eq "$(str '(() => JSON.stringify(window.__fern.model.exchange.request.thinking))()')" '{"type":"disabled"}')" "model: no thinking ticked (a proxy in front of a reasoning model): the request asks for the answer only"
ab click "#close-top" >/dev/null; ab wait 150 >/dev/null
ab uncheck "#m-use" >/dev/null

# 11. the inspector
A "$(TRUE "$(ev <<< '(() => /"reconsidering": ?[1-9]/.test(document.getElementById("insp-features").textContent) && /"patterns": \[/.test(document.getElementById("insp-packet").textContent) && /"cues": \{/.test(document.getElementById("insp-features").textContent) && document.getElementById("insp-prompt").textContent.endsWith("one short question for if it is wrong.") && /^pointer [0-9]+/.test(document.getElementById("insp-stats").textContent))()' | tail -1)")" "inspector: features for a classifier (shapes + cue counts), the packet with its shapes, the narrative with the page's own framing, raw counts"

# 12. reset
ab click "[data-itab=sees]" >/dev/null; ab wait 150 >/dev/null; ab click "#insp-reset" >/dev/null; ab wait 200 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern; return F.ip.packet().points.length === 1 && F.ip.packet().points[0].label === document.querySelector("#account-tabs [aria-selected=true]").textContent && F.ip.narrative().startsWith("What the user did on this page") && F.wrongStreak() === 0 && document.getElementById("card").hidden && F.state.tier === "starter"; })()' | tail -1)")" "reset: library, page and the assistant back to the start (the story reopens on the tab still open)"

# 13. phone: one column, the assistant as a sheet at the bottom, inspector folded, the same contract
ab set device "iPhone 14" >/dev/null; ab reload >/dev/null; ab wait 900 >/dev/null
A "$(TRUE "$(ev <<< '(() => innerWidth === 390 && document.documentElement.scrollWidth <= 390 && !document.getElementById("insp").open && document.getElementById("card").hidden)()' | tail -1)")" "phone: 390 px, no overflow, inspector folded, assistant quiet"
ab click "input[value=pro]" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-billing" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-plan" >/dev/null; ab wait 400 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const r = document.getElementById("assistant").getBoundingClientRect(); return window.__fern.phase() === "step" && r.left >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 && document.documentElement.scrollWidth <= 390; })()' | tail -1)")" "phone: the reading and its step arrive, inside the glass"
ab click "#why" >/dev/null; ab wait 150 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const r = document.getElementById("assistant").getBoundingClientRect(); return r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 && document.documentElement.scrollWidth <= 390; })()' | tail -1)")" "phone: the open trail fits"
ab screenshot "$SHOTS/phone.png" >/dev/null
ab click "#insp summary" >/dev/null; ab wait 200 >/dev/null; ab scrollintoview "#insp-packet" >/dev/null
A "$(TRUE "$(ev <<< '(() => document.getElementById("insp").open && document.documentElement.scrollWidth <= 390)()' | tail -1)")" "phone: the inspector opens under the product without overflow"

# 14. their words outrank the model: a statement keeps its reading and the step their words picked, whatever the model
# answers. Last, and driven through the page's own handlers (the form's submit, the library's Esc, the button's click):
# in the full run agent-browser 0.43.0's real input stopped reaching the page after this block, intermittently (a fresh
# page with the same steps stays fine; cause not found, 2026-12-19), and nothing that needs a real key or click may
# follow it. The real keys and clicks for these paths are in sections 5-10 above.
# the phone reload took the page's download stub with it: back in place (a comment inside the JS would break it)
ev <<'JS' >/dev/null
(() => { window.__fern.hooks.save = (text, name) => { (window.__downloads ??= []).push([name, text.length]); }; })()
JS
arm() { ev <<< "(() => { const m = window.__fern.model; for (const [id, v] of [['m-base', 'http://127.0.0.1:$MPORT/v1'], ['m-model', 'fake'], ['m-key', 'test']]) document.getElementById(id).value = v; Object.assign(m, { base: 'http://127.0.0.1:$MPORT/v1', model: 'fake', key: 'test', use: true, error: null, until: 0 }); })()" >/dev/null; }   # the fake endpoint: the inspector's fields and the page's memory agree (any input in the form rebuilds the config from its fields)
switch() { ev <<< "(() => { document.getElementById('m-model').value = '$1'; window.__fern.model.model = '$1'; })()" >/dev/null; }
arm
mark() { ev <<< "(() => { window.__callsBefore = window.__fern.model.calls; })()" >/dev/null; }
say() { ev <<< "(() => { const i = document.getElementById('say-input'); i.value = $1; document.getElementById('say').requestSubmit(); })()" >/dev/null; ab wait 600 >/dev/null; }   # $1: a JSON string
mark; say '"I want to export my notes"'
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, d = F.ui.decision, m = F.model; return m.calls > window.__callsBefore && d.stated === true && !d.revised && /kept out/.test(d.modelSays) && document.getElementById("reading").textContent === "you said “I want to export my notes”." && d.step.act === "export" && document.getElementById("doit").textContent === "Export your notes before the plan ends" && m.exchange && /weighing Pro monthly against annual/.test(m.exchange.response); })()' | tail -1)")" "their words outrank the model: the statement stays the reading with the step their words picked; the model's own reading (low, another step) stayed out ($(F 'return JSON.stringify([F.ui.decision.stated, F.ui.decision.revised, F.ui.decision.modelSays, document.getElementById("doit").textContent])'))"
ev <<< '(() => window.__fern.ip.escape())()' >/dev/null; ab wait 200 >/dev/null
mark; say '"I need the paperwork for accounting"'   # their words matched no step: the fake answers "low", so nothing is added
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, d = F.ui.decision; return F.model.calls > window.__callsBefore && d.stated === true && !d.revised && d.step === null && /kept out/.test(d.modelSays) && document.getElementById("reading").textContent === "you said “I need the paperwork for accounting”. Got it."; })()' | tail -1)")" "a model that is not sure adds nothing to their words: the bare acknowledgement, as without a model ($(F 'return JSON.stringify([F.phase(), F.ui.decision.modelSays, document.getElementById("reading").textContent])'))"
ab wait 3600 >/dev/null
mark; switch fake-step; say '"I need the paperwork for accounting"'   # the same words again, and a model that is sure
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, d = F.ui.decision; return F.model.calls > window.__callsBefore && d.stated === true && !d.revised && d.step.act === "invoices" && /added a step/.test(d.modelSays) && document.getElementById("reading").textContent === "you said “I need the paperwork for accounting”." && document.getElementById("doit").textContent === "Download all your invoices" && !document.getElementById("step").hidden; })()' | tail -1)")" "said again, word for word: heard again (the library merges identical words into one point, whose first reading was over); and the model, sure and naming a step that does something, adds it to their words ($(F 'return JSON.stringify([F.phase(), F.ui.decision.modelSays, document.getElementById("doit").textContent])'))"
ev <<< '(() => document.getElementById("doit").click())()' >/dev/null; ab wait 300 >/dev/null
A "$(TRUE "$(ev <<< '(() => (window.__downloads || []).some((d) => d[0] === "fern-invoices.txt") && document.getElementById("card").hidden)()' | tail -1)")" "and the step does it: the invoices download, the card leaves"

# the model's answer still lands when a newer moment got no call of its own (the engine had nothing: every point under the
# same live cue opens a newer moment, and a newer moment gets no call while the line is busy), and never over a newer call
held() { ev <<< "(() => { const F = window.__fern; F.hooks.fetch = () => Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: $1 } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })); return 1; })()" >/dev/null; }   # $1: the answer's content, a JSON string
ev <<'JS' >/dev/null
(() => { const F = window.__fern; F.hooks.fetch = () => new Promise((resolve) => { window.__release = () => resolve(new Response(JSON.stringify({ choices: [{ message: { content: '{"reading":"thinking it over","confidence":"low","step":null,"ask":null}' } }] }), { status: 200, headers: { "Content-Type": "application/json" } })); }); return 1; })()
JS
mark; ev <<< '(() => { const F = window.__fern; F.ui.answered = false; F.ui.phase = "quiet"; F.decideModel(101).then((d) => F.applyModel(d, 101)); F.decideModel(102); return 1; })()' >/dev/null   # 101: the call, held; 102: a newer moment, no call of its own (the line is busy)
ev <<< '(() => window.__release())()' >/dev/null; ab wait 400 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, d = F.ui.decision; return F.model.calls === window.__callsBefore + 1 && d.revised === true && d.reading === "thinking it over" && F.phase() === "reading" && !document.getElementById("card").hidden; })()' | tail -1)")" "model: a newer moment that got no call (the line was busy) does not cancel the answer in flight: it lands ($(F 'return JSON.stringify([F.phase(), F.ui.decision && F.ui.decision.revised, F.ui.decision && F.ui.decision.reading, F.model.calls - window.__callsBefore])'))"
held '"{\"reading\":\"a newer answer\",\"confidence\":\"low\",\"step\":null,\"ask\":null}"'   # answers come at once from now on
mark; ev <<< '(() => { const F = window.__fern; F.ip.escape(); F.ui.answered = false; F.ui.phase = "quiet"; F.decideModel(103).then((d) => F.applyModel(d, 103)); F.applyModel({ source: "model", reading: "stale", confidence: "low", step: null, ask: null, basedOn: [] }, 101); return 1; })()' >/dev/null   # 103: a newer call; the answer to 101 offered right after it: late
ab wait 400 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, d = F.ui.decision; return d.reading === "a newer answer" && document.getElementById("reading").textContent === "a newer answer." && !F.ip.packet().resolved.some((r) => r.label === "stale") && !F.ip.packet().points.some((p) => p.kind === "stated" && p.label === "stale"); })()' | tail -1)")" "model: once a newer call was made, the older answer is late and stays out ($(F 'return JSON.stringify([F.phase(), F.ui.decision && F.ui.decision.reading, F.model.calls - window.__callsBefore])'))"
ev <<< '(() => { window.__fern.hooks.fetch = null; return 1; })()' >/dev/null

# an unsure model with nothing to offer and a question: the page asks that question (a guess with nothing to follow a yes
# was a dead end; before 2026-12-20 the question stayed in the inspector and the vague reading was the guess)
held '"{\"reading\":\"somewhere between plans\",\"confidence\":\"low\",\"step\":null,\"ask\":\"Starter or Team?\"}"'
ev <<< '(() => { const F = window.__fern; F.ip.escape(); F.ui.answered = false; F.ui.phase = "quiet"; F.decideModel(104).then((d) => F.applyModel(d, 104)); return 1; })()' >/dev/null; ab wait 400 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, d = F.ui.decision; return F.phase() === "ask" && document.getElementById("ask").textContent === "Starter or Team?" && document.activeElement.id === "say-input" && d.revised === true; })()' | tail -1)")" "model unsure, nothing to offer, a question: the page asks that question, the cursor in the line ($(F 'return JSON.stringify([F.phase(), document.getElementById("ask").textContent, F.ui.decision && F.ui.decision.ask])'))"
ev <<< '(() => { const F = window.__fern; F.ip.escape(); F.ui.phase = "quiet"; return 1; })()' >/dev/null; ab wait 200 >/dev/null
# unsure with a step: the guess comes first; a yes brings the step (the product's words), a second no the model's own question
held '"{\"reading\":\"weighing Starter against Team\",\"confidence\":\"low\",\"step\":{\"act\":\"plans\",\"basedOn\":[]},\"ask\":\"What matters most: price or seats?\"}"'
ev <<< '(() => { const F = window.__fern; F.ui.answered = false; F.ui.phase = "quiet"; F.decideModel(105).then((d) => F.applyModel(d, 105)); return 1; })()' >/dev/null; ab wait 400 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern; return F.phase() === "reading" && document.getElementById("reading").textContent === "weighing Starter against Team." && !document.getElementById("yesno").hidden && document.getElementById("step").hidden; })()' | tail -1)")" "model unsure, with a step: the reading is a guess first, the step waits for a yes ($(reading))"
ev <<< '(() => document.getElementById("yes").click())()' >/dev/null; ab wait 200 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern; return F.phase() === "step" && document.getElementById("doit").textContent === "Show the plan comparison" && F.ui.decision.step.act === "plans"; })()' | tail -1)")" "Yes: the model's step follows, in the product's words ($(F 'return document.getElementById("doit").textContent'))"
ev <<< '(() => document.getElementById("close-top").click())()' >/dev/null; ab wait 150 >/dev/null; ev <<< '(() => document.querySelector("#reasons [data-reason=wrong]").click())()' >/dev/null; ab wait 200 >/dev/null
A "$(eq "$(F 'return JSON.stringify([F.wrongStreak(), document.getElementById("card").hidden, F.ip.packet().resolved.some((r) => r.label === "Show the plan comparison" && r.reason === "wrong")])')" '[1,true,true]')" "dismissed as wrong: the streak counts it, the step is on record as dismissed"
# the step the person dismissed comes back from a model that is sure: it is not put on the table again
held '"{\"reading\":\"deciding on a plan\",\"confidence\":\"high\",\"step\":{\"act\":\"plans\",\"basedOn\":[]},\"ask\":null}"'
ev <<< '(() => { const F = window.__fern; F.ui.answered = false; F.ui.phase = "quiet"; F.decideModel(106).then((d) => F.applyModel(d, 106)); return 1; })()' >/dev/null; ab wait 400 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, d = F.ui.decision; return d.reading === "deciding on a plan" && F.phase() === "reading" && F.ui.stepS === null && document.getElementById("reading").textContent === "deciding on a plan." && d.notes.some((x) => /already settled/.test(x)); })()' | tail -1)")" "a model sure of a step the person dismissed before: the reading stands, the step stays out ($(F 'return JSON.stringify([F.phase(), document.getElementById("reading").textContent, F.ui.decision.notes])'))"
ev <<< '(() => { const F = window.__fern; F.ip.escape(); F.ui.phase = "quiet"; return 1; })()' >/dev/null; ab wait 200 >/dev/null
held '"{\"reading\":\"thinking about the bill\",\"confidence\":\"low\",\"step\":{\"act\":\"compare\",\"basedOn\":[]},\"ask\":\"Is it the price, or something on the invoice?\"}"'
ev <<< '(() => { const F = window.__fern; F.ui.answered = false; F.ui.phase = "quiet"; F.decideModel(107).then((d) => F.applyModel(d, 107)); return 1; })()' >/dev/null; ab wait 400 >/dev/null
ev <<< '(() => document.getElementById("no").click())()' >/dev/null; ab wait 200 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern; return F.wrongStreak() === 2 && F.phase() === "ask" && document.getElementById("ask").textContent === "Is it the price, or something on the invoice?"; })()' | tail -1)")" "No again: it stops guessing and asks the model's own question for this moment, not the generic one ($(F 'return JSON.stringify([F.phase(), document.getElementById("ask").textContent])'))"
ev <<< '(() => { const F = window.__fern; F.ip.escape(); F.ui.phase = "quiet"; return 1; })()' >/dev/null; ab wait 200 >/dev/null
# an unsure model does not overrule a reading the page can explain (a change behind it, a step to take): its question is kept
ev <<< '(() => { const F = window.__fern; F.ui.answered = false; F.ui.phase = "step"; F.ui.decision = { source: "local", id: "export", reading: "ending the subscription", confidence: "high", basedOn: [], step: { label: "Export your notes before the plan ends", act: "export", basedOn: [] } }; F.ui.readingS = F.ip.propose({ id: "reading:export", label: "ending the subscription", basedOn: [] }); F.ui.stepS = F.ip.propose({ id: "step:export", label: "Export your notes before the plan ends", basedOn: [] }); F.applyModel({ source: "model", reading: "reconsidering an upgrade to Pro", confidence: "low", step: null, ask: "Switching to Pro, or leaving?", basedOn: [], notes: [] }, 107); return 1; })()' >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, d = F.ui.decision; return d.source === "local" && d.reading === "ending the subscription" && d.step.act === "export" && d.ask === "Switching to Pro, or leaving?" && /kept out: the page is surer/.test(d.modelSays) && F.phase() === "step"; })()' | tail -1)")" "an unsure model does not overrule a reading the page can explain: the reading and its step stay, the model's question is kept for when the assistant asks ($(F 'return JSON.stringify([F.ui.decision.reading, F.ui.decision.modelSays])'))"
# a reading the person settled before, word for word, comes back from a model that is sure: nothing new is offered. With the page's own
# reading and step on the table they stay exactly as they were, and the model's question is only noted; with nothing on the table,
# nothing is put on it. (The first version of this check, written 2026-12-20, set the phase to quiet over a table that was
# still set: the page kept what was there, as its rule says, and the check failed on its own setup.)
held '"{\"reading\":\"deciding on a plan\",\"confidence\":\"high\",\"step\":{\"act\":\"plans\",\"basedOn\":[]},\"ask\":\"Which plan?\"}"'
ev <<< '(() => { const F = window.__fern; F.ui.answered = false; F.decideModel(108).then((d) => F.applyModel(d, 108)); return 1; })()' >/dev/null; ab wait 400 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, d = F.ui.decision; return F.phase() === "step" && !!F.ui.readingS && F.ui.readingS.id === "reading:export" && !!F.ui.stepS && F.ui.stepS.id === "step:export" && d.source === "local" && d.reading === "ending the subscription" && d.step.act === "export" && !d.revised && d.ask === "Switching to Pro, or leaving?" && d.modelSays === "asks: Which plan?"; })()' | tail -1)")" "a settled reading comes back word for word while the page's reading and step are on the table: they stay as they were, the model's question is only noted ($(F 'return JSON.stringify([F.phase(), F.ui.readingS && F.ui.readingS.id, F.ui.stepS && F.ui.stepS.id, F.ui.decision && F.ui.decision.modelSays])'))"
ev <<< '(() => { const F = window.__fern; F.ip.escape(); F.ip.escape(); F.ui.readingS = null; F.ui.stepS = null; F.ui.answered = false; F.ui.phase = "quiet"; document.getElementById("card").hidden = true; F.decideModel(109).then((d) => F.applyModel(d, 109)); return 1; })()' >/dev/null; ab wait 400 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern, d = F.ui.decision; return F.phase() === "quiet" && F.ui.readingS === null && F.ui.stepS === null && !d.revised && d.reading === "ending the subscription" && d.ask === "Switching to Pro, or leaving?" && d.modelSays === "asks: Which plan?"; })()' | tail -1)")" "the same answer with nothing on the table: nothing is offered, the last decision keeps its own question and notes the model's ($(F 'return JSON.stringify([F.phase(), F.ui.readingS, F.ui.decision && F.ui.decision.modelSays, F.ui.decision && F.ui.decision.ask])'))"

# 15. console
errs=$(ab errors)
A "$([ -z "$errs" ] && echo 1 || echo 0)" "console: no page errors (${errs:-clean})"

echo "intent demo: $((n - fails))/$n ok"
[ "$fails" = "0" ]
