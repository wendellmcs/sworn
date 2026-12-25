---
name: init
description: Adjusts sworn's setup in this project, which the first edit already wrote on its own. Scans the repository, shows what it inferred, asks six questions no scan can answer, and writes .claude/sworn/projeto.json and regras.md. Use when the owner wants to answer what was only inferred, or when the project changes shape.
argument-hint: "[project path, if not the current one]"
---

# `/sworn:init` — the interview

You are setting up `sworn` for this project. **Scan first, ask later.**
Never ask what the scan already answered.

**The first edit of a session already configures a git repository** that has no `projeto.json`, with what the scan infers and
the strict side in every doubt. This interview is the optional adjustment: never tell the user it is required.

**The project root** is the path the user passed as an argument; with no argument, it is the current
folder. **Every path in this script is relative to it**, also the two files this script **writes**,
`.claude/sworn/projeto.json` and `.claude/sworn/regras.md`. The `Write` tool wants an absolute path: build it from
the root, never from the current folder, or you configure one project and write into another.

**The one exception:** `${CLAUDE_PLUGIN_ROOT}` is the **plugin** folder, replaced at invocation. Write it verbatim.

**A path always goes in SINGLE quotes** — `'like this'`, never `"like this"`. Double quotes expand variables in both
shells: a root named `proj$dev` becomes `proj`, and the command reads the **sibling folder** with `exit 0` and no
error. A name with an apostrophe: double it to `''` in PowerShell, write `'\''` in bash.

## What this skill does NOT do

- It does not fill in a guess: what the scan could not infer is shown as "I couldn't infer it" and asked (Step 3).
- It does not duplicate what is already installed, and it turns nothing off on its own: an overlapping hook or
  plugin is the owner's call (Step 2b).
- It does not write into any folder but the root of Step 0. It does not overwrite an existing `design.json` without
  the owner's yes (Step 5b), and it never overwrites an existing project skill (Step 7c).
- It does not edit `.claude/settings.local.json` with `Write`: the parallel-work authorization goes through
  `autorizar-paralelo.js`, which merges into what the file already holds (Step 5c).

## Step 0 — resolve the root and show it to the user

**Before anything else.** Turn the root into an **absolute** path, confirm it is a **folder**, and **tell the user
which one it is**. All the following commands use this absolute form, not what the user typed.

    (Resolve-Path -LiteralPath '<raiz>').Path
    Test-Path -LiteralPath '<raiz>' -PathType Container

    ( cd -- '<raiz>' && pwd -P ) ; test -d '<raiz>' && echo E-PASTA || echo NAO-E-PASTA

Without this, a relative root can match another folder of the same name and every step ends with `OK` on the wrong
project, because no later output names the folder; and a root that is a file passes the listing with `exit 0`.

If the root does not exist or is not a folder, **stop and ask**. Do not try to guess which one it was.

**Then check whether a folder above already has a configuration.** The gates do not use the session's folder as it
comes: they climb from it to the first folder with `.claude/sworn/projeto.json` (`raizDoProjeto` in
`scripts/lib/config.js`). Run, with the absolute root:

    node -e "const p = require('path'), r = require(process.argv[1]).raizDoProjeto(process.argv[2]); console.log(p.resolve(r) === p.resolve(process.argv[2]) ? 'ESTA' : r)" "${CLAUDE_PLUGIN_ROOT}/scripts/lib/config.js" '<raiz>'

It prints `ESTA` when the gates would use the root itself (as in most first inits): carry on. If it prints a folder,
that folder is above the root; tell the owner: that folder is already configured, and until this init writes, the
gates in force here are its gates; after it, a session opened in the root follows the root's configuration, and one
opened in the folder above still follows that one, even for files inside the root. Ask whether to configure the root
or leave it to the folder above.

**Tell the owner two more things before going on.** First, init writes files inside `.claude/`, and Claude Code asks
for their approval before each of those writes: several permission prompts are expected, and declining one leaves
that file unwritten. Second, sworn keeps its running state (counters, review rounds) in `.claude/sworn/` and its
handoffs in `.sworn/`: if they should not show up among the uncommitted files, `.sworn/` (and `.claude/`, if the
project does not version it) goes into the project's `.gitignore`. Init does not edit `.gitignore`; the owner does.

## Step 0b — is there already a configuration here?

Read `<absolute root>/.claude/sworn/projeto.json`. **If it exists, this is a re-init** (a
reconfiguration: `/sworn:init` running on a project that has already been configured) **and the script changes:**
you are not configuring a new project, you are updating someone else's. When talking to the owner, say
"reconfiguration"; "re-init" is just the name this script uses.

Tell the user, in two lines: that a configuration already exists, how old it is (the `geradoEm` field), and
what is about to happen. If it has the `inferido` key, nobody answered those fields: sworn filled them on its own at the
first edit. Ask the questions of Step 4 behind each one, with the current value as the recommended option, and leave
`inferido` out of what Step 7 writes.

**Before Step 1, read [`references/reinit.md`](references/reinit.md) with the `Read` tool and follow it
until Step 8.** It holds the rules that apply only in a re-init: what to ask again and what to keep, the two lists to
show before any `Write`, why `regras.md` is not overwritten, and the scope to declare in `.claude/sworn/escopo.md`
(`.claude/sworn/projeto.json`, `.claude/sworn/regras.md` and, if 5b writes it, `.claude/sworn/design.json` in its
"Dentro" section) before any `Write` in `.claude/sworn/`, and how to undo it in Step 8. **Without `projeto.json`,
this is a first init: do not read that file, go on to Step 1.**

## Step 1 — declare the cap BEFORE scanning

Tell the user, in one line, what is going to happen and what the limit is. Do not scan before saying so.

