# AGENTS.md

Rules for humans and AI agents working on **slliks** (`skills`, backwards): a small CLI that
installs agent skills from GitHub into a project or the user's skills folder.
Binaries: `slliks` and the short alias `lliks` (same entry point).

## Language

- **English is the project standard**: code, identifiers, comments, CLI output, error messages,
  commit messages, PRs, issues and `README.md`.
- `README.pt-BR.md` is a translation. When `README.md` changes, update the Portuguese file in
  the same commit and keep both in sync (same sections, same flags, same examples).

## Principles

1. **Lean, not polluting.** No telemetry, no analytics, no lockfile or metadata files written
   into the user's project. Installing a skill means copying its folder, nothing else.
2. **Zero runtime dependencies.** Use only Node built-ins (`fetch`, `node:util` `parseArgs`,
   `node:readline`, `node:fs`). Dev dependencies (TypeScript, `@types/node`) are fine.
   Adding a runtime dependency needs a strong reason and an explicit decision.
3. **Ask only what is missing.** Interactive prompts appear only in a TTY and only for
   information not given by flags. `--yes`, `CI`, or a non-TTY must never block: fall back to
   the documented defaults.
4. **Never destroy user data silently.** Existing skills or real copies are only replaced with
   `--force`. Installs go to a temp dir first and are moved into place at the end, so a failed
   download never leaves a half-installed skill.
5. **Scripts get clean output.** The ASCII banner and colors are for interactive use only.
   Respect `NO_COLOR`. Errors go to stderr and set a non-zero exit code.

## Layout

| File | Responsibility |
|---|---|
| `src/cli.ts` | Argument parsing, commands (`add`, `find`, `list`, `remove`, `link`), output |
| `src/github.ts` | Source URL parsing, GitHub API (default branch, tree) and raw downloads |
| `src/skills.ts` | Skill discovery in a repo tree, atomic install, local listing, frontmatter |
| `src/targets.ts` | Agent folders (`.cursor`, `.claude`, `.agents`), project vs user, defaults |
| `src/link.ts` | Symlinks from agent folders to the canonical `.agents/skills` copy |
| `src/prompt.ts` | Dependency-free arrow-key `select` / `multiselect`, scrolls long lists |
| `src/spinner.ts` | TTY-only progress spinner (stderr) for network steps |
| `src/banner.ts` | ASCII logo shown on help and interactive `add` |
| `test/` | `node:test` suites, compiled to `dist-test/` |

## Behavior contracts

Changing any of these is a breaking change: document it in the README (both languages).

- **Agent folders**: `cursor → .cursor/skills`, `claude → .claude/skills`, `agents → .agents/skills`.
  `.agents/skills` is the canonical location for `--link`.
- **Default target**: project scope, `.agents/skills`. Precedence: `--dir` > `--agent` >
  `$SLLIKS_AGENT` > `.agents`. In a terminal, `add` then asks which other agent folders
  (`.cursor`, `.claude`) get a symlink, for project and user scope alike; non-interactive
  runs never create links unless `--link` is given.
- **Links are relative** on POSIX (`../../.agents/skills/<name>`) and junctions on Windows.
- **Skill names** are sanitized to `[A-Za-z0-9._-]`; downloaded paths must stay inside the
  skill folder (path traversal is rejected).
- **Auth** comes only from `GITHUB_TOKEN` / `GH_TOKEN`. Never log or persist tokens.

## Code style

- TypeScript `strict`, ESM (`"type": "module"`), imports with `.js` extensions.
- Small modules with one responsibility; keep `cli.ts` as orchestration only.
- Prefer clear error messages that tell the user the next step (e.g. "use --force").
- Comments explain *why*, not *what*.

## Workflow

```bash
npm install
npm run build   # tsc -> dist/
npm test        # tsc test build + node --test
```

- Every behavior change comes with a test in `test/`. Network calls are stubbed by injecting
  `fetch` into `GitHubClient`; tests must not hit the real GitHub API.
- Before committing: `npm run build && npm test` must pass.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org): `feat:`, `fix:`,
  `docs:`, `refactor:`, `test:`, `chore:`.
- `dist/` and `dist-test/` are build outputs and are not committed; `prepublishOnly` builds and
  tests before `npm publish`.
