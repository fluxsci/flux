// The cards of a page built to the standard, and what the reader has made of them.
//
// A page built to the Flux Artifact Standard (docs/agents/artifact-standard.qmd) is an artifact built to a standard: each plot sits
// in a CARD with a stable id, a title, one sentence that carries the result, and the notes its
// author wrote: what the plot shows, what they think it means, how it was computed. The page's
// bridge reads those out of the DOM as text and the app's reading margin shows them, so the page
// itself can stay short. This module is the model on the app's side: the shapes (parsed from the
// page as untrusted data), which card a comment is in, what is new since the reader last looked,
// and the reader's verdicts. A verdict is an ordinary Inbox annotation on the card whose text
// begins with a tag (#accept, #doubt, #follow-up): one ledger, no second store. Pure.
import type { ArtifactTarget, ArtifactThread } from "./comments";

export type NoteKind = "shows" | "means" | "how";
export const NOTE_KINDS: readonly NoteKind[] = ["shows", "means", "how"];
export type Confidence = "" | "low" | "medium" | "high";
export interface CardNote {
  /** Markdown, as the author wrote it. Rendered by the app's inert renderer, never as page HTML. */
  text: string;
  /** Written against an earlier build of the card's data than the one on screen. */
  stale: boolean;
  confidence: Confidence;
}
export type CardNotes = Partial<Record<NoteKind, CardNote>>;
export interface CardFact { k: string; v: string }
export type CardStatus = "" | "holds" | "tentative" | "null" | "open";

export interface PageCard {
  id: string;
  /** The card element's tag, to find it again. */
  tag: string;
  title: string;
  /** The one sentence that carries the result (inline Markdown). */
  result: string;
  status: CardStatus;
  /** Id of the section it is in, or "". */
  section: string;
  /** When the card was added (whatever the page says; an ISO date reads best). */
  since: string;
  /** Inbox item ids this card was made to answer. */
  answers: string[];
  /** Changes when the data behind the card, its result or its notes change. */
  sig: string;
  notes: CardNotes;
  facts: CardFact[];
}
export interface PageSection { id: string; title: string; notes: CardNotes }
export interface PageCards {
  /** The kit's version ("" for a page that marks cards by hand). */
  kit: string;
  title: string;
  lede: string;
  notes: CardNotes;
  facts: CardFact[];
  sections: PageSection[];
  cards: PageCard[];
}
export const NO_CARDS: PageCards = Object.freeze({ kit: "", title: "", lede: "", notes: {}, facts: [], sections: [], cards: [] });

/** What the reading margin is on: one card, one section read as a whole, or the page. */
export type Subject = { kind: "card"; id: string } | { kind: "section"; id: string } | { kind: "page" };

/** One of the things the page is about (a synapse, a trial), as the page describes it. */
export interface UnitInfo { id: string; label: string; view: string; note: string; facts: CardFact[] }
export interface UnitSelection {
  kind: string;
  noun: string;
  plural: string;
  /** The card it was picked in, or "". */
  card: string;
  items: UnitInfo[];
  /** How many more were picked than are listed. */
  more: number;
  seq: number;
  /** The page is drawing this unit's own small plots; they follow in a `panels` message. */
  panels: boolean;
}
/** A picture the page made of one of its own plots: a PNG or SVG data URL, shown in an <img>. */
export interface PlotImage { label: string; src: string; w: number; h: number }

// ---- parsing what the page said ---------------------------------------------------------------
const clip = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const line = (v: unknown, max: number): string => clip(v, max * 4).replace(/\s+/g, " ").trim().slice(0, max);
/** A card or section id: a name that needs no escaping in a selector, so `#id` always finds it. */
export const CARD_ID = /^[A-Za-z][A-Za-z0-9_-]{0,79}$/;
const cardId = (v: unknown): string => (typeof v === "string" && CARD_ID.test(v) ? v : "");

