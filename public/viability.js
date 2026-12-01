// Módulo Viabilidade & Ocupação FTTH em Tempo Real (OZmap API v2 via Cloudflare Pages Function)
'use strict';

(() => {
  const vState = {
    mounted: false,
    tab: 'viability', // 'viability' | 'occupancy'
    addressQuery: '',
    geoResults: [],
    geoBusy: false,
    coordInput: '',
    lat: '',
    lng: '',
    radius: 300,
    busy: false,
    error: '',
    result: null,
    copyNotice: '',
    // Ocupação por projeto
    projects: [],
    selectedProject: '',
    occBusy: false,
    occError: '',
    occData: null
  };

  let vMap = null;
  let vLeafletPromise = null;
  const escV = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function proxyBase() {
    return String(window.VOANET_SYNC_CONFIG?.ozmap?.proxy || '/api/ozmap').replace(/\/$/, '');
  }

  async function apiGet(path) {
    const headers = { Accept: 'application/json' };
    if (typeof googleAccessKey === 'string' && googleAccessKey) headers['X-Portal-Token'] = googleAccessKey;
    const res = await fetch(proxyBase() + path, { headers });
    let data = null;
    try { data = await res.json(); } catch (_) {}
    if (!res.ok || !data?.ok) throw Error(data?.error || `Erro HTTP ${res.status} na consulta OZmap.`);
    return data;
  }

  function parseCoordPair(raw) {
    const m = String(raw || '').trim().match(/(-?\d+[.,]\d+)\s*[,;\s]+\s*(-?\d+[.,]\d+)/);
    if (!m) return null;
    const lat = Number(m[1].replace(',', '.'));
    const lng = Number(m[2].replace(',', '.'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng };
  }

  async function loadProjectsOnce() {
    if (vState.projects.length) return;
    try {
      const res = await apiGet('/projects');
      vState.projects = res.projects || [];
      render();
    } catch (_) {}
  }

  async function runGeocode() {
    const q = vState.addressQuery.trim();
    const pair = parseCoordPair(q);
    if (pair) {
      vState.lat = pair.lat.toFixed(6);
      vState.lng = pair.lng.toFixed(6);
      vState.geoResults = [];
      runViability();
      return;
    }
    if (q.length < 3) {
      vState.error = 'Digite um endereço (ex.: Rua X, Candeias BA) ou cole coordenadas latitude, longitude.';
      render();
      return;
    }
    vState.geoBusy = true;
    vState.error = '';
    render();
    try {
      const res = await apiGet(`/geocode?q=${encodeURIComponent(q)}`);
      vState.geoResults = res.results || [];
      if (!vState.geoResults.length) vState.error = 'Endereço não encontrado. Tente incluir cidade/estado ou informar coordenadas GPS.';
      else if (vState.geoResults.length === 1) {
        vState.lat = vState.geoResults[0].lat.toFixed(6);
        vState.lng = vState.geoResults[0].lng.toFixed(6);
        vState.geoResults = [];
        vState.geoBusy = false;
        return runViability();
      }
    } catch (err) {
      vState.error = err.message;
    } finally {
      vState.geoBusy = false;
      render();
    }
  }

  async function runViability() {
    const lat = Number(String(vState.lat || '').replace(',', '.'));
    const lng = Number(String(vState.lng || '').replace(',', '.'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      vState.error = 'Informe latitude e longitude válidas (ou busque um endereço / use o GPS).';
      render();
      return;
    }
    vState.busy = true;
    vState.error = '';
    vState.copyNotice = '';
    render();
    try {
      vState.result = await apiGet(`/viability?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}&radius=${vState.radius}`);
    } catch (err) {
      vState.error = err.message;
    } finally {
      vState.busy = false;
      render();
      if (vState.result) mountViabilityMap(vState.result);
    }
  }

  async function runOccupancy() {
    vState.occBusy = true;
    vState.occError = '';
    render();
    try {
      vState.occData = await apiGet(`/occupancy?project=${encodeURIComponent(vState.selectedProject)}`);
    } catch (err) {
      vState.occError = err.message;
    } finally {
      vState.occBusy = false;
      render();
    }
  }

  function loadLeaflet() {
    return window.OTDR_ENGINE.loadMapEngine();
  }

  async function mountViabilityMap(res) {
    const el = document.getElementById('viab-map-box');
    const q = res?.query || (res?.point ? { lat: res.point.lat, lng: res.point.lng, radius: res.radius || 300 } : null);
    if (!el || !q) return;
    if (vMap) { try { vMap.remove(); } catch (_) {} vMap = null; }
    try {
      const L = await loadLeaflet();
      if (!el.isConnected) return;
      el.innerHTML = '';
      vMap = L.map(el).setView([q.lat, q.lng], 16);
      window.OTDR_ENGINE.addOpenFreeMapLayer(L, vMap);
      L.circle([q.lat, q.lng], {
        radius: q.radius, color: '#1a6498', fillColor: '#1a6498', fillOpacity: 0.08, weight: 1.5, dashArray: '6 4'
      }).addTo(vMap);
      L.circleMarker([q.lat, q.lng], {
        radius: 9, color: '#fff', weight: 3, fillColor: '#1a6498', fillOpacity: 1
      }).bindPopup(`<strong>Ponto consultado</strong><br>${q.lat}, ${q.lng}<br>Clique em outro ponto do mapa para reconsultar`).addTo(vMap);
      for (const b of res.boxes || []) {
        L.circleMarker([b.lat, b.lng], {
          radius: 8, color: '#fff', weight: 2, fillColor: '#168653', fillOpacity: 1
        }).bindPopup(`<strong>${escV(b.name)} (${escV(b.boxTypeCode || 'CTO')})</strong><br>Drop: <strong>${b.distanceMeters} m</strong><br>Portas livres: <strong>${b.freePorts}</strong>/${b.totalPorts}`).addTo(vMap);
      }
      for (const b of res.refusedBoxes || []) {
        const why = Array.isArray(b.reasons) ? b.reasons.join('; ') : (b.reason || 'Indisponível');
        L.circleMarker([b.lat, b.lng], {
          radius: 6, color: '#fff', weight: 1.5, fillColor: '#c91c27', fillOpacity: 0.85
        }).bindPopup(`<strong>${escV(b.name)} (${escV(b.boxTypeCode || 'CTO')})</strong><br>${escV(why)}`).addTo(vMap);
      }
      vMap.on('click', ev => {
        vState.lat = ev.latlng.lat.toFixed(6);
        vState.lng = ev.latlng.lng.toFixed(6);
        runViability();
      });
    } catch (_) {
      el.innerHTML = '<div class="empty">Mapa indisponível offline. Confira as distâncias e coordenadas na tabela abaixo.</div>';
    }
  }

  function render() {
    const pane = document.getElementById('portal-viability-pane');
    if (!pane || pane.hidden) return;
    const r = vState.result;
    const occ = vState.occData;

    pane.innerHTML = `<div class="viab-shell">
      <header class="viab-hero">
        <div>
          <div class="eyebrow">OZmap em Tempo Real · Comercial &amp; Engenharia FTTH</div>
          <h1>Viabilidade &amp; Ocupação FTTH</h1>
          <p>Consulte CTOs disponíveis, portas livres e distância de drop por endereço, coordenada GPS ou clique direto no mapa — e acompanhe a ocupação e certificação por projeto.</p>
        </div>
        <div class="otdr-mode-tabs" role="tablist" style="margin:0">
          <button type="button" role="tab" aria-selected="${vState.tab === 'viability'}" class="${vState.tab === 'viability' ? 'active' : ''}" data-viab-tab="viability">Consulta de Viabilidade</button>
          <button type="button" role="tab" aria-selected="${vState.tab === 'occupancy'}" class="${vState.tab === 'occupancy' ? 'active' : ''}" data-viab-tab="occupancy">Ocupação por Projeto</button>
        </div>
      </header>

      ${vState.tab === 'viability' ? `
        <section class="card">
          <div class="grid">
            <div class="field full">
              <label for="viab-addr">Endereço ou Coordenadas (cole direto do Google Maps)</label>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <input id="viab-addr" type="search" style="flex:1 1 260px" value="${escV(vState.addressQuery)}" placeholder="Ex.: Av. Principal, Candeias BA ou -12.6656, -38.5427">
                <button type="button" class="btn tiny" data-viab-geo ${vState.geoBusy ? 'disabled' : ''}>${vState.geoBusy ? 'Buscando…' : 'Buscar endereço'}</button>
                <button type="button" class="btn tiny" data-viab-gps>Usar meu GPS</button>
              </div>
              ${vState.geoResults.length ? `<div class="viab-geo-list">${vState.geoResults.map((g, i) => `<button type="button" class="viab-geo-item" data-viab-pick-geo="${i}"><strong>${escV(g.label)}</strong> <small class="muted">(${g.lat.toFixed(5)}, ${g.lng.toFixed(5)})</small></button>`).join('')}</div>` : ''}
            </div>
            <div class="field">
              <label for="viab-lat">Latitude</label>
              <input id="viab-lat" type="text" value="${escV(vState.lat)}" placeholder="Ex.: -12.665647">
            </div>
            <div class="field">
              <label for="viab-lng">Longitude</label>
              <input id="viab-lng" type="text" value="${escV(vState.lng)}" placeholder="Ex.: -38.542742">
            </div>
            <div class="field">
              <label for="viab-radius">Raio máximo de atendimento</label>
              <div class="otdr-presets">
                ${[150, 300, 500, 800].map(rad => `<button type="button" class="${vState.radius === rad ? 'active' : ''}" data-viab-radius="${rad}">${rad} m</button>`).join('')}
              </div>
            </div>
            <div class="field" style="justify-content:end">
              <button type="button" class="btn primary" data-viab-run ${vState.busy ? 'disabled' : ''}>${vState.busy ? 'Consultando OZmap…' : 'Consultar viabilidade FTTH'}</button>
            </div>
          </div>
          ${vState.error ? `<p class="notice" role="alert" style="margin-top:12px">${escV(vState.error)}</p>` : ''}
        </section>

        ${r ? `<section class="card">
          <div class="viab-verdict ${r.viable ? '' : 'inviable'}">
            <div>
              <div class="eyebrow">${r.viable ? 'Atendimento disponível no OZmap' : 'Sem viabilidade automática no raio'}</div>
              <h2>${r.viable ? `VIÁVEL · ${r.summary.viableBoxes} CTO(s) · ${r.summary.totalFreePorts} porta(s) livres` : `INVIÁVEL no raio de ${r.query.radius} m`}</h2>
              <p class="small muted" style="margin:0">${r.summary.nearestBoxName ? `Caixa mais próxima: <strong>${escV(r.summary.nearestBoxName)}</strong> a <strong>${r.summary.nearestDistanceMeters} m</strong> · Clique em qualquer ponto do mapa para reconsultar.` : 'Tente ampliar o raio ou conferir caixas recusadas abaixo.'}</p>
            </div>
            <div class="btnrow">
              <a class="btn tiny" href="${escV(r.googleMapsUrl)}" target="_blank" rel="noopener noreferrer">Abrir no Maps</a>
              <button type="button" class="btn tiny primary" data-viab-copy>Copiar resposta</button>
            </div>
          </div>
          ${vState.copyNotice ? `<p class="small muted" role="status">${escV(vState.copyNotice)}</p>` : ''}

          <div class="viab-kpis">
            <div class="viab-kpi ok"><strong>${r.summary?.viableBoxes ?? r.summary?.viableCount ?? (r.boxes || []).length}</strong><span>CTOs viáveis</span></div>
            <div class="viab-kpi info"><strong>${r.summary?.totalFreePorts ?? 0}</strong><span>Portas livres</span></div>
            <div class="viab-kpi"><strong>${r.summary?.nearestDistanceMeters != null ? r.summary.nearestDistanceMeters + ' m' : '—'}</strong><span>Drop mais curto</span></div>
            <div class="viab-kpi ${(r.summary?.refusedBoxes ?? r.summary?.refusedCount ?? (r.refusedBoxes || []).length) ? 'warn' : ''}"><strong>${r.summary?.refusedBoxes ?? r.summary?.refusedCount ?? (r.refusedBoxes || []).length}</strong><span>Caixas recusadas no raio</span></div>
          </div>

          <div id="viab-map-box" class="viab-map"></div>

          <h3>CTOs viáveis no raio (${(r.boxes || []).length})</h3>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Caixa</th><th>Projeto</th><th>Distância drop</th><th>Portas livres</th><th>Ocupação</th><th>Splitters</th><th>Status OZmap</th><th>Localização</th></tr></thead>
              <tbody>
                ${(r.boxes || []).length ? (r.boxes || []).map((b, idx) => {
                  const pct = Number(b.occupancyPct) || 0;
                  const barColor = pct >= 85 ? '#c91c27' : pct >= 60 ? '#d98212' : '#168653';
                  const spl = Array.isArray(b.splitters) ? b.splitters.join(', ') : (b.pon || '—');
                  const hasCoords = Number.isFinite(Number(b.lat)) && Number.isFinite(Number(b.lng));
                  const mapsUrl = hasCoords ? `https://www.google.com/maps?q=${b.lat},${b.lng}` : '';
                  const tgText = `CTO ${b.name}${b.projectName ? ' (' + b.projectName + ')' : ''} · Drop: ${b.distanceMeters} m · ${b.freePorts}/${b.totalPorts} portas livres`;
                  const tgUrl = hasCoords ? `https://t.me/share/url?url=${encodeURIComponent(mapsUrl)}&text=${encodeURIComponent(tgText)}` : '';
                  return `<tr>
                    <td><strong>${escV(b.name)}</strong><br><small class="muted">${escV(b.boxTypeCode || 'CTO')}</small></td>
                    <td>${escV(b.projectName || '—')}</td>
                    <td><strong>${b.distanceMeters} m</strong></td>
                    <td><span class="tag green">${b.freePorts} livres</span> <small class="muted">/ ${b.totalPorts}</small></td>
                    <td><span class="viab-occ-bar"><i style="width:${pct}%;background:${barColor}"></i></span>${pct}%</td>
                    <td class="small">${escV(spl || '—')}</td>
                    <td>${b.implanted ? '<span class="tag green">Implantada</span>' : '<span class="tag amber">Projeto</span>'} ${b.certified ? '<span class="tag green">Certificada</span>' : ''}</td>
                    <td>${hasCoords ? `<div style="display:flex;gap:4px;flex-wrap:nowrap"><button type="button" class="btn tiny" data-viab-copy-box="${idx}" title="Copiar link da localização desta caixa">📋 Copiar</button><a class="btn tiny" href="${escV(tgUrl)}" target="_blank" rel="noopener noreferrer" title="Enviar localização desta caixa no Telegram">✈️ Telegram</a><a class="btn tiny" href="${escV(mapsUrl)}" target="_blank" rel="noopener noreferrer" title="Abrir caixa no Google Maps">🗺</a></div>` : '—'}</td>
                  </tr>`;
                }).join('') : '<tr><td colspan="8" class="muted">Nenhuma CTO viável encontrada neste raio.</td></tr>'}
              </tbody>
            </table>
          </div>

          ${(r.refusedBoxes || []).length ? `<details style="margin-top:14px">
            <summary style="cursor:pointer;font-weight:700">Ver caixas no raio não atendíveis (${(r.refusedBoxes || []).length})</summary>
            <div class="table-scroll" style="margin-top:8px">
              <table class="data-table">
                <thead><tr><th>Caixa</th><th>Tipo</th><th>Projeto</th><th>Distância</th><th>Motivo da recusa</th></tr></thead>
                <tbody>${(r.refusedBoxes || []).map(b => {
                  const why = Array.isArray(b.reasons) ? b.reasons.join(' · ') : (b.reason || 'Sem disponibilidade');
                  return `<tr><td><strong>${escV(b.name)}</strong></td><td>${escV(b.boxTypeCode || 'CTO')}</td><td>${escV(b.projectName || '—')}</td><td>${b.distanceMeters} m</td><td class="small">${escV(why)}</td></tr>`;
                }).join('')}</tbody>
              </table>
            </div>
          </details>` : ''}
        </section>` : ''}
      ` : `
        <section class="card">
          <div class="grid">
            <div class="field">
              <label for="viab-occ-project">Projeto OZmap</label>
              <select id="viab-occ-project">
                <option value="">Todos os projetos (${vState.projects.length})</option>
                ${vState.projects.map(p => `<option value="${escV(p.id)}" ${vState.selectedProject === p.id ? 'selected' : ''}>${escV(p.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field" style="justify-content:end">
              <button type="button" class="btn primary" data-viab-occ-run ${vState.occBusy ? 'disabled' : ''}>${vState.occBusy ? 'Analisando OZmap…' : 'Carregar ocupação e governança'}</button>
            </div>
          </div>
          ${vState.occError ? `<p class="notice" role="alert" style="margin-top:12px">${escV(vState.occError)}</p>` : ''}
        </section>

        ${occ ? (() => {
          const totals = occ.totals || {
            ctosTotal: occ.summary?.totalCtos ?? occ.summary?.totalBoxes ?? 0,
            splittersTotal: occ.summary?.splittersTotal ?? occ.summary?.totalCtos ?? 0,
            cablesTotal: occ.summary?.totalCables ?? 0
          };
          const gov = occ.governance || {
            implantedPct: occ.summary?.totalCtos ? Math.round(((occ.summary.totalCtos - (occ.summary.notImplantedCount || 0)) / occ.summary.totalCtos) * 100) : 0,
            certifiedPct: occ.summary?.totalCtos ? Math.round(((occ.summary.totalCtos - (occ.summary.notCertifiedCount || 0)) / occ.summary.totalCtos) * 100) : 0
          };
          const spl = occ.splitters || { occupancyPct: occ.summary?.occupancyPct ?? 0 };
          const list = occ.sampleBoxes || occ.boxes || [];
          return `<section class="card">
          <div class="card-head">
            <div><h2>${escV(occ.projectName || 'Projeto OZmap')}</h2><p class="muted small">Indicadores consolidados diretamente da API v2 do OZmap (amostra de até 200 CTOs e 200 splitters).</p></div>
          </div>
          <div class="viab-kpis">
            <div class="viab-kpi info"><strong>${Number(totals.ctosTotal || 0).toLocaleString('pt-BR')}</strong><span>Total de CTOs</span></div>
            <div class="viab-kpi"><strong>${Number(totals.splittersTotal || 0).toLocaleString('pt-BR')}</strong><span>Splitters cadastrados</span></div>
            <div class="viab-kpi"><strong>${Number(totals.cablesTotal || 0).toLocaleString('pt-BR')}</strong><span>Cabos no projeto</span></div>
            <div class="viab-kpi ok"><strong>${gov.implantedPct}%</strong><span>CTOs implantadas</span></div>
            <div class="viab-kpi ${gov.certifiedPct < 50 ? 'warn' : 'ok'}"><strong>${gov.certifiedPct}%</strong><span>CTOs certificadas</span></div>
            <div class="viab-kpi ${spl.occupancyPct >= 80 ? 'crit' : 'ok'}"><strong>${spl.occupancyPct}%</strong><span>Ocupação estimada</span></div>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>CTO</th><th>Projeto</th><th>Implantação</th><th>Certificação</th><th>Coordenadas</th><th>Ação</th></tr></thead>
              <tbody>${list.map(b => `<tr>
                <td><strong>${escV(b.name)}</strong></td>
                <td>${escV(b.projectName || occ.projectName || '—')}</td>
                <td>${b.implanted ? '<span class="tag green">Implantada</span>' : '<span class="tag amber">Em projeto</span>'}${b.draft ? ' <span class="tag red">Rascunho</span>' : ''}</td>
                <td>${b.certified ? '<span class="tag green">Certificada</span>' : '<span class="tag">Pendente</span>'}</td>
                <td class="small">${b.lat != null && b.lng != null ? `${Number(b.lat).toFixed(5)}, ${Number(b.lng).toFixed(5)}` : '—'}</td>
                <td>${b.lat != null && b.lng != null ? `<button type="button" class="btn tiny" data-viab-check-pt="${b.lat},${b.lng}">Ver viabilidade</button>` : '—'}</td>
              </tr>`).join('') || '<tr><td colspan="6" class="muted">Nenhuma CTO listada na amostra.</td></tr>'}</tbody>
            </table>
          </div>
        </section>`;
        })() : ''}
      `}
    </div>`;
  }

  function bindEvents() {
    const pane = document.getElementById('portal-viability-pane');
    if (!pane || pane.dataset.viabBound) return;
    pane.dataset.viabBound = '1';

    pane.addEventListener('input', e => {
      if (e.target.id === 'viab-addr') vState.addressQuery = e.target.value;
      if (e.target.id === 'viab-lat') vState.lat = e.target.value;
      if (e.target.id === 'viab-lng') vState.lng = e.target.value;
    });
    pane.addEventListener('change', e => {
      if (e.target.id === 'viab-occ-project') { vState.selectedProject = e.target.value; runOccupancy(); }
    });
    pane.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.id === 'viab-addr') { e.preventDefault(); runGeocode(); }
    });
    pane.addEventListener('click', e => {
      const tabBtn = e.target.closest('[data-viab-tab]');
      if (tabBtn) {
        vState.tab = tabBtn.dataset.viabTab;
        render();
        if (vState.tab === 'occupancy' && !vState.occData) runOccupancy();
        if (vState.tab === 'viability' && vState.result) mountViabilityMap(vState.result);
        return;
      }
      const radBtn = e.target.closest('[data-viab-radius]');
      if (radBtn) {
        vState.radius = Number(radBtn.dataset.viabRadius) || 300;
        render();
        if (String(vState.lat || '').trim() !== '' && String(vState.lng || '').trim() !== '') runViability();
        else if (vState.addressQuery.trim().length >= 3) runGeocode();
        else if (vState.result) runViability();
        return;
      }
      if (e.target.closest('[data-viab-geo]')) { runGeocode(); return; }
      if (e.target.closest('[data-viab-run]')) { runViability(); return; }
      if (e.target.closest('[data-viab-occ-run]')) { runOccupancy(); return; }
      if (e.target.closest('[data-viab-gps]')) {
        if (!('geolocation' in navigator)) { vState.error = 'GPS indisponível neste dispositivo.'; render(); return; }
        navigator.geolocation.getCurrentPosition(pos => {
          vState.lat = pos.coords.latitude.toFixed(6);
          vState.lng = pos.coords.longitude.toFixed(6);
          runViability();
        }, err => { vState.error = 'Não foi possível obter o GPS: ' + err.message; render(); }, { enableHighAccuracy: true, timeout: 12000 });
        return;
      }
      const pickGeo = e.target.closest('[data-viab-pick-geo]');
      if (pickGeo) {
        const g = vState.geoResults[Number(pickGeo.dataset.viabPickGeo)];
        if (g) {
          vState.lat = g.lat.toFixed(6);
          vState.lng = g.lng.toFixed(6);
          vState.addressQuery = g.label;
          vState.geoResults = [];
          runViability();
        }
        return;
      }
      const checkPt = e.target.closest('[data-viab-check-pt]');
      if (checkPt) {
        const [lat, lng] = checkPt.dataset.viabCheckPt.split(',');
        vState.lat = lat; vState.lng = lng; vState.tab = 'viability';
        runViability();
        return;
      }
      const copyBoxBtn = e.target.closest('[data-viab-copy-box]');
      if (copyBoxBtn && vState.result?.boxes) {
        const b = vState.result.boxes[Number(copyBoxBtn.dataset.viabCopyBox)];
        if (b && Number.isFinite(Number(b.lat)) && Number.isFinite(Number(b.lng))) {
          const mapsUrl = `https://www.google.com/maps?q=${b.lat},${b.lng}`;
          const txt = [
            `📍 *${b.name}* (${b.boxTypeCode || 'CTO'}${b.projectName ? ' · ' + b.projectName : ''})`,
            `• Drop estimado: ${b.distanceMeters} m · Portas livres: ${b.freePorts}/${b.totalPorts}`,
            `• Localização: ${mapsUrl}`
          ].join('\n');
          navigator.clipboard?.writeText(txt)
            .then(() => { vState.copyNotice = `Localização da caixa ${b.name} copiada! Só colar no Telegram.`; render(); if (vState.result) mountViabilityMap(vState.result); })
            .catch(() => { window.prompt('Copie o link da caixa:', txt); });
        }
        return;
      }
      if (e.target.closest('[data-viab-copy]') && vState.result) {
        const r = vState.result;
        const txt = [
          `*VIABILIDADE FTTH · InfratoolsVoanet (OZmap)*`,
          `• Status: ${r.viable ? 'VIÁVEL' : 'INVIÁVEL'} (raio ${r.query.radius} m)`,
          `• Coordenadas: ${r.query.lat}, ${r.query.lng}`,
          r.boxes[0] ? `• CTO mais próxima: ${r.boxes[0].name} (${r.boxes[0].distanceMeters} m · ${r.boxes[0].freePorts} portas livres)` : '',
          `• Total no raio: ${r.summary.viableBoxes} CTO(s) viáveis · ${r.summary.totalFreePorts} porta(s) livres`,
          `• Maps: ${r.googleMapsUrl}`
        ].filter(Boolean).join('\n');
        navigator.clipboard?.writeText(txt).then(() => { vState.copyNotice = 'Resumo copiado para a área de transferência!'; render(); }).catch(() => {});
      }
    });
  }

  window.mountViabilityModule = function mountViabilityModule() {
    bindEvents();
    if (!vState.mounted) {
      vState.mounted = true;
      loadProjectsOnce();
    }
    render();
    if (vState.tab === 'viability' && vState.result) mountViabilityMap(vState.result);
  };

  window.resetViabilityModule = function resetViabilityModule() {
    vState.mounted = false;
    vState.result = null;
    vState.occData = null;
    vState.projects = [];
    vState.error = '';
    if (vMap) { try { vMap.remove(); } catch (_) {} vMap = null; }
  };
})();
