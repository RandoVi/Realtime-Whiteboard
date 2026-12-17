Patches file has latest updates on the top.

Update 12/17/26
fix: improve uploaded image size and resizing
Status: Uncommitted

- Place new images at the center of the uploader's viewport and fit them to most of its visible area without enlarging beyond the source's native pixel size
- Keep image proportions while resizing and add an inspector action to restore an existing image to its original resolution
- Show the source dimensions and warn when a board image is enlarged beyond them
- Verify with a frontend build, 121 passing frontend tests, backend type checking, and focused image placement and resize tests

Update 12/17/26
feat: add Cloudinary board images and 12-hour board expiry
Status: Uncommitted

- Upload PNG, JPEG, GIF, and WebP images up to 5 MB through the backend to board-specific Cloudinary paths; display them as shared, selectable canvas objects
- Expire boards 12 hours after creation, delete their Cloudinary images before deleting MongoDB records, and retry failed cleanup every 30 seconds
- Document the backend Cloudinary environment variables and pass them through Docker Compose
- Verify with frontend build and tests, backend type checking, and focused backend tests; live Cloudinary requests require configured credentials

Update 12/14/26
feat(frontend): add board grid choices and disabled twin backgrounds
Status: Committed

- Hide Twin Ocean, Twin Violet, and Twin Amber from the background picker; restore White when a hidden mode was saved locally
- Add Full, Partial, and No grid choices below Background using the same button size; keep Partial as the default and save the choice in browser local storage
- Draw Full grid lines at the existing world-space spacing and skip grid drawing for No grid
- Verify with a frontend build, focused grid tests, and lint (existing hook dependency warnings)

Update 12/09/26
fix: retry AI proposals that fail board validation
Status: Committed

- Request one corrected proposal with the validator's reason when a model returns invalid board operations
- Keep the original instruction and a shared 54-second model budget; validate the correction fully and stop after one retry
- Cover successful correction and repeated invalid output in backend tests; verify with 74 passing AI service tests and backend type checking

Update 12/09/26
fix: apply AI proposals as confirmed board batches
Status: Committed

- Send accepted AI proposals in one socket request and wait for server confirmation before treating them as applied
- Validate the full command list against a draft board and reject the entire batch if any command or selected source object has changed
- Broadcast one accepted batch to every board client, preserve one local undo step for the sender, and recognize retries by batch ID
- Persist the accepted object list with one MongoDB document update during the normal buffered flush
- Cover rejected late commands, stale selections, duplicate retries, text geometry preparation, and the MongoDB snapshot operation in focused tests; verify with 118 passing frontend tests and frontend and backend type checking

Update 12/09/26
fix: improve board readability, text formatting, and collaboration resilience
Status: Committed

- Rename the Board view toggle and overlay to Board Info; start with the overlay hidden and keep M as its shortcut
- Add locally saved animated Twin Ocean, Twin Violet, and Twin Amber backgrounds alongside White and Dark
- Keep default text and pen ink readable on dark and twin backgrounds, and draw contrasting edges behind text, underlines, and freehand strokes without changing saved object colors
- Rebuild flat rich-text runs after toolbar changes and restore the selection so bold, italic, and underline can be turned on, off, and on again, including after reopening text
- Ignore reorder commands for objects another user has already deleted; reorder surviving objects in a mixed selection and broadcast only those IDs, preventing an unhandled promise rejection from stopping the backend
- Verify with 117 passing frontend tests, frontend and backend type checking, and a backend regression test for stale and mixed reorders; the backend build could not overwrite existing `backend/dist` files because of permissions

Update 12/08/26
feat(frontend): add local board background modes
Status: committed

- Add compact white and dark color swatch buttons to the renamed Board view overlay beneath the Board ID
- Show the Board view overlay when a board opens and keep the M shortcut to hide or show it
- Save the selected background in browser local storage and restore it automatically on return, without broadcasting or persisting it with the board
- Adjust default dark pen and transparent text colors only while rendering Dark mode so existing board objects remain readable and their stored colors do not change
- Give new rectangles, circles, triangles and arrows a pale orange fill and amber border that remain visible on both board backgrounds; keep text and pen color defaults separate
- Verify with a frontend build and 108 passing frontend tests

