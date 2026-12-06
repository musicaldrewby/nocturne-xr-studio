#!/usr/bin/env python3
"""
Nocturne XR Studio — Local Development Server (HTTP + HTTPS)

Serves:
  - HTTP  on http://localhost:8080        (Desktop & PCVR — localhost is a secure context)
  - HTTPS on https://<LAN-IP>:8443        (Meta Quest 3 Standalone Browser over Wi-Fi)

Auto-generates a self-signed certificate using OpenSSL (included with Git for Windows)
so WebXR, AudioWorklet, and WebMIDI work seamlessly on Quest 3 standalone.
"""

import http.server
import os
import shutil
import socket
import ssl
import subprocess
import sys
import threading

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
CERT_DIR = os.path.join(ROOT_DIR, ".certs")
CERT_FILE = os.path.join(CERT_DIR, "studio.crt")
KEY_FILE = os.path.join(CERT_DIR, "studio.key")

HTTP_PORT = int(os.environ.get("STUDIO_HTTP_PORT", "8080"))
HTTPS_PORT = int(os.environ.get("STUDIO_HTTPS_PORT", "8443"))


def get_lan_ip() -> str:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"


def find_openssl() -> str | None:
    found = shutil.which("openssl")
    if found:
        return found
    candidates = [
        r"C:\Program Files\Git\usr\bin\openssl.exe",
        r"C:\Program Files\Git\mingw64\bin\openssl.exe",
        r"C:\Program Files\OpenSSL-Win64\bin\openssl.exe",
    ]
    for path in candidates:
        if os.path.isfile(path):
            return path
    return None


def ensure_certificate(lan_ip: str) -> bool:
    if os.path.isfile(CERT_FILE) and os.path.isfile(KEY_FILE):
        return True
    openssl = find_openssl()
    if not openssl:
        print("[warn] OpenSSL not found; skipping HTTPS server (HTTP localhost still works).")
        return False
    os.makedirs(CERT_DIR, exist_ok=True)
    cnf_path = os.path.join(CERT_DIR, "openssl.cnf")
    san = f"DNS:localhost,IP:127.0.0.1,IP:{lan_ip}"
    with open(cnf_path, "w", encoding="utf-8") as f:
        f.write(
            "[req]\n"
            "distinguished_name = dn\n"
            "x509_extensions = v3_req\n"
            "prompt = no\n"
            "[dn]\n"
            "CN = Nocturne XR Studio\n"
            "[v3_req]\n"
            "keyUsage = critical, digitalSignature, keyEncipherment\n"
            "extendedKeyUsage = serverAuth\n"
            f"subjectAltName = {san}\n"
        )
    cmd = [
        openssl, "req", "-x509", "-nodes", "-days", "365",
        "-newkey", "rsa:2048",
        "-keyout", KEY_FILE,
        "-out", CERT_FILE,
        "-config", cnf_path,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        print(f"[warn] Failed to generate cert: {res.stderr.strip()}")
        return False
    return True


class StudioRequestHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".wasm": "application/wasm",
        ".wav": "audio/wav",
        ".svg": "image/svg+xml",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        super().end_headers()

    def log_message(self, format, *args):
        if os.environ.get("STUDIO_VERBOSE"):
            super().log_message(format, *args)


def main():
    lan_ip = get_lan_ip()
    http_server = http.server.ThreadingHTTPServer(("127.0.0.1", HTTP_PORT), StudioRequestHandler)
    threads = [
        threading.Thread(target=http_server.serve_forever, daemon=True)
    ]

    https_server = None
    if ensure_certificate(lan_ip):
        https_server = http.server.ThreadingHTTPServer(("0.0.0.0", HTTPS_PORT), StudioRequestHandler)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=CERT_FILE, keyfile=KEY_FILE)
        https_server.socket = ctx.wrap_socket(https_server.socket, server_side=True)
        threads.append(threading.Thread(target=https_server.serve_forever, daemon=True))

    for t in threads:
        t.start()

    print("\n============================================================")
    print("  NOCTURNE XR STUDIO — Ready")
    print("============================================================")
    print(f"  Desktop / PCVR : http://localhost:{HTTP_PORT}")
    if https_server:
        print(f"  Quest 3 (Wi-Fi): https://{lan_ip}:{HTTPS_PORT}")
        print("  (On Quest 3 Browser, tap Advanced -> Proceed on local cert)")
    print("  Press Ctrl+C to stop.")
    print("============================================================\n", flush=True)

    try:
        while True:
            threading.Event().wait(1.0)
    except KeyboardInterrupt:
        print("\nShutting down Nocturne XR Studio server...")
        http_server.shutdown()
        if https_server:
            https_server.shutdown()


if __name__ == "__main__":
    main()
