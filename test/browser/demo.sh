#!/usr/bin/env bash
# Real-browser test of the demo page (headless Chrome through agent-browser): the library
# reading a real page, the rule engine, the on-demand trail, Esc, retract, ignored fields,
# the inspector, reset, and a phone pass.   npm run e2e:demo      (or: bash test/browser/demo.sh)
# Needs: agent-browser on PATH + python3. Own session name; a throwaway static server on
# 127.0.0.1:8767 (test/browser/serve.py, caching off). Downloads are stubbed in the page.
set -u
cd "$(dirname "$0")/../.."
S="$(agent-browser session id --scope worktree --prefix ipdemo)"
PORT=8767
if ss -ltn 2>/dev/null | grep -q ":$PORT "; then
  echo "demo e2e: port $PORT is already in use (a stale test server?) - refusing to test the wrong tree" >&2
  exit 2
fi
SRV=$(exec python3 test/browser/serve.py "$PORT" >/dev/null 2>&1 & echo $!)   # exec: $SRV is the python process itself
trap 'kill $SRV 2>/dev/null; agent-browser close --session "$S" >/dev/null 2>&1' EXIT
sleep 0.6
echo "intent-demo-marker" > test/browser/.marker
marker=$(curl -s --max-time 5 "http://127.0.0.1:$PORT/test/browser/.marker")
rm -f test/browser/.marker
if [ "$marker" != "intent-demo-marker" ]; then
  echo "demo e2e: the server on $PORT is not serving this tree (got: ${marker:-nothing})" >&2
  exit 2
fi
ab() { agent-browser "$@" --session "$S" 2>&1 | tail -1; }
ev() { agent-browser eval --stdin --session "$S" 2>&1 | tail -1 | tr -d '\\'; }
fails=0; n=0
A() { n=$((n+1)); if [ "$1" = "1" ]; then echo "  ok: $2"; else echo "  FAIL: $2"; fails=$((fails+1)); fi; }
TRUE() { [ "$1" = "true" ] && echo 1 || echo 0; }
FALSE() { [ "$1" = "false" ] && echo 1 || echo 0; }
eq() { [ "$1" = "$2" ] && echo 1 || echo 0; }   # JSON.stringify output vs a literal
str() { ev <<< "$1" | sed 's/^"//; s/"$//'; }         # a string result comes back JSON-quoted: keep the string
has() { TRUE "$(ev <<JS
(() => window.__fern.ip.packet().points.some((x) => ${1}))()
JS
)"; }
no() { TRUE "$(ev <<JS
(() => !window.__fern.ip.packet().points.some((x) => ${1}))()
JS
)"; }
pts() { str '(() => JSON.stringify(window.__fern.ip.packet().points.map((x) => [x.kind, x.label, x.context ?? null, x.detail ?? null])))()'; }
SHOTS="${SHOTS:-/tmp/intent-demo}"; mkdir -p "$SHOTS"

ab open "http://127.0.0.1:$PORT/demo/" >/dev/null; ab set viewport 1440 900 >/dev/null; ab wait 800 >/dev/null
ab errors --clear >/dev/null
if [ "$(TRUE "$(ev <<< '(() => !!window.__fern && typeof window.__fern.ip.packet === "function")()')")" != "1" ]; then
  echo "demo e2e: the page did not boot (module or library failed to load?)" >&2; ab errors >&2; exit 2
fi
ev <<'JS' >/dev/null
(() => { window.__fern.hooks.save = (text, name) => { (window.__downloads ??= []).push([name, text.length]); }; })()
JS

# 1. arrival: the route and nothing else; no suggestion; the prompt as the library writes it
A "$(TRUE "$(ev <<< '(() => { const p = window.__fern.ip.packet().points; return p[0].kind === "navigated" && p[0].label === "Demo" && p[1].kind === "navigated" && p[1].label === "Plan" && p[1].context === "Account" && p.every((x) => x.kind === "navigated" || x.kind === "read"); })()' | tail -1)")" "arrival: the route, the tab open at load, then whatever is in view long enough ($(pts))"
A "$(TRUE "$(ev <<< '(() => document.getElementById("sug").hidden && window.__fern.held() === null && document.getElementById("insp").open)()' | tail -1)")" "arrival: nothing suggested or held, inspector open on a desktop"
A "$(TRUE "$(ev <<< '(() => /^What the user already did on this page \(Demo\): opened Demo; opened Plan in Account(; read .*)?\. Take these as given; do not ask about them again\.$/.test(window.__fern.ip.prompt()))()' | tail -1)")" "prompt(): the arrival line, platform unknown until a device shows itself ($(str '(() => window.__fern.ip.prompt())()' | cut -c1-120))"

