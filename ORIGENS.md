# Origens: o que veio de fora

O sworn aprende com projetos, skills e cursos de outras pessoas. Nenhum deles é dependência: cada ideia foi reescrita
dentro do plugin, sem código copiado, e o `test/sem-terceiros.test.js` confere que nenhum pacote de terceiro entra (o
`package.json` não declara dependência e o código só importa os módulos do Node e os arquivos do próprio sworn). Este
mapa liga cada ideia à peça que a carrega e ao momento em que essa peça entra em ação, e é também o crédito a quem teve
a ideia primeiro.

- **Fonte**: o projeto, a skill ou o curso de onde a ideia veio.
- **O que veio**: a ideia, como o sworn a usa.
- **Peça**: o arquivo do sworn que a carrega (mais de um, quando a ideia se divide).
- **Gatilho**: quando a peça roda: o comando, o gancho ou a revisão.
- **Marca**: o texto que o comentário de origem da peça cita (a que começa por `R-` é a etiqueta que o radar deu à
  fonte). O `test/origens.test.js` confere que cada peça existe e que pelo menos uma delas ainda leva a marca; a peça
  renomeada, apagada ou sem a marca reprova a suíte até o mapa mudar junto.

| Fonte | O que veio | Peça | Gatilho | Marca |
|---|---|---|---|---|
| cloudflare/security-audit-skill | O achado grave de segurança só vale com a fronteira que o ataque atravessa e o plano dele; sem os dois, é reescrito e não derruba os outros achados | `scripts/lib/veredito.js` | `/sworn:review`, na contagem da lente de segurança | `cloudflare/security-audit-skill` |
| google/elephant-goldfish-model | A contestação de um achado só conta com o caminho e a linha citados e conferidos | `scripts/lib/veredito.js` | `/sworn:review`, quando um achado é contestado | `google/elephant-goldfish-model` |
| google/elephant-goldfish-model | A conferência mecânica do plano antes de codar: caminhos, símbolos e comandos que existem | `scripts/lib/plano-conferir.js` | `/sworn:review-plan`, e a rota de plano quando um plano é aberto | `google/elephant-goldfish-model` |
| google/elephant-goldfish-model (egm-drift-report) | Onde o código se afastou do plano, cruzado por script em vez de relido | `scripts/lib/drift.js` | `/sworn:drift`, e a rota de etapa ao fechar uma etapa | `egm-drift-report` |
| mattpocock/skills | A lente que julga a mudança contra o pedido da tarefa, num eixo separado do padrão de código | `scripts/lib/veredito.js`, `scripts/preparar-revisao.js` | `/sworn:review`, a lente `escopo` | `mattpocock/skills` |
| mattpocock/skills | "Achei a causa" só com o defeito reproduzido | `scripts/lib/evidencia.js` | Fim do turno, no portão de fecho | `R-mattpocock` |
| mattpocock/skills | O segredo no texto do handoff nega a gravação, antes de qualquer passe livre | `scripts/portao-escopo.js` | Antes de gravar em `.sworn/handoff/` | `mattpocock/skills` |
| obra/superpowers | O diagnóstico de sessão com um analista por dimensão, e só o achado de citação conferida | `scripts/lib/diagnostico.js`, `skills/diagnose/SKILL.md` | `/sworn:diagnose`, e a rota de diagnóstico | `obra/superpowers` |
| obra/superpowers | Cada decisão autônoma numa linha, com o custo se errado, contada no fim do turno | `scripts/lib/continuo.js`, `scripts/portao-fecho.js` | Fim do turno | `R-superpowers` |
| obra/superpowers (MIT) | A depuração por causa raiz na rota de defeito: o defeito reproduzido com um teste vermelho antes do conserto, o erro lido inteiro, o que mudou, cada fronteira instrumentada e uma hipótese por vez | `scripts/lib/roteador.js` | A mensagem do dono que fala de erro, bug ou quebra, ou que cola uma pilha de erro | `obra/superpowers` |
| pbakaus/impeccable | A revisão sem isolamento leva a marca DEGRADADO até a resposta que diz pronto | `scripts/preparar-revisao.js`, `scripts/apurar-ronda.js`, `scripts/portao-fecho.js` | `/sworn:review --degradado`, e o fim do turno | `R-impeccable` |
| pbakaus/impeccable | A cor comparada já convertida: a mesma cor escrita de jeitos diferentes é a mesma | `scripts/lib/design.js` | Edição de estilo e foto da tela | `impeccable` |
| akitaonrails/ai-memory | O handoff relido depois da compactação é dado escrito antes, não ganha da instrução de agora | `scripts/lib/reinjecao.js` | Abertura depois da compactação | `R-ai-memory` |
| deepseek-ai/dsh-superagent-prototype | As quatro classes em que cabe parar e perguntar ao dono do projeto, conferidas nesta ordem: credencial ou segurança, publicar ou enviar para fora, aparência, regra de negócio | `scripts/lib/continuo.js` | Fim do turno que para e pede ao dono do projeto | `R-dsh` |
| nextlevelbuilder/ui-ux-pro-max-skill | O `design.json` como sistema mestre, e o desvio declarado por tela | `scripts/lib/design.js` | Edição de estilo, e as lentes de tela na revisão | `ui-ux-pro-max-skill` |
| Nutlope/hallmark | O inventário do que a tela liga, antes e depois da mudança | `scripts/lib/inventario-tela.js` | `/sworn:review` de uma tela que já existia | `R-hallmark` |
| affaan-m/ECC | Os perfis de instalação: mínimo, padrão e estrito | `scripts/lib/projeto.js` | Leitura do `projeto.json`, e o `/sworn:init` | `R-ECC` |
| affaan-m/ECC | O desvio do gancho do git por outro caminho (o `--no-verify` fora do commit, a configuração trocada na linha, o apelido que esconde o comando) e os comandos do PowerShell que destroem sem `Remove-Item` barram | `scripts/lib/destrutivo.js` | Antes de `Bash`, `PowerShell` e `Monitor`, na trava do comando destrutivo | `R-ECC` |
| affaan-m/ECC | Antes do push, conferir o que sobe (as linhas de cada commit), não o que está no disco; o que não se leu sai como não conferido | `scripts/lib/push.js` | Antes do `git push`, no cartão do portão do commit | `affaan-m/ECC` |
| affaan-m/ECC | Notar o agente que repete a mesma chamada sem sair do lugar | `scripts/lib/laco.js` | Depois de cada ferramenta que passou (`scripts/marcar-trabalho.js`), do comando que falhou (`scripts/recibo-da-prova.js`), do subagente, do MCP e da falha de outra ferramenta (`scripts/contar-chamada.js`) e do texto da web (`scripts/texto-de-fora.js`) | `affaan-m/ECC` |
| affaan-m/ECC | Mostrar o que a configuração vinda do repositório desliga, em vez de obedecer calado | `scripts/lib/afrouxamento.js` | Abertura da sessão | `affaan-m/ECC` |
| affaan-m/ECC | O verde vazio não é prova: a suíte que rodou zero testes não vale | `scripts/lib/evidencia.js` | Fim do turno, o recibo da prova e a prova que o gancho roda | `affaan-m/ECC` |
| affaan-m/ECC | O caractere invisível ou de direção nas linhas que o commit acrescenta | `scripts/lib/aviso-commit.js` | O `git commit` que passa, no aviso do commit | `affaan-m/ECC` |
| vercel-labs/agent-browser | Só termo de comparação: a captura de tela do sworn é própria, pelo protocolo de depuração do Chrome | `scripts/lib/captura.js`, `test/sem-terceiros.test.js` | Foto da tela na revisão, e a suíte | `agent-browser` |
| storytold/craft-anything | A tela conferida contra a referência, largura por largura, com o que não se comparou listado à parte | `scripts/lib/conferencia-tela.js` | `scripts/conferir-tela.js`; o fim do turno trava a última conferência que não comparou tudo | `craft-anything` |
| storytold/craft-anything | A cobertura de cada camada da referência estudada, desconhecida até prova em contrário | `scripts/lib/referencia.js` | `/sworn:reference` | `craft-anything` |
| storytold/craft-anything | Os blocos do layout lidos na página | `scripts/lib/captura.js` | Foto da tela | `craft-anything` |
| Playwright MCP | O texto da página marcado como dado, o diálogo fechado e a rede assentada antes da foto | `scripts/lib/captura.js`, `scripts/capturar-tela.js` | Foto da tela | `Playwright MCP` |
| Playwright MCP | As ações por passos antes da foto | `scripts/lib/roteiro.js` | `scripts/capturar-tela.js --passos` | `Playwright MCP` |
| Playwright MCP | A árvore de acessibilidade comparada por largura | `scripts/lib/conferencia-tela.js` | `scripts/conferir-tela.js` | `Playwright MCP` |
| ChromeDevTools/chrome-devtools-mcp | O aviso de que a sessão roda uma versão do plugin diferente da instalada | `scripts/lib/versao-carregada.js` | Abertura da sessão | `ChromeDevTools/chrome-devtools-mcp` |
| Donchitos (radar de 2026-11-23) | O arquivo que o briefing pediu ao subagente e não existe vira cobrança | `scripts/lib/entrega-pedida.js` | Fim do subagente, e o fim do turno de quem o despachou | `Donchitos` |
| nizos/tdd-guard | O teste visto vermelho antes do verde, sem modelo | `scripts/lib/vermelho-antes.js` | Edição de teste, e o fim do turno | `nizos/tdd-guard` |
| emilkowalski/skills (MIT) | O roteiro de construção de tela: estados, foco, movimento | `skills/design/SKILL.md` | A rota de tela, na primeira edição de marcação ou estilo | `emilkowalski` |
| anthropics/skills (frontend-design, Apache 2.0) | Os sinais concretos de página genérica (cartões iguais com o mesmo raio e a mesma sombra, rótulo em caixa alta acima de cada título, numeração em conteúdo que não é sequência, a mesma entrada animada em cada seção) e o mesmo nome para a mesma ação em todo o fluxo | `scripts/lib/veredito.js` | `/sworn:review`, nas lentes de tela `ui-antiref` e `ui-microcopy` | `anthropics/skills` |
| Cursos Claude Code 101 e Claude Code in action | Perguntas das lentes da revisão: o teste afrouxado para passar e a regressão que não se testou | `scripts/lib/veredito.js` | `/sworn:review` | `Claude Code 101` |
| Curso Introduction to agent skills | A descrição de skill curta, com teto declarado, na rubrica | `scripts/lib/rubrica.js` | `/sworn:audit` e `/sworn:init` | `Introduction to agent skills` |
| Curso Introduction to MCP | Os servidores MCP de fora do `.mcp.json` no inventário do ambiente | `scripts/lib/ambiente.js` | `/sworn:init` e `/sworn:audit` | `Introduction to MCP` |
| Curso AI-native SDLC | Os requisitos numerados do plano, cada um com a sua prova | `scripts/lib/plano-conferir.js` | `/sworn:review-plan` | `AI-native SDLC` |
| sandeco/reversa | A passagem de sessão confere no disco o que cita: o caminho, o símbolo e o comando que não existem reprovam o `--conferir` | `scripts/lib/handoff-curto.js` | `/sworn:handoff` (o `--conferir`) e o gancho do Write ou Edit do handoff, que só avisa | `reversa` |
| Radar da semana (graphify, claude-seo e claude-mem) | O texto de fora é dado: o retorno do WebFetch e do WebSearch que fala com o modelo ganha um aviso no contexto, e todo subagente abre com a mesma regra | `scripts/lib/texto-de-fora.js`, `scripts/texto-de-fora.js` e `scripts/abrir-subagente.js` | gancho PostToolUse do WebFetch e do WebSearch, e o SubagentStart de todo subagente | `o texto de fora e dado` |
| andrewyng/openworker | O piso do arquivo que executa depois: o gancho do git, o fluxo do CI e o gancho do husky só se editam com a pasta deles nomeada no escopo | `scripts/lib/escopo.js` e `scripts/portao-escopo.js` | Antes de `Write` e `Edit`, em qualquer marcha | `andrewyng/openworker` |
| affaan-m/ECC | O que o projeto manda rodar e ninguém conferiu: o servidor MCP sem versão fixa e o gancho que aponta para script que não existe | `scripts/lib/ambiente.js` | Abertura da sessão | `affaan-m/ECC` |
| affaan-m/ECC | O documento que ficou atrás do código, visto pelo nome citado que sumiu dele, e não pela data do arquivo | `scripts/lib/docs-atuais.js` | Abertura da sessão | `affaan-m/ECC` |
| mvanhorn/last30days-skill | A variável de ambiente citada no README tem de existir no código | `scripts/lib/docs-atuais.js` | Abertura da sessão | `mvanhorn/last30days-skill` |
| mvanhorn/last30days-skill | Declarar num lugar só tudo o que se grava no projeto de quem usa, com um teste que reprova o que sair da lista | `scripts/lib/ambiente.js` | A suíte, que roda uma sessão inteira pelos ganchos | `mvanhorn/last30days-skill` |
| affaan-m/ECC | O que o dono desfaz calado, sem escrever nada, vira aviso no pedido seguinte | `scripts/lib/desfeito.js` | Depois de cada ferramenta (`scripts/marcar-trabalho.js`, `scripts/recibo-da-prova.js`) e no pedido seguinte (`scripts/abrir-turno.js`) | `affaan-m/ECC` |
| affaan-m/ECC | A prova do plano trocada depois de escrita é apontada | `scripts/lib/plano-conferir.js` | Edição do plano (`scripts/marcar-trabalho.js`) | `affaan-m/ECC` |
| affaan-m/ECC | O teste de quem usa o módulo mudado também tem de rodar | `scripts/lib/consumidores.js` | Fim do turno | `affaan-m/ECC` |
| affaan-m/ECC | O arquivo novo segue a convenção dos vizinhos da pasta | `scripts/lib/convencoes.js` | O arquivo novo gravado (`scripts/marcar-trabalho.js`) | `affaan-m/ECC` |
| mvanhorn/last30days-skill | O fim da ronda da revisão diz o próximo passo quando o motivo não o diz | `scripts/apurar-ronda.js` | Fim de cada ronda do `/sworn:review` | `mvanhorn/last30days-skill` |
| affaan-m/ECC | O texto que o dono não quer gravado, declarado como regra, barra a edição | `scripts/lib/conteudo-bloqueado.js` | Antes de `Write`, `Edit` e `NotebookEdit`, com a chave `conteudoBloqueado` | `affaan-m/ECC` |
| affaan-m/ECC | Formato e tipo só dos arquivos editados, com a ferramenta do próprio projeto | `scripts/lib/formato-e-tipo.js` | Fim do turno com arquivo editado | `affaan-m/ECC` |
| affaan-m/ECC | O comando de teste com o banco apontado para fora da máquina avisa | `scripts/lib/banco-de-fora.js` | Antes do comando de teste no shell, uma vez por sessão | `affaan-m/ECC` |
| affaan-m/ECC | A mudança que afrouxa o analisador que o projeto já tem, e o fluxo do GitHub inseguro, são apontados | `scripts/lib/aviso-commit-config.js` | O `git commit` que passa, no aviso do commit | `affaan-m/ECC` |
| affaan-m/ECC | O arquivo que o código carrega e que ficou fora do commit é apontado | `scripts/lib/aviso-commit-falta.js` | O `git commit` que passa, no aviso do commit | `affaan-m/ECC` |
| mvanhorn/last30days-skill | O código muda e o CHANGELOG diz: o commit sem a linha é apontado, no projeto que costuma escrevê-la | `scripts/lib/aviso-commit-falta.js` | O `git commit` que passa, no aviso do commit | `mvanhorn/last30days-skill` |
| affaan-m/ECC | Medir os próprios portões: o que cada um barra do que devia e do que não devia | `scripts/medir-portoes.js`, `scripts/lib/corpus-portoes.js` | A suíte (`test/medir-portoes.test.js`) e o comando à mão | `affaan-m/ECC` |
| mvanhorn/last30days-skill | O teto de linhas e de bytes por `SKILL.md`, travado por teste | `test/auditoria.test.js` | A suíte | `mvanhorn/last30days-skill` |
| [Felix Rieseberg](https://felixrieseberg.com/how-to-be-more-ambitious-a-tutorial-for-humans-with-models/) | Pedir "10x" à IA rende mais: aqui, só no pedido de melhorar, onde a medição com juiz cego não perdeu | `scripts/lib/roteador.js` | O pedido de melhorar o projeto, uma vez por sessão | `Felix Rieseberg` |
| [Anthropic, Harnessing Claude's intelligence](https://claude.com/resources/articles/harnessing-claudes-intelligence) | Tirar a instrução que o modelo de hoje dispensa: a persona e o ritual sem gatilho são apontados | `scripts/lib/frases-sem-ganho.js` | `/sworn:audit` e a auditoria da abertura | `harnessing-claudes-intelligence` |
| [Boris Cherny, 12 dicas do Claude Code](https://www.youtube.com/watch?v=vtI-k9Zt_LI) | Os documentos de princípios do projeto são apontados para a IA ler | `scripts/lib/reinjecao.js` | A abertura da sessão | `Boris Cherny` |
| [Boris Cherny, 12 dicas do Claude Code](https://www.youtube.com/watch?v=vtI-k9Zt_LI) | Quando a IA erra, perguntar que informação faltou, antes de escrever a regra | `skills/learn/SKILL.md` | A correção do dono, pelo `/sworn:learn` | `Boris Cherny` |

## Estudado e recusado

- **anthropics/claude-code-security-review**: as exclusões fixas da revisão de segurança (o que ela nunca reporta)
  foram medidas contra os achados da lente de segurança do sworn e ficaram de fora. Elas descartam a negação de serviço
  e o laço ou a leitura sem teto, e num plugin de ganchos o que trava o turno é dano: dos 723 achados da lente, 135
  caíam nessas exclusões e 62 deles se confirmaram, alguns graves.

O radar guarda, fora do repositório público, o resto do que estudou e descartou. Uma peça nova que vier de fora ganha
a sua linha aqui, com a marca no comentário de origem dela.
