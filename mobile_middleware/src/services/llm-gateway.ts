import { ProviderId } from '@/constants/providers';

export interface OllamaModel {
  name: string;
  model?: string;
  size?: number;
  modified_at?: string;
  details?: {
    parameter_size?: string;
    quantization_level?: string;
    family?: string;
  };
}

export interface LLMMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface LLMToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description: string }>;
    required: string[];
  };
}

export type LLMToolExecutor = (
  name: string,
  args: Record<string, unknown>
) => Promise<unknown>;

export interface LLMGatewayRequest {
  provider: ProviderId;
  model: string;
  messages: LLMMessage[];
  systemPrompt?: string;
  tools?: LLMToolDefinition[];
  onToolCall?: LLMToolExecutor;
  temperature?: number;
  maxToolSteps?: number;
  signal?: AbortSignal;
  credentials: {
    ollamaEndpoint?: string;
    apiKey?: string;
  };
}

export interface LLMGatewayResponse {
  content: string;
  provider: ProviderId;
  model: string;
  totalDurationMs?: number;
  evalCount?: number;
}

const OLLAMA_HEADERS: Record<string, string> = {
  Accept: 'application/json',
  'ngrok-skip-browser-warning': 'true',
};

const DEFAULT_MAX_TOOL_STEPS = 8;

export function normalizeEndpoint(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return withProtocol.replace(/\/+$/, '');
}

export function formatModelSize(bytes?: number): string {
  if (!bytes || bytes <= 0) {
    return '';
  }
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) {
    return `${gb.toFixed(1)} GB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${Math.round(mb)} MB`;
}

async function parseErrorResponse(response: Response, fallbackLabel: string): Promise<string> {
  try {
    const text = await response.text();
    const parsed = JSON.parse(text) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof parsed.error === 'string' && parsed.error) return parsed.error;
    if (typeof parsed.error === 'object' && parsed.error?.message) return parsed.error.message;
    if (parsed.message) return parsed.message;
    if (text.trim()) return text.slice(0, 160).trim();
  } catch {
    // Ignore parse error and use status fallback
  }
  return `${fallbackLabel} returned HTTP ${response.status}`;
}

export async function fetchOllamaModels(endpoint: string): Promise<OllamaModel[]> {
  const baseUrl = normalizeEndpoint(endpoint);
  if (!baseUrl) {
    throw new Error('No Ollama endpoint configured. Add your ngrok URL in Settings.');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      headers: OLLAMA_HEADERS,
      signal: controller.signal,
    });

    const text = await response.text();
    const contentType = response.headers.get('content-type') ?? '';

    if (!response.ok) {
      throw new Error(`Ollama returned HTTP ${response.status}`);
    }

    if (contentType.includes('text/html') || text.trimStart().startsWith('<')) {
      throw new Error(
        'Received HTML instead of Ollama JSON. Verify that ngrok is forwarding to port 11434.'
      );
    }

    const data = JSON.parse(text) as { models?: OllamaModel[] };
    return Array.isArray(data.models) ? data.models : [];
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Connection timed out. Check that ngrok and Ollama are running on your laptop.');
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function runOllamaGateway(req: LLMGatewayRequest): Promise<LLMGatewayResponse> {
  const baseUrl = normalizeEndpoint(req.credentials.ollamaEndpoint ?? '');
  if (!baseUrl) {
    throw new Error('No Ollama ngrok endpoint configured. Add it in Middleware Settings.');
  }

  const messages: Record<string, unknown>[] = [];
  if (req.systemPrompt) {
    messages.push({ role: 'system', content: req.systemPrompt });
  }
  for (const m of req.messages) {
    messages.push({ role: m.role, content: m.content });
  }

  const tools = req.tools?.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));

  let useTools = Boolean(tools && tools.length > 0 && req.onToolCall);
  const maxSteps = req.maxToolSteps ?? DEFAULT_MAX_TOOL_STEPS;
  let step = 0;

  while (step < maxSteps) {
    step += 1;
    const body: Record<string, unknown> = {
      model: req.model,
      messages,
      stream: false,
    };
    if (typeof req.temperature === 'number') {
      body.options = { temperature: req.temperature };
    }
    if (useTools && tools) {
      body.tools = tools;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120000);
    const onExternalAbort = () => controller.abort();
    if (req.signal) {
      if (req.signal.aborted) {
        clearTimeout(timeoutId);
        throw new Error('Request cancelled.');
      }
      req.signal.addEventListener('abort', onExternalAbort);
    }

    try {
      const response = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          ...OLLAMA_HEADERS,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const text = await response.text();
      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.includes('text/html') || text.trimStart().startsWith('<')) {
        throw new Error(
          'Received HTML instead of Ollama JSON. Verify that ngrok is forwarding to Ollama.'
        );
      }

      let data: Record<string, unknown> = {};
      try {
        data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        throw new Error('Invalid JSON response from Ollama endpoint.');
      }

      if (!response.ok) {
        const errMsg = String(data?.error ?? `Ollama error (${response.status})`);
        if (useTools && /does not support tools/i.test(errMsg)) {
          useTools = false;
          step -= 1;
          continue;
        }
        throw new Error(errMsg);
      }

      const msg = data?.message as
        | {
            role?: string;
            content?: string;
            tool_calls?: Array<{ function?: { name?: string; arguments?: unknown } }>;
          }
        | undefined;

      const toolCalls = msg?.tool_calls;
      if (useTools && req.onToolCall && Array.isArray(toolCalls) && toolCalls.length > 0) {
        messages.push(msg as Record<string, unknown>);
        for (const tc of toolCalls) {
          const rawArgs = tc?.function?.arguments;
          let parsedArgs: Record<string, unknown> = {};
          if (typeof rawArgs === 'string') {
            try {
              parsedArgs = JSON.parse(rawArgs) as Record<string, unknown>;
            } catch {
              parsedArgs = {};
            }
          } else if (rawArgs && typeof rawArgs === 'object') {
            parsedArgs = rawArgs as Record<string, unknown>;
          }
          const toolResult = await req.onToolCall(tc?.function?.name ?? '', parsedArgs);
          messages.push({
            role: 'tool',
            content: JSON.stringify(toolResult),
          });
        }
        continue;
      }

      const content = String(msg?.content ?? data?.response ?? '').trim();
      if (!content) {
        throw new Error('Ollama returned an empty response.');
      }

      return {
        content,
        provider: req.provider,
        model: req.model,
        totalDurationMs:
          typeof data.total_duration === 'number'
            ? Math.round(data.total_duration / 1_000_000)
            : undefined,
        evalCount: typeof data.eval_count === 'number' ? data.eval_count : undefined,
      };
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        if (req.signal?.aborted) {
          throw new Error('Request cancelled.');
        }
        throw new Error('Request timed out after 120s while waiting for Ollama.');
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
      req.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  throw new Error('Agent exceeded maximum tool-calling steps.');
}

