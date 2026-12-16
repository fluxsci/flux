// ---------------------------------------------------------------------------
// WS-4.3 (fortify plan): THE Paper shortcut table. The window keydown handler
// and the ⌘K palette used to be maintained separately and had drifted: the
// terminal had TWO window chords but advertised one; several hints promised
// keys actually owned by the CodeMirror keymap layer; six actions duplicated
// handler logic in both places. This table is the single source: the palette
// list and the window dispatcher are both GENERATED from it.
//
//   owner "window" — chord(s) live on the window keydown dispatcher here.
//   owner "cm"     — the real binding lives in editing/keymap.ts (single
//                    source for those hint strings); palette-hint-only here.
//   owner "none"   — palette-only action, no chord.
//
// The Esc layering guards (export menu, preview un-trap) are MODAL, not
// commands — they stay verbatim in PaperMode's handler, after table dispatch.
// Dynamic groups (figure-width presets, background scenes, quarto-gated
// export) also stay in PaperMode; they are palette-only and carry no chords.
// ---------------------------------------------------------------------------

import { CM_HINTS } from "./editing/keymap";

/** Everything a command can do, injected by PaperMode. */
export interface PaperCmdCtx {
  previewActive(): boolean;
  togglePreview(): void;
  setView(mode: "continuous" | "paginated"): void;
  setCitationStyle(style: "author-year" | "numeric"): void;
  vimFlavor(): "off" | "vim" | "flux";
  setVimFlavor(flavor: "off" | "vim" | "flux"): void;
  localCorrections(): boolean;
  toggleLocalCorrections(): void;
  toggleLocalWord(scope: "project" | "personal"): void;
  openLocalWordTools(): void;
  openFigurePicker(): void;
  openSlidePicker?(): void;
  openFigRefPicker(): void;
  outlinerOpen(): boolean;
  toggleOutliner(): void;
  /** An artifact (an HTML page) is showing in place of the document. */
  artifactShown(): boolean;
  toggleArtifact(): void;
  marginOpen(): boolean;
  toggleMargin(): void;
  summonPane(kind: string): void;
  editCitationAtCursor(): void;
  openDoiPrompt(mode: "library" | "cite"): void;
  startComment(forInbox?: boolean): void;
  closeActivePane(): void;
  closeAllPanes(): void;
  widerMargin(): void;
  narrowerMargin(): void;
  /** Text size: step the scoped panels one rung of the ladder (+1 / −1). */
  textScaleStep(dir: 1 | -1): void;
  /** Text size: back to 100% for the scoped panels. */
  textScaleReset(): void;
  /** Current readout, for the palette row titles ("Bigger text (110%)"). */
  textScalePercent(): number;
  /** Human summary of the scoped panels, for the palette hint. */
  textScaleScope(): string;
  rerollBgSeed(): void;
  foldSection(): void;
  unfoldSection(): void;
  /** Pandoc superscript (`^`) / subscript (`~`) on the selection (editing/commands toggleScript). */
  formatScript(mark: "^" | "~"): void;
  foldAll(): void;
  unfoldAll(): void;
  openExportDialog(): void;
  togglePalette(): void;
  /** Table editing at the caret (editing/tableOps.ts; no-ops off-table). */
  tableCmd(
    cmd:
      | "row-below"
      | "row-above"
      | "delete-row"
      | "col-right"
      | "col-left"
      | "delete-col"
      | "align"
      | "format",
  ): void;
  /** Convert the clipboard (TSV/CSV) into a table at the caret. */
  pasteAsTable(): void;
}

export interface PaperCommandRow {
  id: string;
  title: (ctx: PaperCmdCtx) => string;
  /** Palette hint. window rows default to a display of their first chord. */
  hint?: string;
  keywords?: string;
  /** Window chords, "Mod+Alt+Shift+<KeyboardEvent.code>" (order-insensitive
   *  modifiers; Mod = meta OR ctrl, matching the old handler exactly). */
  keys?: string[];
  owner: "window" | "cm" | "none";
  /** Include in the palette (default true). */
  palette?: boolean;
  run: (ctx: PaperCmdCtx) => void;
}

