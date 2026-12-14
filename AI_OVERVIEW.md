# How AI works in the whiteboard

This document describes the current AI Build feature. AI Build turns a text instruction into a **preview of board changes**. The user must accept that preview before the changes become part of the shared board. The AI Ask tab is currently a placeholder.

## Request and preview flow

1. The user enters an instruction in **Chat → AI Chat → Build**. [ChatPanel.tsx](./frontend/src/ui/chat/ChatPanel.tsx) keeps the AI conversation in browser state and calls the board's AI prompt handler.
2. [Whiteboard.tsx](./frontend/src/whiteboard/Whiteboard.tsx) calculates a planning region around the visible center or selected objects and collects the selected object IDs. The region is at least 2,000 × 1,200 board units even when zoomed in; a very zoomed-out view is capped at 3,200 × 1,800 units unless the selection needs more room. It sends `board-ai-propose` with the board ID, instruction, selection and planning region over Socket.IO. The request times out after 60 seconds on the client.
3. [board.gateway.ts](./backend/src/modules/board/board.gateway.ts) checks board membership and request limits, resolves the selected IDs to current board objects, and calls [AiBoardService.ts](./backend/src/modules/board/service/AiBoardService.ts). This step does **not** change the board.
4. The service normally asks Gemini for a JSON proposal, validates it, lays out the objects, and returns a short summary plus board editor commands. One specific request, adding circles behind selected text, is handled directly from the selected text geometry without a Gemini call.
5. [proposal.ts](./frontend/src/ai/proposal.ts) applies the commands to a copy of the current object list for rendering. The real board document is unchanged. [viewport.ts](./frontend/src/ai/viewport.ts) finds the changed objects and frames them beside chat. The chat shows **View preview**, **Accept** and **Reject** while a preview is pending.
6. **Accept** rechecks the proposal and sends one `board-ai-apply` request. The server validates every command against a draft of the current board, commits the complete batch in memory only if every command passes, acknowledges the sender, and broadcasts one `board-ai-applied` batch to all board clients. The sender records one local undo step when it receives that batch or the acknowledgment. A retry of the same accepted batch ID is acknowledged without applying it again. **Reject** discards the preview and restores the previous camera position. The buffered persistence path saves the accepted object list in one MongoDB update; the AI chat messages and rejected previews are not saved to MongoDB.

## What Gemini receives

The backend sends Gemini the instruction, planning region, and JSON for **selected objects only**. Existing objects that are not selected are considered locally as occupied space when laying out a proposal, but their contents are not included in the Gemini prompt. With no selection, the intended behavior is creation from scratch. Requests that clearly refer to existing objects, such as placing something behind them, ask the user to select those objects first.

