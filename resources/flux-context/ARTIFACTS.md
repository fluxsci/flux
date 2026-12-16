# Artifacts and the Flux Artifact Standard (stock — shipped with Flux, do not edit)

An **artifact** is an HTML page that you write and the user reads in Flux (Paper → Files →
Artifacts): most often an exploratory data analysis, also an explainer, a comparison or a
report. The **Flux Artifact Standard** is what such a page is built to. A page that follows it
gets, with no code of yours: a reading margin beside the page that explains the
plot the user is at, comments and verdicts on each plot, marks on what is new since they last
looked, one selection across every plot, and a tray to compare plots.

Read this before you make or change an artifact. Commands are written `flux …`; use the
launcher from your connect brief (`"{{FLUX_CLI}}"`).

## 1 · What the user sees, so you know what you are writing for

- **The page** stays compact: per plot a title, ONE sentence that carries the result, the
  controls and the plot. Nothing else.
- **The reading margin** (right of the page) follows the plot they scroll to and shows what you
  wrote about it, in two blocks that are never mixed: **What it shows** and **What I think it
  means**, then how it was computed and the exact numbers. Clicking a point shows that unit.
- **Keys on a plot**: accept `a`, doubt `d`, follow up `f`, comment `c`. Doubts, follow-ups and
  comments reach you as Inbox items that name the plot. A verdict is on **what the plot said**:
  when its result sentence reads differently (you rebuilt it, or the page shows another
  dataset), the plot is no longer accepted, and the margin says what was accepted before.
- **Review**: plots you added or changed since they last looked are marked New / Changed; a plot
  that answers a comment says so. "Results only" folds the page to one sentence per plot.
- **Tray**: plots set side by side; one click asks you what they say together.

The prose you write is therefore read far more than in an ordinary report. Write it for a
scientist deciding whether to believe the plot.

## 2 · Start, check, hand over

```
flux artifacts                          # the project's artifacts and the two folders they live in
flux artifact-new <folder> --title "…"  # a worked example to replace, plus the kit
flux artifact-check <folder>            # load it headlessly and report every problem
flux artifact-check <folder> --shot /tmp/page.png   # …and a picture: LOOK at what you made
flux artifact-check <folder> --view "?exp=b" --card c-gain --shot /tmp/card.png   # one state, one card
```

Put the folder in `<project>/artifacts/` or in the folder linked to the project (`flux
artifacts` prints both). A folder with an `index.html` is one artifact; other `.html` files in
it are its further pages.

| File | What it is | Written by |
|---|---|---|
| `index.html` | Layout: the hero, the sections, one card per plot. | you |
| `notes.js` | Every word about the plots (section 4). | your build script |
| `data.js` (or your own data files) | The data the plots draw. | your build script |
| `page.js` | Draws the plots; declares controls and units. | you |
| `flux-artifact.css`, `flux-artifact.js` | The kit. Never edit; `flux artifact-new <folder> --update` replaces them. | Flux |
| `README.md` | The command that rebuilds the page. Flux quotes it to the next agent. | you |

Flux shows a page **offline**: it may load only files in its own folder. No CDN, no web fonts,
no `fetch` to the network. Copy libraries in (`--plotly` copies a `plotly.min.js`). Files load by
relative path; a `<script>` data file is the simplest way to carry data.

Run `artifact-check` after every rebuild. It fails on script errors, a page that never finishes
loading, a card with no id / title / result / "shows" note, an empty plot, or a link to a card
that does not exist; it warns on a missing "means" note and on notes older than their data. Fix
every problem before you tell the user the page is ready, and look at the picture.

The check loads ONE view and reads it; it cannot click. Run it once per dataset or state that
changes what the cards say (`--view`). A picture of the whole page stops at 16000 px (the check
says so): use `--card <id>` for a plot further down, `--compact` for the page as results only.

## 3 · The page: sections and cards

