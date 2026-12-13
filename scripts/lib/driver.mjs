// Reusable headless-Chrome driver for Flux's Live Visual Verification Protocol
// (notes/Flux_Improvement_Plan.md §1). Surface A = in-browser dev server (no Electron).
//
// Usage from a scenario script (run from repo root so node_modules resolves):
//   import { launch, gotoApp, clickNew, shot, errors, dispatchEditor } from "./lib/driver.mjs";
//   const { browser, page } = await launch();
//   await gotoApp(page);            // navigate + settle
//   await clickNew(page);           // enter in-memory demo workspace
//   await shot(page, "02-editor");  // screenshot -> OUT/02-editor.png
//   console.log(JSON.stringify({ errs: errors(page) }, null, 2));
//   await browser.close();
//
// Screenshot dir defaults to test-results/out in the repo (created on demand);
// override with FLUX_OUT (e.g. a session scratchpad).

import { existsSync, mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { recordBrowserRuntime } from './runtimeEvidence.mjs';

// FLUX_CHROME wins everywhere. The fallback is the CI path on Linux; on
// Windows there is no such path, so every ui gate died at launch unless the
// developer knew to set the variable — probe the standard install locations
// instead (2026-09-22). macOS gets its bundle path for the same reason.
function defaultChrome() {
  const candidates =
    process.platform === "win32"
      ? [
          `${process.env.PROGRAMFILES ?? "C:\\Program Files"}\\Google\\Chrome\\Application\\chrome.exe`,
          `${process.env["PROGRAMFILES(X86)"] ?? "C:\\Program Files (x86)"}\\Google\\Chrome\\Application\\chrome.exe`,
          `${process.env.LOCALAPPDATA ?? ""}\\Google\\Chrome\\Application\\chrome.exe`,
          `${process.env.PROGRAMFILES ?? "C:\\Program Files"}\\Microsoft\\Edge\\Application\\msedge.exe`,
        ]
      : process.platform === "darwin"
        ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"]
        : ["/usr/bin/google-chrome"];
  for (const candidate of candidates) if (candidate && existsSync(candidate)) return candidate;
  return candidates[0];
}
export const CHROME = process.env.FLUX_CHROME || defaultChrome();
export const APP_URL = process.env.FLUX_URL || "http://127.0.0.1:1420/";
export const OUT = process.env.FLUX_OUT || "test-results/out";
try {
  mkdirSync(OUT, { recursive: true });
} catch {}

const _errs = new WeakMap();

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function configuredUrl(requested) {
  if (!process.env.FLUX_URL) return requested;
  try {
    const legacy = new URL(requested);
    if (legacy.origin !== "http://127.0.0.1:1420") return requested;
    const configured = new URL(APP_URL);
    configured.pathname = legacy.pathname;
    configured.search = legacy.search;
    configured.hash = legacy.hash;
    return configured.href;
  } catch {
    return requested;
  }
}

// WS-7.3: condition-based waits — preferred over sleep() for anything that has
// an observable condition. See scripts/lib/wait.mjs for the conversion recipe.
export { waitFor, waitForSelector, waitForGone, waitForText, waitForFrame } from "./wait.mjs";

export async function launch({ width = 1440, height = 900 } = {}) {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    // Use the real display clock for compositor/performance investigations.
    // Functional CI remains headless unless explicitly requested.
    headless: process.env.FLUX_HEADFUL === "1" ? false : "new",
    // Chrome 159 stopped falling back to SwiftShader on its own: without a GPU (headless, CI
    // runners) WebGL2 is simply absent, and every model3d/fluximg gate fails. The flag only
    // permits the software fallback; a real GPU is still used when Chrome has one.
    args: ["--no-sandbox", "--enable-unsafe-swiftshader", `--window-size=${width},${height}`, "--force-device-scale-factor=1"],
    defaultViewport: { width, height },
  });
  // Windows holds a just-closed Chromium's Crashpad metrics file open for a
  // moment, so puppeteer's own temp-profile cleanup can throw EBUSY out of
  // close() — after a gate has already done its work. Losing the scratch
  // profile is not a result; the OS reclaims it.
  if (process.platform === "win32") {
    const close = browser.close.bind(browser);
    browser.close = async () => {
      try { await close(); } catch (error) {
        if (!/EBUSY|EPERM|ENOTEMPTY/.test(String(error?.code ?? error?.message))) throw error;
        console.warn(`driver: Chrome temp profile left behind (${error.code ?? "cleanup"})`);
      }
    };
  }
  const page = await browser.newPage();
  const errs = [];
  _errs.set(page, errs);
  page.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));
  await recordBrowserRuntime(page,{label:'browser-launch'});
  return { browser, page };
}

export function errors(page) {
  return _errs.get(page) || [];
}

