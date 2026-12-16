<script lang="ts">
  // The reading margin of a page built to the standard (lib/artifacts/cards.ts): beside the page, what its
  // author wrote about the plot you are at. The page keeps a title and one sentence per plot;
  // everything else a reader may want is here, a glance away, and follows the page as it scrolls.
  //
  //   Reading   the card you are at: what it shows, what the author thinks it means (two things,
  //             kept apart), how it was computed, its numbers, its comments, your verdict; or a
  //             section, or the page, read the same way. A unit picked in a plot (a synapse, a
  //             trial) is shown on top, with its own numbers and small plots.
  //   Comments  every comment on the artifact (the list a plain artifact has).
  //   Review    what is new since you last looked, what is being worked on, what you decided.
  //
  // Everything from the page is text the app renders itself (NoteText). Nothing here animates at
  // rest; a change of card is one paint.
  import { tick, untrack, type Snippet } from "svelte";
  import type { ArtifactTarget, ArtifactThread, ThreadPlace } from "../../../../lib/artifacts/comments";
  import { VERDICTS, isMarkThread, sectionOf, sinceLabel, type CardNote, type CardNotes, type CardReview, type PageCard, type PageCards, type PlotImage, type Subject, type UnitInfo, type UnitSelection, type Verdict } from "../../../../lib/artifacts/cards";
  import type { Route } from "../../../../lib/project/annotations";
  import ArtifactCommentsList from "./ArtifactCommentsList.svelte";
  import ArtifactThreadView from "./ArtifactThreadView.svelte";
  import NoteText from "./NoteText.svelte";
  import "../margin/marginKit.css";

  export type MarginTab = "reading" | "comments" | "review";
  export interface MarginDraft { card: string; target: ArtifactTarget; verdict: Verdict | null; seed: string }
  export interface UnitPin { kind: string; noun: string; info: UnitInfo; images: PlotImage[] }

  let {
    cards, review, tab, subject, follow, compact, units, unitImages, pins, tray, threads, placeOf, inCards, activeId = "", row, draft, width, view = "",
    onTab, onSubject, onFollow, onCompact, onVerdict, onComment, onSendDraft, onCancelDraft, onSeenAll, onView, onRef, onUnit, onUnitClose, onUnitPin, onUnpin, onTray, onPick, onClose, onWidth,
  }: {
    cards: PageCards;
    review: CardReview;
    tab: MarginTab;
    /** What Reading is on. */
    subject: Subject;
    /** Reading follows the page as it scrolls. */
    follow: boolean;
    /** The page shows results only. */
    compact: boolean;
    units: UnitSelection | null;
    unitImages: PlotImage[];
    pins: UnitPin[];
    /** Ids of the cards in the tray. */
    tray: string[];
    threads: ArtifactThread[];
    placeOf: (thread: ArtifactThread) => ThreadPlace;
    /** The card each thread of this page is in. */
    inCards: ReadonlyMap<string, string>;
    activeId?: string;
    row: Snippet<[ArtifactThread, ThreadPlace]>;
    /** A comment (or a verdict with words) being written on a card. */
    draft: MarginDraft | null;
    width: number;
    /** The page's view now (its address tail), to tell a verdict given on another view. */
    view?: string;
    onTab: (tab: MarginTab) => void;
    /** Read this, and take the page to it. */
    onSubject: (subject: Subject) => void;
    onFollow: (on: boolean) => void;
    onCompact: (on: boolean) => void;
    onVerdict: (card: string, verdict: Verdict) => void;
    onComment: (card: string, seed?: string) => void;
    onSendDraft: (text: string, route: Route) => void;
    onCancelDraft: () => void;
    onSeenAll: () => void;
    /** A link in a note: take the page to that view. */
    onView: (view: string) => void;
    /** A live number in a note: select what it counts, or light it while the pointer is on it. */
    onRef: (ref: string, how: "pick" | "enter" | "leave") => void;
    /** One unit of a list was chosen. */
    onUnit: (kind: string, id: string) => void;
    onUnitClose: () => void;
    onUnitPin: () => void;
    onUnpin: (index: number) => void;
    onTray: (card: string) => void;
    onPick: () => void;
    onClose: () => void;
    onWidth: (width: number, done: boolean) => void;
  } = $props();

  const INK: Record<MarginTab, string> = { reading: "var(--flx-blue-600)", comments: "var(--flx-magenta-600)", review: "var(--flx-olive-600)" };
  const STATUS: Record<string, string> = { holds: "holds", tentative: "tentative", null: "null result", open: "open question" };
  const card = $derived(subject.kind === "card" ? cards.cards.find((c) => c.id === subject.id) ?? null : null);
  const section = $derived(subject.kind === "section" ? cards.sections.find((s) => s.id === subject.id) ?? null : sectionOf(cards, card));
  const cardsIn = (id: string) => cards.cards.filter((c) => c.section === id);
  const loose = $derived(cards.cards.filter((c) => !c.section));
  const openCount = $derived(threads.filter((t) => !t.resolved && !isMarkThread(t)).length);
  const listed = $derived(threads.filter((t) => !isMarkThread(t)));
  /** The comments of one card: those in it, and those it was made to answer. */
  const threadsOf = (c: PageCard) => listed.filter((t) => inCards.get(t.id) === c.id || c.answers.includes(t.id));
  const freshIds = $derived(cards.cards.filter((c) => review.fresh[c.id]));
  const workingIds = $derived(cards.cards.filter((c) => review.working[c.id]));
  const byVerdict = (v: Verdict | "") => cards.cards.filter((c) => (review.verdicts[c.id] ?? "") === v);
  // A verdict is on what the plot said. One given on what it said before (another dataset, or
  // before a rebuild) is told in words under the keys, and is not this result's verdict.
  const EARLIER: Record<Verdict, string> = { accept: "You accepted this", doubt: "You doubted this", follow: "You marked this to follow up" };
  const queryOf = (v: string) => { const cut = v.indexOf("#"); return cut < 0 ? v : v.slice(0, cut); };
  const tally = $derived({ accept: byVerdict("accept").length, doubt: byVerdict("doubt").length, follow: byVerdict("follow").length, none: byVerdict("").length });
  const at = $derived(card ? cards.cards.indexOf(card) : -1);

  let scroller = $state<HTMLDivElement | undefined>(undefined);
  let howOpen = $state(false);
  let foldJudged = $state(true), foldAccepted = $state(true);
  // A new subject is read from its top.
  let lastSubject = "";
  $effect(() => {
    const key = `${tab}:${subject.kind}:${"id" in subject ? subject.id : ""}`;
    if (key === lastSubject) return;
    lastSubject = key;
    untrack(() => { if (scroller) scroller.scrollTop = 0; });
  });
  // A comment being written is brought into sight, with the keyboard.
  $effect(() => {
    if (!draft) return;
    void tick().then(() => scroller?.querySelector<HTMLElement>(".composer-slot")?.scrollIntoView({ block: "nearest" }));
  });

  // The margin's edge drags to set its width.
  let dragging = $state(false);
  function grip(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement, x0 = e.clientX, w0 = width;
    handle.setPointerCapture(e.pointerId);
    dragging = true;
    const move = (ev: PointerEvent) => onWidth(w0 + (x0 - ev.clientX), false);
    const up = (ev: PointerEvent) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      dragging = false;
      onWidth(w0 + (x0 - ev.clientX), true);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  }
  const gripKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    onWidth(width + (e.key === "ArrowLeft" ? 24 : -24), true);
  };
  const hasNotes = (n: CardNotes) => !!(n.shows || n.means || n.how);
  const verdictWord = (v: Verdict) => VERDICTS.find((x) => x.id === v)!.said;