```html
<html lang="en" data-flux-artifact="1">
<body class="af-body">
<header class="af-top"><div class="af-inner"><span class="af-brand">Title</span><nav>…</nav></div></header>

<section class="af-hero" data-af-page>          <!-- the page as a whole -->
  <div class="af-eyebrow">What · which data · date</div>
  <h1>The question the page answers</h1>
  <p class="af-lede">The answer, in one short paragraph.</p>
  <ul class="af-findings" data-af-findings="c-state-pairs c-amp-base"></ul>   <!-- filled from those cards -->
</section>

<main class="af-main">
  <h2 id="s-size" data-af-section><span class="af-n">2</span>What sets its size</h2>
  <p class="af-sub">One line on what the section asks.</p>

  <article class="af-card" id="c-state-pairs" data-af-card>   <!-- one card = one plot, or one set of panels making one point -->
    <div class="af-plot" id="p-state-pairs"></div>
  </article>
</main>
<script src="flux-artifact.js"></script><script src="data.js"></script><script src="notes.js"></script><script src="page.js"></script>
```

Rules:

1. **One card, one point.** A card is one plot, or a few panels that together make one point.
   If a card needs two result sentences, it is two cards.
2. **A card's `id` is its address, for ever.** Name it for what it shows (`c-latency-by-depth`),
   never by number (`c-3`). Comments, verdicts and "new" marks are filed under it. Never rename
   or reuse an id; a card you retire takes its id with it. Ids: a letter, then letters, digits,
   `-` or `_`.
3. **Sections** are headings (or containers) with an `id` and `data-af-section`; the cards after
   a heading belong to it. The hero carries `data-af-page`.
4. **Only the title, the result sentence, the controls and the plot are on the page.** Captions,
   method notes and interpretation go in the notes, which the margin shows. Do not put a
   paragraph under a plot.
5. **The findings list** in the hero is the page's summary: one line per finding, a status pill,
   a link to the card. Do not write it: `data-af-findings="c-a c-b"` has the kit fill it from
   those cards' own result sentences and statuses, in that order, and keep it current (no ids:
   every card that has a status). A summary written by hand drifts from the plots; this one
   cannot. Keep it to the handful of results the page is for.
6. **A card that does not apply** to what the page shows now (no trains in this experiment)
   gets the `hidden` attribute. It is then not on the page: not counted, not listed, not
   checked. Keep its `id` and `data-af-card`; take `hidden` off when it applies again.
7. **What is not a result** and still has to be on the page (a paragraph introducing a section,
   a box explaining a method) is marked `af-sub` or `data-af-detail`: "Results only" hides it.

Layout classes: `af-grid2`, `af-grid3`, `af-grid4`, `af-grid21`, `af-grid12` (cards or panels
side by side), `af-panel` (a small label over a panel), `af-legend` (a legend outside the data:
`<span><i style="background:…"></i>label</span>`), `af-tiles`/`af-tile` (headline numbers),
`af-table`, `af-kv`, `af-idea` (a boxed aside), `af-pill` with `af-holds` / `af-tentative` /
`af-null` / `af-open` / `af-caution`, `af-loading` (remove it when the page has drawn).

## 4 · What every card says: `notes.js`

```js
fluxArtifact.notes({
  "c-state-pairs": {
    title: "Is the response smaller asleep in every unit?",
    result: "All 18 responders respond less asleep, by a median factor of **0.62**.",
    status: "holds",
    shows: "Each line joins one responding unit's awake peak (orange) to its asleep peak (blue).",
    means: "Sleep scales the response down by about the same factor in every unit (0.46 to 0.72) and takes none below threshold. That is a change of gain, not a loss of responding units.",
    confidence: "medium",
    how: "Asleep peak / awake peak for each responding unit; median and range across the 18.",
    facts: [["Median ratio", "0.62"], ["Range", "0.46 to 0.72"], ["Smaller asleep", "18 of 18"]],
  },
  "s-size": { means: "What the cards of this section say together." },
  "@page":  { shows: "What the page covers.", means: "What it adds up to.", confidence: "medium" },
}, { rev: DATA.rev });
```

Have the build script that writes the data write this file too, from the same numbers, so the
prose cannot drift from the plots.

