import os
import threading
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from dotenv import load_dotenv
from pyngrok import ngrok, conf

load_dotenv()

NGROK_TOKEN = os.getenv("NGROK_TOKEN")
if not NGROK_TOKEN:
    raise ValueError("NGROK_TOKEN missing in .env")

OLLAMA_PORT = 11434
PROXY_PORT = 8080


class OllamaProxyHandler(BaseHTTPRequestHandler):
    def do_METHOD(self):
        content_length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(content_length) if content_length > 0 else None

        headers = {
            k: v
            for k, v in self.headers.items()
            if k.lower() not in ("host", "origin", "connection")
        }
        headers["Host"] = f"localhost:{OLLAMA_PORT}"

        conn = http.client.HTTPConnection("127.0.0.1", OLLAMA_PORT, timeout=300)
        try:
            conn.request(self.command, self.path, body=body, headers=headers)
            resp = conn.getresponse()
            resp_body = resp.read()

            self.send_response(resp.status)
            for k, v in resp.getheaders():
                if k.lower() not in ("transfer-encoding", "connection", "content-length"):
                    self.send_header(k, v)
            self.send_header("Content-Length", str(len(resp_body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(resp_body)
        except Exception as e:
            err = str(e).encode()
            self.send_response(502)
            self.send_header("Content-Length", str(len(err)))
            self.end_headers()
            self.wfile.write(err)
        finally:
            conn.close()

    do_GET = do_METHOD
    do_POST = do_METHOD
    do_PUT = do_METHOD
    do_DELETE = do_METHOD
    do_OPTIONS = do_METHOD

    def log_message(self, format, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", PROXY_PORT), OllamaProxyHandler)
threading.Thread(target=server.serve_forever, daemon=True).start()

conf.get_default().auth_token = NGROK_TOKEN

try:
    tunnel = ngrok.connect(PROXY_PORT)

    print("\n==========================================")
    print(" Ollama Tunnel Started Successfully!")
    print(f" Base Endpoint URL: {tunnel.public_url}")
    print("==========================================\n")

    input("Press ENTER to stop the tunnel...")

except KeyboardInterrupt:
    print("Stopping tunnel...")

finally:
    ngrok.kill()
    server.shutdown()
    print("Tunnel stopped.")