/*! Flux Artifact kit 1.0.0 — script. The standard behaviour of an exploratory-analysis page read in Flux.
   Copied into each artifact by `flux artifact-new` (see docs/agents/artifact-standard.qmd). Do not edit a
   copy: the page's own code goes in files of its own, loaded after this one.

   What it gives a page:
     fluxArtifact.card(id, {...})      a card's title, its one-sentence result and its notes (what the
                                   plot shows, what the author thinks it means, how it was computed)
     fluxArtifact.notes({id: {...}})   the same for many cards at once (a build writes this as notes.js)
     fluxArtifact.state                the view kept in the address (?key=value), so a comment and a
                                   link name exactly what was on screen
     fluxArtifact.controls(card, [..]) the standard switches of a card, bound to the state
     fluxArtifact.units.define(kind)   what one unit is (a synapse, a trial): its name, its numbers,
                                   its own small plots
     fluxArtifact.select(kind, ids)    one selection for the whole page; every plot and the reading
                                   pane follow it
     fluxArtifact.ask(card, text)      hand the reader's agent a request the page cannot answer itself
     fluxArtifact.plotly               the house Plotly theme and a few helpers
     fluxArtifact.selfcheck()          what `flux artifact-check` runs in the page

   In Flux the reading pane is the app's margin: the app reads the cards and notes from the DOM
   (data-af-* attributes; this kit only writes them), and the two talk through DOM events
   ("flux-artifact" from the page, "flux-artifact:host" to it). Opened in a plain browser, the kit draws the
   same pane itself. No dependencies; Plotly is used when the page loaded it. */
