import { describe, expect, it } from "vitest";
import {
  canRedo,
  canUndo,
  canvasToClient,
  clientToCanvas,
  computeResizedRect,
  createHistory,
  hitTestNode,
  pushHistory,
  redoHistory,
  scaleDeltaToCanvas,
  undoHistory,
} from "../editor/index.js";
import type { PrototypeNode } from "../schema/prototype.js";

describe("Editor scale coordinate conversion", () => {
  it.each([0.5, 0.75, 1, 1.5, 2])(
    "round-trips client <-> canvas coordinates accurately at scale=%s",
    (scale) => {
      const origin = { x: 120, y: 80 };
      const transform = { scale, panX: 40, panY: -20 };
      const canvasPoint = { x: 260, y: 140 };

      const clientPoint = canvasToClient(canvasPoint, origin, transform);
      const backToCanvas = clientToCanvas(clientPoint, origin, transform);

      expect(backToCanvas.x).toBeCloseTo(canvasPoint.x, 6);
      expect(backToCanvas.y).toBeCloseTo(canvasPoint.y, 6);
    },
  );

  it("converts screen drag deltas under non-100% scale", () => {
    expect(scaleDeltaToCanvas({ x: 50, y: -30 }, 0.5)).toEqual({
      x: 100,
      y: -60,
    });
    expect(scaleDeltaToCanvas({ x: 75, y: 45 }, 1.5)).toEqual({
      x: 50,
      y: 30,
    });
    expect(() => scaleDeltaToCanvas({ x: 10, y: 10 }, 0)).toThrow(RangeError);
    expect(() => scaleDeltaToCanvas({ x: 10, y: 10 }, -1)).toThrow(RangeError);
  });

  it("computes resized rects across handles with minimum size clamping", () => {
    const start = { x: 100, y: 100, width: 120, height: 80 };

    expect(computeResizedRect(start, "se", { x: 40, y: 20 })).toEqual({
      x: 100,
      y: 100,
      width: 160,
      height: 100,
    });

    expect(computeResizedRect(start, "nw", { x: 20, y: 10 })).toEqual({
      x: 120,
      y: 110,
      width: 100,
      height: 70,
    });

    // Clamps to min 24x24 when shrunk past minimum
    expect(computeResizedRect(start, "nw", { x: 500, y: 500 })).toEqual({
      x: 196,
      y: 156,
      width: 24,
      height: 24,
    });
  });

  it("hit-tests overlapping nodes by highest zIndex", () => {
    const nodes: PrototypeNode[] = [
      {
        id: "back",
        type: "box",
        rect: { x: 0, y: 0, width: 200, height: 200 },
        zIndex: 1,
        locked: false,
      },
      {
        id: "front",
        type: "text",
        rect: { x: 50, y: 50, width: 100, height: 100 },
        zIndex: 5,
        locked: false,
      },
    ];

    expect(hitTestNode({ x: 75, y: 75 }, nodes)?.id).toBe("front");
    expect(hitTestNode({ x: 10, y: 10 }, nodes)?.id).toBe("back");
    expect(hitTestNode({ x: 250, y: 250 }, nodes)).toBeNull();
  });
});

describe("Editor undo/redo history engine", () => {
  it("pushes, undoes, redoes, and clears future on new branch", () => {
    let h = createHistory("v0");
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);

    h = pushHistory(h, "v1");
    h = pushHistory(h, "v2");
    expect(h.present).toBe("v2");
    expect(canUndo(h)).toBe(true);
    expect(canRedo(h)).toBe(false);

    h = undoHistory(h);
    expect(h.present).toBe("v1");
    expect(canRedo(h)).toBe(true);

    h = redoHistory(h);
    expect(h.present).toBe("v2");

    // Undo and push new branch -> future must be cleared
    h = undoHistory(h);
    h = pushHistory(h, "v2-alt");
    expect(h.present).toBe("v2-alt");
    expect(canRedo(h)).toBe(false);
    expect(h.past).toEqual(["v0", "v1"]);
  });

  it("enforces maxSize limit and ignores no-op pushes", () => {
    let h = createHistory(0, 2);
    h = pushHistory(h, 0);
    expect(h.past).toEqual([]);

    h = pushHistory(h, 1);
    h = pushHistory(h, 2);
    h = pushHistory(h, 3);
    expect(h.present).toBe(3);
    expect(h.past).toEqual([1, 2]);
  });
});
