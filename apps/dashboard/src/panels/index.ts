import { registerBuiltinPanels } from "./builtin";

let registered = false;

/** Register every panel once. Extension panels (e.g. Chat) add their register call here. */
export function registerPanels(): void {
  if (registered) return;
  registered = true;
  registerBuiltinPanels();
}

export * from "./registry";
