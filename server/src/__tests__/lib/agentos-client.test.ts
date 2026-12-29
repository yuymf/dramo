import { afterEach, expect, it, jest } from '@jest/globals';
import { startWorkflowRun } from '../../lib/agentos-client.js';
import { logger } from '../../lib/logger.js';

jest.mock('../../lib/logger.js', () => ({ logger: { info: jest.fn(), error: jest.fn() } }));

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it('reports a failed workflow once without exposing the upstream body', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('private screenplay', { status: 502 }));
  await expect(startWorkflowRun('revise', {}, { requestId: 'test-id' }))
    .rejects.toThrow(/^AGENTOS_502$/);
  expect(logger.error).toHaveBeenCalledTimes(1);
  expect(logger.error).toHaveBeenCalledWith(
    expect.objectContaining({ status: 502, requestId: 'test-id' }), expect.any(String)
  );
  expect(JSON.stringify(jest.mocked(logger.error).mock.calls)).not.toContain('private screenplay');
});
