/**
 * AgentOS HTTP client. Workflows go through POST /workflows/{id}/runs.
 */
import { config } from '../config/index.js';
import { logger } from './logger.js';

const AGENTOS_BASE = config.agentosUrl;
const AGENTOS_KEY = config.agentosSecurityKey;

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (AGENTOS_KEY) {
    headers['Authorization'] = `Bearer ${AGENTOS_KEY}`;
  }
  return headers;
}

export interface AgentOSCallOptions {
  timeoutMs?: number;
  requestId?: string;
  llmHeaders?: Record<string, string>;
}

/**
 * Start a workflow run via AgentOS native API.
 * Returns the raw Response.
 */
export async function startWorkflowRun(
  workflowId: string,
  params: Record<string, unknown>,
  opts?: AgentOSCallOptions
): Promise<Response> {
  const url = `${AGENTOS_BASE}/workflows/${workflowId}/runs`;
  const timeoutMs = opts?.timeoutMs ?? 180_000;
  const startTime = Date.now();

  // Embed _llm_config directly in the message payload so AgentOS workflow steps
  // can access it via step_input.input["_llm_config"] without relying on middleware
  // body rewriting (which doesn't work with agno's Form-parameter binding).
  const llmHeaders = opts?.llmHeaders || {};
  const messagePayload: Record<string, unknown> = { ...params };
  if (llmHeaders['X-LLM-Api-Key'] && llmHeaders['X-LLM-Base-Url'] && llmHeaders['X-LLM-Model-Id']) {
    messagePayload['_llm_config'] = {
      api_key: llmHeaders['X-LLM-Api-Key'],
      base_url: llmHeaders['X-LLM-Base-Url'],
      model_id: llmHeaders['X-LLM-Model-Id'],
    };
  }

  const formData = new URLSearchParams();
  formData.append('message', JSON.stringify(messagePayload));
  formData.append('stream', 'false');

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
    'X-Request-Id': opts?.requestId || '',
    ...authHeaders(),
    ...llmHeaders,
  };

  logger.info({ url, workflowId, requestId: opts?.requestId }, 'Starting AgentOS workflow');

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: formData.toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err: unknown) {
    const duration = Date.now() - startTime;

    if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
      logger.error({ duration, workflowId, requestId: opts?.requestId, timeoutMs }, 'AgentOS workflow timeout');
      throw new Error('AGENTOS_TIMEOUT');
    }

    logger.error({ duration, workflowId, requestId: opts?.requestId }, 'AgentOS workflow error');
    throw new Error('AGENTOS_NETWORK_ERROR');
  }

  const duration = Date.now() - startTime;
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    logger.error({ status: res.status, duration, workflowId, requestId: opts?.requestId }, 'AgentOS workflow failed');
    throw new Error(`AGENTOS_${res.status}`);
  }
  logger.info({ duration, url }, 'AgentOS workflow started');
  return res;
}

/**
 * Check AgentOS health.
 */
export async function checkAgentOSHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${AGENTOS_BASE}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(5000),
    });

    if (res.ok) {
      const health = (await res.json()) as { ok?: boolean; status?: string };
      return health.ok === true || health.status === 'ok';
    }
    return false;
  } catch (err) {
    logger.warn({ err }, 'AgentOS health check failed');
    return false;
  }
}
