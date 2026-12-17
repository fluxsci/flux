import { writable, get } from "svelte/store";
import type { Canvas, Element, Figure, PathElement, Project, VectorNode, Viewport, Id } from "./types";
import type { PencilStyle } from "./interact/pencil";
import { FLEXOKI } from "./flexoki";
import { settings } from "./settings";
import { newId } from "./ids";
import { migrateProject, DEFAULT_TEXT_STYLES } from "./migrate";
import { ensureFigureReferenceKeys } from "./project/figureIdentity";
import { unitOf } from "./groups";
import type { XrayTarget } from "./xray/buildXrayTree";
// The light figure lifecycle only — the shell imports this store; ops (the whole editor core) is
// bound late through ./editorLink for the editor-only needs below.
import { BLANK_FIGURE, createFigure, duplicateFigure as duplicateFigureOp, deleteCanvas as deleteCanvasOp } from "./figureLifecycle";
import { editorCore } from "./editorLink";
import { storeTenant } from "./tenancy";
import { settleAttachments, snapshotAttachments, detachHandMoved, type AttachSnapshot } from "./slide/attach";

// ---------------------------------------------------------------------------
// Ids — the generator now lives in the dependency-free ./ids leaf so the pure
// ops core and flux-core (Node) share it. Re-exported here for the many
// existing `import { newId } from "./store"` call sites.
// ---------------------------------------------------------------------------
export { newId };

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------
export type Tool =
  | "select"
  | "scale"
  | "hand"
  | "text"
  | "rect"
  | "ellipse"
  | "line"
  | "arrow"
  | "pen"
  | "pencil";

export const activeTool = writable<Tool>("select");

// Current drawing style applied to newly created shapes/text. Edited via the
// inspector / palette; reused so consecutive shapes stay consistent.
export interface DrawStyle {
  fill: string;
  stroke: string;
  strokeWidth: number;
  textColor: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
}
export const drawStyle = writable<DrawStyle>({
  fill: "#d95f02",
  stroke: "#222222",
  strokeWidth: 2,
  textColor: "#222222",
  fontFamily: "Arial",
  // 7 pt — the standard journal figure text size — in stored canvas px (pt × 4/3).
  // The UI edits font sizes in pt (Inspector "Size (pt)"); storage stays px.
  fontSize: 28 / 3,
  fontWeight: 400,
});

// ---------------------------------------------------------------------------
// Project + editor state
// ---------------------------------------------------------------------------
// A fresh, blank figure on the given canvas.
export function blankFigure(canvasId: Id, name = "Figure 1"): Figure {
  return {
    id: newId("fig"),
    name,
    canvasId,
    x: 0,
    y: 0,
    width: BLANK_FIGURE.width,
    height: BLANK_FIGURE.height,
    background: BLANK_FIGURE.background,
    elements: [],
  };
}

function blankProject(): Project {
  const canvasId = newId("canvas");
  const canvases: Canvas[] = [{ id: canvasId, name: "Canvas 1" }];
  const p: Project = {
    version: 2,
    name: "Untitled",
    canvases,
    figures: [],
    assets: [],
    palette: [],
    colorGroups: get(settings).flexokiDefault ? structuredClone(FLEXOKI) : [],
    textStyles: structuredClone(DEFAULT_TEXT_STYLES),
  };
  createFigure(p, { canvasId }); // stamps family identity ("Figure 1")
  return p;
}

// Bring older / partial projects up to the current shape: model migration
// (migrate.ts — text autoWidth → sizing, seed default text styles), then
// guarantee at least one canvas exists and every figure is assigned to one.
// Mutates and returns `p`.
export function normalizeProject(p: Project, opts: { figureIdentity?: boolean } = {}): Project {
  migrateProject(p);
  if (opts.figureIdentity !== false) ensureFigureReferenceKeys(p);
  if (!p.canvases || p.canvases.length === 0) {
    const cid = newId("canvas");
    p.canvases = [{ id: cid, name: "Canvas 1" }];
    for (const f of p.figures) f.canvasId = cid;
  } else {
    const known = new Set(p.canvases.map((c) => c.id));
    const fallback = p.canvases[0].id;
    for (const f of p.figures) if (!f.canvasId || !known.has(f.canvasId)) f.canvasId = fallback;
  }
  return p;
}

export const project = writable<Project>(blankProject());
export const viewport = writable<Viewport>({ panX: 140, panY: 80, zoom: 0.6 });
let excludedEditorIds: ReadonlySet<Id> = new Set();
let excludedEditorParts: ReadonlyMap<Id, ReadonlySet<string>> = new Map();
const editorExclusions = writable<ReadonlySet<Id>>(excludedEditorIds);
export const editorSelectionExclusions = { subscribe: editorExclusions.subscribe };
const selectionStore = writable<Set<Id>>(new Set());
function selectableIds(ids: Set<Id>): Set<Id> {
  if (!excludedEditorIds.size || ![...ids].some(id => excludedEditorIds.has(id))) return ids;
  return new Set([...ids].filter(id => !excludedEditorIds.has(id)));
}
/** Every selection route, including Layers and group expansion, observes the
 * embedded editor's transient stash before publishing to mutation consumers. */
export const selection = {
  subscribe: selectionStore.subscribe,
  set(ids: Set<Id>) { selectionStore.set(selectableIds(ids)); },
  update(fn: (ids: Set<Id>) => Set<Id>) { selectionStore.update(ids => selectableIds(fn(ids))); },
};

/**
 * The canvas's usable content box in host pixels, published by Canvas.svelte
 * (which owns the element) so viewport math OUTSIDE the component — centering a
 * figure from the sidebar — needs no DOM query. `x`/`y` are non-zero only when
 * the rulers are on, since those strips overlay the host's top/left edges;
 * keeping that knowledge inside Canvas is why this is a box, not just a size.
 * All-zero until a canvas mounts, which callers must treat as "don't move".
 */
export const canvasBox = writable<{ x: number; y: number; w: number; h: number }>({
  x: 0,
  y: 0,
  w: 0,
  h: 0,
});

