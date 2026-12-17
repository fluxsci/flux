// Pencil works in figure-local units, with a screen-space error budget. The
// input samples and fitted nodes are transient: only an ordinary open path
// survives in the project (see ops.addPencilPath).
import type { VectorNode } from "../types";

export interface PencilStyle {
  stroke: string;
  strokeWidth: number;
  strokeOpacity: number;
  dashed: boolean;
}
export const DEFAULT_PENCIL_STYLE: PencilStyle = {
  stroke: "#d14d41", // Flexoki red-400
  strokeWidth: 3,
  strokeOpacity: 1,
  dashed: false,
};
export const pencilDash = (width: number): number[] => [width * 2.5, width * 2];

type Pt = { x: number; y: number };
const corner = ({ x, y }: Pt): VectorNode => ({ x, y, type: "corner" });

/** Preserve reversals and sharp corners. For smoother bends, interpolate the
 *  retained points with tangent-matched cubics. The perpendicular departure
 *  from either chord is bounded even when fast input leaves a long chord. */
function smooth(a: Pt, b: VectorNode, c: Pt, zoom: number): void {
  const ax = b.x - a.x, ay = b.y - a.y, cx = c.x - b.x, cy = c.y - b.y;
  const l = Math.hypot(ax, ay), r = Math.hypot(cx, cy);
  if (!l || !r || ax * cx + ay * cy <= 0.3 * l * r) return;
  const tx = ax / l + cx / r, ty = ay / l + cy / r;
  const norm = Math.hypot(tx, ty);
  const sin = Math.abs(ax * ty - ay * tx) / (l * norm);
  if (sin < 0.001) return;
  const scale = Math.min(Math.min(l, r) / 3, 1.25 / (zoom * sin)) / norm;
  b.hIn = { dx: -tx * scale, dy: -ty * scale };
  b.hOut = { dx: tx * scale, dy: ty * scale };
  b.type = "smooth";
}

/** Simplify the sampled centreline to subpixel accuracy on the screen where
 *  it was drawn. Distance is to the finite segment: an out-and-back stroke
 *  must survive even when exactly collinear. Limit subdivision work on
 *  adversarial sawteeth by bisecting badly unbalanced splits. */
export function pencilNodes(points: readonly Pt[], zoom: number, dashed = false): VectorNode[] {
  if (!points.length) return [];
  // A move alone paints nothing. A zero-length line with a round cap is a
  // dot and remains a two-node path through the normal Pen edit/resize flow.
  if (points.length === 1) return [corner(points[0]), corner(points[0])];
  // A dash is placed by distance along the stroke. Rounding a bend changes
  // that distance for every subsequent dash, making them shift on pen-up.
  // Use tighter, straight segments there to preserve the preview's phase.
  const tolerance2 = ((dashed ? 0.1 : 0.55) / zoom) ** 2;
  const nodes = [corner(points[0])];
  const ends = [points.length - 1];
  let start = 0;
  while (ends.length) {
    const end = ends.pop()!;
    const a = points[start], b = points[end];
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
    let worst = tolerance2, split = -1;
    for (let i = start + 1; i < end; i++) {
      const x = points[i].x - a.x, y = points[i].y - a.y;
      const t = len2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / len2)) : 0;
      const error = (x - t * dx) ** 2 + (y - t * dy) ** 2;
      if (error > worst) { worst = error; split = i; }
    }
    if (split >= 0) {
      const n = end - start;
      if (n > 64 && Math.min(split - start, end - split) < n / 8) split = start + Math.floor(n / 2);
      ends.push(end, split);
    } else {
      if (!dashed && nodes.length >= 2) smooth(nodes[nodes.length - 2], nodes[nodes.length - 1], b, zoom);
      nodes.push(corner(b));
      start = end;
    }
  }
  return nodes;
}
