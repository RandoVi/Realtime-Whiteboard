import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Server, Socket } from "socket.io";
import type { BoardObject, EditorCommand } from "@whiteboard/common";
import { BoardManager } from "../../managers/BoardManager";
import { BoardUser } from "../../models/boardUser";
import type { BoardRepository } from "./repository/BoardRepository";
import type { BoardObject as StoredBoardObject } from "./schemas/BoardObjectSchema";
import type { AiBoardService } from "./service/AiBoardService";
import { BoardService } from "./service/BoardService";
import type { WsConnectionLimitService } from "../../lib/rate-limit/ws-connection-limit-service";
import { BoardGateway } from "./board.gateway";
import type { BoardImages } from "./service/BoardImages";

const rectangle = (id: string): Extract<BoardObject, { type: "rectangle" }> => ({
    id, type: "rectangle", x: 0, y: 0, width: 100, height: 60,
    rotation: 0, fill: "#ffffff", stroke: "#1E3A5F", strokeWidth: 2,
});

test("AI apply rejects a later invalid command without applying an earlier one", async () => {
    const savedSnapshots: { boardId: string; objects: unknown[] }[][] = [];
    const service = new BoardService({
        saveManyObjectSnapshots: async (changes: { boardId: string; objects: unknown[] }[]) => {
            savedSnapshots.push(changes);
        },
        saveManyActivityUpdates: async () => {},
    } as unknown as BoardRepository, {} as BoardImages);
    try {
        const board = new BoardManager("board-1", "user-1");
        board.addUser(new BoardUser("user-1", "Alice"));
        board.addObject(rectangle("existing") as StoredBoardObject);
        (service as unknown as { boards: Map<string, BoardManager> }).boards.set(board.id, board);
        const emitted: unknown[] = [];
        const socket = {
            data: { boardId: board.id, boardUserId: "user-1" }, rooms: new Set([board.id]),
            broadcast: { to: () => ({ emit: (_event: string, value: unknown) => emitted.push(value) }) },
        } as unknown as Socket;
        const gateway = new BoardGateway(service, {} as WsConnectionLimitService, {} as AiBoardService, {} as BoardImages);
        gateway.io = { to: () => ({ emit: (_event: string, value: unknown) => emitted.push(value) }) } as unknown as Server;
        const batchId = "00000000-0000-4000-8000-000000000001";
        const first: EditorCommand = { type: "createBoardObject", boardObject: rectangle("first") };
        const invalid: EditorCommand = {
            type: "updateBoardObject", boardObjectId: "missing", updates: { x: 20 },
        };
        const rejected = gateway.handleAiApply(socket, {
            boardId: board.id, batchId, sourceObjects: [], commands: [first, invalid],
        });
        assert.equal(rejected.ok, false);
        assert.deepEqual(board.objects.getAll().map(object => object.id), ["existing"]);
        assert.equal(emitted.length, 0);

        const accepted = gateway.handleAiApply(socket, {
            boardId: board.id, batchId, sourceObjects: [], commands: [first],
        });
        assert.equal(accepted.ok, true);
        assert.deepEqual(board.objects.getAll().map(object => object.id), ["existing", "first"]);
        assert.equal(emitted.length, 1);
        assert.deepEqual((emitted[0] as { batchId: string; commands: EditorCommand[] }),
            { batchId, commands: [first] });

        const retry = gateway.handleAiApply(socket, {
            boardId: board.id, batchId, sourceObjects: [], commands: [first],
        });
        assert.equal(retry.ok, true);
        assert.equal(emitted.length, 1);

        board.applyObjectUpdate({ id: "existing", x: 25 });
        const stale = gateway.handleAiApply(socket, {
            boardId: board.id, batchId: "00000000-0000-4000-8000-000000000002",
            sourceObjects: [rectangle("existing")], commands: [{
                type: "updateBoardObject", boardObjectId: "existing", updates: { x: 40 },
            }],
        });
        assert.equal(stale.ok, false);
        assert.equal(board.objects.get("existing")?.x, 25);
        assert.equal(emitted.length, 1);

        // Loaded Mongo objects expose their wire representation through toJSON.
        const stored = board.objects.get("existing")!;
        Object.defineProperty(stored, "toJSON", {
            value: () => ({ ...rectangle("existing"), x: 25 }),
        });

        const fresh = gateway.handleAiApply(socket, {
            boardId: board.id, batchId: "00000000-0000-4000-8000-000000000002",
            sourceObjects: [{ ...rectangle("existing"), x: 25 }], commands: [{
                type: "updateBoardObject", boardObjectId: "existing", updates: { x: 40 },
            }],
        });
        assert.equal(fresh.ok, true);
        assert.equal(board.objects.get("existing")?.x, 40);
        assert.equal(emitted.length, 2);
    } finally {
        await service.onApplicationShutdown();
    }
    assert.equal(savedSnapshots.length, 1);
    assert.deepEqual(savedSnapshots[0]?.[0]?.objects.map(object => (object as { id: string }).id),
        ["existing", "first"]);
});
