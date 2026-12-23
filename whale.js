// Segundo titán: una ballena que vuela. Misma interfaz que titan.js (piezas, nudos, ctrl, s, update), sin patas ni suelo.
(() => {
  'use strict';
  const P = globalThis.PHYS || require('./physics.js');
  const { projectSurface, damp2, damp2Lim } = (globalThis.createTitan || require('./titan.js').createTitan).util;
  const { add, sub, qMul, qAxis, clamp, makePiece, setPose, toWorld, dirToLocal } = P;
  const TAU = Math.PI * 2, X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];

  globalThis.createWhale = function createWhale({ ring = 230, alt = 96, speed = 8 } = {}) {
    const pieces = [], byName = {};
    const piece = (name, rest, prims, amp = 0.55, freq = 0.1) => {
      const pc = makePiece({ name, prims, amp, freq, climb: true, hook: true, pos: rest });
      pc.restPos = [...rest]; pieces.push(pc); byName[name] = pc; return pc;
    };
    const ell = (c, r, k = 4.5, o) => ({ t: 'ell', c, r, k, ...o });

    const body = piece('body', [0, 62, 0], [
      ell([0, 0, 0], [24, 18, 47]), ell([0, 7, -3], [18, 13.5, 38]), ell([0, -6, 14], [20.5, 14, 30]),
      ell([0, 19, -21], [3.2, 8, 8.5], 3.5), // aleta dorsal
      ell([13, 14, 6], [5, 4, 7], 3), ell([-13, 14.5, -12], [5, 4, 6], 3), ell([-11, 16, 20], [4.5, 3.5, 5], 3), // lapas
      { t: 'cap', a: [23.5, 0, -18], b: [23, 3, 22], ra: 2.4, rb: 2.4, k: 3 }, { t: 'cap', a: [-23.5, 0, -18], b: [-23, 3, 22], ra: 2.4, rb: 2.4, k: 3 }, // repisas de los costados
    ]);
    const neck = piece('neck', [0, 62, 38], [ell([0, 0, 5], [22, 18, 21])]);
    const head = piece('head', [0, 64, 54], [
      ell([0, 4, 14], [19.5, 12, 31]), { t: 'box', c: [0, 13, 12], h: [9, 1.8, 18], r: 1.5, k: 4.5 },
      ell([0, 5, 38], [12, 6.5, 10]), ell([15, 5, 6], [5.5, 5, 7], 3), ell([-15, 5, 6], [5.5, 5, 7], 3), // cejas
      ell([0, -7, 20], [14, 8.5, 24], 2.5, { sub: true }),
    ]);
    const jaw = piece('jaw', [0, 58, 50], [
      ell([0, -7, 18], [18.5, 9.5, 32]), ell([0, 2, 21], [14.5, 9.5, 27], 2.5, { sub: true }),
    ]);
    const tail1 = piece('tail1', [0, 62, -38], [{ t: 'cap', a: [0, 0, 2], b: [0, 2, -27], ra: 15.5, rb: 9.5, k: 4 }]);
    const tail2 = piece('tail2', [0, 64, -65], [{ t: 'cap', a: [0, 0, 0], b: [0, 3, -25], ra: 9.5, rb: 5, k: 4 }]);
    const yaw = (a) => qAxis(Y, a);
    const tail3 = piece('tail3', [0, 67, -90], [
      ell([0, 0, -3], [7, 3.4, 8]), ell([13, 0.5, -9], [17, 2.4, 7], 4, { q: yaw(0.42) }), ell([-13, 0.5, -9], [17, 2.4, 7], 4, { q: yaw(-0.42) }),
    ], 0.4);
    const fins = [1, -1].map((sx) => {
      const id = sx > 0 ? 'L' : 'R';
      return { sx,
        fin: piece('fin' + id, [sx * 20, 53, 18], [ell([sx * 11, -0.5, -2], [16, 3.4, 8.5], 4, { q: yaw(sx * 0.2) })], 0.4),
        tip: piece('tip' + id, [sx * 43, 52, 13], [ell([sx * 9, 0, -3], [13.5, 2.4, 6.5], 4, { q: yaw(sx * 0.35) })], 0.35) };
    });

    const nodes = [];
    const knot = (id, phase, pc, at, r) => { const q = projectSurface(pc, at, 0.6); nodes.push({ id, phase, piece: pc, lp: q.lp, rest: q.rest, r }); };
    knot('fin_L', 1, byName.tipL, [70, 53, 8], 3.2); knot('fin_R', 1, byName.tipR, [-70, 53, 8], 3.2);
    knot('fluke', 1, tail3, [0, 76, -94], 3.2); knot('chin', 1, jaw, [0, 36, 68], 3.4);
    knot('back_1', 2, body, [3, 90, -35], 2.8); knot('back_2', 2, body, [32, 64, -6], 2.8);
    knot('back_3', 2, body, [-32, 65, 12], 2.8); knot('back_4', 2, body, [4, 90, 26], 2.8);
    knot('head_1', 3, head, [0, 90, 58], 2.6); knot('head_2', 3, head, [24, 72, 74], 2.6);
    knot('head_3', 3, head, [-24, 72, 74], 2.6); knot('head_4', 3, head, [0, 88, 94], 2.6);
    nodes.push({ id: 'heart', phase: 4, piece: head, lp: [0, -9, 19], rest: [0, 55, 73], r: 6 }); // dentro de la boca

    const ctrl = { speedMul: 1, look: null, roar: 0, shake: 0, headShake: 0, kneel: 0, lift: null, flap: 0, mouth: 0 };
    const s = { t: 0, theta: 0, effSpeed: speed, effSpeedV: 0, roar: 0, mouth: 0, mouthV: 0, flap: 0, flapV: 0, hs: 0, hsV: 0, tilt: 0, tiltV: 0,
      roll: 0, rollV: 0, lookYaw: 0, lookYawV: 0, lookElev: 0, lookElevV: 0, flinch: { x: 0, v: 0, side: 1 }, events: [] };
    const spring = (k, target, w, dt) => { [s[k], s[k + 'V']] = damp2(s[k], s[k + 'V'], target, w, dt); };

    function update(dt) {
      if (!Number.isFinite(dt) || dt < 0) return;
      s.t += dt;
      s.roar += (clamp(ctrl.roar, 0, 1) - s.roar) * (1 - Math.exp(-5 * dt));
      spring('effSpeed', speed * clamp(ctrl.speedMul, 0, 2.5), 2, dt);
      spring('mouth', ctrl.mouth, 3, dt); spring('flap', ctrl.flap, ctrl.flap < 0 ? 9 : 4, dt); spring('hs', ctrl.headShake, 9, dt);
      // Tonel: gira entera mientras dura la sacudida y después acaba la vuelta sola
      const rolling = ctrl.shake > 0.5;
      spring('tilt', ctrl.shake > 0 && !rolling ? -0.22 : 0, 5, dt);
      if (rolling) { s.rollV += (2.3 - s.rollV) * (1 - Math.exp(-3 * dt)); s.roll += s.rollV * dt; }
      else { spring('roll', TAU * Math.round((s.roll + 1.6) / TAU), 1.9, dt); if (Math.abs(s.roll - TAU) < 1e-3 && Math.abs(s.rollV) < 1e-3) s.roll = s.rollV = 0; }
      s.theta += (s.effSpeed * dt) / ring;
      const fl = s.flinch; for (let i = 0; i < 2; i++) { fl.v += (-34 * fl.x - 3.6 * fl.v) * dt * 0.5; fl.x += fl.v * dt * 0.5; }

      const w = s.t * 0.9, c = Math.cos(s.theta), sn = Math.sin(s.theta);
      const pos = [ring * c, alt + 62 + Math.sin(s.t * 0.33) * 5 + Math.sin(w) * 1.2 + s.flap * 3, ring * sn];
      const pitch = -Math.cos(s.t * 0.33) * 0.05 + Math.cos(w) * 0.018 + fl.x * 0.05 - s.roar * 0.05;
      const q = qMul(yaw(-s.theta), qMul(qAxis(X, pitch), qAxis(Z, Math.sin(s.t * 0.41) * 0.05 + s.tilt + s.roll + fl.x * fl.side * 0.11)));
      setPose(body, pos, q, dt);
      const join = (pc, parent, quat) => setPose(pc, toWorld(parent, sub(pc.restPos, parent.restPos)), quat, dt);

      let ly = Math.sin(s.t * 0.4) * 0.08, le = 0;
      if (ctrl.look) { const d = dirToLocal(body, sub(ctrl.look, head.pos)); ly = clamp(Math.atan2(d[0], d[2]), -0.34, 0.34); le = clamp(Math.atan2(d[1], Math.hypot(d[0], d[2])), -0.2, 0.2); }
      [s.lookYaw, s.lookYawV] = damp2Lim(s.lookYaw, s.lookYawV, ly, 2, 0.35, dt); [s.lookElev, s.lookElevV] = damp2Lim(s.lookElev, s.lookElevV, le, 2, 0.3, dt);
      const hy = s.lookYaw + s.hs * 0.26 * Math.sin(s.t * 6), hp = -s.lookElev - s.roar * 0.16 - s.mouth * 0.1;
      const nq = qMul(q, qMul(yaw(hy * 0.4), qAxis(X, hp * 0.4))); join(neck, body, nq);
      const hq = qMul(nq, qMul(yaw(hy * 0.6), qMul(qAxis(X, hp * 0.6), qAxis(Z, s.hs * 0.16 * Math.cos(s.t * 6))))); join(head, neck, hq);
      join(jaw, head, qMul(hq, qAxis(X, s.mouth * 0.68 + (1 - s.mouth) * (s.roar * 0.3 + 0.02 + 0.015 * Math.sin(s.t)))));

      let tq = q, up = body;
      [tail1, tail2, tail3].forEach((t, i) => { tq = qMul(tq, qAxis(X, Math.sin(w - 0.7 * (i + 1)) * (0.07 + 0.05 * i) + s.flap * 0.1)); join(t, up, tq); up = t; });
      for (const f of fins) {
        const a = Math.sin(w - 0.4) * 0.16 + s.flap * 0.75, fq = qMul(q, qAxis(Z, f.sx * a)); join(f.fin, body, fq);
        join(f.tip, f.fin, qMul(fq, qAxis(Z, f.sx * (Math.sin(w - 1.1) * 0.2 + s.flap * 0.5))));
      }
    }
    update(0);
    return { fly: true, kind: 'whale', pieces, byName, s, ctrl, update, nodes,
      hit(p, k = 1) { s.flinch.side = dirToLocal(body, sub(p, body.pos))[0] > 0 ? 1 : -1; s.flinch.v += 5.5 * k; },
      restOf: (pc, lp) => add((typeof pc === 'string' ? byName[pc] : pc).restPos, lp),
      restToWorld: (pc, r) => { pc = typeof pc === 'string' ? byName[pc] : pc; return toWorld(pc, sub(r, pc.restPos)); } };
  };
  if (typeof module !== 'undefined') module.exports = { createWhale: globalThis.createWhale };
})();
