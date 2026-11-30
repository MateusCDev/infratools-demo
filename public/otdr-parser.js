// Motor puro de análise OTDR (.SOR Telcordia SR-4731 v1/v2 + relatórios PDF VIAVI, Yokogawa AQ1000, portátil 1625 nm)
// e rastreamento de rota KML/KMZ offline. Compatível com navegador e testes Node.js.
'use strict';

(function (global) {
  const SPEED_OF_LIGHT = 299792458; // m/s

  function parseBrNumber(raw) {
    if (raw === null || raw === undefined) return null;
    const s = String(raw).trim();
    if (!s || /^[-–—]+$/.test(s)) return null;
    const cleaned = s.replace(/\s+/g, '').replace(/,/g, '.').replace(/[^0-9.+-]/g, '');
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }

  function readCString(bytes, offset, limit) {
    let end = offset;
    const max = Math.min(bytes.length, limit || bytes.length);
    while (end < max && bytes[end] !== 0) end++;
    let out = '';
    for (let i = offset; i < end; i++) {
      const ch = bytes[i];
      if (ch >= 32 && ch <= 126 || ch >= 160) out += String.fromCharCode(ch);
    }
    return { text: out.trim(), next: Math.min(max, end + 1) };
  }

  function readFixedAscii(bytes, offset, length) {
    let out = '';
    for (let i = offset; i < Math.min(bytes.length, offset + length); i++) {
      if (bytes[i] === 0) break;
      out += String.fromCharCode(bytes[i]);
    }
    return out.trim();
  }

  function decodeEventType(codeRaw) {
    const code = String(codeRaw || '').trim();
    const kindChar = code[0] || '';
    const posChar = code[1] || '';
    if (posChar === 'E' || /fim|end|break|romp/i.test(code)) {
      return { code: code || '1E', label: 'Fim de fibra / Rompimento', category: 'end', reflective: kindChar === '1' };
    }
    if (posChar === 'S' || /start|in[ií]cio/i.test(code)) {
      return { code: code || '0S', label: 'Início da fibra', category: 'start', reflective: kindChar === '1' };
    }
    if (kindChar === '1' || /reflect/i.test(code) && !/non[- ]?reflect/i.test(code)) {
      return { code: code || '1F', label: 'Evento reflexivo (Conector / Quebra)', category: 'reflective', reflective: true };
    }
    return { code: code || '0F', label: 'Evento não reflexivo (Fusão / Atenuação)', category: 'splice', reflective: false };
  }

  // Parser nativo Telcordia / Bellcore SR-4731 (.SOR v1 e v2)
  function parseSorBuffer(input, fileName = 'traco.sor') {
    const buf = input instanceof ArrayBuffer ? input : input?.buffer?.slice(input.byteOffset, input.byteOffset + input.byteLength);
    if (!buf || buf.byteLength < 64) throw Error('Arquivo .SOR inválido ou muito pequeno.');
    const bytes = new Uint8Array(buf);
    const dv = new DataView(buf);

    let pos = 0;
    const magic = readFixedAscii(bytes, 0, 4);
    const isV2 = magic === 'Map';
    if (isV2) pos = 4; // 'Map\0'

    const mapRev = dv.getUint16(pos, true); pos += 2;
    const mapSize = dv.getUint32(pos, true); pos += 4;
    const numBlocks = dv.getUint16(pos, true); pos += 2;

    if (numBlocks < 2 || numBlocks > 64) {
      throw Error('Cabeçalho .SOR fora do padrão Telcordia SR-4731.');
    }

    const blocks = [];
    let dataOffset = mapSize;
    // Em alguns arquivos v1 o primeiro bloco é o próprio Map
    for (let i = 0; i < numBlocks - 1; i++) {
      if (pos >= buf.byteLength) break;
      const nameRead = readCString(bytes, pos, buf.byteLength);
      pos = nameRead.next;
      if (pos + 6 > buf.byteLength) break;
      const rev = dv.getUint16(pos, true); pos += 2;
      const size = dv.getUint32(pos, true); pos += 4;
      blocks.push({ name: nameRead.text, rev, size, offset: dataOffset });
      dataOffset += size;
    }

    const findBlock = name => blocks.find(b => b.name.toLowerCase() === name.toLowerCase());
    const skipHeader = (block) => {
      if (!block) return null;
      let o = block.offset;
      if (isV2) {
        const hdr = readCString(bytes, o, block.offset + block.size);
        if (hdr.text.toLowerCase() === block.name.toLowerCase()) o = hdr.next;
      }
      return { start: o, end: Math.min(buf.byteLength, block.offset + block.size) };
    };

    const meta = {
      source: 'SOR',
      format: `Telcordia SR-4731 v${isV2 ? '2' : '1'} (rev ${(mapRev / 100).toFixed(2)})`,
      fileName,
      cableId: '',
      fiberId: '',
      wavelengthNm: null,
      ior: 1.468,
      pulseWidthNs: null,
      rangeMeters: null,
      locationA: '',
      locationB: '',
      operator: '',
      supplier: '',
      model: '',
      serial: '',
      comment: '',
      totalLossDb: null,
      orlDb: null,
      launchCableMeters: 0
    };

    // 1. GenParams
    const gp = skipHeader(findBlock('GenParams'));
    if (gp && gp.start + 6 < gp.end) {
      let o = gp.start + 2; // lang code (2 bytes)
      let s;
      s = readCString(bytes, o, gp.end); meta.cableId = s.text; o = s.next;
      s = readCString(bytes, o, gp.end); meta.fiberId = s.text; o = s.next;
      if (isV2 && o + 4 <= gp.end) {
        o += 2; // fiber type
        meta.wavelengthNm = dv.getUint16(o, true); o += 2;
      }
      s = readCString(bytes, o, gp.end); meta.locationA = s.text; o = s.next;
      s = readCString(bytes, o, gp.end); meta.locationB = s.text; o = s.next;
      s = readCString(bytes, o, gp.end); /* cable code */ o = s.next;
      o += 2; // build condition
      if (isV2 && o + 8 <= gp.end) o += 8; // user offset + distance
      s = readCString(bytes, o, gp.end); meta.operator = s.text; o = s.next;
      s = readCString(bytes, o, gp.end); meta.comment = s.text;
    }

    // 2. SupParams
    const sp = skipHeader(findBlock('SupParams'));
    if (sp && sp.start < sp.end) {
      let o = sp.start;
      let s;
      s = readCString(bytes, o, sp.end); meta.supplier = s.text; o = s.next;
      s = readCString(bytes, o, sp.end); meta.model = s.text; o = s.next;
      s = readCString(bytes, o, sp.end); meta.serial = s.text;
    }

    // 3. FxdParams
    let sampleSpacingM = 1;
    let numPointsHint = 0;
    const fp = skipHeader(findBlock('FxdParams'));
    if (fp && fp.start + 46 <= fp.end) {
      let o = fp.start;
      o += 4; // timestamp
      o += 2; // distance units ('km'/'mt')
      const wlRaw = dv.getUint16(o, true); o += 2;
      if (wlRaw > 0) meta.wavelengthNm = Number((wlRaw / 10).toFixed(1));
      o += 4; // acquisition offset
      if (isV2) o += 4; // acquisition offset distance
      const numPulses = Math.max(1, dv.getUint16(o, true)); o += 2;
      if (o + numPulses * 2 <= fp.end) {
        meta.pulseWidthNs = dv.getUint16(o, true);
        o += numPulses * 2;
      }
      let dataSpacing100ps = 0;
      if (o + numPulses * 4 <= fp.end) {
        dataSpacing100ps = dv.getUint32(o, true);
        o += numPulses * 4;
      }
      if (o + numPulses * 4 <= fp.end) {
        numPointsHint = dv.getUint32(o, true);
        o += numPulses * 4;
      }
      if (o + 4 <= fp.end) {
        const iorRaw = dv.getUint32(o, true); o += 4;
        if (iorRaw >= 100000 && iorRaw <= 200000) meta.ior = Number((iorRaw / 100000).toFixed(5));
      }
      if (o + 2 <= fp.end) o += 2; // backscatter
      if (o + 4 <= fp.end) o += 4; // num averages
      if (isV2 && o + 2 <= fp.end) o += 2; // averaging time
      if (o + 4 <= fp.end) {
        const range100ps = dv.getUint32(o, true);
        if (range100ps > 0) {
          meta.rangeMeters = Number(((range100ps * 1e-10 * SPEED_OF_LIGHT) / meta.ior).toFixed(2));
        }
      }
      if (dataSpacing100ps > 0) {
        sampleSpacingM = (dataSpacing100ps * 1e-10 * SPEED_OF_LIGHT) / (10000 * meta.ior);
      } else if (meta.rangeMeters && numPointsHint > 1) {
        sampleSpacingM = meta.rangeMeters / numPointsHint;
      }
    }

    // 4. KeyEvents
    const events = [];
    const ke = skipHeader(findBlock('KeyEvents'));
    if (ke && ke.start + 2 <= ke.end) {
      let o = ke.start;
      const evCount = dv.getUint16(o, true); o += 2;
      for (let i = 0; i < evCount && o + 32 <= ke.end; i++) {
        const evNum = dv.getUint16(o, true); o += 2;
        const propTime100ps = dv.getUint32(o, true); o += 4;
        const attenDbKm = dv.getInt16(o, true) / 1000; o += 2;
        const spliceLossDb = dv.getInt16(o, true) / 1000; o += 2;
        const reflLossDb = dv.getInt32(o, true) / 1000; o += 4;
        const codeStr = readFixedAscii(bytes, o, 6); o += 6;
        const lossMethod = readFixedAscii(bytes, o, 2); o += 2;
        if (isV2) o += 20; // 5 x uint32 marker locations
        const commentRead = readCString(bytes, o, ke.end); o = commentRead.next;

        const distM = Number(((propTime100ps * 1e-10 * SPEED_OF_LIGHT) / meta.ior).toFixed(2));
        const decoded = decodeEventType(codeStr);
        events.push({
          number: evNum || i + 1,
          distanceMeters: distM,
          segmentMeters: null,
          lossDb: Number.isFinite(spliceLossDb) ? Number(spliceLossDb.toFixed(3)) : null,
          reflectanceDb: reflLossDb < 0 ? Number(reflLossDb.toFixed(2)) : null,
          slopeDbKm: Number.isFinite(attenDbKm) ? Number(attenDbKm.toFixed(3)) : null,
          cumLossDb: null,
          code: decoded.code,
          typeLabel: decoded.label,
          category: decoded.category,
          lossMethod,
          comment: commentRead.text
        });
      }
      if (o + 14 <= ke.end) {
        const e2eLoss = dv.getInt32(o, true) / 1000; o += 4;
        o += 8; // start/end markers
        const orl = dv.getUint16(o, true) / 1000;
        if (e2eLoss > 0 && e2eLoss < 100) meta.totalLossDb = Number(e2eLoss.toFixed(3));
        if (orl > 0 && orl < 100) meta.orlDb = Number(orl.toFixed(2));
      }
    }

    // Calcula seções entre eventos
    for (let i = 0; i < events.length; i++) {
      events[i].segmentMeters = i === 0 ? events[i].distanceMeters : Number((events[i].distanceMeters - events[i - 1].distanceMeters).toFixed(2));
    }

    // 5. DataPts (traço completo para gráfico SVG)
    const trace = [];
    const dp = skipHeader(findBlock('DataPts'));
    if (dp && dp.start + 12 <= dp.end) {
      let o = dp.start;
      const totalPts = dv.getUint32(o, true); o += 4;
      const numTraces = dv.getUint16(o, true); o += 2;
      if (numTraces >= 1 && o + 6 <= dp.end) {
        const ptsInTrace = Math.min(totalPts, dv.getUint32(o, true)); o += 4;
        const scaleFactor = (dv.getInt16(o, true) || 1000) / 1000; o += 2;
        const availablePts = Math.min(ptsInTrace, Math.floor((dp.end - o) / 2));
        if (availablePts > 1) {
          const step = Math.max(1, Math.floor(availablePts / 480));
          const maxDist = meta.rangeMeters || (events.length ? events[events.length - 1].distanceMeters * 1.15 : availablePts * sampleSpacingM);
          const spacing = sampleSpacingM > 0.01 && sampleSpacingM < 500 ? sampleSpacingM : (maxDist / availablePts);
          for (let i = 0; i < availablePts; i += step) {
            const rawVal = dv.getUint16(o + i * 2, true);
            const db = Number((65.535 - (rawVal * scaleFactor) / 1000).toFixed(2));
            trace.push([Number((i * spacing).toFixed(1)), db]);
          }
        }
      }
    }

    return finalizeParsedOtdr({ meta, events, trace });
  }

  // Extrai texto de PDFs no navegador usando DecompressionStream('deflate') em streams FlateDecode
  async function extractPdfTextBrowser(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const latin = new TextDecoder('latin1').decode(bytes);
    const chunks = [];

    const decodePdfString = str => str
      .replace(/\\(\d{3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)))
      .replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\t/g, '\t')
      .replace(/\\\(/g, '(').replace(/\\\)/g, ')').replace(/\\\\/g, '\\');

    const extractFromStreamText = txt => {
      const lines = [];
      // Extrai operadores Tj e TJ dentro de blocos BT...ET
      const tjMatches = txt.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj|\[([^\]]+)\]\s*TJ/g);
      for (const m of tjMatches) {
        if (m[1] !== undefined) {
          lines.push(decodePdfString(m[1]));
        } else if (m[2]) {
          const parts = [...m[2].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)].map(x => decodePdfString(x[1]));
          if (parts.length) lines.push(parts.join(''));
        }
      }
      return lines.join(' ');
    };

    const inflate = async (slice) => {
      if (typeof DecompressionStream !== 'function') return '';
      for (const format of ['deflate', 'deflate-raw']) {
        try {
          const ds = new DecompressionStream(format);
          const writer = ds.writable.getWriter();
          writer.write(slice);
          writer.close();
          const out = await new Response(ds.readable).arrayBuffer();
          return new TextDecoder('latin1').decode(out);
        } catch (_) {}
      }
      return '';
    };

    let idx = 0;
    while (idx < latin.length) {
      const sPos = latin.indexOf('stream', idx);
      if (sPos < 0) break;
      let start = sPos + 6;
      if (latin[start] === '\r' && latin[start + 1] === '\n') start += 2;
      else if (latin[start] === '\n' || latin[start] === '\r') start += 1;
      const ePos = latin.indexOf('endstream', start);
      if (ePos < 0) break;
      const dictWindow = latin.slice(Math.max(0, sPos - 300), sPos);
      const isFlate = /\/FlateDecode\b/.test(dictWindow);
      const isImage = /\/Subtype\s*\/Image\b/.test(dictWindow);
      if (!isImage && ePos - start > 8 && ePos - start < 2_500_000) {
        let content = '';
        if (isFlate) content = await inflate(bytes.slice(start, ePos));
        else content = latin.slice(start, ePos);
        if (content && (content.includes('Tj') || content.includes('TJ'))) {
          chunks.push(extractFromStreamText(content));
        }
      }
      idx = ePos + 9;
    }

    const joined = chunks.join('\n').replace(/\s+\n/g, '\n').trim();
    return joined || latin.replace(/[^\x20-\x7E\u00C0-\u00FF\n]/g, ' ');
  }

  // Parser de texto extraído dos 3 modelos reais de PDF OTDR (VIAVI, Portátil 1625nm, Yokogawa AQ1000) + genérico
  function parseOtdrPdfText(rawText, fileName = 'relatorio-otdr.pdf') {
    const text = String(rawText || '').replace(/\r/g, '\n');
    const flat = text.replace(/\s+/g, ' ');
    const meta = {
      source: 'PDF',
      format: 'Relatório OTDR PDF',
      fileName,
      cableId: '',
      fiberId: '',
      wavelengthNm: null,
      ior: 1.468,
      pulseWidthNs: null,
      rangeMeters: null,
      locationA: '',
      locationB: '',
      operator: '',
      supplier: '',
      model: '',
      serial: '',
      comment: '',
      totalLossDb: null,
      orlDb: null,
      launchCableMeters: 0
    };

    const wl = flat.match(/(?:Wavelength|Comp\.?\s*Onda)\s*:?\s*([\d.,]+)\s*nm/i);
    if (wl) meta.wavelengthNm = parseBrNumber(wl[1]);

    const ior = flat.match(/(?:Refractive\s*index|IOR|Index)\s*:?\s*(1[.,]\d{3,6})/i);
    if (ior) meta.ior = parseBrNumber(ior[1]) || 1.468;

    const pulse = flat.match(/(?:Pulse\s*width|Larg\.?\s*Pulso|Pulse)\s*:?\s*([\d.,]+)\s*(ns|µs|us)/i);
    if (pulse) {
      const val = parseBrNumber(pulse[1]);
      if (val !== null) meta.pulseWidthNs = /ns/i.test(pulse[2]) ? val : val * 1000;
    }

    const range = flat.match(/(?:Test\s*range|Range|Dist[aâ]ncia)\s*:?\s*([\d.,]+)\s*(km|m)\b/i);
    if (range) {
      const val = parseBrNumber(range[1]);
      if (val !== null) meta.rangeMeters = /km/i.test(range[2]) ? val * 1000 : val;
    }

    const totalLoss = flat.match(/(?:Perda\s*Total|Total\s*loss(?:\s*\(OTDR\))?)\s*:?\s*([\d.,]+)\s*dB/i);
    if (totalLoss) meta.totalLossDb = parseBrNumber(totalLoss[1]);

    const totalRl = flat.match(/(?:Total\s*RL|Global\s*ORL)\s*:?\s*([\d.,]+)\s*dB/i);
    if (totalRl) meta.orlDb = parseBrNumber(totalRl[1]);

    const cableM = text.match(/(?:C[óo]digo\s*do\s*Cabo|Etiqueta|ID\s*Cabo)\s*:?\s*([^\n]+)/i);
    if (cableM) meta.cableId = cableM[1].trim().slice(0, 80);

    const fiberM = text.match(/(?:ID\s*Fibra|Fiber\s*No\.?)\s*:?\s*([^\n]+)/i);
    if (fiberM) meta.fiberId = fiberM[1].trim().slice(0, 40);

    const locAM = text.match(/Originating\s*Loc\(A\)\s*:?\s*([^\n]+)/i);
    if (locAM) meta.locationA = locAM[1].trim().slice(0, 60);
    const locBM = text.match(/Terminating\s*Loc\(B\)\s*:?\s*([^\n]+)/i);
    if (locBM) meta.locationB = locBM[1].trim().slice(0, 60);

    const events = [];

    // Modelo 1: VIAVI FiberCable 2 Suite
    if (/FiberCable|VIAVI/i.test(flat)) {
      meta.format = 'VIAVI FiberCable 2 Suite (PDF)';
      meta.supplier = 'VIAVI';
      const modM = text.match(/Module\s+([A-Z0-9-]+)/i);
      if (modM) meta.model = modM[1];
      const viaviRows = [...text.matchAll(/(?:^|\n)\s*(\d{1,2})\s+([\d.,]+)\s+([\d.,]+)\s+(-?[\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)/g)];
      for (const m of viaviRows) {
        const distM = parseBrNumber(m[2]);
        const lossDb = parseBrNumber(m[3]);
        const reflDb = parseBrNumber(m[4]);
        const relDist = parseBrNumber(m[5]);
        const totLoss = parseBrNumber(m[7]);
        if (distM === null) continue;
        const isEnd = (lossDb !== null && lossDb >= 3) || viaviRows.length === 1;
        events.push({
          number: Number(m[1]),
          distanceMeters: distM,
          segmentMeters: relDist ?? distM,
          lossDb,
          reflectanceDb: reflDb,
          slopeDbKm: null,
          cumLossDb: totLoss,
          code: isEnd ? '1E' : '0F',
          typeLabel: isEnd ? 'Fim de fibra / Rompimento' : 'Evento óptico',
          category: isEnd ? 'end' : 'splice',
          comment: ''
        });
      }
      if (!meta.totalLossDb && events.length) meta.totalLossDb = events[events.length - 1].cumLossDb;
    }

    // Modelo 2: OTDR Portátil 1625 nm (Event No. | Non-Reflect(S/F) / Reflect(F/E) | Distance(Km))
    if (!events.length && /(?:Non-Reflect|Reflect)\s*\([SFE]\)/i.test(text)) {
      meta.format = 'OTDR Test Report (PDF)';
      meta.supplier = 'OTDR Portátil';
      const rx = /(\d{1,2})\s+(Non-Reflect|Reflect)\s*\(([SFE])\)\s+([\d.,]+)\s+([\d.,]+)\s+(--|[\d.,]+)\s+(--|[\d.,]+)\s+(--|[\d.,]+)\s+(--|-?[\d.,]+)/gi;
      for (const m of text.matchAll(rx)) {
        const distKm = parseBrNumber(m[4]);
        const segKm = parseBrNumber(m[5]);
        const lossDb = parseBrNumber(m[6]);
        const cumLoss = parseBrNumber(m[7]);
        const slope = parseBrNumber(m[8]);
        const refl = parseBrNumber(m[9]);
        if (distKm === null) continue;
        const kind = m[2].toLowerCase() === 'reflect' ? '1' : '0';
        const pos = m[3].toUpperCase();
        const decoded = decodeEventType(kind + pos);
        events.push({
          number: Number(m[1]),
          distanceMeters: Number((distKm * 1000).toFixed(2)),
          segmentMeters: segKm !== null ? Number((segKm * 1000).toFixed(2)) : null,
          lossDb,
          reflectanceDb: refl,
          slopeDbKm: slope,
          cumLossDb: cumLoss,
          code: decoded.code,
          typeLabel: decoded.label,
          category: decoded.category,
          comment: ''
        });
      }
    }

    // Modelo 3: Yokogawa AQ1000 Link Report
    if (!events.length && /YOKOGAWA|AQ1000|Link Report/i.test(flat)) {
      meta.format = 'Yokogawa AQ1000 Link Report (PDF)';
      meta.supplier = 'Yokogawa';
      const modM = text.match(/Nome\s*do\s*Modelo\s*:?\s*([^\n]+)/i);
      if (modM) meta.model = modM[1].trim();
      // Tenta tabela página 2 (linhas tabulares)
      const rowRx = /(?:^|\n)\s*(\d{1,2}|E)\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)?\s+([\d.,]+)\s+([\d.,]+)\s+(1[.,]\d{4,6})/gi;
      let idx = 1;
      for (const m of text.matchAll(rowRx)) {
        const isEnd = m[1].toUpperCase() === 'E';
        const distKm = parseBrNumber(m[2]);
        const segKm = parseBrNumber(m[3]);
        const lossDb = parseBrNumber(m[4]);
        const cumDb = parseBrNumber(m[5]);
        const slope = parseBrNumber(m[6]);
        if (distKm === null) continue;
        events.push({
          number: isEnd ? idx : Number(m[1]),
          distanceMeters: Number((distKm * 1000).toFixed(2)),
          segmentMeters: segKm !== null ? Number((segKm * 1000).toFixed(2)) : null,
          lossDb: isEnd ? null : lossDb,
          reflectanceDb: null,
          slopeDbKm: slope,
          cumLossDb: cumDb,
          code: isEnd ? '1E' : '0F',
          typeLabel: isEnd ? 'Fim de fibra / Rompimento' : 'Fusão / Emenda',
          category: isEnd ? 'end' : 'splice',
          comment: ''
        });
        idx++;
      }
      // Fallback para OCR em colunas empilhadas da página 2 do Yokogawa
      if (!events.length) {
        const linkDist = flat.match(/liga[çc][aã]o\s*da\s*distancia\s*:?\s*([\d.,]+)\s*km/i);
        const nums = [...text.matchAll(/\b(\d+\.\d{5})\b/g)].map(m => Number(m[1]));
        const distList = [];
        for (const n of nums) {
          if (n > 0 && (!distList.length || n > distList[distList.length - 1])) distList.push(n);
          else if (distList.length >= 2) break;
        }
        const totalKm = linkDist ? parseBrNumber(linkDist[1]) : null;
        if (totalKm && !distList.some(d => Math.abs(d - totalKm) < 0.002)) distList.push(totalKm);
        distList.forEach((km, i) => {
          const isEnd = i === distList.length - 1;
          events.push({
            number: i + 1,
            distanceMeters: Number((km * 1000).toFixed(2)),
            segmentMeters: i === 0 ? Number((km * 1000).toFixed(2)) : Number(((km - distList[i - 1]) * 1000).toFixed(2)),
            lossDb: null,
            reflectanceDb: null,
            slopeDbKm: null,
            cumLossDb: isEnd ? meta.totalLossDb : null,
            code: isEnd ? '1E' : '0F',
            typeLabel: isEnd ? 'Fim de fibra / Rompimento' : 'Evento óptico',
            category: isEnd ? 'end' : 'splice',
            comment: ''
          });
        });
      }
    }

    // Fallback genérico para qualquer outro relatório PDF/TXT/CSV
    if (!events.length) {
      const genericMatches = [...text.matchAll(/(\d+[.,]\d{1,5})\s*(km|m)\b/gi)];
      const seen = new Set();
      let n = 1;
      for (const m of genericMatches) {
        const v = parseBrNumber(m[1]);
        if (v === null || v <= 0) continue;
        const meters = /km/i.test(m[2]) ? Number((v * 1000).toFixed(2)) : Number(v.toFixed(2));
        if (meters < 10 || meters > 300000 || seen.has(Math.round(meters))) continue;
        seen.add(Math.round(meters));
        events.push({
          number: n++,
          distanceMeters: meters,
          segmentMeters: null,
          lossDb: null,
          reflectanceDb: null,
          slopeDbKm: null,
          cumLossDb: null,
          code: '0F',
          typeLabel: 'Distância detectada no relatório',
          category: 'splice',
          comment: ''
        });
      }
      events.sort((a, b) => a.distanceMeters - b.distanceMeters);
      if (events.length) {
        const last = events[events.length - 1];
        last.category = 'end';
        last.code = '1E';
        last.typeLabel = 'Fim de fibra / Rompimento';
      }
    }

    // Reconstrói um perfil visual simplificado para o gráfico quando veio de PDF
    const trace = buildSyntheticTraceFromEvents(events, meta);
    return finalizeParsedOtdr({ meta, events, trace });
  }

  function buildSyntheticTraceFromEvents(events, meta) {
    if (!events.length) return [];
    const pts = [];
    let level = 35;
    pts.push([0, level]);
    let prevDist = 0;
    for (const ev of events) {
      const d = ev.distanceMeters;
      const spanKm = Math.max(0, (d - prevDist) / 1000);
      const slope = ev.slopeDbKm && ev.slopeDbKm > 0 && ev.slopeDbKm < 2 ? ev.slopeDbKm : 0.22;
      level = Math.max(2, level - spanKm * slope);
      pts.push([Number(d.toFixed(1)), Number(level.toFixed(2))]);
      if (ev.category === 'reflective' || ev.category === 'end') {
        pts.push([Number((d + 8).toFixed(1)), Number(Math.min(44, level + (ev.category === 'end' ? 8 : 4)).toFixed(2))]);
      }
      const drop = ev.category === 'end' ? level - 1.5 : Math.max(0.05, Math.min(20, ev.lossDb || 0.2));
      level = Math.max(1.5, level - drop);
      pts.push([Number((d + 16).toFixed(1)), Number(level.toFixed(2))]);
      prevDist = d;
    }
    const maxDist = Math.max(meta.rangeMeters || 0, prevDist * 1.12);
    pts.push([Number(maxDist.toFixed(1)), 1.5]);
    return pts;
  }

  function classifyOtdrEvents(events, thresholds = {}) {
    const maxSplice = Number(thresholds.maxSpliceDb) > 0 ? Number(thresholds.maxSpliceDb) : 0.35;
    const maxConn = Number(thresholds.maxConnectorDb) > 0 ? Number(thresholds.maxConnectorDb) : 0.75;
    const breakLoss = Number(thresholds.breakLossDb) > 0 ? Number(thresholds.breakLossDb) : 3.0;

    return (events || []).map((ev, idx, arr) => {
      let severity = 'ok';
      let diagnosis = 'Dentro do padrão';
      const isLast = idx === arr.length - 1;
      if (ev.category === 'start') {
        severity = 'info';
        diagnosis = 'Início da medição';
      } else if (ev.category === 'end' || (ev.lossDb !== null && ev.lossDb >= breakLoss)) {
        severity = 'break';
        diagnosis = ev.lossDb !== null && ev.lossDb >= breakLoss
          ? `Rompimento / queda severa (${ev.lossDb.toFixed(2)} dB)`
          : 'Fim de fibra / possível rompimento';
      } else if (ev.category === 'reflective' && ev.lossDb !== null && ev.lossDb > maxConn) {
        severity = 'warn';
        diagnosis = `Conector/evento reflexivo acima de ${maxConn.toFixed(2)} dB`;
      } else if (ev.lossDb !== null && ev.lossDb > maxSplice) {
        severity = 'warn';
        diagnosis = `Alta atenuação / fusão fora do padrão (> ${maxSplice.toFixed(2)} dB)`;
      } else if (isLast && arr.length === 1) {
        severity = 'break';
        diagnosis = 'Evento terminal (possível rompimento)';
      }
      return { ...ev, severity, diagnosis };
    });
  }

  function finalizeParsedOtdr({ meta, events, trace }, thresholds = {}) {
    const classified = classifyOtdrEvents(events, thresholds);
    const maxDistM = classified.length ? classified[classified.length - 1].distanceMeters : (meta.rangeMeters || 0);
    const highAtten = classified.filter(e => e.severity === 'warn');
    const breaks = classified.filter(e => e.severity === 'break');
    const primary = breaks[0] || highAtten.sort((a, b) => (b.lossDb || 0) - (a.lossDb || 0))[0] || classified[classified.length - 1] || null;
    return {
      meta,
      events: classified,
      trace: trace || [],
      summary: {
        totalEvents: classified.length,
        breakCount: breaks.length,
        highAttenuationCount: highAtten.length,
        fiberLengthMeters: maxDistM,
        primaryEvent: primary
      }
    };
  }

  // Motor offline de localização em KML/KMZ exportado do OZmap
  function haversineMeters(a, b) {
    const R = 6371000;
    const toRad = d => (d * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const s1 = Math.sin(dLat / 2);
    const s2 = Math.sin(dLng / 2);
    const h = s1 * s1 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * s2 * s2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function parseKmlNetwork(kmlText) {
    const text = String(kmlText || '');
    const cables = [];
    const boxes = [];
    const placemarks = [...text.matchAll(/<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi)];
    for (const pm of placemarks) {
      const body = pm[1];
      const nameM = body.match(/<name>([\s\S]*?)<\/name>/i);
      const name = (nameM ? nameM[1].replace(/<!\[CDATA\[|\]\]>/g, '') : 'Sem nome').trim();
      const lineM = body.match(/<LineString\b[^>]*>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>[\s\S]*?<\/LineString>/i);
      const ptM = body.match(/<Point\b[^>]*>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>[\s\S]*?<\/Point>/i);
      if (lineM) {
        const coords = lineM[1].trim().split(/\s+/).map(token => {
          const [lng, lat] = token.split(',').map(Number);
          return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
        }).filter(Boolean);
        if (coords.length >= 2) {
          let len = 0;
          for (let i = 1; i < coords.length; i++) len += haversineMeters(coords[i - 1], coords[i]);
          cables.push({ id: 'kml-c-' + (cables.length + 1), name, coords, lengthMeters: Math.round(len) });
        }
      } else if (ptM) {
        const [lng, lat] = ptM[1].trim().split(',').map(Number);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          boxes.push({ id: 'kml-b-' + (boxes.length + 1), name, lat, lng });
        }
      }
    }
    return { cables, boxes };
  }

  function traceKmlCable(network, cableId, targetMeters, { reverse = false, launchCableMeters = 0, extraSlackPct = 2 } = {}) {
    const cable = (network?.cables || []).find(c => c.id === cableId) || network?.cables?.[0];
    if (!cable) throw Error('Nenhum cabo (LineString) encontrado no KML.');
    const pts = reverse ? [...cable.coords].reverse() : [...cable.coords];
    const effectiveTarget = Math.max(0, Number(targetMeters) - Number(launchCableMeters || 0)) * (1 - Number(extraSlackPct || 0) / 100);
    let walked = 0;
    let foundPt = null;
    for (let i = 1; i < pts.length; i++) {
      const seg = haversineMeters(pts[i - 1], pts[i]);
      if (walked + seg >= effectiveTarget) {
        const ratio = seg > 0 ? Math.max(0, Math.min(1, (effectiveTarget - walked) / seg)) : 0;
        foundPt = {
          lat: Number((pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * ratio).toFixed(6)),
          lng: Number((pts[i - 1].lng + (pts[i].lng - pts[i - 1].lng) * ratio).toFixed(6))
        };
        break;
      }
      walked += seg;
    }
    const exceeded = !foundPt;
    const pt = foundPt || pts[pts.length - 1];
    // Projeta caixas próximas ao cabo
    const boxesAlongRoute = (network.boxes || []).map(b => {
      let bestDist = Infinity;
      let along = 0;
      let acc = 0;
      for (let i = 0; i < pts.length; i++) {
        if (i > 0) acc += haversineMeters(pts[i - 1], pts[i]);
        const d = haversineMeters(b, pts[i]);
        if (d < bestDist) { bestDist = d; along = acc; }
      }
      return bestDist <= 60 ? { ...b, kind: 'box', distMeters: Math.round(along), offsetMeters: Math.round(bestDist) } : null;
    }).filter(Boolean).sort((a, b) => a.distMeters - b.distMeters);

    const prevBox = [...boxesAlongRoute].reverse().find(b => b.distMeters <= effectiveTarget) || null;
    const nextBox = boxesAlongRoute.find(b => b.distMeters > effectiveTarget) || null;

    return {
      ok: true,
      mode: 'kml',
      found: !exceeded,
      exceededRoute: exceeded,
      remainingMeters: exceeded ? Math.max(0, Math.round(effectiveTarget - walked)) : 0,
      effectiveTargetMeters: Math.round(effectiveTarget),
      rawTargetMeters: Math.round(Number(targetMeters) || 0),
      launchCableMeters: Math.round(Number(launchCableMeters) || 0),
      totalWalkedMeters: Math.round(walked),
      totalReserveMeters: 0,
      point: { ...pt, inReserve: false, reserveNote: '' },
      cable: { id: cable.id, name: cable.name, fiberNumber: 0, lengthMeters: cable.lengthMeters },
      prevBox: prevBox ? { ...prevBox, distanceFromPointMeters: Math.round(effectiveTarget - prevBox.distMeters) } : null,
      nextBox: nextBox ? { ...nextBox, distanceToPointMeters: Math.round(nextBox.distMeters - effectiveTarget) } : null,
      nearestPole: null,
      routePoints: pts.map(p => [p.lat, p.lng]),
      boxesAlongRoute,
      junctions: [],
      googleMapsUrl: `https://www.google.com/maps?q=${pt.lat},${pt.lng}`,
      wazeUrl: `https://waze.com/ul?ll=${pt.lat},${pt.lng}&navigate=yes`,
      ozmapUrl: global.VOANET_SYNC_CONFIG?.ozmap?.webUrl || ''
    };
  }

  global.OTDR_ENGINE = {
    parseSorBuffer,
    extractPdfTextBrowser,
    parseOtdrPdfText,
    classifyOtdrEvents,
    finalizeParsedOtdr,
    parseKmlNetwork,
    traceKmlCable,
    haversineMeters
  };
})(typeof window !== 'undefined' ? window : globalThis);