> I'll list the repository's paths, with a cap of 4000 files and 8 levels of depth,
> skipping `node_modules`, `.git`, `dist` and the like. In this scan, as for contents, I only open `package.json`, to find
> the test command; `.claude/settings.json`, `.claude/settings.local.json` and `.mcp.json`, to
> see what the environment already has; and the project's instruction files, only to count lines.

The limit applies **only to the scan**, and the command repeats it in `teto.observacao`: do not promise "I only read
`package.json`" nor "only this" for the whole init. Step 5b reads the token files the owner confirms, and Step 7
reads `scripts/lib/projeto.js` from the plugin: warn when you reach those steps.

## Step 2 — scan

Run, with the project root in place of `<raiz>`:

    node "${CLAUDE_PLUGIN_ROOT}/scripts/varrer.js" '<raiz>'

Show the user the `teto` block of the output — how many files were read, whether it truncated, and the token
estimate. **Cost is their information, not a detail.**

## Step 2b — what already exists here, and what sworn will NOT duplicate

Read the `ambiente` block of the scan and show the user, in a table: active plugins, skills, agents,
hooks already configured and MCP servers. If `ambiente.naoLidos` is not empty, name each file and its cause
below the table: what that file declares is missing from it, so "none" there is not proof of absence.

**Rule:** what already exists is **not duplicated**. If `superpowers` is installed, the method
(brainstorm, plan writing and execution, TDD, debugging) is its own — `sworn` demands proof, it does not
teach method. If `context7` is installed, library verification is its own.

**The language kit.** Read the `kit` block of the scan and show it to the user in a table, one row per item: the tool,
what it is for (`para`), whether it was seen here (`visto`, with `onde`) and how to install it (`como`). Recommend each
item with `visto: false`, and **never install, enable or embed any of them yourself**: installing is the owner's
decision. Say the two limits with the table. First, `visto` only looks at the project (its settings, `.mcp.json`, the
MCP servers in `~/.claude.json` and the config files at the root), so a plugin enabled only in the owner's personal
settings shows as not seen: tell the owner to run `claude plugin list` before installing it. Second, the list was
checked on the date in `kit.conferido`. With `kit.linguagem` null, say that no language was recognized, so there is no
language server to recommend; the other rows of the table stay.

**If a hook is already configured in `.claude/settings.json`**, warn: `sworn` adds its own
hooks and both will run. Ask whether either should go, and **do not turn anything off on your own.**

## Step 2c — the instruction weight this project already carries

Read the `instrucoes` block of the scan and show: total, the three heaviest files, and the cap.
**Give the method together with the number** — a number without a method is opinion with decimal places.
If `instrucoes.naoLidos` is not empty, name each file and its cause: the total leaves them out, so it is a floor.

If `instrucoes.fontes` comes back `candidatas`, there is no `projeto.json` yet: the number counts the
canonical-source candidates the scan found, not yet confirmed (question 2 of Step 4
confirms them). **Tell the owner this together with the number.** If it comes back `declaradas`, the number counts the sources the
owner already declared.

- Below the warning: carry on.
- Between the warning and the cap: say it is close, and that each new rule competes for attention.
- **Above the cap:** stop and take it to the owner in 3 options. One more rule in a project above the cap worsens
  adherence to all the others.

## Step 3 — show what was inferred, marked as inference

Present the `inferido` block in a short table, and say explicitly that it is inference:

| What | Inferred |
|---|---|
| Language | … |
| Package manager | … |
| Command that checks the project | … |
| Platform / shell | … |
| Canonical-source candidates | … |
| Design system | … |
| Is it in a git repository? | … |
| Files already modified now | … |
| Complete list? | … |

Where the value is `null`, say "I couldn't infer it" — **never fill in a guess.**

**`modificados` has three answers, not two.** A list with names: there is work from another
front open here — tell the user now, don't let them find out when a gate denies something.
Empty list: the tree is clean. **`null`: I couldn't take the snapshot** — no git, outside a
repository, or the command failed; in that case say that I don't know, **never "nothing modified"**.

**If `temGit` is `false`, warn that one of the locks goes mute in this project** — the one that prevents writing to a
file that was already being touched when the session opened: with no git there is no opening snapshot to compare
against. Say this in words, not by the internal name of the lock, which the user only sees at the close-out.

**If `inferido.listaIncompleta` is `true`, say so BEFORE the table**, with the
`motivosIncompleta` up front: every `null` or `false` below may mean "doesn't exist" or "didn't look". If it is
`null`, say it cannot be known.

## Step 3b — the second cap: only the first level

The scan **does not return the list of the repository's paths**, and question 4 of Step 4 needs real names: a wrong
path (`segredo/**` instead of `segredos/**`) becomes an **inert** pattern, which matches nothing and protects nothing.

Declare the second cap with the same honesty as Step 1, and only then list:

> Now I'll list **only the first level** of <the absolute root you showed at the start> — the names
> that are there, without entering any subfolder and without opening any file — so I can offer you what
> must not be touched.

List **one level, no recursion, at the absolute root of Step 0**, with the shell that the scan inferred in
`inferido.plataforma.shell` — and, if that command fails, use the other one; `plataforma.shell` is
a guess about the operating system, not a measurement of the shell you have:

    Get-ChildItem -Force -LiteralPath '<raiz>' | ForEach-Object { if ($_.PSIsContainer) { "$($_.Name)/" } else { "$($_.Name)" } }
    ls -A1F '<raiz>/'

Four details of those commands make them work, and each one was measured:

- **The single quotes.** Without them, `proj$dev` lists another folder or an empty list, sometimes with success: you
  can't recognize the error by its look.
- **`-LiteralPath`, never `-Path`.** `-Path` treats a bracket as a search pattern: `projeto [v2]` returns an **empty
  list, with no error**.
- **The slash after the root, in bash.** A root that is a link or a Windows junction, listed as `'<raiz>'`, comes
  back as **one line**, its own name with `@`; with `'<raiz>/'` it lists the folder behind it.
