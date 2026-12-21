#!/usr/bin/env bash
# The demo against a REAL model through the local key proxy: what does the model make of the
# shapes the library names? Prints every decision (what the local engine offered at once, what
# the model did with it: revised, agreed, asked, errored), the trail the person would see, the
# narrative the model was sent, and the latency. Not part of npm test: needs the key on the box.
#   MODEL=glm-5.3-flash bash test/browser/model-check.sh
# One moment at a time: each flow waits for ITS model call to finish before the next one
# starts (the page makes one call at a time), so the whole run takes eight answers. The page cannot
# see z.ai behind the proxy, so the check arms it with nothink=1 like demo/try.sh does (~3 s an
# answer; thinking on, 12-36 s). WAIT=<seconds> gives a slow endpoint more rope.
# What the page did with each answer is on the "on table" line (phase step: the reading and its step at once; reading: a
# guess; ask: the model's own question) and the "adapter" line says where the answer was held to the contract (engine.js
# normalizeAnswer). Several runs side by side: python3 test/browser/check-summary.py <run files>.
# Each flow is measured at its own trigger. The first cue of a flow (a return to a tab, say) opens
# a moment of its own, card included, and a card that is up swallows what follows; so the steps
# before the trigger are let by unmeasured (pass: the moment's call lands, the card is dismissed,
# the cues expire), and the trigger finds a quiet page. Before 12-19 moments 4, 5 and 7 were
# captured at an earlier click of their own flow.
set -u
cd "$(dirname "$0")/../.."
S="$(agent-browser session id --scope worktree --prefix ipmodel)"
PORT="${PORT:-8767}"; MPORT="${MPORT:-8769}"; MODEL="${MODEL:-glm-5.3-flash}"; WAIT="${WAIT:-45}"
for p in $PORT $MPORT; do ss -ltn 2>/dev/null | grep -q ":$p " && { echo "port $p busy" >&2; exit 2; }; done
SRV=$(exec python3 test/browser/serve.py "$PORT" >/dev/null 2>&1 & echo $!)
MSRV=$(exec python3 scripts/model-proxy.py --port "$MPORT" --timeout $(( WAIT + 60 )) >/dev/null 2>/tmp/model-proxy.log & echo $!)
trap 'kill $SRV $MSRV 2>/dev/null; agent-browser close --session "$S" >/dev/null 2>&1' EXIT
sleep 0.7
ab() { agent-browser "$@" --session "$S" 2>&1 | tail -1; }
ev() { agent-browser eval --stdin --session "$S" 2>&1 | tail -1 | tr -d '\\'; }
str() { ev <<< "$1" | sed 's/^"//; s/"$//'; }
ARM="?base=http://127.0.0.1:$MPORT/v1&model=$MODEL&use=1&nothink=1&wait=$WAIT"   # base64: the answer travels as one token (eval output loses backslashes); [ "${NOMODEL:-0}" = "1" ] && ARM=""
ab open "http://127.0.0.1:$PORT/demo/$ARM" >/dev/null; ab set viewport 1440 900 >/dev/null; ab wait 1200 >/dev/null
ab errors --clear >/dev/null
ev <<'JS' >/dev/null
(() => { window.__fern.hooks.save = (text, name) => { (window.__downloads ??= []).push(name); }; })()
JS
PREV=0
settle() {   # wait for the model call the last actions started (it starts within a moment of its cue), until it lands, errors, or the page gives up
  local t=0 calls started="NOT made"
  while [ $t -lt 6 ]; do calls=$(str '(() => window.__fern.model.calls)()'); [ "$calls" -gt "$PREV" ] && { started="made"; break; }; sleep 1; t=$((t+1)); done
  if [ "$started" = "made" ]; then
    t=0; while [ $t -lt $(( WAIT + 25 )) ]; do [ "$(str "(() => { const m = window.__fern.model; return !m.busy && m.calls > $PREV })()")" = "true" ] && break; sleep 1; t=$((t+1)); done
  fi
  PREV=$(str '(() => window.__fern.model.calls)()'); SETTLED=$started; WAITED=$t
}
calm() {   # no cue live any more: what follows stands on its own (a cue lives 8-20 s)
  local t=0; while [ $t -lt 25 ] && [ "$(str '(() => window.__fern.ip.readiness().cues.length)()')" != "0" ]; do sleep 1; t=$((t+1)); done
}
show() {   # $1 = title: this moment's call has landed: print what the assistant did with it
  settle
  local started="$SETTLED" t="$WAITED"
  sleep 0.5
  echo "### $1  [model call $started, waited ${t}s]"
  str '(() => { const F = window.__fern, d = F.ui.decision, c = document.getElementById("card"), m = F.model; const sent = m.exchange && m.exchange.request ? JSON.parse(m.exchange.request.messages[1].content) : null; return btoa(unescape(encodeURIComponent(JSON.stringify({ phase: F.phase(), model: m.error ? "ERROR " + m.error : d && (d.revised ? "revised the local reading" : d.modelAgreed ? "agreed with the local reading" : d.modelSays ? d.modelSays : m.busy ? "still busy" : "no answer applied"), notes: d && d.notes, ms: m.exchange && m.exchange.ms, local: d && d.local ? d.local.reading : null, reading: d && d.reading, confidence: d && d.confidence, words: d && d.reading ? d.reading.split(/\s+/).length : null, step: d && d.step && d.step.label, act: d && d.step && d.step.act, cited: d && d.step && d.step.basedOn, ask: d && d.ask, shown: !c.hidden, trail: F.ui.stepS ? F.ip.explain(F.ui.stepS) : null, sent, raw: m.exchange && m.exchange.response })))); })()' | python3 -c '
import base64,json,sys
d=json.loads(base64.b64decode(sys.stdin.read().strip()))
print("  model     :", d["model"], ("(" + str(round(d["ms"]/1000)) + " s)") if d.get("ms") else "")
if d.get("local"): print("  local had :", d["local"])
print("  on table  :", d["reading"], "| confidence:", d["confidence"], "| words:", d["words"], "| phase:", d["phase"], "| card shown:", d["shown"])
print("  step      :", d["step"], "| act:", d["act"], "| cited ids kept:", d["cited"])
if d.get("ask"): print("  ask       :", d["ask"] + ("   [on the page]" if d.get("phase") == "ask" else ""))
if d.get("notes"): print("  adapter   :", "; ".join(d["notes"]))
if d.get("trail"): print("  trail     :", d["trail"])
print("  raw answer:", (d.get("raw") or "")[:500].replace(chr(10), " "))
s = d.get("sent") or {}
if s:
    print("  sent-shapes:", [(p["kind"], p.get("label")) for p in (s.get("packet") or {}).get("patterns", [])])
    print("  sent-story :", (s.get("narrative") or "")[:900])'
}
rest() {   # after a failure the page rests 30 s before it will call again: wait it out, so the next moment gets its call
  local t=0; while [ $t -lt 40 ] && [ "$(str '(() => Math.max(0, Math.ceil((window.__fern.model.until - Date.now()) / 1000)))()')" -gt 0 ]; do sleep 2; t=$((t+1)); done
}
dismiss() { ab press Escape >/dev/null; ab wait 200 >/dev/null; ab press Escape >/dev/null; ab wait 200 >/dev/null; rest; }
pass() { settle; dismiss; calm; }   # a moment the steps before a trigger opened on their way: let it by, unmeasured

