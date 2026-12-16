// The Flux Artifact Standard for agents: start a page built to the standard, check one, and list a project's
// artifacts. The standard itself is resources/flux-context/ARTIFACTS.md (what an agent reads)
// and docs/agents/artifact-standard.qmd (the same, for people); the kit and the template are
// resources/flux-artifact/, carried here as an embedded module (electron/artifactKit.gen.cjs).
//
// The check LOADS the page: in a headless Chrome over a local server that serves the folder
// under the same policy Flux does (no network), then asks the page's own kit what is wrong
// (fluxArtifact.selfcheck). It talks to Chrome over a pipe (no port, no dependency) and never opens
// a window.
import * as fs from "node:fs/promises";
import * as fss from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import kitModule from "../electron/artifactKit.gen.cjs";
import contextDocs from "../electron/fluxContextDocs.gen.cjs";
import { ARTIFACT_LIMITS, PROJECT_ARTIFACT_DIR, artifactCsp, artifactMime, artifactNameTitle, artifactRequestRel, classifyArtifactFolder, htmlTitle } from "../electron/artifactRules.js";
import { getPreferences } from "./fluxlib";
import { ValidationError } from "./errors";

const { ARTIFACT_KIT_VERSION, ARTIFACT_KIT_HASH, ARTIFACT_KIT_FILES } = kitModule as { ARTIFACT_KIT_VERSION: string; ARTIFACT_KIT_HASH: string; ARTIFACT_KIT_FILES: Record<string, string> };
export { ARTIFACT_KIT_VERSION, ARTIFACT_KIT_HASH };

const KIT_FILES = Object.keys(ARTIFACT_KIT_FILES).filter((n) => n.startsWith("kit/")).map((n) => n.slice(4));
const TEMPLATE_FILES = Object.keys(ARTIFACT_KIT_FILES).filter((n) => n.startsWith("template/")).map((n) => n.slice(9));
const exists = (p: string) => fs.access(p).then(() => true, () => false);

/** The standard, as an agent reads it: the stock ARTIFACTS.md, its command placeholder filled. */
export function artifactStandard(cli = "flux"): string {
  const body = contextDocs.FLUX_CONTEXT_FILES["ARTIFACTS.md"];
  if (!body) throw new Error("This build of Flux does not carry ARTIFACTS.md");
  return body.replaceAll('"{{FLUX_CLI}}"', cli).replaceAll("{{FLUX_CLI}}", cli);
}

// ---- artifact-new ---------------------------------------------------------------------------
export interface ArtifactNewResult { dir: string; kit: string; wrote: string[]; updated: boolean; plotly: string | null }
/** The template's text for one file, with its two blanks filled. */
export function templateFile(name: string, title: string, date: string): string {
  const body = ARTIFACT_KIT_FILES[`template/${name}`];
  if (body === undefined) throw new Error(`The Flux Artifact Standard's template has no file ${name}`);
  const safe = name.endsWith(".html") ? title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") : title;
  return body.replaceAll("{{TITLE}}", safe).replaceAll("{{DATE}}", date);
}
/**
 * Start a page built to the standard in `dir` (a new or empty folder): the template (a small worked example
 * to replace) and the kit. With `update`, only the kit's files are replaced, in a page that
 * already exists. `plotly`: a plotly.min.js to copy in beside the page ("" = look for one in a
 * sibling artifact).
 */