Update 12/07/26
feat: show YouTube thumbnails in text objects and improve selected AI edits
Status: Committed

- Render a link-only YouTube URL as a thumbnail inside an existing Text or Sticky note object; double-click to watch, or Shift+double-click to edit the URL
- Recognize supported YouTube links without an API key, load thumbnails in the browser, and keep the URL as the object's editable text
- Preserve labels in AI-generated preset content while placing mixed-in YouTube links in separate thumbnail cards; render link-only preset nodes as thumbnails
- Apply selected-text translation and rewriting in place, and reject creation-only proposals for direct edits to selected objects
- Put a requested YouTube video inside the selected text box by updating that box, including when the model proposes a new Markdown link card
- Cover the selected-box regression and YouTube preset behavior in backend tests; verify with 72 passing backend AI tests and backend type checking

Update 12/04/26
feat: expand family trees and clarify relationship lines
Status: Committed

- Add an extended family-tree preset with editable people, birth/death years, chronology and connectivity checks, and distinct marriage, divorce, biological, adoption and step links
- Generate a connected 56-person fictional family across five generations for extensive requests, plus a named one-child-per-couple lineage for explicit founder and generation-count prompts
- Correct incidental model marriage-date errors for historical founders while retaining strict parent-child age checks
- Give overlapping parent-child groups separate sibling-bar lanes, connect every parent to the correct bar, and gap crossing lines to prevent false visual joins

Update 12/03/26
feat: add AI Build previews and improve board placement
Status: Comitted

- Add Gemini-backed AI Build in chat: send an instruction, viewport, and selected objects to the backend; validate model operations and show a local preview before Accept or Reject
- Apply accepted proposals as one undoable editor batch; keep AI conversation in the browser and persist accepted board objects through the normal collaboration flow
- Create labeled shapes and cards with separate text, calculate connectors from placed endpoints, fit diagrams into visible space, and keep illustration parts together when fitting a drawing
- Anchor circles and other supported background shapes to selected content; insert them behind their targets consistently in preview, peer updates, undo/redo, and MongoDB order
- Use short pencil-style stroke arrows for travel plans, and add the seven-day Europe itinerary prompt as a route geometry regression test
- Plan AI changes in a larger board region independent of zoom, frame the result beside chat, and restore the previous camera position when a preview is rejected
- Add server-side table, timeline, and route presets so Gemini supplies structured content and the backend expands it into aligned, validated board objects
- Add a structured tree preset with server-generated ASCII hierarchy lines and left-aligned monospace rendering for readable project plans
- Add a mind map preset with centered root, colored branches, spaced subtopics and curved connectors; cover the Web Development prompt as a geometry regression test
- Expand mind maps to eight branches with six topics each, size nodes from their text, allocate a larger zoom-independent region, and group each branch's links into one stroke to stay within the proposal limit
- Accept selection of a complete 65-object mind map, summarize stroke geometry in AI context, and place two requested empty vertical branches directly above and below its center
- Expand detailed mind maps to sixteen branches and ten fact-bearing topics per branch, provide a larger planning region, and increase the board proposal limit to 200 objects
- Add reusable visual hierarchy and directed graph presets, with server-laid nodes, connectors and optional graph edge labels
- Generate complete binary number trees directly from an inclusive range; cover the 1–31 guessing prompt with all 61 nodes and 60 links, and expand preview zoom and proposal capacity for large diagrams
- Expand tables, timelines and routes to 30 entries, ASCII trees to nine levels and 200 nodes, and mind maps to twenty branches with twelve topics; fit longer trips in compact rows and reject omitted or repeated daily places
- Add a three-generation family tree preset with partner and shared parent-child links; turn the generic family prompt into a fuller example and require explicit family relationships for model-created trees
- Try enabled free-tier Gemini models in order, then optional Grok after Gemini failures; configure allow and deny model lists in `.env`
- Retry a Gemini 503 once within the request budget, and report each provider's safe failure status so a rejected Grok key is distinguished from Gemini overload
- Store AI trees as one rich text object and allow selected text ranges to change color, font and size in the canvas editor
- Add bold and italic formatting for selected text ranges, including persisted italic style in board text objects
- Add underline to selected text formatting, lighten the floating text toolbar, and keep text vertically aligned when editing begins
- Keep the object inspector focused on object properties with a read-only text preview and background control; use the floating toolbar for selected text or the whole object when no range is selected
- Include concrete created text and object details in the AI Chat reply; add optional border color and width controls for sticky notes and text objects inside Inspector Appearance
- Shorten long font family labels in the floating text toolbar and style its panel and controls to match the object inspector
- Limit request size and frequency, reject unsupported model output, and log AI failures with a request reference and likely cause without logging prompts or API keys
- Rebuild and watch shared types in the Docker backend development command so changes to editor commands reach the running backend
- Fix chat scrolling by limiting board wheel zoom to the canvas and active text editor
- Add [AI_OVERVIEW.md](./AI_OVERVIEW.md) and update the README and project overview with the current AI flow and limitations
- Verify with the frontend build and tests, backend type checking, and focused AI and persistence tests

