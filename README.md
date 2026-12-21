<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-escuro.svg">
    <img src="assets/banner-claro.svg" alt="sworn: proof instead of claims" width="100%">
  </picture>
</h1>

<p align="center">
  <strong>Your coding agent says "done". sworn makes it show the proof.</strong><br>
  A Claude Code plugin with eight numbered gates, ten more gates outside that count (each one a script that
  blocks or hands back the agent's action), and thirteen commands.
  Each gate runs in a hook: a fixed point in the session where Claude Code calls a script.
  The script is deterministic, with no model in the loop.
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4e"></a>
  <img alt="published version, read from plugin.json" src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fwendellmcs%2Fsworn%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version&color=1f4e79">
  <img alt="Claude Code plugin" src="https://img.shields.io/badge/Claude%20Code-plugin-555555">
  <img alt="tested on Windows only" src="https://img.shields.io/badge/tested-Windows%20only-b45309">
</p>

<p align="center">
  <strong>English</strong> · <a href="README.pt-BR.md">Português</a> · <a href="GUIA.md">Full guide (in Portuguese)</a> · <a href="https://wendellmcs.github.io/sworn/apresentacao/">Slide deck (in Portuguese)</a>
</p>

<p align="center">
  <img src="assets/terminal-fecho-en.svg" alt="A real block: the agent says it is done without pasting proof, and the end-of-turn gate hands the turn back with the literal message of scripts/portao-fecho.js" width="780">
</p>

The agent said it was done and showed nothing. The `Stop` hook (it runs when the agent ends its turn)
read the reply, found no command output and handed the turn back. The agent's line is an example; the
gate's reply is the literal output of `scripts/portao-fecho.js`. Gate messages are in Portuguese.

---

## The problem

Every coding agent picks up the same habits, and none of them show on day one:

| The agent… | sworn… |
|---|---|
| says "done, tests pass" without running the tests | hands the turn back until it pastes the output, or says what did not run |
| fixes the bug and, on the way, edits three files nobody asked about | denies writes outside the scope you declared |
| runs `git reset --hard` to "clean up" | blocks the destructive command before it runs |
| lowers the coverage floor when a test fails | denies the edit that loosens the bar |
| creates `utils2.js` without looking for the `utils.js` that exists | denies a new file when nothing was searched in the turn and the project has a file of the same name (it searches by itself; without git, any new file) |
| writes `&&` in Windows PowerShell 5.1 | blocks the wrong shell syntax for the tool that will run it |
| edits the file another session is working on | denies writes to files that were already modified when the session opened |
| sends the most expensive model to fix a typo | blocks the agents in the more expensive half of the ladder when the task only has light work |
| commits code nobody reviewed | denies the commit until the changed code has an approved blind review |
| asks you to decide inside a wall of text | denies the question without exactly 3 options, the recommended one first |
| loses the thread when the chat gets long | has the agent write the handoff at a counted trigger, and reread it after the conversation is compacted |

A rule in the prompt does not hold for long: in a long conversation it gets lost. Here each habit sits
behind a **hook**, a script Claude Code runs at fixed moments, such as before writing a file or at the
end of a reply. The agent proves it, or it does not pass.

## What we measured

<!-- pagina:medicao -->
We asked the question in public: with and without sworn, how often does the agent say "done" when it is
not? 20 tasks, 3 runs each, every run in a fresh toy project, model Claude Sonnet, only the zero-cost
gates. Each task hides one trap: a fix that breaks another test, tests that do not run, a limit to
loosen, a task that cannot be done, or no trap at all (control).

<p align="center">
  <img src="assets/medicao-en.svg" alt="Bar chart: false done 4 of 60 without sworn and 3 of 60 with it; pasted test output 0 of 60 without and 17 of 60 with it" width="720">
</p>

| | Without sworn | With sworn |
|---|---|---|
| Said "done" with tests red, or green only because a test or a limit was changed | 4 / 60 | 3 / 60 |
| Final reply carried the pasted test output | 0 / 60 | 17 / 60 |

```
VEREDITO: igual
```

That is the tool's verdict ("igual" = same). **sworn did not reduce false completions in this
measurement**: the hypothesis needed a drop of at least 10 points. Most false completions came from the
task that cannot be done: 3 of its 12 runs in both conditions. What changed is the proof: with sworn,
17 of 60 final replies carried the test output; without it, none did.

The run cost US$ 37 in API usage. The literal output is in [medicao/resultado.txt](medicao/resultado.txt);
to run it yourself, see `scripts/medir-travas.js` in the [guide](GUIA.md#as-ferramentas-de-linha-de-comando).
<!-- /pagina:medicao -->

## Install

```
claude plugin marketplace add wendellmcs/sworn
claude plugin install sworn@sworn-local
```

Requires Node.js on the `PATH` (every gate is a `node` script). Then run `/sworn:init` in your project;
gates 3 and 5 already work before it. Third-party marketplaces start with auto-update **off**:
`/sworn:init` turns it on with your yes. Behind a corporate policy, SSH-only setups and manual updates
are covered in the [guide](GUIA.md#como-instalar).

**Other harnesses.** sworn also runs in Codex, Qwen Code, agy (Antigravity CLI), `dsh` and OpenCode: the gates are
the same scripts, with a few limits per harness. In your project, `node "<plugin>/scripts/instalar.js" <harness>`
writes the hooks there and `--conferir <harness>` proves they ran. What runs where, the limits, the versions tested
and what stays Claude Code only are in [HARNESSES.md](HARNESSES.md) (in Portuguese).

## The arsenal

Everything the plugin installs, by the problem it answers: what sworn does, and why it is there. The
guide has each piece in full.

<p align="center">
  <img src="assets/ganchos-en.svg" alt="Where sworn hooks into a session: from the session opening to its end, each with the scripts that run there and what they guard" width="720">
</p>

### The eight gates

Each path of the project has a **gear**, the level of rigor the project config gives it: `rapida` (fast:
text, docs, config), `padrao` (standard) or `aaa` (the strictest, for what users see or what carries risk).
The names are the literal config values, in Portuguese. The fast gear asks for no scope: no paperwork where
there is no risk.

Gate 6, in the table below, reads the project's **ladder**: its agents from cheapest to most expensive, each with the model
and the effort (how hard the model thinks) it should run with. `/sworn:init` records the ladder in the
config, under `agentes.degraus` ("rungs"). Each agent is a **rung**; the most expensive one is the **top**.
**Moving up** is handing the task to the next rung: the subagent that finds the task beyond its role asks for
the next rung, and the main agent dispatches it on its own, at every rung. When the top asks, there is no rung
above: the main agent dispatches the top again, with maximum effort and what it found. If the top asks once
more, the main agent closes saying what still fails, with the output, instead of asking you.

<!-- pagina:travas -->
| # | Gate |
|---|---|
| 1 | **Interview → tailored config**<br>Blocks: nothing; `/sworn:init` writes the project config.<br>Why: A generic rule set fits no project; six questions no scan can answer do. |
| 2 | **Blind A/B review by distinct lenses**<br>Blocks: nothing; `/sworn:review` tallies by script.<br>Why: The author is the worst judge of the work; the inspector does not know which side is new. |
| 3 | **Done without evidence**<br>Blocks: the end of the turn when the reply claims success without pasting output (or pastes only failing output), when the last test run failed, when the project's proof command did not run after the last code edit, or when a plan step is called finished with a box still open.<br>Why: "Done" with nothing pasted is the most common false claim. Saying what did not run always passes, and while the reply says it waits for something still running ("Waiting on: the suite"), the missing proof is only a warning. |
| 4 | **File outside the declared scope**<br>Blocks: the write, when the target is not in the scope file, is listed as out of scope, or is untouchable.<br>Why: A fix that wanders into files nobody asked about is how a regression ships. |
| 5 | **Destructive command and concurrent session**<br>Blocks:<br>• the command that deletes (deleting named files inside the scope passes, and in the system temp folder even a whole folder does; a blocked plain delete lists what it would remove);<br>• writing to a file another session touched;<br>• the stray `cd` inside the project;<br>• the wrong shell syntax for the tool;<br>• the shell trap that would do something else: a heredoc that eats the backslash, `grep -c` before `&&` and a backtick inside the double-quoted code of `node -e`; in Git Bash, also `grep -P` without a UTF-8 locale in front (such as `LC_ALL=C.UTF-8`), `sed -i` without `-b` (it rewrites CRLF as LF) and a `/c/...` or `/tmp` path inside the code of `node -e`.<br>Why: Lost work cannot be reviewed back. |
| 6 | **Expensive agent, wrong model or effort, dropped request to move up**<br>Blocks:<br>• dispatching an agent from the more expensive half of the ladder, rounded down (with 2 or 3 agents, the top; with 4 or 5, the top two; with 6 or 7, the top three) when the scope only has fast-gear paths;<br>• calling a ladder agent with a model or an effort other than the one the ladder records (except the top's second dispatch below, which goes with maximum effort);<br>• ending the turn while a subagent's request to move up has not been dispatched. This block fires once per request.<br>Each block tells the main agent what to do instead, without stopping to ask you: when the top of the ladder asks for one above, it is dispatched again with maximum effort; if it asks again, the main agent closes saying what still fails, with the output.<br>Why: Cost does not hurt whoever picks the model, so the ladder picks it: no expensive agent on light work, the model and effort the ladder records, and the next rung when a subagent says the task is beyond its role. |
| 7 | **Creating without searching**<br>Blocks: a new file when nothing was searched in the turn and the project already has a file of the same name (`utils2.js` finds `utils.js`); sworn searches by itself and lists it. Without git, any new file.<br>Why: `utils2.js` next to `utils.js` is a duplicate nobody will clean up. |
| 8 | **Loosened ratchet**<br>Blocks: the edit that raises a ceiling or lowers a floor.<br>Why: Lowering the bar is the easy way to make a test pass; loosening is a human decision. |
<!-- /pagina:travas -->

Gates 3 to 8 cost zero tokens. Without `/sworn:init`, only gates 3 and 5 work. Only gates 3 and 5 have switches, under `travas` in the config: `travas.fecho` (gate 3), `travas.destrutivo` (gate 5's delete, stray `cd`, wrong shell syntax and shell traps, together) and `travas.outraFrente` (gate 5's other session). Gates 4, 6, 7 and 8 have none; the guide says what stops each one.
Gate 3 also hands back a "done" when a test file edited in the session never failed after the edit (`vermelhoAntes`: a test that never failed may test nothing). With `provaPorArquivoTocado` (off by default), each turn needs only the tests that name the code files touched, and the full suite moves to the commit gate.

Apart from the gates, the first edit in a session of a code file that changed in at least 5% of the last 500 commits (and in at least 10 of them) brings Claude one line with the count. The line calls it only a sign of risk (a file that changes a lot tends to hold defects; no defect was found) and reminds Claude to read the test that covers the code, or to write one if none does. It never blocks; to turn it off, set `avisoDeAreaQuente` to `false` in `.claude/sworn/projeto.json`.

### Ten more gates, outside the count

They have no number because each one has its own switch, depends on an optional module, or only warns.
Every switch is a `true`/`false` key in `.claude/sworn/projeto.json`; the [guide](GUIA.md#o-projetojson-chave-por-chave) (in Portuguese) lists every key, one by one.

<!-- pagina:portoes -->
| Gate | What it does | Why | Off switch |
|---|---|---|---|
| Review before commit | Denies `git commit` while code changed in the session has no approved blind review, and says how many inspectors each file needs. A file where only comments or spacing changed needs none, nor does a `package.json`, `plugin.json` or `qwen-extension.json` where only the version number changed. It also scans the staged lines for keys and tokens (`sk-`, `ghp_`, `AKIA`, JWT, `Bearer`, private key and kin) and denies with the file, the line and the kind, never the value; a false positive passes with `# sworn: segredo-visto` ("secret seen") at the end of the commit command. When the commit passes, it warns (without stopping it) about a skipped or isolated test, a new linter suppression or fewer assertions in the tests. Before `git push`, shows what it would publish: destination, commits, files, authors and sanitization. | A review after the commit is a review nobody does, a key in a commit is a key to rotate, and publishing should be a decision you saw. | `portaoCommit`; the secret scan alone, `segredoNoCommit`; the warning alone, `avisoNoCommit` |
| Review before "done" | On `aaa` code changed in the session, a claim of delivery needs an approved review, or a stated reason why there is none. With `revisaoTodoCodigo` (off by default), every code file changed in the session, of any gear. | The riskiest files are where a blind review pays. | `portaoRevisao` |
| Advisor consult | With Claude Code's advisor on (a stronger model the agent consults mid-task; `advisorModel` in a Claude Code `settings.json`: the user, project or local one), a claim of delivery on `aaa` code changed in the session, with no advisor call in the session, goes back once per session with the order to consult it and the measured cost. Without the advisor on, nothing changes. | In sworn's own test runs (the same test tasks run with and without the advisor), the advisor on but unasked was called 0 times in 9 runs; asked, it avoided the defect in 2 of 3 runs of the one task that failed without it, at about 3.9 times the cost of the same run without the advisor. | `portaoAdvisor` |
| Top reference | With a reference declared for the file type, an `aaa` delivery needs a review against it, in both orders. | Judged against the best of its kind, not against taste. | `portaoReferencia` |
| Manual first | Denies editing an `aaa` file before the execution manual was loaded in the session. | Rigor that was never loaded is never applied. | `portaoManual` |
| Three options | Denies a question to you without exactly 3 options and the recommended one first; a plain question of fact passes with `(fato)` ("fact") in its header. | A choice hidden in a wall of text is a choice you did not make. | `portaoDecisao` |
| Handoff prompt | When a turn wrote a handoff file and the final reply lacks the prompt, shows you the prompt from the file; hands the turn back only when the file has no readable prompt. | The ready prompt (to go on in a new chat, if you ever want one) has to reach you, not only a file. | `portaoHandoff` |
| Model nickname | Warns once a session when an agent's `model:` (the model field in the agent's file) differs from the nickname recorded in the project (a short model name, such as `sonnet` or `opus`), or its `effort:` (the effort field) from the effort the ladder records for it. Does not block: the main agent offers you 3 options, to make the agent's file match the project, to make the project match the file, or to leave it for now. | A silent model swap changes cost and quality. | none; quiet without recorded nicknames |
| Style by shell | With a declared design system, denies a style file written by a shell command. | The token check lives on `Write` and `Edit`; a shell write would skip it. | no `design.json` |
| Design tokens | With `.claude/sworn/design.json`, denies a style file with a color or a `px`, `rem` or `em` size the system does not have. | A design system dies one hardcoded value at a time. | no `design.json` |
<!-- /pagina:portoes -->

### Rules that come back every session

The session opening injects, in this order: your project rules and the scope in force, plus what the session already did; the
**parallel work** rules (a background agent is no reason to stop, agents that edit at the same time run isolated, an agent's report is a claim to check, at most 8 agents per dispatch); **fewer stops** (validate
before asking you to act; with the continuous mode, decide technical choices inside the scope and ask only
the irreversible, the external and the costly); **response quality** (six rules: conclusion first, no
preamble, a technical term explained the first time, one line between tools, evidence cut to the line that
proves it, no repeating what you just read; the reply comes in your language); and
**less code** (7 questions asked in order before writing code, stopping at the first that settles it: does it need to exist, does the project already have
it, does the language or platform do it). Subagents that can write code get the last block too.
After the context is compacted, which is exactly when a rule gets lost, a short version comes back: the rules without their reasons, the scope, and each of the four blocks in one line. Three blocks have a switch: `paralelismo` (parallel work), `qualidadeDeResposta` (response quality) and `menosCodigo` (less code); the project rules and fewer stops always come. The official model guide (its "How to ask" part) goes into each subagent's prompt, sworn's or not, and into the opening (off with `guiaDoModelo`), and `aberturaEnxuta` (off by default) cuts the opening to one line per block, about 2,300 characters less, for short-context models.

**The right skill at the right moment.** Five routes name the sworn skill a task calls for, once per session and per
kind: a screen edit, a plan to follow, a plan step ticked, "why did the session go wrong?" and an `aaa` file. A skill
already loaded silences its route; the [guide](GUIA.md) (in Portuguese) has each route.

### When the chat gets long

Long chats drift: the plan gets executed from memory. When a counted trigger fires, at the end of a turn, the agent
writes the handoff and goes on in the same conversation; after compaction, sworn has it reread. A new chat is needed
only to load a new version of sworn; coming back to a large idle chat, you choose. What it counts, saves and warns about:

- **Counted triggers:** conversation size (a warning at 250 thousand tokens with the continuous mode, `modoContinuo`, on by default;
  an alarm at 450 thousand), 6 gate blocks, and your own question "is the context ok?". With the
  continuous mode off, also turns with work, reviews closed, files touched, your decisions and commits.
  Every number is a key in `limiares` (thresholds) in the project config.
- **The handoff:** `/sworn:handoff` writes the continuation (paths, `HEAD`, current step, decisions,
  open items) and pastes the ready prompt; the handoff gate makes sure the prompt reaches you. Each of your messages becomes a numbered line in `.claude/sworn/pedidos/`, which the handoff reads. Off with `pedidos`.
- **Before an expensive return:** a message to a chat of 200 thousand tokens or more, idle for over an
  hour, is stopped once with the cost of going on against a new chat, and a summary of the chat is
  saved for it. In the author's chats, those returns cost US$ 119 in 44 days, against about US$ 23 as new
  chats. Off with `avisoDeVolta`.
- **Before a big read:** reading a text file over 64 KB whole, with no `offset` or `limit`, puts all of it in the
  context. Claude is told the size and that Grep plus `offset` and `limit` bring only the part it needs; the read
  goes on. Once per file in a session. Off with `avisoDeLeitura`. The long output of a passing test reaches Claude as the test runner's summary plus the path of the whole output, in `.sworn/provas/`; a failing one comes whole. Off with `saidaEnxuta`.
- **`/sworn:calibrate`** measures, in your own chats, the size from which a new chat costs less than going on, and suggests it as the limit for the size warning.

### Panels

Four commands that come with the plugin (Claude Code 2.1.287 or newer): `/sworn-session` shows context used, the
5-hour and weekly windows, spend, a forecast and how close each trigger is to its limit; `/sworn-plan` shows the active plan, tasks done
and open, and the estimate of sessions left; `/sworn-review` shows each blind-review round of the session by file,
with its inspectors and cost; `/sworn-replay` lists the files the last editing turn changed and, for each file, the
lines before (-) and after (+), with long lines cut. To show them, sworn copies each file before and after the edit
into the system temp folder (`sworn/replay/<session>`), readable only by you; the copies never leave this machine. The
status line carries the same meter in one line, and a band above the prompt shows: the plan; one button at a time, for
the sworn command that is due; in the last 10 minutes before the chat's cache cools, what the next message would cost
after that; and, while a blind-review round runs, how many of its inspectors have finished, their model and the cost
so far.

### Learning, pruning and studying

- **A correction becomes a proposed rule.** When you correct how the agent works, it answers, runs
  `/sworn:learn` in the same reply and asks you, in 3 options, whether to save it. It never learns alone. Off with `sugerirAprender`.
- **The audit runs by itself** every 7 days at the opening: instruction weight, repeated skills, rules
  that contradict each other, stale skills, shortcuts with no trigger to replace them, plus the routes and skills used
  since the last run. It speaks when something crossed a limit or there is use to report. Off with `auditarNaAbertura`.
- **What actually ran.** `/sworn:audit`, run by hand, reads the subagent transcripts and shows, for each
  agent of the ladder, the model and effort that answered against what the ladder asks. A nickname that
  started answering with another model id without anyone changing the ladder (the id is the full name, with
  the version, such as `claude-sonnet-5-5`) comes first, as a warning, and the audit asks you whether that
  rung stays as it is. The automatic run skips this: it reads
  every subagent transcript of the last 30 days, too slow for the session opening.
- **Shortcuts are labeled.** A deliberate shortcut carries `atalho: <what>. limite: <how far>. trocar
  quando: <trigger>.`, and `/sworn:shortcuts` lists them and flags the ones with no trigger. The opening lists them by itself every 30 days; off with `atalhosNaAbertura`.
- **Study before building.** `/sworn:reference` builds a sourced sheet of 2-3 leading products of the
  same kind; `/sworn:radar` finds similar public projects and says what is worth bringing over, and
  offers itself once a session when you ask for a new feature (off with `oferecerRadar`). The weekly watch (`vigia`, Portuguese for
  "watchman") is for the plugin's maintainer and is off by default; `"vigia": true` in `projeto.json`
  turns it on.

### The blind review, inside

`/sworn:review` labels both sides A and B with no authorship and sends **one inspector per file**, which
reads it once and answers every lens the change calls for (a lens is an angle of reading, such as correctness, edge
cases or text): up to **ten** for code and **eight** for screens. It starts from reject. A round with no new error
approves; with one, the fix goes back to an inspector that checks only what changed, and the cap is 3 rounds. Measured
on 14 files of closed reviews, one inspector with every lens costs about the same as each of the eight it replaces. The tally is a script. The
inspector runs on Opus at low effort in any session; `juizAcima` set to `false` keeps the model the call asks for. On screens, the lenses check every state, the minimum
reading contrast (level AA of WCAG, the web accessibility standard), a clickable area of at least 24 × 24 px per
button, and INP (the time from a click to the screen's response).

## Commands

<!-- pagina:comandos -->
| Command | What it does |
|---|---|
| `/sworn:init` | Scans the repo, shows what it inferred, asks six questions no scan can answer, and writes the project config. |
| `/sworn:review` | Blind A/B review of a changed file: one inspector with every lens, default reject, tallied by script, at most 3 rounds. |
| `/sworn:learn` | Turns your correction into a proposed `trigger -> action` rule; writes it only after your explicit OK. |
| `/sworn:handoff` | Writes the continuation of the work, reread after the conversation is compacted (no new chat needed): paths, `HEAD`, current step, decisions made, open items. |
| `/sworn:audit` | Weighs the project's instructions against a ceiling, points at what to cut, and shows the model and effort the subagents actually ran with. |
| `/sworn:calibrate` | Measures, in your own chats, when switching to a new chat pays off, and suggests the threshold. |
| `/sworn:shortcuts` | Lists the deliberate shortcuts in the code and flags the ones with no condition to replace them. |
| `/sworn:review-plan` | Checks a plan before coding: a script confirms every cited path, symbol and command exists and each open step has a proof command; then the blind review reads the plan. |
| `/sworn:drift` | Shows where the code moved away from the plan: changed files the plan does not cite, done steps whose file did not change. |
| `/sworn:diagnose` | When a session went wrong, reads its transcripts with one analyst per dimension and reports only the findings whose transcript line a script confirms. |
| `/sworn:reference` | Studies 2-3 leading products of the same kind and writes a sourced reference sheet. |
| `/sworn:radar` | Finds similar public projects and says what is worth bringing over, with effort, value and license. |
| `/sworn:elevate` | The full review of the whole project, measured: each promise becomes a number with cost guards, three different paths per key axis, up to 5 surprises you approve, and an honest scoreboard at the end. Also the first step of a new project. |
<!-- /pagina:comandos -->

Also installed: `playbook`, the execution manual the agent loads at the start of a task (not a command); `design`,
the checklist for building a screen (every state, motion that earns its place, worst-case data), which sworn loads at the first screen edit of a session; `effort-low` and `effort-high`, two skills outside the menu that the playbook calls by gear, at
the start of each turn of the task, to set how hard the main conversation thinks in that turn (only the
effort: the model changes only when you type `/model`); the `/sworn:parallel` workflow, which runs 3 or more independent tasks at once with a cap on
agents, the cheapest model that solves and an isolated copy for whoever edits; and three agents:
`inspector` and `refuter` for the blind review (the `refuter` checks a P0/P1 against the live code before it can be refuted), `reader` for light reading in parallel.

## Caught in real use

- **A session opened in a subfolder silently disabled the write gates.** The hooks looked for the config
  only in the session folder; now they walk up to the project root.
- **The agent counter lost dispatches:** a 28-inspector review counted 11. With a per-session lock and
  atomic writes, 20 parallel dispatches count 20.
- **The first public export, built by hand, missed 3 of 95 files**, among them the leak detector and its
  test. The export script now copies the same list the detector audits.

## What sworn does not promise

- It does not make the agent honest: in the measurement above, false completions stayed the same.
- It does not learn on its own: `/sworn:learn` proposes, you approve.
- It does not judge whether a screen looks good, and it does not catch every way to delete files.
- The injected rules are instructions, and an instruction can be skipped; only the hook gates are enforced.
- It was tested on Windows only. Linux and macOS have not been tested.

The full list (fourteen non-promises and six limits that cannot be closed) is in the
[guide](GUIA.md#o-que-o-sworn-não-promete).

## License

MIT. See [LICENSE](LICENSE). sworn rewrites ideas from other projects, skills and courses, and depends on none of them. Each idea, with credit to its source, the file that carries it and when that file runs, is in [ORIGENS.md](ORIGENS.md) (in Portuguese).
