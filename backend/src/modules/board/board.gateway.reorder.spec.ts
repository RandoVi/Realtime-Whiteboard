import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Socket } from "socket.io";
import { BoardManager } from "../../managers/BoardManager";
import type { BoardObject } from "./schemas/BoardObjectSchema";
import type { BoardRepository } from "./repository/BoardRepository";
import type { AiBoardService } from "./service/AiBoardService";
import { BoardService } from "./service/BoardService";
import type { WsConnectionLimitService } from "../../lib/rate-limit/ws-connection-limit-service";
import { BoardGateway } from "./board.gateway";
import type { BoardImages } from "./service/BoardImages";

test("a reorder arriving after another user deletes an object keeps the board usable", async () => {
    const persisted: string[] = [];
    const repository = {
        saveManyReorderedObjects: async (changes: { objectId: string }[]) => {
            persisted.push(...changes.map(change => change.objectId));
        },
        saveManyActivityUpdates: async () => {},
    } as unknown as BoardRepository;
    const service = new BoardService(repository, {} as BoardImages);
    try {
        const board = new BoardManager("board-1", "owner-1");
        for (const id of ["deleted", "kept", "other"]) {
            board.addObject({ id, type: "rectangle" } as BoardObject);
        }
        (service as unknown as { boards: Map<string, BoardManager> }).boards.set(board.id, board);
        board.deleteObject("deleted");

        const emitted: { event: string; data: unknown }[] = [];
        const socket = {
            broadcast: { to: (_room: string) => ({
                emit: (event: string, data: unknown) => emitted.push({ event, data }),
            }) },
        } as unknown as Socket;
        const gateway = new BoardGateway(service, {} as WsConnectionLimitService, {} as AiBoardService, {} as BoardImages);
        const command = (value: { type: "bringBoardObjectToFront"; boardObjectId: string } |
            { type: "bringBoardObjectsToFront"; boardObjectIds: string[] }) => ({
            id: "command-1", userId: "user-2", boardId: board.id, command: value,
        });

        await gateway.handleObjectCommand(socket, command({
            type: "bringBoardObjectToFront", boardObjectId: "deleted",
        }));
        assert.equal(emitted.length, 0);

        await gateway.handleObjectCommand(socket, command({
            type: "bringBoardObjectsToFront", boardObjectIds: ["deleted", "kept"],
        }));
        assert.deepEqual(board.objects.getAll().map(object => object.id), ["other", "kept"]);
        assert.deepEqual((emitted[0]?.data as { command: { boardObjectIds: string[] } }).command.boardObjectIds,
            ["kept"]);

        await gateway.handleObjectCommand(socket, command({
            type: "bringBoardObjectToFront", boardObjectId: "other",
        }));
        assert.deepEqual(board.objects.getAll().map(object => object.id), ["kept", "other"]);
        assert.equal(emitted.length, 2);
    } finally {
        await service.onApplicationShutdown();
    }
    assert.deepEqual(persisted, ["kept", "other"]);
});
