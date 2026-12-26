'use strict';
// D1033 (#72): quando o modo auto do Claude Code ainda recusa a chamada que um gancho mudou.
// A D945 nasceu de um defeito do Claude Code: no modo auto, a chamada reescrita pelo `updatedInput` de um gancho
// perdia o veredito do modo auto, e as outras chamadas da mesma resposta tambem. O 2.1.353 o consertou ("Fixed auto
// mode refusing a tool call once ... after a hook changed that call or an earlier one in the same reply"; medido ao
// vivo no 2.1.358, no shell e no despacho de agente). Do 2.1.353 em diante o sworn volta a consertar a chamada
// sozinho; antes dele, e quando a versao nao se le, segue a negacao curta que pede o reenvio.
// Quem chama: scripts/portao-destrutivo.js (o cd solto) e scripts/portao-juiz.js (o modelo do inspetor e o guia).
// Quem ajuda: lib/transcricoes.js (a cauda do arquivo) e lib/versao-carregada.js (a comparacao de versoes).
const versoes = require('./versao-carregada.js');

/** A primeira versao do Claude Code com o conserto. */
const CONSERTO = [2, 1, 353];

/**
 * A versao do Claude Code que escreveu a ultima linha da transcricao que a traz, ou null. A entrada do gancho nao tem
 * a versao; as linhas da transcricao (`transcript_path`) a trazem no campo `version` da raiz. So a raiz conta: o
 * `version` de dentro (a entrada de uma ferramenta, o resultado dela) e dado da conversa. A linha cortada pelo comeco
 * da cauda, ou torta, fica de fora. `bytes` troca o tamanho da cauda.
 * atalho: so a cauda de sempre (256 KB). limite: se as ultimas linhas forem um resultado maior que ela, a versao nao
 * se le e o sworn nega como antes do conserto (uma ida e volta a mais, nada quebra). trocar quando: a negacao do modo
 * auto aparecer numa sessao de Claude Code consertado.
 */
function versaoDoClaudeCode(caminho, bytes) {
  if (typeof caminho !== 'string' || !caminho) return null;
  // carregado so aqui: o comando de shell comum nao paga o leitor de transcricao (teste P4.1 do portao-shell)
  const texto = require('./transcricoes.js').caudaDoTranscript(caminho, bytes);
  if (typeof texto !== 'string') return null;
  const linhas = texto.split('\n');
  for (let i = linhas.length - 1; i >= 0; i--) {
    if (linhas[i].indexOf('"version"') === -1) continue;
    let r;
    try { r = JSON.parse(linhas[i]); } catch (e) { continue; }
    if (r && typeof r === 'object' && !Array.isArray(r) && typeof r.version === 'string' && r.version) return r.version;
  }
  return null;
}

/**
 * O sworn deve negar e pedir o reenvio, em vez de mudar a chamada pelo gancho? So no modo auto
 * (`permission_mode: "auto"`), com o Claude Code de antes do conserto ou de versao que nao se le (o lado seguro: a
 * negacao custa uma ida e volta; a chamada mudada num Claude Code velho derruba as outras da mesma resposta).
 */
function recusaMudanca(e) {
  if (!e || e.permission_mode !== 'auto') return false;
  const v = versoes.numeros(versaoDoClaudeCode(e.transcript_path));
  return !v || versoes.maisNova(CONSERTO, v);
}

module.exports = { CONSERTO: CONSERTO, versaoDoClaudeCode: versaoDoClaudeCode, recusaMudanca: recusaMudanca };
