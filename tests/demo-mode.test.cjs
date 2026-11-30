const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function loadDemoBackend() {
  const store = new Map();
  const ctx = {
    Date, Math, JSON, Number, String, Boolean, Array, Object, Set, Map, RegExp, Error,
    localStorage: {
      getItem: k => store.has(k) ? store.get(k) : null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    }
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/demo-backend.js'), 'utf8'), ctx);
  return ctx.INFRATOOLS_DEMO_BACKEND;
}

test('modo demo autentica Gestor e Técnico, bloqueia POP SWAP e consolida dashboard de ativos', () => {
  const demo = loadDemoBackend();
  const { PORTAL_ENDPOINT, FLEET_ENDPOINT, handleDemoRpc } = demo;

  const bad = handleDemoRpc(PORTAL_ENDPOINT, { action: 'session', token: 'INVALIDA' });
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'AUTH');

  const mgr = handleDemoRpc(PORTAL_ENDPOINT, { action: 'session', includeStations: true, token: 'DEMO-GESTAO-2026' });
  assert.equal(mgr.ok, true);
  assert.equal(mgr.user.role, 'GESTAO');
  assert.ok(mgr.stations.length >= 7);
  const swapPop = mgr.stations.find(s => s.code === 'POP-SW01');
  assert.equal(swapPop.swap, true);
  assert.equal(swapPop.inactive, true);

  const swapSubmit = handleDemoRpc(PORTAL_ENDPOINT, {
    action: 'submit',
    token: 'DEMO-TECNICO-2026',
    record: { codigoPop: 'POP-SW01', data: '2026-11-30' }
  });
  assert.equal(swapSubmit.ok, false);
  assert.match(swapSubmit.error, /SWAP/i);

  const okSubmit = handleDemoRpc(PORTAL_ENDPOINT, {
    action: 'submit',
    token: 'DEMO-TECNICO-2026',
    record: {
      codigoPop: 'POP-SP01',
      data: '2026-11-30',
      checklist: { a: { status: 'C' }, b: { status: 'NC' } },
      sintese: 'Teste automatizado demo'
    }
  });
  assert.equal(okSubmit.ok, true);
  assert.equal(okSubmit.schedulePeriod, 45);

  const dash = handleDemoRpc(PORTAL_ENDPOINT, { action: 'assetsDashboard', token: 'DEMO-GESTAO-2026' });
  assert.equal(dash.ok, true);
  assert.ok(dash.assets.length >= 15);
  assert.ok(dash.batteries.length >= 4);
  assert.ok(dash.rectifiers.length >= 4);
  assert.ok(dash.climate.length >= 4);

  const opDash = handleDemoRpc(PORTAL_ENDPOINT, { action: 'assetsDashboard', token: 'DEMO-TECNICO-2026' });
  assert.equal(opDash.ok, false);

  const inv = handleDemoRpc(PORTAL_ENDPOINT, { action: 'stationInventory', stationCode: 'POP-SP01', token: 'DEMO-TECNICO-2026' });
  assert.equal(inv.ok, true);
  assert.ok(inv.equipment.length >= 2);
  assert.ok(inv.climatizadores.length >= 1);

  const fleetMgr = handleDemoRpc(FLEET_ENDPOINT, { action: 'fleetLoad', token: 'DEMO-GESTAO-2026' });
  assert.equal(fleetMgr.ok, true);
  assert.ok(fleetMgr.state.vehicles.length >= 4);

  const fleetOp = handleDemoRpc(FLEET_ENDPOINT, { action: 'fleetLoad', token: 'DEMO-TECNICO-2026' });
  assert.equal(fleetOp.ok, true);
  const fleetInvalid = handleDemoRpc(FLEET_ENDPOINT, { action: 'fleetLoad', token: 'CHAVE-INVALIDA' });
  assert.equal(fleetInvalid.ok, false);
});

test('repositório de portfólio não contém URLs reais, IDs de planilhas ou logos proprietárias', () => {
  const forbidden = [
    /1WArVbYwKaiWkhgNxeNXdbPx4OK5tNqyJcDRbFp91Gf8/i,
    /1IRXgtRt8_oS1I5MuKD29MUrWv9xUNRibbuT_szs34j4/i,
    /AKfycbwDdoCYFpr301/i,
    /AKfycbzu_Y5wYdPSMFwG/i,
    /voanet\.png/i,
    /voanet\.com\.br/i,
    /Cordebras/i,
    /data:image\/png;base64,iVBORw0KGgo/i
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
    const text = fs.readFileSync(file, 'utf8');
    for (const rx of forbidden) {
      assert.equal(rx.test(text), false, `Conteúdo corporativo encontrado em ${path.relative(root, file)}: ${rx}`);
    }
  }
});
