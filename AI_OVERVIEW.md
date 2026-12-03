# How AI works in the whiteboard

This document describes the current AI Build feature. AI Build turns a text instruction into a **preview of board changes**. The user must accept that preview before the changes become part of the shared board. The AI Ask tab is currently a placeholder.

## Request and preview flow

1. The user enters an instruction in **Chat → AI Chat → Build**. [ChatPanel.tsx](./frontend/src/ui/chat/ChatPanel.tsx) keeps the AI conversation in browser state and calls the board's AI prompt handler.
2. [Whiteboard.tsx](./frontend/src/whiteboard/Whiteboard.tsx) calculates the visible viewport in board coordinates and collects the selected object IDs. It sends `board-ai-propose` with the board ID, instruction, selection and viewport over Socket.IO. The request times out after 60 seconds on the client.
3. [board.gateway.ts](./backend/src/modules/board/board.gateway.ts) checks board membership and request limits, resolves the selected IDs to current board objects, and calls [AiBoardService.ts](./backend/src/modules/board/service/AiBoardService.ts). This step does **not** change the board.
4. The service normally asks Gemini for a JSON proposal, validates it, lays out the objects, and returns a short summary plus board editor commands. One specific request, adding circles behind selected text, is handled directly from the selected text geometry without a Gemini call.
5. [proposal.ts](./frontend/src/ai/proposal.ts) applies the commands to a copy of the current object list for rendering. The real board document is unchanged. The chat shows **Accept** and **Reject** while a preview is pending.
6. **Accept** rechecks the proposal, then calls `editor.executeBatch(commands)`. This applies and broadcasts the commands and records them as one local undo step. **Reject** discards the preview. Accepted objects use the board's normal persistence path; the AI chat messages and rejected previews are not saved to MongoDB.

## What Gemini receives

The backend sends Gemini the instruction, visible viewport, and JSON for **selected objects only**. Existing objects that are not selected are considered locally as occupied space when laying out a proposal, but their contents are not included in the Gemini prompt. With no selection, the intended behavior is creation from scratch. Requests that clearly refer to existing objects, such as placing something behind them, ask the user to select those objects first.

The backend calls Gemini's `generateContent` REST endpoint with `responseMimeType: application/json`. It reads `GEMINI_API_KEY` from the backend environment and uses `GEMINI_MODEL`, defaulting to `gemini-3.1-flash-lite`. The API key is never sent to the browser. The provider request has a 45-second timeout. See [docker-compose.yml](./docker-compose.yml) for the Docker environment settings.

The prompt asks for a JSON object with a `summary`, `operations`, and a `layoutMode` of `diagram` or `illustration`. A simplified proposal looks like this:

```json
{
  "summary": "Two connected ideas",
  "layoutMode": "diagram",
  "operations": [
    { "action": "create", "objectType": "card", "ref": "first", "text": "Idea A" },
    { "action": "create", "objectType": "card", "ref": "second", "text": "Idea B" },
    { "action": "connect", "objectType": "connector", "fromRef": "first", "toRef": "second" }
  ]
}
```

The model's coordinates are suggestions. It does not get to write directly to the board or database.

## Operations and layout

The service accepts `create`, `update` and `connect` operations. Creates can produce text, textboxes, rectangles, circles, triangles and arrows. A `card` is a convenience operation that expands into a rectangle with a separate text object on top. Text on a rectangle, circle or triangle is also expanded into a separate label. A `connector` names two references; the server calculates its position and direction from the final objects. Updates can affect selected objects only. A connection can use selected objects or objects created in the same proposal. The service rejects unknown references and unsupported actions or fields.

[AiLayout.ts](./backend/src/modules/board/service/AiLayout.ts) handles placement:

- **Diagrams and plans:** It fits proposed shapes into aligned slots in the visible viewport, allowing space for existing objects, headings and connectors. It derives connector arrows from the placed endpoints rather than trusting raw arrow coordinates from Gemini.
- **Travel plans:** Connectors become short pencil-style stroke arrows, capped at 105 board units. Travel-time labels are placed near the connector. Other diagrams retain the filled arrow shape.
- **Illustrations:** It fits all new parts as one group, preserving their relative positions and overlap. It tests whole-group positions against occupied board objects. If the drawing cannot fit, it asks the user to zoom out.
- **Shapes behind selected content:** A created shape can use `anchorId` and `placement: "behind"`. The service centers and sizes it from the selected target, and the `beforeObjectId` command field inserts it below that target in drawing order. The same order is used by preview, accepted edits, peers and persistence.

Geometry and colors are checked before a proposal is returned. The server caps or normalizes some sizes and rotations, and rejects invalid values or operations that cannot be represented safely. A proposal can contain at most 40 model operations and 80 resulting board commands.

## Limits and failure handling

The gateway accepts instructions of 1–2,000 characters, up to 20 selected IDs, and a finite positive viewport no larger than 100,000 units per side. It allows five AI proposals per socket per minute. Selected object JSON is capped at 40,000 characters; placement considers at most 200 objects in view.

If Gemini, validation or layout fails, [describeAiFailure.ts](./backend/src/modules/board/service/describeAiFailure.ts) turns the error into a user-facing message and a short request reference. The gateway logs that reference, a category, likely explanation, model and safe diagnostics in backend logs. It does not log the API key, prompt or generated content. In Docker, inspect these entries with `docker compose logs backend`.

The browser checks that selected source objects have not changed and that created IDs are unused before showing or accepting a proposal. It also clears a pending preview if those checks fail after a board update. The check is based on selected objects; unrelated board changes can still affect available space while a preview is open.

## Current gaps

- AI Ask does not yet answer conversational questions.
- There is no native table object or table-specific layout. A request for a table is still expressed through the available text and shape objects, so exact columns and alignment are not guaranteed.
- The system validates board operations and geometry, but it does not fact-check travel times, attractions, prices, arithmetic or other content returned by Gemini.
- Generated connectors are board objects, not live constraints. Moving a city or card later does not automatically reroute its arrow.
- AI conversation history exists only in the current browser session. Accepted board edits persist through the normal board storage flow.

## Relevant code and checks

| Area | Source |
| --- | --- |
| AI chat controls | [ChatPanel.tsx](./frontend/src/ui/chat/ChatPanel.tsx) |
| Request, preview and acceptance | [Whiteboard.tsx](./frontend/src/whiteboard/Whiteboard.tsx), [proposal.ts](./frontend/src/ai/proposal.ts) |
| Socket validation and error logs | [board.gateway.ts](./backend/src/modules/board/board.gateway.ts), [describeAiFailure.ts](./backend/src/modules/board/service/describeAiFailure.ts) |
| Gemini prompt, operation validation and conversion | [AiBoardService.ts](./backend/src/modules/board/service/AiBoardService.ts) |
| Placement and connector geometry | [AiLayout.ts](./backend/src/modules/board/service/AiLayout.ts) |
| Shared edit commands | [EditorCommand.ts](./common/src/commands/EditorCommand.ts) |

Backend AI tests are in [AiBoardService.spec.ts](./backend/src/modules/board/service/AiBoardService.spec.ts). From `backend/`, run `node -r reflect-metadata -r ts-node/register src/modules/board/service/AiBoardService.spec.ts`. The frontend preview tests are in [proposal.test.ts](./frontend/src/ai/proposal.test.ts); run `npm test` from `frontend/`.
