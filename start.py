#!/usr/bin/env python3
"""Serves RC Drift to a Quest on the same Wi-Fi. Press Ctrl+C to stop.

--local   only this computer can open it (Mac preview, or a Quest on USB)
"""
import functools
import http.server
import json
import pathlib
import shutil
import socket
import ssl
import subprocess
import sys
import threading

HERE = pathlib.Path(__file__).resolve().parent
CERTS = HERE / ".cert"
SCAN = HERE / "room-scan.json"  # what the headset sees of your room, if you choose Save scan
HTTP_PORT, HTTPS_PORT = 8080, 8443


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        size = int(self.headers.get("Content-Length") or 0)
        ok = self.path == "/scan" and 0 < size < 8_000_000
        if ok:
            try:
                SCAN.write_text(json.dumps(json.loads(self.rfile.read(size))))
            except (ValueError, OSError):
                ok = False
        self.send_response(204 if ok else 400)
        self.end_headers()

    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    def handle_error(self, request, client_address):
        pass  # browsers drop connections while the certificate warning is showing


def lan_address():
    """This computer's Wi-Fi address. Connecting a UDP socket sends nothing."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 9))
            return s.getsockname()[0]
        except OSError:
            return None


def certificate(ip):
    """WebXR needs https, so make a certificate that stays on this computer."""
    cert, key = CERTS / f"{ip}.pem", CERTS / f"{ip}.key"
    if not (cert.exists() and key.exists()):
        CERTS.mkdir(mode=0o700, exist_ok=True)
        subprocess.run(
            ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "365",
             "-subj", "/CN=RC Drift", "-addext", f"subjectAltName=IP:{ip}",
             "-keyout", str(key), "-out", str(cert)],
            check=True, capture_output=True)
        key.chmod(0o600)
    return cert, key


def quest_over_usb():
    """If a Quest is plugged in with USB debugging on, let it open this server directly."""
    if not shutil.which("adb"):
        return False
    try:
        run = lambda *a: subprocess.run(["adb", *a], capture_output=True, text=True, timeout=10).stdout
        for line in run("devices").splitlines()[1:]:
            serial, _, state = line.partition("\t")
            if state.strip() == "device" and "Quest" in run("-s", serial, "shell", "getprop", "ro.product.model"):
                run("-s", serial, "reverse", f"tcp:{HTTP_PORT}", f"tcp:{HTTP_PORT}")
                run("-s", serial, "shell", "am", "start", "-a", "android.intent.action.VIEW",
                    "-d", f"http://localhost:{HTTP_PORT}")
                return True
    except (OSError, subprocess.SubprocessError):
        pass
    return False


def serve(host, port, cert=None):
    try:
        server = Server((host, port), functools.partial(Handler, directory=str(HERE / "app")))
    except OSError:
        sys.exit(f"Port {port} is busy. Is RC Drift already running in another window?")
    if cert:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(*cert)
        # Handshake in each connection's own thread, so one stalled client can't block the rest.
        server.socket = context.wrap_socket(server.socket, server_side=True, do_handshake_on_connect=False)
    threading.Thread(target=server.serve_forever, daemon=True).start()


def main():
    serve("127.0.0.1", HTTP_PORT)
    print("\nRC Drift is running. Leave this window open.\n")
    print(f"  Preview on this Mac:  http://localhost:{HTTP_PORT}")
    if "--local" not in sys.argv:
        ip = lan_address()
        if ip:
            serve("0.0.0.0", HTTPS_PORT, certificate(ip))
            print(f"  On your Quest:        https://{ip}:{HTTPS_PORT}")
            print("\nThe Quest browser will warn that the connection isn't private, because this")
            print("Mac made its own certificate. Choose Advanced, then Proceed.")
        else:
            print("  No Wi-Fi found, so the Quest can't connect yet.")
        if quest_over_usb():
            print("\nYour Quest is on USB, so I opened the game in its browser.")
    print("\nPress Ctrl+C to stop.", flush=True)
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
