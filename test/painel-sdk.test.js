'use strict';
// Fase 4 do painel, P1: achar e carregar o Agent SDK sem rodar processo e sem dependencia
// declarada. Cada caso monta um SDK falso numa pasta temporaria e passa as pastas por parametro.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { acharSdk, carregarSdk } = require('../scripts/lib/painel-sdk');

const PACOTE = path.join('node_modules', '@anthropic-ai', 'claude-agent-sdk');

function base() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-sdk-'));
  const pastas = {
    raiz,
    plugin: path.join(raiz, 'plugin'),
    pessoal: path.join(raiz, 'casa', 'eu'),
    appdata: path.join(raiz, 'appdata'),
    prefixo: path.join(raiz, 'prefixo'),
  };
  for (const p of [pastas.plugin, pastas.pessoal, pastas.appdata, pastas.prefixo]) fs.mkdirSync(p, { recursive: true });
  return pastas;
}

// Grava um SDK falso em `pasta`. `pacote` e o package.json; `codigo`, o arquivo de entrada.
function sdkFalso(pasta, { pacote, entrada = 'sdk.mjs', codigo } = {}) {
  fs.mkdirSync(pasta, { recursive: true });
  const pj = pacote || { name: '@anthropic-ai/claude-agent-sdk', version: '9.9.9', type: 'module', main: entrada,
    exports: { '.': { types: './sdk.d.ts', default: './' + entrada } } };
  fs.writeFileSync(path.join(pasta, 'package.json'), JSON.stringify(pj));
  fs.writeFileSync(path.join(pasta, entrada), codigo || 'export function query() { return "falso"; }\n');
  return path.join(pasta, entrada);
}

function opcoes(p, extra = {}) {
  return { raizPlugin: p.plugin, pastaPessoal: p.pessoal, plataforma: 'linux', prefixoNode: p.prefixo, ...extra };
}

const NAO_INSTALADO = /n[aã]o instalado/;

test('a variavel com a pasta do pacote manda, antes do plugin', () => {
  const p = base();
  const daVariavel = sdkFalso(path.join(p.raiz, 'outro'));
  sdkFalso(path.join(p.plugin, PACOTE));
  assert.deepStrictEqual(acharSdk({ SWORN_PAINEL_SDK: path.join(p.raiz, 'outro') }, opcoes(p)), { caminho: daVariavel });
});

test('a variavel com o arquivo sdk.mjs vale como o arquivo de entrada', () => {
  const p = base();
  const arq = sdkFalso(path.join(p.raiz, 'outro'));
  assert.deepStrictEqual(acharSdk({ SWORN_PAINEL_SDK: arq }, opcoes(p)), { caminho: arq });
});

test('a variavel vazia conta como nao definida', () => {
  const p = base();
  const doPlugin = sdkFalso(path.join(p.plugin, PACOTE));
  assert.deepStrictEqual(acharSdk({ SWORN_PAINEL_SDK: '  ' }, opcoes(p)), { caminho: doPlugin });
});

test('a variavel com caminho que nao existe da o motivo e nao cai nos outros passos', () => {
  const p = base();
  sdkFalso(path.join(p.plugin, PACOTE));
  const falta = path.join(p.raiz, 'nao-existe');
  const r = acharSdk({ SWORN_PAINEL_SDK: falta }, opcoes(p));
  assert.ok(r.motivo.startsWith(`SWORN_PAINEL_SDK aponta para ${falta}, que não existe`), r.motivo);
  assert.match(r.motivo, /apague a variável/);
});

test('a variavel entre aspas vale sem as aspas', () => {
  const p = base();
  const arq = sdkFalso(path.join(p.raiz, 'com espaco'));
  assert.deepStrictEqual(acharSdk({ SWORN_PAINEL_SDK: '"' + path.join(p.raiz, 'com espaco') + '"' }, opcoes(p)), { caminho: arq });
});

test('a opcao undefined fica com o padrao', () => {
  const p = base();
  const doPlugin = sdkFalso(path.join(p.plugin, PACOTE));
  assert.deepStrictEqual(acharSdk({}, opcoes(p, { pastaPessoal: undefined, prefixoNode: undefined })), { caminho: doPlugin });
});

test('a pasta do plugin vem antes da pasta pessoal', () => {
  const p = base();
  const doPlugin = sdkFalso(path.join(p.plugin, PACOTE));
  sdkFalso(path.join(p.pessoal, PACOTE));
  assert.deepStrictEqual(acharSdk({}, opcoes(p)), { caminho: doPlugin });
});