# 2. a choice is a point; alone it suggests nothing
ab click "input[value=pro]" >/dev/null; ab wait 450 >/dev/null
A "$(has "x.kind==='changed' && x.label==='Pro' && x.detail==='chose Pro in Plan tier'")" "choice: chose Pro in Plan tier (the radio's data-signal, the fieldset's legend)"
A "$(TRUE "$(ev <<< '(() => document.getElementById("price").textContent === "$15 / month" && document.getElementById("sug").hidden && window.__fern.held() === null)()' | tail -1)")" "choice: the page reacts (price), the library has no cue, nothing is offered or held"
A "$(TRUE "$(ev <<< '(() => window.__fern.ip.packet().platform === "desktop")()' | tail -1)")" "platform: a real mouse click labels the device desktop"

# 3. the bill seen: a candidate exists but the moment is not welcome (no cue) -> held
ab click "#tab-billing" >/dev/null; ab wait 500 >/dev/null
A "$(has "x.kind==='navigated' && x.label==='Billing' && x.context==='Account'")" "tab: opened Billing in Account (a tab is an in-page view, the tablist its context)"
A "$(TRUE "$(ev <<< '(() => document.getElementById("sug").hidden && window.__fern.held() === "annual" && /waiting: no cue/.test(document.getElementById("insp-ready").textContent))()' | tail -1)")" "held: the annual suggestion follows from the points, but no cue means not yet"

# 4. coming back is a backtrack: the cue, and the suggestion appears with its trail closed
ab click "#tab-plan" >/dev/null; ab wait 300 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const l = window.__fern.live(); return !document.getElementById("sug").hidden && l && l.id === "annual" && /^Switch to annual billing: Pro at \$12 \/ month, two months free$/.test(l.label) && document.getElementById("sug-trail").hidden; })()' | tail -1)")" "backtrack: revisited Plan is a cue, the annual suggestion is offered, trail closed until asked"
# 5. on demand: the trail, in plain words, nothing else
ab click "#sug-why" >/dev/null; ab wait 150 >/dev/null
r=$(str '(() => document.getElementById("sug-trail").textContent)()')
A "$(eq "$r" 'How this was picked: you chose Pro in Plan tier, opened Billing in Account and went back to Plan in Account.')" "trail: exactly the points it drew on ($r)"
A "$([ "$(echo "$r" | grep -Ec '[0-9]+ ?(ms|s\b)|\bp[0-9]+\b|\b(seq|count|at|ms)\b')" = "0" ] && echo 1 || echo 0)" "trail: no timing details, no internal ids"
A "$(TRUE "$(ev <<< '(() => document.getElementById("sug-why").getAttribute("aria-expanded") === "true")()' | tail -1)")" "trail: the disclosure button reports its state"
ab screenshot "$SHOTS/desktop.png" >/dev/null

# 6. the action does the thing; accept settles it for good
ab click "#sug-act" >/dev/null; ab wait 300 >/dev/null
A "$(TRUE "$(ev <<< '(() => document.getElementById("period").value === "annual" && document.getElementById("tab-plan").getAttribute("aria-selected") === "true" && document.getElementById("sug").hidden && /\$12 \/ month/.test(document.getElementById("price").textContent) && document.activeElement.id === "panel-plan")()' | tail -1)")" "accept: Switch sets annual, shows Plan with focus moved along, the suggestion leaves"
A "$(TRUE "$(ev <<< '(() => { const r = window.__fern.ip.packet().resolved; return r.length === 1 && r[0].outcome === "accepted" && /^Switch to annual billing/.test(r[0].label) && window.__fern.settled().join() === "annual"; })()' | tail -1)")" "accept: recorded as data, the id is settled"

# 7. reading is a point; the refund suggestion waits for the next cue
ab click "#tab-help" >/dev/null; ab wait 1900 >/dev/null
A "$(has "x.kind==='read' && x.label==='Refunds' && x.context==='Help'")" "reading: read Refunds in Help after it was in view long enough"
A "$(TRUE "$(ev <<< '(() => document.getElementById("sug").hidden && window.__fern.held() === "refund")()' | tail -1)")" "held: the refund suggestion follows from reading Refunds; still no cue"
ab click "#tab-billing" >/dev/null; ab wait 300 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const l = window.__fern.live(); return l && l.id === "refund" && /Start a refund request for your last payment/.test(l.label); })()' | tail -1)")" "backtrack: offered at the next cue"

