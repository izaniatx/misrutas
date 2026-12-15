'use strict';
/* Mis Rutas — PWA para guardar rutas de bici, correr y monte.
   Todo se guarda en el propio dispositivo (IndexedDB). */
(() => {
const $ = s => document.querySelector(s);
const HOME = [43.3125, -1.8996]; // Errenteria

const TYPES = {
  bici:   { n: 'Bici',          c: '#ff5a1f' },
  correr: { n: 'Correr',        c: '#d6246e' },
  monte:  { n: 'Monte / andar', c: '#2a9d4b' },
  otro:   { n: 'Otro',          c: '#1f6feb' }
};

/* ---------- preferencias ---------- */
const prefs = (() => {
  let p = {};
  try { p = JSON.parse(localStorage.getItem('prefs') || '{}'); } catch (e) {}
  if (p.v !== 2) p = { lastType: p.lastType };
  return Object.assign({ v: 2, base: 'noche', pal: 'noche', td: true, bld: true, hill: true, ov: [], showAll: true, lastType: 'bici', view: null,
    showTypes: ['bici', 'correr', 'monte', 'otro'], typeColors: {}, statPer: 'mes', statMet: 'dist' }, p);
})();
const TYPE_DEF = {};
for (const k in TYPES) { TYPE_DEF[k] = TYPES[k].c; if (prefs.typeColors[k]) TYPES[k].c = prefs.typeColors[k]; }
const rc = r => r.color || TYPES[r.type].c;   // color de una ruta
function savePrefs() { try { localStorage.setItem('prefs', JSON.stringify(prefs)); } catch (e) {} }

/* ---------- base de datos ---------- */
const DB = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('misrutas', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('routes', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('routes', mode);
      const req = fn(t.objectStore('routes'));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  };
  return {
    all: () => tx('readonly', s => s.getAll()),
    put: o => tx('readwrite', s => s.put(o)),
    del: id => tx('readwrite', s => s.delete(id))
  };
})();
const strip = r => ({ id: r.id, name: r.name, type: r.type, color: r.color || null, points: r.points, source: r.source, created: r.created });
/* dirty: cambio pendiente de subir a la nube */
const store = async r => { await DB.put({ ...strip(r), dirty: true }); kick(); };

/* ---------- utilidades ---------- */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n, d = 0) => n.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtDist = m => m < 1000 ? `${Math.round(m)} m` : `${nf(m / 1000, 2)} km`;
function fmtDur(s) {
  if (s == null) return '—';
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}
const fmtPace = mps => mps > 0.3 ? `${fmtDur(1000 / mps)} /km` : '—';
const fmtSpeed = mps => mps > 0 ? `${nf(mps * 3.6, 1)} km/h` : '—';
const fmtDate = (t, long) => new Date(t).toLocaleDateString('es-ES', long
  ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }
  : { day: 'numeric', month: 'short', year: 'numeric' });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function hav(a, b) {
  const R = 6371008.8, k = Math.PI / 180;
  const dLat = (b[0] - a[0]) * k, dLon = (b[1] - a[1]) * k;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * k) * Math.cos(b[0] * k) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/* puntos: [lat, lon, altitud|null, tiempo ms|null] */
function stats(pts) {
  let dist = 0, up = 0, down = 0, maxE = -Infinity, minE = Infinity, ref = null, mov = 0, hasT = false;
  const cum = [0];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i) {
      const d = hav(pts[i - 1], p);
      dist += d; cum.push(dist);
      const t0 = pts[i - 1][3], t1 = p[3];
      if (t0 && t1) {
        hasT = true;
        const dt = (t1 - t0) / 1000;
        if (dt > 0 && dt <= 60 && d / dt > 0.4) mov += dt;
      }
    }
    const e = p[2];
    if (e != null) {
      if (e > maxE) maxE = e;
      if (e < minE) minE = e;
      // umbral de 4 m para no sumar el ruido del GPS
      if (ref == null) ref = e;
      else if (e - ref >= 4) { up += e - ref; ref = e; }
      else if (ref - e >= 4) { down += ref - e; ref = e; }
    }
  }
  const t0 = (pts.find(p => p[3]) || [])[3], t1 = ([...pts].reverse().find(p => p[3]) || [])[3];
  return {
    dist, up, down, cum,
    maxE: isFinite(maxE) ? maxE : null, minE: isFinite(minE) ? minE : null,
    dur: t0 && t1 && t1 > t0 ? (t1 - t0) / 1000 : null,
    mov: hasT && mov > 0 ? mov : null
  };
}

/* ---------- avisos y diálogos ---------- */
let toastT;
function toast(msg, ms = 2800) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), ms);
}

