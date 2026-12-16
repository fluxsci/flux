<script lang="ts">
  import { appendCommentMessage } from "../../../lib/project/comments";
  import { yieldsToShellModal, isAnnotateChord } from "../../agent/annotationVisibility";

  import { paperHeading } from "../../../lib/bridge/contextStamp";
  import { registerPaperTargets, nearestHeading } from "./paperTargets";
  import { onMount, onDestroy, untrack } from "svelte";
  import ArtifactView, { type ArtifactPlace } from "./artifacts/ArtifactView.svelte";
  import ArtifactList from "./artifacts/ArtifactList.svelte";
  import { artifactListing, refreshArtifacts, chooseArtifactFolder } from "../../../lib/artifacts/artifactStore";
  import { allArtifacts, artifactForRef, findArtifact, pageRef, rootOf } from "../../../lib/artifacts/tree";
  import type { OutlineEntry } from "../../../lib/artifacts/frameProtocol";
  import { artifactContext } from "../../../lib/bridge/contextStamp";
  import { registerCommentOwner } from "../../../lib/project/commentBridge";
  import { commentsSidecarRels } from "../../../lib/project/docOrder";
  import { get } from "svelte/store";
  import { EditorView } from "@codemirror/view";
  import { projectModel } from "../../shellStore";
  import { readManuscript, writeManuscript } from "../../../lib/project/load";
  import { frontMatterBounds, frontMatterMeta, frontMatterField } from "./frontmatter";
  import { planSetScalarKey } from "./frontmatterEdit";
  import type { DocumentProperties } from "./documentProperties";
  import { externalManuscriptChange } from "../../../lib/project/projectWatch";
  import { createEditorExtensions } from "./markdown-setup";
  import Editor from "./Editor.svelte";
  import Outline from "./outline/Outline.svelte";
  import PaperSidebar from "./documents/PaperSidebar.svelte";
  import { documentRoot, relativeDocumentPath } from "../../../lib/project/documentFiles";
  import { commentsMainPath } from "../../../lib/project/docOrder";
  import DocumentPicker from "./documents/DocumentPicker.svelte";
  import {
    listDocuments,
    listDocumentTree,
    createFolder,
    moveDocument,
    createDocument,
    deleteDocument,
    setDocumentOrder,
    type DocEntry,
  } from "./documents/documents";
  import { documentRemovalBlocker, reorderDocuments, sortDocuments } from "../../../lib/project/docOrder";
  import TitlePill from "./TitlePill.svelte";
  import TitleEditor from "./TitleEditor.svelte";
  import CommandPalette from "../../command/CommandPalette.svelte";
  import type { Command } from "../../command/commands";
  import { paperPaletteRequest, openDocRequest, openArtifactRequest } from "../../command/commandBus";
  import { contextCommands } from "../../command/globalCommands";
  import { makePaperSelectionWatcher } from "./paperContext";
  import { paperSelection, setPaperContextDoc, publishPaperSelection } from "../../../lib/project/paperSelectionStore";
  import { paperLayout } from "./view-mode/paperLayoutStore";
  import { paperTextScale } from "./view-mode/paperTextScaleStore";
  import {
    panelScaleStyle,
    representativeScale,
    resetTargets,
    setAllTargets,
    setScale,
    setTarget,
    stepTargets,
    PANEL_LABELS,
    PAPER_PANELS,
    type PaperPanelId,
  } from "./view-mode/paperTextScale";
  import { createCursorTracking } from "./outline/activeHeading";
  import SelectionToolbar from "./toolbar/SelectionToolbar.svelte";
  import EmptyState from "./EmptyState.svelte";
  import { createSelectionBubble } from "./toolbar/selectionState";
  import { claimDoc, releaseDocClaim, paneEditingDoc } from "./paperDocRegistry";
  import { focusPane } from "../../paneStore";
  import { formattingKeymap, CM_HINTS } from "./editing/keymap";
  import {
    localCorrections,
    type LocalCorrectionUiStatus,
  } from "./editing/localCorrections";
  import { openLocalWordTools, toggleSelectedLocalWord } from "./editing/localWordTools";
  import { paletteFromTable, dispatchWindowKey, type PaperCmdCtx } from "./commands";
  import { vimCompartment, vimExtensions } from "./editing/vim";
  import { paperVimFlavor, type VimFlavor } from "./editing/vimStore";
  import { setEmbedWidth, EMBED_RE } from "./science/figureAttrs";
  import { prepareExport } from "../../../lib/exportPrep";
  import { resolveJournalStyle, type ResolvedJournalStyle } from "../../../lib/style/journalStyle";
  import { BUILTIN_JOURNAL_STYLES, journalStyleOptions } from "../../../lib/style/journalPresets";
  import { EXPORT_PROFILE, journalAssetPlan, journalProfileYaml } from "../../../lib/style/journalAssets";
  import { NATURE_ROLE_ALIASES } from "../../../lib/manuscript/sections";
  import ExportSummaryPanel from "./ExportSummaryPanel.svelte";
  import ExportReceipt, { type ExportRun } from "./ExportReceipt.svelte";
  import ExportDialog, {
    type ExportFormat,
    type ExportPlan,
    type ExportStyleOption,
  } from "./ExportDialog.svelte";
  import { setEmbedWidthPreset } from "./editing/figureSize";
  import { citeNumberField } from "./science/citeNumbers";
  import { citationStyleOf } from "./scholar/citeNumbering";
  import { createPaperNumbering, numberingFacet } from "./scholar/numberingFacet";
  // WS-4.2: THIS pane's numbering instance (facet value + margin-facing stores).
  const numbering = createPaperNumbering();
  import { setFrontMatterKey } from "./scholar/frontMatter";
  import { createActiveCitation } from "./scholar/activeCitation";
  import { followAtCaret, jumpToInlineLabel, isInlineFamily } from "./editing/caretActions";
  import {
    tableKeymap,
    tableReflow,
    tableCommands,
    endAppendSpec,
    cellJumpSpec,
    alignColSpec,
    locateTable,
    tableTsv,
  } from "./editing/tableOps";
  import { tablePaste } from "./science/tablePaste";
  import { formatTableBlock, parseTsv, parseCsv, gridToTable } from "./science/tableModel";
  import { foldSection, unfoldSection } from "./editing/folding";
  import { toggleScript } from "./editing/commands";
  import { foldAll, syntaxTree, syntaxTreeAvailable, unfoldAll } from "@codemirror/language";
  import { keymap } from "@codemirror/view";
  import StatusBar from "./StatusBar.svelte";
  import { createPaperWordCounts } from "./wordCounts.svelte";
  import { findCount } from "./editing/findCount";
  import { pageCompartment, themeFor } from "./view-mode/pageView";
  import { paperViewMode, type PaperViewMode } from "./view-mode/paperViewStore";
  import { getOutline, type OutlineItem } from "./outline/outline";
  import { scienceChips, refreshChips } from "./science/chips";
  import { crossrefRe } from "./science/grammar";
  import { citedKeysIn } from "../../../lib/manuscript/citations";
  import { scienceEmbeds } from "./science/embeds";
  import { scienceTables } from "./science/tables";
  import { scienceTableFold } from "./science/tableFold";
  import { scienceMathBlocks, trackMathView } from "./science/math";
  import { registerPaperHandlers, type ChipTarget, type TableAction } from "./science/chipContext";
  import FigurePicker from "./scholar/FigurePicker.svelte";
  import SlidePicker from "./scholar/SlidePicker.svelte";
  import { createSlideRepository, type SlideRepository } from "../../../lib/slide/embedRepository";
  import { slideModelPosterIO } from "../../../lib/slide/model3dPosterIO";
  import { slideImageStillIO } from "../../../lib/slide/imageStillIO";
  import { newSlideEmbed, planSlideInsertion, serializeSlideEmbed, parseSlideEmbed, type SlideEmbedRef } from "../../../lib/slide/embed";
  import { slideEmbeds, resetSlidePlayback } from "./science/slideEmbeds";
  import { requestOpenSlide } from "../../command/commandBus";
  import { setFocusedMode } from "../../paneStore";
  import FigRefPicker from "./scholar/FigRefPicker.svelte";
  import { figRefTrigger } from "./scholar/figRefTrigger";
  import type { FigureRef } from "./scholar/figures";
  import DynamicMargin from "./margin/DynamicMargin.svelte";
  import type { MarginHost } from "./margin/types";
  import { createMarginPanes } from "./margin/marginPanes";
  import { createRefReveal } from "./margin/refReveal";
  import { BG_SOURCES, rerollBgSeed } from "./margin/bgSources";
  import { settings } from "../../../lib/settings";
  import { writeCiteGroup, removeCite as removeCiteOp, citationGroupAt } from "./scholar/citeOps";
  import PreviewPane from "./render/PreviewPane.svelte";
  import { renderManuscript, captureManuscriptSnapshot } from "./render/renderManuscript";
  import { fileBridge } from "../../../lib/project/types";
  import { pushToast, errMsg } from "../../../lib/toast";
  import { touchActivityLock } from "../../../lib/bridge/activityLock";
  import { createAutosave, ConflictError } from "../../../lib/autosave";
  import { registerFlushable } from "../../lifecycle";
  import { withIpcLock } from "../../../lib/references/libLock";
  import { holdDocumentExport, waitForDocumentExport } from "../../../lib/project/documentExportLease";
  import { registerLiveFigureReferenceDocument, readLiveFigureReferenceDocuments } from "../../../lib/project/figureReferenceSync";
  import { popIn } from "../../../lib/motion/actions";
  import {
    commentField,
    commentClickHandler,
    commentTypingObserver,
    commentColors,
    setCommentColors,
    commentRanges,
    addCommentMark,
    removeCommentMark,
    setCommentActive,
  } from "./comments/commentField";
  import CommentCard from "./comments/CommentCard.svelte";
  import { commentInInbox, editCommentMessage, rebaseCommentThreads, setCommentInbox, setCommentTags, normalizeTag } from "../../../lib/project/comments";
  import { fluxAiSignal } from "../../agent/fluxAiMark";
  import { commentColor, formatTagDefs, parseTagDefs, withTag } from "../../../lib/project/commentTags";
  import {
    makeAnchor,
    resolveAnchor,
    readComments,
    writeComments,
    newId,
    type CommentThread,
  } from "./comments/comments";
  import { loadFigures, figureRefs, figureCanvases, resolveFigure, materializeRenders } from "./scholar/figures";
  import { bibEntries, type BibEntry } from "./scholar/bib";
  import { loadBib, addDoiToBib, addUrlOrDoiToBib, addUrlOrDoiToLibrary } from "./scholar/bibLoad";
  import { materializeIntoProject, refreshFluxLib } from "../../../lib/references/fluxlibBridge";
  import { fluxLibRevision, fluxLibEntries } from "../../../lib/references/revision";
  import { scholarCompletion } from "./scholar/completions";
  import { doiPaste } from "./science/doiPaste";
  import { figRevision, bibRevision, deckRevision, slideEmbedRevision } from "../../scholar/revisions";
  import { revealFigure, revealReader } from "../../scholar/nav";
  import HoverCard from "./scholar/HoverCard.svelte";
  import { openSetup, quartoReady } from "../../setup/setupState";

  // `active` (W16): false when this pane is kept-alive but hidden — the ambient
  // margin background pauses (a hidden canvas still gets rAF ticks otherwise).
  // `paneId` (dual-paper 2026-08-11): keys everything per-instance — flushable
  // ids, the document claim, and the per-pane store bundle below.
  let {
    focused = false,
    active = true,
    paneId = "",
  }: { focused?: boolean; active?: boolean; paneId?: string } = $props();

  const SEED = `# Introduction\n\nStart writing…\n`;
  const pm = get(projectModel);
  const title = pm?.manifest.title ?? "Untitled";

  // ---- per-pane store bundle (dual-paper) --------------------------------
  // Each PaperMode owns its selection bubble, caret tracker, citation-group
  // tracker, reveal channel, and margin pane stack — the module singletons
  // these replace were exactly what gated two paper panes (paneStore comment).
  const selBubble = createSelectionBubble();
  const cursorTracking = createCursorTracking();
  const cursorPos = cursorTracking.cursorPos;
  const activeCitation = createActiveCitation();
  const refReveal = createRefReveal();
  const margin = createMarginPanes();
  const { summonPane, closeActivePane, closeAllPanes } = margin;
  // Two panes must never edit the SAME document (B4) — see paperDocRegistry.
  let blockedByTwin = $state(false);

  let ready = $state(false);
  let sourcesReady = $state(false);
  let initialDoc = $state("");
  // A document switch creates a new CM state/plugin lifetime, including history.
  let sessionGeneration = $state(0);
  let switchIntent = 0;
  let disposed = false;
  let switchQueue: Promise<void> = Promise.resolve();
  function sessionCurrent(generation: number, path: string): boolean {
    return !disposed && generation === sessionGeneration && path === activeDocPath;
  }
  let saved = $state(true);
  let isDemo = $state(false);
  let latest = $state("");
  let view = $state<EditorView | undefined>(undefined);
  let localCorrectionStatus = $state<LocalCorrectionUiStatus>(
    get(settings).paperLocalCorrections ? "loading" : "off",
  );
  let outline = $state<OutlineItem[]>([]);
  $effect(() => { if (focused) paperHeading.set(nearestHeading(outline, $paperSelection?.from ?? 0)); });
  // PAP-7: a debounced mirror of `latest` for the whole-document passes that feed only
  // cosmetic/occasional UI — the TOC (a full syntax-tree walk) and the cited-key red-dots
  // (a regex over the whole document). These don't need to run on every keystroke; recompute
  // them ~150ms after typing settles. On load / external reload we refresh synchronously
  // (refreshIdleNow) so those UIs are correct immediately.
  let latestIdle = $state("");
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  function scheduleIdle(): void {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(refreshIdleNow, 150);
  }
  function refreshIdleNow(): void {
    clearTimeout(idleTimer);
    latestIdle = latest;
    if (view) {
      outline = getOutline(view.state);
      // A huge doc can outrun getOutline's parse budget, and the background
      // parser stops ~100k past the viewport — keep pulling until the tree
      // reaches the end of the document (no-op once fully parsed).
      if (!syntaxTreeAvailable(view.state)) scheduleIdle();
    }
  }
  let paletteOpen = $state(false);
  // F4: the active document (project-relative path) + the project's document list.
  let activeDocPath = $state(pm?.manifest.manuscript.path ?? "paper/notes.qmd");
  let docs = $state<DocEntry[]>([]);
  let diskDiverged = $state(false); // F1: active doc changed on disk while dirty
  // W7: what we believe is currently on disk (last loaded or successfully written).
  // The autosave conflict guard compares against this to avoid clobbering an
  // agent/CLI write that landed between our load and our save.
  let diskBaseline = "";

  function toggleOutliner() {
    paperLayout.update((s) => ({ ...s, outlinerOpen: !s.outlinerOpen }));
  }

  // ---- title｜authors pill (front-matter, read-only in Phase A) -----------
  const meta = $derived.by(() => parseFrontmatterMeta(latest));
  function unquote(s: string): string {
    return s.trim().replace(/^["']|["']$/g, "");
  }
  function parseFrontmatterMeta(src: string): { title: string; authors: string[] } {
    // WS-4.1: extraction lives in frontmatter.ts; this wrapper only supplies
    // the project-manifest fallbacks (front-matter values win when non-empty).
    const m = frontMatterMeta(src);
    const t = m.title ?? (pm?.manifest.title ?? "Untitled");
    const manifestAuthors: string[] = ((pm?.manifest.authors ?? []) as Array<{ name?: string }>)
      .map((a) => a?.name ?? "")
      .filter(Boolean);
    return { title: t, authors: m.authors.length ? m.authors : manifestAuthors };
  }

  // ---- reader-adjustable editor margins ----------------------------------
  let colEl = $state<HTMLDivElement | undefined>(undefined);
  let dragSide = $state<null | "l" | "r">(null);
  /** Height of the editor's horizontal scrollbar, 0 when there is none — the
   *  status pill's bottom offset rides it (see watchHScrollbar below). */
  let hScrollH = $state(0);
  const gutterStyle = $derived(
    ($paperLayout.gutterL != null ? `--gutter-l:${($paperLayout.gutterL * 100).toFixed(3)}%;` : "") +
      ($paperLayout.gutterR != null ? `--gutter-r:${($paperLayout.gutterR * 100).toFixed(3)}%;` : "") +
      `${panelScaleStyle($paperTextScale.scale.editor)};` +
      `--hscroll-h:${hScrollH}px;`,
  );

  // ---- text size (status-bar slider + Ctrl+/−) ---------------------------
  // The scale lands as --ts-scale on each panel root (with .ts-scaled, which is
  // what re-derives the --ts-* tokens there — tokens.css explains why). Real
  // type, so the manuscript re-wraps and its 72ch measure widens with it.
  function setTextScale(v: number) {
    paperTextScale.update((s) => setScale(s, v));
  }
  function stepTextScale(dir: 1 | -1) {
    paperTextScale.update((s) => stepTargets(s, dir));
  }
  function resetTextScale() {
    paperTextScale.update((s) => resetTargets(s));
  }
  function setTextScaleTarget(panel: PaperPanelId, on: boolean) {
    paperTextScale.update((s) => setTarget(s, panel, on));
  }
  function setTextScaleAllTargets() {
    paperTextScale.update((s) => setAllTargets(s, true));
  }
  // CodeMirror caches line heights; a font-size change must invalidate them or
  // the scroller keeps the old geometry until the next edit (scroll position
  // and block-widget estimatedHeights both read stale).
  let seenEditorScale = -1;
  $effect(() => {
    const s = $paperTextScale.scale.editor;
    if (s === seenEditorScale) return;
    seenEditorScale = s;
    view?.requestMeasure();
  });
  function seedGutters(r: DOMRect) {
    if (!colEl) return;
    const content = colEl.querySelector(".cm-content") as HTMLElement | null;
    if (!content) return;
    const cs = getComputedStyle(content);
    const l = parseFloat(cs.marginLeft) / r.width;
    const rr = parseFloat(cs.marginRight) / r.width;
    paperLayout.update((s) => ({
      ...s,
      gutterL: s.gutterL ?? (Number.isFinite(l) ? l : 0.1),
      gutterR: s.gutterR ?? (Number.isFinite(rr) ? rr : 0.1),
    }));
  }
  function startMargin(side: "l" | "r", e: PointerEvent) {
    if (!colEl) return;
    e.preventDefault();
    seedGutters(colEl.getBoundingClientRect());
    dragSide = side;
    window.addEventListener("pointermove", moveMargin);
    window.addEventListener("pointerup", endMargin);
    window.addEventListener("pointercancel", endMargin);
  }
  function moveMargin(e: PointerEvent) {
    if (!dragSide || !colEl) return;
    const r = colEl.getBoundingClientRect();
    let f = dragSide === "l" ? (e.clientX - r.left) / r.width : (r.right - e.clientX) / r.width;
    const cur = get(paperLayout);
    const other = (dragSide === "l" ? cur.gutterR : cur.gutterL) ?? 0;
    const maxF = 1 - Math.min(0.6, 360 / r.width) - other;
    f = Math.max(0.02, Math.min(0.45, Math.min(f, maxF)));
    paperLayout.update((s) => (dragSide === "l" ? { ...s, gutterL: f } : { ...s, gutterR: f }));
    view?.requestMeasure();
  }
  function endMargin() {
    dragSide = null;
    window.removeEventListener("pointermove", moveMargin);
    window.removeEventListener("pointerup", endMargin);
    window.removeEventListener("pointercancel", endMargin);
  }

  onDestroy(endMargin);
  $effect(() => { if (!active) endMargin(); });

  // ---- outliner: active-heading tracking + collapse state ----------------
  const activeFrom = $derived.by(() => {
    const pos = $cursorPos;
    let lo = 0;
    let hi = outline.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (outline[mid].from <= pos) {
        ans = outline[mid].from;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return ans;
  });
  // Folded outline sections are remembered PER DOCUMENT and by heading (the node's `key`), not
  // by position: one shared list of "0/1"-style paths folded section 0/1 of EVERY document, and
  // pointed at a different section as soon as a heading was inserted above it.
  const collapsePrefix = $derived(`${activeDocPath}\n`);
  const collapsedSet = $derived(
    new Set($paperLayout.collapsed.filter((p) => p.startsWith(collapsePrefix)).map((p) => p.slice(collapsePrefix.length))),
  );
  function toggleCollapse(key: string) {
    const entry = collapsePrefix + key;
    paperLayout.update((s) => ({
      ...s,
      // Entries without a document prefix are the old positional ones: dropped as we go.
      collapsed: (s.collapsed.includes(entry) ? s.collapsed.filter((p) => p !== entry) : [...s.collapsed, entry]).filter((p) => p.includes("\n")),
    }));
  }

  // ---- title｜authors editing (writes YAML front-matter) -----------------
  // BYTE-MINIMAL (2026-11-08): the old Save re-dumped the whole block with
  // `author:` rebuilt as names only — affiliations, corresponding, email,
  // ORCID, equal-contributor, lead-contact and every comment were deleted,
  // and the title re-quoted. `frontmatterEdit.ts` changes only the title
  // scalar and the author names/entries, verifies every other key survived,
  // and refuses (a toast) rather than lose a byte. One isolated dispatch = one Undo.
  // The sheet (TitleEditor.svelte) edits structured rows — authors with
  // affiliations, corresponding, email, ORCID, equal contribution, lead
  // contact, plus the affiliations list — written by documentProperties.ts
  // through the same minimal patcher (only changed fields are touched).
  let titleEditOpen = $state(false);
  let titleSeed = $state<DocumentProperties>({ title: "", authors: [], affiliations: [] });
  async function openTitleEditor() {
    if (!view) return;
    const editor = view, generation = sessionGeneration, path = activeDocPath;
    const { readDocumentPropertiesFrom } = await import("./documentProperties");
    const seed = await readDocumentPropertiesFrom(editor.state.doc.toString());
    if (!sessionCurrent(generation, path) || view !== editor) return;
    titleSeed = seed;
    titleEditOpen = true;
  }
  async function saveTitleAuthors(next: DocumentProperties) {
    titleEditOpen = false;
    if (!view) return;
    const editor = view, generation = sessionGeneration, path = activeDocPath;
    const [dp, yaml, { isolateHistory }] = await Promise.all([import("./documentProperties"), import("js-yaml"), import("@codemirror/commands")]);
    if (!sessionCurrent(generation, path) || view !== editor) return;
    try {
      const changes = dp.planDocumentPropertiesWith(yaml, editor.state.doc.toString(), next);
      // Its own undo step: never joined to typing just before the Save.
      if (changes.length) editor.dispatch({ changes, annotations: isolateHistory.of("full") });
    } catch (err) {
      pushToast("error", "Title and authors were not changed", { detail: errMsg(err) });
    }
    editor.focus();
  }
  let viewMode = $state<PaperViewMode>(get(paperViewMode));
  let dismissedEmpty = $state(false);
  // W4: the shared autosave controller (stay-dirty + silent retry + sticky error
  // toast) replaces the hand-rolled 600ms saveTimer. `saved` flips true only on
  // a successful write (the old path set it optimistically).
  const autosave = createAutosave({
    name: "manuscript",
    delay: 600,
    isDirty: () => !!pm && !!activeDocPath && !saved,
    save: async () => {
      if (!pm) return;
      const owner = { generation: sessionGeneration, path: activeDocPath, root: pm.root };
      await waitForDocumentExport(`${owner.root}/${owner.path}`);
      await withIpcLock("project", "manuscript", async lease => {
        if (!sessionCurrent(owner.generation, owner.path) || get(projectModel)?.root !== owner.root) return;
        // Capture after acquiring the shared writer lease: waiting may have
        // admitted typing, a reference rewrite or a new document session.
        const snapshot = latest;
        const baseline = diskBaseline;
        const onDisk = await readManuscript(pm, owner.path);
        if (!sessionCurrent(owner.generation, owner.path) || get(projectModel)?.root !== owner.root) return;
        if (onDisk !== baseline && onDisk !== snapshot) {
          diskDiverged = true;
          throw new ConflictError("manuscript changed on disk");
        }
        await lease.assertOwned?.();
        await writeManuscript(pm, snapshot, owner.path);
        if (!sessionCurrent(owner.generation, owner.path)) return;
        diskBaseline = snapshot;
        // Typing during the write remains dirty for the trailing save.
        if (latest === snapshot) saved = true;
      }, { root: owner.root });
    },
  });
  const autosaveStatus = autosave.status;
  let hover = $state<{ target: ChipTarget; anchor: HTMLElement } | null>(null);
  let hoverHideTimer: ReturnType<typeof setTimeout> | undefined;
  let doiStatus = $state<"" | "fetching" | "error" | "added">("");
  let slideRepo = $state<SlideRepository | null>(null);
  let slidePickerOpen = $state(false), slidePickerN = $state(0);
  let slideInsertTarget: { path: string; pos: number; replace: boolean; original?: SlideEmbedRef | null } | null = null;
  function openSlidePicker(el?: HTMLElement) {
    if (!slideRepo || !view) { pushToast("info", "Open a project to insert a slide"); return; }
    slideInsertTarget = { path: activeDocPath, pos: el ? view.posAtDOM(el) : view.state.selection.main.head, replace: !!el, original: el ? parseSlideEmbed(view.state.doc.lineAt(view.posAtDOM(el)).text) : null };
    slidePickerN++; slidePickerOpen = true;
  }
  async function insertSlide(deck: string, slide: string) {
    const repo = slideRepo, target = slideInsertTarget, editor = view;
    if (!repo || !target || !editor) return;
    repo.invalidate();
    await repo.materialize({ deck, slide });
    if (repo !== slideRepo || editor !== view || target !== slideInsertTarget || target.path !== activeDocPath) return;
    const line = editor.state.doc.lineAt(target.pos);
    const old = target.replace ? parseSlideEmbed(line.text) : null;
    if (target.replace && (!old || old.id !== target.original?.id || old.deck !== target.original?.deck || old.slide !== target.original?.slide)) throw new Error("The slide block changed while the picker was open");
    const ref = newSlideEmbed(activeDocPath, deck, slide, old ? { id: old.id, width: old.width, caption: old.caption } : {});
    const text = serializeSlideEmbed({ ...ref, extra: old?.extra ?? [] });
    const edit = old ? { from: line.from, to: line.to, insert: text, anchor: line.from + text.length } : planSlideInsertion(editor.state.doc.toString(), target.pos, text);
    slidePickerOpen = false; slideInsertTarget = null;
    editor.dispatch({ changes: { from: edit.from, to: edit.to, insert: edit.insert }, selection: { anchor: edit.anchor }, userEvent: "input" });
    editor.focus();
  }
  async function openEmbeddedSlide(ref: SlideEmbedRef) {
    try { await autosave.flush(); if (!saved) throw new Error("Save the document before opening its slide"); requestOpenSlide(ref.deck, ref.slide); setFocusedMode("slide"); }
    catch (e) { pushToast("error", "Couldn't open slide", { detail: String(e) }); }
  }
  let pickerOpen = $state(false);
  let pickerOpenN = $state(0);
  let figRefPickerOpen = $state(false);
  let figRefOpenN = $state(0);
  // Bumped when figure data (re)loads so the preview re-renders on a pure
  // renumber/rename (no doc edit to trigger it otherwise).
  let figRefsRev = $state(0);
  // Reopening a picker while the previous instance is still animating OUT
  // would otherwise REVIVE that instance (Svelte keeps an outroing {#if} block
  // alive): stale query/stage and no onMount refocus, so keystrokes fall into
  // the document. The open counters key the blocks — every open is a fresh
  // instance.
  function openFigurePicker() {
    pickerOpenN += 1;
    pickerOpen = true;
  }
  function openFigRefPicker() {
    figRefOpenN += 1;
    figRefPickerOpen = true;
  }
  const subs: Array<() => void> = [];

  // Citekeys actually referenced in the manuscript (the red-dot "cited" state).
  // The shared scanner (lib/manuscript/citations.ts): code, math and front
  // matter are masked exactly as the renderer and flux-core mask them.
  const citedKeys = $derived(new Set(citedKeysIn(latestIdle)));
  const figures = $derived($figureRefs);
  const references = $derived($bibEntries);

  // The reference SEARCH pane searches the whole machine-global FluxLib (you search
  // to find any paper to cite); the bibliography (`references`) stays the project's
  // cited subset. Union so project-local-only entries (orphans) still surface.
  const libraryReferences = $derived.by(() => {
    if (!$fluxLibEntries.length) return references;
    const byKey = new Map<string, BibEntry>();
    for (const e of $fluxLibEntries) byKey.set(e.key, e);
    for (const e of references) if (!byKey.has(e.key)) byKey.set(e.key, e);
    return [...byKey.values()];
  });

  function localCorrectionContextStrings(): string[] {
    return [
      title,
      meta.title,
      ...meta.authors,
      ...references.flatMap((r) => [r.title, r.container ?? "", ...r.authors]),
      ...figures.flatMap((f) => [f.name, f.nickname ?? "", f.caption]),
    ].filter(Boolean);
  }

  function toggleLocalCorrections(): void {
    settings.update((value) => ({
      ...value,
      paperLocalCorrections: !value.paperLocalCorrections,
    }));
    localCorrectionStatus = get(settings).paperLocalCorrections ? "loading" : "off";
    view?.dispatch({}); // let the correction controller observe the preference immediately
    view?.focus();
  }

  // Settings can also change through the global Settings dialog, not only the
  // Paper status pill / command palette. Wake the per-editor controller in
  // either path without rebuilding the extension tree.
  $effect(() => {
    const enabled = $settings.paperLocalCorrections;
    if (!enabled) localCorrectionStatus = "off";
    else if (localCorrectionStatus === "off") localCorrectionStatus = "loading";
    view?.dispatch({});
  });

  // Citing a FluxLib entry not yet in this project: pull it into the project's
  // library.bib so the [@key] resolves in the preview, bibliography, and export.
  async function materializeCites(keys: string[]) {
    const root = pm?.root;
    if (!root || !keys.length) return;
    const have = new Set(references.map((e) => e.key));
    const missing = keys.filter((k) => k && !have.has(k));
    if (!missing.length) return;
    const { added } = await materializeIntoProject(root, missing);
    if (added.length) await loadBib(root);
  }

  // One materialization path for ALL citing routes (reference-search pane,
  // @-autocomplete, hand-typed [@key]): any cited key that lives in FluxLib but not
  // yet in this project's subset gets materialized. Converges — once materialized the
  // key joins `references`, so the next run finds nothing to do.
  $effect(() => {
    if (!pm?.root || !citedKeys.size) return;
    const have = new Set(references.map((e) => e.key));
    const libKeys = new Set($fluxLibEntries.map((e) => e.key));
    const missing = [...citedKeys].filter((k) => !have.has(k) && libKeys.has(k));
    if (missing.length) void materializeCites(missing);
  });

  async function addDoiFromPanel(d: string): Promise<string | null> {
    const r = await addUrlOrDoiToBib(d, pm?.root ?? null);
    return "error" in r ? null : r.key;
  }

  // ---- Cmd-K "Add DOI to FluxLib" (in-app input; window.prompt is disabled in
  // Electron). "library" mode adds to FluxLib only; "cite" also inserts [@key]. ----
  let doiPromptOpen = $state(false);
  let doiPromptMode = $state<"library" | "cite">("library");
  let doiPromptValue = $state("");
  let doiPromptError = $state("");
  // PAP-3: "+ New document" — an in-app modal. window.prompt is disabled in Electron
  // (returns null silently), so the shipped multi-document feature couldn't create anything.
  let folders = $state<string[]>([]);
  let newDocFolder = $state("");
  let creatingFolder = $state(false);
  let documentBusy = $state(false);
  async function refreshDocuments() {
    if (!pm) return;
    const tree = await listDocumentTree(pm);
    docs = tree.docs; folders = tree.folders;
  }
  let newDocOpen = $state(false);
  let newDocValue = $state("");
  function openDoiPrompt(mode: "library" | "cite") {
    doiPromptMode = mode;
    doiPromptValue = "";
    doiPromptError = "";
    doiPromptOpen = true;
  }
  function focusSelect(node: HTMLInputElement) {
    node.focus();
    node.select();
  }
  function focusEl(node: HTMLElement) {
    node.focus();
  }
  async function submitDoiPrompt() {
    const doi = doiPromptValue.trim();
    if (!doi || doiStatus === "fetching") return;
    doiPromptError = "";
    doiStatus = "fetching";
    const generation = sessionGeneration, path = activeDocPath;
    if (doiPromptMode === "cite") {
      const r = await addUrlOrDoiToBib(doi, pm?.root ?? null);
      if (!sessionCurrent(generation, path)) return;
      if ("error" in r) {
        doiStatus = "";
        doiPromptError = r.error;
        return;
      }
      doiStatus = "";
      doiPromptOpen = false;
      if (view) writeCiteGroup(view, [r.key]);
    } else {
      const r = await addUrlOrDoiToLibrary(doi);
      if ("error" in r) {
        doiStatus = "";
        doiPromptError = r.error;
        return;
      }
      doiStatus = "added";
      doiPromptOpen = false;
      setTimeout(() => {
        if (doiStatus === "added") doiStatus = "";
      }, 2400);
    }
  }

  // ---- comments ----------------------------------------------------------
  type DraftThread = CommentThread & { draft?: boolean };
  let threads = $state<DraftThread[]>([]);
  let activeComment = $state<string | null>(null);
  let cRanges = $state<Map<string, { from: number; to: number }>>(new Map());
  let commentSaveTimer: ReturnType<typeof setTimeout> | undefined;
  let commentsDirty = false;
  let commentRevision = 0;
  // The threads as this editor last read them from, or wrote them to, the sidecar: the base of
  // the three-way merge (`rebaseCommentThreads`) that keeps an agent's reply when we save.
  let commentBase: CommentThread[] | null = null;
  let pendingCommentWrite: Promise<void> = Promise.resolve();
  const commentAuthor = pm?.manifest.authors?.[0]?.name || "You";
  const commentCount = $derived(threads.filter((t) => !t.draft && !t.resolved).length);

  function syncRanges() {
    if (view) cRanges = commentRanges(view);
  }

  function scheduleCommentSave() {
    if (!pm) return;
    commentsDirty = true; commentRevision++;
    clearTimeout(commentSaveTimer);
    commentSaveTimer = setTimeout(() => {
      commentSaveTimer = undefined;
      void flushComments().catch(e => pushToast("error", "Couldn’t save comments", { detail: errMsg(e) }));
    }, 600);
  }

  /** Failed or in-flight comment writes remain dirty and block disposal. */
  async function flushComments() {
    clearTimeout(commentSaveTimer); commentSaveTimer = undefined;
    await pendingCommentWrite.catch(() => {});
    if (!pm || !commentsDirty) return;
    const generation = sessionGeneration, path = activeDocPath, revision = commentRevision;
    const write = persistThreadsTo(path);
    pendingCommentWrite = write.then(() => {});
    const result = await write;
    if (!result || !sessionCurrent(generation, path)) return;
    if (revision === commentRevision) commentsDirty = false;
    adoptWrittenThreads(result);
  }
  /** After a save that merged in something from disk (an agent's reply the editor had not
   *  heard of yet — the watcher drops that event as our own write's echo), show it. Edits made
   *  while the save was in flight stay: the merge's base is exactly what this save sent. */
  function adoptWrittenThreads({ sent, written }: { sent: CommentThread[]; written: CommentThread[] }) {
    const hasDraft = threads.some((t) => t.draft);
    if (hasDraft) { commentBase = sent; return; } // a draft keeps the margin still; disk is right
    commentBase = written;
    if (written.length === sent.length && written.every((t, i) => t === sent[i])) return;
    showThreads(rebaseCommentThreads(sent, threads, written));
  }
  /** Replace the margin's threads, keeping each open thread's LIVE range (falling back to its
   *  stored anchor for a thread that is new or reopened here). */
  function showThreads(next: DraftThread[]) {
    if (!view) { threads = next; return; }
    const doc = view.state.doc.toString();
    const effects = [];
    for (const t of threads) effects.push(removeCommentMark.of(t.id));
    for (const t of next) {
      const r = t.resolved ? null : cRanges.get(t.id) ?? resolveAnchor(doc, t.anchor);
      if (r) effects.push(addCommentMark.of({ id: t.id, from: r.from, to: r.to }));
    }
    threads = next;
    if (activeComment && !next.some((t) => t.id === activeComment && !t.resolved)) activeComment = null;
    if (effects.length) view.dispatch({ effects });
    syncRanges();
  }

  // A new comment is written ON its text, in the card (it used to summon the margin's pane).
  // `forInbox`: false = a note to yourself, which agents are not shown; true = sent to the AI
  // Inbox (owner, 2026-11-18: "a mechanism where it is possible to add a comment … and have it
  // NOT go to the AI inbox … a different icon/button for 'send it to the AI inbox'").
  function startComment(forInbox = false) {
    if (!view) return;
    const sel = view.state.selection.main;
    if (sel.empty) return;
    const pending = threads.find((t) => t.draft);
    if (pending) {
      // One unsent comment at a time. An empty one gives way; one with words in it is kept,
      // and gets the keyboard back instead (starting another must not throw those words away).
      const field = document.querySelector<HTMLTextAreaElement>(`[data-comment-thread="${CSS.escape(pending.id)}"] textarea[aria-label="New comment"]`);
      if (field?.value.trim()) { field.focus(); return; }
      cancelNew(pending.id);
    }
    const id = newId();
    const doc = view.state.doc.toString();
    const anchor = makeAnchor(doc, sel.from, sel.to);
    threads = [...threads, { id, anchor, resolved: false, messages: [], inbox: forInbox, draft: true }];
    view.dispatch({ effects: [addCommentMark.of({ id, from: sel.from, to: sel.to }), setCommentActive.of(id)] });
    activeComment = id;
    syncRanges();
    const editor = view;
    // The mark is in the page after the editor's next measure: hang the card from it then.
    editor.requestMeasure({
      read: () => highlightElement(id),
      write: (el) => {
        if (el) commentCard = { id, anchor: el, pinned: true };
        else summonPane("comments"); // off screen: the pane still has it
      },
    });
  }
  const highlightElement = (id: string) => view?.contentDOM.querySelector<HTMLElement>(`.cm-comment-hl[data-cid="${CSS.escape(id)}"]`) ?? null;

  // ---- the card on the highlighted text --------------------------------------------------
  // Rest the pointer on a highlight and its thread opens there; move onto the card and it stays;
  // leave both and it goes. A click on the highlight (or writing a new comment) pins it: then
  // it stays until Esc, a click elsewhere, or the comment is sent, resolved or deleted.
  let commentCard = $state<{ id: string; anchor: HTMLElement; pinned: boolean } | null>(null);
  let cardShowTimer: ReturnType<typeof setTimeout> | undefined;
  let cardHideTimer: ReturnType<typeof setTimeout> | undefined;
  const CARD_SHOW_MS = 240, CARD_HIDE_MS = 260;
  const cardThread = $derived(commentCard ? threads.find((t) => t.id === commentCard!.id) ?? null : null);
  function closeCommentCard() {
    clearTimeout(cardShowTimer); clearTimeout(cardHideTimer);
    const draft = commentCard && threads.find((t) => t.id === commentCard!.id && t.draft);
    commentCard = null;
    if (draft) cancelNew(draft.id); // an unsent comment does not outlive its card
  }
  // Words typed into the card and not yet sent (a new comment, a reply, an edit): such a card
  // closes only on purpose (Esc, Cancel, Send), never because the pointer or the caret moved on.
  const cardHasWriting = () => {
    const el = commentCard && document.querySelector(`[data-comment-card="${CSS.escape(commentCard.id)}"]`);
    return !!el && [...el.querySelectorAll("textarea")].some((field) => field.value.trim() !== "");
  };
  let lastTyped = 0;
  const TYPING_QUIET_MS = 700;
  function hoverComment(hit: { id: string; el: HTMLElement } | null) {
    clearTimeout(cardShowTimer);
    if (hit) {
      clearTimeout(cardHideTimer);
      if (commentCard?.id === hit.id || commentCard?.pinned) return; // already showing it, or busy with another
      // Text that slides under a resting pointer while you type is not a pointer asking.
      if (performance.now() - lastTyped < TYPING_QUIET_MS) return;
      cardShowTimer = setTimeout(() => { if (hit.el.isConnected && !commentCard?.pinned) commentCard = { id: hit.id, anchor: hit.el, pinned: false }; }, CARD_SHOW_MS);
    } else leaveCommentCard();
  }
  function leaveCommentCard() {
    clearTimeout(cardHideTimer);
    if (!commentCard || commentCard.pinned) return;
    cardHideTimer = setTimeout(() => {
      if (!commentCard || commentCard.pinned) return;
      // Typing in it keeps it, wherever the pointer has gone.
      const el = document.querySelector(`[data-comment-card="${CSS.escape(commentCard.id)}"]`);
      if (!el?.contains(document.activeElement)) commentCard = null;
    }, CARD_HIDE_MS);
  }
  // A key went to the manuscript: you are writing. A card you were reading gets out of the way
  // (click into commented text and type, and nothing is left hanging over the line); a comment
  // you are in the middle of WRITING stays, because it holds unsent words.
  function typedInManuscript() {
    lastTyped = performance.now();
    clearTimeout(cardShowTimer);
    if (commentCard && !threads.some((t) => t.id === commentCard!.id && t.draft) && !cardHasWriting()) { clearTimeout(cardHideTimer); commentCard = null; }
  }
  // Working in a card that only hover opened (a click on Reply, a tag) makes it yours: pinned.
  function pinCommentCard() {
    clearTimeout(cardHideTimer);
    if (commentCard && !commentCard.pinned) commentCard = { ...commentCard, pinned: true };
  }
  // The piece of highlight the card hangs from left the page (the editor redrew the line, or
  // it scrolled far away). Hang from the new piece if there is one; a hover card just goes; a
  // pinned one waits, hidden, and comes back with its text.
  function cardAnchorLost() {
    if (!commentCard) return;
    const again = highlightElement(commentCard.id);
    if (again) commentCard = { ...commentCard, anchor: again };
    else if (!commentCard.pinned) commentCard = null;
  }
  function clickComment(id: string, el: HTMLElement) {
    clearTimeout(cardShowTimer); clearTimeout(cardHideTimer);
    focusComment(id, false);
    if (commentCard?.id !== id || !commentCard.pinned) {
      const draft = commentCard && threads.find((t) => t.id === commentCard!.id && t.draft);
      if (draft && draft.id !== id) cancelNew(draft.id);
      // Marking it active redraws its mark: hang from the piece that is in the page NOW.
      commentCard = { id, anchor: el.isConnected ? el : (highlightElement(id) ?? el), pinned: true };
    }
  }
  // The card follows its comment out: resolved, deleted, another document, text scrolled away.
  $effect(() => {
    if (!commentCard) return;
    const t = cardThread;
    if (!t || t.resolved || !commentCard.anchor.isConnected) {
      const again = t && !t.resolved ? highlightElement(t.id) : null;
      if (again) commentCard = { ...commentCard, anchor: again };
      else { clearTimeout(cardHideTimer); commentCard = null; }
    }
  });
  // A click anywhere but the card or its own highlight lets a pinned card go.
  function cardOutsidePress(e: MouseEvent) {
    if (!commentCard?.pinned) return;
    const target = e.target as Element | null;
    const id = CSS.escape(commentCard.id);
    if (target?.closest?.(`[data-comment-card="${id}"]`) || target?.closest?.(`.cm-comment-hl[data-cid="${id}"]`)) return;
    if (cardHasWriting()) return;
    closeCommentCard();
  }
  function openCommentInMargin(id: string) {
    clearTimeout(cardHideTimer);
    commentCard = null;
    summonPane("comments");
    focusComment(id);
  }

  // ---- tags, colour and the AI Inbox ------------------------------------------------------
  const commentTagDefs = $derived(parseTagDefs($settings.paperCommentTags));
  function defineCommentTag(raw: string): string {
    const name = normalizeTag(raw);
    if (name) settings.update((s) => ({ ...s, paperCommentTags: formatTagDefs(withTag(parseTagDefs(s.paperCommentTags), name)) }));
    return name;
  }
  const changeThreads = (next: DraftThread[], id: string) => {
    threads = next;
    if (!threads.find((t) => t.id === id)?.draft) scheduleCommentSave();
  };
  function editComment(id: string, index: number, body: string) {
    changeThreads(editCommentMessage({ version: 1, threads }, id, index, body).threads, id);
  }
  function tagComment(id: string, tags: string[]) {
    changeThreads(setCommentTags({ version: 1, threads }, id, tags).threads, id);
  }
  function routeComment(id: string, inbox: boolean) {
    changeThreads(setCommentInbox({ version: 1, threads }, id, inbox).threads, id);
    if (inbox && !threads.find((t) => t.id === id)?.draft) fluxAiSignal("sent");
  }
  // A comment with a coloured tag wears that colour in the text. Compared with what the editor
  // HOLDS, not with what was last sent: a replaced editor state starts with none.
  $effect(() => {
    const colors = new Map<string, string>();
    for (const t of threads) { const c = commentColor(commentTagDefs, t.tags); if (c) colors.set(t.id, c); }
    if (!view) return;
    const held = commentColors(view);
    if (held.size === colors.size && [...colors].every(([id, c]) => held.get(id) === c)) return;
    view.dispatch({ effects: setCommentColors.of(colors) });
  });

  function submitNew(id: string, body: string) {
    threads = threads.map((t) =>
      t.id === id
        ? { ...t, draft: false, messages: [{ author: commentAuthor, body, createdAt: new Date().toISOString(), kind: "human" as const }] }
        : t,
    );
    if (threads.some((t) => t.id === id && commentInInbox(t))) fluxAiSignal("sent"); // a comment for Flux AI: the mark answers
    scheduleCommentSave();
  }
  function cancelNew(id: string) {
    threads = threads.filter((t) => t.id !== id);
    view?.dispatch({ effects: removeCommentMark.of(id) });
    if (activeComment === id) activeComment = null;
    syncRanges();
  }
  $effect(() => {
    const root = pm?.root, doc = activeDocPath;
    if (!root || !doc || !ready) return;
    return registerCommentOwner(root, doc, async (id, intent) => {
      if (intent.kind === "reply") replyComment(id, intent.body);
      else reopenComment(id);
      await flushComments();
    });
  });
  function replyComment(id: string, body: string) {
    // The same pure append the headless inbox uses (twin rule); `kind` tells the inbox a human answered.
    threads = appendCommentMessage({ version: 1, threads }, id, { author: commentAuthor, body, createdAt: new Date().toISOString(), kind: "human" }).threads;
    scheduleCommentSave();
  }
  function resolveComment(id: string) {
    // PAP-9: snapshot the mark's LIVE range into the anchor before removing it. The debounced
    // save reads live ranges to persist anchors; once the mark is gone it can't, so it would
    // persist the stale creation-anchor and reopen would mis-anchor. Re-derive from cRanges now.
    const live = cRanges.get(id);
    const doc = view?.state.doc.toString() ?? "";
    threads = threads.map((t) =>
      t.id === id
        ? { ...t, resolved: true, anchor: live ? makeAnchor(doc, live.from, live.to) : t.anchor }
        : t,
    );
    view?.dispatch({ effects: removeCommentMark.of(id) });
    syncRanges();
    scheduleCommentSave();
  }
  function reopenComment(id: string) {
    threads = threads.map((t) => (t.id === id ? { ...t, resolved: false } : t));
    const t = threads.find((x) => x.id === id);
    const doc = view?.state.doc.toString() ?? "";
    if (t && view) {
      const r = resolveAnchor(doc, t.anchor);
      if (r) view.dispatch({ effects: addCommentMark.of({ id, from: r.from, to: r.to }) });
    }
    syncRanges();
    scheduleCommentSave();
  }
  function deleteComment(id: string) {
    threads = threads.filter((t) => t.id !== id);
    view?.dispatch({ effects: removeCommentMark.of(id) });
    if (activeComment === id) activeComment = null;
    syncRanges();
    scheduleCommentSave();
  }
  function focusComment(id: string, reveal = true) {
    activeComment = id;
    view?.dispatch({ effects: setCommentActive.of(id) });
    const r = cRanges.get(id);
    // From the pane: bring its text into view. From a click ON the text: it is already there.
    if (reveal && r && view) view.dispatch({ effects: EditorView.scrollIntoView(r.from, { y: "center" }) });
  }

  // ---- preview + export --------------------------------------------------
  let previewActive = $state(false);
  let exportOpen = $state(false);
  let exportBusy = $state(false);
  // The receipt (ExportReceipt.svelte): the one account of an export, from the press of Export
  // to the file on disk or the reason there is none. exportBusy stays the "an export is
  // running" flag the status bar and the re-entry guard read.
  let exportRun = $state<ExportRun | null>(null);
  let exportRunSerial = 0;
  const QUARTO_STEPS = ["Saving", "Preparing", "Rendering", "Finishing"] as const;
  const INAPP_STEPS = ["Saving", "Composing", "Writing"] as const;
  function beginRun(plan: ExportPlan) {
    exportRun = {
      id: ++exportRunSerial,
      label: EXPORT_FORMATS.find((f) => f.id === plan.format)?.label ?? plan.format.toUpperCase(),
      file: plan.outPath.replace(/^.*[\\/]/, "") || `manuscript.${plan.format}`,
      outPath: plan.outPath,
      state: "running",
      steps: viaQuarto(plan) ? QUARTO_STEPS : INAPP_STEPS,
      step: 0,
      log: "",
      startedAt: Date.now(),
      cancellable: true,
      warnings: [],
    };
  }
  function stageRun(step: number, log = "") {
    if (exportRun?.state !== "running") return;
    exportRun.step = step;
    exportRun.log = log;
  }
  /** End the run: the receipt becomes the result and the status bar's Export comes back. */
  function endRun(state: "done" | "cancelled", note = "") {
    exportBusy = false;
    if (!exportRun) return;
    exportRun.state = state;
    exportRun.endedAt = Date.now();
    exportRun.cancellable = false;
    exportRun.cancelling = false;
    if (note) exportRun.note = note;
  }
  function failRun(title: string, detail = "") {
    exportBusy = false;
    if (!exportRun) { pushToast("error", title, detail ? { detail } : {}); return; }
    exportRun.state = "failed";
    exportRun.endedAt = Date.now();
    exportRun.cancellable = false;
    exportRun.cancelling = false;
    exportRun.error = { title, ...(detail ? { detail } : {}) };
  }
  let quartoAvail = $state(false);
  // Installing Quarto from "Set up Flux…" unblocks Word export without reopening Paper.
  $effect(() => quartoReady.subscribe((ready) => { if (ready) quartoAvail = true; }));
  // Live render progress (Quarto streams its log through quarto:log).
  let exportToken = $state("");
  let exportCancelled = $state(false);
  let exportAbort: AbortController | undefined;

  const EXPORT_FORMATS: readonly ExportFormat[] = [
    { id: "pdf", label: "PDF", ext: "pdf" },
    { id: "docx", label: "Word", ext: "docx" },
    { id: "html", label: "HTML", ext: "html" },
  ];
  // Journal styles are EXPORT-ONLY by design — the writer never restyles for a
  // journal. Each produces a submission manuscript as Word or PDF (Quarto);
  // the house style keeps its in-app PDF/HTML engines.
  const HOUSE_STYLE_ID = "flux";
  const EXPORT_STYLES: readonly ExportStyleOption[] = journalStyleOptions().map(s => ({ ...s, ...(s.id === "flux" ? {} : { formats: s.formats ?? ["docx"], journal: true }) }));
  let exportPlan = $state<ExportPlan>({ format: "pdf", style: HOUSE_STYLE_ID, outPath: "", stage: "initial" });
  /** The last journal export's summary (shown in its panel until dismissed). */
  let exportSummary = $state<{ summary: import("../../../lib/style/journalSummary").ExportSummary; notesPath?: string; outPath: string } | null>(null);
  const isJournalStyle = (id: string) => !!resolveJournalStyle(id, BUILTIN_JOURNAL_STYLES).manuscript;
  // "n of m references matched" for the export dialog, computed when library docs are
  // picked (pickZoteroLibraryDocs). Cleared on dialog open: the bib may have changed.
  let zoteroMatchSummary = $state("");

  // Bare-quarto parity for the in-app Word export: the SHARED prep core
  // (src/lib/exportPrep.ts) walks the include tree, bakes composed model
  // captions into EMPTY embed alts (Quarto reads the alt as the figcaption —
  // canonical embeds carry none), demotes embed ids and literalizes `@fig-…`
  // refs, then hands back the restore closure. flux-core's `compile` runs the
  // very same function, so the two engines cannot drift.
  async function transformDocsForQuarto(
    fb: NonNullable<ReturnType<typeof fileBridge>>,
    style: ResolvedJournalStyle,
    markCitationsForZotero = false,
    documentPath = activeDocPath,
    repository = slideRepo,
    assertOwned?: () => Promise<void>,
    root = pm?.root,
    snapshot = captureManuscriptSnapshot(),
    capturedLive?: ReadonlyMap<string, string>,
    capturedBibliography?: { originalPath: string; replacement: string },
    journal?: { stage: "initial" | "final"; bibText: string; format: string },
  ): Promise<{ restore: () => Promise<void>; journal?: import("../../../lib/style/journalManuscript").AssemblyReport }> {
    if (!root) return { restore: async () => {} };
    const { readQmdTree } = await import("../../../lib/exportQmd");
    const { readLiveFigureReferenceDocuments, flushLiveReferenceDocuments } = await import("../../../lib/project/figureReferenceSync");
    const live = capturedLive ?? new Map(readLiveFigureReferenceDocuments(root).map(d => [`${root}/${d.path}`, d.text]));
    const tree = await readQmdTree(`${root}/${documentPath}`, { readText: async p => live.get(p) ?? await fb.readText(p) });
    await flushLiveReferenceDocuments(root, tree.files);
    const renders = await materializeRenders(root, tree.expanded, snapshot.figures);
    if (renders.failed.length) throw new Error(`No render could be produced for: ${renders.failed.join(", ")}`);
    const refs = snapshot.figures.refs;
    const figureContext = snapshot.figures.context(style);
    // Journal submission assembly (Nature/Science/Cell/bioRxiv): bibliography
    // records, the venue's stage, and — for PDF — 300-dpi PNGs in place of the
    // figure SVGs, written beside the document for this render only.
    let journalPrep: Parameters<typeof prepareExport>[1]["journal"];
    const rasterFiles: string[] = [];
    if (style.manuscript && journal) {
      const records: Record<string, import("../../../lib/references/zoteroFields").CslRecord> = {};
      if (/^\s*@/m.test(journal.bibText)) {
        const { getCite } = await import("../../../lib/references/bibtex");
        const Cite = await getCite();
        for (const rec of new Cite(journal.bibText).data as import("../../../lib/references/zoteroFields").CslRecord[]) if (rec?.id) records[String(rec.id)] = rec;
      }
      const docDir = documentPath.includes("/") ? documentPath.slice(0, documentPath.lastIndexOf("/")) : "";
      const figureImages = new Map<string, string>();
      if (journal.format === "pdf") {
        const { svgFigureEmbeds, rasterWidthFor, JOURNAL_FIGURE_DIR_PREFIX } = await import("../../../lib/style/journalFigures");
        const { JOURNAL_FIGURE_DPI } = await import("../../../lib/style/journalPresets");
        const { domRasterizeSvg } = await import("../../../lib/references/docxSvgFallback");
        const raster = domRasterizeSvg();
        const docAbs = `${root}/${documentPath}`;
        const token = crypto.randomUUID().slice(0, 8);
        for (const e of svgFigureEmbeds(tree.expanded, docAbs)) {
          try {
            const svg = await fb.readText(e.svgPath);
            const width = rasterWidthFor(svg, JOURNAL_FIGURE_DPI);
            const vb = /viewBox="[\d.\-\s]*?([\d.]+)\s+([\d.]+)"/.exec(svg.slice(0, 2000));
            const height = vb ? Math.round((width * Number(vb[2])) / Number(vb[1])) : Math.round(width * 0.75);
            const name = `${JOURNAL_FIGURE_DIR_PREFIX}${token}-${e.label}.png`;
            const abs = `${root}/${docDir ? docDir + "/" : ""}${name}`;
            await assertOwned?.();
            await fb.writeFile(abs, await raster(svg, width, height));
            rasterFiles.push(abs);
            figureImages.set(e.label, name);
          } catch {
            /* this figure keeps its SVG — rsvg-convert still places it */
          }
        }
      }
      journalPrep = {
        style,
        stage: journal.stage,
        records,
        supplementaryFigures: [...figureContext.values()].filter((f) => f.family.id === "supplementary").length,
        docDir,
        figureImages,
      };
    }
    const dropRasters = async () => { for (const f of rasterFiles) await fb.remove?.(f).catch(() => {}); };
    const release = holdDocumentExport(tree.files);
    try {
    const prep = await prepareExport(
      {
        readText: async (abs) => {
          const disk = await fb.exists(abs) ? await fb.readText(abs) : null;
          // CodeMirror exposes LF text even when an untouched file uses CRLF.
          // Compare the editor representation, but journal the exact disk bytes.
          if (live.has(abs) && disk?.replace(/\r\n?/g, "\n") !== live.get(abs)!.replace(/\r\n?/g, "\n")) throw new Error("An included document changed before export preparation; retry");
          return disk;
        },
        writeText: async (abs, text) => { await assertOwned?.(); await fb.writeText(abs, text); },
      },
      {
        entry: `${root}/${documentPath}`,
        recovery: { root: root, id: crypto.randomUUID(), io: {
          assertOwned,
          readText: async p => await fb.exists(p) ? fb.readText(p) : null,
          writeText: async (p, text) => { await assertOwned?.(); await fb.writeText(p, text); },
          stat: fb.stat?.bind(fb), setTimes: fb.setTimes?.bind(fb), fsyncDir: fb.fsyncDir?.bind(fb),
          validatePath: async p => { if (fb.projectAssetPath && await fb.exists(p)) await fb.projectAssetPath(root, p.slice(root.replace(/\/$/, "").length+1)); },
          removeFile: async p => { if (!fb.remove) throw new Error("Export recovery requires file removal support"); await fb.remove(p); },
        } },
        signal: exportAbort?.signal,
        ctx: {
          captions: new Map(refs.filter((r) => r.caption?.trim()).map((r) => [r.label, r.caption])),
          // THE editor's family numbering (figfamily.ts) — never embed-order.
          // Styled for the target venue; the editor's own refs stay house-form.
          figures: figureContext,
          panels: style.figures.panels,
        },
        structure: { order: style.structure.order, aliases: NATURE_ROLE_ALIASES },
        journal: journalPrep,
        markCitations: markCitationsForZotero,
        capturedBibliography,
        transformSlides: async (text, file) => {
          if (!repository) return text;
          const { prepareSlideQuarto } = await import("../../../lib/slide/embedQuarto");
          return prepareSlideQuarto(text, file, root, repository, false, undefined, exportAbort?.signal);
        },
      },
    );
    return { restore: async () => { try { await prep.restore(); } finally { release(); await dropRasters(); } }, journal: prep.journal };
    } catch (error) { release(); await dropRasters(); throw error; }
  }

  /** The project's cited records (references/library.bib), keyed by citekey. */
  async function readCiteItems(
    fb: NonNullable<ReturnType<typeof fileBridge>>,
  ): Promise<Record<string, import("../../../lib/references/zoteroFields").CslRecord>> {
    const items: Record<string, import("../../../lib/references/zoteroFields").CslRecord> = {};
    if (!pm) return items;
    const { getCite } = await import("../../../lib/references/bibtex");
    const bibRel = pm.manifest?.references?.library ?? "references/library.bib";
    const bibText = await fb.readText(`${pm.root}/${bibRel}`);
    const Cite = await getCite();
    for (const rec of (new Cite(bibText).data as { id?: string }[]) ?? []) {
      if (rec?.id) items[String(rec.id)] = rec as never;
    }
    return items;
  }

  /** Harvest the Zotero item identities out of the picked .docx files. */
  async function harvestLibraryDocs(
    fb: NonNullable<ReturnType<typeof fileBridge>>,
    docs: string[],
  ): Promise<import("../../../lib/references/zoteroFields").ZoteroLibraryIndex | null> {
    if (!docs.length) return null;
    const { harvestZoteroLibrary } = await import("../../../lib/references/zoteroFields");
    return harvestZoteroLibrary(
      await Promise.all(
        docs.map(async (abs) => ({
          name: abs.replace(/^.*\//, ""),
          bytes: new Uint8Array(await fb.readFile(abs)),
        })),
      ),
    );
  }

  /** Rewrite the rendered .docx so its citations are live Zotero fields.
   *
   *  The heavy lifting is the shared pure core (references/zoteroFields.ts) that
   *  flux-core's `compile` also calls; this side only does the IO the renderer owns. */
  async function applyZoteroFields(
    fb: NonNullable<ReturnType<typeof fileBridge>>,
    plan: ExportPlan,
    input: Uint8Array,
    documentPath = activeDocPath,
    root = pm?.root,
    bibText?: string,
  ): Promise<{ bytes: Uint8Array; summary: { citations: number; bound: number; notesPlain: number } }> {
    if (!root) throw new Error("The project was closed during export");
    const { injectZoteroFields, resolveCslIdentity } = await import(
      "../../../lib/references/zoteroFields"
    );
    const { getCite } = await import("../../../lib/references/bibtex");
    const Cite = await getCite();
    const items = bibText === undefined ? await readCiteItems(fb) : Object.fromEntries((/^\s*@/m.test(bibText) ? new Cite(bibText).data : []).map((item: { id?: string }) => [String(item.id), item]));
    const harvested = await harvestLibraryDocs(fb, plan.zoteroLibraryDocs ?? []);

    // The style Zotero will reformat to must be the one the render used — the shared
    // resolver (journal-style asset → front-matter csl → _quarto.yml) over the bridge.
    const style = resolveJournalStyle(plan.style, BUILTIN_JOURNAL_STYLES);
    const identity = await resolveCslIdentity((p) => fb.readText(p).catch(() => null), {
      root: root,
      docPath: `${root}/${documentPath}`,
      styleCsl: style.csl,
    });

    const { bytes, report } = injectZoteroFields(input, {
      items,
      styleId: identity.styleId,
      locale: identity.locale,
      index: harvested,
    });
    return { bytes, summary: { citations: report.citations, bound: report.bound, notesPlain: report.notesPlain } };
  }

  /** Pick Word documents that already contain Zotero citations, to bind against.
   *  A successful pick also computes the dialog's "n of m references matched" line,
   *  so the user learns BEFORE exporting whether the files actually carry a library. */
  // ---- reference style (CSL) for Pandoc-rendered exports -----------------
  // The shipped styles ride the bundle (lazy chunk); picking one copies it into
  // references/styles/ and writes the document's `csl:` through the minimal
  // front-matter editor. Export-only: the editor's chips never change.
  const shippedCsl = import.meta.glob("../../../../resources/csl/*.csl", { query: "?raw", import: "default" }) as Record<string, () => Promise<string>>;
  const shippedCslIds = Object.keys(shippedCsl).map((k) => k.replace(/^.*\//, "").replace(/\.csl$/, "")).sort();
  let cslOptions = $state<{ value: string; label: string }[]>([]);
  let cslCurrent = $state("");
  async function loadCslChoices() {
    const { cslInfo, cslTargetOf, cslProjectRel } = await import("../../../lib/references/cslCatalog");
    const opts: { value: string; label: string }[] = [];
    for (const id of shippedCslIds) {
      const loader = Object.entries(shippedCsl).find(([k]) => k.endsWith(`/${id}.csl`))?.[1];
      const info = loader ? cslInfo(await loader()) : null;
      opts.push({ value: `shipped:${id}`, label: info?.title ?? id });
    }
    const declared = view ? frontMatterField(view.state.doc.toString(), "csl") : undefined;
    let current = "";
    if (declared) {
      const target = cslTargetOf(activeDocPath, declared);
      const shipped = shippedCslIds.find((id) => target === cslProjectRel(`${id}.csl`));
      current = shipped ? `shipped:${shipped}` : `file:${declared}`;
      if (!shipped) opts.push({ value: current, label: declared.replace(/^.*\//, "") });
    }
    cslOptions = opts;
    cslCurrent = current;
  }
  async function setDocumentCsl(choice: string): Promise<string | null> {
    const fb = fileBridge();
    const editor = view, generation = sessionGeneration, path = activeDocPath;
    if (!editor || !pm || !fb) return null;
    const root = pm.root;
    const cat = await import("../../../lib/references/cslCatalog");
    let value: string | null = null;
    let result = choice;
    try {
      if (choice.startsWith("shipped:")) {
        const id = choice.slice(8);
        const loader = Object.entries(shippedCsl).find(([k]) => k.endsWith(`/${id}.csl`))?.[1];
        if (!loader) return null;
        const rel = cat.cslProjectRel(`${id}.csl`);
        const text = await loader();
        const existing = (await fb.exists(`${root}/${rel}`)) ? await fb.readText(`${root}/${rel}`) : null;
        if (existing !== text) await fb.writeText(`${root}/${rel}`, text);
        value = cat.cslFrontMatterValue(path, rel);
      } else if (choice === "__load__") {
        if (!fb.openFiles) {
          pushToast("error", "Picking a file needs the desktop app");
          return null;
        }
        const picked = (await fb.openFiles([{ name: "CSL citation style", extensions: ["csl"] }]))?.[0];
        if (!picked) return null;
        const text = await fb.readText(picked);
        const info = cat.cslInfo(text);
        if (!info) {
          pushToast("error", "That file is not a CSL citation style", { detail: picked });
          return null;
        }
        const rel = cat.cslProjectRel(picked);
        await fb.writeText(`${root}/${rel}`, text);
        value = cat.cslFrontMatterValue(path, rel);
        result = `file:${value}`;
        if (!cslOptions.some((o) => o.value === result)) cslOptions = [...cslOptions, { value: result, label: info.title }];
      } else if (choice.startsWith("file:")) {
        return choice; // already the document's style
      }
      if (!sessionCurrent(generation, path) || view !== editor) return null;
      const changes = await planSetScalarKey(editor.state.doc.toString(), "csl", value);
      if (changes.length) {
        const { isolateHistory } = await import("@codemirror/commands");
        editor.dispatch({ changes, annotations: isolateHistory.of("full") });
      }
      cslCurrent = result;
      return result;
    } catch (err) {
      pushToast("error", "The reference style was not changed", { detail: errMsg(err) });
      return null;
    }
  }

  async function pickZoteroLibraryDocs(): Promise<string[] | null> {
    const fb = fileBridge();
    if (!fb?.openFiles) {
      pushToast("error", "Picking files needs the desktop app");
      return null;
    }
    const picked = await fb.openFiles([
      { name: "Word documents with Zotero citations", extensions: ["docx"] },
    ]);
    if (picked?.length) {
      zoteroMatchSummary = "";
      try {
        const { countMatches } = await import("../../../lib/references/zoteroFields");
        const items = await readCiteItems(fb);
        const keys = Object.keys(items);
        const index = await harvestLibraryDocs(fb, picked);
        if (keys.length && index)
          zoteroMatchSummary = `${countMatches(keys, items, index)} of ${keys.length} reference${
            keys.length === 1 ? "" : "s"
          } matched`;
      } catch {
        // The count is advisory; a failure to compute it must not block the pick.
      }
    }
    return picked;
  }

  /** Default destination for a (format, style) pair. Everything lands in
   *  `exports/` — including Word, which used to be written beside the .qmd with
   *  no say in the matter. The style id joins the name so exporting the same
   *  manuscript for two journals doesn't overwrite one with the other. */
  function defaultOutPath(format: ExportFormat["id"], styleId: string): string {
    const ext = EXPORT_FORMATS.find((f) => f.id === format)?.ext ?? format;
    const base = (meta.title || activeDocPath.replace(/^.*\//, "").replace(/\.qmd$/i, "") || "manuscript")
      .replace(/[^\w-]+/g, "-")
      .toLowerCase()
      .replace(/^-+|-+$/g, "") || "manuscript";
    const tag = styleId && styleId !== HOUSE_STYLE_ID ? `.${styleId}` : "";
    return pm ? `${pm.root}/exports/${base}${tag}.${ext}` : `${base}${tag}.${ext}`;
  }

  function exportEngineLabel(plan: ExportPlan): string {
    if (isJournalStyle(plan.style)) return plan.format === "pdf" ? "Quarto → LaTeX (lualatex) — figures at 300 dpi" : "Quarto → Word — figures at 300 dpi";
    if (plan.format === "docx") return "Quarto";
    return "In-app render — fast, no install";
  }

  /** Quarto renders this plan (Word always; journal PDF too). */
  const viaQuarto = (plan: ExportPlan) => plan.format === "docx" || (isJournalStyle(plan.style) && plan.format === "pdf");

  /** Why the current combination can't run (empty when it can). */
  function exportBlockedReason(plan: ExportPlan): string {
    if (plan.style !== "flux" && !isJournalStyle(plan.style) && plan.format !== "docx") return "This style is available for Word export only.";
    if (isJournalStyle(plan.style) && plan.format === "html") return "Journal styles export Word or PDF.";
    if (viaQuarto(plan) && !quartoAvail) {
      return `${plan.format === "pdf" ? "Journal PDF" : "Word"} export needs Quarto, which Flux can install for you (no admin rights needed).`;
    }
    return "";
  }

  function openExportDialog() {
    if (exportBusy) return;
    // Re-derive the path when the remembered one is stale for this document.
    if (!exportPlan.outPath) exportPlan = { ...exportPlan, outPath: defaultOutPath(exportPlan.format, exportPlan.style) };
    zoteroMatchSummary = ""; // stale against a bib that may have changed since the pick
    void loadCslChoices();
    exportOpen = true;
  }

  async function doExport(plan: ExportPlan) {
    if (exportBlockedReason(plan) && !(viaQuarto(plan) && !quartoAvail)) { pushToast("error", exportBlockedReason(plan)); return; }
    exportSummary = null;
    const job = { bibText: "", path: activeDocPath, text: latest, slides: slideRepo, generation: sessionGeneration, root: pm?.root, paginated: viewMode === "paginated", bibliographyPath: pm?.manifest.references.library, live: new Map(pm ? readLiveFigureReferenceDocuments(pm.root).map(d => [d.path.startsWith(pm.root + "/") ? d.path : `${pm.root}/${d.path}`, d.text]) : []), snapshot: captureManuscriptSnapshot() };
    if (exportBusy) return; // one export at a time (a second Quarto render would race)
    exportOpen = false;
    exportPlan = plan;
    const fb = fileBridge();
    if (!fb) {
      pushToast("error", "Export needs the desktop app");
      return;
    }
    const temporaryOutput = `${plan.outPath}.pending-${crypto.randomUUID()}.${plan.format}`;
    exportBusy = true;
    exportCancelled = false;
    exportAbort = new AbortController();
    beginRun(plan);
    const formatName = exportRun!.label;
    try {
      await withIpcLock("project", "export", async lease => {
      if (job.root) {
        await autosave.flush();
        if (!saved || !sessionCurrent(job.generation, job.path) || latest !== job.text) throw new Error("The document changed or could not be saved before export");
        const diskBib = await fb.readText(`${job.root}/${job.bibliographyPath}`);
        job.bibText = job.snapshot.bibSource?.root === job.root && job.bibliographyPath === "references/library.bib" ? job.snapshot.bibSource.text : diskBib;
      }
      if (viaQuarto(plan)) {
        if (!job.root || !fb.quartoRender) {
          // This used to return in silence: Export pressed, nothing happened, nothing said.
          failRun(`${formatName} export needs a saved project`, "Open or create a project (and use the desktop app): this export is rendered from the files on disk.");
          return;
        }
        // Quarto reads DISK — flush the debounced autosave first or it renders stale text.
        try {
          await autosave.flush();
        } catch (e) {
          if (e instanceof ConflictError) {
            failRun(`${formatName} export blocked`, "The document changed on disk. Resolve the Reload / Keep-mine banner first, then export again.");
            return;
          }
          throw e;
        }
        if (!saved || !sessionCurrent(job.generation, job.path) || latest !== job.text) throw new Error("The document changed or could not be saved before export");
        job.slides?.invalidate();
        // Quarto reads DISK: the shared prep transforms in place (captions into
        // alts, refs literalized), renders, and restores — sources end byte-identical.
        const style = resolveJournalStyle(plan.style, BUILTIN_JOURNAL_STYLES);
        const manuscriptDir = job.path.includes("/")
          ? job.path.slice(0, job.path.lastIndexOf("/"))
          : "";
        const profileName = `flux-${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
        const bibName = `${profileName}.bib`;
        stageRun(1, "Figures, slides and references…");
        const prepared = await transformDocsForQuarto(fb, style, !!plan.zoteroFields && plan.format === "docx", job.path, job.slides, lease.assertOwned, job.root, job.snapshot, job.live, { originalPath: `${job.root}/${job.bibliographyPath}`, replacement: bibName }, style.manuscript ? { stage: plan.stage ?? "initial", bibText: job.bibText, format: plan.format } : undefined);
        const restoreDocs = prepared.restore;
        const token = `x${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        exportToken = token;
        const stopLog = fb.onQuartoLog?.((info) => {
          if (info.token && info.token !== token) return;
          const line = info.chunk.trim().split("\n").filter(Boolean).pop();
          if (line && exportRun?.state === "running") exportRun.log = line.slice(0, 160);
        });
        let r;
        try {
          exportAbort?.signal.throwIfAborted();
          const useProfile = true;
          if (useProfile) {
            const { publishExportResource } = await import("../../../lib/project/exportRecovery");
            const resourceIO: import("../../../lib/project/exportRecovery").ExportRecoveryIO = {
              assertOwned: lease.assertOwned,
              readText: async p => await fb.exists(p) ? fb.readText(p) : null,
              writeText: async (p,text) => { await lease.assertOwned?.(); await fb.writeText(p,text); },
              removeFile: async p => { if (!fb.remove) throw new Error("Export recovery needs removal support"); await fb.remove(p); },
              fsyncDir: fb.fsyncDir?.bind(fb),
            };
            await publishExportResource(resourceIO, job.root, token, `${manuscriptDir ? manuscriptDir + "/" : ""}${bibName}`, job.bibText);
            await publishExportResource(resourceIO, job.root, token, `${manuscriptDir ? manuscriptDir + "/" : ""}_quarto-${profileName}.yml`, (style.id === "flux" ? "# Captured export bibliography\n" : journalProfileYaml(style, { manuscriptDir })) + `bibliography: ${JSON.stringify(bibName)}\n`);
          }
          stageRun(2, "Starting Quarto…");
          r = await fb.quartoRender(job.root, plan.format, job.path, {
            outPath: temporaryOutput,
            token,
            ...(useProfile
              ? {
                  profile: profileName,
                  assets: style.id === "flux" ? [] : journalAssetPlan(style),
                }
              : {}),
          });
        } finally {
          stopLog?.();
          exportToken = "";
          await restoreDocs();
        }
        if (r?.cancelled) {
          endRun("cancelled");
          return;
        }
        if (!r?.ok) {
          const { diagnoseQuartoFailure } = await import("../../../lib/style/journalAssets");
          const log = (r?.log || "quarto did not run").trimEnd();
          const hint = diagnoseQuartoFailure(log);
          failRun(`${formatName} export failed`, (hint ? `${hint}\n\n` : "") + log.split("\n").slice(-14).join("\n"));
          return;
        }
        if (!r.outPath) throw new Error("Quarto did not produce an artifact");
        // The render is done but the file is not: Word figures are still being rasterized and
        // the bytes written. (The progress used to vanish here, with seconds of work to go.)
        stageRun(3, plan.format === "docx" ? "Figures and citations in the Word file…" : "Writing the file…");
        if (exportRun) exportRun.cancellable = false;
        let outBytes: Uint8Array = new Uint8Array(await fb.readFile(r.outPath));
        let zoteroNote = "";
        if (plan.format === "docx") {
          const { postprocessDocx } = await import("../../../lib/references/docxArtifact");
          const { domRasterizeSvg } = await import("../../../lib/references/docxSvgFallback");
          const { JOURNAL_FIGURE_DPI } = await import("../../../lib/style/journalPresets");
          const processed = await postprocessDocx(outBytes, {
            rasterize: domRasterizeSvg(),
            // Journal submissions embed print-resolution PNGs, not 10–15 MB SVGs.
            ...(style.manuscript ? { rasterOnlyDpi: JOURNAL_FIGURE_DPI } : {}),
            ...(plan.zoteroFields ? { inject: (bytes: Uint8Array) => applyZoteroFields(fb, plan, bytes, job.path, job.root, job.bibText) } : {}),
          });
          outBytes = processed.bytes;
          zoteroNote = processed.zotero ? ` — ${processed.zotero.citations} live citations` : "";
          for (const warning of processed.warnings) exportRun?.warnings.push(warning);
        } else if (new TextDecoder().decode(outBytes.slice(0, 5)) !== "%PDF-") throw new Error("Invalid PDF output");
        exportAbort?.signal.throwIfAborted();
        await lease.assertOwned?.();
        await fb.writeFile(plan.outPath, outBytes);
        if (prepared.journal && style.manuscript) {
          const { buildExportSummary, summaryMarkdown } = await import("../../../lib/style/journalSummary");
          const summary = buildExportSummary({ style, stage: plan.stage ?? "initial", format: plan.format, report: prepared.journal, output: plan.outPath });
          const notesPath = plan.outPath.replace(/\.[^./\\]+$/, "") + ".submission.md";
          try { await lease.assertOwned?.(); await fb.writeText(notesPath, summaryMarkdown(summary)); exportSummary = { summary, notesPath, outPath: plan.outPath }; }
          catch { exportSummary = { summary, outPath: plan.outPath }; }
        }
        endRun("done", zoteroNote.replace(/^ — /, ""));
        // A journal export opens its summary, which names the file and reveals it: one result,
        // not a receipt beside a panel.
        if (exportSummary) exportRun = null;
        return;
      }

      // In-app engines (PDF via printToPDF, HTML written straight out). The
      // dialog already collected the destination, so there is no second prompt.
      job.slides?.invalidate();
      let exportText = job.text;
      if (job.root) {
        const { readQmdTree } = await import("../../../lib/exportQmd");
        const entry = `${job.root}/${job.path}`;
        const { readLiveFigureReferenceDocuments } = await import("../../../lib/project/figureReferenceSync");
        const live = new Map(job.live);
        live.set(entry, job.text);
        exportText = (await readQmdTree(entry, { readText: async p => live.get(p) ?? await fb.readText(p) })).expanded;
      }
      stageRun(1, "Text, figures and references…");
      const { full } = await renderManuscript(exportText, { paginated: job.paginated, snapshot: job.snapshot, slides: job.slides, documentKey: job.path, print: plan.format === "pdf", strict: true, signal: exportAbort?.signal });
      exportAbort?.signal.throwIfAborted();
      // Past this point the page is being printed and written: there is nothing left to cancel.
      if (exportRun) exportRun.cancellable = false;
      stageRun(2, plan.format === "pdf" ? "Printing the pages…" : "");
      const out = plan.outPath;
      if (plan.format === "pdf") {
        if (!fb.printPdf) {
          failRun("PDF export needs the desktop app");
          return;
        }
        // printPdf resolves false when the render/write didn't happen — don't claim success.
        const okPdf = await fb.printPdf(full, temporaryOutput, {});
        if (!okPdf) {
          failRun("PDF export failed", "The PDF could not be written.");
          return;
        }
        const bytes = new Uint8Array(await fb.readFile(temporaryOutput));
        if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") throw new Error("Invalid PDF output");
        await lease.assertOwned?.();
        await fb.writeFile(out, bytes);
      } else { await lease.assertOwned?.(); await fb.writeText(out, full); }
      endRun("done");
      }, { root: job.root });
    } catch (e) {
      if (exportCancelled) endRun("cancelled");
      else { console.error("[flux] export failed", e); failRun(`${formatName} export failed`, errMsg(e)); }
    } finally {
      // Whatever path left the routine, an export is no longer running.
      exportBusy = false;
      if (exportRun?.state === "running") exportRun = null;
      await fb.remove?.(temporaryOutput).catch(() => {});
    }
  }

  async function cancelExport() {
    const fb = fileBridge();
    exportCancelled = true;
    if (exportRun?.state === "running") exportRun.cancelling = true;
    exportAbort?.abort();
    if (exportToken && fb?.quartoCancel) await fb.quartoCancel(exportToken).catch(() => false);
  }

  function insertFigure(ref: FigureRef) {
    pickerOpen = false;
    if (!view) return;
    const pos = view.state.selection.main.head;
    const line = view.state.doc.lineAt(pos);
    // Canonical embed: EMPTY alt — the figure's name/id is all an embed needs.
    // The caption under the figure comes live from the model, and Quarto
    // exports inject it at render time (exportQmd.ts).
    const embed = `![](${relativeDocumentPath(activeDocPath, `fig/renders/${ref.id}.svg`)}){#${ref.label}}`;
    let from: number, to: number, insert: string, anchor: number;
    if (line.text.trim() === "") {
      from = line.from;
      to = line.to;
      insert = embed;
      anchor = line.from + embed.length;
    } else {
      from = to = line.to;
      insert = "\n\n" + embed;
      anchor = line.to + insert.length;
    }
    view.dispatch({ changes: { from, to, insert }, selection: { anchor }, userEvent: "input" });
    view.focus();
  }

  // FigRefPicker (`@@` / palette / "/cross-reference") hands back the full
  // reference text ("@fig-x", "@fig-x-a,c"); it goes in at the caret.
  function insertFigRef(text: string) {
    figRefPickerOpen = false;
    if (!view) return;
    const range = view.state.selection.main;
    view.dispatch({
      changes: { from: range.from, to: range.to, insert: text },
      selection: { anchor: range.from + text.length },
      userEvent: "input",
    });
    view.focus();
  }

  // Flux-figure is the source of truth for figure captions, and embed lines
  // canonically carry an EMPTY alt (the widget + Preview read the model; Quarto
  // exports get the caption injected at render time). This pass CLEARS the alt
  // of every resolved embed — it replaced the old clobber-alt-with-caption sync,
  // so it is strictly less destructive, and it self-heals legacy docs whose
  // 1500-char alt captions wrapped to walls of raw text (the moma manuscript).
  // Lines the selection touches are skipped — never fight the caret — and catch
  // up on the next figures change. Unresolved embeds keep their alt: it is the
  // only caption fallback they have.
  function normalizeEmbedAlts() {
    if (!view) return;
    const state = view.state;
    const changes: { from: number; to: number; insert: string }[] = [];
    for (let i = 1; i <= state.doc.lines; i++) {
      const line = state.doc.line(i);
      if (line.text.indexOf("![") < 0) continue;
      const m = EMBED_RE.exec(line.text);
      if (!m || m[1].length === 0) continue;
      if (!resolveFigure(m[3], numbering.instance)) continue;
      const lead = /^\s*/.exec(line.text)![0].length;
      const from = line.from + lead + 2; // just past "!["
      const to = from + m[1].length;
      if (state.selection.ranges.some((sr) => sr.from <= to && sr.to >= from)) continue;
      changes.push({ from, to, insert: "" });
    }
    if (changes.length) view.dispatch({ changes, userEvent: "input.figsync" });
  }

  async function handleDoi(doi: string, v: EditorView, from: number, to: number) {
    doiStatus = "fetching";
    const generation = sessionGeneration, path = activeDocPath;
    const r = await addDoiToBib(doi, pm?.root ?? null);
    if (!sessionCurrent(generation, path) || view !== v) return;
    if ("error" in r) {
      doiStatus = "error";
      setTimeout(() => (doiStatus = ""), 2600);
      v.dispatch({ changes: { from, to, insert: doi }, selection: { anchor: from + doi.length } });
    } else {
      doiStatus = "";
      const ins = `[@${r.key}]`;
      v.dispatch({ changes: { from, to, insert: ins }, selection: { anchor: from + ins.length } });
    }
    v.focus();
  }

  function showHover(target: ChipTarget, anchor: HTMLElement) {
    clearTimeout(hoverHideTimer);
    hover = { target, anchor };
  }
  function hideHoverSoon() {
    clearTimeout(hoverHideTimer);
    hoverHideTimer = setTimeout(() => (hover = null), 160);
  }
  // Hover-card pills: jump to the reference in the margin (scrolled +
  // untwirled), or open its full-text PDF in FluxReader (split pane).
  function openRefFromHover(key: string) {
    hover = null;
    summonPane("bibliography");
    refReveal.requestRefReveal(key);
    view?.focus();
  }
  function openPdfFromHover(key: string) {
    hover = null;
    revealReader(key);
  }
  function activateChip(target: ChipTarget, el?: HTMLElement) {
    if (target.kind === "figref") {
      const r = resolveFigure(target.label, numbering.instance);
      if (!r) return;
      // Tables/equations live in the DOCUMENT — activating their chip scrolls
      // this editor there (revealFigure("") used to open Figure mode at
      // nothing: the fabricated tbl/eq refs carry an empty id).
      if (isInlineFamily(r.ref.family)) {
        if (view) jumpToInlineLabel(view, numbering.instance, target.label);
      } else if (r.ref.id) {
        revealFigure(r.ref.id);
      }
    } else if (target.kind === "cite") {
      // Land the caret at the chip (its edge satisfies citationGroupAt's
      // inclusive bounds) so the group editor tracks THIS group, then open it.
      // isConnected guard: the first click of a double-click may have revealed
      // the raw text and unmounted the chip — the caret is already there then.
      if (view && el?.isConnected) {
        const pos = view.posAtDOM(el);
        view.dispatch({ selection: { anchor: pos } });
      }
      summonPane("citation-group");
    }
  }

  function editCitationAtCursor() {
    if (!view) return;
    const g = citationGroupAt(view.state, view.state.selection.main.head);
    summonPane(g ? "citation-group" : "reference-search");
  }

  // Double-click anywhere on a citation (chip OR revealed raw text) opens the
  // group editor; on a cross-ref, jumps to the figure. Editor-level because
  // the FIRST click of a double-click moves the caret onto the chip, which
  // reveals its raw text and unmounts the widget — a widget-level dblclick
  // listener dies with the element and never fires.
  const chipDblClick = EditorView.domEventHandlers({
    dblclick: (e, v) => {
      // The click's coords can be stale by dblclick time: the first click put
      // the caret on the chip, which revealed its raw text and RESIZED the
      // line. So resolve at the coords AND at the selection head (where the
      // first click reliably landed).
      const coordPos = v.posAtCoords({ x: e.clientX, y: e.clientY });
      const candidates = [coordPos, v.state.selection.main.head].filter(
        (p): p is number => p != null,
      );
      for (const pos of candidates) {
        const g = citationGroupAt(v.state, pos);
        if (g) {
          v.dispatch({ selection: { anchor: g.from } });
          summonPane("citation-group");
          return true;
        }
      }
      for (const pos of candidates) {
        const line = v.state.doc.lineAt(pos);
        const re = crossrefRe();
        let m: RegExpExecArray | null;
        while ((m = re.exec(line.text))) {
          const from = line.from + m.index;
          const to = from + m[0].length;
          if (pos >= from && pos <= to) {
            const label = m[0].slice(1);
            const r = resolveFigure(label, numbering.instance);
            if (r) {
              if (isInlineFamily(r.ref.family)) {
                if (jumpToInlineLabel(v, numbering.instance, label)) return true;
              } else if (r.ref.id) {
                revealFigure(r.ref.id);
                return true;
              }
            }
          }
        }
      }
      return false; // plain prose — keep CodeMirror's word selection
    },
  });

  const status = $derived<"demo" | "saved" | "saving" | "error">(
    isDemo ? "demo" : $autosaveStatus === "error" ? "error" : saved ? "saved" : "saving",
  );

  // Word counts (status bar, outline, popover, Statistics) — from the 150ms-debounced
  // mirror, never per keystroke; THE counter is src/lib/manuscript/wordCount.ts.
  const wordCounts = createPaperWordCounts({
    text: () => latestIdle,
    figures: () => figures,
    projectVenue: () => pm?.manifest.style?.journal,
    view: () => view,
  });
  onDestroy(() => wordCounts.dispose());

  // Front matter picks the citation style (citation-style: numeric | author-year).
  // The scan is O(front matter) per keystroke; the effect fires only when the
  // STYLE actually flips — every visible chip then relabels via refreshChips.
  const citeStyle = $derived(citationStyleOf(latest));
  $effect(() => {
    numbering.setStyle(citeStyle); // WS-4.2: per-editor instance, not a module store
    view?.dispatch({ effects: refreshChips.of(null) });
  });
  // PAP-7: is there any non-whitespace after the front matter? Scanned in place (no slice +
  // trim of the whole document per keystroke), and left on `latest` — NOT the debounced
  // mirror — so the empty-doc hint stays instant. A non-empty doc bails at its first content
  // character, so this is O(leading whitespace), not O(document).
  const bodyEmpty = $derived.by(() => {
    const s = latest;
    let i = 0;
    // WS-4.1: single-source boundary (frontmatter.ts).
    i = frontMatterBounds(s).bodyStart;
    for (; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c !== 32 && c !== 9 && c !== 10 && c !== 13) return false;
    }
    return true;
  });

  onMount(async () => {
    if (pm) {
      await refreshDocuments();
      if (disposed) return;
      // Restore the last active document if it still exists, else the main one.
      const want = get(paperLayout).activeDocPath;
      let target =
        want && docs.some((d) => d.path === want) ? want : docs.find(d => d.path === pm!.manifest.manuscript.path)?.path ?? docs[0]?.path ?? "";
      // Dual-paper B4: another pane already editing that document → take the
      // first unclaimed one; none free → render the blocked card (the document
      // rail stays usable, and "+ New document" resolves it).
      if (paneEditingDoc(target, paneId)) {
        const free = docs.find((d) => !paneEditingDoc(d.path, paneId));
        if (free) target = free.path;
        else blockedByTwin = true;
      }
      activeDocPath = target;
      if (!blockedByTwin && target) {
        claimDoc(paneId, target);
        initialDoc = await readManuscript(pm, target);
        if (disposed) return;
      }
    } else {
      initialDoc = SEED;
      isDemo = true;
    }
    latest = initialDoc;
    latestIdle = initialDoc; // PAP-7: seed the debounced mirror so cited-keys are correct pre-mount
    diskBaseline = initialDoc; // W7: seed the conflict-guard baseline
    const slideIO = fileBridge();
    if (pm && slideIO) {
      const root = pm.root;
      // Images on embedded slides: stills from the window's image service (no clips in the live preview).
      slideRepo = createSlideRepository(root, slideImageStillIO(root, { ...slideIO, ...slideModelPosterIO(root, slideIO, { scope: `paper-slide-posters:${root}`, isCurrent: () => !disposed && pm?.root === root }), modelData: 'omit',
        ...(slideIO.videoMediaUrl ? { videoUrl: (path: string) => slideIO.videoMediaUrl!({ root, path: path.replace(/\\/g, "/").slice(root.replace(/\\/g, "/").replace(/\/$/, "").length + 1) }) } : {}),
        prepareDeck: async id => {
        const { prepareEmbeddedDeck } = await import("../../../lib/project/slideBridge");
        return prepareEmbeddedDeck(root, id);
      } }));
      const invalidateSlides = () => { slideRepo?.invalidate(); figRefsRev++; };
      subs.push(deckRevision.subscribe(invalidateSlides), slideEmbedRevision.subscribe(invalidateSlides), figRevision.subscribe(invalidateSlides));
    }
    ready = true;
    const refresh = () => view?.dispatch({ effects: refreshChips.of(null) });
    // Subscriptions emit immediately: these are the initial loads too. A
    // separate initial load followed by subscription used to launch a second
    // race that could replace figures/bibliography after the editor was ready.
    let figuresLoading: Promise<void> = Promise.resolve(), bibLoading: Promise<void> = Promise.resolve();
    subs.push(figRevision.subscribe(() => { figuresLoading = loadFigures(pm?.root ?? null); }));
    subs.push(bibRevision.subscribe(() => { bibLoading = loadBib(pm?.root ?? null); }));
    for (;;) {
      const figures = figuresLoading, bibliography = bibLoading;
      await Promise.all([figures, bibliography]);
      if (disposed) return;
      if (figures === figuresLoading && bibliography === bibLoading) break;
    }
    sourcesReady = true;
    // Keep the shared FluxLib store current for the reference search + @-autocomplete
    // (fires immediately, then on any FluxLib change — add here, Library mode, capture).
    subs.push(fluxLibRevision.subscribe(() => void refreshFluxLib()));
    // PAP-20: externalManuscriptChange is a module-global store; subscribing replays its
    // CURRENT value immediately, so a fresh mount (project switch, keep-alive re-entry) would
    // re-process the last external edit as if it just happened. Gate on the monotonic `n`
    // captured at mount — only strictly-newer changes are real.
    let lastSeenChangeN = get(externalManuscriptChange)?.n ?? 0;
    subs.push(
      externalManuscriptChange.subscribe((chg) => {
        if (!chg || chg.n <= lastSeenChangeN) return;
        lastSeenChangeN = chg.n;
        void onExternalManuscript(chg);
      }),
    );
    subs.push(
      figureRefs.subscribe(() => {
        refresh();
        normalizeEmbedAlts(); // embed alts stay empty; the model owns captions
        figRefsRev += 1; // preview re-renders on a pure renumber too
      }),
    );
    subs.push(bibEntries.subscribe(refresh));

    const fb = fileBridge();
    if (fb?.quartoAvailable) {
      try {
        quartoAvail = (await fb.quartoAvailable()).installed;
      } catch {
        quartoAvail = false;
      }
    }
  });

  // Per-editor widget handlers (dual-paper): registered against THIS editor's
  // DOM in onReady — widgets resolve them via handlersForEl(el)/handlersForView,
  // so a chip click always dispatches into the pane that owns the element (the
  // old module-global setters were overwritten by every mount, app-wide).
  const paperHandlers = {
    chip: { onActivate: activateChip, onHover: showHover, onLeave: hideHoverSoon },
    embed: {
      onOpenFigure: (id: string) => revealFigure(id),
      // The widget hands over its DOM element; resolve the position fresh
      // (widget instances persist across rebuilds — offsets would go stale).
      onSetWidth: (el: HTMLElement, width: string | null) => {
        if (!view) return;
        setEmbedWidth(view, view.posAtDOM(el), width);
      },
    },
    slash: { onInsertFigure: openFigurePicker, onInsertFigRef: openFigRefPicker, onInsertSlide: () => openSlidePicker() },
    table: {
      // Widget → source actions. The widget hands over its DOM element; the
      // position resolves fresh via posAtDOM (the embed-handlers contract).
      onTableAction: (el: HTMLElement, action: TableAction) => {
        if (!view) return;
        const pos = view.posAtDOM(el);
        if (action.kind === "cell") {
          const spec = cellJumpSpec(view.state, pos, action.row, action.col);
          if (spec) view.dispatch(spec);
          view.focus();
        } else if (action.kind === "caption") {
          const t = locateTable(view.state.doc, pos);
          if (!t?.captionLine) return;
          const line = view.state.doc.line(t.captionLine);
          // Past the `: ` marker — the caret lands where the caption TEXT starts.
          const at = line.from + (/^\s*:\s+/.exec(line.text)?.[0].length ?? 0);
          view.dispatch({ selection: { anchor: at }, scrollIntoView: true, userEvent: "select" });
          view.focus();
        } else if (action.kind === "add-row" || action.kind === "add-col") {
          const spec = endAppendSpec(view.state, pos, action.kind === "add-row" ? "row" : "col");
          if (spec) view.dispatch(spec);
          view.focus();
        } else if (action.kind === "align") {
          const spec = alignColSpec(view.state, pos, action.col, "cycle");
          if (spec) view.dispatch(spec);
        } else if (action.kind === "format") {
          const t = locateTable(view.state.doc, pos);
          if (!t) return;
          const text = formatTableBlock(view.state.doc, t);
          const blockTo = view.state.doc.line(t.lastRowLine).to;
          if (text !== view.state.doc.sliceString(t.from, blockTo)) {
            view.dispatch({
              changes: { from: t.from, to: blockTo, insert: text },
              userEvent: "input.table",
            });
          }
        } else if (action.kind === "copy") {
          const t = locateTable(view.state.doc, pos);
          if (!t) return;
          void navigator.clipboard.writeText(tableTsv(t)).then(
            () => pushToast("info", "Table copied as TSV"),
            () => pushToast("error", "Couldn't write the clipboard"),
          );
        }
      },
    },
  };
  let unregHandlers: (() => void) | null = null;

  function buildExtensions() {
    return createEditorExtensions({
      // Vim must precede the WHOLE tree (keys claimed at the DOM level; its
      // plugin must init before the panel host) — see markdown-setup `first`.
      first: [vimCompartment.of(vimExtensions((appliedVimFlavor = get(paperVimFlavor))))],
      extra: [
        pageCompartment.of(themeFor(viewMode)),
        // The outline walks the syntax tree, which the background parser fills
        // in AFTER mount via non-doc-change transactions (init parses ~3k
        // chars). Without this, headings past the parsed prefix stay missing
        // from the TOC until the next keystroke.
        EditorView.updateListener.of((u) => {
          if (u.docChanged && slideInsertTarget) slideInsertTarget.pos = u.changes.mapPos(slideInsertTarget.pos, 1);
          if (!u.docChanged && syntaxTree(u.state) !== syntaxTree(u.startState)) scheduleIdle();
        }),
        selBubble.watcher,
        wordCounts.watcher,
        findCount(), // Ctrl+F: pill clearance + the idle "k of n" count
        // Feedback stamp: live doc selection → shell store — FOCUSED pane only
        // (the publish target is app-global; a focus flip republishes below).
        makePaperSelectionWatcher(() => focused),
        cursorTracking.watcher,
        activeCitation.watcher,
        chipDblClick,
        // Mod-Enter follows whatever is under the caret (embed/chip → figure,
        // citation → group editor); falls through on plain prose.
        keymap.of([
          {
            key: "Mod-Enter",
            run: followAtCaret({
              openFigure: (id) => revealFigure(id),
              editCitation: () => editCitationAtCursor(),
            }),
          },
          {
            // Keyboard path to commenting (the floating bubble is mouse-only).
            key: "Mod-Alt-m",
            run: (v) => {
              if (v.state.selection.main.empty) return false;
              startComment(false);
              return true;
            },
          },
          {
            // The same, addressed to the AI Inbox.
            key: "Mod-Shift-Alt-m",
            run: (v) => {
              if (v.state.selection.main.empty) return false;
              startComment(true);
              return true;
            },
          },
        ]),
        formattingKeymap,
        // Table editing: Tab/Shift-Tab/Enter cell navigation + row/column
        // chords (all fall through off-table), and the same-transaction
        // pipe re-padding while typing inside a table.
        tableKeymap,
        tableReflow,
        localCorrections({
          enabled: () => get(settings).paperLocalCorrections,
          projectKey: () => pm?.root ?? "demo",
          contextStrings: localCorrectionContextStrings,
          dialect: () => get(settings).paperCorrectionDialect,
          onStatus: (status) => (localCorrectionStatus = status),
          onError: (message) => pushToast("error", message),
          onNotice: (message) => pushToast("info", message),
        }),
        // `@@` → figure-reference picker (the second @ never lands in the doc).
        figRefTrigger(openFigRefPicker),
        // WS-4.2: THIS editor's numbering instance — provided before
        // citeNumberField so writers/readers share it in the same update.
        numberingFacet.of(numbering.instance),
        citeNumberField, // before the chip plugin: ordinals publish first
        scienceChips,
        scienceEmbeds,
        ...(slideRepo ? [slideEmbeds(slideRepo, ref => void openEmbeddedSlide(ref), el => openSlidePicker(el))] : []),
        scienceTables,
        scienceTableFold, // the pipe source collapses to a "Table N" pill off-caret
        scienceMathBlocks, // 2.1: $$ display math (block widget AFTER source lines)
        scholarCompletion,
        doiPaste(handleDoi), // whole-DOI pastes first…
        tablePaste(), // …then TSV grids / pipe-escaping inside tables
        commentField,
        commentClickHandler(clickComment, hoverComment),
        commentTypingObserver(typedInManuscript),
      ],
    });
  }

  let unregisterTargets: (() => void) | undefined;
  onDestroy(() => unregisterTargets?.());
  function onReady(v: EditorView) {
    unregisterTargets?.();
    unregisterTargets = registerPaperTargets(v, () => activeDocPath, () => outline, () => focused);
    view = v;
    // Dual-paper: this editor's widget handlers key off its DOM root.
    unregHandlers?.();
    unregHandlers = registerPaperHandlers(v.dom, paperHandlers);
    if (focused) setPaperContextDoc(activeDocPath); // feedback stamp: initial doc (focused pane owns it)
    untrackMath?.();
    untrackMath = trackMathView(v); // 2.1: KaTeX-loaded → refresh math decorations
    refreshIdleNow(); // seed latestIdle + the TOC synchronously on mount
    void loadComments(v);
    normalizeEmbedAlts(); // figures may have loaded before the editor mounted
    watchHScrollbar(v);
  }
  let untrackMath: (() => void) | null = null;

  // The status pill sits low in the column, which puts it on top of the
  // editor's HORIZONTAL scrollbar whenever one appears (a wide table). Lift it
  // by exactly the scrollbar's height, and only while there is one — a fixed
  // offset would either clip the scrollbar or waste the gap the rest of the
  // time. content-box is the point: contentRect excludes the scrollbar, so the
  // observer fires on the appear/disappear transition, which a border-box
  // observation misses (offsetHeight does not change).
  let hScrollRO: ResizeObserver | null = null;
  function watchHScrollbar(v: EditorView) {
    hScrollRO?.disconnect();
    const el = v.scrollDOM;
    const measure = () => {
      const h = Math.max(0, Math.round(el.offsetHeight - el.clientHeight));
      if (h !== hScrollH) hScrollH = h;
    };
    hScrollRO = new ResizeObserver(measure);
    hScrollRO.observe(el, { box: "content-box" });
    measure();
  }
  onDestroy(() => hScrollRO?.disconnect());

  // Focus flip → the feedback stamp follows: republish this pane's doc +
  // current selection into the app-global paperSelectionStore.
  $effect(() => {
    if (!focused || !ready || blockedByTwin) return;
    setPaperContextDoc(activeDocPath);
    const v = view;
    if (v) {
      const sel = v.state.selection.main;
      publishPaperSelection(
        sel.from,
        sel.to,
        sel.empty ? "" : v.state.sliceDoc(sel.from, Math.min(sel.to, sel.from + 400)),
      );
    }
  });

  async function loadComments(v: EditorView) {
    if (!pm) return;
    const generation = sessionGeneration, path = activeDocPath;
    const loaded = await readComments(pm, path);
    if (!sessionCurrent(generation, path) || view !== v) return;
    commentBase = loaded;
    if (!loaded.length) return;
    const doc = v.state.doc.toString();
    const effects = [];
    for (const t of loaded) {
      const r = t.resolved ? null : resolveAnchor(doc, t.anchor);
      if (r) effects.push(addCommentMark.of({ id: t.id, from: r.from, to: r.to }));
    }
    threads = loaded;
    if (effects.length) v.dispatch({ effects });
    syncRanges();
  }

  // PAP-4: after a whole-document swap (external/agent reload of the .qmd), CodeMirror
  // collapses the existing comment marks and commentField drops them — every thread would
  // read "Detached" in exactly the agent-edits→human-reviews flow. Re-resolve each live
  // thread's W3C text-quote anchor against the NEW text and re-add its mark (the threads
  // themselves are in-memory + unchanged; only their editor marks were lost).
  function reanchorComments() {
    if (!view) return;
    const doc = view.state.doc.toString();
    const effects = [];
    for (const t of threads) {
      if (t.resolved) continue;
      const r = resolveAnchor(doc, t.anchor);
      if (r) effects.push(addCommentMark.of({ id: t.id, from: r.from, to: r.to }));
    }
    if (effects.length) view.dispatch({ effects });
    syncRanges();
  }

  function onChange(s: string) {
    latest = s;
    scheduleIdle(); // PAP-7: TOC + cited-key recompute settle ~150ms after typing stops
    syncRanges();
    if (threads.some((t) => !t.draft)) scheduleCommentSave();
    if (!pm) return;
    touchActivityLock("manuscript"); // W3: defer concurrent agent writes while mid-edit
    saved = false;
    autosave.schedule();
  }

  function setView(m: PaperViewMode) {
    viewMode = m;
    paperViewMode.set(m);
    view?.dispatch({ effects: pageCompartment.reconfigure(themeFor(m)) });
    view?.focus();
  }
  // Dual-paper: view mode is a shared preference — a change made in the other
  // pane applies here too (setView above updates `viewMode` first, so its own
  // write is a no-op here).
  $effect(() => {
    const m = $paperViewMode;
    if (m === viewMode) return;
    viewMode = m;
    view?.dispatch({ effects: pageCompartment.reconfigure(themeFor(m)) });
  });

  // What THIS editor's vim compartment currently holds (buildExtensions syncs
  // it at editor build; the effect below follows cross-pane flavor changes).
  let appliedVimFlavor: VimFlavor = get(paperVimFlavor);
  function setVimFlavor(f: VimFlavor) {
    paperVimFlavor.set(f); // the sync effect applies it to every pane, incl. this one
    view?.focus();
  }
  $effect(() => {
    const f = $paperVimFlavor;
    if (f === appliedVimFlavor) return;
    appliedVimFlavor = f;
    view?.dispatch({ effects: vimCompartment.reconfigure(vimExtensions(f)) });
  });

  function jump(from: number) {
    if (!view) return;
    view.dispatch({
      selection: { anchor: from },
      effects: EditorView.scrollIntoView(from, { y: "start" }),
    });
    view.focus();
  }

  function startFrom(seed: string) {
    dismissedEmpty = true;
    if (view && seed)
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: seed } });
    view?.focus();
  }

  async function flush() {
    await autosave.flush();
  }

  // ---- F4: document switching --------------------------------------------
  async function persistThreadsTo(docPath: string): Promise<{ sent: CommentThread[]; written: CommentThread[] } | null> {
    if (!pm || !docPath) return null;
    // Refresh each anchor from its live range before persisting.
    const doc = view?.state.doc.toString() ?? latest;
    const persist: CommentThread[] = threads
      .filter((t) => !t.draft)
      .map((t) => {
        const r = cRanges.get(t.id);
        const anchor = r ? makeAnchor(doc, r.from, r.to) : t.anchor;
        // Everything the thread carries (tags, the inbox choice, fields a newer build added)
        // except the in-memory draft flag: naming the fields here erased the rest on every save.
        const { draft: _draft, ...kept } = t;
        return { ...kept, anchor };
      });
    const written = await writeComments(pm, persist, docPath, commentBase);
    return { sent: persist, written };
  }

  function loadDocument(path: string): Promise<void> {
    const intent = ++switchIntent;
    const run = async () => {
      if (!pm || disposed || intent !== switchIntent || (path === activeDocPath && !blockedByTwin)) return;
      const claimer = paneEditingDoc(path, paneId);
      if (claimer) { focusPane(claimer); pushToast("info", "That document is open in the other pane", { detail: "Focused it instead." }); return; }
      // Read first, without publishing identity or an empty fallback on error.
      const text = await readManuscript(pm, path);
      if (disposed || intent !== switchIntent) return;
      const outgoing = activeDocPath;
      if (!blockedByTwin && outgoing) {
        await autosave.flush();
        if (!saved) throw new Error("Resolve the unsaved document conflict before switching documents");
        await flushComments();
        await persistThreadsTo(outgoing);
        // Typing remains live during IO; do not discard a trailing edit.
        await autosave.flush();
        if (!saved) throw new Error("The outgoing document still has unsaved changes");
      }
      if (disposed || intent !== switchIntent) return;
      const claimedNow = paneEditingDoc(path, paneId);
      if (claimedNow) { focusPane(claimedNow); pushToast("info", "That document is open in the other pane"); return; }
      clearTimeout(commentSaveTimer); commentSaveTimer = undefined;
      clearTimeout(idleTimer); clearTimeout(hoverHideTimer);
      slidePickerOpen = false; slideInsertTarget = null;
      pickerOpen = false; figRefPickerOpen = false; doiPromptOpen = false;
      hover = null; doiStatus = ""; activeCitation.reset();
      threads = []; activeComment = null; cRanges = new Map(); commentsDirty = false; commentBase = null;
      unregHandlers?.(); unregHandlers = null;
      untrackMath?.(); untrackMath = null;
      view = undefined;
      activeDocPath = path;
      claimDoc(paneId, path);
      if (focused) { setPaperContextDoc(path); paperLayout.update(s => ({ ...s, activeDocPath: path })); }
      initialDoc = text; latest = text; latestIdle = text; diskBaseline = text;
      saved = true; diskDiverged = false; blockedByTwin = false;
      sessionGeneration++;
    };
    const result = switchQueue.then(run);
    switchQueue = result.catch(e => { pushToast("error", "Couldn’t switch documents", { detail: errMsg(e) }); });
    return switchQueue;
  }

  /** Slide a document row up or down the rail's Documents list — order ONLY:
   *  nothing is renamed and no file moves on disk. The list re-renders from the
   *  in-memory manifest first (a drag is direct manipulation — it must not wait
   *  on a write), then project.json records it. project.json belongs to no
   *  watcher subsystem, so the write raises no external-change event.
   *  A second paper pane picks the new order up on its next listDocuments —
   *  the same as a document created in one pane (dual-pane B4). */
  function reorderDoc(path: string, toIndex: number) {
    if (!pm) return;
    const next = reorderDocuments(docs, pm.manifest.documentOrder, [path], toIndex);
    const now = docs.map((d) => d.path);
    if (next.length === now.length && next.every((p, i) => p === now[i])) return; // no-op
    docs = sortDocuments(docs, next);
    void setDocumentOrder(pm, next).catch((e) =>
      pushToast("error", "Couldn’t save the document order", { detail: errMsg(e) }),
    );
  }

  function newDocument(folder?: string) {
    if (!pm) return;
    newDocFolder = typeof folder === "string" ? folder : documentRoot(pm.manifest);
    creatingFolder = false;
    newDocValue = "";
    newDocOpen = true;
  }
  async function submitNewDoc() {
    if (!pm) return;
    const name = newDocValue.trim() || "Untitled";
    newDocOpen = false;
    try {
      if (creatingFolder) {
        await createFolder(pm, newDocFolder, name);
        await refreshDocuments();
      } else {
        const rel = await createDocument(pm, name, newDocFolder);
        await refreshDocuments();
        await loadDocument(rel);
      }
    } catch (e) {
      pushToast("error", "Couldn’t create the document", { detail: errMsg(e) });
    }
  }

  function newFolder(parent: string) {
    newDocument(parent);
    creatingFolder = true;
  }
  async function moveDoc(path: string, folder: string) {
    if (!pm || documentBusy) return;
    // A relocation can also update incoming links in other documents. Refuse
    // while another pane owns any affected buffer; never write behind its back.
    const openElsewhere = docs.find(d => paneEditingDoc(d.path, paneId));
    if (openElsewhere) {
      pushToast("info", "Close the other Paper pane before moving documents", { detail: "A move may update links in both documents." });
      return;
    }
    documentBusy = true;
    clearTimeout(commentSaveTimer); commentSaveTimer = undefined;
    try {
      await autosave.flush();
      if (!saved) throw new Error("Save or resolve the current document before moving files.");
      await persistThreadsTo(activeDocPath);
      const wasActive = activeDocPath === path;
      const result = await moveDocument(pm, path, folder);
      if (wasActive) {
        activeDocPath = result.path;
        claimDoc(paneId, result.path);
        if (focused) { setPaperContextDoc(result.path); paperLayout.update(s => ({ ...s, activeDocPath: result.path })); }
      }
      if (wasActive || result.changed.includes(activeDocPath)) {
        applyDiskText(await readManuscript(pm, activeDocPath));
        await reloadCommentsFromDisk();
      }
      await refreshDocuments();
      pushToast("info", `Moved to ${folder}`);
    } catch (e) { pushToast("error", "Couldn’t move the document", { detail: errMsg(e) }); }
    finally { documentBusy = false; }
  }

  // Deleting a document (the rail's ×, or Delete on a focused row). A file
  // removal has no Ctrl+Z in the editor, so it always confirms first; the
  // file then goes to the OS trash where there is one (documents.deleteDocument).
  // Only what the shared policy allows gets this far — never the main
  // manuscript, never a Context document (docOrder.documentRemovalBlocker;
  // the picker shows no × on those rows).
  let deleteDocTarget = $state<DocEntry | null>(null);

  /** Where this pane goes when the document it is editing is deleted: the main
   *  manuscript, else the first document no other pane holds (dual-paper B4). */
  function fallbackDocFor(path: string): string | null {
    if (!pm) return null;
    const main = pm.manifest.manuscript.path;
    if (main && main !== path && docs.some(d => d.path === main) && !paneEditingDoc(main, paneId)) return main;
    return docs.find((d) => d.path !== path && !paneEditingDoc(d.path, paneId))?.path ?? null;
  }
  function requestDeleteDoc(path: string) {
    if (!pm) return;
    const entry = docs.find((d) => d.path === path);
    if (!entry || documentRemovalBlocker(docs, path)) return;
    // Dual-paper: a file must never vanish under the OTHER pane's live editor —
    // its autosave would write it straight back (or worse, half of it).
    const claimer = paneEditingDoc(path, paneId);
    if (claimer) {
      focusPane(claimer);
      pushToast("info", "That document is open in the other pane", { detail: "Close it there first." });
      return;
    }
    if (path === activeDocPath && !fallbackDocFor(path) && !pm.manifest.documentRoot) {
      pushToast("info", "Open another document in this pane first", {
        detail: "This pane has nowhere else to go once that document is gone.",
      });
      return;
    }
    deleteDocTarget = entry;
  }
  function cancelDeleteDoc() {
    deleteDocTarget = null;
    view?.focus();
  }
  async function confirmDeleteDoc() {
    const entry = deleteDocTarget;
    deleteDocTarget = null;
    if (!pm || !entry) return;
    try {
      if (entry.path === activeDocPath) {
        // Switch away FIRST: loadDocument flushes this pane's autosave and
        // comments for the outgoing document, so no trailing save can
        // resurrect the file after it is gone.
        const next = fallbackDocFor(entry.path);
        if (!next) {
          clearTimeout(commentSaveTimer); commentSaveTimer = undefined;
          await autosave.flush();
          if (!saved) throw new Error("Save the current document before deleting it.");
          await persistThreadsTo(activeDocPath);
          activeDocPath = ""; releaseDocClaim(paneId);
          initialDoc = ""; latest = ""; latestIdle = ""; diskBaseline = ""; threads = []; commentBase = null;
        } else await loadDocument(next);
        if (next && activeDocPath !== next) throw new Error("couldn’t switch this pane away from it");
      }
      const { trashed } = await deleteDocument(pm, docs, entry.path);
      await refreshDocuments();
      pushToast("info", `Deleted “${entry.title}”`, {
        detail: trashed ? `${entry.path} was moved to the trash.` : `${entry.path} was removed.`,
      });
    } catch (e) {
      docs = await listDocuments(pm).catch(() => docs); // whatever state it left, show it
      pushToast("error", "Couldn’t delete the document", { detail: errMsg(e) });
    }
    view?.focus();
  }

  // F1 live reload: an external (agent/script) edit to the *active* document.
  // Reload silently if the editor is clean; if dirty, never clobber unsaved work —
  // surface a "reloaded from disk / keep mine" choice instead.
  // Minimal single-span diff between the buffer and disk text, so an external
  // reload dispatches a LOCAL change: CodeMirror then maps the selection,
  // scroll anchor and comment marks through it instead of clobbering them
  // (the old whole-doc replace collapsed all three and bloated undo).
  function minimalDiff(a: string, b: string) {
    let from = 0;
    const maxF = Math.min(a.length, b.length);
    while (from < maxF && a.charCodeAt(from) === b.charCodeAt(from)) from++;
    let aTo = a.length;
    let bTo = b.length;
    while (aTo > from && bTo > from && a.charCodeAt(aTo - 1) === b.charCodeAt(bTo - 1)) {
      aTo--;
      bTo--;
    }
    return { from, to: aTo, insert: b.slice(from, bTo) };
  }

  function applyDiskText(text: string) {
    if (!view) return;
    view.dispatch({ changes: minimalDiff(view.state.doc.toString(), text) });
    latest = text;
    diskBaseline = text; // W7: disk is now our baseline
    saved = true;
    diskDiverged = false;
    refreshIdleNow(); // external reload is immediate, not debounced
    reanchorComments(); // PAP-4: re-attach comment marks to the new text (calls syncRanges)
  }
  // F1 live reload for review comments: an external reply/resolve/edit to the active
  // doc's sidecar refreshes the margin in place. Non-destructive: it merges with changes this
  // editor has not saved yet (rather than replacing them), and is skipped while the human is
  // composing a draft; the next save merges whatever it skipped, so nothing is lost either way.
  async function reloadCommentsFromDisk() {
    if (!pm || !view) return;
    if (threads.some((t) => t.draft)) return;
    const generation = sessionGeneration, path = activeDocPath, editor = view;
    const loaded = await readComments(pm, path);
    if (!sessionCurrent(generation, path) || view !== editor || threads.some((t) => t.draft)) return;
    const next = commentsDirty ? rebaseCommentThreads(commentBase, threads, loaded) : loaded;
    commentBase = loaded;
    showThreads(next);
  }

  async function onExternalManuscript(chg: { path: string; n: number } | null) {
    if (!chg || !pm || documentBusy) return;
    await refreshDocuments();
    if (!view || !activeDocPath) return;
    if (commentsSidecarRels(pm.manifest, activeDocPath).some(rel => chg.path.endsWith(rel))) {
      await reloadCommentsFromDisk(); // comments sidecar changed → refresh margin in place
      return;
    }
    if (!chg.path.endsWith(activeDocPath)) return; // only the active document
    const generation = sessionGeneration, path = activeDocPath;
    const text = await readManuscript(pm, path);
    if (!sessionCurrent(generation, path)) return;
    if (text === latest) return; // nothing new (e.g. our own echoed write)
    if (!saved) {
      diskDiverged = true; // dirty → keep the user's unsaved work, offer a choice
      return;
    }
    applyDiskText(text);
  }
  async function forceReloadFromDisk() {
    if (!pm) return;
    try {
      const generation = sessionGeneration, path = activeDocPath;
      const text = await readManuscript(pm, path);
      if (sessionCurrent(generation, path)) applyDiskText(text);
    } catch (e) {
      // Leave the banner up so the choice is still available.
      pushToast("error", "Couldn't reload from disk", { detail: errMsg(e) });
    }
  }
  // W7: resolve a divergence by making the editor's version win — write it over
  // disk and adopt it as the new baseline so the guard stops firing.
  async function overwriteDisk() {
    if (!pm) return;
    const owner = { generation: sessionGeneration, path: activeDocPath, root: pm.root };
    try {
      await waitForDocumentExport(`${owner.root}/${owner.path}`);
      await withIpcLock("project", "manuscript", async lease => {
        if (!sessionCurrent(owner.generation, owner.path) || get(projectModel)?.root !== owner.root) return;
        const snapshot = latest;
        await lease.assertOwned?.();
        await writeManuscript(pm, snapshot, owner.path);
        if (!sessionCurrent(owner.generation, owner.path)) return;
        diskBaseline = snapshot;
        if (latest === snapshot) saved = true;
        diskDiverged = false;
      }, { root: owner.root });
    } catch (e) {
      pushToast("error", "Couldn't overwrite the file on disk", { detail: errMsg(e) });
    }
  }
  // W5: register with the shell's dirty registry so goHome/quit/reload flush us.
  // Dual-paper: ids carry the pane id — same-id re-registration REPLACES the
  // entry (lifecycle.ts), so a second pane's registration used to EVICT the
  // first pane's flushable and its unsaved work was never flushed on quit.
  // isDirtyById/flushById prefix-match ("paper" covers "paper-<pane>" and
  // "paper-comments-<pane>"), so every caller keeps working unchanged.
  // A pane's id never changes while it is mounted — the initial capture is
  // deliberate (the registered id must be stable for the disposer to match).
  // svelte-ignore state_referenced_locally
  const flushId = paneId ? `paper-${paneId}` : "paper";
  // svelte-ignore state_referenced_locally
  const commentsFlushId = paneId ? `paper-comments-${paneId}` : "paper-comments";
  // svelte-ignore state_referenced_locally
  const unregFlush = registerFlushable({
    id: flushId, paneId,
    isDirty: () => !!pm && !!activeDocPath && !saved,
    flush: () => autosave.flush(),
  });
  // Panel references are rewritten against this editor's latest buffer in
  // one CodeMirror transaction, preserving typing, selection and undo.
  $effect(() => {
    const editor = view, root = pm?.root, path = activeDocPath;
    if (!editor || !root) return;
    return registerLiveFigureReferenceDocument({
      root, path,
      getText: () => editor.state.doc.toString(),
      applyReplacements: (changes) => editor.dispatch({ changes: [...changes], userEvent: "input.figure-reference" }),
      flush: async () => {
        await autosave.flush();
        if (!saved) throw new ConflictError("manuscript reference changes could not be saved");
      },
    });
  });
  // svelte-ignore state_referenced_locally
  const unregComments = registerFlushable({
    id: commentsFlushId, paneId,
    isDirty: () => commentsDirty,
    flush: () => flushComments(),
  });

  onDestroy(() => {
    disposed = true; switchIntent++;
    exportAbort?.abort();
    if (exportToken) void fileBridge()?.quartoCancel?.(exportToken).catch(() => false);
    void flush();
    void flushComments();
    autosave.dispose();
    untrackMath?.();
    unregFlush();
    unregComments();
    unregHandlers?.(); // dual-paper: this editor's widget handlers
    releaseDocClaim(paneId); // dual-paper: free the document for the other pane
    subs.forEach((u) => u());
    slideRepo?.dispose();
    clearTimeout(hoverHideTimer);
    clearTimeout(idleTimer);
    activeCitation.reset();
  });

  // ---- dynamic margin -----------------------------------------------------
  // Pane summoning lives in margin/marginPanes.ts (summonPane opens the margin
  // itself when needed); PaperMode only owns the show/hide toggle + resize.
  let workEl = $state<HTMLDivElement | undefined>(undefined);
  let workWidth = $state(0);
  let liveSidebarW = $state<number | null>(null);
  // The desk has 32px horizontal padding and 14px gaps (the left resize seam
  // occupies two gaps). Keep a 420px editor when space permits; no fixed rail cap.
  const sidebarMaxW = $derived(Math.max(180, workWidth - 32 - 420 -
    ($paperLayout.dynMarginOpen ? $paperLayout.dynMarginW + 42 : 28)));
  const sidebarW = $derived(workWidth ? Math.min(liveSidebarW ?? $paperLayout.outlinerW, sidebarMaxW) : $paperLayout.outlinerW);
  let dmDragging = $state(false);

  // Ctrl/Cmd+Shift+B round-trip: hide returns focus to the editor only when focus was
  // inside the margin; show never steals focus from where you're typing.
  function toggleMargin() {
    if (get(paperLayout).dynMarginOpen) {
      const inside = !!document.activeElement?.closest(".dynmargin");
      paperLayout.update((s) => ({ ...s, dynMarginOpen: false }));
      if (inside) view?.focus();
    } else {
      paperLayout.update((s) => ({ ...s, dynMarginOpen: true }));
    }
  }
  function startDmDrag(e: PointerEvent) {
    dmDragging = true;
    e.preventDefault();
    window.addEventListener("pointermove", dmMove);
    window.addEventListener("pointerup", dmEnd);
  }
  // Keep the pointer's initial offset so picking up the seam never jumps the
  // rail. Preview locally during the drag; persist just once on release.
  let lrDragging = $state(false);
  let lrStartX = 0, lrStartW = 0, lrUserSelect = '';
  function startLrDrag(e: PointerEvent) {
    if (e.button !== 0) return;
    // No preventDefault: retain the native double-click reset.
    lrStartX = e.clientX; lrStartW = sidebarW;
    lrUserSelect = document.body.style.userSelect;
    lrDragging = true;
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", lrMove);
    window.addEventListener("pointerup", lrEnd);
    window.addEventListener("pointercancel", lrEnd);
    window.addEventListener("blur", lrEnd);
  }
  function lrMove(e: PointerEvent) {
    if (!lrDragging || !workEl) return;
    liveSidebarW = Math.round(Math.max(180, Math.min(sidebarMaxW, lrStartW + e.clientX - lrStartX)));
  }
  function lrEnd() {
    if (!lrDragging) return;
    if (liveSidebarW != null) paperLayout.update((s) => ({ ...s, outlinerW: liveSidebarW! }));
    liveSidebarW = null;
    lrDragging = false;
    document.body.style.userSelect = lrUserSelect;
    window.removeEventListener("pointermove", lrMove);
    window.removeEventListener("pointerup", lrEnd);
    window.removeEventListener("pointercancel", lrEnd);
    window.removeEventListener("blur", lrEnd);
  }
  onDestroy(lrEnd);
  const resetLrW = () => paperLayout.update((s) => ({ ...s, outlinerW: 280 }));
  // The margin can grow until the editor column is down to ~420px — workspace-
  // relative, not a fixed cap (620 stays the ceiling only on small windows).
  function dmMaxW(): number {
    const w = workEl?.getBoundingClientRect().width ?? 0;
    return Math.max(620, w - 420);
  }
  function dmMove(e: PointerEvent) {
    if (!dmDragging || !workEl) return;
    const r = workEl.getBoundingClientRect();
    const w = Math.max(260, Math.min(dmMaxW(), r.right - e.clientX));
    paperLayout.update((s) => ({ ...s, dynMarginW: w }));
  }
  function dmEnd() {
    dmDragging = false;
    window.removeEventListener("pointermove", dmMove);
    window.removeEventListener("pointerup", dmEnd);
  }

  // A stable, getter-backed bundle: identity never changes, but each field read
  // is fine-grained reactive (so views only re-run when their data changes).
  const marginHost: MarginHost = {
    get view() {
      return view;
    },
    get latest() {
      return latest;
    },
    get latestIdle() {
      return latestIdle;
    },
    get docPath() {
      return isDemo ? "" : activeDocPath;
    },
    setCitationStyle(style) {
      if (view) setFrontMatterKey(view, "citation-style", style);
      view?.focus();
    },
    // WS-4.2: the per-editor numbering faces margin views subscribe to
    // (replaces their module-store imports).
    numbering: { ordinals: numbering.ordinalsStore, style: numbering.styleStore },
    // Dual-paper: this pane's caret-tracked citation group + reveal channel,
    // threaded the same way.
    activeCitationGroup: activeCitation.activeCitationGroup,
    refReveal: refReveal.refRevealReq,
    get citedKeys() {
      return citedKeys;
    },
    get figures() {
      return figures;
    },
    get wordCounts() {
      return wordCounts;
    },
    get references() {
      return references;
    },
    get libraryReferences() {
      return libraryReferences;
    },
    get commentThreads() {
      return threads;
    },
    get comments() {
      return {
        threads,
        ranges: cRanges,
        activeId: activeComment,
        author: commentAuthor,
        count: commentCount,
        onSubmitNew: submitNew,
        onCancelNew: cancelNew,
        onReply: replyComment,
        onResolve: resolveComment,
        onReopen: reopenComment,
        onDelete: deleteComment,
        onFocus: focusComment,
        onStart: startComment,
        cardId: commentCard?.id ?? null,
        tagDefs: commentTagDefs,
        onEdit: editComment,
        onTags: tagComment,
        onInbox: routeComment,
        onDefineTag: defineCommentTag,
      };
    },
    writeCites: (keys, target) => {
      if (view) writeCiteGroup(view, keys, target);
    },
    removeCite: (key) => {
      if (view) removeCiteOp(view, key);
    },
    citationAtCaret: () =>
      view ? citationGroupAt(view.state, view.state.selection.main.head) : null,
    insertFigure,
    insertFigureReference: insertFigRef,
    addDoi: addDoiFromPanel,
    focusEditor: () => view?.focus(),
    openFigure: (id) => revealFigure(id),
  };

  // ---- command palette (⌘K) + keyboard shortcuts -------------------------
  // WS-4.3: ONE shortcut table (commands.ts) generates BOTH the palette list
  // and the window dispatcher. Dynamic groups (figure-width presets, ambient
  // scenes, quarto-gated export) are palette-only and appended here.
  const cmdCtx: PaperCmdCtx = {
    previewActive: () => previewActive,
    togglePreview: () => {
      previewActive = !previewActive;
      if (!previewActive) view?.focus();
    },
    setView,
    setCitationStyle: (style) => marginHost.setCitationStyle(style),
    vimFlavor: () => $paperVimFlavor,
    setVimFlavor,
    localCorrections: () => $settings.paperLocalCorrections,
    toggleLocalCorrections,
    toggleLocalWord: (scope) => {
      if (view) toggleSelectedLocalWord(view, scope);
    },
    openLocalWordTools: () => {
      if (view) openLocalWordTools(view, true);
    },
    openFigurePicker,
    openSlidePicker: () => openSlidePicker(),
    openFigRefPicker,
    outlinerOpen: () => $paperLayout.outlinerOpen,
    toggleOutliner,
    artifactShown: () => artifactShown,
    toggleArtifact,
    marginOpen: () => $paperLayout.dynMarginOpen,
    toggleMargin,
    // Under an artifact the Comments chord opens the page's own comments; the margin is the document's.
    summonPane: (kind) => (artifactShown && kind === "comments" ? artifactView?.toggleComments() : kind === "artifact-reading" ? artifactView?.toggleReading() : summonPane(kind as Parameters<typeof summonPane>[0])),
    editCitationAtCursor,
    openDoiPrompt,
    startComment,
    closeActivePane: () => {
      if (closeActivePane()) view?.focus();
    },
    closeAllPanes: () => {
      if (closeAllPanes()) view?.focus();
    },
    widerMargin: () =>
      paperLayout.update((s) => ({ ...s, dynMarginOpen: true, dynMarginW: Math.min(dmMaxW(), s.dynMarginW + 40) })),
    narrowerMargin: () => paperLayout.update((s) => ({ ...s, dynMarginW: Math.max(260, s.dynMarginW - 40) })),
    textScaleStep: (dir) => stepTextScale(dir),
    textScaleReset: () => resetTextScale(),
    textScalePercent: () => Math.round(representativeScale($paperTextScale) * 100),
    textScaleScope: () =>
      PAPER_PANELS.filter((p) => $paperTextScale.targets[p])
        .map((p) => PANEL_LABELS[p].toLowerCase())
        .join(" + "),
    rerollBgSeed,
    foldSection: () => {
      if (view) {
        foldSection(view);
        view.focus();
      }
    },
    formatScript: (mark) => {
      if (view) toggleScript(mark)(view);
    },
    unfoldSection: () => {
      if (view) {
        unfoldSection(view);
        view.focus();
      }
    },
    foldAll: () => {
      if (view) {
        foldAll(view);
        view.focus();
      }
    },
    unfoldAll: () => {
      if (view) {
        unfoldAll(view);
        view.focus();
      }
    },
    openExportDialog: () => openExportDialog(),
    togglePalette: () => {
      paletteOpen = !paletteOpen;
    },
    tableCmd: (cmd) => {
      if (!view) return;
      const run = {
        "row-below": tableCommands.rowBelow,
        "row-above": tableCommands.rowAbove,
        "delete-row": tableCommands.deleteRow,
        "col-right": tableCommands.colRight,
        "col-left": tableCommands.colLeft,
        "delete-col": tableCommands.deleteCol,
        align: tableCommands.alignCycle,
        format: tableCommands.format,
      }[cmd];
      run?.(view);
      view.focus();
    },
    pasteAsTable: () => void pasteAsTable(),
  };

  // "Paste as table": the EXPLICIT conversion path — CSV never auto-converts
  // on plain paste (commas are prose), so this palette command is where a CSV
  // clipboard becomes a table. TSV works here too, symmetrically.
  async function pasteAsTable() {
    if (!view) return;
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      pushToast("error", "Couldn't read the clipboard");
      return;
    }
    const grid = parseTsv(text) ?? parseCsv(text);
    if (!grid) {
      pushToast("info", "Clipboard doesn't look like TSV or CSV");
      return;
    }
    const table = gridToTable(grid);
    const line = view.state.doc.lineAt(view.state.selection.main.head);
    const empty = line.text.trim() === "";
    const insert = empty ? table : `\n\n${table}`;
    const from = empty ? line.from : line.to;
    view.dispatch({
      changes: { from, to: empty ? line.to : line.to, insert },
      selection: { anchor: from + insert.length },
      scrollIntoView: true,
      userEvent: "input.paste",
    });
    view.focus();
  }
  // ---- Artifacts: the project's HTML pages, shown in this pane in place of the document ------
  // Opening one from the Files rail (or the palette, or an inbox item) puts it in the centre
  // card. The document's editor stays mounted, hidden: its session, undo history and comment
  // owner are untouched, and coming back to it is instant. Which artifact, which page and where
  // in it are remembered per project.
  const ARTIFACT_CHORDS: ReadonlySet<string> = new Set(["toggle-outliner", "toggle-artifact", "margin-comments", "margin-search"]);
  const artifactKey = `flux.paper.artifact:${pm?.root ?? ""}`;
  type SavedArtifact = { open: boolean; id: string; page?: string; view?: string; scrollY?: number };
  function savedArtifact(): SavedArtifact | null {
    try {
      const v = JSON.parse(localStorage.getItem(artifactKey) || "null") as SavedArtifact | null;
      return v && typeof v.id === "string" && v.id ? { open: v.open === true, id: v.id, page: typeof v.page === "string" ? v.page : undefined, view: typeof v.view === "string" ? v.view : undefined, scrollY: typeof v.scrollY === "number" && v.scrollY > 0 ? v.scrollY : undefined } : null;
    } catch { return null; }
  }
  let artifactId = $state<string | null>(null);
  let artifactStart = $state<{ page?: string; view?: string; scrollY?: number; n: number }>({ n: 0 });
  let artifactPlace = $state<ArtifactPlace | null>(null);
  let artifactOutline = $state<OutlineEntry[]>([]);
  let artifactView = $state<ReturnType<typeof ArtifactView> | undefined>(undefined);
  const shownArtifact = $derived(findArtifact($artifactListing, artifactId));
  const shownArtifactRoot = $derived(rootOf($artifactListing, shownArtifact));
  const artifactShown = $derived(!!shownArtifact && !!shownArtifactRoot);
  let artifactSaveTimer: ReturnType<typeof setTimeout> | undefined;
  function saveArtifactNow(open = !!artifactId) {
    clearTimeout(artifactSaveTimer);
    const id = artifactId ?? savedArtifact()?.id;
    if (!id) return;
    try { localStorage.setItem(artifactKey, JSON.stringify({ open, id, page: artifactPlace?.page, view: artifactPlace?.view, scrollY: artifactPlace?.scrollY } satisfies SavedArtifact)); } catch { /* private mode */ }
  }
  function openArtifact(id: string, at: { page?: string; view?: string; scrollY?: number } = {}) {
    const same = id === artifactId;
    if (same && at.page === undefined && at.view === undefined) return;
    // Coming back to the artifact last shown, with no place asked for: where the reader left it.
    const saved = at.page === undefined && at.view === undefined ? savedArtifact() : null;
    if (!same && saved?.id === id) at = { page: saved.page, view: saved.view ?? "", scrollY: saved.scrollY };
    if (!same) { artifactPlace = null; artifactOutline = []; }
    artifactId = id;
    artifactStart = { ...at, n: artifactStart.n + 1 };
    saveArtifactNow(true);
  }
  function closeArtifact() {
    if (!artifactId) return;
    saveArtifactNow(false);
    artifactId = null;
    artifactPlace = null;
    artifactOutline = [];
    // The editor was display:none: let it measure itself again, then take the keyboard back.
    queueMicrotask(() => { view?.requestMeasure(); if (focused) view?.focus(); });
  }
  /** Alt+H: from the document to the artifact last shown (else the first), and back. */
  function toggleArtifact() {
    if (artifactShown) return closeArtifact();
    const listing = $artifactListing, saved = savedArtifact();
    const last = saved ? findArtifact(listing, saved.id) : null;
    const first = last ?? allArtifacts(listing)[0];
    if (!first) { pushToast("info", "This project has no artifacts yet", { detail: "Link a folder of HTML pages in Settings → Paper → Artifacts." }); return; }
    openArtifact(first.id);
  }
  function onArtifactPlace(place: ArtifactPlace) {
    const moved = place.page !== artifactPlace?.page || place.view !== artifactPlace?.view;
    artifactPlace = place;
    // Which page and which view are saved as they change (quitting a moment later keeps them);
    // only the scroll position, which changes all the time, waits for a pause.
    if (moved) return saveArtifactNow();
    clearTimeout(artifactSaveTimer);
    artifactSaveTimer = setTimeout(() => saveArtifactNow(), 400);
  }
  async function linkArtifacts() {
    if (!pm) return;
    const problem = await chooseArtifactFolder(pm.root);
    if (problem) pushToast("error", "That folder was not linked", { detail: problem });
  }
  // The list arrives once per project open; the artifact left open last time comes back with it.
  let artifactRestored = false;
  $effect(() => {
    const listing = $artifactListing;
    if (!listing || artifactRestored) return;
    artifactRestored = true;
    untrack(() => {
      const saved = savedArtifact();
      if (saved?.open && !artifactId && findArtifact(listing, saved.id)) openArtifact(saved.id, { page: saved.page, view: saved.view ?? "", scrollY: saved.scrollY });
    });
  });
  // "Show this artifact" from outside the pane (an inbox item's target, the shell palette).
  let seenArtifactReq = 0;
  $effect(() => {
    const req = $openArtifactRequest, listing = $artifactListing;
    if (!req || !focused || !listing || req.n === seenArtifactReq) return;
    seenArtifactReq = req.n;
    untrack(() => {
      const byId = req.id ? findArtifact(listing, req.id) : null;
      const hit = byId ? { artifact: byId, page: undefined as string | undefined } : req.ref ? artifactForRef(listing, req.ref) : null;
      if (hit) openArtifact(hit.artifact.id, { page: hit.page, view: req.view ?? "" });
      else pushToast("info", "That artifact is not in this project's artifact folders", { detail: req.ref });
      openArtifactRequest.set(null);
    });
  });
  // The feedback stamp: while this pane shows an artifact, "this" is the page, not the document.
  $effect(() => {
    if (!focused) return;
    const a = shownArtifact, place = artifactPlace;
    artifactContext.set(a && artifactShown ? {
      path: pageRef(a, place?.page || a.entry), view: place?.view ?? "", title: place?.title || a.title,
      heading: artifactOutline[place?.heading ?? -1]?.text, quote: place?.selection ?? "",
    } : null);
    return () => artifactContext.set(null);
  });
  // The rail's Outline half reads the page's headings while an artifact shows.
  const artifactOutlineItems = $derived(artifactOutline.map((h, i) => ({ level: h.level, text: h.text, from: i })).filter((h) => h.text));
  let artifactFolded = $state<string[]>([]);
  const artifactFoldedSet = $derived(new Set(artifactFolded));
  const toggleArtifactFold = (key: string) => (artifactFolded = artifactFolded.includes(key) ? artifactFolded.filter((k) => k !== key) : [...artifactFolded, key]);
  const artifactCommands = $derived<Command[]>([
    ...allArtifacts($artifactListing).slice(0, 60).map((a) => ({
      id: `artifact-open-${a.id}`,
      title: `Open artifact: ${a.title}`,
      hint: "Artifact",
      keywords: `artifact html page explorer report ${a.rel}`,
      run: () => openArtifact(a.id),
    })),
    ...(artifactShown ? [{ id: "artifact-reload", title: "Reload artifact", hint: "Artifact", keywords: "artifact reload refresh page", run: () => artifactView?.reload() }] : []),
    ...(pm && fileBridge()?.artifactsSetDir ? [{ id: "artifact-link", title: "Link a folder of artifacts…", hint: "Artifact", keywords: "artifact folder directory html link choose settings", run: () => void linkArtifacts() }] : []),
  ]);
  onMount(() => { if (pm) void refreshArtifacts(pm.root); });
  onDestroy(() => { if (artifactId) saveArtifactNow(); clearTimeout(artifactSaveTimer); });
  const commands = $derived<Command[]>([
    ...paletteFromTable(cmdCtx),
    // Context/agent commands — same set as the shell
    // GlobalPalette, but opening docs stays in-pane via loadDocument.
    ...contextCommands({ inPaper: true, openDoc: (rel) => { closeArtifact(); void loadDocument(rel); } }),
    ...artifactCommands,
    ...[25, 50, 75, 100, null].map((pct) => ({
      id: `fig-width-${pct ?? "auto"}`,
      title: pct ? `Figure width ${pct}%` : "Figure width auto",
      hint: pct ? CM_HINTS.figWidth : "Figure", // real binding: editing keymap layer
      keywords: "figure resize size width embed scale zoom",
      run: () => {
        if (!view || !setEmbedWidthPreset(view, pct))
          pushToast("info", "Place the cursor on a figure embed line first.");
      },
    })),
    ...BG_SOURCES.map((s) => ({
      id: `margin-bg-${s.id}`,
      title: `Background: ${s.label}`,
      hint: "Margin",
      keywords: "dynamic background ambient art scene switch",
      run: () => settings.update((v) => ({ ...v, paperMarginScene: s.id as never })),
    })),
    // "Repeat last export" re-runs the remembered plan with no dialog, keeping
    // the old two-keystroke quick export available now that format and style
    // are chosen in a dialog.
    ...(exportPlan.outPath
      ? [{
          id: "export-repeat",
          title: `Repeat last export (${EXPORT_FORMATS.find((f) => f.id === exportPlan.format)?.label ?? exportPlan.format})`,
          hint: "Export",
          keywords: "again repeat last export",
          run: () => void doExport(exportPlan),
        }]
      : []),
  ]);

  // Shell-routed requests (commandBus): the shell owns Ctrl+K and forwards it
  // here while Paper is focused; palette "Open project context/notebook/rules" from any
  // mode lands as an openDocRequest.
  // Dual-paper: only the FOCUSED pane acts on shell-routed requests — both
  // panes would otherwise toggle their palettes / load the doc. The counters
  // advance either way so a stale bump can't replay on a later focus.
  let seenPalReq = get(paperPaletteRequest);
  let seenDocReq = 0;
  $effect(() => {
    const n = $paperPaletteRequest;
    if (n !== seenPalReq) {
      seenPalReq = n;
      if (focused) paletteOpen = !paletteOpen;
    }
  });
  $effect(() => {
    const req = $openDocRequest;
    if (!req || !ready || !focused) return;
    const claimer = paneEditingDoc(req.path, paneId);
    if (claimer) { focusPane(claimer); return; }
    if (req.n !== seenDocReq) {
      seenDocReq = req.n;
      closeArtifact();
      void loadDocument(req.path);
    }
    // A newly loaded document creates its EditorView on the next mount.
    if (!view || activeDocPath !== req.path || blockedByTwin) return;
    if (req.from !== undefined) {
      const text = view.state.doc.toString();
      const resolved = req.quote ? resolveAnchor(text, { start: req.from, end: req.to ?? req.from, quote: req.quote, prefix: "", suffix: "" }) : null;
      const from = resolved?.from ?? Math.max(0, Math.min(text.length, req.from));
      const to = resolved?.to ?? Math.max(from, Math.min(text.length, req.to ?? from));
      view.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from, { y: "center" }) });
      view.focus();
    }
    openDocRequest.set(null);
  });

  $effect(() => {
    if (!focused) return;
    // Window-owned pane commands outrank Vim's DOM handlers while the
    // manuscript has focus. Vim otherwise consumes the first Alt+O as its
    // own command, making the left-panel toggle fail on the first press.
    // Keep overlays/search inputs on their ordinary bubbling route.
    const capturePaneCommand = (e: KeyboardEvent) => {
      if (yieldsToShellModal(e) || isAnnotateChord(e)) return;
      if (e.target instanceof Node && view?.contentDOM.contains(e.target) && dispatchWindowKey(e, cmdCtx, artifactShown ? ARTIFACT_CHORDS : undefined)) e.stopPropagation();
    };
    const h = (e: KeyboardEvent) => {
      if (yieldsToShellModal(e) || isAnnotateChord(e)) return;
      // Table-driven chords first (view toggle, margin panes, …). Under an artifact only the
      // pane's own layout chords apply: the rest act on a document that is not on screen.
      if (dispatchWindowKey(e, cmdCtx, artifactShown ? ARTIFACT_CHORDS : undefined)) return;
      if (artifactShown) return;
      // Esc layering guards — MODAL, kept verbatim (not commands).
      if (e.key === "Escape" && exportOpen) {
        // The export menu is not mouse-only — Esc closes it and returns to the editor.
        e.preventDefault();
        exportOpen = false;
        view?.focus();
      } else if (
        e.key === "Escape" &&
        previewActive &&
        !e.defaultPrevented &&
        !paletteOpen &&
        !pickerOpen &&
        !figRefPickerOpen &&
        !doiPromptOpen &&
        !newDocOpen &&
        !titleEditOpen &&
        !exportOpen
      ) {
        // Preview must not be a keyboard trap — but one Esc must peel only ONE layer,
        // so bail if any overlay is open or already consumed this key.
        e.preventDefault();
        previewActive = false;
        view?.focus();
      }
    };
    window.addEventListener("keydown", capturePaneCommand, true);
    window.addEventListener("keydown", h);
    return () => {
      window.removeEventListener("keydown", capturePaneCommand, true);
      window.removeEventListener("keydown", h);
    };
  });
</script>

<svelte:window onmousedown={cardOutsidePress} />
<section class="paper" data-paper-sources-ready={sourcesReady} style:--c-comment-hl={$settings.paperCommentColor}>
  <div class="work" bind:this={workEl} bind:clientWidth={workWidth}>
    {#if $paperLayout.outlinerOpen}
      <div
        class="leftrail ts-scaled"
        inert={documentBusy}
        style={`flex-basis:${sidebarW}px;${panelScaleStyle($paperTextScale.scale.sidebar)}`}>
        <PaperSidebar>
          {#snippet outlineContent()}
            {#if artifactShown && shownArtifact}
              <Outline items={artifactOutlineItems} title={artifactPlace?.title || shownArtifact.title} activeFrom={artifactPlace?.heading ?? -1} collapsed={artifactFoldedSet} onJump={(i) => artifactView?.jump(i)} onToggleCollapse={toggleArtifactFold} />
            {:else}
              <Outline items={outline} title={meta.title} {activeFrom} collapsed={collapsedSet} counts={wordCounts.outline} onJump={jump} onToggleCollapse={toggleCollapse} />
            {/if}
          {/snippet}
          {#snippet files()}
            {#if !isDemo}
              <DocumentPicker {docs} {folders} root={pm ? documentRoot(pm.manifest) : "paper"} storageKey={pm?.root ?? ""}
                activePath={artifactShown ? "" : activeDocPath} onSelect={(p) => { closeArtifact(); void loadDocument(p); }} onNew={newDocument} onFolder={newFolder}
                onMove={moveDoc} onReorder={reorderDoc} onDelete={requestDeleteDoc}>
                {#snippet extra(needle: string)}
                  <ArtifactList listing={$artifactListing} activeId={artifactShown ? artifactId : null} {needle} storageKey={pm?.root ?? ""}
                    canLink={!!fileBridge()?.artifactsSetDir && !!fileBridge()?.openDirectory} onOpen={(id) => openArtifact(id)} onLink={() => void linkArtifacts()} />
                {/snippet}
              </DocumentPicker>
            {/if}
          {/snippet}
        </PaperSidebar>
      </div>
      <div
        class="lr-grip"
        class:active={lrDragging}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar (double-click resets)"
        onpointerdown={startLrDrag}
        ondblclick={resetLrW}>
      </div>
    {/if}
    {#if artifactShown && shownArtifact && shownArtifactRoot && pm}
      <div class="artifact-col" data-artifact-surface>
        {#key shownArtifact.id}
          <ArtifactView bind:this={artifactView} artifact={shownArtifact} root={shownArtifactRoot} projectRoot={pm.root} start={artifactStart} {focused}
            onPlace={onArtifactPlace} onOutline={(items) => (artifactOutline = items)} onFocus={() => { if (paneId) focusPane(paneId); }}
            onClose={closeArtifact} onNetwork={() => void refreshArtifacts(pm.root)} />
        {/key}
      </div>
    {/if}
    <div class="editor-col ts-scaled" inert={documentBusy} hidden={artifactShown} bind:this={colEl} style={gutterStyle}>
      {#if ready && blockedByTwin}
        <!-- Dual-paper B4: the project's only document is open in the other
             pane — no second live editor on one file. The document rail stays
             usable; creating a document un-blocks this pane. -->
        <div class="twin-blocked" role="status">
          <p class="tb-lead">This manuscript is open in the other pane.</p>
          <p class="tb-sub">
            Two panes can't edit the same document. Create a new document, or pick a
            different one from the list on the left.
          </p>
          <button onclick={() => newDocument()}>+ New document</button>
        </div>
      {:else if ready && !activeDocPath && !isDemo}
        <div class="twin-blocked"><p class="tb-lead">Your documents belong here.</p><p class="tb-sub">Create notes, methods, drafts, or any other document.</p><button onclick={() => newDocument()}>+ New document</button></div>
      {:else if ready}
        <div class="titlepill-wrap">
          <TitlePill
            title={meta.title}
            authors={meta.authors}
            {status}
            onEdit={openTitleEditor} />
        </div>
        {#key sessionGeneration}
          <Editor doc={initialDoc} extensions={buildExtensions()} {onReady} {onChange} />
        {/key}
        {#if viewMode !== "paginated" && !previewActive}
          <div
            class="mhandle left"
            class:active={dragSide === "l"}
            role="separator"
            aria-orientation="vertical"
            aria-label="Adjust left margin"
            onpointerdown={(e) => startMargin("l", e)}>
            <span class="grip"></span>
          </div>
          <div
            class="mhandle right"
            class:active={dragSide === "r"}
            role="separator"
            aria-orientation="vertical"
            aria-label="Adjust right margin"
            onpointerdown={(e) => startMargin("r", e)}>
            <span class="grip"></span>
          </div>
        {/if}
        {#if bodyEmpty && !dismissedEmpty}
          <EmptyState {title} onStart={startFrom} />
        {/if}
        {#if exportRun}
          {#key exportRun.id}
            <ExportReceipt
              run={exportRun}
              onCancel={cancelExport}
              onReveal={fileBridge()?.revealPath ? (p) => void fileBridge()?.revealPath?.(p) : undefined}
              onOpen={fileBridge()?.openPath ? (p) => void fileBridge()?.openPath?.(p) : undefined}
              onDismiss={() => (exportRun = null)} />
          {/key}
        {/if}
        {#if previewActive}
          <PreviewPane src={latest} paginated={viewMode === "paginated"} rev={figRefsRev} slides={slideRepo} documentKey={activeDocPath} />
        {:else if !(bodyEmpty && !dismissedEmpty)}
          <StatusBar
            counts={wordCounts}
            {status}
            exporting={exportBusy}
            correctionStatus={localCorrectionStatus}
            onToggleCorrections={toggleLocalCorrections}
            onStats={() => summonPane("stats")}
            onExport={openExportDialog}
            textScale={$paperTextScale}
            onTextScale={setTextScale}
            onTextScaleStep={stepTextScale}
            onTextScaleReset={resetTextScale}
            onTextScaleTarget={setTextScaleTarget}
            onTextScaleAllTargets={setTextScaleAllTargets} />
        {/if}
      {/if}
    </div>
    {#if $paperLayout.dynMarginOpen && !artifactShown}
      <div
        class="dm-wrap ts-scaled"
        style="flex:0 0 {$paperLayout.dynMarginW}px;{panelScaleStyle($paperTextScale.scale.margin)}">
        <div
          class="dm-grip"
          class:active={dmDragging}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize margin"
          onpointerdown={startDmDrag}>
          <span class="bar"></span>
        </div>
        <DynamicMargin host={marginHost} panes={margin} paused={!active} {focused} />
      </div>
    {/if}
  </div>

  <SelectionToolbar {view} bubble={selBubble.bubble} onComment={() => startComment(false)} onCommentAi={() => startComment(true)} />
  {#if commentCard && cardThread && !cardThread.resolved}
    {#key commentCard.id}
      <CommentCard
        thread={cardThread}
        api={marginHost.comments}
        anchor={commentCard.anchor}
        pinned={commentCard.pinned}
        onenter={() => clearTimeout(cardHideTimer)}
        onpin={pinCommentCard}
        onlost={cardAnchorLost}
        onleave={leaveCommentCard}
        onClose={closeCommentCard}
        onOpenInMargin={() => openCommentInMargin(commentCard!.id)} />
    {/key}
  {/if}

  {#if paletteOpen}
    <CommandPalette {commands} onClose={() => { paletteOpen = false; view?.focus(); }} />
  {/if}

  {#if doiPromptOpen}
    <div class="doi-prompt-backdrop">
      <div class="doi-prompt" role="dialog" aria-label="Add a DOI or URL">
        <label for="doi-prompt-input">
          {doiPromptMode === "cite"
            ? "Add a DOI or URL and cite it here"
            : "Add a DOI or URL to your FluxLib"}
        </label>
        <input
          id="doi-prompt-input"
          type="text"
          placeholder="10.1038/…  ·  https://doi.org/…  ·  or a paper URL"
          bind:value={doiPromptValue}
          use:focusSelect
          onkeydown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submitDoiPrompt();
            } else if (e.key === "Escape") {
              e.preventDefault();
              doiPromptOpen = false;
              view?.focus();
            }
          }} />
        {#if doiPromptError}<div class="doi-prompt-err">{doiPromptError}</div>{/if}
        <div class="doi-prompt-actions">
          <button class="ghost" onclick={() => { doiPromptOpen = false; view?.focus(); }}>Cancel</button>
          <button
            onclick={submitDoiPrompt}
            disabled={doiStatus === "fetching" || !doiPromptValue.trim()}>
            {doiStatus === "fetching"
              ? "Fetching…"
              : doiPromptMode === "cite"
                ? "Add & cite"
                : "Add to FluxLib"}
          </button>
        </div>
      </div>
    </div>
  {/if}

  {#if newDocOpen}
    <div class="doi-prompt-backdrop">
      <div class="doi-prompt" role="dialog" aria-label={creatingFolder ? "New folder" : "New document"}>
        <label for="new-doc-input">{creatingFolder ? "Name the new folder" : "Name the new document"}</label>
        <p class="doc-location">In {newDocFolder}</p>
        <input
          id="new-doc-input"
          type="text"
          placeholder="Untitled"
          bind:value={newDocValue}
          use:focusSelect
          onkeydown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submitNewDoc();
            } else if (e.key === "Escape") {
              e.preventDefault();
              newDocOpen = false;
              view?.focus(); // return focus to the editor (feel invariant #7)
            }
          }} />
        <div class="doi-prompt-actions">
          <button class="ghost" onclick={() => { newDocOpen = false; view?.focus(); }}>Cancel</button>
          <button onclick={submitNewDoc}>Create</button>
        </div>
      </div>
    </div>
  {/if}

  {#if deleteDocTarget}
    <div class="doi-prompt-backdrop">
      <div
        class="doi-prompt"
        id="doc-delete-dialog"
        role="dialog"
        aria-label="Delete document"
        tabindex="-1"
        onkeydown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            cancelDeleteDoc();
          }
        }}>
        <div class="doc-delete-title">Delete “{deleteDocTarget.title}”?</div>
        <p class="doc-delete-note">
          <code>{deleteDocTarget.path}</code> and its comments leave the project (to the trash, where
          there is one). Figures and references it uses stay in the project.
        </p>
        <div class="doi-prompt-actions">
          <button class="ghost" id="doc-delete-cancel" onclick={cancelDeleteDoc}>Cancel</button>
          <button class="danger" id="doc-delete-confirm" use:focusEl onclick={confirmDeleteDoc}>Delete</button>
        </div>
      </div>
    </div>
  {/if}

  {#if titleEditOpen}
    <TitleEditor
      initial={titleSeed}
      onSave={saveTitleAuthors}
      onClose={() => { titleEditOpen = false; view?.focus(); }} />
  {/if}

  {#if hover}
    <HoverCard
      target={hover.target}
      anchor={hover.anchor}
      nums={numbering.instance}
      onenter={() => clearTimeout(hoverHideTimer)}
      onleave={hideHoverSoon}
      onOpenRef={openRefFromHover}
      onOpenPdf={openPdfFromHover} />
  {/if}

  {#if doiStatus}
    <div class="doi-toast" class:err={doiStatus === "error"} class:done={doiStatus === "added"}>
      {doiStatus === "fetching"
        ? "Fetching reference…"
        : doiStatus === "added"
          ? "Added to FluxLib ✓"
          : "Couldn't resolve that DOI"}
    </div>
  {/if}

  {#if diskDiverged}
    <div class="disk-toast">
      <span>This document changed on disk (an agent or another tool edited it).</span>
      <button onclick={forceReloadFromDisk}>Reload theirs</button>
      <button class="ghost" onclick={overwriteDisk}>Overwrite with mine</button>
    </div>
  {/if}

  {#if slidePickerOpen && slideRepo}
    {#key slidePickerN}
      <SlidePicker repository={slideRepo} onSelect={insertSlide} onClose={() => { slidePickerOpen = false; slideInsertTarget = null; view?.focus(); }} />
    {/key}
  {/if}

  {#if pickerOpen}
    {#key pickerOpenN}
      <FigurePicker
        figures={$figureRefs}
        canvases={$figureCanvases}
        onSelect={insertFigure}
        onClose={() => { pickerOpen = false; view?.focus(); }} />
    {/key}
  {/if}

  {#if figRefPickerOpen}
    {#key figRefOpenN}
      <FigRefPicker
        figures={$figureRefs}
        canvases={$figureCanvases}
        nums={numbering.instance}
        onInsert={insertFigRef}
        onClose={() => { figRefPickerOpen = false; view?.focus(); }} />
    {/key}
  {/if}

  {#if exportOpen}
    <ExportDialog
      formats={EXPORT_FORMATS}
      styles={EXPORT_STYLES}
      initial={exportPlan}
      documentTitle={meta.title || activeDocPath.replace(/^.*\//, "").replace(/\.qmd$/i, "")}
      engineLabel={exportEngineLabel(exportPlan)}
      blockedReason={exportBlockedReason(exportPlan)}
      onInstallQuarto={viaQuarto(exportPlan) && !quartoAvail ? () => { exportOpen = false; openSetup(); } : undefined}
      onChange={(p) => {
        // Keep the destination in step with the axes unless the user picked
        // their own path — a stale ".pdf" name on a Word export is a foot-gun.
        // The test reads the INCOMING path against the default for the axes we
        // last saw: still the default → re-derive for the new ones; anything
        // else is the user's own and survives. Returning the plan is what
        // updates the DIALOG (it seeds its fields once, from `initial`) —
        // without it the name shown, and exported to, kept the extension of
        // whichever format the dialog happened to open on.
        const wasDefault = !p.outPath || p.outPath === defaultOutPath(exportPlan.format, exportPlan.style);
        exportPlan = { ...p, outPath: wasDefault ? defaultOutPath(p.format, p.style) : p.outPath };
        return exportPlan;
      }}
      onPickPath={async (p) => {
        const fb = fileBridge();
        const ext = EXPORT_FORMATS.find((f) => f.id === p.format)?.ext ?? p.format;
        return fb?.save
          ? await fb.save(p.outPath || defaultOutPath(p.format, p.style), [
              { name: ext.toUpperCase(), extensions: [ext] },
            ])
          : null;
      }}
      onPickLibraryDocs={pickZoteroLibraryDocs}
      {zoteroMatchSummary}
      {cslOptions}
      {cslCurrent}
      onSetCsl={setDocumentCsl}
      onExport={(p) => void doExport(p)}
      onClose={() => { exportOpen = false; view?.focus(); }}
    />
  {/if}

  {#if exportSummary && !exportBusy}
    <ExportSummaryPanel
      summary={exportSummary.summary}
      outPath={exportSummary.outPath}
      notesPath={exportSummary.notesPath}
      onReveal={fileBridge()?.revealPath ? (p) => void fileBridge()?.revealPath?.(p) : undefined}
      onClose={() => { exportSummary = null; view?.focus(); }}
    />
  {/if}

</section>

<style>
  .paper {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    background: var(--c-bg);
    color: var(--c-tx);
  }
  /* The three panels read as distinct paper cards on a cream desk. */
  .work {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    gap: 14px;
    padding: 20px 16px 16px;
    background: var(--c-bg);
  }
  /* Files and Outline share the full width of the adjustable left rail. */
  .leftrail {
    flex: 0 0 280px; /* preferred width, bounded by the available workspace */
    min-width: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 0;
  }
  /* Outliner drag seam — a slim flex sibling overlaying the rail/editor gap. */
  .lr-grip {
    flex: 0 0 8px;
    margin: 0 -4px 0 -4px;
    cursor: col-resize;
    z-index: 4;
    background: transparent;
  }
  .lr-grip:hover,
  .lr-grip.active {
    background: color-mix(in srgb, var(--c-accent, #4385be) 30%, transparent);
  }
  .doc-location { margin:0 0 8px; font-size:var(--ts-xs); color:var(--c-tx-faint); }
  .editor-col {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    height: 100%;
    --cm-pad-top: 72px;
    border: 1.5px solid var(--c-edge);
    border-radius: var(--r-3);
    background: var(--flx-paper);
  }
  /* An artifact takes the document's card and the margin's room: pages want the width. */
  .artifact-col {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    height: 100%;
    border: 1.5px solid var(--c-edge);
    border-radius: var(--r-3);
    background: var(--flx-paper);
    overflow: hidden;
  }
  .editor-col[hidden] { display: none; }
  /* Dual-paper: the "document is open in the other pane" card. */
  .twin-blocked {
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--sp-2);
    padding: var(--sp-6);
    text-align: center;
    color: var(--c-tx-muted);
  }
  .twin-blocked .tb-lead {
    margin: 0;
    color: var(--c-tx-2);
    font-family: var(--font-serif);
    font-size: var(--ts-lg);
  }
  .twin-blocked .tb-sub {
    margin: 0;
    max-width: 44ch;
    font-size: var(--ts-sm);
  }
  .twin-blocked button {
    margin-top: var(--sp-3);
    font: inherit;
    font-size: var(--ts-sm);
    padding: 6px 14px;
    border: 1px solid var(--c-line-strong);
    border-radius: var(--r-2);
    background: var(--c-surface);
    color: var(--c-tx-2);
    cursor: var(--cursor-cross-hover);
  }
  .twin-blocked button:hover {
    color: var(--c-tx-hi);
    border-color: var(--c-accent);
  }
  /* The title｜authors banner straddles the editor card's top edge. */
  .titlepill-wrap {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    transform: translateY(-50%);
    z-index: 6;
    display: flex;
    justify-content: center;
    pointer-events: none;
  }
  .titlepill-wrap :global(.pill) {
    pointer-events: auto;
  }
  /* Reader-adjustable margins: a thin guide that lights up on hover/drag, sitting
     just inside the gutter so the text column stays fully clickable. */
  .mhandle {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 12px;
    z-index: 4;
    cursor: col-resize;
    display: flex;
    justify-content: center;
  }
  .mhandle.left {
    left: calc(var(--gutter-l, max(24px, (100% - 72ch) / 2)) - 12px);
  }
  .mhandle.right {
    right: calc(var(--gutter-r, max(24px, (100% - 72ch) / 2)) - 12px);
  }
  .mhandle .grip {
    width: 2px;
    height: 100%;
    background: var(--c-accent);
    opacity: 0;
    transition: opacity var(--dur-quick) var(--ease-standard);
  }
  .mhandle:hover .grip,
  .mhandle.active .grip {
    opacity: 0.55;
    box-shadow: 0 0 8px var(--c-accent-glow);
  }
  .dm-wrap {
    position: relative;
    height: 100%;
    min-width: 0;
  }
  /* Resize grip living in the desk gap on the margin card's left edge. */
  .dm-grip {
    position: absolute;
    left: -14px;
    top: 0;
    bottom: 0;
    width: 14px;
    z-index: 4;
    display: grid;
    place-items: center;
    cursor: col-resize;
  }
  .dm-grip .bar {
    width: 2px;
    height: 36px;
    border-radius: 1px;
    background: var(--c-edge);
    opacity: 0.45;
    transition:
      opacity var(--dur-quick) var(--ease-standard),
      background var(--dur-quick) var(--ease-standard);
  }
  .dm-grip:hover .bar,
  .dm-grip.active .bar {
    background: var(--c-accent);
    opacity: 1;
    height: 100%;
    box-shadow: 0 0 8px var(--c-accent-glow);
  }
  .doi-toast {
    position: absolute;
    bottom: var(--sp-5);
    left: 50%;
    transform: translateX(-50%);
    padding: var(--sp-2) var(--sp-4);
    background: var(--c-surface);
    border: 1px solid var(--c-line-strong);
    border-radius: var(--r-pill);
    box-shadow: var(--elev-2);
    font-size: var(--ts-sm);
    color: var(--c-tx-2);
    z-index: 60;
  }
  .doi-toast.err {
    color: var(--c-danger, #d14d41);
  }
  .doi-toast.done {
    color: var(--c-accent-bright);
  }
  .doi-prompt-backdrop {
    position: absolute;
    inset: 0;
    z-index: 70;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding-top: 16vh;
    background: rgba(0, 0, 0, 0.18);
  }
  .doi-prompt {
    width: min(440px, 90%);
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
    padding: var(--sp-4);
    background: var(--c-surface, #fff);
    border: 1px solid var(--c-line-strong, #ccc);
    border-radius: 10px;
    box-shadow: var(--elev-2);
  }
  .doi-prompt label {
    font-size: var(--ts-sm);
    color: var(--c-tx-2);
  }
  .doi-prompt input {
    width: 100%;
    box-sizing: border-box;
    padding: var(--sp-2) var(--sp-3);
    border: 1px solid var(--c-line-strong, #ccc);
    border-radius: 6px;
    background: var(--c-surface, #fff);
    color: inherit;
    font-size: var(--ts-base, 0.95rem);
  }
  .doi-prompt-err {
    font-size: var(--ts-sm);
    color: var(--c-danger, #d14d41);
  }
  .doc-delete-title {
    font-size: var(--ts-base, 0.95rem);
    font-weight: 600;
    color: var(--c-tx-hi);
  }
  .doc-delete-note {
    margin: 0;
    font-size: var(--ts-sm);
    color: var(--c-tx-2);
    line-height: 1.45;
  }
  .doc-delete-note code {
    font-size: 0.92em;
  }
  .doi-prompt-actions .danger {
    color: var(--c-danger, #d14d41);
    border-color: var(--c-danger, #d14d41);
  }
  .doi-prompt-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--sp-2);
  }
  .disk-toast {
    position: absolute;
    bottom: var(--sp-5);
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 10px;
    padding: var(--sp-2) var(--sp-3);
    background: var(--c-surface);
    border: 1px solid var(--c-line-strong);
    border-radius: var(--r-pill);
    box-shadow: var(--elev-2);
    font-size: var(--ts-sm);
    color: var(--c-tx-2);
    z-index: 60;
  }
  .disk-toast button {
    background: var(--c-accent);
    color: #fff;
    border: none;
    border-radius: var(--r-1);
    padding: 4px 10px;
    font: inherit;
    font-size: var(--ts-sm);
    cursor: var(--cursor-cross-hover);
  }
  .disk-toast button.ghost {
    background: none;
    color: var(--c-tx-faint);
    border: 1px solid var(--c-line-strong);
  }
</style>
