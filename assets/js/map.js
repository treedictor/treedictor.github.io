/* Treedictor prototype: map page.
   Own data (from the HPC, published to the 'data' branch and copied into data/ at deployment):
     data/risk_2025.pmtiles      raster tiles of the 2025 forecast (Claude_227), read by byte ranges (only the
                                 visible tiles load): riskiest 1 % / 1-5 % / 5-10 % of forest pixels
     data/risk_2025_meta.json    model, data vintage, build date, thresholds, validation numbers
     data/caught_2025.pmtiles    raster tiles of observed primary-forest loss 2025 by the forecast's risk class
                                 (Claude_243): riskiest 5 % / 5-10 % / missed
     data/caught_2025_meta.json  shares caught and missed
     data/mask_sk.geojson        world minus mainland Sumatra and Kalimantan (focus mask, Claude_224)
     data/exposure_2025.pmtiles  raster tiles of expected primary-forest loss 2025 per km2 (Claude_245, zoom 5-10)
     data/mills_exposure_2025.geojson / _meta.json  mills with expected / observed / past loss within 50 km, share of
                                 cells split among nearby mills by 1/distance (Claude_244 'shared'; Claude_245)
     data/risk_2027.pmtiles      raster tiles of the live 2027 forecast (Claude_252 -> Claude_227 live): riskiest
                                 1 % / 1-5 % / 5-10 % of STANDING forest (pixels with a recent alert are not ranked)
     data/alerted_2027.pmtiles   raster tiles of forest with a GLAD-L or RADD alert since 1 Jan of the year after the
                                 newest Hansen data (shown by default, Anton 2026-12-17)
     data/risk_2027_meta.json    issue date, data dates, preliminary flag, model version, thresholds, backtest numbers
   The 2023 backtest at 2 km sample cells was removed on 2026-12-15 (Anton's request).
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

  // ---- colours for decoded rasters ----
  // newest loss year: Hansen publishes year Y in spring of Y+1 (GFW's 'latest' tiles follow), so from June the
  // previous year is shown; no edit needed when the next version comes out
  const NOW = new Date();
  const LOSS_Y0 = 2001, LOSS_Y1 = NOW.getUTCFullYear() - (NOW.getUTCMonth() >= 5 ? 1 : 2);
  const LOSS_STOPS = [[2001, [68, 1, 84]], [2007, [59, 82, 139]], [2013, [33, 145, 140]], [2019, [94, 201, 98]],
                      [LOSS_Y1, [253, 231, 37]]];                 // viridis: early = dark purple, recent = yellow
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
    loss(d, z, f0 = LOSS_Y0, f1 = LOSS_Y1) {                    // f0-f1: years chosen with the slider
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], b = d[i + 2];
        if (d[i + 3] === 0 || r === 0 || b < f0 - 2000 || b > f1 - 2000) { d[i + 3] = 0; continue; }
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
    const [, kind, z, x, y, f0, f1] = params.url.match(/^gfwdecode:\/\/([a-z]+)\/(\d+)\/(\d+)\/(\d+)(?:\?f=(\d+)-(\d+))?/);
    const res = await fetch(DECODE_SRC[kind].replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal: abort.signal });
    if (!res.ok) return { data: await emptyTile() };
    const img = await decodePNG(await res.arrayBuffer());
    if (!img) return { data: await emptyTile() };
    DECODERS[kind](img.data, Number(z), ...(f0 ? [Number(f0), Number(f1)] : []));
    const cv = new OffscreenCanvas(img.w, img.h);
    cv.getContext('2d').putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
    return { data: await (await cv.convertToBlob({ type: 'image/png' })).arrayBuffer() };
  });

  // ---- context layers (drawn below the risk cells; mills above) ----
  const SRC_GNW = ', accessed through Global Nature Watch';
  const CONTEXT = [
    { id: 'primary', label: 'Primary forest 2001', kind: 'raster', tiles: 'gfwdecode://primary/{z}/{x}/{y}', opacity: 0.8,
      legend: '<span class="swatch" style="background:#156534"></span>Turubanova et al. 2018 (UMD)',
      attribution: 'Primary forest 2001: Turubanova et al. 2018, UMD' + SRC_GNW },
    { id: 'loss', label: `Tree cover loss ${LOSS_Y0}–${LOSS_Y1}, by year`, kind: 'raster', tiles: 'gfwdecode://loss/{z}/{x}/{y}',
      opacity: 0.95, legend: '<span class="grad-box"><span class="gradient"></span><span class="grad-labels"><span>' +
      LOSS_Y0 + '</span><span>' + Math.round((LOSS_Y0 + LOSS_Y1) / 2) + '</span><span>' + LOSS_Y1 + '</span></span></span>' +
      `<span class="loss-range">Years <input type="range" id="loss-f0" min="${LOSS_Y0}" max="${LOSS_Y1}" value="${LOSS_Y0}" ` +
      `aria-label="First year"><input type="range" id="loss-f1" min="${LOSS_Y0}" max="${LOSS_Y1}" value="${LOSS_Y1}" ` +
      `aria-label="Last year"><span id="loss-lab">${LOSS_Y0}–${LOSS_Y1}</span></span>`,
      attribution: 'Tree cover loss: Hansen/UMD/Google/USGS/NASA' + SRC_GNW + ' (CC BY 4.0)' },
    { id: 'wdpa', label: 'Protected areas (WDPA)', kind: 'vector', layer: 'wdpa_protected_areas',
      tiles: GFW + 'wdpa_protected_areas/v202512/default/{z}/{x}/{y}.pbf',
      legend: '<span class="swatch" style="background:rgba(217,119,6,.25);border:1.5px solid #d97706"></span>UNEP-WCMC/IUCN',
      // WDPA terms: attribution with release month/year and a link to the source (version v202512 = December 2025)
      attribution: 'Protected areas: UNEP-WCMC and IUCN (2025), Protected Planet: The World Database on Protected ' +
                   'Areas (WDPA), December 2025, Cambridge, UK: UNEP-WCMC and IUCN, ' +
                   '<a href="https://www.protectedplanet.net" target="_blank" rel="noopener">www.protectedplanet.net</a>' +
                   SRC_GNW },
    // Oil palm concessions removed 2026-12-15 (Anton): GFW's Indonesian concession data are 'view only', not CC BY
    { id: 'mills', label: 'Palm oil mills (Universal Mill List)', kind: 'vector', layer: 'gfw_universal_mill_list',
      tiles: GFW + 'gfw_universal_mill_list/v202508/default/{z}/{x}/{y}.pbf',
      legend: '<span class="dot"></span>WRI and partners',
      attribution: 'Universal Mill List: World Resources Institute, Rainforest Alliance, Proforest, Daemeter, Trase, ' +
                   'Earthworm, Auriga, CIFOR, Transitions, J. Benedict, R. Heilmayr, K. Carlson' + SRC_GNW + ' (CC BY 4.0)' }
  ];

  // ---- panel ----
  const CLASSES27 = [{ label: 'Top 1 % of standing forest', color: '#7f1d1d' }, { label: '1–5 %', color: '#dc2626' },
                     { label: '5–10 %', color: '#fca5a5' }];
  document.getElementById('legend27').innerHTML = CLASSES27.map(c =>
    `<div class="legend-row"><span class="swatch" style="background:${c.color}"></span>${c.label}</div>`).join('');
  document.getElementById('legend-alert27').innerHTML = '<div class="legend-row"><span class="swatch" ' +
    'style="background:#f97316"></span>Alert since 1 Jan 2026 (GLAD-L or RADD)</div>';
  const CLASSES25 = [{ label: 'Top 1 % of forest', color: '#7f1d1d' }, { label: '1–5 %', color: '#dc2626' },
                     { label: '5–10 %', color: '#fca5a5' }];
  document.getElementById('legend25').innerHTML = CLASSES25.map(c =>
    `<div class="legend-row"><span class="swatch" style="background:${c.color}"></span>${c.label}</div>`).join('');
  // observed loss 2025 by the forecast's class (colours as in Claude_243's palette)
  const CAUGHT = [{ key: 'caught_top5', label: 'Caught, riskiest 5 %', color: '#1d4ed8' },
                  { key: 'caught_5to10', label: 'Caught, riskiest 5–10 %', color: '#93c5fd' },
                  { key: 'missed', label: 'Missed (outside top 10 %)', color: '#374151' }];
  const caughtLegend = m => CAUGHT.map(c => `<div class="legend-row"><span class="swatch" style="background:${c.color}">` +
    `</span>${c.label}${m ? ` <span class="ci">${Math.round(100 * m[c.key])} %</span>` : ''}</div>`).join('');
  document.getElementById('legend-caught').innerHTML = caughtLegend(null);
  // mill exposure: sequential purple, light to dark (as Claude_245's palette)
  const HEAT = ['#e9d5ff', '#c4a0f5', '#9366dc', '#6b21a8', '#3b0764'];
  const heatLegend = (breaks, unit) => breaks.map((b, i) => `<div class="legend-row"><span class="swatch" ` +
    `style="background:${HEAT[i]}"></span>${i < breaks.length - 1 ? `${b}–${breaks[i + 1]}` : `≥ ${b}`}</div>`).join('') +
    `<span class="ci">${unit}</span>`;
  const millLegend = q => ['lowest fifth', '2nd', '3rd', '4th', 'highest fifth'].map((l, i) => `<div class="legend-row" ` +
    `title="${i === 0 ? `< ${q[0]}` : i === 4 ? `≥ ${q[3]}` : `${q[i - 1]}–${q[i]}`} ha"><span class="dot" ` +
    `style="background:${HEAT[i]}"></span>${l}</div>`).join('');
  fetch(DATA + 'mills_exposure_2025_meta.json').then(r => r.ok ? r.json() : null).then(m => {
    if (!m) return;
    document.getElementById('legend-heat').innerHTML = heatLegend(m.class_breaks_ha_per_km2, 'ha / km²');
    document.getElementById('legend-millexp').innerHTML = millLegend(m.mill_quintile_breaks_ha);
    document.getElementById('info-millexp').title = `${m.mills.toLocaleString()} mills (${m.mill_list}), coloured by ` +
      `the clearing the 2025 forecast expected within 50 km. Checked against the clearing recorded in 2025: this ranks ` +
      `mills about as well as past clearing nearby does (rank correlation ${m.rho_forward.toFixed(2)} vs ` +
      `${m.rho_backward.toFixed(2)}); its value lies in showing where around a mill clearing is likely.`;
  }).catch(() => {});
  fetch(DATA + 'mills_exposure_2027_meta.json').then(r => r.ok ? r.json() : null).then(m => {
    if (!m) return;
    document.getElementById('legend-heat27').innerHTML = heatLegend(m.class_breaks_ha_per_km2, 'ha / km²');
    document.getElementById('legend-millexp27').innerHTML = millLegend(m.mill_quintile_breaks_ha);
    document.getElementById('info-millexp27').title = `${m.mills.toLocaleString()} palm oil mills (${m.mill_list}), ` +
      `coloured by the primary-forest clearing expected within 50 km in ${m.year} (standing forest; land shared among ` +
      `nearby mills, the closer mill taking more). Click a mill for details; all mills ranked on the Mills page.`;
  }).catch(() => {});
  // legends only for the layers that are switched on (keeps the panel short)
  const syncLegends = () => document.querySelectorAll('.legend-inline[data-for]').forEach(d => {
    d.style.display = document.getElementById(d.dataset.for).checked ? '' : 'none'; });
  document.querySelectorAll('.panel input[type=checkbox]').forEach(el => el.addEventListener('change', syncLegends));
  syncLegends();
  const ctxEl = document.getElementById('context-layers');
  ctxEl.innerHTML = CONTEXT.map(c => `<label><input type="checkbox" data-ctx="${c.id}"> ${c.label}</label>` +
    `<div class="ctx-legend">${c.legend}</div>`).join('');

  const map = new maplibregl.Map({
    container: 'map',
    style: 'https://tiles.openfreemap.org/styles/positron',
    center: [107.5, -0.3],
    zoom: 5,
    minZoom: 4.5,                                   // no further out: the islands would shrink to a corner
    maxBounds: [[85, -16], [130, 14]],              // keep the view around Sumatra and Kalimantan
    attributionControl: { compact: true }
  });
  window.treedictorMap = map;                       // handle for debugging in the browser console
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

  const metaEl = document.getElementById('meta');
  const fmtDate = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short',
                                                                                year: 'numeric', timeZone: 'UTC' });
  fetch(DATA + 'risk_2027_meta.json').then(r => r.ok ? r.json() : null).then(m => {
    if (!m) { metaEl.textContent = 'The 2027 forecast is not published yet.'; return; }
    const kind = m.preliminary ? 'Preliminary forecast' : 'Forecast';
    const v = m.validation_backtest_2025;
    document.getElementById('banner').textContent = `Prototype, not public. ${kind} for ${m.year}, data as of ` +
      `${fmtDate(m.data_as_of)}${m.preliminary ? ' (the first regular issue follows on 1 Jan 2027)' : `, issued ` +
      `${fmtDate(m.issue_date)}`}. The 2025 forecast and what it caught and missed remain as layers.`;
    document.getElementById('sub27').textContent = `${kind} · data as of ${fmtDate(m.data_as_of)}`;
    document.getElementById('info27').title = `${kind}: every pixel of standing forest (28 m) ranked by the predicted ` +
      `risk of primary-forest clearing in ${m.year}. The riskiest 10 % are shown; pixels with a recent alert are ` +
      `shown as alerts instead.`;
    document.getElementById('info-alert27').title = `Forest with a GLAD-L or RADD deforestation alert since ` +
      `${fmtDate(m.alerts_since)} (${(m.alerted_pixels / 1e6).toFixed(1)} million pixels). Alerts can be false ` +
      `alarms; these pixels are not ranked again.`;
    document.querySelector('#legend-alert27 .legend-row').lastChild.textContent = `Alert since ${fmtDate(m.alerts_since)}`;
    metaEl.textContent = `Model ${m.model_version}; backtest: top 5 % + alerts caught ` +
      `${Math.round(100 * v.top5_standing_plus_alerts)} % of 2025 loss.`;
    document.getElementById('info-meta').title = `Model ${m.model_version}: gradient-boosted trees on forest maps ` +
      `(Hansen ${m.hansen}, TMF ${m.tmf}) and deforestation alerts (GLAD-L, RADD), alerts as of ` +
      `${fmtDate(m.data_as_of)}. Backtest (forecast for 2025 issued with January 2025 data): the riskiest 5 % of ` +
      `standing forest plus recent alerts contained ${Math.round(100 * v.top5_standing_plus_alerts)} % of the ` +
      `primary-forest loss of 2025 (riskiest 5 % of all forest: ${Math.round(100 * v.top5_all_forest)} %).`;
  }).catch(() => { metaEl.textContent = 'The 2027 forecast is not published yet.'; });
  fetch(DATA + 'risk_2025_meta.json').then(r => r.ok ? r.json() : null).then(m => {
    if (!m) return;
    document.getElementById('info25').title = `The 2025 forecast, made with data up to ${m.data_until}: every ` +
      `forest pixel ranked by predicted risk; the riskiest 10 % are shown. Tested on 2024 over all forest: the ` +
      `riskiest 5 % caught ${Math.round(100 * m.validation_2024_wall_to_wall.top5)} % of primary-forest loss.`;
  }).catch(() => {});
  fetch(DATA + 'caught_2025_meta.json').then(r => r.ok ? r.json() : null).then(m => {
    if (!m) return;
    document.getElementById('legend-caught').innerHTML = caughtLegend(m);
    document.getElementById('info-caught').title = `Primary-forest loss recorded for 2025 ` +
      `(${Math.round(m.loss_ha / 1000).toLocaleString()} thousand ha), coloured by where the 2025 forecast had ranked it. ` +
      `${Math.round(100 * (m.caught_top5 + m.caught_5to10))} % fell in the riskiest 10 % of forest.`;
  }).catch(() => {});

  // GFW vector tile caches (mills, protected areas, concessions) end at zoom 10 (zoom 11+ answer 404, checked
  // 2026-12-15): declare maxzoom 10 so MapLibre over-zooms the zoom-10 tiles instead of requesting missing ones
  // (the 404s made the mills vanish when zoomed in, and failed tiles were not always re-requested when zooming out)
  const VEC_MAXZOOM = 10;
  // mill dots: size grows gently with the exposure class (smaller than before, Anton 2026-12-17)
  const MILL_PAINT = { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, ['+', 1.8, ['*', 0.35, ['get', 'cls']]],
                                         10, ['+', 3.5, ['*', 0.7, ['get', 'cls']]]],
                       'circle-color': ['match', ['get', 'cls'], 1, '#e9d5ff', 2, '#c4a0f5', 3, '#9366dc', 4, '#6b21a8', '#3b0764'],
                       'circle-stroke-color': '#111827', 'circle-stroke-width': 0.7 };
  // ---- click on the map: risk class / recent alert of the pixel (read from the PMTiles PNG at that point) ----
  const PM27 = { risk: new pmtiles.PMTiles(DATA + 'risk_2027.pmtiles'), alert: new pmtiles.PMTiles(DATA + 'alerted_2027.pmtiles') };
  // class colours of Claude_227's palette; matched to the nearest colour, because decoding semi-transparent PNG
  // pixels can shift the RGB values by a few units (the 5-10 % class has alpha 200)
  const RISK_CLASSES = [[[127, 29, 29], 'Top 1 % of standing forest'], [[220, 38, 38], 'Riskiest 1–5 % of standing forest'],
                        [[252, 165, 165], 'Riskiest 5–10 % of standing forest']];
  const riskClass = rgb => {
    let best = null, bd = 1e9;
    for (const [c, label] of RISK_CLASSES) {
      const d = Math.abs(c[0] - rgb[0]) + Math.abs(c[1] - rgb[1]) + Math.abs(c[2] - rgb[2]);
      if (d < bd) { bd = d; best = label; }
    }
    return bd <= 30 ? best : null;
  };
  let META27 = null;
  fetch(DATA + 'risk_2027_meta.json').then(r => r.ok ? r.json() : null).then(m => { META27 = m; }).catch(() => {});
  async function tilePixel(src, lngLat, z) {
    const n = 2 ** z, fx = (lngLat.lng + 180) / 360 * n;
    const fy = (1 - Math.asinh(Math.tan(lngLat.lat * Math.PI / 180)) / Math.PI) / 2 * n;
    const r = await src.getZxy(z, Math.floor(fx), Math.floor(fy));
    if (!r || !r.data) return null;
    const bmp = await createImageBitmap(new Blob([r.data], { type: 'image/png' }),
                                        { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const cv = new OffscreenCanvas(bmp.width, bmp.height), cx = cv.getContext('2d');
    cx.drawImage(bmp, 0, 0);
    const d = cx.getImageData(Math.min(bmp.width - 1, Math.floor((fx % 1) * bmp.width)),
                              Math.min(bmp.height - 1, Math.floor((fy % 1) * bmp.height)), 1, 1).data;
    return d[3] === 0 ? null : [d[0], d[1], d[2]];
  }
  async function pixelInfo(lngLat) {
    const on = id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none';
    if (!on('risk27') && !on('alert27')) return;
    const zm = map.getZoom();
    if (zm < 10) {
      new maplibregl.Popup({ closeButton: true }).setLngLat(lngLat)
        .setHTML('<span class="ci">Zoom in further to see the forecast for a single spot.</span>').addTo(map);
      return;
    }
    const z = 12;                                                  // finest tiles (38 m; the forecast grid is 28 m)
    const [rk, al] = await Promise.all([on('risk27') ? tilePixel(PM27.risk, lngLat, z) : null,
                                        on('alert27') ? tilePixel(PM27.alert, lngLat, z) : null]);
    const m = META27, since = m ? new Date(m.alerts_since + 'T00:00:00Z').toLocaleDateString('en-GB',
      { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
    let html;
    if (al) html = `<strong>Recent deforestation alert</strong><br>GLAD-L or RADD alert since ${since}; not ranked ` +
                   `again (clearing may already be under way)`;
    else if (rk && riskClass(rk)) html = `<strong>${riskClass(rk)}</strong><br>predicted risk of primary-forest ` +
                                        `clearing in ${m ? m.year : 2027}`;
    else html = `Not among the riskiest 10 % of standing forest${zm < 12 ? ' here' : ''}, or not forest`;
    if (m) html += `<br><span class="ci">${m.preliminary ? 'Preliminary forecast' : 'Forecast'}, data as of ` +
                   `${new Date(m.data_as_of + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}` +
                   `; ${lngLat.lat.toFixed(4)}, ${lngLat.lng.toFixed(4)}</span>`;
    new maplibregl.Popup({ closeButton: true }).setLngLat(lngLat).setHTML(html).addTo(map);
  }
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
        map.addSource(sid, { type: 'vector', tiles: [c.tiles], maxzoom: VEC_MAXZOOM, attribution: c.attribution });
        const col = '#d97706';
        map.addLayer({ id: sid + '-fill', type: 'fill', source: sid, 'source-layer': c.layer, layout: { visibility: 'none' },
                       paint: { 'fill-color': col, 'fill-opacity': 0.18 } });
        map.addLayer({ id: sid + '-line', type: 'line', source: sid, 'source-layer': c.layer, layout: { visibility: 'none' },
                       paint: { 'line-color': col, 'line-width': 1.3 } });
        CTX_LAYERS[c.id] = [sid + '-fill', sid + '-line'];
      }
    });

    // own forecast 2025: every forest pixel, riskiest 10 % (raster PMTiles, zoom 5-13; stretched beyond)
    map.addSource('risk25', { type: 'raster', url: 'pmtiles://' + DATA + 'risk_2025.pmtiles', tileSize: 256 });
    map.addLayer({ id: 'risk25', type: 'raster', source: 'risk25', layout: { visibility: 'none' },
                   paint: { 'raster-resampling': 'nearest', 'raster-opacity': 0.95 } });

    // live forecast 2027 (riskiest 10 % of standing forest) and recent alerts (Claude_227 live)
    map.addSource('risk27', { type: 'raster', url: 'pmtiles://' + DATA + 'risk_2027.pmtiles', tileSize: 256 });
    map.addLayer({ id: 'risk27', type: 'raster', source: 'risk27',
                   paint: { 'raster-resampling': 'nearest', 'raster-opacity': 0.95 } });
    map.addSource('alert27', { type: 'raster', url: 'pmtiles://' + DATA + 'alerted_2027.pmtiles', tileSize: 256,
                               attribution: 'Alerts: GLAD-L (UMD), RADD (Wageningen University)' });
    map.addLayer({ id: 'alert27', type: 'raster', source: 'alert27',
                   paint: { 'raster-resampling': 'nearest', 'raster-opacity': 0.9 } });

    // observed primary-forest loss 2025 by the forecast's class (raster PMTiles, above the risk layer)
    map.addSource('caught25', { type: 'raster', url: 'pmtiles://' + DATA + 'caught_2025.pmtiles', tileSize: 256,
                                attribution: 'Loss 2025: Hansen/UMD/Google/USGS/NASA (CC BY 4.0)' });
    map.addLayer({ id: 'caught25', type: 'raster', source: 'caught25', layout: { visibility: 'none' },
                   paint: { 'raster-resampling': 'nearest', 'raster-opacity': 1 } });

    // mills on top of the cells
    const mills = CONTEXT.find(c => c.id === 'mills');
    map.addSource('ctx-mills', { type: 'vector', tiles: [mills.tiles], maxzoom: VEC_MAXZOOM, attribution: mills.attribution });
    map.addLayer({ id: 'ctx-mills', type: 'circle', source: 'ctx-mills', 'source-layer': mills.layer,
                   layout: { visibility: 'none' },
                   paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 2.5, 8, 4.5, 12, 7],
                            'circle-color': '#111827', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.2 } });
    CTX_LAYERS.mills = ['ctx-mills'];

    // mill exposure: expected loss per km2 (raster) and mills coloured by expected loss within 50 km
    map.addSource('heat25', { type: 'raster', url: 'pmtiles://' + DATA + 'exposure_2025.pmtiles', tileSize: 256 });
    map.addLayer({ id: 'heat25', type: 'raster', source: 'heat25', layout: { visibility: 'none' },
                   paint: { 'raster-resampling': 'linear', 'raster-opacity': 0.9 } }, 'ctx-mills');
    map.addSource('millexp', { type: 'geojson', data: DATA + 'mills_exposure_2025.geojson',
                               attribution: 'Mills: Universal Mill List v20220531 (CC BY 4.0)' });
    map.addLayer({ id: 'millexp', type: 'circle', source: 'millexp', layout: { visibility: 'none' },
                   paint: MILL_PAINT });
    // 2027: expected clearing per km2 and mills (Claude_253, live issue)
    map.addSource('heat27', { type: 'raster', url: 'pmtiles://' + DATA + 'exposure_2027.pmtiles', tileSize: 256 });
    map.addLayer({ id: 'heat27', type: 'raster', source: 'heat27', layout: { visibility: 'none' },
                   paint: { 'raster-resampling': 'linear', 'raster-opacity': 0.9 } }, 'ctx-mills');
    map.addSource('millexp27', { type: 'geojson', data: DATA + 'mills_exposure_2027.geojson',
                                 attribution: 'Mills: Universal Mill List v202508 (CC BY 4.0)' });
    map.addLayer({ id: 'millexp27', type: 'circle', source: 'millexp27', layout: { visibility: 'none' }, paint: MILL_PAINT });

    // focus mask: everything outside mainland Sumatra and Kalimantan in dark grey
    // tolerance 0: no per-tile simplification. Simplified rings overlapped at some zooms, and the overlap showed as a
    // darker line between Sumatra and Kalimantan under the semi-transparent fill (the file is already simplified).
    map.addSource('mask', { type: 'geojson', data: DATA + 'mask_sk.geojson', tolerance: 0,
                            attribution: 'Mask: BPS / UN OCHA boundaries (<a href="https://creativecommons.org/licenses/by/3.0/igo/" ' +
                                         'target="_blank" rel="noopener">CC BY-IGO</a>), modified' });
    map.addLayer({ id: 'mask', type: 'fill', source: 'mask', paint: { 'fill-color': '#1f2937', 'fill-opacity': 0.8,
                                                                         'fill-antialias': false } });   // no seams between mask pieces

    // toggles
    document.getElementById('toggle-risk27').addEventListener('change', e => show(['risk27'], e.target.checked));
    document.getElementById('toggle-heat27').addEventListener('change', e => show(['heat27'], e.target.checked));
    document.getElementById('toggle-millexp27').addEventListener('change', e => show(['millexp27'], e.target.checked));
    document.getElementById('toggle-alert27').addEventListener('change', e => show(['alert27'], e.target.checked));
    document.getElementById('toggle-risk25').addEventListener('change', e => show(['risk25'], e.target.checked));
    document.getElementById('toggle-caught').addEventListener('change', e => show(['caught25'], e.target.checked));
    document.getElementById('toggle-heat').addEventListener('change', e => show(['heat25'], e.target.checked));
    document.getElementById('toggle-millexp').addEventListener('change', e => show(['millexp'], e.target.checked));
    // tree cover loss: year range (the tiles are re-decoded with the chosen years)
    const lf0 = document.getElementById('loss-f0'), lf1 = document.getElementById('loss-f1');
    const lossRange = final => {
      let a = Number(lf0.value), b = Number(lf1.value);
      if (a > b) { if (document.activeElement === lf0) lf1.value = b = a; else lf0.value = a = b; }
      document.getElementById('loss-lab').textContent = a === b ? `${a}` : `${a}–${b}`;
      if (final && map.getSource('ctx-loss')) map.getSource('ctx-loss').setTiles([`gfwdecode://loss/{z}/{x}/{y}?f=${a}-${b}`]);
    };
    [lf0, lf1].forEach(el => { el.addEventListener('input', () => lossRange(false)); el.addEventListener('change', () => lossRange(true)); });
    ctxEl.querySelectorAll('input[data-ctx]').forEach(el => el.addEventListener('change', e =>
      show(CTX_LAYERS[e.target.dataset.ctx], e.target.checked)));
    // apply boxes ticked or unticked before the map finished loading
    show(['risk27'], document.getElementById('toggle-risk27').checked);
    show(['heat27'], document.getElementById('toggle-heat27').checked);
    show(['millexp27'], document.getElementById('toggle-millexp27').checked);
    show(['alert27'], document.getElementById('toggle-alert27').checked);
    show(['risk25'], document.getElementById('toggle-risk25').checked);
    show(['caught25'], document.getElementById('toggle-caught').checked);
    show(['heat25'], document.getElementById('toggle-heat').checked);
    show(['millexp'], document.getElementById('toggle-millexp').checked);
    ctxEl.querySelectorAll('input[data-ctx]').forEach(el => show(CTX_LAYERS[el.dataset.ctx], el.checked));

    // popups: the topmost clickable feature
    const CLICK = ['millexp27', 'millexp', 'ctx-mills', 'ctx-wdpa-fill'];
    const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    map.on('click', e => {
      const layers = CLICK.filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
      const f = map.queryRenderedFeatures(e.point, { layers })[0];
      if (!f) { pixelInfo(e.lngLat); return; }
      const p = f.properties;
      let html;
      const ha = v => Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 });
      if (f.layer.id === 'millexp27') {
        html = `<strong>${esc(p.name)}</strong><br>Company: ${esc(p.company)}<br>RSPO: ${esc(p.rspo)}<br>` +
               `Within 50 km (shared with nearby mills):<br>expected clearing 2027: ${ha(p.exp_ha)} ha<br>` +
               `recent alerts: ${ha(p.alert_ha)} ha<br>clearing 2023–2025: ${ha(p.back_ha)} ha<br>` +
               `primary forest end of 2025: ${ha(p.prim_ha)} ha<br><a href="mills.html?mill=${encodeURIComponent(p.uml_id)}">` +
               `This mill in the ranking</a>` +
               `<br><span class="ci">Primary forest only; risk is not wrongdoing; Universal Mill List 2025</span>`;
      } else if (f.layer.id === 'millexp') {
        html = `<strong>${esc(p.name)}</strong><br>Company: ${esc(p.company)}<br>RSPO: ${esc(p.rspo)}<br>` +
               `Within 50 km (shared with nearby mills):<br>expected clearing 2025: ${ha(p.exp_ha)} ha<br>` +
               `recorded clearing 2025: ${ha(p.real_ha)} ha<br>clearing 2022–2024: ${ha(p.back_ha)} ha<br>` +
               `primary forest end of 2024: ${ha(p.prim_ha)} ha<br><a href="mills.html?mill=${encodeURIComponent(p.uml_id)}` +
               `&year=2025">This mill in the ranking</a>` +
               `<br><span class="ci">Primary forest only; risk is not wrongdoing; Universal Mill List 2022</span>`;
      } else if (f.layer.id === 'ctx-mills') {
        html = `<strong>${esc(p.mill_name)}</strong><br>Company: ${esc(p.parent_com)}<br>RSPO: ${esc(p.rspo_statu)}<br>` +
               `${esc(p.district)}, ${esc(p.province)}<br><span class="ci">Universal Mill List</span>`;
      } else {
        html = `<strong>${esc(p.name_eng || p.name)}</strong><br>${esc(p.desig_eng || p.desig)}` +
               (p.iucn_cat ? `<br>IUCN category: ${esc(p.iucn_cat)}` : '');
      }
      new maplibregl.Popup({ closeButton: true }).setLngLat(e.lngLat).setHTML(html).addTo(map);
    });
    // deep link from the mills page: index.html?mill=<uml_id> zooms to the mill and opens its popup
    // (&year=2025 for the 2025 layers; default 2027)
    const qs = new URLSearchParams(location.search), millId = qs.get('mill'), y25 = qs.get('year') === '2025';
    if (millId) fetch(DATA + `mills_exposure_${y25 ? 2025 : 2027}.geojson`).then(r => r.json()).then(g => {
      const f = g.features.find(x => x.properties.uml_id === millId);
      if (!f) return;
      const [tm, th, lm, lh] = y25 ? ['toggle-millexp', 'toggle-heat', 'millexp', 'heat25']
                                   : ['toggle-millexp27', 'toggle-heat27', 'millexp27', 'heat27'];
      document.getElementById(tm).checked = true;
      document.getElementById(th).checked = true;
      if (y25) document.querySelector('.panel details').open = true;
      syncLegends();
      show([lm, lh], true);
      map.jumpTo({ center: f.geometry.coordinates, zoom: 10 });
      const p = f.properties;
      const ha0 = v => Math.round(v).toLocaleString();
      new maplibregl.Popup({ closeButton: true }).setLngLat(f.geometry.coordinates).setHTML(
        `<strong>${esc(p.name)}</strong><br>Company: ${esc(p.company)}<br>Within 50 km (shared with nearby mills):<br>` +
        (y25 ? `expected clearing 2025: ${ha0(p.exp_ha)} ha<br>recorded clearing 2025: ${ha0(p.real_ha)} ha`
             : `expected clearing 2027: ${ha0(p.exp_ha)} ha<br>recent alerts: ${ha0(p.alert_ha)} ha`) +
        `<br><span class="ci">Risk is not wrongdoing</span>`).addTo(map);
    }).catch(() => {});
    map.on('mousemove', e => {
      const layers = CLICK.filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
      map.getCanvas().style.cursor = layers.length && map.queryRenderedFeatures(e.point, { layers }).length ? 'pointer' : '';
    });
  });
})();
