import os
import json
import threading
import http.client
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import tkinter as tk
from tkinter import messagebox
import ttkbootstrap as ttk
from ttkbootstrap.constants import *
from pyngrok import ngrok, conf

CONFIG_DIR = Path.home() / ".config" / "ollama-tunnel"
CONFIG_FILE = CONFIG_DIR / "config.json"


class OllamaProxyHandler(BaseHTTPRequestHandler):
    ollama_port = 11434
    log_callback = None

    def do_METHOD(self):
        content_length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(content_length) if content_length > 0 else None

        headers = {
            k: v
            for k, v in self.headers.items()
            if k.lower() not in ("host", "origin", "connection")
        }
        headers["Host"] = f"localhost:{self.ollama_port}"

        conn = http.client.HTTPConnection("127.0.0.1", self.ollama_port, timeout=300)
        try:
            conn.request(self.command, self.path, body=body, headers=headers)
            resp = conn.getresponse()

            self.send_response(resp.status)
            for k, v in resp.getheaders():
                if k.lower() not in ("transfer-encoding", "connection", "content-length"):
                    self.send_header(k, v)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "*")

            # Stream chunks directly to support real-time LLM token streaming
            if resp.getheader("Transfer-Encoding", "").lower() == "chunked":
                self.end_headers()
                while True:
                    chunk = resp.read(1024)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    self.wfile.flush()
            else:
                resp_body = resp.read()
                self.send_header("Content-Length", str(len(resp_body)))
                self.end_headers()
                self.wfile.write(resp_body)

            if self.log_callback:
                self.log_callback(f"[{resp.status}] {self.command} {self.path}")

        except Exception as e:
            err = f"Ollama connection failed: {e}".encode()
            self.send_response(502)
            self.send_header("Content-Length", str(len(err)))
            self.end_headers()
            self.wfile.write(err)
            if self.log_callback:
                self.log_callback(f"[502] {self.command} {self.path} -> {e}")
        finally:
            conn.close()

    do_GET = do_METHOD
    do_POST = do_METHOD
    do_PUT = do_METHOD
    do_DELETE = do_METHOD

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.end_headers()

    def log_message(self, format, *args):
        pass


