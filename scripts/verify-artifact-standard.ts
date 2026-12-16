// The Flux Artifact Standard: what an exploratory-analysis page is built to, and what Flux carries for it.
//   A. what ships: the kit and the template (resources/flux-artifact/) are the embedded module, the
//      dev fixture is exactly what `flux artifact-new` writes, and the kit asks nothing of the network;
//   B. the cards model (src/lib/artifacts/cards.ts): what a page says of its cards is untrusted;
//      verdicts; what is new or changed since the reader last looked, and what is not (their own
//      switch); stepping through cards;
//   C. the new frame messages are parsed strictly;
//   D. the scaffold and the check (`flux artifact-new`, `flux artifact-check`): a fresh page is
//      clean; each way of breaking the standard is named; a page whose script never returns
//      cannot hang the check;
//   E. the kit and the bridge in a real browser: cards and notes as the app receives them, the
//      reader's marks, results only, one selection, a unit's own picture, a request to the agent,
//      the margin's keys, and notes that are data (never markup).
//
// Run: node scripts/run-verifies.mjs --tier pure --only verify-artifact-standard.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { harness } from "./lib/harness.mjs";
import { launch, CHROME } from "./lib/driver.mjs";
import { createArtifactDevRoutes } from "./lib/artifactDevRoutes.mjs";
import { buildArtifactKit } from "./gen-artifact-kit.mjs";
import { parseFrameMessage, marginKey, type FrameMessage } from "../src/lib/artifacts/frameProtocol";
import {
  CARD_ID, VERDICTS, answersOf, cardOfTarget, cardTarget, isMarkThread, judgeFresh, onWhatItSays, parseImages, parsePageCards, parseSeen, parseUnits, reviewOf, saidOf, sectionOf, seenOf,
  standingVerdict, stepCard, threadCards, verdictOf, verdictText, withSeen, type PageCards,
} from "../src/lib/artifacts/cards";
import type { ArtifactThread } from "../src/lib/artifacts/comments";

