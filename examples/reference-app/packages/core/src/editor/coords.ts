import type { NodeRect, PrototypeNode } from "../schema/prototype.js";

export interface Point {
  x: number;
  y: number;
}

export interface ViewportTransform {
  scale: number;
  panX: number;
  panY: number;
}

export type ResizeHandle = "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w";

export interface MinSize {
  width: number;
  height: number;
}

const DEFAULT_MIN_SIZE: MinSize = { width: 24, height: 24 };

function assertValidScale(scale: number): void {
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new RangeError(`Scale must be a positive finite number, got ${scale}`);
  }
}

/**
 * Converts browser client coordinates (e.g. PointerEvent.clientX/Y)
 * into canvas coordinates under `transform: translate(panX, panY) scale(scale)`.
 */
export function clientToCanvas(
  clientPoint: Point,
  containerOrigin: Point,
  transform: ViewportTransform,
): Point {
  assertValidScale(transform.scale);
  return {
    x: (clientPoint.x - containerOrigin.x - transform.panX) / transform.scale,
    y: (clientPoint.y - containerOrigin.y - transform.panY) / transform.scale,
  };
}

/**
 * Converts canvas coordinates back to browser client coordinates.
 */
export function canvasToClient(
  canvasPoint: Point,
  containerOrigin: Point,
  transform: ViewportTransform,
): Point {
  assertValidScale(transform.scale);
  return {
    x: canvasPoint.x * transform.scale + transform.panX + containerOrigin.x,
    y: canvasPoint.y * transform.scale + transform.panY + containerOrigin.y,
  };
}

/**
 * Converts a pointer movement delta in screen pixels to canvas units under the active CSS scale.
 */
export function scaleDeltaToCanvas(deltaClient: Point, scale: number): Point {
  assertValidScale(scale);
  return {
    x: deltaClient.x / scale,
    y: deltaClient.y / scale,
  };
}

/**
 * Computes a resized NodeRect from an initial rect, a resize handle, and a canvas-space delta.
 */
export function computeResizedRect(
  startRect: NodeRect,
  handle: ResizeHandle,
  deltaCanvas: Point,
  minSize: MinSize = DEFAULT_MIN_SIZE,
): NodeRect {
  let { x, y, width, height } = startRect;

  if (handle.includes("e")) {
    width = Math.max(minSize.width, startRect.width + deltaCanvas.x);
  }
  if (handle.includes("s")) {
    height = Math.max(minSize.height, startRect.height + deltaCanvas.y);
  }
  if (handle.includes("w")) {
    const nextWidth = Math.max(minSize.width, startRect.width - deltaCanvas.x);
    x = startRect.x + (startRect.width - nextWidth);
    width = nextWidth;
  }
  if (handle.includes("n")) {
    const nextHeight = Math.max(
      minSize.height,
      startRect.height - deltaCanvas.y,
    );
    y = startRect.y + (startRect.height - nextHeight);
    height = nextHeight;
  }

  return {
    x: Math.round(x * 100) / 100,
    y: Math.round(y * 100) / 100,
    width: Math.round(width * 100) / 100,
    height: Math.round(height * 100) / 100,
  };
}

/**
 * Returns the top-most node (by zIndex, then document order) containing the given canvas point.
 */
export function hitTestNode(
  canvasPoint: Point,
  nodes: readonly PrototypeNode[],
): PrototypeNode | null {
  const ordered = [...nodes].sort((a, b) => a.zIndex - b.zIndex);
  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    const node = ordered[i];
    if (!node) continue;
    const { x, y, width, height } = node.rect;
    if (
      canvasPoint.x >= x &&
      canvasPoint.x <= x + width &&
      canvasPoint.y >= y &&
      canvasPoint.y <= y + height
    ) {
      return node;
    }
  }
  return null;
}
