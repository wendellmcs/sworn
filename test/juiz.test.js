'use strict';
// D972: o inspetor da revisao cega roda sempre no modelo do agents/inspector.md; o gancho so corrige o `model` do despacho
// que pede outro, pelo updatedInput, e so do sworn:inspector. F4e: o mesmo gancho da a todo agente, do sworn ou
// de fora dele (G4e parte 5), o guia do modelo que vai roda-lo: D945/D946, no Claude Code com a sessao, guardado para a
// abertura do subagente (abrir-subagente.js); pela ponte ou sem o estado da sessao, no fim do `prompt`.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const comum = require('./lib/comum.js');

const lib = require('../scripts/lib/juiz.js');
const GANCHO = path.join(__dirname, '..', 'scripts', 'portao-juiz.js');

function pasta(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-juiz-'));
  try { return fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function transcricao(dir, modelos) {
  const linhas = [JSON.stringify({ type: 'user', message: { content: 'oi' } })].concat(modelos.map(function (m) {
    return JSON.stringify({ type: 'assistant', message: { model: m, content: [] } });
  }));
  const arquivo = path.join(dir, 'sessao.jsonl');
  fs.writeFileSync(arquivo, linhas.join('\n') + '\n');
  return arquivo;
}

// F1g (s372): no processo do teste (comum.ganchoComoProcesso), com o ambiente do teste, como o spawnSync herdava; o
// gancho que falha e libera volta com status 1, e o assert o pega. G4e parte 5: sem as variaveis do modelo do subagente
// da maquina, e com a pasta do usuario numa pasta do teste; `env` acrescenta ou tira (undefined) variaveis
// o ambiente da maquina fora do teste: o modelo do subagente, a configuracao do usuario e a ponte (com SWORN_PONTE o
// guia vai no pedido); o caso que quer a ponte a passa no env
function isolamento(dir) {
  return { CLAUDE_CODE_SUBAGENT_MODEL: undefined, CLAUDE_CODE_SUBAGENT_MODEL_FORCE: undefined,
    CLAUDE_CONFIG_DIR: path.join(dir, 'config-do-usuario'), SWORN_PONTE: undefined };
}
function gancho(dir, entrada, env) {
  const isolado = isolamento(dir);
  const r = comum.ganchoComoProcesso(GANCHO, Object.assign({ cwd: dir }, entrada),
    { cwd: dir, env: Object.assign({}, process.env, isolado, env) });
  assert.strictEqual(r.status, 0, r.stderr);
  return r.json;
}

test('D972 juiz: so o pedido de outro modelo conhecido volta ao do agente', () => {
  for (const p of [undefined, '', 'opus', 'Opus', 'claude-opus-4-1']) {
    assert.strictEqual(lib.modeloDoInspetor(p, 'opus'), null, 'ja vale o do agente: ' + p);
  }
  for (const p of ['haiku', 'sonnet', 'fable', 'claude-sonnet-5-5', 'inherit', 'Inherit']) {
    assert.strictEqual(lib.modeloDoInspetor(p, 'opus'), 'opus', p);
  }
  assert.strictEqual(lib.modeloDoInspetor('gpt-5', 'opus'), null, 'o modelo de outro harness fica como veio');
  assert.strictEqual(lib.modeloDoInspetor('haiku', null), null, 'sem o modelo do agente nao ha para onde voltar');
});

test('C3 juiz: o modelo da sessao e o da ultima resposta, sem a sintetica; sem arquivo, nao se sabe', () => {
  pasta(function (dir) {
    assert.strictEqual(lib.modeloDaSessao(transcricao(dir, ['claude-opus-5-5', 'claude-haiku-5-5', '<synthetic>'])),
      'haiku');
    assert.strictEqual(lib.modeloDaSessao(path.join(dir, 'nao-existe.jsonl')), '');
    assert.strictEqual(lib.modeloDaSessao(undefined), '');
    fs.writeFileSync(path.join(dir, 'cortada.jsonl'), '{"type":"assistant","message":{"mod\n');
    assert.strictEqual(lib.modeloDaSessao(path.join(dir, 'cortada.jsonl')), '', 'a linha cortada fica de fora');
  });
});

test('D972 juiz: o inspetor fica no modelo do agente em qualquer sessao e ronda, e a chave deixa o pedido como veio', () => {
  pasta(function (dir) {
    const despacho = function (sessao, input) {
      return gancho(dir, { tool_name: 'Agent', transcript_path: transcricao(dir, [sessao]),
        tool_input: Object.assign({ subagent_type: 'sworn:inspector', prompt: 'lente', description: 'x' }, input) });
    };
    const ronda2 = 'Verdicts folder: `' + dir + '/.claude/sworn/revisao/a.js/2/vereditos`';
    for (const sessao of ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-2']) {
      for (const prompt of ['lente', ronda2]) {
        // sem pedido: o model nem entra na chamada (a definicao vale), e o guia e o do Opus
        const limpo = despacho(sessao, { prompt }).hookSpecificOutput;
        assert.strictEqual(limpo.updatedInput.model, undefined, sessao);
        assert.ok(limpo.updatedInput.prompt.startsWith(prompt + '\n\nGuidance for claude-opus-5-6 '), limpo.updatedInput.prompt);
        assert.strictEqual(limpo.updatedInput.description, 'x', 'o resto do pedido segue igual');
        assert.strictEqual(limpo.permissionDecision, undefined, 'o gancho nao decide permissao');
        assert.strictEqual(despacho(sessao, { prompt, model: 'sonnet' }).hookSpecificOutput.updatedInput.model, 'opus');
      }
    }
    // fora do Claude Code o inspetor se chama sworn-inspector; sem prompt, so o guia, sem "undefined"
    const fora = despacho('claude-haiku-5-5', { subagent_type: 'sworn-inspector', prompt: undefined, model: 'haiku' })
      .hookSpecificOutput.updatedInput;
    assert.strictEqual(fora.model, 'opus');
    assert.match(fora.prompt, /^Guidance for claude-opus-5-6 /);
    assert.ok(!/undefined/.test(fora.prompt));
    // outro agente nao muda de modelo (so leva o guia do dele, G4e parte 5)
    const outro = despacho('claude-haiku-5-5', { subagent_type: 'general-purpose', model: 'haiku' }).hookSpecificOutput;
    assert.strictEqual(outro.updatedInput.model, 'haiku');
    // a chave deixa o pedido como veio; o guia do modelo que vai rodar segue
    fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
    const chaves = (c) => fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), JSON.stringify(c));
    chaves({ juizAcima: false });
    const solto = despacho('claude-opus-5-5', { model: 'sonnet' }).hookSpecificOutput.updatedInput;
    assert.strictEqual(solto.model, 'sonnet');
    assert.match(solto.prompt, /Guidance for claude-sonnet-5-6 /);
    // as duas chaves desligadas: passa como veio
    chaves({ juizAcima: false, guiaDoModelo: false });
    assert.strictEqual(despacho('claude-opus-5-5', { model: 'sonnet' }), null);
  });
});