// ---------------------------------------------------------------------------
// WS-1 Fix 3 (fortify plan): transient render-invalidation signals — NEVER
// serialized, invisible to flux-core. Consumers that are expensive per notify
// (Canvas culling/effState, Sidebar rows, X-ray) recompute per FIGURE only
// when that figure's revision bumps, instead of on every store notify.
//
//   figureRev[figId] — bumped by mutateFigure(figId, fn): a change scoped to
//                      one figure (the hot gesture commits).
//   globalRev        — bumped on EVERY project notify that did NOT come
//                      through mutateFigure (commit/mutate/undo/redo/set/load/
//                      bridge — anything). Enforced by a store subscriber, so
//                      a new mutation path can never silently under-invalidate
//                      (the failure mode the plan warns about): the worst an
//                      unscoped path can do is over-invalidate.
// ---------------------------------------------------------------------------
export const figureRev = writable<Record<Id, number>>({});
export const globalRev = writable(0);
let scopedNotify = false;
project.subscribe(() => {
  if (!scopedNotify) globalRev.update((n) => n + 1);
});

/** An embedded editor can translate a deliberate edit into its own document
 *  before subscribers see the result. This is synchronous and only surrounds
 *  user mutations; display projection and history restoration never route edits.
 *  Figure mode registers nothing and pays no snapshot/adapter cost. */
export interface EditorTransactionContext {
  kind: "commit" | "mutate" | "figure";
  figureId?: Id;
}
export interface EditorTransactionAdapter {
  before(project: Project, context: EditorTransactionContext): unknown;
  after(project: Project, token: unknown, context: EditorTransactionContext): void;
}
let editorTransactionAdapter: EditorTransactionAdapter | null = null;
let adaptingEditorTransaction = false;
export function registerEditorTransactionAdapter(adapter: EditorTransactionAdapter): () => void {
  editorTransactionAdapter = adapter;
  return () => {
    if (editorTransactionAdapter === adapter) editorTransactionAdapter = null;
  };
}
/** WP 3.2: attached connectors and labels follow their drivers on EVERY edit (a commit, a mutate, a per-pointer-move mutateFigure, the
 *  CLI's bridge): the touched figure (else every figure) is re-solved right after the edit, so the stored geometry is always the solve.
 *  The whole cost when nothing is attached is one `some` scan per figure. */
/** Before the edit: what it may move (the hand-move rule's reference), per figure that has attachments. */
function attachSnapshots(p: Project, context: EditorTransactionContext): Map<string, AttachSnapshot> {
  const out = new Map<string, AttachSnapshot>();
  for (const f of context.figureId ? p.figures.filter((x) => x.id === context.figureId) : p.figures) { const s = snapshotAttachments(f.elements); if (s) out.set(f.id, s); }
  return out;
}
function settleAfter(p: Project, context: EditorTransactionContext, before: Map<string, AttachSnapshot>): void {
  const one = context.figureId ? p.figures.find((x) => x.id === context.figureId) : undefined;
  // an attached element the user moved by hand (its drivers did not move) is detached first: the move is the user's word
  for (const f of one ? [one] : p.figures) { detachHandMoved(f.elements, before.get(f.id) ?? null); settleAttachments(f.elements); }
}
function applyEditorMutation(p: Project, fn: (p: Project) => void, context: EditorTransactionContext) {
  const adapter = adaptingEditorTransaction ? null : editorTransactionAdapter;
  const before = attachSnapshots(p, context);
  if (!adapter) { fn(p); settleAfter(p, context, before); return; }
  adaptingEditorTransaction = true;
  try {
    const token = adapter.before(p, context);
    fn(p);
    // before the adapter's capture: a dependent's solved geometry is the state the adapter sees (and userDiff keeps out of Change tracks)
    settleAfter(p, context, before);
    adapter.after(p, token, context);
  } finally {
    adaptingEditorTransaction = false;
  }
}

/** Scoped mutate: like mutate(), but renderers only re-derive state for
 *  `figId`. Use ONLY when the mutation provably touches nothing outside that
 *  figure. No history entry — call beginGesture() first (same as mutate). */
export function mutateFigure(figId: Id, fn: (p: Project) => void) {
  scopedNotify = true;
  try {
    runOwnedMutation(fn, { kind: "figure", figureId: figId });
  } finally {
    scopedNotify = false;
  }
  figureRev.update((r) => ({ ...r, [figId]: (r[figId] ?? 0) + 1 }));
  markEdited();
}

// A part selected WITHIN a semantic plot, addressed by its stable semantic id
// (e.g. "control.point.3"). Parallel to `selection` (whole elements); set by
// ctrl-clicking / double-clicking a plot part (Figma deep select — a plain
// click always selects the whole plot), or from the X-Ray. Restyles target
// this part.
export interface PartSelection {
  elementId: Id;
  partId: string;
}
const partSelectionStore = writable<PartSelection | null>(null);
// The PLURAL part selection (2026-09-15 surface redesign): the X-ray can pick
// several parts at once — five series of one plot, or the x-axis of four
// plots — and every part editor (property menu, Inspector, colour writes,
// hide, nudge, animate) applies to all of them. `partSelection` (singular)
// stays the primary/anchor part and is what every existing consumer reads;
// the plural list is a strict superset that always contains it. A plain
// `partSelection.set(p)` collapses the plural to [p]; `setPartSelections`
// publishes a list. Both stores publish new identities, never mutate.
const partSelectionsStore = writable<PartSelection[]>([]);
function selectablePart(part: PartSelection | null): PartSelection | null {
  return part && isEditorTargetExcluded(part.elementId, part.partId) ? null : part;
}
export function isEditorTargetExcluded(elementId: Id, partId?: string): boolean {
  return excludedEditorIds.has(elementId) || !!(partId && excludedEditorParts.get(elementId)?.has(partId));
}
export const partSelection = {
  subscribe: partSelectionStore.subscribe,
  set(part: PartSelection | null) {
    const p = selectablePart(part);
    partSelectionStore.set(p);
    partSelectionsStore.set(p ? [p] : []);
  },
  update(fn: (part: PartSelection | null) => PartSelection | null) {
    partSelection.set(fn(get(partSelectionStore)));
  },
};
export const partSelections = { subscribe: partSelectionsStore.subscribe };
// A part drill only lives INSIDE the element selection: when the selection
// moves elsewhere (a gallery insert, a Layers click, a marquee, Escape) the
// parts of elements no longer selected go with it — the Inspector and the
// property menu must never keep editing a plot the user has left. Publishing
// a pick sets the elements first and the parts second, so a fresh pick is
// never pruned by its own selection write.
selectionStore.subscribe((sel) => {
  const picked = get(partSelectionsStore);
  if (!picked.length || picked.every((pt) => sel.has(pt.elementId))) return;
  setPartSelections(picked.filter((pt) => sel.has(pt.elementId)));
});
/** Publish a multi-part selection; the first entry becomes the primary part.
 *  Duplicates and excluded (stashed) parts are dropped. */
