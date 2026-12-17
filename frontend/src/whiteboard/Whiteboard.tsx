import { useEffect, useMemo, useRef, useState } from "react";

import { useWhiteboardInput } from "./hooks/useWhiteboardInput";
import { handleRemotePresenceCommand } from "./handleRemotePresenceCommand";
import { renderWhiteboardOverlays, renderWhiteboardScene } from "./renderWhiteboardFrame";

import { createEditor } from "../editor/createEditor";
import { createDocument } from "../document/createDocument";
import { DEFAULT_FILL, DEFAULT_SHAPE_FILL, DEFAULT_SHAPE_STROKE_COLOR, DEFAULT_STROKE_COLOR, DEFAULT_STROKE_WIDTH } from "../objects/defaults";

import { SocketCollaboration } from "../network/collaboration/SocketCollaboration";
import { SocketPresence } from "../network/presence/SocketPresence";
import { getCurrentUser } from "../network/currentUser";

import { BottomToolbar } from "../ui/toolbars/BottomToolbar";
import { ObjectInspector } from "../ui/objectPanel/ObjectInspector";
import { BoardLobbyModal, type LobbyState } from "../ui/lobby/BoardLobbyModal";
import { ShapeMenu } from "../ui/ShapeMenu";
import { ObjectSettings } from "../ui/ObjectSettings";
import { DrawingMenu } from "../ui/DrawingMenu";
import { RemoteCursors } from "../ui/cursors/RemoteCursors";

import { screenToWorld, type Camera } from "../camera/Camera";
import type { Tool } from "../types/Tool";
import type { RemotePresence } from "../network/presence/RemotePresence";

import type { Laser } from "@common/shapes";
import type { BoardObject } from "@common/types";

import "./Whiteboard.css";
import { getObjectPropertiesForType } from "../objects/getObjectProperties";
import { penProperties } from "../ui/penProperties";
import { ToolShortcuts } from "../ui/toolShortcuts/ToolShortcuts";
import { initializeBoard } from "./initializeBoard";
import { removeFinishedLasers } from "../rendering/removeFinishedLasers";
import { isEditableEventTarget } from "../interaction/isEditableEventTarget";
import { ChatPanel } from "../ui/chat/ChatPanel";
import { socket } from "../network/SocketClient";
import type { BoardChatMessage } from "../types/BoardChatMessage";
import type { BoardMember } from "../types/BoardMember";
import { getBoardId } from "../network/board";
import { describeAiChanges, isAiProposalFresh, materializeAiPreview, prepareAiCommands, type AiProposal } from "../ai/proposal";
import { fitCameraToAiRegion, getAiChangeRegion, isAiRegionVisible, planAiRegion } from "../ai/viewport";
import { renderSelection } from "../rendering/renderSelection";
import { BACKGROUND_MODES, BOARD_BACKGROUND_COLORS, TwinLightAnimation, backgroundThumbnail, isTwinBackground, type BoardBackgroundMode } from "../rendering/renderBackground";
import { GRID_MODES, type GridMode } from "../rendering/renderGrid";
import { onBoardImageLoaded } from "../objects/image/imageHandler";

const BACKGROUND_STORAGE_KEY = "whiteboard.backgroundMode";
const GRID_STORAGE_KEY = "whiteboard.gridMode";

function savedBackgroundMode(): BoardBackgroundMode {
  try {
    const saved = window.localStorage.getItem(BACKGROUND_STORAGE_KEY);
    return BACKGROUND_MODES.find(mode => mode === saved) ?? "white";
  } catch {
    return "white";
  }
}

function savedGridMode(): GridMode {
  try {
    const saved = window.localStorage.getItem(GRID_STORAGE_KEY);
    return GRID_MODES.find(mode => mode === saved) ?? "partial";
  } catch {
    return "partial";
  }
}

const SHAPE_MENU_TOOLS = [
  "rectangle",
  "triangle",
  "circle",
  "arrow",
  "textbox",
  "text",
] as const;

const DRAWING_MENU_TOOLS: Tool[] = [
  "stroke",
  "laser",
];
const COLOR_SHAPE_TOOLS = new Set<Tool>(["rectangle", "circle", "triangle", "arrow"]);


