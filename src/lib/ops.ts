import type { Model3dElement } from './model3d/types';
// ---------------------------------------------------------------------------
// Flux ops — the one pure mutation core.
//
// Every structural edit to a project (create/duplicate/delete a figure, add a
// panel, arrange/align/distribute, group, z-order, restyle a part, auto-letter
// panels, …) lives here as a PURE function `(p: Project, args) => result` that
// mutates the plain `types.ts` model in place. No Svelte stores, no DOM.
//
// Three callers share this one core so that "no capability is GUI-only":
//   • the GUI:        store.ts `commit((p) => ops.xxx(p, args))`  (undo-aware)
//   • flux-core:      reads the on-disk model, calls `ops.xxx`, writes it back
//   • the live bridge: maps a command → `commit((p) => ops.xxx(p, args))`
//
// Keep this module dependency-light: it may import only other pure leaves
// (types, ids, geometry, captions, layout). Importing store.ts/colors.ts/svelte
// here would re-introduce the GUI coupling this module exists to remove.
// ---------------------------------------------------------------------------

export { setModelField, setModelStates, setModelFrame, modelFrame, modelDefaultStates, modelStateWeight } from './model3d/semanticOps';
export type { ModelFieldPatch } from './model3d/semanticOps';

import { hiddenNeedsReorder, hiddenToggleWrites } from "./xray/rowContext";
import type { ColorScaleView,
  Project,
  Figure,
  Element,
  GroupDef,
  Id,
  CropRect,
  ImageElement,
  TextElement,
  TextStyle,
  TextAlign,
  TextVAlign,
  SemanticPlotElement,
  PathElement,
  VectorNode,
  PartOverride,
  PlotView,
  GradientFill,
} from "./types";
import type { FluxPlotColorScale, FluxPlotManifest } from "./plot/types";
import { get as readStore } from "svelte/store";
import { plotManifests } from "./plot/store";
import { seriesColorPatch, seriesColorIssue, seriesPrimaryOf, legendSwatchesOf, swatchMirror } from "./plot/seriesColor";
import { resizeFrame } from "./interact/frameResize";
import { pencilDash, type PencilStyle } from "./interact/pencil";
import { newId } from "./ids";
import { ensureFigureReferenceKeys, mintFigureReferenceKey } from "./project/figureIdentity";
import {
  BUILTIN_FAMILIES,
  DEFAULT_FAMILY,
  FAMILY_ID_RE,
  assignFamilyNumber,
  derivedFigureName,
  familyById,
  parseLegacyName,
  type FigureFamilyDef,
} from "./figfamily";
import {
  ancestorsOf,
  chainOf,
  cloneGroupsFor,
  enforceZContiguity,
  gcGroups,
  groupDefs,
  membersDeep,
  nextGroupName,
  topGroupOf,
  unitKeyOf,
  unitOf,
} from "./groups";
import { refitPath, pathToNodes } from "./path";
import { normalizeRuns, toggleRunRange, elementFlags, setRunColor, toggleScriptRange } from "./textRuns";
import {
  arrangeGrid,
  alignElements,
  distributeElements,
  elementBBox,
  rotateAbout,
  selectionBBox,
  gridItemCount,
  validRowCounts,
  balancedRows,
  type AlignKind,
  type Rect,
} from "./geometry";
import { createArrangementSnapshot, planArrangement, planAutoArrangement, autoArrangementRefusal, planAlignment, resolveLayoutUnits, type ArrangementPlan, type LayoutTranslation, type AlignOptions, type FixedPoint, type LayoutTargetOptions, type LayoutLines } from "./layout/arrangement";
import { effectiveHidden, effectiveLocked } from "./groups";
import { scaleRemap } from "./editing";
import { figurePanels } from "./captions";
import {
  cascadeUnits,
  orderUnits,
  stepOf,
  cascadeValue,
  clampElementValue,
  memberAccepts,
  unitAccepts,
  isColorProp,
  PT_TO_PX,
  type CascadeSpec,
} from "./cascade";
// Re-export the one box-dimension predicate so the W/H-field surfaces (Inspector,
// FluxFig menu) can gate on the same rule setBoxDim/cascade use (excludes path/line).
export { supportsBoxDim } from "./cascade";
import { shiftOklch } from "./color/interp";


// ---------------------------------------------------------------------------
// Lookups / helpers
// ---------------------------------------------------------------------------

/** An asset's true physical size in canvas px (96/inch). SVG naturalWidth is already
 *  CSS px (physical); a PNG with a declared dpi (pHYs) is converted; a bare raster
 *  falls back to 1 image px = 1 canvas px. Placement/reset must use THIS, never a
 *  fit-to-frame rescale — physical size is the contract (WYSIWYG at export). */
export function assetDisplaySize(p: Project, assetId: Id): { width: number; height: number } | null {
  const a = p.assets.find((x) => x.id === assetId);
  if (!a || !(a.naturalWidth > 0) || !(a.naturalHeight > 0)) return null;
  const k = a.kind === "png" && a.dpi && a.dpi > 0 ? 96 / a.dpi : 1;
  return { width: a.naturalWidth * k, height: a.naturalHeight * k };
}

/** Resolve a target element set within a figure (defaults to all), then expand
 *  to whole groups (mirrors the GUI, which group-expands before arrange/align).
 *  Group-aware (P7): a member id pulls in its TOP-level group's members deep;
 *  elements sharing a dangling groupId (no registry def) still co-expand. */
function targetEls(fig: Figure, ids?: Id[], excludedIds?: ReadonlySet<Id>): Element[] {
  const available = excludedIds?.size ? fig.elements.filter(e => !excludedIds.has(e.id)) : fig.elements;
  const base = ids && ids.length ? available.filter((e) => ids.includes(e.id)) : available;
  const defs = groupDefs(fig);
  const tops = new Set<Id>();
  const dangling = new Set<Id>();
  for (const e of base) {
    if (!e.groupId) continue;
    const top = topGroupOf(fig, e.groupId);
    if (top) tops.add(top);
    else if (!defs[e.groupId]) dangling.add(e.groupId);
  }
  if (!tops.size && !dangling.size) return base;
  const out = new Set(base);
  for (const e of available) {
    if (!e.groupId) continue;
    if (dangling.has(e.groupId)) out.add(e);
    else if (ancestorsOf(fig, e.groupId).some((g) => tops.has(g))) out.add(e);
  }
  return [...out];
}

// Figure (frame) lifecycle — createFigure / deleteFigure / deleteCanvas / duplicateFigure and
// BLANK_FIGURE live in the light ./figureLifecycle leaf (the app shell's store needs them; it must
// not statically reach this whole core). Re-exported here, so every `ops.*` caller is unchanged.
export { BLANK_FIGURE, nearestFigurePosition, figById, createFigure, deleteFigure, deleteCanvas, duplicateFigure, type CreateFigureOpts } from "./figureLifecycle";
import { BLANK_FIGURE, figById, createFigure } from "./figureLifecycle";

/** Move one or more figures to a position in their CANVAS's order — the
 *  sidebar's Figures list, and the order `fig/canvases/<id>.json` +
 *  `index.json` persist (planFigSave numbers `order` from this array).
 *
 *  `ids` may be non-contiguous (a Ctrl+click pick): the figures keep their
 *  relative order and land as ONE contiguous block. `toIndex` is where the
 *  block's first figure ends up, counting the figures on that canvas only
 *  (0 = first), clamped. Figures on other canvases are ignored, and only this
 *  canvas's own slots in `p.figures` are permuted, so reordering canvas B can
 *  never disturb canvas A's order.
 *
 *  Ordering is all it does. GEOMETRY is untouched, so a reordered figure does
 *  not move on the canvas; family/number are untouched too, so renumbering
 *  stays the deliberate act it already is (the Figure Namer /
 *  setFigureIdentity, insert-and-shift). */
export function reorderFigures(p: Project, ids: Id[], toIndex: number): void {
  const figs = ids.map((id) => figById(p, id)).filter((f): f is Figure => !!f);
  if (!figs.length) return;
  const canvasId = figs[0].canvasId;
  const moving = new Set(figs.filter((f) => f.canvasId === canvasId).map((f) => f.id));
  const slots: number[] = [];
  p.figures.forEach((f, i) => {
    if (f.canvasId === canvasId) slots.push(i);
  });
  const sibs = slots.map((i) => p.figures[i]);
  const block = sibs.filter((f) => moving.has(f.id)); // relative order kept
  const rest = sibs.filter((f) => !moving.has(f.id));
  const at = Math.max(0, Math.min(rest.length, Math.round(toIndex)));
  const next = [...rest.slice(0, at), ...block, ...rest.slice(at)];
  if (next.every((f, i) => f === sibs[i])) return; // no-op: leave the array alone
  slots.forEach((gi, k) => (p.figures[gi] = next[k]));
}

export function setFigureLayout(
  p: Project,
  figId: Id,
  patch: { x?: number; y?: number; width?: number; height?: number; background?: string; name?: string },
): void {
  const f = figById(p, figId);
  if (!f) return;
  if (patch.x != null) f.x = patch.x;
  if (patch.y != null) f.y = patch.y;
  if (patch.width != null) f.width = patch.width;
  if (patch.height != null) f.height = patch.height;
  if (patch.background != null) f.background = patch.background;
  if (patch.name != null) {
    // Backcompat seam on a family-managed figure: a designation-style name
    // routes through identity ("Figure S3" → supplementary/3, insert-and-
    // shift), a descriptive one becomes the nickname (the display name is
    // derived). Family-less figures (deck-projected slide store) keep the
    // plain rename — a slide's name IS the figure's name there.
    const parsed = parseLegacyName(patch.name);
    if (f.family && parsed) {
      assignFamilyNumber(p.figures, figId, parsed.family, parsed.number, p.figureFamilies);
    } else if (f.family) {
      const nick = patch.name.trim();
      if (nick) f.nickname = nick;
      else delete f.nickname;
    } else {
      f.name = patch.name;
    }
  }
}

/** The figure namer's engine (and the set-figure-family verb target): patch
 *  family / number (insert-and-shift via the one reorder primitive) and/or
 *  the nickname (`null` clears it). Returns the ids whose identity changed. */
export function setFigureIdentity(
  p: Project,
  figId: Id,
  patch: { family?: string; number?: number; nickname?: string | null },
): Id[] {
  const f = figById(p, figId);
  if (!f) return [];
  if (patch.nickname !== undefined) {
    const nick = patch.nickname?.trim();
    if (nick) f.nickname = nick;
    else delete f.nickname;
  }
  if (patch.family !== undefined || patch.number !== undefined) {
    return assignFamilyNumber(
      p.figures,
      figId,
      patch.family ?? f.family ?? DEFAULT_FAMILY,
      patch.number,
      p.figureFamilies,
    );
  }
  return [];
}

/** Shared form/operation refusal, before history or model mutation. */
export function figureFamilyIdError(p: Project, id: string, createOnly = false): string | null {
  if (!FAMILY_ID_RE.test(id)) return 'Use a family name whose slug starts with a letter and contains only lowercase letters, numbers or hyphens.';
  if (BUILTIN_FAMILIES.some(b => b.id === id)) return `"${id}" is a built-in family; choose it from the list.`;
  if (createOnly && p.figureFamilies?.some(f => f.id === id)) return `Family "${id}" already exists; choose it from the list or use a distinct name.`;
  return null;
}
/** Define (or update) a CUSTOM figure family ("movie" → "Mov. {num}{panel}").
 *  Built-in ids are reserved; missing templates default from the display name. */
export function defineFigureFamily(
  p: Project,
  def: { id: string; displayName: string; refTemplate?: string; captionTemplate?: string },
): FigureFamilyDef {
  const id = def.id.trim();
  const invalid = figureFamilyIdError(p,id);
  if (invalid) throw new Error(invalid);
  const displayName = def.displayName.trim();
  if (!displayName) throw new Error("family displayName must not be empty");
  const full: FigureFamilyDef = {
    id,
    displayName,
    refTemplate: def.refTemplate?.trim() || `${displayName} {num}{panel}`,
    captionTemplate: def.captionTemplate?.trim() || `${displayName} {num} | `,
  };
  p.figureFamilies = p.figureFamilies ?? [];
  const i = p.figureFamilies.findIndex((x) => x.id === id);
  if (i >= 0) p.figureFamilies[i] = full;
  else p.figureFamilies.push(full);
  // An update can change the displayName — re-derive member names.
  for (const f of p.figures) {
    if (f.family === id && f.number != null) {
      f.name = derivedFigureName(full, f.number);
    }
  }
  return full;
}

/** Remove a custom family definition; members reassign to the main figure
 *  family, appended in their current order (no dangling family ids). */
export function removeFigureFamily(p: Project, id: string): void {
  p.figureFamilies = (p.figureFamilies ?? []).filter((x) => x.id !== id);
  const members = p.figures
    .filter((f) => f.family === id)
    .sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  for (const f of members) {
    assignFamilyNumber(p.figures, f.id, DEFAULT_FAMILY, undefined, p.figureFamilies);
  }
}

