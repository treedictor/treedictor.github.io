/* Treedictor prototype: map page.
   Own data (from the HPC, published to the 'data' branch and copied into data/ at deployment):
     data/risk_2023.pmtiles  vector tiles (layer 'risk', zoom 4-10), read by byte ranges (only the visible tiles load);
                             2 km cells: cls (1 = top 1 %, 2 = 1-5 %, 3 = 5-10 %, 4 = 10-20 %, 5 = rest),
                             pct (risk percentile among cells), n (sample points), obs (points with primary loss 2023),
                             prim (share of points that were primary forest at the start of 2023)
     data/mask_sk.geojson    world minus mainland Sumatra and Kalimantan (focus mask, Claude_224)
     data/meta.json          model, data vintage, build date
   Context layers: Global Forest Watch / Global Nature Watch tile caches (data-api.globalforestwatch.org). Some GFW
   rasters are value-encoded PNGs (tree cover loss: blue = loss year - 2000, red = intensity; integrated alerts:
   red * 256 + green = days since 2014-12-31, blue = (confidence + 1) * 100 + intensity); they are decoded and
   recoloured in the browser through the 'gfwdecode://' protocol below.
   Preview without local data: add ?data=https://treedictor.github.io/data/ to the address. */
(function () {
  const DATA = new URLSearchParams(location.search).get('data') || new URL('data/', location.href).href;
  const pm = new pmtiles.Protocol();
  maplibregl.addProtocol('pmtiles', pm.tile);
  const GFW = 'https://tiles.globalforestwatch.org/';
  const CLASSES = [
    { cls: 1, label: 'Top 1 % of cells', color: '#7f1d1d' },
    { cls: 2, label: '1–5 %', color: '#b91c1c' },
    { cls: 3, label: '5–10 %', color: '#ef4444' },
    { cls: 4, label: '10–20 %', color: '#fca5a5' },
    { cls: 5, label: 'Lower 80 %', color: '#e7ece4' }
  ];

  // ---- colours for decoded rasters ----
  const LOSS_Y0 = 2001, LOSS_Y1 = 2025;
  const LOSS_STOPS = [[2001, [68, 1, 84]], [2007, [59, 82, 139]], [2013, [33, 145, 140]], [2019, [94, 201, 98]],
                      [2025, [253, 231, 37]]];                    // viridis: early = dark purple, recent = yellow
  function lossColor(y) {
    for (let k = 1; k < LOSS_STOPS.length; k++) {
      const [y0, c0] = LOSS_STOPS[k - 1], [y1, c1] = LOSS_STOPS[k];
      if (y <= y1) { const t = Math.max(0, (y - y0) / (y1 - y0)); return c0.map((v, j) => Math.round(v + t * (c1[j] - v))); }
    }
    return LOSS_STOPS[LOSS_STOPS.length - 1][1];
  }
  const LOSS_LUT = [];
  for (let b = 0; b < 256; b++) LOSS_LUT.push(lossColor(2000 + b));
  const ALERT_DAYS_CUTOFF = (Date.now() - Date.UTC(2014, 11, 31)) / 86400000 - 365;     // last 12 months only

  const DECODERS = {
    loss(d, z) {
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], b = d[i + 2];
        if (d[i + 3] === 0 || r === 0 || b < LOSS_Y0 - 2000 || b > LOSS_Y1 - 2000) { d[i + 3] = 0; continue; }
        const c = LOSS_LUT[b];
        d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
        d[i + 3] = z >= 12 ? 235 : Math.min(235, 90 + r * 8);
      }
    },
    gain(d, z) {
      // blue channel = gain intensity (share of the pixel with gain at coarse zooms): transparency follows it
      for (let i = 0; i < d.length; i += 4) {
        const b = d[i + 2];
        if (d[i + 3] > 0 && b > 0) {
          d[i] = 20; d[i + 1] = 184; d[i + 2] = 166; d[i + 3] = z >= 12 ? 220 : Math.min(220, 20 + b * 4);
        } else d[i + 3] = 0;
      }
    },
    primary(d) {
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] + d[i + 1] + d[i + 2] === 0) d[i + 3] = 0;
        else { d[i] = 21; d[i + 1] = 101; d[i + 2] = 52; d[i + 3] = 175; }
      }
    },
    alerts(d) {
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        // days since 2014-12-31 = red * 256 + green (checked 2026-12-12: newest alert 2026-12-10 for the
        // 2026-12-12 data version; red * 255 would end in late November)
        const days = d[i] * 256 + d[i + 1];
        const conf = Math.floor(d[i + 2] / 100) - 1;           // 0 low, 1 high, 2 highest
        if (days < ALERT_DAYS_CUTOFF || conf < 0) { d[i + 3] = 0; continue; }
        if (conf >= 1) { d[i] = 214; d[i + 1] = 0; d[i + 2] = 110; d[i + 3] = 235; }
        else { d[i] = 244; d[i + 1] = 143; d[i + 2] = 186; d[i + 3] = 140; }
      }
    }
  };

  // ---- minimal PNG decoder (8-bit RGB/RGBA/palette, non-interlaced): exact values, no premultiplied alpha ----
  async function inflate(bytes) {
    const ds = new DecompressionStream('deflate');
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }
  async function decodePNG(buf) {
    const v = new DataView(buf), u8 = new Uint8Array(buf);
    let p = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0, plte = null, trns = null;
    const idat = [];
    while (p < u8.length) {
      const len = v.getUint32(p), t = String.fromCharCode(...u8.subarray(p + 4, p + 8));
      const body = u8.subarray(p + 8, p + 8 + len);
      if (t === 'IHDR') { w = v.getUint32(p + 8); h = v.getUint32(p + 12); depth = u8[p + 16]; type = u8[p + 17]; interlace = u8[p + 20]; }
      else if (t === 'PLTE') plte = body;
      else if (t === 'tRNS') trns = body;
      else if (t === 'IDAT') idat.push(body);
      else if (t === 'IEND') break;
      p += 12 + len;
    }
    if (depth !== 8 || interlace !== 0 || ![2, 3, 6].includes(type)) return null;
    const ch = type === 6 ? 4 : type === 2 ? 3 : 1;
    const raw = await inflate(new Blob(idat));
    const stride = w * ch, cur = new Uint8Array(stride), prev = new Uint8Array(stride);
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      for (let x = 0; x < stride; x++) {
        const a = x >= ch ? cur[x - ch] : 0, b = prev[x], c = x >= ch ? prev[x - ch] : 0;
        let val = row[x];
        if (f === 1) val += a; else if (f === 2) val += b; else if (f === 3) val += (a + b) >> 1;
        else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
                            val += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        cur[x] = val & 255;
      }
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        if (type === 6) { out[o] = cur[x * 4]; out[o + 1] = cur[x * 4 + 1]; out[o + 2] = cur[x * 4 + 2]; out[o + 3] = cur[x * 4 + 3]; }
        else if (type === 2) { out[o] = cur[x * 3]; out[o + 1] = cur[x * 3 + 1]; out[o + 2] = cur[x * 3 + 2]; out[o + 3] = 255; }
        else { const k = cur[x]; out[o] = plte[k * 3]; out[o + 1] = plte[k * 3 + 1]; out[o + 2] = plte[k * 3 + 2];
               out[o + 3] = trns && k < trns.length ? trns[k] : 255; }
      }
      prev.set(cur);
    }
    return { w, h, data: out };
  }
  let EMPTY = null;
  async function emptyTile() {
    if (!EMPTY) EMPTY = await (await new OffscreenCanvas(256, 256).convertToBlob({ type: 'image/png' })).arrayBuffer();
    return EMPTY.slice(0);
  }
  const DECODE_SRC = {
    loss: GFW + 'umd_tree_cover_loss/latest/tcd_30/{z}/{x}/{y}.png',
    gain: GFW + 'umd_tree_cover_gain/v1.2/tcd_30/{z}/{x}/{y}.png',
    primary: GFW + 'umd_regional_primary_forest_2001/v201901/default/{z}/{x}/{y}.png',
    alerts: GFW + 'gfw_integrated_alerts/latest/default/{z}/{x}/{y}.png'
  };
  maplibregl.addProtocol('gfwdecode', async (params, abort) => {
    const [, kind, z, x, y] = params.url.match(/^gfwdecode:\/\/([a-z]+)\/(\d+)\/(\d+)\/(\d+)/);
    const res = await fetch(DECODE_SRC[kind].replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal: abort.signal });
    if (!res.ok) return { data: await emptyTile() };
    const img = await decodePNG(await res.arrayBuffer());
    if (!img) return { data: await emptyTile() };
    DECODERS[kind](img.data, Number(z));
    const cv = new OffscreenCanvas(img.w, img.h);
    cv.getContext('2d').putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
    return { data: await (await cv.convertToBlob({ type: 'image/png' })).arrayBuffer() };
  });

  // ---- context layers (drawn below the risk cells; mills above) ----
  const SRC_GNW = ', accessed through Global Nature Watch';
  const CONTEXT = [
    { id: 'tc2000', label: 'Tree cover 2000 (≥ 30 % canopy)', kind: 'raster',
      tiles: GFW + 'umd_tree_cover_density_2000/v1.8/tcd_30/{z}/{x}/{y}.png', opacity: 0.55,
      legend: '<span class="swatch" style="background:#97bd3d"></span>Hansen/UMD',
      attribution: 'Tree cover 2000: Hansen/UMD/Google/USGS/NASA' + SRC_GNW + ' (CC BY 4.0)' },
    { id: 'primary', label: 'Primary forest 2001', kind: 'raster', tiles: 'gfwdecode://primary/{z}/{x}/{y}', opacity: 0.8,
      legend: '<span class="swatch" style="background:#156534"></span>Turubanova et al. 2018 (UMD)',
      attribution: 'Primary forest 2001: Turubanova et al. 2018, UMD' + SRC_GNW },
    { id: 'gain', label: 'Tree cover gain 2000–2020', kind: 'raster', tiles: 'gfwdecode://gain/{z}/{x}/{y}', opacity: 0.9,
      legend: '<span class="swatch" style="background:#14b8a6"></span>Hansen/UMD',
      attribution: 'Tree cover gain: Hansen/UMD/Google/USGS/NASA' + SRC_GNW + ' (CC BY 4.0)' },
    { id: 'loss', label: `Tree cover loss ${LOSS_Y0}–${LOSS_Y1}, by year`, kind: 'raster', tiles: 'gfwdecode://loss/{z}/{x}/{y}',
      opacity: 0.95, legend: '<span class="grad-box"><span class="gradient"></span><span class="grad-labels"><span>' +
      LOSS_Y0 + '</span><span>' + Math.round((LOSS_Y0 + LOSS_Y1) / 2) + '</span><span>' + LOSS_Y1 + '</span></span></span>',
      attribution: 'Tree cover loss: Hansen/UMD/Google/USGS/NASA' + SRC_GNW + ' (CC BY 4.0)' },
    { id: 'alerts', label: 'Integrated deforestation alerts, last 12 months', kind: 'raster',
      tiles: 'gfwdecode://alerts/{z}/{x}/{y}', opacity: 1,
      legend: '<span class="swatch" style="background:#d6006e"></span>high confidence ' +
              '<span class="swatch" style="background:#f48fba;margin-left:6px"></span>low',
      attribution: 'Integrated deforestation alerts (GLAD-L, GLAD-S2, RADD)' + SRC_GNW + ' (CC BY 4.0)' },
    { id: 'wdpa', label: 'Protected areas (WDPA)', kind: 'vector', layer: 'wdpa_protected_areas',
      tiles: GFW + 'wdpa_protected_areas/v202512/default/{z}/{x}/{y}.pbf',
      legend: '<span class="swatch" style="background:rgba(217,119,6,.25);border:1.5px solid #d97706"></span>UNEP-WCMC/IUCN',
      attribution: 'Protected areas: UNEP-WCMC & IUCN, World Database on Protected Areas (Protected Planet terms)' + SRC_GNW },
    { id: 'palm', label: 'Oil palm concessions', kind: 'vector', layer: 'gfw_oil_palm',
      tiles: GFW + 'gfw_oil_palm/v2025/default/{z}/{x}/{y}.pbf',
      legend: '<span class="swatch" style="background:rgba(133,77,14,.15);border:1.5px dashed #854d0e"></span>GFW compilation',
      attribution: 'Oil palm concessions: Global Forest Watch compilation; Indonesia: Ministry of Forestry 2012, ' +
                   'view only (not CC BY)' + SRC_GNW },
    { id: 'mills', label: 'Palm oil mills (Universal Mill List)', kind: 'vector', layer: 'gfw_universal_mill_list',
      tiles: GFW + 'gfw_universal_mill_list/v202508/default/{z}/{x}/{y}.pbf',
      legend: '<span class="dot"></span>WRI and partners',
      attribution: 'Universal Mill List: World Resources Institute, Rainforest Alliance, Proforest, Daemeter, Trase, ' +
                   'Earthworm, Auriga, CIFOR, Transitions, J. Benedict, R. Heilmayr, K. Carlson' + SRC_GNW + ' (CC BY 4.0)' }
  ];

  // ---- panel ----
  const CLASSES25 = [{ label: 'Top 1 % of forest', color: '#7f1d1d' }, { label: '1–5 %', color: '#dc2626' },
                     { label: '5–10 %', color: '#fca5a5' }];
  document.getElementById('legend25').innerHTML = CLASSES25.map(c =>
    `<div class="legend-row"><span class="swatch" style="background:${c.color}"></span>${c.label}</div>`).join('');
  document.getElementById('legend').innerHTML = CLASSES.map(c =>
    `<div class="legend-row"><span class="swatch" style="background:${c.color}"></span>${c.label}</div>`).join('');
  const ctxEl = document.getElementById('context-layers');
  ctxEl.innerHTML = CONTEXT.map(c => `<label><input type="checkbox" data-ctx="${c.id}"> ${c.label}</label>` +
    `<div class="ctx-legend">${c.legend}</div>`).join('');

  const map = new maplibregl.Map({
    container: 'map',
    style: 'https://tiles.openfreemap.org/styles/positron',
    center: [107.5, -0.3],
    zoom: 5,
    minZoom: 4.5,                                   // no further out: 2 km cells would shrink below a pixel
    maxBounds: [[85, -16], [130, 14]],              // keep the view around Sumatra and Kalimantan
    attributionControl: { compact: true }
  });
  window.treedictorMap = map;                       // handle for debugging in the browser console
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

  const metaEl = document.getElementById('meta');
  fetch(DATA + 'risk_2025_meta.json').then(r => r.ok ? r.json() : null).then(m => {
    metaEl.textContent = m ? `Model: ${m.model}. Data up to ${m.data_until}; built ${m.built}. Tested on 2024 over all ` +
      `forest: the riskiest 5 % caught ${Math.round(100 * m.validation_2024_wall_to_wall.top5)} % of primary-forest loss.`
      : 'No data published yet.';
  }).catch(() => { metaEl.textContent = 'No data published yet.'; });

  const show = (ids, on) => ids.forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
  const CTX_LAYERS = {};

  map.on('load', () => {

    // context rasters and polygons (below the risk cells)
    CONTEXT.forEach(c => {
      const sid = 'ctx-' + c.id;
      if (c.kind === 'raster') {
        map.addSource(sid, { type: 'raster', tiles: [c.tiles], tileSize: 256, maxzoom: 12, attribution: c.attribution });
        map.addLayer({ id: sid, type: 'raster', source: sid, layout: { visibility: 'none' },
                       paint: { 'raster-opacity': c.opacity } });
        CTX_LAYERS[c.id] = [sid];
      } else if (c.id !== 'mills') {
        map.addSource(sid, { type: 'vector', tiles: [c.tiles], maxzoom: 12, attribution: c.attribution });
        const col = c.id === 'wdpa' ? '#d97706' : '#854d0e';
        map.addLayer({ id: sid + '-fill', type: 'fill', source: sid, 'source-layer': c.layer, layout: { visibility: 'none' },
                       paint: { 'fill-color': col, 'fill-opacity': c.id === 'wdpa' ? 0.18 : 0.1 } });
        map.addLayer({ id: sid + '-line', type: 'line', source: sid, 'source-layer': c.layer, layout: { visibility: 'none' },
                       paint: { 'line-color': col, 'line-width': 1.3, ...(c.id === 'palm' ? { 'line-dasharray': [3, 2] } : {}) } });
        CTX_LAYERS[c.id] = [sid + '-fill', sid + '-line'];
      }
    });

    // own forecast 2025: every forest pixel, riskiest 10 % (raster PMTiles, zoom 5-13; stretched beyond)
    map.addSource('risk25', { type: 'raster', url: 'pmtiles://' + DATA + 'risk_2025.pmtiles', tileSize: 256 });
    map.addLayer({ id: 'risk25', type: 'raster', source: 'risk25',
                   paint: { 'raster-resampling': 'nearest', 'raster-opacity': 0.95 } });

    // 2023 backtest at the sample cells
    map.addSource('risk', { type: 'vector', url: 'pmtiles://' + DATA + 'risk_2023.pmtiles' });
    const color = ['match', ['get', 'cls']];
    CLASSES.forEach(c => color.push(c.cls, c.color));
    color.push('#e7ece4');
    map.addLayer({ id: 'risk-fill', type: 'fill', source: 'risk', 'source-layer': 'risk',
                   paint: { 'fill-color': color, 'fill-opacity': ['case', ['==', ['get', 'cls'], 5], 0.45, 0.85] } });
    // outline of the top classes, so that 2 km cells stay visible when zoomed out (thicker at low zoom)
    map.addLayer({ id: 'risk-outline', type: 'line', source: 'risk', 'source-layer': 'risk', filter: ['<=', ['get', 'cls'], 3],
                   paint: { 'line-color': color, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.2, 7, 1, 9, 0.3] } });
    // observed primary-forest loss 2023: solid blue cells with a white halo (visible on any background)
    const obsFilter = ['>', ['get', 'obs'], 0];
    map.addLayer({ id: 'obs-halo', type: 'line', source: 'risk', 'source-layer': 'risk', filter: obsFilter,
                   layout: { visibility: 'none' },
                   paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 5, 8, 4, 11, 3] } });
    map.addLayer({ id: 'obs-fill', type: 'fill', source: 'risk', 'source-layer': 'risk', filter: obsFilter,
                   layout: { visibility: 'none' }, paint: { 'fill-color': '#1d4ed8', 'fill-opacity': 0.95 } });
    map.addLayer({ id: 'obs-line', type: 'line', source: 'risk', 'source-layer': 'risk', filter: obsFilter,
                   layout: { visibility: 'none' },
                   paint: { 'line-color': '#1d4ed8', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 3, 8, 2, 11, 1] } });

    // mills on top of the cells
    const mills = CONTEXT.find(c => c.id === 'mills');
    map.addSource('ctx-mills', { type: 'vector', tiles: [mills.tiles], maxzoom: 12, attribution: mills.attribution });
    map.addLayer({ id: 'ctx-mills', type: 'circle', source: 'ctx-mills', 'source-layer': mills.layer,
                   layout: { visibility: 'none' },
                   paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 2.5, 8, 4.5, 12, 7],
                            'circle-color': '#111827', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.2 } });
    CTX_LAYERS.mills = ['ctx-mills'];

    // focus mask: everything outside mainland Sumatra and Kalimantan in dark grey
    // tolerance 0: no per-tile simplification. Simplified rings overlapped at some zooms, and the overlap showed as a
    // darker line between Sumatra and Kalimantan under the semi-transparent fill (the file is already simplified).
    map.addSource('mask', { type: 'geojson', data: DATA + 'mask_sk.geojson', tolerance: 0 });
    map.addLayer({ id: 'mask', type: 'fill', source: 'mask', paint: { 'fill-color': '#1f2937', 'fill-opacity': 0.8,
                                                                         'fill-antialias': false } });   // no seams between mask pieces

    // toggles
    document.getElementById('toggle-risk25').addEventListener('change', e => show(['risk25'], e.target.checked));
    document.getElementById('toggle-risk').addEventListener('change', e => show(['risk-fill', 'risk-outline'], e.target.checked));
    document.getElementById('toggle-obs').addEventListener('change', e => show(['obs-halo', 'obs-fill', 'obs-line'], e.target.checked));
    ctxEl.querySelectorAll('input[data-ctx]').forEach(el => el.addEventListener('change', e =>
      show(CTX_LAYERS[e.target.dataset.ctx], e.target.checked)));
    // apply boxes ticked or unticked before the map finished loading
    show(['risk25'], document.getElementById('toggle-risk25').checked);
    show(['risk-fill', 'risk-outline'], document.getElementById('toggle-risk').checked);
    show(['obs-halo', 'obs-fill', 'obs-line'], document.getElementById('toggle-obs').checked);
    ctxEl.querySelectorAll('input[data-ctx]').forEach(el => show(CTX_LAYERS[el.dataset.ctx], el.checked));

    // popups: the topmost clickable feature
    const CLICK = ['ctx-mills', 'obs-fill', 'risk-fill', 'ctx-palm-fill', 'ctx-wdpa-fill'];
    const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    map.on('click', e => {
      const layers = CLICK.filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
      const f = map.queryRenderedFeatures(e.point, { layers })[0];
      if (!f) return;
      const p = f.properties;
      let html;
      if (f.layer.id === 'ctx-mills') {
        html = `<strong>${esc(p.mill_name)}</strong><br>Company: ${esc(p.parent_com)}<br>RSPO: ${esc(p.rspo_statu)}<br>` +
               `${esc(p.district)}, ${esc(p.province)}<br><span class="ci">Universal Mill List</span>`;
      } else if (f.layer.id === 'ctx-palm-fill') {
        html = `<strong>${esc(p.conc_name || 'Oil palm concession')}</strong><br>Company: ${esc(p.company)}<br>` +
               `Group: ${esc(p.comp_group)}<br><span class="ci">Source: ${esc(p.source)} ${esc(p.source_yr)}</span>`;
      } else if (f.layer.id === 'ctx-wdpa-fill') {
        html = `<strong>${esc(p.name_eng || p.name)}</strong><br>${esc(p.desig_eng || p.desig)}` +
               (p.iucn_cat ? `<br>IUCN category: ${esc(p.iucn_cat)}` : '');
      } else {
        const c = CLASSES.find(x => x.cls === Number(p.cls));
        html = `<strong>${c ? c.label : ''}</strong><br>Risk percentile: ${Number(p.pct).toFixed(1)}<br>` +
               `Sample points: ${p.n} (primary forest at start: ${Math.round(100 * Number(p.prim))} %)<br>` +
               `Points with primary-forest loss in 2023: ${p.obs}`;
      }
      new maplibregl.Popup({ closeButton: true }).setLngLat(e.lngLat).setHTML(html).addTo(map);
    });
    map.on('mousemove', e => {
      const layers = CLICK.filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
      map.getCanvas().style.cursor = layers.length && map.queryRenderedFeatures(e.point, { layers }).length ? 'pointer' : '';
    });
  });
})();
