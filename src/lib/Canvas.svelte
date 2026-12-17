<script lang="ts">
  import { yieldsToShellModal, isAnnotateChord } from "../shell/agent/annotationVisibility";

  import { canvasAnnotationTargets } from "./bridge/canvasTargets";
  import OrbitOverlay from "./model3d/OrbitOverlay.svelte";
  import { modelOrbit, modelPreviews, paintedModelPreviews, modelOrbitBlocked, requestModelOrbit, finishModelOrbit, clearModelPreviews, modelEditorOwner } from "./model3d/orbitSession";
  import { scene3dGeneration, scene3dManifests } from "./model3d/store";
  import { storeTenantState } from "./tenancy";
  import { embeddedProjectRoot, projectDir } from "./store";
  import { editSession } from "./interact/editSession";
  const textEdits = editSession();
  import { transientSceneTransforms } from "./interact/sceneTransforms";
  import { resizePreviewTransform, transientResizeKind } from "./interact/resizePreview";
  import { updateRelayoutPreviews } from "./plot/relayout/preview";
  const sceneTransforms = transientSceneTransforms();
  import { frameHandleRect } from "./interact/frameResize";
  import { figureFramePreview } from "./store";
  import { selectionTargets } from "./interact/selectionTargets";
  import {
    project,
    viewport as baseViewport,
    activeFigureId,
    activeCanvasId,
    selection,
    partSelection,
    partSelections,
    xrayOpen,
    setPartSelections,
    type PartSelection,
    enteredGroupId,
    activeTool,
    drawStyle,
    selectOnly,
    clearSelection,
    selectFrame,
    selectedFrameId,
    figureSelection,
    beginGesture,
    commitPencil,
    rollbackGesture,
    finishGesture,
    type GestureCheckpoint,
    gestureCancelHook,
    mutate,
    mutateFigure,
    figureRev,
    globalRev,
    expandGroups,
    newId,
    findElement,
    lastDupOffset,
    hoverId,
    nodeEditId,
    canvasBox,
  } from "./store";
  import { chainOf, cloneGroupsFor, effectiveHidden, effectiveLocked, unitOf } from "./groups";
  import { perfCounters } from "./dev/perfCounters";
  // WS-3.2: shared interaction core (Canvas + SlideStage) — math only.
  import { CORNERS, HANDLES, handlePos, resizeCursorVar, rotateCursorVar, selectionHitZones, zoneClipForFrame, type Handle, type RotateZone } from "./interact/handles";
  import { chromeTone, elementTone, figureTone, type CursorTone } from "./cursor/cursorTone";
  import { restorePlotClip, partDomId } from "./plot/parse";
  import { fluximgPartNode } from "./fluximg/parts";
  import { flushPendingPlotBounds } from "./plot/mount";
  import { partsInside, leafPartIds, partIndexOf, isDataRole, boxFrom as partBoxFrom, type PartBoxCandidate, type Box as PartBox } from "./plot/partMarquee";
  import { createTransformDrive, type TransformDrive } from "./interact/compositorDrive";
  import { serializeSceneSnapshot, serializeSceneRegion, serializeSceneSnapshotCooperative, snapshotMatte, proxyTransform as zoomProxyTransform, snapshotFontCss, snapshotScale, snapshotRegion, snapshotCovers, coarseScale, SNAPSHOT_MAX_SIDE, SNAPSHOT_MAX_PIXELS, SNAPSHOT_COARSE_PIXELS, type ZoomSnapshot, type ProxyRaster, type WorldBox } from "./interact/zoomProxy";
  import { fileBridge, type FileBridge } from "./project/types";
  import { assetData } from "./assets";
  import { syncImageDisplay, displayRevision, assetDisplay, displayAssetData, type DisplayNeed } from "./figure/imageDisplay";
  import { needsTiers } from "./figure/imageTiers";
  import { clampZoom } from "./interact/zoomLimits";
  import { viewAs, viewAsFilter } from "./color/cvd";
  import { partReadout, readoutText, nodeAttrs } from "./plot/readout";
  import { computeResizeBox } from "./interact/gestureMath";
  import { snap, boxSnapTargets } from "./interact/snap";
  import ArrangeGapOverlay from "./ArrangeGapOverlay.svelte";
  import CrystallizeOverlay from "./CrystallizeOverlay.svelte";
  import MeasureOverlay from "./MeasureOverlay.svelte";
  import { fluxFigMeasure } from "./interact/measure";
  import { alignArrange, arrangementPreview, passiveArrangement, crystallizeOffer, crystallizeNotice } from "./interact/alignArrange";
  import type { Element, Figure, FluximgElement, ImageElement, LineElement, PathElement, Project, SemanticPlotElement, VectorNode } from "./types";
  import { get, derived, writable } from "svelte/store";
  import { onMount, tick, onDestroy, flushSync } from "svelte";
  import { resolveTargets } from "./plot/tree";
  import { xrayHover, type XrayHoverTarget } from "./xray/hoverHook";
  import { cursorPress } from "./cursor/cursorPress";
  import { pencilCursor } from "./cursor/pencilCursor";
  import { PencilPreview } from "./interact/pencilPreview";
  import { pencilStyle, pencilSession, pencilMenuOpen } from "./interact/pencilState";
  import type { PencilStyle } from "./interact/pencil";
  import { presentationViewport, basePresentationViewport, editorStashedElements, editorStashedParts, type EditorCanvasPresentation } from "./editorPresentation";
  import { applyTextLayout, blockLayout, plainWrapMatches, letterSpacing as textTracking } from "./text";
  import { remapRuns, normalizeRuns, elementFlags, rangeIsOn, rangeScript } from "./textRuns";
  import { publishTextRange, detachTextRange, registerLiveRangeToggle, typingStyle, type RangeStyle } from "./textEditRange";
  import {
    elementBBox,
    rotatedAABB,
    rectIntersectsElement,
    selectionBBox,
    rectsIntersect,
    rotateAbout,
    rotatePoint,
    gapBetween,
    lineWorldEndpoints,
    type Rect,
  } from "./geometry";
  import { createDrawElement, createTextElement, resizeRemap, scaleRemap, applyDrawModifiers, cropRemap, lineEndpointRemap, type CropRemapResult } from "./editing";
  import { reattachClones, resolveAttachments, hasAttach, attachTargetAt, detachEnd, isLineAttach, stickEnd } from "./slide/attach";
  import { haloBackgroundOf } from "./export";
  import { nodesToPath, pathD, pathToNodes, constrain45, segsFromNodes, nearestTOnSeg, bendSegment, mergeNodeChains, reverseNodes } from "./path";
  import { nodeMoveAxes, constrainDelta, type Axis } from "./interact/nodeAxis";
  import { penSnap, type PenSnapResult, type PenAnchor } from "./interact/penSnap";
  import * as ops from "./ops";
  import { settings } from "./settings";
  import { importDroppedFiles } from "./io";
  import { pushToast, errMsg } from "./toast";
  import { isScaffoldPart, resolvePartId } from "./plot/partStyle";
  import { plotManifests, plotGen, hasPlotDom, ensurePlotDom } from "./plot/store";
  import { model3dPosterRevision } from "./model3d/store";
  import { fluximgStillRevision } from "./fluximg/store";
  import { fluximgLive, closeFluximgLive, openFluximgLive, fluximgLiveUnavailable, liveKeyOwner } from "./fluximg/live/session";
  import FluximgLiveOverlay from "./fluximg/live/FluximgLiveOverlay.svelte";
  import { modelPartOpacity as livePartOpacity } from "./model3d/appearance";
  import TiffAskSurface from "./fluximg/TiffAskSurface.svelte";
  import { tiffAsk } from "./fluximg/tiffAsk";
  import ElementView from "./Element.svelte";
  import ElementSlot from "./ElementSlot.svelte";
  import type { HitBridgeHolder, CanvasHits } from "./interact/canvasHitBridge";
  import { inPlotsRailScope } from "./plotsRail/keyScope";
  import { figurePlacement } from "./figure/placement";
  import { createCanvasAtlas } from "./figure/atlasCanvas";
  import { figureDetails } from "./figure/atlasDetail";
  import { figureRasters, atlasRevision } from "./figure/atlas";
  import { hitElementAt } from "./interact/modelHit";
  import { excludeZones } from "./interact/handles";
  import { plotAwareSelectionBBox, plotBoundsRevision, plotAwareRectIntersectsElement, plotVisiblePointContains, localPlotVisibleBounds } from "./plot/visibleBounds";
  $: if (!paneActive && !frame) figurePlacement.set(null);
  $: if (!frame && $figurePlacement && ($activeTool !== "select" || $figurePlacement.canvasId !== $activeCanvasId || $figurePlacement.root !== ($embeddedProjectRoot || $projectDir))) figurePlacement.set(null);
  onDestroy(() => { if (!frame) figurePlacement.set(null); });

  // ===========================================================================
  // Rendering architecture (performance-critical):
  //  - The "scene" holds all committed content. Panning is a CSS transform on
  //    its wrapper (compositor-only, NO repaint). A covered zoom uses a bounded
  //    bitmap proxy. Uncached live zoom keeps the residual scale but MUST allow
  //    Chromium to rerasterize, without an animation/will-change scale lock.
  //    Settle bakes zoom into the SVG (renderZoom — see rationale below).
  //  - ALL live interaction (dragged-element previews, selection box + handles,
  //    marquee, guides, draw/pen previews) renders on a separate screen-space
  //    overlay. During a drag/resize the scene is frozen (originals hidden) and
  //    only the small overlay updates, so cost is independent of window size /
  //    resolution. The scene repaints exactly once, on pointer-up.
  //  - The scene wrapper is promoted (will-change) ONLY while interacting; at
  //    idle it demotes, releasing its tile allocation and re-rastering at full
  //    quality — crisp at rest without any interaction (P6 blur fix).
  // ===========================================================================

  let hostEl: HTMLDivElement;
  export let presentation: EditorCanvasPresentation | null = null;
  const presentationState = writable<EditorCanvasPresentation | null>(null);
  const displayViewport = derived([baseViewport, presentationState], ([base, state]) => presentationViewport(base, state));
  const viewport = {
    subscribe: displayViewport.subscribe,
    set(value: import("./types").Viewport) { baseViewport.set(basePresentationViewport(value, get(presentationState))); },
    update(fn: (value: import("./types").Viewport) => import("./types").Viewport) { this.set(fn(get(displayViewport))); },
  };
  $: presentationState.set(frame ? presentation : null);
  $: hiddenPresentationIds = new Set(presentation?.hiddenElementIds ?? []);
  $: stashedPresentationParts = editorStashedParts(presentation, $project.figures.find(f => f.id === $activeFigureId)?.elements, $plotManifests, $scene3dManifests);
  $: absentPresentationIds = new Set([...(presentation?.unbornElementIds ?? []), ...editorStashedElements(presentation)]);
  $: absentPresentationKey = [...absentPresentationIds].join("\0");
  $: cameraClip = frame && presentation?.camera && presentation.stage
    ? `inset(${$baseViewport.panY}px ${hostW - $baseViewport.panX - presentation.stage.width * $baseViewport.zoom}px ${hostH - $baseViewport.panY - presentation.stage.height * $baseViewport.zoom}px ${$baseViewport.panX}px)`
    : undefined;
  let presentationHighlights: { x: number; y: number; w: number; h: number }[] = [];
  const highlightWork = { generation: 0 };
  $: schedulePresentationHighlight(presentation?.highlight, $viewport, $globalRev, absentPresentationIds, stashedPresentationParts);
  async function schedulePresentationHighlight(target: EditorCanvasPresentation["highlight"], _viewport: unknown, _revision: number, absent: ReadonlySet<string>, stashedParts: ReadonlyMap<string, ReadonlySet<string>>) {
    const generation = ++highlightWork.generation;
    if (!target) { presentationHighlights = []; return; }
    await tick();
    if (generation !== highlightWork.generation || !hostEl) return;
    const targets = "elementId" in target ? [target] : target;
    const host = hostEl.getBoundingClientRect();
    const boxes: typeof presentationHighlights = [];
    for (const item of targets) {
      if (absent.has(item.elementId)) continue;
      const parts = item.partIds?.filter(id => !stashedParts.get(item.elementId)?.has(id));
      if (item.partIds?.length && !parts?.length) continue;
      const imageHost = parts?.length && imageWrapper(item.elementId);
      const nodes = imageHost ? parts!.flatMap((id) => imageNodes(imageHost, id))
        : parts?.length && parts.length <= 256
        ? parts.map((id) => hostEl.querySelector(`[id="${CSS.escape(partDomId(item.elementId, id))}"]`))
        : [hostEl.querySelector(`[data-editor-element-id="${CSS.escape(item.elementId)}"]`)];
      for (const node of nodes) {
        const r = node?.getBoundingClientRect();
        if (r && (r.width || r.height)) boxes.push({ x: r.left - host.left - 3, y: r.top - host.top - 3, w: r.width + 6, h: r.height + 6 });
      }
    }
    presentationHighlights = boxes;
  }

  const HS = 9; // on-screen handle size in px (constant)
  // A move (or a rotate) begins only after the pointer has travelled this far
  // (screen px): a shaky click inside the selection's box — now a grab area —
  // must not nudge the object or add an undo entry (Figma's drag threshold).
  const DRAG_SLOP = 3;
  const RULER = 20; // ruler strip thickness in screen px (Feature 11)

  // Active ruler-guide drag (create from a ruler, or move/delete an existing one).
  // Modal like pen/node drags — handled before the Gesture union.
  let guideDrag: null | { axis: "x" | "y"; pos: number; creating: boolean; origPos: number } = null;

  let spaceDown = false;
  let altDown = false; // Feature 3 measurement caliper (Alt held, not mid-drag)


  type Gesture =
    | null
    | { kind: "pan"; sx: number; sy: number; panX: number; panY: number }
    | {
        kind: "move";
        figId: string;
        sx: number;
        sy: number;
        // World point under the pointer at pointerdown: the cross-figure drop
        // target is the frame under the cursor, derived per move from this +
        // the client delta so the gesture never asks layout for the host rect.
        wx: number;
        wy: number;
        origs: Map<string, Element>;
        ob: Rect;
        xs: number[];
        ys: number[];
      }
    | {
        kind: "resize";
        figId: string;
        handle: Handle;
        ob: Rect;
        origs: Map<string, Element>;
        // Where on the band/zone the press landed, relative to the edge(s) it
        // drives (figure-local). The edge then moves by the DRAG, not to the
        // pointer: a press 4 px inside the right edge never makes it jump 4 px
        // on the first move (Figma keeps the grab offset; the old mid-edge
        // knobs sat exactly on the edge, so they never needed one).
        grab: { dx: number; dy: number };
        // Smart-guide targets (other boxes' edges and centres, the frame, ruler
        // guides) the DRIVEN edges snap to — resizes snap like moves (Figma).
        xs: number[];
        ys: number[];
        scale?: boolean; // Scale tool (F5): also scales stroke/corner/font
        // figure-v1 P5: ctrl/meta-drag on a handle = CROP (exactly one unlocked
        // image/plot with a sized asset). The snapshot pins the content→canvas
        // mapping for the whole gesture; everything stays transient until the
        // single pointer-up commit (ops.setCrop). Esc rides the normal
        // transient-only cancel.
        crop?: { orig: ImageElement | SemanticPlotElement | FluximgElement; disp: { width: number; height: number } };
      }
    | {
        // Figma-parity line pivot: drag ONE endpoint, the other stays fixed.
        // Rotation/flip are baked into the endpoints at grab. WS-1 Fix 2: the
        // drag is fully TRANSIENT — `live` (a private clone) accumulates the
        // remap per move and renders via the scene-slot override; ONE
        // beginGesture+mutate on pointer-up commits it (Esc just drops it).
        kind: "lineEnd";
        figId: string;
        id: string;
        which: 1 | 2;
        fixed: { x: number; y: number }; // figure-local, transform baked
        live: LineElement;
      }
    | {
        kind: "marquee";
        figId: string;
        x0: number;
        y0: number;
        add: Set<string>;
        // P7: the pointerdown deselected (no shift) — if the gesture ends as a
        // plain CLICK (no real drag), pointer-up also exits the entered-group
        // scope entirely (Figma: background click = full exit; a real marquee
        // keeps the scope it selected within).
        bgClick: boolean;
        // World press point of a marquee begun OUTSIDE every frame: it selects
        // in whichever frame it covers most (the active one until it covers any).
        outside?: { x: number; y: number };
      }
    | { kind: "draw"; figId: string; x0: number; y0: number }
    // The T tool: a click hugs, a drag draws a PARAGRAPH box (auto-h at that width).
    | { kind: "textbox"; figId: string; x0: number; y0: number }
    | { kind: "figresize"; figId: string; handle: Handle; ob: Rect; sx: number; sy: number }
    | {
        kind: "rotate";
        figId: string;
        cx: number;
        cy: number;
        startAngle: number;
        origs: Map<string, Element>;
        zone: RotateZone; // which rotate cursor the host shows: the knob is "n", the corner zones their corner
        sx: number;
        sy: number;
      }
    | {
        kind: "figmove";
        figId: string;
        sx: number;
        sy: number;
        ox: number;
        oy: number;
        xs: number[];
        ys: number[];
        duplicate: boolean;
        duplicated?: boolean;
      }
    | {
        // Move the picked PARTS of semantic plots (the drag writes an id-keyed
        // {dx,dy} override in PLOT-LOCAL units per part on release; the drag
        // itself is a transient DOM transform — the model stays frozen until
        // commit). `parts[0]` is the pressed part; the others ride along with
        // their own captured CTMs (a pick may span plots).
        kind: "partmove";
        figId: string;
        parts: PartMoveEntry[];
        sx: number; // client coords at down
        sy: number;
        // A Shift-press on an already-picked part: a CLICK (no drag) drops it
        // from the pick on release (deferred like pendingShiftToggle).
        toggleOnClick: PartSelection | null;
      }
    | {
        // Ctrl-drag from a plot's whitespace: marquee over THAT plot's leaf
        // parts (fully inside, data preferred — lib/plot/partMarquee.ts, the
        // Become picker's law). Host-relative px throughout: the candidates
        // are measured once at the press, the drag is arithmetic. A click
        // (no drag) keeps the ctrl-click-on-scaffold contract (whole plot).
        kind: "partmarquee";
        figId: string;
        elementId: string;
        x0: number;
        y0: number;
        cands: PartBoxCandidate[];
        keep: PartSelection[]; // Shift: the pick before the press
        keepEls: Set<string>; // Shift: the selection before the press
        shift: boolean;
      };

  interface PartMoveEntry {
    elementId: string;
    partId: string;
    node: SVGGraphicsElement; // the live mounted node (prefixed id)
    inv: DOMMatrix; // screen → the node's PARENT space, captured at pointerdown
    baseDx: number; // existing override translation (or 0)
    baseDy: number;
    dx: number; // live translation (plot-local), committed on release
    dy: number;
    baseTransform: string; // node's transform attribute at down (restored on Esc)
    restTransform: string; // baseTransform minus the override's translate prefix
  }

  let gesture: Gesture = null;

  // Live, transient gesture state (drives the overlay; never the scene).
  let gestureFig: Figure | null = null;
  let gestureEls: Element[] = [];
  let gestureHiddenIds = new Set<string>();
  let dragging = false;
  // The T tool's drag draft (figure-local): null until the pointer has moved.
  let textBox: Rect | null = null;
  let committed = false;
  // WS-1 Fix 2: live line-pivot clone (reassigned per move → scene-slot preview).
  let lineEndLive: LineElement | null = null;
  let gestureAltDup = false; // current move is an alt-drag-copy
  let altDupDone = false; // FIG-9: the deferred duplicate has been materialized (on first move)
  let pendingShiftToggle: string | null = null; // shift-click toggle deferred to up
  let gDX = 0;
  let gDY = 0;
  let fDX = 0; // live frame-move delta, world units (F8)
  let fDY = 0;
  let pDX = 0; // live part-move translation of the pressed part, PLOT-LOCAL units (dx/dy override)
  let pDY = 0;
  // Transient highlights for the moving parts (screen px). The reactive
  // partBoxesScreen suppresses itself during gestures, so the drag draws its
  // own boxes from the live nodes' bounding rects each frame.
  let partMoveBoxes: PartBox[] = [];
  // The in-plot marquee (host-relative px) and the parts it currently holds.
  let partMarqueeBox: PartBox | null = null;
  let partMarqueePreview: PartBox[] = [];
  let lastPartMarqueeKey = "";
  // Deep-select affordance (screen px): with ctrl/meta held at rest over a
  // plot, the part a ctrl-click would drill to is outlined (Figma's
  // deep-target hover). Cleared on modifier release / gesture start / leave.
  let partHover: { x: number; y: number; w: number; h: number; text?: string } | null = null;
  let frameDraft: Rect | null = null;
  let gNb: Rect | null = null;
  let liveBox: Rect | null = null;
  let marquee: Rect | null = null; // figure-local
  let lastMarqueeKey = ""; // FIG-1: last hit-set signature, to skip no-op selection.set
  let preview: Element | null = null;
  let guides: { x?: number; y?: number }[] = [];
  // Equal-spacing snap dimension lines during a move (F7), figure-local.
  let spacing: { x1: number; y1: number; x2: number; y2: number; label: string }[] = [];
  let rotateTip = ""; // live angle readout during a rotate drag
  let gRotDeg = 0; // FIG-1: live rotate delta (deg); drives a transient transform, committed on release
  // Crop gesture transients (figure-v1 P5): the last cropRemap result (drives
  // the ghost/clip overlay + the one-shot commit) and the "Crop" chip anchor
  // (host-relative screen px, near the pointer — rotateTip precedent).
  let cropRes: CropRemapResult | null = null;
  let cropChip: { x: number; y: number } | null = null;

  let checkpoint: GestureCheckpoint | null = null;
  let duplicateSelection: Set<string> | null = null;

  function ensureCommitted() {
    if (!committed) {
      checkpoint = beginGesture();
      committed = true;
    }
  }

  // Freehand is independent of the Pen tool's anchor/handle state machine.
  // No sample enters a store, a Svelte binding or the scene while writing.
  const ink: {
    preview?: PencilPreview;
    stroke?: { pointer: number; figure: Figure; style: PencilStyle; owner: Project };
    recent?: { figId: string; id: string };
  } = {};
  $: pencilActive = !frame && paneActive && $activeTool === "pencil" && $storeTenantState === "figure";
  function mountPencil(canvas: HTMLCanvasElement) {
    ink.preview = new PencilPreview(canvas);
    return { destroy() { abortStroke(); ink.preview?.destroy(); ink.preview = undefined; } };
  }
  function startStroke(e: PointerEvent, figure: Figure) {
    e.stopPropagation();
    if (!ink.preview || ink.stroke || gesture || e.button !== 0 || e.pointerType === "touch") return;
    e.preventDefault();
    lastDownEl = null;
    const { left, top } = hostEl.getBoundingClientRect();
    const { panX, panY, zoom } = $viewport;
    hostEl.setPointerCapture(e.pointerId);
    const style = { ...get(pencilStyle) };
    ink.stroke = { pointer: e.pointerId, figure, owner: $project, style };
    pencilSession.drawing = true;
    ink.preview.start(e, { left, top, zoom, x: panX + figure.x * zoom, y: panY + figure.y * zoom,
      width: figure.width, height: figure.height }, style);
  }
  function abortStroke() {
    if (!ink.stroke) return false;
    ink.stroke = undefined;
    pencilSession.drawing = false;
    ink.preview?.clear();
    return true;
  }
  function endStroke(e: PointerEvent) {
    const stroke = ink.stroke;
    if (!stroke || stroke.pointer !== e.pointerId || !ink.preview) return;
    const fig = stroke.figure;
    if (!pencilActive || stroke.owner !== $project || fig.canvasId !== $activeCanvasId || !$project.figures.includes(fig)) {
      abortStroke(); return;
    }
    const preview = ink.preview;
    ink.stroke = undefined;
    pencilSession.drawing = false;
    try {
      const nodes = preview.finish(e);
      // Defer activating an atlas picture until release: never mount its
      // plots underneath a moving tip. Admit the new path immediately.
      if (fig.id !== $activeFigureId) activeFigureId.set(fig.id);
      const id = commitPencil(fig.id, nodes, stroke.style);
      if (id) ink.recent = { figId: fig.id, id };
    } finally {
      // Clear in the same paint as the vector takes over. A second contact
      // in this turn has already cleared the old preview and owns the new one.
      void tick().then(() => { if (!ink.stroke && ink.preview === preview) preview.clear(); });
    }
  }

  // --- pen tool state (bezier authoring) ---
  // penNodes are figure-local; on finish they're handed to ops.addPath which
  // normalizes them to element-local (0,0) and sets the element x/y/bbox.
  let penNodes: VectorNode[] = [];
  let penFigId: string | null = null;
  let penCursor: { x: number; y: number } | null = null; // figure-local, for the rubber-band
  // While the button is held right after placing a node, dragging pulls out that
  // node's (symmetric) bezier handles — Figma/Illustrator click-drag behavior.
  let penDrag: { i: number } | null = null;
  // Placement assist (interact/penSnap): penRaw is the last RAW cursor point so
  // Shift/Alt keydown/keyup can re-snap without a mouse move; penSnapRes drives
  // penCursor (the snapped point) + the guide/close overlays. One function feeds
  // both preview and placement, so clicks land exactly where the preview shows.
  let penRaw: { x: number; y: number } | null = null;
  let penSnapRes: PenSnapResult | null = null;

  // --- node-edit state (double-click / Enter on a selected path) ---
  let editPathId: string | null = null;
  let editNodes: VectorNode[] = []; // working copy, element-local; live during drag
  let editClosed = false;
  let editSel = new Set<number>(); // selected node indices (for handles + delete)
  // Path-edit sub-modes (hotkeys inside node-edit — keyboard.ts yields):
  //   v EDIT (default, today's behavior) · p PEN (draw drafts that connect to
  //   this path's endpoints) · d DELETE (click a node to remove it).
  type PathEditMode = "edit" | "pen" | "delete";
  let editMode: PathEditMode = "edit";
  // Pen sub-mode: non-null while the active draft is SEEDED on an endpoint of
  // the edited path (the draft will merge into it on finish).
  let penSeed: null | { end: "start" | "end" } = null;
  // Active node/handle drag. `orig` snapshots editNodes at grab so a multi-node
  // move applies a clean delta; `started` defers beginGesture to the first move.
  // `shiftToggle` defers shift-click's selection toggle to pointer-up-without-
  // drag (shift during a real drag means axis-constrain); `axes` are the
  // constraint candidates (H/V + flanking tangents) captured at grab, `axis`
  // the live chosen one (drives the magenta guide ray).
  let nodeDrag:
    | null
    | {
        kind: "node" | "in" | "out";
        i: number;
        started: boolean;
        alt: boolean;
        shiftToggle: boolean;
        axes: Axis[];
        axis: Axis | null;
        sx: number;
        sy: number;
        orig: VectorNode[];
      } = null;
  // Figma bend: ctrl+drag anywhere on a segment curves it (path.ts bendSegment
  // moves the two flanking handles so the curve passes through the drag point).
  // t is fixed at the grab parameter; deltas accumulate against `orig`.
  let bendDrag: null | { s: number; t: number; sx: number; sy: number; started: boolean; orig: VectorNode[] } = null;
  let ctrlDown = false; // cursor affordance on segment hits

  const cloneNode = (n: VectorNode): VectorNode => ({
    x: n.x,
    y: n.y,
    type: n.type,
    hIn: n.hIn ? { ...n.hIn } : undefined,
    hOut: n.hOut ? { ...n.hOut } : undefined,
  });

  // inline text editing
  let editingId: string | null = null;
  let taEl: HTMLTextAreaElement | null = null;

  // --- coordinate helpers ---
  function clientToWorld(cx: number, cy: number) {
    const r = hostEl.getBoundingClientRect();
    return {
      x: (cx - r.left - $viewport.panX) / $viewport.zoom,
      y: (cy - r.top - $viewport.panY) / $viewport.zoom,
    };
  }
  function localPoint(cx: number, cy: number, fig: Figure) {
    const w = clientToWorld(cx, cy);
    return { x: w.x - fig.x, y: w.y - fig.y };
  }
  function activeFigure(): Figure | null {
    return $project.figures.find((f) => f.id === $activeFigureId) ?? null;
  }
  function selectedEls(fig: Figure): Element[] {
    return selectionTargets(fig, $selection, { editable: true, excluded: absentPresentationIds });
  }

  // Only the active canvas's figures are rendered / hit-tested.
  $: canvasFigures = $project.figures.filter((f) => f.canvasId === $activeCanvasId);
  $: atlasActive = !frame && canvasFigures.length > 1;
  // Retain narrowed plot bounds before unmount; mount.ts owns the live cache.
  const atlasPlotBounds = new Map<string, { bounds: Rect | null; source: string }>();
  // Atlas work and swaps also wait while ANY pointer button is held, not only
  // Canvas gestures: an Arrange gap scrub, a panel number scrub or a rail drag
  // presses outside `gesture`, and a deactivated figure's swap (thousands of
  // unmounts) must never land inside a press. Release re-arms through sync.
  let atlasPointerHeld = false;
  onMount(() => {
    const down = (e: PointerEvent) => { if (e.buttons) atlasPointerHeld = true; };
    const up = (e: PointerEvent) => { if (!e.buttons) atlasPointerHeld = false; };
    const reset = () => { atlasPointerHeld = false; };
    window.addEventListener('pointerdown', down, true); window.addEventListener('pointerup', up, true);
    window.addEventListener('pointermove', up, true); window.addEventListener('pointercancel', reset, true); window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('pointerdown', down, true); window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointermove', up, true); window.removeEventListener('pointercancel', reset, true); window.removeEventListener('blur', reset);
    };
  });
  const atlas = createCanvasAtlas({
    active: () => paneActive,
    quiet: () => paneActive && !atlasPointerHeld && !sceneHot && !zoomUnsettled && !proxyActive && !gesture && !guideDrag && !nodeDrag && !$arrangementPreview && !Object.keys($modelPreviews).length,
    group: id => sceneSvgEl?.querySelector<SVGGElement>(`[data-annotation-figure="${CSS.escape(id)}"]`) ?? null,
    // The active figure warms up its CULLED working set, never the whole figure.
    // While it warms up in chunks, readiness waits for EVERY wanted element.
    wanted: id => atlasWarmBox.w?.figId === id ? (atlasWarmBox.w.running ? undefined : new Set(atlasWarmBox.w.candidates.map(el => el.id)))
      : $atlasView.get(id)?.mode === 'warming' ? undefined : mountedEls.get(id),
    rememberBounds: fig => {
      for (const el of fig.elements) if (el.type === 'plot') {
        const bounds = localPlotVisibleBounds(el.id, el.width, el.height);
        if (bounds === undefined) atlasPlotBounds.delete(el.id); else atlasPlotBounds.set(el.id, { bounds, source: JSON.stringify(el) });
      }
    },
  });
  const atlasView = atlas.view;
  const atlasIsPicture = (id: string) => atlasActive && ($atlasView.get(id)?.mode === 'raster' || $atlasView.get(id)?.mode === 'warming');
  const atlasIsRaster = (id: string) => atlasActive && $atlasView.get(id)?.mode === 'raster';
  // Only a NON-active figure mounts whole (its Route-L picture must be complete).
  // The active figure, warming or live, keeps ordinary culling: mounting all of
  // a 5,000-object figure on activation measured 107 ms key-to-paint (vs 69).
  // With the raster service (D3 ruling) a deactivated figure is pictured by Route C
  // and keeps its culled set; `full` marks the Route-L captures only.
  const atlasNeedsFull = (id: string) => atlasActive && id !== $activeFigureId && !!$atlasView.get(id)?.full;
  $: {
    // Explicit dependencies matter in this legacy component: reads hidden in
    // controller callbacks cannot wake a readiness check or a quiet transition.
    void $atlasView; void $figureRasters; void visibleByFig; void sceneSvgEl;
    void $assetDisplay; // an image's first display tier arriving completes a figure's readiness (atlasCanvas satisfied)
    void sceneHot; void zoomUnsettled; void proxyActive; void gesture; void guideDrag; void nodeDrag; void paneActive; void atlasPointerHeld;
    atlas.sync({ enabled: atlasActive, activeId: $activeFigureId, scope: `${$projectDir}|${$embeddedProjectRoot}|${$activeCanvasId}`,
      figures: canvasFigures, visible: visibleFigures, revisions: $figureRev, global: $globalRev, plotGen: $plotGen, poster: $model3dPosterRevision + $fluximgStillRevision,
      zoom: renderZoom, dpr: window.devicePixelRatio || 1, root: $embeddedProjectRoot || $projectDir || '', embedded: !!$embeddedProjectRoot, bridge: fileBridge() ?? null,
      assets: $project.assets, bytes: $assetData, center: { x: (hostW / 2 - $viewport.panX) / $viewport.zoom, y: (hostH / 2 - $viewport.panY) / $viewport.zoom },
      viewBox: { x: -$viewport.panX / $viewport.zoom, y: -$viewport.panY / $viewport.zoom, w: hostW / $viewport.zoom, h: hostH / $viewport.zoom } });
  }
  onDestroy(() => atlas.destroy());

  // P7 groups: effective hidden/locked = own flag OR any ancestor GROUP's
  // eye/padlock (registry state). Precomputed ONCE per project change for every
  // element on the active canvas (the plan's perf note) — the render filter,
  // hit-testing, hover preview and marquee all consult this map instead of
  // re-walking ancestor chains per element per event/frame.
  // WS-1 Fix 3a/3b: (a) group-FREE figures contribute no entries — the
  // effHidden/effLocked fallbacks (own flags) are exact for them, so the map
  // stays empty on ungrouped projects; (b) the whole map is memoized on the
  // figure revisions — a scoped commit to one figure (mutateFigure) leaves the
  // map identity unchanged unless a grouped figure actually changed.
  // Memos live in a NON-reactive const box: reassigning a component `let` that
  // the same $: block reads makes the effect self-dependent (it re-runs until
  // the scheduler's loop guard trips — a measured 4× pan regression).
  // WS-1 Fix 7: while the Figure pane is hidden behind another mode (keep-alive)
  // the expensive derives return their FROZEN last value — no recompute per
  // notify. Reactivation re-runs them (paneActive is a dep) and the rev-keyed
  // memos recompute exactly the figures whose revisions moved while hidden.
  export let paneActive = true;
  $: modelOwner = modelEditorOwner({ tenant: $storeTenantState, root: $embeddedProjectRoot ?? $projectDir, figure: $activeFigureId, generation: $scene3dGeneration });
  let previousModelOwner = "";
  $: if (previousModelOwner !== modelOwner) {
    finishModelOrbit(); clearModelPreviews(); previousModelOwner = modelOwner;
  }
  $: if ($modelOrbit && (!paneActive || $modelOrbit.owner !== modelOwner || $modelOrbitBlocked || !$selection.has($modelOrbit.id) || absentPresentationIds.has($modelOrbit.id) || !["select", "scale"].includes($activeTool))) finishModelOrbit();
  // The image whose live view is open, with its figure (the overlay needs the figure's origin). Only in the active
  // pane, only while the element is on screen; anything else closes the view rather than leave chrome adrift.
  $: fluximgLiveItem = (() => {
    const live = $fluximgLive;
    if (!live || !paneActive) return null;
    for (const fig of canvasFigures) {
      const el = (visibleByFig.get(fig.id) ?? []).find(e => e.id === live.elementId);
      if (el && el.type === "fluximg" && !absentPresentationIds.has(el.id)) return { fig, el };
    }
    return null;
  })();
  $: if ($fluximgLive && paneActive && !["select", "scale"].includes($activeTool)) closeFluximgLive();
  /** The live view's board asks for room (boardLayout.boardFit): scale about a host point, then pan; one view change. */
  function moveViewForBoard(f: import("./fluximg/live/boardLayout").BoardFit) {
    viewport.update((v) => ({ zoom: v.zoom * f.scale, panX: f.about.x + (v.panX - f.about.x) * f.scale + f.dx, panY: f.about.y + (v.panY - f.about.y) * f.scale + f.dy }));
  }
  // On a slide step the live board draws the image's objects as the element at rest does at that step (ElementSlot):
  // the same factors from the same function (unborn or gone = left out; ghosted while Show hidden is on).
  $: fluximgLivePartOpacity = fluximgLiveItem ? livePartOpacity(presentation?.partStates?.[fluximgLiveItem.el.id], presentation?.ghostHidden) : undefined;
  $: modelOverlayItems = paneActive ? canvasFigures.flatMap(fig => (visibleByFig.get(fig.id) ?? []).filter(el => el.type === "model3d" && $modelPreviews[el.id] && !absentPresentationIds.has(el.id)).map(el => ({ fig, el }))) : [];
  onDestroy(() => { finishModelOrbit(); clearModelPreviews(); });

  // Slide-migration: `frame` mode (slide editing). The canvas shows ONLY the
  // active figure (one slide, its frame = the deck's stage), on a darker
  // backdrop (--c-canvas-slide — the required visual differentiator), with the
  // multi-figure arrangement chrome (titlebar drag / name label) suppressed.
  // Strictly additive: with the prop unset, figure mode is byte-identical.
  export let frame = false;

  // The Plots rail's drag-to-place hit testing (one holder per FigureMode — see
  // interact/canvasHitBridge). The host box is read ONCE per drag by the caller.
  export let hitBridge: HitBridgeHolder | null = null;
  onMount(() => {
    if (!hitBridge) return;
    const holder = hitBridge;
    const hits: CanvasHits = {
      hostRect: () => hostEl?.getBoundingClientRect() ?? null,
      figureAt: (cx, cy, r) => figureAtWorld((cx - r.left - $viewport.panX) / $viewport.zoom, (cy - r.top - $viewport.panY) / $viewport.zoom),
      toFigure: (fig, cx, cy, r) => ({ x: (cx - r.left - $viewport.panX) / $viewport.zoom - fig.x, y: (cy - r.top - $viewport.panY) / $viewport.zoom - fig.y }),
      zoom: () => $viewport.zoom,
      setDropHighlight: (id) => { dropFigId = id; },
    };
    holder.set(hits);
    return () => { if (holder.get() === hits) holder.set(null); };
  });

  const effMemoBox = { key: "", val: new Map<string, { hidden: boolean; locked: boolean }>() };
  $: effState = (() => {
    if (!paneActive) return effMemoBox.val;
    const key =
      canvasFigures.map((f) => `${f.id}:${$figureRev[f.id] ?? 0}`).join(",") + `|${$globalRev}`;
    if (key === effMemoBox.key) return effMemoBox.val;
    perfCounters.effRecomputes++;
    const m = new Map<string, { hidden: boolean; locked: boolean }>();
    for (const f of canvasFigures) {
      if (!f.groups || !Object.keys(f.groups).length) continue; // 3a fast path
      for (const el of f.elements)
        m.set(el.id, { hidden: effectiveHidden(f, el), locked: effectiveLocked(f, el) });
    }
    effMemoBox.key = key;
    effMemoBox.val = m;
    return m;
  })();
  const effHidden = (el: Element) => absentPresentationIds.has(el.id) || (effState.get(el.id)?.hidden ?? !!el.hidden);
  const effLocked = (el: Element) => absentPresentationIds.has(el.id) || (effState.get(el.id)?.locked ?? !!el.locked);

  // P7: a live commit can delete/dissolve the ENTERED group (⌘⇧G, bridge verb,
  // member delete) — store.pruneSelection only covers undo/redo paths. Drop the
  // scope the moment its registry def disappears so clicks never resolve
  // against a stale scope.
  $: {
    const eg = $enteredGroupId;
    if (eg && !$project.figures.some((f) => f.groups?.[eg])) enteredGroupId.set(null);
  }

  // F5 viewport culling: render only figures/elements intersecting the viewport
  // (+ a generous buffer). The pan is QUANTIZED so the visible set's identity only
  // changes every CULL_STEP px of pan — preserving the cheap CSS-transform pan
  // within the buffer (no per-frame re-filter / re-render). Selected elements are
  // always rendered, so a drag that leaves the viewport never culls what you drag.
  let hostW = 0;
  let hostH = 0;
  // Publish the usable content box for viewport math that lives outside this
  // component (centerOnFigure). Only the ACTIVE pane publishes: `viewport` is an
  // app-global singleton, so in a split the pane the user is acting in must win.
  // Rulers overlay the top/left edges, so they shrink the box rather than being
  // every caller's problem.
  $: if (paneActive && hostW > 0 && hostH > 0) {
    const inset = $settings.showRulers ? RULER : 0;
    canvasBox.set({ x: inset, y: inset, w: hostW - inset, h: hostH - inset });
  }
  const CULL_MARGIN = 600; // screen-px buffer around the viewport: content within it MOUNTS
  // Hysteresis (2026-09-16): content that is mounted stays mounted until it is
  // one VIEWPORT farther than that — so scrolling a screen away and back never
  // re-pays a plot mount (a 5k-node plot costs ~30–50 ms to mount even
  // style-free; a figure of them re-entering the old 600 px margin was the
  // 100–450 ms "scroll storm"). One viewport, not a fixed constant, so the
  // resident set stays bounded at any zoom (mounted plots are never evicted
  // from the parse cache — plot/store.ts).
  const cullMarginOut = () => CULL_MARGIN + Math.max(hostW, hostH);
  const CULL_STEP = 400; // re-cull granularity (must be < CULL_MARGIN to avoid popping)
  const ALL_RECT: Rect = { x: -1e9, y: -1e9, w: 2e9, h: 2e9 };
  let cullRect: Rect = ALL_RECT; // the MOUNT rect
  let cullRectOut: Rect = ALL_RECT; // the UNMOUNT rect (hysteresis)
  let cullKey = "";
  $: {
    // Resting culls use the baked scale and quantized pan. During a gesture,
    // keep that set until the visible viewport exhausts its mounting buffer.
    const z = renderZoom;
    const ready = hostW > 0 && hostH > 0;
    const qx = ready ? Math.round($viewport.panX / CULL_STEP) * CULL_STEP : 0;
    const qy = ready ? Math.round($viewport.panY / CULL_STEP) * CULL_STEP : 0;
    const key = ready ? `${hostW}x${hostH}@${z}:${qx},${qy}` : "all";
    // Keep the mounted set stable inside its buffer, but never scroll into
    // unmounted space. A long continuous pan/zoom-out must reveal new content
    // before the pointer stops. The old unconditional freeze left blank views.
    const viewZ = $viewport.zoom;
    const vx = -$viewport.panX / viewZ, vy = -$viewport.panY / viewZ;
    const covered = vx >= cullRect.x && vy >= cullRect.y &&
      vx + hostW / viewZ <= cullRect.x + cullRect.w && vy + hostH / viewZ <= cullRect.y + cullRect.h;
    // The first large zoom tick can exhaust the cull buffer before the fold
    // scheduler activates the available proxy later in this same flush.
    const rasterCoversAll = paneActive && proxyMatte !== null && !Object.keys($modelPreviews).length &&
      !!overview && overview.complete && overviewHolds(overview);
    // Only a burst the raster actually carries — or its first tick, before
    // scheduleZoomFold begins the proxy later in this flush. A proxy that ended
    // mid-burst hands culling straight back to the live scene.
    const rasterCarriesGesture = rasterCoversAll && (proxyActive || ($viewport.zoom !== renderZoom && !zoomUnsettled));
    if (!rasterCarriesGesture && ((!sceneHot && !zoomUnsettled && key !== cullKey) || !covered)) {
      // No proxy abort here: a re-cull that changes the mounted set bumps
      // mountedGen / visibleFigures, i.e. the snapshot's sceneKey, and the
      // key check below ends the proxy in this same flush. A re-cull that
      // mounts nothing new (every zoom-out past the cull buffer on a small
      // canvas) used to throw a valid proxy away after ~8 ticks (2026-09-30).
      cullKey = key;
      const cz = covered ? z : viewZ;
      const rect = (m: number): Rect => ({
        x: (-qx - m) / cz, y: (-qy - m) / cz,
        w: (hostW + 2 * m) / cz, h: (hostH + 2 * m) / cz,
      });
      cullRect = ready ? rect(CULL_MARGIN) : ALL_RECT;
      cullRectOut = ready ? rect(cullMarginOut()) : ALL_RECT;
    }
  }

  // Hysteresis memory (non-reactive): which figures / which elements per figure
  // are currently mounted, so the OUT rect can keep them.
  const mountedFigs = new Set<string>();
  const mountedEls = new Map<string, Set<string>>();
  const figRect = (f: Figure): Rect => ({ x: f.x, y: f.y, w: f.width, h: f.height });
  // PARKING (2026-10-28): while the live scene fits the dense raster budget,
  // artwork past the hysteresis rect stays mounted but display:none instead
  // of unmounting. Parked DOM has no layout objects, so hit testing, style and
  // paint cost what a culled scene costs (editing zoomed into one figure keeps
  // main's numbers), yet every capture still holds the whole canvas: a
  // zoom-out from deep inside a figure finds complete raster coverage even
  // after edits, and coming back is a style/layout pass rather than a remount.
  // Parked state is sticky until the mount rect, like mounting itself. Every
  // resident slot is reconciled on a global revision (~14 µs each), so parking
  // also needs a small canvas: 6,600 parked elements cost the 5,000-object
  // native fixture 60–90 ms of key-to-paint.
  // Hysteresis-style memory (non-reactive) plus the template's copies.
  const parkedFigMemo = new Set<string>();
  const parkedElMemo = new Map<string, Set<string>>();
  let parkedFigs: ReadonlySet<string> = new Set();
  let parkedEls: ReadonlyMap<string, ReadonlySet<string>> = new Map();
  const parkCount = { gen: -1, nodes: 0 };
  const PARK_MAX_ELEMENTS = 1_000;
  function parkingAllowed(): boolean {
    if (frame || atlasActive || !fileBridge()?.rasterizeScene || !sceneSvgEl) return false;
    if (canvasFigures.reduce((n, f) => n + f.elements.length, 0) > PARK_MAX_ELEMENTS) return false;
    if (parkCount.gen !== mountedGen) { parkCount.gen = mountedGen; parkCount.nodes = sceneSvgEl.getElementsByTagName("*").length; }
    return parkCount.nodes <= SNAPSHOT_MAX_DENSE_NODES;
  }
  // The retention below replaces parking for the active figure, so it carries
  // parking's capability gate: without the scene raster child (the browser
  // bridge) culled elements unmount and release their live resources (3D views).
  function retainAtlasActive(fig: Figure): boolean {
    if (!atlasActive || fig.id !== $activeFigureId || !fileBridge()?.rasterizeScene || fig.elements.length > PARK_MAX_ELEMENTS || !sceneSvgEl) return false;
    if (parkCount.gen !== mountedGen) { parkCount.gen = mountedGen; parkCount.nodes = sceneSvgEl.getElementsByTagName('*').length; }
    return parkCount.nodes <= SNAPSHOT_MAX_DENSE_NODES;
  }
  /** Shown again after parking: mount.ts retries bounds it could not measure. */
  const unparked = () => void tick().then(flushPendingPlotBounds);
  let parkAllowed = false;
  let parkGen = 0;
  // A re-cull that keeps the same figures (every sidebar-drag move changes the
  // host size) must not hand the figure {#each} a new array: in legacy mode that
  // re-renders every figure and re-feeds every mounted element its props. Model
  // edits mutate figures in place, so a new canvasFigures list still propagates.
  // Parked figures stay in the list; `parkedFigs` alone hides them.
  let visibleFigures: Figure[] = [];
  const visibleFiguresMemo = { from: null as Figure[] | null, figs: [] as Figure[] }; // non-reactive
  $: {
    void atlasActive; void $atlasView; void $figureRasters;
    let next: Figure[];
    if (frame) next = canvasFigures.filter((f) => f.id === $activeFigureId);
    else {
      const allow = parkingAllowed();
      parkAllowed = allow;
      const parked = new Set<string>();
      next = canvasFigures.filter((f) => {
        // Cached bitmap frames are cheap whole-canvas coverage. They stay
        // mounted without parking; offscreen entries remain LRU-evictable.
        if (atlasIsRaster(f.id) && $figureRasters.has(f.id)) return true;
        if (f.id === $activeFigureId || $atlasView.get(f.id)?.pending || rectsIntersect(figRect(f), cullRect)) return true;
        if (!mountedFigs.has(f.id)) return false;
        if (!parkedFigMemo.has(f.id) && rectsIntersect(figRect(f), cullRectOut)) return true;
        if (allow) parked.add(f.id);
        return allow;
      });
      mountedFigs.clear();
      for (const f of next) mountedFigs.add(f.id);
      if (parked.size !== parkedFigMemo.size || [...parked].some((id) => !parkedFigMemo.has(id))) {
        if ([...parkedFigMemo].some((id) => !parked.has(id))) unparked();
        parkedFigMemo.clear();
        for (const id of parked) parkedFigMemo.add(id);
        parkedFigs = parked;
        parkGen++;
      }
    }
    const memo = visibleFiguresMemo;
    if (canvasFigures !== memo.from || next.length !== memo.figs.length || next.some((f, i) => f !== memo.figs[i])) {
      memo.from = canvasFigures;
      visibleFigures = memo.figs = next;
    }
  }
  // Layout previews may bring previously offscreen objects into view. Cull
  // against BOTH model and preview bounds; retain model sources for the whole
  // gesture so visible artwork is never replaced while its spacing changes.
  // Opening Align does not need to tear down offscreen selected artwork.
  // Start layout culling when Arrange is first used, then retain that policy
  // until this owner closes so switching panes cannot remount/unmount thousands.
  let layoutCullOwner: number | null = null;
  $: if (!$alignArrange) layoutCullOwner = null;
  else if ($alignArrange.mode === "arrange") layoutCullOwner = $alignArrange.id;
  $: layoutFigureId = $alignArrange && $alignArrange.id === layoutCullOwner ? $alignArrange.figureId : null;
  $: layoutDeltas = new Map($arrangementPreview?.plan.translations.map(t => [t.id, t]) ?? []);
  $: layoutViewKey = layoutFigureId ? `${Math.round($viewport.panX / 64)},${Math.round($viewport.panY / 64)},${$viewport.zoom},${hostW},${hostH}` : '';
  // R2 (2026-10-30): an activated figure warms up OFF the press. The press
  // paints over its picture (selection chrome from the model); its culled
  // working set then mounts in budgeted chunks (~8 ms of mount work per frame,
  // a plot is one atomic unit, the pressed element first, then nearest the
  // press) through a self-terminating requestAnimationFrame chain. The picture
  // is drawn BEHIND the mounted slots until every wanted element has mounted.
  const ATLAS_WARM_BUDGET_MS = 8;
  let atlasPress: { figId: string; x: number; y: number; id: string | null } | null = null;
  type AtlasWarm = { figId: string; admitted: Set<string>; parsed: Set<string>; hidden: Set<string>; candidates: Element[]; press: { x: number; y: number; id: string | null };
    running: boolean; perEl: number; order: Element[] | null; orderOf: Element[] | null };
  const atlasWarmBox: { w: AtlasWarm | null } = { w: null }; // non-reactive (like visMemoBox); atlasWarmGen is the signal
  let atlasWarmGen = 0;
  function atlasWarmFeed(fig: Figure, els: Element[]): Element[] {
    if (!atlasWarmBox.w || atlasWarmBox.w.figId !== fig.id) {
      const p = atlasPress?.figId === fig.id ? atlasPress : null;
      const c = { x: (hostW / 2 - $viewport.panX) / $viewport.zoom - fig.x, y: (hostH / 2 - $viewport.panY) / $viewport.zoom - fig.y };
      atlasWarmBox.w = { figId: fig.id, admitted: new Set(), parsed: new Set(), hidden: new Set(), candidates: els, press: p ?? { ...c, id: null }, running: false, perEl: 0.1, order: null, orderOf: null };
    } else atlasWarmBox.w.candidates = els;
    const w = atlasWarmBox.w;
    if (ink.recent?.figId === fig.id) w.admitted.add(ink.recent.id);
    if (!w.running && els.some(el => !w.admitted.has(el.id))) { w.running = true; atlasWarmStep(w, true); }
    return els.filter(el => w.admitted.has(el.id));
  }
  function atlasWarmStep(w: AtlasWarm, skipFrame: boolean) {
    // A step that throws must never leave the warm-up "running" (readiness
    // would wait forever with the picture up): admit everything and finish.
    requestAnimationFrame(() => void atlasWarmChunk(w, skipFrame).catch(error => {
      console.error('[atlas] warm-up step failed', error);
      for (const el of w.candidates) w.admitted.add(el.id);
      w.hidden.clear(); w.running = false; atlasWarmGen++; void tick().then(() => atlas.recheck(w.figId));
    }));
  }
  async function atlasWarmChunk(w: AtlasWarm, skipFrame: boolean) {
    {
      if (atlasWarmBox.w !== w || !atlasActive || $activeFigureId !== w.figId || $atlasView.get(w.figId)?.mode !== 'warming') { w.running = false; atlasWarmGen++; return; }
      if (skipFrame) { atlasWarmStep(w, false); return; } // the press frame paints with no mount work
      // A plot mounts display:none (its clone is the frame's JS); the NEXT frame
      // only reveals it (its style and paint), so the two never share a task.
      if (w.hidden.size) { w.hidden.clear(); atlasWarmGen++; await tick(); unparked(); atlasWarmStep(w, false); return; }
      const d = (el: Element) => el.id === w.press.id ? -1 : Math.hypot(el.x + el.width / 2 - w.press.x, el.y + el.height / 2 - w.press.y);
      if (w.orderOf !== w.candidates) { w.orderOf = w.candidates; w.order = [...w.candidates].sort((a, b) => d(a) - d(b)); }
      const order = w.order!.filter(el => !w.admitted.has(el.id));
      const t0 = performance.now();
      let units = 0;
      for (let i = 0; i < order.length && (units === 0 || order[i].id === w.press.id || performance.now() - t0 < ATLAS_WARM_BUDGET_MS);) {
        const t = performance.now(), el = order[i];
        units++;
        // A plot never parsed (a picture since open) parses as its own unit,
        // so its slot then mounts inline at once instead of via the <image>
        // fallback and a second, upgrading render.
        if (el.type === 'plot' && !hasPlotDom(el.assetId) && !w.parsed.has(el.assetId)) { w.parsed.add(el.assetId); ensurePlotDom(el.assetId); continue; }
        // The pressed element mounts first; a plot (even the pressed one) mounts
        // display:none and is revealed next frame, so its clone and its first
        // style/paint never share a task. A drag's transform is already on it.
        const plot = el.type === 'plot';
        let k = 0;
        if (el.type === 'plot' || el.id === w.press.id) { w.admitted.add(order[i++].id); k = 1; }
        else {
          // Non-plot elements batch to fill the frame's remaining budget at the
          // measured cost per element (the reactive flush amortizes over a batch).
          // Always admit at least 1/30 of what remains, so a per-flush overhead
          // the budget cannot absorb never makes the warm-up crawl.
          // Past the working-set caps (1,000 objects) a chunk's reactive flush
          // itself is the cost (O(objects) per chunk): such a figure mounts its
          // non-plot objects in ONE chunk, still after the press frame.
          const room = w.candidates.length > PARK_MAX_ELEMENTS ? order.length
            : Math.min(2048, Math.max(1, Math.ceil((order.length - i) / 30), Math.floor((ATLAS_WARM_BUDGET_MS - (t - t0)) / w.perEl)));
          for (; k < room && i < order.length && order[i].type !== 'plot'; k++) w.admitted.add(order[i++].id);
        }
        if (plot) w.hidden.add(el.id);
        atlasWarmGen++;
        await tick();
        if (!plot && k > 0) w.perEl = Math.min(8, Math.max(0.002, (w.perEl + (performance.now() - t) / k) / 2));
        if (plot || el.id === w.press.id) break; // one plot per frame (revealed next frame); the pressed element alone in the first
      }
      if (atlasWarmBox.w === w && (w.hidden.size || w.candidates.some(el => !w.admitted.has(el.id)))) atlasWarmStep(w, false);
      else { w.running = false; atlasWarmGen++; await tick(); atlas.recheck(w.figId); } // complete: nothing stays scheduled; judge readiness
    }
  }
  function visibleEls(fig: Figure): Element[] {
    const mode = atlasActive ? $atlasView.get(fig.id)?.mode : 'live';
    if (atlasWarmBox.w?.figId === fig.id && (mode !== 'warming' || fig.id !== $activeFigureId)) atlasWarmBox.w = null;
    if (mode === 'raster' || mode === 'cold') {
      if (mountedEls.get(fig.id)?.size) mountedGen++;
      mountedEls.set(fig.id, new Set());
      return [];
    }
    if (atlasNeedsFull(fig.id)) {
      const els = fig.elements.filter(el => !effectiveHidden(fig, el));
      const ids = new Set(els.map(el => el.id)), was = mountedEls.get(fig.id);
      if (!was || was.size !== ids.size || [...ids].some(id => !was.has(id))) mountedGen++;
      mountedEls.set(fig.id, ids);
      return els;
    }
    // The frame being moved renders all its elements: its world position is stale
    // until commit, so culling by the stale bbox would drop elements as it travels.
    // Hidden elements (Layers eye — the element's own OR an ancestor group's,
    // via effectiveHidden/effState, P7) are never rendered — so never hit-testable.
    if (dragging && gesture?.kind === "figmove" && gesture.figId === fig.id)
      return fig.elements.filter((el) => !effHidden(el));
    const lr: Rect = { x: cullRect.x - fig.x, y: cullRect.y - fig.y, w: cullRect.w, h: cullRect.h };
    const lrOut: Rect = { x: cullRectOut.x - fig.x, y: cullRectOut.y - fig.y, w: cullRectOut.w, h: cullRectOut.h };
    const was = mountedEls.get(fig.id);
    // 2026-10-29: retiring whole-canvas parking must not remount the active
    // capture at every deep fold (267 ms in the native dense gate). Retain its
    // already-mounted working set under the same 1k-element / 150k-node caps.
    // R4 (2026-10-30): retention also holds through Arrange/layout visits. Parking
    // excluded the layout figure because display:none broke previews; retained
    // elements stay fully mounted, so that reason does not apply.
    const retainActive = retainAtlasActive(fig);
    const wasParked = parkedElMemo.get(fig.id);
    const parked = new Set<string>();
    // FIG-4: cull by the ROTATED bounds — a tilted element near the viewport edge must
    // not vanish while its spun corners are still visible (unrotated = same fast path).
    const els = fig.elements.filter((el) => {
      if (effHidden(el)) return false;
      if (retainActive && was?.has(el.id)) return true;
      if ($selection.has(el.id) && fig.id !== layoutFigureId) return true;
      const box = rotatedAABB(el);
      const delta = fig.id === layoutFigureId ? layoutDeltas.get(el.id) : undefined;
      const destination = delta ? { ...box, x: box.x + delta.dx, y: box.y + delta.dy } : box;
      // Selection previously mounted every object, including far-offscreen ones.
      // Do not inherit that unconditional set as viewport hysteresis on entry.
      if (fig.id === layoutFigureId && $selection.has(el.id))
        return rectsIntersect(box, lr) || rectsIntersect(destination, lr);
      if (rectsIntersect(box, lr) || rectsIntersect(destination, lr)) return true;
      if (was?.has(el.id) !== true) return false;
      if (!wasParked?.has(el.id) && (rectsIntersect(box, lrOut) || rectsIntersect(destination, lrOut))) return true;
      const park = parkAllowed && fig.id !== layoutFigureId;
      if (park) parked.add(el.id);
      return park;
    });
    if (parked.size !== (wasParked?.size ?? 0) || [...parked].some((id) => !wasParked!.has(id))) {
      if (wasParked && [...wasParked].some((id) => !parked.has(id))) unparked();
      if (parked.size) parkedElMemo.set(fig.id, parked); else parkedElMemo.delete(fig.id);
      parkedEls = new Map(parkedElMemo);
      parkGen++;
    }
    const out = mode === 'warming' && fig.id === $activeFigureId ? atlasWarmFeed(fig, els) : els;
    const ids = new Set(out.map((el) => el.id));
    if (!was || was.size !== ids.size || [...ids].some((id) => !was.has(id))) mountedGen++; // the mounted set changed (snapshot key)
    mountedEls.set(fig.id, ids);
    return out;
  }
  let mountedGen = 0;
  // Precompute the per-figure visible element lists keyed off the (stable-within-a-
  // pan-step) cull rect + selection, so the template's {#each} only re-diffs when
  // the cull region/selection/project actually change — not on every pan frame.
  // WS-1 Fix 3b: per-figure culled-elements memo. The per-figure ARRAY keeps
  // its identity unless that figure's revision (or a global input: cull rect,
  // selection, gesture phase, global rev) changed — so the keyed scene {#each}
  // skips re-reconciling untouched figures entirely. Non-numeric deps
  // (selection set, gesture object, dragging flag) fold in as identity
  // generations tracked in the non-reactive box (see effMemoBox note).
  $: cullMovingFigureId = dragging && gesture?.kind === "figmove" ? gesture.figId : null;
  const visMemoBox = {
    map: new Map<string, { key: string; els: Element[] }>(),
    sel: null as Set<string> | null,
    selGen: 0,
    movingFigure: null as string | null,
    gesGen: 0,
    // cullRect is quantized (only re-assigned every CULL_STEP px of pan — the
    // F5 design above); its IDENTITY is the correct change signal. Do not key
    // on its fields: a per-flush string here once collided with the culling
    // throttle's own `cullKey` let and forced a re-cull every pan frame.
    cullRef: null as Rect | null,
    cullGen: 0,
    parkAllowed: false,
    parkGen: 0,
    layoutFigure: null as string | null,
    layoutDeltas: null as typeof layoutDeltas | null,
    layoutGen: 0,
    layoutViewKey: "",
    frozen: new Map<string, Element[]>(), // last computed map (Fix 7 suspension)
  };
  let visibleByFig = new Map<string, Element[]>();
  $: {
    if (paneActive) { // Fix 7: hidden pane — no recompute
      void effState; // P7: group eyes change the visible set (effHidden reads it)
      void atlasActive; void $atlasView; void atlasWarmGen;
      if ($selection !== visMemoBox.sel) {
        visMemoBox.sel = $selection;
        visMemoBox.selGen++;
      }
      if (cullMovingFigureId !== visMemoBox.movingFigure) {
        visMemoBox.movingFigure = cullMovingFigureId;
        visMemoBox.gesGen++;
      }
      if (cullRect !== visMemoBox.cullRef) {
        visMemoBox.cullRef = cullRect;
        visMemoBox.cullGen++;
      }
      if (parkAllowed !== visMemoBox.parkAllowed) {
        visMemoBox.parkAllowed = parkAllowed;
        visMemoBox.parkGen++;
      }
      if (layoutFigureId !== visMemoBox.layoutFigure || layoutDeltas !== visMemoBox.layoutDeltas || layoutViewKey !== visMemoBox.layoutViewKey) {
        visMemoBox.layoutFigure = layoutFigureId;
        visMemoBox.layoutDeltas = layoutDeltas;
        visMemoBox.layoutViewKey = layoutViewKey;
        visMemoBox.layoutGen++;
      }
      const next = new Map<string, { key: string; els: Element[] }>();
      const m = new Map<string, Element[]>();
      for (const f of visibleFigures) {
        const key = `${$figureRev[f.id] ?? 0}|${$globalRev}|${visMemoBox.cullGen}|${visMemoBox.parkGen}|${visMemoBox.selGen}|${visMemoBox.gesGen}|${visMemoBox.layoutGen}|${absentPresentationKey}|${atlasActive ? $atlasView.get(f.id)?.mode : ''}|${atlasActive && $atlasView.get(f.id)?.full ? 'full' : ''}|${atlasActive && f.id === $activeFigureId}|${atlasWarmBox.w?.figId === f.id ? atlasWarmGen : ''}`;
        let mm = visMemoBox.map.get(f.id);
        if (!mm || mm.key !== key) {
          perfCounters.visRecomputes++;
          const els = visibleEls(f);
          const previous = mm?.els;
          mm = { key, els: previous && previous.length === els.length && els.every((el, i) => el === previous[i]) ? previous : els };
        }
        next.set(f.id, mm);
        m.set(f.id, mm.els);
      }
      for (const id of Array.from(mountedEls.keys())) if (!next.has(id)) { mountedEls.delete(id); mountedGen++; } // a figure that left starts fresh
      for (const id of Array.from(parkedElMemo.keys())) if (!next.has(id)) { parkedElMemo.delete(id); parkedEls = new Map(parkedElMemo); }
      const changed = m.size !== visMemoBox.frozen.size || [...m].some(([id, els]) => visMemoBox.frozen.get(id) !== els);
      visMemoBox.map = next;
      if (changed) { visMemoBox.frozen = m; visibleByFig = m; }
    }
  }

  // selection bbox in active-figure-local coords
  $: overlayBox = (() => {
    void $plotBoundsRevision;
    void absentPresentationIds;
    const fig = $project.figures.find((f) => f.id === $activeFigureId);
    if (!fig) return null;
    const editable = selectionTargets(fig, $selection, { editable: true, excluded: absentPresentationIds });
    return plotAwareSelectionBBox(editable.length ? editable : selectionTargets(fig, $selection, { visible: true, excluded: absentPresentationIds }));
  })();

  // --- one repaint per zoom gesture + will-change lifecycle (figure-v1 P6) ---
  //
  // RATIONALE (diagnosis: notes/Flux_Electron_Compositor_Notes.md, Phase 0a):
  // the .scene layer's raster area grows as content-bounds × zoom², and a
  // PERMANENTLY promoted (will-change) layer of that size gets budget-limited
  // tiles — content rendered soft at rest (reproduced at DSF 2) and Electron
  // logged "tile memory limits exceeded". Only DEMOTING the layer releases the
  // full-quality raster; plain repaints re-raster at the same capped scale
  // (no-op commit and a real 1px mutation were both bit-identical). On top of
  // that, the old <g scale($viewport.zoom)> made EVERY wheel tick a full
  // content repaint. Contract:
  //  1. renderZoom is the scale BAKED into the scene SVG (<g scale(renderZoom)>).
  //     $viewport.zoom stays the live truth for overlay/rulers/hit-testing; the
  //     scene wrapper carries residual scale(zoom/renderZoom) mid-gesture.
  //     A valid bitmap proxy freezes the live scene. Otherwise it must reraster
  //     as needed, never retaining its largest zoom's tiles in an animation.
  //     The settle fold (ZOOM_SETTLE_MS after the last change) sets renderZoom = zoom
  //     and the residual returns to exactly 1. The world→screen mapping is
  //     pan + zoom·w at ALL times (renderZoom cancels out), so gesture math,
  //     hit-testing, getBoundingClientRect and getScreenCTM captures stay exact
  //     mid-residual too (zoom-about-cursor is unchanged).
  //  2. Scene-INTERNAL screen-constant sizes (empty-hint, figure titlebar,
  //     figure label) divide by renderZoom, NOT $viewport.zoom — one live-zoom
  //     read inside the scene template silently reintroduces per-tick repaints.
  //     (They scale with the residual mid-burst and snap crisp on the fold.)
  //  3. Culling retains its buffer while covered, but mounts newly visible
  //     content at the live zoom as soon as coverage is exhausted. No blank
  //     margin is accepted while waiting for the settle timer.
  //  4. Any gesture pointerdown folds IMMEDIATELY (foldZoomNow, capture phase):
  //     a gesture must never run on a residual-scaled scene where a later
  //     settle fold would repaint under its feet (partmove holds a captured CTM
  //     and a transient DOM transform on a live node). The settle timer
  //     likewise never folds while an interaction is in flight — it re-checks
  //     until idle. Programmatic viewport.set is covered by the settle timer
  //     (verify scripts sleep ≥ 250ms > ZOOM_SETTLE_MS).
  //  5. will-change lifecycle: .scene has NO permanent will-change (neither in
  //     CSS nor inline). style:will-change promotes it only while sceneHot AND
  //     not zooming or proxied —
  //     an interaction is live (gesture / guideDrag / nodeDrag / unsettled
  //     wheel pan) or ended less than SCENE_COOL_MS ago — and drops to
  //     null at idle. The idle demotion IS the blur fix: the layer re-rasters
  //     at full quality and its tile allocation is released. `contain: paint`
  //     is FORBIDDEN on .scene (it clips panned content — verified).
  const ZOOM_SETTLE_MS = 180; // fold delay after the last zoom change
  const SCENE_COOL_MS = 200; // will-change demotion delay after the last interaction
  let renderZoom = get(viewport).zoom;
  let zoomUnsettled = false;
  let zoomSettleTimer: ReturnType<typeof setTimeout> | null = null;
  let sceneHot = false;
  let sceneCoolTimer: ReturnType<typeof setTimeout> | null = null;

  /** Promote the scene layer NOW (same event turn as the interaction start);
   *  demote SCENE_COOL_MS after the last call once nothing is live. One timer,
   *  coalesced — long interactions stay hot via the re-check loop. */
  /** A caret in a hidden keep-alive pane forces Blink to re-canonicalize its
   *  range through the scene after style changes. Clear only hidden selections:
   *  a visible split-pane selection still belongs to the user. */
  function dropStaleSelection() {
    const sel = document.getSelection();
    const anchor = sel?.anchorNode;
    if (!sel || !anchor || sel.rangeCount === 0) return;
    const el = anchor.nodeType === Node.ELEMENT_NODE ? anchor as HTMLElement : anchor.parentElement;
    if (el?.closest(".mc.hidden")) sel.removeAllRanges();
  }
  function keepSceneHot() {
    if (!sceneHot) dropStaleSelection(); // once per burst, at the first tick
    sceneHot = true;
    // Only translation can retain its raster safely. Chromium deliberately
    // keeps an animated layer's largest raster scale on zoom-out; a deep
    // live SVG zoom then exhausts tiles for the entire window. The bounded
    // bitmap proxy may animate scale; the live scene must be free to reraster.
    if (!zoomUnsettled && !proxyActive) sceneDriveRef?.hot();
    if (sceneCoolTimer) clearTimeout(sceneCoolTimer);
    sceneCoolTimer = setTimeout(maybeCoolScene, SCENE_COOL_MS);
  }
  function maybeCoolScene() {
    sceneCoolTimer = null;
    if (gesture || guideDrag || nodeDrag || $arrangementPreview || zoomUnsettled) {
      sceneCoolTimer = setTimeout(maybeCoolScene, SCENE_COOL_MS); // still busy — re-check
    } else {
      sceneHot = false; // idle demotion → full-quality re-raster + tile release
      gestureCooledAt = performance.now(); // a pointer/wheel gesture just ended: its snapshot may follow quickly
      sceneDriveRef?.cool(); // same frame as the demotion: the plain style holds the value
    }
  }

  // The scene wrapper's transform reaches the DOM through the compositor drive
  // (interact/compositorDrive.ts): a plain style write per wheel tick made
  // Chromium re-layerize the whole scene every frame (6.7 ms/frame over 15k
  // plot nodes, 2026-09-16); while panning a paused Web Animation carries the
  // value instead. Live scaling explicitly cools it so raster scale can shrink.
  // The inline
  // style is still written every time (truth at rest, probes read it live).
  $: sceneTransform = `translate3d(${$viewport.panX}px, ${$viewport.panY}px, 0) scale(${$viewport.zoom / renderZoom})`;
  let sceneDriveRef: TransformDrive | null = null;
  function sceneDrive(node: HTMLElement, transform: string) {
    const d = createTransformDrive(node);
    d.set(transform);
    sceneDriveRef = d;
    if (sceneHot && !zoomUnsettled && !proxyActive) d.hot();
    return {
      update(t: string) {
        if (proxyActive) {
          scenePending = t; // frozen: the proxy carries the gesture; the fold's flush applies the truth
          return;
        }
        scenePending = null;
        d.set(t);
      },
      destroy() {
        d.destroy();
        if (sceneDriveRef === d) sceneDriveRef = null;
      },
    };
  }

  /** Arm/refresh the settle fold — runs (reactively) on every zoom change, from
   *  any writer: wheel, Toolbar zoom buttons, scripts' viewport.set. */
  function scheduleZoomFold() {
    if (!zoomUnsettled) beginZoomProxy(); // the burst starts: the raster takes over the gesture
    zoomUnsettled = true;
    sceneDriveRef?.cool();
    keepSceneHot();
    if (zoomSettleTimer) clearTimeout(zoomSettleTimer);
    zoomSettleTimer = setTimeout(foldZoom, ZOOM_SETTLE_MS);
  }
  function foldZoom() {
    zoomSettleTimer = null;
    if (gesture || guideDrag || nodeDrag) {
      // Never fold under an in-flight interaction (contract §4) — re-check.
      zoomSettleTimer = setTimeout(foldZoom, ZOOM_SETTLE_MS);
      return;
    }
    endZoomProxy();
    coolLiveScene();
    zoomUnsettled = false;
    renderZoom = get(viewport).zoom; // THE one content repaint of the gesture
  }
  /** Immediate fold at gesture pointerdown (contract §4). The screen mapping is
   *  residual-invariant, so handlers in this same event turn (including the
   *  partmove getScreenCTM capture) read correct values whether or not the DOM
   *  flush has landed yet. */
  let redirectingProxyPress = false;
  function foldZoomNow(event?: PointerEvent) {
    const wasProxy = proxyActive;
    if (zoomSettleTimer) {
      clearTimeout(zoomSettleTimer);
      zoomSettleTimer = null;
    }
    if (zoomUnsettled || renderZoom !== get(viewport).zoom) {
      endZoomProxy();
      coolLiveScene();
      zoomUnsettled = false;
      renderZoom = get(viewport).zoom;
    }
    if (!wasProxy || !event || redirectingProxyPress) return;
    // Native hit testing saw the frozen live SVG, before this capture handler
    // folded it. Flush the true viewport/culling first, then target that DOM:
    // it also mounts placements that previously existed only in the raster.
    flushSync();
    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (target === event.target) return;
    event.stopImmediatePropagation();
    if (!target || !hostEl.contains(target)) return;
    const redirected = new PointerEvent(event.type, event);
    redirectingProxyPress = true;
    try {
      // Keep the native pointer ID alive: ordinary handlers capture that same
      // pointer, and native move/up/dblclick continue through the usual routes.
      target.dispatchEvent(redirected);
      if (redirected.defaultPrevented) event.preventDefault();
    } finally { redirectingProxyPress = false; }
  }

  // --- the zoom proxy (interact/zoomProxy.ts) ------------------------------
  //
  // A dense SVG's text layout makes live scaling expensive. After a quiet
  // interval the view is rasterized into up to two bounded planes (3 MP each,
  // device scale included) that carry zoom/pan bursts on the compositor while
  // their content is valid: the SHARP plane (view ± half a host, through
  // Chromium's own SVG decoder, ≤20k nodes) and behind it a whole-scene backing
  // — in Electron the canvas OVERVIEW below, otherwise the sharp capture's own
  // coarse copy. Both share the live scene's camera clip and are fully
  // invisible at rest. Edits, presentation changes, or leaving their bounds
  // restore the live scene immediately. Settle folds restore sharp artwork; an
  // unavailable or oversized capture always falls back to live rendering.
  // A complete, current overview also holds culling still for the burst, so a
  // fast zoom-out from deep inside one figure never mounts the canvas mid-gesture.
  // Screencast samples exercise swaps but cannot prove every presented frame.
  let sceneSvgEl: SVGSVGElement | null = null;
  let zoomSnap: ZoomSnapshot | null = null;
  let proxyActive = false;
  let proxyMatte: string | null = null;
  let snapScheduled = false;
  let snapGen = 0; // bumps on every scheduling — a stale async snapshot is dropped
  let snapSerial = 0; // identifies a landed snapshot (data-snap on the proxy; gates compare it)
  // The canvas OVERVIEW (Electron only, scenes ≤ SNAPSHOT_MAX_DENSE_NODES): the
  // whole mounted scene, parked artwork and the bounded supplement included,
  // rasterized off-thread by the scene raster child as ONE whole-scene region.
  // Never a sub-region: resvg aborts the process on any layer (clip, mask,
  // opacity, filter) lying far outside its canvas, and matplotlib clips nearly
  // every leaf. It is the backing plane behind the Chromium-decoded sharp
  // plane. It is valid exactly while every figure's key matches. An edit made
  // where the user is looking is PATCHED in from the next sharp capture
  // (patchOverview), so a zoom-out right after editing does not wait seconds
  // for a whole-scene recapture.
  interface Overview { raster: ProxyRaster; global: string; figs: Map<string, { key: string; rect: Rect }>; complete: boolean }
  let overview: Overview | null = null;
  // Everything that changes what the MOUNTED scene looks like. Not the viewport,
  // not the baked zoom: the snapshot is drawn in world units at its own raster
  // scale, so pans and folds never invalidate it (only content does).
  $: sceneContentKey = [
    $globalRev,
    canvasFigures.map((f) => `${f.id}:${$figureRev[f.id] ?? 0}`).join(","),
    $activeFigureId,
    $activeCanvasId,
    JSON.stringify(presentation),
    $selectedFrameId,
    dropFigId,
    gridD,
    editingId,
    JSON.stringify($plotGen),
    $model3dPosterRevision,
    $fluximgStillRevision, // a placed image's still changed (FluximgElement): the scene looks different
    atlasActive ? $atlasRevision : 0,
    frame ? 1 : 0,
    frame ? 0 : $displayRevision, // an image's display tier changed (figure/imageTiers.ts): the scene looks different
  ].join("|");
  // Parking changes what the sharp plane's region may contain (an unparked
  // placement was not serialized), so it is part of the sharp key.
  $: sceneKey = [sceneContentKey, visibleFigures.map(f => f.id).join(","), (void visibleByFig, mountedGen), (void parkedFigs, void parkedEls, parkGen)].join("|");

  // Display tiers (figure/imageTiers.ts): once the view is QUIET, tell the display service what each
  // image on the live canvas needs — device pixels per source pixel, and the part of it in view. The
  // service fetches or makes the tier off this thread; nothing here runs during a gesture.
  const IMAGE_NEEDS_QUIET_MS = 200;
  let imageNeedsTimer: ReturnType<typeof setTimeout> | null = null;
  function imageNeeds(): Map<string, DisplayNeed> {
    const needs = new Map<string, DisplayNeed>();
    const assets = new Map(get(project).assets.map((a) => [a.id, a]));
    const v = get(viewport), dpr = window.devicePixelRatio || 1;
    const view = { x: -v.panX / v.zoom, y: -v.panY / v.zoom, w: hostW / v.zoom, h: hostH / v.zoom };
    for (const f of visibleFigures) {
      if (atlasIsRaster(f.id)) continue; // a pictured figure mounts no image element
      for (const e of visibleByFig.get(f.id) ?? []) {
        if (e.type !== "image") continue;
        const a = assets.get(e.assetId);
        if (!a || a.kind !== "png" || !needsTiers(a.naturalWidth, a.naturalHeight)) continue;
        // World units per SOURCE pixel on each axis (a crop shows part of the image in the same box).
        const k = a.dpi && a.dpi > 0 ? 96 / a.dpi : 1, crop = e.crop;
        const ux = crop ? (e.width / crop.width) * k : e.width / a.naturalWidth, uy = crop ? (e.height / crop.height) * k : e.height / a.naturalHeight;
        const density = Math.max(ux, uy) * v.zoom * dpr;
        const box = rotatedAABB(e), wx = f.x + box.x, wy = f.y + box.y;
        const x0 = Math.max(view.x, wx), y0 = Math.max(view.y, wy), x1 = Math.min(view.x + view.w, wx + box.w), y1 = Math.min(view.y + view.h, wy + box.h);
        const inView = x1 > x0 && y1 > y0;
        let visible: DisplayNeed["visible"];
        if (inView) {
          if (e.rotation || e.flipX || e.flipY) visible = { x: 0, y: 0, width: a.naturalWidth, height: a.naturalHeight }; // not axis-aligned: the whole image, at the budget
          else {
            const ox = crop ? crop.x / k : 0, oy = crop ? crop.y / k : 0; // source px at the element's top-left
            const sx0 = Math.max(0, ox + (x0 - (f.x + e.x)) / ux), sy0 = Math.max(0, oy + (y0 - (f.y + e.y)) / uy);
            const sx1 = Math.min(a.naturalWidth, ox + (x1 - (f.x + e.x)) / ux), sy1 = Math.min(a.naturalHeight, oy + (y1 - (f.y + e.y)) / uy);
            if (sx1 > sx0 && sy1 > sy0) visible = { x: sx0, y: sy0, width: sx1 - sx0, height: sy1 - sy0 };
          }
        }
        const prev = needs.get(a.id);
        if (!prev) needs.set(a.id, { density, inView, visible });
        else {
          // Two placements of one image: the sharper need, and one rectangle holding both views.
          const pv = prev.visible, u = pv && visible ? { x: Math.min(pv.x, visible.x), y: Math.min(pv.y, visible.y), width: 0, height: 0 } : pv ?? visible;
          if (pv && visible && u) { u.width = Math.max(pv.x + pv.width, visible.x + visible.width) - u.x; u.height = Math.max(pv.y + pv.height, visible.y + visible.height) - u.y; }
          needs.set(a.id, { density: Math.max(prev.density, density), inView: prev.inView || inView, visible: u });
        }
      }
    }
    return needs;
  }
  $: {
    void visibleByFig; void visibleFigures; void renderZoom; void $viewport; void $project.assets; void $assetData; void $atlasView; void hostW; void hostH; void $assetDisplay;
    if (imageNeedsTimer) { clearTimeout(imageNeedsTimer); imageNeedsTimer = null; }
    const report = (only?: (id: string) => boolean) => {
      const needs = imageNeeds();
      if (only) for (const id of [...needs.keys()]) if (!only(id)) needs.delete(id);
      if (needs.size) syncImageDisplay({ root: $embeddedProjectRoot || $projectDir || "", embedded: !!$embeddedProjectRoot, bridge: fileBridge() ?? null, assets: get(project).assets }, needs);
    };
    if (!frame && !presentation && paneActive && sceneSvgEl && hostW > 0) {
      // A mounted image with NO tier yet shows nothing: fetch its first tier at once, gesture or not
      // (a cache read; the element may have mounted under the very press that activated its figure).
      const waiting = $assetDisplay;
      if (visibleFigures.some((f) => !atlasIsRaster(f.id) && (visibleByFig.get(f.id) ?? []).some((e) => e.type === "image" && waiting[e.assetId]?.pending && !waiting[e.assetId]?.tier)))
        report((id) => !!waiting[id]?.pending && !waiting[id]?.tier);
      // Sharper tiers and details wait for quiet.
      if (!gesture && !sceneHot && !zoomUnsettled && !proxyActive && !guideDrag && !nodeDrag && !atlasPointerHeld)
        imageNeedsTimer = setTimeout(() => {
          imageNeedsTimer = null;
          if (snapshotDestroyed || !paneActive || gesture || sceneHot || zoomUnsettled || proxyActive) return;
          report();
        }, IMAGE_NEEDS_QUIET_MS);
    }
  }
  onDestroy(() => { if (imageNeedsTimer) clearTimeout(imageNeedsTimer); });
  // Hiding or unmounting offscreen DOM does not remove that artwork from a
  // valid raster; showing something it never held retires it at once.
  let sharpMeta: { snap: ZoomSnapshot; contentKey: string; shown: Map<string, Set<string>> } | null = null;
  function shownNow(): Map<string, Set<string>> {
    const shown = new Map<string, Set<string>>();
    for (const f of visibleFigures) {
      if (parkedFigs.has(f.id)) continue;
      const parked = parkedEls.get(f.id);
      shown.set(f.id, new Set(atlasIsRaster(f.id) ? f.elements.filter(e => !effectiveHidden(f, e)).map(e => e.id) :
        (visibleByFig.get(f.id) ?? []).filter((e) => !parked?.has(e.id)).map((e) => e.id)));
    }
    return shown;
  }
  function shownWithin(captured: Map<string, Set<string>>): boolean {
    for (const [id, ids] of shownNow()) {
      const had = captured.get(id);
      if (!had || [...ids].some((e) => !had.has(e))) return false;
    }
    return true;
  }
  $: snapshotReusable = (void sceneKey, void sceneContentKey, void visibleByFig, void visibleFigures, void parkedFigs, void parkedEls, void sharpMeta,
    !!zoomSnap && (zoomSnap.sceneKey === sceneKey ||
      (sharpMeta?.snap === zoomSnap && sharpMeta.contentKey === sceneContentKey && shownWithin(sharpMeta.shown))));
  // Slide mode shows the active slide alone; other slides are not in its scene.
  $: overviewFigures = frame ? canvasFigures.filter((f) => f.id === $activeFigureId) : canvasFigures;
  $: overviewGlobal = [$globalRev, $activeCanvasId, JSON.stringify(presentation), $model3dPosterRevision, $fluximgStillRevision, frame ? 1 : 0].join("|");
  function overviewFigureKey(f: Figure): string {
    const plots = f.elements.flatMap((e) => (e.type === "plot" ? [`${e.assetId}:${$plotGen[e.assetId] ?? 0}`] : [])).join(",");
    return [$figureRev[f.id] ?? 0, f.id === $activeFigureId ? `a${gridD}` : "", f.id === $selectedFrameId ? "s" : "", f.id === dropFigId ? "d" : "",
      editingId && f.elements.some((e) => e.id === editingId) ? editingId : "", f.x, f.y, f.width, f.height, plots,
      atlasIsRaster(f.id) ? $figureRasters.get(f.id)?.producedAt : 'live'].join("|");
  }
  /** Everything a figure paints, at a baked zoom: frame, shadow, title bar, label. */
  function chromeRect(f: Figure, zoom: number): Rect {
    const top = 24 / zoom, label = Math.max(f.width, 120 / zoom, (8 * (f.name.length + (f.nickname?.length ?? 0) + 3)) / zoom);
    return { x: f.x - 1, y: f.y - top, w: label + 5, h: f.height + top + 6 };
  }
  // The cull block asks on every viewport tick; the answer only moves with content.
  let overviewRev = 0; // bumps when the overview is published or patched
  const holdsMemo = { key: "", value: false };
  function overviewHolds(ov: Overview): boolean {
    const key = `${overviewRev}|${sceneContentKey}|${overviewGlobal}`;
    if (holdsMemo.key !== key) {
      holdsMemo.key = key;
      holdsMemo.value = ov.global === overviewGlobal && ov.figs.size === overviewFigures.length &&
        overviewFigures.every((f) => ov.figs.get(f.id)?.key === overviewFigureKey(f));
    }
    return holdsMemo.value;
  }
  /** Redraw, from a fresh sharp capture, the overview pixels of figures that
   *  changed since it was taken — when the sharp box holds where each of them
   *  painted then and paints now, and every figure painting there was fully
   *  mounted and shown for that capture. Otherwise the overview stays stale
   *  and the next idle slot recaptures it whole. */
  function patchOverview(sharp: ZoomSnapshot): boolean {
    const ov = overview;
    if (!ov || ov.global !== overviewGlobal) return false;
    const inSharp = (r: Rect) => r.x >= sharp.bx && r.y >= sharp.by && r.x + r.w <= sharp.bx + sharp.bw && r.y + r.h <= sharp.by + sharp.bh;
    const rects: Rect[] = [], keys = new Map<string, { key: string; rect: Rect }>();
    for (const f of overviewFigures) {
      const was = ov.figs.get(f.id), key = overviewFigureKey(f), rect = chromeRect(f, sharp.captureZoom);
      if (was?.key === key) continue;
      if (!inSharp(rect) || (was && !inSharp(was.rect))) return false;
      rects.push(rect, ...(was ? [was.rect] : []));
      keys.set(f.id, { key, rect });
    }
    const live = new Set(overviewFigures.map((f) => f.id));
    for (const [id, was] of ov.figs) if (!live.has(id)) { if (!inSharp(was.rect)) return false; rects.push(was.rect); }
    if (!rects.length) return true;
    for (const f of overviewFigures) {
      if (!rects.some((r) => rectsIntersect(chromeRect(f, sharp.captureZoom), r))) continue;
      const ids = mountedEls.get(f.id), parked = parkedEls.get(f.id);
      if (parkedFigs.has(f.id) || !visibleFigures.includes(f) || (!atlasIsRaster(f.id) && f.elements.some((e) => !effectiveHidden(f, e) && (!ids?.has(e.id) || !!parked?.has(e.id))))) return false;
    }
    const ctx = ov.raster.canvas.getContext("2d");
    if (!ctx) return false;
    const kx = ov.raster.canvas.width / ov.raster.bw, ky = ov.raster.canvas.height / ov.raster.bh;
    const sx = sharp.canvas.width / sharp.bw, sy = sharp.canvas.height / sharp.bh;
    for (const r of rects) {
      const dx = (r.x - ov.raster.bx) * kx, dy = (r.y - ov.raster.by) * ky, dw = r.w * kx, dh = r.h * ky;
      ctx.clearRect(dx, dy, dw, dh);
      ctx.drawImage(sharp.canvas, (r.x - sharp.bx) * sx, (r.y - sharp.by) * sy, r.w * sx, r.h * sy, dx, dy, dw, dh);
    }
    for (const id of [...ov.figs.keys()]) if (!live.has(id)) ov.figs.delete(id);
    for (const [id, entry] of keys) ov.figs.set(id, entry);
    overview = ov; // its keys changed in place
    overviewRev++;
    return true;
  }
  $: overviewLive = (void sceneContentKey, void overviewFigures, void overviewGlobal, void overviewRev, !!overview && overviewHolds(overview));
  // The proxy's planes: the sharp snapshot while current, and behind it the
  // overview (or, without one, the sharp capture's own coarse backing).
  $: backing = overviewLive ? overview!.raster : snapshotReusable ? zoomSnap?.coarse ?? null : null;
  function planesCover(view: { panX: number; panY: number; zoom: number; hostW: number; hostH: number }): boolean {
    // A live overview IS the whole scene: nothing it holds lies outside its box,
    // and a re-measured scene box differs only by screen-constant chrome.
    if (overviewLive && backing === overview?.raster) return true;
    if (!sceneBox) return false;
    return (snapshotReusable && !!zoomSnap && snapshotCovers(zoomSnap, sceneBox, view)) || (!!backing && snapshotCovers(backing, sceneBox, view));
  }
  // Wanted: none yet, the scene changed, the rest zoom drifted more than 2× from
  // the capture zoom, or a pan took
  // the viewport outside the snapshot's box (it covers the view plus half a
  // host per side — cheap arithmetic per tick, a re-snapshot only once quiet).
  let sceneBox: { bx: number; by: number; bw: number; bh: number } | null = null; // the last measured mounted-scene box
  // Without the raster child (dev browser, or a child that died for this
  // project) the sharp capture brings its own coarse backing instead.
  // Only dense scenes need it: up to SNAPSHOT_MAX_NODES the sharp capture's own
  // whole-scene coarse copy is complete and costs no child round trip.
  let sceneDense = false;
  $: overviewWanted = sceneDense && !overviewLive && !!fileBridge()?.rasterizeScene && overviewFailed !== "unavailable";
  $: snapWanted = overviewWanted || sharpWanted;
  $: sharpWanted =
    !zoomSnap ||
    !snapshotReusable ||
    (!zoomUnsettled &&
      (Math.abs(Math.log($viewport.zoom / zoomSnap.captureZoom)) > Math.LN2 ||
        (sceneBox !== null && !snapshotCovers(zoomSnap, sceneBox, { panX: $viewport.panX, panY: $viewport.panY, zoom: $viewport.zoom, hostW, hostH }))));
  // A snapshot costs main thread in proportion to the scene: serialize (~2 ms per
  // 1k nodes) plus Blink's parse of the image (~7 ms per 1k nodes). So it waits
  // for the scene to be QUIET (no content change for SNAPSHOT_QUIET_MS — a
  // cold figure's plots arrive one by one and must not trigger one each; a run
  // of nudges must not host one between two keys), runs in an idle slot (a short
  // timeout only AFTER the quiet interval). Above SNAPSHOT_MAX_NODES, only the
  // bounded cooperative/native path may capture; otherwise zoom remains live.
  // verify-scale-lazy-assets pins that a cold settle
  // stays free of snapshot tasks; the native figure gate pins key-to-paint.
  // Quiet must outlast a working rhythm (nudge, nudge, nudge…): a snapshot that
  // lands between two edits is a 40–150 ms key-to-paint outlier (the production
  // gate caught exactly that at 600 ms). A zoom that starts sooner runs live.
  const SNAPSHOT_QUIET_MS = 1500;
  // …except right after a pointer/wheel gesture ends (drag commit, pan, zoom
  // fold): the owner zooms right after moving things, and a gesture is not a
  // rhythm of edits the way keyboard nudges are. Measured 2026-09-30 (zoom-path
  // report): drag → 500 ms → zoom went 0/24 → 24/24 proxied ticks; a 300 ms
  // quiet for ALL edits instead put a snapshot after every nudge (~70 ms of
  // main thread each) and raised nudge key-to-paint p50 by up to 30 ms.
  const SNAPSHOT_QUIET_AFTER_GESTURE_MS = 300;
  // When the last gesture's scene cooled. Only a scheduling in the same moment
  // (the cool itself re-runs the scheduling block) gets the short quiet; a
  // content change later (a nudge, an agent edit) waits the full interval.
  let gestureCooledAt = -Infinity;
  const SNAPSHOT_IDLE_TIMEOUT_MS = 300; // after the quiet interval, not instead of it
  // ~7 ms of parse per 1k nodes: 20k ≈ 140 ms at idle is the most this may cost.
  const SNAPSHOT_MAX_NODES = 20_000;
  // Dense native captures use cooperative XML preparation and a bounded child
  // rasterizer. Chromium's synchronous SVG-image decoder keeps its original cap.
  const SNAPSHOT_MAX_DENSE_NODES = 150_000;
  const snapshotOwner = newId("snapshot");
  let overviewRequest: { bridge: FileBridge; rid: string } | null = null;
  let overviewSerial = 0;
  let overviewFailed = "";
  let snapQuietTimer: ReturnType<typeof setTimeout> | null = null;
  let snapshotDestroyed = false;
  let snapIdle: number | null = null;
  $: {
    void sceneKey; // Changes while snapWanted is already true still invalidate in-flight work.
    if (snapWanted && !Object.keys($modelPreviews).length && paneActive && sceneSvgEl && hostW > 0 && !proxyActive && !sceneHot && !zoomUnsettled) scheduleSnapshot();
    else cancelSnapshot();
  }
  function cancelSnapshot() {
    snapGen++;
    if (snapQuietTimer) clearTimeout(snapQuietTimer);
    snapQuietTimer = null;
    if (snapIdle !== null) {
      if (typeof globalThis.cancelIdleCallback === "function") cancelIdleCallback(snapIdle);
      else clearTimeout(snapIdle);
      snapIdle = null;
    }
    snapScheduled = false;
  }
  function scheduleSnapshot() {
    const quiet = performance.now() - gestureCooledAt < 50 ? SNAPSHOT_QUIET_AFTER_GESTURE_MS : SNAPSHOT_QUIET_MS;
    cancelSnapshot();
    snapQuietTimer = setTimeout(() => {
      snapQuietTimer = null;
      if (snapScheduled) return;
      snapScheduled = true;
      const gen = snapGen;
      const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      const run = () => { snapIdle = null; void takeSnapshot(gen); };
      // The quiet interval already proved the user idle; the timeout only covers
      // Chromium postponing idle periods on a visible window that renders no
      // frames (seen on Wayland and X11 maximized, 2026-09-30): without it the
      // capture ran when the NEXT gesture woke the frame loop, inside it, and
      // was thrown away — the proxy was never ready for that gesture.
      if (ric) snapIdle = ric(run, { timeout: SNAPSHOT_IDLE_TIMEOUT_MS });
      else snapIdle = window.setTimeout(run, 250);
    }, quiet);
  }
  async function takeSnapshot(gen: number) {
    snapScheduled = false;
    if (snapshotDestroyed || !paneActive || gen !== snapGen) return;
    if (!sceneSvgEl || hostW <= 0 || hostH <= 0) return;
    if ($arrangementPreview || Object.keys($modelPreviews).length || sceneHot || zoomUnsettled || proxyActive || gesture || guideDrag || nodeDrag) {
      scheduleSnapshot(); // still moving — try again once quiet
      return;
    }
    const key = sceneKey;
    const v = get(viewport);
    if (v.zoom !== renderZoom) return; // unfolded residual — the fold will re-key and reschedule
    const scene = measureSceneBox();
    if (!scene) return;
    sceneBox = scene;
    const view = { panX: v.panX, panY: v.panY, zoom: v.zoom, hostW, hostH };
    sceneDense = sceneSvgEl.getElementsByTagName("*").length > SNAPSHOT_MAX_NODES;
    const withOverview = sceneDense && !!fileBridge()?.rasterizeScene && overviewFailed !== "unavailable";
    const box = withOverview ? sharpRegion(scene, view) : snapshotRegion(scene, view);
    const dprS = Math.min(2, window.devicePixelRatio || 1);
    const S = box ? snapshotScale(box, renderZoom, dprS) : null;
    // resvg aborts on any layer entirely outside about two canvas sizes of its
    // target. When the whole scene lies within 1.5 region sizes of the sharp
    // box nothing can, and the child renders the sharp plane with the overview
    // off the main thread; otherwise Chromium decodes the selective region.
    const childSharp = withOverview && !!box && S !== null && sharpWanted &&
      scene.bx >= box.bx - 1.5 * box.bw && scene.by >= box.by - 1.5 * box.bh &&
      scene.bx + scene.bw <= box.bx + 2.5 * box.bw && scene.by + scene.bh <= box.by + 2.5 * box.bh;
    if (box && S !== null && sharpWanted && !childSharp) {
      let ser: { svg: string; w: number; h: number } | null = null;
      let Sc: number | null = null;
      try {
        if (withOverview) {
          // Only the displayed artwork this region can show; the overview
          // carries everything else (and the whole of a dense view).
          ser = serializeSceneRegion(sceneSvgEl, box, S, sharpKeeps(box), SNAPSHOT_MAX_NODES);
        } else if (sceneSvgEl.getElementsByTagName("*").length <= SNAPSHOT_MAX_NODES) {
          // ONE serialization and ONE parse of the whole mounted scene; the sharp
          // region is drawn as a crop of it and the coarse backing
          // (the whole scene, ≤1 MP) from all of it — the parse is the cost, not the draw.
          Sc = coarseScale(scene, box, S, dprS);
          ser = serializeSceneSnapshot(sceneSvgEl, Sc === null ? box : scene, S);
        }
      } catch {
        ser = null; // a scene we cannot serialize simply has no sharp plane
      }
      if (ser) {
        const sharp = await rasterizeSharp(gen, key, ser, scene, box, S, Sc, dprS, v.zoom);
        if (gen !== snapGen) return;
        if (sharp) { publishSnapshot(sharp); if (withOverview) patchOverview(sharp); }
      } else if (zoomSnap && !snapshotReusable) {
        revokeSnapshot(zoomSnap); // too dense for a sharp plane now: the overview carries it
        zoomSnap = null;
      }
    }
    if (withOverview && !childSharp && overview && overviewHolds(overview)) return;
    if (withOverview && !proxyActive && gen === snapGen) await takeOverview(scene, childSharp ? { key, box: box!, S: S!, zoom: v.zoom } : null);
  }
  /** World box of everything mounted: the displayed scene (getBBox skips
   *  display:none) plus the frames of parked figures. Parked elements inside
   *  a displayed figure are clipped to its frame, which getBBox already holds. */
  function measureSceneBox(): WorldBox | null {
    const root = sceneSvgEl?.firstElementChild as SVGGraphicsElement | null;
    if (!root || typeof root.getBBox !== "function") return null;
    let b: DOMRect;
    try { b = root.getBBox(); } catch { return null; } // the <g>'s own user space = world units
    const rects: Rect[] = b.width > 0 || b.height > 0 ? [{ x: b.x, y: b.y, w: b.width, h: b.height }] : [];
    for (const f of visibleFigures) if (parkedFigs.has(f.id)) rects.push(chromeRect(f, renderZoom));
    const u = rects.length ? rects.reduce((a, r) => {
      const x = Math.min(a.x, r.x), y = Math.min(a.y, r.y);
      return { x, y, w: Math.max(a.x + a.w, r.x + r.w) - x, h: Math.max(a.y + a.h, r.y + r.h) - y };
    }) : null;
    return u ? { bx: u.x - 4, by: u.y - 4, bw: u.w + 8, bh: u.h + 8 } : null;
  }
  /** With an overview behind it, the sharp region takes in the whole of the
   *  figures in view when that stays within 4× its area, so an edit there can
   *  be patched into the overview from the next sharp capture alone. The
   *  opaque sharp plane must never mask overview art it does not hold: if
   *  unmounted art lies inside, the region shrinks to the mount rect. */
  function sharpRegion(scene: WorldBox, view: { panX: number; panY: number; zoom: number; hostW: number; hostH: number }): WorldBox | null {
    const box = snapshotRegion(scene, view);
    if (!box) return null;
    const seen: Rect = { x: -view.panX / view.zoom, y: -view.panY / view.zoom, w: view.hostW / view.zoom, h: view.hostH / view.zoom };
    let x0 = box.bx, y0 = box.by, x1 = box.bx + box.bw, y1 = box.by + box.bh;
    for (const f of visibleFigures) {
      if (parkedFigs.has(f.id) || !rectsIntersect(figRect(f), seen)) continue;
      // Where it paints now, and where the overview holds it (chrome scales with zoom).
      for (const r of [chromeRect(f, renderZoom), overview?.figs.get(f.id)?.rect]) {
        if (r) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
      }
    }
    if ((x1 - x0) * (y1 - y0) > 4 * box.bw * box.bh) { x0 = box.bx; y0 = box.by; x1 = box.bx + box.bw; y1 = box.by + box.bh; }
    x0 = Math.max(x0, scene.bx); y0 = Math.max(y0, scene.by); x1 = Math.min(x1, scene.bx + scene.bw); y1 = Math.min(y1, scene.by + scene.bh);
    const r: Rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    const missing = canvasFigures.some((f) => rectsIntersect(chromeRect(f, renderZoom), r) && (!mountedFigs.has(f.id) || f.elements.some((e) => {
      if (atlasIsRaster(f.id) || effHidden(e) || mountedEls.get(f.id)?.has(e.id)) return false;
      const a = rotatedAABB(e);
      return rectsIntersect({ x: f.x + a.x, y: f.y + a.y, w: a.w, h: a.h }, r);
    })));
    if (missing) {
      x0 = Math.max(x0, cullRect.x); y0 = Math.max(y0, cullRect.y);
      x1 = Math.min(x1, cullRect.x + cullRect.w); y1 = Math.min(y1, cullRect.y + cullRect.h);
    }
    return x1 > x0 && y1 > y0 ? { bx: x0, by: y0, bw: x1 - x0, bh: y1 - y0 } : null;
  }
  /** Which figures/elements can paint inside `box` (world units, from the model). */
  function sharpKeeps(box: WorldBox) {
    const r: Rect = { x: box.bx, y: box.by, w: box.bw, h: box.bh };
    const figures = new Map(visibleFigures.map((f) => [f.id, f]));
    return (figureId: string, elementId?: string) => {
      const f = figures.get(figureId);
      if (!f) return false;
      if (elementId === undefined) return rectsIntersect(chromeRect(f, renderZoom), r);
      if (atlasIsRaster(f.id)) return true;
      const el = f.elements.find((e) => e.id === elementId);
      if (!el) return true;
      const a = rotatedAABB(el);
      return rectsIntersect({ x: f.x + a.x, y: f.y + a.y, w: a.w, h: a.h }, r);
    };
  }
  /** Decode a serialized region through Chromium's own SVG renderer, once, into
   *  canvases at device resolution. */
  async function rasterizeSharp(gen: number, key: string, ser: { svg: string; w: number; h: number }, scene: WorldBox, box: WorldBox,
    S: number, Sc: number | null, dpr: number, captureZoom: number): Promise<ZoomSnapshot | null> {
    const fontCss = await snapshotFontCss(ser.svg);
    if (gen !== snapGen || key !== sceneKey) return null;
    const svg = fontCss ? ser.svg.replace(">", `><style>${fontCss}</style>`) : ser.svg;
    // The proxy must be a BITMAP, not an SVG image: Chromium draws an SVG-backed
    // <img> as vector content every time its area repaints, and the resting proxy
    // covers the scene — that cost ~20 ms per nudge at 1,600 elements even when
    // the image sat on its own composited layer (2026-09-16). So the image is
    // rasterized ONCE here, at device resolution, into a canvas that is shown
    // as-is: its texture is a plain blit.
    const svgUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const svgImg = new Image();
    svgImg.src = svgUrl;
    let sharpCanvas: HTMLCanvasElement;
    let coarse: ProxyRaster | null = null;
    const sw = Math.max(1, Math.floor(box.bw * S));
    const sh = Math.max(1, Math.floor(box.bh * S));
    try {
      await svgImg.decode();
      if (snapshotDestroyed || gen !== snapGen || key !== sceneKey || sceneHot) { URL.revokeObjectURL(svgUrl); return null; }
      // Intrinsic px of the serialized image per world unit (floored sizes, exact per axis).
      const kx = ser.w / (Sc === null ? box.bw : scene.bw);
      const ky = ser.h / (Sc === null ? box.bh : scene.bh);
      // The canvas IS the proxy bitmap: no toBlob/PNG round trip. toBlob forced
      // a synchronous GPU flush + readback of the SVG raster on the main thread
      // (24 ms for a 0.2 MP canvas, 81 ms for 1 MP here, 2026-09-30); a hosted
      // accelerated canvas is rasterized by the GPU process and composited as a
      // plain texture — still a bitmap, never the SVG-image redraw trap.
      const raster = (sx: number, sy: number, sW: number, sH: number, w: number, h: number) => {
        const canvas = proxyCanvas(w, h, dpr);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("no 2d context");
        // Crop by placing the WHOLE image under the canvas clip: the 9-argument
        // source-rect drawImage is not needed and is no cheaper.
        const fx = canvas.width / sW, fy = canvas.height / sH;
        ctx.drawImage(svgImg, -sx * fx, -sy * fy, ser.w * fx, ser.h * fy);
        return canvas;
      };
      sharpCanvas = Sc === null
        ? raster(0, 0, ser.w, ser.h, ser.w, ser.h)
        : raster((box.bx - scene.bx) * kx, (box.by - scene.by) * ky, box.bw * kx, box.bh * ky, sw, sh);
      if (Sc !== null) {
        const cW = Math.max(1, Math.floor(scene.bw * Sc));
        const cH = Math.max(1, Math.floor(scene.bh * Sc));
        coarse = { canvas: raster(0, 0, ser.w, ser.h, cW, cH), bx: scene.bx, by: scene.by, bw: scene.bw, bh: scene.bh, w: cW, h: cH };
      }
    } catch {
      URL.revokeObjectURL(svgUrl);
      return null;
    }
    URL.revokeObjectURL(svgUrl);
    if (snapshotDestroyed || gen !== snapGen || key !== sceneKey || proxyActive || !paneActive) {
      releaseCanvas(sharpCanvas);
      if (coarse) releaseCanvas(coarse.canvas);
      return null;
    }
    return { sceneKey: key, gen: ++snapSerial, canvas: sharpCanvas, bx: box.bx, by: box.by, bw: box.bw, bh: box.bh, S, captureZoom, w: Sc === null ? ser.w : sw, h: Sc === null ? ser.h : sh, coarse };
  }
  /** A hosted proxy bitmap. A GPU reset loses an accelerated canvas's pixels:
   *  never let a blank bitmap stand in for the scene — drop it (it re-captures once quiet). */
  function proxyCanvas(w: number, h: number, dpr: number): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(h * dpr));
    canvas.style.cssText = `display:block;width:${w}px;height:${h}px`; // block: no line-box baseline offset
    canvas.addEventListener("contextlost", () => {
      if (zoomSnap && (zoomSnap.canvas === canvas || zoomSnap.coarse?.canvas === canvas)) {
        if (proxyActive) endZoomProxy();
        zoomSnap = null;
      }
      if (overview?.raster.canvas === canvas) {
        if (proxyActive && !snapshotReusable) endZoomProxy();
        overview = null;
        overviewRev++;
      }
    });
    return canvas;
  }
  /** Capture the overview: a cooperative walk of the live scene (6 ms slices
   *  that wait out gestures — viewport changes never invalidate it), then the
   *  scene raster child. Only content or mounted-set changes retire it. */
  async function takeOverview(scene: WorldBox, sharp: { key: string; box: WorldBox; S: number; zoom: number } | null) {
    const bridge = fileBridge();
    const svg = sceneSvgEl;
    if (!bridge?.rasterizeScene || !svg || overviewRequest) return;
    const total = svg.getElementsByTagName("*").length;
    if (total > SNAPSHOT_MAX_DENSE_NODES) return;
    const contentKey = sceneContentKey, mounted = mountedGen, global = overviewGlobal, zoom = renderZoom;
    // The child refused this content once already, or is gone for this project.
    if (overviewFailed === `${contentKey}|${mounted}` || overviewFailed === "unavailable") return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    // Behind a child-rendered sharp plane the overview needs only the coarse budget.
    const S = Math.min(SNAPSHOT_MAX_SIDE / (scene.bw * dpr), SNAPSHOT_MAX_SIDE / (scene.bh * dpr),
      Math.sqrt((sharp ? SNAPSHOT_COARSE_PIXELS : SNAPSHOT_MAX_PIXELS) / (scene.bw * scene.bh)) / dpr);
    if (!(S > 0.005)) return;
    const rid = `${snapshotOwner}:${++overviewSerial}`;
    const request = { bridge, rid };
    overviewRequest = request;
    const current = () => overviewRequest === request && !snapshotDestroyed && paneActive && contentKey === sceneContentKey && mounted === mountedGen && svg === sceneSvgEl;
    const quiet = () => new Promise<void>((resolve) => {
      const wait = () => (sceneHot || zoomUnsettled || proxyActive || gesture ? setTimeout(wait, 50) : setTimeout(resolve, 0));
      wait();
    });
    const figs = new Map(overviewFigures.map((f) => [f.id, { key: overviewFigureKey(f), rect: chromeRect(f, zoom) }]));
    let canvas: HTMLCanvasElement | null = null;
    try {
      let supplement: Awaited<ReturnType<typeof import("./interact/sceneCaptureSupplement")["prepareSnapshotSupplement"]>> = null;
      // Slide composition (themes, presentation states) is not modelled by the
      // supplement; there the overview holds the mounted artwork only.
      if (!frame && !presentation) try {
        const { prepareSnapshotSupplement } = await import("./interact/sceneCaptureSupplement");
        if (!current()) return;
        supplement = await prepareSnapshotSupplement({ sceneSvg: svg, figures: visibleFigures, rasterized: new Set(visibleFigures.filter(f => atlasIsRaster(f.id)).map(f => f.id)), assets: get(project).assets,
          assetData: displayAssetData(), manifests: get(plotManifests), baseNodes: total, current });
      } catch { /* a bounded supplement is optional; completeness is checked below */ }
      const ser = await serializeSceneSnapshotCooperative(svg, scene, S, { current, yield: quiet, ...supplement });
      if (!ser || !current()) return;
      const region = { ...scene, width: Math.max(1, Math.floor(ser.w * dpr)), height: Math.max(1, Math.floor(ser.h * dpr)) };
      const sw = sharp ? Math.max(1, Math.floor(sharp.box.bw * sharp.S)) : 0, sh = sharp ? Math.max(1, Math.floor(sharp.box.bh * sharp.S)) : 0;
      const regions = sharp ? [{ ...sharp.box, width: Math.max(1, Math.floor(sw * dpr)), height: Math.max(1, Math.floor(sh * dpr)) }, region] : [region];
      const reply = await bridge.rasterizeScene({ rid, svg: ser.svg, regions });
      if (!current()) return;
      const raster = reply.rasters?.[regions.length - 1];
      if (sharp && reply.rasters?.length === 2 && sharp.key === sceneKey && !proxyActive) {
        const plane = reply.rasters[0], image = await createImageBitmap(new Blob([new Uint8Array(plane.bytes).buffer], { type: "image/png" }));
        try {
          if (current() && sharp.key === sceneKey && !proxyActive && image.width === regions[0].width && image.height === regions[0].height) {
            const sharpCanvas = proxyCanvas(sw, sh, dpr);
            sharpCanvas.getContext("2d")?.drawImage(image, 0, 0);
            publishSnapshot({ sceneKey: sharp.key, gen: ++snapSerial, canvas: sharpCanvas, ...sharp.box, S: sharp.S, captureZoom: sharp.zoom, w: sw, h: sh, coarse: null });
          }
        } finally { image.close(); }
      }
      if (!raster || raster.width !== region.width || raster.height !== region.height) {
        if (!reply.cancelled) overviewFailed = /unavailable/i.test(reply.error ?? "") ? "unavailable" : `${contentKey}|${mounted}`;
        return;
      }
      const image = await createImageBitmap(new Blob([new Uint8Array(raster.bytes).buffer], { type: "image/png" }));
      try {
        if (!current() || image.width !== region.width || image.height !== region.height) return;
        canvas = proxyCanvas(ser.w, ser.h, dpr);
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(image, 0, 0);
      } finally { image.close(); }
      const extra = supplement?.capturedExtraIDs;
      const complete = overviewFigures.every((f) => {
        const ids = mountedEls.get(f.id), more = extra?.get(f.id);
        return visibleFigures.includes(f) && (atlasIsRaster(f.id) || f.elements.every((e) => effectiveHidden(f, e) || !!ids?.has(e.id) || !!more?.has(e.id)));
      });
      const previous = overview;
      overview = { raster: { canvas, ...scene, w: ser.w, h: ser.h }, global, figs, complete };
      overviewRev++;
      canvas = null; // owned by the overview now
      proxyMatte = hostEl ? snapshotMatte(hostEl) : null;
      if (previous) releaseCanvas(previous.raster.canvas);
    } catch {
      // A failed/retired child never hides the live scene or publishes partial coverage.
    } finally {
      if (canvas) releaseCanvas(canvas);
      if (overviewRequest === request) overviewRequest = null;
    }
  }
  function cancelOverview() {
    const request = overviewRequest;
    if (!request) return;
    overviewRequest = null;
    void request.bridge.cancelSceneRaster?.(request.rid).catch(() => {});
  }
  // Content or mounted-set changes retire an overview in flight (viewport
  // changes do not: it is drawn in world units of the whole scene).
  $: (void sceneContentKey, void mountedGen, cancelOverview());
  $: if ((void $projectDir, void $embeddedProjectRoot, true)) overviewFailed = ""; // a new project gets a new raster service
  function publishSnapshot(next: ZoomSnapshot) {
    const previous = zoomSnap;
    proxyMatte = hostEl ? snapshotMatte(hostEl) : null;
    sharpMeta = { snap: next, contentKey: sceneContentKey, shown: shownNow() };
    zoomSnap = next;
    if (previous) revokeSnapshot(previous);
  }
  /** Free a proxy canvas's backing store now rather than at GC. */
  function releaseCanvas(c: HTMLCanvasElement) {
    c.width = 0;
    c.height = 0;
  }
  function revokeSnapshot(z: ZoomSnapshot) {
    releaseCanvas(z.canvas);
    if (z.coarse) releaseCanvas(z.coarse.canvas);
  }
  onDestroy(() => {
    cancelOverview();
    if (overview) releaseCanvas(overview.raster.canvas);
    overview = null;
  });
  /** Host a proxy canvas inside its positioned wrapper (swapped when the snapshot is retaken). */
  function hostCanvas(node: HTMLElement, value: { canvas: HTMLCanvasElement; filter: string | null }) {
    const apply = (next: typeof value) => {
      next.canvas.style.filter = next.filter ?? "";
      if (node.firstChild !== next.canvas) node.replaceChildren(next.canvas);
    };
    apply(value);
    return { update: apply };
  }
  let sharpShown = false; // the sharp plane carries this burst (else the backing alone does)
  function beginZoomProxy() {
    if (proxyActive || Object.keys($modelPreviews).length) return;
    if (!planesCover({ ...$viewport, hostW, hostH })) return;
    // Keep the dense live display unchanged; opaque mattes avoid both its
    // handoff repaint and alpha/seam duplication between the two proxy planes.
    proxyMatte = hostEl ? snapshotMatte(hostEl) : null;
    if (proxyMatte === null) return;
    proxyActive = true;
    sharpShown = snapshotReusable && !!zoomSnap;
    // Place it for THIS viewport before it shows (its rest transform is stale by design), then promote.
    if (sharpShown && zoomSnap) {
      proxyDriveRef?.set(zoomProxyTransform(zoomSnap, $viewport.panX, $viewport.panY, $viewport.zoom));
      proxyDriveRef?.hot();
    }
    if (backing) {
      coarseDriveRef?.set(zoomProxyTransform(backing, $viewport.panX, $viewport.panY, $viewport.zoom));
      coarseDriveRef?.hot();
    }
  }
  // Bounds/content may change DURING a burst too (zoom out, pan, Undo, a
  // source refresh, slide navigation). Never hide fresh content behind a
  // stale or cropped image. Abort in the same flush as the new viewport.
  $: if (proxyActive && Object.keys($modelPreviews).length) endZoomProxy();
  $: if (proxyActive && sharpShown && !snapshotReusable) sharpShown = false; // a stale sharp plane never shows
  $: if (proxyActive && (!paneActive || (void snapshotReusable, void backing, !planesCover({ ...$viewport, hostW, hostH })))) endZoomProxy();
  function endZoomProxy() {
    if (!proxyActive) return;
    // Demote the scene BEFORE the fold's repaint: a non-animating layer waits
    // for its tiles, so the frame that brings the live scene back is complete.
    coolLiveScene();
    proxyDriveRef?.cool();
    coarseDriveRef?.cool();
    proxyActive = false;
  }
  function coolLiveScene() {
    sceneDriveRef?.cool();
    sceneHot = false;
    gestureCooledAt = performance.now();
    if (sceneCoolTimer) clearTimeout(sceneCoolTimer);
    sceneCoolTimer = null;
  }
  // The frozen scene catches up the moment the proxy retreats (same flush as the fold).
  let scenePending: string | null = null;
  $: if (!proxyActive && scenePending !== null && sceneDriveRef) {
    sceneDriveRef.set(scenePending);
    scenePending = null;
  }
  $: proxyTransform = zoomSnap ? zoomProxyTransform(zoomSnap, $viewport.panX, $viewport.panY, $viewport.zoom) : "";
  $: coarseTransform = backing ? zoomProxyTransform(backing, $viewport.panX, $viewport.panY, $viewport.zoom) : "";
  let proxyDriveRef: TransformDrive | null = null;
  let coarseDriveRef: TransformDrive | null = null;
  // The coarse backing rides the same live-only drive as the sharp image.
  function coarseDrive(node: HTMLElement, transform: string) {
    const d = createTransformDrive(node);
    d.set(transform);
    coarseDriveRef = d;
    if (proxyActive) d.hot();
    return {
      update(t: string) {
        if (proxyActive) d.set(t);
      },
      destroy() {
        d.destroy();
        if (coarseDriveRef === d) coarseDriveRef = null;
      },
    };
  }
  function proxyDrive(node: HTMLElement, transform: string) {
    const d = createTransformDrive(node);
    d.set(transform);
    proxyDriveRef = d;
    if (proxyActive) d.hot();
    return {
      update(t: string) {
        // Only while it carries the gesture: at rest the proxy is invisible, and a
        // transform write per pan tick on its promoted layer would re-layerize the
        // page every frame — exactly what the scene drive exists to avoid.
        if (proxyActive) d.set(t);
      },
      destroy() {
        d.destroy();
        if (proxyDriveRef === d) proxyDriveRef = null;
      },
    };
  }
  onDestroy(() => {
    snapshotDestroyed = true;
    cancelSnapshot();
    if (zoomSnap) revokeSnapshot(zoomSnap);
  });
  $: if ($viewport.zoom !== renderZoom) scheduleZoomFold();
  // Gesture starts promote in the same event turn their pointerdown runs
  // (Svelte flushes this before the frame paints); guide/node drags reassign
  // per-move, which just refreshes the cool timer.
  $: if (gesture !== null || guideDrag !== null || nodeDrag !== null) keepSceneHot();

  // --- pan / zoom ---
  function onWheel(e: WheelEvent) {
    e.preventDefault();
    if (ink.stroke) return;
    if ($alignArrange?.dragging) return;
    finishModelOrbit();
    keepSceneHot(); // promote in the same event turn the pan/zoom burst starts
    const r = hostEl.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    if (e.ctrlKey || e.metaKey) {
      const factor = Math.exp(-e.deltaY * 0.0015);
      const next = clampZoom($viewport.zoom * factor);
      const wx = (px - $viewport.panX) / $viewport.zoom;
      const wy = (py - $viewport.panY) / $viewport.zoom;
      viewport.set({ zoom: next, panX: px - wx * next, panY: py - wy * next });
    } else {
      // Shift+wheel = horizontal pan (some setups don't auto-map it to deltaX).
      let dx = e.deltaX;
      let dy = e.deltaY;
      if (e.shiftKey && dx === 0) {
        dx = dy;
        dy = 0;
      }
      viewport.update((v) => ({ ...v, panX: v.panX - dx, panY: v.panY - dy }));
    }
  }

  function startPanIfNeeded(e: PointerEvent): boolean {
    if (ink.stroke) { e.stopPropagation(); return true; }
    if ($alignArrange?.dragging) { e.preventDefault(); return true; }
    if (e.button === 1 || (spaceDown && e.button === 0) || $activeTool === "hand") {
      gesture = { kind: "pan", sx: e.clientX, sy: e.clientY, panX: $viewport.panX, panY: $viewport.panY };
      hostEl.setPointerCapture(e.pointerId);
      e.preventDefault();
      return true;
    }
    return false;
  }

  const pointInBox = (p: { x: number; y: number }, b: Rect | null) => !!b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

  /** The bounding-box grab (2026-10-21, Figma): a primary, unmodified (Alt
   *  allowed) press with the Select tool that landed on a background while the
   *  ACTIVE figure has a movable selection whose box contains the point. Starts
   *  the ordinary move gesture for that selection and reports true. */
  function selectionBoxGrab(e: PointerEvent, fig: Figure, lp: { x: number; y: number }): boolean {
    // Shift is allowed: inside the box it is the axis-locked move it already is
    // on the stroke (one object, one meaning); a Shift-click there is a no-op.
    if (e.button !== 0 || e.ctrlKey || e.metaKey) return false;
    if ($activeTool !== "select" && $activeTool !== "scale") return false;
    if (fig.id !== $activeFigureId || !overlayBox || selLocked || editPathId || editingId || presentation?.picking) return false;
    if (selLine) return false; // a single line shows endpoint handles and no box — nothing to grab by
    const b = overlayBox;
    if (lp.x < b.x || lp.x > b.x + b.w || lp.y < b.y || lp.y > b.y + b.h) return false;
    if (!selectedEls(fig).length) return false;
    partHover = null;
    beginMove(e, fig);
    return true;
  }

  function onCanvasDown(e: PointerEvent) {
    lastDownEl = null; // background pointerdown — no element under a dblclick
    pressTone = "dark"; // the canvas itself
    if (startPanIfNeeded(e)) return;
    // The selection's box can reach past its figure's frame (an element half
    // outside it): a press there lands on the canvas, and is still a grab.
    if (af && !editPathId && selectionBoxGrab(e, af, localPoint(e.clientX, e.clientY, af))) return;
    if (editPathId) {
      // pen sub-mode with a live draft: an off-canvas click cancels the draft
      // but stays in the mode; otherwise leave node-edit as before.
      if (editMode === "pen" && penNodes.length) {
        resetPenState();
        return;
      }
      exitNodeEdit(); // click on empty canvas leaves node-edit
    }
    // Outside every frame, a press is still a marquee (handles and selections
    // can overhang a frame); a plain click there deselects as before.
    if (af && e.button === 0 && ($activeTool === "select" || $activeTool === "scale")) {
      figureSelection.set(new Set());
      onFigureDown(e, af);
      if (gesture?.kind === "marquee") gesture.outside = clientToWorld(e.clientX, e.clientY);
    } else if ($activeTool === "select") clearSelection();
  }

  function retargetOutsideMarquee(g: Extract<Gesture, { kind: "marquee" }>, at: { x: number; y: number }) {
    const o = g.outside!, box = { x: Math.min(o.x, at.x), y: Math.min(o.y, at.y), w: Math.abs(at.x - o.x), h: Math.abs(at.y - o.y) };
    let best: Figure | null = null, most = 0;
    for (const f of visibleFigures) {
      const w = Math.min(box.x + box.w, f.x + f.width) - Math.max(box.x, f.x), h = Math.min(box.y + box.h, f.y + f.height) - Math.max(box.y, f.y);
      if (w > 0 && h > 0 && w * h > most) { most = w * h; best = f; }
    }
    if (!best || best.id === g.figId) return;
    g.figId = best.id;
    g.x0 = o.x - best.x;
    g.y0 = o.y - best.y;
    g.add = new Set(); // a Shift-marquee's earlier picks belong to the other frame
    gestureFig = best;
    lastMarqueeKey = "\0";
    activeFigureId.set(best.id);
  }

  // New figure: the frame it would create, under the pointer (nearest free spot).
  let placementPointer: { x: number; y: number } | null = null;
  $: if (!$figurePlacement) placementPointer = null;
  $: placementGhost = (() => {
    const pt = placementPointer, v = $viewport;
    if (!$figurePlacement || !pt || !hostEl || frame) return null;
    const r = hostEl.getBoundingClientRect();
    const pos = ops.nearestFigurePosition(canvasFigures, { x: (pt.x - r.left - v.panX) / v.zoom, y: (pt.y - r.top - v.panY) / v.zoom });
    return { x: v.panX + pos.x * v.zoom, y: v.panY + pos.y * v.zoom, w: ops.BLANK_FIGURE.width * v.zoom, h: ops.BLANK_FIGURE.height * v.zoom };
  })();

  function placeFigure(e: PointerEvent) {
    const request = $figurePlacement;
    if (!request || frame || !paneActive || $storeTenantState !== "figure" || e.button !== 0 || spaceDown || $activeTool === "hand") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const at = clientToWorld(e.clientX, e.clientY);
    if (!$project.canvases.some(c => c.id === request.canvasId)) { figurePlacement.set(null); return; }
    const pos = ops.nearestFigurePosition($project.figures.filter(f => f.canvasId === request.canvasId), at);
    ensureCommitted();
    let id = "";
    mutate(p => { id = ops.createFigure(p, { canvasId: request.canvasId, ...pos }).id; });
    finishGesture(checkpoint);
    resetGestureTransients();
    activeCanvasId.set(request.canvasId);
    activeFigureId.set(id);
    clearSelection();
    selectFrame(id);
    figurePlacement.set(null);
  }

  function onFigureDown(e: PointerEvent, fig: Figure) {
    lastDownEl = null; // figure-background pointerdown (also the locked/tool fallthrough)
    pressTone = figureTone(fig);
    if (startPanIfNeeded(e)) return;
    if (pencilActive) { startStroke(e, fig); return; }
    if (e.button === 0 && atlasIsPicture(fig.id) && ($activeTool === 'select' || $activeTool === 'scale')) {
      const hit = hitElementAt(fig, localPoint(e.clientX, e.clientY, fig), { selection: $selection, enteredGroupId: $enteredGroupId,
        plotBounds: el => { const cached = atlasPlotBounds.get(el.id); return cached?.source === JSON.stringify(el) ? cached.bounds : undefined; } });
      hoverFrameId = null;
      const at = localPoint(e.clientX, e.clientY, fig);
      atlasPress = { figId: fig.id, x: at.x, y: at.y, id: hit?.element.id ?? null };
      if (hit) { onElementDown(e, hit.element, fig, true); return; }
    }
    // Node-edit sub-modes intercept figure clicks: pen places/connects draft
    // points; delete de-escalates back to edit on a background click. Plain
    // edit mode exits as before (unless the pen TOOL is active — then it's
    // placing/closing nodes below).
    if (editPathId && $activeTool !== "pen") {
      if (editMode === "pen") {
        e.stopPropagation();
        activeFigureId.set(fig.id);
        placePenPoint(e, fig, localPoint(e.clientX, e.clientY, fig));
        return;
      }
      if (editMode === "delete") {
        e.stopPropagation();
        setEditMode("edit");
        return;
      }
      exitNodeEdit();
    }
    e.stopPropagation();
    const lp = localPoint(e.clientX, e.clientY, fig);
    // Figma: once something is selected, its bounding box is the grab area. A
    // primary press that hit NOTHING (it reached this background) but lies
    // inside the selection's box moves the selection — a hollow ellipse, an
    // open path, a line, a text's gaps all become draggable from their box —
    // and a plain click there keeps the selection (the move gesture ends with
    // no drag and no toggle). A press that hits an element goes to
    // onElementDown, which applies the same rule to objects BENEATH the
    // selection. Ctrl keeps today's routes (deep select, part marquee); Shift is
    // the axis-locked move; Alt duplicates on drag, as beginMove already does.
    if (selectionBoxGrab(e, fig, lp)) return;
    activeFigureId.set(fig.id);
    selectedFrameId.set(null);
    partHover = null;

    if ($activeTool === "select" || $activeTool === "scale") {
      // P7: deselect on pointerdown (Figma), but DON'T exit the entered-group
      // scope yet — a marquee drag started on the figure background must keep
      // selecting within the scope; only a plain background CLICK (no drag)
      // exits it entirely (the marquee branch of onPointerUp).
      if (!e.shiftKey) {
        selection.set(new Set());
        partSelection.set(null);
      }
      gesture = { kind: "marquee", figId: fig.id, x0: lp.x, y0: lp.y, add: new Set(e.shiftKey ? $selection : []), bgClick: !e.shiftKey };
      gestureFig = fig;
      marquee = { x: lp.x, y: lp.y, w: 0, h: 0 };
      lastMarqueeKey = "\0"; // force the first hit-set of this marquee to apply
      hostEl.setPointerCapture(e.pointerId);
    } else if ($activeTool === "text") {
      // Click OR drag: decided on pointer-up (finishTextBox). A click makes the
      // hugging label as before; a drag draws a paragraph box that wraps at the
      // dragged width — the one way to author a wrap width up front, which is
      // what justification and vertical alignment act on.
      gesture = { kind: "textbox", figId: fig.id, x0: lp.x, y0: lp.y };
      gestureFig = fig;
      textBox = null;
      hostEl.setPointerCapture(e.pointerId);
    } else if (["rect", "ellipse", "line", "arrow"].includes($activeTool)) {
      gesture = { kind: "draw", figId: fig.id, x0: lp.x, y0: lp.y };
      gestureFig = fig;
      preview = createDrawElement($activeTool, lp, lp, get(drawStyle));
      hostEl.setPointerCapture(e.pointerId);
    } else if ($activeTool === "pen") {
      placePenPoint(e, fig, lp);
    }
  }

  // One pen placement body for the TOOL and the path-edit pen SUB-MODE. Runs
  // the same assist as the pointermove preview (close / anchors / grid /
  // shift-45 / align / equal-length) so the click lands exactly where the
  // preview showed. A click inside the close radius of the first draft node
  // closes; in the sub-mode, endpoint-anchor clicks seed/join the edited path.
  function placePenPoint(e: PointerEvent, fig: Figure, lp: { x: number; y: number }) {
    // The second pointerdown belongs to finish, not another authored node.
    if (e.detail > 1 && penNodes.length >= 2) return;
    const sub = !!editPathId && editMode === "pen";
    const assist = penSnap(penNodes, lp, penOpts(e.shiftKey, e.altKey));
    if (assist.close && penFigId === fig.id) {
      sub ? finishPenDraft("self") : finishPen(true);
      return;
    }
    if (sub && assist.anchor && assist.anchor.role !== "mid") {
      const end = assist.anchor.role === "endpoint-start" ? "start" : "end";
      if (!penNodes.length) {
        // Seed the draft ON the endpoint — finishing merges into the path.
        penSeed = { end };
        penFigId = fig.id;
        penNodes = [{ x: assist.pt.x, y: assist.pt.y, type: "corner" }];
        penDrag = { i: 0 };
        penSnapRes = null;
        hostEl.setPointerCapture(e.pointerId);
        return;
      }
      if (penFigId === fig.id) {
        // A draft in flight landing on an endpoint: append the landing node
        // and merge (seeded → join/close; free → reverse-attach).
        penNodes = [...penNodes, { x: assist.pt.x, y: assist.pt.y, type: "corner" }];
        finishPenDraft(end);
      }
      return;
    }
    if (penNodes.length === 0) penFigId = fig.id;
    if (penFigId === fig.id) {
      penNodes = [...penNodes, { x: assist.pt.x, y: assist.pt.y, type: "corner" }];
      penDrag = { i: penNodes.length - 1 }; // a drag now pulls out handles
      penSnapRes = null; // guides hide while handles are being pulled
      hostEl.setPointerCapture(e.pointerId);
    }
  }

  // ONE options builder for EVERY penSnap call — preview (pointermove,
  // shift/alt re-snap) and placement (pointerdown) must see identical assists
  // or the click lands somewhere the preview never showed (the penSnap rule).
  function penOpts(shift: boolean, alt: boolean) {
    const s = $settings;
    const sub = !!editPathId && editMode === "pen";
    return {
      zoom: $viewport.zoom,
      shift,
      disable: alt,
      // Owner spec: a VISIBLE grid restricts pen nodes to its vertices.
      grid: s.showGrid && s.gridSize > 0 ? s.gridSize : undefined,
      // Path-edit pen sub-mode: the edited path's nodes are connect targets;
      // a SEEDED draft never self-closes (a loop onto the seed = a branch).
      anchors: sub ? penAnchorsForEdit() : undefined,
      noClose: sub && !!penSeed ? true : undefined,
    };
  }

  // Connectable nodes of the edited path in FIGURE-local coords (the pen draft
  // space). Endpoint roles exist only on open paths; while a draft is seeded,
  // its own seed endpoint demotes to "mid" (clicking it again is just a
  // coincident point — never a merge target, never a close).
  function penAnchorsForEdit(): PenAnchor[] {
    if (!editInfo) return [];
    const el = editInfo.el;
    const N = editNodes.length;
    const out: PenAnchor[] = [];
    for (let i = 0; i < N; i++) {
      const p = elMapPoint(el, editNodes[i]);
      let role: PenAnchor["role"] = "mid";
      if (!editClosed && i === 0 && penSeed?.end !== "start") role = "endpoint-start";
      else if (!editClosed && i === N - 1 && penSeed?.end !== "end") role = "endpoint-end";
      out.push({ pt: p, role, i });
    }
    return out;
  }

  function resetPenState() {
    penNodes = [];
    penFigId = null;
    penCursor = null;
    penDrag = null;
    penRaw = null;
    penSnapRes = null;
    penSeed = null;
  }

  function setEditMode(m: PathEditMode) {
    if (editMode === "pen" && m !== "pen" && penNodes.length) resetPenState();
    editMode = m;
  }

  function finishPen(close: boolean, returnToSelect = true) {
    const figId = penFigId;
    if (penNodes.length >= 2 && figId) {
      const s = get(drawStyle);
      const nodes = penNodes.map(cloneNode);
      let created: string | null = null;
      beginGesture();
      mutate((p) => {
        created = ops.addPath(p, figId, {
          nodes,
          closed: close,
          // an open squiggle shouldn't be filled (it would fill the implied chord)
          fill: close ? s.fill : "none",
          stroke: s.stroke,
          strokeWidth: s.strokeWidth,
        });
      });
      if (created) selectOnly(created);
      if (returnToSelect) activeTool.set("select");
    }
    resetPenState();
  }

  // Draft (figure-local) → the edited element's local space, handles included.
  // Rigid maps (rotation/flip) make per-point unmapping exact; handle offsets
  // unmap through their absolute positions.
  function draftToElementLocal(el: Element): VectorNode[] {
    return penNodes.map((n) => {
      const base = elUnmapPoint(el, { x: n.x, y: n.y });
      const h = (hh?: { dx: number; dy: number }) => {
        if (!hh) return undefined;
        const abs = elUnmapPoint(el, { x: n.x + hh.dx, y: n.y + hh.dy });
        return { dx: abs.x - base.x, dy: abs.y - base.y };
      };
      return { x: base.x, y: base.y, type: n.type, hIn: h(n.hIn), hOut: h(n.hOut) };
    });
  }

  // Finish a pen SUB-MODE draft. `landing`: "start"/"end" = the draft's last
  // node sits on that endpoint of the base (merge; seeded drafts close the
  // path); "self" = free-draft self-close → a standalone CLOSED element;
  // null = plain finish (seeded → extend-merge; free → standalone open
  // element). One gesture per finished draft; stays in node-edit + pen mode.
  function finishPenDraft(landing: "start" | "end" | "self" | null) {
    const info = editInfo;
    const id = editPathId;
    if (!info || !id) {
      resetPenState();
      return;
    }
    if (landing === "self" || (!penSeed && landing == null)) {
      // standalone element in the draft's figure (same as the tool's finish)
      if (penNodes.length >= 2 && penFigId) {
        const s = get(drawStyle);
        const close = landing === "self";
        const nodes = penNodes.map(cloneNode);
        const figId = penFigId;
        beginGesture();
        mutate((p) => {
          ops.addPath(p, figId, { nodes, closed: close, fill: close ? s.fill : "none", stroke: s.stroke, strokeWidth: s.strokeWidth });
        });
      }
      resetPenState();
      return;
    }
    if (penNodes.length >= 2) {
      const draftLocal = draftToElementLocal(info.el);
      const base = editNodes.map(cloneNode);
      const merged = penSeed
        ? // seeded: draft flows out of penSeed.end; a landing means it came
          // back around onto the OTHER endpoint → the path closes.
          mergeNodeChains(base, draftLocal, penSeed.end, landing != null)
        : // free draft that LANDED on an endpoint: reverse it so it starts
          // there, then attach (stays open).
          mergeNodeChains(base, reverseNodes(draftLocal), landing as "start" | "end", false);
      const figId = info.fig.id;
      beginGesture();
      mutateFigure(figId, (p) => ops.updatePath(p, id, { nodes: merged.nodes, closed: merged.closed }));
    }
    resetPenState();
  }

  // --- node editing (double-click / Enter on a selected path) ---
  function enterNodeEdit(id: string) {
    const found = findElement($project, id);
    if (!found || found.element.type !== "path" || effLocked(found.element) || effHidden(found.element)) return;
    const el = found.element;
    activeFigureId.set(found.figure.id);
    selectOnly(id);
    editPathId = id;
    editClosed = el.closed;
    editMode = "edit";
    penSeed = null;
    // Adopt legacy d-only paths into nodes so ANY path becomes editable.
    const src = el.nodes && el.nodes.length ? el.nodes : pathToNodes(el.d);
    editNodes = src.map(cloneNode);
    editSel = new Set();
    nodeDrag = null;
    nodeEditId.set(id);
  }
  function exitNodeEdit() {
    const hadDraft = editMode === "pen" && penNodes.length > 0;
    editPathId = null;
    editNodes = [];
    editSel = new Set();
    nodeDrag = null;
    editMode = "edit";
    if (hadDraft) resetPenState();
    penSeed = null;
    nodeEditId.set(null);
  }

  // Write the working nodes back through ops.updatePath (refit → normalize +
  // bbox + d), then reload the normalized nodes so the overlay stays in sync.
  // Assumes a gesture is already open (single undo entry for the whole edit).
  function commitNodes() {
    const id = editPathId;
    if (!id) return;
    const nodes = editNodes.map(cloneNode);
    const figId = findElement($project, id)?.figure.id;
    const apply = (p: Project) => ops.updatePath(p, id, { nodes, closed: editClosed });
    figId ? mutateFigure(figId, apply) : mutate(apply);
    const f = findElement($project, id);
    if (f && f.element.type === "path" && f.element.nodes) editNodes = f.element.nodes.map(cloneNode);
  }

  // Keep the working node list in sync if the model path changes underneath us
  // while node-edit is open and idle — an undo/redo, or a bridge/AI edit. If the
  // path is gone (undo of its creation), leave the mode.
  function resyncEditNodes() {
    if (!editPathId || nodeDrag) return;
    const f = findElement($project, editPathId);
    if (!f || f.element.type !== "path") {
      exitNodeEdit();
      return;
    }
    const el = f.element;
    // pathD, NOT nodesToPath: el.d embeds cornerRadius fillets — a sharp-nodes
    // compare would read every commit of a rounded path as an external edit.
    if (el.d !== pathD(editNodes, editClosed, el.cornerRadius)) {
      // The model changed underneath (undo via chrome, a bridge/AI edit, or
      // our own just-finished merge): a live pen draft would now be anchored
      // to stale geometry — cancel it (finishPenDraft resets before the flush,
      // so this only fires for genuinely external changes).
      if (editMode === "pen" && penNodes.length) resetPenState();
      editClosed = el.closed;
      editNodes = (el.nodes && el.nodes.length ? el.nodes : pathToNodes(el.d)).map(cloneNode);
      editSel = new Set([...editSel].filter((i) => i < editNodes.length));
    }
  }
  $: void $project, editPathId, nodeDrag, resyncEditNodes();

  // ---------------------------------------------------------------------
  // Rotation/flip-aware mapping between a path element's LOCAL space and
  // FIGURE space (Element.svelte's buildTransform: flip about the bbox centre
  // first, then rotate about it). Every node-edit overlay position and every
  // pointer→node conversion must round trip through these — translate+scale
  // alone leaves markers/hits at the UNROTATED pose while the element renders
  // rotated (the "stuck on the original shape" bug).
  // ---------------------------------------------------------------------
  function elMapPoint(el: Element, p: { x: number; y: number }): { x: number; y: number } {
    const b = elementBBox(el);
    const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    let q = { x: el.x + p.x, y: el.y + p.y };
    const sx = el.flipX ? -1 : 1;
    const sy = el.flipY ? -1 : 1;
    if (sx !== 1 || sy !== 1) q = { x: c.x + (q.x - c.x) * sx, y: c.y + (q.y - c.y) * sy };
    return el.rotation ? rotatePoint(q, c, el.rotation) : q;
  }
  function elUnmapPoint(el: Element, q: { x: number; y: number }): { x: number; y: number } {
    const b = elementBBox(el);
    const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    let p = el.rotation ? rotatePoint(q, c, -el.rotation) : { x: q.x, y: q.y };
    const sx = el.flipX ? -1 : 1;
    const sy = el.flipY ? -1 : 1;
    if (sx !== 1 || sy !== 1) p = { x: c.x + (p.x - c.x) * sx, y: c.y + (p.y - c.y) * sy };
    return { x: p.x - el.x, y: p.y - el.y };
  }
  /** SVG transform string: element-LOCAL coords → screen, incl. rotation/flip.
   *  `vp` passed explicitly so reactive callers keep their $viewport dep visible. */
  function elOverlayTransform(vp: { panX: number; panY: number; zoom: number }, figXY: { x: number; y: number }, el: Element): string {
    const parts = [`translate(${vp.panX + figXY.x * vp.zoom} ${vp.panY + figXY.y * vp.zoom}) scale(${vp.zoom})`];
    const sx = el.flipX ? -1 : 1;
    const sy = el.flipY ? -1 : 1;
    if (el.rotation || sx !== 1 || sy !== 1) {
      const b = elementBBox(el);
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      if (el.rotation) parts.push(`rotate(${el.rotation} ${cx} ${cy})`);
      if (sx !== 1 || sy !== 1) parts.push(`translate(${cx} ${cy}) scale(${sx} ${sy}) translate(${-cx} ${-cy})`);
    }
    parts.push(`translate(${el.x} ${el.y})`);
    return parts.join(" ");
  }

  function onNodeDown(e: PointerEvent, i: number, kind: "node" | "in" | "out") {
    e.stopPropagation();
    if (startPanIfNeeded(e)) return;
    // DELETE sub-mode: clicking a node removes it (one gesture per click).
    if (editMode === "delete") {
      if (kind === "node") deleteNodesByIndex(new Set([i]));
      return;
    }
    if (editMode === "pen") return; // markers are passive in pen mode
    const found = findElement($project, editPathId ?? "");
    if (!found || found.element.type !== "path" || effLocked(found.element) || effHidden(found.element)) return;
    // Plain click on an unselected node selects it now (the drag target set is
    // decided at grab). Shift-click's TOGGLE is deferred to pointer-up-without-
    // drag (finishNodeDrag) — shift held during a real drag means axis-
    // constrain, and the 2px `started` threshold discriminates the two.
    if (kind === "node" && !e.shiftKey && !editSel.has(i)) editSel = new Set([i]);
    nodeDrag = {
      kind,
      i,
      started: false,
      alt: e.altKey,
      shiftToggle: kind === "node" && e.shiftKey,
      axes: kind === "node" ? nodeMoveAxes(editNodes, editClosed, i) : [],
      axis: null,
      sx: 0,
      sy: 0,
      orig: editNodes.map(cloneNode),
    };
    // record element-local grab point. NOTE: don't capture the pointer yet —
    // capturing here would retarget a no-drag dblclick to the host (where
    // onDblClick is suppressed in node-edit), breaking corner↔smooth toggle.
    // Capture is taken on the first real move in onNodeDrag instead.
    const lp = localPoint(e.clientX, e.clientY, found.figure);
    const g = elUnmapPoint(found.element, lp);
    nodeDrag.sx = g.x;
    nodeDrag.sy = g.y;
  }

  function onNodeDrag(e: PointerEvent) {
    const nd = nodeDrag;
    if (!nd || !editPathId) return;
    const found = findElement($project, editPathId);
    if (!found || found.element.type !== "path" || effLocked(found.element) || effHidden(found.element)) return;
    const el = found.element;
    const lp = localPoint(e.clientX, e.clientY, found.figure);
    // element-local incl. rotation/flip (el.x/y stays fixed until commit)
    const { x: ex, y: ey } = elUnmapPoint(el, lp);
    if (!nd.started) {
      // ignore sub-pixel jitter so a plain click stays a click (selection only)
      if (Math.hypot(ex - nd.sx, ey - nd.sy) < 2 / $viewport.zoom) return;
      nd.started = true;
      try {
        hostEl.setPointerCapture(e.pointerId); // now that it's a real drag
      } catch {}
      checkpoint = beginGesture();
    }
    if (nd.kind === "node") {
      let dx = ex - nd.sx;
      let dy = ey - nd.sy;
      // Shift: constrain the move to the closest of H / V / the flanking
      // segment directions (axes captured at grab from the ORIGINAL geometry).
      if (e.shiftKey && nd.axes.length) {
        const c = constrainDelta(dx, dy, nd.axes);
        dx = c.dx;
        dy = c.dy;
        nd.axis = c.axis;
      } else nd.axis = null;
      const targets = editSel.has(nd.i) && editSel.size ? [...editSel] : [nd.i];
      for (const ti of targets) {
        editNodes[ti].x = nd.orig[ti].x + dx;
        editNodes[ti].y = nd.orig[ti].y + dy;
      }
    } else {
      const n = editNodes[nd.i];
      let hdx = ex - n.x;
      let hdy = ey - n.y;
      if (e.shiftKey) ({ dx: hdx, dy: hdy } = constrain45(hdx, hdy));
      const breakSym = e.altKey || nd.alt;
      if (nd.kind === "out") {
        n.hOut = { dx: hdx, dy: hdy };
        if (breakSym) n.type = "corner";
        else if (n.type === "smooth") n.hIn = { dx: -hdx, dy: -hdy };
      } else {
        n.hIn = { dx: hdx, dy: hdy };
        if (breakSym) n.type = "corner";
        else if (n.type === "smooth") n.hOut = { dx: -hdx, dy: -hdy };
      }
    }
    editNodes = editNodes;
    // WS-1 Fix 2: the live path renders as a TRANSIENT preview from editNodes
    // (nodeDragLive swaps into the element's scene slot + the overlay outline)
    // — no per-pointermove mutate()/store notify. finishNodeDrag → commitNodes
    // applies the accumulated result once, under the beginGesture above.
  }

  function finishNodeDrag(e: PointerEvent) {
    const nd = nodeDrag;
    if (nd?.started) commitNodes(); // refit + resync under the open gesture
    else if (nd?.shiftToggle) {
      // shift-click without a drag: the deferred selection toggle
      const n = new Set(editSel);
      n.has(nd.i) ? n.delete(nd.i) : n.add(nd.i);
      editSel = n;
    }
    nodeDrag = null;
    finishGesture(checkpoint);
    checkpoint = null;
    try {
      hostEl.releasePointerCapture(e.pointerId);
    } catch {}
  }

  // --- bend (ctrl+drag a segment; Figma's bend tool) ---
  function onSegDown(e: PointerEvent, s: number) {
    if (!e.ctrlKey || !editPathId) return;
    const found = findElement($project, editPathId);
    if (!found || found.element.type !== "path" || effLocked(found.element) || effHidden(found.element)) return;
    e.stopPropagation();
    const el = found.element;
    const lp = localPoint(e.clientX, e.clientY, found.figure);
    const { x: ex, y: ey } = elUnmapPoint(el, lp);
    const segs = segsFromNodes(editNodes, editClosed);
    const t = segs[s] ? nearestTOnSeg(segs[s], ex, ey).t : 0.5;
    bendDrag = { s, t, sx: ex, sy: ey, started: false, orig: editNodes.map(cloneNode) };
    try {
      hostEl.setPointerCapture(e.pointerId);
    } catch {}
  }

  function onBendDrag(e: PointerEvent) {
    const bd = bendDrag;
    if (!bd || !editPathId) return;
    const found = findElement($project, editPathId);
    if (!found || found.element.type !== "path" || effLocked(found.element) || effHidden(found.element)) return;
    const el = found.element;
    const lp = localPoint(e.clientX, e.clientY, found.figure);
    const { x: ex, y: ey } = elUnmapPoint(el, lp);
    if (!bd.started) {
      if (Math.hypot(ex - bd.sx, ey - bd.sy) < 2 / $viewport.zoom) return;
      bd.started = true;
      checkpoint = beginGesture();
    }
    editNodes = bendSegment(bd.orig, bd.s, editClosed, bd.t, ex - bd.sx, ey - bd.sy);
    // live preview rides nodeDragLive (same transient scene-slot mechanism)
  }

  function finishBendDrag(e: PointerEvent) {
    if (bendDrag?.started) commitNodes();
    bendDrag = null;
    finishGesture(checkpoint);
    checkpoint = null;
    try {
      hostEl.releasePointerCapture(e.pointerId);
    } catch {}
  }

  function toggleNodeType(i: number) {
    if (!editPathId) return;
    const n = editNodes[i];
    beginGesture();
    if (n.type === "smooth") {
      n.type = "corner";
    } else {
      n.type = "smooth";
      if (!n.hIn && !n.hOut) {
        // synthesize a tangent from the neighbours' direction
        const N = editNodes.length;
        const prev = editNodes[(i - 1 + N) % N];
        const next = editNodes[(i + 1) % N];
        const tx = next.x - prev.x;
        const ty = next.y - prev.y;
        const len = Math.hypot(tx, ty) || 1;
        const s = Math.min(len / 3, 40);
        const ux = (tx / len) * s;
        const uy = (ty / len) * s;
        n.hOut = { dx: ux, dy: uy };
        n.hIn = { dx: -ux, dy: -uy };
      } else {
        const hi = n.hIn as { dx: number; dy: number };
        const h = n.hOut ?? { dx: -hi.dx, dy: -hi.dy };
        n.hOut = { ...h };
        n.hIn = { dx: -h.dx, dy: -h.dy };
      }
    }
    editNodes = editNodes;
    commitNodes();
  }

  function deleteEditNodes() {
    deleteNodesByIndex(editSel);
  }
  function deleteNodesByIndex(targets: Set<number>) {
    if (!editPathId || !targets.size) return;
    const keep = editNodes.filter((_, i) => !targets.has(i));
    if (keep.length < 2) {
      // too few points to be a path — delete the whole element
      const id = editPathId;
      beginGesture();
      mutate((p) => {
        for (const f of p.figures) f.elements = f.elements.filter((x) => x.id !== id);
      });
      clearSelection();
      exitNodeEdit();
      return;
    }
    beginGesture();
    editNodes = keep;
    editSel = new Set();
    commitNodes();
  }

  // Split the segment starting at node index `s` at its midpoint (t=0.5),
  // preserving the curve exactly (De Casteljau for cubics; bisection for lines).
  function insertNodeAt(s: number) {
    if (!editPathId) return;
    const N = editNodes.length;
    const a = editNodes[s];
    const b = editNodes[(s + 1) % N];
    const mid = (p: { x: number; y: number }, q: { x: number; y: number }) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    const hasCurve = a.hOut || b.hIn;
    let node: VectorNode;
    beginGesture();
    if (hasCurve) {
      const p0 = { x: a.x, y: a.y };
      const p1 = a.hOut ? { x: a.x + a.hOut.dx, y: a.y + a.hOut.dy } : { x: a.x, y: a.y };
      const p2 = b.hIn ? { x: b.x + b.hIn.dx, y: b.y + b.hIn.dy } : { x: b.x, y: b.y };
      const p3 = { x: b.x, y: b.y };
      const m01 = mid(p0, p1);
      const m12 = mid(p1, p2);
      const m23 = mid(p2, p3);
      const m012 = mid(m01, m12);
      const m123 = mid(m12, m23);
      const mm = mid(m012, m123);
      a.hOut = { dx: m01.x - a.x, dy: m01.y - a.y };
      b.hIn = { dx: m23.x - b.x, dy: m23.y - b.y };
      node = { x: mm.x, y: mm.y, type: "smooth", hIn: { dx: m012.x - mm.x, dy: m012.y - mm.y }, hOut: { dx: m123.x - mm.x, dy: m123.y - mm.y } };
    } else {
      const m = mid(a, b);
      node = { x: m.x, y: m.y, type: "corner" };
    }
    editNodes = [...editNodes.slice(0, s + 1), node, ...editNodes.slice(s + 1)];
    editSel = new Set([s + 1]);
    commitNodes();
  }

  // --- inline text editing ---
  function startEdit(el: Element) {
    if (el.type !== "text" || effLocked(el) || effHidden(el)) return;
    const found = findElement($project, el.id);
    if (found) activeFigureId.set(found.figure.id);
    selectOnly(el.id);
    publishTextRange(null);
    typingStyle.set(null);
    editingId = el.id;
    requestAnimationFrame(() => {
      taEl?.focus();
      taEl?.select();
    });
  }
  // The textarea's selection, published for every style control outside it
  // (Inspector B/I/U and colour, Ctrl+B after the editor closed). Kept on blur:
  // the control that took the focus is exactly the one that needs it.
  function publishEditSelection() {
    if (!editingId || !taEl || document.activeElement !== taEl) return;
    publishTextRange({ id: editingId, from: taEl.selectionStart, to: taEl.selectionEnd, text: taEl.value, live: true });
  }
  function retireTextRange(e: PointerEvent) {
    if (e.target !== taEl) publishTextRange(null);
  }
  const onDocSelection = () => publishEditSelection();
  onMount(() => {
    document.addEventListener("selectionchange", onDocSelection);
    const unregister = registerLiveRangeToggle((which) => {
      if (!editingId || !taEl || document.activeElement !== taEl) return false;
      onTextEditToggle(which);
      return true;
    });
    return () => {
      document.removeEventListener("selectionchange", onDocSelection);
      unregister();
    };
  });
  function onTextInput(e: Event) {
    if (!editingId) return;
    const val = (e.currentTarget as HTMLTextAreaElement).value;
    const id = editingId;
    const pending = get(typingStyle);
    const caret = taEl?.selectionEnd ?? val.length;
    let typedTo = -1;
    textEdits.run(() => mutate((p) => {
      const f = findElement(p, id);
      if (f && f.element.type === "text") {
        const old = f.element.text;
        // The typing style applies to text INSERTED where it was armed, and to
        // nothing else: a deletion, a paste elsewhere or an undo ends it.
        const inserted = !!pending && pending.id === id && caret > pending.at &&
          val.length - old.length === caret - pending.at &&
          val.slice(0, pending.at) === old.slice(0, pending.at) && val.slice(caret) === old.slice(pending.at);
        // Per-range formatting is stored as character offsets, so every edit has
        // to carry it: text typed inside an italic word stays italic, and a
        // deleted word takes its formatting with it (textRuns.remapRuns).
        let runs = f.element.runs?.length ? remapRuns(f.element.runs, old, val) : [];
        f.element.text = val;
        if (inserted && pending) {
          runs = normalizeRuns([...runs, { from: pending.at, to: caret, ...pending.flags }], val.length, elementFlags(f.element));
          typedTo = caret;
        }
        if (runs.length) f.element.runs = runs;
        else delete f.element.runs;
        applyTextLayout(f.element);
      }
    }));
    // Typing continues from the new caret; any other edit retires the style.
    if (pending) typingStyle.set(typedTo >= 0 ? { ...pending, at: typedTo } : null);
    publishEditSelection();
  }
  /** A caret the user MOVES (arrows, Home/End, Page keys) ends the typing
   *  style; typing itself advances it in onTextInput, a click ends it too. */
  function endTypingStyleOnNavigation(e: KeyboardEvent) {
    if (!get(typingStyle)) return;
    if (/^(Arrow|Home|End|Page)/.test(e.key)) typingStyle.set(null);
  }
  // Ctrl/Cmd+B/I/U inside the inline editor: toggle on the edited element via
  // mutate — the edit session already opened ONE beginGesture, so the whole
  // session (typing + toggles) stays a single undo entry.
  function onTextEditToggle(which: RangeStyle) {
    if (!editingId) return;
    const id = editingId;
    // With PART of the text selected the chord formats that range. With ALL of
    // it selected (how the editor opens: startEdit selects everything) B/I/U
    // mean the whole box: formatting every character IS formatting the element,
    // and saying it that way keeps the element's own font honest. With NOTHING
    // selected the chord sets the typing style, so only the characters typed
    // next take it (owner request 2026-09-24; it used to restyle the whole box).
    const value = taEl?.value ?? "";
    const from = taEl?.selectionStart ?? 0;
    const to = taEl?.selectionEnd ?? 0;
    if (from === to) { armTypingStyle(id, from, which); return; }
    const whole = from === 0 && to === value.length;
    textEdits.run(() => mutate((p) => {
      if (which === "super" || which === "sub") ops.toggleTextRunScript(p, id, from, to, which);
      else if (!whole) ops.toggleTextRunStyle(p, id, from, to, which);
      else ops.toggleTextStyle(p, [id], which);
      const f = findElement(p, id);
      if (f) applyTextLayout(f.element); // bold and scripts change metrics: re-wrap
    }));
    // A mutation re-renders the overlay; put the user's selection back so the
    // next chord (bold THEN italic) acts on the same words.
    requestAnimationFrame(() => taEl?.setSelectionRange(from, to));
  }
  /** Toggle `which` in the typing style armed at `at`. The reference look is
   *  the character before the caret (at the very start, the one after it; in an
   *  empty box, the box itself), so Ctrl+I right after an italic word turns
   *  italic OFF for what comes next, as in a word processor. Toggling back to
   *  that look drops the flag, and an empty style disarms. */
  function armTypingStyle(id: string, at: number, which: RangeStyle) {
    const f = findElement($project, id);
    if (!f || f.element.type !== "text") return;
    const el = f.element;
    const ref: [number, number] | null = el.text.length === 0 ? null : at > 0 ? [at - 1, at] : [0, 1];
    const current = get(typingStyle);
    const flags = { ...(current && current.id === id && current.at === at ? current.flags : {}) };
    if (which === "super" || which === "sub") {
      const here = ref ? rangeScript(el, ref[0], ref[1]) ?? "normal" : "normal";
      const next = (flags.script ?? here) === which ? "normal" : which;
      if (next === here) delete flags.script;
      else flags.script = next;
    } else {
      const here = ref ? rangeIsOn(el, ref[0], ref[1], which) : elementFlags(el)[which];
      const next = !(flags[which] ?? here);
      if (next === here) delete flags[which];
      else flags[which] = next;
    }
    typingStyle.set(Object.keys(flags).length ? { id, at, flags } : null);
    requestAnimationFrame(() => { taEl?.focus(); taEl?.setSelectionRange(at, at); });
  }
  function finishEdit() {
    if (!editingId) return;
    detachTextRange();
    typingStyle.set(null);
    const f = findElement($project, editingId);
    if (f && f.element.type === "text" && f.element.text.trim() === "") {
      const id = editingId;
      textEdits.run(() => mutate((p) => {
        for (const fig of p.figures) fig.elements = fig.elements.filter((x) => x.id !== id);
      }));
      clearSelection();
    }
    textEdits.finish();
    editingId = null;
  }
  // A step change or stash action may remove the current edit target without
  // a canvas click. Retire its local editing overlays as well as its scene.
  $: if (editingId && absentPresentationIds.has(editingId)) {
    textEdits.finish();
    editingId = null;
  }
  $: if (editPathId && absentPresentationIds.has(editPathId)) exitNodeEdit();
  $: editingInfo = (() => {
    if (!editingId) return null;
    const f = findElement($project, editingId);
    if (!f || f.element.type !== "text") return null;
    // The overlay must sit where the glyphs are painted, so it takes its
    // vertical drop and its block height from the SAME text.ts layout the
    // renderer uses (vertical align, paragraph spacing, tracking and all).
    const L = blockLayout(f.element);
    // A textarea cannot render mixed fonts, so per-range formatting is normally
    // invisible until the edit commits — which reads as "italic on one character
    // does not work" (owner report 2026-09-22). When the runs do not change the
    // METRICS (italic/underline only), the painted text can stay visible and the
    // textarea can hand it its glyphs: the caret and selection still come from
    // the textarea, and they line up because the advances are the same. A bold
    // run does change advances; it keeps the preview while the plain editor
    // still breaks lines where the renderer does (text.ts plainWrapMatches), so
    // the caret stays on the painted line, and falls back to the plain editor
    // only when a bold word moves a wrap point. Before 2026-09-24 any bold run
    // disabled the preview, so a box with one bold word showed NO formatting
    // while editing (owner report: "for some text boxes it does not work").
    const showsRuns = !!f.element.runs?.length && plainWrapMatches(f.element);
    return {
      el: f.element,
      L,
      showsRuns,
      // WP 4.2: the halo keeps reading while you type (CSS text-stroke behind the fill, the canvas's own width and colour)
      halo: (f.element.haloWidth ?? 0) > 0 ? { w: 2 * Math.min(f.element.haloWidth!, 0.3 * f.element.fontSize), color: f.element.haloColor ?? haloBackgroundOf(f.figure.background) } : null,
      left: $viewport.panX + (f.figure.x + f.element.x) * $viewport.zoom,
      top: $viewport.panY + (f.figure.y + f.element.y + L.offsetY) * $viewport.zoom,
    };
  })();

  // --- pointer down on an element ---
  function onElementDown(e: PointerEvent, el: Element, fig: Figure, fromRaster = false) {
    if (pencilActive) {
      pressTone = elementTone(el, el.type === "plot" ? $plotManifests[el.assetId] : null) ?? figureTone(fig);
      if (!startPanIfNeeded(e)) startStroke(e, fig);
      return;
    }
    const preferredId = presentation?.preferredDragTargetId;
    if (preferredId && preferredId !== el.id && $selection.has(preferredId) && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
      const preferred = fig.elements.find(item => item.id === preferredId);
      const point = localPoint(e.clientX, e.clientY, fig);
      if (preferred && !effHidden(preferred) && !effLocked(preferred) && rectIntersectsElement({x:point.x,y:point.y,w:0.1,h:0.1}, preferred)) el = preferred;
    }
    if (!fromRaster && el.type === "plot" && localPlotVisibleBounds(el.id) !== undefined && !plotVisiblePointContains(el, localPoint(e.clientX, e.clientY, fig))) {
      onFigureDown(e, fig);
      return;
    }
    pressTone = elementTone(el, el.type === "plot" ? $plotManifests[el.assetId] : null) ?? figureTone(fig);
    if (startPanIfNeeded(e)) return;
    // Pen/delete sub-modes: a click on ANY element routes like a figure click
    // (pen places a draft point "through" element bodies; delete de-escalates)
    // — never starts a move/selection.
    if (editPathId && editMode !== "edit") {
      onFigureDown(e, fig);
      return;
    }
    // Clicking a DIFFERENT element while node-editing leaves the mode first, then
    // proceeds with a normal selection (node markers stopPropagation, so a click
    // that reaches here is genuinely on the scene, not a node).
    if (editPathId && el.id !== editPathId) exitNodeEdit();
    if ($activeTool !== "select" && $activeTool !== "scale") {
      onFigureDown(e, fig);
      return;
    }
    // Locked elements (own padlock OR an ancestor GROUP's, P7) can't be
    // selected/moved via the canvas (only from the Layers panel). Treat a click
    // on one like a click on the figure (marquee / clear).
    if (effLocked(el)) {
      onFigureDown(e, fig);
      return;
    }
    e.stopPropagation();
    activeFigureId.set(fig.id);
    selectedFrameId.set(null);
    partHover = null; // the click resolves the target; the affordance is done
    // P7: record the element under this pointerdown — beginMove takes pointer
    // capture, which retargets the compatibility dblclick to the HOST, so the
    // host dblclick handler resolves "which element was double-clicked" from
    // this record (same trap the node-edit capture comment documents).
    lastDownEl = { id: el.id, t: performance.now() };
    // P7: clicks resolve to selection UNITS bounded by the entered-group scope
    // (Figma). Clicking an element OUTSIDE the entered group exits the scope
    // entirely first (like a background click), so a stale scope never
    // redirects what a click selects.
    let scope = $enteredGroupId;
    if (scope && !chainOf(fig, el).includes(scope)) {
      enteredGroupId.set(null);
      scope = null;
    }
    // Figma deep-select (ctrl/meta-click): pierce straight to the deepest thing
    // under the cursor — a semantic plot's PART (even when the plot isn't
    // selected yet) or a grouped element itself — while a PLAIN click always
    // selects the top-level unit (the whole plot / the group), so dragging a
    // plot can never accidentally grab a bar or a tick label. The one
    // plain-click exception (also Figma): the part that is ALREADY drilled
    // stays drilled, so a plain drag keeps moving the selected part. Shift
    // suppresses deep-select except in a destination pick, where it adds
    // parts; alt keeps duplicate-drag. SCAFFOLD parts (figure/plot-area/background
    // patches/axis containers) never drill — a ctrl-click on a plot's
    // background selects the whole plot, like Figma's deep-click on a frame.
    const mod = !fromRaster && (e.ctrlKey || e.metaKey);
    const deep = mod && !e.shiftKey && !e.altKey;
    // Ctrl+Shift-click ADDS the part under the cursor to the pick (a click
    // without a drag on a picked part drops it again) — the plural part
    // selection on the canvas (2026-10-04; the X-ray had it first). A plain
    // Shift-click on a plot that already has a picked part does the same for
    // that part: Shift extends a pick at the level it is at (Figma's sibling
    // shift-click), so ctrl-click one point, then shift-click the next ones.
    const deepAdd = mod && e.shiftKey && !e.altKey;
    if (el.type === "plot") {
      const picked = $partSelections;
      const pickedHere = fromRaster ? [] : picked.filter((p) => p.elementId === el.id);
      const siblingAdd = !mod && e.shiftKey && !e.altKey && pickedHere.length > 0;
      const plainSame = !mod && !e.shiftKey && !e.altKey && pickedHere.length > 0;
      let pid: string | null = null;
      if (deep || deepAdd || siblingAdd || plainSame) {
        pid = partAtPoint(el, e);
        if (pid && isScaffoldPart($plotManifests[el.assetId], pid)) pid = null;
        // The plain-click continuation only holds on a part that is already
        // picked — any other spot re-selects the whole plot.
        if (plainSame && !pickedHere.some((p) => p.partId === pid)) pid = null;
      }
      // Ctrl-press on the plot's whitespace/scaffold: a DRAG marquees this
      // plot's parts; a click still selects the whole plot (the gesture's
      // release). Shift keeps the current pick. Non-semantic plots and the
      // scale tool fall through to the whole-plot behaviour below.
      if ((deep || deepAdd) && !pid && $activeTool === "select" && beginPartMarquee(e, fig, el, e.shiftKey)) return;
      if ((deepAdd || siblingAdd) && pid) {
        const here = { elementId: el.id, partId: pid };
        const already = pickedHere.some((p) => p.partId === pid);
        const list = already ? picked : [...picked, here];
        // Elements first, parts second (the store's prune rule): the pick's
        // owners are the selection.
        selection.set(new Set(list.map((p) => p.elementId)));
        setPartSelections(list);
        // A press on an already-picked part may start a drag of the whole
        // pick; only a CLICK drops the part. Unmounted → selection only.
        if ($activeTool === "select") beginPartMove(e, fig, list, here, already ? here : null);
        return;
      }
      if (pid) {
        const here = { elementId: el.id, partId: pid };
        if (deep) {
          // The drill makes the pierced part the pick and the plot ELEMENT
          // the selection (deep pierces any group).
          selection.set(new Set([el.id]));
          partSelection.set(here);
        } else if (!$selection.has(el.id)) selection.set(new Set(picked.map((p) => p.elementId)));
        // Select tool → arm the part move (a continuation drag moves the WHOLE
        // pick, Figma's drag-selected-children); scale tool keeps whole-plot
        // semantics (falls through to a normal move of the plot).
        if ($activeTool === "select" && beginPartMove(e, fig, deep ? [here] : picked, here, null)) return;
        beginMove(e, fig);
        return;
      }
      partSelection.set(null);
    } else if (el.type === "model3d" && deep && model3dPartAtPoint(el.id, e)) {
      // The same one-shot deep select reaches a 3D fluxplot's furniture parts.
      // It selects without dragging: 3D part offsets are edited numerically.
      partSelection.set({ elementId: el.id, partId: model3dPartAtPoint(el.id, e)! });
      selection.set(new Set([el.id]));
      return;
    } else {
      partSelection.set(null);
    }
    // Deep-click on a non-plot (or a plot's scaffold) selects the element
    // ITSELF — no group-unit expansion (Figma deep select).
    const grp = deep ? new Set([el.id]) : expandGroups($project, new Set([el.id]), scope);
    // Shift has two meanings on an element: shift-CLICK toggles its selection,
    // but shift-DRAG constrains the move to one axis. We can't tell which at
    // pointer-down, so for an already-selected element we DEFER the toggle to
    // pointer-up and only apply it if no real drag happened (see onPointerUp).
    // Alt means duplicate-on-drag, so shift+alt is "drag a copy, axis-locked" —
    // never a selection toggle.
    pendingShiftToggle = null;
    pendingClickSelect = null;
    if (e.shiftKey && !e.altKey) {
      if ($selection.has(el.id)) {
        pendingShiftToggle = el.id; // keep selection for the drag; toggle on click-up
      } else {
        selection.update((s) => {
          const n = new Set(s);
          for (const id of grp) n.add(id);
          return n;
        });
      }
    } else if (!deep && !e.shiftKey && !$selection.has(el.id) && pointInBox(localPoint(e.clientX, e.clientY, fig), overlayBox) && selectionBoxGrabBeneath(fig, el)) {
      // Figma: inside the selection's box the SELECTION owns the drag even over
      // an unselected object that lies BENEATH it (an annotation path over a
      // plot is the common case); a click without a drag selects that object
      // instead — decided on release, like the deferred Shift toggle.
      pendingClickSelect = grp;
    } else if (deep || !$selection.has(el.id)) {
      // deep always REPLACES the selection with exactly the pierced element
      // (Figma); a plain click only re-selects when the unit wasn't selected.
      selection.set(grp);
    } else if (!e.altKey && $selection.size > grp.size) {
      // Figma: a CLICK (no drag) on one member of a multi-selection reduces the
      // selection to that member; a drag still moves everything.
      pendingClickSelect = grp;
    }
    beginMove(e, fig);
  }

  /** Does a press on unselected `el` fall inside the active selection's box
   *  with `el` beneath the selection in z-order? Then the selection is grabbed. */
  function selectionBoxGrabBeneath(fig: Figure, el: Element): boolean {
    if (fig.id !== $activeFigureId || !overlayBox || selLocked || selLine || editPathId || editingId || presentation?.picking) return false;
    if ($activeTool !== "select" && $activeTool !== "scale") return false;
    const sel = selectedEls(fig);
    if (!sel.length) return false;
    const topSelected = Math.max(...sel.map((s) => fig.elements.indexOf(s)));
    if (fig.elements.indexOf(el) > topSelected) return false; // above the selection: the object wins
    return true;
  }

  // A plain click's deferred selection (see onElementDown): applied on release
  // only when the press never became a drag.
  let pendingClickSelect: Set<string> | null = null;

  // Snapping, spacing and the caliper measure to what a plot with hidden parts
  // still draws, like its selection outline (null: nothing left to align to).
  const visibleBox = (el: Element) => el.type === "plot" && localPlotVisibleBounds(el.id) !== undefined ? plotAwareSelectionBBox([el]) : elementBBox(el);

  function beginMove(e: PointerEvent, fig: Figure) {
    const sel = selectedEls(fig);
    // Alt-drag = duplicate-on-drag (Figma-style). FIG-9: the duplication is DEFERRED
    // to the first real move (performAltDup) — an alt-CLICK with no drag must leave
    // NOTHING behind (no stray copy, no history entry). Until then the gesture
    // targets the originals; on first move the copies become the moved set.
    gestureAltDup = e.altKey && sel.length > 0;
    altDupDone = false;
    const origs = new Map<string, Element>();
    for (const el of sel) origs.set(el.id, structuredClone(el));
    const ob = plotAwareSelectionBBox(sel) ?? { x: 0, y: 0, w: 0, h: 0 };
    const { xs, ys } = boxSnapTargets(fig.elements.filter(el => !absentPresentationIds.has(el.id)), new Set(sel.map((el) => el.id)), { w: fig.width, h: fig.height }, fig.guides, visibleBox);
    const w0 = clientToWorld(e.clientX, e.clientY);
    gesture = { kind: "move", figId: fig.id, sx: e.clientX, sy: e.clientY, wx: w0.x, wy: w0.y, origs, ob, xs, ys };
    gestureFig = fig;
    gestureEls = sel;
    committed = false;
    dragging = false;
    gDX = 0;
    gDY = 0;
    liveBox = ob;
    hostEl.setPointerCapture(e.pointerId);
  }

  // Resolve the semantic plot part under a pointer/mouse event. ev.target is
  // the live node for direct scene events; host-retargeted events (pointer
  // capture redirects the compatibility dblclick to the HOST) fall back to an
  // elementFromPoint hit test at the event coordinates.
  // (DOM Element is shadowed by the figure-model Element import → cast via unknown)
  function partAtPoint(
    el: SemanticPlotElement,
    ev: { target: EventTarget | null; clientX: number; clientY: number },
  ): string | null {
    const man = $plotManifests[el.assetId];
    let pid = resolvePartId(man, ev.target as unknown as globalThis.Element, el.id);
    if (!pid)
      pid = resolvePartId(man, document.elementFromPoint(ev.clientX, ev.clientY) as globalThis.Element | null, el.id);
    return pid && !stashedPresentationParts.get(el.id)?.has(pid) ? pid : null;
  }

  /** The 3D-fluxplot furniture part (label, legend, colorbar…) under the
   *  pointer, or null over the mesh. Furniture groups carry `data-part-id`. */
  function model3dPartAtPoint(elementId: string, ev: { target: EventTarget | null; clientX: number; clientY: number }): string | null {
    const find = (node: globalThis.Element | null) => {
      const part = node?.closest?.("[data-model3d-furniture] [data-part-id]");
      return part && part.closest(`[data-editor-element-id="${CSS.escape(elementId)}"]`) ? part.getAttribute("data-part-id") : null;
    };
    const pid = find(ev.target as globalThis.Element | null) ?? find(document.elementFromPoint(ev.clientX, ev.clientY));
    return pid && !stashedPresentationParts.get(elementId)?.has(pid) ? pid : null;
  }

  // Screen-px box of the deep-select target under the pointer (the hovered
  // plot's REAL part), or null when there's nothing a ctrl-click would drill.
  function partHoverBox(ev: PointerEvent): { x: number; y: number; w: number; h: number; text?: string } | null {
    const hid = $hoverId;
    if (!hid || !hostEl) return null;
    const f = findElement($project, hid);
    if (!f || f.element.type !== "plot" || effLocked(f.element)) return null;
    const pid = partAtPoint(f.element, ev);
    const manifest = $plotManifests[f.element.assetId];
    if (!pid || isScaffoldPart(manifest, pid)) return null;
    const node = document.getElementById(partDomId(f.element.id, pid));
    if (!node) return null;
    const r = node.getBoundingClientRect();
    const h = hostEl.getBoundingClientRect();
    const O = 2;
    // plan F6: say what the part IS in data terms (a point's x/y, a bar's height, a hexagon's count …)
    const text = readoutText(partReadout(manifest, pid, nodeAttrs(node)));
    return { x: r.left - h.left - O, y: r.top - h.top - O, w: r.width + 2 * O, h: r.height + 2 * O, ...(text ? { text } : {}) };
  }

  // A node-by-id lookup scoped to this host (a thumbnail or another pane may
  // carry the same prefixed ids). For a handful of ids a scoped query each;
  // for a big pick ONE walk of the scene's ids — never a scan per part.
  function partNodeLookup(count: number): (domId: string) => globalThis.Element | null {
    if (count <= 4) return (domId) => hostEl.querySelector(`[id="${CSS.escape(domId)}"]`);
    const byId = new Map<string, globalThis.Element>();
    for (const n of hostEl.querySelectorAll("[id]")) if (!byId.has(n.id)) byId.set(n.id, n);
    return (domId) => byId.get(domId) ?? null;
  }

  // One picked part's live node + captured CTM, or null when it isn't movable
  // here (not a mounted semantic plot part, hidden/locked owner, stashed).
  function partMoveEntry(elementId: string, partId: string, lookup: (domId: string) => globalThis.Element | null): PartMoveEntry | null {
    const found = findElement($project, elementId);
    if (!found || found.element.type !== "plot" || effHidden(found.element) || effLocked(found.element) || stashedPresentationParts.get(elementId)?.has(partId)) return null;
    const node = lookup(partDomId(elementId, partId)) as unknown as SVGGraphicsElement | null;
    if (!node || typeof node.getScreenCTM !== "function") return null;
    restorePlotClip(node);
    // The override translate is PREPENDED to the node's transform list, so it
    // operates in the space where that list begins — the PARENT's user space.
    // Deltas must be measured there (the node's own CTM would fold in its own
    // rotate/scale, e.g. a rotated y-axis title, and the drag would shear).
    const parent = node.parentNode as SVGGraphicsElement | null;
    const raw = parent && typeof parent.getScreenCTM === "function" ? parent.getScreenCTM() : node.getScreenCTM();
    if (!raw) return null;
    // getScreenCTM may hand back a legacy SVGMatrix (no transformPoint) —
    // normalize to a real DOMMatrix so the move handler can map points.
    const ctm = new DOMMatrix([raw.a, raw.b, raw.c, raw.d, raw.e, raw.f]);
    const ov = found.element.overrides?.[partId];
    const baseDx = Number(ov?.dx ?? 0) || 0;
    const baseDy = Number(ov?.dy ?? 0) || 0;
    const baseTransform = node.getAttribute("transform") ?? "";
    // applyOverrides prepends exactly `translate(${dx} ${dy})` when the
    // override carried dx/dy — strip that prefix so the live transform composes
    // the NEW translation with the node's original transform, never both.
    let restTransform = baseTransform;
    if (ov?.dx != null || ov?.dy != null) {
      const prefix = `translate(${baseDx} ${baseDy})`;
      if (baseTransform.startsWith(prefix)) restTransform = baseTransform.slice(prefix.length).trimStart();
    }
    return { elementId, partId, node, inv: ctm.inverse(), baseDx, baseDy, dx: baseDx, dy: baseDy, baseTransform, restTransform };
  }

  // Arm a part-move gesture over every picked part that is mounted, the
  // pressed part first. Returns false when the pressed part's node/CTM isn't
  // available (unmounted asset, <image> fallback) — the caller then falls
  // through to the normal whole-plot move.
  function beginPartMove(e: PointerEvent, fig: Figure, parts: readonly PartSelection[], pressed: PartSelection, toggleOnClick: PartSelection | null): boolean {
    let primary: PartMoveEntry | null = null;
    const others: PartMoveEntry[] = [];
    const lookup = partNodeLookup(parts.length);
    for (const p of parts) {
      const entry = partMoveEntry(p.elementId, p.partId, lookup);
      if (!entry) continue;
      if (p.elementId === pressed.elementId && p.partId === pressed.partId) primary = entry;
      else others.push(entry);
    }
    if (!primary) return false;
    gesture = { kind: "partmove", figId: fig.id, parts: [primary, ...others], sx: e.clientX, sy: e.clientY, toggleOnClick };
    gestureFig = fig;
    gestureEls = [];
    committed = false;
    dragging = false;
    pDX = primary.baseDx;
    pDY = primary.baseDy;
    partMoveBoxes = [];
    hostEl.setPointerCapture(e.pointerId);
    return true;
  }

  // Arm the in-plot marquee on a ctrl-press over a plot's whitespace: measure
  // every mounted leaf part of THAT plot once (host-relative px; the drag is
  // pure arithmetic — the Become picker's recipe). Without Shift the whole
  // plot is selected at the press, so a click keeps the ctrl-click-on-
  // scaffold contract and a drag refines it to the parts inside the box.
  function beginPartMarquee(e: PointerEvent, fig: Figure, el: SemanticPlotElement, shift: boolean): boolean {
    const manifest = $plotManifests[el.assetId];
    if (!manifest || effHidden(el)) return false;
    const wrapper = hostEl.querySelector(`[data-editor-element-id="${CSS.escape(el.id)}"]`);
    if (!wrapper) return false;
    const h = hostEl.getBoundingClientRect();
    const byId = new Map<string, globalThis.Element>();
    for (const n of wrapper.querySelectorAll("[id]")) byId.set(n.id, n);
    const idx = partIndexOf(manifest);
    const stashed = stashedPresentationParts.get(el.id);
    const cands: PartBoxCandidate[] = [];
    for (const pid of leafPartIds(manifest)) {
      if (stashed?.has(pid)) continue;
      const r = byId.get(partDomId(el.id, pid))?.getBoundingClientRect();
      if (!r || (!r.width && !r.height)) continue;
      cands.push({ partId: pid, rect: { x: r.left - h.left, y: r.top - h.top, w: r.width, h: r.height }, data: isDataRole(idx[pid]?.role) });
    }
    const keep = shift ? [...$partSelections] : [];
    const keepEls = shift ? new Set($selection) : new Set<string>();
    if (!shift) {
      selection.set(new Set([el.id]));
      partSelection.set(null);
    }
    gesture = { kind: "partmarquee", figId: fig.id, elementId: el.id, x0: e.clientX - h.left, y0: e.clientY - h.top, cands, keep, keepEls, shift };
    gestureFig = fig;
    gestureEls = [];
    committed = false;
    dragging = false;
    partMarqueeBox = null;
    partMarqueePreview = [];
    lastPartMarqueeKey = "\0";
    hostEl.setPointerCapture(e.pointerId);
    return true;
  }

  // FIG-9: materialize the alt-drag copies on the first real move. Clones the
  // originals in place, makes the copies the moved set (re-keying origs + snap
  // targets), and opens one history entry covering the duplicate + the drag.
  // P7: group identity clones through the shared cloneGroupsFor (this was the
  // last hand-rolled remap minting DANGLING groupIds) — copies of grouped
  // elements land in NEW GroupDefs with the same names/nesting and fresh ids,
  // exactly like ops.duplicateElements (Ctrl+D) and paste.
  function performAltDup(fig: Figure) {
    const g = gesture;
    if (!g || g.kind !== "move") return;
    altDupDone = true;
    duplicateSelection = new Set($selection);
    checkpoint = beginGesture(); // single history entry for duplicate + drag
    committed = true;
    const originals = gestureEls;
    const newIds: string[] = [];
    const grpRemap = new Map<string, string>();
    mutateFigure(fig.id, (p) => {
      const f = p.figures.find((ff) => ff.id === fig.id);
      if (!f) return;
      const cloned = cloneGroupsFor(f.groups, originals, grpRemap);
      if (Object.keys(cloned).length) {
        f.groups = f.groups ?? {};
        Object.assign(f.groups, cloned);
      }
      const ids = new Map<string, string>();
      const copies = originals.map((el) => {
        const c = structuredClone(el);
        c.id = newId(c.type);
        ids.set(el.id, c.id);
        if (c.groupId) c.groupId = grpRemap.get(c.groupId) ?? c.groupId;
        newIds.push(c.id);
        return c;
      });
      reattachClones(copies, ids); // copies follow copied drivers; one whose driver stayed behind becomes free geometry
      f.elements.push(...copies);
    });
    selection.set(new Set(newIds));
    const f2 = $project.figures.find((ff) => ff.id === fig.id) ?? fig;
    const copies = f2.elements.filter((el) => newIds.includes(el.id));
    gestureEls = copies;
    // Re-key origs to the copies (identical geometry) so the move delta applies to
    // them; the now-unselected originals become valid snap targets.
    const origs = new Map<string, Element>();
    for (const el of copies) origs.set(el.id, structuredClone(el));
    g.origs = origs;
    const t = boxSnapTargets(fig.elements.filter(el => !absentPresentationIds.has(el.id)), new Set(newIds), { w: fig.width, h: fig.height }, fig.guides, visibleBox);
    g.xs = t.xs;
    g.ys = t.ys;
  }

  // F8: begin moving a whole figure (frame) by its title label. Snaps the frame's
  // edges/centres to neighbouring figures. Reuses the flicker-free path (a transient
  // GPU transform on the live figure group; the model commits on pointer-up).
  function startFigMove(e: PointerEvent, fig: Figure) {
    if (e.button !== 0 || startPanIfNeeded(e)) return;
    e.stopPropagation();
    selectFrame(fig.id);
    enteredGroupId.set(null); // P7: frame selection is a full scope exit
    activeFigureId.set(fig.id);
    const xs: number[] = [];
    const ys: number[] = [];
    for (const f of canvasFigures) {
      if (f.id === fig.id) continue;
      xs.push(f.x, f.x + f.width, f.x + f.width / 2);
      ys.push(f.y, f.y + f.height, f.y + f.height / 2);
    }
    gesture = { kind: "figmove", figId: fig.id, sx: e.clientX, sy: e.clientY, ox: fig.x, oy: fig.y, xs, ys, duplicate: e.altKey };
    gestureFig = fig;
    committed = false;
    dragging = false;
    fDX = 0;
    fDY = 0;
    gestureAltDup = e.altKey;
    hostEl.setPointerCapture(e.pointerId);
  }

  function startFrameResize(e: PointerEvent, handle: Handle) {
    if (frame || !af || $selectedFrameId !== af.id || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const ob = { x: af.x, y: af.y, w: af.width, h: af.height };
    gesture = { kind: "figresize", figId: af.id, handle, ob, sx: e.clientX, sy: e.clientY };
    gestureFig = af;
    dragging = false;
    committed = false;
    hostEl.setPointerCapture(e.pointerId);
  }

  // Equal-spacing snap candidate (F7): if the moving bbox M sits between two
  // row/column neighbours (siblings sharing M's cross-axis band), the offset that
  // makes both gaps equal + the two dimension lines that show it. Null if there's
  // no straddling pair or the equal position is out of threshold.
  function equalGap(M: Rect, sibs: Rect[], axis: "h" | "v", thr: number) {
    const band = sibs.filter((s) =>
      axis === "h" ? s.y < M.y + M.h && s.y + s.h > M.y : s.x < M.x + M.w && s.x + s.w > M.x,
    );
    const mc = axis === "h" ? M.x + M.w / 2 : M.y + M.h / 2;
    let left: Rect | null = null;
    let right: Rect | null = null;
    for (const s of band) {
      const sc = axis === "h" ? s.x + s.w / 2 : s.y + s.h / 2;
      if (sc < mc) {
        if (!left || (axis === "h" ? s.x + s.w > left.x + left.w : s.y + s.h > left.y + left.h)) left = s;
      } else if (!right || (axis === "h" ? s.x < right.x : s.y < right.y)) right = s;
    }
    if (!left || !right) return null;
    if (axis === "h") {
      const gap = (right.x - (left.x + left.w) - M.w) / 2;
      if (gap < 0) return null;
      const off = left.x + left.w + gap - M.x;
      if (Math.abs(off) > thr) return null;
      const y = M.y + M.h / 2;
      const nx = M.x + off;
      const lbl = `${Math.round(gap)}`;
      return { off, lines: [
        { x1: left.x + left.w, y1: y, x2: nx, y2: y, label: lbl },
        { x1: nx + M.w, y1: y, x2: right.x, y2: y, label: lbl },
      ] };
    }
    const gap = (right.y - (left.y + left.h) - M.h) / 2;
    if (gap < 0) return null;
    const off = left.y + left.h + gap - M.y;
    if (Math.abs(off) > thr) return null;
    const x = M.x + M.w / 2;
    const ny = M.y + off;
    const lbl = `${Math.round(gap)}`;
    return { off, lines: [
      { x1: x, y1: left.y + left.h, x2: x, y2: ny, label: lbl },
      { x1: x, y1: ny + M.h, x2: x, y2: right.y, label: lbl },
    ] };
  }

  // --- ruler guides (Feature 11) ---
  // "Nice" world-unit step (~64 screen px per tick) for the ruler labels.
  function niceStep(zoom: number): number {
    const raw = 64 / zoom;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / p;
    const m = n >= 5 ? 5 : n >= 2 ? 2 : 1;
    return m * p;
  }
  // Drag from a ruler strip → begin creating a guide (axis "x" = vertical guide
  // from the LEFT ruler; "y" = horizontal guide from the TOP ruler).
  function onRulerDown(e: PointerEvent, axis: "x" | "y") {
    if (!af) return;
    e.preventDefault();
    e.stopPropagation();
    const w = clientToWorld(e.clientX, e.clientY);
    const pos = axis === "x" ? w.x - af.x : w.y - af.y;
    guideDrag = { axis, pos, creating: true, origPos: pos };
    hostEl.setPointerCapture(e.pointerId);
  }
  function onGuideDown(e: PointerEvent, axis: "x" | "y", pos: number) {
    if (!af) return;
    e.stopPropagation();
    guideDrag = { axis, pos, creating: false, origPos: pos };
    hostEl.setPointerCapture(e.pointerId);
  }
  function onGuideDragMove(e: PointerEvent) {
    if (!guideDrag || !af) return;
    const w = clientToWorld(e.clientX, e.clientY);
    guideDrag.pos = guideDrag.axis === "x" ? w.x - af.x : w.y - af.y;
    guideDrag = guideDrag;
  }
  function finishGuideDrag(e: PointerEvent) {
    const gd = guideDrag;
    if (gd && af) {
      const figId = af.id;
      const inFig = gd.axis === "x" ? gd.pos >= 0 && gd.pos <= af.width : gd.pos >= 0 && gd.pos <= af.height;
      if (gd.creating) {
        if (inFig) {
          beginGesture();
          mutateFigure(figId, (p) => ops.addGuide(p, figId, gd.axis, gd.pos));
        }
      } else if (gd.pos !== gd.origPos) {
        // move existing (drag off the figure = delete)
        beginGesture();
        mutateFigure(figId, (p) => {
          ops.removeGuide(p, figId, gd.axis, gd.origPos, 0.5);
          if (inFig) ops.addGuide(p, figId, gd.axis, gd.pos);
        });
      }
    }
    guideDrag = null;
    try {
      hostEl.releasePointerCapture(e.pointerId);
    } catch {}
  }

  function remapResize(el: Element, original: Element, g: Extract<Gesture,{kind:"resize"}>, nb: Rect) {
    const axes={w:g.handle!=="n"&&g.handle!=="s",h:g.handle!=="e"&&g.handle!=="w"};
    if (g.scale) scaleRemap(el,original,g.ob,nb); else resizeRemap(el,original,g.ob,nb,axes);
    if ($settings.snapPixel) {
      el.x=Math.round(el.x);el.y=Math.round(el.y);
      if ("width" in el) el.width=Math.round(el.width);
      if ("height" in el) el.height=Math.round(el.height);
    }
  }

  /** The scene element under a pointer event, looking THROUGH the overlay
   *  (hit zones, handles) — for presses that should hand off to the object. */
  function sceneElementUnder(e: PointerEvent, fig: Figure): Element | null {
    for (const node of document.elementsFromPoint(e.clientX, e.clientY)) {
      const w = (node as globalThis.Element).closest?.("[data-editor-element-id]");
      if (!w) continue;
      const id = w.getAttribute("data-editor-element-id");
      const el = fig.elements.find((x) => x.id === id);
      return el ?? null;
    }
    return null;
  }

  /** A press on an EDGE band that lies inside the box hands off to the plot
   *  beneath when it means a part gesture: Ctrl/⌘ (deep select — a tick label
   *  flush at a tight-cropped plot's edge must still pierce, not crop) or a
   *  press on an already-picked part (its drag moves the pick, not the edge).
   *  Corners and the band's outer half keep crop and resize. Returns true when
   *  it handed off. */
  function bandHandOff(e: PointerEvent, fig: Figure, handle: Handle): boolean {
    if (!overlayBox) return false;
    const lp = localPoint(e.clientX, e.clientY, fig);
    const b = overlayBox;
    const inside = lp.x > b.x && lp.x < b.x + b.w && lp.y > b.y && lp.y < b.y + b.h;
    if (!inside) return false;
    const under = sceneElementUnder(e, fig);
    if (!under || under.type !== "plot") return false;
    const mod = e.ctrlKey || e.metaKey;
    const pickedHere = $partSelections.some((p) => p.elementId === under.id && p.partId === partAtPoint(under, e));
    if (!mod && !pickedHere) return false;
    void handle;
    onElementDown(e, under, fig);
    return true;
  }

  function onHandleDown(e: PointerEvent, handle: Handle, zone: "corner" | "edge" = "corner") {
    e.stopPropagation();
    const fig = activeFigure();
    if (!fig || !overlayBox) return;
    pressTone = chromeToneNow;
    if (zone === "edge" && bandHandOff(e, fig, handle)) return;
    const sel = selectedEls(fig);
    const origs = new Map<string, Element>();
    for (const el of sel) origs.set(el.id, structuredClone(el));
    // figure-v1 P5: ctrl/meta + drag on a resize handle CROPS (Figma parity) —
    // only for exactly ONE unlocked image/plot whose asset has a known
    // intrinsic size; anything else (multi-select, Scale tool, unsized asset)
    // falls back to a plain resize so the modifier never dead-ends.
    let crop: { orig: ImageElement | SemanticPlotElement | FluximgElement; disp: { width: number; height: number } } | undefined;
    if ((e.ctrlKey || e.metaKey) && $activeTool !== "scale" && sel.length === 1) {
      const el = sel[0];
      if ((el.type === "image" || el.type === "plot" || el.type === "fluximg") && !el.locked) {
        const disp = ops.assetDisplaySize($project, el.assetId);
        if (disp) crop = { orig: structuredClone(el), disp };
      }
    }
    const lp0 = localPoint(e.clientX, e.clientY, fig);
    const [ex, ey] = handlePos(handle, crop ? selectionBBox(sel) ?? overlayBox : overlayBox);
    const grab = {
      dx: handle.includes("e") || handle.includes("w") ? lp0.x - ex : 0,
      dy: handle.includes("n") || handle.includes("s") ? lp0.y - ey : 0,
    };
    const { xs, ys } = boxSnapTargets(fig.elements.filter((el) => !absentPresentationIds.has(el.id)), new Set(sel.map((el) => el.id)), { w: fig.width, h: fig.height }, fig.guides, visibleBox);
    gesture = { kind: "resize", figId: fig.id, handle, ob: { ...overlayBox }, origs, scale: $activeTool === "scale", crop, grab, xs, ys };
    gestureFig = fig;
    gestureEls = sel;
    committed = false;
    dragging = false;
    gNb = { ...overlayBox };
    liveBox = { ...overlayBox };
    hostEl.setPointerCapture(e.pointerId);
  }

  // Endpoint pivot (Figma parity): grab one end of a single selected line and
  // drag it while the other end stays put. Rotation/flip bake into the world
  // endpoints at grab (the drag then edits pure endpoint geometry — the shape
  // the model stores anyway).
  function onLineEndDown(e: PointerEvent, which: 1 | 2) {
    e.stopPropagation();
    const fig = activeFigure();
    if (!fig || !selLine) return;
    pressTone = figureTone(fig);
    const { p1, p2 } = lineWorldEndpoints(selLine);
    gesture = {
      kind: "lineEnd",
      figId: fig.id,
      id: selLine.id,
      which,
      fixed: which === 1 ? p2 : p1,
      live: structuredClone(selLine),
    };
    gestureFig = fig;
    gestureEls = [selLine];
    committed = false;
    dragging = false;
    hostEl.setPointerCapture(e.pointerId);
  }

  // Rotate handle (F2): drag rotates the selection about its bbox centre. The
  // model is updated live (from the captured originals so the delta never
  // compounds); Shift snaps the primary element's resulting angle to 15°.
  function onRotateDown(e: PointerEvent, zone: RotateZone = "n") {
    e.stopPropagation();
    const fig = activeFigure();
    if (!fig || !overlayBox) return;
    pressTone = chromeToneNow;
    const sel = selectedEls(fig);
    if (!sel.length) return;
    const cx = overlayBox.x + overlayBox.w / 2;
    const cy = overlayBox.y + overlayBox.h / 2;
    const lp = localPoint(e.clientX, e.clientY, fig);
    const startAngle = (Math.atan2(lp.y - cy, lp.x - cx) * 180) / Math.PI;
    const origs = new Map<string, Element>();
    for (const el of sel) origs.set(el.id, structuredClone(el));
    gesture = { kind: "rotate", figId: fig.id, cx, cy, startAngle, origs, zone, sx: e.clientX, sy: e.clientY };
    gestureFig = fig;
    gestureEls = sel;
    committed = false;
    dragging = false;
    rotateTip = "";
    hostEl.setPointerCapture(e.pointerId);
  }

  function startDragging() {
    if (!dragging) {
      dragging = true;
      // F5 flicker-free move: a move applies a transient GPU transform to the live
      // scene groups (no hide, no re-decode, no overlay copy), so SVG/plot/image
      // elements never blank. Resize freezes the originals + uses the overlay copy
      // (cheap geometry) EXCEPT for plots, which stay live under a transient transform
      // (resizeTransforms: re-mounting a plot copy per move was ~120 ms). Crop keeps
      // its ghost overlay for every kind. The data model stays frozen until pointer-up.
      gestureHiddenIds =
        gesture?.kind === "resize"
          ? new Set(gestureEls.filter((el) => gesture?.kind === "resize" && (gesture.crop || !transientResizeKind(el))).map((el) => el.id))
          : new Set();
    }
  }

  // The last real pointermove of a gesture, replayed when a modifier changes
  // with the pointer still (Figma updates Alt-centre / Shift-aspect at once).
  let lastMoveEvent: PointerEvent | null = null;
  function replayLastMove(k: KeyboardEvent) {
    if (!gesture || !lastMoveEvent) return;
    const m = lastMoveEvent;
    const down = k.type === "keydown";
    const synth = new PointerEvent("pointermove", {
      clientX: m.clientX, clientY: m.clientY, pointerId: m.pointerId, pointerType: m.pointerType, buttons: 1, bubbles: false,
      shiftKey: k.key === "Shift" ? down : m.shiftKey,
      altKey: k.key === "Alt" ? down : m.altKey,
      ctrlKey: m.ctrlKey, metaKey: m.metaKey,
    });
    onPointerMove(synth);
  }

  function onPointerMove(e: PointerEvent) {
    if (ink.stroke) {
      if (ink.stroke.pointer === e.pointerId) ink.preview?.move(e);
      return;
    }
    if (pencilActive && !gesture && !guideDrag) return;
    const figNode = (e.target as globalThis.Element | null)?.closest?.('[data-annotation-figure]');
    const frameId = figNode?.getAttribute('data-annotation-figure') ?? null;
    hoverFrameId = !gesture && frameId && atlasIsPicture(frameId) ? frameId : null;
    if (hoverFrameId) hoverId.set(null);
    if (gesture && e.isTrusted) lastMoveEvent = e;
    if ($figurePlacement) placementPointer = { x: e.clientX, y: e.clientY };
    // Hover does NOT postpone the zoom snapshot (2026-09-30): the quiet timer
    // restarts only on content changes and gestures. Restarting it on every
    // move meant anyone who moved the mouse and then zoomed within the quiet
    // interval — i.e. every quick zoom — got the live path.
    // Ruler-guide drag (modal — no Gesture).
    if (guideDrag) {
      onGuideDragMove(e);
      return;
    }
    // Node-edit drag (no Gesture — modal on editPathId).
    if (nodeDrag) {
      onNodeDrag(e);
      return;
    }
    if (bendDrag) {
      onBendDrag(e);
      return;
    }
    if (($activeTool === "pen" || (editPathId && editMode === "pen")) && penFigId) {
      const pf = $project.figures.find((f) => f.id === penFigId);
      if (pf) {
        const lp = localPoint(e.clientX, e.clientY, pf);
        penRaw = lp;
        if (penDrag) {
          penCursor = lp;
          penSnapRes = null;
          // pull symmetric handles out of the just-placed node → smooth node
          const n = penNodes[penDrag.i];
          let dx = lp.x - n.x;
          let dy = lp.y - n.y;
          if (e.shiftKey) ({ dx, dy } = constrain45(dx, dy));
          n.hOut = { dx, dy };
          n.hIn = { dx: -dx, dy: -dy };
          n.type = "smooth";
          penNodes = penNodes;
        } else {
          penSnapRes = penSnap(penNodes, lp, penOpts(e.shiftKey, e.altKey));
          penCursor = penSnapRes.pt;
        }
      }
    }
    // Deep-select affordance: with ctrl/meta held at rest, outline the plot
    // part a ctrl-click would drill to (Figma deep-target hover). Only ever
    // computed while the modifier is down — zero cost on plain moves.
    if (
      !gesture &&
      (e.ctrlKey || e.metaKey) &&
      !presentation?.picking &&
      !e.altKey &&
      ($activeTool === "select" || $activeTool === "scale") &&
      !editPathId
    ) {
      partHover = partHoverBox(e);
    } else if (partHover) {
      partHover = null;
    }

    const g = gesture;
    if (!g) return;

    if (g.kind === "figresize") {
      if (!dragging && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 2) return;
      dragging = true;
      // Preserve the grab offset within the generous edge hit area.
      const [x, y] = handlePos(g.handle, g.ob);
      frameDraft = computeResizeBox(g.ob, g.handle, {
        x: x + (e.clientX - g.sx) / $viewport.zoom,
        y: y + (e.clientY - g.sy) / $viewport.zoom,
      }, e.shiftKey);
      figureFramePreview.set({ id: g.figId, ...frameDraft });
      return;
    }

    if (g.kind === "pan") {
      viewport.update((v) => ({ ...v, panX: g.panX + (e.clientX - g.sx), panY: g.panY + (e.clientY - g.sy) }));
      return;
    }

    // Part move — handled before the figure lookup / main branches (mirrors the
    // early modal drags): a pure transient DOM transform, no model mutation.
    if (g.kind === "partmove") {
      // 2px client threshold: below it this stays a click (selection only).
      if (!dragging && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 2) return;
      startDragging();
      // Shift constrains to the dominant screen axis (the element move's rule).
      let cx = e.clientX, cy = e.clientY;
      if (e.shiftKey) {
        if (Math.abs(cx - g.sx) >= Math.abs(cy - g.sy)) cy = g.sy;
        else cx = g.sx;
      }
      // Writes first, reads second: one layout for the whole pick.
      for (const part of g.parts) {
        const p0 = part.inv.transformPoint(new DOMPoint(g.sx, g.sy));
        const p1 = part.inv.transformPoint(new DOMPoint(cx, cy));
        part.dx = part.baseDx + (p1.x - p0.x);
        part.dy = part.baseDy + (p1.y - p0.y);
        part.node.setAttribute("transform", [`translate(${part.dx} ${part.dy})`, part.restTransform].filter(Boolean).join(" "));
      }
      pDX = g.parts[0].dx;
      pDY = g.parts[0].dy;
      // live highlights from the moving nodes' real bounds
      const h = hostEl.getBoundingClientRect();
      const O = 2;
      partMoveBoxes = g.parts.map((part) => {
        const r = part.node.getBoundingClientRect();
        return { x: r.left - h.left - O, y: r.top - h.top - O, w: r.width + 2 * O, h: r.height + 2 * O };
      });
      return;
    }
    if (g.kind === "partmarquee") {
      const h = hostEl.getBoundingClientRect();
      const x = e.clientX - h.left, y = e.clientY - h.top;
      if (!dragging && Math.hypot(x - g.x0, y - g.y0) < 2) return;
      startDragging();
      const box = partBoxFrom({ x: g.x0, y: g.y0 }, { x, y });
      partMarqueeBox = box;
      const ids = partsInside(g.cands, box);
      const key = ids.join(",");
      if (key !== lastPartMarqueeKey) {
        lastPartMarqueeKey = key;
        const inside = new Set(ids);
        partMarqueePreview = g.cands.filter((c) => inside.has(c.partId)).map((c) => c.rect);
      }
      return;
    }

    if (g.kind === "marquee" && g.outside) retargetOutsideMarquee(g, clientToWorld(e.clientX, e.clientY));
    const fig = $project.figures.find((f) => f.id === g.figId);
    if (!fig) return;

    if (g.kind === "figmove") {
      if (!dragging && Math.hypot(e.clientX-g.sx, e.clientY-g.sy) < DRAG_SLOP) return;
      if (g.duplicate && !g.duplicated) {
        ensureCommitted();
        let id: string | null = null;
        mutate(p => {
          id = ops.duplicateFigure(p, g.figId);
          const copy = p.figures.find(f => f.id === id);
          if (copy) { copy.x = g.ox; copy.y = g.oy; }
        });
        if (!id) { cancelGesture(); return; }
        g.figId = id;
        g.duplicated = true;
        gestureFig = $project.figures.find(f => f.id === id) ?? null;
        activeFigureId.set(id);
        selectFrame(id);
        gesture = { ...g };
      }
      const rawDx = (e.clientX - g.sx) / $viewport.zoom;
      const rawDy = (e.clientY - g.sy) / $viewport.zoom;
      const lockX = e.shiftKey && Math.abs(rawDy) > Math.abs(rawDx);
      const lockY = e.shiftKey && !lockX;
      let dx = lockX ? 0 : rawDx;
      let dy = lockY ? 0 : rawDy;
      const nextGuides: { x?: number; y?: number }[] = [];
      if (!e.altKey) {
        const thr = 6 / $viewport.zoom;
        const fx = g.ox + dx;
        const fy = g.oy + dy;
        const sX = snap([fx, fx + fig.width / 2, fx + fig.width], g.xs, thr);
        const sY = snap([fy, fy + fig.height / 2, fy + fig.height], g.ys, thr);
        if (!lockX && sX.line != null) {
          dx += sX.off;
          nextGuides.push({ x: sX.line });
        }
        if (!lockY && sY.line != null) {
          dy += sY.off;
          nextGuides.push({ y: sY.line });
        }
      }
      dragging = true;
      guides = nextGuides;
      fDX = dx;
      fDY = dy;
      return;
    }

    if (g.kind === "move") {
      // Figma's drag threshold: nothing moves (and nothing snaps) until the
      // pointer has travelled DRAG_SLOP screen px; past it the full delta
      // applies, so the object catches up with the pointer rather than
      // re-basing. A click with a 1–2 px wiggle therefore leaves geometry and
      // history alone — which is what lets a click inside the box keep the
      // selection and a click on a member reduce a multi-selection to it.
      if (!dragging && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < DRAG_SLOP) return;
      const rawDx = (e.clientX - g.sx) / $viewport.zoom;
      const rawDy = (e.clientY - g.sy) / $viewport.zoom;
      // Shift constrains movement to the dominant axis (Figma-style).
      const lockAxis = e.shiftKey
        ? Math.abs(rawDx) >= Math.abs(rawDy)
          ? "x"
          : "y"
        : null;
      let dx = lockAxis === "y" ? 0 : rawDx;
      let dy = lockAxis === "x" ? 0 : rawDy;
      const nextGuides: { x?: number; y?: number }[] = [];
      const nextSpacing: typeof spacing = [];
      if (!e.altKey) {
        const thr = 6 / $viewport.zoom;
        const mx = g.ob.x + dx;
        const my = g.ob.y + dy;
        const sX = snap([mx, mx + g.ob.w / 2, mx + g.ob.w], g.xs, thr);
        const sY = snap([my, my + g.ob.h / 2, my + g.ob.h], g.ys, thr);
        // sibling bboxes for equal-spacing (F7) — excludes the moving set + hidden
        const movedIds = new Set(gestureEls.map((el) => el.id));
        const sibs = fig.elements.filter((el) => !movedIds.has(el.id) && !el.hidden && !absentPresentationIds.has(el.id)).map(visibleBox).filter((b): b is NonNullable<typeof b> => !!b);
        if (sX.line != null && lockAxis !== "y") {
          dx += sX.off;
          nextGuides.push({ x: sX.line });
        } else if (lockAxis !== "y") {
          const eg = equalGap({ x: g.ob.x + dx, y: g.ob.y + dy, w: g.ob.w, h: g.ob.h }, sibs, "h", thr);
          if (eg) {
            dx += eg.off;
            nextSpacing.push(...eg.lines);
          }
        }
        if (sY.line != null && lockAxis !== "x") {
          dy += sY.off;
          nextGuides.push({ y: sY.line });
        } else if (lockAxis !== "x") {
          const eg = equalGap({ x: g.ob.x + dx, y: g.ob.y + dy, w: g.ob.w, h: g.ob.h }, sibs, "v", thr);
          if (eg) {
            dy += eg.off;
            nextSpacing.push(...eg.lines);
          }
        }
        // Snap-to-grid (Feature 11): if no stronger snap grabbed an axis, quantize
        // the top-left to the grid.
        if ($settings.snapGrid && $settings.gridSize > 0) {
          const G = $settings.gridSize;
          if (lockAxis !== "y" && !nextGuides.some((q) => q.x != null) && !nextSpacing.length)
            dx += Math.round((g.ob.x + dx) / G) * G - (g.ob.x + dx);
          if (lockAxis !== "x" && !nextGuides.some((q) => q.y != null) && !nextSpacing.length)
            dy += Math.round((g.ob.y + dy) / G) * G - (g.ob.y + dy);
        }
      }
      // FIG-9: first real movement of an alt-drag materializes the copies now
      // (deferred from pointer-down so a bare alt-click leaves nothing behind).
      if (gestureAltDup && !altDupDone && (dx !== 0 || dy !== 0)) performAltDup(fig);
      startDragging();
      guides = nextGuides;
      spacing = nextSpacing;
      gDX = dx;
      gDY = dy;
      liveBox = { x: g.ob.x + dx, y: g.ob.y + dy, w: g.ob.w, h: g.ob.h };
      // Another figure's frame under the cursor lights up: releasing there
      // moves the selection INTO that figure (same class as the file-drop
      // target). Only the figure editor shows several frames at once.
      dropFigId = frame ? null : (moveDropTarget(g, e)?.id ?? null);
    } else if (g.kind === "resize") {
      const raw = localPoint(e.clientX, e.clientY, fig);
      const lp = { x: raw.x - g.grab.dx, y: raw.y - g.grab.dy }; // the edge follows the drag, not the pointer
      if (g.crop) {
        // Crop mode: pure per-frame math against the pointer-down snapshot —
        // NO snapping of any kind. The selection box + handles track the live
        // window (liveBox); the ghost/clip overlay draws the content.
        const res = cropRemap(g.crop.orig, g.handle, lp, { shift: e.shiftKey, alt: e.altKey }, g.crop.disp);
        if (res) {
          startDragging();
          cropRes = res;
          gNb = { x: res.x, y: res.y, w: res.width, h: res.height };
          liveBox = gNb;
          const hr = hostEl.getBoundingClientRect();
          cropChip = { x: e.clientX - hr.left, y: e.clientY - hr.top };
        }
        return;
      }
      // The Scale tool always scales uniformly; a single locked-aspect element does
      // too (no Shift needed).
      const forceAspect = g.scale || gestureEls.some(el => Math.abs(Math.sin((el.rotation ?? 0)*Math.PI/90)) > 1e-8) || (gestureEls.length === 1 && !!gestureEls[0].lockAspect);
      // Alt resizes about the centre (Figma): the opposite edge mirrors the drag.
      const keepAspect = e.shiftKey || forceAspect;
      const nb = computeResizeBox(g.ob, g.handle, lp, keepAspect, e.altKey);
      // Resizes snap like moves (Figma): the DRIVEN edge(s) take the nearest
      // smart-guide target within the move threshold, then the grid. Not under
      // aspect lock or centre mode, where one edge cannot move alone.
      const nextGuides: { x?: number; y?: number }[] = [];
      if (!keepAspect && !e.altKey) {
        const thr = 6 / $viewport.zoom;
        const G = $settings.snapGrid && $settings.gridSize > 0 ? $settings.gridSize : 0;
        if (g.handle.includes("e")) {
          const sX = snap([nb.x + nb.w], g.xs, thr);
          if (sX.line != null) { nb.w = Math.max(1, nb.w + sX.off); nextGuides.push({ x: sX.line }); }
          else if (G) nb.w = Math.max(1, Math.round((nb.x + nb.w) / G) * G - nb.x);
        } else if (g.handle.includes("w")) {
          const sX = snap([nb.x], g.xs, thr);
          const r = nb.x + nb.w;
          if (sX.line != null) { nb.x = Math.min(r - 1, nb.x + sX.off); nb.w = r - nb.x; nextGuides.push({ x: sX.line }); }
          else if (G) { nb.x = Math.min(r - 1, Math.round(nb.x / G) * G); nb.w = r - nb.x; }
        }
        if (g.handle.includes("s")) {
          const sY = snap([nb.y + nb.h], g.ys, thr);
          if (sY.line != null) { nb.h = Math.max(1, nb.h + sY.off); nextGuides.push({ y: sY.line }); }
          else if (G) nb.h = Math.max(1, Math.round((nb.y + nb.h) / G) * G - nb.y);
        } else if (g.handle.includes("n")) {
          const sY = snap([nb.y], g.ys, thr);
          const btm = nb.y + nb.h;
          if (sY.line != null) { nb.y = Math.min(btm - 1, nb.y + sY.off); nb.h = btm - nb.y; nextGuides.push({ y: sY.line }); }
          else if (G) { nb.y = Math.min(btm - 1, Math.round(nb.y / G) * G); nb.h = btm - nb.y; }
        }
      }
      startDragging();
      guides = nextGuides;
      gNb = nb;
      liveBox = nb;
    } else if (g.kind === "lineEnd") {
      // WS-1 Fix 2: fully transient pivot — the shared pure remap runs on the
      // gesture's private clone, which renders via the scene-slot override.
      // No store notify per move; ONE mutate on pointer-up commits the result.
      const lp = localPoint(e.clientX, e.clientY, fig);
      startDragging();
      lineEndpointRemap(g.live, g.which, g.fixed, lp, e.shiftKey);
      if ($settings.snapPixel) {
        g.live.x = Math.round(g.live.x);
        g.live.y = Math.round(g.live.y);
        g.live.x2 = Math.round(g.live.x2);
        g.live.y2 = Math.round(g.live.y2);
      }
      lineEndLive = { ...g.live };
    } else if (g.kind === "rotate") {
      // FIG-1: flicker-free rotate — accumulate the delta and apply a transient rotate transform
      // to the selection's LIVE scene groups (composited), committing once on release. The old
      // path mutate()'d the model every pointermove, re-running visibleByFig + re-diffing every
      // visible element each frame (janky at 1–2k elements). Mirrors the move/resize path.
      if (!dragging && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < DRAG_SLOP) return; // the same threshold as a move
      const lp = localPoint(e.clientX, e.clientY, fig);
      let delta = (Math.atan2(lp.y - g.cy, lp.x - g.cx) * 180) / Math.PI - g.startAngle;
      const base = g.origs.get(gestureEls[0]?.id ?? "")?.rotation ?? 0;
      if (e.shiftKey) delta = Math.round((base + delta) / 15) * 15 - base; // snap the primary to 15°
      startDragging();
      gRotDeg = delta;
      rotateTip = `${Math.round((((base + delta) % 360) + 360) % 360)}°`;
    } else if (g.kind === "marquee") {
      const lp = localPoint(e.clientX, e.clientY, fig);
      const r: Rect = { x: Math.min(g.x0, lp.x), y: Math.min(g.y0, lp.y), w: Math.abs(lp.x - g.x0), h: Math.abs(lp.y - g.y0) };
      marquee = r;
      const hit = new Set(g.add);
      // FIG-4: honor rotation — the empty AABB corners of a tilted element don't count.
      // P7: group-locked/-hidden members (effective state) don't marquee-select.
      for (const el of fig.elements)
        if (!effLocked(el) && !effHidden(el) && plotAwareRectIntersectsElement(r, el)) hit.add(el.id);
      // FIG-1: dragging the marquee re-ran expandGroups + every selection-dependent
      // reactive (handles, inspector, bbox) on EACH pointermove even when the hit set
      // hadn't changed. Only push a new selection when the result actually differs.
      // P7: expansion is bounded by the entered-group scope — marquee == click.
      const expanded = expandGroups($project, hit, $enteredGroupId);
      const key = [...expanded].sort().join(",");
      if (key !== lastMarqueeKey) {
        lastMarqueeKey = key;
        selection.set(expanded);
      }
    } else if (g.kind === "draw") {
      const lp = localPoint(e.clientX, e.clientY, fig);
      // Creation modifiers (F12): Shift = square/circle or 45° line; Alt = from centre.
      const { p0, p1 } = applyDrawModifiers($activeTool, { x: g.x0, y: g.y0 }, lp, e.shiftKey, e.altKey);
      preview = createDrawElement($activeTool, p0, p1, get(drawStyle));
    } else if (g.kind === "textbox") {
      const lp = localPoint(e.clientX, e.clientY, fig);
      textBox = {
        x: Math.min(g.x0, lp.x),
        y: Math.min(g.y0, lp.y),
        w: Math.abs(lp.x - g.x0),
        h: Math.abs(lp.y - g.y0),
      };
    }
  }

  function onPointerUp(e: PointerEvent) {
    if (ink.stroke) { endStroke(e); return; }
    // End a ruler-guide drag (modal — no Gesture).
    if (guideDrag) {
      finishGuideDrag(e);
      return;
    }
    // End a node-edit drag (modal — no Gesture).
    if (nodeDrag) {
      finishNodeDrag(e);
      return;
    }
    if (bendDrag) {
      finishBendDrag(e);
      return;
    }
    // End a pen handle-drag; the node (with its handles) stays for the next click.
    if (penDrag) {
      penDrag = null;
      try {
        hostEl.releasePointerCapture(e.pointerId);
      } catch {}
      return;
    }
    const g = gesture;
    if (!g) return;

    if (g.kind === "figresize" && frameDraft) {
      const box = frameDraft;
      if (box.x !== g.ob.x || box.y !== g.ob.y || box.w !== g.ob.w || box.h !== g.ob.h) {
        ensureCommitted();
        mutateFigure(g.figId, p => ops.resizeFigureFrame(p, g.figId, box));
      }
    } else if (g.kind === "move") {
      const target = dragging && !frame ? moveDropTarget(g, e) : null;
      if (target) {
        // Released over ANOTHER figure's frame: the selection changes figure
        // (Figma re-parents to the frame under the cursor) — one undo entry,
        // world position kept, the frames' offset folded into local x/y by the
        // shared op. Unscoped mutate: two figures change.
        ensureCommitted();
        const ids = [...g.origs.keys()];
        const snapPx = $settings.snapPixel;
        mutate((p) => {
          const moved = new Set(ops.moveElementsToFigure(p, ids, target.id, { dx: gDX, dy: gDY }));
          if (!snapPx || !moved.size) return;
          const f = p.figures.find((ff) => ff.id === target.id);
          for (const el of f?.elements ?? []) {
            if (!moved.has(el.id)) continue;
            el.x = Math.round(el.x);
            el.y = Math.round(el.y);
          }
        });
        // The selection now lives on the target: make it the active figure so
        // the Layers panel, Alt+C and every "active figure" chord follow it,
        // and drop an entered-group scope the move left behind.
        activeFigureId.set(target.id);
        const scope = $enteredGroupId;
        if (scope && !target.groups?.[scope]) enteredGroupId.set(null);
      } else if (dragging && (gDX !== 0 || gDY !== 0)) {
        ensureCommitted();
        mutateFigure(g.figId, (p) => {
          const f = p.figures.find((ff) => ff.id === g.figId);
          if (!f) return;
          for (const el of f.elements) {
            const o = g.origs.get(el.id);
            if (o) {
              el.x = o.x + gDX;
              el.y = o.y + gDY;
              if ($settings.snapPixel) {
                el.x = Math.round(el.x);
                el.y = Math.round(el.y);
              }
            }
          }
        });
        // Remember the last move offset so Ctrl+D repeats the same step (F4) —
        // whether it was an alt-drag-copy or a plain move of the selection.
        lastDupOffset.set({ dx: gDX, dy: gDY });
      } else if (pendingShiftToggle) {
        // It was a shift-CLICK (no real drag) on an already-selected element:
        // now apply the deferred toggle (deselect it / its unit at the scope).
        const grp = expandGroups($project, new Set([pendingShiftToggle]), $enteredGroupId);
        selection.update((s) => {
          const n = new Set(s);
          for (const id of grp) n.delete(id);
          return n;
        });
      } else if (pendingClickSelect) {
        // A plain CLICK: select the object under the pointer (the one beneath
        // the selection's box, or the one member of a multi-selection).
        selection.set(pendingClickSelect);
        partSelection.set(null);
      }
    } else if (g.kind === "resize" && g.crop && dragging && cropRes) {
      // Crop: ONE commit writing {x,y,width,height,crop} through the shared
      // pure op (content-pinned — reproduces cropRes exactly from the same
      // fixed mapping). No snapPixel: rounding the box without re-deriving the
      // window would unpin the content.
      const res = cropRes;
      const targetId = g.crop.orig.id;
      ensureCommitted();
      mutateFigure(g.figId, (p) => ops.setCrop(p, targetId, res.crop));
    } else if (g.kind === "resize" && gNb && dragging) {
      const nb = gNb;
      ensureCommitted();
      // Which box axes this handle drives (text sizing transitions key off it:
      // width-only drag → wrap mode, any height drag → fixed box).
      const axes = { w: g.handle !== "n" && g.handle !== "s", h: g.handle !== "e" && g.handle !== "w" };
      mutateFigure(g.figId, (p) => {
        const f = p.figures.find((ff) => ff.id === g.figId);
        if (!f) return;
        for (const el of f.elements) {
          const o = g.origs.get(el.id);
          if (o) {
            remapResize(el,o,g,nb);
          }
        }
      });
    } else if (g.kind === "draw" && preview) {
      const b = elementBBox(preview);
      const el = preview;
      if (b.w > 2 || b.h > 2) {
        beginGesture();
        mutateFigure(g.figId, (p) => {
          const f = p.figures.find((ff) => ff.id === g.figId);
          if (!f) return;
          // WP 3.2: a line drawn from one shape to another is a connector: each end released on a (different) shape sticks to it
          if (el.type === "line" && stickConnectors) {
            // on a shape an end connects to its outline; on a plot / image / 3D / video (or with Ctrl/⌘ held) it keeps the spot it was drawn to
            const { p1, p2 } = lineWorldEndpoints(el), a = attachTargetAt(f.elements, p1), z = attachTargetAt(f.elements, p2), exact = e.ctrlKey || e.metaKey;
            const byId = (id: string) => f.elements.find((x) => x.id === id)!;
            const start = a && a !== z ? stickEnd(byId(a), p1, exact) : undefined, end = z && z !== a ? stickEnd(byId(z), p2, exact) : undefined;
            if (start || end) el.attach = { ...(start ? { start } : {}), ...(end ? { end } : {}) };
          }
          f.elements.push(el);
        });
        selectOnly(el.id);
      }
      activeTool.set("select");
    } else if (g.kind === "textbox") {
      // A real drag (past the same 2px the shape tools use) draws a paragraph
      // box: auto-h at the dragged width, so typing wraps there. Anything less
      // is the click it always was — a hugging label at the press point.
      const drawn = textBox && textBox.w > 2 && textBox.h > 2 ? textBox : null;
      // Capture/demo hook (FLUX-059): globalThis.__fluxDrawStyle overrides the T tool's style
      // (e.g. { fontSize: 24 }) and a one-shot globalThis.__fluxTextAt pins the next label's
      // anchor to exact figure coordinates. Both unset in normal use.
      const hook = globalThis as { __fluxDrawStyle?: Partial<import("./store").DrawStyle>; __fluxTextAt?: { x: number; y: number } | null };
      const style = { ...get(drawStyle), ...(hook.__fluxDrawStyle ?? {}) };
      const at = !drawn && hook.__fluxTextAt ? hook.__fluxTextAt : null;
      if (at) hook.__fluxTextAt = null;
      const el = drawn
        ? createTextElement({ x: drawn.x, y: drawn.y }, style, { width: drawn.w, height: drawn.h })
        : createTextElement(at ?? { x: g.x0, y: g.y0 }, style);
      const figId = g.figId;
      textEdits.run(() => mutate((p) => p.figures.find((f) => f.id === figId)?.elements.push(el)));
      selectOnly(el.id);
      activeTool.set("select");
      startEdit(el);
    } else if (g.kind === "figmove" && dragging && (fDX !== 0 || fDY !== 0)) {
      ensureCommitted();
      mutateFigure(g.figId, (p) => {
        const f = p.figures.find((ff) => ff.id === g.figId);
        if (f) {
          f.x = g.ox + fDX;
          f.y = g.oy + fDY;
        }
      });
    } else if (g.kind === "partmove") {
      if (dragging) {
        // ONE undo step for the whole pick. The mount signature includes
        // overrides, so the commit re-clones each plot once — replacing the
        // transiently-mutated nodes with pristine clones carrying the new
        // translates. Below the threshold this was a click: DOM untouched.
        ensureCommitted();
        const parts = g.parts.map((part) => ({ elementId: part.elementId, partId: part.partId, dx: part.dx, dy: part.dy }));
        const write = (p: Project) => {
          for (const q of parts) ops.setPartOverride(p, q.elementId, q.partId, { dx: q.dx, dy: q.dy });
        };
        const figIds = new Set(parts.map((q) => findElement($project, q.elementId)?.figure.id ?? g.figId));
        if (figIds.size === 1) mutateFigure([...figIds][0], write);
        else mutate(write);
      } else if (g.toggleOnClick) {
        // A Shift-CLICK (no drag) on an already-picked part drops it from the
        // pick; the last part leaving keeps the whole plot selected.
        const t = g.toggleOnClick;
        const rest = get(partSelections).filter((p) => !(p.elementId === t.elementId && p.partId === t.partId));
        if (rest.length) selection.set(new Set(rest.map((p) => p.elementId)));
        setPartSelections(rest);
      }
    } else if (g.kind === "partmarquee") {
      if (dragging && partMarqueeBox) {
        const ids = partsInside(g.cands, partMarqueeBox);
        const picked = [...g.keep, ...ids.map((partId) => ({ elementId: g.elementId, partId }))];
        if (picked.length) {
          selection.set(new Set([...g.keepEls, ...picked.map((p) => p.elementId)]));
          setPartSelections(picked);
        }
        // Nothing inside: the whole plot stays selected (set at the press);
        // with Shift the pick is simply unchanged.
      } else if (g.shift) {
        // Ctrl+Shift-CLICK on the whitespace: toggle the whole plot in the
        // selection (the shift-click rule); its parts leave with it.
        selection.update((s) => {
          const n = new Set(s);
          if (n.has(g.elementId)) n.delete(g.elementId);
          else n.add(g.elementId);
          return n;
        });
      }
    } else if (g.kind === "rotate" && dragging && gRotDeg !== 0) {
      // FIG-1: commit the transient rotate once. The model is still at the pre-rotation state
      // (we only showed a live transform), so a single rotateAbout with the accumulated delta —
      // about the same figure-local pivot — yields the final orbit+spin, matching the preview.
      ensureCommitted();
      mutateFigure(g.figId, (p) => {
        const f = p.figures.find((ff) => ff.id === g.figId);
        if (!f) return;
        rotateAbout(f.elements.filter((el) => g.origs.has(el.id)), { x: g.cx, y: g.cy }, gRotDeg);
      });
    } else if (g.kind === "lineEnd" && dragging && lineEndLive) {
      // WS-1 Fix 2: single commit of the accumulated transient pivot.
      const live = lineEndLive;
      ensureCommitted();
      mutateFigure(g.figId, (p) => {
        const f = p.figures.find((ff) => ff.id === g.figId);
        const el = f?.elements.find((x) => x.id === g.id);
        if (!el || el.type !== "line") return;
        el.x = live.x;
        el.y = live.y;
        el.x1 = live.x1;
        el.y1 = live.y1;
        el.x2 = live.x2;
        el.y2 = live.y2;
        el.width = live.width;
        el.height = live.height;
        el.rotation = live.rotation;
        delete el.flipX;
        delete el.flipY;
        // WP 3.2: the dragged end is free, or sticks to the shape it was released on (Settings: Connectors stick)
        const which = g.which === 1 ? "start" : "end", other = isLineAttach(el.attach) ? el.attach[which === "start" ? "end" : "start"] : undefined;
        detachEnd(el, which);
        const tip = lineWorldEndpoints(el)[g.which === 1 ? "p1" : "p2"];
        const to = stickConnectors ? attachTargetAt(f!.elements, tip, { exclude: el.id }) : null;
        const onto = to && to !== other?.to ? f!.elements.find((x) => x.id === to) : undefined;
        if (onto) el.attach = { ...(isLineAttach(el.attach) ? el.attach : {}), [which]: stickEnd(onto, tip, e.ctrlKey || e.metaKey) };
      });
    } else if (g.kind === "marquee") {
      // P7: a plain background CLICK (no real marquee — the box never grew past
      // click slop) exits the entered-group scope entirely (Figma: background
      // click = full exit). A real marquee drag keeps the scope it selected in.
      const moved = marquee && (marquee.w * $viewport.zoom > 3 || marquee.h * $viewport.zoom > 3);
      if (g.bgClick && !moved) enteredGroupId.set(null);
    }

    // Reset all transient state in one batch -> single clean scene render.
    finishGesture(checkpoint);
    resetGestureTransients();
    try {
      hostEl.releasePointerCapture(e.pointerId);
    } catch {}
  }

  /** Drop every piece of in-flight gesture state (shared by pointer-up commit and
   *  Esc-cancel) — one batch → a single clean scene render. */
  function resetGestureTransients() {
    frameDraft = null;
    figureFramePreview.set(null);
    dropFigId = null;
    checkpoint = null;
    duplicateSelection = null;
    committed = false;
    preview = null;
    marquee = null;
    textBox = null;
    guides = [];
    spacing = [];
    liveBox = null;
    rotateTip = "";
    gDX = 0;
    gDY = 0;
    gRotDeg = 0;
    fDX = 0;
    fDY = 0;
    pDX = 0;
    pDY = 0;
    partMoveBoxes = [];
    partMarqueeBox = null;
    partMarqueePreview = [];
    cropRes = null;
    cropChip = null;
    gNb = null;
    lineEndLive = null;
    gestureEls = [];
    gestureFig = null;
    gestureHiddenIds = new Set();
    dragging = false;
    gestureAltDup = false;
    pendingShiftToggle = null;
    pendingClickSelect = null;
    lastMoveEvent = null;
    pressTone = "dark";
    gesture = null;
  }

  /** FIG-12: abort the in-flight gesture (Esc). Transient kinds (move/resize/
   *  figmove/rotate/marquee/pan/draw) never touched the model — dropping the
   *  transients IS the cancel. Alt-drag-copy duplicated the model at first move
   *  (one beginGesture entry) → roll that back. The eventual pointerup finds
   *  gesture === null and no-ops; capture releases implicitly with it. */
  function cancelGesture(): boolean {
    if (abortStroke()) return true;
    if (!gesture && !guideDrag && !nodeDrag && !bendDrag && !penDrag) return false;
    if (penDrag) resetPenState();
    const nodeBaseline = nodeDrag?.orig ?? bendDrag?.orig;
    if (checkpoint) rollbackGesture(checkpoint);
    if (duplicateSelection) selection.set(duplicateSelection);
    if (nodeBaseline) editNodes = nodeBaseline.map(cloneNode);
    nodeDrag = null;
    bendDrag = null;
    guideDrag = null;
    // Endpoint pivot is transient (WS-1 Fix 2) — dropping lineEndLive IS the
    // cancel; the model was never touched.
    if (gesture?.kind === "draw" || gesture?.kind === "textbox") activeTool.set("select");
    // Part move mutated the live nodes' transforms transiently — put them back.
    if (gesture?.kind === "partmove" && dragging) {
      for (const part of gesture.parts) {
        if (part.baseTransform) part.node.setAttribute("transform", part.baseTransform);
        else part.node.removeAttribute("transform");
      }
    }
    resetGestureTransients();
    return true;
  }

  // FIG-12: expose the abort to the global Esc handler while this canvas is mounted.
  onMount(() => {
    gestureCancelHook.fn = cancelGesture;
    return () => {
      cancelGesture();
      textEdits.finish();
      if (gestureCancelHook.fn === cancelGesture) gestureCancelHook.fn = null;
    };
  });

  // --- keyboard (space-pan, pen finish; global shortcuts live in keyboard.ts) ---
  function onKeyDown(e: KeyboardEvent) {
    if (yieldsToShellModal(e) || isAnnotateChord(e)) return;
    if (e.defaultPrevented || (e.target instanceof HTMLElement && (e.target.closest('.animator, [data-command-scope="animation"]') || (get(modelOrbit) && e.target.closest('[data-command-scope="model3d-orbit"]'))))) return;
    // Browsing the Plots rail: its keys (and held Space / Alt) are not the canvas's pan/caliper.
    if (inPlotsRailScope(e)) return;
    const t = e.target as HTMLElement;
    const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable;
    if (get(alignArrange)) { spaceDown = false; return; }
    if (e.code === "Space" && !typing) {
      // Pan even just after clicking the Pencil button. A Space keyup on
      // that still-focused button would otherwise open its menu as well.
      if (pencilActive && t.closest?.(".toolbar .tools")) e.preventDefault();
      if (!spaceDown) spaceDown = true;
    }
    if (e.key === "Alt") altDown = true; // caliper (measure) mode
    if ((e.key === "Alt" || e.key === "Shift") && gesture) replayLastMove(e); // modifiers apply at once mid-gesture
    if (e.key === "Control") ctrlDown = true; // bend affordance in node-edit
    if (typing) return;
    if (e.key === "Escape" && cancelGesture()) { e.preventDefault(); return; }
    // An image's live board takes its own keys (live/keys.ts): with it open, Shift+R is its movie, not the rulers, and
    // Shift+G walks its calibration bar, not the grid. The modifier tracking above (held Space pans) still runs.
    if (liveKeyOwner(e) === "board") return;

    // Shift+R toggles the rulers (Feature 11).
    if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && e.code === "KeyR") {
      e.preventDefault();
      settings.update((s) => ({ ...s, showRulers: !s.showRulers }));
      return;
    }

    // Shift+G toggles the background grid (Ctrl+Shift+G is taken by ungroup).
    if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && e.code === "KeyG") {
      e.preventDefault();
      settings.update((s) => ({ ...s, showGrid: !s.showGrid }));
      return;
    }

    // Node-edit mode owns the keyboard (keyboard.ts yields on nodeEditId).
    // Sub-mode hotkeys: v edit · p pen · d delete. Esc ladders out: cancel
    // draft → back to edit → exit node-edit. Enter finishes a pen draft
    // (staying in pen mode) or exits.
    if (editPathId) {
      const k = e.key.toLowerCase();
      const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
      if (e.key === "Escape") {
        e.preventDefault();
        if (editMode === "pen" && penNodes.length) resetPenState();
        else if (editMode !== "edit") setEditMode("edit");
        else exitNodeEdit();
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (editMode === "pen" && penNodes.length >= 2) finishPenDraft(null);
        else if (editMode === "pen" && penNodes.length) resetPenState();
        else exitNodeEdit();
      } else if (plain && k === "v") {
        e.preventDefault();
        setEditMode("edit");
      } else if (plain && k === "p") {
        e.preventDefault();
        setEditMode("pen");
      } else if (plain && k === "d") {
        e.preventDefault();
        setEditMode("delete");
      } else if ((e.key === "Delete" || e.key === "Backspace") && editMode === "edit") {
        e.preventDefault();
        deleteEditNodes();
      } else if ((e.metaKey || e.ctrlKey) && k === "a" && editMode === "edit") {
        e.preventDefault();
        editSel = new Set(editNodes.map((_, i) => i));
      } else if ((e.key === "Shift" || e.key === "Alt") && editMode === "pen" && penRaw && !penDrag) {
        // live re-snap of the sub-mode draft preview (the tool's block below
        // is unreachable while editPathId is set)
        penSnapRes = penSnap(penNodes, penRaw, penOpts(e.shiftKey, e.altKey));
        penCursor = penSnapRes.pt;
      }
      return;
    }

    // Pen authoring: Enter finishes (open), Esc cancels. Shift/Alt re-snap the
    // preview live (constrain / disable-assist) without waiting for a move.
    if (penNodes.length) {
      if (e.key === "Enter") {
        e.preventDefault();
        finishPen(false);
      } else if (e.key === "Escape") {
        resetPenState();
      } else if ((e.key === "Shift" || e.key === "Alt") && penRaw && !penDrag) {
        penSnapRes = penSnap(penNodes, penRaw, penOpts(e.shiftKey, e.altKey));
        penCursor = penSnapRes.pt;
      }
      return;
    }

    // Enter node-edit on a single selected path (Figma: Enter to edit vertices).
    if (e.key === "Enter" && $selection.size === 1) {
      const id = [...$selection][0];
      const f = findElement($project, id);
      if (f && f.element.type === "path" && !effLocked(f.element)) {
        e.preventDefault();
        enterNodeEdit(id);
      }
    }
  }
  // Releasing E halfway through a move must finish that move, not cancel
  // it by changing tools. Return before the next press in every other case.
  let resumePencil = false;
  function releaseSelect() {
    if (frame || !paneActive || !pencilSession.selecting) return;
    pencilSession.selecting = false;
    resumePencil = true;
  }
  $: if (resumePencil && !gesture && !guideDrag && !nodeDrag && !bendDrag) {
    resumePencil = false;
    if ($activeTool === "select" && !frame && paneActive) activeTool.set("pencil");
  }
  function onKeyUp(e: KeyboardEvent) {
    if (e.code === "KeyE") releaseSelect();
    if (e.code === "Space") spaceDown = false;
    if ((e.key === "Alt" || e.key === "Shift") && gesture) replayLastMove(e); // modifiers apply at once mid-gesture
    if (e.key === "Alt") altDown = false;
    if (e.key === "Control") ctrlDown = false;
    if ((e.key === "Control" || e.key === "Meta") && partHover) partHover = null;
    if ((e.key === "Shift" || e.key === "Alt") && penNodes.length && penRaw && !penDrag) {
      penSnapRes = penSnap(penNodes, penRaw, penOpts(e.shiftKey, e.altKey));
      penCursor = penSnapRes.pt;
    }
  }
  function onWinBlur() {
    cancelGesture();
    releaseSelect();
    endPress();
    spaceDown = false;
    altDown = false; // don't leave the caliper stuck on if focus leaves mid-hold
    ctrlDown = false;
    partHover = null;
  }

  let prevTool = $activeTool;
  $: if ($activeTool !== prevTool) {
    cancelGesture();
    if (prevTool === "pen" && penNodes.length >= 2) finishPen(false, $activeTool !== "pencil");
    else if (prevTool === "pen") resetPenState();
    // A toolbar tool pick while node-editing (keyboard can't — it yields)
    // leaves the mode; sub-modes and drafts reset with it.
    if (editPathId && $activeTool !== "select") exitNodeEdit();
    if (prevTool === "pencil") pencilMenuOpen.set(false);
    if ($activeTool !== "select") pencilSession.selecting = false;
    if ($activeTool === "pencil") {
      hoverId.set(null);
      hoverFrameId = null;
      partHover = null;
      if ($selection.size || $selectedFrameId || $enteredGroupId || $figureSelection.size) clearSelection();
    }
    prevTool = $activeTool;
  }

  // P7: the element under the last pointerdown (nulled by background downs).
  // Pointer capture (beginMove captures on every element pointerdown) retargets
  // real-mouse click/dblclick compatibility events to the HOST — a per-element
  // on:dblclick never fires from a real mouse — so the host handler resolves
  // the double-clicked element from this record instead.
  let lastDownEl: { id: string; t: number } | null = null;

  function onDblClick(e: MouseEvent) {
    if (pencilActive) return;
    // Chromium pointerdown.detail is zero even for the second click. Remove
    // only that exactly coincident, handle-free terminal click before finish;
    // intentional short segments (and curved coincident nodes) survive.
    if (penNodes.length >= 2) {
      const last = penNodes.at(-1)!;
      const previous = penNodes.at(-2)!;
      const hasHandle = [last.hIn, last.hOut].some(h => h && (h.dx !== 0 || h.dy !== 0));
      if (last.x === previous.x && last.y === previous.y && !hasHandle) penNodes = penNodes.slice(0, -1);
    }
    if (editPathId) {
      // pen sub-mode: double-click finishes the draft (open / extend-merge)
      if (editMode === "pen" && penNodes.length >= 2) finishPenDraft(null);
      return; // node markers/segments handle their own dblclicks otherwise
    }
    if (penNodes.length >= 2) {
      finishPen(false);
      return;
    }
    // P7: group-enter / member drill for real-mouse double-clicks (the second
    // click's pointerdown recorded the element; see lastDownEl above).
    if (lastDownEl && performance.now() - lastDownEl.t < 600) {
      const f = findElement($project, lastDownEl.id);
      if (f && onElementDblClick(e, f.element, f.figure)) return;
    }
    // Double-click to edit: text → inline editor; path → node-edit mode.
    const ids = [...$selection];
    if (ids.length === 1) {
      const f = findElement($project, ids[0]);
      if (f && f.element.type === "text") startEdit(f.element);
      else if (f && f.element.type === "path" && !effLocked(f.element)) enterNodeEdit(ids[0]);
    }
  }

  // P7: double-click on an element descends the group hierarchy ONE level
  // (Figma "enter group"). The hit element's UNIT at the current scope decides:
  //  - a GROUP unit → enter it (enteredGroupId) and select the next-level unit
  //    under the cursor — nested groups drill progressively, one dblclick per
  //    level;
  //  - the element itself → text starts the inline edit here (as before);
  //    plots descend to the PART under the cursor (ctrl-click is the one-shot
  //    deep select; see onElementDown);
  //    paths keep the selection-based node-edit entry in onDblClick.
  // Returns true when it consumed the double-click. Called from the host
  // handler (real mice, via lastDownEl) AND from the per-element on:dblclick
  // (synthetic dispatches in tests) — stopPropagation keeps the two disjoint.
  function onElementDblClick(e: MouseEvent, el: Element, fig: Figure): boolean {
    if (editPathId) return false;
    if ($activeTool !== "select" && $activeTool !== "scale") return false;
    if (effLocked(el)) return false;
    const unit = unitOf(fig, el, $enteredGroupId);
    if (unit.groupId && !e.shiftKey && !e.altKey) {
      e.stopPropagation();
      enteredGroupId.set(unit.groupId);
      selection.set(expandGroups($project, new Set([el.id]), unit.groupId));
      partSelection.set(null);
      return true;
    }
    // A 3D fluxplot descends like a 2D one: double-clicking its furniture (a
    // label, legend, colorbar, scale bar) selects that part; the mesh orbits.
    if (el.type === "model3d" && unit.groupId === null && !e.shiftKey && !e.altKey) {
      e.stopPropagation();
      const pid = model3dPartAtPoint(el.id, e);
      if (pid) {
        partSelection.set({ elementId: el.id, partId: pid });
        if (!$selection.has(el.id)) selection.set(new Set([el.id]));
        return true;
      }
      requestModelOrbit(el.id);
      return true;
    }
    // Double-clicking an image goes inside it: its live view (the same door R opens).
    if (el.type === "fluximg" && unit.groupId === null && !e.shiftKey && !e.altKey) {
      e.stopPropagation();
      if (!$selection.has(el.id) || $selection.size !== 1) selection.set(new Set([el.id]));
      const reason = fluximgLiveUnavailable(el.id);
      if (reason) pushToast("info", reason); else openFluximgLive(el.id);
      return true;
    }
    if (el.type === "text" && unit.groupId === null) {
      e.stopPropagation();
      startEdit(el);
      return true;
    }
    // Double-click DESCENDS into a semantic plot (Figma enter-children): drill
    // the real part under the cursor — the modifier-free path to a part now
    // that a plain click always selects the whole plot (ctrl-click = one-shot
    // deep select). Scaffold hits leave the whole plot selected.
    if (el.type === "plot" && unit.groupId === null && !e.shiftKey && !e.altKey) {
      const pid = partAtPoint(el, e);
      if (pid && !isScaffoldPart($plotManifests[el.assetId], pid)) {
        e.stopPropagation();
        partSelection.set({ elementId: el.id, partId: pid });
        if (!$selection.has(el.id)) selection.set(new Set([el.id]));
        return true;
      }
    }
    return false;
  }

  // --- drop targets: OS files (from the file explorer) + the element drag ---
  // The lit frame — shared by the file drop and the cross-figure element move
  // (both mean "this frame will receive what you are holding").
  let dropFigId: string | null = null;
  function figureAtWorld(wx: number, wy: number): Figure | null {
    const holds = (f: Figure) => wx >= f.x && wx <= f.x + f.width && wy >= f.y && wy <= f.y + f.height;
    // Frame mode (the slide editor) shows ONE figure. The deck's other slides are figures of the same canvas at the same place, unseen:
    // the first of them used to win every hit test, so a plot dragged from the rail (or a file dropped) onto slide 5 landed on slide 1.
    if (frame) { const shown = canvasFigures.find((f) => f.id === $activeFigureId); return shown && holds(shown) ? shown : null; }
    return canvasFigures.find(holds) ?? null;
  }
  function figureAt(clientX: number, clientY: number): Figure | null {
    const w = clientToWorld(clientX, clientY);
    return figureAtWorld(w.x, w.y);
  }
  /** The OTHER figure under the cursor during an element move — the frame the
   *  selection would join on release — or null while over its own figure /
   *  empty canvas. Pointer-based like Figma (not the dragged box's centre), so
   *  the lit frame is always the one the cursor is in. No layout read: the
   *  world point comes from the pointerdown sample plus the client delta. */
  function moveDropTarget(g: Extract<Gesture, { kind: "move" }>, e: PointerEvent): Figure | null {
    const z = $viewport.zoom;
    const f = figureAtWorld(g.wx + (e.clientX - g.sx) / z, g.wy + (e.clientY - g.sy) / z);
    return f && f.id !== g.figId ? f : null;
  }
  function onDragOver(e: DragEvent) {
    if (!e.dataTransfer) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    dropFigId = figureAt(e.clientX, e.clientY)?.id ?? null;
  }
  function onDragLeave(e: DragEvent) {
    const rel = e.relatedTarget as Node | null;
    if (!rel || !hostEl.contains(rel)) dropFigId = null;
  }
  function onDrop(e: DragEvent) {
    e.preventDefault();
    const fig = figureAt(e.clientX, e.clientY);
    dropFigId = null;
    const files = [...(e.dataTransfer?.files ?? [])];
    if (!files.length) return;
    // No silent failures: a drop that misses every figure used to vanish, and the
    // fire-and-forget import swallowed read/decode errors.
    if (!fig) {
      pushToast("info", "Drop onto a figure to import");
      return;
    }
    // The drop point (figure-local): a TIFF's asking surface stands there and the image lands there.
    const w = clientToWorld(e.clientX, e.clientY);
    importDroppedFiles(files, fig.id, { x: w.x - fig.x, y: w.y - fig.y }).catch((err) =>
      pushToast("error", "Import failed", { detail: errMsg(err) }),
    );
  }

  $: tiffAskFig = $tiffAsk && paneActive ? $project.figures.find((f) => f.id === $tiffAsk!.figureId) ?? null : null;
  $: af = $project.figures.find((f) => f.id === $activeFigureId) ?? null;
  $: displayBox = ($arrangementPreview?.figureId === $activeFigureId ? $arrangementPreview.plan.bounds : null) ?? liveBox ?? overlayBox; // figure-local, active figure

  // A selection made entirely of locked elements (only reachable via the Layers
  // panel) shows its box but NO resize/rotate handles — locked elements can't be
  // transformed on the canvas. P7: an ancestor group's padlock counts.
  $: selLocked = (() => {
    if (!af) return false;
    void effState;
    void absentPresentationIds;
    const els = af.elements.filter((e) => $selection.has(e.id));
    return els.length > 0 && els.every((e) => effLocked(e));
  })();

  // Figma-parity line editing: a SINGLE selected line/arrow gets two endpoint
  // handles instead of the 8-handle bbox (which degenerates to a zero-area box
  // for axis-aligned lines and only bbox-scales). Dragging one endpoint pivots
  // the line about the fixed other.
  $: selLine = (() => {
    if (!af || selLocked || $selection.size !== 1) return null;
    const el = af.elements.find((e) => $selection.has(e.id));
    return el && el.type === "line" ? el : null;
  })();
  $: lineEndsScreen =
    selLine && af
      ? (() => {
          // WS-1 Fix 2: during a transient pivot the handles track the live clone.
          const { p1, p2 } = lineWorldEndpoints(lineEndLive ?? selLine);
          const s = (p: { x: number; y: number }) => ({
            x: $viewport.panX + (af!.x + p.x) * $viewport.zoom,
            y: $viewport.panY + (af!.y + p.y) * $viewport.zoom,
          });
          return { a: s(p1), b: s(p2) };
        })()
      : null;

  // Figma-style hover outline: a thin accent box around whatever a click would
  // select (the hovered element, expanded to its whole group). Suppressed while
  // dragging, editing, read-only (caption), with a non-select tool, or when the
  // hovered thing is already selected (the selection box already shows it).
  let hoverFrameId: string | null = null;
  $: hoverFrame = (void $atlasView, !gesture && !dragging && !zoomUnsettled && !editingId && !editPathId && !presentation?.picking &&
    ($activeTool === 'select' || $activeTool === 'scale') && hoverFrameId && atlasIsPicture(hoverFrameId)
    ? canvasFigures.find(f => f.id === hoverFrameId) ?? null : null);
  $: hoverInfo = (() => {
    void $atlasView; void atlasActive;
    void $plotBoundsRevision;
    if (
      !$hoverId ||
      zoomUnsettled || // artwork moving under a stationary pointer is not a new hover target
      gesture ||
      dragging ||
      editingId ||
      editPathId ||
      ($activeTool !== "select" && $activeTool !== "scale") ||
      $selection.has($hoverId) ||
      presentation?.picking // an embedded picker draws its own hover
    )
      return null;
    const found = findElement($project, $hoverId);
    if (!found || atlasIsPicture(found.figure.id)) return null;
    // Don't preview-outline a locked/hidden element (own flag OR an ancestor
    // group's, P7) — a click won't select it.
    void effState;
    void absentPresentationIds;
    if (effLocked(found.element) || effHidden(found.element)) return null;
    // P7: preview the unit a click would select — bounded by the entered scope.
    const grp = expandGroups($project, new Set([$hoverId]), $enteredGroupId);
    const b = plotAwareSelectionBBox(found.figure.elements.filter((e) => grp.has(e.id) && !absentPresentationIds.has(e.id)));
    if (!b) return null;
    // Outset ~1.5px (screen) so the outline sits just outside the element's own
    // border and stays visible even on a same-hue shape (Figma-style).
    const O = 1.5;
    // Figma-style for strokes: a hovered SINGLE line/path shows a TRACE of its
    // own geometry (accent over the stroke), not the bounding box — the box
    // appears on selection. Groups and box-like elements keep the box preview.
    const el = found.element;
    const single = grp.size === 1;
    const trace =
      single && (el.type === "path" || el.type === "line")
        ? {
            d:
              el.type === "path"
                ? el.d
                : `M ${el.x1} ${el.y1} L ${el.x2} ${el.y2}`,
            // full element transform — a rotated/flipped path must trace its
            // RENDERED pose, not the unrotated one
            tf: elOverlayTransform($viewport, { x: found.figure.x, y: found.figure.y }, el),
          }
        : null;
    return {
      x: $viewport.panX + (found.figure.x + b.x) * $viewport.zoom - O,
      y: $viewport.panY + (found.figure.y + b.y) * $viewport.zoom - O,
      w: b.w * $viewport.zoom + 2 * O,
      h: b.h * $viewport.zoom + 2 * O,
      trace,
    };
  })();

  // WP 3.2: the shapes a dragged or drawn line end would stick to, outlined while the end is held over them (screen px)
  $: attachCandidates = (() => {
    const g = gesture;
    if (!stickConnectors || !g || (g.kind !== "lineEnd" && g.kind !== "draw")) return [];
    const fig = $project.figures.find((f) => f.id === g.figId);
    if (!fig) return [];
    const tips: { x: number; y: number }[] = [];
    let exclude: string | undefined;
    if (g.kind === "lineEnd" && lineEndLive && dragging) { tips.push(lineWorldEndpoints(lineEndLive)[g.which === 1 ? "p1" : "p2"]); exclude = lineEndLive.id; }
    else if (g.kind === "draw" && preview?.type === "line") { const e = lineWorldEndpoints(preview); tips.push(e.p1, e.p2); }
    const ids = [...new Set(tips.map((p) => attachTargetAt(fig.elements, p, { exclude })).filter((x): x is string => !!x))];
    if (g.kind === "draw" && ids.length === 1 && tips.every((p) => attachTargetAt(fig.elements, p) === ids[0])) return []; // both ends on one shape: not a connector
    return ids.flatMap((id) => {
      const el = fig.elements.find((e) => e.id === id), b = el ? plotAwareSelectionBBox([el]) : null;
      return b ? [{ x: $viewport.panX + (fig.x + b.x) * $viewport.zoom - 3, y: $viewport.panY + (fig.y + b.y) * $viewport.zoom - 3, w: b.w * $viewport.zoom + 6, h: b.h * $viewport.zoom + 6 }] : [];
    });
  })();

  // Overlay geometry in SCREEN px. These must reference $viewport directly so
  // Svelte recomputes them on pan/zoom (a helper that reads $viewport inside
  // would hide the dependency and the overlay would desync).
  $: selScreen =
    af && displayBox
      ? {
          x: $viewport.panX + (af.x + displayBox.x) * $viewport.zoom,
          y: $viewport.panY + (af.y + displayBox.y) * $viewport.zoom,
          w: displayBox.w * $viewport.zoom,
          h: displayBox.h * $viewport.zoom,
        }
      : null;
  // Move gestures: the selection chrome (box, handles, rotate stem) is drawn at
  // the gesture-start box and rides ONE rigid translate through the compositor
  // drive, instead of rewriting its geometry per pointermove. Changing overlay
  // geometry re-runs Chromium's layerization (PaintArtifactCompositor::Update,
  // O(paint chunks)) every frame, just like an inline transform write
  // (2026-09-30, notes/perf_figure_responsiveness_2026-09-30/report-drag-layer.md).
  // Exact: during a move displayBox === liveBox === gesture.ob + (gDX, gDY).
  $: chromeMove =
    dragging && gesture?.kind === "move" && liveBox && af && gesture.figId === af.id
      ? gesture
      : null;
  $: selChrome =
    chromeMove && af
      ? {
          x: $viewport.panX + (af.x + chromeMove.ob.x) * $viewport.zoom,
          y: $viewport.panY + (af.y + chromeMove.ob.y) * $viewport.zoom,
          w: chromeMove.ob.w * $viewport.zoom,
          h: chromeMove.ob.h * $viewport.zoom,
        }
      : selScreen;
  $: selChromeTransform = chromeMove ? `translate(${gDX * $viewport.zoom}px, ${gDY * $viewport.zoom}px)` : "";
  function chromeDrive(node: SVGGElement, t: string) {
    const d = createTransformDrive(node);
    const apply = (next: string) => {
      d.set(next);
      if (next) d.hot();
      else d.cool();
    };
    apply(t);
    return { update: apply, destroy: () => d.destroy() };
  }
  // Figma selection chrome (2026-10-21, owner): FOUR drawn corner squares; the
  // hit geometry is the pure zones law — every edge is grabbable along its
  // whole length for a one-axis resize, the corner squares take both axes, and
  // the L just outside each corner rotates (`interact/handles.ts
  // selectionHitZones`, pinned by verify-interact-core). The zones are
  // transparent rects inside .sel-chrome, so during a move they ride the same
  // compositor translate as the box and cost no per-frame geometry.
  $: handlesScreen = selChrome
    ? CORNERS.map((h) => {
        const [hx, hy] = handlePos(h, selChrome);
        return { h, x: hx - HS / 2, y: hy - HS / 2 };
      })
    : [];
  // Zones exist only at rest: during any gesture the pointer is captured on
  // the host, so they would only rewrite their geometry per frame of a resize;
  // while the Become picker owns presses they must not catch any.
  // Figure selections can overhang their frame. Reserve title bars, rather
  // than clipping away their out-of-frame handles. Slide keeps its stage clip.
  $: selZones =
    selChrome && af && !selLocked && !gesture && !presentation?.picking
      ? excludeZones(selectionHitZones(selChrome, {
          hs: HS,
          ...(frame ? { clip: zoneClipForFrame({ x: $viewport.panX + af.x * $viewport.zoom, y: $viewport.panY + af.y * $viewport.zoom, w: af.width * $viewport.zoom, h: af.height * $viewport.zoom }) } : {}),
        }), frame ? [] : visibleFigures.map(f => ({ x: $viewport.panX + f.x*$viewport.zoom, y: $viewport.panY + f.y*$viewport.zoom - 22*$viewport.zoom/renderZoom, w: Math.max(f.width*$viewport.zoom, 120*$viewport.zoom/renderZoom), h: 18*$viewport.zoom/renderZoom })))
      : [];
  // The live size while resizing (Figma's W × H under the selection), the
  // rot-tip's twin. World units; a tenth shown only when fractional.
  const tipNum = (v: number) => (Number.isInteger(Math.round(v * 10) / 10) ? String(Math.round(v)) : (Math.round(v * 10) / 10).toFixed(1));
  $: resizeTip = gesture?.kind === "resize" && dragging && liveBox ? `${tipNum(liveBox.w)} × ${tipNum(liveBox.h)}` : "";
  $: guidesScreen =
    (gesture?.kind === "move" || gesture?.kind === "resize") && gestureFig
      ? guides.map((gd) =>
          gd.x != null
            ? {
                v: true,
                x: $viewport.panX + (gestureFig!.x + gd.x) * $viewport.zoom,
                a: $viewport.panY + gestureFig!.y * $viewport.zoom - 40,
                b: $viewport.panY + (gestureFig!.y + gestureFig!.height) * $viewport.zoom + 40,
              }
            : {
                v: false,
                y: $viewport.panY + (gestureFig!.y + (gd.y ?? 0)) * $viewport.zoom,
                a: $viewport.panX + gestureFig!.x * $viewport.zoom - 40,
                b: $viewport.panX + (gestureFig!.x + gestureFig!.width) * $viewport.zoom + 40,
              },
        )
      : [];
  $: marqueeScreen =
    marquee && gesture?.kind === "marquee" && gestureFig
      ? {
          x: $viewport.panX + (gestureFig.x + marquee.x) * $viewport.zoom,
          y: $viewport.panY + (gestureFig.y + marquee.y) * $viewport.zoom,
          w: marquee.w * $viewport.zoom,
          h: marquee.h * $viewport.zoom,
        }
      : null;
  $: penFig = penFigId ? ($project.figures.find((f) => f.id === penFigId) ?? null) : null;
  // Pen preview draws in figure-local coords inside a transform group (like the
  // draw preview), so bezier handles scale correctly with zoom.
  $: penTransform = penFig
    ? `translate(${$viewport.panX + penFig.x * $viewport.zoom} ${$viewport.panY + penFig.y * $viewport.zoom}) scale(${$viewport.zoom})`
    : "";
  $: penMainD = penFig && penNodes.length ? nodesToPath(penNodes, false) : "";
  // rubber-band from the last node to the cursor (hidden while dragging handles)
  $: penBandD =
    penFig && penNodes.length && penCursor && !penDrag
      ? nodesToPath([penNodes[penNodes.length - 1], { x: penCursor.x, y: penCursor.y, type: "corner" }], false)
      : "";
  $: penAnchors =
    penFig && penNodes.length
      ? penNodes.map((n, i) => ({
          x: $viewport.panX + (penFig!.x + n.x) * $viewport.zoom,
          y: $viewport.panY + (penFig!.y + n.y) * $viewport.zoom,
          first: i === 0,
          smooth: n.type === "smooth",
        }))
      : [];
  // Placement-assist overlay (screen px): dashed alignment guides from the
  // matched node/midpoint to the prospective point, equal-length tick pairs
  // (geometry-notation ticks across both edges' midpoints), the cursor's
  // prospective-node dot, and the close-the-shape hot state.
  $: penAssist = (() => {
    if (!penFig || !penSnapRes || penDrag) return null;
    const px = (p: { x: number; y: number }) => ({
      x: $viewport.panX + (penFig!.x + p.x) * $viewport.zoom,
      y: $viewport.panY + (penFig!.y + p.y) * $viewport.zoom,
    });
    const aligns: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const ticks: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const tick = (a: { x: number; y: number }, b: { x: number; y: number }) => {
      const A = px(a);
      const B = px(b);
      const mx = (A.x + B.x) / 2;
      const my = (A.y + B.y) / 2;
      const len = Math.hypot(B.x - A.x, B.y - A.y) || 1;
      const nx = -(B.y - A.y) / len;
      const ny = (B.x - A.x) / len;
      ticks.push({ x1: mx - nx * 5, y1: my - ny * 5, x2: mx + nx * 5, y2: my + ny * 5 });
    };
    for (const g of penSnapRes.guides) {
      if (g.kind === "align") {
        const F = px(g.from);
        const T = px(g.to);
        aligns.push({ x1: F.x, y1: F.y, x2: T.x, y2: T.y });
      } else {
        tick(g.a[0], g.a[1]);
        tick(g.b[0], g.b[1]);
      }
    }
    return { aligns, ticks, close: penSnapRes.close, cursor: penCursor ? px(penCursor) : null };
  })();

  // live handle line for the node whose handles are being dragged out
  $: penHandle = (() => {
    if (!penFig || !penDrag) return null;
    const n = penNodes[penDrag.i];
    const px = (x: number) => $viewport.panX + (penFig!.x + x) * $viewport.zoom;
    const py = (y: number) => $viewport.panY + (penFig!.y + y) * $viewport.zoom;
    return {
      bx: px(n.x),
      by: py(n.y),
      ox: n.hOut ? px(n.x + n.hOut.dx) : null,
      oy: n.hOut ? py(n.y + n.hOut.dy) : null,
      ix: n.hIn ? px(n.x + n.hIn.dx) : null,
      iy: n.hIn ? py(n.y + n.hIn.dy) : null,
    };
  })();

  // --- node-edit overlay geometry (screen px) ---
  $: editInfo = (() => {
    if (!editPathId) return null;
    const f = findElement($project, editPathId);
    if (!f || f.element.type !== "path") return null;
    return { el: f.element as PathElement, fig: f.figure };
  })();
  // WS-1 Fix 2: transient node-drag preview — the edited path re-rendered from
  // the WORKING node list while a node/handle drag is live. Swapped into the
  // element's own scene slot (z-order + clipping preserved); the model stays
  // frozen until the single pointer-up commit.
  $: nodeDragLive =
    (nodeDrag?.started || bendDrag?.started) && editInfo
      ? ({ ...editInfo.el, nodes: editNodes, d: pathD(editNodes, editClosed, editInfo.el.cornerRadius) } as PathElement)
      : null;

  // WP 3.2: what is attached to a shape being dragged follows it LIVE. The model stays frozen until the single pointer-up commit (which
  // the store re-solves the same way): the dependents' solved frames ride the transient scene-slot overrides. A connector whose end is
  // being dragged is drawn with that end free (released on a shape, it sticks again).
  $: attachLive = liveAttachFrames(gesture, gestureFig, dragging, gDX, gDY, lineEndLive);
  // (a setting saved before WP 3.2 has no key: connectors stick)
  $: stickConnectors = $settings.connectorsStick !== false;
  function liveAttachFrames(g: Gesture, fig: Figure | null, dragging: boolean, dx: number, dy: number, lineLive: LineElement | null): Map<string, Element> | null {
    if (!fig || !dragging || !fig.elements.some(hasAttach)) return null;
    let live: Element[];
    if (g?.kind === "move" && (dx || dy)) live = fig.elements.map((e) => g.origs.has(e.id) ? ({ ...e, x: e.x + dx, y: e.y + dy } as Element) : e);
    else if (g?.kind === "lineEnd" && lineLive) {
      const line = structuredClone(lineLive) as Element;
      detachEnd(line, g.which === 1 ? "start" : "end");
      live = fig.elements.map((e) => (e.id === line.id ? line : e));
    } else return null;
    const carried = g.kind === "move" ? g.origs : null; // the selection itself rides the composited drag
    const frame = live.map((e) => (hasAttach(e) && !carried?.has(e.id) ? structuredClone(e) : e));
    resolveAttachments(frame);
    const out = new Map<string, Element>();
    for (const e of frame) if ((hasAttach(e) && !carried?.has(e.id)) || (g.kind === "lineEnd" && e.id === g.id)) out.set(e.id, e);
    return out;
  }
  // The transient scene-slot overrides: a node drag or a line-endpoint pivot (they cannot be simultaneously active), and the live
  // attachments of a drag.
  $: sceneOverrides = (() => {
    const m = new Map<string, Element>(attachLive ?? []);
    if (nodeDragLive) m.set(editPathId as string, nodeDragLive as Element);
    else if (lineEndLive && !m.has(lineEndLive.id)) m.set(lineEndLive.id, lineEndLive as Element);
    return m;
  })();

  // group transform mapping the edited path's local space → screen (for the
  // highlighted outline), incl. the element's rotation/flip. Uses el.x/y which
  // is held fixed during a node drag.
  $: editTransform = editInfo
    ? elOverlayTransform($viewport, { x: editInfo.fig.x, y: editInfo.fig.y }, editInfo.el)
    : "";
  $: editScreen = (() => {
    if (!editInfo) return null;
    // element-local → screen through the FULL element transform (rotation/flip
    // included via elMapPoint) — rigid maps take bezier controls to the
    // rotated curve's controls, so mapping each point is exact.
    const S = (x: number, y: number) => {
      const m = elMapPoint(editInfo!.el, { x, y });
      return {
        x: $viewport.panX + (editInfo!.fig.x + m.x) * $viewport.zoom,
        y: $viewport.panY + (editInfo!.fig.y + m.y) * $viewport.zoom,
      };
    };
    const N = editNodes.length;
    const nodes = editNodes.map((n, i) => {
      const pt = S(n.x, n.y);
      const hi = n.hIn && editSel.has(i) ? S(n.x + n.hIn.dx, n.y + n.hIn.dy) : null;
      const ho = n.hOut && editSel.has(i) ? S(n.x + n.hOut.dx, n.y + n.hOut.dy) : null;
      return { i, x: pt.x, y: pt.y, smooth: n.type === "smooth", sel: editSel.has(i), hIn: hi, hOut: ho };
    });
    // segment midpoints (screen) → click to insert a node; per-segment screen
    // path d → the wide ctrl-drag BEND hit target
    const segCount = editClosed ? N : N - 1;
    const mids: { s: number; x: number; y: number }[] = [];
    const segsD: { s: number; d: string }[] = [];
    for (let s = 0; s < segCount; s++) {
      const a = editNodes[s];
      const b = editNodes[(s + 1) % N];
      const de = (t: number, p0: number, p1: number, p2: number, p3: number) => {
        const u = 1 - t;
        return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
      };
      const a1x = a.x + (a.hOut?.dx ?? 0);
      const a1y = a.y + (a.hOut?.dy ?? 0);
      const b1x = b.x + (b.hIn?.dx ?? 0);
      const b1y = b.y + (b.hIn?.dy ?? 0);
      const mid = S(de(0.5, a.x, a1x, b1x, b.x), de(0.5, a.y, a1y, b1y, b.y));
      mids.push({ s, x: mid.x, y: mid.y });
      const A = S(a.x, a.y);
      const C1 = S(a1x, a1y);
      const C2 = S(b1x, b1y);
      const B = S(b.x, b.y);
      segsD.push({ s, d: `M ${A.x} ${A.y} C ${C1.x} ${C1.y} ${C2.x} ${C2.y} ${B.x} ${B.y}` });
    }
    return { nodes, mids, segsD };
  })();

  // Magenta constraint ray while a shift-constrained node drag is live: the
  // chosen axis through the grabbed node's ORIGINAL position, element→screen.
  // Keys on editNodes (reassigned every drag frame) so the ray follows the
  // axis choice live; nodeDrag itself mutates in place.
  $: nodeAxisGuide = (() => {
    void editNodes;
    const nd = nodeDrag;
    if (!nd?.started || nd.kind !== "node" || !nd.axis || !editInfo) return null;
    const o = nd.orig[nd.i];
    const R = 100000;
    const px = (p: { x: number; y: number }) => {
      const m = elMapPoint(editInfo!.el, p);
      return {
        x: $viewport.panX + (editInfo!.fig.x + m.x) * $viewport.zoom,
        y: $viewport.panY + (editInfo!.fig.y + m.y) * $viewport.zoom,
      };
    };
    const A = px({ x: o.x - nd.axis.x * R, y: o.y - nd.axis.y * R });
    const B = px({ x: o.x + nd.axis.x * R, y: o.y + nd.axis.y * R });
    return { x1: A.x, y1: A.y, x2: B.x, y2: B.y };
  })();

  // Feature 3 — measurement caliper. Alt + a live selection: red dimension lines
  // to the hovered element's edges (equal-gutter checking) or, over empty space,
  // to the figure edges. Pure overlay; suppressed mid-gesture so Alt-drag-dup and
  // Alt-disable-snap keep working.
  $: measure = (() => {
    if (!altDown || !af || gesture || dragging || editPathId || $activeTool !== "select" || presentation?.picking) return null;
    const sel = af.elements.filter((e) => $selection.has(e.id) && !absentPresentationIds.has(e.id));
    if (!sel.length) return null;
    const S = plotAwareSelectionBBox(sel);
    if (!S) return null;
    const r = (v: number) => `${Math.round(v)}`;
    const lines: { x1: number; y1: number; x2: number; y2: number; label: string }[] = [];
    const tgt = $hoverId && !$selection.has($hoverId) ? af.elements.find((e) => e.id === $hoverId && !e.hidden && !absentPresentationIds.has(e.id)) : null;
    if (tgt) {
      const T = visibleBox(tgt);
      if (!T) return null;
      const g = gapBetween(S, T);
      if (!g.overlapX) {
        const L = S.x < T.x ? S : T;
        const R = S.x < T.x ? T : S;
        const yT = Math.max(S.y, T.y);
        const yB = Math.min(S.y + S.h, T.y + T.h);
        const y = yB > yT ? (yT + yB) / 2 : (S.y + S.h / 2 + (T.y + T.h / 2)) / 2;
        lines.push({ x1: L.x + L.w, y1: y, x2: R.x, y2: y, label: r(R.x - (L.x + L.w)) });
      }
      if (!g.overlapY) {
        const U = S.y < T.y ? S : T;
        const D = S.y < T.y ? T : S;
        const xL = Math.max(S.x, T.x);
        const xR = Math.min(S.x + S.w, T.x + T.w);
        const x = xR > xL ? (xL + xR) / 2 : (S.x + S.w / 2 + (T.x + T.w / 2)) / 2;
        lines.push({ x1: x, y1: U.y + U.h, x2: x, y2: D.y, label: r(D.y - (U.y + U.h)) });
      }
    } else {
      const cx = S.x + S.w / 2;
      const cy = S.y + S.h / 2;
      lines.push({ x1: 0, y1: cy, x2: S.x, y2: cy, label: r(S.x) });
      lines.push({ x1: S.x + S.w, y1: cy, x2: af.width, y2: cy, label: r(af.width - (S.x + S.w)) });
      lines.push({ x1: cx, y1: 0, x2: cx, y2: S.y, label: r(S.y) });
      lines.push({ x1: cx, y1: S.y + S.h, x2: cx, y2: af.height, label: r(af.height - (S.y + S.h)) });
    }
    return lines.filter((l) => Math.hypot(l.x2 - l.x1, l.y2 - l.y1) > 0.5);
  })();
  $: measureScreen =
    measure && af
      ? measure.map((l) => ({
          x1: $viewport.panX + (af!.x + l.x1) * $viewport.zoom,
          y1: $viewport.panY + (af!.y + l.y1) * $viewport.zoom,
          x2: $viewport.panX + (af!.x + l.x2) * $viewport.zoom,
          y2: $viewport.panY + (af!.y + l.y2) * $viewport.zoom,
          mx: $viewport.panX + (af!.x + (l.x1 + l.x2) / 2) * $viewport.zoom,
          my: $viewport.panY + (af!.y + (l.y1 + l.y2) / 2) * $viewport.zoom,
          horizontal: l.y1 === l.y2,
          label: l.label,
        }))
      : [];
  // Equal-spacing dimension lines during a move (F7) — same red rendering.
  $: spacingScreen =
    spacing.length && af
      ? spacing.map((l) => ({
          x1: $viewport.panX + (af!.x + l.x1) * $viewport.zoom,
          y1: $viewport.panY + (af!.y + l.y1) * $viewport.zoom,
          x2: $viewport.panX + (af!.x + l.x2) * $viewport.zoom,
          y2: $viewport.panY + (af!.y + l.y2) * $viewport.zoom,
          mx: $viewport.panX + (af!.x + (l.x1 + l.x2) / 2) * $viewport.zoom,
          my: $viewport.panY + (af!.y + (l.y1 + l.y2) / 2) * $viewport.zoom,
          horizontal: l.y1 === l.y2,
          label: l.label,
        }))
      : [];

  // --- Feature 11: rulers / guides / grid (screen-space) ---
  $: rulerHTicks =
    $settings.showRulers && hostW
      ? (() => {
          const z = $viewport.zoom;
          const pan = $viewport.panX;
          const step = niceStep(z);
          const out: { sx: number; label: string }[] = [];
          const wl = (RULER - pan) / z;
          const wr = (hostW - pan) / z;
          for (let wx = Math.ceil(wl / step) * step; wx <= wr; wx += step) out.push({ sx: pan + wx * z, label: `${Math.round(wx)}` });
          return out;
        })()
      : [];
  $: rulerVTicks =
    $settings.showRulers && hostH
      ? (() => {
          const z = $viewport.zoom;
          const pan = $viewport.panY;
          const step = niceStep(z);
          const out: { sy: number; label: string }[] = [];
          const wt = (RULER - pan) / z;
          const wb = (hostH - pan) / z;
          for (let wy = Math.ceil(wt / step) * step; wy <= wb; wy += step) out.push({ sy: pan + wy * z, label: `${Math.round(wy)}` });
          return out;
        })()
      : [];
  // Existing guides for the active figure + the live drag preview, mapped to screen.
  $: guideScreen = (() => {
    if (!af) return [] as any[];
    const lines: { axis: "x" | "y"; pos: number; preview: boolean }[] = [];
    for (const x of af.guides?.x ?? [])
      if (!(guideDrag && !guideDrag.creating && guideDrag.axis === "x" && Math.abs(guideDrag.origPos - x) < 0.5)) lines.push({ axis: "x", pos: x, preview: false });
    for (const y of af.guides?.y ?? [])
      if (!(guideDrag && !guideDrag.creating && guideDrag.axis === "y" && Math.abs(guideDrag.origPos - y) < 0.5)) lines.push({ axis: "y", pos: y, preview: false });
    if (guideDrag) lines.push({ axis: guideDrag.axis, pos: guideDrag.pos, preview: true });
    return lines.map((g) =>
      g.axis === "x"
        ? {
            vertical: true,
            axis: "x" as const,
            pos: g.pos,
            preview: g.preview,
            sx: $viewport.panX + (af!.x + g.pos) * $viewport.zoom,
            a: $viewport.panY + af!.y * $viewport.zoom,
            b: $viewport.panY + (af!.y + af!.height) * $viewport.zoom,
          }
        : {
            vertical: false,
            axis: "y" as const,
            pos: g.pos,
            preview: g.preview,
            sy: $viewport.panY + (af!.y + g.pos) * $viewport.zoom,
            a: $viewport.panX + af!.x * $viewport.zoom,
            b: $viewport.panX + (af!.x + af!.width) * $viewport.zoom,
          },
    );
  })();
  // Background grid path (figure-local) for the active figure.
  $: gridD = (() => {
    if (!$settings.showGrid || !af || $settings.gridSize <= 0) return "";
    const G = $settings.gridSize;
    const W = af.width;
    const H = af.height;
    if (W / G + H / G > 4000) return ""; // too dense to be useful — skip
    let d = "";
    for (let x = 0; x <= W + 0.5; x += G) d += `M ${x} 0 L ${x} ${H} `;
    for (let y = 0; y <= H + 0.5; y += G) d += `M 0 ${y} L ${W} ${y} `;
    return d;
  })();

  // Measure only when the picked parts' content changes, after its DOM commit
  // (every picked part gets an outline — the pick is plural). Store world
  // coordinates: viewport projection is synchronous, layout-free and cannot
  // observe yesterday's compositor transform during a pan/zoom update.
  let partWorldBoxes: Rect[] = [];
  let partMeasureGeneration = 0;
  $: partContentKey = (() => {
    const parts=$partSelections;
    if (!parts.length || dragging || gesture) return "";
    // One element entry per distinct owner (a pick of 300 points of one plot
    // must not stringify that plot 300 times).
    const owners: unknown[] = [];
    const seen = new Set<string>();
    for (const ps of parts) {
      if (seen.has(ps.elementId)) continue;
      seen.add(ps.elementId);
      const found=findElement($project,ps.elementId);
      if (found) owners.push([found.figure.x,found.figure.y,found.element,"assetId" in found.element ? $plotGen[found.element.assetId] : 0]);
    }
    return owners.length ? JSON.stringify([parts,owners]) : "";
  })();
  $: measurePart(partContentKey);
  async function measurePart(key: string) {
    const gen=++partMeasureGeneration;
    if (!key) {partWorldBoxes=[];return;}
    await tick();
    if (gen!==partMeasureGeneration || snapshotDestroyed || !hostEl) return;
    partWorldBoxes=measurePartsWorld(get(partSelections));
  }
  /** World boxes of plot parts. A part with a node of its own is that node's box; a
   *  group / series / container without one (Tick labels, a series' points) is measured
   *  through the LEAVES it controls — one box per drawn leaf, never one box around them
   *  (a union around a scatter's points would just be the plot area). Hidden leaves draw
   *  nothing and get no box. */
  /** The wrapper of an image element on this canvas (null for any other kind). */
  function imageWrapper(elementId: string): globalThis.Element | null {
    if (findElement($project, elementId)?.element.type !== "fluximg") return null;
    return hostEl?.querySelector(`[data-editor-element-id="${CSS.escape(elementId)}"]`) ?? null;
  }
  /** An image part's drawn nodes: a layer → each of its objects, an object → its shape (fluximg/parts.fluximgPartNode). */
  function imageNodes(wrapper: globalThis.Element, partId: string): globalThis.Element[] {
    if (partId.startsWith("layer:")) return Array.from(wrapper.querySelectorAll(`[data-layer="${CSS.escape(partId.slice(6))}"] [data-key]`));
    const n = fluximgPartNode<globalThis.Element>(wrapper, partId);
    return n ? [n] : [];
  }
  function measurePartsWorld(parts: readonly { elementId: string; partId: string }[]): Rect[] {
    if (!hostEl || !parts.length) return [];
    const h=hostEl.getBoundingClientRect(),v=get(viewport);
    const ms=get(plotManifests), boxes: Rect[]=[];
    const push=(n: globalThis.Element) => {
      const r=n.getBoundingClientRect();
      if (r.width || r.height) boxes.push({x:(r.left-h.left-v.panX)/v.zoom,y:(r.top-h.top-v.panY)/v.zoom,w:r.width/v.zoom,h:r.height/v.zoom});
    };
    // Own nodes first (one scene walk only for a big pick); the leaves of the rest are
    // looked up inside THEIR plot's wrapper — never a walk of every id on the canvas.
    const own=partNodeLookup(parts.length), misses=new Map<string, string[]>();
    for (const ps of parts) {
      const n=own(partDomId(ps.elementId, ps.partId));
      if (n) push(n);
      else { const l=misses.get(ps.elementId); if (l) l.push(ps.partId); else misses.set(ps.elementId, [ps.partId]); }
    }
    for (const [elementId, partIds] of misses) {
      // an image's objects and layers (W8): its overlay's shapes, by layer and key
      const image = imageWrapper(elementId);
      if (image) { for (const id of partIds) for (const n of imageNodes(image, id)) push(n); continue; }
      const f=findElement($project, elementId);
      const m=f?.element.type==="plot" ? ms[f.element.assetId] : undefined;
      const wrapper=hostEl.querySelector(`[data-editor-element-id="${CSS.escape(elementId)}"]`);
      if (!m || !wrapper) continue;
      const leaves=partIds.flatMap((id) => resolveTargets(m, id));
      let byId: Map<string, globalThis.Element> | null=null;
      if (leaves.length > 4) { byId=new Map(); for (const n of wrapper.querySelectorAll("[id]")) if (!byId.has(n.id)) byId.set(n.id, n); }
      for (const leaf of leaves) {
        const dom=partDomId(elementId, leaf);
        const n=byId ? byId.get(dom) : wrapper.querySelector(`[id="${CSS.escape(dom)}"]`);
        if (n) push(n);
      }
    }
    return boxes;
  }
  // The X-ray row under the pointer (xray/hoverHook): its parts outlined, light and
  // dashed — "where is this?" answered on the drawing, on every plot for a common row.
  // Boxes are cached until the project or a plot's drawing changes (a hover never
  // re-measures a 1,876-point series twice).
  let xrayHoverWorld: Rect[] = [];
  let xrayHoverCache = new Map<string, Rect[]>();
  // A commit or a re-drawn plot invalidates the boxes — and re-measures the row still
  // hovered (an `x` under the pointer must not leave the old outline behind).
  $: { void $project; void $plotGen; xrayHoverCache = new Map(); scheduleXrayHover(get(xrayHover)); }
  let xrayHoverFrame = 0;
  $: scheduleXrayHover($xrayOpen ? $xrayHover : null);
  function scheduleXrayHover(t: XrayHoverTarget[] | null) {
    cancelAnimationFrame(xrayHoverFrame);
    if (!t?.length) { xrayHoverWorld = []; return; }
    xrayHoverFrame = requestAnimationFrame(() => {
      const key = JSON.stringify(t);
      let boxes = xrayHoverCache.get(key);
      if (!boxes) { boxes = measurePartsWorld(t); xrayHoverCache.set(key, boxes); }
      xrayHoverWorld = boxes;
    });
  }
  onDestroy(() => cancelAnimationFrame(xrayHoverFrame));
  $: xrayHoverScreen = xrayHoverWorld.map((b) => ({ x:$viewport.panX+b.x*$viewport.zoom-2, y:$viewport.panY+b.y*$viewport.zoom-2, w:b.w*$viewport.zoom+4, h:b.h*$viewport.zoom+4 }));
  /** Many boxes draw as ONE path (a scatter's points), a few as rects. */
  const BOX_RECTS = 64;
  const boxesPath = (bs: { x: number; y: number; w: number; h: number }[]) => bs.map((b) => `M${b.x.toFixed(1)} ${b.y.toFixed(1)}h${b.w.toFixed(1)}v${b.h.toFixed(1)}h${(-b.w).toFixed(1)}Z`).join("");
  $: partBoxesScreen = partWorldBoxes.map((b) => ({
    x:$viewport.panX+b.x*$viewport.zoom-2,
    y:$viewport.panY+b.y*$viewport.zoom-2,
    w:b.w*$viewport.zoom+4,h:b.h*$viewport.zoom+4,
  }));

  // The crosshair family (styles/cursors.css, owner request 2026-09-15): the
  // default over the canvas is the precise crosshair; something selectable
  // under it adds the dot; a pressed gesture contracts the arms. Hardware
  // cursors switched by state; cursorPress adds finite classic-arrow frames.
  // Pan keeps grab/grabbing,
  // the text tool keeps the I-beam.
  //
  // TWO LEVELS, BY DESIGN (2026-09-16): `cursor` is an INHERITED property, so
  // every flip of this host value restyles every descendant whose computed
  // cursor changes — with mounted plots that is the whole plot DOM (~15k nodes
  // in a 21-plot figure = a 120 ms synchronous style recalc inside the input
  // pipeline, per hover boundary and per press/release; measured 2026-09-16,
  // the "laggy Figure" regression). Hence:
  //   · the HOST carries only pan / tool / press state (a few flips per
  //     gesture, never per hover);
  //   · every element wrapper `.el` carries an EXPLICIT constant cursor (the
  //     hover-dot variant, CSS below) — the firewall. A host flip recalcs the
  //     ~40 scene nodes above the wrappers and stops there; the hover dot
  //     needs no JS at all (the pointer over an object hits the wrapper's
  //     subtree, which inherits the constant);
  //   · the press variant still shows over objects because every element
  //     press captures the pointer on the host (onElementDown) and Chromium
  //     takes the cursor from the capture target while captured.
  // Never route `$hoverId` back into this value, and never give `.el`
  // `cursor: inherit` — verify-cursor-gui pins the recalc cost on a dense
  // plot fixture.
  //
  // ONE FAMILY, BY GESTURE (2026-10-21, owner): while the pointer is captured
  // the host's value IS the cursor, so a gesture shows the state it means — a
  // resize drag keeps the resize arrows of the handle it started on, a rotate
  // drag the rotate arc, a move in flight the four-headed cross (with the +
  // badge when Alt duplicates) — instead of snapping every drag to the
  // contracted press cross. Still one flip per gesture, never per move.
  //
  // TONE (2026-10-21, owner: no halo, the colour follows the surface): the
  // figure group, each element wrapper and the selection chrome carry
  // `.cursor-on-light` / `.cursor-on-dark` from the model (cursor/cursorTone.ts),
  // so the bare `--cursor-*` names resolve to the right drawing by CSS
  // inheritance — nothing flips per hover. While the pointer is CAPTURED the
  // host's value is what shows, so it names the tone recorded at the press
  // (`pressTone`) explicitly; a custom-property flip on the host would restyle
  // the plot DOM beneath, a `cursor` flip stops at the `.el` firewalls.
  $: hostCursor =
    gesture?.kind === "pan"
      ? "grabbing"
      : spaceDown || $activeTool === "hand"
        ? "grab"
        : pencilActive ? pencilCursor(pressing ? pressTone : "dark", pressing)
        : $activeTool === "text"
          ? "text"
          : gesture?.kind === "resize" || gesture?.kind === "figresize"
            ? resizeCursorVar(gesture.handle, pressTone)
            : gesture?.kind === "rotate"
              ? rotateCursorVar(gesture.zone, pressTone)
              : (gesture?.kind === "move" || gesture?.kind === "figmove") && dragging
                ? gestureAltDup
                  ? `var(--cursor-move-copy-${pressTone})`
                  : `var(--cursor-move-${pressTone})`
                : gesture || pressing
                  ? `var(--cursor-cross-press-${pressTone})`
                  : "var(--cursor-cross)";
  // The surface tone under the press, for the host's captured-pointer cursor.
  let pressTone: CursorTone = "dark";
  // The chrome's tone: a single selected element's own, else its figure's.
  // `$selection` is read here on purpose — a store read hidden in selectedEls
  // would not register as a dependency (guide §9).
  $: chromeToneNow = af && $selection ? chromeTone(af, selectedEls(af), (el) => (el.type === "plot" ? $plotManifests[el.assetId] : null)) : "dark";

  // The primary button is down somewhere on the canvas — the press variant
  // shows for the whole press, gesture or not (a plain click on empty space
  // starts no gesture but should still "feel" pressed). The click ring that
  // used to bloom here was retired 2026-09-16 (owner: distracting) — the press
  // feel is the cursor alone.
  let pressing = false;
  function endPress() {
    pressing = false;
  }
  function beginPress(e: PointerEvent) {
    if (e.button === 0) pressing = true;
  }

  // draw-preview group transform (screen space), references $viewport directly.
  $: drawPreviewTransform = gestureFig
    ? `translate(${$viewport.panX + gestureFig.x * $viewport.zoom} ${$viewport.panY + gestureFig.y * $viewport.zoom}) scale(${$viewport.zoom})`
    : "";

  // overlay transform that maps a figure's local space to screen px, including
  // the live move/resize delta — used for the dragged-element previews.
  $: dragTransform = (() => {
    if (!gestureFig) return "";
    const base = `translate(${$viewport.panX + gestureFig.x * $viewport.zoom} ${$viewport.panY + gestureFig.y * $viewport.zoom}) scale(${$viewport.zoom})`;
    if (gesture?.kind === "move") return `${base} translate(${gDX} ${gDY})`;

    return base;
  })();

  $: resizedEls = (() => {
    if (gesture?.kind!=="resize" || gesture.crop || !gNb) return [] as Element[];
    const g=gesture;
    return gestureEls.map(original=>{const el={...original};remapResize(el,original,g,gNb!);return el;});
  })();
  $: if (dragging && gesture?.kind==="resize" && !gesture.crop && resizedEls.length) liveBox=plotAwareSelectionBBox(resizedEls);
  // Resize preview split (perf 2026-09-30): plots follow the box by a transient transform on their
  // LIVE scene group (no re-mount per move; one render at the release commit); every other kind
  // keeps the overlay copy. resizedEls[i] is the remap of gestureEls[i].
  $: overlayResizedEls = resizedEls.filter((el) => !transientResizeKind(el));
  $: updateRelayoutPreviews(resizedEls);
  $: resizeTransforms = (() => {
    if (!dragging || gesture?.kind !== "resize" || gesture.crop || !resizedEls.length) return null;
    const m = new Map<string, string>();
    resizedEls.forEach((el, i) => {
      if (!transientResizeKind(el)) return;
      const t = resizePreviewTransform(gestureEls[i], el);
      if (t) m.set(el.id, t);
    });
    return m;
  })();

  // Crop overlay (figure-v1 P5): a GHOST of the full content at 0.35 opacity +
  // a full-opacity copy clipped to the live window (= the cropped preview —
  // identical pixels, since the content→canvas mapping is fixed) + the window
  // outline. Both copies are CONSTANT for the whole gesture (the mapping is
  // pinned), so plots mount once — only the clip rect moves per frame. The
  // synthetic elements carry distinct ids (no DOM-id collision with the hidden
  // scene original). Flip flags STAY on the ghost (a full-content element
  // flipped about its own centre reproduces the element's mirrored mapping
  // exactly — see cropRemap); only the ROTATION moves to the wrapper, about
  // the LIVE box centre (the mid-gesture render pivot).
  $: cropOverlay = (() => {
    if (!(dragging && gesture?.kind === "resize" && gesture.crop && gestureFig && cropRes)) return null;
    const o = gesture.crop.orig;
    const d = gesture.crop.disp;
    const crop0 = o.crop ?? { x: 0, y: 0, width: d.width, height: d.height };
    const kx = o.width / crop0.width;
    const ky = o.height / crop0.height;
    // Full-content box under the fixed (flip-aware) mapping.
    const gx = o.flipX ? o.x + o.width + crop0.x * kx - d.width * kx : o.x - crop0.x * kx;
    const gy = o.flipY ? o.y + o.height + crop0.y * ky - d.height * ky : o.y - crop0.y * ky;
    const ghost: Element = {
      ...o,
      id: `${o.id}-cropghost`,
      x: gx,
      y: gy,
      width: d.width * kx,
      height: d.height * ky,
      rotation: 0,
      opacity: 1,
    };
    delete (ghost as ImageElement | SemanticPlotElement).crop;
    const ccx = cropRes.x + cropRes.width / 2;
    const ccy = cropRes.y + cropRes.height / 2;
    return {
      ghost,
      wrap: o.rotation ? `rotate(${o.rotation} ${ccx} ${ccy})` : null,
      clip: { x: cropRes.x, y: cropRes.y, w: cropRes.width, h: cropRes.height },
    };
  })();

  // F5 flicker-free move: the set of element ids being moved + the transient GPU
  // transform applied to their LIVE scene groups (Tier-1, composited). gDX/gDY are
  // figure-local world units; on an SVG <g> a CSS px == one user unit, so the
  // ancestor scale(zoom) maps the translate to the correct on-screen delta.
  $: moveIds =
    dragging && gesture?.kind === "move"
      ? new Set(gestureEls.map((el) => el.id))
      : (null as Set<string> | null);
  $: moveTransform = `translate3d(${gDX}px, ${gDY}px, 0)`;

  // FIG-1 flicker-free rotate: the selection rotates about the shared figure-local pivot via a
  // transient transform on each element's LIVE scene group. Expressed as a translate/rotate/
  // translate list (not transform-origin) so it lives in the same figure-local user space the
  // move transform already relies on (px == user unit under the ancestor scale(zoom)).
  $: rotIds =
    dragging && gesture?.kind === "rotate"
      ? new Set(gestureEls.map((el) => el.id))
      : (null as Set<string> | null);
  $: rotTransform =
    gesture?.kind === "rotate"
      ? `translate(${gesture.cx}px, ${gesture.cy}px) rotate(${gRotDeg}deg) translate(${-gesture.cx}px, ${-gesture.cy}px)`
      : "";

  // Once an object leaves the viewport, retain its last offscreen transform
  // instead of needlessly updating it on every subsequent sample. View mapping
  // is frozen during dragging; a numeric-preview viewport change also checks
  // the previous rendered bounds, so neither returning objects nor old pixels
  // can be missed. The memo ends with the transient baseline, never the model.
  const layoutTransformMemo = { elements: null as Element[] | null, transforms: new Map<string, string>(),
    deltas: new Map<string, { dx: number; dy: number }>() };
  $: layoutTransforms = (() => {
    const preview = $arrangementPreview;
    const fig = preview ? canvasFigures.find(f => f.id === preview.figureId) : undefined;
    if (!preview || !fig) {
      layoutTransformMemo.elements = null; layoutTransformMemo.transforms.clear(); layoutTransformMemo.deltas.clear();
      return null;
    }
    if (layoutTransformMemo.elements !== fig.elements) {
      layoutTransformMemo.elements = fig.elements; layoutTransformMemo.transforms.clear(); layoutTransformMemo.deltas.clear();
    }
    const z = $viewport.zoom, margin = 32 / z;
    const view = { x: -$viewport.panX / z - fig.x - margin, y: -$viewport.panY / z - fig.y - margin,
      w: hostW / z + margin * 2, h: hostH / z + margin * 2 };
    const transforms = new Map<string, string>(), deltas = new Map<string, { dx: number; dy: number }>();
    for (const el of visibleByFig.get(fig.id) ?? []) {
      const delta = layoutDeltas.get(el.id), transform = preview.transforms.get(el.id);
      if (!delta || !transform) continue;
      const box = rotatedAABB(el), previous = layoutTransformMemo.deltas.get(el.id);
      const oldBox = previous ? { ...box, x: box.x + previous.dx, y: box.y + previous.dy } : box;
      const newBox = { ...box, x: box.x + delta.dx, y: box.y + delta.dy };
      if (rectsIntersect(oldBox, view) || rectsIntersect(newBox, view)) {
        transforms.set(el.id, transform); deltas.set(el.id, delta);
      } else if (previous) {
        transforms.set(el.id, layoutTransformMemo.transforms.get(el.id)!); deltas.set(el.id, previous);
      }
    }
    layoutTransformMemo.transforms = transforms; layoutTransformMemo.deltas = deltas;
    return transforms;
  })();
  $: layoutDirectIds = layoutTransforms && layoutTransforms.size > 128
    ? new Set(canvasFigures.find(f => f.id === $arrangementPreview?.figureId)?.elements
      .filter(el => el.type !== 'plot' && el.type !== 'image' && el.type !== 'model3d' && el.type !== 'fluximg')
      .map(el => el.id) ?? []) : null;
  $: sceneTransforms.update(moveIds, moveTransform, rotIds, rotTransform, layoutTransforms ?? resizeTransforms, layoutDirectIds);
  $: if ($arrangementPreview) {
    if (proxyActive) endZoomProxy();
    cancelSnapshot();
    if (zoomSnap) { revokeSnapshot(zoomSnap); zoomSnap = null; }
    keepSceneHot();
  }

  // F8 frame move: the figure being moved + its transient GPU transform, plus
  // smart-guide lines (world-absolute, drawn full-viewport in the overlay).
  $: figMoveId = dragging && gesture?.kind === "figmove" ? gesture.figId : (null as string | null);
  $: frameBoxScreen = !frame && af && $selectedFrameId === af.id ? {
    x: $viewport.panX + (frameDraft?.x ?? af.x) * $viewport.zoom,
    y: $viewport.panY + (frameDraft?.y ?? af.y) * $viewport.zoom,
    w: (frameDraft?.w ?? af.width) * $viewport.zoom,
    h: (frameDraft?.h ?? af.height) * $viewport.zoom,
  } : null;
  $: frameTransform = `translate3d(${fDX}px, ${fDY}px, 0)`;
  $: frameGuidesScreen =
    gesture?.kind === "figmove"
      ? guides.map((gd) =>
          gd.x != null
            ? { v: true, x: $viewport.panX + gd.x * $viewport.zoom }
            : { v: false, y: $viewport.panY + (gd.y ?? 0) * $viewport.zoom },
        )
      : [];
</script>

<svelte:window
  on:keydown={onKeyDown}
  on:keyup={onKeyUp}
  on:pointerup={endPress}
  on:pointercancel={endPress}
  on:blur={onWinBlur}
  on:dragover|preventDefault
  on:drop|preventDefault
/>

<div
  class="canvas-host"
  use:cursorPress={hostCursor}
  class:ink-cursor={pencilActive && !spaceDown}
  style:--cursor-pencil-light={frame ? null : pencilCursor("light")}
  style:--cursor-pencil-dark={frame ? null : pencilCursor("dark")}
  use:canvasAnnotationTargets
  class:frame
  bind:this={hostEl}
  bind:clientWidth={hostW}
  bind:clientHeight={hostH}
  style:cursor={hostCursor}
  role="application"
  aria-label="Figure canvas"
  on:wheel={onWheel}
  on:pointerdown|capture={foldZoomNow}
  on:pointerdown|capture={beginPress}
  on:pointerdown|capture={retireTextRange}
  on:pointerdown|capture={placeFigure}
  on:pointerdown={onCanvasDown}
  on:pointermove={onPointerMove}
  on:pointerup={onPointerUp}
  on:pointercancel={(e) => { if (!ink.stroke || ink.stroke.pointer === e.pointerId) cancelGesture(); }}
  on:lostpointercapture={(e) => { if (!ink.stroke || ink.stroke.pointer === e.pointerId) cancelGesture(); }}
  on:pointerleave={() => {
    hoverId.set(null);
    hoverFrameId = null;
    partHover = null;
  }}
  on:dblclick={onDblClick}
  on:dragover={onDragOver}
  on:dragleave={onDragLeave}
  on:drop={onDrop}
>
  {#if $figurePlacement && !frame && paneActive}
    <div class="placement-hint" role="status">Click to place the new figure · Esc to cancel</div>
    {#if placementGhost}
      <div class="placement-ghost" style:transform={`translate(${placementGhost.x}px, ${placementGhost.y}px)`} style:width={`${placementGhost.w}px`} style:height={`${placementGhost.h}px`}></div>
    {/if}
  {/if}
  <!-- SCENE: panned via the compositor drive. Live zoom uses a non-animated
       residual scale(zoom/renderZoom), allowing the raster to shrink; a valid
       bounded proxy freezes this scene. Settle folds scale into the SVG.
       will-change only during non-zoom interactions: demotion is the crisp-at-rest
       fix (P6 rationale block in the script; the residual is the ONLY live-zoom
       read allowed inside the scene). -->
  <div class="scene-clip" style:clip-path={cameraClip}>
  <div
    class="scene"
    use:sceneDrive={sceneTransform}
    style:will-change={sceneHot && !zoomUnsettled && !proxyActive ? "transform" : null}
  >
    <svg class="scene-svg" xmlns="http://www.w3.org/2000/svg" bind:this={sceneSvgEl} style:filter={viewAsFilter($viewAs)}>
      <g transform={`scale(${renderZoom})`}>
        {#each visibleFigures as fig (fig.id)}
          {@const bounds = gesture?.kind === "figresize" && gesture.figId === fig.id && frameDraft
            ? { x: frameDraft.x - fig.x, y: frameDraft.y - fig.y, w: frameDraft.w, h: frameDraft.h }
            : { x: 0, y: 0, w: fig.width, h: fig.height }}
          <g
            class:parked={parkedFigs.has(fig.id)}
            style:transform={figMoveId === fig.id ? frameTransform : null}
            style:will-change={figMoveId === fig.id ? "transform" : null}
          >
          <g data-annotation-figure={fig.id} data-atlas-mode={atlasActive ? $atlasView.get(fig.id)?.mode : null} data-atlas-pending={atlasActive && $atlasView.get(fig.id)?.pending ? 'true' : null} transform={`translate(${fig.x} ${fig.y})`} class:cursor-on-light={figureTone(fig) === "light"} class:cursor-on-dark={figureTone(fig) === "dark"}>
            <rect class="fig-shadow" x={bounds.x + 3} y={bounds.y + 4} width={bounds.w} height={bounds.h} />
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <rect
              class="figure-bg"
              class:active={$activeFigureId === fig.id}
              class:frame-selected={$selectedFrameId === fig.id}
              class:droptarget={dropFigId === fig.id}
              x={bounds.x}
              y={bounds.y}
              width={bounds.w}
              height={bounds.h}
              fill={fig.background}
              pointer-events={pencilActive ? "all" : undefined}
              on:pointerdown={(e) => onFigureDown(e, fig)}
            />
            <clipPath id={`clip-${fig.id}`}>
              <rect x={bounds.x} y={bounds.y} width={bounds.w} height={bounds.h} />
            </clipPath>
            {#if gridD && fig.id === $activeFigureId}
              <path class="grid" d={gridD} clip-path={`url(#clip-${fig.id})`} />
            {/if}
            <g clip-path={`url(#clip-${fig.id})`}>
              {#if fig.elements.length === 0 && !atlasIsPicture(fig.id) && !pencilActive}
                <!-- Empty-figure affordance: point at the three import paths. Constant
                     screen size (÷renderZoom — NEVER live zoom inside the scene, P6;
                     like .figure-label); pointer-events:none so it never blocks canvas
                     gestures or the drop target. -->
                <text
                  class="empty-hint"
                  x={fig.width / 2}
                  y={fig.height / 2}
                  font-size={12 / renderZoom}
                >
                  <tspan x={fig.width / 2} dy={-5 / renderZoom}>{frame ? "Drop PNG/SVG plots here" : "Drop PNG/SVG plots or GLB models here"}</tspan>
                  <tspan x={fig.width / 2} dy={18 / renderZoom}>Ctrl+Shift+K import · Alt+G plots</tspan>
                </text>
              {/if}
              {#if atlasActive && fig.id === $activeFigureId && $atlasView.get(fig.id)?.mode === 'warming' && $figureRasters.get(fig.id)}
                {@const raster = $figureRasters.get(fig.id)}
                <!-- R2: the activated figure's picture sits BEHIND its warming slots -->
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <image x="0" y="0" width={fig.width} height={fig.height} preserveAspectRatio="none"
                  href={raster?.dataUrl} data-figure-raster={fig.id} data-raster-key={raster?.key}
                  class="figure-raster" on:pointerdown={(e) => onFigureDown(e, fig)} />
                {@const detail = $figureDetails.get(fig.id)}
                {#if detail?.shown}
                  <!-- svelte-ignore a11y_no_static_element_interactions -->
                  <image x={detail.region.x} y={detail.region.y} width={detail.region.w} height={detail.region.h} preserveAspectRatio="none"
                    href={detail.url} data-figure-detail={fig.id} data-detail-scale={detail.S}
                    class="figure-raster figure-detail" on:pointerdown={(e) => onFigureDown(e, fig)} />
                {/if}
              {/if}
              {#each visibleByFig.get(fig.id) ?? [] as el (el.id)}
                <ElementSlot
                  element={el}
                  figure={fig}
                  {sceneTransforms}
                  onPointerDown={onElementDown}
                  onDoubleClick={onElementDblClick}
                  plotManifest={el.type === "plot" ? $plotManifests[el.assetId] : null}
                  generation={el.type === "plot" ? $plotGen[el.assetId] : el.type === "model3d" ? $model3dPosterRevision : 0}
                  partStates={presentation?.partStates?.[el.id]}
                  ghost={presentation?.ghostHidden}
                  hidden={hiddenPresentationIds.has(el.id)}
                  opacity={atlasActive && $atlasView.get(fig.id)?.mode === 'warming' && fig.id !== $activeFigureId ? 0 : presentation?.elementStates?.[el.id]?.opacity ?? 1}
                  absent={absentPresentationIds.has(el.id)}
                  editingHidden={(editingId === el.id && !editingInfo?.showsRuns) || $paintedModelPreviews.has(el.id)}
                  gestureHidden={gestureHiddenIds.has(el.id)}
                  override={sceneOverrides.get(el.id) ?? null}
                  parked={(parkedEls.get(fig.id)?.has(el.id) ?? false) || (atlasWarmGen >= 0 && !!atlasWarmBox.w?.hidden.has(el.id) && atlasWarmBox.w.figId === fig.id)}
                />
              {/each}
              {#if atlasActive && ($atlasView.get(fig.id)?.mode === 'raster' || $atlasView.get(fig.id)?.mode === 'warming' && fig.id !== $activeFigureId)}
                {@const raster = $figureRasters.get(fig.id)}
                {#if raster}
                  <!-- svelte-ignore a11y_no_static_element_interactions -->
                  <image x="0" y="0" width={fig.width} height={fig.height} preserveAspectRatio="none"
                    href={raster.dataUrl} data-figure-raster={fig.id} data-raster-key={raster.key}
                    class="figure-raster" on:pointerdown={(e) => onFigureDown(e, fig)} />
                  {@const detail = $figureDetails.get(fig.id)}
                  {#if detail?.shown && ($atlasView.get(fig.id)?.mode === 'warming' || detail.key === raster.key)}
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <image x={detail.region.x} y={detail.region.y} width={detail.region.w} height={detail.region.h} preserveAspectRatio="none"
                      href={detail.url} data-figure-detail={fig.id} data-detail-scale={detail.S}
                      class="figure-raster figure-detail" on:pointerdown={(e) => onFigureDown(e, fig)} />
                  {/if}
                {/if}
              {/if}
            </g>
            {#if !frame}
              <!-- Figure-arrangement chrome (drag-by-title, name label) only
                   makes sense with multiple frames on screen — suppressed in
                   frame (slide) mode. -->
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <rect
                class="figure-titlebar"
                x={bounds.x}
                y={bounds.y - 22 / renderZoom}
                width={Math.max(fig.width, 120 / renderZoom)}
                height={18 / renderZoom}
                on:pointerdown={(e) => startFigMove(e, fig)}
              />
              <text class="figure-label" x={bounds.x} y={bounds.y - 8 / renderZoom} font-size={13 / renderZoom}>{fig.nickname ? `${fig.name} · ${fig.nickname}` : fig.name}</text>
            {/if}
          </g>
          </g>
        {/each}
      </g>
    </svg>
  </div>

  <!-- ZOOM PROXY: an invisible cached raster at rest; it carries a
       zoom burst on the compositor while the live scene above stays frozen
       behind opaque host-color mattes. Apply View-as to each canvas child; the
       unfiltered mattes prevent alpha duplication and seams between planes.
       Simulation changes work mid-burst without recapturing the bitmap. -->
  <div class="zoom-proxy-backdrop" class:live={proxyActive} style:background-color={proxyMatte} aria-hidden="true"></div>
  {#if backing}
    <div
      class="zoom-proxy-coarse"
      class:live={proxyActive}
      data-overview={backing === overview?.raster ? "" : null}
      data-world-box={`${backing.bx} ${backing.by} ${backing.bw} ${backing.bh}`}
      data-raster-size={`${backing.w} ${backing.h}`}
      style:width={`${backing.w}px`}
      style:height={`${backing.h}px`}
      style:background-color={proxyMatte}
      use:hostCanvas={{ canvas: backing.canvas, filter: viewAsFilter($viewAs) }}
      use:coarseDrive={coarseTransform}
    ></div>
  {/if}
  {#if zoomSnap}
    <div
      class="zoom-proxy"
      class:live={proxyActive && sharpShown}
      data-snap={zoomSnap.gen}
      data-world-box={`${zoomSnap.bx} ${zoomSnap.by} ${zoomSnap.bw} ${zoomSnap.bh}`}
      data-raster-size={`${zoomSnap.w} ${zoomSnap.h}`}
      style:width={`${zoomSnap.w}px`}
      style:height={`${zoomSnap.h}px`}
      style:background-color={proxyMatte}
      use:hostCanvas={{ canvas: zoomSnap.canvas, filter: viewAsFilter($viewAs) }}
      use:proxyDrive={proxyTransform}
    ></div>
  {/if}
  </div>
  {#if pencilActive}
    <canvas aria-hidden="true" class="pencil-preview" use:mountPencil style:filter={viewAsFilter($viewAs)}></canvas>
  {/if}
  <!-- OVERLAY: screen-space, cheap; all live interaction chrome + previews -->
  <svg class="overlay-svg" xmlns="http://www.w3.org/2000/svg">
    {#if hoverFrame}
      <rect class="hover-frame" x={$viewport.panX + hoverFrame.x * $viewport.zoom} y={$viewport.panY + hoverFrame.y * $viewport.zoom}
        width={hoverFrame.width * $viewport.zoom} height={hoverFrame.height * $viewport.zoom} fill="none" />
    {/if}
    {#each presentationHighlights as box}
      <rect class="presentation-target" x={box.x} y={box.y} width={box.w} height={box.h} rx="2" />
    {/each}
    <!-- resized element preview (a move uses a live scene transform instead — F5) -->
    {#if dragging && gestureFig && gesture?.kind === "resize" && !gesture.crop}
      <g transform={dragTransform} style="will-change: transform">
        {#each overlayResizedEls as el (el.id)}
          <ElementView element={el} haloBackground={gestureFig.background} />
        {/each}
      </g>
    {/if}

    <!-- crop gesture (P5): full-content ghost + live window (clipped copy) + outline + chip -->
    {#if cropOverlay && gestureFig}
      <g transform={drawPreviewTransform}>
        <g transform={cropOverlay.wrap}>
          <clipPath id="flux-crop-live">
            <rect
              x={cropOverlay.clip.x}
              y={cropOverlay.clip.y}
              width={cropOverlay.clip.w}
              height={cropOverlay.clip.h}
            />
          </clipPath>
          <g opacity="0.35"><g id="flux-crop-ghost"><ElementView element={cropOverlay.ghost} haloBackground={gestureFig.background} /></g></g>
          <!-- the live window is the SAME content: a native <use> clone of the ghost (full opacity,
               clipped) instead of a second ElementView — a second plot mount was ~120 ms at crop start -->
          <use href="#flux-crop-ghost" clip-path="url(#flux-crop-live)" />
          <rect
            class="crop-outline"
            x={cropOverlay.clip.x}
            y={cropOverlay.clip.y}
            width={cropOverlay.clip.w}
            height={cropOverlay.clip.h}
            fill="none"
            vector-effect="non-scaling-stroke"
          />
        </g>
      </g>
      {#if cropChip}
        <rect class="crop-chip-bg" x={cropChip.x + 14} y={cropChip.y - 26} width="44" height="18" rx="4" />
        <text class="crop-chip" x={cropChip.x + 36} y={cropChip.y - 17} text-anchor="middle" dominant-baseline="central">Crop</text>
      {/if}
    {/if}

    <!-- draw preview -->
    {#if preview && gesture?.kind === "draw" && gestureFig}
      <g transform={drawPreviewTransform}>
        <ElementView element={preview} haloBackground={gestureFig.background} />
      </g>
    {/if}
    <!-- the T tool's paragraph-box draft: the wrap width being drawn -->
    {#if textBox && gesture?.kind === "textbox" && gestureFig}
      <g transform={drawPreviewTransform}>
        <rect class="textbox-draft" x={textBox.x} y={textBox.y} width={textBox.w} height={textBox.h} vector-effect="non-scaling-stroke" />
      </g>
    {/if}

    <!-- smart guides (move) -->
    {#each guidesScreen as gd}
      {#if gd.v}
        <line class="guide" x1={gd.x} y1={gd.a} x2={gd.x} y2={gd.b} />
      {:else}
        <line class="guide" x1={gd.a} y1={gd.y} x2={gd.b} y2={gd.y} />
      {/if}
    {/each}

    <!-- smart guides (frame move) — full-viewport lines -->
    {#each frameGuidesScreen as gd}
      {#if gd.v}
        <line class="guide" x1={gd.x} y1={0} x2={gd.x} y2={hostH} />
      {:else}
        <line class="guide" x1={0} y1={gd.y} x2={hostW} y2={gd.y} />
      {/if}
    {/each}

    <!-- WP 3.2: what a connector end would stick to -->
    {#each attachCandidates as c}
      <rect class="attach-candidate" x={c.x} y={c.y} width={c.w} height={c.h} rx="3" />
    {/each}

    <!-- marquee -->
    {#if marqueeScreen}
      <rect class="marquee" x={marqueeScreen.x} y={marqueeScreen.y} width={marqueeScreen.w} height={marqueeScreen.h} />
    {/if}

    <!-- hover outline: previews what a click would select. Lines/paths trace
         their own geometry (Figma); everything else gets the box. -->
    {#if hoverInfo}
      {#if hoverInfo.trace}
        <g transform={hoverInfo.trace.tf}>
          <path class="hover-trace" d={hoverInfo.trace.d} vector-effect="non-scaling-stroke" />
        </g>
      {:else}
        <rect class="hover-box" x={hoverInfo.x} y={hoverInfo.y} width={hoverInfo.w} height={hoverInfo.h} fill="none" />
      {/if}
    {/if}

    <!-- measurement caliper (Alt + selection): red gap dimensions -->
    {#each measureScreen as m}
      <line class="measure" x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} />
      {#if m.horizontal}
        <line class="measure" x1={m.x1} y1={m.y1 - 4} x2={m.x1} y2={m.y1 + 4} />
        <line class="measure" x1={m.x2} y1={m.y2 - 4} x2={m.x2} y2={m.y2 + 4} />
      {:else}
        <line class="measure" x1={m.x1 - 4} y1={m.y1} x2={m.x1 + 4} y2={m.y1} />
        <line class="measure" x1={m.x2 - 4} y1={m.y2} x2={m.x2 + 4} y2={m.y2} />
      {/if}
      <rect class="measure-bg" x={m.mx - (m.label.length * 3.5 + 5)} y={m.my - 8} width={m.label.length * 7 + 10} height="16" rx="3" />
      <text class="measure-label" x={m.mx} y={m.my} text-anchor="middle" dominant-baseline="central">{m.label}</text>
    {/each}

    <!-- equal-spacing snap dimensions (F7, during a move) -->
    {#each spacingScreen as m}
      <line class="measure" x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} />
      {#if m.horizontal}
        <line class="measure" x1={m.x1} y1={m.y1 - 4} x2={m.x1} y2={m.y1 + 4} />
        <line class="measure" x1={m.x2} y1={m.y2 - 4} x2={m.x2} y2={m.y2 + 4} />
      {:else}
        <line class="measure" x1={m.x1 - 4} y1={m.y1} x2={m.x1 + 4} y2={m.y1} />
        <line class="measure" x1={m.x2 - 4} y1={m.y2} x2={m.x2 + 4} y2={m.y2} />
      {/if}
      <rect class="measure-bg" x={m.mx - (m.label.length * 3.5 + 5)} y={m.my - 8} width={m.label.length * 7 + 10} height="16" rx="3" />
      <text class="measure-label" x={m.mx} y={m.my} text-anchor="middle" dominant-baseline="central">{m.label}</text>
    {/each}

    {#if frameBoxScreen && ($activeTool === "select" || $activeTool === "scale")}
      <rect class="sel-box" x={frameBoxScreen.x} y={frameBoxScreen.y} width={frameBoxScreen.w} height={frameBoxScreen.h} fill="none" />
      {#each HANDLES as handle}
        {@const hit = frameHandleRect(handle, frameBoxScreen)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <rect class="frame-resize-handle" class:corner={handle.length === 2} data-frame-handle={handle}
          x={hit.x} y={hit.y} width={hit.w} height={hit.h} style:cursor={resizeCursorVar(handle)}
          on:pointerdown={(e) => startFrameResize(e, handle)}><title>Resize figure — Shift keeps proportions</title></rect>
      {/each}
    {/if}

    <!-- selection box + handles (hidden during node-edit — nodes stand in) -->
    {#if lineEndsScreen && !editingInfo && !editPathId && !pencilActive}
      <!-- Figma parity: a single selected line gets its two ENDPOINT handles
           (drag one to pivot about the other) — no bbox, no rotate handle
           (endpoints subsume rotation; the bbox degenerates for h/v lines). -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <!-- an end stuck to a shape (WP 3.2) is drawn filled -->
      <circle
        class="endpoint-handle"
        class:attached={!!(selLine && isLineAttach(selLine.attach) && selLine.attach.start)}
        cx={lineEndsScreen.a.x}
        cy={lineEndsScreen.a.y}
        r="5"
        on:pointerdown={(e) => onLineEndDown(e, 1)}
      />
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <circle
        class="endpoint-handle"
        class:attached={!!(selLine && isLineAttach(selLine.attach) && selLine.attach.end)}
        cx={lineEndsScreen.b.x}
        cy={lineEndsScreen.b.y}
        r="5"
        on:pointerdown={(e) => onLineEndDown(e, 2)}
      />
    {:else if selChrome && !editingInfo && !editPathId && !fluximgLiveItem && !pencilActive}
      <g class="sel-chrome" class:cursor-on-light={chromeToneNow === "light"} class:cursor-on-dark={chromeToneNow === "dark"} use:chromeDrive={selChromeTransform}>
      <rect class="sel-box" x={selChrome.x} y={selChrome.y} width={selChrome.w} height={selChrome.h} fill="none" />
      {#if !selLocked}
        <!-- rotate handle: circle above the top-centre resize handle, on a stem -->
        <line
          class="rot-stem"
          x1={selChrome.x + selChrome.w / 2}
          y1={selChrome.y}
          x2={selChrome.x + selChrome.w / 2}
          y2={selChrome.y - 15}
        />
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <circle
          class="rot-handle"
          cx={selChrome.x + selChrome.w / 2}
          cy={selChrome.y - 20}
          r="5"
          on:pointerdown={onRotateDown}
        />
        {#if gesture?.kind === "rotate" && rotateTip}
          <text class="rot-tip" x={selChrome.x + selChrome.w / 2 + 12} y={selChrome.y - 18}>{rotateTip}</text>
        {/if}
        {#if resizeTip}
          <text class="rot-tip size-tip" x={selChrome.x + selChrome.w / 2} y={selChrome.y + selChrome.h + 16}>{resizeTip}</text>
        {/if}
        <!-- hit zones in paint order (rotate → edge → corner: the topmost wins) -->
        {#each selZones as z, i (`${z.kind}:${"handle" in z ? z.handle : z.zone}:${i}`)}
          {#if z.kind === "rotate"}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <rect class="zone rotate" data-zone={z.zone} x={z.rect.x} y={z.rect.y} width={z.rect.w} height={z.rect.h}
              style:cursor={rotateCursorVar(z.zone)} on:pointerdown={(e) => onRotateDown(e, z.zone)} />
          {:else}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <rect class="zone {z.kind}" data-h={z.handle} x={z.rect.x} y={z.rect.y} width={z.rect.w} height={z.rect.h}
              style:cursor={resizeCursorVar(z.handle)} on:pointerdown={(e) => onHandleDown(e, z.handle, z.kind)} />
          {/if}
        {/each}
        <!-- the four drawn corner squares (the corner ZONE beneath takes the press) -->
        {#each handlesScreen as hd (hd.h)}
          <rect class="handle" data-h={hd.h} x={hd.x} y={hd.y} width={HS} height={HS} />
        {/each}
      {/if}
      </g>
    {/if}

    <!-- selected plot part(s): a group / series pick outlines every drawn leaf -->
    {#if partBoxesScreen.length > BOX_RECTS}
      <path class="part-box" data-part-boxes={partBoxesScreen.length} d={boxesPath(partBoxesScreen)} fill="none" />
    {:else}
      {#each partBoxesScreen as b, i (i)}
        <rect class="part-box" x={b.x} y={b.y} width={b.w} height={b.h} fill="none" />
      {/each}
    {/if}

    <!-- the X-ray row under the pointer (xray/hoverHook) -->
    {#if xrayHoverScreen.length && !gesture && $xrayOpen}
      <path class="part-hover xray-hover" data-xray-hover={xrayHoverScreen.length} d={boxesPath(xrayHoverScreen)} fill="none" />
    {/if}

    <!-- parts being MOVED (partBoxesScreen suppresses itself during gestures) -->
    {#each partMoveBoxes as b, i (i)}
      <rect class="part-box" x={b.x} y={b.y} width={b.w} height={b.h} fill="none" />
    {/each}

    <!-- the in-plot marquee (ctrl-drag from a plot's whitespace) and the parts it holds -->
    {#if partMarqueeBox}
      {#each partMarqueePreview as b, i (i)}
        <rect class="part-preview" data-part-preview x={b.x - 2} y={b.y - 2} width={b.w + 4} height={b.h + 4} fill="none" />
      {/each}
      <rect class="marquee" data-part-marquee x={partMarqueeBox.x} y={partMarqueeBox.y} width={partMarqueeBox.w} height={partMarqueeBox.h} />
    {/if}

    <!-- deep-select hover target (ctrl/meta held over a plot part), with its data readout -->
    {#if partHover && !gesture}
      <rect
        class="part-hover"
        x={partHover.x}
        y={partHover.y}
        width={partHover.w}
        height={partHover.h}
        fill="none"
      />
      {#if partHover.text}
        {@const readoutLines = partHover.text.split("\n")}
        <g class="part-readout" data-part-readout transform={`translate(${partHover.x + partHover.w + 6} ${partHover.y})`}>
          <rect class="part-readout-bg" x="0" y="0" width={Math.max(...readoutLines.map((l) => l.length)) * 6.2 + 12} height={readoutLines.length * 14 + 8} rx="3" />
          {#each readoutLines as line, i}
            <text class="part-readout-text" class:title={i === 0} x="6" y={16 + i * 14}>{line}</text>
          {/each}
        </g>
      {/if}
    {/if}

    <!-- pen preview: committed curve (solid) + rubber-band to cursor (dashed) -->
    {#if penMainD}
      <g transform={penTransform}>
        <path class="pen-line" d={penMainD} vector-effect="non-scaling-stroke" />
        {#if penBandD}
          <path class="pen-band" d={penBandD} vector-effect="non-scaling-stroke" />
        {/if}
      </g>
      {#if penHandle}
        {#if penHandle.ox != null}
          <line class="node-handle-line" x1={penHandle.bx} y1={penHandle.by} x2={penHandle.ox} y2={penHandle.oy} />
          <circle class="node-handle" cx={penHandle.ox} cy={penHandle.oy} r="3.5" />
        {/if}
        {#if penHandle.ix != null}
          <line class="node-handle-line" x1={penHandle.bx} y1={penHandle.by} x2={penHandle.ix} y2={penHandle.iy} />
          <circle class="node-handle" cx={penHandle.ix} cy={penHandle.iy} r="3.5" />
        {/if}
      {/if}
      {#each penAnchors as a}
        <circle
          class="pen-anchor"
          class:first={a.first}
          class:smooth={a.smooth}
          class:hot={a.first && !!penAssist?.close}
          cx={a.x}
          cy={a.y}
          r={a.first ? (penAssist?.close ? 6.5 : 5) : 4}
        />
      {/each}
      {#if penAssist}
        {#each penAssist.aligns as l}
          <line class="pen-guide" x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />
        {/each}
        {#each penAssist.ticks as t}
          <line class="pen-tick" x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} />
        {/each}
        {#if penAssist.cursor}
          <circle class="pen-cursor" class:close={penAssist.close} cx={penAssist.cursor.x} cy={penAssist.cursor.y} r={penAssist.close ? 9 : 3} />
        {/if}
      {/if}
    {/if}

    <!-- node-edit overlay: outline + segment-insert markers + handles + nodes.
         Sub-modes trim the chrome: pen renders passive nodes (+hot endpoint
         rings — clicks fall through to placement); delete renders only the
         clickable nodes (red hover). -->
    {#if editInfo && editScreen}
      <g transform={editTransform}>
        <path class="node-edit-path" d={nodeDragLive?.d ?? editInfo.el.d} vector-effect="non-scaling-stroke" /></g>
      {#if editMode === "edit"}
        <!-- wide per-segment hit strokes: ctrl+drag BENDS the segment (Figma).
             Plain clicks fall through (no handler consumes them). -->
        {#each editScreen.segsD as sg}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <path class="seg-hit" class:bendable={ctrlDown} d={sg.d} on:pointerdown={(e) => onSegDown(e, sg.s)} />
        {/each}
        {#each editScreen.mids as m}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <circle
            class="node-insert"
            cx={m.x}
            cy={m.y}
            r="4"
            on:pointerdown={(e) => {
              if (e.ctrlKey) {
                onSegDown(e, m.s); // ctrl on the midpoint marker bends too
                return;
              }
              e.stopPropagation();
              insertNodeAt(m.s);
            }}
          />
        {/each}
        {#each editScreen.nodes as n}
          {#if n.hIn}
            <line class="node-handle-line" x1={n.x} y1={n.y} x2={n.hIn.x} y2={n.hIn.y} />
          {/if}
          {#if n.hOut}
            <line class="node-handle-line" x1={n.x} y1={n.y} x2={n.hOut.x} y2={n.hOut.y} />
          {/if}
        {/each}
        {#each editScreen.nodes as n}
          {#if n.hIn}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <circle class="node-handle" cx={n.hIn.x} cy={n.hIn.y} r="3.5" on:pointerdown={(e) => onNodeDown(e, n.i, "in")} />
          {/if}
          {#if n.hOut}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <circle class="node-handle" cx={n.hOut.x} cy={n.hOut.y} r="3.5" on:pointerdown={(e) => onNodeDown(e, n.i, "out")} />
          {/if}
        {/each}
      {/if}
      {#if editMode === "pen" && !editClosed}
        <!-- connectable-endpoint affordance (the seed endpoint drops its ring) -->
        {#each editScreen.nodes as n}
          {#if (n.i === 0 && penSeed?.end !== "start") || (n.i === editNodes.length - 1 && penSeed?.end !== "end")}
            <circle class="pen-anchor-ring" cx={n.x} cy={n.y} r="7.5" />
          {/if}
        {/each}
      {/if}
      {#each editScreen.nodes as n}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        {#if n.smooth}
          <circle
            class="node-pt"
            class:sel={n.sel}
            class:passive={editMode === "pen"}
            class:del={editMode === "delete"}
            cx={n.x}
            cy={n.y}
            r="4.5"
            on:pointerdown={(e) => onNodeDown(e, n.i, "node")}
            on:dblclick={(e) => {
              e.stopPropagation();
              if (editMode === "edit") toggleNodeType(n.i);
            }}
          />
        {:else}
          <rect
            class="node-pt"
            class:sel={n.sel}
            class:passive={editMode === "pen"}
            class:del={editMode === "delete"}
            x={n.x - 4}
            y={n.y - 4}
            width="8"
            height="8"
            on:pointerdown={(e) => onNodeDown(e, n.i, "node")}
            on:dblclick={(e) => {
              e.stopPropagation();
              if (editMode === "edit") toggleNodeType(n.i);
            }}
          />
        {/if}
      {/each}
      {#if nodeAxisGuide}
        <line class="pen-guide axis" x1={nodeAxisGuide.x1} y1={nodeAxisGuide.y1} x2={nodeAxisGuide.x2} y2={nodeAxisGuide.y2} />
      {/if}
    {/if}

    <!-- ruler guides (Feature 11): draggable guide lines + live preview -->
    {#each guideScreen as g}
      {#if g.vertical}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <line class="guide-hit gx" x1={g.sx} y1={g.a} x2={g.sx} y2={g.b} on:pointerdown={(e) => onGuideDown(e, "x", g.pos)} />
        <line class="guide-line" class:preview={g.preview} x1={g.sx} y1={g.a} x2={g.sx} y2={g.b} />
      {:else}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <line class="guide-hit gy" x1={g.a} y1={g.sy} x2={g.b} y2={g.sy} on:pointerdown={(e) => onGuideDown(e, "y", g.pos)} />
        <line class="guide-line" class:preview={g.preview} x1={g.a} y1={g.sy} x2={g.b} y2={g.sy} />
      {/if}
    {/each}

    <!-- rulers (Feature 11): screen-space strips, drag out a guide -->
    {#if $settings.showRulers}
      <rect class="ruler" x={RULER} y="0" width={Math.max(0, hostW - RULER)} height={RULER} on:pointerdown={(e) => onRulerDown(e, "y")} role="presentation" />
      {#each rulerHTicks as t}
        <line class="ruler-tick" x1={t.sx} y1={RULER - 6} x2={t.sx} y2={RULER} />
        <text class="ruler-label" x={t.sx + 3} y="9">{t.label}</text>
      {/each}
      <rect class="ruler" x="0" y={RULER} width={RULER} height={Math.max(0, hostH - RULER)} on:pointerdown={(e) => onRulerDown(e, "x")} role="presentation" />
      {#each rulerVTicks as t}
        <line class="ruler-tick" x1={RULER - 6} y1={t.sy} x2={RULER} y2={t.sy} />
        <text class="ruler-label" x="10" y={t.sy - 3} transform={`rotate(-90 10 ${t.sy - 3})`}>{t.label}</text>
      {/each}
      <rect class="ruler-corner" x="0" y="0" width={RULER} height={RULER} />
    {/if}
    {#if paneActive && af && ($alignArrange?.figureId === af.id || ((!gesture || gesture.kind === "pan") && !nodeDrag && !bendDrag && $passiveArrangement?.figureId === af.id))}
      <ArrangeGapOverlay viewport={$viewport} figureX={af.x} figureY={af.y} width={hostW} height={hostH} />
    {/if}
    <!-- Crystallize (Shift+A): the offer beside a loose selection, and what it recognized. -->
    {#if paneActive && af && !$alignArrange && (!gesture || gesture.kind === "pan") && !nodeDrag && !bendDrag && ($crystallizeOffer?.figureId === af.id || $crystallizeNotice?.figureId === af.id)}
      <CrystallizeOverlay viewport={$viewport} figureX={af.x} figureY={af.y} width={hostW} height={hostH} />
    {/if}
    <!-- The property menu's measure of the selected object: the one dimension its row has in hand. -->
    <!-- (Figure only: on a slide an object can stand somewhere other than where its numbers say.) -->
    {#if paneActive && af && $fluxFigMeasure && !presentation}
      <MeasureOverlay viewport={$viewport} figureX={af.x} figureY={af.y} elements={af.elements} />
    {/if}
  </svg>

  {#if editPathId}
    <!-- node-edit sub-mode HUD: which mode is live + the hotkeys -->
    <div class="node-hud" role="status">
      <b class:on={editMode === "edit"}>V edit</b>
      <b class:on={editMode === "pen"}>P pen</b>
      <b class:on={editMode === "delete"}>D delete</b>
      <span>Esc done</span>
    </div>
  {/if}

  {#if editingInfo}
    <!-- Editor⇄render parity: sizing auto = hugging box, no wrap (pre + slack);
         auto-h/fixed = pre-wrap at EXACTLY the model width (content-box), long
         words break like text.ts wrapText; line-height mirrors lineH(el), and
         alignment/tracking mirror the arrangement — the box itself is already
         dropped by blockLayout's vertical offset above, so the caret lands on
         the glyphs at any vertical alignment. CSS `justify` leaves the last
         line of each paragraph natural, the same rule the renderer follows.
         Paragraph spacing is the one thing a textarea cannot mirror (it has no
         paragraph boxes); the gaps reappear the moment the edit commits. -->
    <textarea
      bind:this={taEl}
      class="text-edit"
      class:ghost-text={editingInfo.showsRuns}
      value={editingInfo.el.text}
      spellcheck="false"
      style={`left:${editingInfo.left}px; top:${editingInfo.top}px;
        font-family:${editingInfo.el.fontFamily};
        font-size:${editingInfo.el.fontSize * $viewport.zoom}px;
        font-weight:${editingInfo.el.fontWeight};
        font-style:${editingInfo.el.fontStyle};
        ${editingInfo.el.underline ? "text-decoration:underline;" : ""}
        line-height:${editingInfo.el.lineHeight ?? 1.2};
        letter-spacing:${textTracking(editingInfo.el) * $viewport.zoom}px;
        color:${editingInfo.showsRuns ? "transparent" : editingInfo.el.color};
        ${editingInfo.halo && !editingInfo.showsRuns ? `-webkit-text-stroke:${editingInfo.halo.w * $viewport.zoom}px ${editingInfo.halo.color}; paint-order:stroke fill;` : ""}
        text-align:${editingInfo.el.align};
        white-space:${editingInfo.el.sizing === "auto" ? "pre" : "pre-wrap"};
        overflow-wrap:${editingInfo.el.sizing === "auto" ? "normal" : "break-word"};
        width:${editingInfo.el.sizing === "auto"
          ? Math.max(editingInfo.el.width, 8) * $viewport.zoom + 4
          : Math.max(editingInfo.el.width, 8) * $viewport.zoom}px;
        height:${Math.max(
          editingInfo.el.height,
          Math.ceil(editingInfo.L.height),
          editingInfo.el.fontSize,
        ) * $viewport.zoom + 2}px;`}
      on:input={onTextInput}
      on:blur={finishEdit}
      on:pointerdown|stopPropagation={() => typingStyle.set(null)}
      on:dblclick|stopPropagation
      on:keydown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          publishTextRange(null);
          typingStyle.set(null);
          textEdits.cancel();
          editingId = null;
          return;
        }
        if ((e.ctrlKey || e.metaKey) && !e.altKey) {
          const k = e.key.toLowerCase();
          if (k === "b" || k === "i" || k === "u") {
            e.preventDefault();
            e.stopPropagation();
            onTextEditToggle(k === "b" ? "bold" : k === "i" ? "italic" : "underline");
            return;
          }
          // Superscript: Ctrl+"+" (Ctrl+Shift+= on a US layout) or Ctrl+".".
          // Subscript: Ctrl+"=" or Ctrl+",". Read from e.key so any layout works.
          if (k === "+" || k === "." || k === "=" || k === ",") {
            e.preventDefault();
            e.stopPropagation();
            onTextEditToggle(k === "+" || k === "." ? "super" : "sub");
            return;
          }
        }
        endTypingStyleOnNavigation(e);
      }}
    ></textarea>
  {/if}
  {#if fluximgLiveItem}
    {#key fluximgLiveItem.el.id}
      <FluximgLiveOverlay element={fluximgLiveItem.el} partOpacity={fluximgLivePartOpacity} beginPan={() => { spaceDown = true; }} moveView={moveViewForBoard} left={$viewport.panX + (fluximgLiveItem.fig.x + fluximgLiveItem.el.x) * $viewport.zoom} top={$viewport.panY + (fluximgLiveItem.fig.y + fluximgLiveItem.el.y) * $viewport.zoom} zoom={$viewport.zoom} />
    {/key}
  {/if}
  {#if tiffAskFig && $tiffAsk}
    <!-- A TIFF that does not say how its pages are ordered: asked where it will land (fluximg/tiffImport.ts). -->
    <TiffAskSurface host={{ w: hostW, h: hostH }} x={$viewport.panX + (tiffAskFig.x + $tiffAsk.at.x) * $viewport.zoom} y={$viewport.panY + (tiffAskFig.y + $tiffAsk.at.y) * $viewport.zoom} />
  {/if}
  {#each modelOverlayItems as item (item.el.id)}
    {#if item.el.type === "model3d"}
      <OrbitOverlay element={item.el} beginPan={() => { spaceDown = true; }} left={$viewport.panX + (item.fig.x + item.el.x) * $viewport.zoom} top={$viewport.panY + (item.fig.y + item.el.y) * $viewport.zoom} zoom={$viewport.zoom} />
    {/if}
  {/each}
</div>

<style>
  .placement-hint { position: absolute; top: 30px; left: 50%; transform: translateX(-50%); z-index: 10; pointer-events: none; padding: 8px 12px; background: var(--c-surface); border: 1px solid var(--c-line-strong); color: var(--c-tx); font: 12px var(--font-ui); }
  .placement-ghost { position: absolute; left: 0; top: 0; z-index: 9; pointer-events: none; box-sizing: border-box; border: 1px dashed var(--c-accent); background: color-mix(in srgb, var(--c-accent) 6%, transparent); }
  .frame-resize-handle { fill: transparent; pointer-events: all; }
  .frame-resize-handle:hover { fill: var(--c-accent); fill-opacity: 0.25; }
  .frame-resize-handle.corner { fill: var(--c-bg); stroke: var(--c-accent); stroke-width: 1.5; }

  .scene-clip { position: absolute; inset: 0; }
  /* Chromium chooses the native tablet cursor before dispatching pointerover.
     Resolve it during hit testing, on the hovered leaf only. Switching the
     container name invalidates the query's consumers, not every plot node
     as a descendant selector or an inherited variable flip would. */
  .ink-cursor { container-name: pencil; }
  .scene-svg :global(.cursor-on-light) { --cursor-pencil: var(--cursor-pencil-light); }
  .canvas-host:not(.frame), .scene-svg :global(.cursor-on-dark) { --cursor-pencil: var(--cursor-pencil-dark); }
  @container pencil style(--cursor-pencil: var(--cursor-pencil-dark)) {
    .scene-svg :global(:is(path, rect, ellipse, circle, line, polyline, polygon, image, use, text, tspan):hover) {
      cursor: var(--cursor-pencil);
    }
  }
  .pencil-preview { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .pencil-preview + .overlay-svg .guide-hit { pointer-events: none; }
  /* Never inline: snapshots serialize the DOM without component CSS, so
     parked artwork still reaches the zoom raster. */
  .parked { display: none; }
  .zoom-proxy-backdrop { position: absolute; inset: 0; visibility: hidden; background: var(--c-canvas); pointer-events: none; }
  .zoom-proxy-backdrop.live { visibility: visible; }
  .canvas-host.frame .zoom-proxy-backdrop { background: var(--c-canvas-slide, #17181b); }
  .presentation-target { fill: color-mix(in srgb, var(--c-accent) 12%, transparent); stroke: var(--c-accent); stroke-width: 2; stroke-dasharray: 5 3; pointer-events: none; }
  .canvas-host {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--c-canvas);
    touch-action: none;
    user-select: none;
  }
  /* Slide (frame) mode: the noticeably darker editor backdrop — the one
     required visual differentiator between Slide and Figure editing. */
  .canvas-host.frame {
    background: var(--c-canvas-slide, #17181b);
  }
  .fig-shadow {
    fill: var(--c-canvas-shadow);
  }
  .scene {
    position: absolute;
    inset: 0;
    transform-origin: 0 0; /* residual zoom scale composes about the pan origin */
    /* P6: NO permanent will-change here — promotion is inline-only while
       sceneHot (a permanently promoted layer gets budget-limited tiles at high
       zoom ⇒ blurry at rest + Electron tile-memory spam; see the rationale
       block in the script). `contain: paint` is likewise FORBIDDEN: it clips
       panned content outside the host box. */
  }
  .zoom-proxy,
  .zoom-proxy-coarse {
    position: absolute;
    left: 0;
    top: 0;
    pointer-events: none;
    transform-origin: 0 0;
    opacity: 0; /* truly invisible at rest, including after panning or editing */
    will-change: transform; /* its own fixed-size layer: promoted for the gesture, never grows with zoom */
    user-select: none;
  }
  .zoom-proxy.live,
  .zoom-proxy-coarse.live {
    opacity: 1;
  }
  .scene-svg {
    position: absolute;
    inset: 0;
    /* Window-sized, not host-sized (the host clips it): resizing an SVG root lays
       out and repaints all of its content, so a host-sized scene re-laid tens of
       thousands of plot nodes on every move of a sidebar drag. */
    width: 100vw;
    height: 100vh;
    overflow: visible;
    display: block;
  }
  .overlay-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }
  /* The painted text is showing through: keep the caret and the selection
     highlight, hand the glyphs to the canvas. */
  /* The painted text shows through; the textarea keeps only caret + selection.
     Its inline style sets color:transparent too: an inline color (the element's
     own, for the plain editor) outranks this class, and it did, so the upright
     glyphs were drawn over the formatted ones (owner report 2026-09-24). */
  .text-edit.ghost-text { color: transparent; caret-color: var(--c-accent); }
  .text-edit.ghost-text::selection { color: transparent; background: color-mix(in srgb, var(--c-accent) 26%, transparent); }
  .text-edit {
    position: absolute;
    margin: 0;
    padding: 0;
    border: none;
    outline: 1px solid var(--c-accent);
    background: transparent;
    resize: none;
    overflow: hidden;
    white-space: pre;
    line-height: 1.2;
    box-sizing: content-box;
    z-index: 10;
  }
  .figure-bg {
    /* its own declaration, so the paper resolves the FIGURE's tone (an inherited
       `cursor` would arrive from the host already resolved to the canvas's) */
    cursor: var(--cursor-cross);
    stroke: #00000022;
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }
  .figure-bg.active {
    stroke: var(--c-accent);
    vector-effect: non-scaling-stroke;
  }
  .figure-bg.droptarget {
    stroke: var(--c-accent);
    stroke-width: 3;
    vector-effect: non-scaling-stroke;
    filter: drop-shadow(0 0 6px var(--c-accent-glow));
  }
  .figure-bg.frame-selected {
    stroke: var(--c-accent);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }
  .figure-titlebar {
    fill: transparent;
    pointer-events: all;
    cursor: var(--cursor-cross-hover); /* grabbable; the drag itself shows the move cross */
  }
  .figure-label {
    fill: var(--c-tx-2);
    font-family: var(--font-serif);
    dominant-baseline: text-after-edge;
    pointer-events: none;
  }
  .empty-hint {
    fill: var(--c-tx-muted);
    text-anchor: middle;
    pointer-events: none;
  }
  .sel-box {
    stroke: var(--c-accent);
    stroke-width: 1.5;
    pointer-events: none;
  }
  .endpoint-handle.attached {
    fill: var(--c-accent-bright);
  }
  .attach-candidate {
    fill: none;
    stroke: var(--c-accent-bright);
    stroke-width: 1.5;
    stroke-dasharray: 4 3;
    pointer-events: none;
  }
  .figure-raster { cursor: var(--cursor-cross); }
  .hover-box, .hover-frame {
    stroke: var(--c-accent-bright);
    stroke-width: 1.5;
    pointer-events: none;
    vector-effect: non-scaling-stroke;
    rx: 1;
  }
  /* hovered line/path: trace the stroke itself (Figma), not the bbox */
  .hover-trace {
    fill: none;
    stroke: var(--c-accent-bright);
    stroke-width: 2;
    pointer-events: none;
    opacity: 0.9;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .part-box {
    stroke: var(--c-accent-bright);
    stroke-width: 1.5;
    stroke-dasharray: 3 2;
    pointer-events: none;
    vector-effect: non-scaling-stroke;
  }
  /* lighter than .part-box: a PREVIEW of what ctrl-click would drill to */
  .part-readout-bg { fill: var(--surface-2, #1c1b1a); fill-opacity: 0.94; stroke: var(--line, #8884); stroke-width: 1; }
  .part-readout-text { font: 11px var(--font-mono, ui-monospace, monospace); fill: var(--tx, #cecdc3); pointer-events: none; }
  .part-readout-text.title { fill: var(--accent, #4385be); }
  /* the X-ray's hovered row: dotted, lighter than a pick's dashed .part-box */
  .xray-hover { stroke-dasharray: 1 2.5; stroke-linecap: round; opacity: 0.95; }
  .part-hover,
  .part-preview {
    stroke: var(--c-accent-bright);
    stroke-width: 1;
    opacity: 0.6;
    pointer-events: none;
    vector-effect: non-scaling-stroke;
  }
  .handle {
    fill: var(--c-tx-hi);
    stroke: var(--c-accent);
    stroke-width: 1.5;
    pointer-events: none; /* the corner ZONE under it is the hit target */
  }
  /* invisible hit zones: fully transparent fills paint nothing (no paint chunk) */
  .zone {
    fill: none; /* paints nothing (no paint chunk) — pointer-events: all still hits the interior */
    stroke: none;
    pointer-events: all;
  }
  .size-tip {
    text-anchor: middle;
  }
  .rot-stem {
    stroke: var(--c-accent);
    stroke-width: 1.5;
    pointer-events: none;
  }
  .rot-handle {
    fill: var(--c-tx-hi);
    stroke: var(--c-accent);
    stroke-width: 1.5;
    pointer-events: all;
    cursor: var(--cursor-rotate-n);
  }
  .endpoint-handle {
    fill: var(--c-tx-hi);
    stroke: var(--c-accent);
    stroke-width: 1.5;
    pointer-events: all;
    cursor: var(--cursor-cross-hover); /* grabbable, like everything else you can take hold of */
  }
  .endpoint-handle:hover {
    fill: var(--c-accent);
  }
  .rot-tip {
    fill: var(--c-tx-hi);
    font-size: 11px;
    font-family: var(--font-mono);
    paint-order: stroke;
    stroke: var(--c-canvas);
    stroke-width: 3px;
    pointer-events: none;
  }
  .marquee {
    fill: var(--c-accent-tint);
    stroke: var(--c-accent);
    stroke-width: 1;
    pointer-events: none;
  }
  /* The T tool's drag draft — the wrap width being drawn (dashed: it is a box
     the text will FILL, not a shape). Non-scaling stroke: 1 px at any zoom. */
  .textbox-draft {
    fill: none;
    stroke: var(--c-accent);
    stroke-width: 1;
    stroke-dasharray: 4 3;
    pointer-events: none;
  }
  .guide {
    stroke: var(--c-guide);
    stroke-width: 1;
    pointer-events: none;
  }
  /* --- rulers / guides / grid (Feature 11) --- */
  .grid {
    fill: none;
    stroke: var(--c-tx-muted);
    stroke-width: 0.5;
    opacity: 0.28;
    pointer-events: none;
    vector-effect: non-scaling-stroke;
  }
  .guide-line {
    stroke: var(--c-guide-2);
    stroke-width: 1;
    pointer-events: none;
  }
  .guide-line.preview {
    stroke-dasharray: 4 3;
  }
  .guide-hit {
    stroke: transparent;
    stroke-width: 9;
    pointer-events: stroke;
  }
  /* a guide drags across itself: a vertical (x) guide moves horizontally */
  .guide-hit.gx {
    cursor: var(--cursor-resize-ew);
  }
  .guide-hit.gy {
    cursor: var(--cursor-resize-ns);
  }
  .ruler {
    fill: var(--c-surface);
    opacity: 0.96;
    cursor: var(--cursor-cross);
    pointer-events: all;
  }
  .ruler-corner {
    fill: var(--c-surface);
    pointer-events: none;
  }
  .ruler-tick {
    stroke: var(--c-tx-muted);
    stroke-width: 1;
    pointer-events: none;
  }
  .ruler-label {
    fill: var(--c-tx-muted);
    font-size: 9px;
    pointer-events: none;
  }

  /* --- measurement caliper (Feature 3) --- */
  .measure {
    stroke: #e5484d;
    stroke-width: 1;
    pointer-events: none;
  }
  /* crop gesture (P5): window outline + pointer chip */
  .crop-outline {
    stroke: var(--c-accent);
    stroke-width: 1.5;
    paint-order: stroke;
    pointer-events: none;
  }
  .crop-chip-bg {
    fill: var(--c-accent);
    pointer-events: none;
  }
  .crop-chip {
    fill: #fff;
    font-size: 11px;
    font-weight: 600;
    pointer-events: none;
  }

  .measure-bg {
    fill: #e5484d;
    pointer-events: none;
  }
  .measure-label {
    fill: #fff;
    font-size: 11px;
    font-weight: 600;
    pointer-events: none;
  }

  .pen-line {
    fill: none;
    stroke: var(--c-accent);
    stroke-width: 1.5;
    pointer-events: none;
  }
  .pen-band {
    fill: none;
    stroke: var(--c-accent);
    stroke-width: 1.5;
    stroke-dasharray: 4 3;
    opacity: 0.6;
    pointer-events: none;
  }
  .pen-anchor {
    fill: var(--c-tx-hi);
    stroke: var(--c-accent);
    stroke-width: 1.5;
    /* MUST stay none: anchors live in the OVERLAY svg, but pen placement/close
       runs in the SCENE svg's figure handler — an anchor that captures the
       pointer silently swallows the click. (pointer-events:all here was why
       closing a path by clicking the first node was so finicky: only the thin
       annulus between the 5px anchor and the old 8px radius worked.) */
    pointer-events: none;
  }
  .pen-anchor.first {
    fill: var(--c-accent);
  }
  .pen-anchor.smooth {
    fill: var(--c-accent);
  }
  .pen-anchor.hot {
    stroke: var(--c-tx-hi);
    stroke-width: 2;
  }
  /* placement assist: dashed alignment guides, equal-length ticks, and the
     prospective-node dot (turns into a ring around the first anchor when a
     click would close the shape) */
  .pen-guide {
    stroke: var(--c-accent);
    stroke-width: 1;
    stroke-dasharray: 3 3;
    opacity: 0.8;
    pointer-events: none;
  }
  .pen-tick {
    stroke: var(--c-accent);
    stroke-width: 2;
    stroke-linecap: round;
    pointer-events: none;
  }
  .pen-cursor {
    fill: var(--c-tx-hi);
    stroke: var(--c-accent);
    stroke-width: 1.5;
    pointer-events: none;
  }
  .pen-cursor.close {
    fill: none;
    stroke-width: 2.5;
  }

  /* --- node-edit chrome --- */
  .node-edit-path {
    fill: none;
    stroke: var(--c-accent);
    stroke-width: 1.5;
    pointer-events: none;
  }
  .node-handle-line {
    stroke: var(--c-accent);
    stroke-width: 1;
    opacity: 0.7;
    pointer-events: none;
  }
  .node-handle {
    fill: var(--c-bg);
    stroke: var(--c-accent);
    stroke-width: 1.5;
    cursor: var(--cursor-cross);
    pointer-events: all;
  }
  .node-pt {
    fill: var(--c-bg);
    stroke: var(--c-accent);
    stroke-width: 1.5;
    cursor: var(--cursor-cross-hover);
    pointer-events: all;
  }
  .node-pt.sel {
    fill: var(--c-accent);
  }
  /* pen sub-mode: markers are affordance only — clicks fall through to pen
     placement (anchor snapping resolves node hits) */
  .node-pt.passive {
    pointer-events: none;
  }
  /* delete sub-mode: click removes the node */
  .node-pt.del {
    cursor: var(--cursor-cross-hover);
  }
  .node-pt.del:hover {
    fill: #d33;
    stroke: #d33;
  }
  /* connectable endpoints while the pen sub-mode is live */
  .pen-anchor-ring {
    fill: none;
    stroke: var(--c-accent);
    stroke-width: 1.5;
    stroke-dasharray: 2 2;
    pointer-events: none;
    opacity: 0.9;
  }
  /* node-edit sub-mode HUD */
  .node-hud {
    position: absolute;
    left: 50%;
    bottom: 14px;
    transform: translateX(-50%);
    display: flex;
    gap: 10px;
    align-items: baseline;
    padding: 5px 12px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--c-surface) 88%, transparent);
    border: 1px solid var(--c-line-strong);
    font-size: 11px;
    color: var(--c-tx-2);
    pointer-events: none;
    z-index: 5;
  }
  .node-hud b {
    font-weight: 500;
    opacity: 0.55;
  }
  .node-hud b.on {
    opacity: 1;
    color: var(--c-accent);
  }
  /* per-segment bend hit target: invisible wide stroke; the cursor flags the
     affordance while Ctrl is held */
  .seg-hit {
    fill: none;
    stroke: transparent;
    stroke-width: 10;
    pointer-events: stroke;
  }
  .seg-hit.bendable {
    cursor: var(--cursor-cross);
  }
  .node-insert {
    fill: none;
    stroke: var(--c-accent);
    stroke-width: 1.25;
    stroke-dasharray: 2 2;
    opacity: 0.55;
    cursor: var(--cursor-cross-hover);
    pointer-events: all;
  }
  .node-insert:hover {
    fill: var(--c-accent);
    opacity: 0.9;
  }
</style>
