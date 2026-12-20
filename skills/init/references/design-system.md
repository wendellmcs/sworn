# Step 5b — the design system

Read from Step 5b of [`SKILL.md`](../SKILL.md), only when the scan marked `temDesignSystem: true` or the project
has screens.

**Find it.** `temDesignSystem` only says that a **name** matched (`DESIGN.md`, `tokens.*`, `_tokens.*`,
`design.tokens.*`, `design-tokens.*`, `design-system-*`, `theme.css|ts|js`, `variables.css|scss`, or a
`design-system` folder); it returns no path. Locate those files yourself, outside the folders Step 1 skips, read them
and **confirm with the owner** that they really are the project's tokens (an authentication `tokens.ts` matches too).

**With no design system, extract one from the components that already exist**, never from an average taste. If it
cannot be extracted, **do not create the file**: the module is optional, and none is better than an invented one.

**Ask the anti-references before writing:** *"what must this interface not look like?"*. What it must **not** look
like is verifiable; what it should look like is not.

**Then write `.claude/sworn/design.json`** with `cores`, `raios`, `espacos`, `sombras` and `antiReferencias`. When the
tokens also name them, add the optional `tamanhos` (font sizes, like `13px`) and `fontes` (families, like `"Inter"`);
without them fonts are not checked. **If the file already exists, do not overwrite it without asking:** show the
owner what changes, field by field, and write only with their OK.

**A screen that already uses a value outside the system** may get a deviation, an item of the `desvios` list. Ask
first: "this screen uses <value>, which the system lacks; keep it only here, with what reason and until when?". Only
after their yes, write the item; never declare one just to make a value pass:

- `arquivos`: the paths of that screen, with a written folder (`src/checkout/**`); `**` or `**/*.css` is not valid;
- `motivo`: the reason, required;
- `ate`: optional end date, as YYYY-MM-DD;
- the extra values, in the same keys as the system (`cores`, `raios`, `espacos`, `sombras`, `tamanhos`, `fontes`).

**Style outside a style file.** The gates treat `.css`, `.scss`, `.sass`, `.less` and `.styl` as style. When the
tokens or the styles live elsewhere (a `theme.ts`, CSS-in-JS under `src/theme/`), ask the owner: "besides the `.css`
files, which files hold the colors, sizes or fonts of the screens? sworn will check them like the `.css` ones". After
their yes, add the paths to `.claude/sworn/projeto.json` with `Edit`, keeping the rest of the file, as
`"design": { "caminhosDeEstilo": ["src/theme/**", "tokens.ts"] }`, a list of globs relative to the root. The token
check, the commit gate and the blind review then treat those files as style. In a first init `projeto.json` only
exists after Step 7: keep the answer and put the key in that `Write`.