| Field | Required | What to write |
|---|---|---|
| `title` | yes | The **question** the plot answers. |
| `result` | yes | **One sentence that carries the answer**, with its key number. It is all the page shows, and all that remains in "Results only". It must stand alone. Aim for under 30 words: the answer and the one number that carries it. The n, the test and the interval go in `facts`. |
| `status` | for a claim | `holds` (you would defend it), `tentative` (suggestive; say what is missing), `null` (looked for, not found), `open` (not yet interpretable). A card that claims nothing (a table of what was recorded, an overview of the session) has no status: leave it out. |
| `shows` | yes | **What the plot is and what it literally shows.** Axes and units, what one mark is, what each colour is, what the bands are, what a control changes. No interpretation. A reader who has never seen the plot can read it after this. |
| `means` | yes | **What you think it says.** Your reading, in the first person where it helps; why; what else could produce the same picture; what would change your mind. Keep it apart from `shows`: the user must be able to accept the description and reject the reading. |
| `confidence` | with `means` | `low`, `medium`, `high`: in your reading, not in the data. |
| `how` | when not obvious | Inputs, exclusions, the statistic, corrections, n. |
| `facts` | when there are numbers | `[label, value]` pairs: the exact values behind the sentence. |
| `rev` | yes | A stamp of the data behind the card (a date, a hash). Change it only when that data changes: a new `rev` marks the card **Changed**. Data with no build stamp: a short hash of the data file's text. |
| `since` | on a new card | The date you added it (`2026-12-15`). |
| `answers` | on a card made for a comment | The Inbox item ids it answers (section 8). |

Writing the two notes well:

- `shows` — "Each dot is a unit: its baseline (x) against its awake peak (y). Orange dots
  respond, violet ones do not; the dashed line is the response threshold (3 SD of the sham)."
  Not: "This plot shows the relationship between baseline and response" (says nothing), and not
  "Units with higher baseline respond more" (that is a reading).
- `means` — "Size scales with baseline, which is what a multiplicative gain would give. It is
  also what expression level alone would give. I would not read this as biology until the
  response is divided by baseline." Not: "This is an interesting and robust result."
- Say the weakest point yourself. A `tentative` or `null` card with an honest `means` is worth
  more to the user than a confident one they later have to doubt.
- Short paragraphs. The text is Markdown, and only this much of it: a blank line starts a new
  paragraph; a block whose every line starts `- ` (or `1.`) is a list; `**bold**`, `*italic*`,
  `` `code` ``, links; `<sup>…</sup>` and `<sub>…</sub>` for an exponent or an index
  (p = 10<sup>-5</sup>, F<sub>0</sub>). Any other HTML is shown as the characters you typed.

`fluxArtifact.card(id, {…})` (and `notes`, which calls it) changes only the fields you give, so a
card can be filled in from several places. To take something off, give it empty: `means: ""`
removes that note, `facts: []` the numbers, `status: ""` the status. A card that is described
again for another dataset must be given every field again, or it keeps the other dataset's words.

Links inside any text: `[the scatter](#c-amp-base)` goes to a card; `[asleep only](?state=asleep)`
sets the page's state; `[18 of 24 units](unit:u01,u02,…)` is a **live number** (section 5).

## 5 · Units, one selection, live numbers

A **unit** is one of the things the page is about: a synapse, a neuron, a trial, a recording.
Declare each kind once; then a click on one, in any plot, selects it in every plot and shows it
in the margin.

```js
fluxArtifact.units.define("unit", {
  noun: "unit", plural: "units",
  label: function (id) { return "Unit " + id; },
  facts: function (id) { return [["Depth", byId[id].depth + " µm"], ["Latency", byId[id].latency + " ms"]]; },
  panels: function (id) {            // its own small plots, drawn in the margin
    return [{ label: "Its traces", data: [/* Plotly traces */], layout: {}, height: 200 }];
    // or a picture you drew yourself: { label, svg: "<svg …>", width: 380, height: 190 }
  },
  view: function (id) { return "?unit=" + id + "#c-one-unit"; },   // where on the page this unit is shown in full
});
```

- **Selecting.** Mark an element with `data-af-unit="unit:u05"` and a click on it selects that
  unit. From a Plotly click, call `fluxArtifact.select("unit", [id], { card: "c-unit-heat" })`.
- **Showing the selection.** `fluxArtifact.on("select", function (s) { … })` gives `{kind, ids, card}`
  (`card`: the card the click was in, when it came from one); redraw or mark. It is called
  before `select()` returns. `select(kind, ids, {silent: true})` marks without opening the unit
  in the margin; `select(kind, [])` clears. `fluxArtifact.plotly.markPoints(plot, ids)` marks the points whose `customdata` is
  one of the ids; `fluxArtifact.plotly.markRows(plot, ys)` marks rows of a heat map.
  `fluxArtifact.units.selected()` is the selection now.
