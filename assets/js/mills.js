/* Treedictor prototype: mills page. Year switch (2026-12-17): 2027 = live forecast (Claude_253:
   data/mills_exposure_2027.geojson / _meta.json, expected clearing on standing forest, recent-alert area, clearing
   2023-2025, primary forest end of 2025); 2025 = the earlier forecast with recorded clearing. Reads
   data/mills_exposure_2025.geojson (Claude_245: Universal Mill List v20220531
   mills with expected / recorded / past primary-forest clearing within 50 km, land shared among nearby mills by
   1/distance) and data/mills_exposure_2025_meta.json. Sortable, searchable table; a mill links to the map
   (index.html?mill=<uml_id>). Preview without local data: add ?data=https://treedictor.github.io/data/ */
(function () {
  const DATA = new URLSearchParams(location.search).get('data') || new URL('data/', location.href).href;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const ha = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const tbody = document.querySelector('#mills tbody'), q = document.getElementById('q'), prov = document.getElementById('prov');
  const yearSel = document.getElementById('year'), theadRow = document.querySelector('#mills thead tr');
  const COLS = {
    2027: [['exp_ha', 'Expected clearing 2027 (ha)'], ['alert_ha', 'Forest with recent alerts (ha)'],
           ['back_ha', 'Clearing 2023–2025 (ha)'], ['prim_ha', 'Primary forest left (ha)']],
    2025: [['exp_ha', 'Expected clearing 2025 (ha)'], ['real_ha', 'Recorded clearing 2025 (ha)'],
           ['back_ha', 'Clearing 2022–2024 (ha)'], ['prim_ha', 'Primary forest left (ha)']] };
  let heads = [], rows = [], key = 'exp_ha', desc = true, year = '2027';

  const groupOf = p => (p.group && p.group !== 'UNKNOWN') ? p.group : (p.company || '');
  function render() {
    const t = q.value.trim().toLowerCase(), pv = prov.value;
    const sel = rows.filter(r => (!pv || r.province === pv) &&
      (!t || [r.name, r.group, r.company, r.province].some(x => String(x || '').toLowerCase().includes(t))));
    sel.sort((a, b) => {
      const x = a[key], y = b[key];
      const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y));
      return desc ? -c : c;
    });
    tbody.innerHTML = sel.map(r => `<tr${r.uml_id === millParam ? ' class="hl"' : ''}><td class="num">${r.rank}</td>` +
      `<td><a href="index.html?mill=${encodeURIComponent(r.uml_id)}${year === '2025' ? '&year=2025' : ''}">${esc(r.name)}</a></td>` +
      `<td>${esc(r.group)}${r.company && r.company !== r.group ? `<br><span class="ci">${esc(r.company)}</span>` : ''}</td>` +
      `<td>${esc(r.province)}</td><td>${esc(r.rspo.replace('RSPO ', ''))}</td>` +
      COLS[year].map(([k], i) => `<td class="num${i === 0 ? ' strong' : ''}">${ha(r[k])}</td>`).join('') +
      `</tr>`).join('') ||
      '<tr><td colspan="9">No mill matches.</td></tr>';
    document.getElementById('count').textContent = `${sel.length.toLocaleString()} of ${rows.length.toLocaleString()} mills`;
    heads.forEach(h => { h.classList.toggle('sorted', h.dataset.k === key); h.dataset.dir = h.dataset.k === key ? (desc ? '▼' : '▲') : ''; });
  }
  function buildHead() {
    theadRow.innerHTML = '<th data-k="rank" class="num">#</th><th data-k="name">Mill</th><th data-k="group">Group / ' +
      'company</th><th data-k="province">Province</th><th data-k="rspo">RSPO</th>' +
      COLS[year].map(([k, l]) => `<th data-k="${k}" class="num">${l}</th>`).join('');
    heads = [...theadRow.querySelectorAll('th')];
    heads.forEach(h => h.addEventListener('click', () => {
      const k = h.dataset.k;
      if (k === key) desc = !desc; else { key = k; desc = typeof rows[0]?.[k] === 'number' && k !== 'rank'; }
      render();
    }));
  }
  q.addEventListener('input', render);
  prov.addEventListener('change', render);
  yearSel.addEventListener('change', () => load(yearSel.value));
  // link from a mill popup on the map: mills.html?mill=<uml_id>[&year=2025] shows that mill (search filled in)
  const qs = new URLSearchParams(location.search), millParam = qs.get('mill');
  if (qs.get('year') === '2025') yearSel.value = '2025';
  load(yearSel.value);

  function load(y) {
  year = y; key = 'exp_ha'; desc = true;
  buildHead();
  tbody.innerHTML = '<tr><td colspan="9">Loading…</td></tr>';
  Promise.all([fetch(DATA + `mills_exposure_${y}.geojson`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
               fetch(DATA + `mills_exposure_${y}_meta.json`).then(r => r.ok ? r.json() : null)]).then(([g, m]) => {
    // province spelling varies in the mill list ('Kalimantan barat'): capitalise every word
    const prov1 = s => String(s || '').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
    rows = g.features.map(f => ({ ...f.properties, group: groupOf(f.properties), province: prov1(f.properties.province) }));
    rows.sort((a, b) => b.exp_ha - a.exp_ha).forEach((r, i) => { r.rank = i + 1; });
    if (prov.options.length <= 1) [...new Set(rows.map(r => r.province))].sort().forEach(p =>
      prov.insertAdjacentHTML('beforeend', `<option value="${esc(p)}">${esc(p)}</option>`));
    const tot = k => rows.reduce((s, r) => s + r[k], 0);
    document.getElementById('title').textContent = `Palm oil mills by expected forest clearing, ${y}`;
    const d = s => new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    document.getElementById('banner').textContent = y === '2027' ? (m && m.preliminary
      ? 'Prototype, not public. Figures come from the preliminary forecast for 2027 (data as of December 2026); the ' +
        'first regular issue follows on 1 Jan 2027.'
      : `Prototype, not public. Figures come from the forecast for 2027${m ? `, issued ${d(m.issue_date)}` : ''}.`)
      : 'Prototype, not public. Figures come from the 2025 forecast, made with data up to 2024.';
    if (millParam) {
      const r = rows.find(x => x.uml_id === millParam);
      if (r) { q.value = r.name; document.getElementById('count').dataset.mill = millParam; }
    }
    if (y === '2027') {
      document.getElementById('mnote').textContent = `${rows.length.toLocaleString()} mills; together they account for ` +
        `${ha(tot('exp_ha'))} ha of expected primary-forest clearing in 2027 on standing forest and ${ha(tot('alert_ha'))} ha ` +
        `of forest with a GLAD-L or RADD alert since 1 Jan 2026 (land more than 50 km from any mill is not counted). ` +
        `Expected clearing adds up the forecast probabilities, corrected for the sampling used in training; it is an ` +
        `estimate, not a measurement. Alerts cover all forest, not only primary forest, and include false alarms, so ` +
        `their area is larger than the clearing they stand for.`;
      render();
      return;
    }
    document.getElementById('mnote').textContent = `${rows.length.toLocaleString()} mills; together they account for ` +
      `${ha(tot('exp_ha'))} ha of expected and ${ha(tot('real_ha'))} ha of recorded primary-forest clearing in 2025 ` +
      `(land more than 50 km from any mill is not counted).` + (m ? ` Ranking mills by expected clearing matched the ` +
      `recorded clearing about as well as ranking them by clearing in 2022–2024 (rank correlation ` +
      `${m.rho_forward.toFixed(2)} vs ${m.rho_backward.toFixed(2)}).` : '');
    render();
  }).catch(() => { tbody.innerHTML = '<tr><td colspan="9">No mill data published yet.</td></tr>'; });
  }
})();
