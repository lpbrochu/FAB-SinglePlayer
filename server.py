#!/usr/bin/env python3
"""
Local HTTP server for Flesh & Blood Single Player.
Serves static app files and provides `/api/fabrary` to assist importing
public Fabrary deck URLs without browser CORS errors.
"""

import argparse
import html
import http.server
import json
import os
import re
import socketserver
import urllib.error
import urllib.parse
import urllib.request


class FabRequestHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        # Keep console output quiet and clean
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/fabrary":
            self.handle_fabrary_proxy(parsed.query)
            return
        super().do_GET()

    def send_json(self, status_code, payload):
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def handle_fabrary_proxy(self, query_string):
        params = urllib.parse.parse_qs(query_string)
        deck_id = (params.get("deckId") or [""])[0].strip()
        if not re.match(r"^[A-Za-z0-9_-]{6,64}$", deck_id):
            self.send_json(400, {"error": "Invalid Fabrary deck ID."})
            return

        canonical_url = f"https://fabrary.net/decks/{deck_id}"
        api_key = os.environ.get("FABRARY_API_KEY", "").strip()

        # 1. Try Fabrary Athena API if FABRARY_API_KEY is configured (or open public route)
        api_endpoints = [f"https://athena.fabrary.net/v1/decks/{deck_id}"]
        for api_url in api_endpoints:
            headers = {
                "Accept": "application/json",
                "User-Agent": "FAB-SinglePlayer/1.0",
            }
            if api_key:
                headers["x-api-key"] = api_key
            try:
                req = urllib.request.Request(api_url, headers=headers)
                with urllib.request.urlopen(req, timeout=6) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                    if isinstance(data, dict) and (
                        "deckCards" in data or "cards" in data or "deck" in data
                    ):
                        self.send_json(200, {"deck": data})
                        return
            except Exception:
                pass

        # 2. Fetch public Fabrary HTML page and check for SSR __NEXT_DATA__ or JSON state
        try:
            req = urllib.request.Request(
                canonical_url,
                headers={
                    "Accept": "text/html,application/xhtml+xml",
                    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
                },
            )
            with urllib.request.urlopen(req, timeout=6) as resp:
                page = resp.read().decode("utf-8", errors="replace")

            next_match = re.search(
                r'<script[^>]+id=["\']__NEXT_DATA__["\'][^>]*>(.*?)</script>',
                page,
                re.S | re.I,
            )
            if next_match:
                next_json = json.loads(html.unescape(next_match.group(1)))
                props = next_json.get("props", {}).get("pageProps", {})
                deck_obj = props.get("deck") or props.get("initialDeck")
                if isinstance(deck_obj, dict) and (
                    "deckCards" in deck_obj or "cards" in deck_obj
                ):
                    self.send_json(200, {"deck": deck_obj})
                    return
        except urllib.error.URLError:
            pass
        except Exception:
            pass

        self.send_json(
            200,
            {
                "needsClipboardPaste": True,
                "deckId": deck_id,
                "url": canonical_url,
                "message": (
                    "Fabrary loads deck cards client-side (or requires FABRARY_API_KEY). "
                    "Click 'Open Deck on Fabrary', click Share/Export -> Copy Decklist, "
                    "then click 'Paste from Clipboard' below!"
                ),
            },
        )


class ReusableTCPServer(socketserver.TCPServer):
    allow_reuse_address = True


def main():
    parser = argparse.ArgumentParser(description="Flesh & Blood Single Player Server")
    parser.add_argument("port", nargs="?", type=int, default=8123)
    parser.add_argument("--bind", default="127.0.0.1")
    args = parser.parse_args()

    with ReusableTCPServer((args.bind, args.port), FabRequestHandler) as httpd:
        httpd.serve_forever()


if __name__ == "__main__":
    main()
