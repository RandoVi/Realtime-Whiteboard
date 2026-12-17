import { WebSocketGateway, OnGatewayConnection, OnGatewayDisconnect, WebSocketServer, SubscribeMessage, MessageBody, ConnectedSocket, OnGatewayInit } from "@nestjs/websockets";

import { BoardService } from "./service/BoardService";
import { Server, Socket } from "socket.io";
import { Logger, UseFilters, UseGuards } from "@nestjs/common";
import { BoardCommandDTO } from "./dto/BoardCommandDTO";
import { BoardObjectPresenceDTO } from "../../models/boardObjectPresenceDTO";
import { BoardObjectEditorDTO } from "../../models/boardObjectEditorDTO";
import { BoardStateDTO } from "./dto/BoardStateDTO";
import { BoardCommandType } from "../../lib/types/BoardCommandType";
import { BoardObjectDTO } from "./dto/BoardObjectDTO";
import { plainToInstance } from "class-transformer";
import { WsRateLimitGuard } from "../../lib/rate-limit/ws-rate-limit.guard";
import { WsConnectionLimitService } from "../../lib/rate-limit/ws-connection-limit-service";
//import { RateLimit } from "../../lib/rate-limit/rate-limit.decorator";
import { appError, AppErrorCode } from "../../lib/errors/app.exception";
import { GlobalWsExceptionFilter } from "../../lib/errors/GlobalWsSocketExceptionFilter";
import { randomUUID } from "crypto";
import { AiBoardService, type AiViewport } from "./service/AiBoardService";
import { describeAiFailure } from "./service/describeAiFailure";
import { configuredAiModels } from "./service/AiModelProvider";
import type { BoardObject as SharedBoardObject, EditorCommand } from "@whiteboard/common";
import { BoardImages } from './service/BoardImages';
import { placeUploadedImage } from './service/placeUploadedImage';


@WebSocketGateway({
    transports: ["websocket"],
    maxHttpBufferSize: 8 * 1024 * 1024,
    cors: {
        origin: "http://localhost:5173",
        credentials: true,
    },
})
@UseFilters(GlobalWsExceptionFilter)
@UseGuards(WsRateLimitGuard)
export class BoardGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect{

    constructor(
        private readonly boards: BoardService,
        private readonly connectionLimit: WsConnectionLimitService,
        private readonly ai: AiBoardService,
        private readonly images: BoardImages,
    ) {}

    private readonly logger = new Logger(BoardGateway.name);
    private readonly aiRequests = new Map<string, number[]>();
    private readonly appliedAiBatches = new Map<string, number>();

    @WebSocketServer()
    io!: Server;

    afterInit() {
        this.logger.log("Initialized");
    }
        
    handleConnection(client: Socket) {
        const userId = client.data.userId;

        this.logger.log(`CONNECTED - Client id: ${client.id} connected`);
        const allowed =this.connectionLimit.connect(userId, 10);

        if (!allowed) {
            client.disconnect(true);
        }
    }

    handleDisconnect(client: Socket) {
        const userId = client.data.userId;

        this.connectionLimit.disconnect(userId);
        this.aiRequests.delete(client.id);
        if (client.data.boardId && this.boards.hasBoardInServer(client.data.boardId)) {
            this.emitBoardMembers(client.data.boardId, client.id);
        }
        this.logger.log(`DISCONNECTED - Client id: ${client.id} disconnected`);
    }

    private emitBoardMembers(boardId: string, excludeSocketId?: string) {
        const board = this.boards.getBoardFromServer(boardId);
        const onlineUserIds = new Set<string>();

        for (const socketId of this.io.sockets.adapter.rooms.get(boardId) ?? []) {
            if (socketId === excludeSocketId) continue;
            const userId = this.io.sockets.sockets.get(socketId)?.data.boardUserId;
            if (userId) onlineUserIds.add(userId);
        }

        this.io.to(boardId).emit("board-members", {
            boardId,
            members: board.users.getAll().map(user => ({
                userId: user.userId,
                username: user.username,
                color: user.color,
                online: onlineUserIds.has(user.userId),
            })),
        });
    }

