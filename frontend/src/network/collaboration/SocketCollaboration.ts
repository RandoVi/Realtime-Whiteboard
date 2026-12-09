import type { Collaboration } from "./Collaboration";
import type { EditorCommand } from "@common/commands";
import { SOCKET_EVENTS } from "../events";
import type { NetworkCommand } from "../NetworkCommand";
import { getBoardId } from "../board";
import type { BoardStateDTO } from "./BoardStateDTO";
import { socket } from "../SocketClient";
import { getCurrentUser } from "../currentUser";
import type { BoardUser } from "../../types/BoardUser";


// Implements the Collaboration interface using WebSocket for real-time collaboration
// when creating and joining boards, as well as sending and receiving editor commands.
// This excludes preview functionality, which is handled separately in the SocketPresence class.
export class SocketCollaboration implements Collaboration {

    private commandHandler?:
        (command: EditorCommand) => void;

    private batchHandler?: (batchId: string, commands: EditorCommand[]) => void;

    private userJoinedHandler?: (user: BoardUser) => void;

    constructor() {


        socket.on(
            SOCKET_EVENTS.COMMAND,
            (message: NetworkCommand) => {
                // console.log("SOCKET COMMAND RECEIVED:", message);
                this.commandHandler?.(
                    message.command
                );
            }
        );

        socket.on("board-ai-applied", (message: { batchId: string; commands: EditorCommand[] }) => {
            this.batchHandler?.(message.batchId, message.commands);
        });

        socket.on(
            "user-joined-board",
            (user: BoardUser) => {
                this.userJoinedHandler?.(user);
            }
        );
    }
    //Board General Commands
    createBoard(
        username: string,
        callback: (boardState: BoardStateDTO) => void
    ): void {
        socket.emit(
            SOCKET_EVENTS.BOARD_COMMAND,
            {
                type: "CREATE",
                user: {
                    username,
                }
            }
        );

        socket.once(
            "board-state",
            (boardState: BoardStateDTO) => {
                callback(boardState);
            }
        );
    }

    joinBoard(
        boardId: string,
        username: string,
        callback: (boardState: BoardStateDTO) => void
    ): void {
        socket.emit(
            SOCKET_EVENTS.BOARD_COMMAND,
            {
                type: "JOIN",
                id: boardId,
                user: {
                    username,
                }
            }
        );

        socket.once(
            "board-state",
            (boardState: BoardStateDTO) => {
                callback(boardState);
            }
        );
    }


    //Board Specific Commands
    send(command: EditorCommand): void {
        const currentUser = getCurrentUser();

        if (!currentUser) {
            return;
        }

        const message: NetworkCommand = {
            id: crypto.randomUUID(),
            userId: currentUser.userId,
            boardId: getBoardId(),
            command,
        };

        // console.log("SOCKET COMMAND SENT:", message);

        socket.emit(
            SOCKET_EVENTS.COMMAND,
            message
        );
    }

    onUserJoined(
        handler: (user: BoardUser) => void
    ) {
        this.userJoinedHandler = handler;
    }

    onCommand(
        handler: (command: EditorCommand) => void
    ): void {
        this.commandHandler = handler;
    }

    onBatch(handler: (batchId: string, commands: EditorCommand[]) => void): void {
        this.batchHandler = handler;
    }
}
