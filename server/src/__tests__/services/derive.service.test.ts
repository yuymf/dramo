import { describe, expect, it, jest } from '@jest/globals';

jest.mock('../../lib/db', () => ({
  prisma: {
    scene: { upsert: jest.fn(), findMany: jest.fn() },
    shot: { updateMany: jest.fn() },
  },
}));

import { prisma } from '../../lib/db.js';
import { deriveScenes, parsePropNames } from '../../services/derive.service.js';
import type { ScreenplayNode } from '../../types/screenplay.js';

type AsyncMock = jest.MockedFunction<(...args: unknown[]) => Promise<unknown>>;
const db = prisma as unknown as Record<string, Record<string, AsyncMock>>;

const heading = (text: string): ScreenplayNode => ({ id: text, type: 'scene_heading', text });
const action = (text: string): ScreenplayNode => ({ id: text, type: 'action', text });

describe('parsePropNames', () => {
  it('extracts #道具名 and stops at whitespace or punctuation', () => {
    expect(parsePropNames('她摸出 #旧怀表，指针停了。')).toEqual(['旧怀表']);
    expect(parsePropNames('把 #旧怀表 交给值班员')).toEqual(['旧怀表']);
    expect(parsePropNames('#枪。#证件，#雨伞!')).toEqual(['枪', '证件', '雨伞']);
  });

  it('dedupes and ignores empty hashes', () => {
    expect(parsePropNames('#旧怀表 又是 #旧怀表')).toEqual(['旧怀表']);
    expect(parsePropNames('# 空的 ##')).toEqual([]);
  });
});

describe('deriveScenes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.scene.upsert.mockResolvedValue({ id: 'scene' });
    db.scene.findMany.mockResolvedValue([]);
    db.shot.updateMany.mockResolvedValue({ count: 0 });
  });

  it('marks shots of prior scenes stale when the last heading is removed', async () => {
    db.scene.findMany.mockResolvedValue([{ id: 'scene-old' }]);

    await deriveScenes('e', [action('只剩下动作描述')]);

    expect(db.scene.upsert).not.toHaveBeenCalled();
    expect(db.scene.findMany).toHaveBeenCalledWith({
      where: { episodeId: 'e' },
      select: { id: true },
    });
    expect(db.shot.updateMany).toHaveBeenCalledWith({
      where: { sceneId: { in: ['scene-old'] } },
      data: { stale: true },
    });
  });

  it('only marks disappeared headings and does not write when there are no stale scenes', async () => {
    await deriveScenes('e', [heading('INT. ROOM - DAY')]);

    expect(db.scene.upsert).toHaveBeenCalledWith({
      where: { episodeId_heading: { episodeId: 'e', heading: 'INT. ROOM - DAY' } },
      create: {
        episodeId: 'e',
        heading: 'INT. ROOM - DAY',
        locationName: 'ROOM',
        sortOrder: 0,
      },
      update: { locationName: 'ROOM', sortOrder: 0 },
    });
    expect(db.scene.findMany).toHaveBeenCalledWith({
      where: { episodeId: 'e', heading: { notIn: ['INT. ROOM - DAY'] } },
      select: { id: true },
    });
    expect(db.shot.updateMany).not.toHaveBeenCalled();
  });

  it('does not write when there are neither headings nor stale scenes', async () => {
    await deriveScenes('e', []);

    expect(db.scene.findMany).toHaveBeenCalledTimes(1);
    expect(db.shot.updateMany).not.toHaveBeenCalled();
  });
});