Update 12/02/26
feat: add live board chat and refresh collaboration UI
Status: Committed

- Add room-scoped chat with server-validated messages, send acknowledgments, the latest 100 messages held in memory, and history for new joiners; messages are not saved to the database
- Show each sender's assigned color in messages and the closed-chat preview; keep the composer focused after sending and close chat when Enter is pressed on an empty draft
- Add a Chat heading popup listing online and offline board members, updated on join, leave, and disconnect
- Make the closed chat compact with one latest-message preview and show chat tabs only when opened; AI chat remains a placeholder until it produces messages
- Use the new navy and orange cursor logo in the lobby and chat, with a white circular browser icon and black connection line
- Assign the logo's navy and orange to the first two users, followed by eight distinct board colors; reassign older stored color names when boards load
- Apply navy top/left and orange bottom/right borders to floating panels and popups, and replace the chat panel's old purple accents with the new palette
- Verify with a frontend build, 68 passing frontend tests, frontend lint (five existing hook dependency warnings), and backend type checking; the full backend build could not write to existing `backend/dist` files because of permissions

Update 11/30/26
feat(frontend): edit disconnected stroke lines and improve drawing controls
Status: Committed

- Add disconnected lines and dots to one stroke object, with live previews, undoable updates, and correct rendering, selection, and hit testing
- Add persistent Continuous drawing toggles in the inspector and stroke settings; Alt switches the mode for a selected stroke or before drawing
- Add optional stroke smoothing, toggled with Space or its inspector and toolbar buttons; keep segment ends fixed and expose the smoothing weight in code
- Let inspector number fields be cleared while typing, and ignore board and toolbar shortcuts when an editable field has focus
- Make Escape clear single or multiple selections and cancel an active selection drag
- Persist the new stroke fields through shared types and backend validation; verify with 68 passing frontend tests, a frontend build, and backend type checking

Update 11/30/26
feat(frontend): resize shapes from selection box sides
Status: Committed

- Make Ctrl square creation available for rectangles, triangles, arrows, text, and sticky notes
- Remove the Ctrl+Alt axis lock and its hints; add draggable selection box sides for X-only and Y-only resizing, with rotation-aware cursors
- Keep circle resizing on its radius handles and keep Ctrl square resizing available on box handles
- Anchor the opposite edge or corner when resizing rotated objects so repeated drags and commits do not shift them unexpectedly
- Keep text height fixed during horizontal side resizing by stopping before wrapping would require a taller box
- Verify with 59 passing frontend tests and a successful build; lint reports four existing Whiteboard hook dependency warnings