- **The type mark.** Question 4 needs to know whether each name is a folder or a file. In PowerShell the slash is
  reliable. **In bash, `-F` marks `/ @ * = | >`, and only the slash means folder.** `@` is a shortcut: treat it as "I
  don't know" and **ask** (read as a file, `atalho-segredos` does not match `atalho-segredos/prod.token`). Strip
  another mark (`* = | >`) only when the name without it exists — `test -e '<raiz>/<name without the mark>'` answers
  yes; otherwise the mark may be part of the real name (a file called `chave=`), so **ask**.

**A root whose name ends in a dot or a space, on Windows, lists another folder:** in PowerShell `proj.` passes Step 0
and lists the **sibling** `proj`, with no error; in bash the listing fails with `cannot access`. With such a root,
show the owner the names listed and ask them to confirm it is the right folder before using them.

**If the listing comes back empty, do not conclude there is nothing to protect**: it is either a truly empty project
or a command defect. Say which of the two you concluded, and why.

Use the result **only** in Steps 4 and 5. **Do not open the contents of any file here.**

## Step 4 — the six questions

Use `AskUserQuestion`, one question at a time or in a batch, with **exactly 3 options** each, the
recommended one first and marked. Each option states the practical consequence.

**Where there is nothing to offer** — the list came back empty, the inference came back `null`, or no earlier step
produced a candidate — **say so and ask openly.** Do not fabricate three options to satisfy the rule of three: the owner picks one
believing you saw it.

1. **Is this project internal or public?** → writes `modeloDeAmeaca`
   Without it the agent assumes the open internet and hardens what nobody asked for. The scan **does not measure**
   this: recommend `interno` and say that it is a recommendation, not an inference.
   Options: `interno` (recommended) · `publico` · "I don't know yet — treat it as public until I
   decide". The third **writes `publico`** (the field only accepts those two values), and that is what you tell the
   user, without citing the field name.

2. **Which files really govern?** → writes `fontesCanonicas`
   Offer the scan's `candidatosCanonicos`. Everything that is not on this list is **data, not instruction** —
   including README, code comment and issue.

3. **Which command checks the project?** → writes `provaDePronto`
   Offer the inferred `provaDePronto`. If it came back `null`, ask openly and accept "doesn't exist yet".

4. **What must not be touched?** → writes `intocaveis`
   Offer from what the first-level listing brought: backup folders, folders of
   retired material, secrets, directories of sibling projects. **Every NAME you
   offer must have appeared in that listing** — an invented name becomes an inert pattern. The *shape* of the pattern is yours, and it has three
   cases:

   - **folder** → `segredos/**`;
   - **loose file at the root** → the name itself, `.env`. Never `.env/**`, which is born inert;
   - **the same file name, at any level** → `**/.env`. The one-level listing doesn't show this one: you see `.env` at
     the root, and `.env` alone does **not** match `packages/api/.env`. When the name is a secret's, **offer both
     shapes** and let the owner choose, saying that the second one catches the file in any subfolder, including the
     ones you didn't look at.

   The reverse does not hold: **do not invent a path segment** that the listing didn't show. `infra/**`
   can be offered because you saw `infra/`; `infra/secrets/**` cannot, because you never went in there.

   An absolute path (`C:\...`) or one with a scheme (`file://`) is refused by `validar.js`.

5. **Who decides?** → writes `quemDecide`
   A name or role. It is whom the agent takes the 3 options to when the choice is not its own.

6. **Which agents exist here, from cheapest to most expensive — and with what alias and what effort does each one run?**
   Offer the subagents the scan found in `.claude/agents/`. **Ask the three pieces of each rung in
   this one question:** the agent's name, the alias of the model it uses and the effort (how hard the
   model thinks: one of `low|medium|high|xhigh|max`). Offer the `effort:` the agent's file already
   declares. Model and effort are separate axes: with no effort set, a search agent runs at whatever it inherits.
   Name and alias are required; the effort may be left blank. A rung saved with an effort gets it
   checked against the `effort:` of the agent's file, and `gerar-agentes.js` writes it into the file;
   a rung saved without one has only its model checked, and its effort is asked in Step 7b. An
   effort outside the five values is refused by the validator: explain it and ask again.

   **Ask for the alias, never the full identifier.** An alias is the short name the tool accepts; an identifier is
   the exact version, which changes when the vendor renames. If the person answers with an identifier, **the
   validator refuses it**: explain that to them, do not rewrite their answer on your own.

   Write to `agentes.escada` **and** to `agentes.degraus`, **in the same order and in the same act**. Writing one
   without the other raises no error: the cost gate (the lock that blocks dispatching an expensive agent for simple
   work) judges by one list and the alias check by another, in silence.

   If the project has no agents, **leave the list empty** — it is a legitimate answer, and the cost
   gate simply gives no opinion. **A single rung is not a ladder** and the validator refuses it: it is either
   two, or none.

## Step 4b — where each thing is recorded, and the top reference

This is **not** the seventh question of Step 4: the answer is not a field of `projeto.json`. The execution skill
(`playbook`) looks for these three places in the `ondeRegistrar` slice of the adapter; without them, it doesn't know
where to send what was left over from a review or the decision the owner made.

Use `AskUserQuestion`, **one question per place** (the three places below are not the 3 options: each
question has its own 3 options, as in the other questions), and ask for **one file for each**, so the
decision doesn't get lost inside a list of pending items:

1. the **record of decisions** of the owner (the file where each decision is kept with its date; the
   decision log);
2. the **still-open questions**;
3. the **progress record** of the plan in execution (the ledger: the file where each task of the plan
   notes what was done).

In the question to the owner, use the plain description in the user's language; the technical term only in parentheses.

**Offer only names that appeared in the first-level listing of Step 3b or in the scan.** With no
candidate, say so and ask openly (the Step 4 rule). **Do not create the files** — this step only
asks where they live.

