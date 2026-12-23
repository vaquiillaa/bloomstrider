// Reglas del encuentro, sin dibujo ni DOM: patas → lomo → cabeza → corazón → curación → paseo.
(() => {
  const PH = globalThis.PHYS || require('./physics.js');
  const { add, sub, scale, len, norm, dot, clamp } = PH;

  const RULES = {
    legSpeed: 12, heartSpeed: 16,
    stompEvery: 11, stompHold: 1.5, ringSpeed: 34, ringMax: 46,
    waveEvery: 5.5, waveSpeed: 21, waveH: 2.7,
    shakeEvery: 14, shakeWarn: 1.6, shakeFor: 2.4,
    gustEvery: 12, gustWarn: 1.5, gustR: 80,
    pulseEvery: 7.5, pulseWarn: 1.4, pulseR: 24,
    ripTime: 2, healTime: 9, rideTime: 26, regen: 9,
  };
  const LAND_GOALS = ['', 'Rompe los nudos de sus patas', 'Sube al lomo y limpia su espalda', 'Corre hasta su cabeza', 'Cae y golpea su corazón', '', 'Te lleva con él'];

  // La ballena: mismo ritmo de cuatro fases, pero en el aire y con otras armas (coletazo de viento, tonel y boca que aspira)
  const SKY_GOALS = ['', 'Rompe los nudos de sus aletas', 'Sube al lomo y limpia su espalda', 'Corre hasta su cabeza', 'Entra en su boca y golpea su corazón', '', 'Te lleva con él'];

  function createFight({ P, titan, height }) {
    const fly = !!titan.fly, GOALS = fly ? SKY_GOALS : LAND_GOALS;
    const F = { phase: 1, hp: 3, t: 0, time: 0, events: [], nodes: titan.nodes, broken: new Set(), heartHits: 0, waves: [], rings: [], pulse: null,
      warn: 0, shaking: 0, heal: 0, carry: false, goal: GOALS[1], hint: 0, RULES, falls: 0, hits: 0 };
    const body = titan.byName.body, head = titan.byName.head, jaw = titan.byName.jaw;
    const onTop = (pc) => pc && /^(body|neck|head|jaw|tail|fin|tip)/.test(pc.name);
    const isGround = () => P.on && P.on.isGround;
    const emit = (type, o = {}) => F.events.push({ type, ...o });
    const heart = F.nodes.find((n) => n.phase === 4);
    let shut, gustT, gust, stompT, waveT, shakeT, pulseT, hurtT, regenT, weakT, looseT, liftT, liftLeg, hintT, kneelT, throwT;

    F.nodePos = (n) => PH.toWorld(n.piece, n.lp);
    F.active = () => F.phase > 4 ? [] : F.phase === 1 || F.phase === 4
      ? F.nodes.filter((n) => n.phase === F.phase && !F.broken.has(n.id))
      : F.nodes.filter((n) => n.phase === F.phase && !F.broken.has(n.id)).slice(0, 1); // lomo y cabeza, de uno en uno

    F.reset = () => {
      Object.assign(F, { phase: 1, hp: 3, t: 0, time: 0, heartHits: 0, pulse: null, warn: 0, shaking: 0, heal: 0, carry: false, goal: GOALS[1], hint: F.skipBasics ? 6 : 0, falls: 0, hits: 0, clouds: 0, gust: 0 });
      for (const n of F.nodes) n.rip = 0;
      F.ripping = null; F.done = false;
      F.broken.clear(); F.waves.length = F.rings.length = F.events.length = 0;
      gustT = 10; gust = shut = 0; if (fly) titan.ctrl.flap = titan.ctrl.mouth = 0;
      stompT = 9; waveT = 3; shakeT = 9; pulseT = 5; hurtT = regenT = weakT = looseT = liftT = hintT = kneelT = throwT = 0; liftLeg = null;
      Object.assign(titan.ctrl, { shake: 0, headShake: 0, kneel: 0, lift: null, roar: 0, speedMul: 1, look: null });
      place(globalThis.WORLD.spawn);
    };
    function place(p) {
      PH.fling(P, [0, 0, 0]);
      P.p = [...p]; P.noStick = 0; P.hookWas = true; // hay que volver a pulsar el gancho
    }

    function hurt(push, why) {
      if (hurtT > 0 || F.phase > 4) return;
      hurtT = 1.6; regenT = 0; F.hp--; F.hits++;
      if (push) PH.fling(P, push);
      emit('hurt', { why, shake: 0.9, slow: 0.4, slowT: 0.18 });
      if (F.hp <= 0) {
        F.falls++; F.hp = 3; F.waves.length = F.rings.length = 0; F.pulse = null;
        emit('down', {});
        const spot = F.phase === 2 ? titan.restToWorld('body', [0, 86, -34]) : F.phase === 3 ? titan.restToWorld('body', [0, 92, 22]) : null;
        if (spot) place(spot);
        else if (fly) place(nearIsle());
        else { // en el suelo, delante y al lado del titán
          const s = titan.restToWorld('body', [46, 0, 34]);
          place([s[0], height(s[0], s[2]) + 2, s[2]]);
        }
        shakeT = Math.max(shakeT, 7); stompT = Math.max(stompT, 6); pulseT = Math.max(pulseT, 5); waveT = Math.max(waveT, 4);
      }
    }

    const nearIsle = () => globalThis.WORLD.rocks.reduce((a, r) => (len(sub(r.top, body.pos)) < len(sub(a.top, body.pos)) && r.top[1] < body.pos[1] + 40 ? r : a)).top;
    // Mar de nubes: caer no mata, un soplo te devuelve arriba y hacia la ballena
    function clouds() {
      if (P.p[1] > globalThis.WORLD.CLOUD || P.v[1] > 20) return;
      const d = sub(body.pos, P.p), l = Math.hypot(d[0], d[2]) || 1, k = l > 45 ? 20 : 6;
      PH.fling(P, [d[0] / l * k, 60, d[2] / l * k]); P.hookWas = true; F.clouds++;
      emit('cloud', { p: [...P.p] });
    }
    // Coletazo: levanta las aletas, avisa y suelta un vendaval. Colgado de la cuerda o agarrado no te mueve
    function gusts(dt) {
      if (gust > 0) {
        gust -= dt; titan.ctrl.flap = gust > 0.25 ? 1 : -1;
        if (gust <= 0) {
          const d = sub(P.p, body.pos), l = len(d);
          F.rings.push({ p: [...body.pos], r: 12, hit: true, air: true }); emit('gust', { p: [...body.pos], shake: 1.1 });
          if (l < R.gustR && !P.rope && !P.gripping) hurt([d[0] / l * 26, 16, d[2] / l * 26], 'gust');
        }
      } else {
        titan.ctrl.flap = 0;
        if (F.phase === 1 && F.hint >= STEPS.length - 1 && (gustT -= dt) <= 0 && len(sub(P.p, body.pos)) < R.gustR + 10) { gust = R.gustWarn; gustT = R.gustEvery; titan.ctrl.roar = 1; emit('gustwarn', { shake: 0.4 }); }
      }
      F.gust = gust;
    }

    // La boca aspira a quien esté en el aire por delante; tras cada golpe la cierra un momento y hay que volver a colocarse
    function mouth(dt) {
      shut -= dt; titan.ctrl.mouth = F.phase === 4 && shut <= 0 ? 1 : 0;
      if (F.phase === 4 && shut <= -1.2 && (P.on === jaw || P.on === head) && !P.gripping) { // dentro de la boca abierta no se puede estar de pie: te traga hacia el corazón
        const l = PH.toLocal(head, P.p);
        if (l[2] < 44 && l[1] < 0 && Math.abs(l[0]) < 15) PH.fling(P, scale(norm(sub(F.nodePos(heart), P.p)), 26));
      }
      if (F.phase !== 4 || shut > 0 || P.on || P.rope || F.pulse && F.pulse.r) { F.sucked = false; return; }
      const l = PH.toLocal(head, P.p), d = sub(F.nodePos(heart), P.p), far = len(d);
      F.sucked = l[2] > 26 && far < 90 && Math.abs(l[0]) < 55;
      if (F.sucked) { // hacia un punto delante de la boca y, ya alineado, hacia dentro
        const to = l[1] < -2 && Math.abs(l[0]) < 15 ? d : sub(PH.toWorld(head, [0, -18, 62]), P.p), v = PH.pointVel(head, P.p), k = 1 - Math.exp(-(l[2] > 66 ? 3 : 8) * dt);
        P.v = add(P.v, scale(sub(add(v, scale(norm(to), 30)), P.v), k)); P.v[1] += PH.TUNE.g * dt; // aguanta la gravedad
      }
    }

    function nextPhase() {
      F.phase++; F.goal = GOALS[F.phase]; F.t = 0;
      F.waves.length = F.rings.length = 0; F.warn = F.shaking = 0; titan.ctrl.shake = titan.ctrl.headShake = 0; titan.ctrl.lift = null; liftLeg = null;
      if (F.phase === 2) { kneelT = 13; shakeT = 20; waveT = 9; }
      if (F.phase === 3) { shakeT = 9; }
      if (F.phase === 4) { pulseT = 9; }
      titan.ctrl.roar = 1;
      emit('phase', { phase: F.phase, goal: F.goal, shake: 1 });
    }

    function breakNode(n, i) {
      const c = F.nodePos(n);
      if (n.phase === 4 && F.heartHits < 2) {
        F.heartHits++; hurtT = 0.8; if (fly) shut = 5; pulseT = 5; F.pulse = null;
        const out = norm(sub(P.p, c));
        PH.fling(P, [out[0] * 27, Math.min(out[1] * 27, 2) + 4, out[2] * 27]);
        P.hookWas = true;
        titan.hit(c, 1.5);
        emit('heart', { p: c, n: F.heartHits, slow: 0.22, slowT: 0.3, shake: 1.4 });
        return;
      }
      F.broken.add(n.id); titan.hit(c, 1);
      emit('break', { p: c, i, node: n, slow: 0.25, slowT: 0.22, shake: 0.9 });
      titan.ctrl.roar = 1;
      if (n.phase === 4) {
        F.phase = 5; F.goal = ''; F.t = 0; F.carry = true; F.from = [...P.p]; F.waves.length = F.rings.length = 0; F.pulse = null;
        Object.assign(titan.ctrl, { shake: 0, headShake: 0, lift: null, speedMul: 0, look: null });
        emit('heal', { p: c, shake: 1.6, slow: 0.3, slowT: 0.7 });
        return;
      }
      if (P.on) PH.fling(P, [P.v[0] * 0.6, 15, P.v[2] * 0.6]); else P.v = add(scale(P.v, 1.08), [0, 8, 0]);
      if (n.phase === 1 && !fly) { liftLeg = n.piece.name.slice(0, 2); liftT = 1.7; stompT = R.stompEvery; }
      if (n.id === 'head_1' || n.id === 'head_3') throwT = 0.7;
      if (n.phase === 2) shakeT = Math.min(shakeT, 2.5);
      if (!F.nodes.some((m) => m.phase === n.phase && !F.broken.has(m.id))) nextPhase();
    }
    const R = RULES;

    F.update = (dt) => {
      F.t += dt; if (F.phase < 5) F.time += dt;
      hurtT -= dt; weakT -= dt; F.inv = hurtT;
      titan.ctrl.roar = Math.max(0, titan.ctrl.roar - dt * 0.6);
      if ((regenT += dt) > R.regen && F.hp < 3) { F.hp++; regenT = 0; emit('regen'); }
      hints(dt);
      if (fly) { clouds(); gusts(dt); mouth(dt); }
      if (F.phase >= 5) return finale(dt);

      // Te mira cuando puede verte; cabeza y corazón le hacen buscar arriba o abajo
      titan.ctrl.look = F.phase === 3 && P.on === head ? null : P.p;

      // --- Golpes a los nudos ---
      let near = null;
      for (const n of F.active()) {
        const c = F.nodePos(n), d = len(sub(P.p, c));
        if (d > n.r + 1.6) continue;
        if (n.phase === 2 || n.phase === 3) { // se arrancan agarrándose a ellos; soltarse para esquivar no pierde todo
          if (P.gripping || (P.rope && P.reeling)) { near = n; // también colgado de la cuerda junto al nudo
            n.rip = (n.rip || 0) + dt / R.ripTime; if (n.rip >= 1) { n.rip = 0; breakNode(n, F.nodes.indexOf(n)); break; } }
          else if (weakT <= 0 && P.on) { weakT = 3; emit('ripme', { p: c }); }
          continue;
        }
        const rel = P.on ? len(P.v) : len(sub(P.v, PH.pointVel(n.piece, P.p)));
        const need = n.phase === 1 ? R.legSpeed : R.heartSpeed;
        if (n.phase === 4 && (hurtT > 0 || shut > 0)) continue;
        if (rel >= need) { breakNode(n, F.nodes.indexOf(n)); break; }
        if (weakT <= 0) { weakT = 1.5; emit('weak', { p: c }); }
        if (!P.on) { const o = norm(sub(P.p, c)); P.v = add(P.v, scale(o, 9)); }
      }
      F.ripping = near;
      for (const n of F.nodes) if (n !== near && n.rip > 0) n.rip = Math.max(0, n.rip - dt * 0.25);
      if (F.phase >= 5) return;

      // --- Patas: levanta la más cercana y pisa ---
      if (!fly && (F.phase === 1 || F.phase === 4)) {
        if (F.hint >= STEPS.length - 1 && (stompT -= dt) <= 0 && !liftLeg && F.phase === 1) {
          let best = null, bd = 62;
          for (const L of ['FL', 'FR', 'BL', 'BR']) { const d = len(sub(titan.byName['lo' + L].pos, P.p)); if (d < bd) { bd = d; best = L; } }
          if (best) { liftLeg = best; liftT = R.stompHold; emit('lift', { leg: best }); }
          stompT = R.stompEvery;
        }
      }
      if (liftLeg) { titan.ctrl.lift = { leg: liftLeg }; if ((liftT -= dt) <= 0) { titan.ctrl.lift = null; liftLeg = null; } }
      for (const r of F.rings) {
        r.r += R.ringSpeed * dt;
        const d = Math.hypot(P.p[0] - r.p[0], P.p[2] - r.p[2]);
        if (!r.hit && isGround() && Math.abs(d - r.r) < 2) { r.hit = true; const o = norm([P.p[0] - r.p[0], 0, P.p[2] - r.p[2]]); hurt([o[0] * 20, 17, o[2] * 20], 'stomp'); }
      }
      while (F.rings.length && F.rings[0].r > R.ringMax) F.rings.shift();

      // --- Lomo: se arrodilla un momento, olas de espinas ---
      if (kneelT > 0) kneelT -= dt;
      titan.ctrl.kneel = kneelT > 0 ? 1 : 0;
      if (F.phase === 2) {
        const riding = P.on === body || (!P.on && PH.dist(body, P.p) < 12 && P.p[1] > body.pos[1] + 8);
        if ((waveT -= dt) <= 0 && riding) { F.waves.push({ z: 50 }); waveT = R.waveEvery; emit('wave'); }
        for (const w of F.waves) {
          w.z -= R.waveSpeed * dt;
          const l = PH.toLocal(body, P.p);
          if (!w.hit && l[1] > 8 && Math.abs(l[2] - w.z) < 1.4) {
            w.hit = true;
            if (PH.dist(body, P.p) < R.waveH) { const b = PH.dirToWorld(body, [0, 0, -1]); hurt([b[0] * 13, 15, b[2] * 13], 'wave'); } else emit('dodge');
          }
        }
        while (F.waves.length && F.waves[0].z < -50) F.waves.shift();
      }

      // --- Sacudidas (lomo y cabeza): avisa, sacude y tira a quien no se agarre ---
      if (F.phase === 2 || F.phase === 3) {
        const up = onTop(P.on);
        if (F.warn > 0) { if ((F.warn -= dt) <= 0) { F.shaking = R.shakeFor; looseT = 0; emit('shake', { shake: 1 }); } }
        else if (F.shaking > 0) {
          F.shaking -= dt;
          if (up && !P.gripping) looseT += dt; else looseT = 0;
          if (looseT > 0.3) {
            looseT = 0;
            const n = P.n, a = Math.sin(F.time * 7) > 0 ? 1 : -1, side = PH.dirToWorld(body, [a, 0, 0]);
            PH.fling(P, add(add(scale(n, 14), scale(side, 24)), [0, 19, 0]));
            emit('flung', { shake: 0.8 });
          }
        } else if (up && (shakeT -= dt) <= 0) { F.warn = R.shakeWarn; shakeT = R.shakeEvery; titan.ctrl.roar = 1; emit('warn', { shake: 0.5 }); }
        const s = F.shaking > 0 ? 1 : F.warn > 0 ? 0.12 : 0;
        titan.ctrl.shake = F.phase === 2 ? s : s * 0.25;
        titan.ctrl.headShake = F.phase === 3 ? s : 0;
      }
      if (throwT > 0 && (throwT -= dt) <= 0) { // cabezazo: te lanza por los aires
        const f = PH.dirToWorld(body, [0, 0, 1]);
        PH.fling(P, [f[0] * -4, 54, f[2] * -4]); P.hookWas = true;
        emit('throw', { shake: 1.5, slow: 0.45, slowT: 0.9 });
      }

      // --- Corazón: pulsos que empujan ---
      if (F.phase === 4) {
        const c = F.nodePos(F.nodes.find((n) => n.phase === 4));
        if (!F.pulse && shut <= 0 && (pulseT -= dt) <= 0 && len(sub(P.p, c)) < (fly ? 80 : 70)) { F.pulse = { t: 0, r: 0 }; pulseT = R.pulseEvery; emit('pulsewarn'); }
        if (F.pulse) {
          const u = F.pulse; u.t += dt;
          if (u.t > R.pulseWarn) {
            if (!u.r) emit('pulse', { p: c, shake: 0.8 });
            u.r += 48 * dt;
            const d = len(sub(P.p, c));
            const dive = !P.on && dot(sub(P.v, PH.pointVel(body, P.p)), norm(sub(c, P.p))) > R.heartSpeed; // quien ya va lanzado al corazón atraviesa el pulso
            if (!u.hit && !dive && Math.abs(d - u.r) < 2 && d < R.pulseR) { u.hit = true; const o = norm(sub(P.p, c)); hurt([o[0] * 30, 8, o[2] * 30], 'pulse'); }
            if (u.r > R.pulseR) F.pulse = null;
          }
        }
      }
    };

    // Pisotones: los suelta la animación del titán cuando el pie toca el suelo
    F.on = (e) => {
      if (e.type !== 'stomp') return;
      if (F.phase < 5) F.rings.push({ p: e.p, r: 6 });
      if (P.on && P.on.name.slice(2) === e.leg && !P.gripping) { const o = norm([P.n[0], 0, P.n[2]]); PH.fling(P, [o[0] * 22, 18, o[2] * 22]); emit('flung', {}); }
    };

    // --- Curación y paseo ---
    function finale(dt) {
      titan.ctrl.kneel = 0; titan.ctrl.shake = titan.ctrl.headShake = 0;
      if (F.phase === 5) {
        F.heal = clamp(F.t / R.healTime, 0, 1);
        const k = clamp((F.t - 0.5) / 5.5, 0, 1), s = k * k * (3 - 2 * k);
        const top = titan.restToWorld('body', [0, 95, 2]);
        const pts = [F.from, titan.restToWorld('body', [66, 48, 26]), titan.restToWorld('body', [58, 122, 10]), top];
        const q = 1 - s, B = [q * q * q, 3 * q * q * s, 3 * q * s * s, s * s * s];
        if (F.carry) { PH.fling(P, [0, 0, 0]); P.noStick = 0; P.p = [0, 1, 2].map((i) => pts.reduce((a, p, j) => a + p[i] * B[j], 0)); }
        if (k >= 1) F.carry = false;
        titan.ctrl.speedMul = F.t > 7 ? 1 : 0;
        if (F.t > R.healTime) { F.phase = 6; F.t = 0; F.goal = GOALS[6]; emit('phase', { phase: 6, goal: F.goal }); }
      } else if (F.t > R.rideTime && !F.done) { F.done = true; emit('end'); }
      titan.ctrl.look = null;
    }
    F.idle = () => { titan.ctrl.look = null; };

    // --- Un solo botón: el gancho también agarra (sacudidas y nudos) y sube al lomo sin pedir otra tecla ---
    let held = false;
    F.control = (hook, grip) => {
      const c = !held && hook && P.on && !P.on.isGround && F.phase < 5;
      if (c && ((F.phase === 2 || F.phase === 3) && (F.warn > 0 || F.shaking > 0) && onTop(P.on) || nearKnot())) held = true;
      if (!hook) held = false; // hasta soltarlo no vuelve a lanzar la cuerda
      const pull = P.rope && P.rope.t > 0.25 && (F.phase === 2 || F.phase === 3) && !/arch|pillar|spire/.test(P.rope.piece.name);
      return { hook: hook && !held, grip: !!(grip || held && P.on || pull) };
    };
    const nearKnot = () => (F.phase === 2 || F.phase === 3) && F.active().some((n) => len(sub(P.p, F.nodePos(n))) < n.r + 1.6);

    // --- Tutorial: cada paso espera a que lo hagas de verdad ---
    const STEPS = ['move', 'look', 'jump', 'hook', 'launch', 'chain', 'knot'];
    let walked = 0, yaw0 = null, turned = 0, swings = 0;
    F.STEPS = STEPS; F.skipBasics = false;
    F.see = (yaw) => { if (yaw0 !== null) turned += Math.abs(yaw - yaw0); yaw0 = yaw; };
    function hints(dt) {
      hintT += dt;
      const id = STEPS[F.hint], ev = (t) => P.events.some((e) => e.type === t);
      F.now = false;
      if (F.phase === 1 && id) {
        F.hintId = id;
        if (id === 'move' && P.on) walked += Math.hypot(P.v[0], P.v[2]) * dt;
        F.now = (id === 'launch' || id === 'chain' && swings < 1) && !!P.rope && P.rope.t > 0.35 && P.v[1] > 5 && len(P.v) > 15; // el momento bueno para soltar
        if (id === 'chain' && ev('launch')) swings++;
        const ok = id === 'move' ? walked > 7 : id === 'look' ? turned > 0.9 || hintT > 9 : id === 'jump' ? ev('jump') : id === 'hook' ? P.rope && P.rope.t > 0.45
          : id === 'launch' ? ev('launch') : id === 'chain' ? swings >= 2 : F.broken.size > 0;
        if (F.broken.size) F.hint = STEPS.length;
        else if (ok && (hintT > 0.8 || id === 'launch')) { F.hint++; hintT = 0; turned = 0; emit('learned', { step: F.hint }); }
      } else if (F.phase === 2 || F.phase === 3) { // lomo y cabeza: solo lo que toca ahora
        const up = onTop(P.on) && P.p[1] > body.pos[1] + 6;
        F.hintId = F.ripping ? 'rip' : up || F.broken.size > 5 || F.phase === 3 ? null : 'climb';
      } else F.hintId = F.phase === 4 && F.heartHits === 0 ? 'dive' : null;
    }

    F.reset();
    return F;
  }
  globalThis.createFight = createFight;
  if (typeof module !== 'undefined') module.exports = { createFight, RULES };
})();