export function setPartSelections(parts: PartSelection[]) {
  const seen = new Set<string>();
  const list: PartSelection[] = [];
  for (const part of parts) {
    const p = selectablePart(part);
    if (!p) continue;
    const key = p.elementId + "\0" + p.partId;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(p);
  }
  partSelectionStore.set(list[0] ?? null);
  partSelectionsStore.set(list);
}

/** Slide owns this policy and clears it on deactivation. It never changes the
 * document, history, or ordinary Figure hidden/locked selection behavior. */
export function setEditorSelectionExclusions(ids: ReadonlySet<Id>, parts: ReadonlyMap<Id, ReadonlySet<string>> = new Map()) {
  const sameIds = ids.size === excludedEditorIds.size && [...ids].every(id => excludedEditorIds.has(id));
  const sameParts = parts.size === excludedEditorParts.size && [...parts].every(([id, values]) => {
    const previous = excludedEditorParts.get(id);
    return previous?.size === values.size && [...values].every(value => previous.has(value));
  });
  if (sameIds && sameParts) return;
  excludedEditorIds = new Set(ids);
  excludedEditorParts = new Map([...parts].map(([id, values]) => [id, new Set(values)]));
  editorExclusions.set(excludedEditorIds);
  const selected = get(selectionStore), filtered = selectableIds(selected);
  if (filtered !== selected) selectionStore.set(filtered);
  const part = get(partSelectionStore), filteredPart = selectablePart(part);
  if (filteredPart !== part) partSelectionStore.set(filteredPart);
  const picked = get(partSelectionsStore);
  if (picked.some((pt) => selectablePart(pt) !== pt)) partSelectionsStore.set(picked.filter((pt) => selectablePart(pt) === pt));
  if (excludedEditorIds.has(get(hoverId) ?? "")) hoverId.set(null);
}

// The group the user has ENTERED (figure-v1 P7; the double-click UX lands with
// the Canvas wave). While set, clicks select child units OF this group
// (expandGroups' `scope`), Figma-style. Null = top level. Cleared with the
// selection; pruned when the group disappears (undo/delete/ungroup).
export const enteredGroupId = writable<Id | null>(null);

// X-Ray viewer (R): a floating radiograph listing the structure of a plot
// element OR a group (figure-v1 P8), with per-row show/hide + Show Properties.
export const xrayOpen = writable<boolean>(false);

// What the open X-ray is ROOTED on (an element or a group in one figure) —
// pinned by openXray, re-pointed by ctrl-click re-rooting inside the panel.
// Pruned when its target disappears (undo/delete/ungroup) and cleared on
// figure switch. Type lives in xray/buildXrayTree.ts (the pure tree builder).
export const xrayRoot = writable<XrayTarget | null>(null);

// Plot gallery (Alt+G): a quick-open window to search/browse the project's
// plots/ dir and import a FluxPlot plot.
export const importerOpen = writable<boolean>(false);
// The detached gallery owns only its own keys; the authoring canvas stays live.
export const importerDetached = writable<boolean>(false);
export const importerPinRequested = writable(false);

/** Project-wide figure identity, source and usage inspector. */
export const figureCatalog = writable<{ figureId?: Id; section?: "details" | "numbering" } | null>(null);

export const activeFigureId = writable<Id | null>(get(project).figures[0]?.id ?? null);
// P8: the X-ray root pins a target inside ONE figure — actually switching
// figures (sidebar click, frame delete, project load) invalidates it. A
// same-value set does not notify (primitive store), so openXray's own flow
// (which never changes the active figure) is unaffected.
activeFigureId.subscribe(() => xrayRoot.set(null));
// The figure (frame) selected as a whole object — distinct from element selection
// — so a frame can be moved/duplicated/nudged on the canvas (F8). Set by clicking
// a figure's title label; cleared when elements are (re)selected.
export const selectedFrameId = writable<Id | null>(null);
// Transient boundary preview: Inspector reads it without a project notification.
export const figureFramePreview = writable<{ id: Id; x: number; y: number; w: number; h: number } | null>(null);
// The sidebar's Figures-LIST selection: which figure rows are picked for a
// reorder (plain click = one, Shift+click = a range, Ctrl/Cmd+click = toggle).
// Distinct from `selection` (elements) and `selectedFrameId` (the frame being
// edited on canvas) — it addresses figures as list entries. EMPTY means "just
// the active figure": every consumer falls back to it, so nothing has to keep
// the two in sync. Pruned by pruneSelection, cleared on a canvas switch.
export const figureSelection = writable<Set<Id>>(new Set());

/** The figures a list-level action applies to, in canvas order — the row
 *  selection, or the active figure when there is none. One definition so the
 *  sidebar drag and the Alt+arrow chord can never disagree. */
export function selectedFigureIds(p: Project, canvasId: Id | null): Id[] {
  const sel = get(figureSelection);
  const onCanvas = p.figures.filter((f) => f.canvasId === canvasId);
  const picked = onCanvas.filter((f) => sel.has(f.id)).map((f) => f.id);
  if (picked.length) return picked;
  const active = get(activeFigureId);
  return active && onCanvas.some((f) => f.id === active) ? [active] : [];
}
// The canvas (page) currently shown in the editor.
export const activeCanvasId = writable<Id | null>(get(project).canvases[0]?.id ?? null);

