# Agents_Middleware


# Ollama Public Bridge

A lightweight, native Linux desktop application built with **PyQt6** that turns your local machine into a publicly accessible **Ollama LLM server** over HTTPS using an **Ngrok** tunnel.

Expose your locally hosted models (`llama3`, `qwen2.5`, `mistral`, `deepseek-r1`, etc.) to remote web apps, mobile clients, or teammate workflows without configuring port forwarding, reverse proxies, or SSL certificates.

---

## ✨ Features

* **One-Click Public Tunnel:** Starts a local HTTP reverse proxy and binds it to a secure Ngrok HTTPS endpoint.
* **Real-Time Token Streaming:** Supports chunked HTTP transfer encoding (`Transfer-Encoding: chunked`) so streaming completions arrive token-by-token with minimal latency.
* **CORS Enabled Out-of-the-Box:** Automatically injects `Access-Control-Allow-Origin: *` and handles `OPTIONS` preflight requests so browser-based frontends can call your local Ollama instance directly.
* **Live Engine Health Monitoring:** Automatically probes your local Ollama daemon (`/api/tags`) every 4 seconds and displays the number of available local models.
* **Traffic & Latency Inspector:** Logs every incoming HTTP method, endpoint path, status code, and response time in milliseconds.
* **Persistent Configuration:** Automatically saves your Ngrok Auth Token and custom port bindings to `~/.config/ollama-tunnel/config.json`.

---

## 🏗️ System Architecture

The application acts as a CORS-enabled HTTP bridge between the public Ngrok edge network and your local Ollama daemon bound to `127.0.0.1`.

```mermaid
flowchart LR
    subgraph Remote["Remote Client (Web App / Mobile / API)"]
        Client["HTTP / OpenAI / Ollama Client"]
    end

    subgraph Cloud["Ngrok Edge Network"]
        Ngrok["Public HTTPS Endpoint\n(https://xxxx.ngrok-free.app)"]
    end

    subgraph Local["User Linux Machine (127.0.0.1)"]
        subgraph App["Ollama Public Bridge (PyQt6)"]
            UI["PyQt6 Desktop UI\n(Health Check & Live Logs)"]
            Proxy["Threaded HTTP Reverse Proxy\n(Port 8080 • CORS + Chunked Streaming)"]
        end
        Ollama["Local Ollama Engine\n(Port 11434)"]
    end

    Client -- "1. HTTPS Request" --> Ngrok
    Ngrok -- "2. Encrypted Tunnel" --> Proxy
    Proxy -- "3. Forwarded Request\n(Host: localhost:11434)" --> Ollama
    Ollama -- "4. Token Stream / JSON" --> Proxy
    Proxy -. "Metrics & Latency" .-> UI
    Proxy -- "5. CORS Headers + Stream" --> Ngrok
    Ngrok -- "6. HTTPS Response" --> Client
```

### Request Lifecycle
1. **Ingress:** A remote client sends an API request (e.g., `POST /api/chat` or `POST /v1/chat/completions`) to the generated Ngrok HTTPS URL.
2. **Tunneling:** Ngrok forwards the encrypted traffic to the local `ThreadingHTTPServer` listening on `127.0.0.1:8080`.
3. **Header Sanitization & Forwarding:** `OllamaProxyHandler` rewrites the `Host` header to `localhost:11434` (preventing Ollama's host-check rejection) and forwards the payload to the local Ollama instance.
4. **Streaming & CORS Injection:** As Ollama generates tokens, chunks are flushed immediately back through the tunnel with permissive CORS headers attached, while request metrics are emitted to the PyQt6 UI thread via Qt signals.

---

## 📋 Prerequisites

* **Linux** (Ubuntu, Debian, Fedora, Arch, etc.) with a desktop environment (X11 or Wayland)
* **Python 3.10+**
* **[Ollama](https://ollama.com/)** installed and running locally (`ollama serve`)
* A free **[Ngrok Account](https://dashboard.ngrok.com/signup)** and Auth Token

---

## 🚀 Installation & Usage

### 1. Clone the Repository
```bash
git clone https://github.com/yourusername/ollama-public-bridge.git
cd ollama-public-bridge
```

### 2. Create a Virtual Environment & Install Dependencies
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install PyQt6 pyngrok
```

### 3. Launch the Application
Ensure Ollama is running in the background, then start the GUI:
```bash
python main.py
```

### 4. Connect
1. Paste your **Ngrok Auth Token** into the Connection Settings card.
2. Verify **Local Ollama Port** (`11434` by default) and **Local Bridge Port** (`8080` by default).
3. Click **Start Public Server**.
4. Click **Copy URL** once the status pill turns **ONLINE**.

---

## 🔌 Testing Your Public Endpoint

Once the server is online, you can query your machine from anywhere using `curl`, the official Ollama SDK, or any OpenAI-compatible client:

### Check Available Models
```bash
curl https://your-tunnel-url.ngrok-free.app/api/tags
```

### Generate a Chat Completion (Streaming)
```bash
curl https://your-tunnel-url.ngrok-free.app/api/chat -d '{
  "model": "llama3",
  "messages": [
    { "role": "user", "content": "Explain quantum tunneling in two sentences." }
  ]
}'
```

### Use with OpenAI Python SDK
```python
from openai import OpenAI

client = OpenAI(
    base_url="https://your-tunnel-url.ngrok-free.app/v1",
    api_key="ollama",  # required by SDK, ignored by Ollama
)

response = client.chat.completions.create(
    model="llama3",
    messages=[{"role": "user", "content": "Hello from a remote client!"}],
)
print(response.choices[0].message.content)
```

---

## 📦 Optional: Build a Standalone Linux Executable

To package the app into a single double-clickable binary without needing to activate a Python environment:

```bash
pip install pyinstaller
pyinstaller --onefile --windowed --name "OllamaPublicBridge" main.py
```

The standalone binary will be created at `dist/OllamaPublicBridge`.

---

## 📁 Configuration & Security Notes

* **Config Storage:** Settings are stored locally in `~/.config/ollama-tunnel/config.json`.
* **Security:** Anyone with your active Ngrok URL can send inference requests to your local GPU/CPU. Always click **Stop Public Server** (or close the app) when you are finished sharing your endpoint.