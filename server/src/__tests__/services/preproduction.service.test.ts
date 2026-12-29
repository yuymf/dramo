import { describe, it, expect, jest, beforeEach } from '@jest/globals';

jest.mock('../../lib/db', () => ({
  prisma: {
    project: { findUnique: jest.fn() },
    projectMember: { findUnique: jest.fn() },
    episode: { findFirst: jest.fn() },
    scene: { findMany: jest.fn(), upsert: jest.fn() },
    shot: { findMany: jest.fn(), updateMany: jest.fn() },
    location: { upsert: jest.fn() },
    character: { upsert: jest.fn() },
    prop: { upsert: jest.fn() },
  },
}));

import { prisma } from '../../lib/db.js';
import { PreproductionService } from '../../services/preproduction.service.js';

type AsyncMock = jest.MockedFunction<(...args: unknown[]) => Promise<unknown>>;
const db = prisma as unknown as Record<string, Record<string, AsyncMock>>;

const sceneRows = [
  { id: 'scene-1', episodeId: 'e', heading: 'INT. ROOM - DAY', locationName: 'ROOM', sortOrder: 0 },
];
const nodes = [
  { type: 'scene_heading', text: 'INT. ROOM - DAY' },
  { type: 'character', text: 'Ada' },
  { type: 'action', text: '#Box' },
];

describe('PreproductionService.listScenes', () => {
  const service = new PreproductionService();

  beforeEach(() => {
    jest.clearAllMocks();
    db.project.findUnique.mockResolvedValue({
      id: 'p',
      type: 'script',
      format: 'hollywood',
      shareMode: 'invite',
      shareToken: 'share',
      published: false,
      allowCopy: true,
    });
    db.projectMember.findUnique.mockResolvedValue({ role: 'VIEWER' });
    db.episode.findFirst.mockResolvedValue({
      id: 'e',
      projectId: 'p',
      screenplay: { nodes },
    });
    db.scene.findMany.mockResolvedValue(sceneRows);
    db.shot.findMany.mockResolvedValue([]);
  });

  it('reads scenes without a single write, even for a VIEWER with derivable nodes', async () => {
    const result = await service.listScenes('p', 'e', 'u');

    expect(result).toEqual({
      scenes: [
        {
          id: 'scene-1',
          heading: 'INT. ROOM - DAY',
          locationName: 'ROOM',
          sortOrder: 0,
        },
      ],
    });
    expect(db.scene.findMany).toHaveBeenCalledTimes(1);
    expect(db.scene.findMany).toHaveBeenCalledWith({
      where: { episodeId: 'e' },
      orderBy: { sortOrder: 'asc' },
    });
    for (const write of [
      db.location.upsert,
      db.character.upsert,
      db.prop.upsert,
      db.scene.upsert,
      db.shot.updateMany,
    ]) {
      expect(write).not.toHaveBeenCalled();
    }
  });

  it('rejects a non-member without reading or writing', async () => {
    db.projectMember.findUnique.mockResolvedValue(null);

    await expect(service.listScenes('p', 'e', 'outsider')).rejects.toMatchObject({
      message: '不是该项目成员',
    });
    expect(db.scene.findMany).not.toHaveBeenCalled();
    expect(db.scene.upsert).not.toHaveBeenCalled();
  });

  it('still refuses a VIEWER write to shots', async () => {
    await expect(service.putShots('p', 'e', 'u', [])).rejects.toMatchObject({
      message: 'Viewer 不可调用',
    });
  });
});
