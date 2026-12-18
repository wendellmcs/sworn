# Parallel work and the owner's visual choice, in full

Read section 1 before dispatching agents in parallel, and section 2 before showing the owner a visual choice or asking
for a manual action.

---

## 1. Parallel work

- **Keep the task in the main conversation when what happens along the way matters:** a test run whose whole
  output you must read, a step that depends on what the previous one found, a debug where the next command comes
  from the last output. The agent returns only its summary, and the detail you needed stays in its context.
- **Cost brake:** the cheapest model that solves the task (the project's model map rules);
  at most 8 agents per dispatch. Rigor remains an axis separate from cost.
- **3 or more independent tasks: run `/sworn:parallel` directly**, without asking, and say in one
  line how many agents, which model and the approximate cost. Claude Code only runs a workflow
  on request: the authorization given once in `/sworn:init` is that request; if the tool
  still refuses, tell the owner instead of working around it. Call: the Workflow tool with `name: "sworn:parallel"` and
  `args` = list of tasks (`[{"tarefa": "...", "edita": false}]`). It applies the brake by itself: 8 per
  dispatch (it says which were left out), Haiku for those that only read, Sonnet for those that edit, isolation for
  those that edit, and returns each result with the evidence the agent pasted.
- **Outside Claude Code there is no Workflow tool:** dispatch the harness's own subagents with the same brake (8 per
  dispatch, the reader for those that only read): `spawn_agent` with `agent_type: "sworn-reader"` in Codex, `agent`
  (Qwen Code; load it with `tool_search` first) or `task` (OpenCode) with `subagent_type: "sworn-reader"`; in agy and
  dsh, the default agent with the reader's role written in the briefing. Without isolation, never two agents editing
  the same files at the same time.

---

## 2. Visual choice and manual action

**Visual choice: show the image before asking.** An option described in text does not convey what
is seen, and a choice made without having seen it becomes rework the next day. First send the image (before ×
proposal × reference, or a photographed mock with the real sheet), **wait for the send to confirm** and only in the
next turn make the 3 options, saying in one sentence what the recommended one will **not** change. If the screen
shows a number, declare whether the truthfulness of the data was checked.

**The preferred medium is an Artifact page** (a private page on claude.ai, which you publish and the owner
opens through the link), when the session has the tool: before × proposal × reference side by side, in
light and dark, at the screen widths the project declares (with no declaration, those the product
demonstrably serves, stated on the page: the laptop one, and the phone one only if it runs on a phone —
a width it does not serve produces a false finding), so the owner can see, comment and ask for adjustment before
you touch the product. The rite is that of the
image: publish, wait for the link to confirm and only in the next turn make the 3 options. Without the
tool, the usual image. The page leaves the owner's computer: fictitious data only. If the screen has
customer data or credentials, swap in fictitious data before publishing, or stay with the local image.

**A manual action by the owner is a click-by-click walkthrough.** When the delivery requires them to work in a
console, panel, spreadsheet or browser: number the steps, say **what they will see on each screen**
(not only what to do), give the exact text of buttons and fields, say the expected result of each step
so they can check before moving on, and warn when an authorization screen is going to appear. Never
assume they know where something is. This is different from the decision format above, and both apply together.
