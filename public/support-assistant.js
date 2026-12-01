// Assistente de Suporte Autônomo (Modo Demo — Base Semântica + Aprendizado Contínuo + Auto-Diagnóstico).
'use strict';

(() => {
  const LOCAL_KB_KEY = 'infratools_support_learned_v1';
  const LOCAL_CHALLENGES_KEY = 'infratools_support_challenges_v1';
  const MAX_ERRORS = 6;
  const runtimeErrors = [];

  function pushRuntimeError(source, msg) {
    const clean = String(msg || '').replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redigido]').slice(0, 220);
    if (!clean) return;
    runtimeErrors.unshift({ at: new Date().toISOString(), source, message: clean });
    if (runtimeErrors.length > MAX_ERRORS) runtimeErrors.length = MAX_ERRORS;
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('error', ev => pushRuntimeError('js', ev?.message || ev?.error?.message || 'Erro de script'));
    window.addEventListener('unhandledrejection', ev => pushRuntimeError('promise', ev?.reason?.message || String(ev?.reason || 'Promessa rejeitada')));
  }

  const BUILTIN_KB = [
    {
      id: 'bi_inspecoes_offline',
      module: 'inspecoes',
      roleScope: 'ALL',
      question: 'Minha inspeção não subiu ou estou sem internet no POP. Perdi os dados?',
      keywords: ['offline', 'internet', 'nao subiu', 'perdi', 'pendente', 'sincronizar', 'enviar', 'sinal'],
      answer:
        'Não perdeu! As inspeções ficam salvas no aparelho automaticamente.\n' +
        '1. Continue preenchendo normalmente mesmo sem sinal.\n' +
        '2. Quando voltar para um local com internet, clique em "Enviar pendentes" no topo ou recarregue a página.\n' +
        '3. Se travar no envio, abra a aba Diagnóstico aqui do Suporte para verificar a conexão e gerar um chamado.'
    },
    {
      id: 'bi_inspecoes_fotos',
      module: 'inspecoes',
      roleScope: 'ALL',
      question: 'Como adicionar fotos ou gerar o PDF da inspeção?',
      keywords: ['foto', 'imagem', 'pdf', 'relatorio', 'evidencia', 'nao conformidade', 'nc'],
      answer:
        '1. Dentro de cada item do checklist (ou na seção de evidências), clique em "Adicionar foto" e escolha da câmera ou galeria.\n' +
        '2. O sistema comprime a foto automaticamente para não travar o celular.\n' +
        '3. Ao finalizar, clique em "Gerar PDF" para baixar o relatório completo com as fotos vinculadas.'
    },
    {
      id: 'bi_frota_uso',
      module: 'frota',
      roleScope: 'ALL',
      question: 'Como usar o módulo Frota ou por que não vejo Relatórios e Configurações?',
      keywords: ['frota', 'veiculo', 'carro', 'checklist', 'abastecimento', 'relatorios', 'configuracoes', 'operacao'],
      answer:
        '1. No módulo Frota, selecione o veículo para registrar checklist, saída, retorno ou abastecimento.\n' +
        '2. Perfis de Operação veem apenas as rotinas de campo — abas de Relatórios, Auditoria e Configurações ficam liberadas somente para Gestão.\n' +
        '3. Se aparecer erro de permissão ao carregar os veículos, use a aba Diagnóstico e gere um chamado.'
    },
    {
      id: 'bi_otdr_pasta_pdf',
      module: 'otdr',
      roleScope: 'ALL',
      question: 'Como subir uma pasta inteira de PDFs ou arquivos .SOR / .ZIP no OTDR?',
      keywords: ['otdr', 'pasta', 'pdf', 'sor', 'zip', 'lote', 'exfo', 'viavi', 'yokogawa', 'anritsu', 'fluke', 'mapa de calor'],
      answer:
        '1. Abra o módulo "OTDR + OZmap".\n' +
        '2. Clique em "Selecionar pasta" (para enviar uma pasta inteira de PDFs/SOR de uma vez) ou arraste vários arquivos / um .ZIP para a área de upload.\n' +
        '3. O leitor é universal: aceita PDFs, .SOR (SR-4731), CSV/TXT e relatórios de EXFO, VIAVI, Yokogawa, Anritsu, Fluke e VeEX.\n' +
        '4. Com vários arquivos, o sistema também monta o Mapa de Calor de eventos a cada 250 m.'
    },
    {
      id: 'bi_otdr_pop_acento',
      module: 'otdr',
      roleScope: 'ALL',
      question: 'Não estou encontrando um POP com acento no OTDR',
      keywords: ['pop', 'acento', 'nao acho', 'nao aparece', 'bobina', 'lancamento', 'norte', 'central'],
      answer:
        '1. A busca de POPs ignora acentos e maiúsculas automaticamente.\n' +
        '2. Você também pode clicar nos botões rápidos de POPs sugeridos logo abaixo do campo.\n' +
        '3. Dica de precisão: informe o comprimento da bobina de lançamento (se usada) para o ponto no mapa cair exatamente no rompimento.'
    },
    {
      id: 'bi_viabilidade_uso',
      module: 'viabilidade',
      roleScope: 'GESTAO',
      question: 'Como consultar Viabilidade FTTH, CTOs e portas livres?',
      keywords: ['viabilidade', 'ftth', 'cto', 'porta', 'drop', 'ocupacao', 'endereco', 'coordenada', 'ozmap'],
      answer:
        '1. Em "Viabilidade FTTH", digite o endereço completo ou cole latitude, longitude.\n' +
        '2. O sistema mostra as CTOs num raio configurável, quantidade de portas livres, distância estimada de drop e ocupação por projeto.\n' +
        '3. As buscas repetidas usam cache inteligente para economizar requisições à API.'
    },
    {
      id: 'bi_ativos_dashboard',
      module: 'ativos',
      roleScope: 'GESTAO',
      question: 'O que mostra o Dashboard de Ativos?',
      keywords: ['ativos', 'dashboard', 'saude', 'ranking', 'pop critico', 'patrimonio', 'serie', 'equipamento'],
      answer:
        'O módulo Ativos consolida o inventário técnico coletado nas vistorias:\n' +
        '1. Saúde operacional e ranking dos POPs mais críticos.\n' +
        '2. Busca por patrimônio, número de série, retificadores, baterias, climatização e equipamentos de telecom.\n' +
        '3. Use os filtros no topo para focar em uma estação ou categoria específica.'
    },
    {
      id: 'bi_netbox_etl',
      module: 'netbox',
      roleScope: 'GESTAO',
      question: 'Como usar o ETL NetBox sem precisar baixar ZIP?',
      keywords: ['netbox', 'etl', 'sharepoint', 'onedrive', 'planilha', 'xlsx', 'zip', 'controle de estacoes'],
      answer:
        '1. Sincronize a pasta de planilhas no seu OneDrive do computador.\n' +
        '2. No módulo "ETL NetBox", selecione a pasta sincronizada diretamente — sem precisar compactar em ZIP.\n' +
        '3. O motor v6.3.1 valida automaticamente as planilhas e prepara o plano de sincronização.'
    },
    {
      id: 'bi_navegacao_cache',
      module: 'central',
      roleScope: 'ALL',
      question: 'A tela parece desatualizada, travou ou quero encontrar um módulo rápido',
      keywords: ['atalho', 'ctrl+k', 'menu', 'tela branca', 'travou', 'desatualizado', 'cache', 'atualizar', 'tema', 'escuro'],
      answer:
        '1. Para ir rápido para qualquer módulo, aperte Ctrl+K (ou clique em "Buscar" no topo).\n' +
        '2. O menu lateral pode ser recolhido clicando na setinha "‹" e reordenado em "Organizar menu".\n' +
        '3. Se a tela parecer travada ou em versão antiga, clique na aba "Diagnóstico" aqui em cima e use "Limpar cache e atualizar".'
    }
  ];

  const MODULE_CHIPS = {
    central: ['Tela travada ou desatualizada', 'Como usar a busca rápida (Ctrl+K)?', 'Minha inspeção não subiu'],
    inspecoes: ['Estou sem internet, perdi a inspeção?', 'Como adicionar fotos e gerar PDF?'],
    frota: ['Como registrar checklist na Frota?', 'Por que não vejo Relatórios?'],
    otdr: ['Como subir pasta de PDFs ou .SOR?', 'Para que serve a bobina de lançamento?'],
    viabilidade: ['Como consultar CTOs e portas livres?', 'Posso buscar por coordenada GPS?'],
    ativos: ['O que mostra o Dashboard de Ativos?'],
    netbox: ['Como usar o ETL NetBox sem ZIP?']
  };

  function normalizeText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function tokenize(value) {
    const stop = new Set(['a', 'o', 'e', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas', 'para', 'por', 'com', 'sem', 'um', 'uma', 'que', 'se', 'eu', 'como', 'qual', 'onde', 'nao', 'sim', 'esta', 'este', 'isso', 'aqui', 'meu', 'minha', 'pra', 'pro', 'tem', 'ter', 'foi', 'ser', 'mais', 'muito']);
    return normalizeText(value).split(' ').filter(tok => tok.length >= 2 && !stop.has(tok));
  }

  function getUserContext() {
    const gUser = (typeof googleUser !== 'undefined' && googleUser) || (typeof window !== 'undefined' && window.googleUser) || null;
    const role = gUser?.role === 'OPERACAO' ? 'OPERACAO' : 'GESTAO';
    const email = gUser?.email || 'demo@infratools.local';
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
    const activeModule = params.get('modulo') || (document.body?.className?.match(/portal-([a-z]+)/)?.[1]) || 'central';
    const buildVersion = document.querySelector('meta[name="application-version"]')?.content || '2.2';
    return { role, isManager: role === 'GESTAO', email, activeModule, buildVersion };
  }

  function loadLocalList(key) {
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveLocalList(key, items) {
    try {
      localStorage.setItem(key, JSON.stringify(Array.isArray(items) ? items : []));
    } catch (_) {}
  }

  function scoreLocalKb(query, activeModule, role, learnedItems) {
    const isManager = role === 'GESTAO';
    const qTokens = tokenize(query);
    const qNorm = normalizeText(query);
    const all = [...(learnedItems || []).map(x => ({ ...x, _learned: true })), ...BUILTIN_KB]
      .filter(item => isManager || item.roleScope !== 'GESTAO');

    const ranked = all
      .map(item => {
        const hay = normalizeText([item.question, item.answer, ...(item.keywords || [])].join(' '));
        let score = 0;
        for (const tok of qTokens) {
          if (hay.includes(tok)) score += tok.length >= 5 ? 3 : 2;
        }
        const qItem = normalizeText(item.question);
        if (qItem && qNorm && (qItem.includes(qNorm) || qNorm.includes(qItem))) score += 6;
        if (item.module === activeModule) score += 2;
        if (item._learned) score += 1.5;
        return { item, score };
      })
      .filter(x => x.score >= 3)
      .sort((a, b) => b.score - a.score);

    return ranked[0] || null;
  }

  function buildEscalationPacket({ userQuestion, diagSummary, ctx }) {
    const c = ctx || getUserContext();
    const lines = [
      '*Chamado Técnico — InfraTools*',
      `• Data/Hora: ${new Date().toLocaleString('pt-BR')}`,
      `• Usuário: ${c.email} (${c.role})`,
      `• Módulo atual: ${c.activeModule}`,
      `• Versão: ${c.buildVersion}`,
      `• Conexão: ${typeof navigator !== 'undefined' && navigator.onLine ? 'Online' : 'Offline'}`
    ];
    if (userQuestion) lines.push(`• Relato: ${userQuestion}`);
    if (diagSummary) lines.push(`• Diagnóstico: ${diagSummary}`);
    if (runtimeErrors.length) {
      lines.push(`• Último erro capturado: [${runtimeErrors[0].source}] ${runtimeErrors[0].message}`);
    } else {
      lines.push('• Último erro capturado: nenhum erro JS registrado');
    }
    return lines.join('\n');
  }

  if (typeof window !== 'undefined') {
    window.InfraToolsSupport = { normalizeText, tokenize, scoreLocalKb, buildEscalationPacket, BUILTIN_KB };
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { normalizeText, tokenize, scoreLocalKb, buildEscalationPacket, BUILTIN_KB };
    return;
  }

  let learnedKb = loadLocalList(LOCAL_KB_KEY);
  let challenges = loadLocalList(LOCAL_CHALLENGES_KEY);
  let lastUserQuestion = '';
  let lastDiagSummary = '';
  let editingChallengeId = '';

  function escHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function openChallengeCount() {
    return (challenges || []).filter(c => c.status !== 'resolved').length;
  }

  function updateBadges() {
    const ctx = getUserContext();
    const badge = document.getElementById('sup-fab-badge');
    if (badge) {
      const count = ctx.isManager ? openChallengeCount() : 0;
      badge.textContent = String(count);
      badge.hidden = count === 0;
    }
    const subtitle = document.getElementById('sup-head-sub');
    if (subtitle) {
      subtitle.textContent = `Modo Demo · Base semântica + aprendizado · Módulo: ${ctx.activeModule}`;
    }
  }

  function renderChips() {
    const box = document.getElementById('sup-chips');
    if (!box) return;
    const ctx = getUserContext();
    const list = MODULE_CHIPS[ctx.activeModule] || MODULE_CHIPS.central;
    box.innerHTML = list.map(q => `<button type="button" class="sup-chip" data-sup-q="${escHtml(q)}">${escHtml(q)}</button>`).join('');
  }

  function appendMessage(role, text, meta = {}) {
    const list = document.getElementById('sup-messages');
    if (!list) return;
    const div = document.createElement('div');
    div.className = 'sup-msg ' + (role === 'user' ? 'user' : 'bot');
    const body = document.createElement('div');
    body.textContent = text;
    div.appendChild(body);

    if (role === 'bot' && !meta.isWelcome) {
      const footer = document.createElement('div');
      footer.className = 'sup-msg-meta';
      const sourceTag = meta.source === 'learned-kb' ? 'Aprendido pela equipe' : 'Guia inteligente';
      footer.innerHTML =
        `<span>${escHtml(sourceTag)}</span>` +
        `<div class="sup-fb-row">` +
        `<button type="button" class="sup-mini-btn ok" data-fb="yes">👍 Resolveu</button>` +
        `<button type="button" class="sup-mini-btn danger" data-fb="no">👎 Não resolveu</button>` +
        `</div>`;

      footer.querySelector('[data-fb="yes"]').onclick = ev => {
        ev.currentTarget.textContent = '✓ Obrigado!';
        ev.currentTarget.disabled = true;
      };
      footer.querySelector('[data-fb="no"]').onclick = ev => {
        ev.currentTarget.textContent = 'Registrado';
        ev.currentTarget.disabled = true;
        const ctx = getUserContext();
        challenges.unshift({
          id: 'ch_' + Date.now().toString(36),
          createdAt: new Date().toISOString(),
          status: 'open',
          module: ctx.activeModule,
          role: ctx.role,
          userEmail: ctx.email,
          question: meta.question || lastUserQuestion,
          assistantReply: text
        });
        saveLocalList(LOCAL_CHALLENGES_KEY, challenges.slice(0, 100));
        updateBadges();
        switchTab('diag');
        runDiagnostics();
      };
      div.appendChild(footer);
    }

    list.appendChild(div);
    list.scrollTop = list.scrollHeight;
  }

  function handleAsk(rawQuestion) {
    const question = String(rawQuestion || '').trim();
    if (!question) return;
    lastUserQuestion = question;
    appendMessage('user', question);

    const ctx = getUserContext();
    const hit = scoreLocalKb(question, ctx.activeModule, ctx.role, learnedKb);
    if (hit) {
      appendMessage('bot', hit.item.answer, {
        source: hit.item._learned ? 'learned-kb' : 'local-kb',
        question
      });
    } else {
      appendMessage(
        'bot',
        'Não encontrei uma resposta exata para esse caso ainda.\n' +
        '1. Clique em "👎 Não resolveu" abaixo para registrar esse desafio (você pode ensinar a resposta na aba Aprender).\n' +
        '2. Na aba Diagnóstico, copie o chamado pronto para enviar ao suporte técnico.',
        { source: 'local-kb', question }
      );
    }
  }

  function runDiagnostics() {
    const out = document.getElementById('sup-diag-list');
    if (!out) return;
    const ctx = getUserContext();
    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
    const rows = [
      { label: 'Conexão com a internet', status: online ? 'ok' : 'warn', value: online ? 'Online' : 'Offline' },
      { label: 'Versão / Módulo ativo', status: 'ok', value: `v${ctx.buildVersion} · ${ctx.activeModule}` },
      { label: 'Motor de Suporte', status: 'ok', value: 'Modo Demo local (semântico)' },
      { label: 'Soluções ensinadas', status: 'ok', value: `${learnedKb.length} registro(s)` },
      { label: 'Erros de tela capturados', status: runtimeErrors.length ? 'err' : 'ok', value: runtimeErrors.length ? `${runtimeErrors.length} erro(s)` : 'Nenhum' }
    ];
    lastDiagSummary = rows.map(r => `${r.label}: ${r.value}`).join(' | ');
    out.innerHTML = rows.map(r => `<div class="sup-diag-row"><span>${escHtml(r.label)}</span><span class="sup-pill ${r.status}">${escHtml(r.value)}</span></div>`).join('');
  }

  function renderLearnTab() {
    const chBox = document.getElementById('sup-challenges-list');
    const kbBox = document.getElementById('sup-kb-list');
    if (!chBox || !kbBox) return;

    const openList = (challenges || []).filter(c => c.status !== 'resolved');
    chBox.innerHTML = !openList.length
      ? '<div class="muted small">Nenhum desafio pendente. Tudo resolvido!</div>'
      : openList.slice(0, 15).map(c =>
          `<div class="sup-challenge">` +
          `<div><strong>[${escHtml(c.module || 'geral')}]</strong> ${escHtml(c.question)}</div>` +
          `<div class="sup-fb-row">` +
          `<button type="button" class="sup-mini-btn ok" data-teach-ch="${escHtml(c.id)}">Ensinar resposta</button>` +
          `<button type="button" class="sup-mini-btn" data-dismiss-ch="${escHtml(c.id)}">Arquivar</button>` +
          `</div></div>`
        ).join('');

    kbBox.innerHTML = !learnedKb.length
      ? '<div class="muted small">Nenhuma solução personalizada ensinada ainda. Teste ensinar uma acima!</div>'
      : learnedKb.slice(0, 20).map(item =>
          `<div class="sup-kb-item">` +
          `<div><strong>[${escHtml(item.module || 'geral')}]</strong> ${escHtml(item.question)}</div>` +
          `<div class="small muted">${escHtml(item.answer.slice(0, 140))}</div>` +
          `<div class="sup-fb-row"><button type="button" class="sup-mini-btn danger" data-del-kb="${escHtml(item.id)}">Remover</button></div></div>`
        ).join('');
  }

  function switchTab(tab) {
    document.querySelectorAll('.sup-tab').forEach(b => b.classList.toggle('active', b.dataset.supTab === tab));
    document.querySelectorAll('.sup-view').forEach(v => { v.hidden = v.dataset.supView !== tab; });
    const form = document.getElementById('sup-chat-form');
    if (form) form.hidden = tab !== 'chat';
    if (tab === 'diag') runDiagnostics();
    if (tab === 'learn') renderLearnTab();
  }

  const UI_PREFS_KEY = 'infratools_support_ui_v1';
  function loadUiPrefs() {
    try {
      const parsed = JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}');
      return {
        hidden: Boolean(parsed?.hidden),
        x: Number.isFinite(parsed?.x) ? parsed.x : null,
        y: Number.isFinite(parsed?.y) ? parsed.y : null
      };
    } catch (_) {
      return { hidden: false, x: null, y: null };
    }
  }
  function saveUiPrefs(prefs) {
    try { localStorage.setItem(UI_PREFS_KEY, JSON.stringify(prefs)); } catch (_) {}
  }

  function mountWidget() {
    if (document.getElementById('sup-fab')) return;
    const ctx = getUserContext();
    const uiPrefs = loadUiPrefs();

    const fab = document.createElement('div');
    fab.id = 'sup-fab';
    fab.role = 'button';
    fab.tabIndex = 0;
    fab.className = 'sup-fab';
    fab.setAttribute('aria-label', 'Abrir assistente de suporte autônomo (arraste para mover)');
    fab.title = 'Clique para abrir · Arraste para mover pela tela';
    fab.innerHTML =
      `<span>💬 Suporte</span>` +
      `<span id="sup-fab-badge" class="sup-fab-badge" hidden>0</span>` +
      `<button type="button" class="sup-fab-hide" id="sup-fab-hide" aria-label="Ocultar botão de suporte" title="Ocultar suporte">−</button>`;

    const restoreTab = document.createElement('button');
    restoreTab.id = 'sup-restore-tab';
    restoreTab.type = 'button';
    restoreTab.className = 'sup-restore-tab';
    restoreTab.setAttribute('aria-label', 'Mostrar botão de suporte');
    restoreTab.title = 'Mostrar Suporte';
    restoreTab.textContent = '💬';
    restoreTab.hidden = !uiPrefs.hidden;

    const panel = document.createElement('section');
    panel.id = 'sup-panel';
    panel.className = 'sup-panel';
    panel.hidden = true;
    panel.innerHTML = `
      <header class="sup-head">
        <div class="sup-head-title">
          <strong>Assistente de Suporte</strong>
          <small id="sup-head-sub">Modo Demo</small>
        </div>
        <div class="sup-head-actions">
          <button type="button" class="sup-close" id="sup-hide-from-panel" aria-label="Ocultar suporte da tela" title="Ocultar suporte">−</button>
          <button type="button" class="sup-close" id="sup-close" aria-label="Fechar suporte" title="Fechar janela">×</button>
        </div>
      </header>
      <div class="sup-tabs" role="tablist">
        <button type="button" class="sup-tab active" data-sup-tab="chat">💬 Tirar dúvida</button>
        <button type="button" class="sup-tab" data-sup-tab="diag">🩺 Diagnóstico</button>
        <button type="button" class="sup-tab" data-sup-tab="learn" id="sup-tab-learn" ${ctx.isManager ? '' : 'hidden'}>🧠 Aprender</button>
      </div>
      <div class="sup-body">
        <div class="sup-view" data-sup-view="chat">
          <div class="sup-chips" id="sup-chips"></div>
          <div class="sup-messages" id="sup-messages"></div>
        </div>
        <div class="sup-view" data-sup-view="diag" hidden>
          <div class="sup-card">
            <h4>Auto-diagnóstico do sistema</h4>
            <div class="sup-diag-list" id="sup-diag-list"></div>
            <div class="sup-fb-row">
              <button type="button" class="sup-mini-btn" id="sup-diag-rerun">↻ Testar novamente</button>
            </div>
          </div>
          <div class="sup-card">
            <h4>Escalar para o suporte técnico</h4>
            <div class="small muted">Copie o resumo técnico pronto para enviar ao suporte.</div>
            <button type="button" class="sup-mini-btn ok" id="sup-copy-ticket">📋 Copiar chamado pronto</button>
            <div id="sup-copy-feedback" class="sup-status-note" hidden></div>
          </div>
        </div>
        <div class="sup-view" data-sup-view="learn" hidden>
          <div class="sup-card">
            <h4>Ensinar nova solução ao Assistente</h4>
            <div class="sup-field">
              <label for="sup-learn-mod">Módulo</label>
              <select id="sup-learn-mod">
                <option value="geral">Geral</option>
                <option value="inspecoes">Inspeções POPs</option>
                <option value="frota">Frota</option>
                <option value="otdr">OTDR + OZmap</option>
                <option value="viabilidade">Viabilidade FTTH (Gestão)</option>
                <option value="ativos">Ativos (Gestão)</option>
                <option value="netbox">ETL NetBox (Gestão)</option>
              </select>
            </div>
            <div class="sup-field"><label for="sup-learn-q">Pergunta ou problema</label><input id="sup-learn-q" type="text" placeholder="Ex.: Como importar pasta do OTDR?"></div>
            <div class="sup-field"><label for="sup-learn-a">Solução oficial</label><textarea id="sup-learn-a" placeholder="Passos curtos para resolver..."></textarea></div>
            <div class="sup-field"><label for="sup-learn-kw">Palavras-chave</label><input id="sup-learn-kw" type="text" placeholder="Ex.: pasta, pdf, otdr"></div>
            <button type="button" class="sup-mini-btn ok" id="sup-learn-save">💾 Salvar aprendizado</button>
            <div id="sup-learn-status" class="sup-status-note" hidden></div>
          </div>
          <div class="sup-card"><h4>Desafios pendentes</h4><div id="sup-challenges-list"></div></div>
          <div class="sup-card"><h4>Soluções aprendidas</h4><div id="sup-kb-list"></div></div>
        </div>
      </div>
      <form class="sup-form" id="sup-chat-form">
        <input id="sup-input" type="text" placeholder="Digite sua dúvida em português simples..." autocomplete="off">
        <button type="submit">Enviar</button>
      </form>
    `;

    document.body.appendChild(fab);
    document.body.appendChild(restoreTab);
    document.body.appendChild(panel);
    appendMessage('bot', 'Olá! Sou o Assistente de Suporte do InfraTools. Pergunte sobre qualquer módulo ou teste ensinar novas soluções na aba Aprender.', { isWelcome: true });
    renderChips();
    updateBadges();

    function clampFabPosition(x, y) {
      const rect = fab.getBoundingClientRect();
      const w = rect.width || 135;
      const h = rect.height || 42;
      const maxX = Math.max(8, window.innerWidth - w - 8);
      const maxY = Math.max(8, window.innerHeight - h - 8);
      return { x: Math.min(Math.max(8, x), maxX), y: Math.min(Math.max(8, y), maxY) };
    }
    function positionPanelNearFab() {
      if (panel.hidden || window.innerWidth <= 600) {
        panel.style.left = ''; panel.style.top = ''; panel.style.right = ''; panel.style.bottom = '';
        return;
      }
      const fabRect = fab.getBoundingClientRect();
      const pw = Math.min(410, window.innerWidth - 24);
      const ph = Math.min(610, window.innerHeight - 104);
      let left = fabRect.right - pw;
      if (left < 12) left = fabRect.left;
      left = Math.min(Math.max(12, left), Math.max(12, window.innerWidth - pw - 12));
      let top = fabRect.top - ph - 12;
      if (top < 12) top = fabRect.bottom + 12;
      top = Math.min(Math.max(12, top), Math.max(12, window.innerHeight - ph - 12));
      panel.style.left = left + 'px'; panel.style.top = top + 'px';
      panel.style.right = 'auto'; panel.style.bottom = 'auto';
    }
    function applyFabPosition() {
      if (uiPrefs.x !== null && uiPrefs.y !== null) {
        const pos = clampFabPosition(uiPrefs.x, uiPrefs.y);
        uiPrefs.x = pos.x; uiPrefs.y = pos.y;
        fab.style.left = pos.x + 'px'; fab.style.top = pos.y + 'px';
        fab.style.right = 'auto'; fab.style.bottom = 'auto';
      }
      fab.hidden = uiPrefs.hidden;
      restoreTab.hidden = !uiPrefs.hidden;
      if (uiPrefs.hidden) panel.hidden = true;
      positionPanelNearFab();
    }
    function setSupportHidden(nextHidden) {
      uiPrefs.hidden = Boolean(nextHidden);
      saveUiPrefs(uiPrefs);
      applyFabPosition();
    }
    applyFabPosition();

    let dragState = null;
    let suppressNextClick = false;
    fab.addEventListener('pointerdown', ev => {
      if (ev.target.closest('#sup-fab-hide')) return;
      if (ev.button && ev.button !== 0) return;
      const rect = fab.getBoundingClientRect();
      dragState = { pointerId: ev.pointerId, startX: ev.clientX, startY: ev.clientY, origX: rect.left, origY: rect.top, moved: false };
      try { fab.setPointerCapture(ev.pointerId); } catch (_) {}
    });
    fab.addEventListener('pointermove', ev => {
      if (!dragState || ev.pointerId !== dragState.pointerId) return;
      const dx = ev.clientX - dragState.startX;
      const dy = ev.clientY - dragState.startY;
      if (!dragState.moved && Math.hypot(dx, dy) < 6) return;
      dragState.moved = true;
      fab.classList.add('dragging');
      const pos = clampFabPosition(dragState.origX + dx, dragState.origY + dy);
      uiPrefs.x = pos.x; uiPrefs.y = pos.y;
      fab.style.left = pos.x + 'px'; fab.style.top = pos.y + 'px';
      fab.style.right = 'auto'; fab.style.bottom = 'auto';
      positionPanelNearFab();
    });
    const finishDrag = ev => {
      if (!dragState || ev.pointerId !== dragState.pointerId) return;
      const wasMoved = dragState.moved;
      dragState = null;
      fab.classList.remove('dragging');
      try { fab.releasePointerCapture(ev.pointerId); } catch (_) {}
      if (wasMoved) { suppressNextClick = true; saveUiPrefs(uiPrefs); setTimeout(() => { suppressNextClick = false; }, 120); }
    };
    fab.addEventListener('pointerup', finishDrag);
    fab.addEventListener('pointercancel', finishDrag);
    window.addEventListener('resize', applyFabPosition);

    function togglePanel() {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) {
        const freshCtx = getUserContext();
        const learnTab = document.getElementById('sup-tab-learn');
        if (learnTab) learnTab.hidden = !freshCtx.isManager;
        renderChips();
        updateBadges();
        positionPanelNearFab();
        document.getElementById('sup-input')?.focus();
      }
    }

    fab.onclick = ev => {
      if (ev.target.closest('#sup-fab-hide')) { ev.stopPropagation(); setSupportHidden(true); return; }
      if (suppressNextClick) return;
      togglePanel();
    };
    fab.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); togglePanel(); } };
    restoreTab.onclick = () => setSupportHidden(false);
    document.getElementById('sup-hide-from-panel').onclick = () => setSupportHidden(true);
    document.getElementById('sup-close').onclick = () => { panel.hidden = true; };

    panel.addEventListener('click', ev => {
      const tabBtn = ev.target.closest('[data-sup-tab]');
      if (tabBtn) return switchTab(tabBtn.dataset.supTab);
      const chip = ev.target.closest('[data-sup-q]');
      if (chip) return handleAsk(chip.dataset.supQ);
      const teachBtn = ev.target.closest('[data-teach-ch]');
      if (teachBtn) {
        const ch = challenges.find(c => c.id === teachBtn.dataset.teachCh);
        if (ch) {
          editingChallengeId = ch.id;
          document.getElementById('sup-learn-mod').value = ch.module || 'geral';
          document.getElementById('sup-learn-q').value = ch.question || '';
          document.getElementById('sup-learn-a').focus();
        }
        return;
      }
      const dismissBtn = ev.target.closest('[data-dismiss-ch]');
      if (dismissBtn) {
        const id = dismissBtn.dataset.dismissCh;
        challenges = challenges.map(c => c.id === id ? { ...c, status: 'resolved' } : c);
        saveLocalList(LOCAL_CHALLENGES_KEY, challenges);
        renderLearnTab();
        updateBadges();
        return;
      }
      const delBtn = ev.target.closest('[data-del-kb]');
      if (delBtn) {
        learnedKb = learnedKb.filter(i => i.id !== delBtn.dataset.delKb);
        saveLocalList(LOCAL_KB_KEY, learnedKb);
        renderLearnTab();
      }
    });

    document.getElementById('sup-chat-form').onsubmit = ev => {
      ev.preventDefault();
      const input = document.getElementById('sup-input');
      const val = input.value;
      input.value = '';
      handleAsk(val);
    };
    document.getElementById('sup-diag-rerun').onclick = runDiagnostics;
    document.getElementById('sup-copy-ticket').onclick = async () => {
      const packet = buildEscalationPacket({ userQuestion: lastUserQuestion, diagSummary: lastDiagSummary });
      const fb = document.getElementById('sup-copy-feedback');
      try { await navigator.clipboard.writeText(packet); fb.textContent = '✓ Chamado copiado!'; } catch (_) { window.prompt('Copie o chamado:', packet); fb.textContent = '✓ Chamado gerado.'; }
      fb.hidden = false;
    };
    document.getElementById('sup-learn-save').onclick = () => {
      const mod = document.getElementById('sup-learn-mod').value;
      const q = document.getElementById('sup-learn-q').value.trim();
      const a = document.getElementById('sup-learn-a').value.trim();
      const kw = document.getElementById('sup-learn-kw').value.trim();
      const st = document.getElementById('sup-learn-status');
      if (q.length < 4 || a.length < 6) { st.textContent = 'Preencha a pergunta e a solução.'; st.hidden = false; return; }
      learnedKb = [{ id: 'kb_' + Date.now().toString(36), module: mod, roleScope: ['viabilidade', 'ativos', 'netbox'].includes(mod) ? 'GESTAO' : 'ALL', question: q, answer: a, keywords: kw.split(',').map(s => s.trim()).filter(Boolean), createdAt: new Date().toISOString() }, ...learnedKb];
      if (editingChallengeId) challenges = challenges.map(c => c.id === editingChallengeId ? { ...c, status: 'resolved' } : c);
      saveLocalList(LOCAL_KB_KEY, learnedKb);
      saveLocalList(LOCAL_CHALLENGES_KEY, challenges);
      editingChallengeId = '';
      document.getElementById('sup-learn-q').value = '';
      document.getElementById('sup-learn-a').value = '';
      document.getElementById('sup-learn-kw').value = '';
      st.textContent = '✓ Salvo! O assistente já está usando essa nova solução.';
      st.hidden = false;
      renderLearnTab();
      updateBadges();
    };
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountWidget);
    else mountWidget();
  }
})();
