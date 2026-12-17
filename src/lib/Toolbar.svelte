<script lang="ts">
  import { getContext } from "svelte";
  import {
    activeTool,
    activeFigureId,
    viewport,
    undo,
    redo,
    dirty,
    historyAvailability,
    projectDir,
    embeddedProjectRoot,
    importerOpen,
    type Tool,
  } from "./store";
  import { importAssets, openProject, saveProject } from "./io";
  import type { AutosaveStatus } from "./autosave";
  export let saveStatus: AutosaveStatus = "idle";
  export let saveError: string | null = null;
  export let retrySave: (() => void) | null = null;
  import { settingsOpen, settings } from "./settings";
  import { openFigureMeta } from "./figure/metadataState";
  import { clampZoom } from "./interact/zoomLimits";
  import ViewAsToggle from "./ViewAsToggle.svelte";
  import { pencilMenuOpen, pencilSession } from "./interact/pencilState";

  // Slide-migration: the same toolbar serves both editors; only the mode title
  // differs (subtly accented in Slide mode — the sanctioned differentiator).
  const slideMode = (getContext<"figure" | "slide" | undefined>("flux-editor-mode") ?? "figure") === "slide";

  const tools: { id: Tool; label: string; key: string }[] = [
    { id: "select", label: "Select", key: "V" },
    { id: "scale", label: "Scale", key: "K" },
    { id: "hand", label: "Pan", key: "H" },
    { id: "text", label: "Text", key: "T" },
    { id: "rect", label: "Rect", key: "Alt+R" },
    { id: "ellipse", label: "Ellipse", key: "O" },
    { id: "line", label: "Line", key: "L" },
    { id: "arrow", label: "Arrow", key: "Shift+L" },
    { id: "pen", label: "Pen", key: "P" },
  ];
  if (!slideMode) tools.push({ id: "pencil", label: "Pencil", key: "Shift+P" });

  function chooseTool(id: Tool) {
    if (id === "pencil" && $activeTool === id) {
      pencilMenuOpen.set(true);
      return;
    }
    pencilSession.selecting = false;
    activeTool.set(id);
  }

  function setZoom(z: number) {
    viewport.update((v) => ({ ...v, zoom: z }));
  }
</script>

<!-- The editor's top strip (2026-09-15 surface redesign): one flat 34px bar on
     the raised surface, groups separated by hairlines, square controls, the
     active tool as a quiet accent tint. -->