</script>

{#snippet note(label: string, kind: "shows" | "means" | "how", n: CardNote | undefined)}
  {#if n}
    <section class="part" data-note={kind}>
      <h4 class="lab {kind}">
        <span>{label}</span>
        {#if kind === "means" && n.confidence}<span class="conf" title="How sure the author says they are of this reading">{n.confidence} confidence</span>{/if}
        {#if n.stale}<span class="stale" title="The data behind this plot was rebuilt after this was written. Read it with that in mind, or ask for it to be rewritten.">written before the last rebuild</span>{/if}
      </h4>
      <div class="prose"><NoteText text={n.text} {onView} {onRef} /></div>
    </section>
  {/if}
{/snippet}

{#snippet marks(c: PageCard)}
  {#if review.fresh[c.id]}<span class="mark {review.fresh[c.id]}">{review.fresh[c.id] === "new" ? "New" : "Changed"}</span>{/if}
  {#if review.working[c.id]}<span class="mark working">{review.working[c.id]} is on it</span>{/if}
  {#if review.verdicts[c.id]}<span class="mark verdict" data-v={review.verdicts[c.id]}>{verdictWord(review.verdicts[c.id])}</span>{/if}
  {#if review.threads[c.id]}<span class="mark threads mk-num">{review.threads[c.id]}</span>{/if}
{/snippet}

{#snippet cardRow(c: PageCard)}
  <button class="crow" class:on={subject.kind === "card" && subject.id === c.id} data-card-row={c.id} onclick={() => onSubject({ kind: "card", id: c.id })}>
    <span class="dot" data-status={c.status} aria-hidden="true"></span>
    <span class="ct">
      <span class="t">{c.title || c.id}</span>
      {#if c.result}<span class="r"><NoteText text={c.result.replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, "$1")} inline /></span>{/if}
    </span>
    <span class="ms">{@render marks(c)}</span>
  </button>
{/snippet}

{#snippet facts(list: { k: string; v: string }[])}
  {#if list.length}
    <dl class="facts">
      {#each list as f}<dt>{f.k}</dt><dd class="mk-num">{f.v}</dd>{/each}
    </dl>
  {/if}
{/snippet}

{#snippet unitBody(noun: string, info: UnitInfo, images: PlotImage[], waiting: boolean)}
  <div class="uname">{info.label}</div>
  {#if info.note}<div class="prose small"><NoteText text={info.note} {onView} {onRef} /></div>{/if}
  {@render facts(info.facts)}
  {#each images as im}
    {#if im.label}<div class="ulab mk-eyebrow">{im.label}</div>{/if}
    <img class="uimg" src={im.src} alt={im.label || `A plot of this ${noun}`} width={im.w || undefined} height={im.h || undefined} />
  {/each}
  {#if waiting}<div class="uwait" aria-hidden="true"></div>{/if}
{/snippet}

<!-- tabindex -1: a click anywhere in the margin puts the keyboard here, so its keys (a d f c j k) work at once. -->
<aside class="amargin mk-host" class:dragging aria-label="Reading margin" tabindex="-1" style:flex-basis={`${width}px`} data-margin-tab={tab} data-margin-card={card?.id ?? ""}>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div class="grip" role="separator" aria-orientation="vertical" aria-label="Width of the reading margin" tabindex="0" onpointerdown={grip} onkeydown={gripKey} ondblclick={() => onWidth(380, true)}></div>
  <div class="mk" style:--pane-c={INK[tab]}>
    <header>
      <div class="tabs" role="tablist" aria-label="Reading margin">
        <button role="tab" aria-selected={tab === "reading"} class:on={tab === "reading"} onclick={() => onTab("reading")} title="What the plot you are at shows and means (Alt+R)">Reading</button>
        <button role="tab" aria-selected={tab === "comments"} class:on={tab === "comments"} onclick={() => onTab("comments")} title="Every comment on this artifact (Alt+A)">Comments{#if openCount}<span class="n mk-num">{openCount}</span>{/if}</button>
        <button role="tab" aria-selected={tab === "review"} class:on={tab === "review"} onclick={() => onTab("review")} title="What is new since you last looked, and what you decided">Review{#if freshIds.length}<span class="n mk-num fresh">{freshIds.length}</span>{/if}</button>
      </div>
      <span class="mk-grow"></span>
      {#if tab === "reading"}
        <!-- A pin: the margin follows the page until it is pinned to one plot. -->
        <button class="hkey" class:lit={!follow} aria-pressed={!follow} aria-label="Hold the margin on this plot" title={follow ? "The margin follows the page: it reads the plot you scroll to. Click to hold it on this one." : "Held on this plot. Click to follow the page again."} onclick={() => onFollow(!follow)}>
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M9.6 2.400l4 4M10.700 3.500L7.300 6.900l-2.500.300 4 4 .300-2.500 3.400-3.400M6.800 9.200L3 13" /></svg>
        </button>
      {/if}
      <button class="hkey" aria-label="Close the reading margin" title="Close (Alt+R)" onclick={onClose}><svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" /></svg></button>
    </header>

    <div class="scroll" bind:this={scroller}>
      {#if tab === "reading"}
        <!-- A unit picked in a plot: what you pointed at, on top of what it is in. -->
        {#each pins as pin, i (pin.kind + pin.info.id)}
          <section class="unit pinned" data-unit={`${pin.kind}:${pin.info.id}`}>
            <div class="uhead"><span class="mk-eyebrow">{pin.noun} · kept</span><span class="mk-grow"></span>
              <button class="hkey sm" aria-label="Let go of this one" title="Let go of this one" onclick={() => onUnpin(i)}><svg viewBox="0 0 12 12" width="9" height="9" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" /></svg></button></div>
            {@render unitBody(pin.noun, pin.info, pin.images, false)}
          </section>
        {/each}
        {#if units && units.items.length}
          <section class="unit" data-unit={`${units.kind}:${units.items.map((u) => u.id).join(",")}`}>
            <div class="uhead">
              <span class="mk-eyebrow">{units.items.length === 1 ? units.noun : `${units.items.length + units.more} ${units.plural}`}</span><span class="mk-grow"></span>
              {#if units.items.length === 1}
                {#if units.items[0].view}<button class="mk-btn sm quiet" onclick={() => onView(units!.items[0].view)} title="Take the page to this one">Show</button>{/if}
                <button class="mk-btn sm quiet" disabled={pins.length >= 3} onclick={onUnitPin} title="Keep this one here while you pick another, to compare them (up to three)">Keep</button>
              {/if}
              <button class="hkey sm" aria-label="Clear the selection" title="Clear the selection" onclick={onUnitClose}><svg viewBox="0 0 12 12" width="9" height="9" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" /></svg></button>
            </div>
            {#if units.items.length === 1}
              {@render unitBody(units.noun, units.items[0], unitImages, units.panels && !unitImages.length)}
            {:else}
              <div class="ulist">
                {#each units.items as u (u.id)}
                  <button class="urow" onclick={() => onUnit(units!.kind, u.id)} title="Read this one">
                    <span class="t mk-clip">{u.label}</span>
                    <span class="f mk-num mk-clip">{u.facts.slice(0, 2).map((f) => `${f.k} ${f.v}`).join(" · ")}</span>
                  </button>
                {/each}
                {#if units.more}<p class="mk-meta">and {units.more} more</p>{/if}
              </div>
            {/if}
          </section>
        {/if}

        {#if card}
          <article class="reading" data-reading={card.id}>
            {#if section}<button class="where mk-eyebrow" onclick={() => onSubject({ kind: "section", id: section!.id })} title="Read this section as a whole">{section.title || "Section"}</button>{/if}
            <h3 class="title">{card.title || card.id}</h3>
            {#if card.result}<p class="result" data-status={card.status}><NoteText text={card.result} inline {onView} {onRef} /></p>{/if}
            <div class="meta">
              {#if card.status}<span class="status" data-status={card.status} title="Where the author says this result stands">{STATUS[card.status]}</span>{/if}
              {#if review.fresh[card.id]}<span class="mark {review.fresh[card.id]}">{review.fresh[card.id] === "new" ? "New" : "Changed"} since you last looked</span>{/if}
              {#if review.working[card.id]}<span class="mark working">{review.working[card.id]} is on it</span>{/if}
              {#if card.since && sinceLabel(card.since)}<span class="mk-meta">added {sinceLabel(card.since)}</span>{/if}
            </div>
            <div class="verdicts" role="group" aria-label="Your verdict on this result">
              {#each VERDICTS as v (v.id)}
                <button class="vkey" data-v={v.id} class:on={review.verdicts[card.id] === v.id} aria-pressed={review.verdicts[card.id] === v.id} title={`${v.hint}${review.verdicts[card.id] === v.id ? " Click to take it back." : ""}`} onclick={() => onVerdict(card!.id, v.id)}>
                  <span>{review.verdicts[card.id] === v.id ? v.said : v.label}</span><kbd>{v.key}</kbd>
                </button>
              {/each}
              <span class="mk-grow"></span>
              <button class="vkey tray" class:on={tray.includes(card.id)} aria-pressed={tray.includes(card.id)} title={tray.includes(card.id) ? "In the tray. Click to take it out." : "Put this plot in the tray, to compare it with others or send it to a figure"} onclick={() => onTray(card!.id)}>
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M2.500 9.500h3l1 1.800h3l1-1.800h3M2.500 9.500l1.600-5.500h7.800l1.600 5.500v3.500h-11z" /></svg><kbd>t</kbd>
              </button>
            </div>

            {#if review.earlier[card.id]}
              {@const e = review.earlier[card.id]}
              <p class="earlier" data-earlier={e.verdict}>
                <span class="ev">{EARLIER[e.verdict]}{sinceLabel(e.at) ? ` on ${sinceLabel(e.at)}` : ""}</span>, when it read: <q>{e.said || "nothing"}</q>
                {#if queryOf(e.view) !== queryOf(view)}<button class="link" title="Take the page to the view that verdict was given on" onclick={() => onView(`${queryOf(e.view) || "?"}#${card!.id}`)}>Show that view</button>{/if}
              </p>
            {/if}

            {@render note("What it shows", "shows", card.notes.shows)}
            {@render note("What I think it means", "means", card.notes.means)}
            {#if card.notes.how}
              <section class="part fold" data-note="how">
                <button class="lab how" aria-expanded={howOpen} onclick={() => (howOpen = !howOpen)}>
                  <svg class:open={howOpen} viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg><span>How it was computed</span>
                  {#if card.notes.how.stale}<span class="stale">written before the last rebuild</span>{/if}
                </button>
                {#if howOpen}<div class="prose small"><NoteText text={card.notes.how.text} {onView} {onRef} /></div>{/if}
              </section>
            {/if}
            {#if !card.notes.shows && !card.notes.means}
              <p class="mk-empty">This plot has no notes yet. <button class="link" onclick={() => onComment(card!.id, "What does this plot show, and what do you make of it? Please add both to the card's notes.")}>Ask for them</button>.</p>
            {/if}
            {#if card.facts.length}
              <section class="part"><h4 class="lab">Numbers</h4>{@render facts(card.facts)}</section>
            {/if}

            <section class="part comments">
              <h4 class="lab"><span>Comments</span>{#if review.threads[card.id]}<span class="mk-num n">{review.threads[card.id]}</span>{/if}</h4>
              <div class="tlist" style="--pane-c: var(--flx-magenta-600)">
                <ArtifactCommentsList threads={threadsOf(card)} {placeOf} {activeId} {row} />
                {#if draft && draft.card === card.id}
                  <div class="one composer-slot" data-margin-draft={draft.verdict ?? "comment"}>
                    {#key `${draft.card}:${draft.verdict ?? ""}:${draft.seed}`}
                      <ArtifactThreadView draft={draft.target} lead seed={draft.seed} allowEmpty={!!draft.verdict}
                        lede={draft.verdict === "doubt" ? "Doubt" : draft.verdict === "follow" ? "Follow up on" : ""}
                        placeholder={draft.verdict === "doubt" ? "What makes you doubt it? (You can send it with no words.)" : draft.verdict === "follow" ? "What should be looked into?" : "Ask or say something about this plot…"}
                        sendLabel={draft.verdict ? "Send" : ""} onSend={onSendDraft} onCancel={onCancelDraft} />
                    {/key}
                  </div>
                {:else}
                  <button class="mk-btn sm add" onclick={() => onComment(card!.id)} title="Comment on this plot: it goes to the AI Inbox, and an answer comes back here">Comment on this plot<kbd>c</kbd></button>
                {/if}
              </div>
            </section>
          </article>
        {:else if subject.kind === "section" && section}
          <article class="reading" data-reading-section={section.id}>
            <button class="where mk-eyebrow" onclick={() => onSubject({ kind: "page" })} title="Read the page as a whole">{cards.title || "The page"}</button>
            <h3 class="title">{section.title || "Section"}</h3>
            {@render note("What these show", "shows", section.notes.shows)}
            {@render note("What they say together", "means", section.notes.means)}
            {@render note("How they were computed", "how", section.notes.how)}
            {#if !hasNotes(section.notes) && cardsIn(section.id).length}
              <p class="mk-empty">Nothing is written about this section as a whole. <button class="link" onclick={() => onComment(cardsIn(section!.id)[0].id, `Read the plots of the section “${section!.title}” together: what do they say as a whole? Please add it to the section's notes.`)}>Ask what these say together</button>.</p>
            {/if}
            <section class="part"><h4 class="lab">Its plots<span class="mk-num n">{cardsIn(section.id).length}</span></h4>
              <div class="clist">{#each cardsIn(section.id) as c (c.id)}{@render cardRow(c)}{/each}</div>
            </section>
          </article>
        {:else}
          <article class="reading" data-reading-page="">
            <span class="where mk-eyebrow plain">The page</span>
            <h3 class="title">{cards.title || "This page"}</h3>
            {#if cards.lede}<p class="lede">{cards.lede}</p>{/if}
            {@render note("What it shows", "shows", cards.notes.shows)}
            {@render note("What it says, taken together", "means", cards.notes.means)}
            {@render note("How it was made", "how", cards.notes.how)}
            {#if cards.facts.length}<section class="part"><h4 class="lab">Numbers</h4>{@render facts(cards.facts)}</section>{/if}
            {#each cards.sections as s (s.id)}
              {#if cardsIn(s.id).length}
                <section class="part"><button class="lab link-lab" onclick={() => onSubject({ kind: "section", id: s.id })} title="Read this section as a whole"><span>{s.title || "Section"}</span><span class="mk-num n">{cardsIn(s.id).length}</span></button>
                  <div class="clist">{#each cardsIn(s.id) as c (c.id)}{@render cardRow(c)}{/each}</div>
                </section>
              {/if}
            {/each}
            {#if loose.length}
              <section class="part">{#if cards.sections.length}<h4 class="lab">Elsewhere on the page</h4>{:else}<h4 class="lab">Plots<span class="mk-num n">{loose.length}</span></h4>{/if}
                <div class="clist">{#each loose as c (c.id)}{@render cardRow(c)}{/each}</div>
              </section>
            {/if}
          </article>
        {/if}
      {:else if tab === "comments"}
        <div class="tlist all">
          <ArtifactCommentsList threads={listed} {placeOf} {activeId} {row}>
            {#snippet empty()}
              <p class="mk-empty">No open comments on this artifact. Press <kbd>c</kbd> on a plot, select words in the page and choose <b>Comment</b>, or use <b>On a part…</b>. An agent that answers shows up here and on the page.</p>
            {/snippet}
          </ArtifactCommentsList>
          <button class="mk-btn sm quiet add" onclick={onPick} title="Comment on a plot, a figure or any part of the page: click it">On a part…</button>
        </div>
      {:else}
        <article class="review">
          <div class="tally" aria-label="Your verdicts so far">
            <div class="bar" aria-hidden="true">
              {#if tally.accept}<i data-v="accept" style:flex-grow={tally.accept}></i>{/if}
              {#if tally.doubt}<i data-v="doubt" style:flex-grow={tally.doubt}></i>{/if}
              {#if tally.follow}<i data-v="follow" style:flex-grow={tally.follow}></i>{/if}
              {#if tally.none}<i style:flex-grow={tally.none}></i>{/if}
            </div>
            <p class="mk-meta"><b class="mk-num">{cards.cards.length}</b> plots · <b class="mk-num">{tally.accept}</b> accepted · <b class="mk-num">{tally.doubt}</b> doubted · <b class="mk-num">{tally.follow}</b> to follow up · <b class="mk-num">{tally.none}</b> not judged</p>
          </div>
          <button class="switch" role="switch" aria-checked={compact} onclick={() => onCompact(!compact)} title="Fold every plot on the page down to its title and its one sentence. Click a plot to open it.">
            <span class="track" aria-hidden="true"><i></i></span><span>Results only</span><kbd>r</kbd>
          </button>

          <section class="part">
            <h4 class="lab fresh"><span>New since you last looked</span><span class="mk-num n">{freshIds.length}</span><span class="mk-grow"></span>
              {#if freshIds.length}<button class="link" onclick={onSeenAll} title="Mark every plot as seen">Mark all seen</button>{/if}</h4>
            {#if freshIds.length}<div class="clist">{#each freshIds as c (c.id)}{@render cardRow(c)}{/each}</div>
            {:else}<p class="mk-empty">Nothing has changed since you last looked. A plot an agent adds or rebuilds shows up here, and wears a mark on the page.</p>{/if}
          </section>
          {#if workingIds.length}
            <section class="part"><h4 class="lab"><span>Being worked on</span><span class="mk-num n">{workingIds.length}</span></h4>
              <div class="clist">{#each workingIds as c (c.id)}{@render cardRow(c)}{/each}</div></section>
          {/if}
          {#if tally.doubt}
            <section class="part"><h4 class="lab"><span>Doubted</span><span class="mk-num n">{tally.doubt}</span></h4>
              <div class="clist">{#each byVerdict("doubt") as c (c.id)}{@render cardRow(c)}{/each}</div></section>
          {/if}
          {#if tally.follow}
            <section class="part"><h4 class="lab"><span>To follow up</span><span class="mk-num n">{tally.follow}</span></h4>
              <div class="clist">{#each byVerdict("follow") as c (c.id)}{@render cardRow(c)}{/each}</div></section>
          {/if}
          {#if tally.none}
            <section class="part fold"><button class="lab how" aria-expanded={!foldJudged} onclick={() => (foldJudged = !foldJudged)}>
              <svg class:open={!foldJudged} viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg><span>Not judged yet</span><span class="mk-num n">{tally.none}</span></button>
              {#if !foldJudged}<div class="clist">{#each byVerdict("") as c (c.id)}{@render cardRow(c)}{/each}</div>{/if}</section>
          {/if}
          {#if tally.accept}
            <section class="part fold"><button class="lab how" aria-expanded={!foldAccepted} onclick={() => (foldAccepted = !foldAccepted)}>
              <svg class:open={!foldAccepted} viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg><span>Accepted</span><span class="mk-num n">{tally.accept}</span></button>
              {#if !foldAccepted}<div class="clist">{#each byVerdict("accept") as c (c.id)}{@render cardRow(c)}{/each}</div>{/if}</section>
          {/if}
        </article>
      {/if}
    </div>

    {#if tab !== "comments" && cards.cards.length}
      <footer>
        <span class="mk-hint"><kbd>k</kbd><kbd>j</kbd>{at >= 0 ? `plot ${at + 1} of ${cards.cards.length}` : "previous, next plot"}</span>
        <span class="mk-grow"></span>
        {#if freshIds.length}<span class="mk-hint"><kbd>n</kbd>next new</span>{/if}
      </footer>
    {/if}
  </div>
</aside>

<style>
  .amargin { position: relative; flex: 0 0 380px; min-width: 0; display: flex; border-left: 1px solid var(--c-line-strong); background: var(--flx-paper); outline: none; }
  .grip { position: absolute; left: -4px; top: 0; bottom: 0; width: 8px; z-index: 3; cursor: col-resize; touch-action: none; }
  .grip::after { content: ""; position: absolute; left: 3px; top: 0; bottom: 0; width: 2px; background: transparent; transition: background 70ms linear; }
  .grip:hover::after, .amargin.dragging .grip::after, .grip:focus-visible::after { background: var(--c-accent); }
  .grip:focus-visible { outline: none; }
  .mk { flex: 1; min-width: 0; display: flex; flex-direction: column; font-family: var(--font-serif); font-size: var(--ts-sm); color: var(--c-tx); }
  header { flex: none; display: flex; align-items: stretch; gap: 4px; height: 38px; padding: 0 6px 0 6px; border-bottom: 1px solid var(--c-line); }
  .tabs { display: flex; min-width: 0; }
  .tabs button { position: relative; display: inline-flex; align-items: center; gap: 5px; padding: 0 8px; border: 0; background: none; color: var(--c-tx-muted); font: 600 calc(10px * var(--ts-scale, 1)) / 1 var(--font-mono); letter-spacing: .08em; text-transform: uppercase; cursor: var(--cursor-cross-hover); transition: color 70ms linear; }
  .tabs button:hover { color: var(--c-tx-hi); }
  .tabs button.on { color: var(--pane-c); }
  .tabs button.on::after { content: ""; position: absolute; left: 8px; right: 8px; bottom: -1px; height: 2px; background: var(--pane-c); }
  .tabs .n { padding: 1px 4px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--c-tx) 8%, transparent); color: var(--c-tx-2); font-size: calc(9.5px * var(--ts-scale, 1)); letter-spacing: 0; }
  .tabs .n.fresh { background: color-mix(in oklab, var(--flx-orange-600) 16%, transparent); color: var(--flx-orange-600); }
  .tabs button:focus-visible, .hkey:focus-visible, .vkey:focus-visible, .crow:focus-visible, .where:focus-visible, .lab:focus-visible, .link:focus-visible, .switch:focus-visible, .urow:focus-visible { outline: 2px solid var(--c-accent); outline-offset: -2px; }
  .hkey { align-self: center; display: grid; place-items: center; width: 24px; height: 24px; padding: 0; border: 1px solid transparent; border-radius: var(--r-1); background: none; color: var(--c-tx-muted); cursor: var(--cursor-cross-hover); transition: background 70ms linear, color 70ms linear; }
  .hkey.sm { width: 20px; height: 20px; }
  .hkey:hover { background: var(--mk-tint-2); color: var(--pane-c); }
  .hkey.lit { color: var(--pane-c); background: var(--mk-tint); }
  .hkey svg, .lab svg, .vkey svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .scroll { flex: 1; min-height: 0; overflow: auto; scrollbar-width: thin; overscroll-behavior: contain; }
  footer { flex: none; display: flex; align-items: center; gap: 10px; height: 28px; padding: 0 12px; border-top: 1px solid var(--c-line); }

  /* ---- reading ---- */
  .reading, .review { padding: 13px 15px 22px; display: grid; gap: 0; min-width: 0; }
  .where { justify-self: start; max-width: 100%; margin: 0 0 6px; padding: 0; border: 0; background: none; text-align: left; cursor: var(--cursor-cross-hover); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .where.plain { cursor: var(--cursor-cross); }
  .where:not(.plain):hover { color: var(--pane-c); }
  .title { margin: 0; font: 600 calc(16.5px * var(--ts-scale, 1)) / 1.28 var(--font-serif); color: var(--c-tx-hi); text-wrap: balance; }
  .result { margin: 9px 0 0; padding-left: 10px; border-left: 3px solid var(--flx-orange-600); font-size: calc(13.5px * var(--ts-scale, 1)); line-height: 1.48; color: var(--c-tx); }
  .result[data-status="tentative"] { border-left-color: var(--flx-yellow-600); }
  .result[data-status="null"] { border-left-color: var(--flx-purple-600); }
  .result[data-status="open"] { border-left-color: var(--c-line-strong); }
  .lede { margin: 8px 0 0; font-size: calc(13.5px * var(--ts-scale, 1)); line-height: 1.5; color: var(--c-tx-2); }
  .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin: 9px 0 0; min-height: 0; }
  .meta:empty { display: none; }
  .status, .mark { display: inline-flex; align-items: center; gap: 5px; height: calc(18px * var(--ts-scale, 1)); padding: 0 7px; border-radius: var(--r-pill); font: 600 calc(10.5px * var(--ts-scale, 1)) / 1 var(--font-serif); white-space: nowrap; }
  .status { background: color-mix(in oklab, var(--c-tx) 7%, transparent); color: var(--c-tx-2); }
  .status[data-status="holds"] { background: color-mix(in oklab, var(--flx-olive-600) 14%, transparent); color: var(--flx-olive-600); }
  .status[data-status="tentative"] { background: color-mix(in oklab, var(--flx-yellow-600) 17%, transparent); color: color-mix(in oklab, var(--flx-yellow-600) 78%, #000); }
  .status[data-status="null"] { background: color-mix(in oklab, var(--flx-purple-600) 12%, transparent); color: var(--flx-purple-600); }
  .mark.new { background: color-mix(in oklab, var(--flx-orange-600) 14%, transparent); color: var(--flx-orange-600); }
  .mark.changed { background: color-mix(in oklab, var(--flx-yellow-600) 17%, transparent); color: color-mix(in oklab, var(--flx-yellow-600) 78%, #000); }
  .mark.working { background: color-mix(in oklab, var(--flx-blue-600) 11%, transparent); color: var(--flx-blue-600); }
  .mark.verdict[data-v="accept"] { background: color-mix(in oklab, var(--flx-olive-600) 14%, transparent); color: var(--flx-olive-600); }
  .mark.verdict[data-v="doubt"] { background: color-mix(in oklab, var(--flx-yellow-600) 17%, transparent); color: color-mix(in oklab, var(--flx-yellow-600) 78%, #000); }
  .mark.verdict[data-v="follow"] { background: color-mix(in oklab, var(--flx-blue-600) 11%, transparent); color: var(--flx-blue-600); }
  .mark.threads { background: color-mix(in oklab, var(--flx-magenta-600) 11%, transparent); color: var(--flx-magenta-600); padding: 0 6px; }
  /* The verdict keys: three small paper keys, the one that stands lit in its own ink. */
  .verdicts { display: flex; align-items: center; gap: 5px; margin: 12px 0 2px; }
  .vkey { display: inline-flex; align-items: center; gap: 6px; height: calc(25px * var(--ts-scale, 1)); padding: 0 6px 0 9px; border: 1px solid var(--c-line-strong); border-radius: var(--r-1); background: #fffefa; color: var(--c-tx-2); font: var(--ts-xs) var(--font-serif); white-space: nowrap; cursor: var(--cursor-cross-hover); transition: background 70ms linear, border-color 70ms linear, color 70ms linear; }
  .vkey { --v: var(--flx-blue-600); }
  .vkey[data-v="accept"] { --v: var(--flx-olive-600); }
  .vkey[data-v="doubt"] { --v: var(--flx-yellow-600); }
  .vkey:hover { border-color: color-mix(in oklab, var(--v) 60%, transparent); background: color-mix(in oklab, var(--v) 8%, #fffefa); color: var(--c-tx-hi); }
  .vkey:active { transform: translateY(.5px); }
  .vkey.on { border-color: var(--v); background: color-mix(in oklab, var(--v) 13%, #fffefa); color: color-mix(in oklab, var(--v) 80%, #000); font-weight: 600; box-shadow: inset 2px 0 0 var(--v); }
  .vkey.tray { padding: 0 6px 0 7px; }
  .earlier { margin: 7px 0 0; padding: 0 0 0 9px; border-left: 2px solid var(--c-line-strong); font: var(--ts-xs)/1.45 var(--font-serif); color: var(--c-tx-3); overflow-wrap: anywhere; }
  .earlier .ev { color: var(--c-tx-2); font-weight: 600; }
  .earlier q { font-style: italic; }
  .earlier .link { margin-left: 4px; }
  .vkey kbd, .add kbd, .switch kbd { min-width: 0; padding: 0 4px; margin: 0; font-size: calc(9.5px * var(--ts-scale, 1)); }
  /* The two readings, kept apart: what is there (the pane's ink), and what the author makes of it (the data ink). */
  .part { margin-top: 16px; min-width: 0; }
  .lab { display: flex; align-items: center; gap: 7px; width: 100%; margin: 0 0 6px; padding: 0; border: 0; background: none; text-align: left; font: 600 calc(10px * var(--ts-scale, 1)) / 1.25 var(--font-mono); letter-spacing: .08em; text-transform: uppercase; color: var(--c-tx-muted); }
  .lab.shows { color: var(--flx-blue-600); }
  .lab.means { color: var(--flx-orange-600); }
  .lab.fresh { color: var(--flx-orange-600); }
  button.lab { cursor: var(--cursor-cross-hover); }
  button.lab:hover { color: var(--pane-c); }
  .lab svg { transition: transform 80ms linear; }
  .lab svg.open { transform: rotate(90deg); }
  .lab .n { letter-spacing: 0; color: var(--c-tx-faint); }
  .conf, .stale { padding: 1px 6px; border-radius: var(--r-pill); font: 500 calc(10px * var(--ts-scale, 1)) / 1.3 var(--font-serif); letter-spacing: 0; text-transform: none; white-space: nowrap; }
  .conf { background: color-mix(in oklab, var(--flx-orange-600) 10%, transparent); color: var(--flx-orange-600); }
  .stale { background: color-mix(in oklab, var(--c-warning) 13%, transparent); color: var(--c-warning); }
  .prose { font-size: calc(13.5px * var(--ts-scale, 1)); line-height: 1.52; color: var(--c-tx); }
  .prose.small { font-size: var(--ts-sm); line-height: 1.5; color: var(--c-tx-2); }
  .part[data-note="means"] .prose { padding-left: 10px; border-left: 2px solid color-mix(in oklab, var(--flx-orange-600) 38%, transparent); }
  .part.fold .lab { margin-bottom: 0; }
  .part.fold .prose, .part.fold .clist { margin-top: 6px; }
  .facts { display: grid; grid-template-columns: minmax(0, max-content) minmax(0, 1fr); gap: 3px 14px; margin: 0; font-size: var(--ts-sm); }
  .facts dt { color: var(--c-tx-muted); overflow-wrap: anywhere; }
  .facts dd { margin: 0; color: var(--c-tx); overflow-wrap: anywhere; }
  .link { padding: 0; border: 0; background: none; color: var(--pane-c); font: inherit; letter-spacing: 0; text-transform: none; text-decoration: underline; text-decoration-color: color-mix(in oklab, var(--pane-c) 40%, transparent); text-underline-offset: 2px; cursor: var(--cursor-cross-hover); }
  .lab .link { font: var(--ts-xs) var(--font-serif); }
  .link:hover { text-decoration-color: var(--pane-c); }
  .tlist { display: grid; gap: 9px; align-content: start; min-width: 0; }
  .tlist.all { padding: 10px 10px 16px; }
  .tlist .one { padding: 10px 11px 8px; border: 1px solid var(--pane-c); border-radius: var(--r-2); background: #fffefa; box-shadow: inset 2px 0 0 var(--pane-c); min-width: 0; }
  .add { justify-self: start; }

  /* ---- a row for a plot: in a section, on the page, in review ---- */
  .clist { display: grid; gap: 1px; margin: 0 -7px; }
  .crow { display: grid; grid-template-columns: 8px minmax(0, 1fr) auto; align-items: start; gap: 8px; width: 100%; padding: 6px 7px; border: 0; border-radius: var(--r-1); background: none; text-align: left; font: inherit; color: inherit; cursor: var(--cursor-cross-hover); transition: background 70ms linear; }
  .crow:hover { background: var(--mk-tint); }
  .crow.on { background: var(--mk-tint); box-shadow: inset 2px 0 0 var(--pane-c); }
  .crow .dot { width: 7px; height: 7px; margin-top: calc(5px * var(--ts-scale, 1)); border-radius: 50%; background: var(--c-line-strong); }
  .crow .dot[data-status="holds"] { background: var(--flx-olive-600); }
  .crow .dot[data-status="tentative"] { background: var(--flx-yellow-600); }
  .crow .dot[data-status="null"] { background: var(--flx-purple-600); }
  .crow .ct { display: grid; gap: 1px; min-width: 0; }
  .crow .t { font-weight: 600; color: var(--c-tx-hi); line-height: 1.32; }
  .crow .r { color: var(--c-tx-muted); font-size: var(--ts-xs); line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .crow .ms { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }

  /* ---- a unit picked in a plot ---- */
  .unit { margin: 0; padding: 11px 15px 13px; border-bottom: 1px solid var(--c-line-strong); background: color-mix(in oklab, var(--flx-cyan-600) 5%, var(--flx-paper)); box-shadow: inset 3px 0 0 var(--flx-cyan-600); min-width: 0; }
  .unit.pinned { background: color-mix(in oklab, var(--flx-cyan-600) 2.5%, var(--flx-paper)); box-shadow: inset 3px 0 0 color-mix(in oklab, var(--flx-cyan-600) 45%, transparent); }
  .uhead { display: flex; align-items: center; gap: 4px; min-height: 22px; margin-bottom: 3px; }
  .uhead .mk-eyebrow { color: var(--flx-cyan-600); }
  .uname { font: 600 calc(15px * var(--ts-scale, 1)) / 1.3 var(--font-serif); color: var(--c-tx-hi); margin-bottom: 6px; }
  .unit .prose { margin-bottom: 7px; }
  .ulab { margin: 10px 0 3px; }
  .uimg { display: block; width: 100%; height: auto; margin-top: 6px; border: 1px solid var(--c-line-strong); border-radius: var(--r-1); background: #fffef8; }
  .ulab + .uimg { margin-top: 0; }
  /* The unit's plots are on their way: room held for them, nothing moving. */
  .uwait { height: 120px; margin-top: 8px; border: 1px dashed var(--c-line-strong); border-radius: var(--r-1); }
  /* Many picked at once (a live number): a short list that scrolls, so what the plot says stays in sight below it. */
  .ulist { display: grid; gap: 1px; margin: 0 -7px; max-height: 196px; overflow-y: auto; scrollbar-width: thin; }
  .urow { display: grid; gap: 1px; padding: 5px 7px; border: 0; border-radius: var(--r-1); background: none; text-align: left; font: inherit; color: inherit; cursor: var(--cursor-cross-hover); }
  .urow:hover { background: color-mix(in oklab, var(--flx-cyan-600) 10%, transparent); }
  .urow .t { font-weight: 600; color: var(--c-tx-hi); }
  .urow .f { color: var(--c-tx-muted); font-size: var(--ts-xs); }
  .ulist .mk-meta { margin: 4px 7px 0; }

  /* ---- review ---- */
  .tally { display: grid; gap: 7px; }
  .tally p { margin: 0; line-height: 1.5; }
  .tally b { color: var(--c-tx-hi); font-weight: 600; }
  .bar { display: flex; gap: 2px; height: 6px; border-radius: 3px; overflow: hidden; }
  .bar i { flex: 1 1 0; min-width: 3px; background: var(--c-line-strong); }
  .bar i[data-v="accept"] { background: var(--flx-olive-600); }
  .bar i[data-v="doubt"] { background: var(--flx-yellow-600); }
  .bar i[data-v="follow"] { background: var(--flx-blue-600); }
  .switch { justify-self: start; display: inline-flex; align-items: center; gap: 8px; margin: 12px 0 0; padding: 3px 6px 3px 3px; border: 0; border-radius: var(--r-1); background: none; color: var(--c-tx-2); font: var(--ts-sm) var(--font-serif); cursor: var(--cursor-cross-hover); }
  .switch:hover { background: var(--mk-tint); color: var(--c-tx-hi); }
  .track { position: relative; width: 26px; height: 15px; border-radius: 8px; background: var(--c-line-strong); transition: background 70ms linear; }
  .track i { position: absolute; left: 2px; top: 2px; width: 11px; height: 11px; border-radius: 50%; background: var(--flx-paper); transition: transform 80ms linear; }
  .switch[aria-checked="true"] .track { background: var(--pane-c); }
  .switch[aria-checked="true"] .track i { transform: translateX(11px); }
</style>