echo "=== ${NOMODEL:+no model, local engine only; narratives as a model would receive them}${NOMODEL:-model: $MODEL, wait $WAIT s} ==="
ab click "input[value=pro]" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-billing" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-plan" >/dev/null
show "1. chose Pro, looked at Billing, came back to Plan"
dismiss
ab click "#tab-help" >/dev/null; ab wait 2000 >/dev/null; ab click "#tab-billing" >/dev/null
show "2. read Refunds and Upgrades in Help, went to Billing"
dismiss
ab click "#tab-help" >/dev/null; pass; ab scrollintoview "#panel-help section:nth-of-type(3)" >/dev/null; ab wait 2000 >/dev/null; ab click "#tab-security" >/dev/null; ab wait 300 >/dev/null; ab click "#tab-billing" >/dev/null
show "3. read Two-factor recovery, opened Security and left at once, went to Billing"
dismiss
ab click "#tab-help" >/dev/null; pass; ab focus "#q" >/dev/null; for c in h o w Space d o Space r e f u n d s Space w o r k; do ab press "$c" >/dev/null; done; ab wait 2600 >/dev/null
show "4. typed a question and paused (hesitation)"
dismiss
ab click "#tab-billing" >/dev/null; pass; ab uncheck "#renew" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-plan" >/dev/null
show "5. turned auto-renew off, went to Plan"
dismiss
calm; ab hover "input[value=starter]" >/dev/null; ab wait 1700 >/dev/null; ab hover "input[value=team]" >/dev/null; ab wait 1700 >/dev/null; ab click "#tab-billing" >/dev/null
show "6. rested on Starter and Team without choosing, went to Billing"
dismiss
calm; for t in plan security plan billing plan security; do ab click "#tab-$t" >/dev/null; ab wait 320 >/dev/null; done; ab wait 700 >/dev/null
show "7. going in circles among sections already read (a loop: the engine re-offers a re-read reading, or asks)"
dismiss
ab press Escape >/dev/null; ab click "#ask-fern" >/dev/null; ab wait 200 >/dev/null; ab fill "#say-input" "I want to lower the bill but keep my notes" >/dev/null; ab press Enter >/dev/null
show "8. said: I want to lower the bill but keep my notes"
echo "=== proxy log ==="; cat /tmp/model-proxy.log | tail -12