// F4e: todo agente, do sworn ou de fora dele, leva no fim do pedido o guia oficial do modelo que vai roda-lo
test('F4e juiz: o gancho poe no pedido de cada agente, do sworn ou de fora, o guia do modelo que vai rodar', () => {
  pasta(function (dir) {
    const opus = transcricao(dir, ['claude-opus-5-5']);
    const ag = function (tipo, model) {
      const entrada = { tool_name: 'Agent', transcript_path: opus,
        tool_input: { subagent_type: tipo, prompt: 'tarefa', description: 'x' } };
      if (model) entrada.tool_input.model = model;
      return gancho(dir, entrada);
    };
    const saida = function (r) { return r.hookSpecificOutput.updatedInput; };
    // o inspetor sem pedido roda no modelo do agents/inspector.md e leva o guia dele
    const i = ag('sworn:inspector');
    assert.strictEqual(saida(i).model, undefined);
    assert.ok(saida(i).prompt.startsWith('tarefa\n\nGuidance for claude-opus-5-6 '), saida(i).prompt);
    assert.strictEqual(i.hookSpecificOutput.permissionDecision, undefined, 'o gancho nao decide permissao');
    // o leitor pedido no Haiku leva o guia do Haiku, e o modelo fica
    const leitorHaiku = saida(ag('sworn:reader', 'haiku'));
    assert.strictEqual(leitorHaiku.model, 'haiku');
    assert.match(leitorHaiku.prompt, /Guidance for claude-haiku-5-5 /);
    // sem pedido, o reader nao declara modelo: herda a sessao
    assert.match(saida(ag('sworn:reader')).prompt, /Guidance for claude-opus-5-6 /);
    assert.match(saida(ag('sworn:reader', 'inherit')).prompt, /Guidance for claude-opus-5-6 /);
    // fora do Claude Code o agente se chama sworn-<nome>
    assert.match(saida(ag('sworn-reader', 'sonnet')).prompt, /Guidance for claude-sonnet-5-6 /);
    // agente de fora do sworn tambem leva o guia (G4e parte 5); modelo de fora ou nome torto: passa como veio
    assert.match(saida(ag('general-purpose', 'opus')).prompt, /Guidance for claude-opus-5-6 /);
    assert.strictEqual(ag('sworn:reader', 'gpt-5'), null);
    assert.strictEqual(ag('sworn:../../x', 'opus'), null);
    // o pedido reenviado como o gancho o reescreveu passa como veio: o guia nao entra duas vezes
    assert.strictEqual(gancho(dir, { tool_name: 'Agent', transcript_path: opus, tool_input: saida(i) }), null);
    // "guiaDoModelo": false desliga o guia; a correcao do modelo do inspetor segue
    fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), JSON.stringify({ guiaDoModelo: false }));
    assert.deepStrictEqual(saida(ag('sworn:inspector', 'sonnet')), { subagent_type: 'sworn:inspector', prompt: 'tarefa',
      description: 'x', model: 'opus' });
    assert.strictEqual(ag('sworn:reader', 'haiku'), null);
  });
});

