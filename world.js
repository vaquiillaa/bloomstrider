(() => {
  'use strict';

  const P = globalThis.PHYS || (typeof require === 'function' ? require('./physics.js') : null);
  const RING = 230;

  const smoothstep = (e0, e1, x) => {
    const t = P.clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  function fbm2(x, z) {
    return (
      0.65 * P.noise3(x, 0.37, z) +
      0.35 * P.noise3(x * 2.03 + 17.1, 1.13, z * 2.03 - 9.4)
    );
  }

  function ridged2(x, z) {
    let n1 = 1 - Math.abs(P.noise3(x, 2.3, z) * 2 - 1);
    n1 *= n1;
    let n2 = 1 - Math.abs(P.noise3(x * 2.1 + 31.7, 5.1, z * 2.1 - 14.2) * 2 - 1);
    n2 *= n2;
    let n3 = 1 - Math.abs(P.noise3(x * 4.3 - 12.5, 8.7, z * 4.3 + 23.8) * 2 - 1);
    n3 *= n3;
    return 0.55 * n1 + 0.30 * n2 + 0.15 * n3;
  }

  function height(x, z) {
    const r = Math.hypot(x, z);
    let h = fbm2(x * 0.012, z * 0.012) * 2.8;
    if (r < 115) {
      const hill = 1 - smoothstep(0, 115, r);
      h += hill * (16 + 7.2 * fbm2(x * 0.025 + 5.2, z * 0.025 - 3.1));
    }
    if (r > 330) {
      const m = smoothstep(330, 620, r);
      h += m * (88 + 139 * ridged2(x * 0.0085, z * 0.0085));
    }
    return h;
  }

  const groundPiece = P.makePiece({
    name: 'ground',
    isGround: true,
    hook: false,
    climb: true,
    sdf: (x, y, z) => (y - height(x, z)) * 0.8
  });

  function makeArch(name, x, z, yaw, width, h, rBase, rTop) {
    const hw = width * 0.5;
    const sh = h * 0.64;
    const midY = h * 0.92;
    const rc = rTop * 0.88;
    const prims = [
      { t: 'cap', a: [-hw, -4, 0], b: [-hw * 0.94, sh, 0], ra: rBase, rb: rTop, k: 2.2 },
      { t: 'cap', a: [hw, -4, 0], b: [hw * 0.94, sh, 0], ra: rBase, rb: rTop, k: 2.2 },
      { t: 'cap', a: [-hw * 0.94, sh, 0], b: [-hw * 0.48, midY, 0], ra: rTop, rb: rc, k: 2.2 },
      { t: 'cap', a: [-hw * 0.48, midY, 0], b: [0, h, 0], ra: rc, rb: rc, k: 2.2 },
      { t: 'cap', a: [0, h, 0], b: [hw * 0.48, midY, 0], ra: rc, rb: rc, k: 2.2 },
      { t: 'cap', a: [hw * 0.48, midY, 0], b: [hw * 0.94, sh, 0], ra: rc, rb: rTop, k: 2.2 }
    ];
    return P.makePiece({
      name,
      prims,
      amp: 0.8,
      freq: 0.12,
      climb: true,
      hook: true,
      pos: [x, height(x, z), z],
      quat: P.qAxis([0, 1, 0], yaw)
    });
  }

  function makePillar(name, x, z, h, lx, lz, ra, rb) {
    const prims = [
      { t: 'cap', a: [0, -4, 0], b: [lx * 0.45, h * 0.52, lz * 0.45], ra, rb: (ra + rb) * 0.5, k: 2.0 },
      { t: 'cap', a: [lx * 0.45, h * 0.52, lz * 0.45], b: [lx, h, lz], ra: (ra + rb) * 0.5, rb, k: 2.0 }
    ];
    return P.makePiece({
      name,
      prims,
      amp: 0.8,
      freq: 0.12,
      climb: true,
      hook: true,
      pos: [x, height(x, z), z]
    });
  }

  function makeSpire(name, x, z, h, ra, rb, variant, dirX, dirZ) {
    const lx = dirX * 3.5, lz = dirZ * 3.5;
    const prims = [
      { t: 'cap', a: [0, -5, 0], b: [lx, h, lz], ra, rb, k: 2.2 }
    ];
    if (variant === 1) {
      // Mushroom cap
      prims.push({
        t: 'ell',
        c: [lx, h - 1, lz],
        r: [rb * 2.5, rb * 1.1, rb * 2.5],
        k: 2.4
      });
    } else if (variant === 2) {
      // Side hook arm pointing toward the ring
      const armY = h * 0.72;
      const ax = lx * 0.72, az = lz * 0.72;
      const tipX = ax + dirX * 9.5, tipZ = az + dirZ * 9.5;
      prims.push({
        t: 'cap',
        a: [ax, armY, az],
        b: [tipX, armY + 4.5, tipZ],
        ra: rb * 0.9,
        rb: rb * 0.55,
        k: 2.0
      });
    } else {
      // Base buttress
      prims.push({
        t: 'ell',
        c: [-dirX * 3, 6, -dirZ * 3],
        r: [ra * 1.1, 10, ra * 1.1],
        k: 2.5
      });
    }
    return P.makePiece({
      name,
      prims,
      amp: 0.8,
      freq: 0.12,
      climb: true,
      hook: true,
      pos: [x, height(x, z), z]
    });
  }

  const rocks = [
    // Valle de salida: arcos abiertos que enmarcan al titán y se encadenan hacia el anillo
    makeArch('arch_1', 312, 0, 1.52, 50, 40, 4.6, 3.3),
    makeArch('arch_2', 286, -34, 1.75, 40, 46, 4.8, 3.4),
    makeArch('arch_3', 284, 36, 1.36, 42, 44, 4.8, 3.4),
    makePillar('pillar_1', 322, -48, 40, -5, 6, 4.6, 2.8),
    makePillar('pillar_2', 318, 52, 46, -6, -7, 4.8, 2.8)
  ];

  // 10 tall spires alternating r≈150 and r≈305, evenly spaced every 36°, >=60 from r=230
  for (let i = 0; i < 10; i++) {
    const ang = (i * Math.PI * 2) / 10;
    const isOuter = i % 2 === 1;
    const rad = isOuter ? 305 + (i % 3) * 2 : 150 - (i % 3) * 2;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const h = 48 + ((i * 7) % 5) * 5;
    const ra = 6.5 + (i % 4) * 0.8;
    const rb = 3.1 + (i % 3) * 0.4;
    const toRing = isOuter ? -1 : 1;
    rocks.push(
      makeSpire(
        'spire_' + (i + 1),
        x,
        z,
        h,
        ra,
        rb,
        i % 3,
        Math.cos(ang) * toRing,
        Math.sin(ang) * toRing
      )
    );
  }

  const statics = [groundPiece, ...rocks];
  const spawn = [348, height(348, 0) + 1, 0];

  // --- Segundo mundo: archipiélago sobre un mar de nubes. El valle queda debajo; caer no mata, las nubes te devuelven ---
  const ALT = 96, CLOUD = 100;
  function island(i, ang, rad, y, size, arch) {
    const s = size, prims = [
      { t: 'ell', c: [0, 0, 0], r: [s, s * 0.34, s * 0.92], k: 2.5 },
      { t: 'cap', a: [0, -s * 0.2, 0], b: [s * 0.12, -s * 1.15, s * 0.08], ra: s * 0.62, rb: s * 0.12, k: 3 },
      { t: 'cap', a: [-s * 0.45, -s * 0.1, s * 0.2], b: [-s * 0.4, -s * 0.75, s * 0.25], ra: s * 0.36, rb: s * 0.1, k: 2.5 }
    ];
    if (arch) prims.push( // arco de piedra: enganche alto y silueta
      { t: 'cap', a: [0, 0, -s * 0.62], b: [0, s * 1.15, -s * 0.5], ra: s * 0.2, rb: s * 0.14, k: 2 },
      { t: 'cap', a: [0, s * 1.15, -s * 0.5], b: [0, s * 1.3, s * 0.28], ra: s * 0.14, rb: s * 0.13, k: 2 },
      { t: 'cap', a: [0, s * 1.3, s * 0.28], b: [0, 0, s * 0.62], ra: s * 0.13, rb: s * 0.2, k: 2 });
    const pc = P.makePiece({ name: 'spire_i' + i, prims, amp: 0.8, freq: 0.12, climb: true, hook: true, pos: [Math.cos(ang) * rad, y, Math.sin(ang) * rad], quat: P.qAxis([0, 1, 0], -ang) });
    let ty = y + s * 0.34 + 4; const at = (h) => P.dist(pc, [pc.pos[0], h, pc.pos[2]]); // de pie justo encima
    while (ty > y && at(ty) > 0.95) ty -= 0.05;
    pc.top = [pc.pos[0], ty, pc.pos[2]];
    return pc;
  }
  function goSky() {
    const isles = [island(0, 0, RING + 96, ALT + 52, 17, false)];
    for (let i = 1; i < 18; i++) { // a los lados de la ruta, alternando altura
      const out = i % 2 ? -1 : 1;
      isles.push(island(i, (i * TAU) / 18, RING + out * (88 + (i % 3) * 5), ALT + 44 + ((i * 5) % 4) * 11, 10.5 + (i % 3) * 2.2, i % 3 === 1));
    }
    for (let i = 0; i < 9; i++) isles.push(island(18 + i, ((i + 0.5) * TAU) / 9, RING + (i % 2 ? 12 : -12), ALT + 148 + (i % 3) * 6, 8 + (i % 2) * 2, false)); // sobre el lomo
    for (const [a, r, y, s] of [[0.09, 292, 78, 6], [-0.1, 286, 86, 6.5]]) isles.push(island(isles.length, a, r, ALT + y, s, false)); // primeros columpios
    Object.assign(W, { sky: true, ALT, CLOUD, rocks: isles, statics: [groundPiece, ...isles], spawn: [...isles[0].top] });
    return W;
  }
  const TAU = Math.PI * 2;
  const W = globalThis.WORLD = { height, rocks, groundPiece, statics, spawn, RING, goSky };
  if (globalThis.LEVEL === 'whale') goSky();
  if (typeof module !== 'undefined') module.exports = globalThis.WORLD;
})();