# 8. Esc is a rejection: gone, and never again in this tab
ab press Escape >/dev/null; ab wait 150 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const r = window.__fern.ip.packet().resolved; return document.getElementById("sug").hidden && r.some((x) => x.outcome === "rejected" && /^Start a refund request/.test(x.label)) && window.__fern.ip.propose({ id: "refund" }) === null; })()' | tail -1)")" "Esc: rejected, recorded, the library refuses the id for good"
ab click "#tab-help" >/dev/null; ab wait 300 >/dev/null; ab press Escape >/dev/null; ab wait 150 >/dev/null   # two-factor recovery was read too: settle it if offered

# 9. typing rhythm: quiet on autopilot, then a pause is a cue; the pause in the question box offers to attach context
ab focus "#q" >/dev/null
for c in h o w Space d o Space r e f u n d s; do ab press "$c" >/dev/null; done      # real key events (keyboard type only inserts text)
ab wait 300 >/dev/null
A "$(FALSE "$(ev <<< '(() => window.__fern.ip.readiness().ready)()' | tail -1)")" "typing: not ready while the keys are flowing (autopilot)"
ab wait 2400 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const l = window.__fern.live(); return window.__fern.ip.readiness().cues.includes("hesitation") && l && l.id === "attach"; })()' | tail -1)")" "pause: hesitation is a cue; in the question box with Help read, the offer is to attach that context"
ab click "#sug-why" >/dev/null; ab wait 150 >/dev/null
A "$(TRUE "$(ev <<< '(() => /^How this was picked: you read .*\bRefunds\b.* in Help\.$/.test(document.getElementById("sug-trail").textContent))()' | tail -1)")" "trail: lists the Help sections read, as one run ($(str '(() => document.getElementById("sug-trail").textContent)()' | cut -c1-120))"
A "$(FALSE "$(ev <<< '(() => /how do refunds/.test(JSON.stringify(window.__fern.ip.packet()) + document.getElementById("sug-trail").textContent + document.getElementById("insp").textContent))()' | tail -1)")" "typed content reaches nothing: not the packet, not the trail, not the inspector"
ab click "#sug-act" >/dev/null; ab wait 200 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const a = document.getElementById("attached"); return !a.hidden && /^Attached to your question, in plain words: you read /.test(a.textContent) && window.__fern.state.attached.length >= 1; })()' | tail -1)")" "accept: Attach glues the read sections onto the question, in plain words"

# 10. ignored fields: the card form is never read, not even counted
ab click "#tab-billing" >/dev/null; ab wait 300 >/dev/null
k0=$(ev <<< '(() => JSON.stringify([window.__fern.ip.stats().key, window.__fern.ip.stats().delete]))()' | tr -d '[]')
ab type "#card-number" "4242424242424242" >/dev/null; ab type "#card-cvc" "123" >/dev/null; ab wait 500 >/dev/null
A "$(eq "$(ev <<< '(() => JSON.stringify([window.__fern.ip.stats().key, window.__fern.ip.stats().delete]))()' | tr -d '[]')" "$k0")" "ignored: keys typed into card fields are not counted ($k0)"
A "$(no "/Card|CVC|Expires/.test(x.label)")" "ignored: no point names the card fields"
A "$(FALSE "$(ev <<< '(() => /4242|"123"/.test(JSON.stringify(window.__fern.ip.packet())) && window.__fern.ip.prompt().includes("4242"))()' | tail -1)")" "ignored: nothing typed there reaches the packet"

# 11. an undone change leaves the trail (retract): the suggestion built on it goes with it
ab uncheck "#renew" >/dev/null; ab wait 450 >/dev/null
A "$(has "x.kind==='changed' && x.label==='Auto-renew' && x.detail==='turned Auto-renew off'")" "change: turned Auto-renew off"
A "$(TRUE "$(ev <<< '(() => (window.__fern.live()?.id === "export") || window.__fern.held() === "export")()' | tail -1)")" "candidate: export follows from the renewal being turned off"
ab click "#tab-plan" >/dev/null; ab wait 300 >/dev/null
A "$(TRUE "$(ev <<< '(() => window.__fern.live()?.id === "export" && !document.getElementById("sug").hidden)()' | tail -1)")" "offered at the cue (a backtrack, or a cue still live)"
ab click "#tab-billing" >/dev/null; ab wait 200 >/dev/null; ab check "#renew" >/dev/null; ab wait 300 >/dev/null
A "$(TRUE "$(ev <<< '(() => document.getElementById("sug").hidden && !window.__fern.ip.packet().points.some((x) => x.detail === "turned Auto-renew off"))()' | tail -1)")" "retract: auto-renew back on, the point is taken back and the suggestion built on it is gone"
A "$(has "x.kind==='changed' && x.detail==='turned Auto-renew on'")" "retract: the new state is its own point"