// ---------------------------------------------------------------------------
// Element constructors (pure) + add
// ---------------------------------------------------------------------------
export interface Box {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

const box = (b: Box, dw: number, dh: number) => ({
  x: b.x ?? 20,
  y: b.y ?? 20,
  width: b.width ?? dw,
  height: b.height ?? dh,
});

// PNG-only (figure-v1 P4): every SVG is a semantic plot — use makePlotPanel.
export function makeImagePanel(assetId: Id, b: Box = {}): ImageElement {
  const g = box(b, 240, 180);
  return { type: "image", id: newId("img"), assetId, ...g, rotation: 0 };
}

export function makePlotPanel(
  assetId: Id,
  b: Box = {},
  source?: SemanticPlotElement["source"],
  manifestRef?: SemanticPlotElement["manifestRef"],
): SemanticPlotElement {
  const g = box(b, 240, 180);
  const el: SemanticPlotElement = { type: "plot", id: newId("plot"), assetId, ...g, rotation: 0 };
  if (source) el.source = source;
  if (manifestRef) el.manifestRef = manifestRef;
  return el;
}

// Optional text properties for the constructors below. (Renamed from the old
// `TextStyle` interface — that name now means a NAMED, reusable style in
// types.ts; this is just a bag of per-call options.)
export interface TextOpts {
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  fontStyle?: "normal" | "italic";
  underline?: boolean;
  lineHeight?: number;
  align?: TextAlign;
  valign?: TextVAlign;
  paragraphSpacing?: number;
  letterSpacing?: number;
  color?: string;
  sizing?: "auto" | "auto-h" | "fixed";
  styleId?: Id;
}

export function makeText(text: string, b: Box, style: TextOpts = {}, panelLabel = false): TextElement {
  const g = box(b, 120, 32);
  return {
    type: "text",
    id: newId("text"),
    text,
    ...g,
    rotation: 0,
    fontFamily: style.fontFamily ?? "Arial",
    // Defaults are journal-spec: 7 pt body text, 8 pt bold panel letters — stored in
    // canvas px (pt × 4/3; the UI edits in pt). Callers passing fontSize pass px.
    fontSize: style.fontSize ?? (panelLabel ? 32 / 3 : 28 / 3),
    fontWeight: style.fontWeight ?? (panelLabel ? 700 : 400),
    fontStyle: style.fontStyle ?? "normal",
    ...(style.underline != null ? { underline: style.underline } : {}),
    ...(style.lineHeight != null ? { lineHeight: style.lineHeight } : {}),
    align: style.align ?? "left",
    ...(style.valign != null ? { valign: style.valign } : {}),
    ...(style.paragraphSpacing ? { paragraphSpacing: style.paragraphSpacing } : {}),
    ...(style.letterSpacing ? { letterSpacing: style.letterSpacing } : {}),
    color: style.color ?? "#222222",
    // A justified text needs a wrap width (see setElementStyle) — an agent asking
    // for justify without naming a sizing gets the wrapping kind.
    sizing: style.sizing ?? (style.align === "justify" ? "auto-h" : "auto"),
    ...(style.styleId ? { styleId: style.styleId } : {}),
    ...(panelLabel ? { panelLabel: true } : {}),
  };
}

/** Append a fully-formed element to a figure; returns its id (or null). */
export function addElement(p: Project, figId: Id, el: Element): Id | null {
  const f = figById(p, figId);
  if (!f) return null;
  f.elements.push(el);
  return el.id;
}

export function addImagePanel(p: Project, figId: Id, opts: { assetId: Id } & Box): Id | null {
  return addElement(p, figId, makeImagePanel(opts.assetId, opts));
}

export function addPlotPanel(
  p: Project,
  figId: Id,
  opts: { assetId: Id; source?: SemanticPlotElement["source"]; manifestRef?: SemanticPlotElement["manifestRef"] } & Box,
): Id | null {
  return addElement(p, figId, makePlotPanel(opts.assetId, opts, opts.source, opts.manifestRef));
}

export function addText(p: Project, figId: Id, opts: { text: string } & Box & TextOpts): Id | null {
  return addElement(p, figId, makeText(opts.text, opts, opts, false));
}

// ---------------------------------------------------------------------------
// Vector paths (Feature 1) — authored from a node list. `nodes` is authoritative;
// `d`/width/height are derived (refitPath). Backs the pen tool, node editing, and
// the add_path / edit_path bridge + `add-path` CLI verb.
// ---------------------------------------------------------------------------
export interface AddPathOpts {
  nodes: VectorNode[];
  closed?: boolean;
  x?: number;
  y?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
}

export function addPath(p: Project, figId: Id, opts: AddPathOpts): Id | null {
  const f = figById(p, figId);
  if (!f || !opts.nodes?.length) return null;
  const el = makePath(opts);
  f.elements.push(el);
  return el.id;
}

function makePath(opts: AddPathOpts, compact = false): PathElement {
  const el: PathElement = {
    type: "path",
    id: newId("path"),
    x: opts.x ?? 0,
    y: opts.y ?? 0,
    width: 1,
    height: 1,
    rotation: 0,
    d: "",
    fill: opts.fill ?? "#cccccc",
    stroke: opts.stroke ?? "#222222",
    strokeWidth: opts.strokeWidth ?? 2,
    closed: !!opts.closed,
    // refitPath moves x/y only. For a compact path, handles can be shared
    // during this call because none of the nodes escape into the project.
    nodes: compact ? opts.nodes.map(n => ({ ...n })) : structuredClone(opts.nodes),
  };
  refitPath(el); // normalize nodes, set width/height + d
  if (compact) delete el.nodes;
  return el;
}

/** Pencil's many short strokes stay cheap to snapshot. The existing d-only
 *  path representation is editable: node editing materializes the handles
 *  with pathToNodes on demand. Keep the full node data for ordinary Pen. */
export function addPencilPath(p: Project, figId: Id, nodes: VectorNode[], style: PencilStyle): Id | null {
  const f = figById(p, figId);
  if (!f || nodes.length < 2) return null;
  const el = makePath({ nodes, fill: "none", stroke: style.stroke, strokeWidth: style.strokeWidth }, true);
  el.cap = "round";
  if (style.dashed) el.dash = pencilDash(style.strokeWidth);
  setChannelOpacity(el, "strokeOpacity", style.strokeOpacity);
  f.elements.push(el);
  return el.id;
}

/** Replace a path's nodes and/or closed flag, regenerating d + bbox. Adopts a
 *  legacy d-only path's geometry into nodes first, so any path stays editable. */
export function updatePath(
  p: Project,
  id: Id,
  patch: { nodes?: VectorNode[]; closed?: boolean },
): void {
  for (const f of p.figures)
    for (const e of f.elements) {
      if (e.id !== id || e.type !== "path") continue;
      if (!e.nodes) e.nodes = pathToNodes(e.d);
      if (patch.nodes) e.nodes = structuredClone(patch.nodes);
      if (patch.closed != null) e.closed = patch.closed;
      refitPath(e);
    }
}

export function addPanelLabel(p: Project, figId: Id, opts: { text: string } & Box & TextOpts): Id | null {
  const el = makeText(opts.text, opts, opts, true);
  // Link the seeded "Panel Label" named style when the project has it (and the
  // caller didn't override fonts): new labels then follow style edits live.
  const st = p.textStyles?.find((s) => s.id === "ts-panel-label");
  if (st && opts.fontFamily == null && opts.fontSize == null && opts.fontWeight == null && !opts.styleId) {
    assignTextStyle(el, st);
  }
  return addElement(p, figId, el);
}

// ---------------------------------------------------------------------------
// Layout — arrange / align / distribute (wrap the pure geometry helpers)
// ---------------------------------------------------------------------------
export interface ArrangeOpts {
  cols?: number;
  rows?: number;
  gap?: number;
  ids?: Id[];
  scope?: Id | null;
  excluded?: ReadonlySet<Id>;
  /** "auto" recognizes the row, column or grid the units are closest to (the editor's
   *  Crystallize) and takes its shape and gaps from them: rows/cols/gap are refused. */
  mode?: "reflow" | "tidy" | "auto";
  /** mode auto: what the units of a track share. Plots line up on their AXES when the caller
   *  supplies `lines` for every unit (the default), else on their boxes. "axes" refuses to fall
   *  back; "boxes" ignores the lines. */
  on?: "axes" | "boxes";
  /** mode auto: each unit's axis lines (plot/landmarks selectionAxisLines). The op stays free
   *  of plot geometry; the editor, the live bridge and the file engine each read their own. */
  lines?: LayoutLines;
  gapX?: number;
  gapY?: number;
  anchorX?: "start" | "center" | "end";
  anchorY?: "start" | "center" | "end";
  anchor?: FixedPoint;
}

/** Explicit modern layout requests must not quietly drop stale/foreign IDs and
 * apply to the surviving subset. Legacy no-options calls retain their contract. */
function validateLayoutIds(figure: Figure, ids?: readonly Id[]): void {
  if (!ids) return;
  const present = new Set(figure.elements.map(element => element.id));
  const missing = ids.filter(id => !present.has(id));
  if (missing.length) throw new Error(`Unknown layout targets in figure ${figure.id}: ${missing.join(', ')}`);
}

/** Preflight the complete translation before touching any member. Controllers
 * own revision checks; the shared operation refuses missing/noneditable targets. */
export function applyLayoutTranslations(p:Project,figId:Id,translations:readonly LayoutTranslation[]):void {
  const f=figById(p,figId);if(!f)throw new Error(`Unknown figure: ${figId}`);
  const byId=new Map(f.elements.map(e=>[e.id,e])),seen=new Set<string>();
  const changes=translations.map(t=>{
    const e=byId.get(t.id);
    if(!e||seen.has(t.id))throw new Error(`Invalid layout target: ${t.id}`);
    seen.add(t.id);
    if(effectiveHidden(f,e)||effectiveLocked(f,e))throw new Error(`Layout target is hidden or locked: ${t.id}`);
    if(![t.dx,t.dy,e.x+t.dx,e.y+t.dy].every(Number.isFinite))throw new Error('Nonfinite layout translation');
    return {e,x:e.x+t.dx,y:e.y+t.dy};
  });
  for(const {e,x,y} of changes){e.x=x;e.y=y;}
}

/** Plans carry absolute model positions, so repeated baseline-derived previews
 * do not accumulate translation or rounding drift. */
export function applyArrangementPlan(p:Project,figId:Id,plan:ArrangementPlan):void {
  if(plan.figureId!==figId)throw new Error('Arrangement belongs to another figure');
  const f=figById(p,figId);if(!f)throw new Error(`Unknown figure: ${figId}`);
  const byId=new Map(f.elements.map(e=>[e.id,e])),seen=new Set<string>();
  const changes=plan.positions.map(pos=>{
    const e=byId.get(pos.id);
    if(!e||seen.has(pos.id))throw new Error(`Invalid arrangement target: ${pos.id}`);
    seen.add(pos.id);
    if(effectiveHidden(f,e)||effectiveLocked(f,e))throw new Error(`Arrangement target is hidden or locked: ${pos.id}`);
    if(![pos.x,pos.y].every(Number.isFinite))throw new Error('Nonfinite arrangement position');
    return {e,pos};
  });
  for(const {e,pos} of changes){if(e.x!==pos.x)e.x=pos.x;if(e.y!==pos.y)e.y=pos.y;}
}

/** Old calls retain signed gaps, top-left anchoring, cols precedence and
 * centered cells. Explicit geometry options opt into the new safe planner. */
export function arrangePanels(p: Project, figId: Id, opts: ArrangeOpts = {}): void {
  const f = figById(p, figId);
  if (!f) return;
  const modern=opts.mode!==undefined||opts.on!==undefined||opts.gapX!==undefined||opts.gapY!==undefined||opts.anchorX!==undefined||opts.anchorY!==undefined||opts.anchor!==undefined;
  if(modern){
    validateLayoutIds(f, opts.ids);
    if(opts.gap!==undefined&&!Number.isFinite(opts.gap))throw new Error('Arrangement gap must be finite');
    const fraction=(value:ArrangeOpts['anchorX']):0|.5|1=>{
      if(value===undefined||value==='start')return 0;if(value==='center')return .5;if(value==='end')return 1;throw new Error('Invalid arrangement anchor');
    };
    // Agent defaults stay top-left; the interactive caller explicitly requests center.
    const anchor=opts.anchor??{x:fraction(opts.anchorX),y:fraction(opts.anchorY)};
    const snapshot=createArrangementSnapshot(f,opts.ids,{scope:opts.scope,excluded:opts.excluded});
    if(opts.mode==='auto'){
      if([opts.rows,opts.cols,opts.gap,opts.gapX,opts.gapY].some(v=>v!==undefined))throw new Error('mode auto recognizes rows, columns and gaps itself; use mode reflow or tidy to set them');
      const refusal=autoArrangementRefusal(snapshot);
      if(refusal)throw new Error(`No row, column or grid to recognize: ${refusal==='too-few'?'fewer than two editable units':refusal==='pile'?'the units sit on top of each other (group a unit with what it sits on)':'a unit spans several rows or columns'}`);
      if(opts.on!==undefined&&opts.on!=='axes'&&opts.on!=='boxes')throw new Error('on must be axes or boxes');
      const auto=planAutoArrangement(snapshot,{anchor,lines:opts.on==='boxes'?undefined:opts.lines})!;
      if(opts.on==='axes'&&!auto.onLines)throw new Error('No axes to line up on: every unit needs a fluxplot with a visible bottom and left spine (use on boxes for bounding boxes)');
      applyArrangementPlan(p,figId,auto.plan);
      return;
    }
    if(opts.on!==undefined)throw new Error('on applies to mode auto only');
    const plan=planArrangement(snapshot,{mode:opts.mode??'reflow',rows:opts.rows,cols:opts.cols,gapX:opts.gapX??opts.gap,gapY:opts.gapY??opts.gap,anchor});
    applyArrangementPlan(p,figId,plan);
    return;
  }
  const els = opts.scope!==undefined||opts.excluded ? resolveLayoutUnits(f,opts.ids,{scope:opts.scope,excluded:opts.excluded}).flatMap(u=>u.members) : targetEls(f, opts.ids);
  const context={figure:f,scope:opts.scope,excluded:opts.excluded};
  const n = gridItemCount(els, context);
  if (n < 2) return;
  let cols: number;
  if (opts.cols && opts.cols > 0) cols = Math.min(opts.cols, n);
  else if (opts.rows && opts.rows > 0) {
    const v = validRowCounts(n);
    const r = v.reduce((b, x) => (Math.abs(x - opts.rows!) < Math.abs(b - opts.rows!) ? x : b));
    cols = Math.ceil(n / r);
  } else cols = Math.ceil(n / balancedRows(n));
  arrangeGrid(els, cols, opts.gap != null ? { gap: opts.gap } : {}, context);
}

/** Rotate elements by `deltaDeg` about a pivot (default = the group-expanded
 *  selection's bbox centre). Group-expands like the other layout ops so a whole
 *  group orbits rigidly. Backs the rotate handle + the `rotate` bridge/CLI verb;
 *  a single element about its own centre is equivalent to set_style{rotation}. */
export function rotateElements(
  p: Project,
  ids: Id[],
  deltaDeg: number,
  pivot?: { x: number; y: number },
): void {
  const set = new Set(ids);
  for (const f of p.figures) {
    if (!f.elements.some((e) => set.has(e.id))) continue;
    const targets = targetEls(f, ids);
    let piv = pivot;
    if (!piv) {
      const b = selectionBBox(targets);
      piv = b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : { x: 0, y: 0 };
    }
    rotateAbout(targets, piv, deltaDeg);
  }
}

export function alignPanels(p: Project, figId: Id, kind: AlignKind, ids?: Id[], options?:AlignOptions): void {
  const f = figById(p, figId);
  if (!f) return;
  if(options){validateLayoutIds(f,ids);applyLayoutTranslations(p,figId,planAlignment(f,ids,kind,options));return;}
  alignElements(targetEls(f, ids), kind, { figure: f });
}

export function distributePanels(p: Project, figId: Id, axis: "h" | "v", ids?: Id[], gap?: number, options?:LayoutTargetOptions): void {
  const f = figById(p, figId);
  if (!f) return;
  const els=options?resolveLayoutUnits(f,ids,options).flatMap(u=>u.members):targetEls(f,ids);
  distributeElements(els, axis, gap, { figure: f,scope:options?.scope,excluded:options?.excluded,box:options?.box });
}

/** Minimal 1-D translation that brings [pos, pos+size] inside [0, frame]:
 *  a fitting span clamps into the frame; an OVERSIZED span clamps so it fully
 *  covers the frame (the nearest position where every frame px shows content).
 *  Already-compliant spans return 0 — the op is idempotent. */
const insideDelta = (pos: number, size: number, frame: number): number => {
  const lo = Math.min(0, frame - size);
  const hi = Math.max(0, frame - size);
  return Math.min(hi, Math.max(lo, pos)) - pos;
};

/** Bring elements INSIDE the figure frame (Ctrl+Shift+I): translate each
 *  selection unit (a whole top-level group moves rigidly; loose elements move
 *  individually) the minimal distance so its rotation-aware bbox lies inside
 *  the frame — overlaps between units are fine and NOTHING is ever resized
 *  (physical size is the contract). An element larger than the frame is
 *  positioned to fully cover it instead. The rescue for imports that land
 *  outside the frame at true physical size. */
export function bringInside(p: Project, figId: Id, ids?: Id[], excludedIds?: ReadonlySet<Id>): void {
  const f = figById(p, figId);
  if (!f) return;
  const units = new Map<string, Element[]>();
  for (const e of targetEls(f, ids, excludedIds)) {
    // Unit key: the TOP-level group (dangling groupIds — no registry def —
    // still co-move, mirroring targetEls' co-expansion), else the element.
    const top = e.groupId ? (topGroupOf(f, e.groupId) ?? e.groupId) : null;
    const key = top ?? `el:${e.id}`;
    const arr = units.get(key);
    if (arr) arr.push(e);
    else units.set(key, [e]);
  }
  for (const members of units.values()) {
    const b = selectionBBox(members);
    if (!b) continue;
    const dx = insideDelta(b.x, b.w, f.width);
    const dy = insideDelta(b.y, b.h, f.height);
    if (!dx && !dy) continue;
    for (const e of members) {
      e.x += dx;
      e.y += dy;
    }
  }
}

/** Cascade one property across the selection: the unit at rank k (in the
 *  spec's order) gets `value ⊕ delta·step_k` — step_k = k with firstFixed,
 *  else k+1. A top-level group is ONE rank (x/y translate rigidly; rotation
 *  rotates rigidly about the unit's bbox centre; style props step each
 *  ACCEPTING member from its own base value with the unit's step). Units the
 *  property doesn't apply to are excluded before ranking. Application is
 *  ABSOLUTE-FROM-BASELINE: elements are first restored from `baseline` (their
 *  state at cascade-session start; defaults to a snapshot taken now), then
 *  targets computed from those base values are written — so a live preview
 *  re-running with new parameters is idempotent, never compounding, and a
 *  mid-session property switch fully reverts the previous property's writes.
 *  Style/color writes route through setElementStyle (type guards, path
 *  cornerRadius refit, text layout invalidation); W/H through setBoxDim with
 *  the BASELINE dims as the aspect base (the f-menu live-edit lesson). Color
 *  props shift per step in OKLCh; "none"/unparseable values keep their rank
 *  but are left untouched. */
export function cascadeElements(p: Project, figId: Id, ids: Id[], spec: CascadeSpec, baseline?: Map<Id, Element>): void {
  const f = figById(p, figId);
  if (!f) return;
  // Complete the baseline (one-shot headless calls pass none), then RESTORE:
  // every targeted element returns to its baseline state in place (same z
  // slot, fresh identity — identity-keyed render memos re-run, which is the
  // correct invalidation since values change anyway).
  const base = baseline ?? new Map<Id, Element>();
  const wanted = new Set(ids);
  for (const e of f.elements) if (wanted.has(e.id) && !base.has(e.id)) base.set(e.id, structuredClone(e));
  for (let i = 0; i < f.elements.length; i++) {
    const b = wanted.has(f.elements[i].id) ? base.get(f.elements[i].id) : undefined;
    if (b) f.elements[i] = structuredClone(b);
  }
  // Units are built AFTER the restore (fresh references), ordered on restored
  // (= baseline) geometry so spatial ranks stay stable while cascading x/y.
  const units = orderUnits(
    cascadeUnits(f, ids).filter((u) => unitAccepts(u, spec.property)),
    f,
    spec.order,
    spec.reverse,
  );
  // fontSize add-deltas are authored in pt; the model stores px.
  const eff = spec.property === "fontSize" ? { ...spec, delta: (spec.delta ?? 0) * PT_TO_PX } : spec;
  units.forEach((u, rank) => {
    const step = stepOf(rank, spec.firstFixed);
    const prop = spec.property;
    if (prop === "x" || prop === "y") {
      const b = selectionBBox(u.els);
      if (!b) return;
      const anchor = prop === "x" ? b.x : b.y;
      const d = cascadeValue(anchor, eff, step) - anchor;
      if (!d) return;
      for (const e of u.els) {
        if (prop === "x") e.x += d;
        else e.y += d;
      }
    } else if (prop === "rotation") {
      // Unit rotation value = the first member's angle (single-member units:
      // exactly that element's rotation). The unit turns rigidly by the delta.
      const baseRot = u.els[0].rotation ?? 0;
      const d = cascadeValue(baseRot, eff, step) - baseRot;
      if (!d) return;
      const b = selectionBBox(u.els);
      if (!b) return;
      rotateAbout(u.els, { x: b.x + b.w / 2, y: b.y + b.h / 2 }, d);
    } else if (prop === "width" || prop === "height") {
      const el = u.els[0]; // unitAccepts pinned single-element units
      if (!("width" in el) || !("height" in el) || el.type === "path" || el.type === "line") return;
      const baseDims = { w: el.width, h: el.height };
      const cur = prop === "width" ? el.width : el.height;
      const target = clampElementValue(prop, cascadeValue(cur, eff, step));
      setBoxDim(el, prop === "width" ? "w" : "h", target, baseDims);
    } else if (isColorProp(prop)) {
      for (const e of u.els) {
        if (!memberAccepts(e, prop)) continue;
        const cur = (e as unknown as Record<string, unknown>)[prop];
        if (typeof cur !== "string") continue;
        const next = shiftOklch(cur, spec.color ?? {}, step);
        if (next != null && next !== cur) setElementStyle(p, [e.id], { [prop]: next });
      }
    } else {
      // Numeric style props: opacity / strokeWidth / cornerRadius / fontSize.
      for (const e of u.els) {
        if (!memberAccepts(e, prop)) continue;
        const rec = e as unknown as Record<string, unknown>;
        const cur = prop === "opacity" ? ((e.opacity ?? 1) as number) : ((rec[prop] ?? 0) as number);
        const target = clampElementValue(prop, cascadeValue(cur, eff, step));
        if (target !== cur) {
          if (prop.startsWith("orbit")) setModelView(p, [e.id], { [prop]: target });
          else setElementStyle(p, [e.id], { [prop]: target });
        }
      }
    }
  });
}

// --- ruler guides (Feature 11) — figure-local guide lines elements snap to ---
const roundGuides = (a?: number[]): number[] =>
  a ? [...new Set(a.map((v) => Math.round(v * 100) / 100))].sort((m, n) => m - n) : [];

/** Replace a figure's guides wholesale (either axis optional → cleared). */
export function setGuides(p: Project, figId: Id, guides: { x?: number[]; y?: number[] }): void {
  const f = figById(p, figId);
  if (!f) return;
  f.guides = { x: roundGuides(guides.x), y: roundGuides(guides.y) };
}

/** Add one guide on an axis (idempotent — dedupes to ~0.01 units). */
export function addGuide(p: Project, figId: Id, axis: "x" | "y", pos: number): void {
  const f = figById(p, figId);
  if (!f) return;
  const g = f.guides ?? {};
  f.guides = { x: roundGuides(g.x), y: roundGuides(g.y) };
  f.guides[axis] = roundGuides([...(f.guides[axis] ?? []), pos]);
}

/** Remove the guide on `axis` nearest `pos` within `tol` (world units). */
export function removeGuide(p: Project, figId: Id, axis: "x" | "y", pos: number, tol = 6): void {
  const f = figById(p, figId);
  if (!f?.guides?.[axis]) return;
  const arr = f.guides[axis]!;
  let bi = -1;
  let bd = tol;
  arr.forEach((v, i) => {
    const d = Math.abs(v - pos);
    if (d <= bd) {
      bd = d;
      bi = i;
    }
  });
  if (bi >= 0) f.guides[axis] = arr.filter((_, i) => i !== bi);
}

// ---------------------------------------------------------------------------
// Grouping / z-order / delete — registry-backed named nestable groups (P7).
// The pure tree/ancestry helpers live in groups.ts; the ops here are the only
// writers of Figure.groups + the z-contiguity invariant.
// ---------------------------------------------------------------------------

/** Splice the given members into ONE contiguous z-run anchored at the TOPMOST
 *  member's index (Figma: a new group assumes its topmost member's z), with
 *  relative order preserved. Under the invariant the insertion point is always
 *  a run boundary of any other group (a foreign run can't straddle a member). */
function spliceContiguous(f: Figure, memberIds: Set<Id>): void {
  const idx: number[] = [];
  f.elements.forEach((e, i) => {
    if (memberIds.has(e.id)) idx.push(i);
  });
  if (idx.length < 2) return;
  const top = idx[idx.length - 1];
  const block = f.elements.filter((e) => memberIds.has(e.id));
  const rest = f.elements.filter((e) => !memberIds.has(e.id));
  rest.splice(top - (idx.length - 1), 0, ...block);
  f.elements = rest;
}

export interface GroupOpts {
  /** Group name; defaults to "Group N" (N unique among the figure's defaults). */
  name?: string;
  /** Create the group nested under this existing group, and resolve the
   *  selection's units within that scope (grouping inside an entered group —
   *  the Canvas wave's caller). Ignored when unregistered. */
  parentId?: Id;
}

/** Group ≥2 top-level units — loose elements and/or WHOLE top groups — of one
 *  figure into a new named registry group. Figma ⌘G semantics: selected top
 *  groups NEST (their def gains parentId = the new gid) instead of dissolving;
 *  a partial member selection pulls in its whole group. Members are spliced
 *  into one contiguous z-run at the topmost member's index. Returns the new
 *  group id, or null when there is nothing to group. */
export function group(p: Project, ids: Id[], opts: GroupOpts = {}): Id | null {
  const idSet = new Set(ids);
  const f = p.figures.find((ff) => ff.elements.some((e) => idSet.has(e.id)));
  if (!f) return null;
  const scope = opts.parentId && groupDefs(f)[opts.parentId] ? opts.parentId : undefined;
  // Resolve the selection to distinct units at the scope level.
  const unitGroups: Id[] = [];
  const unitEls: Element[] = [];
  const seenG = new Set<Id>();
  for (const e of f.elements) {
    if (!idSet.has(e.id)) continue;
    // With a scope, only members of that scope participate.
    if (scope && !ancestorsOf(f, e.groupId).includes(scope)) continue;
    const u = unitOf(f, e, scope ?? null);
    if (u.groupId) {
      if (!seenG.has(u.groupId)) {
        seenG.add(u.groupId);
        unitGroups.push(u.groupId);
      }
    } else {
      unitEls.push(e);
    }
  }
  if (unitGroups.length + unitEls.length < 2) return null;
  const gid = newId("grp");
  const def: GroupDef = { id: gid, name: opts.name?.trim() || nextGroupName(f) };
  if (scope) def.parentId = scope;
  f.groups = f.groups ?? {};
  f.groups[gid] = def;
  for (const cg of unitGroups) f.groups[cg].parentId = gid; // nest whole child groups
  for (const e of unitEls) e.groupId = gid; // loose elements join directly
  spliceContiguous(f, new Set(membersDeep(f, gid).map((e) => e.id)));
  return gid;
}

/** Rename a registry group. Returns false when the id is unknown. */
export function renameGroup(p: Project, groupId: Id, name: string): boolean {
  const nm = name.trim();
  if (!nm) return false;
  for (const f of p.figures) {
    const g = f.groups?.[groupId];
    if (g) {
      g.name = nm;
      return true;
    }
  }
  return false;
}

/** Set a group's own hidden/locked flags (the Layers panel group eye/padlock).
 *  Members keep their individual flags; renderers combine via groups.ts
 *  effectiveHidden/effectiveLocked. Returns false when the id is unknown. */
export function setGroupState(p: Project, groupId: Id, patch: { hidden?: boolean; locked?: boolean }): boolean {
  for (const f of p.figures) {
    const g = f.groups?.[groupId];
    if (!g) continue;
    if (patch.hidden != null) {
      if (patch.hidden) g.hidden = true;
      else delete g.hidden;
    }
    if (patch.locked != null) {
      if (patch.locked) g.locked = true;
      else delete g.locked;
    }
    return true;
  }
  return false;
}

// Select-all-with-same (Feature 9). The comparable value of an element for a given
// facet — fill / stroke / font / type — or null when the facet doesn't apply.
export type MatchBy = "fill" | "stroke" | "font" | "type";
export function elementMatchValue(e: Element, by: MatchBy): string | null {
  if (by === "type") return e.type;
  if (by === "font") return e.type === "text" ? e.fontFamily : null;
  if (by === "fill") return "fill" in e ? (e as { fill: string }).fill : e.type === "text" ? e.color : null;
  return "stroke" in e ? (e as { stroke: string }).stroke : null; // stroke
}

/** Ids of every element matching `refId`'s fill/stroke/font/type, within the
 *  reference's figure (scope "figure") or the whole project (scope "project").
 *  Includes the reference. Backs the GUI "select same" + bridge select_matching. */
export function matchElements(p: Project, refId: Id, by: MatchBy, scope: "figure" | "project" = "figure"): Id[] {
  let ref: Element | null = null;
  let refFig: Figure | null = null;
  for (const f of p.figures) for (const e of f.elements) if (e.id === refId) { ref = e; refFig = f; }
  if (!ref) return [];
  const val = elementMatchValue(ref, by);
  if (val == null) return [refId];
  const figs = scope === "project" ? p.figures : refFig ? [refFig] : [];
  const out: Id[] = [];
  for (const f of figs) for (const e of f.elements) if (elementMatchValue(e, by) === val) out.push(e.id);
  return out;
}

/** Ids of every element whose `by` facet equals `value` (bridge path — no ref). */
export function matchByValue(p: Project, by: MatchBy, value: string, scope: "figure" | "project", figId?: Id): Id[] {
  const figs = scope === "project" ? p.figures : p.figures.filter((f) => f.id === figId);
  const out: Id[] = [];
  for (const f of figs) for (const e of f.elements) if (elementMatchValue(e, by) === value) out.push(e.id);
  return out;
}

// Proportional scale (Feature 5): scale `ids` about a pivot (default = their
// bbox centre) by `factor`, multiplying geometry AND stroke/corner/font weights so
// the whole mark shrinks/grows uniformly. Shares editing.scaleRemap with the GUI
// Scale tool. No-op for factor ≤ 0.
export function scaleElements(p: Project, ids: Id[], factor: number, pivot?: { x: number; y: number }): void {
  if (!(factor > 0)) return;
  const set = new Set(ids);
  for (const f of p.figures) {
    const targets = f.elements.filter((e) => set.has(e.id));
    if (!targets.length) continue;
    const ob = selectionBBox(targets);
    if (!ob) continue;
    const cx = pivot?.x ?? ob.x + ob.w / 2;
    const cy = pivot?.y ?? ob.y + ob.h / 2;
    // new bbox: same centre-relative layout, scaled about the pivot
    const nb = { x: cx + (ob.x - cx) * factor, y: cy + (ob.y - cy) * factor, w: ob.w * factor, h: ob.h * factor };
    for (const e of targets) {
      const orig = structuredClone(e);
      scaleRemap(e, orig, ob, nb);
    }
  }
}

// Smart duplicate (Feature 4): clone `ids` in their figure `count` times, each
// stamp offset by k·(dx,dy) and given fresh element + group ids (so every stamp is
// independent and regroup-safe). Returns the new ids of the LAST stamp so a
// repeat run (Ctrl+D) keeps stepping. `count` defaults to 1.
export function duplicateElements(
  p: Project,
  figId: Id,
  ids: Id[],
  opts: { dx?: number; dy?: number; count?: number } = {},
): Id[] {
  const f = figById(p, figId);
  if (!f) return [];
  const set = new Set(ids);
  const originals = f.elements.filter((e) => set.has(e.id));
  if (!originals.length) return [];
  const dx = opts.dx ?? 0;
  const dy = opts.dy ?? 0;
  const count = Math.max(1, Math.floor(opts.count ?? 1));
  let lastStamp: Id[] = [];
  for (let k = 1; k <= count; k++) {
    // Fresh remap per stamp: each stamp gets its own cloned group defs (names/
    // nesting preserved, independent identity) via the shared cloneGroupsFor.
    const grpRemap = new Map<Id, Id>();
    const cloned = cloneGroupsFor(f.groups, originals, grpRemap);
    if (Object.keys(cloned).length) {
      f.groups = f.groups ?? {};
      Object.assign(f.groups, cloned);
    }
    const stamp: Id[] = [], ids = new Map<Id, Id>();
    const copies = originals.map((e) => {
      const c = structuredClone(e);
      c.id = newId(c.type);
      ids.set(e.id, c.id);
      if (c.groupId) c.groupId = grpRemap.get(c.groupId) ?? c.groupId;
      c.x += dx * k;
      c.y += dy * k;
      stamp.push(c.id);
      return c;
    });
    reattachClones(copies, ids); // a copy follows copied drivers; one whose driver stayed behind becomes free geometry
    f.elements.push(...copies);
    lastStamp = stamp;
  }
  return lastStamp;
}

/** Dissolve groups, one level per call (Figma ⌘⇧G). Each id may be an ELEMENT
 *  id — its TOP-level group dissolves — or a GROUP id — that exact group
 *  dissolves. Dissolving moves the group's immediate element members to its
 *  parent group (or loose at top level) and reparents its child groups the
 *  same way; nested memberships inside surviving child groups are untouched.
 *  Elements with a dangling flat groupId (no registry def) simply drop it.
 *  Ends with a registry GC. */
export function ungroup(p: Project, ids: Id[]): void {
  const set = new Set(ids);
  for (const f of p.figures) {
    const defs = f.groups ?? {};
    const dissolve = new Set<Id>();
    for (const id of set) if (defs[id]) dissolve.add(id);
    let touched = dissolve.size > 0;
    for (const e of f.elements) {
      if (!set.has(e.id) || !e.groupId) continue;
      const top = topGroupOf(f, e.groupId);
      if (top) {
        dissolve.add(top);
        touched = true;
      } else {
        delete e.groupId; // dangling flat id — legacy behavior
        touched = true;
      }
    }
    if (!touched) continue;
    for (const gid of dissolve) {
      const pid = defs[gid]?.parentId;
      const parent = pid && defs[pid] ? pid : undefined;
      for (const e of f.elements)
        if (e.groupId === gid) {
          if (parent) e.groupId = parent;
          else delete e.groupId;
        }
      for (const g of Object.values(defs))
        if (g.parentId === gid) {
          if (parent) g.parentId = parent;
          else delete g.parentId;
        }
      delete defs[gid];
    }
    gcGroups(f);
  }
}

export type ZOrder = "front" | "back" | "forward" | "backward";

// The moving/sibling structure setZOrder operates on: the selection resolved
// to whole UNITS among their siblings at one nesting level (see resolveZScope).
interface ZUnit {
  key: string;
  els: Element[];
  selected: boolean;
}

/** Resolve a selection to the nesting level it moves at: `scope` = the group
 *  whose children the selected units are (null = top level), plus the unit
 *  keys that count as selected. A selection covering ALL of one group moves
 *  that GROUP among its own siblings; a partial selection inside one group
 *  moves the touched child units within it; anything else moves top units. */
function resolveZScope(f: Figure, sel: Set<Id>): { scope: Id | null; selKeys: Set<string> } {
  const targets = f.elements.filter((e) => sel.has(e.id));
  let common: Id[] | null = null;
  for (const e of targets) {
    const chain = chainOf(f, e);
    if (common === null) common = chain;
    else {
      let k = 0;
      while (k < common.length && k < chain.length && common[k] === chain[k]) k++;
      common = common.slice(0, k);
    }
    if (!common.length) break;
  }
  let scope: Id | null = common && common.length ? common[common.length - 1] : null;
  const selKeys = new Set<string>();
  if (scope && membersDeep(f, scope).every((e) => sel.has(e.id))) {
    // the whole deepest common group is selected — IT is the moving unit
    const pid = groupDefs(f)[scope].parentId;
    selKeys.add("g:" + scope);
    scope = pid && groupDefs(f)[pid] ? pid : null;
  } else {
    for (const e of targets) selKeys.add(unitKeyOf(f, e, scope));
  }
  return { scope, selKeys };
}

/** The contiguous slice of `f.elements` the scope's children occupy (whole
 *  array at top level), partitioned into sibling unit blocks in z-order. */
function zUnitsIn(f: Figure, scope: Id | null): { start: number; units: ZUnit[] } {
  let start = 0;
  let range = f.elements;
  if (scope) {
    const idx: number[] = [];
    f.elements.forEach((e, i) => {
      if (ancestorsOf(f, e.groupId).includes(scope)) idx.push(i);
    });
    if (!idx.length) return { start: 0, units: [] };
    start = idx[0];
    range = f.elements.slice(idx[0], idx[idx.length - 1] + 1);
  }
  const units: ZUnit[] = [];
  let last: ZUnit | null = null;
  for (const e of range) {
    const key = unitKeyOf(f, e, scope);
    if (last && last.key === key) {
      last.els.push(e);
      continue;
    }
    last = { key, els: [e], selected: false };
    units.push(last);
  }
  return { start, units };
}

/** Re-order elements within their figure, group-aware (P7): the selection
 *  resolves to whole UNITS (top-level groups + loose elements — or one group's
 *  child units when the ids all live inside it) and units move as intact
 *  blocks among their siblings, so no group's contiguous run ever fragments.
 *  front/back move to the ends of the sibling range; forward/backward bump one
 *  sibling step (collision-aware, like the GUI's bump). */
export function setZOrder(p: Project, figId: Id, ids: Id[], where: ZOrder): void {
  const f = figById(p, figId);
  if (!f) return;
  const sel = new Set(ids);
  if (!f.elements.some((e) => sel.has(e.id))) return;
  const { scope, selKeys } = resolveZScope(f, sel);
  const { start, units } = zUnitsIn(f, scope);
  if (!units.length) return;
  for (const u of units) u.selected = selKeys.has(u.key);
  let ordered: ZUnit[];
  if (where === "front" || where === "back") {
    const picked = units.filter((u) => u.selected);
    const rest = units.filter((u) => !u.selected);
    ordered = where === "front" ? [...rest, ...picked] : [...picked, ...rest];
  } else {
    ordered = [...units];
    const forward = where === "forward";
    const order = forward ? [...ordered.keys()].reverse() : [...ordered.keys()];
    for (const i of order) {
      const jj = forward ? i + 1 : i - 1;
      if (jj < 0 || jj >= ordered.length) continue;
      if (ordered[i].selected && !ordered[jj].selected) [ordered[i], ordered[jj]] = [ordered[jj], ordered[i]];
    }
  }
  const flat = ordered.flatMap((u) => u.els);
  f.elements.splice(start, flat.length, ...flat);
}

export function deleteElements(p: Project, ids: Id[]): void {
  const set = new Set(ids);
  for (const f of p.figures) {
    const before = f.elements.length;
    f.elements = f.elements.filter((e) => !set.has(e.id));
    if (f.elements.length !== before) gcGroups(f); // drop now-empty group defs
  }
}

/** Move elements out of whatever figure holds them INTO `toFigId` — the
 *  drag-between-frames gesture (Figma: drop an object on another frame and it
 *  becomes that frame's child), with no copy-paste-delete detour. Each element
 *  keeps its WORLD position (the two frames' offset folds into its local x/y)
 *  and takes the optional extra delta (`dx`/`dy`, figure units — the drag).
 *  The moved run lands on TOP of the destination's z-order in its original
 *  relative order, which keeps every group run contiguous. Groups travel with
 *  their members: a group whose members (deep) ALL move is re-registered on the
 *  destination under the same id — detached from any ancestor that stays
 *  behind — while an element whose immediate group only partly moves arrives
 *  loose (Figma drops the membership too). Per-panel captions keyed by a moved
 *  panel label follow it. Sources are GC'd. Returns the moved ids in z-order;
 *  empty when the destination is unknown or nothing needed to move (an id
 *  already on the destination stays put). */
export function moveElementsToFigure(
  p: Project,
  ids: Id[],
  toFigId: Id,
  opts: { dx?: number; dy?: number } = {},
): Id[] {
  const dst = figById(p, toFigId);
  if (!dst) return [];
  const want = new Set(ids);
  const dx = opts.dx ?? 0;
  const dy = opts.dy ?? 0;
  const moved: Id[] = [];
  for (const src of p.figures) {
    if (src === dst) continue;
    const moving = src.elements.filter((e) => want.has(e.id));
    if (!moving.length) continue;
    const movingIds = new Set(moving.map((e) => e.id));
    // A group transfers when every deep member moves. Transferability is
    // monotone up a chain (a parent's deep members include its child's), so an
    // element's immediate group decides its membership at the destination.
    const defs = groupDefs(src);
    const transferable = new Set<Id>();
    const seen = new Set<Id>();
    for (const e of moving)
      for (const gid of ancestorsOf(src, e.groupId)) {
        if (seen.has(gid)) continue;
        seen.add(gid);
        if (membersDeep(src, gid).every((m) => movingIds.has(m.id))) transferable.add(gid);
      }
    const ox = src.x - dst.x + dx;
    const oy = src.y - dst.y + dy;
    for (const e of moving) {
      e.x += ox;
      e.y += oy;
      if (e.groupId && !transferable.has(e.groupId)) delete e.groupId;
    }
    if (transferable.size) {
      dst.groups = dst.groups ?? {};
      for (const gid of transferable) {
        const def = structuredClone(defs[gid]);
        if (def.parentId && !transferable.has(def.parentId)) delete def.parentId;
        dst.groups[gid] = def;
      }
    }
    if (src.captions) {
      for (const id of movingIds) {
        if (!(id in src.captions)) continue;
        dst.captions = dst.captions ?? {};
        dst.captions[id] = src.captions[id];
        delete src.captions[id];
      }
    }
    src.elements = src.elements.filter((e) => !movingIds.has(e.id));
    gcGroups(src);
    dst.elements.push(...moving);
    moved.push(...movingIds);
  }
  if (moved.length) {
    // an attachment never spans figures: an end whose driver stayed behind (or left) becomes free geometry
    for (const f of [dst, ...p.figures.filter((x) => x !== dst)]) detachMissing(f.elements, new Set(f.elements.map((e) => e.id)));
    enforceZContiguity(dst);
  }
  return moved;
}

/** Move one element — or a whole GROUP (pass its registry id) — to an absolute
 *  z-index within its figure (0 = bottom; post-removal slot, as before). Backs
 *  the Layers panel drag-reorder + the `reorder` bridge/CLI verb. Group-aware
 *  (P7): a group id moves its entire contiguous run as one block; an element
 *  stays inside its own group's run; and the requested index SNAPS to the
 *  nearest slot that keeps every group's run contiguous — a foreign element
 *  can never land inside another group's run. */
export function reorderElement(p: Project, figId: Id, id: Id, toIndex: number): void {
  const f = figById(p, figId);
  if (!f) return;
  const defs = groupDefs(f);
  let block: Element[];
  let containerId: Id | undefined; // the moving unit's immediate parent group
  if (defs[id]) {
    block = membersDeep(f, id);
    const pid = defs[id].parentId;
    containerId = pid && defs[pid] ? pid : undefined;
  } else {
    const el = f.elements.find((e) => e.id === id);
    if (!el) return;
    block = [el];
    containerId = el.groupId && defs[el.groupId] ? el.groupId : undefined;
  }
  if (!block.length) return;
  const moving = new Set(block.map((e) => e.id));
  const rest = f.elements.filter((e) => !moving.has(e.id));
  // groups the insertion slot MUST stay inside (the moving unit's ancestors)
  const need = new Set(ancestorsOf(f, containerId));
  // every registered group's remaining deep-member span within `rest`
  const spans = new Map<Id, { a: number; b: number }>();
  rest.forEach((e, i) => {
    for (const gid of ancestorsOf(f, e.groupId)) {
      const s = spans.get(gid);
      if (!s) spans.set(gid, { a: i, b: i });
      else s.b = i;
    }
  });
  const valid = (s: number): boolean => {
    for (const [gid, r] of spans) {
      if (need.has(gid)) {
        if (s < r.a || s > r.b + 1) return false; // must stay inside own container
      } else if (s > r.a && s <= r.b) {
        return false; // would split a foreign run
      }
    }
    return true;
  };
  const want = Math.max(0, Math.min(rest.length, Math.round(toIndex)));
  let slot = -1;
  for (let d = 0; d <= rest.length && slot < 0; d++) {
    for (const cand of d === 0 ? [want] : [want - d, want + d]) {
      if (cand < 0 || cand > rest.length) continue;
      if (valid(cand)) {
        slot = cand;
        break;
      }
    }
  }
  if (slot < 0) return; // no legal slot (degenerate registry) — leave as-is
  rest.splice(slot, 0, ...block);
  f.elements = rest;
}

/** Set W or H on a box element; when its aspect ratio is locked (the chain
 *  toggle next to W/H), scale the other dimension proportionally. Reading the
 *  ratio from the element just before writing keeps it stable across a scrub
 *  (both dimensions stay in proportion). Encodes the FIG-10 text-sizing rules:
 *  a manual W on a hugging text box switches it to "auto-h" (wrap at that
 *  width, height hugs); a manual H pins the box "fixed" — otherwise
 *  applyTextLayout would re-hug and overwrite the typed value. Backs the
 *  Inspector W/H fields AND the FluxFig-menu w/h keys (the menu writing
 *  width/height directly was the aspect-lock bypass bug).
 *  `base` — pre-edit dims for callers that apply LIVE per keystroke (the
 *  FluxFig menu's on:input): without it, re-deriving the ratio from a
 *  half-typed value ("1", "14", "140") collapses it toward 1:1. */
export function setBoxDim(el: Element, which: "w" | "h", v: number, base?: { w: number; h: number }): void {
  if (!("width" in el) || !("height" in el) || el.type === "path" || el.type === "line") return;
  v = Math.max(1, v);
  if (el.type === "text") {
    if (which === "h") el.sizing = "fixed";
    else if (el.sizing === "auto") el.sizing = "auto-h";
  }
  if (el.lockAspect) {
    const bw = base?.w ?? el.width;
    const bh = base?.h ?? el.height;
    if (which === "w") {
      const r = bw > 0 ? bh / bw : 1;
      el.width = v;
      el.height = Math.max(1, v * r);
    } else {
      const r = bh > 0 ? bw / bh : 1;
      el.height = v;
      el.width = Math.max(1, v * r);
    }
  } else if (which === "w") el.width = v;
  else el.height = v;
}

export function setPlotLayoutMode(project:Project,elIds:string[],mode:"stretch"|null):void {
  if(!elIds.length)throw new Error("Choose at least one plot");
  if(mode!==null&&mode!=="stretch")throw new Error("Layout mode must be auto or stretch");
  const elements=elIds.map(id=>project.figures.flatMap(f=>f.elements).find(e=>e.id===id));
  if(elements.some(e=>e?.type!=="plot"))throw new Error("Every layout target must be a plot");
  for(const e of elements)if(e?.type==="plot"){if(mode)e.layoutMode=mode;else delete e.layoutMode;}
}
/** Plot layout operations are loaded only when invoked; the editor shell stays cold. */
export const loadPlotRelayoutOps=()=>import('./plot/relayout/ops');

// ---------------------------------------------------------------------------
// Styling — element-level + semantic-plot per-part overrides
// ---------------------------------------------------------------------------
export interface ElementStylePatch {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  color?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  fontStyle?: "normal" | "italic";
  underline?: boolean;
  lineHeight?: number;
  sizing?: "auto" | "auto-h" | "fixed";
  align?: TextAlign;
  /** Vertical arrangement in the box; "top" is the absence of the prop. */
  valign?: TextVAlign;
  /** Canvas px; 0 is the absence of the prop (files stay free of noise). */
  paragraphSpacing?: number;
  /** Canvas px tracking; 0 is the absence of the prop. May be negative. */
  letterSpacing?: number;
  cornerRadius?: number;
  // line/arrow (figure-v1: Figma-parity stroke controls). Arrows also apply to
  // OPEN paths (same semantics).
  cap?: "butt" | "round" | "square";
  arrowStart?: boolean;
  arrowEnd?: boolean;
  arrowStyle?: "filled" | "vee";
  arrowSize?: number;
  /** Dash pattern in canvas px for the four stroked primitives; [] = solid. */
  dash?: number[];
  /** Per-channel alpha 0–1 (fill: rect/ellipse/path; stroke: those + line).
   *  1 removes the property — opaque is the absence. */
  fillOpacity?: number;
  strokeOpacity?: number;
  /** Colormap gradients (2026-09-16): set one, or null to return to the solid
   *  colour. A solid `fill` / `stroke` / `color` patch also clears its map. */
  fillMap?: GradientFill | null;
  strokeMap?: GradientFill | null;
  rotation?: number;
  flipX?: boolean;
  flipY?: boolean;
  locked?: boolean;
  hidden?: boolean;
  lockAspect?: boolean;
  name?: string;
}

// Patch keys that change text layout/metrics — a patch touching any of them
// invalidates the derived wrap cache (`lines`); the GUI seams then reflow
// (text.ts reflowTexts) while headless callers stay correct via the fallback.
const TEXT_LAYOUT_KEYS = ["fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "sizing", "letterSpacing", "paragraphSpacing"] as const;
// Font-identity keys: manually editing one DETACHES a linked named style
// (color/align detach only when the style actually defines them).
const FONT_KEYS = new Set(["fontFamily", "fontSize", "fontWeight", "fontStyle", "underline", "lineHeight"]);

/** Drop a stale derived wrap cache (pure cache invalidation, DOM-free).
 *  WS-12: a WRAPPING element (auto-h/fixed) whose cache we just killed will
 *  render UNWRAPPED headless until a GUI re-measures — flag it so headless
 *  render/export paths can warn instead of silently diverging ("auto" hugs
 *  its hard lines, so nothing is lost there). applyTextLayout clears it. */
function invalidateTextLayout(e: Element): void {
  if (e.type !== "text") return;
  delete e.lines;
  delete e.lineWidths; // the widths describe THOSE lines and nothing else
  if (e.sizing === "auto-h" || e.sizing === "fixed") e.needsLayout = true;
}

// Optional named-style props: editing one detaches ONLY when the linked style
// actually defines it (the color/align rule, extended to the arrangement props).
const OPTIONAL_STYLE_KEYS = ["color", "align", "valign", "letterSpacing", "paragraphSpacing"] as const;

/** Detach a linked named style when a manual edit overrides it: any font-prop
 *  key always detaches; the optional props only if the linked style defines them. */
export function detachOnManualEdit(p: Project, e: TextElement, keys: Iterable<string>): void {
  if (!e.styleId) return;
  const st = p.textStyles?.find((s) => s.id === e.styleId);
  const definedOptional = (k: string) =>
    (OPTIONAL_STYLE_KEYS as readonly string[]).includes(k) && (st as Record<string, unknown> | undefined)?.[k] != null;
  for (const k of keys) {
    if (FONT_KEYS.has(k) || definedOptional(k)) {
      delete e.styleId;
      return;
    }
  }
}

// Sanitized channel-alpha write: clamp to 0–1; opaque deletes the property.
function setChannelOpacity(e: { fillOpacity?: number; strokeOpacity?: number }, key: "fillOpacity" | "strokeOpacity", v: number): void {
  if (!Number.isFinite(v)) return;
  const c = Math.min(1, Math.max(0, v));
  if (c >= 1) delete e[key];
  else e[key] = c;
}

// Sanitized dash write: keep only finite non-negative values; empty → solid
// (the property is deleted so files don't accumulate `dash: []` noise).
function setDash(e: { dash?: number[] }, dash: number[]): void {
  const clean = dash.filter((v) => Number.isFinite(v) && v >= 0);
  if (clean.length && clean.some((v) => v > 0)) e.dash = clean;
  else delete e.dash;
}

/** Apply a style patch to a set of elements, assigning only the props valid for
 *  each element type (mirrors applyColor/setOpacity/setStrokeWidth in colors.ts). */
export function setElementStyle(p: Project, ids: Id[], patch: ElementStylePatch): void {
  const set = new Set(ids);
  const layoutTouched = TEXT_LAYOUT_KEYS.some((k) => patch[k] != null);
  for (const f of p.figures)
    for (const e of f.elements) {
      if (!set.has(e.id)) continue;
      if (e.type === "text" || e.type === "rect" || e.type === "ellipse" || e.type === "path") {
        if (patch.fillMap !== undefined) {
          if (patch.fillMap) e.fillMap = { ...patch.fillMap, stops: [...(patch.fillMap.stops ?? [])] };
          else delete e.fillMap;
        } else if (patch.fill != null || (e.type === "text" && patch.color != null)) delete e.fillMap;
      }
      if (e.type === "line" || e.type === "rect" || e.type === "ellipse" || e.type === "path") {
        if (patch.strokeMap !== undefined) {
          if (patch.strokeMap) e.strokeMap = { ...patch.strokeMap, stops: [...(patch.strokeMap.stops ?? [])] };
          else delete e.strokeMap;
        } else if (patch.stroke != null) delete e.strokeMap;
      }
      if (patch.opacity != null) e.opacity = patch.opacity;
      if (patch.rotation != null) e.rotation = patch.rotation;
      if (patch.flipX != null) e.flipX = patch.flipX;
      if (patch.flipY != null) e.flipY = patch.flipY;
      if (patch.locked != null) e.locked = patch.locked;
      if (patch.hidden != null) e.hidden = patch.hidden;
      if (patch.lockAspect != null) e.lockAspect = patch.lockAspect;
      if (patch.name != null) e.name = patch.name;
      if (e.type === "text") {
        if (patch.color != null) e.color = patch.color;
        if (patch.fontFamily != null) e.fontFamily = patch.fontFamily;
        if (patch.fontSize != null) e.fontSize = patch.fontSize;
        if (patch.fontWeight != null) e.fontWeight = patch.fontWeight;
        if (patch.fontStyle != null) e.fontStyle = patch.fontStyle;
        if (patch.underline != null) e.underline = patch.underline;
        if (patch.lineHeight != null) e.lineHeight = patch.lineHeight;
        if (patch.sizing != null) e.sizing = patch.sizing;
        if (patch.align != null) {
          e.align = patch.align;
          // Justification is defined against a WRAP WIDTH, and a hugging box has
          // none — its width follows the text, so nothing ever wraps and the
          // choice would be a silent no-op (the 2026-09-18 "justify does not
          // work" report). Asking for it makes the box's current width authored
          // (`auto-h`, the same flip a manual W applies in setBoxDim): nothing
          // moves now — the hugged width still fits every line — but narrowing
          // the box or typing on now wraps, and wrapped lines justify.
          if (patch.align === "justify" && (e.sizing === "auto" || !e.sizing) && patch.sizing == null) {
            e.sizing = "auto-h";
            invalidateTextLayout(e);
          }
        }
        // The arrangement props store their DEFAULT as absence, so a reset
        // leaves the file exactly as it was before the property existed.
        if (patch.valign != null) {
          if (patch.valign === "top") delete e.valign;
          else e.valign = patch.valign;
        }
        if (patch.paragraphSpacing != null) {
          if (patch.paragraphSpacing === 0) delete e.paragraphSpacing;
          else e.paragraphSpacing = patch.paragraphSpacing;
        }
        if (patch.letterSpacing != null) {
          if (patch.letterSpacing === 0) delete e.letterSpacing;
          else e.letterSpacing = patch.letterSpacing;
        }
        if (patch.fontWeight != null || patch.fontStyle != null || patch.underline != null) pruneTextRuns(e);
        if (layoutTouched) invalidateTextLayout(e);
        detachOnManualEdit(p, e, Object.keys(patch).filter((k) => (patch as Record<string, unknown>)[k] != null));
      } else if (e.type === "line") {
        if (patch.stroke != null) e.stroke = patch.stroke;
        if (patch.strokeWidth != null) e.strokeWidth = patch.strokeWidth;
        if (patch.cap != null) e.cap = patch.cap;
        if (patch.arrowStart != null) e.arrowStart = patch.arrowStart;
        if (patch.arrowEnd != null) e.arrowEnd = patch.arrowEnd;
        if (patch.arrowStyle != null) e.arrowStyle = patch.arrowStyle;
        if (patch.arrowSize != null) e.arrowSize = Math.max(0.5, patch.arrowSize);
        if (patch.dash != null) setDash(e, patch.dash);
        if (patch.strokeOpacity != null) setChannelOpacity(e, "strokeOpacity", patch.strokeOpacity);
      } else if (e.type === "rect" || e.type === "ellipse" || e.type === "path") {
        if (patch.fill != null) e.fill = patch.fill;
        if (patch.stroke != null) e.stroke = patch.stroke;
        if (patch.strokeWidth != null) e.strokeWidth = patch.strokeWidth;
        if (e.type === "rect" && patch.cornerRadius != null) e.cornerRadius = patch.cornerRadius;
        if (patch.dash != null) setDash(e, patch.dash);
        if (patch.fillOpacity != null) setChannelOpacity(e, "fillOpacity", patch.fillOpacity);
        if (patch.strokeOpacity != null) setChannelOpacity(e, "strokeOpacity", patch.strokeOpacity);
        if (e.type === "path") {
          // Arrowheads on OPEN paths — the same flags as lines. Meaningless on
          // closed paths (renderer ignores them there), but stored regardless
          // so a close→reopen round trip keeps them.
          if (patch.arrowStart != null) e.arrowStart = patch.arrowStart;
          if (patch.arrowEnd != null) e.arrowEnd = patch.arrowEnd;
          if (patch.arrowStyle != null) e.arrowStyle = patch.arrowStyle;
          if (patch.arrowSize != null) e.arrowSize = Math.max(0.5, patch.arrowSize);
          if (patch.cap != null) e.cap = patch.cap;
          if (patch.cornerRadius != null) {
            e.cornerRadius = Math.max(0, patch.cornerRadius);
            // Adopt legacy d-only geometry so the fillets apply to real nodes.
            // This also guarantees a radius-bearing path ALWAYS carries nodes,
            // so pathToNodes(d) can never re-ingest fillets as skeleton.
            if (!e.nodes || !e.nodes.length) e.nodes = pathToNodes(e.d);
            refitPath(e); // re-emits d through pathD with the new radius
          }
        }
      }
    }
}

/** Set or clear an element's crop window (image/plot), Figma-style: the
 *  content→canvas mapping is PRESERVED (content stays pinned on the canvas) —
 *  the element box follows the window. `crop` is in intrinsic content px
 *  (assetDisplaySize units: SVG CSS px, PNG natural×96/dpi); it is clamped
 *  inside the content, floored at 1 px, and NORMALIZED (a full-content window
 *  is stored as "no crop"). `null` resets: the box returns to the full content
 *  at the current content scale (x=Ox, width=dispW·kx — the gesture's inverse).
 *  Backs the ctrl-drag gesture commit, the Inspector/FluxFigMenu Reset crop,
 *  and the set_crop bridge/CLI/MCP verbs. Returns true when a target was found. */
export function setCrop(p: Project, id: Id, crop: CropRect | null): boolean {
  for (const f of p.figures)
    for (const e of f.elements) {
      // fluximg: crop is the viewport in image pixels (level 0), the same units assetDisplaySize gives it (k = 1).
      if (e.id !== id || (e.type !== "image" && e.type !== "plot" && e.type !== "fluximg")) continue;
      const disp = assetDisplaySize(p, e.assetId);
      if (!disp) {
        // Unsized/missing asset: no mapping to preserve — raw write (degraded).
        if (crop) e.crop = { ...crop };
        else delete e.crop;
        return true;
      }
      const crop0: CropRect = e.crop ?? { x: 0, y: 0, width: disp.width, height: disp.height };
      const kx = crop0.width > 0 ? e.width / crop0.width : 1;
      const ky = crop0.height > 0 ? e.height / crop0.height : 1;
      // Content position on canvas, per axis (flip mirrors the mapping about
      // the box — editing.ts cropRemap doc): unflipped screenX(u) = ox + u·kx;
      // flipX screenX(u) = sx − u·kx. Window [x, x+w] ⇒ box left edge:
      const ox = e.x - crop0.x * kx;
      const oy = e.y - crop0.y * ky;
      const sx = e.x + e.width + crop0.x * kx;
      const sy = e.y + e.height + crop0.y * ky;
      const leftFor = (x: number, w: number) => (e.flipX ? sx - (x + w) * kx : ox + x * kx);
      const topFor = (y: number, h: number) => (e.flipY ? sy - (y + h) * ky : oy + y * ky);
      if (crop) {
        const w = Math.min(Math.max(crop.width, 1), disp.width);
        const h = Math.min(Math.max(crop.height, 1), disp.height);
        const x = Math.min(Math.max(crop.x, 0), disp.width - w);
        const y = Math.min(Math.max(crop.y, 0), disp.height - h);
        const EPS = 1e-6;
        const full = x <= EPS && y <= EPS && w >= disp.width - EPS && h >= disp.height - EPS;
        e.x = leftFor(x, w);
        e.y = topFor(y, h);
        e.width = w * kx;
        e.height = h * ky;
        if (full) delete e.crop;
        else e.crop = { x, y, width: w, height: h };
      } else {
        if (!e.crop) return true; // already showing the full content
        e.x = leftFor(0, disp.width);
        e.y = topFor(0, disp.height);
        e.width = disp.width * kx;
        e.height = disp.height * ky;
        delete e.crop;
      }
      return true;
    }
  return false;
}

/** The ONE element-level override-merge core (figure editor + the slide
 *  module's set_part_style share it — twin-engine). Merges `patch` into the
 *  part's id-keyed override; a null/undefined value DELETES that key; an
 *  override left empty is removed entirely. */
export function mergePartOverride(
  el: SemanticPlotElement | Model3dElement,
  partId: string,
  patch: Record<string, string | number | boolean | null | undefined>,
): void {
  const cur = { ...(el.overrides && Object.hasOwn(el.overrides, partId) ? el.overrides[partId] : {}) } as Record<string, string | number | boolean>;
  for (const [k, v] of Object.entries(patch)) {
    if (v == null) delete cur[k];
    else cur[k] = v;
  }
  const overrides: Record<string, PartOverride> = Object.assign(Object.create(null), el.overrides);
  if (Object.keys(cur).length === 0) delete overrides[partId];
  else overrides[partId] = cur as PartOverride;
  if (Object.keys(overrides).length === 0) delete el.overrides; else el.overrides = overrides;
}

/** Merge a data view per axis. Callers holding a manifest pass its axes so
 * generator defaults normalize to absence. Empty axes reset; null resets all.
 * The new view object preserves the canvas mount's copy-on-write fast path. */
export function setPlotView(p: Project, elementId: Id, patch: Partial<PlotView> | null, defaults?: FluxPlotManifest["axes"][number]): void {
  for (const f of p.figures) for (const el of f.elements) {
    if (el.id !== elementId || el.type !== "plot") continue;
    if (patch === null) { delete el.view; continue; }
    const view: PlotView = structuredClone(el.view ?? {});
    for (const key of ["x", "y", "y2", "x2"] as const) {
      if (!(key in patch)) continue;
      const value = patch[key];
      if (!value || !Object.keys(value).length) { delete view[key]; continue; }
      const axis = { ...view[key], ...value };
      const def = (defaults as unknown as Record<string, { domain: number[]; scale: string } | undefined> | undefined)?.[key];
      if (axis.domain === undefined || def && axis.domain[0] === def.domain[0] && axis.domain[1] === def.domain[1]) delete axis.domain;
      else axis.domain = [...axis.domain];
      if (axis.scale === undefined || axis.scale === def?.scale) delete axis.scale;
      if (axis.domain || axis.scale) view[key] = axis; else delete view[key];
    }
    if (view.x || view.y || view.y2 || view.x2) el.view = view; else delete el.view;
  }
}

/** Merge a live colour-scale edit for one of a plot's scales (manifest colorScales[].id).
 *  Callers holding the manifest's record pass it so values equal to the generated ones
 *  normalize to absence (an untouched file stays byte-identical); `null` resets the
 *  scale. Mirrors setPlotView. */
export function setPlotColorScale(p: Project, elementId: Id, scaleId: string, patch: Partial<ColorScaleView> | null, defaults?: FluxPlotColorScale): void {
  for (const f of p.figures) for (const el of f.elements) {
    if (el.id !== elementId || el.type !== "plot") continue;
    const all: Record<string, ColorScaleView> = structuredClone(el.colorScale ?? {});
    if (patch === null) delete all[scaleId];
    else {
      const view: ColorScaleView = { ...all[scaleId] };
      if ("cmap" in patch) { if (patch.cmap == null) delete view.cmap; else view.cmap = patch.cmap; }
      if ("reversed" in patch) { if (patch.reversed) view.reversed = true; else delete view.reversed; }
      if ("extend" in patch) { if (patch.extend == null) delete view.extend; else view.extend = patch.extend; }
      if (patch.norm) {
        const norm = { ...view.norm } as Record<string, unknown>;
        for (const [k, v] of Object.entries(patch.norm)) { if (v == null) delete norm[k]; else norm[k] = v; }
        view.norm = norm as ColorScaleView["norm"];
      }
      if (defaults) {
        // generator defaults normalize to absence
        const d = defaults;
        if (typeof view.cmap === "string" && view.cmap === d.colormap.name) delete view.cmap;
        if (view.cmap && typeof view.cmap === "object" && view.cmap.lut.length === d.colormap.N
            && view.cmap.lut.every((c, i) => { const l = c.toLowerCase(); return l === d.colormap.lut[i] || l === d.colormap.lut[i].slice(0, 7); })) delete view.cmap;
        if (view.extend === d.norm.extend) delete view.extend;
        if (view.norm) {
          const n = view.norm as Record<string, unknown>, dn = d.norm as Record<string, unknown>;
          if (n.kind === d.norm.kind) delete n.kind;
          if (n.kind === undefined) for (const k of ["vmin", "vmax", "vcenter", "gamma", "linthresh", "linscale"]) if (n[k] !== undefined && n[k] === dn[k]) delete n[k];
        }
      }
      if (view.norm && !Object.keys(view.norm).length) delete view.norm;
      if (Object.keys(view).length) all[scaleId] = view; else delete all[scaleId];
    }
    if (Object.keys(all).length) el.colorScale = all; else delete el.colorScale;
  }
}

/** Write a per-part override onto a semantic plot, keyed by stable semantic id
 *  (e.g. "control.line"). Survives regeneration (ids are deterministic).
 *  Extracted from colors.ts `applyPartStyleTo`. */
/** Whether a plot's scaffold ink follows the deck theme (plan B1). `null` restores the host
 *  default (on for slides, off in Paper / Figure), so an untouched element stays byte-identical. */
export function setPlotFollowTheme(p: Project, elementId: Id, follow: boolean | null): void {
  for (const f of p.figures) for (const el of f.elements) {
    if (el.id !== elementId || el.type !== "plot") continue;
    if (follow === null) delete el.followTheme; else el.followTheme = follow;
  }
}

export function setPartOverride(p: Project, elementId: Id, partId: string, patch: PartOverride, manifest?: FluxPlotManifest): void {
  for (const f of p.figures)
    for (const e of f.elements) {
      if (e.id !== elementId || (e.type !== "plot" && e.type !== "model3d")) continue;
      mergePartOverride(e, partId, patch);
      // plan F6: recolouring a series' whole line / points / area reaches its legend swatch too
      // (the key stays honest); one bar or one point is a highlight and leaves the key alone
      if (e.type !== "plot") continue;
      const mirror = swatchMirror(patch);
      if (!mirror) continue;
      const m = manifest ?? readStore(plotManifests)[e.assetId];
      const series = seriesPrimaryOf(m, partId);
      if (!series) continue;
      for (const swatch of legendSwatchesOf(m, series)) if (swatch !== partId) mergePartOverride(e, swatch, mirror);
    }
}

/** Show or hide one plot part — THE eye toggle (the X-ray's eyes, the canvas's `x` on a
 *  drilled part). It normalises the part's subtree (rowContext.hiddenToggleWrites): hiding
 *  or showing Tick labels hides or shows every tick label, and showing one tick label inside
 *  hidden tick labels draws it. Rendering applies override keys in order (applyOverrides:
 *  the later wins), so such an exception moves after the ancestor it overrules
 *  (hiddenNeedsReorder) — the only time a toggle reorders keys. Models keep their own
 *  lineage rule (a plain override). */
export function setPartHidden(p: Project, elementId: Id, partId: string, hide: boolean, manifest?: FluxPlotManifest): void {
  for (const f of p.figures)
    for (const e of f.elements) {
      if (e.id !== elementId) continue;
      if (e.type === "model3d") { mergePartOverride(e, partId, { hidden: hide }); continue; }
      // An image's layer (W8 X-ray eye): its visibility in the view (at a slide step, the capture makes it that step's fade).
      // An image's objects have no visibility of their own.
      if (e.type === "fluximg") { if (partId.startsWith("layer:")) e.view = patchView(e.view, { layers: { [partId.slice(6)]: { visible: !hide } } }); continue; }
      if (e.type !== "plot") continue;
      const m = manifest ?? readStore(plotManifests)[e.assetId];
      for (const [key, hidden] of Object.entries(hiddenToggleWrites(m, e.overrides, partId, hide))) mergePartOverride(e, key, { hidden });
      if (e.overrides && hiddenNeedsReorder(m, e.overrides, partId)) {
        const own = e.overrides[partId];
        const reordered: Record<string, PartOverride> = Object.assign(Object.create(null), e.overrides);
        delete reordered[partId];
        reordered[partId] = own;
        e.overrides = reordered;
      }
    }
}

/** One colour for every part of a series and its legend swatch (plan B2): the line's stroke,
 *  the markers' faces and edges, the bars' fills … as `plot/seriesColor` names them. `null`
 *  clears exactly those keys. Returns the per-part patch written, or throws for an unknown or
 *  colour-mapped series. */
export function setSeriesColor(p: Project, elementId: Id, manifest: FluxPlotManifest | undefined, seriesId: string, color: string | null): Record<string, PartOverride> {
  const issue = seriesColorIssue(manifest, seriesId);
  if (issue) throw new Error(issue);
  const patch = seriesColorPatch(manifest, seriesId, color);
  for (const f of p.figures) for (const e of f.elements) {
    if (e.id !== elementId || e.type !== "plot") continue;
    for (const [partId, q] of Object.entries(patch)) mergePartOverride(e, partId, q);
  }
  return patch;
}

// ---------------------------------------------------------------------------
// Text styling — B/I/U toggles + named text styles (Project.textStyles)
// ---------------------------------------------------------------------------
export type TextToggle = "bold" | "italic" | "underline";

/** Toggle bold/italic/underline across the selected TEXT elements: if every
 *  text already has it, turn it off everywhere; else turn it on everywhere
 *  (Figma/Docs semantics). Detaches linked named styles (manual font edit).
 *  DOM-free — GUI callers reflow after (text.ts reflowTexts). */
export function toggleTextStyle(p: Project, ids: Id[], which: TextToggle): void {
  const set = new Set(ids);
  const texts: TextElement[] = [];
  for (const f of p.figures)
    for (const e of f.elements) if (set.has(e.id) && e.type === "text") texts.push(e);
  if (!texts.length) return;
  const isOn = (e: TextElement) =>
    which === "bold" ? e.fontWeight >= 600 : which === "italic" ? e.fontStyle === "italic" : !!e.underline;
  const allOn = texts.every(isOn);
  for (const e of texts) {
    if (which === "bold") e.fontWeight = allOn ? 400 : 700;
    else if (which === "italic") e.fontStyle = allOn ? "normal" : "italic";
    else e.underline = !allOn;
    pruneTextRuns(e); // a range that now merely restates the element says nothing
    if (which !== "underline") invalidateTextLayout(e); // bold/italic change metrics
    detachOnManualEdit(p, e, [which === "bold" ? "fontWeight" : which === "italic" ? "fontStyle" : "underline"]);
  }
}

/** Re-normalize `runs` against the element's own font and DELETE the field when
 *  nothing is left to say — italicising a whole box makes an italic word inside
 *  it redundant, and the default has to stay absence. */
export function pruneTextRuns(e: TextElement): void {
  if (!e.runs) return;
  const runs = normalizeRuns(e.runs, e.text.length, elementFlags(e));
  if (runs.length) e.runs = runs;
  else delete e.runs;
}

/**
 * Toggle bold/italic/underline over ONE text element's character range —
 * the inline editor's selection. An empty or collapsed range is a no-op, so a
 * caller can route a chord here unconditionally and fall back to the
 * whole-element toggle itself. DOM-free: the GUI reflows after (bold changes
 * metrics, so the wrap cache is invalidated here).
 */
export function toggleTextRunStyle(p: Project, id: Id, from: number, to: number, which: TextToggle): void {
  const e = textById(p, id);
  if (!e) return;
  const runs = toggleRunRange(e, from, to, which);
  const before = JSON.stringify(e.runs ?? []);
  if (runs.length) e.runs = runs;
  else delete e.runs;
  if (JSON.stringify(e.runs ?? []) === before) return;
  if (which !== "underline") invalidateTextLayout(e);
  // No named-style detach (2026-09-25): runs are a separate layer over the
  // element's BASE look — absolute flags, pruned when they restate the base —
  // and a later change to the linked style never overwrites them, so there is
  // nothing to protect. Detaching here silently unlinked a "Body" caption from
  // Body for bolding one word; only the whole-box toggle (toggleTextStyle)
  // changes element properties and keeps its detach.
}

/** Toggle superscript / subscript over ONE text element's range [from, to).
 *  There is no whole-element script: every character selected means a run over
 *  all of them. Changes advances (smaller glyphs), so the wrap cache goes. */
export function toggleTextRunScript(p: Project, id: Id, from: number, to: number, which: "super" | "sub"): void {
  const e = textById(p, id);
  if (!e) return;
  const before = JSON.stringify(e.runs ?? []);
  const runs = toggleScriptRange(e, from, to, which);
  if (runs.length) e.runs = runs;
  else delete e.runs;
  if (JSON.stringify(e.runs ?? []) === before) return;
  invalidateTextLayout(e);
  // No named-style detach: scripts are relative to the element's size (see
  // toggleTextRunStyle).
}

/** Paint ONE text element's character range [from, to) with `color`, or with
 *  null hand it back to the element's color. Metric-neutral: no re-wrap. */
export function setTextRunColor(p: Project, id: Id, from: number, to: number, color: string | null): void {
  const e = textById(p, id);
  if (!e) return;
  const runs = setRunColor(e, from, to, color);
  if (runs.length) e.runs = runs;
  else delete e.runs;
  // No named-style detach: a coloured range overrides the base colour only
  // where it lies (see toggleTextRunStyle).
}

const textById = (p: Project, id: Id): TextElement | null => {
  for (const f of p.figures)
    for (const e of f.elements) if (e.id === id && e.type === "text") return e;
  return null;
};

export function textStyleById(p: Project, styleId: Id): TextStyle | null {
  return p.textStyles?.find((s) => s.id === styleId) ?? null;
}

/** Write a named style's props onto a text element + link it. Optional props
 *  (underline/lineHeight/color/align/valign/letterSpacing/paragraphSpacing)
 *  apply only when the style defines them. */
function assignTextStyle(e: TextElement, st: TextStyle): void {
  e.fontFamily = st.fontFamily;
  e.fontSize = st.fontSize;
  e.fontWeight = st.fontWeight;
  e.fontStyle = st.fontStyle;
  if (st.underline != null) e.underline = st.underline;
  if (st.lineHeight != null) e.lineHeight = st.lineHeight;
  if (st.color != null) e.color = st.color;
  if (st.align != null) e.align = st.align;
  if (st.valign != null) e.valign = st.valign;
  if (st.letterSpacing != null) e.letterSpacing = st.letterSpacing;
  if (st.paragraphSpacing != null) e.paragraphSpacing = st.paragraphSpacing;
  e.styleId = st.id;
  pruneTextRuns(e); // the style set the element's font; a range restating it says nothing
  invalidateTextLayout(e); // metrics changed — GUI reflows, headless falls back
}

/** Create a named text style (id auto-generated unless supplied; a supplied id
 *  that already exists gets its definition REPLACED — copy-on-apply from the
 *  global library uses this to stay idempotent). Returns the style. */
export function createTextStyle(p: Project, def: Omit<TextStyle, "id"> & { id?: Id }): TextStyle {
  const st: TextStyle = { ...def, id: def.id ?? newId("ts") };
  p.textStyles = p.textStyles ?? [];
  const i = p.textStyles.findIndex((s) => s.id === st.id);
  if (i >= 0) p.textStyles[i] = st;
  else p.textStyles.push(st);
  return st;
}

/** Snapshot an element's text properties as a new named style and link the
 *  element to it ("New style from selection"). Captures color + align too —
 *  a from-selection style is a complete look. */
export function textStyleFromElement(p: Project, elementId: Id, name: string): TextStyle | null {
  const e = textById(p, elementId);
  if (!e) return null;
  const st = createTextStyle(p, {
    name,
    fontFamily: e.fontFamily,
    fontSize: e.fontSize,
    fontWeight: e.fontWeight,
    fontStyle: e.fontStyle,
    ...(e.underline != null ? { underline: e.underline } : {}),
    ...(e.lineHeight != null ? { lineHeight: e.lineHeight } : {}),
    color: e.color,
    align: e.align,
    ...(e.valign != null ? { valign: e.valign } : {}),
    ...(e.letterSpacing != null ? { letterSpacing: e.letterSpacing } : {}),
    ...(e.paragraphSpacing != null ? { paragraphSpacing: e.paragraphSpacing } : {}),
  });
  e.styleId = st.id;
  return st;
}

/** Patch a named style and RE-APPLY it to every linked element (live link). */
export function updateTextStyle(p: Project, styleId: Id, patch: Partial<Omit<TextStyle, "id">>): void {
  const st = textStyleById(p, styleId);
  if (!st) return;
  Object.assign(st, patch);
  for (const f of p.figures)
    for (const e of f.elements)
      if (e.type === "text" && e.styleId === styleId) assignTextStyle(e, st);
}

export function renameTextStyle(p: Project, styleId: Id, name: string): void {
  const st = textStyleById(p, styleId);
  if (st) st.name = name;
}

/** Delete a named style. Linked elements KEEP their current properties and
 *  simply drop the link. */
export function deleteTextStyle(p: Project, styleId: Id): void {
  if (!p.textStyles) return;
  p.textStyles = p.textStyles.filter((s) => s.id !== styleId);
  for (const f of p.figures)
    for (const e of f.elements)
      if (e.type === "text" && e.styleId === styleId) delete e.styleId;
}

/** Apply a named style to the given elements (text elements only): sets the
 *  style's defined props + links styleId. DOM-free — GUI reflows after. */
export function applyTextStyle(p: Project, ids: Id[], styleId: Id): number {
  const st = textStyleById(p, styleId);
  if (!st) return 0;
  const set = new Set(ids);
  let n = 0;
  for (const f of p.figures)
    for (const e of f.elements)
      if (set.has(e.id) && e.type === "text") {
        assignTextStyle(e, st);
        n++;
      }
  return n;
}

// ---------------------------------------------------------------------------
// Panel labels — auto-letter (a, b, c …) by reading order (extracted from store)
// ---------------------------------------------------------------------------
/** Reading-order rows come from the PANELS, not the label y alone: each label
 *  adopts its nearest panel's vertical extent and labels whose extents overlap
 *  share a row. A fixed y-bucket mis-letters mixed-height row-mates (a 19-unit
 *  top offset bucketed two same-row panels apart → "f, e"). Returns whether any
 *  letter actually changed so callers can report a no-op instead of "✓ labeled". */
/** Distance from a label to the panel it plausibly MARKS — the panel's
 *  top-left region, never the whole bbox. A label measures against a panel's
 *  TOP edge only: with whole-bbox distance, a row-2 label (16 above its panel)
 *  sat nearer the row-1 panel's BOTTOM edge whenever the row gap was ≤ that
 *  offset, so every lower-row label adopted the row above, rows merged, and
 *  letters came out in a/c-b/d column order (moma feedback #6). Returns
 *  Infinity when the label is not in the panel's top region at all. */
function labelToPanelDistance(lb: Rect, b: Rect): number {
  const dx = Math.max(b.x - lb.x, 0, lb.x - (b.x + b.w));
  const dy = lb.y - b.y; // signed: <0 above the top edge, >0 below it
  if (dy > Math.min(48, b.h * 0.5)) return Infinity; // below the top region
  return Math.hypot(dx, Math.abs(dy));
}

/** The panel (plot/image) a label element marks, by top-left-region distance;
 *  null when none is within `tol`. */
export function panelForLabel(label: Element, anchors: Element[], tol = 48): Element | null {
  const lb = elementBBox(label);
  let best: { d: number; el: Element } | null = null;
  for (const a of anchors) {
    const d = labelToPanelDistance(lb, elementBBox(a));
    if (!best || d < best.d) best = { d, el: a };
  }
  return best && best.d <= tol ? best.el : null;
}

/** Create a panel-label text for every plot/image panel that has none (the
 *  same "?" stub compose-figure seeds, 16 above the panel's top-left corner —
 *  autoLetterPanels letters them next). Panels are matched to existing labels
 *  with the same top-left-region metric the letterer uses, so a partially
 *  labeled figure only gains labels for its unlabeled panels. Returns how many
 *  were created. (moma feedback #4: auto-label on an imported-then-arranged
 *  figure had nothing to letter and could only fail.) */
export function ensurePanelLabels(p: Project, figId: Id): { created: number } {
  const f = figById(p, figId);
  if (!f) return { created: 0 };
  const anchors = f.elements.filter((e) => e.type === "plot" || e.type === "image" || e.type === "model3d" || e.type === "fluximg");
  if (anchors.length < 2) return { created: 0 }; // single-panel figures aren't lettered
  const labels = f.elements.filter((e) => e.type === "text" && e.panelLabel);
  const marked = new Set<Id>();
  for (const l of labels) {
    const a = panelForLabel(l, anchors);
    if (a) marked.add(a.id);
  }
  let created = 0;
  for (const a of anchors) {
    if (marked.has(a.id)) continue;
    const b = elementBBox(a);
    // 8 pt bold (32/3 canvas px) — the journal-standard panel-letter size.
    addPanelLabel(p, figId, { text: "?", x: b.x, y: Math.max(0, b.y - 16), fontSize: 32 / 3 });
    created++;
  }
  return { created };
}

export function autoLetterPanels(p: Project, figId: Id): { changed: boolean; letters: string[] } {
  const f = figById(p, figId);
  if (!f) return { changed: false, letters: [] };
  const labels = f.elements.filter((e) => e.type === "text" && e.panelLabel);
  if (!labels.length) return { changed: false, letters: [] };
  if (labels.length > 26) throw new Error("Automatic panel lettering supports up to 26 panels (a–z). Keep your existing labels or split this figure.");
  const anchors = f.elements.filter((e) => e.type === "plot" || e.type === "image" || e.type === "model3d" || e.type === "fluximg");
  const rowSpan = (e: Element): { top: number; bottom: number; x: number } => {
    const lb = elementBBox(e);
    const a = panelForLabel(e, anchors);
    // A label belongs to a panel only when it marks one (composed labels sit
    // 16 above the panel top); free-floating labels fall back to their own
    // extent padded by the old 24-unit tolerance.
    if (a) {
      const b = elementBBox(a);
      return { top: b.y, bottom: b.y + b.h, x: lb.x };
    }
    return { top: lb.y - 24, bottom: lb.y + lb.h + 24, x: lb.x };
  };
  const items = labels.map((e) => ({ e, ...rowSpan(e) }));
  items.sort((a, b) => a.top - b.top || a.x - b.x);
  const rows: (typeof items)[] = [];
  let rowBottom = -Infinity;
  for (const it of items) {
    if (!rows.length || it.top >= rowBottom) {
      rows.push([it]);
      rowBottom = it.bottom;
    } else {
      rows[rows.length - 1].push(it);
      rowBottom = Math.max(rowBottom, it.bottom);
    }
  }
  let i = 0;
  let changed = false;
  const letters: string[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    for (const it of row) {
      const want = String.fromCharCode(97 + i);
      i++;
      letters.push(want);
      if (it.e.type === "text" && it.e.text !== want) {
        it.e.text = want;
        invalidateTextLayout(it.e); // text changed → wrap cache stale (GUI reflows on next layout)
        changed = true;
      }
    }
  }
  return { changed, letters };
}

// Re-export so callers needing the panel inventory don't reach past ops.
export { figurePanels };

/** Resize a figure boundary without scaling or discarding its artwork. */
export function resizeFigureFrame(p: Project, id: Id, box: { x: number; y: number; w: number; h: number }): void {
  const figure = p.figures.find(f => f.id === id);
  if (!figure) throw new Error(`Figure not found: ${id}`);
  resizeFrame(figure, box);
}

import { setModelView } from './model3d/viewOps';
import { reattachClones, detachMissing, attachProblem, settleAttachments, type Attach } from "./slide/attach";

/** WP 3.2: attach (or with null detach) an element of a figure (a Figure canvas or a slide's projected figure): the check every surface shares
 *  (`attachProblem`); the figure is re-solved. Returns the reason it was refused, or null. */
export function setElementAttach(p: Project, elementId: Id, attach: Attach | null): string | null {
  const f = p.figures.find((x) => x.elements.some((e) => e.id === elementId));
  const el = f?.elements.find((e) => e.id === elementId);
  if (!f || !el) return `element not found: ${elementId}`;
  if (attach === null) { delete el.attach; return null; }
  const problem = attachProblem(f.elements, elementId, attach);
  if (problem) return problem;
  el.attach = structuredClone(attach);
  settleAttachments(f.elements);
  return null;
}
export { setModelView };

// ---------------------------------------------------------------------------
// fluximg (stage 1, slides since stage 2): place an N-dimensional image and edit its view recipe. Pixels are never touched here: the asset
// is metadata (its bundle directory was published by the native import), the element is a box + a sparse view.
// ---------------------------------------------------------------------------
import type { Asset, FluximgElement } from "./types";
import type { FluximgChannelView, FluximgView } from "./fluximg/view";
import { patchView, sharedPatch } from "./fluximg/viewOps";
import { followPatch } from "./fluximg/splitLook";
import { DECK_CANVAS_ID } from "./slide/deckProject";

/** The margin kept on each side when a too-wide image is scaled down to its figure's width (canvas px). */
export const FLUXIMG_FIT_MARGIN = 16;

export interface AddFluximgArgs {
  figureId: Id;
  /** A registered (or to-be-registered) fluximg asset: `naturalWidth` / `naturalHeight` are its x / y pixel sizes. */
  asset: Asset;
  x?: number;
  y?: number;
  /** Box width; the height follows the image's (or the crop's) aspect. */
  width?: number;
  view?: FluximgView;
  crop?: CropRect;
  source?: FluximgElement["source"];
}

/** Register the asset (if absent) and append a fluximg element. Default size: 1 image px = 1 canvas px; an image wider
 *  than its figure is scaled down to the figure's width less FLUXIMG_FIT_MARGIN on each side, keeping its aspect. On a
 *  slide (a figure of the deck canvas, whose frame IS the stage) the image must fit the stage's height as well. Returns
 *  the new element's id. */
export function addFluximg(p: Project, a: AddFluximgArgs): Id {
  const f = figById(p, a.figureId);
  if (!f) throw new Error(`figure not found: ${a.figureId}`);
  if (a.asset.kind !== "fluximg") throw new Error(`addFluximg needs a fluximg asset, got ${a.asset.kind}`);
  if (!(a.asset.naturalWidth > 0) || !(a.asset.naturalHeight > 0)) throw new Error(`fluximg asset ${a.asset.id} has no pixel size`);
  const registered = p.assets.find((x) => x.id === a.asset.id);
  if (registered && registered.kind !== "fluximg") throw new Error(`asset ${a.asset.id} is already registered as ${registered.kind}`);
  if (!registered) p.assets.push(structuredClone(a.asset));
  // The content shown is the crop when there is one (same units: image pixels, level 0).
  const cw = a.crop ? a.crop.width : a.asset.naturalWidth, ch = a.crop ? a.crop.height : a.asset.naturalHeight;
  if (!(cw > 0) || !(ch > 0)) throw new Error("fluximg crop has no area");
  let width = a.width ?? cw;
  const margin = Math.min(FLUXIMG_FIT_MARGIN, f.width * 0.05);
  const room = f.width - 2 * margin;
  let fitted = a.width === undefined && cw > f.width && room > 0;
  if (fitted) width = room;
  if (a.width === undefined && f.canvasId === DECK_CANVAS_ID) {
    // a slide: the stage clips, so the default also keeps the whole image inside its height (same margin)
    const vMargin = Math.min(FLUXIMG_FIT_MARGIN, f.height * 0.05), vRoom = f.height - 2 * vMargin;
    if (width * (ch / cw) > f.height && vRoom > 0) { width = Math.min(width, vRoom * (cw / ch)); fitted = true; }
  }
  if (!(width > 0) || !Number.isFinite(width)) throw new Error("Invalid fluximg width");
  const height = width * (ch / cw);
  const el: FluximgElement = {
    type: "fluximg",
    id: newId("fluximg"),
    name: a.asset.name.replace(/\.fluximg$/i, "") || a.asset.id,
    assetId: a.asset.id,
    x: a.x ?? (fitted ? margin : 20),
    y: a.y ?? (fitted ? margin : 20),
    width,
    height,
    rotation: 0,
    lockAspect: true,
    ...(a.crop ? { crop: { ...a.crop } } : {}),
    ...(a.view && Object.keys(a.view).length ? { view: structuredClone(a.view) } : {}),
    ...(a.source ? { source: structuredClone(a.source) } : {}),
  };
  f.elements.push(el);
  return el.id;
}

/** Apply a sparse patch to a fluximg element's view (absent view = the default view). Throws if the id is not a fluximg. */
export function setFluximgView(p: Project, elementId: Id, patch: FluximgView): void {
  for (const f of p.figures) for (const e of f.elements) {
    if (e.id !== elementId) continue;
    if (e.type !== "fluximg") throw new Error(`element ${elementId} is a ${e.type}, not a fluximg`);
    // The ONE merge law is viewOps.patchView (undefined is ignored, null clears, objects merge, a null channel entry
    // leaves that channel alone). A view equal to the defaults is stored as no view at all.
    const before = e.view;
    const next = patchView(e.view, patch);
    if (Object.keys(next).length) e.view = next;
    else delete e.view;
    // Linked panels (split channels, a blow-out) move together: the shared part of the patch goes to every other
    // element of the same image carrying the same link, wherever it sits in the project. On a slide, only within that
    // slide: there an edit may be a step's Change ("Edit after step N" captures the active slide's elements), and it must
    // never write into another slide's Design.
    const link = next.link, shared = link ? sharedPatch(patch) : null;
    // A composite's channel colour reaches the split panels showing that channel in the composite's colour (a gray
    // panel stays gray; one recoloured by hand keeps the hand's choice: splitLook.followPatch). Only from the composite.
    const recolours = link && next.composite !== "single" && Array.isArray(patch.channels) && patch.channels.some((c) => c && ("color" in c || "lut" in c || "invert" in c));
    if (link && (shared || recolours)) {
      for (const g of f.canvasId === DECK_CANVAS_ID ? [f] : p.figures) for (const other of g.elements) {
        if (other === e || other.type !== "fluximg" || other.assetId !== e.assetId || other.view?.link !== link) continue;
        let merged = shared ? patchView(other.view, shared) : other.view ?? {};
        const k = other.view?.composite === "single" && !other.view.insetOf ? other.view.solo : undefined;
        if (recolours && typeof k === "number") {
          const follow = followPatch(patch.channels![k], before?.channels?.[k], other.view?.channels?.[k]);
          if (follow) { const channels: Array<FluximgChannelView | null> = []; for (let i = 0; i < k; i++) channels.push(null); channels.push(follow); merged = patchView(merged, { channels }); }
        }
        if (Object.keys(merged).length) other.view = merged; else delete other.view;
      }
    }
    return;
  }
  throw new Error(`element not found: ${elementId}`);
}

