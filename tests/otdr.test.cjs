const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function loadOtdrEngine() {
  const ctx = {
    Math, Number, String, Boolean, Array, Object, Set, Map, RegExp, Error, Date, JSON,
    ArrayBuffer, Uint8Array, DataView, TextDecoder, TextEncoder,
    VOANET_SYNC_CONFIG: { ozmap: { webUrl: 'https://ozmap.example/' } }
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/otdr-parser.js'), 'utf8'), ctx);
  return ctx.OTDR_ENGINE;
}

// Constrói um arquivo binário Telcordia SR-4731 v2 sintético válido para teste
function buildSyntheticSorV2() {
  const enc = new TextEncoder();
  const cstr = s => new Uint8Array([...enc.encode(s), 0]);
  const concat = parts => {
    const len = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(len);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  };
  const u16 = v => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, true); return b; };
  const i16 = v => { const b = new Uint8Array(2); new DataView(b.buffer).setInt16(0, v, true); return b; };
  const u32 = v => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); return b; };
  const i32 = v => { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, true); return b; };

  const ior = 1.468;
  const distTo100ps = m => Math.round((m * ior) / (299792458 * 1e-10));

  const gen = concat([
    cstr('GenParams'), enc.encode('PT'), cstr('FEEDER-UR-48FO'), cstr('F01'),
    u16(652), u16(1550), cstr('POP-UR'), cstr('CEO-UR-010'), cstr('48FO'),
    enc.encode('BC'), i32(0), i32(0), cstr('Tecnico'), cstr('Teste SOR v2')
  ]);
  const sup = concat([
    cstr('SupParams'), cstr('Yokogawa'), cstr('AQ1000'), cstr('SN12345')
  ]);
  const fxd = concat([
    cstr('FxdParams'),
    u32(1700000000), enc.encode('km'), u16(15500), i32(0), i32(0),
    u16(1), u16(100), u32(10000), u32(20), u32(146800), u16(800),
    u32(30), u16(10), u32(distTo100ps(10000))
  ]);
  const ke = concat([
    cstr('KeyEvents'),
    u16(2),
    // Evento 1: fusão alta atenuação em 1500m (0.65 dB)
    u16(1), u32(distTo100ps(1500)), i16(210), i16(650), i32(0), enc.encode('0F9999'), enc.encode('LS'),
    u32(0), u32(0), u32(0), u32(0), u32(0), cstr('Fusao alta'),
    // Evento 2: rompimento em 4820m (14.2 dB)
    u16(2), u32(distTo100ps(4820)), i16(220), i16(14200), i32(-42500), enc.encode('1E9999'), enc.encode('2P'),
    u32(0), u32(0), u32(0), u32(0), u32(0), cstr('Rompimento'),
    i32(2450), u32(0), u32(0), u16(36200)
  ]);
  const pts = [];
  for (let i = 0; i < 20; i++) pts.push(u16(20000 + i * 400));
  const dp = concat([cstr('DataPts'), u32(20), u16(1), u32(20), i16(1000), ...pts]);

  const entries = [
    ['GenParams', gen],
    ['SupParams', sup],
    ['FxdParams', fxd],
    ['KeyEvents', ke],
    ['DataPts', dp]
  ];
  const mapEntries = concat(entries.map(([name, blk]) => concat([cstr(name), u16(200), u32(blk.length)])));
  const mapSize = 4 + 2 + 4 + 2 + mapEntries.length;
  const map = concat([cstr('Map'), u16(200), u32(mapSize), u16(entries.length + 1), mapEntries]);
  return concat([map, ...entries.map(e => e[1])]).buffer;
}

test('parser .SOR Telcordia SR-4731 v2 extrai metadados, eventos, rompimento e traço', () => {
  const engine = loadOtdrEngine();
  const parsed = engine.parseSorBuffer(buildSyntheticSorV2(), 'teste-real.sor');
  assert.equal(parsed.meta.source, 'SOR');
  assert.equal(parsed.meta.cableId, 'FEEDER-UR-48FO');
  assert.equal(parsed.meta.wavelengthNm, 1550);
  assert.equal(parsed.meta.ior, 1.468);
  assert.equal(parsed.events.length, 2);
  assert.ok(Math.abs(parsed.events[0].distanceMeters - 1500) < 2);
  assert.equal(parsed.events[0].severity, 'warn');
  assert.ok(Math.abs(parsed.events[1].distanceMeters - 4820) < 2);
  assert.equal(parsed.events[1].severity, 'break');
  assert.ok(parsed.trace.length >= 10);
});

