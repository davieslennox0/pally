"""Serves the DEMO_WALLET build on :8080 (SPA fallback) and proxies /api/* to the live backend. /video/* = this folder."""
import http.server, pathlib, socketserver, urllib.error, urllib.request

DIST = pathlib.Path("/tmp/pdemo/frontend/dist")
VIDEO = pathlib.Path(__file__).resolve().parent
UP = "https://pally-alpha.vercel.app"


class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _proxy(self):
        n = int(self.headers.get("content-length") or 0)
        body = self.rfile.read(n) if n else None
        hd = {k: v for k, v in self.headers.items() if k.lower() in ("content-type", "authorization", "accept")}
        req = urllib.request.Request(UP + self.path, data=body, method=self.command, headers=hd | {"user-agent": "pally-demo"})
        try:
            r = urllib.request.urlopen(req, timeout=60); code, data, ct = r.status, r.read(), r.headers.get("content-type", "")
        except urllib.error.HTTPError as e:
            code, data, ct = e.code, e.read(), e.headers.get("content-type", "")
        self.send_response(code); self.send_header("content-type", ct); self.send_header("content-length", str(len(data)))
        self.end_headers(); self.wfile.write(data)

    def do_POST(self):
        self._proxy()

    def do_GET(self):
        p = self.path.split("?")[0]
        if p.startswith("/api/"):
            return self._proxy()
        if p.startswith("/video/"):
            f = VIDEO / p[len("/video/"):]
        else:
            f = DIST / p.lstrip("/")
            if not f.is_file():
                f = DIST / "index.html"
        if not f.is_file():
            self.send_error(404); return
        data = f.read_bytes()
        self.send_response(200); self.send_header("content-type", self.guess_type(str(f)))
        self.send_header("content-length", str(len(data))); self.send_header("cache-control", "no-store"); self.end_headers()
        self.wfile.write(data)


class S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


S(("127.0.0.1", 8080), H).serve_forever()