// The element currently under the cursor (select tool), for the Figma-style
// hover outline. Null when nothing is hovered / during a drag.
export const hoverId = writable<Id | null>(null);

// The id of the path element being NODE-edited (Feature 1 pen/vector). While set,
// the canvas shows that path's vector nodes + handles instead of the normal
// selection box, and node-edit owns the keyboard (Enter/Esc/Delete/etc.) — so
// the global shortcut handler yields, like it does for the caption editor.
export const nodeEditId = writable<Id | null>(null);

// Compact compatibility status for Inspector/existing integrations. The full
// Align / Arrange owner and gesture state live in interact/alignArrange.ts;
// nothing here is serialized into a project. lastArrangeRows also drives the
// Inspector's one-shot reflow stepper.
export interface ArrangeState {
  active: boolean;
  n: number;
  rows: number;
  cols: number;
}
export const arrange = writable<ArrangeState | null>(null);
export const lastArrangeRows = writable<number>(2);

// Cascade popover (Ctrl+Shift+C): apply a stepped delta across the selection
// (elements) or the animator's selected tracks. While non-null the popover is
// open and owns the keyboard (handleKey gates on it, like the f-menu). The
// session itself (baseline, gesture, preview) lives in CascadePopover.svelte;
// the track flavor is driven through an injected adapter so src/lib never
// imports slide-mode code.
export interface CascadeUiState {
  kind: "elements" | "tracks";
}
export const cascadeState = writable<CascadeUiState | null>(null);

// The x/y delta used by the next Ctrl+D duplicate. Seeded by alt-drag-copy so
// repeated duplicates step by the same offset (Figma-style). Defaults to a
// small nudge for a plain Ctrl+D with no prior alt-drag.
export const lastDupOffset = writable<{ dx: number; dy: number }>({ dx: 16, dy: 16 });

// The current path to the project directory on disk (null = unsaved).
export const projectDir = writable<string | null>(null);
export const dirty = writable<boolean>(false);

// When the figure editor runs embedded in a Flux project, this is that
// project's root dir. Persistence is then routed to its `fig/` subsystem (see
// io.ts / project/figbridge.ts), and the editor's own Open/Save are hidden.
export const embeddedProjectRoot = writable<string | null>(null);

// Accepted source bytes live outside Undo. Their intrinsic dimensions must
// do the same, otherwise restoring an old edit stretches the current SVG.
const acceptedFigureSourceSizes = new Map<string, { assetId: string; width: number; height: number; layoutSupported?:boolean }>();
let figureSourceHistory = true;
let acceptedFigureRoot: string | null = null;
embeddedProjectRoot.subscribe((root) => {
  if (root !== acceptedFigureRoot) { acceptedFigureRoot = root; acceptedFigureSourceSizes.clear(); }
});
export function acceptFigureSourceSizes(updates: readonly { assetId: string; width: number; height: number; layoutSupported?:boolean }[]): void {
  if (!figureSourceHistory || storeTenant() !== "figure") return;
  for (const update of updates) if (update.width > 0 && update.height > 0 && Number.isFinite(update.width + update.height)) {
    acceptedFigureSourceSizes.set(update.assetId, { assetId: update.assetId, width: update.width, height: update.height, ...(update.layoutSupported!=null?{layoutSupported:update.layoutSupported}:{}) });
  }
}

/** Source acceptance is an external persisted revision, never a user undo entry.
 * Rebase its dimensions onto the latest edits only after disk publication. */
export function publishAcceptedFigureSources(updates: readonly { assetId: string; width: number; height: number; layoutSupported?:boolean }[]): void {
  if (!figureSourceHistory || storeTenant() !== "figure") throw new Error("Figure source publication requires its editor owner");
  const next = structuredClone(get(project));
  editorCore().applySourceUpdates(next, updates);
  acceptFigureSourceSizes(updates);
  project.set(next);
  markEdited();
}

// ---------------------------------------------------------------------------
// Undo / redo
//
// Snapshot-based history. Call `beginGesture()` once before a mutating
// interaction (drag, resize, typing burst, discrete edit); it captures the
// pre-state. `commit(fn)` is a convenience for one-shot edits.
// ---------------------------------------------------------------------------
interface HistEntry {
  snap: Project;
  bytes: number;
  /** Opaque companion snapshot (slide-migration §3.5): captured/restored via a
   *  registered provider so a second store (the slide presentation overlay)
   *  rides the SAME history — one Cmd+Z across static + overlay edits. Absent
   *  when no provider is registered (figure mode: byte-identical to before). */
  comp?: unknown;
}
// A Pencil lift is strictly a single append. Its inverse needs only the new
// path, never a copy of every figure on every letter of a handwritten note.
// All other edits (including subsequent edits to that path) keep snapshots.
type HistoryStep = HistEntry | { pencil: PathElement; figureId: Id; bytes: number };
const past: HistoryStep[] = [];
const future: HistoryStep[] = [];
const MAX_HISTORY = 200;
// WS-5.5: cap history MEMORY, not just entry count — snapshots are cheap in CPU
// (≤0.8ms at 1600 elements; plot bytes live outside the model) but 200 deep
// copies of a many-figure project add up. Sized once per snapshot via JSON
// length (same order as the in-memory footprint); oldest entries evict first,
// and the just-pushed entry is never evicted (one undo level beats none even
// when a single snapshot exceeds the budget).
const HISTORY_BYTE_BUDGET = 64 * 1024 * 1024;
let pastBytes = 0;
let futureBytes = 0;

