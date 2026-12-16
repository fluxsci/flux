<script lang="ts">
  // The comments of an artifact as a list: the ones on what you are looking at first, then the
  // ones elsewhere in it (another page, another view), then the ones whose passage the page no
  // longer has, and the resolved ones folded away.
  import type { Snippet } from "svelte";
  import type { ArtifactThread, ThreadPlace } from "../../../../lib/artifacts/comments";

  let { threads, placeOf, activeId = "", row, empty }: {
    threads: ArtifactThread[];
    placeOf: (thread: ArtifactThread) => ThreadPlace;
    activeId?: string;
    /** One thread, drawn by the view that owns what can be done to it. */
    row: Snippet<[ArtifactThread, ThreadPlace]>;
    /** What to say when there is no open comment. */
    empty?: Snippet;
  } = $props();

  let showResolved = $state(false);
  const open = $derived(threads.filter((t) => !t.resolved));
  const resolved = $derived(threads.filter((t) => t.resolved));
  const ORDER: Record<ThreadPlace, number> = { here: 0, page: 1, "other-view": 2, "other-page": 3, lost: 4 };
  const sorted = $derived([...open].map((t) => ({ t, place: placeOf(t) })).sort((a, b) => ORDER[a.place] - ORDER[b.place]));
</script>

{#each sorted as { t, place } (t.id)}
  <section class="one" class:on={t.id === activeId} data-rail-thread={t.id}>{@render row(t, place)}</section>
{/each}
{#if !open.length}{@render empty?.()}{/if}
{#if resolved.length}
  <button class="fold" aria-expanded={showResolved} onclick={() => (showResolved = !showResolved)}>
    <svg class:open={showResolved} viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>Resolved <span class="mk-num">{resolved.length}</span>
  </button>
  {#if showResolved}
    {#each resolved as t (t.id)}
      <section class="one done" data-rail-thread={t.id}>{@render row(t, placeOf(t))}</section>
    {/each}
  {/if}
{/if}

<style>
  .one { padding: 10px 11px 8px; border: 1px solid var(--c-line-strong); border-radius: var(--r-2); background: #fffefa; min-width: 0; }
  .one.on { border-color: var(--pane-c); box-shadow: inset 2px 0 0 var(--pane-c); }
  .one.done { opacity: .78; }
  .fold { justify-self: start; display: inline-flex; align-items: center; gap: 5px; padding: 3px 6px; border: 0; border-radius: var(--r-1); background: none; color: var(--c-tx-muted); font: var(--ts-xs) var(--font-serif); cursor: var(--cursor-cross-hover); }
  .fold:hover { background: var(--mk-tint-2); color: var(--pane-c); }
  .fold svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; transition: transform 80ms linear; }
  .fold svg.open { transform: rotate(90deg); }
  .fold:focus-visible { outline: 2px solid var(--c-accent); outline-offset: -1px; }
</style>
