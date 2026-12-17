import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { harness } from "./lib/harness.mjs";
import { DEFAULT_PENCIL_STYLE, pencilDash, pencilNodes } from "../src/lib/interact/pencil";
import { PencilPreview } from "../src/lib/interact/pencilPreview";
import { addPath, addPencilPath, updatePath } from "../src/lib/ops";
import { resizeRemap } from "../src/lib/editing";
import { elementBBox } from "../src/lib/geometry";
import { nodesToPath, pathToNodes, segLength, segPoint, segsFromNodes } from "../src/lib/path";
import { elementToSvg, figureToSvg } from "../src/lib/export";
import { planFigSave } from "../src/lib/project/figfiles";
import { validateCanvasFile } from "../src/lib/project/validate";
import type { PathElement, Project } from "../src/lib/types";

const h = harness("verify-pencil");
const pt = (x: number, y: number) => ({ x, y });
const style = { ...DEFAULT_PENCIL_STYLE, stroke: "#225588", strokeWidth: 4, strokeOpacity: 0.35, dashed: true };
h.section("Freehand geometry");
h.eq(pencilNodes([], 1), [], "empty samples produce no path");
const dot = pencilNodes([pt(44, 9)], 1);
h.eq(nodesToPath(dot, false), "M 44 9 L 44 9", "tap has a drawable round cap and two editable ends");
const line = Array.from({ length: 4096 }, (_, i) => pt(i, i * .5));
h.eq(nodesToPath(pencilNodes(line, 1), false), "M 0 0 L 4095 2047.5", "dense straight stroke compacts to one segment");
h.eq(nodesToPath(pencilNodes([pt(0,0), pt(5,0), pt(2,0)], 1), false), "M 0 0 L 5 0 L 2 0", "collinear reversal keeps its turning point");
h.eq(nodesToPath(pencilNodes([pt(0,0), pt(8,0), pt(8,8)], 1), false), "M 0 0 L 8 0 L 8 8", "sharp corner stays sharp");
const tiny = [pt(0, 0), pt(10, .2), pt(20, 0)];
h.eq([1, 10].map(z => pencilNodes(tiny, z).length), [2, 3], "visible details are kept according to screen size");
const circle = Array.from({ length: 501 }, (_, i) => pt(80 + 60 * Math.cos(i * Math.PI / 250), 100 + 60 * Math.sin(i * Math.PI / 250)));
const loop = pencilNodes(circle, 1);
h.ok(loop.length < 50 && loop.some(n => n.type === "smooth"), "an open loop fits a compact chain of editable cubics");
const radial = segsFromNodes(loop, false).flatMap(s => [0, .25, .5, .75, 1].map(t => {
  const q = segPoint(s, t);
  return Math.abs(Math.hypot(q.x - 80, q.y - 100) - 60);
}));
h.ok(Math.max(...radial) < 0.6, "smoothing keeps the loop within a subpixel of the samples");

h.section("Immediate preview and gesture lifetime");
let sizeReads = 0, draws = 0, lines = 0, clears = 0, dots = 0, saves = 0;
const noop = () => {};
const ctx = {
  save: () => saves++, restore: () => saves--, clearRect: () => clears++, fill: () => dots++,
  lineTo: () => lines++, stroke: () => draws++, setLineDash: noop, beginPath: noop, setTransform: noop,
  rect: noop, clip: noop, moveTo: noop, arc: noop, lineDashOffset: 0,
};
const canvas = {
  width: 0, height: 0, style: {}, getContext: () => ctx,
  get clientWidth() { sizeReads++; return 900; }, get clientHeight() { sizeReads++; return 600; },
} as unknown as HTMLCanvasElement;
const frame = { left: 14, top: 28, zoom: 2, x: -4, y: 6, width: 400, height: 300 };
const event = (x: number, y: number, batch: PointerEvent[] = []) =>
  ({ clientX: 10 + 2 * x, clientY: 34 + 2 * y, getCoalescedEvents: () => batch }) as PointerEvent;
