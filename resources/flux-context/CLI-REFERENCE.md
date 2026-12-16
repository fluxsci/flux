# Running Flux from the command line and MCP (stock — shipped with Flux, do not edit)

## Invocation and root resolution

Use this machine's stable launcher; shell commands below use `flux` as shorthand:

```bash
"{{FLUX_CLI}}" <verb> [args] [--flags]
```

`flux version` reports the version, commit and entry point. If help and a documented
flag disagree, identify the installation with `config` / `connect_doctor`; a source
checkout may need `npm run build:cli`. Do not silently switch installations.

Project CLI verbs resolve `--root` → `FLUX_PROJECT` → cwd. Working from the project
is convenient, but not required. A leading positional root remains supported where
unambiguous (`list /path/to/project`, `render-figure . growth`). Machine/file verbs
such as `config`, `validate-plot` and `rerun-plot` do not require a project.

**Path rule:** CLI filesystem inputs resolve from shell cwd, even with `--root`.
MCP inputs resolve from the project default. Absolute paths work on both surfaces.
Document/folder identifiers remain project-relative model identifiers. A shell glob
expands before Flux sees it; `compose-figure plots/*.svg` requires the intended cwd.
MCP binding and per-call `project` details are below.

Identity is detected from the agent environment/MCP handshake. `FLUX_CLIENT` is an
optional journal/lock identity override, not a required session role. A CLI connect
does not set cwd or environment for subsequent commands.

## Connect, read the pack, return the receipt

```sh
"{{FLUX_CLI}}" connect [<project>|global] [--live] [--refresh] [--depth core|full] [--no-render] [--json]
```

Invoke only when asked for flux-connect. An omitted target finds the project around
cwd; a path may name the project or a directory inside it. Global mode reads machine
context and lists known projects, preserving an existing MCP project binding.

The brief is the reading plan (at most 10,000 characters). Read FLUX.md, CONNECT.md,
then the bundle and named images. Core depth includes ProjectContext and immediate
links, Rules, recent Log and its title index, a project map, open items/activity and
canvas overviews. Full depth adds all documents, individual figures and deck sheets.
`--no-render` omits images; say so in the receipt. `--json` returns structured pack
metadata; it is not a substitute for reading the brief/bundle.

Check every section-end marker and the final sentinel. If a tool truncated the
middle or end, read smaller parts until complete. Use `read_pack {packId,section:"brief"}`,
`read_pack {packId,section:"A"}` (the brief lists section IDs), or sequential
`read_pack {packId,part:1}` calls. Parts are at most 20,000 characters; advance `part`
until the bundle is complete. View images with `get_pack_image {packId,index:0}`
(0-based), or open the printed PNG paths. A stdout-only fallback prints the exact
`connect --part … --pack … --sources …` command to use; keep its source digest.

Return the brief's receipt shape using only what you read and saw. Proof codes are
at bundle section ends and image corners, not in the brief. Never invent them.
`flux connect --check-receipt <packId> "<proof line>"` checks coverage; MCP uses
`connect_doctor {checkReceipt:{packId,proof:"<proof line>"}}`. Report missing sections,
trimmed material, unavailable renders and template ProjectContext honestly, then wait.

A "↻ Since you last looked" line on MCP results, and the Claude Code prompt hook,
reports external changes during a connected session. `read_delta {}` reads details
and advances the cursor; it can include new canvas images. `connect --refresh`
(or MCP `connect {refresh:true}`) produces a refreshed pack and change summary.
Read relevant changes before acting. Refresh does not authorize new work or watching.

## Verb cheat-sheet

