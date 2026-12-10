import React, { useCallback, useEffect, useRef, useState } from "react";
import type {
  NodeRect,
  PrototypeDocument,
  PrototypeNode,
} from "../schema/prototype.js";
import { buildSandboxedSrcDoc } from "../sanitizer/htmlSanitizer.js";
import {
  computeResizedRect,
  scaleDeltaToCanvas,
  type ResizeHandle,
} from "./coords.js";
import {
  canRedo,
  canUndo,
  createHistory,
  pushHistory,
  redoHistory,
  undoHistory,
  type HistoryState,
} from "./history.js";

export interface PrototypeEditorProps {
  initialDocument: PrototypeDocument;
  /** Zoom scale factor (e.g. 0.5, 1, 1.5). Defaults to 1. */
  scale?: number;
  onChange?: (doc: PrototypeDocument) => void;
  readOnly?: boolean;
  className?: string;
}

interface ActiveInteraction {
  mode: "drag" | "resize";
  nodeId: string;
  handle?: ResizeHandle;
  startClientX: number;
  startClientY: number;
  startRect: NodeRect;
  currentRect: NodeRect;
}

const RESIZE_HANDLES: readonly ResizeHandle[] = ["nw", "ne", "sw", "se"];

const HANDLE_POSITIONS: Record<ResizeHandle, React.CSSProperties> = {
  nw: { top: -6, left: -6, cursor: "nwse-resize" },
  ne: { top: -6, right: -6, cursor: "nesw-resize" },
  sw: { bottom: -6, left: -6, cursor: "nesw-resize" },
  se: { bottom: -6, right: -6, cursor: "nwse-resize" },
  n: { top: -6, left: "50%", cursor: "ns-resize" },
  s: { bottom: -6, left: "50%", cursor: "ns-resize" },
  e: { top: "50%", right: -6, cursor: "ew-resize" },
  w: { top: "50%", left: -6, cursor: "ew-resize" },
};

function clampScale(value: number): number {
  return Math.round(Math.min(3, Math.max(0.25, value)) * 100) / 100;
}

function rectsEqual(a: NodeRect, b: NodeRect): boolean {
  return (
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
  );
}

