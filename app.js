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
  return Object.assign({ base: 'osm', ov: [], showAll: true, lastType: 'bici', view: null }, p);
})();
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
const strip = r => ({ id: r.id, name: r.name, type: r.type, points: r.points, source: r.source, created: r.created });
const store = r => DB.put(strip(r));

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
        : `<input name="${f.id}" value="${esc(f.value || '')}" autocomplete="off" enterkeyhint="done">`}</label>`).join('')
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

/* ---------- mapa ---------- */
const map = L.map('map', { zoomControl: false, attributionControl: true, tap: false })
  .setView(prefs.view ? [prefs.view[0], prefs.view[1]] : HOME, prefs.view ? prefs.view[2] : 13);
map.attributionControl.setPrefix(false);

const OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const BASES = {
  osm: { n: 'Mapa (OpenStreetMap)', d: 'Calles y caminos, el más detallado',
    l: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 19, crossOrigin: true, attribution: OSM }) },
  cyclosm: { n: 'Bici (CyclOSM)', d: 'Carriles bici, pistas y tipo de firme',
    l: L.tileLayer('https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png', { subdomains: 'abc', maxZoom: 20, attribution: 'CyclOSM | ' + OSM }) },
  topo: { n: 'Topográfico (OpenTopoMap)', d: 'Curvas de nivel, ideal para monte',
    l: L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { subdomains: 'abc', maxZoom: 19, maxNativeZoom: 17, attribution: 'OpenTopoMap (CC-BY-SA) | ' + OSM }) },
  orto: { n: 'Ortofoto (PNOA · IGN)', d: 'Foto aérea de alta resolución',
    l: L.tileLayer('https://www.ign.es/wmts/pnoa-ma?request=GetTile&service=WMTS&VERSION=1.0.0&Layer=OI.OrthoimageCoverage&Style=default&Format=image/jpeg&TileMatrixSet=GoogleMapsCompatible&TileMatrix={z}&TileRow={y}&TileCol={x}',
      { maxZoom: 20, attribution: 'PNOA © <a href="https://www.ign.es">IGN</a>' }) }
};
const OVERLAYS = {
  bike: { n: 'Rutas ciclistas señalizadas', l: L.tileLayer('https://tile.waymarkedtrails.org/cycling/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 18, opacity: .8, attribution: '<a href="https://waymarkedtrails.org">Waymarked Trails</a>' }) },
  hike: { n: 'Senderos GR / PR', l: L.tileLayer('https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 18, opacity: .8, attribution: '<a href="https://waymarkedtrails.org">Waymarked Trails</a>' }) }
};
function setBase(k) {
  if (!BASES[k]) k = 'osm';
  Object.values(BASES).forEach(b => map.removeLayer(b.l));
  BASES[k].l.addTo(map).bringToBack();
  prefs.base = k; savePrefs();
}
function setOverlay(k, on) {
  const o = OVERLAYS[k]; if (!o) return;
  if (on) o.l.addTo(map); else map.removeLayer(o.l);
  prefs.ov = Object.keys(OVERLAYS).filter(x => map.hasLayer(OVERLAYS[x].l)); savePrefs();
}
setBase(prefs.base);
prefs.ov.forEach(k => setOverlay(k, true));
map.on('moveend', () => { const c = map.getCenter(); prefs.view = [+c.lat.toFixed(5), +c.lng.toFixed(5), map.getZoom()]; savePrefs(); });

/* ---------- rutas en memoria y en el mapa ---------- */
let routes = [];
let curId = null;
const routeLayer = L.layerGroup().addTo(map);
const selLayer = L.layerGroup().addTo(map);
const lines = new Map();

function hydrate(r) {
  r.st = stats(r.points);
  r.date = (r.points.find(p => p[3]) || [])[3] || r.created;
  return r;
}
const byId = id => routes.find(r => r.id === id);

function renderMapRoutes() {
  routeLayer.clearLayers(); lines.clear(); selLayer.clearLayers();
  routes.forEach(r => {
    if (!prefs.showAll && r.id !== curId) return;
    const sel = r.id === curId;
    const pl = L.polyline(r.points.map(p => [p[0], p[1]]), {
      color: TYPES[r.type].c, weight: sel ? 6 : 4, opacity: curId && !sel ? .35 : .85, bubblingMouseEvents: false
    });
    pl.on('click', e => { if (draw.on) return queueWp(e.latlng); if (!rec.on) openDetail(r.id); });
    pl.addTo(routeLayer); lines.set(r.id, pl);
  });
  const r = curId && byId(curId);
  if (r) {
    lines.get(r.id).bringToFront();
    const pin = (p, c) => L.marker([p[0], p[1]], { interactive: false, icon: L.divIcon({ className: 'pin', iconSize: [16, 16], html: '' }) })
      .addTo(selLayer).getElement().style.background = c;
    pin(r.points[0], '#2a9d4b');
    pin(r.points[r.points.length - 1], '#d7263d');
  }
}

function fitRoute(r) {
  const b = L.latLngBounds(r.points.map(p => [p[0], p[1]]));
  const sh = $('#sheet'), bar = $('#bar').offsetHeight;
  const wide = innerWidth >= 900;
  map.fitBounds(b, {
    paddingTopLeft: [wide ? sh.offsetWidth + 32 : 24, 70],
    paddingBottomRight: [wide ? 70 : 24, wide ? bar + 30 : sh.offsetHeight + bar + 24],
    maxZoom: 17
  });
}

async function addRoute({ name, type, points, source }) {
  const r = hydrate({ id: uid(), name: name || 'Ruta sin nombre', type: TYPES[type] ? type : 'otro', points, source, created: Date.now() });
  await store(r);
  routes.push(r);
  return r;
}

/* ---------- panel ---------- */
const sheet = $('#sheet'), body = $('#sheetBody');
let view = null;
function openSheet(html, v) { body.innerHTML = html; sheet.classList.add('open'); sheet.scrollTop = 0; view = v; setBarOn(); }
function closeSheet() {
  sheet.classList.remove('open'); view = null;
  if (curId) { curId = null; renderMapRoutes(); hover(null); }
  setBarOn();
}
function setBarOn() {
  $('#bRoutes').classList.toggle('on', view === 'list' || view === 'detail');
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
    <div class="sum">
      <div><b>${nf(km, km < 100 ? 1 : 0)}</b><span>km en ${year}</span></div>
      <div><b>${nf(up)}</b><span>m de desnivel +</span></div>
      <div><b>${ys.length}</b><span>salidas</span></div>
    </div>
    <div class="chips">${chips.map(([k, n]) => `<button class="chip${filter === k ? ' on' : ''}" data-filter="${k}">${esc(n)}</button>`).join('')}</div>
    ${rs.length ? `<ul class="list">${rs.map(r => `<li><button data-open="${r.id}">
        <i style="background:${TYPES[r.type].c}"></i>
        <span class="nm">${esc(r.name)}</span>
        <span class="meta">${fmtDate(r.date)} · ${fmtDist(r.st.dist)} · ${nf(r.st.up)} m+</span></button></li>`).join('')}</ul>`
      : `<p class="empty">${routes.length ? 'No hay rutas de este tipo.' : 'Aún no tienes rutas. Graba una, dibújala sobre el mapa o importa un GPX de Strava, Garmin o Wikiloc.'}</p>`}
    <div class="row">
      <button class="btn" data-act="import">Importar GPX</button>
      <button class="btn" data-act="backup">Copia de seguridad</button>
      <button class="btn" data-act="restore">Restaurar copia</button>
    </div>
    <p class="note">Tus rutas se guardan solo en este dispositivo. Haz una copia de seguridad de vez en cuando.</p>`, 'list');
}

