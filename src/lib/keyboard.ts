import { scene3dManifests } from "./model3d/store";
import "./editorCore"; // links the editor core into the store (./editorLink)
import { yieldsToShellModal, isAnnotateChord } from "../shell/agent/annotationVisibility";
import { openFigureMeta } from "./figure/metadataState";
import { pushToast } from "./toast";
import { selectionTargets } from "./interact/selectionTargets";
import { requestFigureDeletion, figureDeletion } from "./project/figureDeletion";
import { get } from "svelte/store";
import {
  project,
  selection,
  editorSelectionExclusions,
  partSelection,
  partSelections,
  setPartSelections,
  activeFigureId,
  activeTool,
  undo,
  redo,
  commit,
  beginGesture,
  mutateFigure,
  editGen,
  clearSelection,
  selectedFrameId,
  duplicateFigure,
  newId,
  lastDupOffset,
  nodeEditId,
  expandGroups,
  enteredGroupId,
  figuresOnCanvas,
  activeCanvasId,
  selectedFigureIds,
  lastArrangeRows,
  cascadeState,
  gestureCancelHook,
  xrayOpen,
  xrayRoot,
  importerOpen,
  importerDetached,
  importerPinRequested,
  figureCatalog,
  embeddedProjectRoot,
  projectDir,
  type Tool,
} from "./store";
import { storeTenant } from "./tenancy";
import { toggleActiveRange } from "./textEditRange";
import type { Asset, Element, GroupDef, Figure } from "./types";
import { FLUX_CLIP_MARKER, decidePaste, pastedImageName } from "./clipboardPaste";
import { archivePastedImage, importDroppedFiles } from "./io";
import { ancestorsOf, cloneGroupsFor, groupDefs, membersDeep, unitKeyOf, unitOf } from "./groups";
import { cascadeUnits } from "./cascade";
import {
  alignElements,
  distributeElements,
  flipElements,
  gridItemCount,
  validRowCounts,
  type AlignKind,
} from "./geometry";
import { saveProject, openProject, importAssets } from "./io";
import { presetPicker } from "./presets";
import { fluxFigMenuOpen, settingsOpen, helpOpen, shellModalOpen, inspectorHidden, leftRailHidden } from "./settings";
import { dissectTarget, openDissectForSelection } from "./dissect/state";
import { requestRailFocus, railQuickLook, railHostFor, railFoldersOpen } from "./plotsRail/railState";
import "./plotsRail/figureRailHost";
import { plotsRailOwnsKey, inPlotsRailScope } from "./plotsRail/keyScope";
import { reflowTexts } from "./text";
import { plotManifests } from "./plot/store";
import { partDrawnHidden, partFamily } from "./xray/rowContext";
import { partKind, partNode, readPartStyle } from "./plot/partStyle";
import * as ops from "./ops";
import { modelOrbit } from "./model3d/orbitSession";
import { openAlignArrange, closeAlignArrange, handleAlignArrangeKey, crystallizeSelection } from "./interact/alignArrange";
import { reattachClones } from "./slide/attach";
import { copySelectedPlotPath } from "./figure/commands";
import { figurePlacement } from "./figure/placement";
import { fluximgLiveUnavailable, holdLiveKeys, liveKeyOwner, openFluximgLive } from "./fluximg/live/session";
import { tiffAsk } from "./fluximg/tiffAsk";
import { isPencilSelectKey, pencilMenuOpen, pencilSession } from "./interact/pencilState";

let clipboard: Element[] = [];
// Group defs snapshotted with the copy (chains of the copied elements), so a
// paste can clone names/nesting even after the source figure changes.
let clipboardGroups: Record<string, GroupDef> = {};

function activeFig() {
  const p = get(project);
  return p.figures.find((f) => f.id === get(activeFigureId)) ?? null;
}

// Alt+L: toggle the selected text element(s) as figure panel labels (each marked
// label becomes a caption block). If all selected texts are already labels, this
// unmarks them; otherwise it marks them all.
function togglePanelLabel() {
  const sel = editableIds();
  const fig = activeFig();
  if (!fig || sel.size === 0) return;
  const texts = fig.elements.filter((e) => sel.has(e.id) && e.type === "text");
  if (texts.length === 0) return;
  const allOn = texts.every((e) => e.type === "text" && e.panelLabel);
  commit((p) => {
    const f = p.figures.find((ff) => ff.id === fig.id)!;
    for (const e of f.elements) {
      if (sel.has(e.id) && e.type === "text") e.panelLabel = !allOn;
    }
  });
}

function editableIds(): Set<string> {
  const ids = get(selection);
  const excluded = get(editorSelectionExclusions);
  return new Set(get(project).figures.flatMap(fig => selectionTargets(fig, ids, { editable: true, excluded }).map(e => e.id)));
}

function withSelected(fn: (els: Element[], figId: string, figure: Figure) => void) {
  const sel = editableIds();
  const fig = activeFig();
  if (!fig || sel.size === 0) return;
  commit((p) => {
    const f = p.figures.find((ff) => ff.id === fig.id)!;
    const els = selectionTargets(f, sel, { editable: true });
    fn(els, f.id, f);
  });
}

function doAlign(kind: AlignKind) {
  withSelected((els,_,figure) => alignElements(els, kind, {figure,scope:get(enteredGroupId)}));
}
function doDistribute(axis: "h" | "v", gap?: number) {
  withSelected((els,_,figure) => distributeElements(els, axis, gap, {figure,scope:get(enteredGroupId)}));
}

// ---------------------------------------------------------------------------
// Align / Arrange share one editor-local transaction controller.
// ---------------------------------------------------------------------------
// Compatibility exports for Inspector/bridge callers; one controller owns all visits.
export function enterArrange() { openAlignArrange("arrange"); }
export function commitArrange() { closeAlignArrange(); }
export function cancelArrange() { closeAlignArrange(true); }

// Open the cascade popover on the current selection (chord + Inspector
// button). Silent no-op below 2 selection UNITS (a whole group is one unit) —
// the bringInside posture for an inapplicable chord.
export function openCascade() {
  const fig = activeFig();
  if (!fig) return;
  if (cascadeUnits(fig, [...editableIds()]).length < 2) return;
  cascadeState.set({ kind: "elements" });
}

// One-shot grid arrange for the Inspector buttons (each = one undo entry).
export function arrangeToRows(rows: number) {
  const fig = activeFig();
  const sel = get(selection);
  if (!fig || sel.size < 2 || get(partSelection) || get(partSelections).length || get(project).figures.filter(f=>f.elements.some(e=>sel.has(e.id))).length>1) return;
  const n = gridItemCount(fig.elements.filter((e) => sel.has(e.id)),{figure:fig,scope:get(enteredGroupId)});
  if (n < 2) return;
  const v = validRowCounts(n);
  const r = v.reduce((b, x) => (Math.abs(x - rows) < Math.abs(b - rows) ? x : b));
  commit(p=>ops.arrangePanels(p,fig.id,{ids:[...sel],scope:get(enteredGroupId),excluded:get(editorSelectionExclusions),mode:"reflow",rows:r,anchor:{x:.5,y:.5}}));
  lastArrangeRows.set(r);
}

