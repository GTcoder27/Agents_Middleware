
npx expo run:android --variant release

# Mobile Middleware App

Run on Android using USB debugging mode:

```bash
npx expo run:android --device
```

Start the Expo dev server:

```bash
npx expo start
```

---

## Overview

**Mobile Middleware** is a centralized Expo / React Native hub that hosts multiple AI-powered integrated apps (**SastaGPT**, **Expense Tracker**, and future apps) behind a single **LLM Gateway** and **Offline Message Queue**.

Instead of each integrated app duplicating API key storage, Ollama ngrok configuration, or provider-specific HTTP/tool-calling logic, all apps send their requests through the middleware's `SettingsContext.executeLLMRequest(...)` and `llm-gateway.ts`.

---

## Key Features

- **Mobile App-Icon Launcher**: Home screen displays integrated apps in a mobile icon grid (`src/constants/apps.ts`), making it trivial to add new apps.
- **Centralized LLM Gateway**: Supports **Laptop Ollama** (via ngrok), **OpenAI**, **Google Gemini**, **Anthropic Claude**, and **xAI Grok**, including multi-step tool/function calling.
- **Secure Credential Storage**: Cloud API keys are stored via `expo-secure-store` (native) / `localStorage` (web), and the Ollama endpoint is stored in `AsyncStorage`.
- **Per-App Offline Message Queue**:
  - When no cloud API key is saved and the Laptop Ollama endpoint is not active (`!isLLMConnected`), messages sent in any integrated app are automatically saved to that app's **individual persistent SQLite queue** (`middleware_queue.db`).
  - **In-App "Process Now"**: Each queued chat message displays a **Process Now** button beside it to process that specific message first and delete it from the queue upon completion.
  - **Settings → Message Queue**: View queued messages across all integrated apps, process individual messages or an entire app's queue (`Process All`), or remove items.

---

## Project Architecture

```mermaid
flowchart TB
    subgraph UI["Expo Router UI (src/app/)"]
        Home["(tabs)/index.tsx\nMobile App-Icon Launcher"]
        Settings["(tabs)/settings.tsx\nLLM Providers & Queue Entry"]
        MQ["message-queue.tsx\nPer-App Message Queue Manager"]
        App1["apps/sastagpt.tsx\nSastaGPT Chat"]
        App2["apps/expense-tracker.tsx\nAI Expense Tracker"]
    end

    subgraph Middleware["Centralized Middleware Layer"]
        Ctx["settings-context.tsx\nCredentials · Active Model · Queue State"]
        Proc["app-processors.ts\nPer-App Prompts & Tool Configs"]
        Queue["message-queue.ts\nSQLite (middleware_queue.db)"]
        GW["llm-gateway.ts\nUnified Chat & Tool-Calling Loop"]
    end

    subgraph LocalData["Local App Data"]
        SQLite["expense-db.ts\nSQLite (expenses.db)"]
    end

    subgraph Providers["LLM Providers"]
        Ollama["Laptop Ollama (ngrok)"]
        OpenAI["OpenAI"]
        Gemini["Google Gemini"]
        Claude["Anthropic Claude"]
        Grok["xAI Grok"]
    end

    Home --> App1
    Home --> App2
    Settings --> MQ
    App1 --> Ctx
    App2 --> Ctx
    App2 --> SQLite
    MQ --> Ctx
    Ctx --> Queue
    Ctx --> Proc
    Proc --> SQLite
    Ctx --> GW
    GW --> Ollama
    GW --> OpenAI
    GW --> Gemini
    GW --> Claude
    GW --> Grok
```

---

## Directory Structure

```text
src/
├── app/
│   ├── _layout.tsx                 # Root Stack navigator
│   ├── message-queue.tsx           # Settings -> Message Queue screen
│   ├── (tabs)/
│   │   ├── _layout.tsx             # Bottom tabs layout
│   │   ├── index.tsx               # Mobile app-icon launcher home screen
│   │   └── settings.tsx            # Ollama, Cloud API keys, Active model, Message Queue
│   └── apps/
│       ├── sastagpt.tsx            # SastaGPT multi-LLM chat app
│       └── expense-tracker.tsx     # AI Expense Tracker (SQLite + tool calling)
├── components/
│   ├── model-picker-modal.tsx      # Shared active LLM/model selector modal
│   └── ...                         # Themed UI & tab components
├── constants/
│   ├── apps.ts                     # Registry of integrated apps shown on Home
│   ├── providers.ts                # LLM provider & model definitions
│   └── theme.ts                    # Light/dark colors & spacing
├── context/
│   └── settings-context.tsx        # Central provider state, executeLLMRequest & queue actions
└── services/
    ├── llm-gateway.ts              # Unified LLM request & tool-calling gateway
    ├── message-queue.ts            # SQLite-backed per-app offline message queue storage
    ├── app-processors.ts           # Per-app system prompts & tool executors for queue processing
    └── expense-db.ts               # Local SQLite database & expense tool definitions
```

---

## Adding a New Integrated App

1. Create the screen under `src/app/apps/<your-app>.tsx` and use `useSettings().executeLLMRequest(...)` for LLM calls (and `enqueueMessage` / `processQueuedMessage` for offline queue support).
2. Register the app icon and route in `src/constants/apps.ts` (`INTEGRATED_APPS`).
3. Register its `<Stack.Screen name="apps/<your-app>" />` in `src/app/_layout.tsx`.
4. If the app uses custom system prompts or tools, add its processor config in `src/services/app-processors.ts` so queued messages can also be processed from **Settings → Message Queue**.
