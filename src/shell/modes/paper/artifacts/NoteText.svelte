<script lang="ts">
  // What a page's author wrote about a plot, as prose. The text came out of the page, so it is
  // DATA: it goes through the app's inert Markdown renderer (every node made by hand, nothing
  // reaches innerHTML). A link whose address is a view of the page (`[at K = 5](?k=5#c-gain)`)
  // becomes a button that takes the page there; a web link opens in the browser.
  import { renderMarkdown } from "../../../../lib/agent/markdownDom";
  import { fileBridge } from "../../../../lib/project/types";

  let { text, inline = false, onView, onRef }: {
    text: string;
    /** One line: no paragraph around it (a result sentence). */
    inline?: boolean;
    onView?: (view: string) => void;
    /** A live number (`[7 units](unit:3,9)`): pressed (`how` "pick"), or the pointer came on it or left it. */
    onRef?: (ref: string, how: "pick" | "enter" | "leave") => void;
  } = $props();

  function render(node: HTMLElement, src: string) {
    const draw = (s: string) => {
      const frag = renderMarkdown(s, node.ownerDocument, { linkAttr: "data-external", viewAttr: "data-view", refAttr: "data-ref" });
      // One line of prose is one paragraph: its words, without the paragraph.
      if (inline && frag.childNodes.length === 1 && frag.firstChild instanceof HTMLParagraphElement) node.replaceChildren(...frag.firstChild.childNodes);
      else node.replaceChildren(frag);
    };
    draw(src);
    return { update: draw };
  }
  function click(e: MouseEvent) {
    const t = e.target instanceof Element ? e.target : null;
    const view = t?.closest<HTMLElement>("[data-view]");
    if (view) { e.preventDefault(); e.stopPropagation(); onView?.(view.dataset.view ?? ""); return; }
    const ref = t?.closest<HTMLElement>("[data-ref]");
    if (ref) { e.preventDefault(); e.stopPropagation(); onRef?.(ref.dataset.ref ?? "", "pick"); return; }
    const link = t?.closest<HTMLAnchorElement>("a[data-external]");
    if (link) { e.preventDefault(); void fileBridge()?.openExternal?.(link.href); }
  }
  let over: string | null = null;
  function hover(e: MouseEvent) {
    const ref = (e.target instanceof Element ? e.target.closest<HTMLElement>("[data-ref]") : null)?.dataset.ref ?? null;
    if (ref === over) return;
    if (over !== null) onRef?.(over, "leave");
    over = ref;
    if (ref !== null) onRef?.(ref, "enter");
  }
  const leave = () => { if (over !== null) { onRef?.(over, "leave"); over = null; } };
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions, a11y_mouse_events_have_key_events -->
{#if inline}<span class="note inline" use:render={text} onclick={click} onmouseover={hover} onmouseleave={leave}></span>{:else}<div class="note" use:render={text} onclick={click} onmouseover={hover} onmouseleave={leave}></div>{/if}

<style>
  .note { min-width: 0; overflow-wrap: anywhere; }
  .note :global(p) { margin: 0 0 .62em; }
  .note :global(p:last-child), .note :global(ul:last-child), .note :global(ol:last-child) { margin-bottom: 0; }
  .note :global(ul), .note :global(ol) { margin: 0 0 .62em; padding-left: 1.25em; }
  .note :global(li) { margin-bottom: .22em; }
  .note :global(li > p) { margin: 0; }
  .note :global(strong) { font-weight: 650; color: var(--c-tx-hi); }
  .note :global(code) { font: .9em var(--font-mono); padding: 0 .28em; border-radius: var(--r-ui); background: color-mix(in oklab, var(--c-tx) 7%, transparent); }
  .note :global(pre) { margin: 0 0 .62em; padding: 7px 9px; overflow: auto; border-radius: var(--r-1); background: color-mix(in oklab, var(--c-tx) 5%, transparent); font: .88em/1.45 var(--font-mono); }
  .note :global(pre code) { padding: 0; background: none; }
  .note :global(h1), .note :global(h2), .note :global(h3), .note :global(h4) { margin: .7em 0 .3em; font: 650 1em/1.3 var(--font-serif); color: var(--c-tx-hi); }
  .note :global(blockquote) { margin: 0 0 .62em; padding-left: .8em; border-left: 2px solid var(--c-line-strong); color: var(--c-tx-2); }
  .note :global(table) { border-collapse: collapse; margin: 0 0 .62em; font-size: .94em; }
  .note :global(th), .note :global(td) { padding: 2px 9px 2px 0; border-bottom: 1px solid var(--c-line); text-align: left; font-variant-numeric: tabular-nums; }
  .note :global(a) { color: var(--c-accent); text-decoration: underline; text-decoration-color: color-mix(in oklab, var(--c-accent) 40%, transparent); text-underline-offset: 2px; cursor: var(--cursor-cross-hover); }
  /* A live number: dotted under, like the page's own; it lights what it counts in every plot. */
  .note :global([data-ref]) { display: inline; padding: 0 1px; border: 0; border-bottom: 1.5px dotted color-mix(in oklab, var(--flx-blue-600) 65%, transparent); border-radius: 2px; background: none; color: inherit; font: inherit; cursor: var(--cursor-cross-hover); transition: background 70ms linear; }
  .note :global([data-ref]:hover) { background: color-mix(in oklab, var(--flx-blue-600) 11%, transparent); border-bottom-style: solid; }
  .note :global([data-ref]:focus-visible) { outline: 2px solid var(--c-accent); outline-offset: 1px; }
  /* A link into the page: a small key, the comment thread's view link. */
  .note :global([data-view]) { display: inline; margin: 0 1px; padding: 0 5px; border: 1px solid color-mix(in oklab, var(--pane-c) 40%, transparent); border-radius: var(--r-ui); background: color-mix(in oklab, var(--pane-c) 7%, transparent); color: var(--pane-c); font: inherit; font-size: .95em; cursor: var(--cursor-cross-hover); transition: background 70ms linear, border-color 70ms linear; }
  .note :global([data-view]:hover) { background: color-mix(in oklab, var(--pane-c) 15%, transparent); border-color: var(--pane-c); }
  .note :global([data-view]:focus-visible) { outline: 2px solid var(--c-accent); outline-offset: 1px; }
</style>
