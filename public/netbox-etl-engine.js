// Motor determinístico ETL NetBox v6.3.1 (porta de core.py / source_planner.py para o navegador).
// Zero chamadas de rede; 100% testável em Node e navegador.
'use strict';

(function (global) {
  function text(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'object') {
      if (Array.isArray(value.richText)) return text(value.richText.map(r => r.text || '').join(''));
      if (value.result !== undefined) return text(value.result);
      if (value.text !== undefined) return text(value.text);
    }
    if (typeof value === 'number' && Number.isInteger(value)) return String(value);
    return String(value).replace(/\s+/g, ' ').trim();
  }

  function norm(value) {
    return text(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  }

  function key(value) {
    return norm(value).replace(/[^A-Z0-9]/g, '');
  }

  function clean(value) {
    const v = text(value);
    const n = norm(v);
    if (!n || ['NAN', 'NONE', 'N/A', 'NA', '-', '--'].includes(n) || /^X+$/i.test(v)) return '';
    return v;
  }

  const HEADERS = {
    base: ['base', 'pop', 'estacao'],
    rack: ['rack'],
    equipment: ['equipamento', 'equip', 'dispositivo', 'device', 'eqpto'],
    dio: ['dio'],
    port: ['interface', 'nterface', 'porta', 'interface/porta'],
    position: ['posicao', 'pos', 'fo', 'fibra'],
    group: ['grupo'],
    slot: ['placa', 'controladoras'],
    status: ['status'],
    circuit: ['circuito'],
    speed: ['speed', 'velocidade'],
    transceiver: ['transceiver'],
    wavelength: ['comprimento de onda'],
    cord: ['cordao'],
    destination: ['destino', 'dest', 'destino/cliente', 'cliente/destino'],
    destination_port: ['interface/posicao', 'interface_destino', 'porta_destino', 'dest_int', 'int_dest'],
    observation: ['observacao', 'observacoes'],
    distance: ['distancia (km)', 'distancia em (km)', 'distancia']
  };

  const HEADER_MAP = {};
  for (const [field, aliases] of Object.entries(HEADERS)) {
    for (const alias of aliases) HEADER_MAP[key(alias)] = field;
  }

  const ACTIVE_SET = new Set(['EMUSO', 'ATIVO', 'ATIVA', 'OCUPADO', 'OCUPADA', 'UP']);
  const FREE_SET = new Set(['LIVRE', 'DISPONIVEL', 'RESERVA']);

  function workbookSite(filename) {
    const base = String(filename || '').split(/[\\/]/).pop().replace(/\.(xlsx|xls|csv)$/i, '');
    const cleaned = norm(base)
      .replace(/^CONTROLE\s+DE\s+ESTAC[AOES]*\s*[-_–]?\s*/i, '')
      .replace(/^INTERLIGAC[AOES]*\s*[-_–]?\s*/i, '')
      .replace(/^POP\s*[-_–]?\s*/i, '')
      .replace(/\bV\d+(?:\.\d+)*\b/g, '')
      .replace(/\b20\d{2}[-_.]?\d{2}[-_.]?\d{2}\b/g, '')
      .replace(/[_\-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned || norm(base) || 'POP';
  }

  function classifyDevice(raw) {
    const n = norm(raw);
    if (/SPLI[TR]/.test(n)) return 'splitter';
    if (/\bDIO/.test(n)) return 'dio';
    if (n.includes('OLT') || /DM[. -]*46\d{2}/.test(n)) return 'olt';
    if (['DWDM', 'PADTEC', 'TMD400'].some(t => n.includes(t))) return 'dwdm';
    if (['CCR', 'JUNIPER', 'ROTEADOR', 'ROUTERBOARD', 'MX-204', 'MX 204'].some(t => n.includes(t))) return 'router';
    if (['SERVIDOR', 'DELL', 'POWEREDGE'].some(t => n.includes(t))) return 'server';
    if (['SW', 'DM 4', 'DM4', 'DM 1', 'DM1', 'DM 3', 'DM3', 'HUAWEI', 'SWITCH'].some(t => n.includes(t))) return 'switch';
    return 'unknown';
  }

  function resolveDevice(site, raw) {
    const c = clean(raw);
    if (!c) throw new Error('Equipamento ausente');
    let name = norm(c);
    const kind = classifyDevice(c);
    if (kind === 'splitter') throw new Error('Splitter exige topologia explícita; não é um DIO comum');
    if (/^PLACA[. -]*\d+/.test(name)) throw new Error('PLACA sem identificação de chassis');
    if (kind === 'dio') {
      const m = name.match(/^DIO[. _-]*(\d+)(?:[. _-]*\d+[. _-]*F[.]?O[.]?)?(?:[. _-]*(?:ROTA|GRUPO|GP|G)[. _-]*\d+)*$/);
      if (m) name = `DIO ${String(Number(m[1])).padStart(2, '0')}`;
    }
    return { site, name, kind, key: `${site}::${name}` };
  }

  function parseDioPositions(raw) {
    let n = norm(clean(raw));
    n = n.replace(/^(?:POSICAO|POS|FO|FIBRA)[. :_-]*/, '');
    if (/^\d+$/.test(n)) return [Number(n)];
    let m = n.match(/^TX[. :_-]*(\d+)\s*\/\s*RX[. :_-]*(\d+)$/);
    if (m) return [Number(m[1]), Number(m[2])];
    m = n.match(/^(\d+)\s*[/\-]\s*(\d+)$/);
    if (m) return [Number(m[1]), Number(m[2])];
    throw new Error(`Posição DIO ambígua: ${raw}`);
  }

  function normalizePort(device, raw) {
    const c = clean(raw);
    if (!c) throw new Error('Porta ausente');
    if (device.kind === 'dio') {
      const positions = parseDioPositions(c);
      return positions.map(p => ({
        device: device.key,
        name: `FRONT PORT - G${Math.floor((p - 1) / 12) + 1} INT: ${p}`,
        rearName: `REAR PORT - INT: ${p}`,
        objectType: 'dcim.frontport',
        type: 'sc-apc',
        position: p
      }));
    }
    const lower = norm(c).toLowerCase();
    const std = lower.match(/^(gigabit-ethernet|ten-gigabit-ethernet|twenty-five-gigabit-ethernet|forty-gigabit-ethernet|hundred-gigabit-ethernet)\s+(\d+\/\d+\/\d+)$/);
    if (std) {
      const types = {
        'gigabit-ethernet': '1000base-x-sfp',
        'ten-gigabit-ethernet': '10gbase-x-sfpp',
        'twenty-five-gigabit-ethernet': '25gbase-x-sfp28',
        'forty-gigabit-ethernet': '40gbase-x-qsfpp',
        'hundred-gigabit-ethernet': '100gbase-x-qsfp28'
      };
      return [{ device: device.key, name: `${std[1]} ${std[2]}`, objectType: 'dcim.interface', type: types[std[1]] }];
    }
    if (/gpon/i.test(lower)) {
      return [{ device: device.key, name: lower.replace(/\s+/g, ' '), objectType: 'dcim.interface', type: 'gpon' }];
    }
    const speedType = /100g|qsfp28|cx/i.test(lower) ? '100gbase-x-qsfp28'
      : /40g|qsfp/i.test(lower) ? '40gbase-x-qsfpp'
      : /25g|sfp28|vs/i.test(lower) ? '25gbase-x-sfp28'
      : /10g|xg|sfp\+|xs|te/i.test(lower) ? '10gbase-x-sfpp'
      : /sfp|gx/i.test(lower) ? '1000base-x-sfp'
      : '1000base-t';
    return [{ device: device.key, name: c, objectType: 'dcim.interface', type: speedType }];
  }

  /**
   * Analisa abas já extraídas de um Workbook:
   * sheetsInput: [{ title: string, rows: Array<Array<any>>, merges?: Array<{ s: { r, c }, e: { r, c } }> }]
   * Índices r e c em merges são 0-based (igual linha/coluna do array rows).
   */
  function extractSheets(sheetsInput, site, origin) {
    const rows = [];
    const sheets = [];
    const issues = [];

    for (const sh of sheetsInput || []) {
      const grid = Array.isArray(sh.rows) ? sh.rows : [];
      let headers = null;
      let headerRowIdx = -1;
      const maxScan = Math.min(grid.length, 40);
      for (let r = 0; r < maxScan; r++) {
        const line = grid[r] || [];
        const mapping = {};
        const fields = new Set();
        for (let c = 0; c < line.length; c++) {
          const k = key(line[c]);
          if (k && HEADER_MAP[k]) {
            mapping[c] = HEADER_MAP[k];
            fields.add(HEADER_MAP[k]);
          }
        }
        if (fields.has('status') && (fields.has('equipment') || fields.has('dio')) && (fields.has('port') || fields.has('position'))) {
          headers = mapping;
          headerRowIdx = r;
          break;
        }
      }

      const sheetInfo = { site, source: origin, sheet: sh.title || 'Aba', headerRow: headerRowIdx >= 0 ? headerRowIdx + 1 : null, rows: 0 };
      sheets.push(sheetInfo);
      if (headerRowIdx < 0) {
        issues.push({
          code: 'HEADER_NOT_FOUND',
          severity: 'warn',
          site,
          source: origin,
          sheet: sheetInfo.sheet,
          row: 1,
          message: 'Aba sem cabeçalho padrão (STATUS + EQUIPAMENTO/DIO + PORTA/POSIÇÃO); revisão recomendada.'
        });
        continue;
      }

      // Mapa de herança vertical de células mescladas (apenas mesma coluna)
      const verticalAnchor = new Map();
      for (const m of sh.merges || []) {
        if (m.s.c === m.e.c && m.s.r > headerRowIdx) {
          for (let r = m.s.r; r <= m.e.r; r++) {
            verticalAnchor.set(`${r}:${m.s.c}`, m.s.r);
          }
        }
      }

      for (let r = headerRowIdx + 1; r < grid.length; r++) {
        const line = grid[r] || [];
        const values = {};
        for (const [colStr, field] of Object.entries(headers)) {
          const c = Number(colStr);
          const anchorRow = verticalAnchor.get(`${r}:${c}`);
          const rawVal = anchorRow !== undefined ? (grid[anchorRow]?.[c]) : line[c];
          values[field] = text(rawVal);
        }
        if (!['port', 'position', 'status', 'circuit', 'destination', 'destination_port'].some(f => values[f])) {
          continue;
        }
        if (key(values.status) === 'STATUS') {
          issues.push({
            code: 'REPEATED_HEADER',
            severity: 'info',
            site,
            source: origin,
            sheet: sheetInfo.sheet,
            row: r + 1,
            message: 'Cabeçalho repetido ignorado.'
          });
          continue;
        }
        rows.push({
          ...values,
          site,
          source: origin,
          sheet: sheetInfo.sheet,
          row: r + 1
        });
        sheetInfo.rows += 1;
      }
    }

    return { rows, sheets, issues };
  }

  function buildPopPlan(extraction, knownSites = []) {
    const rows = extraction?.rows || [];
    const issues = [...(extraction?.issues || [])];
    const devicesMap = new Map();
    const localCablesMap = new Map();
    const backboneCandidates = [];
    const knownSiteKeys = new Set((knownSites || []).map(s => key(s)).filter(Boolean));

    // Passo 1: Descobre todos os dispositivos declarados em EQUIPAMENTO / DIO
    for (const r of rows) {
      const rawDev = clean(r.equipment) || clean(r.dio);
      if (!rawDev) continue;
      let dev;
      try {
        dev = resolveDevice(r.site, rawDev);
      } catch (err) {
        issues.push({
          code: 'DEVICE_AMBIGUOUS',
          severity: 'error',
          site: r.site,
          source: r.source,
          sheet: r.sheet,
          row: r.row,
          message: `${err.message} ("${rawDev}")`
        });
        continue;
      }
      if (!devicesMap.has(dev.key)) {
        devicesMap.set(dev.key, {
          ...dev,
          column: clean(r.equipment) ? 'EQUIPAMENTO' : 'DIO',
          rawNames: new Set(),
          racks: new Set(),
          ports: new Map(),
          activePorts: 0,
          freePorts: 0,
          rowCount: 0
        });
      }
      const entry = devicesMap.get(dev.key);
      entry.rawNames.add(rawDev);
      if (clean(r.rack)) entry.racks.add(clean(r.rack));
      entry.rowCount += 1;

      const statusKey = key(r.status);
      const isFree = FREE_SET.has(statusKey);
      const isActive = ACTIVE_SET.has(statusKey) || (!isFree && Boolean(clean(r.destination) || clean(r.circuit)));

      const rawPort = clean(r.position) || clean(r.port);
      if (rawPort) {
        try {
          const parsedPorts = normalizePort(dev, rawPort);
          for (const p of parsedPorts) {
            const pKey = `${p.objectType}|${p.name}`;
            if (!entry.ports.has(pKey)) {
              entry.ports.set(pKey, { ...p, active: isActive, free: isFree, circuit: clean(r.circuit), destination: clean(r.destination) });
              if (isActive) entry.activePorts += 1;
              else if (isFree) entry.freePorts += 1;
            }
          }
        } catch (err) {
          issues.push({
            code: 'PORT_PARSE_ERROR',
            severity: 'warn',
            site: r.site,
            source: r.source,
            sheet: r.sheet,
            row: r.row,
            message: `${dev.name}: ${err.message}`
          });
        }
      }
    }

    // Passo 2: Resolve Cabos Locais e Candidatos Backbone Inter-POP
    const localDeviceByKey = new Map();
    for (const d of devicesMap.values()) {
      localDeviceByKey.set(key(d.name), d);
      for (const rn of d.rawNames) localDeviceByKey.set(key(rn), d);
    }

    for (const r of rows) {
      const rawDev = clean(r.equipment) || clean(r.dio);
      const rawDest = clean(r.destination);
      if (!rawDev || !rawDest) continue;
      let srcDev;
      try { srcDev = resolveDevice(r.site, rawDev); } catch (_) { continue; }
      const srcPortRaw = clean(r.position) || clean(r.port);
      const dstPortRaw = clean(r.destination_port);
      if (!srcPortRaw) continue;

      let dstDev = null;
      try {
        const candidate = resolveDevice(r.site, rawDest);
        if (devicesMap.has(candidate.key)) dstDev = devicesMap.get(candidate.key);
      } catch (_) {}
      if (!dstDev) dstDev = localDeviceByKey.get(key(rawDest)) || null;

      if (dstDev && dstDev.key !== srcDev.key && dstPortRaw) {
        try {
          const aPorts = normalizePort(srcDev, srcPortRaw);
          const bPorts = normalizePort(dstDev, dstPortRaw);
          const pairCount = Math.min(aPorts.length, bPorts.length);
          for (let i = 0; i < pairCount; i++) {
            const aSide = `${srcDev.name}::${aPorts[i].name}`;
            const bSide = `${dstDev.name}::${bPorts[i].name}`;
            const sig = [aSide, bSide].sort().join(' <--> ');
            if (!localCablesMap.has(sig)) {
              localCablesMap.set(sig, {
                signature: sig,
                aDevice: srcDev.name,
                aPort: aPorts[i].name,
                bDevice: dstDev.name,
                bPort: bPorts[i].name,
                circuit: clean(r.circuit),
                cord: clean(r.cord),
                sheet: r.sheet,
                row: r.row
              });
            }
          }
        } catch (err) {
          issues.push({
            code: 'CABLE_PORT_MISMATCH',
            severity: 'warn',
            site: r.site,
            source: r.source,
            sheet: r.sheet,
            row: r.row,
            message: `Cabo ${srcDev.name} (${srcPortRaw}) -> ${dstDev.name} (${dstPortRaw}): ${err.message}`
          });
        }
      } else if (!dstDev) {
        const destNorm = norm(rawDest);
        const matchesOtherPop = [...knownSiteKeys].some(sk => sk !== key(r.site) && sk.length >= 4 && key(rawDest).includes(sk));
        const looksBackbone = matchesOtherPop || /\b(POP|BACKBONE|PTP|ENLACE|ROTA|EXTERNO|OPERADORA|DWDM)\b/.test(destNorm) || Number(String(r.distance || '').replace(',', '.')) > 0;
        if (looksBackbone) {
          backboneCandidates.push({
            id: `BB-${backboneCandidates.length + 1}`,
            sourceDevice: srcDev.name,
            sourcePort: srcPortRaw,
            destinationRaw: rawDest,
            destinationPort: dstPortRaw,
            circuit: clean(r.circuit),
            distanceKm: clean(r.distance),
            wavelength: clean(r.wavelength),
            sheet: r.sheet,
            row: r.row,
            confirmed: false
          });
        } else if (ACTIVE_SET.has(key(r.status))) {
          issues.push({
            code: 'EXTERNAL_DEST_REFERENCE',
            severity: 'info',
            site: r.site,
            source: r.source,
            sheet: r.sheet,
            row: r.row,
            message: `Destino externo "${rawDest}" não promovido a equipamento local (regra v6.3.1).`
          });
        }
      }
    }

    const devices = [...devicesMap.values()].map(d => ({
      key: d.key,
      site: d.site,
      name: d.name,
      kind: d.kind,
      column: d.column,
      rawNames: [...d.rawNames],
      racks: [...d.racks],
      totalPorts: d.ports.size,
      activePorts: d.activePorts,
      freePorts: d.freePorts,
      rowCount: d.rowCount,
      ports: [...d.ports.values()]
    })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

    const cables = [...localCablesMap.values()];
    const totalPorts = devices.reduce((s, d) => s + d.totalPorts, 0);
    const activePorts = devices.reduce((s, d) => s + d.activePorts, 0);
    const errorCount = issues.filter(i => i.severity === 'error').length;
    const warnCount = issues.filter(i => i.severity === 'warn').length;

    return {
      site: rows[0]?.site || extraction?.sheets?.[0]?.site || 'POP',
      summary: {
        sheetsCount: (extraction?.sheets || []).length,
        rowsCount: rows.length,
        devicesCount: devices.length,
        totalPorts,
        activePorts,
        localCablesCount: cables.length,
        backboneCandidatesCount: backboneCandidates.length,
        errorCount,
        warnCount,
        issuesCount: issues.length
      },
      devices,
      cables,
      backboneCandidates,
      issues,
      sheets: extraction?.sheets || []
    };
  }

  function hardwareTokens(str) {
    const n = norm(str);
    const hits = new Set();
    for (const m of n.matchAll(/\b(DM\s*\d{4}[A-Z0-9]*|MX\s*-?\s*\d{3}|CCR\s*\d{4}[A-Z0-9-]*|S\d{4}[A-Z0-9-]*|MA\d{4}[A-Z0-9]*|C\d{3,4}|DIO\s*\d+\s*FO)\b/g)) {
      hits.add(key(m[1]));
    }
    return hits;
  }

  function reconcileWithNetbox(plan, catalog, siteInventory = null) {
    const roles = catalog?.roles || [];
    const dtypes = catalog?.device_types || [];
    const existingDevices = siteInventory?.devices || [];
    const roleSlugs = {
      switch: ['switch'],
      router: ['roteador', 'router'],
      olt: ['olt'],
      dio: ['dio'],
      dwdm: ['dwdm'],
      server: ['server', 'servidor']
    };

    const items = (plan?.devices || []).map(dev => {
      const allowedSlugs = roleSlugs[dev.kind] || [];
      const matchedRole = roles.find(r => allowedSlugs.includes(String(r.slug || '').toLowerCase()) || allowedSlugs.includes(norm(r.name).toLowerCase())) || null;

      const tokens = hardwareTokens([dev.name, ...(dev.rawNames || [])].join(' '));
      let matchedType = null;
      if (dev.kind === 'dio') {
        matchedType = dtypes.find(dt => /DIO|CCN/i.test(dt.model) && Number((dt.model.match(/(\d+)\s*F/i) || [])[1] || 0) >= Math.max(12, dev.totalPorts))
          || dtypes.find(dt => /DIO/i.test(dt.model))
          || null;
      } else if (tokens.size) {
        matchedType = dtypes.find(dt => {
          const dtKey = key(dt.model);
          return [...tokens].some(t => dtKey.includes(t) || t.includes(dtKey));
        }) || null;
      }

      const existing = existingDevices.find(ed => key(ed.name) === key(dev.name) || dev.rawNames.some(rn => key(rn) === key(ed.name))) || null;

      let action = 'CRIAR';
      let note = 'Novo dispositivo será criado na cópia isolada';
      if (existing) {
        action = 'REUTILIZAR';
        note = `Encontrado no NetBox (#${existing.id} · ${existing.model || 'modelo'})`;
      } else if (!matchedRole || !matchedType) {
        action = 'REVISAR';
        note = [!matchedRole ? 'Role não encontrada' : '', !matchedType ? 'Device Type não inferido automaticamente' : ''].filter(Boolean).join(' · ');
      }

      return {
        ...dev,
        action,
        note,
        role_id: matchedRole?.id || null,
        roleName: matchedRole?.name || '',
        device_type_id: matchedType?.id || null,
        deviceTypeName: matchedType ? `${matchedType.manufacturer} ${matchedType.model}`.trim() : '',
        existingId: existing?.id || null
      };
    });

    const summary = {
      create: items.filter(i => i.action === 'CRIAR').length,
      reuse: items.filter(i => i.action === 'REUTILIZAR').length,
      review: items.filter(i => i.action === 'REVISAR').length,
      netboxOnly: existingDevices.filter(ed => !items.some(i => i.existingId === ed.id)).map(ed => ed.name)
    };

    return { items, summary };
  }

  global.NETBOX_ETL_ENGINE = {
    text,
    norm,
    key,
    clean,
    HEADERS,
    HEADER_MAP,
    workbookSite,
    classifyDevice,
    resolveDevice,
    parseDioPositions,
    normalizePort,
    extractSheets,
    buildPopPlan,
    reconcileWithNetbox
  };
})(typeof window !== 'undefined' ? window : globalThis);
