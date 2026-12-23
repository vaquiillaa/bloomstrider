// Bucle principal: entrada, cámara, simulación, dibujo y calidad adaptativa.
globalThis.GAME_NAME = 'Bloomstrider'; // provisional: cambia solo esta línea (y el <title>)

globalThis.startGame = async function startGame(THREE, addons) {
  const { mix, sat, clamp, damp } = {
    mix: (a, b, t) => a + (b - a) * t,
    sat: (x) => Math.max(0, Math.min(1, x)),
    clamp: (x, a, b) => Math.max(a, Math.min(b, x)),
    damp: (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt),
  };
  const Q = new URLSearchParams(location.search);
  // Un portátil con pantalla táctil sigue teniendo ratón como puntero principal: no activa el modo móvil.
  const touch = Q.has('touch') || matchMedia('(hover: none) and (pointer: coarse)').matches;
  const small = touch;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

  // ---------- Render ----------
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.autoClear = false;
  document.body.prepend(renderer.domElement);
  const canvas = renderer.domElement;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xb9808c, 30, 760);
  const camera = new THREE.PerspectiveCamera(65, 1, 0.3, 1400);
  const art = createArt(THREE, addons, { small: true });
  const painter = art.createPainter(renderer);
  const { sun, hemi } = art.addLights(scene);
  sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -115, right: 115, top: 115, bottom: -115, near: 1, far: 520 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.35;
  const sky = art.makeSky();
  sky.scale.setScalar(4);
  sky.frustumCulled = false;
  scene.add(sky);
  hemi.color.set(0x9fb2f0); hemi.groundColor.set(0x6a6250);
  const view = createView(THREE, art, addons, scene, { small });

  // Calidad adaptativa: q es la escala del dibujo de la escena; el filtro de pincel disimula la diferencia.
  const quality = { q: small ? 1.5 : 0.9, min: small ? 0.75 : 0.5, max: small ? 2 : 1, ms: 14, wait: 2, fps: 60 };
  // Antes que perder nitidez se dibuja menos hierba y las sombras van a la mitad de fotogramas
  const fields = [];
  // El tamaño manda el lienzo, no la ventana: al girar el iPhone innerWidth llega tarde y la imagen se quedaba estirada
  const view2d = { w: 0, h: 0, r: 0 };
  function applyQuality() {
    const { w, h } = view2d, r = small ? Math.min(devicePixelRatio || 1, quality.q > 1 ? 2 : 1.5) : 1; // en el móvil, letras y runas nítidas
    if (r !== view2d.r) { view2d.r = r; renderer.setPixelRatio(r); }
    renderer.setSize(w, h, false);
    painter.setSize(w, h, quality.q, clamp(h / 700, 0.6, 1));
    if (!fields.length) scene.traverse((m) => { if (m.userData.full) fields.push(m); });
    quality.d = small ? 1 : mix(0.35, 1, sat((quality.q - 0.65) / 0.25));
    for (const m of fields) m.count = Math.ceil(m.userData.full * quality.d);
    renderer.shadowMap.autoUpdate = quality.d > 0.9;
  }
  function resize() {
    const w = view2d.w = canvas.clientWidth || innerWidth, h = view2d.h = canvas.clientHeight || innerHeight;
    scrollTo(0, 0);
    applyQuality();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    menu?.resize(w, h);
  }
  function adapt(rawDt) {
    if (rawDt > 0.25) return;
    quality.ms = mix(quality.ms, rawDt * 1000, 0.06);
    quality.fps = 1000 / quality.ms;
    quality.wait -= rawDt;
    if (quality.wait > 0) return;
    let q = quality.q;
    // Con refresco a 57-60 Hz el fotograma ya dura 16,7-17,6 ms: solo cuenta como lento lo que pasa de ahí
    if (quality.ms > 18.7) { q = Math.max(quality.min, q - 0.1); quality.max = Math.max(quality.min, Math.min(quality.max, q + 0.1)); }
    else if (quality.ms < 18) q = Math.min(quality.max, q + 0.05);
    quality.wait = q < quality.q ? 1.2 : 5;
    if (q !== quality.q) { quality.q = q; applyQuality(); }
  }

  // ---------- Mundo y jugador ----------
  const PH = PHYS, T = PH.TUNE;
  const titan = WORLD.sky ? createWhale({ ring: WORLD.RING, alt: WORLD.ALT }) : createTitan({ height: WORLD.height, ring: WORLD.RING });
  const titanView = createTitanView(THREE, art, addons, scene, view, titan, { small });
  const nature = createNature(THREE, art, addons, scene, view, titan, { small });
  if (WORLD.sky) scene.traverse((m) => { if (m.userData.full) m.visible = false; }); // la hierba del valle queda bajo las nubes
  const solids = [...WORLD.statics, ...titan.pieces];
  const P = PH.makePlayer(WORLD.spawn);
  const fight = createFight({ P, titan, height: WORLD.height });
  const audio = createAudio();
  let store = null; try { store = localStorage; } catch (_) { /* marco sin permiso para guardar */ }
  const progress = createProgress(PH.TUNE, fight.RULES, store || { getItem: () => null, setItem() {} });
  let trail = 0xffe2cd, trailT = 0;
  fight.skipBasics = progress.S.runs > 0; if (fight.skipBasics) fight.hint = 6;
  const wear = (k) => { view.hero.skin(k.c, k.id); view.rope.color(k.c[4]); trail = k.c[5]; };
  wear(progress.skin());

  // ---------- Entrada ----------
  const inp = { mx: 0, my: 0, hook: false, grip: false, jump: false, yaw: Math.PI / 2, pitch: -0.12 };
  const keys = new Set();
  const sens = 0.0023;
  const state = { mode: 'menu', t: 0, slow: 1, slowT: 0, shake: 0, target: null, targetT: 0, kb: false, lookT: 9, holdT: 0, fov: 65, dist: 9, facing: [-1, 0, 0], camP: new THREE.Vector3(), bot: null };
  const live = document.getElementById('live');
  const say = (s) => { live.textContent = s; };
  const lock = () => { if (!touch && !state.bot) { const r = canvas.requestPointerLock?.(); r?.catch?.(() => { state.noLock = true; }); if (!canvas.requestPointerLock) state.noLock = true; } }; // sin captura de ratón se puede mirar igual moviéndolo

  const menu = createMenu(THREE, art, addons, { touch, still, say, small,
    play() { audio.start(); if (state.mode === 'end') restart(); state.mode = 'play'; lock(); },
    resume() { state.mode = 'play'; lock(); },
    restart() { restart(); state.mode = 'play'; lock(); },
    home() { restart(); state.mode = 'menu'; },
    // Cambiar de titán recarga la página: cada uno trae su mundo
    nextTitan() { const l = WORLD.sky ? 'colossus' : 'whale', q = new URLSearchParams(location.search); store?.setItem('titanwake_level', l); q.set('titan', l); location.search = q; },
    mute: () => audio.toggle(),
    pause,
    input: inp, progress, wear,
  });
  function pause() {
    if (state.mode !== 'play') return;
    state.mode = 'pause';
    keys.clear(); inp.hook = inp.grip = inp.hookM = inp.gripM = false; inp.mx = inp.my = 0;
    document.exitPointerLock?.();
  }
  // Corte suave cuando el jugador cambia de sitio de golpe
  const fade = document.getElementById('fade');
  function cut(face) {
    fade.animate([{ opacity: 1 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], { duration: 750, easing: 'ease-out' });
    if (face) { inp.yaw = Math.atan2(P.p[0] - face[0], P.p[2] - face[2]); inp.pitch = fight.phase === 1 ? 0.12 : -0.15; }
    state.camD = undefined; state.see = 0;
  }
  function restart() {
    fight.reset();
    titanView.reset();
    cut();
    inp.yaw = Math.PI / 2; inp.pitch = -0.05;
  }

  addEventListener('keydown', (e) => {
    if (e.repeat) { if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); return; }
    if (e.code === 'KeyM') audio.toggle();
    if (state.mode !== 'play') { menu.key(e); return; }
    if (e.code === 'Escape' || e.code === 'KeyP') return pause();
    keys.add(e.code);
    if (/^(Arrow|KeyE$|KeyF$)/.test(e.code)) { state.kb = true; e.preventDefault(); }
    if (e.code === 'Space') { inp.jump = true; e.preventDefault(); }
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); audio.suspend(true); } else audio.suspend(false); });
  document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement) state.noLock = false; else if (!touch && !state.bot) pause(); });
  if (!touch) {
    addEventListener('mousemove', (e) => {
      if (state.mode === 'play' && (document.pointerLockElement || state.noLock)) {
        if (e.movementX || e.movementY) state.lookT = 0;
        inp.yaw -= e.movementX * sens;
        inp.pitch = Math.max(-1.35, Math.min(1.35, inp.pitch - e.movementY * sens));
      }
    });
    addEventListener('mousedown', (e) => {
      if (state.mode !== 'play') return;
      if (!document.pointerLockElement) lock();
      state.kb = false;
      if (e.button === 0) inp.hookM = true;
      if (e.button === 2) inp.gripM = true;
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) inp.hookM = false; if (e.button === 2) inp.gripM = false; });
  }
  addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- Simulación ----------
  const look = [0, 0, 0], wish = [0, 0, 0];
  function readInput(dt) {
    if (!touch) {
      const k = (...c) => c.some((x) => keys.has(x));
      inp.mx = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0);
      inp.my = (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0);
      inp.grip = k('ShiftLeft', 'ShiftRight', 'KeyQ') || !!inp.gripM;
      inp.hook = k('KeyE', 'KeyF') || !!inp.hookM;
      keyLook((k('ArrowLeft') ? 1 : 0) - (k('ArrowRight') ? 1 : 0), (k('ArrowUp') ? 1 : 0) - (k('ArrowDown') ? 1 : 0), dt);
    }
    else { // táctil: si no tocas la cámara, también acompaña sola
      if (inp.yaw !== state.yaw1) { state.lookT = 0; state.holdT = 1.6; }
      state.kb = true; keyLook(0, 0, dt); state.yaw1 = inp.yaw;
    }
    state.bot?.(inp, GAME);
    const cy = Math.cos(inp.yaw), sy = Math.sin(inp.yaw), cp = Math.cos(inp.pitch);
    look[0] = -sy * cp; look[1] = Math.sin(inp.pitch); look[2] = -cy * cp;
    let l = Math.hypot(inp.mx, inp.my); l = l > 1 ? 1 / l : 1;
    wish[0] = (-sy * inp.my + cy * inp.mx) * l; wish[2] = (-cy * inp.my - sy * inp.mx) * l;
  }
  // Sin ratón: las flechas giran la cámara y, si no las tocas, avanza mirando sola hacia el siguiente objetivo
  const turn = [0, 0];
  function keyLook(x, y, dt) {
    state.lookT += dt;
    if (x || y) { state.lookT = 0; state.holdT = 1.6; } else state.holdT = (state.holdT || 0) - dt;
    turn[0] = damp(turn[0], x * 2.7, 14, dt); turn[1] = damp(turn[1], y * 1.7, 14, dt);
    inp.yaw += turn[0] * dt; inp.pitch = clamp(inp.pitch + turn[1] * dt, -1.35, 1.35);
    if (!state.kb || state.holdT > 0 || state.lookT < 1 || !(inp.my > 0 || P.rope || !P.on) || fight.phase > 4) return;
    let to = null, bd = 1e9;
    for (const n of fight.active()) { const d = PH.sub(fight.nodePos(n), P.p), l = PH.len(d); if (l < bd) { bd = l; to = d; } }
    if (!to) return;
    const body = titan.byName.body, lb = PH.toLocal(body, P.p), low = fight.phase === 1 || fight.phase === 4;
    if (Math.abs(lb[0]) > 7 || !state.side) state.side = lb[0] < 0 ? -1 : 1; // no cambia de lado al cruzar el centro
    const side = state.side;
    if (titan.fly && fight.phase === 4 && lb[1] > -4 && P.on) to = PH.dirToWorld(body, [-lb[0] * 0.03, -0.1, 1]); // la boca se ataca desde el morro
    else if (low && lb[1] > -4 && Math.abs(lb[0]) < 30) to = PH.dirToWorld(body, [side, -0.3, 0]); // patas y corazón: bajar por el costado
    else if (!low && bd > 16 && lb[1] < 8 && Math.abs(lb[2]) < 45) { // lomo y cabeza: subir por el costado, no por la barriga
      to = P.on && !P.on.isGround ? PH.dirToWorld(body, P.belly ? [side, 0.3, 0] : [-side, 1, 0]) : PH.sub(PH.toWorld(body, [side * 19, 12, 0]), P.p);
    }
    const dy = Math.atan2(-to[0], -to[2]) - inp.yaw, h = Math.hypot(to[0], to[2]);
    const s = 1 - Math.exp(-(P.on ? 2.2 : 3.4) * dt);
    if (h > 3) inp.yaw += Math.atan2(Math.sin(dy), Math.cos(dy)) * s;
    inp.pitch += (clamp(Math.atan2(to[1], h), -0.6, 0.8) - inp.pitch) * s * 0.8;
  }
  // El salto desde la cuerda se curva hacia el nudo si ya vas más o menos hacia él (con ratón, algo menos)
  let home = null;
  function homing(h) {
    if (P.events.some((e) => e.type === 'launch' || e.type === 'release')) {
      home = null;
      let bd = 65;
      if ((fight.phase === 1 || fight.phase === 4)) for (const n of fight.active()) {
        const d = PH.sub(fight.nodePos(n), P.p), l = PH.len(d);
        if (l < bd && PH.dot(PH.norm(P.v), PH.norm(d)) > (state.kb ? 0.1 : 0.6)) { bd = l; home = { n, t: 1.6 }; }
      }
    }
    if (!home) return;
    if (P.on || P.rope || (home.t -= h) < 0 || fight.broken.has(home.n.id)) { home = null; return; }
    const d = PH.sub(fight.nodePos(home.n), P.p), sp = Math.max(30, PH.len(P.v)), k = 1 - Math.exp(-6 * h);
    P.v = PH.scale(PH.norm(PH.add(PH.scale(PH.norm(P.v), 1 - k), PH.scale(PH.norm(d), k))), sp);
  }
  function pickTarget() {
    const c = camera.position;
    state.target = knotInSight() || PH.findHook(solids, [c.x, c.y, c.z], look, P.p, T.range, state.kb);
  }
  // En el lomo y la cabeza el gancho va directo al nudo que tengas a la vista
  function knotInSight() {
    if (fight.phase !== 2 && fight.phase !== 3) return null;
    let best = null, bd = T.range;
    for (const n of fight.active()) {
      const d = PH.sub(fight.nodePos(n), P.p), l = PH.len(d);
      if (l < 9 || l > bd || PH.dot(PH.norm([d[0], 0, d[2]]), PH.norm([look[0], 0, look[2]])) < (state.kb ? 0.2 : 0.86)) continue;
      const hit = PH.raycast(solids, P.p, PH.norm(d), l + 4);
      if (hit && hit.piece.hook && PH.len(PH.sub(hit.p, fight.nodePos(n))) < n.r + 2.5) { bd = l; best = { piece: hit.piece, la: PH.toLocal(hit.piece, hit.p), p: hit.p, t: hit.t, knot: true }; }
    }
    return best;
  }
  let hookWas = false;
  function simulate(dt) {
    readInput(dt); fight.see(inp.yaw);
    if (fight.now && state.slowT <= 0) { state.slow = 0.35; state.slowT = 0.1; } // la primera vez el tiempo se frena justo cuando hay que soltar
    state.targetT -= dt;
    if ((inp.hook && !hookWas) || (state.targetT <= 0 && !P.rope)) { pickTarget(); state.targetT = 0.07; }
    hookWas = inp.hook;
    const n = Math.max(1, Math.ceil(dt * 90)), h = dt / n;
    for (let i = 0; i < n; i++) {
      titan.update(h);
      const c = fight.control(inp.hook, inp.grip);
      const pr = Math.hypot(P.p[0], P.p[2]), ow = pr > 427 && P.on ? (wish[0] * P.p[0] + wish[2] * P.p[2]) / pr : 0;
      if (ow > 0) { wish[0] -= P.p[0] / pr * ow; wish[2] -= P.p[2] / pr * ow; }
      PH.step(P, { wish, look, hook: c.hook, target: state.target, grip: c.grip, jump: inp.jump }, h, solids, WORLD.height);
      inp.jump = false;
      homing(h);
      // Borde del valle: las montañas no se pueden cruzar
      const r = Math.hypot(P.p[0], P.p[2]), out = r > 430 ? (P.v[0] * P.p[0] + P.v[2] * P.p[2]) / r : 0;
      if (r > 430 && !P.on) {
        const ux = P.p[0] / r, uz = P.p[2] / r;
        P.p[0] = ux * 430; P.p[2] = uz * 430;
        if (out > 0) { P.v[0] -= ux * out * 1.4; P.v[2] -= uz * out * 1.4; }
      }
      fight.update(h);
    }
  }

  // ---------- Sucesos → efectos ----------
  const tmp = new THREE.Vector3(), eye = new THREE.Vector3();
  function events() {
    for (const e of P.events) {
      if (e.type === 'attach') { view.hero.kick('throw'); audio.play('hook'); view.fx.burst(V3(e.p), { n: 8, size: 0.32, speed: 6, color: 0xffd98a }); }
      if (e.type === 'launch') { view.hero.kick('launch', e.perfect ? 2 : 1); audio.play(e.perfect ? 'perfect' : 'launch'); state.kick = e.perfect ? 1 : 0.6; view.fx.burst(V3(P.p), { n: e.perfect ? 22 : 10, size: 0.6, speed: 9, color: trail }); }
      if (e.type === 'jump') { audio.play('jump'); view.hero.kick('jump'); }
      if (e.type === 'land' && e.speed > 4) view.hero.kick('land', e.speed);
      if (e.type === 'release') audio.play('release');
      if (e.type === 'hookfail') audio.play('fail');
      if (e.type === 'land' && e.speed > 9) { audio.play('land', sat(e.speed / 40)); view.fx.burst(V3(P.p), { n: 6 + Math.min(10, e.speed * 0.25), size: 0.26, speed: 5, up: 1.2, life: 0.6 }); state.shake = Math.max(state.shake, sat(e.speed / 60) * 0.5); }
    }
    P.events.length = 0;
    for (const e of titan.s.events) {
      const d = Math.hypot(e.p[0] - P.p[0], e.p[1] - P.p[1], e.p[2] - P.p[2]);
      const k = e.power / (1 + d / 45);
      state.shake = Math.max(state.shake, Math.min(1.6, k * 0.8));
      audio.play(e.type === 'stomp' ? 'stomp' : 'step', sat(k * 0.8));
      view.fx.ring(V3(e.p), 11, 0xe8c79a);
      if (e.type === 'stomp') view.birds.scatter();
    }
    for (const e of [...titan.s.events, ...fight.events]) fight.on?.(e);
    titan.s.events.length = 0;
    for (const e of fight.events) {
      if (e.type === 'heal') state.prize = progress.rescue({ time: fight.time, falls: fight.falls, hits: fight.hits, clouds: fight.clouds, whale: !!WORLD.sky });
      titanView.event(e); audio.event(e); menu.event(e);
      if (e.slow) { state.slow = e.slow; state.slowT = e.slowT || 0.35; }
      if (e.shake) state.shake = Math.max(state.shake, e.shake);
      if (e.type === 'learned') audio.play('perfect');
      if (e.type === 'down') cut(titan.byName[fight.phase === 1 ? 'body' : 'head'].pos);
      if (e.type === 'end') { state.mode = 'end'; document.exitPointerLock?.(); }
    }
    fight.events.length = 0;
  }

  // ---------- Cámara ----------
  const camDir = new THREE.Vector3(), hand = new THREE.Vector3(), anchor = new THREE.Vector3();
  const healPos = new THREE.Vector3(), healAim = new THREE.Vector3(), healQ = new THREE.Quaternion();
  let healA = null;
  // Mientras el titán florece la cámara se aparta y lo rodea: es el momento que hay que ver entero
  function healCamera(dt) {
    const k = fight.heal, e = k * k * (3 - 2 * k), b = titan.byName.body.pos;
    healA ??= Math.atan2(camera.position.z - b[2], camera.position.x - b[0]);
    const a = healA + (still ? 0 : e * 1.5), far = (camera.aspect < 1 ? 1.75 : 1) * mix(84, 146, e);
    healPos.set(b[0] + Math.cos(a) * far, 0, b[2] + Math.sin(a) * far);
    healPos.y = Math.max(WORLD.height(healPos.x, healPos.z) + 5, b[1] + mix(-28, 34, e));
    const hd = titan.byName.head.pos;
    healAim.set(mix(b[0], hd[0], 0.32 * e), b[1] + mix(-6, 10, e), mix(b[2], hd[2], 0.32 * e));
    camera.position.lerp(healPos, 1 - Math.exp(-2.6 * dt));
    healQ.copy(camera.quaternion);
    camera.up.set(0, 1, 0); camera.lookAt(healAim);
    camera.quaternion.slerpQuaternions(healQ, camera.quaternion.clone(), 1 - Math.exp(-5 * dt));
    camera.fov = state.fov = damp(state.fov, 58, 2, dt);
    camera.updateProjectionMatrix();
    // El jugador vuelve a mirar hacia la cabeza cuando recupera el control
    inp.yaw = Math.atan2(-(hd[0] - b[0]), -(hd[2] - b[2])); inp.pitch = -0.16;
  }
  function moveCamera(dt) {
    if (fight.phase === 5) { art.see.value.w = 0; return healCamera(dt); }
    healA = null;
    const roped = !!P.rope, vRel = P.v, sp = Math.hypot(vRel[0], vRel[1], vRel[2]);
    const portrait = camera.aspect < 1;
    state.kick = damp(state.kick || 0, 0, 2.2, dt);
    const wide = sat((camera.aspect - 1.8) / 0.8); // móvil tumbado: menos gran angular, para que el héroe y el titán se vean grandes
    const base = portrait ? 76 : mix(64, 55, wide);
    state.fov = damp(state.fov, base + sat((sp - 14) / 50) * mix(24, 17, wide) + state.kick * 7, 5, dt);
    state.dist = damp(state.dist, (fight.phase === 6 ? 13 : P.on ? 8.5 : 10.5) + sat(sp / 70) * 4, 3.5, dt);
    camera.fov = state.fov;
    // El objetivo sigue al jugador exactamente (así no tiembla sobre el titán) y solo suaviza el cambio de altura del punto de mira
    state.lift = damp(state.lift ?? 1.5, P.on && P.steep ? 0.6 : 1.7, 5, dt);
    eye.set(P.p[0], P.p[1] + state.lift, P.p[2]);
    camDir.set(look[0], look[1], look[2]);
    // La cámara nunca se pega al jugador ni da saltos: se acerca con suavidad hasta un mínimo y lo que tape se hace transparente
    const back = [-look[0], -look[1], -look[2]], far = state.dist;
    const hit = PH.raycast(solids, [eye.x, eye.y, eye.z], back, far + 0.8);
    const d = hit ? clamp(hit.t - 0.8, 5.5, far) : far;
    state.camD = damp(state.camD ?? d, d, d < (state.camD ?? d) ? 9 : 3, dt);
    state.see = damp(state.see || 0, hit && hit.t < state.camD + 0.8 ? 1 : 0, 12, dt);
    camera.position.copy(eye).addScaledVector(camDir, -state.camD);
    const gh = WORLD.height(camera.position.x, camera.position.z) + 0.6;
    if (camera.position.y < gh) camera.position.y = gh;
    camera.up.set(0, 1, 0);
    camera.lookAt(tmp.copy(camera.position).add(camDir));
    // Balanceo lateral con la cuerda y temblor de los pasos
    const side = vRel[0] * Math.cos(inp.yaw) - vRel[2] * Math.sin(inp.yaw);
    state.roll = damp(state.roll || 0, roped ? -side * 0.0035 : 0, 4, dt);
    state.shake = damp(state.shake, 0, 3.2, dt);
    const k = still ? 0 : state.shake, t = state.t;
    camera.rotateZ(state.roll + Math.sin(t * 41) * k * 0.012);
    camera.rotateX(Math.sin(t * 37 + 1) * k * 0.014);
    camera.position.y += Math.sin(t * 47) * k * 0.28;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    tmp.copy(eye).applyMatrix4(camera.matrixWorldInverse);
    art.see.value.set(tmp.x, tmp.y, tmp.z, state.see);
  }

  // ---------- Dibujo del jugador ----------
  const heroState = { pos: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), facing: new THREE.Vector3(-1, 0, 0), vel: new THREE.Vector3(), mode: 'idle', ropeDir: null, speed: 0 };
  const ropeDir = new THREE.Vector3();
  function drawHero(dt) {
    const s = heroState, v = P.v, sp = Math.hypot(v[0], v[1], v[2]), hs = Math.hypot(v[0], v[2]);
    const n = P.on ? P.n : [0, 1, 0];
    s.up.set(n[0], n[1], n[2]);
    s.pos.set(P.p[0], P.p[1], P.p[2]).addScaledVector(s.up, -T.R);
    s.vel.set(v[0], v[1], v[2]); s.speed = sp;
    if (P.on && P.steep) s.facing.set(-n[0], 0, -n[2]).normalize();
    else if (hs > 1.5) s.facing.set(v[0] / hs, 0, v[2] / hs);
    s.mode = P.on ? (P.gripping ? 'hang' : P.steep ? 'climb' : sp > 0.8 ? 'run' : 'idle') : P.rope ? 'swing' : 'air';
    s.ropeDir = null;
    if (P.rope) {
      const a = PH.toWorld(P.rope.piece, P.rope.la);
      anchor.set(a[0], a[1], a[2]); hand.set(P.p[0], P.p[1] + 0.5, P.p[2]);
      ropeDir.copy(anchor).sub(hand).normalize(); s.ropeDir = ropeDir;
    }
    s.look = look; s.shaking = fight.shaking > 0;
    view.hero.update(s, dt);
    if (!P.on && sp > 26 && state.mode === 'play' && (trailT -= dt) < 0) { trailT = 0.05; view.fx.burst(s.pos, { n: 1, size: 0.3, speed: 1.5, up: 0.5, life: 0.7, color: trail }); } // estela
    hand.copy(view.hero.hand);
    view.rope.update(P.rope ? hand : null, P.rope ? anchor : null, dt, 1);
    const tg = state.target;
    view.marker.update(!P.rope && tg && state.mode === 'play' ? V3(PH.toWorld(tg.piece, tg.la)) : null, camera, state.t);
  }

  // ---------- Bucle ----------
  const pv = new THREE.Vector3(), birdC = new THREE.Vector3();
  let last = performance.now();
  function frame(now) {
    const raw = Math.max(0, (now - last) / 1000); last = now;
    adapt(raw);
    if (canvas.clientWidth !== view2d.w || canvas.clientHeight !== view2d.h) resize();
    tick(Math.min(raw, 0.05));
  }
  function tick(dt) {
    if (state.slowT > 0) { state.slowT -= dt; } else state.slow = damp(state.slow, 1, 6, dt);
    const paused = state.mode === 'pause';
    const sdt = paused ? 0 : dt * state.slow;
    state.t += sdt; art.time.value = state.t;
    if (state.mode === 'play') simulate(sdt);
    else if (!paused) { titan.update(sdt); fight.idle?.(sdt); if (P.on) P.p = PH.toWorld(P.on, P.lp); }
    events();
    if (state.mode === 'play' || paused) moveCamera(sdt);
    else (art.see.value.w = 0, menu.cinematic)(camera, state.mode, titan, state.t, dt, P);
    drawHero(sdt || 1e-4);
    pv.set(P.p[0], P.p[1], P.p[2]);
    const hd = titan.byName.head.pos;
    birdC.set(hd[0], hd[1] + 8, hd[2]);
    view.update(sdt, state.t, pv, camera);
    view.birds.update(sdt, birdC);
    nature.update(state.t, camera, titanView.storm);
    titanView.update(sdt, state.t, fight);
    view.fx.update(sdt);
    // Clima: tormenta con la corrupción, cielo limpio al curarse
    const st = titanView.storm;
    sky.material.uniforms.uStorm.value = st * 0.62;
    scene.fog.color.setRGB(mix(0.80, 0.25, st), mix(0.46, 0.27, st), mix(0.38, 0.42, st));
    sun.intensity = mix(4.0, 3.5, st); hemi.intensity = mix(2.1, 1.9, st);
    sky.position.copy(camera.position);
    const f = state.mode === 'play' || paused ? pv : birdC;
    const tx = 230 / 2048;
    sun.target.position.set(Math.round(f.x / tx) * tx, Math.round((f.y * (WORLD.sky ? 1 : 0.6)) / tx) * tx, Math.round(f.z / tx) * tx);
    sun.position.copy(sun.target.position).add(tmp.set(128, 168, -108));
    audio.update(dt, { speed: Math.hypot(P.v[0], P.v[1], P.v[2]), air: !P.on, mode: state.mode, storm: st, phase: fight.phase, health: fight.hp, bloom: titanView.bloom });
    menu.update(dt, { mode: state.mode, fight, P, camera, target: state.target, fps: quality.fps });
    renderer.setRenderTarget(painter.target);
    renderer.clear();
    renderer.render(scene, camera);
    if ((state.odd = !state.odd)) renderer.shadowMap.needsUpdate = true;
    painter.draw(camera, mix(1, 0.55, st));
    menu.draw(renderer);
  }

  addEventListener('resize', resize);
  resize();
  globalThis.GAME = { P, titan, fight, state, inp, view, titanView, camera, quality, tick, renderer, menu, scene, solids, pause, restart, audio, look, progress, wear };
  tick(0.016);
  // Compila todos los materiales (también los ocultos) antes de quitar la pantalla de carga: sin tirones al aparecer
  renderer.setRenderTarget(painter.target);
  await renderer.compileAsync(scene, camera);
  last = performance.now();
  if (!Q.has('manual')) renderer.setAnimationLoop(frame);
};
