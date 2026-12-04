# Project overview

This is a collaborative canvas whiteboard. Users create or join a board by ID, draw and manipulate objects, chat, and see other users' edits and temporary activity in real time. This document describes the current source tree (December 2026); start with the linked entry points when changing a feature. Generated `node_modules` and build output are excluded.

## At a glance

| Area | Purpose | Start here |
| --- | --- | --- |
| [frontend/](./frontend/) | React UI, canvas rendering, input handling, local document, undo/redo, Socket.IO client | [Whiteboard.tsx](./frontend/src/whiteboard/Whiteboard.tsx) |
| [backend/](./backend/) | NestJS Socket.IO gateway, board state, validation, MongoDB persistence | [board.gateway.ts](./backend/src/modules/board/board.gateway.ts), [BoardService.ts](./backend/src/modules/board/service/BoardService.ts) |
| [common/](./common/) | Shared TypeScript board-object shapes and editor/presence command types | [index.ts](./common/src/index.ts) |
| [docker-compose.yml](./docker-compose.yml) | Development frontend, backend and MongoDB containers | [README.MD](./README.MD) |

The root [package.json](./package.json) defines npm workspaces for **backend and common only**. The frontend has its own [package.json](./frontend/package.json) and lockfile. The frontend uses a TypeScript path alias to import directly from `common/src` ([tsconfig.app.json](./frontend/tsconfig.app.json)); the backend depends on the built `@whiteboard/common` package ([common/package.json](./common/package.json)).

**Stack:** TypeScript; React 19 and Vite 8 in the browser; NestJS 11, Socket.IO 4, Mongoose 9 and MongoDB on the server. The canvas uses the browser's 2D Canvas API. There is no client-side routing in the current app; [main.tsx](./frontend/src/main.tsx) mounts one whiteboard page.

## Main data flow

```mermaid
flowchart LR
    Input[Mouse / keyboard] --> Interaction[Interaction handlers]
    Interaction --> Editor[Editor commands]
    Editor --> Document[Local document]
    Editor --> Socket[Socket.IO]
    Socket --> Gateway[BoardGateway]
    Gateway --> Service[BoardService + in-memory BoardManager]
    Service --> Repository[BoardRepository]
    Repository --> Mongo[(MongoDB boards)]
    Gateway --> Peers[Other clients]
    Peers --> Document
    Interaction --> Presence[Ephemeral presence]
    Presence --> Socket
    Chat[Board chat] --> Socket
    Gateway --> ChatPeers[Room chat subscribers]
    AI[AI Build] --> Socket
    Gateway --> Gemini[Gemini API]
    Gemini --> Preview[Local board preview]
    Preview --> Editor
```

