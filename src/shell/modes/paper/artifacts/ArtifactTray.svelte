<script lang="ts">
  // The tray: plots taken out of the page and laid side by side, under it. A plot in section 3
  // and one in section 9 can be looked at together without scrolling between them; one can be
  // sent to the project's plots (where Figure picks it up). The pictures are the page's own (it
  // draws them when asked); the tray holds them as they were when they were put in.
  import type { PlotImage } from "../../../../lib/artifacts/cards";
  import "../margin/marginKit.css";

  export interface TrayItem { id: string; title: string; result: string; view: string; images: PlotImage[]; waiting: boolean; gone: boolean }

  let { items, height, onGo, onRemove, onClear, onSend, onAsk, onRefresh, onClose, onHeight }: {
    items: TrayItem[];
    height: number;
    onGo: (item: TrayItem) => void;
    onRemove: (id: string) => void;
    onClear: () => void;
    /** Save this plot to the project's plots/. */
    onSend?: (item: TrayItem) => void;
    /** Ask the agent what these say together. */
    onAsk: () => void;
    /** Picture them again as the page is now. */
    onRefresh: () => void;
    onClose: () => void;
    onHeight: (height: number, done: boolean) => void;
  } = $props();

  let dragging = $state(false);
  function grip(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement, y0 = e.clientY, h0 = height;
    handle.setPointerCapture(e.pointerId);
    dragging = true;
    const move = (ev: PointerEvent) => onHeight(h0 + (y0 - ev.clientY), false);
    const up = (ev: PointerEvent) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      dragging = false;
      onHeight(h0 + (y0 - ev.clientY), true);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  }
  const gripKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    onHeight(height + (e.key === "ArrowUp" ? 30 : -30), true);
  };
</script>

<section class="tray mk-host" class:dragging aria-label="Tray" tabindex="-1" style:flex-basis={`${height}px`} data-tray={items.length}>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div class="grip" role="separator" aria-orientation="horizontal" aria-label="Height of the tray" tabindex="0" onpointerdown={grip} onkeydown={gripKey}></div>
  <div class="mk" style="--pane-c: var(--flx-cyan-600)">
    <header>
      <span class="mk-eyebrow">Tray</span>
      <span class="count mk-num">{items.length} {items.length === 1 ? "plot" : "plots"}</span>
      <span class="mk-grow"></span>
      {#if items.length > 1}<button class="mk-btn sm quiet" onclick={onAsk} title="Ask the agent to read these plots together and say what they add up to">Ask what these say together</button>{/if}
      {#if items.length}
        <button class="mk-btn sm quiet" onclick={onRefresh} title="Picture them again, as the page is now">Refresh</button>
        <button class="mk-btn sm quiet" onclick={onClear} title="Take everything out of the tray">Clear</button>
      {/if}
      <button class="x" aria-label="Close the tray" title="Close the tray (its plots are kept)" onclick={onClose}><svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" /></svg></button>
    </header>
    <div class="shelf">
      {#each items as item (item.id)}
        <figure class="item" class:gone={item.gone} data-tray-item={item.id}>
          <figcaption>
            <button class="t mk-clip" onclick={() => onGo(item)} title={item.gone ? "This plot is no longer on the page" : `Go to this plot on the page${item.result ? `\n${item.result}` : ""}`} disabled={item.gone}>{item.title || item.id}</button>
            {#if onSend && item.images.length}<button class="k" aria-label="Send to the project's plots" title="Save this plot to the project's plots folder, where Figure picks it up" onclick={() => onSend?.(item)}><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 2.500v7.500M4.800 7L8 10.200 11.200 7M3 13h10" /></svg></button>{/if}
            <button class="k" aria-label="Take out of the tray" title="Take it out of the tray" onclick={() => onRemove(item.id)}><svg viewBox="0 0 12 12" width="9" height="9" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" /></svg></button>
          </figcaption>
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div class="pics" onclick={() => { if (!item.gone) onGo(item); }}>
            {#each item.images as im}
              <img src={im.src} alt={im.label || item.title} style:aspect-ratio={im.w && im.h ? `${im.w} / ${im.h}` : undefined} draggable="false" />
            {/each}
            {#if !item.images.length}<div class="blank">{item.gone ? "No longer on the page" : item.waiting ? "" : "This plot gave no picture"}</div>{/if}
          </div>
        </figure>
      {/each}
      {#if !items.length}
        <p class="mk-empty">The tray is empty. Press <kbd>t</kbd> on a plot (or the tray key in the margin) to put it here: plots from different sections sit side by side, and stay while you scroll.</p>
      {/if}
    </div>
  </div>
</section>

<style>
  .tray { position: relative; flex: 0 0 300px; min-height: 0; display: flex; border-top: 1px solid var(--c-line-strong); background: var(--flx-paper); z-index: 2; outline: none; }
  .grip { position: absolute; left: 0; right: 0; top: -4px; height: 8px; z-index: 3; cursor: row-resize; touch-action: none; }
  .grip::after { content: ""; position: absolute; left: 0; right: 0; top: 3px; height: 2px; background: transparent; transition: background 70ms linear; }
  .grip:hover::after, .tray.dragging .grip::after, .grip:focus-visible::after { background: var(--c-accent); }
  .grip:focus-visible { outline: none; }
  .mk { flex: 1; min-width: 0; display: flex; flex-direction: column; font-family: var(--font-serif); font-size: var(--ts-sm); color: var(--c-tx); }
  header { flex: none; display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 8px 0 14px; border-bottom: 1px solid var(--c-line); }
  header .mk-eyebrow { color: var(--pane-c); }
  .count { color: var(--c-tx-faint); font-size: var(--ts-xs); }
  .x, .k { display: grid; place-items: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: var(--r-1); background: none; color: var(--c-tx-muted); cursor: var(--cursor-cross-hover); flex: none; }
  .x:hover, .k:hover { background: var(--mk-tint-2); color: var(--pane-c); }
  .x svg, .k svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .shelf { flex: 1; min-height: 0; display: flex; gap: 12px; padding: 10px 14px 12px; overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; }
  /* Side by side is the point: items share the shelf's width, and it scrolls only past three or four. */
  .item { flex: 1 1 0; display: flex; flex-direction: column; min-width: 270px; max-width: 620px; height: 100%; margin: 0; border: 1px solid var(--c-line-strong); border-radius: var(--r-2); background: #fffef8; overflow: hidden; }
  .item.gone { opacity: .6; }
  figcaption { flex: none; display: flex; align-items: center; gap: 2px; height: 28px; padding: 0 4px 0 10px; border-bottom: 1px solid var(--c-line); }
  .t { flex: 1 1 auto; min-width: 0; padding: 0; border: 0; background: none; text-align: left; font: 600 var(--ts-xs) var(--font-serif); color: var(--c-tx-hi); cursor: var(--cursor-cross-hover); }
  .t:hover:not(:disabled) { color: var(--pane-c); }
  .pics { flex: 1; min-height: 0; display: flex; gap: 8px; padding: 6px 8px; cursor: var(--cursor-cross-hover); }
  .pics img { flex: 1 1 0; min-width: 0; width: 0; height: 100%; display: block; object-fit: contain; }
  .blank { align-self: center; margin: 0 auto; padding: 0 30px; color: var(--c-tx-faint); font-size: var(--ts-xs); font-style: italic; }
  .shelf > .mk-empty { align-self: center; margin: 0 auto; max-width: 520px; }
  .x:focus-visible, .k:focus-visible, .t:focus-visible { outline: 2px solid var(--c-accent); outline-offset: -1px; }
</style>
