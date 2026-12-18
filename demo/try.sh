#!/usr/bin/env bash
# The demo with a real model in the loop, without touching a key.
#   bash demo/try.sh                 # MODEL=glm-5.3-flash by default; bind=0.0.0.0 so a phone/laptop on your network can open it
#   BIND=127.0.0.1 bash demo/try.sh  # this machine only
# Starts: the demo (http://<host>:8767/demo/) already armed with the model, and a key proxy on 8769 that
# reads the key from this pi installation (~/.pi/agent/auth.json, zai.key) or $MODEL_KEY. The key never
# reaches the browser. Ctrl-C stops both.
set -u
cd "$(dirname "$0")/.."
PORT=8767; MPORT=8769; MODEL="${MODEL:-glm-5.3-flash}"; BIND="${BIND:-0.0.0.0}"
# another provider: MODEL_KEY=sk-... UPSTREAM=https://openrouter.ai/api/v1 MODEL=vendor/model bash demo/try.sh
for p in $PORT $MPORT; do ss -ltn 2>/dev/null | grep -q ":$p " && { echo "port $p is busy; stop whatever uses it first" >&2; exit 2; }; done
[ -f test/browser/.marker ] && rm -f test/browser/.marker
exec 3>&2
python3 test/browser/serve.py "$PORT" "$BIND" >/dev/null 2>&1 & S=$!
python3 scripts/model-proxy.py --port "$MPORT" --bind "$BIND" ${UPSTREAM:+--upstream "$UPSTREAM"} 2>&1 | grep --line-buffered -v "^$" >&3 & M=$!
trap 'kill $S $M 2>/dev/null; pkill -P $M 2>/dev/null' EXIT
sleep 0.7
HOST="${HOSTNAME_HINT:-wood.lab.jbvsmo.com}"      # the name this machine is reached by (tailnet); an IP works too
# nothink=1: the page cannot see z.ai behind the proxy, and its reasoning model thinks for 12-36 s before a reading (~3 s without)
NT=""; case "${UPSTREAM:-https://api.z.ai/api/coding/paas/v4}" in *z.ai*|*bigmodel.cn*) NT="&nothink=1" ;; esac
Q="?base=http://$HOST:$MPORT/v1&model=$MODEL&use=1$NT${WAIT:+&wait=$WAIT}"   # WAIT=<seconds>: more rope for a slow endpoint than the page's own 45 s
echo "demo, model armed : http://$HOST:$PORT/demo/$Q"
echo "  (on this machine : http://127.0.0.1:$PORT/demo/?base=http://127.0.0.1:$MPORT/v1&model=$MODEL&use=1$NT${WAIT:+&wait=$WAIT} )"
echo "model status      : curl -s http://127.0.0.1:$MPORT/v1/status"
wait