1. [BoardLobbyModal.tsx](./frontend/src/ui/lobby/BoardLobbyModal.tsx) collects a username and optionally a board ID. [SocketCollaboration.ts](./frontend/src/network/collaboration/SocketCollaboration.ts) sends `CREATE` or `JOIN`. The gateway returns `board-state` with objects, users and in-memory chat history; [initializeBoard.ts](./frontend/src/whiteboard/initializeBoard.ts) loads objects/users, records the current user and clears local history. [Whiteboard.tsx](./frontend/src/whiteboard/Whiteboard.tsx) loads the chat messages separately.
2. [useWhiteboardInput.ts](./frontend/src/whiteboard/hooks/useWhiteboardInput.ts) connects pointer, wheel and keyboard events to [interaction/](./frontend/src/interaction/) handlers. The interaction state distinguishes drawing, moving, resizing, rotation, panning and selection. The [camera/](./frontend/src/camera/) converts screen and world coordinates.
3. Permanent edits go through [createEditor.ts](./frontend/src/editor/createEditor.ts): apply an `EditorCommand` to [createDocument.ts](./frontend/src/document/createDocument.ts), record an inverse for local undo/redo where supported, request a render, then send the command. Incoming peer commands use the same editor with broadcasting and history recording disabled. Undo/redo tracks per-object versions to avoid undoing a change after a peer modifies that object. Reorder commands currently have no inverse.
4. [board.gateway.ts](./backend/src/modules/board/board.gateway.ts) handles the socket event, calls [BoardService.ts](./backend/src/modules/board/service/BoardService.ts), and broadcasts the command to the board room excluding its sender. The service validates object creation/updates, mutates an in-memory [BoardManager.ts](./backend/src/managers/BoardManager.ts), and queues dirty changes. [BoardRepository.ts](./backend/src/modules/board/repository/BoardRepository.ts) periodically bulk-writes them to MongoDB.
5. Temporary cursor, selection, drag/create preview and laser activity goes through [SocketPresence.ts](./frontend/src/network/presence/SocketPresence.ts) and `boardPresenceCommand`. The gateway relays it to peers without persisting it. [Whiteboard.tsx](./frontend/src/whiteboard/Whiteboard.tsx) keeps remote presence separately from the board document and renders it as an overlay.
6. [ChatPanel.tsx](./frontend/src/ui/chat/ChatPanel.tsx) sends board messages through the same socket. The gateway validates the board room, sender and text, stores up to 100 messages on the live board, broadcasts them to the room including the sender, and acknowledges the send. Messages are not stored in MongoDB. The gateway also broadcasts `board-members` snapshots on create, join, leave and disconnect; the chat heading popup shows who is online or offline.
7. AI Build sends an instruction, a planning region and selected object IDs through `board-ai-propose`. The client gives each request at least 2,000 × 1,200 board units around the view or selection, then frames the proposal in the preview camera. [AiBoardService.ts](./backend/src/modules/board/service/AiBoardService.ts) sends only those selected objects to Gemini, validates the returned operations and restricts updates and connectors to the selection or newly created objects. With no selection, it creates from scratch; requests referring to existing content ask for a selection. Requests for circles behind selected travel-time text use the selected labels' geometry directly. [AiLayout.ts](./backend/src/modules/board/service/AiLayout.ts) expands labeled cards into a rectangle with text on top, can label circles and triangles, plans aligned slots within the planning region around existing objects, reserves room for headings and connectors, and computes arrows from final endpoints. Travel plans use a short pencil-style route connector preset built from one stroke object; other diagrams retain the filled arrow. It fits an illustration's parts as one group, testing whole-group placements against the actual occupied rectangles so their relative positions and overlap survive viewport fitting. Unselected objects are used locally as layout obstacles; their content is not sent to Gemini. If the region is too crowded, the user is asked to pan to a clearer area. [proposal.ts](./frontend/src/ai/proposal.ts) renders the proposal locally without editing the document. Accept applies its commands through one editor history entry; Reject discards the preview and restores the previous camera position. AI instructions and responses are held only in the current client session.

## Frontend map

| Directory | Responsibility |
| --- | --- |
| [whiteboard/](./frontend/src/whiteboard/) | Composes the page, lobby, tools, editor, collaboration, chat and presence; schedules canvas redraws with `requestAnimationFrame`. |
| [document/](./frontend/src/document/) | Mutable refs for the local objects and board users; loads the initial snapshot. |
| [editor/](./frontend/src/editor/) | Applies permanent object commands, selected-object actions and local history. |
| [ai/](./frontend/src/ai/) | Checks proposal freshness and creates the temporary AI preview scene. |
| [interaction/](./frontend/src/interaction/) | Tool state machine and mouse/keyboard operations, including drawing, panning, selection, moving, resizing, rotating and text editing. |
| [objects/](./frontend/src/objects/) | Per-shape creation, geometry, hit tests, rendering, preview and property helpers. [objectHandlers.ts](./frontend/src/objects/registry/objectHandlers.ts) registers handlers by object type; [createObject.ts](./frontend/src/objects/createObject.ts) uses that same registry to create drawable objects. |
| [rendering/](./frontend/src/rendering/) | Background/grid, objects, selection, remote cursors and laser cleanup. |
| [network/](./frontend/src/network/) | One Socket.IO connection, board/current-user state, durable object collaboration, ephemeral presence and live chat events. |
| [ui/](./frontend/src/ui/) | Lobby, toolbar, shape/drawing menus, object inspector, settings, remote cursors and [ChatPanel.tsx](./frontend/src/ui/chat/ChatPanel.tsx). |

