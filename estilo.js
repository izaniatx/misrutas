/* =========================================================
   ESTILO DEL MAPA: personalízalo aquí
   Cambia cualquier color (formato #rrggbb) y recarga la app.
   Puedes añadir un estilo nuevo copiando uno de los de abajo
   con otro nombre: aparecerá solo en el menú de capas.
   ========================================================= */
/* Zona del mapa: ahora se puede ver el mundo entero (limites: null).
   Para no dejar salir de la comarca, cambia la línea de limites por:
     limites: [[-2.20, 43.17], [-1.66, 43.42]],
   ([oeste, sur] y [este, norte]: de Usurbil/Andoain a Hendaia/Irun)
   y pon zoomMinimo: 10.5 */
window.ZONA = {
  limites: null,
  zoomMinimo: 0
};

window.ESTILOS = {
  noche: {
    n: 'Noche 3D', d: 'Oscuro, con edificios en 3D',
    tierra: '#15221d',      // fondo / suelo
    bosque: '#192c22',
    parque: '#1c3428',
    agua: '#2b6cb0',        // mar, ría, embalses
    rio: '#2b6cb0',
    borde: '#0f1814',       // borde de las calles
    camino: '#5f6e69',      // sendas y pistas
    calle: '#3f4c48',
    principal: '#68747a',
    autopista: '#8a959b',
    bidegorri: '#2ec4b6',   // carriles bici
    tren: '#8b6b5a',
    edificio: '#aeb4ba',    // edificios bajos
    edificioAlto: '#e8ebee',// edificios altos
    texto: '#e4ebe7',
    halo: '#15221d',
    sombra: 0.45,           // intensidad del sombreado del relieve (0-1)
    luz: 'rgba(255,255,255,0.08)'
  },
  dia: {
    n: 'Día 3D', d: 'Claro y limpio, con edificios en 3D',
    tierra: '#f1eee6',
    bosque: '#c6ddb4',
    parque: '#d4e9cb',
    agua: '#7db4e6',
    rio: '#7db4e6',
    borde: '#d6cfc1',
    camino: '#a8987f',
    calle: '#ffffff',
    principal: '#ffe6a0',
    autopista: '#f5ad62',
    bidegorri: '#0f9f8f',
    tren: '#9b8b80',
    edificio: '#ddd7cb',
    edificioAlto: '#bfb6a6',
    texto: '#283039',
    halo: '#ffffff',
    sombra: 0.3,
    luz: 'rgba(255,255,255,0.35)'
  }
};

/* Capas del mapa vectorial (datos de OpenStreetMap a través de OpenFreeMap).
   P es la paleta de arriba. */
window.capasVector = function (P) {
  const W = (a, b) => ['interpolate', ['exponential', 1.6], ['zoom'], 10, a, 18, b];
  const cls = (...c) => ['match', ['get', 'class'], c, true, false];
  const tr = { source: 'omt', 'source-layer': 'transportation', layout: { 'line-cap': 'round', 'line-join': 'round' } };
  const font = ['Noto Sans Regular'], bold = ['Noto Sans Bold'];
  const txt = { 'text-color': P.texto, 'text-halo-color': P.halo, 'text-halo-width': 1.5 };
  return [
    { id: 'fondo', type: 'background', paint: { 'background-color': P.tierra } },
    { id: 'bosque', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls('wood', 'forest'), paint: { 'fill-color': P.bosque } },
    { id: 'hierba', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls('grass', 'farmland', 'scrub', 'wetland'), paint: { 'fill-color': P.parque, 'fill-opacity': 0.55 } },
    { id: 'parque', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': P.parque } },
    { id: 'agua', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': P.agua } },
    { id: 'rio', type: 'line', source: 'omt', 'source-layer': 'waterway', paint: { 'line-color': P.rio, 'line-width': W(0.6, 5) } },
    { id: 'calle-borde', type: 'line', ...tr, filter: cls('minor', 'service', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'), minzoom: 13,
      paint: { 'line-color': P.borde, 'line-width': W(1.5, 18) } },
    { id: 'senda', type: 'line', ...tr, minzoom: 12, filter: ['all', cls('path', 'track'), ['!=', ['get', 'subclass'], 'cycleway']],
      paint: { 'line-color': P.camino, 'line-width': W(0.6, 2.5), 'line-dasharray': [2, 1.5] } },
    { id: 'calle', type: 'line', ...tr, filter: cls('minor', 'service'), paint: { 'line-color': P.calle, 'line-width': W(0.4, 12) } },
    { id: 'principal', type: 'line', ...tr, filter: cls('tertiary', 'secondary', 'primary', 'trunk'), paint: { 'line-color': P.principal, 'line-width': W(1, 15) } },
    { id: 'autopista', type: 'line', ...tr, filter: cls('motorway'), paint: { 'line-color': P.autopista, 'line-width': W(1.3, 17) } },
    { id: 'bidegorri', type: 'line', ...tr, minzoom: 11, filter: ['==', ['get', 'subclass'], 'cycleway'], paint: { 'line-color': P.bidegorri, 'line-width': W(1, 4.5) } },
    { id: 'tren', type: 'line', ...tr, filter: cls('rail', 'transit'), paint: { 'line-color': P.tren, 'line-width': W(0.8, 3) } },
    { id: 'edificios', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 13, filter: ['!', ['has', 'hide_3d']],
      paint: {
        'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 0], 0, P.edificio, 40, P.edificioAlto],
        'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.5, ['coalesce', ['get', 'render_height'], 6]],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.92,
        'fill-extrusion-vertical-gradient': true
      } },
    { id: 'txt-calles', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 14,
      layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': font, 'text-size': 11 }, paint: txt },
    { id: 'txt-agua', type: 'symbol', source: 'omt', 'source-layer': 'water_name', minzoom: 11,
      layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Italic'], 'text-size': 12 }, paint: txt },
    { id: 'txt-cimas', type: 'symbol', source: 'omt', 'source-layer': 'mountain_peak', minzoom: 11,
      layout: { 'text-field': ['case', ['has', 'ele'], ['concat', '▲ ', ['get', 'name'], '\n', ['to-string', ['get', 'ele']], ' m'], ['concat', '▲ ', ['get', 'name']]],
        'text-font': font, 'text-size': 11, 'text-anchor': 'top' }, paint: txt },
    { id: 'txt-lugares', type: 'symbol', source: 'omt', 'source-layer': 'place',
      filter: cls('city', 'town', 'village', 'suburb', 'quarter', 'neighbourhood', 'hamlet'),
      layout: { 'text-field': ['get', 'name'], 'text-font': bold,
        'text-size': ['match', ['get', 'class'], 'city', 18, 'town', 16, ['village', 'suburb'], 13, 11] }, paint: txt }
  ];
};
