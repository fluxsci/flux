// The page's own code: it draws the plots and tells the kit what the controls and the units are.
// The prose (titles, results, notes) is not here: it is in notes.js, one place for every word.
//
// The plots below are small hand-drawn SVGs so the example needs nothing else. A real page will
// usually draw with Plotly: load plotly.min.js before this file and use fluxArtifact.plotly.plot(),
// which gives the house theme; fluxArtifact.plotly.markPoints / markRows draw the selection.
(function () {
  "use strict";
  var af = window.fluxArtifact, D = window.DATA, NS = "http://www.w3.org/2000/svg";
  var C = { data: af.plotly.token("data"), comp: af.plotly.token("comp"), nul: af.plotly.token("null"), ink: af.plotly.token("ink-3"), hair: af.plotly.token("hair-2"), sel: af.plotly.token("comp") };

  // ---- numbers the plots share ------------------------------------------------------------
  var post = D.time.map(function (t, k) { return t >= 1 && t <= 14 ? k : -1; }).filter(function (k) { return k >= 0; });
  function peak(trace) { var m = -Infinity; post.forEach(function (k) { if (trace[k] > m) m = trace[k]; }); return m; }
  function mean(rows) { return D.time.map(function (_, k) { var s = 0; rows.forEach(function (r) { s += r[k]; }); return s / rows.length; }); }
  function sem(rows, m) { return D.time.map(function (_, k) { var s = 0; rows.forEach(function (r) { s += (r[k] - m[k]) * (r[k] - m[k]); }); return Math.sqrt(s / (rows.length - 1) / rows.length); }); }
  var shamPeaks = D.units.map(function (u) { return peak(u.sham); });
  var shamMean = shamPeaks.reduce(function (a, b) { return a + b; }, 0) / shamPeaks.length;
  var shamSd = Math.sqrt(shamPeaks.reduce(function (a, b) { return a + (b - shamMean) * (b - shamMean); }, 0) / (shamPeaks.length - 1));
  var threshold = shamMean + 3 * shamSd;
  D.units.forEach(function (u) { u.peakAwake = peak(u.awake); u.peakAsleep = peak(u.asleep); u.responds = u.peakAwake > threshold; });
  var responders = D.units.filter(function (u) { return u.responds; });
  var byId = {}; D.units.forEach(function (u) { byId[u.id] = u; });
  window.STATS = { n: D.units.length, responders: responders.length, threshold: threshold, ids: responders.map(function (u) { return u.id; }) };

  // ---- a very small SVG plotter -----------------------------------------------------------
  // Drawn at the width the card really has, so type is the same size in every plot.
  function svg(host, h, w) {
    w = w || Math.max(300, Math.round(host.clientWidth) || 760);
    host.textContent = "";
    var s = document.createElementNS(NS, "svg");
    s.w = w;
    s.setAttribute("viewBox", "0 0 " + w + " " + h); s.setAttribute("width", "100%"); s.setAttribute("data-af-plot", "");
    s.style.display = "block"; s.style.font = "11.5px system-ui, sans-serif";
    host.appendChild(s);
    return s;
  }
  function add(parent, tag, attrs, text) { var n = document.createElementNS(NS, tag); for (var k in attrs) n.setAttribute(k, attrs[k]); if (text != null) n.textContent = text; parent.appendChild(n); return n; }
  function scale(d0, d1, r0, r1) { return function (v) { return r0 + (v - d0) / (d1 - d0) * (r1 - r0); }; }
  function axes(s, box, x, y, xt, yt, xl, yl) {
    xt.forEach(function (v) { add(s, "line", { x1: x(v), x2: x(v), y1: box.b, y2: box.b + 4, stroke: C.ink }); add(s, "text", { x: x(v), y: box.b + 17, "text-anchor": "middle", fill: C.ink }, String(v)); });
    yt.forEach(function (v) { add(s, "line", { x1: box.l, x2: box.r, y1: y(v), y2: y(v), stroke: "#EFEDE3" }); add(s, "text", { x: box.l - 7, y: y(v) + 4, "text-anchor": "end", fill: C.ink }, String(v)); });
    add(s, "line", { x1: box.l, x2: box.r, y1: box.b, y2: box.b, stroke: C.ink });
    add(s, "text", { x: (box.l + box.r) / 2, y: box.b + 34, "text-anchor": "middle", fill: C.ink }, xl);
    add(s, "text", { x: 13, y: (box.t + box.b) / 2, "text-anchor": "middle", fill: C.ink, transform: "rotate(-90 13 " + (box.t + box.b) / 2 + ")" }, yl);
  }
  function path(xs, ys, x, y) { return xs.map(function (v, k) { return (k ? "L" : "M") + x(v).toFixed(1) + " " + y(ys[k]).toFixed(1); }).join(""); }
  function band(s, xs, lo, hi, x, y, color) {
    var d = path(xs, hi, x, y) + xs.slice().reverse().map(function (v, k) { return "L" + x(v).toFixed(1) + " " + y(lo[xs.length - 1 - k]).toFixed(1); }).join("") + "Z";
    add(s, "path", { d: d, fill: color, "fill-opacity": 0.16 });
  }

  // ---- card: the mean response --------------------------------------------------------------
  var traceCtl = af.controls("c-mean-trace", [
    { name: "state", label: "State", options: [{ value: "awake", label: "Awake" }, { value: "asleep", label: "Asleep" }, { value: "both", label: "Both" },
      { label: "By depth", ask: "Split the mean response by recording depth (superficial vs deep), awake and asleep." }], onChange: drawTrace },
  ]);
  function drawTrace() {
    var s = svg(document.getElementById("p-mean-trace"), 300), box = { l: 52, r: s.w - 16, t: 12, b: 250 };
    var x = scale(-10, 29, box.l, box.r), y = scale(-0.15, 1.05, box.b, box.t), state = traceCtl.state.get();
    axes(s, box, x, y, [-10, 0, 10, 20], [0, 0.5, 1], "time from stimulus (samples)", "response (ΔF/F)");
    add(s, "line", { x1: x(0), x2: x(0), y1: box.t, y2: box.b, stroke: C.ink, "stroke-dasharray": "3 3" });
    var lines = [["sham", C.nul]].concat(state === "both" ? [["asleep", C.comp], ["awake", C.data]] : [[state, C.data]]);
    lines.forEach(function (ln) {
      var rows = D.units.map(function (u) { return u[ln[0]]; }), m = mean(rows), e = sem(rows, m);
      band(s, D.time, m.map(function (v, k) { return v - e[k]; }), m.map(function (v, k) { return v + e[k]; }), x, y, ln[1]);
      add(s, "path", { d: path(D.time, m, x, y), fill: "none", stroke: ln[1], "stroke-width": 2 });
    });
    var sel = af.units.selected();
    if (sel.kind === "unit") sel.ids.slice(0, 6).forEach(function (id) { if (byId[id]) add(s, "path", { d: path(D.time, byId[id][state === "both" ? "awake" : state], x, y), fill: "none", stroke: C.sel, "stroke-width": 1.2, "stroke-opacity": 0.8 }); });
  }

  // ---- card: every unit, one row each ---------------------------------------------------------
  var heatCtl = af.controls("c-unit-heat", [
    { name: "sort", label: "Sort by", options: [{ value: "peak", label: "Response" }, { value: "latency", label: "Latency" }, { value: "depth", label: "Depth" }], onChange: drawHeat },
  ]);
  function heatColor(v) { var stops = af.plotly.sequential, f = Math.max(0, Math.min(0.999, v)) * (stops.length - 1); return stops[Math.round(f)]; }
  function drawHeat() {
    var s = svg(document.getElementById("p-unit-heat"), 340), box = { l: 52, r: s.w - 16, t: 8, b: 296 };
    var key = heatCtl.sort.get(), order = D.units.slice().sort(function (a, b) { return key === "peak" ? b.peakAwake - a.peakAwake : key === "latency" ? a.latency - b.latency : a.depth - b.depth; });
    var cw = (box.r - box.l) / D.time.length, rh = (box.b - box.t) / order.length, sel = af.units.selected(), hot = sel.kind === "unit" ? sel.ids : [];
    order.forEach(function (u, r) {
      var g = add(s, "g", { "data-af-unit": "unit:" + u.id });
      u.awake.forEach(function (v, k) { add(g, "rect", { x: (box.l + k * cw).toFixed(1), y: (box.t + r * rh).toFixed(1), width: (cw + 0.4).toFixed(1), height: (rh + 0.4).toFixed(1), fill: heatColor(v / 1.2) }); });
      if (hot.indexOf(u.id) >= 0) add(s, "rect", { x: box.l, y: (box.t + r * rh).toFixed(1), width: box.r - box.l, height: rh.toFixed(1), fill: "none", stroke: C.sel, "stroke-width": 1.8 });
    });
    var x = scale(-10, 30, box.l, box.r);
    [-10, 0, 10, 20].forEach(function (v) { add(s, "text", { x: x(v), y: box.b + 16, "text-anchor": "middle", fill: C.ink }, String(v)); });
    add(s, "line", { x1: x(0), x2: x(0), y1: box.t, y2: box.b, stroke: "#fff", "stroke-dasharray": "3 3" });
    add(s, "text", { x: (box.l + box.r) / 2, y: box.b + 33, "text-anchor": "middle", fill: C.ink }, "time from stimulus (samples)");
    add(s, "text", { x: 13, y: (box.t + box.b) / 2, "text-anchor": "middle", fill: C.ink, transform: "rotate(-90 13 " + (box.t + box.b) / 2 + ")" }, "units");
  }

  // ---- card: does a stronger unit respond more? ---------------------------------------------
  function drawScatter() {
    var s = svg(document.getElementById("p-amp-base"), 330), box = { l: 52, r: s.w - 16, t: 12, b: 280 };
    var x = scale(0.1, 1.3, box.l, box.r), y = scale(-0.05, 1.45, box.b, box.t), sel = af.units.selected(), hot = sel.kind === "unit" ? sel.ids : [];
    axes(s, box, x, y, [0.25, 0.5, 0.75, 1, 1.25], [0, 0.5, 1], "baseline (ΔF/F)", "peak response, awake");
    add(s, "line", { x1: box.l, x2: box.r, y1: y(threshold), y2: y(threshold), stroke: C.nul, "stroke-dasharray": "4 3" });
    add(s, "text", { x: box.r, y: y(threshold) - 5, "text-anchor": "end", fill: C.nul }, "3 SD of sham");
    D.units.forEach(function (u) {
      var on = hot.indexOf(u.id) >= 0;
      add(s, "circle", { cx: x(u.baseline).toFixed(1), cy: y(u.peakAwake).toFixed(1), r: on ? 6.5 : 5, fill: u.responds ? C.data : C.nul, "fill-opacity": hot.length && !on ? 0.25 : 0.85, stroke: on ? C.sel : "#fff", "stroke-width": on ? 2 : 1, "data-af-unit": "unit:" + u.id });
    });
  }

  // ---- card: awake against asleep, unit by unit ---------------------------------------------
  function drawPairs() {
    var s = svg(document.getElementById("p-state-pairs"), 330), box = { l: 52, r: s.w - 16, t: 12, b: 280 };
    var x = scale(0, 1, box.l, box.r), y = scale(-0.05, 1.45, box.b, box.t), sel = af.units.selected(), hot = sel.kind === "unit" ? sel.ids : [];
    axes(s, box, x, y, [], [0, 0.5, 1], "", "peak response");
    [["Awake", 0.28], ["Asleep", 0.72]].forEach(function (c) { add(s, "text", { x: x(c[1]), y: box.b + 17, "text-anchor": "middle", fill: C.ink }, c[0]); });
    responders.forEach(function (u) {
      var on = hot.indexOf(u.id) >= 0, g = add(s, "g", { "data-af-unit": "unit:" + u.id });
      add(g, "line", { x1: x(0.28), x2: x(0.72), y1: y(u.peakAwake).toFixed(1), y2: y(u.peakAsleep).toFixed(1), stroke: on ? C.sel : C.ink, "stroke-opacity": hot.length && !on ? 0.18 : on ? 1 : 0.45, "stroke-width": on ? 2.2 : 1.1 });
      add(g, "circle", { cx: x(0.28), cy: y(u.peakAwake).toFixed(1), r: 3.6, fill: C.data, "fill-opacity": hot.length && !on ? 0.25 : 1 });
      add(g, "circle", { cx: x(0.72), cy: y(u.peakAsleep).toFixed(1), r: 3.6, fill: C.comp, "fill-opacity": hot.length && !on ? 0.25 : 1 });
    });
  }

  // ---- what a unit is: its name, its numbers, its own small plot ------------------------------
  af.units.define("unit", {
    noun: "unit", plural: "units",
    label: function (id) { return "Unit " + id.slice(1) + (byId[id] && byId[id].responds ? "" : " (no response)"); },
    facts: function (id) {
      var u = byId[id];
      return u ? [["Depth", u.depth + " µm"], ["Baseline", u.baseline.toFixed(2)], ["Peak, awake", u.peakAwake.toFixed(2)], ["Peak, asleep", u.peakAsleep.toFixed(2)], ["Latency", u.latency + " samples"]] : [];
    },
    panels: function (id) {
      var u = byId[id];
      if (!u) return [];
      var host = document.createElement("div"), s = svg(host, 190, 380), box = { l: 40, r: 372, t: 8, b: 150 };
      var x = scale(-10, 29, box.l, box.r), y = scale(-0.25, 1.5, box.b, box.t);
      add(s, "rect", { x: 0, y: 0, width: 380, height: 190, fill: af.plotly.token("card") });
      axes(s, box, x, y, [-10, 0, 10, 20], [0, 0.5, 1], "time from stimulus", "");
      [["sham", C.nul], ["asleep", C.comp], ["awake", C.data]].forEach(function (ln) { add(s, "path", { d: path(D.time, u[ln[0]], x, y), fill: "none", stroke: ln[1], "stroke-width": 1.6 }); });
      s.setAttribute("xmlns", NS); s.setAttribute("width", 380); s.setAttribute("height", 190);
      return [{ label: "Its own traces: awake, asleep, sham", svg: new XMLSerializer().serializeToString(s), width: 380, height: 190 }];
    },
    view: function (id) { return "#c-unit-heat"; },
  });

  function drawAll() { drawTrace(); drawHeat(); drawScatter(); drawPairs(); }
  af.on("select", drawAll);
  af.on("hover", function () { /* a page with many points would mark the hovered ones here */ });
  af.ready(function () {
    drawAll();
    var loading = document.getElementById("loading");
    if (loading) loading.remove();
    // The page is narrower when the reading margin opens beside it: draw again at the new width.
    var width = document.documentElement.clientWidth, timer = 0;
    window.addEventListener("resize", function () {
      if (document.documentElement.clientWidth === width) return;
      width = document.documentElement.clientWidth;
      clearTimeout(timer);
      timer = setTimeout(drawAll, 60);
    });
  });
})();