test('a pasta pessoal vale quando o plugin nao tem', () => {
  const p = base();
  const daCasa = sdkFalso(path.join(p.pessoal, PACOTE));
  assert.deepStrictEqual(acharSdk({}, opcoes(p)), { caminho: daCasa });
});

test('a pasta acima da pessoal nao conta', () => {
  const p = base();
  sdkFalso(path.join(path.dirname(p.pessoal), PACOTE));
  sdkFalso(path.join(p.raiz, PACOTE));
  const r = acharSdk({}, opcoes(p));
  assert.ok(r.motivo && NAO_INSTALADO.test(r.motivo), JSON.stringify(r));
});

test('a raiz global fora do Windows e <prefixo>/lib/node_modules', () => {
  const p = base();
  const global = sdkFalso(path.join(p.prefixo, 'lib', PACOTE));
  assert.deepStrictEqual(acharSdk({}, opcoes(p)), { caminho: global });
});

test('a raiz global no Windows e %APPDATA%/npm/node_modules, e o prefixo nao conta', () => {
  const p = base();
  sdkFalso(path.join(p.prefixo, 'lib', PACOTE));
  const global = sdkFalso(path.join(p.appdata, 'npm', PACOTE));
  assert.deepStrictEqual(acharSdk({ APPDATA: p.appdata }, opcoes(p, { plataforma: 'win32' })), { caminho: global });
});

test('no Windows sem APPDATA o passo global e pulado', () => {
  const p = base();
  sdkFalso(path.join(p.prefixo, 'lib', PACOTE));
  const r = acharSdk({}, opcoes(p, { plataforma: 'win32' }));
  assert.ok(r.motivo && NAO_INSTALADO.test(r.motivo), JSON.stringify(r));
});

test('ausente em todo lugar: nao instalado', () => {
  const p = base();
  const r = acharSdk({}, opcoes(p));
  assert.ok(r.motivo && NAO_INSTALADO.test(r.motivo), JSON.stringify(r));
  assert.strictEqual(r.caminho, undefined);
});

test('o pacote so com exports["."].default acha a entrada por ele', () => {
  const p = base();
  const arq = sdkFalso(path.join(p.plugin, PACOTE), {
    entrada: 'so-default.mjs',
    pacote: { name: '@anthropic-ai/claude-agent-sdk', version: '0.3.332', exports: { '.': { default: './so-default.mjs' } } },
  });
  assert.deepStrictEqual(acharSdk({}, opcoes(p)), { caminho: arq });
});

test('sem exports, o main vale', () => {
  const p = base();
  const arq = sdkFalso(path.join(p.plugin, PACOTE), {
    entrada: 'principal.mjs',
    pacote: { name: '@anthropic-ai/claude-agent-sdk', version: '1.0.0', main: 'principal.mjs' },
  });
  assert.deepStrictEqual(acharSdk({}, opcoes(p)), { caminho: arq });
});

test('a pasta quebrada nao esconde o SDK bom do passo seguinte', () => {
  const p = base();
  fs.mkdirSync(path.join(p.plugin, PACOTE), { recursive: true });
  const daCasa = sdkFalso(path.join(p.pessoal, PACOTE));
  assert.deepStrictEqual(acharSdk({}, opcoes(p)), { caminho: daCasa });
});

test('so a pasta quebrada: o motivo dela, com o caminho e como reinstalar', () => {
  const p = base();
  fs.mkdirSync(path.join(p.plugin, PACOTE), { recursive: true });
  const r = acharSdk({}, opcoes(p));
  assert.match(r.motivo, /package\.json/);
  assert.ok(r.motivo.includes(path.join(p.plugin, PACOTE)), r.motivo);
  assert.match(r.motivo, /npm install -g/);
});

test('duas pastas quebradas: vale o motivo da primeira na ordem da busca', () => {
  const p = base();
  fs.mkdirSync(path.join(p.plugin, PACOTE), { recursive: true });
  sdkFalso(path.join(p.pessoal, PACOTE), { pacote: { name: 'x', version: '1.0.0' } });
  const r = acharSdk({}, opcoes(p));
  assert.ok(r.motivo.includes(path.join(p.plugin, PACOTE)), r.motivo);
  assert.match(r.motivo, /package\.json legível/);
});

test('o package.json sem entrada da motivo', () => {
  const p = base();
  sdkFalso(path.join(p.plugin, PACOTE), { pacote: { name: 'x', version: '1.0.0' } });
  const r = acharSdk({}, opcoes(p));
  assert.ok(r.motivo && /qual arquivo carregar/.test(r.motivo), JSON.stringify(r));
});