<header class="toolbar">
  <span class="brand" class:slide={slideMode}>{slideMode ? "Slide" : "Figure"}{$dirty ? " •" : ""}</span>

  <div class="group">
    {#if !$embeddedProjectRoot}
      <button on:click={openProject} title="Open (Ctrl+O)">Open</button>
      <button on:click={saveProject} title="Save (Ctrl+S)">Save</button>
    {/if}
    <button on:click={importAssets} title={slideMode ? "Import PNG/SVG (Ctrl+Shift+K)" : "Import PNG/SVG/GLB (Ctrl+Shift+K)"}>Import</button>
    <button on:click={() => importerOpen.set(true)} data-open-gallery title={slideMode ? "Browse project plots and MP4/MOV clips (Shift+Alt+G opens it pinned; Alt+G shows plots in the left rail)" : "The full plot gallery (Shift+Alt+G opens it pinned; Alt+G shows plots in the left rail)"}>{slideMode ? "Plots & videos" : "Gallery"}</button>
    {#if !slideMode}<button title="Figure-Meta (Alt+M)" on:click={() => openFigureMeta($activeFigureId ?? undefined)}>Figure-Meta</button>{/if}
  </div>

  <div class="sep"></div>

  <div class="group tools" class:figure-tools={!slideMode}>
    {#each tools as t}
      <button
        class:active={$activeTool === t.id}
        title={t.id === "pencil" ? "Pencil (Shift+P) · F for ink settings · Hold E to select · Space to pan" : `${t.label} (${t.key})`}
        on:click={() => chooseTool(t.id)}>{t.label}<kbd>{t.key}</kbd></button
      >
    {/each}
  </div>

  <div class="sep"></div>
  <div class="group">
    <button disabled={!$historyAvailability.undo} on:click={undo} title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
    <button disabled={!$historyAvailability.redo} on:click={redo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">↷</button>
    <button
      class:active={$settings.showRulers}
      title="Rulers (Shift+R)"
      on:click={() => settings.update((s) => ({ ...s, showRulers: !s.showRulers }))}>Rulers</button
    >
  </div>

  <span class="spacer"></span>
  {#if $embeddedProjectRoot}
    {#if saveError}
      <button class="save-error" title={saveError} on:click={() => retrySave?.()}>Unsaved · Retry</button>
    {:else}
      <span class="path" title={saveStatus === "saving" ? "Saving changes" : $dirty ? "Changes waiting to save" : "Saved to project"}>{saveStatus === "saving" ? "saving…" : $dirty ? "unsaved changes" : "saved to project"}</span>
    {/if}
  {:else}
    <span class="path">{$projectDir ?? "unsaved"}</span>
  {/if}
  <ViewAsToggle />
  <div class="group zoom">
    <button title="Zoom out" aria-label="Zoom out" on:click={() => setZoom(clampZoom($viewport.zoom / 1.25))}>−</button>
    <span class="zoomval">{Math.round($viewport.zoom * 100)}%</span>
    <button title="Zoom in" aria-label="Zoom in" on:click={() => setZoom(clampZoom($viewport.zoom * 1.25))}>+</button>
    <button on:click={() => setZoom(1)}>100%</button>
  </div>
  <button class="gear" title="Settings" on:click={() => settingsOpen.set(true)}>⚙</button>
</header>

<style>
  .toolbar {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    padding: 3px 8px;
    background: var(--c-bg-raised);
    border-bottom: 1px solid var(--c-line);
    flex-wrap: wrap;
    container-type: inline-size;
    color: var(--c-tx);
    font-family: var(--font-ui);
    font-size: 12px;
    -webkit-font-smoothing: antialiased;
  }
  .brand {
    font: 600 12px var(--font-ui);
    letter-spacing: 0.02em;
    margin-right: 4px;
    color: var(--c-tx-hi);
  }
  .brand.slide {
    color: var(--c-accent-bright);
  }
  .save-error { color: var(--c-danger); font-size: 11px; }
  button:disabled { opacity: 0.35; cursor: var(--cursor-cross); }
  .group {
    display: flex;
    gap: 2px;
  }
  /* Tools form ONE joined segment (shared hairlines, outer radius only). */
  .group.tools { gap: 0; }
  .group.tools button { border-radius: 0; margin-left: -1px; }
  .group.tools button:first-child { border-radius: var(--r-ui) 0 0 var(--r-ui); margin-left: 0; }
  .group.tools button:last-child { border-radius: 0 var(--r-ui) var(--r-ui) 0; }
  .group.tools button.active { position: relative; z-index: 1; }
  .sep {
    width: 1px;
    height: 18px;
    background: var(--c-line-strong);
    margin: 0 2px;
  }
  .spacer {
    flex: 1 1 0;
  }
  .path {
    font: 11px var(--font-mono);
    color: var(--c-tx-muted);
    max-width: 240px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex-shrink: 1;
  }
  .zoomval {
    font: 11px var(--font-mono);
    font-variant-numeric: tabular-nums;
    min-width: 42px;
    text-align: center;
    color: var(--c-tx-2);
  }
  button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    background: transparent;
    color: var(--c-tx-2);
    border: 1px solid var(--c-line-strong);
    border-radius: var(--r-ui);
    padding: 0 8px;
    font: 12px var(--font-ui);
    cursor: var(--cursor-cross-hover);
  }
  button:hover:not(:disabled) {
    border-color: var(--c-tx-muted);
    color: var(--c-tx-hi);
  }
  button.active {
    background: var(--c-accent-tint);
    border-color: var(--c-accent);
    color: var(--c-tx-hi);
  }
  kbd { margin-left: 6px; color: var(--c-tx-muted); }
  button.active kbd { color: var(--c-accent); }
  .gear { padding: 0 6px; font-size: 13px; }
  @container (max-width: 1710px) {
    .figure-tools button { padding: 0 5px; gap: 3px; }
    .figure-tools kbd { margin-left: 1px; }
  }
  @container (max-width: 1570px) {
    .figure-tools kbd { display: none; }
  }
  @media (max-width: 1100px) {
    .toolbar { gap: 4px; padding: 3px 6px; }
    .toolbar button { padding: 0 6px; }
    kbd { display: none; }
    .path { max-width: 90px; }
  }
</style>