/* ask({title, body, fields:[{id,label,value,options}], buttons:[{v,t,cls}]}) -> {_a, ...valores} | null */
function ask(o) {
  return new Promise(res => {
    const d = $('#dlg');
    const btns = o.buttons || [{ v: 'ok', t: o.ok || 'Aceptar', cls: o.danger ? 'red' : 'acc' }, { v: 'no', t: o.cancel || 'Cancelar' }];
    d.innerHTML = `<form method="dialog"><h3>${esc(o.title)}</h3>${o.body ? `<p>${esc(o.body)}</p>` : ''}${
      (o.fields || []).map(f => `<label>${esc(f.label)}${f.options
        ? `<select name="${f.id}">${f.options.map(([v, n]) => `<option value="${esc(v)}"${v === f.value ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`
        : `<input name="${f.id}" type="${f.type || 'text'}" value="${esc(f.value || '')}" autocomplete="${f.ac || 'off'}" autocapitalize="off" enterkeyhint="done">`}</label>`).join('')
    }<div class="dbtns">${btns.map(b => `<button class="btn ${b.cls || ''}" value="${b.v}">${esc(b.t)}</button>`).join('')}</div></form>`;
    const form = d.querySelector('form');
    d.returnValue = '';
    d.onclose = () => {
      const a = d.returnValue;
      if (!a || a === 'no') return res(null);
      const v = { _a: a };
      new FormData(form).forEach((x, k) => { v[k] = x; });
      res(v);
    };
    d.showModal();
  });
}
const typeOptions = () => Object.entries(TYPES).map(([k, v]) => [k, v.n]);

/* ---------- mapa (MapLibre: vectorial y 3D) ---------- */
const OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const RASTERS = {
  osm: { n: 'Callejero clásico', d: 'El mapa de OpenStreetMap de siempre', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], max: 19, attr: OSM },
  cyclosm: { n: 'Bici (CyclOSM)', d: 'Carriles bici, pistas y tipo de firme', tiles: ['a', 'b', 'c'].map(s => `https://${s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png`), max: 20, attr: 'CyclOSM | ' + OSM },
  topo: { n: 'Topográfico', d: 'Curvas de nivel, ideal para monte', tiles: ['a', 'b', 'c'].map(s => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`), max: 17, attr: 'OpenTopoMap (CC-BY-SA) | ' + OSM },
  orto: { n: 'Ortofoto (IGN)', d: 'Foto aérea de alta resolución', tiles: ['https://www.ign.es/wmts/pnoa-ma?request=GetTile&service=WMTS&VERSION=1.0.0&Layer=OI.OrthoimageCoverage&Style=default&Format=image/jpeg&TileMatrixSet=GoogleMapsCompatible&TileMatrix={z}&TileRow={y}&TileCol={x}'], max: 20, attr: 'PNOA © IGN' }
};
const OVERLAYS = {
  bike: { n: 'Rutas ciclistas señalizadas', tiles: ['https://tile.waymarkedtrails.org/cycling/{z}/{x}/{y}.png'] },
  hike: { n: 'Senderos GR / PR', tiles: ['https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png'] }
};
const TERRAIN = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const lastVec = () => ESTILOS[prefs.base] ? prefs.base : (ESTILOS[prefs.pal] ? prefs.pal : 'noche');
const VEC_IDS = capasVector(ESTILOS.noche).map(l => l.id);
const ll = p => [p[1], p[0]];
const fc = f => ({ type: 'FeatureCollection', features: f || [] });
const ptF = (p, props) => ({ type: 'Feature', properties: props || {}, geometry: { type: 'Point', coordinates: ll(p) } });
const lineF = (pts, props) => ({ type: 'Feature', properties: props || {}, geometry: { type: 'LineString', coordinates: pts.map(ll) } });

function buildStyle() {
  const P = ESTILOS[lastVec()];
  const sources = {
    omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> · <a href="https://www.openmaptiles.org/">OpenMapTiles</a> · ' + OSM },
    dem: { type: 'raster-dem', tiles: [TERRAIN], tileSize: 256, encoding: 'terrarium', maxzoom: 15, attribution: 'Relieve: Terrain Tiles (AWS)' },
    demh: { type: 'raster-dem', tiles: [TERRAIN], tileSize: 256, encoding: 'terrarium', maxzoom: 15 }
  };
  for (const [k, r] of Object.entries(RASTERS)) sources['r-' + k] = { type: 'raster', tiles: r.tiles, tileSize: 256, maxzoom: r.max, attribution: r.attr };
  for (const [k, o] of Object.entries(OVERLAYS)) sources['o-' + k] = { type: 'raster', tiles: o.tiles, tileSize: 256, maxzoom: 18, attribution: '<a href="https://waymarkedtrails.org">Waymarked Trails</a>' };
  const layers = capasVector(P);
  const after = id => layers.findIndex(l => l.id === id) + 1;
  layers.splice(after('fondo'), 0, ...Object.keys(RASTERS).map(k => ({ id: 'r-' + k, type: 'raster', source: 'r-' + k, layout: { visibility: 'none' } })));
  layers.splice(after('rio'), 0, { id: 'relieve', type: 'hillshade', source: 'demh', layout: { visibility: 'none' },
    paint: { 'hillshade-exaggeration': P.sombra, 'hillshade-shadow-color': '#000000', 'hillshade-highlight-color': P.luz } });
  layers.splice(after('edificios'), 0, ...Object.keys(OVERLAYS).map(k => ({ id: 'o-' + k, type: 'raster', source: 'o-' + k, layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.85 } })));
  return { version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources, layers };
}

const v0 = prefs.view;
const map = new maplibregl.Map({
  container: 'map', style: buildStyle(),
  center: v0 ? [v0[1], v0[0]] : ll(HOME), zoom: v0 ? v0[2] : 13.5,
  pitch: prefs.td ? (v0 && v0[3] != null ? v0[3] : 55) : 0, bearing: prefs.td && v0 && v0[4] != null ? v0[4] : (prefs.td ? -20 : 0),
  maxPitch: 80, attributionControl: { compact: true },
  renderWorldCopies: false, maxBounds: ZONA.limites || undefined, minZoom: ZONA.zoomMinimo || 0
});
map.addControl(new maplibregl.NavigationControl({ showZoom: false, visualizePitch: true }), 'top-right');
map.on('error', e => console.warn('mapa:', e && e.error && e.error.message));

let ready = false;
const mapReady = new Promise(res => map.on('load', () => {
  ['routes', 'pins', 'draft', 'draftpts', 'hover'].forEach(s => map.addSource(s, { type: 'geojson', data: fc() }));
  const round = { 'line-cap': 'round', 'line-join': 'round' };
  map.addSource('mybld', { type: 'geojson', data: fc() });
  map.addSource('mybldtxt', { type: 'geojson', data: fc() });
  map.addLayer({ id: 'mis-edificios', type: 'fill-extrusion', source: 'mybld',
    paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-opacity': 0.97, 'fill-extrusion-vertical-gradient': true } });
  map.addLayer({ id: 'mis-edificios-txt', type: 'symbol', source: 'mybldtxt',
    layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-anchor': 'bottom', 'text-offset': [0, -0.6] },
    paint: { 'text-color': '#ffffff', 'text-halo-color': ['get', 'color'], 'text-halo-width': 2 } });
  map.addLayer({ id: 'routes-hit', type: 'line', source: 'routes', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 22 } });
  map.addLayer({ id: 'routes-casing', type: 'line', source: 'routes', layout: { ...round, 'line-sort-key': ['get', 'z'] },
    paint: { 'line-color': '#ffffff', 'line-width': ['+', ['get', 'w'], 3], 'line-opacity': ['*', ['get', 'op'], 0.85] } });
  map.addLayer({ id: 'routes-line', type: 'line', source: 'routes', layout: { ...round, 'line-sort-key': ['get', 'z'] },
    paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'w'], 'line-opacity': ['get', 'op'] } });
  map.addLayer({ id: 'draft-casing', type: 'line', source: 'draft', layout: round, paint: { 'line-color': '#fff', 'line-width': 9 } });
  map.addLayer({ id: 'draft-line', type: 'line', source: 'draft', layout: round, paint: { 'line-color': ['get', 'color'], 'line-width': 6 } });
  map.addLayer({ id: 'draft-pts', type: 'circle', source: 'draftpts', paint: { 'circle-radius': 6, 'circle-color': '#1f6feb', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'pins', type: 'circle', source: 'pins', paint: { 'circle-radius': 8, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
  map.addLayer({ id: 'hover', type: 'circle', source: 'hover', paint: { 'circle-radius': 7, 'circle-color': '#14213d', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
  ready = true;
  applyBase(); applyTD(false); renderBlds();
  res();
}));
const setData = (src, data) => { if (ready) map.getSource(src).setData(data); };

function applyBase() {
  if (!ready) return;
  const k = ESTILOS[prefs.base] || RASTERS[prefs.base] ? prefs.base : 'noche';
  prefs.base = k;
  const vec = !!ESTILOS[k];
  if (vec) {
    prefs.pal = k;
    for (const l of capasVector(ESTILOS[k])) for (const [p, val] of Object.entries(l.paint || {})) map.setPaintProperty(l.id, p, val);
  }
  const P = ESTILOS[lastVec()];
  map.setPaintProperty('relieve', 'hillshade-exaggeration', P.sombra);
  map.setPaintProperty('relieve', 'hillshade-highlight-color', P.luz);
  const vis = (id, on) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  for (const id of VEC_IDS) vis(id, id.startsWith('txt-') ? (vec || k === 'orto') : id === 'edificios' ? vec && prefs.bld : vec);
  vis('mis-edificios', vec && prefs.bld); vis('mis-edificios-txt', vec && prefs.bld);
  for (const r in RASTERS) vis('r-' + r, r === k);
  for (const o in OVERLAYS) vis('o-' + o, prefs.ov.includes(o));
  vis('relieve', prefs.hill);
  document.body.classList.toggle('dark-map', k === 'noche' || k === 'orto');
  savePrefs();
}
function applyTD(anim) {
  $('#b3d').classList.toggle('on', prefs.td);
  if (!ready) return;
  const d = anim ? 900 : 0;
  if (prefs.td) {
    map.setTerrain({ source: 'dem', exaggeration: 1.3 });
    if (map.getPitch() < 20) map.easeTo({ pitch: 55, bearing: map.getBearing() || -20, duration: d });
  } else {
    map.setTerrain(null);
    map.easeTo({ pitch: 0, bearing: 0, duration: d });
  }
  savePrefs();
}
$('#b3d').onclick = () => { prefs.td = !prefs.td; applyTD(true); };
map.on('moveend', () => {
  const c = map.getCenter();
  prefs.view = [+c.lat.toFixed(5), +c.lng.toFixed(5), +map.getZoom().toFixed(2), Math.round(map.getPitch()), Math.round(map.getBearing())];
  savePrefs();
});

/* ---------- rutas en memoria y en el mapa ---------- */
let routes = [];
let curId = null;
const mapTypes = new Set();   // disciplinas visibles en el mapa (al abrir: ninguna)

function hydrate(r) {
  r.st = stats(r.points);
  r.date = (r.points.find(p => p[3]) || [])[3] || r.created;
  return r;
}
const byId = id => routes.find(r => r.id === id);

function renderMapRoutes() {
  const feats = [];
  routes.forEach(r => {
    if (r.id !== curId && !mapTypes.has(r.type)) return;
    const sel = r.id === curId;
    feats.push(lineF(r.points, { id: r.id, color: rc(r), w: sel ? 6 : 4, op: curId && !sel ? 0.35 : 0.95, z: sel ? 1 : 0 }));
  });
  setData('routes', fc(feats));
  const r = curId && byId(curId);
  setData('pins', fc(r ? [ptF(r.points[0], { c: '#2a9d4b' }), ptF(r.points[r.points.length - 1], { c: '#d7263d' })] : []));
}

function fitRoute(r) {
  const b = new maplibregl.LngLatBounds();
  r.points.forEach(p => b.extend(ll(p)));
  const sh = $('#sheet'), bar = $('#bar').offsetHeight;
  const wide = innerWidth >= 900;
  map.fitBounds(b, {
    padding: { top: 80, left: wide ? sh.offsetWidth + 40 : 30, right: 70, bottom: wide ? bar + 40 : sh.offsetHeight + bar + 30 },
    maxZoom: 16, bearing: map.getBearing(), pitch: map.getPitch(), duration: 800
  });
}

async function addRoute({ name, type, points, source }) {
  if (TYPES[type]) mapTypes.add(type);
  const r = hydrate({ id: uid(), name: name || 'Ruta sin nombre', type: TYPES[type] ? type : 'otro', points, source, created: Date.now() });
  await store(r);
  routes.push(r);
  return r;
}

/* ---------- panel ---------- */
const sheet = $('#sheet'), body = $('#sheetBody');
let view = null;
function openSheet(html, v) { body.innerHTML = html; sheet.classList.toggle('wide', v === 'stats'); sheet.classList.add('open'); sheet.scrollTop = 0; view = v; setBarOn(); }
function closeSheet() {
  sheet.classList.remove('open'); view = null;
  if (curId) { curId = null; renderMapRoutes(); hover(null); }
  setBarOn();
}
function setBarOn() {
  $('#bRoutes').classList.toggle('on', view === 'list' || view === 'detail' || view === 'stats');
  $('#bLayers').classList.toggle('on', view === 'layers');
}

let filter = 'all';
function renderList() {
  if (curId) { curId = null; renderMapRoutes(); }
  const match = r => filter === 'all' || r.type === filter;
  const rs = routes.filter(match).sort((a, b) => b.date - a.date);
  const year = new Date().getFullYear();
  const ys = rs.filter(r => new Date(r.date).getFullYear() === year);
  const km = ys.reduce((s, r) => s + r.st.dist, 0) / 1000, up = ys.reduce((s, r) => s + r.st.up, 0);
  const chips = [['all', 'Todas'], ...typeOptions()];
  openSheet(`
    <div class="sh"><h2>Mis rutas</h2><button class="x" data-act="close" aria-label="Cerrar">×</button></div>
    ${cloudBox()}
    <div class="sum">
      <div><b>${nf(km, km < 100 ? 1 : 0)}</b><span>km en ${year}</span></div>
      <div><b>${nf(up)}</b><span>m de desnivel +</span></div>
      <div><b>${ys.length}</b><span>salidas</span></div>
    </div>
    <button class="btn wide" data-act="stats">Ver estadísticas</button>
    <div class="chips">${chips.map(([k, n]) => `<button class="chip${filter === k ? ' on' : ''}" data-filter="${k}">${esc(n)}</button>`).join('')}</div>
    ${rs.length ? `<ul class="list">${rs.map(r => `<li><button data-open="${r.id}">
        <i style="background:${rc(r)}"></i>
        <span class="nm">${esc(r.name)}</span>
        <span class="meta">${fmtDate(r.date)} · ${fmtDist(r.st.dist)} · ${nf(r.st.up)} m+</span></button></li>`).join('')}</ul>`
      : `<p class="empty">${routes.length ? 'No hay rutas de este tipo.' : 'Aún no tienes rutas. Graba una, dibújala sobre el mapa o importa un GPX de Strava, Garmin o Wikiloc.'}</p>`}
    <div class="row">
      <button class="btn" data-act="import">Importar GPX</button>
      <button class="btn" data-act="backup">Copia de seguridad</button>
      <button class="btn" data-act="restore">Restaurar copia</button>
    </div>
    <p class="note">${nube.user ? 'Tus rutas se guardan en este dispositivo y en tu cuenta.' : 'Tus rutas se guardan solo en este dispositivo. Entra con tu cuenta o haz una copia de seguridad de vez en cuando.'}</p>`, 'list');
}

function openDetail(id, keepView) {
  const r = byId(id); if (!r) return;
  curId = id; renderMapRoutes();
  const st = r.st, run = r.type === 'correr' || r.type === 'monte';
  const spd = st.mov ? st.dist / st.mov : (st.dur ? st.dist / st.dur : null);
  openSheet(`
    <div class="sh"><button class="back" data-act="list">‹ Rutas</button><button class="x" data-act="close" aria-label="Cerrar">×</button></div>
    <h2 class="rn">${esc(r.name)}</h2>
    <p class="sub"><span>${fmtDate(r.date, true)}</span>
      <select id="typeSel" aria-label="Tipo">${typeOptions().map(([k, n]) => `<option value="${k}"${k === r.type ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <label class="swatch" title="Color de esta ruta"><input type="color" id="colSel" value="${rc(r)}" aria-label="Color de la ruta"></label>
      ${r.color ? '<button class="link" data-act="uncolor">Color por defecto</button>' : ''}</p>
    <div class="stats">
      <div><b>${fmtDist(st.dist)}</b><span>distancia</span></div>
      <div><b>${nf(st.up)} m</b><span>desnivel +</span></div>
      <div><b>${nf(st.down)} m</b><span>desnivel −</span></div>
      <div><b>${fmtDur(st.dur)}</b><span>tiempo total</span></div>
      <div><b>${spd ? (run ? fmtPace(spd) : fmtSpeed(spd)) : '—'}</b><span>${run ? 'ritmo medio' : 'velocidad media'}</span></div>
      <div><b>${st.maxE != null ? nf(st.maxE) + ' m' : '—'}</b><span>altitud máx.</span></div>
    </div>
    <div class="prof"><canvas id="prof"></canvas><div id="pCur"></div><div id="pTip"></div></div>
    <div class="row">
      <button class="btn acc" data-act="gpx">Exportar GPX</button>
      <button class="btn" data-act="rename">Renombrar</button>
      <button class="btn" data-act="dem">Recalcular altitud</button>
      <button class="btn" data-act="del">Borrar</button>
    </div>
    <p class="note">“Recalcular altitud” toma las alturas del modelo del terreno; útil si el GPS del móvil midió mal el desnivel.</p>`, 'detail');
  $('#typeSel').onchange = async e => { r.type = e.target.value; await store(r); prefs.lastType = r.type; savePrefs(); openDetail(r.id, true); };
  $('#colSel').onchange = async e => { r.color = e.target.value; await store(r); openDetail(r.id, true); };
  setupProfile(r);
  if (!keepView) requestAnimationFrame(() => fitRoute(r));
}

function openLayers() {
  const opt = (k, o) => `<label class="opt"><input type="radio" name="base" value="${k}"${prefs.base === k ? ' checked' : ''}><span>${esc(o.n)}<small>${esc(o.d)}</small></span></label>`;
  const chk = (name, on, t, d) => `<label class="opt"><input type="checkbox" name="${name}"${on ? ' checked' : ''}><span>${esc(t)}${d ? `<small>${esc(d)}</small>` : ''}</span></label>`;
  openSheet(`
    <div class="sh"><h2>Capas</h2><button class="x" data-act="close" aria-label="Cerrar">×</button></div>
    <h3>Estilos propios (vectoriales)</h3>
    ${Object.entries(ESTILOS).map(([k, o]) => opt(k, o)).join('')}
    <h3>Otros mapas</h3>
    ${Object.entries(RASTERS).map(([k, o]) => opt(k, o)).join('')}
    <h3>Encima del mapa</h3>
    ${chk('bld', prefs.bld, 'Edificios en 3D', 'Solo en los estilos propios')}
    ${chk('hill', prefs.hill, 'Sombreado del relieve', 'Resalta montes y valles')}
    ${Object.entries(OVERLAYS).map(([k, o]) => `<label class="opt"><input type="checkbox" name="ov" value="${k}"${prefs.ov.includes(k) ? ' checked' : ''}><span>${esc(o.n)}</span></label>`).join('')}
    <h3>Colores de las disciplinas</h3>
    ${Object.entries(TYPES).map(([k, t]) => `<div class="opt"><span class="grow">${esc(t.n)}</span>
      <input type="color" name="tc" data-k="${k}" value="${t.c}" aria-label="Color de ${esc(t.n)}"></div>`).join('')}
    <p class="note">Qué rutas se ven en el mapa se elige con el botón de rutas, el de debajo del de ubicación.${Object.keys(prefs.typeColors).length ? ' <button class="link" data-act="resetColors">Volver a los colores originales</button>' : ''}</p>
    <h3>Edificios pintados</h3>
    <div class="row"><button class="btn acc" data-act="paint">Pintar un edificio</button>${blds.length ? `<button class="btn" data-act="unpaintAll">Quitar los ${blds.length}</button>` : ''}</div>
    <p class="note">Toca “Pintar un edificio” y después el edificio en el mapa: puedes elegir su color y ponerle un nombre. Para cambiarlo o quitarlo, vuelve a pintarlo.</p>
    <p class="note">Botón 3D: inclina el mapa y levanta el relieve. Con dos dedos puedes girar e inclinar la vista. Los colores de los estilos se cambian en el archivo estilo.js.</p>`, 'layers');
}

body.addEventListener('change', e => {
  const t = e.target;
  if (t.name === 'base') prefs.base = t.value;
  else if (t.name === 'ov') prefs.ov = [...body.querySelectorAll('input[name=ov]:checked')].map(x => x.value);
  else if (t.name === 'bld') prefs.bld = t.checked;
  else if (t.name === 'hill') prefs.hill = t.checked;
  else if (t.name === 'tc') {
    const k = t.dataset.k; TYPES[k].c = t.value;
    if (t.value === TYPE_DEF[k]) delete prefs.typeColors[k]; else prefs.typeColors[k] = t.value;
    savePrefs(); renderMapRoutes(); return openLayers();
  }
  applyBase();
});

body.addEventListener('click', async e => {
  const b = e.target.closest('[data-act],[data-open],[data-filter],[data-per],[data-met]');
  if (!b) return;
  if (b.dataset.open) return openDetail(b.dataset.open);
  if (b.dataset.filter) { filter = b.dataset.filter; return view === 'stats' ? renderStats() : renderList(); }
  if (b.dataset.per) { prefs.statPer = b.dataset.per; savePrefs(); return renderStats(); }
  if (b.dataset.met) { prefs.statMet = b.dataset.met; savePrefs(); return renderStats(); }
  const r = curId && byId(curId);
  switch (b.dataset.act) {
    case 'close': return closeSheet();
    case 'login': return login();
    case 'logout': return logout();
    case 'sync': return sync(true);
    case 'stats': return renderStats();
    case 'paint': return startPaint();
    case 'unpaintAll': {
      const a = await ask({ title: '¿Quitar todos los edificios pintados?', ok: 'Quitar', danger: true });
      if (a) { blds = []; saveBlds(); openLayers(); }
      return;
    }
    case 'resetColors': {
      for (const k in TYPES) TYPES[k].c = TYPE_DEF[k];
      prefs.typeColors = {}; savePrefs(); renderMapRoutes(); return openLayers();
    }
    case 'uncolor': if (r) { r.color = null; await store(r); openDetail(r.id, true); } return;
    case 'list': return renderList();
    case 'import': return $('#file').click();
    case 'restore': return $('#file').click();
    case 'backup': {
      if (!routes.length) return toast('No hay rutas que guardar');
      const data = JSON.stringify({ app: 'misrutas', v: 1, exported: Date.now(), routes: routes.map(strip) });
      return shareFile(`mis-rutas-${today()}.json`, data, 'application/json');
    }
    case 'gpx': return r && shareFile(`${r.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'ruta'}.gpx`, toGPX(r), 'application/gpx+xml');
    case 'rename': {
      if (!r) return;
      const a = await ask({ title: 'Renombrar ruta', fields: [{ id: 'name', label: 'Nombre', value: r.name }], ok: 'Guardar' });
      if (a && a.name.trim()) { r.name = a.name.trim(); await store(r); openDetail(r.id); }
      return;
    }
    case 'dem': {
      if (!r) return;
      toast('Calculando altitud del terreno…', 8000);
      try { await fillEle(r.points, true); hydrate(r); await store(r); openDetail(r.id); toast('Altitud actualizada'); }
      catch (err) { toast('No se pudo obtener la altitud (¿sin conexión?)'); }
      return;
    }
    case 'del': {
      if (!r) return;
      const a = await ask({ title: '¿Borrar esta ruta?', body: `“${r.name}” se borrará de este dispositivo.`, ok: 'Borrar', danger: true });
      if (!a) return;
      await DB.put({ ...strip(r), deleted: true, dirty: true }); kick();
      routes = routes.filter(x => x.id !== r.id);
      curId = null; renderMapRoutes(); renderList(); toast('Ruta borrada');
      return;
    }
  }
});

/* ---------- estadísticas ---------- */
const pad2 = n => String(n).padStart(2, '0');
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function periodStart(t, per) {
  const d = new Date(t);
  if (per === 'ano') return new Date(d.getFullYear(), 0, 1);
  if (per === 'mes') return new Date(d.getFullYear(), d.getMonth(), 1);
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  m.setDate(m.getDate() - (m.getDay() + 6) % 7);   // lunes
  return m;
}
const pkey = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
function periodList(per) {
  const out = [], now = periodStart(Date.now(), per);
  const n = per === 'ano' ? 5 : 12;
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now);
    if (per === 'ano') d.setFullYear(d.getFullYear() - i);
    else if (per === 'mes') d.setMonth(d.getMonth() - i);
    else d.setDate(d.getDate() - 7 * i);
    const label = per === 'ano' ? String(d.getFullYear())
      : per === 'mes' ? MES[d.getMonth()]
      : i % 2 === 0 ? `${d.getDate()}/${d.getMonth() + 1}` : '';
    out.push({ key: pkey(d), label, start: d });
  }
  return out;
}
const METRICS = {
  dist: { n: 'Distancia', v: r => r.st.dist / 1000, f: v => `${nf(v, v < 10 ? 1 : 0)} km` },
  up: { n: 'Desnivel', v: r => r.st.up, f: v => `${nf(v)} m` },
  time: { n: 'Tiempo', v: r => (r.st.mov || r.st.dur || 0) / 3600, f: v => v < 1 ? `${Math.round(v * 60)} min` : `${nf(v, 1)} h` },
  n: { n: 'Salidas', v: () => 1, f: v => nf(v) }
};
function renderStats() {
  if (curId) { curId = null; renderMapRoutes(); }
  const per = prefs.statPer, M = METRICS[prefs.statMet] || METRICS.dist, barH = innerWidth >= 900 ? 200 : 130;
  const types = Object.keys(TYPES).filter(k => filter === 'all' || filter === k);
  const ps = periodList(per), idx = new Map(ps.map((p, i) => [p.key, i]));
  const cell = ps.map(() => Object.fromEntries(types.map(k => [k, 0])));
  const inRange = [];
  for (const r of routes) {
    if (!types.includes(r.type)) continue;
    const i = idx.get(pkey(periodStart(r.date, per)));
    if (i == null) continue;
    cell[i][r.type] += M.v(r); inRange.push(r);
  }
  const tot = cell.map(c => types.reduce((s, k) => s + c[k], 0));
  const max = Math.max(...tot, 1e-9);
  const sum = (f) => inRange.reduce((s, r) => s + f(r), 0);
  const byType = types.map(k => [k, inRange.filter(r => r.type === k).reduce((s, r) => s + M.v(r), 0)]).filter(x => x[1] > 0);
  const maxT = Math.max(...byType.map(x => x[1]), 1e-9);
  const pool = routes.filter(r => types.includes(r.type));
  const best = (f, ok = () => true) => pool.filter(ok).reduce((b, r) => (b == null || f(r) > f(b) ? r : b), null);
  const spd = r => r.st.mov ? r.st.dist / r.st.mov : 0;
  const recs = [
    ['Ruta más larga', best(r => r.st.dist), r => fmtDist(r.st.dist)],
    ['Más desnivel', best(r => r.st.up), r => `${nf(r.st.up)} m+`],
    ['Más tiempo', best(r => r.st.mov || r.st.dur || 0, r => r.st.dur), r => fmtDur(r.st.mov || r.st.dur)],
    ['Más rápida en bici', best(spd, r => r.type === 'bici' && r.st.dist > 5000 && r.st.mov), r => fmtSpeed(spd(r))],
    ['Mejor ritmo corriendo', best(spd, r => r.type === 'correr' && r.st.dist > 3000 && r.st.mov), r => fmtPace(spd(r))]
  ].filter(x => x[1]);
  const chips = [['all', 'Todas'], ...typeOptions()];
  const perName = { semana: 'últimas 12 semanas', mes: 'últimos 12 meses', ano: 'últimos 5 años' }[per];
  openSheet(`
    <div class="sh"><button class="back" data-act="list">‹ Rutas</button><button class="x" data-act="close" aria-label="Cerrar">×</button></div>
    <h2 class="rn">Estadísticas</h2>
    <div class="ctrls">
      <div class="chips">${[['semana', 'Semanas'], ['mes', 'Meses'], ['ano', 'Años']].map(([k, n]) => `<button class="chip${per === k ? ' on' : ''}" data-per="${k}">${n}</button>`).join('')}</div>
      <div class="chips">${Object.entries(METRICS).map(([k, m]) => `<button class="chip${prefs.statMet === k ? ' on' : ''}" data-met="${k}">${m.n}</button>`).join('')}</div>
      <div class="chips">${chips.map(([k, n]) => `<button class="chip${filter === k ? ' on' : ''}" data-filter="${k}">${esc(n)}</button>`).join('')}</div>
    </div>
    <div class="sum">
      <div><b>${nf(sum(r => r.st.dist) / 1000, 0)}</b><span>km</span></div>
      <div><b>${nf(sum(r => r.st.up))}</b><span>m de desnivel +</span></div>
      <div><b>${inRange.length}</b><span>salidas</span></div>
    </div>
    <p class="note">${M.n} en los ${perName}</p>
    <div class="chart" style="grid-template-columns:repeat(${ps.length},minmax(0,1fr))">${ps.map((p, i) => `
      <div class="col" title="${esc(p.label)}: ${esc(M.f(tot[i]))}">
        <span class="cv">${tot[i] > 0 ? esc(M.f(tot[i]).replace(/ (km|m|h|min)$/, '')) : ''}</span>
        <div class="stack" style="height:${Math.round(barH * tot[i] / max)}px">${types.filter(k => cell[i][k] > 0).map(k => `<i style="flex:${cell[i][k]};background:${TYPES[k].c}"></i>`).join('')}</div>
        <span class="cl">${esc(p.label)}</span>
      </div>`).join('')}
    </div>
    <div class="cols"><div>
    ${byType.length ? `<h3>Por disciplina</h3>${byType.map(([k, v]) => `<div class="hb"><span>${esc(TYPES[k].n)}</span><div><i style="width:${Math.max(2, 100 * v / maxT)}%;background:${TYPES[k].c}"></i></div><b>${esc(M.f(v))}</b></div>`).join('')}` : '<p class="empty">No hay salidas en este periodo.</p>'}
    </div><div>
    ${recs.length ? `<h3>Récords</h3><ul class="list">${recs.map(([t, r, f]) => `<li><button data-open="${r.id}"><i style="background:${rc(r)}"></i>
      <span class="nm">${esc(t)}: ${esc(f(r))}</span><span class="meta">${esc(r.name)} · ${fmtDate(r.date)}</span></button></li>`).join('')}</ul>` : ''}
    </div></div>`, 'stats');
}

/* ---------- edificios pintados ---------- */
let blds = [];
try { blds = JSON.parse(localStorage.getItem('edificios') || '[]').filter(b => b.geom && b.geom.type === 'Polygon'); } catch (e) {}
let painting = false;
function saveBlds() { try { localStorage.setItem('edificios', JSON.stringify(blds)); } catch (e) {} renderBlds(); }
function bldCenter(g) {
  const ring = g.type === 'MultiPolygon' ? g.coordinates[0][0] : g.coordinates[0];
  const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(1) : ring;
  let x = 0, y = 0; pts.forEach(c => { x += c[0]; y += c[1]; });
  return [x / pts.length, y / pts.length];
}
function renderBlds() {
  setData('mybld', fc(blds.map(b => ({ type: 'Feature', properties: { id: b.id, color: b.color, h: b.h, b: b.b }, geometry: b.geom }))));
  setData('mybldtxt', fc(blds.filter(b => b.name).map(b => ({ type: 'Feature', properties: { name: b.name, color: b.color }, geometry: { type: 'Point', coordinates: bldCenter(b.geom) } }))));
}
// agranda el polígono ~0,3 m para que tape al edificio original
function grow(g) {
  const [cx, cy] = bldCenter(g), kx = 111320 * Math.cos(cy * Math.PI / 180), ky = 110540, e = 0.3;
  const mv = c => { const dx = (c[0] - cx) * kx, dy = (c[1] - cy) * ky, d = Math.hypot(dx, dy) || 1; return [c[0] + dx / d * e / kx, c[1] + dy / d * e / ky]; };
  const poly = p => p.map(ring => ring.map(mv));
  return g.type === 'MultiPolygon' ? { type: 'MultiPolygon', coordinates: g.coordinates.map(poly) } : { type: 'Polygon', coordinates: poly(g.coordinates) };
}
function startPaint() {
  if (!ESTILOS[prefs.base] || !prefs.bld) return toast('Activa un estilo propio (Noche o Día) con los edificios en 3D', 4000);
  closeSheet(); painting = true; document.body.classList.add('m-paint');
  if (map.getZoom() < 15.5) map.easeTo({ zoom: 16 });
  toast('Toca el edificio que quieras pintar', 4000);
}
function inRing(pt, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const polysOf = g => g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : [];
const inGeom = (pt, g) => polysOf(g).some(p => inRing(pt, p[0]) && !p.slice(1).some(h => inRing(pt, h)));
const ringCenter = r => { let x = 0, y = 0; r.forEach(c => { x += c[0]; y += c[1]; }); return [x / r.length, y / r.length]; };
const metres = (a, b) => hav([a[1], a[0]], [b[1], b[0]]);
// de un elemento que puede traer muchos edificios, se queda SOLO con el que contiene el punto (o el más cercano)
function pickPoly(geom, pt) {
  const polys = polysOf(geom);
  let p = polys.find(q => inRing(pt, q[0]) && !q.slice(1).some(h => inRing(pt, h)));
  if (!p) {
    let best = Infinity;
    for (const q of polys) { const d = metres(pt, ringCenter(q[0])); if (d < best) { best = d; p = q; } }
    if (best > 40) p = null;
  }
  return p ? { type: 'Polygon', coordinates: p } : null;
}
function findBuilding(e) {
  const pt = [e.lngLat.lng, e.lngLat.lat];
  // 1) por la planta en el suelo: el polígono que contiene el punto tocado
  for (const f of map.querySourceFeatures('omt', { sourceLayer: 'building' })) {
    const g = polysOf(f.geometry).find(q => inRing(pt, q[0]) && !q.slice(1).some(h => inRing(pt, h)));
    if (g) return { props: f.properties || {}, geom: { type: 'Polygon', coordinates: g } };
  }
  // 2) lo que se ve en pantalla en 3D (por si tocas la fachada de un edificio alto)
  const box = [[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]];
  for (const f of map.queryRenderedFeatures(box, { layers: ['edificios'] })) {
    const g = pickPoly(f.geometry, pt);
    if (g) return { props: f.properties || {}, geom: g };
  }
  return null;
}
async function paintAt(e) {
  if (map.getZoom() < 15) { map.easeTo({ center: e.lngLat, zoom: 16.5 }); return toast('Acerco el mapa: vuelve a tocar el edificio', 3500); }
  painting = false; document.body.classList.remove('m-paint');
  const pt = [e.lngLat.lng, e.lngLat.lat];
  const mineF = map.queryRenderedFeatures(e.point, { layers: ['mis-edificios'] })[0];
  const old = (mineF && blds.find(b => b.id === mineF.properties.id)) || blds.find(b => inGeom(pt, b.geom));
  const found = old ? null : findBuilding(e);
  if (!old && !found) return toast('Ahí no hay ningún edificio. Acerca el zoom y vuelve a intentarlo', 4000);
  const a = await ask({
    title: old ? 'Edificio pintado' : 'Pintar edificio',
    fields: [{ id: 'color', label: 'Color', type: 'color', value: old ? old.color : '#ff5a1f' }, { id: 'name', label: 'Nombre (opcional)', value: old ? old.name : '' }],
    buttons: [{ v: 'ok', t: 'Guardar', cls: 'acc' }, ...(old ? [{ v: 'del', t: 'Quitar color', cls: 'red' }] : []), { v: 'no', t: 'Cancelar' }]
  });
  if (!a) return;
  if (a._a === 'del') { blds = blds.filter(b => b !== old); saveBlds(); return toast('Edificio restaurado'); }
  if (old) { old.color = a.color; old.name = a.name.trim(); }
  else {
    const p = found.props;
    blds.push({ id: uid(), color: a.color, name: a.name.trim(), h: (Number(p.render_height) || 6) + 0.4, b: Number(p.render_min_height) || 0, geom: grow(found.geom) });
  }
  saveBlds(); toast('Edificio pintado');
}

/* ---------- qué rutas se ven en el mapa ---------- */
function renderShowMenu() {
  const all = Object.keys(TYPES).every(k => mapTypes.has(k));
  $('#showMenu').innerHTML = `<b>Rutas en el mapa</b>
    <button class="chip${all ? ' on' : ''}" data-show="all">Todas</button>
    ${Object.entries(TYPES).map(([k, t]) => `<button class="chip${mapTypes.has(k) ? ' on' : ''}" data-show="${k}"><i style="background:${t.c}"></i>${esc(t.n)}</button>`).join('')}
    <button class="chip" data-show="none">Ninguna</button>`;
  $('#bShow').classList.toggle('on', mapTypes.size > 0);
  $('#bShow').dataset.n = mapTypes.size || '';
}
$('#bShow').onclick = () => { const m = $('#showMenu'); m.hidden = !m.hidden; if (!m.hidden) renderShowMenu(); };
$('#showMenu').addEventListener('click', e => {
  const b = e.target.closest('[data-show]'); if (!b) return;
  const k = b.dataset.show;
  if (k === 'all') { const all = Object.keys(TYPES).every(t => mapTypes.has(t)); mapTypes.clear(); if (!all) Object.keys(TYPES).forEach(t => mapTypes.add(t)); }
  else if (k === 'none') mapTypes.clear();
  else if (mapTypes.has(k)) mapTypes.delete(k); else mapTypes.add(k);
  renderShowMenu(); renderMapRoutes();
  const shown = routes.filter(r => mapTypes.has(r.type));
  if (shown.length && k !== 'none') {
    const bb = new maplibregl.LngLatBounds(); shown.forEach(r => r.points.forEach(p => bb.extend(ll(p))));
    map.fitBounds(bb, { padding: { top: 80, bottom: 120, left: 30, right: 80 }, maxZoom: 15, bearing: map.getBearing(), pitch: map.getPitch(), duration: 700 });
  }
});

/* ---------- perfil de altitud ---------- */
function hover(p) { setData('hover', fc(p ? [ptF(p)] : [])); }
function setupProfile(r) {
  const cv = $('#prof'), box = cv.parentElement, cur = $('#pCur'), tip = $('#pTip');
  const pts = r.points, st = r.st;
  const hasE = st.maxE != null && st.dist > 0;
  const pad = { l: 40, r: 8, t: 8, b: 18 };
  let W = 0, H = 0, lo = 0, hi = 1;
  const X = d => pad.l + (W - pad.l - pad.r) * d / st.dist;
  const Y = e => pad.t + (H - pad.t - pad.b) * (1 - (e - lo) / (hi - lo || 1));
  function drawIt() {
    W = cv.clientWidth; H = cv.clientHeight;
    if (!W) return;
    const dpr = devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const cs = getComputedStyle(document.documentElement);
    const ink = cs.getPropertyValue('--muted').trim(), line = cs.getPropertyValue('--line').trim();
    g.font = '11px -apple-system,system-ui,sans-serif'; g.fillStyle = ink;
    if (!hasE) { g.fillText('Sin datos de altitud — pulsa “Recalcular altitud”', 8, H / 2); return; }
    const span = Math.max(40, st.maxE - st.minE);
    const step = span > 600 ? 200 : span > 250 ? 100 : span > 100 ? 50 : 20;
    lo = Math.floor(st.minE / step) * step; hi = Math.ceil(st.maxE / step) * step; if (hi === lo) hi = lo + step;
    g.strokeStyle = line; g.lineWidth = 1; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (let e = lo; e <= hi; e += step) { const y = Math.round(Y(e)) + .5; g.beginPath(); g.moveTo(pad.l, y); g.lineTo(W - pad.r, y); g.stroke(); g.fillText(`${e} m`, pad.l - 4, y); }
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const kmStep = st.dist > 60000 ? 20 : st.dist > 25000 ? 10 : st.dist > 8000 ? 2 : st.dist > 3000 ? 1 : .5;
    for (let k = kmStep; k * 1000 < st.dist; k += kmStep) g.fillText(`${nf(k, kmStep < 1 ? 1 : 0)} km`, X(k * 1000), H - 4);
    let last = st.minE;
    const path = new Path2D(); path.moveTo(X(0), Y(pts[0][2] ?? last));
    for (let i = 0; i < pts.length; i++) { const e = pts[i][2] ?? last; last = e; path.lineTo(X(st.cum[i]), Y(e)); }
    const area = new Path2D(path); area.lineTo(X(st.dist), H - pad.b); area.lineTo(X(0), H - pad.b); area.closePath();
    const c = rc(r);
    g.fillStyle = c + '33'; g.fill(area);
    g.strokeStyle = c; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke(path);
  }
  const ro = new ResizeObserver(drawIt); ro.observe(cv);
  function at(ev) {
    if (!hasE) return;
    const rc = box.getBoundingClientRect();
    const x = Math.max(pad.l, Math.min(W - pad.r, ev.clientX - rc.left));
    const d = (x - pad.l) / (W - pad.l - pad.r) * st.dist;
    let a = 0, b = st.cum.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (st.cum[m] < d) a = m; else b = m; }
    const i = d - st.cum[a] < st.cum[b] - d ? a : b, p = pts[i];
    cur.style.display = tip.style.display = 'block';
    cur.style.left = x + 'px';
    tip.style.left = Math.max(50, Math.min(W - 50, x)) + 'px';
    tip.textContent = `${fmtDist(st.cum[i])} · ${p[2] != null ? nf(p[2]) + ' m' : '—'}`;
    hover(p);
  }
  box.addEventListener('pointerdown', at);
  box.addEventListener('pointermove', at);
  box.addEventListener('pointerleave', () => { cur.style.display = tip.style.display = 'none'; });
}

/* ---------- altitud del terreno (Open-Meteo, Copernicus DEM) ---------- */
async function fillEle(pts, force) {
  const n = pts.length; if (!n) return pts;
  const step = Math.max(1, Math.ceil(n / 300)), idx = [];
  for (let i = 0; i < n; i += step) idx.push(i);
  if (idx[idx.length - 1] !== n - 1) idx.push(n - 1);
  const ele = [];
  for (let k = 0; k < idx.length; k += 100) {
    const ch = idx.slice(k, k + 100);
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${ch.map(i => pts[i][0].toFixed(5)).join(',')}&longitude=${ch.map(i => pts[i][1].toFixed(5)).join(',')}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('DEM ' + res.status);
    ele.push(...(await res.json()).elevation);
  }
  if (idx.length === 1) { if (force || pts[0][2] == null) pts[0][2] = ele[0]; return pts; }
  for (let a = 0; a < idx.length - 1; a++) {
    const i0 = idx[a], i1 = idx[a + 1], e0 = ele[a], e1 = ele[a + 1];
    for (let i = i0; i <= i1; i++) if (force || pts[i][2] == null) pts[i][2] = Math.round((e0 + (e1 - e0) * (i - i0) / (i1 - i0)) * 10) / 10;
  }
  return pts;
}
const needsEle = pts => pts.filter(p => p[2] == null).length > pts.length * .2;

/* ---------- GPX ---------- */
function guessType(t) {
  t = (t || '').toLowerCase();
  if (/cycl|bik|ride|bici|^1$|mtb|gravel/.test(t)) return 'bici';
  if (/run|correr|^9$/.test(t)) return 'correr';
  if (/hik|walk|trek|monte|andar|mendi/.test(t)) return 'monte';
  return null;
}
function parseGPX(text) {
  const x = new DOMParser().parseFromString(text, 'application/xml');
  if (x.getElementsByTagName('parsererror').length) throw new Error('GPX no válido');
  let nodes = [...x.getElementsByTagName('trkpt')];
  if (!nodes.length) nodes = [...x.getElementsByTagName('rtept')];
  const pts = nodes.map(n => {
    const e = n.getElementsByTagName('ele')[0], t = n.getElementsByTagName('time')[0];
    const tm = t ? Date.parse(t.textContent) : NaN;
    const ev = e ? parseFloat(e.textContent) : NaN;
    return [+(+n.getAttribute('lat')).toFixed(6), +(+n.getAttribute('lon')).toFixed(6), isNaN(ev) ? null : ev, isNaN(tm) ? null : tm];
  }).filter(p => isFinite(p[0]) && isFinite(p[1]));
  const q = s => { const el = x.querySelector(s); return el ? el.textContent.trim() : ''; };
  return { pts, name: q('trk > name') || q('rte > name') || q('metadata > name'), type: guessType(q('trk > type')) };
}
function toGPX(r) {
  const pts = r.points.map(p => `<trkpt lat="${p[0]}" lon="${p[1]}">${p[2] != null ? `<ele>${p[2]}</ele>` : ''}${p[3] ? `<time>${new Date(p[3]).toISOString()}</time>` : ''}</trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Mis Rutas" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><name>${esc(r.name)}</name></metadata>
<trk><name>${esc(r.name)}</name><type>${{ bici: 'cycling', correr: 'running', monte: 'hiking', otro: 'other' }[r.type]}</type><trkseg>
${pts}
</trkseg></trk>
</gpx>`;
}
async function shareFile(name, text, mime) {
  const file = new File([text], name, { type: mime });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

$('#file').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  let added = 0, last = null;
  for (const f of files) {
    try {
      const text = await f.text();
      if (/\.json$/i.test(f.name) || text.trim().startsWith('{')) {
        const j = JSON.parse(text);
        if (j.app !== 'misrutas' || !Array.isArray(j.routes)) throw new Error('No es una copia de Mis Rutas');
        for (const o of j.routes) {
          if (byId(o.id) || !Array.isArray(o.points) || o.points.length < 2) continue;
          const r = hydrate({ id: o.id, name: o.name, type: TYPES[o.type] ? o.type : 'otro', color: o.color || null, points: o.points, source: o.source, created: o.created || Date.now() });
          await store(r); routes.push(r); added++; last = r;
        }
      } else {
        const g = parseGPX(text);
        if (g.pts.length < 2) throw new Error('El archivo no tiene puntos de ruta');
        if (needsEle(g.pts)) { try { await fillEle(g.pts, false); } catch (err) {} }
        last = await addRoute({ name: g.name || f.name.replace(/\.[^.]+$/, ''), type: g.type || prefs.lastType, points: g.pts, source: 'gpx' });
        added++;
      }
    } catch (err) { toast(`${f.name}: ${err.message}`, 4000); }
  }
  if (!added) return;
  renderMapRoutes();
  toast(added === 1 ? 'Ruta importada' : `${added} rutas importadas`);
  if (added === 1 && last) openDetail(last.id); else renderList();
});

/* ---------- ubicación ---------- */
let me = null, follow = false, watchId = null, firstFix = false;
const geoErr = err => err.code === 1
  ? 'Permiso de ubicación denegado. En el iPhone: Ajustes › Privacidad › Localización › Sitios web de Safari › Al usar la app.'
  : 'No se pudo obtener la ubicación. Prueba al aire libre.';
function showMe(p) {
  const pos = [p.coords.longitude, p.coords.latitude];
  if (!me) {
    const el = document.createElement('div'); el.className = 'me';
    me = new maplibregl.Marker({ element: el }).setLngLat(pos).addTo(map);
  } else me.setLngLat(pos);
  if (follow) map.easeTo({ center: pos, duration: 600 });
}
function ensureWatch() {
  if (watchId != null) return true;
  if (!navigator.geolocation) { toast('Este dispositivo no permite usar la ubicación'); return false; }
  watchId = navigator.geolocation.watchPosition(p => {
    showMe(p);
    if (!firstFix) { firstFix = true; if (follow) map.easeTo({ center: [p.coords.longitude, p.coords.latitude], zoom: Math.max(map.getZoom(), 16) }); }
    if (rec.on) onRecPos(p);
  }, err => {
    if (err.code === 3) return; // tiempo de espera: el GPS sigue intentándolo
    toast(geoErr(err), 6000);
    if (err.code === 1) { navigator.geolocation.clearWatch(watchId); watchId = null; }
  }, { enableHighAccuracy: true, maximumAge: 0 });
  return true;
}
function setFollow(v) { follow = v; $('#bLocate').classList.toggle('on', v); }
$('#bLocate').onclick = () => {
  if (!ensureWatch()) return;
  setFollow(true);
  if (me) map.easeTo({ center: me.getLngLat(), zoom: Math.max(map.getZoom(), 16) });
  else toast('Buscando tu ubicación…');
};
map.on('dragstart', () => setFollow(false));

/* ---------- grabar ---------- */
const rec = { on: false, paused: false, type: 'bici', pts: [], acc: 0, t0: 0, dist: 0, lock: null, timer: null, tick: 0 };
const mode = m => { document.body.classList.toggle('m-rec', m === 'rec'); document.body.classList.toggle('m-draw', m === 'draw'); };
async function wake() { try { if (navigator.wakeLock && rec.on) rec.lock = await navigator.wakeLock.request('screen'); } catch (e) {} }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && rec.on) wake();
  if (document.visibilityState === 'hidden' && rec.on) saveDraft();
});
const elapsed = () => rec.acc + (rec.paused ? 0 : (Date.now() - rec.t0) / 1000);

