// Pencil borrows the editor's hardware crosshair without changing the user's
// cursor family. The hotspot, centre dot and gap stay registered on contact.
import { drawCursor, type CursorParams, type CursorTone } from "./cursorFamily";

const ink = {
  style: "crosshair", size: 22, stroke: 1.3, gap: 3,
  centre: "dot", hoverDot: true, pressContract: true, dotColor: "#4385be",
  coreColor: "#540053", coreColorDark: "#ff7ce5",
  haloWidth: 0, haloColor: "#ffffff", haloOpacity: 0.92,
} satisfies Partial<CursorParams>;

// Four drawings, built on demand. An explicit URL also keeps cursorPress's
// classic-arrow animation out of this gesture, even under classic settings.
const cache: Partial<Record<CursorTone, string[]>> = {};
export function pencilCursor(tone: CursorTone, pressed = false): string {
  const pair = cache[tone] ??= [];
  return pair[+pressed] ??= drawCursor(pressed ? "cross-press" : "cross", {
    ...ink, coreColor: tone === "light" ? ink.coreColor : ink.coreColorDark,
  }).css;
}