The available tools are pan, select, rectangle, circle, triangle, arrow, stroke, laser, textbox and text ([Tool.ts](./frontend/src/types/Tool.ts)). [Whiteboard.tsx](./frontend/src/whiteboard/Whiteboard.tsx) selects the rendering pipeline and keeps the canvas camera, local selection, remote presence and animation state. Shape-specific behavior belongs in the corresponding folder under [objects/](./frontend/src/objects/), with the registry connecting it to generic interaction code.

The chat panel is compact when closed, showing only the latest board or AI message. Board Chat supports live messaging. AI Chat replies describe the proposed board content with its actual created text and object details. AI Build prefers labeled rectangles and endpoint based connectors, can also create other supported shapes, and can edit selected objects; AI Ask is a placeholder. Sticky notes and text objects can have an optional border with editable color and width under Appearance in the object inspector. The logo used in the lobby and chat is [logo.svg](./frontend/public/logo.svg); the browser tab uses [favicon-circle.svg](./frontend/public/favicon-circle.svg). Shared navy and orange UI colors are defined in [index.css](./frontend/src/index.css).

## Server map and storage

[main.ts](./backend/src/main.ts) starts Nest on port **3000**, enables CORS for `http://localhost:5173`, and installs a global validation pipe. [app.module.ts](./backend/src/app.module.ts) loads configuration and connects Mongoose using `DATABASE_URL`; it imports [board.module.ts](./backend/src/modules/board/board.module.ts). That module wires the gateway, service, repository, board schema and websocket rate/connection limit services.

The gateway is the active external API, including board chat in [board.gateway.ts](./backend/src/modules/board/board.gateway.ts). [BoardController.ts](./backend/src/modules/board/controller/BoardController.ts) contains commented code; there is no active board HTTP controller. [chat.module.ts](./backend/src/modules/chat/chat.module.ts) is empty and is not imported by the app module; [chat.gateway.ts](./backend/src/modules/chat/chat.gateway.ts) is therefore outside the active board flow.

AI Build uses [AiBoardService.ts](./backend/src/modules/board/service/AiBoardService.ts) on the server. [AiModelProvider.ts](./backend/src/modules/board/service/AiModelProvider.ts) tries enabled Gemini Flash models in order, then optional Grok when every Gemini attempt fails or is disabled. `AI_ENABLED_MODELS` and `AI_DISABLED_MODELS` control the list; `GEMINI_MODEL` can take first priority, and Grok requires `XAI_API_KEY`. API keys never go to the browser. The gateway limits AI proposals to five per socket per minute, and the service caps selected context at 100,000 JSON characters and model proposals at 40 operations. Gemini or Grok can supply structured content for table, timeline, route, ASCII tree, visual hierarchy, graph and mind map presets. [AiPresets.ts](./backend/src/modules/board/service/AiPresets.ts) and [AiStructuredPresets.ts](./backend/src/modules/board/service/AiStructuredPresets.ts) validate and expand them into editable board objects within the 300-command proposal limit. Explicit binary number tree prompts with an inclusive range are expanded directly by the server, ensuring every split and leaf appears. An ASCII tree becomes one left-aligned monospace text object; visual hierarchies and graphs use positioned nodes and connectors. Mind map nodes size to their labels, branches space around the center according to their topic groups, and each color-coded branch uses one stroke object for its curved connections. Large diagram requests reserve more planning space independent of zoom. The floating text editor changes bold, italic, underline, color, font and size for a selected range or the whole text object when no range is selected. The inspector shows object properties and a read-only text preview. Longer routes can use connector text for travel times without separate model operations.

Tables, timelines and routes support up to 30 entries. Routes use compact alternating rows for longer trips, and trip prompts with a requested day count are checked for missing entries. ASCII trees support nine levels and 200 nodes; mind maps support twenty branches with twelve topics each. The planning region grows for longer day-by-day plans so larger presets do not depend on the current zoom.

Family tree requests use a structured preset with generation rows, partner links, and shared branches to children. The generic three-generation prompt creates a connected example directly on the server. Extensive fictional requests generate a 56-person, five-generation tree directly from [AiExtendedFamilyExample.ts](./backend/src/modules/board/service/AiExtendedFamilyExample.ts); a request for one child per couple and a named founding person generates a full-name-only lineage for the requested generation count. Other detailed requests use model-supplied people with birth/death years, unions, and biological, adopted, or step parent-child links. [AiExtendedFamilyPreset.ts](./backend/src/modules/board/service/AiExtendedFamilyPreset.ts) checks chronology, references, generation order, and connectivity, then lays out editable person nodes and distinct relationship lines. It repairs incidental union-date errors and infers death years for founders older than 115 years. Separate parent-child groups use different horizontal lanes when their ranges overlap, and crossing lines have small gaps so unrelated families do not appear joined. Large family requests use a 12,000 × 6,000 planning region.

