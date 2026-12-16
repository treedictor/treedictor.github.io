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

/* Freshness chart: data/freshness.json (Claude_247) = per target year Y, top-5 % capture by issue month for the forecast
   with the maps public then ('maps', part 1), with alerts ('alerts': [estimate, lo, hi], model B), the newest-maps level,
   and the release dates of the yearly Hansen maps. One year at a time, chosen by the buttons. */
(function () {
  const DATA = new URLSearchParams(location.search).get('data') || new URL('data/', location.href).href;
  const el = document.getElementById('fresh-chart');
  if (!el) return;
  const C = { maps: '#2a78d6', alerts: '#eb6834', newest: '#6b7280' };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  fetch(DATA + 'freshness.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(d => {
    const tabs = document.getElementById('fresh-tabs');
    tabs.innerHTML = d.years.map((y, i) => `<button role="tab" data-i="${i}">Forecast for ${y.Y}</button>`).join('');
    document.getElementById('fresh-legend').innerHTML =
      `<span><span class="k" style="background:${C.maps}"></span>Yearly maps public at the time</span>` +
      `<span><span class="k" style="background:${C.alerts}"></span>+ deforestation alerts (shaded: 95 % interval)</span>` +
      `<span><span class="k" style="background:repeating-linear-gradient(90deg, ${C.newest} 0 5px, transparent 5px 8px)">` +
      `</span>Level with the newest maps</span>`;
    const draw = i => {
      [...tabs.children].forEach((b, j) => b.classList.toggle('on', j === i));
      const y = d.years[i], Y = y.Y;
      const months = [];                                  // 24 issue months: Jan Y-1 ... Dec Y
      for (let k = 0; k < 24; k++) months.push(`${Y - 1 + Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}`);
      const W = 760, H = 340, m = { l: 48, r: 16, t: 14, b: 46 };
      const X = k => m.l + k / 24 * (W - m.l - m.r), Yv = v => H - m.b - (v - 0.2) / 0.8 * (H - m.t - m.b);
      const step = (key, pick) => {                       // step line: value holds for the whole issue month
        let s = '', open = false;
        months.forEach((mo, k) => {
          const v = y.series[key][mo];
          if (v === undefined) { open = false; return; }
          const val = pick(v);
          s += `${open ? 'L' : 'M'}${X(k).toFixed(1)},${Yv(val).toFixed(1)}L${X(k + 1).toFixed(1)},${Yv(val).toFixed(1)}`;
          open = true;
        });
        return s;
      };
      let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Forecast quality by issue month for ${Y}"><g class="grid">`;
      for (let v = 0.2; v <= 1.0001; v += 0.2) s += `<line x1="${X(0)}" x2="${X(24)}" y1="${Yv(v)}" y2="${Yv(v)}"/>`;
      s += '</g><g class="axis">';
      for (let v = 0.2; v <= 1.0001; v += 0.2) s += `<text x="${m.l - 6}" y="${Yv(v) + 4}" text-anchor="end">${Math.round(v * 100)} %</text>`;
      [0, 6, 12, 18].forEach(k => { s += `<text x="${X(k)}" y="${H - m.b + 15}" text-anchor="start">${MON[k % 12]} ${Y - 1 + Math.floor(k / 12)}</text>`; });
      s += `<text x="${X(12)}" y="${H - 6}" text-anchor="middle">Month the forecast is made</text></g>`;
      s += `<line x1="${X(12)}" x2="${X(12)}" y1="${Yv(0.2)}" y2="${Yv(1)}" stroke="#c9d1c7" stroke-width="1"/>`;
      // releases of the yearly Hansen maps inside the window
      Object.values(d.hansen_release).forEach(r => {
        const [ry, rm, rd] = r.split('-').map(Number), k = (ry - (Y - 1)) * 12 + (rm - 1) + (rd - 1) / 31;
        if (k >= 0 && k <= 24) s += `<line x1="${X(k)}" x2="${X(k)}" y1="${Yv(0.2)}" y2="${Yv(1)}" stroke="#4b5a52" stroke-width="1" stroke-dasharray="2 3"/>` +
          `<text class="axis" x="${X(k) + 3}" y="${Yv(1) + 11}" style="font-size:10px;fill:#7a877f">new yearly map</text>`;
      });
      // interval band of the alerts model
      const band = months.map((mo, k) => [k, y.series.alerts[mo]]).filter(x => x[1]);
      if (band.length) {
        const top = band.map(([k, v]) => `${X(k)},${Yv(v[2])} ${X(k + 1)},${Yv(v[2])}`).join(' ');
        const bot = band.slice().reverse().map(([k, v]) => `${X(k + 1)},${Yv(v[1])} ${X(k)},${Yv(v[1])}`).join(' ');
        s += `<polygon points="${top} ${bot}" fill="${C.alerts}" opacity="0.15"/>`;
      }
      s += `<line x1="${X(0)}" x2="${X(24)}" y1="${Yv(y.newest_maps)}" y2="${Yv(y.newest_maps)}" stroke="${C.newest}" stroke-width="1.5" stroke-dasharray="5 4"/>`;
      s += `<path d="${step('maps', v => v)}" fill="none" stroke="${C.maps}" stroke-width="2"/>`;
      s += `<path d="${step('alerts', v => v[0])}" fill="none" stroke="${C.alerts}" stroke-width="2"/>`;
      s += `<rect id="fh" x="${X(0)}" y="${Yv(1)}" width="${X(24) - X(0)}" height="${Yv(0.2) - Yv(1)}" fill="transparent"/>`;
      s += `<line id="fx" y1="${Yv(0.2)}" y2="${Yv(1)}" stroke="#4b5a52" visibility="hidden"/></svg>`;
      el.innerHTML = s + '<div class="tip" id="ftip"></div>';
      const svg = el.querySelector('svg'), tip = el.querySelector('#ftip'), fx = el.querySelector('#fx');
      el.querySelector('#fh').addEventListener('mousemove', e => {
        const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
        const q = p.matrixTransform(svg.getScreenCTM().inverse());
        const k = Math.min(23, Math.max(0, Math.floor((q.x - m.l) / (W - m.l - m.r) * 24))), mo = months[k];
        fx.setAttribute('x1', X(k + 0.5)); fx.setAttribute('x2', X(k + 0.5)); fx.setAttribute('visibility', 'visible');
        const a = y.series.alerts[mo], b = y.series.maps[mo], f = v => (100 * v).toFixed(1) + ' %';
        tip.innerHTML = `<strong>Forecast for ${Y}, made ${MON[k % 12]} ${mo.slice(0, 4)}</strong><br>` +
          `Maps only: ${b !== undefined ? f(b) : '–'}<br>With alerts: ${a ? `${f(a[0])} <span class="ci">[${f(a[1])}, ${f(a[2])}]</span>` : '–'}` +
          `<br><span class="ci">Newest maps: ${f(y.newest_maps)}</span>`;
        const box = el.getBoundingClientRect(), left = e.clientX - box.left + 14;
        tip.style.display = 'block';
        tip.style.left = (left + tip.offsetWidth > box.width ? left - tip.offsetWidth - 28 : left) + 'px';
        tip.style.top = (e.clientY - box.top + 10) + 'px';
      });
      el.querySelector('#fh').addEventListener('mouseleave', () => { tip.style.display = 'none'; fx.setAttribute('visibility', 'hidden'); });
    };
    tabs.addEventListener('click', e => { const b = e.target.closest('button'); if (b) draw(Number(b.dataset.i)); });
    draw(d.years.length - 1);
  }).catch(() => { el.textContent = 'Chart data not published yet.'; });
})();
