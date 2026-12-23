// Idioma: el texto en español es la clave; inglés para cualquier otro idioma. ?lang=en|es lo fuerza.
(() => {
  const EN = {
    'Flechas o ratón': 'Arrows or mouse', 'mirar': 'look', 'moverse y trepar': 'move and climb',
    'E o clic (mantener)': 'E or click (hold)',
    'Espacio': 'Space', 'saltar': 'jump', 'gancho · en el titán, agarrarse': 'hook · on the titan, hold on', 'Soltar E o clic': 'Release E or click', 'Soltar Gancho': 'Release Hook', 'salir volando': 'fly off',
    'pausa': 'pause', 'Pulgar izquierdo': 'Left thumb', 'moverse': 'move',
    'Arrastrar a la derecha': 'Drag on the right', 'Gancho (mantener)': 'Hook (hold)', 
    'Salto': 'Jump',
    'Camina hacia el titán': 'Walk towards the titan', 'Mira a tu alrededor': 'Look around', 'Arrastra a la derecha': 'Drag on the right', 'Salta': 'Jump', 'Botón Salto': 'Jump button',
    'Mira a una roca y cuélgate': 'Face a rock and swing from it', 'Mantén E o clic': 'Hold E or click', 'Mantén Gancho': 'Hold Hook',
    'Balancéate y suelta al subir': 'Swing, then let go on the way up', 'Suelta E o clic': 'Release E or click', 'Suelta Gancho': 'Release Hook', '¡Ahora, suelta!': 'Now, let go!',
    'Otra vez: cuélgate y suelta al subir': 'Again: swing and let go on the way up', 'Mantén y suelta': 'Hold and release', 'de': 'of',
    'Lánzate contra un nudo morado': 'Fling yourself at a purple knot', 'Cuélgate cerca y suelta hacia él': 'Swing close and let go towards it',
    'Engánchate a su costado: la cuerda te sube': 'Hook its side: the rope pulls you up', 'Arranca el nudo': 'Tear out the knot',
    'Baja por su costado y lánzate al corazón': 'Slide down its side and dive at the heart',
    'Despierta al gigante': 'Wake the giant', 'El titán ha despertado': 'The titan has awakened',
    'Lo has salvado en ': 'You saved it in ', 'El titán ha despertado. Lo has salvado en ': 'The titan has awakened. You saved it in ',
    'Otro gigante espera tras las montañas.': 'Another giant waits beyond the mountains.',
    'Controles': 'Controls', 'Sonido: no': 'Sound: off', 'Sonido: sí': 'Sound: on', 'Empezar': 'Play', 'Volver': 'Back',
    'Altar': 'Shrine', 'Cuerda': 'Rope', 'Velocidad': 'Speed', 'más alcance y recogida': 'longer reach, faster reel',
    'más alto y lanzamiento más largo': 'higher jumps, longer leaps', 'corres y trepas más rápido': 'run and climb faster',
    'flor': 'bloom', 'flores': 'blooms', 'al máximo': 'maxed out', 'puesto': 'wearing', 'pulsa para ponértelo': 'press to wear',
    'Mejor tiempo': 'Best time', 'Salva al titán para ganar flores': 'Save the titan to earn blooms', 'Te faltan flores': 'Not enough blooms',
    'Aspecto anterior': 'Previous look', 'Aspecto siguiente': 'Next look', 'Aspecto nuevo': 'New look', 'Siguiente reto': 'Next challenge',
    'Caminante': 'Wanderer', 'Brote': 'Sprout', 'Ascua': 'Ember', 'Tormenta': 'Storm', 'Pluma': 'Feather', 'Raíz': 'Root', 'Primavera': 'Spring',
    'Salva al titán': 'Save the titan', 'Sálvalo en menos de 6 minutos': 'Save it in under 6 minutes', 'Sálvalo en menos de 4 minutos': 'Save it in under 4 minutes',
    'Sálvalo sin que te devuelva al suelo': 'Save it without being knocked out', 'Sálvalo con dos golpes o menos': 'Save it taking two hits or fewer', 'Salva al titán cinco veces': 'Save the titan five times',
    'Pausa': 'Paused', 'Seguir': 'Resume', 'Empezar de nuevo': 'Restart', 'Salir a la portada': 'Main menu',
    'Jugar otra vez': 'Play again', 'Portada': 'Main menu',
    '¡Salta la ola!': 'Jump the wave!', 'Más rápido': 'Faster!', '¡Aléjate!': 'Get away!',
    'El titán te devuelve al suelo': 'The titan throws you back down', '¡Gancho a los cuernos!': 'Hook onto the horns!', '¡Agárrate!': 'Hold on!',
    'Rompe los nudos de sus patas': 'Break the knots on its legs', 'Sube al lomo y limpia su espalda': 'Climb up and clear its back',
    'Corre hasta su cabeza': 'Run to its head', 'Cae y golpea su corazón': 'Drop down and strike its heart', 'Te lleva con él': 'It carries you along',
    'Titán': 'Titan', 'Coloso': 'Colossus', 'Ballena': 'Whale', 'Siguiente titán': 'Next titan', 'La ballena está despertando…': 'The whale is waking…',
    'Una ballena vuela sobre las nubes.': 'A whale flies above the clouds.', 'El coloso camina en el valle.': 'The colossus walks the valley.',
    'Rompe los nudos de sus aletas': 'Break the knots on its fins', 'Entra en su boca y golpea su corazón': 'Fly into its mouth and strike its heart',
    '¡Coletazo! Cuélgate': 'Tail blast! Swing from something', 'Las nubes te devuelven arriba': 'The clouds bounce you back up', 'La ballena te lanza a una isla': 'The whale throws you onto an island',
    'Entra en su boca': 'Get into its mouth', 'Colócate en el aire, delante': 'Be in the air in front of it', 'Engánchate a ella: la cuerda te sube': 'Hook onto it: the rope pulls you up',
    'Marea': 'Tide', 'Nube': 'Cloud', 'Salva a la ballena': 'Save the whale', 'Salva a la ballena cayendo a las nubes ocho veces o menos': 'Save the whale falling into the clouds eight times or fewer',
    'El titán está despertando…': 'The titan is waking…',
    'No se puede abrir el juego. Hace falta conexión a internet y un navegador con WebGL 2.': 'The game could not start. It needs an internet connection and a browser with WebGL 2.',
  };
  const es = (new URLSearchParams(location.search).get('lang') || navigator.language || 'en').toLowerCase().startsWith('es');
  document.documentElement.lang = es ? 'es' : 'en';
  globalThis.L = (s) => (es ? s : EN[s] ?? s);
  globalThis.LANG_EN = EN;
})();
