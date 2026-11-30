// Gera pacote estático pronto para Cloudflare Pages, Firebase Hosting, Netlify, Nginx ou GitHub Pages.
// Uso: node tools/build-static.cjs [--skip-prices] [diretorio-saida]
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const skipPrices = args.includes('--skip-prices');
const outArg = args.find(a => !a.startsWith('--'));
const outDir = path.resolve(root, outArg || 'dist');
const publicDir = path.join(root, 'public');

if (!skipPrices) {
  console.log('Atualizando referências públicas FTTx (com fallback para catálogo anterior)...');
  const res = spawnSync(process.execPath, [path.join(__dirname, 'refresh-fttx-prices.cjs'), '--previous'], {
    cwd: root,
    stdio: 'inherit'
  });
  if (res.status !== 0) {
    console.warn('Aviso: atualização online de preços FTTx falhou; mantendo public/fttx-prices.json existente.');
  }
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.cpSync(publicDir, outDir, { recursive: true });

const prep = spawnSync(process.execPath, [path.join(__dirname, 'prepare-pages.cjs'), outDir], {
  cwd: root,
  stdio: 'inherit'
});
if (prep.status !== 0) process.exit(prep.status || 1);

console.log('Build estático concluído em: ' + outDir);