- **Live numbers.** Any count in your prose should name what it counts:
  `[18 of 24 units](unit:u01,u02,…)` in a note, or
  `<span data-af-ref="unit:u01,u02">18 of 24 units</span>` in the page. Clicking it selects
  exactly those units in every plot, so the user can see which they are. A live number can
  name about 150 ids (1200 characters after the colon; the kind is at most 31 characters).
  For a larger set write the count as plain text.

## 6 · Controls, and the view in the address

```js
var ctl = fluxArtifact.controls("c-mean-trace", [
  { name: "state", label: "State",
    options: [{ value: "awake", label: "Awake" }, { value: "asleep", label: "Asleep" },
              { label: "By depth", ask: "Split the mean response by recording depth." }],
    onChange: draw },
]);
ctl.state.get();   // "awake"
```

- Use `fluxArtifact.controls` for every switch, so they look and behave the same on every page.
  More than six options become a menu.
- **Every control is in the address** (`?mean-trace.state=asleep`). That is what lets a comment
  record exactly what was on screen, lets you link to a view, and brings the user back to it
  after a rebuild. Keep any other state of yours there too: `fluxArtifact.state.define(key, default)`,
  `.get(key)`, `.set(key, value)`, `.on(key, fn)`. Never keep view state only in a variable.
- **A link to a view** (`[asleep, by depth](?state=asleep&sort=depth#c-unit-heat)`) sets the
  keys it names and returns every other key to its default, so it always lands on the same
  view; name every key the target depends on (the dataset too). A link that is only `#c-id`
  goes there and leaves the view alone. A unit's `view(id)` follows the same rule.
- **Switches the page already has** (a page brought to the standard keeps its own): do not
  rebuild them, bind them. The address, a link and Flux then drive them like the kit's own.

  ```js
  fluxArtifact.state.define("exp", "mouse1", { values: ["mouse1", "mouse2"] });
  fluxArtifact.state.on("exp", function (v) { paintMySwitch(v); loadAndDraw(v); });   // a link, a reload or Flux set it
  mySwitch.onchange = function () { fluxArtifact.state.set("exp", mySwitch.value); }; // the reader set it
  loadAndDraw(fluxArtifact.state.get("exp"));                                         // what the address asked for
  ```
- **An option you have not computed** carries `ask` in place of `value`. It is drawn as "+ By
  depth"; clicking it opens a request to you on that card, ready to send. Offer the obvious
  next cuts this way instead of computing everything up front.

## 7 · Plots

- **Four roles, always the same colours**: `data` (what was measured, orange), `comp` (what it
  is compared with, blue), `null` (the sham, shuffle or chance: violet, and nothing else is ever
  violet), `ref` (a reference line or a caution, red). Read them with
  `fluxArtifact.plotly.token("data")`. Sequential and diverging scales: `fluxArtifact.plotly.sequential`,
  `.diverging`, with `fluxArtifact.plotly.scale(stops)` for a Plotly `colorscale`.
- **Plotly**: `fluxArtifact.plotly.plot(target, traces, layout)` draws in the house theme (no
  built-in legend, quiet margins); `fluxArtifact.plotly.axis({title: "…"})` for an axis;
  `fluxArtifact.plotly.band(x, lo, hi, color)` for an interval. Put the legend outside the data
  (`af-legend`).
- **Your own SVG or canvas**: mark it `data-af-plot` so the tray can take its picture. Draw at
  the container's real width so type is the same size in every plot.
- Label axes with units. Show the null in the plot whenever there is one. Show n.
- Give every plot container an `id` and a height before it draws, so the page does not jump.
- **A plot sized in code** must be drawn again when the room changes:
  `fluxArtifact.on("layout", redraw)` is called when "Results only" is switched or the kit's own
  reading pane opens or closes (`{pane, compact}`); a window resize is the browser's own event.
  Plotly plots with `responsive: true` need nothing.

## 8 · Answering the user

