/* Treedictor prototype: validation page. Reads data/validation.json:
   { "target": str, "note": str,
     "years": [ { "year": 2023, "points": int, "positives": int,
                  "models": { "<label>": { "auc": [est, lo, hi], "cap_5": [...], "cap_10": [...], "cap_tile_5": [...] } } } ] } */
(function () {
  const el = document.getElementById('tables');
  const pct = v => (100 * v).toFixed(1) + ' %';
  const cell = (a, f) => `${f(a[0])} <span class="ci">[${f(a[1])}, ${f(a[2])}]</span>`;
  fetch('data/validation.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(v => {
    el.innerHTML = v.years.map(y => {
      const rows = Object.entries(y.models).map(([name, m]) =>
        `<tr><td>${name}</td><td class="num">${cell(m.cap_5, pct)}</td><td class="num">${cell(m.cap_10, pct)}</td>` +
        `<td class="num">${cell(m.cap_tile_5, pct)}</td><td class="num">${cell(m.auc, x => x.toFixed(3))}</td></tr>`).join('');
      return `<h2>${y.year}</h2><p class="note">${y.points.toLocaleString()} forest points, ` +
        `${y.positives.toLocaleString()} with primary-forest loss.</p>` +
        `<table><thead><tr><th>Model</th><th class="num">Riskiest 5 % of points</th><th class="num">Riskiest 10 %</th>` +
        `<th class="num">Riskiest 5 % of tiles</th><th class="num">AUC</th></tr></thead><tbody>${rows}</tbody></table>`;
    }).join('');
    document.getElementById('vnote').textContent = v.note || '';
  }).catch(() => { el.textContent = 'No validation data published yet.'; });
})();
