/* Treedictor prototype: map page.
   Data (from the HPC, published to the 'data' branch and copied into data/ at deployment):
     data/risk_2023.pmtiles  vector tiles (layer 'risk', zoom 4-10), read by byte ranges (only the visible tiles load);
                             2 km cells: cls (1 = top 1 %, 2 = 1-5 %, 3 = 5-10 %, 4 = 10-20 %, 5 = rest),
                             pct (risk percentile among cells), n (sample points), obs (points with primary loss 2023),
                             prim (share of points that were primary forest at the start of 2023)
     data/meta.json          model, data vintage, build date
   Preview without local data: add ?data=https://treedictor.github.io/data/ to the address. */
(function () {
  const DATA = new URLSearchParams(location.search).get('data') || new URL('data/', location.href).href;
  const protocol = new pmtiles.Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
  const CLASSES = [
    { cls: 1, label: 'Top 1 % of cells', color: '#7f1d1d' },
    { cls: 2, label: '1–5 %', color: '#b91c1c' },
    { cls: 3, label: '5–10 %', color: '#ef4444' },
    { cls: 4, label: '10–20 %', color: '#fca5a5' },
    { cls: 5, label: 'Lower 80 %', color: '#e7ece4' }
  ];

  // Switchable context layers (raster tiles from the Global Forest Watch / Global Nature Watch data API).
  // To add one: append an entry; it appears as a checkbox and is drawn below the risk cells.
  const CONTEXT = [
    {
      id: 'tc2000', label: 'Tree cover 2000 (≥ 30 % canopy, Hansen/UMD)',
      tiles: 'https://tiles.globalforestwatch.org/umd_tree_cover_density_2000/v1.8/tcd_30/{z}/{x}/{y}.png',
      maxzoom: 12, opacity: 0.55,
      attribution: 'Tree cover 2000: Hansen/UMD/Google/USGS/NASA, accessed through Global Nature Watch (CC BY 4.0)'
    }
  ];
  const ctxEl = document.getElementById('context-layers');
  ctxEl.innerHTML = CONTEXT.map(c =>
    `<label><input type="checkbox" data-ctx="${c.id}"> ${c.label}</label>`).join('');

  const legend = document.getElementById('legend');
  legend.innerHTML = CLASSES.map(c =>
    `<div class="legend-row"><span class="swatch" style="background:${c.color}"></span>${c.label}</div>`).join('') +
    '<div class="legend-row"><span class="obs-swatch"></span>Observed primary-forest loss 2023</div>';

  const map = new maplibregl.Map({
    container: 'map',
    style: 'https://tiles.openfreemap.org/styles/positron',
    center: [107.5, -0.3],
    zoom: 5,
    minZoom: 4.5,                                   // no further out: 2 km cells would shrink below a pixel
    maxBounds: [[85, -16], [130, 14]],              // keep the view around Sumatra and Kalimantan
    attributionControl: { compact: true }
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

  const metaEl = document.getElementById('meta');
  fetch(DATA + 'meta.json').then(r => r.ok ? r.json() : null).then(m => {
    metaEl.textContent = m ? `Model: ${m.model}. Data up to ${m.data_until}; built ${m.built}.` : 'No data published yet.';
  }).catch(() => { metaEl.textContent = 'No data published yet.'; });

  map.on('load', () => {
    CONTEXT.forEach(c => {
      map.addSource('ctx-' + c.id, { type: 'raster', tiles: [c.tiles], tileSize: 256, maxzoom: c.maxzoom,
                                    attribution: c.attribution });
      map.addLayer({ id: 'ctx-' + c.id, type: 'raster', source: 'ctx-' + c.id,
                     layout: { visibility: 'none' }, paint: { 'raster-opacity': c.opacity } });
    });
    ctxEl.querySelectorAll('input[data-ctx]').forEach(el => el.addEventListener('change', e => {
      map.setLayoutProperty('ctx-' + e.target.dataset.ctx, 'visibility', e.target.checked ? 'visible' : 'none');
    }));

    map.addSource('risk', { type: 'vector', url: 'pmtiles://' + DATA + 'risk_2023.pmtiles' });
    const color = ['match', ['get', 'cls']];
    CLASSES.forEach(c => color.push(c.cls, c.color));
    color.push('#e7ece4');
    map.addLayer({
      id: 'risk-fill', type: 'fill', source: 'risk', 'source-layer': 'risk',
      paint: { 'fill-color': color, 'fill-opacity': ['case', ['==', ['get', 'cls'], 5], 0.45, 0.85] }
    });
    // outline of the top classes, so that 2 km cells stay visible when zoomed out (thicker at low zoom)
    map.addLayer({
      id: 'risk-outline', type: 'line', source: 'risk', 'source-layer': 'risk', filter: ['<=', ['get', 'cls'], 3],
      paint: { 'line-color': color, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.2, 7, 1, 9, 0.3] }
    });
    map.addLayer({
      id: 'obs-line', type: 'line', source: 'risk', 'source-layer': 'risk', filter: ['>', ['get', 'obs'], 0],
      layout: { visibility: 'none' }, paint: { 'line-color': '#111111', 'line-width': 1.4 }
    });

    document.getElementById('toggle-obs').addEventListener('change', e => {
      map.setLayoutProperty('obs-line', 'visibility', e.target.checked ? 'visible' : 'none');
    });

    map.on('click', 'risk-fill', e => {
      const p = e.features[0].properties;
      const c = CLASSES.find(x => x.cls === Number(p.cls));
      new maplibregl.Popup({ closeButton: true })
        .setLngLat(e.lngLat)
        .setHTML(`<strong>${c ? c.label : ''}</strong><br>Risk percentile: ${Number(p.pct).toFixed(1)}<br>` +
                 `Sample points: ${p.n} (primary forest at start: ${Math.round(100 * Number(p.prim))} %)<br>` +
                 `Points with primary-forest loss in 2023: ${p.obs}`)
        .addTo(map);
    });
    map.on('mouseenter', 'risk-fill', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'risk-fill', () => { map.getCanvas().style.cursor = ''; });
  });
})();