export function PrototypeEditor({
  initialDocument,
  scale: controlledScale,
  onChange,
  readOnly = false,
  className,
}: PrototypeEditorProps): React.ReactElement {
  const [history, setHistory] = useState<HistoryState<PrototypeDocument>>(() =>
    createHistory(initialDocument),
  );
  const historyRef = useRef<HistoryState<PrototypeDocument>>(history);
  historyRef.current = history;
  const [internalScale, setInternalScale] = useState<number>(
    controlledScale ?? 1,
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    initialDocument.nodes[0]?.id ?? null,
  );
  const [isComposing, setIsComposing] = useState<boolean>(false);
  const composingRef = useRef<boolean>(false);
  const [draftTexts, setDraftTexts] = useState<Record<string, string>>({});
  const [interaction, setInteraction] = useState<ActiveInteraction | null>(
    null,
  );
  const interactionRef = useRef<ActiveInteraction | null>(null);

  const activeScale =
    controlledScale !== undefined ? controlledScale : internalScale;
  const doc = history.present;

  // Reset editor state when initialDocument identity changes (e.g. switching project/tenant)
  const initialDocIdRef = useRef(initialDocument.id);
  useEffect(() => {
    if (initialDocIdRef.current !== initialDocument.id) {
      initialDocIdRef.current = initialDocument.id;
      const nextHistory = createHistory(initialDocument);
      historyRef.current = nextHistory;
      setHistory(nextHistory);
      setSelectedNodeId(initialDocument.nodes[0]?.id ?? null);
      setDraftTexts({});
      setInteraction(null);
      interactionRef.current = null;
    }
  }, [initialDocument]);

  useEffect(() => {
    if (controlledScale !== undefined) {
      setInternalScale(controlledScale);
    }
  }, [controlledScale]);

  const commitDocument = useCallback(
    (nextDoc: PrototypeDocument) => {
      const nextHistory = pushHistory(historyRef.current, nextDoc);
      historyRef.current = nextHistory;
      setHistory(nextHistory);
      onChange?.(nextDoc);
    },
    [onChange],
  );

  const handleUndo = useCallback(() => {
    if (readOnly || composingRef.current) return;
    const prev = historyRef.current;
    if (!canUndo(prev)) return;
    const next = undoHistory(prev);
    historyRef.current = next;
    setHistory(next);
    setDraftTexts({});
    onChange?.(next.present);
  }, [onChange, readOnly]);

  const handleRedo = useCallback(() => {
    if (readOnly || composingRef.current) return;
    const prev = historyRef.current;
    if (!canRedo(prev)) return;
    const next = redoHistory(prev);
    historyRef.current = next;
    setHistory(next);
    setDraftTexts({});
    onChange?.(next.present);
  }, [onChange, readOnly]);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (readOnly || composingRef.current) return;
      const isMod = event.metaKey || event.ctrlKey;
      if (!isMod) return;

      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        handleUndo();
      } else if ((key === "z" && event.shiftKey) || key === "y") {
        event.preventDefault();
        handleRedo();
      }
    },
    [handleRedo, handleUndo, readOnly],
  );

  const commitNodeText = useCallback(
    (nodeId: string, nextText: string) => {
      const currentNode = doc.nodes.find((n) => n.id === nodeId);
      if (!currentNode || currentNode.text === nextText) return;
      const nextDoc: PrototypeDocument = {
        ...doc,
        updatedAt: new Date().toISOString(),
        nodes: doc.nodes.map((node) =>
          node.id === nodeId ? { ...node, text: nextText } : node,
        ),
      };
      commitDocument(nextDoc);
    },
    [commitDocument, doc],
  );

  const commitNodeRect = useCallback(
    (nodeId: string, nextRect: NodeRect) => {
      const prev = historyRef.current;
      const currentDoc = prev.present;
      const target = currentDoc.nodes.find((n) => n.id === nodeId);
      if (!target || rectsEqual(target.rect, nextRect)) {
        return;
      }
      const nextDoc: PrototypeDocument = {
        ...currentDoc,
        updatedAt: new Date().toISOString(),
        nodes: currentDoc.nodes.map((node) =>
          node.id === nodeId ? { ...node, rect: nextRect } : node,
        ),
      };
      const nextHistory = pushHistory(prev, nextDoc);
      historyRef.current = nextHistory;
      setHistory(nextHistory);
      onChange?.(nextDoc);
    },
    [onChange],
  );

  useEffect(() => {
    if (!interaction) return;

    const handlePointerMove = (event: PointerEvent) => {
      const current = interactionRef.current;
      if (!current) return;

      const deltaCanvas = scaleDeltaToCanvas(
        {
          x: event.clientX - current.startClientX,
          y: event.clientY - current.startClientY,
        },
        activeScale,
      );

      let nextRect: NodeRect;
      if (current.mode === "drag") {
        nextRect = {
          ...current.startRect,
          x: Math.round((current.startRect.x + deltaCanvas.x) * 100) / 100,
          y: Math.round((current.startRect.y + deltaCanvas.y) * 100) / 100,
        };
      } else {
        nextRect = computeResizedRect(
          current.startRect,
          current.handle ?? "se",
          deltaCanvas,
        );
      }

      const updated: ActiveInteraction = {
        ...current,
        currentRect: nextRect,
      };
      interactionRef.current = updated;
      setInteraction(updated);
    };

    const handlePointerUp = () => {
      const current = interactionRef.current;
      interactionRef.current = null;
      setInteraction(null);
      if (current && !rectsEqual(current.startRect, current.currentRect)) {
        commitNodeRect(current.nodeId, current.currentRect);
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [activeScale, commitNodeRect, interaction !== null]);

  const startDrag = useCallback(
    (node: PrototypeNode, event: React.PointerEvent<HTMLDivElement>) => {
      if (readOnly || node.locked) return;
      const tagName = (event.target as HTMLElement | null)?.tagName;
      if (
        tagName === "INPUT" ||
        tagName === "TEXTAREA" ||
        tagName === "BUTTON"
      ) {
        setSelectedNodeId(node.id);
        return;
      }
      event.preventDefault();
      setSelectedNodeId(node.id);
      const next: ActiveInteraction = {
        mode: "drag",
        nodeId: node.id,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startRect: node.rect,
        currentRect: node.rect,
      };
      interactionRef.current = next;
      setInteraction(next);
    },
    [readOnly],
  );

  const startResize = useCallback(
    (
      node: PrototypeNode,
      handle: ResizeHandle,
      event: React.PointerEvent<HTMLButtonElement>,
    ) => {
      if (readOnly || node.locked) return;
      event.preventDefault();
      event.stopPropagation();
      setSelectedNodeId(node.id);
      const next: ActiveInteraction = {
        mode: "resize",
        nodeId: node.id,
        handle,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startRect: node.rect,
        currentRect: node.rect,
      };
      interactionRef.current = next;
      setInteraction(next);
    },
    [readOnly],
  );

  const getEffectiveRect = (node: PrototypeNode): NodeRect => {
    if (interaction && interaction.nodeId === node.id) {
      return interaction.currentRect;
    }
    return node.rect;
  };

  const selectedNode =
    doc.nodes.find((node) => node.id === selectedNodeId) ?? null;
  const selectedRect = selectedNode ? getEffectiveRect(selectedNode) : null;

  return (
    <div
      data-testid="prototype-editor"
      data-composing={isComposing ? "true" : "false"}
      data-scale={String(activeScale)}
      onKeyDown={handleKeyDown}
      tabIndex={0}
      aria-label={`Prototype editor: ${doc.title}`}
      className={className}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
        outline: "none",
        fontFamily: "system-ui, -apple-system, sans-serif",
        color: "#111827",
      }}
    >
      <div
        data-testid="editor-toolbar"
        role="toolbar"
        aria-label="Editor controls"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "8px 12px",
          backgroundColor: "#f8fafc",
          border: "1px solid #cbd5e1",
          borderRadius: 8,
        }}
      >
        <button
          type="button"
          data-testid="editor-undo"
          onClick={handleUndo}
          disabled={readOnly || !canUndo(history)}
          style={{
            padding: "4px 10px",
            borderRadius: 6,
            border: "1px solid #94a3b8",
            backgroundColor: "#ffffff",
            color: "#0f172a",
            cursor: readOnly || !canUndo(history) ? "not-allowed" : "pointer",
            opacity: readOnly || !canUndo(history) ? 0.5 : 1,
          }}
        >
          Undo
        </button>
        <button
          type="button"
          data-testid="editor-redo"
          onClick={handleRedo}
          disabled={readOnly || !canRedo(history)}
          style={{
            padding: "4px 10px",
            borderRadius: 6,
            border: "1px solid #94a3b8",
            backgroundColor: "#ffffff",
            color: "#0f172a",
            cursor: readOnly || !canRedo(history) ? "not-allowed" : "pointer",
            opacity: readOnly || !canRedo(history) ? 0.5 : 1,
          }}
        >
          Redo
        </button>
        <div style={{ width: 1, height: 20, backgroundColor: "#cbd5e1" }} />
        <button
          type="button"
          data-testid="editor-zoom-out"
          aria-label="Zoom out"
          onClick={() => setInternalScale((s) => clampScale(s - 0.25))}
          disabled={controlledScale !== undefined}
          style={{
            padding: "4px 10px",
            borderRadius: 6,
            border: "1px solid #94a3b8",
            backgroundColor: "#ffffff",
            color: "#0f172a",
          }}
        >
          -
        </button>
        <span
          data-testid="editor-zoom-value"
          style={{ minWidth: 48, textAlign: "center", fontSize: 13 }}
        >
          {Math.round(activeScale * 100)}%
        </span>
        <button
          type="button"
          data-testid="editor-zoom-in"
          aria-label="Zoom in"
          onClick={() => setInternalScale((s) => clampScale(s + 0.25))}
          disabled={controlledScale !== undefined}
          style={{
            padding: "4px 10px",
            borderRadius: 6,
            border: "1px solid #94a3b8",
            backgroundColor: "#ffffff",
            color: "#0f172a",
          }}
        >
          +
        </button>
      </div>

      <div
        data-testid="editor-viewport"
        style={{
          position: "relative",
          overflow: "auto",
          border: "1px solid #cbd5e1",
          borderRadius: 8,
          backgroundColor: "#f1f5f9",
          minHeight: 360,
          padding: 16,
        }}
      >
        <div
          data-testid="editor-stage"
          data-scale={String(activeScale)}
          style={{
            position: "relative",
            width: doc.viewport.width,
            height: doc.viewport.height,
            transform: `scale(${activeScale})`,
            transformOrigin: "top left",
            backgroundColor: "#ffffff",
            boxShadow: "0 1px 4px rgba(15, 23, 42, 0.12)",
            userSelect: interaction ? "none" : "auto",
          }}
        >
          {/* DOM-first content layer */}
          {doc.nodes.map((node) => {
            const rect = getEffectiveRect(node);
            const displayText =
              draftTexts[node.id] !== undefined
                ? draftTexts[node.id]
                : (node.text ?? "");

            return (
              <div
                key={node.id}
                data-testid={`editor-node-${node.id}`}
                data-node-type={node.type}
                data-x={String(rect.x)}
                data-y={String(rect.y)}
                data-width={String(rect.width)}
                data-height={String(rect.height)}
                onPointerDown={(e) => startDrag(node, e)}
                style={{
                  position: "absolute",
                  left: rect.x,
                  top: rect.y,
                  width: rect.width,
                  height: rect.height,
                  zIndex: node.zIndex,
                  boxSizing: "border-box",
                  border: "1px solid #cbd5e1",
                  borderRadius: 4,
                  backgroundColor:
                    node.type === "box" ? "#eff6ff" : "#ffffff",
                  cursor: readOnly || node.locked ? "default" : "move",
                  overflow: "hidden",
                }}
              >
                {node.type === "captured-html" ? (
                  <iframe
                    data-testid={`editor-captured-iframe-${node.id}`}
                    title={node.label ?? `Captured preview ${node.id}`}
                    sandbox=""
                    srcDoc={buildSandboxedSrcDoc(node.html ?? "", node.css)}
                    style={{
                      width: "100%",
                      height: "100%",
                      border: "none",
                      pointerEvents: interaction ? "none" : "auto",
                    }}
                  />
                ) : node.type === "text" ? (
                  <input
                    type="text"
                    data-testid={`editor-node-input-${node.id}`}
                    data-composing={isComposing ? "true" : "false"}
                    aria-label={node.label ?? `Text node ${node.id}`}
                    value={displayText}
                    readOnly={readOnly || node.locked}
                    onFocus={() => setSelectedNodeId(node.id)}
                    onCompositionStart={() => {
                      composingRef.current = true;
                      setIsComposing(true);
                    }}
                    onCompositionEnd={(e) => {
                      composingRef.current = false;
                      setIsComposing(false);
                      const finalValue = e.currentTarget.value;
                      setDraftTexts((prev) => {
                        const next = { ...prev };
                        delete next[node.id];
                        return next;
                      });
                      commitNodeText(node.id, finalValue);
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (composingRef.current) {
                        setDraftTexts((prev) => ({ ...prev, [node.id]: val }));
                      } else {
                        setDraftTexts((prev) => {
                          const next = { ...prev };
                          delete next[node.id];
                          return next;
                        });
                        commitNodeText(node.id, val);
                      }
                    }}
                    style={{
                      width: "100%",
                      height: "100%",
                      border: "none",
                      padding: "6px 8px",
                      boxSizing: "border-box",
                      backgroundColor: "transparent",
                      color: "#0f172a",
                      fontSize: 14,
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: "100%",
                      height: "100%",
                      padding: 8,
                      boxSizing: "border-box",
                      color: "#1e3a8a",
                      fontSize: 13,
                    }}
                  >
                    {node.text ?? node.label ?? node.id}
                  </div>
                )}
              </div>
            );
          })}

          {/* Pointer shield during active drag/resize so iframes never swallow pointermove */}
          {interaction ? (
            <div
              data-testid="editor-pointer-shield"
              style={{
                position: "absolute",
                inset: 0,
                zIndex: 9998,
                cursor: interaction.mode === "drag" ? "move" : "nwse-resize",
              }}
            />
          ) : null}

          {/* Independent SVG/DOM Overlay control layer */}
          <div
            data-testid="editor-overlay"
            style={{
              position: "absolute",
              inset: 0,
              pointerEvents: "none",
              zIndex: 9999,
            }}
          >
            {selectedNode && selectedRect ? (
              <div
                data-testid="editor-selection-box"
                data-selected-node-id={selectedNode.id}
                style={{
                  position: "absolute",
                  left: selectedRect.x,
                  top: selectedRect.y,
                  width: selectedRect.width,
                  height: selectedRect.height,
                  border: "2px solid #2563eb",
                  boxSizing: "border-box",
                  pointerEvents: "none",
                }}
              >
                {!readOnly && !selectedNode.locked
                  ? RESIZE_HANDLES.map((handle) => (
                      <button
                        key={handle}
                        type="button"
                        data-testid={`editor-resize-handle-${handle}`}
                        aria-label={`Resize ${handle}`}
                        onPointerDown={(e) =>
                          startResize(selectedNode, handle, e)
                        }
                        style={{
                          position: "absolute",
                          width: 12,
                          height: 12,
                          padding: 0,
                          border: "2px solid #2563eb",
                          borderRadius: 2,
                          backgroundColor: "#ffffff",
                          pointerEvents: "auto",
                          ...HANDLE_POSITIONS[handle],
                        }}
                      />
                    ))
                  : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