The backend tries enabled Gemini models in order: `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, then `gemini-3.8-flash`. `GEMINI_MODEL`, when set, is tried first. If every Gemini attempt fails or is disabled, it tries `GROK_MODEL` (default `grok-4.7`) through xAI's chat completions API when `XAI_API_KEY` is configured. A model failure, timeout, empty response or invalid JSON advances to the next model. The total provider budget is 54 seconds, within the browser's 60-second request timeout. API keys stay on the backend.

In the root `.env` or `backend/.env`, `AI_ENABLED_MODELS=all` enables every configured model by default. Set it to a comma-separated model list to allow only those models. `AI_DISABLED_MODELS` removes named models even if they are enabled. A provider with no API key is skipped. `GROK_API_KEY` is accepted as an alias for `XAI_API_KEY`. The root values are passed into Docker by [docker-compose.yml](./docker-compose.yml); [.env.example](./.env.example) lists the options. Gemini's listed Flash models have free-tier access, subject to the key's quota and availability. Grok's public API is billed by usage, so it only participates after an xAI key is supplied.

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

Gemini can also return one structured `create` operation for a server-side preset. [AiPresets.ts](./backend/src/modules/board/service/AiPresets.ts) and [AiStructuredPresets.ts](./backend/src/modules/board/service/AiStructuredPresets.ts) validate the content, place the complete preset, and expand it into ordinary board objects:

| Preset | Gemini supplies | Server creates |
| --- | --- | --- |
| `table` | 2–8 column headings, 1–30 rows of cell values, optional title and footer row | Alternating row backgrounds and aligned text cells, with a distinct header and footer |
| `timeline` | 1–30 dated or labeled items with optional details | Event cards, circular nodes, and one connecting spine |
| `route` | 2–30 stops and one transport leg between each consecutive pair | Stop cards in compact alternating rows, short pencil-style arrows, and transport labels |
| `tree` | A nested root node with labels and children, up to nine levels and 200 nodes | One left-aligned monospace text object with server-generated `├──`, `└──` and `│` characters for explicit ASCII requests |
| `hierarchy` | A nested root with up to nine levels and 95 nodes | Editable nodes arranged top to bottom with parent-child connectors |
| `binaryTree` | Inclusive start and end integers, up to 64 values | A complete lower/upper decision tree with every range and individual leaf generated by the server |
| `graph` | Up to 60 named nodes, 70 connections, optional edge labels and direction | A layered directed diagram; cyclic graphs use a grid layout |
| `familyTree` | Simple form: people, generations, and families. Extended form: people with birth/death years, unions, and typed parent-child links | Editable people in generation rows; separate marriage, divorce, biological, adoption, and step link styles |
| `mindmap` | A center label and 2–20 branches, each with 1–12 topics | Text-sized nodes with light fills and colored borders, plus one editable multi-line connector object per branch |

The preset operation counts as one model operation; the expanded shapes still count toward the 300-command board proposal limit. Table rows must match the column count, route legs must match the stop order, ASCII and visual hierarchy depth are limited to nine levels, and mind maps are limited to twenty branches with twelve topics each. Mind map topics can contain concise facts up to 160 characters. A table preset does not calculate costs or verify the model's total; it displays the values Gemini supplied.

For a day-by-day trip, the planning region grows with the requested duration, up to 30 days. Routes use alternating rows so consecutive stops remain close. If a prompt asks for a new place every day, the server checks that the route has the requested number of stops and does not repeat a stop label; table and timeline trips must also include the requested number of days.

A prompt that explicitly requests a binary number tree with an inclusive range, such as 1–31, goes straight to the server's `binaryTree` preset. The server calculates every split and leaf without asking a model to enumerate them. The resulting editable nodes and connectors still appear in the normal preview and are accepted as one undoable edit. Larger tree and graph prompts reserve more world space, and the camera can zoom out far enough to frame their previews.

The generic three-generation family-tree prompt uses a server-generated example: four grandparents, six people in the parents' generation, four children or cousins, and five family links. An extensive fictional family-tree prompt uses a connected 56-person, five-generation example with years, multiple marriages, divorce, half-siblings, a stepchild, adoption, varied branch depth, and childless people. Other detailed family requests use the extended model schema. It accepts up to 80 people across three to eight generations, 40 unions, and 150 parent-child links. The server checks unique references and names, year and parent-age chronology, generation order, and connectivity, then places each person in an editable text node. Large family requests reserve a 12,000 × 6,000 planning region independent of zoom. Layout groups siblings and spouses but arbitrary complex relationships can still cause connector crossings; inspect the preview before accepting.

A request for one child per couple, an explicit generation count, and a named founding person with a birth year uses a server-generated lineage. It shows full names only, with no generation headings or legend. For other model-created families, missing death years for people born more than 115 years ago and premature marriage dates are inferred or corrected; impossible parent-child ages and disconnected people still fail validation. Parent-child links for separate families use separate horizontal lanes where their ranges overlap; lines crossing another family's lane have a small visual gap.

When a complete mind map is selected, asking for two empty branches above and below its center uses a direct server layout. It adds two editable empty text nodes and their connectors without rebuilding or limiting the existing eight branches.

[AiLayout.ts](./backend/src/modules/board/service/AiLayout.ts) handles placement:

- **Diagrams and plans:** It fits proposed shapes into aligned slots in the planning region, allowing space for existing objects, headings and connectors. It derives connector arrows from the placed endpoints rather than trusting raw arrow coordinates from Gemini.
- **Travel plans:** Connectors become short pencil-style stroke arrows, capped at 105 board units. Travel-time labels are placed near the connector. Other diagrams retain the filled arrow shape.
- **Illustrations:** It fits all new parts as one group, preserving their relative positions and overlap. It tests whole-group positions against occupied board objects. If the drawing cannot fit, it asks the user to pan to a clearer area.
- **Shapes behind selected content:** A created shape can use `anchorId` and `placement: "behind"`. The service centers and sizes it from the selected target, and the `beforeObjectId` command field inserts it below that target in drawing order. The same order is used by preview, accepted edits, peers and persistence.

Geometry and colors are checked before a proposal is returned. The server caps or normalizes some sizes and rotations, and rejects invalid values or operations that cannot be represented safely. A proposal can contain at most 40 model operations and 300 resulting board commands.

## Limits and failure handling

The gateway accepts instructions of 1–2,000 characters, up to 350 selected IDs, and a finite positive planning region no larger than 100,000 units per side. It allows five AI proposals per socket per minute. The selected-object description sent to a model is capped at 100,000 characters; stroke point arrays and rich text metadata are summarized to keep large mind maps within that limit. Placement considers at most 400 objects in the planning region.

If all providers, validation or layout fail, [describeAiFailure.ts](./backend/src/modules/board/service/describeAiFailure.ts) turns the error into a user-facing message and a short request reference. The gateway logs that reference, a category, likely explanation, attempted models and safe diagnostics in backend logs. It does not log API keys, prompts or generated content. In Docker, inspect these entries with `docker compose logs backend`.

If every Gemini attempt returns 503 and time remains in the request budget, the provider retries the first enabled Gemini model once after a short delay. Failure diagnostics include each model's safe HTTP status or error code. A rejected Grok fallback key is reported separately from Gemini overload; set `AI_DISABLED_MODELS` to the Grok model name until a working key is available.

If the model returns valid JSON but the board rejects its operations, the service sends the validation reason with the original instruction and requests one complete corrected proposal. It validates the correction again and stops after that attempt. Both requests share the same 54-second server budget; if too little time remains, the original validation error is returned.

The browser checks that selected source objects have not changed and that created IDs are unused before showing or accepting a proposal. It also clears a pending preview if those checks fail after a board update. The check is based on selected objects; unrelated board changes can still affect available space while a preview is open.

## Current gaps

- AI Ask does not yet answer conversational questions.
- Table, timeline, route, hierarchy, binary tree, graph and mind map presets expand into ordinary board objects. Mind maps use one styled text object per node and one stroke per branch. Their parts can be moved individually after acceptance. An ASCII tree is one text object; double-click it to edit the content and format selected text with bold, italic, underline, color, font and size controls.
- The system validates board operations and geometry, but it does not fact-check travel times, attractions, prices, arithmetic or other content returned by Gemini.
- Generated connectors are board objects, not live constraints. Moving a city or card later does not automatically reroute its arrow.
- AI conversation history exists only in the current browser session. Accepted board edits persist through the normal board storage flow.
- AI acceptance is atomic in server memory and each MongoDB object-snapshot update. The acknowledgment arrives before the buffered database flush, so a server crash before that flush can still lose the accepted batch, as with other board edits.

## Relevant code and checks

| Area | Source |
| --- | --- |
| AI chat controls | [ChatPanel.tsx](./frontend/src/ui/chat/ChatPanel.tsx) |
| Request, preview and acceptance | [Whiteboard.tsx](./frontend/src/whiteboard/Whiteboard.tsx), [proposal.ts](./frontend/src/ai/proposal.ts) |
| Planning region and preview camera | [viewport.ts](./frontend/src/ai/viewport.ts) |
| Socket validation and error logs | [board.gateway.ts](./backend/src/modules/board/board.gateway.ts), [describeAiFailure.ts](./backend/src/modules/board/service/describeAiFailure.ts) |
| Gemini prompt, operation validation and conversion | [AiBoardService.ts](./backend/src/modules/board/service/AiBoardService.ts) |
| Provider order, enable rules and fallback requests | [AiModelProvider.ts](./backend/src/modules/board/service/AiModelProvider.ts) |
| Table, timeline, route, ASCII tree and mind map expansion | [AiPresets.ts](./backend/src/modules/board/service/AiPresets.ts) |
| Visual hierarchy, binary tree, graph and simple family tree expansion | [AiStructuredPresets.ts](./backend/src/modules/board/service/AiStructuredPresets.ts) |
| Extended family validation and layout | [AiExtendedFamilyPreset.ts](./backend/src/modules/board/service/AiExtendedFamilyPreset.ts) |
| Placement and connector geometry | [AiLayout.ts](./backend/src/modules/board/service/AiLayout.ts) |
| Shared edit commands | [EditorCommand.ts](./common/src/commands/EditorCommand.ts) |

Backend AI tests are in [AiBoardService.spec.ts](./backend/src/modules/board/service/AiBoardService.spec.ts). From `backend/`, run `node -r reflect-metadata -r ts-node/register src/modules/board/service/AiBoardService.spec.ts`. The frontend preview tests are in [proposal.test.ts](./frontend/src/ai/proposal.test.ts); run `npm test` from `frontend/`.
