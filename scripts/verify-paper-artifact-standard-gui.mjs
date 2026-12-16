// A page built to the Flux Artifact Standard, in Paper (dev server, the demo fixture's `study` artifact): what the reader
// gets beside a page built to the standard.
//   - the reading margin opens with the page and reads the plot at the reading line: what it
//     shows, what the author thinks it means (with confidence), how, its numbers; it follows the
//     page, can be held, and reads a section or the whole page;
//   - its keys (j k a d f c r t n) work from the margin and from inside the page; a verdict is an
//     Inbox item on the card; the page wears the reader's marks;
//   - a live number and a press on a unit select in every plot, and the margin shows the unit;
//   - what is new or changed since the reader last looked is marked, and the reader's own switch
//     is not; results only; the tray; a card that answers a comment.
// What a page says, as the bridge reports it, is verify-artifact-standard.ts; the page policy and the real
// origin are verify-artifacts-electron.cjs.
import { launch, gotoApp, clickMode, waitFor, APP_URL, realErrors, sleep } from "./lib/driver.mjs";
import { harness } from "./lib/harness.mjs";
import { perfBudget } from "./lib/perfBudget.mjs";
import { ledger } from "./lib/annotationFixture.mjs";

const h = harness("verify-paper-artifact-standard-gui");
const { browser, page } = await launch({ width: 1600, height: 1000 });
const TITLE = "Stimulus responses (example)";
const frame = () => page.frames().find((f) => f.url().includes("/__flux-dev/artifacts/serve/"));
const aview = () => page.evaluate(() => ({ ...document.querySelector(".aview").dataset }));
const margin = () => page.evaluate(() => { const m = document.querySelector(".amargin"); return m ? { tab: m.dataset.marginTab, card: m.dataset.marginCard } : null; });
const reading = (id, label = `the margin reads ${id}`) => waitFor(page, (want) => document.querySelector(".amargin")?.dataset.marginCard === want, id, { label, timeout: 6000 });
const marks = () => frame().evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-af-card]")].map((c) => [c.id, [...c.querySelectorAll(".af-mark")].map((m) => m.textContent).join(", ")])));
/** The page's marks once they are `want` (or as they are after 6 s, for the report). */
const pageMarks = async (want) => {
  const t0 = Date.now();
  for (;;) { const now = await marks(); if (JSON.stringify(now) === JSON.stringify(want) || Date.now() - t0 > 6000) return now; await sleep(60); }
};
/** One card's marks once they are `want` (or as they are after 4 s). */
const markOf = async (id, want) => { const t0 = Date.now(); for (;;) { const now = (await marks())[id]; if (now === want || Date.now() - t0 > 4000) return now; await sleep(50); } };
const notes = async () => (await ledger(page)).filter((e) => e.kind === "note");
const inMargin = async () => { const b = await (await page.$(".amargin .scroll")).boundingBox(); await page.mouse.click(b.x + b.width - 14, b.y + b.height - 8); };
const pointIn = async (fn, arg) => { const at = await frame().evaluate(fn, arg), box = await (await page.$(".aview iframe")).boundingBox(); return { x: box.x + at.x, y: box.y + at.y }; };
const centre = (selector) => pointIn((s) => { const el = document.querySelector(s); el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, selector);
const fresh = (n) => waitFor(page, (want) => (document.querySelector(".aview")?.dataset.artifactFresh ?? "0") === String(want), n, { label: `${n} new or changed`, timeout: 6000 });
const agent = (events) => page.evaluate(async (list) => {
  const f = window.__flux, p = f.get(f.shell.currentProject).path + "/.meta/feedback.ndjson", s = { id: "heron", name: "heron", client: "claude" };
  await window.fig.feedbackAppend(p, list.map((e) => JSON.stringify({ ts: new Date().toISOString(), client: "claude", session: s, ...e }) + "\n").join(""));
  window.fig._emitFsChange({ subsystem: "feedback", path: p });
}, events);
const openStudy = async () => {
  await page.evaluate((t) => { const el = [...document.querySelectorAll("[data-artifact-row]")].find((e) => e.querySelector(".a-title")?.textContent === t); if (!el) throw new Error(`no artifact row "${t}"`); el.click(); }, TITLE);
  await waitFor(page, () => { const d = document.querySelector(".aview")?.dataset; return d?.artifactReady === "true" && d.artifactCards === "4"; }, null, { label: "the page and its cards", timeout: 15000 });
};

const reopen = async () => {
  await page.click('.aview .key[aria-label="Back to the document"]');
  await waitFor(page, () => !document.querySelector(".aview"), null, { label: "back to the document" });
  await openStudy();
};

try {
  await gotoApp(page, { url: `${APP_URL}?fixture=demo`, settle: 1000 });
  await clickMode(page, "Paper");
  await waitFor(page, () => !!document.querySelector("[data-artifact-row]"), null, { label: "artifact rows", timeout: 15000 });
  const study = (await page.evaluate(() => window.fig.artifactsList())).roots[0].artifacts.find((a) => a.rel === "study");
  h.ok(!!study, "the demo project has the page built to the standard");

  // ---------------------------------------------------------------------------------------------
  h.section("the reading margin");
  const t0 = Date.now();
  await openStudy();
  await reading("c-mean-trace", "the margin opens on the first plot");
  const opened = Date.now() - t0, openBudget = perfBudget(1500);
  h.ok(opened < openBudget.ms, `the page and its margin are up in ${opened} ms (< ${openBudget.text} ms)`);
  h.eq([(await aview()).artifactKit, (await margin()).tab, await page.$eval('.aview .key[aria-label="Reading margin"]', (b) => b.getAttribute("aria-pressed"))], ["1.0.0", "reading", "true"], "a page built to the standard opens with its reading margin");
  const read = () => page.evaluate(() => {
    const m = document.querySelector(".amargin .reading"), text = (s) => m.querySelector(s)?.textContent.replace(/\s+/g, " ").trim() ?? null;
    return {
      where: text(".where"), title: text(".title"), result: text(".result"), status: text(".meta .status"),
      parts: [...m.querySelectorAll("section.part")].map((p) => p.dataset.note ?? p.querySelector(".lab")?.textContent.replace(/\s+/g, " ").trim()),
      labels: [...m.querySelectorAll('section.part[data-note] .lab')].map((l) => l.textContent.replace(/\s+/g, " ").trim()),
      shows: text('[data-note="shows"] .prose'), means: text('[data-note="means"] .prose'), how: text('[data-note="how"] .prose'), facts: [...m.querySelectorAll(".facts dt")].map((d) => d.textContent),
      verdicts: [...m.querySelectorAll(".verdicts .vkey:not(.tray)")].map((b) => `${b.dataset.v} ${b.querySelector("kbd")?.textContent}:${b.getAttribute("aria-pressed")}`),
    };
  });
  let r = await read();
  h.eq([r.where, r.title, r.status], ["1 The response", "Does the stimulus evoke a response?", "holds"], "it names the section, the plot's question, and where the result stands");
  h.ok(/^Yes: the mean response peaks at 0\.55 ΔF\/F awake/.test(r.result), "its one result sentence");
  h.eq(r.labels, ["What it shows", "What I think it means high confidence", "How it was computed"], "two readings kept apart, each under its own name: what the plot shows, what the author thinks it means (and how sure they are); how it was computed below");
  h.ok(/^The mean trace across all 24 units/.test(r.shows) && /^The stimulus drives these units/.test(r.means) && r.how === null, "both are written out; the method is folded until asked for");
  await page.click('.amargin [data-note="how"] button.lab');
  h.ok(/^Each unit's trace is its mean over trials/.test((await read()).how), "a click opens it");
  h.eq([r.facts.length, r.verdicts], [5, ["accept a:false", "doubt d:false", "follow f:false"]], "the plot's numbers, and the three verdicts with their keys");
  h.eq(await frame().evaluate(() => document.querySelector("[data-af-focus]")?.id), "c-mean-trace", "the page shows which plot the margin is reading");
  const widths = await page.evaluate(() => ({ margin: document.querySelector(".amargin").getBoundingClientRect().width, frame: document.querySelector(".aview iframe").getBoundingClientRect().width, view: document.querySelector(".aview").getBoundingClientRect().width }));
  h.ok(widths.margin >= 300 && widths.margin <= 520 && widths.frame >= 600, `the margin sits beside the page, not over it (page ${Math.round(widths.frame)} px, margin ${Math.round(widths.margin)} px)`);

  // It follows the page.
  let t = Date.now();
  await frame().evaluate(() => document.getElementById("c-unit-heat").scrollIntoView({ block: "start" }));
  await reading("c-unit-heat", "scrolling to a plot brings its notes");
  const followed = Date.now() - t, followBudget = perfBudget(400);
  h.ok(followed < followBudget.ms, `the margin follows the page: the next plot's notes are up ${followed} ms after the scroll (< ${followBudget.text} ms)`);
  // Held, it stays.
  await page.click('.amargin .hkey[aria-label="Hold the margin on this plot"]');
  await frame().evaluate(() => document.getElementById("c-state-pairs").scrollIntoView({ block: "start" }));
  await sleep(500);
  h.eq([(await margin()).card, await page.$eval('.amargin .hkey[aria-label="Hold the margin on this plot"]', (b) => b.getAttribute("aria-pressed"))], ["c-unit-heat", "true"], "held, it stays on its plot while the page scrolls");
  await page.click('.amargin .hkey[aria-label="Hold the margin on this plot"]');
  await reading("c-state-pairs", "let go, it reads the plot the page is at");
  h.ok(true, "let go, it reads the plot the page is at");
  // A press on a plot's card reads it; a section; the page.
  let at = await centre("#c-amp-base .af-title");
  await page.mouse.click(at.x, at.y);
  await reading("c-amp-base", "a press on a plot reads it");
  await page.click(".amargin .reading .where");
  await page.waitForSelector('.amargin [data-reading-section="s-size"]');
  r = await page.$eval(".amargin .reading", (m) => ({ title: m.querySelector(".title").textContent, means: m.querySelector('[data-note="means"] .prose')?.textContent.slice(0, 40), rows: [...m.querySelectorAll("[data-card-row]")].map((e) => e.dataset.cardRow) }));
  h.eq([r.title, r.means, r.rows], ["2 What sets its size", "Within a unit, sleep scales the response", ["c-amp-base", "c-state-pairs"]], "the section, read as a whole: what its plots say together, and the plots");
  // A report of a scroll that was already on its way when the reader asked for the section (the
  // page said it before it had carried out that move) is about where the page WAS. It must not
  // pull the margin back to a plot. Said here as the page says it, with the move it comes after.
  await frame().evaluate(() => window.parent.postMessage({ fluxArtifact: 1, type: "focus", id: "c-mean-trace", how: "scroll", after: 0 }, "*"));
  await sleep(250);
  h.eq(await page.evaluate(() => [!!document.querySelector('.amargin [data-reading-section="s-size"]'), document.querySelector(".amargin")?.dataset.marginCard ?? ""]), [true, ""], "a scroll the page reported before it was sent to the section does not pull the margin back to a plot");
  await page.click(".amargin .reading .where");
  await page.waitForSelector(".amargin [data-reading-page]");
  r = await page.$eval(".amargin .reading", (m) => ({ title: m.querySelector(".title").textContent, rows: [...m.querySelectorAll("[data-card-row]")].map((e) => `${e.dataset.cardRow}:${e.querySelector(".dot").dataset.status}`) }));
  h.eq([r.title, r.rows], ["Does the stimulus drive these units, and does sleep change it?", ["c-mean-trace:holds", "c-unit-heat:holds", "c-amp-base:tentative", "c-state-pairs:holds"]], "the page, read as a whole: every plot with where it stands");
  await page.click('.amargin [data-card-row="c-unit-heat"]');
  await reading("c-unit-heat", "a row goes to its plot");
  await sleep(250);
  h.ok(await frame().evaluate(() => { const r = document.getElementById("c-unit-heat").getBoundingClientRect(); return r.top > -40 && r.top < 240; }), "a row takes the page to its plot");

  // ---------------------------------------------------------------------------------------------
  h.section("keys and verdicts");
  await inMargin();
  await page.keyboard.press("j");
  await reading("c-amp-base", "j: the next plot");
  await page.keyboard.press("k"); await reading("c-unit-heat", "k: the one before");
  await page.keyboard.press("k"); await reading("c-mean-trace", "k again");
  h.ok(await frame().evaluate(() => document.getElementById("c-mean-trace").getBoundingClientRect().top < 260), "j and k step through the plots, and the page goes with them");
  const before = (await notes()).length;
  await page.keyboard.press("a");
  await waitFor(page, () => document.querySelector('.amargin .vkey[data-v="accept"]')?.getAttribute("aria-pressed") === "true", null, { label: "accepted" });
  let now = await ledger(page);
  let made = now.filter((e) => e.kind === "note").at(-1);
  h.eq([now.filter((e) => e.kind === "note").length - before, made.text, made.context.targets[0].element, made.context.targets[0].heading, now.some((e) => e.kind === "resolve" && e.target === made.id)],
    [1, "#accept", { selector: "#c-mean-trace", tag: "article", what: "plot", label: "Does the stimulus evoke a response?", said: "Yes: the mean response peaks at 0.55 ΔF/F awake, against 0.03 after a sham stimulus." }, "1 The response", true], "a: accepted. One Inbox item on the plot, already resolved: nobody is asked to do anything");
  h.eq((await pageMarks({ "c-mean-trace": "Accepted", "c-unit-heat": "", "c-amp-base": "", "c-state-pairs": "" }))["c-mean-trace"], "Accepted", "the plot wears the verdict on the page");
  h.eq((await aview()).artifactComments, "0", "an acceptance is a mark, not an open comment");
  // Doubt needs a reason (or not): a composer in the margin.
  await page.keyboard.press("j");
  await reading("c-unit-heat");
  await page.keyboard.press("d");
  await page.waitForSelector('.amargin [data-margin-draft="doubt"] textarea');
  h.ok(await page.evaluate(() => document.activeElement === document.querySelector('.amargin [data-margin-draft="doubt"] textarea')), "d: a doubt asks why, in the margin, with the caret in it");
  await page.keyboard.type("j and k are letters here, not keys: the order looks arbitrary.");
  h.eq((await margin()).card, "c-unit-heat", "letters typed into it are text, not the margin's keys");
  await page.keyboard.down("Control"); await page.keyboard.press("Enter"); await page.keyboard.up("Control");
  await waitFor(page, () => document.querySelector('.amargin .vkey[data-v="doubt"]')?.getAttribute("aria-pressed") === "true" && !document.querySelector(".amargin [data-margin-draft]"), null, { label: "doubted" });
  made = (await notes()).at(-1);
  h.eq([made.text, made.context.targets[0].element.selector, (await ledger(page)).some((e) => e.kind === "resolve" && e.target === made.id)], ["#doubt j and k are letters here, not keys: the order looks arbitrary.", "#c-unit-heat", false], "a doubt is an open Inbox item on the plot, its text beginning #doubt: an agent picks it up like any comment");
  h.eq((await pageMarks({ "c-mean-trace": "Accepted", "c-unit-heat": "1 comment, Doubted", "c-amp-base": "", "c-state-pairs": "" }))["c-unit-heat"], "1 comment, Doubted", "the plot wears the doubt and its comment");
  h.ok(await page.$eval(".amargin .reading .comments", (c) => /j and k are letters here/.test(c.textContent) && !/#doubt/.test(c.textContent)), "the thread is under the plot's notes, in words (the tag is not shown)");
  // A verdict taken back; a comment; from inside the page.
  await page.keyboard.press("k"); await reading("c-mean-trace");
  await page.keyboard.press("a");
  await waitFor(page, () => document.querySelector('.amargin .vkey[data-v="accept"]')?.getAttribute("aria-pressed") === "false", null, { label: "taken back" });
  h.eq((await pageMarks({ "c-mean-trace": "", "c-unit-heat": "1 comment, Doubted", "c-amp-base": "", "c-state-pairs": "" }))["c-mean-trace"], "", "a again takes the acceptance back");
  // Ask's chord sits on the letter of the next-plot key: with the margin's keys live it is still Ask's.
  const askChord = async () => { await page.keyboard.down("Control"); await page.keyboard.down("Shift"); await page.keyboard.press("KeyJ"); await page.keyboard.up("Shift"); await page.keyboard.up("Control"); };
  const askShown = () => !!document.querySelector("[data-ask-surface], .ask-panel");
  await askChord();
  await waitFor(page, askShown, null, { label: "Ask, from the margin" });
  h.eq(await page.$eval(".amargin", (m) => m.dataset.marginCard), "c-mean-trace", "Ask's chord, on the same letter as the next-plot key, opens Ask and leaves the margin where it was");
  await page.keyboard.press("Escape");
  await waitFor(page, () => !document.querySelector("[data-ask-surface], .ask-panel"), null, { label: "Ask closed" });
  at = await centre("#c-amp-base .af-result");
  await page.mouse.click(at.x, at.y);
  await reading("c-amp-base");
  h.ok(await page.evaluate(() => document.activeElement === document.querySelector(".aview iframe")), "(the keyboard is in the page now)");
  await askChord();
  await waitFor(page, askShown, null, { label: "Ask, from inside the page" });
  h.eq(await page.$eval(".amargin", (m) => m.dataset.marginCard), "c-amp-base", "and the same from inside the page");
  await page.keyboard.press("Escape");
  await waitFor(page, () => !document.querySelector("[data-ask-surface], .ask-panel"), null, { label: "Ask closed again" });
  await page.mouse.click(at.x, at.y);
  h.ok(await page.evaluate(() => document.activeElement === document.querySelector(".aview iframe")), "(and the keyboard is back in the page)");
  await page.keyboard.press("c");
  await page.waitForSelector('.amargin [data-margin-draft="comment"] textarea');
  await waitFor(page, () => document.activeElement === document.querySelector('.amargin [data-margin-draft="comment"] textarea'), null, { label: "the caret is in the comment" });
  await page.keyboard.type("Divide by baseline and show whether the relation survives.");
  await page.keyboard.down("Control"); await page.keyboard.press("Enter"); await page.keyboard.up("Control");
  await waitFor(page, () => document.querySelector(".aview")?.dataset.artifactComments === "2", null, { label: "the comment is saved" });
  const asked = (await notes()).at(-1);
  h.eq([asked.text, asked.context.targets[0].element.selector, asked.context.targets[0].element.what], ["Divide by baseline and show whether the relation survives.", "#c-amp-base", "plot"], "c, pressed in the page: a comment on the plot being read");
  await page.keyboard.press("f");
  await page.waitForSelector('.amargin [data-margin-draft="follow"] textarea');
  await page.keyboard.press("Escape");
  await waitFor(page, () => !document.querySelector(".amargin [data-margin-draft]"), null, { label: "Escape drops the draft" });
  h.eq((await notes()).length, before + 3, "f starts a follow-up; Escape drops it and nothing is saved");

  // ---------------------------------------------------------------------------------------------
  h.section("one selection");
  at = await centre('#p-unit-heat [data-af-unit="unit:u07"] rect');
  await page.mouse.click(at.x, at.y);
  await page.waitForSelector('.amargin .unit[data-unit="unit:u07"] .uimg', { timeout: 6000 });
  let unit = await page.$eval('.amargin .unit[data-unit="unit:u07"]', (u) => ({ head: u.querySelector(".uhead .mk-eyebrow").textContent, name: u.querySelector(".uname").textContent, facts: [...u.querySelectorAll(".facts dt")].map((d) => d.textContent), img: u.querySelector(".uimg").src.slice(0, 26), label: u.querySelector(".ulab")?.textContent }));
  h.eq(unit, { head: "unit", name: "Unit 07", facts: ["Depth", "Baseline", "Peak, awake", "Peak, asleep", "Latency"], img: "data:image/svg+xml;base64,", label: "Its own traces: awake, asleep, sham" }, "a press on a unit in a plot: the margin shows which it is, its numbers, and its own plot");
  h.eq((await margin()).card, "c-unit-heat", "and reads the plot it was picked in");
  h.ok(await frame().evaluate(() => document.querySelectorAll('#p-amp-base circle[r="6.5"]').length === 1 && !!document.querySelector("#p-unit-heat rect[stroke]")), "every plot on the page marks the same unit");
  await page.click('.amargin .unit .mk-btn[title^="Keep this one"]');
  await page.waitForSelector('.amargin .unit.pinned[data-unit="unit:u07"]');
  // A live number, in the margin's own text.
  await frame().evaluate(() => document.getElementById("c-unit-heat").scrollIntoView({ block: "start" }));
  await reading("c-unit-heat");
  await page.click(".amargin .reading .result [data-ref]");
  await page.waitForSelector(".amargin .unit:not(.pinned) .ulist .urow");
  unit = await page.$eval(".amargin .unit:not(.pinned)", (u) => ({ head: u.querySelector(".uhead .mk-eyebrow").textContent, rows: u.querySelectorAll(".urow").length }));
  h.eq(unit, { head: "18 units", rows: 18 }, "a number in the notes is live: “18 of 24 units” selects those 18, and lists them");
  h.ok(await frame().evaluate(() => document.querySelectorAll('#p-amp-base circle[r="6.5"]').length === 18), "in every plot");
  h.ok(await page.$('.amargin .unit.pinned[data-unit="unit:u07"]'), "the unit kept earlier stays beside them, to compare");
  await page.click(".amargin .unit:not(.pinned) .urow");
  await page.waitForSelector(".amargin .unit:not(.pinned) .uname");
  h.ok(true, "a row of the list reads that unit");
  await page.click('.amargin .unit:not(.pinned) .hkey[aria-label="Clear the selection"]');
  await page.click('.amargin .unit.pinned .hkey[aria-label="Let go of this one"]');
  await waitFor(page, () => !document.querySelector(".amargin .unit"), null, { label: "the selection is cleared" });
  h.ok(await frame().evaluate(() => document.querySelectorAll('#p-amp-base circle[r="6.5"]').length === 0), "clearing it clears the page");

  // ---------------------------------------------------------------------------------------------
  h.section("review");
  await inMargin();
  await page.keyboard.press("r");
  await waitFor(page, () => document.querySelector('.aview .key[aria-label="Results only"]')?.getAttribute("aria-pressed") === "true", null, { label: "results only" });
  for (let i = 0; i < 40 && !(await frame().evaluate(() => document.documentElement.hasAttribute("data-af-compact"))); i++) await sleep(50);
  const folded = await frame().evaluate(() => ({ on: document.documentElement.hasAttribute("data-af-compact"), heights: [...document.querySelectorAll("[data-af-card]")].map((c) => Math.round(c.getBoundingClientRect().height)), plots: [...document.querySelectorAll(".af-plot")].filter((p) => p.getClientRects().length).length }));
  h.ok(folded.on && folded.plots === 0 && folded.heights.every((x) => x < 130), `r: results only. Every plot is its title and its one sentence (${folded.heights.join(", ")} px)`);
  await page.keyboard.press("r");
  await waitFor(page, () => document.querySelector('.aview .key[aria-label="Results only"]')?.getAttribute("aria-pressed") === "false", null, { label: "the plots are back" });
  await page.click('.amargin [role="tab"]:nth-of-type(3)');
  await page.waitForSelector(".amargin .review");
  h.eq(await page.$eval(".amargin .review .tally .mk-meta", (p) => p.textContent.replace(/\s+/g, " ").trim()), "4 plots · 0 accepted · 1 doubted · 0 to follow up · 3 not judged", "the Review tab: where the reader's verdicts stand");
  h.eq(await page.$$eval(".amargin .review .part .lab", (ls) => ls.map((l) => [...l.querySelectorAll("span:not(.mk-grow)")].map((x) => x.textContent.trim()).join(" "))), ["New since you last looked 0", "Doubted 1", "Not judged yet 3"], "what is new, what is doubted, what is still to judge");
  await page.click('.amargin [role="tab"]:nth-of-type(1)');

  // What is new, and what is not. (The first visit takes everything as seen: come back.)
  h.eq([(await aview()).artifactFresh ?? "0", Object.entries(await marks()).filter(([, m]) => /New|Changed/.test(m))], ["0", []], "a first visit marks nothing as new, whatever the reader does on the page");
  await reopen();
  await sleep(1100);
  h.eq((await aview()).artifactFresh ?? "0", "0", "coming back to a page that has not changed marks nothing");
  await frame().evaluate(() => { window.fluxArtifact.card("c-amp-base", { rev: "rebuilt-by-an-agent" }); });
  await fresh(1);
  h.eq((await markOf("c-amp-base", "Changed, 1 comment")), "Changed, 1 comment", "a plot that differs from what the reader saw, with no hand on the page, was rebuilt: it is marked Changed");
  h.eq(await page.$eval(".aview .notice.fresh", (b) => b.textContent.trim()), "1 new", "and the strip says so");
  at = await centre('#c-unit-heat .af-seg button[data-v="depth"]');
  await page.mouse.click(at.x, at.y);
  await waitFor(page, () => document.querySelector(".aview")?.dataset.artifactView?.includes("unit-heat.sort=depth"), null, { label: "the switch is flipped" });
  const saidBefore = await frame().evaluate(() => document.querySelector("#c-unit-heat .af-result").getAttribute("data-af-src"));
  await frame().evaluate(() => window.fluxArtifact.card("c-unit-heat", { result: "Sorted by depth now: the same 18 of 24 units respond." }));
  await sleep(1300);
  h.eq([(await aview()).artifactFresh, (await marks())["c-amp-base"]], ["1", "Changed, 1 comment"], "a switch the reader flips changes what a plot says: that is not news to them (and the mark that was up stays)");
  // A verdict is on what the plot said, not on its box. It says something else now.
  h.eq((await marks())["c-unit-heat"], "1 comment", "the plot says something else now: it is no longer marked Doubted (the doubt is still an open comment on it)");
  at = await centre("#c-unit-heat .af-keys .af-read");
  await page.mouse.click(at.x, at.y);
  await reading("c-unit-heat");
  await page.waitForSelector(".amargin .reading .earlier");
  const earlier = await page.$eval(".amargin .reading .earlier", (p) => ({ verdict: p.dataset.earlier, text: p.textContent.replace(/\s+/g, " ").trim(), show: !!p.querySelector("button") }));
  h.eq([earlier.verdict, earlier.text.replace(/^You doubted this( on [^,]+)?,/, "You doubted this,").replace(/ ?Show that view$/, ""), await page.$eval('.amargin .vkey[data-v="doubt"]', (b) => b.getAttribute("aria-pressed")), earlier.show],
    ["doubt", "You doubted this, when it read: 18 of 24 units respond; the other six stay within the sham range.", "false", true], "the margin says what was doubted, in the plot's own words of then, and offers the view it was said on");
  await page.click(".amargin .reading .earlier button");
  await waitFor(page, () => !document.querySelector(".aview")?.dataset.artifactView?.includes("unit-heat.sort=depth") && !document.querySelector(".amargin .reading .earlier button"), null, { label: "the page goes to the view the doubt was made on" });
  h.eq((await margin()).card, "c-unit-heat", "Show that view takes the page there, and the margin stays on the plot");
  at = await centre('#c-unit-heat .af-seg button[data-v="depth"]');
  await page.mouse.click(at.x, at.y);
  await waitFor(page, () => document.querySelector(".aview")?.dataset.artifactView?.includes("unit-heat.sort=depth"), null, { label: "and back to the depth order" });
  // (Bringing the switch into view scrolled the page, and the margin follows a scroll: say which plot is meant.)
  at = await centre("#c-unit-heat .af-keys .af-read");
  await page.mouse.click(at.x, at.y);
  await reading("c-unit-heat");
  await inMargin();
  await page.keyboard.press("a");
  h.eq(await markOf("c-unit-heat", "1 comment, Accepted"), "1 comment, Accepted", "a: what it says now is accepted");
  const doubtId = (await notes()).find((n) => /^#doubt j and k/.test(n.text)).id;
  h.ok(!(await ledger(page)).some((e) => (e.kind === "resolve" || e.kind === "archive") && e.target === doubtId) && !(await page.$(".amargin .reading .earlier")), "the doubt on what it said before is left as it was: a verdict on one sentence does not take back a verdict on another");
  await frame().evaluate((src) => window.fluxArtifact.card("c-unit-heat", { result: src }), saidBefore);
  h.eq(await markOf("c-unit-heat", "1 comment, Doubted"), "1 comment, Doubted", "when the plot says again what was doubted, it is Doubted again");
  await page.click(".aview .notice.fresh");
  await reading("c-amp-base", "the notice goes to it");
  h.ok(await page.$eval(".amargin .reading .meta", (m) => /Changed since you last looked/.test(m.textContent)), "the margin says it changed since the reader last looked");
  await fresh(0);
  h.ok(true, "reading it for a moment is having seen it");
  // A stored record from before a rebuild: one plot new, one changed.
  const seenKey = await page.evaluate(() => Object.keys(localStorage).find((k) => k.startsWith("flux.artifact.seen:") && k.includes("study")));
  const stored = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), seenKey));
  h.ok(Object.keys(stored).length === 4 && Array.isArray(stored["c-unit-heat"]) && stored["c-unit-heat"].length >= 2, "what the reader has seen is kept per plot, with the states they have seen it in");
  delete stored["c-state-pairs"]; stored["c-mean-trace"] = ["an-older-build"];
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [seenKey, JSON.stringify(stored)]);
  await reopen();
  await fresh(2);
  h.eq([await markOf("c-mean-trace", "Changed"), await markOf("c-state-pairs", "New"), await page.$eval(".aview .notice.fresh", (b) => b.textContent.trim())], ["Changed", "New", "2 new"], "coming back after a rebuild: the plot that is new and the one that changed are marked, on the page and in the strip");
  await page.click(".aview .notice.fresh");
  await page.waitForSelector(".amargin .review");
  h.eq(await page.$$eval(".amargin .review .part:first-of-type [data-card-row]", (rows) => rows.map((e) => `${e.dataset.cardRow}:${e.querySelector(".mark").textContent}`)), ["c-mean-trace:Changed", "c-state-pairs:New"], "several: the notice opens the list of them");
  await inMargin();
  await page.keyboard.press("n");
  await reading("c-state-pairs", "n: the next new one");
  h.eq((await margin()).tab, "reading", "n steps to the next plot that is new or changed, and reads it");
  await page.click('.amargin [role="tab"]:nth-of-type(3)');
  await page.click(".amargin .review .lab.fresh .link");
  await fresh(0);
  h.eq([await markOf("c-mean-trace", ""), await markOf("c-state-pairs", "")], ["", ""], "Mark all seen clears them");
  await page.click('.amargin [role="tab"]:nth-of-type(1)');
  // A rebuilt page reloads under the reader's hands. A click that lands while it is still filling
  // in (here its loading screen is held up, so the moment is not left to chance) must not turn
  // the rebuild into "the reader's doing": the marks would be lost without a word.
  const again = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), seenKey));
  again["c-mean-trace"] = ["an-older-build"];
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [seenKey, JSON.stringify(again)]);
  const held = await page.evaluateOnNewDocument(() => {
    if (!location.pathname.includes("/__flux-dev/artifacts/serve/")) return;
    document.addEventListener("DOMContentLoaded", () => { const d = document.createElement("div"); d.id = "loading"; d.style.display = "none"; document.body.appendChild(d); });
  });
  await reopen();
  await page.removeScriptToEvaluateOnNewDocument(held.identifier);
  h.ok(await frame().evaluate(() => !!document.getElementById("loading")), "(the page is held as still loading)");
  at = await centre("#c-amp-base .af-title");
  await page.mouse.click(at.x, at.y);
  await frame().evaluate(() => window.fluxArtifact.card("c-amp-base", { result: "Filled in while the reader's hand was on the page." }));
  await sleep(300);
  await frame().evaluate(() => document.getElementById("loading").remove());
  await fresh(2);
  h.eq([await markOf("c-mean-trace", "Changed"), await markOf("c-amp-base", "Changed, 1 comment")], ["Changed", "Changed, 1 comment"], "a click that lands while a rebuilt page is still filling in loses nothing: what the rebuild changed is marked");
  await inMargin();
  await page.click('.amargin [role="tab"]:nth-of-type(3)');
  await page.click(".amargin .review .lab.fresh .link");
  await fresh(0);
  await page.click('.amargin [role="tab"]:nth-of-type(1)');

  // ---------------------------------------------------------------------------------------------
  h.section("the tray");
  await frame().evaluate(() => document.getElementById("c-mean-trace").scrollIntoView({ block: "start" }));
  await reading("c-mean-trace");
  await inMargin();
  await page.keyboard.press("t");
  await page.waitForSelector("section.tray [data-tray-item] img", { timeout: 8000 });
  await frame().evaluate(() => document.getElementById("c-state-pairs").scrollIntoView({ block: "start" }));
  await reading("c-state-pairs");
  await inMargin();
  await page.keyboard.press("t");
  await waitFor(page, () => document.querySelectorAll("section.tray [data-tray-item] img").length === 2, null, { label: "two plots in the tray", timeout: 8000 });
  const tray = await page.evaluate(() => ({
    ids: [...document.querySelectorAll("section.tray [data-tray-item]")].map((e) => e.dataset.trayItem), count: document.querySelector("section.tray .count").textContent.trim(),
    boxes: [...document.querySelectorAll("section.tray [data-tray-item]")].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width)]; }),
    pics: [...document.querySelectorAll("section.tray [data-tray-item] img")].map((i) => i.naturalWidth > 100 && i.getBoundingClientRect().height > 60),
    under: document.querySelector("section.tray").getBoundingClientRect().top >= document.querySelector(".aview iframe").getBoundingClientRect().bottom - 1, key: document.querySelector('.aview .key[aria-label="Tray"] .n')?.textContent,
  }));
  h.eq([tray.ids, tray.count, tray.key, tray.pics], [["c-mean-trace", "c-state-pairs"], "2 plots", "2", [true, true]], "t puts the plot being read in the tray: two plots from different sections, each as a picture");
  h.ok(tray.boxes[0][1] === tray.boxes[1][1] && tray.boxes[1][0] > tray.boxes[0][0] + tray.boxes[0][2] - 2 && tray.under, "side by side, under the page, staying put while it scrolls");
  await page.click('section.tray [data-tray-item="c-mean-trace"] button.t');
  await reading("c-mean-trace", "a plot in the tray goes to it on the page");
  h.ok(true, "a plot in the tray goes back to it on the page");
  await page.click('section.tray .mk-btn[title^="Ask the agent"]');
  await page.waitForSelector(".amargin [data-margin-draft] textarea");
  h.ok(await page.$eval(".amargin [data-margin-draft] textarea", (ta) => /c-mean-trace|Does the stimulus evoke/.test(ta.value) && /Within a unit|c-state-pairs/.test(ta.value)), "“Ask what these say together” drafts the question, naming both plots");
  await page.keyboard.press("Escape");
  await page.click('section.tray [data-tray-item="c-state-pairs"] .k[aria-label="Take out of the tray"]');
  await waitFor(page, () => document.querySelectorAll("section.tray [data-tray-item]").length === 1, null, { label: "one left" });
  await page.click('section.tray .x[aria-label="Close the tray"]');
  await waitFor(page, () => !document.querySelector("section.tray"), null, { label: "the tray closes" });
  h.eq(await page.$eval('.aview .key[aria-label="Tray"] .n', (n) => n.textContent), "1", "closed, the tray keeps its plots");

  // ---------------------------------------------------------------------------------------------
  h.section("an answer lands where it was asked");
  await agent([{ kind: "claim", target: asked.id }]);
  h.eq((await pageMarks({ "c-mean-trace": "", "c-unit-heat": "1 comment, Doubted", "c-amp-base": "heron is on it, 1 comment", "c-state-pairs": "" }))["c-amp-base"], "heron is on it, 1 comment", "an agent that takes a comment is named on the plot");
  // The agent's rebuild: a new plot after the one that was asked about, made to answer it.
  await frame().evaluate((id) => {
    const card = document.createElement("article");
    card.className = "af-card"; card.id = "c-amp-norm"; card.setAttribute("data-af-card", "");
    card.innerHTML = '<div class="af-plot" id="p-amp-norm"><svg data-af-plot viewBox="0 0 200 80" width="200" height="80"><circle cx="40" cy="40" r="6"></circle></svg></div>';
    document.getElementById("c-amp-base").after(card);
    window.fluxArtifact.card("c-amp-norm", { title: "Does it survive dividing by baseline?", result: "No: divided by baseline, the relation is gone (r = 0.08).", status: "null", answers: [id], since: new Date().toISOString().slice(0, 10), shows: "Response over baseline, per unit.", means: "The raw relation was a scale effect.", confidence: "medium" });
  }, asked.id);
  await agent([{ kind: "reply", target: asked.id, id: "r-heron-2", author: { kind: "agent", name: "heron" }, text: "It does not survive: see [the new plot](#c-amp-norm)." }]);
  await waitFor(page, () => document.querySelector(".aview")?.dataset.artifactCards === "5", null, { label: "five plots" });
  await fresh(1);
  h.eq((await pageMarks({ "c-mean-trace": "", "c-unit-heat": "1 comment, Doubted", "c-amp-base": "heron is on it, 1 comment", "c-state-pairs": "", "c-amp-norm": "Answers your comment, New" }))["c-amp-norm"], "Answers your comment, New", "the plot made to answer a comment sits under the one that was asked about, marked as the answer, and new");
  await frame().evaluate(() => document.getElementById("c-amp-base").scrollIntoView({ block: "start" }));
  await reading("c-amp-base");
  const answer = await page.$eval(`.amargin .reading .comments`, (c) => ({ by: c.querySelector(".answer")?.textContent.replace(/\s+/g, " ").trim(), reply: [...c.querySelectorAll(".msg")].map((m) => m.querySelector(".who").textContent) }));
  h.eq([/^Answered by\s*Does it survive dividing by baseline\?/.test(answer.by ?? ""), answer.reply], [true, ["You", "heron"]], "the comment's thread says which plot answers it, and carries the agent's reply");
  await page.click(".amargin .reading .comments .answer");
  await reading("c-amp-norm", "the thread's link goes to the answer");
  h.ok(await page.$eval(".amargin .reading", (m) => /^No: divided by baseline/.test(m.querySelector(".result").textContent) && m.querySelector(".meta .status").textContent === "null result"), "and the margin reads the answer");

  // ---------------------------------------------------------------------------------------------
  h.section("closed, and a page without the standard");
  await inMargin();
  await page.keyboard.down("Alt"); await page.keyboard.press("KeyR"); await page.keyboard.up("Alt");
  await waitFor(page, () => !document.querySelector(".amargin"), null, { label: "Alt+R closes the margin" });
  const wide = await page.$eval(".aview iframe", (f) => f.getBoundingClientRect().width);
  h.ok(wide > widths.frame + 250, "Alt+R closes the margin: the page takes the room");
  await frame().evaluate(() => document.getElementById("c-mean-trace").scrollIntoView({ block: "start" }));
  at = await centre("#c-mean-trace .af-title");
  await page.mouse.click(at.x, at.y);
  const count = (await notes()).length;
  await page.keyboard.press("a"); await page.keyboard.press("d");
  await sleep(300);
  h.ok((await notes()).length === count && !(await page.$(".amargin")), "with the margin closed its keys are the page's own again");
  await page.keyboard.down("Alt"); await page.keyboard.press("KeyR"); await page.keyboard.up("Alt");
  await page.waitForSelector(".amargin");
  h.eq((await margin()).tab, "reading", "Alt+R, pressed in the page, opens it again");
  await page.click('.aview .key[aria-label="Back to the document"]');
  await waitFor(page, () => !document.querySelector(".aview"), null, { label: "back to the document" });
  await page.evaluate(() => { [...document.querySelectorAll("[data-artifact-row]")].find((e) => e.querySelector(".a-title")?.textContent === "Growth explorer").click(); });
  await waitFor(page, () => document.querySelector(".aview")?.dataset.artifactReady === "true", null, { label: "a plain page" });
  await sleep(400);
  h.ok(await page.evaluate(() => !document.querySelector(".amargin") && !document.querySelector('.aview .key[aria-label="Reading margin"]') && !!document.querySelector('.aview .key[aria-label="Comments on this artifact"]')), "a page that is not built to the standard has no reading margin and no keys for one; comments work as before");
  h.eq(realErrors(page), [], "no errors in the console");
} catch (e) {
  h.fail(`${e?.stack || e}`);
}
await h.done(async () => { await browser.close(); });