AI failures pass through [describeAiFailure.ts](./backend/src/modules/board/service/describeAiFailure.ts). The gateway logs a structured entry with a request reference, category, likely explanation, model and safe diagnostics; chat shows the same reference. Backend stdout is available through `docker compose logs backend` or the local backend terminal. Prompts, API keys and generated content are excluded from these entries.

[BoardService.ts](./backend/src/modules/board/service/BoardService.ts) owns a map of live boards. Each [BoardManager.ts](./backend/src/managers/BoardManager.ts) contains an ordered object map, a user map, up to 100 chat messages and `lastActivity`. [ObjectManager.ts](./backend/src/managers/ObjectManager.ts) preserves object stacking order through map insertion order; moving an object to the front deletes and reinserts it. Create commands can name `beforeObjectId` to insert a background shape before its target in the client, server and persisted object array. [UserManager.ts](./backend/src/managers/UserManager.ts) assigns users colors from [ColorManager.ts](./backend/src/managers/ColorManager.ts), starting with the logo's navy and orange. On loading an older board, it reassigns legacy named colors to available palette colors.

MongoDB stores one [BoardSchema.ts](./backend/src/modules/board/schemas/BoardSchema.ts) document per board: custom `id`, `ownerId`, embedded `objects` and `users`, `version`, and `lastActivity`. Chat messages stay only in the live board's memory and disappear when that board is unloaded or the server restarts; sending chat still updates the board's persisted `lastActivity`. The service first reads a board from memory, then falls back to MongoDB. It flushes dirty object/user/activity changes every 15 seconds and on application shutdown, removes idle empty boards from memory, and deletes expired boards from MongoDB based on `lastActivity`. [shapeValidators.ts](./backend/src/lib/util/shapeValidators.ts) dispatches creation and update validation to the individual validators in [validators/](./backend/src/lib/util/validators/). Laser is excluded from persistent validation because it travels as presence. The [BoardObjectSchema.ts](./backend/src/modules/board/schemas/BoardObjectSchema.ts) lists supported object fields, while the board schema stores objects as mixed embedded values.

## Socket contract

| Client event | Server action | Response/relay |
| --- | --- | --- |
| `boardCommand` | `CREATE`, `JOIN`, `LEAVE`, `GET`, `DELETE` board operations | `board-state` snapshot for create/join includes in-memory messages; `user-joined-board`, `user-left-board`, `get-board-response` where applicable |
| `boardObjectCommand` | Create, update, delete or bring object(s) to front | Same event broadcast to other sockets in board room after server processing |
| `boardPresenceCommand` | Relay a temporary command to board peers | Same event broadcast to other sockets in board room; no database write |
| `board-chat-send` | Validate room membership and a nonempty message of at most 1,000 characters; append it to in-memory board history | `board-chat-message` to every socket in the room, including sender, plus `{ ok: true }` acknowledgment |
| `board-ai-propose` | Validate room membership, instruction, viewport and up to 20 selected IDs; ask Gemini for a bounded set of create/update/connector operations | Acknowledgment with summary, commands and source objects, or an error; no board mutation until the client accepts |

The server also emits `board-members` with the board ID and each member's name, color and online status after create/join/leave/disconnect. The online set comes from sockets currently in the board room. Disconnected users remain in the board user list and appear offline.

See [BoardCommandDTO.ts](./backend/src/modules/board/dto/BoardCommandDTO.ts), [EditorCommand.ts](./common/src/commands/EditorCommand.ts), [PresenceCommand.ts](./common/src/commands/PresenceCommand.ts) and [BoardStateDTO.ts](./frontend/src/network/collaboration/BoardStateDTO.ts) for payload shapes. The shared [BoardObject](./common/src/types/Object.ts) union covers rectangle, circle, triangle, arrow, stroke, laser, textbox and canvas text. [GlobalWsSocketExceptionFilter.ts](./backend/src/lib/errors/GlobalWsSocketExceptionFilter.ts) formats application websocket errors.