// G4e parte 5: o guia tambem no agente de fora do sworn. O modelo que vai roda-lo segue a ordem da doc oficial dos
// subagentes: o `model` do despacho, o da definicao (do projeto, depois do usuario, depois o embutido), a variavel
// CLAUDE_CODE_SUBAGENT_MODEL, a sessao; a variavel forcada vale sobre tudo. Sem definicao achada, so o pedido ou a
// forcada dizem.
test('G4e juiz: o agente de fora do sworn leva o guia do modelo que a ordem oficial escolhe', () => {
  pasta(function (dir) {
    const opus = transcricao(dir, ['claude-opus-5-5']);
    const agente = function (pastaDele, arquivo, frente) {
      fs.mkdirSync(pastaDele, { recursive: true });
      fs.writeFileSync(path.join(pastaDele, arquivo), '---\n' + frente + '\n---\nfaz uma coisa\n');
    };
    const doProjeto = path.join(dir, '.claude', 'agents');
    const doUsuario = path.join(dir, 'config-do-usuario', 'agents');
    const despacho = function (tipo, model, env, cwd) {
      const entrada = { tool_name: 'Agent', transcript_path: opus, tool_input: { prompt: 'tarefa', description: 'x' } };
      if (tipo !== undefined) entrada.tool_input.subagent_type = tipo;
      if (model) entrada.tool_input.model = model;
      if (cwd) entrada.cwd = cwd;
      return gancho(dir, entrada, env);
    };
    // a familia do guia que entrou: null quando o gancho deixa passar como veio
    const ag = function (tipo, model, env, cwd) {
      const r = despacho(tipo, model, env, cwd);
      if (r === null) return null;
      const m = /\n\nGuidance for claude-([a-z]+)-/.exec(r.hookSpecificOutput.updatedInput.prompt);
      return m ? m[1] : 'sem guia';
    };
    const VAR = 'CLAUDE_CODE_SUBAGENT_MODEL';
    const FORCA = 'CLAUDE_CODE_SUBAGENT_MODEL_FORCE';
    const variavel = function (m, f) { const e = {}; e[VAR] = m; if (f) e[FORCA] = f; return e; };
    // os embutidos: o de uso geral segue a variavel e a sessao; Explore e Plan herdam a sessao, so a forcada os muda
    assert.strictEqual(ag('general-purpose'), 'opus');
    assert.strictEqual(ag(undefined), 'opus', 'sem tipo e o de uso geral');
    assert.strictEqual(ag(''), 'opus', 'tipo vazio e o de uso geral');
    assert.strictEqual(ag('claude'), 'opus');
    assert.strictEqual(ag('general-purpose', undefined, variavel('haiku')), 'haiku');
    assert.strictEqual(ag('general-purpose', 'sonnet', variavel('haiku')), 'sonnet', 'o pedido vale sobre a variavel');
    assert.strictEqual(ag('Explore', undefined, variavel('haiku')), 'opus');
    assert.strictEqual(ag('Explore', undefined, variavel('haiku', '1')), 'haiku');
    assert.strictEqual(ag('Explore', 'sonnet'), 'sonnet');
    assert.strictEqual(ag('Plan', undefined, variavel('sonnet')), 'opus');
    assert.strictEqual(ag('claude-code-guide'), 'haiku');
    assert.strictEqual(ag('web-fetch', undefined, variavel('sonnet')), 'haiku');
    assert.strictEqual(ag('statusline-setup'), 'sonnet');
    // o gancho so poe o guia: nao poe model nem troca o tipo
    const geral = despacho('general-purpose').hookSpecificOutput.updatedInput;
    assert.strictEqual(geral.model, undefined);
    assert.strictEqual(geral.subagent_type, 'general-purpose');
    assert.strictEqual(despacho(undefined).hookSpecificOutput.updatedInput.subagent_type, undefined);
    // o agente do projeto, pelo name do frontmatter (nao pelo nome do arquivo)
    agente(doProjeto, 'revisor.md', 'name: revisor-de-texto\nmodel: sonnet');
    agente(doProjeto, 'herdeiro.md', 'name: herdeiro\nmodel: inherit');
    agente(doProjeto, 'solto.md', 'name: solto');
    assert.strictEqual(ag('revisor-de-texto', undefined, variavel('haiku')), 'sonnet');
    assert.strictEqual(ag('revisor'), null, 'o nome do arquivo nao e o do agente');
    assert.strictEqual(ag('herdeiro', undefined, variavel('haiku')), 'opus', 'o inherit da definicao vale sobre a variavel');
    assert.strictEqual(ag('solto'), 'opus');
    assert.strictEqual(ag('solto', undefined, variavel('haiku')), 'haiku');
    assert.strictEqual(ag('revisor-de-texto', undefined, variavel('haiku', 'true')), 'haiku', 'a forcada vale sobre a definicao');
    // o do usuario (CLAUDE_CONFIG_DIR/agents); com o mesmo nome no projeto, vale o do projeto
    agente(doUsuario, 'pessoal.md', 'name: pessoal\nmodel: haiku');
    agente(doUsuario, 'outro-revisor.md', 'name: revisor-de-texto\nmodel: haiku');
    assert.strictEqual(ag('pessoal'), 'haiku');
    assert.strictEqual(ag('revisor-de-texto'), 'sonnet');
    // agente do projeto com o nome de um embutido vale sobre o embutido
    agente(doProjeto, 'meu-plan.md', 'name: Plan\nmodel: haiku');
    assert.strictEqual(ag('Plan'), 'haiku');
    // sem CLAUDE_CONFIG_DIR, a pasta do usuario e a ~/.claude
    const casa = path.join(dir, 'casa');
    agente(path.join(casa, '.claude', 'agents'), 'de-casa.md', 'name: de-casa\nmodel: haiku');
    assert.strictEqual(ag('de-casa', undefined, { CLAUDE_CONFIG_DIR: undefined, HOME: casa, USERPROFILE: casa }), 'haiku');
    assert.strictEqual(ag('de-casa', undefined, { HOME: casa, USERPROFILE: casa }), null,
      'com CLAUDE_CONFIG_DIR, a ~/.claude nao entra');
    // sem definicao achada: so o pedido ou a forcada dizem o modelo
    assert.strictEqual(ag('desconhecido'), null);
    assert.strictEqual(ag('desconhecido', undefined, variavel('haiku')), null);
    assert.strictEqual(ag('desconhecido', 'haiku'), 'haiku');
    assert.strictEqual(ag('desconhecido', undefined, variavel('sonnet', 'on')), 'sonnet');
    assert.strictEqual(ag('outro:agente'), null, 'agente de outro plugin: a definicao nao se le');
    assert.strictEqual(ag('outro:agente', 'sonnet'), 'sonnet');
    // a bifurcacao (fork) roda no modelo e no contexto da sessao, que ja tem o guia: passa como veio
    assert.strictEqual(ag('fork', 'opus'), null);
    // nome torto passa como veio, com modelo ou sem
    assert.strictEqual(ag('../x', 'opus'), null);
    assert.strictEqual(ag('a b', 'opus'), null);
    assert.strictEqual(ag('-x', 'opus'), null);
    // os agentes do sworn tambem seguem a variavel, abaixo da definicao
    assert.strictEqual(ag('sworn:reader', undefined, variavel('haiku')), 'haiku');
    assert.strictEqual(ag('sworn:inspector', undefined, variavel('sonnet')), 'opus');
    const inspetor = despacho('sworn:inspector', 'haiku', variavel('sonnet', '1')).hookSpecificOutput.updatedInput;
    assert.strictEqual(inspetor.model, 'opus', 'a correcao do model segue');
    assert.match(inspetor.prompt, /\n\nGuidance for claude-sonnet-5-6 /, 'mas a forcada e o modelo que roda');
  });
  // pasta de agentes que nao se le: nao se sabe a definicao, e so o pedido diz o modelo
  pasta(function (dir) {
    const opus = transcricao(dir, ['claude-opus-5-5']);
    fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'agents'), 'nao e pasta');
    const r = function (tipo, model) {
      const entrada = { tool_name: 'Agent', transcript_path: opus, tool_input: { subagent_type: tipo, prompt: 'tarefa' } };
      if (model) entrada.tool_input.model = model;
      return gancho(dir, entrada);
    };
    assert.strictEqual(r('general-purpose'), null);
    assert.match(r('general-purpose', 'sonnet').hookSpecificOutput.updatedInput.prompt, /Guidance for claude-sonnet-5-6 /);
    fs.unlinkSync(path.join(dir, '.claude', 'agents'));
    fs.mkdirSync(path.join(dir, 'config-do-usuario'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'config-do-usuario', 'agents'), 'nao e pasta');
    assert.strictEqual(r('general-purpose'), null, 'a pasta do usuario tambem');
    // o arquivo de agente que nao se le pode ser o agente pedido (o name dele nao se sabe): nenhum se sabe
    fs.unlinkSync(path.join(dir, 'config-do-usuario', 'agents'));
    fs.mkdirSync(path.join(dir, '.claude', 'agents'));
    fs.writeFileSync(path.join(dir, '.claude', 'agents', 'travado.md'), '---\nname: travado\nmodel: haiku\n---\n');
    const ler = fs.readFileSync;
    fs.readFileSync = function (p) {
      if (/travado\.md$/.test(String(p))) { const e = new Error('EACCES: travado'); e.code = 'EACCES'; throw e; }
      return ler.apply(fs, arguments);
    };
    try {
      assert.strictEqual(r('travado'), null);
      assert.strictEqual(r('general-purpose'), null);
    } finally { fs.readFileSync = ler; }
    assert.match(r('travado').hookSpecificOutput.updatedInput.prompt, /Guidance for claude-haiku-5-5 /);
    assert.match(r('general-purpose').hookSpecificOutput.updatedInput.prompt, /Guidance for claude-opus-5-6 /);
  });
});

