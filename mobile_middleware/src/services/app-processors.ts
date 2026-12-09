import {
  buildExpenseSystemPrompt,
  executeExpenseTool,
  EXPENSE_TOOL_DEFINITIONS,
} from '@/services/expense-db';
import { LLMToolDefinition, LLMToolExecutor } from '@/services/llm-gateway';

export interface AppProcessorConfig {
  getSystemPrompt?: () => string;
  tools?: LLMToolDefinition[];
  onToolCall?: LLMToolExecutor;
  temperature?: number;
}

const APP_PROCESSORS: Record<string, AppProcessorConfig> = {
  sastagpt: {},
  'expense-tracker': {
    getSystemPrompt: buildExpenseSystemPrompt,
    tools: EXPENSE_TOOL_DEFINITIONS,
    onToolCall: executeExpenseTool,
    temperature: 0.1,
  },
};

/**
 * Returns the LLM execution config (system prompt, tools, tool executor)
 * for a given integrated app so queued messages can be processed either
 * inside the app or from Middleware Settings -> Message Queue.
 */
export function getAppProcessorConfig(appId: string): AppProcessorConfig {
  return APP_PROCESSORS[appId] ?? {};
}
