<script module lang="ts">
  // W16: the figure-editor store (src/lib/store.ts) is an app-wide singleton, so
  // `embeddedProjectRoot` must be cleared only when the LAST FigureMode instance
  // unmounts. With keep-alive a hidden instance can be evicted (or one split pane
  // closed) while another still shows the figure — a naive set(null) on every
  // onDestroy would null the root out from under the survivor. Ref-count instead.
  let figureModeMounts = 0;
</script>

<script lang="ts">
  // flux-figure: the Figure mode of Flux. Reuses the figure-editor components
  // (src/lib/*) verbatim; only the root is de-rooted (height:100% instead of
  // 100vh) and the keyboard handler is scoped to this component's lifetime so
  // figure shortcuts aren't global when another mode is focused. Persistence is
  // wired into the project's `fig/` subsystem via project/figbridge.ts.
  import "../../../lib/editorCore"; // links the editor core into the store (./editorLink)
  import { openFigureRequest } from "../../command/commandBus";
  import { centerOnFigure } from "../../../lib/viewportNav";
  import { selection, setPartSelections, activeCanvasId, project } from "../../../lib/store";
  import { onMount, onDestroy, tick } from "svelte";
  import { get } from "svelte/store";
  import Toolbar from "../../../lib/Toolbar.svelte";
  import LeftRail from "../../../lib/plotsRail/LeftRail.svelte";
  import { createHitBridge } from "../../../lib/interact/canvasHitBridge";
  import Canvas from "../../../lib/Canvas.svelte";
  import Inspector from "../../../lib/Inspector.svelte";
  import AlignArrangePanel from "../../../lib/AlignArrangePanel.svelte";
  import CascadePopover from "../../../lib/CascadePopover.svelte";
  import FigureDeletionDialog from "../../../lib/FigureDeletionDialog.svelte";
  import FigureCatalog from "../../../lib/FigureCatalog.svelte";
  import FluxFigMenu from "../../../lib/FluxFigMenu.svelte";
  import PencilMenu from "../../../lib/PencilMenu.svelte";
  import { pencilMenuOpen, pencilSession } from "../../../lib/interact/pencilState";
  import { menuPoint } from "../../../lib/ui/menuPointer";
  import { activeTool } from "../../../lib/store";
  import Xray from "../../../lib/Xray.svelte";
  import PlotImporter from "../../../lib/PlotImporter.svelte";
  import DissectOverlay from "../../../lib/dissect/DissectOverlay.svelte";
  import PresetPicker from "../../../lib/PresetPicker.svelte";
  import { handleKey, handleEditorPaste } from "../../../lib/keyboard";
  import { activeFigureId, dirty as figDirty, embeddedProjectRoot } from "../../../lib/store";
  import { inspectorHidden, leftRailHidden } from "../../../lib/settings";
  import { figureLayout, FIGURE_LAYOUT_DEFAULTS, PLOTS_RAIL_MIN, leftRailMax, shownLeftRailW } from "../../../lib/figureLayoutStore";
  import { viewport } from "../../../lib/store";
  import { projectModel } from "../../shellStore";
  import { loadFigInto, saveFigFrom, figDiskDiverged } from "../../../lib/project/figbridge";
  import { pendingRevealFigureId, focusFigure } from "../../scholar/nav";
  import { bumpFigRevision, figRevision } from "../../scholar/revisions";
  import { createAutosave, ConflictError } from "../../../lib/autosave";
  import { registerFlushable, notifyFlushOwnerReady } from "../../lifecycle";
  import { pointerDrag } from "../../../lib/ui/pointerDrag";
  import { initializeEditor } from "../../editorHandoff";
  import { errMsg } from "../../../lib/toast";

  // Only handle figure shortcuts while this pane is focused, so they don't fire
  // while the user is typing in another (e.g. Write) pane.
  // WS-1 Fix 7: `active` (ModeContent keep-alive — false while another mode is
  // shown) suspends the per-notify derived recompute in Canvas/Sidebar; the
  // scene DOM stays mounted (W16 warm-switch) and one recompute runs on
  // reactivation via the figureRev memo keys.
  let { focused = true, active = true, paneId = "" }: { focused?: boolean; active?: boolean; paneId?: string } = $props();

  const pm = get(projectModel); // the loaded Flux project (or null on web/demo)
  let ready = $state(false);
  let loadError = $state<string | null>(null);
  let alive = true;
  let unsubDirty: (() => void) | undefined;
  let unsubReveal: (() => void) | undefined;
  let unsubFigRev: (() => void) | undefined;
  // W7: fig/ changed on disk (agent/CLI) while the editor had unsaved edits.
  let figDiverged = $state(false);
  let conflictError = $state<string | null>(null);

  // W4: shared autosave controller — save failures stay dirty, retry once
  // silently, then surface a sticky toast (they were fire-and-forget before).
  const autosave = createAutosave({
    name: "figures",
    delay: 700,
    isDirty: () => ready && !!pm && get(figDirty),
    save: async () => {
      if (!pm) return;
      try {
        await saveFigFrom(pm.root); // clears figDirty only on success
        figDiverged = false;
        bumpFigRevision(); // tell the manuscript its figures changed
      } catch (e) {
        // W7: don't clobber an external write — surface the banner; the controller
        // keeps us dirty and won't retry/toast a ConflictError.
        if (e instanceof ConflictError) figDiverged = true;
        throw e;
      }
    },
  });
  const autosaveStatus = autosave.status;
  const autosaveError = autosave.error;

  async function reloadFigures() {
    if (!pm) return;
    // reload: true — keep the user's canvas/figure/selection where their ids
    // survive, and land the external change as ONE undo entry (Ctrl+Z reverts
    // the agent's batch). Resets baseline + clears dirty as before.
    try {
      await loadFigInto(pm.root, pm.manifest.title, { reload: true });
      figDiverged = false; conflictError = null;
    } catch (error) { figDiverged = true; conflictError = errMsg(error); }
  }
  // W10 (AGT-3): an external (agent/CLI) write to fig/ live-reloads the open
  // editor. figRevision also fires on our OWN save, so gate on figDiskDiverged
  // (false right after we write). Clean → reload in place (view + history
  // preserved); dirty → surface the reload/overwrite banner instead of
  // clobbering.
  async function onFigRevision() {
    if (!pm || !ready) return;
    if (!(await figDiskDiverged(pm.root))) return;
    if (get(figDirty)) figDiverged = true;
    else await reloadFigures();
  }
  async function overwriteFigures() {
    if (!pm) return;
    try {
      await saveFigFrom(pm.root, { force: true }); // editor, including captions, wins
      figDiverged = false; conflictError = null;
      bumpFigRevision();
    } catch (error) { conflictError = errMsg(error); }
  }

  // --- draggable rail edges → sidebar/inspector widths (the slide filmstrip
  // gutter pattern; persists via figureLayout). No preventDefault on
  // pointerdown — it would suppress the derived dblclick (reset affordance);
  // text selection during the drag is blocked via body user-select instead.
  let bodyEl = $state<HTMLElement | null>(null);
  const railMax = (min: number) => Math.max(min, Math.round(window.innerWidth * 0.4));
  let cancelRail: (() => void) | null = null;
  function railDrag(apply: (x: number, rect: DOMRect) => void) {
    return (event: PointerEvent) => {
      if (event.button !== 0) return;
      cancelRail?.();
      const original = { ...get(figureLayout) };
      cancelRail = pointerDrag(event, e => {
        if (bodyEl) apply(e.clientX, bodyEl.getBoundingClientRect());
      }, () => figureLayout.set(original), () => { cancelRail = null; });
    };
  }
  // The left rail's drag edge sizes whichever view is showing. No fixed widest width: either
  // view may grow until the canvas keeps CANVAS_MIN_W px beside the right rail.
  const rightRailW = () => (get(inspectorHidden) ? 0 : get(figureLayout).inspectorW);
  const startSbDrag = railDrag((x, rect) => {
    const max = leftRailMax(rect.width, rightRailW());
    if (get(figureLayout).leftView === "plots") {
      const w = Math.max(PLOTS_RAIL_MIN, Math.min(max, x - rect.left));
      figureLayout.update((s) => ({ ...s, plotsRailW: Math.round(w) }));
      return;
    }
    const w = Math.max(140, Math.min(max, x - rect.left));
    figureLayout.update((s) => ({ ...s, sidebarW: Math.round(w) }));
  });
  const startInspDrag = railDrag((x, rect) => {
    const w = Math.max(200, Math.min(railMax(480), rect.right - x));
    figureLayout.update((s) => ({ ...s, inspectorW: Math.round(w) }));
  });
  const resetSbW = () => figureLayout.update((s) => s.leftView === "plots"
    ? { ...s, plotsRailW: FIGURE_LAYOUT_DEFAULTS.plotsRailW }
    : { ...s, sidebarW: FIGURE_LAYOUT_DEFAULTS.sidebarW });

  // One canvas hit bridge per FigureMode (the Plots rail's drag-to-place targets THIS canvas).
  const hitBridge = createHitBridge();
  let bodyW = $state(0);
  const leftW = $derived($figureLayout.leftView === "plots"
    ? shownLeftRailW($figureLayout.plotsRailW, PLOTS_RAIL_MIN, bodyW, $inspectorHidden ? 0 : $figureLayout.inspectorW)
    : shownLeftRailW($figureLayout.sidebarW, 140, bodyW, $inspectorHidden ? 0 : $figureLayout.inspectorW));
  // Switching the rail's view changes its width; pan the canvas by the same amount so the
  // world stays still on screen (Alt+G is a round trip — the canvas must not hop each time).
  let lastView = get(figureLayout).leftView;
  let lastLeftW = 0;
  $effect(() => {
    const view = $figureLayout.leftView, w = leftW;
    if (view !== lastView && !get(leftRailHidden) && focused) {
      const d = w - lastLeftW;
      if (d) viewport.update((v) => ({ ...v, panX: v.panX - d }));
    }
    lastView = view;
    lastLeftW = w;
  });
  const resetInspW = () => figureLayout.update((s) => ({ ...s, inspectorW: FIGURE_LAYOUT_DEFAULTS.inspectorW }));

  $effect(() => {
    if (!focused || !ready) return;
    const onPaste = (e: ClipboardEvent) => handleEditorPaste(e, get(activeFigureId));
    window.addEventListener("keydown", handleKey);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("paste", onPaste);
      pencilMenuOpen.set(false);
      pencilSession.selecting = false;
    };
  });

  $effect(() => {
    const request = $openFigureRequest;
    if (!ready || !focused || !request) return;
    const figure = get(project).figures.find(f => f.id === request.figureId);
    if (!figure) { openFigureRequest.set(null); return; }
    activeCanvasId.set(figure.canvasId); activeFigureId.set(figure.id);
    selection.set(new Set(request.elements.filter(id => figure.elements.some(e => e.id === id))));
    setPartSelections(request.parts.filter(p => figure.elements.some(e => e.id === p.elementId)));
    void tick().then(() => requestAnimationFrame(() => {
      if (!alive || !focused || get(openFigureRequest) !== request) return;
      centerOnFigure(figure.id);
      openFigureRequest.set(null);
    }));
  });

  onMount(() => {
    figureModeMounts++;
    void initializeEditor("figure", paneId, () => alive, async () => {
    if (pm) {
      embeddedProjectRoot.set(pm.root);
      await loadFigInto(pm.root, pm.manifest.title);
    }
    if (!alive) return;
    ready = true;
    notifyFlushOwnerReady("figure");
    // If the user clicked a @fig ref in the manuscript, jump to that figure.
    const pend = get(pendingRevealFigureId);
    if (pend) focusFigure(pend);
    unsubReveal = pendingRevealFigureId.subscribe((id) => {
      if (id && ready) focusFigure(id);
    });
    // Autosave to fig/ whenever the figure editor marks the project dirty (debounced).
    unsubDirty = figDirty.subscribe((d) => {
      if (!ready || !pm || !d) return;
      autosave.schedule();
    });
    // W10: live-reload on external fig/ edits (gated by figDiskDiverged so our own
    // saves don't self-reload). Skip the immediate on-subscribe call.
    let first = true;
    unsubFigRev = figRevision.subscribe(() => {
      if (first) { first = false; return; }
      void onFigRevision();
    });
    }).catch(e => { if (alive) loadError = errMsg(e); });
  });

  // W5: register with the shell's dirty registry so goHome/quit/reload flush us.
  const unregFlush = registerFlushable({
    id: "figure",
    isReady: () => ready,
    get paneId() { return paneId; },
    isDirty: () => ready && !!pm && get(figDirty),
    flush: () => autosave.flush(),
  });

  onDestroy(() => {
    cancelRail?.();
    alive = false;
    unsubDirty?.();
    unsubReveal?.();
    unsubFigRev?.();
    if (ready) void autosave.flush();
    autosave.dispose();
    unregFlush();
    if (--figureModeMounts === 0) {
      if (ready) embeddedProjectRoot.set(null);
      pencilMenuOpen.set(false);
      pencilSession.selecting = false;
      if (get(activeTool) === "pencil") activeTool.set("select");
    }
  });