// D946: o tipo sem guia na abertura. O guia que sai do guardado (foi ao pedido, ou o guia esta desligado) conta como
// outra familia: dentro da janela do guardado anterior o tipo fica MISTO, e so depois dela a chave sai.
const MISTO = '*';
// JANELA_MS do scripts/portao-juiz.js: um guia guardado ha menos que isso pode ainda nao ter aberto
const JANELA = 30 * 1000;

// D945 (pedido 286, estudo A): no modo auto, o input que o gancho reescreve tira o veredito do modo auto da chamada e
// de todas as outras da mesma resposta (o modelo reenvia cada uma). No modo auto o gancho nao reescreve: o modelo do
// juiz sai numa negacao curta, so daquela chamada, e o guia do modelo fica no estado da sessao para o abrir-subagente.js
// leva-lo na abertura do subagente. Pela ponte, a reescrita de antes, sem guia guardado para a abertura. D946: fora do
// modo auto, no Claude Code, o guia tambem vai pela abertura (o teste D946, abaixo).
test('D945 juiz: no modo auto nao reescreve; nega o modelo errado do inspetor e guarda o guia para a abertura', () => {
  pasta(function (dir) {
    const tmp = path.join(dir, 'tmp');
    const env = { SWORN_TMP: tmp };
    const base = { tool_name: 'Agent', transcript_path: transcricao(dir, ['claude-haiku-5-5']), session_id: 'auto1',
      permission_mode: 'auto' };
    const despacho = (input, extra, mais) => gancho(dir, Object.assign({}, base, { tool_input: input }, extra),
      Object.assign({}, env, mais));
    const guardado = () => {
      const f = path.join(tmp, 'sworn', 'auto1.json');
      return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')).guiaDoSubagente || {}) : {};
    };
    const nega = despacho({ subagent_type: 'sworn:inspector', model: 'haiku', prompt: 'lente' });
    assert.strictEqual(nega.hookSpecificOutput.permissionDecision, 'deny', JSON.stringify(nega));
    assert.match(nega.hookSpecificOutput.permissionDecisionReason, /model: "opus"/);
    assert.match(nega.hookSpecificOutput.permissionDecisionReason, /modo auto/);
    assert.strictEqual(nega.hookSpecificOutput.updatedInput, undefined, 'no modo auto nada se reescreve');
    // D972: sem model (o despacho da skill) ou com o certo, passa como veio na primeira, sem negar, em toda ronda
    for (const input of [{}, { model: 'opus' }, { prompt: 'x /p/.claude/sworn/revisao/a.js/2/vereditos y' }]) {
      assert.strictEqual(despacho(Object.assign({ subagent_type: 'sworn:inspector', prompt: 'lente' }, input)), null);
    }
    assert.strictEqual(guardado()['sworn:inspector'], 'opus');
    // o agente que nao e o inspetor nunca nega: so guarda o guia do modelo que vai roda-lo
    assert.strictEqual(despacho({ subagent_type: 'general-purpose', prompt: 'x' }), null);
    assert.strictEqual(guardado()['general-purpose'], 'haiku');
    // pela ponte: a reescrita de antes, e o tipo fica sem guia na abertura (o subagente nao o leva duas vezes): MISTO,
    // porque o guardado do haiku acima ainda esta na janela
    const fora = despacho({ subagent_type: 'general-purpose', prompt: 'x' }, { permission_mode: 'default' },
      { SWORN_PONTE: '1' });
    assert.match(fora.hookSpecificOutput.updatedInput.prompt, /^x\n\nGuidance for claude-haiku-5-5 /);
    assert.strictEqual(guardado()['general-purpose'], MISTO);
    assert.strictEqual(guardado()['sworn:inspector'], 'opus', 'so o do tipo despachado muda');
    // o despacho que ja traz o guia no texto (o reenviado como o gancho o reescreveu) nao guarda outro
    assert.strictEqual(despacho({ subagent_type: 'general-purpose', prompt: fora.hookSpecificOutput.updatedInput.prompt }), null);
    assert.strictEqual(guardado()['general-purpose'], MISTO, 'o guia iria duas vezes');
    // as chaves do projeto valem no modo auto: sem a correcao nao nega; sem guia nada se guarda
    fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), JSON.stringify({ juizAcima: false, guiaDoModelo: false }));
    assert.strictEqual(despacho({ subagent_type: 'sworn:inspector', model: 'haiku', prompt: 'lente' }), null);
    assert.strictEqual(guardado()['sworn:inspector'], MISTO, 'sem o guia ligado, o tipo fica sem guia na abertura');
    // sem session_id no modo auto: nao reescreve nem guarda (o guia nao tem onde ficar)
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), '{}');
    const antes = fs.readdirSync(path.join(tmp, 'sworn')).sort();
    assert.strictEqual(gancho(dir, Object.assign({}, base, { session_id: undefined,
      tool_input: { subagent_type: 'general-purpose', prompt: 'x' } }), env), null);
    assert.deepStrictEqual(fs.readdirSync(path.join(tmp, 'sworn')).sort(), antes, 'nenhum estado de sessao sem nome');
    // revisao cega da D945: sem session_id o juiz ainda nega (so o guia precisa da sessao), e a negacao nao promete o
    // guia que nao vai chegar
    const semSessao = gancho(dir, Object.assign({}, base, { session_id: undefined,
      tool_input: { subagent_type: 'sworn:inspector', model: 'haiku', prompt: 'lente' } }), env);
    assert.strictEqual(semSessao.hookSpecificOutput.permissionDecision, 'deny', JSON.stringify(semSessao));
    assert.match(semSessao.hookSpecificOutput.permissionDecisionReason, /model: "opus"/);
    assert.doesNotMatch(semSessao.hookSpecificOutput.permissionDecisionReason, /guia/);
    assert.match(nega.hookSpecificOutput.permissionDecisionReason, /guia/, 'com a sessao e o guia, a negacao o anuncia');
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), JSON.stringify({ guiaDoModelo: false }));
    const semGuia = despacho({ subagent_type: 'sworn:inspector', model: 'haiku', prompt: 'lente' });
    assert.strictEqual(semGuia.hookSpecificOutput.permissionDecision, 'deny');
    assert.doesNotMatch(semGuia.hookSpecificOutput.permissionDecisionReason, /guia/, 'guiaDoModelo false: nada a prometer');
    // ronda 2: o estado da sessao que nao grava (aqui SWORN_TMP e um arquivo) nega sem prometer o guia que nao ficou
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), '{}');
    const arquivoNoLugar = path.join(dir, 'nao-e-pasta');
    fs.writeFileSync(arquivoNoLugar, '');
    const semGravar = gancho(dir, Object.assign({}, base, { session_id: 'falha1',
      tool_input: { subagent_type: 'sworn:inspector', model: 'haiku', prompt: 'lente' } }), { SWORN_TMP: arquivoNoLugar });
    assert.strictEqual(semGravar.hookSpecificOutput.permissionDecision, 'deny', JSON.stringify(semGravar));
    assert.doesNotMatch(semGravar.hookSpecificOutput.permissionDecisionReason, /guia/, 'o guia nao ficou guardado');
    // o nome de agente igual a um membro de Object.prototype nao e guia guardado: o despacho de sempre nao grava
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), '{}');
    assert.strictEqual(despacho({ subagent_type: 'toString', prompt: 'x' }, { session_id: 'proto1', permission_mode: 'default' }), null);
    assert.strictEqual(fs.existsSync(path.join(tmp, 'sworn', 'proto1.json')), false, 'nada a tirar, nada se grava');
  });
});