class OllamaTunnelApp(ttk.Window):
    def __init__(self):
        super().__init__(themename="darkly")
        self.title("Ollama Public Server")
        self.geometry("540x520")
        self.resizable(False, False)

        self.server = None
        self.tunnel = None
        self.is_running = False

        self.token_var = tk.StringVar()
        self.ollama_port_var = tk.StringVar(value="11434")
        self.proxy_port_var = tk.StringVar(value="8080")
        self.url_var = tk.StringVar(value="Not connected")
        self.status_var = tk.StringVar(value="● Offline")

        self._load_config()
        self._build_ui()
        self.protocol("WM_DELETE_WINDOW", self._on_close)

    def _load_config(self):
        if CONFIG_FILE.exists():
            try:
                data = json.loads(CONFIG_FILE.read_text())
                self.token_var.set(data.get("ngrok_token", ""))
                self.ollama_port_var.set(str(data.get("ollama_port", "11434")))
                self.proxy_port_var.set(str(data.get("proxy_port", "8080")))
            except Exception:
                pass
        elif os.getenv("NGROK_TOKEN"):
            self.token_var.set(os.getenv("NGROK_TOKEN"))

    def _save_config(self):
        CONFIG_DIR.mkdir(parents=True, exist_ok=True)
        CONFIG_FILE.write_text(
            json.dumps(
                {
                    "ngrok_token": self.token_var.get().strip(),
                    "ollama_port": self.ollama_port_var.get().strip(),
                    "proxy_port": self.proxy_port_var.get().strip(),
                },
                indent=2,
            )
        )

    def _build_ui(self):
        container = ttk.Frame(self, padding=20)
        container.pack(fill=BOTH, expand=True)

        # Header
        header = ttk.Frame(container)
        header.pack(fill=X, pady=(0, 15))
        ttk.Label(header, text="Ollama Server Bridge", font=("Sans", 16, "bold")).pack(side=LEFT)
        self.status_label = ttk.Label(
            header, textvariable=self.status_var, font=("Sans", 11, "bold"), bootstyle="secondary"
        )
        self.status_label.pack(side=RIGHT)

        # Configuration Card
        cfg_frame = ttk.Labelframe(container, text="Connection Settings", padding=12)
        cfg_frame.pack(fill=X, pady=(0, 12))

        ttk.Label(cfg_frame, text="Ngrok Auth Token:").grid(row=0, column=0, sticky=W, pady=4)
        self.token_entry = ttk.Entry(cfg_frame, textvariable=self.token_var, show="*", width=38)
        self.token_entry.grid(row=0, column=1, columnspan=3, sticky=EW, padx=(8, 0), pady=4)

        ttk.Label(cfg_frame, text="Ollama Port:").grid(row=1, column=0, sticky=W, pady=4)
        self.ollama_entry = ttk.Entry(cfg_frame, textvariable=self.ollama_port_var, width=10)
        self.ollama_entry.grid(row=1, column=1, sticky=W, padx=(8, 15), pady=4)

        ttk.Label(cfg_frame, text="Proxy Port:").grid(row=1, column=2, sticky=W, pady=4)
        self.proxy_entry = ttk.Entry(cfg_frame, textvariable=self.proxy_port_var, width=10)
        self.proxy_entry.grid(row=1, column=3, sticky=W, padx=(8, 0), pady=4)

        cfg_frame.columnconfigure(1, weight=1)

        # Control Button
        self.toggle_btn = ttk.Button(
            container,
            text="Start Server",
            bootstyle="success",
            command=self._toggle_server,
            padding=10,
        )
        self.toggle_btn.pack(fill=X, pady=(0, 12))

        # Endpoint URL Card
        url_frame = ttk.Labelframe(container, text="Public Endpoint URL", padding=12)
        url_frame.pack(fill=X, pady=(0, 12))

        self.url_entry = ttk.Entry(
            url_frame, textvariable=self.url_var, state="readonly", font=("Monospace", 10)
        )
        self.url_entry.pack(side=LEFT, fill=X, expand=True, padx=(0, 8))

        self.copy_btn = ttk.Button(
            url_frame, text="Copy", bootstyle="info-outline", command=self._copy_url, state=DISABLED
        )
        self.copy_btn.pack(side=RIGHT)

        # Activity Log
        log_frame = ttk.Labelframe(container, text="Live Traffic & Status Log", padding=8)
        log_frame.pack(fill=BOTH, expand=True)

        self.log_box = tk.Text(
            log_frame, height=8, state=DISABLED, bg="#1a1a1a", fg="#dcdcdc", font=("Monospace", 9), relief=FLAT
        )
        self.log_box.pack(fill=BOTH, expand=True)

    def _log(self, msg):
        def append():
            self.log_box.config(state=NORMAL)
            self.log_box.insert(END, msg + "\n")
            self.log_box.see(END)
            self.log_box.config(state=DISABLED)

        self.after(0, append)

    def _copy_url(self):
        self.clipboard_clear()
        self.clipboard_append(self.url_var.get())
        self._log("Copied public URL to clipboard.")

    def _set_inputs_state(self, state):
        self.token_entry.config(state=state)
        self.ollama_entry.config(state=state)
        self.proxy_entry.config(state=state)

    def _toggle_server(self):
        if not self.is_running:
            self._start_server()
        else:
            self._stop_server()

    def _check_ollama_alive(self, port):
        try:
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
            conn.request("GET", "/")
            resp = conn.getresponse()
            conn.close()
            return resp.status == 200
        except Exception:
            return False

    def _start_server(self):
        token = self.token_var.get().strip()
        if not token:
            messagebox.showerror("Missing Token", "Please enter your Ngrok Auth Token.")
            return

        try:
            ollama_port = int(self.ollama_port_var.get().strip())
            proxy_port = int(self.proxy_port_var.get().strip())
        except ValueError:
            messagebox.showerror("Invalid Port", "Ports must be valid numbers.")
            return

        if not self._check_ollama_alive(ollama_port):
            self._log(f"Warning: Ollama not detected on port {ollama_port}. Ensure 'ollama serve' is running.")

        self._save_config()
        self._set_inputs_state(DISABLED)
        self.toggle_btn.config(state=DISABLED, text="Connecting...")
        self.status_var.set("● Starting...")
        self.status_label.config(bootstyle="warning")

        def worker():
            try:
                OllamaProxyHandler.ollama_port = ollama_port
                OllamaProxyHandler.log_callback = self._log

                self.server = ThreadingHTTPServer(("127.0.0.1", proxy_port), OllamaProxyHandler)
                threading.Thread(target=self.server.serve_forever, daemon=True).start()

                conf.get_default().auth_token = token
                self.tunnel = ngrok.connect(proxy_port)
                public_url = self.tunnel.public_url

                self.after(0, lambda: self._on_started(public_url))
            except Exception as e:
                self.after(0, lambda: self._on_start_failed(str(e)))

        threading.Thread(target=worker, daemon=True).start()

    def _on_started(self, public_url):
        self.is_running = True
        self.url_var.set(public_url)
        self.status_var.set("● Online")
        self.status_label.config(bootstyle="success")
        self.toggle_btn.config(state=NORMAL, text="Stop Server", bootstyle="danger")
        self.copy_btn.config(state=NORMAL)
        self._log(f"Tunnel active: {public_url}")

    def _on_start_failed(self, error_msg):
        self._cleanup_network()
        self._set_inputs_state(NORMAL)
        self.status_var.set("● Offline")
        self.status_label.config(bootstyle="secondary")
        self.toggle_btn.config(state=NORMAL, text="Start Server", bootstyle="success")
        self._log(f"Error: {error_msg}")
        messagebox.showerror("Connection Failed", error_msg)

    def _cleanup_network(self):
        try:
            if self.tunnel:
                ngrok.disconnect(self.tunnel.public_url)
            ngrok.kill()
        except Exception:
            pass
        if self.server:
            try:
                self.server.shutdown()
                self.server.server_close()
            except Exception:
                pass
        self.tunnel = None
        self.server = None

    def _stop_server(self):
        self.toggle_btn.config(state=DISABLED, text="Stopping...")
        self.status_var.set("● Stopping...")
        self.status_label.config(bootstyle="warning")

        def worker():
            self._cleanup_network()
            self.after(0, self._on_stopped)

        threading.Thread(target=worker, daemon=True).start()

    def _on_stopped(self):
        self.is_running = False
        self.url_var.set("Not connected")
        self.status_var.set("● Offline")
        self.status_label.config(bootstyle="secondary")
        self.toggle_btn.config(state=NORMAL, text="Start Server", bootstyle="success")
        self.copy_btn.config(state=DISABLED)
        self._set_inputs_state(NORMAL)
        self._log("Server and tunnel stopped.")

    def _on_close(self):
        if self.is_running:
            self._cleanup_network()
        self.destroy()


if __name__ == "__main__":
    app = OllamaTunnelApp()
    app.mainloop()