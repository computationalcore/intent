"""A fake OpenAI-compatible chat endpoint for the demo's browser test.

    python3 test/browser/fake-model.py [port]        # default 8768, binds 127.0.0.1

POST /v1/chat/completions answers with a JSON decision whose basedOn cites point ids taken
from the packet it was sent, so the page's trail can be checked against real ids. The model
name picks the behaviour:
    fake        a low-confidence reading with a step citing the first real id and one bogus id
    fake-bogus  a step citing only ids that do not exist (the trail must come out empty)
    fake-junk   prose without JSON (the page must fall back to its local engine)
"""
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization"}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _send(self, status, body=None, ctype="application/json"):
        data = (json.dumps(body) if body is not None else "").encode()
        self.send_response(status)
        for k, v in CORS.items():
            self.send_header(k, v)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if data:
            self.wfile.write(data)

    def do_OPTIONS(self):
        self._send(204)

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        req = json.loads(self.rfile.read(n) or b"{}")
        model = req.get("model", "fake")
        user = json.loads(req["messages"][-1]["content"]) if req.get("messages") else {}
        pts = (user.get("packet") or {}).get("points") or []
        first = pts[0]["id"] if pts else "p1"
        if model == "fake-junk":
            content = "Sure! It looks like the user is comparing plans. Here is what I would do next..."
        elif model == "fake-bogus":
            content = json.dumps({"reading": "about to leave", "confidence": "high",
                                  "step": {"label": "Offer a discount", "act": "none", "basedOn": ["p999", "p1000"]}, "ask": None})
        else:
            content = json.dumps({"reading": "weighing Pro monthly against annual", "confidence": "low",
                                  "step": {"label": "Show the two options side by side", "act": "compare", "basedOn": [first, "p999"]}, "ask": None})
        self._send(200, {"id": "fake", "object": "chat.completion", "model": model,
                         "choices": [{"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}]})


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8768
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
