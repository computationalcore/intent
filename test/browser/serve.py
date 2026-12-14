"""Static server for the browser smoke test: the repo root with caching off.

`python -m http.server` sends Last-Modified, and a kept browser profile will reuse a
stale module across runs. `Cache-Control: no-store` keeps every run honest.

    python3 test/browser/serve.py [port]     # default 8765, binds 127.0.0.1
"""
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