function parseNotes(v: unknown): CardNotes {
  const out: CardNotes = {};
  if (!v || typeof v !== "object") return out;
  for (const kind of NOTE_KINDS) {
    const n = (v as Record<string, unknown>)[kind] as Record<string, unknown> | null | undefined;
    const text = n && typeof n === "object" ? clip(n.text, 6000).trim() : "";
    if (!text) continue;
    const c = n!.confidence;
    out[kind] = { text, stale: n!.stale === true, confidence: c === "low" || c === "medium" || c === "high" ? c : "" };
  }
  return out;
}
export function parseFacts(v: unknown): CardFact[] {
  const out: CardFact[] = [];
  if (!Array.isArray(v)) return out;
  for (const raw of v.slice(0, 40)) {
    const k = line((raw as CardFact | null)?.k, 80), val = line((raw as CardFact | null)?.v, 200);
    if (k && val) out.push({ k, v: val });
  }
  return out;
}
/** The `cards` message: every card and section the page marks, in page order. Ids are unique. */
export function parsePageCards(d: Record<string, unknown>): PageCards {
  const seen = new Set<string>();
  const sections: PageSection[] = [];
  for (const raw of Array.isArray(d.sections) ? d.sections.slice(0, 100) : []) {
    const s = raw as Record<string, unknown> | null, id = cardId(s?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    sections.push({ id, title: line(s!.title, 160), notes: parseNotes(s!.notes) });
  }
  const sectionIds = new Set(seen);
  const cards: PageCard[] = [];
  for (const raw of Array.isArray(d.cards) ? d.cards.slice(0, 400) : []) {
    const c = raw as Record<string, unknown> | null, id = cardId(c?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const tag = clip(c!.tag, 40), status = c!.status, section = cardId(c!.section);
    cards.push({
      id, tag: /^[a-z][a-z0-9-]*$/.test(tag) ? tag : "div", title: line(c!.title, 200), result: line(c!.result, 2000),
      status: status === "holds" || status === "tentative" || status === "null" || status === "open" ? status : "",
      section: sectionIds.has(section) ? section : "", since: line(c!.since, 40),
      answers: (Array.isArray(c!.answers) ? c!.answers : []).slice(0, 8).map((a) => line(a, 80)).filter((a) => /^[\w-]+$/.test(a)),
      sig: line(c!.sig, 40), notes: parseNotes(c!.notes), facts: parseFacts(c!.facts),
    });
  }
  return { kit: line(d.kit, 20), title: line(d.title, 200), lede: line(d.lede, 600), notes: parseNotes(d.notes), facts: parseFacts(d.facts), sections, cards };
}
export function parseUnits(d: Record<string, unknown>): UnitSelection | null {
  const kind = line(d.kind, 40);
  if (!Array.isArray(d.items)) return null;
  const items: UnitInfo[] = [];
  for (const raw of d.items.slice(0, 60)) {
    const u = raw as Record<string, unknown> | null, id = line(u?.id, 80);
    if (!id) continue;
    const view = clip(u!.view, 600);
    items.push({ id, label: line(u!.label, 160) || `${kind} ${id}`, view: /^[#?]/.test(view) ? view : "", note: clip(u!.note, 1200).trim(), facts: parseFacts(u!.facts) });
  }
  const count = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(max, Math.round(v)) : 0);
  return { kind, noun: line(d.noun, 40) || kind || "item", plural: line(d.plural, 40) || `${line(d.noun, 40) || kind || "item"}s`, card: cardId(d.card), items, more: count(d.more, 1e7), seq: count(d.seq, 1e9), panels: d.panels === true };
}
const IMAGE = /^data:image\/(?:png|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
export function parseImages(v: unknown): PlotImage[] {
  const out: PlotImage[] = [];
  if (!Array.isArray(v)) return out;
  for (const raw of v.slice(0, 6)) {
    const im = raw as Record<string, unknown> | null, src = im?.src;
    if (typeof src !== "string" || src.length > 6_000_000 || !IMAGE.test(src)) continue;
    const size = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.min(8000, Math.round(n)) : 0);
    out.push({ label: line(im!.label, 140), src, w: size(im!.w), h: size(im!.h) });
  }
  return out;
}

// ---- cards, sections, comments ----------------------------------------------------------------
export const cardSelector = (id: string): string => `#${id}`;
/** The card a comment's own target names (a comment made ON a card), or "". */
export function cardOfTarget(target: ArtifactTarget): string {
  const m = /^#([A-Za-z][A-Za-z0-9_-]{0,79})$/.exec(target.element?.selector ?? "");
  return m ? m[1] : "";
}
/** The target of a comment on a card: the page and view on screen, and the card as the element. */
export function cardTarget(base: { path: string; view: string; title: string }, card: PageCard, sectionTitle = ""): ArtifactTarget {
  const said = saidOf(card.result);
  return {
    kind: "artifact", path: base.path, ...(base.view ? { view: base.view } : {}), title: base.title, ...(sectionTitle ? { heading: sectionTitle } : {}),
    element: { selector: cardSelector(card.id), tag: card.tag, what: "plot", ...(card.title ? { label: card.title.slice(0, 100) } : {}), ...(said ? { said } : {}) },
  };
}
/**
 * A card's result sentence in plain words (its inline Markdown taken off, white space squeezed):
 * what a comment or a verdict on the card records as "what the plot said", and what it is
 * compared with later.
 */
export function saidOf(result: string): string {
  return result.replace(/\[([^\]\n]+)\]\([^\s)]+\)/g, "$1").replace(/<sup>([^<>\n]{1,40})<\/sup>/g, "^$1").replace(/<sub>([^<>\n]{1,40})<\/sub>/g, "$1")
    .replace(/(\*\*|`)/g, "").replace(/\s+/g, " ").trim().slice(0, 400);
}
/**
 * The card each thread of this page is in: the one the page found its passage or element inside
 * (`inCard`, from the page), else the one its own target names. Threads in no card are left out.
 */
export function threadCards(threads: readonly ArtifactThread[], page: string, cards: PageCards, inCard: ReadonlyMap<string, string>): Map<string, string> {
  const ids = new Set(cards.cards.map((c) => c.id));
  const out = new Map<string, string>();
  for (const t of threads) {
    if (t.page !== page) continue;
    const id = inCard.get(t.id) || cardOfTarget(t.target);
    if (id && ids.has(id)) out.set(t.id, id);
  }
  return out;
}

// ---- verdicts ---------------------------------------------------------------------------------
export type Verdict = "accept" | "doubt" | "follow";
export const VERDICTS: readonly { id: Verdict; tag: string; label: string; said: string; key: string; hint: string }[] = [
  { id: "accept", tag: "accept", label: "Accept", said: "Accepted", key: "a", hint: "You take this result as it stands. Recorded on the card; nobody is asked to do anything." },
  { id: "doubt", tag: "doubt", label: "Doubt", said: "Doubted", key: "d", hint: "You do not believe this yet. Say why, and it goes to an agent like a comment." },
  { id: "follow", tag: "follow-up", label: "Follow up", said: "Follow up", key: "f", hint: "This raises something to look into. Say what, and it goes to an agent like a comment." },
];
const VERDICT_RE = /^\s*#(accept|doubt|follow-up)\b[ \t]*:?[ \t]*/i;
/** `#doubt the baseline moves` → { verdict: "doubt", text: "the baseline moves" }; null for an ordinary comment. */
export function verdictOf(text: string): { verdict: Verdict; text: string } | null {
  const m = VERDICT_RE.exec(text);
  if (!m) return null;
  const tag = m[1].toLowerCase();
  return { verdict: tag === "accept" ? "accept" : tag === "doubt" ? "doubt" : "follow", text: text.slice(m[0].length).trim() };
}
export function verdictText(verdict: Verdict, text = ""): string {
  const tag = VERDICTS.find((v) => v.id === verdict)!.tag;
  return text.trim() ? `#${tag} ${text.trim()}` : `#${tag}`;
}
/** A thread that is only a mark (an acceptance): it is drawn as the card's verdict, never as a comment. */
export const isMarkThread = (thread: ArtifactThread): boolean => verdictOf(thread.item.text)?.verdict === "accept";
/**
 * Whether a verdict thread still stands. An acceptance stands until it is taken back. A doubt or
 * a follow-up stands while it is open: once it is answered and resolved it is history.
 */
export function standingVerdict(thread: ArtifactThread): Verdict | null {
  const v = verdictOf(thread.item.text)?.verdict ?? null;
  if (!v) return null;
  return v === "accept" || !thread.resolved ? v : null;
}
/**
 * Whether a thread is on what the card says NOW. A verdict is on a result, not on a box: the
 * same card says something else after a rebuild, or when the page is switched to another
 * dataset (it "holds" in one experiment and is a null result in the other), and what the reader
 * accepted there is not accepted here. A thread that recorded no sentence (made before cards
 * recorded one, or on a card with none) is on the card whatever it says.
 */
export function onWhatItSays(thread: ArtifactThread, card: PageCard): boolean {
  const said = thread.target.element?.said;
  return said === undefined || said === saidOf(card.result);
}

// ---- review: what is new, what is being worked on, what the reader decided ---------------------
export interface CardReview {
  /** Cards the reader has not seen as they are now. */
  fresh: Record<string, "new" | "changed">;
  /** Cards with a comment an agent has claimed: who. */
  working: Record<string, string>;
  /** The reader's verdict on what each card says now. */
  verdicts: Record<string, Verdict>;
  /**
   * Cards with no verdict on what they say now, but one on what they said before (another
   * dataset, or before a rebuild): the latest such, with the sentence it was given on.
   */
  earlier: Record<string, EarlierVerdict>;
  /** Open comments in each card (acceptances aside). */
  threads: Record<string, number>;
}
export interface EarlierVerdict { verdict: Verdict; said: string; thread: string; at: string; view: string }
export const NO_REVIEW: CardReview = Object.freeze({ fresh: {}, working: {}, verdicts: {}, earlier: {}, threads: {} });
/**
 * What the reader has seen: for each card, the signatures it has had in front of them (the latest
 * last). Several, because a page's own switches change what a card says (another experiment,
 * another state): going back to one the reader has already seen is not a change.
 */
export type Seen = Readonly<Record<string, readonly string[]>>;
const SEEN_SIGS = 16;
/** A stored record, however old: the first format kept one signature per card. */
export function parseSeen(raw: unknown): Record<string, string[]> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Record<string, string[]> = {};
  for (const [id, v] of Object.entries(raw as Record<string, unknown>).slice(0, 2000)) {
    if (!CARD_ID.test(id)) continue;
    const sigs = (typeof v === "string" ? [v] : Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 40);
    if (sigs.length) out[id] = sigs.slice(-SEEN_SIGS);
  }
  return out;
}
export const seenOf = (cards: PageCards): Record<string, string[]> => Object.fromEntries(cards.cards.map((c) => [c.id, [c.sig]]));
/** `seen` with these cards (by id, or all of them) as they are now added to it; null when that changes nothing. */
export function withSeen(seen: Seen | null, cards: PageCards, which: readonly string[] | "all"): Record<string, string[]> | null {
  const next: Record<string, string[]> = {};
  for (const [id, sigs] of Object.entries(seen ?? {})) next[id] = [...sigs];
  let changed = !seen;
  for (const c of cards.cards) {
    const had = next[c.id];
    if (which !== "all" && !which.includes(c.id)) continue;
    if (had?.includes(c.sig)) continue;
    next[c.id] = [...(had ?? []), c.sig].slice(-SEEN_SIGS);
    changed = true;
  }
  return changed ? next : null;
}
/** `seen` null = the reader has never opened this page: nothing is new, everything is. */
export function freshOf(cards: PageCards, seen: Seen | null): Record<string, "new" | "changed"> {
  const out: Record<string, "new" | "changed"> = {};
  if (!seen) return out;
  for (const c of cards.cards) {
    const had = seen[c.id];
    if (!had) out[c.id] = "new";
    else if (!had.includes(c.sig)) out[c.id] = "changed";
  }
  return out;
}
export type Fresh = Readonly<Record<string, "new" | "changed">>;
/**
 * What is new or changed now that the page's cards have settled, and what the reader has seen.
 * Only a rebuild is news, and a page cannot say "I was rebuilt", so it is told from how the
 * cards came to be as they are:
 *  - "first-visit": the reader has never opened this page. Everything is new, so nothing is
 *    marked, and everything counts as seen.
 *  - "loaded": the page loaded and no hand has been on it since. What differs from what the
 *    reader has seen is new or changed. (Judged afresh each time, so a page that fills itself
 *    in by stages ends with the right marks.)
 *  - "used": the reader has used the page since it loaded AND was judged once (a switch of its
 *    own, another experiment). What a card says now is their doing: it is seen as it comes. The
 *    marks already up stay until the reader has looked (`prev`), and a card never seen at all
 *    is still new (a plot an agent added to a state the reader was not on).
 *  The caller never passes "used" for a load that has not been judged yet: a hand on the page
 *  while a rebuilt page is still filling in does not make the rebuild the reader's doing.
 * `seen` in the result is null when it did not change.
 */
export function judgeFresh(cards: PageCards, seen: Seen | null, prev: Fresh, how: "first-visit" | "loaded" | "used"): { seen: Record<string, string[]> | null; fresh: Record<string, "new" | "changed"> } {
  if (how === "first-visit" || !seen) return { seen: withSeen(seen, cards, "all"), fresh: {} };
  if (how === "loaded") return { seen: null, fresh: freshOf(cards, seen) };
  const fresh: Record<string, "new" | "changed"> = {};
  const absorb: string[] = [];
  for (const c of cards.cards) {
    if (prev[c.id]) fresh[c.id] = prev[c.id];
    else if (!seen[c.id]) fresh[c.id] = "new";
    else absorb.push(c.id);
  }
  return { seen: withSeen(seen, cards, absorb), fresh };
}
export function reviewOf(cards: PageCards, threads: readonly ArtifactThread[], inCards: ReadonlyMap<string, string>, fresh: Fresh): CardReview {
  const review: CardReview = { fresh: Object.fromEntries(cards.cards.filter((c) => fresh[c.id]).map((c) => [c.id, fresh[c.id]])), working: {}, verdicts: {}, earlier: {}, threads: {} };
  const byId = new Map(cards.cards.map((c) => [c.id, c]));
  for (const t of threads) { // oldest first: a later verdict replaces an earlier one
    const card = inCards.get(t.id);
    if (!card) continue;
    const verdict = standingVerdict(t), now = byId.get(card);
    if (verdict && now && !onWhatItSays(t, now)) review.earlier[card] = { verdict, said: t.target.element?.said ?? "", thread: t.id, at: t.item.createdAt, view: t.view };
    else if (verdict) review.verdicts[card] = verdict;
    if (t.resolved || isMarkThread(t)) continue;
    review.threads[card] = (review.threads[card] ?? 0) + 1;
    if (t.item.status === "claimed" && t.item.claimedBy) review.working[card] = t.item.claimedBy.name || "An agent";
  }
  for (const id of Object.keys(review.verdicts)) delete review.earlier[id]; // what stands now is what counts
  return review;
}
/** The card made to answer each Inbox item (the page says so with data-af-answers). */
export function answersOf(cards: PageCards): Map<string, PageCard> {
  const out = new Map<string, PageCard>();
  for (const c of cards.cards) for (const id of c.answers) if (!out.has(id)) out.set(id, c);
  return out;
}
export const sectionOf = (cards: PageCards, card: PageCard | null | undefined): PageSection | null =>
  (card?.section ? cards.sections.find((s) => s.id === card.section) : null) ?? null;
/** The next card after `from` (or before it), optionally only among those that pass `want`; wraps. */
export function stepCard(cards: PageCards, from: string, dir: 1 | -1, want: (c: PageCard) => boolean = () => true): PageCard | null {
  const list = cards.cards, n = list.length;
  if (!n) return null;
  const at = list.findIndex((c) => c.id === from);
  for (let i = 1; i <= n; i++) {
    const c = list[(((at < 0 ? (dir > 0 ? -1 : 0) : at) + dir * i) % n + n) % n];
    if (want(c)) return c;
  }
  return null;
}
/** A card's date as the margin says it ("14 Dec"), or "" when the page gave none it can read. */
export function sinceLabel(since: string, now = new Date()): string {
  const t = Date.parse(since);
  if (!since || Number.isNaN(t)) return "";
  const d = new Date(t);
  const day = `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? day : `${day} ${d.getFullYear()}`;
}
