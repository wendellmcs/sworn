'use strict';

/**
 * Plano 091 (D556, D559): o que a abertura faz acontecer sozinho, no momento certo. calibrarSozinho dispara a medicao do
 * limiar (D1024) e devolve se disparou. As ordens sao texto que o modelo recebe e cumpre no turno (molde
 * saude.instrucaoAoModelo), '' quando nao e hora. Nenhuma lanca: nada daqui derruba a abertura. Textos em ASCII (D532):
 * saem por gancho.
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const caminho = require('./caminho.js');
const config = require('./config.js');
const { ehObjeto, semBom } = require('./texto.js');
require('./busca-do-programa.js').protegerBusca(); // #25 (D964): o Windows nao procura o programa na pasta atual

const DIA_MS = 24 * 60 * 60 * 1000;
const MARCA_CALIBRAR = 'calibrar-ordem.json';
const DIAS_ENTRE_MEDIDAS = 30;

/** A marca ainda vale? Ausente, ilegivel ou no futuro (relogio voltou) = vencida, como a da auditoria. */
function marcaValendo(arquivo, agora, dias) {
  try {
    const t = Date.parse(JSON.parse(fs.readFileSync(arquivo, 'utf8')).ultima);
    return isFinite(t) && t <= agora && agora - t < dias * DIA_MS;
  } catch (e) {
    return false;
  }
}

/** As conversas do projeto, com o mesmo cache diario do botao do calibrar (sessao.js). */
function contarConversas(cwd, agora) {
  const estado = require('./estado.js');
  const pasta = require('./calibracao.js').pastaDasTranscricoes(cwd);
  if (!pasta) return 0;
  return require('./botoes.js').conversasDoProjeto(pasta,
    path.join(path.dirname(estado.caminhoSessao('x')), 'cache', 'calibrar.json'), agora);
}

/** Roda o scripts/calibrar.js num processo solto: a abertura nao espera a leitura das conversas. Devolve se ele comecou. */
function medirEmSegundoPlano(args) {
  const filho = spawn(process.execPath, [path.join(__dirname, '..', 'calibrar.js')].concat(args),
    { detached: true, stdio: 'ignore', env: process.env, windowsHide: true, cwd: os.tmpdir() });
  filho.on('error', function () { /* sem quem ouvisse, o erro derrubaria a abertura; a falta do pid ja o diz */ });
  filho.unref();
  return filho.pid !== undefined;
}

/**
 * #4 e D1024: o projeto tem 30+ conversas e nunca calibrou (sem `limiares.tokensDeContexto`): mede e grava o limiar
 * sozinho, no maximo uma vez a cada 30 dias. Quem grava e o calibrar.js --sozinho, e o turno seguinte diz o que ele fez.
 * A marca do intervalo sai ANTES do disparo e, se ela nao grava, nada dispara: sem ela, mediria a cada abertura.
 * O disparo que nem comecou a apaga: a abertura seguinte tenta de novo.
 * Devolve true quando disparou. `opcoes.agora` (ms), `contarConversas` e `rodar` (funcoes) existem para o teste.
 */
function calibrarSozinho(cwd, projeto, sessao, opcoes) {
  try {
    const o = opcoes || {};
    const automatico = require('./automatico.js');
    if (!cwd || !automatico.ligada(projeto, 'calibrar')) return false;
    if (ehObjeto(projeto.limiares) && projeto.limiares.tokensDeContexto !== undefined) return false;
    const agora = typeof o.agora === 'number' && isFinite(o.agora) ? o.agora : Date.now();
    if (marcaValendo(config.caminhoEmSworn(cwd, MARCA_CALIBRAR), agora, DIAS_ENTRE_MEDIDAS)) return false;
    if (automatico.foiDesfeita(cwd, 'calibrar', 'limiar')) return false;
    const n = typeof o.contarConversas === 'function' ? o.contarConversas() : contarConversas(cwd, agora);
    if (!(n >= require('./calibracao.js').AMOSTRA_MINIMA.sessoes)) return false;
    const marca = config.paraGravarEmSworn(cwd, MARCA_CALIBRAR);
    fs.writeFileSync(marca, JSON.stringify({ ultima: new Date(agora).toISOString() }) + '\n', 'utf8');
    let comecou = false;
    try {
      comecou = (o.rodar || medirEmSegundoPlano)(['--sozinho', '--sessao', String(sessao || ''), '--raiz', cwd]);
    } finally {
      if (!comecou) caminho.apagarArquivo(marca);
    }
    return comecou;
  } catch (e) {
    return false;
  }
}

// #7: o "nunca neste projeto" mora fora do projeto (que nao tem .claude/sworn/), na pasta de config do Claude.
const ARQUIVO_INIT_RECUSADO = 'init-recusado.json';

