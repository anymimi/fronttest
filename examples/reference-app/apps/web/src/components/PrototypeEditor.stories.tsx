import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  PROTOTYPE_SCHEMA_VERSION,
  PrototypeEditor,
  type PrototypeDocument,
} from "@front-test/core";
import { expect, fireEvent, userEvent, waitFor, within } from "storybook/test";

function createSampleDocument(): PrototypeDocument {
  return {
    schemaVersion: PROTOTYPE_SCHEMA_VERSION,
    id: "story-doc-1",
    title: "Editor Interaction Spec",
    viewport: { width: 800, height: 480 },
    updatedAt: "2026-12-08T09:00:00.000Z",
    nodes: [
      {
        id: "box-1",
        type: "box",
        label: "Primary Card",
        rect: { x: 40, y: 40, width: 200, height: 100 },
        text: "Draggable Box",
        zIndex: 2,
        locked: false,
      },
      {
        id: "text-1",
        type: "text",
        label: "Heading Input",
        rect: { x: 40, y: 180, width: 260, height: 44 },
        text: "Initial Heading",
        zIndex: 3,
        locked: false,
      },
      {
        id: "iframe-1",
        type: "captured-html",
        label: "Captured Preview",
        rect: { x: 260, y: 40, width: 240, height: 160 },
        html: "<div style='padding:8px;font-family:sans-serif'>Sandboxed Capture</div>",
        zIndex: 1,
        locked: true,
      },
    ],
  };
}

const meta: Meta<typeof PrototypeEditor> = {
  title: "Core/PrototypeEditor",
  component: PrototypeEditor,
  args: {
    initialDocument: createSampleDocument(),
  },
};

export default meta;
type Story = StoryObj<typeof PrototypeEditor>;

/**
 * 1. Chinese IME composition (compositionstart / compositionend)
 * Ensures shortcuts do not fire mid-composition and undo history commits only on compositionend.
 */
export const ChineseImeComposition: Story = {
  args: {
    initialDocument: createSampleDocument(),
    scale: 1,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByTestId(
      "editor-node-input-text-1",
    ) as HTMLInputElement;
    const undoBtn = canvas.getByTestId("editor-undo");

    await userEvent.click(input);
    await expect(undoBtn).toBeDisabled();

    // Start Chinese IME composition
    fireEvent.compositionStart(input, { data: "" });
    await waitFor(() => {
      expect(input).toHaveAttribute("data-composing", "true");
    });

    // Intermediate pinyin input during composition must NOT push to undo history
    fireEvent.change(input, { target: { value: "yuan" } });
    await expect(input).toHaveValue("yuan");
    await expect(undoBtn).toBeDisabled();

    // Pressing Ctrl+Z mid-composition must be ignored
    fireEvent.keyDown(input, { key: "z", ctrlKey: true });
    await expect(input).toHaveValue("yuan");

    // End composition with final Chinese characters
    fireEvent.change(input, { target: { value: "原型設計" } });
    fireEvent.compositionEnd(input, { data: "原型設計" });

    await waitFor(() => {
      expect(input).toHaveAttribute("data-composing", "false");
    });
    await expect(input).toHaveValue("原型設計");
    await expect(undoBtn).toBeEnabled();

    // Undo should revert cleanly in one step back to initial text
    await userEvent.click(undoBtn);
    await expect(input).toHaveValue("Initial Heading");
  },
};

/**
 * 2. Undo / Redo keyboard shortcuts (Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y)
 */
export const UndoRedoShortcuts: Story = {
  args: {
    initialDocument: createSampleDocument(),
    scale: 1,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByTestId(
      "editor-node-input-text-1",
    ) as HTMLInputElement;
    const undoBtn = canvas.getByTestId("editor-undo");
    const redoBtn = canvas.getByTestId("editor-redo");

    await userEvent.click(input);
    fireEvent.change(input, { target: { value: "Updated Heading" } });
    await expect(input).toHaveValue("Updated Heading");
    await expect(undoBtn).toBeEnabled();
    await expect(redoBtn).toBeDisabled();

    // Ctrl+Z -> Undo
    fireEvent.keyDown(input, { key: "z", ctrlKey: true });
    await expect(input).toHaveValue("Initial Heading");
    await expect(redoBtn).toBeEnabled();

    // Ctrl+Shift+Z -> Redo
    fireEvent.keyDown(input, { key: "z", ctrlKey: true, shiftKey: true });
    await expect(input).toHaveValue("Updated Heading");

    // Ctrl+Z then Ctrl+Y -> Redo
    fireEvent.keyDown(input, { key: "z", ctrlKey: true });
    await expect(input).toHaveValue("Initial Heading");
    fireEvent.keyDown(input, { key: "y", ctrlKey: true });
    await expect(input).toHaveValue("Updated Heading");
  },
};

/**
 * 3. Non-100% zoom scale (0.5x) drag & resize hit accuracy (including crossing over sandboxed iframe)
 */
export const ScaledDragAndResizeHit: Story = {
  args: {
    initialDocument: createSampleDocument(),
    scale: 0.5,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const stage = canvas.getByTestId("editor-stage");
    await expect(stage).toHaveAttribute("data-scale", "0.5");

    const boxNode = canvas.getByTestId("editor-node-box-1");
    await expect(boxNode).toHaveAttribute("data-x", "40");
    await expect(boxNode).toHaveAttribute("data-y", "40");

    // Drag box-1 by +50px clientX, +30px clientY at 0.5x scale => +100 logical X, +60 logical Y
    const boxRect = boxNode.getBoundingClientRect();
    const startX = boxRect.left + boxRect.width / 2;
    const startY = boxRect.top + boxRect.height / 2;

    fireEvent.pointerDown(boxNode, {
      clientX: startX,
      clientY: startY,
      pointerId: 1,
    });
    // Pointer shield must appear so crossing over captured-html iframe never drops pointermove
    await expect(canvas.getByTestId("editor-pointer-shield")).toBeVisible();

    fireEvent.pointerMove(window, {
      clientX: startX + 50,
      clientY: startY + 30,
      pointerId: 1,
    });
    fireEvent.pointerUp(window, {
      clientX: startX + 50,
      clientY: startY + 30,
      pointerId: 1,
    });

    await waitFor(() => {
      expect(boxNode).toHaveAttribute("data-x", "140");
      expect(boxNode).toHaveAttribute("data-y", "100");
    });

    // Resize box-1 via SE handle by +40px clientX, +20px clientY at 0.5x scale => +80 width, +40 height
    const seHandle = canvas.getByTestId("editor-resize-handle-se");
    const handleRect = seHandle.getBoundingClientRect();
    const hStartX = handleRect.left + handleRect.width / 2;
    const hStartY = handleRect.top + handleRect.height / 2;

    fireEvent.pointerDown(seHandle, {
      clientX: hStartX,
      clientY: hStartY,
      pointerId: 2,
    });
    fireEvent.pointerMove(window, {
      clientX: hStartX + 40,
      clientY: hStartY + 20,
      pointerId: 2,
    });
    fireEvent.pointerUp(window, {
      clientX: hStartX + 40,
      clientY: hStartY + 20,
      pointerId: 2,
    });

    await waitFor(() => {
      expect(boxNode).toHaveAttribute("data-width", "280");
      expect(boxNode).toHaveAttribute("data-height", "140");
    });
  },
};
