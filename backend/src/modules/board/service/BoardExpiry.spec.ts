import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoardManager } from '../../../managers/BoardManager';
import type { BoardRepository } from '../repository/BoardRepository';
import type { BoardImages } from './BoardImages';
import { BoardService } from './BoardService';

test('boards expire 12 hours after creation even when recently active', async () => {
  const service = new BoardService({} as BoardRepository, {} as BoardImages);
  try {
    const board = new BoardManager('board-id', 'owner-id');
    board.createdAt = new Date(Date.now() - 12 * 60 * 60 * 1000 - 1);
    board.lastActivity = new Date();
    (service as unknown as { boards: Map<string, BoardManager> }).boards.set(board.id, board);
    assert.equal(service.hasBoardInServer(board.id), false);
    assert.throws(() => service.getBoardFromServer(board.id));
  } finally {
    await service.onApplicationShutdown();
  }
});