// FIG-5: `colorGroups` is the bundled Flexoki palette — hundreds of static
// swatches that are NOT document content and barely change. The old whole-project
// clone deep-copied it into every one of the ≤200 history entries, the dominant
// undo memory + per-gesture CPU cost. Snapshot everything else; re-attach the
// LIVE colorGroups on restore (palette state is simply outside undo, which is
// fine — you don't Ctrl+Z a swatch).
function snapshot(p: Project): HistEntry {
  const { colorGroups: _omit, ...rest } = p;
  void _omit;
  // structuredClone (not JSON.parse of the sizing string): the round-trip would
  // silently drop `undefined`-valued keys, changing restore semantics.
  const entry: HistEntry = { snap: structuredClone(rest) as Project, bytes: JSON.stringify(rest).length };
  if (companion) {
    entry.comp = companion.capture();
    // Companion bytes count toward the history budget (same order as memory).
    try {
      entry.bytes += JSON.stringify(entry.comp)?.length ?? 0;
    } catch {
      /* uncountable companion — the project bytes still bound the entry */
    }
  }
  return entry;
}
function restore(e: HistoryStep, forward = false) {
  if ("pencil" in e) {
    const f = get(project).figures.find(fig => fig.id === e.figureId);
    if (!f) return;
    const at = f.elements.findIndex(el => el.id === e.pencil.id);
    if (forward && at < 0) f.elements.push(structuredClone(e.pencil));
    else if (!forward && at >= 0) f.elements.splice(at, 1);
    publishPathChange(e.figureId);
    return;
  }
  e.snap.colorGroups = get(project).colorGroups;
  if (figureSourceHistory && storeTenant() === "figure" && acceptedFigureSourceSizes.size) {
    // Only assets present in the restored snapshot participate. Undoing an
    // import never resurrects its source placement or asset registry entry.
    const updates = e.snap.assets.flatMap((asset) => {
      const accepted = acceptedFigureSourceSizes.get(asset.id);
      return accepted && (accepted.width !== asset.naturalWidth || accepted.height !== asset.naturalHeight) ? [accepted] : [];
    });
    if (updates.length) editorCore().applySourceUpdates(e.snap, updates);
  }
  project.set(e.snap);
  if (companion && "comp" in e) companion.restore(e.comp);
}

// ---------------------------------------------------------------------------
// History companion (slide-migration §3.5) — an ADDITIVE hook that lets slide
// mode snapshot its presentation overlay (beats/transition/notes/…) into the
// same history entries the project snapshots ride, yielding ONE unified undo
// stack across static + overlay edits. Figure mode registers nothing, so the
// history behaves byte-identically to before (gated).
// ---------------------------------------------------------------------------
export interface HistoryCompanion {
  capture(): unknown;
  restore(snapshot: unknown): void;
}
let companion: HistoryCompanion | null = null;

/** Register the (single) history companion. Returns an unregister function.
 *  Registering resets nothing — pair with loadProject (which resets history)
 *  so no pre-registration entries can restore without their companion half. */
export function registerHistoryCompanion(c: HistoryCompanion): () => void {
  companion = c;
  return () => {
    if (companion === c) companion = null;
  };
}
function pushPast(e: HistoryStep) {
  past.push(e);
  pastBytes += e.bytes;
  while (past.length > MAX_HISTORY || (pastBytes > HISTORY_BYTE_BUDGET && past.length > 1)) {
    pastBytes -= past.shift()!.bytes;
  }
}
function pushFuture(e: HistoryStep) {
  future.push(e);
  futureBytes += e.bytes;
  // future[0] is the farthest-forward redo — evicting it keeps the near redos.
  while (future.length > MAX_HISTORY || (futureBytes > HISTORY_BYTE_BUDGET && future.length > 1)) {
    futureBytes -= future.shift()!.bytes;
  }
}
function clearFuture() {
  future.length = 0;
  futureBytes = 0;
}

// W4: monotonic edit counter. A save snapshots `editGen.n` before its async
// writes and clears `dirty` only if no edit landed meanwhile — otherwise a
// mid-save edit's dirty flag was silently clobbered and never persisted.
// `n` advances on EVERY store change, display-only ones included (undo
// coalescing and gesture rollback need that). `edits` advances only on changes
// that dirty the document: a load that must not clobber a user edit compares
// `edits`, because a display refresh landing mid-load (the slide beat
// reconciler, resolved-asset publication) is not an edit and the load
// replaces it anyway.
export const editGen = { n: 0, edits: 0 };

function markEdited() {
  editGen.n++;
  editGen.edits++;
  dirty.set(true);
}

export const historyAvailability = writable({ undo: false, redo: false });
function publishHistory() {
  const previous = get(historyAvailability);
  if (previous.undo !== !!past.length || previous.redo !== !!future.length)
    historyAvailability.set({ undo: !!past.length, redo: !!future.length });
}
let cleanEpoch = 0;
let wasDirty = false;
dirty.subscribe(value => {
  if (wasDirty && !value) cleanEpoch++;
  wasDirty = value;
});

/** Ownership of one pending edit. Cancellation must never consume a completed
 * edit or a transaction opened by another control. Redo survives cancelled and
 * no-op edits. If a preview was saved meanwhile, restoring it is a new edit. */
export interface GestureCheckpoint {
  readonly entry: HistEntry;
  readonly redo: HistoryStep[];
  readonly dirty: boolean;
  readonly cleanEpoch: number;
  readonly persistenceEpoch: number;
  readonly priorPast: HistoryStep[];
  readonly view: ReturnType<typeof captureView>;
}
let activeGesture: GestureCheckpoint | null = null;
let mutationDepth = 0;
let persistenceEpoch = 0;
/** Called when a save captures its immutable model, before its first await.
 * A cancelled preview must remain dirty even if that save has not acknowledged. */