function startRec(type, pts = [], acc = 0) {
  if (!ensureWatch()) return;
  closeSheet();
  Object.assign(rec, { on: true, paused: false, type, pts, acc, t0: Date.now(), tick: 0 });
  rec.dist = stats(pts).dist;
  setData('draft', fc([lineF(pts, { color: TYPES[type].c })])); setData('draftpts', fc());
  $('#rSl').textContent = type === 'correr' || type === 'monte' ? 'ritmo medio' : 'km/h media';
  $('#rPause').textContent = 'Pausa';
  $('#rMsg').textContent = me ? 'Grabando' : 'Buscando señal GPS…';
  mode('rec'); setFollow(true); wake();
  if (me) map.easeTo({ center: me.getLngLat(), zoom: Math.max(map.getZoom(), 16) });
  clearInterval(rec.timer); rec.timer = setInterval(updRec, 1000); updRec(); saveDraft();
}
function onRecPos(p) {
  if (rec.paused) return;
  const c = p.coords;
  if (c.accuracy > 35) { $('#rMsg').textContent = `Señal GPS débil (±${Math.round(c.accuracy)} m)`; return; }
  $('#rMsg').textContent = `Grabando · GPS ±${Math.round(c.accuracy)} m`;
  const pt = [+c.latitude.toFixed(6), +c.longitude.toFixed(6), c.altitude != null ? Math.round(c.altitude * 10) / 10 : null, p.timestamp || Date.now()];
  const last = rec.pts[rec.pts.length - 1];
  if (last) { const d = hav(last, pt); if (d < 4) return; rec.dist += d; }
  rec.pts.push(pt);
  setData('draft', fc([lineF(rec.pts, { color: TYPES[rec.type].c })]));
}
function updRec() {
  const t = elapsed(), mps = t > 0 ? rec.dist / t : 0, run = rec.type === 'correr' || rec.type === 'monte';
  $('#rT').textContent = fmtDur(t);
  $('#rD').textContent = nf(rec.dist / 1000, 2);
  $('#rS').textContent = rec.dist < 50 ? '–' : run ? fmtPace(mps).replace(' /km', '') : nf(mps * 3.6, 1);
  if (++rec.tick % 15 === 0) saveDraft();
}
function saveDraft() {
  if (!rec.on) return;
  try { localStorage.setItem('rec-draft', JSON.stringify({ type: rec.type, pts: rec.pts, acc: elapsed() })); } catch (e) {}
}
function endRec() {
  clearInterval(rec.timer); rec.on = false;
  setData('draft', fc());
  try { rec.lock && rec.lock.release(); } catch (e) {} rec.lock = null;
  try { localStorage.removeItem('rec-draft'); } catch (e) {}
  mode(null); setFollow(false);
}
$('#rPause').onclick = () => {
  if (rec.paused) { rec.paused = false; rec.t0 = Date.now(); $('#rPause').textContent = 'Pausa'; $('#rMsg').textContent = 'Grabando'; }
  else { rec.acc = elapsed(); rec.paused = true; $('#rPause').textContent = 'Seguir'; $('#rMsg').textContent = 'En pausa'; }
};
$('#rStop').onclick = async () => {
  const now = new Date();
  const a = await ask({
    title: 'Terminar grabación', body: `${fmtDist(rec.dist)} en ${fmtDur(elapsed())}`,
    fields: [
      { id: 'name', label: 'Nombre', value: `${TYPES[rec.type].n} ${now.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })} ${now.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}` },
      { id: 'type', label: 'Tipo', value: rec.type, options: typeOptions() }
    ],
    buttons: [{ v: 'ok', t: 'Guardar', cls: 'acc' }, { v: 'no', t: 'Seguir grabando' }, { v: 'drop', t: 'Descartar', cls: 'red' }]
  });
  if (!a) return;
  if (a._a === 'drop') {
    const s = await ask({ title: '¿Descartar la grabación?', body: 'Se perderá el recorrido grabado.', ok: 'Descartar', danger: true });
    if (s) { endRec(); toast('Grabación descartada'); }
    return;
  }
  if (rec.pts.length < 2) { toast('Todavía no hay recorrido suficiente para guardar'); return; }
  const pts = rec.pts.slice();
  endRec();
  prefs.lastType = a.type; savePrefs();
  const r = await addRoute({ name: a.name.trim() || 'Ruta', type: a.type, points: pts, source: 'rec' });
  renderMapRoutes(); openDetail(r.id); toast('Ruta guardada');
};
$('#bRec').onclick = async () => {
  if (draw.on) return;
  const a = await ask({ title: 'Nueva grabación', body: 'Deja la app abierta: la pantalla se mantendrá encendida mientras grabas.',
    fields: [{ id: 'type', label: '¿Qué vas a hacer?', value: prefs.lastType, options: typeOptions() }], ok: 'Empezar' });
  if (!a) return;
  prefs.lastType = a.type; savePrefs();
  startRec(a.type);
};

