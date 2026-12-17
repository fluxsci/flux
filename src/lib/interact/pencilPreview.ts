import type { VectorNode } from "../types";
import { pencilDash, pencilNodes, type PencilStyle } from "./pencil";

export interface PencilFrame {
  /** Canvas host in client coordinates and figure origin in host CSS pixels. */
  left: number;
  top: number;
  x: number;
  y: number;
  /** Figure-local size. */
  width: number;
  height: number;
  zoom: number;
}

/** One transparent preview canvas mounted only with Pencil. Paint the
 *  new samples immediately. Neither a move nor a coalesced sample measures
 *  layout, invalidates the scene, or replays the stroke from its beginning. */
export class PencilPreview {
  private readonly ctx: CanvasRenderingContext2D;
  private frame: PencilFrame | null = null;
  private points: { x: number; y: number }[] = [];
  private phase = 0;
  private period = 0;
  private held = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
    this.size();
  }

  private size() {
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight);
    // Bound transient backing memory on large/high-density desktops. The
    // vector output is independent of the display and this sampling ratio.
    const dpr = Math.min(globalThis.devicePixelRatio || 1, Math.sqrt(16_000_000 / (w * h)), 8192 / Math.max(w, h));
    const width = Math.max(1, Math.round(w * dpr)), height = Math.max(1, Math.round(h * dpr));
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    return { sx: width / w, sy: height / h };
  }

  start(event: PointerEvent, frame: PencilFrame, style: PencilStyle): void {
    this.clear();
    const { sx, sy } = this.size();
    const ctx = this.ctx;
    this.held = true;
    this.frame = frame;
    // Pointer capture routes input to the host, but Chromium can still pick
    // the native pen cursor from the artwork under the tip. For the duration
    // of capture make this existing layer the hit surface. It inherits the
    // host's pressed crosshair without updating individual plot nodes.
    this.canvas.style.pointerEvents = "auto";
    const x = (event.clientX - frame.left - frame.x) / frame.zoom;
    const y = (event.clientY - frame.top - frame.y) / frame.zoom;
    this.points.push({ x, y });
    // Apply alpha to the entire stroke, as SVG does. Painting each segment
    // translucently would darken the joins and every self-intersection.
    this.canvas.style.opacity = String(style.strokeOpacity);
    ctx.save();
    ctx.setTransform(sx * frame.zoom, 0, 0, sy * frame.zoom, sx * frame.x, sy * frame.y);
    ctx.beginPath();
    ctx.rect(0, 0, frame.width, frame.height);
    ctx.clip();
    ctx.lineWidth = style.strokeWidth;
    ctx.strokeStyle = ctx.fillStyle = style.stroke;
    ctx.lineCap = ctx.lineJoin = "round";
    this.phase = this.period = 0;
    if (style.dashed) {
      const dash = pencilDash(style.strokeWidth);
      ctx.setLineDash(dash);
      this.period = dash[0] + dash[1];
    }
    ctx.beginPath();
    ctx.arc(x, y, style.strokeWidth / 2, 0, Math.PI * 2);
    ctx.fill();
  }

  private sample(e: PointerEvent, frame: PencilFrame, release: boolean): void {
    const x = (e.clientX - frame.left - frame.x) / frame.zoom;
    const y = (e.clientY - frame.top - frame.y) / frame.zoom;
    const points = this.points, last = points[points.length - 1];
    const d2 = (x - last.x) ** 2 + (y - last.y) ** 2;
    // Suppress tablet jitter but keep the release point of a deliberate line.
    if (d2 === 0 || ((!release || points.length === 1) && d2 * frame.zoom ** 2 < 0.6 ** 2)) return;
    // Bound even a minutes-long uninterrupted gesture. Keep both endpoints
    // and continue taking samples at full resolution at the tip.
    if (points.length === 8193) {
      for (let i = 1; i <= 4096; i++) points[i] = points[2 * i];
      points.length = 4097;
    }
    points.push({ x, y });
    this.ctx.lineTo(x, y);
    if (this.period) this.phase = (this.phase + Math.sqrt(d2)) % this.period;
  }

  private extend(event: PointerEvent, release: boolean): void {
    const frame = this.frame;
    if (!frame) return;
    const ctx = this.ctx, last = this.points[this.points.length - 1];
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    if (this.period) ctx.lineDashOffset = this.phase;
    const samples = event.getCoalescedEvents?.();
    if (samples) for (const e of samples) this.sample(e, frame, false);
    // The delivered event may be newer than the final sample. Exact repeats
    // are discarded, including pointerup at the previous move's position.
    this.sample(event, frame, release);
    if (this.points[this.points.length - 1] !== last) ctx.stroke();
  }

  move(event: PointerEvent): void {
    this.extend(event, false);
  }

  finish(event: PointerEvent): VectorNode[] {
    if (!this.frame) return [];
    this.extend(event, true);
    const nodes = pencilNodes(this.points, this.frame.zoom, this.period > 0);
    this.frame = null;
    this.points.length = 0;
    return nodes;
  }

  /** Also used for cancellation and when the committed path has mounted. */
  clear(): void {
    if (!this.held) return;
    this.canvas.style.pointerEvents = "";
    this.ctx.restore();
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.frame = null;
    this.points.length = 0;
    this.held = false;
  }

  destroy(): void {
    this.clear();
    this.canvas.width = this.canvas.height = 0;
  }
}