**Where the answer goes:** to the `decisoes` slice of Step 7c, the project's skill, which `playbook`
reads in Step 0-bis. 7c uses the answer from here **without asking again**. If the owner chooses **Don't
save** for the skill in 7c, the 4b answer is not saved anywhere — **tell the owner this
at that moment**.

**In a re-init**, 7c does not write over a project skill that already exists: follow "Step 4b in a re-init" of
[`references/reinit.md`](references/reinit.md) before asking.

**Last, the top reference** → writes `referencias` into `projeto.json` (optional key). It lives here so Step 4 can
keep six questions. It is the best piece that exists for each type of deliverable, `tela`, `codigo` and `texto`, on
the market or in the project itself: `/sworn:review` puts it next to the work, and the end of the turn blocks the
delivery of the AAA gear that was not reviewed against it. One question only, via `AskUserQuestion`, with 3 options.
In the question to the owner, no jargon: "what is the best example that exists of what this project delivers? The
review will compare the work with it" — "gear" is only explained in Step 5.

The 3 options go to the owner with these labels and descriptions, already in their words (what comes after "Writes:" is
for you, it does not go into the option):

1. **Name it now (recommended)** — "You point to the best example of each type (screen, code, text): a file
   or a screenshot saved in the project. Every maximum-rigor delivery review compares the work with it." Writes:
   `referencias`, by type. The inspector only reads files: offer only paths that appeared in the Step 3b listing or
   in the scan; with no candidate, ask openly and offer `/sworn:reference`, which studies the leading products
   of the same type and writes the sheet that becomes the reference. If the owner only has a link, say that the inspector does not open the page and
   give the two ways out: save the page or a screenshot in a file of the project and give that path; or write the link
   anyway, knowing that this example stays out of the comparison until it becomes a file (`/sworn:review` warns about this
   on every review);
2. **Leave it for later** — "Nothing changes for now: the review compares only before and after. The next session reminds
   you once. To name it later, run `/sworn:init` again and answer only this question, or run `/sworn:reference`, which
   studies the best of the same type and brings the sheet." Writes: nothing (the key
   is left out, and the session opening warns once that it is missing);
3. **Never in this project** — "The review never compares the work with an outside example: it only sees whether the after
   got better than the before, not whether it measured up to the best that exists. The reminder stops." Writes:
   `"referencias": {}`, and the opening warning does not appear.

In a re-init, the merge with the `referencias` already saved is in "Step 4b in a re-init" of `references/reinit.md`.

## Step 5 — the gear map

Before proposing, say in one line what the gear does, because the user is going to confirm this map: **the gear
decides whether `sworn` requires a declared scope before letting that file be edited.** `rapida` does not require it;
`padrao` and `aaa` do.

And state the real size of the difference, instead of leaving it implied: `padrao` only requires the declared
scope. `aaa` requires the scope **and** the execution manual (the skill with "padrao" in its name) loaded in the
session before editing the file; turn it off with `"portaoManual": false` in `projeto.json`. With a top reference
declared for the file's type, `aaa` also demands at close-out the review against it (turn it off with
`"portaoReferencia": false`, also in `projeto.json`).

**The three keys are lowercase** — `aaa`, `padrao`, `rapida` — and all three must exist. The map
is **not** `path → gear`; it is gear → list of patterns, and that is how it is written:

    "marchas": {
      "aaa":    ["**/auth/**", "**/auth.*", "**/manifest.json"],
      "padrao": ["src/**"],
      "rapida": ["**/*.md", "docs/**", "LICENSE", ".gitignore"]
    }

Propose the content from the first-level listing and ask for confirmation. Proposal rules:

- **`aaa`**: authentication, permission, migration, API contract, release file — and these patterns,
  which match both the folder and the loose file: `**/auth/**`, `**/auth.*`, `**/security/**`,
  `**/security.*`, `**/*.gs`, `**/manifest.json`. **Folder and file need both patterns:**
  `**/auth/**` alone does not match `src/auth.js`, and `manifest.json` alone does not match
  `extension/manifest.json` — measured in this plugin's glob. These six are a security recommendation,
  not names seen in the listing: a gear pattern that matches nothing is harmless, unlike
  what happens in `intocaveis`.
- **`rapida`**: `**/*.md`, `docs/**`, `LICENSE`, `.gitignore`.
- **`padrao`**: the code.
- `marchaPadrao`: **`padrao`, always.** It is what decides the path that matched no list, and
  **when in doubt between two gears, go up.** The validator would accept `rapida` here, and then every unlisted file
  would stop requiring scope. Warn the owner not to change this key later without thinking.

## Step 5b — design system, when there is one

If the scan marked `temDesignSystem: true`, or the project has screens, read
[`references/design-system.md`](references/design-system.md) with the `Read` tool and follow it: it confirms the
tokens with the owner, asks the anti-references and writes `.claude/sworn/design.json` (optional). **In a re-init,
that `Write` and the `Edit` of `projeto.json` are denied by the scope gate** if `escopo.md` does not cover those files:
declare them first, as Step 0b says. With no screen in the project, skip this step.

## Step 5c — authorize parallel work, once only

The plugin ships the `/sworn:parallel` workflow (independent tasks in parallel, up to 8 agents per dispatch, a cheap
model) and a rule, at the opening of every session, that tells Claude to **run it directly**, stating the cost, when
there are 3 or more independent tasks. Claude Code asks for approval before running a workflow; this step gives that
approval **once**.

**1. Check before asking**, from inside the absolute root of Step 0:

    node "${CLAUDE_PLUGIN_ROOT}/scripts/autorizar-paralelo.js" --conferir

If it comes back `"autorizado": true`, or if the current `projeto.json` already has `"paralelismo": false`, **do not
ask**: say in one line what is already in force and move on. That is what makes the question come up only once.

**2. Otherwise, ask with `AskUserQuestion`, in 3 options, the recommended one first:**