# 12. the inspector shows what the library sees and nothing it must not
A "$(FALSE "$(ev <<< '(() => /"at":|"count":|"seq":|"t":/.test(JSON.stringify(window.__fern.ip.packet())) || /\bp[0-9]+\b|"at":/.test(JSON.stringify(window.__fern.live() ? window.__fern.ip.auditTrail(window.__fern.live()) : null)))()' | tail -1)")" "inspector: packet and trail carry no timestamps, counts or ids"
A "$(TRUE "$(ev <<< '(() => /platform desktop/.test(document.getElementById("insp-ready").textContent) && /route Demo/.test(document.getElementById("insp-ready").textContent) && document.getElementById("insp-table").textContent.startsWith("nothing on the table"))()' | tail -1)")" "inspector: platform, route and the empty table"
A "$(TRUE "$(ev <<< '(() => /dismissed “Start a refund request/.test(window.__fern.ip.prompt()) && /accepted “Attach what you already looked at/.test(window.__fern.ip.prompt()))()' | tail -1)")" "prompt(): carries the answers, so nothing is offered twice"
A "$(TRUE "$(ev <<< '(() => /^pointer [0-9]+ · click [0-9]+ · scroll [0-9]+ · key [0-9]+ · delete [0-9]+ · last mouse$/.test(document.getElementById("insp-stats").textContent))()' | tail -1)")" "inspector: raw counts are here only (opt-in), never in the packet"

# 13. reset forgets everything, the page starts over
ab click "#insp-reset" >/dev/null; ab wait 200 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const F = window.__fern; return F.ip.packet().points.length === 0 && F.ip.prompt() === "" && F.ip.packet().resolved.length === 0 && document.getElementById("sug").hidden && F.held() === null && F.state.tier === "starter" && document.getElementById("period").value === "monthly" && document.getElementById("renew").checked; })()' | tail -1)")" "reset: library and page back to the start"
A "$(TRUE "$(ev <<< '(() => { window.__fern.ip.record("read", { label: "Refunds", context: "Help" }); return window.__fern.held() === "refund"; })()' | tail -1)")" "reset: rejections were forgotten too, the refund suggestion is possible again"

# 14. phone: one column, inspector folded, the same tour, nothing wider than the glass
ab set device "iPhone 14" >/dev/null; ab reload >/dev/null; ab wait 900 >/dev/null
A "$(TRUE "$(ev <<< '(() => innerWidth === 390 && document.documentElement.scrollWidth <= 390 && !document.getElementById("insp").open && window.__fern.ip.packet().platform === "unknown")()' | tail -1)")" "phone: 390 px, no overflow, inspector folded, nothing inferred about the device before it shows itself"
ab click "input[value=pro]" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-billing" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-plan" >/dev/null; ab wait 400 >/dev/null   # at a human pace: the choice settles before the next click
A "$(TRUE "$(ev <<< '(() => { const r = document.getElementById("sug").getBoundingClientRect(); return window.__fern.live()?.id === "annual" && r.left >= -0.5 && r.right <= innerWidth + 0.5 && document.documentElement.scrollWidth <= 390; })()' | tail -1)")" "phone: the tour works, the suggestion fits"
ab click "#sug-why" >/dev/null; ab wait 150 >/dev/null; ab scrollintoview "#sug" >/dev/null
A "$(TRUE "$(ev <<< '(() => { const r = document.getElementById("sug").getBoundingClientRect(); return r.right <= innerWidth + 0.5 && document.documentElement.scrollWidth <= 390; })()' | tail -1)")" "phone: the open trail fits"
ab screenshot "$SHOTS/phone.png" >/dev/null
ab click "#insp summary" >/dev/null; ab wait 200 >/dev/null; ab scrollintoview "#insp-packet" >/dev/null
A "$(TRUE "$(ev <<< '(() => document.getElementById("insp").open && document.documentElement.scrollWidth <= 390)()' | tail -1)")" "phone: the inspector opens under the product without overflow"
ab screenshot "$SHOTS/phone-inspector.png" >/dev/null

# 15. console
errs=$(ab errors)
A "$([ -z "$errs" ] && echo 1 || echo 0)" "console: no page errors (${errs:-clean})"

echo "intent demo: $((n - fails))/$n ok"
[ "$fails" = "0" ]