export async function artifactNew(dir: string, opts: { title?: string; update?: boolean; force?: boolean; plotly?: string; date?: string } = {}): Promise<ArtifactNewResult> {
  dir = path.resolve(dir);
  const wrote: string[] = [];
  if (opts.update) {
    if (!(await exists(path.join(dir, "index.html")))) throw new ValidationError(`${dir} has no index.html: there is no page here to update. Without --update, artifact-new starts one.`);
    for (const name of KIT_FILES) { await fs.writeFile(path.join(dir, name), ARTIFACT_KIT_FILES[`kit/${name}`]); wrote.push(name); }
    return { dir, kit: ARTIFACT_KIT_VERSION, wrote, updated: true, plotly: null };
  }
  const present = await fs.readdir(dir).catch(() => [] as string[]);
  const clash = [...TEMPLATE_FILES, ...KIT_FILES].filter((n) => present.includes(n));
  if (clash.length && !opts.force) throw new ValidationError(`${dir} already has ${clash.join(", ")}. Choose a new folder, pass --update to replace only the kit, or --force to overwrite.`);
  await fs.mkdir(dir, { recursive: true });
  const title = (opts.title ?? "").trim() || artifactNameTitle(path.basename(dir));
  const date = opts.date ?? new Date().toISOString().slice(0, 10);
  for (const name of TEMPLATE_FILES) { await fs.writeFile(path.join(dir, name), templateFile(name, title, date)); wrote.push(name); }
  for (const name of KIT_FILES) { await fs.writeFile(path.join(dir, name), ARTIFACT_KIT_FILES[`kit/${name}`]); wrote.push(name); }
  let plotly: string | null = null;
  if (opts.plotly !== undefined) {
    let from = opts.plotly && opts.plotly !== "true" ? path.resolve(opts.plotly) : "";
    if (!from) {
      // Artifacts that sit side by side usually share one Plotly build: take a neighbour's.
      for (const sibling of await fs.readdir(path.dirname(dir)).catch(() => [] as string[])) {
        const candidate = path.join(path.dirname(dir), sibling, "plotly.min.js");
        if (sibling !== path.basename(dir) && (await exists(candidate))) { from = candidate; break; }
      }
    }
    if (!from || !(await exists(from))) throw new ValidationError(opts.plotly && opts.plotly !== "true" ? `No file at ${from}` : "No plotly.min.js was found in a neighbouring artifact. Pass its path: --plotly /path/to/plotly.min.js");
    await fs.copyFile(from, path.join(dir, "plotly.min.js"));
    const index = path.join(dir, "index.html");
    await fs.writeFile(index, (await fs.readFile(index, "utf8")).replace('<script src="flux-artifact.js"></script>', '<script src="plotly.min.js"></script>\n<script src="flux-artifact.js"></script>'));
    wrote.push("plotly.min.js");
    plotly = from;
  }
  return { dir, kit: ARTIFACT_KIT_VERSION, wrote, updated: false, plotly };
}

// ---- artifacts (list) -----------------------------------------------------------------------
export interface ListedArtifact { title: string; path: string; ref: string; pages: string[]; modified: string; standard: boolean; folder: "project" | "linked" }
export interface ArtifactListing { projectDir: string; linkedDir: string | null; artifacts: ListedArtifact[] }
async function walkArtifacts(rootDir: string, folder: "project" | "linked", projectRoot: string, out: ListedArtifact[]): Promise<void> {
  let dirs = 0;
  const visit = async (dir: string, depth: number): Promise<void> => {
    if (depth > ARTIFACT_LIMITS.depth || ++dirs > ARTIFACT_LIMITS.dirs || out.length >= ARTIFACT_LIMITS.artifacts) return;
    let entries: fss.Dirent[];
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    const kind = classifyArtifactFolder(entries.map((e) => ({ name: e.name, dir: e.isDirectory() })));
    const describe = async (entry: string, pages: string[]) => {
      const file = path.join(dir, entry);
      let head = "", modified = "";
      try {
        const handle = await fs.open(file, "r");
        try { const buf = Buffer.alloc(ARTIFACT_LIMITS.head); head = buf.subarray(0, (await handle.read(buf, 0, buf.length, 0)).bytesRead).toString("utf8"); } finally { await handle.close(); }
        modified = (await fs.stat(file)).mtime.toISOString();
      } catch { /* gone since the listing */ }
      const inProject = file.startsWith(projectRoot + path.sep);
      out.push({
        title: htmlTitle(head) || artifactNameTitle(entry.toLowerCase().startsWith("index.") ? path.basename(dir) : entry), path: file,
        ref: inProject ? path.relative(projectRoot, file).split(path.sep).join("/") : file, pages, modified, standard: /<html[^>]*\sdata-flux-artifact\b/i.test(head), folder,
      });
    };
    if (kind.kind === "artifact") return describe(kind.entry, kind.pages);
    for (const file of kind.files) await describe(file, [file]);
    for (const sub of kind.dirs) await visit(path.join(dir, sub), depth + 1);
  };
  await visit(rootDir, 0);
}
/** A project's artifacts: its own artifacts/ folder and the folder linked to it on this machine. */
export async function listProjectArtifacts(root: string): Promise<ArtifactListing> {
  root = path.resolve(root);
  const prefs = await getPreferences();
  const dirs = prefs.artifactDirs && typeof prefs.artifactDirs === "object" ? prefs.artifactDirs as Record<string, unknown> : {};
  const linked = typeof dirs[root] === "string" && path.isAbsolute(dirs[root] as string) ? path.resolve(dirs[root] as string) : null;
  const projectDir = path.join(root, PROJECT_ARTIFACT_DIR);
  const artifacts: ListedArtifact[] = [];
  await walkArtifacts(projectDir, "project", root, artifacts);
  if (linked) await walkArtifacts(linked, "linked", root, artifacts);
  return { projectDir, linkedDir: linked, artifacts };
}