</script>

<div class="figure-mode">
  {#if !ready}
    <div class="editor-loading" role="status">{loadError ?? "Opening figures…"}</div>
  {:else}
  <Toolbar saveStatus={$autosaveStatus} saveError={$autosaveError} retrySave={() => void autosave.flush()} />
  <div
    class="body"
    bind:this={bodyEl}
    bind:clientWidth={bodyW}>
    {#if !$leftRailHidden}
      <LeftRail paneActive={active} {hitBridge} width={leftW} />
      <div
        class="rail-gutter"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar (double-click resets)"
        onpointerdown={startSbDrag}
        ondblclick={resetSbW}>
      </div>
    {:else}
      <button class="edgetab left" title="Show sidebar (Ctrl+B)" onclick={() => leftRailHidden.set(false)}>›</button>
    {/if}
    <main class="canvas-wrap">
      <Canvas paneActive={active} {hitBridge} /><AlignArrangePanel active={active && focused} /><CascadePopover />
      <!-- Only the focused pane owns/hosts the namer (split-workspace safe). -->
      {#if focused}<FigureCatalog /><FigureDeletionDialog />{/if}
    </main>
    <!-- Ctrl+Shift+B toggles the Inspector. -->
    {#if !$inspectorHidden}
      <div
        class="rail-gutter"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize inspector (double-click resets)"
        onpointerdown={startInspDrag}
        ondblclick={resetInspW}>
      </div>
      <Inspector width={$figureLayout.inspectorW} />
    {:else}
      <button class="edgetab right" title="Show right rail (Ctrl+Shift+B)" onclick={() => inspectorHidden.set(false)}>‹</button>
    {/if}
  </div>
  <FluxFigMenu />
  {#if focused && $pencilMenuOpen && $activeTool === "pencil"}
    <PencilMenu point={menuPoint()} close={() => pencilMenuOpen.set(false)} />
  {/if}
  <Xray />
  <PlotImporter {active} allowModels />
  <DissectOverlay />
  <PresetPicker />

  {#if figDiverged}
    <div class="disk-toast">
      <span>These figures changed on disk. Overwrite saves your figures and captions and preserves the disk version in .meta/figure-conflicts/.{#if conflictError}<strong role="alert"> {conflictError}</strong>{/if}</span>
      <button onclick={reloadFigures}>Reload theirs</button>
      <button class="ghost" onclick={overwriteFigures}>Overwrite with mine</button>
    </div>
  {/if}
  {/if}
</div>

<style>
  .editor-loading { margin: auto; padding: 24px; color: var(--c-tx-2); font-family: var(--font-ui); }
  .figure-mode {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    position: relative;
    font-family: var(--font-ui);
    -webkit-font-smoothing: antialiased;
  }
  .disk-toast {
    position: absolute;
    bottom: 16px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    gap: 8px;
    align-items: center;
    padding: 8px 12px;
    background: var(--c-surface);
    color: var(--c-tx);
    border: 1px solid var(--c-line-strong);
    border-radius: var(--r-panel);
    box-shadow: var(--elev-2);
    font-size: 12px;
    z-index: 50;
  }
  .disk-toast button {
    border: 1px solid var(--c-line-strong);
    background: transparent;
    color: var(--c-tx-hi);
    border-radius: var(--r-ui);
    height: 24px;
    padding: 0 9px;
    cursor: var(--cursor-cross-hover);
    font: 12px var(--font-ui);
  }
  .disk-toast button:hover {
    border-color: var(--c-tx-muted);
  }
  .disk-toast button.ghost {
    color: var(--c-tx-2);
  }
  .body {
    display: flex;
    flex: 1;
    min-height: 0;
    position: relative;
  }
  .canvas-wrap {
    flex: 1;
    min-width: 0;
    position: relative;
  }
  /* Drag-to-resize rail edges (slide filmstrip gutter pattern). */
  .rail-gutter {
    flex: 0 0 5px;
    margin: 0 -2px;
    cursor: col-resize;
    z-index: 5;
    background: transparent;
  }
  .rail-gutter:hover {
    background: color-mix(in oklab, var(--c-accent) 35%, transparent);
  }
  /* Slim hover-revealed reopen affordance for a hidden rail. */
  .edgetab {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 12px;
    border: none;
    padding: 0;
    background: transparent;
    color: var(--c-tx-muted);
    font-size: 14px;
    cursor: var(--cursor-cross-hover);
    opacity: 0.25;
    z-index: 6;
  }
  .edgetab:hover {
    opacity: 1;
    background: var(--c-accent-tint);
  }
  .edgetab.left {
    left: 0;
  }
  .edgetab.right {
    right: 0;
  }
</style>