/* ---------- dibujar ---------- */
const draw = { on: false, wps: [], segs: [], q: Promise.resolve(), busy: 0 };
function drawPts() { const out = []; draw.segs.forEach((s, i) => out.push(...(i ? s.slice(1) : s))); return out; }
function updDraw(msg) {
  const pts = drawPts();
  setData('draft', fc(pts.length > 1 ? [lineF(pts, { color: '#1f6feb' })] : []));
  setData('draftpts', fc(draw.wps.map(w => ptF(w))));
  $('#dD').textContent = fmtDist(stats(pts).dist);
  $('#dMsg').textContent = msg || (draw.busy ? 'Calculando…' : draw.wps.length ? `${draw.wps.length} puntos` : 'Toca el mapa para añadir puntos');
}
async function routeSeg(a, b) {
  const profs = $('#dProf').value === 'bici' ? ['trekking', 'fastbike'] : ['hiking-mountain', 'shortest'];
  for (const prof of profs) {
    try {
      const res = await fetch(`https://brouter.de/brouter?lonlats=${a[1]},${a[0]}|${b[1]},${b[0]}&profile=${prof}&alternativeidx=0&format=geojson`);
      if (!res.ok) continue;
      const j = await res.json();
      const cs = j.features[0].geometry.coordinates;
      if (cs.length > 1) return cs.map(c => [+c[1].toFixed(6), +c[0].toFixed(6), c[2] != null ? c[2] : null, null]);
    } catch (e) {}
  }
  throw new Error('sin ruta');
}
function queueWp(ll) { draw.q = draw.q.then(() => addWp(ll)); }
async function addWp(ll) {
  if (!draw.on) return;
  const p = [+ll.lat.toFixed(6), +ll.lng.toFixed(6), null, null];
  const prev = draw.wps[draw.wps.length - 1];
  draw.wps.push(p);
  if (prev) {
    let seg = [prev.slice(), p.slice()];
    if ($('#dSnap').checked) {
      draw.busy++; updDraw();
      try { seg = await routeSeg(prev, p); } catch (e) { toast('No se pudo ajustar a caminos; uso línea recta'); }
      draw.busy--;
      if (!draw.on) return;
    }
    draw.segs.push(seg);
  } else draw.segs = [];
  updDraw();
}
function startDraw() {
  if (rec.on) return;
  closeSheet();
  Object.assign(draw, { on: true, wps: [], segs: [], q: Promise.resolve(), busy: 0 });
  $('#dProf').value = prefs.lastType === 'bici' ? 'bici' : 'pie';
  mode('draw'); updDraw();
}
function endDraw() {
  draw.on = false;
  setData('draft', fc()); setData('draftpts', fc());
  mode(null);
}
$('#bDraw').onclick = () => { if (!rec.on) startDraw(); };
$('#dUndo').onclick = () => {
  if (draw.busy || !draw.wps.length) return;
  draw.wps.pop();
  if (draw.segs.length > Math.max(0, draw.wps.length - 1)) draw.segs.pop();
  updDraw();
};
$('#dCancel').onclick = async () => {
  if (draw.wps.length > 1) { const a = await ask({ title: '¿Descartar la ruta dibujada?', ok: 'Descartar', danger: true }); if (!a) return; }
  endDraw();
};
$('#dSave').onclick = async () => {
  await draw.q;
  const pts = drawPts();
  if (pts.length < 2) return toast('Añade al menos dos puntos');
  const a = await ask({ title: 'Guardar ruta', fields: [
    { id: 'name', label: 'Nombre', value: '' },
    { id: 'type', label: 'Tipo', value: $('#dProf').value === 'bici' ? 'bici' : (prefs.lastType === 'correr' ? 'correr' : 'monte'), options: typeOptions() }
  ], ok: 'Guardar' });
  if (!a) return;
  endDraw();
  if (needsEle(pts)) { toast('Calculando desnivel…', 6000); try { await fillEle(pts, false); } catch (e) {} }
  const r = await addRoute({ name: a.name.trim() || `Ruta ${new Date().toLocaleDateString('es-ES')}`, type: a.type, points: pts, source: 'draw' });
  renderMapRoutes(); openDetail(r.id); toast('Ruta guardada');
};

