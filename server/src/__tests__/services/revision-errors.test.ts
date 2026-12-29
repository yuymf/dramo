import { afterEach, expect, it, jest } from '@jest/globals';
import { inspect } from 'node:util';
import { reviseWithLlm } from '../../services/screenplay.service.js';
import { logger } from '../../lib/logger.js';

jest.mock('../../lib/db', () => ({ prisma: {} }));
jest.mock('../../lib/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../services/llm-config.service', () => ({
  LLMConfigService: class {
    async getLLMHeaders() { return { 'X-LLM-Api-Key': 'KEY-CANARY' }; }
  },
}));

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it.each(['502', 'network', 'timeout', 'malformed'])('redacts revision failure %s once', async kind => {
  jest.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    if (kind === 'network') throw new Error('NET-CANARY');
    if (kind === 'timeout') throw new DOMException('TIMEOUT-CANARY', 'TimeoutError');
    return new Response('BODY-CANARY', { status: kind === '502' ? 502 : 200 });
  });
  const failure = await reviseWithLlm({
    nodes: [{ id: 'a', type: 'action', text: 'SCRIPT-CANARY' }],
    nodeIds: ['a'], instruction: 'PROMPT-CANARY', userId: 'fake', requestId: kind, scopeType: 'selection',
  }).catch((error: unknown) => error);
  expect(failure).toMatchObject({ code: 'UPSTREAM_ERROR', retryable: true });
  const calls = Object.values(logger).flatMap(fn => jest.isMockFunction(fn) ? fn.mock.calls : []);
  expect(inspect([failure, calls], { depth: null, showHidden: true })).not.toContain('CANARY');
  const failures = calls.filter(([, message]) => !['Starting AgentOS workflow', 'AgentOS workflow started'].includes(String(message)));
  expect(failures).toHaveLength(1);
  expect(failures[0][0]).toMatchObject({ requestId: kind, ...(kind === 'malformed' ? { status: 200 } : {}) });
});
