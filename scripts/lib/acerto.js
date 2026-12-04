'use strict';

/**
 * D958 P2 (D960): o acerto de cada aviso que so avisa. O aviso dado entra em `avisosEmAberto` (campo do TURNO) e conta
 * `aviso_<regra>_dado`; o evento que faz o que ele pediu conta `aviso_<regra>_acerto` e o tira da lista; o que sobra no
 * fecho do turno conta `aviso_<regra>_falso_alarme`. Os contadores vao para o contadores.json pelo descarregar do fecho e
 * a auditoria os mostra por regra. So mede: nenhuma regra sobe a bloqueio sem o sim do dono, regra a regra (D958).
 *
 * Fora da medida, porque nenhum evento de ferramenta mostra que foram seguidos: a leitura grande (o resto do arquivo
 * pode nao ser preciso), o aviso do commit e o texto de fora (pedem cuidado, nao uma acao).
 *
 * atalho: "falso alarme" = o turno fechou sem a acao pedida. limite: o sworn nao ve o dano que vem depois (o pacote
 * inventado instalado, o trecho quente quebrado), entao "seguiu sem dano" e "ignorou o aviso" contam igual; e a
 * conferencia do pacote so casa o comando que o aviso mostrou (npm view, pip index...), nao o npm info nem a busca na
 * web. trocar quando: alguma regra tiver sinal de dano (o teste que quebra no trecho quente, o pacote desinstalado).
 *
 * As funcoes de `s` rodam dentro de um estado.alterar e devolvem a lista nova; quem chama a grava
 * (`s.avisosEmAberto = acerto.observar(s, ...)`), para o leitor de campos do estado (portao-fecho.test) ver quem grava.
 * Os involucros de sessao (avisar, verNoEstado) nunca lancam: a medida nao muda a decisao de nenhum gancho.
 */
const estado = require('./estado.js');
const { ehObjeto } = require('./texto.js');

const TETO_EM_ABERTO = 30;

/** No Windows o mesmo arquivo vem em outra caixa ou com a outra barra; nos outros sistemas, o caminho e o que e. */
function caminhoComparavel(p) {
  return process.platform === 'win32' ? String(p).toLowerCase().replace(/\\/g, '/') : String(p);
}

