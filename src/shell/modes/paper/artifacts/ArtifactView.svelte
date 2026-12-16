<script lang="ts">
  // One artifact in Paper's centre card: a strip that says what the page is and holds its few
  // keys, and under it the page itself in a frame of its own origin and its own process. Nothing
  // of the page runs in Flux; what the app knows of it (where the reader is, the outline, the
  // selected words) arrives as messages and is parsed as untrusted data (frameProtocol.ts).
  import { onDestroy, tick, untrack } from "svelte";
  import { fileBridge, joinPath } from "../../../../lib/project/types";
  import { artifactChange } from "../../../../lib/artifacts/artifactStore";
  import { changeTouches, pageRef } from "../../../../lib/artifacts/tree";
  import { parseFrameMessage, appChord, marginKey, relOfFramePath, type FrameRect, type OutlineEntry } from "../../../../lib/artifacts/frameProtocol";
  import { NO_CARDS, NO_REVIEW, answersOf, cardTarget, judgeFresh, onWhatItSays, parseSeen, reviewOf, sectionOf, standingVerdict, withSeen, stepCard, threadCards, verdictText, type CardReview, type Fresh, type PageCards, type PlotImage, type Seen, type Subject, type UnitSelection, type Verdict } from "../../../../lib/artifacts/cards";
  import { artifactThreads, commentTarget, linkedPage, markRect, pageAnchors, anchorOf, threadPlace, type ArtifactTarget, type ArtifactThread } from "../../../../lib/artifacts/comments";
  import { inboxItems, initInboxStore, refreshInbox, changeInboxItem } from "../../../inbox/inboxStore";
  import { requestInbox } from "../../../inbox/inboxState";
  import { addAnnotation, addResolvedNote, rememberRoute } from "../../../agent/annotationStore";
  import { describeRoute, type Route } from "../../../../lib/project/annotations";
  import type { FeedbackSnapshot } from "../../../../lib/project/annotationCapture";
  import { buildContextStamp } from "../../../../lib/bridge/contextStamp";
  import { settings } from "../../../../lib/settings";
  import { pushToast, errMsg } from "../../../../lib/toast";
  import FluxAiMark from "../../../agent/FluxAiMark.svelte";
  import ArtifactCard from "./ArtifactCard.svelte";
  import ArtifactThreadView from "./ArtifactThreadView.svelte";
  import ArtifactCommentsRail from "./ArtifactCommentsRail.svelte";
  import ArtifactMargin, { type MarginDraft, type MarginTab, type UnitPin } from "./ArtifactMargin.svelte";
  import ArtifactTray, { type TrayItem } from "./ArtifactTray.svelte";
  import type { Artifact, ArtifactRoot } from "../../../../lib/artifacts/types";
  import { boundsOf, registerTargetResolver } from "../../../../lib/bridge/targetResolvers";
  import { describeTarget, type TargetRef } from "../../../../lib/project/targets";

  export interface ArtifactPlace {
    /** The page, below the artifact's root. */
    page: string;
    /** The page's own address tail: where in it the reader is (`#n=3`). */
    view: string;
    title: string;
    scrollY: number;
    /** Index into the outline of the heading the reader is at, or -1. */
    heading: number;
    selection: string;
  }

  let {
    artifact,
    root,
    projectRoot,
    start,
    focused = true,
    onPlace,
    onOutline,
    onFocus,
    onClose,
    onNetwork,
  }: {
    artifact: Artifact;
    root: ArtifactRoot;
    projectRoot: string;
    /** Where to open: the page and view the reader left, or the one a link asked for. `n` re-asks. */
    start: { page?: string; view?: string; scrollY?: number; n: number };
    focused?: boolean;
    onPlace?: (place: ArtifactPlace) => void;
    onOutline?: (items: OutlineEntry[]) => void;
    onFocus?: () => void;
    onClose: () => void;
    /** The reader allowed or withdrew the network for this artifact's folder. */
    onNetwork?: (allow: boolean) => void;
  } = $props();

  const encRel = (rel: string) => rel.split("/").map(encodeURIComponent).join("/");
  /** The root's address, ending in "/": every page's URL is this plus its path below the root. */
  const rootUrl = $derived((artifact.pages[0]?.url ?? "").slice(0, (artifact.pages[0]?.url ?? "").length - encRel(artifact.pages[0]?.rel ?? "").length));
  const urlOf = (page: string) => artifact.pages.find((p) => p.rel === page)?.url ?? rootUrl + encRel(page);

  let viewEl = $state<HTMLDivElement | undefined>(undefined);
  // Frames. A page is loaded into a NEW frame every time (assigning the same address to a frame
  // only moves within the page). The reader sees `shownKey`. A reload loads its frame UNDER the
  // one on screen and takes its place once the page has answered and scrolled to where the
  // reader was, so a page an agent keeps rewriting does not blink or jump.
  interface Frame { key: number; src: string }
  let frames = $state<Frame[]>([]);
  let shownKey = $state(0);
  let nextKey = 0;
  const frameEls = new Map<number, HTMLIFrameElement>();
  const track = (el: HTMLIFrameElement, key: number) => { frameEls.set(key, el); return { destroy() { frameEls.delete(key); } }; };
  const shownFrame = () => frameEls.get(shownKey);
  interface Incoming { key: number; y: number; ready: boolean; cap: ReturnType<typeof setTimeout>; settle?: ReturnType<typeof setTimeout>; page?: string; view?: string; title?: string; scrollY?: number; heading?: number; outline?: OutlineEntry[]; cards?: PageCards; blocked: { count: number; first: string } }
  let incoming: Incoming | null = null;
  let place = $state<ArtifactPlace>({ page: "", view: "", title: "", scrollY: 0, heading: -1, selection: "" });
  let outline = $state<OutlineEntry[]>([]);
  let answered = $state(false);
  let restoreY = 0;
  let live = $state(true);
  let stale = $state(false);
  let pulse = $state(false);
  let blocked = $state<{ count: number; first: string }>({ count: 0, first: "" });
  let shielded = $state(false);
  let pulseTimer: ReturnType<typeof setTimeout> | undefined;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  function dropIncoming() {
    if (!incoming) return;
    clearTimeout(incoming.cap);
    clearTimeout(incoming.settle);
    incoming = null;
  }
  /** Go to a page: nothing of the old one is worth keeping on screen. */
  function load(page: string, view: string, scrollY = 0) {
    dropIncoming();
    card = null; draft = null; selection = null; picking = false; found = new Map(); asked = "";
    resetCards();
    restoreY = scrollY;
    answered = false;
    blocked = { count: 0, first: "" };
    stale = false;
    outline = [];
    place = { page, view, title: "", scrollY, heading: -1, selection: "" };
    const key = ++nextKey;
    frames = [{ key, src: urlOf(page) + view }];
    shownKey = key;
  }
  /** Read the page again from disk, and come back to the same place in it (on `view`, when one is asked for). */
  export function reload(view: string = place.view) {
    const page = place.page || artifact.entry;
    const shown = frames.find((f) => f.key === shownKey);
    if (!answered || !shown) return load(page, view, place.scrollY);
    dropIncoming();
    stale = false;
    const key = ++nextKey;
    // However the new page behaves, the reader gets it within four seconds.
    incoming = { key, y: place.scrollY, ready: false, cap: setTimeout(() => swap(key), 4000), blocked: { count: 0, first: "" } };
    frames = [shown, { key, src: urlOf(page) + view }];
  }
  /** Take the artifact to a page and a view of it: another page loads; another view of this one swaps in. */
  function go(page: string, view: string) {
    closeCard();
    if (page !== place.page || !answered) load(page, view);
    else if (view !== place.view) goView(view);
  }
  /** Another view of the page on screen: the page's kit takes it at once; a page without one is loaded on it. */
  function goView(view: string) {
    if (pageCards.kit && /^[#?]/.test(view)) kit({ type: "view", view });
    else reload(view);
  }
  /** The reloaded page takes the place of the one on screen. */
  function swap(key: number) {
    const next = incoming;
    if (!next || next.key !== key) return;
    const hadKeyboard = document.activeElement === shownFrame();
    dropIncoming();
    shownKey = key;
    frames = frames.filter((f) => f.key === key);
    blocked = next.blocked;
    outline = next.outline ?? [];
    usedInLoad = false; // what the reader did in the page this one replaces is not why this one differs
    if (next.cards) takeCards(next.cards); else if (pageCards.cards.length) takeCards(NO_CARDS);
    inCard = new Map(); units = null; unitImages = []; scrollCard = "";
    movedAt = 0; // a new document has carried out none of the app's moves: nothing it says is stale
    place = { page: next.page ?? place.page, view: next.view ?? place.view, title: next.title ?? place.title, scrollY: next.scrollY ?? next.y, heading: next.heading ?? -1, selection: "" };
    onOutline?.(outline);
    onPlace?.(place);
    // A new copy of the page: nothing is selected in it, and it has not yet said where the comments are.
    selection = null; picking = false; found = new Map();
    if (card) { revealing = card.id; card = null; }
    if (hadKeyboard) queueMicrotask(() => shownFrame()?.focus());
  }
  export function jump(index: number) {
    shownFrame()?.contentWindow?.postMessage({ fluxArtifact: 1, type: "jump", index }, "*");
  }
  export function focusFrame() {
    shownFrame()?.focus();
  }

  // A start (first mount, or a link into this artifact) loads; the page's own reports never do.
  let seenStart = -1;
  $effect(() => {
    const s = start;
    if (s.n === seenStart) return;
    seenStart = s.n;
    untrack(() => load(s.page && (artifact.kind === "folder" || s.page === artifact.entry) ? s.page : artifact.entry, s.view ?? "", s.scrollY ?? 0));
  });

  // The frame gets an origin of its own in the app. In the dev fixture a page is same-site with
  // the app, so there it is sandboxed into an opaque origin instead.
  const ownOrigin = $derived.by(() => {
    try { return new URL(rootUrl, location.href).origin !== location.origin; } catch { return false; }
  });
  const sandbox = $derived(`allow-scripts allow-forms allow-downloads allow-pointer-lock${ownOrigin ? " allow-same-origin" : ""}`);

  /** What the page being reloaded says while it is still under the one on screen. */
  function onIncoming(m: NonNullable<ReturnType<typeof parseFrameMessage>>, next: Incoming, frame: HTMLIFrameElement) {
    if (m.type === "ready" || m.type === "state") {
      next.page = relOfFramePath(rootUrl, m.path, location.href) ?? next.page;
      next.view = m.view;
      next.title = m.title;
      if (m.type === "ready") {
        next.ready = true;
        if (next.y > 0) frame.contentWindow?.postMessage({ fluxArtifact: 1, type: "scroll", y: next.y }, "*");
        // A page still filling itself in may not be tall enough yet: wait for it, but not long.
        clearTimeout(next.settle);
        next.settle = setTimeout(() => swap(next.key), next.y > 0 ? 1500 : 60);
        return;
      }
      next.scrollY = m.scrollY;
      next.heading = m.heading;
      if (next.ready && next.y > 0 && Math.abs(m.scrollY - next.y) <= 2) { clearTimeout(next.settle); next.settle = setTimeout(() => swap(next.key), 40); }
    } else if (m.type === "outline") next.outline = m.items;
    else if (m.type === "cards") next.cards = m.cards;
    else if (m.type === "blocked") next.blocked = { count: next.blocked.count + 1, first: next.blocked.first || blockedHost(m.uri) };
  }
  const blockedHost = (uri: string) => { try { return new URL(uri).host || uri; } catch { return uri; /* a scheme only ("data", "eval"): say that */ } };

  function onMessage(e: MessageEvent) {
    const frameEl = shownFrame();
    const under = incoming ? frameEls.get(incoming.key) : undefined;
    if (incoming && under && e.source === under.contentWindow) {
      const m = parseFrameMessage(e.data);
      if (m) onIncoming(m, incoming, under);
      return;
    }
    if (!frameEl || e.source !== frameEl.contentWindow) return;
    const m = parseFrameMessage(e.data);
    if (!m) return;
    if (m.type === "ready" || m.type === "state") {
      const page = relOfFramePath(rootUrl, m.path, location.href) ?? place.page;
      const next: ArtifactPlace = { ...place, page, view: m.view, title: m.title };
      if (m.type === "state") { next.scrollY = m.scrollY; next.heading = m.heading; }
      if (m.type === "ready") {
        answered = true;
        if (page !== place.page) { next.selection = ""; next.heading = -1; }
        if (restoreY > 0) frameEl.contentWindow?.postMessage({ fluxArtifact: 1, type: "scroll", y: restoreY }, "*");
        restoreY = 0;
      }
      place = next;
      onPlace?.(next);
    } else if (m.type === "outline") {
      outline = m.items;
      onOutline?.(m.items);
    } else if (m.type === "selection") {
      place = { ...place, selection: m.text };
      selection = m.text && m.rect ? { text: m.text, rect: m.rect, prefix: m.prefix, suffix: m.suffix, heading: m.heading } : null;
      onPlace?.(place);
    } else if (m.type === "anchors") {
      found = new Map(m.items.map((a) => [a.id, a.found]));
      inCard = new Map(m.items.flatMap((a) => (a.card ? [[a.id, a.card] as [string, string]] : [])));
      // A comment the reader asked to be shown: now that the page has found it, go to it.
      if (revealing && found.get(revealing)) post({ type: "active", id: revealing, reveal: true });
    } else if (m.type === "anchor") {
      onAnchor(m.id, m.how, m.rect);
    } else if (m.type === "pick") {
      picking = false;
      if (!m.cancel) void beginDraft(commentTarget(base(), { selector: m.selector, tag: m.tag, plot: m.plot, label: m.label, text: m.text, heading: m.heading, point: m.point }), m.rect);
    } else if (m.type === "key") {
      // The page has the keyboard, and the app's chords still work: the frame hands them over.
      // (A page cannot hold a key down faster than a person: more than that is not a person.)
      const now = performance.now();
      chordTimes = chordTimes.filter((t) => now - t < 1000);
      if (chordTimes.length >= 24) return;
      chordTimes.push(now);
      if (commentChord(m)) return startComment();
      if (marginKey(m)) { if (!m.repeat) onMarginKey(marginKey(m)); return; }
      if (appChord(m)) frameEl.dispatchEvent(new KeyboardEvent("keydown", { key: m.key, code: m.code, ctrlKey: m.ctrlKey, metaKey: m.metaKey, altKey: m.altKey, shiftKey: m.shiftKey, repeat: m.repeat, bubbles: true, cancelable: true }));
    } else if (m.type === "pointer") {
      onFocus?.();
      // A press in the page is a press outside every menu and card of the app.
      frameEl.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      // …and outside an open comment card, unless the press is on that comment's own mark (the
      // page says so a moment later).
      if (card?.pinned) closeSoon(160);
    } else if (m.type === "open") {
      // A page may ask for a link to open in the browser; whether it does is the reader's call
      // unless they already let this folder onto the network. (A page is a program: it could
      // ask without anyone having clicked anything.)
      if (root.network) void fileBridge()?.openExternal?.(m.url);
      else { asked = m.url; clearTimeout(askedTimer); askedTimer = setTimeout(() => (asked = ""), 15000); }
    } else if (m.type === "blocked") {
      blocked = { count: blocked.count + 1, first: blocked.first || blockedHost(m.uri) };
    } else if (m.type === "cards") {
      takeCards(m.cards, m.acted, m.loading);
    } else if (m.type === "focus") {
      onCardFocus(m.id, m.how, m.after);
    } else if (m.type === "units") {
      units = m.units.items.length ? m.units : null;
      unitImages = [];
      // Pointing at something is asking about it: the margin shows it.
      if (units) { openMargin("reading"); if (units.card && !marginDraft && subject.kind !== "card") subject = { kind: "card", id: units.card }; }
    } else if (m.type === "panels") {
      if (units && units.seq === m.seq && units.items.length === 1 && units.items[0].id === m.id) unitImages = m.images;
    } else if (m.type === "ask") {
      const id = m.card || (subject.kind === "card" ? subject.id : scrollCard);
      if (id) void beginCardDraft(id, { seed: m.text });
    } else if (m.type === "snapshot") {
      onSnapshot(m.id, m.images);
    } else if (m.type === "compact") {
      compact = m.on;
      saveLocal(compactKey, m.on ? "1" : "0");
    } else if (m.type === "rect") {
      const wait = rectWaits.get(m.id);
      if (wait) { rectWaits.delete(m.id); wait(m.rect); }
    } else if (m.type === "viewed") {
      if (!m.ok) reload(m.view);
    }
  }

  // ---- comments on the page ------------------------------------------------------------------
  // A comment is an Inbox item whose target is this page (lib/artifacts/comments.ts): the Inbox
  // store is the one source, so an agent's claim, answer or resolve shows here the moment the
  // ledger changes. The page finds each comment's passage or element and draws it; the cards and
  // the rail are the app's.
  let stageEl = $state<HTMLDivElement | undefined>(undefined);
  let selection = $state<{ text: string; rect: FrameRect; prefix?: string; suffix?: string; heading?: string } | null>(null);
  let found = $state<Map<string, boolean>>(new Map());
  let card = $state<{ id: string; rect: FrameRect; pinned: boolean } | null>(null);
  let draft = $state<{ target: ArtifactTarget; rect: FrameRect; png: Uint8Array | null; snapshot: FeedbackSnapshot | null } | null>(null);
  /** A comment (or a verdict with words) being written on a card, in the reading margin. */
  let marginDraft = $state<(MarginDraft & { png: Uint8Array | null; snapshot: FeedbackSnapshot | null }) | null>(null);
  let picking = $state(false);
  let busy = $state(false);
  let revealing = "";
  let asked = $state("");
  let askedTimer: ReturnType<typeof setTimeout> | undefined;
  let chordTimes: number[] = [];
  const RAIL_KEY = "flux.paper.artifactComments";
  let railOpen = $state((() => { try { return localStorage.getItem(RAIL_KEY) === "1"; } catch { return false; } })());
  const DRAFT = "draft";
  // The Inbox store refreshes itself whenever the ledger changes; nothing here polls it. (Holding
  // it as the open Inbox does would re-read every comment of the project every five seconds for
  // as long as a page is on screen.)
  initInboxStore();
  void refreshInbox();
  const threads = $derived(artifactThreads($inboxItems, artifact));
  const openCount = $derived(threads.filter((t) => !t.resolved).length);
  const cardThread = $derived(card ? threads.find((t) => t.id === card!.id) ?? null : null);
  const post = (message: Record<string, unknown>) => shownFrame()?.contentWindow?.postMessage({ fluxArtifact: 1, ...message }, "*");
  const base = () => ({ path: pageRef(artifact, place.page || artifact.entry), view: place.view, title: place.title || artifact.title });

  // What the page should mark: the open comments of the page on screen, and the one being written.
  const draftTarget = $derived(draft?.target ?? marginDraft?.target ?? null);
  const anchors = $derived([...pageAnchors(threads, place.page), ...(draftTarget ? [anchorOf({ id: DRAFT, target: draftTarget })].flatMap((a) => a ?? []) : [])]);
  $effect(() => {
    const items = anchors, color = $settings.paperCommentColor;
    void shownKey;
    if (!answered) return;
    untrack(() => post({ type: "anchors", items, color }));
  });

  export function toggleComments() {
    if (standard) return toggleMargin("comments");
    railOpen = !railOpen;
    try { localStorage.setItem(RAIL_KEY, railOpen ? "1" : "0"); } catch { /* private mode */ }
  }
  /** Alt+R: the reading margin (what the plot you are at shows and means). */
  export function toggleReading() {
    if (standard) return toggleMargin("reading");
    pushToast("info", "This page has no reading notes", { detail: "Pages built to the Flux Artifact Standard carry, for every plot, what it shows and what its author thinks it means. See Help → Artifacts." });
  }
  /** Start a comment on the words selected in the page (the bubble's button, or Ctrl+Alt+M). */
  export function startComment() {
    const sel = selection;
    if (!sel || draft) { if (!draft) pushToast("info", "Select words in the page to comment on them", { detail: "For a plot or a figure, use the comment key in the strip and click it." }); return; }
    void beginDraft(commentTarget(base(), { quote: sel.text, prefix: sel.prefix, suffix: sel.suffix, heading: sel.heading }), sel.rect);
  }
  export function togglePick() {
    picking = !picking;
    if (picking) { closeCard(); shownFrame()?.focus(); }
    post({ type: "pick", on: picking });
  }
  /** The picture a comment carries: the page as it is when the comment is begun, its subject boxed. */
  async function picture(target: ArtifactTarget, rect: FrameRect): Promise<{ png: Uint8Array | null; snapshot: FeedbackSnapshot | null }> {
    const fb = fileBridge(), stage = stageEl;
    if (!fb?.captureWindow || !stage) return { png: null, snapshot: null };
    try {
      const box = stage.getBoundingClientRect();
      // Two frames: the bubble that was clicked is gone from the window before it is pictured.
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const shot = await fb.captureWindow({ x: box.left, y: box.top, width: box.width, height: box.height });
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(shot.png)], { type: "image/png" }));
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return { png: null, snapshot: null };
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const mark = markRect(rect, { x: box.left, y: box.top }, { w: box.width, h: box.height });
      if (mark) {
        const k = canvas.width / box.width;
        const x = (mark.x - box.left) * k - 4, y = (mark.y - box.top) * k - 4, w = mark.w * k + 8, h = mark.h * k + 8;
        for (const [color, width] of [["rgba(255,255,255,0.92)", 5], ["#ff2bd6", 2.5]] as const) {
          ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.roundRect(x, y, w, h, 5); ctx.stroke();
        }
      }
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) return { png: null, snapshot: null };
      const window_ = { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 };
      const crop = { x: Math.round(box.left), y: Math.round(box.top), w: Math.round(box.width), h: Math.round(box.height) };
      return { png: new Uint8Array(await blob.arrayBuffer()), snapshot: { image: null, rect: crop, window: window_, marks: mark ? [{ kind: "box", n: 1, points: [[mark.x, mark.y], [mark.x + mark.w, mark.y + mark.h]], targets: [target] }] : [] } };
    } catch { return { png: null, snapshot: null }; }
  }
  async function beginDraft(target: ArtifactTarget, rect: FrameRect) {
    if (draft || busy) return;
    busy = true;
    closeCard();
    selection = null;
    const key = shownKey;
    const shot = await picture(target, rect);
    busy = false;
    if (key !== shownKey) return; // the page was replaced while it was being pictured
    draft = { target, rect, ...shot };
    post({ type: "unselect" });
  }
  function contextOf(target: ArtifactTarget, snapshot: FeedbackSnapshot | null = null) {
    const context = buildContextStamp({ targets: [target] });
    context.surface = "paper";
    delete context.doc;
    context.artifact = { path: target.path, view: target.view ?? "", title: target.title ?? artifact.title, ...(target.heading ? { heading: target.heading } : {}), ...(target.quote ? { quote: target.quote } : {}) };
    context.snapshot = snapshot;
    return context;
  }
  async function sendDraft(text: string, route: Route) {
    const d = draft;
    if (!d || !text.trim()) return;
    draft = null;
    try {
      // Plain copies: what is saved goes through structuredClone, which refuses a reactive proxy.
      const target = $state.snapshot(d.target) as ArtifactTarget, snapshot = $state.snapshot(d.snapshot) as FeedbackSnapshot | null;
      const context = contextOf(target, snapshot);
      await addAnnotation(text, context, $state.snapshot(route) as Route, { png: d.png });
      rememberRoute(route);
      const to = describeRoute(route);
      pushToast("success", typeof route === "object" && "background" in route ? `${to.replace(/^New /, "")} is starting on it` : to === "Inbox" ? "Comment added to the Inbox" : `Comment sent to ${to}`, { action: { label: "Open", run: () => requestInbox() } });
    } catch (e) {
      draft = d;
      pushToast("error", "The comment was not saved", { detail: errMsg(e) });
    }
  }
  function act(thread: ArtifactThread, action: "reply" | "resolve" | "reopen" | "withdraw" | "archive", text = "") {
    void changeInboxItem(thread.item, action, text).catch((e) => pushToast("error", "That did not go through", { detail: errMsg(e) }));
    if (action === "withdraw" || action === "archive") closeCard();
  }
  // A comment's card: it opens when the pointer rests on the comment's mark, stays while the
  // pointer is on the mark or in the card, and stays put once it is clicked or worked in.
  let cardHover = false;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  function closeCard() {
    clearTimeout(closeTimer);
    if (!card) return;
    card = null;
    revealing = "";
    post({ type: "active", id: "" });
  }
  function closeSoon(ms = 240) {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => { if (!cardHover || !card?.pinned) closeCard(); }, ms);
  }
  function onAnchor(id: string, how: "hover" | "click" | "move" | "leave", rect?: FrameRect) {
    if (how === "leave") { if (card && !card.pinned && !cardHover) closeSoon(); return; }
    if (!rect) return;
    if (id === DRAFT) { if (draft && how === "move") draft = { ...draft, rect }; return; }
    if (how === "move") {
      if (card?.id === id) card = { ...card, rect };
      else if (revealing === id) { revealing = ""; card = { id, rect, pinned: true }; }
      return;
    }
    if (draft || !threads.some((t) => t.id === id)) return;
    clearTimeout(closeTimer);
    if (how === "hover" && card?.pinned) return;
    card = { id, rect, pinned: how === "click" || (card?.id === id && card.pinned) };
    post({ type: "active", id });
  }
  /** Take the page to a comment: its page, then its view, then its passage, and open its card there. */
  function show(thread: ArtifactThread) {
    closeCard();
    revealing = thread.id;
    if (thread.page !== place.page) load(thread.page, thread.view);
    else if (!found.get(thread.id) && thread.view !== place.view) reload(thread.view);
    else post({ type: "active", id: thread.id, reveal: true });
  }
  function outsidePress(e: MouseEvent) {
    const t = e.target;
    if (!(t instanceof Element) || t.closest(".artifact-card, .arail, .amargin, .tray, .sel-bubble") || t instanceof HTMLIFrameElement) return;
    if (card?.pinned) closeCard();
  }
  const bubbleAt = $derived.by(() => {
    const sel = selection, stage = stageEl;
    if (!sel || !stage || draft || picking || busy) return null;
    const box = stage.getBoundingClientRect();
    if (sel.rect.y + sel.rect.h < 0 || sel.rect.y > box.height) return null;
    const above = sel.rect.y > 44;
    return { x: Math.round(box.left + Math.min(box.width - 60, Math.max(60, sel.rect.x + sel.rect.w / 2))), y: Math.round(box.top + (above ? Math.max(0, sel.rect.y) - 8 : Math.min(box.height, sel.rect.y + sel.rect.h) + 8)), above };
  });
  const placeOf = (t: ArtifactThread) => threadPlace(t, place.page, place.view, found);
  /** Ctrl+Alt+M (and with Shift): Paper's "comment on the selection", here on the page's. */
  const commentChord = (e: { code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }) => e.code === "KeyM" && e.altKey && (e.ctrlKey || e.metaKey);
  const askedHost = $derived.by(() => { try { return new URL(asked).host || asked; } catch { return asked; } });

  // ---- a page built to the standard: cards, the reading margin, review, the tray ---------------------------
  // A page built to the standard (lib/artifacts/cards.ts) says what its cards are and what was
  // written about each. The margin reads the one the reader is at; the reader's verdicts and
  // comments are Inbox items on the card; what is new since they last looked is kept per page on
  // this machine. A plain artifact has none of this and keeps its comments rail.
  let pageCards = $state<PageCards>(NO_CARDS);
  const standard = $derived(pageCards.cards.length > 0);
  /** The cards as of the last moment the page stopped changing them: what "new since" compares. */
  let settled = $state<PageCards>(NO_CARDS);
  let cardsTimer: ReturnType<typeof setTimeout> | undefined;
  let inCard = $state<Map<string, string>>(new Map());
  let subject = $state<Subject>({ kind: "page" });
  /** The card the page says the reader is at. */
  let scrollCard = $state("");
  let follow = $state(true);
  let compact = $state(false);
  let units = $state<UnitSelection | null>(null);
  let unitImages = $state<PlotImage[]>([]);
  let pins = $state<UnitPin[]>([]);
  const readLocal = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
  const saveLocal = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };
  const MARGIN_KEY = "flux.paper.artifactMargin";
  const marginPref = (() => { try { return JSON.parse(readLocal(MARGIN_KEY) || "{}") as { open?: boolean; tab?: MarginTab; width?: number; tray?: number }; } catch { return {}; } })();
  // The margin is the point of such a page: it is open until the reader closes it.
  let marginOpen = $state(marginPref.open !== false);
  let tab = $state<MarginTab>(marginPref.tab === "comments" || marginPref.tab === "review" ? marginPref.tab : "reading");
  let marginWidth = $state(Math.min(640, Math.max(320, marginPref.width ?? 380)));
  let trayHeight = $state(Math.min(700, Math.max(150, marginPref.tray ?? 300)));
  const saveMargin = () => saveLocal(MARGIN_KEY, JSON.stringify({ open: marginOpen, tab, width: marginWidth, tray: trayHeight }));
  const pageKey = $derived(`${artifact.id}:${place.page || artifact.entry}`);
  const compactKey = $derived(`flux.artifact.compact:${artifact.id}`);
  const kit = (event: Record<string, unknown>) => post({ type: "kit", event });

  function resetCards() {
    clearTimeout(cardsTimer);
    pageCards = NO_CARDS; settled = NO_CARDS; inCard = new Map(); subject = { kind: "page" }; scrollCard = ""; movedAt = 0; usedInLoad = false; judgedLoad = -1; fresh = {};
    units = null; unitImages = []; pins = []; marginDraft = null; optimistic = {};
  }
  // Whether the reader has used the page since it loaded (the page says so with its cards): from
  // then on what a card says is their doing, not a rebuild (lib/artifacts/cards.ts judgeFresh).
  // It counts only once this load has been judged: a page that an agent rebuilt reloads under
  // the reader's hands, and a click or a key that lands while it is still filling in must not
  // turn the rebuild into "their doing" (every Changed mark would be lost, silently).
  let usedInLoad = false;
  /** The load (shownKey) whose cards have been judged at least once; -1: none yet. */
  let judgedLoad = -1;
  function takeCards(next: PageCards, acted = false, loading = false) {
    pageCards = next;
    if (acted && judgedLoad === shownKey) usedInLoad = true;
    // What the reader is reading may have gone from the page.
    if (subject.kind === "card" && !next.cards.some((c) => c.id === (subject as { id: string }).id)) subject = scrollCard && next.cards.some((c) => c.id === scrollCard) ? { kind: "card", id: scrollCard } : { kind: "page" };
    if (subject.kind === "section" && !next.sections.some((s) => s.id === (subject as { id: string }).id)) subject = { kind: "page" };
    // A page fills its cards in as its data arrives: "new" and "changed" are judged once it has stopped.
    // While its loading screen is up the page is not judged at all (but one that never takes it
    // down is, in the end).
    clearTimeout(cardsTimer);
    cardsTimer = setTimeout(() => { settled = pageCards; }, loading ? 8000 : 700);
  }
  function openMargin(to: MarginTab = tab) {
    if (marginOpen && tab === to) return;
    marginOpen = true; tab = to;
    saveMargin();
  }
  function toggleMargin(to: MarginTab) {
    if (marginOpen && tab === to) marginOpen = false; else { marginOpen = true; tab = to; }
    saveMargin();
  }
  const marginShown = $derived(standard && marginOpen);
  /** The card the reader is on: the margin's when it is reading one, else the one the page is at. */
  const currentCard = () => (marginShown && tab === "reading" && subject.kind === "card" ? subject.id : scrollCard);
  // The app's own moves of the page are numbered, and the page says which of them it had carried
  // out when it reports where the reader is. A scroll the page reported before it carried out the
  // latest move is about where the page WAS: it must not pull the margin back from what the
  // reader has just asked to read. A move the page never received (it was reloading) stops
  // counting after STALE_MS, so the margin cannot stop following for good.
  const STALE_MS = 4000;
  let moves = 0, movedAt = 0;
  const staleScroll = (after: number) => after < moves && performance.now() - movedAt < STALE_MS;
  function onCardFocus(id: string, how: "scroll" | "click" | "open", after = 0) {
    if (how === "scroll") scrollCard = id;
    if (how === "open") { openMargin("reading"); subject = { kind: "card", id }; return; }
    // A comment being written keeps the margin where it is.
    if (marginDraft || (how === "scroll" && (!follow || staleScroll(after)))) return;
    subject = id ? { kind: "card", id } : { kind: "page" };
  }
  /** Read this, and take the page to it. */
  function goSubject(next: Subject) {
    openMargin("reading");
    subject = next;
    if (next.kind === "section" && !pageCards.kit) return;
    const move = ++moves; movedAt = performance.now();
    if (next.kind === "card") post({ type: "kit", event: { type: "focus", id: next.id, reveal: true, flash: true }, move });
    else if (next.kind === "section") post({ type: "kit", event: { type: "view", view: `#${next.id}`, quiet: true }, move });
    else post({ type: "scroll", y: 0, quiet: true, move });
  }
  // The page marks the card the margin is reading.
  $effect(() => {
    const id = marginShown && tab === "reading" && subject.kind === "card" ? subject.id : "";
    void shownKey;
    if (!answered || !standard) return;
    untrack(() => kit({ type: "focus", id }));
  });
  // The margin's keys (j k a d f c r t n) work from inside the page while the margin is open.
  $effect(() => {
    const on = marginShown;
    void shownKey;
    if (!answered) return;
    untrack(() => post({ type: "keys", on }));
  });
  // Results only is the reader's choice for this artifact: a reloaded page comes back the same.
  $effect(() => {
    void shownKey;
    if (!answered || !standard) return;
    untrack(() => { const want = readLocal(compactKey) === "1"; if (want !== compact) { compact = want; kit({ type: "compact", on: want }); } });
  });
  function setCompact(on: boolean) {
    compact = on;
    saveLocal(compactKey, on ? "1" : "0");
    kit({ type: "compact", on });
  }

  // What the reader has seen of this page: each card as it was when they last looked at it.
  let seen = $state<Seen | null>(null);
  let fresh = $state<Fresh>({});
  let seenFor = "";
  let seenTimer: ReturnType<typeof setTimeout> | undefined;
  // The load in which this page was opened for the first time ever (-1: it has been seen before).
  let firstLoad = -1;
  const seenKey = (key: string) => `flux.artifact.seen:${key}`;
  $effect(() => {
    const key = pageKey, cards = settled;
    if (!cards.cards.length) return;
    untrack(() => {
      if (seenFor !== key) {
        seenFor = key;
        try { seen = parseSeen(JSON.parse(readLocal(seenKey(key)) || "null")); } catch { seen = null; }
        firstLoad = seen ? -1 : shownKey;
        fresh = {};
      }
      const judged = judgeFresh(cards, seen, fresh, firstLoad === shownKey ? "first-visit" : usedInLoad ? "used" : "loaded");
      fresh = judged.fresh;
      judgedLoad = shownKey;
      if (judged.seen) { seen = judged.seen; saveLocal(seenKey(key), JSON.stringify(judged.seen)); }
    });
  });
  function markSeen(ids: string[]) {
    // Before the page has been judged once there is no record to add to (a verdict given in the
    // first moment of a first visit must not become "the reader has seen only this card").
    if (!seen) return;
    if (ids.some((id) => fresh[id])) fresh = Object.fromEntries(Object.entries(fresh).filter(([id]) => !ids.includes(id)));
    const next = withSeen(seen, settled, ids);
    if (!next) return;
    seen = next;
    saveLocal(seenKey(pageKey), JSON.stringify(next));
  }
  const inCards = $derived(threadCards(threads, place.page, pageCards, inCard));
  // A verdict shows the moment its key is pressed; the ledger catches up a moment later.
  let optimistic = $state<Record<string, Verdict | "">>({});
  const ledgerReview = $derived(standard ? reviewOf(settled.cards.length ? settled : pageCards, threads, inCards, fresh) : NO_REVIEW);
  const review = $derived.by((): CardReview => {
    const pending = Object.entries(optimistic);
    if (!pending.length) return ledgerReview;
    const verdicts = { ...ledgerReview.verdicts };
    for (const [id, v] of pending) { if (v) verdicts[id] = v; else delete verdicts[id]; }
    return { ...ledgerReview, verdicts };
  });
  $effect(() => {
    const ledger = ledgerReview.verdicts;
    untrack(() => {
      const left = Object.fromEntries(Object.entries(optimistic).filter(([id, v]) => (ledger[id] ?? "") !== v));
      if (Object.keys(left).length !== Object.keys(optimistic).length) optimistic = left;
    });
  });
  const answers = $derived(answersOf(pageCards));
  const freshCount = $derived(Object.keys(review.fresh).length);
  // The page wears what the reader knows of each card: new, being worked on, their verdict.
  $effect(() => {
    const r = review;
    void shownKey;
    if (!answered || !standard) return;
    untrack(() => kit({ type: "review", fresh: r.fresh, working: r.working, verdicts: r.verdicts, threads: r.threads }));
  });
  // A card the reader has stayed on for a moment has been looked at.
  $effect(() => {
    const id = marginShown && tab === "reading" && subject.kind === "card" ? subject.id : scrollCard;
    const fresh = id && review.fresh[id];
    clearTimeout(seenTimer);
    if (fresh) seenTimer = setTimeout(() => markSeen([id]), 2200);
  });

  // ---- verdicts and comments on a card --------------------------------------------------------
  const rectWaits = new Map<string, (rect: FrameRect) => void>();
  /** Where a card is on screen, from the page; null when it does not say in time. */
  function cardRect(id: string): Promise<FrameRect | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => { rectWaits.delete(id); resolve(null); }, 300);
      rectWaits.set(id, (rect) => { clearTimeout(timer); resolve(rect); });
      post({ type: "where", id });
    });
  }
  const cardById = (id: string) => pageCards.cards.find((c) => c.id === id) ?? null;
  async function beginCardDraft(id: string, opts: { verdict?: Verdict; seed?: string } = {}) {
    const c = cardById(id);
    if (!c || draft || busy) return;
    closeCard();
    openMargin("reading");
    subject = { kind: "card", id };
    const target = cardTarget(base(), c, sectionOf(pageCards, c)?.title ?? "");
    // The composer is there at once; the picture of the page (the card boxed) joins it a moment later.
    marginDraft = { card: id, target, verdict: opts.verdict ?? null, seed: opts.seed ?? "", png: null, snapshot: null };
    const key = shownKey;
    const rect = await cardRect(id);
    if (!rect || key !== shownKey || marginDraft?.card !== id) return;
    const shot = await picture(target, rect);
    if (key === shownKey && marginDraft?.card === id) marginDraft = { ...marginDraft, ...shot };
  }
  /**
   * Take back what stands on what a card says now: an acceptance is withdrawn, a doubt or a
   * follow-up closed. A verdict on what it said before (another dataset, an earlier build) is not
   * this result's: it is left as it is.
   */
  function clearVerdicts(id: string) {
    const now = cardById(id);
    for (const t of threads) {
      if (inCards.get(t.id) !== id || (now && !onWhatItSays(t, now))) continue;
      const v = standingVerdict(t);
      // An acceptance is a resolved item, and the ledger does not withdraw what is resolved:
      // taking it back puts it away. A doubt or a follow-up that is taken back is settled.
      if (v) void changeInboxItem(t.item, v === "accept" ? "archive" : "resolve").catch((e) => pushToast("error", "That did not go through", { detail: errMsg(e) }));
    }
  }
  function setVerdict(id: string, verdict: Verdict) {
    const c = cardById(id);
    if (!c) return;
    const standing = review.verdicts[id];
    if (standing === verdict) { optimistic = { ...optimistic, [id]: "" }; clearVerdicts(id); return; }
    if (verdict !== "accept") { void beginCardDraft(id, { verdict }); return; }
    optimistic = { ...optimistic, [id]: "accept" };
    clearVerdicts(id);
    if (marginDraft?.card === id) marginDraft = null;
    markSeen([id]);
    const target = cardTarget(base(), c, sectionOf(pageCards, c)?.title ?? "");
    void addResolvedNote(verdictText("accept"), contextOf(target)).catch((e) => { optimistic = { ...optimistic, [id]: standing ?? "" }; pushToast("error", "The verdict was not saved", { detail: errMsg(e) }); });
  }
  /** The draft is done with: the keyboard goes back to the margin, so its keys go on working. */
  function closeMarginDraft() {
    marginDraft = null;
    void tick().then(() => { if (!viewEl?.contains(document.activeElement) || document.activeElement === document.body) viewEl?.querySelector<HTMLElement>(".amargin")?.focus({ preventScroll: true }); });
  }
  async function sendMarginDraft(text: string, route: Route) {
    const d = marginDraft;
    if (!d || (!text.trim() && !d.verdict)) return;
    closeMarginDraft();
    try {
      const target = $state.snapshot(d.target) as ArtifactTarget, snapshot = $state.snapshot(d.snapshot) as FeedbackSnapshot | null;
      if (d.verdict) { optimistic = { ...optimistic, [d.card]: d.verdict }; clearVerdicts(d.card); }
      await addAnnotation(d.verdict ? verdictText(d.verdict, text) : text, contextOf(target, snapshot), $state.snapshot(route) as Route, { png: d.png });
      rememberRoute(route);
      markSeen([d.card]);
      const to = describeRoute(route);
      pushToast("success", typeof route === "object" && "background" in route ? `${to.replace(/^New /, "")} is starting on it` : to === "Inbox" ? (d.verdict ? "Recorded, and added to the Inbox" : "Comment added to the Inbox") : `Sent to ${to}`, { action: { label: "Open", run: () => requestInbox() } });
    } catch (e) {
      marginDraft = d;
      if (d.verdict) optimistic = { ...optimistic, [d.card]: "" };
      pushToast("error", "It was not saved", { detail: errMsg(e) });
    }
  }
  /**
   * The margin's keys, by letter. Plain letters only: both ways in (`marginKey` for a key the
   * page hands over, `marginKeydown` for one pressed in the margin) refuse a key with any
   * modifier, so the app's chords on the same letters (Ask's, for one) are never taken:
   * verify-paper-artifact-standard-gui presses Ask's chord with the margin open.
   */
  const stepTo = (from: string, by: 1 | -1) => { const c = stepCard(pageCards, from, by); if (c) goSubject({ kind: "card", id: c.id }); };
  const MARGIN_KEYS: Record<string, { needsCard?: true; run: (id: string) => void }> = {
    j: { run: (id) => stepTo(id, 1) },
    k: { run: (id) => stepTo(id, -1) },
    n: { run: (id) => { const c = stepCard(pageCards, id, 1, (x) => !!review.fresh[x.id]); if (c) goSubject({ kind: "card", id: c.id }); else pushToast("info", "Nothing new since you last looked"); } },
    r: { run: () => setCompact(!compact) },
    a: { needsCard: true, run: (id) => setVerdict(id, "accept") },
    d: { needsCard: true, run: (id) => setVerdict(id, "doubt") },
    f: { needsCard: true, run: (id) => setVerdict(id, "follow") },
    c: { needsCard: true, run: (id) => void beginCardDraft(id) },
    t: { needsCard: true, run: (id) => toggleTray(id) },
  };
  function onMarginKey(key: string) {
    if (!marginShown) return;
    const id = currentCard(), bound = MARGIN_KEYS[key];
    if (bound && (id || !bound.needsCard)) bound.run(id);
  }
  /** The same keys with the keyboard in the margin itself (never while a field is being typed in). */
  function marginKeydown(e: KeyboardEvent) {
    const t = e.target;
    if (!standard || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || !/^[jkadfcrtn]$/.test(e.key)) return;
    if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    e.preventDefault();
    onMarginKey(e.key);
  }

  // ---- the tray ---------------------------------------------------------------------------------
  const trayKey = $derived(`flux.artifact.tray:${pageKey}`);
  let trayIds = $state<string[]>([]);
  let trayOpen = $state(false);
  let trayShots = $state<Record<string, { images: PlotImage[]; view: string; waiting: boolean }>>({});
  let trayFor = "";
  let sending = "";
  $effect(() => {
    const key = trayKey;
    untrack(() => {
      if (trayFor === key) return;
      trayFor = key;
      try { const v = JSON.parse(readLocal(key) || "[]"); trayIds = Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 12) : []; } catch { trayIds = []; }
      trayShots = {}; trayOpen = false;
    });
  });
  const trayItems = $derived<TrayItem[]>(trayIds.map((id) => {
    const c = pageCards.cards.find((x) => x.id === id), shot = trayShots[id];
    return { id, title: c?.title ?? id, result: c?.result ?? "", view: shot?.view ?? "", images: shot?.images ?? [], waiting: shot?.waiting ?? false, gone: !c && standard };
  }));
  function snap(id: string) {
    trayShots = { ...trayShots, [id]: { images: trayShots[id]?.images ?? [], view: place.view, waiting: true } };
    kit({ type: "snap", id });
  }
  function toggleTray(id: string) {
    if (trayIds.includes(id)) trayIds = trayIds.filter((x) => x !== id);
    else { trayIds = [...trayIds, id].slice(-12); trayOpen = true; snap(id); }
    saveLocal(trayKey, JSON.stringify(trayIds));
  }
  function openTray() {
    trayOpen = !trayOpen;
    if (trayOpen) for (const id of trayIds) if (!trayShots[id]?.images.length && cardById(id)) snap(id);
  }
  function onSnapshot(id: string, images: PlotImage[]) {
    if (sending === id) { sending = ""; void savePlots(id, images); return; }
    if (trayIds.includes(id)) trayShots = { ...trayShots, [id]: { images, view: trayShots[id]?.view ?? place.view, waiting: false } };
  }
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "artifact";
  /** A plot of the page, kept as a plot of the project: SVG where the page can draw one. */
  async function savePlots(id: string, images: PlotImage[]) {
    const fb = fileBridge();
    if (!fb || !images.length) { pushToast("error", "This plot gave no picture to save"); return; }
    try {
      const rel = `plots/artifacts/${slug(artifact.title)}`;
      await fb.mkdir(joinPath(projectRoot, rel));
      const names: string[] = [];
      for (const [i, im] of images.entries()) {
        const svg = im.src.startsWith("data:image/svg+xml");
        const bytes = Uint8Array.from(atob(im.src.slice(im.src.indexOf(",") + 1)), (ch) => ch.charCodeAt(0));
        const name = `${slug(id)}${images.length > 1 ? `-${i + 1}` : ""}.${svg ? "svg" : "png"}`;
        await fb.writeFile(joinPath(projectRoot, `${rel}/${name}`), bytes);
        names.push(name);
      }
      pushToast("success", names.length === 1 ? "Saved to the project's plots" : `Saved ${names.length} plots to the project`, { detail: `${rel}/${names[0]}${names.length > 1 ? " …" : ""}. Figure's plot list has ${names.length === 1 ? "it" : "them"}.` });
    } catch (e) { pushToast("error", "The plot was not saved", { detail: errMsg(e) }); }
  }
  function sendToPlots(item: TrayItem) {
    sending = item.id;
    kit({ type: "snap", id: item.id, format: "svg" });
    setTimeout(() => { if (sending === item.id) { sending = ""; void savePlots(item.id, item.images); } }, 2500);
  }
  function askTogether() {
    const list = trayItems.filter((t) => !t.gone);
    if (list.length < 2) return;
    void beginCardDraft(list[0].id, { seed: `Read these plots together: ${list.map((t) => `“${t.title}” (#${t.id})`).join(", ")}. What do they say taken together, and where do they disagree?` });
  }
  /** The strip's "N new": one new plot is gone to at once; several are listed (Review). */
  function showFresh() {
    const fresh = settled.cards.filter((c) => review.fresh[c.id]);
    if (fresh.length === 1) goSubject({ kind: "card", id: fresh[0].id });
    else openMargin("review");
  }
  /** A live number in a note: `unit:u01,u02` selects those in every plot; `card:c-gain` goes to that plot. */
  function onRef(ref: string, how: "pick" | "enter" | "leave") {
    const at = ref.indexOf(":"), kind = ref.slice(0, at), ids = ref.slice(at + 1).split(",").map((s) => s.trim()).filter(Boolean).slice(0, 400);
    if (at < 1 || !ids.length) return;
    if (kind === "card") { if (how === "pick" && cardById(ids[0])) goSubject({ kind: "card", id: ids[0] }); return; }
    if (how === "pick") kit({ type: "select", kind, ids, silent: false });
    else kit({ type: "hover", kind, ids: how === "enter" ? ids : [] });
  }
  function pinUnit() {
    const u = units;
    if (!u || u.items.length !== 1 || pins.length >= 3 || pins.some((p) => p.kind === u.kind && p.info.id === u.items[0].id)) return;
    pins = [...pins, { kind: u.kind, noun: u.noun, info: u.items[0], images: unitImages }];
  }

  // Files of this artifact changed on disk: read the page again once the writing has stopped.
  let seenChange = -1;
  $effect(() => {
    const change = $artifactChange;
    if (!change || change.n === seenChange) return;
    seenChange = change.n;
    if (!changeTouches(artifact, change.paths)) return;
    untrack(() => {
      if (!live) { stale = true; return; }
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        reload();
        pulse = true;
        clearTimeout(pulseTimer);
        pulseTimer = setTimeout(() => (pulse = false), 1400);
      }, 500);
    });
  });

  // While the pointer drags something of the app's (a panel edge), the frame must not swallow it.
  function shield(e: PointerEvent) {
    if (e.target instanceof HTMLIFrameElement && viewEl?.contains(e.target)) return;
    shielded = true;
  }
  const unshield = () => (shielded = false);

  function target(): TargetRef {
    const page = place.page || artifact.entry;
    return {
      kind: "artifact", path: pageRef(artifact, page), ...(place.view ? { view: place.view } : {}), title: place.title || artifact.title,
      ...(outline[place.heading]?.text ? { heading: outline[place.heading].text } : {}), ...(place.selection ? { quote: place.selection } : {}),
    };
  }
  const unregister = registerTargetResolver({
    surface: "paper",
    root: () => viewEl ?? null,
    revision: () => [place.page, place.view, place.scrollY, place.selection, shownKey],
    current: () => (focused ? [target()] : []),
    at: () => { const ref = target(), frame = shownFrame(); return frame ? [{ ref, bounds: boundsOf(frame), label: describeTarget(ref) }] : []; },
    within: (rect) => { const ref = target(); return [{ ref, bounds: rect, label: describeTarget(ref) }]; },
  });
  onDestroy(() => { unregister(); dropIncoming(); clearTimeout(settleTimer); clearTimeout(pulseTimer); clearTimeout(closeTimer); clearTimeout(askedTimer); clearTimeout(cardsTimer); clearTimeout(seenTimer); });

  const pagePath = $derived(artifact.pages.find((p) => p.rel === place.page)?.path ?? artifact.pages[0]?.path ?? "");
  const pageName = (rel: string) => rel.slice(rel.lastIndexOf("/") + 1).replace(/\.html?$/i, "");
  const where = $derived(pageRef(artifact, place.page || artifact.entry));
  function toggleNetwork() {
    const allow = !root.network;
    void fileBridge()?.artifactsSetNetwork?.(projectRoot, root.dir, allow).then(() => { onNetwork?.(allow); reload(); });
  }
</script>

<svelte:window onmessage={onMessage} onmousedown={outsidePress} onpointerdowncapture={shield} onpointerup={unshield} onpointercancel={unshield} onblur={unshield} />

{#snippet threadRow(t: ArtifactThread, where: import("../../../../lib/artifacts/comments").ThreadPlace, inRail: boolean = true)}
  <ArtifactThreadView thread={t} place={where} {inRail}
    onReply={(text) => act(t, "reply", text)} onResolve={() => act(t, "resolve")} onReopen={() => act(t, "reopen")}
    onDelete={() => act(t, t.item.thread[0]?.kind === "human" ? "withdraw" : "archive")}
    onGo={() => show(t)} onLink={(view, page) => go(linkedPage(t.page, page), view)} onInbox={() => requestInbox(t.id)}
    answer={answers.get(t.id)?.title || (answers.has(t.id) ? "a new plot" : null)} onAnswer={() => { const c = answers.get(t.id); if (c) goSubject({ kind: "card", id: c.id }); }} onFocus={() => { if (where === "here") post({ type: "active", id: t.id, reveal: true }); }} />
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="aview" bind:this={viewEl} onkeydown={(e) => { if (commentChord(e)) { e.preventDefault(); e.stopPropagation(); startComment(); } else marginKeydown(e); }} data-artifact-cards={pageCards.cards.length} data-artifact-kit={pageCards.kit} data-artifact-reading={subject.kind === "card" ? subject.id : subject.kind} data-artifact-fresh={freshCount} data-artifact={artifact.id} data-artifact-page={place.page} data-artifact-view={place.view} data-artifact-ready={answered} data-artifact-load={shownKey} data-artifact-comments={openCount} data-artifact-found={[...found].filter(([, ok]) => ok).length}>
  <header class="strip">
    <span class="glyph" aria-hidden="true">
      <svg viewBox="0 0 20 20" width="16" height="16"><rect x="2.5" y="3.5" width="15" height="13" rx="2" /><path d="M2.5 7.5h15" /><path d="M6 11.5l2.2 2-2.2 2M10.5 15.5h3.5" transform="translate(0 -2.2)" /></svg>
    </span>
    <span class="title" title={where}>{place.title || artifact.title}</span>
    {#if artifact.pages.length > 1}
      <span class="pages" role="tablist" aria-label="Pages of this artifact">
        {#each artifact.pages as p (p.rel)}
          <button class="page" class:on={p.rel === place.page} role="tab" aria-selected={p.rel === place.page} title={p.rel} onclick={() => load(p.rel, "")}>{pageName(p.rel)}</button>
        {/each}
      </span>
    {/if}
    {#if place.view}<span class="viewchip" title="Where in the page you are: the page's own address. A comment made here says it.">{place.view.length > 34 ? place.view.slice(0, 33) + "…" : place.view}</span>{/if}
    <span class="grow"></span>
    {#if asked}
      <span class="ask">
        <button class="notice link" title={`This page wants to open ${asked} in your browser. Click to open it.`} onclick={() => { void fileBridge()?.openExternal?.(asked); asked = ""; }}>
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M9 3h4v4M13 3L7.5 8.5M11.5 9.5V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1h2.5" /></svg>Open {askedHost.length > 28 ? askedHost.slice(0, 27) + "…" : askedHost}
        </button>
      </span>
    {/if}
    {#if blocked.count && !root.network}
      <button class="notice" title={`This page asked for ${blocked.count === 1 ? "something" : `${blocked.count} things`} it may not load (${blocked.first}). Artifacts are kept off the network; click to allow it for this folder.`} onclick={toggleNetwork}>
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><circle cx="8" cy="8" r="5.6" /><path d="M4 12L12 4" /></svg>{blocked.count} blocked
      </button>
    {/if}
    <span class="keys">
      {#if root.network}
        <button class="key lit" aria-pressed="true" aria-label="Network allowed for this folder" title="Pages of this folder may reach the network. Click to keep them off it again." onclick={toggleNetwork}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="5.6" /><path d="M2.4 8h11.2M8 2.4c2 2 2 9.2 0 11.2M8 2.4c-2 2-2 9.2 0 11.2" /></svg>
        </button>
      {/if}
      {#if standard}
        {#if freshCount}
          <button class="notice fresh" title={`${freshCount} ${freshCount === 1 ? "plot is" : "plots are"} new or changed since you last looked. Click to ${freshCount === 1 ? "go to it" : "see the list"} (n steps through them).`} onclick={showFresh}>{freshCount} new</button>
        {/if}
        <button class="key" class:lit={marginOpen && tab === "reading"} aria-pressed={marginOpen && tab === "reading"} aria-label="Reading margin" title="Reading: what the plot you are at shows and means (Alt+R)" onclick={() => toggleMargin("reading")}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.600" /><path d="M9.600 3v10M11.300 6h1.200M11.300 8.400h1.200" /></svg>
        </button>
        <button class="key" class:lit={compact} aria-pressed={compact} aria-label="Results only" title={compact ? "Showing results only: every plot folded to its one sentence. Click to open them all again." : "Results only: fold every plot down to its title and its one sentence"} onclick={() => setCompact(!compact)}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 4.500h10M3 8h10M3 11.500h10" /></svg>
        </button>
        <button class="key wide" class:lit={trayOpen} aria-pressed={trayOpen} aria-label="Tray" title={`The tray: plots set side by side${trayIds.length ? ` (${trayIds.length})` : ""}`} onclick={openTray}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.500 9.500h3l1 1.800h3l1-1.800h3M2.500 9.500l1.600-5.500h7.800l1.600 5.500v3.500h-11z" /></svg>{#if trayIds.length}<span class="n">{trayIds.length}</span>{/if}
        </button>
        <span class="ksep" aria-hidden="true"></span>
      {/if}
      <button class="key wide" class:lit={standard ? marginOpen && tab === "comments" : railOpen} aria-pressed={standard ? marginOpen && tab === "comments" : railOpen} aria-label="Comments on this artifact" title={`Comments on this artifact (Alt+A)${openCount ? `: ${openCount} open` : ""}`} onclick={toggleComments}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.5 3.5h11v7.5H7l-3 2.500V11H2.500z" /></svg>{#if openCount}<span class="n">{openCount}</span>{/if}
      </button>
      <button class="key" class:lit={picking} aria-pressed={picking} aria-label="Comment on a part of the page" title={picking ? "Click a plot, a figure or any part of the page to comment on it (Esc to stop)" : "Comment on a plot, a figure or any part of the page: click this, then click it. For words, select them."} onclick={togglePick}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 1.500v3M8 11.500v3M1.500 8h3M11.500 8h3" /><circle cx="8" cy="8" r="2.600" /></svg>
      </button>
      <span class="ksep" aria-hidden="true"></span>
      <button class="key" class:lit={live} class:pulse aria-pressed={live} aria-label="Follow changes on disk" title={live ? "Following the files: the page reloads when they change, and stays where you are. Click to hold it still." : "Held still. Click to follow the files again."} onclick={() => { live = !live; if (live && stale) reload(); }}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle class="dot" cx="8" cy="8" r="2.2" /><path d="M4.6 4.6a4.8 4.8 0 0 0 0 6.8M11.4 4.6a4.8 4.8 0 0 1 0 6.8" /></svg>
      </button>
      <button class="key" class:due={stale} aria-label="Reload the page" title={stale ? "The files changed. Reload" : "Reload from disk"} onclick={() => reload()}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M12.6 8a4.6 4.6 0 1 1-1.4-3.3M12.8 2.6v2.6h-2.6" /></svg>
      </button>
      {#if fileBridge()?.artifactsOpenInBrowser}
        <button class="key" aria-label="Open in the browser" title="Open this page in your browser" onclick={() => void fileBridge()?.artifactsOpenInBrowser?.(projectRoot, pagePath)}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M9 3h4v4M13 3L7.5 8.5M11.5 9.5V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5.500a1 1 0 0 1 1-1h2.5" /></svg>
        </button>
        <button class="key" aria-label="Show the folder" title={`Show in the file manager: ${artifact.dir}`} onclick={() => void fileBridge()?.artifactsReveal?.(projectRoot, pagePath)}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 4.500h4l1.4 1.500H14v6.500H2z" /></svg>
        </button>
      {/if}
      <button class="key close" aria-label="Back to the document" title="Back to the document (Alt+H)" onclick={onClose}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
      </button>
    </span>
  </header>
  <div class="body">
    <div class="col">
      <div class="stage" class:shielded bind:this={stageEl}>
        {#each frames as f (f.key)}
          <iframe use:track={f.key} class:under={f.key !== shownKey} title={artifact.title} src={f.src} {sandbox} allow="clipboard-write; fullscreen" referrerpolicy="no-referrer"></iframe>
        {/each}
      </div>
      {#if standard && trayOpen}
        <ArtifactTray items={trayItems} height={trayHeight} onGo={(item) => goSubject({ kind: "card", id: item.id })} onRemove={toggleTray}
          onClear={() => { trayIds = []; trayShots = {}; saveLocal(trayKey, "[]"); }} onSend={fileBridge() ? sendToPlots : undefined} onAsk={askTogether}
          onRefresh={() => { for (const id of trayIds) if (cardById(id)) snap(id); }} onClose={() => (trayOpen = false)}
          onHeight={(h, done) => { trayHeight = Math.min(Math.max(150, (viewEl?.clientHeight ?? 900) - 220), Math.max(150, Math.round(h))); if (done) saveMargin(); }} />
      {/if}
    </div>
    {#if marginShown}
      <ArtifactMargin cards={pageCards} {review} {tab} {subject} {follow} {compact} {units} {unitImages} {pins} tray={trayIds} {threads} {placeOf} {inCards} activeId={card?.id ?? ""} row={threadRow}
        draft={marginDraft} width={marginWidth} view={place.view}
        onTab={(t) => { tab = t; saveMargin(); }} onSubject={goSubject} onFollow={(on) => { follow = on; if (on && !marginDraft) subject = scrollCard ? { kind: "card", id: scrollCard } : subject; }}
        onCompact={setCompact} onVerdict={setVerdict} onComment={(id, seed) => void beginCardDraft(id, { seed })} onSendDraft={(text, route) => void sendMarginDraft(text, route)} onCancelDraft={closeMarginDraft}
        onSeenAll={() => markSeen(settled.cards.map((c) => c.id))} onView={goView} onRef={onRef}
        onUnit={(kind, id) => kit({ type: "select", kind, ids: [id], silent: false })} onUnitClose={() => { units = null; unitImages = []; kit({ type: "select", kind: "", ids: [] }); }} onUnitPin={pinUnit} onUnpin={(i) => (pins = pins.filter((_, at) => at !== i))}
        onTray={toggleTray} onPick={togglePick} onClose={() => { marginOpen = false; saveMargin(); }}
        onWidth={(w, done) => { marginWidth = Math.min(Math.max(320, (viewEl?.clientWidth ?? 1400) - 360), Math.max(320, Math.round(w))); if (done) saveMargin(); }} />
    {:else if railOpen && !standard}
      <ArtifactCommentsRail {threads} {placeOf} activeId={card?.id ?? ""} row={threadRow} onPick={togglePick} onClose={toggleComments} />
    {/if}
  </div>
  {#if bubbleAt}
    <div class="sel-bubble" class:below={!bubbleAt.above} data-selected={selection?.text.slice(0, 60)} style:left={`${bubbleAt.x}px`} style:top={`${bubbleAt.y}px`}>
      <button onmousedown={(e) => { e.preventDefault(); startComment(); }} title="Comment on these words: it goes to the AI Inbox (Ctrl+Alt+M)"><FluxAiMark still size={13} tone="live" /><span>Comment</span></button>
    </div>
  {/if}
  {#if draft && stageEl}
    <ArtifactCard rect={draft.rect} stage={stageEl} pinned id={DRAFT} onClose={() => (draft = null)}>
      <ArtifactThreadView draft={draft.target} lead onSend={(text, route) => void sendDraft(text, route)} onCancel={() => (draft = null)} />
    </ArtifactCard>
  {:else if card && cardThread && stageEl}
    {#key card.id}
      <ArtifactCard rect={card.rect} stage={stageEl} pinned={card.pinned} id={card.id} onenter={() => { cardHover = true; clearTimeout(closeTimer); }} onleave={() => { cardHover = false; if (card && !card.pinned) closeSoon(); }}
        onpin={() => { if (card && !card.pinned) card = { ...card, pinned: true }; }} onClose={closeCard}>
        {@render threadRow(cardThread, placeOf(cardThread), false)}
      </ArtifactCard>
    {/key}
  {/if}
</div>

<style>
  .aview { position: absolute; inset: 0; display: flex; flex-direction: column; min-width: 0; border-radius: inherit; overflow: hidden; background: var(--flx-paper); color: var(--c-tx); }
  /* The strip: what the page is, set like the document's title; its keys at the far end. */
  .strip { flex: none; display: flex; align-items: center; gap: 10px; height: 38px; padding: 0 8px 0 14px; border-bottom: 1px solid var(--c-line-strong); background: var(--flx-paper); min-width: 0; }
  .glyph { flex: none; display: grid; place-items: center; color: var(--c-accent); }
  .glyph svg, .key svg, .notice svg { fill: none; stroke: currentColor; stroke-width: 1.3; stroke-linecap: round; stroke-linejoin: round; }
  .title { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: italic 600 15px/1.3 var(--font-serif); color: var(--c-tx-hi); }
  .pages { flex: none; display: flex; gap: 2px; padding: 2px; border: 1px solid var(--c-line-strong); border-radius: var(--r-2); }
  .page { height: 22px; padding: 0 9px; border: 0; border-radius: var(--r-1); background: transparent; color: var(--c-tx-muted); font: 600 11px/1 var(--font-mono); letter-spacing: .02em; cursor: var(--cursor-cross-hover); transition: background 70ms linear, color 70ms linear; }
  .page:hover { background: var(--c-accent-tint-2); color: var(--c-tx-hi); }
  .page.on { background: var(--c-accent-tint); color: var(--c-accent); }
  .viewchip { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 2px 7px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--c-tx) 6%, transparent); color: var(--c-tx-muted); font: 11px/1.4 var(--font-mono); }
  .grow { flex: 1 1 0; }
  .notice { flex: none; display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 9px; border: 1px solid color-mix(in oklab, var(--c-warning) 55%, transparent); border-radius: var(--r-pill); background: color-mix(in oklab, var(--c-warning) 9%, transparent); color: var(--c-warning); font: 600 11px/1 var(--font-mono); cursor: var(--cursor-cross-hover); }
  .notice:hover { background: color-mix(in oklab, var(--c-warning) 17%, transparent); }
  /* Small paper keys: a mark each, lit when on. */
  .keys { flex: none; display: flex; gap: 3px; }
  .key { display: grid; place-items: center; width: 26px; height: 26px; padding: 0; border: 1px solid transparent; border-radius: var(--r-1); background: transparent; color: var(--c-tx-muted); cursor: var(--cursor-cross-hover); transition: background 70ms linear, color 70ms linear, border-color 70ms linear; }
  .key:hover { background: var(--c-accent-tint-2); color: var(--c-tx-hi); border-color: var(--c-line-strong); }
  .key:active { background: var(--c-accent-tint); }
  .key.lit { color: var(--c-accent); }
  .key.lit .dot { fill: currentColor; stroke: none; }
  .key .dot { fill: none; }
  .key.pulse { background: var(--c-accent-tint); border-color: color-mix(in oklab, var(--c-accent) 55%, transparent); }
  .key.due { color: var(--c-warning); border-color: color-mix(in oklab, var(--c-warning) 55%, transparent); }
  .key.close:hover { color: var(--c-danger); background: color-mix(in oklab, var(--c-danger) 9%, transparent); }
  .key:focus-visible, .page:focus-visible, .notice:focus-visible { outline: 2px solid var(--c-accent); outline-offset: -2px; }
  .body { flex: 1 1 auto; min-height: 0; display: flex; }
  .col { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .stage { position: relative; flex: 1 1 auto; min-width: 0; min-height: 0; background: #fff; }
  .notice.fresh { border-color: color-mix(in oklab, var(--flx-orange-600) 50%, transparent); background: color-mix(in oklab, var(--flx-orange-600) 9%, transparent); color: var(--flx-orange-600); }
  .notice.fresh:hover { background: color-mix(in oklab, var(--flx-orange-600) 17%, transparent); }
  /* The comment key carries how many are open; a hairline parts the comment keys from the page's. */
  .key.wide { width: auto; min-width: 26px; padding: 0 5px; grid-auto-flow: column; gap: 4px; }
  .key .n { font: 600 10px/1 var(--font-mono); font-variant-numeric: tabular-nums; }
  .ksep { width: 1px; margin: 5px 3px; background: var(--c-line-strong); }
  .notice.link { border-color: color-mix(in oklab, var(--c-accent) 50%, transparent); background: color-mix(in oklab, var(--c-accent) 8%, transparent); color: var(--c-accent); font-family: var(--font-serif); font-weight: 600; }
  .notice.link:hover { background: color-mix(in oklab, var(--c-accent) 16%, transparent); }
  .ask { flex: none; display: flex; }
  /* On selected words: one small key, the selection toolbar's make. */
  .sel-bubble { position: fixed; z-index: 60; transform: translate(-50%, -100%); padding: 3px; border: 1px solid var(--c-line-strong); border-radius: var(--r-2); background: var(--c-surface-2); box-shadow: var(--elev-2); }
  .sel-bubble.below { transform: translate(-50%, 0); }
  .sel-bubble button { display: inline-flex; align-items: center; gap: 6px; height: 27px; padding: 0 10px 0 7px; border: 0; border-radius: var(--r-1); background: transparent; color: var(--c-tx-2); font: 600 12px/1 var(--font-serif); cursor: var(--cursor-cross-hover); transition: background 70ms linear, color 70ms linear; }
  .sel-bubble button:hover { background: var(--c-ui-hover); color: var(--c-tx-hi); }
  .stage.shielded iframe { pointer-events: none; }
  iframe { position: absolute; inset: 0; z-index: 1; width: 100%; height: 100%; border: 0; display: block; background: #fff; }
  /* A reloading page waits under the one on screen: in view (so it lays out and paints), unseen. */
  iframe.under { z-index: 0; }
</style>