function Whiteboard() {
  const [backgroundMode, setBackgroundMode] = useState<BoardBackgroundMode>(savedBackgroundMode);
  const backgroundModeRef = useRef(backgroundMode);
  const [gridMode, setGridMode] = useState<GridMode>(savedGridMode);
  const gridModeRef = useRef(gridMode);
  const backgroundAnimationRef = useRef(new TwinLightAnimation());
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [imageUploading, setImageUploading] = useState(false);
  const [imageError, setImageError] = useState('');
  const transformRef = useRef<Camera>({
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  })

  const remotePresence = useRef(
    new Map<string, RemotePresence>()
  );
  const localLasers = useRef<Laser[]>([]);

  const viewportRef = useRef({ width: 0, height: 0, dpr: 1 }) // dpr = device pixel ratio
  const resizeInitializedRef = useRef(false)
  const renderFrameRef = useRef<number | null>(null)
  const renderDirtyRef = useRef(false)
  const document = useMemo(
    () =>
      createDocument([]),
    []
  )
  //lobby state and id
  const [lobbyState, setLobbyState] = useState<LobbyState>("lobby");
  const [boardId, setBoardId] = useState("");
  const [username, setUsername] = useState("");

  const [showDrawingMenu, setShowDrawingMenu] = useState(false);
  const [showShapeMenu, setShowShapeMenu] = useState(false);
  const [showShapeSettings, setShowShapeSettings] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<BoardChatMessage[]>([]);
  const [chatMembers, setChatMembers] = useState<BoardMember[]>([]);
  const [aiMessages, setAiMessages] = useState<{ id: string; role: "user" | "assistant"; text: string; createdAt: string }[]>([]);
  const [aiProposal, setAiProposal] = useState<AiProposal | null>(null);
  const aiProposalRef = useRef<AiProposal | null>(null);
  const aiApplyIdRef = useRef<string | null>(null);
  const appliedAiBatchIdsRef = useRef(new Set<string>());
  const aiApplyingRef = useRef(false);
  const aiOriginalCameraRef = useRef<Camera | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const [objectSettings, setObjectSettings] = useState({
    fill: DEFAULT_FILL,
    stroke: DEFAULT_STROKE_COLOR,
    strokeWidth: DEFAULT_STROKE_WIDTH,
    continuousDraw: false,
    smoothing: false,
    background: "#FEF3C7",
  });
  const [shapeSettings, setShapeSettings] = useState({
    fill: DEFAULT_SHAPE_FILL,
    stroke: DEFAULT_SHAPE_STROKE_COLOR,
    strokeWidth: DEFAULT_STROKE_WIDTH,
  });

  const [objectType, setObjectType] =
    useState<BoardObject["type"] | null>(null);

  const [documentRevision, setDocumentRevision] = useState(0)
  const inspectorRefreshRef = useRef<(() => void) | null>(null)
  const [resizeObjectType, setResizeObjectType] = useState<BoardObject['type'] | null>(null)
  const resizeObjectTypeRef = useRef<BoardObject['type'] | null>(null)
  const [, setCursorRevision] = useState(0);

  const openShapeMenu = () => {
    setShowShapeMenu(prev => !prev);
    setShowDrawingMenu(false);
    setShowShapeSettings(false);
  };

  const openDrawingMenu = () => {
    setShowDrawingMenu(prev => !prev);
    setShowShapeMenu(false);
    setShowShapeSettings(false);
  };


  const closeShapeSettings = () => {
    setShowShapeSettings(false);
  };

  const selectTool = (tool: Tool) => {
    setTool(tool);
    setShowShapeSettings(false);
    setShowShapeMenu(false);
    setShowDrawingMenu(false);
  };

  const selectDrawingTool = (tool: Tool) => {
    setTool(tool);
    setShowDrawingMenu(false);
    setShowShapeSettings(tool === "stroke");
  };

  const handleObjectSettingChange = (
    key: string,
    value: unknown,
  ) => {
    if (COLOR_SHAPE_TOOLS.has(tool) && (key === "fill" || key === "stroke" || key === "strokeWidth")) {
      setShapeSettings(prev => ({ ...prev, [key]: value }));
      return;
    }
    setObjectSettings(prev => ({
      ...prev,
      [key]: value,
    }));
  };



  const [tool, setTool] = useState<Tool>('pan')
  const creationStyle = useMemo(() => COLOR_SHAPE_TOOLS.has(tool)
    ? { ...objectSettings, ...shapeSettings }
    : objectSettings, [tool, objectSettings, shapeSettings]);
  const [selectedObjectId, setSelectedObjectId] =
    useState<string | null>(null);
  const selectedObjectIdRef = useRef<string | null>(null)

  const [, setSelectedObjectIds] =
    useState<string[]>([]);

  const selectedObjectIdsRef =
    useRef<string[]>([]);


  const objectProperties = useMemo(() => {
    if (!objectType) {
      return [];
    }

    return getObjectPropertiesForType(objectType);
  }, [objectType]);

  const activeObjectProperties =
    tool === "stroke"
      ? penProperties
      : objectType
        ? objectProperties
        : null;
  const render = () => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!context) {
      return;
    }
    if (window.document.hidden) backgroundAnimationRef.current.pause();

    const preview = aiProposalRef.current;
    const sceneObjects = preview
      ? materializeAiPreview(document.objectsRef.current, preview.commands)
      : document.objectsRef.current;
    const {
      hasAnimatedObjects,
      finishedObjects,
      finishedLocalLasers,
      finishedRemoteLasers,
    } = renderWhiteboardScene({
      context,
      camera: transformRef.current,
      viewport: viewportRef.current,
      objects: sceneObjects,
      interaction: interactionRef.current,
      remotePresence: remotePresence.current,
      localLasers: localLasers.current,
      backgroundMode: backgroundModeRef.current,
      gridMode: gridModeRef.current,
      backgroundAnimation: backgroundAnimationRef.current,
      time: performance.now(),
    });

    for (const object of finishedObjects) {
      editor.execute({
        type: "deleteBoardObject",
        boardObjectId: object.id,
      });
    }

    removeFinishedLasers(
      localLasers.current,
      remotePresence.current,
      finishedLocalLasers,
      finishedRemoteLasers,
    );

    if (hasAnimatedObjects || (isTwinBackground(backgroundModeRef.current) && !window.document.hidden)) {
      requestRender();
    }

    renderWhiteboardOverlays({
      context,
      camera: transformRef.current,
      objects: sceneObjects,
      users: document.usersRef.current,
      interaction: interactionRef.current,
      remotePresence: remotePresence.current,
      selectedObjectIds: selectedObjectIdsRef.current,
      selectedObjectId: selectedObjectIdRef.current,
      selectionColor: getCurrentUser()?.color,
    });
    if (preview) {
      const changedIds = new Set(preview.commands.map(command =>
        command.type === "createBoardObject" ? command.boardObject.id
          : command.type === "updateBoardObject" ? command.boardObjectId : ""));
      for (const object of sceneObjects) {
        if (changedIds.has(object.id)) renderSelection(context, object, transformRef.current, "#F97316", false);
      }
    }
  };
  const requestRender = () => {
    renderDirtyRef.current = true;

    if (renderFrameRef.current !== null) {
      return;
    }

    renderFrameRef.current = requestAnimationFrame(() => {
      renderFrameRef.current = null;

      if (!renderDirtyRef.current) {
        return;
      }

      renderDirtyRef.current = false;

      render();

      const interaction = interactionRef.current;
      const nextResizeObjectType = interaction.type === "resizing"
        ? interaction.original.type
        : null;
      if (resizeObjectTypeRef.current !== nextResizeObjectType) {
        resizeObjectTypeRef.current = nextResizeObjectType;
        setResizeObjectType(nextResizeObjectType);
      }

      if (
        selectedObjectIdRef.current &&
        (interaction.type === "moving" ||
          interaction.type === "resizing" ||
          interaction.type === "rotating")
      ) {
        inspectorRefreshRef.current?.();
      }
    });
  };
  onBoardImageLoaded(requestRender);
  const requestRenderRef = useRef(requestRender);
  requestRenderRef.current = requestRender;

  const collaboration = useMemo(
    () => new SocketCollaboration(),
    []
  );

  const presence = useMemo(
    () => new SocketPresence(),
    []
  );

  const editor = useMemo(
    () =>
      createEditor({
        document,
        selectedObjectIdRef,
        setSelectedObjectId,
        requestRender,
        collaboration,
        onDocumentChange: () => {
          setDocumentRevision(prev => prev + 1)
        },
      }),
    [document, collaboration]
  );

  useEffect(() => {

    collaboration.onCommand(
      command => {

        // console.log("COLLABORATION COMMAND RECEIVED:", command);
        editor.execute(
          command,
          {
            broadcast: false,
            recordHistory: false,
          }
        );

        // console.log(
        //   "OBJECT AFTER REMOTE COMMAND:",
        //   document.objectsRef.current.find(
        //     object =>
        //       object.id ===
        //       (
        //         command.type === "createBoardObject"
        //           ? command.boardObject.id
        //           : command.type === "updateBoardObject"
        //             ? command.boardObjectId
        //             : ""
        //       )
        //   )
        // );

      }
    );
    collaboration.onBatch((batchId, commands) => {
      if (appliedAiBatchIdsRef.current.has(batchId)) return;
      const own = aiApplyIdRef.current === batchId;
      const pending = own ? aiProposalRef.current : null;
      if (own) {
        aiProposalRef.current = null;
        setAiProposal(null);
      }
      try {
        editor.executeBatch(commands, { broadcast: false, recordHistory: own });
        if (own) {
          appliedAiBatchIdsRef.current.add(batchId);
          aiOriginalCameraRef.current = null;
        }
      } catch (error) {
        if (pending) {
          aiProposalRef.current = pending;
          setAiProposal(pending);
        }
        if (!own) throw error;
      }
    });

  }, [editor, collaboration]);

  const {
    boardInfo,
    mouseWorld,
    bindCanvas,
    interactionRef,
  } = useWhiteboardInput({
    cameraRef: transformRef,
    requestRender,
    document,
    tool,
    presence,
    editor,
    setTool,
    setSelectedObjectId,
    selectedObjectIdRef,

    selectedObjectIdsRef,
    setSelectedObjectIds,

    onStartInteraction: closeShapeSettings,
    objectStyle: creationStyle,
    remotePresence: remotePresence.current,
    localLasers: localLasers.current,
  })

  const resizeCanvas = () => {
    const canvas = canvasRef.current

    if (!canvas) {
      return
    }

    const rect = canvas.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    const width = Math.max(1, Math.round(rect.width))
    const height = Math.max(1, Math.round(rect.height))

    viewportRef.current = { width, height, dpr }
    canvas.width = Math.max(1, Math.round(width * dpr))
    canvas.height = Math.max(1, Math.round(height * dpr))

    if (!resizeInitializedRef.current) {
      resizeInitializedRef.current = true
      transformRef.current.offsetX = width / 2
      transformRef.current.offsetY = height / 2
    }

    requestRender()
  }



  useEffect(() => {
    resizeCanvas()

    const handleWindowResize = () => {
      resizeCanvas()
    }

    window.addEventListener('resize', handleWindowResize)

    return () => {
      window.removeEventListener('resize', handleWindowResize)

      if (renderFrameRef.current !== null) {
        cancelAnimationFrame(renderFrameRef.current)
        renderFrameRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    const onVisibilityChange = () => {
      backgroundAnimationRef.current.pause();
      if (!window.document.hidden) requestRenderRef.current();
    };
    window.document.addEventListener("visibilitychange", onVisibilityChange);
    return () => window.document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  const handleCreate = () => {
    const name = username.trim();

    if (!name) {
      return;
    }

    setLobbyState("creating");

    collaboration.createBoard(
      name,
      (boardState) => {
        setChatMessages(boardState.messages ?? []);
        setChatMembers(boardState.users.map(user => ({ ...user, online: user.userId === boardState.userId })));
        initializeBoard({
          boardState,
          document,
          editor,
          setBoardId,
          setLobbyState,
          nextLobbyState: "created",
          requestRender,
        });
      }
    );
  };

  useEffect(() => {
    collaboration.onUserJoined(user => {
      document.addUser(user);
      requestRender();
    });
  }, [collaboration, document]);

  useEffect(() => {
    const handleMessage = (message: BoardChatMessage) => {
      setChatMessages(previous => previous.some(item => item.id === message.id)
        ? previous
        : [...previous, message].slice(-100));
    };
    socket.on("board-chat-message", handleMessage);
    return () => { socket.off("board-chat-message", handleMessage); };
  }, []);

  useEffect(() => {
    const handleMembers = (update: { boardId: string; members: BoardMember[] }) => {
      if (update.boardId === getBoardId()) setChatMembers(update.members);
    };
    const handleDisconnect = () => {
      setChatMembers(previous => previous.map(member => ({ ...member, online: false })));
    };
    socket.on("board-members", handleMembers);
    socket.on("disconnect", handleDisconnect);
    return () => {
      socket.off("board-members", handleMembers);
      socket.off("disconnect", handleDisconnect);
    };
  }, []);

  useEffect(() => {
    presence.onCommand((userId, command) => {
      handleRemotePresenceCommand({
        userId,
        command,
        remotePresence: remotePresence.current,
        interactionRef,
        selectedObjectIdsRef,
        setSelectedObjectIds,
        selectedObjectIdRef,
        setSelectedObjectId,
        presence,
        requestRender,
        onCursorMove: () => setCursorRevision(prev => prev + 1),
      });
    });
  }, [presence]);

  const handleJoin = () => {
    const name = username.trim();
    const id = boardId.trim();

    if (!name || !id) {
      return;
    }

    setLobbyState("joining");

    collaboration.joinBoard(
      id,
      name,
      (boardState) => {
        setChatMessages(boardState.messages ?? []);
        setChatMembers(boardState.users.map(user => ({ ...user, online: user.userId === boardState.userId })));
        initializeBoard({
          boardState,
          document,
          editor,
          setBoardId,
          setLobbyState,
          nextLobbyState: "connected",
          requestRender,
        });
      }
    );
  };

  const handleStart = () => {
    setLobbyState("connected");

    // collaboration.startBoard(boardId);
  };

  const focusAiProposal = (proposal: AiProposal, force = false) => {
    const region = getAiChangeRegion(proposal, document.objectsRef.current);
    if (!region) return;
    if (!force && isAiRegionVisible(region, transformRef.current, viewportRef.current)) return;
    aiOriginalCameraRef.current ??= { ...transformRef.current };
    transformRef.current = fitCameraToAiRegion(region, viewportRef.current);
    requestRender();
  };

  const handleAiPrompt = async (instruction: string) => {
    setAiError("");
    setAiBusy(true);
    setAiMessages(previous => [...previous, {
      id: crypto.randomUUID(), role: "user", text: instruction, createdAt: new Date().toISOString(),
    }]);

    try {
      const camera = transformRef.current;
      const visibleViewport = {
        ...screenToWorld({ x: 0, y: 0 }, camera),
        width: viewportRef.current.width / camera.scale,
        height: viewportRef.current.height / camera.scale,
      };
      const selectedIds = selectedObjectIdsRef.current.length
        ? selectedObjectIdsRef.current
        : selectedObjectIdRef.current ? [selectedObjectIdRef.current] : [];
      const selectedObjects = document.objectsRef.current.filter(object => selectedIds.includes(object.id));
      const viewport = planAiRegion(visibleViewport, selectedObjects, instruction);

      const proposal = await new Promise<AiProposal>((resolve, reject) => {
        if (!socket.connected) {
          reject(new Error("Disconnected from the board"));
          return;
        }
        socket.timeout(60_000).emit("board-ai-propose", {
          boardId, instruction, selectedIds, viewport,
        }, (error: Error | null, result: AiProposal | { error: string; requestId?: string }) => {
          if (error) reject(error);
          else if (!result) reject(new Error("AI did not return a proposal"));
          else if ("error" in result) reject(new Error(result.requestId
            ? `${result.error} Reference: ${result.requestId}` : result.error));
          else if (!result?.commands) reject(new Error("AI did not return a proposal"));
          else resolve(result);
        });
      });
      if (!isAiProposalFresh(proposal, document.objectsRef.current)) {
        throw new Error("The selected objects changed while AI was working. Please try again.");
      }
      aiProposalRef.current = proposal;
      aiApplyIdRef.current = crypto.randomUUID();
      setAiProposal(proposal);
      focusAiProposal(proposal);
      setAiMessages(previous => [...previous, {
        id: crypto.randomUUID(), role: "assistant",
        text: `${proposal.summary}\n${describeAiChanges(proposal)}`,
        createdAt: new Date().toISOString(),
      }]);
      requestRender();
      return true;
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "Could not generate a preview. Please try again.");
      return false;
    } finally {
      setAiBusy(false);
    }
  };

  const rejectAiProposal = () => {
    if (aiApplyingRef.current) return;
    aiProposalRef.current = null;
    aiApplyIdRef.current = null;
    setAiProposal(null);
    setAiError("");
    if (aiOriginalCameraRef.current) transformRef.current = aiOriginalCameraRef.current;
    aiOriginalCameraRef.current = null;
    requestRender();
  };

  const acceptAiProposal = async () => {
    const proposal = aiProposalRef.current;
    if (!proposal || aiApplyingRef.current) return;
    if (!isAiProposalFresh(proposal, document.objectsRef.current)) {
      rejectAiProposal();
      setAiError("The selected objects changed. Generate a new preview before applying.");
      return;
    }
    aiApplyingRef.current = true;
    setAiBusy(true);
    try {
      const commands = prepareAiCommands(document.objectsRef.current, proposal.commands);
      const batchId = aiApplyIdRef.current ?? crypto.randomUUID();
      aiApplyIdRef.current = batchId;
      const result = await new Promise<{ ok: boolean; error?: string; objects?: BoardObject[] }>((resolve, reject) => {
        socket.timeout(10_000).emit("board-ai-apply", {
          boardId, batchId, commands, sourceObjects: proposal.sourceObjects,
        }, (error: Error | null, response: { ok: boolean; error?: string; objects?: BoardObject[] }) => {
          if (error) reject(error);
          else resolve(response);
        });
      });
      if (!result?.ok) throw new Error(result?.error ?? "Could not apply the preview.");
      aiProposalRef.current = null;
      setAiProposal(null);
      if (!appliedAiBatchIdsRef.current.has(batchId)) {
        try {
          editor.executeBatch(commands, { broadcast: false });
        } catch (error) {
          if (!result.objects) throw error;
          document.objectsRef.current = result.objects;
          editor.resetHistory();
          setDocumentRevision(previous => previous + 1);
        }
        appliedAiBatchIdsRef.current.add(batchId);
      }
      aiApplyIdRef.current = null;
      aiOriginalCameraRef.current = null;
      requestRender();
    } catch (error) {
      if (aiApplyIdRef.current && appliedAiBatchIdsRef.current.has(aiApplyIdRef.current)) {
        aiProposalRef.current = null;
        setAiProposal(null);
        aiApplyIdRef.current = null;
        aiOriginalCameraRef.current = null;
        setAiError("");
      } else {
        setAiError(error instanceof Error ? error.message : "Could not apply the preview.");
      }
    } finally {
      aiApplyingRef.current = false;
      setAiBusy(false);
    }
  };

  useEffect(() => {
    const proposal = aiProposalRef.current;
    if (proposal && !isAiProposalFresh(proposal, document.objectsRef.current)) {
      aiProposalRef.current = null;
      setAiProposal(null);
      setAiError("The board changed. Generate a new preview before applying.");
      if (aiOriginalCameraRef.current) transformRef.current = aiOriginalCameraRef.current;
      aiOriginalCameraRef.current = null;
      requestRender();
    }
  }, [documentRevision]);



  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      // Ignore shortcuts while lobby modal is open
      if (lobbyState !== "connected") {
        return;
      }

      if (isEditableEventTarget(event.target)) {
        return;
      }

      if (event.key === "Escape" && chatOpen) {
        setChatOpen(false);
        return;
      }

      if (event.key === "Enter" && !event.repeat && !event.ctrlKey &&
          !event.altKey && !event.metaKey &&
          !(event.target as Element | null)?.closest?.("button, a, [role='button'], [role='tab']")) {
        setChatOpen(previous => !previous);
        return;
      }

      const strokeSetting = event.key === "Alt"
        ? "continuousDraw"
        : event.code === "Space" || event.key === " "
          ? "smoothing"
          : null;
      if (strokeSetting && !event.repeat && !event.ctrlKey && !event.metaKey &&
          !(strokeSetting === "smoothing" && event.altKey)) {
        if (tool === "stroke") {
          event.preventDefault();
          const enabled = !objectSettings[strokeSetting];
          setObjectSettings(previous => ({ ...previous, [strokeSetting]: enabled }));
          const interaction = interactionRef.current;
          if (interaction.type === "drawing" && interaction.preview.type === "stroke") {
            interaction.preview[strokeSetting] = enabled;
          }
          return;
        }

        if (tool === "select") {
          const selected = editor.getSelectedObject();
          if (selected?.type === "stroke") {
            event.preventDefault();
            editor.execute({
              type: "updateBoardObject",
              boardObjectId: selected.id,
              updates: strokeSetting === "smoothing"
                ? { smoothing: !selected.smoothing }
                : { continuousDraw: !selected.continuousDraw },
            });
            return;
          }
        }
      }

      if (
        event.ctrlKey ||
        event.altKey ||
        event.metaKey
      ) {
        return;
      }

      if (!/^[0-9]$/.test(event.key)) {
        return;
      }

      const index =
        event.key === "0"
          ? 9
          : Number(event.key) - 1;

      // -------------------------
      // Shape menu
      // -------------------------

      if (showShapeMenu) {
        const shape = SHAPE_MENU_TOOLS[index];

        if (!shape) {
          return;
        }

        setTool(shape);
        setObjectType(shape);
        setShowShapeMenu(false);
        setShowShapeSettings(true);

        return;
      }

      // -------------------------
      // Drawing menu
      // -------------------------

      if (showDrawingMenu) {
        const drawingTool = DRAWING_MENU_TOOLS[index];

        if (!drawingTool) {
          return;
        }

        selectDrawingTool(drawingTool);
        return;
      }
      // -------------------------
      // Bottom toolbar
      // -------------------------

      switch (event.key) {
        case "1":
          selectTool("pan");
          break;

        case "2":
          selectTool("select");
          break;

        case "3":
          openDrawingMenu();
          break;

        case "4":
          openShapeMenu();
          break;
      }
    };

    window.addEventListener("keydown", handleShortcut);

    return () => {
      window.removeEventListener("keydown", handleShortcut);
    };
  }, [
    lobbyState,
    showDrawingMenu,
    showShapeMenu,
    showShapeSettings,
    tool,
    editor,
    interactionRef,
    objectSettings.continuousDraw,
    objectSettings.smoothing,
    chatOpen,
  ]);


  const selectBackgroundMode = (mode: BoardBackgroundMode) => {
    backgroundAnimationRef.current.pause();
    backgroundModeRef.current = mode;
    setBackgroundMode(mode);
    try { window.localStorage.setItem(BACKGROUND_STORAGE_KEY, mode); } catch { /* Browser storage may be disabled. */ }
    requestRender();
  };

  const selectGridMode = (mode: GridMode) => {
    gridModeRef.current = mode;
    setGridMode(mode);
    try { window.localStorage.setItem(GRID_STORAGE_KEY, mode); } catch { /* Browser storage may be disabled. */ }
    requestRender();
  };

  const uploadBoardImage = async (file: File) => {
    setImageError('');
    if (file.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type)) {
      setImageError('Choose a PNG, JPEG, GIF, or WebP image up to 5 MB.');
      return;
    }
    setImageUploading(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read the image'));
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
        reader.readAsDataURL(file);
      });
      const center = screenToWorld({ x: viewportRef.current.width / 2,
        y: viewportRef.current.height / 2 }, transformRef.current);
      const result = await new Promise<{ ok: boolean; error?: string }>((resolve, reject) => {
        socket.timeout(45_000).emit('board-image-upload', {
          boardId, base64, x: center.x, y: center.y,
          viewportWidth: viewportRef.current.width,
          viewportHeight: viewportRef.current.height,
          zoom: transformRef.current.scale,
        },
          (error: Error | null, response: { ok: boolean; error?: string }) => {
            if (error) reject(error);
            else resolve(response);
          });
      });
      if (!result?.ok) throw new Error(result?.error ?? 'Image upload failed');
    } catch (error) {
      setImageError(error instanceof Error ? error.message : 'Image upload failed');
    } finally {
      setImageUploading(false);
    }
  };

  return (
    <div className='whiteboard-page' style={{ backgroundColor: BOARD_BACKGROUND_COLORS[backgroundMode].canvas }}>
      <canvas
        ref={(canvas) => {
          canvasRef.current = canvas
          bindCanvas(canvas)
        }}
        className="whiteboard-canvas"
        style={{ backgroundColor: BOARD_BACKGROUND_COLORS[backgroundMode].canvas }}
      />

      <RemoteCursors
        remotePresence={remotePresence.current}
        users={document.usersRef.current}
        camera={transformRef.current}
      />

      <BoardLobbyModal
        state={lobbyState}
        boardId={boardId}
        onBoardIdChange={setBoardId}
        username={username}
        onUsernameChange={setUsername}
        onCreate={handleCreate}
        onJoin={handleJoin}
        onStart={handleStart}
      />
      {/* <ObjectPanel /> */}

      {showDrawingMenu && (
        <DrawingMenu
          onSelectTool={selectDrawingTool}
          showShortcuts={true}
        />
      )}

      {showShapeMenu && (
        <ShapeMenu
          onSelectShape={(tool) => {
            setTool(tool);
            setObjectType(tool);
            setShowShapeMenu(false);
            setShowShapeSettings(true);
          }}
          showShortcuts={true}
        />
      )}

      {showShapeSettings && activeObjectProperties && (
        <ObjectSettings
          properties={activeObjectProperties}
          values={COLOR_SHAPE_TOOLS.has(tool) ? creationStyle : objectSettings}
          onChange={handleObjectSettingChange}
        />
      )}

      <ToolShortcuts
        editor={editor}
        tool={tool}
        hasSelection={selectedObjectId !== null}
        openMenu={showShapeMenu ? "shape" : showDrawingMenu ? "drawing" : null}
        resizeObjectType={resizeObjectType}
        selectedStroke={editor.getSelectedObject()?.type === "stroke"}
      />

      <BottomToolbar
        tool={tool}
        setTool={selectTool}
        onShapeClick={openShapeMenu}
        onDrawingClick={openDrawingMenu}
        showDrawingMenu={showDrawingMenu}
        showShapeMenu={showShapeMenu}
        showShortcuts={
          !showDrawingMenu &&
          !showShapeMenu
        }
      />
      {lobbyState === 'connected' && <>
        <input ref={imageInputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp"
          hidden onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void uploadBoardImage(file);
          }} />
        <button type="button" className="board-image-upload-button" disabled={imageUploading}
          onClick={() => imageInputRef.current?.click()}>
          {imageUploading ? 'Uploading image…' : '＋ Image'}
        </button>
        {imageError && <div className="board-image-upload-error" role="alert">{imageError}</div>}
      </>}
      {lobbyState === "connected" && (
        <ChatPanel
          open={chatOpen}
          onOpen={() => setChatOpen(true)}
          onClose={() => setChatOpen(false)}
          messages={chatMessages}
          aiMessages={aiMessages}
          proposal={aiProposal}
          aiBusy={aiBusy}
          aiError={aiError}
          onAiPrompt={handleAiPrompt}
          onFocusProposal={() => { if (aiProposalRef.current) focusAiProposal(aiProposalRef.current, true); }}
          onAcceptProposal={acceptAiProposal}
          onRejectProposal={rejectAiProposal}
          members={chatMembers}
          currentUserId={getCurrentUser()?.userId}
          onSend={text => new Promise<void>((resolve, reject) => {
            if (!socket.connected) {
              reject(new Error("Disconnected from the board"));
              return;
            }
            socket.timeout(5000).emit("board-chat-send", { boardId, text },
              (error: Error | null, response: { ok?: boolean }) => {
                if (error || !response?.ok) reject(error ?? new Error("Message was not sent"));
                else resolve();
              });
          })}
        />
      )}
      {selectedObjectId && (
        <ObjectInspector
          objects={document.objectsRef.current}
          selectedObjectId={selectedObjectId}
          interactionRef={interactionRef}
          previewRefreshRef={inspectorRefreshRef}
          editor={editor}
        />

      )}

      {boardInfo && lobbyState === "connected" && (
        <div className="board-view-overlay">
          <div className="board-view-title">Board Info</div>
          <div>x: {mouseWorld?.x.toFixed(2) ?? "—"}</div>
          <div>y: {mouseWorld?.y.toFixed(2) ?? "—"}</div>
          <div className="board-view-id-row">
            <span>Board ID: {boardId || "none"}</span>

            {boardId && (
              <button
                className="board-view-copy-button"
                onClick={() => navigator.clipboard.writeText(boardId)}
                title="Copy Board ID"
                type="button"
              >
                ⧉
              </button>
            )}
          </div>
          <div className="board-view-mode-row" role="group" aria-label="Board background">
            <span>Background</span>
            <div className="board-view-mode-buttons">
              {BACKGROUND_MODES.map(mode => (
                <button key={mode} type="button" className="board-view-mode-button"
                  style={{ backgroundColor: BOARD_BACKGROUND_COLORS[mode].canvas, backgroundImage: backgroundThumbnail(mode) }}
                  aria-label={`${BOARD_BACKGROUND_COLORS[mode].label} background`}
                  title={`${BOARD_BACKGROUND_COLORS[mode].label} mode`}
                  aria-pressed={backgroundMode === mode}
                  onClick={() => selectBackgroundMode(mode)} />
              ))}
            </div>
          </div>
          <div className="board-view-mode-row" role="group" aria-label="Board grid">
            <span>Grid</span>
            <div className="board-view-mode-buttons">
              {GRID_MODES.map(mode => (
                <button key={mode} type="button" className="board-view-mode-button board-view-grid-button"
                  aria-label={`${mode === "none" ? "No" : mode === "full" ? "Full" : "Partial"} grid`}
                  title={`${mode === "none" ? "No" : mode === "full" ? "Full" : "Partial"} grid`}
                  aria-pressed={gridMode === mode}
                  onClick={() => selectGridMode(mode)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    {mode === "full" && <path d="M6 0v24M12 0v24M18 0v24M0 6h24M0 12h24M0 18h24" />}
                    {mode === "partial" && <path d="M4 6h4M6 4v4M10 6h4M12 4v4M16 6h4M18 4v4M4 12h4M6 10v4M10 12h4M12 10v4M16 12h4M18 10v4M4 18h4M6 16v4M10 18h4M12 16v4M16 18h4M18 16v4" />}
                    {mode === "none" && <path d="M6 0v24M12 0v24M18 0v24M0 6h24M0 12h24M0 18h24M2 22 22 2" />}
                  </svg>
                </button>
              ))}
            </div>
          </div>
        </div>

      )}

    </div>
  )
}

export default Whiteboard