export function capturePersistenceGeneration(): number { return ++persistenceEpoch; }
function captureView() {
  return { canvas: get(activeCanvasId), figure: get(activeFigureId),
    selection: new Set(get(selection)), parts: [...get(partSelections)],
    frame: get(selectedFrameId), figures: new Set(get(figureSelection)),
    group: get(enteredGroupId), node: get(nodeEditId), xray: get(xrayRoot) };
}
function restoreView(view: ReturnType<typeof captureView>) {
  activeCanvasId.set(view.canvas); activeFigureId.set(view.figure);
  selection.set(view.selection); setPartSelections(view.parts);
  selectedFrameId.set(view.frame); figureSelection.set(view.figures);
  enteredGroupId.set(view.group); nodeEditId.set(view.node); xrayRoot.set(view.xray);
}
export function beginGesture(): GestureCheckpoint {
  const token: GestureCheckpoint = { entry: snapshot(get(project)), redo: [...future], dirty: get(dirty), cleanEpoch, persistenceEpoch, priorPast: [...past], view: captureView() };
  activeGesture = token;
  pushPast(token.entry);
  clearFuture();
  markEdited();
  publishHistory();
  return token;
}

function sameCheckpoint(token: GestureCheckpoint): boolean {
  const { colorGroups: _omit, ...current } = get(project);
  const { colorGroups: _old, ...before } = token.entry.snap;
  return JSON.stringify(current) === JSON.stringify(before)
    && (!companion || JSON.stringify(companion.capture()) === JSON.stringify(token.entry.comp));
}

export function finishGesture(token: GestureCheckpoint | null): void {
  if (token && past.at(-1) === token.entry && sameCheckpoint(token)) rollbackGesture(token);
  if (activeGesture === token) activeGesture = null;
}

/** One owner per logical edit. Nested commands compose into it. Pointer moves
 * reuse the gesture's snapshot; standalone mutations take one atomic snapshot. */
function runOwnedMutation(fn: (p: Project) => void, context: EditorTransactionContext) {
  if (mutationDepth) { applyEditorMutation(get(project), fn, context); return; }
  const existing = activeGesture && past.at(-1) === activeGesture.entry ? activeGesture : null;
  const token = existing ?? beginGesture();
  mutationDepth++;
  try {
    project.update(p => { applyEditorMutation(p, fn, context); return p; });
  } catch (error) {
    // Restoration must invalidate every affected renderer, even after a scoped
    // mutation or an adapter failure before the normal store notification.
    const scoped = scopedNotify; scopedNotify = false;
    try { rollbackGesture(token); restoreView(token.view); }
    finally { scopedNotify = scoped; activeGesture = null; }
    throw error;
  } finally { mutationDepth--; }
  if (!existing) finishGesture(token);
}

export function commit(fn: (p: Project) => void) {
  if (mutationDepth) { applyEditorMutation(get(project), fn, { kind: "commit" }); return; }
  // A commit outside the mutation callback is a discrete operation.
  activeGesture = null;
  runOwnedMutation(fn, { kind: "commit" });
}

function publishPathChange(figureId: Id) {
  scopedNotify = true;
  try { project.set(get(project)); }
  finally { scopedNotify = false; }
  figureRev.update(r => ({ ...r, [figureId]: (r[figureId] ?? 0) + 1 }));
}

/** One independent Figure edit at pen-up. A fresh, ungrouped path cannot
 * drive an existing attachment. No preview, companion or adapter edits can
 * join this history entry. The snapshot kept here must never go live. */
export function commitPencil(figureId: Id, nodes: VectorNode[], style: PencilStyle): Id | null {
  if (storeTenant() !== "figure" || companion || editorTransactionAdapter || mutationDepth) return null;
  const p = get(project);
  const f = p.figures.find(fig => fig.id === figureId);
  if (!f) return null;
  const id = editorCore().addPencilPath(p, figureId, nodes, style);
  if (!id) return null;
  const pencil = structuredClone(f.elements.at(-1) as PathElement);
  activeGesture = null;
  pushPast({ figureId, pencil, bytes: JSON.stringify(pencil).length + figureId.length });
  clearFuture();
  publishPathChange(figureId);
  markEdited();
  publishHistory();
  return id;
}

export function mutate(fn: (p: Project) => void) {
  runOwnedMutation(fn, { kind: "mutate" });
  markEdited();
}

// DISPLAY-ONLY mutate (the slide beat-faithful reconciler, refreshBeatDisplay):
// notify subscribers and advance editGen — so undo-coalescing stays byte-
// identical to `mutate` — but DO NOT set `dirty`. Recomputing what a beat SHOWS
// (a composed transform state substituted into the figure store) is not a user
// edit: it must never trigger an autosave, because a plain beat navigation would
// otherwise rewrite deck.json and raise a spurious "changed on disk" conflict.
// Genuine edits on a displayed element still dirty through the normal `mutate`
// path (armDisplaySync mirrors them into the governing transform's t2).
export function mutateDisplay(fn: (p: Project) => void) {
  project.update((p) => {
    fn(p);
    return p;
  });
  editGen.n++;
}

export function undo() {
  activeGesture = null;
  if (!past.length) return;
  const e = past.at(-1)!;
  pushFuture("pencil" in e ? e : snapshot(get(project)));
  past.pop();
  pastBytes -= e.bytes;
  restore(e);
  pruneSelection();
  markEdited();
  publishHistory();
}

export function redo() {
  activeGesture = null;
  if (!future.length) return;
  const e = future.at(-1)!;
  pushPast("pencil" in e ? e : snapshot(get(project)));
  future.pop();
  futureBytes -= e.bytes;
  restore(e, true);
  pruneSelection();
  markEdited();
  publishHistory();
}

// FIG-12: the mounted Canvas registers its in-flight-gesture abort here so the
// global Esc (keyboard.ts) can cancel a live drag/resize/rotate FIRST — returns
// true when a gesture was aborted (Esc then stops there instead of clearing the
// selection). A hook (not an import) because keyboard.ts is module-global while
// the gesture state lives inside the Canvas component.
export const gestureCancelHook: { fn: (() => boolean) | null } = { fn: null };

