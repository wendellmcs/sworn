# Step 7g — the gates outside Claude Code

Read from Step 7g of [`SKILL.md`](../SKILL.md), only in Codex, Qwen Code, agy, `dsh` or OpenCode. There the hooks
only exist after the installer writes them, and **init does not call itself done without the proof**.

**1. Write the hooks, from inside the absolute root of Step 0**, naming the harness you are running in (`codex`,
`qwen`, `agy`, `dsh` or `opencode`; if you are not sure, ask the user). `<plugin>` is the plugin root, three folders
above this file:

    node "<plugin>/scripts/instalar.js" <harness>

Paste the output. It writes only the harness's own hook file, a block in `AGENTS.md` (in Qwen Code, `QWEN.md`), the
proof folder `.claude/sworn/ligado/<harness>/` and, in Codex, Qwen Code and OpenCode, the review and parallel agents
as `sworn-<role>` (`.codex/agents/`, `.qwen/agents/`, `.opencode/agent/`; the effort skills stay in Claude Code).
What it lists under `falta:` is a step only the user can take: in Codex, approving the hooks in `/hooks`; in `dsh`,
adding the official hook bridge to the `sworn` profile and opening `dsh --profile sworn`.

**2. Ask for those steps in one request**, plus a new session in this folder with any prompt.

**3. Check:**

    node "<plugin>/scripts/instalar.js" --conferir <harness>

Exit 0 with `ligados` is the proof: paste that line. Without it, Step 8 says that **the gates are off in this
harness** and lists the steps `--conferir` printed — never a table of locks that do not run.
