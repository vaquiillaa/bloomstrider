// El protagonista: esqueleto con codos y rodillas, poses con muelles, capa y bufanda con física.
// createHero(THREE, art, scene, {still}) -> { group, hand, update(state, dt), kick(tipo, fuerza) }
globalThis.createHero = function createHero(THREE, art, scene, { still = false } = {}) {
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const sat = (x) => Math.max(0, Math.min(1, x)), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t;
  const ease = (x) => x * x * (3 - 2 * x), TAU = Math.PI * 2;
  const M = (c, o = {}) => art.mat(c, { grain: 0.4, ...o });
  const teal = M(0x2a7f86), tealD = M(0x17505e), skin = M(0xffecd2), ink = M(0x241820, { grain: 0.2 }), hair = M(0x5a3226), boot = M(0x7a4528), pants = M(0x4a3430),
    coral = M(0xe8503a, { side: THREE.DoubleSide }), capeMat = M(0x23707a, { side: THREE.DoubleSide }), brass = M(0xe8a93c), hoodMat = M(0xffffff, { vertexColors: true, side: THREE.DoubleSide });
  const G = (p, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; };
  const add = (p, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; p.add(m); return m; };
  const limb = (r0, r1, len) => new THREE.CylinderGeometry(r0, r1, len, 9).translate(0, -len / 2, 0);
  const ball = (r) => new THREE.SphereGeometry(r, 10, 8);

  // ---------- Cuerpo (frente = +Z, pies en y = 0) ----------
  const HIP = 0.6, group = new THREE.Group(), spin = G(group, 0, HIP + 0.18), hips = G(spin, 0, -0.18);
  scene.add(group);
  const mkLeg = (s) => {
    const thigh = G(hips, s * 0.115, 0, 0);
    add(thigh, ball(0.105), pants); add(thigh, limb(0.1, 0.08, 0.29), pants);
    const shin = G(thigh, 0, -0.29, 0);
    add(shin, ball(0.082), pants); add(shin, limb(0.088, 0.075, 0.25), boot); add(shin, new THREE.TorusGeometry(0.086, 0.022, 6, 10).rotateX(Math.PI / 2), boot, 0, -0.03);
    const foot = G(shin, 0, -0.25, 0);
    add(foot, art.lump(0.1, 0.08, 1, 0.68), boot, 0, 0, 0.05).scale.set(0.95, 0.9, 1.5);
    return { thigh, shin, foot };
  };
  const L = [mkLeg(-1), mkLeg(1)];
  const chest = G(hips, 0, 0.03, 0);
  add(chest, new THREE.LatheGeometry([[0, -0.1], [0.25, -0.12], [0.235, 0], [0.19, 0.1], [0.205, 0.28], [0.17, 0.44], [0, 0.5]].map(([x, y]) => new THREE.Vector2(x, y)), 14), teal);
  add(chest, new THREE.TorusGeometry(0.198, 0.032, 6, 14).rotateX(Math.PI / 2), boot, 0, 0.08);
  add(chest, new THREE.BoxGeometry(0.09, 0.075, 0.04), brass, 0, 0.08, 0.205);
  add(chest, new THREE.TorusGeometry(0.19, 0.075, 8, 16).rotateX(Math.PI / 2), coral, 0, 0.47, 0.01);
  const mkArm = (s) => {
    const up = G(chest, s * 0.215, 0.385, 0);
    add(up, ball(0.088), teal); add(up, limb(0.08, 0.066, 0.24), teal);
    const fore = G(up, 0, -0.24, 0);
    add(fore, ball(0.068), s > 0 ? brass : tealD); add(fore, limb(s > 0 ? 0.088 : 0.066, 0.062, 0.2), s > 0 ? brass : tealD);
    const palm = G(fore, 0, -0.25, 0);
    add(palm, art.lump(0.075, 0.12, 1), boot);
    return { up, fore, palm };
  };
  const A = [mkArm(-1), mkArm(1)];
  const head = G(chest, 0, 0.55, 0.01), hd = G(head, 0, 0.21, 0);
  add(hd, art.lump(0.25, 0.06, 2, 0.96), skin);
  const fringe = add(hd, art.lump(0.16, 0.2, 1, 0.52), hair, 0, 0.15, 0.15); fringe.scale.set(1.25, 0.65, 0.72);
  const eyes = [-1, 1].map((s) => add(hd, new THREE.SphereGeometry(0.038, 8, 6), ink, s * 0.09, 0.0, 0.232));
  const hood = (z1) => art.grid(18, 10, (u, v, out) => {
    const phi = mix(-Math.PI * 0.68, Math.PI * 0.68, u), w = Math.pow(v, 1.15);
    out.set(Math.sin(phi) * mix(0.29, 0.03, w), Math.cos(phi) * mix(0.3, 0.03, w) + 0.03 - 0.1 * v * v, mix(0.14 - Math.pow(Math.sin(phi * 0.7), 2) * 0.06, z1, Math.pow(v, 0.85)));
  }, (u, v) => (v < 0.09 ? 0xe8a93c : v > 0.72 ? 0x174f5c : 0x2a7f86));
  const hoodMesh = add(hd, hood(-0.46), hoodMat);
  // ---------- Trajes: cada aspecto tiene su propia silueta (cabeza, espalda, hombros, cintura) ----------
  const leaf = (len, w, cup = 0.25) => art.grid(4, 6, (u, v, o) => { const x = (u - 0.5) * 2, k = Math.pow(Math.sin(Math.PI * Math.min(0.97, 0.12 + v * 0.86)), 0.8); o.set(x * w * k, v * len, cup * len * (v * v - 0.3 * (1 - x * x) * k)); });
  const horn = (pts, r) => { const c = new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), g = new THREE.TubeGeometry(c, 10, r, 6), at = g.attributes.position, o = V(), p = V(); for (let i = 0; i < at.count; i++) { const k = Math.floor(i / 7) / 10; c.getPointAt(k, o); p.fromBufferAttribute(at, i).sub(o).multiplyScalar(1 - 0.9 * k).add(o); at.setXYZ(i, p.x, p.y, p.z); } g.computeVertexNormals(); return g; };
  const two = (c, o) => M(c, { side: THREE.DoubleSide, ...o }), lit = (c) => new THREE.MeshBasicMaterial({ color: c });
  const both = (f) => [-1, 1].forEach(f);
  const put = (m, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => { m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz); return m; };
  const ring = (p, geo, mat, n, r, y, tilt, z = 0) => { for (let i = 0; i < n; i++) { const g = G(p, 0, y, z); g.rotation.y = i / n * TAU; put(add(g, geo, i % 2 && mat[1] ? mat[1] : mat[0], 0, 0, r), tilt); } };
  // Cada traje: { hood, cape, scarf } dice qué conserva de la ropa base; build(cabeza, pecho, cadera, brazos) añade lo suyo
  const SUITS = {
    teal: { hood: 1, cape: 1, scarf: 1 },
    sprout: { cape: 0, scarf: 0, build(h, c, p, arm) { // semilla con dos hojas enormes, capa y falda de hojas
      const g = two(0x7fb23a), d = two(0x4c7d34), nut = M(0x8a5a30);
      put(add(h, new THREE.SphereGeometry(0.3, 16, 8, 0, TAU, 0, 1.45), nut, 0, 0.05, -0.02), -0.12);
      add(h, horn([[0, 0.3, -0.03], [0.03, 0.45, -0.04], [0, 0.6, 0]], 0.04), d);
      both((s) => put(add(h, leaf(0.62, 0.2, 0.45), s > 0 ? g : d, 0, 0.52, -0.02), 0.35, s * 1.45, 0));
      ring(p, leaf(0.36, 0.13, 0.1), [g, d], 9, 0.17, 0.08, 2.65);
      for (let i = 0; i < 5; i++) put(add(c, leaf(0.62 - i % 2 * 0.1, 0.17, 0.12), i % 2 ? d : g, (i - 2) * 0.09, 0.44, -0.17), -2.85, 0, (i - 2) * 0.16);
      both((s) => put(add(arm[s > 0 ? 1 : 0].up, leaf(0.3, 0.13), g, 0, 0.06, 0), 0, 0, s * -2.0));
    } },
    ember: { cape: 0, scarf: 1, build(h, c, p, arm) { // caballero de brasas: yelmo con cuernos y cresta de fuego
      const iron = M(0x3b2430), f1 = lit(0xff7a22), f2 = lit(0xffc445);
      put(add(h, new THREE.SphereGeometry(0.3, 16, 10, 0, TAU, 0, 1.5), iron, 0, 0.02, -0.03), -0.18);
      add(h, new THREE.TorusGeometry(0.285, 0.03, 6, 18).rotateX(1.4), brass, 0, 0.055, -0.02);
      both((s) => add(h, horn([[s * 0.24, 0.12, 0], [s * 0.46, 0.16, 0.02], [s * 0.55, 0.36, 0.06], [s * 0.46, 0.56, 0.14]], 0.075), brass));
      for (let i = 0; i < 6; i++) { const a = -0.75 + i * 0.42; put(add(h, new THREE.ConeGeometry(0.085, 0.4 - Math.abs(i - 2) * 0.05, 5).translate(0, 0.17, 0), i % 2 ? f2 : f1, 0, Math.cos(a) * 0.29, -Math.sin(a) * 0.29 - 0.03), -a - 0.45); }
      both((s) => { const u = arm[s > 0 ? 1 : 0].up; add(u, new THREE.SphereGeometry(0.16, 10, 6, 0, TAU, 0, 1.7), iron, s * 0.03, 0.01); for (let i = 0; i < 3; i++) put(add(u, new THREE.ConeGeometry(0.045, 0.2, 5).translate(0, 0.1, 0), brass, s * 0.06, 0.1, (i - 1) * 0.09), (i - 1) * 0.5, 0, s * -0.7); });
      ring(p, new THREE.BoxGeometry(0.13, 0.24, 0.035), [iron], 8, 0.23, -0.03, -0.2);
      put(add(c, new THREE.OctahedronGeometry(0.08), f2, 0, 0.27, 0.19), 0, 0, 0, 1, 1.3, 0.6);
    } },
    storm: { cape: 1, scarf: 0, build(h, c, p, arm) { // mago de la tormenta: sombrero de pico y rayos a la espalda
      const hat = two(0x3a3f8f), gold = lit(0xffe05c), dark = two(0x1e2154);
      add(h, new THREE.LatheGeometry([[0.62, 0.02], [0.5, 0.075], [0.3, 0.11], [0.26, 0.2]].map(([x, y]) => new THREE.Vector2(x, y)), 20), hat);
      add(h, horn([[0, 0.12, 0], [0, 0.42, -0.02], [0.03, 0.7, -0.14], [0.12, 0.82, -0.38]], 0.27), hat);
      add(h, new THREE.TorusGeometry(0.265, 0.035, 6, 18).rotateX(Math.PI / 2), gold, 0, 0.17);
      const bolt = new THREE.ExtrudeGeometry(new THREE.Shape([[0.02, 0.42], [-0.13, 0.02], [-0.02, 0.05], [-0.08, -0.4], [0.14, 0.12], [0.03, 0.1], [0.13, 0.42]].map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.04, bevelEnabled: false });
      both((s) => put(add(c, bolt, gold, s * 0.36, 0.55, -0.24), 0, 0, s * -0.55, 1.15));
      put(add(h, bolt, gold, 0, 0.32, 0.24), -0.15, 0, 0, 0.32);
      add(p, new THREE.LatheGeometry([[0.2, 0.12], [0.27, -0.1], [0.36, -0.34]].map(([x, y]) => new THREE.Vector2(x, y)), 16), dark);
      both((s) => add(arm[s > 0 ? 1 : 0].fore, new THREE.CylinderGeometry(0.075, 0.15, 0.2, 10, 1, true), hat, 0, -0.1));
    } },
    feather: { cape: 0, scarf: 0, build(h, c, p, arm) { // ave: máscara con pico, cresta y dos alas
      const w = two(0xf6efe4), b = two(0x6cb7d8), k = M(0xe8a93c);
      put(add(h, new THREE.SphereGeometry(0.295, 16, 10, 0, TAU, 0, 1.62), w, 0, 0.02, -0.03), -0.3);
      put(add(h, new THREE.ConeGeometry(0.085, 0.3, 6), k, 0, 0.1, 0.36), 1.85, 0, 0, 1, 1, 0.75);
      for (let i = 0; i < 5; i++) put(add(h, leaf(0.5 - i * 0.05, 0.075, -0.3), i % 2 ? w : b, 0, 0.24 - i * 0.045, 0.04 - i * 0.075), -0.35 - i * 0.32);
      both((s) => { for (let i = 0; i < 7; i++) put(add(c, leaf(0.98 - i * 0.09, 0.1, 0.08), i % 2 ? b : w, s * 0.1, 0.42 - i * 0.03, -0.2 - i * 0.012), -0.3, 0, s * -(0.75 + i * 0.3)); for (let i = 0; i < 3; i++) put(add(arm[s > 0 ? 1 : 0].fore, leaf(0.26, 0.07), i % 2 ? b : w, s * 0.05, -0.03 - i * 0.06), 0, 0, s * -2.3); });
      for (let i = 0; i < 5; i++) put(add(p, leaf(0.55, 0.09, 0.1), i % 2 ? w : b, (i - 2) * 0.05, 0.02, -0.18), -2.3, 0, (i - 2) * 0.24);
    } },
    root: { hood: 0, cape: 1, scarf: 0, build(h, c, p, arm) { // espíritu del bosque: cráneo de ciervo y astas
      const bone = M(0xe6d6b8), wood = M(0x5b4038), moss = M(0x5f7d3a), eye = lit(0xd98aff);
      put(add(h, new THREE.SphereGeometry(0.29, 14, 10), moss, 0, 0.05, -0.07));
      put(add(h, art.lump(0.24, 0.07, 2, 1), bone, 0, 0.07, 0.09), 0.15, 0, 0, 0.98, 0.85, 0.95);
      put(add(h, limb(0.15, 0.085, 0.36), bone, 0, 0.05, 0.2), -0.85);
      both((s) => { put(add(h, ball(0.055), eye, s * 0.125, 0.085, 0.29), 0, 0, 0, 1, 1.1, 0.7);
        add(h, horn([[s * 0.12, 0.22, 0.02], [s * 0.3, 0.42, -0.04], [s * 0.42, 0.66, 0], [s * 0.36, 0.96, 0.08]], 0.05), wood);
        add(h, horn([[s * 0.29, 0.41, -0.04], [s * 0.5, 0.48, 0.03], [s * 0.66, 0.64, 0.08]], 0.038), wood); add(h, horn([[s * 0.4, 0.62, 0], [s * 0.56, 0.74, -0.06], [s * 0.6, 0.94, -0.06]], 0.034), wood);
        const u = arm[s > 0 ? 1 : 0]; add(u.up, art.lump(0.16, 0.25, 1, 0.75), moss, s * 0.03, 0.03); add(u.fore, horn([[s * 0.05, 0, 0], [s * 0.16, 0.06, -0.03], [s * 0.2, 0.2, -0.04]], 0.035), wood); });
      ring(p, horn([[0, 0.05, 0], [0, -0.14, 0.05], [0.04, -0.36, 0.03]], 0.05), [wood, moss], 8, 0.18, 0.02, 0);
    } },
    tide: { cape: 0, scarf: 0, build(h, c, p, arm) { // ballenero al revés: capucha de ballena con ojos y chorro, aletas y cola
      const b = two(0x2f6f8c), k = two(0x1c4660), cream = M(0xf3dfbe), co = two(0xe8836a), w = lit(0xaef0f5);
      put(add(h, new THREE.SphereGeometry(0.33, 18, 12, 0, TAU, 0, 1.65), b, 0, 0.03, -0.03), -0.3, 0, 0, 1.08, 1, 1.12);
      put(add(h, new THREE.TorusGeometry(0.3, 0.045, 6, 20), cream, 0, 0.0, 0.1), 0.15);
      both((s) => { add(h, ball(0.05), cream, s * 0.27, 0.17, 0.17); add(h, ball(0.028), k, s * 0.3, 0.175, 0.2); });
      for (let i = 0; i < 5; i++) { const q = G(h, 0, 0.34, -0.05); q.rotation.y = i / 5 * TAU; add(q, horn([[0, 0, 0], [0, 0.2, 0.02], [0, 0.26, 0.12], [0, 0.18, 0.2]], 0.03), w); }
      both((s) => { put(add(c, leaf(0.75, 0.2, 0.1), b, s * 0.12, 0.3, -0.2), -0.3, 0, s * -1.9); put(add(arm[s > 0 ? 1 : 0].fore, leaf(0.4, 0.13, 0.05), co, s * 0.05, 0), 0, 0, s * -2.2); });
      add(p, horn([[0, 0.02, -0.12], [0, -0.08, -0.38], [0, 0.05, -0.62]], 0.14), k); both((s) => put(add(p, leaf(0.44, 0.15, 0.05), co, 0, 0.05, -0.6), -1.4, 0, s * -0.95));
    } },
    cloud: { cape: 0, scarf: 1, build(h, c, p, arm) { // jinete de nubes: melena, hombreras y falda de nube con un sol detrás
      const w = M(0xf7f2ff), l = M(0xcfc3ea), sun = lit(0xffc46b);
      for (let i = 0; i < 9; i++) { const a = i / 9 * TAU, r = i % 2 ? 0.2 : 0.24; add(h, art.lump(0.17 + (i % 3) * 0.03, 0.12, 2, 0.9), i % 3 ? w : l, Math.sin(a) * r, 0.2 + (i % 2) * 0.05, Math.cos(a) * r * 0.8 - 0.08); }
      add(h, art.lump(0.25, 0.12, 2, 0.8), w, 0, 0.36, -0.05);
      add(c, new THREE.TorusGeometry(0.42, 0.035, 6, 28), sun, 0, 0.35, -0.3);
      for (let i = 0; i < 9; i++) put(add(c, new THREE.ConeGeometry(0.05, 0.2, 5).translate(0, 0.56, 0), sun, 0, 0.35, -0.3), 0, 0, i / 9 * TAU);
      both((s) => { const u = arm[s > 0 ? 1 : 0]; add(u.up, art.lump(0.19, 0.12, 2, 0.8), w, s * 0.04, 0.03); add(u.fore, art.lump(0.12, 0.12, 2, 0.8), l, 0, -0.12); });
      for (let i = 0; i < 9; i++) { const a = i / 9 * TAU; add(p, art.lump(0.17, 0.12, 2, 0.85), i % 2 ? w : l, Math.sin(a) * 0.23, -0.06 - (i % 2) * 0.06, Math.cos(a) * 0.23); }
    } },
    bloom: { cape: 0, scarf: 0, build(h, c, p, arm) { // flor viva: corola alrededor de la cara, alas de mariposa y falda de pétalos
      const k = two(0xf08aa0), d = two(0xd9557f), y = two(0xffd35c), g = two(0x7fb04a);
      put(add(h, new THREE.SphereGeometry(0.28, 14, 10, 0, TAU, 0, 1.5), g, 0, 0.02, -0.04), -0.35);
      for (let i = 0; i < 11; i++) { const a = i / 11 * TAU, q = G(h, 0, 0.02, 0.02); q.rotation.z = a; put(add(q, leaf(0.36, 0.13, -0.15), i % 2 ? d : k, 0, 0.22, i % 2 * -0.03), -0.18); }
      both((s) => { put(add(c, leaf(0.92, 0.32, 0.05), k, s * 0.05, 0.3, -0.22), -0.25, 0, s * -0.95); put(add(c, leaf(0.6, 0.24, 0.05), y, s * 0.05, 0.26, -0.24), -0.3, 0, s * -2.15); put(add(c, leaf(0.55, 0.16, 0.05), y, s * 0.13, 0.36, -0.2), -0.25, 0, s * -0.95); });
      ring(p, leaf(0.42, 0.17, -0.2), [k, d], 8, 0.15, 0.1, 2.45);
      ring(c, leaf(0.18, 0.08, -0.2), [g], 8, 0.14, 0.48, 1.9);
    } },
  };
  let suit = SUITS.teal;
  function wearSuit(id) {
    for (const k in SUITS) SUITS[k].parts?.forEach((g) => { g.visible = false; });
    suit = SUITS[id] || SUITS.teal;
    if (suit.build && !suit.parts) { // se construye la primera vez que se pone
      const parts = suit.parts = [hd, chest, hips].map((p) => G(p)), arm = A.map((a) => { const up = G(a.up), fore = G(a.fore); parts.push(up, fore); return { up, fore }; });
      suit.build(parts[0], parts[1], parts[2], arm);
    }
    suit.parts?.forEach((g) => { g.visible = true; });
    hoodMesh.visible = !!suit.hood; fringe.visible = !!suit.hood || id === 'sprout';
  }
  // Aspecto: [tela, tela oscura, bufanda, herrajes]
  function skin4([a, b, s, m], id) {
    wearSuit(id);
    teal.color.set(a); tealD.color.set(b); capeMat.color.set(a).multiplyScalar(0.86); coral.color.set(s); brass.color.set(m);
    const at = hoodMesh.geometry.attributes.color, k = new THREE.Color();
    for (let i = 0; i < at.count; i++) { const v = (i % 11) / 10; k.set(v < 0.09 ? m : v > 0.72 ? b : a); at.setXYZ(i, k.r, k.g, k.b); }
    at.needsUpdate = true;
  }

  // ---------- Telas: posiciones relativas al jugador, así ni la velocidad ni el titán las estiran ----------
  function cloth(cols, rows, w0, w1, len, mat, parent, y, z) {
    const N = cols * rows, pos = Array.from({ length: N }, () => V()), old = Array.from({ length: N }, () => V());
    const anchor = Array.from({ length: cols }, (_, i) => { const a = new THREE.Object3D(), u = cols > 1 ? i / (cols - 1) - 0.5 : 0; a.position.set(u * w0, y, z + (cols > 2 ? u * u * 0.35 : 0)); parent.add(a); return a; });
    const seg = len / (rows - 1), width = (r) => mix(w0, w1, r / (rows - 1)) / Math.max(1, cols - 1);
    return { cols, rows, N, pos, old, anchor, seg, width, mat, init: false };
  }
  const cape = cloth(5, 7, 0.42, 0.78, 0.86, capeMat, chest, 0.44, -0.15), tails = [cloth(1, 11, 0, 0, 1.9, coral, chest, 0.46, -0.2), cloth(1, 8, 0, 0, 1.15, coral, chest, 0.45, -0.19)];
  tails[0].anchor[0].position.x = -0.05; tails[1].anchor[0].position.x = 0.07;
  const surface = (cols, rows, mat) => {
    const g = new THREE.BufferGeometry(), ix = [];
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) { const a = r * cols + c; ix.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1); }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cols * rows * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setIndex(ix);
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.castShadow = true; scene.add(m); return m;
  };
  cape.mesh = surface(5, 7, capeMat); for (const t of tails) t.mesh = surface(2, t.rows, coral);
  const t1 = V(), t2 = V(), t3 = V(), wind = V(), aw = V(), back = V(), mid = V(), clothV = V();
  function simCloth(c, dt, gust) {
    const n = dt > 0.02 ? 2 : 1, h = dt / n;
    for (let sub = 0; sub < n; sub++) {
      const keep = Math.exp(-4.5 * h);
      for (let i = 0; i < c.N; i++) {
        const p = c.pos[i], o = c.old[i], r = Math.floor(i / c.cols), k = r / (c.rows - 1);
        if (!r) continue;
        const f = Math.sin(time * 8.5 - r * 0.9 + i) * gust * k;
        t1.copy(p).sub(o).multiplyScalar(keep); o.copy(p); p.add(t1);
        p.x += (wind.x + right.x * f) * h * h; p.y += (wind.y - 15 + Math.cos(time * 7 - r) * gust * 0.4 * k) * h * h; p.z += (wind.z + right.z * f) * h * h;
      }
      const link = (a, b, L0) => { t1.subVectors(c.pos[b], c.pos[a]); const d = t1.length() || 1e-5, q = (d - L0) / d; if (a < c.cols) c.pos[b].addScaledVector(t1, -q); else { c.pos[a].addScaledVector(t1, q * 0.5); c.pos[b].addScaledVector(t1, -q * 0.5); } };
      for (let it = 0; it < 6; it++) {
        for (let i = 0; i < c.cols; i++) c.pos[i].copy(c.anchor[i].getWorldPosition(aw)).sub(origin);
        for (let r = 1; r < c.rows; r++) for (let i = 0; i < c.cols; i++) { const a = r * c.cols + i; link(a - c.cols, a, c.seg); if (i) { t1.subVectors(c.pos[a], c.pos[a - 1]); const d = t1.length() || 1e-5, q = (d - c.width(r)) / d * 0.5; c.pos[a - 1].addScaledVector(t1, q); c.pos[a].addScaledVector(t1, -q); } }
        // La tela no atraviesa la espalda ni las piernas
        for (let i = c.cols; i < c.N; i++) { const p = c.pos[i], r = Math.floor(i / c.cols) / (c.rows - 1), d = t1.copy(p).sub(mid).dot(back), m = 0.16 + 0.1 * r; if (d < m) p.addScaledVector(back, (m - d) * 0.6); }
      }
    }
  }
  function drawCloth(c) {
    const at = c.mesh.geometry.attributes.position, a = at.array;
    if (c.cols > 1) c.pos.forEach((p, i) => { a[i * 3] = p.x + origin.x; a[i * 3 + 1] = p.y + origin.y; a[i * 3 + 2] = p.z + origin.z; });
    else for (let i = 0; i < c.rows; i++) {
      t1.subVectors(c.pos[Math.min(i + 1, c.rows - 1)], c.pos[Math.max(i - 1, 0)]).normalize();
      t2.crossVectors(t1, up).normalize(); t3.crossVectors(t1, t2);
      const k = i / (c.rows - 1), tw = 0.75 + 0.7 * Math.sin(time * 2.6 - k * 4), w = 0.085 * (0.75 + 0.6 * k); // la cinta gira para que nunca se vea de canto entera
      t2.multiplyScalar(Math.cos(tw) * w).addScaledVector(t3, Math.sin(tw) * w);
      const p = c.pos[i], j = i * 6;
      a[j] = p.x + origin.x - t2.x; a[j + 1] = p.y + origin.y - t2.y; a[j + 2] = p.z + origin.z - t2.z; a[j + 3] = p.x + origin.x + t2.x; a[j + 4] = p.y + origin.y + t2.y; a[j + 5] = p.z + origin.z + t2.z;
    }
    at.needsUpdate = true; c.mesh.geometry.computeVertexNormals();
  }

  // ---------- Poses: cada canal es un muelle, así las transiciones se pasan un poco y vuelven ----------
  // Ángulos: muslo/brazo hacia delante +, rodilla/codo flexión +, abre = separación lateral
  const KEYS = ['y', 'pitch', 'roll', 'twist', 'chest', 'chestR', 'nod', 'tL', 'tR', 'kL', 'kR', 'oL', 'oR', 'fL', 'fR', 'aL', 'aR', 'eL', 'eR', 'wL', 'wR', 'sq'];
  const X = {}, S = {}; for (const k of KEYS) X[k] = S[k] = 0;
  const REST = { y: 0, pitch: 0, roll: 0, twist: 0, chest: 0, chestR: 0, nod: 0, tL: 0, tR: 0, kL: 0.08, kR: 0.08, oL: 0.05, oR: 0.05, fL: 0, fR: 0, aL: 0, aR: 0, eL: 0.25, eR: 0.25, wL: 0.16, wR: 0.16, sq: 0 };
  let time = 0, phase = 0, climb = 0, flipT = 9, flipDur = 1, flips = 0, throwT = 9, rollT = 9, airT = 0, turn = 0, headYaw = 0, blink = 2, lastYaw = null, lean = 0;
  const origin = V(), up = V(0, 1, 0), fwd = V(0, 0, 1), right = V(1, 0, 0), pf = V(0, 0, 1), rope = V(), basis = new THREE.Matrix4(), q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), DOWN = V(0, -1, 0), handW = V(), vel = V();

  function pose(s, dt) {
    const T = { ...REST }, sp = s.speed, m = s.mode;
    let k = 260, c = 24;
    if (m === 'run') {
      const n = sat(sp / 14), amp = mix(0.45, 1.02, n);
      phase += dt * mix(8, 17.5, n);
      const a = Math.sin(phase), b = Math.cos(phase);
      k = 1500; c = 70;
      T.tL = a * amp + 0.16 * n; T.tR = -a * amp + 0.16 * n;
      T.kL = 0.22 + Math.max(0, b) * 1.55 * n + (1 - n) * 0.2; T.kR = 0.22 + Math.max(0, -b) * 1.55 * n + (1 - n) * 0.2;
      T.fL = -a * 0.35; T.fR = a * 0.35;
      T.y = (Math.abs(b) - 0.55) * 0.13 * n - 0.03; T.pitch = 0.1 + 0.2 * n; T.twist = a * 0.16; T.chest = 0.05; T.chestR = -a * 0.06; T.nod = -0.18 * n;
      T.aL = -a * 1.05 * amp; T.aR = a * 1.05 * amp; T.eL = 1.15 + a * -0.35; T.eR = 1.15 + a * 0.35; T.wL = T.wR = 0.2;
      T.roll = lean;
    } else if (m === 'climb') {
      climb += dt * clamp(sp * 1.25, 0, 11);
      const a = Math.sin(climb), still0 = sp < 0.6;
      k = 420; c = 34; T.y = 0.06; T.chest = 0.1; T.nod = -0.42; T.roll = still0 ? 0 : a * 0.1;
      T.aL = 2.35 + a * 0.5; T.aR = 2.35 - a * 0.5; T.eL = 0.75 - a * 0.55; T.eR = 0.75 + a * 0.55; T.wL = T.wR = 0.38;
      T.tL = 0.75 - a * 0.5; T.tR = 0.75 + a * 0.5; T.kL = 1.25 - a * 0.6; T.kR = 1.25 + a * 0.6; T.oL = T.oR = 0.34;
    } else if (m === 'hang') {
      const j = s.shaking ? Math.sin(time * 9) : Math.sin(time * 1.8) * 0.15, wall = up.y < 0.55;
      if (wall) { T.y = -0.05; T.aL = 2.7; T.aR = 2.6; T.eL = T.eR = 0.3; T.tL = 0.35 + j * 0.5; T.tR = 0.55 - j * 0.45; T.kL = 0.9 - j * 0.3; T.kR = 1.1; T.nod = -0.4; }
      else { T.y = -0.27; T.pitch = 0.75; T.nod = -0.75; T.aL = T.aR = 1.0; T.eL = T.eR = 0.35; T.tL = 1.55; T.tR = 0.75; T.kL = 1.9; T.kR = 1.7; T.roll = j * 0.2; }
      T.wL = T.wR = 0.4; T.oL = T.oR = 0.22; T.twist = j * 0.16;
    } else if (m === 'swing') {
      // Baja encogido y al subir lanza las piernas hacia delante: así se lee la inercia
      const g = clamp(vel.y / 22, -1, 1), r = Math.max(0, g), d = Math.max(0, -g);
      k = 120; c = 14; T.chest = 0.1 - r * 0.25; T.pitch = d * 0.35 - r * 0.45; T.nod = r * 0.25 - d * 0.3;
      T.tL = 0.35 + r * 1.05 - d * 0.75; T.tR = 0.1 + r * 0.95 - d * 0.35; T.kL = 0.5 + d * 1.0 - r * 0.35; T.kR = 0.75 + d * 0.7 - r * 0.4; T.fL = T.fR = -0.5;
      T.aL = -0.5 + r * 0.5 + Math.sin(time * 3) * 0.12; T.eL = 0.5; T.wL = 0.95; T.aR = 2.9; T.eR = 0.08; T.wR = 0.05;
    } else if (m === 'air') {
      airT += dt;
      const g = clamp(vel.y / 20, -1, 1), r = Math.max(0, g), d = Math.max(0, -g), fast = sat((sp - 24) / 26), w = Math.sin(time * 10), w2 = Math.cos(time * 10);
      k = 190; c = 19; T.pitch = 0.12 + fast * 0.75 - r * 0.1; T.nod = -0.15 - fast * 0.5; T.chest = 0.06;
      T.tL = mix(0.25 + r * 1.0, -0.25, fast) + d * w * 0.4 * (1 - fast); T.tR = mix(-0.3 - r * 0.2, -0.4, fast) - d * w * 0.4 * (1 - fast);
      T.kL = mix(0.5 + r * 0.9, 0.35, fast) + d * 0.3; T.kR = mix(0.45, 0.55, fast) + d * 0.4; T.fL = T.fR = -0.5; T.oL = T.oR = 0.12 + d * 0.1;
      T.aL = mix(0.5 * r - 0.3, -0.7, fast) + d * w * 0.45; T.aR = mix(1.3 * r - 0.3, -0.6, fast) + d * w2 * 0.45;
      T.wL = mix(0.8 + d * 0.75, 0.75, fast); T.wR = mix(0.7 + d * 0.75, 0.75, fast); T.eL = T.eR = 0.35;
      if (flipT < flipDur) { const e = Math.sin(Math.PI * sat(flipT / flipDur)); for (const [n, v] of [['tL', 1.9], ['tR', 1.8], ['kL', 2.1], ['kR', 2.1], ['aL', 1.0], ['aR', 1.0], ['eL', 1.3], ['eR', 1.3], ['wL', 0.15], ['wR', 0.15], ['chest', 0.5], ['pitch', 0]]) T[n] = mix(T[n], v, e); k = 420; c = 34; }
    } else {
      const b = Math.sin(time * 2.3), sh = Math.sin(time * 0.55);
      T.y = -0.015 + b * 0.008; T.chest = 0.03 + b * 0.025; T.roll = sh * 0.035; T.tL = 0.06; T.tR = -0.08; T.kL = 0.12; T.oL = 0.09; T.oR = 0.09; T.aL = 0.06 + b * 0.03; T.aR = -0.04 - b * 0.03; T.eL = 0.3 + b * 0.04; T.eR = 0.42; T.wL = 0.2; T.wR = 0.22; T.nod = -0.02 + b * 0.012;
      T.twist = sh * 0.05;
    }
    if (throwT < 0.22) { T.aR = 2.2; T.eR = 0; T.wR = 0.1; T.twist = -0.45; k = Math.max(k, 700); c = Math.max(c, 48); }
    if (rollT < 0.5) { const e = Math.sin(Math.PI * rollT / 0.5); for (const [n, v] of [['tL', 2], ['tR', 1.9], ['kL', 2.2], ['kR', 2.2], ['chest', 0.7], ['nod', 0.6], ['aL', 1.2], ['aR', 1.2], ['eL', 1.2], ['eR', 1.2]]) T[n] = mix(T[n], v, e); T.y = mix(T.y, -0.22, e); k = 700; c = 48; }
    const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
    for (const q of KEYS) { const kk = q === 'sq' ? 380 : k, cc = q === 'sq' ? 20 : c; for (let i = 0; i < n; i++) { S[q] += ((T[q] - X[q]) * kk - S[q] * cc) * h; X[q] += S[q] * h; } }
  }

  function update(s, dt) {
    dt = clamp(dt || 0, 0, 0.05); time += dt; flipT += dt; throwT += dt; rollT += dt;
    vel.copy(s.vel);
    const m = s.mode;
    if (m !== 'air') { airT = 0; if (flipT < flipDur) flipT = 9; }
    if (m === 'swing' || m === 'climb' || m === 'hang') rollT = 9;
    // Base: en laderas el cuerpo va casi vertical; colgado sigue la cuerda sin tumbarse del todo
    if (m === 'climb' || (m === 'hang' && s.up.y < 0.55)) { fwd.copy(s.up).negate(); t2.set(0, 1, 0).addScaledVector(s.up, -s.up.y); if (t2.lengthSq() < 1e-3) t2.copy(s.facing); t2.normalize(); }
    else {
      t2.set(0, 1, 0);
      if (m === 'swing' && s.ropeDir) t2.addScaledVector(s.ropeDir, 1.1); else if (m === 'hang') t2.copy(s.up); else if (m !== 'air') t2.addScaledVector(s.up, 0.7);
      t2.normalize(); fwd.copy(s.facing).addScaledVector(t2, -s.facing.dot(t2));
      if (m === 'swing') { t3.copy(vel).addScaledVector(t2, -vel.dot(t2)); if (t3.lengthSq() > 9) { t3.normalize(); if (t3.dot(pf) > -0.35) fwd.copy(t3); else fwd.copy(pf).addScaledVector(t2, -pf.dot(t2)); } } // al volver hacia atrás no se da la vuelta de golpe
      if (fwd.lengthSq() < 1e-4) fwd.copy(pf).addScaledVector(t2, -pf.dot(t2));
      fwd.normalize();
    }
    pf.copy(fwd); right.crossVectors(t2, fwd).normalize(); t3.crossVectors(fwd, right);
    q0.setFromRotationMatrix(basis.makeBasis(right, t3, fwd));
    group.quaternion.slerp(q0, 1 - Math.exp(-(m === 'swing' || m === 'air' ? 9 : 15) * dt));
    // Se inclina hacia dentro en las curvas
    const yaw = Math.atan2(fwd.x, fwd.z), dy = lastYaw === null || !dt ? 0 : Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw)) / dt; lastYaw = yaw;
    turn = mix(turn, clamp(dy, -6, 6), 1 - Math.exp(-8 * dt)); lean = clamp(-turn * 0.09, -0.38, 0.38);
    group.position.copy(s.pos); up.copy(s.up);
    pose(s, dt);
    const sq = clamp(X.sq, -0.3, 0.34);
    group.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);
    let fl = 0;
    if (flipT < flipDur) fl = ease(sat(flipT / flipDur)) * TAU * flips; else if (rollT < 0.5) fl = ease(rollT / 0.5) * TAU;
    spin.position.y = HIP + 0.18 + X.y; spin.rotation.set(X.pitch + (still ? 0 : fl), 0, X.roll);
    chest.rotation.set(X.chest, X.twist, X.chestR); hips.rotation.y = -X.twist * 0.35;
    [['tL', 'kL', 'oL', 'fL', -1], ['tR', 'kR', 'oR', 'fR', 1]].forEach(([t, k, o, f, sd], i) => { L[i].thigh.rotation.set(-X[t], 0, sd * X[o]); L[i].shin.rotation.x = Math.max(0, X[k]); L[i].foot.rotation.x = -X[f] * -1; });
    [['aL', 'eL', 'wL', -1], ['aR', 'eR', 'wR', 1]].forEach(([a, e, w, sd], i) => { A[i].up.rotation.set(-X[a], 0, sd * X[w]); A[i].fore.rotation.x = -Math.max(0, X[e]); });
    // Mira hacia donde apunta la cámara
    let hy = 0;
    if (s.look && m !== 'climb' && fl === 0) { hy = Math.atan2(s.look[0] * right.x + s.look[1] * right.y + s.look[2] * right.z, s.look[0] * fwd.x + s.look[1] * fwd.y + s.look[2] * fwd.z); hy = Math.abs(hy) > 2.1 ? 0 : clamp(hy, -1, 1); }
    if (m === 'idle') hy += Math.sin(time * 0.7) * 0.25 * sat(Math.sin(time * 0.31) * 3);
    headYaw = mix(headYaw, hy, 1 - Math.exp(-7 * dt)); head.rotation.set(X.nod - X.chest * 0.6, headYaw * 0.8 - X.twist, 0);
    blink -= dt; if (blink < -0.13) blink = 1.6 + Math.random() * 3.5;
    const ey = blink < 0 ? 0.12 : 1.25; for (const e of eyes) e.scale.set(0.95, ey, 0.55);
    group.updateMatrixWorld(true);
    // El brazo del gancho apunta de verdad a la cuerda
    if (s.ropeDir) {
      rope.copy(s.ropeDir); chest.getWorldQuaternion(q1).invert(); t1.copy(rope).applyQuaternion(q1).normalize();
      A[1].up.quaternion.setFromUnitVectors(DOWN, t1); A[1].fore.rotation.x = 0; A[1].up.updateMatrixWorld(true);
    }
    A[1].palm.getWorldPosition(handW);
    // Telas
    origin.copy(s.pos); back.set(0, 0, -1).applyQuaternion(chest.getWorldQuaternion(q1)); chest.getWorldPosition(mid).sub(origin);
    clothV.lerp(vel, 1 - Math.exp(-12 * dt)); wind.copy(clothV).multiplyScalar(-1.7).addScaledVector(back, 2.2);
    if (wind.length() > 75) wind.setLength(75);
    for (const c of [cape, ...tails]) {
      if (!c.init) { c.pos.forEach((p, i) => { c.anchor[i % c.cols].getWorldPosition(p).sub(origin); p.y -= Math.floor(i / c.cols) * c.seg; p.addScaledVector(back, 0.1); c.old[i].copy(p); }); c.init = true; }
      if (dt > 0) simCloth(c, dt, 3 + s.speed * 0.45);
      drawCloth(c); c.mesh.visible = group.visible && !!(c === cape ? suit.cape : suit.scarf);
    }
  }
  function kick(type, k = 1) {
    if (type === 'jump') { S.sq = -4.2; }
    else if (type === 'launch') { flipT = 0; flips = k > 1 ? 2 : 1; flipDur = k > 1 ? 1.0 : 0.72; S.sq = -4.5; }
    else if (type === 'throw') { throwT = 0; }
    else if (type === 'land') { if (k > 20 && vel.length() > 7 && !still) rollT = 0; S.sq = clamp(k * 0.2, 1.2, 6); S.y = -clamp(k * 0.08, 0.5, 2.6); S.chest = clamp(k * 0.12, 0, 4); }
  }
  return { group, hand: handW, update, kick, skin: skin4 };
};
