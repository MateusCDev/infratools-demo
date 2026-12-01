'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const support = require('../public/support-assistant.js');

test('Suporte Demo: busca semântica encontra ajuda do OTDR e respeita perfil Operação vs Gestão', () => {
  const opOtdr = support.scoreLocalKb('como subir pasta de pdfs no otdr', 'otdr', 'OPERACAO', []);
  assert.ok(opOtdr);
  assert.equal(opOtdr.item.id, 'bi_otdr_pasta_pdf');

  const opNetbox = support.scoreLocalKb('como usar etl netbox sem zip', 'central', 'OPERACAO', []);
  assert.ok(!opNetbox || opNetbox.item.roleScope !== 'GESTAO');

  const mgrNetbox = support.scoreLocalKb('como usar etl netbox sem zip', 'netbox', 'GESTAO', []);
  assert.ok(mgrNetbox);
  assert.equal(mgrNetbox.item.id, 'bi_netbox_etl');
});

test('Suporte Demo: aprendizado contínuo prioriza solução ensinada', () => {
  const learned = [
    {
      id: 'kb_demo_1',
      module: 'inspecoes',
      roleScope: 'ALL',
      question: 'Como exportar checklist do POP em PDF',
      answer: 'Clique em Gerar PDF no rodapé do formulário.',
      keywords: ['exportar', 'checklist', 'pdf']
    }
  ];
  const hit = support.scoreLocalKb('exportar checklist pdf', 'inspecoes', 'OPERACAO', learned);
  assert.ok(hit);
  assert.equal(hit.item.id, 'kb_demo_1');
  assert.equal(hit.item._learned, true);
});