## Development and checks

The [README.MD](./README.MD) has step-by-step local and Docker instructions. In short, local development uses a MongoDB server on port 27017, the root npm workspaces for backend/common, and a separate frontend npm install. Override `DATABASE_URL` with a localhost MongoDB URL when running the backend directly: the checked-in [backend/.env](./backend/.env) uses the Docker hostname `mongo`. The Compose stack starts all three services and sets `DATABASE_URL` to `mongodb://mongo:27017/realtime-whiteboard` in [docker-compose.yml](./docker-compose.yml). The client connects to `http://localhost:3000` ([SocketClient.ts](./frontend/src/network/SocketClient.ts)); the frontend serves port 5173. The client URL and server CORS origin are currently hard-coded to localhost.

Build and lint commands are listed in the README. In Docker, the backend command builds `common` once and watches it alongside Nest, so shared command type changes reach the running backend. There is no configured root test script. The frontend has a Vitest suite (`npm test` from `frontend/`); [AiBoardService.spec.ts](./backend/src/modules/board/service/AiBoardService.spec.ts) can run with `node -r reflect-metadata -r ts-node/register src/modules/board/service/AiBoardService.spec.ts` from `backend/`.

## Useful starting points for changes

- **Add a persistent shape:** define and export its type in [common/src/shapes/](./common/src/shapes/) and add it to [BoardObject](./common/src/types/Object.ts). Implement its frontend handler in [objects/](./frontend/src/objects/) and register it in [objectHandlers.ts](./frontend/src/objects/registry/objectHandlers.ts). Add a tool and menu entry if users should create it. Add create/update validators in [validators/](./backend/src/lib/util/validators/) and register both in [shapeValidators.ts](./backend/src/lib/util/shapeValidators.ts); update [BoardObjectDTO.ts](./backend/src/modules/board/dto/BoardObjectDTO.ts) if the shape introduces new fields.
- **Change an existing shape:** edit only the layers the change affects. A drawing change may stay in its frontend renderer. A data-field change also requires the shared type and server DTO/validators, and may need a decision about existing persisted boards.
- **Change an edit command:** start with [EditorCommand.ts](./common/src/commands/EditorCommand.ts), [createEditor.ts](./frontend/src/editor/createEditor.ts), and [board.gateway.ts](./backend/src/modules/board/board.gateway.ts); review persistence in [BoardService.ts](./backend/src/modules/board/service/BoardService.ts) and [BoardRepository.ts](./backend/src/modules/board/repository/BoardRepository.ts).
- **Change transient collaboration:** start with [PresenceCommand.ts](./common/src/commands/PresenceCommand.ts), [SocketPresence.ts](./frontend/src/network/presence/SocketPresence.ts), [Whiteboard.tsx](./frontend/src/whiteboard/Whiteboard.tsx) and the gateway.
- **Change board chat or member status:** start with [ChatPanel.tsx](./frontend/src/ui/chat/ChatPanel.tsx), [Whiteboard.tsx](./frontend/src/whiteboard/Whiteboard.tsx), [board.gateway.ts](./backend/src/modules/board/board.gateway.ts) and [BoardManager.ts](./backend/src/managers/BoardManager.ts). Chat history currently has no database schema or repository path.
- **Change AI Build:** start with [AiBoardService.ts](./backend/src/modules/board/service/AiBoardService.ts), the `board-ai-propose` handler in [board.gateway.ts](./backend/src/modules/board/board.gateway.ts), [proposal.ts](./frontend/src/ai/proposal.ts), and [Whiteboard.tsx](./frontend/src/whiteboard/Whiteboard.tsx). Update the editor batch history if proposal commands or undo behavior change.
- **Change input or canvas behavior:** start with [useWhiteboardInput.ts](./frontend/src/whiteboard/hooks/useWhiteboardInput.ts), [interaction/](./frontend/src/interaction/), [camera/](./frontend/src/camera/) and [rendering/](./frontend/src/rendering/).

The root [README.MD](./README.MD) provides setup steps and a brief product summary. The older [frontend/project-architecture.md](./frontend/project-architecture.md) contains paths that no longer match the current frontend tree; use this overview and the linked source for current navigation.