async function runOpenAICompatibleGateway(
  endpoint: string,
  providerLabel: string,
  req: LLMGatewayRequest
): Promise<LLMGatewayResponse> {
  const apiKey = req.credentials.apiKey?.trim();
  if (!apiKey) {
    throw new Error(`Missing API key for ${providerLabel}. Add it in Middleware Settings.`);
  }

  const messages: Record<string, unknown>[] = [];
  if (req.systemPrompt) {
    messages.push({ role: 'system', content: req.systemPrompt });
  }
  for (const m of req.messages) {
    messages.push({ role: m.role, content: m.content });
  }

  const tools = req.tools?.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));

  const hasTools = Boolean(tools && tools.length > 0 && req.onToolCall);
  const maxSteps = req.maxToolSteps ?? DEFAULT_MAX_TOOL_STEPS;
  let step = 0;

  while (step < maxSteps) {
    step += 1;
    const body: Record<string, unknown> = {
      model: req.model,
      messages,
    };
    if (typeof req.temperature === 'number') {
      body.temperature = req.temperature;
    }
    if (hasTools && tools) {
      body.tools = tools;
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: req.signal,
    });

    if (!response.ok) {
      throw new Error(await parseErrorResponse(response, providerLabel));
    }

    const data = (await response.json()) as {
      choices?: Array<{
        message?: {
          content?: string;
          tool_calls?: Array<{
            id: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    };

    const msg = data.choices?.[0]?.message;
    if (!msg) {
      throw new Error(`Empty response from ${providerLabel}.`);
    }

    if (hasTools && req.onToolCall && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
      messages.push(msg as Record<string, unknown>);
      for (const tc of msg.tool_calls) {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = tc.function?.arguments
            ? (JSON.parse(tc.function.arguments) as Record<string, unknown>)
            : {};
        } catch {
          parsedArgs = {};
        }
        const toolResult = await req.onToolCall(tc.function?.name ?? '', parsedArgs);
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(toolResult),
        });
      }
      continue;
    }

    const reply = msg.content?.trim();
    if (!reply) {
      throw new Error(`No response content returned by ${providerLabel}.`);
    }
    return {
      content: reply,
      provider: req.provider,
      model: req.model,
    };
  }

  throw new Error('Agent exceeded maximum tool-calling steps.');
}