function openDetail(id) {
  const r = byId(id); if (!r) return;
  curId = id; renderMapRoutes();
  const st = r.st, run = r.type === 'correr' || r.type === 'monte';
  const spd = st.mov ? st.dist / st.mov : (st.dur ? st.dist / st.dur : null);
  openSheet(`
    <div class="sh"><button class="back" data-act="list">‹ Rutas</button><button class="x" data-act="close" aria-label="Cerrar">×</button></div>
    <h2 class="rn">${esc(r.name)}</h2>
    <p class="sub"><span>${fmtDate(r.date, true)}</span>
      <select id="typeSel" aria-label="Tipo">${typeOptions().map(([k, n]) => `<option value="${k}"${k === r.type ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></p>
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
  $('#typeSel').onchange = async e => { r.type = e.target.value; await store(r); prefs.lastType = r.type; savePrefs(); openDetail(r.id); };
  setupProfile(r);
  requestAnimationFrame(() => fitRoute(r));
}

function openLayers() {
  openSheet(`
    <div class="sh"><h2>Capas</h2><button class="x" data-act="close" aria-label="Cerrar">×</button></div>
    <h3>Mapa base</h3>
    ${Object.entries(BASES).map(([k, b]) => `<label class="opt"><input type="radio" name="base" value="${k}"${prefs.base === k ? ' checked' : ''}><span>${esc(b.n)}<small>${esc(b.d)}</small></span></label>`).join('')}
    <h3>Superposiciones</h3>
    ${Object.entries(OVERLAYS).map(([k, o]) => `<label class="opt"><input type="checkbox" name="ov" value="${k}"${prefs.ov.includes(k) ? ' checked' : ''}><span>${esc(o.n)}</span></label>`).join('')}
    <label class="opt"><input type="checkbox" name="showAll"${prefs.showAll ? ' checked' : ''}><span>Mostrar todas mis rutas en el mapa</span></label>
    <p class="note">Las zonas del mapa OpenStreetMap que ya has visto quedan guardadas y se pueden ver sin cobertura.</p>`, 'layers');
}

body.addEventListener('change', e => {
  const t = e.target;
  if (t.name === 'base') setBase(t.value);
  else if (t.name === 'ov') setOverlay(t.value, t.checked);
  else if (t.name === 'showAll') { prefs.showAll = t.checked; savePrefs(); renderMapRoutes(); }
});

body.addEventListener('click', async e => {
  const b = e.target.closest('[data-act],[data-open],[data-filter]');
  if (!b) return;
  if (b.dataset.open) return openDetail(b.dataset.open);
  if (b.dataset.filter) { filter = b.dataset.filter; return renderList(); }
  const r = curId && byId(curId);
  switch (b.dataset.act) {
    case 'close': return closeSheet();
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
      await DB.del(r.id);
      routes = routes.filter(x => x.id !== r.id);
      curId = null; renderMapRoutes(); renderList(); toast('Ruta borrada');
      return;
    }
  }
});

/* ---------- perfil de altitud ---------- */
let hoverMk = null;
function hover(p) {
  if (!p) { if (hoverMk) { map.removeLayer(hoverMk); hoverMk = null; } return; }
  if (!hoverMk) hoverMk = L.circleMarker([p[0], p[1]], { radius: 7, color: '#fff', weight: 3, fillColor: '#14213d', fillOpacity: 1, interactive: false }).addTo(map);
  else hoverMk.setLatLng([p[0], p[1]]);
}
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
    const c = TYPES[r.type].c;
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
          const r = hydrate({ id: o.id, name: o.name, type: TYPES[o.type] ? o.type : 'otro', points: o.points, source: o.source, created: o.created || Date.now() });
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
let me = null, meAcc = null, follow = false, watchId = null, firstFix = false;
const geoErr = err => err.code === 1
  ? 'Permiso de ubicación denegado. En el iPhone: Ajustes › Privacidad › Localización › Sitios web de Safari › Al usar la app.'
  : 'No se pudo obtener la ubicación. Prueba al aire libre.';
function showMe(p) {
  const ll = [p.coords.latitude, p.coords.longitude];
  if (!me) {
    me = L.marker(ll, { icon: L.divIcon({ className: 'me', iconSize: [18, 18] }), interactive: false, zIndexOffset: 1000 }).addTo(map);
    meAcc = L.circle(ll, { radius: p.coords.accuracy, interactive: false, stroke: false, fillColor: '#1f6feb', fillOpacity: .12 }).addTo(map);
  } else { me.setLatLng(ll); meAcc.setLatLng(ll).setRadius(p.coords.accuracy); }
  if (follow) map.panTo(ll);
}
function ensureWatch() {
  if (watchId != null) return true;
  if (!navigator.geolocation) { toast('Este dispositivo no permite usar la ubicación'); return false; }
  watchId = navigator.geolocation.watchPosition(p => {
    showMe(p);
    if (!firstFix) { firstFix = true; if (follow) map.setView([p.coords.latitude, p.coords.longitude], Math.max(map.getZoom(), 16)); }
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
  if (me) map.setView(me.getLatLng(), Math.max(map.getZoom(), 16));
  else toast('Buscando tu ubicación…');
};
map.on('dragstart', () => setFollow(false));

/* ---------- grabar ---------- */
const rec = { on: false, paused: false, type: 'bici', pts: [], acc: 0, t0: 0, dist: 0, line: null, lock: null, timer: null, tick: 0 };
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
  rec.line = L.polyline(pts.map(p => [p[0], p[1]]), { color: TYPES[type].c, weight: 6, interactive: false }).addTo(map);
  $('#rSl').textContent = type === 'correr' || type === 'monte' ? 'ritmo medio' : 'km/h media';
  $('#rPause').textContent = 'Pausa';
  $('#rMsg').textContent = me ? 'Grabando' : 'Buscando señal GPS…';
  mode('rec'); setFollow(true); wake();
  if (me) map.setView(me.getLatLng(), Math.max(map.getZoom(), 16));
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
  rec.line.addLatLng([pt[0], pt[1]]);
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
  if (rec.line) map.removeLayer(rec.line);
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
const draw = { on: false, wps: [], segs: [], mks: [], line: null, q: Promise.resolve(), busy: 0 };
function drawPts() { const out = []; draw.segs.forEach((s, i) => out.push(...(i ? s.slice(1) : s))); return out; }
function updDraw(msg) {
  const pts = drawPts();
  draw.line.setLatLngs(pts.map(p => [p[0], p[1]]));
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
  draw.mks.push(L.circleMarker(ll, { radius: 6, color: '#fff', weight: 2, fillColor: '#1f6feb', fillOpacity: 1, interactive: false }).addTo(map));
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
  Object.assign(draw, { on: true, wps: [], segs: [], mks: [], q: Promise.resolve(), busy: 0 });
  $('#dProf').value = prefs.lastType === 'bici' ? 'bici' : 'pie';
  draw.line = L.polyline([], { color: '#1f6feb', weight: 5, interactive: false }).addTo(map);
  mode('draw'); updDraw();
}
function endDraw() {
  draw.on = false;
  if (draw.line) map.removeLayer(draw.line);
  draw.mks.forEach(m => map.removeLayer(m));
  mode(null);
}
$('#bDraw').onclick = () => { if (!rec.on) startDraw(); };
$('#dUndo').onclick = () => {
  if (draw.busy || !draw.wps.length) return;
  draw.wps.pop();
  const m = draw.mks.pop(); if (m) map.removeLayer(m);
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
$('#bRoutes').onclick = () => (view === 'list' || view === 'detail') ? closeSheet() : renderList();
$('#bLayers').onclick = () => view === 'layers' ? closeSheet() : openLayers();
$('#bImport').onclick = () => $('#file').click();
map.on('click', e => {
  if (draw.on) return queueWp(e.latlng);
  if (view) closeSheet();
});

/* ---------- arranque ---------- */
(async () => {
  try { routes = (await DB.all()).map(hydrate); }
  catch (e) { toast('No se pudo abrir el almacenamiento del navegador'); }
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

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
})();