test('parser PDF reconhece os 3 modelos reais (VIAVI, portátil 1625 nm e Yokogawa AQ1000)', () => {
  const engine = loadOtdrEngine();

  // 1. VIAVI FiberCable 2
  const viaviText = `FiberCable 2 Suite v8.68 VIAVI
    Module NTK552JA
    Wavelength 1527,2 nm Index 1,468000 Pulse 1 µs Range 20,000 km
    1 13080,18 18,534 -52,00 13080,18 2,616 2,616`;
  const r1 = engine.parseOtdrPdfText(viaviText, 'viavi.pdf');
  assert.equal(r1.meta.supplier, 'VIAVI');
  assert.equal(r1.meta.wavelengthNm, 1527.2);
  assert.equal(r1.events.length, 1);
  assert.equal(r1.events[0].distanceMeters, 13080.18);
  assert.equal(r1.events[0].severity, 'break');

  // 2. Portátil 1625 nm
  const p1625Text = `OTDR test report
    Wavelength : 1625nm Test range : 60 km Pulse width : 1us Refractive index : 1.465
    1 Non-Reflect(S) 0.246 0.000 -- -- 0.000 --
    11 Non-Reflect(F) 38.729 3.810 1.360 -- 0.204 --
    13 Non-Reflect(F) 41.030 1.645 1.571 -- 0.206 --
    15 Reflect(E) 43.309 1.097 -- -- 0.205 -16.588`;
  const r2 = engine.parseOtdrPdfText(p1625Text, '1625.pdf');
  assert.equal(r2.meta.wavelengthNm, 1625);
  assert.equal(r2.events.length, 4);
  assert.equal(r2.summary.highAttenuationCount, 2);
  assert.equal(r2.summary.breakCount, 1);
  assert.equal(r2.events[3].distanceMeters, 43309);

  // 3. Yokogawa AQ1000
  const yokoText = `Link Report
    Etiqueta: PTP SMF X NOVO - 46
    ID Fibra: POS.68
    ID Cabo: DIO.03
    Nome do Modelo: AQ1000 C3TL23027F
    Comp.Onda: 1550 nm Distância: 10 km Larg. Pulso: 100 ns IOR: 1.46000
    ligação da distancia: 7.63752 km Perda Total: 2.895 dB
    1 0.08111 0.08111 0.154 0.023 0.541 1.46000
    2 1.58726 1.50615 0.725 0.449 0.181 1.46000
    E 7.63752 0.73819 0.000 2.895 0.138 1.46000`;
  const r3 = engine.parseOtdrPdfText(yokoText, 'yokogawa.pdf');
  assert.equal(r3.meta.supplier, 'Yokogawa');
  assert.equal(r3.meta.circuitName, 'PTP SMF X NOVO - 46');
  assert.equal(r3.meta.cableId, 'DIO.03');
  assert.equal(r3.events.length, 3);
  assert.equal(r3.events[1].severity, 'warn');
  assert.equal(r3.events[2].distanceMeters, 7637.52);
  assert.equal(r3.events[2].severity, 'break');
});

test('rastreamento offline KML interpola GPS exato descontando bobina de lançamento e caixas', () => {
  const engine = loadOtdrEngine();
  const kml = `<?xml version="1.0" encoding="UTF-8"?><kml><Document>
    <Placemark><name>CEO-01</name><Point><coordinates>-38.500000,-12.600000,0</coordinates></Point></Placemark>
    <Placemark><name>CTO-02</name><Point><coordinates>-38.500000,-12.610000,0</coordinates></Point></Placemark>
    <Placemark><name>TRONCO-48FO</name><LineString><coordinates>
      -38.500000,-12.600000,0
      -38.500000,-12.610000,0
    </coordinates></LineString></Placemark>
  </Document></kml>`;
  const net = engine.parseKmlNetwork(kml);
  assert.equal(net.cables.length, 1);
  assert.equal(net.boxes.length, 2);
  // Distância ~1112m; 1056m OTDR - 500m bobina = 556m -> metade do trecho (~ -12.605)
  const tr = engine.traceKmlCable(net, net.cables[0].id, 1056, { launchCableMeters: 500, extraSlackPct: 0 });
  assert.equal(tr.found, true);
  assert.ok(tr.point.lat < -12.604 && tr.point.lat > -12.606);
  assert.equal(tr.prevBox.name, 'CEO-01');
  assert.equal(tr.nextBox.name, 'CTO-02');
  assert.match(tr.googleMapsUrl, /google\.com\/maps\?q=-12\.60/);
});

test('nenhum segredo OZmap foi gravado em arquivos versionados do repositório', () => {
  const forbidden = [
    /clientSecret['"]?\s*[:=]\s*['"][A-Za-z0-9_-]{16,}['"]/,
    /OZMAP_CLIENT_SECRET\s*[:=]\s*['"][A-Za-z0-9_-]{16,}['"]/
  ];
  const walk = dir => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', '.git', 'dist', 'vendor'].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else out.push(full);
    }
    return out;
  };
  for (const file of walk(root)) {
    if (file === __filename) continue;
    const txt = fs.readFileSync(file, 'utf8');
    for (const rx of forbidden) {
      assert.equal(rx.test(txt), false, `Credencial OZmap encontrada em ${path.relative(root, file)}`);
    }
  }
});