Items reach you through the Inbox (REVIEW.md). An item on an artifact names the page (`path`),
the view (`view`), and what it is on. On a card that is `element.selector`, `#c-state-pairs`
(the card's id), with `element.said`: the card's result sentence **as the user saw it**. Answer
what they saw. If the card says something else now, either you have rebuilt it since or they
were on another dataset: `view` tells you which.

- **A comment or request on a plot.** Do the work, then put the answer **where it was asked**:
  a new card directly after the one commented on, in the same section, with
  `answers: ["<item id>"]` and `since: "<today>"`. Flux marks it "Answers your comment" and New,
  and the thread links to it. Do not answer by silently changing the old card: the user would
  not see what changed. Change the old card only if it was wrong; then give it a new `rev`.
- **Reply in the thread** with one or two sentences and a link to the plot:
  `[the normalised plot](#c-amp-norm)`. Then resolve the item.
- **`#doubt …`** is a verdict: the user does not believe that result. The words after it say
  why, when they gave a reason. Treat it as the most important kind of item: find out whether
  they are right, add the check as a new card that answers it, and say plainly in `means` what
  it showed.
- **`#follow-up …`** asks you to take that result further. Same mechanics.
- **`#accept`** arrives already resolved. Nothing to do; do not reply.
- **"What do these say together?"** names several cards (from the tray, or a section). Answer in
  the thread, and if the answer is a result, add a card for it.
- **An option the user asked for** (an `ask` control): compute it, make it a real option
  (`value`), and reply with a link to the view: `[by depth](?mean-trace.state=depth#c-mean-trace)`.

Rebuild in place. The open page reloads by itself and stays on the user's view; a card keeps
its comments and verdicts because it keeps its id.

## 9 · Rebuilding without lying

- **`rev`** is how the user is told what changed. Stamp each card with the data it was built
  from; bump it only for cards whose data changed. A blanket new `rev` on every rebuild marks
  the whole page Changed and teaches the user to ignore the mark.
- **A note is stamped with the `rev` it was written for.** If you rebuild data and reuse old
  prose, pass the prose's own stamp as `noteRev`; Flux then tells the user the note was "written
  before the last rebuild". Better: rewrite the prose from the new numbers.
- Never change a number in the plot without changing it in `result`, `means` and `facts`.
- To withdraw a result, keep the card, set `status: "null"` or `"open"`, and say in `means` what
  was wrong. Removing a card removes the user's verdict on it.

## 10 · One page, several datasets

A page that shows one analysis for several experiments, animals or sessions keeps **one card
per question, with the same id in every dataset**. The dataset is a key of the view
(`?exp=mouse2`), bound as in section 6.

- When the dataset changes, describe every card again in full from that dataset's numbers:
  title, result, status, notes, facts and `rev` (the dataset's name plus its data stamp does).
  The same card may hold in one dataset and be a null result in the other; say what is true of
  the one on screen.
- The user reviews each dataset on its own. A verdict is filed with the sentence it was given
  on (`element.said`) and the view, so what they accepted in one dataset is not shown as
  accepted in the other, and the Review tally counts the dataset on screen.
- A switch the user flips is never news: only a rebuild marks cards New or Changed. Bump a
  card's `rev` only when ITS data changed, per dataset.
- A card with nothing to show in a dataset is `hidden` (section 3, rule 6). A card that exists
  but cannot be computed (no responders) stays, says so in its result, and has status `open`.
- Check every dataset: `flux artifact-check <folder> --view "?exp=mouse2"`.

## 11 · Bringing an existing page to the standard

A page with its own stylesheet can take the behaviour without changing its look: the kit's
base type applies only under `<body class="af-body">`.

1. `flux artifact-new <folder> --update` writes the kit's two files into the page's folder
   and touches nothing else.
2. Load `flux-artifact.css` after your stylesheet and `flux-artifact.js` before your scripts; set
   `data-flux-artifact="1"` on `<html>`.
3. Mark each plot's container `data-af-card` with a stable `id`; mark section headings
   `data-af-section` (they need an `id`); mark the hero `data-af-page`.
4. Move captions and method paragraphs out of the page into `notes.js` (`shows` / `means` /
   `how`); leave a title and one result sentence. What must stay beside the cards (a section's
   introduction, a method box) gets `data-af-detail`, so "Results only" hides it.
5. Bind the page's own switches to `fluxArtifact.state` (section 6) so the view lives in the
   address; declare the units; turn counts into live numbers.
6. Where the numbers are computed in the page (not by a build script), write each card's words
   there: call `fluxArtifact.card(id, {result, status, means, facts, rev})` at the end of the
   function that draws it, from the same variables. Keep what never changes (`title`, `shows`)
   in `notes.js`.
7. Replace a hand-written summary with `data-af-findings` (section 3, rule 5).
8. `flux artifact-check <folder> --shot …` until it is clean, in every dataset.

The kit also recognises common names without the `af-` prefix inside a card: `.plot` (a plot
container), `.head` / `.title` (the card's head and title), `.panel-label`. When it writes a
title into an element of yours it marks that element `data-af-title`, which is how Flux finds
it; a title you write yourself needs that attribute (or the class `af-title`).

The page must still work when opened as a plain file, where the kit draws its own reading pane
(`fluxArtifact.hosted` is `false`): `fluxArtifact.read(id)` opens it on a card, `fluxArtifact.closeReading()`
closes it.

## 12 · Reference

**Attributes (the DOM is the record; the kit only writes these for you)**

| Where | Attribute | Meaning |
|---|---|---|
| `<html>` | `data-flux-artifact="1"` | The page follows the standard. |
| card | `data-af-card`, `id` | A card and its address. |
| card or section | `hidden` | Not on the page now (it does not apply to the dataset shown). |
| card | `data-af-link` | The word for its link in the findings list (default "Plot": "Table", say). |
| card | `data-af-rev`, `data-af-since`, `data-af-status`, `data-af-answers` | As in section 4. |
| in a card | `.af-title` / `[data-af-title]`, `.af-result` / `[data-af-result]` | Title and result sentence. |
| in a card, section or the page | `<script type="text/markdown" data-af-note="shows\|means\|how" data-af-rev data-af-confidence>` | A note. |
| in a card or the page | `<script type="application/json" data-af-facts>` | `[{"k": label, "v": value}]`. |
| heading or container | `data-af-section`, `id` | A section. |
| hero | `data-af-page` | The page as a whole. |
| a list | `data-af-findings="id id …"` | The findings list, filled from those cards (none named: every card with a status). |
| any element | `data-af-detail` (or class `af-sub`) | Not a result: hidden in "Results only". |
| any element | `data-af-unit="kind:id"` | Clicking it selects that unit. |
| any element | `data-af-ref="kind:id,id"` or `"card:<id>"` | A live number, or a link to a card. |
| plot | `data-af-plot` (on your own `<svg>` / `<canvas>`) | A plot the tray can picture. |

**`window.fluxArtifact`**

| Call | Does |
|---|---|
| `notes(map, defaults)` · `card(id, spec)` | Say what cards are (section 4). `id` may be a section id or `"@page"`. |
| `controls(card, specs)` | The card's switches, bound to the address (section 6). |
| `state.define / get / set / on / all / view(partial)` | The view kept in the address. `view({state: "asleep"})` → `"?…"` for a link. |
| `units.define(kind, def)` · `units.selected()` | What a unit is; the selection now. |
| `select(kind, ids, {card, silent})` · `hover(kind, ids)` | Select units everywhere; a passing highlight. |
| `on(event, fn)` | React to the reader: `select` `{kind, ids, card}` · `hover` `{kind, ids}` · `state` `{key, value}` · `view` `{search, hash}` · `compact` `true`/`false` · `open` `{id}` (a card opened in "Results only") · `layout` `{pane, compact}` (redraw plots sized in code). |
| `applyView(view)` | Take the page to a view (`"?exp=b#c-gain"` or `"#c-gain"`) without reloading. |
| `read(id)` · `closeReading()` · `focus(id)` · `compact(on)` | Open the reading on a card (in Flux: the margin); close the kit's own pane; mark a card as the one being read; "Results only". |
| `ask(cardId, text, fromElement)` | Hand the user's agent a request on a card. |
| `plotly.plot / layout / axis / band / token / rgba / scale / markPoints / markRows`, `plotly.sequential`, `plotly.diverging` | The house Plotly theme (section 7). |
| `ready(fn)` | Run when the document is ready. |
| `refresh()` | Tell Flux the cards changed (after you add one without a reload). |
| `hosted` | `true` inside Flux. In a plain browser the kit draws its own reading pane. |
| `selfcheck()` | What `artifact-check` runs. |

`--af-top` (CSS variable) is the height of a sticky top bar; set it if yours differs, so a card
scrolled to is not hidden under the bar.
