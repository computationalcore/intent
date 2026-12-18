"""A local proxy that holds a model key so a browser page never does.

    python3 scripts/model-proxy.py [--port 8769] [--upstream URL] [--key-file FILE --key-path a.b.c]

The demo talks to http://127.0.0.1:8769/v1/chat/completions; the proxy forwards to
{upstream}/chat/completions with the Authorization header added here. The key comes from the
MODEL_KEY environment variable or from a JSON file (default: this pi installation's
~/.pi/agent/auth.json, field zai.key). It is never printed, logged, or sent anywhere but the
upstream. Only clients on this machine or on private networks are served.
"""
import argparse
import ipaddress
import json
import os
import socket
import sys
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# IPv4 first. This box resolves api.z.ai to IPv6 addresses it cannot reach, and urllib tries every
# address in turn until the timeout before it falls back to IPv4: one timeout per unreachable
# address (two on 2026-12-18, six the day before) was the 80-280 s every call seemed to take,
# which looked like a slow endpoint. curl and Node reach IPv4 in under half a second. Same here:
# IPv4 first, IPv6 only if IPv4 fails.
_getaddrinfo = socket.getaddrinfo


def _ipv4_first(host, *args, **kwargs):
    return sorted(_getaddrinfo(host, *args, **kwargs), key=lambda info: 0 if info[0] == socket.AF_INET else 1)


socket.getaddrinfo = _ipv4_first

CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization"}


def load_key(args):
    if os.environ.get("MODEL_KEY"):
        return os.environ["MODEL_KEY"].strip()
    path = os.path.expanduser(args.key_file)
    node = json.load(open(path))
    for part in args.key_path.split("."):
        node = node[part]
    return str(node).strip()


def private(ip):
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return a.is_loopback or a.is_private or a in ipaddress.ip_network("100.64.0.0/10")


class Handler(BaseHTTPRequestHandler):
    key = ""
    upstream = ""
    hits = []

    def log_message(self, *args):
        pass

    def _send(self, status, body=b"", ctype="application/json"):
        self.send_response(status)
        for k, v in CORS.items():
            self.send_header(k, v)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_OPTIONS(self):
        self._send(204)

    def do_GET(self):
        if self.path.rstrip("/") == "/v1/status":
            self._send(200, json.dumps({"ok": True, "upstream": self.upstream, "key": "present" if self.key else "MISSING", "calls": len(self.hits)}).encode())
        else:
            self._send(404)

    def do_POST(self):
        if not private(self.client_address[0]) or not self.key:
            return self._send(403, b'{"error": "not allowed"}')
        if self.path.rstrip("/") != "/v1/chat/completions":
            return self._send(404, b'{"error": "unknown path"}')
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(n)
        req = urllib.request.Request(self.upstream.rstrip("/") + "/chat/completions", data=body,
                                     headers={"Content-Type": "application/json", "Authorization": "Bearer " + self.key}, method="POST")
        t0 = time.time()
        ctype = "application/json"
        try:
            with urllib.request.urlopen(req, timeout=args.timeout) as res:
                status, ctype, data = res.status, res.headers.get("Content-Type", "application/json"), res.read()
        except urllib.error.HTTPError as e:
            status, ctype, data = e.code, e.headers.get("Content-Type", "application/json"), e.read()
        except Exception as e:  # noqa: BLE001
            status, data = 502, json.dumps({"error": "proxy: " + type(e).__name__}).encode()
        ms = int((time.time() - t0) * 1000)
        self.hits.append((status, ms))
        sys.stderr.write(f"model-proxy: {status} {ms} ms\n")   # the upstream's content type travels with the body (a stream stays a stream)
        self._send(status, data, ctype)

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8769)
    ap.add_argument("--bind", default="127.0.0.1")
    ap.add_argument("--timeout", type=int, default=60)   # connect + read, per call; a reading lands in ~3 s, a thinking one in 12-36 s (the minutes were IPv6, see above)
    ap.add_argument("--upstream", default="https://api.z.ai/api/coding/paas/v4")   # the coding-plan endpoint pi itself uses; the pay-as-you-go one is /api/paas/v4
    ap.add_argument("--key-file", default="~/.pi/agent/auth.json")
    ap.add_argument("--key-path", default="zai.key")
    args = ap.parse_args()
    Handler.key = load_key(args)
    Handler.upstream = args.upstream
    sys.stderr.write(f"model-proxy: listening on {args.bind}:{args.port}, upstream {args.upstream}, key {'present' if Handler.key else 'MISSING'}\n")
    ThreadingHTTPServer((args.bind, args.port), Handler).serve_forever()
