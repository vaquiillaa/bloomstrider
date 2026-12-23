// Ambiente del valle: agua, pinares, matorral, cascadas, polen y otros titanes en el horizonte. Solo decorado: nada de esto choca.
globalThis.createNature = function createNature(THREE, art, { mergeGeometries }, scene, view, titan, { small }) {
  const W = WORLD, V = art.V, TAU = Math.PI * 2;
  let sd = 4242; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647;
  const uT = art.time, C = new THREE.Color(), D = new THREE.Object3D();
  const N3 = 'uniform highp sampler3D uN;uniform float uT;float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return texture(uN,(i+f+.5)/32.).r;}';
  const clearRock = (x, z, k) => W.rocks.every((r) => Math.hypot(x - r.pos[0], z - r.pos[2]) > k);

  // Colores del cielo que refleja el agua, según la tormenta
  const uLo = { value: new THREE.Color() }, uHi = { value: new THREE.Color() };
  const waterMat = (extra, body) => {
    const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uT, uN: art.noiseTex, uH: { value: view.heightTex }, uLo, uHi });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aF;varying vec2 vF;varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvF=aF;vP=position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vF;varying vec3 vP;uniform sampler2D uH;uniform vec3 uLo,uHi;' + N3).replace('#include <opaque_fragment>', body + '\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'agua' + extra;
    return m;
  };

  // ---------- Charcas y lagunas: una lámina a nivel fijo que asoma en las hondonadas ----------
  {
    const g = new THREE.RingGeometry(80, 352, 96, 12).rotateX(-Math.PI / 2);
    g.setAttribute('aF', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const m = new THREE.Mesh(g, waterMat('l', `
      float dep=${art.WATER}-texture2D(uH,vP.xz/880.+.5).r;if(dep<.0)discard;
      vec3 vd=normalize(vP-cameraPosition+vec3(0.,${art.WATER},0.));vec2 w=vP.xz;float dist=length(vP-cameraPosition);
      float k=1./(1.+dist*.012);
      vec3 n=normalize(vec3((n3(vec3(w*.45+uT*.25,uT*.3))-.5)*.35*k+(n3(vec3(w*.09-uT*.05,1.))-.5)*.12,1.,(n3(vec3(w*.45-uT*.2,uT*.3+7.))-.5)*.35*k));
      vec3 r=reflect(vd,n);r.y=abs(r.y);float fr=.12+.7*pow(1.-max(dot(-vd,n),0.),4.);
      vec3 sky=mix(uLo,uHi,smoothstep(.0,.5,r.y));sky*=.8+.45*n3(vec3(r.x*3.,r.y*6.,r.z*3.)+3.);
      float su=max(dot(r,${art.SUN}),0.);sky+=vec3(1.,.62,.3)*(pow(su,14.)*.7+pow(su,220.)*3.);
      vec3 deep=mix(vec3(.10,.30,.27),vec3(.01,.13,.20),smoothstep(.0,.45,dep));
      outgoingLight=mix(deep,sky,fr);
      float fo=smoothstep(.07,.03,dep+(n3(vec3(w*1.4,uT*.4))-.5)*.06)+smoothstep(.72,.78,n3(vec3(w.x*.35,w.y*.35,uT*.12)))*.15;
      outgoingLight=mix(outgoingLight,vec3(.85,.86,.82),clamp(fo,0.,1.)*.6);
      diffuseColor.a=smoothstep(0.,.05,dep)*mix(.72,.96,fr);`));
    m.position.y = art.WATER; m.renderOrder = 1; scene.add(m);
  }

  // ---------- Cascadas que bajan de las montañas hasta el valle ----------
  {
    const parts = [], cand = [];
    for (let a = 0; a < TAU; a += 0.04) cand.push([W.height(Math.cos(a) * 560, Math.sin(a) * 560) - W.height(Math.cos(a) * 440, Math.sin(a) * 440), a]);
    cand.sort((p, q) => q[0] - p[0]);
    const used = [];
    for (const [, a0] of cand) {
      if (used.length === 5 || Math.abs(Math.atan2(Math.sin(a0), Math.cos(a0))) < 0.35 || used.some((u) => Math.abs(Math.atan2(Math.sin(u - a0), Math.cos(u - a0))) < 0.8)) continue;
      used.push(a0);
      // Sigue la vaguada: en cada paso baja por donde el terreno es más hondo
      const pts = []; let a = a0;
      for (let r = 575; r > 372; r -= 5) {
        let best = a, bh = 1e9;
        for (let k = -3; k <= 3; k++) { const q = a + k * 1.6 / r, h = W.height(Math.cos(q) * r, Math.sin(q) * r) + Math.abs(k) * 0.12; if (h < bh) { bh = h; best = q; } }
        a = best; pts.push([Math.cos(a) * r, Math.sin(a) * r, r]);
      }
      const pos = [], f = [], ix = []; let len = 0;
      pts.forEach(([x, z, r], i) => {
        const [nx, nz] = pts[Math.min(i + 1, pts.length - 1)], [px, pz] = pts[Math.max(i - 1, 0)];
        const tx = nx - px, tz = nz - pz, l = Math.hypot(tx, tz) || 1, w = (r > 420 ? 5 : 3.4) * (0.8 + 0.4 * art.noise(i * 0.4, a0, 0)) * Math.min(1, i / 4 + 0.2, (pts.length - 1 - i) / 4 + 0.1);
        const ys = [-1, 0, 1].map((s) => W.height(x - tz / l * w * s, z + tx / l * w * s)), y = Math.max(...ys);
        if (i) len += Math.hypot(5, y - pos[pos.length - 2]);
        for (const s of [-1, 1]) { pos.push(x - tz / l * w * s, y + (r > 425 ? 1.6 : 0.3), z + tx / l * w * s); f.push(s, len); }
        if (i) { const q = i * 2; ix.push(q - 2, q - 1, q, q - 1, q + 1, q); }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aF', new THREE.Float32BufferAttribute(f, 2)); g.setIndex(ix); parts.push(g);
    }
    const m = new THREE.Mesh(mergeGeometries(parts), waterMat('c', `
      float e=abs(vF.x),sp=vF.y*.10-uT*1.1;
      float s=n3(vec3(vF.x*3.,sp*2.,1.))*.6+n3(vec3(vF.x*7.,sp*4.5,5.))*.4;
      outgoingLight=mix(uHi*.8+vec3(.16,.20,.24),vec3(.82,.84,.86),smoothstep(.35,.7,s));
      diffuseColor.a=smoothstep(1.,.65,e+(s-.5)*.5)*.92;`));
    m.renderOrder = 1; m.frustumCulled = false; scene.add(m);
  }

  // ---------- Instancias sobre el terreno ----------
  const tmpN = [0, 1, 0];
  function scatter(geo, mat, want, place, { cast = true, colors } = {}) {
    const out = [];
    for (let i = 0; i < want * 14 && out.length < want; i++) {
      const p = place(); if (!p) continue;
      const [x, z, s, sy = s, sink = 0.2] = p;
      if (Math.hypot(x - W.spawn[0], z - W.spawn[2]) < 9) continue;
      D.position.set(x, W.height(x, z) - sink * s, z); D.rotation.set((rnd() - 0.5) * 0.12, rnd() * TAU, (rnd() - 0.5) * 0.12); D.scale.set(s, sy, s); D.updateMatrix(); out.push(D.matrix.clone());
    }
    const m = new THREE.InstancedMesh(geo, mat, out.length);
    out.forEach((q, i) => { m.setMatrixAt(i, q); if (colors) m.setColorAt(i, C.set(colors[Math.floor(rnd() * colors.length)]).multiplyScalar(0.8 + rnd() * 0.4)); });
    m.castShadow = cast; m.receiveShadow = true; scene.add(m);
    return m;
  }
  const polar = (r0, r1) => { const a = rnd() * TAU, r = r0 + rnd() * (r1 - r0); return [Math.cos(a) * r, Math.sin(a) * r, r]; };
  const paint = (g, fn) => { const p = g.attributes.position, c = []; for (let i = 0; i < p.count; i++) { const k = fn(p.getX(i), p.getY(i), p.getZ(i)); C.set(k[0]).multiplyScalar(k[1]); c.push(C.r, C.g, C.b); } g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.deleteAttribute('uv'); return g; };

  // Pinos: faldones irregulares, muy baratos, en bosquetes por la falda del valle
  {
    const parts = [paint(new THREE.CylinderGeometry(0.12, 0.2, 1.4, 5).translate(0, 0.5, 0), () => [0x5a3a34, 1])];
    for (let k = 0; k < 5; k++) {
      const r = 1.35 - k * 0.24, g = new THREE.ConeGeometry(r, 1.55, 11, 1, true).translate(0, 1.55 + k * 0.78, 0), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) < 1.2 + k * 0.78) { const a = Math.atan2(p.getZ(i), p.getX(i)), q = 0.78 + 0.34 * art.noise(Math.cos(a) * 2 + k * 9, Math.sin(a) * 2, k); p.setX(i, p.getX(i) * q); p.setZ(i, p.getZ(i) * q); p.setY(i, p.getY(i) - 0.3 * (1 - q)); }
      g.computeVertexNormals();
      parts.push(paint(g, (x, y) => [0xffffff, 0.42 + 0.7 * Math.max(0, Math.min(1, (y - 0.75 - k * 0.78) / 1.5))]));
    }
    const pine = mergeGeometries(parts.map((g) => g.toNonIndexed()));
    const mat = art.mat(0xffffff, { vertexColors: true, side: THREE.DoubleSide, wind: 0.012 });
    scatter(pine, mat, small ? 320 : 720, () => {
      const [x, z, r] = polar(300, 428);
      if (art.noise(x * 0.022 + 40, 3, z * 0.022) < 0.5 || !clearRock(x, z, 15) || Math.hypot(x - 320, z) < 48) return null;
      view.terrainNormal(x, z, 2, tmpN); if (tmpN[1] < 0.62) return null;
      const s = 2.4 + rnd() * 2.8; return [x, z, s, s * (0.95 + rnd() * 0.45)];
    }, { colors: [0x3f7a5a, 0x4f8a52, 0x356a5c, 0x6a9450, 0x2f5f58] });
  }
  // Matorral redondo y piedras sueltas, juntos en corros
  const clump = (x, z) => art.noise(x * 0.05 + 11, 6, z * 0.05) > 0.52;
  const anywhere = (path) => () => { const [x, z, r] = polar(70, 380); return Math.abs(r - W.RING) > path && clump(x, z) && W.height(x, z) > art.WATER + 0.1 ? [x, z] : null; };
  {
    const lobes = [[0, 0.5, 0, 0.9], [0.8, 0.35, 0.3, 0.65], [-0.6, 0.38, 0.5, 0.7], [0.1, 0.35, -0.75, 0.6]].map(([x, y, z, r]) => art.lump(r, 0.5, r > 0.8 ? 2 : 1, 0.85).translate(x, y, z));
    const g = paint(mergeGeometries(lobes), (x, y) => [0xffffff, 0.45 + 0.65 * Math.max(0, Math.min(1, y / 1.1))]);
    const at = anywhere(14);
    scatter(g, art.mat(0xffffff, { vertexColors: true, wind: 0.03 }), small ? 150 : 340, () => { const p = at(); return p && [...p, 0.7 + rnd() * 1.3]; }, { cast: false, colors: [0x5d8f3f, 0x7ba046, 0x3f7a4a, 0xb7873d, 0xc05f6e, 0x8d9f45] });
    const ro = anywhere(9);
    scatter(art.lump(1, 0.9, 1, 0.7), art.mat(0xffffff, {}), small ? 120 : 260, () => { const p = ro(); const s = 0.35 + rnd() * rnd() * 1.5; return p && [...p, s, s * (0.6 + rnd() * 0.7)]; }, { colors: [0x8d8288, 0xa39388, 0x6f6c7c] });
  }

  // ---------- Hierba alta y juncos (viajan con el jugador, como la hierba) ----------
  const fields = [];
  function field(key, count, blades, height, width, mask, palette) {
    const parts = [];
    for (let k = 0; k < blades; k++) parts.push(art.blade.clone().scale(width, height, 1.6 + rnd()).rotateY(k * 2.4 + rnd()).translate((rnd() - 0.5) * 0.7, 0, (rnd() - 0.5) * 0.7));
    const g = mergeGeometries(parts), off = new Float32Array(count * 3);
    for (let i = 0; i < off.length; i++) off[i] = i % 3 === 2 ? rnd() * TAU : rnd() * 90;
    g.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 3));
    const { mat, uCenter } = view.field({ key, side: THREE.DoubleSide, up: true, grain: 0.6, swayAmp: 0.16, yOffset: -0.08, mask, tip: height * 0.55 });
    const m = new THREE.InstancedMesh(g, mat, count);
    m.userData.full = count;
    for (let i = 0; i < count; i++) { const s = 0.7 + rnd() * 0.7; D.position.set(0, 0, 0); D.rotation.set(0, rnd() * TAU, 0); D.scale.set(s, s, s); D.updateMatrix(); m.setMatrixAt(i, D.matrix); m.setColorAt(i, C.set(palette[Math.floor(rnd() * palette.length)])); }
    m.frustumCulled = false; m.receiveShadow = true; scene.add(m); fields.push(uCenter);
  }
  field('alta', small ? 700 : 2200, 6, 4.2, 2.2, 'gPath*gWet*smoothstep(.5,.62,n3(vec3(gWXZ*.045,12.)))', [0x7f9c40, 0xa8a648, 0x57863f, 0xc9ad5a]);
  field('junco', small ? 500 : 1400, 5, 4.4, 1.3, `smoothstep(${art.WATER}-.4,${art.WATER}-.2,gY)*smoothstep(${art.WATER}+.3,${art.WATER}+.1,gY)*smoothstep(.4,.55,n3(vec3(gWXZ*.08,20.)))`, [0x6d8f4a, 0x8fa050, 0x4d7a4a]);

  // ---------- Polen y pétalos en el aire ----------
  {
    const n = small ? 140 : 320, p = new Float32Array(n * 3).map(() => rnd() * 70), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT },
      vertexShader: `uniform float uT;varying float k;varying float a;void main(){vec3 q=position+vec3(uT*1.6+sin(uT*.6+position.z)*1.5,sin(uT*.5+position.x)*1.2-uT*.35,uT*.7+cos(uT*.4+position.y)*1.5);
        q=cameraPosition+mod(q-cameraPosition,70.)-35.;k=fract(position.x*7.3);vec4 v=viewMatrix*vec4(q,1.);a=smoothstep(35.,22.,length(v.xyz))*smoothstep(2.,5.,-v.z)*(.55+.45*sin(uT*2.+position.x*9.));
        gl_PointSize=min(9.,(k>.8?170.:95.)/-v.z);gl_Position=projectionMatrix*v;}`,
      fragmentShader: `varying float k;varying float a;void main(){vec2 c=gl_PointCoord-.5;float d=length(c*vec2(1.,k>.8?1.8:1.));if(d>.5)discard;gl_FragColor=vec4(k>.8?vec3(1.3,.55,.62):vec3(1.5,1.15,.65),a*smoothstep(.5,.1,d));}` }));
    m.frustumCulled = false; m.renderOrder = 2; scene.add(m);
  }

  // ---------- Otros titanes, dormidos entre las montañas ----------
  const far = [];
  {
    const parts = titan.pieces.map((p) => view.meshPiece(p, 4.2, (q, n) => { const k = 0.3 + 0.35 * Math.max(0, n[1]); return [k * 0.9, k, k * 0.95]; }).translate(...p.restPos)).filter((g) => g.attributes.position?.count);
    const g = mergeGeometries(parts), mat = art.mat(0xffffff, { vertexColors: true });
    for (const [a, r, s, yaw] of [[2.5, 640, 1.5, 1.1], [4.35, 660, 1.7, -1.9], [0.75, 650, 1.6, 2.6]]) {
      const m = new THREE.Mesh(g, mat), x = Math.cos(a) * r, z = Math.sin(a) * r;
      let top = 0; for (let q = 430; q < r - 30; q += 10) top = Math.max(top, W.height(Math.cos(a) * q, Math.sin(a) * q) * r / q); // asoma tras la cresta
      m.position.set(x, top - 46 * s, z); m.rotation.y = yaw; m.scale.setScalar(s); m.userData.y = m.position.y; scene.add(m); far.push(m);
    }
  }

  // ---------- Mar de nubes bajo la ballena ----------
  if (W.sky) {
    const g = art.lump(1, 0.35, 3, 0.55), m = new THREE.InstancedMesh(g, art.mat(0xffffff, { grain: 0.5, emissive: 0x9a86b8, emissiveIntensity: 0.4 }), small ? 260 : 420), c = new THREE.Color(), dm = new THREE.Object3D();
    for (let i = 0; i < m.count; i++) { // espiral uniforme hasta las montañas, más grandes cuanto más lejos
      const r = 20 + 560 * Math.sqrt((i + 0.5) / m.count), a = i * 2.39996, s = (17 + rnd() * 15) * (0.8 + r / 560);
      dm.position.set(Math.cos(a) * r, W.CLOUD - 13 - rnd() * 7, Math.sin(a) * r); dm.rotation.set(0, rnd() * TAU, 0); dm.scale.set(s * (1.1 + rnd() * 0.5), s * (0.5 + rnd() * 0.35), s); dm.updateMatrix();
      m.setMatrixAt(i, dm.matrix); m.setColorAt(i, c.setHSL(0.72 + rnd() * 0.2, 0.35, 0.8 + rnd() * 0.12));
    }
    m.frustumCulled = false; m.receiveShadow = true; scene.add(m);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(760, 48).rotateX(-Math.PI / 2), art.mat(0xcfc0e0, { grain: 0.6 })); floor.position.y = W.CLOUD - 16; scene.add(floor);
  }

  const sky = [[new THREE.Color(0.86, 0.5, 0.42), new THREE.Color(0.16, 0.26, 0.6)], [new THREE.Color(0.52, 0.42, 0.50), new THREE.Color(0.04, 0.11, 0.30)]];
  return {
    update(t, camera, storm) {
      for (const u of fields) u.value.set(camera.position.x, camera.position.z);
      uLo.value.lerpColors(sky[0][0], sky[1][0], storm * 0.62); uHi.value.lerpColors(sky[0][1], sky[1][1], storm * 0.62);
      far.forEach((m, i) => { m.position.y = m.userData.y + Math.sin(t * 0.35 + i * 2) * 1.6; m.rotation.z = Math.sin(t * 0.22 + i) * 0.012; });
    },
  };
};
