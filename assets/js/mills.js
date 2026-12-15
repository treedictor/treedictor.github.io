/* Treedictor prototype: mills page. Reads data/mills_exposure_2025.geojson (Claude_245: Universal Mill List v20220531
   mills with expected / recorded / past primary-forest clearing within 50 km, land shared among nearby mills by
   1/distance) and data/mills_exposure_2025_meta.json. Sortable, searchable table; a mill links to the map
   (index.html?mill=<uml_id>). Preview without local data: add ?data=https://treedictor.github.io/data/ */
(function () {
  const DATA = new URLSearchParams(location.search).get('data') || new URL('data/', location.href).href;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const ha = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const tbody = document.querySelector('#mills tbody'), q = document.getElementById('q'), prov = document.getElementById('prov');
  const heads = [...document.querySelectorAll('#mills th')];
  let rows = [], key = 'exp_ha', desc = true;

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
    tbody.innerHTML = sel.map(r => `<tr><td class="num">${r.rank}</td>` +
      `<td><a href="index.html?mill=${encodeURIComponent(r.uml_id)}">${esc(r.name)}</a></td>` +
      `<td>${esc(r.group)}${r.company && r.company !== r.group ? `<br><span class="ci">${esc(r.company)}</span>` : ''}</td>` +
      `<td>${esc(r.province)}</td><td>${esc(r.rspo.replace('RSPO ', ''))}</td>` +
      `<td class="num strong">${ha(r.exp_ha)}</td><td class="num">${ha(r.real_ha)}</td>` +
      `<td class="num">${ha(r.back_ha)}</td><td class="num">${ha(r.prim_ha)}</td></tr>`).join('') ||
      '<tr><td colspan="9">No mill matches.</td></tr>';
    document.getElementById('count').textContent = `${sel.length.toLocaleString()} of ${rows.length.toLocaleString()} mills`;
    heads.forEach(h => { h.classList.toggle('sorted', h.dataset.k === key); h.dataset.dir = h.dataset.k === key ? (desc ? '▼' : '▲') : ''; });
  }
  heads.forEach(h => h.addEventListener('click', () => {
    const k = h.dataset.k;
    if (k === key) desc = !desc; else { key = k; desc = typeof rows[0]?.[k] === 'number' && k !== 'rank'; }
    render();
  }));
  q.addEventListener('input', render);
  prov.addEventListener('change', render);

  Promise.all([fetch(DATA + 'mills_exposure_2025.geojson').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
               fetch(DATA + 'mills_exposure_2025_meta.json').then(r => r.ok ? r.json() : null)]).then(([g, m]) => {
    // province spelling varies in the mill list ('Kalimantan barat'): capitalise every word
    const prov1 = s => String(s || '').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
    rows = g.features.map(f => ({ ...f.properties, group: groupOf(f.properties), province: prov1(f.properties.province) }));
    rows.sort((a, b) => b.exp_ha - a.exp_ha).forEach((r, i) => { r.rank = i + 1; });
    [...new Set(rows.map(r => r.province))].sort().forEach(p => prov.insertAdjacentHTML('beforeend',
      `<option value="${esc(p)}">${esc(p)}</option>`));
    const tot = k => rows.reduce((s, r) => s + r[k], 0);
    document.getElementById('mnote').textContent = `${rows.length.toLocaleString()} mills; together they account for ` +
      `${ha(tot('exp_ha'))} ha of expected and ${ha(tot('real_ha'))} ha of recorded primary-forest clearing in 2025 ` +
      `(land more than 50 km from any mill is not counted).` + (m ? ` Ranking mills by expected clearing matched the ` +
      `recorded clearing about as well as ranking them by clearing in 2022–2024 (rank correlation ` +
      `${m.rho_forward.toFixed(2)} vs ${m.rho_backward.toFixed(2)}).` : '');
    render();
  }).catch(() => { tbody.innerHTML = '<tr><td colspan="9">No mill data published yet.</td></tr>'; });
})();