// WS-1 Fix 5: held arrow-key nudges coalesce into ONE undo entry — key
// auto-repeat (~30/s) used to pay a full commit() (structuredClone snapshot +
// unscoped notify) per repeat. A session = beginGesture once, then scoped
// mutateFigure per repeat; it closes ~350ms after the last repeat. The editGen
// guard makes reuse safe: if ANY other edit/undo/gesture landed since our last
// nudge, the generation moved and we open a fresh gesture instead of mutating
// someone else's undo entry.
const nudgeSession = { open: false, gen: -1, timer: null as ReturnType<typeof setTimeout> | null };
function nudge(dx: number, dy: number) {
  const sel = editableIds();
  const fig = activeFig();
  if (!fig || sel.size === 0) return;
  const targets = new Set(selectionTargets(fig, sel, { editable: true }).map(e => e.id));
  if (!targets.size) return;
  if (!nudgeSession.open || editGen.n !== nudgeSession.gen) beginGesture();
  nudgeSession.open = true;
  mutateFigure(fig.id, (p) => {
    const f = p.figures.find((ff) => ff.id === fig.id);
    if (!f) return;
    for (const e of f.elements)
      if (targets.has(e.id)) {
        e.x += dx;
        e.y += dy;
      }
  });
  nudgeSession.gen = editGen.n;
  if (nudgeSession.timer) clearTimeout(nudgeSession.timer);
  nudgeSession.timer = setTimeout(() => (nudgeSession.open = false), 350);
}

// Nudge the drilled-in plot PART instead of the element: increments the
// id-keyed {dx,dy} override. NOTE the step is in PLOT-LOCAL user units (the
// SVG's own coordinate space), not canvas px — the same units a part-move drag
// commits, so nudges and drags compose. One undo entry per keypress.
function nudgePart(ddx: number, ddy: number): boolean {
  const parts = get(partSelections);
  if (!parts.length) return false;
  const editable = editableIds();
  const list = parts.filter((ps) => editable.has(ps.elementId));
  if (!list.length) return true;
  commit((p) => {
    for (const ps of list)
      for (const f of p.figures)
        for (const e of f.elements) {
          if (e.id !== ps.elementId || e.type !== "plot") continue;
          const ov = e.overrides?.[ps.partId];
          const dx = (Number(ov?.dx ?? 0) || 0) + ddx;
          const dy = (Number(ov?.dy ?? 0) || 0) + ddy;
          ops.setPartOverride(p, ps.elementId, ps.partId, { dx, dy });
        }
  });
  return true;
}

// Ctrl/Cmd+B/I/U. A drilled-in TEXT-KIND plot part toggles via an id-keyed
// override (fontWeight / fontStyle / textDecoration — survives regeneration);
// else the selected text elements toggle together (ops.toggleTextStyle:
// all-on → off, else on) and re-wrap (bold changes metrics). Returns false
// when nothing applicable — the caller then does NOT preventDefault.
function toggleBIU(which: ops.TextToggle): boolean {
  const ps = get(partSelection);
  if (ps) {
    if (!editableIds().has(ps.elementId)) return true;
    const p = get(project);
    let plot: Element | null = null;
    for (const f of p.figures)
      for (const e of f.elements) if (e.id === ps.elementId && (e.type === "plot" || e.type === "model3d")) plot = e;
    if (plot && (plot.type === "plot" || plot.type === "model3d")) {
      const manifest = plot.type === "model3d" ? get(scene3dManifests)[plot.assetId] : get(plotManifests)[plot.assetId];
      const kind = partKind(manifest, ps.partId, partNode(plot, ps.partId));
      if (kind === "text") {
        const cur = readPartStyle(plot, ps.partId, manifest);
        const patch =
          which === "bold"
            ? { fontWeight: Number(cur.fontWeight ?? 400) >= 600 ? 400 : 700 }
            : which === "italic"
              ? { fontStyle: (cur.fontStyle === "italic" ? "normal" : "italic") as "normal" | "italic" }
              : { textDecoration: cur.textDecoration === "underline" ? "none" : "underline" };
        const parts = get(partSelections);
        commit((p2) => {
          for (const q of parts) ops.setPartOverride(p2, q.elementId, q.partId, patch);
        });
        return true;
      }
    }
  }
  // Letters selected in a text box (kept after the inline editor closed) take
  // the toggle; the box does not (textEditRange.ts).
  if (toggleActiveRange(which)) return true;
  const sel = editableIds();
  if (sel.size === 0) return false;
  const p = get(project);
  let anyText = false;
  for (const f of p.figures)
    for (const e of f.elements) if (sel.has(e.id) && e.type === "text") anyText = true;
  if (!anyText) return false;
  const list = [...sel];
  commit((p2) => {
    ops.toggleTextStyle(p2, list, which);
    reflowTexts(p2, list);
  });
  return true;
}

// 'x': toggle hidden. A drilled part toggles its override; else the selected
// elements toggle together (all-visible → hide all; any-hidden → show all).
function toggleHiddenX(): boolean {
  const parts = get(partSelections);
  if (parts.length) {
    // Any shown → hide all; every one hidden → show all (the Layers rule).
    const p0 = get(project);
    // As DRAWN (the rendering rule), so a tick label hidden with its family reads hidden.
    const isHidden = (ps: { elementId: string; partId: string }) =>
      p0.figures.some((f) => f.elements.some((e) => e.id === ps.elementId && (e.type === "plot" ? partDrawnHidden(get(plotManifests)[e.assetId], e.overrides, ps.partId) : e.type === "model3d" && Boolean(readPartStyle(e, ps.partId, get(scene3dManifests)[e.assetId]).hidden))));
    const hide = parts.some((ps) => !isHidden(ps));
    commit((p) => {
      for (const ps of parts) ops.setPartHidden(p, ps.elementId, ps.partId, hide);
    });
    return true;
  }
  const sel = get(selection);
  if (sel.size === 0) return false;
  const p0 = get(project);
  let anyHidden = false;
  for (const f of p0.figures)
    for (const e of f.elements) if (sel.has(e.id) && e.hidden) anyHidden = true;
  commit((p) => ops.setElementStyle(p, [...sel], { hidden: !anyHidden }));
  return true;
}

function deleteSelected() {
  const sel = editableIds();
  if (sel.size === 0) return;
  // WS-3.1: route through the pure op — identical filter PLUS gcGroups (the
  // hand-rolled version accumulated orphan GroupDefs until the next load heal).
  const p = get(project);
  const targets = p.figures.flatMap(f => selectionTargets(f, sel, { editable: true }).map(e => e.id));
  if (!targets.length) return;
  commit((p) => ops.deleteElements(p, targets));
  selection.set(new Set([...sel].filter(id => !targets.includes(id))));
}

