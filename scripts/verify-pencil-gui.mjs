// Real pointer capture, keyboard ownership and incremental Pencil drawing.
import assert from "node:assert/strict";
import { launch, gotoApp, clickMode, realErrors, APP_URL } from "./lib/driver.mjs";
import { installDenseProject } from "./lib/lazyFixture.mjs";

const { browser, page } = await launch();
try {
  await gotoApp(page, { url: APP_URL + "?fixture=demo" });
  await clickMode(page, "Figure");
  await page.waitForSelector(".canvas-host [data-editor-element-id]");
  const frame = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const state = () => page.evaluate(() => {
    const { fig: s, get, perf } = window.__flux;
    const f = get(s.project).figures[0];
    return { count: f.elements.length, last: f.elements.at(-1), tool: get(s.activeTool), view: get(s.viewport),
      selection: [...get(s.selection)], edits: s.editGen.edits, history: s.historyStats().past,
      scene: [perf.slotChecks, perf.elementRenders, perf.visRecomputes, perf.effRecomputes, perf.rowsRecomputes],
      menu: !!document.querySelector(".pencil-menu"), preview: !!document.querySelector(".pencil-preview") };
  });
  const key = k => page.keyboard.press(k);
  const chord = async (mod, k) => { await page.keyboard.down(mod); await key(k); await page.keyboard.up(mod); };
  const tool = async expected => assert.equal((await state()).tool, expected);
  const cursor = (x, y) => page.evaluate((x, y) => getComputedStyle(document.elementFromPoint(x, y)).cursor, x, y);
  const setSlider = (name, value) => page.$eval('.pencil-menu input[aria-label="' + name + '"]', (el, v) => {
    el.value = String(v); el.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
  // The demo contains two filled rectangles with text above. Use their
  // actual position: zoom and toolbar layout need not be hard-coded.
  await frame();
  const paper = await page.$eval(".canvas-host .figure-bg", el => el.getBoundingClientRect().toJSON());
  const x = Math.round(paper.x + 60), y = Math.round(paper.y + 70);
  const initial = await state();
  assert.equal(initial.preview, false);
  await page.mouse.move(x, y);
  const arrow = await cursor(x, y);
  assert.match(arrow, /default$/);
  await chord("Shift", "p");
  await tool("pencil");
  assert.equal((await state()).preview, true);
  assert.match(await cursor(x, y), /4385be.*11 11, crosshair$/);
  await page.mouse.move(paper.right - 4, paper.top + 4);
  assert.match(await cursor(paper.right - 4, paper.top + 4), /540053/);
  await page.mouse.move(x, y);
  await key("f");
  const menu = await page.$eval(".pencil-menu", el => el.getBoundingClientRect().toJSON());
  assert.ok(menu.left > x && menu.left < x + 40, "F opens next to the tip");
  assert.equal(await page.$$eval(".pencil-menu .grid .ink", a => a.length), 30);
  await key("g");
  assert.ok(await page.$('.pencil-menu.full [data-color="green-850"]'));
  await key("g");
  await page.click('.pencil-menu [data-color="blue-200"]');
  await setSlider("Width", 5);
  await setSlider("Opacity", 40);
  await page.click('.pencil-menu [aria-label="Dashed"]');
  assert.equal((await state()).edits, initial.edits);
  console.log("Pencil, automatic crosshair and both palette sizes OK");

  // The press dismissing the menu must also draw over the object.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await frame();
  const before = await state();
  assert.equal(before.menu, false);
  await page.mouse.move(x + 95, y + 25, { steps: 12 });
  await page.mouse.move(x + 180, y - 15, { steps: 12 });
  const mid = await state();
  assert.deepEqual(mid.scene, before.scene, "no scene work during moves");
  assert.equal(mid.edits, initial.edits);
  assert.equal(mid.count, initial.count);
  assert.ok(await page.$eval(".pencil-preview", c => {
    const pixels = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    return pixels.some((v, i) => i % 4 === 3 && v);
  }), "preview has ink before release");
  await page.mouse.up();
  await frame();
  const one = await state();
  assert.equal(one.tool, "pencil");
  assert.equal(one.count, initial.count + 1);
  assert.equal(one.history, initial.history + 1);
  assert.equal(one.edits, initial.edits + 1);
  assert.deepEqual(one.selection, []);
  const el = one.last;
  assert.deepEqual([el.type, el.stroke, el.strokeWidth, el.strokeOpacity, el.cap, el.dash, el.nodes],
    ["path", "#92bfdb", 5, 0.4, "round", [12.5, 10], undefined]);
  assert.ok(Math.abs(el.x - (x - paper.x) / one.view.zoom) < 1, "local path coordinates");
  assert.ok(await page.$('[data-editor-element-id="' + el.id + '"] path'));
  await page.mouse.click(x + 13, y + 38);
  assert.equal((await state()).last.d, "M 0 0 L 0 0");
  await chord("Control", "z");
  assert.deepEqual((await state()).last, el);
  await chord("Control", "y");
  assert.equal((await state()).count, one.count + 1);
  console.log("Live overlay, one edit per lift, dots and undo/redo OK");

  await key("f"); await key("d");
  await page.keyboard.down("e");
  await tool("select");
  assert.equal((await state()).menu, false);
  assert.equal(await cursor(x, y), arrow);
  await page.mouse.move(x + 13, y + 38);
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 43, { steps: 4 });
  await page.keyboard.up("e"); // finish the current drag before returning
  await tool("select");
  await page.mouse.up();
  await frame();
  await tool("pencil");
  assert.equal((await state()).count, one.count + 1);
  assert.ok(Math.abs((await state()).last.x - (x + 30 - paper.x) / one.view.zoom) < 1);
  await page.keyboard.down("e"); await tool("select");
  await page.keyboard.up("e"); await tool("pencil");
  await page.mouse.move(x + 12, y);
  await page.mouse.down(); await page.mouse.move(x + 25, y + 20);
  await key("Escape"); await page.mouse.up();
  await tool("pencil");
  assert.equal((await state()).count, one.count + 1);
  await page.keyboard.down("Space");
  await page.mouse.down(); await page.mouse.move(x + 38, y + 25); await page.mouse.up();
  await page.keyboard.up("Space");
  await tool("pencil");
  assert.notEqual((await state()).view.panX, one.view.panX);
  assert.equal((await state()).count, one.count + 1);
  console.log("Temporary Select, mid-drag release, cancel and pan OK");

  const client = await page.createCDPSession();
  const pen = (type, dx, dy, force) => client.send("Input.dispatchMouseEvent", {
    type, x: x + dx, y: y + dy, button: type === "mouseMoved" && !force ? "none" : "left", buttons: force ? 1 : 0,
    clickCount: type === "mouseMoved" ? 0 : 1, pointerType: "pen", force,
  });
  await pen("mouseMoved", 45, -40, 0);
  const penHover = await cursor(x + 45, y - 40);
  assert.match(penHover, /11 11, crosshair$/, "pen hover takes over from the mouse");
  await pen("mousePressed", 45, -40, 0.3);
  await pen("mouseMoved", 95, 10, 0.7);
  // Check the actual cursor hit surface. Capture can route the events to
  // a different element while the platform selects the cursor under the tip.
  const contact = await cursor(x + 95, y + 10);
  assert.match(contact, /11 11, crosshair$/, "contact over artwork keeps the crosshair");
  assert.notEqual(contact, penHover, "the arms contract during contact");
  await pen("mouseReleased", 150, 45, 0);
  await frame();
  assert.equal(await page.$eval(".pencil-preview", c => getComputedStyle(c).pointerEvents), "none");
  await pen("mouseMoved", 148, 5, 0);
  assert.match(await cursor(x + 148, y + 5), /11 11, crosshair$/, "hover after lift");
  await page.mouse.move(x + 170, y + 23);
  assert.match(await cursor(x + 170, y + 23), /11 11, crosshair$/, "mouse handoff");
  assert.equal((await state()).count, one.count + 2);
  const penId = (await state()).last.id;
  await tool("pencil");
  await key("Escape"); await tool("select");
  assert.equal((await state()).preview, false);
  // Hit an interior point, clear of the resize handles on the second press.
  await page.mouse.move(x + 95, y + 10);
  for (const clickCount of [1, 2]) {
    await page.mouse.down({ clickCount }); await page.mouse.up({ clickCount });
  }
  assert.equal(await page.evaluate(() => window.__flux.get(window.__flux.fig.nodeEditId)), penId,
    "double click on a saved stroke enters the normal path editor");
  await key("Escape");
  await key("p"); await tool("pen");
  await page.click('button[title^="Pencil ("]');
  await tool("pencil");
  await key("Space");
  assert.equal((await state()).menu, false, "Space never activates the focused Pencil button");
  await key("v"); await tool("select");
  console.log("Pen pointer, exits, original Pen shortcut and toolbar OK");

  // The cost of moving the tip must stay independent of earlier strokes.
  // Count invalidations, not wall time on a particular CI machine.
  await page.evaluate(() => {
    const { fig: s } = window.__flux;
    s.commit(p => {
      const f = p.figures[0], stroke = f.elements.at(-1);
      for (let i = 0; i < 1000; i++) f.elements.push({
        ...structuredClone(stroke), id: "ink-" + i, x: 5 + i % 40 * 10, y: 6 + Math.floor(i / 40) * 8,
      });
    });
    s.resetHistory();
  });
  await frame();
  await chord("Shift", "p");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await frame();
  const large = await state();
  await page.mouse.move(x + 100, y + 12, { steps: 15 });
  assert.deepEqual((await state()).scene, large.scene, "1,000 mounted paths stay asleep while drawing");
  await page.mouse.up();
  await frame();
  const larger = await state();
  assert.equal(larger.count, large.count + 1);
  assert.equal(larger.scene[1], large.scene[1] + 1, "only the new path renders");
  assert.equal(larger.history, 1);
  await key("v");
  console.log("Incremental rendering after 1,000 prior paths OK");

  // SVG fill="none" has no painted interior. The transparent paper must
  // still receive the first stroke, even when nothing else is on it.
  await page.evaluate(() => window.__flux.fig.commit(p => {
    Object.assign(p.figures[0], { elements: [], background: "none" });
  }));
  await chord("Shift", "p");
  await frame();
  await page.mouse.move(x, y);
  assert.match(await cursor(x, y), /ff7ce5/);
  await page.mouse.click(x, y);
  assert.equal((await state()).count, 1);
  await key("v");

  // A second, inactive figure with a dense plot is also a writing surface.
  const fx = await installDenseProject(page, { layout: "grid", figures: 2, plotsPerFigure: 1, nodesPerPlot: 6000 });
  await page.evaluate(async root => {
    const { bridge, fig: s } = window.__flux;
    await bridge.loadFigInto(root, "Pencil");
    s.viewport.set({ panX: 25, panY: 50, zoom: 0.7 });
  }, fx.root);
  const plot = '[data-editor-element-id="lazyel-2-1"]';
  // Wait for the real atlas handoff. The initially live SVG is deliberately
  // retired once its raster is available and remounted on activation.
  await page.waitForSelector('[data-annotation-figure="lazyfig-2"][data-atlas-mode="raster"]');
  await frame();
  const rect = await page.$eval('[data-annotation-figure="lazyfig-2"] .figure-bg', e => e.getBoundingClientRect().toJSON());
  const px = Math.round(rect.x + 80), py = Math.round(rect.y + 80);
  const original = await page.evaluate(() => window.__flux.figures()[1].elements[0]);
  await page.mouse.move(px, py);
  await chord("Shift", "p");
  assert.match(await cursor(px, py), /crosshair$/);
  await page.mouse.down();
  await page.mouse.move(px + 180, py + 50, { steps: 8 });
  await page.mouse.up();
  await frame();
  await page.waitForFunction(sel => document.querySelectorAll(sel + " svg *").length > 5000, {}, plot);
  assert.deepEqual(await page.evaluate(() => window.__flux.figures()[1].elements[0]), original, "plot unchanged");
  assert.deepEqual(await page.evaluate(() => {
    const { fig: s, get, figures } = window.__flux;
    return [get(s.activeFigureId), ...figures().map(f => f.elements.map(e => e.type)), get(s.partSelection)];
  }), [fx.figIds[1], ["plot"], ["plot", "path"], null]);
  const clean = await page.$eval(plot, e => e.innerHTML);
  await page.mouse.move(px, py + 60);
  assert.match(await cursor(px, py + 60), /crosshair$/);
  await page.mouse.click(px, py + 60);
  assert.equal(await page.$eval(plot, e => e.innerHTML), clean, "live plot SVG unchanged");
  assert.equal(await page.evaluate(() => window.__flux.figures()[1].elements.length), 3);
  assert.deepEqual(realErrors(page), []);
  console.log("Dense plot on a second figure receives its stroke without changing the plot OK");
} finally {
  await browser.close();
}