async function runGeminiGateway(req: LLMGatewayRequest): Promise<LLMGatewayResponse> {
  const apiKey = req.credentials.apiKey?.trim();
  if (!apiKey) {
    throw new Error('Missing API key for Gemini. Add it in Middleware Settings.');
  }

  const contents: Record<string, unknown>[] = req.messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const functionDeclarations = req.tools?.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }));

  const hasTools = Boolean(functionDeclarations && functionDeclarations.length > 0 && req.onToolCall);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    req.model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const maxSteps = req.maxToolSteps ?? DEFAULT_MAX_TOOL_STEPS;
  let step = 0;

  while (step < maxSteps) {
    step += 1;
    const body: Record<string, unknown> = { contents };
    if (req.systemPrompt) {
      body.systemInstruction = { parts: [{ text: req.systemPrompt }] };
    }
    if (typeof req.temperature === 'number') {
      body.generationConfig = { temperature: req.temperature };
    }
    if (hasTools && functionDeclarations) {
      body.tools = [{ functionDeclarations }];
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: req.signal,
    });

    if (!response.ok) {
      throw new Error(await parseErrorResponse(response, 'Gemini'));
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Record<string, unknown>[] } }>;
    };

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    if (parts.length === 0) {
      throw new Error('Empty response from Gemini.');
    }

    const functionCalls = parts
      .map((p) => p.functionCall as { name: string; args?: Record<string, unknown> } | undefined)
      .filter((fc): fc is { name: string; args?: Record<string, unknown> } => Boolean(fc));

    if (hasTools && req.onToolCall && functionCalls.length > 0) {
      contents.push({ role: 'model', parts });
      const responseParts: Record<string, unknown>[] = [];
      for (const fc of functionCalls) {
        const toolResult = await req.onToolCall(fc.name, fc.args ?? {});
        responseParts.push({
          functionResponse: {
            name: fc.name,
            response: { result: toolResult },
          },
        });
      }
      contents.push({ role: 'user', parts: responseParts });
      continue;
    }

    const reply = parts
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .filter(Boolean)
      .join('\n')
      .trim();

    if (!reply) {
      throw new Error('No response content returned by Gemini.');
    }

    return {
      content: reply,
      provider: req.provider,
      model: req.model,
    };
  }

  throw new Error('Agent exceeded maximum tool-calling steps.');
}

async function runClaudeGateway(req: LLMGatewayRequest): Promise<LLMGatewayResponse> {
  const apiKey = req.credentials.apiKey?.trim();
  if (!apiKey) {
    throw new Error('Missing API key for Claude. Add it in Middleware Settings.');
  }

  const messages: Record<string, unknown>[] = req.messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role, content: m.content }));

  const tools = req.tools?.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parameters,
  }));

  const hasTools = Boolean(tools && tools.length > 0 && req.onToolCall);
  const maxSteps = req.maxToolSteps ?? DEFAULT_MAX_TOOL_STEPS;
  let step = 0;

  while (step < maxSteps) {
    step += 1;
    const body: Record<string, unknown> = {
      model: req.model,
      max_tokens: 4096,
      messages,
    };
    if (req.systemPrompt) {
      body.system = req.systemPrompt;
    }
    if (typeof req.temperature === 'number') {
      body.temperature = req.temperature;
    }
    if (hasTools && tools) {
      body.tools = tools;
    }

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(body),
      signal: req.signal,
    });

    if (!response.ok) {
      throw new Error(await parseErrorResponse(response, 'Claude'));
    }

    const data = (await response.json()) as {
      content?: Record<string, unknown>[];
    };
    const contentBlocks = data.content ?? [];
    const toolUses = contentBlocks.filter((b) => b.type === 'tool_use') as Array<{
      id: string;
      name: string;
      input?: Record<string, unknown>;
    }>;

    if (hasTools && req.onToolCall && toolUses.length > 0) {
      messages.push({ role: 'assistant', content: contentBlocks });
      const toolResults: Record<string, unknown>[] = [];
      for (const tu of toolUses) {
        const toolResult = await req.onToolCall(tu.name, tu.input ?? {});
        toolResults.push({
          type: 'tool_result',
          tool_use_id: tu.id,
          content: JSON.stringify(toolResult),
        });
      }
      messages.push({ role: 'user', content: toolResults });
      continue;
    }

    const reply = contentBlocks
      .filter((b) => b.type === 'text')
      .map((b) => String(b.text ?? ''))
      .filter(Boolean)
      .join('\n')
      .trim();

    if (!reply) {
      throw new Error('No response content returned by Claude.');
    }

    return {
      content: reply,
      provider: req.provider,
      model: req.model,
    };
  }

  throw new Error('Agent exceeded maximum tool-calling steps.');
}

/**
 * Centralized LLM gateway used by all integrated apps.
 * Routes requests to Laptop Ollama, OpenAI, Gemini, Claude, or Grok.
 */
export async function sendLLMGatewayRequest(
  req: LLMGatewayRequest
): Promise<LLMGatewayResponse> {
  if (!req.model) {
    throw new Error('No LLM model selected. Choose a model in Middleware Settings.');
  }

  switch (req.provider) {
    case 'ollama':
      return runOllamaGateway(req);
    case 'openai':
      return runOpenAICompatibleGateway(
        'https://api.openai.com/v1/chat/completions',
        'OpenAI',
        req
      );
    case 'grok':
      return runOpenAICompatibleGateway(
        'https://api.x.ai/v1/chat/completions',
        'Grok',
        req
      );
    case 'gemini':
      return runGeminiGateway(req);
    case 'claude':
      return runClaudeGateway(req);
  }
}