function duplicateSelected() {
  const sel = editableIds();
  const fig = activeFig();
  if (!fig || sel.size === 0) return;
  // Step by the last move / alt-drag-copy offset (Figma-style repeat), or a small
  // default nudge if there was no prior transform.
  const off = get(lastDupOffset);
  let newIds: string[] = [];
  commit((p) => {
    newIds = ops.duplicateElements(p, fig.id, [...sel], { dx: off.dx, dy: off.dy });
  });
  // Re-select the copies so repeated Ctrl+D keeps stepping by the same offset.
  if (newIds.length) selection.set(new Set(newIds));
}

function flipSelected(axis: "h" | "v") {
  withSelected((els) => flipElements(els, axis));
}

// Ctrl/Cmd+Shift+I ("inside"): bring the selection inside the figure frame —
// each unit translated the minimal distance (never resized; overlaps allowed;
// oversized elements positioned to cover the frame). The rescue for imports
// that land outside the frame at true physical size. One undo entry.
function bringInsideSelected() {
  const sel = editableIds();
  const fig = activeFig();
  if (!fig || sel.size === 0) return;
  commit((p) => ops.bringInside(p, fig.id, [...sel], get(editorSelectionExclusions)));
}

// Cmd/Ctrl+Shift+L: toggle the lock flag across the selection (F6). Locks if any
// is unlocked, else unlocks — one undo entry.
function toggleLockSelected() {
  const sel = get(selection);
  if (sel.size === 0) return;
  const p0 = get(project);
  let allLocked = true;
  for (const f of p0.figures)
    for (const e of f.elements) if (sel.has(e.id) && !e.locked) allLocked = false;
  commit((p) => {
    for (const f of p.figures)
      for (const e of f.elements) if (sel.has(e.id)) e.locked = !allLocked;
  });
}

// --- Frame-as-object keyboard ops (F8): when a figure frame is selected as a
// whole (and no elements are), arrows nudge it, Ctrl+D duplicates it, Delete
// removes it (keeping at least one figure per canvas). ---
function frameSelected(): string | null {
  const fid = get(selectedFrameId);
  return fid && get(selection).size === 0 ? fid : null;
}

function nudgeFrame(dx: number, dy: number) {
  const fid = frameSelected();
  if (!fid) return;
  commit((p) => {
    const f = p.figures.find((ff) => ff.id === fid);
    if (f) {
      f.x += dx;
      f.y += dy;
    }
  });
}

/** Alt+↑/↓ — move the picked figure rows one slot up or down the sidebar's
 *  Figures list (the model order the canvas files persist). Acts on the row
 *  pick (Shift/Ctrl+click in the sidebar) or, with none, on the active figure.
 *  Order only: nothing moves on the canvas and no number changes — renumbering
 *  stays Figure-Meta’s job (Ctrl+R). Returns false when there is nothing to move
 *  (no figure, or the block is already against that end), so the chord falls
 *  through instead of silently eating the key. */
function moveFigureInOrder(delta: number): boolean {
  // Figure tenant only: in slide mode the store's "figures" are SLIDES, whose
  // order lives in the deck overlay and moves through commitDeckLive (same
  // reasoning as Ctrl+R's namer guard).
  if (storeTenant() !== "figure") return false;
  const p = get(project);
  let ids = selectedFigureIds(p, get(activeCanvasId));
  // A frame selected on canvas is what the user is working on — unless it is
  // already part of the row pick.
  const frame = frameSelected();
  if (frame && !ids.includes(frame)) ids = [frame];
  const home = p.figures.find((f) => f.id === ids[0]);
  if (!home) return false;
  const sibs = figuresOnCanvas(p, home.canvasId).map((f) => f.id);
  const moving = new Set(ids);
  const rest = sibs.filter((id) => !moving.has(id));
  const first = sibs.findIndex((id) => moving.has(id));
  // ops.reorderFigures counts its target among the figures that stay put.
  const at = sibs.slice(0, first).filter((id) => !moving.has(id)).length + delta;
  if (at < 0 || at > rest.length) return false; // already against that end
  commit((pp) => ops.reorderFigures(pp, ids, at));
  return true;
}

function deleteFrame(): boolean {
  const fid = frameSelected();
  if (!fid) return false;
  void requestFigureDeletion("figure", fid);
  return true;
}

function copySelected(ids: ReadonlySet<string> = get(selection)) {
  const sel = ids;
  const fig = activeFig();
  if (!fig) return;
  clipboard = fig.elements.filter((e) => sel.has(e.id)).map((e) => structuredClone(e));
  clipboardGroups = {};
  for (const e of clipboard)
    for (const gid of ancestorsOf(fig, e.groupId))
      if (!clipboardGroups[gid]) clipboardGroups[gid] = structuredClone(groupDefs(fig)[gid]);
  // Stamp the OS clipboard so paste arbitration sees the in-app copy as the
  // most recent one (clipboardPaste.decidePaste). Fire-and-forget: headless
  // or permission-denied environments just keep the internal fallback path.
  if (clipboard.length) void navigator.clipboard?.writeText(FLUX_CLIP_MARKER).catch(() => {});
}

/** Ctrl/Cmd+X: cut = copy + delete, one undo entry (the removal). What lands
 *  on the clipboard is exactly what leaves the figure: the EDITABLE targets of
 *  the selection (locked / hidden units stay behind, the same rule Delete
 *  applies), so a cut never copies something it did not remove. */
function cutSelected() {
  const sel = editableIds();
  const fig = activeFig();
  if (!fig || sel.size === 0) return;
  const targets = new Set(selectionTargets(fig, sel, { editable: true }).map((e) => e.id));
  if (!targets.size) return;
  copySelected(targets);
  commit((p) => ops.deleteElements(p, [...targets]));
  selection.set(new Set([...get(selection)].filter((id) => !targets.has(id))));
}

function paste(imageRecords: Asset[] = []) {
  if (!clipboard.length) return;
  const fig = activeFig();
  if (!fig) return;
  const assetIds = new Set([...get(project).assets.map(a => a.id), ...imageRecords.map(a => a.id)]);
  const unknown = clipboard.filter(e => (e.type === "image" || e.type === "plot" || e.type === "model3d" || e.type === "fluximg") && !assetIds.has(e.assetId));
  if (unknown.length) {
    // An image (fluximg) copied from a slide that only slides have placed: its bundle is the project's own, only the
    // figure's record of it is missing. The record is read from the bundle, then the paste runs again with it (one
    // undo step for the record and the copy), as "Send slide to canvas" does.
    if (!imageRecords.length && unknown.every(e => e.type === "fluximg")) {
      const copied = unknown as Array<Extract<Element, { type: "fluximg" }>>, held = clipboard;
      void import("./fluximg/import").then((m) => m.figureRecordsOfSlideImages(copied)).then((records) => { if (records?.length && clipboard === held) paste(records); });
      return;
    }
    pushToast("info", "Import the copied image, plot or 3D model into this project before pasting."); return;
  }
  if (clipboard.some(e => e.type === "model3d") && storeTenant() !== "figure") {
    pushToast("info", "3D models can currently be pasted into figures."); return;
  }
  const videos = clipboard.filter(e => e.type === "video");
  if (videos.length && storeTenant() !== "slide") {
    pushToast("info", "Video clips can only be pasted into slides."); return;
  }
  if (videos.some(e => !get(project).assets.some(a => a.id === e.assetId) || !get(project).assets.some(a => a.id === e.posterAssetId))) {
    pushToast("info", "Import this video from Plots into the destination deck first."); return;
  }
  const newIds: string[] = [];
  // FIG-3 → P7: cloneGroupsFor remaps group identity so pasted copies form NEW
  // groups (same names/nesting) instead of staying linked to the originals
  // (which made selecting/moving a paste drag the source).
  const remap = new Map<string, string>();
  commit((p) => {
    const f = p.figures.find((ff) => ff.id === fig.id)!;
    for (const record of imageRecords) if (!p.assets.some((a) => a.id === record.id)) p.assets.push(record);
    const cloned = cloneGroupsFor(clipboardGroups, clipboard, remap);
    if (Object.keys(cloned).length) {
      f.groups = f.groups ?? {};
      Object.assign(f.groups, cloned);
    }
    const pasted: Element[] = [], ids = new Map<string, string>();
    for (const e of clipboard) {
      const c = structuredClone(e);
      c.id = newId(c.type);
      ids.set(e.id, c.id);
      c.x += 20;
      c.y += 20;
      if (c.groupId) c.groupId = remap.get(c.groupId) ?? c.groupId;
      newIds.push(c.id);
      pasted.push(c);
    }
    reattachClones(pasted, ids);
    f.elements.push(...pasted);
  });
  selection.set(new Set(newIds));
}