// D1033 (#72): o Claude Code 2.1.353 consertou o modo auto que recusava a chamada mudada por gancho. Dele em diante o
// modelo do inspetor volta a ser trocado pelo gancho, como fora do modo auto (o guia segue pela abertura, D946); antes
// dele, ou sem a versao na transcricao, a negacao da D945.
test('D1033 juiz: no modo auto do Claude Code 2.1.353 ou mais novo o modelo do inspetor volta pelo gancho; antes, nega', () => {
  pasta(function (dir) {
    const tmp = path.join(dir, 'tmp');
    const env = { SWORN_TMP: tmp };
    const comVersao = (versao) => {
      const arquivo = path.join(dir, 'sessao-' + versao + '.jsonl');
      fs.writeFileSync(arquivo, JSON.stringify({ type: 'user', version: versao, message: { content: 'oi' } }) + '\n' +
        JSON.stringify({ type: 'assistant', version: versao, message: { model: 'claude-haiku-5-5', content: [] } }) + '\n');
      return arquivo;
    };
    const despacho = (versao, sessao, input, mais) => gancho(dir, { tool_name: 'Agent', session_id: sessao,
      permission_mode: 'auto', transcript_path: comVersao(versao), tool_input: input }, Object.assign({}, env, mais));
    const guardado = (sessao) => {
      const f = path.join(tmp, 'sworn', sessao + '.json');
      return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')).guiaDoSubagente || {}) : {};
    };
    const errado = { subagent_type: 'sworn:inspector', model: 'haiku', prompt: 'lente', description: 'd' };
    for (const versao of ['2.1.353', '2.1.358', '2.2.0']) {
      const sessao = 'novo' + versao.replace(/\W/g, '');
      const r = despacho(versao, sessao, errado);
      assert.strictEqual(r.hookSpecificOutput.permissionDecision, undefined, versao + ': nada se nega: ' + JSON.stringify(r));
      assert.deepStrictEqual(r.hookSpecificOutput.updatedInput, Object.assign({}, errado, { model: 'opus' }),
        versao + ': so o modelo muda; o guia vai pela abertura');
      assert.strictEqual(guardado(sessao)['sworn:inspector'], 'opus');
      // o que ja vem certo passa calado, e o agente de fora so guarda o guia
      assert.strictEqual(despacho(versao, sessao, Object.assign({}, errado, { model: 'opus' })), null);
      assert.strictEqual(despacho(versao, sessao, { subagent_type: 'general-purpose', prompt: 'x' }), null);
      assert.strictEqual(guardado(sessao)['general-purpose'], 'haiku');
    }
    for (const versao of ['2.1.352', '2.1.296', 'ilegivel']) {
      const sessao = 'velho' + versao.replace(/\W/g, '');
      const r = despacho(versao, sessao, errado);
      assert.strictEqual(r.hookSpecificOutput.permissionDecision, 'deny', versao + ': ' + JSON.stringify(r));
      assert.match(r.hookSpecificOutput.permissionDecisionReason, /model: "opus"/);
      assert.match(r.hookSpecificOutput.permissionDecisionReason, /2\.1\.353/, 'diz de que versao em diante o sworn troca sozinho');
      assert.strictEqual(r.hookSpecificOutput.updatedInput, undefined, versao + ': nada se reescreve');
      assert.strictEqual(guardado(sessao)['sworn:inspector'], 'opus', 'o guia fica para a abertura');
    }
    // sem a sessao, no Claude Code consertado, o modelo e o guia vao no pedido (nao ha onde guardar)
    const semSessao = despacho('2.1.358', undefined, errado);
    assert.strictEqual(semSessao.hookSpecificOutput.updatedInput.model, 'opus');
    assert.match(semSessao.hookSpecificOutput.updatedInput.prompt, /^lente\n\nGuidance for claude-opus-5-6 /);
  });
});

