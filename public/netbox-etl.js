// Módulo ETL NetBox v6.3.1 — Leitura direta do SharePoint/OneDrive/XLSX/ZIP, plano determinístico por POP e conciliação NetBox.
'use strict';

(() => {
  const SP_DEFAULT_URL = '';

  const state = {
    mounted: false,
    // SharePoint
    spConfigured: false,
    spFolderUrl: SP_DEFAULT_URL,
    spBusy: false,
    spFiles: [],
    spError: '',
    // Arquivos carregados na sessão (indexados por POP sem abrir ainda os não selecionados)
    workbooks: [], // [{ id, site, name, path, size, sourceKind: 'local'|'zip'|'sharepoint', file?, buffer?, driveId?, itemId? }]
    selectedPop: '',
    parseBusy: false,
    parseError: '',
    plan: null,
    subTab: 'devices', // 'devices' | 'cables' | 'issues' | 'netbox'
    searchFilter: '',
    // NetBox Live
    nbConfigured: false,
    nbHost: '',
    nbUrlInput: '',
    nbTokenInput: '',
    nbBusy: false,
    nbError: '',
    nbCatalog: null,
    nbSelectedSiteId: '',
    nbSiteInventory: null,
    nbAudit: null,
    nbApplyResult: null
  };

  let excelJsPromise = null;

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtSize = b => b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((Number(b) || 0) / 1024))} KB`;

  function loadExcelJsOnce() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    if (!excelJsPromise) {
      excelJsPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = './vendor/exceljs-4.4.0.min.js';
        s.onload = () => window.ExcelJS ? resolve(window.ExcelJS) : reject(new Error('ExcelJS não inicializou.'));
        s.onerror = () => reject(new Error('Falha ao carregar leitor ExcelJS local.'));
        document.head.append(s);
      });
    }
    return excelJsPromise;
  }

  async function extractXlsxFromZip(buffer) {
    const bytes = new Uint8Array(buffer);
    const dv = new DataView(buffer);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return [];
    const total = dv.getUint16(eocd + 10, true);
    let pos = dv.getUint32(eocd + 16, true);
    const out = [];
    for (let idx = 0; idx < total && pos + 46 <= bytes.length; idx++) {
      if (dv.getUint32(pos, true) !== 0x02014b50) break;
      const method = dv.getUint16(pos + 10, true);
      const compSize = dv.getUint32(pos + 20, true);
      const nameLen = dv.getUint16(pos + 28, true);
      const extraLen = dv.getUint16(pos + 30, true);
      const commentLen = dv.getUint16(pos + 32, true);
      const localOffset = dv.getUint32(pos + 42, true);
      const fullName = new TextDecoder('utf-8').decode(bytes.slice(pos + 46, pos + 46 + nameLen));
      pos += 46 + nameLen + extraLen + commentLen;
      const base = fullName.split('/').pop() || '';
      if (!base || base.startsWith('~$') || fullName.includes('__MACOSX/') || !/\.xlsx$/i.test(base)) continue;
      if (localOffset + 30 > bytes.length || dv.getUint32(localOffset, true) !== 0x04034b50) continue;
      const lNameLen = dv.getUint16(localOffset + 26, true);
      const lExtraLen = dv.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const slice = bytes.slice(dataStart, dataStart + compSize);
      try {
        let ab;
        if (method === 0) ab = slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength);
        else if (method === 8 && typeof DecompressionStream === 'function') {
          const ds = new DecompressionStream('deflate-raw');
          const w = ds.writable.getWriter();
          w.write(slice);
          w.close();
          ab = await new Response(ds.readable).arrayBuffer();
        } else continue;
        out.push({ name: base, path: fullName, buffer: ab, size: ab.byteLength });
      } catch (_) {}
    }
    return out;
  }

  function decodeA1Ref(ref) {
    const m = String(ref || '').match(/^([A-Z]+)(\d+)$/i);
    if (!m) return null;
    let col = 0;
    for (const ch of m[1].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
    return { r: Number(m[2]) - 1, c: col - 1 };
  }

  async function readWorkbookToSheets(arrayBuffer) {
    const ExcelJS = await loadExcelJsOnce();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(arrayBuffer);
    const sheets = [];
    wb.eachSheet(ws => {
      const rows = [];
      const rowCount = ws.rowCount || 0;
      const colCount = ws.columnCount || 0;
      for (let r = 1; r <= rowCount; r++) {
        const row = ws.getRow(r);
        const arr = [];
        for (let c = 1; c <= colCount; c++) {
          const cell = row.getCell(c);
          arr.push(cell?.value ?? '');
        }
        rows.push(arr);
      }
      const merges = [];
      const rawMerges = ws.model?.merges || [];
      for (const rangeStr of rawMerges) {
        const [a, b] = String(rangeStr).split(':');
        const s = decodeA1Ref(a);
        const e = decodeA1Ref(b);
        if (s && e) merges.push({ s, e });
      }
      sheets.push({ title: ws.name, rows, merges });
    });
    return sheets;
  }

  function portalHeaders(extra = {}) {
    const h = { Accept: 'application/json', ...extra };
    if (typeof googleAccessKey === 'string' && googleAccessKey) h['X-Portal-Token'] = googleAccessKey;
    return h;
  }

  async function checkProxiesHealth() {
    try {
      const [spRes, nbRes] = await Promise.all([
        fetch('/api/sharepoint/health', { cache: 'no-store' }).then(r => r.json()).catch(() => null),
        fetch('/api/netbox/health', { cache: 'no-store' }).then(r => r.json()).catch(() => null)
      ]);
      if (spRes?.ok) {
        state.spConfigured = Boolean(spRes.configured);
        if (spRes.folderUrl && !window.VOANET_SYNC_CONFIG?.demo) state.spFolderUrl = spRes.folderUrl;
      }
      if (nbRes?.ok) {
        state.nbConfigured = Boolean(nbRes.configured);
        state.nbHost = nbRes.host || '';
      }
    } catch (_) {}
    render();
  }

  async function loadSharePointFiles() {
    state.spBusy = true;
    state.spError = '';
    render();
    try {
      const res = await fetch('/api/sharepoint/files', { headers: portalHeaders() });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      state.spFiles = data.files || [];
      const existing = state.workbooks.filter(w => w.sourceKind !== 'sharepoint');
      const mapped = state.spFiles.map(f => ({
        id: 'sp-' + f.id,
        site: window.NETBOX_ETL_ENGINE.workbookSite(f.name),
        name: f.name,
        path: f.path,
        size: f.size,
        sourceKind: 'sharepoint',
        driveId: f.driveId,
        itemId: f.id,
        lastModified: f.lastModified
      }));
      state.workbooks = [...mapped, ...existing];
      if (!state.selectedPop && mapped[0]) state.selectedPop = mapped[0].site;
    } catch (err) {
      state.spError = err.message;
    } finally {
      state.spBusy = false;
      render();
    }
  }

  async function ingestLocalFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    state.parseError = '';
    state.parseBusy = true;
    render();
    try {
      const added = [];
      for (const f of files) {
        const name = f.name || '';
        const rel = f.webkitRelativePath || name;
        if (name.startsWith('~$') || rel.includes('__MACOSX/')) continue;
        if (/\.zip$/i.test(name)) {
          const buf = await f.arrayBuffer();
          const inside = await extractXlsxFromZip(buf);
          for (const z of inside) {
            added.push({
              id: 'zip-' + Math.random().toString(36).slice(2, 9),
              site: window.NETBOX_ETL_ENGINE.workbookSite(z.name),
              name: z.name,
              path: `${name}/${z.path}`,
              size: z.size,
              sourceKind: 'zip',
              buffer: z.buffer
            });
          }
        } else if (/\.xlsx$/i.test(name)) {
          added.push({
            id: 'loc-' + Math.random().toString(36).slice(2, 9),
            site: window.NETBOX_ETL_ENGINE.workbookSite(name),
            name,
            path: rel,
            size: f.size,
            sourceKind: 'local',
            file: f
          });
        }
      }
      if (!added.length) {
        state.parseError = 'Nenhuma planilha .xlsx válida encontrada na pasta/seleção.';
      } else {
        state.workbooks = [...added, ...state.workbooks.filter(w => w.sourceKind === 'sharepoint')];
        state.selectedPop = added[0].site;
        state.parseBusy = false;
        await analyzeSelectedPop();
        return;
      }
    } catch (err) {
      state.parseError = 'Falha ao ler arquivos: ' + err.message;
    } finally {
      state.parseBusy = false;
      render();
    }
  }

  async function analyzeSelectedPop() {
    if (!state.selectedPop) return;
    const match = state.workbooks.find(w => w.site === state.selectedPop);
    if (!match) return;
    state.parseBusy = true;
    state.parseError = '';
    state.nbAudit = null;
    state.nbApplyResult = null;
    render();
    try {
      let ab = match.buffer;
      if (!ab && match.file) {
        ab = await match.file.arrayBuffer();
      } else if (!ab && match.sourceKind === 'sharepoint') {
        const res = await fetch(`/api/sharepoint/download?driveId=${encodeURIComponent(match.driveId || '')}&itemId=${encodeURIComponent(match.itemId)}`, {
          headers: portalHeaders()
        });
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(err?.error || `Erro ao baixar planilha do SharePoint (HTTP ${res.status}).`);
        }
        ab = await res.arrayBuffer();
        match.buffer = ab;
      }
      const sheets = match.demoSheets ? match.demoSheets : await readWorkbookToSheets(ab);
      const extraction = window.NETBOX_ETL_ENGINE.extractSheets(sheets, match.site, match.path);
      const allSites = [...new Set(state.workbooks.map(w => w.site))];
      state.plan = window.NETBOX_ETL_ENGINE.buildPopPlan(extraction, allSites);
      if (state.nbCatalog) {
        state.nbAudit = window.NETBOX_ETL_ENGINE.reconcileWithNetbox(state.plan, state.nbCatalog, state.nbSiteInventory);
      }
    } catch (err) {
      state.parseError = 'Erro ao processar planilha: ' + err.message;
    } finally {
      state.parseBusy = false;
      render();
    }
  }

  function netboxHeaders() {
    const h = portalHeaders();
    if (state.nbUrlInput.trim()) h['X-Netbox-Url'] = state.nbUrlInput.trim();
    if (state.nbTokenInput.trim()) h['X-Netbox-Token'] = state.nbTokenInput.trim();
    return h;
  }

  async function connectNetboxCatalog() {
    state.nbBusy = true;
    state.nbError = '';
    render();
    try {
      const res = await fetch('/api/netbox/catalog', { headers: netboxHeaders() });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      state.nbCatalog = data;
      // Tenta pré-selecionar o Site no NetBox correspondente ao POP selecionado
      if (state.selectedPop && Array.isArray(data.sites)) {
        const popKey = window.NETBOX_ETL_ENGINE.key(state.selectedPop);
        const found = data.sites.find(s => window.NETBOX_ETL_ENGINE.key(s.name).includes(popKey));
        if (found) state.nbSelectedSiteId = String(found.id);
      }
      if (state.plan) {
        state.nbAudit = window.NETBOX_ETL_ENGINE.reconcileWithNetbox(state.plan, state.nbCatalog, state.nbSiteInventory);
      }
    } catch (err) {
      state.nbError = err.message;
    } finally {
      state.nbBusy = false;
      render();
    }
  }

  async function loadNetboxSiteInventory() {
    if (!state.nbSelectedSiteId) return;
    state.nbBusy = true;
    state.nbError = '';
    render();
    try {
      const res = await fetch(`/api/netbox/site-inventory?siteId=${encodeURIComponent(state.nbSelectedSiteId)}`, {
        headers: netboxHeaders()
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      state.nbSiteInventory = data;
      if (state.plan && state.nbCatalog) {
        state.nbAudit = window.NETBOX_ETL_ENGINE.reconcileWithNetbox(state.plan, state.nbCatalog, state.nbSiteInventory);
      }
    } catch (err) {
      state.nbError = err.message;
    } finally {
      state.nbBusy = false;
      render();
    }
  }

  async function applyIsolatedCopy() {
    if (!state.plan || !state.nbAudit) return;
    const ready = state.nbAudit.items.filter(d => d.device_type_id && d.role_id);
    if (!ready.length) {
      state.nbError = 'Nenhum dispositivo com Device Type e Role resolvidos para criar a cópia isolada.';
      render();
      return;
    }
    if (!confirm(`Criar Site de cópia isolada "POP-${state.plan.site} [MIGRACAO ...]" no NetBox com ${ready.length} dispositivo(s)? Nenhum objeto de produção será alterado.`)) return;
    state.nbBusy = true;
    state.nbError = '';
    state.nbApplyResult = null;
    render();
    try {
      const res = await fetch('/api/netbox/apply-copy', {
        method: 'POST',
        headers: { ...netboxHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          popName: state.plan.site,
          devices: ready.map(d => ({ name: d.name, device_type_id: d.device_type_id, role_id: d.role_id }))
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      state.nbApplyResult = data;
    } catch (err) {
      state.nbError = err.message;
    } finally {
      state.nbBusy = false;
      render();
    }
  }

  function exportCsv(filename, header, rows) {
    const safe = v => {
      const s = String(v ?? '');
      return '"' + (/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"';
    };
    const lines = [header.join(';'), ...rows.map(r => r.map(safe).join(';'))];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
  }

  function exportPlanJson() {
    if (!state.plan) return;
    const payload = {
      engine: 'ETL_NetBox_v6_3_1_Web',
      generatedAt: new Date().toISOString(),
      plan: state.plan,
      audit: state.nbAudit || null
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `plano-etl-netbox-${state.plan.site}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(a);
    a.click();
    a.remove();
  }

  function loadDemoSampleWorkbook() {
    const sample = {
      id: 'demo-sp01',
      site: 'POP CENTRO METROPOLITANO',
      name: 'Controle_Estacoes_POP_Centro_Demo.xlsx',
      path: 'Controle de Estações/POP Centro Metropolitano/Controle_Estacoes_POP_Centro_Demo.xlsx',
      size: 64512,
      sourceKind: 'sharepoint',
      demoSheets: [
        {
          title: 'DIOs e Backbone',
          rows: [
            ['BASE', 'RACK', 'DIO', 'POSIÇÃO', 'STATUS', 'CIRCUITO', 'DESTINO', 'INTERFACE/POSIÇÃO', 'DISTÂNCIA (KM)', 'OBSERVAÇÃO'],
            ['POP CENTRO', 'RACK 01', 'DIO 01 48FO', '1', 'EM USO', 'UPLINK-OLT01', 'OLT DM4610-01', 'ten-gigabit-ethernet 1/1/1', '', 'Cordão LC/SC-APC'],
            ['POP CENTRO', 'RACK 01', 'DIO 01 48FO', '2', 'EM USO', 'UPLINK-SW01', 'SW-DM4770-16CX-01', 'ten-gigabit-ethernet 1/1/2', '', ''],
            ['POP CENTRO', 'RACK 01', 'DIO 01 48FO', '3', 'EM USO', 'BB-SUL-01', 'POP ZONA SUL - DIO 02', 'FO 12', '14.8', 'Enlace Backbone DWDM'],
            ['POP CENTRO', 'RACK 01', 'DIO 01 48FO', '4', 'LIVRE', '', '', '', '', 'Reserva técnica']
          ],
          merges: []
        },
        {
          title: 'Equipamentos Ativos',
          rows: [
            ['BASE', 'RACK', 'EQUIPAMENTO', 'INTERFACE', 'STATUS', 'CIRCUITO', 'DESTINO', 'INTERFACE/POSIÇÃO', 'SPEED'],
            ['POP CENTRO', 'RACK 01', 'OLT DM4610-01', 'ten-gigabit-ethernet 1/1/1', 'ATIVO', 'UPLINK-OLT01', 'DIO 01', '1', '10G'],
            ['POP CENTRO', 'RACK 01', 'OLT DM4610-01', 'gpon 1/1/1', 'ATIVO', 'PON-SETOR-A', 'CTO-SP-012', 'SPLITTER 1:16', '2.5G'],
            ['POP CENTRO', 'RACK 01', 'SW-DM4770-16CX-01', 'ten-gigabit-ethernet 1/1/2', 'ATIVO', 'UPLINK-SW01', 'DIO 01', '2', '10G'],
            ['POP CENTRO', 'RACK 01', 'MX-204-CORE-01', 'hundred-gigabit-ethernet 0/0/0', 'ATIVO', 'TRUNK-CORE', 'SW-DM4770-16CX-01', 'hundred-gigabit-ethernet 1/1/1', '100G'],
            ['POP CENTRO', 'RACK 01', 'SW-DM4770-16CX-01', 'hundred-gigabit-ethernet 1/1/1', 'ATIVO', 'TRUNK-CORE', 'MX-204-CORE-01', 'hundred-gigabit-ethernet 0/0/0', '100G']
          ],
          merges: []
        }
      ]
    };
    state.workbooks = [sample];
    state.selectedPop = sample.site;
    analyzeSelectedPop();
  }

  function render() {
    const pane = document.getElementById('portal-netbox-pane');
    if (!pane) return;
    const isDemo = Boolean(window.VOANET_SYNC_CONFIG?.demo);
    const pops = [...new Set(state.workbooks.map(w => w.site))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const plan = state.plan;
    const q = state.searchFilter.trim().toLowerCase();
    const auditItems = state.nbAudit?.items || null;

    pane.innerHTML = `<div class="nb-shell">
      <header class="nb-hero">
        <div>
          <div class="eyebrow">ETL NetBox v6.3.1 · SharePoint &amp; Governança</div>
          <h1>ETL NetBox — Planilhas → Inventário &amp; Cabos</h1>
          <p>Lê as planilhas de <strong>Controle de Estações</strong> direto do SharePoint, pasta OneDrive ou <code>.xlsx/.zip</code> (sem precisar compactar em ZIP), concilia DIOs, equipamentos e cabos por POP e valida contra o NetBox em modo conservador.</p>
        </div>
        <div class="nb-status-row">
          <span class="nb-pill ${state.spConfigured ? 'ok' : 'warn'}">${state.spConfigured ? '☁ SharePoint Graph ativo' : '📂 OneDrive / XLSX pronto'}</span>
          <span class="nb-pill ${state.nbConfigured || state.nbCatalog ? 'ok' : 'warn'}">${state.nbCatalog ? `🔌 NetBox ${esc(state.nbCatalog.status?.version || 'conectado')}` : state.nbConfigured ? `🔌 NetBox (${esc(state.nbHost)})` : '🧪 Modo Simulação Offline'}</span>
        </div>
      </header>

      <section class="card">
        <div class="card-head">
          <div>
            <h2>1. Origem das Planilhas (Controle de Estações)</h2>
            <p class="muted small">Escolha a forma mais rápida: ler direto do SharePoint, apontar sua pasta sincronizada do OneDrive (zero ZIP!) ou arrastar arquivos.</p>
          </div>
          ${isDemo ? '<button type="button" class="btn primary tiny" data-nb-demo-sample>✨ Carregar POP Exemplo (Demo)</button>' : ''}
        </div>

        <div class="nb-sources">
          <div class="nb-source-card">
            <strong>☁ SharePoint Direto (Graph API)</strong>
            <p>${state.spConfigured ? 'Conectado à pasta Infraestrutura / Controle de Estações.' : 'Lista todas as planilhas da pasta automaticamente quando os Secrets MS_TENANT_ID / MS_CLIENT_ID / MS_CLIENT_SECRET estiverem na Cloudflare.'}</p>
            <div class="btnrow">
              <button type="button" class="btn tiny ${state.spConfigured ? 'primary' : ''}" data-nb-sp-list ${state.spBusy ? 'disabled' : ''}>${state.spBusy ? 'Listando…' : '🔄 Listar do SharePoint'}</button>
              ${!isDemo ? `<a class="btn tiny" href="${esc(state.spFolderUrl)}" target="_blank" rel="noopener noreferrer">↗ Abrir pasta</a>` : ''}
            </div>
          </div>

          <div class="nb-source-card">
            <strong>📂 Pasta OneDrive Sincronizada (Zero ZIP)</strong>
            <p>Clique e selecione a pasta <em>Controle de Estações</em> no seu OneDrive local — o navegador lê todos os <code>.xlsx</code> sem gerar ZIP.</p>
            <div class="btnrow">
              <label class="btn tiny primary" style="cursor:pointer">
                📂 Selecionar Pasta
                <input type="file" id="nb-folder-input" webkitdirectory directory multiple style="display:none">
              </label>
            </div>
          </div>

          <div class="nb-source-card">
            <strong>📄 Planilha(s) .XLSX ou .ZIP</strong>
            <p>Compatível com planilhas individuais de POP ou com o pacote <code>.zip</code> tradicional exportado do SharePoint.</p>
            <div class="btnrow">
              <label class="btn tiny" style="cursor:pointer">
                ⬆ Escolher .XLSX / .ZIP
                <input type="file" id="nb-file-input" accept=".xlsx,.zip" multiple style="display:none">
              </label>
            </div>
          </div>
        </div>

        ${state.spError ? `<p class="notice" role="alert">${esc(state.spError)}</p>` : ''}
        ${state.parseError ? `<p class="notice" role="alert">${esc(state.parseError)}</p>` : ''}

        ${pops.length ? `<div class="grid" style="margin-top:12px;align-items:end">
          <div class="field">
            <label for="nb-pop-select">POP selecionado (regra v6.3.1: 1 POP isolado por execução)</label>
            <select id="nb-pop-select">
              ${pops.map(p => `<option value="${esc(p)}" ${p === state.selectedPop ? 'selected' : ''}>${esc(p)}</option>`).join('')}
            </select>
          </div>
          <div class="btnrow">
            <button type="button" class="btn primary" data-nb-analyze ${state.parseBusy ? 'disabled' : ''}>${state.parseBusy ? 'Processando Excel…' : '⚙ Gerar Plano ETL do POP'}</button>
            ${plan ? '<button type="button" class="btn" data-nb-export-json>⬇ Plano JSON</button>' : ''}
          </div>
        </div>` : '<p class="small muted" style="margin:6px 0 0">Nenhuma planilha carregada ainda. Selecione uma das 3 fontes acima para listar os POPs disponíveis.</p>'}
      </section>

      ${plan ? `<section class="card">
        <div class="card-head">
          <div>
            <h2>2. Plano Determinístico — ${esc(plan.site)}</h2>
            <p class="muted small">${plan.summary.sheetsCount} aba(s) · ${plan.summary.rowsCount} linha(s) válidas · Somente EQUIPAMENTO/DIO gera dispositivo (DESTINO isolado permanece referência externa).</p>
          </div>
          <div class="btnrow">
            <button type="button" class="btn tiny" data-nb-csv="devices">⬇ CSV Dispositivos</button>
            <button type="button" class="btn tiny" data-nb-csv="cables">⬇ CSV Cabos</button>
            <button type="button" class="btn tiny" data-nb-csv="issues">⬇ CSV Pendências</button>
          </div>
        </div>

        <div class="nb-kpis">
          <div class="nb-kpi"><small>Dispositivos</small><strong>${plan.summary.devicesCount}</strong></div>
          <div class="nb-kpi"><small>Portas / Posições</small><strong>${plan.summary.totalPorts}</strong></div>
          <div class="nb-kpi"><small>Cabos Locais</small><strong style="color:var(--green)">${plan.summary.localCablesCount}</strong></div>
          <div class="nb-kpi"><small>Candidatos Inter-POP</small><strong style="color:var(--blue)">${plan.summary.backboneCandidatesCount}</strong></div>
          <div class="nb-kpi"><small>Pendências / Alertas</small><strong style="color:${plan.summary.errorCount ? 'var(--red-d)' : 'var(--amber)'}">${plan.summary.issuesCount}</strong></div>
        </div>

        <div class="nb-tabs" role="tablist">
          <button type="button" class="${state.subTab === 'devices' ? 'active' : ''}" data-nb-tab="devices">🖥 Equipamentos &amp; DIOs (${plan.devices.length})</button>
          <button type="button" class="${state.subTab === 'cables' ? 'active' : ''}" data-nb-tab="cables">🔗 Cabos Locais (${plan.cables.length}) &amp; Inter-POP (${plan.backboneCandidates.length})</button>
          <button type="button" class="${state.subTab === 'issues' ? 'active' : ''}" data-nb-tab="issues">⚠ Pendências (${plan.issues.length})</button>
          <button type="button" class="${state.subTab === 'netbox' ? 'active' : ''}" data-nb-tab="netbox">🔌 NetBox Live &amp; Cópia Isolada</button>
        </div>

        ${state.subTab !== 'netbox' ? `<div style="margin-bottom:12px">
          <input id="nb-search" type="search" class="inline-input" style="max-width:340px;min-height:36px" value="${esc(state.searchFilter)}" placeholder="Filtrar equipamento, cabo, circuito ou aba…">
        </div>` : ''}

        ${state.subTab === 'devices' ? `<div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Dispositivo</th><th>Tipo</th><th>Origem</th><th>Rack(s)</th><th>Portas (Ativas / Livres)</th><th>Status NetBox</th></tr></thead>
            <tbody>
              ${(auditItems || plan.devices).filter(d => !q || `${d.name} ${d.kind} ${(d.rawNames || []).join(' ')}`.toLowerCase().includes(q)).map(d => `<tr>
                <td><strong>${esc(d.name)}</strong>${d.rawNames?.length > 1 ? `<br><small class="muted">Aliases: ${esc(d.rawNames.join(', '))}</small>` : ''}</td>
                <td><span class="tag">${esc(String(d.kind || '').toUpperCase())}</span></td>
                <td class="small">${esc(d.column)}</td>
                <td class="small">${esc((d.racks || []).join(', ') || '—')}</td>
                <td><strong>${d.totalPorts}</strong> <span class="small muted">(${d.activePorts} ativas · ${d.freePorts} livres)</span></td>
                <td>${d.action ? `<span class="tag ${d.action === 'REUTILIZAR' ? 'green' : d.action === 'CRIAR' ? '' : 'amber'}">${esc(d.action)}</span><br><small class="muted">${esc(d.deviceTypeName || d.note || '')}</small>` : '<span class="small muted">Conecte ao NetBox para conciliar</span>'}</td>
              </tr>`).join('') || '<tr><td colspan="6" class="muted">Nenhum equipamento encontrado.</td></tr>'}
            </tbody>
          </table>
        </div>` : ''}

        ${state.subTab === 'cables' ? `
          <h3>Cabos Locais Resolvidos (${plan.cables.length})</h3>
          <div class="table-scroll" style="margin-bottom:18px">
            <table class="data-table">
              <thead><tr><th>Lado A</th><th>Lado B</th><th>Circuito / Cordão</th><th>Origem</th></tr></thead>
              <tbody>
                ${plan.cables.filter(c => !q || `${c.aDevice} ${c.bDevice} ${c.circuit}`.toLowerCase().includes(q)).map(c => `<tr>
                  <td><strong>${esc(c.aDevice)}</strong><br><small class="muted">${esc(c.aPort)}</small></td>
                  <td><strong>${esc(c.bDevice)}</strong><br><small class="muted">${esc(c.bPort)}</small></td>
                  <td class="small">${esc([c.circuit, c.cord].filter(Boolean).join(' · ') || '—')}</td>
                  <td class="small muted">${esc(c.sheet)} L${c.row}</td>
                </tr>`).join('') || '<tr><td colspan="4" class="muted">Nenhum cabo local resolvido automaticamente.</td></tr>'}
              </tbody>
            </table>
          </div>
          <h3>Candidatos Backbone Inter-POP (${plan.backboneCandidates.length})</h3>
          <p class="small muted" style="margin-top:0">Marque um par somente após conferir as duas fibras com o CGR (regra ETL v6.3.1).</p>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>CGR</th><th>Origem no POP</th><th>Destino Externo / Outro POP</th><th>Circuito / Distância</th><th>Aba</th></tr></thead>
              <tbody>
                ${plan.backboneCandidates.filter(b => !q || `${b.sourceDevice} ${b.destinationRaw} ${b.circuit}`.toLowerCase().includes(q)).map(b => `<tr>
                  <td><input type="checkbox" data-nb-bb-check="${esc(b.id)}" ${b.confirmed ? 'checked' : ''} aria-label="Confirmar par ${esc(b.id)}"></td>
                  <td><strong>${esc(b.sourceDevice)}</strong><br><small class="muted">${esc(b.sourcePort)}</small></td>
                  <td><strong>${esc(b.destinationRaw)}</strong><br><small class="muted">${esc(b.destinationPort || 'porta a confirmar')}</small></td>
                  <td class="small">${esc([b.circuit, b.distanceKm ? b.distanceKm + ' km' : '', b.wavelength].filter(Boolean).join(' · ') || '—')}</td>
                  <td class="small muted">${esc(b.sheet)} L${b.row}</td>
                </tr>`).join('') || '<tr><td colspan="5" class="muted">Nenhum candidato inter-POP detectado neste POP.</td></tr>'}
              </tbody>
            </table>
          </div>
        ` : ''}

        ${state.subTab === 'issues' ? `<div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Severidade</th><th>Código</th><th>Aba / Linha</th><th>Detalhe</th></tr></thead>
            <tbody>
              ${plan.issues.filter(i => !q || `${i.code} ${i.sheet} ${i.message}`.toLowerCase().includes(q)).map(i => `<tr>
                <td><span class="tag ${i.severity === 'error' ? 'red' : i.severity === 'warn' ? 'amber' : ''}">${esc(i.severity)}</span></td>
                <td><code>${esc(i.code)}</code></td>
                <td class="small">${esc(i.sheet || '—')} L${i.row || 1}</td>
                <td class="small">${esc(i.message)}</td>
              </tr>`).join('') || '<tr><td colspan="4" class="muted">Nenhuma pendência encontrada! Planilha limpa.</td></tr>'}
            </tbody>
          </table>
        </div>` : ''}

        ${state.subTab === 'netbox' ? `
          <div class="nb-grid-2">
            <div>
              <h3>Conexão NetBox (3.6 – 4.x)</h3>
              <p class="small muted">${state.nbConfigured ? `Credenciais criptografadas ativas na Cloudflare (${esc(state.nbHost)}). Clique abaixo para carregar o catálogo.` : 'Informe URL HTTPS e Token da API para testar na sessão (nunca salvos no servidor) ou configure NETBOX_URL e NETBOX_TOKEN nos Secrets da Cloudflare.'}</p>
              ${!state.nbConfigured ? `<div class="grid" style="margin-bottom:10px">
                <div class="field"><label for="nb-url">URL NetBox (HTTPS)</label><input id="nb-url" type="url" value="${esc(state.nbUrlInput)}" placeholder="https://netbox.exemplo.corp"></div>
                <div class="field"><label for="nb-token">API Token (somente sessão)</label><input id="nb-token" type="password" value="${esc(state.nbTokenInput)}" placeholder="Token API NetBox"></div>
              </div>` : ''}
              <div class="btnrow">
                <button type="button" class="btn primary" data-nb-connect ${state.nbBusy ? 'disabled' : ''}>${state.nbBusy ? 'Consultando NetBox…' : '🔌 Conectar & Simular Preflight'}</button>
              </div>
              ${state.nbError ? `<p class="notice" role="alert">${esc(state.nbError)}</p>` : ''}
            </div>

            <div>
              ${state.nbCatalog ? `
                <h3>Comparar com Site existente no NetBox</h3>
                <div class="field" style="margin-bottom:10px">
                  <label for="nb-site-select">Site no NetBox (${state.nbCatalog.sites.length} disponíveis)</label>
                  <select id="nb-site-select">
                    <option value="">— Nenhum (somente catálogo) —</option>
                    ${state.nbCatalog.sites.map(s => `<option value="${s.id}" ${String(s.id) === String(state.nbSelectedSiteId) ? 'selected' : ''}>${esc(s.name)} (#${s.id})</option>`).join('')}
                  </select>
                </div>
                <div class="btnrow">
                  <button type="button" class="btn tiny" data-nb-load-site ${!state.nbSelectedSiteId || state.nbBusy ? 'disabled' : ''}>🔍 Auditar Site Selecionado</button>
                  <button type="button" class="btn tiny primary" data-nb-apply ${state.nbBusy ? 'disabled' : ''}>🚀 Aplicar Cópia Isolada (Staging)</button>
                </div>
                ${state.nbAudit ? `<div class="nb-kpis" style="margin-top:12px">
                  <div class="nb-kpi"><small>Criar</small><strong>${state.nbAudit.summary.create}</strong></div>
                  <div class="nb-kpi"><small>Reutilizar</small><strong style="color:var(--green)">${state.nbAudit.summary.reuse}</strong></div>
                  <div class="nb-kpi"><small>Revisar</small><strong style="color:var(--amber)">${state.nbAudit.summary.review}</strong></div>
                </div>` : ''}
                ${state.nbAudit?.summary?.netboxOnly?.length ? `<p class="small muted">No NetBox mas ausentes na planilha (${state.nbAudit.summary.netboxOnly.length}): <strong>${esc(state.nbAudit.summary.netboxOnly.slice(0, 8).join(', '))}</strong></p>` : ''}
                ${state.nbApplyResult ? `<div class="notice" style="background:#e9f7ef;border-color:#86efac;color:#14532d">
                  <strong>Cópia isolada criada com sucesso!</strong> Site: <strong>${esc(state.nbApplyResult.site?.name)}</strong> · ${state.nbApplyResult.createdDevices?.length || 0} dispositivos criados · ${state.nbApplyResult.skipped?.length || 0} pendentes.
                  ${state.nbApplyResult.site?.url ? ` <a href="${esc(state.nbApplyResult.site.url)}" target="_blank" rel="noopener noreferrer">Abrir no NetBox →</a>` : ''}
                </div>` : ''}
              ` : '<p class="small muted">Conecte ao NetBox ao lado para executar o Preflight de catálogo (Sites, Device Types, Roles) e comparar com o inventário atual.</p>'}
            </div>
          </div>
        ` : ''}
      </section>` : ''}
    </div>`;
  }

  function bindEvents() {
    const pane = document.getElementById('portal-netbox-pane');
    if (!pane || pane.dataset.nbBound) return;
    pane.dataset.nbBound = '1';

    pane.addEventListener('change', e => {
      const t = e.target;
      if (t.id === 'nb-folder-input' || t.id === 'nb-file-input') {
        const list = Array.from(t.files || []);
        t.value = '';
        ingestLocalFiles(list);
        return;
      }
      if (t.id === 'nb-pop-select') { state.selectedPop = t.value; analyzeSelectedPop(); return; }
      if (t.id === 'nb-site-select') { state.nbSelectedSiteId = t.value; render(); return; }
      if (t.dataset.nbBbCheck && state.plan) {
        const item = state.plan.backboneCandidates.find(b => b.id === t.dataset.nbBbCheck);
        if (item) item.confirmed = t.checked;
      }
    });

    pane.addEventListener('input', e => {
      const t = e.target;
      if (t.id === 'nb-url') { state.nbUrlInput = t.value; return; }
      if (t.id === 'nb-token') { state.nbTokenInput = t.value; return; }
      if (t.id === 'nb-search') {
        const pos = t.selectionStart;
        state.searchFilter = t.value;
        render();
        const next = document.getElementById('nb-search');
        if (next) { next.focus(); if (pos != null) next.setSelectionRange(pos, pos); }
      }
    });

    pane.addEventListener('click', e => {
      if (e.target.closest('[data-nb-sp-list]')) { loadSharePointFiles(); return; }
      if (e.target.closest('[data-nb-analyze]')) { analyzeSelectedPop(); return; }
      if (e.target.closest('[data-nb-export-json]')) { exportPlanJson(); return; }
      if (e.target.closest('[data-nb-demo-sample]')) { loadDemoSampleWorkbook(); return; }
      if (e.target.closest('[data-nb-connect]')) { connectNetboxCatalog(); return; }
      if (e.target.closest('[data-nb-load-site]')) { loadNetboxSiteInventory(); return; }
      if (e.target.closest('[data-nb-apply]')) { applyIsolatedCopy(); return; }

      const tab = e.target.closest('[data-nb-tab]');
      if (tab) { state.subTab = tab.dataset.nbTab; render(); return; }

      const csvBtn = e.target.closest('[data-nb-csv]');
      if (csvBtn && state.plan) {
        const kind = csvBtn.dataset.nbCsv;
        const p = state.plan;
        if (kind === 'devices') {
          exportCsv(`netbox-dispositivos-${p.site}.csv`, ['POP', 'Dispositivo', 'Tipo', 'Coluna', 'Racks', 'Portas', 'Ativas', 'Livres'],
            p.devices.map(d => [d.site, d.name, d.kind, d.column, d.racks.join(', '), d.totalPorts, d.activePorts, d.freePorts]));
        } else if (kind === 'cables') {
          exportCsv(`netbox-cabos-${p.site}.csv`, ['Lado A', 'Porta A', 'Lado B', 'Porta B', 'Circuito', 'Cordão', 'Aba', 'Linha'],
            p.cables.map(c => [c.aDevice, c.aPort, c.bDevice, c.bPort, c.circuit, c.cord, c.sheet, c.row]));
        } else if (kind === 'issues') {
          exportCsv(`netbox-pendencias-${p.site}.csv`, ['Severidade', 'Código', 'Aba', 'Linha', 'Detalhe'],
            p.issues.map(i => [i.severity, i.code, i.sheet, i.row, i.message]));
        }
      }
    });
  }

  window.mountNetboxModule = function mountNetboxModule() {
    bindEvents();
    if (!state.mounted) {
      state.mounted = true;
      checkProxiesHealth();
      if (window.VOANET_SYNC_CONFIG?.demo && !state.workbooks.length) {
        loadDemoSampleWorkbook();
      }
    }
    render();
  };

  window.resetNetboxModule = function resetNetboxModule() {
    state.nbTokenInput = '';
    state.nbCatalog = null;
    state.nbSiteInventory = null;
    state.nbAudit = null;
    state.nbApplyResult = null;
    state.mounted = false;
  };
})();