| Verb (CLI) | MCP tool | What it does |
|---|---|---|
| `connect [<project>\|global] [--live] [--refresh] [--depth core\|full] [--no-render] [--json]` | `connect` | read context and images, then return the brief's receipt; explicit invocation only |
| `connect setup` · `connect doctor` · `connect remove` | `connect_doctor` (doctor only) | agent registration/health; setup and remove are CLI-only, see below |
| — | `read_pack` · `get_pack_image` · `read_delta` | bounded pack text, indexed pack images, and changes since the session's cursor |
| `mcp [root] [--toolset core\|full]` | `flux_verbs` · `flux_verb` | stdio server; discover schemas / invoke tools outside the compact default list |
| `new <dir> [--title T] [--author A]` | — | scaffold a new project |
| `list` · `reindex` | `list_project` · `reindex` | overview / rebuild `project.json.figures[]` |
| `compose-figure <plots…> [--rows N\|--cols N] [--id slug] [--gap N]` | `compose_figure` | **flagship:** N plots → one labeled, gridded, captioned figure |
| `create-figure [--id slug] [--family f --number n --nickname N]` | `create_figure` | blank figure (default: appended to the main **figure** family; the display name derives from family + number) |
| `set-figure-family <figId> [--family figure\|supplementary\|extended-data\|<custom>] [--number n] [--nickname N \| --clear-nickname]` | `set_figure_family` | structured identity — `--number` inserts at that position and shifts the rest (refs stay valid; numbers are always contiguous 1..N) |
| `define-figure-family --id slug --display-name N [--ref-template "Mov. {num}{panel}"] [--caption-template "Movie {num} \| "]` · `remove-figure-family <id>` | `define_figure_family` · `remove_figure_family` | define/update a custom family / drop one (members move to the figure family) |
| `arrange <figId> [--rows N\|--cols N]` · `auto-label <figId>` | `arrange_figure` · `auto_label` | grid panels / letter panels a,b,c… (panels missing a label get one created first, so import-plots → arrange → auto-label just works) |
| `add-fig-text <figId> "text" [--x --y --size-pt n] [--panel-label]` | `add_fig_text` | add a text element; `--panel-label` = a semantic panel label auto-label letters |
| `toggle-text-run-style <elId> <from> <to> <bold\|italic\|underline>` · `toggle-text-run-script <elId> <from> <to> <super\|sub>` · `set-text-run-color <elId> <from> <to> <#hex\|inherit>` | `toggle_text_run_style` · `toggle_text_run_script` · `set_text_run_color` | format a character RANGE of one text element (0-based offsets into its text, `to` exclusive) — what selecting letters in the editor does; `toggle-text-style <bold\|italic\|underline> <ids…>` still styles whole elements |
| `restyle <figId> <partId> [--stroke c] [--fill c] …` | `restyle_part` | restyle a plot or 3D part by **stable id** (`restyle-part` is an alias) (survives regeneration) |
| `set-series-color <figureId\|deckId/slideId> <seriesId> <#rrggbb\|--clear> [--element id]` | `set_series_color` | one colour for a WHOLE plot series — line stroke, marker faces + edges, bar / band fills, error bars and its legend swatch, one override per part (survives regeneration); `--clear` restores the generated colours; a colour-mapped series is refused (use `set-plot-color-scale`); `restyle` of a series' whole line / points also repaints its legend swatch |
| `get-plot-data <figureId\|deckId/slideId> [elementId] [--series id --fields series,colorScales,axes,overlays,guides,style,lut --offset n --limit n]` | `get_plot_data` | a plot's DATA from its fluxplot manifest: series with exact x/y, per-point ids and colour; hexmatrix bins, glowbar / fluxbox statistics, distributions, field values, image channels, bands; colour scales (tables only with `lut`); axis domains and scales; overlays with a bracket's test / p / effect size. Arrays longer than `--limit` (default 1000) are windowed from `--offset` and listed in `pages` with their true length — read data precisely instead of from a PNG |
| `set-style <ids…> [--fill] [--stroke] [--fill-opacity 0–1] [--stroke-opacity 0–1] …` | `set_style` | element-level style; the channel alphas are independent of `--opacity`, which multiplies both |
| `delete-element <ids…>` · `delete-figure <figId>` · `duplicate-figure <figId>` | `delete_elements` · `delete_figure` · `duplicate_figure` | remove elements / remove or copy a whole figure |
| `align <figId> <edge> [--ids a,b,c]` · `group <ids…>` · `ungroup <ids…>` | `align_figure` · `group_elements` · `ungroup_elements` | align (left/right/top/bottom/centerH/centerV) / group / ungroup |
| `align-plot-spines <figId> --ids a,b --axis x --reference e:a [--scope groupId] [--choices JSON]` | `align_plot_spines` | align actual semantic X or Y spines to a named plot unit; move grouped annotations rigidly, refuse ambiguous/invisible spines atomically |
| `resize-plot <elementId> --width 3.5 --height 2.4 --unit in [--figure figId] [--keep-aspect]` | `resize_plot` | change figsize with physical typography preserved; supports in, cm, pt and px, respects content scale and returns the relayout report |
| `match-plot-areas <ids…> --dimension height [--reference a] [--figure figId]` | `match_plot_areas` | match data-area height, width or both using reflowed geometry; returns sizes and any feasibility warnings |
| `set-plot-layout-mode <ids…> --mode auto [--figure figId]` | `set_plot_layout_mode` | choose automatic reflow or explicit stretch; older plots need regeneration with fluxplot 0.4 to enable reflow |
| `cascade <figId> <property> <ids…> [--delta n\|--factor n] [--dl --dc --dh] [--order selection\|layer\|x\|y] [--reverse] [--first-fixed]` | `cascade` | stepped delta across elements — rank k gets `value + delta·step` (step = k with `--first-fixed`, else k+1; `--factor` = ×factor^step); property ∈ x/y/rotation/width/height/opacity/strokeWidth/cornerRadius/fontSize(pt)/fill/stroke/color (colors step in OKLCh via `--dl/--dc/--dh`); a group is ONE rigid rank |
| `set-z <figId> <front\|back\|forward\|backward> --ids a,b,c` · `set-figure-layout <figId> [--x --y --width --height --background --name]` | `set_z` · `set_figure_layout` | stacking order / figure frame (`--name` legacy seam: a designation like "Figure S3" routes to family+number, anything else becomes the nickname — prefer `set-figure-family`) |
| `render-figure <id> [--png] [--out f] [--scale n]` | `get_figure_image {id}` · `render_figure {id}` (SVG) | render to SVG/**PNG** — the **look** step (warns when panels are stale vs `plots/`) |
| `render-canvas [canvasId] [--png] [--out f]` | `get_canvas_image` | render the WHOLE canvas (all figures at their x/y) — catches overlap/layout problems per-figure renders can't |
| `sync-figure [figId]` | `sync_figure` | refresh `fig/assets` copies from regenerated `plots/` sources IN PLACE (captions/restyles survive); deliberate reflow sizes stay fixed, untouched native-size plots follow the new intrinsic size |

Figure/Slide's **A** tool opens the combined Align & Arrange panel with Align active;
**Space** switches the active keyboard pane while both stay visible, and **Alt+T**
activates Arrange directly. Arrow is **Shift+L** (Line stays L). Evenly spaced
selections show draggable pink guides without opening the panel. Gap edits use a
chosen fixed point; click the selection pin or use **Keep fixed** in the panel.
The anchor choice persists across selections/tool visits in the current app session.
**1/2/3** chooses start/center/end on the edited or hovered gap axis, except while
typing in an input. Each Arrange visit or direct-guide
drag is one Undo; individual Align actions are separate Undo steps.
**Shift+A** is **Crystallize**: with no panel, a loose selection snaps into the row,
column or grid it is closest to, aligned and evenly spaced, as one Undo (a small
button at the selection's corner offers the same and previews it on hover). A
selection of Fluxplots lines up on its axes (rows share their bottom X spines,
columns their left Y spines); **Shift+Alt+A** or Alt-click uses bounding boxes.

For reproducible file layout, `arrange <figId> --ids a,b,c --mode tidy --gap-x 16
--anchor-x center --anchor-y center` infers a row/column/simple grid while preserving
internal offsets. Omit gap overrides to preserve already uniform spacing exactly.
`--mode reflow --rows N` or `--cols N` deliberately changes topology.
`--mode auto` is Crystallize for files: it recognizes the closest row, column or
grid, takes the shape and both gaps from the units themselves, and aligns each
track; it refuses rows/cols/gap flags, a pile and a unit spanning several rows.
When every unit holds a Fluxplot with a visible bottom and left spine, `--mode auto`
lines rows up on their X axes and columns on their Y axes (gaps stay between the
boxes); `--on boxes` forces bounding boxes and `--on axes` fails instead of falling
back when an axis cannot be read. Use `--gap-y`
for row spacing; `--gap` sets both, axis flags take precedence. All gaps accept
finite signed values: negative values overlap tracks, with no lower floor. Extreme
negative spacing may reverse physical positions while retaining logical track
membership, dimensions and stacking order. Anchors are `start|center|end` and fix
the actual selection bounds, including overlaps. `--scope` addresses children of
an entered group. Legacy calls retain their old top-left defaults. Tidy rejects rows/cols; in reflow, cols wins if both are given.

Ordinary `align` also accepts `--target selection|figure|reference`, `--reference
<unit-key-or-member-id>`, and `--scope`. Scientific alignment uses `--reference`
with a stable `e:<element-id>` or `g:<group-id>` unit key. `--choices` maps unit
keys to `{plotId,panelId,spineId}`. Discover exact schemas with `flux_verbs` before
constructing advanced choices. The scientific command reports per-unit eligibility
issues instead of moving a subset; it never changes domains, dimensions or source
assets. File-based scientific alignment requires the project's accepted SVG and
asset-local semantic sidecar; refresh or reimport plots whose accepted metadata is
missing. It never combines a saved SVG with a newer external source manifest.
`--scope` uses the editor's existing unit grouping: members inside the group become
its child units, while explicitly selected objects outside it retain top-level units.

| `caption <id>` · `set-caption <id> <md> [--panel a]` | `get_caption` · `set_caption` | read / write the caption; the `Lead. **a**, … **b**, …` convention is DISTRIBUTED into per-panel blocks; `--panel` writes one panel; `--panel __ps__` writes unlabelled closing prose |
| `normalize-embeds` | `normalize_embeds` | clear legacy alt-text captions from embed lines (canonical embeds are `![](…){#fig-id}`) |
| `manuscript [--doc r]` · `set-manuscript [--doc r] <text\|--file f>` | `get_manuscript` · `set_manuscript` | read / overwrite a `.qmd` |
| `check [--doc r] [--pack references,display,placeholders,abbreviations,consistency,comments] [--json]` | `check_manuscript` | Manuscript Check (read-only, no LLM): undefined `@fig-/@tbl-/@eq-/@sec-` refs and citekeys, duplicate/incomplete references, figures/tables cited out of order or never cited, empty captions, TODO/`[??]` placeholders, abbreviation use, inconsistent spellings, open comments. Each finding: rule, severity, line, and where unambiguous an exact `fix` (`edits[]` with `expect` text). Run it after editing and fix what it reports; the Paper pane (Alt+K) shows the same list |
| `docs` · `new-doc <name> [--folder DIR]` · `delete-doc <path>` | `list_documents` · `create_document` · `delete_document` | list / add / delete documents (delete removes the `.qmd` + its comments sidecar and the manifest forgets it; legacy main manuscripts and standard Context docs are protected; figures and references it used are untouched) |
| `new-doc-folder <parent> <name>` · `move-doc <path> <folder>` | `create_document_folder` · `move_document` | create nested folders / move documents with comments and relative links; existing destination files are refused |
| `ref <figId> [--doc r]` | `insert_figure_ref` | append `@fig-<label>` to a doc |
| `insert-slide-embed <deck> <slide> [--doc r] [--width 75%] [--caption "…"] [--anchor "unique text"]` | `insert_slide_embed` | insert a linked slide block, generate its step-0 SVG, and return IDs + Markdown. Anchor must occur exactly once; omitted anchor appends. HTML plays manually; PDF/Word show step 0 |
| `add-reference . <bibtex\|--file f>` · `cite-doi <doi>` | `add_reference` · `cite_doi` | grow `references/library.bib` |
| `zotero-sync [--bib f] [--data-dir d] [--attach copy\|link] [--defer-fulltext] [--force] [--save]` | `zotero_sync` | pull new references + PDFs from the connected Zotero Better-BibTeX auto-export into FluxLib (one-way, idempotent; an UNCHANGED export is skipped from a stat alone — `--force` re-scans and also picks up attach backfill; `--defer-fulltext` links pointers without reading the PDFs — text backfills lazily; `--save` persists overrides as the machine settings) |
| `comments [--doc r] [--all]` · `resolve-comment <id\|quote> [--doc r] [--note "…"]` | `list_comments` · `resolve_comment` | project-wide list/unique resolve by default; `--doc` targets one document (see REVIEW.md) |
| `add-comment --quote "…" --body "…" [--doc r] [--at n]` | `add_comment` | open a NEW thread — ask the human a question in their margin |
| `inbox [query] [--kind annotation\|comment] [--surface s] [--doc d] [--figure f] [--deck d] [--tag a,b] [--status s, …\|all] [--archived] [--since ISO] [--text t] [--holder name] [--claimed me\|others\|none\|any] [--mine] [--packets] [--json]` | `list_inbox` | Unified annotations and comments; `packets:true` adds current target state and up to six inline images. |
| `wait-inbox [query] [filters] [--timeout seconds] [--cursor c] [--mode queue\|annotations\|filter]` | `wait_for_inbox` | Opt-in wait for routed items; returns `{items,cursor,stopped,revoked}`. |
| `claim <id> [--note text] [--force]` | `claim_item` | First live claimant wins. Force only on explicit instruction. |
| `release <id>` | `release_item` | Release your claim. |
| `reply <id> <text…> [--needs-input]` | `reply_item` | Reply in the thread; flag a question for the user. |
| `resolve <id\|unique quote> [--note text]` | `resolve_item` | Resolve after completing the work. |
| `archive <id>` · `unarchive <id>` | `archive_item` · `unarchive_item` | Hide or restore items when asked. |
| `inspect <TargetRef-json\|kind:ids>` | `get_target` | Saved target state without rendering. Example: `part:fig-2/el-9#control`. |
| — | `get_inbox_image` | Fetch a snapshot by id; PNG, long edge ≤1600 px. In core mode use `flux_verb {verb:"get_inbox_image",args:{id:"…"}}`. |
| `context-init` | `ensure_context` | ensure the project's `Context/` layer exists |
| `log <text…> [--title "…"] [--file f] [--agent a] [--surface s] [--checkpoint]` | `write_log` | append a dated entry to the **Log** (`Context/NOTEBOOK.md`) only when asked; automatic agent · surface · host:cwd byline, manuscript lock, newest last |
| `read-log [--tail n] [--since-checkpoint] [--titles] [--json]` | `read_log` | read entries as Markdown (`--json` for parsed objects); checkpoints include the summary and later entries, titles omit bodies, history is never deleted |
| `compile [--doc path.qmd] [--to pdf\|html\|docx] [--zotero-fields] [--zotero-library a.docx,b.docx]` | `compile` | render via Quarto (needs `quarto`); reports the output path + figures/citations resolution (unresolved `@keys` named). `--zotero-fields` writes docx citations as live Zotero fields (refreshable/restylable in Word); `--zotero-library` takes .docx files already written with Zotero, binding citations to the same works to that library |
| `validate [file]` · `validate-plot <svg>` | `validate_project` · `validate_plot` | check writes + lint (EMPTY figures, figures embedded in no doc, overlapping frames) / check a semantic plot (manifest ids + geometry — rejects log-zero bar anchors) |
| `rerun-plot <recipe.json> [--key v…] [--only [name]] [--trust]` | `rerun_plot` | **regenerate** a plot from its recipe; `--only` reruns just this recipe's plot from a figure-level script (sibling files untouched). The first rerun in a project is refused until the project is trusted on this computer; the refusal shows the command, and `--trust` (`trust: true`) runs it and remembers the project |
| `list-dissections [plot]` | `list_dissections` | a plot's companion material in `plots/_dissections/<plot>/` (groups + files); no arg = every plot that has a dissection folder. Writing needs no verb — drop files in the folder |
| `artifacts` | `list_artifacts` | the project's artifacts (HTML pages of exploratory analysis read in Paper): `<project>/artifacts` and the folder linked on this machine; ◆ marks a page built to the Flux Artifact Standard |
| `artifact-new <folder> [--title "…"] [--plotly [path]] [--update] [--force]` | `create_artifact` | start a page built to the standard (a worked example to replace + the kit); `--update` rewrites only the kit files of an existing page |
| `artifact-check <folder\|page.html> [--view "?k=v#id"] [--shot out.png] [--card id] [--compact] [--json]` | `check_artifact` | load the page headlessly as Flux serves it and report script errors, cards missing an id / title / result / notes, empty plots, stale notes; `--shot` writes a picture to look at. Needs Chrome or Chromium |
| `artifact-standard` | `get_artifact_standard` | print ARTIFACTS.md, the Flux Artifact Standard |
| `version` · `config` | `config_paths` | this build's version/commit (bundle vs source) / machine paths + build info |
| `search <query…>` · `search-text <query…>` | `search_references` · `search_fulltext` | library metadata / stored PDF text; LIBRARY.md covers query fields and research tools |
| `lib-add <doi\|bibtex…> [--file f] [--attach-files]` | `add_to_library` | add exactly one DOI, BibTeX text or file input to FluxLib; file imports support BibTeX/RIS and attachments |
| `assign-pdfs [--dry-run]` | `assign_pdfs` | identify PDFs in FluxLib's pdfs_to_assign inbox from their contents; uncertain matches remain unresolved |
| `snip-paper <key> --page N [--rect x1,y1,x2,y2]` · `cite <key>` | `snip_paper` · `get_citation` | PDF-region PNG with provenance / short formatted citation |
| — | `get_reading_context` · `get_paper_text` | the Reader's captured selection/page/Highlights / a stored paper's text; use `flux_verb` in core mode |
| — | `search_world` · `semantic_search` · `similar_papers` · `citing_works` | discovery beyond FluxLib; OpenAlex and optional Semantic Scholar sources, see schemas |
| `fetch-pdfs [--key K]` · `ingest-pdf <file> --key K` | `fetch_pdfs` · `ingest_pdf` | download OA PDFs / file a hand-downloaded PDF into `items/<citekey>/` |
| `highlights [search q] [--key K] [--md]` · `add-highlight --key K --page N --quote "…"` | `list_highlights`/`search_highlights` · `add_highlight` | read / add FluxReader highlights & notes |
| — | `get_app_context` · `dispatch_command` · `act_on_selection` | the **live bridge** (app open only) |
| `view --png --out <file> [--max-edge n] [--root R]` | `get_view {maxEdge?}` | capture the open project's Flux window as PNG plus current context; maxEdge defaults to 1600, clamped to 256–1600; requires viewing enabled in Settings |

### Figure 3D models

| Verb (CLI) | MCP tool | What it does |
|---|---|---|
| `add-model <figureId> <source.glb> [--x n --y n --width n --height n --name N --view '<json>']` | `add_model` | Copy a GLB and optional raw sidecars into the figure; returns element/asset IDs, parts, warnings and a poster result. |
| `set-model-view <elementId> [--figure id --preset front\|back\|right\|left\|top\|bottom\|home --azimuth n --elevation n --roll n --zoom n --pan-x n --pan-y n --projection orthographic\|perspective --fov n --colors source\|uniform --color c --lighting studio\|unlit]` | `set_model_view` | Patch the saved model view. Explicit properties apply after the preset. Repeat `--state name=weight`, or use `--frame n` for a sequence; these forms are exclusive. |
| `set-model-field <elementId> <fieldId> [--cmap name --min n --max n \| --reset]` | `set_model_field` | Remap a value field's colormap and range (switches the model to source colours; explicit part fills survive). `--reset` drops the remapping. |
| `restyle-part <figureId> <partId> [--element id --fill c --opacity n --hidden \| --show]` | `restyle_part` | Alias of `restyle`, using the same stable mesh/furniture/group IDs. A mesh fill on a model in uniform colours switches it to source colours in the same edit, so the fill shows. |
| `model-info <source.glb> [--morph-with other.glb]` | `model_info` | Read-only file inspection: stats, bounds, topology, names, fields, warnings/refusal and optional morph compatibility; no project required. Fails for a missing file or a path that is not `.glb`. |
| `render-model-posters [--figure id \| --deck id --slide id] [--prune]` | `render_model_posters` | Batch-render saved Figure views, or a deck's Design stills and every build step's still, into the project cache. Pruning protects every live figure view and deck step still and all entries younger than 14 days, and also bounds the shared machine cache (14 days, then least-recently-used down to 1 GiB). |

Live `dispatch_command` also takes `set_model_view` and `set_model_field` (camelCase
parameters, `target` or the current selection) as one Undo step. Posters, `--no-poster`,
`--state` rules and the deck refusal: `PROJECT-AND-FIGURES.md` → "3D model panels".

### Images on figures and slides (fluximg)

| Verb (CLI) | MCP tool | What it does |
|---|---|---|
| `place-image <figureId\|deckId/slideId> <bundle.fluximg> [--x n --y n --width n --name N --crop '<json>' --view '<json>']` | `place_image` | Copy a `.fluximg` folder into `fig/assets/` once (content already in the project is reused, `reused: true`) and add an image element to a figure or a slide (a bare slide id works too). Canvas px; height follows the image's (or crop's) aspect; without `--width`, one image pixel per canvas px, narrowed to the figure's width (on a slide: to fit the stage). A deck never copies the bundle: it refers to `fig/assets/<id>.fluximg` by id. A `.tif`/`.tiff` path is converted to a bundle first (see TIFF below). |
| `set-image-view <elementId> [--view '<json>'] [--crop '<json>' \| --reset-crop] [--slide deckId/slideId [--beat <beatId> [--speed <x>] [--blend true\|false]] [--playback '<json>']]` | `set_image_view` | Merge a sparse view patch into the element's stored view and/or set its crop. Pixels are never touched. An image on a slide needs `--slide`; without `--beat` the edit is its Design state, with `--beat` (a step after Design) it is that step's Change (`to.state.view` / `crop`), exactly as "Edit after step" in the app: the step glides the image there. A walk of planes is timed at the data's own pace (a time axis in real time, else 12 planes/s) times `--speed` (default 1, at most 16); `--blend true` crossfades its planes. A Change whose duration was set by hand keeps it. `--playback '{"dim":"t","mode":"loop\|bounce\|once","speed":1,"fps":10,"from":0,"to":40}'` (or `null`) sets how the image plays as a movie once `set-video-track` starts it (Design-level; `to` exclusive). |
| `export-image-movie <elementId> --out <file.mp4> [--slide deckId/slideId [--beat <beatId>]] [--dim t] [--from n] [--to n] [--speed x] [--fps n] [--mode once\|bounce] [--blend] [--scale x]` | `export_image_movie` | Write the image's movie as an H.264 MP4 (PowerPoint, Keynote, browsers, supplements): the element as drawn (crop, view, styled layers, furniture; the stamp advances) played along `--dim` (default: its playback dimension, else time, else depth) over planes `--from`..`--to` (`to` exclusive; default: its playback range, else all), at the data's own rate (a time axis in real time; else the playback's fps; else 12 planes/s) or `--fps` planes/s, times `--speed`. `--mode bounce` plays there and back once; `--blend` crossfades planes as a blended Change does (60 fps). Size: the cropped image's pixels times `--scale` (default 1), never below the element's box while it shows furniture, names or vectors, longest side at most 2160, sides made even by one pixel of the background. On a slide `--beat` takes the image as it stands after that step. Needs the bundled video encoder (a clear refusal without it). Answers with `path`, `frames`, `durationMs`, `fps`, `width`, `height`, `bytes` and the walk. |
| `image-info <elementId\|assetId\|file.tif>` | `image_info` | Read-only, no rendering: dims with sizes, units and positions, dtype and storage, levels, channels with default windows, min/max and percentiles, layers with object counts and (with a table) their columns (`kind` number/category, `distinct`, `range`), regions, every placement; for an element also its box, crop, stored and resolved view, position in words and export size. |

These three are outside the core MCP toolset: in core mode call them through `flux_verb`
(`flux_verb {verb:"set_image_view", args:{id:"…", view:{…}}}`), with the MCP parameter names
`figureId`, `bundlePath`, `id`, `target`, `view`, `crop` (`crop: null` resets), `slide`, `beatId`.

**`--view` (sparse; omit a key to leave it, `null` clears it back to the image's default):**

```json
{
  "index": {"z": 12, "t": 0},
  "projection": {"dim": "z", "mode": "max", "from": 8, "to": 16},
  "channels": [{"range": [100, 4000], "color": "#ff00ff"}, null, {"visible": false}],
  "composite": "blend", "solo": 0,
  "smooth": false, "background": "#000000",
  "layers": {"cells": {"visible": true, "opacity": 0.8, "color": "#ffd500", "strokeWidth": 1, "fillOpacity": 0.1}},
  "layerOrder": ["dff", "cells"],
  "furniture": {"scalebar": {"length": 20, "corner": "bottom-right"}, "stamp": {}, "channelLabels": {}, "names": {"layers": ["cells"]}},
  "insetOf": "<another element of the same image>"
}
```

- `index`: 0-based plane per dimension other than `c`, `y`, `x`. `projection`: `mode` one of
  `max mean min sum std`, `from` inclusive, `to` exclusive, or `null` for one plane.
- `channels[i]`: `visible`, `color` ("#rrggbb", the black-to-colour ramp) or `lut` (a colour-map
  name: `gray`, `viridis`, `magma`, `cmasher.ember`, …; setting one clears the other), `range`
  `[black, white]` in VALUE units (white > black), `norm` `linear|log|gamma`, `gamma`, `invert`.
  `null` entries leave that channel alone. `composite: "single"` shows only channel `solo`.
  `background` is a colour or `"transparent"` (where there is no data); `smooth: true`
  interpolates magnified pixels.
- `layers.<id>`: `visible`, `opacity` 0–1, `color`; shape and object layers also
  `strokeWidth` (screen px) and `fillOpacity`; image layers `lut` and `range` instead.
- `layers.<id>.styleBy` (object layers with a table; `image-info` lists their columns): style each
  object from its row. `color: {"column": "cell_type"}` gives each category the next colour of the
  house palette (or `palette: ["#rrggbb", …]`; categories sorted by value, colours repeat past the
  palette); a column of numbers goes through a colour map (`lut`, default `viridis`; `range`
  `[lo, hi]`, default its min..max; `reverse`). `opacity: {"column": "distance"}` (numbers only)
  maps `range` onto `to` (default `[0.15, 1]`). `missing: "hide"` leaves out objects without a
  value (default `"dim"`: grey and faint). Fields merge; naming another column starts that part
  afresh; `null` clears. Example: `{"layers":{"cells":{"styleBy":{"color":{"column":"dendrite"},"opacity":{"column":"pixels"}}}}}`.
- `furniture`: `scalebar` (`length` in the x unit, `corner`, `color`, `label`, `thickness` and
  `fontSize` in pt), `stamp` (`dims`, `corner`, `color`, `fontSize`), `channelLabels`
  (`corner`, `fontSize`), `names` (`layers`, `fontSize`), `colorbar` (the intensity
  calibration bar: `corner`, `color`, `fontSize`), `key` (what styled objects' colours mean:
  `layer`, `corner`, `color`, `fontSize`; default the topmost styled layer, top right). `{}` turns one on with defaults,
  `false` or `null` turns it off. Corners: `bottom-right bottom-left top-right top-left`.
- **`--crop`**: `{"x", "y", "width", "height"}` in full-resolution image pixels, inside the
  image. It keeps the content pinned on the canvas (the box changes, as cropping a picture does).

**Refusals** (nothing is copied or written): a deck id as the target (name one of its slides); a path that is not a folder
holding `fluximg.json`; a non-positive `--width`; any view key that does not fit THIS image,
all listed at once (an unknown key or layer id, a dimension it lacks, a plane out of range,
`to` not after `from`, an unknown colour map, a channel list longer than its channels, an
`insetOf` that is not another placement of the same image, a `styleBy` on a layer without a table
or naming a column its table lacks, an opacity column that is not numeric); a crop outside the image;
`set-image-view` with nothing to change; `--beat` without `--slide`, or on Design; `--speed` / `--blend` without `--beat`, or on a step that
does not change the image; `--playback` on a figure or with a dimension or range the image lacks. **Warnings** (the edit is made): a scale bar
on an image without a pixel size (nothing is drawn), a stamp on an image without depth or time,
a log window whose black point is not above 0 (drawn linear).

Every answer is JSON with `elementId`, `figureId`, `name`, `box`, `crop`, the stored `view`, the
`resolved` view, `position` and `showing` in words (`"z 13/31 · 1.2 µm"`, `"membrane: #ff00ff,
100–4000"`), `objects` when a layer is styled (`"footprints coloured by dendrite"`), `exportPixels` (`dpi` 300) and `warnings`; `place-image` adds `assetId`, `reused`,
`copy` (`clone` or `copy`) and `image` (`"2 channels · 31 z · 1,024 × 1,024 · uint16"`). On a slide
`figureId` is the slide id and the answer adds `deckId`, `slideId` (and with `--beat`, `beatId` and the written
`trackIds`); a deck holding an image is saved as deck format 0.8.0.

**TIFF.** `place-image <target> data/stack.tif` converts the TIFF into a bundle (in this process) and places
it like any bundle. With metadata that settles the page order (OME-XML, an ImageJ hyperstack, JSON on every page whose
keys partition the pages, a shaped description with axis names, or a single page) nothing more is needed. Otherwise it
REFUSES, listing proposals best first with the flags that choose each; say how the pages are ordered:
`--dims t,c=2` (dims over the pages, slowest first, fastest last; one size may be `rest`), `--transpose` (file stored
column-major), `--flip-x`, `--flip-y`, `--pixel-size 0.25 [--unit µm]`, `--dt <s>` or `--rate <Hz>`, `--z-step <µm>`,
`--nodata <value>` (float images: that value becomes no data), `--lossless`, `--channels a,b`, or a whole answer with
`--answer '<json>'` (the `answer` of a proposal from `image-info`). `image-info file.tif` converts nothing: it reports
the structure, `needsAnswer`, and the ranked `proposals` (summary, confidence, reasons, what is still unknown, flags).
The answer adds `tiff` (`source`, `read` in words, the `answer` used, encoding `notes`). Refused outright, with the
cause: JPEG / JPEG 2000 / LERC / WebP / JPEG XL / LZMA / CCITT compression, complex or 1-bit samples, palette / CMYK /
YCbCr images, OME datasets spread over several files, planes over 1 GiB, truncated or damaged files.

```bash
"{{FLUX_CLI}}" place-image fig2 plots/neuron_stack.fluximg --width 300 --name "Neuron stack" \
  --view '{"index":{"z":12},"furniture":{"scalebar":{}}}'
"{{FLUX_CLI}}" image-info <elementId>        # percentiles per channel → pick windows
"{{FLUX_CLI}}" set-image-view <elementId> \
  --view '{"projection":{"dim":"z","mode":"max","from":8,"to":16},"channels":[{"range":[120,3400]},{"lut":"gray"}]}'
"{{FLUX_CLI}}" set-image-view <elementId> --crop '{"x":256,"y":256,"width":512,"height":512}'
"{{FLUX_CLI}}" set-image-view <elementId> --view '{"projection":null,"channels":[{"range":null},null]}' --reset-crop
"{{FLUX_CLI}}" render-figure fig2 --png --out /tmp/fig2.png
"{{FLUX_CLI}}" place-image talk/s3 plots/neuron_stack.fluximg      # onto slide s3 of deck talk
"{{FLUX_CLI}}" image-info data/movie.tif                           # how would its pages be read?
"{{FLUX_CLI}}" place-image fig2 data/movie.tif --dims t,c=2 --transpose --pixel-size 0.25 --rate 80
"{{FLUX_CLI}}" set-image-view <elementId> --slide talk/s3 --beat <beatId> --view '{"index":{"z":30}}'   # step walks the planes
"{{FLUX_CLI}}" set-image-view <elementId> --slide talk/s3 --beat <beatId> --speed 2 --blend true          # twice the data's pace, blended
"{{FLUX_CLI}}" set-image-view <elementId> --slide talk/s3 --playback '{"dim":"t","mode":"bounce"}'         # how its movie plays
"{{FLUX_CLI}}" export-image-movie <elementId> --out exports/stack.mp4 --scale 2                # its movie as a file (PowerPoint, Keynote)
"{{FLUX_CLI}}" set-video-track talk s3 <beatId> <elementId> start                                        # the movie starts at that step
```

### Slides (Flux Slide — see `SLIDES.md`)

| Verb (CLI) | MCP tool | What it does |
|---|---|---|
| `decks` · `new-deck [--title T] [--theme T]` | `list_decks` · `create_deck` | list / create a deck |
| `add-slide <deck> [--name N] [--layout L]` · `delete-slide <deck> <s> [--force]` · `duplicate-slide <deck> <s>` | `add_slide` · `delete_slide` · `duplicate_slide` | slide structure |
| `reorder-slides <deck> --order a,b,c` · `set-slide <deck> <s> [--notes\|--camera-x/-y/-zoom\|--layout\|--background]` | `reorder_slides` · `set_slide` | reorder / patch a slide (notes, camera, …) |
| `set-theme <deck> <theme>` | `set_deck_theme` | flux-dark\|flux-light\|flux-paper\|flux-midnight\|flux-slate\|flux-sepia\|flux-contrast |
| `add-text <deck> <s> "…"` · `add-figure <deck> <s> <figId>` | `add_slide_text` · `add_slide_figure` | add content (add-figure COPIES a project figure in — panels stay addressable; slide text is the figure text element: no math/rich-text slide elements) |
| `add-slide-model <deck> <s> <source.glb> [--x n --y n --width n --height n --name N --no-poster]` | `add_slide_model` | Import a project-owned GLB and sidecars; returns element/asset IDs and warnings. |
| `add-turntable <deck> <s> <beat> <element> [--turns n --direction cw\|ccw --duration ms --start ms]` | `add_turntable` | Add a linear, unwrapped model orbit Change; defaults to one clockwise turn over 6000 ms. |
| `add-video <deck> <s> plots/_videos/clip.mov` | `add_slide_video` | import MP4/MOV, preserving original; optional `--x`, `--y`, `--width`, `--height`, `--muted`, `--loop` |
| `set-video-track <deck> <s> <beat> <el> start` | `set_video_track` | playback command (`start`, `pause`, `stop`), independent of appearance; `--start ms` offset, after Design. Also an image with a time or depth axis: it plays as a movie (`set-image-view --playback`); stop returns it to the step's own plane |
| `set-video-settings <deck> <s> <el> --muted true --loop false` | `set_video_settings` | set clip audio/loop options |
| `add-beat <deck> <s> [--label L]` · `set-animation <deck> <s> <beat> --target E [--preset P …]` | `add_beat` · `set_animation` | build timeline + appearance tracks (drawOn/writeOn/fades, trim windows) |
| `set-plot-view <figureId\|deckId/slideId> <elementId> [--x-min N --x-max N --y-min N --y-max N --x-scale linear\|log --y-scale linear\|log --y2-min N --y2-max N --y2-scale linear\|log --reset] [--beat ID]` | `set_plot_view` | save a data-unit Axis view (lines, points, bars, cells and hexagons re-project; the viewed axis is re-ticked; `--y2-*` / `--x2-*` address a twin value axis); a deck beat writes a Change, reset restores generated axes |
| `set-plot-color-scale <figureId\|deckId/slideId> <elementId> [--scale ID --cmap NAME --reversed --norm linear\|log\|symlog\|power\|twoslope\|centered --vmin N --vmax N --center N --gamma N --linthresh N --linscale N --extend neither\|min\|max\|both --reset] [--beat ID] [--regenerate]` · `get-plot-color-scales <figureId\|deckId/slideId> <elementId> [--beat ID]` | `set_plot_color_scale` · `get_plot_color_scales` | recolour a plot's colour scale LIVE in data units (colormap, limits, norm, extend); a deck beat writes a Change the colours tween through; `--regenerate` writes the complete `__fluxplot__` control and re-runs the recipe; get lists scales, editability and the live view |
| `set-transform <deck> <s> <beat> E [--curve grammar --arc -1..1] […]` · `apply-anim-template <deck> <s>` · `group-tracks` / `ungroup-tracks` | `set_transform` · `apply_anim_template` · `group_tracks` / `ungroup_tracks` | TRANSFORM tracks (element tweens to a changed version of itself; plot-content Become) / role-matched templates / animator lanes |
| `anim-style create <deck> --name L --family F --preset P [--curve grammar --params json --influence json --arc -1..1 --stagger json]` · `anim-style set <deck> <id> [--curve grammar --params json --influence json --arc -1..1 --stagger json]` · `anim-style delete <deck> <id>` · `anim-style list <deck>` | `anim_style` | deck-level linked effect settings; deletion preserves linked tracks' resolved settings |
| `animate-like <deck> <s> --from t1 --to t2,t3 [--beat beatId]` · `set-track <deck> <s> <t> [--style id\|--no-style] [--anchor t1:end:0\|--no-anchor] [--start ms --duration ms --curve grammar] [--stagger-each ms\|--stagger-total ms] [--stagger-curve curve --stagger-from random --stagger-by index\|x\|y\|value\|count\|data-index --seed n]` | `animate_like` · `set_track` | link effects by family; follow same-step timing; resolved start is reported with an anchored marker |
| `align-tracks <deck> <s> --tracks t1,t2 --edge start\|end --to ms\|t3[:start\|end] [--beat id\|index] [--resize]` · `inherit-track <deck> <s> --from t1 --to t2,t3 [--beat id\|index] [--include-start]` | `align_tracks` · `inherit_track` | the Animator's Alt+A / Alt+D (land resolved starts or ends on a time or another effect's edge; `--resize` keeps the opposite edge; a moved start detaches an anchor) and Ctrl+Alt-drag Inherit (exact animation parameters: a linked source links the targets; otherwise duration, curve, stagger, and same-phase preset/params/arc copy; start only with `--include-start`) |
| `ghost-transform <deck> <s> <beat> <source> [--count 3 --original stay\|disappear\|transform --states '<json array>']` | `ghost_transform` | create independent copies that begin at the source's prior-step state and transform to separate destinations; returns copy/track IDs for later edits |
| `become <deck> <s> <beat> <source> --target E [--part a,b --source-part c,d --mode consume\|handoff --pair auto\|spatial\|order\|data\|tile --reveal flip\|draw --method dissolve\|shatter\|collapse\|drain --keep-source]` | `become` | Become a live destination; `--to E` (repeatable) or `--members '[{"element":E,"parts":[…]},…]'` instead of `--target` names a destination SET (objects and parts of any plots, always a hand-off); `--keep-source` makes the source stay while copies of it become the destination (a hand-off; re-running `become` on the same source and step rewrites the destination spec and keeps the timing); `--asset ID [--force]` instead performs a data-only Become; all forms accept `--start`, `--duration`, `--easing` |
| `appear-from <deck> <s> <beat> --dest E --from S [--part a,b --source-part c,d --pair P --reveal flip\|draw --method M --start ms --duration ms --easing E --keep-source]` | `appear_from` | Appear from… authors the same source-owned hand-off; `--members <json>` instead of `--dest` reveals a destination set; `--keep-source` keeps the source (copies of it fly) |
| `swap-become <deck> <s> <track>` | `swap_become` | reverse a hand-off Become, preserving timing, style and follower links |
| `set-beat <deck> <s> <beat> [--label L --advance click\|with-prev\|auto --auto-delay ms]` | `set_beat` | edit step label and advance timing |
| `reorder-beats <deck> <s> --order b0,b2,b1` | `reorder_beats` | reorder steps; the resting step stays first |
| `move-track <deck> <s> <track> <toBeat> [--at lane]` | `move_track` | move an effect to another step; cross-step anchors detach at their resolved time |
| `duplicate-track <deck> <s> <track>` | `duplicate_track` | duplicate an effect with a fresh id immediately after it |
| `reorder-tracks <deck> <s> <beat> --order t2,t1` | `reorder_tracks` | set lane order without changing timing |
| `set-track-enabled <deck> <s> <track> [--enabled true\|false]` | `set_track_enabled` | enable/disable an effect while preserving its settings |
| `set-part-visibility <deck> <element> <part> [--mode show\|animate\|mask]` | `set_part_visibility` | retained headless/back-compat resting visibility control; no GUI tri-state |
| `set-part-style <deck> <element> <part> --patch '<json>'` | `set_part_style` | merge part-style overrides; null deletes a key |
| `validate-deck [deck]` · `export-deck <deck> [--out F]` | `validate_deck` · `export_deck` | schema-check / export one offline `.html` |
| `export-slide-video <deck> <slide> [--out F]` | `export_slide_video` | single-slide MP4; `--step-delay`, `--start-hold`, `--end-hold` in milliseconds; `--height 720\|1080\|2160`, `--fps 30\|60` |

`--curve` accepts the grammar and catalog names in [SLIDES.md](SLIDES.md):
`spring(0.35[, v=2])`, `spring(k=170,c=26,m=1)`, `bezier(x1,y1,x2,y2)` /
`cubic-bezier(...)`, `steps(n[,start|end])`, or `standard`, `smooth`, `enter`, `exit`,
`linear`, `gentle`, `overshoot`, `anticipate`, `anticipate + overshoot`, `settle`,
`snappy`, `bouncy`, `playful`, `steps`, `hold`, `quick smooth`, `glide`. Legacy `--easing` remains supported.

## MCP server (richer: typed verbs + inline figure PNGs)

Start with an optional default project (connect can change it):

```bash
{{FLUX_MCP}} /path/to/project
```

Register supported agents with `connect setup` (below). Prefer MCP when you want to **see** a figure
(`get_figure_image` returns the PNG inline) or act on the user's live selection.

## Provenance & locks

- Every write appends a line to `.meta/journal.ndjson` (`ts`, `client`, `action`). Read it to
  see what changed since you last looked (`{action, client}` per line).
- Writes take advisory locks (`project` for figures, `manuscript` for prose/comments/notebook
  log entries). If you
  get `deferred: "<name>" is locked …`, the user is mid-edit in the app — **wait a moment and
  retry**. The operation owns renewal/release; do not remove a lock or force a write.

## MCP connection and paths

`flux mcp [root] [--toolset core|full]` starts the stdio server. It can start without a
project. A root argument, `FLUX_PROJECT`, or the nearest project within eight cwd
levels supplies a default root; this alone does not connect or load context.
Call `connect {target:"/path/to/project"}` only when the user asks for flux-connect.
Use `target:"global"` for global context; it preserves any existing project binding. A project tool accepts an optional
`project` override; relative overrides resolve against the bound project and do not
change it. With no binding, pass an absolute project path.

CLI filesystem inputs resolve relative to the shell cwd. MCP filesystem inputs resolve
relative to the project root. Absolute paths are honoured. Machine/file tools work
unbound with absolute paths; relative paths require a project default. Document and
folder identifiers remain project-relative model identifiers on both surfaces.

The default `core` toolset is compact. `flux_verbs` lists every verb and tool in one
line each; `flux_verbs {query}` returns the matches with their schemas; `flux_verb
{verb, args}` runs any of them with the same validation and result as its dedicated
tool, including tools the core list does not show. Select `--toolset full` or `FLUX_MCP_TOOLSET=full` to
expose all dedicated tools. The MCP `connect` prompt provides a skill-free entry.


## Agent installation and health

Setup is a user-authorized CLI operation, outside the MCP verb registry:

```sh
"{{FLUX_CLI}}" connect setup --dry-run
"{{FLUX_CLI}}" connect setup --agents claude,codex
"{{FLUX_CLI}}" connect doctor --json
"{{FLUX_CLI}}" connect remove --agents codex --yes
```

Setup preserves unmanaged skills and unrelated registrations, and backs up changes.
Use `--yes` to confirm a replacement, `--use-this-install` to select the launcher
owner, or `--create-local-bin` for convenience shims. Restart agent sessions afterward.
Codex users review the installed refresh hook in `/hooks`. The read-only core MCP
`connect_doctor` returns the same per-check diagnostics; it cannot change agent config.
Personal UserContext skills publish only to connected vendors, with collisions and
edited copies left intact. The flux-connect skill itself requires explicit invocation.
