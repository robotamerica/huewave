(async () => {
  // =========================
  // huewave app.js (legacy + Tone.js engines)
  // =========================

  // ---------- DOM helpers ----------
  const $ = (q, el = document) => el.querySelector(q);

  // ---------- Play/Pause icon + tile UI ----------
  const PLAY_SVG  = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7-11-7z"></path></svg>`;
  const PAUSE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h5v14H6zM13 5h5v14h-5z"></path></svg>`;

  function setTilePlaying(tile, isOn) {
    if (!tile) return;
    tile.classList.toggle("playing", !!isOn);
    const btn = tile.querySelector(".play");
    if (btn) btn.innerHTML = isOn ? PAUSE_SVG : PLAY_SVG;
  }
  function resetAllTilesUI() {
    document.querySelectorAll(".tile.playing").forEach(t => setTilePlaying(t, false));
  }
  let playBusy = false;

  // ---------- Theme, to-top, mute ----------
  const THEME_KEY = "huewave/theme";
  const prefersDark = matchMedia("(prefers-color-scheme: dark)").matches;
  const savedTheme = localStorage.getItem(THEME_KEY);
  document.documentElement.setAttribute("data-theme", savedTheme || (prefersDark ? "dark" : "light"));
  $("#themeBtn")?.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme");
    const nxt = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", nxt);
    localStorage.setItem(THEME_KEY, nxt);
    const meta = document.querySelector('meta[name="theme-color"]');
    meta && meta.setAttribute("content", getComputedStyle(document.body).backgroundColor);
  });

  const toTop = $("#toTop");
  const onScroll = () => toTop?.classList.toggle("visible", window.scrollY > 240);
  toTop?.addEventListener("click", () => scrollTo({ top: 0, behavior: "smooth" }));
  document.addEventListener("scroll", onScroll, { passive: true }); onScroll();

  let muted = JSON.parse(localStorage.getItem("huewave/muted") || "false");
  $("#muteBtn")?.addEventListener("click", () => { ensureCtx(); setMuted(!muted); });

  // ---------- Tickers ----------
  const MOOD = ["mood","estado de ánimo","humeur","stimmung","umore","humor","stemming","humör","humør","mieliala","nastrój","nálada","hangulat","stare","настроение","настрій","διάθεση","ruh hali","مزاج","מצב רוח","मूड","মুড","気分","기분","心情","心情","tâm trạng","suasana","suasana hati","damdamin","sauti ya hisia","አመለካከት"];
  const SOUND = ["sound","sonido","son","klang","suono","som","geluid","ljud","lyd","ääni","dźwięk","zvuk","hang","sunet","звук","звук","ήχος","ses","صوت","צליל","ध्वनि","শব্দ","音","소리","声音","聲音","âm thanh","bunyi","tunog","sauti","ድምፅ"];
  function cycle(el, words, base=2200, jitter=900){
    if(!el) return;
    let i=0;
    const step=()=>{ el.style.opacity=0; setTimeout(()=>{ el.textContent=words[i%words.length]; el.style.opacity=1; i++; setTimeout(step, base+Math.floor(Math.random()*jitter)); },220); };
    el.textContent=words[0];
    setTimeout(step, base+Math.floor(Math.random()*jitter));
  }
  cycle($("#moodTicker"), MOOD, 2200, 800);
  cycle($("#soundTicker"), SOUND, 3000, 1200);

  // ---------- Color utils ----------
  function hexToHsl(hex){
    const m=/^#?([0-9a-f]{6})$/i.exec(hex||""); if(!m) return {h:0,s:0,l:0.5};
    const n=parseInt(m[1],16), r=((n>>16)&255)/255, g=((n>>8)&255)/255, b=(n&255)/255;
    const max=Math.max(r,g,b), min=Math.min(r,g,b), l=(max+min)/2; let h=0,s=0;
    if(max!==min){ const d=max-min; s=l>0.5?d/(2-max-min):d/(max+min);
      switch(max){case r:h=(g-b)/d+(g<b?6:0);break;case g:h=(b-r)/d+2;break;default:h=(r-g)/d+4;} h/=6; }
    return {h,s,l};
  }

  // ---------- Music theory ----------
  const NOTE_INDEX={C:0,"C#":1,Db:1,D:2,"D#":3,Eb:3,E:4,F:5,"F#":6,Gb:6,G:7,"G#":8,Ab:8,A:9,"A#":10,Bb:10,B:11};
  const A4=440,A4_MIDI=69, midiToFreq=m=>A4*Math.pow(2,(m-A4_MIDI)/12);
  function noteToMidi(n="A3"){ const m=/^([A-G](?:#|b)?)\s*(-?\d+)$/.exec(String(n).trim()); if(!m) return 57; const[,nm,o]=m; return (parseInt(o,10)+1)*12+(NOTE_INDEX[nm]??9); }
  const MODES={
    ionian:[0,2,4,5,7,9,11],dorian:[0,2,3,5,7,9,10],phrygian:[0,1,3,5,7,8,10],lydian:[0,2,4,6,7,9,11],
    mixolydian:[0,2,4,5,7,9,10],aeolian:[0,2,3,5,7,8,10],locrian:[0,1,3,5,6,8,10],
    pent_major:[0,2,4,7,9],pent_minor:[0,3,5,7,10],
    harm_minor:[0,2,3,5,7,8,11], mel_minor:[0,2,3,5,7,9,11],
    whole_tone:[0,2,4,6,8,10], octatonic:[0,2,3,5,6,8,9,11], blues_minor:[0,3,5,6,7,10]
  };
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

  // ---------- Legacy WebAudio engine core ----------
  let AudioCtx = window.AudioContext||window.webkitAudioContext;
  let ctx=null, bus=null, preLP=null, agc=null, comp=null, limiter=null, dcBlock=null, master=null, analyser=null;
  let delay=null, delayWet=null, fbHP=null, fbGain=null, padBus=null;

  const EPHEM=new Set(); const regE=n=>(n&&n.connect&&EPHEM.add(n),n);

  function makeCompressor(){
    try {
      return new DynamicsCompressorNode(ctx,{threshold:-18,knee:18,ratio:3,attack:0.006,release:0.16});
    } catch {
      const c = ctx.createDynamicsCompressor?.() || {threshold:{},knee:{},ratio:{},attack:{},release:{}, connect(){}};
      try { c.threshold.value=-18; c.knee.value=18; c.ratio.value=3; c.attack.value=0.006; c.release.value=0.16; } catch {}
      return c;
    }
  }
  function makeStereoPanner(){
    if (typeof ctx.createStereoPanner === "function") return ctx.createStereoPanner();
    const g = ctx.createGain();
    g.pan = { value:0, set value(_) {}, setValueAtTime(){}, linearRampToValueAtTime(){}, cancelScheduledValues(){} };
    return g;
  }

  function setMuted(v){
    muted=!!v;
    try { loopPlayer && loopPlayer.mute(muted); } catch {}
    if(master && ctx){ const t=ctx.currentTime; try{ master.gain.cancelScheduledValues(t); master.gain.linearRampToValueAtTime(muted?0.0:0.96, t+0.06);}catch{} }
    localStorage.setItem("huewave/muted", JSON.stringify(muted));
    const icon=$("#muteBtn svg"); if(icon) icon.closest("button").classList.toggle("off", muted);
  }
  setMuted(muted);

  function makeLimiter(){ const ws=ctx.createWaveShaper(); const N=2048,c=new Float32Array(N);
    for(let i=0;i<N;i++){ const x=(i/(N-1))*2-1; c[i]=Math.max(-0.985, Math.min(0.985, x)); } ws.curve=c; ws.oversample="4x"; return ws; }

  async function ensureCtx(){
    if(ctx){ if(ctx.state!=="running"){ try{await ctx.resume();}catch{} } return; }
    try{ ctx=new AudioCtx({latencyHint:"interactive"}); }catch{ ctx=new AudioCtx(); }

    bus    = ctx.createGain();        bus.gain.value=0.9;
    preLP  = ctx.createBiquadFilter();preLP.type="lowpass"; preLP.frequency.value=16000; preLP.Q.value=0.5;
    agc    = ctx.createGain();        agc.gain.value=1.0;
    comp   = makeCompressor();
    limiter= makeLimiter();
    dcBlock= ctx.createBiquadFilter();dcBlock.type="highpass"; dcBlock.frequency.value=25;
    master = ctx.createGain();        master.gain.value = muted?0.0:0.96;
    analyser = ctx.createAnalyser();  analyser.fftSize=2048;
    padBus  = ctx.createGain();       padBus.gain.value=0.0;

    padBus.connect(bus);
    bus.connect(preLP).connect(agc).connect(comp).connect(limiter).connect(dcBlock).connect(master).connect(ctx.destination);
    limiter.connect(analyser);

    rebuildDelay();
    document.addEventListener("visibilitychange",()=>{ if(ctx && ctx.state!=="running") ctx.resume().catch(()=>{}); });
  }

  function makePreDelaySat(drive=1.04){ const ws=regE(ctx.createWaveShaper()); const N=1024,c=new Float32Array(N);
    for(let i=0;i<N;i++){ const x=(i/N)*2-1; c[i]=Math.tanh(x*drive);} ws.curve=c; ws.oversample="2x"; return ws; }

  function rebuildDelay(){
    if(!ctx) return;
    try{ delay && delay.disconnect(); delayWet && delayWet.disconnect(); fbHP && fbHP.disconnect(); fbGain && fbGain.disconnect(); }catch{}
    delay    = regE(ctx.createDelay(0.6)); delay.delayTime.value = 0.16;
    delayWet = regE(ctx.createGain());     delayWet.gain.value   = 0.08;
    fbHP     = regE(ctx.createBiquadFilter()); fbHP.type="highpass"; fbHP.frequency.value=150;
    fbGain   = regE(ctx.createGain());     fbGain.gain.value     = 0.07;

    const preDelaySat = makePreDelaySat(1.04);
    bus.connect(preDelaySat).connect(delay);
    delay.connect(delayWet).connect(comp);
    delay.connect(fbHP).connect(fbGain).connect(delay);
  }

  const buf=new Uint8Array(2048);
  function rmsNow(){ if(!analyser) return 0; analyser.getByteTimeDomainData(buf); let s=0; for(let i=0;i<buf.length;i++){ const v=(buf[i]-128)/128; s+=v*v; } return Math.sqrt(s/buf.length); }
  setInterval(()=>{ if(!ctx||!agc) return; const r=rmsNow(), target=0.17; if(r>target && agc.gain.value>0.8){ const t=ctx.currentTime; try{ agc.gain.setValueAtTime(Math.max(0.8, agc.gain.value-0.02), t);}catch{} } }, 250);

  function waitForSilence(th=0.012, hold=160, timeout=900){
    const start=performance.now(); let ok=0;
    return new Promise(res=>{
      const id=setInterval(()=>{
        const r=rmsNow(); ok = r<th ? ok+33 : 0;
        if(ok>=hold || performance.now()-start>timeout){ clearInterval(id); res(); }
      },33);
    });
  }

  async function hardKillAll(){
    if(!ctx) return;
    const now=ctx.currentTime;
    EPHEM.forEach(n=>{
      try{ n.stop && n.stop(now); }catch{}
      try{ n.gain && n.gain.cancelScheduledValues && n.gain.cancelScheduledValues(now); }catch{}
      try{ n.frequency && n.frequency.cancelScheduledValues && n.frequency.cancelScheduledValues(now); }catch{}
      try{ n.disconnect && n.disconnect(); }catch{}
    });
    EPHEM.clear();
  }

  // ---------- Sources & voices ----------
  function env(t,a=0.006,d=0.06,s=0.6,r=0.14,g=0.22){ const gn=regE(ctx.createGain()); try{
    gn.gain.setValueAtTime(0.0001,t); gn.gain.linearRampToValueAtTime(g,t+a); gn.gain.linearRampToValueAtTime(g*s,t+a+d); gn.gain.exponentialRampToValueAtTime(0.0001,t+a+d+r);
  }catch{} return gn; }
  function osc(type,f){ const o=regE(ctx.createOscillator()); o.type=type; o.frequency.value=f; return o; }
  function noiseSrc(dur=0.2){
    const b = ctx.createBuffer(1, Math.ceil(dur*ctx.sampleRate), ctx.sampleRate);
    const ch = b.getChannelData(0);
    for (let i=0;i<ch.length;i++) ch[i] = Math.random()*2-1;
    const s = regE(ctx.createBufferSource());
    s.buffer = b;
    return s;
  }
  function oscPulse(freq, duty=0.22){
    const o = ctx.createOscillator();
    const N=32, real=new Float32Array(N), imag=new Float32Array(N);
    for(let n=1;n<N;n++){
      const a=(2/(n*Math.PI)) * Math.sin(n*Math.PI*duty);
      real[n]=0; imag[n]=a;
    }
    o.setPeriodicWave(ctx.createPeriodicWave(real, imag, {disableNormalization:false}));
    o.frequency.value=freq;
    return regE(o);
  }

  // Drums
  function kick(t,v=0.72){ const g=env(t,0.002,0.08,0,0.18,v); const o=osc("sine",150); try{
    o.frequency.setValueAtTime(150,t); o.frequency.exponentialRampToValueAtTime(42,t+0.16);
  }catch{} o.connect(g).connect(bus); o.start(t); o.stop(t+0.3); }
  function snare(t,v=0.42){ const dur=0.16; const b=regE(ctx.createBuffer(1,Math.ceil(dur*ctx.sampleRate),ctx.sampleRate)); const ch=b.getChannelData(0); for(let i=0;i<ch.length;i++) ch[i]=Math.random()*2-1; const s=regE(ctx.createBufferSource()); s.buffer=b; const hp=regE(ctx.createBiquadFilter()); hp.type="highpass"; hp.frequency.value=1500; const bp=regE(ctx.createBiquadFilter()); bp.type="bandpass"; bp.frequency.value=1400; bp.Q.value=0.9; const g=env(t,0.001,dur*0.6,0,dur*0.6,v); s.connect(hp).connect(bp).connect(g).connect(bus); s.start(t); s.stop(t+dur); }
  function hat(t,v=0.14,closed=true){ const dur=closed?0.05:0.18; const b=regE(ctx.createBuffer(1,Math.ceil(dur*ctx.sampleRate),ctx.sampleRate)); const ch=b.getChannelData(0); for(let i=0;i<ch.length;i++) ch[i]=Math.random()*2-1; const s=regE(ctx.createBufferSource()); s.buffer=b; const hp=regE(ctx.createBiquadFilter()); hp.type="highpass"; hp.frequency.value=7000; const g=env(t,0.001,closed?0.02:0.05,closed?0:0.3,closed?0.03:0.12,v); s.connect(hp).connect(g).connect(bus); s.start(t); s.stop(t+dur); }

  // Extra percussion & tones
  function clap(t, v=0.28){
    const hits = [0, 0.012, 0.026, 0.05];
    hits.forEach((off,i)=>{
      const dur = 0.12 - i*0.015;
      const s = noiseSrc(dur);
      const hp = regE(ctx.createBiquadFilter()); hp.type="highpass"; hp.frequency.value=1800;
      const bp = regE(ctx.createBiquadFilter()); bp.type="bandpass"; bp.frequency.value=2200; bp.Q.value=0.7;
      const g  = env(t+off, 0.002, 0.04, 0, 0.06, v*(1-i*0.12));
      s.connect(hp).connect(bp).connect(g).connect(bus);
      s.start(t+off); s.stop(t+off+dur);
    });
  }
  function tom(t, pitch=180, v=0.26){
    const o = osc("sine", pitch);
    try{
      o.frequency.setValueAtTime(pitch, t);
      o.frequency.exponentialRampToValueAtTime(pitch*0.76, t+0.18);
    }catch{}
    const g = env(t, 0.002, 0.12, 0, 0.18, v);
    o.connect(g).connect(bus); o.start(t); o.stop(t+0.32);
  }
  function shaker(t, v=0.12){
    const dur=0.06, s=noiseSrc(dur);
    const hp=regE(ctx.createBiquadFilter()); hp.type="highpass"; hp.frequency.value=6000;
    const g=env(t, 0.001, 0.02, 0, 0.05, v);
    s.connect(hp).connect(g).connect(bus); s.start(t); s.stop(t+dur);
  }

  // Melodic
  function blip(t,f,{wave="triangle",dur=0.22,gain=0.18,wobble=0.0025,duty=0.22}={}){
    let source;
    if (wave === "noise") {
      source = noiseSrc(dur);
    } else if (wave === "pulse") {
      source = oscPulse(f, duty);
    } else {
      source = osc(wave, f);
    }
    if (wave !== "noise" && source.frequency){
      const l = osc("sine",5.1);
      const lg = regE(ctx.createGain()); lg.gain.value = f*wobble;
      l.connect(lg); try{ lg.connect(source.frequency); }catch{}
      l.start(t); l.stop(t+dur+0.05);
    }
    const g=env(t,0.01,dur*0.4,0.55,Math.max(0.1,dur*0.55),gain);
    source.connect(g).connect(bus);
    source.start?.(t); source.stop?.(t+dur+0.05);
  }
  function chord(t,fs,{wave="triangle",gain=0.15,dur=0.4}={}){ const g=env(t,0.012,0.12,0.45,0.26,gain); g.connect(bus); fs.forEach(f=>{ const o=osc(wave,f); o.connect(g); o.start(t); o.stop(t+dur); }); }

  // Bass & FM
  function bassNote(t, f, v=0.22){
    const o = osc("sawtooth", f);
    const lp = regE(ctx.createBiquadFilter()); lp.type="lowpass"; lp.frequency.value = Math.min(2200, f*3);
    const eg = env(t, 0.005, 0.12, 0.5, 0.2, v);
    o.connect(lp).connect(eg).connect(bus); o.start(t); o.stop(t+0.35);
  }
  function fmBlip(t, f, v=0.16){
    const car = osc("sine", f);
    const mod = osc("sine", f*2.01);
    const mg  = regE(ctx.createGain()); mg.gain.value = f*0.9;
    mod.connect(mg); try{ mg.connect(car.frequency); }catch{}
    const eg = env(t, 0.004, 0.06, 0.4, 0.14, v);
    car.connect(eg).connect(bus);
    const stopAt = t+0.24;
    car.start(t); mod.start(t); car.stop(stopAt); mod.stop(stopAt);
  }

  // Pad & KO-weird
  function startAmbientPad({hex="#6BCB77", base="A3", level=0.08}){
    const {l}=hexToHsl(hex); const cutoff=300 + l*5000; const det=0.4 + (1-l)*0.8;
    const baseMidi=noteToMidi(base); const f0=midiToFreq(baseMidi-12);
    const o1=osc("sine",f0*0.999), o2=osc("triangle", f0*(1+det/100));
    const pf=regE(ctx.createBiquadFilter()); pf.type="lowpass"; pf.frequency.value=cutoff; pf.Q.value=0.6;
    const p=regE(makeStereoPanner()); try{ p.pan.value=0; }catch{}
    const g=regE(ctx.createGain()); g.gain.value=level;
    const lfo1=osc("sine",0.05+Math.random()*0.07), lfoG1=regE(ctx.createGain()); lfoG1.gain.value=0.6;
    const lfo2=osc("sine",0.03+Math.random()*0.05), lfoG2=regE(ctx.createGain()); lfoG2.gain.value=300+600*l;
    try{ lfo1.connect(lfoG1).connect(p.pan); }catch{} lfo2.connect(lfoG2).connect(pf.frequency);
    o1.connect(pf); o2.connect(pf); pf.connect(p).connect(g).connect(padBus);
    const now=ctx.currentTime; [o1,o2,lfo1,lfo2].forEach(o=>{ try{o.start(now);}catch{} });
    return ()=>{ try{o1.stop();o2.stop();lfo1.stop();lfo2.stop();}catch{} };
  }
  function startKOWeird({bpm=84, swing=0.14, drive=0.5, base="A3", mode="dorian"}){
    const scale=MODES[mode]||MODES.dorian; const baseMidi=noteToMidi(base); const spb=60/bpm, six=spb/4;
    const pHit=clamp(drive/1.2,0,1)*0.35; let step=0, next=ctx.currentTime+0.03;
    const id=setInterval(()=>{ while(next<ctx.currentTime+0.25){ const t=next+(step%2?six*swing:0); if(Math.random()<pHit){ const pick=Math.random(); if(pick<0.34) microPluck(t); else if(pick<0.68) formantChirp(t); else bitNoiseTick(t); } step=(step+1)%16; next+=six; }},40);
    function microPluck(t){ const deg=scale[Math.floor(Math.random()*scale.length)]; const midi=clamp(baseMidi+deg+(Math.random()<0.5?0:12),36,96); const o=osc("square",midiToFreq(midi)*(1+(Math.random()*0.006-0.003))); const v=env(t,0.004,0.05,0,0.08,0.16); o.connect(v).connect(bus); o.start(t); o.stop(t+0.12); }
    function formantChirp(t){ const dur=0.14; const b=regE(ctx.createBuffer(1,Math.ceil(dur*ctx.sampleRate),ctx.sampleRate)); const ch=b.getChannelData(0); for(let i=0;i<ch.length;i++) ch[i]=(Math.random()*2-1)*0.6; const s=regE(ctx.createBufferSource()); s.buffer=b; const bp=regE(ctx.createBiquadFilter()); bp.type="bandpass"; bp.Q.value=6; bp.frequency.setValueAtTime(600,t); bp.frequency.exponentialRampToValueAtTime(1600,t+0.12); const v=env(t,0.003,0.05,0,0.06,0.12); s.connect(bp).connect(v).connect(bus); s.start(t); s.stop(t+dur); }
    function bitNoiseTick(t){ const ws=regE(ctx.createWaveShaper()); const N=128,c=new Float32Array(N); for(let i=0;i<N;i++){ const x=(i/N)*2-1; c[i]=Math.sign(x)*Math.pow(Math.abs(x),0.3);} ws.curve=c; const o=osc("sine",1200+Math.random()*800); const v=env(t,0.001,0.02,0,0.03,0.08); o.connect(ws).connect(v).connect(bus); o.start(t); o.stop(t+0.06); }
    return ()=>{ try{clearInterval(id);}catch{} };
  }

  // Euclid helper
  function euclid(k, n){
    const a = Array(k).fill([1]), b = Array(n-k).fill([0]);
    let A=a, B=b;
    while (B.length && A.length > 1) {
      const m = Math.min(A.length, B.length);
      for (let i=0;i<m;i++) A[i] = A[i].concat(B[i]);
      B.splice(0, m);
      if (A.length>m) A = A.slice(0, m).concat(A.slice(m).map(x=>[...x]));
    }
    return A.flat(Infinity);
  }

  // ---------- Pattern engines (legacy kits) ----------
  function startKO(cfg){ const {baseMidi, scale, steps, sixteenth, swingAmt, octaves, wave}=cfg;
    let step=0,next=ctx.currentTime+0.03;
    const timer=setInterval(()=>{ while(next<ctx.currentTime+0.25){ const t=next+(step%2?sixteenth*swingAmt:0);
      if(step%4===0)kick(t,0.7); if(step%8===4)snare(t,0.4); if(step%2===0)hat(t,0.14,true);
      if(step%2===0){ const deg=scale[(step/2)%scale.length|0]; const midi=baseMidi+deg+(octaves>1&&Math.random()>0.6?12:0); blip(t, midiToFreq(midi), {wave, dur:sixteenth*1.2, gain:0.16}); }
      step=(step+1)%steps; next+=sixteenth; }},50);
    return {timer,stops:[]};
  }
  function startJAZZ(cfg){ const {baseMidi, scale, sixteenth, swingAmt}=cfg; let step=0,next=ctx.currentTime+0.03;
    const timer=setInterval(()=>{ while(next<ctx.currentTime+0.25){ const t=next+(step%2?sixteenth*swingAmt:0); if(step%2===0)hat(t,0.12,true);
      if(step%8===0||step%8===4){ const root=baseMidi+scale[0], mids=[0,2,4].map(d=>midiToFreq(root+scale[d%scale.length]+12)); chord(t,mids,{wave:"triangle",gain:0.14,dur:0.42}); }
      step=(step+1)%16; next+=sixteenth; }},50); return {timer,stops:[]}; }
  function startLOFI(cfg){ const {baseMidi, scale, steps, sixteenth, swingAmt}=cfg; let step=0,next=ctx.currentTime+0.03;
    const timer=setInterval(()=>{ while(next<ctx.currentTime+0.25){ const t=next+(step%2?sixteenth*swingAmt:0);
      if(step%4===0)kick(t,0.68); if(step%8===4)snare(t,0.38); if(step%2===0)hat(t,0.13,true);
      if(step%2===0){ const deg=scale[(step/2)%scale.length|0]; const midi=baseMidi+deg+(Math.random()<0.5?0:12); blip(t, midiToFreq(midi), {wave:"sine", dur:sixteenth*1.4, gain:0.15}); }
      step=(step+1)%steps; next+=sixteenth; }},50); return {timer,stops:[]}; }
  function startARCADE(cfg){ const {baseMidi, scale, steps, sixteenth, swingAmt}=cfg; let step=0,next=ctx.currentTime+0.03;
    const timer=setInterval(()=>{ while(next<ctx.currentTime+0.25){ const t=next+(step%2?sixteenth*swingAmt:0);
      if(step%4===0)kick(t,0.72); if(step%8===4)snare(t,0.44); hat(t,0.14,true);
      if(step%2===0){ const deg=scale[(step/2)%scale.length|0]; const midi=baseMidi+deg+(Math.random()>0.6?12:0); blip(t, midiToFreq(midi), {wave:"square", dur:sixteenth*1.0, gain:0.16}); }
      step=(step+1)%steps; next+=sixteenth; }},50); return {timer,stops:[]}; }
  function startPAD(cfg){ const {baseMidi, scale, spb}=cfg; const spawn=(t)=>{ const mids=[0,2,4].map(d=>midiToFreq(baseMidi+scale[d]+12)); chord(t,mids,{wave:"sine",gain:0.14,dur:0.6}); };
    let next=ctx.currentTime+0.05; const timer=setInterval(()=>{ while(next<ctx.currentTime+0.5){ spawn(next); next+=spb*2; } },200); return {timer,stops:[]}; }
  function startDRONE(cfg){ const {baseMidi, scale, spb}=cfg; const baseF=midiToFreq(baseMidi-12);
    const g=env(ctx.currentTime,0.6,1.0,0.85,1.2,0.19); const o1=osc("sine",baseF*0.999), o2=osc("triangle",baseF*1.002);
    o1.connect(g); o2.connect(g); g.connect(bus); o1.start(); o2.start();
    const timer=setInterval(()=>{ const deg=scale[Math.floor(Math.random()*scale.length)]; blip(ctx.currentTime+0.02, midiToFreq(baseMidi+deg), {wave:"sine", dur:spb*1.6, gain:0.12}); }, spb*1000);
    return {timer,stops:[()=>{try{o1.stop();o2.stop();}catch{}}]}; }

  // Extra kits
  function startBASS(cfg){
    const { baseMidi, scale, steps, sixteenth, swingAmt } = cfg;
    let step=0, next=ctx.currentTime+0.03;
    const timer = setInterval(()=>{
      while(next < ctx.currentTime+0.25){
        const t = next + (step%2 ? sixteenth*swingAmt : 0);
        if(step%4===0) kick(t,0.72);
        if(step%8===4) clap(t,0.28);
        if(step%2===0) shaker(t,0.10);
        if(step%2===0){
          const deg = scale[(Math.floor(step/2)) % scale.length];
          const f   = midiToFreq(baseMidi + deg - 12);
          bassNote(t, f, 0.22);
        }
        if(step%16===12) tom(t+sixteenth*0.5, midiToFreq(baseMidi-5), 0.18);
        step = (step+1) % steps;
        next += sixteenth;
      }
    }, 50);
    return { timer, stops:[] };
  }
  function startCHIP(cfg){
    const { baseMidi, scale, steps, sixteenth, swingAmt } = cfg;
    let step=0, next=ctx.currentTime+0.03;
    const timer = setInterval(()=>{
      while(next < ctx.currentTime+0.25){
        const t = next + (step%2 ? sixteenth*swingAmt : 0);
        if(step%2===0) hat(t,0.10,true);
        if(step%2===0){
          const deg = scale[(step/2) % scale.length];
          const f   = midiToFreq(baseMidi + deg + (Math.random()>0.7?12:0));
          blip(t, f, { wave:"square", dur:sixteenth*1.0, gain:0.15 });
          if(Math.random()<0.35) blip(t+sixteenth*0.5, f*1.5, { wave:"pulse", dur:0.12, gain:0.11, duty:0.18 });
        }
        if(Math.random()<0.15) fmBlip(t + sixteenth*0.25, midiToFreq(baseMidi + 24), 0.10);
        step = (step+1) % steps; next += sixteenth;
      }
    }, 50);
    return { timer, stops:[] };
  }
  function startEUCLID(cfg){
    const { baseMidi, scale, steps, sixteenth, swingAmt } = cfg;
    const hatPat = euclid(11, steps);
    const snrPat = euclid(4,  steps);
    let step=0, next=ctx.currentTime+0.03;
    const timer = setInterval(()=>{
      while(next < ctx.currentTime+0.25){
        const t = next + (step%2 ? sixteenth*swingAmt : 0);
        if(hatPat[step]) shaker(t, 0.11);
        if(step%4===0) kick(t, 0.7);
        if(snrPat[step]) clap(t, 0.26);
        if(step%2===0){
          const deg = scale[(step/2) % scale.length];
          const f = midiToFreq(baseMidi + deg + (Math.random()>0.6?12:0));
          blip(t, f, { wave:"triangle", dur:sixteenth*1.2, gain:0.15 });
        }
        step = (step+1)%steps; next+=sixteenth;
      }
    }, 50);
    return { timer, stops:[] };
  }
  function startAMBIENT2(cfg){
    const { baseMidi, scale, spb } = cfg;
    let next = ctx.currentTime + 0.05;
    const timer = setInterval(()=>{
      while(next < ctx.currentTime+0.5){
        const deg = scale[Math.floor(Math.random()*scale.length)];
        fmBlip(next, midiToFreq(baseMidi + deg + 12), 0.12);
        next += spb * 1.5;
      }
    }, 200);
    return { timer, stops:[] };
  }

  // ---------- Tone.js engine module ----------
  // Expose a single module on window so legacy code can call start/stop.
  window.huewaveTone = window.huewaveTone || (()=>{
    let toneState = { active:false, parts:[], synths:[], fx:[], tile:null };

    async function stop(){
      if (!window.Tone) return;
      try {
        Tone.Transport.stop();
        Tone.Transport.cancel(0);
      } catch {}
      toneState.parts.forEach(p => { try{ p.dispose(); }catch{} });
      toneState.synths.forEach(s => { try{ s.dispose?.(); }catch{} });
      toneState.fx.forEach(f => { try{ f.dispose?.(); }catch{} });
      toneState = { active:false, parts:[], synths:[], fx:[], tile:null };
    }

    async function start(tile, post){
      if (!window.Tone) throw new Error("Tone.js not loaded");
      await Tone.start(); // mobile unlock
      await stop();

      // UI
      resetAllTilesUI();
      setTilePlaying(tile, true);
      toneState.tile = tile;

      // Transport
      const bpm = clamp(post.bpm ?? 100, 40, 190);
      Tone.Transport.bpm.value = bpm;
      Tone.Transport.swing = clamp(post.swing ?? 0.14, 0, 0.3);
      Tone.Transport.swingSubdivision = "16n";

      // FX chain
      const rev = new Tone.Reverb({ decay: 2.4, wet: 0.18 });
      const comp = new Tone.Compressor({ threshold: -18, ratio: 3, attack: 0.006, release: 0.16 });
      rev.connect(comp).toDestination();
      toneState.fx.push(rev, comp);

      // Drums
      const kick = new Tone.MembraneSynth({ pitchDecay: 0.03, octaves: 3, envelope:{ attack:0.001, decay:0.32, sustain:0, release:0.05 } }).connect(comp);
      const snr  = new Tone.NoiseSynth({
        noise:{ type:"white" },
        envelope:{ attack:0.001, decay:0.16, sustain:0, release:0.04 }
      }).connect(new Tone.Filter(1800,"highpass").connect(comp));
      const hat  = new Tone.NoiseSynth({
        noise:{ type:"white" },
        envelope:{ attack:0.001, decay:0.05, sustain:0, release:0.03 }
      }).connect(new Tone.Filter(7000,"highpass").connect(comp));
      toneState.synths.push(kick, snr, hat);

      // Theory
      const baseMidi = noteToMidi(post.base || "A3");
      const scale = MODES[post.mode || "dorian"] || MODES.dorian;
      const wave = (post.waveform || "triangle");
      const degToFreq = (deg, oct = 0) => midiToFreq(baseMidi + deg + (12 * oct));
      const steps = clamp(post.steps ?? 16, 8, 32);

      // Lead
      const lead = new Tone.Oscillator({ type: wave }).start();
      const leadAmp = new Tone.AmplitudeEnvelope({ attack:0.01, decay:0.1, sustain:0.5, release:0.18 });
      lead.connect(leadAmp).connect(rev);
      toneState.synths.push(lead, leadAmp);

      // Bass
      const bass = new Tone.FatOscillator({ type:"sawtooth", count:3, spread:15 }).start();
      const bassLP = new Tone.Filter(220, "lowpass");
      const bassAmp = new Tone.AmplitudeEnvelope({ attack:0.005, decay:0.12, sustain:0.5, release:0.22 });
      bass.connect(bassLP).connect(bassAmp).connect(comp);
      toneState.synths.push(bass, bassLP, bassAmp);

      // Kit variations
      const kit = String(post.kit || "").toLowerCase();
      let kickSteps = [0,4,8,12];
      let snrSteps  = [4,12];
      let hatEvery  = 2;
      if (kit === "tone_dnb"){
        kickSteps = [0,3,8,11]; snrSteps=[4,12]; hatEvery=1;
      } else if (kit === "tone_909"){
        kickSteps = [0,4,8,12]; snrSteps=[4,12]; hatEvery=1;
      } else if (kit === "tone_ambientpad2"){
        kickSteps = []; snrSteps=[]; hatEvery=4;
      }

      // Parts
      const grid = Array.from({length:steps}, (_,i)=>[`0:${Math.floor(i/4)}:${i%4}`, i]);

      const drumPart = new Tone.Part((time, step) => {
        if (kickSteps.includes(step)) kick.triggerAttackRelease("C2", "8n", time, 0.9);
        if (snrSteps.includes(step))  snr.triggerAttackRelease("16n", time, 0.5);
        if (step % hatEvery === 0)    hat.triggerAttackRelease("32n", time, 0.25);
      }, grid);
      drumPart.loop = true; drumPart.loopEnd = `0:${Math.ceil(steps/4)}:0`; drumPart.start(0);
      toneState.parts.push(drumPart);

      const bassPart = new Tone.Part((time, step) => {
        if (step % 2 !== 0) return;
        const deg = scale[(step/2) % scale.length | 0];
        bass.frequency.setValueAtTime(degToFreq(deg, -1), time);
        bassAmp.triggerAttackRelease("8n", time, 0.4);
      }, grid);
      bassPart.loop = true; bassPart.loopEnd = drumPart.loopEnd; bassPart.start(0);
      toneState.parts.push(bassPart);

      const leadPart = new Tone.Part((time, step) => {
        if (step % 4 !== 0) return;
        const deg = scale[(step/4) % scale.length | 0];
        const octaveUp = Math.random() > 0.6 ? 1 : 0;
        lead.frequency.setValueAtTime(degToFreq(deg, octaveUp), time);
        leadAmp.triggerAttackRelease("8n", time, 0.35);
      }, grid);
      leadPart.loop = true; leadPart.loopEnd = drumPart.loopEnd; leadPart.start(0);
      toneState.parts.push(leadPart);

      toneState.active = true;
      Tone.Transport.start("+0.02");
    }

    return { start, stop };
  })();

  // ---------- Global playback state (legacy engine) ----------
  let current={tile:null, timer:null, stops:[]};

  // ---------- Stop (both engines) ----------
  // ---------- v2 posts: composed loops from the studio ----------
  let loopPlayer = null;
  function stopLoop(){ if (loopPlayer && loopPlayer.playing) loopPlayer.stop(); }
  async function startLoop(tile, post){
    if (!loopPlayer) loopPlayer = new HW.Player();
    loopPlayer.mute(muted);
    loopPlayer.load(HW.normalize(post.loop), post.hex);
    const sw = tile.querySelector(".swatch"), stroke = loopPlayer.loop.stroke;
    loopPlayer.onstep = stroke ? (n, time) => {
      const wait = Math.max(0, (time - loopPlayer.ctx.currentTime) * 1000);
      setTimeout(() => { if (current.tile === tile) sw.style.background = HW.strokeColor(post.hex, stroke[n % stroke.length]); }, wait);
    } : null;
    await loopPlayer.play(0);
    current = { tile, timer: null, stops: [() => { sw.style.background = post.hex; }] };
    setTilePlaying(tile, true);
  }

  async function stopAudio(){
    // First stop Tone engine if running
    try { await window.huewaveTone.stop(); } catch {}
    stopLoop();
    if(current.timer) try{clearInterval(current.timer);}catch{};
    current.stops.forEach(fn=>{try{fn()}catch{}});
    if (current.tile) setTilePlaying(current.tile, false);
    current={tile:null,timer:null,stops:[]};
    resetAllTilesUI();
    await hardKillAll();
    await waitForSilence(0.012,160);
    rebuildDelay();
  }

  // ---------- Restore output levels after starting a tile (legacy) ----------
  function restoreLevels(dust=0.03){
    if(!ctx) return;
    const now=ctx.currentTime;
    if(master && !muted){ try{
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(0.0, now);
      master.gain.linearRampToValueAtTime(0.96, now+0.08);
    }catch{} }
    if(padBus){ try{
      padBus.gain.cancelScheduledValues(now);
      padBus.gain.linearRampToValueAtTime(clamp(dust,0,0.2)*1.4, now+0.08);
    }catch{} }
  }

  // ---------- Start playback for a tile ----------
  async function startTile(tile, post){
    await ensureCtx(); try{ await ctx.resume(); }catch{}
    if (post.loop && window.HW){ await stopAudio(); await startLoop(tile, post); return; }
    // If requested Tone engine
    const wantsTone = (String(post.engine||"").toLowerCase() === "tone") ||
                      (String(post.kit||"").toLowerCase().startsWith("tone_"));
    if (wantsTone){
      await stopAudio(); // clear legacy nodes + UI
      await window.huewaveTone.start(tile, post);
      setTilePlaying(tile, true);
      current = { tile, timer: null, stops: [] };
      return;
    }

    // Legacy engine
    await stopAudio();

    const crush = post.crush ?? 0.22;
    try{ preLP.frequency.setValueAtTime(16000 - crush*3000, ctx.currentTime); }catch{}

    const baseMidi = noteToMidi(post.base || "A3");
    const scale = MODES[post.mode || "dorian"] || MODES.dorian;
    const bpm = clamp(post.bpm ?? 84, 40, 140);
    const spb = 60/bpm, sixteenth = spb/4, swingAmt = clamp(post.swing ?? 0.14, 0, 0.3);
    const steps = clamp(post.steps ?? 16, 8, 32);
    const octaves = clamp(post.octaves ?? 2, 1, 3);
    const wave = post.waveform || "triangle";

    const cfg = { baseMidi, scale, spb, steps, sixteenth, swingAmt, octaves, wave };
    const kit = (post.kit||"").toLowerCase().trim();
    let run=null;

    if(!kit){
      let step=0, next=ctx.currentTime+0.03;
      const timer=setInterval(()=>{ while(next<ctx.currentTime+0.25){ const t=next; const deg=scale[step%scale.length]; blip(t, midiToFreq(baseMidi+deg), {wave, dur:spb/2, gain:0.16}); step=(step+1)%steps; next+=spb/4; }},50);
      run={timer,stops:[]};
    } else if(kit==="ko") run=startKO(cfg);
    else if(kit==="jazz") run=startJAZZ(cfg);
    else if(kit==="lofi") run=startLOFI(cfg);
    else if(kit==="arcade") run=startARCADE(cfg);
    else if(kit==="pad") run=startPAD(cfg);
    else if(kit==="drone") run=startDRONE(cfg);
    else if(kit==="bass") run=startBASS(cfg);
    else if(kit==="chip") run=startCHIP(cfg);
    else if(kit==="euclid") run=startEUCLID(cfg);
    else if(kit==="ambient2") run=startAMBIENT2(cfg);
    else {
      // unknown kit -> simple arp
      let step=0, next=ctx.currentTime+0.03;
      const timer=setInterval(()=>{ while(next<ctx.currentTime+0.25){ const t=next; const deg=scale[step%scale.length]; blip(t, midiToFreq(baseMidi+deg), {wave, dur:spb/2, gain:0.16}); step=(step+1)%steps; next+=spb/4; }},50);
      run={timer,stops:[]};
    }

    const dust = clamp(post.dust ?? 0.02, 0, 0.2);
    const drive = clamp(post.drive ?? 0.5, 0, 1.2);
    const stopPad   = startAmbientPad({hex:post.hex, base:post.base || "A3", level: dust*1.4});
    const stopWeird = startKOWeird({bpm, swing: swingAmt, drive, base: post.base || "A3", mode: post.mode || "dorian"});

    run.stops = (run.stops||[]).concat([stopPad, stopWeird]);
    current = { tile, timer: run.timer||null, stops: run.stops||[] };
    setTilePlaying(tile, true);
    restoreLevels(dust);
  }

  // ---------- Date helper ----------
  function todayISO(){ const t=new Date(), y=t.getFullYear(), m=String(t.getMonth()+1).padStart(2,"0"), d=String(t.getDate()).padStart(2,"0"); return `${y}-${m}-${d}`; }

  // ---------- Tile factory ----------
  const grid=$("#grid");
  const lum = hex => { const n=parseInt(hex.slice(1),16), f=v=>{ v/=255; return v<=.04045?v/12.92:((v+.055)/1.055)**2.4; }; return .2126*f(n>>16&255)+.7152*f(n>>8&255)+.0722*f(n&255); };
  const inkFor = hex => lum(hex) < .18 ? "#f5f3ea" : "#0b0b0c";
  function family(hex){ const {h,s,l}=HW.hexToHsl(hex); if(l<.18||s<.14) return "k"; const d=h*360; return d<22||d>=335?"r":d<72?"y":d<168?"g":d<255?"b":"p"; }

  function makeTile(post, idx){
    const tile=document.createElement("article"); tile.className="tile"+(idx===0?" latest":""); tile.dataset.idx=String(idx); tile.dataset.hex=post.hex; tile.dataset.date=post.date; tile.dataset.family=family(post.hex);
    const sw=document.createElement("button"); sw.type="button"; sw.className="swatch"; sw.style.background=post.hex; tile.style.setProperty("--ink", inkFor(post.hex));
    sw.setAttribute("aria-label", post.date+" "+post.hex); sw.title=post.date;
    const day=document.createElement("time"); day.className="day"; day.dateTime=post.date; day.textContent=idx===0 ? post.date.replace(/-/g,"·") : String(+post.date.slice(8));
    const play=document.createElement("span"); play.className="play"; play.setAttribute("aria-hidden","true"); play.innerHTML=PLAY_SVG;
    const hx=document.createElement("span"); hx.className="hex"; hx.textContent=post.hex.toLowerCase();
    const mood=document.createElement("span"); mood.className="moods"; mood.textContent=Array.isArray(post.moods)?post.moods.join(" "):"";
    sw.append(day, play);
    if (post.note){ const n=document.createElement("span"); n.className="note"; n.textContent=post.note; sw.append(n); }
    sw.append(hx, mood);

    sw.addEventListener("click", async ()=>{
      if (playBusy) return;
      playBusy = true;
      try {
        ensureCtx(); try{ await ctx.resume(); }catch{}

        if(current.tile===tile){
          await stopAudio();
          resetAllTilesUI();
          hush();
          return;
        }
        hush();
        if(current.tile) setTilePlaying(current.tile,false);
        await stopAudio();
        resetAllTilesUI();

        await startTile(tile, post);
        setTilePlaying(tile,true);
        current.tile = tile;
        wake(tile, post);
      } finally {
        playBusy = false;
      }
    });

    tile.append(sw); return tile;
  }

  function paintWall(posts){
    grid.replaceChildren(); let month=posts[0] ? posts[0].date.slice(0,7) : "";
    posts.forEach((p,i)=>{
      const m=p.date.slice(0,7);
      if (i && (m!==month || i===1)){ const d=document.createElement("h2"); d.className="month"; const l=document.createElement("span"); l.append(m.slice(0,4), document.createElement("br"), m.slice(5)); d.append(l); d.dataset.month=m; grid.append(d); }
      month=m; grid.append(makeTile(p,i));
    });
    sift(only);
  }

  // ---------- the key filters the wall by mood colour ----------
  let only = null;
  function sift(f){
    only=f; grid.classList.toggle("sifted", !!f);
    grid.querySelectorAll(".tile").forEach(t=>{ t.hidden = !!f && t.dataset.family!==f; });
    grid.querySelectorAll(".month").forEach(h=>{ let n=h.nextElementSibling, any=false; while(n && !n.classList.contains("month")){ if(!n.hidden){ any=true; break; } n=n.nextElementSibling; } h.hidden=!any; });
    document.querySelectorAll("#keyDialog .cell").forEach(c=>c.setAttribute("aria-pressed", String(c.dataset.family===f)));
    $("#keyBtn")?.classList.toggle("on", !!f);
  }
  document.querySelectorAll("#keyDialog .cell").forEach(c=>c.addEventListener("click", ()=>{ sift(only===c.dataset.family ? null : c.dataset.family); $("#keyDialog").close(); scrollTo({top:0}); }));

  // ---------- shapes that move with the sound ----------
  const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
  let show=null;
  function hush(){ if(!show) return; cancelAnimationFrame(show.raf); show.canvas.remove(); if(loopPlayer) loopPlayer.onnote=null; show=null; }
  function wake(tile, post){
    hush(); if (calm || !window.HW) return;
    const canvas=document.createElement("canvas"); canvas.setAttribute("aria-hidden","true"); tile.querySelector(".swatch").prepend(canvas);
    const x=canvas.getContext("2d"), c=HW.hexToHsl(post.hex), lift=c.l>.55?-.2:.2, me=show={canvas, raf:0, marks:[]};
    const loop=!!post.loop, clock=()=> loop ? loopPlayer.ctx.currentTime : performance.now()/1000;
    if (loop) loopPlayer.onnote=n=>{ me.marks.push(n); if(me.marks.length>160) me.marks.splice(0,60); };
    const beat=30/clamp(post.bpm||84,40,220); let n=0, next=clock();
    const draw=()=>{
      if (show!==me) return; me.raf=requestAnimationFrame(draw);
      if (current.tile!==tile){ hush(); return; }
      const t=clock();
      if (!loop) while(next<=t){ const drum=n%4===0; me.marks.push({time:next, drum, track:drum?0:3+n%2, row:Math.floor(HW.hash(n%(post.steps||16), parseInt(post.hex.slice(1),16))*(drum?8:15)), vel:.8}); if(n%8===2) me.marks.push({time:next,track:2,row:n%7,vel:.6}); n++; next+=beat; if(t-next>2) next=t; }
      const w=canvas.clientWidth, h=canvas.clientHeight, d=Math.min(2,devicePixelRatio||1), W=Math.round(w*d), H=Math.round(h*d); if(canvas.width!==W||canvas.height!==H){ canvas.width=W; canvas.height=H; }
      x.setTransform(d,0,0,d,0,0); x.clearRect(0,0,w,h); const size=Math.min(w,h)/330;
      me.marks=me.marks.filter(m=>t-m.time<1.8);
      for (const m of me.marks){
        const age=t-m.time; if(age<0) continue; const k=age/1.8, fade=Math.pow(1-k,2)*m.vel;
        if (m.drum){ x.fillStyle=HW.hslToHex(c.h,c.s,clamp(c.l+lift*.8,0,1)); x.globalAlpha=fade*.55; const bw=w/8, sh=h*(.1+.5*fade); x.fillRect(m.row*bw,h-sh,bw-1,sh); }
        else {
          x.globalAlpha=fade*.8; x.strokeStyle=x.fillStyle=HW.hslToHex(c.h+(m.track-2)*.05, clamp(c.s+.1,0,1), clamp(c.l+lift*(m.track%2?1:1.4),.04,.97));
          x.beginPath(); x.arc(w*(.1+.8*((m.row*.137+m.track*.27)%1)), h*(.86-.72*clamp((m.row+m.track*2)/20,0,1)), (m.track===1?46:m.track===2?74:20)*size*(1+k*2.4), 0, 7);
          if (m.track>2) x.fill(); else { x.lineWidth=(2+fade*9)*size; x.stroke(); }
        }
      }
      x.globalAlpha=1;
    };
    draw();
  }

  // ---------- Load posts & render ----------
  fetch("data.json?v="+Date.now(), {cache:"no-store"})
    .then(r=>r.json())
    .then(data=>{
      const posts=(data.posts||[])
        .map(p=>({ date:p.date||todayISO(), hex:p.hex, base:p.base, mode:p.mode, bpm:p.bpm, steps:p.steps, octaves:p.octaves, waveform:p.waveform, swing:p.swing, drive:p.drive, crush:p.crush, dust:p.dust, kit:p.kit, engine:p.engine, id:p.id, moods:p.moods, note:p.note, loop:p.loop }))
        .filter(p=>/^#[0-9a-fA-F]{6}$/.test(p.hex))
        .sort((a,b)=> (a.date<b.date)?1:-1);
      paintWall(posts);
    })
    .catch(()=>{});

  // ---------- Poll data.json for updates ----------
  (function(){
    const POLL=60; let tag=null;
    async function headTag(){ try{ const r=await fetch("data.json",{method:"HEAD",cache:"no-store"}); return r.headers.get("etag") || r.headers.get("last-modified") || String(Math.random()); }catch{return null;} }
    async function load(){ const r=await fetch("data.json?v="+Date.now(),{cache:"no-store"}); const d=await r.json(); return (d.posts||[]).filter(p=>/^#[0-9a-fA-F]{6}$/.test(p.hex)).map(p=>({ date:p.date||todayISO(), hex:p.hex, base:p.base, mode:p.mode, bpm:p.bpm, steps:p.steps, octaves:p.octaves, waveform:p.waveform, swing:p.swing, drive:p.drive, crush:p.crush, dust:p.dust, kit:p.kit, engine:p.engine, id:p.id, moods:p.moods, note:p.note, loop:p.loop })).sort((a,b)=> (a.date<b.date)?1:-1); }
    async function rerender(posts){ hush(); try{ await stopAudio(); }catch{} paintWall(posts); }
    async function poll(){ const t=await headTag(); if(!t) return; if(tag===null){ tag=t; return;} if(t!==tag){ try{ const posts=await load(); await rerender(posts); tag=t; }catch{} } }
    setInterval(poll, POLL*1000); setTimeout(poll, 5000);
  })();

  // ---------- Expose mute ----------
  window.huewaveSetMuted = setMuted;

})();