const require = createRequire(import.meta.url);
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const h = harness("verify-artifact-standard");
const read = (rel: string) => fs.readFileSync(path.join(repo, rel), "utf8");
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flux-artifact-standard-")));
// Preferences are read from the machine config: keep this run off the real one, on every
// platform (Windows reads APPDATA, not XDG_CONFIG_HOME).
process.env.HOME = scratch; process.env.XDG_CONFIG_HOME = process.env.APPDATA = path.join(scratch, "config");
process.env.FLUX_CHROME = CHROME;
const core = await import("../flux-core/artifactStandard");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------
h.section("A. What ships");
const kit = require("../electron/artifactKit.gen.cjs") as { ARTIFACT_KIT_VERSION: string; ARTIFACT_KIT_FILES: Record<string, string> };
h.ok(read("electron/artifactKit.gen.cjs") === buildArtifactKit(), "the embedded kit is in sync with resources/flux-artifact (run node scripts/gen-artifact-kit.mjs)");
h.eq(Object.keys(kit.ARTIFACT_KIT_FILES).sort(), ["kit/flux-artifact.css", "kit/flux-artifact.js", "template/README.md", "template/data.js", "template/index.html", "template/notes.js", "template/page.js"], "it carries the kit's two files and the template's five");
h.ok(/^\d+\.\d+\.\d+$/.test(kit.ARTIFACT_KIT_VERSION) && kit.ARTIFACT_KIT_FILES["kit/flux-artifact.js"].includes(`VERSION = "${kit.ARTIFACT_KIT_VERSION}"`), "one version, in both files and in the script");
const FIXTURE = "scripts/fixtures/artifacts/study";
for (const name of ["flux-artifact.css", "flux-artifact.js"]) h.ok(read(`${FIXTURE}/${name}`) === kit.ARTIFACT_KIT_FILES[`kit/${name}`], `the dev fixture's ${name} is the kit, byte for byte`);
for (const name of ["index.html", "notes.js", "page.js", "data.js", "README.md"]) h.ok(read(`${FIXTURE}/${name}`) === core.templateFile(name, "Stimulus responses (example)", "2026-12-15"), `the dev fixture's ${name} is what artifact-new writes`);
const kitJs = kit.ARTIFACT_KIT_FILES["kit/flux-artifact.js"], kitCss = kit.ARTIFACT_KIT_FILES["kit/flux-artifact.css"];
h.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|\bimport\s*\(|sendBeacon|\beval\s*\(|new Function/.test(kitJs), "the kit's script fetches nothing and evaluates nothing");
h.ok(!/url\(\s*["']?(?:https?:)?\/\//.test(kitCss) && !/@import/.test(kitCss), "the kit's stylesheet loads nothing");
h.ok(!/innerHTML\s*=\s*(?!READ_ICON)/.test(kitJs.replace(/read\.innerHTML = READ_ICON/g, "")), "nothing a page says reaches innerHTML (the one use is the kit's own icon)");
h.ok(!/^(?:html\[data-flux-artifact\]\s+)?(?:body|h[1-6]|p|a|code)\b[^{]*\{/m.test(kitCss.replace(/body\.af-body/g, ".x")), "the kit styles no bare element: a page with a stylesheet of its own keeps its look");
const standard = read("resources/flux-context/ARTIFACTS.md");
for (const word of ["data-af-card", "data-af-section", "data-af-page", "fluxArtifact.notes", "fluxArtifact.controls", "fluxArtifact.units.define", "artifact-check", "artifact-new", "#doubt", "#follow-up", "#accept", "answers", "noteRev"])
  h.ok(standard.includes(word), `the standard names ${word}`);
h.ok(core.artifactStandard("flux").startsWith("# Artifacts and the Flux Artifact Standard") && !core.artifactStandard("flux").includes("{{"), "artifact-standard prints it with its command filled in");

// ---------------------------------------------------------------------------------------------
h.section("B. The cards model");
const note = (text: string, extra: Record<string, unknown> = {}) => ({ text, ...extra });
const raw = {
  kit: "1.0.0", title: "T", lede: "L", notes: { means: note("page means", { confidence: "high" }) }, facts: [{ k: "n", v: "24" }],
  sections: [{ id: "s-a", title: "A" }, { id: "s-a", title: "again" }, { id: "9bad", title: "x" }, { id: "s-b", title: "B", notes: { means: note("b") } }],
  cards: [
    { id: "c-one", tag: "article", title: "One?", result: "Yes **1**.", status: "holds", section: "s-a", sig: "s1", notes: { shows: note("s"), means: note("m", { confidence: "low", stale: true }), how: note("") }, facts: [{ k: "r", v: "0.9" }, { k: "", v: "x" }] },
    { id: "c-two", tag: "DIV onload=x", title: "Two?", result: "No.", status: "nonsense", section: "s-zzz", sig: "s2", answers: ["fb1", "bad id", "fb2"], since: "2026-12-15" },
    { id: "c-one", title: "a duplicate" }, { id: "has space" }, { id: "#c-x" }, null, 7,
    { id: "c-three", title: "Three?", result: "Maybe.", status: "tentative", section: "s-b", sig: "s3" },
  ],
};
const cards = parsePageCards(raw as unknown as Record<string, unknown>);
h.eq(cards.cards.map((c) => c.id), ["c-one", "c-two", "c-three"], "cards keep page order; a duplicate id, an id that is not a plain name, and junk are dropped");
h.eq(cards.sections.map((s) => s.id), ["s-a", "s-b"], "sections likewise");
h.eq([cards.cards[1].tag, cards.cards[1].status, cards.cards[1].section, cards.cards[1].answers], ["div", "", "", ["fb1", "fb2"]], "a tag, a status, a section or an answer the page made up is not taken");
h.eq([cards.cards[0].notes.shows?.text, cards.cards[0].notes.means?.confidence, cards.cards[0].notes.means?.stale, "how" in cards.cards[0].notes, cards.cards[0].facts], ["s", "low", true, false, [{ k: "r", v: "0.9" }]], "notes carry their text, confidence and staleness; an empty note and a fact without a label are nothing");
h.ok(CARD_ID.test("c-latency_by-depth2") && !CARD_ID.test("2c") && !CARD_ID.test("c.x") && !CARD_ID.test("c x") && !CARD_ID.test("a".repeat(81)), "a card id is a letter, then letters, digits, - or _: `#id` needs no escaping");
h.eq([sectionOf(cards, cards.cards[0])?.title, sectionOf(cards, cards.cards[1])], ["A", null], "a card's section");

h.eq(VERDICTS.map((v) => `${v.key}=${v.tag}`), ["a=accept", "d=doubt", "f=follow-up"], "three verdicts, one key each");
h.eq([verdictOf("#doubt the baseline moves"), verdictOf("  #Follow-up: split by depth"), verdictOf("#accept"), verdictOf("I #doubt it"), verdictOf("#doubtful")], [{ verdict: "doubt", text: "the baseline moves" }, { verdict: "follow", text: "split by depth" }, { verdict: "accept", text: "" }, null, null], "a verdict is an item whose text begins with its tag; anything else is an ordinary comment");
h.eq([verdictText("doubt", " why "), verdictText("accept"), verdictOf(verdictText("follow", "x"))?.verdict], ["#doubt why", "#accept", "follow"], "and it is written the way it is read");
const thread = (id: string, text: string, o: { resolved?: boolean; selector?: string; page?: string; claimed?: string; said?: string; view?: string } = {}) => ({
  id, page: o.page ?? "p/index.html", view: o.view ?? "", resolved: !!o.resolved,
  target: { kind: "artifact", path: "p/index.html", ...(o.selector ? { element: { selector: o.selector, tag: "article", what: "plot", ...(o.said !== undefined ? { said: o.said } : {}) } } : {}) },
  item: { id, text, createdAt: `2026-12-1${id.length}T10:00:00Z`, status: o.claimed ? "claimed" : o.resolved ? "resolved" : "open", ...(o.claimed ? { claimedBy: { name: o.claimed } } : {}) },
}) as unknown as ArtifactThread;
h.eq([standingVerdict(thread("a", "#accept", { resolved: true })), standingVerdict(thread("b", "#doubt x")), standingVerdict(thread("c", "#doubt x", { resolved: true })), standingVerdict(thread("d", "plain"))], ["accept", "doubt", null, null], "an acceptance stands though resolved; a doubt stands while it is open, and is history once answered");
h.ok(isMarkThread(thread("a", "#accept")) && !isMarkThread(thread("b", "#doubt")), "an acceptance is a mark, not a comment");
const threads = [
  thread("t1", "#accept", { resolved: true, selector: "#c-one" }), thread("t2", "why?", { selector: "#c-one", claimed: "Codex" }), thread("t3", "#doubt because", { selector: "#c-two" }),
  thread("t4", "elsewhere", { selector: "#c-one", page: "p/other.html" }), thread("t5", "a passage in card three"), thread("t6", "on a card that is gone", { selector: "#c-gone" }), thread("t7", "done", { selector: "#c-three", resolved: true }),
];
const inCards = threadCards(threads, "p/index.html", cards, new Map([["t5", "c-three"]]));
h.eq([...inCards], [["t1", "c-one"], ["t2", "c-one"], ["t3", "c-two"], ["t5", "c-three"], ["t7", "c-three"]], "a thread is in the card its target names, or the one the page found its passage in; other pages and vanished cards are left out");
h.eq(cardOfTarget(cardTarget({ path: "p/index.html", view: "?a=1", title: "T" }, cards.cards[0], "A")), "c-one", "a comment on a card names it as its element (`#c-one`)");
const first = reviewOf(cards, threads, inCards, { "c-two": "changed", "c-gone": "new" });
h.eq([first.fresh, first.verdicts, first.threads, first.working], [{ "c-two": "changed" }, { "c-one": "accept", "c-two": "doubt" }, { "c-one": 1, "c-two": 1, "c-three": 1 }, { "c-one": "Codex" }], "the review: what is new or changed (of the cards on the page), verdicts, open comments per card (acceptances and resolved ones aside), and who is on it");

// A verdict is on what the plot said, not on its box.
h.eq([saidOf("[18 of 24 units](unit:u01,u02) respond,\n  by **0.62** (`n`)."), saidOf("p = 10<sup>-5</sup> at F<sub>0</sub>"), saidOf("x".repeat(900)).length], ["18 of 24 units respond, by 0.62 (n).", "p = 10^-5 at F0", 400], "what a plot said: its result sentence in plain words");
const onOne = cardTarget({ path: "p/index.html", view: "?a=1", title: "T" }, cards.cards[0], "A");
h.eq([onOne.element?.said, "said" in (cardTarget({ path: "p/index.html", view: "", title: "T" }, { ...cards.cards[0], result: "" }).element ?? {})], ["Yes 1.", false], "a comment or a verdict on a card records what the card said (a card that says nothing records nothing)");
const c3 = cards.cards[2];
const here = thread("h", "#accept", { resolved: true, selector: "#c-three", said: "Maybe." }), there = thread("th", "#accept", { resolved: true, selector: "#c-three", said: "No: it fails here.", view: "?exp=b" });
h.eq([onWhatItSays(here, c3), onWhatItSays(there, c3), onWhatItSays(threads[0], c3)], [true, false, true], "a thread is on what the card says now when it recorded that sentence, or recorded none");
const on3 = (list: ArtifactThread[]) => reviewOf(cards, list, new Map(list.map((t) => [t.id, "c-three"])), {});
h.eq([on3([there]).verdicts, on3([there]).earlier], [{}, { "c-three": { verdict: "accept", said: "No: it fails here.", thread: "th", at: "2026-12-12T10:00:00Z", view: "?exp=b" } }], "an acceptance given when the card said something else does not stand: it is what was said earlier, with its sentence and its view");
h.eq([on3([there, here]).verdicts, on3([there, here]).earlier, on3([here, there]).verdicts, on3([here, there]).earlier], [{ "c-three": "accept" }, {}, { "c-three": "accept" }, {}], "a verdict on what it says now stands, whichever was given first, and then nothing earlier is told");
const doubted = on3([thread("dd", "#doubt the baseline", { selector: "#c-three", said: "No: it fails here." })]);
h.eq([doubted.verdicts, doubted.earlier["c-three"]?.verdict, doubted.threads], [{}, "doubt", { "c-three": 1 }], "a doubt on another sentence does not mark the card doubted, and is still an open comment on it");
h.eq(reviewOf({ ...cards, cards: cards.cards.map((c) => (c.id === "c-three" ? { ...c, result: "No: it *fails* here.".replace(/\*/g, "") } : c)) }, [there], new Map([["th", "c-three"]]), {}).verdicts, { "c-three": "accept" }, "and when the card says that sentence again, the verdict stands again");

// What is new: only a rebuild is news. How the cards came to be as they are decides.
const visit = judgeFresh(cards, null, {}, "loaded");
const base = visit.seen!;
h.eq([visit.fresh, base], [{}, seenOf(cards)], "a first visit: everything is new, so nothing is marked, and everything counts as seen");
h.eq(judgeFresh(cards, base, {}, "loaded"), { seen: null, fresh: {} }, "coming back to a page that has not changed: nothing is marked");
const rebuilt: PageCards = { ...cards, cards: [{ ...cards.cards[0], sig: "s1b" }, cards.cards[1], cards.cards[2], { ...cards.cards[2], id: "c-four", sig: "s4", answers: ["t3"] }] };
const back = judgeFresh(rebuilt, base, {}, "loaded");
h.eq(back, { seen: null, fresh: { "c-one": "changed", "c-four": "new" } }, "after a rebuild: a card whose signature moved is changed, a card never seen is new; neither counts as seen yet");
h.eq(answersOf(rebuilt).get("t3")?.id, "c-four", "a card says which Inbox item it answers");
const partial: PageCards = { ...rebuilt, cards: rebuilt.cards.map((c) => ({ ...c, sig: `${c.sig}-loading` })) };
h.eq([Object.keys(judgeFresh(partial, base, {}, "loaded").fresh).length, judgeFresh(rebuilt, base, judgeFresh(partial, base, {}, "loaded").fresh, "loaded").fresh], [4, { "c-one": "changed", "c-four": "new" }], "a page that fills itself in by stages is judged afresh at each: it ends with the right marks");
// The reader flips a switch of the page's own: the cards say something else, and that is their doing.
const switched: PageCards = { ...rebuilt, cards: rebuilt.cards.map((c) => ({ ...c, sig: `${c.sig}-other` })) };
const used = judgeFresh(switched, base, back.fresh, "used");
h.eq([used.fresh, used.seen?.["c-two"], used.seen?.["c-one"], used.seen?.["c-four"]], [{ "c-one": "changed", "c-four": "new" }, ["s2", "s2-other"], ["s1"], undefined], "the reader's own switch: cards they know are seen as they come; the marks that were up stay until they have looked");
h.eq(judgeFresh(cards, used.seen!, {}, "loaded").fresh, {}, "going back to a state already seen is not a change");
const appeared = judgeFresh({ ...switched, cards: [...switched.cards, { ...cards.cards[2], id: "c-five", sig: "s5" }] }, used.seen!, used.fresh, "used");
h.eq(appeared.fresh["c-five"], "new", "a card never seen at all is new, however it appeared");
const looked = withSeen(used.seen!, switched, ["c-one", "c-four"]);
h.eq([judgeFresh(switched, looked, {}, "loaded").fresh, withSeen(looked, switched, ["c-one", "c-four"]), withSeen(looked, switched, "all")], [{}, null, null], "having looked at a card clears it; marking seen what is seen changes nothing");
h.eq(parseSeen({ "c-one": "s1", "c-two": ["a", "b", 3, ""], "bad id": ["x"], "c-three": [] }), { "c-one": ["s1"], "c-two": ["a", "b"] }, "a stored record is read whatever its age (one signature per card, or several) and never trusted");
h.eq([parseSeen(null), parseSeen("x"), parseSeen([])], [null, null, null], "no record is no record");
let many: Record<string, string[]> | null = seenOf(cards);
for (let i = 0; i < 40; i++) many = withSeen(many, { ...cards, cards: [{ ...cards.cards[0], sig: `v${i}` }] }, "all") ?? many;
h.ok(many!["c-one"].length === 16 && many!["c-one"].at(-1) === "v39", "a card remembers its last 16 states, no more");

h.eq([stepCard(cards, "c-one", 1)?.id, stepCard(cards, "c-three", 1)?.id, stepCard(cards, "c-two", -1)?.id, stepCard(cards, "", 1)?.id, stepCard(cards, "", -1)?.id, stepCard(cards, "c-one", 1, (c) => c.id === "c-three")?.id, stepCard(cards, "c-one", 1, () => false), stepCard({ ...cards, cards: [] }, "", 1)],
  ["c-two", "c-one", "c-one", "c-one", "c-three", "c-three", null, null], "j and k step through the cards and around the ends; n steps to the next one that matches, or nowhere");
h.eq(parseUnits({ kind: "unit", noun: "unit", plural: "units", card: "c-one", more: 3, seq: 2, panels: true, items: [{ id: "u1", label: "Unit 1", view: "?u=1#c-one", facts: [{ k: "Depth", v: "200" }] }, { id: "", label: "x" }, { id: "u2", view: "https://elsewhere" }] }),
  { kind: "unit", noun: "unit", plural: "units", card: "c-one", items: [{ id: "u1", label: "Unit 1", view: "?u=1#c-one", note: "", facts: [{ k: "Depth", v: "200" }] }, { id: "u2", label: "unit u2", view: "", note: "", facts: [] }], more: 3, seq: 2, panels: true }, "a selection: each unit's name, numbers and a view INTO the page (never an address elsewhere)");
const png = "data:image/png;base64,iVBORw0KGgo=", svg = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=";
h.eq(parseImages([{ src: png, w: 300, h: 200, label: "a" }, { src: svg }, { src: "data:text/html;base64,PGI+" }, { src: "https://x/y.png" }, { src: "javascript:alert(1)" }, { src: png + "\" onerror=\"x" }, null]).map((i) => [i.src === png ? "png" : "svg", i.w, i.h]), [["png", 300, 200], ["svg", 0, 0]], "a picture from a page is a PNG or SVG data address, and nothing else");
h.eq(parseImages(Array.from({ length: 9 }, () => ({ src: png }))).length, 6, "six pictures at most");

// ---------------------------------------------------------------------------------------------
h.section("C. The frame messages");
const msg = (m: Record<string, unknown>) => parseFrameMessage({ fluxArtifact: 1, ...m });
h.eq(msg({ type: "cards", ...raw, loading: true, acted: 1 }), { type: "cards", cards, loading: true, acted: false }, "cards: parsed through the model; `loading` and `acted` are true only when they are");
h.eq([msg({ type: "focus", id: "c-one", how: "click" }), msg({ type: "focus", id: "", how: "scroll" }), msg({ type: "focus", id: "", how: "click" }), msg({ type: "focus", id: "c one", how: "scroll" }), msg({ type: "focus", id: "c-one", how: "hover" })],
  [{ type: "focus", id: "c-one", how: "click", after: 0 }, { type: "focus", id: "", how: "scroll", after: 0 }, null, null, null], "focus: a card by scroll, click or its own key; no card only by scrolling off them");
h.eq([msg({ type: "focus", id: "c-one", how: "scroll", after: 7 }), msg({ type: "focus", id: "c-one", how: "scroll", after: -1 }), msg({ type: "focus", id: "c-one", how: "scroll", after: "7" }), msg({ type: "focus", id: "c-one", how: "scroll", after: 1.5 })].map((m) => m && m.type === "focus" ? m.after : null),
  [7, 0, 0, 0], "focus says which of the app's own moves the page had carried out; anything that is not a whole number from 0 counts as none");
h.eq([msg({ type: "ask", card: "c-one", text: "  split\n by depth " }), msg({ type: "ask", card: "<b>", text: "x" }), msg({ type: "ask", card: "c-one", text: " " })], [{ type: "ask", card: "c-one", text: "split by depth" }, { type: "ask", card: "", text: "x" }, null], "ask: a request on a card, in one line; empty is nothing");
h.eq([msg({ type: "snapshot", id: "c-one", images: [{ src: png, w: 10, h: 10 }] })?.type, msg({ type: "snapshot", id: "nope!", images: [] }), msg({ type: "compact", on: "yes" }), msg({ type: "compact", on: true })], ["snapshot", null, { type: "compact", on: false }, { type: "compact", on: true }], "snapshot and compact");
h.eq([msg({ type: "viewed", view: "?a=1#c-one", ok: true }), msg({ type: "viewed", view: "https://x", ok: true }), msg({ type: "rect", id: "c-one", rect: { x: 1, y: 2, w: 3, h: 4 } })?.type, msg({ type: "rect", id: "c-one", rect: { x: "1" } })], [{ type: "viewed", view: "?a=1#c-one", ok: true }, null, "rect", null], "viewed and rect");
h.eq([msg({ type: "panels", kind: "unit", id: "u1", seq: 3, images: [{ src: svg }] })?.type, msg({ type: "panels", kind: "unit", id: "", seq: 3 }), msg({ type: "units", items: "x" })], ["panels", null, null], "panels and units");
const key = (k: string, o: Record<string, unknown> = {}) => msg({ type: "key", key: k, code: `Key${k.toUpperCase()}`, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, ...o }) as Extract<FrameMessage, { type: "key" }>;
h.eq(["j", "k", "a", "d", "f", "c", "r", "t", "n", "x", "s"].map((k) => marginKey(key(k))).join(""), "jkadfcrtn", "the margin's keys are nine plain letters");
h.eq([marginKey(key("a", { ctrlKey: true })), marginKey(key("a", { altKey: true })), marginKey(key("a", { shiftKey: true }))], ["", "", ""], "never with a modifier");

// ---------------------------------------------------------------------------------------------
h.section("D. The scaffold and the check");
const made = path.join(scratch, "made");
const result = await core.artifactNew(made, { title: "A <test> & page", date: "2026-01-02" });
h.eq([result.kit, result.updated, [...result.wrote].sort()], [kit.ARTIFACT_KIT_VERSION, false, ["README.md", "data.js", "flux-artifact.css", "flux-artifact.js", "index.html", "notes.js", "page.js"]], "artifact-new writes the template and the kit");
const index = fs.readFileSync(path.join(made, "index.html"), "utf8");
h.ok(index.includes("<title>A &lt;test&gt; &amp; page</title>") && index.includes("2026-01-02") && !index.includes("{{") && fs.readFileSync(path.join(made, "README.md"), "utf8").startsWith("# A <test> & page"), "with the title (escaped in the page, plain in the README) and the date filled in");
h.ok(await core.artifactNew(made).then(() => false, (e: Error) => /already has/.test(e.message)), "it refuses a folder that already holds a page");
fs.writeFileSync(path.join(made, "flux-artifact.js"), "// edited"); fs.writeFileSync(path.join(made, "notes.js"), "// mine");
const updated = await core.artifactNew(made, { update: true });
h.ok(updated.updated && fs.readFileSync(path.join(made, "flux-artifact.js"), "utf8") === kitJs && fs.readFileSync(path.join(made, "notes.js"), "utf8") === "// mine", "--update replaces the kit's files and nothing else");
h.ok(await core.artifactNew(path.join(scratch, "nothing"), { update: true }).then(() => false, (e: Error) => /no index\.html/.test(e.message)), "--update needs a page to update");

const page = (name: string, edit: (files: Record<string, string>) => void) => {
  const dir = path.join(scratch, name);
  fs.mkdirSync(dir);
  const files: Record<string, string> = {};
  for (const f of fs.readdirSync(path.join(repo, FIXTURE))) files[f] = read(`${FIXTURE}/${f}`);
  edit(files);
  for (const [f, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), body);
  return dir;
};
const clean = await core.artifactCheck(path.join(repo, FIXTURE), { shot: path.join(scratch, "shot.png") });
h.eq([clean.ok, clean.standard, clean.kit, clean.kitCurrent, clean.cards, clean.sections, clean.problems, clean.warnings, clean.blocked], [true, true, kit.ARTIFACT_KIT_VERSION, true, 4, 2, [], [], []], "the template is clean: four cards in two sections, no problem, no warning, nothing asked of the network");
h.ok(fs.statSync(path.join(scratch, "shot.png")).size > 20000 && fs.readFileSync(path.join(scratch, "shot.png")).subarray(1, 4).toString() === "PNG", "--shot writes a picture of the page");
h.ok(core.formatArtifactCheck(clean).startsWith("✓ ") && /4 cards in 2 sections/.test(core.formatArtifactCheck(clean)), "and says so in words");
const viewed = await core.artifactCheck(path.join(repo, FIXTURE), { view: "?mean-trace.state=both#c-unit-heat", compact: true, card: "c-unit-heat", shot: path.join(scratch, "card.png") });
h.ok(viewed.ok && fs.statSync(path.join(scratch, "card.png")).size > 1500, "a view, results only, and one card's picture");

const broken = await core.artifactCheck(page("broken", (f) => {
  f["notes.js"] = f["notes.js"].replace(/      result: "\[18 of 24 units\][^\n]*\n/, "").replace(/      shows: "Each dot is a unit[^\n]*\n/, "").replace(/      means: "Sleep scales[^\n]*\n/, "");
  f["index.html"] = f["index.html"].replace('data-af-findings="c-mean-trace c-unit-heat c-state-pairs c-amp-base"', 'data-af-findings="c-mean-trace c-nowhere"').replace("</main>", '<p><a data-af-ref="card:c-gone" href="#c-gone">a plot</a></p></main>').replace('<h2 id="s-size" data-af-section>', "<h2 data-af-section>") + "<script>setTimeout(function () { nope(); }, 0);</script>";
  f["page.js"] = f["page.js"].replace("function drawAll() { drawTrace(); drawHeat(); drawScatter(); drawPairs(); }", "function drawAll() { drawTrace(); drawHeat(); drawScatter(); }");
}));
const has = (list: string[], re: RegExp) => list.some((l) => re.test(l));
h.ok(!broken.ok, "a broken page fails");
h.ok(has(broken.problems, /#c-unit-heat: no result sentence/), "… a card without its result sentence");
h.ok(has(broken.problems, /#c-amp-base: no "shows" note/), "… a card that does not say what its plot shows");
h.ok(has(broken.problems, /#c-state-pairs: the plot #p-state-pairs is empty/), "… a plot that was never drawn");
h.ok(has(broken.problems, /a link names the card "c-gone"/), "… a link to a card that is not there");
h.ok(has(broken.problems, /the findings list names the card "c-nowhere"/), "… a findings list that names a card that is not there");
h.ok(has(broken.problems, /a section has no id/), "… a section without an id");
h.ok(has(broken.problems, /script error: .*nope is not defined/), "… a script error");
h.ok(has(broken.warnings, /#c-state-pairs: no "means" note/), "and it warns of a card with no reading of its own");
const stale = await core.artifactCheck(page("stale", (f) => {
  f["notes.js"] = f["notes.js"].replace('status: "tentative",', 'status: "tentative", noteRev: "an-older-build",');
  f["flux-artifact.css"] += "\n/* edited */";
}));
h.ok(stale.ok && has(stale.warnings, /#c-amp-base: the "shows" note was written before the last rebuild/) && !stale.kitCurrent && has(stale.warnings, /artifact-new --update/), "notes older than their data and a kit that is not this one are warnings");
const t0 = Date.now();
const stuck = await core.artifactCheck(page("stuck", (f) => { f["page.js"] += "\nfor (;;) {}\n"; }), { timeoutMs: 4000 });
h.ok(!stuck.ok && has(stuck.problems, /never returns/) && Date.now() - t0 < 25000, `a page whose script never returns is reported, and the check comes back (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
const loading = await core.artifactCheck(page("loading", (f) => { f["page.js"] = f["page.js"].replace("if (loading) loading.remove();", ""); }), { timeoutMs: 3000 });
h.ok(!loading.ok && has(loading.problems, /still showing its loading screen/), "a page that never takes its loading screen down is reported");
const offline = await core.artifactCheck(page("offline", (f) => { f["index.html"] = f["index.html"].replace("</head>", '<script src="https://cdn.example.invalid/lib.js"></script></head>'); }));
h.ok(offline.blocked.length > 0 || has(offline.problems, /cdn\.example\.invalid|Content Security Policy/), "what a page asks of the network is refused, and said");
const plainDir = path.join(scratch, "plain");
fs.mkdirSync(plainDir);
fs.writeFileSync(path.join(plainDir, "report.html"), "<!doctype html><title>Plain</title><h1>A report</h1><p>No cards.</p>");
const plain = await core.artifactCheck(path.join(plainDir, "report.html"));
h.ok(plain.ok && !plain.standard && plain.cards === 0 && /plain page/.test(core.formatArtifactCheck(plain)), "a page that is not built to the standard is checked for errors only");
h.ok(await core.artifactCheck(path.join(scratch, "nowhere")).then(() => false, (e: Error) => /Nothing at/.test(e.message)), "a path that is not there is an error, not a result");

// The project's artifacts, for an agent: its own folder and the one linked on this machine.
const project = path.join(scratch, "project"), linked = path.join(scratch, "linked");
fs.mkdirSync(path.join(project, "artifacts", "group"), { recursive: true });
fs.cpSync(made, path.join(project, "artifacts", "study"), { recursive: true });
fs.writeFileSync(path.join(project, "artifacts", "group", "old.html"), "<title>An old report</title>");
fs.cpSync(plainDir, path.join(linked, "reports"), { recursive: true });
// Where Flux itself looks for the preferences on this platform (electron/fluxPaths.cjs).
const prefsFile = path.join((await import("../electron/fluxPaths.cjs")).default.userDataDir(), "preferences.json");
h.ok(prefsFile.startsWith(scratch + path.sep), "the preferences this run writes are inside its scratch folder");
fs.mkdirSync(path.dirname(prefsFile), { recursive: true });
fs.writeFileSync(prefsFile, JSON.stringify({ schemaVersion: "1", artifactDirs: { [project]: linked } }));
const listing = await core.listProjectArtifacts(project);
h.eq(listing.artifacts.map((a) => `${a.folder}:${path.isAbsolute(a.ref) ? path.relative(scratch, a.ref).split(path.sep).join("/") : a.ref}:${a.standard ? "standard" : "plain"}`), ["project:artifacts/group/old.html:plain", "project:artifacts/study/index.html:standard", "linked:linked/reports/report.html:plain"], "the project's artifacts and the linked folder's, each with the path a comment names and whether it is built to the standard");

// ---------------------------------------------------------------------------------------------
h.section("E. The kit and the bridge in a browser");
const root = path.join(scratch, "served");
fs.mkdirSync(root);
fs.cpSync(path.join(repo, FIXTURE), path.join(root, "study"), { recursive: true });
fs.appendFileSync(path.join(root, "study", "notes.js"), `
window.fluxArtifact.card("c-state-pairs", { how: 'A link [inside **bold** text](#c-amp-base), a [live *number*](unit:u01,u02), and markup that must stay text: <img src=x onerror="window.__pwned = 1"> <script>window.__pwned = 2</script> [bad](javascript:window.__pwned=3).' });
`);
const routes = createArtifactDevRoutes({ projectDir: root, projectRoot: scratch });
const HOST = `<!doctype html><meta charset="utf-8"><title>host</title><body style="margin:0">
<script>window.__msgs = []; addEventListener("message", (e) => { if (e.data && e.data.fluxArtifact === 1) window.__msgs.push(e.data); });
window.send = (m) => document.querySelector("iframe").contentWindow.postMessage(Object.assign({ fluxArtifact: 1 }, m), "*");</script>
<iframe style="border:0;width:1200px;height:800px;display:block"></iframe></body>`;
const server = http.createServer((req, res) => {
  if (req.url === "/host.html") { res.writeHead(200, { "Content-Type": "text/html" }); return void res.end(HOST); }
  // The same page as a plain file server gives it: no bridge, so the kit is on its own.
  const plain = /^\/plain\/([\w.-]+)$/.exec(req.url ?? "");
  if (plain && fs.existsSync(path.join(root, "study", plain[1]))) {
    res.writeHead(200, { "Content-Type": plain[1].endsWith(".html") ? "text/html" : plain[1].endsWith(".css") ? "text/css" : "text/javascript" });
    return void res.end(fs.readFileSync(path.join(root, "study", plain[1])));
  }
  void routes.handler(req, res, () => { res.statusCode = 404; res.end(); });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const pageUrl = origin + (await routes.listing()).roots[0].artifacts[0].pages[0].url;
const { browser, page: tab } = await launch({ width: 1240, height: 840 });
try {
  await tab.goto(`${origin}/host.html`);
  const frame = () => tab.frames().find((f) => f.url().includes("/__flux-dev/artifacts/serve/"))!;
  type Msg<T extends FrameMessage["type"]> = Extract<FrameMessage, { type: T }>;
  const msgs = async <T extends FrameMessage["type"]>(type: T) => (await tab.evaluate(() => (window as unknown as { __msgs: unknown[] }).__msgs)).map(parseFrameMessage).filter((m): m is Msg<T> => !!m && m.type === type);
  const clear = () => tab.evaluate(() => { (window as unknown as { __msgs: unknown[] }).__msgs.length = 0; });
  const send = (m: Record<string, unknown>) => tab.evaluate((x) => (window as unknown as { send: (m: unknown) => void }).send(x), m);
  const kitEvent = (event: Record<string, unknown>) => send({ type: "kit", event });
  const until = async <T>(get: () => Promise<T | null | undefined | false>, label: string, timeout = 8000): Promise<T> => {
    const start = Date.now();
    for (;;) { const v = await get(); if (v) return v; if (Date.now() - start > timeout) throw new Error(`timed out: ${label}`); await sleep(40); }
  };
  /** A real press in the page: the frame is at the host's top left corner. */
  const press = async (selector: string) => {
    const at = await frame().evaluate((s) => { const el = document.querySelector(s)!; el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, selector);
    await sleep(60);
    await tab.mouse.click(at.x, at.y);
  };
  await tab.evaluate((url) => { document.querySelector("iframe")!.src = url; }, pageUrl);
  const got = (await until(async () => (await msgs("cards")).filter((m) => !m.loading && m.cards.cards.length === 4 && !!m.cards.cards[3].notes.how).at(-1), "the page reports its cards")).cards;
  h.eq([got.kit, got.cards.map((c) => c.id), got.sections.map((s) => `${s.id}=${s.title}`)], [kit.ARTIFACT_KIT_VERSION, ["c-mean-trace", "c-unit-heat", "c-amp-base", "c-state-pairs"], ["s-response=1 The response", "s-size=2 What sets its size"]], "the app is told the kit, the cards and the sections; a section's title is its heading's words, not the notes inside it");
  const one = got.cards[0];
  h.eq([one.title, one.status, one.section, one.tag, one.result, one.notes.means?.confidence, one.facts.length], ["Does the stimulus evoke a response?", "holds", "s-response", "article", "Yes: the mean response peaks at **0.55 ΔF/F** awake, against **0.03** after a sham stimulus.", "high", 5], "a card: its title, status, section, its result sentence as it was written, its confidence, its numbers");
  h.ok(/^The mean trace across all 24 units/.test(one.notes.shows?.text ?? "") && /^The stimulus drives these units/.test(one.notes.means?.text ?? "") && /^Each unit's trace is its mean over trials/.test(one.notes.how?.text ?? ""), "and its three notes, kept apart: what it shows, what the author thinks it means, how it was computed");
  h.eq([got.title, got.notes.means?.confidence, got.sections[1].notes.means?.text.slice(0, 22), got.cards[3].since], ["Does the stimulus drive these units, and does sleep change it?", "medium", "Within a unit, sleep s", "2026-12-14"], "the page and its sections have notes of their own");
  h.eq((await msgs("outline")).at(-1)?.items.slice(0, 2).map((i) => i.text), ["Does the stimulus drive these units, and does sleep change it?", "1 The response"], "the outline reads headings without their notes too");
  h.eq(await frame().evaluate(() => [...document.querySelectorAll("[data-af-card]")].map((c) => c.querySelectorAll(".af-keys .af-read").length)), [1, 1, 1, 1], "every card gets its reading key, once");
  // Notes are data.
  const how = await frame().evaluate(() => { const host = document.createElement("div"); (window as unknown as { fluxArtifact: { markdown: (el: Element, t: string) => void } }).fluxArtifact.markdown(host, document.querySelector('#c-state-pairs script[data-af-note="how"]')!.textContent!); return { html: host.innerHTML, pwned: (window as unknown as { __pwned?: number }).__pwned ?? 0 }; });
  h.ok(how.pwned === 0 && !/<img|<script|javascript:/i.test(how.html.replace(/&lt;[^&]*&gt;/g, "")) && how.html.includes("&lt;img"), "a note's markup is text: nothing it says becomes an element or runs");
  h.ok(/<a href="#c-amp-base" data-af-view="#c-amp-base">inside <strong>bold<\/strong> text<\/a>/.test(how.html) && /<span data-af-ref="unit:u01,u02">live <em>number<\/em><\/span>/.test(how.html), "a link inside the page and a live number are made, with emphasis inside them (and the renderer comes back)");

  // The reader's marks, from the app.
  await kitEvent({ type: "review", fresh: { "c-amp-base": "new", "c-unit-heat": "changed" }, working: { "c-unit-heat": "Codex" }, verdicts: { "c-mean-trace": "accept", "c-amp-base": "doubt" }, threads: { "c-amp-base": 2 } });
  await until(() => frame().evaluate(() => document.querySelectorAll(".af-mark").length >= 6), "marks are drawn");
  h.eq(await frame().evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-af-card]")].map((c) => [c.id, [...c.querySelectorAll(".af-mark")].map((m) => m.textContent)]))),
    { "c-mean-trace": ["Accepted"], "c-unit-heat": ["Changed", "Codex is on it"], "c-amp-base": ["New", "2 comments", "Doubted"], "c-state-pairs": [] }, "each card wears what the reader needs to know: new or changed, who is on it, its comments, their verdict");
  // The card the margin reads, and results only.
  await clear();
  await send({ type: "kit", event: { type: "focus", id: "c-amp-base", reveal: true, flash: true }, move: 7 });
  await until(() => frame().evaluate(() => document.getElementById("c-amp-base")!.hasAttribute("data-af-focus") && document.getElementById("c-amp-base")!.getBoundingClientRect().top < 200), "the page goes to the card");
  await sleep(250);
  h.eq((await msgs("focus")).filter((m) => m.how === "scroll").length, 0, "being sent to a card is not the reader scrolling to it: the page does not answer back");
  await frame().evaluate(() => document.getElementById("c-unit-heat")!.scrollIntoView({ block: "start" }));
  h.eq((await until(async () => (await msgs("focus")).at(-1), "scrolling reports the card at the reading line")), { type: "focus", id: "c-unit-heat", how: "scroll", after: 7 }, "scrolling reports the card at the reading line, and says it comes after the move the app numbered 7");
  // A size change is read quietly (the tray opening is not the reader moving on). One that is
  // read between a scroll and that scroll's own event must not note the new card silently: the
  // event would then find nothing to say and the reader's scroll would be lost.
  await clear();
  // The size change's read is due 70 ms after it. The scroll is made in the frame just before
  // that read, after that frame's scroll events have gone out, so its own event waits for the
  // next frame and the read comes first. (A frame that comes too late for that is tried again;
  // and the page is first left alone for a moment, so no earlier read is still waiting its turn.)
  // (Given as text: the page has none of the helpers a compiled function would lean on.)
  await frame().evaluate(`new Promise(function (resolve) {
    function attempt() {
      var t0 = performance.now();
      window.dispatchEvent(new Event("resize"));
      function tick() {
        var dt = performance.now() - t0;
        if (dt < 56) return void requestAnimationFrame(tick);
        if (dt > 67) return void setTimeout(attempt, 120);
        document.getElementById("c-mean-trace").scrollIntoView({ block: "start" });
        resolve();
      }
      requestAnimationFrame(tick);
    }
    setTimeout(attempt, 120);
  })`);
  h.eq((await until(async () => (await msgs("focus")).at(-1), "a scroll that lands while a size change is being read")), { type: "focus", id: "c-mean-trace", how: "scroll", after: 7 }, "a scroll that lands while a size change is being read is still reported");
  await kitEvent({ type: "compact", on: true });
  await until(() => frame().evaluate(() => document.documentElement.hasAttribute("data-af-compact")), "results only");
  h.eq(await frame().evaluate(() => { const c = document.getElementById("c-unit-heat")!; return [...[".af-title", ".af-result", ".af-plot", ".af-controls"].map((s) => !!c.querySelector(s)?.getClientRects().length), c.getBoundingClientRect().height < 120]; }), [true, true, false, false, true], "results only: a card is its title and its one sentence");
  await kitEvent({ type: "compact", on: false });
  await until(() => frame().evaluate(() => !document.documentElement.hasAttribute("data-af-compact") && !!document.querySelector("#p-unit-heat svg")?.getClientRects().length), "the plots come back");

  // One selection, a unit's own picture, a live number.
  await clear();
  await press('#p-unit-heat [data-af-unit="unit:u05"] rect');
  const picked = (await until(async () => (await msgs("units")).at(-1), "a unit is picked")).units;
  h.eq([picked.kind, picked.noun, picked.card, picked.items.map((u) => u.id), picked.items[0].label, picked.items[0].facts.map((f) => f.k), picked.items[0].view, picked.panels], ["unit", "unit", "c-unit-heat", ["u05"], "Unit 05", ["Depth", "Baseline", "Peak, awake", "Peak, asleep", "Latency"], "#c-unit-heat", true], "a press on a unit picks it: its name, its numbers, where it is shown, and the card it was picked in");
  const panel = (await until(async () => (await msgs("panels")).at(-1), "its picture")).images;
  h.ok(panel.length === 1 && panel[0].src.startsWith("data:image/svg+xml;base64,") && panel[0].label === "Its own traces: awake, asleep, sham" && panel[0].w === 380, "and sends the unit's own plot, as a picture");
  h.eq(await frame().evaluate(() => (window as unknown as { fluxArtifact: { units: { selected: () => unknown } } }).fluxArtifact.units.selected()), { kind: "unit", ids: ["u05"] }, "the page has one selection");
  h.ok(await frame().evaluate(() => !!document.querySelector('#p-unit-heat rect[stroke]') && document.querySelectorAll('#p-amp-base circle[r="6.5"]').length === 1), "and every plot marks it");
  await clear();
  await press('.af-findings [data-af-ref^="unit:"]');
  const counted = (await until(async () => (await msgs("units")).at(-1), "a live number")).units;
  h.ok(counted.items.length === 18 && counted.plural === "units" && await frame().evaluate(() => document.querySelector('.af-findings [data-af-ref^="unit:"]')!.classList.contains("af-on")), "a live number selects exactly what it counts (18 units), and lights up");
  // A switch of the page's own, and a request for one it has not computed.
  await clear();
  await press('#c-unit-heat .af-seg button[data-v="depth"]');
  await until(() => frame().evaluate(() => location.search.includes("unit-heat.sort=depth")), "the switch is in the address");
  h.eq((await until(async () => (await msgs("state")).filter((m) => m.view.includes("unit-heat.sort=depth")).at(-1), "the app is told the view"))?.view, "?unit-heat.sort=depth", "a switch is kept in the address, and the app is told the view");
  await kitEvent({ type: "view", view: "?mean-trace.state=both#c-mean-trace" });
  h.eq((await until(async () => (await msgs("viewed")).at(-1), "a view is taken")), { type: "viewed", view: "?mean-trace.state=both#c-mean-trace", ok: true }, "the app can take the page to a view without reloading it");
  h.ok(await frame().evaluate(() => location.search === "?mean-trace.state=both" && document.querySelector('#c-mean-trace .af-seg button[aria-pressed="true"]')?.textContent === "Both"), "(the other switches go back to their defaults: a view is the whole view)");
  await kitEvent({ type: "view", view: "?not-a-key=1" });
  h.eq((await until(async () => (await msgs("viewed")).filter((m) => m.view === "?not-a-key=1").at(-1), "a view it cannot take"))?.ok, false, "a view that names something the page does not keep in its state is refused: the app loads the page on it");
  await clear();
  await press("#c-mean-trace .af-seg button[data-af-ask]");
  h.eq((await until(async () => (await msgs("ask")).at(-1), "ask")), { type: "ask", card: "c-mean-trace", text: "Split the mean response by recording depth (superficial vs deep), awake and asleep." }, "an option the page has not computed is a request to the reader's agent, on that card");
  // The cards report: acted after the reader used the page, and changed cards carry a new signature.
  await clear();
  await frame().evaluate(() => (window as unknown as { fluxArtifact: { card: (id: string, s: unknown) => void } }).fluxArtifact.card("c-amp-base", { rev: "another-build" }));
  const after = await until(async () => (await msgs("cards")).at(-1), "the cards are read again");
  h.ok(after.acted && !after.loading && after.cards.cards[2].sig !== got.cards[2].sig && after.cards.cards[0].sig === got.cards[0].sig, "a card whose data changed has a new signature; the report says the reader had used the page since the last one");
  await clear();
  await frame().evaluate(() => (window as unknown as { fluxArtifact: { card: (id: string, s: unknown) => void } }).fluxArtifact.card("c-amp-base", { rev: "a-third-build" }));
  h.ok(!(await until(async () => (await msgs("cards")).at(-1), "and again")).acted, "and one that follows no use of the page says so (that is a rebuild)");
  // The margin's keys.
  await clear();
  await frame().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await tab.mouse.click(600, 30);
  await tab.keyboard.press("j");
  await sleep(150);
  h.eq((await msgs("key")).length, 0, "plain letters stay in the page while the margin is closed");
  await send({ type: "keys", on: true });
  await tab.keyboard.press("j"); await tab.keyboard.press("a"); await tab.keyboard.press("x");
  h.eq((await until(async () => { const k = await msgs("key"); return k.length >= 2 ? k : null; }, "keys")).map((k) => k.key), ["j", "a"], "with the margin open the page hands over its nine letters, and no others");
  await frame().evaluate(() => { const i = document.createElement("input"); i.id = "typed"; document.body.prepend(i); i.focus(); });
  await clear();
  await tab.keyboard.press("a");
  await sleep(150);
  h.ok((await msgs("key")).length === 0 && await frame().evaluate(() => (document.getElementById("typed") as HTMLInputElement).value === "a"), "never from a field the reader is typing in");
  // The picture of a card, for the tray and for the project's plots.
  await clear();
  await kitEvent({ type: "snap", id: "c-amp-base", format: "svg" });
  const shot = await until(async () => (await msgs("snapshot")).at(-1), "a card's picture");
  h.ok(shot.id === "c-amp-base" && shot.images.length === 1 && shot.images[0].src.startsWith("data:image/svg+xml;base64,") && Buffer.from(shot.images[0].src.split(",")[1], "base64").toString().includes("<circle"), "the app can ask for a card's plots as pictures (SVG, to keep as a plot of the project)");
  // A comment on a whole card: the card's own marks say so. It is boxed only while its thread
  // is the one being read; a comment on something inside a card is boxed as on any page.
  // (The marks live in a closed shadow root: the pin at a box's corner is found by hit-testing.)
  const pinned = (selector: string) => frame().evaluate((sel) => {
    const el = document.querySelector(sel)!;
    el.scrollIntoView({ block: "start" });
    window.scrollBy(0, -90);
    const r = el.getBoundingClientRect();
    return document.elementFromPoint(r.right + 3, r.top - 3)?.localName === "flux-artifact-marks";
  }, selector);
  await clear();
  await send({ type: "anchors", items: [{ id: "on-card", selector: "#c-amp-base" }, { id: "in-card", selector: "#c-state-pairs .af-result" }], color: "#4385be" });
  const placedMarks = await until(async () => (await msgs("anchors")).at(-1), "the comments placed");
  h.eq(placedMarks.items.map((a) => `${a.id}:${a.found}`).sort(), ["in-card:true", "on-card:true"], "comments on a card and on something inside one are both found");
  h.eq([await pinned("#c-amp-base"), await pinned("#c-state-pairs .af-result")], [false, true], "a comment on a whole card draws no box round it (the card wears its marks); one on a sentence inside a card does");
  await send({ type: "active", id: "on-card" });
  h.ok(await pinned("#c-amp-base"), "the card is boxed while its thread is the one being read");
  await send({ type: "active", id: "" });
  h.ok(!(await pinned("#c-amp-base")), "and not after");
  await send({ type: "anchors", items: [], color: "#4385be" });
  h.eq(await frame().evaluate(() => (window as unknown as { fluxArtifact: { selfcheck: () => { ok: boolean; problems: string[] } } }).fluxArtifact.selfcheck().problems), [], "through all of it the page is still clean");

  // The findings list is the cards' own sentences.
  type Kit = { card: (id: string, s: unknown) => void; refresh: () => void; on: (e: string, fn: (d: unknown) => void) => void; read: (id: string) => void; closeReading: () => void; select: (k: string, ids: string[], o?: unknown) => void; selfcheck: () => { problems: string[]; cards: number } };
  const findings = () => frame().evaluate(() => [...document.querySelectorAll(".af-findings li")].map((li) => `${li.querySelector(".af-pill")?.textContent ?? ""}: ${li.querySelector("a[data-af-ref^='card:']")?.getAttribute("href")} ${(li.querySelector("span:last-child")?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 30)}`));
  h.eq(await findings(), ["holds: #c-mean-trace Yes: the mean response peaks a", "holds: #c-unit-heat 18 of 24 units respond; the ot", "holds: #c-state-pairs All 18 responders respond less", "tentative: #c-amp-base Among the 18 responders, the p"], "the findings list is filled from the cards it names: each one's status, its result sentence and a link, in the order asked");
  await frame().evaluate(() => (window as unknown as { fluxArtifact: Kit }).fluxArtifact.card("c-amp-base", { result: "On a second look there is **no** relation.", status: "null" }));
  h.eq((await until(async () => { const f = await findings(); return /second look/.test(f[3]) ? f : null; }, "the list follows the card"))[3], "null: #c-amp-base On a second look there is no r", "and it says what the card says now: a summary that cannot disagree with the plots");

  // A page brought to the standard keeps its own markup; a card that does not apply is not on the page.
  await clear();
  await frame().evaluate(() => {
    document.querySelector("main")!.insertAdjacentHTML("beforeend", '<p id="aside" data-af-detail>A paragraph that is not a result.</p><div id="c-own-look" data-af-card><div class="head"><span class="title"></span></div><div class="plot" id="p-own" style="height:40px"><svg width="10" height="10"></svg></div></div><div id="c-not-here" data-af-card hidden><h3>Not in this dataset</h3></div>');
    const kit = (window as unknown as { fluxArtifact: Kit }).fluxArtifact;
    kit.card("c-own-look", { title: "Does its own markup work?", result: "Yes, at p = 10<sup>-5</sup>.", shows: "A plot in the page's own boxes.", rev: "r1" });
    kit.refresh();
  });
  const ownCards = (await until(async () => (await msgs("cards")).filter((m) => m.cards.cards.some((c) => c.id === "c-own-look" && !!c.title)).at(-1), "the new card is reported")).cards.cards;
  h.eq([ownCards.find((c) => c.id === "c-own-look")?.title, ownCards.some((c) => c.id === "c-not-here")], ["Does its own markup work?", false], "a title in the page's own element (.head .title) is the card's title for the app too; a card marked hidden is not on the page");
  h.ok(await frame().evaluate(() => document.querySelector("#c-own-look .title")!.hasAttribute("data-af-title") && document.querySelector("#c-own-look .af-result sup")?.textContent === "-5" && !/<sup>/.test(document.querySelector("#c-own-look .af-result")!.textContent ?? "")), "the kit marks the title it wrote into the page's element, and an exponent in a sentence is an exponent");
  h.eq((await until(async () => (await msgs("outline")).filter((m) => m.items.some((i) => i.text === "Does its own markup work?")).at(-1), "the outline lists the card"))?.items.filter((i) => /own markup|Not in this/.test(i.text)), [{ level: 3, text: "Does its own markup work?" }], "the outline lists a card by its title whatever element holds it (and not a hidden one)");
  h.eq(await frame().evaluate(() => { const k = (window as unknown as { fluxArtifact: Kit }).fluxArtifact.selfcheck(); return [k.problems, k.cards]; }), [[], 5], "the check counts the cards that are on the page");
  await frame().evaluate(() => { (window as unknown as { __layouts: unknown[] }).__layouts = []; (window as unknown as { fluxArtifact: Kit }).fluxArtifact.on("layout", (d) => (window as unknown as { __layouts: unknown[] }).__layouts.push(d)); });
  await kitEvent({ type: "compact", on: true });
  await until(() => frame().evaluate(() => document.documentElement.hasAttribute("data-af-compact")), "results only, again");
  h.eq(await frame().evaluate(() => [document.getElementById("aside")!.getClientRects().length, (window as unknown as { __layouts: unknown[] }).__layouts]), [0, [{ pane: false, compact: true }]], "results only hides what the page marks as detail, and tells a page that sizes its plots in code that the room changed");
  await kitEvent({ type: "compact", on: false });
  await until(() => frame().evaluate(() => !document.documentElement.hasAttribute("data-af-compact")), "and back");

  // Outside Flux the kit draws its own reading pane, and keeps it true.
  const plain = await browser.newPage();
  await plain.setViewport({ width: 1240, height: 840 });
  await plain.goto(`${origin}/plain/index.html`);
  await plain.waitForFunction(() => document.querySelectorAll("[data-af-card] .af-keys .af-read").length === 4);
  await plain.evaluate(() => { (window as unknown as { __layouts: unknown[] }).__layouts = []; (window as unknown as { fluxArtifact: Kit }).fluxArtifact.on("layout", (d) => (window as unknown as { __layouts: unknown[] }).__layouts.push(d)); });
  await plain.click("#c-unit-heat .af-keys .af-read");
  await plain.waitForFunction(() => document.documentElement.hasAttribute("data-af-pane"));
  const paneText = () => plain.evaluate(() => (document.querySelector(".af-pane .af-pane-body") as HTMLElement).innerText.replace(/\s+/g, " "));
  h.ok(/Is it every unit, or a few\?.*WHAT IT SHOWS.*WHAT I THINK IT MEANS/i.test(await paneText()), "a plain browser: the kit's own pane reads the card, in the same two blocks");
  await plain.evaluate(() => (window as unknown as { fluxArtifact: Kit }).fluxArtifact.card("c-unit-heat", { result: "The page was redrawn and says this now.", means: "A new reading." }));
  await plain.waitForFunction(() => /says this now/.test((document.querySelector(".af-pane .af-pane-body") as HTMLElement).innerText));
  h.ok(/says this now.*A new reading\./.test(await paneText()), "when the page describes that card again (another dataset, a redraw), the open pane says the new words");
  await plain.evaluate(() => (window as unknown as { fluxArtifact: Kit }).fluxArtifact.select("unit", ["u05"]));
  h.ok(/Unit 05/.test(await paneText()), "a selected unit is shown in the pane");
  await plain.evaluate(() => (window as unknown as { fluxArtifact: Kit }).fluxArtifact.select("unit", [], { silent: true }));
  h.eq(await plain.evaluate(() => [document.documentElement.hasAttribute("data-af-pane"), (window as unknown as { __layouts: { pane: boolean }[] }).__layouts.map((l) => l.pane)]), [false, [true, false]], "and when the page clears the selection the pane does not keep showing units that are gone (the page is told the room changed, both ways)");
  await plain.evaluate(() => { const kit = (window as unknown as { fluxArtifact: Kit }).fluxArtifact; kit.read("c-amp-base"); kit.closeReading(); });
  h.ok(await plain.evaluate(() => !document.documentElement.hasAttribute("data-af-pane") && getComputedStyle(document.querySelector(".af-pane .af-pane-body")!).overflowY === "auto"), "a page can open and close the pane itself");
  await plain.close();
} catch (e) {
  h.fail(`${(e as Error)?.stack || e}`);
}
await h.done(async () => {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(scratch, { recursive: true, force: true });
});