    @SubscribeMessage('board-image-upload')
    async handleImageUpload(
        @ConnectedSocket() socket: Socket,
        @MessageBody() data: { boardId?: string; base64?: string; x?: number; y?: number;
            viewportWidth?: number; viewportHeight?: number; zoom?: number },
    ) {
        try {
            if (!data || typeof data.boardId !== 'string' || data.boardId !== socket.data.boardId ||
                !socket.rooms.has(data.boardId) || !Number.isFinite(data.x) || !Number.isFinite(data.y)) {
                throw new Error('Not connected to this board');
            }
            const board = this.boards.getBoardFromServer(data.boardId);
            if (!board.users.has(socket.data.boardUserId)) throw new Error('User is not on this board');
            const uploaded = await this.images.upload(board.id, data.base64);
            const placement = placeUploadedImage(uploaded.width, uploaded.height,
                data.x!, data.y!, data.viewportWidth, data.viewportHeight, data.zoom);
            const object = plainToInstance(BoardObjectDTO, {
                id: randomUUID(), type: 'image', ...placement,
                rotation: 0, url: uploaded.url, publicId: uploaded.publicId,
            });
            try {
                await this.boards.createObjectInBoard(board.id, object);
            } catch (error) {
                await this.images.deleteImage(uploaded.publicId);
                throw error;
            }
            this.io.to(board.id).emit('boardObjectCommand', {
                id: randomUUID(), boardId: board.id, userId: socket.data.boardUserId,
                command: { type: 'createBoardObject', boardObject: object },
            });
            return { ok: true };
        } catch (error) {
            this.logger.warn(`Image upload rejected: ${error instanceof Error ? error.message : String(error)}`);
            return { ok: false, error: error instanceof Error ? error.message : 'Image upload failed' };
        }
    }
    @SubscribeMessage("board-ai-apply")
    handleAiApply(
        @ConnectedSocket() socket: Socket,
        @MessageBody() data: { boardId?: string; batchId?: string; commands?: EditorCommand[]; sourceObjects?: SharedBoardObject[] },
    ): { ok: boolean; error?: string; objects?: SharedBoardObject[] } {
        try {
            if (!data || typeof data.boardId !== "string" || typeof data.batchId !== "string" ||
                !/^[0-9a-f-]{36}$/i.test(data.batchId) ||
                data.boardId !== socket.data.boardId || !socket.rooms.has(data.boardId)) {
                throw appError(AppErrorCode.INVALID_INPUT, { details: "Not connected to this board" });
            }
            const board = this.boards.getBoardFromServer(data.boardId);
            if (!board.users.has(socket.data.boardUserId)) {
                throw appError(AppErrorCode.INVALID_INPUT, { details: "User is not on this board" });
            }
            const batchKey = `${board.id}:${socket.data.boardUserId}:${data.batchId}`;
            if (this.appliedAiBatches.has(batchKey)) {
                return { ok: true, objects: board.objects.getAll() as SharedBoardObject[] };
            }
            this.boards.applyAiBatch(board.id, data.commands!, data.sourceObjects!);
            this.appliedAiBatches.set(batchKey, Date.now());
            for (const [key, time] of this.appliedAiBatches) {
                if (Date.now() - time > 10 * 60_000 || this.appliedAiBatches.size > 1000) {
                    this.appliedAiBatches.delete(key);
                }
            }
            this.io.to(board.id).emit("board-ai-applied", { batchId: data.batchId, commands: data.commands });
            return { ok: true, objects: board.objects.getAll() as SharedBoardObject[] };
        } catch (error) {
            this.logger.warn(`AI batch rejected: ${error instanceof Error ? error.message : String(error)}`);
            return { ok: false, error: "The board changed or this preview is invalid. Generate a new preview." };
        }
    }
    // @RateLimit({
    //     limit: 1,
    //     windowMs: 1_000,
    // })
    @SubscribeMessage("boardCommand")
    async handleBoard(
        @ConnectedSocket() socket: Socket,
        @MessageBody() data: BoardCommandDTO
    ) {
        switch (data.type) {
            case BoardCommandType.CREATE: {
                
                if (!data.user) {
                    throw appError(AppErrorCode.NO_DATA, {
                        details: "No user data provided"
                    })
                }
                const board = await this.boards.createBoardAndPersist(data.user.username);

                socket.join(board.id);

                const dto = new BoardStateDTO(board.ownerId, board.id, board.ownerId, board.objects.getAll(), board.users.getAll(), board.messages);

                socket.data.boardId = board.id;
                socket.data.boardUserId = board.ownerId;
                socket.emit("board-state", dto);
                this.emitBoardMembers(board.id);
                this.logger.log(`Board created with id: ${board.id}`);
                break;
            }
            case BoardCommandType.JOIN:{
                if (!data.id || !data.user) {
                    ///////////////////////////////////////////////////////////////////////////////////////////////////
                    ///////////////////////////////////////////////////////////////////////////////////////////////////
                    ///////////////////////////////////////////////////////////////////////////////////////////////////
                    socket.emit("join-board-response", "Malformed data sent with socket")

                    throw appError(AppErrorCode.NO_DATA, {
                        details: "Malformed data provided for joining",
                        context: {
                            dataId: data.id,
                            dataUserId: data.user?.userId
                        }
                    })
                }

                const board = await this.boards.getBoardOrThrow(data.id);

                const newUser = await this.boards.upsertUserInBoard(data.id, data.user.username);

                const dto = new BoardStateDTO(newUser.userId, board.id, board.ownerId, board!.objects.getAll(), board.users.getAll(), board.messages);

                socket.join(board!.id);
                socket.data.boardId = board.id;
                socket.data.boardUserId = newUser.userId;
                socket.emit("board-state", dto);
                socket.broadcast.to(board!.id).emit("user-joined-board", newUser)
                this.emitBoardMembers(board.id);
                this.logger.log(`User ${newUser!.username} joined board ${data.id}`);
                break;
            }
            case BoardCommandType.LEAVE:{
                if (!data.id || !data.user) {
                    throw appError(AppErrorCode.NO_DATA, {
                        details: "No data provided for leaving the board",
                        context: {
                            boardId: data.id,
                            userId: data.user?.userId
                        }
                    });
                }

                const board = this.boards.getBoardFromServer(data.id);
                    
                await this.boards.deleteUserFromBoard(data.id, data.user.userId);
                
                socket.leave(board.id);
                if (socket.data.boardId === board.id) {
                    delete socket.data.boardId;
                    delete socket.data.boardUserId;
                }
                socket.broadcast.to(board.id).emit("user-left-board", {
                    userId: data.user.userId,
                    username: data.user.username
                })
                this.emitBoardMembers(board.id);
                this.logger.log("User" + data.user.username + " left  the board with id: " + data.id)
                break;
            }
            case BoardCommandType.GET: {
                if (!data.id) {
                    throw appError(AppErrorCode.NO_DATA, {
                        details: "No board id provided",
                    })
                }
                const board = await this.boards.getBoardOrThrow(data.id);

                socket.emit("get-board-response", {
                    boardId: board.id,
                    hostId: board.ownerId,
                })
                break;
            }
            case BoardCommandType.DELETE:
                if (!data.id) {
                    throw appError(AppErrorCode.NO_DATA, {
                        details: "No board id provided",
                    })
                }

                const board = await this.boards.getBoardOrThrow(data.id);

                /* This is missing a validation check whether or not the request is valid, but it was kind of pointless anyway since they are deleted on expiration? */
                this.boards.deleteBoardFromServer(data.id)

                this.io.in(board.id).socketsLeave(board.id);

                this.logger.log(`Board ${board.id} deleted, user sockets removed`);

                break;
            default:
                this.logger.log("HandleBoard default response, no commands given")
                break;
        }
    }