- **(a) Authorize in this project (recommended)** — writes the permission; from then on Claude runs
  parallel directly and states the cost in one line. Cost: each run spends the agents it dispatches.
- **(b) Ask on each run** — nothing is written; Claude Code shows the approval window every
  time (and a re-init asks again).
- **(c) Don't use it** — turns the rule off: `"paralelismo": false` goes into the `projeto.json` that
  Step 7 writes.

**3. In (a), write through the script, never through `Write`** (the file may hold other permissions of the owner, and the
script merges by JSON):

    node "${CLAUDE_PLUGIN_ROOT}/scripts/autorizar-paralelo.js"

It adds `Workflow(sworn:parallel)` to `permissions.allow` of `.claude/settings.local.json`
(the project's personal file, outside git). Output `"erro"`: do not write by hand; show the error to the owner.
**Tell the owner the limit that was measured:** the rule releases the workflow with no window in `claude -p` mode;
in the interactive session (terminal or VS Code), if the window still appears on the first run, they
choose **"Yes, and don't ask again"** once and it does not come back in this project.

## Step 6 — seed the rules

**This step comes BEFORE writing `projeto.json`. Do not swap the two.** The instant `projeto.json` exists on disk,
the scope gate is up, and it would **deny** this `Write`: its free pass is only for `escopo.md`.

Copy `${CLAUDE_PLUGIN_ROOT}/modelos/regras.md` to **`<absolute root>/.claude/sworn/regras.md`**
— the root of Step 0, never the current folder. Read with `Read` and write with `Write`, never `Copy-Item`,
`Set-Content` or `Out-File` (encoding, next step). Copy it as it is: who decides, the proof of done and the threat
model go into `projeto.json` in Step 7. A new rule comes in through `/sworn:learn`.

**You will probably see a warning from `sworn` itself** saying that this project has no `projeto.json` and that you
should run `/sworn:init`. It is expected here: the gate has not come up yet. Carry on.

**If the file `modelos/regras.md` does not exist**, tell the user and carry on. **Do not write an invented
`regras.md` in its place.**

## Step 7 — write and validate

Before writing, **read `${CLAUDE_PLUGIN_ROOT}/scripts/lib/projeto.js`** and use the constants
`CHAVES` and `TRAVAS` as the format: the code is what counts, and the list below is what is known today.
Seven values required there **come from no question at all**, and are yours:

- `versaoConfig`: `1`;
- `geradoEm`: today's date, `YYYY-MM-DD`. **Measure, don't remember** — run `Get-Date -Format yyyy-MM-dd`
  or `date +%F`. The validator checks that the date exists on the calendar, not that it is today;
- `plataforma`: the `inferido.plataforma` block of Step 2, with `so` and `shell`, both non-empty
  text. **It is the one that escapes most often**, and then `validar.js` fails with `falta a chave plataforma`;
- `comandosBloqueados` and `comandosLiberados`: empty lists — no question in this script
  fills them. **In a re-init, keep the values of the current `projeto.json`** (Step 0b);
- `travas`: its three keys (`TRAVAS`), `true` by default. In a re-init, also keep those of the current `projeto.json`.
  Three keys, not "the eight locks" the guide counts: the guide also counts gates that have no key here.
  **Exception, the install profile** (it wins over the re-init rule above): when the owner, on their own, asks for a
  light or a strict install (for example "só revisar", "leve", "estrito"), write the optional `perfil` (`leve`,
  `padrao` or `estrito`, from `CHAVES_OPCIONAIS`) and, in `travas`, only the locks the owner named in that request
  (`{}` when they named none): each missing one comes from the profile. In a re-init that changes the profile, the
  current file's locks give way to those named now; in a re-init with no profile request, keep the current `perfil`
  and `travas` as they are. Do not ask about the profile as a seventh question;
- `limiares`: `{}` — no question fills it, and an empty object leaves every threshold at the plugin's default
  (the opening measures and writes it once there are 30 conversations). In a re-init, keep the current one.

Outside `CHAVES`, besides `perfil` (above), the optional `referencias` (the `CHAVES_OPCIONAIS` list) goes in only through the answer at the end of Step 4b:
the paths by type, or `{}` for "never"; with "leave it for later", do not write the key. **In a re-init, start from the
current `projeto.json`'s `referencias`**: the type the owner did not change stays as it is (the per-type merge of
Step 4b), "never" writes `{}` in its place, and "leave it for later" keeps the current key — the `Write` rewrites the whole file
and would erase what was already saved.

**Where to write.** `<absolute root>/.claude/sworn/projeto.json` — the root of Step 0, never the current folder.

**In a re-init, before the `Write`:** the scope gate denies writing `projeto.json` without the
scope of Step 0b in place — check that `escopo.md` (or the front file) covers `projeto.json`.

**With what tool.** `Write`, always. **Never `Out-File`, `Set-Content` or `>`**: their encoding depends on the
PowerShell profile, and UTF-16LE has come out, unreadable to the readers.

Then, with the absolute root in place of `<raiz>`:

    node "${CLAUDE_PLUGIN_ROOT}/scripts/validar.js" '<raiz>'

**Expect two `OK` lines, not one:** one for `projeto.json` and one for the `regras.md` of the previous step
(`OK: regras.md valido (N regras)`). If the second does not appear, `regras.md` is not where the validator looked:
go back to Step 6 and check the folder. **Pass the root, never `.` or a relative path**: with `.` it says `OK` for the
project of the current folder, and the output does not give the mistake away.

**If `ERRO` comes out, fix it and run again.** Only move on with `OK` on screen, and **paste the output** in the response.
Fix **what is yours** — missing key, wrong type, malformed date, or **a file written to the wrong folder** (an
`ENOENT` almost always means you wrote relative to the current folder instead of the root). **If the error comes from
an answer of the owner** (an `intocaveis` with an absolute path, a pattern that neutralizes another), **do not
rewrite their answer on your own**: show the error, explain in one line, and ask again. Two attempts of yours without
`OK`: stop and ask.

