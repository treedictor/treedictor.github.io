/* Treedictor prototype: validation page.
   data/validation_2025.json (Claude_243): the 2025 out-of-sample check over all forest pixels
     { "pixels": int, "positives": int, "note": str,
       "curve": { "k": [0, 0.005, ..., 1], "<model label>": [capture at each k], ... },
       "targets": [ { "target", "target_label", "model", "auc": [est, lo, hi], "cap_5": [...], "cap_10": [...] } ] }
   data/validation.json (Claude_219): earlier backtests at sample points
     { "note": str, "years": [ { "year", "points", "positives",
                                 "models": { "<label>": { "auc": [est, lo, hi], "cap_5", "cap_10", "cap_tile_5" } } } ] }
   Preview without local data: add ?data=https://treedictor.github.io/data/ to the address. */
(function () {
  const DATA = new URLSearchParams(location.search).get('data') || new URL('data/', location.href).href;
  const pct = v => (100 * v).toFixed(1) + ' %';
  const pct0 = v => Math.round(100 * v) + ' %';
  const cell = (a, f) => `${f(a[0])} <span class="ci">[${f(a[1])}, ${f(a[2])}]</span>`;
  const cell2 = (a, f) => `${f(a[0])}<br><span class="ci">[${f(a[1])}, ${f(a[2])}]</span>`;     // interval on its own line
  const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  // categorical slots 1-3 of the reference palette (validated for colour-vision deficiency as a set of three)
  const COLORS = ['#2a78d6', '#eb6834', '#1baf7a'];

  // ---- 2025 check ----
  const chartEl = document.getElementById('chart');
  fetch(DATA + 'validation_2025.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(v => {
    const at = (arr, k) => arr[v.curve.k.findIndex(x => Math.abs(x - k) < 1e-9)];
    const names = Object.keys(v.curve).filter(n => n !== 'k');
    const own = v.targets.find(t => t.target === 'prim_2025' && t.model === 'Treedictor');
    const ff = v.targets.find(t => t.target === 'prim_2025' && t.model !== 'Treedictor');
    document.getElementById('kpis').innerHTML = [
      [pct0(own.cap_5[0]), 'of 2025 primary-forest clearing fell in the riskiest 5 % of forest'],
      [pct0(own.cap_10[0]), 'fell in the riskiest 10 %'],
      [own.auc[0].toFixed(2), `AUC (Forest Foresight, May 2025: ${ff.auc[0].toFixed(2)})`]
    ].map(([val, lab]) => `<div class="kpi"><div class="v">${val}</div><div class="l">${lab}</div></div>`).join('');

    // capture curve: x = riskiest share of forest (0-100 %), y = share of clearing captured
    // x axis up to the riskiest 50 % (beyond it all curves are close to 100 %)
    const XMAX = 0.5, W = 760, H = 380, m = { l: 52, r: 190, t: 14, b: 42 };
    const X = k => m.l + k / XMAX * (W - m.l - m.r), Y = c => H - m.b - c * (H - m.t - m.b);
    const nk = v.curve.k.filter(k => k <= XMAX + 1e-9).length;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Capture curves for 2025">`;
    s += '<g class="grid">';
    for (let i = 0; i <= 5; i++) s += `<line x1="${X(i / 10)}" x2="${X(i / 10)}" y1="${Y(0)}" y2="${Y(1)}"/>`;
    for (let i = 0; i <= 10; i += 2) s += `<line x1="${X(0)}" x2="${X(XMAX)}" y1="${Y(i / 10)}" y2="${Y(i / 10)}"/>`;
    s += '</g><g class="axis">';
    for (let i = 0; i <= 5; i++) s += `<text x="${X(i / 10)}" y="${H - m.b + 16}" text-anchor="middle">${i * 10} %</text>`;
    for (let i = 0; i <= 10; i += 2) s += `<text x="${m.l - 8}" y="${Y(i / 10) + 4}" text-anchor="end">${i * 10} %</text>`;
    s += `<text x="${X(XMAX / 2)}" y="${H - 6}" text-anchor="middle">Riskiest share of forest pixels</text>`;
    s += `<text transform="translate(13 ${Y(0.5)}) rotate(-90)" text-anchor="middle">Share of 2025 clearing captured</text>`;
    s += `</g><line x1="${X(0)}" y1="${Y(0)}" x2="${X(XMAX)}" y2="${Y(XMAX)}" stroke="#9aa59e" stroke-width="1.5" stroke-dasharray="4 4"/>`;
    names.forEach((n, i) => {
      const d = v.curve.k.slice(0, nk).map((k, j) => `${j ? 'L' : 'M'}${X(k).toFixed(1)},${Y(v.curve[n][j]).toFixed(1)}`).join('');
      s += `<path d="${d}" fill="none" stroke="${COLORS[i]}" stroke-width="2" stroke-linejoin="round"/>`;
    });
    // direct labels in the right margin at the curves' ends, spread so they do not overlap
    const ends = names.map((n, i) => ({ n, i, y: Y(at(v.curve[n], XMAX)) })).sort((a, b) => a.y - b.y);
    ends.forEach((e, j) => { if (j && e.y - ends[j - 1].y < 16) e.y = ends[j - 1].y + 16; });
    ends.forEach(e => {
      const yk = Y(at(v.curve[e.n], XMAX));
      s += `<line x1="${X(XMAX) + 2}" y1="${yk}" x2="${X(XMAX) + 12}" y2="${e.y}" stroke="${COLORS[e.i]}" stroke-width="1"/>` +
           `<text class="lbl" x="${X(XMAX) + 15}" y="${e.y + 4}">${esc(e.n.replace(', issued', ','))}</text>`;
    });
    s += `<line id="xhair" y1="${Y(0)}" y2="${Y(1)}" stroke="#4b5a52" stroke-width="1" visibility="hidden"/>`;
    names.forEach((n, i) => { s += `<circle class="hdot" data-i="${i}" r="4" fill="${COLORS[i]}" stroke="#fff" stroke-width="2" visibility="hidden"/>`; });
    s += `<rect x="${X(0)}" y="${Y(1)}" width="${X(XMAX) - X(0)}" height="${Y(0) - Y(1)}" fill="transparent" id="hit"/></svg>`;
    chartEl.innerHTML = s + '<div class="tip" id="tip"></div>';
    document.getElementById('chart-legend').innerHTML = names.map((n, i) =>
      `<span><span class="k" style="background:${COLORS[i]}"></span>${esc(n)}</span>`).join('') +
      '<span><span class="k" style="background:#9aa59e"></span>No skill (random ranking)</span>';
    document.getElementById('chart-note').textContent = `${v.pixels.toLocaleString()} forest pixels, ` +
      `${v.positives.toLocaleString()} with primary-forest loss in 2025. ${v.note}`;

    // hover: crosshair snapped to the curve grid, one tooltip with all series
    const svg = chartEl.querySelector('svg'), tip = document.getElementById('tip'), xh = document.getElementById('xhair');
    const dots = [...chartEl.querySelectorAll('.hdot')];
    chartEl.querySelector('#hit').addEventListener('mousemove', e => {
      const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
      const q = p.matrixTransform(svg.getScreenCTM().inverse());
      const k = Math.min(XMAX, Math.max(0, (q.x - m.l) / (W - m.l - m.r) * XMAX));
      const j = Math.round(k / XMAX * (nk - 1)), kk = v.curve.k[j];
      xh.setAttribute('x1', X(kk)); xh.setAttribute('x2', X(kk)); xh.setAttribute('visibility', 'visible');
      dots.forEach((d, i) => { d.setAttribute('cx', X(kk)); d.setAttribute('cy', Y(v.curve[names[i]][j])); d.setAttribute('visibility', 'visible'); });
      tip.innerHTML = `<strong>Riskiest ${(100 * kk).toFixed(1)} % of forest</strong><br>` + names.map((n, i) =>
        `<span class="k" style="display:inline-block;width:10px;height:3px;background:${COLORS[i]};vertical-align:middle;margin-right:5px"></span>` +
        `${esc(n)}: ${pct(v.curve[n][j])}`).join('<br>');
      const box = chartEl.getBoundingClientRect();
      tip.style.display = 'block';
      const left = e.clientX - box.left + 14;
      tip.style.left = (left + tip.offsetWidth > box.width ? left - tip.offsetWidth - 28 : left) + 'px';
      tip.style.top = (e.clientY - box.top + 10) + 'px';
    });
    chartEl.querySelector('#hit').addEventListener('mouseleave', () => {
      tip.style.display = 'none'; xh.setAttribute('visibility', 'hidden'); dots.forEach(d => d.setAttribute('visibility', 'hidden'));
    });

    // target comparison table (the caveat): each model scored on each target
    const order = [...new Set(v.targets.map(t => t.target))];
    const rows = order.map(tg => {
      const r = v.targets.filter(t => t.target === tg);
      return r.map((t, i) => `<tr>${i ? '' : `<td rowspan="${r.length}">${esc(t.target_label)}</td>`}<td>${esc(t.model)}</td>` +
        `<td class="num">${cell2(t.cap_5, pct)}</td><td class="num">${cell2(t.auc, x => x.toFixed(3))}</td></tr>`).join('');
    }).join('');
    document.getElementById('targets').innerHTML = '<table><thead><tr><th>Scored on</th><th>Model</th>' +
      '<th class="num">Captured in riskiest 5 %</th><th class="num">AUC</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }).catch(() => { chartEl.textContent = 'No 2025 validation data published yet.'; });

  // ---- earlier backtests ----
  const el = document.getElementById('tables');
  fetch(DATA + 'validation.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(v => {
    el.innerHTML = v.years.map(y => {
      const rows = Object.entries(y.models).map(([name, m]) =>
        `<tr><td>${esc(name)}</td><td class="num">${cell(m.cap_5, pct)}</td><td class="num">${cell(m.cap_10, pct)}</td>` +
        `<td class="num">${cell(m.cap_tile_5, pct)}</td><td class="num">${cell(m.auc, x => x.toFixed(3))}</td></tr>`).join('');
      return `<h3>${y.year}</h3><p class="note">${y.points.toLocaleString()} forest points, ` +
        `${y.positives.toLocaleString()} with primary-forest loss.</p>` +
        `<table><thead><tr><th>Model</th><th class="num">Riskiest 5 % of points</th><th class="num">Riskiest 10 %</th>` +
        `<th class="num">Riskiest 5 % of tiles</th><th class="num">AUC</th></tr></thead><tbody>${rows}</tbody></table>`;
    }).join('');
    document.getElementById('vnote').textContent = v.note || '';
  }).catch(() => { el.textContent = 'No validation data published yet.'; });
})();
