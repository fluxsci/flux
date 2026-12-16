<script lang="ts">
  // Every comment on the artifact, beside the page: the page's own Comments pane. (A page built
  // to the Flux Artifact Standard gets the reading margin instead, ArtifactMargin, with this list as
  // one of its parts.)
  import type { Snippet } from "svelte";
  import type { ArtifactThread, ThreadPlace } from "../../../../lib/artifacts/comments";
  import ArtifactCommentsList from "./ArtifactCommentsList.svelte";
  import "../margin/marginKit.css";

  let { threads, placeOf, activeId = "", row, onPick, onClose }: {
    threads: ArtifactThread[];
    placeOf: (thread: ArtifactThread) => ThreadPlace;
    activeId?: string;
    /** One thread, drawn by the view that owns what can be done to it. */
    row: Snippet<[ArtifactThread, ThreadPlace]>;
    /** Start a comment on a part of the page. */
    onPick: () => void;
    onClose: () => void;
  } = $props();

  const openCount = $derived(threads.filter((t) => !t.resolved).length);
</script>

<aside class="arail mk-host" aria-label="Comments on this artifact">
  <div class="mk" style="--pane-c: var(--flx-magenta-600)">
    <header>
      <span class="mk-eyebrow">Comments</span>
      <span class="count mk-num">{openCount} open</span>
      <span class="mk-grow"></span>
      <button class="mk-btn sm quiet" onclick={onPick} title="Comment on a plot, a figure or any part of the page: click it">On a part…</button>
      <button class="x" aria-label="Close comments" title="Close (Alt+A)" onclick={onClose}><svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" /></svg></button>
    </header>
    <div class="list">
      <ArtifactCommentsList {threads} {placeOf} {activeId} {row}>
        {#snippet empty()}
          <p class="mk-empty">No open comments on this artifact. Select words in the page and choose <b>Comment</b>, or use <b>On a part…</b> for a plot or a figure. An agent that answers shows up here and on the page.</p>
        {/snippet}
      </ArtifactCommentsList>
    </div>
  </div>
</aside>

<style>
  .arail { flex: 0 0 328px; min-width: 0; display: flex; border-left: 1px solid var(--c-line-strong); background: var(--flx-paper); }
  .mk { flex: 1; min-width: 0; display: flex; flex-direction: column; font-family: var(--font-serif); font-size: var(--ts-sm); color: var(--c-tx); }
  header { flex: none; display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 8px 0 12px; border-bottom: 1px solid var(--c-line); }
  .count { color: var(--c-tx-faint); font-size: var(--ts-xs); }
  .x { display: grid; place-items: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: var(--r-1); background: none; color: var(--c-tx-muted); cursor: var(--cursor-cross-hover); }
  .x:hover { background: var(--mk-tint-2); color: var(--pane-c); }
  .x svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .list { flex: 1; min-height: 0; overflow: auto; padding: 10px 10px 16px; display: grid; gap: 10px; align-content: start; scrollbar-width: thin; }
  .x:focus-visible { outline: 2px solid var(--c-accent); outline-offset: -1px; }
</style>
