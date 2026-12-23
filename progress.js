// Progreso entre partidas: aspectos que se ganan con retos y mejoras que se compran con flores. Se guarda en el navegador.
(() => {
  const KEY = 'titanwake_progress', COST = [1, 2, 3], PER_RESCUE = 2;
  const UPS = [
    { id: 'rope', name: 'Cuerda', what: 'más alcance y recogida' },
    { id: 'jump', name: 'Salto', what: 'más alto y lanzamiento más largo' },
    { id: 'speed', name: 'Velocidad', what: 'corres y trepas más rápido' },
  ];
  // Cada aspecto cambia capa, capucha, bufanda, herrajes, cuerda y estela
  const SKINS = [
    { id: 'teal', name: 'Caminante', how: '', c: [0x2a7f86, 0x17505e, 0xe8503a, 0xe8a93c, 0xc99a62, 0xffe2cd] },
    { id: 'sprout', name: 'Brote', how: 'Salva al titán', ok: () => true, c: [0x6f9c3a, 0x3d6430, 0xf08aa0, 0xffd35c, 0x7fa23a, 0xb9e06a] },
    { id: 'ember', name: 'Ascua', how: 'Sálvalo en menos de 6 minutos', ok: (r) => r.time < 360, c: [0xb8402c, 0x5a1f2a, 0xffa52e, 0x3b2430, 0xff8a3c, 0xff9a3c] },
    { id: 'storm', name: 'Tormenta', how: 'Sálvalo en menos de 4 minutos', ok: (r) => r.time < 240, c: [0x3a3f8f, 0x1e2154, 0xffe05c, 0xbfd4ff, 0x9fc0ff, 0x9fd0ff] },
    { id: 'feather', name: 'Pluma', how: 'Sálvalo sin que te devuelva al suelo', ok: (r) => r.falls === 0, c: [0xf0e6da, 0xa9b4cf, 0x6cb7d8, 0xd8b06a, 0xf5ead8, 0xffffff] },
    { id: 'root', name: 'Raíz', how: 'Sálvalo con dos golpes o menos', ok: (r) => r.hits <= 2, c: [0x3a3342, 0x1f1a28, 0xd15cff, 0xe0c070, 0x8a5fb0, 0xd98aff] },
    { id: 'tide', name: 'Marea', how: 'Salva a la ballena', ok: (r) => !!r.whale, c: [0x24617f, 0x16364f, 0xf3dfbe, 0xe8836a, 0x7fc0b4, 0x8fe0e8] },
    { id: 'cloud', name: 'Nube', how: 'Salva a la ballena cayendo a las nubes ocho veces o menos', ok: (r) => !!r.whale && r.clouds <= 8, c: [0xe9e2f6, 0xa79cc8, 0xffc46b, 0xf6d38a, 0xffffff, 0xf4ecff] },
    { id: 'bloom', name: 'Primavera', how: 'Salva al titán cinco veces', ok: (r, s) => s.runs >= 5, c: [0xf08aa0, 0xb8527a, 0xfff0dc, 0x7fb04a, 0xffb9a8, 0xffc0d8] },
  ];

  function createProgress(tune, rules, store) {
    const fresh = () => ({ runs: 0, best: 0, bestSky: 0, flowers: 0, skins: ['teal'], skin: 'teal', up: { rope: 0, jump: 0, speed: 0 } });
    const S = fresh(), T0 = { ...tune }, R0 = { ...rules };
    try { // lo guardado puede venir roto o de otra versión: solo se acepta lo que encaja
      const d = JSON.parse(store.getItem(KEY)) || {}, int = (x, max) => (Number.isInteger(x) && x >= 0 ? Math.min(x, max) : 0);
      S.runs = int(d.runs, 9999); S.flowers = int(d.flowers, 999); for (const k of ['best', 'bestSky']) S[k] = d[k] > 0 && Number.isFinite(d[k]) ? d[k] : 0;
      for (const k of SKINS) if (k.id !== 'teal' && Array.isArray(d.skins) && d.skins.includes(k.id)) S.skins.push(k.id);
      if (S.skins.includes(d.skin)) S.skin = d.skin;
      for (const u of UPS) S.up[u.id] = int(d.up?.[u.id], COST.length);
    } catch (_) { /* sin nada guardado o sin permiso: se empieza de cero */ }
    const save = () => { try { store.setItem(KEY, JSON.stringify(S)); } catch (_) { /* navegación privada */ } };
    const level = () => UPS.reduce((a, u) => a + S.up[u.id], 0);

    // Las mejoras te hacen más ágil; el titán lo nota y ataca más a menudo. El margen para esquivar (los avisos) no cambia.
    function apply() {
      const { rope, jump, speed } = S.up, fury = level() / (UPS.length * COST.length);
      tune.range = T0.range * (1 + 0.1 * rope); tune.reel = T0.reel * (1 + 0.14 * rope);
      tune.jump = T0.jump * (1 + 0.07 * jump); tune.launch = T0.launch * (1 + 0.08 * jump); tune.launchUp = T0.launchUp * (1 + 0.05 * jump);
      tune.run = T0.run * (1 + 0.08 * speed); tune.climb = T0.climb * (1 + 0.12 * speed); tune.accel = T0.accel * (1 + 0.08 * speed);
      for (const k of ['stompEvery', 'waveEvery', 'shakeEvery', 'gustEvery']) rules[k] = R0[k] * (1 - 0.2 * fury);
      rules.waveSpeed = R0.waveSpeed * (1 + 0.1 * fury);
    }
    const P = {
      S, UPS, SKINS, level, apply,
      best: () => S[globalThis.WORLD?.sky ? 'bestSky' : 'best'],
      skin: () => SKINS.find((k) => k.id === S.skin),
      cost: (id) => COST[S.up[id]] ?? 0, // 0 = al máximo
      buy(id) { const c = P.cost(id); if (!c || S.flowers < c) return false; S.flowers -= c; S.up[id]++; apply(); save(); return true; },
      wear(id) { if (!S.skins.includes(id)) return false; S.skin = id; save(); return true; },
      // Al salvar al titán: flores, mejor tiempo y aspectos nuevos (cada uno trae una flor más)
      rescue(run) {
        S.runs++; const b = run.whale ? 'bestSky' : 'best', record = !S[b] || run.time < S[b]; if (record) S[b] = run.time;
        const won = SKINS.filter((k) => k.ok && !S.skins.includes(k.id) && k.ok(run, S));
        S.skins.push(...won.map((k) => k.id));
        const flowers = PER_RESCUE + won.length; S.flowers += flowers; save();
        return { flowers, won, record, next: SKINS.find((k) => !S.skins.includes(k.id)) };
      },
    };
    apply();
    return P;
  }
  globalThis.createProgress = createProgress;
  if (typeof module !== 'undefined') module.exports = { createProgress, SKINS, UPS };
})();
