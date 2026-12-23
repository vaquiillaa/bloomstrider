globalThis.createArt = function createArt(
  THREE,
  { mergeGeometries, mergeVertices, RoundedBoxGeometry },
  { small = false } = {}
) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const mix = (a, b, t) => a + (b - a) * t;
  const sat = (x) => Math.max(0, Math.min(1, x));

  // ---------- Noise & PRNG ----------
  let seed = 7;
  function setSeed(n) {
    const s = ((Math.floor(n) % 2147483647) + 2147483647) % 2147483647;
    seed = s || 7;
  }
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const hash = (x, y, z) => {
    const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  function noise(x, y, z) {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    const f = (t) => t * t * (3 - 2 * t);
    const u = f(x - i), v = f(y - j), w = f(z - k);
    const L = (dk) => mix(
      mix(hash(i, j, k + dk), hash(i + 1, j, k + dk), u),
      mix(hash(i, j + 1, k + dk), hash(i + 1, j + 1, k + dk), u),
      v
    );
    return mix(L(0), L(1), w);
  }

  const GLSL = `
varying vec3 vWP;
uniform highp sampler3D uN;
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return texture(uN,(i+f+.5)/32.).r;}
`;

  // Ruido en textura 3D: mucho más barato que el hash con senos en la gráfica integrada
  const nd = new Uint8Array(32 * 32 * 32);
  for (let i = 0; i < nd.length; i++) nd[i] = rnd() * 256;
  const noiseTex = { value: new THREE.Data3DTexture(nd, 32, 32, 32) };
  Object.assign(noiseTex.value, { format: THREE.RedFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping, unpackAlignment: 1, needsUpdate: true });

  // ---------- Curación: esferas de color que crecen sobre el titán (xyz en reposo, w radio) ----------
  const heal = { spheres: { value: Array.from({ length: 14 }, () => new THREE.Vector4(0, 0, 0, -99)) }, glow: { value: new Array(14).fill(0) } };
  const HEAL_GLSL = `uniform vec4 uH[14];
float healAt(vec3 r,float w){float m=0.;for(int i=0;i<14;i++)m=max(m,smoothstep(0.,5.,uH[i].w-distance(r,uH[i].xyz)+w));return m;}`;

  // ---------- Atmósfera: bruma baja, distancia fría y resplandor hacia el sol (para todos los materiales) ----------
  const SUN = 'vec3(.576,.314,-.754)';
  Object.assign(THREE.ShaderChunk, {
    fog_pars_vertex: '#ifdef USE_FOG\nvarying vec3 vFogW;\n#endif',
    fog_vertex: '#ifdef USE_FOG\nvFogW=transpose(mat3(viewMatrix))*mvPosition.xyz+cameraPosition;\n#endif',
    fog_pars_fragment: '#ifdef USE_FOG\nvarying vec3 vFogW;uniform vec3 fogColor;uniform float fogNear;uniform float fogFar;\n#endif',
    fog_fragment: `#ifdef USE_FOG
      {vec3 fd=vFogW-cameraPosition;float fl=length(fd);fd/=fl;
      float fa=1.-exp(-pow(fl/fogFar,1.7)),fm=exp(-max(vFogW.y,0.)/13.)*(1.-exp(-max(fl-fogNear,0.)/230.))*.45;
      float s=max(dot(fd,${SUN}),0.);
      vec3 fc=mix(fogColor,fogColor*vec3(1.75,1.25,.8)+vec3(.10,.04,0.),pow(s,5.)*.85);
      gl_FragColor.rgb=mix(gl_FragColor.rgb,fc,min(1.-(1.-fa)*(1.-fm),.94));}
      #endif`,
  });

  // ---------- Painted material ----------
  const time = { value: 0 };
  // Lo que se cruza entre la cámara y el jugador se vuelve transparente (xyz = jugador en espacio de cámara, w = fuerza)
  const see = { value: new THREE.Vector4(0, 0, -10, 0) };
  const SEE_FRAG = `
          if(uSee.w>.01){vec3 vp=-vViewPosition;float sl=length(uSee.xyz);vec3 sd=uSee.xyz/sl;float st0=dot(vp,sd);
            float hole=(1.-smoothstep(1.5,3.4,length(vp-sd*st0)))*smoothstep(1.8,3.,sl-st0)*uSee.w;
            if(hole>.04+.92*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))))discard;}`;
  const ramp = new THREE.DataTexture(
    new Uint8Array([70, 88, 150, 205, 238, 255].flatMap((v) => [v, v, v, 255])),
    6,
    1
  );
  ramp.minFilter = ramp.magFilter = THREE.LinearFilter;
  ramp.needsUpdate = true;

  const HEAL_FRAG = `
          {float w=(n3(vRest*.35)-.5)*9.+(n3(vRest*1.3)-.5)*3.,h=healAt(vRest,w);
          float l=dot(diffuseColor.rgb,vec3(.3,.6,.1));
          vec3 sick=mix(vec3(l),diffuseColor.rgb,.34)*vec3(.86,.74,.92)+vec3(.02,.012,.04);
          float vn=abs(n3(vRest*.16+3.)-.5)+abs(n3(vRest*.55)-.5)*.35;
          float vein=smoothstep(.055,.0,vn);
          sick=mix(sick,vec3(.10,.03,.14),smoothstep(.12,.03,vn));
          healGlow=vec3(.62,.10,.72)*vein*(.55+.45*sin(uT*1.7-vRest.z*.09))*(1.-h)*1.3;
          for(int i=0;i<14;i++){float d=uH[i].w-distance(vRest,uH[i].xyz)+w;healGlow+=vec3(1.,.72,.28)*uHg[i]*exp(-abs(d-2.)*.32)*1.7;}
          // Sano: musgo a manchas y flores por los costados
          vec3 well=diffuseColor.rgb*1.12;
          float mo=smoothstep(.47,.6,n3(vRest*.085+7.)*.72+n3(vRest*.4)*.28);
          well=mix(well,vec3(.33,.47,.07)*(.75+.5*n3(vRest*.9)),mo*.8);
          for(int k=0;k<2;k++){vec3 q=vRest*(k==0?.27:.5)+float(k)*13.,c=floor(q);vec3 u=(c+.5)/32.;
            float r0=texture(uN,u).r,r1=texture(uN,u+.37).r,r2=texture(uN,u+.71).r;
            float dd=length(q-c-.5-(vec3(r1,r2,r0)-.5)*.35);
            float on=step(.93-mo*.55,r0)*smoothstep(.36,.27,dd);
            vec3 fc=r1<.4?vec3(.93,.25,.40):r1<.7?vec3(1.,.80,.72):vec3(1.,.62,.16);
            well=mix(well,mix(fc,vec3(1.,.78,.25),smoothstep(.13,.08,dd)),on);}
          diffuseColor.rgb=mix(sick,well,h);}`;

  // Prado: manchas de tono, corros de flores (la misma máscara que usan las flores de verdad) y orillas húmedas
  const WATER = 0.98;
  const BUMP = 'float bump2(vec3 p,float f){float a=1.-abs(n3(p*vec3(.2,.085,.2)+2.)*2.-1.),b=1.-abs(n3(p*vec3(.52,.3,.52)+8.)*2.-1.);return -smoothstep(.72,1.,a)*1.5-smoothstep(.7,1.,b)*f*.55;}';
  const DRIFT = 'float drift(vec2 p){return smoothstep(.56,.68,n3(vec3(p*.021,7.))*.75+n3(vec3(p*.09,3.))*.25);}';
  const GROUND_FRAG = `
          {vec2 g=vWP.xz;float a=n3(vec3(g*.03,1.)),b=n3(vec3(g*.12,4.)),c=n3(vec3(g*.55,9.)),d=n3(vec3(g*1.7,2.));
          float gr=smoothstep(.0,.07,diffuseColor.g-diffuseColor.r);
          vec3 t=mix(vec3(.55,.78,.95),vec3(1.22,1.08,.72),smoothstep(.25,.75,a*.65+b*.35));
          diffuseColor.rgb*=mix(vec3(1.),t*(.78+.42*c),gr);
          float fl=drift(g)*smoothstep(.52,.66,d*.6+c*.4)*gr*smoothstep(1.4,1.8,vWP.y);
          float k=n3(vec3(g*.0085,5.));vec3 fc=k<.42?vec3(.86,.22,.34):k<.56?vec3(1.,.62,.13):vec3(.62,.36,.82);
          diffuseColor.rgb=mix(diffuseColor.rgb,fc,fl*.8);
          float sh=smoothstep(${WATER}+.2,${WATER}-.02,vWP.y+(c-.5)*.22);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.30,.23,.16)*(.7+.6*d),sh*.85);}`;

  function mat(color, o = {}) {
    const { wind, up, grain = 1, healed, bump = 0, ground, ...rest } = o; // healed: 1 superficie del titán, 2 flora instanciada
    const m = new THREE.MeshToonMaterial({ color, gradientMap: ramp, ...rest });
    m.onBeforeCompile = (s) => {
      s.uniforms.uT = time;
      s.uniforms.uN = noiseTex;
      s.uniforms.uSee = see;
      if (healed) { s.uniforms.uH = heal.spheres; s.uniforms.uHg = heal.glow; }
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWP;uniform float uT;' + (healed ? 'attribute vec3 aRest;varying vec3 vRest;' + HEAL_GLSL : ''))
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          ${healed ? 'vRest=aRest;' : ''}${healed === 2 ? 'transformed*=healAt(aRest,sin(aRest.x*3.1+aRest.z*2.3)*3.);' : ''}
          ${wind ? `vec3 o0=vec3(0.);
          #ifdef USE_INSTANCING
          o0=instanceMatrix[3].xyz;
          #endif
          transformed.x+=sin(uT*1.9+o0.x*.7+o0.z*.5+position.y*.6)*float(${wind})*max(0.,position.y);` : ''}`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 q0=vec4(position,1.);
          #ifdef USE_INSTANCING
          q0=instanceMatrix*q0;
          #endif
          vWP=q0.xyz;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uSee;\n' + GLSL + (bump ? BUMP : '') + (ground ? DRIFT : '') + 'uniform float uT;' + (healed === 1 ? 'varying vec3 vRest;uniform float uHg[14];vec3 healGlow;' + HEAL_GLSL : ''));
      if (bump) { // relieve tallado: grietas largas y grano, solo de cerca lo fino
        s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          {vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition),r1=cross(sy,normal),r2=cross(normal,sx);float dt=dot(sx,r1);
          normal=normalize(abs(dt)*normal-sign(dt)*(bG.x*r1+bG.y*r2)*float(${bump}));}`);
      }
      if (up) {
        s.fragmentShader = s.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          '#include <normal_fragment_maps>\nnormal=normalize(vNormal);'
        );
      }
      s.fragmentShader = s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>${SEE_FRAG}
          vec3 sp=vWP+(vec3(n3(vWP*.8),n3(vWP*.8+5.),n3(vWP*.8+11.))-.5)*2.6;
          float st=n3(sp*vec3(1.,2.2,1.4))*.6+n3(sp.zxy*vec3(4.6,1.7,3.1)+9.)*.4;
          diffuseColor.rgb*=mix(vec3(1.),mix(vec3(.74,.77,1.02),vec3(1.24,1.13,.88),smoothstep(.2,.8,st)),float(${grain}));
          ${bump ? `vec3 bp=${healed ? 'vRest' : 'vWP'};float bd=length(vViewPosition);
          // La pendiente se mide a 25 cm: a un píxel solo se veían los escalones de la textura, como una trama
          vec3 bx=dFdx(bp),by=dFdy(bp);float kx=max(1.,.25/max(length(bx),1e-5)),ky=max(1.,.25/max(length(by),1e-5)),bf=smoothstep(170.,50.,bd);
          float b1=1.-abs(n3(bp*vec3(.2,.085,.2)+2.)*2.-1.),b2=1.-abs(n3(bp*vec3(.52,.3,.52)+8.)*2.-1.),b3=n3(bp*1.5);
          b1=smoothstep(.72,1.,b1);b2=smoothstep(.7,1.,b2)*bf;
          float bH=-b1*1.5-b2*.55;vec2 bG=vec2((bump2(bp+bx*kx,bf)-bH)/kx,(bump2(bp+by*ky,bf)-bH)/ky);
          diffuseColor.rgb*=(1.-.5*b1)*(1.-.32*b2)*(.9+.2*b3);` : ''}
          ${ground ? GROUND_FRAG : ''}${healed === 1 ? HEAL_FRAG : ''}`)
        .replace('#include <opaque_fragment>', `
          ${bump ? 'outgoingLight+=diffuseColor.rgb*vec3(.19,.22,.33)*(.55+.45*dot(normal,normalize(vNormal)));' : ''}
          ${healed === 1 ? 'outgoingLight+=healGlow;' : ''}
          outgoingLight+=vec3(1.,.62,.34)*pow(1.-abs(dot(normalize(vNormal),normalize(vViewPosition))),3.5)*.3;
          #ifdef USE_FOG
          {float cs=smoothstep(.36,.62,n3(vec3(vFogW.xz*.0105+uT*vec2(.022,.012),2.5)));outgoingLight*=mix(vec3(.52,.56,.74),vec3(1.1,1.06,1.),cs);}
          #endif
          #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => ['p', wind || 0, up ? 1 : 0, grain, healed || 0, bump, ground ? 1 : 0].join();
    return m;
  }

  // ---------- Geometry helpers ----------
  function grid(nu, nv, fn, col) {
    const p = [], c = [], ix = [], a = V(0, 0, 0), k = new THREE.Color();
    for (let i = 0; i <= nu; i++) {
      for (let j = 0; j <= nv; j++) {
        fn(i / nu, j / nv, a);
        p.push(a.x, a.y, a.z);
        if (col) {
          k.set(col(i / nu, j / nv, a));
          c.push(k.r, k.g, k.b);
        }
        if (i < nu && j < nv) {
          const q = i * (nv + 1) + j;
          ix.push(q, q + nv + 1, q + 1, q + 1, q + nv + 1, q + nv + 2);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    g.setIndex(ix);
    g.computeVertexNormals();
    return g;
  }

  function lump(r, amt, detail = 4, sy = 1) {
    let g = new THREE.IcosahedronGeometry(r, detail);
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    g = mergeVertices(g);
    const p = g.attributes.position, o = rnd() * 50, f = 1.5 / r;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = 1 + (noise(x * f + o, y * f, z * f) - 0.5) * amt;
      p.setXYZ(i, x * k, y * k * sy, z * k);
    }
    g.computeVertexNormals();
    return g;
  }

  const at = (g, x, y, z) => g.translate(x, y, z);
  const add = (parent, geo, m, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  };

  // ---------- Shared painted palettes & materials ----------
  const TREE_PALETTES = {
    green: [0x7fa23a, 0xa9b83f, 0x5c8a3a],
    autumn: [0xe8743b, 0xf2a03d, 0xc94f3c],
    pink: [0xf08aa0, 0xffb9a8, 0xd76a94],
  };
  const GR = [0x6f9c34, 0x8fb63e, 0x557f35, 0xc2bf4a];
  const ISLAND_GRASS = {
    green: GR,
    autumn: [0x9a8934, 0xb89c3e, 0x766c32, 0xd4a846],
    pink: GR,
  };
  const ISLAND_FLOWERS = {
    green: [0xff7a5c, 0xffd35c, 0xfff0dc, 0xe98ac0],
    autumn: [0xe8653c, 0xffd35c, 0xfff0dc, 0xc9483b],
    pink: [0xf08aa0, 0xffb9a8, 0xfff0dc, 0xe98ac0],
  };

  const cloudMat = mat(0xffeee2, { grain: 0.35, emissive: 0x3b3558 });
  const leafMat = mat(0xffffff, { vertexColors: true, side: THREE.DoubleSide, up: true, wind: 0.02 });
  const bark = mat(0x6d3b34);
  const grassMat = mat(0xffffff, { side: THREE.DoubleSide, up: true, wind: 0.22 });
  const flowerMat = mat(0xffffff);
  const vcolMat = mat(0xffffff, { vertexColors: true, side: THREE.DoubleSide });
  const wall = mat(0xf0d2a8);
  const roof = mat(0x8f3b46);
  const glow = mat(0xffd27a, { emissive: 0xff9a3c, emissiveIntensity: 1.6 });
  const trim = mat(0x5a2f35);
  const brass = mat(0xe0a03c);
  const dark = mat(0x3b2430);
  const sailMat = mat(0xffffff, { vertexColors: true, side: THREE.DoubleSide });
  const skin = mat(0xffecd2);
  const eyeMat = mat(0x241820);
  const whaleBodyMat = mat(0xffffff, { vertexColors: true, side: THREE.DoubleSide, grain: 0.6 });
  const whaleFinMat = mat(0x35507f, { grain: 0.6 });
  const ropeMat = mat(0xc99a62, { grain: 0.6 });

  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.05, 0, 0, 0.05, 0, 0, -0.03, 0.26, 0.04, 0.03, 0.26, 0.04, 0, 0.55, 0.16,
  ], 3));
  blade.setAttribute('normal', new THREE.Float32BufferAttribute(Array(5).fill([0, 1, 0]).flat(), 3));
  blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);

  // ---------- Lights ----------
  function addLights(scene) {
    if (!scene.fog) scene.fog = new THREE.Fog(0xf0b088, 45, 190);
    const sun = new THREE.DirectionalLight(0xffc27c, 3.5);
    sun.position.set(-26, 24, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 90 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.05;
    sun.shadow.radius = 1;
    const hemi = new THREE.HemisphereLight(0xb3a6e8, 0x9a5a74, 1.6);
    scene.add(sun, sun.target, hemi);
    return { sun, hemi };
  }

  // ---------- Sky ----------
  function makeSky() {
    return new THREE.Mesh(
      new THREE.SphereGeometry(300, 40, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uT: time,
          uN: noiseTex,
          uS: { value: V(0.55, 0.3, -0.72).normalize() },
          uStorm: { value: 0 },
        },
        vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: GLSL.replace('varying vec3 vWP;', '') + `varying vec3 d;uniform float uT;uniform vec3 uS;uniform float uStorm;
          float fb(vec3 p){float v=0.,a=.52;for(int i=0;i<5;i++){v+=a*n3(p);p=p*2.05+3.1;a*=.5;}return v;}
          void main(){vec3 v=normalize(d);float h=v.y;float st=clamp(uStorm,0.,1.);
            float s=max(dot(v,uS),0.);
            vec3 c=mix(vec3(1.,.55,.26),vec3(.95,.42,.36),smoothstep(-.05,.1,h));
            c=mix(c,vec3(.34,.34,.66),smoothstep(.04,.34,h));c=mix(c,vec3(.05,.16,.46),smoothstep(.26,.85,h));
            // Tormenta: techo azul oscuro con una franja de luz en el horizonte que se abre hacia el sol
            float ho=exp(-max(h,0.)*7.);
            vec3 sc=mix(vec3(.13,.15,.32),vec3(.035,.045,.14),smoothstep(.05,.7,h));
            sc=mix(sc,mix(vec3(.46,.33,.46),vec3(1.05,.56,.28),pow(s,2.5)),ho);
            c=mix(c,sc,st);
            c+=(vec3(1.,.55,.2)*(pow(s,7.)*.45+pow(s,60.)*.7)+vec3(1.,.9,.6)*smoothstep(.9965,.998,s)*1.5)*(1.-st*.62);
            vec3 q=vec3(v.x*3.1+uT*.006,v.y*5.2,v.z*3.1);
            float w=fb(q),e=fb(q+uS*.22+vec3(0.,.16,0.));
            float cl=smoothstep(mix(.5,.36,st),mix(.62,.56,st),w+.17*smoothstep(.62,.06,abs(h-.17))-mix(.1,.02,st));
            float li=smoothstep(-.1,.16,w-e+.02);
            vec3 cc=mix(vec3(.34,.23,.46),vec3(1.,.62,.36),smoothstep(-.12,.13,w-e+.03));
            cc=mix(cc,vec3(1.,.86,.6),smoothstep(.06,.2,w-e));
            vec3 scc=mix(vec3(.075,.08,.19),mix(vec3(.33,.32,.52),vec3(1.1,.66,.38),pow(s,2.)*.9+ho*.25),li);
            cc=mix(cc,scc,st);
            c=mix(c,cc,cl*smoothstep(-.12,.03,h)*.92);
            gl_FragColor=vec4(c,1.);}`,
      })
    );
  }

  function makeCloud() {
    const parts = [];
    for (let i = 0; i < 7; i++) {
      const s = 1.5 + rnd() * 1.7 - Math.abs(i - 3) * 0.28;
      parts.push(at(lump(s, 0.5, 3, 0.78), (i - 3) * 1.55, s * 0.45, (rnd() - 0.5) * 1.8));
    }
    const m = new THREE.Mesh(mergeGeometries(parts), cloudMat);
    m.castShadow = false;
    m.receiveShadow = true;
    return m;
  }

  // ---------- Trees ----------
  function makeTree(palette = 'green', leaves = 1) { // leaves < 1: menos hojas y más grandes (bosque lejano)
    const hues = Array.isArray(palette) ? palette : (TREE_PALETTES[palette] || TREE_PALETTES.green);
    const g = new THREE.Group();
    const curve = new THREE.CatmullRomCurve3([V(0, -0.3, 0), V(0.2, 0.9, 0.05), V(-0.05, 2, 0.1)]);
    add(g, new THREE.TubeGeometry(curve, 10, 0.17, 9), bark);
    const parts = [], K = new THREE.Color();
    const crowns = [
      [0, 2.8, 0, 1.15],
      [0.9, 2.4, 0.3, 0.8],
      [-0.85, 2.5, 0.2, 0.85],
      [0.1, 2.5, -0.85, 0.8],
      [0.15, 3.6, 0.1, 0.75],
    ];
    for (const [i, [cx, cy, cz, r]] of crowns.entries()) {
      const pos = [], nor = [], col = [];
      const push = (p, n, k) => {
        pos.push(p.x, p.y, p.z);
        nor.push(n.x, n.y, n.z);
        col.push(k.r, k.g, k.b);
      };
      const core = lump(r * 0.88, 0.2, leaves < 1 ? 1 : 2).toNonIndexed();
      const cp = core.attributes.position, cn = core.attributes.normal;
      const p = V(0, 0, 0), n = V(0, 0, 0);
      for (let q = 0; q < cp.count; q++) {
        p.fromBufferAttribute(cp, q).add({ x: cx, y: cy, z: cz });
        n.fromBufferAttribute(cn, q);
        K.set(hues[i % hues.length]).multiplyScalar(0.45);
        push(p, n, K);
      }
      for (let l = 0, L = Math.round((small ? 130 : 260) * leaves * r * r); l < L; l++) {
        const yy = 1 - 2 * (l + 0.5) / L, a = l * 2.39996, q = Math.sqrt(1 - yy * yy);
        const nn = V(Math.cos(a) * q, yy, Math.sin(a) * q);
        const u = V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(nn).normalize();
        const v = V(0, 0, 0).crossVectors(nn, u).addScaledVector(nn, 0.7 * rnd()).normalize();
        const w = (0.11 + rnd() * 0.09) / Math.sqrt(leaves);
        const o = nn.clone().multiplyScalar(r * (0.86 + rnd() * 0.2)).add(V(cx, cy, cz));
        K.set(hues[Math.floor(rnd() * hues.length)]).multiplyScalar(
          (0.62 + 0.55 * sat((cy + nn.y * r - 1.6) / 2.6)) * (0.85 + rnd() * 0.4)
        );
        const N2 = nn.clone().multiplyScalar(0.8).add(V(-0.1, 0.35, 0));
        for (const [a1, b1] of [[0, -1], [0.6, 0], [0, 1.4], [0, -1], [0, 1.4], [-0.6, 0]]) {
          push(o.clone().addScaledVector(u, a1 * w).addScaledVector(v, b1 * w), N2, K);
        }
      }
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      bg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      bg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      parts.push(bg);
    }
    add(g, mergeGeometries(parts), leafMat);
    return g;
  }

  // ---------- Pincel (Kuwahara) + resplandor, rayos de sol y etalonaje ----------
  function createPainter(renderer) {
    const opt = { type: THREE.HalfFloatType, depthBuffer: false };
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: small ? 0 : 4 });
    const g1 = new THREE.WebGLRenderTarget(4, 4, opt), g2 = new THREE.WebGLRenderTarget(4, 4, opt);
    const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const px = new THREE.Vector2(1 / 4, 1 / 4), gp = new THREE.Vector2(1 / 4, 1 / 4);
    const sunP = new THREE.Vector3(0.5, 0.5, 0); // posición del sol en pantalla y fuerza de los rayos
    const pass = (uniforms, frag) => {
      const sc = new THREE.Scene(), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms,
        vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 u;uniform sampler2D t;uniform vec2 px;' + frag }));
      q.frustumCulled = false; sc.add(q);
      return (to) => { renderer.setRenderTarget(to); renderer.render(sc, postCam); };
    };
    // 1/4 de resolución: extrae lo luminoso y lo estira desde el sol
    const bright = pass({ t: { value: target.texture }, px: { value: px }, s: { value: sunP } }, `uniform vec3 s;
      vec3 g(vec2 p){vec3 c=min(textureLod(t,p,0.).rgb,vec3(3.));float l=max(c.r,max(c.g,c.b));return c*smoothstep(.75,1.5,l);}
      void main(){vec3 c=(g(u+px*vec2(-1.,-1.))+g(u+px*vec2(1.,-1.))+g(u+px*vec2(-1.,1.))+g(u+px))*.25;
        if(s.z>.01){vec2 d=(s.xy-u)*.075;vec3 r=vec3(0.);float j=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
          for(int i=0;i<12;i++)r+=g(u+d*(float(i)+j))*(1.-float(i)/12.);c+=r*vec3(1.,.74,.45)*s.z*.16;}
        gl_FragColor=vec4(c,1.);}`);
    const blur = (src, x, y) => pass({ t: { value: src.texture }, px: { value: gp } }, `
      void main(){vec3 c=vec3(0.);float w=0.;for(int i=-5;i<=5;i++){float k=exp(-float(i*i)*.09);c+=k*texture2D(t,u+px*vec2(${x}.,${y}.)*float(i)*1.6).rgb;w+=k;}gl_FragColor=vec4(c/w,1.);}`);
    const bx = blur(g1, 1, 0), by = blur(g2, 0, 1);
    const final = pass({ t: { value: target.texture }, px: { value: px }, b: { value: g1.texture } }, `uniform sampler2D b;
      void main(){vec3 best=vec3(0.);float mv=1e9;
        for(int k=0;k<4;k++){vec2 s=vec2(k==0||k==2?-1.:1.,k<2?-1.:1.);vec3 m=vec3(0.),q=vec3(0.);
          for(int i=0;i<2;i++)for(int j=0;j<2;j++){vec3 c=min(textureLod(t,u+(vec2(float(i),float(j))*2.+.5)*s*px,0.).rgb,vec3(4.));m+=c;q+=c*c;} // cada lectura ya promedia 2x2: misma mancha con 16 lecturas en vez de 64
          m*=.25;q=abs(q*.25-m*m);float v=q.r+q.g+q.b;if(v<mv){mv=v;best=m;}}
        vec3 c=mix(best,texture2D(t,u).rgb,.12)+texture2D(b,u).rgb*.75;
        float l=dot(c,vec3(.3,.6,.1));c=mix(vec3(l),c,1.1);
        c*=mix(vec3(.80,.88,1.16),vec3(1.07,1.02,.93),smoothstep(.02,.55,l)); // sombras frías, luces cálidas
        c=mix(c,c*c*(3.-2.*min(c,vec3(1.))),.28*step(l,1.));
        vec2 d=u-.5;c*=1.-dot(d,d)*.42;
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`);

    function setSize(w, h, dpr = 1, brush = 1) {
      const pw = Math.max(1, Math.round(w * dpr)), ph = Math.max(1, Math.round(h * dpr));
      target.setSize(pw, ph);
      px.set(brush / Math.max(1, w), brush / Math.max(1, h));
      const a = Math.max(1, w >> 2), b = Math.max(1, h >> 2);
      g1.setSize(a, b); g2.setSize(a, b); gp.set(1 / a, 1 / b);
    }
    const sv = V(0, 0, 0);
    function draw(camera, rays = 0) {
      sv.set(0.576, 0.314, -0.754).multiplyScalar(500).add(camera.position).project(camera);
      const on = sv.z < 1 ? sat(1.5 - Math.max(Math.abs(sv.x), Math.abs(sv.y))) : 0;
      sunP.set(sv.x * 0.5 + 0.5, sv.y * 0.5 + 0.5, on * rays);
      bright(g1); bx(g2); by(g1); final(null);
    }
    return { target, setSize, draw };
  }

  // ---------- Painted UI ----------
  function cv(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return [c, c.getContext('2d')];
  }

  function tex(c) {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  const css = (c) => (typeof c === 'number'
    ? '#' + c.toString(16).padStart(6, '0')
    : (c && c.isColor ? '#' + c.getHexString() : String(c ?? '#d9553f')));

  function strokes(x, w, h, n, colors, len) {
    x.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      x.globalAlpha = 0.05 + rnd() * 0.13;
      x.strokeStyle = colors[Math.floor(rnd() * colors.length)];
      x.lineWidth = 3 + rnd() * 15;
      const a = rnd() * w, b = rnd() * h;
      x.beginPath();
      x.moveTo(a, b);
      x.quadraticCurveTo(a + len * 0.5, b - 6 + rnd() * 12, a + len * (0.6 + rnd()), b + rnd() * 14 - 7);
      x.stroke();
    }
    x.globalAlpha = 1;
  }

  return { WATER, DRIFT, SUN, time, see, mat, grid, lump, noise, setSeed, rnd, heal, noiseTex, GLSL, addLights, makeSky, makeCloud, makeTree, createPainter, cv, tex, strokes, add, blade, grassMat, flowerMat, leafMat, bark, V };
};
