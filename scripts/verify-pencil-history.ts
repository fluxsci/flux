// Pencil appends share the Figure undo stack with ordinary snapshot edits.
import "./lib/cssStub.mjs";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { DEFAULT_PENCIL_STYLE, pencilNodes } from "../src/lib/interact/pencil";
import type { PathElement } from "../src/lib/types";

await import("../src/lib/editorCore");
const s = await import("../src/lib/store");
const style = { ...DEFAULT_PENCIL_STYLE, dashed: true };
const nodes = pencilNodes([{ x: 3, y: 8 }, { x: 18, y: 16 }], 1);
function seed(ballast = "") {
  s.loadProject({
    version: 2, name: "History", canvases: [{ id: "c", name: "Canvas" }], assets: [], palette: [],
    figures: [{ ...s.blankFigure("c"), id: "a" }, { ...s.blankFigure("c", "Figure 2"), id: "b", nickname: ballast }],
  }, null);
}
const figures = () => get(s.project).figures;
const strokes = () => figures()[0].elements as PathElement[];
function draw(id = "a") {
  const added = s.commitPencil(id, nodes, style);
  assert.ok(added);
  return added;
}

seed();
const states = [structuredClone(figures())];
const first = draw();
states.push(structuredClone(figures()));
s.commit(p => { (p.figures[0].elements[0] as PathElement).strokeWidth = 11; });
states.push(structuredClone(figures()));
draw("b");
states.push(structuredClone(figures()));
for (let i = 2; i >= 0; i--) {
  s.undo();
  assert.deepEqual(figures(), states[i], `mixed undo to step ${i}`);
}

// The cancelled preview must restore both kinds of redo, including byte totals.
s.dirty.set(false);
const pending = s.historyStats();
const token = s.beginGesture();
s.mutate(p => { p.figures[0].width += 35; });
assert.ok(s.rollbackGesture(token));
assert.deepEqual(s.historyStats(), pending);
assert.equal(get(s.dirty), false);
assert.deepEqual(figures(), states[0]);
for (const state of states.slice(1)) {
  s.redo();
  assert.deepEqual(figures(), state, "redo after cancellation");
}
s.undo();
s.undo();
assert.equal(s.commitPencil("a", [], style), null);
assert.equal(s.historyStats().future, 2, "empty stroke preserves redo");
const branch = draw();
s.redo();
assert.deepEqual(strokes().map(el => el.id), [first, branch]);
assert.equal(figures()[1].elements.length, 0);
assert.equal(s.historyStats().futureBytes, 0);
assert.deepEqual(get(s.historyAvailability), { undo: true, redo: false });

// Neither the original live path nor a restored copy may alias the delta.
const original = structuredClone(strokes()[1]);
for (let i = 0; i < 2; i++) {
  strokes()[1].dash![0] = 99;
  s.undo();
  s.redo();
  assert.deepEqual(strokes()[1], original);
}

// Project snapshots would hit the byte cap well before the entry cap.
const { budget, maxEntries } = s.historyStats();
const ballast = 2 * 1024 * 1024;
seed("x".repeat(ballast));
const ids = Array.from({ length: maxEntries + 2 }, () => draw());
const full = s.historyStats();
assert.equal(full.past, maxEntries);
assert.ok(full.pastBytes > 0 && full.pastBytes < ballast && full.pastBytes <= budget);
for (let i = 0; i < maxEntries; i++) s.undo();
assert.deepEqual(strokes().map(el => el.id), ids.slice(0, 2), "oldest two entries evicted");
assert.equal(s.historyStats().pastBytes, 0);
assert.equal(s.historyStats().futureBytes, full.pastBytes);
for (let i = 0; i < maxEntries; i++) s.redo();
assert.deepEqual(strokes().map(el => el.id), ids);
assert.deepEqual(s.historyStats(), full);
console.log(`PENCIL HISTORY: PASS (mixed edits, cancel, branch, isolation, ${full.past} entries in ${full.pastBytes} bytes)`);