/* ---------- barra y mapa ---------- */
$('#bRoutes').onclick = () => (view === 'list' || view === 'detail' || view === 'stats') ? closeSheet() : renderList();
$('#bLayers').onclick = () => view === 'layers' ? closeSheet() : openLayers();
$('#bImport').onclick = () => $('#file').click();
map.on('click', e => {
  if (draw.on) return queueWp(e.lngLat);
  if (painting) return paintAt(e);
  if (!$('#showMenu').hidden) { $('#showMenu').hidden = true; return; }
  if (rec.on) return;
  const f = map.queryRenderedFeatures(e.point, { layers: ['routes-hit'] })[0];
  if (f) return openDetail(f.properties.id);
  if (view) closeSheet();
});

/* ---------- arranque ---------- */
(async () => {
  await mapReady;
  try { routes = (await DB.all()).filter(r => !r.deleted).map(hydrate); }
  catch (e) { toast('No se pudo abrir el almacenamiento del navegador'); }
  nube.ready = true; if (nube.user) sync(false);
  renderMapRoutes();
  let draft = null;
  try { draft = JSON.parse(localStorage.getItem('rec-draft') || 'null'); } catch (e) {}
  if (draft && Array.isArray(draft.pts) && draft.pts.length > 1) {
    const a = await ask({ title: 'Grabación sin terminar', body: `Hay una grabación de ${fmtDist(stats(draft.pts).dist)} que no se guardó.`,
      buttons: [{ v: 'go', t: 'Continuar grabando', cls: 'acc' }, { v: 'drop', t: 'Descartar', cls: 'red' }] });
    if (a && a._a === 'go') startRec(TYPES[draft.type] ? draft.type : 'otro', draft.pts, draft.acc || 0);
    else if (a && a._a === 'drop') { try { localStorage.removeItem('rec-draft'); } catch (e) {} }
  }
})();

