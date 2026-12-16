// The data behind the page. In a real artifact your build writes this file (or a data.json the
// page fetches) from the analysis; here it is made up, the same way every time, so the example
// stands alone: 24 units recorded for 40 samples around a stimulus, awake and asleep, with a
// sham stimulus as the null.
(function () {
  "use strict";
  var seed = 20261215;
  function rand() { seed = (seed + 0x6D2B79F5) | 0; var t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  function gauss() { var u = 1 - rand(), v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  var T = 40, T0 = 10, N = 24, time = [], units = [];
  for (var t = 0; t < T; t++) time.push(t - T0);
  function shape(k, latency) { var x = (k - latency) / 3; return x <= 0 ? 0 : x * Math.exp(1 - x); }
  for (var i = 0; i < N; i++) {
    var baseline = 0.2 + rand(), responds = i % 4 !== 3;
    var gain = responds ? 0.25 + 0.85 * baseline * (0.7 + 0.5 * rand()) : 0.04 * rand();
    var latency = 2 + Math.round(5 * rand());
    var trace = function (g, noise) { var out = []; for (var k = 0; k < T; k++) out.push(+(g * shape(time[k], latency) + noise * gauss()).toFixed(4)); return out; };
    units.push({
      id: "u" + (i < 9 ? "0" : "") + (i + 1), depth: Math.round(120 + 520 * rand()), baseline: +baseline.toFixed(3), latency: latency,
      awake: trace(gain, 0.07), asleep: trace(gain * 0.55, 0.07), sham: trace(0, 0.07),
    });
  }
  window.DATA = { rev: "2026-12-15a", time: time, units: units };
})();