/** Human hint from a chord ("Mod+Shift+KeyE" → "⌘⇧E", "Alt+KeyT" → "Alt+T"). */
export function chordHint(chord: string): string {
  const parts = chord.split("+");
  const code = parts[parts.length - 1];
  const mods = new Set(parts.slice(0, -1));
  const key = code.startsWith("Key")
    ? code.slice(3)
    : code.startsWith("Digit")
      ? code.slice(5)
      : code === "Backquote"
        ? "`"
        : code === "Minus" || code === "NumpadSubtract"
          ? "−"
          : code === "Equal" || code === "NumpadAdd"
            ? "="
            : code;
  if (mods.has("Mod")) return `${mods.has("Ctrl") ? "⌃" : ""}⌘${mods.has("Alt") ? "⌥" : ""}${mods.has("Shift") ? "⇧" : ""}${key}`;
  const prefix = `${mods.has("Ctrl") ? "⌃" : ""}${mods.has("Alt") ? "Alt+" : ""}${mods.has("Shift") ? "⇧" : ""}`;
  return `${prefix}${key}`;
}

export function matchesChord(e: KeyboardEvent, chord: string): boolean {
  const parts = chord.split("+");
  const code = parts[parts.length - 1];
  const mods = new Set(parts.slice(0, -1));
  const mod = e.metaKey || e.ctrlKey;
  return (
    e.code === code &&
    mod === mods.has("Mod") &&
    e.altKey === mods.has("Alt") &&
    e.shiftKey === mods.has("Shift")
  );
}

