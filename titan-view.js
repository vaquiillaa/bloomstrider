(() => {
  'use strict';

  globalThis.createTitanView = function createTitanView(
    THREE,
    art,
    addons,
    scene,
    view,
    titan,
    opts
  ) {
    const small = !!(opts && opts.small);
    const P = globalThis.PHYS;
    const mergeGeometries = addons && addons.mergeGeometries;
    const PI = Math.PI;
    const TAU = PI * 2;

    // ---------- Deterministic PRNG & math helpers ----------
    let rng = 0x7a91c3e5;
    function rand() {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng / 4294967296;
    }
    const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
    const mix = (a, b, t) => a + (b - a) * t;
    const smoothstep = (e0, e1, x) => {
      const u = clamp((x - e0) / (e1 - e0), 0, 1);
      return u * u * (3 - 2 * u);
    };

    const _cTmp = new THREE.Color();
    function hexLin(hex) {
      _cTmp.set(hex);
      return [_cTmp.r, _cTmp.g, _cTmp.b];
    }

    function prepGeo(geo, colorHex) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      if (g.attributes.uv) g.deleteAttribute('uv');
      if (!g.attributes.normal) g.computeVertexNormals();
      if (colorHex !== undefined) {
        const count = g.attributes.position.count;
        const arr = new Float32Array(count * 3);
        _cTmp.set(colorHex);
        for (let i = 0; i < count; i++) {
          arr[i * 3] = _cTmp.r;
          arr[i * 3 + 1] = _cTmp.g;
          arr[i * 3 + 2] = _cTmp.b;
        }
        g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      } else if (g.attributes.color) {
        // Ensure Float32Array
        const src = g.attributes.color;
        if (!(src.array instanceof Float32Array)) {
          const arr = new Float32Array(src.count * 3);
          for (let i = 0; i < src.count; i++) {
            arr[i * 3] = src.getX(i);
            arr[i * 3 + 1] = src.getY(i);
            arr[i * 3 + 2] = src.getZ(i);
          }
          g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
        }
      }
      return g;
    }

    // ---------- Shared scratch objects (zero per-frame allocations) ----------
    const _v0 = new THREE.Vector3();
    const _v1 = new THREE.Vector3();
    const _v2 = new THREE.Vector3();
    const _v3 = new THREE.Vector3();
    const _v4 = new THREE.Vector3();
    const _q0 = new THREE.Quaternion();
    const _q1 = new THREE.Quaternion();
    const _m0 = new THREE.Matrix4();
    const _e0 = new THREE.Euler();
    const _s0 = new THREE.Vector3();
    const _c0 = new THREE.Color();
    const _c1 = new THREE.Color();
    const _upAxis = new THREE.Vector3(0, 1, 0);
    const _arr3 = [0, 0, 0];
    const _arr3b = [0, 0, 0];

    // ---------- Piece table & GPU piece-transform uniforms ----------
    const pieces = titan.pieces;
    const N_PIECES = pieces.length;
    const pieceIndex = new Map();
    const piecePosU = [];
    const pieceQuatU = [];
    for (let i = 0; i < N_PIECES; i++) {
      pieceIndex.set(pieces[i], i);
      pieceIndex.set(pieces[i].name, i);
      piecePosU.push(new THREE.Vector3(pieces[i].pos[0], pieces[i].pos[1], pieces[i].pos[2]));
      pieceQuatU.push(new THREE.Vector4(pieces[i].quat[0], pieces[i].quat[1], pieces[i].quat[2], pieces[i].quat[3]));
    }
    const uPPos = { value: piecePosU };
    const uPQuat = { value: pieceQuatU };
    const uWarnGlow = { value: 1.0 };

    const bodyPiece = titan.byName.body;
    const neckPiece = titan.byName.neck;
    const headPiece = titan.byName.head;
    const jawPiece = titan.byName.jaw;
    const whale = titan.kind === 'whale';
    const bodyIdx = pieceIndex.get(bodyPiece);
    const headIdx = pieceIndex.get(headPiece);

    function wrapPieceInstancedMat(m, extra) {
      const ex = extra || {};
      const origCompile = m.onBeforeCompile;
      const origKey = m.customProgramCacheKey;
      const keyTag = ex.key || 'tp';
      const vineWind = ex.vineWind || 0;
      const tipGlow = !!ex.tipGlow;
      const selfEmissive = ex.selfEmissive || 0;

      m.onBeforeCompile = (s, renderer) => {
        if (origCompile) origCompile.call(m, s, renderer);
        s.uniforms.uPPos = uPPos;
        s.uniforms.uPQuat = uPQuat;
        s.uniforms.uWarnGlow = uWarnGlow;

        const qDecl = `
attribute float aPiece;
uniform vec3 uPPos[${N_PIECES}];
uniform vec4 uPQuat[${N_PIECES}];
vec3 qrotP(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
${tipGlow ? 'varying float vTipY;' : ''}
`;
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\n' + qDecl)
          // Fix art.mat wind using position.y when healed===2 scales transformed to 0
          .replace('max(0.,position.y);', 'max(0.,transformed.y);')
          .replace(
            '#include <defaultnormal_vertex>',
            `vec3 transformedNormal = objectNormal;
            #ifdef USE_INSTANCING
              mat3 imP = mat3( instanceMatrix );
              transformedNormal /= vec3( dot( imP[ 0 ], imP[ 0 ] ), dot( imP[ 1 ], imP[ 1 ] ), dot( imP[ 2 ], imP[ 2 ] ) );
              transformedNormal = imP * transformedNormal;
            #endif
            int pIdxN = int(aPiece + 0.5);
            transformedNormal = qrotP(uPQuat[pIdxN], transformedNormal);
            transformedNormal = normalMatrix * transformedNormal;`
          );

        if (vineWind > 0) {
          s.vertexShader = s.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            transformed.x += sin(uT * 1.55 + aRest.x * 0.45 + aRest.z * 0.35 + transformed.y * 0.7) * float(${vineWind}) * max(0., -transformed.y);
            transformed.z += cos(uT * 1.25 + aRest.z * 0.5 + transformed.y * 0.6) * float(${(vineWind * 0.65).toFixed(4)}) * max(0., -transformed.y);`
          );
        }

        if (tipGlow) {
          s.vertexShader = s.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\nvTipY = position.y;'
          );
        }

        s.vertexShader = s.vertexShader
          .replace(
            '#include <project_vertex>',
            `vec4 mvPosition = vec4( transformed, 1.0 );
            #ifdef USE_INSTANCING
              mvPosition = instanceMatrix * mvPosition;
            #endif
            int pIdxP = int(aPiece + 0.5);
            mvPosition.xyz = uPPos[pIdxP] + qrotP(uPQuat[pIdxP], mvPosition.xyz);
            mvPosition = modelViewMatrix * mvPosition;
            gl_Position = projectionMatrix * mvPosition;`
          )
          .replace(
            '#include <worldpos_vertex>',
            `#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined( USE_SHADOWMAP ) || defined( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
              vec4 worldPosition = vec4( transformed, 1.0 );
              #ifdef USE_INSTANCING
                worldPosition = instanceMatrix * worldPosition;
              #endif
              worldPosition.xyz = uPPos[pIdxP] + qrotP(uPQuat[pIdxP], worldPosition.xyz);
              worldPosition = modelMatrix * worldPosition;
            #endif`
          );

        if (tipGlow || selfEmissive > 0) {
          s.fragmentShader = s.fragmentShader.replace(
            '#include <common>',
            `#include <common>\nuniform float uWarnGlow;\n${tipGlow ? 'varying float vTipY;' : ''}`
          );
          if (tipGlow) {
            const tipLo = (ex.tipLo !== undefined ? ex.tipLo : 0.45).toFixed(3);
            const tipHi = (ex.tipHi !== undefined ? ex.tipHi : 0.98).toFixed(3);
            s.fragmentShader = s.fragmentShader.replace(
              '#include <opaque_fragment>',
              `float tTip = smoothstep(${tipLo}, ${tipHi}, vTipY);
              outgoingLight += vec3(0.95, 0.16, 0.98) * tTip * tTip * 1.65 * uWarnGlow;
              #include <opaque_fragment>`
            );
          }
          if (selfEmissive > 0) {
            s.fragmentShader = s.fragmentShader.replace(
              '#include <opaque_fragment>',
              `outgoingLight += diffuseColor.rgb * float(${selfEmissive});
              #include <opaque_fragment>`
            );
          }
        }
      };

      m.customProgramCacheKey = () => `${origKey ? origKey.call(m) : 'base'}|${keyTag}`;
      return m;
    }

    // =========================================================================
    // 1. BODY MESHES (19 pieces, healthy colors + aRest attribute)
    // =========================================================================
    const C_MOSS_A = hexLin(0x7fa23a);
    const C_MOSS_B = hexLin(0xa9b83f);
    const C_MOSS_C = hexLin(0x5c8a3a);
    const C_OCHRE = hexLin(0xc98b4f);
    const C_TERRA = hexLin(0xa8573a);
    const C_PLUM = hexLin(0x6d3b4a);
    const C_DARK_EYE = hexLin(0x3b1f2d);
    const C_BELLY = hexLin(0xf0d2a8);
    const C_STONE = hexLin(0x8c6a70);
    const C_HORN_TIP = hexLin(0xfff0cf);
    const C_HORN_BASE = hexLin(0xc98856);

    // Horn segments in head local space for exact horn coloring
    const HORN_SEGS = [
      [8, 9, 6, 15, 12, 9, 3.0, 2.4, 0.0, 0.34],
      [15, 12, 9, 21, 17, 15, 2.4, 1.7, 0.34, 0.68],
      [21, 17, 15, 24, 22, 22, 1.7, 1.0, 0.68, 1.0]
    ];
    const DORSAL_PLATES = [
      [-6, 19.5, -32],
      [6, 22.5, -12],
      [-6, 23.0, 8],
      [6, 25.5, 26]
    ];

    function hornEval(px, py, pz) {
      const ax = Math.abs(px);
      if (whale || ax < 6.5 || py < 5.0 || pz < 1.5) return null;
      let bestD = 99;
      let bestU = 0;
      for (let i = 0; i < HORN_SEGS.length; i++) {
        const s = HORN_SEGS[i];
        const bax = s[3] - s[0], bay = s[4] - s[1], baz = s[5] - s[2];
        const pax = ax - s[0], pay = py - s[1], paz = pz - s[2];
        const h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0, 1);
        const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
        const r = s[6] + (s[7] - s[6]) * h;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
        if (d < bestD) {
          bestD = d;
          bestU = s[8] + (s[9] - s[8]) * h;
        }
      }
      if (bestD < 1.65) return { d: bestD, u: bestU };
      return null;
    }

    const bodyMat = art.mat(0xffffff, { vertexColors: true, healed: 1, bump: 1 });
    const pieceMeshes = [];
    const pieceGeos = [];
    const pieceMeshByName = {};

    function cellForPiece(name) {
      let c = 1.36;
      if (name === 'body') c = 1.72;
      else if (name === 'head' || name === 'jaw') c = whale ? 1.3 : 0.96;
      return small ? c * 1.35 : c;
    }

    // Ballena: lomo azul noche con pecas, vientre crema con surcos, bordes de aleta coral y paladar rosado
    const W_COL = [0x24476a, 0x3f7f96, 0x7fc0b4, 0xf3dfbe, 0xb98a78, 0xe8836a, 0xc25a78].map(hexLin);
    const wc = [0, 0, 0], toward = (c, k) => { for (let i = 0; i < 3; i++) wc[i] = mix(wc[i], c[i], k); };
    function whaleColor(name, p, n, rx, ry, rz, macro, mid, fine) {
      for (let i = 0; i < 3; i++) wc[i] = mix(W_COL[0][i], W_COL[1][i], clamp(macro * 0.7 + mid * 0.6 - 0.15, 0, 1));
      const fin = /^(fin|tip|tail3)/.test(name);
      toward(W_COL[2], smoothstep(0.66, 0.74, P.noise3(rx * 0.21, ry * 0.21 + 4, rz * 0.21)) * 0.8); // pecas claras
      const belly = fin ? smoothstep(-0.1, -0.7, n[1]) * 0.75 : smoothstep(56 + (mid - 0.5) * 10, 47, ry) * smoothstep(-70, -40, rz);
      toward(W_COL[3], belly);
      if (!fin && belly > 0.3 && rz > -30) toward(W_COL[4], smoothstep(0.55, 0.95, Math.cos(rx * 1.5)) * 0.75 * belly); // surcos de la garganta
      if (name.startsWith('tip')) toward(W_COL[5], smoothstep(56, 66, Math.abs(rx) + fine * 4) * 0.8);
      if (name === 'tail3') toward(W_COL[5], smoothstep(18, 28, Math.abs(rx) + fine * 4) * 0.8);
      if ((name === 'head' && n[1] < -0.2 && Math.abs(p[0]) < 14 || name === 'jaw' && n[1] > 0.1 && Math.abs(p[0]) < 14.5) && p[2] < 44) toward(W_COL[6], 0.9); // por dentro de la boca
    }

    const colorOut = [0, 0, 0];
    for (let pi = 0; pi < N_PIECES; pi++) {
      const piece = pieces[pi];
      const pname = piece.name;
      const rp = piece.restPos;
      const isHead = pname === 'head';
      const isJaw = pname === 'jaw';
      const isBody = pname === 'body';
      const isFoot = pname.startsWith('ft');
      const isLeg = isFoot || pname.startsWith('lo') || pname.startsWith('up');
      const isKnee = pname.startsWith('lo');

      const colorFn = (p, n) => {
        const px = p[0], py = p[1], pz = p[2];
        const rx = px + rp[0], ry = py + rp[1], rz = pz + rp[2];

        // Multi-scale noise in rest space for seamless macro variation & vertical streaks
        const nMacro = P.noise3(rx * 0.022 + 3.1, ry * 0.022 - 1.7, rz * 0.022 + 5.4);
        const nMid = P.noise3(rx * 0.068 - 4.2, ry * 0.068 + 2.9, rz * 0.068 - 1.3);
        const nStreak = P.noise3(rx * 0.165 + (nMid - 0.5) * 1.5, ry * 0.032, rz * 0.165 - (nMid - 0.5) * 1.3);
        const nFine = P.noise3(rx * 0.25 + 8.3, ry * 0.25 - 6.1, rz * 0.25 + 2.7);

        // Shaggy warm fur-stone flanks (plum-brown -> terracotta -> ochre)
        const furT = clamp(nStreak * 0.68 + nMacro * 0.32 + (nFine - 0.5) * 0.14, 0, 1);
        let cr, cg, cb;
        if (furT < 0.45) {
          const u = furT / 0.45;
          cr = mix(C_PLUM[0], C_TERRA[0], u);
          cg = mix(C_PLUM[1], C_TERRA[1], u);
          cb = mix(C_PLUM[2], C_TERRA[2], u);
        } else {
          const u = (furT - 0.45) / 0.55;
          cr = mix(C_TERRA[0], C_OCHRE[0], u);
          cg = mix(C_TERRA[1], C_OCHRE[1], u);
          cb = mix(C_TERRA[2], C_OCHRE[2], u);
        }

        if (whale) { whaleColor(pname, p, n, rx, ry, rz, nMacro, nMid, nFine); cr = wc[0]; cg = wc[1]; cb = wc[2]; }
        // Dorsal stone plates on body
        if (!whale && isBody && py > 15) {
          let plateW = 0;
          for (let k = 0; k < DORSAL_PLATES.length; k++) {
            const dp = DORSAL_PLATES[k];
            const dx = (px - dp[0]) / 4.8;
            const dy = (py - dp[1]) / 6.0;
            const dz = (pz - dp[2]) / 4.2;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < 1.3) {
              const w = 1 - smoothstep(0.55, 1.3, d2);
              if (w > plateW) plateW = w;
            }
          }
          if (plateW > 0.001) {
            cr = mix(cr, C_STONE[0] * 0.92, plateW * 0.72);
            cg = mix(cg, C_STONE[1] * 0.92, plateW * 0.72);
            cb = mix(cb, C_STONE[2] * 0.92, plateW * 0.72);
          }
        }

        // Cream belly facing down
        if (!isFoot && !whale) {
          const bellyW = smoothstep(-0.14, -0.58, n[1] + (nMid - 0.5) * 0.18) * (isLeg ? 0.45 : 0.92);
          if (bellyW > 0.001) {
            cr = mix(cr, C_BELLY[0], bellyW);
            cg = mix(cg, C_BELLY[1], bellyW);
            cb = mix(cb, C_BELLY[2], bellyW);
          }
        }

        // Legs darker toward feet + stone toes + weathered knee rock
        if (isLeg) {
          const legDark = smoothstep(46, 6, ry);
          const dMul = mix(1.0, 0.56, legDark);
          cr *= dMul;
          cg *= dMul;
          cb *= dMul;
          if (isKnee) {
            const knD = Math.hypot(px, py - 0.5, pz - 1.5);
            const knW = (1 - smoothstep(6.2, 10.5, knD)) * 0.35;
            cr = mix(cr, C_STONE[0], knW);
            cg = mix(cg, C_STONE[1], knW);
            cb = mix(cb, C_STONE[2], knW);
          }
          if (isFoot) {
            const toeW = clamp(
              Math.max(smoothstep(3.2, 7.2, pz), smoothstep(-2.4, -5.2, py) * 0.85),
              0,
              1
            );
            if (toeW > 0.001) {
              const sShade = 0.88 + 0.24 * nFine;
              cr = mix(cr, C_STONE[0] * sShade, toeW);
              cg = mix(cg, C_STONE[1] * sShade, toeW);
              cb = mix(cb, C_STONE[2] * sShade, toeW);
            }
          }
        }

        let mossSuppress = 0;

        // Head & Jaw: cream-ochre muzzle, dark eye rings, banded ivory horns
        if (!whale && (isHead || isJaw)) {
          const muzZ = isHead ? smoothstep(13.0, 21.5, pz) : smoothstep(6.0, 15.0, pz);
          const muzY = isHead ? 1 - smoothstep(1.5, 6.2, py) : 1.0;
          const muzW = muzZ * muzY * 0.82;
          if (muzW > 0.001) {
            const mr = mix(C_OCHRE[0], C_BELLY[0], 0.56);
            const mg = mix(C_OCHRE[1], C_BELLY[1], 0.56);
            const mb = mix(C_OCHRE[2], C_BELLY[2], 0.56);
            cr = mix(cr, mr, muzW);
            cg = mix(cg, mg, muzW);
            cb = mix(cb, mb, muzW);
            mossSuppress = Math.max(mossSuppress, muzW * 0.9);
          }
          if (isHead) {
            const eyeD = Math.hypot(Math.abs(px) - 8.6, py - 3.0, pz - 16.0);
            const eyeW = 1 - smoothstep(2.6, 6.4, eyeD);
            if (eyeW > 0.001) {
              cr = mix(cr, C_DARK_EYE[0], eyeW * 0.9);
              cg = mix(cg, C_DARK_EYE[1], eyeW * 0.9);
              cb = mix(cb, C_DARK_EYE[2], eyeW * 0.9);
              mossSuppress = Math.max(mossSuppress, eyeW);
            }
            const horn = hornEval(px, py, pz);
            if (horn) {
              const hw = (1 - smoothstep(0.45, 1.65, horn.d)) * smoothstep(0.02, 0.14, horn.u);
              if (hw > 0.001) {
                const grad = smoothstep(0.04, 0.78, horn.u);
                const band = 0.80 + 0.20 * (Math.sin(horn.u * 36.0 + nFine * 1.4) * 0.5 + 0.5);
                const hr = mix(C_HORN_BASE[0], C_HORN_TIP[0], grad) * band;
                const hg = mix(C_HORN_BASE[1], C_HORN_TIP[1], grad) * band;
                const hb = mix(C_HORN_BASE[2], C_HORN_TIP[2], grad) * band;
                cr = mix(cr, hr, hw);
                cg = mix(cg, hg, hw);
                cb = mix(cb, hb, hw);
                mossSuppress = Math.max(mossSuppress, hw);
              }
            }
          }
        }

        // Upward-facing moss (n.y > 0.45, soft noisy border)
        if (!isFoot && !isJaw && !/^(fin|tip|tail3)/.test(pname)) {
          const mossEdge = n[1] + (nMid - 0.5) * 0.22 + (nFine - 0.5) * 0.1;
          const heightMask = smoothstep(14, 28, ry);
          const mossT = smoothstep(0.42, 0.62, mossEdge) * heightMask * (1 - mossSuppress);
          if (mossT > 0.001) {
            const mTone = clamp(nMacro * 0.62 + nMid * 0.38, 0, 1);
            let mr, mg, mb;
            if (mTone < 0.48) {
              const u = mTone / 0.48;
              mr = mix(C_MOSS_C[0], C_MOSS_A[0], u);
              mg = mix(C_MOSS_C[1], C_MOSS_A[1], u);
              mb = mix(C_MOSS_C[2], C_MOSS_A[2], u);
            } else {
              const u = (mTone - 0.48) / 0.52;
              mr = mix(C_MOSS_A[0], C_MOSS_B[0], u);
              mg = mix(C_MOSS_A[1], C_MOSS_B[1], u);
              mb = mix(C_MOSS_A[2], C_MOSS_B[2], u);
            }
            cr = mix(cr, mr, mossT);
            cg = mix(cg, mg, mossT);
            cb = mix(cb, mb, mossT);
          }
        }

        // Big low-frequency tonal variation so no surface is flat
        // Oclusión: donde otra pieza (o un pliegue) queda cerca, se oscurece
        let near = 1;
        for (const o of pieces) {
          const q = [rx + n[0] * 4 - o.restPos[0], ry + n[1] * 4 - o.restPos[1], rz + n[2] * 4 - o.restPos[2]];
          if (Math.hypot(q[0] - o.bc[0], q[1] - o.bc[1], q[2] - o.bc[2]) > o.br + 4) continue;
          near = Math.min(near, P.sdfLocal(o, q[0], q[1], q[2]) / 4);
        }
        const macroMod = (0.84 + 0.30 * nMacro + 0.08 * (nFine - 0.5)) * (0.42 + 0.58 * clamp(near, 0, 1));
        colorOut[0] = clamp(cr * macroMod, 0.015, 1.35);
        colorOut[1] = clamp(cg * macroMod, 0.015, 1.35);
        colorOut[2] = clamp(cb * macroMod, 0.015, 1.35);
        return colorOut;
      };

      const geo = view.meshPiece(piece, cellForPiece(pname), colorFn);
      const posAttr = geo.attributes.position;
      if (posAttr && posAttr.count > 0) {
        const restArr = new Float32Array(posAttr.count * 3);
        for (let i = 0; i < posAttr.count; i++) {
          restArr[i * 3] = posAttr.getX(i) + rp[0];
          restArr[i * 3 + 1] = posAttr.getY(i) + rp[1];
          restArr[i * 3 + 2] = posAttr.getZ(i) + rp[2];
        }
        geo.setAttribute('aRest', new THREE.BufferAttribute(restArr, 3));
      }

      const mesh = new THREE.Mesh(geo, bodyMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.position.set(piece.pos[0], piece.pos[1], piece.pos[2]);
      mesh.quaternion.set(piece.quat[0], piece.quat[1], piece.quat[2], piece.quat[3]);
      scene.add(mesh);

      pieceMeshes.push(mesh);
      pieceGeos.push(geo);
      pieceMeshByName[pname] = mesh;
    }

    const bodyMesh = pieceMeshByName.body;
    const headMesh = pieceMeshByName.head;

    // =========================================================================
    // 2. SURFACE SAMPLERS, BODY TOP HEIGHT TABLE & HEALING-FRONT POINTS
    // =========================================================================
    function buildSurfaceSampler(pi, filterFn) {
      const geo = pieceGeos[pi];
      const pos = geo.attributes.position;
      const nor = geo.attributes.normal;
      const idx = geo.index;
      if (!pos || !nor || !idx) return { tris: [], cdf: [], totalArea: 0 };

      const tris = [];
      const cdf = [];
      let totalArea = 0;

      for (let i = 0; i < idx.count; i += 3) {
        const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
        const ax = pos.getX(a), ay = pos.getY(a), az = pos.getZ(a);
        const bx = pos.getX(b), by = pos.getY(b), bz = pos.getZ(b);
        const cx = pos.getX(c), cy = pos.getY(c), cz = pos.getZ(c);
        const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3, mz = (az + bz + cz) / 3;
        const nx = (nor.getX(a) + nor.getX(b) + nor.getX(c)) / 3;
        const ny = (nor.getY(a) + nor.getY(b) + nor.getY(c)) / 3;
        const nz = (nor.getZ(a) + nor.getZ(b) + nor.getZ(c)) / 3;
        const nl = Math.hypot(nx, ny, nz);
        if (nl < 1e-5) continue;
        const nnx = nx / nl, nny = ny / nl, nnz = nz / nl;
        if (filterFn && !filterFn(mx, my, mz, nnx, nny, nnz)) continue;

        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const vx = cx - ax, vy = cy - ay, vz = cz - az;
        const ex = uy * vz - uz * vy, ey = uz * vx - ux * vz, ez = ux * vy - uy * vx;
        const area = 0.5 * Math.hypot(ex, ey, ez);
        if (area < 1e-4) continue;
        totalArea += area;
        tris.push(ax, ay, az, bx, by, bz, cx, cy, cz, nnx, nny, nnz);
        cdf.push(totalArea);
      }
      return { tris, cdf, totalArea };
    }

    function pickSample(sampler, outP, outN) {
      const target = rand() * sampler.totalArea;
      const cdf = sampler.cdf;
      let lo = 0, hi = cdf.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cdf[mid] < target) lo = mid + 1;
        else hi = mid;
      }
      let r1 = rand(), r2 = rand();
      if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
      const r0 = 1 - r1 - r2;
      const o = lo * 12;
      const t = sampler.tris;
      outP[0] = t[o] * r0 + t[o + 3] * r1 + t[o + 6] * r2;
      outP[1] = t[o + 1] * r0 + t[o + 4] * r1 + t[o + 7] * r2;
      outP[2] = t[o + 2] * r0 + t[o + 5] * r1 + t[o + 8] * r2;
      outN[0] = t[o + 9];
      outN[1] = t[o + 10];
      outN[2] = t[o + 11];
    }

    function projectLocal(piece, lp, targetSdf) {
      let x = lp[0], y = lp[1], z = lp[2];
      const pt = [x, y, z];
      for (let it = 0; it < 6; it++) {
        const d = P.sdfLocal(piece, x, y, z) - targetSdf;
        if (Math.abs(d) < 0.02) break;
        pt[0] = x; pt[1] = y; pt[2] = z;
        const g = P.gradLocal(piece, pt, 0.25);
        const step = clamp(d, -3, 3);
        x -= g[0] * step;
        y -= g[1] * step;
        z -= g[2] * step;
      }
      lp[0] = x; lp[1] = y; lp[2] = z;
      return P.gradLocal(piece, lp, 0.25);
    }

    function rayMarchTopY(piece, x, z, yStart, yMin) {
      let y = yStart;
      for (let s = 0; s < 48 && y >= yMin; s++) {
        const d = P.sdfLocal(piece, x, y, z);
        if (d < 0.08) {
          // Refine vertically
          for (let r = 0; r < 3; r++) {
            const dr = P.sdfLocal(piece, x, y, z);
            const dy = P.sdfLocal(piece, x, y + 0.15, z) - dr;
            if (Math.abs(dy) > 1e-4) y -= clamp((dr * 0.15) / dy, -1.0, 1.0);
          }
          return y;
        }
        y -= Math.max(0.28, d * 0.82);
      }
      return -999;
    }

    // Precomputed body top-surface height table for wave thorn attacks
    const TOP_X0 = -18, TOP_X1 = 18, TOP_NX = 25;
    const TOP_Z0 = -48, TOP_Z1 = 48, TOP_NZ = 65;
    const TOP_DX = (TOP_X1 - TOP_X0) / (TOP_NX - 1);
    const TOP_DZ = (TOP_Z1 - TOP_Z0) / (TOP_NZ - 1);
    const bodyTopY = new Float32Array(TOP_NX * TOP_NZ);

    for (let iz = 0; iz < TOP_NZ; iz++) {
      const z = TOP_Z0 + iz * TOP_DZ;
      for (let ix = 0; ix < TOP_NX; ix++) {
        const x = TOP_X0 + ix * TOP_DX;
        bodyTopY[iz * TOP_NX + ix] = rayMarchTopY(bodyPiece, x, z, 32, 0);
      }
    }

    function lookupBodyTopY(x, z) {
      const fx = (x - TOP_X0) / TOP_DX;
      const fz = (z - TOP_Z0) / TOP_DZ;
      if (fx < 0 || fx >= TOP_NX - 1 || fz < 0 || fz >= TOP_NZ - 1) return -999;
      const ix = fx | 0, iz = fz | 0;
      const tx = fx - ix, tz = fz - iz;
      const i00 = iz * TOP_NX + ix;
      const y00 = bodyTopY[i00];
      const y10 = bodyTopY[i00 + 1];
      const y01 = bodyTopY[i00 + TOP_NX];
      const y11 = bodyTopY[i00 + TOP_NX + 1];
      if (y00 < -500 || y10 < -500 || y01 < -500 || y11 < -500) return -999;
      return mix(mix(y00, y10, tx), mix(y01, y11, tx), tz);
    }

    // Pre-sampled surface points sorted by distance from heart for healing-wave petal bursts
    const heartNode = titan.nodes.find((n) => n.phase === 4) || titan.nodes[titan.nodes.length - 1];
    const heartRest = heartNode.rest;
    const healFrontPoints = [];
    for (let pi = 0; pi < N_PIECES; pi++) {
      const geo = pieceGeos[pi];
      const pos = geo.attributes.position;
      if (!pos || pos.count === 0) continue;
      const rp = pieces[pi].restPos;
      const want = pi === bodyIdx ? 90 : 12;
      const stride = Math.max(1, Math.floor(pos.count / want));
      for (let i = 0; i < pos.count; i += stride) {
        const lx = pos.getX(i), ly = pos.getY(i), lz = pos.getZ(i);
        const rx = lx + rp[0], ry = ly + rp[1], rz = lz + rp[2];
        const dist = Math.hypot(rx - heartRest[0], ry - heartRest[1], rz - heartRest[2]);
        healFrontPoints.push({ pi, lx, ly, lz, dist });
      }
    }
    healFrontPoints.sort((a, b) => a.dist - b.dist);

    // =========================================================================
    // 3. EYES (dark spheres, look-tracking irises, blinking/roaring eyelids)
    // =========================================================================
    const EYE_SOCKETS = [
      { sx: 1, pos: new THREE.Vector3(8.35, 3.0, 15.65), fwd: new THREE.Vector3(0.81, 0.08, 0.58).normalize() },
      { sx: -1, pos: new THREE.Vector3(-8.35, 3.0, 15.65), fwd: new THREE.Vector3(-0.81, 0.08, 0.58).normalize() }
    ];
    if (whale) for (const e of EYE_SOCKETS) { // a los lados de la cabeza, sobre la comisura
      const a = [e.sx * 24, 1.5, 24], n = projectLocal(headPiece, a, -0.7);
      e.pos.set(a[0], a[1], a[2]); e.fwd.set(n[0], n[1] * 0.4, n[2]).normalize();
    }
    const eyeScleraMat = art.mat(0x160a1c, { grain: 0.2 });
    const eyeScleraIM = new THREE.InstancedMesh(new THREE.SphereGeometry(2.9, 14, 10), eyeScleraMat, 2);
    eyeScleraIM.frustumCulled = false;
    for (let i = 0; i < 2; i++) {
      _m0.makeTranslation(EYE_SOCKETS[i].pos.x, EYE_SOCKETS[i].pos.y, EYE_SOCKETS[i].pos.z);
      eyeScleraIM.setMatrixAt(i, _m0);
    }
    eyeScleraIM.instanceMatrix.needsUpdate = true;
    headMesh.add(eyeScleraIM);

    const C_EYE_SICK = new THREE.Color(0xd04be0);
    const C_EYE_HEAL = new THREE.Color(0xffb84a);
    const eyeIrisMat = art.mat(0xd04be0, { emissive: 0xd04be0, emissiveIntensity: 1.55, grain: 0.12 });
    const irisGeo = new THREE.SphereGeometry(1.52, 14, 10);
    irisGeo.scale(1.0, 1.0, 0.52);
    const eyeIrisIM = new THREE.InstancedMesh(irisGeo, eyeIrisMat, 2);
    eyeIrisIM.frustumCulled = false;
    headMesh.add(eyeIrisIM);

    const C_LID_SICK = new THREE.Color(0x3a243d);
    const C_LID_HEAL = new THREE.Color(0x7c4a3e);
    const eyeLidMat = art.mat(0x3a243d, { side: THREE.DoubleSide, grain: 0.55 });
    const lidGeo = new THREE.SphereGeometry(3.12, 12, 6, 0, TAU, 0, PI * 0.52);
    const eyeLidIM = new THREE.InstancedMesh(lidGeo, eyeLidMat, 4);
    eyeLidIM.frustumCulled = false;
    headMesh.add(eyeLidIM);

    const _eyeLookLocal = new THREE.Vector3();
    const _eyeDir = new THREE.Vector3();
    const _eyeBasisX = new THREE.Vector3();
    const _eyeBasisY = new THREE.Vector3();
    const _zAxis = new THREE.Vector3(0, 0, 1);
    let blinkTimer = 3.5;
    let blinkPhase = 0; // >0 while blinking
    let blinkDur = 0.22;

    function updateEyes(dt, bloomVal, warnMul) {
      // Blinking every 3..7 s
      if (blinkPhase > 0) {
        blinkPhase -= dt;
        if (blinkPhase < 0) blinkPhase = 0;
      } else {
        blinkTimer -= dt;
        if (blinkTimer <= 0) {
          blinkPhase = blinkDur;
          blinkTimer = 3.0 + rand() * 4.0;
        }
      }
      const blinkAmt = blinkPhase > 0 ? Math.sin((blinkPhase / blinkDur) * PI) : 0;
      const roarAmt = clamp(Math.max(titan.s.roar || 0, titan.ctrl.roar || 0), 0, 1);
      const lidClose = clamp(Math.max(blinkAmt, roarAmt * 0.42 + bloomVal * 0.08), 0, 1);

      // Iris & lid colors lerped by bloom + telegraph boost
      eyeIrisMat.color.copy(C_EYE_SICK).lerp(C_EYE_HEAL, bloomVal);
      eyeIrisMat.emissive.copy(eyeIrisMat.color);
      eyeIrisMat.emissiveIntensity = mix(1.55, 1.85, bloomVal) * warnMul;
      eyeLidMat.color.copy(C_LID_SICK).lerp(C_LID_HEAL, bloomVal);

      const hasLook = !!titan.ctrl.look;
      if (hasLook) {
        const lk = P.toLocal(headPiece, titan.ctrl.look);
        _eyeLookLocal.set(lk[0], lk[1], lk[2]);
      }

      for (let i = 0; i < 2; i++) {
        const es = EYE_SOCKETS[i];
        _eyeDir.copy(es.fwd);
        if (hasLook) {
          _v0.subVectors(_eyeLookLocal, es.pos);
          if (_v0.lengthSq() > 1e-4) {
            _v0.normalize();
            // Clamp gaze deflection cleanly inside the eye socket
            const d = _v0.dot(es.fwd);
            if (d > -0.25) {
              _v1.copy(_v0).addScaledVector(es.fwd, -d);
              const sideLen = _v1.length();
              const maxSin = 0.42; // ~25 deg max pupil deflection
              if (sideLen > 1e-4) {
                const clampedSin = Math.min(sideLen, maxSin);
                _eyeDir.copy(es.fwd).multiplyScalar(Math.sqrt(1 - clampedSin * clampedSin))
                  .addScaledVector(_v1, clampedSin / sideLen).normalize();
              }
            }
          }
        }

        // Iris on front surface of dark eyeball
        _v2.copy(es.pos).addScaledVector(_eyeDir, 2.38);
        _q0.setFromUnitVectors(_zAxis, _eyeDir);
        const irisScale = 1.0 + roarAmt * 0.08;
        _s0.set(irisScale, irisScale * (1 - roarAmt * 0.12), irisScale);
        _m0.compose(_v2, _q0, _s0);
        eyeIrisIM.setMatrixAt(i, _m0);

        // Eyelids: build local basis aligned with socket forward (Z = es.fwd, Y = up, X = right)
        _eyeBasisX.crossVectors(_upAxis, es.fwd).normalize();
        _eyeBasisY.crossVectors(es.fwd, _eyeBasisX).normalize();
        _m0.makeBasis(_eyeBasisX, _eyeBasisY, es.fwd);
        _q0.setFromRotationMatrix(_m0);

        // Upper lid rotates forward around local +X to close; lower lid rotates upward from bottom
        const upperTilt = mix(-0.78, 0.04, lidClose);
        const lowerTilt = mix(PI + 0.82, PI - 0.02, lidClose);

        _q1.setFromAxisAngle(_v3.set(1, 0, 0), upperTilt);
        _q1.premultiply(_q0);
        _s0.set(1, 1, 1);
        _m0.compose(es.pos, _q1, _s0);
        eyeLidIM.setMatrixAt(i * 2, _m0);

        _q1.setFromAxisAngle(_v3.set(1, 0, 0), lowerTilt);
        _q1.premultiply(_q0);
        _m0.compose(es.pos, _q1, _s0);
        eyeLidIM.setMatrixAt(i * 2 + 1, _m0);
      }

      eyeIrisIM.instanceMatrix.needsUpdate = true;
      eyeLidIM.instanceMatrix.needsUpdate = true;
    }

    // =========================================================================
    // 4. FLORA ON THE TITAN (healed: 2, GPU piece-transformed InstancedMeshes)
    // =========================================================================
    // Samplers for upward-facing surfaces (n.y > 0.55)
    const FLORA_PIECES = ['body', 'neck', 'head', 'tail1', 'tail2', 'tail3', 'upBL', 'upFL', 'upBR', 'upFR'].filter((n) => pieceIndex.has(n));
    const samplers = {};
    let extraUpArea = 0;

    for (let i = 0; i < FLORA_PIECES.length; i++) {
      const name = FLORA_PIECES[i];
      const pi = pieceIndex.get(name);
      const isHead = name === 'head';
      const smp = buildSurfaceSampler(pi, (x, y, z, nx, ny, nz) => {
        if (ny <= 0.55) return false;
        if (isHead && (Math.abs(x) > 8.8 || z > 18.5)) return false;
        return true;
      });
      samplers[name] = { pi, smp };
      if (name !== 'body') extraUpArea += smp.totalArea;
    }

    // --- 4a. Grass blades (body 5000, neck/head/tails/thighs 1800; small: half) ---
    const grassBodyN = small ? 2500 : 5000;
    const grassExtraN = small ? 900 : 1800;
    const grassTotal = grassBodyN + grassExtraN;

    const grassGeo = art.blade.clone();
    grassGeo.scale(2.2, 2.2, 2.2);
    const grassRest = new Float32Array(grassTotal * 3);
    const grassPiece = new Float32Array(grassTotal);
    grassGeo.setAttribute('aRest', new THREE.InstancedBufferAttribute(grassRest, 3));
    grassGeo.setAttribute('aPiece', new THREE.InstancedBufferAttribute(grassPiece, 1));

    const grassMat = wrapPieceInstancedMat(
      art.mat(0xffffff, { side: THREE.DoubleSide, up: true, wind: 0.22, healed: 2 }),
      { key: 'titan-grass' }
    );
    const grassIM = new THREE.InstancedMesh(grassGeo, grassMat, grassTotal);
    grassIM.frustumCulled = false;
    grassIM.castShadow = false;
    grassIM.receiveShadow = true;

    const GRASS_PALETTE = [0x6f9c34, 0x8fb63e, 0x557f35, 0xa9b83f, 0xc2bf4a];
    let gCursor = 0;

    function fillGrassFor(name, count) {
      const entry = samplers[name];
      if (!entry || entry.smp.totalArea <= 0) return;
      const rp = pieces[entry.pi].restPos;
      for (let i = 0; i < count && gCursor < grassTotal; i++) {
        pickSample(entry.smp, _arr3, _arr3b);
        // Slightly tilt blade toward surface normal blended with world up
        _v0.set(_arr3b[0] * 0.55, _arr3b[1] * 0.55 + 0.45, _arr3b[2] * 0.55).normalize();
        _q0.setFromUnitVectors(_upAxis, _v0);
        _q1.setFromAxisAngle(_upAxis, rand() * TAU);
        _q0.multiply(_q1);

        const sx = 0.78 + rand() * 0.55;
        const sy = 0.68 + rand() * 0.72;
        _v1.set(_arr3[0], _arr3[1] - 0.14, _arr3[2]);
        _s0.set(sx, sy, sx);
        _m0.compose(_v1, _q0, _s0);
        grassIM.setMatrixAt(gCursor, _m0);

        _c0.set(GRASS_PALETTE[(rand() * GRASS_PALETTE.length) | 0]).multiplyScalar(0.84 + rand() * 0.30);
        grassIM.setColorAt(gCursor, _c0);

        grassRest[gCursor * 3] = _arr3[0] + rp[0];
        grassRest[gCursor * 3 + 1] = _arr3[1] + rp[1];
        grassRest[gCursor * 3 + 2] = _arr3[2] + rp[2];
        grassPiece[gCursor] = entry.pi;
        gCursor++;
      }
    }

    fillGrassFor('body', grassBodyN);
    let grassRem = grassExtraN;
    for (let i = 1; i < FLORA_PIECES.length; i++) {
      const name = FLORA_PIECES[i];
      const isLast = i === FLORA_PIECES.length - 1;
      const share = isLast
        ? grassRem
        : Math.round(grassExtraN * (samplers[name].smp.totalArea / Math.max(1e-3, extraUpArea)));
      const take = Math.min(grassRem, share);
      fillGrassFor(name, take);
      grassRem -= take;
    }
    grassIM.count = gCursor;
    grassIM.instanceMatrix.needsUpdate = true;
    grassIM.instanceColor.needsUpdate = true;
    scene.add(grassIM);

    // --- 4b. Flowers (clumps, 900 total, bigger on shoulders) ---
    function makeBlossomLumpGeo() {
      // Painterly 5-petal rounded organic lump (10 triangles)
      const pos = [];
      const idx = [];
      pos.push(0, 0.85, 0);   // 0: top
      pos.push(0, -0.52, 0);  // 1: bottom
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        const r = 0.92 + (i % 2) * 0.14;
        pos.push(Math.cos(a) * r, 0.16 + ((i * 3) % 5) * 0.04, Math.sin(a) * r);
      }
      for (let i = 0; i < 5; i++) {
        const a = 2 + i;
        const b = 2 + ((i + 1) % 5);
        idx.push(0, b, a);
        idx.push(1, a, b);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.translate(0, 0.35, 0);
      return g;
    }

    const flowerTotal = small ? 520 : 900;
    const flowerGeo = makeBlossomLumpGeo();
    const flowerRest = new Float32Array(flowerTotal * 3);
    const flowerPiece = new Float32Array(flowerTotal);
    flowerGeo.setAttribute('aRest', new THREE.InstancedBufferAttribute(flowerRest, 3));
    flowerGeo.setAttribute('aPiece', new THREE.InstancedBufferAttribute(flowerPiece, 1));

    const flowerMat = wrapPieceInstancedMat(
      art.mat(0xffffff, { grain: 0.42, wind: 0.14, healed: 2 }),
      { key: 'titan-flowers' }
    );
    const flowerIM = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerTotal);
    flowerIM.frustumCulled = false;
    flowerIM.castShadow = false;
    flowerIM.receiveShadow = true;

    const FLOWER_PALETTE = [0xff7a5c, 0xffd35c, 0xfff0dc, 0xe98ac0, 0xf08aa0];
    const clumpCount = small ? 52 : 84;
    const perClump = Math.ceil(flowerTotal / clumpCount);
    let fCursor = 0;

    for (let cl = 0; cl < clumpCount && fCursor < flowerTotal; cl++) {
      // ~68% clumps on body (including lush shoulder clumps), rest on neck/head/tails/thighs
      let name = 'body';
      if (cl >= Math.floor(clumpCount * 0.68)) {
        name = FLORA_PIECES[1 + ((cl * 7) % (FLORA_PIECES.length - 1))];
      }
      const entry = samplers[name];
      if (!entry || entry.smp.totalArea <= 0) continue;
      const pc = pieces[entry.pi];
      const rp = pc.restPos;
      pickSample(entry.smp, _arr3, _arr3b);
      const cx = _arr3[0], cy = _arr3[1], cz = _arr3[2];
      const clumpHex = FLOWER_PALETTE[(rand() * FLOWER_PALETTE.length) | 0];
      const clumpRadius = name === 'body' ? (2.2 + rand() * 3.0) : (1.4 + rand() * 1.8);

      for (let j = 0; j < perClump && fCursor < flowerTotal; j++) {
        const ang = rand() * TAU;
        const rad = Math.sqrt(rand()) * clumpRadius;
        _arr3[0] = cx + Math.cos(ang) * rad;
        _arr3[1] = cy + 0.6;
        _arr3[2] = cz + Math.sin(ang) * rad;
        const gn = projectLocal(pc, _arr3, 0.02);
        if (gn[1] < 0.45) continue;

        const onShoulders = name === 'body' && _arr3[2] > 12 && _arr3[2] < 36;
        const rBase = onShoulders ? (0.48 + rand() * 0.34) : (0.35 + rand() * 0.25);

        _v0.set(gn[0], gn[1], gn[2]).normalize();
        _q0.setFromUnitVectors(_upAxis, _v0);
        _q1.setFromAxisAngle(_upAxis, rand() * TAU);
        _q0.multiply(_q1);

        _v1.set(_arr3[0], _arr3[1], _arr3[2]);
        _s0.set(rBase, rBase * (0.8 + rand() * 0.42), rBase);
        _m0.compose(_v1, _q0, _s0);
        flowerIM.setMatrixAt(fCursor, _m0);

        const hex = rand() < 0.72 ? clumpHex : FLOWER_PALETTE[(rand() * FLOWER_PALETTE.length) | 0];
        _c0.set(hex).multiplyScalar(0.90 + rand() * 0.20);
        flowerIM.setColorAt(fCursor, _c0);

        flowerRest[fCursor * 3] = _arr3[0] + rp[0];
        flowerRest[fCursor * 3 + 1] = _arr3[1] + rp[1];
        flowerRest[fCursor * 3 + 2] = _arr3[2] + rp[2];
        flowerPiece[fCursor] = entry.pi;
        fCursor++;
      }
    }
    flowerIM.count = fCursor;
    flowerIM.instanceMatrix.needsUpdate = true;
    flowerIM.instanceColor.needsUpdate = true;
    scene.add(flowerIM);

    // --- 4c. Hanging vines with flowers on flanks and horns (~40 thin strips) ---
    function makeHangingVineGeo() {
      const segs = 7;
      const strip = art.grid(
        2,
        segs,
        (u, v, out) => {
          const w = mix(0.24, 0.05, v);
          const x = (u - 0.5) * 2 * w + Math.sin(v * 5.2) * 0.14;
          const y = -v * 5.6;
          const z = Math.cos(v * 3.8) * 0.12 + v * 0.18;
          out.set(x, y, z);
        },
        (u, v) => (v > 0.65 ? 0x6f9c34 : 0x4b7832)
      );
      const parts = [prepGeo(strip)];
      const budCols = [0xf08aa0, 0xffd35c, 0xfff0dc];
      for (let b = 0; b < 3; b++) {
        const v = 0.26 + b * 0.27;
        const bud = makeBlossomLumpGeo();
        bud.scale(0.28, 0.28, 0.28);
        bud.translate(Math.sin(v * 5.2) * 0.14 + (b % 2 === 0 ? 0.14 : -0.14), -v * 5.6, Math.cos(v * 3.8) * 0.12 + 0.16);
        parts.push(prepGeo(bud, budCols[b]));
      }
      const merged = mergeGeometries(parts, false);
      for (let i = 0; i < parts.length; i++) parts[i].dispose();
      strip.dispose();
      return merged;
    }

    const vineTotal = 42;
    const vineGeo = makeHangingVineGeo();
    const vineRest = new Float32Array(vineTotal * 3);
    const vinePiece = new Float32Array(vineTotal);
    vineGeo.setAttribute('aRest', new THREE.InstancedBufferAttribute(vineRest, 3));
    vineGeo.setAttribute('aPiece', new THREE.InstancedBufferAttribute(vinePiece, 1));

    const vineMat = wrapPieceInstancedMat(
      art.mat(0xffffff, { vertexColors: true, side: THREE.DoubleSide, up: true, healed: 2 }),
      { key: 'titan-vines', vineWind: 0.18 }
    );
    const vineIM = new THREE.InstancedMesh(vineGeo, vineMat, vineTotal);
    vineIM.frustumCulled = false;
    vineIM.castShadow = false;
    vineIM.receiveShadow = true;

    const flankSampler = buildSurfaceSampler(bodyIdx, (x, y, z, nx, ny, nz) =>
      Math.abs(nx) > 0.55 && ny > -0.12 && ny < 0.52 && y > 3.5 && Math.abs(z) < 38
    );

    let vCursor = 0;
    // 32 hanging vines along body flanks
    for (let i = 0; i < 32 && flankSampler.totalArea > 0; i++) {
      pickSample(flankSampler, _arr3, _arr3b);
      const sx = _arr3[0] >= 0 ? 1 : -1;
      const yaw = Math.atan2(_arr3b[0], _arr3b[2]);
      _e0.set(0.08, yaw, -sx * 0.08);
      _q0.setFromEuler(_e0);
      const sc = 0.8 + rand() * 0.72;
      _v0.set(_arr3[0] + _arr3b[0] * 0.25, _arr3[1], _arr3[2] + _arr3b[2] * 0.25);
      _s0.set(sc * 0.9, sc, sc * 0.9);
      _m0.compose(_v0, _q0, _s0);
      vineIM.setMatrixAt(vCursor, _m0);

      vineRest[vCursor * 3] = _arr3[0] + bodyPiece.restPos[0];
      vineRest[vCursor * 3 + 1] = _arr3[1] + bodyPiece.restPos[1];
      vineRest[vCursor * 3 + 2] = _arr3[2] + bodyPiece.restPos[2];
      vinePiece[vCursor] = bodyIdx;
      vCursor++;
    }
    // 10 hanging vines draping from left & right horns
    for (let i = 0; i < (whale ? 0 : 10); i++) {
      const side = i < 5 ? 1 : -1;
      const t = 0.18 + ((i % 5) / 4) * 0.68;
      const segIdx = t < 0.34 ? 0 : t < 0.68 ? 1 : 2;
      const seg = HORN_SEGS[segIdx];
      const u = clamp((t - seg[8]) / (seg[9] - seg[8]), 0, 1);
      const hx = side * mix(seg[0], seg[3], u);
      const hy = mix(seg[1], seg[4], u) - mix(seg[6], seg[7], u) * 0.65;
      const hz = mix(seg[2], seg[5], u);

      _e0.set(0.05, rand() * TAU, 0);
      _q0.setFromEuler(_e0);
      const sc = 0.58 + rand() * 0.45;
      _v0.set(hx, hy, hz);
      _s0.set(sc, sc, sc);
      _m0.compose(_v0, _q0, _s0);
      vineIM.setMatrixAt(vCursor, _m0);

      vineRest[vCursor * 3] = hx + headPiece.restPos[0];
      vineRest[vCursor * 3 + 1] = hy + headPiece.restPos[1];
      vineRest[vCursor * 3 + 2] = hz + headPiece.restPos[2];
      vinePiece[vCursor] = headIdx;
      vCursor++;
    }
    vineIM.count = vCursor;
    vineIM.instanceMatrix.needsUpdate = true;
    scene.add(vineIM);

    // --- 4d. 16 Trees from art.makeTree('pink'|'green'|'autumn') ---
    // Keep central path of back (|x| < 9) completely free of trees!
    const TREE_SPECS = [
      // 12 trees on body back sides & shoulders (|x| >= 10.5)
      { piece: 'body', x: -12.5, z: -28, s: 2.35, pal: 'green' },
      { piece: 'body', x: 13.0, z: -26, s: 2.55, pal: 'autumn' },
      { piece: 'body', x: -14.8, z: -15, s: 2.75, pal: 'green' },
      { piece: 'body', x: 14.5, z: -13, s: 2.20, pal: 'pink' },
      { piece: 'body', x: -15.2, z: -2, s: 2.10, pal: 'autumn' },
      { piece: 'body', x: 15.0, z: 0, s: 2.85, pal: 'green' },
      { piece: 'body', x: -14.0, z: 10, s: 2.60, pal: 'pink' },
      { piece: 'body', x: 13.8, z: 12, s: 2.45, pal: 'green' },
      { piece: 'body', x: -11.5, z: 22, s: 2.95, pal: 'green' },
      { piece: 'body', x: 11.8, z: 24, s: 2.80, pal: 'autumn' },
      { piece: 'body', x: -10.6, z: 31, s: 2.15, pal: 'pink' },
      { piece: 'body', x: 10.8, z: 31, s: 2.25, pal: 'green' },
      // 4 small pink trees crowning around the skull (leaving center standable)
      { piece: 'head', x: -6.4, z: 4.5, s: 1.65, pal: 'pink' },
      { piece: 'head', x: 6.4, z: 4.5, s: 1.72, pal: 'pink' },
      { piece: 'head', x: -5.8, z: 12.8, s: 1.60, pal: 'pink' },
      { piece: 'head', x: 5.8, z: 12.8, s: 1.62, pal: 'pink' }
    ];

    // Condense art.makeTree crown geometry to stay well under 90k total tris while keeping exact palette & painterly leaves
    function buildTreeAssets(paletteName) {
      const sample = art.makeTree(paletteName);
      const trunkGeo = sample.children[0].geometry;
      const rawCrown = sample.children[1].geometry;
      const rPos = rawCrown.attributes.position;
      const rNor = rawCrown.attributes.normal;
      const rCol = rawCrown.attributes.color;

      // art.makeTree puts 5 cores (540 verts each = 180 tris) + leaf diamonds (6 verts each)
      const CROWNS = [
        [0, 2.8, 0, 1.15],
        [0.9, 2.4, 0.3, 0.8],
        [-0.85, 2.5, 0.2, 0.85],
        [0.1, 2.5, -0.85, 0.8],
        [0.15, 3.6, 0.1, 0.75]
      ];
      const CORE_VERTS = 540;
      const totalVerts = rPos.count;

      if (totalVerts <= 1800 || totalVerts < 5 * CORE_VERTS + 60) {
        return { trunkGeo, crownGeo: rawCrown };
      }

      const leafTotalVerts = totalVerts - 5 * CORE_VERTS;
      const sumR2 = 1.15 * 1.15 + 0.8 * 0.8 + 0.85 * 0.85 + 0.8 * 0.8 + 0.75 * 0.75;
      let leafDensity = leafTotalVerts / (6 * sumR2);
      if (Math.abs(leafDensity - 130) < 2) leafDensity = 130;
      else if (Math.abs(leafDensity - 260) < 2) leafDensity = 260;

      const pos = [];
      const nor = [];
      const col = [];
      let cursor = 0;

      for (let ci = 0; ci < CROWNS.length; ci++) {
        const [cx, cy, cz, r] = CROWNS[ci];
        // Sample exact core color from makeTree's own core vertex
        const coreR = rCol.getX(cursor), coreG = rCol.getY(cursor), coreB = rCol.getZ(cursor);
        const lowCore = art.lump(r * 0.88, 0.2, 0).toNonIndexed();
        const lp = lowCore.attributes.position, ln = lowCore.attributes.normal;
        for (let q = 0; q < lp.count; q++) {
          pos.push(lp.getX(q) + cx, lp.getY(q) + cy, lp.getZ(q) + cz);
          nor.push(ln.getX(q), ln.getY(q), ln.getZ(q));
          col.push(coreR, coreG, coreB);
        }
        lowCore.dispose();

        cursor += CORE_VERTS;
        const estLeaves = ci === CROWNS.length - 1
          ? Math.floor((totalVerts - cursor) / 6)
          : Math.round(leafDensity * r * r);
        const availLeaves = Math.max(0, Math.min(estLeaves, Math.floor((totalVerts - cursor) / 6)));
        // Keep ~38% of leaves (uniformly along Fibonacci spiral) scaled 1.38x around leaf center
        const stride = Math.max(2, Math.round(availLeaves / Math.max(28, Math.round(40 * r * r))));
        const boost = 1.38;

        for (let l = 0; l < availLeaves; l++) {
          const base = cursor + l * 6;
          if (l % stride === 0) {
            let mx = 0, my = 0, mz = 0;
            for (let k = 0; k < 6; k++) {
              mx += rPos.getX(base + k);
              my += rPos.getY(base + k);
              mz += rPos.getZ(base + k);
            }
            mx /= 6; my /= 6; mz /= 6;
            for (let k = 0; k < 6; k++) {
              const vi = base + k;
              pos.push(
                mx + (rPos.getX(vi) - mx) * boost,
                my + (rPos.getY(vi) - my) * boost,
                mz + (rPos.getZ(vi) - mz) * boost
              );
              nor.push(rNor.getX(vi), rNor.getY(vi), rNor.getZ(vi));
              col.push(rCol.getX(vi), rCol.getY(vi), rCol.getZ(vi));
            }
          }
        }
        cursor += availLeaves * 6;
      }

      const crownGeo = new THREE.BufferGeometry();
      crownGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      crownGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      crownGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      rawCrown.dispose();
      return { trunkGeo, crownGeo };
    }

    const treeAssets = {
      pink: buildTreeAssets('pink'),
      green: buildTreeAssets('green'),
      autumn: buildTreeAssets('autumn')
    };

    const C_TRUNK_SICK = new THREE.Color(0x281929);
    const C_TRUNK_HEAL = new THREE.Color(0x6d3b34);
    const trunkMat = art.mat(0x281929, { grain: 0.7 });
    const crownMat = wrapPieceInstancedMat(
      art.mat(0xffffff, { vertexColors: true, side: THREE.DoubleSide, up: true, wind: 0.02, healed: 2 }),
      { key: 'titan-crowns' }
    );

    const placedTrees = [];
    const bodyTrunks = [];
    const headTrunks = [];
    const crownsByPal = { pink: [], green: [], autumn: [] };

    for (let i = 0; i < TREE_SPECS.length; i++) {
      const sp = TREE_SPECS[i];
      const pc = sp.piece === 'body' ? bodyPiece : headPiece;
      const pi = sp.piece === 'body' ? bodyIdx : headIdx;
      const yTop = rayMarchTopY(pc, sp.x, sp.z, sp.piece === 'body' ? 32 : 20, sp.piece === 'body' ? 4 : 2);
      if (yTop < -500) continue;

      _arr3[0] = sp.x; _arr3[1] = yTop; _arr3[2] = sp.z;
      const gn = P.gradLocal(pc, _arr3, 0.35);
      // Slight tilt toward surface normal blended strongly with upright
      _v0.set(gn[0] * 0.28, gn[1] * 0.28 + 0.72, gn[2] * 0.28).normalize();
      _q0.setFromUnitVectors(_upAxis, _v0);
      _q1.setFromAxisAngle(_upAxis, rand() * TAU);
      _q0.multiply(_q1);

      const sy = sp.s * (0.94 + rand() * 0.16);
      _v1.set(sp.x, yTop - 0.55, sp.z);
      _s0.set(sp.s, sy, sp.s);
      const mat4 = new THREE.Matrix4().compose(_v1, _q0, _s0);
      const rp = pc.restPos;
      const rec = {
        pi,
        mat4,
        rx: sp.x + rp[0],
        ry: yTop + rp[1],
        rz: sp.z + rp[2],
        pal: sp.pal
      };
      placedTrees.push(rec);
      crownsByPal[sp.pal].push(rec);
      if (sp.piece === 'body') bodyTrunks.push(rec);
      else headTrunks.push(rec);
    }

    // Bare dark trunks attached to body & head (cast shadows properly in corrupted & healed states)
    if (bodyTrunks.length > 0) {
      const im = new THREE.InstancedMesh(treeAssets.green.trunkGeo, trunkMat, bodyTrunks.length);
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      for (let i = 0; i < bodyTrunks.length; i++) im.setMatrixAt(i, bodyTrunks[i].mat4);
      im.instanceMatrix.needsUpdate = true;
      bodyMesh.add(im);
    }
    if (headTrunks.length > 0) {
      const im = new THREE.InstancedMesh(treeAssets.pink.trunkGeo, trunkMat, headTrunks.length);
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      for (let i = 0; i < headTrunks.length; i++) im.setMatrixAt(i, headTrunks[i].mat4);
      im.instanceMatrix.needsUpdate = true;
      headMesh.add(im);
    }

    // 3 InstancedMeshes for crowns ('pink', 'green', 'autumn') with healed: 2
    const palNames = ['pink', 'green', 'autumn'];
    for (let p = 0; p < palNames.length; p++) {
      const pn = palNames[p];
      const list = crownsByPal[pn];
      if (list.length === 0) continue;
      const geo = treeAssets[pn].crownGeo;
      const aRest = new Float32Array(list.length * 3);
      const aPiece = new Float32Array(list.length);
      for (let i = 0; i < list.length; i++) {
        aRest[i * 3] = list[i].rx;
        aRest[i * 3 + 1] = list[i].ry;
        aRest[i * 3 + 2] = list[i].rz;
        aPiece[i] = list[i].pi;
      }
      geo.setAttribute('aRest', new THREE.InstancedBufferAttribute(aRest, 3));
      geo.setAttribute('aPiece', new THREE.InstancedBufferAttribute(aPiece, 1));

      const im = new THREE.InstancedMesh(geo, crownMat, list.length);
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = true;
      for (let i = 0; i < list.length; i++) im.setMatrixAt(i, list[i].mat4);
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);
    }

    // =========================================================================
    // 5. CORRUPTED STATE THORNS / CRYSTALS (~90 instanced, shrink when healed)
    // =========================================================================
    const thornGeo = new THREE.ConeGeometry(0.46, 1.0, 5, 1, false);
    thornGeo.translate(0, 0.5, 0); // base y=0, tip y=1
    const thornMat = wrapPieceInstancedMat(
      art.mat(0x2a1430, { grain: 0.45 }),
      { key: 'titan-thorns', tipGlow: true, tipLo: 0.48, tipHi: 0.96 }
    );

    const thornList = [];
    function addThorn(pi, lx, ly, lz, nx, ny, nz, radius, height) {
      const rp = pieces[pi].restPos;
      _v0.set(nx, ny, nz).normalize();
      _q0.setFromUnitVectors(_upAxis, _v0);
      _q1.setFromAxisAngle(_upAxis, rand() * TAU);
      _q0.multiply(_q1);

      const pos = new THREE.Vector3(lx - nx * 0.22, ly - ny * 0.22, lz - nz * 0.22);
      const quat = _q0.clone();
      const scl = new THREE.Vector3(radius, height, radius);
      thornList.push({
        pi,
        pos,
        quat,
        scl,
        rx: lx + rp[0],
        ry: ly + rp[1],
        rz: lz + rp[2],
        cur: 1.0
      });
    }

    // 45 thorns clustered around the 9 knots (5 per knot)
    for (let ni = 0; ni < titan.nodes.length; ni++) {
      const node = titan.nodes[ni];
      if (node.phase >= 4) continue;
      const pc = node.piece;
      const pi = pieceIndex.get(pc);
      const gn = P.gradLocal(pc, node.lp, 0.35);
      _v0.set(gn[0], gn[1], gn[2]).normalize();
      if (Math.abs(_v0.y) < 0.9) _v1.crossVectors(_upAxis, _v0).normalize();
      else _v1.crossVectors(_v3.set(1, 0, 0), _v0).normalize();
      _v2.crossVectors(_v0, _v1).normalize();

      for (let k = 0; k < 5; k++) {
        const ang = (k / 5) * TAU + rand() * 0.55;
        const dist = node.r * (0.95 + rand() * 0.65);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        _arr3[0] = node.lp[0] + (_v1.x * ca + _v2.x * sa) * dist;
        _arr3[1] = node.lp[1] + (_v1.y * ca + _v2.y * sa) * dist;
        _arr3[2] = node.lp[2] + (_v1.z * ca + _v2.z * sa) * dist;
        const tn = projectLocal(pc, _arr3, 0.0);
        // Tilt slightly outward from knot center
        const ox = tn[0] + (_v1.x * ca + _v2.x * sa) * 0.35;
        const oy = tn[1] + (_v1.y * ca + _v2.y * sa) * 0.35;
        const oz = tn[2] + (_v1.z * ca + _v2.z * sa) * 0.35;
        addThorn(pi, _arr3[0], _arr3[1], _arr3[2], ox, oy, oz, 0.75 + rand() * 0.55, 2.2 + rand() * 2.1);
      }
    }

    // 45 thorns scattered in small clusters across back, shoulders & neck
    const backClusters = 15;
    for (let c = 0; c < backClusters; c++) {
      const isNeck = c >= 12;
      const entry = samplers[isNeck ? 'neck' : 'body'];
      if (!entry || entry.smp.totalArea <= 0) continue;
      const pc = pieces[entry.pi];
      pickSample(entry.smp, _arr3, _arr3b);
      const bx = _arr3[0], by = _arr3[1], bz = _arr3[2];
      for (let j = 0; j < 3; j++) {
        const ang = (j / 3) * TAU + rand() * 0.7;
        const r = 0.5 + rand() * 1.9;
        _arr3[0] = bx + Math.cos(ang) * r;
        _arr3[1] = by + 0.5;
        _arr3[2] = bz + Math.sin(ang) * r;
        const tn = projectLocal(pc, _arr3, 0.0);
        addThorn(
          entry.pi,
          _arr3[0], _arr3[1], _arr3[2],
          tn[0] + (rand() - 0.5) * 0.35, tn[1], tn[2] + (rand() - 0.5) * 0.35,
          0.7 + rand() * 0.6,
          2.0 + rand() * 2.4
        );
      }
    }

    const thornPieceAttr = new Float32Array(thornList.length);
    for (let i = 0; i < thornList.length; i++) thornPieceAttr[i] = thornList[i].pi;
    thornGeo.setAttribute('aPiece', new THREE.InstancedBufferAttribute(thornPieceAttr, 1));
    const thornIM = new THREE.InstancedMesh(thornGeo, thornMat, thornList.length);
    thornIM.frustumCulled = false;
    thornIM.castShadow = false;
    thornIM.receiveShadow = true;
    scene.add(thornIM);

    function syncAllThorns(forceScale) {
      for (let i = 0; i < thornList.length; i++) {
        const th = thornList[i];
        th.cur = forceScale;
        _s0.copy(th.scl).multiplyScalar(forceScale);
        _m0.compose(th.pos, th.quat, _s0);
        thornIM.setMatrixAt(i, _m0);
      }
      thornIM.instanceMatrix.needsUpdate = true;
      thornIM.visible = forceScale > 0.001;
    }
    syncAllThorns(1.0);

    // CPU mirror of art.js healAt(rest, w) for shrinking corrupted thorns
    function evalHealCPU(rx, ry, rz) {
      const spheres = art.heal.spheres.value;
      const w = Math.sin(rx * 3.1 + rz * 2.3) * 3.0;
      let m = 0;
      for (let i = 0; i < 14; i++) {
        const sp = spheres[i];
        if (sp.w < -20) continue;
        const dx = rx - sp.x, dy = ry - sp.y, dz = rz - sp.z;
        const val = sp.w - Math.sqrt(dx * dx + dy * dy + dz * dz) + w;
        if (val > 0) {
          const u = val >= 5 ? 1 : val * 0.2;
          const sm = u * u * (3 - 2 * u);
          if (sm > m) m = sm;
        }
      }
      return m;
    }

    // =========================================================================
    // 6. KNOTS (9 nodes phase 1..3: dark lumps + 6 curling tapered roots + core + beacons)
    // =========================================================================
    function makeTaperedTube(pts, segs, radSegs, r0, r1) {
      const curve = new THREE.CatmullRomCurve3(pts);
      const frames = curve.computeFrenetFrames(segs, false);
      const pos = [];
      const nor = [];
      const idx = [];
      const ringV = radSegs + 1;

      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const pt = curve.getPointAt(u);
        const N = frames.normals[i];
        const B = frames.binormals[i];
        const rad = mix(r0, r1, Math.pow(u, 0.85));
        for (let j = 0; j <= radSegs; j++) {
          const a = (j / radSegs) * TAU;
          const ca = Math.cos(a), sa = Math.sin(a);
          const nx = N.x * ca + B.x * sa;
          const ny = N.y * ca + B.y * sa;
          const nz = N.z * ca + B.z * sa;
          pos.push(pt.x + nx * rad, pt.y + ny * rad, pt.z + nz * rad);
          nor.push(nx, ny, nz);
        }
      }
      for (let i = 0; i < segs; i++) {
        for (let j = 0; j < radSegs; j++) {
          const a = i * ringV + j;
          const b = a + 1;
          const c = (i + 1) * ringV + j;
          const d = c + 1;
          idx.push(a, b, c, b, d, c);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setIndex(idx);
      return g;
    }

    function makeKnotShellGeo() {
      const parts = [];
      // 4 dark outer lumps hugging the glowing core
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + 0.35;
        const l = art.lump(0.42, 0.35, 0, 0.85);
        l.translate(Math.cos(a) * 0.56, 0.14 + (i % 2) * 0.16, Math.sin(a) * 0.56);
        parts.push(prepGeo(l));
        l.dispose();
      }
      // 6 curling tapered tentacles / roots
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        const curl = (i % 2 === 0 ? 1 : -1) * 0.42;
        const ca = Math.cos(a), sa = Math.sin(a);
        const ca2 = Math.cos(a + curl), sa2 = Math.sin(a + curl);
        const ca3 = Math.cos(a + curl * 1.9), sa3 = Math.sin(a + curl * 1.9);
        const tube = makeTaperedTube(
          [
            new THREE.Vector3(ca * 0.36, 0.25, sa * 0.36),
            new THREE.Vector3(ca * 0.92, 0.48, sa * 0.92),
            new THREE.Vector3(ca2 * 1.45, 0.12, sa2 * 1.45),
            new THREE.Vector3(ca3 * 1.85, -0.32, sa3 * 1.85)
          ],
          5,
          4,
          0.22,
          0.03
        );
        parts.push(prepGeo(tube));
        tube.dispose();
      }
      const merged = mergeGeometries(parts, false);
      for (let i = 0; i < parts.length; i++) parts[i].dispose();
      return merged;
    }

    const knotNodes = titan.nodes.filter((n) => n.phase >= 1 && n.phase <= 3);
    const N_KNOTS = knotNodes.length;
    const knotShellGeo = makeKnotShellGeo();
    const knotCoreGeo = art.lump(0.62, 0.28, 1);
    knotCoreGeo.translate(0, 0.22, 0);

    const knotPieceAttr = new Float32Array(N_KNOTS);
    const knotData = [];
    for (let i = 0; i < N_KNOTS; i++) {
      const node = knotNodes[i];
      const pi = pieceIndex.get(node.piece);
      knotPieceAttr[i] = pi;
      const gn = P.gradLocal(node.piece, node.lp, 0.35);
      _v0.set(gn[0], gn[1], gn[2]).normalize();
      _q0.setFromUnitVectors(_upAxis, _v0);
      _q1.setFromAxisAngle(_upAxis, i * 1.7 + 0.5);
      _q0.multiply(_q1);
      knotData.push({
        node,
        nodeIdx: titan.nodes.indexOf(node),
        pi,
        pos: new THREE.Vector3(node.lp[0], node.lp[1], node.lp[2]),
        quat: _q0.clone(),
        r: node.r,
        broken: false
      });
    }

    knotShellGeo.setAttribute('aPiece', new THREE.InstancedBufferAttribute(knotPieceAttr, 1));
    knotCoreGeo.setAttribute('aPiece', new THREE.InstancedBufferAttribute(knotPieceAttr.slice(), 1));

    const knotShellMat = wrapPieceInstancedMat(
      art.mat(0x24102b, { grain: 0.55 }),
      { key: 'titan-knot-shell' }
    );
    const knotCoreMat = wrapPieceInstancedMat(
      art.mat(0xffffff, { grain: 0.15 }),
      { key: 'titan-knot-core', selfEmissive: 1.55 }
    );

    const knotShellIM = new THREE.InstancedMesh(knotShellGeo, knotShellMat, N_KNOTS);
    knotShellIM.frustumCulled = false;
    knotShellIM.castShadow = false;
    knotShellIM.receiveShadow = true;

    const knotCoreIM = new THREE.InstancedMesh(knotCoreGeo, knotCoreMat, N_KNOTS);
    knotCoreIM.frustumCulled = false;
    knotCoreIM.castShadow = false;
    knotCoreIM.receiveShadow = false;

    const C_KNOT_ACTIVE = new THREE.Color(0xf048ff);
    const C_KNOT_DIM = new THREE.Color(0x4a1d5e);
    for (let i = 0; i < N_KNOTS; i++) {
      knotCoreIM.setColorAt(i, C_KNOT_DIM);
    }
    knotCoreIM.instanceColor.needsUpdate = true;
    scene.add(knotShellIM, knotCoreIM);

    // --- Guide beacons (visible through everything, soft additive glow sprite >= 18px) ---
    const [bCanvas, bCtx] = art.cv(128, 128);
    const grad = bCtx.createRadialGradient(64, 64, 2, 64, 64, 62);
    grad.addColorStop(0.0, 'rgba(255, 240, 255, 1.0)');
    grad.addColorStop(0.22, 'rgba(240, 95, 255, 0.85)');
    grad.addColorStop(0.55, 'rgba(208, 60, 224, 0.34)');
    grad.addColorStop(1.0, 'rgba(160, 30, 200, 0.0)');
    bCtx.fillStyle = grad;
    bCtx.fillRect(0, 0, 128, 128);

    const beaconMat = new THREE.SpriteMaterial({
      map: art.tex(bCanvas),
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.55,
      depthTest: false,
      depthWrite: false,
      fog: false
    });
    const MAX_BEACONS = 4;
    const beacons = [];
    let lastCamera = null;
    for (let i = 0; i < MAX_BEACONS; i++) {
      const sp = new THREE.Sprite(beaconMat);
      sp.visible = false;
      sp.frustumCulled = false;
      sp.renderOrder = 990;
      if (i === 0) {
        sp.onBeforeRender = (_r, _s, cam) => { lastCamera = cam; };
      }
      scene.add(sp);
      beacons.push(sp);
    }

    // =========================================================================
    // 7. HEART (node phase 4 at chest cavity on body)
    // =========================================================================
    const heartGroup = new THREE.Group();
    heartGroup.position.set(heartNode.lp[0], heartNode.lp[1], heartNode.lp[2]);
    pieceMeshByName[heartNode.piece.name].add(heartGroup);

    // 7a. Faceted heart-like organ + surface veins (1 merged mesh)
    function makeHeartOrganGeo() {
      const parts = [];
      const mainL = art.lump(2.65, 0.28, 1, 1.18);
      mainL.translate(-0.35, 0.25, 0.1);
      parts.push(prepGeo(mainL, 0xb83570));
      mainL.dispose();

      const mainR = art.lump(2.35, 0.30, 1, 1.12);
      mainR.translate(1.15, 0.55, -0.25);
      parts.push(prepGeo(mainR, 0x9e2c64));
      mainR.dispose();

      const tip = art.lump(1.95, 0.25, 1, 1.25);
      tip.translate(0.1, -1.75, 0.35);
      parts.push(prepGeo(tip, 0xc84378));
      tip.dispose();

      // 6 bulging veins wrapping the organ
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        const a2 = a + 0.55;
        const vTube = makeTaperedTube(
          [
            new THREE.Vector3(Math.cos(a) * 1.4, 2.7, Math.sin(a) * 1.4),
            new THREE.Vector3(Math.cos(a + 0.2) * 3.15, 0.8, Math.sin(a + 0.2) * 3.15),
            new THREE.Vector3(Math.cos(a2) * 2.85, -1.1, Math.sin(a2) * 2.85),
            new THREE.Vector3(Math.cos(a2 + 0.2) * 1.1, -2.9, Math.sin(a2 + 0.2) * 1.1)
          ],
          6,
          4,
          0.34,
          0.11
        );
        parts.push(prepGeo(vTube, 0x5c1854));
        vTube.dispose();
      }
      const merged = mergeGeometries(parts, false);
      for (let i = 0; i < parts.length; i++) parts[i].dispose();
      return merged;
    }

    const C_HEART_SICK = new THREE.Color(0xc83898);
    const C_HEART_HEAL = new THREE.Color(0xff9c78);
    const C_HEART_EM_SICK = new THREE.Color(0xd03be0);
    const C_HEART_EM_HEAL = new THREE.Color(0xffb44c);
    const heartMat = art.mat(0xffffff, {
      vertexColors: true,
      emissive: 0xd03be0,
      emissiveIntensity: 0.85,
      grain: 0.3
    });
    const heartOrgan = new THREE.Mesh(makeHeartOrganGeo(), heartMat);
    heartOrgan.frustumCulled = false;
    heartGroup.add(heartOrgan);

    // 7b. Dark corrupted shells (3 pieces, one flies off per 'heart' event)
    function makeHeartShellGeo() {
      const g = art.grid(
        6,
        5,
        (u, v, out) => {
          const phi = (u - 0.5) * (TAU / 3.2);
          const theta = mix(-0.95, 1.05, v);
          const r = 3.85 + Math.sin(u * PI) * 0.45 + Math.sin(v * 8 + u * 6) * 0.16;
          out.set(Math.sin(phi) * Math.cos(theta) * r, Math.sin(theta) * r * 1.08, Math.cos(phi) * Math.cos(theta) * r);
        }
      );
      return g;
    }
    const heartShellMat = art.mat(0x21102a, { side: THREE.DoubleSide, grain: 0.5 });
    const heartShellIM = new THREE.InstancedMesh(makeHeartShellGeo(), heartShellMat, 3);
    heartShellIM.frustumCulled = false;
    heartGroup.add(heartShellIM);

    const heartShells = [];
    for (let i = 0; i < 3; i++) {
      heartShells.push({
        baseYaw: (i / 3) * TAU + 0.3,
        state: 0, // 0 attached, 1 flying, 2 gone
        t: 0,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        avel: new THREE.Vector3()
      });
    }

    function detachHeartShell(idx) {
      const sh = heartShells[idx];
      if (!sh || sh.state !== 0) return;
      sh.state = 1;
      sh.t = 0;
      sh.pos.set(0, 0, 0);
      const a = sh.baseYaw;
      sh.vel.set(Math.sin(a) * 16, -9 - rand() * 5, Math.cos(a) * 16);
      sh.rot.set(0, a, 0);
      sh.avel.set((rand() - 0.5) * 6, (rand() - 0.5) * 6, (rand() - 0.5) * 6);
    }

    // 7c. Thorny root cage covering heart before phase 4 (opens at phase 4)
    const cageBarGeo = makeTaperedTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, -3.2, 2.2),
        new THREE.Vector3(0, -6.8, 1.3),
        new THREE.Vector3(0, -9.2, -1.6)
      ],
      6,
      5,
      0.55,
      0.16
    );
    const cageMat = art.mat(0x26122e, { grain: 0.5 });
    const N_CAGE = 8;
    const cageIM = new THREE.InstancedMesh(cageBarGeo, cageMat, N_CAGE);
    cageIM.frustumCulled = false;
    heartGroup.add(cageIM);

    let cageOpen = 0;
    let cageTarget = 0;

    function updateCage(dt, bloomVal) {
      cageOpen += (cageTarget - cageOpen) * (1 - Math.exp(-3.2 * dt));
      const vanish = 1 - smoothstep(0.08, 0.45, bloomVal);
      if (vanish <= 0.002 || whale) {
        cageIM.visible = false;
        return;
      }
      cageIM.visible = true;
      for (let i = 0; i < N_CAGE; i++) {
        const a = (i / N_CAGE) * TAU;
        const r = 4.6 + cageOpen * 2.2;
        _v0.set(Math.sin(a) * r, 4.4, Math.cos(a) * r);
        _q0.setFromAxisAngle(_upAxis, a);
        // Pitch outward as cage opens
        _q1.setFromAxisAngle(_v3.set(1, 0, 0), -cageOpen * 1.18);
        _q0.multiply(_q1);
        _s0.set(vanish, vanish, vanish);
        _m0.compose(_v0, _q0, _s0);
        cageIM.setMatrixAt(i, _m0);
      }
      cageIM.instanceMatrix.needsUpdate = true;
    }

    // 7d. Healed glowing petals around the heart
    const N_HPETALS = 20;
    const hPetalGeo = new THREE.BufferGeometry();
    hPetalGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0, 0.34, 0.14, 0.55, 0, 0.08, 1.15, -0.34, 0.14, 0.55
    ], 3));
    hPetalGeo.setIndex([0, 1, 2, 0, 2, 3]);
    hPetalGeo.computeVertexNormals();
    const hPetalMat = art.mat(0xffffff, {
      side: THREE.DoubleSide,
      emissive: 0xffa86a,
      emissiveIntensity: 0.75,
      grain: 0.2
    });
    const hPetalIM = new THREE.InstancedMesh(hPetalGeo, hPetalMat, N_HPETALS);
    hPetalIM.frustumCulled = false;
    hPetalIM.visible = false;
    const HP_COLORS = [0xffb4c0, 0xffd36a, 0xfff0dc, 0xf08aa0];
    for (let i = 0; i < N_HPETALS; i++) {
      _c0.set(HP_COLORS[i % HP_COLORS.length]);
      hPetalIM.setColorAt(i, _c0);
    }
    hPetalIM.instanceColor.needsUpdate = true;
    heartGroup.add(hPetalIM);

    // 7e. Pulse attack expanding translucent magenta Fresnel sphere
    const pulseMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uAlpha: { value: 0 },
        uT: art.time
      },
      vertexShader: `
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vP;
        void main() {
          vP = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform float uAlpha;
        uniform float uT;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vP;
        void main() {
          float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.1);
          float band = 0.78 + 0.22 * sin(vP.y * 14.0 - uT * 9.0 + vP.x * 6.0);
          vec3 col = mix(vec3(0.86, 0.16, 0.95), vec3(1.0, 0.65, 1.0), f);
          gl_FragColor = vec4(col * band, (0.14 + f * 0.86) * uAlpha);
        }`
    });
    const pulseSphere = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 14), pulseMat);
    pulseSphere.frustumCulled = false;
    pulseSphere.visible = false;
    heartGroup.add(pulseSphere);

    // =========================================================================
    // 8. ATTACKS: WAVES (thorn lines on body back) & SHOCKWAVE RINGS (ground)
    // =========================================================================
    const MAX_WAVES = 3;
    const CONES_PER_WAVE = 24;
    const waveConeGeo = new THREE.ConeGeometry(0.62, 1.0, 5, 1, false);
    waveConeGeo.translate(0, 0.5, 0);
    const waveConeMat = art.mat(whale ? 0x8fd8e8 : 0x2a1430, { grain: 0.45 });
    const origWaveCompile = waveConeMat.onBeforeCompile;
    const origWaveKey = waveConeMat.customProgramCacheKey;
    waveConeMat.onBeforeCompile = (s, renderer) => {
      if (origWaveCompile) origWaveCompile.call(waveConeMat, s, renderer);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vTipY;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTipY = position.y;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vTipY;')
        .replace(
          '#include <opaque_fragment>',
          `float tw = smoothstep(0.42, 0.95, vTipY); outgoingLight += vec3(${whale ? '0.7, 1.0, 1.0' : '0.98, 0.18, 0.96'}) * tw * tw * 1.9;\n#include <opaque_fragment>`
        );
    };
    waveConeMat.customProgramCacheKey = () => `${origWaveKey.call(waveConeMat)}|wave-cone`;

    const waveIM = new THREE.InstancedMesh(waveConeGeo, waveConeMat, MAX_WAVES * CONES_PER_WAVE);
    waveIM.frustumCulled = false;
    waveIM.visible = false;
    bodyMesh.add(waveIM);

    // Shockwave dust rings on ground
    const MAX_RINGS = 4;
    const ringGeo = new THREE.TorusGeometry(1.0, 0.055, 7, 28);
    ringGeo.rotateX(PI * 0.5);
    const ringMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uT: art.time },
      vertexShader: `
        varying vec3 vPos;
        varying vec3 vCol;
        void main() {
          vPos = position;
          #ifdef USE_INSTANCING_COLOR
            vCol = instanceColor;
          #else
            vCol = vec3(0.92, 0.78, 0.62);
          #endif
          vec4 mv = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            mv = instanceMatrix * mv;
          #endif
          gl_Position = projectionMatrix * modelViewMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vPos;
        varying vec3 vCol;
        void main() {
          float rim = smoothstep(-0.05, 0.055, vPos.y);
          vec3 c = mix(vec3(0.74, 0.56, 0.44), vec3(0.98, 0.85, 0.68), rim);
          c = mix(c, vec3(0.88, 0.34, 0.92), 0.24 * rim);
          gl_FragColor = vec4(c, clamp(vCol.r, 0.0, 0.88));
        }`
    });
    const ringIM = new THREE.InstancedMesh(ringGeo, ringMat, MAX_RINGS);
    ringIM.frustumCulled = false;
    ringIM.visible = false;
    _c0.setRGB(0, 0, 0);
    for (let i = 0; i < MAX_RINGS; i++) ringIM.setColorAt(i, _c0);
    ringIM.instanceColor.needsUpdate = true;
    scene.add(ringIM);

    // =========================================================================
    // 9. FALLING PETALS AFTER HEALING (220 quads drifting around titan's back)
    // =========================================================================
    const N_FALL_PETALS = 220;
    const fPetalGeo = new THREE.BufferGeometry();
    fPetalGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, -0.22, 0.16, 0.04, 0, 0, 0, 0.22, -0.16, 0.04, 0
    ], 3));
    fPetalGeo.setIndex([0, 1, 2, 0, 2, 3]);
    fPetalGeo.computeVertexNormals();
    const fPetalMat = art.mat(0xffffff, { side: THREE.DoubleSide, grain: 0.2 });
    const fPetalIM = new THREE.InstancedMesh(fPetalGeo, fPetalMat, N_FALL_PETALS);
    fPetalIM.frustumCulled = false;
    fPetalIM.visible = false;
    bodyMesh.add(fPetalIM);

    const fallPetals = [];
    const FP_COLORS = [0xf08aa0, 0xffb9a8, 0xfff0dc, 0xffd35c];
    for (let i = 0; i < N_FALL_PETALS; i++) {
      fallPetals.push({
        x: (rand() - 0.5) * 52,
        y: -10 + rand() * 44,
        z: -48 + rand() * 100,
        vx: (rand() - 0.5) * 1.4,
        vy: -(1.4 + rand() * 1.8),
        vz: -1.8 - rand() * 2.2,
        rx: rand() * TAU,
        ry: rand() * TAU,
        rz: rand() * TAU,
        vrx: (rand() - 0.5) * 2.6,
        vry: (rand() - 0.5) * 2.6,
        phase: rand() * TAU,
        scale: 0.75 + rand() * 0.75
      });
      _c0.set(FP_COLORS[(rand() * FP_COLORS.length) | 0]);
      fPetalIM.setColorAt(i, _c0);
    }

    // =========================================================================
    // 10. HEALING WAVE, BLOOM & STORM STATE
    // =========================================================================
    const healSlots = Array.from({ length: 14 }, () => ({
      active: false,
      t: 0,
      targetR: 20
    }));

    let brokenKnots = 0;
    let bloomVal = 0;
    let stormVal = 1;
    let heartBeatT = 0;
    let wavePuffAcc = 0;
    let ringPuffAcc = 0;
    let warnPuffAcc = 0;
    let healPetalAcc = 0;
    let warnFlashT = 0;

    function startKnotHeal(idx) {
      if (idx < 0 || idx >= N_KNOTS) return;
      const node = titan.nodes[idx];
      const sl = healSlots[idx];
      if (sl.active) return;
      sl.active = true;
      sl.t = 0;
      sl.targetR = node.phase === 1 ? 20 : node.phase === 2 ? 19 : 14;
      art.heal.spheres.value[idx].set(node.rest[0], node.rest[1], node.rest[2], 0);
      art.heal.glow.value[idx] = 1;
    }

    function startHeartHeal() {
      const sl = healSlots[N_KNOTS];
      if (sl.active) return;
      sl.active = true;
      sl.t = 0;
      sl.targetR = whale ? 205 : 175;
      art.heal.spheres.value[N_KNOTS].set(heartRest[0], heartRest[1], heartRest[2], -5);
      art.heal.glow.value[N_KNOTS] = 1;
    }

    function spawnHealFrontPetals(dt, curRadius) {
      if (curRadius < 0 || curRadius > 160 || healFrontPoints.length === 0) return;
      healPetalAcc += dt * 40; // ~40 petals per second
      const calls = Math.floor(healPetalAcc * 0.5); // 2 petals per burst call
      if (calls <= 0) return;
      healPetalAcc -= calls * 2;

      // Binary search for window [curRadius - 10, curRadius + 10]
      const loR = curRadius - 10;
      const hiR = curRadius + 10;
      let lo = 0, hi = healFrontPoints.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (healFrontPoints[mid].dist < loR) lo = mid + 1;
        else hi = mid;
      }
      let end = lo;
      while (end < healFrontPoints.length && healFrontPoints[end].dist <= hiR) end++;
      const span = end - lo;
      if (span <= 0) return;

      for (let c = 0; c < calls; c++) {
        const pt = healFrontPoints[lo + ((rand() * span) | 0)];
        const pc = pieces[pt.pi];
        _arr3[0] = pt.lx; _arr3[1] = pt.ly; _arr3[2] = pt.lz;
        const wp = P.toWorld(pc, _arr3);
        _v0.set(wp[0], wp[1], wp[2]);
        const col = FP_COLORS[(rand() * FP_COLORS.length) | 0];
        view.fx.burst(_v0, {
          n: 2,
          color: col,
          size: 0.52,
          speed: 6.5,
          up: 5.5,
          life: 1.25,
          spread: 1.6
        });
      }
    }

    function updateHealing(dt) {
      let anyHealingChanged = false;
      const spheres = art.heal.spheres.value;
      const glows = art.heal.glow.value;

      // Slots 0..8 (knots): radius 0 -> targetR in 1.6s ease-out, glow 1 -> 0 in 2.4s
      for (let i = 0; i < N_KNOTS; i++) {
        const sl = healSlots[i];
        if (!sl.active) continue;
        if (sl.t < 2.5) {
          sl.t += dt;
          const ur = clamp(sl.t / 1.6, 0, 1);
          const easeOut = 1 - Math.pow(1 - ur, 3);
          spheres[i].w = sl.targetR * easeOut;
          const ug = clamp(sl.t / 2.4, 0, 1);
          glows[i] = Math.pow(1 - ug, 1.5);
          anyHealingChanged = true;
        }
      }

      // Slot 9 (heart): radius -5 -> 175 in ~8.5s (slow start, then accelerating), glow 1 until end then fades
      const hsl = healSlots[N_KNOTS];
      if (hsl.active) {
        if (hsl.t < 10.5) {
          hsl.t += dt;
          const u = clamp(hsl.t / 8.5, 0, 1);
          // Slow start, then accelerating wave
          const ease = u * u * (0.35 + 0.65 * u);
          const curR = mix(-5, whale ? 205 : 175, ease);
          spheres[N_KNOTS].w = curR;
          glows[N_KNOTS] = hsl.t < 8.3 ? 1.0 : Math.max(0, 1 - (hsl.t - 8.3) / 1.4);
          bloomVal = smoothstep(0, 1, u);
          anyHealingChanged = true;
          if (u < 1.0) spawnHealFrontPetals(dt, curR);
        } else {
          bloomVal = 1.0;
          glows[N_KNOTS] = 0;
        }
      } else {
        bloomVal = 0;
      }

      const targetStorm = (1 - 0.12 * (brokenKnots / N_KNOTS)) * (1 - bloomVal);
      stormVal += (targetStorm - stormVal) * (1 - Math.exp(-3.5 * dt));

      // Shrink corrupted thorns ONLY while healing is changing
      if (anyHealingChanged && thornIM.visible) {
        let dirty = false;
        let anyLeft = false;
        for (let i = 0; i < thornList.length; i++) {
          const th = thornList[i];
          if (th.cur <= 0.001) continue;
          const h = evalHealCPU(th.rx, th.ry, th.rz);
          const tgt = Math.max(0, 1 - h);
          if (Math.abs(th.cur - tgt) > 0.003) {
            th.cur += (tgt - th.cur) * Math.min(1, dt * 8.5);
            if (th.cur < 0.005 && tgt < 0.005) th.cur = 0;
            _s0.copy(th.scl).multiplyScalar(th.cur);
            _m0.compose(th.pos, th.quat, _s0);
            thornIM.setMatrixAt(i, _m0);
            dirty = true;
          }
          if (th.cur > 0.001) anyLeft = true;
        }
        if (dirty) thornIM.instanceMatrix.needsUpdate = true;
        if (!anyLeft) thornIM.visible = false;
      }
    }

    // =========================================================================
    // 11. RESET & EVENT HANDLERS
    // =========================================================================
    function reset() {
      for (let i = 0; i < 14; i++) {
        art.heal.spheres.value[i].set(0, 0, 0, -99);
        art.heal.glow.value[i] = 0;
        healSlots[i].active = false;
        healSlots[i].t = 0;
      }
      brokenKnots = 0;
      bloomVal = 0;
      stormVal = 1;
      warnFlashT = 0;
      cageOpen = 0;
      cageTarget = 0;

      for (let i = 0; i < N_KNOTS; i++) {
        knotData[i].broken = false;
      }
      knotShellIM.visible = true;
      knotCoreIM.visible = true;

      for (let i = 0; i < 3; i++) {
        const sh = heartShells[i];
        sh.state = 0;
        sh.t = 0;
        sh.pos.set(0, 0, 0);
        sh.rot.set(0, sh.baseYaw, 0);
      }
      heartShellIM.visible = true;
      cageIM.visible = true;
      hPetalIM.visible = false;
      pulseSphere.visible = false;
      waveIM.visible = false;
      ringIM.visible = false;
      fPetalIM.visible = false;
      for (let i = 0; i < MAX_BEACONS; i++) beacons[i].visible = false;

      syncAllThorns(1.0);
    }

    function event(e) {
      if (!e || !e.type) return;
      const type = e.type;

      if (type === 'break') {
        const node = e.node;
        const kIdx = node ? knotData.findIndex((k) => k.node === node) : (typeof e.i === 'number' && e.i < N_KNOTS ? e.i : -1);
        const idx = typeof e.i === 'number' ? e.i : (node ? titan.nodes.indexOf(node) : -1);
        const wp = e.p || (node ? P.toWorld(node.piece, node.lp) : null);
        if (wp) _v0.set(wp[0], wp[1], wp[2]);

        if (kIdx >= 0 && kIdx < N_KNOTS) {
          if (!knotData[kIdx].broken) {
            knotData[kIdx].broken = true;
            brokenKnots++;
          }
          startKnotHeal(knotData[kIdx].nodeIdx);
          if (wp) {
            view.fx.burst(_v0, { n: 18, color: 0x3b124d, size: 1.45, speed: 14, up: 5, life: 0.95, spread: 2.2 });
            view.fx.burst(_v0, { n: 14, color: 0xffd35c, size: 0.95, speed: 12, up: 7, life: 1.15, spread: 1.8 });
            view.fx.burst(_v0, { n: 12, color: 0xf08aa0, size: 0.85, speed: 10, up: 8, life: 1.3, spread: 1.6 });
          }
        } else if (idx === N_KNOTS || (node && node.phase === 4)) {
          for (let k = 0; k < 3; k++) detachHeartShell(k);
        }
        return;
      }

      if (type === 'heart') {
        const shellIdx = Math.max(0, Math.min(2, (e.n ? e.n - 1 : 0)));
        detachHeartShell(shellIdx);
        const wp = e.p || P.toWorld(heartNode.piece, heartNode.lp);
        _v0.set(wp[0], wp[1], wp[2]);
        view.fx.burst(_v0, { n: 20, color: 0x361144, size: 1.6, speed: 18, up: 3, life: 1.0, spread: 2.8 });
        view.fx.burst(_v0, { n: 14, color: 0xf052ff, size: 1.0, speed: 14, up: 5, life: 0.85, spread: 2.0 });
        return;
      }

      if (type === 'heal') {
        for (let k = 0; k < 3; k++) detachHeartShell(k);
        startHeartHeal();
        const wp = e.p || P.toWorld(bodyPiece, heartNode.lp);
        _v0.set(wp[0], wp[1], wp[2]);
        view.fx.burst(_v0, { n: 26, color: 0xffd35c, size: 1.5, speed: 18, up: 8, life: 1.4, spread: 3.5 });
        view.fx.burst(_v0, { n: 24, color: 0xf08aa0, size: 1.2, speed: 15, up: 10, life: 1.5, spread: 3.0 });
        return;
      }

      if (type === 'phase') {
        if (e.phase === 4) {
          cageTarget = 1;
          const wp = P.toWorld(heartNode.piece, heartNode.lp);
          _v0.set(wp[0], wp[1], wp[2]);
          view.fx.burst(_v0, { n: 20, color: 0x451858, size: 1.4, speed: 12, up: -2, life: 1.1, spread: 4.0 });
        }
        return;
      }

      if (type === 'warn') {
        warnFlashT = 0.65;
        for (let k = 0; k < 4; k++) {
          const z = -26 + k * 17;
          const yTop = lookupBodyTopY(0, z);
          if (yTop > -500) {
            _arr3[0] = (rand() - 0.5) * 14;
            _arr3[1] = yTop + 0.6;
            _arr3[2] = z;
            const wp = P.toWorld(bodyPiece, _arr3);
            _v0.set(wp[0], wp[1], wp[2]);
            view.fx.burst(_v0, { n: 6, color: 0xd9a896, size: 1.1, speed: 6, up: 5, life: 0.9, spread: 2.5 });
          }
        }
        return;
      }

      if (type === 'lift') {
        const ft = e.leg && titan.byName['ft' + e.leg];
        if (ft) {
          _v0.set(ft.pos[0], ft.pos[1] - 6, ft.pos[2]);
          view.fx.burst(_v0, { n: 12, color: 0xdcb892, size: 1.3, speed: 9, up: 4, life: 0.85, spread: 4.5 });
        }
        return;
      }

      if (type === 'gust' || type === 'cloud') { // vendaval del coletazo y soplo de las nubes
        _v0.set(e.p[0], e.p[1], e.p[2]);
        view.fx.burst(_v0, { n: 26, color: 0xf4ecff, size: 2.4, speed: type === 'gust' ? 34 : 14, up: type === 'gust' ? 2 : 20, life: 1.1, spread: 9 });
        return;
      }

      if (type === 'stomp') {
        if (e.p) {
          _v0.set(e.p[0], e.p[1] + 0.5, e.p[2]);
          view.fx.burst(_v0, { n: 16, color: 0xe6c396, size: 1.6, speed: 14, up: 6, life: 1.0, spread: 5.0 });
        }
      }
    }

    // =========================================================================
    // 12. MAIN PER-FRAME UPDATE (zero allocations)
    // =========================================================================
    function update(dt, t, fight) {
      const d = dt > 0 ? (dt < 0.1 ? dt : 0.1) : 0;
      const timeNow = typeof t === 'number' ? t : art.time.value;

      // 1. Copy piece transforms to meshes & GPU piece-transform uniforms
      for (let i = 0; i < N_PIECES; i++) {
        const pc = pieces[i];
        const m = pieceMeshes[i];
        m.position.set(pc.pos[0], pc.pos[1], pc.pos[2]);
        m.quaternion.set(pc.quat[0], pc.quat[1], pc.quat[2], pc.quat[3]);
        piecePosU[i].set(pc.pos[0], pc.pos[1], pc.pos[2]);
        pieceQuatU[i].set(pc.quat[0], pc.quat[1], pc.quat[2], pc.quat[3]);
      }

      // 2. Healing waves, bloom, storm & thorn shrinking
      updateHealing(d);

      // Trunk bark tint lerped by bloom (bare dark corrupted -> warm bark)
      trunkMat.color.copy(C_TRUNK_SICK).lerp(C_TRUNK_HEAL, bloomVal);

      // Telegraph warn intensity
      const warnActive = (fight && fight.warn > 0) || warnFlashT > 0;
      if (warnFlashT > 0) warnFlashT = Math.max(0, warnFlashT - d);
      const warnMul = warnActive ? (1.0 + 0.95 * (0.5 + 0.5 * Math.sin(timeNow * 22.0))) : 1.0;
      uWarnGlow.value = warnMul;

      // Telegraph back dust puffs while fight.warn > 0
      if (fight && fight.warn > 0) {
        warnPuffAcc += d * 12;
        while (warnPuffAcc >= 1) {
          warnPuffAcc -= 1;
          const rx = (rand() - 0.5) * 20;
          const rz = -34 + rand() * 68;
          const yTop = lookupBodyTopY(rx, rz);
          if (yTop > -500) {
            _arr3[0] = rx; _arr3[1] = yTop + 0.4; _arr3[2] = rz;
            const wp = P.toWorld(bodyPiece, _arr3);
            _v0.set(wp[0], wp[1], wp[2]);
            view.fx.burst(_v0, { n: 3, color: 0xcfa498, size: 1.05, speed: 5.5, up: 4.5, life: 0.75, spread: 1.8 });
          }
        }
      }

      // 3. Eyes
      updateEyes(d, bloomVal, warnMul);

      // 4. Knots (pulsing active vs dim) & Guide Beacons
      const activeNodes = fight && typeof fight.active === 'function' ? fight.active() : null;
      let anyKnotVisible = false;
      for (let i = 0; i < N_KNOTS; i++) {
        const kd = knotData[i];
        if (kd.broken) {
          _m0.makeScale(0, 0, 0);
          knotShellIM.setMatrixAt(i, _m0);
          knotCoreIM.setMatrixAt(i, _m0);
          continue;
        }
        anyKnotVisible = true;
        let isActive = false;
        if (activeNodes) {
          for (let j = 0; j < activeNodes.length; j++) {
            if (activeNodes[j] === kd.node) { isActive = true; break; }
          }
        }
        const pulse = isActive
          ? (1.0 + 0.13 * Math.sin(timeNow * 5.4 + i * 1.1))
          : (1.0 + 0.025 * Math.sin(timeNow * 1.8 + i));
        const sc = kd.r * pulse;
        _s0.set(sc, sc, sc);
        _m0.compose(kd.pos, kd.quat, _s0);
        knotShellIM.setMatrixAt(i, _m0);

        const coreSc = kd.r * (isActive ? (1.04 + 0.16 * Math.sin(timeNow * 5.4 + i * 1.1 + 0.4)) : 0.86);
        _s0.set(coreSc, coreSc, coreSc);
        _m0.compose(kd.pos, kd.quat, _s0);
        knotCoreIM.setMatrixAt(i, _m0);

        if (isActive) {
          const br = (0.95 + 0.35 * Math.sin(timeNow * 5.4 + i * 1.1)) * warnMul;
          _c0.copy(C_KNOT_ACTIVE).multiplyScalar(br);
        } else {
          _c0.copy(C_KNOT_DIM).multiplyScalar(0.65);
        }
        knotCoreIM.setColorAt(i, _c0);
      }
      knotShellIM.visible = anyKnotVisible;
      knotCoreIM.visible = anyKnotVisible;
      if (anyKnotVisible) {
        knotShellIM.instanceMatrix.needsUpdate = true;
        knotCoreIM.instanceMatrix.needsUpdate = true;
        knotCoreIM.instanceColor.needsUpdate = true;
      }

      // Guide beacons for active nodes (phases 1..4)
      const cam = (globalThis.GAME && globalThis.GAME.camera) || lastCamera;
      const viewH = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 900;
      const fovRad = cam ? ((cam.fov || 65) * PI) / 180 : 1.13;
      const tanHalf = Math.tan(fovRad * 0.5);
      if (cam) cam.getWorldDirection(_v4);

      const nAct = activeNodes ? Math.min(activeNodes.length, MAX_BEACONS) : 0;
      for (let i = 0; i < MAX_BEACONS; i++) {
        const sp = beacons[i];
        if (i >= nAct) {
          sp.visible = false;
          continue;
        }
        const node = activeNodes[i];
        const wp = P.toWorld(node.piece, node.lp);
        sp.position.set(wp[0], wp[1], wp[2]);
        sp.visible = true;

        let sz = node.r * 2.8;
        if (cam) {
          _v0.set(wp[0] - cam.position.x, wp[1] - cam.position.y, wp[2] - cam.position.z);
          const depth = Math.max(1.0, _v0.dot(_v4));
          const worldH = (2 * depth * tanHalf) / (cam.zoom || 1);
          const minWorld = worldH * (24 / viewH); // keeps visible bright core >= ~18px on screen
          if (minWorld > sz) sz = minWorld;
        }
        const bp = 1.0 + 0.14 * Math.sin(timeNow * 4.8 + i * 1.4);
        sp.scale.set(sz * bp, sz * bp, 1);
      }

      // 5. Heart organ, shells, cage, healed petals & pulse attack
      const phase = fight ? fight.phase : 1;
      if (phase >= 4) cageTarget = 1;
      const beatRate = phase === 4 ? 1.65 : bloomVal > 0.5 ? 0.72 : 0.92;
      heartBeatT = (heartBeatT + d * beatRate) % 1;
      const lub = Math.pow(Math.max(0, Math.sin(heartBeatT * PI)), 6);
      const dub = 0.58 * Math.pow(Math.max(0, Math.sin((heartBeatT - 0.23) * PI)), 8);
      const beatAmp = (phase === 4 ? 0.14 : 0.08) * (lub + dub);

      const pulseObj = fight ? fight.pulse : null;
      const pulseWarnDur = (fight && fight.RULES && fight.RULES.pulseWarn) || 1.4;
      const pulseMaxR = (fight && fight.RULES && fight.RULES.pulseR) || 24;
      let swell = 1.0;
      let pulseEmBoost = 1.0;
      if (pulseObj) {
        if (pulseObj.t < pulseWarnDur) {
          const u = clamp(pulseObj.t / pulseWarnDur, 0, 1);
          swell = 1.0 + 0.36 * u * u;
          pulseEmBoost = 1.0 + 2.4 * u * u;
          pulseSphere.visible = false;
        } else if (pulseObj.r > 0.1) {
          const pr = pulseObj.r;
          pulseSphere.visible = true;
          pulseSphere.scale.set(pr, pr, pr);
          pulseMat.uniforms.uAlpha.value = clamp(1.0 - (pr / pulseMaxR) * 0.88, 0, 1);
        } else {
          pulseSphere.visible = false;
        }
      } else {
        pulseSphere.visible = false;
      }

      const hSc = (1.0 + beatAmp) * swell;
      heartOrgan.scale.set(hSc, hSc * (1.0 + beatAmp * 0.35), hSc);
      heartMat.color.copy(C_HEART_SICK).lerp(C_HEART_HEAL, bloomVal);
      heartMat.emissive.copy(C_HEART_EM_SICK).lerp(C_HEART_EM_HEAL, bloomVal);
      heartMat.emissiveIntensity = mix(0.85, 1.55, bloomVal) * (1.0 + beatAmp * 3.0) * pulseEmBoost * warnMul;

      // Heart corrupted shells
      let anyShell = false;
      for (let i = 0; i < 3; i++) {
        const sh = heartShells[i];
        if (sh.state === 2) {
          _m0.makeScale(0, 0, 0);
          heartShellIM.setMatrixAt(i, _m0);
          continue;
        }
        anyShell = true;
        if (sh.state === 0) {
          _e0.set(0, sh.baseYaw, 0);
          _q0.setFromEuler(_e0);
          _s0.set(hSc, hSc, hSc);
          _v0.set(0, 0, 0);
          _m0.compose(_v0, _q0, _s0);
          heartShellIM.setMatrixAt(i, _m0);
        } else {
          sh.t += d;
          sh.vel.y -= 28 * d;
          sh.pos.addScaledVector(sh.vel, d);
          sh.rot.x += sh.avel.x * d;
          sh.rot.y += sh.avel.y * d;
          sh.rot.z += sh.avel.z * d;
          const sc = Math.max(0, 1 - sh.t / 1.35);
          if (sc <= 0.001) {
            sh.state = 2;
            _m0.makeScale(0, 0, 0);
          } else {
            _q0.setFromEuler(sh.rot);
            _s0.set(sc, sc, sc);
            _m0.compose(sh.pos, _q0, _s0);
          }
          heartShellIM.setMatrixAt(i, _m0);
        }
      }
      heartShellIM.visible = anyShell;
      if (anyShell) heartShellIM.instanceMatrix.needsUpdate = true;

      // Thorny root cage
      updateCage(d, bloomVal);

      // Healed petals around heart
      if (bloomVal > 0.06) {
        hPetalIM.visible = true;
        const pSc = smoothstep(0.06, 0.55, bloomVal);
        for (let i = 0; i < N_HPETALS; i++) {
          const ring = i < 12 ? 0 : 1;
          const idxR = ring === 0 ? i : i - 12;
          const cntR = ring === 0 ? 12 : 8;
          const a = (idxR / cntR) * TAU + timeNow * (ring === 0 ? 0.55 : -0.78);
          const rad = (ring === 0 ? 4.3 : 3.2) + Math.sin(timeNow * 2.2 + i) * 0.35;
          const yOff = (ring === 0 ? -0.4 : 1.1) + Math.cos(timeNow * 2.6 + i * 0.9) * 0.45;
          _v0.set(Math.cos(a) * rad, yOff, Math.sin(a) * rad);
          _e0.set(0.35 + Math.sin(timeNow * 2.0 + i) * 0.25, -a + PI * 0.5, Math.cos(timeNow * 1.8 + i) * 0.2);
          _q0.setFromEuler(_e0);
          const sc = pSc * (ring === 0 ? 1.25 : 0.95);
          _s0.set(sc, sc, sc);
          _m0.compose(_v0, _q0, _s0);
          hPetalIM.setMatrixAt(i, _m0);
        }
        hPetalIM.instanceMatrix.needsUpdate = true;
      } else {
        hPetalIM.visible = false;
      }

      // 6. Attacks: fight.waves (lines of thorns rising/falling across body back)
      const waves = fight ? fight.waves : null;
      if (waves && waves.length > 0) {
        waveIM.visible = true;
        const nWaves = Math.min(waves.length, MAX_WAVES);
        let idx = 0;
        for (let wi = 0; wi < nWaves; wi++) {
          const wz = waves[wi].z;
          // Smooth rise/fall near front/rear edges of back
          const edgeFade = smoothstep(-46, -34, wz) * (1 - smoothstep(34, 46, wz));
          for (let ci = 0; ci < CONES_PER_WAVE; ci++) {
            const frac = ci / (CONES_PER_WAVE - 1);
            const x = mix(-15.5, 15.5, frac);
            const zJitter = Math.sin(ci * 2.7 + wi * 1.9) * 0.85;
            const z = wz + zJitter;
            const yTop = lookupBodyTopY(x, z);
            if (yTop < -500 || edgeFade <= 0.01) {
              _m0.makeScale(0, 0, 0);
              waveIM.setMatrixAt(idx++, _m0);
              continue;
            }
            const arch = 0.62 + 0.38 * Math.sin(frac * PI);
            const ripple = 0.82 + 0.18 * Math.sin(ci * 1.9 + timeNow * 12.0);
            const h = 3.2 * edgeFade * arch * ripple;
            const w = (0.85 + 0.3 * arch) * Math.min(1, edgeFade * 2);
            _v0.set(x, yTop - 0.35, z);
            _e0.set(Math.sin(ci * 3.1) * 0.18, ci * 0.7, -x * 0.022);
            _q0.setFromEuler(_e0);
            _s0.set(w, h, w);
            _m0.compose(_v0, _q0, _s0);
            waveIM.setMatrixAt(idx++, _m0);
          }
        }
        while (idx < MAX_WAVES * CONES_PER_WAVE) {
          _m0.makeScale(0, 0, 0);
          waveIM.setMatrixAt(idx++, _m0);
        }
        waveIM.instanceMatrix.needsUpdate = true;

        // Dust puffs along the wave crests
        wavePuffAcc += d * 14 * nWaves;
        while (wavePuffAcc >= 1) {
          wavePuffAcc -= 1;
          const wPick = waves[(rand() * nWaves) | 0];
          const rx = (rand() - 0.5) * 24;
          const yTop = lookupBodyTopY(rx, wPick.z);
          if (yTop > -500) {
            _arr3[0] = rx; _arr3[1] = yTop + 0.7; _arr3[2] = wPick.z;
            const wp = P.toWorld(bodyPiece, _arr3);
            _v0.set(wp[0], wp[1], wp[2]);
            const col = rand() < 0.35 ? 0x9a2eb0 : 0xdcb998;
            view.fx.burst(_v0, { n: 2, color: col, size: 0.95, speed: 6, up: 4.5, life: 0.6, spread: 1.4 });
          }
        }
      } else {
        waveIM.visible = false;
      }

      // 7. Attacks: fight.rings (shockwave dust rings on ground)
      const rings = fight ? fight.rings : null;
      const ringMax = (fight && fight.RULES && fight.RULES.ringMax) || 46;
      if (rings && rings.length > 0) {
        ringIM.visible = true;
        const nRings = Math.min(rings.length, MAX_RINGS);
        for (let i = 0; i < MAX_RINGS; i++) {
          if (i < nRings) {
            const rg = rings[i];
            const fade = clamp(1 - rg.r / ringMax, 0, 1);
            const yHeight = 1.6 + 1.8 * fade;
            _v0.set(rg.p[0], rg.p[1] + 0.45, rg.p[2]);
            _q0.identity();
            _s0.set(rg.r, yHeight, rg.r);
            _m0.compose(_v0, _q0, _s0);
            ringIM.setMatrixAt(i, _m0);
            _c0.setRGB(fade * 0.85, fade * 0.85, fade * 0.85);
            ringIM.setColorAt(i, _c0);
          } else {
            _m0.makeScale(0, 0, 0);
            ringIM.setMatrixAt(i, _m0);
          }
        }
        ringIM.instanceMatrix.needsUpdate = true;
        ringIM.instanceColor.needsUpdate = true;

        // Occasional dust puffs around expanding shockwave perimeter
        ringPuffAcc += d * 18 * nRings;
        while (ringPuffAcc >= 1) {
          ringPuffAcc -= 1;
          const rg = rings[(rand() * nRings) | 0];
          const ang = rand() * TAU;
          _v0.set(rg.p[0] + Math.cos(ang) * rg.r, rg.p[1] + 0.5, rg.p[2] + Math.sin(ang) * rg.r);
          view.fx.burst(_v0, { n: 2, color: 0xe6c69c, size: 1.15, speed: 5, up: 3.5, life: 0.65, spread: 1.2 });
        }
      } else {
        ringIM.visible = false;
      }

      // 8. Continuous falling petals after healing
      if (bloomVal > 0.08) {
        fPetalIM.visible = true;
        const pAlpha = smoothstep(0.08, 0.7, bloomVal);
        for (let i = 0; i < N_FALL_PETALS; i++) {
          const fp = fallPetals[i];
          fp.x += (fp.vx + Math.sin(timeNow * 1.4 + fp.phase) * 1.5) * d;
          fp.y += fp.vy * d;
          fp.z += (fp.vz + Math.cos(timeNow * 1.1 + fp.phase) * 1.1) * d;
          fp.rx += fp.vrx * d;
          fp.ry += fp.vry * d;

          if (fp.y < -10) {
            fp.y = 24 + rand() * 14;
            fp.x = (rand() - 0.5) * 48;
            fp.z = -38 + rand() * 84;
          }
          if (fp.x < -28) fp.x += 56;
          else if (fp.x > 28) fp.x -= 56;
          if (fp.z < -52) fp.z += 104;
          else if (fp.z > 52) fp.z -= 104;

          _v0.set(fp.x, fp.y, fp.z);
          _e0.set(fp.rx, fp.ry, fp.rz);
          _q0.setFromEuler(_e0);
          const sc = fp.scale * pAlpha;
          _s0.set(sc, sc, sc);
          _m0.compose(_v0, _q0, _s0);
          fPetalIM.setMatrixAt(i, _m0);
        }
        fPetalIM.instanceMatrix.needsUpdate = true;
      } else {
        fPetalIM.visible = false;
      }
    }

    // Initialize clean corrupted state
    reset();
    update(0, 0, null);

    return {
      update,
      event,
      reset,
      get storm() { return stormVal; },
      get bloom() { return bloomVal; }
    };
  };
})();