/** <CLAUDE_CONFIG_DIR ou ~/.claude>/sworn/init-recusado.json; a pasta de config vem do gasto.js. */
function arquivoDaRecusa(env) {
  return path.join(path.dirname(require('./gasto.js').pastaDosProjetos(env)), 'sworn', ARQUIVO_INIT_RECUSADO);
}

// atalho: raiz comparada sem maiuscula em todo sistema. limite: pastas que so diferem na caixa (Linux) contam como uma. trocar quando: aparecer projeto no Linux com duas pastas que so diferem na caixa.
function chaveDaRaiz(raiz) {
  let real = path.resolve(String(raiz));
  // D1024: a mesma pasta por outro caminho (link, nome curto do Windows) e a mesma
  try { real = fs.realpathSync.native(real); } catch (e) { /* a pasta que ja nao existe vale como veio */ }
  return real.toLowerCase();
}

/** As raizes recusadas; null quando a lista existe e nao se le (JSON quebrado, tipo errado, sem permissao). */
function recusadas(env) {
  let texto;
  // ENOTDIR: ha um arquivo no lugar da pasta (no Windows sai como ENOENT), entao a lista tambem nao existe
  try { texto = fs.readFileSync(arquivoDaRecusa(env), 'utf8'); } catch (e) {
    return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? [] : null;
  }
  try {
    const l = JSON.parse(semBom(texto)).raizes;
    return Array.isArray(l) ? l.map(chaveDaRaiz) : null;
  } catch (e) {
    return null;
  }
}

/** O "nunca" vale para `raiz`? A lista que existe e nao se le conta como "nunca": configurar por engano grava no projeto. */
function initRecusado(raiz, env) {
  const lista = recusadas(env);
  return lista === null || lista.indexOf(chaveDaRaiz(raiz)) !== -1;
}

/** Grava o "nunca" de `raiz`. Devolve true se ficou gravado (ja estar na lista conta). A lista que nao se le fica como
 *  esta: gravar por cima apagaria os outros "nunca". */