(function () {
  "use strict";
  var w = window, doc = document, root = doc.documentElement;
  if (w.fluxArtifact) return;
  var VERSION = "1.0.0";
  root.setAttribute("data-flux-artifact", "1");
  /** Flux framed this page (its bridge script runs first): the app's margin is the reading pane. */
  var hosted = !!w.__fluxArtifactBridge;

  // ------------------------------------------------------------------ small things
  var errors = [];
  w.addEventListener("error", function (e) {
    errors.push(String(e.message || "error") + (e.filename ? " (" + String(e.filename).split("/").pop() + ":" + e.lineno + ")" : ""));
  });
  w.addEventListener("unhandledrejection", function (e) {
    errors.push("unhandled rejection: " + String((e.reason && e.reason.message) || e.reason));
  });
  var handlers = {};
  function on(type, fn) {
    (handlers[type] = handlers[type] || []).push(fn);
    return function () { handlers[type] = (handlers[type] || []).filter(function (f) { return f !== fn; }); };
  }
  function emit(type, data) {
    (handlers[type] || []).slice().forEach(function (fn) {
      try { fn(data); } catch (e) { errors.push("flux-artifact handler (" + type + "): " + String((e && e.message) || e)); if (w.console) console.error(e); }
    });
  }
  /** A message for the app (Flux's bridge listens; in a plain browser nobody does). */
  function toHost(type, data) {
    var detail = { type: type };
    if (data) for (var k in data) detail[k] = data[k];
    try { doc.dispatchEvent(new CustomEvent("flux-artifact", { detail: detail })); } catch (e) { /* a very old browser */ }
  }
  function $(id) { return typeof id === "string" ? doc.getElementById(id) : id; }
  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function closest(node, selector) {
    if (node && node.nodeType !== 1) node = node.parentElement;
    return node && node.closest ? node.closest(selector) : null;
  }
  function ready(fn) { if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", fn); else fn(); }
  var frame = 0, frameJobs = [];
  /** Once per frame, however often it is asked for. */
  function soon(fn) {
    if (frameJobs.indexOf(fn) < 0) frameJobs.push(fn);
    if (frame) return;
    frame = requestAnimationFrame(function () { frame = 0; var jobs = frameJobs; frameJobs = []; jobs.forEach(function (j) { j(); }); });
  }

  // ------------------------------------------------------------------ Markdown, a little of it
  // Notes are written in Markdown and are DATA: every node is made with createElement, nothing a
  // note says reaches innerHTML. Paragraphs, lists, **bold**, *italic*, `code`, [links](...),
  // and the two tags a number needs: <sup>-5</sup> and <sub>0</sub> (their text only).
  var REF = /^[A-Za-z][\w-]{0,30}:[\w.,:-]{1,1200}$/;
  var INLINE = /(`+)([^`]+?)\1|\[([^\]\n]+)\]\(([^\s)]+)\)|(\*\*)(?=\S)([\s\S]*?\S)\5|(\*)(?=\S)([^*\n]*?\S)\7|<(sup|sub)>([^<>\n]{1,40})<\/\9>/g;
  function inline(parent, src) {
    // A matcher of its own: this function calls itself for what is inside a link or bold, and a
    // shared one would lose its place.
    var last = 0, m, re = new RegExp(INLINE.source, "g");
    while ((m = re.exec(src))) {
      if (m.index > last) parent.appendChild(doc.createTextNode(src.slice(last, m.index)));
      last = m.index + m[0].length;
      if (m[2] != null) parent.appendChild(el("code", "", m[2]));
      else if (m[3] != null) {
        var href = m[4], a = el("a");
        if (/^[#?]/.test(href)) { a.setAttribute("href", href); a.setAttribute("data-af-view", href); }
        else if (/^https?:\/\//i.test(href)) { a.setAttribute("href", href); a.setAttribute("target", "_blank"); a.setAttribute("rel", "noopener noreferrer"); }
        // [18 of 24 units](unit:u01,u02): a live number. It selects what it counts.
        else if (REF.test(href)) { a = el("span"); a.setAttribute("data-af-ref", href); }
        else { parent.appendChild(doc.createTextNode(m[3])); continue; }
        inline(a, m[3]);
        parent.appendChild(a);
      } else if (m[6] != null) { var b = el("strong"); inline(b, m[6]); parent.appendChild(b); }
      else if (m[8] != null) { var i = el("em"); inline(i, m[8]); parent.appendChild(i); }
      else if (m[10] != null) parent.appendChild(el(m[9], "", m[10]));
    }
    if (last < src.length) parent.appendChild(doc.createTextNode(src.slice(last)));
  }
  function markdown(into, text) {
    into.textContent = "";
    String(text || "").replace(/\r/g, "").split(/\n{2,}/).forEach(function (block) {
      var lines = block.split("\n").filter(function (l) { return l.trim(); });
      if (!lines.length) return;
      var bullets = lines.every(function (l) { return /^\s*[-*]\s+/.test(l); });
      var numbers = !bullets && lines.every(function (l) { return /^\s*\d+[.)]\s+/.test(l); });
      if (bullets || numbers) {
        var list = el(bullets ? "ul" : "ol");
        lines.forEach(function (l) { var li = el("li"); inline(li, l.replace(/^\s*(?:[-*]|\d+[.)])\s+/, "")); list.appendChild(li); });
        into.appendChild(list);
      } else { var p = el("p"); inline(p, lines.map(function (l) { return l.trim(); }).join(" ")); into.appendChild(p); }
    });
    return into;
  }

  // ------------------------------------------------------------------ state: the view, in the address
  // Every switch the reader can set is a key here, and the address carries the ones that are not at
  // their default (?exp=mouse2&heat.sort=lat). So a comment made in Flux records exactly what was
  // on screen, a reply can link to a view, and a reload comes back to it.
  var defs = {}, order = [], values = {}, stateHandlers = {}, urlQueued = false;
  var given = (function () { var out = {}; try { new URLSearchParams(location.search).forEach(function (v, k) { out[k] = v; }); } catch (e) { /* no query */ } return out; })();
  function coerce(def, v) {
    if (v == null) return def.value;
    if (typeof def.value === "number") { var n = Number(v); return isFinite(n) ? n : def.value; }
    if (typeof def.value === "boolean") return v === true || v === "1" || v === "true";
    v = String(v);
    return def.values && def.values.indexOf(v) < 0 ? def.value : v;
  }
  function writeUrl() {
    urlQueued = false;
    var p = new URLSearchParams(), k;
    for (k in given) if (!defs[k]) p.set(k, given[k]); // keys the page has not (yet) defined stay as they came
    order.forEach(function (key) {
      var v = values[key], d = defs[key].value;
      if (v !== d) p.set(key, typeof v === "boolean" ? (v ? "1" : "0") : String(v));
    });
    var qs = p.toString(), url = location.pathname + (qs ? "?" + qs : "") + location.hash;
    if (url !== location.pathname + location.search + location.hash) { try { history.replaceState(history.state, "", url); } catch (e) { /* a sandbox that forbids it */ } }
  }
  var state = {
    /** Declare a key and its default (its type is the default's). Returns the value now in effect. */
    define: function (key, value, opts) {
      if (!defs[key]) { defs[key] = { value: value, values: opts && opts.values ? opts.values.map(String) : null }; order.push(key); values[key] = coerce(defs[key], key in given ? given[key] : value); }
      else if (opts && opts.values) defs[key].values = opts.values.map(String);
      return values[key];
    },
    get: function (key) { return values[key]; },
    set: function (key, value) {
      if (!defs[key]) state.define(key, value);
      var next = coerce(defs[key], value);
      if (next === values[key]) return next;
      values[key] = next;
      if (!urlQueued) { urlQueued = true; Promise.resolve().then(writeUrl); }
      (stateHandlers[key] || []).slice().forEach(function (fn) { try { fn(next, key); } catch (e) { errors.push("state handler (" + key + "): " + String((e && e.message) || e)); if (w.console) console.error(e); } });
      emit("state", { key: key, value: next });
      return next;
    },
    on: function (key, fn) { (stateHandlers[key] = stateHandlers[key] || []).push(fn); return fn; },
    all: function () { var out = {}; order.forEach(function (k) { out[k] = values[k]; }); return out; },
    /** The address tail for a set of values (others at their defaults): for a link into a view. */
    view: function (partial) {
      var p = new URLSearchParams();
      order.forEach(function (key) { var v = partial && key in partial ? coerce(defs[key], partial[key]) : values[key]; if (v !== defs[key].value) p.set(key, typeof v === "boolean" ? (v ? "1" : "0") : String(v)); });
      var qs = p.toString();
      return qs ? "?" + qs : "";
    },
  };
  /** Take the page to a view ("?exp=mouse2#c-syn-lat", or just "#c-syn-lat") without reloading it. */
  function applyView(view) {
    view = String(view || "");
    var hashAt = view.indexOf("#"), qAt = view.indexOf("?");
    var search = qAt >= 0 && (hashAt < 0 || qAt < hashAt) ? view.slice(qAt, hashAt < 0 ? view.length : hashAt) : null;
    var hash = hashAt >= 0 ? view.slice(hashAt + 1) : "";
    if (search !== null) {
      var next = {}, k;
      try { new URLSearchParams(search).forEach(function (v, key) { next[key] = v; }); } catch (e) { /* not a query */ }
      // A view that sets something this page does not keep in fluxArtifact.state cannot be taken
      // from here: the page has to be loaded on it.
      for (k in next) if (!defs[k]) return false;
      order.slice().forEach(function (key) { state.set(key, key in next ? next[key] : defs[key].value); });
    }
    emit("view", { search: search || "", hash: hash });
    if (hash) {
      var target = doc.getElementById(decodeURIComponent(hash));
      if (target) {
        var card = closest(target, "[data-af-card]");
        if (card && root.hasAttribute("data-af-compact")) openCard(card);
        target.scrollIntoView({ block: "start" });
        if (card) { focusCard(card.id, false, true); if (!hosted) openReading(card.id); }
      }
    }
    return true;
  }

  // ------------------------------------------------------------------ cards and their notes
  // The DOM is the record: a card is an element with data-af-card and an id; its notes are
  // <script type="text/markdown" data-af-note="shows|means|how"> children. Flux reads exactly that.
  var NOTE_KINDS = ["shows", "means", "how"];
  function hostOf(id) {
    if (id === "@page") return doc.querySelector("[data-af-page]") || doc.body;
    return $(id);
  }
  function ownNote(host, kind) {
    var list = host.querySelectorAll('script[data-af-note="' + kind + '"]');
    for (var i = 0; i < list.length; i++) {
      // A section's notes are its own children; a card inside it keeps its own.
      var owner = closest(list[i].parentElement, "[data-af-card], [data-af-section], [data-af-page]") || doc.body;
      if (owner === host || (host === doc.body && !closest(list[i], "[data-af-card], [data-af-section]"))) return list[i];
    }
    return null;
  }
  function setNote(host, kind, text, attrs) {
    var note = ownNote(host, kind);
    if (text == null || text === "") { if (note) note.remove(); return; }
    if (!note) { note = el("script"); note.type = "text/markdown"; note.setAttribute("data-af-note", kind); host.appendChild(note); }
    text = String(text);
    if (note.textContent !== text) note.textContent = text;
    for (var k in attrs) { if (attrs[k] == null || attrs[k] === "") note.removeAttribute(k); else if (note.getAttribute(k) !== String(attrs[k])) note.setAttribute(k, String(attrs[k])); }
  }
  function titleEl(host) { return host.querySelector("[data-af-title], .af-title") || host.querySelector(".af-head h3, .af-head h4, :scope > h2, :scope > h3, :scope > h4, .head .title"); }
  function resultEl(host) { return host.querySelector("[data-af-result], .af-result"); }
  function facts(list) {
    if (!list) return [];
    if (!Array.isArray(list)) list = Object.keys(list).map(function (k) { return [k, list[k]]; });
    return list.map(function (f) { return Array.isArray(f) ? { k: String(f[0]), v: String(f[1]) } : { k: String(f.k != null ? f.k : f.label), v: String(f.v != null ? f.v : f.value) }; })
      .filter(function (f) { return f.k && f.v !== "undefined"; }).slice(0, 40);
  }
  /**
   * Say what a card is. Every field is optional and only what is given changes:
   *   title, result (one sentence; inline Markdown), status ("holds" | "tentative" | "null" | "open"),
   *   shows, means, how (Markdown), confidence ("low" | "medium" | "high"), facts ([[label, value], …]),
   *   rev (a stamp of the data behind the card), noteRev (the rev the notes were written against;
   *   default: rev), since (when the card was added, ISO), answers (the Inbox item ids it answers).
   * `id` may also be a section's id, or "@page" for the page as a whole.
   */
  function card(id, spec) {
    var host = hostOf(id);
    if (!host) { errors.push('fluxArtifact.card("' + id + '"): no element with that id'); return null; }
    spec = spec || {};
    var isCard = host.hasAttribute("data-af-card");
    if (spec.title != null) {
      var t = titleEl(host);
      if (!t && isCard) { var head = el("header", "af-head"); t = el("h3", "af-title"); head.appendChild(t); host.insertBefore(head, host.firstChild); }
      if (t && t.textContent !== String(spec.title)) t.textContent = String(spec.title);
      // A title in an element of the page's own (not .af-title): say so, so that Flux reads the
      // same element as the card's title.
      if (t && isCard && !t.hasAttribute("data-af-title") && !t.classList.contains("af-title")) t.setAttribute("data-af-title", "");
    }
    if (spec.result != null && isCard) {
      var r = resultEl(host);
      if (!r) {
        r = el("p", "af-result");
        var after = closest(titleEl(host), ".af-head, .head") || titleEl(host);
        if (after && after.parentElement === host) host.insertBefore(r, after.nextSibling); else host.insertBefore(r, host.firstChild);
      }
      if (r.getAttribute("data-af-src") !== String(spec.result)) { r.setAttribute("data-af-src", String(spec.result)); r.textContent = ""; inline(r, String(spec.result)); }
    }
    ["rev", "since", "status"].forEach(function (k) { if (spec[k] != null) host.setAttribute("data-af-" + k, String(spec[k])); });
    if (spec.status != null && resultEl(host)) resultEl(host).setAttribute("data-af-status", String(spec.status));
    if (spec.answers != null) host.setAttribute("data-af-answers", [].concat(spec.answers).join(" "));
    var noteRev = spec.noteRev != null ? spec.noteRev : spec.rev;
    NOTE_KINDS.forEach(function (kind) {
      if (!(kind in spec)) return;
      setNote(host, kind, spec[kind], { "data-af-rev": noteRev, "data-af-confidence": kind === "means" ? spec.confidence : null });
    });
    if ("facts" in spec) {
      var f = host.querySelector("script[data-af-facts]");
      var list = facts(spec.facts);
      if (!list.length) { if (f) f.remove(); }
      else { if (!f) { f = el("script"); f.type = "application/json"; f.setAttribute("data-af-facts", ""); host.appendChild(f); } var json = JSON.stringify(list); if (f.textContent !== json) f.textContent = json; }
    }
    soon(decorate);
    if (paneCard && host.id === paneCard) soon(rereadPane); // the pane shows this card: it says the new words
    return host;
  }
  /** Many cards at once: {cardId: spec}. `defaults` (a rev, say) applies to each. */
  function notes(map, defaults) {
    for (var id in map) { var spec = {}; var k; for (k in defaults || {}) spec[k] = defaults[k]; for (k in map[id]) spec[k] = map[id][k]; card(id, spec); }
  }
  function readNotes(host) {
    var out = {};
    NOTE_KINDS.forEach(function (kind) {
      var n = ownNote(host, kind);
      if (!n) return;
      var rev = n.getAttribute("data-af-rev") || "", cardRev = host.getAttribute("data-af-rev") || "";
      out[kind] = { text: n.textContent || "", stale: !!(rev && cardRev && rev !== cardRev), confidence: n.getAttribute("data-af-confidence") || "" };
    });
    return out;
  }
  function readFacts(host) {
    var f = host.querySelector("script[data-af-facts]");
    if (!f) return [];
    try { return facts(JSON.parse(f.textContent || "[]")); } catch (e) { return []; }
  }
  // A card with the `hidden` attribute is not on the page (one that does not apply to the dataset shown).
  function cards() { return Array.prototype.slice.call(doc.querySelectorAll("[data-af-card]:not([hidden])")); }
  function sectionOf(cardEl) {
    var inside = closest(cardEl.parentElement, "[data-af-section]");
    if (inside) return inside;
    // A flat page: the section is the marked heading before the card.
    var heads = doc.querySelectorAll("[data-af-section]"), found = null;
    for (var i = 0; i < heads.length; i++) { if (heads[i].compareDocumentPosition(cardEl) & Node.DOCUMENT_POSITION_FOLLOWING) found = heads[i]; else break; }
    return found;
  }
  function headingText(node) {
    if (!node) return "";
    var parts = [];
    // A section's notes are <script> children of its heading: they are not its words.
    for (var n = node.firstChild; n; n = n.nextSibling) if (!(n.nodeType === 1 && /^(SCRIPT|STYLE|TEMPLATE)$/.test(n.tagName))) parts.push(n.textContent || "");
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }
  function sectionTitle(sec) { return sec ? headingText(/^H[1-6]$/.test(sec.tagName) ? sec : sec.querySelector("h1, h2, h3")) : ""; }

  // ------------------------------------------------------------------ what a card wears
  // The reading key, and the marks the app tells us about: new since the reader last looked,
  // being worked on, answers a comment, the reader's verdict.
  var review = { fresh: {}, working: {}, verdicts: {}, threads: {} };
  var focusId = "";
  var READ_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.6"/><path d="M9.6 3v10M11.4 6h1M11.4 8.4h1"/></svg>';
  var VERDICT_WORD = { accept: "Accepted", doubt: "Doubted", follow: "Follow up" };
  function markKeepers(c) {
    var t = titleEl(c), r = resultEl(c), kids = c.children, i;
    for (i = 0; i < kids.length; i++) {
      var keep = (t && (kids[i] === t || kids[i].contains(t))) || (r && (kids[i] === r || kids[i].contains(r)));
      if (keep) kids[i].setAttribute("data-af-keep", ""); else kids[i].removeAttribute("data-af-keep");
    }
  }
  /**
   * A findings list that cannot disagree with the plots: <ul class="af-findings" data-af-findings="c-a c-b">
   * is filled from those cards (their status, their result sentence, a link to each), in that
   * order, and again whenever a card changes. With no ids: every card that has a status.
   */
  function fillFindings() {
    var lists = doc.querySelectorAll("[data-af-findings]");
    for (var i = 0; i < lists.length; i++) {
      var ul = lists[i], want = (ul.getAttribute("data-af-findings") || "").split(/[\s,]+/).filter(Boolean), rows = [];
      (want.length ? want.map(function (id) { return doc.getElementById(id); }) : cards()).forEach(function (c) {
        if (!c || !c.id || !c.hasAttribute("data-af-card") || c.hasAttribute("hidden")) return;
        var r = resultEl(c), src = r ? r.getAttribute("data-af-src") || r.textContent || "" : "";
        var status = c.getAttribute("data-af-status") || (r && r.getAttribute("data-af-status")) || "";
        if (!src.trim() || (!want.length && !status)) return;
        rows.push({ id: c.id, status: status, src: src, link: c.getAttribute("data-af-link") || "Plot" });
      });
      var key = JSON.stringify(rows);
      if (ul._afFindings === key) continue;
      ul._afFindings = key;
      ul.textContent = "";
      rows.forEach(function (row) {
        var li = el("li"), body = el("span"), a = el("a", "", row.link);
        li.appendChild(row.status ? el("span", "af-pill af-" + row.status, row.status) : el("span"));
        inline(body, row.src);
        a.setAttribute("href", "#" + row.id); a.setAttribute("data-af-ref", "card:" + row.id);
        body.appendChild(doc.createTextNode(" ")); body.appendChild(a);
        li.appendChild(body); ul.appendChild(li);
      });
    }
  }
  function decorate() {
    fillFindings();
    cards().forEach(function (c) {
      if (!c.id) return;
      var keys = null, i;
      for (i = 0; i < c.children.length; i++) if (c.children[i].classList.contains("af-keys")) { keys = c.children[i]; break; }
      if (!keys) {
        keys = el("div", "af-keys");
        var read = el("button", "af-key af-read");
        read.type = "button";
        read.setAttribute("aria-label", "Read about this");
        read.title = "What this shows and what it means";
        read.innerHTML = READ_ICON; // the kit's own constant, never page data
        read.addEventListener("click", function (e) { e.stopPropagation(); openReading(c.id); });
        keys.appendChild(read);
        c.appendChild(keys);
      }
      var marks = [];
      var fresh = review.fresh[c.id];
      if (c.hasAttribute("data-af-answers") && fresh) marks.push(["af-answer", "Answers your comment"]);
      if (fresh) marks.push([fresh === "changed" ? "af-changed" : "af-new", fresh === "changed" ? "Changed" : "New"]);
      if (review.working[c.id]) marks.push(["af-working", review.working[c.id] + " is on it"]);
      if (review.threads[c.id]) marks.push(["af-threads", review.threads[c.id] + (review.threads[c.id] === 1 ? " comment" : " comments")]);
      if (review.verdicts[c.id]) marks.push(["af-verdict", VERDICT_WORD[review.verdicts[c.id]] || review.verdicts[c.id], review.verdicts[c.id]]);
      var key = JSON.stringify(marks);
      if (keys.getAttribute("data-af-marks") !== key) {
        keys.setAttribute("data-af-marks", key);
        while (keys.firstChild && keys.firstChild.classList.contains("af-mark")) keys.removeChild(keys.firstChild);
        marks.slice().reverse().forEach(function (m) { var s = el("span", "af-mark " + m[0], m[1]); if (m[2]) s.setAttribute("data-v", m[2]); keys.insertBefore(s, keys.firstChild); });
      }
      markKeepers(c);
      if (c.id === focusId) { if (!c.hasAttribute("data-af-focus")) c.setAttribute("data-af-focus", ""); } else if (c.hasAttribute("data-af-focus")) c.removeAttribute("data-af-focus");
    });
  }
  var flashTimer = 0;
  function focusCard(id, reveal, flash) {
    focusId = id || "";
    var c = focusId ? $(focusId) : null;
    cards().forEach(function (x) { if (x !== c && x.hasAttribute("data-af-focus")) x.removeAttribute("data-af-focus"); });
    if (!c) return;
    if (reveal) { if (root.hasAttribute("data-af-compact")) openCard(c); c.scrollIntoView({ block: "start" }); }
    c.setAttribute("data-af-focus", flash ? "flash" : "");
    if (flash) { clearTimeout(flashTimer); flashTimer = setTimeout(function () { if (c.getAttribute("data-af-focus") === "flash") c.setAttribute("data-af-focus", ""); }, 950); }
  }

  // ------------------------------------------------------------------ results only
  function resizePlots(scope) {
    if (!w.Plotly) return;
    var list = scope.querySelectorAll(".js-plotly-plot");
    for (var i = 0; i < list.length; i++) { try { w.Plotly.Plots.resize(list[i]); } catch (e) { /* not drawn yet */ } }
  }
  function openCard(c) { if (!c.hasAttribute("data-af-open")) { c.setAttribute("data-af-open", ""); resizePlots(c); emit("open", { id: c.id }); } }
  /** Every card down to its title and its one sentence; a click opens one. */
  function compact(onNow) {
    onNow = onNow == null ? !root.hasAttribute("data-af-compact") : !!onNow;
    if (onNow === root.hasAttribute("data-af-compact")) return onNow;
    var keep = focusId ? $(focusId) : null, before = keep ? keep.getBoundingClientRect().top : 0;
    if (onNow) { root.setAttribute("data-af-compact", ""); decorate(); } else root.removeAttribute("data-af-compact");
    cards().forEach(function (c) { c.removeAttribute("data-af-open"); });
    if (!onNow) resizePlots(doc);
    // The card the reader is on stays where it was on screen.
    if (keep) (doc.scrollingElement || root).scrollTop += keep.getBoundingClientRect().top - before;
    try { localStorage.setItem("fluxArtifact.compact", onNow ? "1" : "0"); } catch (e) { /* no storage */ }
    emit("compact", onNow);
    emit("layout", layoutNow());
    toHost("compact", { on: onNow });
    return onNow;
  }
  /** What a page that sizes its plots in code listens for: fluxArtifact.on("layout", redraw). */
  function layoutNow() { return { pane: root.hasAttribute("data-af-pane"), compact: root.hasAttribute("data-af-compact") }; }

  // ------------------------------------------------------------------ units and the one selection
  // A unit is one of the things the page is about: a synapse, a trial, a recording. The page says
  // what each kind is; then a click on one, anywhere, selects it everywhere, and the reading pane
  // shows that unit: its numbers and its own small plots.
  var unitDefs = {}, selection = { kind: "", ids: [] }, unitSeq = 0;
  function parseRef(text) {
    text = String(text || "");
    var at = text.indexOf(":");
    if (at < 0) return { kind: "", ids: [] };
    return { kind: text.slice(0, at).trim(), ids: text.slice(at + 1).split(",").map(function (s) { return s.trim(); }).filter(Boolean) };
  }
  function call(fn, id) { try { return typeof fn === "function" ? fn(id) : fn; } catch (e) { errors.push("unit definition: " + String((e && e.message) || e)); return null; } }
  function unitInfo(kind, id) {
    var d = unitDefs[kind] || {};
    return { kind: kind, id: String(id), label: String(call(d.label, id) || kind + " " + id), facts: facts(call(d.facts, id)), view: String(call(d.view, id) || ""), note: String(call(d.note, id) || "") };
  }
  function paintRefs() {
    var key = selection.kind + ":" + selection.ids.slice().sort().join(",");
    var refs = doc.querySelectorAll("[data-af-ref], [data-af-unit]");
    for (var i = 0; i < refs.length; i++) {
      var r = parseRef(refs[i].getAttribute("data-af-ref") || refs[i].getAttribute("data-af-unit"));
      refs[i].classList.toggle("af-on", !!selection.ids.length && r.kind + ":" + r.ids.slice().sort().join(",") === key);
    }
  }
  function plotlyTheme(layout, width, height) {
    var out = plotly.layout(layout || {});
    out.width = width; out.height = height; out.autosize = false;
    out.paper_bgcolor = token("card"); out.plot_bgcolor = token("card");
    return out;
  }
  function renderPanels(kind, id, seq, cardId) {
    var d = unitDefs[kind] || {}, list = call(d.panels, id);
    if (!list || !list.length) return;
    var jobs = list.slice(0, 4).map(function (p) {
      var width = Math.round(p.width || 380), height = Math.max(100, Math.min(460, Math.round(p.height || 220)));
      // A panel is a Plotly figure ({data, layout}) or a picture the page drew itself ({svg}).
      if (typeof p.svg === "string") return Promise.resolve({ label: String(p.label || ""), src: "data:image/svg+xml;base64," + b64(p.svg), w: width, h: height });
      if (!w.Plotly) return Promise.resolve(null);
      width = 380;
      return w.Plotly.toImage({ data: p.data || [], layout: plotlyTheme(p.layout, width, height) }, { format: "png", width: width, height: height, scale: 2 })
        .then(function (src) { return { label: String(p.label || ""), src: src, w: width, h: height }; })
        .catch(function (e) { errors.push("unit panel: " + String((e && e.message) || e)); return null; });
    });
    Promise.all(jobs).then(function (panels) {
      panels = panels.filter(Boolean);
      if (!panels.length || seq !== unitSeq) return;
      toHost("panels", { kind: kind, id: String(id), seq: seq, panels: panels });
      if (!hosted) paneUnitPanels(panels);
    });
  }
  /**
   * Select units: every plot that listens marks them, live numbers that name them light up, and
   * the reading pane shows them (one unit in full; several as a list).
   * opts: card (the card the click was in), silent (mark only, do not show in the pane).
   */
  function select(kind, ids, opts) {
    opts = opts || {};
    ids = (ids == null ? [] : [].concat(ids)).map(String);
    selection = { kind: kind || "", ids: ids };
    emit("select", { kind: selection.kind, ids: ids.slice(), card: opts.card || "" });
    paintRefs();
    if (opts.silent || !ids.length) {
      if (!ids.length) { toHost("units", { kind: kind || "", items: [], seq: ++unitSeq }); if (!hosted && paneUnitsOn) closePane(); }
      return;
    }
    var seq = ++unitSeq, d = unitDefs[kind] || {};
    var items = ids.slice(0, 60).map(function (id) { return unitInfo(kind, id); });
    var payload = { kind: kind, noun: String(d.noun || kind), plural: String(d.plural || (d.noun || kind) + "s"), card: opts.card || "", items: items, more: Math.max(0, ids.length - items.length), seq: seq, panels: ids.length === 1 && !!d.panels };
    toHost("units", payload);
    if (!hosted) paneUnits(payload);
    if (ids.length === 1) renderPanels(kind, ids[0], seq, opts.card);
  }
  /** A passing look: plots that listen mark these while the pointer rests there. `ids` empty ends it. */
  function hover(kind, ids) { emit("hover", { kind: kind || "", ids: (ids == null ? [] : [].concat(ids)).map(String) }); }
  var units = {
    /**
     * Say what one kind of unit is. All optional:
     *   noun / plural ("synapse" / "synapses"), label(id) → its name, facts(id) → [[label, value], …],
     *   panels(id) → [{label, data, layout, height}] (Plotly figures, drawn small in the pane; or
     *   {label, svg, width, height} for a picture the page drew itself),
     *   view(id) → an address tail that takes the page to this unit ("?src=20#c-det"), note(id).
     */
    define: function (kind, def) { unitDefs[kind] = def || {}; return def; },
    info: unitInfo,
    selected: function () { return { kind: selection.kind, ids: selection.ids.slice() }; },
  };

  // ------------------------------------------------------------------ controls
  // The switches of a card, in one make, each bound to a state key. An option the page has not
  // computed carries `ask`: clicking it hands the reader's agent that request, on this card.
  function controls(target, specs) {
    var host = $(target), cardEl = closest(host, "[data-af-card]"), box = host, api = {};
    if (!host) { errors.push("fluxArtifact.controls: no element " + target); return api; }
    if (host.hasAttribute("data-af-card")) {
      box = host.querySelector(".af-controls");
      if (!box) { box = el("div", "af-controls"); var r = resultEl(host), head = closest(titleEl(host), ".af-head, .head"); var after = r || head; if (after && after.parentElement === host) host.insertBefore(box, after.nextSibling); else host.insertBefore(box, host.firstChild); }
    }
    var prefix = cardEl && cardEl.id ? cardEl.id.replace(/^c-/, "") + "." : "";
    specs.forEach(function (spec) {
      var key = spec.key || prefix + spec.name, opts = (spec.options || []).map(function (o) { return typeof o === "string" ? { value: o, label: o } : o; });
      var real = opts.filter(function (o) { return !o.ask; });
      var current = state.define(key, spec.value != null ? spec.value : real.length ? real[0].value : "", { values: real.map(function (o) { return o.value; }) });
      var wrap = el("span", "af-ctl");
      if (spec.label) wrap.appendChild(el("span", "", spec.label));
      var asSelect = spec.type === "select" || (spec.type !== "seg" && real.length > 6);
      var paint;
      if (asSelect) {
        var sel = el("select", "af-select");
        sel.setAttribute("data-af-ctl", key);
        real.forEach(function (o) { var op = el("option", "", o.label != null ? o.label : o.value); op.value = String(o.value); sel.appendChild(op); });
        sel.addEventListener("change", function () { state.set(key, sel.value); });
        paint = function (v) { sel.value = String(v); };
        wrap.appendChild(sel);
        opts.filter(function (o) { return o.ask; }).forEach(function (o) { var b = el("button", "af-btn", "+ " + (o.label || "ask")); b.type = "button"; b.title = "Not computed yet. Ask for it: " + o.ask; b.addEventListener("click", function () { ask(cardEl ? cardEl.id : "", o.ask, b); }); wrap.appendChild(b); });
      } else {
        var seg = el("div", "af-seg");
        seg.setAttribute("data-af-ctl", key);
        seg.setAttribute("role", "group");
        opts.forEach(function (o) {
          var b = el("button", "", o.label != null ? o.label : o.value);
          b.type = "button";
          if (o.ask) { b.setAttribute("data-af-ask", o.ask); b.title = "Not computed yet. Ask for it: " + o.ask; b.addEventListener("click", function () { ask(cardEl ? cardEl.id : "", o.ask, b); }); }
          else { b.setAttribute("data-v", String(o.value)); if (o.title) b.title = o.title; b.addEventListener("click", function () { state.set(key, o.value); }); }
          seg.appendChild(b);
        });
        paint = function (v) { var bs = seg.querySelectorAll("button[data-v]"); for (var i = 0; i < bs.length; i++) bs[i].setAttribute("aria-pressed", bs[i].getAttribute("data-v") === String(v) ? "true" : "false"); };
        wrap.appendChild(seg);
      }
      paint(current);
      state.on(key, function (v) { paint(v); if (spec.onChange) spec.onChange(v); });
      box.appendChild(wrap);
      api[spec.name || key] = { key: key, get: function () { return state.get(key); }, set: function (v) { return state.set(key, v); } };
    });
    return api;
  }
  var toastEl = null, toastTimer = 0;
  function toast(text) {
    if (!toastEl) { toastEl = el("div", "af-toast"); toastEl.setAttribute("role", "status"); doc.body.appendChild(toastEl); }
    toastEl.textContent = text;
    toastEl.classList.add("af-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("af-on"); }, 3200);
  }
  /** Hand the reader's agent a request about a card. In Flux it opens a comment on the card, ready to send. */
  function ask(cardId, text, from) {
    var r = from && from.getBoundingClientRect ? from.getBoundingClientRect() : null;
    toHost("ask", { card: cardId || "", text: String(text || ""), rect: r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null });
    if (hosted) return;
    var line = (cardId ? "On " + cardId + ": " : "") + text;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(line).then(function () { toast("Request copied. Paste it to your agent: " + text); }, function () { toast("Ask your agent: " + text); });
    else toast("Ask your agent: " + text);
  }

  // ------------------------------------------------------------------ Plotly, in the house style
  var tokens = null;
  function token(name) {
    if (!tokens) { tokens = {}; var cs = getComputedStyle(root); ["paper", "card", "ink", "ink-2", "ink-3", "ink-4", "hair", "hair-2", "data", "comp", "null", "ref", "good", "teal", "magenta", "ochre"].forEach(function (k) { tokens[k] = (cs.getPropertyValue("--af-" + k) || "").trim(); }); }
    return tokens[name] || "";
  }
  function rgba(hex, a) { var n = parseInt(String(hex).replace("#", ""), 16); return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")"; }
  function merge(a, b) { var out = {}, k; for (k in a) out[k] = a[k]; for (k in b) out[k] = b[k]; return out; }
  var plotly = {
    font: function () { return { family: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', size: 12.5, color: token("ink-2") }; },
    /** A layout in the house style: transparent ground, no built-in legend (legends sit outside the data), quiet margins. */
    layout: function (extra) {
      return merge({ paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)", font: plotly.font(), showlegend: false, margin: { l: 60, r: 16, t: 10, b: 44 },
        hoverlabel: { bgcolor: token("card"), bordercolor: token("hair-2"), font: { color: token("ink"), size: 12.5 } } }, extra || {});
    },
    axis: function (extra) { return merge({ gridcolor: "#EFEDE3", zerolinecolor: token("hair-2"), linecolor: token("ink-4"), tickcolor: token("ink-4"), ticks: "outside", ticklen: 4, showline: true, automargin: true }, extra || {}); },
    config: { displaylogo: false, responsive: true, displayModeBar: false },
    /** Plotly.react with the house layout and config. */
    plot: function (target, data, layout, config) { return w.Plotly.react($(target), data, plotly.layout(layout), config || plotly.config); },
    token: token,
    rgba: rgba,
    /** A shaded band between two lines (an interval, a null range). */
    band: function (x, lo, hi, color, alpha) {
      return [{ x: x, y: hi, mode: "lines", line: { width: 0 }, hoverinfo: "skip", showlegend: false },
        { x: x, y: lo, mode: "lines", line: { width: 0 }, fill: "tonexty", fillcolor: rgba(color, alpha == null ? 0.2 : alpha), hoverinfo: "skip", showlegend: false }];
    },
    sequential: ["#FFFCF0", "#F8E6B4", "#EFB35E", "#DF702E", "#B53A2B", "#6B1E46", "#2C1340"],
    diverging: ["#174A86", "#4F8DC4", "#B8D3E8", "#F5F2E8", "#F0BE9C", "#D2653A", "#93281E"],
    scale: function (stops) { return stops.map(function (c, i) { return [i / (stops.length - 1), c]; }); },
    /** Mark rows of a heat map (their y values): the selection, drawn the same on every map. */
    markRows: function (gd, ys, opts) {
      gd = $(gd);
      if (!gd || !gd.layout || !w.Plotly) return;
      opts = opts || {};
      var half = opts.half == null ? 0.5 : opts.half, keep = (gd.layout.shapes || []).filter(function (s) { return s.name !== "af-select"; });
      var marks = (ys || []).map(function (y) { return { name: "af-select", type: "rect", xref: "paper", x0: 0, x1: 1, yref: opts.yref || "y", y0: y - half, y1: y + half, line: { color: opts.color || token("comp"), width: 1.6 }, fillcolor: "rgba(0,0,0,0)", layer: "above" }; });
      w.Plotly.relayout(gd, { shapes: keep.concat(marks) });
    },
    /** Mark the points of scatter traces whose customdata is one of `ids`; the rest step back. */
    markPoints: function (gd, ids) {
      gd = $(gd);
      if (!gd || !gd.data || !w.Plotly) return;
      var want = {}; (ids || []).forEach(function (id) { want[String(id)] = 1; });
      var any = ids && ids.length, sel = gd.data.map(function (tr) {
        if (!any || !tr.customdata) return null;
        var hit = []; for (var i = 0; i < tr.customdata.length; i++) if (want[String(tr.customdata[i])]) hit.push(i);
        return hit;
      });
      w.Plotly.restyle(gd, { selectedpoints: sel, "unselected.marker.opacity": any ? 0.22 : 1, "selected.marker.opacity": 1 });
    },
  };
  var b64 = function (text) { return btoa(unescape(encodeURIComponent(text))); };
  /** Pictures of a card's plots, for the app's tray (PNG), or to keep as a plot of the project (SVG). */
  function snapshot(id, format) {
    var c = $(id);
    if (!c) return Promise.resolve([]);
    var jobs = [], plots = c.querySelectorAll(".js-plotly-plot, svg[data-af-plot], canvas[data-af-plot]");
    var labelFor = function (node) { var cell = node.parentElement, lab = cell && cell.querySelector(".af-panel, .panel-label"); return lab ? lab.textContent.replace(/\s+/g, " ").trim().slice(0, 140) : ""; };
    for (var i = 0; i < plots.length && jobs.length < 6; i++) (function (p) {
      var box = p.getBoundingClientRect(), width = Math.round(box.width), height = Math.round(box.height);
      if (width < 20 || height < 20) return;
      if (p.classList.contains("js-plotly-plot") && w.Plotly) {
        var scale = Math.min(2, 1600 / width);
        if (format === "svg") jobs.push(w.Plotly.toImage(p, { format: "svg", width: width, height: height, imageDataOnly: true }).then(function (svg) { return { label: labelFor(p), src: "data:image/svg+xml;base64," + b64(svg), w: width, h: height }; }).catch(function () { return null; }));
        else jobs.push(w.Plotly.toImage(p, { format: "png", width: width, height: height, scale: scale }).then(function (src) { return { label: labelFor(p), src: src, w: width, h: height }; }).catch(function () { return null; }));
      } else if (p.tagName === "CANVAS") {
        try { jobs.push(Promise.resolve({ label: labelFor(p), src: p.toDataURL("image/png"), w: width, h: height })); } catch (e) { /* a tainted canvas */ }
      } else if (p.namespaceURI === "http://www.w3.org/2000/svg") {
        var copy = p.cloneNode(true);
        copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
        copy.setAttribute("width", width); copy.setAttribute("height", height);
        var text = new XMLSerializer().serializeToString(copy);
        jobs.push(Promise.resolve({ label: labelFor(p), src: "data:image/svg+xml;base64," + b64(text), w: width, h: height }));
      }
    })(plots[i]);
    return Promise.all(jobs).then(function (list) { return list.filter(Boolean); });
  }

  // ------------------------------------------------------------------ the pane, outside Flux
  var pane = null, paneBody = null, paneCard = "", paneUnitsOn = false;
  function ensurePane() {
    if (pane) return;
    pane = el("aside", "af-pane");
    pane.setAttribute("aria-label", "Reading");
    var head = el("header");
    head.appendChild(el("span", "af-t", "Reading"));
    var close = el("button", "af-key", "×");
    close.type = "button"; close.title = "Close (Esc)"; close.style.fontSize = "17px";
    close.addEventListener("click", closePane);
    head.appendChild(close);
    paneBody = el("div", "af-pane-body");
    pane.appendChild(head); pane.appendChild(paneBody);
    doc.body.appendChild(pane);
    paneBody.addEventListener("click", function (e) { var a = closest(e.target, "a[data-af-view]"); if (a) { e.preventDefault(); applyView(a.getAttribute("data-af-view")); } });
  }
  function closePane() {
    if (!root.hasAttribute("data-af-pane")) return;
    root.removeAttribute("data-af-pane"); paneCard = ""; paneUnitsOn = false;
    focusCard("", false, false); resizePlots(doc); emit("layout", layoutNow());
  }
  function paneSection(label, cls, text, extra) {
    if (!text) return;
    var lab = el("div", "af-lab " + cls, label);
    if (extra) lab.appendChild(extra);
    paneBody.appendChild(lab);
    paneBody.appendChild(markdown(el("div", "af-md"), text));
  }
  function paneFacts(list) {
    if (!list.length) return;
    paneBody.appendChild(el("div", "af-lab", "Numbers"));
    var dl = el("dl", "af-kv");
    list.forEach(function (f) { dl.appendChild(el("dt", "", f.k)); dl.appendChild(el("dd", "", f.v)); });
    paneBody.appendChild(dl);
  }
  function openReading(id) {
    var c = $(id);
    if (!c) return;
    focusCard(id, false, true);
    if (hosted) { toHost("open", { id: id }); return; }
    ensurePane();
    var wasOpen = root.hasAttribute("data-af-pane");
    root.setAttribute("data-af-pane", "");
    paneCard = id; paneUnitsOn = false;
    renderReading(c);
    if (!wasOpen) { resizePlots(doc); emit("layout", layoutNow()); }
  }
  function rereadPane() { var c = paneCard && root.hasAttribute("data-af-pane") ? $(paneCard) : null; if (c) renderReading(c); }
  function renderReading(c) {
    paneBody.textContent = "";
    var id = c.id, sec = sectionOf(c), n = readNotes(c), t = titleEl(c), r = resultEl(c);
    if (sec) paneBody.appendChild(el("div", "af-where", sectionTitle(sec)));
    paneBody.appendChild(el("h4", "", t ? t.textContent : id));
    if (r) { var p = el("p", "af-result"); p.style.margin = "8px 0 0"; inline(p, r.getAttribute("data-af-src") || r.textContent); paneBody.appendChild(p); }
    var staleMark = function (note) { return note && note.stale ? el("span", "af-mark af-stale", "written before the last rebuild") : null; };
    paneSection("What it shows", "af-shows", n.shows && n.shows.text, staleMark(n.shows));
    paneSection("What I think it means", "af-means", n.means && n.means.text, staleMark(n.means) || (n.means && n.means.confidence ? el("span", "af-mark af-stale", n.means.confidence + " confidence") : null));
    paneSection("How it was computed", "", n.how && n.how.text, staleMark(n.how));
    paneFacts(readFacts(c));
    if (!n.shows && !n.means) paneBody.appendChild(el("p", "af-empty", "This card has no notes yet."));
  }
  function paneUnits(payload) {
    ensurePane();
    var wasOpen = root.hasAttribute("data-af-pane");
    root.setAttribute("data-af-pane", "");
    paneCard = ""; paneUnitsOn = true;
    paneBody.textContent = "";
    paneBody.appendChild(el("div", "af-where", payload.items.length === 1 ? payload.noun : payload.items.length + payload.more + " " + payload.plural));
    payload.items.forEach(function (u) {
      paneBody.appendChild(el("h4", "", u.label));
      if (u.note) paneBody.appendChild(markdown(el("div", "af-md"), u.note));
      if (u.facts.length) { var dl = el("dl", "af-kv"); dl.style.marginBottom = "14px"; u.facts.forEach(function (f) { dl.appendChild(el("dt", "", f.k)); dl.appendChild(el("dd", "", f.v)); }); paneBody.appendChild(dl); }
    });
    if (!wasOpen) { resizePlots(doc); emit("layout", layoutNow()); }
  }
  function paneUnitPanels(panels) {
    if (!paneBody) return;
    panels.forEach(function (p) {
      if (p.label) paneBody.appendChild(el("div", "af-lab", p.label));
      var img = el("img", "af-unit-img"); img.src = p.src; img.width = p.w; img.height = p.h; img.alt = p.label;
      paneBody.appendChild(img);
    });
  }

  // ------------------------------------------------------------------ the page's own clicks
  doc.addEventListener("click", function (e) {
    var ref = closest(e.target, "[data-af-ref]");
    if (ref) {
      var r = parseRef(ref.getAttribute("data-af-ref"));
      var own = closest(ref, "[data-af-card]");
      if (r.kind === "card") { e.preventDefault(); applyView("#" + r.ids[0]); if (hosted) toHost("open", { id: r.ids[0] }); }
      else if (r.kind) select(r.kind, r.ids, { card: own ? own.id : "" });
      return;
    }
    var unit = closest(e.target, "[data-af-unit]");
    if (unit) { var u = parseRef(unit.getAttribute("data-af-unit")), oc = closest(unit, "[data-af-card]"); if (u.kind) select(u.kind, u.ids, { card: oc ? oc.id : "" }); return; }
    var link = closest(e.target, "a[href^='#']");
    if (link && !e.defaultPrevented) {
      // A link to a place in the page goes there without disturbing the view kept in the address.
      var id = decodeURIComponent(link.getAttribute("href").slice(1)), target = id && doc.getElementById(id);
      if (target) { e.preventDefault(); applyView("#" + id); }
      return;
    }
    var c = closest(e.target, "[data-af-card]");
    if (!c) return;
    if (root.hasAttribute("data-af-compact") && !c.hasAttribute("data-af-open") && !closest(e.target, ".af-keys")) { openCard(c); return; }
    if (!hosted && root.hasAttribute("data-af-pane") && c.id && c.id !== paneCard && !closest(e.target, "button, select, input, a")) openReading(c.id);
  });
  var hoverRef = null;
  doc.addEventListener("mouseover", function (e) {
    var ref = closest(e.target, "[data-af-ref], [data-af-unit]");
    if (ref === hoverRef) return;
    hoverRef = ref;
    if (!ref) { hover("", []); return; }
    var r = parseRef(ref.getAttribute("data-af-ref") || ref.getAttribute("data-af-unit"));
    if (r.kind && r.kind !== "card") hover(r.kind, r.ids);
  });
  doc.addEventListener("keydown", function (e) { if (e.key === "Escape" && !hosted && root.hasAttribute("data-af-pane")) closePane(); });

  // ------------------------------------------------------------------ what the app asks of the page
  doc.addEventListener("flux-artifact:host", function (e) {
    var d = e.detail || {};
    if (d.type === "review") {
      review = { fresh: d.fresh || {}, working: d.working || {}, verdicts: d.verdicts || {}, threads: d.threads || {} };
      soon(decorate);
    } else if (d.type === "focus") focusCard(String(d.id || ""), d.reveal === true, d.flash === true);
    else if (d.type === "view") toHost("viewed", { view: String(d.view || ""), ok: applyView(d.view) });
    else if (d.type === "compact") compact(d.on === true);
    else if (d.type === "select") select(String(d.kind || ""), d.ids || [], { silent: d.silent !== false });
    else if (d.type === "hover") hover(String(d.kind || ""), d.ids || []);
    else if (d.type === "snap") snapshot(String(d.id || ""), d.format === "svg" ? "svg" : "png").then(function (images) { toHost("snapshot", { id: String(d.id || ""), images: images }); });
  });

  // ------------------------------------------------------------------ the check
  /** What `flux artifact-check` runs in the page: problems (the page breaks the standard) and warnings. */
  function selfcheck() {
    var problems = errors.map(function (e) { return "script error: " + e; }), warnings = [], seen = {};
    var all = cards();
    if (!all.length) problems.push("the page has no cards (elements with data-af-card)");
    all.forEach(function (c) {
      var name = c.id ? "#" + c.id : "a card without an id";
      if (!c.id) { problems.push("a card has no id: every card needs a stable, named id"); return; }
      if (seen[c.id]) problems.push(name + ": the id is used twice");
      seen[c.id] = 1;
      if (/^(c|card|fig)-?\d+$/.test(c.id)) warnings.push(name + ": the id is a number; name it for what it shows (ids are addresses that must survive a card being added before it)");
      var t = titleEl(c), r = resultEl(c), n = readNotes(c);
      if (!t || !t.textContent.trim()) problems.push(name + ": no title");
      if (!r || !r.textContent.trim()) problems.push(name + ": no result sentence (fluxArtifact.card(id, {result}) or an element with class af-result)");
      if (!n.shows || !n.shows.text.trim()) problems.push(name + ': no "shows" note (what the plot is and what it literally shows)');
      if (!n.means || !n.means.text.trim()) warnings.push(name + ': no "means" note (what you think it says)');
      NOTE_KINDS.forEach(function (k) { if (n[k] && n[k].stale) warnings.push(name + ': the "' + k + '" note was written before the last rebuild of its data'); });
      var open = !root.hasAttribute("data-af-compact") || c.hasAttribute("data-af-open");
      var plots = c.querySelectorAll(".af-plot, .plot, [data-af-plot]");
      for (var i = 0; open && i < plots.length; i++) {
        var p = plots[i], box = p.getBoundingClientRect();
        if (closest(p, "[hidden]") || !p.getClientRects().length) continue;
        if (closest(p.parentElement, ".af-plot, .plot, [data-af-plot]")) continue; // the drawing inside a container already counted
        if (!p.children.length || box.height < 8) problems.push(name + ": the plot " + (p.id ? "#" + p.id : "(no id)") + " is empty");
        if (!p.id) warnings.push(name + ": a plot container has no id");
      }
    });
    var refs = doc.querySelectorAll("[data-af-ref]");
    for (var i = 0; i < refs.length; i++) {
      var r = parseRef(refs[i].getAttribute("data-af-ref"));
      if (r.kind === "card") { if (!doc.getElementById(r.ids[0])) problems.push('a link names the card "' + r.ids[0] + '", which is not on the page'); }
      else if (!unitDefs[r.kind]) warnings.push('a live number names the unit kind "' + r.kind + '", which the page has not defined (fluxArtifact.units.define)');
    }
    var lists = doc.querySelectorAll("[data-af-findings]");
    for (var f = 0; f < lists.length; f++) (lists[f].getAttribute("data-af-findings") || "").split(/[\s,]+/).filter(Boolean).forEach(function (id) {
      var c = doc.getElementById(id);
      if (!c || !c.hasAttribute("data-af-card")) problems.push('the findings list names the card "' + id + '", which is not on the page');
    });
    var ids = doc.querySelectorAll("[data-af-section]:not([hidden])");
    for (var s = 0; s < ids.length; s++) if (!ids[s].id) problems.push("a section has no id");
    if (!doc.querySelector("[data-af-page]")) warnings.push("no element is marked data-af-page (the hero: title, lede, findings)");
    return { ok: !problems.length, kit: VERSION, cards: all.length, sections: ids.length, problems: problems, warnings: warnings };
  }

  var api = {
    version: VERSION, hosted: hosted, on: on, ready: ready, state: state, applyView: applyView,
    card: card, notes: notes, cards: function () { return cards().map(function (c) { return c.id; }); }, refresh: function () { soon(decorate); toHost("refresh"); },
    focus: focusCard, read: openReading, closeReading: closePane, compact: compact,
    units: units, select: select, hover: hover, controls: controls, ask: ask, toast: toast,
    plotly: plotly, snapshot: snapshot, markdown: markdown, selfcheck: selfcheck,
  };
  w.fluxArtifact = api;

  ready(function () {
    try { if (localStorage.getItem("fluxArtifact.compact") === "1" && !hosted) root.setAttribute("data-af-compact", ""); } catch (e) { /* no storage */ }
    decorate();
    toHost("hello", { kit: VERSION });
  });
  w.addEventListener("load", function () { soon(decorate); });
})();