/** The ONE paste entry — wired to the window "paste" event by FigureMode and
 *  SlideMode (the keydown Ctrl+V branch no longer pastes: a real Ctrl+V always
 *  fires the native paste event, which — unlike keydown — carries the OS
 *  clipboard contents synchronously). Decides between the internal element
 *  clipboard and an OS-clipboard image (Figma-style screenshot paste through
 *  the standard import pipeline; slide mode's asset sink applies as usual). */
export function handleEditorPaste(e: ClipboardEvent, figId: string | null) {
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
  if (get(nodeEditId)) return; // node-edit is modal — don't drop elements mid-edit
  // A TIFF copied in the file manager: converted like a dropped one (its path comes from the File, as for a drop).
  const tiffs = [...(e.clipboardData?.files ?? [])].filter((f) => /\.tiff?$/i.test(f.name) || /^image\/tiff$/i.test(f.type));
  if (tiffs.length && figId && !(e.clipboardData?.getData("text/plain") ?? "").startsWith(FLUX_CLIP_MARKER)) {
    e.preventDefault();
    void importDroppedFiles(tiffs, figId).catch((error) => pushToast("error", "Could not paste the TIFF", { detail: String(error) }));
    return;
  }
  const item = [...(e.clipboardData?.items ?? [])].find((it) => /^image\/(png|svg)/.test(it.type));
  const action = decidePaste({
    text: e.clipboardData?.getData("text/plain") ?? "",
    hasImage: !!item,
    internalCount: clipboard.length,
  });
  if (action === "none") return;
  e.preventDefault();
  if (action === "elements") {
    paste();
    return;
  }
  const file = item?.getAsFile();
  if (!file || !figId) return;
  const ext = /svg/i.test(file.type) ? "svg" : "png";
  const name = pastedImageName(new Date(), ext);
  const named = new File([file], name, { type: file.type });
  // The import writes a derived copy into fig/assets/; this keeps the user's own
  // copy under plots/, because a pasted image has no source file to re-sync from.
  void archivePastedImage(named, name);
  void importDroppedFiles([named], figId).catch(error=>pushToast("error", "Could not paste image", { detail: String(error) }));
}

// ⌘G — one shared op (ops.group): named registry group, nesting, z-splice.
// Pre-checks the unit count so a no-op chord doesn't burn an undo entry, and
// re-selects the new group's members deep (a partial selection pulls in its
// whole group, so the selection must widen to match the model).
function groupSelected() {
  const sel = editableIds();
  const fig = activeFig();
  if (!fig || sel.size === 0) return;
  const keys = new Set<string>();
  for (const e of fig.elements) if (sel.has(e.id)) keys.add(unitKeyOf(fig, e, null));
  if (keys.size < 2) return;
  let gid: string | null = null;
  commit((p) => {
    gid = ops.group(p, [...sel]);
  });
  if (gid) {
    const f2 = activeFig();
    if (f2) selection.set(new Set(membersDeep(f2, gid).map((e) => e.id)));
  }
}

// ⌘⇧G — dissolve the selection's top-level groups via the shared ops.ungroup
// (members → parent group or loose; child groups reparent; registry GC'd).
function ungroupSelected() {
  const sel = editableIds();
  const fig = activeFig();
  if (!fig || sel.size === 0) return;
  if (!fig.elements.some((e) => sel.has(e.id) && e.groupId)) return;
  commit((p) => ops.ungroup(p, [...sel]));
}

function selectAll() {
  const fig = activeFig();
  if (!fig) return;
  selection.set(new Set(fig.elements.map((e) => e.id)));
}

// Select-all-with-same (Feature 9): from the single selected element, select every
// element sharing its `by` facet, in the active figure (or whole project).
function selectMatching(by: ops.MatchBy, scope: "figure" | "project" = "figure") {
  const sel = get(selection);
  if (sel.size !== 1) return;
  const p = get(project);
  const matched = ops.matchElements(p, [...sel][0], by, scope);
  if (matched.length) selection.set(expandGroups(p, new Set(matched)));
}

// Copy/paste properties (Feature 10). A style snapshot (no geometry / text content)
// captured from one element, applied to any selection (setElementStyle keeps only
// each element's valid props, so cross-type pastes are safe).
let styleClipboard: ops.ElementStylePatch | null = null;
function copyStyle() {
  const sel = get(selection);
  if (sel.size !== 1) return;
  const p = get(project);
  let el: Element | null = null;
  for (const f of p.figures) for (const e of f.elements) if (e.id === [...sel][0]) el = e;
  if (!el) return;
  const s: ops.ElementStylePatch = { opacity: el.opacity };
  if (el.type === "text") {
    s.color = el.color; s.fontFamily = el.fontFamily; s.fontSize = el.fontSize;
    s.fontWeight = el.fontWeight; s.fontStyle = el.fontStyle; s.align = el.align;
    if (el.underline != null) s.underline = el.underline;
    if (el.lineHeight != null) s.lineHeight = el.lineHeight;
  }
  if (el.type === "rect" || el.type === "ellipse" || el.type === "path") { s.fill = el.fill; s.stroke = el.stroke; s.strokeWidth = el.strokeWidth; }
  if (el.type === "line") { s.stroke = el.stroke; s.strokeWidth = el.strokeWidth; }
  if (el.type === "rect") s.cornerRadius = el.cornerRadius;
  styleClipboard = s;
}
function pasteStyle() {
  if (!styleClipboard) return;
  const list = [...editableIds()];
  if (!list.length) return;
  const patch = styleClipboard;
  // GUI seam: setElementStyle is DOM-free (it only invalidates the wrap
  // cache); re-wrap + re-hug the affected texts in the same undo entry.
  commit((p) => {
    ops.setElementStyle(p, list, patch);
    reflowTexts(p, list);
  });
}

