# InfraTools — Telecom Ops Suite (Demo Interativa)

![Zero Framework](https://img.shields.io/badge/Frontend-Vanilla%20JS%20%2B%20PWA-1f6feb?style=flat-square)
![Offline First](https://img.shields.io/badge/Arquitetura-Offline--First%20(IndexedDB%20%2B%20SW)-128356?style=flat-square)
![Tests](https://img.shields.io/badge/Testes-Node%20Test%20Runner-b90018?style=flat-square)
![License](https://img.shields.io/badge/Modo-Portf%C3%B3lio%20%2F%20Demo%20Interativa-4b596b?style=flat-square)

Plataforma web **offline-first (PWA)** para operação e manutenção (O&M) de infraestrutura de telecomunicações: **inspeções preventivas de POPs**, **dashboard executivo de ativos críticos**, **engenharia e levantamento de materiais FTTx** e **gestão de frota técnica**.

> **Sobre esta versão pública:** este repositório é a **versão demonstrativa de portfólio**, 100% sanitizada (sem dados, marcas ou endpoints corporativos). Um backend simulado em memória/`localStorage` ([`public/demo-backend.js`](public/demo-backend.js)) permite testar **todos os fluxos reais com 1 clique** como **Gestor** ou **Técnico de Campo**.

---

## Principais Funcionalidades

### 1. Inspeções Preventivas de POPs (Offline-First)
- **Funcionamento offline completo:** rascunhos, checklists (`C / NC / NA / NV`), medições de climatização/retificadoras/baterias e evidências fotográficas ficam armazenados em **IndexedDB + Service Worker**, com fila de sincronização automática ao reconectar.
- **Regras de governança e SLA:** periodicidade automática por criticidade (**45 dias** Alta/Crítica, **90 dias** Média) e exclusão automática de POPs **SWAP** no seletor, cronograma e backend.
- **Pré-carga de inventário do POP:** ao selecionar a estação, os equipamentos cadastrados são carregados para conferência rápida em campo.
- **Relatório técnico em PDF** gerado diretamente no navegador com `pdf-lib`.

### 2. Dashboard Executivo de Ativos
- Consolidação de **4 frentes de infraestrutura** (*Ativos de Rede/TI*, *Baterias Estacionárias*, *Sistemas Retificadores* e *Climatização*).
- **Indicadores de saúde operacional**, ranking de POPs críticos, alertas automáticos (ex.: retorno de ar-condicionado > 28 °C, baterias VRLA > 36 meses ou autonomia < 4h).
- **Matriz Comparativa Por POP**, **Radar de Qualidade Cadastral** (detecção de séries duplicadas e itens sem identificação), busca em tempo real, filtros cruzados por clique nos gráficos e **URL compartilhável com filtros**.
- Exportação em **Excel multi-abas (`.xlsx` com 5 abas)** via ExcelJS, **PDF Executivo** e **CSV seguro contra formula injection**.

### 3. Engenharia e Levantamento FTTx
- Cálculo automático de **Orçamento Óptico GPON / XGS-PON** (incluindo cascata desbalanceada) e dimensionamento de portas PON + CAPEX/porta.
- **Importação direta de arquivos KML/KMZ** (cabos por bitola, postes, CTOs comuns/ponta, CEO e CEP) com cálculo automático de ferragens, alças pré-formadas, olhais retos e conversão em embalagens de almoxarifado.
- **Catálogo com 92 referências públicas de preço em BRL** atualizado automaticamente via GitHub Actions (`tools/refresh-fttx-prices.cjs`), com exportação em PDF, Excel e CSV.

### 4. Gestão de Frota Técnica + Acessibilidade & Modo Escuro
- Controle de veículos, condutores com alerta de vencimento de CNH, checklists semanais, avarias e termos de entrega/devolução.
- **Dark Mode completo** sincronizado em tempo real entre o portal e iframes via `postMessage`.
- **Acessibilidade e produtividade:** skip-link, guia rápido contextual (`?`), atalhos de teclado (`/`, `Ctrl+K`, `Alt+1..5`, `Esc`) e suporte a `prefers-reduced-motion`.

---

## Arquitetura

```mermaid
flowchart LR
  User["Browser / Mobile PWA"] --> SW["Service Worker + Cache Versionado"]
  User --> UI["Portal SPA (Vanilla JS + CSS Modular)"]
  UI --> IDB["IndexedDB (Fotos + Rascunhos Offline)"]
  UI --> Export["pdf-lib & ExcelJS (PDF / XLSX Local)"]
  UI --> API["Camada RPC (google-sync.js / central.js)"]
  API --> Demo["demo-backend.js (Mock Stateful p/ Portfólio)"]
  API -. "Produção" .-> Prod["Google Apps Script + Sheets + Drive"]
  CI["GitHub Actions (Cron Diário)"] --> Prices["fttx-prices.json (92 refs BRL)"]
```

---

## Executar localmente

Requer apenas **Node.js 18+** (sem `npm install` obrigatório — zero dependências de runtime).

```bash
# 1. Gerar o pacote estático versionado em dist/
node tools/build-static.cjs --skip-prices

# 2. Subir um servidor local
npx serve dist
# ou com Python:
python -m http.server 8000 --directory dist
```

Abra `http://localhost:8000/` e clique em **"Entrar como Gestor (Demo)"** ou **"Entrar como Técnico de Campo (Demo)"**.

### Rodar os testes automatizados
```bash
node --test tests/*.test.cjs
```

---

## Destaques de Engenharia
- **Zero frameworks pesados:** carregamento instantâneo em conexões 3G/4G de campo.
- **Segurança defensiva:** neutralização de CSV/Excel Formula Injection, controle de acesso por perfil (RBAC Gestão vs Operação) e isolamento de sessão ao trocar de conta.
- **Pipeline de build agnóstico:** `tools/build-static.cjs` produz um artefato estático pronto para **GitHub Pages**, **Cloudflare Pages**, **Firebase Hosting** ou **Nginx**.