/* ---------- nube (Supabase): cuenta y sincronización ---------- */
const nube = { sb: null, user: null, ready: false, busy: false, again: false, state: '', t: null };
if (window.NUBE && NUBE.url && NUBE.clave && window.supabase) {
  try { nube.sb = supabase.createClient(NUBE.url, NUBE.clave, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }); }
  catch (e) { console.warn('Supabase:', e); }
}
function cloudBox() {
  if (!nube.sb) return '';
  if (!nube.user) return `<div class="cloud"><span><b>Sin cuenta</b><small>Entra para tener tus rutas en todos tus dispositivos</small></span><button class="btn acc" data-act="login">Entrar</button></div>`;
  return `<div class="cloud"><span><b>${esc(nube.user.email)}</b><small id="cloudState">${esc(nube.state || 'Sincronizado')}</small></span>
    <button class="btn" data-act="sync">Sincronizar</button><button class="btn" data-act="logout">Salir</button></div>`;
}
function setCloud(t) {
  nube.state = t;
  const el = document.getElementById('cloudState'); if (el) el.textContent = t;
}
function kick() { if (!nube.user) return; clearTimeout(nube.t); nube.t = setTimeout(() => sync(false), 1500); }

const authMsg = e => {
  const m = (e && e.message) || '';
  if (/invalid login/i.test(m)) return 'Email o contraseña incorrectos';
  if (/not confirmed/i.test(m)) return 'Aún no has confirmado el email: pulsa el enlace del correo que te llegó';
  if (/already registered|already exists/i.test(m)) return 'Ya existe una cuenta con ese email: pulsa Entrar';
  if (/password/i.test(m) && /6|short|weak/i.test(m)) return 'La contraseña es demasiado corta (mínimo 6 caracteres)';
  if (/rate limit/i.test(m)) return 'Demasiados intentos; espera un rato y vuelve a probar';
  if (/fetch|network/i.test(m)) return 'Sin conexión con el servidor (¿proyecto de Supabase pausado?)';
  return m || 'Algo ha fallado';
};
async function login() {
  const a = await ask({
    title: 'Tu cuenta', body: 'Con la misma cuenta verás tus rutas en el móvil y en el PC.',
    fields: [{ id: 'email', label: 'Email', type: 'email', ac: 'email' }, { id: 'pass', label: 'Contraseña', type: 'password', ac: 'current-password' }],
    buttons: [{ v: 'in', t: 'Entrar', cls: 'acc' }, { v: 'up', t: 'Crear cuenta' }, { v: 'no', t: 'Cancelar' }]
  });
  if (!a) return;
  const email = (a.email || '').trim(), password = a.pass || '';
  if (!email || !password) return toast('Escribe email y contraseña');
  if (a._a === 'up') {
    const { data, error } = await nube.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) return toast(authMsg(error), 5000);
    if (!data.session) return ask({ title: 'Revisa tu correo', body: `Te hemos enviado un enlace a ${email}. Púlsalo para confirmar la cuenta y después vuelve aquí y pulsa Entrar.`, buttons: [{ v: 'ok', t: 'Vale', cls: 'acc' }] });
  } else {
    const { error } = await nube.sb.auth.signInWithPassword({ email, password });
    if (error) return toast(authMsg(error), 5000);
  }
}
async function logout() {
  const a = await ask({ title: '¿Cerrar sesión?', body: 'Las rutas se quedan en este dispositivo, pero dejarán de sincronizarse.', ok: 'Salir' });
  if (!a) return;
  await nube.sb.auth.signOut();
}