function raise(toEnd: boolean) {
  // Move selected elements to the front (toEnd) or back of the z-order.
  // WS-3.1: routed through ops.setZOrder — group-aware (units move as intact
  // blocks; the old flat filter fragmented a group's contiguous run).
  const sel = editableIds();
  const fig = activeFig();
  if (!fig || sel.size === 0) return;
  commit((p) => ops.setZOrder(p, fig.id, [...sel], toEnd ? "front" : "back"));
}

function bump(forward: boolean) {
  // WS-3.1: routed through ops.setZOrder — the flat adjacent swap could slide
  // a loose element INTO a foreign group's contiguous run; unit logic can't.
  const sel = editableIds();
  const fig = activeFig();
  if (!fig || sel.size === 0) return;
  commit((p) => ops.setZOrder(p, fig.id, [...sel], forward ? "forward" : "backward"));
}

const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  k: "scale",
  h: "hand",
  t: "text",
  o: "ellipse",
  l: "line",
  p: "pen",
};

// Open the unified X-Ray (figure-v1 P8), pinning its root target:
//   1. a drilled part → its OWNING PLOT element;
//   2. a single selected plot element → that element;
//   3. a selection entirely under ONE group unit (respecting the entered-group
//      scope) → that group — covers "click a group, R" (members expand to
//      the whole set) and any member subset of a single group.
//   4. otherwise the plots / models among the selection (Ctrl+A, then R) —
//      after the group rule, so a group holding a plot still roots on the group.
// Nothing x-rayable in the selection keeps today's no-op.
//
// Shift+Alt+R opens on the FAMILY: each drilled part widens one level first
// (one tick label → its tick labels; an axis title → its axis — rowContext
// partFamily), and that pick is published to the canvas before the X-ray opens.
/** R on exactly one selected image opens its live view. False when the selection is anything else. */
function openSelectedFluximgLive(): boolean {
  const sel = get(selection);
  if (sel.size !== 1 || get(partSelection)) return false;
  const id = [...sel][0];
  for (const f of get(project).figures) {
    const el = f.elements.find((e) => e.id === id);
    if (!el) continue;
    if (el.type !== "fluximg") return false;
    const reason = fluximgLiveUnavailable(id);
    if (reason) { pushToast("info", reason); return true; }
    return openFluximgLive(id);
  }
  return false;
}

function openXray(family = false): boolean {
  if (family) widenPartsToFamily();
  const p = get(project);
  const ps = get(partSelection);
  const sel = get(selection);
  // A common-part pick carries a primary part too. Reopening must retain
  // every selected plot instead of letting that primary collapse the root.
  if (ps && sel.size <= 1) {
    for (const f of p.figures) {
      const el = f.elements.find((e) => e.id === ps.elementId);
      if (el && (el.type === "plot" || el.type === "model3d" || el.type === "fluximg")) {
        xrayRoot.set({ kind: "element", figId: f.id, elementId: el.id });
        xrayOpen.set(true);
        return true;
      }
    }
  }
  if (sel.size === 0) return false;
  const fig = p.figures.find((f) => f.elements.some((e) => sel.has(e.id)));
  if (!fig) return false;
  const els = fig.elements.filter((e) => sel.has(e.id));
  // (an image: Shift+Alt+R, or R with one of its objects picked; R alone on an image is its live view)
  if (els.length === 1 && (els[0].type === "plot" || els[0].type === "model3d" || els[0].type === "fluximg")) {
    xrayRoot.set({ kind: "element", figId: fig.id, elementId: els[0].id });
    xrayOpen.set(true);
    return true;
  }
  // Several plots selected → ONE multi-plot x-ray: each plot's tree side by
  // side, plus the parts they all share (hide the x-axis of four plots at once).
  if (els.length > 1 && els.every((e) => e.type === "plot" || e.type === "model3d")) {
    xrayRoot.set({ kind: "elements", figId: fig.id, elementIds: els.map((e) => e.id) });
    xrayOpen.set(true);
    return true;
  }
  const scope = get(enteredGroupId);
  const groupRoot = (): string | null => {
    let gid: string | null = null;
    for (const e of els) {
      // Unit at the current scope; a DIRECT member of the entered group is its
      // own unit (groupId null) — those root on the entered group itself, so
      // R inside a group still x-rays "the group I'm standing in".
      const u = unitOf(fig, e, scope);
      const g = u.groupId ?? (scope && ancestorsOf(fig, e.groupId).includes(scope) ? scope : null);
      if (!g) return null; // a loose element in the mix — nothing to root on
      if (gid === null) gid = g;
      else if (gid !== g) return null; // spans two units
    }
    return gid;
  };
  const gid = groupRoot();
  if (gid) {
    xrayRoot.set({ kind: "group", figId: fig.id, groupId: gid });
    xrayOpen.set(true);
    return true;
  }
  // A mixed selection (Ctrl+A: plots + panel letters + text): x-ray its plots.
  const plots = els.filter((e) => e.type === "plot" || e.type === "model3d");
  if (plots.length === 1) xrayRoot.set({ kind: "element", figId: fig.id, elementId: plots[0].id });
  else if (plots.length > 1) xrayRoot.set({ kind: "elements", figId: fig.id, elementIds: plots.map((e) => e.id) });
  else return false;
  xrayOpen.set(true);
  return true;
}

/** Every drilled plot part → its family, one level up (deduped). A part at the top of its plot
 *  has no family below the plot: it gives way to the plot itself. Models keep their parts. */
function widenPartsToFamily() {
  const parts = get(partSelections);
  if (!parts.length) return;
  const p = get(project), ms = get(plotManifests);
  const out: { elementId: string; partId: string }[] = [], seen = new Set<string>(), plotsOnly = new Set<string>();
  for (const ps of parts) {
    const el = p.figures.flatMap((f) => f.elements).find((e) => e.id === ps.elementId);
    const m = el?.type === "plot" ? ms[el.assetId] : undefined;
    const fam = el?.type === "model3d" ? ps.partId : m ? partFamily(m, ps.partId) : null;
    if (!fam) { plotsOnly.add(ps.elementId); continue; }
    const key = ps.elementId + "\u0000" + fam;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ elementId: ps.elementId, partId: fam });
  }
  selection.set(new Set([...out.map((x) => x.elementId), ...plotsOnly]));
  if (out.length) setPartSelections(out);
  else partSelection.set(null);
}

/**
 * A surface over the canvas that owns every key while it is up: the FluxFig Menu, Settings, Help, the X-ray, the
 * docked importer, the Cascade popover, the figure catalog, the Dissect viewer, the rail's quick look, a shell modal.
 * The canvas keymap yields to them, and so does an image's live board (FluximgBoard).
 */
