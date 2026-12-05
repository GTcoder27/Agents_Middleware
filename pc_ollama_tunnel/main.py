import os
import sys
import json
import time
import threading
import http.client
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from PyQt6.QtCore import Qt, QThread, pyqtSignal, QTimer
from PyQt6.QtGui import QFont, QClipboard
from PyQt6.QtWidgets import (
    QApplication,
    QMainWindow,
    QWidget,
    QVBoxLayout,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QPushButton,
    QFrame,
    QTextEdit,
    QMessageBox,
    QSizePolicy,
)
from pyngrok import ngrok, conf

CONFIG_DIR = Path.home() / ".config" / "ollama-tunnel"
CONFIG_FILE = CONFIG_DIR / "config.json"


class OllamaProxyHandler(BaseHTTPRequestHandler):
    ollama_port = 11434
    on_request_callback = None

    def do_METHOD(self):
        start_time = time.time()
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

            elapsed = int((time.time() - start_time) * 1000)
            elapsed = int((time.time() - start_time) * 1000)
            if OllamaProxyHandler.on_request_callback:
                OllamaProxyHandler.on_request_callback(resp.status, self.command, self.path, elapsed)

        except Exception as e:
            err = f"Ollama connection failed: {e}".encode()
            self.send_response(502)
            self.send_header("Content-Length", str(len(err)))
            self.end_headers()
            self.wfile.write(err)
            if OllamaProxyHandler.on_request_callback:
                OllamaProxyHandler.on_request_callback(502, self.command, f"{self.path} ({e})", 0)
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


class TunnelWorker(QThread):
    started_signal = pyqtSignal(str)
    error_signal = pyqtSignal(str)

    def __init__(self, token: str, ollama_port: int, proxy_port: int, request_cb):
        super().__init__()
        self.token = token
        self.ollama_port = ollama_port
        self.proxy_port = proxy_port
        self.request_cb = request_cb
        self.server = None
        self.tunnel = None

    def run(self):
        try:
            OllamaProxyHandler.ollama_port = self.ollama_port
            OllamaProxyHandler.on_request_callback = staticmethod(self.request_cb)

            self.server = ThreadingHTTPServer(("127.0.0.1", self.proxy_port), OllamaProxyHandler)
            threading.Thread(target=self.server.serve_forever, daemon=True).start()

            conf.get_default().auth_token = self.token
            self.tunnel = ngrok.connect(self.proxy_port)
            self.started_signal.emit(self.tunnel.public_url)
        except Exception as e:
            self.stop_services()
            self.error_signal.emit(str(e))

    def stop_services(self):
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


