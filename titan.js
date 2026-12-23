(() => {
  'use strict';

  const P = globalThis.PHYS || (typeof require === 'function' ? require('./physics.js') : null);
  const {
    add, sub, scale, dot, len, norm, lerpV, mixN, clamp,
    qMul, qAxis, qRot, qFromTo,
    makePiece, sdfLocal, gradLocal, setPose, toWorld, dirToWorld, dirToLocal
  } = P;

  const PI = Math.PI;
  const TAU = PI * 2;
  const DEG = PI / 180;

  // Critically damped 2nd-order spring (exact analytical step, C1 continuous)
  function damp2(x, v, target, omega, dt) {
    const dx = x - target;
    const e = Math.exp(-omega * dt);
    const k = v + omega * dx;
    return [target + (dx + k * dt) * e, (v - k * omega * dt) * e];
  }

  function damp2Lim(x, v, target, omega, maxSpd, dt) {
    let [nx, nv] = damp2(x, v, target, omega, dt);
    if (maxSpd > 0) {
      const dx = nx - x;
      const maxDx = maxSpd * dt;
      if (Math.abs(dx) > maxDx) {
        const sgn = dx > 0 ? 1 : -1;
        nx = x + sgn * maxDx;
        nv = sgn * maxSpd;
      } else if (Math.abs(nv) > maxSpd) {
        nv = (nv > 0 ? 1 : -1) * maxSpd;
      }
    }
    return [nx, nv];
  }

  // C2-continuous trapezoidal-velocity easing on [0, 1] with ramp width a in (0, 0.5)
  function trapEase(s, a) {
    const t = clamp(s, 0, 1);
    const M = 1 / (1 - a);
    if (t < a) return M * 0.5 * (t - (a / PI) * Math.sin((PI * t) / a));
    if (t > 1 - a) {
      const u = 1 - t;
      return 1 - M * 0.5 * (u - (a / PI) * Math.sin((PI * u) / a));
    }
    return M * (t - 0.5 * a);
  }

  // C2-continuous bell arc 0 -> 1 -> 0 on [0, 1]
  function arcHeight(s) {
    const t = clamp(s, 0, 1);
    return t <= 0.5 ? trapEase(t * 2, 0.22) : trapEase((1 - t) * 2, 0.22);
  }

  function softPlus(x, eps) {
    return 0.5 * (x + Math.sqrt(x * x + eps * eps));
  }

  function projectSurface(piece, restStart, targetSdf) {
    let lp = sub(restStart, piece.restPos);
    for (let i = 0; i < 24; i++) {
      const d = sdfLocal(piece, lp[0], lp[1], lp[2]);
      const err = d - targetSdf;
      if (Math.abs(err) < 1e-3) break;
      const g = gradLocal(piece, lp, 0.2);
      const st = clamp(err, -4, 4);
      lp = [lp[0] - g[0] * st, lp[1] - g[1] * st, lp[2] - g[2] * st];
    }
    return { lp, rest: add(piece.restPos, lp) };
  }

  function createTitan(opts) {
    const cfg = opts || {};
    const height = cfg.height || (() => 0);
    const ring = cfg.ring !== undefined ? cfg.ring : 230;
    const speed = cfg.speed !== undefined ? cfg.speed : 7;

    const pieces = [];
    const byName = {};

    function addPiece(name, restPos, prims, amp, freq) {
      const pc = makePiece({
        name,
        prims,
        amp,
        freq,
        climb: true,
        hook: true,
        pos: restPos
      });
      pc.restPos = [restPos[0], restPos[1], restPos[2]];
      pieces.push(pc);
      byName[name] = pc;
      return pc;
    }

    // --- BODY (restPos [0, 62, 0]) ---
    const bodyPrims = [
      // Main torso ellipsoid (bottom at rest y=46, top y=82)
      { t: 'ell', c: [0, 2, 0], r: [23, 18, 45], k: 5.0 },
      // Broad flat-ish walkable back (~26 wide)
      { t: 'ell', c: [0, 13, -4], r: [18, 7.5, 34], k: 4.5 },
      // Shoulder hump at z=26 (top at y≈86)
      { t: 'ell', c: [0, 10, 26], r: [16.5, 13.5, 15.5], k: 5.0 },
      // Rump at z=-28
      { t: 'ell', c: [0, 5, -28], r: [18.5, 13.5, 17], k: 5.0 },
      // Lower belly/chest fullness (keeps belly bottom >= 44)
      { t: 'ell', c: [0, -7, 8], r: [15, 9, 22], k: 4.0 },
      // Side ribs (protruding ~2 on flanks, nice to climb)
      { t: 'cap', a: [22.0, -7, -14], b: [20.5, 10, -14], ra: 2.6, rb: 2.5, k: 3.2 },
      { t: 'cap', a: [-22.0, -7, -14], b: [-20.5, 10, -14], ra: 2.6, rb: 2.5, k: 3.2 },
      { t: 'cap', a: [23.2, -7, 0], b: [21.5, 10, 0], ra: 2.7, rb: 2.5, k: 3.2 },
      { t: 'cap', a: [-23.2, -7, 0], b: [-21.5, 10, 0], ra: 2.7, rb: 2.5, k: 3.2 },
      { t: 'cap', a: [22.0, -7, 14], b: [20.5, 10, 14], ra: 2.6, rb: 2.5, k: 3.2 },
      { t: 'cap', a: [-22.0, -7, 14], b: [-20.5, 10, 14], ra: 2.6, rb: 2.5, k: 3.2 },
      // 4 alternating dorsal stone plates along spine (z = -32, -12, 8, 26; x = -6, +6, -6, +6)
      { t: 'box', c: [-6, 19.5, -32], h: [3.0, 4.5, 2.5], r: 0.9, k: 3.0 },
      { t: 'box', c: [6, 22.5, -12], h: [3.0, 4.5, 2.5], r: 0.9, k: 3.0 },
      { t: 'box', c: [-6, 23.0, 8], h: [3.0, 4.5, 2.5], r: 0.9, k: 3.0 },
      { t: 'box', c: [6, 25.5, 26], h: [3.0, 4.5, 2.5], r: 0.9, k: 3.0 },
      // Chest cavity opening downwards for the heart at rest [0, 45, 20]
      { t: 'ell', c: [0, -17, 20], r: [9, 9, 9], k: 3.0, sub: true }
    ];
    const body = addPiece('body', [0, 62, 0], bodyPrims, 0.65, 0.10);

    // --- NECK (restPos [0, 68, 40]) ---
    const neck = addPiece('neck', [0, 68, 40], [
      { t: 'cap', a: [0, -2, -4], b: [0, 6, 11], ra: 12.5, rb: 10.5, k: 4.5 },
      { t: 'cap', a: [0, 6, 11], b: [0, 14, 26], ra: 10.5, rb: 9.0, k: 4.5 },
      { t: 'ell', c: [0, 3, 12], r: [9.5, 7.5, 10], k: 4.5 },
      // Mane ridge
      { t: 'cap', a: [0, 9, -2], b: [0, 16, 12], ra: 4.5, rb: 4.0, k: 3.5 },
      { t: 'cap', a: [0, 16, 12], b: [0, 21, 24], ra: 4.0, rb: 3.2, k: 3.5 }
    ], 0.70, 0.11);

    // --- HEAD (restPos [0, 84, 70]) ---
    const headPrims = [
      // Skull ellipsoid centered [0, 86, 80] -> local [0, 2, 10]
      { t: 'ell', c: [0, 2, 10], r: [11, 9, 15], k: 4.5 },
      // Flat crown top so hero can stand on skull
      { t: 'box', c: [0, 9.2, 10], h: [7.5, 2.0, 10.5], r: 1.5, k: 4.0 },
      // Muzzle at rest [0, 81, 93] -> local [0, -3, 23]
      { t: 'ell', c: [0, -3, 23], r: [8.5, 6.5, 9.5], k: 4.5 },
      // Brow ridge
      { t: 'cap', a: [-9.5, 6.2, 18], b: [9.5, 6.2, 18], ra: 2.8, rb: 2.8, k: 3.5 },
      // Left & right huge curved horns: [±8, 93, 76] -> [±24, 106, 92], r 3 -> 1
      { t: 'cap', a: [8, 9, 6], b: [15, 12, 9], ra: 3.0, rb: 2.4, k: 3.2 },
      { t: 'cap', a: [15, 12, 9], b: [21, 17, 15], ra: 2.4, rb: 1.7, k: 3.2 },
      { t: 'cap', a: [21, 17, 15], b: [24, 22, 22], ra: 1.7, rb: 1.0, k: 3.0 },
      { t: 'cap', a: [-8, 9, 6], b: [-15, 12, 9], ra: 3.0, rb: 2.4, k: 3.2 },
      { t: 'cap', a: [-15, 12, 9], b: [-21, 17, 15], ra: 2.4, rb: 1.7, k: 3.2 },
      { t: 'cap', a: [-21, 17, 15], b: [-24, 22, 22], ra: 1.7, rb: 1.0, k: 3.0 },
      // Ears / moss tufts
      { t: 'cap', a: [10, 4, 3], b: [15, 1.5, -2], ra: 3.0, rb: 1.6, k: 3.2 },
      { t: 'cap', a: [-10, 4, 3], b: [-15, 1.5, -2], ra: 3.0, rb: 1.6, k: 3.2 },
      // Eye sockets at rest [±8.6, 87, 86] -> local [±8.6, 3, 16]
      { t: 'ell', c: [8.6, 3, 16], r: [3.2, 2.8, 3.2], k: 1.8, sub: true },
      { t: 'ell', c: [-8.6, 3, 16], r: [3.2, 2.8, 3.2], k: 1.8, sub: true }
    ];
    const head = addPiece('head', [0, 84, 70], headPrims, 0.65, 0.12);

    // --- JAW (restPos [0, 80, 74]) ---
    const jaw = addPiece('jaw', [0, 80, 74], [
      { t: 'box', c: [0, -2.5, 12], h: [6.8, 3.2, 9.5], r: 2.2, k: 3.5 },
      { t: 'ell', c: [0, -3.5, 19], r: [5.5, 3.2, 4.5], k: 3.5 },
      { t: 'cap', a: [6, 0, 2], b: [5.5, -2.5, 14], ra: 2.4, rb: 2.0, k: 3.0 },
      { t: 'cap', a: [-6, 0, 2], b: [-5.5, -2.5, 14], ra: 2.4, rb: 2.0, k: 3.0 }
    ], 0.55, 0.13);

    // --- TAIL RAMP (tail1, tail2, tail3) ---
    // [0,64,-42] -> [0,50,-66] -> [0,30,-88] -> [0,7,-112]
    const tailPts = [[0, 64, -42], [0, 50, -66], [0, 30, -88], [0, 7, -112]];
    const tailSpecs = [
      { name: 'tail1', ra: 9.0, rb: 7.2, w: 7.5, th: 4.4, amp: 0.65, freq: 0.11 },
      { name: 'tail2', ra: 7.2, rb: 5.4, w: 6.2, th: 3.6, amp: 0.60, freq: 0.12 },
      { name: 'tail3', ra: 5.4, rb: 3.5, w: 4.8, th: 2.8, amp: 0.55, freq: 0.13 }
    ];
    const tails = tailSpecs.map((ts, i) => {
      const p0 = tailPts[i];
      const p1 = tailPts[i + 1];
      const d = sub(p1, p0);
      const segLen = len(d);
      const slopeAng = Math.atan2(-d[1], -d[2]);
      const qRamp = qAxis([1, 0, 0], -slopeAng);
      return addPiece(ts.name, p0, [
        { t: 'cap', a: [0, 0, 0], b: d, ra: ts.ra, rb: ts.rb, k: 4.0 },
        { t: 'box', c: scale(d, 0.5), h: [ts.w, ts.th, segLen * 0.52], r: 1.6, q: qRamp, k: 3.8 }
      ], ts.amp, ts.freq);
    });
    const tailTipLocal = sub(tailPts[3], tailPts[2]);

    // --- LEGS (FL, FR, BL, BR) ---
    const ANKLE_Y = 8;
    const KNEE_Y = 32;
    const HIP_Y = 56;
    const KNEE_BEND_Z = 12; // knees bent slightly forward (+z), L1 = L2 = sqrt(24^2 + 12^2) ≈ 26.833

    const legDefs = [
      { id: 'BL', sx: 1, hz: -28, off: 0.00 },
      { id: 'FL', sx: 1, hz: 30, off: 0.25 },
      { id: 'BR', sx: -1, hz: -28, off: 0.50 },
      { id: 'FR', sx: -1, hz: 30, off: 0.75 }
    ];

    const legs = [];
    const legsById = {};
    const shinTilt = qAxis([1, 0, 0], Math.atan2(KNEE_BEND_Z, KNEE_Y - ANKLE_Y));

    for (let i = 0; i < legDefs.length; i++) {
      const ld = legDefs[i];
      const sx = ld.sx;
      const hx = sx * 20;
      const hipRest = [hx, HIP_Y, ld.hz];
      const kneeRest = [hx, KNEE_Y, ld.hz + KNEE_BEND_Z];
      const ankleRest = [hx, ANKLE_Y, ld.hz];
      const upVec = sub(kneeRest, hipRest);
      const loVec = sub(ankleRest, kneeRest);
      const L1 = len(upVec);
      const L2 = len(loVec);

      const up = addPiece('up' + ld.id, hipRest, [
        { t: 'ell', c: [-sx * 2, 1, 0], r: [10.5, 11.5, 11.5], k: 4.5 },
        { t: 'cap', a: [0, 0, 0], b: upVec, ra: 10.0, rb: 8.0, k: 4.5 },
        { t: 'cap', a: [sx * 3.5, -3, -2], b: [sx * 2.5, -18, 8], ra: 5.2, rb: 4.0, k: 4.0 }
      ], 0.70, 0.11);

      const lo = addPiece('lo' + ld.id, kneeRest, [
        // Knobby knee boulder
        { t: 'ell', c: [0, 0.5, 1.5], r: [8.8, 8.2, 9.2], k: 4.0 },
        { t: 'cap', a: [0, 0, 0], b: loVec, ra: 8.0, rb: 6.5, k: 4.2 },
        { t: 'box', c: [sx * 2.5, -11, -4.5], h: [3.2, 7.0, 3.8], r: 1.5, q: shinTilt, k: 3.5 }
      ], 0.65, 0.12);

      const ft = addPiece('ft' + ld.id, ankleRest, [
        { t: 'box', c: [0, -4.0, 1.0], h: [10.0, 3.5, 11.0], r: 2.2, k: 3.8 },
        { t: 'ell', c: [0, -0.5, -0.5], r: [7.6, 5.2, 7.6], k: 4.0 },
        { t: 'ell', c: [0, -4.5, -7.5], r: [7.0, 3.2, 4.5], k: 3.5 },
        // Toes
        { t: 'cap', a: [0, -5.0, 7], b: [0, -5.4, 13.0], ra: 3.2, rb: 2.4, k: 3.0 },
        { t: 'cap', a: [5.5, -5.0, 6], b: [7.5, -5.4, 11.5], ra: 2.8, rb: 2.1, k: 3.0 },
        { t: 'cap', a: [-5.5, -5.0, 6], b: [-7.5, -5.4, 11.5], ra: 2.8, rb: 2.1, k: 3.0 }
      ], 0.55, 0.13);

      const legObj = {
        id: ld.id,
        sx,
        hx,
        hz: ld.hz,
        off: ld.off,
        hipLocal: sub(hipRest, body.restPos),
        upRestDir: norm(upVec),
        loRestDir: norm(loVec),
        L1,
        L2,
        up,
        lo,
        ft,
        planted: true,
        pos: [0, 0, 0],
        yaw: 0,
        groundY: 0,
        swingStartPos: [0, 0, 0],
        swingStartYaw: 0,
        swingTargetPos: [0, 0, 0],
        swingTargetYaw: 0,
        swingT: 0,
        lastCycleIdx: 0,
        liftWeight: 0
      };
      legs.push(legObj);
      legsById[ld.id] = legObj;
    }

    // --- CORRUPTION KNOT NODES ---
    const nodes = [];
    function addProjectedNode(id, phase, piece, restStart, r) {
      const proj = projectSurface(piece, restStart, 0.6);
      nodes.push({ id, phase, piece, lp: proj.lp, rest: proj.rest, r });
    }
    // Phase 1: 4 knots on inner side of each leg near the knee (rest y≈32, facing belly centre)
    for (let i = 0; i < legs.length; i++) {
      const lg = legs[i];
      addProjectedNode('knee_' + lg.id, 1, lg.lo, [lg.sx * 10, KNEE_Y, lg.hz + KNEE_BEND_Z], 3.2);
    }
    // Fase 2: grupa, los dos costados y la cruz (obliga a correr, descolgarse y trepar)
    addProjectedNode('back_1', 2, body, [-6, 90, -34], 2.8);
    addProjectedNode('back_2', 2, body, [30, 64, -4], 2.8);
    addProjectedNode('back_3', 2, body, [-30, 64, 12], 2.8);
    addProjectedNode('back_4', 2, body, [6, 94, 30], 2.8);
    // Fase 3: nuca, los dos cuernos y la frente
    addProjectedNode('head_1', 3, head, [0, 96, 72], 2.6);
    addProjectedNode('head_2', 3, head, [21, 103, 84], 2.4);
    addProjectedNode('head_3', 3, head, [-21, 103, 84], 2.4);
    addProjectedNode('head_4', 3, head, [0, 95, 88], 2.6);
    // Phase 4: the heart at [0,47,20], r 5, on body (lp fixed, not projected)
    nodes.push({
      id: 'heart',
      phase: 4,
      piece: body,
      lp: sub([0, 47, 20], body.restPos),
      rest: [0, 47, 20],
      r: 5
    });

    // --- GAIT & ANIMATION STATE ---
    const DUTY = 0.66;
    const SWING_FRAC = 1 - DUTY; // 0.34
    const STRIDE = 30;
    const STEP_HEIGHT = 11;
    const RAISE_DUR = 0.65;
    const HOLD_MIN = 0.9;
    const STOMP_DUR = 0.28;

    const neckOff = sub(neck.restPos, body.restPos);
    const headOff = sub(head.restPos, neck.restPos);
    const jawOff = sub(jaw.restPos, head.restPos);
    const tail0Off = sub(tails[0].restPos, body.restPos);
    const tail1Off = sub(tails[1].restPos, tails[0].restPos);
    const tail2Off = sub(tails[2].restPos, tails[1].restPos);

    function neutralAnkleWorld(theta, rx, rz) {
      const c = Math.cos(theta);
      const sn = Math.sin(theta);
      const wx = (ring + rx) * c - rz * sn;
      const wz = (ring + rx) * sn + rz * c;
      return [wx, height(wx, wz) + ANKLE_Y, wz];
    }

    const ctrl = {
      speedMul: 1,
      look: null,
      roar: 0,
      shake: 0,
      headShake: 0,
      kneel: 0,
      lift: null
    };

    const s = {
      t: 0,
      theta: 0,
      walkPhase: 0,
      effSpeed: speed,
      effSpeedV: 0,
      kneel: 0,
      kneelV: 0,
      roar: 0,
      roarV: 0,
      shake: 0,
      shakeV: 0,
      headShake: 0,
      headShakeV: 0,
      sway: 0,
      swayV: 0,
      lagLR: 0,
      lagLRV: 0,
      lagFB: 0,
      lagFBV: 0,
      lookYaw: 0,
      lookYawV: 0,
      lookElev: 0,
      lookElevV: 0,
      tailYaw: [0, 0, 0],
      tailYawV: [0, 0, 0],
      tailPitch: 0,
      tailPitchV: 0,
      flinch: { x: 0, v: 0, side: 1 },
      lifting: null,
      liftAmt: 0,
      liftPhase: 'idle',
      liftLeg: null,
      liftTimer: 0,
      liftHoldTimer: 0,
      liftOriginPos: [0, 0, 0],
      liftTopPos: [0, 0, 0],
      stompTargetPos: [0, 0, 0],
      legs,
      events: [],
      _inited: false
    };

    // Initialize steady-state gait at theta = 0, walkPhase = 0
    function initFeet() {
      for (let i = 0; i < legs.length; i++) {
        const lg = legs[i];
        const lp = ((s.walkPhase - lg.off) % 1 + 1) % 1;
        lg.lastCycleIdx = Math.floor(s.walkPhase - lg.off + 1e-9);
        if (lp < SWING_FRAC) {
          const thStart = s.theta + (-0.5 * DUTY - lp) * (STRIDE / ring);
          const thTarget = s.theta + (SWING_FRAC + 0.5 * DUTY - lp) * (STRIDE / ring);
          lg.swingStartPos = neutralAnkleWorld(thStart, lg.hx, lg.hz);
          lg.swingStartYaw = -thStart;
          lg.swingTargetPos = neutralAnkleWorld(thTarget, lg.hx, lg.hz);
          lg.swingTargetYaw = -thTarget;
          lg.swingT = lp / SWING_FRAC;
          lg.planted = false;
          const eu = trapEase(lg.swingT, 0.20);
          const arc = arcHeight(lg.swingT);
          lg.pos = [
            mixN(lg.swingStartPos[0], lg.swingTargetPos[0], eu),
            mixN(lg.swingStartPos[1], lg.swingTargetPos[1], eu) + STEP_HEIGHT * arc,
            mixN(lg.swingStartPos[2], lg.swingTargetPos[2], eu)
          ];
          lg.yaw = mixN(lg.swingStartYaw, lg.swingTargetYaw, eu);
          lg.groundY = mixN(lg.swingStartPos[1], lg.swingTargetPos[1], eu) - ANKLE_Y;
          lg.liftWeight = arc;
        } else {
          const thMid = s.theta + (SWING_FRAC + 0.5 * DUTY - lp) * (STRIDE / ring);
          lg.pos = neutralAnkleWorld(thMid, lg.hx, lg.hz);
          lg.yaw = -thMid;
          lg.groundY = lg.pos[1] - ANKLE_Y;
          lg.planted = true;
          lg.swingT = 1;
          lg.liftWeight = 0;
        }
      }
    }

    function allFeetPlanted() {
      for (let i = 0; i < legs.length; i++) {
        if (!legs[i].planted) return false;
      }
      return true;
    }

    function solveLegIK(lg, bodyQuat, baseYaw, dt) {
      const H = toWorld(body, lg.hipLocal);
      const A = lg.pos;
      const D = sub(A, H);
      const dist = len(D);
      const maxD = lg.L1 + lg.L2 - 1e-4;
      const d = clamp(dist, 0.5, maxD);
      const u = dist > 1e-6 ? scale(D, 1 / dist) : [0, -1, 0];

      // Bend direction: Titan forward projected perpendicular to hip->ankle
      const fwdW = [Math.sin(baseYaw), 0, Math.cos(baseYaw)];
      const bRaw = sub(fwdW, scale(u, dot(fwdW, u)));
      const bDir = len(bRaw) > 1e-6 ? norm(bRaw) : [0, 0, 1];

      const along = (lg.L1 * lg.L1 + d * d - lg.L2 * lg.L2) / (2 * d);
      const perp = Math.sqrt(Math.max(0, lg.L1 * lg.L1 - along * along));
      const K = add(H, add(scale(u, along), scale(bDir, perp)));

      const qYaw = qAxis([0, 1, 0], baseYaw);
      const upYawDir = qRot(qYaw, lg.upRestDir);
      const upCurDir = norm(sub(K, H));
      const qUp = qMul(qFromTo(upYawDir, upCurDir), qYaw);

      const loYawDir = qRot(qYaw, lg.loRestDir);
      const loCurDir = norm(sub(A, K));
      const qLo = qMul(qFromTo(loYawDir, loCurDir), qYaw);

      const footPitch = lg.id === s.lifting ? 0.22 * s.liftAmt : 0;
      const qFt = qMul(qAxis([0, 1, 0], lg.yaw), qAxis([1, 0, 0], footPitch));

      setPose(lg.up, H, qUp, dt);
      setPose(lg.lo, K, qLo, dt);
      setPose(lg.ft, A, qFt, dt);
    }

    function update(dt) {
      if (!Number.isFinite(dt) || dt < 0) return;
      const snap = !s._inited || dt === 0;
      if (!s._inited) {
        initFeet();
      }

      const tgtKneel = clamp(ctrl.kneel || 0, 0, 1);
      const tgtRoar = clamp(ctrl.roar || 0, 0, 1);
      const tgtShake = clamp(ctrl.shake || 0, 0, 1);
      const tgtHeadShake = clamp(ctrl.headShake || 0, 0, 1);
      const reqSpeedMul = clamp(ctrl.speedMul !== undefined ? ctrl.speedMul : 1, 0, 2.5);

      // Lift/stomp state machine requests
      const liftReqLeg = ctrl.lift && ctrl.lift.leg && legsById[ctrl.lift.leg] ? ctrl.lift.leg : null;
      if (s.liftPhase === 'idle' && liftReqLeg && tgtKneel < 0.05) {
        s.liftPhase = 'waiting';
        s.liftLeg = liftReqLeg;
      } else if (s.liftPhase === 'waiting' && !liftReqLeg) {
        s.liftPhase = 'idle';
        s.liftLeg = null;
      }

      const pauseForKneel = tgtKneel > 0.05 || s.kneel > 0.12;
      const pauseForLift = s.liftPhase !== 'idle';
      const walkAllowed = !pauseForKneel && !pauseForLift;
      const tgtSpeed = walkAllowed ? speed * reqSpeedMul : 0;

      if (snap) {
        s.kneel = tgtKneel; s.kneelV = 0;
        s.roar = tgtRoar; s.roarV = 0;
        s.shake = tgtShake; s.shakeV = 0;
        s.headShake = tgtHeadShake; s.headShakeV = 0;
        s.effSpeed = tgtSpeed; s.effSpeedV = 0;
      } else {
        s.t += dt;
        [s.kneel, s.kneelV] = damp2(s.kneel, s.kneelV, tgtKneel, 2.4, dt);
        [s.roar, s.roarV] = damp2(s.roar, s.roarV, tgtRoar, 5.0, dt);
        [s.shake, s.shakeV] = damp2(s.shake, s.shakeV, tgtShake, 16.0, dt);
        [s.headShake, s.headShakeV] = damp2(s.headShake, s.headShakeV, tgtHeadShake, 16.0, dt);
        [s.effSpeed, s.effSpeedV] = damp2(s.effSpeed, s.effSpeedV, tgtSpeed, 4.0, dt);
        if (s.effSpeed < 0) s.effSpeed = 0;

        // Advance along ring
        s.theta += (s.effSpeed * dt) / ring;
        s.walkPhase += (s.effSpeed * dt) / STRIDE;
      }

      const baseYaw = -s.theta;
      const walkBlend = speed > 1e-3 ? clamp(s.effSpeed / speed, 0, 1) : 0;

      // Update walking feet
      if (!snap) {
        for (let i = 0; i < legs.length; i++) {
          const lg = legs[i];
          if (lg.id === s.lifting) continue;

          const curIdx = Math.floor(s.walkPhase - lg.off + 1e-9);
          if (lg.planted) {
            if (curIdx > lg.lastCycleIdx && walkAllowed && s.effSpeed > 0.05) {
              lg.lastCycleIdx = curIdx;
              const lp = Math.max(0, s.walkPhase - lg.off - curIdx); // mismo epsilon que curIdx: con % 1 daba casi 1 y el pie no avanzaba
              const thTarget = s.theta + (SWING_FRAC + 0.5 * DUTY - lp) * (STRIDE / ring);
              lg.swingStartPos = [lg.pos[0], lg.pos[1], lg.pos[2]];
              lg.swingStartYaw = lg.yaw;
              lg.swingTargetPos = neutralAnkleWorld(thTarget, lg.hx, lg.hz);
              lg.swingTargetYaw = -thTarget;
              lg.swingT = 0;
              lg.planted = false;
            }
          }

          if (!lg.planted) {
            const swingSpeed = walkAllowed ? s.effSpeed : Math.max(s.effSpeed, speed * 0.75);
            lg.swingT += (swingSpeed * dt) / (SWING_FRAC * STRIDE);
            if (lg.swingT >= 1) {
              lg.swingT = 1;
              lg.pos = [lg.swingTargetPos[0], lg.swingTargetPos[1], lg.swingTargetPos[2]];
              lg.yaw = lg.swingTargetYaw;
              lg.groundY = lg.pos[1] - ANKLE_Y;
              lg.planted = true;
              lg.liftWeight = 0;
              s.events.push({
                type: 'step',
                leg: lg.id,
                p: [lg.pos[0], lg.pos[1] - ANKLE_Y, lg.pos[2]],
                power: 1
              });
            } else {
              const eu = trapEase(lg.swingT, 0.20);
              const arc = arcHeight(lg.swingT);
              lg.pos = [
                mixN(lg.swingStartPos[0], lg.swingTargetPos[0], eu),
                mixN(lg.swingStartPos[1], lg.swingTargetPos[1], eu) + STEP_HEIGHT * arc,
                mixN(lg.swingStartPos[2], lg.swingTargetPos[2], eu)
              ];
              lg.yaw = mixN(lg.swingStartYaw, lg.swingTargetYaw, eu);
              lg.groundY = mixN(lg.swingStartPos[1], lg.swingTargetPos[1], eu) - ANKLE_Y;
              lg.liftWeight = arc;
            }
          }
        }

        // Lift / Stomp machine
        if (s.liftPhase === 'waiting') {
          if (allFeetPlanted() && s.effSpeed < 0.6) {
            const lg = legsById[s.liftLeg];
            const fwd = [-Math.sin(s.theta), 0, Math.cos(s.theta)];
            s.liftPhase = 'raising';
            s.lifting = lg.id;
            s.liftTimer = 0;
            s.liftHoldTimer = 0;
            s.liftAmt = 0;
            s.liftOriginPos = [lg.pos[0], lg.pos[1], lg.pos[2]];
            s.liftTopPos = [
              lg.pos[0] + fwd[0] * 6,
              lg.pos[1] + 20,
              lg.pos[2] + fwd[2] * 6
            ];
            s.stompTargetPos = [
              lg.pos[0],
              height(lg.pos[0], lg.pos[2]) + ANKLE_Y,
              lg.pos[2]
            ];
            lg.planted = false;
          }
        } else if (s.liftPhase === 'raising') {
          const lg = legsById[s.liftLeg];
          s.liftTimer += dt;
          const u = clamp(s.liftTimer / RAISE_DUR, 0, 1);
          s.liftAmt = trapEase(u, 0.25);
          lg.pos = lerpV(s.liftOriginPos, s.liftTopPos, s.liftAmt);
          lg.liftWeight = s.liftAmt;
          if (u >= 1) {
            s.liftPhase = 'holding';
            s.liftHoldTimer = 0;
          }
        } else if (s.liftPhase === 'holding') {
          const lg = legsById[s.liftLeg];
          s.liftHoldTimer += dt;
          s.liftAmt = 1;
          lg.pos = [s.liftTopPos[0], s.liftTopPos[1], s.liftTopPos[2]];
          lg.liftWeight = 1;
          if (!liftReqLeg && s.liftHoldTimer >= HOLD_MIN) {
            s.liftPhase = 'stomping';
            s.liftTimer = 0;
          }
        } else if (s.liftPhase === 'stomping') {
          const lg = legsById[s.liftLeg];
          s.liftTimer += dt;
          const u = clamp(s.liftTimer / STOMP_DUR, 0, 1);
          const slam = u * u;
          s.liftAmt = 1 - slam;
          lg.pos = lerpV(s.liftTopPos, s.stompTargetPos, slam);
          lg.liftWeight = s.liftAmt;
          if (u >= 1) {
            lg.pos = [s.stompTargetPos[0], s.stompTargetPos[1], s.stompTargetPos[2]];
            lg.groundY = lg.pos[1] - ANKLE_Y;
            lg.planted = true;
            lg.liftWeight = 0;
            s.liftAmt = 0;
            s.lifting = null;
            s.liftPhase = 'idle';
            const stomped = s.liftLeg;
            s.liftLeg = null;
            s.events.push({
              type: 'stomp',
              leg: stomped,
              p: [lg.pos[0], lg.pos[1] - ANKLE_Y, lg.pos[2]],
              power: 3
            });
          }
        }
      }

      // --- BODY POSE ---
      const avgGround = 0.25 * (
        legsById.BL.groundY + legsById.FL.groundY + legsById.BR.groundY + legsById.FR.groundY
      );
      const frontGround = 0.5 * (legsById.FL.groundY + legsById.FR.groundY);
      const backGround = 0.5 * (legsById.BL.groundY + legsById.BR.groundY);

      const liftLR = (legsById.FL.liftWeight + legsById.BL.liftWeight) -
                     (legsById.FR.liftWeight + legsById.BR.liftWeight);
      const liftFB = (legsById.FL.liftWeight + legsById.FR.liftWeight) -
                     (legsById.BL.liftWeight + legsById.BR.liftWeight);
      const tgtSway = -1.5 * Math.sin(s.walkPhase * TAU) * walkBlend;

      if (snap) {
        s.sway = tgtSway; s.swayV = 0;
        s.lagLR = liftLR; s.lagLRV = 0;
        s.lagFB = liftFB; s.lagFBV = 0;
      } else {
        [s.sway, s.swayV] = damp2(s.sway, s.swayV, tgtSway, 5.0, dt);
        [s.lagLR, s.lagLRV] = damp2(s.lagLR, s.lagLRV, liftLR, 4.0, dt);
        [s.lagFB, s.lagFBV] = damp2(s.lagFB, s.lagFBV, liftFB, 4.0, dt);
      }

      const bob = Math.cos(s.walkPhase * TAU * 2) * 0.9 * walkBlend;
      const breath = Math.sin(s.t * 1.0) * 0.35;
      const kneelDrop = 16 * s.kneel;

      // Golpe recibido: muelle con rebote que ladea y hunde el cuerpo (lo dispara T.hit)
      const fl = s.flinch;
      if (snap) fl.x = fl.v = 0; else for (let i = 0; i < 2; i++) { fl.v += (-34 * fl.x - 3.6 * fl.v) * dt * 0.5; fl.x += fl.v * dt * 0.5; }
      // Sacudida de perro mojado: el lomo gira y la cabeza y la cola llegan tarde
      const sw = s.t * TAU * 1.2;
      const shakeRoll = s.shake * (9 * DEG) * Math.sin(sw) + fl.x * fl.side * (7 * DEG);
      const shakeYaw = s.shake * (4.5 * DEG) * Math.cos(sw);

      const walkRoll = -s.lagLR * (1.8 * DEG);
      const walkPitch = s.lagFB * (1.6 * DEG);
      const terrainPitch = clamp(-(frontGround - backGround) / 58, -0.05, 0.05);
      const kneelPitch = 0.035 * s.kneel;
      const breathPitch = -Math.cos(s.t * 1.0) * 0.006;
      const walkYaw = Math.cos(s.walkPhase * TAU) * (1.6 * DEG) * walkBlend;

      const bodyYaw = baseYaw + walkYaw + shakeYaw;
      const bodyPitch = walkPitch + terrainPitch + kneelPitch + breathPitch + fl.x * (2.5 * DEG) - s.roar * (2.2 * DEG);
      const bodyRoll = walkRoll + shakeRoll;
      const bodyQuat = qMul(
        qAxis([0, 1, 0], bodyYaw),
        qMul(qAxis([1, 0, 0], bodyPitch), qAxis([0, 0, 1], bodyRoll))
      );

      const cTh = Math.cos(s.theta);
      const sTh = Math.sin(s.theta);
      let bodyY = avgGround + body.restPos[1] - 1 + bob + breath - kneelDrop;
      let bodyPos = [
        (ring + s.sway) * cTh,
        bodyY,
        (ring + s.sway) * sTh
      ];

      // Smooth overreach clamp: lower body if any leg approaches full extension
      let maxDrop = 0;
      for (let i = 0; i < legs.length; i++) {
        const lg = legs[i];
        const maxReach = 0.98 * (lg.L1 + lg.L2);
        const hipW = add(bodyPos, qRot(bodyQuat, lg.hipLocal));
        const dx = lg.pos[0] - hipW[0];
        const dz = lg.pos[2] - hipW[2];
        const dy = hipW[1] - lg.pos[1];
        const dh2 = dx * dx + dz * dz;
        const dist = Math.sqrt(dh2 + dy * dy);
        if (dy > 0 && dist > maxReach - 1.0) {
          const maxDy = Math.sqrt(Math.max(0, maxReach * maxReach - dh2));
          const req = softPlus(dy - maxDy, 0.25) - 0.125;
          if (req > maxDrop) maxDrop = req;
        }
      }
      // Suavizado: sin esto el lomo da un tirón cuando una pata llega al límite
      if (snap) { s.drop = maxDrop; s.dropV = 0; } else [s.drop, s.dropV] = damp2(s.drop, s.dropV, maxDrop, 7, dt);
      bodyPos = [bodyPos[0], bodyPos[1] - s.drop, bodyPos[2]];

      setPose(body, bodyPos, bodyQuat, snap ? 0 : dt);

      // --- LEGS (2-BONE IK) ---
      const poseDt = snap ? 0 : dt;
      for (let i = 0; i < legs.length; i++) {
        solveLegIK(legs[i], bodyQuat, baseYaw, poseDt);
      }

      // --- NECK, HEAD & JAW ---
      const neutralHeadW = toWorld(body, sub(head.restPos, body.restPos));
      let tgtLookYaw, tgtLookElev;
      if (ctrl.look) {
        const toL = dirToLocal(body, sub(ctrl.look, neutralHeadW));
        const hLen = Math.hypot(toL[0], toL[2]);
        tgtLookYaw = clamp(Math.atan2(toL[0], toL[2]), -55 * DEG, 55 * DEG);
        tgtLookElev = clamp(Math.atan2(toL[1], hLen), -35 * DEG, 35 * DEG);
      } else {
        tgtLookYaw = Math.sin(s.t * 0.42) * 0.14;
        tgtLookElev = Math.sin(s.t * 0.65 + 1.1) * 0.06;
      }

      if (snap) {
        s.lookYaw = tgtLookYaw; s.lookYawV = 0;
        s.lookElev = tgtLookElev; s.lookElevV = 0;
      } else {
        [s.lookYaw, s.lookYawV] = damp2Lim(s.lookYaw, s.lookYawV, tgtLookYaw, 2.2, 0.5, dt);
        [s.lookElev, s.lookElevV] = damp2Lim(s.lookElev, s.lookElevV, tgtLookElev, 2.2, 0.5, dt);
      }

      const roarElev = s.roar * 0.30;
      const totalElev = clamp(s.lookElev + roarElev, -35 * DEG, 45 * DEG);
      const hsYaw = s.headShake * (16 * DEG) * Math.sin(s.t * TAU * 0.9) + s.shake * (13 * DEG) * Math.sin(sw - 1.3) - fl.x * fl.side * (12 * DEG);
      const hsRoll = s.headShake * (7 * DEG) * Math.cos(s.t * TAU * 0.9) - s.shake * (9 * DEG) * Math.sin(sw - 0.9);
      // La cabeza cabecea con cada paso y compensa el balanceo del cuerpo
      const nod = Math.sin(s.walkPhase * TAU * 2 - 0.9) * (2.2 * DEG) * walkBlend + fl.x * (7 * DEG);

      const neckPos = toWorld(body, neckOff);
      const neckQuat = qMul(
        bodyQuat,
        qMul(qAxis([0, 1, 0], 0.40 * s.lookYaw + s.shake * (4 * DEG) * Math.sin(sw - 0.7)), qAxis([1, 0, 0], -0.40 * totalElev + nod))
      );
      setPose(neck, neckPos, neckQuat, poseDt);

      const headPos = toWorld(neck, headOff);
      const headQuat = qMul(
        neckQuat,
        qMul(
          qAxis([0, 1, 0], 0.60 * s.lookYaw + hsYaw),
          qMul(qAxis([1, 0, 0], -0.60 * totalElev - nod * 0.7), qAxis([0, 0, 1], hsRoll))
        )
      );
      setPose(head, headPos, headQuat, poseDt);

      const jawPos = toWorld(head, jawOff);
      const jawQuat = qMul(headQuat, qAxis([1, 0, 0], s.roar * (0.55 + 0.035 * Math.sin(s.t * 31)) + (1 - s.roar) * (0.045 + 0.035 * Math.sin(s.t * 1.0))));
      setPose(jaw, jawPos, jawQuat, poseDt);

      // --- TAIL (yaw lag + sway + ground clearance 0..6 for tip) ---
      const tailOmegas = [3.4, 2.5, 1.9];
      const tailSways = [
        Math.sin(s.t * 0.9 - 0.5) * 0.06 + s.shake * 0.10 * Math.sin(sw - 0.8),
        Math.sin(s.t * 0.9 - 1.3) * 0.10 + s.shake * 0.17 * Math.sin(sw - 1.7),
        Math.sin(s.t * 0.9 - 2.1) * 0.15 + s.shake * 0.24 * Math.sin(sw - 2.6)
      ];
      for (let i = 0; i < 3; i++) {
        const refYaw = i === 0 ? bodyYaw : s.tailYaw[i - 1];
        if (snap) {
          s.tailYaw[i] = refYaw;
          s.tailYawV[i] = 0;
        } else {
          const [ny, nv] = damp2(s.tailYaw[i], s.tailYawV[i], refYaw, tailOmegas[i], dt);
          s.tailYaw[i] = ny;
          s.tailYawV[i] = nv;
        }
      }

      // Estimate unpitched tip height to compute smooth ground-keeping pitch
      const t0Pos = toWorld(body, tail0Off);
      const qT0Flat = qAxis([0, 1, 0], s.tailYaw[0] + tailSways[0]);
      const t1Flat = add(t0Pos, qRot(qT0Flat, tail1Off));
      const qT1Flat = qAxis([0, 1, 0], s.tailYaw[1] + tailSways[1]);
      const t2Flat = add(t1Flat, qRot(qT1Flat, tail2Off));
      const qT2Flat = qAxis([0, 1, 0], s.tailYaw[2] + tailSways[2]);
      const tipFlat = add(t2Flat, qRot(qT2Flat, tailTipLocal));

      const tipGround = height(tipFlat[0], tipFlat[2]);
      // Tip sphere radius is 3.5; target bottom at tipGround + 2.5 -> center at tipGround + 6.0
      const desiredTipY = tipGround + 6.0;
      const errY = desiredTipY - tipFlat[1];
      // Cumulative lever arm for 3 segments pitching by p, 2p, 3p is ~150 units
      const tgtTailPitch = clamp(errY / 150, -0.25, 0.38);

      if (snap) {
        s.tailPitch = tgtTailPitch;
        s.tailPitchV = 0;
      } else {
        [s.tailPitch, s.tailPitchV] = damp2(s.tailPitch, s.tailPitchV, tgtTailPitch, 5.0, dt);
      }

      const tp = s.tailPitch;
      const qT0 = qMul(qAxis([0, 1, 0], s.tailYaw[0] + tailSways[0]), qAxis([1, 0, 0], tp));
      setPose(tails[0], t0Pos, qT0, poseDt);

      const t1Pos = toWorld(tails[0], tail1Off);
      const qT1 = qMul(qAxis([0, 1, 0], s.tailYaw[1] + tailSways[1]), qAxis([1, 0, 0], tp * 2));
      setPose(tails[1], t1Pos, qT1, poseDt);

      const t2Pos = toWorld(tails[1], tail2Off);
      const qT2 = qMul(qAxis([0, 1, 0], s.tailYaw[2] + tailSways[2]), qAxis([1, 0, 0], tp * 3));
      setPose(tails[2], t2Pos, qT2, poseDt);

      s._inited = true;
    }

    function restOf(piece, localPoint) {
      const pc = typeof piece === 'string' ? byName[piece] : piece;
      return add(pc.restPos, localPoint);
    }

    function restToWorld(pieceName, restPoint) {
      const pc = typeof pieceName === 'string' ? byName[pieceName] : pieceName;
      return toWorld(pc, sub(restPoint, pc.restPos));
    }

    // Initial snap pose (dt = 0)
    update(0);

    // Impacto en el punto p del mundo: se ladea hacia el otro lado
    function hit(p, k = 1) { const l = dirToLocal(body, sub(p, body.pos)); s.flinch.side = l[0] > 0 ? 1 : -1; s.flinch.v += 5.5 * k; }

    return { hit, pieces, byName, s, ctrl, update, restToWorld, restOf, nodes };
  }

  globalThis.createTitan = createTitan;
  createTitan.util = { projectSurface, damp2, damp2Lim };
  if (typeof module !== 'undefined') module.exports = { createTitan };
})();