// D946 (D944 estudo a, alavanca a1): o guia no fim do pedido ficava no contexto da conversa principal (~830 caracteres
// por despacho, arrastados por dezenas de chamadas). No Claude Code, com a sessao, ele vai pela abertura do subagente
// em todo modo, como no auto da D945; o pedido so muda pelo `model` do juiz. Pela ponte (Codex e OpenCode nao
// disparam SubagentStart) ou com o estado da sessao que nao grava, o guia segue no fim do pedido.
test('D946 juiz: fora do modo auto o guia vai pela abertura; pela ponte ou sem gravar, no pedido', () => {
  pasta(function (dir) {
    const tmp = path.join(dir, 'tmp');
    const base = { tool_name: 'Agent', transcript_path: transcricao(dir, ['claude-haiku-5-5']), session_id: 'pad1',
      permission_mode: 'default' };
    const despacho = (input, extra, env) => gancho(dir, Object.assign({}, base, { tool_input: input }, extra),
      Object.assign({ SWORN_TMP: tmp, SWORN_PONTE: undefined }, env));
    const guardado = (id) => {
      const f = path.join(tmp, 'sworn', (id || 'pad1') + '.json');
      return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')).guiaDoSubagente || {}) : {};
    };
    // o inspetor pedido noutro modelo: so o model muda; o pedido fica como veio e o guia do opus fica para a abertura
    const i = despacho({ subagent_type: 'sworn:inspector', model: 'sonnet', prompt: 'lente', description: 'x' });
    assert.deepStrictEqual(i.hookSpecificOutput.updatedInput,
      { subagent_type: 'sworn:inspector', prompt: 'lente', description: 'x', model: 'opus' });
    assert.strictEqual(i.hookSpecificOutput.permissionDecision, undefined, 'fora do modo auto nada se nega');
    assert.strictEqual(guardado()['sworn:inspector'], 'opus');
    // o agente que nao muda de modelo passa como veio, e o guia dele fica guardado
    assert.strictEqual(despacho({ subagent_type: 'general-purpose', prompt: 'x' }), null);
    assert.strictEqual(guardado()['general-purpose'], 'haiku');
    // o modo de permissao nao importa: o plano e o que aceita edicoes tambem
    assert.strictEqual(despacho({ subagent_type: 'sworn:reader', prompt: 'x' }, { permission_mode: 'plan' }), null);
    assert.strictEqual(guardado()['sworn:reader'], 'haiku');
    // pela ponte: o guia no fim do pedido, e o tipo sem guia na abertura (quem a dispara o levaria de
    // novo): MISTO enquanto o guardado do haiku acima esta na janela; passada ela, a chave sai
    const ponte = despacho({ subagent_type: 'general-purpose', prompt: 'x' }, {}, { SWORN_PONTE: '1' });
    assert.match(ponte.hookSpecificOutput.updatedInput.prompt, /^x\n\nGuidance for claude-haiku-5-5 /);
    assert.strictEqual(guardado()['general-purpose'], MISTO);
    const arq = path.join(tmp, 'sworn', 'pad1.json');
    const velho = JSON.parse(fs.readFileSync(arq, 'utf8'));
    velho.guiaQuando['sworn:reader'] = Date.now() - 2 * JANELA;
    fs.writeFileSync(arq, JSON.stringify(velho));
    assert.match(despacho({ subagent_type: 'sworn:reader', prompt: 'x' }, {}, { SWORN_PONTE: '1' }).hookSpecificOutput.updatedInput.prompt,
      /^x\n\nGuidance for claude-haiku-5-5 /);
    assert.strictEqual(guardado()['sworn:reader'], undefined, 'fora da janela o guardado do tipo sai');
    // o estado da sessao que nao grava (SWORN_TMP e um arquivo): o guia volta ao fim do pedido, nunca se perde
    const arquivoNoLugar = path.join(dir, 'nao-e-pasta');
    fs.writeFileSync(arquivoNoLugar, '');
    const semGravar = despacho({ subagent_type: 'sworn:inspector', model: 'sonnet', prompt: 'lente' }, { session_id: 'falha2' },
      { SWORN_TMP: arquivoNoLugar });
    assert.strictEqual(semGravar.hookSpecificOutput.updatedInput.model, 'opus');
    assert.match(semGravar.hookSpecificOutput.updatedInput.prompt, /^lente\n\nGuidance for claude-opus-5-6 /);
    // o pedido que ja traz o guia no texto nao guarda outro (o guia iria duas vezes)
    assert.strictEqual(despacho({ subagent_type: 'general-purpose', prompt: ponte.hookSpecificOutput.updatedInput.prompt }), null);
    assert.strictEqual(guardado()['general-purpose'], MISTO);
  });
});

