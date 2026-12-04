# slliks

> 🇧🇷 [Leia em português](README.pt-BR.md)

`skills`, backwards. A small CLI that installs agent skills (folders with a `SKILL.md`)
straight from a GitHub URL, into your project or into your user skills folder.

It only asks about what you left out. No telemetry, no runtime dependencies, no lockfile
in your project: it just copies the skill folder to the right place.

```bash
npx slliks add https://github.com/anthropics/skills/tree/main/skills/pdf
# or, installed globally (npm i -g slliks), use the short alias:
lliks add anthropics/skills -s pdf -g
```

## Commands

| Command | What it does |
|---|---|
| `slliks add <source>` | Install skill(s) (aliases: `install`, `i`) |
| `slliks find <source>` | List the skills available at a source, with their descriptions |
| `slliks list` | List installed skills (`ls`) |
| `slliks remove <name...>` | Remove installed skills (`rm`), links included |
| `slliks link [name...]` | Symlink `.agents/skills` into the other agent folders |

## Supported sources

- `owner/repo` or `owner/repo/path/to/skill`
- `https://github.com/owner/repo`
- `https://github.com/owner/repo/tree/<branch>/<path>`
- `https://github.com/owner/repo/blob/<branch>/<path>/SKILL.md`
- `https://raw.githubusercontent.com/owner/repo/<branch>/<path>/SKILL.md`

If the source has several skills, it shows a list to pick from; or pass `-s <name>` (repeatable) / `--all`.

## Options

| Flag | |
|---|---|
| `-g, --global` | install for the user (`~`), available in every project |
| `-p, --project` | install in the current project |
| `-y, --yes` | never ask, use the defaults |
| `-a, --agent <list>` | `agents`, `cursor`, `claude` or `all` (comma separated) |
| `-d, --dir <path>` | explicit skills directory |
| `-s, --skill <name>` | pick a skill (repeatable) |
| `--all` | install every skill found |
| `-n, --name <name>` | rename the installed skill |
| `-f, --force` | overwrite (or replace a copy with a link) |
| `-l, --link` | one copy in `.agents/skills`, symlinks in the other folders |
| `--copy` | independent copy in each folder |

**Where does it go?** Skills are installed in `.agents/skills` by default. In a terminal it asks
what you left out: which skills (without `-s`/`--all`), project or user (without `-g`/`-p`), and
which other agent folders (`.cursor`, `.claude`) should get a symlink to the skill (without `-a`).
The folders that already exist come pre-selected; select none to keep only `.agents/skills`.
This works the same in the project and in your user folder (`~`).

Long skill lists scroll inside the terminal (`↑/↓`, `PgUp/PgDn`, `Home/End`), and a spinner shows
progress while the repo and the skill descriptions are being read.

With `--yes`, or outside a terminal (CI, scripts), it never asks: it installs in the project,
into `.agents/skills`, with no links (add `--link` to link into the agent folders that exist).
`$SLLIKS_AGENT` pins the folder.

## One folder for every agent (`--link`)

If you use more than one agent (Claude, Cursor…), you don't need a copy of the skill in each folder:

```bash
lliks add owner/repo -s pdf --link
# ✓ pdf → .agents/skills/pdf
#   ↳ .cursor/skills/pdf (link)
#   ↳ .claude/skills/pdf (link)
```

The real copy lives in `.agents/skills`; the other folders become relative symlinks to it
(junctions on Windows). Without `-a`, it links into every agent folder that already exists.
In interactive mode, that is the default answer; pass `--copy` to get independent copies instead.

Already have skills in `.agents/skills`? Unify them with `lliks link` (use `--force` to replace
old copies in `.claude`/`.cursor` with links). `lliks rm <name>` removes the copy and its links.

**Private repos / rate limits:** set `GITHUB_TOKEN` (or `GH_TOKEN`).

## Development

```bash
npm install
npm run build
npm test
```

See [AGENTS.md](AGENTS.md) for the project rules.
