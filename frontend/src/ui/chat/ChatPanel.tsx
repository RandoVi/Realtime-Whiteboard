import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import type { BoardChatMessage } from "../../types/BoardChatMessage";
import type { BoardMember } from "../../types/BoardMember";
import "./ChatPanel.css";

type ChatTab = "board" | "ai";
type AiMode = "ask" | "build";

type Props = {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  messages: BoardChatMessage[];
  latestAiMessage?: { text: string; createdAt: string };
  members: BoardMember[];
  currentUserId?: string;
  onSend: (text: string) => Promise<void>;
};

export function ChatPanel({ open, onOpen, onClose, messages, latestAiMessage, members, currentUserId, onSend }: Props) {
  const [tab, setTab] = useState<ChatTab>("board");
  const [aiMode, setAiMode] = useState<AiMode>("ask");
  const [size, setSize] = useState({ width: 340, height: 400 });
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [showMembers, setShowMembers] = useState(false);
  const [memberPopupStyle, setMemberPopupStyle] = useState<CSSProperties>({});
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const resizeStart = useRef<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open, tab, aiMode]);

  useEffect(() => {
    if (open && tab === "board" && messagesRef.current) {
      messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
    }
  }, [open, tab, messages.length]);

  const sendMessage = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setSendError("");
    try {
      await onSend(text);
      setDraft(current => current.trim() === text ? "" : current);
    } catch {
      setSendError("Message could not be sent. Please try again.");
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const startResize = (event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const bounds = panelRef.current?.getBoundingClientRect();
    resizeStart.current = {
      x: event.clientX,
      y: event.clientY,
      width: bounds?.width ?? size.width,
      height: bounds?.height ?? size.height,
    };
  };

  const resize = (event: PointerEvent<HTMLButtonElement>) => {
    const start = resizeStart.current;
    if (!start) return;

    const maxWidth = Math.min(420, window.innerWidth - 48);
    const maxHeight = Math.min(520, window.innerHeight - 96);
    setSize({
      width: Math.max(Math.min(300, maxWidth), Math.min(maxWidth, start.width + start.x - event.clientX)),
      height: Math.max(Math.min(300, maxHeight), Math.min(maxHeight, start.height + start.y - event.clientY)),
    });
  };

  const panelStyle = {
    "--chat-width": `${size.width}px`,
    "--chat-height": `${size.height}px`,
  } as CSSProperties;

  const revealMembers = (target: HTMLElement) => {
    const bounds = target.getBoundingClientRect();
    setMemberPopupStyle({
      left: Math.max(12, Math.min(bounds.left, window.innerWidth - 232)),
      ...(bounds.top > window.innerHeight / 2
        ? { bottom: window.innerHeight - bounds.top + 8 }
        : { top: bounds.bottom + 8 }),
    });
    setShowMembers(true);
  };

  const sortedMembers = [...members].sort((a, b) => Number(b.online) - Number(a.online));
  const onlineCount = members.filter(member => member.online).length;
  const latestBoardMessage = messages.at(-1);
  const latestIsAi = latestAiMessage && (!latestBoardMessage ||
    Date.parse(latestAiMessage.createdAt) > Date.parse(latestBoardMessage.createdAt));
  const latestTab: ChatTab = latestIsAi ? "ai" : "board";
  const latestText = latestIsAi ? latestAiMessage.text : latestBoardMessage?.text;

  return (
    <aside ref={panelRef} className={`chat-panel${open ? " chat-panel-open" : ""}`} aria-label="Chat" style={panelStyle}>
      {open && (
        <button
          className="chat-panel-resize-handle"
          type="button"
          aria-label="Resize chat"
          title="Drag to resize chat"
          onPointerDown={startResize}
          onPointerMove={resize}
          onPointerUp={() => { resizeStart.current = null; }}
          onPointerCancel={() => { resizeStart.current = null; }}
        />
      )}
      <div className="chat-panel-heading">
        <div className="chat-panel-members-trigger" onMouseEnter={event => revealMembers(event.currentTarget)} onMouseLeave={() => setShowMembers(false)} onFocus={event => revealMembers(event.currentTarget)} onBlur={() => setShowMembers(false)}>
          <button type="button" className="chat-panel-heading-copy" aria-label="Chat members" aria-describedby={showMembers ? "chat-members-tooltip" : undefined} onClick={event => revealMembers(event.currentTarget)}>
            <img className="chat-panel-logo" src="/logo.svg" alt="" width="30" height="23" />
            <span>Chat</span>
          </button>
        </div>
        <button
          className="chat-panel-toggle"
          type="button"
          aria-label={open ? "Close chat" : "Open chat"}
          aria-expanded={open}
          onClick={open ? onClose : onOpen}
        >
          {open ? "×" : "↗"}
        </button>
      </div>

      {showMembers && createPortal(
        <div id="chat-members-tooltip" className="chat-panel-members-popover" role="tooltip" style={memberPopupStyle}>
          <strong>Board members</strong>
          <span className="chat-panel-members-count">{onlineCount} online · {members.length - onlineCount} offline</span>
          {sortedMembers.length ? (
            <ul>
              {sortedMembers.map(member => (
                <li key={member.userId}>
                  <span className="chat-panel-member-color" style={{ backgroundColor: member.color }} aria-hidden="true" />
                  <span className="chat-panel-member-name">{member.username}</span>
                  <span className={`chat-panel-member-state${member.online ? " chat-panel-member-state-online" : ""}`}>
                    {member.online ? "Online" : "Offline"}
                  </span>
                </li>
              ))}
            </ul>
          ) : <p>No members yet</p>}
        </div>,
        document.body,
      )}

      {open && <div className="chat-panel-tabs" role="tablist" aria-label="Chat type">
        <button
          className={`chat-panel-tab${tab === "board" ? " chat-panel-tab-active" : ""}`}
          type="button"
          role="tab"
          aria-selected={tab === "board"}
          onClick={() => { setTab("board"); onOpen(); }}
        >
          Board Chat
        </button>
        <button
          className={`chat-panel-tab${tab === "ai" ? " chat-panel-tab-active" : ""}`}
          type="button"
          role="tab"
          aria-selected={tab === "ai"}
          onClick={() => { setTab("ai"); onOpen(); }}
        >
          AI Chat
        </button>
      </div>}

      {open ? (
        <div className="chat-panel-content" role="tabpanel">
          {tab === "board" ? (
            messages.length ? (
              <div className="chat-panel-messages" ref={messagesRef} role="log" aria-label="Board messages" aria-live="polite">
                {messages.map(message => (
                  <div className={`chat-panel-message${message.userId === currentUserId ? " chat-panel-message-own" : ""}`} key={message.id} style={{ "--message-color": message.color } as CSSProperties}>
                    <span className="chat-panel-message-author">{message.username}</span>
                    <span className="chat-panel-message-text">{message.text}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="chat-panel-empty">
                <span className="chat-panel-empty-icon" aria-hidden="true">◌</span>
                <strong>Board conversation</strong>
                <p>Messages from this board will appear here.</p>
              </div>
            )
          ) : (
            <div className="chat-panel-empty">
              <span className="chat-panel-empty-icon" aria-hidden="true">✦</span>
              <strong>AI conversation</strong>
              <p>Ask questions or build on this board in one conversation.</p>
            </div>
          )}
          {tab === "ai" && (
            <div className="chat-panel-mode-row">
              <div className="chat-panel-mode-switch" role="group" aria-label="AI mode">
                <button
                  className={`chat-panel-mode${aiMode === "ask" ? " chat-panel-mode-active" : ""}`}
                  type="button"
                  aria-pressed={aiMode === "ask"}
                  title="Conversation only; no board edits"
                  onClick={() => setAiMode("ask")}
                >
                  Ask
                </button>
                <button
                  className={`chat-panel-mode${aiMode === "build" ? " chat-panel-mode-active" : ""}`}
                  type="button"
                  aria-pressed={aiMode === "build"}
                  title="Work with the board JSON"
                  onClick={() => setAiMode("build")}
                >
                  Build
                </button>
              </div>
              <span className="chat-panel-mode-description">
                {aiMode === "ask" ? "Conversation only" : "Board JSON access"}
              </span>
            </div>
          )}
          {tab === "board" && (
            <>
              {sendError && <p className="chat-panel-error" role="alert">{sendError}</p>}
              <form className="chat-panel-composer" onSubmit={event => { event.preventDefault(); void sendMessage(); }}>
                <input
                  ref={inputRef}
                  type="text"
                  aria-label="Board chat message"
                  placeholder="Message the board..."
                  maxLength={1000}
                  value={draft}
                  onChange={event => setDraft(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === "Enter" && !draft.trim()) {
                      event.preventDefault();
                      onClose();
                    }
                  }}
                />
                <button className="chat-panel-send" type="submit" aria-label="Send message" disabled={!draft.trim() || sending}>↑</button>
              </form>
            </>
          )}
        </div>
      ) : (
        latestText && <button
          className={`chat-panel-latest${!latestIsAi ? " chat-panel-latest-colored" : ""}`}
          type="button"
          style={!latestIsAi && latestBoardMessage ? { "--message-color": latestBoardMessage.color } as CSSProperties : undefined}
          onClick={() => { setTab(latestTab); onOpen(); }}
        >
          <strong>{latestIsAi ? "AI" : "Board"}</strong>
          <span>{latestIsAi ? latestText : `${latestBoardMessage?.username}: ${latestText}`}</span>
        </button>
      )}
    </aside>
  );
}