// Restore the caller-owned gesture and its prior redo/dirty state. Legacy
// callers without a token discard the most recent entry without preserving redo.
export function rollbackGesture(token?: GestureCheckpoint): boolean {
  if (!past.length || (token && past.at(-1) !== token.entry)) return false;
  const e = past.pop()!;
  pastBytes -= e.bytes;
  // A preview-only cancellation should not invalidate the entire scene.
  if (!token || !sameCheckpoint(token)) restore(e);
  clearFuture();
  if (token) {
    past.splice(0, past.length, ...token.priorPast);
    pastBytes = past.reduce((n, entry) => n + entry.bytes, 0);
    for (const entry of token.redo) pushFuture(entry);
  }
  if (!token || activeGesture === token) activeGesture = null;
  pruneSelection();
  editGen.n++;
  editGen.edits++;
  dirty.set(token ? token.dirty || token.cleanEpoch !== cleanEpoch || token.persistenceEpoch !== persistenceEpoch : true);
  publishHistory();
  return true;
}

export function resetHistory() {
  activeGesture = null;
  past.length = 0;
  future.length = 0;
  pastBytes = 0;
  futureBytes = 0;
  publishHistory();
}

// WS-5.5: test-only introspection for the byte budget (verify-undo-budget.ts).
export function historyStats() {
  return {
    past: past.length,
    future: future.length,
    pastBytes,
    futureBytes,
    budget: HISTORY_BYTE_BUDGET,
    maxEntries: MAX_HISTORY,
  };
}

