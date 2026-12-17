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

// A CSS override on .el (or a variable on the host) would restyle the entire
// plot tree every time the user holds or releases temporary Select. Instead
// only the actual hit receives the mark. Capture switches to the host, whose
// own cursor contracts. No move listener or hit test runs during drawing.
function attach(host: HTMLElement): () => void {
  let mark: Animation | undefined;
  function clear() {
    mark?.cancel();
    mark = undefined;
  }
  function pointAt(node: EventTarget | null) {
    clear();
    if (!(node instanceof SVGElement) ||
        !node.closest(".figure-bg, .figure-raster, [data-editor-element-id]") ||
        (node.childElementCount && !(node instanceof SVGTextContentElement))) return;
    const surface = node.closest(".cursor-on-light, .cursor-on-dark");
    const tone = surface?.classList.contains("cursor-on-light") ? "light" : "dark";
    // A static effect overrides the computed cursor without writing to SVG
    // (the live scene may be cloned for a zoom proxy). No timeline or ticks.
    const cursor = pencilCursor(tone);
    mark = new Animation(new KeyframeEffect(node, [{ cursor }, { cursor }], { fill: "both" }), null);
    mark.currentTime = 0;
  }
  const over = (event: PointerEvent) => pointAt(event.target);
  host.addEventListener("pointerover", over, true);
  host.addEventListener("pointerout", clear, true);
  // Keyboard entry with a stationary pointer has no pointerover event.
  if (host.matches(":hover")) {
    const chain = host.querySelectorAll(":hover");
    pointAt(chain[chain.length - 1]);
  }
  return () => {
    host.removeEventListener("pointerover", over, true);
    host.removeEventListener("pointerout", clear, true);
    clear();
  };
}

/** Canvas action. No hover listeners, DOM changes or cursor work outside Pencil. */
export function pencilCursorHover(host: HTMLElement, enabled: boolean) {
  let detach = enabled ? attach(host) : undefined;
  return {
    update(next: boolean) {
      if (next === !!detach) return;
      if (next) detach = attach(host);
      else { detach?.(); detach = undefined; }
    },
    destroy() { detach?.(); },
  };
}
