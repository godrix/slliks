#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseArgs } from 'node:util';
import { GitHubClient, parseSource, type RepoRef } from './github.js';
import {
  describeSkills,
  discoverSkills,
  installSkill,
  listLocalSkills,
  oneLine,
  sanitizeName,
  type RemoteSkill,
} from './skills.js';
import { AGENTS, CANONICAL_AGENT, baseDir, existingAgents, installTargets, scanTargets, type TargetOptions } from './targets.js';
import { linkSkill, linkTarget } from './link.js';
import { canPrompt, multiselect, select } from './prompt.js';
import { banner } from './banner.js';
import { withSpinner } from './spinner.js';

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code: number) => (s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const dim = c(2);
const green = c(32);
const red = c(31);
const bold = c(1);
const cyan = c(36);

const HELP = `${bold('slliks')} ${dim('(alias: lliks)')} — install agent skills from GitHub

${bold('Usage')}
  slliks add <source> [options]      install skill(s)
  slliks find <source>               list skills available at <source>
  slliks list [options]              list installed skills       (alias: ls)
  slliks remove <name...> [options]  remove installed skills     (alias: rm)
  slliks link [name...] [options]    symlink .agents/skills into other agent folders

${bold('Source')}
  owner/repo[/path]
  https://github.com/owner/repo
  https://github.com/owner/repo/tree/<branch>/<path/to/skill>
  https://github.com/owner/repo/blob/<branch>/<path>/SKILL.md

${bold('Options')}
  -g, --global          install for the user (~), all projects
  -p, --project         install in the current project
  -a, --agent <list>    agents | cursor | claude | all  (comma separated)
  -d, --dir <path>      install into an explicit skills directory
  -s, --skill <name>    pick a skill when the source has several (repeatable)
      --all             install every skill found at the source
  -n, --name <name>     rename the installed skill (single skill only)
  -f, --force           overwrite an existing skill (or replace a copy with a link)
  -l, --link            one copy in .agents/skills, symlinks in the other folders
      --copy            independent copy in each folder (skips the question)
  -y, --yes             never ask; use defaults (project + detected folder)
  -h, --help            show this help
  -v, --version         show version

${bold('Defaults')}
  Skills go to .agents/skills. In a terminal, add asks what you left out:
  which skills, project or user, and which agent folders (.cursor, .claude)
  should get a symlink to it. With --yes or no TTY (CI, scripts) it does not
  ask: project scope, .agents/skills only. $SLLIKS_AGENT sets the folder.
  Private repos / rate limits: set $GITHUB_TOKEN.
`;

function version(): string {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  return pkg.version as string;
}

function tilde(p: string): string {
  const home = os.homedir();
  return p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : path.relative(process.cwd(), p) || '.';
}

async function resolveSource(input: string, gh: GitHubClient) {
  const src = parseSource(input);
  const { ref, skills } = await withSpinner(`Reading ${src.owner}/${src.repo}…`, async () => {
    const ref: RepoRef = {
      owner: src.owner,
      repo: src.repo,
      branch: src.branch || (await gh.defaultBranch(src.owner, src.repo)),
    };
    return { ref, skills: discoverSkills(await gh.tree(ref), src.path, src.repo) };
  });
  if (skills.length === 0) {
    throw new Error(`No SKILL.md found at ${src.owner}/${src.repo}${src.path ? `/${src.path}` : ''} (${ref.branch})`);
  }
  return { ref, skills };
}

/** Description when the skill has one, otherwise where it lives in the repo. */
function remoteHint(s: RemoteSkill): string {
  return s.description || s.folder || '(repo root)';
}

/** Fetching every SKILL.md is the slow part on big repos, so it shows a live counter. */
function describe(gh: GitHubClient, ref: RepoRef, skills: RemoteSkill[]): Promise<RemoteSkill[]> {
  const label = `Reading ${skills.length} skill descriptions`;
  return withSpinner(`${label}…`, (sp) => describeSkills(gh, ref, skills, (done, total) => sp.update(`${label} ${done}/${total}`)));
}

/** Download with a spinner; the spinner is gone before the ✓/✗ line is printed. */
function install(gh: GitHubClient, ref: RepoRef, skill: RemoteSkill, dir: string, force: boolean): Promise<string> {
  return withSpinner(`Installing ${skill.name} (${skill.files.length} files)…`, () => installSkill(gh, ref, skill, dir, { force }));
}

function printRemote(skills: RemoteSkill[]) {
  const w = Math.max(...skills.map((s) => s.name.length));
  const room = (process.stdout.columns || 100) - w - 4;
  for (const s of skills) console.log(`  ${s.name.padEnd(w)}  ${dim(oneLine(remoteHint(s), room))}`);
}

async function cmdAdd(source: string, v: Values, t: TargetOptions) {
  if (interactive(v)) console.log(banner(version(), !!color));
  const gh = new GitHubClient();
  const { ref, skills } = await resolveSource(source, gh);

  let chosen: RemoteSkill[];
  const wanted = v.skill ?? [];
  if (wanted.length > 0) {
    chosen = wanted.map((w) => {
      const hit = skills.find((s) => s.name === w || s.folder === w);
      if (!hit) throw new Error(`Skill "${w}" not found. Available: ${skills.map((s) => s.name).join(', ')}`);
      return hit;
    });
  } else if (skills.length === 1 || v.all) {
    chosen = skills;
  } else if (interactive(v)) {
    const described = await describe(gh, ref, skills);
    chosen = await multiselect(
      `${skills.length} skills in ${ref.owner}/${ref.repo}, which ones?`,
      described.map((s) => ({ label: s.name, hint: remoteHint(s), value: s })),
      false,
    );
    if (chosen.length === 0) {
      console.log(dim('Nothing selected.'));
      return;
    }
  } else {
    console.log(`Found ${skills.length} skills in ${ref.owner}/${ref.repo}:`);
    printRemote(await describe(gh, ref, skills));
    console.log(`\nPick with ${bold('-s <name>')} (repeatable) or install everything with ${bold('--all')}.`);
    process.exitCode = 1;
    return;
  }

  if (v.name) {
    if (chosen.length !== 1) throw new Error('--name only works when installing a single skill');
    chosen = [{ ...chosen[0], name: sanitizeName(v.name) }];
  }

  if (v.link && v.copy) throw new Error('Use either --link or --copy, not both');
  if (v.link && t.dir) throw new Error('--link cannot be combined with --dir');

  if (!t.dir && interactive(v)) {
    if (!v.global && !v.project) {
      t.global = await select('Install where?', [
        { label: 'Project', hint: `${tilde(t.cwd)} (this repo only)`, value: false },
        { label: 'User', hint: '~ (all projects)', value: true },
      ]);
    }
    if (!t.agent && !process.env.SLLIKS_AGENT) {
      // The skill always lands in .agents/skills; the only question is which other agents see it.
      const existing = existingAgents(baseDir(t));
      const others = Object.keys(AGENTS).filter((a) => a !== CANONICAL_AGENT);
      const how = v.copy ? 'Copy' : 'Symlink';
      const picked = await multiselect(
        `${how} into other agent folders? ${dim(`(none = only ${showDir(t, CANONICAL_AGENT)})`)}`,
        others.map((a) => ({
          label: a,
          hint: `${showDir(t, a)}${existing.includes(a) ? '' : ' (will be created)'}`,
          value: a,
        })),
        (a) => existing.includes(a),
      );
      t.agent = [CANONICAL_AGENT, ...picked].join(',');
      if (picked.length && !v.copy) v.link = true;
    }
    if (!v.link && !v.copy && installTargets(t).length > 1) {
      v.link = await select('Several folders, how?', [
        { label: 'Link', hint: `one copy in ${showDir(t, CANONICAL_AGENT)}, symlinks in the others (recommended)`, value: true },
        { label: 'Copy', hint: 'independent copy in each folder', value: false },
      ]);
    }
  } else if (v.link && !t.agent && !process.env.SLLIKS_AGENT) {
    // Non-interactive --link: unify every agent folder that already exists.
    const existing = existingAgents(baseDir(t));
    t.agent = existing.length ? existing.join(',') : CANONICAL_AGENT;
  }

  const targets = installTargets(t);
  let failed = 0;
  const fail = (name: string, err: unknown) => {
    failed++;
    console.error(`${red('✗')} ${name}: ${(err as Error).message}`);
  };

  if (v.link) {
    const canonical = path.join(baseDir(t), AGENTS[CANONICAL_AGENT], 'skills');
    const linkDirs = targets.filter((x) => x.agent !== CANONICAL_AGENT).map((x) => x.dir);
    for (const skill of chosen) {
      let dest: string;
      try {
        dest = await install(gh, ref, skill, canonical, !!v.force);
        console.log(`${green('✓')} ${skill.name} ${dim('→')} ${tilde(dest)} ${dim(`(${skill.files.length} files)`)}`);
      } catch (err) {
        fail(skill.name, err);
        continue;
      }
      for (const dir of linkDirs) {
        try {
          await linkSkill(dest, path.join(dir, skill.name), !!v.force);
          console.log(`  ${cyan('↳')} ${tilde(path.join(dir, skill.name))} ${dim('(link)')}`);
        } catch (err) {
          fail(skill.name, err);
        }
      }
    }
  } else {
    for (const skill of chosen) {
      for (const target of targets) {
        try {
          const dest = await install(gh, ref, skill, target.dir, !!v.force);
          console.log(`${green('✓')} ${skill.name} ${dim('→')} ${tilde(dest)} ${dim(`(${skill.files.length} files)`)}`);
        } catch (err) {
          fail(skill.name, err);
        }
      }
    }
  }
  if (failed) process.exitCode = 1;
}

function showDir(t: TargetOptions, agent: string): string {
  return t.global ? `~/${AGENTS[agent]}/skills` : `${AGENTS[agent]}/skills`;
}

/** Point other agent folders at the skills already in .agents/skills. */
async function cmdLink(names: string[], v: Values, t: TargetOptions) {
  const base = baseDir(t);
  const canonical = path.join(base, AGENTS[CANONICAL_AGENT], 'skills');
  const available = await listLocalSkills(canonical);
  if (available.length === 0) {
    throw new Error(`No skills in ${tilde(canonical)} to link. Install with: slliks add <source> --link`);
  }

  const chosen = names.length ? names : available.map((s) => s.name);
  const agents = t.agent
    ? t.agent.split(',').map((a) => a.trim())
    : existingAgents(base).filter((a) => a !== CANONICAL_AGENT);
  if (agents.length === 0) {
    throw new Error(`No other agent folder found in ${tilde(base)}. Pick one with -a cursor,claude`);
  }
  for (const a of agents) if (!AGENTS[a]) throw new Error(`Unknown agent "${a}"`);

  let failed = 0;
  for (const name of chosen) {
    const src = available.find((s) => s.name === name);
    if (!src) {
      console.error(`${red('✗')} ${name}: not in ${tilde(canonical)}`);
      failed++;
      continue;
    }
    for (const a of agents.filter((x) => x !== CANONICAL_AGENT)) {
      const linkPath = path.join(base, AGENTS[a], 'skills', name);
      try {
        const r = await linkSkill(src.dir, linkPath, !!v.force);
        const note = r === 'already-linked' ? dim('(already linked)') : r === 'replaced' ? dim('(copy replaced by link)') : '';
        console.log(`${green('✓')} ${tilde(linkPath)} ${dim('→')} ${tilde(src.dir)} ${note}`);
      } catch (err) {
        console.error(`${red('✗')} ${name}: ${(err as Error).message}`);
        failed++;
      }
    }
  }
  if (failed) process.exitCode = 1;
}

async function cmdFind(source: string) {
  const gh = new GitHubClient();
  const { ref, skills } = await resolveSource(source, gh);
  console.log(`${skills.length} skill(s) in ${ref.owner}/${ref.repo}@${ref.branch}:`);
  printRemote(await describe(gh, ref, skills));
}

async function cmdList(t: TargetOptions) {
  let total = 0;
  for (const target of scanTargets(t)) {
    const skills = await listLocalSkills(target.dir);
    if (skills.length === 0) continue;
    total += skills.length;
    console.log(bold(tilde(target.dir)));
    for (const s of skills) {
      const desc = oneLine(s.description, 80);
      const to = await linkTarget(s.dir);
      const via = to ? ` ${cyan('→')} ${dim(tilde(to))}` : '';
      console.log(`  ${s.name}${via}${desc && !to ? `  ${dim(desc)}` : ''}`);
    }
  }
  if (total === 0) console.log(dim(`No skills installed${t.global ? ' globally' : ' in this project'}.`));
}

async function cmdRemove(names: string[], t: TargetOptions) {
  let failed = 0;
  for (const name of names) {
    if (sanitizeName(name) !== name) {
      console.error(`${red('✗')} invalid skill name: ${name}`);
      failed++;
      continue;
    }
    let removed = 0;
    for (const target of scanTargets(t)) {
      const dir = path.join(target.dir, name);
      const isLink = (await linkTarget(dir)) !== null;
      if (!isLink) {
        try {
          await fs.stat(path.join(dir, 'SKILL.md'));
        } catch {
          continue;
        }
      }
      await fs.rm(dir, { recursive: true, force: true });
      removed++;
      console.log(`${green('✓')} removed ${tilde(dir)}${isLink ? dim(' (link)') : ''}`);
    }
    if (!removed) {
      console.error(`${red('✗')} ${name}: not installed${t.global ? ' globally' : ' in this project'}`);
      failed++;
    }
  }
  if (failed) process.exitCode = 1;
}

function interactive(v: Values): boolean {
  return !v.yes && canPrompt();
}

type Values = {
  global?: boolean;
  project?: boolean;
  yes?: boolean;
  agent?: string;
  dir?: string;
  skill?: string[];
  all?: boolean;
  name?: string;
  force?: boolean;
  link?: boolean;
  copy?: boolean;
  help?: boolean;
  version?: boolean;
};

async function main(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      global: { type: 'boolean', short: 'g' },
      project: { type: 'boolean', short: 'p' },
      yes: { type: 'boolean', short: 'y' },
      agent: { type: 'string', short: 'a' },
      dir: { type: 'string', short: 'd' },
      skill: { type: 'string', short: 's', multiple: true },
      all: { type: 'boolean' },
      name: { type: 'string', short: 'n' },
      force: { type: 'boolean', short: 'f' },
      link: { type: 'boolean', short: 'l' },
      copy: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  const v = values as Values;

  if (v.version) return console.log(version());
  const [cmd, ...args] = positionals;
  if (v.help || !cmd || cmd === 'help') return console.log(`${banner(version(), !!color)}\n${HELP}`);

  if (v.global && v.project) throw new Error('Use either --global or --project, not both');
  const t: TargetOptions = { global: !!v.global, agent: v.agent, dir: v.dir, cwd: process.cwd() };

  switch (cmd) {
    case 'add':
    case 'install':
    case 'i':
      if (!args[0]) throw new Error('Usage: slliks add <source>');
      return cmdAdd(args[0], v, t);
    case 'find':
    case 'search':
      if (!args[0]) throw new Error('Usage: slliks find <source>');
      return cmdFind(args[0]);
    case 'list':
    case 'ls':
      return cmdList(t);
    case 'link':
      return cmdLink(args, v, t);
    case 'remove':
    case 'rm':
      if (args.length === 0) throw new Error('Usage: slliks remove <name...>');
      return cmdRemove(args, t);
    default:
      throw new Error(`Unknown command "${cmd}". Run slliks --help.`);
  }
}

main(process.argv.slice(2)).catch((err: Error) => {
  console.error(`${red('error')} ${err.message}`);
  process.exitCode = 1;
});
