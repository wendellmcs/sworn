'use strict';

/**
 * Pendencia #25 (D964). No Windows, o processo filho chamado por nome solto ('git', 'tailscale', 'taskkill') e
 * procurado primeiro na pasta atual e so depois no PATH: um git.exe plantado na pasta do projeto rodaria no lugar do
 * git. A busca pula a pasta atual quando o processo PAI tem a variavel NoDefaultCurrentDirectoryInExePath (provado
 * com o node v24: a variavel no env do filho nao basta). Ligada aqui, ela vale para o spawn, para o shell:true (o
 * cmd.exe a herda) e para os netos. O Claude Code ja a liga; Codex, Qwen, OpenCode e o terminal, nao.
 *
 * Quem abre processo chama `protegerBusca()` antes do spawn (test/busca-do-programa.test.js barra o arquivo que usa o
 * child_process sem a chamada). O valor que ja estava fica. Fora do Windows a busca nunca olha a pasta atual: nada
 * muda. `env` e `plataforma` entram por parametro so para o teste: passar o env do filho (o `env` do spawn) nao
 * protege nada, porque so o do proprio processo vale.
 */
const VARIAVEL = 'NoDefaultCurrentDirectoryInExePath';

function protegerBusca(env, plataforma) {
  const e = env || process.env;
  if ((plataforma || process.platform) === 'win32' && e[VARIAVEL] === undefined) e[VARIAVEL] = '1';
  return e;
}

module.exports = { protegerBusca, VARIAVEL };
