'use strict';

(() => {
  const app = document.getElementById('app');
  const overview = document.getElementById('portal-overview');
  const fleetPane = document.getElementById('portal-fleet-pane');
  const fleetStatus = document.getElementById('portal-fleet-status');
  const assetsPane = document.getElementById('portal-assets-pane');
  const fttxPane = document.getElementById('portal-fttx-pane');
  const otdrPane = document.getElementById('portal-otdr-pane');
  const viabilityPane = document.getElementById('portal-viability-pane');
  const netboxPane = document.getElementById('portal-netbox-pane');
  const fibraPane = document.getElementById('portal-fibra-pane');
  const navigation = document.querySelector('.portal-tabs');
  const brand = document.querySelector('.portal-brand');
  const signOut = document.getElementById('portal-signout');
  const orderBtn = document.getElementById('portal-order-btn');
  const orderDialog = document.getElementById('portal-order-dialog');
  const cmdBtn = document.getElementById('portal-cmd-btn');
  const cmdDialog = document.getElementById('portal-cmd-dialog');
  const sidebar = document.getElementById('portal-sidebar');
  const sidebarToggle = document.getElementById('portal-sidebar-toggle');
  const drawerBtn = document.getElementById('portal-drawer-btn');
  const sidebarBackdrop = document.getElementById('portal-sidebar-backdrop');
  const activeCrumb = document.getElementById('portal-active-crumb');
  const sidebarUser = document.getElementById('portal-sidebar-user');
  const NAV_ORDER_KEY = 'voanet_nav_order_v1';
  const SIDEBAR_COLLAPSE_KEY = 'voanet_sidebar_collapsed_v1';
  const currentScript = new URL(document.currentScript.src);
  const version = currentScript.searchParams.get('v');
  const fleetUrl = new URL('./frota/', currentScript);
  const modules = {
    inspecoes: ['Inspeções POPs', 'Registre vistorias, consulte relatórios e trate pendências por estação.', 'Campo'],
    ativos: ['Ativos', 'Acompanhe saúde operacional, ranking de POPs críticos, séries e patrimônios.', 'Governança'],
    frota: ['Frota', 'Acompanhe veículos, checklists e movimentações.', 'Operação'],
    fttx: ['Levantamento FTTx', 'Estime materiais e custos de rede e exporte a lista para o almoxarifado.', 'Engenharia'],
    otdr: ['OTDR + OZmap', 'Analise pastas de PDFs ou .SOR, localize rompimentos no OZmap e veja o mapa de calor.', 'Óptica'],
    viabilidade: ['Viabilidade FTTH', 'Consulte CTOs disponíveis, portas livres, drop e ocupação por projeto no OZmap.', 'Óptica'],
    netbox: ['ETL NetBox', 'Leia planilhas de Controle de Estações (SharePoint/OneDrive) e valide no NetBox v6.3.1.', 'Automação ETL'],
    fibra: ['Fibra Import', 'Prepare arquivos KML e KMZ para importação no OZmap.', 'Engenharia']
  };
  const DEFAULT_ORDER = ['inspecoes', 'ativos', 'frota', 'fttx', 'otdr', 'viabilidade', 'netbox', 'fibra'];
  const OPERATOR_MODULES = ['inspecoes', 'frota', 'otdr'];
  const MANAGER_ONLY_MODULES = ['ativos', 'fttx', 'viabilidade', 'netbox', 'fibra'];

  function getSavedNavOrder() {
    try {
      const raw = localStorage.getItem(NAV_ORDER_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed) && parsed.length) {
        const valid = parsed.filter(k => DEFAULT_ORDER.includes(k));
        return [...valid, ...DEFAULT_ORDER.filter(k => !valid.includes(k))];
      }
    } catch (_) {}
    return [...DEFAULT_ORDER];
  }

  function saveNavOrder(order) {
    try { localStorage.setItem(NAV_ORDER_KEY, JSON.stringify(order)); } catch (_) {}
  }

  function applyNavOrder() {
    if (!navigation || typeof navigation.appendChild !== 'function' || typeof navigation.querySelectorAll !== 'function') return;
    const order = getSavedNavOrder();
    const centralLink = typeof navigation.querySelector === 'function' ? navigation.querySelector('a[data-module="central"]') : null;
    const linksByKey = new Map();
    for (const a of navigation.querySelectorAll('a')) {
      const k = a.dataset?.navKey || a.dataset?.module;
      if (k && k !== 'central') linksByKey.set(k, a);
    }
    const ordered = [];
    if (centralLink) ordered.push(centralLink);
    for (const k of order) {
      if (linksByKey.has(k)) ordered.push(linksByKey.get(k));
    }
    for (const [k, el] of linksByKey) {
      if (!order.includes(k)) ordered.push(el);
    }
    for (const el of ordered) navigation.appendChild(el);
  }
  const scrollPositions = {};
  let activeModule;
  let fleetFrame;
  let fibraFrame;

  function moduleFromLocation() {
    const module = new URL(location.href).searchParams.get('modulo');
    if (Object.hasOwn(modules, module)) return module;
    return isGoogleMode() ? 'central' : 'inspecoes';
  }

  function vehicleHash() {
    return location.hash.startsWith('#veiculo=') ? location.hash : '';
  }

  function overviewModule(module) {
    const [title, description, category] = modules[module];
    return `<a class="overview-module" href="./?modulo=${module}" data-module="${module}">
      <span class="overview-module-icon overview-icon-${module}" aria-hidden="true"></span>
      <span><span class="overview-module-head"><strong>${title}</strong>${category ? `<span class="overview-module-cat">${category}</span>` : ''}</span><span class="overview-module-detail">${description}</span></span>
      <span class="overview-module-arrow" aria-hidden="true">→</span>
    </a>`;
  }

  function mountOverview() {
    const manager = googleUser.role === 'GESTAO';
    overview.innerHTML = `<div class="overview-shell">
      <header class="overview-hero">
        <h1 id="overview-title" tabindex="-1">InfraTools · Telecom Ops Suite</h1>
        <p>${manager ? 'Ambiente demonstrativo — acompanhe vistorias, ativos, SLA dos POPs, frota, OTDR universal, viabilidade FTTH e ETL NetBox.' : 'Ambiente demonstrativo — registre vistorias de campo, controle checklists da frota e localize eventos OTDR.'}</p>
        <div class="overview-account"><strong>${manager ? 'Gestão' : 'Operação'}</strong><span>${esc(googleUser.email)}</span></div>
      </header>
      <section id="overview-onboarding" class="overview-section overview-onboarding" aria-label="${manager ? 'Governança e ações rápidas' : 'Guia rápido de início'}"></section>
      <section class="overview-section" aria-labelledby="overview-modules-title">
        <div class="overview-section-heading">
          <h2 id="overview-modules-title">Módulos</h2>
          <button type="button" class="btn tiny" data-open-menu-order>⇄ Organizar menu</button>
        </div>
        <div class="overview-modules">${(() => {
          const allowed = manager ? DEFAULT_ORDER : OPERATOR_MODULES;
          const ordered = getSavedNavOrder().filter(k => allowed.includes(k));
          return ordered.map(overviewModule).join('');
        })()}</div>
      </section>
      <section class="overview-section overview-activity" aria-labelledby="overview-activity-title">
        <div class="overview-section-heading">
          <h2 id="overview-activity-title">Atividade de inspeções</h2>
          <button class="btn tiny" type="button" data-action="googleRefresh" id="overview-update">Atualizar dados</button>
        </div>
        <div id="overview-stats" class="overview-stats"></div>
        ${manager ? '<div id="overview-sla" class="overview-sla"></div>' : ''}
        <div class="overview-recent">
          <div class="overview-section-heading">
            <h3>${manager ? 'Inspeções recebidas' : 'Meus envios'}</h3>
            <a class="overview-history-link" href="./?modulo=inspecoes&visao=historico" data-module="inspecoes" data-inspection-view="historico">Abrir histórico →</a>
          </div>
          <div id="overview-recent-items"></div>
        </div>
      </section>
    </div>`;
  }

  function updateOverview() {
    if (overview.hidden || !googleUser) return;
    const stats = document.getElementById('overview-stats');
    const recent = document.getElementById('overview-recent-items');
    if (!stats || !recent) return;
    const refreshButton = document.getElementById('overview-update');
    refreshButton.disabled = googleCentralBusy;
    const updStamp = googleCentralUpdated ? ` · ${new Date(googleCentralUpdated).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '';
    refreshButton.textContent = googleCentralBusy ? 'Atualizando…' : `↻ Atualizar dados${updStamp}`;
    const manager = googleUser.role === 'GESTAO';
    const localPending = records.filter(record => record.finalizedAt && !['sincronizado','processando'].includes(record.syncState)).length;
    const total = googleSummary?.total ?? (googleCentralUpdated ? googleCentralItems.length : null);
    const nonconformities = googleSummary?.nc ?? (googleCentralUpdated
      ? googleCentralItems.reduce((sum,item) => sum+(Number(item.nc)||0),0) : null);
    const metrics = [
      [manager ? 'Inspeções recebidas' : 'Minhas inspeções enviadas', total],
      manager ? ['Não conformidades', nonconformities] : ['Rascunhos neste aparelho', records.filter(record=>!record.finalizedAt).length],
      ['Envios pendentes neste aparelho', localPending, localPending>0]
    ];
    stats.innerHTML = metrics.map(([label,value,link])=>`<div><strong>${esc(value ?? '—')}</strong><span>${label}</span>
      ${link ? '<a class="overview-history-link" href="./?modulo=inspecoes&visao=envios" data-module="inspecoes" data-inspection-view="envios">Ver envios</a>' : ''}
      </div>`).join('');
    const onboarding = document.getElementById('overview-onboarding');
    if (onboarding) {
      const pendingAssetsTotal = googleCentralItems.reduce((sum, item) => sum + (Number(item.assets?.pending) || 0), 0);
      if (manager) {
        onboarding.innerHTML = `<div class="overview-gov-bar">
          <div>
            <h2>Governança e ações rápidas</h2>
            <p class="small muted">Acesso de Gestão auditado · chaves individuais revogáveis · periodicidade automática (45d Alta/Crítica, 90d Média).</p>
          </div>
          <div class="btnrow">
            <a class="btn tiny primary" href="./?modulo=ativos" data-module="ativos">Abrir Dashboard de Ativos</a>
            <a class="btn tiny" href="./?modulo=otdr" data-module="otdr">OTDR + OZmap</a>
            <a class="btn tiny" href="./?modulo=inspecoes&visao=pendencias" data-module="inspecoes" data-inspection-view="pendencias">Pendências de ativos${pendingAssetsTotal > 0 ? ` (${pendingAssetsTotal})` : ''}</a>
            <a class="btn tiny" href="./?modulo=fttx" data-module="fttx">Novo FTTx</a>
            <a class="btn tiny" href="./?modulo=inspecoes&visao=acessos" data-module="inspecoes" data-inspection-view="acessos">Gerenciar acessos e chaves</a>
            <a class="btn tiny" href="./central-setor/" target="_blank" rel="noopener noreferrer">Central de Links ↗</a>
          </div>
        </div>`;
      } else {
        const drafts = records.filter(record => !record.finalizedAt).length;
        onboarding.innerHTML = `<div class="overview-guide-card">
          <div class="overview-section-heading">
            <div>
              <h2>Comece por aqui · Vistoria em campo</h2>
              <p class="small muted">Seus rascunhos e fotos ficam salvos no aparelho mesmo sem internet e sincronizam assim que a conexão voltar.</p>
            </div>
            <a class="btn primary" href="./?modulo=inspecoes&visao=nova" data-module="inspecoes" data-inspection-view="nova">＋ Iniciar nova inspeção</a>
          </div>
          <ol class="overview-steps-list">
            <li><strong>1. Selecione o POP</strong><span>Escolha a estação cadastrada para preencher periodicidade e pré-carregar ativos.</span></li>
            <li><strong>2. Revise inventário e checklist</strong><span>Confirme etiquetas, marque C/NC/NA e anexe foto nas não conformidades.</span></li>
            <li><strong>3. Finalize e sincronize</strong><span>Finalize na aba Resumo para gerar o PDF e atualizar a base central.${drafts ? ` (${drafts} rascunho(s) aberto(s))` : ''}</span></li>
          </ol>
        </div>`;
      }
    }
    const slaBox = document.getElementById('overview-sla');
    if (slaBox && manager) {
      const activeStations = (typeof googleStations !== 'undefined' ? googleStations : []).filter(s => !s.inactive && !s.swap && !s.duplicate && !/\bSWAP\b/i.test(String(s.name || '') + ' ' + String(s.code || '')));
      const upcoming = typeof googleUpcomingInspections === 'function' ? googleUpcomingInspections(googleCentralItems) : [];
      const byCode = new Map(upcoming.map(item => [String(item.stationCode || ''), item]));
      const overdue = [], dueSoon = [], never = [], current = [];
      for (const st of activeStations) {
        const last = byCode.get(st.code);
        if (!last) { never.push(st); continue; }
        const days = typeof daysUntil === 'function' ? daysUntil(last.due) : null;
        if (days !== null && days < 0) overdue.push({ ...st, due: last.due, elapsed: Math.abs(days) });
        else if (days !== null && days <= 7) dueSoon.push({ ...st, due: last.due, days });
        else current.push({ ...st, due: last.due, days });
      }
      overdue.sort((a, b) => b.elapsed - a.elapsed);
      dueSoon.sort((a, b) => a.days - b.days);
      const urgent = [
        ...overdue.slice(0, 4).map(x => ({ name: x.name, code: x.code, cls: 'overdue', badge: `Vencida há ${x.elapsed}d` })),
        ...dueSoon.slice(0, 2).map(x => ({ name: x.name, code: x.code, cls: 'soon', badge: x.days === 0 ? 'Vence hoje' : `Vence em ${x.days}d` })),
        ...never.slice(0, 2).map(x => ({ name: x.name, code: x.code, cls: 'never', badge: 'Sem vistoria' }))
      ].slice(0, 6);
      slaBox.innerHTML = activeStations.length ? `<div class="overview-sla-head">
          <h3>Radar de SLA por POP</h3>
          <a class="overview-history-link" href="./?modulo=inspecoes&visao=cronograma" data-module="inspecoes" data-inspection-view="cronograma">Abrir cronograma →</a>
        </div>
        <div class="overview-sla-grid">
          <div class="sla-pill sla-overdue"><strong>${overdue.length}</strong><span>Vencidos</span></div>
          <div class="sla-pill sla-soon"><strong>${dueSoon.length}</strong><span>Até 7 dias</span></div>
          <div class="sla-pill sla-never"><strong>${never.length}</strong><span>Sem vistoria</span></div>
          <div class="sla-pill sla-ok"><strong>${current.length}</strong><span>Em dia</span></div>
        </div>
        ${urgent.length ? `<ul class="overview-sla-list">${urgent.map(u => `<li>
          <span><strong>${esc(u.name)}</strong> <small class="muted">${esc(u.code)}</small></span>
          <span class="sla-tag sla-tag-${u.cls}">${esc(u.badge)}</span>
        </li>`).join('')}</ul>` : '<p class="small muted">Todos os POPs cadastrados estão em dia.</p>'}` : '';
    }
    const rows = googleCentralItems.slice(0,3);
    recent.innerHTML = `<p class="small muted overview-source" role="status">${esc(googleCentralStatus())}</p>
      ${rows.length ? `<ul class="overview-recent-list">${rows.map(item=>`<li>
        <span><strong>${esc(item.station || 'Estação sem nome')}</strong>
        <small>${esc(fmt(item.date))}${item.technician ? ' · '+esc(item.technician) : ''}</small></span>
        ${manager&&Number(item.assets?.pending)>0 ? `<button class="btn tiny" type="button" data-action="googleIssues:${esc(item.id)}">Ver pendências (${Number(item.assets.pending)})</button>` : ''}
      </li>`).join('')}</ul>` : googleCentralUpdated ? '<p class="overview-empty">Nenhuma inspeção sincronizada para este perfil.</p>' : ''}`;
  }

  function showModule(module) {
    const changed = activeModule !== module;
    if (changed && activeModule) scrollPositions[activeModule] = window.scrollY;
    activeModule = module;
    const signedIn = Boolean(googleUser);
    const showOverview = module === 'central' && signedIn;
    const showAssets = module === 'ativos' && signedIn;
    const showFleet = module === 'frota' && signedIn;
    const showFttx = module === 'fttx' && signedIn;
    const showOtdr = module === 'otdr' && signedIn;
    const showViability = module === 'viabilidade' && signedIn;
    const showNetbox = module === 'netbox' && signedIn;
    const showFibra = module === 'fibra' && signedIn;
    const manager = googleUser?.role === 'GESTAO';
    app.hidden = showOverview || showAssets || showFleet || showFttx || showOtdr || showViability || showNetbox || showFibra;
    overview.hidden = !showOverview;
    if (assetsPane) assetsPane.hidden = !showAssets;
    fleetPane.hidden = !showFleet;
    fttxPane.hidden = !showFttx;
    if (otdrPane) otdrPane.hidden = !showOtdr;
    if (viabilityPane) viabilityPane.hidden = !showViability;
    if (netboxPane) netboxPane.hidden = !showNetbox;
    fibraPane.hidden = !showFibra;
    signOut.hidden = !signedIn;
    if (orderBtn) orderBtn.hidden = !signedIn;
    if (cmdBtn) cmdBtn.hidden = !signedIn;
    if (drawerBtn) drawerBtn.hidden = !signedIn;
    if (sidebar) sidebar.hidden = isGoogleMode() && !signedIn;
    navigation.hidden = isGoogleMode() && !signedIn;
    document.body?.classList?.toggle?.('has-sidebar', signedIn || !isGoogleMode());
    if (activeCrumb) {
      activeCrumb.hidden = !signedIn;
      activeCrumb.textContent = module === 'central' ? 'Visão geral' : (modules[module]?.[0] || '');
    }
    if (sidebarUser && signedIn && googleUser) {
      sidebarUser.innerHTML = `<strong>${manager ? 'Gestão' : 'Operação'}</strong><small>${esc(googleUser.email)}</small>`;
    } else if (sidebarUser) {
      sidebarUser.textContent = '';
    }
    if (signedIn) applyNavOrder();
    brand.dataset.module = isGoogleMode() ? 'central' : 'inspecoes';
    document.body.dataset.portalModule = app.hidden ? module : 'inspecoes';
    for (const link of navigation.querySelectorAll('[data-module]')) {
      const target = link.dataset.module;
      link.hidden = !isGoogleMode() ? target !== 'inspecoes' : MANAGER_ONLY_MODULES.includes(target) && !manager;
      if (target === module) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    const extLinks = typeof navigation.querySelectorAll === 'function' ? navigation.querySelectorAll('[data-external-portal]') : [];
    for (const extLink of extLinks) {
      extLink.hidden = !signedIn || !manager;
    }
    if (showOverview) {
      if (!overview.hasChildNodes()) mountOverview();
      updateOverview();
    }
    if (showAssets && assetsPane) {
      if (!manager) {
        assetsPane.innerHTML = '<p class="portal-module-status" role="status">O Dashboard de Ativos está disponível apenas para o perfil Gestão.</p>';
      } else if (typeof mountAssetsDashboard === 'function') {
        mountAssetsDashboard();
      }
    }
    if (showFleet && !fleetFrame) {
      fleetStatus.hidden = true;
      fleetFrame = document.createElement('iframe');
      fleetFrame.className = 'portal-fleet-frame';
      fleetFrame.title = 'Frota Infra';
      const src = new URL(fleetUrl);
      if (version) src.searchParams.set('v',version);
      src.hash = vehicleHash();
      fleetFrame.src = src.href;
      fleetPane.append(fleetFrame);
    } else if (showFleet && vehicleHash() && fleetFrame?.contentWindow?.location.hash !== vehicleHash()) {
      fleetFrame.contentWindow.location.replace(vehicleHash());
    }
    if (showFttx && !manager) {
      fttxPane.innerHTML = '<p class="portal-module-status" role="status">O Levantamento FTTx está disponível para o perfil Gestão.</p>';
    } else if (showFttx && !fttxPane.hasChildNodes()) {
      mountFttx(fttxPane);
    }
    if (showOtdr && typeof mountOtdrModule === 'function') {
      mountOtdrModule();
    }
    if (showViability && viabilityPane) {
      if (!manager) {
        viabilityPane.innerHTML = '<p class="portal-module-status" role="status">A Viabilidade FTTH está disponível apenas para o perfil Gestão.</p>';
      } else if (typeof mountViabilityModule === 'function') {
        mountViabilityModule();
      }
    }
    if (showNetbox && netboxPane) {
      if (!manager) {
        netboxPane.innerHTML = '<p class="portal-module-status" role="status">O ETL NetBox está disponível apenas para o perfil Gestão.</p>';
      } else if (typeof mountNetboxModule === 'function') {
        mountNetboxModule();
      }
    }
    if (showFibra) {
      if (!manager) {
        fibraPane.innerHTML = '<p class="portal-module-status" role="status">O Fibra Import está disponível apenas para o perfil Gestão.</p>';
      } else if (!fibraFrame) {
        fibraFrame = document.createElement('iframe');
        fibraFrame.className = 'portal-fibra-frame';
        fibraFrame.title = 'Fibra Import — preparação de KML e KMZ';
        fibraFrame.src = window.VOANET_SYNC_CONFIG?.fibraImportUrl || 'https://mateuscdev.github.io/fibra-import/';
        fibraPane.append(fibraFrame);
      }
    }
    if (changed) {
      window.scrollTo(0,scrollPositions[module] || 0);
      document.title = 'InfraTools | '+(signedIn && modules[module] ? modules[module][0] : 'Gestão de Infraestrutura');
    }
  }

  function applyLocation() {
    const module = moduleFromLocation();
    showModule(module);
    if (!googleUser || module !== 'inspecoes') return;
    const target = new URL(location.href).searchParams.get('visao');
    if (target === 'historico' && (view !== 'googleCentral' || googleCentralSection !== 'history')) {
      openGoogleCentral('history');
    } else if (target === 'pendencias') {
      if (typeof googleHistoryPendingOnly !== 'undefined') googleHistoryPendingOnly = true;
      openGoogleCentral('history');
    } else if (target === 'cronograma' && (view !== 'googleCentral' || googleCentralSection !== 'schedule')) {
      openGoogleCentral('schedule');
    } else if (target === 'acessos' && googleUser.role === 'GESTAO') {
      if (typeof googleIssuedKey !== 'undefined') googleIssuedKey = null;
      view = 'googleAccess';
      render();
      if (typeof googleLoadAccess === 'function') googleLoadAccess();
    } else if (target === 'nova') {
      if (typeof blank === 'function' && typeof records !== 'undefined') {
        const fresh = blank();
        records.unshift(fresh);
        activeId = fresh.id;
        view = 'identificacao';
        if (typeof saveAll === 'function') saveAll();
        render();
      }
    } else if (target === 'envios') {
      if (view !== 'home') navigate('home');
      document.getElementById('sync-section')?.scrollIntoView();
    }
  }

  function openModule(module,inspectionView) {
    if (module !== 'central' && !Object.hasOwn(modules,module)) return;
    const url = new URL(location.href);
    if (module === 'central') url.searchParams.delete('modulo');
    else url.searchParams.set('modulo',module);
    if (inspectionView) url.searchParams.set('visao',inspectionView);
    else url.searchParams.delete('visao');
    url.hash = '';
    if (url.href !== location.href) history.pushState(null,'',url);
    applyLocation();
  }

  document.addEventListener('click',event => {
    const link = event.target.closest('a[data-module]');
    if (!link || !link.closest('.portal-header, #portal-sidebar, #portal-overview') || event.button !== 0 ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !isGoogleMode()) return;
    event.preventDefault();
    openModule(link.dataset.module,link.dataset.inspectionView);
    if (link.closest('#portal-overview') && !link.dataset.inspectionView) {
      navigation.querySelector('[aria-current="page"]')?.focus({preventScroll:true});
    }
  });
  window.addEventListener('popstate',applyLocation);
  signOut.addEventListener('click',googleLogout);
  const themeBtn = document.getElementById('portal-theme-toggle');
  function syncThemeButton() {
    if (!themeBtn) return;
    const isDark = document.documentElement?.dataset?.theme === 'dark';
    themeBtn.textContent = isDark ? '☀ Claro' : '☾ Escuro';
    themeBtn.setAttribute?.('aria-pressed', String(isDark));
  }
  if (themeBtn) {
    syncThemeButton();
    themeBtn.addEventListener?.('click', () => {
      const next = document.documentElement?.dataset?.theme === 'dark' ? 'light' : 'dark';
      if (document.documentElement?.dataset) document.documentElement.dataset.theme = next;
      try { localStorage.setItem('voanet_theme', next); } catch (_) {}
      try { fleetFrame?.contentWindow?.postMessage({ type: 'voanet-theme', theme: next }, location.origin); } catch (_) {}
      syncThemeButton();
    });
  }

  // Organizador de ordem do menu superior (arrastar e soltar + botões ↑/↓)
  function openMenuOrderDialog() {
    if (!orderDialog || typeof orderDialog.showModal !== 'function') return;
    const manager = googleUser?.role === 'GESTAO';
    const allowed = manager ? DEFAULT_ORDER : OPERATOR_MODULES;
    const labelsMap = {
      inspecoes: 'Inspeções POPs', ativos: 'Ativos', frota: 'Frota',
      fttx: 'FTTx', otdr: 'OTDR + OZmap', viabilidade: 'Viabilidade FTTH',
      netbox: 'ETL NetBox', fibra: 'Fibra Import'
    };
    let draftOrder = getSavedNavOrder();

    const renderOrderModal = () => {
      const visibleKeys = draftOrder.filter(k => allowed.includes(k));
      orderDialog.innerHTML = `<div class="ad-dialog-head">
        <div><h3 id="portal-order-title">Organizar ordem do menu</h3>
          <span class="small muted">Arraste os módulos ou use ↑/↓. A ordem é aplicada na barra superior e na Visão Geral.</span></div>
        <button type="button" class="btn tiny" data-order-close>Fechar</button>
      </div>
      <div class="ad-dialog-body">
        <ul class="portal-order-list" id="portal-order-list">
          ${visibleKeys.map((k, idx) => `<li class="portal-order-item" draggable="true" data-order-key="${k}">
            <span class="portal-order-handle" aria-hidden="true">⋮⋮</span>
            <strong>${esc(labelsMap[k] || k)}</strong>
            <span class="btnrow">
              <button type="button" class="btn tiny" data-order-move="${k}:-1" ${idx === 0 ? 'disabled' : ''} aria-label="Mover para cima">↑</button>
              <button type="button" class="btn tiny" data-order-move="${k}:1" ${idx === visibleKeys.length - 1 ? 'disabled' : ''} aria-label="Mover para baixo">↓</button>
            </span>
          </li>`).join('')}
        </ul>
        <div class="btnrow" style="margin-top:14px;justify-content:space-between">
          <button type="button" class="btn tiny" data-order-reset>Restaurar padrão</button>
          <button type="button" class="btn tiny primary" data-order-close>Concluir</button>
        </div>
      </div>`;

      const commit = () => {
        saveNavOrder(draftOrder);
        applyNavOrder();
        if (!overview.hidden && googleUser) { mountOverview(); updateOverview(); }
        renderOrderModal();
      };

      let dragKey = '';
      for (const li of orderDialog.querySelectorAll('.portal-order-item')) {
        li.addEventListener('dragstart', () => { dragKey = li.dataset.orderKey; li.classList.add('is-dragging'); });
        li.addEventListener('dragend', () => { li.classList.remove('is-dragging'); });
        li.addEventListener('dragover', ev => { ev.preventDefault(); li.classList.add('is-over'); });
        li.addEventListener('dragleave', () => { li.classList.remove('is-over'); });
        li.addEventListener('drop', ev => {
          ev.preventDefault();
          li.classList.remove('is-over');
          const targetKey = li.dataset.orderKey;
          if (!dragKey || dragKey === targetKey) return;
          const from = draftOrder.indexOf(dragKey);
          const to = draftOrder.indexOf(targetKey);
          if (from < 0 || to < 0) return;
          draftOrder.splice(from, 1);
          draftOrder.splice(to, 0, dragKey);
          commit();
        });
      }
      orderDialog.onclick = ev => {
        if (ev.target === orderDialog || ev.target.closest('[data-order-close]')) { orderDialog.close(); return; }
        if (ev.target.closest('[data-order-reset]')) { draftOrder = [...DEFAULT_ORDER]; commit(); return; }
        const mv = ev.target.closest('[data-order-move]');
        if (mv) {
          const [key, deltaStr] = mv.dataset.orderMove.split(':');
          const delta = Number(deltaStr);
          const vis = draftOrder.filter(k => allowed.includes(k));
          const pos = vis.indexOf(key);
          const nextPos = pos + delta;
          if (pos >= 0 && nextPos >= 0 && nextPos < vis.length) {
            const swapWith = vis[nextPos];
            const iA = draftOrder.indexOf(key);
            const iB = draftOrder.indexOf(swapWith);
            [draftOrder[iA], draftOrder[iB]] = [draftOrder[iB], draftOrder[iA]];
            commit();
          }
        }
      };
    };

    renderOrderModal();
    orderDialog.showModal();
  }
  orderBtn?.addEventListener?.('click', openMenuOrderDialog);
  document.addEventListener?.('click', ev => {
    if (ev.target?.closest?.('[data-open-menu-order]')) openMenuOrderDialog();
  });

  // Controle adaptável do menu lateral (recolher no desktop + drawer no mobile/tablet)
  function setSidebarCollapsed(collapsed) {
    document.body?.classList?.toggle?.('sidebar-collapsed', collapsed);
    if (sidebarToggle) {
      sidebarToggle.textContent = collapsed ? '›' : '‹';
      sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
      sidebarToggle.title = collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral';
    }
    try { localStorage.setItem(SIDEBAR_COLLAPSE_KEY, collapsed ? '1' : '0'); } catch (_) {}
  }
  function setDrawerOpen(open) {
    sidebar?.classList?.toggle?.('is-open', open);
    if (sidebarBackdrop) sidebarBackdrop.hidden = !open;
    drawerBtn?.setAttribute?.('aria-expanded', String(open));
  }
  try {
    if (localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === '1') setSidebarCollapsed(true);
  } catch (_) {}
  sidebarToggle?.addEventListener?.('click', () => {
    const next = !document.body?.classList?.contains?.('sidebar-collapsed');
    setSidebarCollapsed(next);
  });
  drawerBtn?.addEventListener?.('click', () => {
    setDrawerOpen(!sidebar?.classList?.contains?.('is-open'));
  });
  sidebarBackdrop?.addEventListener?.('click', () => setDrawerOpen(false));
  navigation?.addEventListener?.('click', ev => {
    if (ev.target?.closest?.('a')) setDrawerOpen(false);
  });
  document.addEventListener?.('keydown', ev => {
    if (ev.key === 'Escape' && sidebar?.classList?.contains?.('is-open')) setDrawerOpen(false);
  });

  // Paleta de Comandos / Busca Rápida Global (Ctrl+K)
  function openCommandPalette() {
    if (!cmdDialog || typeof cmdDialog.showModal !== 'function' || !googleUser) return;
    const manager = googleUser.role === 'GESTAO';
    const items = [
      { id: 'central', label: 'Visão geral (Central)', sub: 'Resumo executivo, SLA e atalhos', cat: 'Navegação', run: () => openModule('central') },
      { id: 'inspecoes', label: 'Inspeções POPs', sub: 'Vistorias de campo, relatórios e pendências', cat: 'Campo', run: () => openModule('inspecoes') },
      { id: 'nova-insp', label: 'Nova inspeção de POP', sub: 'Iniciar vistoria agora', cat: 'Ação rápida', run: () => { history.pushState({}, '', './?modulo=inspecoes&visao=nova'); applyLocation(); } },
      { id: 'frota', label: 'Frota', sub: 'Veículos, checklists e movimentações', cat: 'Operação', run: () => openModule('frota') },
      { id: 'otdr', label: 'OTDR + OZmap (Pasta PDFs / .SOR)', sub: 'Análise individual ou em lote e mapa de calor', cat: 'Óptica', run: () => openModule('otdr') },
      ...(manager ? [
        { id: 'ativos', label: 'Dashboard de Ativos', sub: 'Saúde operacional, POPs críticos e séries', cat: 'Governança', run: () => openModule('ativos') },
        { id: 'fttx', label: 'Levantamento FTTx', sub: 'Orçamento óptico, KML e materiais', cat: 'Engenharia', run: () => openModule('fttx') },
        { id: 'viabilidade', label: 'Viabilidade FTTH & Ocupação', sub: 'Consultar CTOs livres, drop e saturação no OZmap', cat: 'Óptica', run: () => openModule('viabilidade') },
        { id: 'netbox', label: 'ETL NetBox (SharePoint → NetBox)', sub: 'Importar planilhas Controle de Estações, simular e aplicar', cat: 'Automação ETL', run: () => openModule('netbox') },
        { id: 'fibra', label: 'Fibra Import', sub: 'Preparar arquivos KML/KMZ para o OZmap', cat: 'Engenharia', run: () => openModule('fibra') },
        ...(document.querySelector('a[data-nav-key="links"]') ? [{ id: 'links', label: 'Central do Setor (Links)', sub: 'Abrir diretório de sistemas e ferramentas', cat: 'Links', run: () => window.open('./central-setor/', '_blank', 'noopener,noreferrer') }] : [])
      ] : []),
      { id: 'order', label: 'Organizar ordem do menu lateral', sub: 'Reordenar módulos por arrastar e soltar', cat: 'Preferências', run: () => openMenuOrderDialog() },
      { id: 'theme', label: 'Alternar tema claro / escuro', sub: 'Mudar aparência da interface', cat: 'Preferências', run: () => document.getElementById('portal-theme-toggle')?.click() }
    ];

    let query = '';
    let selectedIdx = 0;

    const renderList = () => {
      const q = query.trim().toLowerCase();
      const filtered = items.filter(it => !q || `${it.label} ${it.sub} ${it.cat}`.toLowerCase().includes(q));
      if (selectedIdx >= filtered.length) selectedIdx = Math.max(0, filtered.length - 1);
      const listEl = cmdDialog.querySelector('#portal-cmd-list');
      if (!listEl) return;
      listEl.innerHTML = filtered.length
        ? filtered.map((it, i) => `<button type="button" class="portal-cmd-item ${i === selectedIdx ? 'active' : ''}" data-cmd-idx="${i}">
            <span><strong>${esc(it.label)}</strong><small>${esc(it.sub)}</small></span>
            <span class="portal-cmd-cat">${esc(it.cat)}</span>
          </button>`).join('')
        : '<div class="portal-cmd-empty">Nenhum módulo ou ação encontrada.</div>';
      listEl._filtered = filtered;
    };

    cmdDialog.innerHTML = `<div class="portal-cmd-box">
      <div class="portal-cmd-head">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:0 0 auto;color:var(--portal-muted)"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input id="portal-cmd-input" type="search" placeholder="Ir para módulo ou ação (ex.: OTDR, NetBox, Viabilidade, Tema)…" autocomplete="off" aria-labelledby="portal-cmd-title">
        <span id="portal-cmd-title" hidden>Busca rápida</span>
        <kbd>Esc</kbd>
      </div>
      <div id="portal-cmd-list" class="portal-cmd-list" role="listbox"></div>
    </div>`;

    const input = cmdDialog.querySelector('#portal-cmd-input');
    const listEl = cmdDialog.querySelector('#portal-cmd-list');
    renderList();
    cmdDialog.showModal();
    input?.focus();

    const runChosen = idx => {
      const target = listEl?._filtered?.[idx];
      if (!target) return;
      cmdDialog.close();
      target.run();
    };

    input.oninput = () => { query = input.value; selectedIdx = 0; renderList(); };
    input.onkeydown = ev => {
      const len = listEl?._filtered?.length || 0;
      if (ev.key === 'ArrowDown' && len) { ev.preventDefault(); selectedIdx = (selectedIdx + 1) % len; renderList(); }
      else if (ev.key === 'ArrowUp' && len) { ev.preventDefault(); selectedIdx = (selectedIdx - 1 + len) % len; renderList(); }
      else if (ev.key === 'Enter' && len) { ev.preventDefault(); runChosen(selectedIdx); }
    };
    cmdDialog.onclick = ev => {
      if (ev.target === cmdDialog) { cmdDialog.close(); return; }
      const btn = ev.target.closest('[data-cmd-idx]');
      if (btn) runChosen(Number(btn.dataset.cmdIdx));
    };
  }
  cmdBtn?.addEventListener?.('click', openCommandPalette);

  // Guia rápido contextual (Novatos & Gestores) + Atalhos de acessibilidade
  const helpBtn = document.getElementById('portal-help-btn');
  const helpDialog = document.getElementById('portal-help-dialog');
  function openPortalHelp() {
    if (!helpDialog || typeof helpDialog.showModal !== 'function') return;
    const manager = googleUser?.role === 'GESTAO';
    const logged = Boolean(googleUser);
    helpDialog.innerHTML = `<div class="ad-dialog-head">
      <div><h3 id="portal-help-title">Guia Rápido & Governança · InfraTools</h3>
        <span class="small muted">${logged ? (manager ? 'Perfil Gestão · Acesso administrativo e auditoria' : 'Perfil Operação · Campo e envios') : 'Orientações de acesso'}</span></div>
      <button type="button" class="btn tiny" data-portal-help-close>Fechar (Esc)</button>
    </div>
    <div class="ad-dialog-body">
      ${!logged ? `<section><h4>Como acessar pela primeira vez</h4>
        <p class="small">Peça sua <strong>chave individual</strong> ao gestor de infraestrutura. Cada acesso é vinculado ao seu e-mail corporativo e pode ser revogado a qualquer momento sem perder o histórico.</p></section>` : ''}
      ${!logged || !manager ? `<section><h4>Passo a passo para Operadores (Campo)</h4>
        <ol class="portal-help-list">
          <li><strong>Escolha o POP cadastrado:</strong> o sistema define automaticamente a periodicidade e pré-carrega os equipamentos já registrados na base central.</li>
          <li><strong>Use a legenda do checklist:</strong> <code>C</code> Conforme · <code>NC</code> Não conforme (exige observação) · <code>NA</code> Não se aplica · <code>NV</code> Não verificado.</li>
          <li><strong>Funciona offline:</strong> rascunhos e fotos ficam salvos no celular/navegador e sobem automaticamente quando houver conexão.</li>
        </ol></section>` : ''}
      ${manager ? `<section><h4>Rotina recomendada para Gestores</h4>
        <ol class="portal-help-list">
          <li><strong>Central + Radar de SLA:</strong> acompanhe POPs vencidos (45d Alta/Crítica, 90d Média) e estações sem vistoria.</li>
          <li><strong>Dashboard de Ativos:</strong> filtre por POP, categoria, status, nº de série ou patrimônio; clique nos gráficos para cruzar filtros e baixe o <strong>PDF Executivo</strong> ou envie o <strong>resumo por e-mail</strong>.</li>
          <li><strong>Governança de Acessos e Auditoria:</strong> em <em>Gerenciar acessos</em>, emita/revogue chaves de operadores. Todas as alterações e trocas de ativos ficam registradas em <code>Historico_Ativos_POPs</code>.</li>
          <li><strong>Levantamento FTTx:</strong> importe KML/KMZ do OZmap, valide orçamento óptico GPON/XGS-PON e exporte a lista com 92 referências de preço atualizadas diariamente.</li>
        </ol></section>` : ''}
      <section><h4>Acessibilidade e atalhos de teclado</h4>
        <ul class="portal-help-list">
          <li><kbd>/</kbd> ou <kbd>Ctrl</kbd>+<kbd>K</kbd>: foca a busca rápida na tela atual (Ativos, Histórico ou FTTx).</li>
          <li><kbd>Alt</kbd>+<kbd>1</kbd>.. <kbd>Alt</kbd>+<kbd>5</kbd>: alterna entre os módulos disponíveis na barra superior.</li>
          <li><kbd>?</kbd>: abre este guia rápido em qualquer tela.</li>
          <li><kbd>Esc</kbd>: fecha modais e retorna o foco.</li>
        </ul>
      </section>
    </div>`;
    helpDialog.showModal();
  }
  helpBtn?.addEventListener?.('click', openPortalHelp);
  helpDialog?.addEventListener?.('click', event => {
    if (event.target === helpDialog || event.target.closest?.('[data-portal-help-close]')) helpDialog.close();
  });
  document.addEventListener?.('keydown', event => {
    const tag = event.target?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable;
    const pickSearch = () => ['ad-search-input', 'otdr-oz-search', 'viab-addr', 'nb-search', 'google-history-query', 'fttx-search']
      .map(id => document.getElementById(id))
      .find(el => el && !el.closest('[hidden]'));
    if ((event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === 'k') {
      event.preventDefault();
      if (googleUser && cmdDialog && typeof cmdDialog.showModal === 'function') {
        if (cmdDialog.open) cmdDialog.close();
        else openCommandPalette();
      } else {
        const searchEl = pickSearch();
        if (searchEl) { searchEl.focus(); searchEl.select?.(); }
      }
      return;
    }
    if (typing) return;
    if (event.key === '/') {
      const searchEl = pickSearch();
      if (searchEl) {
        event.preventDefault();
        searchEl.focus();
      }
      return;
    }
    if (event.key === '?') {
      event.preventDefault();
      openPortalHelp();
      return;
    }
    if (event.altKey && /^[1-9]$/.test(event.key) && isGoogleMode() && googleUser) {
      const visibleLinks = [...(navigation?.querySelectorAll?.('a[data-module]') || [])].filter(a => !a.hidden);
      const chosen = visibleLinks[Number(event.key) - 1];
      if (chosen) {
        event.preventDefault();
        openModule(chosen.dataset.module);
      }
    }
  });

  // Atualização automática inteligente ao voltar para a aba ou recuperar conexão (throttled a cada 3 min)
  let lastAutoRefreshAt = Date.now();
  function maybeAutoRefreshData() {
    if (!googleUser || !isGoogleMode() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    const now = Date.now();
    if (now - lastAutoRefreshAt < 180_000) return;
    lastAutoRefreshAt = now;
    if (typeof googleRefreshCentral === 'function' && !googleCentralBusy) googleRefreshCentral();
    if (activeModule === 'ativos' && googleUser.role === 'GESTAO' && typeof loadAssetsDashboard === 'function') {
      loadAssetsDashboard(false);
    }
  }
  document.addEventListener?.('visibilitychange', () => {
    if (!document.hidden) maybeAutoRefreshData();
  });
  window.addEventListener?.('online', () => {
    lastAutoRefreshAt = 0;
    maybeAutoRefreshData();
  });

  window.VOANET_PORTAL = Object.freeze({
    updateOverview,
    refresh() {
      if (!googleUser) {
        fleetFrame?.remove();
        fleetFrame = null;
        fleetStatus.hidden = true;
        assetsPane?.replaceChildren();
        if (typeof resetAssetsDashboard === 'function') resetAssetsDashboard();
        fttxPane.replaceChildren();
        otdrPane?.replaceChildren();
        if (typeof resetOtdrModule === 'function') resetOtdrModule();
        viabilityPane?.replaceChildren();
        if (typeof resetViabilityModule === 'function') resetViabilityModule();
        netboxPane?.replaceChildren();
        if (typeof resetNetboxModule === 'function') resetNetboxModule();
        fibraFrame?.remove();
        fibraFrame = null;
        overview.replaceChildren();
        for (const module of Object.keys(scrollPositions)) delete scrollPositions[module];
        activeModule = null;
      }
      applyLocation();
    },
    fleetSession(client) {
      if (client === fleetFrame?.contentWindow && ['GESTAO', 'OPERACAO'].includes(googleUser?.role) && googleAccessKey) {
        return { key: googleAccessKey, email: googleUser.email, role: googleUser.role };
      }
      return null;
    },
    fleetLogout(client) {
      if (client === fleetFrame?.contentWindow) googleLogout();
    }
  });
  window.VOANET_PORTAL.refresh();
})();
