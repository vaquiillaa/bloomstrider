// Interfaz completa en 3D pintado: menús en piedras talladas, HUD, pistas y controles táctiles.
(() => {
  'use strict';

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const mix = (a, b, t) => a + (b - a) * t;
  const damp = (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt);
  const FONT = 'Caprasimo, Georgia, serif';

  const RUNE_STROKES = [
    [[0, -1, 0, 1], [0, -0.3, 0.7, -0.9], [0, 0.2, 0.7, -0.4]],
    [[0, -1, 0, 1], [-0.6, -0.5, 0, -1], [0.6, -0.5, 0, -1]],
    [[-0.5, -1, -0.5, 1], [-0.5, -0.5, 0.6, 0], [0.6, 0, -0.5, 0.55]],
    [[-0.5, -1, 0.5, 1], [0.5, -1, -0.5, 1]],
    [[0, -1, 0.65, 0], [0.65, 0, 0, 1], [0, 1, -0.65, 0], [-0.65, 0, 0, -1]],
    [[-0.5, 1, -0.5, -1], [-0.5, -1, 0.55, 0.2], [0.55, 0.2, 0.55, 1]],
    [[0, -1, 0, 1], [-0.6, -0.4, 0.6, 0.4]],
    [[-0.55, -1, -0.55, 1], [0.55, -1, 0.55, 1], [-0.55, 0, 0.55, 0]],
    [[0, -1, 0, 1], [0, -0.8, 0.65, -0.15], [0, 0.05, -0.65, 0.7]],
    [[-0.55, -1, 0.55, -1], [0, -1, 0, 1], [-0.45, 0.4, 0.45, 0.4]],
    [[-0.6, 0.9, 0, -0.95], [0, -0.95, 0.6, 0.9], [-0.35, 0.2, 0.35, 0.2]],
    [[0, -1, 0, 1], [-0.6, -0.7, 0, -0.15], [0.6, -0.7, 0, -0.15]],
  ];

  const CTRL_DESKTOP = [
    ['W A S D', L('moverse y trepar')],
    [L('Flechas o ratón'), L('mirar')],
    [L('E o clic (mantener)'), L('gancho · en el titán, agarrarse')],
    [L('Soltar E o clic'), L('salir volando')],
    [L('Espacio'), L('saltar')],
    ['Esc', L('pausa')],
  ];
  const CTRL_TOUCH = [
    [L('Pulgar izquierdo'), L('moverse')],
    [L('Arrastrar a la derecha'), L('mirar')],
    [L('Gancho (mantener)'), L('gancho · en el titán, agarrarse')],
    [L('Soltar Gancho'), L('salir volando')],
    [L('Salto'), L('saltar')],
  ];
  // Tutorial: [qué hacer, con qué (teclado), con qué (táctil)]
  const HINTS = {
    move: [L('Camina hacia el titán'), 'W A S D', L('Pulgar izquierdo')],
    look: [L('Mira a tu alrededor'), L('Flechas o ratón'), L('Arrastra a la derecha')],
    jump: [L('Salta'), L('Espacio'), L('Botón Salto')],
    hook: [L('Mira a una roca y cuélgate'), L('Mantén E o clic'), L('Mantén Gancho')],
    launch: [L('Balancéate y suelta al subir'), L('Suelta E o clic'), L('Suelta Gancho')],
    chain: [L('Otra vez: cuélgate y suelta al subir'), L('Mantén y suelta'), L('Mantén y suelta')],
    knot: [L('Lánzate contra un nudo morado'), L('Cuélgate cerca y suelta hacia él'), L('Cuélgate cerca y suelta hacia él')],
    climb: [L(globalThis.WORLD.sky ? 'Engánchate a ella: la cuerda te sube' : 'Engánchate a su costado: la cuerda te sube'), L('Mantén E o clic'), L('Mantén Gancho')],
    rip: [L('Arranca el nudo'), L('Mantén E o clic'), L('Mantén Gancho')],
    dive: globalThis.WORLD.sky ? [L('Colócate en el aire, delante'), L('Entra en su boca'), L('Entra en su boca')] : [L('Baja por su costado y lánzate al corazón'), L('Cuélgate cerca y suelta hacia él'), L('Cuélgate cerca y suelta hacia él')],
  };
  const HOLD = [L('Mantén E o clic'), L('Mantén Gancho')], LET = [L('Suelta E o clic'), L('Suelta Gancho')];

  function readSafeArea() {
    const out = { top: 0, right: 0, bottom: 0, left: 0 };
    if (typeof document === 'undefined' || !document.body) return out;
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;' +
      'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
    document.body.appendChild(el);
    const cs = getComputedStyle(el);
    out.top = parseFloat(cs.paddingTop) || 0;
    out.right = parseFloat(cs.paddingRight) || 0;
    out.bottom = parseFloat(cs.paddingBottom) || 0;
    out.left = parseFloat(cs.paddingLeft) || 0;
    el.remove();
    return out;
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function splitTitle(name) {
    const s = String(name || 'Bloomstrider');
    return s.length > 9 ? [s.slice(0, 5), s.slice(5)] : [s];
  }

  function wrapLines(ctx, text, maxW) {
    const words = String(text).split(/\s+/), lines = [];
    let line = '';
    for (let i = 0; i < words.length; i++) {
      const test = line ? line + ' ' + words[i] : words[i];
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = words[i]; }
      else line = test;
    }
    if (line) lines.push(line);
    return lines;
  }

  globalThis.createMenu = function createMenu(THREE, art, addons, opts = {}) {
    const touch = !!opts.touch;
    const still = !!opts.still;
    const say = opts.say || (() => {});
    const input = opts.input || { mx: 0, my: 0, hook: false, grip: false, jump: false, yaw: 0, pitch: 0 };
    const safe = readSafeArea();

    let W = globalThis.innerWidth || 1280;
    let H = globalThis.innerHeight || 720;
    let dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    let muted = false;
    try { muted = localStorage.getItem('titanwake_muted') === '1'; } catch (_) {}

    // ---------- Escena y cámara UI (1 unidad = 1 px CSS en z = 0) ----------
    const uiScene = new THREE.Scene();
    const uiCam = new THREE.PerspectiveCamera(30, W / H, 50, 4000);
    const TAN15 = Math.tan(15 * Math.PI / 180);
    const pxX = (sx) => sx - W * 0.5;
    const pxY = (sy) => H * 0.5 - sy;

    const keyL = new THREE.DirectionalLight(0xffe1b8, 2.65);
    keyL.position.set(-0.55, 0.65, 1.0);
    const rimL = new THREE.DirectionalLight(0xb27dff, 2.15);
    rimL.position.set(0.88, -0.42, -0.25);
    const hemiL = new THREE.HemisphereLight(0xd9ccf5, 0x6b517a, 0.95);
    uiScene.add(keyL, rimL, hemiL);

    const gMenu = new THREE.Group(), gCtrl = new THREE.Group(), gPause = new THREE.Group();
    const gShrine = new THREE.Group(), gEnd = new THREE.Group(), gHud = new THREE.Group(), gTouch = new THREE.Group();
    uiScene.add(gShrine, gMenu, gCtrl, gPause, gEnd, gHud, gTouch);

    // ---------- Geometría 3D tallada (piedras rotas a mano con facetas) ----------
    function makeStonePoly(w, h, seed, isMenhir = false) {
      art.setSeed(seed * 173 + 29);
      const hw = w * 0.5, hh = h * 0.5;
      const r = () => art.rnd();
      const pts = [];

      if (isMenhir) {
        // Menhir: más ancho abajo, cima rota irregular, esquinas descantilladas, un lado inclinado (13 vértices)
        const slantDir = seed % 2 === 0 ? 1 : -1;
        const botL = -hw * (0.97 + r() * 0.02);
        const botR = hw * (0.97 + r() * 0.02);
        const topL = -hw * (0.76 + (slantDir < 0 ? 0.06 : 0) + r() * 0.05);
        const topR = hw * (0.76 + (slantDir > 0 ? 0.06 : 0) + r() * 0.05);
        const cX = Math.min(w * 0.08, h * 0.11), cY = Math.min(h * 0.08, w * 0.11);

        pts.push([topR, hh * (0.86 + r() * 0.04) - cY]);
        pts.push([topR - cX * (0.7 + r() * 0.5), hh * (0.90 + r() * 0.05)]);
        pts.push([hw * (0.16 + r() * 0.14), hh * (0.97 + r() * 0.025)]);
        pts.push([-hw * (0.20 + r() * 0.14), hh * (0.91 + r() * 0.05)]);
        pts.push([topL + cX * (0.6 + r() * 0.5), hh * (0.87 + r() * 0.04)]);
        pts.push([topL, hh * (0.83 + r() * 0.04) - cY]);
        pts.push([mix(topL, botL, 0.52) - hw * (r() * 0.03), hh * ((r() - 0.5) * 0.18)]);
        pts.push([botL, -hh * (0.92 - r() * 0.03) + cY * 0.7]);
        pts.push([botL + cX * (0.6 + r() * 0.4), -hh * (0.97 + r() * 0.02)]);
        pts.push([hw * ((r() - 0.5) * 0.24), -hh * (0.98 + r() * 0.015)]);
        pts.push([botR - cX * (0.5 + r() * 0.5), -hh * (0.96 + r() * 0.02)]);
        pts.push([botR, -hh * (0.91 - r() * 0.03) + cY * 0.7]);
        pts.push([mix(botR, topR, 0.48) + hw * ((r() - 0.35) * 0.035), hh * ((r() - 0.5) * 0.18)]);
      } else {
        // Piedra rota a mano: 10-13 vértices, esquinas descantilladas, un lado inclinado
        const slantRight = (seed % 2) === 0;
        const slantAmt = Math.min(w * (0.055 + r() * 0.035), h * 0.40);
        const slantTopIn = (seed % 4) < 2;
        const rTop = hw * (0.97 - (slantRight && slantTopIn ? slantAmt / hw : 0));
        const rBot = hw * (0.97 - (slantRight && !slantTopIn ? slantAmt / hw : 0));
        const lTop = -hw * (0.97 - (!slantRight && slantTopIn ? slantAmt / hw : 0));
        const lBot = -hw * (0.97 - (!slantRight && !slantTopIn ? slantAmt / hw : 0));

        const chipXBase = Math.min(w * 0.072, h * 0.32);
        const chipYBase = Math.min(h * 0.24, w * 0.085);
        const ch = (mul = 1) => [chipXBase * (0.55 + r() * 0.8) * mul, chipYBase * (0.55 + r() * 0.8) * mul];
        const [trX, trY] = ch(1.0);
        const [tlX, tlY] = ch(1.0);
        const [blX, blY] = ch(0.95);
        const [brX, brY] = ch(1.05);

        const tY_r = hh * (0.95 + (r() - 0.5) * 0.06);
        const tY_l = hh * (0.95 + (r() - 0.5) * 0.06);
        const bY_l = -hh * (0.95 + (r() - 0.5) * 0.06);
        const bY_r = -hh * (0.95 + (r() - 0.5) * 0.06);

        pts.push([rTop, tY_r - trY]);
        pts.push([rTop - trX, tY_r]);
        const nTop = 1 + (seed % 2);
        for (let i = 0; i < nTop; i++) {
          const f = (i + 1) / (nTop + 1);
          const tx = mix(rTop - trX, lTop + tlX, f) + (r() - 0.5) * w * 0.05;
          const ty = hh * (0.92 + r() * 0.07);
          pts.push([tx, ty]);
        }
        pts.push([lTop + tlX, tY_l]);
        pts.push([lTop, tY_l - tlY]);
        if (h > 55 || seed % 3 !== 0) {
          pts.push([mix(lTop, lBot, 0.45 + r() * 0.15) - hw * (r() * 0.025), hh * ((r() - 0.5) * 0.24)]);
        }
        pts.push([lBot, bY_l + blY]);
        pts.push([lBot + blX, bY_l]);
        pts.push([mix(lBot + blX, rBot - brX, 0.35 + r() * 0.3), -hh * (0.92 + r() * 0.07)]);
        pts.push([rBot - brX, bY_r]);
        pts.push([rBot, bY_r + brY]);
        if (h > 55 || seed % 3 !== 1) {
          pts.push([mix(rBot, rTop, 0.45 + r() * 0.15) + hw * (r() * 0.025), hh * ((r() - 0.5) * 0.24)]);
        }
      }
      return pts;
    }

    function polySpanAtY(poly, y) {
      let minX = 1e9, maxX = -1e9;
      const n = poly.length;
      for (let i = 0; i < n; i++) {
        const a = poly[i], b = poly[(i + 1) % n];
        if ((a[1] <= y && b[1] >= y) || (b[1] <= y && a[1] >= y)) {
          const dy = b[1] - a[1];
          if (Math.abs(dy) < 1e-5) {
            if (a[0] < minX) minX = a[0]; if (a[0] > maxX) maxX = a[0];
            if (b[0] < minX) minX = b[0]; if (b[0] > maxX) maxX = b[0];
          } else {
            const x = a[0] + (b[0] - a[0]) * ((y - a[1]) / dy);
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
          }
        }
      }
      return minX < maxX ? [minX, maxX] : [-1, 1];
    }

    function canvasSpan(poly, w, h, cw, ch, cyNorm, bandNorm = 0.04, marginFrac = 0.105) {
      if (!poly) return [cw * marginFrac, cw * (1 - marginFrac)];
      const ys = [cyNorm - bandNorm, cyNorm, cyNorm + bandNorm];
      let xL = -1e9, xR = 1e9;
      for (let i = 0; i < ys.length; i++) {
        const y3 = (0.5 - clamp(ys[i], 0.05, 0.95)) * h;
        const [a, b] = polySpanAtY(poly, y3);
        if (a > xL) xL = a;
        if (b < xR) xR = b;
      }
      const pad = cw * marginFrac;
      const cl = clamp((xL / w + 0.5) * cw + pad, cw * 0.08, cw * 0.48);
      const cr = clamp((xR / w + 0.5) * cw - pad, cw * 0.52, cw * 0.92);
      return cr > cl + 12 ? [cl, cr] : [cw * 0.12, cw * 0.88];
    }

    function makeStoneGeo(w, h, depth, seed, poly) {
      art.setSeed(seed * 313 + 7);
      const n = poly.length;
      let cx = 0, cy = 0;
      for (let i = 0; i < n; i++) { cx += poly[i][0]; cy += poly[i][1]; }
      cx /= n; cy /= n;

      const bev = Math.min(depth * 0.44, Math.min(w, h) * 0.082);
      const front = [], rim = [], back = [];
      for (let i = 0; i < n; i++) {
        const px = poly[i][0], py = poly[i][1];
        const dx = px - cx, dy = py - cy, dist = Math.hypot(dx, dy) || 1;
        const bAmt = bev * (0.72 + art.rnd() * 0.55);
        const fScale = Math.max(0.55, (dist - bAmt) / dist);
        const fz = (art.rnd() - 0.5) * 1.1;
        front.push([cx + dx * fScale, cy + dy * fScale, fz]);

        const rScale = 0.99 + art.rnd() * 0.025;
        const rz = -depth * (0.30 + art.rnd() * 0.16);
        rim.push([cx + dx * rScale, cy + dy * rScale, rz]);

        const bkScale = 0.96 + art.rnd() * 0.06;
        back.push([cx + dx * bkScale, cy + dy * bkScale, -depth]);
      }

      const pos = [], nor = [], uv = [];
      const uvOf = (x, y) => [clamp(x / w + 0.5, 0.012, 0.988), clamp(y / h + 0.5, 0.012, 0.988)];
      const pushTri = (a, b, c, flat, nOverride, uvA, uvB, uvC) => {
        let nx = 0, ny = 0, nz = 1;
        if (nOverride) {
          nx = nOverride[0]; ny = nOverride[1]; nz = nOverride[2];
        } else if (flat) {
          const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
          const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
          nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx;
          const L = Math.hypot(nx, ny, nz) || 1;
          nx /= L; ny /= L; nz /= L;
        }
        const ua = uvA || uvOf(a[0], a[1]);
        const ub = uvB || uvOf(b[0], b[1]);
        const uc = uvC || uvOf(c[0], c[1]);
        pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
        uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
      };

      const fCenter = [cx, cy, 0.5];
      const bCenter = [cx, cy, -depth];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        // Cara frontal ligeramente cincelada
        const fnx = (art.rnd() - 0.5) * 0.04, fny = (art.rnd() - 0.5) * 0.04;
        const fl = Math.hypot(fnx, fny, 1);
        pushTri(fCenter, front[i], front[j], false, [fnx / fl, fny / fl, 1 / fl]);

        // Facetas del bisel frontal (captan luz cálida y contra violeta)
        pushTri(front[i], rim[i], rim[j], true);
        pushTri(front[i], rim[j], front[j], true);

        // Facetas del grosor lateral (muestrean piedra exterior del borde)
        const urI = uvOf(rim[i][0], rim[i][1]), urJ = uvOf(rim[j][0], rim[j][1]);
        pushTri(rim[i], back[i], back[j], true, null, urI, urI, urJ);
        pushTri(rim[i], back[j], rim[j], true, null, urI, urJ, urJ);

        // Tapa trasera
        pushTri(bCenter, back[j], back[i], false, [0, 0, -1], urJ, urJ, urI);
      }

      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      return g;
    }

    function makePebbleGeo(rad, depth, seed) {
      const g = new THREE.SphereGeometry(rad, 20, 14);
      const pos = g.attributes.position, uv = g.attributes.uv;
      const hd = depth * 0.5, s1 = seed * 4.13, s2 = seed * 6.77;
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const u = x / rad, v = y / rad;
        const n = art.noise(u * 2.3 + s1, v * 2.3 + s2, (z / rad) * 1.4) - 0.5;
        const k = 1 + n * 0.14;
        x *= k; y *= k;
        z = (z / rad) * hd * (z > 0 ? 0.72 : 1.0) - hd * 0.72 + n * 1.6;
        pos.setXYZ(i, x, y, z);
        uv.setXY(i, clamp(x / (rad * 2) + 0.5, 0.02, 0.98), clamp(y / (rad * 2) + 0.5, 0.02, 0.98));
      }
      g.computeVertexNormals();
      return g;
    }

    function makeMaskTex(c) {
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.NoColorSpace;
      t.anisotropy = 4;
      return t;
    }

    // ---------- Material de piedra: estado encendido ciruela 0x35233f + letras doradas/crema ----------
    const COL_GOLD = new THREE.Color(0xffd27a);
    const COL_CREAM = new THREE.Color(0xfff0cf);

    function makeStoneMat(map, emMap, opacity = 1, darkLit = false) {
      const uSweep = { value: 0 };
      const uGlow = { value: 0 };
      const uWave = { value: 0 };
      const uDark = { value: darkLit ? 1 : 0 };
      const uTextCol = { value: COL_GOLD.clone() };
      const m = new THREE.MeshStandardMaterial({
        map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: emMap,
        emissiveIntensity: 1.0,
        roughness: 0.9,
        metalness: 0.03,
        transparent: true,
        opacity,
      });
      m.userData.u = { uSweep, uGlow, uWave, uDark, uTextCol };
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uSweep = uSweep;
        sh.uniforms.uGlow = uGlow;
        sh.uniforms.uWave = uWave;
        sh.uniforms.uDark = uDark;
        sh.uniforms.uTextCol = uTextCol;
        sh.fragmentShader = sh.fragmentShader
          .replace(
            '#include <common>',
            '#include <common>\nuniform float uSweep,uGlow,uWave,uDark;\nuniform vec3 uTextCol;'
          )
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
            vec3 _emData = vec3(0.0);
            float _litF = 0.0;
            float _waveF = 0.0;
            #ifdef USE_EMISSIVEMAP
              _emData = texture2D(emissiveMap, vEmissiveMapUv).rgb;
              float _sw = 1.0 - smoothstep(uSweep - 0.24, uSweep + 0.08, vEmissiveMapUv.x);
              _waveF = smoothstep(uSweep - 0.28, uSweep - 0.03, vEmissiveMapUv.x) * (1.0 - smoothstep(uSweep - 0.02, uSweep + 0.16, vEmissiveMapUv.x)) * uWave;
              _litF = clamp(max(uDark, _sw * uGlow + _waveF * 0.65), 0.0, 1.0);
              vec3 _plum = vec3(0.036, 0.017, 0.050);
              diffuseColor.rgb = mix(diffuseColor.rgb, _plum, clamp(_emData.b * _litF, 0.0, 1.0));
              diffuseColor.rgb *= (1.0 - _emData.r * _litF * 0.88);
            #endif`
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#ifdef USE_EMISSIVEMAP
              float _emStr = clamp(max(uDark, _litF * max(uGlow, 0.85)) + _waveF * 0.45, 0.0, 1.45);
              vec3 _amber = vec3(1.0, 0.44, 0.07);
              float _halo = max(0.0, _emData.g - _emData.r * 0.55);
              totalEmissiveRadiance = (uTextCol * _emData.r * 1.18 + _amber * _halo * 0.56) * _emStr;
            #else
              totalEmissiveRadiance = vec3(0.0);
            #endif`
          );
      };
      m.customProgramCacheKey = () => 'ui_stone_v2';
      return m;
    }

    // ---------- Pintado de piedra, ajuste de texto, runas, musgo e iconos ----------
    function fitFontSize(ctx, text, maxW, maxSz, minSz = 11 * dpr) {
      let lo = Math.min(minSz, maxSz), hi = Math.max(minSz, maxSz);
      ctx.font = `400 ${Math.round(hi)}px ${FONT}`;
      if (ctx.measureText(text).width <= maxW) return hi;
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) * 0.5;
        ctx.font = `400 ${Math.round(mid)}px ${FONT}`;
        if (ctx.measureText(text).width <= maxW) lo = mid;
        else hi = mid;
      }
      return lo;
    }

    function fitWrappedText(ctx, text, maxW, maxH, maxSz, minSz = 11 * dpr, lineH = 1.2) {
      let sz = maxSz;
      for (let iter = 0; iter < 14; iter++) {
        ctx.font = `400 ${Math.round(sz)}px ${FONT}`;
        const lines = wrapLines(ctx, text, maxW);
        let maxLW = 0;
        for (let i = 0; i < lines.length; i++) {
          const lw = ctx.measureText(lines[i]).width;
          if (lw > maxLW) maxLW = lw;
        }
        const totH = lines.length * sz * lineH;
        if (maxLW <= maxW + 1 && totH <= maxH) return { sz, lines, maxLW };
        sz *= 0.89;
        if (sz <= minSz) {
          sz = minSz;
          ctx.font = `400 ${Math.round(sz)}px ${FONT}`;
          const fl = wrapLines(ctx, text, maxW);
          let fw = 0;
          for (let i = 0; i < fl.length; i++) fw = Math.max(fw, ctx.measureText(fl[i]).width);
          return { sz, lines: fl, maxLW: Math.min(fw, maxW) };
        }
      }
      ctx.font = `400 ${Math.round(sz)}px ${FONT}`;
      const fl = wrapLines(ctx, text, maxW);
      let fw = 0;
      for (let i = 0; i < fl.length; i++) fw = Math.max(fw, ctx.measureText(fl[i]).width);
      return { sz, lines: fl, maxLW: Math.min(fw, maxW) };
    }

    function drawRune(ctx, cx, cy, sz, idx) {
      const st = RUNE_STROKES[idx % RUNE_STROKES.length];
      ctx.beginPath();
      for (let i = 0; i < st.length; i++) {
        const s = st[i];
        ctx.moveTo(cx + s[0] * sz, cy + s[1] * sz);
        ctx.lineTo(cx + s[2] * sz, cy + s[3] * sz);
      }
      ctx.stroke();
    }

    function drawSingleCarvedRune(ctx, ectx, rx, ry, sz, ri, lw, emit = true) {
      ctx.lineCap = ectx.lineCap = 'round';
      ctx.lineJoin = ectx.lineJoin = 'round';
      ctx.lineWidth = lw;
      ctx.strokeStyle = 'rgba(233,201,160,0.72)';
      drawRune(ctx, rx + 1.0 * dpr, ry + 1.0 * dpr, sz, ri);
      ctx.strokeStyle = '#261730';
      drawRune(ctx, rx, ry, sz, ri);
      if (emit) {
        ectx.save();
        ectx.globalCompositeOperation = 'lighter';
        ectx.lineWidth = lw * 1.25;
        ectx.strokeStyle = '#00cc00';
        ectx.shadowColor = '#00ff00'; ectx.shadowBlur = 4.2 * dpr;
        drawRune(ectx, rx, ry, sz, ri);
        ectx.shadowBlur = 0;
        ectx.lineWidth = lw * 1.1;
        ectx.strokeStyle = '#ff0000';
        drawRune(ectx, rx, ry, sz, ri);
        ectx.restore();
      }
    }

    function drawRuneRow(ctx, ectx, x0, x1, y, sz, dprS, seed, withLine, emit = true) {
      const span = x1 - x0;
      if (span < sz * 4) return;
      const step = Math.max(sz * 2.8, 15 * dprS);
      const n = Math.max(3, Math.floor(span / step));
      const dx = span / n;
      ctx.lineCap = ectx.lineCap = 'round';
      ctx.lineJoin = ectx.lineJoin = 'round';

      if (withLine) {
        const ly = y + sz * 1.55;
        ctx.strokeStyle = 'rgba(233,201,160,0.62)'; ctx.lineWidth = 1.4 * dprS;
        ctx.beginPath(); ctx.moveTo(x0, ly + 1.1 * dprS); ctx.lineTo(x1, ly + 1.1 * dprS); ctx.stroke();
        ctx.strokeStyle = '#2e1e38'; ctx.lineWidth = 1.6 * dprS;
        ctx.beginPath(); ctx.moveTo(x0, ly); ctx.lineTo(x1, ly); ctx.stroke();
        if (emit) {
          ectx.save(); ectx.globalCompositeOperation = 'lighter';
          ectx.strokeStyle = '#00aa00'; ectx.lineWidth = 1.8 * dprS;
          ectx.shadowColor = '#00ff00'; ectx.shadowBlur = 3.5 * dprS;
          ectx.beginPath(); ectx.moveTo(x0, ly); ectx.lineTo(x1, ly); ectx.stroke();
          ectx.shadowBlur = 0;
          ectx.strokeStyle = '#ff0000'; ectx.lineWidth = 1.5 * dprS;
          ectx.beginPath(); ectx.moveTo(x0, ly); ectx.lineTo(x1, ly); ectx.stroke();
          ectx.restore();
        }
      }
      for (let i = 0; i < n; i++) {
        const rx = x0 + (i + 0.5) * dx;
        const ri = (seed * 7 + i * 5) % RUNE_STROKES.length;
        drawSingleCarvedRune(ctx, ectx, rx, y, sz, ri, 1.45 * dprS, emit);
      }
    }

    function drawSideRunes(ctx, ectx, innerL, innerR, textW, cy, sz, seed, emit = true) {
      const cx = (innerL + innerR) * 0.5;
      const avail = ((innerR - innerL) - textW) * 0.5;
      const gap = Math.max(8 * dpr, sz * 1.55);
      const step = Math.max(sz * 2.15, 11 * dpr);
      const count = avail >= gap + 3 * step ? 3 : avail >= gap + 2 * step ? 2 : 0;
      if (!count) return;
      const lw = clamp(sz * 0.25, 1.2 * dpr, 1.9 * dpr);
      for (let i = 0; i < count; i++) {
        const off = textW * 0.5 + gap + (i + 0.5) * step;
        const riL = (seed * 5 + i * 3) % RUNE_STROKES.length;
        const riR = (seed * 7 + i * 5 + 2) % RUNE_STROKES.length;
        drawSingleCarvedRune(ctx, ectx, cx - off, cy, sz, riL, lw, emit);
        drawSingleCarvedRune(ctx, ectx, cx + off, cy, sz, riR, lw, emit);
      }
    }

    function drawChiselText(ctx, ectx, text, cx, cy, sizePx, align = 'center', emit = true, inkColor = '#261730') {
      const f = `400 ${Math.round(sizePx)}px ${FONT}`;
      ctx.font = ectx.font = f;
      ctx.textAlign = ectx.textAlign = align;
      ctx.textBaseline = ectx.textBaseline = 'middle';
      const off = Math.max(1.0, 1.35 * dpr);

      // Labio inferior derecho claro + sombra superior izquierda + surco oscuro
      ctx.fillStyle = 'rgba(238,210,178,0.82)';
      ctx.fillText(text, cx + off, cy + off);
      ctx.fillStyle = 'rgba(24,14,34,0.46)';
      ctx.fillText(text, cx - off * 0.5, cy - off * 0.5);
      ctx.fillStyle = inkColor;
      ctx.fillText(text, cx, cy);

      if (emit) {
        ectx.save();
        ectx.globalCompositeOperation = 'lighter';
        ectx.fillStyle = '#00bb00';
        ectx.shadowColor = '#00ff00'; ectx.shadowBlur = Math.max(4 * dpr, sizePx * 0.24);
        ectx.fillText(text, cx, cy);
        ectx.shadowBlur = 0;
        ectx.fillStyle = '#ff0000';
        ectx.fillText(text, cx, cy);
        ectx.restore();
      }
    }

    function paintWornZone(ctx, ectx, cPoly, cw, ch) {
      let ccx = 0, ccy = 0;
      for (let i = 0; i < cPoly.length; i++) { ccx += cPoly[i][0]; ccy += cPoly[i][1]; }
      ccx /= cPoly.length; ccy /= cPoly.length;

      // Capas suaves emplumadas siguiendo la silueta (sin rectángulo de borde duro; respeta aspecto ancho/alto)
      const ar = cw / Math.max(1, ch);
      const buildInset = (scale, wob) => {
        const kxBase = ar > 1.5 ? (1 - (1 - scale) * Math.max(0.42, 1.35 / ar)) : (1 - (1 - scale) * 0.68);
        const kyBase = ar < 0.85 ? (1 - (1 - scale) * 0.58) : scale;
        const pts = [];
        for (let i = 0; i < cPoly.length; i++) {
          const a = cPoly[i], b = cPoly[(i + 1) % cPoly.length];
          for (let s = 0; s < 2; s++) {
            const px = s ? (a[0] + b[0]) * 0.5 : a[0];
            const py = s ? (a[1] + b[1]) * 0.5 : a[1];
            const jx = (art.rnd() - 0.5) * wob * (ar > 1.5 ? 0.5 : 0.8);
            const jy = (art.rnd() - 0.5) * wob;
            pts.push([ccx + (px - ccx) * (kxBase + jx), ccy + (py - ccy) * (kyBase + jy)]);
          }
        }
        return pts;
      };
      const traceSmooth = (c, pts) => {
        c.beginPath();
        const n = pts.length;
        const m0x = (pts[n - 1][0] + pts[0][0]) * 0.5;
        const m0y = (pts[n - 1][1] + pts[0][1]) * 0.5;
        c.moveTo(m0x, m0y);
        for (let i = 0; i < n; i++) {
          const p = pts[i], q = pts[(i + 1) % n];
          c.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) * 0.5, (p[1] + q[1]) * 0.5);
        }
        c.closePath();
      };

      // Capas suaves emplumadas siguiendo la silueta (sin rectángulo de borde duro)
      const layers = [
        { s: 0.91, wob: 0.055, a: 0.24, col: '#bca79e', ba: 0.28 },
        { s: 0.87, wob: 0.048, a: 0.34, col: '#c8b3a6', ba: 0.42 },
        { s: 0.83, wob: 0.038, a: 0.48, col: '#d2beae', ba: 0.65 },
        { s: 0.78, wob: 0.028, a: 0.62, col: '#d8c5b4', ba: 0.92 },
      ];
      const basePts = buildInset(0.86, 0.035);
      for (let l = 0; l < layers.length; l++) {
        const L = layers[l];
        const pts = buildInset(L.s, L.wob);
        ctx.save();
        ctx.globalAlpha = L.a;
        ctx.fillStyle = L.col;
        traceSmooth(ctx, pts);
        ctx.fill();
        ctx.restore();

        ectx.save();
        ectx.globalAlpha = L.ba;
        ectx.fillStyle = '#0000ff';
        traceSmooth(ectx, pts);
        ectx.fill();
        ectx.restore();
      }

      // Pinceladas radiales y emplumadas alrededor del contorno gastado
      const dabs = 44;
      const dabCols = ['#d9c7b6', '#c6b0a3', '#b59f98', '#dfcebd'];
      for (let i = 0; i < dabs; i++) {
        const p = basePts[i % basePts.length];
        const q = basePts[(i + 1) % basePts.length];
        const f = art.rnd();
        const bx = mix(p[0], q[0], f) + (art.rnd() - 0.5) * cw * 0.05;
        const by = mix(p[1], q[1], f) + (art.rnd() - 0.5) * ch * 0.05;
        const rx = (0.045 + art.rnd() * 0.065) * Math.min(cw, ch) + 8 * dpr;
        const ry = rx * (0.45 + art.rnd() * 0.45);
        const ang = Math.atan2(q[1] - p[1], q[0] - p[0]) + (art.rnd() - 0.5) * 0.55;

        const rg = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
        rg.addColorStop(0, dabCols[i % dabCols.length]);
        rg.addColorStop(1, 'rgba(204,183,168,0)');
        ctx.save();
        ctx.translate(bx, by); ctx.rotate(ang); ctx.scale(1, ry / rx);
        ctx.globalAlpha = 0.24 + art.rnd() * 0.22;
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill();
        ctx.restore();

        const bg = ectx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
        bg.addColorStop(0, 'rgba(0,0,255,0.45)');
        bg.addColorStop(1, 'rgba(0,0,255,0)');
        ectx.save();
        ectx.translate(bx, by); ectx.rotate(ang); ectx.scale(1, ry / rx);
        ectx.fillStyle = bg;
        ectx.beginPath(); ectx.arc(0, 0, rx, 0, Math.PI * 2); ectx.fill();
        ectx.restore();
      }
      ctx.globalAlpha = 1; ectx.globalAlpha = 1;
    }

    function drawMossStroke(ctx, x, y, len, ang, lw, col, alpha) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.globalAlpha = alpha;
      const mx = x + Math.cos(ang) * len * 0.55 + Math.sin(ang) * len * 0.14;
      const my = y + Math.sin(ang) * len * 0.55 - Math.cos(ang) * len * 0.14;
      const ex = x + Math.cos(ang) * len;
      const ey = y + Math.sin(ang) * len;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();
    }

    function paintStoneSurface(ctx, ectx, cw, ch, seed, healed, lightZone, poly, w, h) {
      art.setSeed(seed * 131 + 17);
      const gr = ctx.createLinearGradient(0, 0, cw * 0.85, ch);
      gr.addColorStop(0, '#857281');
      gr.addColorStop(0.55, '#6d5a6e');
      gr.addColorStop(1, '#584760');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, cw, ch);

      // Luces cálidas y pinceladas pintadas
      const wg = ctx.createRadialGradient(cw * 0.24, ch * 0.20, cw * 0.04, cw * 0.30, ch * 0.28, cw * 0.72);
      wg.addColorStop(0, 'rgba(178,140,124,0.52)');
      wg.addColorStop(1, 'rgba(178,140,124,0)');
      ctx.fillStyle = wg;
      ctx.fillRect(0, 0, cw, ch);
      art.strokes(ctx, cw, ch, 28, ['#b08a7a', '#957b88', '#503d58', '#c49d8a', '#6b586f'], cw * 0.16);

      const cPoly = poly
        ? poly.map(([px, py]) => [(px / w + 0.5) * cw, (0.5 - py / h) * ch])
        : null;

      // Zona gastada irregular emplumada bajo el texto (o disco radial suave en guijarros)
      if (lightZone && cPoly) {
        paintWornZone(ctx, ectx, cPoly, cw, ch);
      } else if (!lightZone) {
        const rad = Math.min(cw, ch) * 0.42;
        const bg = ectx.createRadialGradient(cw * 0.5, ch * 0.5, rad * 0.3, cw * 0.5, ch * 0.5, rad);
        bg.addColorStop(0, 'rgba(0,0,255,0.95)');
        bg.addColorStop(0.75, 'rgba(0,0,255,0.65)');
        bg.addColorStop(1, 'rgba(0,0,255,0)');
        ectx.fillStyle = bg;
        ectx.beginPath(); ectx.arc(cw * 0.5, ch * 0.5, rad, 0, Math.PI * 2); ectx.fill();
      }

      // Grietas talladas desde los bordes
      const cracks = [];
      const nCracks = cPoly ? (3 + Math.floor(art.rnd() * 3)) : 2;
      for (let i = 0; i < nCracks; i++) {
        let cx, cy;
        if (cPoly) {
          const ei = Math.floor(art.rnd() * cPoly.length);
          const a = cPoly[ei], b = cPoly[(ei + 1) % cPoly.length];
          const f = 0.15 + art.rnd() * 0.7;
          cx = mix(a[0], b[0], f); cy = mix(a[1], b[1], f);
        } else {
          const a = art.rnd() * Math.PI * 2;
          cx = cw * 0.5 + Math.cos(a) * cw * 0.46;
          cy = ch * 0.5 + Math.sin(a) * ch * 0.46;
        }
        const dx = (cw * 0.5 - cx) * 0.16 + (art.rnd() - 0.5) * cw * 0.08;
        const dy = (ch * 0.5 - cy) * 0.16 + (art.rnd() - 0.5) * ch * 0.08;
        const pts = [[cx, cy]];
        for (let s = 0; s < 4; s++) {
          cx += dx * (0.32 + art.rnd() * 0.32) + (art.rnd() - 0.5) * 7 * dpr;
          cy += dy * (0.32 + art.rnd() * 0.32) + (art.rnd() - 0.5) * 7 * dpr;
          pts.push([cx, cy]);
        }
        cracks.push(pts);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(218,190,166,0.34)'; ctx.lineWidth = 1.5 * dpr;
        ctx.beginPath(); pts.forEach((p, j) => j ? ctx.lineTo(p[0] + dpr, p[1] + dpr) : ctx.moveTo(p[0] + dpr, p[1] + dpr)); ctx.stroke();
        ctx.strokeStyle = 'rgba(38,23,50,0.72)'; ctx.lineWidth = 1.25 * dpr;
        ctx.beginPath(); pts.forEach((p, j) => j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke();
      }

      // Fleco pintado de musgo y briznas de hierba en el borde superior y grietas (sin discos planos)
      if (!cPoly) return;
      const MOSS = ['#5c8a3a', '#7fa23a', '#a9b83f'];
      const topSegs = [];
      for (let i = 0; i < cPoly.length; i++) {
        const a = cPoly[i], b = cPoly[(i + 1) % cPoly.length];
        const midY = (a[1] + b[1]) * 0.5;
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (segLen < 4 * dpr) continue;
        if (midY < ch * 0.28 || (healed && midY > ch * 0.78)) topSegs.push([a, b, midY > ch * 0.5]);
      }

      ctx.lineCap = 'round';
      const baseStrokes = healed ? 130 : Math.round(clamp(cw / (3.4 * dpr), 48, 105));
      if (topSegs.length) {
        // Agrupar el musgo en manchas irregulares a lo largo del borde superior
        const clusters = healed ? 7 : (3 + (seed % 3));
        const centers = [];
        for (let c = 0; c < clusters; c++) centers.push({ si: Math.floor(art.rnd() * topSegs.length), f: 0.1 + art.rnd() * 0.8, spread: 0.22 + art.rnd() * 0.38 });

        // 1. Sombra oscura debajo del fleco de musgo
        for (let i = 0; i < Math.round(baseStrokes * 0.55); i++) {
          const cl = centers[i % centers.length];
          const [a, b, isBot] = topSegs[cl.si];
          const f = clamp(cl.f + (art.rnd() - 0.5) * cl.spread * 2, 0.02, 0.98);
          const x = mix(a[0], b[0], f) + (art.rnd() - 0.5) * 4 * dpr;
          const y = mix(a[1], b[1], f) + (isBot ? -1.5 : 3.5) * dpr + art.rnd() * 3.5 * dpr;
          const len = (4 + art.rnd() * 9) * dpr;
          const ang = (isBot ? -Math.PI * 0.5 : Math.PI * 0.5) + (art.rnd() - 0.5) * 0.75;
          drawMossStroke(ctx, x, y, len, ang, (1.8 + art.rnd() * 2.0) * dpr, '#243517', 0.34 + art.rnd() * 0.18);
        }

        // 2. Docenas de pinceladas cortas y finas en 3 tonos, cayendo un poco sobre el borde
        for (let pass = 0; pass < 3; pass++) {
          const col = MOSS[pass];
          const count = Math.round(baseStrokes * (pass === 0 ? 0.44 : pass === 1 ? 0.36 : 0.24));
          for (let i = 0; i < count; i++) {
            const cl = centers[i % centers.length];
            const [a, b, isBot] = topSegs[cl.si];
            const f = clamp(cl.f + (art.rnd() - 0.5) * cl.spread * 2, 0.01, 0.99);
            const x = mix(a[0], b[0], f) + (art.rnd() - 0.5) * 4 * dpr;
            const y = mix(a[1], b[1], f) + (isBot ? -art.rnd() * 5 : (art.rnd() - 0.25) * 7) * dpr;
            const drape = art.rnd() > 0.28;
            const len = (drape ? (4.5 + art.rnd() * 10.5) : (3.5 + art.rnd() * 7)) * dpr;
            const ang = drape
              ? (isBot ? -Math.PI * 0.5 : Math.PI * 0.5) + (art.rnd() - 0.5) * 0.78
              : (isBot ? Math.PI * 0.5 : -Math.PI * 0.5) + (art.rnd() - 0.5) * 1.1;
            const lw = (1.0 + art.rnd() * (pass === 2 ? 1.1 : 1.7)) * dpr;
            drawMossStroke(ctx, x, y, len, ang, lw, col, 0.68 + art.rnd() * 0.28);
          }
        }

        // 3. Pequeños mechones de hierba sobresaliendo en el borde
        const tufts = healed ? 16 : 8;
        for (let t = 0; t < tufts; t++) {
          const cl = centers[t % centers.length];
          const [a, b, isBot] = topSegs[cl.si];
          const f = clamp(cl.f + (art.rnd() - 0.5) * cl.spread * 1.4, 0.04, 0.96);
          const bx = mix(a[0], b[0], f);
          const by = mix(a[1], b[1], f) + (isBot ? -2 : 2) * dpr;
          const blades = 3 + (t % 3);
          for (let k = 0; k < blades; k++) {
            const spread = (k - (blades - 1) * 0.5) * 0.34 + (art.rnd() - 0.5) * 0.14;
            const ang = (isBot ? -Math.PI * 0.5 : Math.PI * 0.5) + spread;
            const len = (6 + art.rnd() * 9) * dpr;
            drawMossStroke(ctx, bx, by, len, ang, (0.95 + art.rnd() * 0.9) * dpr, MOSS[(k + t) % 3], 0.82);
          }
          if (healed && art.rnd() > 0.38) {
            const fc = ['#ffd35c', '#ff8266', '#fff1dc', '#eb8fc2'][t % 4];
            for (let p = 0; p < 4; p++) {
              const pa = (p / 4) * Math.PI * 2 + art.rnd() * 0.5;
              drawMossStroke(ctx, bx, by + (isBot ? -2 : 3) * dpr, (2.2 + art.rnd() * 1.6) * dpr, pa, 1.5 * dpr, fc, 0.95);
            }
          }
        }
      }

      // Musgo creciendo a lo largo de las grietas
      for (let c = 0; c < cracks.length; c++) {
        const pts = cracks[c];
        const segs = Math.min(2, pts.length - 1);
        for (let s = 0; s < segs; s++) {
          const a = pts[s], b = pts[s + 1];
          const nStrokes = healed ? 12 : 7;
          for (let k = 0; k < nStrokes; k++) {
            const f = art.rnd();
            const x = mix(a[0], b[0], f) + (art.rnd() - 0.5) * 3 * dpr;
            const y = mix(a[1], b[1], f) + (art.rnd() - 0.5) * 3 * dpr;
            const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) + (art.rnd() - 0.5) * 1.5;
            const len = (3 + art.rnd() * 6) * dpr;
            drawMossStroke(ctx, x, y + 1.2 * dpr, len, ang, 1.3 * dpr, '#243517', 0.32);
            drawMossStroke(ctx, x, y, len, ang, (0.9 + art.rnd() * 1.0) * dpr, MOSS[k % 3], 0.72 + art.rnd() * 0.22);
          }
        }
      }
      ctx.globalAlpha = 1;
    }

    function drawCarvedIcon(ctx, ectx, icon, cx, cy, r) {
      const stroke = (c, ox, oy, lw, col, blur) => {
        c.save(); c.translate(cx + ox, cy + oy);
        c.strokeStyle = col;
        c.lineWidth = lw; c.lineCap = 'round'; c.lineJoin = 'round';
        if (blur) { c.shadowColor = '#00ff00'; c.shadowBlur = blur; }
        c.beginPath();
        if (icon === 'hook') {
          c.moveTo(0, r * 0.68); c.lineTo(0, -r * 0.55);
          c.moveTo(-r * 0.52, -r * 0.18); c.quadraticCurveTo(-r * 0.52, -r * 0.68, 0, -r * 0.65);
          c.quadraticCurveTo(r * 0.52, -r * 0.68, r * 0.52, -r * 0.18);
          c.moveTo(-r * 0.25, r * 0.35); c.lineTo(r * 0.25, r * 0.35);
        } else if (icon === 'jump') {
          c.moveTo(0, r * 0.62); c.lineTo(0, -r * 0.58);
          c.moveTo(-r * 0.48, -r * 0.1); c.lineTo(0, -r * 0.62); c.lineTo(r * 0.48, -r * 0.1);
          c.moveTo(-r * 0.32, r * 0.32); c.lineTo(0, 0.02 * r); c.lineTo(r * 0.32, r * 0.32);
        } else if (icon === 'grip') {
          for (let f = -1; f <= 1; f++) {
            c.moveTo(f * r * 0.34, r * 0.42);
            c.quadraticCurveTo(f * r * 0.44, -r * 0.25, f * r * 0.24, -r * 0.6);
          }
          c.moveTo(-r * 0.42, r * 0.42); c.quadraticCurveTo(0, r * 0.65, r * 0.42, r * 0.42);
        } else if (icon === 'pause') {
          c.moveTo(-r * 0.28, -r * 0.45); c.lineTo(-r * 0.28, r * 0.45);
          c.moveTo(r * 0.28, -r * 0.45); c.lineTo(r * 0.28, r * 0.45);
        } else if (icon === 'life') {
          c.moveTo(0, -r * 0.68); c.lineTo(r * 0.48, 0); c.lineTo(0, r * 0.68); c.lineTo(-r * 0.48, 0); c.closePath();
          c.moveTo(0, -r * 0.35); c.lineTo(0, r * 0.35);
        } else if (icon === 'arrow') {
          c.moveTo(-r * 0.5, r * 0.38); c.lineTo(0, -r * 0.58); c.lineTo(r * 0.5, r * 0.38);
          c.moveTo(0, -r * 0.52); c.lineTo(0, r * 0.52);
        }
        c.stroke(); c.restore();
      };
      const lw = Math.max(2.4, r * 0.19);
      stroke(ctx, 1.3 * dpr, 1.3 * dpr, lw, 'rgba(235,205,170,0.85)', 0);
      stroke(ctx, 0, 0, lw, '#261730', 0);
      ectx.save();
      ectx.globalCompositeOperation = 'lighter';
      stroke(ectx, 0, 0, lw * 1.25, '#00cc00', 5 * dpr);
      stroke(ectx, 0, 0, lw * 1.1, '#ff0000', 0);
      ectx.restore();
    }

    function createCanvasPair(w, h) {
      const cw = Math.max(32, Math.round(w * dpr)), ch = Math.max(32, Math.round(h * dpr));
      const [c, ctx] = art.cv(cw, ch);
      const [ec, ectx] = art.cv(cw, ch);
      ectx.fillStyle = '#000'; ectx.fillRect(0, 0, cw, ch);
      return { c, ctx, ec, ectx, cw, ch };
    }

    function paintStoneContent(buf, cfg) {
      const { ctx, ectx, cw, ch } = buf;
      ectx.globalCompositeOperation = 'source-over';
      ectx.fillStyle = '#000'; ectx.fillRect(0, 0, cw, ch);
      paintStoneSurface(ctx, ectx, cw, ch, cfg.seed || 1, !!cfg.healed, cfg.lightZone !== false, cfg.poly, cfg.w || cw / dpr, cfg.h || ch / dpr);

      const poly = cfg.poly, w = cfg.w || cw / dpr, h = cfg.h || ch / dpr;
      const span = (yNorm, band = 0.06, margin = 0.105) => canvasSpan(poly, w, h, cw, ch, yNorm, band, margin);
      const kind = cfg.kind || 'button';

      if (kind === 'button') {
        const [inL, inR] = span(0.50, 0.14, 0.11);
        const maxW = inR - inL;
        const maxSz = clamp(ch * 0.34, 13 * dpr, 23 * dpr);
        const fs = fitFontSize(ctx, cfg.label, maxW, maxSz, 11 * dpr);
        ctx.font = `400 ${Math.round(fs)}px ${FONT}`;
        const tw = ctx.measureText(cfg.label).width;
        const cx = (inL + inR) * 0.5;
        drawChiselText(ctx, ectx, cfg.label, cx, ch * 0.51, fs);
        const rSz = clamp(ch * 0.105, 4.2 * dpr, 6.2 * dpr);
        drawSideRunes(ctx, ectx, inL, inR, tw, ch * 0.51, rSz, cfg.seed || 3);
      } else if (kind === 'header') {
        const [inL, inR] = span(0.50, 0.14, 0.11);
        const maxW = inR - inL;
        const fs = fitFontSize(ctx, cfg.label, maxW, clamp(ch * 0.42, 16 * dpr, 29 * dpr), 12 * dpr);
        ctx.font = `400 ${Math.round(fs)}px ${FONT}`;
        const tw = ctx.measureText(cfg.label).width;
        const cx = (inL + inR) * 0.5;
        drawChiselText(ctx, ectx, cfg.label, cx, ch * 0.51, fs);
        drawSideRunes(ctx, ectx, inL, inR, tw, ch * 0.51, clamp(ch * 0.11, 4.5 * dpr, 6.5 * dpr), cfg.seed || 5);
      } else if (kind === 'monolith') {
        const lines = splitTitle(globalThis.GAME_NAME || 'Bloomstrider');
        const [topL, topR] = span(0.17, 0.04, 0.115);
        const rSz = clamp(Math.min(cw, ch) * 0.022, 4.2 * dpr, 6.2 * dpr);
        drawRuneRow(ctx, ectx, topL, topR, ch * 0.17, rSz, dpr, 11, true);

        const subText = L('Despierta al gigante');
        const [subL, subR] = span(0.73, 0.05, 0.11);
        const subSz = fitFontSize(ctx, subText, subR - subL, clamp(Math.min(cw * 0.072, ch * 0.068), 11 * dpr, 21 * dpr), 11 * dpr);

        if (lines.length > 1) {
          const [l1, r1] = span(0.36, 0.08, 0.11);
          const [l2, r2] = span(0.53, 0.08, 0.11);
          const maxH = ch * 0.155;
          const bigSz = Math.min(
            fitFontSize(ctx, lines[0], r1 - l1, maxH, 16 * dpr),
            fitFontSize(ctx, lines[1], r2 - l2, maxH, 16 * dpr)
          );
          const gapY = bigSz * 1.08;
          const midY = ch * 0.445;
          const y1 = midY - gapY * 0.5;
          const y2 = midY + gapY * 0.5;
          drawChiselText(ctx, ectx, lines[0], (l1 + r1) * 0.5, y1, bigSz);
          drawChiselText(ctx, ectx, lines[1], (l2 + r2) * 0.5, y2, bigSz);
          const subY = clamp(Math.max(ch * 0.72, y2 + bigSz * 0.68 + subSz * 0.75), ch * 0.69, ch * 0.76);
          drawChiselText(ctx, ectx, subText, (subL + subR) * 0.5, subY, subSz);
        } else {
          const [l0, r0] = span(0.45, 0.10, 0.11);
          const bigSz = fitFontSize(ctx, lines[0], r0 - l0, ch * 0.22, 18 * dpr);
          drawChiselText(ctx, ectx, lines[0], (l0 + r0) * 0.5, ch * 0.45, bigSz);
          drawChiselText(ctx, ectx, subText, (subL + subR) * 0.5, ch * 0.72, subSz);
        }
        const [botL, botR] = span(0.87, 0.04, 0.11);
        drawRuneRow(ctx, ectx, botL, botR, ch * 0.87, rSz, dpr, 23, false);
      } else if (kind === 'end') {
        const rSz = clamp(Math.min(cw, ch) * 0.022, 4.2 * dpr, 6 * dpr);
        const [topL, topR] = span(0.15, 0.04, 0.11);
        drawRuneRow(ctx, ectx, topL, topR, ch * 0.15, rSz, dpr, 31, true);

        const [tL, tR] = span(0.36, 0.09, 0.11);
        const titleFit = fitWrappedText(ctx, L('El titán ha despertado'), tR - tL, ch * 0.22, clamp(Math.min(cw * 0.072, ch * 0.12), 15 * dpr, 34 * dpr), 11 * dpr, 1.16);
        const yTitle = ch * 0.36;
        titleFit.lines.forEach((ln, i) => drawChiselText(ctx, ectx, ln, (tL + tR) * 0.5, yTitle + (i - (titleFit.lines.length - 1) * 0.5) * titleFit.sz * 1.16, titleFit.sz));

        const [sL, sR] = span(0.58, 0.05, 0.11);
        const sText = L('Lo has salvado en ') + (cfg.timeStr || '0:00');
        const sSz = fitFontSize(ctx, sText, sR - sL, clamp(Math.min(cw * 0.052, ch * 0.082), 12 * dpr, 22 * dpr), 11 * dpr);
        drawChiselText(ctx, ectx, sText, (sL + sR) * 0.5, ch * 0.58, sSz);

        const [s2L, s2R] = span(0.73, 0.06, 0.11);
        const subFit = fitWrappedText(ctx, (cfg.prize || L(globalThis.WORLD.sky ? 'El coloso camina en el valle.' : 'Una ballena vuela sobre las nubes.')), s2R - s2L, ch * 0.13, clamp(sSz * 0.86, 11 * dpr, 18 * dpr), 11 * dpr, 1.18);
        subFit.lines.forEach((ln, i) => drawChiselText(ctx, ectx, ln, (s2L + s2R) * 0.5, ch * 0.73 + (i - (subFit.lines.length - 1) * 0.5) * subFit.sz * 1.18, subFit.sz));

        const [botL, botR] = span(0.88, 0.04, 0.11);
        drawRuneRow(ctx, ectx, botL, botR, ch * 0.88, rSz * 0.92, dpr, 41, false);
      } else if (kind === 'controls') {
        const rows = touch ? CTRL_TOUCH : CTRL_DESKTOP;
        const [hL, hR] = span(0.135, 0.04, 0.11);
        const headSz = fitFontSize(ctx, L('Controles'), hR - hL, clamp(ch * 0.085, 16 * dpr, 28 * dpr), 12 * dpr);
        drawChiselText(ctx, ectx, L('Controles'), (hL + hR) * 0.5, ch * 0.135, headSz, 'center', false);
        const [r1L, r1R] = span(0.215, 0.03, 0.11);
        drawRuneRow(ctx, ectx, r1L, r1R, ch * 0.215, 4.5 * dpr, dpr, 53, true, false);

        const [bL, bR] = span(0.56, 0.24, 0.11);
        const colSplit = bL + (bR - bL) * 0.44;
        const maxL = colSplit - bL - 10 * dpr;
        const maxR = bR - (colSplit + 11 * dpr);
        const topY = ch * 0.295, stepY = (ch * 0.545) / rows.length;
        let fs = clamp(Math.min(cw * 0.032, stepY * 0.50), 11 * dpr, 16.5 * dpr);
        for (let iter = 0; iter < 8; iter++) {
          ctx.font = `400 ${Math.round(fs)}px ${FONT}`;
          let ok = true;
          for (let i = 0; i < rows.length; i++) {
            const kl = wrapLines(ctx, rows[i][0], maxL);
            const dl = wrapLines(ctx, rows[i][1], maxR);
            const maxLines = Math.max(kl.length, dl.length);
            if (maxLines * fs * 1.15 > stepY * 0.94) { ok = false; break; }
            for (let j = 0; j < kl.length; j++) if (ctx.measureText(kl[j]).width > maxL + 1) { ok = false; break; }
            for (let j = 0; j < dl.length; j++) if (ctx.measureText(dl[j]).width > maxR + 1) { ok = false; break; }
            if (!ok) break;
          }
          if (ok || fs <= 11 * dpr) break;
          fs = Math.max(11 * dpr, fs * 0.9);
        }
        ctx.font = `400 ${Math.round(fs)}px ${FONT}`;
        for (let i = 0; i < rows.length; i++) {
          const ry = topY + (i + 0.5) * stepY;
          const kl = wrapLines(ctx, rows[i][0], maxL);
          const dl = wrapLines(ctx, rows[i][1], maxR);
          kl.forEach((ln, j) => drawChiselText(ctx, ectx, ln, bL, ry + (j - (kl.length - 1) * 0.5) * fs * 1.14, fs, 'left', false, '#1b0f26'));
          dl.forEach((ln, j) => drawChiselText(ctx, ectx, ln, colSplit + 10 * dpr, ry + (j - (dl.length - 1) * 0.5) * fs * 1.14, fs, 'left', false, '#32223d'));
        }
        const [r2L, r2R] = span(0.90, 0.03, 0.11);
        drawRuneRow(ctx, ectx, r2L, r2R, ch * 0.90, 4.5 * dpr, dpr, 61, false, false);
      } else if (kind === 'tablet') {
        const hasSub = !!cfg.sub;
        const [inL, inR] = span(0.50, 0.16, 0.105);
        const maxW = inR - inL;
        const cx = (inL + inR) * 0.5;
        let widest = 0;
        if (hasSub) {
          const mainFit = fitWrappedText(ctx, cfg.label || '', maxW, ch * 0.36, cfg.big ? ch * 0.29 : clamp(Math.min(ch * 0.32, cw * 0.052), 11.5 * dpr, 21 * dpr), 11 * dpr, 1.14);
          widest = mainFit.maxLW;
          mainFit.lines.forEach((ln, i) => drawChiselText(ctx, ectx, ln, cx, ch * 0.36 + (i - (mainFit.lines.length - 1) * 0.5) * mainFit.sz * 1.14, mainFit.sz));
          if (cfg.big) { // en el altar la explicación puede ocupar dos líneas
            const f = fitWrappedText(ctx, cfg.sub, maxW, ch * 0.4, clamp(ch * 0.2, 12 * dpr, 16 * dpr), 11 * dpr, 1.12);
            f.lines.forEach((ln, i) => drawChiselText(ctx, ectx, ln, cx, ch * 0.68 + (i - (f.lines.length - 1) * 0.5) * f.sz * 1.12, f.sz));
            widest = maxW; // sin runas a los lados: el texto ocupa su sitio
          } else {
          const subSz = fitFontSize(ctx, cfg.sub, maxW, Math.min(mainFit.sz * 0.78, ch * 0.24), 11 * dpr);
          ctx.font = `400 ${Math.round(subSz)}px ${FONT}`;
          widest = Math.max(widest, ctx.measureText(cfg.sub).width);
          drawChiselText(ctx, ectx, cfg.sub, cx, ch * 0.71, subSz);
          }
        } else {
          const mainFit = fitWrappedText(ctx, cfg.label || '', maxW, ch * 0.66, clamp(Math.min(ch * 0.34, cw * 0.050), 11.5 * dpr, 21 * dpr), 11 * dpr, 1.16);
          widest = mainFit.maxLW;
          mainFit.lines.forEach((ln, i) => drawChiselText(ctx, ectx, ln, cx, ch * 0.51 + (i - (mainFit.lines.length - 1) * 0.5) * mainFit.sz * 1.16, mainFit.sz));
        }
        const rSz = clamp(ch * 0.095, 3.8 * dpr, 5.6 * dpr);
        drawSideRunes(ctx, ectx, inL, inR, widest, ch * 0.51, rSz, cfg.seed || 71);
      } else if (kind === 'progress') {
        const total = Math.max(1, cfg.total || 3), lit = clamp(cfg.lit || 0, 0, total);
        const [inL, inR] = span(0.50, 0.12, 0.095);
        const spanW = Math.max(20 * dpr, inR - inL);
        const step = spanW / total;
        const sz = clamp(Math.min(ch * 0.24, step * 0.30), 3.0 * dpr, 10 * dpr);
        const lw = clamp(sz * 0.24, 1.3 * dpr, 2.3 * dpr);
        ectx.lineCap = ectx.lineJoin = 'round';
        ectx.save();
        ectx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < total; i++) {
          const rx = inL + (i + 0.5) * step, ri = (cfg.phase || 1) * 3 + i;
          if (i < lit) {
            ectx.lineWidth = lw * 1.3; ectx.strokeStyle = '#00cc00';
            ectx.shadowColor = '#00ff00'; ectx.shadowBlur = 5 * dpr;
            drawRune(ectx, rx, ch * 0.5, sz, ri);
            ectx.shadowBlur = 0;
            ectx.lineWidth = lw * 1.15; ectx.strokeStyle = '#ff0000';
            drawRune(ectx, rx, ch * 0.5, sz, ri);
          } else {
            ectx.shadowBlur = 0;
            ectx.lineWidth = lw * 0.95; ectx.strokeStyle = 'rgba(255,0,0,0.34)';
            drawRune(ectx, rx, ch * 0.5, sz, ri);
          }
        }
        ectx.restore();
      } else if (kind === 'pebble') {
        if (cfg.cracked) {
          ctx.fillStyle = 'rgba(30,18,42,0.45)'; ctx.fillRect(0, 0, cw, ch);
          ctx.strokeStyle = '#1f1329'; ctx.lineWidth = 2.2 * dpr;
          ctx.beginPath(); ctx.moveTo(cw * 0.22, ch * 0.24); ctx.lineTo(cw * 0.48, ch * 0.5); ctx.lineTo(cw * 0.78, ch * 0.74);
          ctx.moveTo(cw * 0.48, ch * 0.5); ctx.lineTo(cw * 0.28, ch * 0.78); ctx.stroke();
        } else {
          drawCarvedIcon(ctx, ectx, cfg.icon || 'life', cw * 0.5, ch * 0.5, Math.min(cw, ch) * 0.3);
        }
      }
    }

    function createStone(parent, cfg) {
      const poly = cfg.pebble ? null : makeStonePoly(cfg.w, cfg.h, cfg.seed || 1, !!cfg.isMenhir);
      const fullCfg = { ...cfg, poly };
      const buf = createCanvasPair(cfg.w, cfg.h);
      paintStoneContent(buf, fullCfg);
      const map = art.tex(buf.c), emMap = makeMaskTex(buf.ec);
      const geo = cfg.pebble
        ? makePebbleGeo(cfg.w * 0.5, cfg.depth || 16, cfg.seed || 1)
        : makeStoneGeo(cfg.w, cfg.h, cfg.depth || 20, cfg.seed || 1, poly);
      const mat = makeStoneMat(map, emMap, cfg.opacity ?? 1, !!cfg.darkLit);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = mesh.receiveShadow = false;
      parent.add(mesh);

      const st = {
        ...fullCfg, buf, map, emMap, geo, mat, mesh,
        baseX: cfg.x || 0, baseY: cfg.y || 0, z: cfg.z || 0,
        rot: cfg.rot || 0, curY: cfg.y || 0, curZ: cfg.z || 0,
        sweep: 0, glow: cfg.initGlow || 0, wave: 0, litTarget: cfg.initGlow || 0,
        goldT: 0, pop: 0, enterT: 0, enterDelay: cfg.delay || 0,
        repaint(nextCfg) {
          Object.assign(st, nextCfg);
          paintStoneContent(st.buf, st);
          st.map.needsUpdate = true; st.emMap.needsUpdate = true;
        },
        triggerSweep(keepGlow) {
          st.sweep = 0; st.wave = 1;
          if (keepGlow !== undefined) st.litTarget = keepGlow;
        },
        dispose() {
          parent.remove(mesh);
          geo.dispose(); map.dispose(); emMap.dispose(); mat.dispose();
        },
      };
      mesh.position.set(st.baseX, st.baseY, st.z);
      mesh.rotation.z = st.rot;
      mat.userData.u.uSweep.value = (cfg.initGlow || cfg.darkLit) ? 1.4 : 0;
      mat.userData.u.uGlow.value = cfg.initGlow || (cfg.darkLit ? 1 : 0);
      return st;
    }

    // ---------- Flora 3D en el cairn (3 draw calls en total) ----------
    const FLORA_MAX = 160;
    const grassMat = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.85, transparent: true, opacity: 1 });
    const grassIM = new THREE.InstancedMesh(art.blade, grassMat, FLORA_MAX);
    const flowerGeo = (() => {
      const pts = [];
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2, b = a + 0.55;
        pts.push(0, 0, 0, Math.cos(a) * 4.2, Math.sin(a) * 4.2, 1.5, Math.cos(b) * 4.2, Math.sin(b) * 4.2, 1.5);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      g.computeVertexNormals();
      return g;
    })();
    const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.7, transparent: true, opacity: 1 });
    const flowerIM = new THREE.InstancedMesh(flowerGeo, flowerMat, FLORA_MAX);
    // Mechón pintado de flecos de musgo colgantes (reemplaza discos planos)
    const mossGeo = (() => {
      const pts = [];
      const blades = [
        [-2.8, 0.5, -4.6, -5.8, -1.6], [-1.3, 0.6, -2.0, -7.2, -0.3], [0.0, 0.7, 0.2, -6.5, 1.0],
        [1.4, 0.5, 2.3, -5.5, 2.4], [2.6, 0.4, 4.1, -4.6, 3.5], [-0.5, 0.8, -1.5, 3.8, 0.5], [0.9, 0.7, 2.2, 3.4, 1.8],
      ];
      for (let i = 0; i < blades.length; i++) {
        const [x0, y0, tx, ty, x1] = blades[i];
        pts.push(x0, y0, 0.2, x1, y0, 0.2, tx, ty, 1.2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      g.computeVertexNormals();
      return g;
    })();
    const mossMat = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.9, transparent: true, opacity: 1 });
    const mossIM = new THREE.InstancedMesh(mossGeo, mossMat, FLORA_MAX);
    [grassIM, flowerIM, mossIM].forEach((im) => { im.castShadow = im.receiveShadow = false; im.renderOrder = 2; im.count = 0; im.visible = false; uiScene.add(im); });

    const _dum = new THREE.Object3D(), _col = new THREE.Color();
    const floraData = { grass: [], flowers: [], moss: [] };
    let floraFade = 1;
    const GR_COLS = [0x5c8a3a, 0x7fa23a, 0xa9b83f];
    const FL_COLS = [0xffd35c, 0xff8264, 0xfff0dc, 0xeb8ac2];

    function sampleStoneEdge(st, top) {
      let lx = (art.rnd() - 0.5) * st.w * 0.82;
      let ly = top ? st.h * 0.46 : -st.h * 0.46;
      if (st.poly) {
        const segs = [];
        for (let i = 0; i < st.poly.length; i++) {
          const a = st.poly[i], b = st.poly[(i + 1) % st.poly.length];
          const my = (a[1] + b[1]) * 0.5;
          if (top ? my > st.h * 0.26 : my < -st.h * 0.26) segs.push([a, b]);
        }
        if (segs.length) {
          const [a, b] = segs[Math.floor(art.rnd() * segs.length)];
          const f = 0.08 + art.rnd() * 0.84;
          lx = mix(a[0], b[0], f);
          ly = mix(a[1], b[1], f);
        }
      }
      const cs = Math.cos(st.rot), sn = Math.sin(st.rot);
      return [st.baseX + lx * cs - ly * sn, st.baseY + lx * sn + ly * cs];
    }

    function buildFloraFor(stones, healed) {
      floraData.grass.length = floraData.flowers.length = floraData.moss.length = 0;
      art.setSeed(healed ? 909 : 404);
      const gi = floraData.grass, fi = floraData.flowers, mi = floraData.moss;
      for (let s = 0; s < stones.length; s++) {
        const st = stones[s];
        const nGrass = healed ? 14 : 6, nFlow = healed ? 10 : 3, nMoss = healed ? 12 : 7;
        for (let i = 0; i < nGrass && gi.length < FLORA_MAX; i++) {
          const top = healed ? i > nGrass * 0.45 : i % 3 === 0;
          const [x, y] = sampleStoneEdge(st, top);
          gi.push({ x, y: y + (art.rnd() - 0.5) * 4, z: st.z + 1.5 + art.rnd() * 3, sc: 13 + art.rnd() * 13, rz: st.rot + (art.rnd() - 0.5) * 0.5, ph: art.rnd() * 6.28, c: GR_COLS[i % GR_COLS.length] });
        }
        for (let i = 0; i < nFlow && fi.length < FLORA_MAX; i++) {
          const top = healed && i > nFlow * 0.45;
          const [x, y] = sampleStoneEdge(st, top);
          fi.push({ x, y: y + (art.rnd() - 0.5) * 5, z: st.z + 2.5 + art.rnd() * 3, sc: 0.72 + art.rnd() * 0.65, rz: art.rnd() * 6.28, c: FL_COLS[i % FL_COLS.length] });
        }
        for (let i = 0; i < nMoss && mi.length < FLORA_MAX; i++) {
          const top = healed ? i < nMoss * 0.7 : true;
          const [x, y] = sampleStoneEdge(st, top);
          mi.push({ x, y: y + (top ? 1 : -1), z: st.z + 1.2 + art.rnd() * 2, sc: 0.75 + art.rnd() * 0.85, rz: st.rot + (top ? 0 : Math.PI) + (art.rnd() - 0.5) * 0.3, c: GR_COLS[i % GR_COLS.length] });
        }
      }
      const apply = (im, arr, isGrass) => {
        im.count = arr.length; im.visible = arr.length > 0;
        for (let i = 0; i < arr.length; i++) {
          const d = arr[i];
          _dum.position.set(d.x, d.y, d.z);
          _dum.rotation.set(0, 0, d.rz || 0);
          _dum.scale.setScalar(d.sc);
          if (isGrass) _dum.scale.set(d.sc * 0.9, d.sc, d.sc * 0.5);
          _dum.updateMatrix();
          im.setMatrixAt(i, _dum.matrix);
          _col.setHex(d.c); im.setColorAt(i, _col);
        }
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      };
      apply(grassIM, gi, true); apply(flowerIM, fi, false); apply(mossIM, mi, false);
    }

    // ---------- Partículas doradas flotantes (1 draw call) ----------
    const PMAX = 56;
    const pPos = new Float32Array(PMAX * 3), pAlpha = new Float32Array(PMAX), pSize = new Float32Array(PMAX);
    const pPool = Array.from({ length: PMAX }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 8, vx: 0, vy: 20, ph: 0 }));
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    pGeo.setAttribute('aAlpha', new THREE.BufferAttribute(pAlpha, 1));
    pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
    const pMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: 'attribute float aAlpha,aSize;varying float vA;void main(){vA=aAlpha;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=aSize;gl_Position=projectionMatrix*mv;}',
      fragmentShader: 'varying float vA;void main(){float d=length(gl_PointCoord-.5)*2.;float a=1.0-smoothstep(0.0,1.0,d);a=a*a*vA;if(a<.01)discard;gl_FragColor=vec4(1.,.80,.36,a);}',
    });
    const sparkPoints = new THREE.Points(pGeo, pMat);
    sparkPoints.frustumCulled = false;
    uiScene.add(sparkPoints);
    let pCursor = 0;

    function spawnSpark(x, y, spreadX, count = 2) {
      if (still) return;
      for (let i = 0; i < count; i++) {
        const p = pPool[pCursor++ % PMAX];
        p.life = p.max = 0.7 + Math.random() * 0.75;
        p.x = x + (Math.random() - 0.5) * spreadX;
        p.y = y + (Math.random() - 0.5) * 18;
        p.z = 12 + Math.random() * 14;
        p.vx = (Math.random() - 0.5) * 14;
        p.vy = 24 + Math.random() * 28;
        p.ph = Math.random() * 6.28;
      }
    }

    // ---------- Viñetas (pausa y daño espinoso) ----------
    const vigGeo = new THREE.PlaneGeometry(2, 2);
    const pauseVig = new THREE.Mesh(vigGeo, new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { uA: { value: 0.45 } },
      vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: 'varying vec2 vU;uniform float uA;void main(){float d=length((vU-.5)*vec2(1.15,1.1));float a=mix(uA*.72,min(.85,uA*1.38),smoothstep(.15,.85,d));gl_FragColor=vec4(.11,.06,.19,a);}',
    }));
    pauseVig.renderOrder = -10; pauseVig.frustumCulled = false; pauseVig.visible = false;
    uiScene.add(pauseVig);

    const hurtVig = new THREE.Mesh(vigGeo, new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { uH: { value: 0 } },
      vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `varying vec2 vU;uniform float uH;
        void main(){vec2 p=vU-.5;float ang=atan(p.y,p.x);float d=length(p*vec2(1.35,1.35));
          float thorn=sin(ang*18.)*.045+sin(ang*31.+2.1)*.025+cos(ang*11.-1.)*.03;
          float m=smoothstep(.42+thorn,.82,d)*uH;
          vec3 col=mix(vec3(.24,.06,.30),vec3(.09,.02,.14),smoothstep(.5,.88,d));
          gl_FragColor=vec4(col,clamp(m*.92,0.,1.));}`,
    }));
    hurtVig.renderOrder = 5; hurtVig.frustumCulled = false; hurtVig.visible = false;
    uiScene.add(hurtVig);

    // ---------- Retícula tallada + flecha de borde + joystick táctil ----------
    function makeReticle() {
      const sz = Math.round(48 * dpr), [c, ctx] = art.cv(sz, sz);
      const m = sz * 0.5, r = sz * 0.34;
      ctx.lineCap = 'round';
      // Anillo irregular tallado: contorno oscuro + núcleo crema visible sobre cualquier fondo
      const ring = (col, lw) => {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          const rr = r * (1 + Math.sin(a * 5 + 0.7) * 0.045);
          const x = m + Math.cos(a) * rr, y = m + Math.sin(a) * rr;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.closePath(); ctx.stroke();
      };
      ring('#23152e', 5.2 * dpr);
      ring('#f6e7c8', 2.4 * dpr);
      ctx.fillStyle = '#23152e'; ctx.beginPath(); ctx.arc(m, m, 2.7 * dpr, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f6e7c8'; ctx.beginPath(); ctx.arc(m, m, 1.4 * dpr, 0, Math.PI * 2); ctx.fill();
      const t = art.tex(c);
      const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), mat);
      mesh.renderOrder = 4; gHud.add(mesh);
      return { mesh, mat, t, scale: 1 };
    }

    function makeRipRing() {
      const sz = Math.round(96 * dpr), [c, ctx] = art.cv(sz, sz);
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, sz, sz);
      const m = sz * 0.5, rad = sz * 0.37, rSz = sz * 0.064;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';

      ctx.strokeStyle = '#0000ff'; ctx.lineWidth = 4.6 * dpr;
      for (let i = 0; i < 12; i++) {
        const a = -Math.PI * 0.5 + (i / 12) * Math.PI * 2;
        drawRune(ctx, m + Math.cos(a) * rad, m + Math.sin(a) * rad, rSz, i);
      }
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#00cc00'; ctx.lineWidth = 2.6 * dpr;
      ctx.shadowColor = '#00ff00'; ctx.shadowBlur = 5 * dpr;
      for (let i = 0; i < 12; i++) {
        const a = -Math.PI * 0.5 + (i / 12) * Math.PI * 2;
        drawRune(ctx, m + Math.cos(a) * rad, m + Math.sin(a) * rad, rSz, i);
      }
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ff0000'; ctx.lineWidth = 2.1 * dpr;
      for (let i = 0; i < 12; i++) {
        const a = -Math.PI * 0.5 + (i / 12) * Math.PI * 2;
        drawRune(ctx, m + Math.cos(a) * rad, m + Math.sin(a) * rad, rSz, i);
      }
      ctx.globalCompositeOperation = 'source-over';

      const t = makeMaskTex(c);
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
        uniforms: { uMap: { value: t }, uRip: { value: 0 } },
        vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `varying vec2 vU;uniform sampler2D uMap;uniform float uRip;
          void main(){
            vec3 m=texture2D(uMap,vU).rgb;
            if(m.r+m.g+m.b<0.02)discard;
            vec2 p=vU-0.5;
            float frac=mod(atan(p.x,p.y)/6.2831853+1.0,1.0);
            float idx=floor(mod(frac+0.0416667,1.0)*12.0);
            float lit=smoothstep(idx-0.1,idx+0.6,uRip*12.0);
            vec3 outline=vec3(0.137,0.082,0.180);
            vec3 unlitCol=vec3(0.76,0.68,0.62);
            vec3 goldCol=vec3(1.0,0.824,0.478);
            vec3 amberCol=vec3(1.0,0.64,0.22);
            vec3 strokeCol=mix(unlitCol,goldCol,lit);
            vec3 col=mix(outline,strokeCol,clamp(m.r*1.2,0.0,1.0));
            float halo=max(0.0,m.g-m.r*0.5)*lit;
            col=mix(col,amberCol,halo*0.55)+amberCol*halo*0.45;
            float a=clamp(max(m.b*0.88,max(m.r,halo*0.85)),0.0,1.0);
            gl_FragColor=vec4(col,a);
          }`,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(86, 86), mat);
      mesh.position.set(0, 0, 5);
      mesh.renderOrder = 4; mesh.visible = false;
      gHud.add(mesh);
      return { mesh, mat, t };
    }

    function makeJoyRing() {
      const sz = Math.round(118 * dpr), [c, ctx] = art.cv(sz, sz);
      const m = sz * 0.5, r = sz * 0.42;
      ctx.strokeStyle = 'rgba(42,28,51,0.75)'; ctx.lineWidth = 10 * dpr;
      ctx.beginPath(); ctx.arc(m, m, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(176,148,142,0.82)'; ctx.lineWidth = 5.5 * dpr;
      ctx.beginPath(); ctx.arc(m, m, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(233,201,160,0.65)'; ctx.lineWidth = 1.6 * dpr;
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5;
        ctx.beginPath(); ctx.moveTo(m + Math.cos(a) * (r - 5 * dpr), m + Math.sin(a) * (r - 5 * dpr));
        ctx.lineTo(m + Math.cos(a) * (r + 5 * dpr), m + Math.sin(a) * (r + 5 * dpr)); ctx.stroke();
      }
      const t = art.tex(c);
      const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(114, 114), mat);
      mesh.visible = false; gTouch.add(mesh);
      return { mesh, mat, t };
    }

    // ---------- Estado de pantallas, botones y HUD ----------
    let skinIdx = 0, prizeText = '', curMode = 'menu', subScreen = null, prevMode = 'menu';
    let focusIdx = 0, hoverIdx = -1, pressIdx = -1;
    let justRestarted = false, lastFightTime = 0, endTimeStr = '0:00';
    let waveCount = 0, hurtT = 0, goalT = 0, lastGoal = '', lastHintKey = '', lastProgKey = '', lastHp = 3;
    let tempMsg = null; // { text, sub, t, urgent }

    const screens = { menu: [], ctrl: [], shrine: [], pause: [], end: [] };
    const buttons = { menu: [], ctrl: [], shrine: [], pause: [], end: [] };
    const soundBtns = [];
    let endMonolith = null;

    let hud = null, touchUI = null;

    const sndLabel = () => (muted ? L('Sonido: no') : L('Sonido: sí'));
    function toggleSound() {
      const r = opts.mute?.();
      muted = typeof r === 'boolean' ? r : !muted;
      for (let i = 0; i < soundBtns.length; i++) soundBtns[i].repaint({ label: sndLabel() });
      say(sndLabel());
    }
    function syncSoundFromAudio() {
      const a = globalThis.GAME?.audio;
      if (!a || typeof a.muted !== 'boolean') return;
      if (a.muted !== muted) {
        muted = a.muted;
        for (let i = 0; i < soundBtns.length; i++) soundBtns[i].repaint({ label: sndLabel() });
      }
    }

    function disposeAll() {
      Object.values(screens).forEach((arr) => { arr.forEach((s) => s.dispose()); arr.length = 0; });
      Object.values(buttons).forEach((arr) => { arr.length = 0; });
      soundBtns.length = 0; endMonolith = null;
      if (hud) {
        hud.lives.forEach((p) => { p.s.dispose(); p.crackMap.dispose(); p.crackEm.dispose(); });
        hud.prog.dispose(); hud.goal.dispose(); hud.hint.dispose(); hud.arrow.dispose();
        hud.reticle.mesh.geometry.dispose(); hud.reticle.mat.dispose(); hud.reticle.t.dispose(); gHud.remove(hud.reticle.mesh);
        hud.ripRing.mesh.geometry.dispose(); hud.ripRing.mat.dispose(); hud.ripRing.t.dispose(); gHud.remove(hud.ripRing.mesh);
        hud = null;
      }
      if (touchUI) {
        touchUI.ring.mesh.geometry.dispose(); touchUI.ring.mat.dispose(); touchUI.ring.t.dispose(); gTouch.remove(touchUI.ring.mesh);
        touchUI.knob.dispose(); touchUI.hook.dispose(); touchUI.jump.dispose(); touchUI.pause.dispose();
        touchUI = null;
      }
    }

    function buildUI() {
      disposeAll();
      dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
      const portrait = H > W;
      const shortLand = !portrait && H < 500;

      const addStone = (list, grp, cfg) => { const s = createStone(grp, cfg); list.push(s); return s; };
      const addBtn = (key, grp, cfg) => {
        cfg.h = Math.max(48, cfg.h); cfg.w = Math.max(48, cfg.w);
        const s = addStone(screens[key], grp, cfg);
        buttons[key].push(s);
        return s;
      };

      // --- PORTADA ('menu') --- (Controles y Sonido comparten la última fila)
      const coverLabels = [[L('Empezar'), () => opts.play?.()], [L('Titán') + ': ' + L(globalThis.WORLD.sky ? 'Ballena' : 'Coloso'), () => opts.nextTitan?.()], [L('Altar'), openShrine], [L('Controles'), () => openControls()], [sndLabel(), toggleSound]];
      const half = (i, w, x) => (i < 3 ? { w, x } : { w: w * 0.56, x: x + (i === 3 ? -1 : 1) * w * 0.27 });
      if (portrait) {
        const mw = Math.round(W * 0.74), mh = Math.round(H * 0.32);
        const mTop = Math.max(safe.top + 8, H * 0.06);
        addStone(screens.menu, gMenu, { kind: 'monolith', isMenhir: true, w: mw, h: mh, depth: 26, x: 0, y: pxY(mTop + mh * 0.5), z: 0, rot: -0.052, seed: 2, delay: 0 });
        const bh = clamp(H * 0.068, 52, 62), bw = clamp(W * 0.62, 200, 260);
        const baseBottom = H - Math.max(safe.bottom + 18, H * 0.055);
        const labels = coverLabels;
        labels.forEach(([label, fn], i) => {
          const sy = baseBottom - (3 - Math.min(i, 3)) * (bh + 1) - bh * 0.5;
          const b = addBtn('menu', gMenu, {
            kind: 'button', label, action: fn, ...half(i, bw + (i === 1 ? 10 : 0), (Math.min(i, 3) - 1) * 6), h: bh, depth: 20,
            y: pxY(sy), z: (4 - i) * 7, rot: (i % 2 ? 1 : -1) * 0.026, seed: 10 + i * 3, delay: 0.07 * (i + 1),
          });
          if (i === 4) soundBtns.push(b);
        });
      } else if (shortLand) {
        const mw = clamp(W * 0.25, 185, 240), mh = clamp(H * 0.76, 220, 310);
        const mx = pxX(Math.max(W * 0.165, safe.left + mw * 0.5 + 14)), my = 0;
        addStone(screens.menu, gMenu, { kind: 'monolith', isMenhir: true, w: mw, h: mh, depth: 24, x: mx, y: my, z: 0, rot: -0.052, seed: 2, delay: 0 });
        const bh = clamp(H * 0.135, 48, 54), bw = clamp(W * 0.205, 160, 200);
        const monoRight = mx + mw * 0.5;
        const stepY = bh + 2;
        const topY = Math.max(-H * 0.5 + safe.bottom + 14 + 3 * stepY + bh * 0.5, my + mh * 0.05);
        const labels = coverLabels;
        labels.forEach(([label, fn], i) => {
          const wi = bw + (i === 0 ? 10 : i === 2 ? -6 : 0);
          const bx = monoRight + wi * 0.5 - 5 + (i === 1 ? 6 : i === 2 ? 2 : 0);
          const b = addBtn('menu', gMenu, {
            kind: 'button', label, action: fn, ...half(i, wi, bx), h: bh, depth: 18,
            y: topY - Math.min(i, 3) * stepY, z: (4 - i) * 7, rot: (i % 2 ? 1 : -1) * 0.024, seed: 10 + i * 3, delay: 0.07 * (i + 1),
          });
          if (i === 4) soundBtns.push(b);
        });
      } else {
        const mw = clamp(W * 0.235, 240, 330), mh = Math.round(H * 0.62);
        const mx = pxX(W * 0.17), my = pxY(H * 0.49);
        addStone(screens.menu, gMenu, { kind: 'monolith', isMenhir: true, w: mw, h: mh, depth: 28, x: mx, y: my, z: 0, rot: -0.052, seed: 2, delay: 0 });
        const bh = clamp(H * 0.078, 54, 66), bw = clamp(W * 0.17, 188, 232);
        const monoRight = mx + mw * 0.5;
        const stepY = bh + 2;
        const topY = my + mh * 0.06;
        const labels = coverLabels;
        labels.forEach(([label, fn], i) => {
          const wi = bw + (i === 0 ? 12 : i === 2 ? -6 : 0);
          const bx = monoRight + wi * 0.5 - 6 + (i === 1 ? 6 : i === 2 ? 2 : 0);
          const b = addBtn('menu', gMenu, {
            kind: 'button', label, action: fn, ...half(i, wi, bx), h: bh, depth: 21,
            y: topY - Math.min(i, 3) * stepY, z: (4 - i) * 7,
            rot: (i % 2 ? 1 : -1) * 0.025, seed: 10 + i * 3, delay: 0.07 * (i + 1),
          });
          if (i === 4) soundBtns.push(b);
        });
      }

      // --- CONTROLES ('ctrl') ---
      {
        const cw = portrait ? Math.round(W * 0.90) : clamp(W * 0.62, 500, 700);
        const ch = portrait ? clamp(H * 0.56, 360, 480) : clamp(H * 0.68, 260, 440);
        const bh = clamp(H * 0.078, 48, 58), bw = clamp(cw * 0.36, 155, 210);
        addStone(screens.ctrl, gCtrl, { kind: 'controls', w: cw, h: ch, depth: 24, x: 0, y: bh * 0.42, z: 0, rot: -0.016, seed: 21, initGlow: 0, delay: 0 });
        addBtn('ctrl', gCtrl, { kind: 'button', label: L('Volver'), action: closeControls, w: bw, h: bh, depth: 20, x: 6, y: -ch * 0.5 - bh * 0.05, z: 14, rot: 0.024, seed: 25, delay: 0.07 });
      }

      // --- ALTAR ('shrine'): mejoras a un lado, aspectos al otro y el héroe en medio ---
      {
        const pr = opts.progress, S = pr.S, slim = portrait || W < 760;
        const w = portrait ? clamp(W * 0.44, 150, 230) : clamp(W * 0.27, 190, 320), h = clamp(H * 0.135, 56, 96), g = 4;
        const xl = portrait ? -W * 0.245 : -W * 0.5 + safe.left + w * 0.5 + W * 0.035, xr = -xl;
        const y0 = portrait ? -H * 0.5 + safe.bottom + 22 + h * 2.5 + g * 2 : (h + g) * 1.0;
        const upText = (u) => { const n = S.up[u.id], c = pr.cost(u.id); return { label: L(u.name) + ' ' + '◆'.repeat(n) + '◇'.repeat(3 - n), sub: c ? c + ' ' + L(c > 1 ? 'flores' : 'flor') + (slim ? '' : ' · ' + L(u.what)) : L('al máximo') }; };
        const skText = () => { const k = pr.SKINS[skinIdx], own = S.skins.includes(k.id); return { label: L(k.name), sub: own ? L(S.skin === k.id ? 'puesto' : 'pulsa para ponértelo') : L(k.how) }; };
        const headText = () => ({ label: S.flowers + ' ' + L(S.flowers === 1 ? 'flor' : 'flores'), sub: pr.best() ? L('Mejor tiempo') + ' ' + fmtTime(pr.best()) : L('Salva al titán para ganar flores') });
        const head = addStone(screens.shrine, gShrine, { kind: 'tablet', ...headText(), w: portrait ? W * 0.8 : clamp(W * 0.34, 260, 400), h: clamp(h, 54, 70), depth: 20, x: 0, y: H * 0.5 - safe.top - 14 - h * 0.5, z: 0, rot: -0.014, seed: 111, delay: 0 });
        const ups = pr.UPS.map((u, i) => addBtn('shrine', gShrine, { kind: 'tablet', big: true, ...upText(u), w, h, depth: 20, x: xl, y: y0 - i * (h + g), z: (3 - i) * 5, rot: (i % 2 ? 1 : -1) * 0.02, seed: 113 + i * 3, delay: 0.06 * (i + 1),
          action: () => { if (pr.buy(u.id)) { refresh(); spawnSpark(xl, y0 - i * (h + g), w * 0.7, 14); } else say(L('Te faltan flores')); } }));
        const turnSkin = (d) => { skinIdx = (skinIdx + d + pr.SKINS.length) % pr.SKINS.length; opts.wear(pr.SKINS[skinIdx]); refresh(); say(L(pr.SKINS[skinIdx].name)); };
        const name = addBtn('shrine', gShrine, { kind: 'tablet', big: true, ...skText(), w, h, depth: 20, x: xr, y: y0, z: 15, rot: 0.02, seed: 131, delay: 0.08, action: () => { if (pr.wear(pr.SKINS[skinIdx].id)) { refresh(); spawnSpark(xr, y0, w * 0.7, 14); } } });
        addBtn('shrine', gShrine, { kind: 'button', label: '◀', w: w * 0.48, h, depth: 20, x: xr - w * 0.26, y: y0 - h - g, z: 10, rot: -0.02, seed: 134, delay: 0.14, action: () => turnSkin(-1) });
        addBtn('shrine', gShrine, { kind: 'button', label: '▶', w: w * 0.48, h, depth: 20, x: xr + w * 0.26, y: y0 - h - g, z: 10, rot: 0.02, seed: 137, delay: 0.16, action: () => turnSkin(1) });
        addBtn('shrine', gShrine, { kind: 'button', label: L('Volver'), w, h, depth: 20, x: xr, y: y0 - 2 * (h + g), z: 5, rot: -0.02, seed: 139, delay: 0.2, action: closeControls });
        buttons.shrine[4].say = L('Aspecto anterior'); buttons.shrine[5].say = L('Aspecto siguiente');
        const refresh = () => { head.repaint(headText()); ups.forEach((b, i) => b.repaint(upText(pr.UPS[i]))); name.repaint(skText()); };
      }

      // --- PAUSA ('pause') ---
      {
        const two = shortLand, bh = two ? 50 : clamp((H - 120) / 7.2, 48, 60); // tumbado: dos columnas
        const bw = portrait ? clamp(W * 0.72, 230, 290) : clamp(W * 0.27, 235, 300);
        const hh = clamp(bh * 1.08, 50, 66);
        const step = bh - 1;
        const totalH = hh + (two ? 3 : 5) * step;
        const startY = totalH * 0.5 - hh * 0.5;
        addStone(screens.pause, gPause, { kind: 'header', label: L('Pausa'), w: bw * 0.88, h: hh, depth: 22, x: -6, y: startY, z: 35, rot: -0.026, seed: 31, delay: 0 });
        const pItems = [
          [L('Seguir'), () => opts.resume?.()],
          [L('Empezar de nuevo'), () => { justRestarted = true; opts.restart?.(); }],
          [L('Controles'), () => openControls()],
          [sndLabel(), toggleSound],
          [L('Salir a la portada'), () => opts.home?.()],
        ];
        pItems.forEach(([label, fn], i) => {
          const b = addBtn('pause', gPause, {
            kind: 'button', label, action: fn, w: bw + ((i % 3) - 1) * 10, h: bh, depth: 18,
            x: (two && i ? (i % 2 ? -1 : 1) * (bw * 0.5 + 3) : (i % 2) ? 9 : -7) + (i === 4 ? 4 : 0), y: startY - hh * 0.5 - bh * 0.46 - (two ? Math.ceil(i / 2) : i) * step, z: (4 - i) * 7,
            rot: (i % 2 ? 1 : -1) * (0.02 + (i % 3) * 0.005), seed: 35 + i * 3, delay: 0.07 * (i + 1),
          });
          if (i === 3) soundBtns.push(b);
        });
      }

      // --- FINAL ('end', aspecto curado con flores y musgo) ---
      {
        const mw = portrait ? Math.round(W * 0.82) : clamp(W * 0.46, 390, 560);
        const mh = portrait ? clamp(H * 0.34, 240, 310) : shortLand ? Math.min(H - 84, 290) : clamp(H * 0.46, 220, 310);
        const bh = shortLand ? 50 : clamp(H * 0.08, 50, 62), bw = shortLand ? 170 : clamp(mw * 0.45, 165, 225);
        endMonolith = addStone(screens.end, gEnd, {
          kind: 'end', timeStr: endTimeStr, prize: prizeText, healed: true, w: mw, h: mh, depth: 24,
          x: 0, y: portrait ? H * 0.14 : shortLand ? H * 0.5 - 10 - mh * 0.5 : bh * 0.65, z: 0, rot: -0.02, seed: 51, taper: 0.03, delay: 0,
        });
        const by = portrait ? -H * 0.24 : shortLand ? -H * 0.5 + Math.max(safe.bottom, 8) + bh * 0.5 : -mh * 0.5 - bh * 0.05;
        if (portrait) {
          addBtn('end', gEnd, { kind: 'button', label: L('Siguiente titán'), healed: true, action: () => opts.nextTitan?.(), w: bw + 28, h: bh, depth: 18, x: -6, y: by + bh * 0.5, z: 14, rot: 0.024, seed: 55, delay: 0.07 });
          addBtn('end', gEnd, { kind: 'button', label: L('Portada'), healed: true, action: () => opts.home?.(), w: bw + 6, h: bh, depth: 18, x: 10, y: by - bh * 0.44, z: 7, rot: -0.028, seed: 59, delay: 0.14 });
        } else {
          addBtn('end', gEnd, { kind: 'button', label: L('Siguiente titán'), healed: true, action: () => opts.nextTitan?.(), w: bw + 14, h: bh, depth: 18, x: -bw * (shortLand ? 1.03 : 0.54), y: by, z: 14, rot: -0.025, seed: 55, delay: 0.07 });
          addBtn('end', gEnd, { kind: 'button', label: L('Portada'), healed: true, action: () => opts.home?.(), w: bw - 10, h: bh, depth: 18, x: bw * (shortLand ? 0.98 : 0.54), y: by - (shortLand ? 0 : 4), z: 7, rot: 0.028, seed: 59, delay: 0.14 });
        }
      }

      { // el altar también desde el final, que es cuando se ganan flores
        const e = buttons.end, p = e[1], w = p.w, h = p.h;
        const b = addBtn('end', gEnd, { kind: 'button', label: L('Altar'), healed: true, action: openShrine, w, h, depth: 18, x: portrait ? -4 : 0, y: shortLand ? p.baseY : portrait ? p.baseY - h * 0.94 : p.baseY - h * 0.9, z: 3, rot: 0.02, seed: 63, delay: 0.2 });
        b.say = L('Altar');
      }

      // --- HUD (modo 'play') ---
      const topY = safe.top + 30;
      const lifeStartX = safe.left + 30;
      const lives = [];
      for (let i = 0; i < 3; i++) {
        const s = createStone(gHud, { kind: 'pebble', icon: 'life', pebble: true, w: 36, h: 36, depth: 14, x: pxX(lifeStartX + i * 40), y: pxY(topY + (i === 1 ? -2 : 1)), rot: (i - 1) * 0.06, seed: 70 + i, initGlow: 1 });
        const cb = createCanvasPair(36, 36);
        paintStoneContent(cb, { kind: 'pebble', cracked: true, seed: 70 + i, lightZone: false });
        lives.push({ s, aliveMap: s.map, aliveEm: s.emMap, crackMap: art.tex(cb.c), crackEm: makeMaskTex(cb.ec), alive: true });
      }
      const progW = clamp(W * 0.16, 126, 180), progH = 38;
      const prog = createStone(gHud, { kind: 'progress', darkLit: true, total: 4, lit: 0, phase: 1, w: progW, h: progH, depth: 16, x: pxX(lifeStartX + 132 + progW * 0.5), y: pxY(topY), rot: 0.018, seed: 78, initGlow: 1 });
      // Móvil tumbado: los avisos van en el hueco de arriba, entre las runas y la pausa, sin tapar el centro
      const slotL = lifeStartX + 140 + progW, slotR = W - safe.right - 68, slot = touch && !portrait, slotX = slot ? pxX((slotL + slotR) * 0.5) : 0, slotW = clamp(slotR - slotL, 270, 420);
      const goalW = slot ? slotW : portrait ? Math.round(W * 0.84) : clamp(W * 0.44, 320, 480), goalH = portrait ? 62 : 56;
      const goal = createStone(gHud, { kind: 'tablet', darkLit: true, label: '', w: goalW, h: goalH, depth: 18, x: 0, y: H * 0.5 + 80, rot: -0.015, seed: 82 });
      goal.restX = slotX;
      goal.restY = pxY(safe.top + (slot ? 36 : portrait || W * 0.5 - goalW * 0.5 < lifeStartX + 140 + progW ? 86 : 44)); // debajo si pisaría las runas
      goal.mesh.visible = false;

      const hintW = portrait ? Math.round(W * 0.86) : touch ? slotW : clamp(W * 0.5, 360, 600), hintH = portrait ? 92 : touch ? 66 : 92;
      const hintBottom = touch ? H - safe.top - (portrait ? 116 : 40) : Math.max(safe.bottom + 42, 46);
      const hint = createStone(gHud, { kind: 'tablet', big: true, darkLit: true, label: '', w: hintW, h: hintH, depth: 18, x: 0, y: pxY(H - hintBottom), rot: 0.014, seed: 86 });
      hint.restX = slotX; hint.restY = pxY(H - hintBottom);
      hint.mesh.visible = false;

      const arrow = createStone(gHud, { kind: 'pebble', icon: 'arrow', pebble: true, w: 38, h: 38, depth: 14, x: 0, y: 0, seed: 91, initGlow: 1.35 });
      arrow.mesh.visible = false;

      const reticle = makeReticle();
      const ripRing = makeRipRing();
      hud = { lives, prog, goal, hint, arrow, reticle, ripRing };

      // --- CONTROLES TÁCTILES (solo si opts.touch) ---
      if (touch) {
        const ring = makeJoyRing();
        const knob = createStone(gTouch, { kind: 'pebble', icon: 'life', pebble: true, w: 48, h: 48, depth: 14, x: 0, y: 0, seed: 101, opacity: 0.88, initGlow: 0.5 });
        knob.mesh.visible = false;
        const hx = W - safe.right - 72, hy = H - safe.bottom - 74;
        const hook = createStone(gTouch, { kind: 'pebble', icon: 'hook', pebble: true, w: 92, h: 92, depth: 18, x: pxX(hx), y: pxY(hy), rot: -0.04, seed: 102, opacity: 0.85 });
        const jump = createStone(gTouch, { kind: 'pebble', icon: 'jump', pebble: true, w: 74, h: 74, depth: 16, x: pxX(hx - 96), y: pxY(hy - 30), rot: 0.05, seed: 103, opacity: 0.85 });
        const pauseBtn = createStone(gTouch, { kind: 'pebble', icon: 'pause', pebble: true, w: 48, h: 48, depth: 14, x: pxX(W - safe.right - 36), y: pxY(safe.top + 32), rot: 0.03, seed: 105, opacity: 0.85 });
        touchUI = {
          ring, knob, hook, jump, pause: pauseBtn,
          btns: [
            { id: 'pause', s: pauseBtn, sx: W - safe.right - 36, sy: safe.top + 32, r: 30 },
            { id: 'hook', s: hook, sx: hx, sy: hy, r: 52 },
            { id: 'jump', s: jump, sx: hx - 96, sy: hy - 30, r: 44 },
          ],
        };
      }

      lastProgKey = ''; lastHintKey = '';
      if (goalT > 0 && lastGoal) { hud.goal.repaint({ label: L(lastGoal), sub: '' }); hud.goal.mesh.visible = true; }
      enterScreen(activeScreenKey(), false);
    }

    function activeScreenKey() {
      if (curMode === 'play') return null;
      if (subScreen === 'controls') return 'ctrl';
      if (subScreen === 'shrine') return 'shrine';
      return curMode === 'pause' ? 'pause' : curMode === 'end' ? 'end' : 'menu';
    }

    function enterScreen(key, animate = true) {
      gMenu.visible = key === 'menu';
      gCtrl.visible = key === 'ctrl';
      gShrine.visible = key === 'shrine';
      gPause.visible = key === 'pause';
      gEnd.visible = key === 'end';
      gHud.visible = curMode === 'play';
      gTouch.visible = touch && curMode === 'play';
      pauseVig.visible = curMode === 'pause';

      hoverIdx = -1; pressIdx = -1; focusIdx = 0;
      document.body.style.cursor = '';

      if (!key) {
        grassIM.visible = flowerIM.visible = mossIM.visible = false;
        return;
      }
      const list = screens[key] || [];
      buildFloraFor(list, key === 'end');
      floraFade = animate ? 0 : 1;
      grassMat.opacity = flowerMat.opacity = mossMat.opacity = floraFade;
      for (let i = 0; i < list.length; i++) {
        const st = list[i];
        st.enterT = animate ? 0 : 2;
        st.curZ = st.z;
        st.litTarget = st.initGlow || 0;
        if (animate && !still) {
          st.curY = -H * 0.5 - st.h - 40;
          st.mat.opacity = st.opacity ?? 1;
        } else {
          st.curY = st.baseY;
          st.mat.opacity = animate && still ? 0 : (st.opacity ?? 1);
        }
        st.mesh.position.set(st.baseX, st.curY, st.curZ);
        st.triggerSweep(st.initGlow || 0);
      }
      if (key === 'pause') say(L('Pausa'));
      else if (key === 'ctrl') say(L('Controles'));
      else if (key === 'end') say(L('El titán ha despertado. Lo has salvado en ') + endTimeStr);
    }

    function openControls() {
      subScreen = 'controls';
      enterScreen('ctrl', true);
    }
    function openShrine() {
      subScreen = 'shrine'; shrineA = null; shrineDrag = 0; skinIdx = opts.progress.SKINS.indexOf(opts.progress.skin());
      buildUI(); enterScreen('shrine', true); say(L('Altar'));
    }
    function closeControls() {
      if (subScreen === 'shrine') opts.wear(opts.progress.skin()); // lo que solo se estaba probando se quita
      subScreen = null;
      enterScreen(activeScreenKey(), true);
    }

    // ---------- Interacción de menú (ratón, toque y teclado) ----------
    function hitButton(sx, sy) {
      const key = activeScreenKey();
      if (!key) return -1;
      const list = buttons[key];
      const wx = pxX(sx), wy = pxY(sy);
      for (let i = list.length - 1; i >= 0; i--) {
        const b = list[i];
        const dx = wx - b.mesh.position.x, dy = wy - b.mesh.position.y;
        const c = Math.cos(-b.rot), s = Math.sin(-b.rot);
        const lx = dx * c - dy * s, ly = dx * s + dy * c;
        if (Math.abs(lx) <= Math.max(24, b.w * 0.5) && Math.abs(ly) <= Math.max(24, b.h * 0.5)) return i;
      }
      return -1;
    }

    function setFocus(idx) {
      const key = activeScreenKey();
      if (!key) return;
      const list = buttons[key];
      if (!list.length) return;
      const n = ((idx % list.length) + list.length) % list.length;
      if (n !== focusIdx) {
        focusIdx = n;
        list[n].triggerSweep();
        spawnSpark(list[n].baseX, list[n].baseY, list[n].w * 0.7, 5);
        globalThis.GAME?.audio?.play?.('hover');
        say(list[n].say || [list[n].label, list[n].sub].filter(Boolean).join(', '));
      }
    }

    function activateButton(idx) {
      const key = activeScreenKey();
      if (!key) return;
      const b = buttons[key][idx];
      if (!b) return;
      globalThis.GAME?.audio?.play?.('press');
      b.action?.();
    }

    // ---------- Multitáctil durante el juego ----------
    const touches = new Map();
    const JOY_R = 46;
    let joyId = null, joyCx = 0, joyCy = 0;
    const touchPressed = { hook: 0, jump: 0, pause: 0 };

    function resetTouch() {
      touches.clear();
      joyId = null;
      touchPressed.hook = touchPressed.jump = touchPressed.pause = 0;
      if (touch) {
        input.mx = 0; input.my = 0; input.hook = false; input.grip = false; input.jump = false;
      }
      if (touchUI) {
        touchUI.ring.mesh.visible = false;
        touchUI.knob.mesh.visible = false;
      }
    }

    function hitTouchBtn(sx, sy) {
      if (!touchUI) return null;
      for (let i = 0; i < touchUI.btns.length; i++) {
        const b = touchUI.btns[i];
        if (Math.hypot(sx - b.sx, sy - b.sy) <= b.r) return b.id;
      }
      return null;
    }

    function onPointerDown(e) {
      const sx = e.clientX, sy = e.clientY;
      if (curMode !== 'play') {
        const idx = hitButton(sx, sy);
        if (idx >= 0) {
          pressIdx = idx; focusIdx = idx;
          const b = buttons[activeScreenKey()][idx];
          b.triggerSweep();
          spawnSpark(b.baseX, b.baseY, b.w * 0.7, 4);
        } else if (subScreen === 'shrine') dragX = sx;
        return;
      }
      if (!touch) return;
      e.preventDefault();
      const bid = hitTouchBtn(sx, sy);
      if (bid === 'pause') {
        touches.set(e.pointerId, { role: 'pause', btn: 'pause', sx, sy, lx: sx, ly: sy });
        touchPressed.pause++;
        return;
      }
      if (bid) {
        touches.set(e.pointerId, { role: 'look', btn: bid, sx, sy, lx: sx, ly: sy });
        touchPressed[bid]++;
        if (bid === 'hook') input.hook = true;
        if (bid === 'jump') input.jump = true;
        return;
      }
      if (sx <= W * 0.45 && sy >= H * 0.30) {
        if (joyId !== null) return;
        joyId = e.pointerId;
        joyCx = clamp(sx, safe.left + 60, W * 0.45);
        joyCy = clamp(sy, H * 0.32, H - safe.bottom - 60);
        touches.set(e.pointerId, { role: 'joy', btn: null, sx: joyCx, sy: joyCy, lx: sx, ly: sy });
        if (touchUI) {
          touchUI.ring.mesh.position.set(pxX(joyCx), pxY(joyCy), 2);
          touchUI.ring.mesh.visible = true;
          touchUI.knob.mesh.position.set(pxX(joyCx), pxY(joyCy), 6);
          touchUI.knob.mesh.visible = true;
        }
        return;
      }
      touches.set(e.pointerId, { role: 'look', btn: null, sx, sy, lx: sx, ly: sy });
    }

    function onPointerMove(e) {
      const sx = e.clientX, sy = e.clientY;
      if (curMode !== 'play') {
        if (dragX !== null) { shrineDrag += (sx - dragX) * 0.012; dragX = sx; return; }
        if (e.pointerType === 'touch') return;
        const idx = hitButton(sx, sy);
        if (idx !== hoverIdx) {
          hoverIdx = idx;
          document.body.style.cursor = idx >= 0 ? 'pointer' : '';
          if (idx >= 0) {
            focusIdx = idx;
            const b = buttons[activeScreenKey()][idx];
            b.triggerSweep();
            spawnSpark(b.baseX, b.baseY, b.w * 0.75, 4);
            globalThis.GAME?.audio?.play?.('hover');
          }
        }
        return;
      }
      if (!touch) return;
      const t = touches.get(e.pointerId);
      if (!t) return;
      e.preventDefault();
      if (t.role === 'joy') {
        let dx = sx - t.sx, dy = sy - t.sy;
        const d = Math.hypot(dx, dy);
        if (d > JOY_R) { dx = (dx / d) * JOY_R; dy = (dy / d) * JOY_R; }
        input.mx = dx / JOY_R;
        input.my = -dy / JOY_R;
        if (touchUI) touchUI.knob.mesh.position.set(pxX(t.sx + dx), pxY(t.sy + dy), 6);
      } else if (t.role === 'look') {
        const dx = sx - t.lx, dy = sy - t.ly;
        t.lx = sx; t.ly = sy;
        input.yaw -= dx * 0.0055;
        input.pitch = clamp(input.pitch - dy * 0.0055, -1.35, 1.35);
      }
    }

    function onPointerUp(e) {
      const sx = e.clientX, sy = e.clientY;
      dragX = null;
      if (curMode !== 'play') {
        if (pressIdx >= 0) {
          const hit = hitButton(sx, sy);
          const p = pressIdx; pressIdx = -1;
          if (e.type === 'pointerup' && hit === p) activateButton(p);
        }
        return;
      }
      if (!touch) return;
      const t = touches.get(e.pointerId);
      if (!t) return;
      touches.delete(e.pointerId);
      if (t.role === 'joy') {
        joyId = null; input.mx = 0; input.my = 0;
        if (touchUI) { touchUI.ring.mesh.visible = false; touchUI.knob.mesh.visible = false; }
      }
      if (t.btn) {
        touchPressed[t.btn] = Math.max(0, touchPressed[t.btn] - 1);
        if (t.btn === 'hook' && !touchPressed.hook) input.hook = false;
        if (t.btn === 'pause' && e.type === 'pointerup' && hitTouchBtn(sx, sy) === 'pause') opts.pause?.();
      }
    }

    globalThis.addEventListener('pointerdown', onPointerDown, { passive: false });
    globalThis.addEventListener('pointermove', onPointerMove, { passive: false });
    globalThis.addEventListener('pointerup', onPointerUp, { passive: false });
    globalThis.addEventListener('pointercancel', onPointerUp, { passive: false });

    // ---------- Métodos públicos ----------
    function resize(w, h) {
      W = Math.max(1, w || globalThis.innerWidth || 1280);
      H = Math.max(1, h || globalThis.innerHeight || 720);
      const camZ = H / (2 * TAN15);
      uiCam.aspect = W / H;
      uiCam.near = Math.max(10, camZ - 600);
      uiCam.far = camZ + 600;
      uiCam.position.set(0, 0, camZ);
      uiCam.lookAt(0, 0, 0);
      uiCam.updateProjectionMatrix();
      buildUI();
    }

    function key(e) {
      if (curMode === 'play') return;
      if (e.code === 'KeyM') { syncSoundFromAudio(); return; }
      if (e.code === 'Escape') {
        if (subScreen) { e.preventDefault(); closeControls(); }
        else if (curMode === 'pause') { e.preventDefault(); opts.resume?.(); }
        return;
      }
      if (e.code === 'ArrowDown' || e.code === 'ArrowRight') { e.preventDefault(); setFocus(focusIdx + 1); }
      else if (e.code === 'ArrowUp' || e.code === 'ArrowLeft') { e.preventDefault(); setFocus(focusIdx - 1); }
      else if (e.code === 'Tab') { e.preventDefault(); setFocus(focusIdx + (e.shiftKey ? -1 : 1)); }
      else if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); activateButton(focusIdx); }
    }

    function showGoal(text) {
      if (!hud || !text) { goalT = 0; return; }
      hud.goal.repaint({ label: L(text), sub: '' });
      hud.goal.goldT = 0.5;
      hud.goal.triggerSweep(1);
      goalT = 5.0;
      lastGoal = text;
      say(L(text));
    }

    function showTemp(text, dur, sub = '') {
      tempMsg = { text, sub, t: dur };
      say(sub ? text + ' ' + sub : text);
    }

    function event(e) {
      if (!e || !e.type) return;
      if (e.type === 'phase') showGoal(e.goal || '');
      else if (e.type === 'hurt') hurtT = 0.5;
      else if (e.type === 'wave') { if (waveCount < 2) { waveCount++; showTemp(L('¡Salta la ola!'), 2.3); } }
      else if (e.type === 'weak') showTemp(L('Más rápido'), 1.8);
      else if (e.type === 'ripme') showTemp(L('Arranca el nudo'), 2.5, HOLD[+!!touch]);
      else if (e.type === 'pulsewarn') showTemp(L('¡Aléjate!'), 2.0);
      else if (e.type === 'gustwarn') showTemp(L('¡Coletazo! Cuélgate'), 2.0, HOLD[+!!touch]);
      else if (e.type === 'cloud') { if (e.p && cloudCount++ < 2) showTemp(L('Las nubes te devuelven arriba'), 2.4); }
      else if (e.type === 'down') showTemp(L(globalThis.WORLD.sky ? 'La ballena te lanza a una isla' : 'El titán te devuelve al suelo'), 3.0);
      else if (e.type === 'heal') {
        const z = globalThis.GAME?.state.prize;
        if (z) prizeText = '+' + z.flowers + ' ' + L('flores') + (z.won.length ? ' · ' + L('Aspecto nuevo') + ': ' + z.won.map((k) => L(k.name)).join(', ') : z.next ? ' · ' + L('Siguiente reto') + ': ' + L(z.next.how) : z.record ? ' · ' + L('Mejor tiempo') : '');
      }
      else if (e.type === 'throw') showTemp(L('¡Gancho a los cuernos!'), 2.8);
      else if (e.type === 'end') {
        const ft = globalThis.GAME?.fight?.time;
        if (typeof ft === 'number') endTimeStr = fmtTime(ft);
        if (endMonolith) endMonolith.repaint({ timeStr: endTimeStr, prize: prizeText });
      }
    }

    // ---------- Actualización por fotograma (cero asignaciones) ----------
    let uiTime = 0, sparkAcc = 0, cloudCount = 0;
    const _nPos = new THREE.Vector3(), _camFwd = new THREE.Vector3(), _toNode = new THREE.Vector3();

    function stepStone(st, dt, isActive, isPressed) {
      if (st.enterT < 1.5) {
        st.enterT += dt;
        const p = sat((st.enterT - st.enterDelay) / 0.52);
        if (still) {
          st.curY = st.baseY;
          st.mat.opacity = (st.opacity ?? 1) * p;
        } else {
          // Entrada con peso + pequeño asentamiento
          const eOut = 1 - Math.pow(1 - p, 3);
          const settle = p > 0.72 ? Math.sin(((p - 0.72) / 0.28) * Math.PI) * -4.5 : 0;
          st.curY = mix(-H * 0.5 - st.h - 40, st.baseY, eOut) + settle;
        }
      } else {
        st.curY = damp(st.curY, st.baseY, 12, dt);
        st.mat.opacity = damp(st.mat.opacity, st.opacity ?? 1, 10, dt);
      }

      const targetZ = st.z + (isPressed ? -5 : isActive ? 6 : 0);
      st.curZ = damp(st.curZ, targetZ, 15, dt);
      st.mesh.position.set(st.baseX, st.curY, st.curZ);

      const targetGlow = isPressed ? 1.45 : isActive ? 1.0 : st.litTarget;
      st.glow = damp(st.glow, targetGlow, 9, dt);
      if (st.sweep < 1.45 && (st.wave > 0.01 || targetGlow > 0.05)) st.sweep += dt * 2.4;
      st.wave = damp(st.wave, 0, 3.2, dt);
      if (st.glow < 0.02 && targetGlow === 0 && st.wave < 0.02) st.sweep = 0;

      const u = st.mat.userData.u;
      u.uSweep.value = st.sweep;
      u.uGlow.value = st.glow;
      u.uWave.value = st.wave;
    }

    function updateHUD(dt, st) {
      const fight = st.fight;
      if (!fight || !hud) return;

      // Detectar inicio o reinicio
      if (justRestarted || (fight.time < lastFightTime - 0.5 && fight.phase === 1)) {
        justRestarted = false;
        waveCount = 0; tempMsg = null; lastGoal = ''; lastHp = fight.hp;
        if (fight.goal) showGoal(fight.goal);
      }
      lastFightTime = fight.time || 0;

      const phase6 = fight.phase === 6;

      // Vidas (3 guijarros)
      lastHp = fight.hp;
      for (let i = 0; i < 3; i++) {
        const L = hud.lives[i];
        L.s.mesh.visible = !phase6;
        const alive = i < fight.hp;
        if (alive !== L.alive) {
          L.alive = alive;
          L.s.pop = 1;
          L.s.mat.map = alive ? L.aliveMap : L.crackMap;
          L.s.mat.emissiveMap = alive ? L.aliveEm : L.crackEm;
          L.s.mat.needsUpdate = true;
          L.s.litTarget = alive ? 1.0 : 0;
          if (alive) L.s.triggerSweep(1);
        }
        L.s.pop = Math.max(0, L.s.pop - dt * 3.5);
        const sc = 1 + Math.sin(L.s.pop * Math.PI) * 0.34;
        L.s.mesh.scale.setScalar(sc);
        const u = L.s.mat.userData.u;
        u.uSweep.value = 1.4; u.uGlow.value = alive ? 1.05 : 0; u.uWave.value = 0;
      }

      // Progreso de fase (cualquier número de nudos)
      const showProg = fight.phase >= 1 && fight.phase <= 4;
      hud.prog.mesh.visible = showProg;
      if (showProg) {
        let total = 3, lit = 0;
        if (fight.phase === 4) {
          total = 3;
          lit = fight.broken.size >= fight.nodes.length ? 3 : (fight.heartHits || 0);
        } else {
          total = 0;
          for (let i = 0; i < fight.nodes.length; i++) {
            const n = fight.nodes[i];
            if (n.phase === fight.phase) { total++; if (fight.broken.has(n.id)) lit++; }
          }
          total = Math.max(1, total);
        }
        const pk = fight.phase + ':' + total + ':' + lit;
        if (pk !== lastProgKey) {
          lastProgKey = pk;
          hud.prog.repaint({ phase: fight.phase, total, lit });
          hud.prog.triggerSweep(1);
        }
        const u = hud.prog.mat.userData.u;
        u.uSweep.value = Math.min(1.4, hud.prog.sweep + dt * 2.5);
        hud.prog.sweep = u.uSweep.value;
        u.uGlow.value = 1.05; u.uWave.value = damp(hud.prog.wave, 0, 3, dt);
        hud.prog.wave = u.uWave.value;
        u.uTextCol.value.copy(COL_GOLD);
      }

      // Losa de objetivo (baja desde arriba, 5 s y sube; siempre oscura con crema, dorada los primeros 0.5 s)
      if (fight.goal && fight.goal !== lastGoal && fight.phase !== 5) showGoal(fight.goal);
      const lesson = fight.phase === 1 && fight.hint < 6; // de uno en uno: el objetivo espera a que acabe la lección
      if (goalT > 0 && !lesson) goalT -= dt;
      const gTargetY = goalT > 0 && !lesson && !(touch && lastHintKey.length > 1) ? hud.goal.restY : H * 0.5 + hud.goal.h + 24;
      hud.goal.curY = damp(hud.goal.curY, gTargetY, 7.5, dt);
      hud.goal.mesh.position.set(hud.goal.restX, hud.goal.curY, 2);
      hud.goal.mesh.visible = hud.goal.curY < H * 0.5 + hud.goal.h + 18;
      if (hud.goal.mesh.visible) {
        if (hud.goal.goldT > 0) hud.goal.goldT = Math.max(0, hud.goal.goldT - dt);
        hud.goal.sweep = Math.min(1.45, hud.goal.sweep + dt * 2.2);
        hud.goal.wave = damp(hud.goal.wave, 0, 2.8, dt);
        const u = hud.goal.mat.userData.u;
        u.uSweep.value = hud.goal.sweep; u.uGlow.value = 1.0; u.uWave.value = hud.goal.wave;
        u.uTextCol.value.copy(COL_CREAM).lerp(COL_GOLD, sat(hud.goal.goldT / 0.12));
      }

      // Pistas y mensajes temporales (siempre oscuras con crema, doradas los primeros 0.5 s)
      if (tempMsg) { tempMsg.t -= dt; if (tempMsg.t <= 0) tempMsg = null; }
      let hText = '', hSub = '', urgent = false;
      if (!phase6) {
        if (fight.warn > 0) {
          hText = L('¡Agárrate!'); hSub = HOLD[+!!touch]; urgent = true;
        } else if (tempMsg) {
          hText = tempMsg.text; hSub = tempMsg.sub || ''; urgent = true;
        } else if (fight.hintId) {
          const h = HINTS[fight.hintId], n = fight.phase === 1 ? fight.STEPS.indexOf(fight.hintId) + 1 : 0;
          hText = fight.now ? L('¡Ahora, suelta!') : h[touch ? 2 : 1]; hSub = fight.now ? LET[+!!touch] : h[0]; urgent = fight.now;
          if (n && !touch && !fight.now && !fight.skipBasics) hSub += ' · ' + n + ' ' + L('de') + ' ' + fight.STEPS.length;
        }
      }
      const hk = hText + '|' + hSub;
      if (hk !== lastHintKey) {
        lastHintKey = hk;
        if (hText) {
          hud.hint.repaint({ label: hText, sub: hSub });
          hud.hint.goldT = 0.5;
          hud.hint.triggerSweep(1);
          if (fight.warn > 0) say(hText + ' ' + hSub);
        }
      }
      const hShow = !!hText;
      const hTop = touch, hY = hShow ? hud.hint.restY : (hTop ? 1 : -1) * (H * 0.5 + hud.hint.h + 24); // en el móvil baja desde arriba: abajo tapaba al héroe
      hud.hint.curY = damp(hud.hint.curY, hY, 9, dt);
      const shakeX = urgent && fight.warn > 0 && !still ? Math.sin(uiTime * 54) * 3.5 : 0;
      const shakeY = urgent && fight.warn > 0 && !still ? Math.cos(uiTime * 61) * 2.5 : 0;
      hud.hint.mesh.position.set(hud.hint.restX + shakeX, hud.hint.curY + shakeY, 2);
      hud.hint.mesh.visible = Math.abs(hud.hint.curY) < H * 0.5 + hud.hint.h + 16;
      if (hud.hint.mesh.visible) {
        if (hud.hint.goldT > 0) hud.hint.goldT = Math.max(0, hud.hint.goldT - dt);
        hud.hint.sweep = Math.min(1.45, hud.hint.sweep + dt * 2.4);
        hud.hint.wave = damp(hud.hint.wave, 0, 3, dt);
        const u = hud.hint.mat.userData.u;
        u.uSweep.value = hud.hint.sweep;
        u.uGlow.value = urgent ? (1.0 + Math.sin(uiTime * 12) * 0.14) : 1.0;
        u.uWave.value = hud.hint.wave;
        u.uTextCol.value.copy(COL_CREAM).lerp(COL_GOLD, sat(hud.hint.goldT / 0.12));
      }

      // Retícula y anillo de 12 runas al arrancar un nudo
      const hideRet = phase6 || (fight.phase === 5 && fight.carry);
      hud.reticle.mesh.visible = !hideRet;
      if (!hideRet) {
        const locked = !!st.target;
        hud.reticle.scale = damp(hud.reticle.scale, locked ? 0.72 : 1.0, 14, dt);
        hud.reticle.mesh.scale.setScalar(hud.reticle.scale);
        hud.reticle.mesh.rotation.z = damp(hud.reticle.mesh.rotation.z, locked ? 0.35 : 0, 10, dt);
        hud.reticle.mat.color.setHex(locked ? 0xffc85c : 0xffffff);
      }
      const ripNode = !hideRet ? fight.ripping : null;
      hud.ripRing.mesh.visible = !!ripNode;
      if (ripNode) {
        hud.ripRing.mat.uniforms.uRip.value = clamp(ripNode.rip || 0, 0, 1);
      }

      // Viñeta espinosa de daño (0.5 s)
      if (hurtT > 0) hurtT = Math.max(0, hurtT - dt);
      hurtVig.visible = hurtT > 0;
      if (hurtVig.visible) {
        const k = hurtT / 0.5;
        hurtVig.material.uniforms.uH.value = k * k;
      }

      // Flecha de borde hacia el nudo activo más cercano fuera de pantalla
      hud.arrow.mesh.visible = false;
      if (!phase6 && st.camera && st.P && fight.active) {
        const act = fight.active();
        if (act.length) {
          let best = null, bd = 1e9;
          const pp = st.P.p;
          for (let i = 0; i < act.length; i++) {
            const p = fight.nodePos(act[i]);
            const d = (p[0] - pp[0]) ** 2 + (p[1] - pp[1]) ** 2 + (p[2] - pp[2]) ** 2;
            if (d < bd) { bd = d; best = p; }
          }
          if (best) {
            _nPos.set(best[0], best[1], best[2]);
            st.camera.getWorldDirection(_camFwd);
            _toNode.copy(_nPos).sub(st.camera.position);
            const behind = _toNode.dot(_camFwd) < 0;
            _nPos.project(st.camera);
            if (behind) { _nPos.x = -_nPos.x; _nPos.y = -_nPos.y; }
            if (behind || Math.abs(_nPos.x) > 0.94 || Math.abs(_nPos.y) > 0.94) {
              const bx = W * 0.5 - Math.max(safe.left, safe.right) - 34;
              const by = H * 0.5 - Math.max(safe.top, safe.bottom) - 42;
              const dx = _nPos.x * bx, dy = _nPos.y * by;
              const s = Math.max(Math.abs(dx) / Math.max(1, bx), Math.abs(dy) / Math.max(1, by)) || 1;
              const ax = dx / s; let ay = dy / s;
              for (const b of [hud.goal, hud.hint]) if (b.mesh.visible && Math.abs(ax - b.mesh.position.x) < b.w * 0.5 + 22 && Math.abs(ay - b.mesh.position.y) < b.h * 0.5 + 22) ay = b.mesh.position.y + (b === hud.hint ? 1 : -1) * (b.h * 0.5 + 24); // no tapa los textos
              hud.arrow.mesh.position.set(ax, ay, 4);
              hud.arrow.mesh.rotation.z = Math.atan2(ay, ax) - Math.PI * 0.5;
              hud.arrow.mesh.visible = true;
              const u = hud.arrow.mat.userData.u;
              u.uSweep.value = 1.4; u.uGlow.value = 1.15 + Math.sin(uiTime * 6) * 0.25; u.uWave.value = 0;
            }
          }
        }
      }

      // Iluminación de botones táctiles al pulsar
      if (touch && touchUI) {
        for (let i = 0; i < touchUI.btns.length; i++) {
          const b = touchUI.btns[i];
          const on = touchPressed[b.id] > 0;
          b.s.curZ = damp(b.s.curZ, on ? -4 : 0, 18, dt);
          b.s.mesh.position.z = b.s.curZ;
          b.s.glow = damp(b.s.glow, on ? 1.35 : 0, 14, dt);
          const u = b.s.mat.userData.u;
          u.uSweep.value = 1.4; u.uGlow.value = b.s.glow; u.uWave.value = 0;
        }
        if (touchUI.knob.mesh.visible) {
          const u = touchUI.knob.mat.userData.u;
          u.uSweep.value = 1.4; u.uGlow.value = 0.7; u.uWave.value = 0;
        }
      }
    }

    function update(dt, st = {}) {
      const cdt = Math.min(dt || 0.016, 0.05);
      uiTime += cdt;
      syncSoundFromAudio();

      const nextMode = st.mode || 'menu';
      if (nextMode !== curMode) {
        if (curMode === 'play') resetTouch();
        prevMode = curMode;
        curMode = nextMode;
        subScreen = null;
        if (curMode === 'end' && st.fight) {
          endTimeStr = fmtTime(st.fight.time);
          if (endMonolith) endMonolith.repaint({ timeStr: endTimeStr, prize: prizeText });
        }
        if (curMode === 'play' && (prevMode === 'menu' || prevMode === 'end')) {
          waveCount = 0; tempMsg = null; lastGoal = '';
          if (st.fight?.goal) showGoal(st.fight.goal);
        }
        enterScreen(activeScreenKey(), true);
      }

      const key = activeScreenKey();
      if (key) {
        const list = screens[key], btns = buttons[key];
        for (let i = 0; i < list.length; i++) {
          const s = list[i], bi = btns.indexOf(s);
          const active = bi >= 0 && (bi === hoverIdx || bi === focusIdx);
          const pressed = bi >= 0 && bi === pressIdx;
          stepStone(s, cdt, active, pressed);
          if (active && !still) {
            sparkAcc += cdt;
            if (sparkAcc > 0.14) { sparkAcc = 0; spawnSpark(s.baseX, s.baseY, s.w * 0.72, 1); }
          }
        }
        if (key === 'end' && !still && Math.random() < cdt * 5 && endMonolith) {
          spawnSpark(endMonolith.baseX, endMonolith.baseY - endMonolith.h * 0.25, endMonolith.w * 0.8, 1);
        }
        // Suave aparición y vaivén de flora en el cairn
        if (floraFade < 1) {
          floraFade = Math.min(1, floraFade + cdt * 2.2);
          grassMat.opacity = flowerMat.opacity = mossMat.opacity = floraFade;
        }
        if (!still && floraData.grass.length) {
          const gi = floraData.grass;
          for (let i = 0; i < gi.length; i++) {
            const d = gi[i];
            _dum.position.set(d.x, d.y, d.z);
            _dum.rotation.set(0, 0, d.rz + Math.sin(uiTime * 2.1 + d.ph) * 0.11);
            _dum.scale.set(d.sc * 0.9, d.sc, d.sc * 0.5);
            _dum.updateMatrix();
            grassIM.setMatrixAt(i, _dum.matrix);
          }
          grassIM.instanceMatrix.needsUpdate = true;
        }
      } else {
        updateHUD(cdt, st);
      }

      // Actualizar partículas flotantes
      let anyP = false;
      for (let i = 0; i < PMAX; i++) {
        const p = pPool[i];
        if (p.life > 0) {
          p.life -= cdt;
          p.x += (p.vx + Math.sin(uiTime * 3 + p.ph) * 8) * cdt;
          p.y += p.vy * cdt;
          const k = sat(p.life / p.max);
          pPos[i * 3] = p.x; pPos[i * 3 + 1] = p.y; pPos[i * 3 + 2] = p.z;
          pAlpha[i] = Math.sin(k * Math.PI) * 0.85;
          pSize[i] = (4.5 + k * 4.5) * dpr;
          anyP = true;
        } else {
          pAlpha[i] = 0; pSize[i] = 0;
        }
      }
      sparkPoints.visible = anyP;
      if (anyP) {
        pGeo.attributes.position.needsUpdate = true;
        pGeo.attributes.aAlpha.needsUpdate = true;
        pGeo.attributes.aSize.needsUpdate = true;
      }
    }

    function draw(renderer) {
      renderer.setRenderTarget(null);
      renderer.clearDepth();
      renderer.render(uiScene, uiCam);
    }

    // ---------- Cámara cinematográfica ('menu' y 'end') ----------
    const _cPos = new THREE.Vector3(), _cAim = new THREE.Vector3();
    const _prevP = new THREE.Vector3(), _prevQ = new THREE.Quaternion(), _targQ = new THREE.Quaternion();
    let cinInit = false, lastCinMode = '';
    let shrineA = null, shrineDrag = 0, dragX = null;

    function cinematic(camera, mode, titan, t, dt, P) {
      const portrait = camera.aspect < 1;
      const targetFov = portrait ? 62 : 50;
      const gh = globalThis.WORLD?.height;
      const mt = still ? 0 : t;
      if (subScreen === 'shrine') { // retrato del héroe quieto, de tres cuartos; se gira arrastrando
        const h = globalThis.GAME.view.hero.group, f = _cAim.set(0, 0, 1).applyQuaternion(h.quaternion), a = (shrineA ??= Math.atan2(f.x, f.z) + 0.55) - shrineDrag, d = portrait ? 6.4 : 5.2;
        camera.position.set(h.position.x + Math.sin(a) * d, h.position.y + 1.7, h.position.z + Math.cos(a) * d);
        camera.up.set(0, 1, 0); camera.lookAt(h.position.x, h.position.y + (portrait ? 0.75 : 1), h.position.z);
        camera.fov = 40; camera.updateProjectionMatrix(); lastCinMode = 'shrine'; cinInit = false;
        return;
      }

      if (mode === 'end') {
        const bp = titan.byName.body.pos;
        const ang = still ? 0.65 : t * 0.12;
        const cx = bp[0] + Math.cos(ang) * 150;
        const cz = bp[2] + Math.sin(ang) * 150;
        const cy = Math.max(105, (gh ? gh(cx, cz) : 0) + 12);
        _cPos.set(cx, cy, cz);
        const bk = titan.restToWorld('body', [0, 82, 0]);
        _cAim.set(bk[0], bk[1], bk[2]);
      } else {
        // Este lado del titán no lo tapa ninguna roca en toda su vuelta (comprobado con rayos)
        const p = portrait
          ? titan.restToWorld('body', [-84 - 6 * Math.sin(mt * 0.1), 30, 240])
          : titan.restToWorld('body', [-90 - 8 * Math.sin(mt * 0.1), 30, 175]);
        const minY = (gh ? gh(p[0], p[2]) : 0) + 4;
        _cPos.set(p[0], Math.max(p[1], minY), p[2]);
        const a = portrait
          ? titan.restToWorld('body', [12, 86, 40])
          : titan.restToWorld('body', [-34, 60, 12]);
        _cAim.set(a[0], a[1], a[2]);
      }

      const snap = !cinInit;
      cinInit = true;
      const rate = mode === 'end' ? 1.5 : (lastCinMode === mode ? 4.0 : 1.5);
      lastCinMode = mode;

      if (snap) {
        camera.fov = targetFov;
        camera.position.copy(_cPos);
        camera.up.set(0, 1, 0);
        camera.lookAt(_cAim);
        camera.updateProjectionMatrix();
        return;
      }

      const alpha = 1 - Math.exp(-rate * Math.max(dt || 0.016, 0.001));
      _prevP.copy(camera.position);
      _prevQ.copy(camera.quaternion);
      camera.position.copy(_cPos);
      camera.up.set(0, 1, 0);
      camera.lookAt(_cAim);
      _targQ.copy(camera.quaternion);

      camera.position.copy(_prevP).lerp(_cPos, alpha);
      camera.quaternion.copy(_prevQ).slerp(_targQ, alpha);
      camera.fov = mix(camera.fov, targetFov, alpha);
      camera.updateProjectionMatrix();
    }

    resize(W, H);
    return { resize, key, event, update, draw, cinematic };
  };
})();