// ---- artifact-check ---------------------------------------------------------------------------
export interface ArtifactCheck {
  ok: boolean;
  page: string;
  view: string;
  /** Built to the standard (it marks cards). A plain page is only checked for errors. */
  standard: boolean;
  kit: string;
  /** The folder's kit files are the ones this Flux ships. */
  kitCurrent: boolean;
  cards: number;
  sections: number;
  problems: string[];
  warnings: string[];
  /** What the page asked for and the no-network policy refused. */
  blocked: string[];
  shot: string | null;
  /** The page's whole height when the picture shows only its top (a picture is cut at 16000 px); else 0. */
  shotCutOf: number;
  ms: number;
}
/** Chrome or Chromium on this machine. `FLUX_CHROME` (or CHROME_PATH) names one outright. */
export async function findChrome(): Promise<string | null> {
  const named = process.env.FLUX_CHROME || process.env.CHROME_PATH;
  if (named) return (await exists(named)) ? named : null;
  const home = os.homedir();
  const candidates = process.platform === "darwin" ? [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    path.join(home, "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
  ] : process.platform === "win32" ? [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean).flatMap((base) => [
    path.join(base!, "Google/Chrome/Application/chrome.exe"), path.join(base!, "Microsoft/Edge/Application/msedge.exe"), path.join(base!, "Chromium/Application/chrome.exe"),
  ]) : (process.env.PATH ?? "").split(path.delimiter).filter(Boolean).flatMap((dir) => ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome", "microsoft-edge", "brave-browser"].map((n) => path.join(dir, n)));
  for (const c of candidates) if (await exists(c)) return c;
  // Puppeteer's and Playwright's downloads, where an agent's tooling may have put one.
  for (const cache of [path.join(home, ".cache/puppeteer/chrome"), path.join(home, ".cache/ms-playwright")]) {
    for (const version of (await fs.readdir(cache).catch(() => [] as string[])).sort().reverse()) {
      for (const rel of ["chrome-linux64/chrome", "chrome-linux/chrome", "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing", "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing", "chrome-win64/chrome.exe", "chrome-win/chrome.exe"]) {
        const c = path.join(cache, version, rel);
        if (await exists(c)) return c;
      }
    }
  }
  return null;
}

/** The folder, served to one page the way Flux serves it: its own files, and no network. */
async function serveFolder(dir: string): Promise<{ origin: string; close: () => Promise<void> }> {
  const real = await fs.realpath(dir);
  const server = http.createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://check");
      const base = { "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" };
      // Chrome asks every site for its icon; Flux's frame never does, and a page need not have one.
      if (url.pathname === "/favicon.ico") { res.writeHead(204, base); return void res.end(); }
      const rel = artifactRequestRel(url.pathname);
      if (!rel) { res.writeHead(403, base); return void res.end(); }
      try {
        let file = await fs.realpath(path.join(real, ...rel.split("/")));
        if (file !== real && !file.startsWith(real + path.sep)) { res.writeHead(403, base); return void res.end(); }
        let stat = await fs.stat(file);
        if (stat.isDirectory()) { file = path.join(file, "index.html"); stat = await fs.stat(file); }
        const type = artifactMime(file.split(path.sep).join("/"));
        res.writeHead(200, { ...base, "Content-Type": type, "Content-Length": String(stat.size), ...(type.startsWith("text/html") ? { "Content-Security-Policy": artifactCsp() } : {}) });
        if (req.method === "HEAD") return void res.end();
        fss.createReadStream(file).on("error", () => res.destroy()).pipe(res);
      } catch { res.writeHead(404, base); res.end(); }
    })();
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const address = server.address() as { port: number };
  return { origin: `http://127.0.0.1:${address.port}`, close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); }) };
}

