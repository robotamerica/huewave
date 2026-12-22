// huewave engine v2. shared by the blog, the studio, and the android app.
(function (root) {
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, k) => a + (b - a) * k;
  const xlerp = (a, b, k) => a * Math.pow(b / a, clamp(k, 0, 1));
  const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const FLATS = { Db: 1, Eb: 3, Gb: 6, Ab: 8, Bb: 10 };

  const MODES = {
    ionian: [0,2,4,5,7,9,11], dorian: [0,2,3,5,7,9,10], phrygian: [0,1,3,5,7,8,10],
    lydian: [0,2,4,6,7,9,11], mixolydian: [0,2,4,5,7,9,10], aeolian: [0,2,3,5,7,8,10],
    locrian: [0,1,3,5,6,8,10], pent_major: [0,2,4,7,9], pent_minor: [0,3,5,7,10],
    harm_minor: [0,2,3,5,7,8,11], mel_minor: [0,2,3,5,7,9,11], harm_major: [0,2,4,5,7,8,11],
    whole_tone: [0,2,4,6,8,10], octatonic: [0,2,3,5,6,8,9,11], blues_minor: [0,3,5,6,7,10],
    hijaz: [0,1,4,5,7,8,10], double_harm: [0,1,4,5,7,8,11], hungarian_minor: [0,2,3,6,7,8,11],
    in_sen: [0,1,5,7,10], yo: [0,2,5,7,9]
  };

  function hash(...a) {
    let h = 2166136261;
    for (const v of a) { h ^= (v | 0) + 0x9e3779b9; h = Math.imul(h, 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); }
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }
  function rng(seed) {
    let s = (seed | 0) || 1;
    return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  const noteName = m => NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
  function toMidi(n) {
    const m = /^([A-G](?:#|b)?)\s*(-?\d+)$/.exec(String(n || "A2").trim());
    if (!m) return 45;
    const i = NAMES.indexOf(m[1]);
    return (parseInt(m[2], 10) + 1) * 12 + (i >= 0 ? i : FLATS[m[1]] ?? 9);
  }
  function degree(scale, d) {
    const n = scale.length, o = Math.floor(d / n);
    return scale[((d % n) + n) % n] + 12 * o;
  }

  function hexToHsl(hex) {
    const n = parseInt(String(hex || "#888888").slice(1), 16);
    const r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
    if (!d) return { h: 0, s: 0, l };
    const s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h / 6, s, l };
  }
  function hslToHex(h, s, l) {
    h = ((h % 1) + 1) % 1;
    const f = n => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return "#" + [f(0), f(8), f(4)].map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, "0")).join("");
  }

  const HUES = [
    ["hijaz", "E2"], ["mixolydian", "A2"], ["lydian", "D2"], ["ionian", "G2"],
    ["dorian", "C2"], ["pent_major", "F2"], ["yo", "A#2"], ["dorian", "D#2"],
    ["aeolian", "A2"], ["harm_minor", "D2"], ["mel_minor", "G2"], ["phrygian", "C#2"]
  ];
  function tuningFor(hex) {
    const { h, s, l } = hexToHsl(hex);
    if (s < .1) return { mode: l > .5 ? "in_sen" : "aeolian", base: l > .5 ? "D2" : "A2" };
    const [mode, base] = HUES[Math.round(h * 12) % 12];
    return { mode, base };
  }

  // ---------- drum kits. each lane is a small recipe ----------
  // t: [startHz, endHz, pitchTime, decay, gain, wave]   n: [gain, filter, hz, q, decay, bursts]
  const L = (name, t, n) => ({ name, t, n });
  const KITS = {
    "808": [
      L("kick", [160,44,.09,.55,1,"sine"], [.12,"highpass",3000,.5,.012]),
      L("snare", [230,170,.04,.12,.5,"triangle"], [.55,"highpass",1600,.6,.17]),
      L("clap", null, [.75,"bandpass",1500,1.1,.17,4]),
      L("hat", null, [.34,"highpass",8200,.8,.045]),
      L("open", null, [.3,"highpass",7400,.8,.3]),
      L("tom", [170,86,.12,.32,.7,"sine"], null),
      L("rim", [1700,1500,.01,.03,.35,"square"], [.2,"bandpass",3400,3,.02]),
      L("bell", [560,556,.01,.22,.28,"square"], null)
    ],
    dust: [
      L("kick", [120,48,.06,.24,.95,"sine"], [.2,"lowpass",900,.5,.03]),
      L("snare", [190,150,.03,.09,.35,"triangle"], [.5,"bandpass",1900,.6,.13]),
      L("brush", null, [.32,"bandpass",3200,.5,.2]),
      L("hat", null, [.22,"bandpass",6400,.9,.04]),
      L("open", null, [.18,"bandpass",5600,.7,.2]),
      L("knock", [420,300,.02,.07,.5,"sine"], [.1,"bandpass",1200,2,.02]),
      L("click", null, [.4,"bandpass",2600,6,.012]),
      L("shaker", null, [.2,"highpass",5200,.7,.075])
    ],
    cumbia: [
      L("tambora", [115,62,.05,.3,1,"sine"], [.14,"lowpass",1400,.6,.03]),
      L("caja", [310,250,.02,.09,.45,"triangle"], [.3,"bandpass",2400,.9,.08]),
      L("llamador", [340,300,.02,.12,.65,"sine"], [.12,"bandpass",1700,1.5,.02]),
      L("güira", null, [.27,"bandpass",6800,1.4,.045]),
      L("güira larga", null, [.27,"bandpass",5900,1.1,.15,3]),
      L("alegre", [430,345,.03,.17,.6,"sine"], [.1,"bandpass",2500,1.5,.02]),
      L("slap", [620,520,.01,.05,.4,"triangle"], [.4,"bandpass",3000,1.2,.045]),
      L("campana", [845,840,.01,.13,.24,"square"], [.05,"bandpass",4200,3,.03])
    ],
    machine: [
      L("kick", [240,50,.05,.32,1,"sine"], [.3,"highpass",2200,.5,.008]),
      L("snare", [210,185,.02,.08,.4,"square"], [.6,"highpass",2300,.8,.12]),
      L("clap", null, [.7,"bandpass",1900,1.6,.12,3]),
      L("hat", null, [.32,"highpass",9500,1.4,.03]),
      L("open", null, [.28,"highpass",8800,1.2,.22]),
      L("zap", [1900,90,.07,.13,.4,"sawtooth"], null),
      L("tick", [2600,2200,.004,.014,.35,"square"], null),
      L("clang", [713,690,.02,.2,.22,"square"], [.12,"bandpass",5100,7,.15])
    ],
    arcade: [
      L("kick", [320,45,.07,.15,.7,"square"], null),
      L("snare", null, [.5,"bandpass",2600,.4,.1]),
      L("crash", null, [.32,"highpass",2800,.3,.38]),
      L("hat", null, [.22,"highpass",9000,.4,.02]),
      L("coin", [988,1319,.05,.16,.24,"square"], null),
      L("jump", [220,880,.12,.13,.26,"square"], null),
      L("laser", [2400,160,.14,.15,.24,"square"], null),
      L("bump", [140,80,.04,.07,.5,"triangle"], null)
    ]
  };

  const VOICES = {
    analog: { tone: "cutoff", bite: "resonance", shape: "wave" },
    fm:     { tone: "brightness", bite: "index", shape: "ratio" },
    pluck:  { tone: "string", bite: "pick", shape: "body" },
    glass:  { tone: "sparkle", bite: "strike", shape: "metal" },
    reed:   { tone: "bellows", bite: "buzz", shape: "musette" },
    vox:    { tone: "throat", bite: "breath", shape: "vowel" },
    grain:  { tone: "light", bite: "scatter", shape: "cloud" },
    chip:   { tone: "edge", bite: "arp", shape: "pulse" },
    drums:  { tone: "pitch", bite: "snap", shape: "noise" }
  };
  const P0 = { tone: .55, bite: .3, shape: .3, attack: .02, decay: .4, move: 0, rate: .25 };

  // ---------- audio graph ----------
  const VOWELS = [[800,1150,2900],[400,1700,2600],[300,2300,3000],[450,800,2830],[325,700,2530]];
  const FM_RATIOS = [.5, 1, 1.5, 2, 3, 3.5, 5, 7];

  function noiseBuf(ctx, sec, seed) {
    const b = ctx.createBuffer(1, Math.ceil(sec * ctx.sampleRate), ctx.sampleRate), d = b.getChannelData(0), r = rng(seed);
    for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    return b;
  }
  function dustBuf(ctx) {
    const b = ctx.createBuffer(2, ctx.sampleRate * 5, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c), r = rng(77 + c); let lp = 0, pop = 0;
      for (let i = 0; i < d.length; i++) {
        lp += ((r() * 2 - 1) - lp) * .22;
        if (r() < .00009) pop = (r() - .5) * 2.4;
        pop *= .93; d[i] = lp * .16 + pop * .5;
      }
    }
    return b;
  }
  function spaceBuf(ctx, size) {
    const sec = lerp(.5, 5, size), n = Math.ceil(sec * ctx.sampleRate), b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c), r = rng(9 + c); let lp = 0;
      for (let i = 0; i < n; i++) {
        const k = i / n, a = lerp(.65, .06, k);
        lp += ((r() * 2 - 1) - lp) * a;
        d[i] = lp * Math.pow(1 - k, 2.6) * Math.min(1, i / (ctx.sampleRate * .008));
      }
    }
    return b;
  }
  function gritCurve(drive, crush) {
    const n = 4096, c = new Float32Array(n), g = 1 + drive * 7, norm = Math.tanh(g), lv = crush > .01 ? Math.pow(2, lerp(9, 2.6, crush)) : 0;
    for (let i = 0; i < n; i++) {
      const x = i / (n - 1) * 2 - 1;
      let y = drive > .01 ? lerp(x, Math.tanh(x * g) / norm * .82, Math.min(1, drive * 1.6)) : x;
      if (lv) y = Math.round(y * lv) / lv;
      c[i] = y;
    }
    return c;
  }

  class Graph {
    constructor(ctx) {
      this.ctx = ctx; this.chans = new Map(); this.strings = new Map(); this.waves = new Map(); this.sig = {}; this.vals = {};
      const G = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
      const F = (type, f, q = .5) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
      this.input = G(1); this.drums = G(1); this.synths = G(1); this.pump = G(1);
      this.grit = ctx.createWaveShaper();
      this.light = F("lowpass", 16000); this.hp = F("highpass", 20); this.lp = F("lowpass", 20000, .8);
      this.wow = ctx.createDelay(.1); this.wow.delayTime.value = .012;
      this.wowLfo = ctx.createOscillator(); this.wowLfo.frequency.value = .55; this.wowAmt = G(0);
      this.flutter = ctx.createOscillator(); this.flutter.frequency.value = 5.7; this.flutAmt = G(0);
      this.wowLfo.connect(this.wowAmt).connect(this.wow.delayTime); this.flutter.connect(this.flutAmt).connect(this.wow.delayTime);
      this.comp = new DynamicsCompressorNode(ctx, { threshold: -16, knee: 14, ratio: 3, attack: .008, release: .18 });
      this.limit = new DynamicsCompressorNode(ctx, { threshold: -3, knee: 0, ratio: 20, attack: .001, release: .06 });
      this.trim = G(.8); this.master = G(1);
      this.meter = ctx.createAnalyser(); this.meter.fftSize = 1024; this.meter.smoothingTimeConstant = .75;
      this.drums.connect(this.input); this.synths.connect(this.pump).connect(this.input);
      this.input.connect(this.grit).connect(this.light).connect(this.hp).connect(this.lp).connect(this.wow)
        .connect(this.comp).connect(this.trim).connect(this.limit).connect(this.master).connect(ctx.destination);
      this.limit.connect(this.meter);
      this.echoIn = G(1); this.eL = ctx.createDelay(2); this.eR = ctx.createDelay(2); this.eFb = G(.35);
      this.eTone = F("lowpass", 3400); this.eLow = F("highpass", 180);
      const pl = ctx.createStereoPanner(), pr = ctx.createStereoPanner(); pl.pan.value = -.7; pr.pan.value = .7;
      this.echoIn.connect(this.eLow).connect(this.eTone).connect(this.eL); this.eL.connect(this.eR); this.eR.connect(this.eFb).connect(this.eLow);
      this.eL.connect(pl).connect(this.input); this.eR.connect(pr).connect(this.input);
      this.spaceIn = G(1); this.space = ctx.createConvolver(); this.spaceOut = G(.9);
      this.spaceIn.connect(this.space).connect(this.spaceOut).connect(this.input);
      this.noise = noiseBuf(ctx, 1.5, 5);
      const ds = ctx.createBufferSource(); ds.buffer = dustBuf(ctx); ds.loop = true; this.dust = G(0); ds.connect(this.dust).connect(this.input);
      ds.start(); this.wowLfo.start(); this.flutter.start(); this.always = [ds, this.wowLfo, this.flutter];
    }
    set(param, v, tc = .03) {
      const t = this.ctx.currentTime;
      if (this.ctx instanceof (root.OfflineAudioContext || Object) && t === 0) param.value = v;
      else { param.cancelScheduledValues(t); param.setTargetAtTime(v, t, tc); }
    }
    put(key, param, v, t, tc = .02) {
      if (this.vals[key] === v) return;
      this.vals[key] = v;
      if (t == null) this.set(param, v, tc); else param.setTargetAtTime(v, t, tc);
    }
    later(t, fn) {
      if (t == null) return fn();
      if (this.ctx.startRendering) { if (this.ctx.suspend) this.ctx.suspend(t).then(() => { fn(); this.ctx.resume(); }).catch(() => {}); }
      else setTimeout(fn, Math.max(0, (t - this.ctx.currentTime) * 1000));
    }
    apply(loop, hex, bend = {}, t = null) {
      const fx = loop.fx, { s, l } = hexToHsl(hex), put = (...a) => this.put(a[0], a[1], a[2], t, a[3]);
      const gk = fx.drive.toFixed(2) + fx.crush.toFixed(2) + s.toFixed(1);
      if (gk !== this.sig.g) { this.sig.g = gk; const c = gritCurve(clamp(fx.drive + s * .12, 0, 1), fx.crush); this.later(t, () => { this.grit.curve = c; }); }
      const sk = fx.size.toFixed(1);
      if (sk !== this.sig.s) { this.sig.s = sk; this.space.buffer = spaceBuf(this.ctx, fx.size); }
      this.bright = l;
      if (loop.stroke) { this.vals.light = this.vals.room = null; }
      else { put("light", this.light.frequency, HW.lightHz(l)); put("room", this.spaceOut.gain, .9); }
      put("low", this.lp.frequency, bend.low ? 420 : 20000, .04); put("high", this.hp.frequency, bend.high ? 1100 : 20, .04);
      const beat = Math.min(1.9, 60 / loop.bpm * fx.time);
      put("eL", this.eL.delayTime, beat); put("eR", this.eR.delayTime, beat); put("fb", this.eFb.gain, clamp(fx.feedback, 0, .92));
      put("dust", this.dust.gain, fx.dust * .5); put("wow", this.wowAmt.gain, fx.wow * .0032); put("flut", this.flutAmt.gain, fx.wow * .00012);
      const seen = new Set(), solo = loop.tracks.some(x => x.solo);
      loop.tracks.forEach(tr => {
        const id = tr.id; seen.add(id);
        let c = this.chans.get(id);
        if (!c) {
          const ctx = this.ctx; c = { in: ctx.createGain(), f: ctx.createBiquadFilter(), lvl: ctx.createGain(), pan: ctx.createStereoPanner(), e: ctx.createGain(), s: ctx.createGain(), lfo: ctx.createOscillator(), amt: ctx.createGain() };
          c.f.type = "lowpass"; c.f.Q.value = .7; c.lvl.gain.value = 0;
          c.in.connect(c.f).connect(c.lvl).connect(c.pan); c.lvl.connect(c.e).connect(this.echoIn); c.lvl.connect(c.s).connect(this.spaceIn);
          c.lfo.connect(c.amt).connect(c.f.detune); c.lfo.start(); this.chans.set(id, c);
          for (const k in this.vals) if (k.startsWith(id + ":")) delete this.vals[k];
        }
        const bus = tr.eng === "drums" ? this.drums : this.synths;
        if (c.bus !== bus) { c.pan.disconnect(); c.pan.connect(bus); c.bus = bus; }
        const on = !tr.mute && (!solo || tr.solo), p = tr.p;
        put(id + ":l", c.lvl.gain, on ? tr.lvl * 1.1 : 0, .012); put(id + ":n", c.pan.pan, tr.pan); put(id + ":e", c.e.gain, tr.echo); put(id + ":s", c.s.gain, tr.space * .9);
        put(id + ":f", c.f.frequency, xlerp(18000, 1300, p.move)); put(id + ":a", c.amt.gain, p.move * 2600); put(id + ":r", c.lfo.frequency, xlerp(.05, 9, p.rate));
      });
      for (const [id, c] of this.chans) if (!seen.has(id)) { try { c.lfo.stop(); c.pan.disconnect(); c.e.disconnect(); c.s.disconnect(); } catch {} this.chans.delete(id); }
    }
    close() { this.always.forEach(n => { try { n.stop(); } catch {} }); this.chans.forEach(c => { try { c.lfo.stop(); } catch {} }); this.master.disconnect(); }

    env(out, t, a, d, sus, dur, r, g) {
      const n = this.ctx.createGain(), p = n.gain, end = Math.max(t + a + .005, t + dur);
      p.setValueAtTime(0, t); p.linearRampToValueAtTime(g, t + a);
      if (t + a + d < end) { p.setTargetAtTime(g * sus, t + a, d / 3); p.setTargetAtTime(0, end, r / 4); }
      else p.setTargetAtTime(0, t + a, Math.min(d, r + dur) / 4);
      n.connect(out);
      return [n, end + r + .05];
    }
    osc(type, f, t, stop, out, det = 0) {
      const o = this.ctx.createOscillator();
      if (typeof type === "string") o.type = type; else o.setPeriodicWave(type);
      o.frequency.setValueAtTime(f, t); o.detune.value = det; o.connect(out); o.start(t); o.stop(stop); return o;
    }
    filt(type, f, q, out) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = clamp(f, 20, 19000); b.Q.value = q; b.connect(out); return b; }
    gain(v, out) { const g = this.ctx.createGain(); g.gain.value = v; if (out) g.connect(out); return g; }
    pulse(duty) {
      const k = Math.round(duty * 20); if (this.waves.has(k)) return this.waves.get(k);
      const N = 40, re = new Float32Array(N), im = new Float32Array(N);
      for (let n = 1; n < N; n++) { re[n] = 2 / (n * Math.PI) * Math.sin(2 * Math.PI * n * duty) / 2; im[n] = 2 / (n * Math.PI) * (1 - Math.cos(2 * Math.PI * n * duty)) / 2; }
      const w = this.ctx.createPeriodicWave(re, im); this.waves.set(k, w); return w;
    }
    string(midi, p) {
      const key = [midi, Math.round(p.tone * 8), Math.round(p.decay * 8), Math.round(p.bite * 5)].join();
      if (this.strings.has(key)) return this.strings.get(key);
      const sr = this.ctx.sampleRate, f = mtof(midi), damp = lerp(.5, .08, p.tone), per = sr / f - damp, N = Math.max(2, Math.ceil(per) - 1), frac = N + 1 - per;
      const sec = lerp(.5, 2.6, p.decay), n = Math.ceil(sr * sec), b = this.ctx.createBuffer(1, n, sr), d = b.getChannelData(0), r = rng(midi * 31 + 7);
      const line = new Float32Array(N + 1); let lp = 0; const soft = lerp(.12, .95, p.tone);
      for (let i = 0; i <= N; i++) { lp += ((r() * 2 - 1) - lp) * soft; line[i] = lp; }
      const pick = Math.max(1, Math.floor(N * lerp(.5, .08, p.bite))), ex = line.slice();
      for (let i = 0; i <= N; i++) line[i] = (ex[i] - ex[(i + pick) % (N + 1)]) * .7;
      const loss = Math.pow(.001, 1 / (f * sec));
      let i0 = 0, prev = 0, peak = .001;
      for (let i = 0; i < n; i++) {
        const j = (i0 + 1) % (N + 1), v = line[i0] * (1 - frac) + line[j] * frac;
        const y = (v * (1 - damp) + prev * damp) * loss; prev = v; d[i] = v; line[i0] = y; i0 = j;
        const a = Math.abs(v); if (a > peak) peak = a;
      }
      for (let i = 0; i < n; i++) d[i] = d[i] / peak * Math.min(1, (n - i) / 800);
      if (this.strings.size > 160) this.strings.delete(this.strings.keys().next().value);
      this.strings.set(key, b); return b;
    }
    cloud() {
      if (this.cloudBuf) return this.cloudBuf;
      const sr = this.ctx.sampleRate, n = sr * 3, b = this.ctx.createBuffer(1, n, sr), d = b.getChannelData(0), r = rng(41);
      const parts = [1, 2, 3, 4, 5, 6, 8, 11].map((h, i) => ({ f: 220 * h * (1 + (r() - .5) * .006), a: 1 / Math.pow(h, .9), m: .2 + r() * 1.4, q: r() * 6.28 }));
      for (let i = 0; i < n; i++) { const t = i / sr; let v = 0; for (const q of parts) v += Math.sin(6.28318 * q.f * t + q.q) * q.a * (.55 + .45 * Math.sin(q.m * t * 6.28 + q.q)); d[i] = v * .3 + (r() - .5) * .03; }
      return (this.cloudBuf = b);
    }

    drum(out, lane, t, v, p, oct) {
      const { ctx } = this, k = lerp(.6, 1.6, p.tone) * Math.pow(2, oct), len = lerp(.35, 1.9, p.decay), snap = lerp(.6, 1.7, p.bite), nz = lerp(.5, 1.8, p.shape);
      if (lane.t) {
        const [f0, f1, pt, dec, g, wave] = lane.t, e = this.gain(0, out);
        e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g * v, t + .0015); e.gain.setTargetAtTime(0, t + .002, dec * len / 4);
        const o = this.osc(wave, f0 * k * (f0 > f1 ? snap : 1), t, t + dec * len * 1.8 + .05, wave === "square" || wave === "sawtooth" ? this.filt("lowpass", 5200, .5, e) : e);
        o.frequency.setTargetAtTime(f1 * k, t, pt / 3);
      }
      if (lane.n) {
        const [g, type, hz, q, dec, bursts = 1] = lane.n, f = this.filt(type, hz * lerp(.75, 1.3, p.tone), q, out);
        for (let i = 0; i < bursts; i++) {
          const at = t + i * .012, last = i === bursts - 1, e = this.gain(0, f), s = ctx.createBufferSource();
          e.gain.setValueAtTime(g * v * nz * (last ? 1 : .6), at); e.gain.setTargetAtTime(0, at + .001, (last ? dec * len : .008) / 4);
          s.buffer = this.noise; s.connect(e); s.start(at, hash(i, Math.round(t * 1000)) * .8, Math.min(.65, dec * len * 1.8 + .03));
        }
      }
    }

    voice(eng, out, t, midi, dur, v, p) {
      const f = mtof(midi), a = xlerp(.003, 1.6, p.attack), d = xlerp(.05, 3.5, p.decay), r = xlerp(.05, 2.4, p.decay), key = Math.pow(f / 220, .4);
      if (eng === "analog") {
        const [e, end] = this.env(out, t, a, d, .55, dur, r, v * .3), top = xlerp(140, 9000, p.tone) * key;
        const flt = this.filt("lowpass", top, lerp(.5, 13, p.bite), e);
        flt.frequency.setValueAtTime(clamp(top * lerp(1.1, 4, p.bite), 30, 18000), t); flt.frequency.setTargetAtTime(clamp(top, 30, 18000), t + a, d / 4);
        const w = ["sine", "triangle", "sawtooth", "square"][Math.min(3, Math.floor(p.shape * 4))], w2 = p.shape > .5 ? "sawtooth" : "triangle";
        const wide = lerp(3, 14, p.shape);
        this.osc(w, f, t, end, this.gain(.6, flt), -wide); this.osc(w2, f, t, end, this.gain(.45, flt), wide); this.osc("sine", f / 2, t, end, this.gain(.35, flt));
      } else if (eng === "fm") {
        const [e, end] = this.env(out, t, a, d, .4, dur, r, v * .3), ratio = FM_RATIOS[Math.min(7, Math.floor(p.shape * 8))];
        const c = this.osc("sine", f, t, end, e), ix = f * ratio * lerp(.2, 6, p.bite * p.bite + .02) * lerp(.5, 1.3, p.tone), m = this.gain(0);
        m.gain.setValueAtTime(ix, t); m.gain.setTargetAtTime(ix * lerp(.05, .5, p.tone), t + a, d / 3);
        this.osc("sine", f * ratio, t, end, m, 4); m.connect(c.frequency); this.osc("sine", f * 1.002, t, end, this.gain(.4, e));
      } else if (eng === "pluck") {
        const b = this.string(Math.round(midi), p), s = this.ctx.createBufferSource(), e = this.gain(0, out), sec = b.duration;
        e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(v * .8, t + Math.min(a, .2));
        const body = this.filt("peaking", lerp(180, 900, p.shape), 1.1, e); body.gain.value = lerp(1, 8, p.shape);
        s.buffer = b; s.connect(body); s.start(t); s.stop(t + sec);
      } else if (eng === "glass") {
        const st = lerp(0, 1, p.shape), rat = [1, lerp(2, 2.76, st), lerp(3, 5.4, st), lerp(4.2, 8.93, st), 11.3];
        rat.forEach((q, i) => {
          if (f * q > 16000) return;
          const g = v * .26 * Math.pow(lerp(.28, .75, p.tone), i) * (i > 2 ? lerp(.3, 1.6, p.bite) : 1);
          const dd = Math.max(.06, (d * 1.6 + r) / (1 + i * 1.1)), n = this.gain(0, out);
          n.gain.setValueAtTime(0, t); n.gain.linearRampToValueAtTime(g, t + a); n.gain.setTargetAtTime(0, t + a, dd / 4);
          this.osc("sine", f * q, t, t + a + dd * 1.8, n, (i % 2 ? 3 : -3));
        });
      } else if (eng === "reed") {
        const [e, end] = this.env(out, t, Math.max(a, .018), d, .8, dur, Math.min(r, .35), v * .2);
        const flt = this.filt("lowpass", xlerp(700, 7500, p.tone), .8, e), hump = this.filt("peaking", 1150, .9, flt); hump.gain.value = 6;
        const w = this.pulse(lerp(.45, .14, p.bite)), wide = lerp(1, 17, p.shape);
        [-wide, 0, wide].forEach((c, i) => this.osc(w, f * (i === 1 && p.shape > .75 ? .5 : 1), t, end, this.gain(.4, hump), c));
        const tr = this.gain(.05 * v); tr.connect(e.gain); this.osc("sine", 5.6, t, end, tr);
      } else if (eng === "vox") {
        const [e, end] = this.env(out, t, Math.max(a, .03), d, .75, dur, r, v * .9), q = p.shape * 3.999, i = Math.floor(q), k = q - i;
        const src = this.gain(1), o = this.osc("sawtooth", f, t, end, src), vib = this.gain(f * .009); vib.connect(o.frequency); this.osc("sine", 5.2, t, end, vib);
        this.osc("sawtooth", f, t, end, src, 9);
        VOWELS[i].forEach((hz, j) => { const c = lerp(hz, VOWELS[i + 1][j], k) * lerp(.82, 1.2, p.tone); const bp = this.filt("bandpass", c, 9 - j * 1.5, this.gain([.55, .34, .14][j], e)); src.connect(bp); });
        if (p.bite > .03) { const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.connect(this.filt("bandpass", 2400, .7, this.gain(p.bite * .16, e))); s.start(t); s.stop(end); }
      } else if (eng === "grain") {
        const [e, end] = this.env(out, t, Math.max(a, .02), d, .8, dur, r, v * .95), flt = this.filt("lowpass", xlerp(500, 13000, p.tone), .6, e);
        const size = lerp(.05, .32, p.shape), span = end - t, n = Math.min(34, Math.ceil(span / size * 2.4)), b = this.cloud(), sd = Math.round(t * 997) + midi;
        for (let i = 0; i < n; i++) {
          const at = t + (i + hash(sd, i, 1) * p.bite) * span / n, g = this.gain(0), pan = this.ctx.createStereoPanner(), s = this.ctx.createBufferSource();
          g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(.7, at + size / 2); g.gain.linearRampToValueAtTime(0, at + size);
          pan.pan.value = (hash(sd, i, 2) * 2 - 1) * lerp(.2, .95, p.bite); s.buffer = b;
          s.playbackRate.value = f / 220 * (hash(sd, i, 3) < p.bite * .4 ? 2 : 1); s.connect(g).connect(pan).connect(flt); s.start(at, hash(sd, i, 4) * 1.6); s.stop(at + size + .02);
        }
      } else if (eng === "chip") {
        const [e, end] = this.env(out, t, a, d, .5, dur, Math.min(r, .5), v * .24), flt = this.filt("lowpass", xlerp(1200, 15000, p.tone), .5, e);
        const o = this.osc(p.shape < .12 ? "triangle" : this.pulse(lerp(.5, .1, p.shape)), f, t, end, flt);
        if (p.bite > .12) { const seq = p.bite > .7 ? [1, 1.4983, 2, 3] : p.bite > .4 ? [1, 1.4983, 2] : [1, 2]; for (let i = 0, x = t; x < end && i < 60; i++, x += .042) o.frequency.setValueAtTime(f * seq[i % seq.length], x); }
      }
    }
  }

  // ---------- loop model ----------
  // note: [step, row, len, vel, chance, ratchet, nudge]
  const N0 = [0, 0, 1, .8, 1, 1, 0];
  const full = n => N0.map((d, i) => n[i] ?? d);
  function slim(n) { const a = full(n).map((v, i) => i > 2 ? Math.round(v * 100) / 100 : v); while (a.length > 2 && a[a.length - 1] === N0[a.length - 1]) a.pop(); return a; }
  const FX0 = { drive: .15, crush: 0, dust: .06, wow: .15, size: .45, time: .75, feedback: .38, pump: .25 };
  const SCENES = ["A", "B", "C", "D"];
  let uid = 0;
  const newTrack = (eng = "analog", o = {}) => ({
    id: "t" + Date.now().toString(36) + (uid++), eng, kit: "dust", oct: 0, len: 16, div: 1, chord: 0, follow: eng !== "drums",
    lvl: .7, pan: 0, echo: .1, space: .15, mute: false, solo: false, lock: false, ...o,
    p: { ...P0, ...(eng === "drums" ? { tone: .4, bite: .4, decay: .4 } : {}), ...(o.p || {}) },
    notes: { A: [], B: [], C: [], D: [], ...(o.notes || {}) }
  });
  function normalize(l) {
    l = l || {};
    const out = { bpm: clamp(+l.bpm || 88, 40, 200), base: l.base || "A2", mode: MODES[l.mode] ? l.mode : "dorian", swing: clamp(l.swing ?? .1, 0, .6), bar: l.bar === 12 ? 12 : 16, bars: [1, 2, 4].includes(l.bars) ? l.bars : 2,
      prog: Array.isArray(l.prog) && l.prog.length ? l.prog.slice(0, 8).map(x => x | 0) : [0], song: String(l.song || "A").replace(/[^A-D]/g, "").slice(0, 32) || "A",
      seed: l.seed | 0, wander: clamp(l.wander ?? 0, 0, 1), fx: { ...FX0, ...(l.fx || {}) }, tracks: [] };
    if (Array.isArray(l.stroke) && l.stroke.length) out.stroke = l.stroke.slice(0, 512);
    const mv = cleanMoves(l.moves); if (mv) out.moves = mv;
    out.tracks = (Array.isArray(l.tracks) ? l.tracks : []).slice(0, 8).map((t, i) => {
      const n = newTrack(VOICES[t.eng] ? t.eng : "analog", t); if (!t.id) n.id = "t" + i;
      if (!KITS[n.kit]) n.kit = "dust";
      n.len = clamp(n.len | 0, 1, 64); if (![.5, 1, 2].includes(n.div)) n.div = 1;
      SCENES.forEach(s => { n.notes[s] = (n.notes[s] || []).map(full); });
      return n;
    });
    return out;
  }
  function pack(l) {
    const r = v => typeof v === "number" ? Math.round(v * 1000) / 1000 : v;
    const o = { ...l, swing: r(l.swing), wander: r(l.wander), fx: {} };
    for (const k in l.fx) o.fx[k] = r(l.fx[k]);
    if (!l.stroke) delete o.stroke;
    delete o.moves;
    if (l.moves) {
      const ix = new Map(l.tracks.map((t, i) => [t.id, "t" + i])), lanes = {};
      for (const k in l.moves.lanes) {
        const [a, b] = k.split(":"), own = a[0] === "t";
        if (own && !ix.has(a)) continue;
        lanes[own ? ix.get(a) + ":" + b : k] = l.moves.lanes[k].map(e => [e[0], r(e[1])]).filter((e, i, x) => !i || x[i - 1][1] !== e[1]);
      }
      if (Object.keys(lanes).length) o.moves = { len: l.moves.len, lanes };
    }
    o.tracks = l.tracks.map((t, i) => {
      const x = { id: "t" + i, eng: t.eng };
      const d = newTrack(t.eng);
      for (const k of ["role", "kit", "oct", "len", "div", "chord", "follow", "lvl", "pan", "echo", "space", "mute"]) if (t[k] !== d[k] && !(k === "kit" && t.eng !== "drums")) x[k] = r(t[k]);
      if (t.eng === "drums") x.kit = t.kit;
      x.p = {}; for (const k in t.p) x.p[k] = r(t.p[k]);
      x.notes = {}; SCENES.forEach(s => { if (t.notes[s].length) x.notes[s] = t.notes[s].map(slim); });
      return x;
    });
    return o;
  }

  // ---------- moves: recorded sliders, mutes, bends, and scenes ----------
  // lanes[key] = [[step, value], ...]. keys: "t0:lvl", "t0:p.tone", "fx:crush", "loop:swing", "bend:low", "scene"
  const LANE = /^(?:t\w+:(?:lvl|pan|echo|space|mute|solo|p\.(?:tone|bite|shape|attack|decay|move|rate))|fx:(?:drive|crush|dust|wow|feedback|pump)|loop:(?:swing|wander)|bend:(?:low|high|stutter|echo|crush|oct)|scene)$/;
  function cleanMoves(m) {
    if (!m || typeof m !== "object" || !m.lanes) return null;
    const len = clamp(m.len | 0, 1, 512), lanes = {};
    for (const k of Object.keys(m.lanes).slice(0, 80)) {
      if (!LANE.test(k) || !Array.isArray(m.lanes[k])) continue;
      const a = m.lanes[k].filter(e => Array.isArray(e) && e[0] >= 0 && e[0] < len && (k === "scene" ? /^[A-D]?$/.test(e[1]) : Number.isFinite(e[1]))).slice(0, 512).map(e => [e[0] | 0, k === "scene" ? e[1] : clamp(e[1], -1, 1)]).sort((x, y) => x[0] - y[0]);
      if (a.length) lanes[k] = a;
    }
    return Object.keys(lanes).length ? { len, lanes } : null;
  }
  function laneAt(a, s) { let v = a[a.length - 1][1]; for (const e of a) { if (e[0] > s) break; v = e[1]; } return v; }
  function effective(l, n, perf, touch) {
    const lanes = l.moves && l.moves.lanes, bend = { ...perf }; let e = l, scene = "";
    const copy = () => { if (e === l) e = { ...l, fx: { ...l.fx }, tracks: l.tracks.map(t => ({ ...t, p: { ...t.p } })) }; };
    if (lanes) {
      copy(); const by = new Map(e.tracks.map(t => [t.id, t])), s = n % l.moves.len;
      for (const k in lanes) {
        if (touch && touch.has(k)) continue;
        const v = laneAt(lanes[k], s); if (k === "scene") { scene = v; continue; }
        const [o, p] = k.split(":");
        if (o === "fx") e.fx[p] = v; else if (o === "loop") e[p] = v; else if (o === "bend") bend[p] = bend[p] || !!v;
        else { const t = by.get(o); if (!t) continue; if (p.startsWith("p.")) t.p[p.slice(2)] = v; else t[p] = p === "mute" || p === "solo" ? !!v : v; }
      }
    }
    if (bend.echo) { copy(); e.fx.feedback = .9; e.tracks.forEach(t => { t.echo = Math.max(.7, t.echo); }); }
    if (bend.crush) { copy(); e.fx.drive = Math.max(.5, e.fx.drive); e.fx.crush = .92; }
    return { loop: e, bend, scene };
  }
  function runStep(g, l, hex, n, t, st, onnote) {
    const e = effective(l, n, st.perf, st.touch); let at = n;
    if (e.bend.stutter) { if (st.stut == null) st.stut = n; at = st.stut + (n - st.stut) % 2; } else st.stut = null;
    const scene = sceneAt(l, at, st.hold || e.scene);
    g.apply(e.loop, hex, e.bend, t);
    schedule(g, e.loop, at, t, scene, e.bend, onnote);
    st.eff = e;
    return [at, scene];
  }

  // ---------- player ----------
  class Player {
    constructor() { this.playing = false; this.step = 0; this.perf = {}; this.cue = null; this.hold = null; this.onstep = null; this.onnote = null; this.muted = false; this.touch = new Set(); this.oncue = null; }
    now() { return this.playing ? effective(this.loop, this.step, this.perf, this.touch) : effective({ ...this.loop, moves: null }, 0, this.perf); }
    refresh(all) { if (!this.g || !this.loop) return; if (all) { this.g.vals = {}; this.g.sig.g = ""; } const e = this.now(); this.g.apply(e.loop, this.hex, e.bend); }
    async wake() {
      if (!this.ctx) { this.ctx = new (root.AudioContext || root.webkitAudioContext)({ latencyHint: "interactive" }); this.g = new Graph(this.ctx); this.g.master.gain.value = this.muted ? 0 : 1; this.refresh(); }
      if (this.ctx.state !== "running") await this.ctx.resume();
    }
    load(loop, hex) { this.loop = loop; this.hex = hex; this.refresh(); }
    mute(v) { this.muted = !!v; if (this.g) this.g.set(this.g.master.gain, v ? 0 : 1); }
    async play(from = 0) {
      await this.wake(); this.stop(true);
      this.step = from; this.next = this.ctx.currentTime + .06; this.playing = true; this.stut = null; this.refresh(true);
      this.g.set(this.g.trim.gain, .8, .01);
      const tick = () => {
        const ahead = root.document && document.hidden ? 1.8 : .14;
        if (this.next < this.ctx.currentTime - .3) this.next = this.ctx.currentTime + .05;
        while (this.playing && this.next < this.ctx.currentTime + ahead) this.advance();
      };
      this.timer = setInterval(tick, 25); tick();
    }
    stop(quick) {
      this.playing = false; clearInterval(this.timer);
      if (this.g && !quick) { this.g.set(this.g.trim.gain, 0, .06); this.g.set(this.g.eFb.gain, 0, .1); setTimeout(() => { if (!this.playing) this.refresh(true); }, 500); }
    }
    advance() {
      const l = this.loop, d = 60 / l.bpm / 4, n = this.step;
      if (this.cue && n % l.bar === 0) { this.hold = this.cue === "song" ? null : this.cue; this.cue = null; if (this.oncue) this.oncue(this.hold || "", n); }
      const [at, scene] = runStep(this.g, l, this.hex, n, this.next, this, this.onnote);
      if (this.onstep) this.onstep(at, this.next, scene, n);
      this.step++; this.next += d;
    }
    async tap(tr, row, vel = .85, dur = .3) { await this.wake(); if (this.g.trim.gain.value < .1 || !this.playing) this.g.set(this.g.trim.gain, .8, .005); fire(this.g, this.loop, tr, row, this.ctx.currentTime + .005, dur, vel, 0, 0); }
    punch(k, on) { this.perf[k] = on; this.refresh(); }
  }
  const sceneAt = (l, n, hold) => hold || l.song[Math.floor(n / (l.bar * l.bars)) % l.song.length] || "A";

  function rowMidi(l, tr, row, offset = 0) { return toMidi(l.base) + 12 + tr.oct * 12 + degree(MODES[l.mode], row + offset); }
  const CHORDS = [[0], [0, 2, 4], [0, 2, 4, 6], [0, 4], [0, 7]];
  function fire(g, l, tr, row, t, dur, v, offset, oct) {
    const c = g.chans.get(tr.id); if (!c) return;
    if (tr.eng === "drums") { const lane = KITS[tr.kit][row]; if (lane) g.drum(c.in, lane, t, v * .8, tr.p, tr.oct * .5 + oct); return; }
    const ch = CHORDS[tr.chord] || CHORDS[0], k = 1 / Math.pow(ch.length, .55);
    ch.forEach((x, i) => g.voice(tr.eng, c.in, t + i * .012, clamp(rowMidi(l, tr, row + x, offset) + oct * 12, 14, 120), dur, v * k, tr.p));
  }
  function schedule(g, l, n, t, scene, perf, onnote) {
    const d = 60 / l.bpm / 4, bar = Math.floor(n / l.bar), offset = l.prog[bar % l.prog.length];
    if (l.stroke) {
      const [x, y] = l.stroke[n % l.stroke.length], ctx = g.ctx;
      g.light.frequency.setTargetAtTime(HW.lightHz(clamp(g.bright + (.5 - y) * .9, 0, 1)), t, d); g.spaceOut.gain.setTargetAtTime(lerp(.35, 1.8, x), t, d);
    }
    const solo = l.tracks.some(x => x.solo);
    l.tracks.forEach((tr, ti) => {
      if (tr.mute || (solo && !tr.solo)) return;
      const subs = tr.div === 2 ? 2 : 1;
      for (let s = 0; s < subs; s++) {
        const pos = n * tr.div + s; if (pos % 1) continue;
        const st = pos % tr.len, lap = Math.floor(pos / tr.len) % 16, sd = d / tr.div;
        const swing = (n % 2 === 1 && s === 0) ? d * l.swing * .6 : 0;
        tr.notes[scene].forEach((q, qi) => {
          if (q[0] !== st) return;
          let [, row, len, vel, chance, rat, nudge] = q;
          if (chance < 1 && hash(l.seed, ti, lap, qi, 11) > chance) return;
          if (l.wander) {
            const w = hash(l.seed, ti, lap, qi, 23);
            if (w < l.wander * .35 && lap) { if (tr.eng === "drums") { if (w < l.wander * .12) return; } else row += w < l.wander * .17 ? 1 : -1; }
            vel *= 1 - hash(l.seed, ti, lap, qi, 31) * l.wander * .45;
          }
          const at = t + s * sd + swing + nudge * sd * .45 + hash(ti, n, qi) * .004;
          for (let r = 0; r < rat; r++) fire(g, l, tr, row, Math.max(at + r * sd / rat, g.ctx.currentTime), rat > 1 ? sd / rat * .8 : sd * len * .96, vel * (r ? .82 : 1), tr.follow ? offset : 0, perf && perf.oct ? 1 : 0);
          if (tr.eng === "drums" && row === 0 && l.fx.pump) { const p = g.pump.gain; p.setTargetAtTime(1 - l.fx.pump * .85, at, .006); p.setTargetAtTime(1, at + .05, .09); }
          if (onnote) onnote({ track: ti, row, vel, time: at, drum: tr.eng === "drums" });
        });
      }
    });
  }
  async function render(loop, hex, bars, sr = 44100) {
    const l = normalize(loop), d = 60 / l.bpm / 4, steps = bars * l.bar, len = steps * d + 2.5;
    const ctx = new OfflineAudioContext(2, Math.ceil(len * sr), sr), g = new Graph(ctx);
    const st = {}, e0 = effective(l, 0); g.apply(e0.loop, hex, e0.bend);
    for (let n = 0; n < steps; n++) runStep(g, l, hex, n, .05 + n * d, st, null);
    g.trim.gain.setValueAtTime(.8, .05 + steps * d + .6); g.trim.gain.linearRampToValueAtTime(0, len - .05);
    return ctx.startRendering();
  }
  function wav(buf) {
    const n = buf.length, v = new DataView(new ArrayBuffer(44 + n * 4)), s = (o, x) => [...x].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    s(0, "RIFF"); v.setUint32(4, 36 + n * 4, true); s(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
    v.setUint32(24, buf.sampleRate, true); v.setUint32(28, buf.sampleRate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); s(36, "data"); v.setUint32(40, n * 4, true);
    const a = buf.getChannelData(0), b = buf.getChannelData(1);
    for (let i = 0; i < n; i++) { v.setInt16(44 + i * 4, clamp(a[i], -1, 1) * 32767, true); v.setInt16(46 + i * 4, clamp(b[i], -1, 1) * 32767, true); }
    return new Blob([v], { type: "audio/wav" });
  }

  // ---------- growing a loop from colour + energy ----------
  const VEL = { X: 1, x: .8, o: .55, "-": .32 };
  function lanes(spec, R, loose) {
    const out = [];
    for (const row in spec) [...spec[row]].forEach((c, i) => { if (VEL[c]) out.push([i, +row, 1, VEL[c], c === "-" && loose ? .6 : 1, 1, 0]); });
    return out;
  }
  const GROOVES = {
    still:  { bpm: [58, 74], swing: .05, kit: "dust", drums: { 0: "x...............", 7: "..o.....-...o...", 6: "......-.......-." }, bass: "x...............", chords: "x...............", voices: { bass: "analog", chords: ["grain", "vox", "glass"], lead: ["glass", "pluck", "fm"] } },
    lofi:   { bpm: [72, 88], swing: .32, kit: "dust", drums: { 0: "X.....x..-x.....", 1: "....X.......X..-", 3: "x-x-x-x-x-x-x-x-", 7: "..-...-...-...-." }, bass: "x.....x..x......", chords: "x.........o.....", voices: { bass: "analog", chords: ["fm", "reed", "analog"], lead: ["pluck", "glass", "vox"] } },
    cumbia: { bpm: [86, 104], swing: .12, kit: "cumbia", drums: { 0: "X.....o.X...x...", 2: "..x...x...x...x.", 4: "x...x...x...x...", 3: "..xo..xo..xo..xo", 5: "......x.....x.x-", 7: "x...x...x...x..." }, bass: "x.......x...x...", chords: "..x...x...x...x.", voices: { bass: "pluck", chords: ["reed"], lead: ["reed", "pluck", "analog"] } },
    house:  { bpm: [112, 126], swing: .1, kit: "808", drums: { 0: "X...X...X...X...", 2: "....x.......x...", 4: "..x...x...x...x.", 3: "o-.oo-.oo-.oo-.o", 6: "...-..-....-..-." }, bass: "..x..x..x.x..x..", chords: "x..x..x.........", voices: { bass: "fm", chords: ["analog", "fm"], lead: ["fm", "glass", "vox"] } },
    broken: { bpm: [128, 168], swing: .04, kit: "machine", drums: { 0: "X..x......x..-..", 1: "....X..-.-..X..-", 3: "x.xox.xxx.xox.xo", 5: "..............o.", 7: "......o........." }, bass: "x.....x...x.....", chords: "x...............", voices: { bass: "analog", chords: ["vox", "grain", "analog"], lead: ["chip", "fm", "pluck"] } },
    arcade: { bpm: [104, 140], swing: 0, kit: "arcade", drums: { 0: "X...x...X..xx...", 1: "....X.......X...", 3: "x.o.x.o.x.o.x.oo", 4: "..............-." }, bass: "x.xx.xx.x.xx.xx.", chords: "x...x...x...x...", voices: { bass: "chip", chords: ["chip"], lead: ["chip", "fm"] } },
    waltz:  { bpm: [84, 116], swing: .08, bar: 12, kit: "dust", drums: { 0: "X...........", 6: "....o...o...", 7: "..-.x.-.x.-." }, bass: "x...........", chords: "....o...o...", voices: { bass: "pluck", chords: ["reed", "glass"], lead: ["pluck", "vox", "glass"] } }
  };
  const PROGS = [[0], [0, 0, 3, 4], [0, 5, 3, 4], [0, 3, 0, 4], [0, 2, 3, 0], [0, 6, 5, 6], [0, 4, 5, 3], [5, 3, 0, 4]];

  function melody(R, len, bar, density, span) {
    const motif = [], half = len / 2; let deg = Math.floor(R() * 3) * 2;
    for (let i = 0; i < half; i++) {
      const strong = i % 4 === 0 ? .5 : i % 2 === 0 ? .25 : -.05;
      if (R() < density * .75 + strong * density) {
        deg += [-2, -1, -1, 1, 1, 2, 3, -3][Math.floor(R() * 8)]; if (deg < 0) deg = -deg; if (deg > span) deg = 2 * span - deg;
        if (i % 8 === 0) deg = Math.round(deg / 2) * 2;
        motif.push([i, clamp(deg, 0, 14), R() < .25 ? 3 : R() < .4 ? 2 : 1, i % 4 === 0 ? .85 : .6, R() < .2 ? .7 : 1, 1, 0]);
      }
    }
    if (!motif.length) motif.push([0, 0, 4, .8, 1, 1, 0]);
    return motif.concat(motif.map((n, i) => { const m = n.slice(); m[0] += half; if (i > motif.length * .6) m[1] = clamp(m[1] + [-2, -1, 1, 2][Math.floor(R() * 4)], 0, 14); return m; }));
  }
  const hits = (s, fn) => [...s].map((c, i) => VEL[c] ? fn(i, VEL[c]) : null).filter(Boolean);

  function pickGroove(hex, energy, R) {
    const { h, s, l } = hexToHsl(hex);
    const pool = energy < .25 ? ["still", "still", "waltz", "lofi"] : energy < .55 ? ["lofi", "cumbia", "waltz", "lofi"] : energy < .8 ? ["cumbia", "house", "arcade", "cumbia"] : ["house", "broken", "arcade", "broken"];
    if (h > .02 && h < .16 && s > .4 && energy > .3) pool.push("cumbia", "cumbia");
    if (l < .3) pool.push(energy > .5 ? "broken" : "still");
    return pool[Math.floor(R() * pool.length)];
  }
  function growPart(role, gv, R, energy, bar) {
    const len = role === "lead" ? bar * 2 : bar, g = GROOVES[gv];
    const fit = s => bar === s.length ? s : (s + s).slice(0, bar);
    const out = { A: [], B: [], C: [], D: [] };
    if (role === "drums") {
      const base = lanes(Object.fromEntries(Object.entries(g.drums).map(([k, v]) => [k, fit(v)])), R, true);
      const keep = base.filter(n => n[3] > .6 || R() < .35 + energy * .75);
      out.A = keep.filter(n => n[3] > .4); out.B = keep;
      out.C = base.filter(n => n[1] > 2 && R() < .5).map(n => { const m = n.slice(); m[3] *= .7; return m; });
      out.D = keep.concat([[bar - 2, 1, 1, .6, .8, 2, 0], [bar - 1, 5, 1, .6, .7, R() < .5 ? 3 : 2, 0]]).filter((n, i, a) => a.findIndex(m => m[0] === n[0] && m[1] === n[1]) === i);
    } else if (role === "bass") {
      const deg = i => i === 0 ? 0 : [0, 4, 4, 2, 7][Math.floor(R() * 5)];
      const mk = x => hits(fit(g.bass), (i, v) => i && R() < x ? null : [i, gv === "cumbia" ? (i === 0 ? 0 : i === 8 ? 4 : 2) : deg(i), gv === "still" || gv === "waltz" ? 8 : 2, v, 1, 1, 0]);
      out.A = mk(.15); out.B = mk(.05); out.C = [[0, 0, Math.min(bar, 12), .7, 1, 1, 0]]; out.D = mk(0);
    } else if (role === "chords") {
      const mk = long => hits(fit(g.chords), (i, v) => [i, 0, long ? bar - 2 : gv === "cumbia" || gv === "waltz" ? 1 : gv === "still" ? bar - 2 : 3, v * .8, 1, 1, 0]);
      out.A = mk(); out.B = mk(); out.C = [[0, 0, bar - 1, .6, 1, 1, 0]]; out.D = mk();
    } else if (role === "lead") {
      const dn = lerp(.18, .62, energy);
      out.A = melody(R, len, bar, dn, 7); out.B = melody(R, len, bar, dn * 1.15, 10); out.C = melody(R, len, bar, dn * .45, 7);
      out.D = out.A.concat(melody(R, len, bar, dn * .5, 12).map(n => { const m = n.slice(); m[1] = clamp(m[1] + 2, 0, 14); m[3] *= .6; return m; })).filter((n, i, a) => a.findIndex(m => m[0] === n[0] && m[1] === n[1]) === i);
    } else {
      out.A = []; const n = 3 + Math.floor(R() * 3);
      for (const s of ["B", "C", "D"]) for (let i = 0; i < n; i++) out[s].push([Math.floor(R() * bar), 4 + Math.floor(R() * 9), 2, .4 + R() * .3, .35 + R() * .4, R() < .25 ? 2 : 1, 0]);
    }
    SCENES.forEach(s => { out[s].forEach(n => { n[2] = clamp(n[2], 1, len - n[0]); }); out[s].sort((a, b) => a[0] - b[0]); });
    return { notes: out, len };
  }
  function grow(hex, energy = .4, groove = "auto", seed = 1, prev = null) {
    const R = rng(seed), gv = GROOVES[groove] ? groove : pickGroove(hex, energy, R), g = GROOVES[gv], { s, l } = hexToHsl(hex), bar = g.bar || 16;
    const one = a => Array.isArray(a) ? a[Math.floor(R() * a.length)] : a, bright = clamp(l * 1.1, .2, .9);
    const mk = (role, eng, o) => { const part = growPart(role, gv, R, energy, bar); return newTrack(eng, { role, ...part, ...o }); };
    const jig = (p) => { for (const k in p) p[k] = clamp(p[k] + (R() - .5) * .16, 0, 1); return p; };
    const tracks = [
      mk("drums", "drums", { kit: g.kit, lvl: gv === "still" ? .5 : .82, space: .06, echo: 0, p: { tone: .4, bite: .35 + energy * .3, shape: .35, decay: .42 } }),
      mk("bass", g.voices.bass, { oct: -1, lvl: .78, echo: 0, space: .03, p: jig({ tone: .3 + bright * .2, bite: .25, shape: .4, decay: .45 }) }),
      mk("chords", one(g.voices.chords), { oct: 0, chord: 1, lvl: .52, pan: -.18, echo: .14, space: .35, p: jig({ tone: bright * .8, bite: .2 + s * .2, shape: .45, attack: gv === "still" ? .6 : .12, decay: .5, move: .12, rate: .2 }) }),
      mk("lead", one(g.voices.lead), { oct: 1, lvl: .58, pan: .14, echo: .34, space: .3, follow: R() < .7, p: jig({ tone: bright, bite: .3, shape: .4, attack: .05, decay: .48 }) }),
      mk("spark", one(["glass", "grain", "fm", "chip"]), { oct: 2, lvl: .3, pan: .45, echo: .5, space: .5, p: jig({ tone: .6, bite: .3, shape: .5, decay: .5 }) })
    ];
    const t = tuningFor(hex);
    const loop = normalize({ bpm: Math.round(lerp(g.bpm[0], g.bpm[1], clamp(energy * .7 + R() * .3, 0, 1))), swing: g.swing, bar, bars: 2, base: t.base, mode: t.mode, seed, wander: .15 + energy * .15,
      prog: PROGS[Math.floor(R() * PROGS.length)], song: ["AABA", "ABAC", "ABCD", "CABD"][Math.floor(R() * 4)], fx: { drive: .08 + s * .22, crush: gv === "arcade" ? .2 : 0, dust: gv === "lofi" ? .16 : .05, wow: gv === "lofi" || gv === "still" ? .4 : .1, size: lerp(.75, .3, energy), time: .75, feedback: .38, pump: gv === "house" ? .55 : .2 }, tracks });
    if (prev) prev.tracks.forEach((p, i) => { if (p.lock) loop.tracks[i] = p; });
    loop.groove = gv;
    return loop;
  }

  function strokeColor(hex, pt) {
    const { h, s, l } = hexToHsl(hex);
    return hslToHex(h + (pt[0] - .5) * .3, s, clamp(l + (.5 - pt[1]) * .5, .06, .94));
  }

  const HW = { strokeColor, LANE, laneAt, effective, MODES, KITS, VOICES, GROOVES, PROGS, SCENES, CHORDS, FX0, P0, NAMES, Player, Graph, normalize, pack, full, slim, newTrack, grow, growPart, rng, hash, render, wav, hexToHsl, hslToHex, tuningFor, toMidi, noteName, rowMidi, sceneAt, clamp, lerp,
    lightHz: l => xlerp(1500, 18000, clamp(l * 1.25 + .1, 0, 1)) };
  root.HW = HW;
})(typeof window !== "undefined" ? window : globalThis);
