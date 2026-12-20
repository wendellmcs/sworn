---
name: handoff
description: Generates the continuation text (the handoff), with everything the work needs to continue exactly where it stopped, in this conversation after it is compacted or in a new chat. Use when a countable context-health trigger fires, when closing a stage of a long plan, or when the user asks.
argument-hint: "[short name of the work]"
---

# `/sworn:handoff` — the bridge over compaction

Drift starts when the plan begins to be executed from memory. **Handoff is a bridge over the compaction of the
conversation (and between chats), not a substitute for the plan**: each step still comes from the plan. The work goes on
in the same conversation: when the harness compacts it, sworn has the handoff reread.

**New chat that started from a summary** (`handoff/AAAA-MM-DD-retomar-<id>.md`, a mechanical snapshot of a stopped
chat's log): read it, check on disk what it says and, if the work calls for a full bridge, write the handoff here, in the
new chat — never in the stopped chat, which would rewrite the entire conversation.

## What this skill does NOT do

- It does not open a new chat nor tell the user to open one (one exception, in Step 3).
- It does not stop a background agent so the handoff can come out.
- It never writes a secret, credential or customer data.

## Step 1 — check the facts on disk, not from memory

**Background agents first**: a handoff written while one still works goes stale when it reports. Run:

    node "${CLAUDE_PLUGIN_ROOT}/scripts/agentes-rodando.js"

If it lists an agent, stop this skill here: tell the user in one line that the handoff comes when the last listed
agent finishes, that the work goes on in this conversation and that nothing is needed from them;
do not stop any of them and do not launch new ones, and go on with the work that does not depend on them. When the last
one's completion notice arrives, run this skill again. The script counts an agent as running until its record says it
finished, unless it was stopped or has written nothing for 30 minutes.

Then run, and paste the output:

    git -C . rev-parse HEAD
    git -C . rev-parse --abbrev-ref HEAD
    git -C . status --short
    node "${CLAUDE_PLUGIN_ROOT}/scripts/uso.js"

**A number that goes into the handoff is read from disk.** Never from the previous handoff, and never from memory.

## Step 2 — write the file

**First** bring the pending file and the owner's requests up to date, because the draft copies both from disk. The pending
list lives in one file, `.sworn/PENDENCIAS.md`, numbered, each item with its owner and date. Add each new item that has an
owner, and close the ones this session settled:

    node "${CLAUDE_PLUGIN_ROOT}/scripts/pendencias.js" --listar
    node "${CLAUDE_PLUGIN_ROOT}/scripts/pendencias.js" --adicionar --dono <who> --texto "<what is missing>"
    node "${CLAUDE_PLUGIN_ROOT}/scripts/pendencias.js" --fechar <n> --como "<commit, decision or why no action>"

The hook numbers every message of the owner in `.claude/sworn/pedidos/<front>.md` (`sem-frente.md` with no front; then
leave out `--frente` below). List the open ones and mark each one this session settled, with its evidence:

    node "${CLAUDE_PLUGIN_ROOT}/scripts/pedidos.js" --abertos --frente <front>
    node "${CLAUDE_PLUGIN_ROOT}/scripts/pedidos.js" --marcar <numbers> <feito|recusado|respondido> "<commit, D### or what was answered>" --frente <front>

`<numbers>` is `3`, `1-4` or `1-4,7`. `feito` carries the commit; `recusado`, the owner's decision that declined it;
`respondido`, a question that asked for no change, with what was answered.

Then draft it, from the project root:

    node "${CLAUDE_PLUGIN_ROOT}/scripts/handoff-curto.js" --slug <slug>

`<slug>` is the theme: lowercase ASCII letters, digits and `-`, starting with a letter or digit, up to 60 characters,
and never containing `retomar`. The script only prints: `arquivo: <path>` (`.sworn/handoff/AAAA-MM-DD-<slug>.md`) and the
text, with what it copies from disk. Replace each `<<...>>` mark with what it asks, keep the rest as it came, and write the
file with **Write** at that path: the hooks only recognize this session's handoff by a Write or an Edit. If the script
does not run, write the file by hand with the sections below.

**In a configured project, the scope gate (lock 4) can deny this Write**, and the Edit of the plan further below. Before
writing, put `.sworn/handoff/**` (and the plan's path, if you will mark boxes in it) under "Dentro" in the scope in force
(`.claude/sworn/escopo.md`, or the front's file in `.claude/sworn/escopos/`), with `Edit`, the reason on the same line,
without erasing the rest. The gate allows the edit of the scope file itself, but counts the expansion and flags it at the
close-out of the turn. If that edit is also denied, or the scope belongs to another task and the owner does not authorize
the expansion, write nothing: skip the check below and the plan marks, paste the handoff text in the chat, in a code
block, say it was not written and why, and go to Step 3. Never write it through another path that works around the gate.

Then check it:

    node "${CLAUDE_PLUGIN_ROOT}/scripts/handoff-curto.js" --conferir <path>

With `"ok": false` (exit 1), fix what `problemas` points to with Edit and run it again (the cap is 4 KB; a path, symbol or
script cited between backticks has to be on disk). Exit 2 means the file was not read at that path: take the path from the
`arquivo:` line and run it from the project root.

The sections, in this order:

1. **Reading order** — absolute path of the plan, the ledger and the previous handoff, in order.
2. **Topology** — each repository involved, with branch and **HEAD SHA**, from Step 1.
3. **Where we are** — the stage of the plan and the next one, **with the stage's text checked in the file**, not
   paraphrased. With a study in progress, the path of each sheet, the radar one (`.claude/sworn/radar/<AAAA-MM-DD>.md`) and
   the reference one (`.claude/sworn/referencias/`), and whether it is already in `referencias` or waits for the owner's yes.
4. **Human decisions already made** — in the form "do not ask again", with the date. Then the **autonomous decisions** of
   this session: each `Decisao:` line your answers wrote (what, why, cost if wrong).
5. **Pending items and blockers that are NOT findings of this session** — a pre-existing failure goes here, or the next
   chat will "discover" it. **A pending item is not dragged from handoff to handoff**: before the prompt, take the new
   ones that still have no owner or decision to the owner, all at once and in 3 options, and write here only what was decided
   or has an owner and place. Each request still open enters with its number; one that asks for a change in the plugin
   becomes a plan item.
6. **Method errors that cost time** — so they are not repeated.
7. **Third-party files left untouched** — from the `git status` of Step 1.
8. **Ready-to-paste prompt**, in a code block.

**If the session works on a plan**, let the plan panel (`/sworn-plan`) find it in the new chat:

- at the end of the **Objetivo** of the scope in force, the line `Plano: <path of the plan>` (in backticks if the path has
  a space). New plan: replace the old `Plano:`, do not add another;
- on each box this session ticks, its mark: `- [x] step (sN: what was done)`. A box ticked by an earlier session does not
  get this session's N;
- **the session's N:** the one in the note `(sessao N, ...)` this conversation already wrote in the Objetivo. Only a note
  this conversation wrote counts, before or after a compaction: a note that was already in the Objetivo when the
  conversation opened belongs to another session. With none, N is the highest number on disk among the notes in the
  Objetivo and the marks `(sN` of the plan, plus 1 (1 if there is none); write the note with it before ticking anything. If the N already sits
  in another session's note, use the next one: a skipped number changes nothing;
- plan with the stages in a table (1st column `Etapa`, `Fase`, `Item`...): on the stage the session closed, `[FEITO]` in
  the 1st cell, after the id copied from the table (`| **P2 motor** [FEITO] | ...`), and the mark `(sN: what was done)` in
  the last cell of the same row. The 1st `[FEITO]` ends the panel's own deduction from the `ETAPA <id>` in the Objetivo:
  when placing it, also place `[FEITO]` on every earlier stage already done and, when the notes say which session closed
  it, that session's mark.

## Step 3 — paste the prompt and keep working, in the same response

1. **Paste the ready prompt in the chat, in a code block** — the user must be able to copy it without opening anything;
2. say in one line that the handoff is written, **citing which trigger fired** (or that the user asked), and that the
   work goes on in this conversation. If the scope gate denied the write, say instead that no file was written and that
   the text in the chat is the only copy. Do not tell the user to open a new chat;
3. **go on with the next step of the work, if there is one; do not ask "shall I continue?".**

The one exception: a new version of sworn was installed in this session. It only loads in a new chat (`/clear` does
not reload the plugin), so then say it is time to open a new chat and point at the prompt above.
