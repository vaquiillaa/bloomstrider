/* Titanwake — procedural WebAudio engine (classic script, zero external assets) */
globalThis.createAudio = function createAudio() {
  const STORE_KEY = 'titanwake_muted', MAX_VOICES = 44, STEP = 60 / 84 / 2, LOOKAHEAD = 0.2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

  let ctx = null, ready = false, suspended = false, muted = false, voices = 0, majorMode = false;
  let master, comp, sfxBus, musicBus, musicLP, ambBus, rev, revGain;
  let padG, harpG, drumG, ostG, fluteG, whiteBuf, pinkBuf;
  let windBP, windG, stormLP, stormG, stormDroneG, breezeG;
  let nextStepT = 0, stepIdx = 0, birdCd = 3.5;

  try { muted = localStorage.getItem(STORE_KEY) === '1'; } catch (_) {}

  const canVoice = (prio) => ready && ctx && voices < (prio ? MAX_VOICES + 10 : MAX_VOICES);

  function track(src, nodes) {
    voices++;
    src.onended = () => {
      voices = Math.max(0, voices - 1);
      for (let i = 0; i < nodes.length; i++) { try { nodes[i].disconnect(); } catch (_) {} }
    };
  }

  function makeNoise(sec, pink) {
    const len = Math.floor(ctx.sampleRate * sec), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (!pink) { d[i] = w; continue; }
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520; b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
    return buf;
  }

  function makeIR(sec) {
    const sr = ctx.sampleRate, len = Math.floor(sr * sec), buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const p = i / len, env = Math.pow(1 - p, 2.9), alpha = 0.24 * (1 - p * 0.72) + 0.03;
        lp += alpha * ((Math.random() * 2 - 1) - lp);
        d[i] = lp * env * 1.45;
      }
    }
    return buf;
  }

  function init() {
    if (ready) return true;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC(); } catch (_) { return false; }

    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 18;
    comp.ratio.value = 3.5; comp.attack.value = 0.008; comp.release.value = 0.22;
    master = ctx.createGain();
    master.gain.value = (muted || suspended) ? 0 : 0.92;
    comp.connect(master); master.connect(ctx.destination);

    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.88; sfxBus.connect(comp);
    musicBus = ctx.createGain(); musicBus.gain.value = 0.34; musicBus.connect(comp);
    musicLP = ctx.createBiquadFilter(); musicLP.type = 'lowpass'; musicLP.frequency.value = 14000;
    musicLP.connect(musicBus);
    ambBus = ctx.createGain(); ambBus.gain.value = 0.42; ambBus.connect(comp);

    rev = ctx.createConvolver(); rev.buffer = makeIR(3.5);
    revGain = ctx.createGain(); revGain.gain.value = 0.40;
    rev.connect(revGain); revGain.connect(comp);

    const mkLayer = () => { const g = ctx.createGain(); g.gain.value = 0.0001; g.connect(musicLP); return g; };
    padG = mkLayer(); harpG = mkLayer(); drumG = mkLayer(); ostG = mkLayer(); fluteG = mkLayer();

    whiteBuf = makeNoise(2.2, false);
    pinkBuf = makeNoise(2.6, true);

    // Wind, storm & breeze continuous loops
    const mkLoop = (buf, type, freq, Q) => {
      const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; if (Q) f.Q.value = Q;
      const g = ctx.createGain(); g.gain.value = 0.0001;
      s.connect(f); f.connect(g); g.connect(ambBus); s.start();
      return { f, g };
    };
    const wL = mkLoop(whiteBuf, 'bandpass', 260, 1.3); windBP = wL.f; windG = wL.g;
    const sL = mkLoop(pinkBuf, 'lowpass', 125, 0); stormLP = sL.f; stormG = sL.g;
    breezeG = mkLoop(whiteBuf, 'bandpass', 920, 0.85).g;

    stormDroneG = ctx.createGain(); stormDroneG.gain.value = 0.0001;
    const dLP = ctx.createBiquadFilter(); dLP.type = 'lowpass'; dLP.frequency.value = 110;
    dLP.connect(stormDroneG); stormDroneG.connect(ambBus);
    [36.71, 37.05, 55.0].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = i === 2 ? 'sine' : 'triangle'; o.frequency.value = f; g.gain.value = i === 2 ? 0.18 : 0.32;
      o.connect(g); g.connect(dLP); o.start();
    });

    nextStepT = ctx.currentTime + 0.08;
    ready = true;
    return true;
  }

  function route(node, bus, wet, nodes) {
    node.connect(bus);
    if (wet > 0) { const wg = ctx.createGain(); wg.gain.value = wet; node.connect(wg); wg.connect(rev); nodes.push(wg); }
  }

  function tone(o) {
    if (!canVoice(o.prio)) return;
    const t = o.t ?? ctx.currentTime, atk = o.atk ?? 0.01, dur = o.dur ?? 0.4;
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1 && o.f1 !== o.f0) osc.frequency.exponentialRampToValueAtTime(Math.max(15, o.f1), t + (o.ft ?? dur));
    if (o.det) osc.detune.value = o.det;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(o.g ?? 0.2, t + atk);
    if (o.hold && atk + o.hold < dur) env.gain.setValueAtTime(o.g ?? 0.2, t + atk + o.hold);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const nodes = [osc, env];
    let head = osc;
    if (o.flt) {
      const f = ctx.createBiquadFilter();
      f.type = o.flt; f.frequency.setValueAtTime(o.ff0 ?? 1200, t);
      if (o.ff1) f.frequency.exponentialRampToValueAtTime(Math.max(40, o.ff1), t + dur);
      f.Q.value = o.Q ?? 1;
      head.connect(f); head = f; nodes.push(f);
    }
    if (o.vibR && o.vibD) {
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = o.vibR; lg.gain.value = o.vibD;
      lfo.connect(lg); lg.connect(osc.detune);
      lfo.start(Math.min(t + (o.vibDel ?? 0), t + dur)); lfo.stop(t + dur + 0.04);
      nodes.push(lfo, lg);
    }
    head.connect(env);
    route(env, o.bus || sfxBus, o.wet || 0, nodes);
    track(osc, nodes);
    osc.start(t); osc.stop(t + dur + 0.03);
  }

  function noise(o) {
    if (!canVoice(o.prio)) return;
    const t = o.t ?? ctx.currentTime, atk = o.atk ?? 0.008, dur = o.dur ?? 0.35;
    const src = ctx.createBufferSource();
    src.buffer = o.pink ? pinkBuf : whiteBuf; src.loop = true;

    const flt = ctx.createBiquadFilter();
    flt.type = o.flt || 'bandpass'; flt.Q.value = o.Q ?? 1.2;
    flt.frequency.setValueAtTime(o.f0 ?? 800, t);
    if (o.f1 && o.f1 !== o.f0) flt.frequency.exponentialRampToValueAtTime(Math.max(30, o.f1), t + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(o.g ?? 0.2, t + atk);
    if (o.hold && atk + o.hold < dur) env.gain.setValueAtTime(o.g ?? 0.2, t + atk + o.hold);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const nodes = [src, flt, env];
    src.connect(flt); flt.connect(env);
    route(env, o.bus || sfxBus, o.wet || 0, nodes);
    track(src, nodes);
    src.start(t, rnd(0, 1.4)); src.stop(t + dur + 0.03);
  }

  function pluck(freq, t, dur, g, bus, wet) {
    tone({ f0: freq, type: 'triangle', flt: 'lowpass', ff0: freq * 4.5, ff1: freq * 1.1, atk: 0.005, dur, g, bus, wet, t });
    tone({ f0: freq * 2, det: rnd(-4, 4), type: 'sine', atk: 0.004, dur: dur * 0.45, g: g * 0.24, bus, wet: wet * 0.6, t });
  }

  function flute(freq, t, dur, g) {
    tone({ f0: freq, type: 'sine', atk: 0.075, hold: Math.max(0.05, dur * 0.45), dur: dur + 0.22, g, bus: fluteG, wet: 0.52, vibR: 5.1, vibD: 13, vibDel: 0.14, t });
    tone({ f0: freq * 2, type: 'sine', atk: 0.09, dur: dur * 0.8, g: g * 0.12, bus: fluteG, wet: 0.35, t });
    noise({ f0: freq * 2.1, f1: freq * 1.7, Q: 4.5, atk: 0.05, dur: Math.min(0.45, dur * 0.7), g: g * 0.08, bus: fluteG, wet: 0.35, t });
  }

  function taiko(t, big, g) {
    tone({ f0: big ? rnd(68, 76) : rnd(106, 118), f1: big ? 33 : 48, ft: big ? 0.32 : 0.18, type: 'sine', atk: 0.005, dur: big ? 0.65 : 0.34, g: g * (big ? 0.72 : 0.46), bus: drumG, wet: big ? 0.35 : 0.2, t });
    noise({ pink: true, flt: 'lowpass', f0: big ? 320 : 520, f1: 110, atk: 0.003, dur: big ? 0.18 : 0.1, g: g * (big ? 0.34 : 0.24), bus: drumG, wet: 0.2, t });
  }

  function footstep(k, big) {
    const t = ctx.currentTime, m = big ? 1.75 : 1.0, v = clamp(k, 0.1, 1);
    tone({ f0: 48 * rnd(0.95, 1.05), f1: big ? 22 : 26, ft: big ? 1.15 : 0.85, type: 'sine', atk: 0.012, dur: big ? 1.35 : 0.95, g: 0.44 * v * m, wet: 0.35, prio: 1, t });
    noise({ pink: true, flt: 'lowpass', f0: (100 + 80 * v) * (big ? 1.25 : 1), f1: 55, atk: 0.02, dur: big ? 2.1 : 1.6, g: 0.36 * v * m, wet: 0.48, prio: 1, t });
    if (big) {
      noise({ flt: 'bandpass', f0: 1450, f1: 320, Q: 1.1, atk: 0.003, dur: 0.22, g: 0.38 * v, wet: 0.45, prio: 1, t });
      tone({ f0: 140, f1: 42, type: 'triangle', atk: 0.004, dur: 0.28, g: 0.32 * v, wet: 0.3, prio: 1, t });
    }
    for (let i = 0; i < (big ? 6 : 4); i++) {
      noise({ flt: 'bandpass', f0: rnd(900, 2600) * (0.6 + 0.5 * v), f1: rnd(400, 900), Q: 2.2, atk: 0.003, dur: rnd(0.05, 0.13), g: rnd(0.05, 0.11) * v * (big ? 1.3 : 1), wet: 0.28, t: t + rnd(0.04, 0.48) });
    }
  }

  function roar(t, dur, g) {
    if (!canVoice(1)) return;
    const sum = ctx.createGain(), env = ctx.createGain();
    const mkF = (a, b, c, Q) => {
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = Q;
      f.frequency.setValueAtTime(a, t); f.frequency.linearRampToValueAtTime(b, t + dur * 0.42); f.frequency.linearRampToValueAtTime(c, t + dur);
      sum.connect(f); f.connect(env); return f;
    };
    const f1 = mkF(340, 480, 260, 3.2), f2 = mkF(760, 980, 520, 4.0);
    env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(g, t + dur * 0.18);
    env.gain.setValueAtTime(g * 0.9, t + dur * 0.55); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = 5.4; lg.gain.value = 26; lfo.connect(lg);
    const nodes = [sum, f1, f2, env, lfo, lg];
    [-7, 8].forEach((det) => {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.detune.value = det;
      o.frequency.setValueAtTime(55, t); o.frequency.exponentialRampToValueAtTime(80, t + dur * 0.42); o.frequency.exponentialRampToValueAtTime(45, t + dur);
      lg.connect(o.detune); o.connect(sum); o.start(t); o.stop(t + dur + 0.05); nodes.push(o);
    });
    route(env, sfxBus, 0.65, nodes); track(lfo, nodes); lfo.start(t); lfo.stop(t + dur + 0.05);
    noise({ pink: true, flt: 'bandpass', f0: 520, f1: 240, Q: 1.1, atk: 0.14, dur: dur * 0.95, g: g * 0.55, wet: 0.55, prio: 1, t });
  }

  function play(name, k = 1) {
    if (!ready || !ctx || suspended) return;
    const v = clamp(k, 0.05, 1), t = ctx.currentTime;
    switch (name) {
      case 'hook':
        noise({ flt: 'bandpass', f0: 380, f1: 2600, Q: 2.0, atk: 0.006, dur: 0.14, g: 0.24 * v, wet: 0.18, t });
        tone({ f0: rnd(2150, 2450), f1: 1850, type: 'triangle', atk: 0.002, dur: 0.09, g: 0.14 * v, wet: 0.25, t: t + 0.055 });
        tone({ f0: rnd(3400, 3800), type: 'sine', atk: 0.002, dur: 0.07, g: 0.08 * v, wet: 0.3, t: t + 0.058 });
        break;
      case 'release':
        noise({ flt: 'bandpass', f0: 1100, f1: 380, Q: 1.1, atk: 0.015, dur: 0.18, g: 0.16 * v, wet: 0.2, t });
        break;
      case 'launch':
        noise({ flt: 'bandpass', f0: 260, f1: 1850, Q: 1.2, atk: 0.02, dur: 0.36, g: 0.28 * v, wet: 0.32, t });
        tone({ f0: 118, f1: 44, ft: 0.16, type: 'sine', atk: 0.006, dur: 0.24, g: 0.32 * v, wet: 0.18, t });
        break;
      case 'perfect':
        play('launch', v);
        (majorMode ? [74, 78, 81] : [74, 79, 81]).forEach((n, i) => pluck(midi(n), t + 0.03 + i * 0.048, 0.95, 0.15 * v, sfxBus, 0.55));
        break;
      case 'jump':
        noise({ pink: true, flt: 'bandpass', f0: 520, f1: 310, Q: 1.3, atk: 0.008, dur: 0.13, g: 0.15 * v, wet: 0.12, t });
        tone({ f0: 145, f1: 195, type: 'sine', atk: 0.008, dur: 0.09, g: 0.08 * v, t });
        break;
      case 'land':
        tone({ f0: rnd(86, 98), f1: 36, ft: 0.13, type: 'sine', atk: 0.004, dur: 0.22, g: 0.28 * v, wet: 0.18, t });
        noise({ pink: true, flt: 'lowpass', f0: 360 * (0.7 + 0.5 * v), f1: 95, atk: 0.004, dur: 0.17, g: 0.22 * v, wet: 0.2, t });
        break;
      case 'fail':
        tone({ f0: rnd(215, 235), f1: 155, type: 'triangle', flt: 'lowpass', ff0: 620, atk: 0.003, dur: 0.09, g: 0.16 * v, t });
        noise({ flt: 'bandpass', f0: 680, Q: 3.5, atk: 0.002, dur: 0.045, g: 0.1 * v, t });
        break;
      case 'step': footstep(v, false); break;
      case 'stomp': footstep(v, true); break;
      case 'hover':
        noise({ flt: 'bandpass', f0: rnd(1400, 1750), f1: 950, Q: 2.6, atk: 0.006, dur: 0.055, g: 0.055 * v, wet: 0.15, t });
        break;
      case 'press':
        tone({ f0: 185, f1: 92, type: 'triangle', flt: 'lowpass', ff0: 700, atk: 0.003, dur: 0.085, g: 0.2 * v, wet: 0.22, t });
        noise({ flt: 'bandpass', f0: 1200, f1: 600, Q: 2.0, atk: 0.002, dur: 0.05, g: 0.12 * v, wet: 0.2, t });
        tone({ f0: midi(81), det: -5, type: 'sine', atk: 0.015, dur: 0.55, g: 0.075 * v, wet: 0.6, t: t + 0.01 });
        tone({ f0: midi(86), det: 6, type: 'sine', atk: 0.02, dur: 0.65, g: 0.06 * v, wet: 0.65, t: t + 0.02 });
        break;
    }
  }

  function event(e) {
    if (!ready || !ctx || suspended || !e || !e.type) return;
    const t = ctx.currentTime;
    switch (e.type) {
      case 'break':
        noise({ flt: 'bandpass', f0: 2800, f1: 650, Q: 1.4, atk: 0.003, dur: 0.26, g: 0.34, wet: 0.5, prio: 1, t });
        [1760, 2480, 3310].forEach((f, i) => tone({ f0: f * rnd(0.96, 1.04), f1: f * 0.82, type: 'triangle', atk: 0.002, dur: 0.22 + i * 0.06, g: 0.11, wet: 0.55, t: t + i * 0.018 }));
        tone({ f0: 95, f1: 34, type: 'sine', atk: 0.005, dur: 0.38, g: 0.36, wet: 0.3, prio: 1, t });
        [62, 66, 69, 74].forEach((n, i) => tone({ f0: midi(n), det: (i - 1.5) * 4, type: 'triangle', flt: 'lowpass', ff0: 600, ff1: 2600, atk: 0.35, dur: 2.5, g: 0.11, wet: 0.72, prio: 1, t: t + 0.16 }));
        break;
      case 'heart':
        tone({ f0: 62, f1: 30, ft: 0.22, type: 'sine', atk: 0.012, dur: 0.45, g: 0.46, wet: 0.3, prio: 1, t });
        tone({ f0: 54, f1: 27, ft: 0.24, type: 'sine', atk: 0.015, dur: 0.52, g: 0.36, wet: 0.35, prio: 1, t: t + 0.28 });
        [1, 2.01, 2.98].forEach((r, i) => tone({ f0: midi(62) * r, type: 'sine', atk: 0.008, dur: 2.6 - i * 0.5, g: 0.14 / (i + 1), wet: 0.75, prio: 1, t: t + 0.05 }));
        break;
      case 'heal':
        tone({ f0: 76, f1: 28, ft: 2.2, type: 'sine', atk: 0.06, dur: 3.4, g: 0.42, wet: 0.4, prio: 1, t });
        [50, 57, 62, 66, 69, 74].forEach((n, i) => {
          const f = midi(n);
          tone({ f0: f, det: -6 + i * 2.5, type: 'sawtooth', flt: 'bandpass', ff0: f * 1.4, ff1: f * 3.6, Q: 2.2, atk: 2.2, hold: 1.6, dur: 6.0, g: 0.075, wet: 0.85, vibR: 4.8, vibD: 11, prio: 1, t });
        });
        [62, 64, 66, 69, 71, 74, 76, 78, 81, 86, 90, 93].forEach((n, i) => pluck(midi(n), t + 0.45 + i * 0.36, 1.8, 0.095, sfxBus, 0.78));
        break;
      case 'warn': roar(t, 1.8, 0.36); break;
      case 'shake':
        noise({ pink: true, flt: 'lowpass', f0: 140, f1: 75, atk: 0.25, hold: 1.1, dur: 2.4, g: 0.34, wet: 0.45, prio: 1, t });
        tone({ f0: 42, f1: 31, type: 'sine', atk: 0.2, dur: 2.3, g: 0.26, vibR: 6.5, vibD: 45, prio: 1, t });
        break;
      case 'wave':
        noise({ flt: 'bandpass', f0: 420, f1: 2100, Q: 1.8, atk: 0.35, dur: 1.1, g: 0.26, wet: 0.42, t });
        noise({ flt: 'bandpass', f0: 1900, f1: 320, Q: 1.5, atk: 0.15, dur: 0.9, g: 0.18, wet: 0.42, t: t + 0.35 });
        break;
      case 'dodge':
        noise({ flt: 'bandpass', f0: 1400, f1: 3200, Q: 1.6, atk: 0.008, dur: 0.16, g: 0.12, wet: 0.3, t });
        [81, 86, 90].forEach((n, i) => tone({ f0: midi(n), type: 'sine', atk: 0.004, dur: 0.28, g: 0.09, wet: 0.55, t: t + i * 0.038 }));
        break;
      case 'hurt':
        tone({ f0: 105, f1: 38, ft: 0.18, type: 'sine', atk: 0.005, dur: 0.3, g: 0.38, wet: 0.25, prio: 1, t });
        [45, 46, 51].forEach((n) => tone({ f0: midi(n), type: 'triangle', flt: 'lowpass', ff0: 420, ff1: 180, atk: 0.04, dur: 0.85, g: 0.14, wet: 0.45, t }));
        break;
      case 'down':
        [55, 83, 128, 179].forEach((f, i) => tone({ f0: f, f1: f * 0.96, type: i ? 'sine' : 'triangle', atk: 0.015, dur: 3.2 - i * 0.45, g: 0.22 / (i * 0.7 + 1), wet: 0.75, prio: 1, t }));
        break;
      case 'flung': case 'throw':
        noise({ flt: 'bandpass', f0: 220, f1: 1900, Q: 0.9, atk: 0.06, dur: 0.75, g: 0.34, wet: 0.42, prio: 1, t });
        noise({ pink: true, flt: 'lowpass', f0: 680, f1: 180, atk: 0.04, dur: 0.65, g: 0.24, wet: 0.35, t: t + 0.05 });
        break;
      case 'pulsewarn':
        tone({ f0: 55, f1: 138, ft: 1.35, type: 'triangle', flt: 'lowpass', ff0: 180, ff1: 920, atk: 0.1, dur: 1.4, g: 0.28, wet: 0.4, vibR: 8.5, vibD: 40, prio: 1, t });
        noise({ pink: true, flt: 'bandpass', f0: 180, f1: 720, Q: 2.2, atk: 0.2, dur: 1.35, g: 0.16, wet: 0.4, t });
        break;
      case 'pulse':
        tone({ f0: 92, f1: 24, ft: 0.65, type: 'sine', atk: 0.006, dur: 1.25, g: 0.52, wet: 0.55, prio: 1, t });
        noise({ pink: true, flt: 'lowpass', f0: 420, f1: 60, atk: 0.008, dur: 1.0, g: 0.38, wet: 0.55, prio: 1, t });
        break;
      case 'lift':
        tone({ f0: 62, f1: 49, type: 'sawtooth', flt: 'bandpass', ff0: 170, ff1: 340, Q: 4.5, atk: 0.18, dur: 1.2, g: 0.24, wet: 0.45, prio: 1, t });
        noise({ pink: true, flt: 'bandpass', f0: 240, f1: 150, Q: 3.2, atk: 0.15, dur: 1.15, g: 0.22, wet: 0.45, t });
        break;
      case 'phase':
        roar(t, 1.5, 0.32);
        [50, 57].forEach((n, i) => [-5, 6].forEach((det, j) => tone({
          f0: midi(n), det, type: 'sawtooth', flt: 'lowpass', ff0: 330, ff1: 1120,
          atk: 0.16, hold: 0.24, dur: 1.15, g: j ? 0.14 : 0.16, wet: 0.65, prio: 1, t: t + 0.28 + i * 0.58
        })));
        break;
      case 'regen':
        [74, 81].forEach((n, i) => tone({ f0: midi(n), type: 'sine', atk: 0.012, dur: 0.9, g: 0.11, wet: 0.65, t: t + i * 0.11 }));
        break;
      case 'weak':
        tone({ f0: 310, f1: 210, type: 'triangle', flt: 'bandpass', ff0: 540, Q: 3.0, atk: 0.003, dur: 0.11, g: 0.2, wet: 0.28, t });
        break;
      case 'end':
        [50, 57, 62, 66, 69, 76].forEach((n, i) => {
          tone({ f0: midi(n), det: (i - 2.5) * 3, type: 'triangle', flt: 'lowpass', ff0: 1400, ff1: 520, atk: 0.9, hold: 1.5, dur: 5.5, g: 0.095, wet: 0.85, prio: 1, t });
          pluck(midi(n + 12), t + 0.2 + i * 0.18, 2.2, 0.06, sfxBus, 0.8);
        });
        break;
    }
  }

  // 8-bar theme (F=65,77 lifts to F# in D major pentatonic)
  const THEME = {
    0: [74, 3], 3: [76, 1], 4: [74, 2], 6: [69, 2], 8: [65, 3], 11: [69, 1], 12: [64, 4],
    16: [62, 2], 18: [65, 2], 20: [69, 2], 22: [71, 2], 24: [69, 6],
    32: [74, 3], 35: [76, 1], 36: [77, 2], 38: [74, 2], 40: [71, 2], 42: [69, 2], 44: [65, 4],
    48: [64, 2], 50: [65, 2], 52: [69, 2], 54: [64, 2], 56: [62, 6]
  };
  const DOR_CH = [[50, 57, 65], [48, 55, 64], [47, 55, 62], [50, 57, 62]];
  const MAJ_CH = [[50, 57, 66], [47, 54, 62], [45, 52, 61], [50, 57, 62]];
  const DOR_HP = [62, 65, 69, 72, 74, 76], MAJ_HP = [62, 64, 66, 69, 71, 74, 78];

  function scheduleStep(idx, t, st) {
    const mode = st.mode || 'menu', phase = clamp(Math.round(st.phase || 1), 1, 6);
    const maj = majorMode, barStep = idx % 8, cycleStep = idx % 96;

    if (idx % 16 === 0) {
      const ch = phase === 5 && mode === 'play' ? [50, 57, 64, 69] : (maj ? MAJ_CH : DOR_CH)[(idx >> 4) % 4];
      const br = phase === 5 ? 1600 : maj ? 1150 : 780;
      ch.forEach((n, i) => tone({ f0: midi(n), det: (i - 1) * 5, type: 'triangle', flt: 'lowpass', ff0: br * 0.65, ff1: br, atk: 1.3, hold: 2.2, dur: STEP * 17, g: 0.14, bus: padG, wet: 0.68, t }));
    }
    if ((mode === 'menu' || mode === 'end' || phase === 6) && (barStep === 0 || barStep === 3 || barStep === 6)) {
      if (mode !== 'menu' || Math.random() < 0.62) {
        const pool = maj ? MAJ_HP : DOR_HP;
        pluck(midi(pool[(idx * 3 + (Math.random() < 0.5 ? 0 : 1)) % pool.length]), t, 1.9, 0.14, harpG, 0.72);
      }
    }
    if (mode === 'play' && phase <= 4 && (barStep % 2 === 0)) {
      const root = ((idx >> 4) % 4 === 1) ? 48 : ((idx >> 4) % 4 === 2) ? 47 : 50;
      tone({ f0: midi((barStep === 4 ? root + 7 : root) - 12), det: rnd(-4, 4), type: 'sawtooth', flt: 'lowpass', ff0: 210 + phase * 55, ff1: 140, atk: 0.048, dur: STEP * 1.95, g: 0.16, bus: ostG, wet: 0.32, t });
    }
    if (mode === 'play' && phase <= 4) {
      const g = 0.22 + phase * 0.05;
      if (barStep === 0) taiko(t, true, g * 1.15);
      if (barStep === 6) taiko(t, false, g * 0.85);
      if (phase >= 2 && barStep === 4) taiko(t, true, g);
      if (phase >= 2 && barStep === 2) taiko(t, false, g * 0.55);
      if (phase >= 3 && (barStep === 3 || barStep === 5 || barStep === 7)) taiko(t, false, g * 0.65);
      if (phase >= 4 && barStep === 6) taiko(t + STEP * 0.5, false, g * 0.75);
    }
    if ((mode === 'play' && phase !== 5) || mode === 'end') {
      const ev = THEME[cycleStep];
      if (ev) flute(midi(maj && (ev[0] === 65 || ev[0] === 77) ? ev[0] + 1 : ev[0]), t, ev[1] * STEP, 0.17);
    }
  }

  function chirp(t) {
    const base = rnd(2450, 3900);
    for (let i = 0; i < (Math.random() < 0.5 ? 2 : 3); i++) {
      tone({ f0: base * rnd(0.95, 1.05), f1: base * rnd(1.18, 1.38), type: 'sine', atk: 0.012, dur: rnd(0.065, 0.11), g: rnd(0.032, 0.058), bus: ambBus, wet: 0.65, t: t + i * rnd(0.09, 0.15) });
    }
  }

  function update(dt, st) {
    if (!ready || !ctx || suspended) return;
    const s = st || {}, now = ctx.currentTime;
    const speed = clamp(s.speed || 0, 0, 85), storm = clamp(s.storm ?? 1, 0, 1);
    const mode = s.mode || 'menu', phase = clamp(Math.round(s.phase || 1), 1, 6), bloom = clamp(s.bloom || 0, 0, 1);
    majorMode = phase >= 6 || mode === 'end' || bloom > 0.6;

    const wNorm = clamp((speed - 8) / 52, 0, 1);
    windG.gain.setTargetAtTime(wNorm * wNorm * (s.air ? 0.52 : 0.36) + 0.0001, now, 0.09);
    windBP.frequency.setTargetAtTime(190 + wNorm * 1350 + (s.air ? 260 : 0), now, 0.1);

    stormG.gain.setTargetAtTime(storm * 0.42 + 0.0001, now, 0.35);
    stormDroneG.gain.setTargetAtTime(storm * 0.24 + 0.0001, now, 0.45);
    const calm = 1 - storm;
    breezeG.gain.setTargetAtTime(calm * 0.09 + 0.0001, now, 0.4);
    if (calm > 0.25 && mode !== 'pause') {
      birdCd -= Math.min(dt || 0.016, 0.1);
      if (birdCd <= 0) { chirp(now + 0.03); birdCd = rnd(2.2, 6.5) / (0.35 + calm); }
    }

    const paused = mode === 'pause', isPlay = mode === 'play';
    musicLP.frequency.setTargetAtTime(paused ? 500 : 14000, now, 0.18);
    musicBus.gain.setTargetAtTime(paused ? 0.16 : 0.34, now, 0.18);

    padG.gain.setTargetAtTime(isPlay && phase === 5 ? 0.95 : 0.58, now, 0.6);
    harpG.gain.setTargetAtTime(mode === 'menu' || mode === 'end' || phase === 6 ? 0.68 : 0.0001, now, 0.5);
    drumG.gain.setTargetAtTime(isPlay && phase <= 4 ? 0.78 : 0.0001, now, 0.4);
    ostG.gain.setTargetAtTime(isPlay && phase <= 4 ? 0.55 + phase * 0.07 : 0.0001, now, 0.5);
    fluteG.gain.setTargetAtTime((isPlay && phase !== 5) || mode === 'end' ? 0.65 : 0.0001, now, 0.55);

    if (nextStepT < now - 0.5) nextStepT = now + 0.05;
    while (nextStepT < now + LOOKAHEAD) { scheduleStep(stepIdx++, nextStepT, s); nextStepT += STEP; }
  }

  function start() {
    if (!init()) return;
    suspended = false;
    try {
      if (ctx.state === 'suspended') ctx.resume();
      master.gain.setTargetAtTime(muted ? 0 : 0.92, ctx.currentTime, 0.04);
    } catch (_) {}
  }

  // iPhone corta el audio al salir de la página y solo lo devuelve dentro de un toque
  for (const g of ['touchend', 'click', 'keydown']) addEventListener(g, () => { if (ready && ctx && !suspended && ctx.state !== 'running') ctx.resume().catch(() => {}); });

  function toggle() {
    muted = !muted;
    try { localStorage.setItem(STORE_KEY, muted ? '1' : '0'); } catch (_) {}
    if (ready && ctx && !suspended) {
      try {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setTargetAtTime(muted ? 0 : 0.92, now, 0.035);
      } catch (_) {}
    }
    return muted;
  }

  function suspend(flag) {
    suspended = !!flag;
    if (!ready || !ctx) return;
    try {
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      if (suspended) {
        master.gain.setTargetAtTime(0, now, 0.025);
        setTimeout(() => { if (suspended && ctx && ctx.state === 'running') { try { ctx.suspend(); } catch (_) {} } }, 90);
      } else {
        if (ctx.state === 'suspended') ctx.resume();
        master.gain.setTargetAtTime(muted ? 0 : 0.92, now, 0.04);
      }
    } catch (_) {}
  }

  return { start, toggle, suspend, play, event, update, get muted() { return muted; } };
};
