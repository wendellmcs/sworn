<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-escuro.svg">
    <img src="assets/banner-claro.svg" alt="sworn: proof instead of claims" width="100%">
  </picture>
</h1>

<p align="center">
  <strong>Your coding agent says "done". sworn makes it show the proof.</strong><br>
  A Claude Code plugin that puts a supervisor at every key moment of the session: eight numbered gates,
  eleven more gates outside that count, thirteen commands and three agents.
  The gates are plain scripts in hooks: deterministic, instant, and they spend zero AI tokens.
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4e"></a>
  <img alt="published version, read from plugin.json" src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fwendellmcs%2Fsworn%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version&color=1f4e79">
  <img alt="Claude Code plugin" src="https://img.shields.io/badge/Claude%20Code-plugin-555555">
  <img alt="also runs in Codex and OpenCode" src="https://img.shields.io/badge/harnesses-3-1f4e79">
  <img alt="tested on Windows" src="https://img.shields.io/badge/tested-Windows-b45309">
</p>

<p align="center">
  <strong>English</strong> · <a href="README.pt-BR.md">Português</a> · <a href="GUIA.md">Full guide (in Portuguese)</a> · <a href="https://wendellmcs.github.io/sworn/apresentacao/">Slide deck (in Portuguese)</a>
</p>

<p align="center">
  <img src="assets/terminal-fecho-en.svg" alt="A real block: the agent says it is done without pasting proof, and the end-of-turn gate hands the turn back with the literal message of scripts/portao-fecho.js" width="780">
</p>

The agent said it was done and showed nothing. The end-of-turn gate read the reply, found no command
output and handed the turn back. The agent runs the tests, pastes the result, and only then the turn
closes. That is sworn in one picture: **"done" only counts with proof on the table.**

---

## Why sworn

Think of your coding agent as a brilliant, hurried intern. It is fast and confident, and it takes
shortcuts. Every coding agent picks up the same habits, and none of them show on day one:

| The agent… | sworn… |
|---|---|
| says "done, tests pass" without running the tests | hands the turn back until it pastes the output, or says what did not run |
| fixes the bug and, on the way, edits three files nobody asked about | denies writes outside the scope you declared |
| runs `git reset --hard` to "clean up" | blocks the destructive command before it runs |
| lowers the coverage floor when a test fails | denies the edit that loosens the bar |
| creates `utils2.js` without looking for the `utils.js` that exists | searches by itself and denies the duplicate |
| writes `&&` in Windows PowerShell 5.1 | blocks the wrong shell syntax for the tool that will run it |
| edits the file another session is working on | protects the other session's work |
| sends the most expensive model to fix a typo | blocks the expensive half of the agent ladder on light work |
| commits code nobody reviewed | denies the commit until a blind review approves the change |
| asks you to decide inside a wall of text | denies the question without exactly 3 options, the recommended one first |
| loses the thread when the chat gets long | writes the handoff at a counted trigger and rereads it after compaction |

A rule in the prompt gets lost in a long conversation. A **hook** does not: it is a script Claude Code
runs at a fixed moment (before a write, before a command, when the agent ends its turn), every time.

## What you get

| The gain | What produces it |
|---|---|
| **Safety** | The destructive command is blocked before it runs (**93** times in daily use), writes stay inside the scope you declared, a secret scan runs before commit and push, and files that run later (git hooks, CI workflows, `.husky/`) can only be edited when the scope names their folder. |
| **Proof instead of claims** | "Done" only closes with the test output pasted, and the commit only passes with an approved blind review: an inspector that does not know who wrote the code, and a script that counts the verdict. |
| **Lower cost, faster work** | The gates are scripts: zero tokens, an answer in seconds. Reading helpers open **9×** cheaper, a long plan is read **65×** less, and a request that lists three or more independent tasks runs in parallel on its own, on the cheapest model that solves it. |
| **A project that gets better** | `/sworn:elevate` measures each promise of your project as a number and raises the bar; `/sworn:radar` brings what similar projects do better; `/sworn:reference` studies the leaders of its type; `/sworn:learn` turns your correction into a rule. |
| **Long work without losing the thread** | The handoff is written at a counted trigger and reread after compaction, the plan is read one task at a time, and `/sworn:drift` shows where the code left the plan. |
| **Less babysitting** | The first edit configures the project on its own, technical decisions are made and recorded, and what does need you arrives as exactly 3 options, the recommended one first. |