export const PAPER_COMMANDS: PaperCommandRow[] = [
  // NOTE: the ⌘K chord itself moved to the SHELL (Workspace.svelte), which
  // routes it back here via commandBus.paperPaletteRequest while Paper is
  // focused — a row here too would double-fire and net to a no-op.
  {
    id: "view-toggle",
    title: (c) => (c.previewActive() ? "Switch to Edit" : "Switch to Preview"),
    keys: ["Mod+Shift+KeyE"],
    owner: "window",
    keywords: "preview edit render",
    run: (c) => c.togglePreview(),
  },
  { id: "view-continuous", title: () => "Continuous view", hint: "View", keywords: "scroll column", owner: "none", run: (c) => c.setView("continuous") },
  { id: "view-paginated", title: () => "Paginated view", hint: "View", keywords: "page sheets print", owner: "none", run: (c) => c.setView("paginated") },
  {
    id: "cite-style-numeric",
    title: () => "Citation style: numbered (Vancouver)",
    hint: "References",
    keywords: "citation numeric vancouver brackets [1] style",
    owner: "none",
    run: (c) => c.setCitationStyle("numeric"),
  },
  {
    id: "cite-style-authoryear",
    title: () => "Citation style: author–year",
    hint: "References",
    keywords: "citation author year apa harvard style",
    owner: "none",
    run: (c) => c.setCitationStyle("author-year"),
  },
  {
    id: "toggle-vim",
    title: (c) => (c.vimFlavor() === "off" ? "Enable Vim mode" : "Disable Vim mode"),
    hint: "Editor",
    keywords: "vim modal hjkl normal insert keyboard",
    owner: "none",
    run: (c) => c.setVimFlavor(c.vimFlavor() === "off" ? "vim" : "off"),
  },
  {
    id: "toggle-flux-vim",
    title: (c) =>
      c.vimFlavor() === "flux"
        ? "Switch to plain Vim"
        : c.vimFlavor() === "vim"
          ? "Switch to flux-Vim (jj → Esc)"
          : "Enable flux-Vim (jj → Esc)",
    hint: "Editor",
    keywords: "vim flux flavor jj escape insert normal modal",
    owner: "none",
    run: (c) => c.setVimFlavor(c.vimFlavor() === "flux" ? "vim" : "flux"),
  },
  {
    id: "toggle-local-corrections",
    title: (c) => `${c.localCorrections() ? "Disable" : "Enable"} local corrections`,
    hint: "Editor",
    keywords: "autocorrect spelling typo private on device writing",
    owner: "none",
    run: (c) => c.toggleLocalCorrections(),
  },
  {
    id: "project-dictionary-selection",
    title: () => "Toggle selection in project dictionary",
    hint: CM_HINTS.projectDictionary,
    keywords: "word vocabulary spelling remove scientific term local dictionary selection",
    owner: "cm",
    run: (c) => c.toggleLocalWord("project"),
  },
  {
    id: "personal-dictionary-selection",
    title: () => "Toggle selection in personal dictionary",
    hint: CM_HINTS.personalDictionary,
    keywords: "word vocabulary spelling remove scientific term user global dictionary selection",
    owner: "cm",
    run: (c) => c.toggleLocalWord("personal"),
  },
  {
    id: "local-word-tools",
    title: () => "Word tools: dictionaries and aliases",
    hint: CM_HINTS.wordTools,
    keywords: "abbreviation expansion autohotkey alias shortcut vocabulary spelling",
    owner: "cm",
    run: (c) => c.openLocalWordTools(),
  },
  { id: "insert-slide", title: () => "Insert slide…", hint: "Insert", keywords: "deck presentation animation embed", owner: "none", run: c => c.openSlidePicker?.() },
  { id: "insert-figure", title: () => "Insert figure…", hint: "Insert", keywords: "image panel embed", owner: "none", run: (c) => c.openFigurePicker() },
  { id: "insert-figref", title: () => "Reference a figure…", hint: "@@", keywords: "crossref cross-reference cite figure panel fig", owner: "none", run: (c) => c.openFigRefPicker() },
  {
    id: "toggle-outliner",
    title: (c) => (c.outlinerOpen() ? "Hide left panel" : "Show left panel"),
    keys: ["Alt+KeyO"],
    owner: "window",
    keywords: "outline toc headings sections documents sidebar left panel",
    run: (c) => c.toggleOutliner(),
  },
  {
    // H for HTML: between the document and the artifact last shown (the first one, if none was).
    id: "toggle-artifact",
    title: (c) => (c.artifactShown() ? "Back to the document" : "Show artifact"),
    keys: ["Alt+KeyH"],
    owner: "window",
    keywords: "artifact html page explorer report document switch toggle mode",
    run: (c) => c.toggleArtifact(),
  },
  {
    id: "toggle-margin",
    title: (c) => (c.marginOpen() ? "Hide dynamic margin" : "Show dynamic margin"),
    // Mod+Shift+B matches the figure + slide right-rail chord. Paper's former
    // Alt+D binding now belongs to the Personal dictionary in CodeMirror.
    keys: ["Mod+Shift+KeyB"],
    owner: "window",
    keywords: "panel margin sidebar dynamic right rail",
    run: (c) => c.toggleMargin(),
  },
  // Alt+R reads: the document's references, or (an artifact showing in its place) the reading margin of its page.
  { id: "margin-search", title: (c) => (c.artifactShown() ? "Reading margin" : "Search references…"), keys: ["Alt+KeyR"], owner: "window", keywords: "find cite reference bibliography reading margin artifact plot notes shows means", run: (c) => c.summonPane(c.artifactShown() ? "artifact-reading" : "reference-search") },
  { id: "edit-citation", title: () => "Edit citation at cursor", keys: ["Alt+KeyC"], owner: "window", keywords: "citation group edit references multi cite", run: (c) => c.editCitationAtCursor() },
  { id: "margin-citation-group", title: () => "Citation group", hint: "Margin", keywords: "edit citation group cite references multi", owner: "none", run: (c) => c.summonPane("citation-group") },
  { id: "margin-references", title: () => "References", hint: "Margin", keywords: "bibliography citations library", owner: "none", run: (c) => c.summonPane("bibliography") },
  { id: "margin-journal-check", title: () => "Journal Check", keys: ["Alt+KeyJ"], owner: "window", keywords: "journal style nature compliance limits check submission", run: (c) => c.summonPane("journal-check") },
  { id: "margin-manuscript-check", title: () => "Manuscript Check", keys: ["Alt+KeyK"], owner: "window", keywords: "check preflight ready send broken references citations cross-references placeholders todo abbreviations figures tables order captions comments", run: (c) => c.summonPane("manuscript-check") },
  { id: "add-doi-library", title: () => "Add DOI to FluxLib", hint: "Reference", keywords: "doi reference library fluxlib add paper crossref import", owner: "none", run: (c) => c.openDoiPrompt("library") },
  { id: "add-doi-cite", title: () => "Add DOI & cite here", hint: "Reference", keywords: "doi cite citation reference insert crossref", owner: "none", run: (c) => c.openDoiPrompt("cite") },
  { id: "margin-figures", title: () => "Figures", keys: ["Alt+KeyF"], owner: "window", keywords: "image plot zoom panel", run: (c) => c.summonPane("figure") },
  { id: "margin-comments", title: () => "Comments", keys: ["Alt+KeyA"], owner: "window", keywords: "notes annotations review", run: (c) => c.summonPane("comments") },
  {
    id: "comment-selection",
    title: () => "Comment on selection",
    hint: CM_HINTS.commentSelection, // real binding: editing keymap layer
    keywords: "annotate note review remark private",
    owner: "cm",
    run: (c) => c.startComment(),
  },
  {
    id: "comment-selection-ai",
    title: () => "Comment on selection for Flux AI",
    hint: CM_HINTS.commentSelectionAi, // real binding: editing keymap layer
    keywords: "annotate ask agent inbox ai claude codex review request",
    owner: "cm",
    run: (c) => c.startComment(true),
  },
  { id: "margin-stats", title: () => "Statistics", hint: "Margin", keywords: "word count length", owner: "none", run: (c) => c.summonPane("stats") },
  { id: "margin-close-pane", title: () => "Close margin pane", keys: ["Alt+KeyP"], owner: "window", keywords: "dynamic pane close dismiss", run: (c) => c.closeActivePane() },
  { id: "margin-close-all", title: () => "Clear dynamic margin", keys: ["Mod+Alt+KeyP"], owner: "window", keywords: "close all panes clear margin dismiss", run: (c) => c.closeAllPanes() },
  { id: "margin-bg-seed", title: () => "New background seed", hint: "Margin", keywords: "dynamic background reroll shuffle random art", owner: "none", run: (c) => c.rerollBgSeed() },
  { id: "format-superscript", title: () => "Superscript", hint: CM_HINTS.superscript, keywords: "superscript raise exponent power ion charge unit sup ^", owner: "cm", run: (c) => c.formatScript("^") },
  { id: "format-subscript", title: () => "Subscript", hint: CM_HINTS.subscript, keywords: "subscript lower chemical formula index sub ~", owner: "cm", run: (c) => c.formatScript("~") },
  { id: "fold-section", title: () => "Fold section", hint: CM_HINTS.foldSection, keywords: "collapse heading hide section fold", owner: "cm", run: (c) => c.foldSection() },
  { id: "unfold-section", title: () => "Unfold section", hint: CM_HINTS.unfoldSection, keywords: "expand heading show section unfold", owner: "cm", run: (c) => c.unfoldSection() },
  { id: "fold-all", title: () => "Fold all sections", hint: "Fold", keywords: "collapse everything outline overview", owner: "none", run: (c) => c.foldAll() },
  { id: "unfold-all", title: () => "Unfold all sections", hint: "Fold", keywords: "expand everything", owner: "none", run: (c) => c.unfoldAll() },
  // Table editing (real bindings: editing/tableOps.ts tableKeymap — CM layer).
  { id: "table-row-below", title: () => "Table: add row below", hint: CM_HINTS.tableRowBelow, keywords: "table insert row below add", owner: "cm", run: (c) => c.tableCmd("row-below") },
  { id: "table-row-above", title: () => "Table: add row above", hint: "Table", keywords: "table insert row above add", owner: "none", run: (c) => c.tableCmd("row-above") },
  { id: "table-delete-row", title: () => "Table: delete row", hint: CM_HINTS.tableDeleteRow, keywords: "table remove delete row", owner: "cm", run: (c) => c.tableCmd("delete-row") },
  { id: "table-col-right", title: () => "Table: add column right", hint: CM_HINTS.tableColRight, keywords: "table insert column right add", owner: "cm", run: (c) => c.tableCmd("col-right") },
  { id: "table-col-left", title: () => "Table: add column left", hint: "Table", keywords: "table insert column left add", owner: "none", run: (c) => c.tableCmd("col-left") },
  { id: "table-delete-col", title: () => "Table: delete column", hint: CM_HINTS.tableDeleteCol, keywords: "table remove delete column", owner: "cm", run: (c) => c.tableCmd("delete-col") },
  { id: "table-align", title: () => "Table: cycle column alignment", hint: CM_HINTS.tableAlign, keywords: "table align left center right column", owner: "cm", run: (c) => c.tableCmd("align") },
  { id: "table-format", title: () => "Table: format (align the pipes)", hint: "Table", keywords: "table format tidy align pipes pretty", owner: "none", run: (c) => c.tableCmd("format") },
  { id: "paste-as-table", title: () => "Paste as table (TSV/CSV)", hint: "Table", keywords: "table paste csv tsv excel sheets convert clipboard", owner: "none", run: (c) => c.pasteAsTable() },
  // ---- text size -------------------------------------------------------
  // Ctrl+/− and Ctrl+0 are the universal "resize the text" chords, and Paper
  // owns them: the Electron View menu's zoomIn/zoomOut/resetZoom roles were
  // dropped (appLifecycle.cjs) because a menu accelerator fires in the browser
  // process and the renderer never sees the key. Mod+Shift+Equal is the same
  // physical key as Ctrl++ on US layouts; the Numpad pair covers keyboards that
  // put +/− there. The scope (which panels) is the status-bar popover's job.
  {
    id: "text-bigger",
    title: (c) => `Bigger text (${c.textScalePercent()}%)`,
    keys: ["Mod+Equal", "Mod+Shift+Equal", "Mod+NumpadAdd"],
    owner: "window",
    keywords: "text size zoom font bigger larger increase scale",
    run: (c) => c.textScaleStep(1),
  },
  {
    id: "text-smaller",
    title: (c) => `Smaller text (${c.textScalePercent()}%)`,
    keys: ["Mod+Minus", "Mod+NumpadSubtract"],
    owner: "window",
    keywords: "text size zoom font smaller decrease shrink scale",
    run: (c) => c.textScaleStep(-1),
  },
  {
    id: "text-reset",
    title: (c) => `Reset text size to 100% (${c.textScaleScope()})`,
    keys: ["Mod+Digit0"],
    owner: "window",
    keywords: "text size zoom font reset default 100 scale",
    run: (c) => c.textScaleReset(),
  },
  { id: "margin-wider", title: () => "Wider side panel", hint: "Layout", keywords: "margin panel resize grow", owner: "none", run: (c) => c.widerMargin() },
  { id: "margin-narrower", title: () => "Narrower side panel", hint: "Layout", keywords: "margin panel resize shrink", owner: "none", run: (c) => c.narrowerMargin() },
  // One row instead of the old per-format trio: format and journal style are
  // now picked in the dialog, so a palette row per format would multiply out.
  { id: "export", title: () => "Export…", hint: "Export", keywords: "download print pdf word docx html journal style nature", owner: "window", keys: ["Alt+KeyE"], run: (c) => c.openExportDialog() },
];

/** Palette entries generated from the table (dynamic rows appended by PaperMode). */
export function paletteFromTable(ctx: PaperCmdCtx): {
  id: string;
  title: string;
  hint?: string;
  keywords?: string;
  run: () => void;
}[] {
  return PAPER_COMMANDS.filter((r) => r.palette !== false).map((r) => ({
    id: r.id,
    title: r.title(ctx),
    hint: r.hint ?? (r.owner === "window" && r.keys?.length ? r.keys.map(chordHint).join(" · ") : undefined),
    keywords: r.keywords,
    run: () => r.run(ctx),
  }));
}

/** Table-driven window dispatcher. Returns true when a chord fired. `only` narrows it to the
 *  commands that still mean something (an artifact is showing in place of the document). */
export function dispatchWindowKey(e: KeyboardEvent, ctx: PaperCmdCtx, only?: ReadonlySet<string>): boolean {
  for (const row of PAPER_COMMANDS) {
    if (row.owner !== "window" || !row.keys || (only && !only.has(row.id))) continue;
    for (const chord of row.keys) {
      if (matchesChord(e, chord)) {
        e.preventDefault();
        row.run(ctx);
        return true;
      }
    }
  }
  return false;
}