export function editorOverlayOwnsKeys(): boolean {
  return (
    get(fluxFigMenuOpen) || get(pencilMenuOpen) ||
    get(settingsOpen) ||
    get(helpOpen) ||
    get(xrayOpen) ||
    (get(importerOpen) && !get(importerDetached)) ||
    !!get(cascadeState) ||
    !!(get(figureCatalog) || get(figureDeletion)) ||
    !!get(dissectTarget) ||
    !!get(railQuickLook) ||
    get(shellModalOpen)
  );
}
// An image's live board takes no key while one of them is up.
holdLiveKeys(() => (editorOverlayOwnsKeys() ? "overlay" : null));

export function handleKey(e: KeyboardEvent) {

  if (yieldsToShellModal(e) || isAnnotateChord(e)) return;
  // A focused editing surface owns its commands even when window listeners
  // were registered in a different order. Never also nudge/delete the canvas.
  if (e.defaultPrevented) return;
  const owner = e.target instanceof HTMLElement ? e.target : null;
  if (owner?.closest('.animator, [data-command-scope="animation"]') || (get(modelOrbit) && owner?.closest('[data-command-scope="model3d-orbit"]'))) return;
  if (owner?.tagName === "SELECT") return;
  // the FluxFig Menu / Settings / Help / X-Ray / Importer / Cascade popover /
  // Figure-Meta Name tab / Dissect viewer own all keys while open.
  if (editorOverlayOwnsKeys()) return;
  // An image's live board takes its own keys (live/keys.ts) and holds the canvas's other unmodified keys (Delete,
  // tool letters: nothing edits the image under it). Function keys, the page keys and every Ctrl / Cmd / Alt chord
  // pass: undo and redo step through the board's own gestures, and saving must keep working.
  if (liveKeyOwner(e)) return;
  // The TIFF asking surface on the canvas owns the unmodified keys while it is open (TiffAskSurface.svelte).
  if (get(tiffAsk) && !(e.ctrlKey || e.metaKey)) return;

  // The Plots rail owns its own unmodified keys (tool letters type into its search, arrows move
  // between tiles); chords still reach this keymap — Ctrl+Z undoes a rail insert.
  if (plotsRailOwnsKey(e)) return;

  // Node-edit mode (Feature 1) owns the keyboard: Canvas.svelte handles
  // Enter/Esc/Delete/Tab on the vector nodes. Yield everything so Delete doesn't
  // nuke the whole path and Esc doesn't just clear the selection.
  if (get(nodeEditId)) return;

  const mod = e.metaKey || e.ctrlKey;

  const t = e.target as HTMLElement;
  const typing =
    t &&
    (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);

  // Alt+G — the Plots rail, in every mode that has one (Figure's [Layers | Plots], Slide's
  // [Slides | Plots]: railState's host registry). A toggle; it also works from the rail's own
  // search box (other text fields keep the chord):
  //   rail hidden or showing its other view → show Plots, focus its search;
  //   Plots showing → back to the other view, keyboard back to the canvas.
  // Shift+Alt+G opens the full gallery, pinned (unchanged).
  const railHost = e.altKey && !mod && e.code === "KeyG" && !e.shiftKey ? railHostFor(storeTenant()) : null;
  if (railHost && (!typing || inPlotsRailScope(e))) {
    // With the full gallery pinned in its own window, Alt+G keeps focusing that window
    // (PlotImporter's own listener does it).
    if (get(importerOpen) && get(importerDetached)) return;
    e.preventDefault();
    if (!(get(embeddedProjectRoot) || get(projectDir))) return;
    const hidden = get(leftRailHidden), plots = railHost.isPlots();
    if (!hidden && plots) {
      railHost.setPlots(false);
      (e.target as HTMLElement | null)?.blur?.();
      return;
    }
    if (hidden) leftRailHidden.set(false);
    if (!plots) railHost.setPlots(true);
    requestRailFocus();
    return;
  }

  // Shift+Alt+G from the rail's own search box: the full gallery, pinned (the rail's "more").
  if (e.altKey && !mod && e.code === "KeyG" && e.shiftKey && typing && inPlotsRailScope(e)) {
    e.preventDefault();
    if (get(embeddedProjectRoot) || get(projectDir)) { importerPinRequested.set(true); importerOpen.set(true); }
    return;
  }

  // Ctrl+B from the rail's search box still hides/shows the rail (the text-style meaning of
  // Ctrl+B needs a canvas text selection, which the rail's search box never is).
  if (mod && !e.shiftKey && !e.altKey && e.code === "KeyB" && inPlotsRailScope(e)) {
    e.preventDefault();
    leftRailHidden.update((v) => !v);
    return;
  }

  // Alt+/: the Plots rail's folder navigator. From anywhere it shows the rail's Plots view with
  // Folders below; with the Plots view already showing it flips Folders ↔ Dissections.
  if (e.altKey && !mod && !e.shiftKey && e.code === "Slash" && (!typing || inPlotsRailScope(e))) {
    const host = railHostFor(storeTenant());
    if (host && (get(embeddedProjectRoot) || get(projectDir))) {
      e.preventDefault();
      if (!get(leftRailHidden) && host.isPlots()) { railFoldersOpen.update((open) => !open); return; }
      leftRailHidden.set(false);
      host.setPlots(true);
      railFoldersOpen.set(true);
      return;
    }
  }

  // Shortcuts that work even while typing: save/open, rail toggle.
  // Save As remains in the palette. The retired shifted chord is inert.
  if (mod && !e.shiftKey && e.key.toLowerCase() === "s") {
    e.preventDefault();
    saveProject();
    return;
  }
  // Ctrl/Cmd+Shift+B: hide/show the right rail (Inspector; in slide mode the
  // whole right sidebar) — VS Code's sidebar-toggle chord, shifted.
  if (mod && e.shiftKey && !e.altKey && e.code === "KeyB") {
    e.preventDefault();
    inspectorHidden.update((v) => !v);
    return;
  }
  // The Pencil popup forwards E from a focused width/opacity slider. Its
  // hex field and every other editor still own text input.
  if (e.isComposing || (typing && !(isPencilSelectKey(e) && owner?.matches('.pencil-menu input[type="range"]')))) return;
  if (handleAlignArrangeKey(e)) return;

  if (!mod && !e.altKey && e.shiftKey && e.code === "KeyP" && storeTenant() === "figure") {
    e.preventDefault();
    if (!e.repeat) activeTool.set("pencil");
    return;
  }
  if (get(activeTool) === "pencil") {
    if (pencilSession.drawing && e.key !== "Escape") {
      // The active pointer owns its stroke, including its colour and width.
      if (!mod || e.code === "KeyZ") { e.preventDefault(); return; }
    }
    if (isPencilSelectKey(e)) {
      e.preventDefault();
      if (!e.repeat) {
        pencilSession.selecting = true;
        activeTool.set("select");
      }
      return;
    }
    if (!mod && !e.altKey && !e.shiftKey && e.code === "KeyF") {
      e.preventDefault();
      if (!e.repeat) pencilMenuOpen.set(true);
      return;
    }
  }

  if (!mod && !e.altKey && e.code === "KeyA" && !e.shiftKey) {
    e.preventDefault();
    if (!e.repeat) openAlignArrange("align");
    return;
  }
  // Shift+A: Crystallize. The selection snaps into the row, column or grid it is closest to,
  // with no panel (A's own family: A opens the tool, Shift+A just does it).
  // Plots line up on their axes; Shift+Alt+A asks for the bounding boxes instead.
  if (!mod && e.code === "KeyA" && e.shiftKey) {
    e.preventDefault();
    if (!e.repeat) crystallizeSelection({ boxes: e.altKey });
    return;
  }
  if (!mod && !e.altKey && e.code === "KeyL" && e.shiftKey) {
    e.preventDefault(); activeTool.set("arrow"); return;
  }

  // Alt+L: toggle selected text as panel label(s) for captions.
  if (e.altKey && !mod && e.code === "KeyL") {
    e.preventDefault();
    togglePanelLabel();
    return;
  }

  // The editor's chords live on the LEFT hand (2026-09-15): the right hand
  // stays on the mouse. All three read e.code — on macOS Option+letter puts a
  // special character in e.key, so a key-based match silently never fires.
  // Alt+T: enter Arrange mode ("tidy" the selection into a row/grid).
  if (e.altKey && !mod && e.code === "KeyT") {
    e.preventDefault();
    enterArrange();
    return;
  }

  // R opens the X-Ray for the selected plot(s) / group / drilled part; Shift+Alt+R
  // opens it on the drilled parts' FAMILY (one tick label → all of them). A held R
  // does not reopen it (the panel's own R closes it).
  if (!mod && e.code === "KeyR" && ((!e.altKey && !e.shiftKey) || (e.altKey && e.shiftKey))) {
    e.preventDefault();
    if (e.repeat) return;
    // One selected image: R is its live view (X-ray for images). Anything else: the X-ray.
    if (!e.shiftKey && openSelectedFluximgLive()) return;
    if (!openXray(e.shiftKey)) pushToast("info", "R opens the X-ray of a selected plot or group, or the live view of a selected image (Alt+R draws a rectangle)");
    return;
  }
  if (e.altKey && !mod && !e.shiftKey && e.code === "KeyR") {
    e.preventDefault(); activeTool.set("rect"); return;
  }
  if (e.altKey && !mod && e.shiftKey && e.code === "KeyC") {
    e.preventDefault(); void copySelectedPlotPath(); return;
  }

  // Shift+Alt+G: the full Plot Gallery, pinned (Alt+G alone, in a mode without a Plots rail).
  if (e.altKey && !mod && e.code === "KeyG") {
    e.preventDefault();
    if (get(embeddedProjectRoot) || get(projectDir)) { importerPinRequested.set(e.shiftKey); importerOpen.set(true); }
    return;
  }

  // Ctrl/Cmd+P: insert a design preset (the machine-global primitive library).
  // preventDefault also swallows the browser's print dialog in dev.
  if (mod && !e.altKey && !e.shiftKey && e.code === "KeyP") {
    e.preventDefault();
    presetPicker.set({ mode: "insert" });
    return;
  }

  // Ctrl/Cmd+R: the Figure-Meta Name tab (family · number · nickname). Figure tenant
  // only — in slide mode the store's "figures" are slides; family identity is
  // meaningless there and would be folded into the deck. preventDefault always,
  // so a stray reload accelerator can never fire (dev menu binds reload to
  // Ctrl+F5 for the same reason — electron/appLifecycle.cjs).
  if (mod && !e.altKey && !e.shiftKey && e.code === "KeyR") {
    e.preventDefault();
    if (storeTenant() !== "figure") return;
    const fid = frameSelected() ?? get(activeFigureId);
    if (fid) openFigureMeta(fid, "name");
    return;
  }

  // Alt+↑ / Alt+↓: move this figure up/down the sidebar's Figures list — the
  // editor's "move this block up a list" chord (VS Code / Obsidian). NOT
  // Shift+arrows, which is the 10px nudge. The figure keeps its place on the
  // canvas and its number: this reorders the list, Figure-Meta renumbers.
  if (e.altKey && !mod && !e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
    if (moveFigureInOrder(e.key === "ArrowUp" ? -1 : 1)) {
      e.preventDefault();
      return;
    }
  }

  // Alignment: Alt + A/W/S/D (+ centre on H/V). Matched on e.code: on macOS
  // Option+A arrives as "å" in e.key and the chord was dead there.
  if (e.altKey && !mod) {
    const map: Record<string, AlignKind | undefined> = {
      KeyA: "left",
      KeyD: "right",
      KeyW: "top",
      KeyS: "bottom",
      KeyH: "centerH",
      KeyV: "centerV",
    };
    const kind = map[e.code];
    if (kind) {
      e.preventDefault();
      doAlign(kind);
      return;
    }
  }

  // Flip: Shift+H (horizontal), Shift+V (vertical). Must come before the plain
  // tool-key mapping below (which would otherwise treat v/h as tool switches).
  if (e.shiftKey && !mod && !e.altKey) {
    const k = e.key.toLowerCase();
    if (k === "h") {
      e.preventDefault();
      flipSelected("h");
      return;
    }
    if (k === "v") {
      e.preventDefault();
      flipSelected("v");
      return;
    }
  }

  // Esc aborts an in-flight gesture REGARDLESS of held modifiers — a crop drag
  // (P5) naturally holds ctrl/meta the whole time, and FIG-12 must still fire.
  // Without a live gesture this falls through (plain Esc keeps its two-stage
  // clear below; mod+Esc otherwise does nothing, as before).
  if (e.key === "Escape" && gestureCancelHook.fn?.()) {
    e.preventDefault();
    return;
  }

  if (mod) {
    const k = e.key.toLowerCase();
    // Alt-modified: F9 select-same-fill (Shift = whole project), F10 copy/paste style.
    if (e.altKey) {
      if (e.code === "KeyA") { e.preventDefault(); selectMatching("fill", e.shiftKey ? "project" : "figure"); return; }
      if (e.code === "KeyC") { e.preventDefault(); copyStyle(); return; }
      if (e.code === "KeyV") { e.preventDefault(); pasteStyle(); return; }
    }
    // Ctrl/Cmd+B/I/U: bold / italic / underline (text elements or a drilled
    // text-kind plot part). NOTE ctrl+I no longer imports — import moved to
    // Ctrl+Shift+K (Figma uses ⇧⌘K for Place image). Context-sensitive ⌃B:
    // when no text is applicable, it falls through to the LEFT-rail toggle
    // (figure sidebar / slide filmstrip — the shared leftRailHidden store),
    // pairing with ⌃⇧B's right-rail toggle above.
    if ((k === "b" || k === "i" || k === "u") && !e.shiftKey) {
      const which = k === "b" ? "bold" : k === "i" ? "italic" : "underline";
      if (toggleBIU(which)) {
        e.preventDefault();
      } else if (k === "b" && !e.altKey) {
        e.preventDefault();
        leftRailHidden.update((v) => !v);
      }
      return;
    }
    if (k === "k" && e.shiftKey) {
      e.preventDefault();
      importAssets();
      return;
    }
    // Ctrl/Cmd+Shift+I: bring the selection inside the figure frame. (In dev
    // this chord was the DevTools accelerator; the dev menu now binds DevTools
    // to F12 on Linux/Windows so the app owns ⌃⇧I everywhere — production
    // Linux/Windows builds have no menu at all.)
    if (k === "i" && e.shiftKey && !e.altKey) {
      e.preventDefault();
      bringInsideSelected();
      return;
    }
    // Ctrl/Cmd+Shift+C: cascade a property across the selection. Handled
    // BEFORE the plain-copy branch below, which historically caught the
    // shifted chord as an undocumented copy alias (same hygiene as ⌃⇧A/⌃⇧D).
    if (k === "c" && e.shiftKey && !e.altKey) {
      e.preventDefault();
      openCascade();
      return;
    }
    if (k === "z") {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
    } else if (k === "y") {
      e.preventDefault();
      redo();
    } else if (k === "o") {
      e.preventDefault();
      openProject();
    } else if (k === "d" && !e.shiftKey) {
      // !shiftKey: Ctrl+Shift+D is the slide animator's "add disappearance"
      // chord — the shifted form was only ever an undocumented fallthrough
      // alias of duplicate, never a binding.
      e.preventDefault();
      const fid = frameSelected();
      if (fid) duplicateFigure(fid);
      else duplicateSelected();
    } else if (k === "c" && !e.shiftKey) {
      // !shiftKey: Ctrl+Shift+C is the cascade chord (handled above).
      copySelected();
      // NOTE: no Ctrl+V branch — pasting rides the native "paste" event
      // (handleEditorPaste), which arbitrates elements vs OS-clipboard images.
    } else if (k === "x" && !e.shiftKey && !e.altKey) {
      // Cut, as everywhere else: the selection goes to the clipboard and
      // leaves the figure. (Plain X is hide/show; the chord is distinct.)
      e.preventDefault();
      cutSelected();
    } else if (k === "a" && !e.shiftKey) {
      // !shiftKey: Ctrl+Shift+A is the slide animator's "add appearance"
      // chord (same hygiene as Ctrl+Shift+D above).
      e.preventDefault();
      selectAll();
    } else if (k === "g") {
      e.preventDefault();
      e.shiftKey ? ungroupSelected() : groupSelected();
    } else if (k === "l" && e.shiftKey) {
      e.preventDefault();
      toggleLockSelected();
    } else if (e.key === "]" || e.key === "}") {
      // With Shift a US layout reports "}" / "{", so matching "]" alone left the
      // all-the-way chord dead there (2026-11-18).
      e.preventDefault();
      e.shiftKey ? raise(true) : bump(true);
    } else if (e.key === "[" || e.key === "{") {
      e.preventDefault();
      e.shiftKey ? raise(false) : bump(false);
    }
    return;
  }

  // Plain keys
  if (e.key === "Delete" || e.key === "Backspace") {
    e.preventDefault();
    if (!deleteFrame()) deleteSelected();
    return;
  }
  if (e.key === "Escape") {
    if (get(figurePlacement)) { e.preventDefault(); figurePlacement.set(null); return; }
    // FIG-12: an in-flight drag/resize/rotate aborts FIRST — the selection (and the
    // element's pre-gesture position) survive; a second Esc then clears as before.
    if (gestureCancelHook.fn?.()) {
      e.preventDefault();
      return;
    }
    // P7 groups: with a group ENTERED (double-click, Canvas), Esc steps the
    // scope OUT one level (group → parent group → top) and re-resolves the
    // selection to units at the new scope — the group just left reads as
    // selected, Figma's Esc ladder. This is a NEW stage BEFORE the existing
    // clear-selection; only the final Esc, with no scope left, clears. Flat
    // documents (no entered group) keep the exact two-stage contract
    // (cancel-gesture → clear) — verify-fig-esc.mjs unchanged.
    const eg = get(enteredGroupId);
    if (eg) {
      e.preventDefault();
      const p = get(project);
      const owner = p.figures.find((f) => f.groups?.[eg]);
      const parent = owner?.groups?.[eg]?.parentId ?? null;
      enteredGroupId.set(parent && owner?.groups?.[parent] ? parent : null);
      const sel = get(selection);
      if (sel.size) selection.set(expandGroups(p, sel, get(enteredGroupId)));
      partSelection.set(null); // a widened selection can't keep a part drill
      return;
    }
    clearSelection();
    activeTool.set("select");
    return;
  }
  const step = e.shiftKey ? 10 : 1;
  // A drilled-in plot part captures the arrows (before the element nudge).
  if (get(partSelection)) {
    if (e.key === "ArrowLeft") return e.preventDefault(), void nudgePart(-step, 0);
    if (e.key === "ArrowRight") return e.preventDefault(), void nudgePart(step, 0);
    if (e.key === "ArrowUp") return e.preventDefault(), void nudgePart(0, -step);
    if (e.key === "ArrowDown") return e.preventDefault(), void nudgePart(0, step);
  }
  if (frameSelected()) {
    if (e.key === "ArrowLeft") return e.preventDefault(), nudgeFrame(-step, 0);
    if (e.key === "ArrowRight") return e.preventDefault(), nudgeFrame(step, 0);
    if (e.key === "ArrowUp") return e.preventDefault(), nudgeFrame(0, -step);
    if (e.key === "ArrowDown") return e.preventDefault(), nudgeFrame(0, step);
  }
  if (e.key === "ArrowLeft") return e.preventDefault(), nudge(-step, 0);
  if (e.key === "ArrowRight") return e.preventDefault(), nudge(step, 0);
  if (e.key === "ArrowUp") return e.preventDefault(), nudge(0, -step);
  if (e.key === "ArrowDown") return e.preventDefault(), nudge(0, step);

  // Z-order via plain brackets: [ = send to back, ] = bring to front.
  if (e.key === "]") return e.preventDefault(), raise(true);
  if (e.key === "[") return e.preventDefault(), raise(false);

  // F opens the FluxFig Menu (property cockpit) when something is selected.
  const lk = e.key.toLowerCase();
  if (lk === "f") {
    e.preventDefault();
    if (get(selection).size > 0) fluxFigMenuOpen.set(true);
    return;
  }

  // X toggles hidden: the drilled plot part, else the selected elements
  // (matches the X-Ray's 'x'; plain key — 'x' is free of tool bindings).
  if (lk === "x" && !e.shiftKey && !e.altKey) {
    if (toggleHiddenX()) {
      e.preventDefault();
      return;
    }
  }

  // D opens the Dissect viewer for the selected plot's companion material
  // (plots/_dissections/<plot>/ — per-subject panels, _stats CSVs). Plain key:
  // 'd' is free of tool bindings; Alt+D stays align-right, Ctrl+D duplicate.
  if (lk === "d" && !e.shiftKey && !e.altKey) {
    e.preventDefault();
    openDissectForSelection();
    return;
  }

  // Tool shortcuts are unmodified single keys (Shift+R is the ruler toggle, etc.).
  if (!e.shiftKey) {
    const tool = TOOL_KEYS[lk];
    if (tool) activeTool.set(tool);
  }
}

export { doAlign, doDistribute, duplicateSelected, deleteSelected, selectMatching, copyStyle, pasteStyle };
