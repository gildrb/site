"""Serves dist/ with Pages-style extension resolution: /about -> about.html."""
import http.server
import os


os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "dist"))


class Handler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        resolved = super().translate_path(path)
        if resolved.endswith(".html") or os.path.isdir(resolved):
            return resolved
        candidate = resolved + ".html"
        if os.path.isfile(candidate):
            return candidate
        return resolved


class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = True


if __name__ == "__main__":
    Server(("127.0.0.1", 4173), Handler).serve_forever()
