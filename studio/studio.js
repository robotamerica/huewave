(() => {
  const $ = q => document.querySelector(q);
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const k in props) {
      if (k.startsWith("on")) n.addEventListener(k.slice(2), props[k]);
      else if (k === "class") n.className = props[k];
      else if (k in n && k !== "list") n[k] = props[k];
      else n.setAttribute(k, props[k]);
    }
    n.append(...kids.filter(k => k != null)); return n;
  };
  const press = (b, v) => b.setAttribute("aria-pressed", String(!!v));
  const store = {
    get(k, d) { try { const v = localStorage.getItem("huewave/" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("huewave/" + k, JSON.stringify(v)); return true; } catch { return false; } }
  };
  const app = window.Huewave || null;
  const { clamp, SCENES } = HW;
  const today = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
  const newId = () => "h" + Date.now().toString(36);
  const newSeed = () => Math.floor(Math.random() * 1e6) + 1;

  const MOODS = [["b", "💙😄🌊☀️🫧"], ["r", "❤️‍🔥⚡🔥🎛️🧠"], ["g", "🌿💚🪴🔊🕊️"], ["p", "💜🌀🌌🧬🕯️"], ["y", "🧡✨🤖🌻🌞"], ["k", "🌑🌫️💤🤍👻"]]
    .map(([k, s]) => [k, [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(s)].map(x => x.segment)]);
  const family = hex => { const { h, s, l } = HW.hexToHsl(hex); if (l < .18 || s < .14) return "k"; const d = h * 360; return d < 22 || d >= 335 ? "r" : d < 72 ? "y" : d < 168 ? "g" : d < 255 ? "b" : "p"; };

  // ---------- state ----------
  let S, sel = 1, scene = "A", tab = "grid", tool = "draw", zoom = 16, page = 0, rec = false, tracing = false, linked = store.get("linked", true), energy = store.get("energy", .4), groove = "auto";
  let past = [], future = [], snap = "";
  const player = new HW.Player();
  const cur = () => S.loop.tracks[sel] || S.loop.tracks[0];
  const colors = () => { const { h } = HW.hexToHsl(S.hex); return [0, .5, .08, .42, -.09, .16, .58, -.17].map((o, i) => HW.hslToHex(h + o, i % 2 ? .62 : .78, .68)); };

  function serial() { return JSON.stringify({ ...S, loop: HW.pack(S.loop) }); }
  function hydrate(p) { return { id: p.id || newId(), date: p.date || today(), hex: (p.hex || "#6bcb77").toLowerCase(), moods: p.moods || [], note: p.note || "", share: !!p.share, live: !!p.live, loop: HW.normalize(p.loop) }; }
  function commit() {
    const s = serial(); if (s === snap) return;
    if (snap) { past.push(snap); if (past.length > 80) past.shift(); }
    future = []; snap = s; store.set("draft", JSON.parse(s)); syncHistory();
  }
  function travel(from, to) { if (!from.length) return; if (taking) take(false); to.push(snap); snap = from.pop(); S = hydrate(JSON.parse(snap)); store.set("draft", JSON.parse(snap)); sound(); draw(); syncHistory(); }
  function syncHistory() { $("#undo").disabled = !past.length; $("#redo").disabled = !future.length; }
  function sound() { player.load(S.loop, S.hex); }
  function open(p, fresh) { if (S && taking) take(false); S = hydrate(p); if (fresh) { past = []; future = []; } sel = Math.min(sel, Math.max(0, S.loop.tracks.length - 1)); scene = "A"; page = 0; sound(); commit(); draw(); }

  let toastT; function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2600); }

  // ---------- colour ----------
  function tint(shown = S.hex) {
    const { h, s, l } = HW.hexToHsl(shown), r = document.documentElement.style;
    const n = parseInt(shown.slice(1), 16), lin = [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
    const lum = .2126 * lin[0] + .7152 * lin[1] + .0722 * lin[2], night = lum < .18;
    r.setProperty("--hue", shown); r.setProperty("--ink", night ? "#f5f3ea" : "#0b0b0c");
    r.setProperty("--bg", HW.hslToHex(h, s * .3, .055)); r.setProperty("--bg2", HW.hslToHex(h, s * .28, .1)); r.setProperty("--sel", colors()[sel] || shown);
    $(".sky").classList.toggle("night", night);
    if (l < .16) r.setProperty("--ink", "#f5f3ea");
  }
  function setHex(hex, live) {
    S.hex = hex.toLowerCase();
    if (linked) { const t = HW.tuningFor(S.hex); S.loop.mode = t.mode; S.loop.base = t.base; }
    sound(); tint(); syncSky(); if (!live) { drawMoods(); commit(); drawTracks(); drawPanel(); }
  }
  function syncSky() {
    const hx = $("#hex"); if (document.activeElement !== hx) hx.value = S.hex;
    const { s } = HW.hexToHsl(S.hex); $("#sat").value = s * 100; fill($("#sat"));
    $("#date").value = S.date; $("#tune").textContent = S.loop.base.replace(/-?\d+$/, "") + " " + S.loop.mode.replace("_", " ");
    $("#untrace").hidden = !S.loop.stroke;
    if (app) app.tint(S.hex);
  }
  function clearTrace() {
    delete S.loop.stroke; strokeNow = null; shown = ""; sound(); commit(); tint(); syncSky(); skyDirty = true; if (tab === "air") drawPanel(); toast("drawing cleared");
  }
  const fill = i => i.style.setProperty("--v", ((i.value - i.min) / (i.max - i.min) * 100) + "%");
  function drawMoods() {
    const f = family(S.hex), list = [...MOODS].sort((a, b) => (b[0] === f) - (a[0] === f)).flatMap(x => x[1]);
    const chosen = S.moods.filter(m => !list.slice(0, 5).includes(m)), order = [...new Set([...chosen, ...list])];
    $("#moods").replaceChildren(...order.map(m => { const b = el("button", { onclick() { S.moods = S.moods.includes(m) ? S.moods.filter(x => x !== m) : [...S.moods, m].slice(-3); $("#moods").querySelectorAll("button").forEach(x => press(x, S.moods.includes(x.textContent))); commit(); } }, m); press(b, S.moods.includes(m)); return b; }));
  }

  const sky = $("#sky"), sx = sky.getContext("2d"); let marks = [], skyDirty = true, drag = null, strokeNow = null;
  let hslHold = null;
  sky.addEventListener("pointerdown", e => { sky.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY }; const c = HW.hexToHsl(S.hex); hslHold = { ...c, h: c.s ? c.h : hslHold?.h ?? 0 }; if (tracing) strokeNow = pt(e); });
  const pt = e => { const r = sky.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)].map(v => Math.round(v * 100) / 100); };
  sky.addEventListener("pointermove", e => {
    if (!drag) return;
    if (tracing) { strokeNow = pt(e); return; }
    const r = sky.getBoundingClientRect();
    setHex(HW.hslToHex(hslHold.h + (e.clientX - drag.x) / r.width * .55, hslHold.s, clamp(hslHold.l - (e.clientY - drag.y) / r.height * .8, .05, .95)), true); skyDirty = true;
  });
  const skyEnd = () => { if (!drag) return; drag = null; strokeNow = null; if (!tracing) setHex(S.hex); else commit(); };
  sky.addEventListener("pointerup", skyEnd); sky.addEventListener("pointercancel", skyEnd);
  sky.addEventListener("keydown", e => {
    const d = { ArrowLeft: [-.015, 0], ArrowRight: [.015, 0], ArrowUp: [0, .03], ArrowDown: [0, -.03] }[e.key]; if (!d) return;
    e.preventDefault(); e.stopPropagation(); const c = HW.hexToHsl(S.hex); setHex(HW.hslToHex(c.h + d[0], c.s, clamp(c.l + d[1], .05, .95)));
  });

  player.onnote = n => { marks.push(n); if (marks.length > 240) marks.splice(0, 80); };
  let steps = [];
  player.onstep = (n, time, sc, real) => {
    steps.push([n, time, sc, real]); if (taking) sweep(real);
    if (tracing && strokeNow) { const len = S.loop.bar * S.loop.bars * 2; if (!S.loop.stroke || S.loop.stroke.length !== len) S.loop.stroke = Array.from({ length: len }, () => [.5, .5]); S.loop.stroke[n % len] = strokeNow; $("#untrace").hidden = false; }
  };
  let nowTrue = 0, nowStep = -1, nowScene = "A", shown = "";
  const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
  function frame() {
    requestAnimationFrame(frame);
    const T = player.ctx ? player.ctx.currentTime - (player.ctx.outputLatency || 0) : 0;
    let moved = false; while (steps.length && steps[0][1] <= T) { const s = steps.shift(); nowStep = s[0]; nowScene = s[2]; nowTrue = s[3]; moved = true; }
    if (moved) {
      if (!player.hold && nowScene !== scene && !drag2) { scene = nowScene; syncScenes(); drawMinis(); drawGrid(); }
      syncScenes(); drawMinis(); if (tab === "grid") drawGrid();
      if (S.loop.moves) motor(); if (taking) syncMoves();
      const p = S.loop.stroke && S.loop.stroke[nowStep % S.loop.stroke.length], c = p ? HW.strokeColor(S.hex, p) : S.hex; if (c !== shown) { shown = c; tint(c); skyDirty = true; }
    }
    if (player.playing || marks.length || skyDirty) paintSky(T);
  }
  function size(c, h) { const r = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, hh = h || c.clientHeight; if (c.width !== Math.round(w * r) || c.height !== Math.round(hh * r)) { c.width = Math.round(w * r); c.height = Math.round(hh * r); } const x = c.getContext("2d"); x.setTransform(r, 0, 0, r, 0, 0); return [x, w, hh]; }
  function paintSky(T) {
    skyDirty = false; const [x, w, h] = size(sky), base = player.playing && shown ? shown : S.hex, c = HW.hexToHsl(base);
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, HW.hslToHex(c.h + .015, c.s, clamp(c.l + .045, 0, 1))); g.addColorStop(1, HW.hslToHex(c.h - .02, c.s, clamp(c.l - .05, 0, 1))); x.fillStyle = g; x.fillRect(0, 0, w, h);
    marks = marks.filter(m => T - m.time < 1.8);
    if (!calm) for (const m of marks) {
      const a = T - m.time; if (a < 0) continue; const k = a / 1.8, fade = Math.pow(1 - k, 2) * m.vel;
      const lift = c.l > .55 ? -.2 : .2;
      if (m.drum) { x.fillStyle = HW.hslToHex(c.h, c.s, clamp(c.l + lift * .8, 0, 1)); x.globalAlpha = fade * .55; const bw = w / 8, sh = h * (.1 + .5 * fade); x.fillRect(m.row * bw, h - sh, bw - 1, sh); }
      else {
        const px = w * (.1 + .8 * ((m.row * .137 + m.track * .27) % 1)), py = h * (.86 - .72 * clamp((m.row + m.track * 2) / 20, 0, 1)), r = (m.track === 1 ? 46 : m.track === 2 ? 74 : 20) * (1 + k * 2.4);
        x.globalAlpha = fade * .8; x.strokeStyle = x.fillStyle = HW.hslToHex(c.h + (m.track - 2) * .05, clamp(c.s + .1, 0, 1), clamp(c.l + lift * (m.track % 2 ? 1 : 1.4), .04, .97));
        x.beginPath(); x.arc(px, py, r, 0, 7); if (m.track > 2) x.fill(); else { x.lineWidth = 2 + fade * 9; x.stroke(); }
      }
    }
    x.globalAlpha = 1;
    if (S.loop.stroke) {
      x.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue("--ink"); x.globalAlpha = .55; x.lineWidth = 1.5; x.beginPath(); S.loop.stroke.forEach((p, i) => x[i ? "lineTo" : "moveTo"](p[0] * w, p[1] * h)); x.stroke();
      if (player.playing && nowStep >= 0) { const p = S.loop.stroke[nowStep % S.loop.stroke.length]; x.globalAlpha = 1; x.fillStyle = x.strokeStyle; x.beginPath(); x.arc(p[0] * w, p[1] * h, 6, 0, 7); x.fill(); } x.globalAlpha = 1;
    }
  }

  // ---------- recording moves ----------
  let taking = false; const latch = new Map();
  const heard = () => { const d = 60 / S.loop.bpm / 4; return Math.max(0, Math.floor(player.step + (player.ctx.currentTime - player.next) / d)); };
  const lanes = () => (S.loop.moves && S.loop.moves.lanes) || {};
  function write(key, val, prev, step) {
    const m = S.loop.moves = S.loop.moves || { len: Math.min(512, S.loop.bar * S.loop.bars * S.loop.song.length), lanes: {} };
    const a = m.lanes[key] = m.lanes[key] || [[0, prev]], s = step % m.len, i = a.findIndex(e => e[0] >= s);
    if (i >= 0 && a[i][0] === s) a[i][1] = val; else if (i < 0) a.push([s, val]); else a.splice(i, 0, [s, val]);
    $("#unmove").hidden = false;
  }
  function move(key, val, prev, keep) {
    if (!taking || !player.playing || !HW.LANE.test(key)) return;
    const num = v => typeof v === "boolean" ? +v : typeof v === "number" ? Math.round(v * 100) / 100 : v;
    write(key, num(val), num(prev), heard()); player.touch.add(key);
    if (!latch.has(key)) latch.set(key, { from: player.step, keep });
  }
  const release = key => { if (latch.get(key)?.keep) return; latch.delete(key); player.touch.delete(key); };
  function sweep(n) {
    const m = S.loop.moves; if (!m) return;
    for (const [key, o] of latch) {
      if (n <= o.from) continue;
      if (n >= o.from + m.len - 4) { if (o.keep) { latch.delete(key); player.touch.delete(key); } continue; }
      const a = m.lanes[key]; if (!a) continue; const s = n % m.len, i = a.findIndex(e => e[0] === s);
      if (i >= 0) { if (s === 0) a[0][1] = a.at(-1)[1]; else a.splice(i, 1); }
    }
  }
  function dropLane(key) {
    const l = S.loop, a = lanes()[key]; if (!a) return; const v = a[0][1], [o, p] = key.split(":"); delete l.moves.lanes[key];
    const t = l.tracks.find(x => x.id === o); if (o === "fx") l.fx[p] = v; else if (o === "loop") l[p] = v; else if (t) { if (p.startsWith("p.")) t.p[p.slice(2)] = v; else t[p] = p === "mute" || p === "solo" ? !!v : v; }
    if (!Object.keys(l.moves.lanes).length) delete l.moves;
  }
  function clearMoves(keys) { keys.forEach(dropLane); sound(); commit(); syncMoves(); drawTracks(); drawPanel(); toast("moves cleared. undo brings them back"); }
  async function take(on) {
    if (on === taking) return; taking = on;
    if (on && !player.playing) await toggle();
    if (!on) { latch.clear(); player.touch.clear(); if (lanes().scene) player.hold = null; commit(); sound(); syncScenes(); drawPanel(); if (S.loop.moves) toast("moves saved in the loop"); }
    syncMoves();
  }
  function syncMoves() {
    const b = $("#moves"), m = S.loop.moves, len = m ? m.len : S.loop.bar * S.loop.bars * S.loop.song.length; press(b, taking);
    b.textContent = taking ? `■ bar ${Math.floor((Math.max(0, nowTrue) % len) / S.loop.bar) + 1}/${Math.ceil(len / S.loop.bar)}` : "● record moves"; $("#unmove").hidden = !m || taking;
  }
  function motor() {
    const e = player.eff; if (!e || !S.loop.moves) return;
    document.querySelectorAll(".sl[data-key]").forEach(d => {
      const k = d.dataset.key; if (!lanes()[k] || player.touch.has(k)) return; const [o, p] = k.split(":"), t = e.loop.tracks.find(x => x.id === o);
      const v = o === "fx" ? e.loop.fx[p] : o === "loop" ? e.loop[p] : t && (p.startsWith("p.") ? t.p[p.slice(2)] : t[p]); if (v != null) d.motor(v);
    });
    document.querySelectorAll(".trk").forEach((r, i) => { const t = e.loop.tracks[i]; if (!t) return; r.classList.toggle("off", t.mute); const b = r.querySelectorAll(".ops button"); press(b[0], t.mute); press(b[1], t.solo); });
  }
  player.oncue = (sc, n) => { if (taking) { write("scene", sc, player.lastScene || "", n); if (!latch.has("scene")) latch.set("scene", { from: n, keep: true }); } player.lastScene = sc; };

  // ---------- scenes + tracks ----------
  function syncScenes() {
    document.querySelectorAll("#scenes button").forEach(b => { b.classList.toggle("on", b.textContent === scene); b.classList.toggle("cue", player.cue === b.textContent && b.textContent !== nowScene); });
    press($("#songBtn"), !player.hold && (!player.cue || player.cue === "song"));
  }
  $("#scenes").append(...SCENES.map(s => el("button", { onclick() { scene = s; if (player.playing) player.cue = s; else player.hold = s; page = 0; syncScenes(); drawMinis(); drawPanel(); } }, s)));
  $("#songBtn").onclick = () => { if (player.playing) player.cue = "song"; else { player.hold = null; player.cue = null; } syncScenes(); };
  $("#song").onchange = e => { S.loop.song = e.target.value.toUpperCase().replace(/[^A-D]/g, "") || "A"; e.target.value = S.loop.song; commit(); };

  function drawTracks() {
    const cs = colors(), box = $("#tracks");
    box.replaceChildren(...S.loop.tracks.map((t, i) => {
      const op = (label, title, on, fn) => { const b = el("button", { title, "aria-label": title + " " + t.eng, onclick(e) { fn(); commit(); sound(); drawTracks(); } }, label); press(b, on); return b; };
      const flip = k => () => { const key = t.id + ":" + k, was = t[k]; if (taking) { const e = player.eff && player.eff.loop.tracks[i]; const v = !(e && lanes()[key] && !player.touch.has(key) ? e[k] : was); move(key, v, was, true); t[k] = v; } else { if (lanes()[key]) { const e = player.playing && player.eff ? player.eff.loop.tracks[i][k] : was; dropLane(key); t[k] = !e; syncMoves(); toast("that move is cleared. undo brings it back"); } else t[k] = !was; } };
      const row = el("div", { class: "trk" + (i === sel ? " sel" : "") + (t.mute ? " off" : "") },
        el("button", { class: "name", onclick() { pick(i); } }, t.eng === "drums" ? t.kit : t.eng),
        el("button", { class: "mini", "aria-label": "edit " + t.eng, onclick() { pick(i); } }, el("canvas")),
        el("div", { class: "ops" }, op("m", "mute", t.mute, flip("mute")), op("s", "solo", t.solo, flip("solo")), op(t.lock ? "●" : "○", "keep when growing", t.lock, () => t.lock = !t.lock)));
      row.style.setProperty("--c", cs[i]); return row;
    }), S.loop.tracks.length < 8 ? el("button", { class: "add", onclick() { S.loop.tracks.push(HW.newTrack("pluck", { oct: 1 })); sel = S.loop.tracks.length - 1; tab = "sound"; sound(); commit(); draw(); } }, "+ add a voice") : "");
    drawMinis();
  }
  function pick(i) { sel = i; page = 0; tint(shown && player.playing ? shown : S.hex); drawTracks(); drawPanel(); }
  function drawMinis() {
    const cs = colors(); document.querySelectorAll(".trk .mini canvas").forEach((c, i) => {
      const t = S.loop.tracks[i]; if (!t) return; const [x, w, h] = size(c, 36), rows = t.eng === "drums" ? 8 : 15, cw = w / t.len; x.clearRect(0, 0, w, h);
      if (player.playing && nowStep >= 0) { x.fillStyle = "#ffffff1c"; x.fillRect(Math.floor(nowStep * t.div) % t.len * cw, 0, Math.max(2, cw), h); }
      x.fillStyle = cs[i]; for (const n of t.notes[scene]) { x.globalAlpha = .3 + n[3] * .7; x.fillRect(n[0] * cw, h - 4 - (n[1] + 1) / rows * (h - 8), Math.max(2, Math.min(cw * n[2], w - n[0] * cw) - 1), 3); } x.globalAlpha = 1;
    });
  }

  // ---------- panels ----------
  const TABS = ["grid", "sound", "keys", "mix", "air", "words"];
  $("#tabs").append(...TABS.map(t => el("button", { role: "tab", onclick() { tab = t; drawPanel(); } }, t)));
  function slider(key, label, get, set, min = 0, max = 1, step = .01, show = v => Math.round(v * 100)) {
    const off = () => release(key);
    const out = el("output", {}, String(show(get()))), i = el("input", { type: "range", min, max, step, oninput() { const was = get(); move(key, +i.value, was); if (!taking && lanes()[key]) player.touch.add(key); set(+i.value); fill(i); out.textContent = show(+i.value); sound(); }, onchange() { off(); player.touch.delete(key); commit(); }, onpointerup: () => { off(); if (!taking) player.touch.delete(key); }, onpointercancel: off }); i.value = get(); fill(i);
    const has = lanes()[key], name = el("span", has ? { class: "moved", title: "recorded. tap to clear this move", onclick(e) { e.preventDefault(); clearMoves([key]); } } : {}, (has ? "● " : "") + label), box = el("label", { class: "sl", "data-key": key }, name, i, out);
    box.motor = v => { i.value = v; fill(i); out.textContent = show(v); }; return box;
  }
  const choose = (label, opts, val, fn) => { const s = el("select", { "aria-label": label, onchange() { fn(s.value); sound(); commit(); draw(); } }, ...opts.map(o => el("option", { value: Array.isArray(o) ? o[0] : o }, Array.isArray(o) ? o[1] : String(o).replace("_", " ")))); s.value = String(val); return s; };
  const field = (label, node) => el("label", { class: "field" }, label, node);

  const PANELS = {
    grid(p, t) {
      const tools = [["draw", "draw"], ["loud", "loud"], ["chance", "chance"], ["roll", "roll"], ["nudge", "nudge"], ["hold", "hold"]];
      const pages = Math.max(1, Math.ceil(t.len / zoom)); page = Math.min(page, pages - 1);
      p.append(el("div", { class: "tools", role: "group", "aria-label": "tools" }, ...tools.map(([k, n]) => { const b = el("button", { onclick() { tool = k; drawPanel(); } }, n); press(b, tool === k); return b; })),
        el("div", { class: "gridwrap" }, el("canvas", { id: "grid", tabIndex: 0, "aria-label": "step grid. arrows move, enter toggles" })),
        el("p", { class: "hint" }, { draw: t.eng === "drums" ? "tap or paint. tap again to clear" : "tap a step, pull right to hold it longer", loud: "tap a note: loud, medium, soft", chance: "tap a note: always, then 75, 50, 25%", roll: "tap a note to split it in 2, 3, or 4", nudge: "tap a note: late, early, on time", hold: "tap a note: 1, 2, 4, or 8 steps" }[tool]),
        el("div", { class: "tools" },
          pages > 1 ? el("button", { onclick() { page = (page + 1) % pages; drawPanel(); } }, `part ${page + 1}/${pages}`) : null,
          choose("steps shown", [[8, "show 8"], [16, "show 16"], [32, "show 32"]], zoom, v => { zoom = +v; page = 0; }),
          choose("length", [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20, 24, 28, 32, 48, 64].concat([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20, 24, 28, 32, 48, 64].includes(t.len) ? [] : [t.len]).map(n => [n, n + " steps"]), t.len, v => { t.len = +v; }),
          choose("speed", [[.5, "half time"], [1, "normal"], [2, "double"]], t.div, v => { t.div = +v; }),
          el("button", { onclick() { const r = HW.growPart(t.role || (t.eng === "drums" ? "drums" : "lead"), S.loop.groove || (groove === "auto" ? "lofi" : groove), HW.rng(newSeed()), energy, S.loop.bar); t.notes[scene] = r.notes[scene].filter(n => n[0] < (t.len = Math.max(t.len, r.len))); sound(); commit(); draw(); } }, "regrow part"),
          el("button", { onclick() { const n = t.len; t.notes[scene].forEach(q => q[0] = (q[0] + 1) % n); commit(); drawGrid(); drawMinis(); } }, "shift →"),
          choose("copy scene", [["", "copy to…"], ...SCENES.filter(s => s !== scene)], "", v => { if (v) { S.loop.tracks.forEach(x => x.notes[v] = JSON.parse(JSON.stringify(x.notes[scene]))); toast(`scene ${scene} copied to ${v}`); } }),
          el("button", { onclick() { t.notes[scene] = []; commit(); drawGrid(); drawMinis(); } }, "clear")));
      wireGrid($("#grid")); drawGrid();
    },
    sound(p, t) {
      p.append(el("div", { class: "voices", role: "group", "aria-label": "engine" }, ...Object.keys(HW.VOICES).map(k => { const b = el("button", { onclick() { if (t.eng === k) return; const was = t.eng === "drums"; if (was !== (k === "drums")) { t.notes = { A: [], B: [], C: [], D: [] }; t.role = null; t.follow = k !== "drums"; } t.eng = k; sound(); commit(); draw(); hear(); } }, k); press(b, t.eng === k); return b; })));
      const names = HW.VOICES[t.eng], c = el("div", { class: "cols" });
      for (const k of ["tone", "bite", "shape", "attack", "decay", "move", "rate"]) if (!(t.eng === "drums" && k === "attack")) c.append(slider(t.id + ":p." + k, names[k] || { attack: "swell", decay: "length", move: "drift", rate: "drift rate" }[k], () => t.p[k], v => t.p[k] = v));
      c.addEventListener("change", () => { if (!player.playing) hear(); });
      p.append(c, el("div", { class: "cols" },
        t.eng === "drums" ? field("kit", choose("kit", Object.keys(HW.KITS), t.kit, v => { t.kit = v; setTimeout(hear); })) : field("chord", choose("chord", [[0, "single"], [1, "triad"], [2, "seventh"], [3, "fifth"], [4, "octave"]], t.chord, v => { t.chord = +v; setTimeout(hear); })),
        field("octave", choose("octave", [-2, -1, 0, 1, 2, 3], t.oct, v => t.oct = +v)),
        t.eng === "drums" ? null : field("changes", choose("follow chord changes", [["true", "follow"], ["false", "stay put"]], t.follow, v => t.follow = v === "true"))),
        el("div", { class: "row" }, el("button", { onclick() { for (const k in t.p) t.p[k] = Math.round(clamp(t.p[k] + (Math.random() - .5) * .5, 0, 1) * 100) / 100; sound(); commit(); drawPanel(); hear(); } }, "shake the sound"),
          S.loop.tracks.length > 1 ? el("button", { onclick() { S.loop.tracks.splice(sel, 1); sel = Math.max(0, sel - 1); sound(); commit(); draw(); } }, "remove voice") : null));
    },
    keys(p, t) {
      const drum = t.eng === "drums", n = drum ? 8 : 15, sc = HW.MODES[S.loop.mode].length;
      const pads = el("div", { class: "pads" + (drum ? " drum" : "") }, ...Array.from({ length: n }, (_, i) => { const b = el("button", { class: !drum && i % sc === 0 ? "root" : "", "data-row": i }, drum ? HW.KITS[t.kit][i].name : HW.noteName(HW.rowMidi(S.loop, t, i))); return b; }));
      const held = new Map(), hit = e => { const b = document.elementFromPoint(e.clientX, e.clientY)?.closest(".pads button"); const last = held.get(e.pointerId); if (b && b !== last) { last?.classList.remove("hit"); b.classList.add("hit"); held.set(e.pointerId, b); strike(+b.dataset.row, e.pressure > 0 && e.pointerType === "pen" ? clamp(e.pressure * 1.3, .3, 1) : .85); } };
      pads.onpointerdown = e => { e.preventDefault(); hit(e); }; pads.onpointermove = e => { if (held.has(e.pointerId)) hit(e); };
      const up = e => { held.get(e.pointerId)?.classList.remove("hit"); if (held.delete(e.pointerId) && rec) commit(); }; pads.onpointerup = up; pads.onpointercancel = up; pads.onpointerleave = up;
      pads.addEventListener("click", e => { if (e.detail === 0 && e.target.dataset.row) strike(+e.target.dataset.row, .85); });
      const r = el("button", { onclick() { rec = !rec; press(r, rec); if (rec && !player.playing) toggle(); } }, "record into " + scene); press(r, rec);
      const PUNCH = [["low", "underwater"], ["high", "thin"], ["stutter", "stutter"], ["echo", "throw"], ["crush", "crush"], ["oct", "octave up"]];
      p.append(el("div", { class: "row" }, r), el("h4", {}, "every pad is in key"), pads, el("h4", {}, "hold to bend the whole loop"),
        el("div", { class: "punch" }, ...PUNCH.map(([k, name]) => { let down = false, at = 0; const key = "bend:" + k, on = v => { if (v === down) return; down = v; b.classList.toggle("hit", v); if (taking && player.playing) { if (v) { at = heard(); move(key, 1, 0); } else { write(key, 0, 0, Math.max(at + 1, heard())); release(key); } } player.punch(k, v); }; const b = el("button", { onpointerdown(e) { b.setPointerCapture(e.pointerId); on(true); }, onpointerup() { on(false); }, onpointercancel() { on(false); }, onkeydown(e) { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); e.stopPropagation(); on(true); } }, onkeyup(e) { on(false); }, onblur() { on(false); } }, name); return b; })));
    },
    mix(p, t) {
      const cs = colors();
      p.append(...S.loop.tracks.map((x, i) => { const d = el("div", {}, el("h4", {}, x.eng === "drums" ? x.kit : x.eng), el("div", { class: "cols" }, slider(x.id + ":lvl", "level", () => x.lvl, v => x.lvl = v), slider(x.id + ":pan", "side", () => x.pan, v => x.pan = v, -1, 1, .02, v => Math.abs(v) < .02 ? "·" : (v < 0 ? "l" : "r") + Math.round(Math.abs(v) * 50)), slider(x.id + ":echo", "echo", () => x.echo, v => x.echo = v), slider(x.id + ":space", "space", () => x.space, v => x.space = v))); d.style.setProperty("--t", cs[i]); return d; }));
    },
    air(p) {
      const l = S.loop, f = l.fx;
      p.append(el("div", { class: "cols" }, slider("", "tempo", () => l.bpm, v => l.bpm = v, 40, 200, 1, v => v), slider("loop:swing", "swing", () => l.swing, v => l.swing = v, 0, .6), slider("loop:wander", "wander", () => l.wander, v => l.wander = v), slider("fx:drive", "grit", () => f.drive, v => f.drive = v), slider("fx:crush", "crush", () => f.crush, v => f.crush = v), slider("fx:dust", "dust", () => f.dust, v => f.dust = v), slider("fx:wow", "wobble", () => f.wow, v => f.wow = v), slider("fx:pump", "breathe", () => f.pump, v => f.pump = v), slider("", "room", () => f.size, v => f.size = v, 0, 1, .1), slider("fx:feedback", "echo tail", () => f.feedback, v => f.feedback = v, 0, .9)),
        el("div", { class: "cols" },
          field("echo time", choose("echo time", [[.25, "1/16"], [.333, "1/8 triplet"], [.5, "1/8"], [.75, "dotted 1/8"], [1, "1/4"], [1.5, "dotted 1/4"]], f.time, v => f.time = +v)),
          field("key", choose("key", HW.NAMES, HW.noteName(HW.toMidi(l.base)).replace(/-?\d+$/, ""), v => { l.base = v + "2"; unlink(); })),
          field("scale", choose("scale", Object.keys(HW.MODES), l.mode, v => { l.mode = v; unlink(); })),
          field("beat", choose("beat", [[16, "in four"], [12, "in three"]], l.bar, v => l.bar = +v)),
          field("scene", choose("scene length", [[1, "1 bar"], [2, "2 bars"], [4, "4 bars"]], l.bars, v => l.bars = +v))),
        el("h4", {}, "chord changes, one per bar"),
        el("div", { class: "prog" }, ...l.prog.map((d, i) => choose("bar " + (i + 1), ["1", "2", "3", "4", "5", "6", "7"].map((n, j) => [j, n]), d, v => l.prog[i] = +v)),
          l.prog.length < 8 ? el("button", { "aria-label": "add a bar", onclick() { l.prog.push(0); commit(); drawPanel(); } }, "+") : null, l.prog.length > 1 ? el("button", { "aria-label": "remove a bar", onclick() { l.prog.pop(); commit(); drawPanel(); } }, "−") : null),
        l.stroke ? el("div", { class: "row", style: "margin-top:16px" }, el("button", { onclick: clearTrace }, "erase colour trace")) : "");
    },
    words(p, t) {
      const box = el("textarea", { id: "words", spellcheck: false, value: toText(t, scene) }), msg = el("p", { class: "hint" }, t.eng === "drums" ? "x hit, o soft, . rest. add ?50 for chance, *3 for a roll" : "0 is the root. 0,2,4 stacks notes, _ holds. add ?50 for chance, *3 for a roll");
      p.append(box, msg, el("div", { class: "row" }, el("button", { onclick() { try { fromText(t, scene, box.value); sound(); commit(); drawTracks(); drawPanel(); toast("planted"); } catch (e) { msg.textContent = e.message; } } }, "use these words")));
    }
  };
  function unlink() { linked = false; store.set("linked", false); press($("#link"), false); }
  function drawPanel() {
    const p = $("#panel"); p.replaceChildren(); document.querySelectorAll("#tabs button").forEach(b => b.setAttribute("aria-selected", String(b.textContent === tab)));
    document.documentElement.style.setProperty("--sel", colors()[sel]); PANELS[tab](p, cur());
  }
  function hear() { const t = cur(); if (t.eng === "drums") [0, 1, 3].forEach((r, i) => setTimeout(() => player.tap(t, r), i * 160)); else player.tap(t, 0, .8, .5); }
  function strike(row, vel) {
    const t = cur(); player.tap(t, row, vel); marks.push({ track: sel, row, vel, time: player.ctx ? player.ctx.currentTime : 0, drum: t.eng === "drums" });
    if (rec && player.playing) {
      const T = player.ctx.currentTime, d = 60 / S.loop.bpm / 4, f = player.step + (T - player.next) / d, st = ((Math.round(f * t.div) % t.len) + t.len) % t.len, a = t.notes[scene];
      if (!a.some(n => n[0] === st && n[1] === row)) a.push(HW.full([st, row, t.eng === "drums" ? 1 : Math.min(2, t.len - st), vel])); drawMinis();
    }
  }

  // ---------- grid ----------
  let G = null, drag2 = null, cursor = null;
  const gridRows = t => t.eng === "drums" ? 8 : 15;
  function drawGrid() {
    const c = $("#grid"); if (!c || tab !== "grid") return;
    const t = cur(), rows = gridRows(t), rh = t.eng === "drums" ? 34 : 23, [x, w, h] = size(c, rows * rh); c.style.height = rows * rh + "px";
    const gut = t.eng === "drums" ? 68 : 38, cw = (w - gut) / zoom, off = page * zoom, col = colors()[sel], sc = HW.MODES[S.loop.mode].length, drum = t.eng === "drums";
    G = { rows, rh, gut, cw, off };
    x.clearRect(0, 0, w, h); x.font = "11px ui-monospace,Menlo,monospace"; x.textBaseline = "middle";
    for (let r = 0; r < rows; r++) {
      const y = h - (r + 1) * rh; if (!drum && r % sc === 0) { x.fillStyle = col; x.globalAlpha = .1; x.fillRect(gut, y, w, rh); x.globalAlpha = 1; }
      x.fillStyle = "#ffffff16"; x.fillRect(0, y, w, 1); x.fillStyle = !drum && r % sc === 0 ? col : "#ffffffa0"; x.fillText(drum ? HW.KITS[t.kit][r].name.slice(0, 9) : HW.noteName(HW.rowMidi(S.loop, t, r)), 5, y + rh / 2 + 1);
    }
    for (let i = 0; i <= zoom; i++) { x.fillStyle = (off + i) % 4 ? "#ffffff12" : "#ffffff38"; x.fillRect(gut + i * cw, 0, 1, h); }
    if (off + zoom > t.len) { x.fillStyle = "#00000080"; x.fillRect(gut + (t.len - off) * cw, 0, w, h); }
    if (player.playing && nowStep >= 0) { const s = Math.floor(nowStep * t.div) % t.len - off; if (s >= 0 && s < zoom) { x.fillStyle = "#ffffff24"; x.fillRect(gut + s * cw, 0, cw, h); } }
    for (const n of t.notes[scene]) {
      const [s, r, len, v, ch, rat, nud] = n, i = s - off; if (i + len <= 0 || i >= zoom) continue;
      const y = h - (r + 1) * rh + 3, hh = rh - 5, x0 = Math.max(gut, gut + i * cw + 2 + nud * cw * .3), ww = Math.max(4, Math.min(w, gut + (i + (drum ? 1 : len)) * cw) - x0 - 2);
      x.fillStyle = col; x.strokeStyle = col; x.globalAlpha = .25 + v * .75;
      if (ch < 1) { x.lineWidth = 1.5; x.strokeRect(x0 + .75, y + .75, ww - 1.5, hh - 1.5); x.fillRect(x0, y + hh * (1 - ch), ww, hh * ch); } else x.fillRect(x0, y, ww, hh);
      x.globalAlpha = 1; if (rat > 1) { x.fillStyle = "#0b0b0c"; const seg = Math.min(ww, cw - 4) / rat; for (let k = 1; k < rat; k++) x.fillRect(x0 + k * seg - 1, y, 2, hh); }
    }
    if (cursor && document.activeElement === c) { x.strokeStyle = "#fff"; x.lineWidth = 2; x.strokeRect(gut + (cursor[0] - off) * cw + 1, h - (cursor[1] + 1) * rh + 1, cw - 2, rh - 2); }
  }
  function wireGrid(c) {
    const at = e => { const r = c.getBoundingClientRect(), X = e.clientX - r.left, row = G.rows - 1 - Math.floor((e.clientY - r.top) / G.rh); return { gut: X < G.gut, step: Math.floor((X - G.gut) / G.cw) + G.off, row: clamp(row, 0, G.rows - 1) }; };
    const find = (t, s, r) => t.notes[scene].find(n => n[1] === r && s >= n[0] && s < n[0] + (t.eng === "drums" ? 1 : n[2]));
    const next = (v, list) => { let i = list.findIndex(x => Math.abs(x - v) < .02); return list[(i + 1) % list.length]; };
    const touch = (t, s, r) => {
      const a = t.notes[scene], n = find(t, s, r);
      if (tool === "draw") { if (n) { a.splice(a.indexOf(n), 1); return { mode: "erase" }; } const q = HW.full([s, r, 1, .8]); a.push(q); if (!player.playing) player.tap(t, r, .8, .2); return { mode: t.eng === "drums" ? "paint" : "stretch", q }; }
      if (!n) return null;
      if (tool === "loud") n[3] = next(n[3], [1, .8, .55, .3]); if (tool === "chance") n[4] = next(n[4], [1, .75, .5, .25]); if (tool === "roll") n[5] = next(n[5], [1, 2, 3, 4]); if (tool === "nudge") n[6] = next(n[6], [0, .5, -.5]); if (tool === "hold") n[2] = next(n[2], [1, 2, 4, 8]);
      return null;
    };
    const redraw = () => { drawGrid(); drawMinis(); };
    c.onpointerdown = e => { const p = at(e), t = cur(); if (p.gut) { player.tap(t, p.row); return; } if (p.step >= t.len) return; c.setPointerCapture(e.pointerId); cursor = [p.step, p.row]; drag2 = touch(t, p.step, p.row) || { mode: "none" }; redraw(); };
    c.onpointermove = e => {
      if (!drag2) return; const p = at(e), t = cur(), a = t.notes[scene]; if (p.gut || p.step >= t.len || p.step < 0) return;
      if (drag2.mode === "stretch") drag2.q[2] = clamp(p.step - drag2.q[0] + 1, 1, t.len - drag2.q[0]);
      else if (drag2.mode === "erase") { const n = find(t, p.step, p.row); if (n) a.splice(a.indexOf(n), 1); }
      else if (drag2.mode === "paint") { if (!find(t, p.step, p.row)) a.push(HW.full([p.step, p.row, 1, .8])); }
      redraw();
    };
    c.onpointerup = c.onpointercancel = () => { if (drag2) { drag2 = null; commit(); } };
    c.onkeydown = e => {
      const t = cur(), m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; cursor = cursor || [page * zoom, 0];
      if (m) { cursor = [clamp(cursor[0] + m[0], 0, t.len - 1), clamp(cursor[1] + m[1], 0, G.rows - 1)]; page = Math.floor(cursor[0] / zoom); } else if (e.key === "Enter") { touch(t, ...cursor); commit(); drawMinis(); } else return;
      e.preventDefault(); e.stopPropagation(); drawGrid();
    };
    c.onfocus = c.onblur = drawGrid;
  }

  // ---------- words ----------
  const mods = n => (n[4] < 1 ? "?" + Math.round(n[4] * 100) : "") + (n[5] > 1 ? "*" + n[5] : "") + (n[6] > 0 ? ">" : n[6] < 0 ? "<" : "") + (Math.abs(n[3] - .8) > .004 ? "@" + Math.round(n[3] * 100) : "");
  const bars = (a, size) => a.map((x, i) => (i && i % 4 === 0 ? (i % size === 0 ? "  | " : "  ") : i ? " " : "") + x).join("");
  function toText(t, sc) {
    const a = t.notes[sc];
    if (t.eng === "drums") return HW.KITS[t.kit].map((l, r) => l.name.replace(" ", "-").padEnd(12) + bars(Array.from({ length: t.len }, (_, s) => { const n = a.find(n => n[0] === s && n[1] === r); if (!n) return "."; if (Math.abs(n[3] - .55) < .004) { const m = n.slice(); m[3] = .8; return "o" + mods(m); } return "x" + mods(n); }), 16)).join("\n");
    const lines = [], left = a.map(n => n.slice()).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    while (left.length) {
      const row = Array(t.len).fill("."), busy = Array(t.len).fill(false);
      for (let i = 0; i < left.length;) {
        const n = left[i], end = Math.min(t.len, n[0] + n[2]), span = busy.slice(n[0], end);
        if (span.some(Boolean)) { i++; continue; }
        const mates = left.filter(m => m[0] === n[0] && m[2] === n[2] && mods(m) === mods(n)); row[n[0]] = mates.map(m => m[1]).join(",") + mods(n);
        for (let k = n[0]; k < end; k++) { busy[k] = true; if (k > n[0]) row[k] = "_"; } mates.forEach(m => left.splice(left.indexOf(m), 1));
      }
      lines.push(bars(row, 16));
    }
    return lines.join("\n") || bars(Array(t.len).fill("."), 16);
  }
  function fromText(t, sc, text) {
    const out = []; let len = 0; const drum = t.eng === "drums";
    text.split("\n").filter(l => l.trim()).forEach((line, li) => {
      let tok = line.replace(/\|/g, " ").trim().split(/\s+/), row = 0;
      if (drum) { const name = tok.shift(); row = HW.KITS[t.kit].findIndex(l => l.name.replace(" ", "-") === name); if (row < 0) throw Error(`line ${li + 1}: "${name}" isn't in the ${t.kit} kit`); }
      if (tok.length > 64) throw Error(`line ${li + 1}: 64 steps is the most a part can hold`);
      len = Math.max(len, tok.length); let open = [];
      tok.forEach((k, s) => {
        if (k === ".") { open = []; return; } if (k === "_") { open.forEach(n => n[2]++); return; }
        const m = /^(x|o|\d+(?:,\d+)*)((?:\?\d+|\*\d|[<>]|@\d+)*)$/.exec(k); if (!m || drum !== /[xo]/.test(m[1])) throw Error(`line ${li + 1}, step ${s + 1}: can't read "${k}"`);
        const g = (re, d) => { const q = re.exec(m[2]); return q ? +q[1] : d; }, vel = clamp(g(/@(\d+)/, m[1] === "o" ? 55 : 80) / 100, .05, 1), ch = clamp(g(/\?(\d+)/, 100) / 100, 0, 1), rat = clamp(g(/\*(\d)/, 1), 1, 8), nud = m[2].includes(">") ? .5 : m[2].includes("<") ? -.5 : 0;
        open = (drum ? [row] : m[1].split(",").map(Number)).map(r => { if (!drum && r > 14) throw Error(`line ${li + 1}, step ${s + 1}: notes go from 0 to 14`); const n = [s, r, 1, vel, ch, rat, nud]; out.push(n); return n; });
      });
    });
    if (!len) throw Error("there's nothing here yet"); t.notes[sc] = out; t.len = len;
  }

  // ---------- transport ----------
  async function toggle() {
    if (player.playing) { player.stop(); steps = []; nowStep = -1; shown = ""; tint(); drawMinis(); drawGrid(); skyDirty = true; if (rec) { rec = false; commit(); drawPanel(); } if (taking) take(false); player.eff = null; if (S.loop.moves) { drawTracks(); drawPanel(); } }
    else { steps = []; await player.play(0); }
    $("#play").textContent = player.playing ? "■" : "▶"; $("#play").setAttribute("aria-label", player.playing ? "stop" : "play"); if (app) app.playing(player.playing, S.hex);
  }
  window.huewaveStop = () => { if (player.playing) toggle(); };
  window.huewaveBack = () => { const d = document.querySelector("dialog[open]"); if (d) { d.close(); return true; } return false; };
  function grow() {
    const keep = S.loop, n = HW.grow(S.hex, energy, groove, newSeed(), keep); if (!linked) { n.mode = keep.mode; n.base = keep.base; }
    if (keep.stroke) n.stroke = keep.stroke; if (taking) take(false);
    if (keep.moves) { const own = Object.entries(keep.moves.lanes).filter(([k]) => n.tracks.some(t => k.startsWith(t.id + ":"))); if (own.length) n.moves = { len: keep.moves.len, lanes: Object.fromEntries(own) }; }
    S.loop = n; scene = "A"; player.hold = null; player.cue = null; page = 0; sel = Math.min(sel, n.tracks.length - 1); sound(); commit(); draw(); if (!player.playing) toggle();
  }
  $("#play").onclick = toggle; $("#grow").onclick = grow; $("#undo").onclick = () => travel(past, future); $("#redo").onclick = () => travel(future, past);
  $("#energy").oninput = e => { energy = e.target.value / 100; fill(e.target); store.set("energy", energy); };
  $("#groove").append(...["auto", ...Object.keys(HW.GROOVES)].map(g => el("option", { value: g }, g))); $("#groove").onchange = e => groove = e.target.value;
  $("#hex").onchange = e => { let v = e.target.value.trim(); if (v[0] !== "#") v = "#" + v; if (/^#[0-9a-f]{6}$/i.test(v)) setHex(v); else { e.target.value = S.hex; toast("a colour looks like #32ffef"); } };
  $("#sat").oninput = e => { fill(e.target); const c = HW.hexToHsl(S.hex); hslHold = c.s > .02 ? c : hslHold || c; setHex(HW.hslToHex(hslHold.h, Math.max(.01, e.target.value / 100), c.l), true); skyDirty = true; }; $("#sat").onchange = () => setHex(S.hex);
  $("#date").onchange = e => { S.date = e.target.value || today(); commit(); };
  $("#link").onclick = () => { linked = !linked; store.set("linked", linked); press($("#link"), linked); if (linked) setHex(S.hex); };
  $("#trace").onclick = async () => { tracing = !tracing; press($("#trace"), tracing); if (tracing) { if (!player.playing) await toggle(); toast("draw on the colour while it plays"); } };
  $("#untrace").onclick = clearTrace;
  $("#moves").onclick = () => take(!taking);
  $("#unmove").onclick = () => clearMoves(Object.keys(lanes()));
  function paint(hex, live) {
    if (!linked) { linked = true; store.set("linked", true); press($("#link"), true); }
    setHex(hex, live); skyDirty = true; $("#any").value = S.hex;
    $("#chart").querySelectorAll("button").forEach(b => press(b, b.dataset.hex === S.hex));
  }
  const SHADES = [.84, .68, .54, .38, .2];
  const chip = hex => { const t = HW.tuningFor(hex), b = el("button", { "data-hex": hex, "aria-label": hex + ", " + t.base.slice(0, -1) + " " + t.mode.replace("_", " "), onclick() { paint(hex); if (!player.playing) hear(); } }); b.style.background = hex; return b; };
  const keyOf = hex => { const t = HW.tuningFor(hex); return t.base.slice(0, -1) + " " + t.mode.replace("_", " "); };
  $("#chart").append(...Array.from({ length: 12 }, (_, i) => { const row = SHADES.map(l => HW.hslToHex(i / 12, .86, l)); return el("div", {}, el("span", {}, keyOf(row[2])), ...row.map(chip)); }),
    ...[["#f2f2f0", "#d6d6d2", "#a8a8a4"], ["#6e6e6c", "#3a3a3c", "#121214"]].map(g => { const d = el("div", {}, el("span", {}, keyOf(g[1])), ...g.map(chip)); return d; }));
  $("#pick").onclick = () => { $("#any").value = S.hex; $("#chart").querySelectorAll("button").forEach(b => press(b, b.dataset.hex === S.hex)); $("#paint").showModal(); };
  $("#any").oninput = e => paint(e.target.value, true); $("#any").onchange = e => { paint(e.target.value); if (!player.playing) hear(); };
  const KEYS = "asdfghjkl;'", KEYS2 = "qwertyuiop[]";
  addEventListener("keydown", e => {
    if (e.target.matches("input:not([type=range]),textarea,select") || document.querySelector("dialog[open]")) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? travel(future, past) : travel(past, future); return; }
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (e.key === " ") { e.preventDefault(); toggle(); return; }
    const sc = "1234".indexOf(e.key); if (sc >= 0) { $("#scenes").children[sc].click(); return; }
    let r = KEYS.indexOf(e.key); if (r < 0 && (r = KEYS2.indexOf(e.key)) >= 0) r += HW.MODES[S.loop.mode].length; if (r >= 0 && r < gridRows(cur())) { strike(r, .85); if (rec) commit(); }
  });

  // ---------- journal ----------
  const drafts = () => store.get("drafts", []);
  function keep(p) { const d = drafts().filter(x => x.id !== p.id); d.unshift(p); return store.set("drafts", d.slice(0, 200)); }
  const inkOn = hex => { const n = parseInt(hex.slice(1), 16); return ((n >> 16 & 255) * .299 + (n >> 8 & 255) * .587 + (n & 255) * .114) > 120 ? "#0b0b0c" : "#f5f3ea"; };
  function strip(p, onload, onx) { const b = el("button", { class: "load", onclick: onload }, el("span", {}, p.date), el("span", {}, (p.moods || []).join(" ") || p.kit || "")); b.style.background = p.hex; b.style.color = inkOn(p.hex); return el("div", { class: "strip" }, b, onx ? el("button", { class: "x", "aria-label": "delete " + p.date, onclick: onx }, "×") : null); }
  function drawDrafts() { const d = drafts(); $("#drafts").replaceChildren(...(d.length ? d.map(p => strip(p, () => { open(p, true); $("#journal").close(); }, () => { if (confirm("Delete this page from this device?")) { store.set("drafts", drafts().filter(x => x.id !== p.id)); drawDrafts(); } })) : ["nothing kept yet"])); }
  async function feed() { const r = await fetch("../data.json?v=" + Date.now(), { cache: "no-store" }); if (!r.ok) throw Error(r.status); return (await r.json()).posts || []; }
  async function drawFeed() {
    const box = $("#feed"); box.textContent = "loading…";
    try { const ps = (await feed()).filter(p => /^#[0-9a-f]{6}$/i.test(p.hex)).sort((a, b) => a.date < b.date ? 1 : -1); box.replaceChildren(...ps.map(p => strip(p, () => { if (p.loop) open({ ...p, share: !!p.note, live: true }, true); else { const l = HW.grow(p.hex, clamp(((p.bpm || 90) - 60) / 90, .1, .9), "auto", HW.hash(...[...p.hex].map(c => c.charCodeAt(0))) * 1e6 | 0); l.bpm = clamp(p.bpm || l.bpm, 40, 200); if (HW.MODES[p.mode]) l.mode = p.mode; l.base = HW.noteName(HW.toMidi(p.base || "A2")).replace(/-?\d+$/, "2"); unlink(); open({ hex: p.hex, loop: l }, true); toast("regrown from " + p.date + " as a new page"); } $("#journal").close(); }))); }
    catch { box.textContent = "couldn't reach the blog. your own pages still work offline."; }
  }
  $("#journalBtn").onclick = () => { drawDrafts(); drawFeed(); $("#journal").showModal(); };
  $("#newDraft").onclick = () => { keep(JSON.parse(serial())); open(fresh(), true); $("#journal").close(); };
  $("#saveDraft").onclick = () => { toast(keep(JSON.parse(serial())) ? "kept on this device" : "couldn't save here"); drawDrafts(); };
  document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => b.closest("dialog").close());

  // ---------- posting ----------
  // guests get the instrument. the token is the real lock: without it GitHub refuses every write.
  const conf = () => ({ repo: "robotamerica/huewave", branch: "main", token: "", ...store.get("github", {}) });
  const b64 = s => { const b = new TextEncoder().encode(s); let o = ""; for (let i = 0; i < b.length; i += 8192) o += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(o); };
  const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, "")), c => c.charCodeAt(0)));
  function writeFeed(posts) { return "{\n  \"posts\": [\n" + posts.map(p => "    " + (p.loop ? JSON.stringify(p) : JSON.stringify(p, null, 2).replace(/\n/g, "\n    "))).join(",\n") + "\n  ]\n}\n"; }
  function outgoing() { const o = { id: S.id, date: S.date, hex: S.hex, v: 2, bpm: S.loop.bpm, base: S.loop.base, mode: S.loop.mode }; if (S.moods.length) o.moods = S.moods; if (S.share && S.note.trim()) o.note = S.note.trim(); o.loop = HW.pack(S.loop); return o; }
  async function github(change, message) {
    if (!owner) throw Error("This version is just for playing.");
    const c = conf(); if (!c.token) { $("#setup").open = true; throw Error("Add a GitHub token below first."); }
    const url = `https://api.github.com/repos/${c.repo}/contents/data.json`, h = { Authorization: "Bearer " + c.token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    for (let i = 0; ; i++) {
      const g = await fetch(url + "?ref=" + encodeURIComponent(c.branch) + "&t=" + Date.now(), { headers: h, cache: "no-store" });
      if (g.status === 401) throw Error("GitHub didn't accept that token. It may have expired."); if (g.status === 404) throw Error("GitHub can't see data.json in that repo with this token."); if (!g.ok) throw Error("GitHub answered " + g.status + ". Try again in a minute.");
      const j = await g.json(); let text; if (j.content) text = unb64(j.content); else { const r = await fetch(url + "?ref=" + encodeURIComponent(c.branch), { headers: { ...h, Accept: "application/vnd.github.raw+json" }, cache: "no-store" }); if (!r.ok) throw Error("GitHub answered " + r.status + ". Try again in a minute."); text = await r.text(); }
      const data = JSON.parse(text); if (!Array.isArray(data.posts)) throw Error("data.json doesn't have a list of posts, so nothing was changed.");
      const r = await fetch(url, { method: "PUT", headers: h, body: JSON.stringify({ message, branch: c.branch, sha: j.sha, content: b64(writeFeed(change(data.posts))) }) });
      if (r.ok) return; if ((r.status === 409 || r.status === 422) && i < 2) continue;
      if (r.status === 403 || r.status === 404) throw Error("This token can read the repo but not write to it. Set Contents to read and write."); throw Error("GitHub answered " + r.status + ". Nothing was posted.");
    }
  }
  async function send(btn, change, message, done) {
    const m = $("#pubMsg"); btn.disabled = true; m.textContent = "sending…"; try { await github(change, message); done(); } catch (e) { m.textContent = e instanceof TypeError ? "Couldn't reach GitHub. Your page is kept on this device, so you can post it later." : e.message; keep(JSON.parse(serial())); } btn.disabled = false;
  }
  const owner = !!app || !!conf().token || location.hash === "#keeper";
  document.body.classList.toggle("guest", !owner);
  if (!owner) { $("#postBtn").textContent = "keep"; $("#postTitle").textContent = "keep"; }
  addEventListener("hashchange", () => location.reload());
  $("#postBtn").onclick = () => { $("#note").value = S.note; $("#share").checked = S.share; $("#postMood").textContent = S.moods.join(" "); $("#postDate").textContent = S.date; $("#pubMsg").textContent = ""; $("#publish").textContent = S.live ? "update on huewave" : "post to huewave"; $("#unpublish").hidden = !S.live; const c = conf(); $("#repo").value = c.repo; $("#branch").value = c.branch; $("#token").value = c.token; $("#setup").open = !c.token; $("#postDlg").showModal(); };
  $("#note").oninput = e => S.note = e.target.value; $("#note").onchange = commit; $("#share").onchange = e => { S.share = e.target.checked; commit(); };
  $("#publish").onclick = e => { const o = outgoing(); if (!o.loop.tracks.some(t => t.notes && Object.keys(t.notes).length)) { $("#pubMsg").textContent = "This page is silent. Grow or draw something first."; return; } send(e.target, ps => { const i = ps.findIndex(p => p.id === o.id); if (i >= 0) ps[i] = o; else ps.unshift(o); return ps; }, `${o.date} ${o.hex}`, () => { S.live = true; commit(); keep(JSON.parse(serial())); $("#publish").textContent = "update on huewave"; $("#unpublish").hidden = false; $("#pubMsg").textContent = "Posted. The blog refreshes once GitHub finishes publishing it."; }); };
  $("#unpublish").onclick = e => { if (!confirm("Remove this post from the blog? It stays on this device.")) return; send(e.target, ps => ps.filter(p => p.id !== S.id), `remove ${S.date} ${S.hex}`, () => { S.live = false; commit(); keep(JSON.parse(serial())); e.target.hidden = true; $("#publish").textContent = "post to huewave"; $("#pubMsg").textContent = "Removed from the blog."; }); };
  $("#saveSetup").onclick = () => { const repo = $("#repo").value.trim().replace(/^https:\/\/github\.com\//, "").replace(/\/$/, ""); if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { $("#pubMsg").textContent = "The repo should look like robotamerica/huewave."; return; } store.set("github", { repo, branch: $("#branch").value.trim() || "main", token: $("#token").value.trim() }); $("#setup").open = false; $("#pubMsg").textContent = "Connection saved."; };
  $("#forget").onclick = () => { store.set("github", { ...conf(), token: "" }); $("#token").value = ""; $("#pubMsg").textContent = "Token forgotten."; };
  $("#copyJson").onclick = async () => { const t = JSON.stringify(outgoing()); try { await navigator.clipboard.writeText(t); toast("copied"); } catch { $("#note").value = t; $("#note").select(); toast("copy it from the box above"); } };
  $("#wav").onclick = async e => {
    const b = e.target; b.disabled = true; b.textContent = "bouncing…";
    try {
      const blob = HW.wav(await HW.render(HW.pack(S.loop), S.hex, Math.min(32, Math.max(S.loop.bars * S.loop.song.length, S.loop.moves ? Math.ceil(S.loop.moves.len / S.loop.bar) : 0)))), name = `huewave-${S.date}-${S.hex.slice(1)}.wav`;
      if (app) { const r = new FileReader(); await new Promise(ok => { r.onload = ok; r.readAsDataURL(blob); }); const d = r.result.split(",")[1]; app.begin(name); for (let i = 0; i < d.length; i += 400000) app.chunk(d.slice(i, i + 400000)); toast(app.finish() ? "saved to Music/huewave" : "couldn't save the file"); }
      else { const a = el("a", { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); }
    } catch { toast("couldn't bounce this one"); }
    b.disabled = false; b.textContent = "save sound (.wav)";
  };

  // ---------- go ----------
  function fresh() { const r = Math.random, hex = HW.hslToHex(r(), .5 + r() * .4, .42 + r() * .25); return { hex, loop: HW.grow(hex, energy, "auto", newSeed()) }; }
  function draw() { tint(); syncSky(); syncMoves(); drawMoods(); $("#song").value = S.loop.song; syncScenes(); drawTracks(); drawPanel(); skyDirty = true; }
  addEventListener("resize", () => { skyDirty = true; drawMinis(); drawGrid(); });
  press($("#link"), linked); $("#energy").value = energy * 100; fill($("#energy"));
  const want = new URLSearchParams(location.search).get("id"), saved = store.get("draft", null);
  open(saved && saved.loop ? saved : fresh(), true);
  if (want) feed().then(ps => { const p = ps.find(x => x.id === want); if (p) open({ ...p, share: !!p.note, live: true }, true); }).catch(() => {});
  window.__studio = { get S() { return S; }, player, toText, fromText, writeFeed, get scene() { return scene; } };
  requestAnimationFrame(frame);
})();