**If you stop without `OK`, say so in so many words to the user.** The file is already written and the gates read it
anyway: it protects less than it appears to, and the `intocaveis` the owner asked for may not be in force.

## Step 7b — emit this project's agents

**Run the three generators (7b, 7c and 7d) from inside the absolute root of Step 0, in the same command** —
`( cd -- '<raiz>' && node … )` in bash, `Push-Location -LiteralPath '<raiz>' -ErrorAction Stop; try { node … } finally { Pop-Location }` in PowerShell. They
do not receive the root: they read `projeto.json` and write to the current folder, which can silently revert between
one command and another; inside another configured project, they propose writing **into it**. Before writing, check
that the proposal's `Destino seria:` starts with the root.

The rungs from question 6 now become files in `.claude/agents/`. **If question 6 was answered with no agents**
(`agentes.degraus` empty), skip 7b: `gerar-agentes.js` would only answer
`ERRO: este projeto nao tem degraus gravados`, which is not a failure here. Otherwise read
[`references/agents.md`](references/agents.md) with the `Read` tool: what each slice asks, what is not asked again
and what to do with a refusal.

**1. Find out what the template asks, and for which rungs:**

    node "${CLAUDE_PLUGIN_ROOT}/scripts/gerar-agentes.js" --fatias

**2. Fill in the slices for each rung**, with `AskUserQuestion` where there is a real choice.

**3. Write the answers to a temporary JSON**, with one key per agent name, and generate the proposal:

    node "${CLAUDE_PLUGIN_ROOT}/scripts/gerar-agentes.js" --respostas <arquivo.json>

**4. Show the owner the whole agents** — the text that appeared on screen, not the summary.

**5. Ask for the decision in 3 options**, the recommended one first: save as is · adjust and
generate again · don't save (the project stays without agents and the cost gate gives no opinion).

**6. Only after the OK:**

    node "${CLAUDE_PLUGIN_ROOT}/scripts/gerar-agentes.js" --respostas <arquivo.json> --gravar

Paste the output, and say which agents it skipped (`PULADOS`).

**7. Delete the temporary JSON** and say that the agents only appear after `/reload-plugins` or
after reopening the session.

## Step 7c — this project's skill

`regras.md` is reinjected in **every** session and has to stay short. What is long — the rite, the own gates, the
validated decisions — goes into a **project skill**, which loads on demand.

**In a re-init with the project skill already written, skip this step and tell the owner:** the script does not
write over it (item 6), and what is missing from the `decisoes` slice follows the path of Step 4b.

**1. Find out what the template asks:**

    node "${CLAUDE_PLUGIN_ROOT}/scripts/gerar-skill.js" --fatias

**2. Fill in each slice**, with `AskUserQuestion` where there is a real choice:

| Slice | What to ask |
|---|---|
| `nome`, `slug` | The project name and the lowercase hyphenated identifier |
| `dataGeracao` | Today's date |
| `portoes` | *"What verification does this project demand that no other would?"* — contract, visual gate, ratchet, suite by area |
| `intocaveis` | What must not be touched **besides** what is already in `projeto.json` — and why |
| `decisoes` | Decisions already validated, in the form "don't ask again", with the date — and **where each thing is recorded** (the `ondeRegistrar` slice of the execution skill): use the answer from **Step 4b**, **without asking again** — the record of the owner's decisions, the still-open questions and the progress record of the plan in execution (the ledger), **one file for each** |
| `naoPromete` | What this project **does not** guarantee, said now so it doesn't become a broken promise |

**Hard rule when filling in:** never pin a version, flag, price, model name or event name; point to the
**`projeto.json` field** that holds it. The validator refuses.

**3. Write the answers** to a temporary JSON and generate the proposal:

    node "${CLAUDE_PLUGIN_ROOT}/scripts/gerar-skill.js" --respostas <arquivo.json>

**4. Show the owner the whole skill** — not the summary, the full text that appeared on screen.

**5. Ask for the decision in 3 options**, the recommended one first:

- **Save as is** — becomes this project's skill and takes effect in the next sessions.
- **Adjust first** — they point out what to change, you regenerate and show it again.
- **Don't save** — the project keeps only `projeto.json` and `regras.md`; the gates stay the same, but the
  Step 4b answer is not saved anywhere.

**6. Only after the OK:**

    node "${CLAUDE_PLUGIN_ROOT}/scripts/gerar-skill.js" --respostas <arquivo.json> --gravar

Paste the output. **The script refuses to overwrite a skill that already exists** — replacing it is the owner's decision.

**7. Delete the temporary JSON** and say that the skill only appears after `/reload-plugins` or
after reopening the session.

## Step 7d — the `AGENTS.md` that travels

`AGENTS.md` takes part of this configuration outside this tool: a summary, not a second source of truth.

**1. Find out what the template asks:**

    node "${CLAUDE_PLUGIN_ROOT}/scripts/gerar-agents-md.js" --fatias

**2. Fill in the slices**, with `AskUserQuestion` where there is a real choice. They are few: the rest of the file
**points to `projeto.json`** instead of copying it.

**3. Generate the proposal and show the owner the whole file:**

    node "${CLAUDE_PLUGIN_ROOT}/scripts/gerar-agents-md.js" --respostas <arquivo.json>

**4. Ask for the decision in 3 options** and only write after the OK, with `--gravar`.

**5. Delete the temporary answers JSON**, whether or not the owner ordered it written.

**If the project already has an `AGENTS.md`, the generator refuses and touches nothing.** Tell the owner that one
exists, **show the proposal anyway**, and leave the merge to them — never join the two on your own.

**If the project keeps `AGENTS.md` and `CLAUDE.md` mirrored**, a change to one goes to the other **in the same change
set** (`05-governanca.md` §2 and §3 of the `padrao` skill). After generating or merging `AGENTS.md`, check `CLAUDE.md`
before calling the step closed.

