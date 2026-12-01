# slliks

> 🇺🇸 [Read in English](README.md) (a documentação principal é em inglês)

`skills` de trás pra frente. Um CLI pequeno para instalar agent skills (pastas com `SKILL.md`)
direto de uma URL do GitHub, no projeto ou no seu diretório de skills de usuário.

Pergunta só o que você não informou, sem telemetria, sem dependências em runtime e sem lockfile no projeto:
ele só copia a pasta da skill para o lugar certo.

```bash
npx slliks add https://github.com/anthropics/skills/tree/main/skills/pdf
# ou, instalado globalmente (npm i -g slliks), use o atalho:
lliks add anthropics/skills -s pdf -g
```

## Comandos

| Comando | O que faz |
|---|---|
| `slliks add <source>` | Instala skill(s) (aliases: `install`, `i`) |
| `slliks find <source>` | Lista as skills disponíveis na fonte, com suas descrições |
| `slliks list` | Lista as skills instaladas (`ls`) |
| `slliks remove <name...>` | Remove skills instaladas (`rm`), incluindo os links |
| `slliks link [name...]` | Cria links de `.agents/skills` nas outras pastas de agente |

## Fontes aceitas

- `owner/repo` ou `owner/repo/caminho/da/skill`
- `https://github.com/owner/repo`
- `https://github.com/owner/repo/tree/<branch>/<caminho>`
- `https://github.com/owner/repo/blob/<branch>/<caminho>/SKILL.md`
- `https://raw.githubusercontent.com/owner/repo/<branch>/<caminho>/SKILL.md`

Se a fonte tiver várias skills, ele mostra uma lista para escolher; ou passe `-s <name>` (repetível) / `--all`.

## Opções

| Flag | |
|---|---|
| `-g, --global` | instala no usuário (`~`), vale pra todos os projetos |
| `-p, --project` | instala no projeto atual |
| `-y, --yes` | não pergunta nada, usa os padrões |
| `-a, --agent <list>` | `cursor`, `claude`, `agents` ou `all` (separados por vírgula) |
| `-d, --dir <path>` | diretório de skills explícito |
| `-s, --skill <name>` | escolhe a skill (repetível) |
| `--all` | instala todas |
| `-n, --name <name>` | renomeia a skill instalada |
| `-f, --force` | sobrescreve (ou troca uma cópia por link) |
| `-l, --link` | uma cópia em `.agents/skills`, symlinks nas outras pastas |
| `--copy` | cópia independente em cada pasta |

**Projeto ou usuário?** No terminal, se você não passar `-g`/`-p`, ele pergunta;
o mesmo vale para a pasta do agente (sem `-a`) e para quais skills (sem `-s`/`--all`).

Com `--yes`, ou fora de um terminal (CI, scripts), ele não pergunta: instala no projeto,
na primeira pasta que existir entre `.cursor`, `.claude` e `.agents` (senão `.cursor/skills`).
`$SLLIKS_AGENT` fixa a pasta.

## Uma pasta só para todos os agentes (`--link`)

Se você usa mais de um agente (Claude, Cursor…), não precisa de uma cópia da skill em cada pasta:

```bash
lliks add owner/repo -s pdf --link
# ✓ pdf → .agents/skills/pdf
#   ↳ .cursor/skills/pdf (link)
#   ↳ .claude/skills/pdf (link)
```

A cópia real fica em `.agents/skills`, e as outras pastas viram symlinks relativos para ela
(junction no Windows). Sem `-a`, ele cria links em todas as pastas de agente que já existem.
No modo interativo, se você marcar mais de uma pasta, ele pergunta se quer **Link** ou **Copy**.

Já tem skills em `.agents/skills`? Unifique com `lliks link` (use `--force` para trocar
cópias antigas em `.claude`/`.cursor` por links). `lliks rm <name>` remove a cópia e os links.

**Repos privados / rate limit:** defina `GITHUB_TOKEN` (ou `GH_TOKEN`).

## Desenvolvimento

```bash
npm install
npm run build
npm test
```

Veja o [AGENTS.md](AGENTS.md) para as regras do projeto.
