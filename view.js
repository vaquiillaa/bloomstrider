(() => {
  'use strict';

  globalThis.createView = function createView(
    THREE,
    art,
    { mergeGeometries, mergeVertices } = {},
    scene,
    { small = false } = {}
  ) {
    const P = globalThis.PHYS;
    const W = globalThis.WORLD;

    // ---------- Local deterministic PRNG & math helpers ----------
    let rngState = 0x51a7c3d1;
    function rand() {
      rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
      return rngState / 4294967296;
    }
    const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
    const mix = (a, b, t) => a + (b - a) * t;
    const smoothstep = (e0, e1, x) => {
      const t = clamp((x - e0) / (e1 - e0), 0, 1);
      return t * t * (3 - 2 * t);
    };

    function readVec(src, dst) {
      if (!src) return dst.set(0, 0, 0);
      if (src.isVector3 || typeof src.x === 'number') return dst.set(src.x, src.y, src.z);
      return dst.set(src[0] || 0, src[1] || 0, src[2] || 0);
    }

    function terrainNormal(x, z, eps = 1.5, out = [0, 1, 0]) {
      const hx0 = W.height(x - eps, z);
      const hx1 = W.height(x + eps, z);
      const hz0 = W.height(x, z - eps);
      const hz1 = W.height(x, z + eps);
      const dx = (hx1 - hx0) / (2 * eps);
      const dz = (hz1 - hz0) / (2 * eps);
      const inv = 1 / Math.hypot(dx, 1, dz);
      out[0] = -dx * inv;
      out[1] = inv;
      out[2] = -dz * inv;
      return out;
    }

    // Reusable Color helper for sRGB hex -> linear [r, g, b]
    function hexLin(hex) {
      const c = new THREE.Color().set(hex);
      return [c.r, c.g, c.b];
    }

    // =========================================================================
    // 1. meshPiece(piece, cell, colorFn) — Naive Surface Nets + Newton step
    // =========================================================================
    const CUBE_EDGES = [
      [0, 1], [2, 3], [4, 5], [6, 7], // X
      [0, 2], [1, 3], [4, 6], [5, 7], // Y
      [0, 4], [1, 5], [2, 6], [3, 7]  // Z
    ];
    const CORNER_OFF = [
      [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
      [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]
    ];

    function makeDualVec() {
      const a = [0, 0, 0];
      Object.defineProperties(a, {
        x: { get() { return this[0]; }, set(v) { this[0] = v; } },
        y: { get() { return this[1]; }, set(v) { this[1] = v; } },
        z: { get() { return this[2]; }, set(v) { this[2] = v; } }
      });
      return a;
    }

    function meshPiece(piece, cell, colorFn) {
      if (!piece || !piece.br || piece.br >= 1e8 || piece.isGround) {
        return new THREE.BufferGeometry();
      }
      const step = Math.max(0.15, cell || 1.5);
      const amp = Math.abs(piece.amp || 0);
      const bc = piece.bc;
      const br = piece.br;

      // Coarse scan to tighten bounding box
      const cStep = Math.max(step * 2.5, (2 * br) / 14);
      const cThresh = cStep * 1.15 + amp * 1.3 + step;
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      const cNx = Math.max(2, Math.ceil((2 * br) / cStep));
      const cStartX = bc[0] - br, cStartY = bc[1] - br, cStartZ = bc[2] - br;

      for (let iz = 0; iz <= cNx; iz++) {
        const wz = cStartZ + iz * cStep;
        for (let iy = 0; iy <= cNx; iy++) {
          const wy = cStartY + iy * cStep;
          for (let ix = 0; ix <= cNx; ix++) {
            const wx = cStartX + ix * cStep;
            const d = P.sdfLocal(piece, wx, wy, wz);
            if (d <= cThresh) {
              if (wx < minX) minX = wx;
              if (wx > maxX) maxX = wx;
              if (wy < minY) minY = wy;
              if (wy > maxY) maxY = wy;
              if (wz < minZ) minZ = wz;
              if (wz > maxZ) maxZ = wz;
            }
          }
        }
      }

      const pad = cStep + step * 2.5;
      if (minX > maxX) {
        minX = bc[0] - br - step * 2; maxX = bc[0] + br + step * 2;
        minY = bc[1] - br - step * 2; maxY = bc[1] + br + step * 2;
        minZ = bc[2] - br - step * 2; maxZ = bc[2] + br + step * 2;
      } else {
        minX = Math.max(bc[0] - br - step * 2, minX - pad);
        maxX = Math.min(bc[0] + br + step * 2, maxX + pad);
        minY = Math.max(bc[1] - br - step * 2, minY - pad);
        maxY = Math.min(bc[1] + br + step * 2, maxY + pad);
        minZ = Math.max(bc[2] - br - step * 2, minZ - pad);
        maxZ = Math.min(bc[2] + br + step * 2, maxZ + pad);
      }

      const ox = minX;
      const oy = minY;
      const oz = minZ;
      const cx = Math.max(2, Math.ceil((maxX - minX) / step));
      const cy = Math.max(2, Math.ceil((maxY - minY) / step));
      const cz = Math.max(2, Math.ceil((maxZ - minZ) / step));
      const nx = cx + 1;
      const ny = cy + 1;
      const nz = cz + 1;

      // Coarse 4x4x4 block culling
      const B = 4;
      const nbx = Math.ceil(cx / B);
      const nby = Math.ceil(cy / B);
      const nbz = Math.ceil(cz / B);
      const blockActive = new Uint8Array(nbx * nby * nbz);
      const halfDiag = (B * 0.5) * Math.sqrt(3) * step;
      const skipThresh = halfDiag * 1.35 + amp * 1.4 + step * 0.35;

      for (let bz = 0; bz < nbz; bz++) {
        const zMid = oz + (Math.min(bz * B + B * 0.5, cz)) * step;
        for (let by = 0; by < nby; by++) {
          const yMid = oy + (Math.min(by * B + B * 0.5, cy)) * step;
          for (let bx = 0; bx < nbx; bx++) {
            const xMid = ox + (Math.min(bx * B + B * 0.5, cx)) * step;
            const dc = P.sdfLocal(piece, xMid, yMid, zMid);
            if (Math.abs(dc) <= skipThresh) {
              blockActive[bx + nbx * (by + nby * bz)] = 1;
            }
          }
        }
      }

      // Rolling 2-slice SDF & cell vertex index buffers
      let slicePrev = new Float32Array(nx * ny);
      let sliceCurr = new Float32Array(nx * ny);
      const stamp = new Int32Array(nx * ny);
      let idxPrev = new Int32Array(cx * cy);
      let idxCurr = new Int32Array(cx * cy);
      idxPrev.fill(-1);
      idxCurr.fill(-1);

      const verts = [];
      const indices = [];
      const dv = new Float32Array(8);

      for (let z = 0; z < nz; z++) {
        // Swap slices
        const tmpS = slicePrev; slicePrev = sliceCurr; sliceCurr = tmpS;
        const wz = oz + z * step;
        const bzA = Math.min(nbz - 1, Math.floor(z / B));
        const hasPrevBz = (z % B === 0) && z > 0;
        const bzB = hasPrevBz ? bzA - 1 : bzA;
        const zStamp = z + 1;

        for (let by = 0; by < nby; by++) {
          const y0 = by * B;
          const y1 = Math.min(y0 + B, ny - 1);
          for (let bx = 0; bx < nbx; bx++) {
            const act =
              blockActive[bx + nbx * (by + nby * bzA)] ||
              (hasPrevBz && blockActive[bx + nbx * (by + nby * bzB)]);
            if (!act) continue;
            const x0 = bx * B;
            const x1 = Math.min(x0 + B, nx - 1);
            for (let iy = y0; iy <= y1; iy++) {
              const wy = oy + iy * step;
              const row = iy * nx;
              for (let ix = x0; ix <= x1; ix++) {
                const si = row + ix;
                if (stamp[si] !== zStamp) {
                  stamp[si] = zStamp;
                  sliceCurr[si] = P.sdfLocal(piece, ox + ix * step, wy, wz);
                }
              }
            }
          }
        }

        if (z === 0) continue;

        const tmpI = idxPrev; idxPrev = idxCurr; idxCurr = tmpI;
        idxCurr.fill(-1);

        const zc = z - 1;
        const bz = Math.floor(zc / B);
        const zBase = oz + zc * step;

        for (let by = 0; by < nby; by++) {
          const cy0 = by * B;
          const cy1 = Math.min(cy0 + B - 1, cy - 1);
          for (let bx = 0; bx < nbx; bx++) {
            if (!blockActive[bx + nbx * (by + nby * bz)]) continue;
            const cx0 = bx * B;
            const cx1 = Math.min(cx0 + B - 1, cx - 1);

            for (let y = cy0; y <= cy1; y++) {
              const rowS0 = y * nx;
              const rowS1 = (y + 1) * nx;
              const rowC = y * cx;
              const rowCm = (y - 1) * cx;
              const yBase = oy + y * step;

              for (let x = cx0; x <= cx1; x++) {
                const d0 = slicePrev[rowS0 + x];
                const d1 = slicePrev[rowS0 + x + 1];
                const d2 = slicePrev[rowS1 + x];
                const d3 = slicePrev[rowS1 + x + 1];
                const d4 = sliceCurr[rowS0 + x];
                const d5 = sliceCurr[rowS0 + x + 1];
                const d6 = sliceCurr[rowS1 + x];
                const d7 = sliceCurr[rowS1 + x + 1];

                const mask =
                  (d0 < 0 ? 1 : 0) |
                  (d1 < 0 ? 2 : 0) |
                  (d2 < 0 ? 4 : 0) |
                  (d3 < 0 ? 8 : 0) |
                  (d4 < 0 ? 16 : 0) |
                  (d5 < 0 ? 32 : 0) |
                  (d6 < 0 ? 64 : 0) |
                  (d7 < 0 ? 128 : 0);

                if (mask === 0 || mask === 255) continue;

                dv[0] = d0; dv[1] = d1; dv[2] = d2; dv[3] = d3;
                dv[4] = d4; dv[5] = d5; dv[6] = d6; dv[7] = d7;

                let sx = 0, sy = 0, sz = 0, cnt = 0;
                for (let e = 0; e < 12; e++) {
                  const a = CUBE_EDGES[e][0];
                  const b = CUBE_EDGES[e][1];
                  const da = dv[a], db = dv[b];
                  if ((da < 0) !== (db < 0)) {
                    const t = clamp(da / (da - db), 0, 1);
                    const ca = CORNER_OFF[a], cb = CORNER_OFF[b];
                    sx += ca[0] + (cb[0] - ca[0]) * t;
                    sy += ca[1] + (cb[1] - ca[1]) * t;
                    sz += ca[2] + (cb[2] - ca[2]) * t;
                    cnt++;
                  }
                }
                if (cnt === 0) continue;

                const invC = step / cnt;
                const vIdx = verts.length / 3;
                verts.push(
                  ox + x * step + sx * invC,
                  yBase + sy * invC,
                  zBase + sz * invC
                );
                idxCurr[rowC + x] = vIdx;

                // X-edge: (x, y, zc) -> (x+1, y, zc), outward +X when d0 < 0 && d1 >= 0
                if (y > 0 && zc > 0 && ((d0 < 0) !== (d1 < 0))) {
                  const v00 = idxPrev[rowCm + x];
                  const v10 = idxPrev[rowC + x];
                  const v11 = vIdx;
                  const v01 = idxCurr[rowCm + x];
                  if (v00 >= 0 && v10 >= 0 && v01 >= 0) {
                    if (d0 < 0) {
                      indices.push(v00, v10, v11, v00, v11, v01);
                    } else {
                      indices.push(v00, v11, v10, v00, v01, v11);
                    }
                  }
                }

                // Y-edge: (x, y, zc) -> (x, y+1, zc), outward +Y when d0 < 0 && d2 >= 0
                if (x > 0 && zc > 0 && ((d0 < 0) !== (d2 < 0))) {
                  const v00 = idxPrev[rowC + x - 1];
                  const v01 = idxCurr[rowC + x - 1];
                  const v11 = vIdx;
                  const v10 = idxPrev[rowC + x];
                  if (v00 >= 0 && v01 >= 0 && v10 >= 0) {
                    if (d0 < 0) {
                      indices.push(v00, v01, v11, v00, v11, v10);
                    } else {
                      indices.push(v00, v11, v01, v00, v10, v11);
                    }
                  }
                }

                // Z-edge: (x, y, zc) -> (x, y, zc+1), outward +Z when d0 < 0 && d4 >= 0
                if (x > 0 && y > 0 && ((d0 < 0) !== (d4 < 0))) {
                  const v00 = idxCurr[rowCm + x - 1];
                  const v10 = idxCurr[rowCm + x];
                  const v11 = vIdx;
                  const v01 = idxCurr[rowC + x - 1];
                  if (v00 >= 0 && v10 >= 0 && v01 >= 0) {
                    if (d0 < 0) {
                      indices.push(v00, v10, v11, v00, v11, v01);
                    } else {
                      indices.push(v00, v11, v10, v00, v01, v11);
                    }
                  }
                }
              }
            }
          }
        }
      }

      const vCount = verts.length / 3;
      const geo = new THREE.BufferGeometry();
      if (vCount === 0 || indices.length === 0) return geo;

      const posArr = new Float32Array(vCount * 3);
      const normArr = new Float32Array(vCount * 3);
      const colArr = new Float32Array(vCount * 3);
      const gradEps = Math.max(0.16, step * 0.28);
      const maxNewton = step * 0.72;
      const pv = makeDualVec();
      const nv = makeDualVec();

      for (let i = 0; i < vCount; i++) {
        const i3 = i * 3;
        let px = verts[i3];
        let py = verts[i3 + 1];
        let pz = verts[i3 + 2];

        // One Newton projection step onto the zero isosurface
        pv[0] = px; pv[1] = py; pv[2] = pz;
        const d = P.sdfLocal(piece, px, py, pz);
        let g = P.gradLocal(piece, pv, gradEps);
        const corr = clamp(d, -maxNewton, maxNewton);
        px -= g[0] * corr;
        py -= g[1] * corr;
        pz -= g[2] * corr;
        pv[0] = px; pv[1] = py; pv[2] = pz;
        if (Math.abs(corr) > step * 0.22) {
          g = P.gradLocal(piece, pv, gradEps);
        }

        posArr[i3] = px;
        posArr[i3 + 1] = py;
        posArr[i3 + 2] = pz;
        normArr[i3] = g[0];
        normArr[i3 + 1] = g[1];
        normArr[i3 + 2] = g[2];

        if (colorFn) {
          nv[0] = g[0]; nv[1] = g[1]; nv[2] = g[2];
          const c = colorFn(pv, nv);
          if (c && typeof c[0] === 'number') {
            colArr[i3] = c[0];
            colArr[i3 + 1] = c[1];
            colArr[i3 + 2] = c[2];
          } else if (c && typeof c.r === 'number') {
            colArr[i3] = c.r;
            colArr[i3 + 1] = c.g;
            colArr[i3 + 2] = c.b;
          } else {
            colArr[i3] = colArr[i3 + 1] = colArr[i3 + 2] = 1;
          }
        } else {
          colArr[i3] = colArr[i3 + 1] = colArr[i3 + 2] = 1;
        }
      }

      geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
      const idxArr = vCount > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
      geo.setIndex(new THREE.BufferAttribute(idxArr, 1));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      return geo;
    }

    // =========================================================================
    // 2. Terrain (inner grid ±440 + outer polar mountains r=430..900)
    // =========================================================================
    const T_GRASS = [
      hexLin(0x64923a),
      hexLin(0x84a844),
      hexLin(0x44763c),
      hexLin(0xbfae4a)
    ];
    const T_DIRT = hexLin(0xa58a62);
    const T_DIRT_CORE = hexLin(0x7d6448);
    const T_SLOPE_WARM = hexLin(0x9a6a5e);
    const T_SLOPE_COOL = hexLin(0x5b4668);
    const T_MTN_VIOLET = hexLin(0x6d5a8a);
    const T_MTN_PEACH = hexLin(0xf0b088);

    function terrainColor(x, y, z, ny, out) {
      const r = Math.hypot(x, z);
      const nBig = P.noise3(x * 0.0085 + 4.1, 0.5, z * 0.0085 - 2.7);
      const nMed = P.noise3(x * 0.024 - 11.3, 1.7, z * 0.024 + 6.4);
      const nPatch = clamp(nBig * 0.68 + nMed * 0.32, 0, 1);

      // Soft multi-green grass blend
      let cr, cg, cb;
      if (nPatch < 0.35) {
        const t = nPatch / 0.35;
        cr = mix(T_GRASS[2][0], T_GRASS[0][0], t);
        cg = mix(T_GRASS[2][1], T_GRASS[0][1], t);
        cb = mix(T_GRASS[2][2], T_GRASS[0][2], t);
      } else if (nPatch < 0.72) {
        const t = (nPatch - 0.35) / 0.37;
        cr = mix(T_GRASS[0][0], T_GRASS[1][0], t);
        cg = mix(T_GRASS[0][1], T_GRASS[1][1], t);
        cb = mix(T_GRASS[0][2], T_GRASS[1][2], t);
      } else {
        const t = (nPatch - 0.72) / 0.28;
        cr = mix(T_GRASS[1][0], T_GRASS[3][0], t * 0.85);
        cg = mix(T_GRASS[1][1], T_GRASS[3][1], t * 0.85);
        cb = mix(T_GRASS[1][2], T_GRASS[3][2], t * 0.85);
      }

      // Titan's trodden ochre dirt trail around r = 230 ± 9
      const ringWobble = (P.noise3(x * 0.03 + 1.2, 0.2, z * 0.03 - 3.4) - 0.5) * 4.5;
      const dr = Math.abs(r - W.RING + ringWobble);
      const pathT = 1 - smoothstep(5.5, 11.5, dr);
      if (pathT > 0.001) {
        const coreT = 1 - smoothstep(0, 4.5, dr);
        const drR = mix(T_DIRT[0], T_DIRT_CORE[0], coreT * 0.55);
        const drG = mix(T_DIRT[1], T_DIRT_CORE[1], coreT * 0.55);
        const drB = mix(T_DIRT[2], T_DIRT_CORE[2], coreT * 0.55);
        cr = mix(cr, drR, pathT);
        cg = mix(cg, drG, pathT);
        cb = mix(cb, drB, pathT);
      }

      // Steep rock slopes: 0x9a6a5e -> 0x5b4668
      const slopeT = 1 - smoothstep(0.56, 0.88, ny);
      if (slopeT > 0.001) {
        const steepness = clamp((0.86 - ny) / 0.42 + (nMed - 0.5) * 0.25, 0, 1);
        const sr = mix(T_SLOPE_WARM[0], T_SLOPE_COOL[0], steepness);
        const sg = mix(T_SLOPE_WARM[1], T_SLOPE_COOL[1], steepness);
        const sb = mix(T_SLOPE_WARM[2], T_SLOPE_COOL[2], steepness);
        cr = mix(cr, sr, slopeT);
        cg = mix(cg, sg, slopeT);
        cb = mix(cb, sb, slopeT);
      }

      // Outer mountains: dusty violet 0x6d5a8a -> sunlit peach tops 0xf0b088
      const mtnR = smoothstep(345, 530, r);
      const mtnH = smoothstep(26, 95, y);
      const mtnMix = clamp(Math.max(mtnR * 0.85, mtnH), 0, 1);
      if (mtnMix > 0.001) {
        const ridgeVar = P.noise3(x * 0.014 + 9.2, y * 0.015, z * 0.014 - 4.8);
        const peachT = smoothstep(105, 190, y + (ridgeVar - 0.5) * 32) * smoothstep(0.35, 0.85, ny + 0.25);
        const mr = mix(T_MTN_VIOLET[0], T_MTN_PEACH[0], peachT);
        const mg = mix(T_MTN_VIOLET[1], T_MTN_PEACH[1], peachT);
        const mb = mix(T_MTN_VIOLET[2], T_MTN_PEACH[2], peachT);
        cr = mix(cr, mr, mtnMix);
        cg = mix(cg, mg, mtnMix);
        cb = mix(cb, mb, mtnMix);
      }

      out[0] = cr;
      out[1] = cg;
      out[2] = cb;
    }

    const terrain = (() => {
      const mat = art.mat(0xffffff, { vertexColors: true, ground: true });
      const group = new THREE.Group();
      const tmpN = [0, 1, 0];
      const tmpC = [0, 0, 0];

      // Inner grid ±440
      const cellSize = small ? 5.6 : 4.6;
      const half = 440;
      const N = Math.ceil((half * 2) / cellSize);
      const step = (half * 2) / N;
      const cols = N + 1;
      const maxR2 = 444 * 444;
      const vMap = new Int32Array(cols * cols).fill(-1);
      const pos = [];
      const nor = [];
      const col = [];

      for (let iz = 0; iz <= N; iz++) {
        const z = -half + iz * step;
        for (let ix = 0; ix <= N; ix++) {
          const x = -half + ix * step;
          if (x * x + z * z > maxR2) continue;
          const y = W.height(x, z);
          terrainNormal(x, z, 1.8, tmpN);
          terrainColor(x, y, z, tmpN[1], tmpC);
          vMap[iz * cols + ix] = pos.length / 3;
          pos.push(x, y, z);
          nor.push(tmpN[0], tmpN[1], tmpN[2]);
          col.push(tmpC[0], tmpC[1], tmpC[2]);
        }
      }

      const ixInner = [];
      for (let iz = 0; iz < N; iz++) {
        for (let ix = 0; ix < N; ix++) {
          const a = vMap[iz * cols + ix];
          const b = vMap[iz * cols + ix + 1];
          const c = vMap[(iz + 1) * cols + ix];
          const d = vMap[(iz + 1) * cols + ix + 1];
          if (a >= 0 && b >= 0 && c >= 0 && d >= 0) {
            // Winding: upward (+Y) normal -> (a, c, b), (b, c, d) since +Z is row+1
            ixInner.push(a, c, b, b, c, d);
          } else if (a >= 0 && c >= 0 && b >= 0) {
            ixInner.push(a, c, b);
          } else if (b >= 0 && c >= 0 && d >= 0) {
            ixInner.push(b, c, d);
          } else if (a >= 0 && c >= 0 && d >= 0) {
            ixInner.push(a, c, d);
          } else if (a >= 0 && d >= 0 && b >= 0) {
            ixInner.push(a, d, b);
          }
        }
      }

      const innerGeo = new THREE.BufferGeometry();
      innerGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      innerGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      innerGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const innerIdxArr = (pos.length / 3) > 65535 ? new Uint32Array(ixInner) : new Uint16Array(ixInner);
      innerGeo.setIndex(new THREE.BufferAttribute(innerIdxArr, 1));
      const innerMesh = new THREE.Mesh(innerGeo, mat);
      innerMesh.receiveShadow = true;
      innerMesh.castShadow = false;
      group.add(innerMesh);

      // Outer mountain polar rings r = 430 .. 900 (24 × 160)
      const rings = 40;
      const segs = 320;
      const oPos = [];
      const oNor = [];
      const oCol = [];
      const oIx = [];

      for (let ir = 0; ir <= rings; ir++) {
        const t = ir / rings;
        const r = 430 + 470 * Math.pow(t, 1.32);
        const skirt = ir === 0 ? -0.45 : 0;
        for (let is = 0; is <= segs; is++) {
          const ang = (is / segs) * Math.PI * 2;
          const x = Math.cos(ang) * r;
          const z = Math.sin(ang) * r;
          const y = W.height(x, z) + skirt;
          terrainNormal(x, z, 3.5, tmpN);
          terrainColor(x, y, z, tmpN[1], tmpC);
          oPos.push(x, y, z);
          oNor.push(tmpN[0], tmpN[1], tmpN[2]);
          oCol.push(tmpC[0], tmpC[1], tmpC[2]);
        }
      }

      const stride = segs + 1;
      for (let ir = 0; ir < rings; ir++) {
        for (let is = 0; is < segs; is++) {
          const a = ir * stride + is;
          const b = a + 1;
          const c = (ir + 1) * stride + is;
          const d = c + 1;
          // At ang=0: (r,0) -> (r, +dz) is +Z, (r+dr, 0) is +X; (+Z) x (+X) = +Y => (a, b, c), (b, d, c)
          oIx.push(a, b, c, b, d, c);
        }
      }

      const outerGeo = new THREE.BufferGeometry();
      outerGeo.setAttribute('position', new THREE.Float32BufferAttribute(oPos, 3));
      outerGeo.setAttribute('normal', new THREE.Float32BufferAttribute(oNor, 3));
      outerGeo.setAttribute('color', new THREE.Float32BufferAttribute(oCol, 3));
      outerGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(oIx), 1));
      const outerMesh = new THREE.Mesh(outerGeo, mat);
      outerMesh.receiveShadow = true;
      outerMesh.castShadow = false;
      group.add(outerMesh);

      scene.add(group);
      return { group, inner: innerMesh, outer: outerMesh };
    })();

    // =========================================================================
    // 3. Grass & Flowers (GPU-wrapped 90×90 InstancedMesh + HalfFloat heightmap)
    // =========================================================================
    const HEIGHT_TEX_SIZE = 512;
    const heightTex = (() => {
      const data = new Uint16Array(HEIGHT_TEX_SIZE * HEIGHT_TEX_SIZE * 4);
      const toHalf = THREE.DataUtils.toHalfFloat;
      const tmpN = [0, 1, 0];
      const span = 880;
      for (let iz = 0; iz < HEIGHT_TEX_SIZE; iz++) {
        const wz = ((iz + 0.5) / HEIGHT_TEX_SIZE - 0.5) * span;
        for (let ix = 0; ix < HEIGHT_TEX_SIZE; ix++) {
          const wx = ((ix + 0.5) / HEIGHT_TEX_SIZE - 0.5) * span;
          const h = W.height(wx, wz);
          terrainNormal(wx, wz, 2.0, tmpN);
          const idx = (iz * HEIGHT_TEX_SIZE + ix) * 4;
          data[idx] = toHalf(h);
          data[idx + 1] = toHalf(tmpN[1]);
          data[idx + 2] = toHalf(tmpN[0]);
          data[idx + 3] = toHalf(tmpN[2]);
        }
      }
      const tex = new THREE.DataTexture(
        data,
        HEIGHT_TEX_SIZE,
        HEIGHT_TEX_SIZE,
        THREE.RGBAFormat,
        THREE.HalfFloatType
      );
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      return tex;
    })();

    function makeWrappedFieldMat({ key, side, up, grain, swayAmp, yOffset, mask = '1.', tip = 0 }) { // mask: dónde crece; tip: altura de la punta (raíz oscura, punta clara)
      const uCenter = { value: new THREE.Vector2(0, 0) };
      const uHeightTex = { value: heightTex };
      const m = art.mat(0xffffff, { side, up, grain });
      const origCompile = m.onBeforeCompile;
      const origKey = m.customProgramCacheKey;

      m.onBeforeCompile = (s, renderer) => {
        origCompile.call(m, s, renderer);
        s.uniforms.uCenter = uCenter;
        s.uniforms.uHeightTex = uHeightTex;

        s.vertexShader = s.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            attribute vec3 aOffset;
            uniform vec2 uCenter;
            uniform sampler2D uHeightTex;uniform highp sampler3D uN;
            float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return textureLod(uN,(i+f+.5)/32.,0.).r;}
            ${art.DRIFT}`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vec2 gWXZ = aOffset.xy + 90.0 * floor((uCenter - aOffset.xy) / 90.0 + 0.5);
            vec2 gUV = gWXZ / 880.0 + 0.5;
            vec4 gHD = texture2D(uHeightTex, clamp(gUV, 0.001, 0.999));
            float gY = gHD.r;
            float gNy = gHD.g;
            vec2 gRel = abs(gWXZ - uCenter);
            float gBox = smoothstep(45.0, 35.0, max(gRel.x, gRel.y));
            float gR = length(gWXZ);
            float gOut = smoothstep(418.0, 365.0, gR);
            float gSlope = smoothstep(0.68, 0.87, gNy);
            float gHigh = smoothstep(42.0, 24.0, gY);
            float gPathN = sin(gWXZ.x * 0.065 + gWXZ.y * 0.048) * 1.5;
            float gPath = smoothstep(7.2, 11.2, abs(gR - 230.0 + gPathN));
            float gInBounds = step(0.002, gUV.x) * step(gUV.x, 0.998) * step(0.002, gUV.y) * step(gUV.y, 0.998);
            float gWet = smoothstep(${art.WATER} - 0.02, ${art.WATER} + 0.22, gY);
            float gScale = gBox * gOut * gSlope * gHigh * gInBounds * (${mask});
            ${tip ? `vColor.rgb *= mix(vec3(.42,.5,.55), vec3(1.25,1.2,1.05), clamp(position.y/float(${tip}),0.,1.)) * mix(vec3(.75,.9,1.),vec3(1.15,1.06,.85),n3(vec3(gWXZ*.03,1.)));` : ''}
            transformed *= gScale;
            float gH = max(0.0, position.y);
            float gWave = sin(uT * 2.0 + gWXZ.x * 0.09 + gWXZ.y * 0.06 + aOffset.z * 2.1)
                        + 0.42 * sin(uT * 3.5 + gWXZ.x * 0.21 - gWXZ.y * 0.17);
            vec3 gWorldOff = vec3(
              gWXZ.x + gWave * float(${swayAmp}) * gH * gScale,
              gY + float(${yOffset}),
              gWXZ.y + gWave * float(${(swayAmp * 0.55).toFixed(4)}) * gH * gScale
            );`
          )
          .replace(
            '#include <project_vertex>',
            `vec4 mvPosition = vec4( transformed, 1.0 );
            #ifdef USE_INSTANCING
              mvPosition = instanceMatrix * mvPosition;
            #endif
            mvPosition.xyz += gWorldOff;
            vec3 gWP = mvPosition.xyz;
            mvPosition = modelViewMatrix * mvPosition;
            gl_Position = projectionMatrix * mvPosition;`
          )
          .replace('vWP=q0.xyz;', 'vWP=gWP;')
          .replace(
            '#include <worldpos_vertex>',
            `#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined( USE_SHADOWMAP ) || defined( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
              vec4 worldPosition = vec4( transformed, 1.0 );
              #ifdef USE_INSTANCING
                worldPosition = instanceMatrix * worldPosition;
              #endif
              worldPosition.xyz += gWorldOff;
              worldPosition = modelMatrix * worldPosition;
            #endif`
          );
      };

      m.customProgramCacheKey = () => `${origKey.call(m)}|${key}`;
      return { mat: m, uCenter };
    }

    const grass = (() => {
      const count = small ? 6000 : 16000;
      const bladeGeo = art.blade.clone();
      bladeGeo.scale(1.9, 1.9, 1.9);

      const offsets = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        offsets[i * 3] = rand() * 90;
        offsets[i * 3 + 1] = rand() * 90;
        offsets[i * 3 + 2] = rand() * 6.283185;
      }
      bladeGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));

      const { mat, uCenter } = makeWrappedFieldMat({
        key: 'wrap-grass', mask: 'gPath * gWet', tip: 1.05,
        side: THREE.DoubleSide,
        up: true,
        grain: 1.0,
        swayAmp: 0.25,
        yOffset: -0.05
      });

      const mesh = new THREE.InstancedMesh(bladeGeo, mat, count);
      mesh.userData.full = count; // game.js dibuja menos cuando el equipo no llega
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;

      const palette = [0x64923a, 0x84a844, 0x44763c, 0xbfae4a];
      const straw = [0xd6bd63, 0xc9ac52];
      const dummy = new THREE.Object3D();
      const col = new THREE.Color();

      for (let i = 0; i < count; i++) {
        dummy.position.set(0, 0, 0);
        dummy.rotation.set(
          (rand() - 0.5) * 0.24,
          rand() * Math.PI * 2,
          (rand() - 0.5) * 0.24
        );
        const sx = 0.78 + rand() * 0.65;
        const sy = 0.65 + rand() * 0.85;
        dummy.scale.set(sx, sy, sx);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);

        const hex = rand() < 0.08
          ? straw[Math.floor(rand() * straw.length)]
          : palette[Math.floor(rand() * palette.length)];
        col.set(hex).multiplyScalar(0.86 + rand() * 0.28);
        mesh.setColorAt(i, col);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;

      scene.add(mesh);

      mesh.mesh = mesh;
      mesh.update = function updateGrass(center) {
        if (!center) return;
        const cx = typeof center.x === 'number' ? center.x : center[0];
        const cz = typeof center.z === 'number' ? center.z : center[2];
        uCenter.value.set(cx, cz);
      };
      return mesh;
    })();

    const flowers = (() => {
      const count = small ? 700 : 1500;
      const flowerGeo = art.lump(0.22, 0.3, 0);
      flowerGeo.translate(0, 0.32, 0);

      const offsets = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        offsets[i * 3] = rand() * 90;
        offsets[i * 3 + 1] = rand() * 90;
        offsets[i * 3 + 2] = rand() * 6.283185;
      }
      flowerGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));

      const { mat, uCenter } = makeWrappedFieldMat({
        key: 'wrap-flowers', mask: 'gPath * gWet * max(drift(gWXZ), step(aOffset.z, .35))',
        side: THREE.FrontSide,
        up: false,
        grain: 0.45,
        swayAmp: 0.14,
        yOffset: 0.0
      });

      const mesh = new THREE.InstancedMesh(flowerGeo, mat, count);
      mesh.userData.full = count; // game.js dibuja menos cuando el equipo no llega
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;

      const palette = [0xff7a5c, 0xffd35c, 0xfff0dc, 0xe98ac0];
      const dummy = new THREE.Object3D();
      const col = new THREE.Color();

      for (let i = 0; i < count; i++) {
        dummy.position.set(0, 0, 0);
        dummy.rotation.set(rand() * 3.14, rand() * 6.28, rand() * 3.14);
        const s = 0.72 + rand() * 0.7;
        dummy.scale.set(s, s * (0.75 + rand() * 0.45), s);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);

        col.set(palette[Math.floor(rand() * palette.length)]).multiplyScalar(0.92 + rand() * 0.16);
        mesh.setColorAt(i, col);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;

      scene.add(mesh);

      mesh.mesh = mesh;
      mesh.update = function updateFlowers(center) {
        if (!center) return;
        const cx = typeof center.x === 'number' ? center.x : center[0];
        const cz = typeof center.z === 'number' ? center.z : center[2];
        uCenter.value.set(cx, cz);
      };
      return mesh;
    })();

    // =========================================================================
    // 4. Rocks (meshed from WORLD.rocks via meshPiece, merged into <=4 calls)
    // =========================================================================
    const rocks = (() => {
      const R_MOSS_A = hexLin(0x7fa23a);
      const R_MOSS_B = hexLin(0x5c8a3a);
      const R_HIGH = hexLin(0xc0a088);
      const R_MID = hexLin(0x94807c);
      const R_LOW = hexLin(0x5d5a6c);
      const rockCell = small ? 2.2 : 1.5;

      const rockColorFn = (p, n) => {
        const px = p[0], py = p[1], pz = p[2];
        const nBig = P.noise3(px * 0.065 + 2.3, py * 0.065, pz * 0.065 - 1.9);
        const nFine = P.noise3(px * 0.18 - 5.1, py * 0.18 + 3.4, pz * 0.18 + 2.2);

        // Stratified rock height bands
        const strata = Math.sin(py * 0.26 + nBig * 3.2) * 0.5 + 0.5;
        const hBand = clamp(py / 42 + (strata - 0.5) * 0.36 + (nFine - 0.5) * 0.18, 0, 1);

        let cr, cg, cb;
        if (hBand < 0.48) {
          const t = hBand / 0.48;
          cr = mix(R_LOW[0], R_MID[0], t);
          cg = mix(R_LOW[1], R_MID[1], t);
          cb = mix(R_LOW[2], R_MID[2], t);
        } else {
          const t = (hBand - 0.48) / 0.52;
          cr = mix(R_MID[0], R_HIGH[0], t);
          cg = mix(R_MID[1], R_HIGH[1], t);
          cb = mix(R_MID[2], R_HIGH[2], t);
        }

        // Moss on upward-facing surfaces (normal.y > 0.55 with soft noise edge)
        const mossEdge = n[1] + (nFine - 0.5) * 0.2;
        const mossT = smoothstep(0.50, 0.68, mossEdge);
        if (mossT > 0.001) {
          const mr = mix(R_MOSS_B[0], R_MOSS_A[0], nBig);
          const mg = mix(R_MOSS_B[1], R_MOSS_A[1], nBig);
          const mb = mix(R_MOSS_B[2], R_MOSS_A[2], nBig);
          cr = mix(cr, mr, mossT);
          cg = mix(cg, mg, mossT);
          cb = mix(cb, mb, mossT);
        }
        return [cr, cg, cb];
      };

      const buckets = [[], [], [], []];
      const mat4 = new THREE.Matrix4();
      const vPos = new THREE.Vector3();
      const vQuat = new THREE.Quaternion();
      const vScl = new THREE.Vector3(1, 1, 1);

      for (let i = 0; i < W.rocks.length; i++) {
        const piece = W.rocks[i];
        const geo = meshPiece(piece, rockCell, rockColorFn);
        if (!geo.attributes.position || geo.attributes.position.count === 0) continue;
        vPos.set(piece.pos[0], piece.pos[1], piece.pos[2]);
        vQuat.set(piece.quat[0], piece.quat[1], piece.quat[2], piece.quat[3]);
        mat4.compose(vPos, vQuat, vScl);
        geo.applyMatrix4(mat4);
        const qIdx = (piece.pos[0] >= 0 ? 1 : 0) + (piece.pos[2] >= 0 ? 2 : 0);
        buckets[qIdx].push(geo);
      }

      const rockMat = art.mat(0xffffff, { vertexColors: true, bump: 1 });
      const group = new THREE.Group();
      const meshes = [];

      for (let b = 0; b < 4; b++) {
        if (buckets[b].length === 0) continue;
        const merged = buckets[b].length === 1
          ? buckets[b][0]
          : mergeGeometries(buckets[b], false);
        for (let k = 0; k < buckets[b].length; k++) {
          if (buckets[b][k] !== merged) buckets[b][k].dispose();
        }
        const m = new THREE.Mesh(merged, rockMat);
        m.castShadow = true;
        m.receiveShadow = true;
        group.add(m);
        meshes.push(m);
      }

      scene.add(group);
      return { group, meshes };
    })();

    // =========================================================================
    // 5. Trees (3 variants as InstancedMeshes, ~150 total / small 80)
    // =========================================================================
    const trees = (() => {
      const targetTotal = small ? 80 : 150;
      const variants = ['green', 'autumn', 'pink'];
      const weights = [0.56, 0.28, 0.16];
      const buckets = [[], [], []];
      const placed = [];
      const tmpN = [0, 1, 0];

      function clearOfRocks(x, z) {
        for (let i = 0; i < W.rocks.length; i++) {
          const rk = W.rocks[i];
          const dx = x - rk.pos[0];
          const dz = z - rk.pos[2];
          const minR = Math.max(12, rk.br * 0.55);
          if (dx * dx + dz * dz < minR * minR) return false;
        }
        return true;
      }

      function clearOfTrees(x, z, minD) {
        const m2 = minD * minD;
        for (let i = 0; i < placed.length; i++) {
          const dx = x - placed[i][0];
          const dz = z - placed[i][1];
          if (dx * dx + dz * dz < m2) return false;
        }
        return true;
      }

      let attempts = 0;
      while (placed.length < targetTotal && attempts < targetTotal * 30) {
        attempts++;
        // ~35% on central hill (r < 96), ~65% on outer slope (r 300..400)
        const onHill = rand() < 0.35;
        const ang = rand() * Math.PI * 2;
        const r = onHill
          ? Math.sqrt(rand()) * 94
          : 300 + rand() * 100;
        const x = Math.cos(ang) * r;
        const z = Math.sin(ang) * r;

        // Safety checks from spec
        if (Math.abs(r - W.RING) < 45) continue;
        if (Math.hypot(x - 290, z) < 60) continue;
        terrainNormal(x, z, 2.0, tmpN);
        if (tmpN[1] < 0.72) continue;
        if (!clearOfRocks(x, z)) continue;
        if (!clearOfTrees(x, z, onHill ? 9.5 : 11.5)) continue;

        const y = W.height(x, z) - 0.35;
        const s = 2.2 + rand() * 2.0;
        const pick = rand();
        const vi = pick < weights[0] ? 0 : (pick < weights[0] + weights[1] ? 1 : 2);
        placed.push([x, z]);
        buckets[vi].push({
          x, y, z, s,
          ry: rand() * Math.PI * 2,
          rx: (rand() - 0.5) * 0.14,
          rz: (rand() - 0.5) * 0.14
        });
      }

      const group = new THREE.Group();
      const dummy = new THREE.Object3D();
      const meshes = [];
      const shadeGeo = new THREE.IcosahedronGeometry(1.45, 1).translate(0, 2.8, 0);
      const shadeMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

      for (let vi = 0; vi < variants.length; vi++) {
        const list = buckets[vi];
        if (list.length === 0) continue;
        const sample = art.makeTree(variants[vi], 0.45);
        const trunkSrc = sample.children[0];
        const crownSrc = sample.children[1];

        const trunkIM = new THREE.InstancedMesh(trunkSrc.geometry, trunkSrc.material, list.length);
        trunkIM.castShadow = true;
        trunkIM.receiveShadow = true;

        const crownIM = new THREE.InstancedMesh(crownSrc.geometry, crownSrc.material, list.length);
        crownIM.castShadow = false; // la sombra la echa una bola simple: 20 veces menos triángulos
        const shadeIM = new THREE.InstancedMesh(shadeGeo, shadeMat, list.length);
        shadeIM.castShadow = true;
        crownIM.receiveShadow = true;

        for (let i = 0; i < list.length; i++) {
          const t = list[i];
          dummy.position.set(t.x, t.y, t.z);
          dummy.rotation.set(t.rx, t.ry, t.rz);
          dummy.scale.set(t.s, t.s * (0.92 + rand() * 0.18), t.s);
          dummy.updateMatrix();
          trunkIM.setMatrixAt(i, dummy.matrix);
          crownIM.setMatrixAt(i, dummy.matrix);
          shadeIM.setMatrixAt(i, dummy.matrix);
        }
        trunkIM.instanceMatrix.needsUpdate = true;
        crownIM.instanceMatrix.needsUpdate = true;

        group.add(trunkIM, crownIM, shadeIM);
        meshes.push({ variant: variants[vi], trunk: trunkIM, crown: crownIM });
      }

      scene.add(group);
      return { group, meshes, count: placed.length };
    })();

    // =========================================================================
    // 6. Clouds (16 high clouds + 10 low perimeter mist clouds, 4 shared geos)
    // =========================================================================
    const clouds = (() => {
      const baseGeos = [];
      let cloudMaterial = null;
      for (let i = 0; i < 4; i++) {
        const c = art.makeCloud();
        baseGeos.push(c.geometry);
        if (!cloudMaterial) cloudMaterial = c.material;
      }

      const items = [];
      const perGeo = [[], [], [], []];

      // 16 high clouds: scale 4..9, y 62..112, r 120..400
      for (let i = 0; i < 16; i++) {
        const gIdx = i % 4;
        const s = 1.5 + rand() * 1.8;
        const item = {
          gIdx,
          r: 110 + rand() * 260,
          ang: (i / 16) * Math.PI * 2 + (rand() - 0.5) * 0.45,
          y: 62 + rand() * 50,
          speed: 0.008 + rand() * 0.011,
          sx: s * (1.05 + rand() * 0.35),
          sy: s * (0.68 + rand() * 0.25),
          sz: s * (0.9 + rand() * 0.35),
          yawOff: rand() * Math.PI * 2,
          bobPhase: rand() * Math.PI * 2,
          bobAmp: 0.7 + rand() * 1.1
        };
        item.slot = perGeo[gIdx].length;
        perGeo[gIdx].push(item);
        items.push(item);
      }

      // 10 bigger low mist clouds at r ≈ 420, y 15..45
      for (let i = 0; i < 10; i++) {
        const gIdx = i % 4;
        const s = 5 + rand() * 3;
        const item = {
          gIdx,
          r: 405 + rand() * 35,
          ang: (i / 10) * Math.PI * 2 + (rand() - 0.5) * 0.3,
          y: 15 + rand() * 30,
          speed: 0.003 + rand() * 0.004,
          sx: s * (1.4 + rand() * 0.4),
          sy: s * (0.42 + rand() * 0.18),
          sz: s * (1.1 + rand() * 0.35),
          yawOff: rand() * Math.PI * 2,
          bobPhase: rand() * Math.PI * 2,
          bobAmp: 0.5 + rand() * 0.6
        };
        item.slot = perGeo[gIdx].length;
        perGeo[gIdx].push(item);
        items.push(item);
      }

      const group = new THREE.Group();
      const instMeshes = [];
      const dummy = new THREE.Object3D();

      for (let g = 0; g < 4; g++) {
        const im = new THREE.InstancedMesh(baseGeos[g], cloudMaterial, perGeo[g].length);
        im.castShadow = false;
        im.receiveShadow = false;
        im.frustumCulled = false;
        group.add(im);
        instMeshes.push(im);
      }

      function syncClouds(dt) {
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          it.ang += it.speed * dt;
          it.bobPhase += dt * 0.35;
          dummy.position.set(
            Math.cos(it.ang) * it.r,
            it.y + Math.sin(it.bobPhase) * it.bobAmp,
            Math.sin(it.ang) * it.r
          );
          dummy.rotation.set(0, -it.ang + it.yawOff, 0);
          dummy.scale.set(it.sx, it.sy, it.sz);
          dummy.updateMatrix();
          instMeshes[it.gIdx].setMatrixAt(it.slot, dummy.matrix);
        }
        for (let g = 0; g < 4; g++) {
          instMeshes[g].instanceMatrix.needsUpdate = true;
        }
      }

      syncClouds(0);
      scene.add(group);
      return { group, meshes: instMeshes, update: syncClouds };
    })();

    // =========================================================================
    // 7. Birds (36 tiny instanced birds, GPU wing flap, orbit + scatter)
    // =========================================================================
    const birds = (() => {
      const count = 36;

      // Two triangles per wing (4 tris total), 1.6 u wingspan, facing +Z
      const birdGeo = new THREE.BufferGeometry();
      birdGeo.setAttribute('position', new THREE.Float32BufferAttribute([
        // Right inner wing
        0.0, 0.0, 0.26,    0.0, 0.0, -0.30,   0.40, 0.03, 0.04,
        // Right outer wing
        0.40, 0.03, 0.04,  0.0, 0.0, -0.30,   0.80, 0.00, -0.18,
        // Left inner wing
        0.0, 0.0, 0.26,   -0.40, 0.03, 0.04,  0.0, 0.0, -0.30,
        // Left outer wing
       -0.40, 0.03, 0.04, -0.80, 0.00, -0.18, 0.0, 0.0, -0.30
      ], 3));

      const flapAttr = new Float32Array(count * 2);
      const data = [];
      for (let i = 0; i < count; i++) {
        flapAttr[i * 2] = rand() * Math.PI * 2;
        flapAttr[i * 2 + 1] = 8.5 + rand() * 4.5;
        const dir = rand() < 0.5 ? 1 : -1;
        const r = 18 + rand() * 27;
        const ang = rand() * Math.PI * 2;
        const yOff = -10 + rand() * 24;
        data.push({
          r,
          yOff,
          ang,
          speed: dir * (0.28 + rand() * 0.28),
          bobPhase: rand() * Math.PI * 2,
          scale: 0.78 + rand() * 0.46,
          pos: new THREE.Vector3(Math.cos(ang) * r, 40 + yOff, Math.sin(ang) * r),
          vel: new THREE.Vector3(0, 0, 1),
          scatterVel: new THREE.Vector3(),
          scatterT: 0,
          initialized: false
        });
      }
      birdGeo.setAttribute('aFlap', new THREE.InstancedBufferAttribute(flapAttr, 2));

      const birdMat = new THREE.MeshBasicMaterial({
        color: 0x3b2430,
        side: THREE.DoubleSide
      });
      birdMat.onBeforeCompile = (s) => {
        s.uniforms.uT = art.time;
        s.vertexShader = s.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nattribute vec2 aFlap;\nuniform float uT;'
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            float bWx = abs(position.x);
            float bFlap = sin(uT * aFlap.y + aFlap.x);
            transformed.y += bWx * bFlap * 0.52 + bWx * bWx * bFlap * 0.42;
            transformed.x *= (1.0 - 0.14 * abs(bFlap) * bWx);`
          );
      };
      birdMat.customProgramCacheKey = () => 'titanwake-birds-flap';

      const mesh = new THREE.InstancedMesh(birdGeo, birdMat, count);
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      scene.add(mesh);

      const _center = new THREE.Vector3(0, 55, 0);
      const _target = new THREE.Vector3();
      const _fwd = new THREE.Vector3();
      const _right = new THREE.Vector3();
      const _up = new THREE.Vector3();
      const _worldUp = new THREE.Vector3(0, 1, 0);
      const _mat = new THREE.Matrix4();
      const _scl = new THREE.Vector3();
      const _q = new THREE.Quaternion();
      const _bankQ = new THREE.Quaternion();

      function updateBirds(dt, center) {
        const d = Math.min(dt || 0, 0.1);
        if (center) readVec(center, _center);
        const follow = 1 - Math.exp(-2.6 * d);

        for (let i = 0; i < count; i++) {
          const b = data[i];
          b.ang += b.speed * d;
          b.bobPhase += d * 1.4;
          _target.set(
            _center.x + Math.cos(b.ang) * b.r,
            _center.y + b.yOff + Math.sin(b.bobPhase) * 2.2,
            _center.z + Math.sin(b.ang) * b.r
          );

          if (!b.initialized) {
            b.pos.copy(_target);
            b.vel.set(-Math.sin(b.ang) * b.speed * b.r, 0, Math.cos(b.ang) * b.speed * b.r);
            b.initialized = true;
          } else if (d > 0) {
            const px = b.pos.x, py = b.pos.y, pz = b.pos.z;
            if (b.scatterT > 0) {
              b.scatterT = Math.max(0, b.scatterT - d);
              const drag = Math.exp(-1.15 * d);
              b.scatterVel.multiplyScalar(drag);
              b.pos.addScaledVector(b.scatterVel, d);
              const returnMix = b.scatterT < 1.2 ? (1 - b.scatterT / 1.2) * follow : 0;
              if (returnMix > 0) b.pos.lerp(_target, returnMix);
            } else {
              b.pos.lerp(_target, follow);
            }
            const invD = 1 / d;
            b.vel.set(
              (b.pos.x - px) * invD,
              (b.pos.y - py) * invD,
              (b.pos.z - pz) * invD
            );
          }

          if (b.vel.lengthSq() > 1e-4) {
            _fwd.copy(b.vel).normalize();
          } else {
            _fwd.set(-Math.sin(b.ang), 0, Math.cos(b.ang)).normalize();
          }
          _right.crossVectors(_worldUp, _fwd);
          if (_right.lengthSq() < 1e-4) _right.set(1, 0, 0);
          else _right.normalize();
          _up.crossVectors(_fwd, _right).normalize();

          _mat.makeBasis(_right, _up, _fwd);
          _q.setFromRotationMatrix(_mat);
          // Slight inward bank while orbiting
          const bank = b.scatterT > 0 ? 0.15 : (b.speed > 0 ? -0.32 : 0.32);
          _bankQ.setFromAxisAngle(_fwd, bank);
          _q.premultiply(_bankQ);

          _scl.setScalar(b.scale);
          _mat.compose(b.pos, _q, _scl);
          mesh.setMatrixAt(i, _mat);
        }
        mesh.instanceMatrix.needsUpdate = true;
      }

      function scatterBirds() {
        for (let i = 0; i < count; i++) {
          const b = data[i];
          b.scatterVel.subVectors(b.pos, _center);
          if (b.scatterVel.lengthSq() < 0.1) {
            b.scatterVel.set(rand() - 0.5, 0.4, rand() - 0.5);
          }
          b.scatterVel.normalize().multiplyScalar(22 + rand() * 18);
          b.scatterVel.y += 6 + rand() * 9;
          b.scatterT = 2.6 + rand() * 1.8;
        }
      }

      updateBirds(0, _center);
      mesh.mesh = mesh;
      mesh.update = updateBirds;
      mesh.scatter = scatterBirds;
      return mesh;
    })();

    // =========================================================================
    // 8. Hero (1.7 u chibi adventurer + world-space verlet coral scarf tail)
    // =========================================================================
    const hero = createHero(THREE, art, scene, { still: matchMedia('(prefers-reduced-motion: reduce)').matches });

    // =========================================================================
    // 9. Rope (7 radial × 20 segments dynamic tube + wavy shot + brass hook)
    // =========================================================================
    const rope = (() => {
      const RAD = 7;
      const SEGS = 20;
      const R = 0.09;
      const rings = SEGS + 1;
      const ringVerts = RAD + 1;
      const vCount = rings * ringVerts;

      const posArr = new Float32Array(vCount * 3);
      const norArr = new Float32Array(vCount * 3);
      const idxArr = new Uint16Array(SEGS * RAD * 6);
      const cosR = new Float32Array(ringVerts);
      const sinR = new Float32Array(ringVerts);

      for (let j = 0; j < ringVerts; j++) {
        const a = (j / RAD) * Math.PI * 2;
        cosR[j] = Math.cos(a);
        sinR[j] = Math.sin(a);
      }

      let ptr = 0;
      for (let i = 0; i < SEGS; i++) {
        const r0 = i * ringVerts;
        const r1 = (i + 1) * ringVerts;
        for (let j = 0; j < RAD; j++) {
          const a = r0 + j;
          const b = r0 + j + 1;
          const c = r1 + j;
          const d = r1 + j + 1;
          idxArr[ptr++] = a;
          idxArr[ptr++] = b;
          idxArr[ptr++] = c;
          idxArr[ptr++] = b;
          idxArr[ptr++] = d;
          idxArr[ptr++] = c;
        }
      }

      const geo = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(posArr, 3);
      const norAttr = new THREE.BufferAttribute(norArr, 3);
      posAttr.setUsage(THREE.DynamicDrawUsage);
      norAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('position', posAttr);
      geo.setAttribute('normal', norAttr);
      geo.setIndex(new THREE.BufferAttribute(idxArr, 1));

      const ropeMat = art.mat(0xc99a62, { grain: 0.6 });
      const tubeMesh = new THREE.Mesh(geo, ropeMat);
      tubeMesh.frustumCulled = false;
      tubeMesh.visible = false;
      scene.add(tubeMesh);

      // Brass grappling hook head at tip
      const hookHead = new THREE.Group();
      const brassMat = art.mat(0xe0a03c, { grain: 0.35 });
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.36, 7), brassMat);
      collar.rotation.x = Math.PI * 0.5;
      hookHead.add(collar);
      for (let p = 0; p < 3; p++) {
        const a = (p / 3) * Math.PI * 2;
        const prong = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.42, 5), brassMat);
        prong.position.set(Math.cos(a) * 0.22, Math.sin(a) * 0.22, -0.05);
        prong.rotation.z = a - Math.PI * 0.5;
        prong.rotation.x = -0.85;
        hookHead.add(prong);
      }
      hookHead.visible = false;
      hookHead.frustumCulled = false;
      scene.add(hookHead);

      const _from = new THREE.Vector3();
      const _to = new THREE.Vector3();
      const _curTo = new THREE.Vector3();
      const _dir = new THREE.Vector3();
      const _u = new THREE.Vector3();
      const _v = new THREE.Vector3();
      const _pt = new THREE.Vector3();
      const _prevPt = new THREE.Vector3();
      const _tipDir = new THREE.Vector3();
      const _zAxis = new THREE.Vector3(0, 0, 1);

      let wasVisible = false;
      let shotT = 0;

      function updateRope(from, to, dt, taut = 1) {
        if (!from || !to) {
          tubeMesh.visible = false;
          hookHead.visible = false;
          wasVisible = false;
          return;
        }

        if (!wasVisible) {
          shotT = 0;
          wasVisible = true;
        } else {
          shotT += Math.max(0, dt || 0);
        }

        readVec(from, _from);
        readVec(to, _to);

        const shotFrac = clamp(shotT / 0.12, 0, 1);
        const easedFrac = 1 - (1 - shotFrac) * (1 - shotFrac);
        _curTo.lerpVectors(_from, _to, easedFrac);

        _dir.subVectors(_curTo, _from);
        const dist = _dir.length();
        if (dist < 1e-4) {
          tubeMesh.visible = false;
          hookHead.visible = false;
          return;
        }
        _dir.divideScalar(dist);

        // Build perpendicular frame (_u, _v) around _dir
        if (Math.abs(_dir.y) < 0.94) _u.set(0, 1, 0).cross(_dir).normalize();
        else _u.set(1, 0, 0).cross(_dir).normalize();
        _v.crossVectors(_dir, _u).normalize();

        const tClamp = clamp(taut === undefined ? 1 : taut, 0, 1);
        const sagAmp = (1 - tClamp) * Math.min(dist * 0.15, 4.5);
        const waveAmp = (1 - shotFrac) * Math.min(0.65, dist * 0.08);

        for (let i = 0; i <= SEGS; i++) {
          const s = i / SEGS;
          const sag = sagAmp * 4 * s * (1 - s);
          const wave = waveAmp * Math.sin(s * Math.PI) * Math.sin(s * 16 - shotT * 62);
          const wave2 = waveAmp * 0.55 * Math.sin(s * Math.PI) * Math.cos(s * 12 - shotT * 50);

          _pt.lerpVectors(_from, _curTo, s);
          _pt.y -= sag;
          _pt.addScaledVector(_u, wave);
          _pt.addScaledVector(_v, wave2);

          if (i === SEGS - 1) _prevPt.copy(_pt);
          const base = i * ringVerts, rr = R * (0.38 + 0.62 * Math.min(1, s * dist / 14)); // fina en la mano, gruesa a lo lejos
          for (let j = 0; j < ringVerts; j++) {
            const c = cosR[j];
            const sn = sinR[j];
            const nx = _u.x * c + _v.x * sn;
            const ny = _u.y * c + _v.y * sn;
            const nz = _u.z * c + _v.z * sn;
            const idx3 = (base + j) * 3;
            posArr[idx3]     = _pt.x + nx * rr;
            posArr[idx3 + 1] = _pt.y + ny * rr;
            posArr[idx3 + 2] = _pt.z + nz * rr;
            norArr[idx3]     = nx;
            norArr[idx3 + 1] = ny;
            norArr[idx3 + 2] = nz;
          }
        }

        posAttr.needsUpdate = true;
        norAttr.needsUpdate = true;
        tubeMesh.visible = true;

        _tipDir.subVectors(_pt, _prevPt);
        if (_tipDir.lengthSq() > 1e-6) _tipDir.normalize();
        else _tipDir.copy(_dir);
        hookHead.position.copy(_pt);
        hookHead.quaternion.setFromUnitVectors(_zAxis, _tipDir);
        hookHead.visible = true;
      }

      return { mesh: tubeMesh, hook: hookHead, color: (c) => ropeMat.color.set(c), update: updateRope };
    })();

    // =========================================================================
    // 10. FX (260 instanced puff pool: burst, ring, update)
    // =========================================================================
    const fx = (() => {
      const POOL = 260;
      const geo = art.lump(1, 0.4, 1);
      const mat = art.mat(0xffffff, { grain: 0.35 });
      const mesh = new THREE.InstancedMesh(geo, mat, POOL);
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;

      const particles = [];
      const _mat = new THREE.Matrix4();
      const _pos = new THREE.Vector3();
      const _q = new THREE.Quaternion();
      const _eul = new THREE.Euler();
      const _scl = new THREE.Vector3();
      const _col = new THREE.Color(0xffffff);
      const _srcPos = new THREE.Vector3();

      _mat.makeScale(0, 0, 0);
      for (let i = 0; i < POOL; i++) {
        particles.push({
          alive: false,
          x: 0, y: 0, z: 0,
          vx: 0, vy: 0, vz: 0,
          rx: 0, ry: 0, rz: 0,
          vrx: 0, vry: 0,
          age: 0,
          life: 1,
          size: 1
        });
        mesh.setMatrixAt(i, _mat);
        mesh.setColorAt(i, _col);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
      scene.add(mesh);

      let cursor = 0;
      let colorDirty = false;
      let activeCount = 0;

      function spawnOne(x, y, z, vx, vy, vz, size, life, hex) {
        const idx = cursor;
        cursor = (cursor + 1) % POOL;
        const p = particles[idx];
        if (!p.alive) activeCount++;
        p.alive = true;
        p.x = x; p.y = y; p.z = z;
        p.vx = vx; p.vy = vy; p.vz = vz;
        p.rx = rand() * 6.28;
        p.ry = rand() * 6.28;
        p.rz = rand() * 6.28;
        p.vrx = (rand() - 0.5) * 3.2;
        p.vry = (rand() - 0.5) * 3.2;
        p.age = 0;
        p.life = Math.max(0.08, life);
        p.size = size;

        _col.set(hex).multiplyScalar(0.88 + rand() * 0.24);
        mesh.setColorAt(idx, _col);
        colorDirty = true;
      }

      function burst(pos, opts = {}) {
        const {
          n = 14,
          color = 0xffe2cd,
          size = 1,
          speed = 8,
          up = 4,
          life = 0.9,
          spread = 1
        } = opts;
        readVec(pos, _srcPos);
        for (let i = 0; i < n; i++) {
          const theta = rand() * Math.PI * 2;
          const phi = Math.acos(2 * rand() - 1);
          const dx = Math.sin(phi) * Math.cos(theta);
          const dy = Math.cos(phi);
          const dz = Math.sin(phi) * Math.sin(theta);
          const sp = speed * (0.45 + rand() * 0.75);
          spawnOne(
            _srcPos.x + dx * spread * 0.5,
            _srcPos.y + dy * spread * 0.5,
            _srcPos.z + dz * spread * 0.5,
            dx * sp,
            dy * sp * 0.7 + up * (0.6 + rand() * 0.7),
            dz * sp,
            size * (0.65 + rand() * 0.65),
            life * (0.72 + rand() * 0.56),
            color
          );
        }
      }

      function ring(pos, radius = 8, color = 0xffe2cd) {
        readVec(pos, _srcPos);
        const count = Math.min(36, Math.max(16, Math.round(radius * 2.2)));
        const initR = radius * 0.22;
        const outSpd = Math.max(6, radius * 1.65);
        const puffSize = clamp(0.85 + radius * 0.075, 0.9, 3.2);
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.15;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const spd = outSpd * (0.8 + rand() * 0.45);
          spawnOne(
            _srcPos.x + ca * initR,
            _srcPos.y + 0.35 + rand() * 0.4,
            _srcPos.z + sa * initR,
            ca * spd,
            1.8 + rand() * 3.4,
            sa * spd,
            puffSize * (0.75 + rand() * 0.5),
            0.75 + rand() * 0.45,
            color
          );
        }
      }

      function updateFx(dt) {
        if (activeCount === 0 && !colorDirty) return;
        const d = Math.min(Math.max(dt || 0, 0), 0.1);
        const drag = Math.exp(-2.6 * d);
        let anyChanged = false;

        for (let i = 0; i < POOL; i++) {
          const p = particles[i];
          if (!p.alive) continue;
          anyChanged = true;
          p.age += d;
          if (p.age >= p.life) {
            p.alive = false;
            activeCount = Math.max(0, activeCount - 1);
            _mat.makeScale(0, 0, 0);
            mesh.setMatrixAt(i, _mat);
            continue;
          }

          p.vy -= 4.8 * d;
          p.vx *= drag;
          p.vy *= drag;
          p.vz *= drag;
          p.x += p.vx * d;
          p.y += p.vy * d;
          p.z += p.vz * d;
          p.rx += p.vrx * d;
          p.ry += p.vry * d;

          const u = p.age / p.life;
          const grow = u < 0.18 ? (u / 0.18) : 1;
          const shrink = u < 0.18 ? 1 : (1 - (u - 0.18) / 0.82);
          const sc = p.size * (grow * (2 - grow)) * (shrink * shrink);

          _pos.set(p.x, p.y, p.z);
          _eul.set(p.rx, p.ry, p.rz);
          _q.setFromEuler(_eul);
          _scl.setScalar(Math.max(0.0001, sc));
          _mat.compose(_pos, _q, _scl);
          mesh.setMatrixAt(i, _mat);
        }

        if (anyChanged) mesh.instanceMatrix.needsUpdate = true;
        if (colorDirty) {
          mesh.instanceColor.needsUpdate = true;
          colorDirty = false;
        }
      }

      return { mesh, burst, ring, update: updateFx };
    })();

    // =========================================================================
    // 11. Target marker (hand-painted cream diamond/ring sprite, constant ~26px)
    // =========================================================================
    const target = (() => {
      const [canvas, ctx] = art.cv(128, 128);
      ctx.clearRect(0, 0, 128, 128);
      ctx.save();
      ctx.translate(64, 64);

      // Subtle dark painterly halo ring
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, 44, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(59, 36, 48, 0.88)';
      ctx.lineWidth = 11;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 44, 0, Math.PI * 2);
      ctx.strokeStyle = '#fff0cf';
      ctx.lineWidth = 5;
      ctx.stroke();

      // Hand-painted outer diamond
      const drawDiamond = (r) => {
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.quadraticCurveTo(r * 0.42, -r * 0.42, r, 0);
        ctx.quadraticCurveTo(r * 0.42, r * 0.42, 0, r);
        ctx.quadraticCurveTo(-r * 0.42, r * 0.42, -r, 0);
        ctx.quadraticCurveTo(-r * 0.42, -r * 0.42, 0, -r);
        ctx.closePath();
      };

      drawDiamond(54);
      ctx.strokeStyle = 'rgba(59, 36, 48, 0.92)';
      ctx.lineWidth = 12;
      ctx.stroke();

      drawDiamond(54);
      ctx.strokeStyle = '#fff0cf';
      ctx.lineWidth = 5.5;
      ctx.stroke();

      // Center cream pip with dark rim
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fillStyle = '#3b2430';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, 6.2, 0, Math.PI * 2);
      ctx.fillStyle = '#fff0cf';
      ctx.fill();

      ctx.restore();

      const spriteMat = new THREE.SpriteMaterial({
        map: art.tex(canvas),
        transparent: true,
        depthTest: false,
        depthWrite: false,
        fog: false
      });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.visible = false;
      sprite.frustumCulled = false;
      sprite.renderOrder = 999;
      scene.add(sprite);

      const _p = new THREE.Vector3();
      const _camFwd = new THREE.Vector3();
      const _delta = new THREE.Vector3();

      function updateTarget(pos, camera, t = 0) {
        if (!pos || !camera) {
          sprite.visible = false;
          return;
        }
        readVec(pos, _p);
        sprite.position.copy(_p);
        sprite.visible = true;

        camera.getWorldDirection(_camFwd);
        _delta.subVectors(_p, camera.position);
        const depth = Math.max(0.5, _delta.dot(_camFwd));
        const fovRad = (camera.fov || 60) * (Math.PI / 180);
        const worldH = (2 * depth * Math.tan(fovRad * 0.5)) / (camera.zoom || 1);
        const viewH = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 900;
        const pulse = 1 + 0.08 * Math.sin(t * 5.2);
        const sz = worldH * (26 / viewH) * pulse;

        sprite.scale.set(sz, sz, 1);
        spriteMat.rotation = t * 0.85;
      }

      return { sprite, update: updateTarget };
    })();

    // =========================================================================
    // 12. update(dt, t, playerPos, camera)
    // =========================================================================
    function update(dt, t, playerPos, camera) {
      if (typeof t === 'number' && Number.isFinite(t)) {
        art.time.value = t;
      }
      if (playerPos) {
        grass.update(playerPos);
        flowers.update(playerPos);
      }
      clouds.update(dt || 0);
    }

    return {
      meshPiece, field: makeWrappedFieldMat, heightTex, terrainNormal,
      terrain,
      grass,
      flowers,
      rocks,
      trees,
      clouds,
      birds,
      hero,
      rope,
      fx,
      target,
      targetMarker: target,
      marker: target,
      update
    };
  };
})();