const preview = new PencilPreview(canvas);
preview.start(event(5, 20), frame, style);
h.eq([dots, canvas.style.opacity], [1, "0.35"], "first contact draws immediately, alpha applies to the whole stroke");
const reads = sizeReads;
preview.move(event(8, 24));
preview.move(event(14, 24, [event(8, 28), event(14, 28), event(14, 24)]));
h.eq(ctx.lineDashOffset, 5, "dash phase carries across events");
h.eq([draws, lines], [2,4], "coalesced samples painted in a single batch without replay or duplicated endpoints");
const captured = preview.finish(event(14, 22));
h.eq(captured.map(n => [n.x, n.y]), [[5,20],[8,24],[8,28],[14,28],[14,22]], "capture keeps coalesced bends and pointerup in figure coordinates");
h.eq([clears, sizeReads], [0, reads], "no redraw or layout read while moving, preview remains until handover");
preview.clear();
h.eq([clears, saves], [1,0], "handover clears once and balances canvas state");
preview.start(event(44, 9), frame, DEFAULT_PENCIL_STYLE);
h.eq(preview.finish(event(44.1, 9)), dot, "tap after a drag discards subpixel nib wobble");
const wave = Array.from({ length: 111 }, (_, i) => pt(i * 2.45, 24 + 10.5 * Math.sin(i * 2.45 * .16)));
preview.start(event(wave[0].x, wave[0].y), frame, style);
for (const q of wave.slice(1)) preview.move(event(q.x, q.y));
const dashed = preview.finish(event(wave.at(-1)!.x, wave.at(-1)!.y));
const drawn = wave.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - wave[i].x, q.y - wave[i].y), 0);
const fitted = segsFromNodes(dashed, false).reduce((s, seg) => s + segLength(seg), 0);
h.ok(Math.abs(fitted - drawn) * frame.zoom < .2, "dashes stay in phase at release after a long wavy line");
preview.start(event(0,0), frame, style);
const oldDraws = draws, oldLines = lines;
for (let i = 1; i <= 10_000; i++) preview.move(event(i,0));
h.eq([draws - oldDraws, lines - oldLines], [10_000, 10_000], "long strokes do constant paint work per new sample");
h.eq(nodesToPath(preview.finish(event(10_001,0)), false), "M 0 0 L 10001 0", "even a very long stroke keeps both endpoints");
preview.start(event(6, 7), frame, style);
preview.clear();
h.eq(preview.finish(event(11, 20)), [], "a cancelled stroke does not return on a late pointerup");
preview.destroy();
h.eq([saves, canvas.width, canvas.height], [0,0,0], "destroy releases the backing store and balances canvas state");

h.section("A regular compact path through mutation, save, export and edit");
const project: Project = { version: 2, name: "Test", canvases: [{ id: "c", name: "C" }], assets: [], palette: [],
  figures: [{ id: "f", name: "Figure 1", canvasId: "c", x: 0, y: 0, width: 400, height: 300, background: "#fff", elements: [] }] };
h.eq(addPencilPath(project, "absent", loop, style), null, "missing figure is a no-op");
h.eq(addPencilPath(project, "f", [], style), null, "empty stroke is a no-op");
const orig = structuredClone(loop);
const id = addPencilPath(project, "f", loop, style)!;
const path = project.figures[0].elements[0] as PathElement;
h.ok(id && path.type === "path" && !path.closed && path.fill === "none" && !("nodes" in path), "one open unfilled path with no duplicate node array");
h.eq(loop, orig, "computing local bounds does not mutate the caller's nodes");
h.eq([path.stroke, path.strokeOpacity, path.strokeWidth, path.dash, path.cap], [style.stroke, .35, 4, pencilDash(4), "round"], "style is stored on the path");
addPencilPath(project, "f", dot, DEFAULT_PENCIL_STYLE);
const plan = planFigSave(project, null);
const saved = JSON.parse(plan.canvases[0].text);
h.eq(validateCanvasFile(saved), [], "the normal canvas validator accepts the saved strokes");
h.eq(saved.figures[0].elements, project.figures[0].elements, "path and tap survive save intact");
const svg = elementToSvg(saved.figures[0].elements[0], () => undefined);
h.ok(svg.includes('stroke="#225588"') && svg.includes('stroke-dasharray="10 8"') && svg.includes('stroke-opacity="0.35"') && svg.includes('stroke-linecap="round"'), "SVG renders dash pattern, color, opacity and caps");
const dotSvg = elementToSvg(saved.figures[0].elements[1], () => undefined);
h.ok(dotSvg.includes('d="M 0 0 L 0 0"') && dotSvg.includes('stroke-linecap="round"') && !dotSvg.includes("stroke-dasharray"), "solid tap exports as an open round-capped segment");
const resized = structuredClone(path), box = elementBBox(path);
resizeRemap(resized, path, box, { ...box, w: box.w * 2, h: box.h * 2 });
h.ok(resized.width === path.width * 2 && resized.d !== path.d, "resize acts on compact geometry");
const edit = pathToNodes(path.d), before = path.d;
h.eq(nodesToPath(edit, false), before, "compact path re-enters node editing at identical precision");
edit[1].x += 12;
updatePath(project, id, { nodes: edit });
h.ok(path.nodes?.length === loop.length && path.d !== before, "edits materialize the nodes and move the curve");
addPath(project, "f", { nodes: loop, closed: true });
const pen = project.figures[0].elements.at(-1) as PathElement;
h.ok(pen.nodes?.length === loop.length && pen.closed && pen.nodes[1].hIn !== loop[1].hIn, "ordinary Pen keeps its own full editable nodes");

