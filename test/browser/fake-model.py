"""A fake OpenAI-compatible chat endpoint for the demo's browser test.

    python3 test/browser/fake-model.py [port]        # default 8768, binds 127.0.0.1

POST /v1/chat/completions answers with a JSON decision whose basedOn cites point ids taken
from the packet it was sent, so the page's trail can be checked against real ids. The model
name picks the behaviour:
    fake        a low-confidence reading with a step citing the first real id and one bogus id, worded by the "model"
                (the page must show the step in the product's words)
    fake-bogus  a sure step citing only ids that do not exist (the trail must come out empty)
    fake-step   a high-confidence reading whose step does something (invoices), citing the first real id
    fake-none   a sure answer whose step is no act the product performs (the reading stands, the step is dropped)
    fake-junk   prose without JSON (the page must fall back to its local engine)

A request with "stream": true is answered as an event stream (delta.content chunks, then [DONE]), the way real
endpoints do; otherwise as one JSON body.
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
        data = body if isinstance(body, bytes) else (json.dumps(body) if body is not None else "").encode()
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
            content = json.dumps({"reading": "trying to get a refund", "confidence": "high",
                                  "step": {"label": "Start a refund request", "act": "refund", "basedOn": ["p999", "p1000"]}, "ask": None})
        elif model == "fake-none":
            content = json.dumps({"reading": "about to leave", "confidence": "high",
                                  "step": {"label": "Offer a discount", "act": "none", "basedOn": [first]}, "ask": None})
        elif model == "fake-step":
            content = json.dumps({"reading": "getting the paperwork together", "confidence": "high",
                                  "step": {"label": "Download all your invoices", "act": "invoices", "basedOn": [first]}, "ask": None})
        else:
            content = json.dumps({"reading": "weighing Pro monthly against annual", "confidence": "low",
                                  "step": {"label": "Show the two options side by side", "act": "compare", "basedOn": [first, "p999"]}, "ask": None})
        if req.get("stream"):                      # the way the page asks: data: chunks with delta.content, then [DONE]
            third = max(1, len(content) // 3)
            pieces = [content[:third], content[third:2 * third], content[2 * third:]]
            chunks = "".join("data: " + json.dumps({"id": "fake", "object": "chat.completion.chunk", "model": model, "choices": [{"index": 0, "delta": {"content": piece}, "finish_reason": None}]}) + "\n\n" for piece in pieces)
            chunks += "data: " + json.dumps({"id": "fake", "object": "chat.completion.chunk", "model": model, "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]}) + "\n\ndata: [DONE]\n\n"
            self._send(200, chunks.encode(), "text/event-stream")
            return
        self._send(200, {"id": "fake", "object": "chat.completion", "model": model,
                         "choices": [{"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}]})


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8768
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