class OllamaServerWindow(QMainWindow):
    log_signal = pyqtSignal(int, str, str, int)

    def __init__(self):
        super().__init__()
        self.setWindowTitle("Ollama Public Bridge")
        self.setMinimumSize(720, 660)
        self.resize(780, 720)

        self.worker = None
        self.is_running = False
        self.request_count = 0

        self.log_signal.connect(self._handle_request_log)

        self._apply_stylesheet()
        self._build_ui()
        self._load_config()

        # Periodically check local Ollama daemon status
        self.health_timer = QTimer(self)
        self.health_timer.timeout.connect(self._check_local_ollama)
        self.health_timer.start(4000)
        self._check_local_ollama()

    def _apply_stylesheet(self):
        self.setStyleSheet("""
            QMainWindow, QWidget#Root {
                background-color: #0f1117;
                color: #e2e8f0;
                font-family: 'Inter', 'Ubuntu', 'Cantarell', sans-serif;
            }
            QFrame#Card {
                background-color: #161b26;
                border: 1px solid #262f40;
                border-radius: 14px;
            }
            QLabel#Title {
                font-size: 22px;
                font-weight: 700;
                color: #f8fafc;
            }
            QLabel#Subtitle {
                font-size: 13px;
                color: #94a3b8;
            }
            QLabel#SectionHeader {
                font-size: 12px;
                font-weight: 700;
                letter-spacing: 0.8px;
                color: #94a3b8;
                text-transform: uppercase;
            }
            QLabel#FieldLabel {
                font-size: 13px;
                font-weight: 500;
                color: #cbd5e1;
            }
            QLineEdit {
                background-color: #0d1017;
                border: 1px solid #2d3748;
                border-radius: 8px;
                padding: 10px 12px;
                font-size: 14px;
                color: #f1f5f9;
            }
            QLineEdit:focus {
                border: 1px solid #38bdf8;
            }
            QLineEdit:disabled {
                color: #64748b;
                background-color: #11151f;
            }
            QLineEdit#UrlBox {
                font-family: 'JetBrains Mono', 'Ubuntu Mono', monospace;
                font-size: 14px;
                color: #38bdf8;
                background-color: #0b0e14;
                border: 1px solid #1e293b;
            }
            QPushButton#PrimaryBtn {
                background-color: #10b981;
                color: #052e16;
                border: none;
                border-radius: 10px;
                padding: 13px;
                font-size: 15px;
                font-weight: 700;
            }
            QPushButton#PrimaryBtn:hover {
                background-color: #34d399;
            }
            QPushButton#StopBtn {
                background-color: #ef4444;
                color: #ffffff;
                border: none;
                border-radius: 10px;
                padding: 13px;
                font-size: 15px;
                font-weight: 700;
            }
            QPushButton#StopBtn:hover {
                background-color: #f87171;
            }
            QPushButton#SecondaryBtn {
                background-color: #1e293b;
                color: #e2e8f0;
                border: 1px solid #334155;
                border-radius: 8px;
                padding: 9px 14px;
                font-size: 13px;
                font-weight: 600;
            }
            QPushButton#SecondaryBtn:hover {
                background-color: #334155;
            }
            QPushButton#SecondaryBtn:disabled {
                color: #475569;
                border-color: #1e293b;
            }
            QTextEdit#LogView {
                background-color: #0b0e14;
                border: 1px solid #1e293b;
                border-radius: 8px;
                padding: 10px;
                font-family: 'JetBrains Mono', 'Ubuntu Mono', monospace;
                font-size: 12px;
                color: #cbd5e1;
            }
        """)

    def _build_ui(self):
        root = QWidget()
        root.setObjectName("Root")
        self.setCentralWidget(root)

        main_layout = QVBoxLayout(root)
        main_layout.setContentsMargins(28, 24, 28, 24)
        main_layout.setSpacing(18)

        # --- Top Header Bar ---
        header_layout = QHBoxLayout()
        title_col = QVBoxLayout()
        title_col.setSpacing(2)

        title_lbl = QLabel("Ollama Public Bridge")
        title_lbl.setObjectName("Title")
        sub_lbl = QLabel("Expose your local LLM engine securely via Ngrok HTTPS tunnel")
        sub_lbl.setObjectName("Subtitle")

        title_col.addWidget(title_lbl)
        title_col.addWidget(sub_lbl)
        header_layout.addLayout(title_col)
        header_layout.addStretch()

        self.status_pill = QLabel("●  OFFLINE")
        self.status_pill.setStyleSheet("""
            background-color: #1e293b;
            color: #94a3b8;
            border: 1px solid #334155;
            border-radius: 14px;
            padding: 6px 14px;
            font-size: 12px;
            font-weight: 700;
        """)
        header_layout.addWidget(self.status_pill, alignment=Qt.AlignmentFlag.AlignVCenter)
        main_layout.addLayout(header_layout)

        # --- Local Engine & Metrics Strip ---
        status_card = QFrame()
        status_card.setObjectName("Card")
        status_row = QHBoxLayout(status_card)
        status_row.setContentsMargins(18, 14, 18, 14)

        self.ollama_status_lbl = QLabel("Checking local Ollama...")
        self.ollama_status_lbl.setStyleSheet("font-size: 13px; font-weight: 600; color: #94a3b8;")

        self.req_counter_lbl = QLabel("Requests Served: 0")
        self.req_counter_lbl.setStyleSheet("font-size: 13px; font-weight: 600; color: #94a3b8;")

        status_row.addWidget(self.ollama_status_lbl)
        status_row.addStretch()
        status_row.addWidget(self.req_counter_lbl)
        main_layout.addWidget(status_card)

        # --- Configuration Card ---
        cfg_card = QFrame()
        cfg_card.setObjectName("Card")
        cfg_layout = QVBoxLayout(cfg_card)
        cfg_layout.setContentsMargins(20, 18, 20, 20)
        cfg_layout.setSpacing(14)

        cfg_header = QLabel("CONNECTION SETTINGS")
        cfg_header.setObjectName("SectionHeader")
        cfg_layout.addWidget(cfg_header)

        # Token row
        token_lbl = QLabel("Ngrok Auth Token")
        token_lbl.setObjectName("FieldLabel")
        cfg_layout.addWidget(token_lbl)

        token_row = QHBoxLayout()
        token_row.setSpacing(8)
        self.token_input = QLineEdit()
        self.token_input.setEchoMode(QLineEdit.EchoMode.Password)
        self.token_input.setPlaceholderText("Paste your Ngrok authtoken here...")

        self.eye_btn = QPushButton("Show")
        self.eye_btn.setObjectName("SecondaryBtn")
        self.eye_btn.setFixedWidth(75)
        self.eye_btn.clicked.connect(self._toggle_token_visibility)

        token_row.addWidget(self.token_input)
        token_row.addWidget(self.eye_btn)
        cfg_layout.addLayout(token_row)

        # Ports row
        ports_row = QHBoxLayout()
        ports_row.setSpacing(16)

        ollama_col = QVBoxLayout()
        ollama_col.setSpacing(6)
        o_lbl = QLabel("Local Ollama Port")
        o_lbl.setObjectName("FieldLabel")
        self.ollama_port_input = QLineEdit("11434")
        ollama_col.addWidget(o_lbl)
        ollama_col.addWidget(self.ollama_port_input)

        proxy_col = QVBoxLayout()
        proxy_col.setSpacing(6)
        p_lbl = QLabel("Local Bridge Port")
        p_lbl.setObjectName("FieldLabel")
        self.proxy_port_input = QLineEdit("8080")
        proxy_col.addWidget(p_lbl)
        proxy_col.addWidget(self.proxy_port_input)

        ports_row.addLayout(ollama_col)
        ports_row.addLayout(proxy_col)
        cfg_layout.addLayout(ports_row)

        main_layout.addWidget(cfg_card)

        # --- Start / Stop Action Button ---
        self.action_btn = QPushButton("Start Public Server")
        self.action_btn.setObjectName("PrimaryBtn")
        self.action_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.action_btn.clicked.connect(self._toggle_server)
        main_layout.addWidget(self.action_btn)

        # --- Public Endpoint Card ---
        url_card = QFrame()
        url_card.setObjectName("Card")
        url_layout = QVBoxLayout(url_card)
        url_layout.setContentsMargins(20, 16, 20, 18)
        url_layout.setSpacing(10)

        url_header = QLabel("PUBLIC API ENDPOINT")
        url_header.setObjectName("SectionHeader")
        url_layout.addWidget(url_header)

        url_row = QHBoxLayout()
        url_row.setSpacing(10)

        self.url_display = QLineEdit("Server offline — click Start to generate URL")
        self.url_display.setObjectName("UrlBox")
        self.url_display.setReadOnly(True)

        self.copy_btn = QPushButton("Copy URL")
        self.copy_btn.setObjectName("SecondaryBtn")
        self.copy_btn.setEnabled(False)
        self.copy_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.copy_btn.clicked.connect(self._copy_url)

        url_row.addWidget(self.url_display)
        url_row.addWidget(self.copy_btn)
        url_layout.addLayout(url_row)

        main_layout.addWidget(url_card)

        # --- Live Traffic Log ---
        log_card = QFrame()
        log_card.setObjectName("Card")
        log_layout = QVBoxLayout(log_card)
        log_layout.setContentsMargins(20, 16, 20, 18)
        log_layout.setSpacing(10)

        log_top = QHBoxLayout()
        log_header = QLabel("LIVE TRAFFIC LOG")
        log_header.setObjectName("SectionHeader")
        clear_btn = QPushButton("Clear")
        clear_btn.setObjectName("SecondaryBtn")
        clear_btn.setStyleSheet("padding: 4px 10px; font-size: 11px;")
        clear_btn.clicked.connect(lambda: self.log_view.clear())

        log_top.addWidget(log_header)
        log_top.addStretch()
        log_top.addWidget(clear_btn)
        log_layout.addLayout(log_top)

        self.log_view = QTextEdit()
        self.log_view.setObjectName("LogView")
        self.log_view.setReadOnly(True)
        self.log_view.setMinimumHeight(120)
        log_layout.addWidget(self.log_view)

        main_layout.addWidget(log_card, stretch=1)

    def _toggle_token_visibility(self):
        if self.token_input.echoMode() == QLineEdit.EchoMode.Password:
            self.token_input.setEchoMode(QLineEdit.EchoMode.Normal)
            self.eye_btn.setText("Hide")
        else:
            self.token_input.setEchoMode(QLineEdit.EchoMode.Password)
            self.eye_btn.setText("Show")

    def _load_config(self):
        if CONFIG_FILE.exists():
            try:
                data = json.loads(CONFIG_FILE.read_text())
                self.token_input.setText(data.get("ngrok_token", ""))
                self.ollama_port_input.setText(str(data.get("ollama_port", "11434")))
                self.proxy_port_input.setText(str(data.get("proxy_port", "8080")))
            except Exception:
                pass
        elif os.getenv("NGROK_TOKEN"):
            self.token_input.setText(os.getenv("NGROK_TOKEN"))

    def _save_config(self):
        CONFIG_DIR.mkdir(parents=True, exist_ok=True)
        CONFIG_FILE.write_text(
            json.dumps(
                {
                    "ngrok_token": self.token_input.text().strip(),
                    "ollama_port": self.ollama_port_input.text().strip(),
                    "proxy_port": self.proxy_port_input.text().strip(),
                },
                indent=2,
            )
        )

    def _check_local_ollama(self):
        try:
            port = int(self.ollama_port_input.text().strip() or 11434)
        except ValueError:
            port = 11434

        def probe():
            try:
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=1.5)
                conn.request("GET", "/api/tags")
                resp = conn.getresponse()
                raw = resp.read().decode("utf-8", errors="ignore")
                conn.close()
                if resp.status == 200:
                    models = [m["name"] for m in json.loads(raw).get("models", [])]
                    summary = f"●  Ollama Ready ({len(models)} models available)"
                    color = "#10b981"
                else:
                    summary = f"●  Ollama responded with HTTP {resp.status}"
                    color = "#f59e0b"
            except Exception:
                summary = f"●  Ollama Not Detected on port {port}"
                color = "#ef4444"

            QTimer.singleShot(
                0,
                lambda: self.ollama_status_lbl.setText(summary)
                or self.ollama_status_lbl.setStyleSheet(
                    f"font-size: 13px; font-weight: 600; color: {color};"
                ),
            )

        threading.Thread(target=probe, daemon=True).start()

    def _append_log(self, html_msg: str):
        ts = time.strftime("%H:%M:%S")
        self.log_view.append(f"<span style='color:#64748b;'>[{ts}]</span> {html_msg}")

    def _handle_request_log(self, status: int, method: str, path: str, elapsed_ms: int):
        self.request_count += 1
        self.req_counter_lbl.setText(f"Requests Served: {self.request_count}")
        color = "#10b981" if 200 <= status < 300 else "#ef4444"
        self._append_log(
            f"<span style='color:{color}; font-weight:bold;'>[{status}]</span> "
            f"<span style='color:#38bdf8;'>{method}</span> {path} "
            f"<span style='color:#64748b;'>({elapsed_ms} ms)</span>"
        )

    def _toggle_server(self):
        if not self.is_running:
            self._start_server()
        else:
            self._stop_server()

    def _start_server(self):
        token = self.token_input.text().strip()
        if not token:
            QMessageBox.warning(self, "Missing Token", "Please enter your Ngrok Auth Token.")
            return

        try:
            ollama_port = int(self.ollama_port_input.text().strip())
            proxy_port = int(self.proxy_port_input.text().strip())
        except ValueError:
            QMessageBox.warning(self, "Invalid Ports", "Ollama and Bridge ports must be numbers.")
            return

        self._save_config()
        self._set_inputs_enabled(False)
        self.action_btn.setEnabled(False)
        self.action_btn.setText("Establishing Tunnel...")
        self.status_pill.setText("●  CONNECTING")
        self.status_pill.setStyleSheet("""
            background-color: #422006;
            color: #fbbf24;
            border: 1px solid #78350f;
            border-radius: 14px;
            padding: 6px 14px;
            font-size: 12px;
            font-weight: 700;
        """)

        self.worker = TunnelWorker(
            token,
            ollama_port,
            proxy_port,
            lambda st, m, p, ms: self.log_signal.emit(st, m, p, ms),
        )
        self.worker.started_signal.connect(self._on_started)
        self.worker.error_signal.connect(self._on_error)
        self.worker.start()

    def _on_started(self, public_url: str):
        self.is_running = True
        self.url_display.setText(public_url)
        self.copy_btn.setEnabled(True)
        self.action_btn.setEnabled(True)
        self.action_btn.setObjectName("StopBtn")
        self.action_btn.setStyle(self.action_btn.style())
        self.action_btn.setText("Stop Public Server")

        self.status_pill.setText("●  ONLINE")
        self.status_pill.setStyleSheet("""
            background-color: #064e3b;
            color: #34d399;
            border: 1px solid #059669;
            border-radius: 14px;
            padding: 6px 14px;
            font-size: 12px;
            font-weight: 700;
        """)
        self._append_log(f"Tunnel live at <span style='color:#38bdf8;'>{public_url}</span>")

    def _on_error(self, err: str):
        self._set_inputs_enabled(True)
        self.action_btn.setEnabled(True)
        self.action_btn.setText("Start Public Server")
        self.status_pill.setText("●  OFFLINE")
        self.status_pill.setStyleSheet("""
            background-color: #1e293b;
            color: #94a3b8;
            border: 1px solid #334155;
            border-radius: 14px;
            padding: 6px 14px;
            font-size: 12px;
            font-weight: 700;
        """)
        self._append_log(f"<span style='color:#ef4444;'>Error: {err}</span>")
        QMessageBox.critical(self, "Tunnel Error", err)

    def _stop_server(self):
        if self.worker:
            self.worker.stop_services()
            self.worker = None

        self.is_running = False
        self._set_inputs_enabled(True)
        self.url_display.setText("Server offline — click Start to generate URL")
        self.copy_btn.setEnabled(False)

        self.action_btn.setObjectName("PrimaryBtn")
        self.action_btn.setStyle(self.action_btn.style())
        self.action_btn.setText("Start Public Server")

        self.status_pill.setText("●  OFFLINE")
        self.status_pill.setStyleSheet("""
            background-color: #1e293b;
            color: #94a3b8;
            border: 1px solid #334155;
            border-radius: 14px;
            padding: 6px 14px;
            font-size: 12px;
            font-weight: 700;
        """)
        self._append_log("Tunnel closed and local proxy stopped.")

    def _set_inputs_enabled(self, enabled: bool):
        self.token_input.setEnabled(enabled)
        self.ollama_port_input.setEnabled(enabled)
        self.proxy_port_input.setEnabled(enabled)

    def _copy_url(self):
        QApplication.clipboard().setText(self.url_display.text(), QClipboard.Mode.Clipboard)
        self.copy_btn.setText("Copied!")
        QTimer.singleShot(1500, lambda: self.copy_btn.setText("Copy URL"))

    def closeEvent(self, event):
        if self.worker:
            self.worker.stop_services()
        event.accept()


if __name__ == "__main__":
    app = QApplication(sys.argv)
    window = OllamaServerWindow()
    window.show()
    sys.exit(app.exec())