h.section("Disk round trip through flux-core");
const scratch = await mkdtemp(join(tmpdir(), "pencil-"));
try {
  // scaffold also prepares the machine-level empty FluxLib. Redirect all
  // discovery paths before loading flux-core, including on Windows.
  const home = join(scratch, "home"), config = join(home, ".config"), root = join(scratch, "project");
  await mkdir(config, { recursive: true });
  Object.assign(process.env, { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: config, APPDATA: config, FLUX_NO_MIGRATE: "1" });
  const core = await import("../flux-core/index");
  await core.scaffold(root, { title: "Pencil" });
  const { figureId } = await core.createFigure(root, { width: 200, height: 180, background: "#ffffff" });
  const model = await core.loadFigModel(root);
  const fig = model.project.figures.find(f => f.id === figureId)!;
  const inkId = addPencilPath(model.project, figureId, loop, style)!;
  addPencilPath(model.project, figureId, dot, DEFAULT_PENCIL_STYLE);
  const compact = structuredClone(fig.elements) as PathElement[];
  const guiSvg = figureToSvg(fig, () => undefined);
  // Compare the same strokes stored with and without the editable nodes.
  (fig.elements as PathElement[]).forEach(e => { e.nodes = pathToNodes(e.d); });
  await core.saveFigModel(root, model.project, model.index);
  const fullSvg = await core.renderFigureSvg(root, figureId);
  const fullPng = await core.renderFigurePng(root, figureId);
  fig.elements = compact;
  await core.saveFigModel(root, model.project, model.index);
  const reload = async () => (await core.loadFigModel(root)).project.figures.find(f => f.id === figureId)!.elements as PathElement[];
  h.eq(await reload(), compact, "path and dot reopen from disk in compact form");
  const compactSvg = await core.renderFigureSvg(root, figureId);
  const compactPng = await core.renderFigurePng(root, figureId);
  h.ok(compactSvg === fullSvg && compactSvg === guiSvg, "SVG agrees byte-for-byte with both the GUI and standard node geometry");
  h.ok(compactPng.equals(fullPng), "both representations produce byte-identical PNGs");
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const image = await loadImage(compactPng);
  const pixels = createCanvas(image.width, image.height).getContext("2d");
  pixels.drawImage(image, 0, 0);
  const rgb = Array.from(pixels.getImageData(88, 18, 1, 1).data.slice(0, 3));
  h.eq(rgb, [209, 77, 65], "a tap paints the expected red dot in a real 2× raster export");
  await core.editPath(root, inkId, { nodes: edit });
  const [edited, unmodified] = await reload();
  h.ok(edited.d === path.d && edited.nodes?.length === loop.length && edited.strokeOpacity === style.strokeOpacity,
    "headless path edit after reopening agrees with the GUI edit and retains the stroke style");
  h.eq(unmodified, compact[1], "editing one stroke leaves its neighbour compact");
} finally {
  await rm(scratch, { recursive: true, force: true });
}
await h.done();
