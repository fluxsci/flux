import { writable } from "svelte/store";
import { DEFAULT_PENCIL_STYLE, type PencilStyle } from "./pencil";

// Drawing preferences belong to the tool, never to the selection or the file.
export const pencilStyle = writable<PencilStyle>({ ...DEFAULT_PENCIL_STYLE });
export const pencilMenuOpen = writable(false);

export const pencilSession = { selecting: false, drawing: false };

export function isPencilSelectKey(e: KeyboardEvent): boolean {
  return e.code === "KeyE" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
}
