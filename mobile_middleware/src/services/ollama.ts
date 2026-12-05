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

export interface OllamaChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ChatMessage extends OllamaChatMessage {
  id: string;
  model?: string;
  createdAt: number;
  error?: string;
}

export interface ChatCompletionResult {
  content: string;
  totalDurationMs?: number;
  evalCount?: number;
}

const REQUEST_HEADERS: Record<string, string> = {
  Accept: 'application/json',
  'ngrok-skip-browser-warning': 'true',
};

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

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  const contentType = response.headers.get('content-type') ?? '';

  if (!response.ok) {
    let detail = '';
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed?.error) {
        detail = parsed.error;
      }
    } catch {
      detail = text.slice(0, 160).trim();
    }
    throw new Error(
      detail ? `Server error (${response.status}): ${detail}` : `Server returned HTTP ${response.status}`
    );
  }

  if (contentType.includes('text/html') || text.trimStart().startsWith('<')) {
    throw new Error(
      'Received an HTML page instead of Ollama JSON. Verify that ngrok is forwarding to Ollama (port 11434).'
    );
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('Invalid JSON response from Ollama endpoint.');
  }
}

export async function fetchOllamaModels(endpoint: string): Promise<OllamaModel[]> {
  const baseUrl = normalizeEndpoint(endpoint);
  if (!baseUrl) {
    throw new Error('No endpoint configured. Add your ngrok URL in Settings.');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      headers: REQUEST_HEADERS,
      signal: controller.signal,
    });

    const data = await parseJsonResponse<{ models?: OllamaModel[] }>(response);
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

export async function sendOllamaChat(
  endpoint: string,
  model: string,
  messages: OllamaChatMessage[],
  externalSignal?: AbortSignal
): Promise<ChatCompletionResult> {
  const baseUrl = normalizeEndpoint(endpoint);
  if (!baseUrl) {
    throw new Error('No endpoint configured. Add your ngrok URL in Settings.');
  }
  if (!model) {
    throw new Error('No LLM model selected. Choose a model first.');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 120000);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      throw new Error('Request cancelled.');
    }
    externalSignal.addEventListener('abort', onExternalAbort);
  }

  try {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: {
        ...REQUEST_HEADERS,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
      }),
      signal: controller.signal,
    });

    const data = await parseJsonResponse<{
      message?: { role?: string; content?: string };
      response?: string;
      total_duration?: number;
      eval_count?: number;
    }>(response);

    const content = data.message?.content ?? data.response ?? '';
    if (!content) {
      throw new Error('Ollama returned an empty response.');
    }

    return {
      content,
      totalDurationMs:
        typeof data.total_duration === 'number'
          ? Math.round(data.total_duration / 1_000_000)
          : undefined,
      evalCount: data.eval_count,
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      if (externalSignal?.aborted) {
        throw new Error('Request cancelled.');
      }
      throw new Error('Request timed out after 120s while waiting for Ollama.');
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}