async function sync(manual) {
  if (!nube.sb || !nube.user) return;
  if (nube.busy) { nube.again = true; return; }
  if (!navigator.onLine) { setCloud('Sin conexión: se sincronizará luego'); return; }
  nube.busy = true; setCloud('Sincronizando…');
  try {
    // 1) subir cambios locales
    const pend = (await DB.all()).filter(r => r.dirty !== false);
    for (let i = 0; i < pend.length; i += 10) {
      const ch = pend.slice(i, i + 10);
      const { error } = await nube.sb.from('rutas').upsert(ch.map(r => ({
        id: r.id, name: r.name, type: r.type, points: r.points, source: r.source || null, created: r.created || Date.now(), deleted: !!r.deleted,
        ...(nube.noColor ? {} : { color: r.color || null })
      })));
      if (error && !nube.noColor && /color/i.test(error.message || '')) { nube.noColor = true; i -= 10; continue; }
      if (error) throw error;
      for (const r of ch) { if (r.deleted) await DB.del(r.id); else await DB.put({ ...strip(r), dirty: false }); }
    }
    // 2) bajar lo que haya cambiado en otros dispositivos
    const key = 'sync-' + nube.user.id;
    let since = localStorage.getItem(key) || '1970-01-01T00:00:00Z', changed = 0;
    for (;;) {
      const { data, error } = await nube.sb.from('rutas').select('id,name,type,points,source,created,deleted,updated_at' + (nube.noColor ? '' : ',color'))
        .gt('updated_at', since).order('updated_at').limit(200);
      if (error && !nube.noColor && /color/i.test(error.message || '')) { nube.noColor = true; continue; }
      if (error) throw error;
      for (const row of data) {
        since = row.updated_at;
        const local = byId(row.id);
        if (row.deleted) {
          if (local) { routes = routes.filter(x => x.id !== row.id); changed++; }
          await DB.del(row.id);
          continue;
        }
        const r = hydrate({ id: row.id, name: row.name, type: TYPES[row.type] ? row.type : 'otro', color: row.color || null, points: row.points, source: row.source, created: Number(row.created) });
        await DB.put({ ...strip(r), dirty: false });
        if (local) Object.assign(local, r); else routes.push(r);
        changed++;
      }
      if (data.length < 200) break;
    }
    try { localStorage.setItem(key, since); } catch (e) {}
    const t = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    setCloud(`Sincronizado a las ${t}`);
    if (changed) {
      renderMapRoutes();
      if (view === 'list') renderList();
      else if (view === 'detail' && curId && !byId(curId)) renderList();
    }
    if (manual) toast(changed ? `${changed} cambios recibidos` : 'Todo al día');
  } catch (e) {
    console.warn('sync', e);
    setCloud('No se pudo sincronizar');
    if (manual) toast(authMsg(e), 5000);
  } finally {
    nube.busy = false;
    if (nube.again) { nube.again = false; kick(); }
  }
}
if (nube.sb) {
  nube.sb.auth.onAuthStateChange((ev, session) => {
    const was = nube.user && nube.user.id;
    nube.user = session ? session.user : null;
    if (nube.user && nube.user.id !== was) {
      if (ev === 'SIGNED_IN') toast('Sesión iniciada');
      if (nube.ready) setTimeout(() => sync(false), 0);
    }
    if (view === 'list') renderList();
  });
  addEventListener('online', () => kick());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') kick(); });
}

/* ---------- tiempo (Open-Meteo) ---------- */
const WX = [[0, 'despejado'], [2, 'poco nuboso'], [3, 'nublado'], [48, 'niebla'], [57, 'llovizna'], [67, 'lluvia'], [77, 'nieve'], [82, 'chubascos'], [99, 'tormenta']];
async function weather() {
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${HOME[0]}&longitude=${HOME[1]}&current=temperature_2m,weather_code,wind_speed_10m&timezone=Europe%2FMadrid`);
    if (!r.ok) return;
    const c = (await r.json()).current;
    const txt = (WX.find(([n]) => c.weather_code <= n) || [0, ''])[1];
    const el = $('#wx');
    el.innerHTML = `${Math.round(c.temperature_2m)} °C <small>· ${esc(txt)} · viento ${Math.round(c.wind_speed_10m)} km/h</small>`;
    el.hidden = false;
  } catch (e) {}
}
weather(); setInterval(weather, 30 * 60 * 1000);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
})();