test('a entrada que o package.json diz e nao existe da motivo', () => {
  const p = base();
  const pasta = path.join(p.plugin, PACOTE);
  sdkFalso(pasta, { pacote: { name: 'x', version: '1.0.0', main: 'sumiu.mjs' } });
  const r = acharSdk({}, opcoes(p));
  assert.ok(r.motivo && /sumiu\.mjs/.test(r.motivo), JSON.stringify(r));
});

test('a entrada que sai da pasta do pacote nao vale', () => {
  const p = base();
  sdkFalso(path.join(p.raiz, 'fora'), { entrada: 'fora.mjs' });
  sdkFalso(path.join(p.plugin, PACOTE), { pacote: { name: 'x', version: '1.0.0', main: '../../../../fora/fora.mjs' } });
  const r = acharSdk({}, opcoes(p));
  assert.ok(r.motivo && /fora da pasta/.test(r.motivo), JSON.stringify(r));
});

test('a entrada com nome que comeca em .. dentro do pacote vale', () => {
  const p = base();
  const arq = sdkFalso(path.join(p.plugin, PACOTE), { entrada: '..sdk.mjs',
    pacote: { name: 'x', version: '1.0.0', main: '..sdk.mjs' } });
  assert.deepStrictEqual(acharSdk({}, opcoes(p)), { caminho: arq });
});

test('o exports so com import acha a entrada', () => {
  const p = base();
  const arq = sdkFalso(path.join(p.plugin, PACOTE), { entrada: 'imp.mjs',
    pacote: { name: 'x', version: '1.0.0', exports: { '.': { import: './imp.mjs' } } } });
  assert.deepStrictEqual(acharSdk({}, opcoes(p)), { caminho: arq });
});

test('as opcoes padrao nao quebram: devolve caminho ou motivo', () => {
  const r = acharSdk({ SWORN_PAINEL_SDK: '' });
  assert.ok(typeof r.caminho === 'string' || typeof r.motivo === 'string', JSON.stringify(r));
});

test('carregar o SDK falso devolve o modulo com a funcao query', async () => {
  const p = base();
  const arq = sdkFalso(path.join(p.plugin, PACOTE));
  const r = await carregarSdk(arq);
  assert.strictEqual(typeof r.modulo.query, 'function');
  assert.strictEqual(r.modulo.query(), 'falso');
});

test('o modulo sem query da o motivo com a versao', async () => {
  const p = base();
  const arq = sdkFalso(path.join(p.plugin, PACOTE), { codigo: 'export const outra = 1;\n' });
  const r = await carregarSdk(arq);
  assert.match(r.motivo, /versão 9\.9\.9/);
  assert.match(r.motivo, /antigo demais/);
  assert.ok(r.motivo.includes(arq), r.motivo);
  assert.match(r.motivo, /atualize com npm install -g \S+$/, 'atualizar e so o npm: a variavel nao atualiza nada');
});

test('a versao vem do package.json da raiz do pacote, com a entrada numa subpasta', async () => {
  const p = base();
  const pasta = path.join(p.plugin, PACOTE);
  sdkFalso(pasta, { entrada: 'x.mjs', pacote: { name: 'x', version: '4.5.6', main: 'dist/sdk.mjs' } });
  fs.mkdirSync(path.join(pasta, 'dist'));
  fs.writeFileSync(path.join(pasta, 'dist', 'sdk.mjs'), 'export const outra = 1;\n');
  const achado = acharSdk({}, opcoes(p));
  assert.strictEqual(achado.caminho, path.join(pasta, 'dist', 'sdk.mjs'));
  assert.match((await carregarSdk(achado.caminho)).motivo, /versão 4\.5\.6/);
});

test('o import que falha da o motivo com a mensagem', async () => {
  const p = base();
  const arq = sdkFalso(path.join(p.plugin, PACOTE), { codigo: 'throw new Error("quebrou de proposito.");\n' });
  const r = await carregarSdk(arq);
  assert.match(r.motivo, /não carregou: o Node achou o arquivo, mas não conseguiu importá-lo\. Reinstale com npm install -g \S+\./);
  assert.ok(r.motivo.endsWith(' (detalhe do Node: quebrou de proposito)'), 'o texto cru do Node so no fim, sem o ponto final: ' + r.motivo);
  assert.ok(r.motivo.includes(arq), r.motivo);
  assert.match(r.motivo, /npm install -g/);
});