// revisao cega da D946: a abertura (SubagentStart) so sabe o tipo do agente, nao o modelo. Dois despachos do mesmo
// tipo em modelos diferentes, um logo depois do outro (a mesma resposta), levariam os dois o guia do ultimo. Ali o tipo
// fica sem guia na abertura ("*") e o despacho novo leva o seu no pedido: nunca o guia de outro modelo. Passada a
// janela, o primeiro ja abriu, e o tipo volta a guardar.
test('D946 juiz: o mesmo tipo em outro modelo logo em seguida nao leva o guia trocado', () => {
  pasta(function (dir) {
    const tmp = path.join(dir, 'tmp');
    const base = { tool_name: 'Agent', transcript_path: transcricao(dir, ['claude-haiku-5-5']), session_id: 'mix1',
      permission_mode: 'default' };
    const despacho = (input, extra) => gancho(dir, Object.assign({}, base, { tool_input: input }, extra),
      { SWORN_TMP: tmp, SWORN_PONTE: undefined });
    const arq = path.join(tmp, 'sworn', 'mix1.json');
    const guardado = () => JSON.parse(fs.readFileSync(arq, 'utf8')).guiaDoSubagente || {};
    assert.strictEqual(despacho({ subagent_type: 'general-purpose', model: 'opus', prompt: 'x' }), null);
    assert.strictEqual(guardado()['general-purpose'], 'opus');
    // o segundo, em outro modelo, ainda dentro da janela: o guia dele no pedido, e o tipo sem guia na abertura
    const outro = despacho({ subagent_type: 'general-purpose', model: 'haiku', prompt: 'y' });
    assert.match(outro.hookSpecificOutput.updatedInput.prompt, /^y\n\nGuidance for claude-haiku-5-5 /);
    assert.strictEqual(guardado()['general-purpose'], MISTO, 'nenhum dos dois abre com o guia do outro');
    // um terceiro, de novo no primeiro modelo, ainda na janela: tambem no pedido
    const terceiro = despacho({ subagent_type: 'general-purpose', model: 'opus', prompt: 'z' });
    assert.match(terceiro.hookSpecificOutput.updatedInput.prompt, /^z\n\nGuidance for claude-opus-5-6 /);
    assert.strictEqual(guardado()['general-purpose'], MISTO);
    // o mesmo modelo de novo, na janela, nao mexe no guardado do mesmo tipo (o despacho de sempre nao trava o arquivo)
    assert.strictEqual(despacho({ subagent_type: 'sworn:reader', prompt: 'a' }), null);
    const antes = fs.statSync(arq).mtimeMs;
    assert.strictEqual(despacho({ subagent_type: 'sworn:reader', prompt: 'b' }), null);
    assert.strictEqual(fs.statSync(arq).mtimeMs, antes);
    // passada a janela (a hora gravada fica para tras), o tipo volta a guardar o guia
    const s = JSON.parse(fs.readFileSync(arq, 'utf8'));
    s.guiaQuando['general-purpose'] = Date.now() - 2 * JANELA;
    fs.writeFileSync(arq, JSON.stringify(s));
    assert.strictEqual(despacho({ subagent_type: 'general-purpose', model: 'haiku', prompt: 'w' }), null);
    assert.strictEqual(guardado()['general-purpose'], 'haiku');
    // o mesmo modelo de novo depois de meia janela (aqui, meia janela e mais 5 s) renova a hora: um despacho de outro modelo na mesma resposta (a
    // ronda 1 de um arquivo e a 2 de outro, minutos depois da primeira) ainda cai em MISTO
    const s2 = JSON.parse(fs.readFileSync(arq, 'utf8'));
    s2.guiaQuando['general-purpose'] = Date.now() - (JANELA / 2 + 5000);
    fs.writeFileSync(arq, JSON.stringify(s2));
    assert.strictEqual(despacho({ subagent_type: 'general-purpose', model: 'haiku', prompt: 'v' }), null);
    assert.ok(Date.now() - JSON.parse(fs.readFileSync(arq, 'utf8')).guiaQuando['general-purpose'] < JANELA / 2, 'a hora foi renovada');
  });
});