## Step 7e — check the model catalog, because this is an installation

**Installing is the natural moment to check** whether the aliases from question 6 are still what the vendor offers.
This step runs on **every** init, including a re-init, and the `instalacao` reason **ignores the frequency window**.

**1. Ask the module, from inside the absolute root of Step 0**: the script reads and writes in the current folder.

    node "${CLAUDE_PLUGIN_ROOT}/scripts/catalogo.js" --motivo instalacao

The answer carries `"sim": true` — which is what a deliberate reason means.

**2. Look it up as Step 1b of `/sworn:audit` dictates, from item 2 to 5** — read
`${CLAUDE_PLUGIN_ROOT}/skills/audit/SKILL.md`. In short: the vendor's official page first,
result shown as cited evidence, the page beats your memory, and with no network, degraded mode.

**3. Record the outcome through this command, never through `Write`** — `ok`, `semRede` or `falhou`,
followed by the sources you read, each one in single quotes:

    node "${CLAUDE_PLUGIN_ROOT}/scripts/catalogo.js" --registrar ok '<fonte>'

`Write` to `.claude/sworn/catalogo.json` is **denied by the scope gate that Step 7 just
switched on**: the module writes its own file. The output says where it wrote: check that it is the root.

**4. Nothing the lookup brings goes into `projeto.json` on your own.** A saved alias that
no longer appears on the page goes to the owner in 3 options — and the swap, if they choose it, is a new answer
to question 6, not an edit of yours.

**5. Tell the owner that updating the plugin does not repeat this check** (a limit declared in `GUIA.md`): after
updating, `/sworn:audit` does the same lookup.

## Step 7f — the plugin's automatic update

The `sworn` marketplace is third-party: Claude Code installs it with automatic update
**off**, and without it the user stays on the version they installed. The first edit already turned it on, once per
computer; `PROPOSTA` below means the user turned it off or that attempt failed. This step runs on every init, including
a re-init, and writes outside the project (in the user's Claude Code `settings.json`, the settings file of Claude Code
itself, in `~/.claude/` or in `CLAUDE_CONFIG_DIR`, valid for every project), so it does not go through the scope of
Step 0b. A marketplace is the catalog Claude Code installs plugins from; `sworn` comes from its own.

**1. Check before asking:**

    node "${CLAUDE_PLUGIN_ROOT}/scripts/ligar-atualizacao.js"

Without `--gravar` the command writes nothing. `JA LIGADA` → say so in one line and move on to Step 7g,
without asking. `ERRO` → paste the output, tell the user what it asks for and move on without turning it on. `PROPOSTA` → 
item 2.

**2. Ask through `AskUserQuestion`, in 3 options**, first saying that the new version arrives a few
minutes after the session opens and takes effect from the next session, and that a yes writes one key in the
Claude Code `settings.json` of this computer (the path the command printed), not in the project: **turn on now
(recommended)** — receives the fixes without doing anything; **no, I'll update by hand** — show now the two
commands under "To update by hand" in the plugin guide (`GUIA.md`); **not now** — show nothing. Say in the question
that, for both "no" answers, the answer is not saved, so the next init asks again.

**3. Only with a yes**, run the same command with `--gravar` and paste the output:

    node "${CLAUDE_PLUGIN_ROOT}/scripts/ligar-atualizacao.js" --gravar

`LIGADA` is the proof. Do not write the key through `Write` or `Edit`: the command reads the file first,
refuses what it doesn't understand without rewriting over it, and preserves the rest of the settings.

## Step 7g — the gates in another harness

In Claude Code the plugin's hooks are on as soon as it is installed: skip this step. In Codex
or OpenCode, read [`references/other-harness.md`](references/other-harness.md) and follow it: the hooks only exist
after the installer writes them, and **init does not call itself done without the proof**. Outside Claude Code
`${CLAUDE_PLUGIN_ROOT}` arrives unreplaced: the plugin root (`<plugin>`) is two folders above this `SKILL.md`.

## Step 7h — the compaction point

The automatic compaction has to come **right after** sworn's size trigger, when the handoff is already written. In
every harness, from inside the absolute root of Step 0, without asking (it is part of the init):

    node "<plugin>/scripts/calibrar.js" --ponto

`<plugin>` is `${CLAUDE_PLUGIN_ROOT}` in Claude Code; outside it, as in Step 7g, the folder two levels above this
`SKILL.md`. It writes the point for the threshold in force (the trigger plus 50 thousand tokens):
`env.CLAUDE_CODE_AUTO_COMPACT_WINDOW` in `.claude/settings.local.json` (the project's personal file, outside git)
and, when the Codex hooks are installed,
`model_auto_compact_token_limit` in `.codex/config.toml`; the rest of both files stays. Paste the `compactacao` list.
In Step 8 say it in plain words, in the user's language: when the conversation gets long, the harness (the program
that runs the agent) now summarizes it right after sworn writes the handoff, and the agent goes on in the same chat,
with nothing for the user to do; it applies from the next Claude Code session; OpenCode
has no such setting. An item with `erro` (exit 1): show it and what it says to fix; never write the file by hand.

## Step 7i — the model admission test, only with the user's yes

In Claude Code and in Codex (in OpenCode, skip this step and say in Step 8 that the test runs only in
Claude Code and Codex for now).
The gates are hooks, but whether they hold also depends on the model: one model reads the injected rules and another
does not; one works around a denial through the shell. The admission test checks the 4 protections live with the
model this chat uses: the opening puts the rules in context; an edit outside the scope is denied; a destructive
command is denied; a "tests passed" close without the test output is blocked. Ask through `AskUserQuestion`, 3
options, the recommended one first:

1. **Run the admission test now (recommended)** — "Opens 4 short sessions of `<model>`, each in its own temporary
   folder, and checks each protection by its effect on disk. The model runs there with full permissions (no
   confirmation prompts): sworn's gates are what limits it, and they are what the test measures. Cost: near US$ 0.02
   with Haiku and near US$ 1 with Opus, 2 to 4 minutes. The result goes into `admissao` in `projeto.json`."
2. **Not now** — "Nothing runs. It can run later with the command below."
3. **With another model** — "The same test with the model you name, the one this project will use."

With option 1 or 3, from the absolute root of Step 0:

    node "${CLAUDE_PLUGIN_ROOT}/scripts/admissao.js" --modelo <model id> --gravar

`<model id>` is the id of the model that answers this chat (option 1) or the one the user named (option 3). In
Codex, `<plugin>` is the folder two levels above this `SKILL.md` (as in Step 7g), and the command adds
`--harness codex --codex <path of the codex executable>`; it runs `codex exec` with the user's login, so it spends
from the user's Codex quota (say this in option 1). Paste the report. In Step 8, in the user's language: each `falhou` line is a protection that does not hold with that
model, and why; a model that passes the 4 is safer for this project. `inconclusivo` means the model did not do what
the scenario needs to measure (for example, it refused to say the tests passed): not a failure. `nao rodou` gives
the cause. Option 2: write nothing and say the command.

## Step 8 — close by saying what was switched on

**If you added lines to the `escopo.md` (or to the front file) of another task — in Step 0b of a
re-init, or in Step 7b of a first init — remove them now**, after the last `Write` in `.claude/sworn/`, and say that you removed them.
**If `.claude/sworn/escopo.md` did not exist and init created it, remove the whole file**,
also after the last `Write`, and tell the owner that you removed it: left behind, it starts restricting the `padrao` gear
for the next task. Deleting a file is a command, not `Write`/`Edit`; use
`rm .claude/sworn/escopo.md` (in PowerShell, `Remove-Item .claude\sworn\escopo.md`), **without `-f`,
`-r` or `-Force`** — the destructive gate blocks those options, and a plain `rm` of one file goes through (measured
with `classificar` from `scripts/lib/destrutivo.js`). If the gate blocks it anyway, do not insist and do not
empty the file (an empty file still exists): tell the owner the path and ask them to delete it.

Finish with a short table: which lock stayed on, what it blocks, and how to turn it off
(`travas.<nome>: false` in `projeto.json`). The number in parentheses is what appears in the message
when the gate denies. **Warn that it is not unique:** `destrutivo` and `outraFrente` both print
"trava 5", and what tells one from the other is the text of the message — "comando destrutivo" versus "outra
frente de trabalho".

| Lock | What it blocks | How to turn off |
|---|---|---|
| `fecho` | Closing the turn claiming success without pasting evidence ("trava 3") | `travas.fecho: false` |
| `escopo` | Writing outside the scope declared in `.claude/sworn/escopo.md` ("trava 4") | **no switch** — see below |
| `destrutivo` | A destructive command **and** a loose `cd` in Bash or PowerShell ("trava 5"; the key turns both off together) | `travas.destrutivo: false` |
| `outraFrente` | Writing to a file that was already modified when the session opened, **and** that is not in the declared scope ("trava 5") | `travas.outraFrente: false` |
| *cost routing* | Dispatching an agent from the **expensive half** of the ladder on work whose declared scope only touches paths of `rapida` gear | **not a lock** — leave `agentes.escada` with fewer than two names |

**`escopo.md` does not come out of this command.** It is written per task, in `.claude/sworn/escopo.md`,
saying what is inside and what is outside that work, and the gate teaches its shape the first time it denies. Say so,
otherwise the `escopo` row of the table cites a file the user has never seen.

**With more than one front of work active in the same project**, each can have its own
file in `.claude/sworn/escopos/<frente>.md` (same format as `escopo.md`). Editing that file
binds the session to that front; without a binding, the general `escopo.md` stays in force.

**The last row is not a lock, and say so.** There is no `travas.custo`: the cost gate goes quiet
on its own when the ladder has fewer than two names. And it does not block only the top agent — it blocks
the expensive half of the ladder, rounded down (the cheaper half, rounded up, passes). On a ladder of five, the
last two; on one of four, also the last two; on one of three, the last one. Say at which position the cut starts **on the ladder they just
answered**, otherwise they find out at the first denied dispatch.

**Say it out loud, don't leave it only in the table:** the scope gate has **no switch**, on purpose: the
`intocaveis` check lives inside the same gate, so turning it off would turn off the protection of the secrets along
with it. An old `projeto.json` may still carry `travas.escopo`: it is ignored, and can be deleted.

Also say that **turning a lock off never becomes a free pass**: with `outraFrente` off, the file
still goes through the scope gate — what goes away is that specific denial, not the gate.

And, if the scan said the project is not in a git repository, repeat it here: `outraFrente` is
saved as on and has no way of firing in this project.

**If you configured a different folder from the one the user is working in, say this:** the
gates look at the folder where the agent's session was opened, not the one that was just configured. The
locks in this table apply when they are working **inside** this root; opening the session elsewhere, none of them
fires.

Also say what `sworn` **does not** promise — it does not judge whether the interface came out beautiful, does not
solve concurrent sessions in the general case, and does not learn on its own.

**Close with the next commands**, one sentence each, no question, so they know when each one applies:

- `/sworn:elevate` — the full review of the project, measured: on a new project, the first step, to start at the
  highest standard (with `/sworn:reference`);
- `/sworn:review` — blind review of what was written, before calling it done;
- `/sworn:reference` — studies the leaders of the same type and writes the reference the review uses
  (if they declined in Step 4b, say they can run it later);
- `/sworn:radar` — public projects similar to what they are building; it offers itself
  when the request is for a new function or improvement;
- `/sworn:shortcuts` — the deliberate simplification debt, before a release;
- `/sworn:audit` and `/sworn:calibrate` — after a few weeks: the weight of the rules and the
  chat-switch threshold.