/** Chrome's DevTools protocol over a pipe: one message is JSON followed by a NUL. */
class Pipe {
  private id = 0;
  private waits = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
  private listeners: ((method: string, params: Record<string, unknown>, session?: string) => void)[] = [];
  private buffer = "";
  constructor(private proc: ChildProcess) {
    const out = proc.stdio[4] as NodeJS.ReadableStream;
    out.setEncoding("utf8");
    out.on("data", (chunk: string) => {
      this.buffer += chunk;
      let at: number;
      while ((at = this.buffer.indexOf("\0")) >= 0) {
        const raw = this.buffer.slice(0, at);
        this.buffer = this.buffer.slice(at + 1);
        let msg: { id?: number; result?: Record<string, unknown>; error?: { message: string }; method?: string; params?: Record<string, unknown>; sessionId?: string };
        try { msg = JSON.parse(raw); } catch { continue; }
        if (msg.id !== undefined) {
          const wait = this.waits.get(msg.id);
          this.waits.delete(msg.id);
          if (wait) { if (msg.error) wait.reject(new Error(msg.error.message)); else wait.resolve(msg.result ?? {}); }
        } else if (msg.method) for (const fn of this.listeners) fn(msg.method, msg.params ?? {}, msg.sessionId);
      }
    });
    const fail = () => { for (const w of this.waits.values()) w.reject(new Error("Chrome closed before it answered")); this.waits.clear(); };
    proc.once("exit", fail);
    out.once("close", fail);
  }
  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.waits.set(id, { resolve, reject });
      (this.proc.stdio[3] as NodeJS.WritableStream).write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + "\0");
    });
  }
  on(fn: (method: string, params: Record<string, unknown>, session?: string) => void): void { this.listeners.push(fn); }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const SELFCHECK = `(() => { try {
  const loading = !!document.querySelector(".af-loading, #loading");
  const check = window.fluxArtifact && typeof window.fluxArtifact.selfcheck === "function" ? window.fluxArtifact.selfcheck() : null;
  return JSON.stringify({ loading, check, marked: document.querySelectorAll("[data-af-card]").length, ready: document.readyState, title: document.title });
} catch (e) { return JSON.stringify({ loading: false, check: null, marked: 0, ready: "error", title: "", threw: String(e && e.message || e) }); } })()`;

/**
 * Load a page headlessly and say what is wrong with it. `target` is the artifact's folder or one
 * of its .html pages. Options: `view` (an address tail, "?state=asleep#c-gain"), `shot` (a PNG
 * of the page to write; with `card`, of that card only), `timeoutMs`, `width`.
 */