// D946 (revisao cega, ronda 2): os despachos da mesma resposta rodam o gancho em paralelo. A decisao do MISTO sai do
// estado relido dentro da trava: lido fora dela, os dois viam o tipo vazio, gravavam cada um a sua familia e tiravam o
// guia do pedido, e o ultimo a gravar vencia. Aqui a trava fica com o teste ate os dois processos terem lido o estado.
// Pendencia #46 e D1039: cada gancho espera a trava pelo prazo do estado.js, contado de quando chega a ela, e chega
// depois do spawn. Quem desiste grava sem a trava, e o ultimo vence ('opus'). Com a maquina carregada isso acontecia
// de dois jeitos: o timer do teste atrasava, ou o primeiro gancho demorava a gravar e o segundo desistia esperando
// por ele. Os dois casos tem a mesma marca: o gancho que desistiu durou o prazo inteiro. A rodada em que um dos dois
// durou o prazo nao prova nada e se repete, numa sessao nova. Limite: gancho que abre depois de a trava soltar roda
// depois do outro, o resultado e o mesmo MISTO e o teste passa sem exercitar a corrida (nunca reprova em falso).
test('D946 juiz: dois despachos em paralelo do mesmo tipo em modelos diferentes deixam o tipo em MISTO', async (t) => {
  const { spawn } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-juiz-'));
  try {
    const tmp = path.join(dir, 'tmp');
    fs.mkdirSync(path.join(tmp, 'sworn'), { recursive: true });
    // o mesmo isolamento do gancho(); o spawn deixa de fora a variavel com valor undefined
    const env = Object.assign({}, process.env, isolamento(dir), { SWORN_TMP: tmp, SWORN_PONTE: undefined });
    const transcript = transcricao(dir, ['claude-haiku-5-5']);
    const fonteDoEstado = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'lib', 'estado.js'), 'utf8');
    const PRAZO_DA_TRAVA = Number((/const PRAZO_TRAVA_MS = (\d+);/.exec(fonteDoEstado) || [])[1]);
    assert.ok(PRAZO_DA_TRAVA >= 1000, 'o prazo da trava saiu do estado.js: ' + PRAZO_DA_TRAVA);
    // a trava fica com o teste por 60% do prazo: os dois ja chegaram a ela (~0,1 s) e sobra folga para gravarem
    const SEGURA_MS = Math.round(PRAZO_DA_TRAVA * 0.6);
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
      const sessao = 'par' + tentativa;
      const trava = path.join(tmp, 'sworn', sessao + '.json.trava');
      fs.writeFileSync(trava, '');
      // timeout: o gancho preso na trava e morto e o teste reprova com o erro, em vez de pendurar o node --test
      const rodar = (model) => new Promise(function (ok) {
        const comecou = Date.now();
        const p = spawn(process.execPath, [GANCHO], { cwd: dir, env, timeout: 30000 });
        let saida = '';
        let erro = '';
        p.stdout.on('data', function (d) { saida += d; });
        p.stderr.on('data', function (d) { erro += d; });
        p.on('error', function (e) { ok({ codigo: -1, saida, erro: erro + String(e), durou: Date.now() - comecou }); });
        p.on('close', function (codigo, sinal) { ok({ codigo: sinal ? sinal : codigo, saida, erro, durou: Date.now() - comecou }); });
        p.stdin.end(JSON.stringify({ tool_name: 'Agent', transcript_path: transcript, session_id: sessao, cwd: dir,
          permission_mode: 'default', tool_input: { subagent_type: 'general-purpose', model, prompt: 'p' } }));
      });
      const dois = Promise.all([rodar('opus'), rodar('haiku')]);
      // os dois ja leram o estado e esperam a trava
      await new Promise(function (ok) { setTimeout(ok, SEGURA_MS); });
      fs.rmSync(trava, { force: true });
      const [a, b] = await dois;
      assert.strictEqual(a.codigo, 0, a.erro);
      assert.strictEqual(b.codigo, 0, b.erro);
      // quem desiste da trava espera o prazo inteiro antes: durar menos que ele prova que nenhum dos dois desistiu
      const maisLento = Math.max(a.durou, b.durou);
      if (maisLento >= PRAZO_DA_TRAVA) {
        if (tentativa === 3) t.skip('um gancho durou o prazo da trava nas 3 tentativas (' + maisLento + ' ms): sem prova da corrida');
        continue;
      }
      const s = JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', sessao + '.json'), 'utf8'));
      assert.strictEqual(s.guiaDoSubagente['general-purpose'], MISTO, 'o ultimo a gravar nao vence: ' + JSON.stringify(s));
      // um dos dois leva o guia no pedido (o que achou o outro guardado); o primeiro pode abrir sem guia
      const comGuiaNoPedido = [a, b].filter(function (r) { return /Guidance for/.test(r.saida); }).length;
      assert.strictEqual(comGuiaNoPedido, 1, a.saida + '\n' + b.saida);
      return;
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
