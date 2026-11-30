// Módulo OTDR + OZmap — Análise de arquivos .SOR / PDF OTDR e localização exata de rompimento/atenuação.
'use strict';

(() => {
  const INCIDENTS_KEY = 'infratools_otdr_incidents_v1';
  const INCIDENT_CAUSES = [
    'Linha de pipa / cerol',
    'Veículo / caminhão',
    'Poda / queda de árvore',
    'Roedor / animal',
    'Vandalismo / furto',
    'Atenuação / fusão degradada',
    'Chuva / vento forte',
    'Outro'
  ];

  const state = {
    mounted: false,
    viewTab: 'locator', // 'locator' | 'history'
    mode: 'ozmap', // 'ozmap' | 'kml'
    proxyOnline: null,
    proxyMessage: '',
    parsed: null,
    parseError: '',
    selectedEventIndex: -1,
    manualMeters: '',
    manualUnit: 'm',
    launchCableMeters: 0,
    extraSlackPct: 0,
    maxSpliceDb: 0.35,
    maxConnectorDb: 0.75,
    // OZmap live state
    projects: [],
    projectsLoaded: false,
    selectedProject: '',
    searchQuery: '',
    searchKind: 'all', // 'all' | 'pop' | 'ceo' | 'box' | 'cable'
    searchPage: 1,
    searchBusy: false,
    searchResults: null,
    selectedOrigin: null, // { id, kind, name, lat, lng }
    originCables: [],
    selectedCableId: '',
    branchPath: [],
    // KML offline state
    kmlName: '',
    kmlNetwork: null,
    kmlCableId: '',
    kmlReverse: false,
    // Trace result
    traceBusy: false,
    traceError: '',
    traceResult: null,
    copyNotice: '',
    // Histórico de Rompimentos & Mapa de Calor
    saveFormOpen: false,
    incidents: [],
    incFilterQuery: '',
    incFilterCause: '',
    // Análise em Lote (Pastas de PDFs / múltiplos .SOR / .ZIP)
    batchItems: [],
    batchBusy: false,
    batchProgress: '',
    batchFilter: 'all', // 'all' | 'break' | 'warn' | 'ok'
    batchQuery: '',
    activeBatchId: ''
  };

  let searchTimer = null;
  let leafletPromise = null;
  let leafletMap = null;
  let heatMap = null;

  function loadIncidents() {
    try {
      const raw = localStorage.getItem(INCIDENTS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      state.incidents = Array.isArray(parsed) ? parsed : [];
    } catch (_) { state.incidents = []; }
  }
  function saveIncidents() {
    try { localStorage.setItem(INCIDENTS_KEY, JSON.stringify(state.incidents)); } catch (_) {}
  }

  const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtMeters = m => {
    const n = Number(m);
    if (!Number.isFinite(n)) return '—';
    return n >= 1000 ? `${(n / 1000).toFixed(3).replace('.', ',')} km (${Math.round(n).toLocaleString('pt-BR')} m)` : `${n.toFixed(1).replace('.', ',')} m`;
  };
  const fmtShortM = m => {
    const n = Number(m);
    if (!Number.isFinite(n)) return '—';
    return n >= 1000 ? `${(n / 1000).toFixed(2).replace('.', ',')} km` : `${Math.round(n)} m`;
  };

  function getProxyBase() {
    return String(window.VOANET_SYNC_CONFIG?.ozmap?.proxy || '/api/ozmap').replace(/\/$/, '');
  }

  function getTargetMeters() {
    const manual = Number(String(state.manualMeters || '').replace(',', '.'));
    if (Number.isFinite(manual) && manual > 0) {
      return state.manualUnit === 'km' ? manual * 1000 : manual;
    }
    const ev = state.parsed?.events?.[state.selectedEventIndex];
    if (ev && Number.isFinite(ev.distanceMeters)) return ev.distanceMeters;
    return 0;
  }

  async function ozApi(path, { method = 'GET', body } = {}) {
    const url = getProxyBase() + path;
    const headers = { Accept: 'application/json' };
    if (typeof googleAccessKey === 'string' && googleAccessKey) headers['X-Portal-Token'] = googleAccessKey;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    let data = null;
    try { data = await res.json(); } catch (_) {}
    if (!res.ok || !data?.ok) {
      throw Error(data?.error || `Falha na consulta OZmap (HTTP ${res.status}).`);
    }
    return data;
  }

  async function checkProxyHealth() {
    try {
      const res = await fetch(getProxyBase() + '/health', { cache: 'no-store' });
      const data = await res.json();
      state.proxyOnline = Boolean(data?.ok && data?.configured);
      state.proxyMessage = state.proxyOnline ? 'OZmap conectado via Cloudflare' : 'Proxy ativo (aguardando credenciais)';
      if (state.proxyOnline && !state.projectsLoaded && typeof googleAccessKey === 'string' && googleAccessKey) {
        await loadProjects();
        if (!state.searchResults) runOzSearch({ reset: true });
      }
    } catch (_) {
      state.proxyOnline = false;
      state.proxyMessage = 'Modo offline / KML (proxy OZmap indisponível localmente)';
      if (state.mode === 'ozmap' && !window.VOANET_SYNC_CONFIG?.demo) {
        state.mode = 'kml';
      }
    }
    render();
  }

  async function loadProjects() {
    try {
      const res = await ozApi('/projects');
      state.projects = res.projects || [];
      state.projectsLoaded = true;
      render();
    } catch (_) {}
  }

  async function runOzSearch({ reset = true } = {}) {
    if (!state.proxyOnline) return;
    const nextPage = reset ? 1 : (state.searchPage + 1);
    state.searchBusy = true;
    state.traceError = '';
    const activeEl = document.activeElement;
    const keepFocus = activeEl?.id === 'otdr-oz-search';
    const selStart = keepFocus ? activeEl.selectionStart : null;
    const selEnd = keepFocus ? activeEl.selectionEnd : null;
    render();
    try {
      const q = encodeURIComponent(state.searchQuery.trim());
      const p = encodeURIComponent(state.selectedProject);
      const k = encodeURIComponent(state.searchKind);
      const res = await ozApi(`/search?q=${q}&project=${p}&kind=${k}&page=${nextPage}`);
      state.searchPage = nextPage;
      if (reset || !state.searchResults) {
        state.searchResults = res;
      } else {
        const merge = (prev, next) => {
          const seen = new Set((prev || []).map(x => x.id));
          return [...(prev || []), ...(next || []).filter(x => !seen.has(x.id))];
        };
        state.searchResults = {
          ...res,
          pops: merge(state.searchResults.pops, res.pops),
          ceos: merge(state.searchResults.ceos, res.ceos),
          boxes: merge(state.searchResults.boxes, res.boxes),
          cables: merge(state.searchResults.cables, res.cables)
        };
      }
    } catch (err) {
      state.traceError = err.message;
    } finally {
      state.searchBusy = false;
      render();
      if (keepFocus) {
        const inp = document.getElementById('otdr-oz-search');
        if (inp) {
          inp.focus({ preventScroll: true });
          if (selStart !== null) inp.setSelectionRange(selStart, selEnd);
        }
      }
    }
  }

  async function selectOzNode(kind, id) {
    state.traceError = '';
    state.branchPath = [];
    state.traceResult = null;
    try {
      const res = await ozApi(`/node?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`);
      state.selectedOrigin = res.node;
      state.originCables = res.cables || [];
      state.selectedCableId = state.originCables[0]?.id || '';
      render();
    } catch (err) {
      state.traceError = err.message;
      render();
    }
  }

  async function selectOzCableDirect(cableId) {
    state.traceError = '';
    state.branchPath = [];
    state.traceResult = null;
    try {
      const res = await ozApi(`/cable?id=${encodeURIComponent(cableId)}`);
      const c = res.cable;
      const origin = c?.boxA || c?.boxB;
      if (origin) {
        await selectOzNode(origin.kind || 'box', origin.id);
        state.selectedCableId = c.id;
        render();
      }
    } catch (err) {
      state.traceError = err.message;
      render();
    }
  }

  async function runTrace() {
    const targetMeters = getTargetMeters();
    if (!targetMeters || targetMeters <= 0) {
      state.traceError = 'Carregue um arquivo OTDR (.SOR ou PDF) ou informe a distância em metros antes de localizar.';
      render();
      return;
    }
    state.traceBusy = true;
    state.traceError = '';
    render();
    try {
      if (state.mode === 'kml') {
        if (!state.kmlNetwork) throw Error('Envie um arquivo KML/KMZ exportado do OZmap para localizar offline.');
        state.traceResult = window.OTDR_ENGINE.traceKmlCable(state.kmlNetwork, state.kmlCableId, targetMeters, {
          reverse: state.kmlReverse,
          launchCableMeters: state.launchCableMeters,
          extraSlackPct: state.extraSlackPct
        });
      } else {
        if (!state.selectedOrigin || !state.selectedCableId) {
          throw Error('Busque e selecione um POP/Caixa de origem e o cabo de saída no OZmap.');
        }
        state.traceResult = await ozApi('/trace', {
          method: 'POST',
          body: {
            originKind: state.selectedOrigin.kind,
            originId: state.selectedOrigin.id,
            cableId: state.selectedCableId,
            targetMeters,
            launchCableMeters: state.launchCableMeters,
            extraSlackPct: state.extraSlackPct,
            branchPath: state.branchPath
          }
        });
      }
    } catch (err) {
      state.traceError = err.message;
    } finally {
      state.traceBusy = false;
      render();
      if (state.traceResult?.point) mountInteractiveMap(state.traceResult);
    }
  }

  function applyParsedOtdr(parsed) {
    state.parsed = parsed;
    state.parseError = '';
    const primary = parsed.summary?.primaryEvent;
    const idx = primary ? parsed.events.findIndex(e => e.number === primary.number && e.distanceMeters === primary.distanceMeters) : (parsed.events.length - 1);
    state.selectedEventIndex = idx >= 0 ? idx : -1;
    if (idx >= 0) {
      state.manualMeters = String(parsed.events[idx].distanceMeters);
      state.manualUnit = 'm';
    }
    if (parsed.meta?.launchCableMeters > 0 && !state.launchCableMeters) {
      state.launchCableMeters = Math.round(parsed.meta.launchCableMeters);
    }
    // Sugere busca automática no OZmap com base na etiqueta/cabo do arquivo OTDR
    const hint = (parsed.meta?.locationA || parsed.meta?.cableId || '').split(/[-_\s]+/).filter(x => x.length >= 3)[0];
    if (hint && !state.searchQuery && state.proxyOnline) {
      state.searchQuery = hint;
      runOzSearch();
    }
    render();
  }

  const OTDR_EXT_RX = /\.(sor|pdf|txt|csv)$/i;

  async function extractZipEntries(buffer, matchRx = OTDR_EXT_RX) {
    const bytes = new Uint8Array(buffer);
    const dv = new DataView(buffer);
    // Localiza End of Central Directory (EOCD 0x06054b50) — suporta ZIPs com Data Descriptor do Windows/SharePoint
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return [];
    const totalEntries = dv.getUint16(eocd + 10, true);
    let cdPos = dv.getUint32(eocd + 16, true);
    const out = [];
    for (let idx = 0; idx < totalEntries && cdPos + 46 <= bytes.length; idx++) {
      if (dv.getUint32(cdPos, true) !== 0x02014b50) break;
      const method = dv.getUint16(cdPos + 10, true);
      const compSize = dv.getUint32(cdPos + 20, true);
      const nameLen = dv.getUint16(cdPos + 28, true);
      const extraLen = dv.getUint16(cdPos + 30, true);
      const commentLen = dv.getUint16(cdPos + 32, true);
      const localOffset = dv.getUint32(cdPos + 42, true);
      const fullName = new TextDecoder('utf-8').decode(bytes.slice(cdPos + 46, cdPos + 46 + nameLen));
      cdPos += 46 + nameLen + extraLen + commentLen;
      const baseName = fullName.split('/').pop() || '';
      if (!baseName || baseName.startsWith('~$') || fullName.includes('__MACOSX/')) continue;
      if (!matchRx.test(baseName)) continue;
      if (localOffset + 30 > bytes.length || dv.getUint32(localOffset, true) !== 0x04034b50) continue;
      const lNameLen = dv.getUint16(localOffset + 26, true);
      const lExtraLen = dv.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const slice = bytes.slice(dataStart, dataStart + compSize);
      try {
        let ab;
        if (method === 0) {
          ab = slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength);
        } else if (method === 8 && typeof DecompressionStream === 'function') {
          const ds = new DecompressionStream('deflate-raw');
          const w = ds.writable.getWriter();
          w.write(slice);
          w.close();
          ab = await new Response(ds.readable).arrayBuffer();
        } else {
          continue;
        }
        out.push({ name: baseName, folderPath: fullName, buffer: ab });
      } catch (_) {}
    }
    return out;
  }

  async function readEntryRecursively(entry, prefix = '') {
    if (!entry) return [];
    if (entry.isFile) {
      return new Promise(resolve => {
        entry.file(f => resolve([{ file: f, folderPath: prefix + f.name }]), () => resolve([]));
      });
    }
    if (entry.isDirectory) {
      const reader = entry.createReader();
      const all = [];
      const readBatch = () => new Promise(resolve => reader.readEntries(resolve, () => resolve([])));
      let batch;
      while ((batch = await readBatch()).length > 0) {
        for (const child of batch) {
          all.push(...await readEntryRecursively(child, prefix + entry.name + '/'));
        }
      }
      return all;
    }
    return [];
  }

  async function collectDroppedItems(dataTransfer) {
    const items = Array.from(dataTransfer?.items || []);
    if (items.length && typeof items[0].webkitGetAsEntry === 'function') {
      const collected = [];
      for (const item of items) {
        const entry = item.webkitGetAsEntry();
        if (entry) collected.push(...await readEntryRecursively(entry));
      }
      if (collected.length) return collected;
    }
    return Array.from(dataTransfer?.files || []).map(f => ({ file: f, folderPath: f.webkitRelativePath || f.name }));
  }

  async function parseOtdrBufferEntry(name, buf) {
    const lower = String(name || '').toLowerCase();
    let parsed;
    if (lower.endsWith('.sor')) {
      parsed = window.OTDR_ENGINE.parseSorBuffer(buf, name);
    } else if (lower.endsWith('.pdf')) {
      const text = await window.OTDR_ENGINE.extractPdfTextBrowser(buf);
      parsed = window.OTDR_ENGINE.parseOtdrPdfText(text, name);
    } else {
      const text = new TextDecoder('utf-8').decode(buf);
      parsed = window.OTDR_ENGINE.parseOtdrPdfText(text, name);
    }
    return window.OTDR_ENGINE.finalizeParsedOtdr(parsed, {
      maxSpliceDb: state.maxSpliceDb,
      maxConnectorDb: state.maxConnectorDb
    });
  }

  async function handleOtdrInputList(rawEntries) {
    const list = Array.isArray(rawEntries) ? rawEntries : [];
    if (!list.length) return;
    state.parseError = '';
    state.batchBusy = true;
    state.batchProgress = 'Preparando arquivos…';
    render();
    try {
      const expanded = [];
      for (const item of list) {
        const f = item.file || item;
        const name = f.name || item.name || 'otdr';
        const folderPath = item.folderPath || f.webkitRelativePath || name;
        if (name.startsWith('~$') || folderPath.includes('__MACOSX/')) continue;
        if (/\.zip$/i.test(name)) {
          const buf = await f.arrayBuffer();
          const inside = await extractZipEntries(buf, OTDR_EXT_RX);
          for (const z of inside) expanded.push({ name: z.name, folderPath: `${name}/${z.folderPath}`, buffer: z.buffer });
        } else if (OTDR_EXT_RX.test(name)) {
          expanded.push({ name, folderPath, file: f });
        }
      }
      if (!expanded.length) {
        state.batchBusy = false;
        state.batchProgress = '';
        state.parseError = 'Nenhum arquivo .PDF, .SOR, .TXT ou .CSV válido encontrado na seleção/pasta.';
        render();
        return;
      }

      // 1 arquivo único → comportamento direto imediato
      if (expanded.length === 1) {
        state.batchItems = [];
        state.activeBatchId = '';
        const one = expanded[0];
        const buf = one.buffer || await one.file.arrayBuffer();
        const parsed = await parseOtdrBufferEntry(one.name, buf);
        state.batchBusy = false;
        state.batchProgress = '';
        if (!parsed.events.length) {
          state.parseError = 'Arquivo lido, mas nenhum evento numérico foi encontrado automaticamente. Informe a distância manualmente no campo ao lado.';
          state.parsed = parsed;
          render();
          return;
        }
        applyParsedOtdr(parsed);
        return;
      }

      // Lote (pasta com vários PDFs / múltiplos .SOR / .ZIP)
      const results = [];
      for (let i = 0; i < expanded.length; i++) {
        const entry = expanded[i];
        state.batchProgress = `Analisando ${i + 1} de ${expanded.length}: ${entry.name}`;
        if (i === 0 || i % 3 === 0) render();
        try {
          const buf = entry.buffer || await entry.file.arrayBuffer();
          const parsed = await parseOtdrBufferEntry(entry.name, buf);
          const primary = parsed.summary?.primaryEvent || null;
          let status = 'ok';
          if (!parsed.events.length) status = 'empty';
          else if (parsed.summary?.breakCount > 0 || primary?.severity === 'break') status = 'break';
          else if (parsed.summary?.highAttenuationCount > 0 || primary?.severity === 'warn') status = 'warn';
          results.push({
            id: 'B-' + (i + 1) + '-' + Date.now().toString(36),
            name: entry.name,
            folderPath: entry.folderPath,
            parsed,
            status,
            primaryEvent: primary,
            error: ''
          });
        } catch (err) {
          results.push({
            id: 'B-' + (i + 1) + '-' + Date.now().toString(36),
            name: entry.name,
            folderPath: entry.folderPath,
            parsed: null,
            status: 'error',
            primaryEvent: null,
            error: err?.message || 'Erro de leitura'
          });
        }
      }
      const rank = { break: 0, warn: 1, ok: 2, empty: 3, error: 4 };
      results.sort((a, b) => (rank[a.status] - rank[b.status]) || a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));
      state.batchItems = results;
      state.batchFilter = 'all';
      state.batchQuery = '';
      state.batchBusy = false;
      state.batchProgress = '';
      // Seleciona automaticamente o primeiro arquivo com evento (priorizando rompimento / alerta)
      const firstValid = results.find(r => r.parsed?.events?.length) || results[0];
      if (firstValid?.parsed) {
        state.activeBatchId = firstValid.id;
        applyParsedOtdr(firstValid.parsed);
      } else {
        render();
      }
    } catch (err) {
      state.batchBusy = false;
      state.batchProgress = '';
      state.parseError = 'Não foi possível ler os arquivos OTDR: ' + err.message;
      render();
    }
  }

  async function handleOtdrFile(file) {
    if (!file) return;
    return handleOtdrInputList([{ file, folderPath: file.webkitRelativePath || file.name }]);
  }

  function exportBatchCsv(items) {
    const safe = v => {
      const s = String(v ?? '');
      return '"' + (/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"';
    };
    const header = ['Status', 'Arquivo', 'Caminho', 'Cabo/Etiqueta', 'Fibra', 'λ (nm)', 'IOR', 'Eventos', 'Evento Principal (m)', 'Perda (dB)', 'Diagnóstico'];
    const label = { break: 'Rompimento', warn: 'Atenuação alta', ok: 'OK', empty: 'Sem eventos', error: 'Erro' };
    const lines = [header.join(';')];
    for (const it of items) {
      const m = it.parsed?.meta || {};
      const ev = it.primaryEvent;
      lines.push([
        label[it.status] || it.status, it.name, it.folderPath,
        m.cableId || '', m.fiberId || '', m.wavelengthNm || '', m.ior || '',
        it.parsed?.events?.length ?? 0,
        ev ? ev.distanceMeters : '', ev?.lossDb ?? '',
        it.error || ev?.diagnosis || 'Sem anomalias'
      ].map(safe).join(';'));
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `lote-otdr-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
  }

  async function readKmzAsKml(buffer) {
    const bytes = new Uint8Array(buffer);
    const dv = new DataView(buffer);
    // Localiza entrada .kml no ZIP (PK\x03\x04)
    let pos = 0;
    while (pos + 30 < bytes.length) {
      if (dv.getUint32(pos, true) !== 0x04034b50) break;
      const method = dv.getUint16(pos + 8, true);
      const compSize = dv.getUint32(pos + 18, true);
      const nameLen = dv.getUint16(pos + 26, true);
      const extraLen = dv.getUint16(pos + 28, true);
      const name = new TextDecoder('utf-8').decode(bytes.slice(pos + 30, pos + 30 + nameLen));
      const dataStart = pos + 30 + nameLen + extraLen;
      const dataEnd = dataStart + compSize;
      if (name.toLowerCase().endsWith('.kml') && compSize > 0 && dataEnd <= bytes.length) {
        const slice = bytes.slice(dataStart, dataEnd);
        if (method === 0) return new TextDecoder('utf-8').decode(slice);
        if (method === 8 && typeof DecompressionStream === 'function') {
          const ds = new DecompressionStream('deflate-raw');
          const w = ds.writable.getWriter();
          w.write(slice);
          w.close();
          const out = await new Response(ds.readable).arrayBuffer();
          return new TextDecoder('utf-8').decode(out);
        }
      }
      pos = dataEnd;
    }
    throw Error('Não foi possível extrair o KML do arquivo KMZ.');
  }

  async function handleKmlFile(file) {
    if (!file) return;
    state.traceError = '';
    try {
      const buf = await file.arrayBuffer();
      const kmlText = file.name.toLowerCase().endsWith('.kmz')
        ? await readKmzAsKml(buf)
        : new TextDecoder('utf-8').decode(buf);
      const net = window.OTDR_ENGINE.parseKmlNetwork(kmlText);
      if (!net.cables.length) throw Error('Nenhum cabo (LineString) encontrado no KML/KMZ.');
      state.kmlName = file.name;
      state.kmlNetwork = net;
      state.kmlCableId = net.cables[0].id;
      state.traceResult = null;
      render();
    } catch (err) {
      state.traceError = err.message;
      render();
    }
  }

  function renderTraceSvg(parsed) {
    const pts = parsed?.trace || [];
    const events = parsed?.events || [];
    if (pts.length < 2) return '';
    const W = 780, H = 220, padL = 46, padR = 16, padT = 16, padB = 28;
    const maxX = Math.max(...pts.map(p => p[0]), ...events.map(e => e.distanceMeters), 100);
    const minY = Math.min(...pts.map(p => p[1]), 0);
    const maxY = Math.max(...pts.map(p => p[1]), minY + 10);
    const xOf = x => padL + (x / maxX) * (W - padL - padR);
    const yOf = y => padT + (1 - (y - minY) / (maxY - minY)) * (H - padT - padB);
    const poly = pts.map(([x, y]) => `${xOf(x).toFixed(1)},${yOf(y).toFixed(1)}`).join(' ');
    const selEv = events[state.selectedEventIndex];

    const gridX = [0, 0.25, 0.5, 0.75, 1].map(f => {
      const xv = maxX * f, px = xOf(xv);
      return `<line x1="${px}" y1="${padT}" x2="${px}" y2="${H - padB}" stroke="currentColor" stroke-opacity=".12" stroke-dasharray="3 3"/>
        <text x="${px}" y="${H - 8}" text-anchor="middle" font-size="10" fill="currentColor" opacity=".7">${fmtShortM(xv)}</text>`;
    }).join('');
    const gridY = [0, 0.5, 1].map(f => {
      const yv = minY + (maxY - minY) * f, py = yOf(yv);
      return `<line x1="${padL}" y1="${py}" x2="${W - padR}" y2="${py}" stroke="currentColor" stroke-opacity=".12"/>
        <text x="${padL - 6}" y="${py + 3}" text-anchor="end" font-size="10" fill="currentColor" opacity=".7">${yv.toFixed(0)} dB</text>`;
    }).join('');
    const markers = events.map((ev, idx) => {
      const px = xOf(ev.distanceMeters);
      const color = ev.severity === 'break' ? '#e5001c' : ev.severity === 'warn' ? '#e08b14' : '#168653';
      const active = idx === state.selectedEventIndex;
      return `<g data-otdr-ev="${idx}" style="cursor:pointer">
        <line x1="${px}" y1="${padT}" x2="${px}" y2="${H - padB}" stroke="${color}" stroke-width="${active ? 2 : 1}" stroke-dasharray="${active ? '' : '2 3'}" opacity="${active ? 1 : .55}"/>
        <circle cx="${px}" cy="${padT + 10}" r="${active ? 7 : 5}" fill="${color}" stroke="#fff" stroke-width="1.5"/>
        <text x="${px}" y="${padT + 13}" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">${ev.number}</text>
      </g>`;
    }).join('');

    return `<div class="otdr-chart-wrap">
      <div class="card-head" style="margin-bottom:6px">
        <div><strong>Perfil Óptico OTDR (${escHtml(parsed.meta.source === 'SOR' ? 'Traço real .SOR' : 'Perfil reconstruído do PDF')})</strong>
        <span class="small muted"> · Clique em um marcador para selecionar o evento</span></div>
        ${selEv ? `<span class="otdr-sev otdr-sev-${selEv.severity}">Evento #${selEv.number}: ${fmtMeters(selEv.distanceMeters)}</span>` : ''}
      </div>
      <svg class="otdr-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico do traço OTDR">
        ${gridX}${gridY}
        <polyline fill="none" stroke="#1a6498" stroke-width="2" points="${poly}"/>
        ${markers}
      </svg>
    </div>`;
  }

  function renderOfflineSvgMap(container, res) {
    const pts = res.routePoints || [];
    if (!pts.length) {
      container.innerHTML = '<div class="empty">Sem pontos geográficos para exibir.</div>';
      return;
    }
    const lats = pts.map(p => p[0]), lngs = pts.map(p => p[1]);
    if (res.point) { lats.push(res.point.lat); lngs.push(res.point.lng); }
    const minLat = Math.min(...lats), maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
    const padLat = (maxLat - minLat) * 0.15 || 0.002;
    const padLng = (maxLng - minLng) * 0.15 || 0.002;
    const W = 720, H = 360;
    const xOf = lng => 24 + ((lng - (minLng - padLng)) / ((maxLng - minLng) + padLng * 2)) * (W - 48);
    const yOf = lat => H - 24 - ((lat - (minLat - padLat)) / ((maxLat - minLat) + padLat * 2)) * (H - 48);
    const poly = pts.map(([lat, lng]) => `${xOf(lng).toFixed(1)},${yOf(lat).toFixed(1)}`).join(' ');
    const boxesSvg = (res.boxesAlongRoute || []).map(b => {
      const cx = xOf(b.lng), cy = yOf(b.lat);
      return `<circle cx="${cx}" cy="${cy}" r="5" fill="#1a6498" stroke="#fff" stroke-width="1.5"/>
        <text x="${cx + 7}" y="${cy + 3}" font-size="10" font-weight="700" fill="currentColor">${escHtml(b.name)}</text>`;
    }).join('');
    const fp = res.point ? `<circle cx="${xOf(res.point.lng)}" cy="${yOf(res.point.lat)}" r="9" fill="#e5001c" stroke="#fff" stroke-width="2.5"/>
      <text x="${xOf(res.point.lng) + 12}" y="${yOf(res.point.lat) + 4}" font-size="12" font-weight="800" fill="#e5001c">PONTO OTDR (${fmtShortM(res.effectiveTargetMeters)})</text>` : '';
    container.innerHTML = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:100%;display:block">
      <polyline fill="none" stroke="#1a6498" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" points="${poly}"/>
      ${boxesSvg}${fp}
    </svg>`;
  }

  function loadLeafletOnce() {
    if (window.L) return Promise.resolve(window.L);
    if (leafletPromise) return leafletPromise;
    leafletPromise = new Promise((resolve, reject) => {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.append(css);
      const sc = document.createElement('script');
      sc.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      sc.onload = () => window.L ? resolve(window.L) : reject(Error('Leaflet indisponível'));
      sc.onerror = () => reject(Error('Offline'));
      document.head.append(sc);
    });
    return leafletPromise;
  }

  async function mountInteractiveMap(res) {
    const box = document.getElementById('otdr-map-container');
    if (!box || !res?.point) return;
    if (leafletMap) {
      try { leafletMap.remove(); } catch (_) {}
      leafletMap = null;
    }
    try {
      const L = await loadLeafletOnce();
      if (!box.isConnected) return;
      box.innerHTML = '';
      leafletMap = L.map(box).setView([res.point.lat, res.point.lng], 16);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap'
      }).addTo(leafletMap);
      if (res.routePoints?.length >= 2) {
        const line = L.polyline(res.routePoints, { color: '#1a6498', weight: 4, opacity: 0.85 }).addTo(leafletMap);
        leafletMap.fitBounds(line.getBounds().pad(0.18));
      }
      for (const b of res.boxesAlongRoute || []) {
        L.circleMarker([b.lat, b.lng], { radius: 6, color: '#fff', weight: 2, fillColor: '#1a6498', fillOpacity: 1 })
          .bindPopup(`<strong>${escHtml(b.name)}</strong><br>${fmtShortM(b.distMeters)} da origem`)
          .addTo(leafletMap);
      }
      if (res.nearestPole) {
        L.circleMarker([res.nearestPole.lat, res.nearestPole.lng], { radius: 5, color: '#8c5400', weight: 2, fillColor: '#ffb703', fillOpacity: 1 })
          .bindPopup(`<strong>Poste ${escHtml(res.nearestPole.name)}</strong><br>Reserva: ${res.nearestPole.reserve || 0} m`)
          .addTo(leafletMap);
      }
      L.circleMarker([res.point.lat, res.point.lng], { radius: 10, color: '#fff', weight: 3, fillColor: '#e5001c', fillOpacity: 1 })
        .bindPopup(`<strong>Ponto OTDR (${fmtShortM(res.effectiveTargetMeters)})</strong><br>${res.point.lat}, ${res.point.lng}<br>Cabo: ${escHtml(res.cable?.name || '—')}`)
        .addTo(leafletMap)
        .openPopup();
    } catch (_) {
      renderOfflineSvgMap(box, res);
    }
  }

  function buildWhatsAppSummary(res) {
    const ev = state.parsed?.events?.[state.selectedEventIndex];
    const lines = [
      `*OCORRÊNCIA OTDR + OZmap · InfratoolsVoanet*`,
      `• Evento: ${ev ? `#${ev.number} (${ev.diagnosis})` : 'Distância informada'}`,
      `• Distância OTDR: ${fmtMeters(res.rawTargetMeters)}${res.launchCableMeters ? ` (bobina ${res.launchCableMeters} m → útil ${fmtMeters(res.effectiveTargetMeters)})` : ''}`,
      `• Cabo: ${res.cable?.name || '—'}${res.cable?.fiberNumber ? ` (${res.cable.fiberNumber} FO)` : ''}`,
      res.prevBox ? `• Caixa anterior: ${res.prevBox.name} (a ${fmtShortM(res.prevBox.distanceFromPointMeters)} atrás)` : '',
      res.nextBox ? `• Próxima caixa: ${res.nextBox.name} (a ${fmtShortM(res.nextBox.distanceToPointMeters)} à frente)` : '',
      res.nearestPole ? `• Poste mais próximo: ${res.nearestPole.name} (${res.nearestPole.distanceFromPointMeters} m${res.nearestPole.reserve ? `, reserva ${res.nearestPole.reserve} m` : ''})` : '',
      res.point?.inReserve ? `• Obs.: ${res.point.reserveNote}` : '',
      `• Coordenadas: ${res.point.lat}, ${res.point.lng}`,
      `• Google Maps: ${res.googleMapsUrl}`,
      `• Waze: ${res.wazeUrl}`
    ].filter(Boolean);
    return lines.join('\n');
  }

  async function exportOtdrPdf(res) {
    if (!res?.point) return;
    const loader = () => window.PDFLib
      ? Promise.resolve(window.PDFLib)
      : new Promise((ok, fail) => {
        const s = document.createElement('script');
        s.src = './vendor/pdf-lib-1.17.1.min.js';
        s.onload = () => ok(window.PDFLib);
        s.onerror = () => fail(Error('Biblioteca PDF indisponível.'));
        document.head.append(s);
      });
    const { PDFDocument, StandardFonts, rgb } = await loader();
    const doc = await PDFDocument.create();
    const page = doc.addPage([595.28, 841.89]);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const reg = await doc.embedFont(StandardFonts.Helvetica);
    const draw = (txt, x, y, size = 10, font = reg, color = rgb(0.1, 0.14, 0.2)) => {
      const safe = String(txt ?? '').replace(/[^\x20-\xFF]/g, ' ');
      page.drawText(safe, { x, y, size, font, color });
    };
    draw('InfratoolsVoanet — Relatório de Localização OTDR + OZmap', 44, 795, 14, bold, rgb(0.78, 0.05, 0.14));
    draw('Gerado em ' + new Date().toLocaleString('pt-BR'), 44, 778, 9, reg, rgb(0.4, 0.45, 0.52));
    page.drawLine({ start: { x: 44, y: 768 }, end: { x: 551, y: 768 }, thickness: 1, color: rgb(0.86, 0.89, 0.93) });

    let y = 744;
    const rows = [
      ['Arquivo / Origem', state.parsed?.meta?.fileName || 'Entrada manual'],
      ['Equipamento / Formato', [state.parsed?.meta?.supplier, state.parsed?.meta?.model, state.parsed?.meta?.format].filter(Boolean).join(' · ') || '—'],
      ['Comprimento de onda / IOR', `${state.parsed?.meta?.wavelengthNm || '—'} nm · IOR ${state.parsed?.meta?.ior || '—'}`],
      ['Distância OTDR / Útil', `${fmtMeters(res.rawTargetMeters)} · Útil: ${fmtMeters(res.effectiveTargetMeters)} (bobina ${res.launchCableMeters} m)`],
      ['Cabo localizado', `${res.cable?.name || '—'} (${res.cable?.fiberNumber || '—'} FO · ${fmtShortM(res.cable?.lengthMeters)})`],
      ['Coordenadas GPS', `${res.point.lat}, ${res.point.lng}`],
      ['Caixa anterior', res.prevBox ? `${res.prevBox.name} (+${fmtShortM(res.prevBox.distanceFromPointMeters)})` : '—'],
      ['Caixa posterior', res.nextBox ? `${res.nextBox.name} (-${fmtShortM(res.nextBox.distanceToPointMeters)})` : '—'],
      ['Poste mais próximo', res.nearestPole ? `${res.nearestPole.name} (${res.nearestPole.distanceFromPointMeters} m · reserva ${res.nearestPole.reserve || 0} m)` : '—'],
      ['Reservas no trecho', `${res.totalReserveMeters || 0} m`],
      ['Google Maps', res.googleMapsUrl]
    ];
    for (const [k, v] of rows) {
      draw(k + ':', 44, y, 9.5, bold);
      draw(v, 195, y, 9.5, reg);
      y -= 20;
    }
    if (state.parsed?.events?.length) {
      y -= 10;
      draw('Eventos detectados no OTDR:', 44, y, 11, bold, rgb(0.1, 0.25, 0.45));
      y -= 18;
      for (const ev of state.parsed.events.slice(0, 18)) {
        draw(`#${ev.number}  ${fmtShortM(ev.distanceMeters).padEnd(11)}  Perda: ${ev.lossDb ?? '—'} dB  Refl: ${ev.reflectanceDb ?? '—'} dB  ${ev.diagnosis}`, 44, y, 8.5, ev.severity === 'break' || ev.severity === 'warn' ? bold : reg);
        y -= 14;
        if (y < 60) break;
      }
    }
    const bytes = await doc.save();
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = `OTDR-OZmap-${new Date().toISOString().slice(0, 10)}.pdf`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }

  function buildHeatClusters(incidents) {
    const clusters = [];
    const hav = window.OTDR_ENGINE?.haversineMeters || ((a, b) => Math.hypot(a.lat - b.lat, a.lng - b.lng) * 111000);
    for (const inc of incidents) {
      if (!Number.isFinite(inc.lat) || !Number.isFinite(inc.lng)) continue;
      const found = clusters.find(c => hav(c, inc) <= 250);
      if (found) {
        found.items.push(inc);
        found.count += 1;
        found.lat = found.items.reduce((s, x) => s + x.lat, 0) / found.items.length;
        found.lng = found.items.reduce((s, x) => s + x.lng, 0) / found.items.length;
      } else {
        clusters.push({ lat: inc.lat, lng: inc.lng, count: 1, items: [inc] });
      }
    }
    return clusters.sort((a, b) => b.count - a.count);
  }

  async function mountHeatMap(incidents) {
    const box = document.getElementById('otdr-heat-map');
    if (!box) return;
    if (heatMap) { try { heatMap.remove(); } catch (_) {} heatMap = null; }
    const valid = incidents.filter(i => Number.isFinite(i.lat) && Number.isFinite(i.lng));
    if (!valid.length) {
      box.innerHTML = '<div class="empty">Nenhuma ocorrência com coordenada registrada ainda. Localize um evento na aba Localizador OTDR e clique em "Registrar no histórico".</div>';
      return;
    }
    const clusters = buildHeatClusters(valid);
    try {
      const L = await loadLeafletOnce();
      if (!box.isConnected) return;
      box.innerHTML = '';
      heatMap = L.map(box).setView([clusters[0].lat, clusters[0].lng], 13);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(heatMap);
      const bounds = [];
      for (const cl of clusters) {
        bounds.push([cl.lat, cl.lng]);
        const color = cl.count >= 4 ? '#c90018' : cl.count >= 2 ? '#e07a14' : '#eab308';
        const radiusM = Math.min(480, 110 + cl.count * 75);
        L.circle([cl.lat, cl.lng], {
          radius: radiusM, color, fillColor: color, fillOpacity: Math.min(0.62, 0.24 + cl.count * 0.1), weight: 1.5
        }).addTo(heatMap);
        L.circleMarker([cl.lat, cl.lng], {
          radius: 7 + Math.min(8, cl.count * 2), color: '#fff', weight: 2, fillColor: color, fillOpacity: 0.95
        }).bindPopup(`<strong>Zona de ${cl.count} ocorrência(s)</strong><br>${cl.items.slice(0, 4).map(it => `${escHtml(it.date)} · ${escHtml(it.cable)} (${escHtml(it.cause)})`).join('<br>')}`).addTo(heatMap);
      }
      if (bounds.length > 1) heatMap.fitBounds(bounds, { padding: [30, 30] });
    } catch (_) {
      box.innerHTML = '<div class="empty">Mapa de calor indisponível offline. Consulte o ranking de cabos reincidentes abaixo.</div>';
    }
  }

  function exportIncidentsCsv(list) {
    const safe = v => {
      const s = String(v ?? '').replace(/"/g, '""');
      const guarded = /^[\s]*[=+\-@]/.test(s) ? "'" + s : s;
      return '"' + guarded + '"';
    };
    const header = ['Data', 'Tipo', 'Causa', 'Cabo', 'Caixa anterior', 'Proxima caixa', 'Distancia (m)', 'OS', 'Equipe', 'Latitude', 'Longitude', 'Observacao'];
    const rows = [header.map(safe).join(';')];
    for (const it of list) {
      rows.push([it.date, it.kind, it.cause, it.cable, it.prevBox, it.nextBox, it.distanceMeters, it.os, it.team, it.lat, it.lng, it.note].map(safe).join(';'));
    }
    const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url; a.download = `OTDR-Historico-Rompimentos-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }

  function render() {
    const pane = document.getElementById('portal-otdr-pane');
    if (!pane || pane.hidden) return;
    const p = state.parsed;
    const targetM = getTargetMeters();
    const effectivePreview = Math.max(0, targetM - state.launchCableMeters) * (1 - state.extraSlackPct / 100);
    const res = state.traceResult;

    const filteredInc = state.incidents.filter(it => {
      if (state.incFilterCause && it.cause !== state.incFilterCause) return false;
      const q = state.incFilterQuery.trim().toLowerCase();
      if (!q) return true;
      return `${it.cable} ${it.prevBox} ${it.nextBox} ${it.cause} ${it.os} ${it.team} ${it.note}`.toLowerCase().includes(q);
    });
    const cableRank = [...filteredInc.reduce((map, it) => {
      const k = it.cable || 'Sem cabo';
      map.set(k, (map.get(k) || 0) + 1);
      return map;
    }, new Map()).entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);

    pane.innerHTML = `<div class="otdr-shell">
      <header class="otdr-hero">
        <div>
          <div class="eyebrow">Engenharia Óptica · Campo &amp; NOC</div>
          <h1>OTDR + OZmap · Localizador &amp; Mapa de Calor</h1>
          <p>Envie o arquivo <strong>.SOR</strong> ou <strong>PDF do OTDR</strong> para localizar rompimentos no OZmap e manter o histórico térmico de pontos reincidentes da rede.</p>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:8px">
          <div class="otdr-status-pill ${state.proxyOnline ? 'ok' : 'warn'}">
            ${state.proxyOnline === null ? 'Verificando OZmap…' : escHtml(state.proxyMessage)}
          </div>
          <div class="otdr-mode-tabs" role="tablist" style="margin:0">
            <button type="button" role="tab" aria-selected="${state.viewTab === 'locator'}" class="${state.viewTab === 'locator' ? 'active' : ''}" data-otdr-view="locator">Localizador OTDR</button>
            <button type="button" role="tab" aria-selected="${state.viewTab === 'history'}" class="${state.viewTab === 'history' ? 'active' : ''}" data-otdr-view="history">Histórico &amp; Mapa de Calor (${state.incidents.length})</button>
          </div>
        </div>
      </header>

      ${state.viewTab === 'history' ? `
        <section class="card">
          <div class="card-head">
            <div><h2>Mapa de Calor &amp; Reincidências de Rompimento</h2><p class="muted small">Clusters térmicos de 250 m para identificar trechos críticos e priorizar reconstrução/CAPEX.</p></div>
            <div class="btnrow">
              <button type="button" class="btn tiny" data-otdr-inc-csv ${filteredInc.length ? '' : 'disabled'}>Exportar CSV</button>
              <button type="button" class="btn tiny" data-otdr-inc-json ${state.incidents.length ? '' : 'disabled'}>Backup JSON</button>
              <label class="btn tiny" style="cursor:pointer">Importar JSON<input type="file" id="otdr-inc-import" accept=".json" style="display:none"></label>
            </div>
          </div>
          <div class="otdr-kpis">
            <div class="otdr-kpi"><strong>${filteredInc.length}</strong><span>Ocorrências</span></div>
            <div class="otdr-kpi crit"><strong>${filteredInc.filter(x => x.kind === 'Rompimento').length}</strong><span>Rompimentos</span></div>
            <div class="otdr-kpi warn"><strong>${filteredInc.filter(x => x.kind !== 'Rompimento').length}</strong><span>Altas atenuações</span></div>
            <div class="otdr-kpi info"><strong>${cableRank[0] ? escHtml(cableRank[0][0]) : '—'}</strong><span>Cabo mais reincidente${cableRank[0] ? ` (${cableRank[0][1]}x)` : ''}</span></div>
          </div>
          <div id="otdr-heat-map" class="otdr-map-box"></div>

          ${cableRank.length ? `<div style="margin-top:16px">
            <h3>Ranking de cabos com mais ocorrências</h3>
            <div style="display:grid;gap:8px;margin-top:8px">
              ${cableRank.map(([name, count]) => `<div style="display:grid;grid-template-columns:minmax(160px,260px) 1fr auto;gap:10px;align-items:center">
                <strong class="small">${escHtml(name)}</strong>
                <div class="progress"><i style="width:${Math.round((count / cableRank[0][1]) * 100)}%"></i></div>
                <span class="tag red">${count}x</span>
              </div>`).join('')}
            </div>
          </div>` : ''}
        </section>

        <section class="card" style="margin-top:16px">
          <div class="grid" style="margin-bottom:12px">
            <div class="field"><label for="otdr-inc-q">Buscar no histórico</label><input id="otdr-inc-q" type="search" value="${escHtml(state.incFilterQuery)}" placeholder="Cabo, caixa, OS, equipe ou observação"></div>
            <div class="field"><label for="otdr-inc-cause-f">Filtrar por causa</label><select id="otdr-inc-cause-f"><option value="">Todas as causas</option>${INCIDENT_CAUSES.map(c => `<option value="${escHtml(c)}" ${state.incFilterCause === c ? 'selected' : ''}>${escHtml(c)}</option>`).join('')}</select></div>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Data</th><th>Tipo / Causa</th><th>Cabo &amp; Caixas</th><th>Distância</th><th>OS / Equipe</th><th>Ações</th></tr></thead>
              <tbody>
                ${filteredInc.length ? filteredInc.map(it => `<tr>
                  <td>${escHtml(it.date)}</td>
                  <td><span class="tag ${it.kind === 'Rompimento' ? 'red' : 'amber'}">${escHtml(it.kind)}</span><br><small class="muted">${escHtml(it.cause)}</small></td>
                  <td><strong>${escHtml(it.cable)}</strong><br><small class="muted">${escHtml(it.prevBox || '—')} → ${escHtml(it.nextBox || '—')}</small></td>
                  <td>${fmtShortM(it.distanceMeters)}</td>
                  <td class="small">${escHtml(it.os || '—')}<br><span class="muted">${escHtml(it.team || '—')}</span></td>
                  <td><div class="btnrow">
                    ${Number.isFinite(it.lat) ? `<a class="btn tiny" href="https://www.google.com/maps?q=${it.lat},${it.lng}" target="_blank" rel="noopener noreferrer">Maps</a>` : ''}
                    <button type="button" class="btn danger tiny" data-otdr-inc-del="${escHtml(it.id)}">Excluir</button>
                  </div></td>
                </tr>`).join('') : '<tr><td colspan="6" class="muted">Nenhuma ocorrência registrada ainda.</td></tr>'}
              </tbody>
            </table>
          </div>
        </section>
      ` : `

      <div class="otdr-grid-2">
        <section class="card">
          <div class="card-head">
            <div><h2>1. Arquivo, Pasta de PDFs ou Distância</h2><p class="muted small">Aceita arquivo único, pasta inteira de PDFs/SOR ou pacote .ZIP (100% no navegador).</p></div>
            ${p || state.batchItems.length ? '<button type="button" class="btn tiny" data-otdr-clear>Limpar</button>' : ''}
          </div>
          <label class="otdr-dropzone" id="otdr-dropzone">
            <input type="file" id="otdr-file-input" accept=".sor,.pdf,.txt,.csv,.zip" multiple>
            <div style="font-size:26px" aria-hidden="true">📡</div>
            <strong>Clique ou arraste arquivo(s), pasta de PDFs ou .ZIP</strong>
            <span class="small muted">Telcordia SR-4731 (.SOR), PDFs VIAVI / Yokogawa AQ1000 / 1625 nm em lote ou individual</span>
          </label>
          <div class="btnrow" style="margin-top:10px;align-items:center">
            <label class="btn tiny" style="cursor:pointer">
              📁 Selecionar Pasta de PDFs / SOR
              <input type="file" id="otdr-folder-input" webkitdirectory directory multiple style="display:none">
            </label>
            ${state.batchBusy ? `<span class="small muted">${escHtml(state.batchProgress || 'Analisando arquivos…')}</span>` : ''}
            ${!state.batchBusy && state.batchItems.length ? `<span class="tag green">${state.batchItems.length} arquivo(s) no lote</span>` : ''}
          </div>
          ${state.parseError ? `<p class="notice" role="alert">${escHtml(state.parseError)}</p>` : ''}

          <div class="grid" style="margin-top:14px">
            <div class="field">
              <label for="otdr-manual-dist">Distância alvo do evento</label>
              <div style="display:flex;gap:6px">
                <input id="otdr-manual-dist" type="number" step="0.01" min="0" value="${escHtml(state.manualMeters)}" placeholder="Ex.: 13080.18">
                <select id="otdr-manual-unit" style="width:76px;flex:none">
                  <option value="m" ${state.manualUnit === 'm' ? 'selected' : ''}>m</option>
                  <option value="km" ${state.manualUnit === 'km' ? 'selected' : ''}>km</option>
                </select>
              </div>
            </div>
            <div class="field">
              <label for="otdr-launch">Bobina de lançamento (m)</label>
              <input id="otdr-launch" type="number" step="1" min="0" value="${state.launchCableMeters}">
              <div class="otdr-presets">
                ${[0, 150, 500, 1000].map(v => `<button type="button" class="${state.launchCableMeters === v ? 'active' : ''}" data-otdr-launch="${v}">${v} m</button>`).join('')}
              </div>
            </div>
          </div>

          <details style="margin-top:12px">
            <summary class="small muted" style="cursor:pointer;font-weight:700">Ajustes finos de engenharia (limiares de atenuação e fator de folga)</summary>
            <div class="grid3" style="margin-top:10px">
              <div class="field"><label for="otdr-splice-max">Alerta fusão (dB)</label><input id="otdr-splice-max" type="number" step="0.05" value="${state.maxSpliceDb}"></div>
              <div class="field"><label for="otdr-conn-max">Alerta conector (dB)</label><input id="otdr-conn-max" type="number" step="0.05" value="${state.maxConnectorDb}"></div>
              <div class="field"><label for="otdr-slack-pct">Ajuste folga (%)</label><input id="otdr-slack-pct" type="number" step="0.5" value="${state.extraSlackPct}"></div>
            </div>
          </details>
          ${targetM > 0 ? `<p class="small muted" style="margin:12px 0 0">Distância útil calculada na rede: <strong>${fmtMeters(effectivePreview)}</strong></p>` : ''}
        </section>

        <section class="card">
          <div class="card-head">
            <div><h2>2. Origem e Cabo no OZmap</h2><p class="muted small">Escolha o POP ou Caixa onde o OTDR foi conectado.</p></div>
          </div>
          <div class="otdr-mode-tabs" role="tablist">
            <button type="button" role="tab" aria-selected="${state.mode === 'ozmap'}" class="${state.mode === 'ozmap' ? 'active' : ''}" data-otdr-mode="ozmap">OZmap ao vivo</button>
            <button type="button" role="tab" aria-selected="${state.mode === 'kml'}" class="${state.mode === 'kml' ? 'active' : ''}" data-otdr-mode="kml">KML / KMZ Offline</button>
          </div>

          ${state.mode === 'ozmap' ? `
            <div class="grid">
              <div class="field">
                <label for="otdr-project">Projeto OZmap (opcional)</label>
                <select id="otdr-project">
                  <option value="">Todos os projetos (${state.projects.length})</option>
                  ${state.projects.map(pr => `<option value="${escHtml(pr.id)}" ${state.selectedProject === pr.id ? 'selected' : ''}>${escHtml(pr.name)}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="otdr-oz-search">Buscar POP, Caixa (CEO/CTO) ou Cabo</label>
                <div style="display:flex;gap:6px">
                  <input id="otdr-oz-search" type="search" value="${escHtml(state.searchQuery)}" placeholder="POP, CEO, CTO ou cabo">
                  <button type="button" class="btn tiny" data-otdr-search ${state.searchBusy || !state.proxyOnline ? 'disabled' : ''}>${state.searchBusy ? '…' : 'Buscar'}</button>
                </div>
              </div>
            </div>

            ${state.searchResults ? (() => {
              const sr = state.searchResults;
              const t = sr.totals || {
                pops: (sr.pops || []).length,
                ceos: (sr.ceos || []).length,
                boxes: (sr.boxes || []).length,
                cables: (sr.cables || []).length
              };
              const list = state.searchKind === 'pop'
                ? (sr.pops || []).map(x => ({ ...x, badge: 'POP' }))
                : state.searchKind === 'ceo'
                  ? (sr.ceos || []).map(x => ({ ...x, badge: x.boxTypeName || 'CEO' }))
                  : state.searchKind === 'box'
                    ? (sr.boxes || []).map(x => ({ ...x, badge: x.boxTypeName || 'CAIXA' }))
                    : state.searchKind === 'cable'
                      ? (sr.cables || []).map(x => ({ ...x, kind: 'cable', badge: 'CABO' }))
                      : [
                          ...(sr.pops || []).map(x => ({ ...x, badge: 'POP' })),
                          ...(sr.ceos || []).map(x => ({ ...x, badge: x.boxTypeName || 'CEO' })),
                          ...(sr.boxes || []).filter(b => !(sr.ceos || []).some(c => c.id === b.id)).map(x => ({ ...x, badge: x.boxTypeName || 'CAIXA' })),
                          ...(sr.cables || []).map(x => ({ ...x, kind: 'cable', badge: 'CABO' }))
                        ];
              const canLoadMore = state.searchKind === 'ceo' ? sr.hasMore?.ceos
                : state.searchKind === 'box' ? sr.hasMore?.boxes
                : state.searchKind === 'cable' ? sr.hasMore?.cables
                : state.searchKind === 'all' ? Boolean(sr.hasMore?.ceos || sr.hasMore?.boxes || sr.hasMore?.cables)
                : false;
              const kinds = [
                ['all', `Todos`],
                ['pop', `POPs (${t.pops})`],
                ['ceo', `CEOs (${t.ceos})`],
                ['box', `Caixas (${t.boxes})`],
                ['cable', `Cabos (${t.cables})`]
              ];
              return `<div class="otdr-presets" role="group" aria-label="Filtrar tipo de elemento OZmap" style="margin-top:10px">
                ${kinds.map(([k, lbl]) => `<button type="button" class="${state.searchKind === k ? 'active' : ''}" data-otdr-kind="${k}">${lbl}</button>`).join('')}
              </div>
              <div class="otdr-search-results">
                ${list.map(item => `<button type="button" class="otdr-search-item ${state.selectedOrigin?.id === item.id || state.selectedCableId === item.id ? 'active' : ''}" data-otdr-pick-kind="${item.kind}" data-otdr-pick-id="${escHtml(item.id)}">
                  <span><strong>${escHtml(item.name)}</strong><br><small class="muted">${item.kind === 'cable' ? `${fmtShortM(item.lengthMeters)} · ${item.fiberNumber || '—'} FO` : `${item.cablesCount || 0} cabo(s) conectado(s)`}${item.projectName ? ` · ${escHtml(item.projectName)}` : ''}</small></span>
                  <span class="otdr-search-kind">${escHtml(item.badge)}</span>
                </button>`).join('') || '<p class="small muted" style="padding:12px;margin:0">Nenhum elemento encontrado para esse filtro.</p>'}
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:6px;flex-wrap:wrap">
                <span class="small muted">Exibindo ${list.length} item(ns) · Use a busca ou os filtros acima para localizar qualquer POP, CEO ou cabo.</span>
                ${canLoadMore ? `<button type="button" class="btn tiny" data-otdr-more ${state.searchBusy ? 'disabled' : ''}>${state.searchBusy ? 'Carregando…' : 'Carregar mais'}</button>` : ''}
              </div>`;
            })() : '<p class="small muted" style="margin:8px 0">Selecione um projeto ou digite o nome do POP, CEO, CTO ou cabo.</p>'}

            ${state.selectedOrigin ? `<div style="margin-top:12px">
              <p class="small"><strong>Origem selecionada:</strong> ${escHtml(state.selectedOrigin.name)} <span class="otdr-search-kind">${state.selectedOrigin.kind.toUpperCase()}</span></p>
              <div class="field" style="margin-top:8px">
                <label for="otdr-cable-select">Cabo de saída / sentido</label>
                <select id="otdr-cable-select">
                  ${state.originCables.map(c => `<option value="${escHtml(c.id)}" ${state.selectedCableId === c.id ? 'selected' : ''}>${escHtml(c.name)} · ${fmtShortM(c.lengthMeters)} · ${c.fiberNumber || '—'} FO → ${escHtml(c.otherEndName)}</option>`).join('') || '<option value="">Nenhum cabo conectado neste ponto</option>'}
                </select>
              </div>
            </div>` : ''}
          ` : `
            <div class="field">
              <label for="otdr-kml-input">Arquivo KML ou KMZ exportado do OZmap</label>
              <input id="otdr-kml-input" type="file" accept=".kml,.kmz">
              <small class="muted">${state.kmlName ? `Carregado: ${escHtml(state.kmlName)} (${state.kmlNetwork?.cables.length || 0} cabos, ${state.kmlNetwork?.boxes.length || 0} caixas)` : 'Funciona 100% offline mesmo sem conexão com o servidor OZmap.'}</small>
            </div>
            ${state.kmlNetwork ? `<div class="grid" style="margin-top:10px">
              <div class="field">
                <label for="otdr-kml-cable">Cabo no KML</label>
                <select id="otdr-kml-cable">
                  ${state.kmlNetwork.cables.map(c => `<option value="${escHtml(c.id)}" ${state.kmlCableId === c.id ? 'selected' : ''}>${escHtml(c.name)} (${fmtShortM(c.lengthMeters)})</option>`).join('')}
                </select>
              </div>
              <div class="field" style="justify-content:end">
                <label style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="otdr-kml-reverse" ${state.kmlReverse ? 'checked' : ''} style="width:auto"> Inverter sentido (B → A)</label>
              </div>
            </div>` : ''}
          `}

          ${state.traceError ? `<p class="notice" role="alert" style="margin-top:12px">${escHtml(state.traceError)}</p>` : ''}
          <div class="btnrow" style="margin-top:14px">
            <button type="button" class="btn primary" data-otdr-trace ${state.traceBusy ? 'disabled' : ''}>${state.traceBusy ? 'Rastreando rota óptica…' : 'Localizar rompimento / evento'}</button>
          </div>
        </section>
      </div>

      ${state.batchItems.length ? (() => {
        const items = state.batchItems;
        const breaks = items.filter(x => x.status === 'break').length;
        const warns = items.filter(x => x.status === 'warn').length;
        const oks = items.filter(x => x.status === 'ok').length;
        const bq = state.batchQuery.trim().toLowerCase();
        const filteredBatch = items.filter(x => {
          if (state.batchFilter !== 'all' && x.status !== state.batchFilter) return false;
          if (!bq) return true;
          const m = x.parsed?.meta || {};
          return `${x.name} ${x.folderPath} ${m.cableId || ''} ${m.fiberId || ''} ${x.primaryEvent?.diagnosis || ''}`.toLowerCase().includes(bq);
        });
        const badgeFor = st => st === 'break' ? '<span class="tag red">Rompimento</span>'
          : st === 'warn' ? '<span class="tag amber">Atenuação</span>'
          : st === 'ok' ? '<span class="tag green">OK</span>'
          : '<span class="tag">Revisar</span>';
        return `<section class="card" style="margin-top:16px">
          <div class="card-head">
            <div>
              <h2>Análise em Lote — Pasta / Pacote OTDR (${items.length} arquivos)</h2>
              <p class="muted small">Ordenado por criticidade. Clique em qualquer fibra para abrir o gráfico e localizar no OZmap.</p>
            </div>
            <div class="btnrow">
              <button type="button" class="btn tiny" data-otdr-batch-csv>⬇ Exportar CSV do Lote</button>
              <button type="button" class="btn tiny" data-otdr-batch-clear>Fechar lote</button>
            </div>
          </div>
          <div class="otdr-meta-grid" style="margin-bottom:12px">
            <div class="otdr-meta-item"><small>Total analisado</small><strong>${items.length}</strong></div>
            <div class="otdr-meta-item"><small>Rompimentos</small><strong style="color:var(--red-d)">${breaks}</strong></div>
            <div class="otdr-meta-item"><small>Atenuação alta</small><strong style="color:var(--amber)">${warns}</strong></div>
            <div class="otdr-meta-item"><small>Fibras normais</small><strong style="color:var(--green)">${oks}</strong></div>
          </div>
          <div class="btnrow" style="margin-bottom:12px;align-items:center">
            <button type="button" class="btn tiny ${state.batchFilter === 'all' ? 'primary' : ''}" data-otdr-batch-filter="all">Todos (${items.length})</button>
            <button type="button" class="btn tiny ${state.batchFilter === 'break' ? 'primary' : ''}" data-otdr-batch-filter="break">Rompimentos (${breaks})</button>
            <button type="button" class="btn tiny ${state.batchFilter === 'warn' ? 'primary' : ''}" data-otdr-batch-filter="warn">Alertas (${warns})</button>
            <button type="button" class="btn tiny ${state.batchFilter === 'ok' ? 'primary' : ''}" data-otdr-batch-filter="ok">OK (${oks})</button>
            <input id="otdr-batch-q" type="search" class="inline-input" style="max-width:260px;min-height:34px;padding:6px 10px" value="${escHtml(state.batchQuery)}" placeholder="Filtrar arquivo, cabo ou fibra…">
          </div>
          <div class="table-scroll" style="max-height:320px;overflow:auto">
            <table class="data-table">
              <thead><tr><th>Status</th><th>Arquivo</th><th>Cabo / Fibra</th><th>λ / IOR</th><th>Evento principal</th><th>Ação</th></tr></thead>
              <tbody>
                ${filteredBatch.map(it => {
                  const m = it.parsed?.meta || {};
                  const ev = it.primaryEvent;
                  const active = it.id === state.activeBatchId;
                  return `<tr class="${active ? 'otdr-event-row active' : ''}">
                    <td>${badgeFor(it.status)}</td>
                    <td><strong>${escHtml(it.name)}</strong>${it.folderPath !== it.name ? `<br><small class="muted">${escHtml(it.folderPath)}</small>` : ''}</td>
                    <td>${escHtml([m.cableId, m.fiberId].filter(Boolean).join(' · ') || '—')}</td>
                    <td class="small">${m.wavelengthNm ? `${m.wavelengthNm} nm` : '—'}${m.ior ? ` · ${m.ior}` : ''}</td>
                    <td>${it.error ? `<span class="small muted">${escHtml(it.error)}</span>` : ev ? `<strong>${fmtShortM(ev.distanceMeters)}</strong> · ${ev.lossDb != null ? ev.lossDb + ' dB' : '—'}<br><small class="muted">${escHtml(ev.diagnosis || '')}</small>` : '<span class="small muted">Sem eventos numéricos</span>'}</td>
                    <td><button type="button" class="btn tiny ${active ? 'primary' : ''}" data-otdr-batch-pick="${escHtml(it.id)}" ${it.parsed ? '' : 'disabled'}>${active ? 'Selecionado' : 'Inspecionar'}</button></td>
                  </tr>`;
                }).join('') || '<tr><td colspan="6" class="muted">Nenhum arquivo neste filtro.</td></tr>'}
              </tbody>
            </table>
          </div>
        </section>`;
      })() : ''}

      ${res ? `<section class="card" style="margin-top:16px">
        <div class="otdr-result-banner ${res.exceededRoute ? 'exceeded' : ''}">
          <div class="card-head" style="margin-bottom:8px">
            <div>
              <div class="eyebrow">${res.exceededRoute ? 'Fim da rota mapeada atingido' : 'Localização exata encontrada'}</div>
              <h2 style="margin:4px 0">${res.cable?.name ? escHtml(res.cable.name) : 'Trecho óptico'} · ${fmtMeters(res.effectiveTargetMeters)}</h2>
              ${res.point?.inReserve ? `<p class="small"><strong>⚠ ${escHtml(res.point.reserveNote)}</strong></p>` : ''}
              ${res.exceededRoute ? `<p class="small">A distância excedeu em <strong>${fmtShortM(res.remainingMeters)}</strong> o fim do cabo selecionado. Confira as bifurcações de CEO abaixo ou a bobina de lançamento.</p>` : ''}
            </div>
            ${res.point ? `<div class="otdr-coords">${res.point.lat}, ${res.point.lng}</div>` : ''}
          </div>
          <div class="otdr-box-pair">
            <div class="otdr-box-card">
              <small>Caixa / POP anterior</small>
              <strong>${escHtml(res.prevBox?.name || '—')}</strong>
              <span class="small muted">${res.prevBox ? `${fmtShortM(res.prevBox.distanceFromPointMeters)} antes do evento` : '—'}</span>
            </div>
            <div class="otdr-box-card">
              <small>Próxima caixa</small>
              <strong>${escHtml(res.nextBox?.name || '—')}</strong>
              <span class="small muted">${res.nextBox ? `${fmtShortM(res.nextBox.distanceToPointMeters)} após o evento` : '—'}</span>
            </div>
            <div class="otdr-box-card">
              <small>Poste mais próximo &amp; reservas</small>
              <strong>${escHtml(res.nearestPole?.name || 'Trecho entre postes')}</strong>
              <span class="small muted">${res.nearestPole ? `A ${res.nearestPole.distanceFromPointMeters} m · reserva ${res.nearestPole.reserve || 0} m` : `Reservas no trajeto: ${res.totalReserveMeters || 0} m`}</span>
            </div>
          </div>
          <div class="btnrow">
            ${res.googleMapsUrl ? `<a class="btn primary tiny" href="${escHtml(res.googleMapsUrl)}" target="_blank" rel="noopener noreferrer">🗺 Abrir no Google Maps</a>` : ''}
            ${res.wazeUrl ? `<a class="btn tiny" href="${escHtml(res.wazeUrl)}" target="_blank" rel="noopener noreferrer">🚗 Rota no Waze</a>` : ''}
            ${res.ozmapUrl ? `<a class="btn tiny" href="${escHtml(res.ozmapUrl)}" target="_blank" rel="noopener noreferrer">🌐 Abrir OZmap</a>` : ''}
            <button type="button" class="btn tiny" data-otdr-copy-wa>📋 Copiar p/ WhatsApp</button>
            <button type="button" class="btn tiny" data-otdr-export-pdf>📄 Exportar PDF</button>
            <button type="button" class="btn tiny primary" data-otdr-open-save>💾 Registrar no histórico</button>
          </div>
          ${state.saveFormOpen ? `<form id="otdr-save-incident-form" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)">
            <div class="grid3">
              <div class="field"><label for="otdr-inc-kind">Tipo</label><select id="otdr-inc-kind" name="kind"><option value="Rompimento">Rompimento</option><option value="Alta atenuação">Alta atenuação</option></select></div>
              <div class="field"><label for="otdr-inc-cause">Causa provável</label><select id="otdr-inc-cause" name="cause">${INCIDENT_CAUSES.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('')}</select></div>
              <div class="field"><label for="otdr-inc-os">OS / SIGA+</label><input id="otdr-inc-os" name="os" placeholder="Ex.: OS-2026-4812"></div>
              <div class="field"><label for="otdr-inc-team">Equipe / Técnico</label><input id="otdr-inc-team" name="team" value="${escHtml(typeof googleUser === 'object' && googleUser?.email ? googleUser.email : '')}" placeholder="Equipe de fusão"></div>
              <div class="field" style="grid-column:span 2"><label for="otdr-inc-note">Observações</label><input id="otdr-inc-note" name="note" placeholder="Detalhes do ponto, emenda ou encaminhamento"></div>
            </div>
            <div class="btnrow" style="margin-top:10px"><button type="submit" class="btn tiny primary">Salvar ocorrência no Mapa de Calor</button><button type="button" class="btn tiny" data-otdr-close-save>Cancelar</button></div>
          </form>` : ''}
          ${state.copyNotice ? `<p class="small muted" role="status" style="margin:8px 0 0">${escHtml(state.copyNotice)}</p>` : ''}
        </div>

        <div id="otdr-map-container" class="otdr-map-box"></div>

        ${res.junctions?.length ? `<div class="otdr-junction-list">
          <h3 style="margin:8px 0 0">Bifurcações atravessadas (troque o cabo de saída de uma CEO se necessário)</h3>
          ${res.junctions.map(j => `<div class="otdr-junction">
            <strong>${escHtml(j.boxName)}</strong> <span class="small muted">(${fmtShortM(j.distMeters)} da origem · ${j.alternatives.length} saída(s))</span>
            <select data-otdr-junction="${j.hopIndex}">
              ${j.alternatives.map(alt => `<option value="${escHtml(alt.id)}" ${alt.id === j.chosenCableId ? 'selected' : ''}>${escHtml(alt.name)} · ${fmtShortM(alt.lengthMeters)} · ${alt.fiberNumber || '—'} FO → ${escHtml(alt.targetName)}</option>`).join('')}
            </select>
          </div>`).join('')}
        </div>` : ''}
      </section>` : ''}

      ${p ? `<section class="card" style="margin-top:16px">
        <div class="card-head">
          <div>
            <h2>3. Diagnóstico do Arquivo OTDR</h2>
            <p class="muted small">${escHtml(p.meta.fileName)} · ${escHtml(p.meta.format)}${p.meta.cableId ? ` · Cabo/Etiqueta: <strong>${escHtml(p.meta.cableId)}</strong>` : ''}${p.meta.fiberId ? ` · Fibra: <strong>${escHtml(p.meta.fiberId)}</strong>` : ''}</p>
          </div>
        </div>
        <div class="otdr-kpis">
          <div class="otdr-kpi"><strong>${p.meta.wavelengthNm ? p.meta.wavelengthNm + ' nm' : '—'}</strong><span>Comp. de onda</span></div>
          <div class="otdr-kpi"><strong>${p.meta.ior || '—'}</strong><span>IOR</span></div>
          <div class="otdr-kpi"><strong>${fmtShortM(p.summary.fiberLengthMeters)}</strong><span>Extensão total</span></div>
          <div class="otdr-kpi"><strong>${p.meta.totalLossDb !== null ? p.meta.totalLossDb + ' dB' : '—'}</strong><span>Perda total</span></div>
          <div class="otdr-kpi ${p.summary.breakCount ? 'crit' : 'ok'}"><strong>${p.summary.breakCount}</strong><span>Rompimento / Fim</span></div>
          <div class="otdr-kpi ${p.summary.highAttenuationCount ? 'warn' : 'ok'}"><strong>${p.summary.highAttenuationCount}</strong><span>Altas atenuações</span></div>
        </div>

        ${renderTraceSvg(p)}

        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>#</th><th>Distância</th><th>Seção</th><th>Perda (dB)</th><th>Refletância</th><th>Inclinação</th><th>Diagnóstico</th><th>Ação</th></tr></thead>
            <tbody>
              ${p.events.map((ev, idx) => `<tr class="otdr-ev-row ${idx === state.selectedEventIndex ? 'selected' : ''}" data-otdr-ev="${idx}">
                <td><strong>${ev.number}</strong></td>
                <td>${fmtMeters(ev.distanceMeters)}</td>
                <td>${ev.segmentMeters !== null ? fmtShortM(ev.segmentMeters) : '—'}</td>
                <td>${ev.lossDb !== null ? ev.lossDb.toFixed(3) : '—'}</td>
                <td>${ev.reflectanceDb !== null ? ev.reflectanceDb.toFixed(2) + ' dB' : '—'}</td>
                <td>${ev.slopeDbKm !== null ? ev.slopeDbKm.toFixed(3) + ' dB/km' : '—'}</td>
                <td><span class="otdr-sev otdr-sev-${ev.severity}">${escHtml(ev.diagnosis)}</span></td>
                <td><button type="button" class="btn tiny" data-otdr-locate-ev="${idx}">Usar distância</button></td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </section>` : ''}
      `}
    </div>`;

    if (state.viewTab === 'history') mountHeatMap(filteredInc);
    else if (res?.point) mountInteractiveMap(res);
  }

  function bindEvents() {
    const pane = document.getElementById('portal-otdr-pane');
    if (!pane || pane.dataset.otdrBound) return;
    pane.dataset.otdrBound = '1';

    pane.addEventListener('change', event => {
      const t = event.target;
      if (t.id === 'otdr-file-input' || t.id === 'otdr-folder-input') {
        const files = Array.from(t.files || []).map(f => ({ file: f, folderPath: f.webkitRelativePath || f.name }));
        t.value = '';
        handleOtdrInputList(files);
        return;
      }
      if (t.id === 'otdr-kml-input') { handleKmlFile(t.files?.[0]); return; }
      if (t.id === 'otdr-manual-unit') { state.manualUnit = t.value; render(); return; }
      if (t.id === 'otdr-project') { state.selectedProject = t.value; runOzSearch(); return; }
      if (t.id === 'otdr-cable-select') { state.selectedCableId = t.value; state.branchPath = []; return; }
      if (t.id === 'otdr-kml-cable') { state.kmlCableId = t.value; return; }
      if (t.id === 'otdr-kml-reverse') { state.kmlReverse = t.checked; return; }
      if (t.id === 'otdr-splice-max' || t.id === 'otdr-conn-max') {
        state.maxSpliceDb = Number(document.getElementById('otdr-splice-max')?.value) || 0.35;
        state.maxConnectorDb = Number(document.getElementById('otdr-conn-max')?.value) || 0.75;
        if (state.parsed) {
          state.parsed = window.OTDR_ENGINE.finalizeParsedOtdr(state.parsed, {
            maxSpliceDb: state.maxSpliceDb, maxConnectorDb: state.maxConnectorDb
          });
          render();
        }
        return;
      }
      if (t.id === 'otdr-slack-pct') { state.extraSlackPct = Number(t.value) || 0; render(); return; }
      if (t.id === 'otdr-inc-cause-f') { state.incFilterCause = t.value; render(); return; }
      if (t.id === 'otdr-inc-import') {
        const file = t.files?.[0];
        if (file) {
          file.text().then(txt => {
            const arr = JSON.parse(txt);
            if (Array.isArray(arr)) {
              const seen = new Set(state.incidents.map(x => x.id));
              for (const item of arr) if (item?.id && !seen.has(item.id)) state.incidents.push(item);
              saveIncidents();
              render();
            }
          }).catch(() => {});
        }
        return;
      }
      if (t.dataset.otdrJunction !== undefined) {
        const hopIdx = Number(t.dataset.otdrJunction);
        state.branchPath = state.branchPath.slice(0, hopIdx);
        state.branchPath[hopIdx] = t.value;
        runTrace();
      }
    });

    pane.addEventListener('input', event => {
      const t = event.target;
      if (t.id === 'otdr-manual-dist') { state.manualMeters = t.value; return; }
      if (t.id === 'otdr-launch') { state.launchCableMeters = Math.max(0, Number(t.value) || 0); return; }
      if (t.id === 'otdr-inc-q') { state.incFilterQuery = t.value; render(); return; }
      if (t.id === 'otdr-batch-q') {
        const pos = t.selectionStart;
        state.batchQuery = t.value;
        render();
        const next = document.getElementById('otdr-batch-q');
        if (next) { next.focus(); if (pos != null) next.setSelectionRange(pos, pos); }
        return;
      }
      if (t.id === 'otdr-oz-search') {
        state.searchQuery = t.value;
        if (searchTimer) clearTimeout(searchTimer);
        searchTimer = setTimeout(() => runOzSearch({ reset: true }), 380);
      }
    });

    pane.addEventListener('submit', event => {
      if (event.target.id !== 'otdr-save-incident-form' || !state.traceResult?.point) return;
      event.preventDefault();
      const fd = new FormData(event.target);
      const res = state.traceResult;
      state.incidents.unshift({
        id: 'INC-' + Date.now().toString(36).toUpperCase(),
        date: new Date().toLocaleDateString('pt-BR'),
        createdAt: new Date().toISOString(),
        kind: String(fd.get('kind') || 'Rompimento'),
        cause: String(fd.get('cause') || 'Outro'),
        os: String(fd.get('os') || '').trim(),
        team: String(fd.get('team') || '').trim(),
        note: String(fd.get('note') || '').trim(),
        cable: res.cable?.name || 'Trecho óptico',
        prevBox: res.prevBox?.name || '',
        nextBox: res.nextBox?.name || '',
        distanceMeters: res.effectiveTargetMeters,
        lat: res.point.lat,
        lng: res.point.lng
      });
      saveIncidents();
      state.saveFormOpen = false;
      state.copyNotice = 'Ocorrência salva no Histórico & Mapa de Calor!';
      render();
    });

    pane.addEventListener('click', event => {
      const viewBtn = event.target.closest('[data-otdr-view]');
      if (viewBtn) { state.viewTab = viewBtn.dataset.otdrView; render(); return; }
      if (event.target.closest('[data-otdr-open-save]')) { state.saveFormOpen = true; render(); return; }
      if (event.target.closest('[data-otdr-close-save]')) { state.saveFormOpen = false; render(); return; }
      if (event.target.closest('[data-otdr-inc-csv]')) { exportIncidentsCsv(state.incidents); return; }
      if (event.target.closest('[data-otdr-inc-json]')) {
        const blob = new Blob([JSON.stringify(state.incidents, null, 2)], { type: 'application/json' });
        const a = document.createElement('a'); const u = URL.createObjectURL(blob);
        a.href = u; a.download = `OTDR-Ocorrencias-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 15000);
        return;
      }
      const delInc = event.target.closest('[data-otdr-inc-del]');
      if (delInc) {
        if (confirm('Excluir esta ocorrência do histórico?')) {
          state.incidents = state.incidents.filter(x => x.id !== delInc.dataset.otdrIncDel);
          saveIncidents();
          render();
        }
        return;
      }
      const modeBtn = event.target.closest('[data-otdr-mode]');
      if (modeBtn) { state.mode = modeBtn.dataset.otdrMode; state.traceError = ''; render(); return; }

      const launchBtn = event.target.closest('[data-otdr-launch]');
      if (launchBtn) { state.launchCableMeters = Number(launchBtn.dataset.otdrLaunch) || 0; render(); return; }

      if (event.target.closest('[data-otdr-clear]')) {
        state.parsed = null; state.parseError = ''; state.selectedEventIndex = -1; state.traceResult = null;
        state.batchItems = []; state.activeBatchId = '';
        render(); return;
      }
      if (event.target.closest('[data-otdr-batch-clear]')) {
        state.batchItems = []; state.activeBatchId = ''; render(); return;
      }
      if (event.target.closest('[data-otdr-batch-csv]')) {
        exportBatchCsv(state.batchItems); return;
      }
      const batchFilterBtn = event.target.closest('[data-otdr-batch-filter]');
      if (batchFilterBtn) {
        state.batchFilter = batchFilterBtn.dataset.otdrBatchFilter || 'all';
        render(); return;
      }
      const batchPickBtn = event.target.closest('[data-otdr-batch-pick]');
      if (batchPickBtn) {
        const found = state.batchItems.find(x => x.id === batchPickBtn.dataset.otdrBatchPick);
        if (found?.parsed) {
          state.activeBatchId = found.id;
          state.traceResult = null;
          applyParsedOtdr(found.parsed);
        }
        return;
      }
      if (event.target.closest('[data-otdr-search]')) { runOzSearch({ reset: true }); return; }
      if (event.target.closest('[data-otdr-more]')) { runOzSearch({ reset: false }); return; }
      const kindBtn = event.target.closest('[data-otdr-kind]');
      if (kindBtn) { state.searchKind = kindBtn.dataset.otdrKind || 'all'; runOzSearch({ reset: true }); return; }
      if (event.target.closest('[data-otdr-trace]')) { runTrace(); return; }

      const pick = event.target.closest('[data-otdr-pick-id]');
      if (pick) {
        if (pick.dataset.otdrPickKind === 'cable') selectOzCableDirect(pick.dataset.otdrPickId);
        else selectOzNode(pick.dataset.otdrPickKind, pick.dataset.otdrPickId);
        return;
      }

      const locEv = event.target.closest('[data-otdr-locate-ev]');
      if (locEv) {
        const idx = Number(locEv.dataset.otdrLocateEv);
        const ev = state.parsed?.events?.[idx];
        if (ev) {
          state.selectedEventIndex = idx;
          state.manualMeters = String(ev.distanceMeters);
          state.manualUnit = 'm';
          render();
          if ((state.mode === 'ozmap' && state.selectedOrigin && state.selectedCableId) || (state.mode === 'kml' && state.kmlNetwork)) {
            runTrace();
          }
        }
        return;
      }

      const evEl = event.target.closest('[data-otdr-ev]');
      if (evEl) {
        const idx = Number(evEl.dataset.otdrEv);
        const ev = state.parsed?.events?.[idx];
        if (ev) {
          state.selectedEventIndex = idx;
          state.manualMeters = String(ev.distanceMeters);
          state.manualUnit = 'm';
          render();
        }
        return;
      }

      if (event.target.closest('[data-otdr-copy-wa]') && state.traceResult) {
        const msg = buildWhatsAppSummary(state.traceResult);
        navigator.clipboard?.writeText(msg).then(() => {
          state.copyNotice = 'Resumo copiado! Cole diretamente no WhatsApp da equipe de campo.';
          render();
        }).catch(() => {
          state.copyNotice = 'Não foi possível copiar automaticamente.';
          render();
        });
        return;
      }

      if (event.target.closest('[data-otdr-export-pdf]') && state.traceResult) {
        exportOtdrPdf(state.traceResult).catch(err => {
          state.traceError = err.message;
          render();
        });
      }
    });

    pane.addEventListener('dragover', e => {
      const dz = e.target.closest('#otdr-dropzone');
      if (!dz) return;
      e.preventDefault();
      dz.classList.add('dragover');
    });
    pane.addEventListener('dragleave', e => {
      const dz = e.target.closest('#otdr-dropzone');
      if (dz) dz.classList.remove('dragover');
    });
    pane.addEventListener('drop', async e => {
      const dz = e.target.closest('#otdr-dropzone');
      if (!dz) return;
      e.preventDefault();
      dz.classList.remove('dragover');
      const items = await collectDroppedItems(e.dataTransfer);
      handleOtdrInputList(items);
    });
  }

  window.mountOtdrModule = function mountOtdrModule() {
    bindEvents();
    if (!state.mounted) {
      state.mounted = true;
      loadIncidents();
      checkProxyHealth();
    }
    render();
  };

  window.resetOtdrModule = function resetOtdrModule() {
    state.projects = [];
    state.projectsLoaded = false;
    state.searchResults = null;
    state.selectedOrigin = null;
    state.originCables = [];
    state.selectedCableId = '';
    state.branchPath = [];
    state.traceResult = null;
    state.traceError = '';
    state.mounted = false;
    if (leafletMap) {
      try { leafletMap.remove(); } catch (_) {}
      leafletMap = null;
    }
  };
})();
