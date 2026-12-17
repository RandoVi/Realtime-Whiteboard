import {  Injectable, Logger, OnApplicationShutdown } from "@nestjs/common";
import { BoardManager } from "../../../managers/BoardManager";
import { ObjectManager } from "../../../managers/ObjectManager";
import { BoardRepository } from "../repository/BoardRepository";
import { IDLE_TIMEOUT } from "../../../lib/idle-timeout";
import { BoardUser } from "../../../models/boardUser";
import { ObjectChange, UserChange } from "../../../lib/types/BoardChanges";
import { randomUUID } from "crypto";
import { BoardObjectDTO } from "../dto/BoardObjectDTO";
import { validateObjectType } from "../../../lib/util/validateObjectType";
import { validateObjectUpdate } from "../../../lib/util/validateObjectUpdate";
import { appError, AppErrorCode } from "../../../lib/errors/app.exception";
import { BoardChatMessage } from "../../../models/boardChatMessage";
import type { BoardObject } from "../schemas/BoardObjectSchema";
import { plainToInstance } from "class-transformer";
import type { BoardObject as SharedBoardObject, EditorCommand } from "@whiteboard/common";
import { BoardImages } from "./BoardImages";

function comparable(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(comparable).join(",")}]`;
    if (value && typeof value === "object") return `{${Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => `${JSON.stringify(key)}:${comparable(item)}`).join(",")}}`;
    return JSON.stringify(value) ?? "null";
}

function wireCopy<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}

@Injectable()
export class BoardService implements OnApplicationShutdown {

    private readonly logger = new Logger(BoardService.name);
    
    private static readonly FLUSH_INTERVAL = 15_000;
    private static readonly CLEANUP_INTERVAL = 30_000;
    private static readonly BOARD_LIFETIME = 12 * 60 * 60 * 1000;
    private static readonly DB_EXPIRATION_TIME = 30 * 1000;

    // Reference for clearing the interval on shutdown
    private flushInterval: NodeJS.Timeout;
    private cleanupInterval: NodeJS.Timeout;
    private cleanupDatabaseInterval: NodeJS.Timeout;

    constructor(
        private readonly boardRepository: BoardRepository,
        private readonly boardImages: BoardImages,
    ) {
        // Persist dirty boards every 15 seconds.
        this.flushInterval = setInterval(
            () => this.flushToDatabase(),
            BoardService.FLUSH_INTERVAL
        );

        // Check for idle boards every 30 seconds.
        this.cleanupInterval = setInterval(
            () => this.cleanupIdleBoards(),
            BoardService.CLEANUP_INTERVAL
        );

        this.cleanupDatabaseInterval = setInterval(
        () => this.deleteExpiredBoards(),
        BoardService.DB_EXPIRATION_TIME
    );
    }

    private readonly boards = new Map<string, BoardManager>();
    private readonly creationLocks = new Set<string>();

    private readonly dirtyObjects = new Map<string, ObjectChange>();
    private readonly dirtyObjectSnapshots = new Map<string, BoardObject[]>();
    private readonly dirtyUsers = new Map<string, UserChange>();
    private readonly dirtyActivity = new Map<string, Date>();

    private objectChangeKey(boardId: string, objectId: string, type: ObjectChange['type'],): string {
        return `${boardId}:${objectId}:${type}`;
    }

    private userChangeKey(boardId: string,userId: string,): string {
        return `${boardId}:${userId}`;
    }

    applyAiBatch(boardId: string, commands: EditorCommand[], sourceObjects: SharedBoardObject[]): void {
        const board = this.getBoardFromServer(boardId);
        if (!Array.isArray(commands) || commands.length < 1 || commands.length > 300 ||
            !Array.isArray(sourceObjects) || sourceObjects.length > 350) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "Invalid AI batch size" });
        }
        const sourceIds = new Set<string>();
        for (const source of sourceObjects) {
            const current = source && typeof source.id === "string"
                ? board.objects.get(source.id) : undefined;
            if (!source || typeof source.id !== "string" || sourceIds.has(source.id) ||
                !current || comparable(wireCopy(current)) !== comparable(wireCopy(source))) {
                throw appError(AppErrorCode.INVALID_INPUT, { details: "Selected objects changed" });
            }
            sourceIds.add(source.id);
        }

        const draft = ObjectManager.fromPersistence(wireCopy(board.objects.getAll()));
        for (const command of commands) {
            if (!command || typeof command !== "object") {
                throw appError(AppErrorCode.INVALID_INPUT, { details: "Invalid AI command" });
            }
            if (command.type === "createBoardObject") {
                const raw = command.boardObject;
                if (!raw || typeof raw.id !== "string" || draft.has(raw.id) ||
                    (command.beforeObjectId && !draft.has(command.beforeObjectId))) {
                    throw appError(AppErrorCode.INVALID_INPUT, { details: "AI create target changed" });
                }
                const object = validateObjectType(plainToInstance(BoardObjectDTO, raw));
                if (object.type === 'image') {
                    throw appError(AppErrorCode.INVALID_INPUT, { details: 'Images must be uploaded to the board' });
                }
                draft.create(object, command.beforeObjectId);
            } else if (command.type === "updateBoardObject") {
                const existing = draft.get(command.boardObjectId);
                const updates = command.updates;
                if (!existing || !sourceIds.has(command.boardObjectId) || !updates ||
                    typeof updates !== "object" || "id" in updates || "type" in updates) {
                    throw appError(AppErrorCode.INVALID_INPUT, { details: "AI update target changed" });
                }
                const fields = Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== undefined));
                validateObjectUpdate(existing, plainToInstance(BoardObjectDTO, fields));
                draft.update({ id: command.boardObjectId, ...fields });
            } else {
                throw appError(AppErrorCode.INVALID_INPUT, { details: "Unsupported AI command" });
            }
        }

        const snapshot = wireCopy(draft.getAll());
        // No live board or dirty change is touched until the whole batch passes.
        board.objects = draft;
        board.lastActivity = new Date();
        for (const [key, change] of this.dirtyObjects) {
            if (change.boardId === boardId) this.dirtyObjects.delete(key);
        }
        this.dirtyObjectSnapshots.set(boardId, snapshot);
        this.dirtyActivity.set(boardId, board.lastActivity);
    }

    async createBoardAndPersist(username: string): Promise<BoardManager> {

        const ownerId = randomUUID();

        if (this.creationLocks.has(ownerId)) {
            throw appError(AppErrorCode.INVALID_INPUT, {
                details: "A board is already being created for the same host",
                context: {
                    ownerId: ownerId
                }
            })
        }

        this.creationLocks.add(ownerId);

        try {
            const savedBoard = await this.boardRepository.create(randomUUID(), ownerId);
            const newBoard = new BoardManager(savedBoard.id, savedBoard.ownerId);
            newBoard.createdAt = savedBoard.createdAt;
            const newUser = new BoardUser(ownerId, username);

            this.boards.set(newBoard.id, newBoard);

            newBoard.addUser(newUser)

            const key = this.userChangeKey(newBoard.id, newUser.userId);

            this.dirtyUsers.set(key, {
                type: 'create',
                boardId: newBoard.id,
                user: newUser,
            });

            return newBoard;

        } finally {
            this.creationLocks.delete(ownerId);
        }
    }

    async upsertUserInBoard(boardId: string, username: string) : Promise<BoardUser>  {
        if (!username || !boardId) {
            throw appError(AppErrorCode.NO_DATA, {
                details: "No data provided for updating/inserting user",
                context: {
                    boardId: boardId,
                    username: username
                }
            })
        }

        const board = this.boards.get(boardId);
        if (board) this.ensureActive(board);
        if (!board) {
            throw appError(AppErrorCode.NOT_FOUND, {
                details: "Failed to retrieve board",
                context: {
                    boardId: boardId
                }
            })
        }

        const user = new BoardUser(
            randomUUID(),
            username,
        );

        board.upsertUser(user);

        const key = this.userChangeKey(board.id, user.userId);

        this.dirtyUsers.set(key, {
            type: 'create',
            boardId: board.id,
            user,
        });

        this.dirtyActivity.set(
            board.id,
            board.lastActivity,
        );

        return user;
    }

    async deleteUserFromBoard(boardId: string, userId: string) : Promise<boolean> {
        if (!boardId || !userId) {
            throw appError(AppErrorCode.NO_DATA, {
                details: "No data provided for removing user",
                context: {
                    boardId: boardId,
                    userId: userId
                }
            })
        }
        const board = this.boards.get(boardId);
        if (board) this.ensureActive(board);
        
        if (!board) {
            throw appError(AppErrorCode.NOT_FOUND, {
                details: "No board with id in server",
                context: {
                    boardId: boardId
                }
            })
        }

        board.deleteUser(userId);

        const key = this.userChangeKey(board.id, userId);

        this.dirtyUsers.set(key, {
            type: 'delete',
            boardId: board.id,
            userId,
        });

        this.dirtyActivity.set(
            board.id,
            board.lastActivity,
        );

        return true;
    }

    async createObjectInBoard(boardId: string, objectData: BoardObjectDTO, beforeObjectId?: string) {
        if (!boardId || !objectData) {
            throw appError(AppErrorCode.NO_DATA, {
                details: "No data provided for creating object",
                context: {
                    boardId: boardId,
                    objectDataType: objectData.type
                }
            })
        }

        const board = this.boards.get(boardId);
        if (board) this.ensureActive(board);
        
        if (!board) {
            throw appError(AppErrorCode.NOT_FOUND, {
                details: "No board with id in server",
                context: {
                    boardId: boardId
                }
            })
        }
        const existing = board.objects.get(objectData.id);

        if (existing) {
            throw appError(AppErrorCode.ALREADY_EXISTS, {
                details: "Object with id already exists",
                context: {
                    boardId: boardId,
                    objectId: objectData.id,
                    existingObjectType: existing.type,
                    newObjectType: objectData.type,
                }
            })
        }
        const verifiedObject = validateObjectType(objectData);
        if (verifiedObject.type === 'image' && !verifiedObject.publicId?.startsWith(`whiteboard/${boardId}/`)) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: 'Image belongs to another board' });
        }

        const position = beforeObjectId
            ? board.objects.getAll().findIndex(object => object.id === beforeObjectId)
            : undefined;
        board.addObject(verifiedObject, beforeObjectId);

        const key = this.objectChangeKey(board.id, objectData.id, 'create');

        this.dirtyObjects.set(key, {
            type: 'create',
            boardId: board.id,
            object: verifiedObject,
            ...(position !== undefined && { position }),
        });

        this.dirtyActivity.set(
            board.id,
            board.lastActivity,
        );

        return board;
    }

    async updateObjectInBoard(boardId: string, changes: Partial<BoardObjectDTO> & { id: string}) {

        if (!boardId || !changes) {
            throw appError(AppErrorCode.NO_DATA, {
                details: "No data provided for updating object",
                context: {
                    boardId: boardId,
                    objectId: changes.id
                }
            })
        }

        const board = this.boards.get(boardId);
        if (board) this.ensureActive(board);

        if (!board) {
            throw appError(AppErrorCode.NOT_FOUND, {
                details: "No board with id in server",
                context: {
                    boardId: boardId
                }
            })
        }

        const existing = board.objects.get(changes.id);

        if (!existing) {
            throw appError(AppErrorCode.NOT_FOUND, {
                details: "No object with id in server",
                context: {
                    objectId: changes.id
                }
            })
        }
        if (changes.type !== undefined && existing.type !== changes.type) {
            throw appError(AppErrorCode.INVALID_INPUT, {
                details: "Update contains invalid type for existing object",
                context: {
                    boardId: boardId,
                    objectId: changes.id,
                    existingType: existing.type,
                    newType: changes.type
                }
            })
        }
        //  delete id from the object
        const { id, ...fields } = changes;

        const update = Object.fromEntries(
            Object.entries(fields).filter(([, value]) => value !== undefined)
        );

        validateObjectUpdate(existing, update);

        board.applyObjectUpdate({id, ...update});
        // Get the now-updated object
        const object = board.objects.get(id)!;


        const key = this.objectChangeKey(board.id, object.id, 'update');

        this.dirtyObjects.set(key, {
            type: 'update',
            boardId: board.id,
            object,
        });

        this.dirtyActivity.set(
            board.id,
            board.lastActivity,
        );

        return board;
    }

    moveObjectToFront(boardId: string, objectId: string): boolean {
        if (!boardId || !objectId) {
            throw appError(AppErrorCode.NO_DATA, {
                details: "No data provided for moving object to front",
                context: {
                    boardId: boardId,
                    objectId: objectId
                }
            })
        }
        const board = this.boards.get(boardId);
        if (board) this.ensureActive(board);
        
        if (!board) {
            throw appError(AppErrorCode.NOT_FOUND, {
                details: "No board with id in server",
                context: {
                    boardId: boardId
                }
            })
        }

        // A collaborator may delete the object before a queued reorder arrives.
        if (!board.objects.has(objectId)) return false;

        board.moveObjectToFrontInObjects(objectId);

        const key = this.objectChangeKey(board.id, objectId, 'reorder');

        this.dirtyObjects.set(key, {
            type: 'reorder',
            boardId: board.id,
            objectId,
        });

        this.dirtyActivity.set(
            board.id,
            board.lastActivity,
        );

        return true;
    }

    async deleteObjectInBoard(boardId: string, objectId: string) : Promise<BoardManager> {
        if (!boardId || !objectId) {
            throw appError(AppErrorCode.NO_DATA, {
                details: "No data provided for deleting object",
                context: {
                    boardId: boardId,
                    objectId: objectId
                }
            })
        }
        const board = this.boards.get(boardId);
        if (board) this.ensureActive(board);
        
        if (!board) {
            throw appError(AppErrorCode.NOT_FOUND, {
                details: "No board with id in server",
                context: {
                    boardId: boardId
                }
            })
        }

        const existing = board.objects.get(objectId);

        if (!existing) {
            throw appError(AppErrorCode.NOT_FOUND, {
                details: "No object with id in board",
                context: {
                    boardId,
                    objectId,
                },
            });
        }

        board.deleteObject(objectId);

        const key = this.objectChangeKey(board.id, objectId, 'delete');

        this.dirtyObjects.set(key, {
            type: 'delete',
            boardId: board.id,
            objectId,
        });

        this.dirtyActivity.set(
            board.id,
            board.lastActivity,
        );

        return board;
    }

    getBoardFromServer(id: string): BoardManager {
        const board = this.boards.get(id);

        if (!board) {
            throw appError(AppErrorCode.NOT_FOUND, {
                details: "No board with id in server",
                context: {
                    boardId: id,
                },
            });
        }

        this.ensureActive(board);

        return board;
    }

    private ensureActive(board: BoardManager): void {
        if (Date.now() >= board.createdAt.getTime() + BoardService.BOARD_LIFETIME) {
            throw appError(AppErrorCode.NOT_FOUND, { details: 'Board expired' });
        }
    }

    addChatMessage(boardId: string, message: BoardChatMessage): void {
        const board = this.getBoardFromServer(boardId);
        board.addMessage(message);
        this.dirtyActivity.set(boardId, board.lastActivity);
    }

    hasBoardInServer(id: string) {
        const board = this.boards.get(id);
        return !!board && Date.now() < board.createdAt.getTime() + BoardService.BOARD_LIFETIME;
    }

    async getBoardFromDatabase(id: string): Promise<BoardManager> {
            const retrievedBoard = await this.boardRepository.findByCustomId(id);
            if(retrievedBoard !== null) {

                const manager = BoardManager.fromPersistence(retrievedBoard);
                this.ensureActive(manager);
                this.boards.set(manager.id, manager);

                return manager;
            } else {
                throw appError(AppErrorCode.NOT_FOUND, {
                    details: "No board with id in database",
                    context: {
                        boardId: id
                    }
                })
            }
    }

    async getBoardOrThrow(boardId: string): Promise<BoardManager> {

        if (!boardId) {
            throw appError(AppErrorCode.NO_DATA, {
                details: "No board id provided",
                context: {
                    boardId: boardId,
                }
            })
        }
        const board = this.boards.get(boardId);
        if (board) this.ensureActive(board);

        if (!board) {
            return this.getBoardFromDatabase(boardId);
        }
        this.ensureActive(board);
        return board;
    }

    async hasBoardInDatabase(id: string) {
        try {
            return await this.boardRepository.existsByCustomId(id);
        } catch {
            throw appError(AppErrorCode.NOT_FOUND, {
                details: "Failed to verify board existence in database, likely does not exist",
                context: {
                    boardId: id
                }
            })
        }
    }

    async deleteBoardFromServer(id: string) {
        const deleted = this.boards.delete(id);

        if (!deleted) {
            throw appError(AppErrorCode.NOT_FOUND, {
                details: "No board with id in server",
                context: {
                    boardId: id,
                },
            });
        }
    }

    getAllBoardsInServer() {

        return [...this.boards.values()];
    }

    private isFlushing = false;

    private async flushToDatabase() {
        if (this.isFlushing) {
            return;
        }

        this.isFlushing = true;

        try {
        const objectChanges = Array.from(this.dirtyObjects.entries());
        const objectSnapshots = Array.from(this.dirtyObjectSnapshots.entries());
        const userChanges = Array.from(this.dirtyUsers.entries());

        const activityUpdates = Array.from(this.dirtyActivity.entries()).map(([boardId, lastActivity]) => ({boardId,lastActivity,}));

        this.dirtyObjects.clear();
        this.dirtyObjectSnapshots.clear();
        this.dirtyUsers.clear();
        this.dirtyActivity.clear();


        const createdObjects = objectChanges
            .map(([, change]) => change)
            .filter((change) => change.type === 'create');

        const reorderedObjects = objectChanges
            .map(([, change]) => change)
            .filter((change) => change.type === 'reorder');

        const updatedObjects = objectChanges
            .map(([, change]) => change)
            .filter((change) => change.type === 'update');

        const deletedObjects = objectChanges
            .map(([, change]) => change)
            .filter((change) => change.type === 'delete');

        if (objectSnapshots.length > 0) {
            try {
                await this.boardRepository.saveManyObjectSnapshots(objectSnapshots.map(([boardId, objects]) => ({
                    boardId, objects,
                })));
            } catch (error) {
                for (const [boardId, objects] of objectSnapshots) {
                    if (!this.dirtyObjectSnapshots.has(boardId)) this.dirtyObjectSnapshots.set(boardId, objects);
                }
                for (const [key, change] of objectChanges) {
                    if (!this.dirtyObjects.has(key)) this.dirtyObjects.set(key, change);
                }
                throw appError(AppErrorCode.TRANSFORMATION_FAILED, {
                    details: `Failed to save AI board snapshots. Re-queueing... ${error}`,
                });
            }
        }

        if (createdObjects.length > 0) {
            try {
                await this.boardRepository.saveManyCreatedObjects(createdObjects);
            } catch (error) {

                this.requeueObjects(objectChanges, "create");

                throw appError(AppErrorCode.TRANSFORMATION_FAILED, {
                    details: `Failed to save created objects. Re-queueing...  ${error}`,
                })
            }
        }
        if (reorderedObjects.length > 0) {
            try {
                await this.boardRepository.saveManyReorderedObjects(reorderedObjects);
            } catch (error) {
                this.requeueObjects(objectChanges, "reorder");

                throw appError(AppErrorCode.TRANSFORMATION_FAILED, {
                    details: `Failed to save created objects. Re-queueing...  ${error}`,
                })
            }
        }

        if (updatedObjects.length > 0) {
            try {
                await this.boardRepository.saveManyUpdatedObjects(updatedObjects);
            } catch (error) {
                this.requeueObjects(objectChanges, "update");

                throw appError(AppErrorCode.TRANSFORMATION_FAILED, {
                    details: `Failed to save created objects. Re-queueing...  ${error}`,
                })
            }
        }

        

        if (deletedObjects.length > 0) {
            try {
                await this.boardRepository.saveManyDeletedObjects(deletedObjects);
            } catch (error) {
                this.requeueObjects(objectChanges, "delete");

                throw appError(AppErrorCode.TRANSFORMATION_FAILED, {
                    details: `Failed to save created objects. Re-queueing...  ${error}`,
                })
            }
        }
            
        const createdUsers = userChanges
            .map(([, change]) => change)
            .filter((change) => change.type === "create");

        const updatedUsers = userChanges
            .map(([, change]) => change)
            .filter((change) => change.type === "update");

        const deletedUsers = userChanges
            .map(([, change]) => change)
            .filter((change) => change.type === "delete");

        if (createdUsers.length > 0) {
            try {
                await this.boardRepository.saveManyCreatedUsers(createdUsers);
            } catch (error) {
                this.requeueUsers(userChanges, "create");

                throw appError(AppErrorCode.TRANSFORMATION_FAILED, {
                    details: `Failed to save created users. Re-queueing...  ${error}`,
                })
            }
        }

        if (updatedUsers.length > 0) {
            try {
                await this.boardRepository.saveManyUpdatedUsers(updatedUsers);
            } catch (error) {
                this.requeueUsers(userChanges, "update");

                throw appError(AppErrorCode.TRANSFORMATION_FAILED, {
                    details: `Failed to save updated users. Re-queueing...  ${error}`,
                })
            }
        }

        if (deletedUsers.length > 0) {
            try {
                await this.boardRepository.saveManyDeletedUsers(deletedUsers);
            } catch (error) {
                this.requeueUsers(userChanges, "delete");

                throw appError(AppErrorCode.TRANSFORMATION_FAILED, {
                    details: `Failed to save deleted users. Re-queueing...  ${error}`,
                })
            }
        }

        if (activityUpdates.length > 0) {
            try {
                await this.boardRepository.saveManyActivityUpdates(activityUpdates);

            } catch (error) {
                this.requeueActivities(activityUpdates);

                throw appError(AppErrorCode.TRANSFORMATION_FAILED, {
                    details: `Failed to save activity updates. Re-queueing...  ${error}`,
                })
            }
        }
        } finally {
            this.isFlushing = false;
        }
    }

    async onApplicationShutdown() {
        this.logger.log('Server shutting down...');

        clearInterval(this.flushInterval);
        clearInterval(this.cleanupInterval);
        clearInterval(this.cleanupDatabaseInterval);

        await this.flushToDatabase();
    }

    private async cleanupIdleBoards() {
        const now = Date.now();
        
        for (const board of this.boards.values()) {
            if (
                board.users.getAll().length === 0 &&
                now - board.lastActivity.getTime() > IDLE_TIMEOUT
            ) {
                await this.deleteBoardFromServer(board.id);
            }
        }
    }

    private async deleteExpiredBoards() {
        const cutoff = new Date(Date.now() - BoardService.BOARD_LIFETIME);
        const expired = await this.boardRepository.findExpiredBoards(cutoff);
        for (const board of expired) {
            try {
                if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY &&
                    process.env.CLOUDINARY_API_SECRET) await this.boardImages.deleteBoardImages(board.id);
                else if (board.objects.some(object => object.type === 'image')) {
                    throw new Error('Cloudinary credentials are needed to remove board images');
                }
                await this.boardRepository.deleteExpiredBoard(board.id, cutoff);
                this.boards.delete(board.id);
            } catch (error) {
                this.logger.error(`Could not clean up expired board ${board.id}: ${error}`);
            }
        }
    }

    private requeueObjects(changes: [string, ObjectChange][], type: string) {
        for (const [key, change] of changes) {
            if ( change.type === type && !this.dirtyObjects.has(key)) {
                this.dirtyObjects.set(key, change);
            }
        }
    }

    private requeueUsers(changes: [string, UserChange][], type: string) {
        for (const [key, change] of changes) {
            if ( change.type === type && !this.dirtyUsers.has(key)) {
                this.dirtyUsers.set(key, change);
            }
        }
    }
    
    private requeueActivities(changes: {boardId: string, lastActivity: Date}[]) {
        for (const { boardId, lastActivity } of changes) {
                if (!this.dirtyActivity.has(boardId)) {
                    this.dirtyActivity.set(boardId, lastActivity);
                }
            }
    }
}
