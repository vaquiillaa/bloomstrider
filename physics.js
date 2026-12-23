(() => {
  'use strict';

  // --- Math helpers ---
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
  const len = (a) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
  const norm = (a) => {
    const l = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
    return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
  };
  const lerpV = (a, b, t) => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t
  ];
  const mixN = (a, b, t) => a + (b - a) * t;
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  // --- Quaternions [x, y, z, w] ---
  const qNorm = (q) => {
    const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
    return l > 1e-9 ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1];
  };
  const qMul = (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
  ];
  const qAxis = (axis, angle) => {
    const n = norm(axis);
    if (n[0] === 0 && n[1] === 0 && n[2] === 0) return [0, 0, 0, 1];
    const h = angle * 0.5, s = Math.sin(h);
    return [n[0] * s, n[1] * s, n[2] * s, Math.cos(h)];
  };
  const qRot = (q, v) => {
    const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
    const vx = v[0], vy = v[1], vz = v[2];
    const tx = 2 * (qy * vz - qz * vy);
    const ty = 2 * (qz * vx - qx * vz);
    const tz = 2 * (qx * vy - qy * vx);
    return [
      vx + qw * tx + (qy * tz - qz * ty),
      vy + qw * ty + (qz * tx - qx * tz),
      vz + qw * tz + (qx * ty - qy * tx)
    ];
  };
  const qInv = (q) => {
    const l2 = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
    if (l2 < 1e-12) return [0, 0, 0, 1];
    const inv = 1 / l2;
    return [-q[0] * inv, -q[1] * inv, -q[2] * inv, q[3] * inv];
  };
  const qSlerp = (a, b, t) => {
    let bx = b[0], by = b[1], bz = b[2], bw = b[3];
    let d = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
    if (d < 0) { d = -d; bx = -bx; by = -by; bz = -bz; bw = -bw; }
    if (d > 0.9995) {
      return qNorm([
        a[0] + (bx - a[0]) * t,
        a[1] + (by - a[1]) * t,
        a[2] + (bz - a[2]) * t,
        a[3] + (bw - a[3]) * t
      ]);
    }
    const th = Math.acos(clamp(d, -1, 1));
    const invS = 1 / Math.sin(th);
    const w0 = Math.sin((1 - t) * th) * invS;
    const w1 = Math.sin(t * th) * invS;
    return [
      a[0] * w0 + bx * w1,
      a[1] * w0 + by * w1,
      a[2] * w0 + bz * w1,
      a[3] * w0 + bw * w1
    ];
  };
  const qFromTo = (a, b) => {
    const u = norm(a), v = norm(b);
    if (dot(u, u) < 0.5 || dot(v, v) < 0.5) return [0, 0, 0, 1];
    const d = dot(u, v);
    if (d > 1 - 1e-14) return [0, 0, 0, 1]; // un umbral mayor da un salto visible en las patas
    if (d < -0.999999) {
      const ax = norm(Math.abs(u[0]) < 0.9 ? cross([1, 0, 0], u) : cross([0, 1, 0], u));
      return [ax[0], ax[1], ax[2], 0];
    }
    const c = cross(u, v);
    return qNorm([c[0], c[1], c[2], 1 + d]);
  };

  // --- Value noise 0..1 (256 permutation table, no Math.sin) ---
  const PERM = new Uint8Array(512);
  {
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    let s = 1337;
    for (let i = 255; i > 0; i--) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      const j = s % (i + 1);
      const t = p[i]; p[i] = p[j]; p[j] = t;
    }
    for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
  }

  function noise3(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const fx = x - xi, fy = y - yi, fz = z - zi;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const X = xi & 255, Y = yi & 255, Z = zi & 255;
    const a0 = PERM[X] + Y, a1 = PERM[X + 1] + Y;
    const aa = PERM[a0] + Z, ab = PERM[a0 + 1] + Z;
    const ba = PERM[a1] + Z, bb = PERM[a1 + 1] + Z;
    const n000 = PERM[aa],     n100 = PERM[ba];
    const n010 = PERM[ab],     n110 = PERM[bb];
    const n001 = PERM[aa + 1], n101 = PERM[ba + 1];
    const n011 = PERM[ab + 1], n111 = PERM[bb + 1];
    const x00 = n000 + (n100 - n000) * u;
    const x10 = n010 + (n110 - n010) * u;
    const x01 = n001 + (n101 - n001) * u;
    const x11 = n011 + (n111 - n011) * u;
    const y0 = x00 + (x10 - x00) * v;
    const y1 = x01 + (x11 - x01) * v;
    return (y0 + (y1 - y0) * w) * (1 / 255);
  }

  // --- Pieces & SDF ---
  function compilePrim(pr) {
    const k = pr.k === undefined ? 1.5 : pr.k;
    const iq = pr.q ? qInv(qNorm(pr.q)) : null;
    if (pr.t === 'ell') {
      const c = pr.c || [0, 0, 0];
      const rx = Math.max(1e-6, pr.r[0]);
      const ry = Math.max(1e-6, pr.r[1]);
      const rz = Math.max(1e-6, pr.r[2]);
      return {
        t: 0, k, iq,
        cx: c[0], cy: c[1], cz: c[2],
        irx: 1 / rx, iry: 1 / ry, irz: 1 / rz,
        minR: Math.min(rx, ry, rz),
        bcx: c[0], bcy: c[1], bcz: c[2],
        br: Math.max(rx, ry, rz)
      };
    }
    if (pr.t === 'cap') {
      const a = pr.a, b = pr.b;
      const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
      const ba2 = bax * bax + bay * bay + baz * baz;
      const ra = pr.ra, rb = pr.rb;
      return {
        t: 1, k, iq: null,
        ax: a[0], ay: a[1], az: a[2],
        bax, bay, baz,
        invBa2: ba2 > 1e-12 ? 1 / ba2 : 0,
        ra, dr: rb - ra,
        bcx: (a[0] + b[0]) * 0.5,
        bcy: (a[1] + b[1]) * 0.5,
        bcz: (a[2] + b[2]) * 0.5,
        br: Math.sqrt(ba2) * 0.5 + Math.max(ra, rb)
      };
    }
    // 'box'
    const c = pr.c || [0, 0, 0];
    const hx = pr.h[0], hy = pr.h[1], hz = pr.h[2];
    const r = clamp(pr.r || 0, 0, Math.min(hx, hy, hz));
    return {
      t: 2, k, iq,
      cx: c[0], cy: c[1], cz: c[2],
      bx: hx - r, by: hy - r, bz: hz - r, r,
      bcx: c[0], bcy: c[1], bcz: c[2],
      br: Math.sqrt(hx * hx + hy * hy + hz * hz)
    };
  }

  function makePiece(opts) {
    const {
      name = '',
      prims = [],
      amp = 0,
      freq = 0.1,
      climb = true,
      hook = true,
      isGround = false,
      sdf = null,
      pos = [0, 0, 0],
      quat = [0, 0, 0, 1]
    } = opts || {};

    const uPrims = [], sPrims = [];
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let sumK = 0;

    for (let i = 0; i < prims.length; i++) {
      const pr = prims[i];
      const cp = compilePrim(pr);
      if (pr.sub) {
        sPrims.push(cp);
      } else {
        if (uPrims.length > 0 && cp.k > 0) sumK += cp.k;
        uPrims.push(cp);
        if (cp.bcx - cp.br < minX) minX = cp.bcx - cp.br;
        if (cp.bcy - cp.br < minY) minY = cp.bcy - cp.br;
        if (cp.bcz - cp.br < minZ) minZ = cp.bcz - cp.br;
        if (cp.bcx + cp.br > maxX) maxX = cp.bcx + cp.br;
        if (cp.bcy + cp.br > maxY) maxY = cp.bcy + cp.br;
        if (cp.bcz + cp.br > maxZ) maxZ = cp.bcz + cp.br;
      }
    }

    let bc = [0, 0, 0];
    let br = isGround || (sdf && uPrims.length === 0) ? 1e9 : 0;
    if (!isGround && uPrims.length > 0) {
      bc = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
      let rMax = 0;
      for (let i = 0; i < uPrims.length; i++) {
        const cp = uPrims[i];
        const dx = cp.bcx - bc[0], dy = cp.bcy - bc[1], dz = cp.bcz - bc[2];
        const r = Math.sqrt(dx * dx + dy * dy + dz * dz) + cp.br;
        if (r > rMax) rMax = r;
      }
      br = rMax + sumK * 0.25 + Math.abs(amp) + 0.5;
    }

    const q = qNorm(quat);
    const p = [pos[0], pos[1], pos[2]];
    return {
      name, prims, amp, freq, climb, hook, isGround, sdf,
      pos: p,
      quat: q,
      prevPos: [p[0], p[1], p[2]],
      prevQuat: [q[0], q[1], q[2], q[3]],
      vel: [0, 0, 0],
      ang: [0, 0, 0],
      bc, br,
      _uPrims: uPrims,
      _sPrims: sPrims
    };
  }

  function evalPrim(cp, x, y, z) {
    if (cp.t === 1) {
      const pax = x - cp.ax, pay = y - cp.ay, paz = z - cp.az;
      let h = (pax * cp.bax + pay * cp.bay + paz * cp.baz) * cp.invBa2;
      h = h < 0 ? 0 : h > 1 ? 1 : h;
      const dx = pax - cp.bax * h, dy = pay - cp.bay * h, dz = paz - cp.baz * h;
      return Math.sqrt(dx * dx + dy * dy + dz * dz) - (cp.ra + cp.dr * h);
    }
    let px = x - cp.cx, py = y - cp.cy, pz = z - cp.cz;
    const iq = cp.iq;
    if (iq) {
      const qx = iq[0], qy = iq[1], qz = iq[2], qw = iq[3];
      const tx = 2 * (qy * pz - qz * py);
      const ty = 2 * (qz * px - qx * pz);
      const tz = 2 * (qx * py - qy * px);
      const nx = px + qw * tx + (qy * tz - qz * ty);
      const ny = py + qw * ty + (qz * tx - qx * tz);
      const nz = pz + qw * tz + (qx * ty - qy * tx);
      px = nx; py = ny; pz = nz;
    }
    if (cp.t === 0) {
      const ex = px * cp.irx, ey = py * cp.iry, ez = pz * cp.irz;
      const k0 = Math.sqrt(ex * ex + ey * ey + ez * ez);
      const fx = ex * cp.irx, fy = ey * cp.iry, fz = ez * cp.irz;
      const k1 = Math.sqrt(fx * fx + fy * fy + fz * fz);
      return k1 < 1e-9 ? -cp.minR : (k0 * (k0 - 1)) / k1;
    }
    const qx = (px < 0 ? -px : px) - cp.bx;
    const qy = (py < 0 ? -py : py) - cp.by;
    const qz = (pz < 0 ? -pz : pz) - cp.bz;
    const ox = qx > 0 ? qx : 0, oy = qy > 0 ? qy : 0, oz = qz > 0 ? qz : 0;
    const m = qx > qy ? (qx > qz ? qx : qz) : (qy > qz ? qy : qz);
    return Math.sqrt(ox * ox + oy * oy + oz * oz) + (m < 0 ? m : 0) - cp.r;
  }

  function smin(a, b, k) {
    if (k <= 0) return a < b ? a : b;
    const h = k - Math.abs(a - b);
    return h <= 0 ? (a < b ? a : b) : (a < b ? a : b) - (h * h) / (4 * k);
  }

  function sdfLocal(piece, x, y, z) {
    if (piece.sdf) return piece.sdf(x, y, z);
    const u = piece._uPrims;
    const nu = u.length;
    if (nu === 0) return 1e6;
    let d = evalPrim(u[0], x, y, z);
    for (let i = 1; i < nu; i++) {
      const cp = u[i];
      d = smin(d, evalPrim(cp, x, y, z), cp.k);
    }
    const s = piece._sPrims;
    for (let i = 0; i < s.length; i++) {
      const cp = s[i];
      d = -smin(-d, evalPrim(cp, x, y, z), cp.k);
    }
    if (piece.amp !== 0) {
      const f = piece.freq;
      d += piece.amp * (noise3(x * f, y * f, z * f) - 0.5) * 2;
    }
    return d;
  }

  function gradLocal(piece, p, eps = 0.35) {
    const x = p[0], y = p[1], z = p[2];
    const gx = sdfLocal(piece, x + eps, y, z) - sdfLocal(piece, x - eps, y, z);
    const gy = sdfLocal(piece, x, y + eps, z) - sdfLocal(piece, x, y - eps, z);
    const gz = sdfLocal(piece, x, y, z + eps) - sdfLocal(piece, x, y, z - eps);
    const l = Math.sqrt(gx * gx + gy * gy + gz * gz);
    return l > 1e-9 ? [gx / l, gy / l, gz / l] : [0, 1, 0];
  }

  function setPose(piece, pos, quat, dt) {
    piece.prevPos = [piece.pos[0], piece.pos[1], piece.pos[2]];
    piece.prevQuat = [piece.quat[0], piece.quat[1], piece.quat[2], piece.quat[3]];
    piece.pos = [pos[0], pos[1], pos[2]];
    piece.quat = qNorm(quat);
    if (dt > 0) {
      const invDt = 1 / dt;
      piece.vel = [
        (piece.pos[0] - piece.prevPos[0]) * invDt,
        (piece.pos[1] - piece.prevPos[1]) * invDt,
        (piece.pos[2] - piece.prevPos[2]) * invDt
      ];
      let dq = qMul(piece.quat, qInv(piece.prevQuat));
      if (dq[3] < 0) dq = [-dq[0], -dq[1], -dq[2], -dq[3]];
      const s = Math.sqrt(dq[0] * dq[0] + dq[1] * dq[1] + dq[2] * dq[2]);
      if (s > 1e-9) {
        const a = (2 * Math.atan2(s, dq[3]) * invDt) / s;
        piece.ang = [dq[0] * a, dq[1] * a, dq[2] * a];
      } else {
        piece.ang = [0, 0, 0];
      }
    } else {
      piece.vel = [0, 0, 0];
      piece.ang = [0, 0, 0];
    }
  }

  const toWorld = (piece, lp) => add(piece.pos, qRot(piece.quat, lp));
  const toLocal = (piece, wp) => qRot(qInv(piece.quat), sub(wp, piece.pos));
  const dirToWorld = (piece, ld) => qRot(piece.quat, ld);
  const dirToLocal = (piece, wd) => qRot(qInv(piece.quat), wd);
  const pointVel = (piece, wp) => add(piece.vel, cross(piece.ang, sub(wp, piece.pos)));

  function dist(piece, wp) {
    const dx = wp[0] - piece.pos[0];
    const dy = wp[1] - piece.pos[1];
    const dz = wp[2] - piece.pos[2];
    const q = piece.quat;
    const qx = -q[0], qy = -q[1], qz = -q[2], qw = q[3];
    const tx = 2 * (qy * dz - qz * dy);
    const ty = 2 * (qz * dx - qx * dz);
    const tz = 2 * (qx * dy - qy * dx);
    const lx = dx + qw * tx + (qy * tz - qz * ty);
    const ly = dy + qw * ty + (qz * tx - qx * tz);
    const lz = dz + qw * tz + (qx * ty - qy * tx);
    if (!piece.isGround && piece.br < 1e8) {
      const cx = lx - piece.bc[0], cy = ly - piece.bc[1], cz = lz - piece.bc[2];
      const cd = Math.sqrt(cx * cx + cy * cy + cz * cz);
      if (cd > piece.br + 8) return cd - piece.br;
    }
    return sdfLocal(piece, lx, ly, lz);
  }

  function nearest(pieces, wp) {
    let best = null, bestD = Infinity;
    for (let i = 0; i < pieces.length; i++) {
      const pc = pieces[i];
      const d = dist(pc, wp);
      if (d < bestD) { bestD = d; best = pc; }
    }
    return { piece: best, d: bestD };
  }

  const normalAt = (piece, wp) => dirToWorld(piece, gradLocal(piece, toLocal(piece, wp)));

  function raycast(pieces, origin, dir, maxDist) {
    const d = norm(dir);
    if (d[0] === 0 && d[1] === 0 && d[2] === 0) return null;
    const cand = [];
    for (let i = 0; i < pieces.length; i++) {
      const pc = pieces[i];
      if (pc.isGround || pc.br >= 1e8) {
        cand.push(pc);
        continue;
      }
      const wc = toWorld(pc, pc.bc);
      const ocx = wc[0] - origin[0], ocy = wc[1] - origin[1], ocz = wc[2] - origin[2];
      const proj = clamp(ocx * d[0] + ocy * d[1] + ocz * d[2], 0, maxDist);
      const rx = ocx - d[0] * proj, ry = ocy - d[1] * proj, rz = ocz - d[2] * proj;
      const rr = pc.br + 0.5;
      if (rx * rx + ry * ry + rz * rz <= rr * rr) cand.push(pc);
    }
    if (cand.length === 0) return null;

    let t = 0;
    const p = [0, 0, 0];
    for (let stepIdx = 0; stepIdx < 90 && t <= maxDist; stepIdx++) {
      p[0] = origin[0] + d[0] * t;
      p[1] = origin[1] + d[1] * t;
      p[2] = origin[2] + d[2] * t;
      let best = null, bestD = Infinity;
      for (let i = 0; i < cand.length; i++) {
        const dd = dist(cand[i], p);
        if (dd < bestD) { bestD = dd; best = cand[i]; }
      }
      if (bestD < 0.06) return { piece: best, p: [p[0], p[1], p[2]], t };
      t += bestD * 0.85 > 0.05 ? bestD * 0.85 : 0.05;
    }
    return null;
  }

  const HOOK_RINGS = [[3, 6], [6.5, 8], [11, 10], [16, 10]];
  const HOOK_WIDE = [[8, 8], [16, 10], [26, 12], [38, 12]]; // sin ratón: busca más lejos del centro y prefiere lo alto

  function findHook(pieces, camPos, camDir, playerPos, range, wide = false) {
    const rings = wide ? HOOK_WIDE : HOOK_RINGS;
    const fwd = norm(camDir);
    if (fwd[0] === 0 && fwd[1] === 0 && fwd[2] === 0) return null;
    const ref = Math.abs(fwd[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0];
    const right = norm(cross(fwd, ref));
    const upB = cross(right, fwd);
    const maxDist = range + len(sub(camPos, playerPos));

    let best = null, bestCost = Infinity;
    const tryRay = (rayDir, deg) => {
      const hit = raycast(pieces, camPos, rayDir, maxDist);
      if (!hit || !hit.piece.hook || hit.piece.isGround) return;
      const dp = len(sub(hit.p, playerPos));
      if (dp < 5 || dp > range) return;
      const up = hit.p[1] - playerPos[1];
      if (wide && up < 1) return;
      const cost = wide ? deg * 0.5 + Math.max(0, 16 - up) * 1.6 : deg + (up < 2 ? 8 : 0);
      if (cost < bestCost) {
        bestCost = cost;
        best = { piece: hit.piece, la: toLocal(hit.piece, hit.p), p: hit.p, t: hit.t };
      }
    };

    tryRay(fwd, 0);
    if (best && bestCost <= 0) return best;

    for (let r = 0; r < rings.length; r++) {
      const deg = rings[r][0], cnt = rings[r][1];
      const rad = deg * (Math.PI / 180);
      const ca = Math.cos(rad), sa = Math.sin(rad);
      for (let i = 0; i < cnt; i++) {
        const phi = (i / cnt) * Math.PI * 2;
        const cp = Math.cos(phi), sp = Math.sin(phi);
        const rx = right[0] * cp + upB[0] * sp;
        const ry = right[1] * cp + upB[1] * sp;
        const rz = right[2] * cp + upB[2] * sp;
        tryRay([fwd[0] * ca + rx * sa, fwd[1] * ca + ry * sa, fwd[2] * ca + rz * sa], deg);
      }
      if (best && bestCost <= (wide ? deg * 0.5 : deg)) break;
    }
    return best;
  }

  // --- Tuning ---
  const TUNE = {
    R: 0.9,
    g: 28,
    run: 14,
    climb: 9,
    accel: 75,
    airAccel: 26,
    airMax: 16,
    jump: 15,
    range: 85,
    pump: 20,
    pumpMax: 40,
    reel: 30,
    launch: 15,
    launchUp: 10,
    perfect: 7,
    maxV: 62,
    launchMax: 46, // ningún salto de cuerda sale más rápido: se puede apuntar y frenar
    airEase: 38, // por encima, el aire frena
    carry: 16, // lo más que te contagia una pieza que se mueve
    stick: 1.3,
    grapplePull: 9
  };

  // --- Player ---
  function makePlayer(p) {
    const pos = [p[0], p[1], p[2]];
    return {
      p: pos,
      v: [0, 0, 0],
      on: null,
      lp: [0, 0, 0],
      n: [0, 1, 0],
      rope: null,
      coyote: 0,
      jumpBuf: 0,
      belly: false,
      ropeT: 0,
      steep: false,
      airT: 0,
      events: [],
      gripping: false,
      noStick: 0,
      hookWas: false,
      _lastGoodP: [pos[0], pos[1], pos[2]]
    };
  }

  function fling(P, vel) {
    P.on = null;
    P.rope = null;
    P.coyote = 0;
    P.gripping = false;
    P.v = [vel[0], vel[1], vel[2]];
    P.noStick = 0.35;
  }

  function clampVel(v) {
    const s = len(v);
    if (s > TUNE.maxV) {
      const f = TUNE.maxV / s;
      v[0] *= f; v[1] *= f; v[2] *= f;
    }
  }

  const capLen = (v, m) => { const l = len(v); return l > m ? scale(v, m / l) : v; };
  const carried = (piece, p) => capLen(pointVel(piece, p), TUNE.carry); // velocidad del titán al separarte de él, sin latigazos

  // Al final de cada paso nadie queda dentro de nada. Si una pata te aplasta contra el suelo, sales por el lado.
  function unstick(P, pieces, dt, from, v0) {
    const room = 45 * dt;
    let moved = false;
    for (let it = 0; it < 8; it++) {
      let worst = null, wd = TUNE.R - 0.04, floor = false;
      for (const pc of pieces) { const d = dist(pc, P.p); if (d < wd) { wd = d; worst = pc; } if (pc.isGround && d < TUNE.R + 0.3) floor = true; }
      if (!worst) break;
      let n = normalAt(worst, P.p);
      if (floor && !worst.isGround && n[1] < 0.1) {
        const c = toWorld(worst, worst.bc), h = norm([P.p[0] - c[0], 0, P.p[2] - c[2]]); // siempre hacia fuera desde el centro: el relieve de la planta no manda
        n = h[0] === 0 && h[2] === 0 ? [1, 0, 0] : h;
      }
      P.p = add(P.p, scale(n, TUNE.R - wd)); moved = true;
    }
    // Sale deslizándose, no de golpe: nunca se mueve en un paso mucho más de lo que pide su velocidad
    const base = from.piece ? toWorld(from.piece, from.lp) : from.p, dv = sub(P.p, base), l = len(dv), most = Math.max(v0, len(P.v)) * dt + room;
    if (l > most) { P.p = add(base, scale(dv, most / l)); moved = true; }
    if (!moved) return;
    if (P.on) P.lp = toLocal(P.on, P.p);
  }

  function finiteV(v) {
    return Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]);
  }

  function sanitize(P) {
    const ropeBad = P.rope && (!Number.isFinite(P.rope.len) || !Number.isFinite(P.rope.t));
    if (!finiteV(P.p) || !finiteV(P.v) || !finiteV(P.lp) || !finiteV(P.n) || ropeBad) {
      const lg = P._lastGoodP || [0, 2, 0];
      P.p = [lg[0], lg[1], lg[2]];
      P.v = [0, 0, 0];
      P.lp = [0, 0, 0];
      P.n = [0, 1, 0];
      P.on = null;
      P.rope = null;
      P.steep = false;
      P.gripping = false;
    } else {
      P._lastGoodP = [P.p[0], P.p[1], P.p[2]];
    }
  }

  function launch(P) {
    const spd = len(P.v), perfect = P.v[1] > 2 && spd > 22, top = Math.max(TUNE.launchMax, Math.min(spd, TUNE.launchMax * 1.1));
    P.v = add(P.v, scale(norm(P.v), TUNE.launch + (perfect ? TUNE.perfect : 0)));
    P.v[1] += TUNE.launchUp;
    P.v = capLen(P.v, top);
    P.rope = null; P.ropeT = 0; P.jumpBuf = 0; P.coyote = 0;
    P.events.push({ type: 'launch', perfect, speed: len(P.v) });
  }

  function step(P, input, dt, pieces, groundHeight) {
    if (!(dt > 0)) return;
    if (finiteV(P.p)) P._lastGoodP = [P.p[0], P.p[1], P.p[2]];
    const from = { piece: P.on, lp: P.lp, p: P.p }, v0 = len(P.v);

    const rawWish = (input && input.wish) || [0, 0, 0];
    let wx = rawWish[0] || 0, wz = rawWish[2] || 0;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }
    const wish = [wx, 0, wz];
    const hook = !!(input && input.hook);
    const target = (input && input.target) || null;
    const grip = !!(input && input.grip);
    const jump = !!(input && input.jump);

    if (P.noStick > 0) P.noStick = Math.max(0, P.noStick - dt);
    if (jump) P.jumpBuf = 0.15;
    else if (P.jumpBuf > 0) P.jumpBuf = Math.max(0, P.jumpBuf - dt);
    P.gripping = false;
    if (P.ropeT > 0) P.ropeT -= dt;

    // Hook press/release edges
    const hookEdge = hook && !P.hookWas;
    P.hookWas = hook;
    // Si aún no hay dónde engancharse, el botón mantenido sigue buscando un instante
    if (hookEdge) P.hookBuf = 0.35;
    if (hook && P.hookBuf > 0 && !P.rope) {
      if (target && target.piece) {
        P.hookBuf = 0;
        if (P.on) P.p = toWorld(P.on, P.lp);
        const A = toWorld(target.piece, target.la);
        const toA = sub(A, P.p);
        const dA = len(toA);
        const dirA = dA > 1e-6 ? scale(toA, 1 / dA) : [0, 1, 0];
        P.rope = {
          piece: target.piece,
          la: [target.la[0], target.la[1], target.la[2]],
          len: Math.max(2.5, dA),
          t: 0
        };
        if (P.on) {
          P.v = add(P.v, carried(P.on, P.p));
          P.on = null;
          P.coyote = 0;
          P.v[1] = Math.max(P.v[1], 0) + 7;
        }
        P.v = add(P.v, scale(dirA, TUNE.grapplePull));
        P.events.push({ type: 'attach', piece: target.piece, p: A });
      } else if ((P.hookBuf -= dt) <= 0) {
        P.events.push({ type: 'hookfail' });
      }
    } else if (!hook && P.hookBuf > 0) {
      P.hookBuf = 0;
      P.events.push({ type: 'hookfail' });
    } else if (!hook && P.rope) {
      // Soltar con velocidad ya es el salto largo: no hace falta otro botón
      if (!P.reeling && P.rope.t > 0.2 && len(P.v) > 13) launch(P);
      else {
        P.rope = null;
        P.v[1] += 4;
        P.ropeT = 0.18;
        P.events.push({ type: 'release' });
      }
    }

    if (P.on) {
      // --- STANDING ---
      P.p = toWorld(P.on, P.lp);
      const n = normalAt(P.on, P.p);
      P.n = n;
      let s = 1 - smoothstep(0.45, 0.7, n[1]);
      P.steep = s > 0.5;
      P.coyote = 0.12;
      P.airT = 0;

      let targetV;
      if (grip) {
        P.gripping = true;
        targetV = [0, 0, 0];
      } else {
        let walkV = [0, 0, 0];
        const wLen = Math.hypot(wx, wz);
        if (wLen > 1e-6) {
          const wt = sub(wish, scale(n, dot(wish, n)));
          const wtLen = len(wt);
          if (wtLen > 1e-6) walkV = scale(wt, (wLen * TUNE.run) / wtLen);
        }
        const nh = norm([n[0], 0, n[2]]);
        const into = -dot(wish, nh);
        const upT = norm(sub([0, 1, 0], scale(n, n[1])));
        const lateral = add(wish, scale(nh, into));
        // Bajo la barriga, avanzar hacia fuera te lleva por la curva hasta el costado y arriba (antes te devolvía al centro)
        if (P.on.name !== 'body') P.belly = false;
        else if (n[1] < -0.5) P.belly = true;
        else if (n[1] > 0.45 || (n[1] > -0.1 && into > 0.2)) P.belly = false;
        const climbV = P.belly && n[1] < -0.3 ? scale(walkV, TUNE.climb / TUNE.run) : scale(add(scale(upT, P.belly ? Math.abs(into) : into), lateral), TUNE.climb);
        targetV = lerpV(walkV, climbV, s);
      }

      const dv = sub(targetV, P.v);
      const dvLen = len(dv);
      const maxDv = TUNE.accel * dt;
      P.v = dvLen <= maxDv ? targetV : add(P.v, scale(dv, maxDv / dvLen));
      P.v = sub(P.v, scale(n, dot(P.v, n)));
      P.p = add(P.p, scale(P.v, dt));

      // Resolve surface (3 iterations with hysteresis)
      for (let it = 0; it < 3; it++) {
        let best = null, bestScore = Infinity, bestD = Infinity;
        for (let i = 0; i < pieces.length; i++) {
          const pc = pieces[i];
          const d = dist(pc, P.p);
          const sc = pc === P.on ? d - 0.2 : d;
          if (sc < bestScore && !(P.on.isGround && pc !== P.on && d < TUNE.R + 0.5 && normalAt(pc, P.p)[1] < -0.2)) // desde el suelo no se pasa a la planta de una pata que baja
          { bestScore = sc; best = pc; bestD = d; }
        }
        if (!best || (it === 0 && bestD - TUNE.R > TUNE.stick)) {
          P.v = add(P.v, carried(P.on, P.p));
          P.on = null;
          break;
        }
        if (best !== P.on) {
          P.v = add(P.v, sub(pointVel(P.on, P.p), pointVel(best, P.p)));
          P.on = best;
        }
        const gn = normalAt(P.on, P.p);
        P.p = add(P.p, scale(gn, TUNE.R - bestD));
        for (let i = 0; i < pieces.length; i++) {
          const pc = pieces[i];
          if (pc === P.on) continue;
          const od = dist(pc, P.p);
          if (od < TUNE.R) {
            const onorm = normalAt(pc, P.p);
            P.p = add(P.p, scale(onorm, TUNE.R - od));
            // Rincón entre dos piezas: si empuja contra la otra, pasa a trepar por ella en vez de atascarse
            const rel = sub(add(P.v, pointVel(P.on, P.p)), pointVel(pc, P.p));
            if (it === 0 && !(P.on.isGround && onorm[1] < -0.2) && dot(rel, onorm) < -0.4 * len(rel) && len(rel) > 1) { P.v = rel; P.on = pc; break; }
          }
        }
      }

      if (P.on) {
        P.n = normalAt(P.on, P.p);
        s = 1 - smoothstep(0.45, 0.7, P.n[1]);
        P.steep = s > 0.5;
        P.lp = toLocal(P.on, P.p);
        P.v = sub(P.v, scale(P.n, dot(P.v, P.n)));

        if (!P.on.climb && P.steep) {
          P.v = add(P.v, carried(P.on, P.p));
          P.on = null;
        } else if (P.jumpBuf > 0) {
          const pv = carried(P.on, P.p);
          const upPart = TUNE.jump * (1 - 0.35 * s);
          const nPart = TUNE.jump * 0.55 * s;
          P.v = [
            P.v[0] + pv[0] + P.n[0] * nPart,
            P.v[1] + pv[1] + upPart + P.n[1] * nPart,
            P.v[2] + pv[2] + P.n[2] * nPart
          ];
          P.on = null;
          P.coyote = 0;
          P.jumpBuf = 0;
          P.noStick = 0.15;
          P.events.push({ type: 'jump' });
        }
      }
    } else {
      // --- AIRBORNE ---
      if (P.coyote > 0) P.coyote = Math.max(0, P.coyote - dt);

      // Launch while roped
      if ((P.rope || P.ropeT > 0) && jump) {
        launch(P);
      } else if (!P.rope && P.coyote > 0 && P.jumpBuf > 0) {
        P.v[1] = Math.max(P.v[1], 0) + TUNE.jump;
        P.coyote = 0;
        P.jumpBuf = 0;
        P.noStick = 0.15;
        P.events.push({ type: 'jump' });
      }

      // Substep so player moves <= 0.6 units per collision check
      const estSpd = len(P.v) + TUNE.g * dt + (P.rope ? 30 : 0);
      const nSub = Math.min(24, Math.max(1, Math.ceil((estSpd * dt) / 0.55)));
      const sdt = dt / nSub;

      for (let subI = 0; subI < nSub; subI++) {
        if (P.on) break;
        const grav = P.rope && P.v[1] < 0 ? TUNE.g * 1.2 : TUNE.g;
        P.v[1] -= grav * sdt;

        if (dot(P.v, wish) < TUNE.airMax) {
          P.v[0] += wish[0] * TUNE.airAccel * sdt;
          P.v[2] += wish[2] * TUNE.airAccel * sdt;
        }

        const fast = len(P.v);
        if (!P.rope && fast > TUNE.airEase) P.v = scale(P.v, 1 - (1 - TUNE.airEase / fast) * Math.min(1, 1.6 * sdt));

        if (P.rope) {
          const A = toWorld(P.rope.piece, P.rope.la);
          const Av = carried(P.rope.piece, A);
          let dir = norm(sub(A, P.p));
          P.rope.t += sdt;

          P.reeling = grip;
          if (grip) P.rope.len -= TUNE.reel * sdt;
          else if (P.rope.t < 0.3) P.rope.len -= 14 * sdt;

          if (groundHeight) {
            const gh = groundHeight(P.p[0], P.p[2]);
            const excess = (gh + 3.5) - (A[1] - P.rope.len);
            if (excess > 0 && A[1] - 6 > gh) {
              P.rope.len -= Math.min(18 * sdt, excess);
            }
          }
          if (P.rope.len < 2.5) P.rope.len = 2.5;

          if (Math.hypot(wx, wz) > 0.1) {
            if (len(sub(P.v, Av)) < TUNE.pumpMax) {
              const tang = sub(wish, scale(dir, dot(wish, dir)));
              P.v = add(P.v, scale(tang, TUNE.pump * sdt));
            }
          }

          clampVel(P.v);
          P.p = add(P.p, scale(P.v, sdt));

          const toA = sub(A, P.p);
          const d = len(toA);
          if (d > P.rope.len && d > 1e-6) {
            dir = scale(toA, 1 / d);
            const corr = Math.min(d - P.rope.len, 60 * sdt);
            P.p = add(P.p, scale(dir, corr));
            const vr = dot(sub(P.v, Av), dir);
            const wanted = grip ? TUNE.reel * 0.9 : 0;
            if (vr < wanted) P.v = add(P.v, scale(dir, Math.min(wanted - vr, Math.max(0, -vr) + 110 * sdt))); // la recogida acelera, no da un tirón
          }
          clampVel(P.v);
        } else {
          clampVel(P.v);
          P.p = add(P.p, scale(P.v, sdt));
        }

        // Collisions (up to 3 iterations)
        for (let it = 0; it < 3; it++) {
          const near = nearest(pieces, P.p);
          if (!near.piece || near.d >= TUNE.R) break;
          const pc = near.piece;
          const n = normalAt(pc, P.p);
          P.p = add(P.p, scale(n, TUNE.R - near.d));
          const pv = pointVel(pc, P.p);
          let rel = sub(P.v, pv);
          const vn = dot(rel, n);
          if (vn < 0) {
            rel = sub(rel, scale(n, vn));
            P.v = capLen(add(pv, rel), Math.max(len(P.v), TUNE.carry)); // un golpe del titán te aparta, no te dispara
          }

          if (P.noStick <= 0) {
            let doStick = false;
            if (P.rope) {
              const A = toWorld(P.rope.piece, P.rope.la);
              // Llega al enganche, o el propio cuerpo del titán le corta el paso: se agarra ahí y sigue trepando
              const far = len(sub(A, P.p));
              if (grip && (far < 4.5 || (far > P.rope.len + 1.5 && (pc.climb || n[1] > 0.55)))) {
                P.rope = null;
                doStick = true;
              }
            } else {
              const floor = n[1] > 0.55;
              const nh = norm([n[0], 0, n[2]]);
              const into = (nh[0] !== 0 || nh[2] !== 0) && -dot(wish, nh) > 0.2;
              if (floor || (pc.climb && (grip || into))) doStick = true;
            }
            if (doStick) {
              P.on = pc;
              P.belly = pc.name === 'body' && n[1] < -0.15;
              P.n = n;
              P.v = capLen(sub(rel, scale(n, dot(rel, n))), TUNE.run * 1.8); // al caer no sigue patinando
              P.lp = toLocal(pc, P.p);
              P.airT = 0;
              P.coyote = 0.12;
              P.steep = 1 - smoothstep(0.45, 0.7, n[1]) > 0.5;
              P.events.push({ type: 'land', speed: vn < 0 ? -vn : 0, piece: pc });
              break;
            }
          }
        }

        if (!P.on) P.airT += sdt;
      }
    }

    // Ground safety net
    if (groundHeight && finiteV(P.p)) {
      const gh = groundHeight(P.p[0], P.p[2]);
      if (Number.isFinite(gh) && P.p[1] < gh + TUNE.R * 0.5) {
        P.p[1] = gh + TUNE.R;
        if (P.on) P.lp = toLocal(P.on, P.p);
        else if (P.v[1] < 0) P.v[1] = 0;
      }
    }

    unstick(P, pieces, dt, from, v0);
    sanitize(P);
  }

  globalThis.PHYS = {
    add, sub, scale, dot, cross, len, norm, lerpV, mixN, clamp,
    qMul, qAxis, qRot, qInv, qSlerp, qFromTo, noise3,
    makePiece, sdfLocal, gradLocal, setPose,
    toWorld, toLocal, dirToWorld, dirToLocal, pointVel,
    dist, nearest, normalAt, raycast, findHook,
    TUNE, makePlayer, step, fling
  };
  if (typeof module !== 'undefined') module.exports = globalThis.PHYS;
})();