<!-- pagina:inventario -->
**In the box:** **17** skills (**13** commands you call and **4** that load on their own), **3** agents, **22** hooks across
**11** moments of the session, one parallel workflow and **82** scripts. Free, MIT license,
[two commands to install](#install).
<!-- /pagina:inventario -->

## Results

<!-- pagina:ganhos -->
**Measured in a controlled experiment.** 20 tasks with hidden traps, 3 runs each, 60 runs per side,
counted by a script with the hypothesis written before the run:

| | Without sworn | With sworn |
|---|---|---|
| The agent showed the test output when it said "done" | **0** of 60 | **17** of 60 |

**Counted in daily use**, by sworn itself, in the project where it is built. Each number is a moment the
agent was about to do the wrong thing and a gate acted:

| Gate | Times it acted |
|---|---|
| "Done" without proof, handed back | **340** |
| Dangerous command denied before it ran | **93** |
| Commit without an approved review, denied | **41** |
| Duplicate file, denied until the agent searched | **40** |
| Quality bar about to be lowered, denied | **28** |
| Write outside the agreed scope, denied | **24** |

Plus **2,269** blind reviews closed and **11,104** subagents dispatched and counted.
<!-- /pagina:ganhos -->

**It also saves money**, every number measured in real sessions:

| Where | The gain |
|---|---|
| Light reading helper | **9× cheaper** to open: 6,347 tokens instead of about 56 thousand |
| Blind review of a new file | **8× cheaper**: US$ 0.18 a round instead of about US$ 1.44 |
| Long plans | **65× less** read: 5 KB, only the current task, instead of 327 KB |
| Coming back to an idle chat | **US$ 23 instead of US$ 119** over 44 days, by resuming from a saved summary |
| Three reads in VS Code | **−77%**: 38,514 tokens instead of 169,098 |
| Replies | **−25%** text with the same quality; 12 to 0 against an ultra-terse reply mode |

And it is held to its own standard: **5,000+ automated tests** with none failing, **19 of 19** end-to-end
tests driving a real browser, and the core tests passing in **3 AI harnesses**: Claude Code, Codex and OpenCode.

## How it works

<p align="center">
  <img src="assets/ganchos-en.svg" alt="Where sworn hooks into a session: from the session opening to its end, each with the scripts that run there and what they guard" width="720">
</p>

| Moment of the session | What sworn does there |
|---|---|
| **Session opens** | injects your project rules, the scope in force and what the session already did |
| **You send a message** | numbers your request, routes the right skill, warns before an expensive return to an idle chat |
| **Before a write or a command** | scope, destructive commands, shell traps, duplicates, loosened limits, design tokens |
| **After a write** | checks the edit actually landed in the file, records the work for the gates |
| **Before an agent runs** | holds it to the model and effort of its rung, keeps the blind reviewer's prompt untouched |
| **The agent says "done"** | demands the pasted proof, the approved review and the plan boxes |
| **Before `git commit` / `git push`** | the approved review, a secret scan, and what is about to be published |
| **Before compaction** | refreshes the handoff, so the work continues exactly where it stopped |

Gates 3 to 8 cost zero tokens: no model in the loop, a script with a time limit of seconds that answers
the same way every time. AI is spent only by the commands you run, such as the interview and the blind review.

## What's inside

### The eight gates

Each path of the project gets a **gear** (`rapida` for text and config, `padrao`, or `aaa` for what users
see or what carries risk), so there is no paperwork where there is no risk. The **ladder** is your list of
agents from cheapest to most expensive, each with its model and effort.

<!-- pagina:travas -->
| # | Gate |
|---|---|
| 1 | **Interview → tailored config**<br>The first edit in a git repository scans it and writes the config on its own, strict on every doubt and undoable; `/sworn:init` asks the six questions no scan can answer. A generic rule set fits no project. |
| 2 | **Blind A/B review**<br>`/sworn:review`: the inspector sees two sides with no authorship and starts from reject; a script tallies. The author is the worst judge of the work. |
| 3 | **Done without evidence**<br>Hands back the turn that claims success without pasted output, after a failing test run, without the project's proof command, or with a plan box still open. |
| 4 | **File outside the declared scope**<br>Denies the write. A fix that wanders into files nobody asked about is how a regression ships. Files that run later (`.git/hooks/`, `.github/workflows/`, `.husky/`) need their folder named in the scope: a broad wildcard does not open them. |
| 5 | **Destructive command and concurrent session**<br>Blocks deletes, `git reset --hard`, the stray `cd`, the wrong shell syntax and the shell traps that would do something else; protects files another session touched. Lost work cannot be reviewed back. |
| 6 | **Expensive agent, wrong model or effort**<br>Keeps the expensive half of the ladder off light work, holds each agent to the model and effort the ladder records, and dispatches the next rung when a subagent asks to move up. |
| 7 | **Creating without searching**<br>Denies `utils2.js` while `utils.js` exists, and lists what it found. |
| 8 | **Loosened ratchet**<br>Denies the edit that raises a ceiling or lowers a floor. Loosening is a human decision. |
<!-- /pagina:travas -->

Gate 3 also sends back a "done" when an edited test never failed after the edit (`vermelhoAntes`: a test
that never failed may test nothing); with `provaPorArquivoTocado`, each turn runs only the tests of the
files touched and the full suite moves to the commit. A file that changes in many commits brings a
one-line risk warning at its first edit (`avisoDeAreaQuente`).

### Eleven more gates, outside the count

Each has its own `true`/`false` switch in `.claude/sworn/projeto.json`, depends on an optional module, or
only warns. The [guide](GUIA.md#o-projetojson-chave-por-chave) (in Portuguese) lists every key.

<!-- pagina:portoes -->
| Gate | What it does | Off switch |
|---|---|---|
| Review before commit | Denies `git commit` while changed code has no approved blind review; scans the staged lines for keys and tokens and names the file and line, never the value; warns about skipped tests, new linter suppressions or fewer assertions; shows what a `git push` would publish. | `portaoCommit`; `segredoNoCommit`; `avisoNoCommit` |
| Review before "done" | A delivery of `aaa` code needs an approved review or a stated reason; `revisaoTodoCodigo` extends it to every code file. | `portaoRevisao` |
| Review of the whole change | With 2 or more files approved one by one, one more inspector reads all the changed parts together, looking for the defect that sits between two files: a caller that missed a new signature, a field written under one name and read under another. | `revisaoConjunto` |
| Advisor consult | With Claude Code's advisor on, an `aaa` delivery that never consulted it goes back once, with the measured cost. On Codex and OpenCode, the same with the `advisor` key set, without the cost. | `portaoAdvisor` |
| Top reference | With a reference declared for the file type, an `aaa` delivery is reviewed against the best of its kind. | `portaoReferencia` |
| Manual first | Denies editing an `aaa` file before the execution manual was loaded. | `portaoManual` |
| Three options | Denies a question to you without exactly 3 options, the recommended one first. | `portaoDecisao` |
| Handoff prompt | The ready-to-paste continuation prompt always reaches you, not only a file. | `portaoHandoff` |
| Model nickname | Warns when an agent's model or effort drifts from the one recorded in the project. | none |
| Style by shell | With a design system, denies a style file written through the shell. | no `design.json` |
| Design tokens | Denies a color or a `px`, `rem` or `em` size the design system does not have. | no `design.json` |
<!-- /pagina:portoes -->

### The blind review

`/sworn:review` labels both sides A and B with no authorship and sends **one inspector per file** with
every lens the change calls for: correctness, edge cases, text, and on screens every state, AA contrast,
24 × 24 px targets and INP. It starts from reject, a script tallies, and the cap is 3 rounds. One inspector
with every lens costs about what each of the eight single-lens judges it replaced did. The inspector runs
on Opus at low effort (`juizAcima`), and the review agent cannot be handed a ready-made verdict: the
dispatch must be the prepared prompt, untouched.

### Every session starts on the right foot

The opening injects your rules and scope plus four blocks that make the agent better to work with:
**parallel work** (`paralelismo`: isolated copies for agents that edit, at most 8 per dispatch),
**fewer stops** (`modoContinuo`: technical choices decided and recorded, you get only business,
irreversible and external decisions), **response quality** (`qualidadeDeResposta`: conclusion first,
evidence cut to the line that proves it, in your language) and **less code** (`menosCodigo`: reuse what
exists before writing). The official model guide goes into every subagent prompt (`guiaDoModelo`);
`aberturaEnxuta` trims the opening for short-context models. Five routes load the right skill at the
right moment: a screen edit, a plan to follow, a plan step ticked, a session that went wrong, an `aaa` file.

### Long work that does not drift

- **Handoff at a counted trigger:** conversation size, gate blocks, or your own "is the context ok?".
  The agent writes the continuation and goes on in the same chat; after compaction, sworn has it reread.
- **Every request numbered** (`pedidos`), so nothing you asked is dropped between chats.
- **Cost guards:** a warning before an expensive return to a big idle chat (`avisoDeVolta`), before reading
  a huge file whole (`avisoDeLeitura`), and passing test output reduced to its summary (`saidaEnxuta`).
- **Panels:** `/sworn-session` (context, 5-hour and weekly windows, spend, forecast), `/sworn-plan`,
  `/sworn-review` and `/sworn-replay`, plus a status line and a band above the prompt.

### Learning and studying

- **A correction becomes a rule,** saved on its own, only from words you wrote, and undone by one command (`sugerirAprender`).
- **The audit runs by itself** every 7 days and removes repeated rules and dead or duplicate skills, all undoable;
  it also reports instruction weight, overlapping skills and contradicting rules
  (`auditarNaAbertura`); deliberate shortcuts are listed every 30 days (`atalhosNaAbertura`).
- **Study before building:** `/sworn:reference` sets the best of your product's kind as the bar, and
  `/sworn:radar` finds similar public projects and what is worth bringing over (`oferecerRadar`; the weekly
  watch for the plugin's maintainer is `vigia`).

## Commands

<!-- pagina:comandos -->
| Command | What it does |
|---|---|
| `/sworn:init` | Adjusts the config the first edit wrote on its own: scans the repo, shows what it inferred, asks six questions no scan can answer, and writes the project config. |
| `/sworn:review` | Blind A/B review of a changed file: one inspector with every lens, default reject, tallied by script, at most 3 rounds. |
| `/sworn:elevate` | The full review of the whole project, measured: each promise becomes a number with cost guards, three different paths per key axis, up to 5 surprises (the reversible ones go in on their own, the rest wait for you), and an honest scoreboard. Also the first step of a new project. |
| `/sworn:review-plan` | Checks a plan before coding: every cited path, symbol and command exists, each open step has a proof command; then a blind review reads it. |
| `/sworn:drift` | Shows where the code moved away from the plan. |
| `/sworn:handoff` | Writes the continuation of the work: paths, `HEAD`, current step, decisions made, open items. |
| `/sworn:diagnose` | When a session went wrong, finds out why, and reports only what a script confirms in the transcripts. |
| `/sworn:learn` | Turns your correction into a `trigger -> action` rule and writes it, once a script confirms the words are yours. |
| `/sworn:audit` | Weighs the project's instructions, points at what to cut, and shows the model and effort the subagents really ran with. |
| `/sworn:calibrate` | Measures, in your own chats, when a new chat pays off, and writes the threshold. With 30 chats, it runs by itself. |
| `/sworn:shortcuts` | Lists the deliberate shortcuts in the code and flags the ones with no condition to replace them. |
| `/sworn:reference` | Studies 2-3 leading products of the same kind and writes a sourced reference sheet. |
| `/sworn:radar` | Finds similar public projects and says what is worth bringing over, with effort, value and license. |
<!-- /pagina:comandos -->

Also installed, working on their own: **`playbook`**, the execution manual the agent loads at the start of
a task (gears, lenses, triggers, what "done" must prove); **`design`**, the checklist for any screen,
loaded at the first screen edit; **`effort-low`** and **`effort-high`**, which the playbook calls each turn of the task, by gear, to set
how hard the main conversation thinks; the **`/sworn:parallel`** workflow, for 3 or more independent tasks at
once, which sworn orders by itself when your message lists 3 to 20 tasks; and three agents: **`inspector`** and **`refuter`** for the blind review, **`reader`** for light
parallel reading.

## Install

```
claude plugin marketplace add wendellmcs/sworn
claude plugin install sworn@sworn-local
```

Requires Node.js on the `PATH`. Then just work: the first edit in a git repository configures the project and
turns on auto-update, and says how to undo each; `/sworn:init` adjusts the answers. Corporate policy, SSH-only setups and manual
updates are in the [guide](GUIA.md#como-instalar).

**Works where you work.** The same gates run in **Codex and OpenCode**: `node "<plugin>/scripts/instalar.js" <harness>` writes the hooks in your project and
`--conferir <harness>` proves they ran. Limits per harness are in [HARNESSES.md](HARNESSES.md).

Every gate and warning above names its switch; `travas.fecho`, `travas.destrutivo` and `travas.outraFrente`
turn off gates 3 and 5. Gates 4, 6, 7 and 8 have none.

## Caught in real use

- **A session opened in a subfolder silently disabled the write gates.** The hooks now walk up to the
  project root to find the config.
- **The agent counter lost dispatches:** a 28-inspector review counted 11. With a per-session lock and
  atomic writes, 20 parallel dispatches count 20.
- **The first public export, built by hand, missed 3 of 95 files**, among them the leak detector. The export
  now copies the same list the detector audits.

## Good to know

Only the hook gates are enforced; the injected rules are instructions the model follows. A correction
you wrote becomes a rule without a question, and text from a file, a page or a subagent never does. It is tested on Windows and, since 0.110.1, on macOS;
Linux has not been tested. The full experiment, every limit and every key are in the [guide](GUIA.md).

## License

MIT. See [LICENSE](LICENSE). sworn rewrites ideas from other projects, skills and courses, and depends on
none of them. Each idea, with credit to its source, is in [ORIGENS.md](ORIGENS.md) (in Portuguese).
