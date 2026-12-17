import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Socket } from "socket.io";
import { BoardGateway } from "./board.gateway";
import type { BoardImages } from "./service/BoardImages";
import type { BoardService } from "./service/BoardService";
import type { AiBoardService } from "./service/AiBoardService";
import type { WsConnectionLimitService } from "../../lib/rate-limit/ws-connection-limit-service";

test("AI request failures are logged with a reference and without the prompt", async () => {
    const gateway = new BoardGateway({} as BoardService, {} as WsConnectionLimitService, {} as AiBoardService, {} as BoardImages);
    const logs: string[] = [];
    (gateway as unknown as { logger: { warn: (entry: string) => void; error: (entry: string) => void } }).logger = {
        warn: entry => logs.push(entry),
        error: entry => logs.push(entry),
    };
    const socket = { id: "socket-1", data: { boardId: "board-1" }, rooms: new Set(["board-1"]) } as unknown as Socket;
    const response = await gateway.handleAiProposal(socket, {
        boardId: "wrong-board", instruction: "PRIVATE TRAVEL PROMPT",
        selectedIds: [], viewport: { x: 0, y: 0, width: 800, height: 600 },
    });
    assert.ok("error" in response);
    assert.equal(logs.length, 1);
    const entry = JSON.parse(logs[0]!) as Record<string, unknown>;
    assert.equal(entry.event, "board-ai-propose");
    assert.equal(entry.requestId, response.requestId);
    assert.equal(entry.code, "REQUEST_VALIDATION");
    assert.equal(typeof entry.explanation, "string");
    assert.equal(logs[0]!.includes("PRIVATE TRAVEL PROMPT"), false);
});