// ---------------------------------------------------------------------------
// Selection helpers
// ---------------------------------------------------------------------------
export function selectOnly(id: Id) {
  selection.set(new Set([id]));
  partSelection.set(null);
  selectedFrameId.set(null);
}
export function addToSelection(id: Id) {
  selection.update((s) => {
    const n = new Set(s);
    n.add(id);
    return n;
  });
}
export function toggleSelection(id: Id) {
  selection.update((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
}
export function clearSelection() {
  selection.set(new Set());
  partSelection.set(null);
  selectedFrameId.set(null);
  enteredGroupId.set(null);
  figureSelection.set(new Set());
}

// Frame-as-object selection (F8): select a whole figure for move/duplicate/nudge.
export function selectFrame(id: Id) {
  selectedFrameId.set(id);
  selection.set(new Set());
  partSelection.set(null);
}

// Duplicate a figure (frame) with all its elements — remapping element/group ids
// and re-keying captions — placed directly below it on the same canvas (F8). The
// model work lives in the shared pure core (ops.duplicateFigure); the store just
// commits it (for undo) and updates the active/frame selection.
export function duplicateFigure(id: Id) {
  let newFigId: Id | null = null;
  commit((p) => {
    newFigId = duplicateFigureOp(p, id);
  });
  if (newFigId) {
    activeFigureId.set(newFigId);
    selectedFrameId.set(newFigId);
  }
}

// F7: assign panel letters (a, b, c…) to a figure's panel-label text elements by
// reading order (top-to-bottom, then left-to-right) so @fig-x-a refs stay valid
// and follow arrangement. Call after laying panels out. (Shared via ops.)
export function autoLetterPanels(figId: Id) {
  commit((p) => editorCore().autoLetterPanels(p, figId));
}

// Drop ids that no longer exist (after undo/redo/delete).
function pruneSelection() {
  const p = get(project);
  activeCanvasId.update(id => p.canvases.some(c => c.id === id) ? id : p.canvases[0]?.id ?? null);
  const canvas = get(activeCanvasId);
  activeFigureId.update(id => p.figures.some(f => f.id === id && f.canvasId === canvas) ? id : p.figures.find(f => f.canvasId === canvas)?.id ?? null);
  nodeEditId.update(id => p.figures.some(f => f.elements.some(e => e.id === id && e.type === "path")) ? id : null);
  const live = new Set<Id>();
  for (const f of p.figures) for (const e of f.elements) live.add(e.id);
  selection.update((s) => {
    const n = new Set<Id>();
    for (const id of s) if (live.has(id)) n.add(id);
    return n;
  });
  {
    const parts = get(partSelectionsStore).filter((ps) => live.has(ps.elementId));
    if (parts.length !== get(partSelectionsStore).length) setPartSelections(parts);
  }
  // FIG-13: a frame (figure) selection can also dangle after undo removes its figure —
  // clear it so the frame HUD / resize handles don't render against a gone figure.
  selectedFrameId.update((id) => (id && p.figures.some((f) => f.id === id) ? id : null));
  // The Figures-list selection dangles the same way (undo, delete, agent edit).
  figureSelection.update((s) => {
    const n = new Set<Id>();
    for (const f of p.figures) if (s.has(f.id)) n.add(f.id);
    return n.size === s.size ? s : n;
  });
  // P7: an entered-group scope dangles the same way when its registry def goes
  // (undo / delete / ungroup) — drop back to top level.
  enteredGroupId.update((id) => (id && p.figures.some((f) => f.groups?.[id]) ? id : null));
  // P8: the X-ray root dangles identically (its element deleted / group
  // dissolved by an undo or an agent command while the panel is open).
  xrayRoot.update((r) => {
    if (!r) return r;
    const f = p.figures.find((ff) => ff.id === r.figId);
    if (!f) return null;
    if (r.kind === "element") return f.elements.some((e) => e.id === r.elementId) ? r : null;
    if (r.kind === "elements") {
      // A multi-plot root survives while at least one of its plots does; a
      // single survivor collapses to the ordinary element root.
      const ids = r.elementIds.filter((id) => f.elements.some((e) => e.id === id));
      if (!ids.length) return null;
      if (ids.length === 1) return { kind: "element", figId: r.figId, elementId: ids[0] };
      return ids.length === r.elementIds.length ? r : { ...r, elementIds: ids };
    }
    return f.groups?.[r.groupId] ? r : null;
  });
}

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------
export function getActiveFigure(p: Project): Figure | null {
  const id = get(activeFigureId);
  return p.figures.find((f) => f.id === id) ?? null;
}

export function findElement(
  p: Project,
  id: Id,
): { figure: Figure; element: Element } | null {
  for (const f of p.figures) {
    const e = f.elements.find((el) => el.id === id);
    if (e) return { figure: f, element: e };
  }
  return null;
}

// Expand a set of element ids to whole selection UNITS (figure-v1 P7): without
// `scope`, an id inside any registered group pulls in its TOP-level group's
// members DEEP (nested groups select as one — identical to the old flat
// behavior on flat docs); with `scope` (an entered group id — the Canvas wave
// passes it), expansion stops at the child unit directly below that scope.
// Elements sharing a DANGLING groupId (no registry def — e.g. alt-drag copies
// until the Canvas wave adopts cloneGroupsFor) still co-expand by raw id.
export function expandGroups(p: Project, ids: Set<Id>, scope?: Id | null): Set<Id> {
  ids = selectableIds(ids);
  const out = new Set(ids);
  for (const f of p.figures) {
    if (!f.elements.some((e) => ids.has(e.id))) continue;
    const defs = f.groups ?? {};
    const units = new Set<Id>();
    let dangling: Set<Id> | null = null;
    for (const e of f.elements) {
      if (!ids.has(e.id)) continue;
      const u = unitOf(f, e, scope ?? null);
      if (u.groupId) units.add(u.groupId);
      else if (e.groupId && !defs[e.groupId]) (dangling ??= new Set()).add(e.groupId);
    }
    // One traversal, independent of selected group count (no groups × elements scan).
    for (const e of f.elements) {
      const unit = unitOf(f, e, scope ?? null);
      if ((unit.groupId && units.has(unit.groupId)) || (e.groupId && dangling?.has(e.groupId))) out.add(e.id);
    }
  }
  return selectableIds(out);
}

export function selectedElements(p: Project, sel: Set<Id>): Element[] {
  const out: Element[] = [];
  for (const f of p.figures)
    for (const e of f.elements) if (sel.has(e.id)) out.push(e);
  return out;
}

export interface LoadProjectOpts {
  /** Slide projections reuse drawing tools without becoming referenceable figures. */
  figureIdentity?: boolean;
  /** External-reload semantics (W10 live reload / the banner's "Reload theirs"):
   *  an agent/CLI edit to fig/ must not yank the user around or eat their
   *  history. Keeps the active canvas/figure/selection wherever their ids
   *  survive the new model (falling back to first-canvas defaults only when
   *  they don't), and pushes the PRE-reload state as one undo entry instead of
   *  resetting history — so Ctrl+Z after a headless agent edit restores the
   *  pre-agent state (asset BYTES stay outside undo, as everywhere). Initial
   *  loads must NOT pass this: their pre-state is a blank/foreign project. */
  reload?: boolean;
}

export function loadProject(p: Project, dir: string | null, opts: LoadProjectOpts = {}) {
  normalizeProject(p, opts);
  figureSourceHistory = opts.figureIdentity !== false;
  acceptedFigureSourceSizes.clear();
  if (figureSourceHistory) acceptFigureSourceSizes(p.assets.map((a) => ({ assetId: a.id, width: a.naturalWidth, height: a.naturalHeight })));
  const prevCanvas = get(activeCanvasId);
  const prevFigure = get(activeFigureId);
  if (opts.reload) {
    // One history entry per reload: undo = the whole external batch reverts.
    // No markEdited — landing an external change leaves the editor clean.
    pushPast(snapshot(get(project)));
    clearFuture();
  } else {
    resetHistory();
  }
  project.set(p);
  projectDir.set(dir);
  const keptCanvas =
    opts.reload && prevCanvas && p.canvases.some((c) => c.id === prevCanvas) ? prevCanvas : null;
  if (keptCanvas) {
    activeCanvasId.set(keptCanvas);
    const keptFig =
      prevFigure && p.figures.some((f) => f.id === prevFigure && f.canvasId === keptCanvas)
        ? prevFigure
        : null;
    activeFigureId.set(keptFig ?? p.figures.find((f) => f.canvasId === keptCanvas)?.id ?? null);
    // Selection/part/frame/group/xray keep every id that still exists —
    // pruneSelection is the same dangling-id sweep undo/redo run.
    pruneSelection();
  } else {
    const firstCanvas = p.canvases[0]?.id ?? null;
    activeCanvasId.set(firstCanvas);
    const firstFig = p.figures.find((f) => f.canvasId === firstCanvas) ?? p.figures[0] ?? null;
    activeFigureId.set(firstFig?.id ?? null);
    clearSelection();
  }
  hoverId.set(null);
  nodeEditId.update(id => p.figures.some(f => f.elements.some(e => e.id === id && e.type === "path")) ? id : null);
  activeGesture = null;
  dirty.set(false);
  publishHistory();
}

// ---------------------------------------------------------------------------
// Canvases (pages)
// ---------------------------------------------------------------------------
export function figuresOnCanvas(p: Project, canvasId: Id | null): Figure[] {
  return p.figures.filter((f) => f.canvasId === canvasId);
}

// Switch the active canvas and focus its first figure.
export function setActiveCanvas(id: Id) {
  activeCanvasId.set(id);
  const fig = figuresOnCanvas(get(project), id)[0] ?? null;
  activeFigureId.set(fig?.id ?? null);
  clearSelection(); // rows included — a pick never carries over to another canvas
}

// Add a new canvas (with one blank figure) and switch to it.
export function addCanvas() {
  const cid = newId("canvas");
  commit((p) => {
    p.canvases.push({ id: cid, name: `Canvas ${p.canvases.length + 1}` });
    // Through the ops core so the new figure APPENDS to the figure family
    // (a raw blankFigure would claim "Figure 1" and collide across canvases).
    createFigure(p, { canvasId: cid });
  });
  setActiveCanvas(cid);
}

export function renameCanvas(id: Id, name: string) {
  commit((p) => {
    const c = p.canvases.find((c) => c.id === id);
    if (c) c.name = name;
  });
}

// Delete a canvas (and all its figures). Refuses to remove the last canvas.
export function deleteCanvas(id: Id) {
  if (get(project).canvases.length <= 1) return;
  const wasActive = get(activeCanvasId) === id;
  commit((p) => {
    deleteCanvasOp(p, id);
  });
  if (wasActive) {
    const first = get(project).canvases[0]?.id;
    if (first) setActiveCanvas(first);
  }
}
