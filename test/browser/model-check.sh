#!/usr/bin/env bash
# The demo against a REAL model through the local key proxy: what does the model make of the
# shapes the library names? Prints every decision (reading, confidence, step, ask), the trail
# the person would see, and the latency. Not part of npm test: needs the key on the box.
#   MODEL=glm-5.3-flash bash test/browser/model-check.sh
set -u
cd "$(dirname "$0")/../.."
S="$(agent-browser session id --scope worktree --prefix ipmodel)"
PORT="${PORT:-8767}"; MPORT="${MPORT:-8769}"; MODEL="${MODEL:-glm-5.3-flash}"
for p in $PORT $MPORT; do ss -ltn 2>/dev/null | grep -q ":$p " && { echo "port $p busy" >&2; exit 2; }; done
SRV=$(exec python3 test/browser/serve.py "$PORT" >/dev/null 2>&1 & echo $!)
MSRV=$(exec python3 scripts/model-proxy.py --port "$MPORT" >/dev/null 2>/tmp/model-proxy.log & echo $!)
trap 'kill $SRV $MSRV 2>/dev/null; agent-browser close --session "$S" >/dev/null 2>&1' EXIT
sleep 0.7
ab() { agent-browser "$@" --session "$S" 2>&1 | tail -1; }
ev() { agent-browser eval --stdin --session "$S" 2>&1 | tail -1 | tr -d '\\'; }
str() { ev <<< "$1" | sed 's/^"//; s/"$//'; }
ARM="?base=http://127.0.0.1:$MPORT/v1&model=$MODEL&use=1&wait=${WAIT:-170}"; [ "${NOMODEL:-0}" = "1" ] && ARM=""
ab open "http://127.0.0.1:$PORT/demo/$ARM" >/dev/null; ab set viewport 1440 900 >/dev/null; ab wait 1200 >/dev/null
ab errors --clear >/dev/null
ev <<'JS' >/dev/null
(() => { window.__fern.hooks.save = (text, name) => { (window.__downloads ??= []).push(name); }; })()
JS
PREV=0
show() {   # $1 = title: wait for a new model call, then for what the assistant did with it
  local t=0 calls
  while [ $t -lt 20 ]; do calls=$(str '(() => window.__fern.model.calls)()'); [ "$calls" -gt "$PREV" ] && break; sleep 1; t=$((t+1)); done
  t=0; while [ $t -lt $(( ${WAIT:-170} + 15 )) ]; do [ "$(str '(() => window.__fern.phase())()')" != "quiet" ] && break; [ "$(str '(() => window.__fern.model.error)()')" != "null" ] && break; sleep 1; t=$((t+1)); done
  sleep 1
  PREV=$(str '(() => window.__fern.model.calls)()')
  echo "### $1  [waited $((t+1))s, call $PREV]"
  str '(() => { const F = window.__fern, d = F.ui.decision, c = document.getElementById("card"); return JSON.stringify({ phase: F.phase(), model: F.model.error ? "ERROR " + F.model.error : d && d.source, reading: d && d.reading, confidence: d && d.confidence, step: d && d.step && d.step.label, act: d && d.step && d.step.act, cited: d && d.step && d.step.basedOn, ask: d && d.ask, others: d && d.others && d.others.map((o) => o.reading), shown: !c.hidden, trail: F.ui.stepS ? F.ip.explain(F.ui.stepS) : null, narrative: F.ip.narrative(), raw: F.model.exchange && F.model.exchange.response }); })()' | python3 -c '
import json,sys
d=json.loads(sys.stdin.read())
print("  reading   :", d["reading"], "| confidence:", d["confidence"], "| source:", d["model"], "| phase:", d["phase"], "| card shown:", d["shown"])
print("  step      :", d["step"], "| act:", d["act"], "| cited ids kept:", d["cited"])
if d.get("ask"): print("  ask       :", d["ask"])
if d.get("others"): print("  others    :", d["others"])
if d.get("trail"): print("  trail     :", d["trail"])
print("  raw answer:", (d.get("raw") or "")[:400].replace(chr(10), " "))
print("  narrative :", d["narrative"][:900])'
}
dismiss() { ab press Escape >/dev/null; ab wait 200 >/dev/null; ab press Escape >/dev/null; ab wait 200 >/dev/null; }

echo "=== ${NOMODEL:+no model, local engine only; narratives as a model would receive them}${NOMODEL:-model: $MODEL} ==="
ab click "input[value=pro]" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-billing" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-plan" >/dev/null
show "1. chose Pro, looked at Billing, came back to Plan"
dismiss
ab click "#tab-help" >/dev/null; ab wait 2000 >/dev/null; ab click "#tab-billing" >/dev/null
show "2. read Refunds and Upgrades in Help, went to Billing"
dismiss
ab click "#tab-help" >/dev/null; ab scrollintoview "#panel-help section:nth-of-type(3)" >/dev/null; ab wait 2000 >/dev/null; ab click "#tab-security" >/dev/null; ab wait 300 >/dev/null; ab click "#tab-billing" >/dev/null
show "3. read Two-factor recovery, opened Security and left at once, went to Billing"
dismiss
ab click "#tab-help" >/dev/null; ab wait 300 >/dev/null; ab focus "#q" >/dev/null; for c in h o w Space d o Space r e f u n d s Space w o r k; do ab press "$c" >/dev/null; done; ab wait 2600 >/dev/null
show "4. typed a question and paused (hesitation)"
dismiss
ab click "#tab-billing" >/dev/null; ab uncheck "#renew" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-plan" >/dev/null
show "5. turned auto-renew off, went to Plan"
dismiss
ab hover "input[value=starter]" >/dev/null; ab wait 1700 >/dev/null; ab hover "input[value=team]" >/dev/null; ab wait 1700 >/dev/null; ab click "#tab-billing" >/dev/null
show "6. rested on Starter and Team without choosing, went to Billing"
dismiss
ab click "#tab-plan" >/dev/null; ab click "#tab-security" >/dev/null; ab wait 300 >/dev/null; ab click "#tab-plan" >/dev/null; ab click "#tab-billing" >/dev/null; ab wait 300 >/dev/null; ab click "#tab-security" >/dev/null
show "7. going in circles"
dismiss
ab press Escape >/dev/null; ab click "#ask-fern" >/dev/null; ab wait 200 >/dev/null; ab fill "#say-input" "I want to lower the bill but keep my notes" >/dev/null; ab press Enter >/dev/null
show "8. said: I want to lower the bill but keep my notes"
echo "=== proxy log ==="; cat /tmp/model-proxy.log | tail -12