    @SubscribeMessage("board-chat-send")
    handleChatMessage(
        @ConnectedSocket() socket: Socket,
        @MessageBody() data: { boardId?: string; text?: string },
    ) {
        if (!data || typeof data.boardId !== "string" ||
            data.boardId !== socket.data.boardId ||
            !socket.rooms.has(data.boardId) ||
            typeof data.text !== "string") {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "Invalid board chat message" });
        }

        const text = data.text.trim();
        if (!text || text.length > 1000) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "Chat messages must be 1 to 1000 characters" });
        }

        const board = this.boards.getBoardFromServer(data.boardId);
        const user = board.users.get(socket.data.boardUserId);
        if (!user) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "User is not on this board" });
        }

        const message = {
            id: randomUUID(),
            userId: user.userId,
            username: user.username,
            color: user.color!,
            text,
            createdAt: new Date().toISOString(),
        };
        this.boards.addChatMessage(board.id, message);
        this.io.to(board.id).emit("board-chat-message", message);
        return { ok: true };
    }

    @SubscribeMessage("board-ai-propose")
    async handleAiProposal(
        @ConnectedSocket() socket: Socket,
        @MessageBody() data: { boardId?: string; instruction?: string; selectedIds?: string[]; viewport?: AiViewport },
    ) {
        const requestId = randomUUID().slice(0, 12);
        try {
        if (!data || typeof data.boardId !== "string" ||
            data.boardId !== socket.data.boardId || !socket.rooms.has(data.boardId)) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "Not connected to this board" });
        }
        const instruction = data.instruction?.trim();
        if (typeof instruction !== "string" || instruction.length < 1 || instruction.length > 2000 ||
            !Array.isArray(data.selectedIds) || data.selectedIds.length > 350 ||
            data.selectedIds.some(id => typeof id !== "string") ||
            !data.viewport || ![data.viewport.x, data.viewport.y, data.viewport.width, data.viewport.height]
                .every(value => typeof value === "number" && Number.isFinite(value)) ||
            data.viewport.width <= 0 || data.viewport.height <= 0 ||
            data.viewport.width > 100_000 || data.viewport.height > 100_000) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "Invalid AI proposal request" });
        }
        const board = this.boards.getBoardFromServer(data.boardId);
        if (!board.users.has(socket.data.boardUserId)) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "User is not on this board" });
        }
        const selectedIds = [...new Set(data.selectedIds)];
        const selected = selectedIds.map(id => board.objects.get(id));
        if (selected.some(object => !object)) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "Selected object no longer exists" });
        }
        const now = Date.now();
        const recent = (this.aiRequests.get(socket.id) ?? []).filter(time => now - time < 60_000);
        if (recent.length >= 5) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "Please wait before requesting another AI preview" });
        }
        this.aiRequests.set(socket.id, [...recent, now]);
        return await this.ai.propose(instruction, selected as SharedBoardObject[], data.viewport,
            board.objects.getAll() as SharedBoardObject[]);
        } catch (error) {
            const failure = describeAiFailure(error);
            const entry = JSON.stringify({
                event: "board-ai-propose",
                requestId,
                code: failure.code,
                message: failure.message,
                explanation: failure.explanation,
                models: configuredAiModels().map(candidate => candidate.model).join(","),
                instructionLength: typeof data?.instruction === "string" ? data.instruction.length : undefined,
                selectedCount: Array.isArray(data?.selectedIds) ? data.selectedIds.length : undefined,
                ...(failure.code === "UNEXPECTED" && error instanceof Error ? {
                    errorType: error.name,
                    stackFrames: error.stack?.split("\n").slice(1, 6).map(frame => frame.trim()),
                } : {}),
                ...failure.diagnostics,
            });
            if (failure.level === "error") this.logger.error(entry);
            else this.logger.warn(entry);
            return { error: failure.message, requestId };
        }
    }
    // @RateLimit({
    //     limit: 3,
    //     windowMs: 1_000,
    // })
    @SubscribeMessage("boardObjectCommand")
    async handleObjectCommand(
        @ConnectedSocket() socket: Socket,
        @MessageBody() data: BoardObjectEditorDTO,
    ) {
        switch (data.command.type){
            case "createBoardObject": {

                const dto = plainToInstance(
                    BoardObjectDTO,
                    data.command.boardObject
                );

                const board = await this.boards.createObjectInBoard(data.boardId, dto,
                    data.command.beforeObjectId);

                socket.broadcast.to(board!.id).emit("boardObjectCommand", data);
                break
            } case "updateBoardObject": {

                const dto = plainToInstance(
                    BoardObjectDTO,
                    {
                        id: data.command.boardObjectId,
                        ...data.command.updates
                    }
                );

                const board = await this.boards.updateObjectInBoard(data.boardId, dto);
                
                socket.broadcast.to(board!.id).emit("boardObjectCommand", data);
                break
            }
            case "deleteBoardObject": {

                const board = await this.boards.deleteObjectInBoard(data.boardId, data.command.boardObjectId);

                socket.broadcast.to(board.id).emit("boardObjectCommand", data);
                break
            }

            case "bringBoardObjectToFront": {
                const board = this.boards.getBoardFromServer(data.boardId)

                if (this.boards.moveObjectToFront(board.id, data.command.boardObjectId)) {
                    socket.broadcast.to(board.id).emit("boardObjectCommand", data);
                }
                break
            }
            case "bringBoardObjectsToFront": {
                const board = this.boards.getBoardFromServer(data.boardId)

                const requestedIds = new Set(data.command.boardObjectIds);
                const objectIds = board.objects.getAll()
                    .filter(object => requestedIds.has(object.id))
                    .map(object => object.id);
                for (const objectId of objectIds) {
                    this.boards.moveObjectToFront(board.id, objectId);
                }

                if (objectIds.length > 0) {
                    socket.broadcast.to(board.id).emit("boardObjectCommand", {
                        ...data,
                        command: { ...data.command, boardObjectIds: objectIds },
                    });
                }
                break
            }
            default: {
                this.logger.log("Unknown command for boardObjectCommand")
            }
                
        }
    }
    // @RateLimit({
    //     limit: 120,
    //     windowMs: 1_000,
    // })
    @SubscribeMessage("boardPresenceCommand")
    async handleSocketCommand(
        @ConnectedSocket() socket: Socket,
        @MessageBody() data: BoardObjectPresenceDTO,
    ) {
        if (data) {
            if(!data.command) {
                throw appError(AppErrorCode.NO_DATA, {
                    details: "No command provided",
                })
            }
            const board = this.boards.getBoardFromServer(data.boardId)

            socket.broadcast.to(board.id).emit("boardPresenceCommand", data);
        } else {
            throw appError(AppErrorCode.NO_DATA, {
                details: "No data provided for presence command",
            })
        }
    }
}



