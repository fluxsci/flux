<script lang="ts">
  // The Pencil edits the NEXT stroke. Keep it off the selection-bound paint
  // sessions and project history, including when a plot part is selected.
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { isAnnotateChord, yieldsToShellModal } from "../shell/agent/annotationVisibility";
  import { logoImageUrl } from "../shell/logoImage";
  import ColorField from "./ColorField.svelte";
  import { availablePaletteCollections, paletteGroups } from "./color/collections";
  import { hexToRgb, rgbToHex } from "./colorSpace";
  import { numericStep } from "./interact/numericStep";
  import { pencilDash } from "./interact/pencil";
  import { isPencilSelectKey, pencilStyle } from "./interact/pencilState";
  import { WheelStepper, wheelDelta, wheelMultiplier } from "./interact/wheelLaw";
  import { project } from "./store";
  import type { ColorGroup } from "./types";
  import { anchorPanel, reanchorPanel, type Point } from "./ui/anchor";

  export let point: Point | null;
  export let close: () => void;

  const flexoki = paletteGroups("flexoki");
  const neutrals = flexoki.flatMap(g => g.swatches.filter(sw => sw.name === "paper" || sw.name === "black"));
  const compact = [200, 400, 600].map(level => ({
    name: String(level),
    swatches: flexoki.flatMap(group => group.swatches.filter(sw => sw.name === group.name + "-" + level)),
  }));
  const wheel = new WheelStepper();
  let panel: HTMLDivElement;
  let width: HTMLInputElement;
  let alpha: HTMLInputElement;
  let full = false;
  let collection = "flexoki";
  let pos: Point | null = null;
  $: collections = full ? availablePaletteCollections(get(project)) : [];
  $: rows = full ? expandedRows(collection) : compact;
  $: swatches = rows.flatMap(r => r.swatches);
  $: first = swatches.find(sw => sw.hex.toLowerCase() === $pencilStyle.stroke) ?? swatches[0];
  $: opacity = Math.round($pencilStyle.strokeOpacity * 100);

  function expandedRows(id: string): ColorGroup[] {
    const p = get(project);
    const groups = paletteGroups(id, p);
    const recent = p.palette.map(hex => ({ name: hex, hex }));
    return recent.length ? [{ name: "recent", swatches: recent }, ...groups] : groups;
  }

  function color(hex: string) {
    const rgb = hexToRgb(hex.slice(0, 7));
    if (!rgb) return;
    // Project swatches can carry their own alpha. Ordinary opaque colours
    // leave the user's opacity slider alone.
    const a = /^#[\da-f]{8}$/i.test(hex) ? parseInt(hex.slice(7), 16) : null;
    $pencilStyle = { ...$pencilStyle, stroke: rgbToHex(rgb),
      strokeOpacity: a === null ? $pencilStyle.strokeOpacity : Math.max(1, Math.round(a * 100 / 255)) / 100 };
  }

  function place() {
    if (!panel) return;
    const input = {
      point, lead: 92, avoid: point && { x: point.x - 1, y: point.y - 1, w: 2, h: 2 },
      size: { w: panel.offsetWidth, h: panel.offsetHeight },
      viewport: { w: window.innerWidth, h: window.innerHeight },
    };
    pos = pos ? reanchorPanel(pos, input) : anchorPanel(input);
  }
  onMount(() => {
    place();
    panel.focus({ preventScroll: true });
    const observer = new ResizeObserver(place);
    observer.observe(panel);
    return () => observer.disconnect();
  });

  function outside(e: PointerEvent) {
    if (panel.contains(e.target as Node) || yieldsToShellModal(e)) return;
    // A typed colour commits on blur. Make it available to the very press
    // closing the menu, before the canvas snapshots that stroke's style.
    if (document.activeElement instanceof HTMLInputElement && panel.contains(document.activeElement)) document.activeElement.blur();
    close();
  }

  function key(e: KeyboardEvent) {
    if (yieldsToShellModal(e) || isAnnotateChord(e) || e.defaultPrevented || e.isComposing) return;
    const el = e.target instanceof HTMLElement ? e.target : null;
    if (el?.closest(".custom .pop")) return; // hex digits, Enter and Escape belong to ColorField
    if (isPencilSelectKey(e)) { close(); return; } // let the editor take this very key
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    // The palette takes one Tab stop, even for collections with hundreds
    // of colours. Arrow keys move focus, Enter or Space picks the colour.
    if (el?.matches(".grid .ink") && k.startsWith("arrow")) {
      const row = el.parentElement!;
      const group = row.parentElement!;
      const col = Array.prototype.indexOf.call(row.children, el);
      const adjacent = k === "arrowup" ? group.previousElementSibling : group.nextElementSibling;
      const items = adjacent?.querySelectorAll(".ink");
      const next = k === "arrowleft" ? el.previousElementSibling : k === "arrowright" ? el.nextElementSibling
        : items?.[Math.min(col, items.length - 1)];
      if (next instanceof HTMLElement) next.focus();
    }
    else if (k === "escape" || k === "f") { if (!e.repeat) close(); }
    else if (k === "g") { if (!e.repeat) full = !full; }
    else if (k === "d") width.focus();
    else if (k === "t") alpha.focus();
    else if (k === "4") { if (!e.repeat) $pencilStyle.dashed = !$pencilStyle.dashed; }
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function roll(e: WheelEvent) {
    if (yieldsToShellModal(e)) return;
    const target = e.target instanceof Element ? e.target : null;
    const field = target?.closest("label")?.querySelector("input");
    const input = field ?? (target && !panel.contains(target) ? document.activeElement : null);
    if (input !== width && input !== alpha) return;
    e.preventDefault();
    e.stopPropagation();
    const steps = wheel.steps({ deltaY: wheelDelta(e), deltaMode: e.deltaMode, time: performance.now() });
    if (!steps) return;
    if (input === width)
      $pencilStyle.strokeWidth = Math.min(24, Math.max(0.5, numericStep($pencilStyle.strokeWidth, steps, 0.5 * wheelMultiplier(e))));
    else
      $pencilStyle.strokeOpacity = Math.min(100, Math.max(1, Math.round(numericStep(opacity, steps, e.altKey ? 1 : 5 * wheelMultiplier(e))))) / 100;
  }
</script>

<svelte:window on:pointerdown|capture={outside} on:keydown|capture={key} on:wheel|capture|nonpassive={roll} on:resize={place} />

<!-- svelte-ignore a11y_no_noninteractive_tabindex a11y_no_noninteractive_element_interactions -->
<div class="pencil-menu" class:full role="dialog" aria-label="Pencil" tabindex="-1" bind:this={panel}
  style:left={`${pos?.x ?? 0}px`} style:top={`${pos?.y ?? 0}px`}
  on:keydown={(e) => { if (!isPencilSelectKey(e)) e.stopPropagation(); }}>
  <header class="card">
    <img src={logoImageUrl()} alt="" width="14" height="14" draggable="false" />
    <span class="sep"></span>Pencil
    <svg width="116" height="26" aria-label="Stroke preview" role="img">
      <path d="M14 15 Q32 3 54 13 T102 10" stroke={$pencilStyle.stroke} fill="none" stroke-linecap="round"
        stroke-width={$pencilStyle.strokeWidth} stroke-opacity={$pencilStyle.strokeOpacity}
        stroke-dasharray={$pencilStyle.dashed ? pencilDash($pencilStyle.strokeWidth).join(" ") : undefined}/>
    </svg>
    <button class="close" type="button" aria-label="Close Pencil menu" title="Close (F)" on:click={close}>×</button>
  </header>
  <div class="card palette">
    <div class="paint">
      <div class="custom">
        <ColorField label="Custom pencil colour" title="Custom colour and eyedropper" value={$pencilStyle.stroke} onchange={color} />
      </div>
      {#if !full}
        {#each neutrals as sw}
          <button class="ink neutral" type="button" data-color={sw.name} aria-label={sw.name}
            title={`${sw.name} · ${sw.hex}`} style:background-color={sw.hex}
            aria-pressed={sw.hex === $pencilStyle.stroke} on:click={() => color(sw.hex)}></button>
        {/each}
      {/if}
      <button class="more" type="button" aria-expanded={full} on:click={() => full = !full}>
        {full ? "Compact" : "Full palette"} <kbd>g</kbd>
      </button>
    </div>
    {#if full}
      <div class="tabs">
        {#each collections as c}
          <button type="button" aria-pressed={c.id === collection} on:click={() => collection = c.id}>{c.name}</button>
        {/each}
      </div>
    {/if}
    {#key collection}
      <div class="grid" role="group" aria-label={full ? "Full palette" : "Flexoki"}>
        {#each rows as row}
          <div class="row">
            <span class="name" title={row.name}>{row.name}</span>
            <div class="swatches">
              {#each row.swatches as sw}
                <button class="ink" type="button" data-color={sw.name} aria-label={sw.name} tabindex={sw === first ? 0 : -1}
                  title={`${sw.name} · ${sw.hex}`} style:background-color={sw.hex}
                  aria-pressed={sw.hex.toLowerCase() === $pencilStyle.stroke} on:click={() => color(sw.hex)}></button>
              {/each}
            </div>
          </div>
        {/each}
      </div>
    {/key}
  </div>
  <div class="card settings">
    <label><kbd>d</kbd>Width
      <input type="range" aria-label="Width" min="0.5" max="24" step="0.5" bind:this={width}
        value={$pencilStyle.strokeWidth} on:input={() => $pencilStyle.strokeWidth = width.valueAsNumber} />
      <output>{$pencilStyle.strokeWidth} px</output>
    </label>
    <label><kbd>t</kbd>Opacity
      <input type="range" aria-label="Opacity" min="1" max="100" step="1" bind:this={alpha}
        class="alpha" style:--ink={$pencilStyle.stroke} value={opacity} on:input={() => $pencilStyle.strokeOpacity = alpha.valueAsNumber / 100} />
      <output>{opacity}%</output>
    </label>
    <div class="style"><kbd>4</kbd>Style
      <div class="options">
        {#each [false, true] as dashed}
          <button type="button" aria-label={dashed ? "Dashed" : "Solid"} aria-pressed={$pencilStyle.dashed === dashed}
            on:click={() => $pencilStyle.dashed = dashed}>
            <svg width="38" height="10" aria-hidden="true">
              <path d="M2 5H36" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-dasharray={dashed ? "5 5" : undefined}/>
            </svg>
            {dashed ? "Dashed" : "Solid"}
          </button>
        {/each}
      </div>
    </div>
  </div>
  <footer><span>Hold <kbd>e</kbd> to select</span><span><kbd>f</kbd> close</span></footer>
</div>

<style>
  /* The widths and readouts stay fixed through colour, width and opacity changes. */
  .pencil-menu {
    position: fixed; z-index: 301; width: 330px; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px);
    display: flex; flex-direction: column; gap: 4px; padding: 4px; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin;
    background: var(--fm-plate); color: var(--fm-tx); font: 12.5px var(--font-serif); outline: none;
    border: 1px solid var(--fm-line); border-radius: 12px; box-shadow: 0 10px 26px -10px #000b, 0 2px 6px #0006;
  }
  .full { width: 494px; }
  .card { flex: none; background: var(--fm-card); border: 1px solid var(--fm-line); border-radius: 8px; box-shadow: var(--fm-lift); }
  button { display: inline-flex; gap: 6px; justify-content: center; align-items: center; padding: 0 7px; border: 0; border-radius: 5px; height: 26px;
    background: transparent; color: var(--fm-tx); font: 11px var(--font-ui); }
  button:hover, button:focus-visible { background: var(--fm-paper); color: var(--fm-blue-deep); }
  button:focus-visible, input:focus-visible { outline: 1px solid var(--fm-blue-hi); }
  kbd { color: var(--fm-blue-hi); }
  header { display: flex; align-items: center; padding: 4px 5px 4px 9px; gap: 8px; font: 600 13.5px var(--font-serif); color: var(--fm-tx-hi); }
  .sep { width: 1px; height: 14px; background: var(--fm-line-2); }
  header svg { margin-left: auto; border-radius: 5px; background: linear-gradient(90deg, var(--fm-paper) 50%, var(--fm-well) 50%); box-shadow: 0 0 0 1px var(--fm-line); }
  .close { font: 18px/1 var(--font-ui); width: 26px; }
  .palette { padding: 5px 7px 7px; }
  .paint { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin: 0 1px 5px; }
  .custom { --c-bg: var(--fm-well); --c-bg-2: var(--fm-card); --c-line-strong: var(--fm-line-2); --c-tx: var(--fm-tx); --c-tx-hi: var(--fm-tx-hi); --c-tx-2: var(--fm-tx); --c-accent: var(--fm-blue); }
  .custom :global(.swatch) { height: 26px; border-radius: 5px; }
  .custom :global(.pop) { right: auto; left: 0; border-radius: 7px; }
  .neutral { width: 25px; }
  .more { margin-left: auto; color: var(--fm-blue-hi); }
  .more kbd { color: inherit; }
  .grid { display: grid; gap: 3px; }
  .row { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 4px; align-items: center; }
  .name { font: 10px var(--font-mono); color: var(--fm-tx-dim); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .swatches { display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 3px; }
  .ink { padding: 0; height: 25px; border-radius: 4px; box-shadow: inset 0 0 0 1px var(--fm-line); }
  .ink:hover, .ink:focus-visible { outline: 1px solid var(--fm-paper); }
  .ink[aria-pressed="true"] { box-shadow: inset 0 0 0 2px var(--fm-plate), inset 0 0 0 4px var(--fm-paper); outline: 1px solid var(--fm-paper); }
  .full .grid { max-height: min(320px, max(92px, 100vh - 285px)); overflow-y: auto; scrollbar-width: thin; padding: 2px; }
  .full .row { grid-template-columns: min(90px, 20%) minmax(0, 1fr); }
  .full .swatches { grid-template-columns: repeat(auto-fill, minmax(21px, 1fr)); }
  .full .ink { height: 22px; }
  .tabs { display: flex; flex-wrap: wrap; gap: 3px; margin: 6px 0; }
  .tabs [aria-pressed="true"] { color: var(--fm-blue-hi); background: var(--fm-tint); }
  .settings { padding: 3px 8px 6px; }
  label, .style { display: grid; grid-template-columns: 17px 46px minmax(0, 1fr) 62px; align-items: center; gap: 7px; min-height: 30px; }
  label:focus-within kbd { background: var(--fm-blue); color: var(--fm-paper); }
  output { font: 12px var(--font-mono); font-variant-numeric: tabular-nums; color: var(--fm-tx-hi); text-align: right; }
  input { appearance: none; background: transparent; width: 100%; margin: 0; min-width: 0; height: 26px; touch-action: none; }
  input::-webkit-slider-runnable-track { background: var(--fm-line-2); height: 4px; border-radius: 5px; }
  input::-webkit-slider-thumb { appearance: none; width: 7px; height: 17px; margin-top: -6.5px; border-radius: 3px; background: var(--fm-paper);
    box-shadow: 0 0 0 1px #000b, 0 1px 2px #000a; }
  .alpha::-webkit-slider-runnable-track { height: 10px; background: linear-gradient(90deg, transparent, var(--ink)), repeating-conic-gradient(#fffcf0 0 25%, #cecdc3 0 50%) 0 0 / 10px 10px; }
  .alpha::-webkit-slider-thumb { margin-top: -3.5px; }
  input:hover::-webkit-slider-thumb, input:focus::-webkit-slider-thumb { box-shadow: 0 0 0 1.5px var(--fm-blue); }
  .options { grid-column: 3 / -1; display: flex; gap: 5px; }
  .options button { flex: 1; border: 1px solid var(--fm-line-2); font: 600 10.5px var(--font-mono);
    background: var(--fm-paper); color: var(--fm-blue-deep); box-shadow: 0 1.5px 2.5px #0008; }
  .options button:hover { border-color: var(--fm-blue); }
  .options [aria-pressed="true"] { background: var(--fm-blue); color: var(--fm-paper); }
  footer { display: flex; flex: none; gap: 8px; justify-content: space-between; padding: 3px 9px; color: var(--fm-tx-dim); font: 10px var(--font-mono); }
  footer kbd { height: 14px; font-size: 9px; }
  @media (max-width: 365px) { .options svg { display: none; } }
</style>
