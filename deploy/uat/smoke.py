"""Exercise the loopback deployment without DNS changes or disabling TLS checks."""

import http.client
import json
from pathlib import Path
import re
import socket
import ssl

HOST = "portal.example.test"
CERT = Path(__file__).resolve().parent / ".env.tls" / "live" / HOST / "fullchain.pem"


def request(path, expected, *, secure=True):
    with socket.create_connection(("127.0.0.1", 443 if secure else 80), timeout=10) as raw:
        sock = ssl.create_default_context(cafile=str(CERT)).wrap_socket(
            raw, server_hostname=HOST
        ) if secure else raw
        with sock:
            sock.sendall(f"GET {path} HTTP/1.1\r\nHost: {HOST}\r\nConnection: close\r\n\r\n".encode())
            with http.client.HTTPResponse(sock) as response:
                response.begin()
                if response.status != expected:
                    raise RuntimeError(f"{path} returned {response.status}, expected {expected}")
                return response.headers, response.read()


def main():
    redirect, _ = request("/", 301, secure=False)
    if redirect.get("Location") != f"https://{HOST}/":
        raise RuntimeError("Unexpected redirect")
    headers, html = request("/", 200)
    if not headers.get("Strict-Transport-Security") or not headers.get("Content-Security-Policy-Report-Only"):
        raise RuntimeError("Missing HTTPS or CSP headers")
    asset = re.search(rb'src="(/assets/[^"]+\.js)"', html)
    if not asset or not request(asset[1].decode(), 200)[1]:
        raise RuntimeError("Missing frontend bundle")
    if json.loads(request("/api/health/", 200)[1]).get("status") != "ok":
        raise RuntimeError("API health check failed")
    request("/admin/login/", 200)
    request("/static/admin/css/base.css", 200)
    request("/assets/probe.js.map", 404)
    print("Redirect, HTTPS, headers, SPA, bundle, Django API, admin and static checks passed.")


if __name__ == "__main__":
    main()
