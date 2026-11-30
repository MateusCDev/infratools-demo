// Servidor demonstrativo em memória + localStorage para a versão de portfólio do InfraTools.
// Intercepta apenas os endpoints fictícios definidos em config.js, mantendo todo o código
// de produção (validações, SLA, ativos, FTTx, Frota e RBAC) executando integralmente no navegador.
'use strict';

(function (global) {
  const STORAGE_KEY = 'infratools_demo_state_v1';
  const PORTAL_ENDPOINT = 'https://script.google.com/macros/s/DEMO_INFRATOOLS_PORTFOLIO/exec';
  const FLEET_ENDPOINT = 'https://script.google.com/macros/s/DEMO_INFRATOOLS_FLEET/exec';

  function isoDaysFromNow(offsetDays) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + offsetDays);
    return d.toISOString().slice(0, 10);
  }

  function brDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
    const [y, m, d] = iso.slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
  }

  function addDaysIso(iso, days) {
    const d = new Date(iso + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + Number(days || 0));
    return d.toISOString().slice(0, 10);
  }

  function createSeedState() {
    const stations = [
      { code: 'POP-SP01', name: 'POP Centro Metropolitano', criticality: 'Crítica', days: 45, duplicate: false, inactive: false, swap: false },
      { code: 'POP-SP02', name: 'POP Zona Leste Industrial', criticality: 'Alta', days: 45, duplicate: false, inactive: false, swap: false },
      { code: 'POP-RJ01', name: 'POP Baixada Norte', criticality: 'Alta', days: 45, duplicate: false, inactive: false, swap: false },
      { code: 'POP-MG01', name: 'POP Vale Tecnológico', criticality: 'Média', days: 90, duplicate: false, inactive: false, swap: false },
      { code: 'POP-PR01', name: 'POP Sul Distribuição', criticality: 'Crítica', days: 45, duplicate: false, inactive: false, swap: false },
      { code: 'POP-SC01', name: 'POP Litoral Hub', criticality: 'Média', days: 90, duplicate: false, inactive: false, swap: false },
      { code: 'POP-BA01', name: 'POP Nordeste Core', criticality: 'Alta', days: 45, duplicate: false, inactive: false, swap: false },
      { code: 'POP-SW01', name: 'POP Acesso Compartilhado SWAP', criticality: 'Média', days: 90, duplicate: false, inactive: true, swap: true }
    ];

    const dSp01 = isoDaysFromNow(-11);
    const dSp02 = isoDaysFromNow(-39);
    const dRj01 = isoDaysFromNow(-57);
    const dMg01 = isoDaysFromNow(-26);
    const dPr01 = isoDaysFromNow(-50);
    const dBa01 = isoDaysFromNow(-8);
    const dSp01Prev = isoDaysFromNow(-56);

    const inspections = [
      {
        id: 'DEMO-INSP-1007',
        stationCode: 'POP-BA01',
        station: 'POP Nordeste Core',
        date: dBa01,
        due: addDaysIso(dBa01, 45),
        period: 45,
        criticality: 'Alta',
        score: 96,
        nc: 1,
        status: 'Concluída',
        owner: 'tecnico.demo@infratools.example',
        inspector: 'Carlos Mendes (Demo)',
        pdfUrl: '',
        assets: { updated: 5, created: 0, pending: 0 },
        summary: 'Estação organizada; apenas filtro de ar-condicionado aguardando limpeza preventiva.',
        actions: [{ item: 'Climatização · Filtro unidade 02', priority: 'Média', status: 'Programada' }]
      },
      {
        id: 'DEMO-INSP-1006',
        stationCode: 'POP-SP01',
        station: 'POP Centro Metropolitano',
        date: dSp01,
        due: addDaysIso(dSp01, 45),
        period: 45,
        criticality: 'Crítica',
        score: 94,
        nc: 1,
        status: 'Concluída',
        owner: 'tecnico.demo@infratools.example',
        inspector: 'Carlos Mendes (Demo)',
        pdfUrl: '',
        assets: { updated: 7, created: 1, pending: 1 },
        summary: 'Redução de 3 para 1 NC após revisão do aterramento e identificação dos patch cords.',
        actions: [{ item: 'Energia · Conferir patrimônio do retificador UR-02', priority: 'Baixa', status: 'Aberta' }]
      },
      {
        id: 'DEMO-INSP-1005',
        stationCode: 'POP-MG01',
        station: 'POP Vale Tecnológico',
        date: dMg01,
        due: addDaysIso(dMg01, 90),
        period: 90,
        criticality: 'Média',
        score: 100,
        nc: 0,
        status: 'Concluída',
        owner: 'ana.campo@infratools.example',
        inspector: 'Ana Paula Costa (Demo)',
        pdfUrl: '',
        assets: { updated: 4, created: 0, pending: 0 },
        summary: 'Todas as medições de climatização, energia e rack dentro do padrão operacional.',
        actions: []
      },
      {
        id: 'DEMO-INSP-1004',
        stationCode: 'POP-SP02',
        station: 'POP Zona Leste Industrial',
        date: dSp02,
        due: addDaysIso(dSp02, 45),
        period: 45,
        criticality: 'Alta',
        score: 84,
        nc: 3,
        status: 'Concluída',
        owner: 'tecnico.demo@infratools.example',
        inspector: 'Carlos Mendes (Demo)',
        pdfUrl: '',
        assets: { updated: 6, created: 0, pending: 1 },
        summary: 'Split principal com temperatura de retorno em 29,4 °C; recomendada recarga de gás.',
        actions: [
          { item: 'Climatização · Split 24k BTU acima de 28 °C', priority: 'Alta', status: 'Em andamento' },
          { item: 'Segurança · Sensor de porta sem fechamento magnético', priority: 'Média', status: 'Aberta' }
        ]
      },
      {
        id: 'DEMO-INSP-1003',
        stationCode: 'POP-PR01',
        station: 'POP Sul Distribuição',
        date: dPr01,
        due: addDaysIso(dPr01, 45),
        period: 45,
        criticality: 'Crítica',
        score: 79,
        nc: 4,
        status: 'Concluída',
        owner: 'ana.campo@infratools.example',
        inspector: 'Ana Paula Costa (Demo)',
        pdfUrl: '',
        assets: { updated: 5, created: 0, pending: 0 },
        summary: 'Banco de baterias VRLA com mais de 48 meses e autonomia abaixo de 3h; programar troca.',
        actions: [{ item: 'Energia · Substituir banco VRLA 150Ah', priority: 'Crítica', status: 'Aberta' }]
      },
      {
        id: 'DEMO-INSP-1002',
        stationCode: 'POP-RJ01',
        station: 'POP Baixada Norte',
        date: dRj01,
        due: addDaysIso(dRj01, 45),
        period: 45,
        criticality: 'Alta',
        score: 88,
        nc: 2,
        status: 'Concluída',
        owner: 'tecnico.demo@infratools.example',
        inspector: 'Carlos Mendes (Demo)',
        pdfUrl: '',
        assets: { updated: 4, created: 0, pending: 0 },
        summary: 'Retificadora operando com 1 módulo em alarme de ventilação; limpeza agendada.',
        actions: [{ item: 'Energia · Alarme de cooler no módulo UR-03', priority: 'Alta', status: 'Aberta' }]
      },
      {
        id: 'DEMO-INSP-1001',
        stationCode: 'POP-SP01',
        station: 'POP Centro Metropolitano',
        date: dSp01Prev,
        due: addDaysIso(dSp01Prev, 45),
        period: 45,
        criticality: 'Crítica',
        score: 83,
        nc: 3,
        status: 'Concluída',
        owner: 'tecnico.demo@infratools.example',
        inspector: 'Carlos Mendes (Demo)',
        pdfUrl: '',
        assets: { updated: 6, created: 0, pending: 0 },
        summary: 'Vistoria anterior usada como linha de base para evolução de NCs.',
        actions: []
      }
    ];

    const assets = [
      { id: 'AT-001', stationCode: 'POP-SP01', station: 'POP Centro Metropolitano', category: 'OLT', equipment: 'OLT GPON/XGS-PON', maker: 'Huawei', model: 'MA5800-X17', serial: 'HW5800SP0101', assetTag: 'PAT-1001', status: 'Operacional', lastInspection: brDate(dSp01), inspectionId: 'DEMO-INSP-1006', note: '16 placas GPON ativas' },
      { id: 'AT-002', stationCode: 'POP-SP01', station: 'POP Centro Metropolitano', category: 'Roteador', equipment: 'Roteador Borda BNG', maker: 'Huawei', model: 'NE8000 M8', serial: 'NE8KSP0102', assetTag: 'PAT-1002', status: 'Operacional', lastInspection: brDate(dSp01), inspectionId: 'DEMO-INSP-1006', note: 'Uplink 100G redundante' },
      { id: 'AT-003', stationCode: 'POP-SP01', station: 'POP Centro Metropolitano', category: 'Switch', equipment: 'Switch Agregação L3', maker: 'Datacom', model: 'DM4370 4GT+4XS', serial: 'DM4370SP0103', assetTag: 'PAT-1003', status: 'Operacional', lastInspection: brDate(dSp01), inspectionId: 'DEMO-INSP-1006', note: '' },
      { id: 'AT-004', stationCode: 'POP-SP01', station: 'POP Centro Metropolitano', category: 'Transmissão', equipment: 'DIO 144 FO', maker: 'Furukawa', model: 'DIO-B48 Modular', serial: '', assetTag: '', status: 'Operacional', lastInspection: brDate(dSp01), inspectionId: 'DEMO-INSP-1006', note: 'Exemplo sem série/patrimônio (Qualidade Cadastral)' },
      { id: 'AT-005', stationCode: 'POP-SP02', station: 'POP Zona Leste Industrial', category: 'OLT', equipment: 'OLT GPON', maker: 'ZTE', model: 'C600', serial: 'ZTEC600SP0201', assetTag: 'PAT-2001', status: 'Operacional', lastInspection: brDate(dSp02), inspectionId: 'DEMO-INSP-1004', note: '' },
      { id: 'AT-006', stationCode: 'POP-SP02', station: 'POP Zona Leste Industrial', category: 'Roteador', equipment: 'Roteador Agregação', maker: 'MikroTik', model: 'CCR2216-1G-12XS-2XQ', serial: 'MK2216SP0202', assetTag: 'PAT-2002', status: 'Atenção', lastInspection: brDate(dSp02), inspectionId: 'DEMO-INSP-1004', note: 'Temperatura interna elevada (verificar split)' },
      { id: 'AT-007', stationCode: 'POP-SP02', station: 'POP Zona Leste Industrial', category: 'Nobreak', equipment: 'Nobreak Senoidal 3kVA', maker: 'NHS', model: 'Premium Online 3000', serial: 'NHS3000SP0203', assetTag: 'PAT-2003', status: 'Operacional', lastInspection: brDate(dSp02), inspectionId: 'DEMO-INSP-1004', note: '' },
      { id: 'AT-008', stationCode: 'POP-RJ01', station: 'POP Baixada Norte', category: 'OLT', equipment: 'OLT GPON', maker: 'Huawei', model: 'MA5800-X7', serial: 'HW5800RJ0101', assetTag: 'PAT-3001', status: 'Operacional', lastInspection: brDate(dRj01), inspectionId: 'DEMO-INSP-1002', note: '' },
      { id: 'AT-009', stationCode: 'POP-RJ01', station: 'POP Baixada Norte', category: 'Switch', equipment: 'Switch Core', maker: 'Cisco', model: 'NCS-540', serial: 'CS540RJ0102', assetTag: 'PAT-3002', status: 'Atenção', lastInspection: brDate(dRj01), inspectionId: 'DEMO-INSP-1002', note: 'Fonte DC-B em revisão' },
      { id: 'AT-010', stationCode: 'POP-MG01', station: 'POP Vale Tecnológico', category: 'OLT', equipment: 'OLT GPON', maker: 'FiberHome', model: 'AN6000-7', serial: 'FH6000MG0101', assetTag: 'PAT-4001', status: 'Operacional', lastInspection: brDate(dMg01), inspectionId: 'DEMO-INSP-1005', note: '' },
      { id: 'AT-011', stationCode: 'POP-MG01', station: 'POP Vale Tecnológico', category: 'Roteador', equipment: 'Roteador Metro', maker: 'Huawei', model: 'NE40E-X3A', serial: 'NE40MG0102', assetTag: 'PAT-4002', status: 'Operacional', lastInspection: brDate(dMg01), inspectionId: 'DEMO-INSP-1005', note: '' },
      { id: 'AT-012', stationCode: 'POP-PR01', station: 'POP Sul Distribuição', category: 'OLT', equipment: 'OLT XGS-PON', maker: 'Nokia', model: 'ISAM FX-8', serial: 'NKFX8PR0101', assetTag: 'PAT-5001', status: 'Operacional', lastInspection: brDate(dPr01), inspectionId: 'DEMO-INSP-1003', note: '' },
      { id: 'AT-013', stationCode: 'POP-PR01', station: 'POP Sul Distribuição', category: 'Gerador', equipment: 'GMG 40 kVA Automático', maker: 'Stemac', model: 'MWM-40KVA', serial: 'STM40PR0102', assetTag: 'PAT-5002', status: 'Crítico', lastInspection: brDate(dPr01), inspectionId: 'DEMO-INSP-1003', note: 'Falha no pré-aquecimento; manutenção corretiva aberta' },
      { id: 'AT-014', stationCode: 'POP-SC01', station: 'POP Litoral Hub', category: 'Switch', equipment: 'Switch Distribuição', maker: 'Datacom', model: 'DM4360 4GT+4XS', serial: 'DUP-SN-9001', assetTag: 'PAT-6001', status: 'Sem status', lastInspection: brDate(isoDaysFromNow(-120)), inspectionId: '', note: 'Aguardando primeira vistoria completa' },
      { id: 'AT-015', stationCode: 'POP-BA01', station: 'POP Nordeste Core', category: 'OLT', equipment: 'OLT GPON', maker: 'Huawei', model: 'MA5800-X15', serial: 'DUP-SN-9001', assetTag: 'PAT-7001', status: 'Operacional', lastInspection: brDate(dBa01), inspectionId: 'DEMO-INSP-1007', note: 'Exemplo de série duplicada p/ Radar de Governança' },
      { id: 'AT-016', stationCode: 'POP-BA01', station: 'POP Nordeste Core', category: 'Segurança', equipment: 'Controladora CFTV + Acesso', maker: 'Intelbras', model: 'NVD 3316-P', serial: '', assetTag: '', status: 'Operacional', lastInspection: brDate(dBa01), inspectionId: 'DEMO-INSP-1007', note: 'Identificar etiqueta na próxima visita' }
    ];

    const batteries = [
      { id: 'BAT-01', stationCode: 'POP-SP01', station: 'POP Centro Metropolitano', name: 'Banco LiFePO4 48V #1', tech: 'Lítio LiFePO4', maker: 'Huawei', model: 'ESM-48150B1', qty: '4', assetTag: 'PAT-B101', year: '2024', installed: '15/03/2024', ageMonths: '24', autonomy: '8.5', voltage: '48', capacity: '600', nextTest: brDate(isoDaysFromNow(40)), status: 'Operacional', lastInspection: brDate(dSp01), note: 'BMS saudável, 0 alarmes' },
      { id: 'BAT-02', stationCode: 'POP-SP02', station: 'POP Zona Leste Industrial', name: 'Banco VRLA 48V Principal', tech: 'VRLA AGM', maker: 'Moura', model: '12MN150', qty: '4', assetTag: 'PAT-B201', year: '2023', installed: '10/06/2023', ageMonths: '34', autonomy: '4.5', voltage: '48', capacity: '150', nextTest: brDate(isoDaysFromNow(12)), status: 'Atenção', lastInspection: brDate(dSp02), note: 'Aproximando de 36 meses' },
      { id: 'BAT-03', stationCode: 'POP-PR01', station: 'POP Sul Distribuição', name: 'Banco VRLA 48V #1', tech: 'VRLA Estacionária', maker: 'Unipower', model: 'UP12150', qty: '4', assetTag: 'PAT-B501', year: '2020', installed: '20/05/2020', ageMonths: '54', autonomy: '2.4', voltage: '48', capacity: '150', nextTest: brDate(isoDaysFromNow(-18)), status: 'Crítico', lastInspection: brDate(dPr01), note: 'Substituição recomendada — autonomia abaixo de 3h' },
      { id: 'BAT-04', stationCode: 'POP-MG01', station: 'POP Vale Tecnológico', name: 'Banco LiFePO4 48V', tech: 'Lítio LiFePO4', maker: 'ZTE', model: 'ZXDC-48100', qty: '3', assetTag: 'PAT-B401', year: '2024', installed: '12/08/2024', ageMonths: '19', autonomy: '7.0', voltage: '48', capacity: '300', nextTest: brDate(isoDaysFromNow(65)), status: 'Operacional', lastInspection: brDate(dMg01), note: '' },
      { id: 'BAT-05', stationCode: 'POP-BA01', station: 'POP Nordeste Core', name: 'Banco LiFePO4 48V', tech: 'Lítio LiFePO4', maker: 'Pylontech', model: 'US5000', qty: '4', assetTag: 'PAT-B701', year: '2025', installed: '10/01/2025', ageMonths: '14', autonomy: '9.0', voltage: '48', capacity: '400', nextTest: brDate(isoDaysFromNow(80)), status: 'Operacional', lastInspection: brDate(dBa01), note: '' }
    ];

    const rectifiers = [
      { id: 'RET-01', stationCode: 'POP-SP01', station: 'POP Centro Metropolitano', maker: 'Huawei', model: 'ETP48200-C5B1', modules: '4', currentA: '145', voltageV: '53.5', ur01: 'OK', ur02: 'OK', ur03: 'OK', ur04: 'OK', lastCheck: brDate(dSp01), nextCheck: brDate(addDaysIso(dSp01, 45)), status: 'Operacional', serial: 'RET-HW-SP01', assetTag: 'PAT-R101', note: 'Redundância N+1 validada' },
      { id: 'RET-02', stationCode: 'POP-RJ01', station: 'POP Baixada Norte', maker: 'Delta', model: 'DPR 2900B', modules: '3', currentA: '88', voltageV: '53.4', ur01: 'OK', ur02: 'OK', ur03: 'Alarme Fan', ur04: 'Vazio', lastCheck: brDate(dRj01), nextCheck: brDate(addDaysIso(dRj01, 45)), status: 'Atenção', serial: 'RET-DL-RJ01', assetTag: 'PAT-R301', note: 'Módulo UR-03 com alarme de ventilador' },
      { id: 'RET-03', stationCode: 'POP-PR01', station: 'POP Sul Distribuição', maker: 'Eltek', model: 'Flatpack2 48/3000', modules: '4', currentA: '112', voltageV: '53.6', ur01: 'OK', ur02: 'OK', ur03: 'OK', ur04: 'OK', lastCheck: brDate(dPr01), nextCheck: brDate(addDaysIso(dPr01, 45)), status: 'Operacional', serial: 'RET-EL-PR01', assetTag: 'PAT-R501', note: '' },
      { id: 'RET-04', stationCode: 'POP-BA01', station: 'POP Nordeste Core', maker: 'Huawei', model: 'ETP48150-B1', modules: '3', currentA: '94', voltageV: '53.5', ur01: 'OK', ur02: 'OK', ur03: 'OK', ur04: 'Vazio', lastCheck: brDate(dBa01), nextCheck: brDate(addDaysIso(dBa01, 45)), status: 'Operacional', serial: 'RET-HW-BA01', assetTag: 'PAT-R701', note: '' }
    ];

    const climate = [
      { id: 'CLM-01', stationCode: 'POP-SP01', station: 'POP Centro Metropolitano', maker: 'Daikin', model: 'Split Inverter 30k', btus: '30000', type: 'Hi-Wall Inverter', serial: 'DK30SP01A', assetTag: 'PAT-C101', gas: 'R-410A', gasCharge: '1650', installed: '10/04/2023', currentA: '9.2', tempC: '20.8', nextMaint: brDate(isoDaysFromNow(32)), status: 'Operacional', lastInspection: brDate(dSp01), note: 'Alternância automática ativa' },
      { id: 'CLM-02', stationCode: 'POP-SP02', station: 'POP Zona Leste Industrial', maker: 'Gree', model: 'G-Top 24000', btus: '24000', type: 'Hi-Wall Inverter', serial: 'GR24SP02A', assetTag: 'PAT-C201', gas: 'R-32', gasCharge: '1150', installed: '18/09/2022', currentA: '11.4', tempC: '29.4', nextMaint: brDate(isoDaysFromNow(-10)), status: 'Crítico', lastInspection: brDate(dSp02), note: 'Temperatura de retorno acima de 28 °C — recarga urgente' },
      { id: 'CLM-03', stationCode: 'POP-MG01', station: 'POP Vale Tecnológico', maker: 'LG', model: 'Dual Inverter 18k', btus: '18000', type: 'Hi-Wall Inverter', serial: 'LG18MG01A', assetTag: 'PAT-C401', gas: 'R-410A', gasCharge: '980', installed: '05/02/2024', currentA: '6.1', tempC: '21.5', nextMaint: brDate(isoDaysFromNow(55)), status: 'Operacional', lastInspection: brDate(dMg01), note: '' },
      { id: 'CLM-04', stationCode: 'POP-PR01', station: 'POP Sul Distribuição', maker: 'Carrier', model: 'XPower 24k', btus: '24000', type: 'Piso Teto', serial: 'CR24PR01A', assetTag: 'PAT-C501', gas: 'R-410A', gasCharge: '1400', installed: '12/11/2021', currentA: '8.7', tempC: '23.1', nextMaint: brDate(isoDaysFromNow(15)), status: 'Operacional', lastInspection: brDate(dPr01), note: '' },
      { id: 'CLM-05', stationCode: 'POP-BA01', station: 'POP Nordeste Core', maker: 'Daikin', model: 'Split Inverter 24k', btus: '24000', type: 'Hi-Wall Inverter', serial: 'DK24BA01A', assetTag: 'PAT-C701', gas: 'R-32', gasCharge: '1200', installed: '22/07/2024', currentA: '7.5', tempC: '22.0', nextMaint: brDate(isoDaysFromNow(28)), status: 'Atenção', lastInspection: brDate(dBa01), note: 'Limpeza de filtro programada' }
    ];

    const recentEvents = [
      { at: brDate(dBa01) + ' 15:40', inspectionId: 'DEMO-INSP-1007', stationCode: 'POP-BA01', tab: 'Climatização', assetId: 'CLM-05', action: 'ATUALIZADO', detail: 'Leitura de temperatura 22,0 °C e corrente 7,5 A consolidada' },
      { at: brDate(dSp01) + ' 11:15', inspectionId: 'DEMO-INSP-1006', stationCode: 'POP-SP01', tab: 'Ativos', assetId: 'AT-001', action: 'CONFERIDO', detail: 'OLT MA5800-X17 confirmada na etiqueta' },
      { at: brDate(dSp01) + ' 11:15', inspectionId: 'DEMO-INSP-1006', stationCode: 'POP-SP01', tab: 'Retificadores', assetId: 'RET-01', action: 'PENDENCIA', detail: 'Divergência de patrimônio informada em campo para conferência da Gestão' },
      { at: brDate(dSp02) + ' 16:02', inspectionId: 'DEMO-INSP-1004', stationCode: 'POP-SP02', tab: 'Climatização', assetId: 'CLM-02', action: 'ALERTA', detail: 'Temperatura de retorno em 29,4 °C — status alterado para Crítico' }
    ];

    const users = [
      { email: 'gestor.demo@infratools.example', role: 'GESTAO', active: true, token: 'DEMO-GESTAO-2026', managed: true },
      { email: 'tecnico.demo@infratools.example', role: 'OPERACAO', active: true, token: 'DEMO-TECNICO-2026', managed: false },
      { email: 'ana.campo@infratools.example', role: 'OPERACAO', active: true, token: 'DEMO-ANA-2026', managed: false }
    ];

    const fleetState = {
      version: 4,
      settings: { weeklyDay: 1 },
      vehicles: [
        { id: 'v1', plate: 'ABC-1D23', model: 'Fiat Fiorino Endurance 1.4', year: 2023, km: 48200, status: 'Em uso', sector: 'Manutenção POPs', fuel: 'Flex', crlvExpiry: isoDaysFromNow(140) },
        { id: 'v2', plate: 'DEF-4G56', model: 'Fiat Strada Freedom Cab. Dupla', year: 2024, km: 22950, status: 'Em uso', sector: 'Construção FTTx', fuel: 'Flex', crlvExpiry: isoDaysFromNow(210) },
        { id: 'v3', plate: 'GHI-7J89', model: 'Toyota Hilux 4x4 Diesel', year: 2022, km: 79400, status: 'Em manutenção', sector: 'Backbone Rural', fuel: 'Diesel', crlvExpiry: isoDaysFromNow(95) },
        { id: 'v4', plate: 'JKL-0M12', model: 'VW Saveiro Robust', year: 2023, km: 35610, status: 'Disponível', sector: 'Infraestrutura', fuel: 'Flex', crlvExpiry: isoDaysFromNow(165) }
      ],
      drivers: [
        { id: 'd1', name: 'Carlos Mendes (Demo)', cpf: '000.111.222-33', cnh: '01234567890', category: 'B', expiry: isoDaysFromNow(310), phone: '(11) 99999-0101', active: true },
        { id: 'd2', name: 'Ana Paula Costa (Demo)', cpf: '000.222.333-44', cnh: '09876543210', category: 'AB', expiry: isoDaysFromNow(18), phone: '(11) 99999-0202', active: true },
        { id: 'd3', name: 'Rafael Oliveira (Demo)', cpf: '000.333.444-55', cnh: '05556667778', category: 'D', expiry: isoDaysFromNow(420), phone: '(11) 99999-0303', active: true }
      ],
      inspections: [
        {
          id: 'fi1', vehicleId: 'v1', plate: 'ABC-1D23', driverId: 'd1', driverName: 'Carlos Mendes (Demo)',
          type: 'Semanal', date: isoDaysFromNow(-3), km: 48200, fuel: 75,
          answers: [
            { section: 'Pneus e rodas', item: 'Pneus dianteiros', status: 'Conforme', note: '' },
            { section: 'Segurança e mecânica', item: 'Freios', status: 'Conforme', note: '' },
            { section: 'Equipamentos e documentos', item: 'Fixação de escadas e carga', status: 'Conforme', note: '' }
          ],
          notes: 'Veículo pronto para rotas de inspeção preventiva.', createdAt: new Date(Date.now() - 3 * 86400000).toISOString()
        },
        {
          id: 'fi2', vehicleId: 'v3', plate: 'GHI-7J89', driverId: 'd3', driverName: 'Rafael Oliveira (Demo)',
          type: 'Semanal', date: isoDaysFromNow(-9), km: 79400, fuel: 50,
          answers: [
            { section: 'Pneus e rodas', item: 'Pneus traseiros', status: 'Não conforme', note: 'Desgaste irregular — encaminhado para alinhamento e troca' },
            { section: 'Iluminação', item: 'Faróis', status: 'Conforme', note: '' }
          ],
          notes: 'Encaminhada à oficina para revisão de 80.000 km.', createdAt: new Date(Date.now() - 9 * 86400000).toISOString()
        }
      ],
      issues: [
        { id: 'iss1', vehicleId: 'v3', plate: 'GHI-7J89', date: isoDaysFromNow(-9), title: 'Troca de pneus traseiros + revisão 80k km', severity: 'Alta', status: 'Em manutenção', note: 'Previsão de liberação em 48h.' },
        { id: 'iss2', vehicleId: 'v2', plate: 'DEF-4G56', date: isoDaysFromNow(-4), title: 'Lâmpada de freio direita queimada', severity: 'Média', status: 'Aberta', note: 'Reposição em estoque.' }
      ],
      handovers: [
        { id: 'ho1', vehicleId: 'v1', plate: 'ABC-1D23', driverId: 'd1', driverName: 'Carlos Mendes (Demo)', type: 'Entrega', date: isoDaysFromNow(-14), km: 47120, notes: 'Entrega com kit de escada isolada e cones.' }
      ],
      audit: [
        { at: new Date(Date.now() - 3 * 86400000).toISOString(), actor: 'gestor.demo@infratools.example', summary: 'Carga inicial do ambiente demonstrativo' }
      ]
    };

    return {
      stations,
      inspections,
      assets,
      batteries,
      rectifiers,
      climate,
      recentEvents,
      users,
      fleetRevision: 1,
      fleetState
    };
  }

  function loadState() {
    try {
      const raw = global.localStorage?.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    const seed = createSeedState();
    saveState(seed);
    return seed;
  }

  function saveState(st) {
    try {
      global.localStorage?.setItem(STORAGE_KEY, JSON.stringify(st));
    } catch (_) {}
  }

  function isSwapStation(station) {
    return Boolean(station?.swap || /\bSWAP\b/i.test(String(station?.name || '') + ' ' + String(station?.code || '')));
  }

  function findUser(st, token) {
    const clean = String(token || '').trim();
    const u = st.users.find(item => item.token === clean && item.active);
    return u ? { email: u.email, role: u.role } : null;
  }

  function buildDashboardSummary(st, user) {
    const visible = user.role === 'GESTAO'
      ? st.inspections
      : st.inspections.filter(i => i.owner === user.email);
    const latestMap = new Map();
    for (const item of st.inspections) {
      if (!latestMap.has(item.stationCode) || item.date > latestMap.get(item.stationCode).date) {
        latestMap.set(item.stationCode, {
          stationCode: item.stationCode,
          station: item.station,
          date: item.date,
          due: item.due,
          period: item.period,
          criticality: item.criticality,
          score: item.score,
          nc: item.nc
        });
      }
    }
    return {
      summary: {
        total: visible.length,
        nc: visible.reduce((sum, i) => sum + (Number(i.nc) || 0), 0),
        latest: [...latestMap.values()]
      },
      items: visible,
      nextCursor: null
    };
  }

  function handlePortalAction(payload) {
    const st = loadState();
    const user = findUser(st, payload.token);
    if (!user) return { ok: false, code: 'AUTH', error: 'Chave inválida no modo demo. Use os botões de acesso rápido (Gestor ou Técnico).' };

    const action = String(payload.action || '');
    const capabilities = {
      jobs: false,
      photos: false,
      summary: true,
      assetsSync: true,
      assetIssues: true,
      accessAdmin: true,
      assetsDashboard: true,
      stationInventory: true,
      weeklyEmail: true
    };

    if (action === 'session') {
      return {
        ok: true,
        user,
        capabilities,
        stations: payload.includeStations ? st.stations : undefined
      };
    }

    if (action === 'stations') {
      return { ok: true, stations: st.stations };
    }

    if (action === 'dashboard' || action === 'list') {
      return { ok: true, ...buildDashboardSummary(st, user) };
    }

    if (action === 'assetsDashboard') {
      if (user.role !== 'GESTAO') return { ok: false, error: 'Dashboard de ativos disponível para o perfil Gestão.' };
      return {
        ok: true,
        assets: st.assets,
        batteries: st.batteries,
        rectifiers: st.rectifiers,
        climate: st.climate,
        recentEvents: st.recentEvents,
        refreshedAt: new Date().toISOString()
      };
    }

    if (action === 'stationInventory') {
      const code = String(payload.stationCode || '').trim();
      const station = st.stations.find(s => s.code === code && !s.inactive && !s.duplicate && !isSwapStation(s));
      if (!station) return { ok: false, error: 'Selecione um POP elegível (POPs SWAP ficam fora do escopo).' };
      const equipment = st.assets
        .filter(a => a.stationCode === code && a.status !== 'Inativo')
        .map(a => ({
          centralId: a.id, tipo: a.equipment || a.category, fabricante: a.maker,
          modelo: a.model, serie: a.serial, patrimonio: a.assetTag, estado: a.status, observacao: a.note
        }));
      const climatizadores = st.climate
        .filter(c => c.stationCode === code)
        .map(c => ({
          centralId: c.id, marca: c.maker, modelo: c.model, capacidade: c.btus,
          tipo: c.type, serie: c.serial, gas: c.gas, cargaGas: c.gasCharge, instalacao: c.installed
        }));
      const retificadoras = st.rectifiers
        .filter(r => r.stationCode === code)
        .map(r => ({
          centralId: r.id, fabricante: r.maker, modelo: r.model, urInstaladas: r.modules,
          capacidadeCC: r.currentA, tensao: r.voltageV, serie: r.serial, patrimonio: r.assetTag, observacao: r.note
        }));
      const bancos = st.batteries
        .filter(b => b.stationCode === code)
        .map(b => ({
          centralId: b.id, identificacao: b.name || b.model, tecnologia: b.tech, fabricante: b.maker,
          modelo: b.model, quantidade: Number(b.qty) || 0, autonomiaHoras: b.autonomy,
          tensao: b.voltage, capacidade: b.capacity, patrimonio: b.assetTag, observacao: b.note
        }));
      return { ok: true, stationCode: code, stationName: station.name, equipment, climatizadores, retificadoras, bancos };
    }

    if (action === 'stationTransceivers') {
      const code = String(payload.stationCode || '').trim();
      return {
        ok: true,
        transceivers: [
          { centralId: 'TRX-' + code + '-1', tipo: 'SFP+ 10G LR', fabricante: 'Huawei', modelo: 'OSX010000', serie: 'TRX' + code.replace(/\W/g, '') + '01', porta: 'XGigabit 0/0/1', estado: 'Operacional' }
        ]
      };
    }

    if (action === 'submit') {
      const rec = payload.record || {};
      const station = st.stations.find(s => s.code === String(rec.codigoPop || '').trim());
      if (!station) return { ok: false, error: 'POP não encontrado no cadastro demonstrativo.' };
      if (isSwapStation(station)) return { ok: false, error: 'POPs do tipo SWAP estão fora do escopo de inspeções preventivas.' };
      if (station.inactive) return { ok: false, error: 'Este POP foi retirado da programação de inspeções.' };

      const dateIso = String(rec.data || isoDaysFromNow(0)).slice(0, 10);
      const answers = Object.values(rec.checklist || {});
      const ncCount = answers.filter(a => a?.status === 'NC').length;
      const cCount = answers.filter(a => a?.status === 'C').length;
      const denom = cCount + ncCount;
      const score = denom > 0 ? Math.round((cCount / denom) * 100) : 100;
      const newId = rec.id || ('DEMO-INSP-' + Date.now().toString().slice(-5));
      const existingIdx = st.inspections.findIndex(i => i.id === newId);
      const entry = {
        id: newId,
        stationCode: station.code,
        station: station.name,
        date: dateIso,
        due: addDaysIso(dateIso, station.days),
        period: station.days,
        criticality: station.criticality,
        score,
        nc: ncCount,
        status: 'Concluída',
        owner: user.email,
        inspector: rec.tecnico || user.email,
        pdfUrl: '',
        assets: { updated: (rec.inventory || []).length, created: 0, pending: 0 },
        summary: rec.sintese || 'Inspeção registrada no modo demonstrativo.',
        actions: rec.actions || []
      };
      if (existingIdx >= 0) st.inspections[existingIdx] = entry;
      else st.inspections.unshift(entry);
      st.recentEvents.unshift({
        at: brDate(dateIso) + ' ' + new Date().toTimeString().slice(0, 5),
        inspectionId: newId,
        stationCode: station.code,
        tab: 'Inspeções',
        assetId: '-',
        action: 'CONSOLIDADO',
        detail: `Vistoria demo enviada (${score}% conformidade, ${ncCount} NC)`
      });
      saveState(st);
      return {
        ok: true,
        id: newId,
        revision: (Number(rec.syncRevision) || 0) + 1,
        scheduleDueDate: entry.due,
        schedulePeriod: station.days,
        assets: entry.assets
      };
    }

    if (action === 'users') {
      if (user.role !== 'GESTAO') return { ok: false, error: 'Apenas Gestão pode consultar acessos.' };
      return {
        ok: true,
        users: st.users.map(u => ({ email: u.email, role: u.role, active: u.active, managed: u.managed }))
      };
    }

    if (action === 'manageOperator') {
      if (user.role !== 'GESTAO') return { ok: false, error: 'Apenas Gestão pode administrar operadores.' };
      const email = String(payload.email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) return { ok: false, error: 'Informe um e-mail válido.' };
      const op = String(payload.operation || 'issue');
      let target = st.users.find(u => u.email === email);
      if (target?.managed) return { ok: false, error: 'Contas gerenciais não podem ser alteradas nesta tela.' };
      if (op === 'deactivate') {
        if (!target) return { ok: false, error: 'Operador não encontrado.' };
        target.active = false;
        saveState(st);
        return { ok: true, user: { email: target.email, role: target.role, active: false } };
      }
      const token = 'DEMO-OP-' + Math.random().toString(36).slice(2, 8).toUpperCase();
      if (target) {
        target.active = true;
        target.token = token;
      } else {
        target = { email, role: 'OPERACAO', active: true, token, managed: false };
        st.users.push(target);
      }
      saveState(st);
      return { ok: true, token, user: { email: target.email, role: target.role, active: true } };
    }

    if (action === 'sendWeeklySummary') {
      if (user.role !== 'GESTAO') return { ok: false, error: 'Apenas Gestão pode enviar o resumo semanal.' };
      return {
        ok: true,
        sent: 1,
        recipients: [user.email],
        message: 'Simulação concluída: no ambiente real, o Apps Script envia este relatório HTML por e-mail para todos os gestores ativos.'
      };
    }

    if (action === 'assetIssues' || action === 'inspectionAssets') {
      const insp = st.inspections.find(i => i.id === payload.inspectionId);
      const demoIssues = insp?.assets?.pending > 0 ? [
        { tab: 'Retificadores', detail: 'Patrimônio informado em campo diverge do cadastro central na estação ' + insp.station + ' — conferir etiqueta.' }
      ] : [];
      return {
        ok: true,
        issues: demoIssues,
        items: st.assets.filter(a => !payload.stationCode || a.stationCode === payload.stationCode)
      };
    }

    if (action === 'pdf' || action === 'regeneratePdf') {
      return { ok: false, error: 'No modo Demo, use "Baixar resumo PDF" no Dashboard ou "Gerar PDF" dentro da vistoria para testar a geração 100% no navegador.' };
    }

    return { ok: true };
  }

  function handleFleetAction(payload) {
    const st = loadState();
    const user = findUser(st, payload.token);
    if (!user || !['GESTAO', 'OPERACAO'].includes(user.role)) {
      return { ok: false, code: 'AUTH', error: 'Autenticação obrigatória para acessar a Frota.' };
    }
    const action = String(payload.action || '');
    if (action === 'session') return { ok: true, user };
    if (action === 'fleetLoad') {
      return { ok: true, version: st.fleetRevision, state: st.fleetState };
    }
    if (action === 'fleetSave') {
      st.fleetRevision += 1;
      const incoming = payload.state || {};
      const audit = [
        { at: new Date().toISOString(), actor: user.email, summary: 'Atualização salva no ambiente demonstrativo' },
        ...(st.fleetState.audit || []).slice(0, 29)
      ];
      st.fleetState = { ...st.fleetState, ...incoming, audit };
      saveState(st);
      return { ok: true, version: st.fleetRevision, audit };
    }
    return { ok: true };
  }

  function handleDemoRpc(url, payload) {
    if (url === FLEET_ENDPOINT) return handleFleetAction(payload);
    if (url === PORTAL_ENDPOINT) return handlePortalAction(payload);
    return null;
  }

  
  function handleOzmapDemo(urlStr, init) {
    const u = new URL(urlStr, 'https://demo.local');
    const route = u.pathname.replace(/^.*\/api\/ozmap\/?/, '');
    if (route === 'health') {
      return { ok: true, service: 'infratools-ozmap-demo', configured: true };
    }
    const demoProjects = [
      { id: 'prj-sp', name: 'Metropolitano SP (Demo)' },
      { id: 'prj-bb', name: 'Backbone Regional (Demo)' }
    ];
    const demoNodes = {
      'pop-sp01': { id: 'pop-sp01', kind: 'pop', name: 'POP Centro Metropolitano', project: 'prj-sp', lat: -23.561414, lng: -46.655881, cablesCount: 2, defaultReserve: 20 },
      'box-ceo1': { id: 'box-ceo1', kind: 'box', name: 'CEO-SP-001 (Av. Paulista)', project: 'prj-sp', lat: -23.565820, lng: -46.651210, cablesCount: 3, defaultReserve: 25 },
      'box-cto9': { id: 'box-cto9', kind: 'box', name: 'CTO-SP-009 (Paraíso)', project: 'prj-sp', lat: -23.573950, lng: -46.643100, cablesCount: 1, defaultReserve: 15 }
    };
    const demoCables = [
      {
        id: 'cab-feeder-48', name: 'FEEDER-SP01-48FO', project: 'prj-sp', fiberNumber: 48, lengthMeters: 2150,
        otherEndId: 'box-ceo1', otherEndKind: 'box', otherEndName: 'CEO-SP-001 (Av. Paulista)',
        pts: [[-23.561414,-46.655881],[-23.563600,-46.653500],[-23.565820,-46.651210],[-23.570100,-46.647200],[-23.573950,-46.643100]]
      }
    ];
    if (route === 'projects') return { ok: true, total: demoProjects.length, projects: demoProjects, pops: Object.values(demoNodes).filter(x => x.kind === 'pop') };
    if (route === 'search') {
      const q = String(u.searchParams.get('q') || '').toLowerCase();
      const prj = String(u.searchParams.get('project') || '');
      const kind = String(u.searchParams.get('kind') || 'all');
      const prjName = id => demoProjects.find(p => p.id === id)?.name || '';
      const normQ = q.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); const match = x => (!normQ || x.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(normQ)) && (!prj || x.project === prj);
      const allPops = Object.values(demoNodes).filter(x => x.kind === 'pop' && match(x)).map(x => ({ ...x, projectName: prjName(x.project) }));
      const allBoxes = Object.values(demoNodes).filter(x => x.kind === 'box' && match(x)).map(x => ({ ...x, boxTypeName: /^CEO/i.test(x.name) ? 'CEO' : 'CTO', projectName: prjName(x.project) }));
      const allCeos = allBoxes.filter(x => x.boxTypeName === 'CEO');
      const allCables = demoCables.filter(match).map(x => ({ ...x, kind: 'cable', projectName: prjName(x.project) }));
      return {
        ok: true,
        kind,
        page: 1,
        totals: { pops: allPops.length, ceos: allCeos.length, boxes: allBoxes.length, cables: allCables.length },
        hasMore: { pops: false, ceos: false, boxes: false, cables: false },
        pops: kind === 'all' || kind === 'pop' ? allPops : [],
        ceos: kind === 'all' || kind === 'ceo' ? allCeos : [],
        boxes: kind === 'all' || kind === 'box' ? allBoxes : [],
        cables: kind === 'all' || kind === 'cable' ? allCables : []
      };
    }
    if (route === 'node') {
      const id = u.searchParams.get('id') || 'pop-sp01';
      return { ok: true, node: demoNodes[id] || demoNodes['pop-sp01'], cables: demoCables };
    }
    if (route === 'cable') {
      return { ok: true, cable: { ...demoCables[0], boxA: demoNodes['pop-sp01'], boxB: demoNodes['box-ceo1'] } };
    }
    if (route === 'trace') {
      let body = {};
      try { body = JSON.parse(init?.body || '{}'); } catch (_) {}
      const raw = Math.max(1, Number(body.targetMeters) || 1200);
      const launch = Math.max(0, Number(body.launchCableMeters) || 0);
      const eff = Math.max(0, raw - launch);
      const pts = demoCables[0].pts;
      const ratio = Math.min(1, eff / 2150);
      const segIdx = Math.min(pts.length - 2, Math.floor(ratio * (pts.length - 1)));
      const localR = (ratio * (pts.length - 1)) - segIdx;
      const lat = Number((pts[segIdx][0] + (pts[segIdx + 1][0] - pts[segIdx][0]) * localR).toFixed(6));
      const lng = Number((pts[segIdx][1] + (pts[segIdx + 1][1] - pts[segIdx][1]) * localR).toFixed(6));
      return {
        ok: true, found: eff <= 2150, exceededRoute: eff > 2150, remainingMeters: Math.max(0, Math.round(eff - 2150)),
        effectiveTargetMeters: Math.round(eff), rawTargetMeters: Math.round(raw), launchCableMeters: Math.round(launch),
        totalWalkedMeters: 2150, totalReserveMeters: 45,
        point: { lat, lng, inReserve: false, reserveNote: '' },
        cable: { id: 'cab-feeder-48', name: 'FEEDER-SP01-48FO', fiberNumber: 48, lengthMeters: 2150 },
        prevBox: { id: 'box-ceo1', kind: 'box', name: 'CEO-SP-001 (Av. Paulista)', lat: -23.565820, lng: -46.651210, distanceFromPointMeters: Math.round(Math.min(eff, 620)) },
        nextBox: { id: 'box-cto9', kind: 'box', name: 'CTO-SP-009 (Paraíso)', lat: -23.573950, lng: -46.643100, distanceToPointMeters: Math.max(0, Math.round(2150 - eff)) },
        nearestPole: { id: 'pole-demo-14', name: 'POSTE-SP-014 (Demo)', lat, lng, reserve: 15, distanceFromPointMeters: 12 },
        routePoints: pts,
        boxesAlongRoute: [
          { id: 'pop-sp01', kind: 'pop', name: 'POP Centro Metropolitano', lat: -23.561414, lng: -46.655881, distMeters: 0 },
          { id: 'box-ceo1', kind: 'box', name: 'CEO-SP-001 (Av. Paulista)', lat: -23.565820, lng: -46.651210, distMeters: 920 },
          { id: 'box-cto9', kind: 'box', name: 'CTO-SP-009 (Paraíso)', lat: -23.573950, lng: -46.643100, distMeters: 2150 }
        ],
        junctions: [],
        googleMapsUrl: 'https://www.google.com/maps?q=' + lat + ',' + lng,
        wazeUrl: 'https://waze.com/ul?ll=' + lat + ',' + lng + '&navigate=yes',
        ozmapUrl: ''
      };
    }
    if (route === 'geocode') {
      const q = String(u.searchParams.get('q') || '').trim();
      return {
        ok: true,
        results: [
          { label: (q ? q + ' — ' : '') + 'Av. Paulista, 1578, Bela Vista, São Paulo - SP', lat: -23.561414, lng: -46.655881 },
          { label: 'Rua Vergueiro, 1000, Paraíso, São Paulo - SP', lat: -23.573950, lng: -46.643100 }
        ]
      };
    }
    if (route === 'viability') {
      const lat = Number(u.searchParams.get('lat')) || -23.565820;
      const lng = Number(u.searchParams.get('lng')) || -46.651210;
      const radius = Math.min(2000, Math.max(50, Number(u.searchParams.get('radius')) || 300));
      const boxes = [
        { id: 'cto-sp-012', name: 'CTO-SP-012 (Paulista)', project: 'prj-sp', projectName: 'Metropolitano SP (Demo)', lat: Number((lat + 0.00055).toFixed(6)), lng: Number((lng - 0.00042).toFixed(6)), distanceMeters: 74, freePorts: 6, totalPorts: 16, usedPorts: 10, occupancyPct: 63, implanted: true, certified: true, pon: 'OLT-SP01 0/2/4', poleId: 'P-104' },
        { id: 'cto-sp-014', name: 'CTO-SP-014 (Bela Vista)', project: 'prj-sp', projectName: 'Metropolitano SP (Demo)', lat: Number((lat - 0.00085).toFixed(6)), lng: Number((lng + 0.00062).toFixed(6)), distanceMeters: 118, freePorts: 3, totalPorts: 8, usedPorts: 5, occupancyPct: 63, implanted: true, certified: true, pon: 'OLT-SP01 0/2/4', poleId: 'P-112' },
        { id: 'cto-sp-019', name: 'CTO-SP-019 (Paraíso)', project: 'prj-sp', projectName: 'Metropolitano SP (Demo)', lat: Number((lat + 0.00125).toFixed(6)), lng: Number((lng + 0.00095).toFixed(6)), distanceMeters: 175, freePorts: 1, totalPorts: 8, usedPorts: 7, occupancyPct: 88, implanted: true, certified: false, pon: 'OLT-SP01 0/2/5', poleId: 'P-128' }
      ].filter(b => b.distanceMeters <= radius);
      const refusedBoxes = [
        { id: 'cto-sp-011', name: 'CTO-SP-011 (Lotada)', project: 'prj-sp', projectName: 'Metropolitano SP (Demo)', lat: Number((lat - 0.00035).toFixed(6)), lng: Number((lng - 0.00038).toFixed(6)), distanceMeters: 52, freePorts: 0, totalPorts: 8, usedPorts: 8, occupancyPct: 100, implanted: true, certified: true, reason: 'Sem portas livres (100% ocupada)' }
      ].filter(b => b.distanceMeters <= radius);
      return {
        ok: true,
        viable: boxes.length > 0,
        point: { lat, lng },
        radius,
        summary: {
          viableCount: boxes.length,
          refusedCount: refusedBoxes.length,
          totalFreePorts: boxes.reduce((s, b) => s + b.freePorts, 0),
          nearestDistanceMeters: boxes[0]?.distanceMeters ?? null
        },
        boxes,
        refusedBoxes,
        ozmapUrl: ''
      };
    }
    if (route === 'occupancy') {
      const project = String(u.searchParams.get('project') || 'prj-sp');
      const projectName = demoProjects.find(p => p.id === project)?.name || 'Metropolitano SP (Demo)';
      const boxes = [
        { id: 'cto-sp-011', name: 'CTO-SP-011', boxType: 'CTO 8P', implanted: true, certified: true, totalPorts: 8, usedPorts: 8, freePorts: 0, occupancyPct: 100, status: 'saturated', lat: -23.5654, lng: -46.6515 },
        { id: 'cto-sp-019', name: 'CTO-SP-019', boxType: 'CTO 8P', implanted: true, certified: false, totalPorts: 8, usedPorts: 7, freePorts: 1, occupancyPct: 88, status: 'warning', lat: -23.5671, lng: -46.6502 },
        { id: 'cto-sp-012', name: 'CTO-SP-012', boxType: 'CTO 16P', implanted: true, certified: true, totalPorts: 16, usedPorts: 10, freePorts: 6, occupancyPct: 63, status: 'healthy', lat: -23.5652, lng: -46.6508 },
        { id: 'cto-sp-014', name: 'CTO-SP-014', boxType: 'CTO 8P', implanted: true, certified: true, totalPorts: 8, usedPorts: 5, freePorts: 3, occupancyPct: 63, status: 'healthy', lat: -23.5666, lng: -46.6518 },
        { id: 'cto-sp-025', name: 'CTO-SP-025 (Projeto)', boxType: 'CTO 16P', implanted: false, certified: false, totalPorts: 16, usedPorts: 0, freePorts: 16, occupancyPct: 0, status: 'planned', lat: -23.5702, lng: -46.6470 }
      ];
      return {
        ok: true,
        project,
        projectName,
        summary: {
          totalBoxes: 5,
          totalCtos: 5,
          totalCables: 14,
          cableKm: 18.4,
          totalPorts: 56,
          usedPorts: 30,
          freePorts: 26,
          occupancyPct: 54,
          saturatedCount: 1,
          warningCount: 1,
          notImplantedCount: 1,
          notCertifiedCount: 2
        },
        boxes
      };
    }
    return { ok: false, error: 'Rota OTDR demo não encontrada.' };
  }


  function handleSharepointDemo(urlStr) {
    const u = new URL(urlStr, 'https://demo.local');
    const route = u.pathname.replace(/^.*\/api\/sharepoint\/?/, '');
    if (route === 'health') {
      return { ok: true, service: 'infratools-sharepoint-demo', configured: true, folderPath: 'Infraestrutura/Controle de Estações (Demo)', folderUrl: '' };
    }
    if (route === 'files') {
      return {
        ok: true,
        total: 1,
        folderPath: 'Infraestrutura/Controle de Estações (Demo)',
        files: [
          { id: 'demo-sp01', driveId: 'demo', name: 'Controle_Estacoes_POP_Centro_Demo.xlsx', path: 'POP Centro Metropolitano/Controle_Estacoes_POP_Centro_Demo.xlsx', size: 64512, lastModified: new Date().toISOString() }
        ]
      };
    }
    return { ok: false, error: 'Use o botão Carregar POP Exemplo (Demo) ou envie qualquer planilha .xlsx local para testar o parser real.' };
  }

  function handleNetboxDemo(urlStr, init) {
    const u = new URL(urlStr, 'https://demo.local');
    const route = u.pathname.replace(/^.*\/api\/netbox\/?/, '');
    if (route === 'health') {
      return { ok: true, service: 'infratools-netbox-demo', configured: true, host: 'netbox-demo.local' };
    }
    if (route === 'catalog') {
      return {
        ok: true,
        status: { version: '4.1.6-demo' },
        sites: [
          { id: 101, name: 'POP Centro Metropolitano', slug: 'pop-centro-metropolitano', status: 'active' },
          { id: 102, name: 'POP Zona Sul', slug: 'pop-zona-sul', status: 'active' }
        ],
        roles: [
          { id: 1, name: 'DIO', slug: 'dio' },
          { id: 2, name: 'OLT', slug: 'olt' },
          { id: 3, name: 'Switch', slug: 'switch' },
          { id: 4, name: 'Roteador', slug: 'roteador' },
          { id: 5, name: 'DWDM', slug: 'dwdm' }
        ],
        device_types: [
          { id: 10, model: 'DIO 48FO', manufacturer: 'Genérico' },
          { id: 20, model: 'DM4610 8GPON', manufacturer: 'Datacom' },
          { id: 30, model: 'DM4770 16CX', manufacturer: 'Datacom' },
          { id: 40, model: 'MX-204', manufacturer: 'Juniper' }
        ]
      };
    }
    if (route === 'site-inventory') {
      return {
        ok: true,
        siteId: Number(u.searchParams.get('siteId')) || 101,
        devices: [
          { id: 501, name: 'OLT DM4610-01', model: 'DM4610 8GPON', manufacturer: 'Datacom', role: 'OLT', status: 'active' },
          { id: 502, name: 'NOBREAK-01 (Legado)', model: 'UPS 3kVA', manufacturer: 'Genérico', role: 'Energia', status: 'active' }
        ],
        counts: { devices: 2, interfaces: 24, frontPorts: 48, rearPorts: 48, cables: 6 },
        cables: []
      };
    }
    if (route === 'apply-copy') {
      let body = {};
      try { body = JSON.parse(init?.body || '{}'); } catch (_) {}
      const runId = Math.random().toString(16).slice(2, 10);
      return {
        ok: true,
        runId,
        site: { id: 999, name: 'POP-' + String(body.popName || 'DEMO').toUpperCase() + ' [MIGRACAO ' + runId + ']', url: '' },
        createdDevices: (body.devices || []).map((d, i) => ({ id: 900 + i, name: d.name })),
        skipped: []
      };
    }
    return { ok: false, error: 'Rota NetBox demo não encontrada.' };
  }

  if (typeof global.fetch === 'function') {
    const nativeFetch = global.fetch.bind(global);
    global.fetch = async function demoFetch(resource, init) {
      const url = typeof resource === 'string' ? resource : resource?.url || '';
      if (url.includes('/api/ozmap/')) {
        const result = handleOzmapDemo(url, init);
        return new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
      }
      if (url.includes('/api/sharepoint/')) {
        const result = handleSharepointDemo(url);
        return new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
      }
      if (url.includes('/api/netbox/')) {
        const result = handleNetboxDemo(url, init);
        return new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
      }
      if (url === PORTAL_ENDPOINT || url === FLEET_ENDPOINT) {
        let payload = {};
        try { payload = JSON.parse(init?.body || '{}'); } catch (_) {}
        const result = handleDemoRpc(url, payload);
        return new Response(JSON.stringify(result), {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' }
        });
      }
      return nativeFetch(resource, init);
    };
  }

  try {
    if (typeof localStorage !== 'undefined' && !localStorage.getItem('infratools_otdr_incidents_v1')) {
      localStorage.setItem('infratools_otdr_incidents_v1', JSON.stringify([
        { id: 'INC-DEMO1', date: '18/11/2026', createdAt: '2026-11-18T14:20:00Z', kind: 'Rompimento', cause: 'Caminhão / carga alta', os: 'OS-8421', team: 'Equipe SP-01', note: 'Rompimento aéreo próximo à faixa de ônibus.', cable: 'FEEDER-SP01-48FO', prevBox: 'CEO-SP-001 (Av. Paulista)', nextBox: 'CTO-SP-009 (Paraíso)', distanceMeters: 1240, lat: -23.565910, lng: -46.651180 },
        { id: 'INC-DEMO2', date: '25/11/2026', createdAt: '2026-11-25T09:45:00Z', kind: 'Rompimento', cause: 'Caminhão / carga alta', os: 'OS-8590', team: 'Equipe SP-02', note: 'Reincidência no mesmo vão (recomendar elevação de cabo).', cable: 'FEEDER-SP01-48FO', prevBox: 'CEO-SP-001 (Av. Paulista)', nextBox: 'CTO-SP-009 (Paraíso)', distanceMeters: 1295, lat: -23.566120, lng: -46.650990 },
        { id: 'INC-DEMO3', date: '29/11/2026', createdAt: '2026-11-29T16:10:00Z', kind: 'Atenuação alta', cause: 'Poda / árvore', os: 'OS-8644', team: 'Equipe SP-01', note: 'Microcurvatura na entrada da bandeja (+1.8 dB em 1550 nm).', cable: 'FEEDER-SP01-48FO', prevBox: 'POP Centro Metropolitano', nextBox: 'CEO-SP-001 (Av. Paulista)', distanceMeters: 640, lat: -23.563600, lng: -46.653500 }
      ]));
    }
  } catch (_) {}

  global.INFRATOOLS_DEMO_BACKEND = {
    PORTAL_ENDPOINT,
    FLEET_ENDPOINT,
    handleDemoRpc,
    createSeedState,
    reset() {
      const seed = createSeedState();
      saveState(seed);
      return seed;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