Update 11/29/26
fix(frontend): keep shape strokes inside their bounds
Status: Committed

- Draw rectangle, circle, triangle, and arrow strokes inward so increasing stroke width does not enlarge the shapes
- Keep selection bounds and hit testing independent of stroke width, including resize and rotation handle placement
- Add inward-stroke coverage and update the rotation-handle expectation for the fixed bounds
- Verify with 47 passing frontend tests and a successful build; lint reports four existing Whiteboard hook dependency warnings

Update 11/29/26
feat(frontend): show contextual controls and live object changes
Status: Committed

- Show bottom-left key hints for the active tool, open menu, selection, and resize; correct the Text tool's shortcut label to 6
- Add hover and keyboard-focus labels to toolbar, shape, drawing, undo, and redo buttons, with tooltips layered above the menus
- Update the object inspector from live move, resize, and rotation previews during a drag
- Use Ctrl for square resizing and Ctrl+Alt to lock box-shaped objects to the first dominant X or Y axis in object coordinates
- Clear shared previews when resizing or rotating finishes
- Verify with 41 passing frontend tests and a successful build; lint reports four existing Whiteboard hook dependency warnings

Update 11/26/26 
refactor(frontend): separate editor command operations
Status: Committed

- Move text sizing, command application, and inverse-command creation out of createEditor
- Keep history, object versions, broadcasting, and the editor API in createEditor
- Add tests for restoring a deleted object and fitting text before applying and sending it
- Verify with 33 passing frontend tests and a successful build; lint passes with four hook dependency warnings in Whiteboard

Update 11/26/26
refactor(frontend): split whiteboard rendering and input handling
Status: Committed

- Extract scene and selection overlay rendering from Whiteboard while preserving cleanup order
- Extract remote presence command handling and add tests for selection conflicts and preview updates
- Build the input interaction context after the canvas is available, type presence, and remove unused hook input
- Verify with 31 passing frontend tests and a successful build; lint passes with four hook dependency warnings in Whiteboard

Update 11/25/26 ~21:39
feat(frontend): rework canvas text and show live creation bounds

- Give canvas text a fixed height, four corner resize handles, rotation, and transparent rendering inside its selection bounds
- Keep the text editing overlay sized and rotated with the object; require text height in server creation validation
- Set content-based minimum width and height for text and textbox during creation, resizing, text edits, and font changes
- Show normalized selection bounds during creation to the creator and other users, including leftward and upward drags
- Send creation presence from pointer down and update the text rotation and selection tests

Compatibility: Existing saved text objects without `height` need a height assigned before those boards are opened with this update.

Update 11/25/26 ~ 17:45
fix(frontend): correct resize previews and expand interaction tests

- Send resized object dimensions in presence previews instead of the saved object's unchanged position
- Add tests for arrow and triangle hit testing, text wrapping, and marquee selection
- Cover rotation, resize, move, and pan interactions from start through completion
- Test local undo/redo and protection against undoing a peer's newer edit
- Remove canvas text from the shared rotatable-object type

Update 11/25/26 ~16:44 PM
fix(frontend): align rotation types and add shape selection tests

- Show rotation handles only for rotatable shapes
- Add Vitest and configure the shared-code import alias for frontend tests
- Test selection rendering, rotation handles, rectangle and stroke hit testing, rectangle creation, and topmost object selection

Update 11/24/26 ~ 14:30 PM
refactor(frontend): strengthen shape handler types

- Require create and render methods on registered handlers (means no longer optional)
- Replace handler lookup any types with shape-aware types
- Handle optional selection and duplication methods explicitly


Update 11/24/26 ~ 12:40 PM (I wrote aprox time here)
refactor: centralize shape handling and improve local setup

- Use one frontend registry for shape creation and behavior
- Centralize server shape validation dispatch
- Add the frontend to Docker Compose and set the correct database URL
- Document local and Docker workflows and update the project overview