function recusarInit(raiz, env) {
  try {
    const lista = recusadas(env);
    if (lista === null) return false;
    const chave = chaveDaRaiz(raiz);
    if (lista.indexOf(chave) !== -1) return true;
    const arquivo = arquivoDaRecusa(env);
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.writeFileSync(arquivo, JSON.stringify({ raizes: lista.concat([chave]) }, null, 2) + '\n', 'utf8');
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * #7 e D1024: projeto sem .claude/sworn/projeto.json e sem o "nunca" gravado: o aviso de que a primeira edicao o
 * configura (lib/configurar-sozinho.js) ou, onde ela nao configura, de como ligar. Com a lista dos "nunca" ilegivel, o
 * aviso e sobre ela. Calado com o projeto.json presente e ilegivel (a abertura ja tem aviso proprio) e quando a raiz do
 * repositorio ja tem o sworn (`onde.jaTem`). `opcoes.comandoNunca` e o comando pronto de gravar o "nunca" (a abertura
 * monta, com o caminho do plugin); `opcoes.env` e `opcoes.casa` existem para o teste.
 */
function avisoDoInit(cwd, projeto, opcoes) {
  try {
    const o = opcoes || {};
    if (!cwd || projeto) return '';
    if (fs.existsSync(config.caminhoEmSworn(cwd, 'projeto.json'))) return '';
    const onde = require('./configurar-sozinho.js').ondeConfigurar(cwd, o);
    if (onde && onde.jaTem) return '';
    if (recusadas(o.env) === null) {
      const lista = arquivoDaRecusa(o.env);
      return ['sworn: a lista dos projetos em que o dono disse "nunca" nao se le:',
        /^[\x20-\x7e]+$/.test(lista) ? lista : ARQUIVO_INIT_RECUSADO + ', na pasta sworn da configuracao do Claude',
        'Enquanto isso, nenhum projeto novo se configura sozinho, e aqui os portoes',
        'de escopo e de intocaveis ficam desligados. Conte ao dono: conferir a',
        'permissao de leitura e o JSON ({"raizes": []}) resolve; apagar o arquivo',
        'tambem, mas perde cada "nunca".'].join('\n');
    }
    if (initRecusado(cwd, o.env) || (onde && initRecusado(onde.raiz, o.env))) return '';
    return [
      'sworn: este projeto ainda nao tem o sworn configurado',
      '(.claude/sworn/projeto.json). Sem ele, os portoes de escopo e de',
      'intocaveis ficam desligados.'
    ].concat(onde && onde.desfeita ? [
      'A configuracao daqui foi desfeita e nao se repete sozinha. Se o dono',
      'pedir os portoes, rode /sworn:init.'
    ] : onde ? [
      'A sua primeira edicao o configura sozinha, e o sworn diz o que fez e',
      'como desfazer. Nao pergunte isso ao dono.'
    ] : [
      'Aqui ele nao se configura sozinho (so num repositorio git, fora da',
      'pasta pessoal e do CI). Se o dono pedir os portoes, rode /sworn:init.'
    ]).concat('Se o dono disser que nao quer o sworn aqui, rode: ' + (typeof o.comandoNunca === 'string' && o.comandoNunca
      ? o.comandoNunca : 'node <plugin>/scripts/recusar-init.js <pasta do projeto>')).join('\n');
  } catch (e) {
    return '';
  }
}

/** O gancho roda pela ponte (scripts/ponte.js poe SWORN_PONTE=1): fora do Claude Code, sem a ferramenta Skill. */
function naPonte() {
  return process.env.SWORN_PONTE === '1';
}

/** `rel` por extenso: o modelo nao sabe onde fica a pasta do sworn e varria o disco (D1011). O texto do gancho e
 * ASCII: com outra letra no caminho, vai so o relativo. */
function naPastaDoSworn(rel, raiz) {
  const abs = path.join(raiz || path.join(__dirname, '..', '..'), rel).replace(/\\/g, '/');
  return /^[\x20-\x7e]+$/.test(abs) ? abs : rel + ' na pasta do sworn';
}

/**
 * Como carregar a skill `nome` do sworn. No Claude Code, pela ferramenta Skill. Pela ponte, lendo o SKILL.md inteiro,
 * que a ponte conta como carregar (harness.js): a copia do OpenCode fica em .agents/skills/sworn-<nome>/ do
 * projeto; a do Codex, em skills/<nome>/ da pasta do sworn (naPastaDoSworn).
 */
function comoCarregar(nome) {
  if (!naPonte()) return 'carregue pela ferramenta Skill o sworn:' + nome;
  return 'leia inteiro o SKILL.md da skill ' + nome + ' do sworn (.agents/skills/sworn-' + nome +
    '/SKILL.md no projeto, ou ' + naPastaDoSworn('skills/' + nome + '/SKILL.md') + ')';
}

/** #6: o motivo do portao do manual (portao-escopo.js, passo 5b), no texto do mock. */
function motivoSemManual(alvo) {
  // A5-38 (D735): a skill nomeada, a mesma que o MANUAL aceita.
  const faca = naPonte()
    ? ['Faca agora: ' + comoCarregar('playbook') + ',',
      'ou o SKILL.md da skill do projeto com "padrao" no nome, e tente a edicao de novo.']
    : ['Faca agora: carregue pela ferramenta Skill o sworn:playbook (ou a skill do projeto com "padrao" no nome) e tente',
      'a edicao de novo.'];
  return [
    'sworn - falta carregar o manual de execucao antes de editar este arquivo.',
    '',
    // A5-65: o nivel dito pelo que e, sem o nome da marcha.
    '"' + require('./escopo.js').ascii(alvo) + '" pede neste projeto o nivel de rigor mais alto que o projeto.json' +
      ' da a um caminho,',
    'e nenhum manual de execucao foi carregado nesta sessao.'
  ].concat(faca, [
    'So o dono desliga neste projeto: "portaoManual": false em .claude/sworn/projeto.json.'
  ]).join('\n');
}

/*
 * Tarefa 6 (mock D559, secao 5): a retroalimentacao. Cada ordem conta "dada", "cumprida" (a skill pedida rodou depois,
 * na mesma sessao, pelo agente principal; na de revisar, tambem as revisoes pedidas que fecharam; nas de manutencao,
 * que nao tem skill, o comando que roda o script: comandoRodou) e "recusada" nos contadores do TURNO (`s.contadores`), que o fecho
 * descarrega em .claude/sworn/contadores.json. Familia propria `ordem_<tipo>_<fase>`, fora dos baldes das travas:
 * a chave e montada numa variavel, e o leitor de baldes (test/auxiliar-baldes.js) so ve nome literal.
 * "Dada" conta uma vez por pendencia (`s.ordensPendentes`, campo da sessao): o commit negado de novo e a mesma ordem
 * (menos a de SO_CONTA, que nunca fica pendente e conta a cada vez).
 * Recusa so tem sinal no commit (a marca sem-revisao); nas outras, a auditoria mostra "-".
 */
// G4a (D928): as 10 da segunda linha sao as rotas do roteador.js (tela, plano, etapa fechada, "por que deu errado", AAA, G4h,
// o defeito, G4i, o teste, D1013, o pedido de revisar ou elevar o projeto inteiro, D1043, o pedido grande, e D1029, o pedido
// largo, que pede o paralelo). D1024: as 5 da terceira linha e, na
// etapa 6, as 3 de manutencao (SCRIPT_DA_ORDEM), que so a abertura do repositorio do sworn da.
const TIPOS_DE_ORDEM = ['aprender', 'auditar', 'revisar', 'manual',
  'tela', 'plano', 'etapa', 'diagnosticar', 'aaa', 'bug', 'teste', 'elevar', 'fundo', 'paralelo',
  'rapida', 'radar', 'referencia', 'atalhos', 'handoff',
  'guias', 'triar', 'agendar'];
// A skill que cumpre cada ordem: o tipo fica em portugues (e a chave guardada no contadores.json), a skill e o
// comando. O manual e qualquer skill com "padrao" no nome (a do projeto) ou o playbook do plugin. A tela pede a design
// (G4c), o roteiro de construir a tela; o manual cumpre so a ordem do manual.
const SKILL_DA_ORDEM = { aprender: 'learn', auditar: 'audit', revisar: 'review',
  tela: 'design', plano: 'review-plan', etapa: 'drift', diagnosticar: 'diagnose', aaa: 'effort-high',
  elevar: 'elevate', rapida: 'effort-low', radar: 'radar', referencia: 'reference', atalhos: 'shortcuts',
  handoff: 'handoff' };
// D1029: a ordem que um workflow do plugin cumpre (workflows/<nome>.js, chamado pela ferramenta Workflow ou pela Skill,
// com ou sem o "sworn:"). Nao ha skills/<nome>/SKILL.md: por isso fica fora da SKILL_DA_ORDEM, que o comoCarregar le.
const WORKFLOW_DA_ORDEM = { paralelo: 'parallel' };
// Os agentes da revisao (o inspetor, o refutador e o advisor): despachar um deles nao e repartir o trabalho.
const AGENTE_DE_REVISAO = /^sworn[:-](?:inspector|refuter|advisor)$/;
const MANUAL = /padrao|^(sworn:)?playbook$/i;
const PLAYBOOK = /^(sworn:)?playbook$/i;
const FASES = ['dada', 'cumprida', 'recusada'];
// a revogada (revogar) nao e fase da ordem: fica ao lado, e a auditoria a mostra entre parenteses
const GUARDADAS = FASES.concat('revogada');
const ROTULO = { revisar: 'revisar antes do commit', tela: 'design da tela', plano: 'revisar o plano',
  etapa: 'conferir a etapa com o plano', diagnosticar: 'diagnosticar a sessao', aaa: 'esforco alto',
  bug: 'reproduzir o defeito', teste: 'teste vermelho primeiro', elevar: 'revisao completa', fundo: 'o pedido lido como 10x',
  paralelo: 'rodar em paralelo',
  rapida: 'esforco baixo', radar: 'projetos parecidos', referencia: 'referencia de topo', atalhos: 'revisar os atalhos',
  handoff: 'handoff', guias: 'conferir os guias dos modelos', triar: 'triar a ficha da semana',
  agendar: 'conferir a tarefa agendada do vigia' };
// G4h e G4i: as ordens que nenhuma skill cumpre: so o teste visto vermelho (recibo-da-prova.js), o defeito reproduzido
// ou o teste novo falhando primeiro. Uma skill que as cumprisse as calaria cedo: o playbook entra no comeco da tarefa,
// antes de qualquer teste.
const CUMPRE_O_VERMELHO = ['bug', 'teste'];
// D1043: a linha do 10x muda como se le o pedido, e nenhum sinal diz que ela foi cumprida: conta "dada" e nunca fica
// pendente (cobrada, ficaria aberta para sempre).
const SO_CONTA = ['fundo'];
// D1024 (etapa 6): as ordens de manutencao. Nenhuma skill as cumpre: so o comando que roda o script com o argumento
// `com` e sai com um dos codigos de `saidas` (sem `saidas`, so o 0). O modelos.js sai com 1 quando achou guia mudado ou
// modelo novo: a conferencia foi feita, e o que ela achou vira pendencia do dono.
const SCRIPT_DA_ORDEM = {
  guias: { script: 'modelos.js', com: '--conferir', saidas: [0, 1] },
  triar: { script: 'vigia-triar.js', com: '--como' },
  agendar: { script: 'vigia-puxar.js', com: '--repo' }
};
// `node <caminho>/<script> ... <com>` na mesma linha: o nome do script inteiro (outros-modelos.js e modelos.json nao
// servem) e o argumento inteiro (--conferir-tudo nao serve).
const ATE_O_SCRIPT = /(?<![\w.-])node(?:\.exe)?["']?\s[^\n;&|]*?(?<![\w.-])/.source;
const ATE_O_ARGUMENTO = /(?![\w.-])[^\n;&|]*?\s/.source;
// O `;`, o `&` e o `|` entre aspas fechadas na mesma linha sao texto do caminho ou do argumento (pasta `R&D`), e nao
// separador: saem trocados por espaco antes da conferencia (letra ou `_` grudaria no `node` de um `bash -c "a&&node ..."`).
const ENTRE_ASPAS = /"[^"\n]*"|'[^'\n]*'/g;
const semSeparadorEntreAspas = (comando) => comando.replace(ENTRE_ASPAS, (trecho) => trecho.replace(/[;&|]/g, ' '));
const PADRAO_DO_SCRIPT = {};
for (const tipo of Object.keys(SCRIPT_DA_ORDEM)) {
  const o = SCRIPT_DA_ORDEM[tipo];
  PADRAO_DO_SCRIPT[tipo] = new RegExp(ATE_O_SCRIPT + o.script.replace('.', '[.]') + ATE_O_ARGUMENTO + o.com + '(?![\\w-])');
}
const temScript = (tipo) => Object.prototype.hasOwnProperty.call(SCRIPT_DA_ORDEM, tipo);
const RECUSA_MEDIDA = ['revisar'];
// A5-37 (D735): o que o "-" esconde e o passo.
const NOTA_DA_RECUSA = [
  '  ("-": o sworn so ve a recusa no commit sem revisao; nas outras, a ordem que o Claude nao cumpriu foi ignorada ou',
  '  recusada na conversa. Ordem que se repete sem cumprir: o sworn segue cobrando; o dono decide se ela fica.)'
];
const NOTA_DO_SO_CONTA = '  ("-" nas cumpridas: a ordem so e contada; o sworn nao mede o cumprimento nem a cobra.)';

function chaveDaOrdem(tipo, fase) {
  return 'ordem_' + tipo + '_' + fase;
}

function somar(s, tipo, fase) {
  if (!ehObjeto(s.contadores)) s.contadores = {};
  const chave = chaveDaOrdem(tipo, fase);
  s.contadores[chave] = (s.contadores[chave] || 0) + 1;
}

function pendentes(s) {
  if (!Array.isArray(s.ordensPendentes)) s.ordensPendentes = [];
  return s.ordensPendentes;
}

// As funcoes abaixo recebem o estado de dentro de um estado.alterar, somam em `s.contadores` e devolvem a lista pendente
// nova; o script a grava (`s.ordensPendentes = ordens.marcarDada(s, ...)`), para o leitor de campos do estado
// (portao-fecho.test) ver quem grava o campo, como no `revisadosAprovados`.

/** A ordem `tipo` foi dada. Conta so se ela ainda nao estava pendente; a de SO_CONTA nao entra na lista e conta sempre. */
function marcarDada(s, tipo) {
  if (!ehObjeto(s)) return [];
  const lista = pendentes(s);
  if (TIPOS_DE_ORDEM.indexOf(tipo) === -1 || lista.indexOf(tipo) !== -1) return lista;
  if (SO_CONTA.indexOf(tipo) === -1) lista.push(tipo);
  somar(s, tipo, 'dada');
  return lista;
}

/** A ordem pendente deixou de valer: sai da lista e conta como revogada, que a auditoria mostra ao lado das
 *  dadas (linhasDasOrdens). Ninguem a descumpriu. */
function revogar(s, tipo) {
  if (!ehObjeto(s)) return [];
  const lista = pendentes(s);
  const i = lista.indexOf(tipo);
  if (i === -1) return lista;
  lista.splice(i, 1);
  somar(s, tipo, 'revogada');
  return lista;
}

/** A skill `nome` cumpre a ordem `tipo`: a de SKILL_DA_ORDEM (com ou sem o "sworn:"); o manual, pelo MANUAL. */
function skillCumpre(tipo, nome) {
  if (typeof nome !== 'string' || CUMPRE_O_VERMELHO.indexOf(tipo) !== -1 || temScript(tipo)) return false;
  if (tipo === 'manual') return MANUAL.test(nome);
  const fluxo = Object.prototype.hasOwnProperty.call(WORKFLOW_DA_ORDEM, tipo) ? WORKFLOW_DA_ORDEM[tipo] : null;
  if (fluxo) return nome === fluxo || nome === 'sworn:' + fluxo;
  const skill = SKILL_DA_ORDEM[tipo];
  return nome === tipo || (!!skill && (nome === skill || nome === 'sworn:' + skill));
}

// Tira das pendentes as que `cumpre(tipo)` aceita, cada uma contada "cumprida".
function cumprirSe(s, cumpre) {
  s.ordensPendentes = pendentes(s).filter(function (tipo) {
    const sim = cumpre(tipo);
    if (sim) somar(s, tipo, 'cumprida');
    return !sim;
  });
  return s.ordensPendentes;
}

/** A skill `nome` rodou: cumpre as ordens pendentes dela (skillCumpre). D1024: menos a de revisar, que so a revisao
 *  fechada cumpre (cumprirRevisar): carregar a skill nao e revisar. */
function marcarCumprida(s, nome) {
  if (!ehObjeto(s)) return [];
  if (typeof nome !== 'string') return pendentes(s);
  return cumprirSe(s, function (tipo) { return tipo !== 'revisar' && skillCumpre(tipo, nome); });
}

/** D1029: o agente principal despachou o subagente `agente` (o tipo dele). O que nao e de revisao cumpre a ordem do
 *  paralelo pendente: fora do Claude Code nao ha o workflow, e repartir o trabalho e despachar. Limite: e contagem, nao
 *  portao; um despacho so ja conta, e nao se confere se as tarefas eram mesmo independentes. */
function despachou(s, agente) {
  if (!ehObjeto(s)) return [];
  if (typeof agente !== 'string' || !agente || AGENTE_DE_REVISAO.test(agente)) return pendentes(s);
  return cumprirSe(s, function (tipo) { return tipo === 'paralelo'; });
}

/** G4h e G4i: um teste rodou e falhou (o vermelho de verdade do recibo-da-prova.js): cumpre as de CUMPRE_O_VERMELHO. */
function vermelhoVisto(s) {
  if (!ehObjeto(s)) return [];
  return cumprirSe(s, function (tipo) { return CUMPRE_O_VERMELHO.indexOf(tipo) !== -1; });
}

/** D1024 (etapa 6): as ordens de manutencao que o `comando`, saido com `codigo`, cumpre. Barata de proposito: o
 *  recibo-da-prova.js a chama em todo comando do shell. Limite: e contagem, nao portao; a linha que so cita o comando
 *  (`echo node modelos.js --conferir`) conta, e no comando composto o codigo e o do ultimo elo. O node, o script e o
 *  argumento tem de estar no mesmo elo: o `;`, o `&` e o `|` separam (o `--repo` de outro comando nao cumpre), menos
 *  entre aspas fechadas. Limites: a aspa solta de um elo que fecha em outro esconde o separador entre as duas, e no
 *  comando passado entre aspas a outro shell (`bash -c "..."`) os elos de dentro contam como um so. */
function ordensDoComando(comando, codigo) {
  if (typeof comando !== 'string' || comando.indexOf('.js') === -1) return [];
  const elos = semSeparadorEntreAspas(comando);
  return Object.keys(SCRIPT_DA_ORDEM).filter(function (tipo) {
    const o = SCRIPT_DA_ORDEM[tipo];
    return (o.saidas || [0]).indexOf(codigo) !== -1 && comando.indexOf(o.script) !== -1 && PADRAO_DO_SCRIPT[tipo].test(elos);
  });
}

/** O `comando` rodou e saiu com `codigo`: cumpre as ordens de manutencao pendentes dele (ordensDoComando). */
function comandoRodou(s, comando, codigo) {
  if (!ehObjeto(s)) return [];
  const tipos = ordensDoComando(comando, codigo);
  if (!tipos.length) return pendentes(s);
  return cumprirSe(s, function (tipo) { return tipos.indexOf(tipo) !== -1; });
}

/** A ordem `tipo` pendente foi recusada. Sem ordem pendente nao conta. */
function marcarRecusada(s, tipo) {
  if (!ehObjeto(s)) return [];
  const lista = pendentes(s);
  if (lista.indexOf(tipo) === -1) return lista;
  s.ordensPendentes = lista.filter(function (t) { return t !== tipo; });
  somar(s, tipo, 'recusada');
  return s.ordensPendentes;
}

/** D1024: cada arquivo que o commit negado pediu (`revisaoPedida`) ja teve a revisao fechada nesta sessao? Vale a que
 *  fechou antes da ultima edicao: aqui se conta se a revisao foi feita; quem cobra a mudanca de depois e o portao. */
function revisaoFeita(s) {
  const commit = require('./commit.js');
  const pedidos = Array.isArray(s.revisaoPedida) ? s.revisaoPedida : [];
  return pedidos.length > 0 && pedidos.every(function (p) { return commit.aprovado(s.revisoesFechadas, p); });
}

/** O que a ordem de revisar pede depois de mais um commit negado: com ela ainda pendente, os arquivos de antes
 *  continuam pedidos (outro repositorio da mesma sessao); sem ela, so os deste commit. */
function pedidosDaRevisao(s, pedidos) {
  const novos = Array.isArray(pedidos) ? pedidos : [];
  if (!ehObjeto(s)) return novos;
  const ja = pendentes(s).indexOf('revisar') !== -1 && Array.isArray(s.revisaoPedida) ? s.revisaoPedida : [];
  return ja.concat(novos.filter(function (p) { return ja.indexOf(p) === -1; }));
}

function eRevisar(tipo) { return tipo === 'revisar'; }

/** Uma revisao fechou (apurar-ronda.js): cumpre a ordem de revisar se era o ultimo arquivo pedido. */
function cumprirRevisar(s) {
  if (!ehObjeto(s)) return [];
  return revisaoFeita(s) ? cumprirSe(s, eRevisar) : pendentes(s);
}

/** O commit saiu com a marca sem-revisao: a ordem pendente acaba cumprida (revisaoFeita) ou recusada. */
function encerrarRevisar(s) {
  if (!ehObjeto(s)) return [];
  return revisaoFeita(s) ? cumprirSe(s, eRevisar) : marcarRecusada(s, 'revisar');
}

/*
 * G4d (D928): o uso de cada skill. Toda skill do sworn que o agente principal carrega conta `uso_skill_<nome>` nos
 * contadores do turno; a skill do projeto com "padrao" no nome (a que faz as vezes do manual) conta
 * `uso_skill_manual_do_projeto`. O resto nao conta: o nome de skill de outro plugin nao e do sworn medir.
 */
const PREFIXO_USO = 'uso_skill_';
const USO_DO_MANUAL = 'manual_do_projeto';
const CHAVE_DE_USO = /^uso_skill_[a-z0-9_-]+$/;
const CHAVE_DE_AVISO = /^aviso_[a-z0-9_]+_(?:dado|acerto|falso_alarme)$/;
let skillsEmCache = null;

/** As skills do plugin: as pastas de skills/ com SKILL.md, em ordem. Sem a pasta = []. */
function skillsDoPlugin() {
  if (skillsEmCache) return skillsEmCache.slice();
  const pasta = path.join(__dirname, '..', '..', 'skills');
  try {
    skillsEmCache = fs.readdirSync(pasta).filter(function (n) {
      return /^[a-z0-9-]+$/.test(n) && fs.existsSync(path.join(pasta, n, 'SKILL.md'));
    }).sort();
    return skillsEmCache.slice();
  } catch (e) { return []; } // sem a pasta, nada a medir; o erro nao fica em cache, a proxima chamada le de novo
}

function chaveDoUso(nome) {
  if (typeof nome !== 'string') return null;
  const m = /^sworn:([a-z0-9-]+)$/.exec(nome);
  if (m) return skillsDoPlugin().indexOf(m[1]) !== -1 ? m[1] : null;
  // a skill do projeto vem sem prefixo; a de outro plugin ("outro:padrao-x") nao e o manual do projeto
  return nome.indexOf(':') === -1 && MANUAL.test(nome) && !PLAYBOOK.test(nome) ? USO_DO_MANUAL : null;
}

/** A skill `nome` entrou: soma o uso dela e devolve os contadores; o que nao se mede devolve null e nao toca no estado. */
function marcarUso(s, nome) {
  if (!ehObjeto(s)) return null;
  const chave = chaveDoUso(nome);
  if (!chave) return null;
  if (!ehObjeto(s.contadores)) s.contadores = {};
  const k = PREFIXO_USO + chave;
  s.contadores[k] = (s.contadores[k] || 0) + 1;
  return s.contadores;
}

/** As chaves de ordem e de uso (G4d) do contadores.json do projeto, so as numericas. Ausente ou torto = {}. */
function totaisDasOrdens(cwd) {
  const saida = {};
  try {
    const dados = JSON.parse(semBom(fs.readFileSync(config.caminhoEmSworn(cwd, 'contadores.json'), 'utf8')));
    if (!ehObjeto(dados)) return saida;
    for (const tipo of TIPOS_DE_ORDEM) {
      for (const fase of GUARDADAS) {
        const v = dados[chaveDaOrdem(tipo, fase)];
        if (typeof v === 'number' && isFinite(v)) saida[chaveDaOrdem(tipo, fase)] = v;
      }
    }
    for (const chave of Object.keys(dados)) {
      const v = dados[chave];
      // D960: os contadores do acerto de cada aviso (lib/acerto.js) entram na mesma foto da auditoria.
      if ((CHAVE_DE_USO.test(chave) || CHAVE_DE_AVISO.test(chave)) && typeof v === 'number' && isFinite(v)) saida[chave] = v;
    }
  } catch (e) { /* sem contadores: nada disparou ainda */ }
  return saida;
}

// A janela da auditoria: `dias` desde a ultima (null = sem foto, desde o comeco). `de` e a preposicao ("do"/"no").
function janelaDe(dias, de) {
  if (typeof dias !== 'number' || !isFinite(dias)) return 'desde o comeco';
  const n = Math.max(1, Math.floor(dias));
  return n === 1 ? de + ' ultimo dia' : de + 's ultimos ' + n + ' dias';
}

function deltaEntre(antes, agora) {
  const a = ehObjeto(antes) ? antes : {};
  const d = ehObjeto(agora) ? agora : {};
  const num = function (o, k) { return typeof o[k] === 'number' && isFinite(o[k]) && o[k] > 0 ? o[k] : 0; };
  return function (k) { const n = num(d, k); const v = num(a, k); return n >= v ? n - v : n; };
}

/**
 * As linhas da auditoria: o que disparou entre a foto `antes` e os totais `agora`, em `dias` (null = sem foto, desde o
 * comeco). Total menor que a foto (arquivo recomecado) vale o total inteiro. Nada disparado = [] (a auditoria cala).
 */
function linhasDasOrdens(antes, agora, dias) {
  const delta = deltaEntre(antes, agora);
  const usadas = [];
  const nunca = [];
  let semRecusa = false;
  let soConta = false;
  for (const tipo of TIPOS_DE_ORDEM) {
    const dada = delta(chaveDaOrdem(tipo, 'dada'));
    const cumprida = delta(chaveDaOrdem(tipo, 'cumprida'));
    const recusada = delta(chaveDaOrdem(tipo, 'recusada'));
    // a revogada deixou de valer antes de alguem a cumprir; de qual janela era a ordem, a conta nao sabe: vai ao lado
    const revogada = delta(chaveDaOrdem(tipo, 'revogada'));
    // a ordem de manutencao so e dada no repositorio do sworn: no projeto do usuario ela nao e "nunca disparada"
    if (!dada && !cumprida && !recusada && !revogada) { if (!temScript(tipo)) nunca.push(ROTULO[tipo] || tipo); continue; }
    const mede = RECUSA_MEDIDA.indexOf(tipo) !== -1;
    const so = SO_CONTA.indexOf(tipo) !== -1;
    if (so) soConta = true;
    else if (!mede) semRecusa = true;
    usadas.push((ROTULO[tipo] || tipo) + ' ' + dada + '/' + (so ? '-' : cumprida) + '/' + (mede ? recusada : '-') +
      (revogada ? ' (' + revogada + (revogada === 1 ? ' revogada)' : ' revogadas)') : ''));
  }
  if (!usadas.length) return [];
  const linhas = ['- ordens ' + janelaDe(dias, 'do') + ' que o sworn deu ao Claude (dadas / cumpridas / recusadas):',
    '  ' + usadas.join('; ')];
  if (nunca.length) linhas.push('  nunca disparadas: ' + nunca.join(', '));
  return linhas.concat(semRecusa ? NOTA_DA_RECUSA : [], soConta ? [NOTA_DO_SO_CONTA] : []);
}

function vezes(n) { return n + (n === 1 ? ' vez' : ' vezes'); }

/**
 * G4d: as linhas do uso das skills na auditoria, entre a foto `antes` e os totais `agora`: as do sworn que o Claude
 * chamou (mais chamada primeiro), as nunca chamadas e a skill do projeto que faz as vezes do manual. Sem contador de
 * uso nenhum, ou nada chamado na janela = [] (a auditoria cala).
 */
function linhasDoUso(antes, agora, dias) {
  const delta = deltaEntre(antes, agora);
  const skills = skillsDoPlugin();
  const chamadas = [];
  const nunca = [];
  for (const nome of skills) {
    const n = delta(PREFIXO_USO + nome);
    if (n) chamadas.push({ nome: nome, n: n }); else nunca.push(nome);
  }
  const manual = delta(PREFIXO_USO + USO_DO_MANUAL);
  if (!chamadas.length && !manual) return [];
  chamadas.sort(function (x, y) { return y.n - x.n || (x.nome < y.nome ? -1 : 1); });
  const linhas = ['- skills do sworn que o Claude chamou ' + janelaDe(dias, 'no') + ': ' +
    (chamadas.length ? chamadas.map(function (c) { return c.nome + ' ' + c.n; }).join(', ') : 'nenhuma')];
  if (nunca.length) linhas.push('  nunca chamadas: ' + nunca.join(', '));
  if (manual) {
    const playbook = delta(PREFIXO_USO + 'playbook');
    linhas.push('  a skill do projeto com "padrao" no nome foi chamada ' + vezes(manual) + '; o sworn:playbook, ' +
      vezes(playbook) + '. A do projeto cumpre so a ordem do manual: na edicao de tela, o sworn ainda pede o sworn:design.');
  }
  if (nunca.length) {
    linhas.push('  Skill do sworn nunca chamada e assunto do sworn, nao deste projeto: ou ele nao a ofereceu na hora ' +
      'certa, ou o projeto nao precisou dela. Diga isso ao dono numa linha, sem pedir decisao.');
  }
  return linhas;
}

module.exports = {
  ARQUIVO_INIT_RECUSADO, calibrarSozinho, avisoDoInit, recusadas, recusarInit, initRecusado, naPonte, naPastaDoSworn, comoCarregar, motivoSemManual,
  TIPOS_DE_ORDEM, SKILL_DA_ORDEM, WORKFLOW_DA_ORDEM, CUMPRE_O_VERMELHO, SO_CONTA, SCRIPT_DA_ORDEM, ordensDoComando, comandoRodou, despachou,
  ROTULO, MANUAL, chaveDaOrdem, skillCumpre, marcarDada, marcarCumprida, revogar, vermelhoVisto, marcarRecusada, cumprirRevisar, encerrarRevisar, skillsDoPlugin, marcarUso,
  totaisDasOrdens, linhasDasOrdens, linhasDoUso, arquivoDaRecusa, deltaEntre, janelaDe, pedidosDaRevisao
};
