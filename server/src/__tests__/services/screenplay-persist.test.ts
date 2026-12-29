import { describe, it, expect, jest, beforeEach } from '@jest/globals';

jest.mock('../../lib/db', () => ({
  prisma: {},
}));

jest.mock('../../lib/agentos-client', () => ({
  startWorkflowRun: jest.fn(),
}));

jest.mock('../../services/llm-config.service', () => ({
  LLMConfigService: jest.fn().mockImplementation(() => ({ getLLMHeaders: jest.fn() })),
}));

import { prisma } from '../../lib/db.js';
import { ScreenplayService } from '../../services/screenplay.service.js';

type Args = Record<string, unknown>;
type AsyncMock = jest.MockedFunction<(...args: unknown[]) => Promise<unknown>>;

const node = (text: string) => [{ id: 'n1', type: 'action', text }];
const scope = { type: 'selection', nodeIds: ['n1'] };
const T0 = new Date('2024-01-01T00:00:00.000Z');

function makeDb() {
  const state = {
    doc: {
      id: 's1',
      episodeId: 'e',
      title: 't',
      cover: {},
      nodes: node('A'),
      updatedAt: T0,
    } as Args & { updatedAt: Date; nodes: Array<{ id: string; type: string; text: string }> },
    version: 0,
    txDepth: 0,
    commits: 0,
    rollbacks: 0,
    order: [] as string[],
  };
  const assertInTx = (name: string) => {
    if (state.txDepth === 0) throw new Error(`${name} escaped the transaction`);
    state.order.push(name);
  };
  const deriveDelegate = (name: string) => ({ upsert: jest.fn(async () => { assertInTx(name); return { id: name }; }) });

  const tx = {
    screenplay: {
      findUnique: jest.fn(async () => ({ updatedAt: state.doc.updatedAt })),
      findUniqueOrThrow: jest.fn(async () => { assertInTx('screenplay.findUniqueOrThrow'); return state.doc; }),
      update: jest.fn(async ({ data }: Args) => {
        assertInTx('screenplay.update');
        state.doc = { ...state.doc, ...(data as Args), updatedAt: new Date(state.doc.updatedAt.getTime() + 1) };
        return state.doc;
      }),
      updateMany: jest.fn(async ({ where, data }: Args) => {
        assertInTx('screenplay.updateMany');
        const guard = (where as Args).updatedAt as Date | undefined;
        if (guard && state.doc.updatedAt.getTime() !== guard.getTime()) return { count: 0 };
        state.doc = {
          ...state.doc,
          ...(data as Args),
          updatedAt: (data as Args).updatedAt as Date ?? new Date(state.doc.updatedAt.getTime() + 1),
        };
        return { count: 1 };
      }),
      create: jest.fn(async ({ data }: Args) => {
        assertInTx('screenplay.create');
        state.doc = { ...state.doc, id: 's1', ...(data as Args), updatedAt: new Date(T0.getTime() + 1) };
        return state.doc;
      }),
    },
    screenplayVersion: {
      findFirst: jest.fn(async () => (state.version > 0 ? { version: state.version } : null)),
      create: jest.fn(async ({ data }: Args) => {
        assertInTx('version.create');
        state.version = (data as Args).version as number;
        return { id: 'v' + state.version };
      }),
    },
    location: deriveDelegate('location.upsert'),
    character: deriveDelegate('character.upsert'),
    prop: deriveDelegate('prop.upsert'),
    scene: {
      ...deriveDelegate('scene.upsert'),
      findMany: jest.fn(async () => { assertInTx('scene.findMany'); return []; }),
    },
    shot: {
      updateMany: jest.fn(async () => { assertInTx('shot.updateMany'); return { count: 0 }; }),
    },
  };

  const escape = (name: string) => jest.fn(async () => { throw new Error(`${name} escaped the transaction`); });
  // Serialize the stubbed transactions so each rollback restores its own snapshot.
  let queue: Promise<unknown> = Promise.resolve();
  const execute = async (fn: unknown) => {
    const snapshot = { doc: { ...state.doc }, version: state.version };
    state.txDepth += 1;
    try {
      const result = await (fn as (client: typeof tx) => Promise<unknown>)(tx);
      state.commits += 1;
      return result;
    } catch (err) {
      state.doc = snapshot.doc as typeof state.doc;
      state.version = snapshot.version;
      state.rollbacks += 1;
      throw err;
    } finally {
      state.txDepth -= 1;
    }
  };
  const db = {
    $transaction: jest.fn((fn: unknown) => {
      const run = queue.then(() => execute(fn));
      queue = run.catch(() => undefined);
      return run;
    }),
    project: {
      findUnique: jest.fn(async () => ({
        id: 'p', type: 'script', format: 'hollywood', shareMode: 'invite',
        shareToken: 't', published: false, allowCopy: true,
      })),
    },
    projectMember: { findUnique: jest.fn(async () => ({ role: 'EDITOR' })) },
    episode: { findFirst: jest.fn(async () => ({ id: 'e', name: 'ep', screenplay: state.doc })) },
    screenplay: {
      findUnique: escape('outer.screenplay.findUnique'),
      update: escape('outer.screenplay.update'),
      updateMany: escape('outer.screenplay.updateMany'),
      create: escape('outer.screenplay.create'),
    },
    screenplayVersion: {
      findUnique: jest.fn(async () => null),
      findFirst: escape('outer.screenplayVersion.findFirst'),
      create: escape('outer.screenplayVersion.create'),
    },
    location: { upsert: escape('outer.location.upsert') },
    character: { upsert: escape('outer.character.upsert') },
    prop: { upsert: escape('outer.prop.upsert') },
    scene: { upsert: escape('outer.scene.upsert'), findMany: escape('outer.scene.findMany') },
    shot: { updateMany: escape('outer.shot.updateMany') },
  };

  const setDoc = (text: string, updatedAt: Date) => {
    state.doc = { ...state.doc, nodes: node(text), updatedAt };
  };
  return { state, tx, db, setDoc };
}