/** Espaco unico e caixa baixa: o comando digitado com dois espacos ou caixa alta casa a conferencia do aviso. */
function normalizar(t) {
  return String(t).toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * A conferencia `prefixo` aparece no comando, com o nome inteiro (o "npm view zod" nao casa o "npm view zodx"; o
 * "npm view zod@latest" e o "pip index versions x==1" casam). Prefixo vazio nunca casa: o indexOf('') nao anda.
 */
function contemConferencia(comando, prefixo) {
  const c = normalizar(comando);
  const p = normalizar(prefixo);
  if (!p) return false;
  let i = c.indexOf(p);
  while (i !== -1) {
    const antes = i === 0 ? ' ' : c[i - 1];
    const depois = c[i + p.length];
    if (/[\s;&|('"`]/.test(antes) && (depois === undefined || /[\s;&|)'"`@=<>~]/.test(depois))) return true;
    i = c.indexOf(p, i + 1);
  }
  return false;
}

// Cada regra medida: o que o evento precisa trazer para cumprir o aviso de `alvo`.
const REGRAS = {
  // area-quente.js: "Leia o teste que cobre o trecho antes de mexer e rode-o depois" -> um comando de teste rodou. O
  // alvo fica de fora de proposito: o sworn nao sabe qual teste cobre o trecho, entao qualquer teste rodado conta.
  area_quente: function (alvo, ev) { return ev.teste === true; },
  // handoff-curto.avisoDeCitacao: "Corrija com Edit antes de seguir" -> o mesmo handoff gravado de novo sem o aviso.
  handoff_cita: function (alvo, ev) {
    return typeof ev.handoffLimpo === 'string' && caminhoComparavel(ev.handoffLimpo) === caminhoComparavel(alvo);
  },
  // pacote-novo.aviso: "Confira que cada um existe" -> o comando de conferencia daquele pacote rodou (passou ou nao).
  pacote_novo: function (alvo, ev) { return typeof ev.comando === 'string' && contemConferencia(ev.comando, alvo); }
};

// O nome que o dono le na auditoria, no lugar da chave crua do contador.
const NOMES = { area_quente: 'area quente', handoff_cita: 'handoff que cita o que nao existe', pacote_novo: 'pacote novo' };

/** Dois alvos da mesma regra sao o mesmo aviso: o handoff por outra grafia do caminho, o resto pelo texto igual. */
function mesmoAlvo(regra, a, b) {
  return regra === 'handoff_cita' ? caminhoComparavel(a) === caminhoComparavel(b) : a === b;
}

function somar(s, regra, fase) {
  if (!ehObjeto(s.contadores)) s.contadores = {};
  const chave = 'aviso_' + regra + '_' + fase;
  s.contadores[chave] = (s.contadores[chave] || 0) + 1;
}

function emAberto(s) {
  return ehObjeto(s) && Array.isArray(s.avisosEmAberto) ?
    s.avisosEmAberto.filter(function (a) { return ehObjeto(a) && REGRAS[a.regra] && typeof a.alvo === 'string'; }) : [];
}

/**
 * O aviso de `regra` dado para cada alvo de `alvos`: o que ja esta em aberto (mesma regra e alvo) nao conta de novo; alvo
 * vazio ou so de espaco nao entra. Passando do teto, o mais velho sai da lista e conta como falso alarme ali mesmo, para
 * a soma fechar (dado = acerto + falso alarme): fora da lista, a acao dele ja nao seria vista.
 */
function avisado(s, regra, alvos) {
  const lista = emAberto(s);
  if (!ehObjeto(s) || !REGRAS[regra] || !Array.isArray(alvos)) return lista;
  alvos.forEach(function (alvo) {
    if (typeof alvo !== 'string' || !alvo.trim()) return;
    if (lista.some(function (a) { return a.regra === regra && mesmoAlvo(regra, a.alvo, alvo); })) return;
    lista.push({ regra: regra, alvo: alvo });
    somar(s, regra, 'dado');
  });
  const caem = lista.length - TETO_EM_ABERTO;
  for (let i = 0; i < caem; i++) somar(s, lista[i].regra, 'falso_alarme');
  return caem > 0 ? lista.slice(caem) : lista;
}

/** O evento `ev` ({ comando, teste } do shell, ou { handoffLimpo }) cumpre os avisos em aberto que ele faz. */
function observar(s, ev) {
  const lista = emAberto(s);
  if (!ehObjeto(ev)) return lista;
  return lista.filter(function (a) {
    if (!REGRAS[a.regra](a.alvo, ev)) return true;
    somar(s, a.regra, 'acerto');
    return false;
  });
}

/** O fecho do turno: cada aviso ainda em aberto e um falso alarme. A lista volta vazia. */
function fecharTurno(s) {
  emAberto(s).forEach(function (a) { somar(s, a.regra, 'falso_alarme'); });
  return [];
}

/** O aviso dado, gravado no estado da sessao. Nunca lanca. */
function avisar(sessao, regra, alvos) {
  try {
    estado.alterar(sessao, function (x) { x.avisosEmAberto = avisado(x, regra, alvos); return x; });
  } catch (e) { /* sem a medida deste aviso; o aviso em si ja saiu */ }
}

/** O evento conferido contra os avisos em aberto da sessao; so grava se ha algum em aberto. Nunca lanca. */
function verNoEstado(sessao, ev) {
  try {
    if (!emAberto(estado.ler(sessao)).length) return;
    estado.alterar(sessao, function (x) { x.avisosEmAberto = observar(x, ev); return x; });
  } catch (e) { /* sem a medida deste evento */ }
}

/**
 * As linhas da auditoria: por regra, dados / acertos / falsos alarmes entre a foto `antes` e os totais `agora`, em
 * `dias` (null = desde o comeco). Nenhum aviso dado na janela = [] (a auditoria cala).
 */
function linhasDosAvisos(antes, agora, dias) {
  // require tardio: ordens.js carrega o config.js no topo, e quem so marca o aviso (os ganchos) nao precisa dele
  const ordens = require('./ordens.js');
  const delta = ordens.deltaEntre(antes, agora);
  const partes = [];
  Object.keys(REGRAS).forEach(function (regra) {
    const dado = delta('aviso_' + regra + '_dado');
    if (!dado) return;
    const ac = delta('aviso_' + regra + '_acerto');
    // o min segura a porcentagem em 100: um acerto do aviso dado antes da foto cai nesta janela sem o dado dele
    partes.push(NOMES[regra] + ' ' + dado + '/' + ac + '/' + delta('aviso_' + regra + '_falso_alarme') +
      ' (' + Math.round(100 * Math.min(ac, dado) / dado) + '% com a acao pedida)');
  });
  if (!partes.length) return [];
  return ['- avisos ' + ordens.janelaDe(dias, 'do') +
    ' e o que o Claude fez com eles (avisos / com a acao pedida / turno fechado sem ela):',
    '  ' + partes.join('; '),
    '  So medida: nenhum aviso vira bloqueio sem o seu sim, regra a regra, depois de ~2 semanas de dados; para isso,' +
    ' diga ao Claude qual regra deve passar a barrar.'];
}

module.exports = { REGRAS, avisado, observar, fecharTurno, avisar, verNoEstado, linhasDosAvisos, contemConferencia };
