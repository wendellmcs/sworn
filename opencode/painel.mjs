// #53, passo 2: a linha do plano na lateral da TUI do OpenCode 1.x, o que no Claude Code a faixa mostra. O instalar.js
// grava o .opencode/sworn-painel.js, que reexporta o default daqui, e o poe no `plugin` do .opencode/tui.json. Nao mora
// em .opencode/plugins/: la o OpenCode o carregaria como plugin do servidor.
// A linha sai do plano.js num node a parte: a TUI transforma todo .js que carrega, e o require dos scripts falha nela
// ("async module is unsupported", 1.19.5).
// limite: a 2.x nao le o tui.json do projeto (sonda na 2.6.3), entao la o painel nao aparece, e nada mais muda.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLANO = fileURLToPath(new URL('../scripts/plano.js', import.meta.url));
const A_CADA_MS = 5000;

/** O node do PATH, por inteiro: chamado so pelo nome, o Windows aceitaria um node.exe posto na pasta do projeto. */
export function acharNode(caminhos) {
  const nome = process.platform === 'win32' ? 'node.exe' : 'node';
  // O PATH do Windows aceita a pasta entre aspas; fora dele a aspa faz parte do nome.
  const lista = process.platform === 'win32' ? String(caminhos || '').replace(/"/g, '') : String(caminhos || '');
  const pasta = lista.split(path.delimiter).find((d) => path.isAbsolute(d) && existsSync(path.join(d, nome)));
  return pasta ? path.join(pasta, nome) : null;
}

async function pecasDaTui() {
  const { createElement, insert, setProp } = await import('@opentui/solid');
  const { createSignal, onCleanup } = await import('solid-js');
  return { createElement, insert, setProp, createSignal, onCleanup, execFile };
}

/** O plugin da TUI; `pecas` so muda no teste. */
export function criar(pecas = pecasDaTui) {
  return async function tui(api) {
    const { createElement, insert, setProp, createSignal, onCleanup, execFile: rodar } = await pecas();
    const node = acharNode(process.env.PATH);
    if (!node) return; // sem node os portoes tambem nao rodam, e a ponte ja diz isso

    const texto = (cor, conteudo) => {
      const no = createElement('text');
      setProp(no, 'fg', cor);
      insert(no, conteudo);
      return no;
    };

    /** A linha do plano da sessao na tela, medida ao abrir, ao trocar de sessao e depois de atividade no OpenCode. */
    function linhaViva(p) {
      const [medida, mudar] = createSignal({});
      let sessao = null;
      let atividade = false;
      let rodando = false;
      let falhou = false;
      let fora = false;
      const medir = () => {
        const id = p.session_id;
        if (sessao !== id) {
          sessao = id;
          atividade = true;
          falhou = false;
        }
        if (rodando || !atividade) return;
        atividade = false;
        rodando = true;
        rodar(node, [PLANO, '--linha', '--sessao', id],
          { cwd: api.state.path.directory, windowsHide: true, timeout: 10000, encoding: 'utf8' },
          (erro, saida) => {
            rodando = false;
            if (fora || id !== sessao) return;
            // A 1a falha e refeita uma vez, calada; a 2a seguida aparece na tela e espera a proxima atividade.
            if (!erro) mudar({ id, texto: saida.trim() });
            else if (falhou) mudar({ id, texto: medida().id === id ? medida().texto : '', velha: true });
            else atividade = true;
            falhou = Boolean(erro);
          });
      };
      const soltar = ['message.updated', 'session.idle'].map((tipo) => api.event.on(tipo, () => { atividade = true; }));
      const relogio = setInterval(medir, A_CADA_MS);
      relogio.unref?.();
      onCleanup(() => {
        fora = true;
        clearInterval(relogio);
        soltar.forEach((f) => f());
      });
      medir();
      return () => {
        const { id, texto: lida, velha } = medida();
        if (id !== p.session_id) return ''; // a linha de outra sessao nao fica na tela
        return velha ? (lida ? lida + ' (desatualizado)' : 'plano: não consegui ler') : lida;
      };
    }

    api.slots.register({ order: 50, slots: { sidebar_content(ctx, p) {
      const linha = linhaViva(p);
      // A caixa vai pronta: a TUI le uma funcao devolvida daqui no escopo dela, e cada linha nova remontaria o painel,
      // que mediria de novo, em laco (visto na 1.19.5).
      const caixa = createElement('box');
      insert(caixa, () => (linha()
        ? [texto(ctx.theme.current.text, 'sworn'), texto(ctx.theme.current.textMuted, linha())] : null));
      return caixa;
    } } });
  };
}

export default { id: 'sworn.painel', tui: criar() };
