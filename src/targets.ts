import * as os from 'node:os';
import * as path from 'node:path';
import { existsSync } from 'node:fs';

/** Agent name -> dot-folder that holds its `skills/` directory. */
export const AGENTS: Record<string, string> = {
  cursor: '.cursor',
  claude: '.claude',
  agents: '.agents',
};

export interface TargetOptions {
  global: boolean;
  /** Comma-separated agent list, or "all". Undefined = auto-detect. */
  agent?: string;
  /** Explicit skills directory; overrides everything else. */
  dir?: string;
  cwd: string;
  home?: string;
}

export interface Target {
  agent: string;
  dir: string;
}

export function baseDir(opts: Pick<TargetOptions, 'global' | 'cwd' | 'home'>): string {
  return opts.global ? (opts.home ?? os.homedir()) : opts.cwd;
}

function parseAgents(spec: string): string[] {
  const names = spec === 'all' ? Object.keys(AGENTS) : spec.split(',').map((s) => s.trim()).filter(Boolean);
  for (const n of names) {
    if (!AGENTS[n]) throw new Error(`Unknown agent "${n}". Use one of: ${Object.keys(AGENTS).join(', ')}, all`);
  }
  return [...new Set(names)];
}

/** The shared folder every linked install points to, and the default install target. */
export const CANONICAL_AGENT = 'agents';

/**
 * Where to install. Order of precedence:
 *   --dir  >  --agent  >  $SLLIKS_AGENT  >  .agents
 * The default is the one folder every agent can share; links into .cursor/.claude are opt-in.
 */
export function installTargets(opts: TargetOptions): Target[] {
  if (opts.dir) return [{ agent: 'custom', dir: path.resolve(opts.cwd, opts.dir) }];

  const base = baseDir(opts);
  const spec = opts.agent ?? process.env.SLLIKS_AGENT;
  if (spec) return parseAgents(spec).map((a) => ({ agent: a, dir: path.join(base, AGENTS[a], 'skills') }));

  return [{ agent: CANONICAL_AGENT, dir: path.join(base, AGENTS[CANONICAL_AGENT], 'skills') }];
}

/** Every agent whose dot-folder already exists in `base`. */
export function existingAgents(base: string): string[] {
  return Object.keys(AGENTS).filter((a) => existsSync(path.join(base, AGENTS[a])));
}

/** Where to look for installed skills (list/remove): every known folder unless narrowed. */
export function scanTargets(opts: TargetOptions): Target[] {
  if (opts.dir) return [{ agent: 'custom', dir: path.resolve(opts.cwd, opts.dir) }];
  const base = baseDir(opts);
  const names = opts.agent ? parseAgents(opts.agent) : Object.keys(AGENTS);
  return names.map((a) => ({ agent: a, dir: path.join(base, AGENTS[a], 'skills') }));
}