// Errors that matter for a feature gate. The old "tolerated 404" filter is
// GONE (WS-10(5)): it was the auto-requested /favicon.ico, now satisfied by a
// data: icon link in index.html — gates run against a genuinely clean console.
export function realErrors(page) {
  return errors(page);
}

// Navigate to the app and let intro animations settle. Retries while the dev
// server is still warming up.
export async function gotoApp(page, { settle = 1200, url = APP_URL } = {}) {
  url = configuredUrl(url);
  let lastErr;
  for (let i = 0; i < 30; i++) {
    try {
      await page.goto(url, { waitUntil: "networkidle0", timeout: 8000 });
      await sleep(settle);
      await recordBrowserRuntime(page,{label:'application'});
      return;
    } catch (e) {
      lastErr = e;
      await sleep(500);
    }
  }
  throw lastErr;
}

// Click the Home "New" button -> enters the in-memory demo workspace.
export async function clickNew(page, { settle = 1500 } = {}) {
  const clicked = await page.evaluate(() => {
    const el = [...document.querySelectorAll("button,a,[role=button]")].find((e) =>
      /^\s*new\b/i.test(e.textContent || "")
    );
    if (el) {
      el.click();
      return true;
    }
    return false;
  });
  await sleep(settle);
  return clicked;
}

// Click a title-bar mode button by its aria-label ("Figure" | "Paper" | "Slide").
export async function clickMode(page, label, { settle = 900 } = {}) {
  const ok = await page.evaluate((lbl) => {
    const b = [...document.querySelectorAll("button[aria-label]")].find(
      (e) => e.getAttribute("aria-label") === lbl
    );
    if (b) {
      b.click();
      return true;
    }
    return false;
  }, label);
  await sleep(settle);
  return ok;
}

// Send a single key to the focused window (for app-level hotkeys like F).
export async function pressKey(page, key) {
  await page.keyboard.press(key);
  await sleep(250);
}

export async function shot(page, name) {
  const path = `${OUT}/${name}.png`;
  await page.screenshot({ path });
  return path;
}

// Run a function in the page against the live CodeMirror view (window.__fluxView).
// `fn` receives (view, arg) inside the page.
export async function dispatchEditor(page, fn, arg) {
  return page.evaluate(
    (src, a) => {
      const v = window.__fluxView;
      if (!v) throw new Error("window.__fluxView not present");
      // eslint-disable-next-line no-new-func
      return new Function("view", "arg", `(${src})(view, arg)`)(v, a);
    },
    fn.toString(),
    arg
  );
}

// Replace the whole editor doc.
export async function setDoc(page, text) {
  return dispatchEditor(
    page,
    (view, t) => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: t } }),
    text
  );
}

// Profile a hot path: run `action()` while tracing, return frame stats.
// `action` is a node-side async fn receiving the page.
export async function profile(page, action, { name = "trace" } = {}) {
  const tracePath = `${OUT}/${name}.json`;
  await page.tracing.start({ path: tracePath, screenshots: false, categories: ["devtools.timeline"] });
  await action(page);
  await page.tracing.stop();
  return tracePath;
}

// Flux's video clips are H.264/AAC MP4 (electron/videoMedia.cjs prepares them
// that way, and Electron ships the codecs), so any gate that DECODES one needs a
// browser built with proprietary codecs. A chromium-browser-snapshots build —
// which `browser-actions/setup-chrome@v1` installs for `chrome-version: latest`
// — is compiled with ffmpeg_branding=Chromium and simply has no H.264 decoder:
// the media never reaches readyState 2 and the gate hangs until its timeout with
// nothing to say. Call this first and fail fast with the real reason instead.
export async function assertH264(page, what = "this gate") {
  const can = await page.evaluate(() => {
    const v = document.createElement("video");
    return v.canPlayType('video/mp4; codecs="avc1.42E01E"') !== "";
  });
  if (!can) {
    const ua = await page.evaluate(() => navigator.userAgent);
    throw new Error(
      `${what} decodes an H.264/AAC MP4, but this browser has no H.264 decoder ` +
        `(${ua}). Chromium SNAPSHOT builds omit proprietary codecs — point FLUX_CHROME at a ` +
        `Google Chrome or Chrome-for-Testing build (CI: browser-actions/setup-chrome with ` +
        `chrome-version: stable).`,
    );
  }
}

/** Open the full plot gallery (the dialog) the way a user does: the toolbar's Gallery (Figure)
 *  / Plots & videos (Slide) button. (Since 2026-10-22 Alt+G shows the left rail's Plots view in
 *  both modes; Shift+Alt+G still opens the gallery pinned.) */
export async function openGalleryDialog(page) {
  await page.click("[data-open-gallery]");
  await page.waitForSelector(".importer");
}
