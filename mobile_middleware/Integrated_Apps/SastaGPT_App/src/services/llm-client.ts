import { ProviderId } from '@/constants/providers';
import { sendLLMGatewayRequest } from '../../../../src/services/llm-gateway';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  modelLabel?: string;
  provider?: ProviderId;
  isError?: boolean;
  createdAt: number;
}

interface SendMessageParams {
  provider: ProviderId;
  model: string;
  apiKey: string;
  messages: Pick<ChatMessage, 'role' | 'content'>[];
}

export async function sendChatMessage({
  provider,
  model,
  apiKey,
  messages,
}: SendMessageParams): Promise<string> {
  const response = await sendLLMGatewayRequest({
    provider,
    model,
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    credentials: { apiKey },
  });
  return response.content;
}
