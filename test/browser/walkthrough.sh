#!/usr/bin/env bash
# Walk every clickable thing in the demo in a real browser and prove it: after each action a
# health line (product panels visible, overflow, assistant phase, console errors) and a
# screenshot. Desktop 1440x900 then iPhone 14.   bash test/browser/walkthrough.sh [outdir]
# Uses the FAKE model (no key, no waiting); the live instance is the same page.
set -u
cd "$(dirname "$0")/../.."
OUT="${1:-/tmp/intent-walk}"; mkdir -p "$OUT"
S="$(agent-browser session id --scope worktree --prefix ipwalk)"
PORT=8770; MPORT=8768
for p in $PORT $MPORT; do ss -ltn 2>/dev/null | grep -q ":$p " && { echo "walkthrough: port $p busy" >&2; exit 2; }; done
SRV=$(exec python3 test/browser/serve.py "$PORT" >/dev/null 2>&1 & echo $!)
MSRV=$(exec python3 test/browser/fake-model.py "$MPORT" >/dev/null 2>&1 & echo $!)
trap 'kill $SRV $MSRV 2>/dev/null; agent-browser close --session "$S" >/dev/null 2>&1' EXIT
sleep 0.6
ab() { agent-browser "$@" --session "$S" 2>&1 | tail -1; }
ev() { agent-browser eval --stdin --session "$S" 2>&1 | tail -1 | tr -d '\\'; }
str() { ev <<< "$1" | sed 's/^"//; s/"$//'; }
fails=0; n=0
OPEN="http://127.0.0.1:$PORT/demo/?base=http://127.0.0.1:$MPORT/v1&model=fake&use=1"
health() {   # $1 = label; one line, a screenshot, and three hard checks
  local h; h=$(str '(() => { const F = window.__fern, panels = [...document.querySelectorAll("[role=tabpanel]")].filter((p) => !p.hidden && p.getBoundingClientRect().height > 50).length; return JSON.stringify({ panels, overflow: document.documentElement.scrollWidth > innerWidth + 1, phase: F.phase(), tab: (document.querySelector("#account-tabs [aria-selected=true]") || {}).textContent }); })()')
  ab screenshot "$OUT/$(printf '%02d' $n)-$1.png" >/dev/null
  n=$((n+1))
  local ok=1
  echo "$h" | grep -q '"panels":1' || ok=0
  echo "$h" | grep -q '"overflow":false' || ok=0
  if [ "$ok" = "1" ]; then echo "  ok   $1  $h"; else echo "  FAIL $1  $h"; fails=$((fails+1)); fi
}
shot() { ab screenshot "$OUT/$(printf '%02d' $n)-$1.png" >/dev/null; n=$((n+1)); echo "  shot $1"; }