export async function artifactCheck(target: string, opts: { view?: string; shot?: string; card?: string; timeoutMs?: number; width?: number; compact?: boolean } = {}): Promise<ArtifactCheck> {
  const started = Date.now();
  target = path.resolve(target);
  const stat = await fs.stat(target).catch(() => null);
  if (!stat) throw new ValidationError(`Nothing at ${target}`);
  const dir = stat.isDirectory() ? target : path.dirname(target);
  const page = stat.isDirectory() ? "index.html" : path.basename(target);
  if (!(await exists(path.join(dir, page)))) throw new ValidationError(`${dir} has no ${page}`);
  const view = opts.view ?? "";
  if (view && !/^[?#]/.test(view)) throw new ValidationError('--view is an address tail: it starts with "?" or "#"');
  const chrome = await findChrome();
  if (!chrome) throw new ValidationError("artifact-check loads the page in Chrome or Chromium and found neither. Install one, or set FLUX_CHROME to its path.");

  let kitCurrent = true;
  for (const name of KIT_FILES) {
    const have = await fs.readFile(path.join(dir, name), "utf8").catch(() => null);
    if (have !== null && have !== ARTIFACT_KIT_FILES[`kit/${name}`]) kitCurrent = false;
  }
  const server = await serveFolder(dir);
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "flux-artifact-check-"));
  const width = Math.min(2400, Math.max(600, Math.round(opts.width ?? 1500)));
  const proc = spawn(chrome, [
    "--headless=new", "--remote-debugging-pipe", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--disable-background-networking", "--disable-sync", "--mute-audio", "--hide-scrollbars", "--enable-unsafe-swiftshader", `--window-size=${width},1000`,
    ...(process.platform === "linux" ? ["--no-sandbox", "--disable-dev-shm-usage"] : []), "about:blank",
  ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], env: { ...process.env, DISPLAY: "", WAYLAND_DISPLAY: "" } });
  const problems: string[] = [], warnings: string[] = [], blocked: string[] = [];
  const note = (list: string[], line: string) => { if (list.length < 60 && !list.includes(line)) list.push(line); };
  let shot: string | null = null, shotCutOf = 0;
  let result: { check: { ok: boolean; kit: string; cards: number; sections: number; problems: string[]; warnings: string[] } | null; marked: number; title: string } = { check: null, marked: 0, title: "" };
  try {
    const cdp = new Pipe(proc);
    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" }) as { targetId: string };
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true }) as { sessionId: string };
    let loaded = false;
    const pageErrors: string[] = [];
    cdp.on((method, params, session) => {
      if (session !== sessionId) return;
      if (method === "Page.loadEventFired") loaded = true;
      else if (method === "Runtime.exceptionThrown") {
        const d = params.exceptionDetails as { text?: string; exception?: { description?: string }; url?: string; lineNumber?: number } | undefined;
        note(pageErrors, `${(d?.exception?.description ?? d?.text ?? "error").split("\n")[0]}${d?.url ? ` (${d.url.split("/").pop()}:${(d.lineNumber ?? 0) + 1})` : ""}`);
      } else if (method === "Log.entryAdded") {
        const e = params.entry as { level?: string; text?: string; url?: string; source?: string } | undefined;
        if (e?.level !== "error") return;
        if (e.source === "security" || /Content Security Policy/i.test(e.text ?? "")) note(blocked, (e.text ?? "").replace(/\s+/g, " ").slice(0, 220));
        else note(pageErrors, `${(e.text ?? "error").replace(/\s+/g, " ").slice(0, 220)}${e.url ? ` (${e.url.split("/").pop()})` : ""}`);
      } else if (method === "Runtime.consoleAPICalled" && params.type === "error") {
        const args = (params.args as { value?: unknown; description?: string }[] | undefined) ?? [];
        note(pageErrors, `console.error: ${args.map((a) => String(a.value ?? a.description ?? "")).join(" ").replace(/\s+/g, " ").slice(0, 220)}`);
      }
    });
    for (const domain of ["Page", "Runtime", "Log"]) await cdp.send(`${domain}.enable`, {}, sessionId);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: false }, sessionId);
    await cdp.send("Page.navigate", { url: `${server.origin}/${encodeURIComponent(page)}${view}` }, sessionId);
    // A page whose script never returns (an endless loop) never answers: give each question a few
    // seconds, and say so instead of waiting for ever.
    let stuck = false;
    const within = <T>(job: Promise<T>, ms: number): Promise<T> => new Promise((resolve, reject) => {
      const timer = setTimeout(() => { stuck = true; reject(new Error("no answer")); }, ms);
      job.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
    });
    const evaluate = async (expression: string) => ((await within(cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId), 6000)) as { result?: { value?: unknown } }).result?.value;
    // A page fills itself in after it loads: wait until two looks half a second apart agree.
    const deadline = Date.now() + Math.min(180000, Math.max(3000, opts.timeoutMs ?? 30000));
    let last = "", settled = false;
    while (Date.now() < deadline && !stuck) {
      await sleep(500);
      if (!loaded) loaded = (await evaluate(`document.readyState`).catch(() => "")) === "complete";
      if (!loaded) continue;
      const raw = String(await evaluate(SELFCHECK).catch(() => "") ?? "");
      if (!raw) continue;
      const state = JSON.parse(raw) as { loading: boolean; ready: string; threw?: string } & typeof result;
      if (!state.loading && state.ready === "complete" && raw === last) { result = state; settled = true; break; }
      last = raw;
      result = state;
    }
    if (stuck) note(problems, "the page's script never returns: it is in an endless loop (nothing after it runs, and Flux would show a frozen page)");
    else if (!loaded) note(problems, "the page did not finish loading");
    else if (!settled) note(problems, `the page was still changing (or still showing its loading screen) after ${Math.round((Date.now() - started) / 1000)} s`);
    if (opts.compact && !stuck) { await evaluate(`window.fluxArtifact && window.fluxArtifact.compact(true)`).catch(() => {}); await sleep(200); }
    for (const e of pageErrors) note(problems, `script error: ${e}`);
    if (result.check) {
      for (const p of result.check.problems) if (!/^script error: /.test(p) || !pageErrors.some((e) => p.includes(e.split(" (")[0]))) note(problems, p);
      for (const w of result.check.warnings) note(warnings, w);
    } else if (result.marked) note(problems, "the page marks cards (data-af-card) but does not load the kit (flux-artifact.js): nothing can check it, and Flux shows no marks on it");
    if (!kitCurrent) note(warnings, `the kit files in this folder are not the ones this Flux ships (${ARTIFACT_KIT_VERSION}): run \`flux artifact-new --update ${dir}\``);
    if (opts.shot && !stuck) {
      shot = path.resolve(opts.shot);
      let clip: { x: number; y: number; width: number; height: number; scale: number } | undefined;
      if (opts.card) {
        const box = await evaluate(`(() => { const el = document.getElementById(${JSON.stringify(opts.card)}); if (!el) return null; el.scrollIntoView({ block: "start" }); const r = el.getBoundingClientRect(); return JSON.stringify({ x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }); })()`);
        if (!box) note(problems, `--card ${opts.card}: no element with that id`);
        else clip = { ...(JSON.parse(String(box)) as { x: number; y: number; width: number; height: number }), scale: 1 };
        await sleep(150);
      } else {
        const size = JSON.parse(String(await evaluate(`JSON.stringify({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight })`))) as { w: number; h: number };
        clip = { x: 0, y: 0, width: Math.min(size.w, 2400), height: Math.min(size.h, 16000), scale: 1 };
        if (size.h > 16000) shotCutOf = Math.round(size.h);
      }
      if (clip && clip.width > 0 && clip.height > 0) {
        const { data } = await within(cdp.send("Page.captureScreenshot", { format: "png", clip, captureBeyondViewport: true }, sessionId), 20000) as { data: string };
        await fs.mkdir(path.dirname(shot), { recursive: true });
        await fs.writeFile(shot, Buffer.from(data, "base64"));
      } else shot = null;
    }
    await within(cdp.send("Browser.close"), 2000).catch(() => {});
  } finally {
    if (proc.exitCode === null) { proc.kill(); await Promise.race([new Promise((resolve) => proc.once("exit", resolve)), sleep(1500)]); }
    await server.close();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
  return {
    ok: problems.length === 0, page: path.join(dir, page), view, standard: !!result.check && result.check.cards > 0, kit: result.check?.kit ?? "", kitCurrent,
    cards: result.check?.cards ?? result.marked, sections: result.check?.sections ?? 0, problems, warnings, blocked, shot, shotCutOf: shot ? shotCutOf : 0, ms: Date.now() - started,
  };
}
/** The check, as words. */
export function formatArtifactCheck(c: ArtifactCheck): string {
  const lines = [c.ok ? `✓ ${c.page}${c.view}` : `✗ ${c.page}${c.view}`];
  lines.push(c.standard ? `  Built to the Flux Artifact Standard, kit ${c.kit}: ${c.cards} ${c.cards === 1 ? "card" : "cards"} in ${c.sections} ${c.sections === 1 ? "section" : "sections"}` : "  A plain page (no cards of the standard): checked for errors only. `flux artifact-new` starts a page built to the standard.");
  if (c.problems.length) lines.push(`  ${c.problems.length} ${c.problems.length === 1 ? "problem" : "problems"}:`, ...c.problems.map((p) => `    ✗ ${p}`));
  if (c.warnings.length) lines.push(`  ${c.warnings.length} ${c.warnings.length === 1 ? "warning" : "warnings"}:`, ...c.warnings.map((w) => `    ! ${w}`));
  if (c.blocked.length) lines.push("  kept off the network (Flux shows artifacts offline unless the reader allows it):", ...c.blocked.map((b) => `    · ${b}`));
  if (c.shot) lines.push(`  picture: ${c.shot}${c.shotCutOf ? ` (the first 16000 px of ${c.shotCutOf}: for a plot further down use --card <id>; --compact pictures the whole page as results)` : ""}`);
  return lines.join("\n");
}