let ctx: ReturnType<typeof makeDb>;

describe('ScreenplayService persistence', () => {
  const service = new ScreenplayService();
  const base = T0.toISOString();
  const accept = (body: Args) => service.acceptRevise('p', 'e', 'u', body as never);

  beforeEach(() => {
    ctx = makeDb();
    Object.assign(prisma, ctx.db);
  });

  it('uses a conditional updateMany with updatedAt so a stale base gets CONFLICT', async () => {
    ctx.state.doc = { ...ctx.state.doc, updatedAt: new Date(T0.getTime() + 1000) };
    (ctx.tx.screenplay.updateMany as AsyncMock).mockResolvedValueOnce({ count: 0 });

    await expect(
      service.putScreenplay('p', 'e', 'u', { nodes: node('next'), baseUpdatedAt: base })
    ).rejects.toMatchObject({ code: 'CONFLICT', message: '剧本已变化，请重新加载' });
    expect(ctx.tx.screenplay.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 's1', updatedAt: new Date(base) },
    }));
    expect(ctx.tx.screenplayVersion.create).not.toHaveBeenCalled();
  });

  it('two writes with the same base: exactly one commits, the other gets CONFLICT', async () => {
    const settled = await Promise.allSettled([
      service.putScreenplay('p', 'e', 'u', { title: 'a', nodes: node('A'), baseUpdatedAt: base }),
      service.putScreenplay('p', 'e', 'u', { title: 'b', nodes: node('B'), baseUpdatedAt: base }),
    ]);
    expect(settled.map((s) => s.status)).toEqual(['fulfilled', 'rejected']);
    const conflict = settled.find((s) => s.status === 'rejected') as PromiseRejectedResult;
    expect(conflict.reason).toMatchObject({ code: 'CONFLICT' });
    expect(ctx.state.version).toBe(1);
    expect(ctx.state.commits).toBe(1);
    expect(ctx.state.rollbacks).toBe(1);
  });

  it('derives inside the same transaction as the version row', async () => {
    await service.putScreenplay('p', 'e', 'u', {
      nodes: [
        { id: 'h', type: 'scene_heading', text: 'INT. ROOM - DAY' },
        { id: 'c', type: 'character', text: '@Ada' },
        { id: 'a', type: 'action', text: '#Box' },
      ],
      baseUpdatedAt: base,
    });
    expect(ctx.tx.location.upsert).toHaveBeenCalled();
    expect(ctx.tx.character.upsert).toHaveBeenCalled();
    expect(ctx.tx.prop.upsert).toHaveBeenCalled();
    expect(ctx.tx.scene.upsert).toHaveBeenCalled();
    expect(ctx.state.order.indexOf('version.create')).toBeLessThan(ctx.state.order.indexOf('location.upsert'));
    expect(ctx.state.commits).toBe(1);
  });

  it('rolls back the version row when derivation fails', async () => {
    (ctx.tx.location.upsert as AsyncMock).mockRejectedValueOnce(new Error('derive failed'));
    await expect(
      service.putScreenplay('p', 'e', 'u', {
        nodes: [{ id: 'h', type: 'scene_heading', text: 'INT. FAIL - DAY' }],
        baseUpdatedAt: base,
      })
    ).rejects.toThrow('derive failed');
    expect(ctx.state.rollbacks).toBe(1);
    expect(ctx.state.version).toBe(0);
    expect(ctx.state.doc.nodes[0].text).toBe('A');
  });

  it('rejects a proposal whose preview version or scoped content is stale', async () => {
    const preview = await service.previewRevise('p', 'e', 'u', { instruction: '', scope });
    const T1 = new Date(T0.getTime() + 1000);
    ctx.setDoc('B', T1);
    const proposalBaseUpdatedAt = (preview as unknown as Args).baseUpdatedAt as string;
    const sourceDigest = (preview as unknown as Args).sourceDigest as string;
    expect(proposalBaseUpdatedAt).toBe(base);
    expect(typeof sourceDigest).toBe('string');

    await expect(
      accept({
        replacements: preview.replacements,
        scope: preview.scope,
        baseUpdatedAt: T1.toISOString(),
        proposalBaseUpdatedAt,
        sourceDigest,
      })
    ).rejects.toMatchObject({ code: 'CONFLICT', message: '提案已过时，请重新预览' });

    await expect(
      accept({
        replacements: preview.replacements,
        scope: preview.scope,
        baseUpdatedAt: T1.toISOString(),
        proposalBaseUpdatedAt: T1.toISOString(),
        sourceDigest,
      })
    ).rejects.toMatchObject({ code: 'CONFLICT', message: '提案内容已变化，请重新预览' });

    expect(ctx.tx.screenplayVersion.create).not.toHaveBeenCalled();
    expect(ctx.state.doc.nodes[0].text).toBe('B');
  });

  it('accepts a proposal generated against the current content', async () => {
    const preview = await service.previewRevise('p', 'e', 'u', { instruction: '', scope });
    const result = await accept({
      replacements: preview.replacements,
      scope: preview.scope,
      baseUpdatedAt: base,
      proposalBaseUpdatedAt: (preview as unknown as Args).baseUpdatedAt,
      sourceDigest: (preview as unknown as Args).sourceDigest,
    });
    expect(result.nodes[0].text).toBe('A');
    expect(ctx.state.commits).toBe(1);
  });
});