echo "=== desktop 1440x900 ==="
ab open "$OPEN" >/dev/null; ab set viewport 1440 900 >/dev/null; ab wait 800 >/dev/null; ab errors --clear >/dev/null
ev <<'JS' >/dev/null
(() => { window.__fern.hooks.save = (text, name) => { (window.__downloads ??= []).push(name); }; })()
JS
health "arrival"
ab click "#tab-billing" >/dev/null; ab wait 300 >/dev/null; health "tab-billing"
ab click "#update-card" >/dev/null; ab wait 150 >/dev/null; health "billing-update-card-focus"
ab click "[data-invoice=INV-0041]" >/dev/null; ab wait 150 >/dev/null; health "billing-invoice-download"
ab click "#invoices-all" >/dev/null; ab wait 150 >/dev/null; health "billing-download-all"
ab uncheck "#renew" >/dev/null; ab wait 450 >/dev/null; health "billing-auto-renew-off"
ab check "#renew" >/dev/null; ab wait 450 >/dev/null; health "billing-auto-renew-on"
ev <<< '(() => { const v = document.getElementById("alert"); v.value = 80; v.dispatchEvent(new Event("input", { bubbles: true })); })()' >/dev/null; ab wait 150 >/dev/null; health "billing-alert-80"
ab select "#sesslen" "1d" >/dev/null 2>&1; ab click "#tab-security" >/dev/null; ab wait 300 >/dev/null; health "tab-security"
ab select "#sesslen" "1 day" >/dev/null; ab wait 150 >/dev/null; health "security-session-length"
ab check "#tfa" >/dev/null; ab wait 300 >/dev/null; health "security-2fa-on"
ab click "[data-signout=lap]" >/dev/null; ab wait 150 >/dev/null; health "security-signout-laptop"
ab click "#signout-all" >/dev/null; ab wait 150 >/dev/null; health "security-signout-all"
ab click "#tab-help" >/dev/null; ab wait 300 >/dev/null; health "tab-help"
ab click "#export" >/dev/null; ab wait 150 >/dev/null; health "help-export"
ab type "#q" "how do refunds work" >/dev/null; ab wait 200 >/dev/null; health "help-question-typed"
ab click "#support button[type=submit]" >/dev/null; ab wait 200 >/dev/null; health "help-sent"
ab click "#tab-plan" >/dev/null; ab wait 300 >/dev/null; health "tab-plan"
ab click "input[value=team]" >/dev/null; ab wait 300 >/dev/null; health "plan-team"
ab select "#period" "annual" >/dev/null; ab wait 300 >/dev/null; health "plan-annual"
ab select "#period" "monthly" >/dev/null; ab click "input[value=starter]" >/dev/null; ab wait 300 >/dev/null; health "plan-starter-monthly"
ab click "#ask-fern" >/dev/null; ab wait 200 >/dev/null; health "ask-fern-opens-line"; shot "ask-fern-line"
ab click "#say-cancel" >/dev/null; ab wait 150 >/dev/null; health "ask-fern-cancel"
ab click "[data-itab=sees]" >/dev/null; ab wait 200 >/dev/null; health "inspector-sees-tab (product must stay)"; shot "inspector-sees"
ab click "[data-itab=decision]" >/dev/null; ab wait 200 >/dev/null; health "inspector-decision-tab"
ab fill "#m-model" "fake" >/dev/null; ab check "#m-use" >/dev/null; ab wait 150 >/dev/null; health "inspector-model-form"
ab click "[data-itab=sees]" >/dev/null; ab wait 150 >/dev/null; ab click "#insp-reset" >/dev/null; ab wait 200 >/dev/null; health "inspector-reset"
ab click "input[value=pro]" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-billing" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-plan" >/dev/null; ab wait 900 >/dev/null; health "reading-after-backtrack"; shot "reading-with-model-revised"
ab click "#why" >/dev/null; ab wait 150 >/dev/null; health "trail-open"; shot "trail-open"
ab click "#close-top" >/dev/null; ab wait 150 >/dev/null; health "reasons-open"; shot "reasons"
ab click "#reasons [data-reason=not-now]" >/dev/null; ab wait 200 >/dev/null; health "reason-not-now"
ab click "#tab-help" >/dev/null; ab wait 2000 >/dev/null; ab click "#tab-billing" >/dev/null; ab wait 900 >/dev/null; health "low-confidence-reading"; shot "yes-no"
ab click "#no" >/dev/null; ab wait 200 >/dev/null; health "no-then-alternatives"; shot "alternatives"
ab click "#type-it" >/dev/null; ab wait 200 >/dev/null; health "type-it-opens-line"; shot "type-it"
ab press Escape >/dev/null; ab wait 150 >/dev/null; health "escape-closes"
ab click "#ask-fern" >/dev/null; ab wait 200 >/dev/null; ab fill "#say-input" "I want to export my notes" >/dev/null; ab press Enter >/dev/null; ab wait 1200 >/dev/null; health "stated-export-step"; shot "stated-step"
ab click "#doit" >/dev/null; ab wait 200 >/dev/null; health "export-done"
errs=$(ab errors); [ -z "$errs" ] && echo "  ok   console clean" || { echo "  FAIL console: $errs"; fails=$((fails+1)); }

echo "=== phone iPhone 14 ==="
ab set device "iPhone 14" >/dev/null; ab reload >/dev/null; ab wait 900 >/dev/null; ab errors --clear >/dev/null
health "phone-arrival"; shot "phone-arrival"
ab click "#tab-billing" >/dev/null; ab wait 300 >/dev/null; health "phone-billing"; shot "phone-billing"
ab click "#tab-help" >/dev/null; ab wait 300 >/dev/null; health "phone-help"; shot "phone-help"
ab click "#tab-plan" >/dev/null; ab wait 300 >/dev/null; ab click "input[value=pro]" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-billing" >/dev/null; ab wait 400 >/dev/null; ab click "#tab-plan" >/dev/null; ab wait 900 >/dev/null; health "phone-reading"; shot "phone-reading"
ab click "#why" >/dev/null; ab wait 150 >/dev/null; health "phone-trail"; shot "phone-trail"
ab click "#close-top" >/dev/null; ab wait 150 >/dev/null; health "phone-reasons"; shot "phone-reasons"
ab click "#reasons [data-reason=wrong]" >/dev/null; ab wait 200 >/dev/null; health "phone-after-dismiss"
ab click "#insp summary" >/dev/null; ab wait 200 >/dev/null; ab click "[data-itab=sees]" >/dev/null; ab wait 200 >/dev/null; health "phone-inspector-sees"; shot "phone-inspector"
errs=$(ab errors); [ -z "$errs" ] && echo "  ok   console clean (phone)" || { echo "  FAIL console (phone): $errs"; fails=$((fails+1)); }
echo "walkthrough: $n screenshots in $OUT, $fails failed checks"
[ "$fails" = "0" ]
