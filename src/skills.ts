import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { GitHubClient, RepoRef, TreeItem } from './github.js';

export interface RemoteSkill {
  /** Folder path inside the repo ('' = repo root). */
  folder: string;
  name: string;
  files: string[];
}

/** Finds every folder containing a SKILL.md under `prefix`, with the files belonging to it. */
export function discoverSkills(tree: TreeItem[], prefix: string, repoName: string): RemoteSkill[] {
  const blobs = tree
    .filter((i) => i.type === 'blob' && !i.path.startsWith('.git/') && !i.path.includes('/.git/'))
    .map((i) => i.path);

  const folders = blobs
    .filter((p) => p === 'SKILL.md' || p.endsWith('/SKILL.md'))
    .map((p) => (p === 'SKILL.md' ? '' : p.slice(0, -'/SKILL.md'.length)))
    .filter((f) => !prefix || f === prefix || f.startsWith(`${prefix}/`))
    .sort();

  return folders.map((folder) => {
    const nested = folders.filter((f) => f !== folder && isInside(f, folder));
    const files = blobs.filter(
      (p) => isInside(p, folder) && !nested.some((n) => isInside(p, n)),
    );
    return { folder, name: sanitizeName(folder ? path.posix.basename(folder) : repoName), files };
  });
}

function isInside(p: string, folder: string): boolean {
  return folder === '' || p === folder || p.startsWith(`${folder}/`);
}

export function sanitizeName(name: string): string {
  const clean = name.replace(/[^A-Za-z0-9._-]/g, '-').replace(/^[.-]+/, '');
  return clean || 'skill';
}

export function relativeTo(folder: string, filePath: string): string {
  return folder ? filePath.slice(folder.length + 1) : filePath;
}

export interface InstallOptions {
  force: boolean;
  concurrency?: number;
}

/**
 * Downloads a skill into `<destRoot>/<name>`. Files land in a temp dir first and are
 * moved into place at the end, so a failed download never leaves a half-installed skill.
 */
export async function installSkill(
  gh: GitHubClient,
  ref: RepoRef,
  skill: RemoteSkill,
  destRoot: string,
  opts: InstallOptions,
): Promise<string> {
  const dest = path.join(destRoot, skill.name);
  if ((await exists(dest)) && !opts.force) {
    throw new Error(`already installed in ${path.basename(path.dirname(destRoot))}/skills (use --force to overwrite)`);
  }

  await fs.mkdir(destRoot, { recursive: true });
  const tmp = await fs.mkdtemp(path.join(destRoot, `.${skill.name}.slliks-`));

  try {
    const queue = [...skill.files];
    const worker = async () => {
      for (let f = queue.shift(); f !== undefined; f = queue.shift()) {
        const rel = relativeTo(skill.folder, f);
        const target = path.resolve(tmp, rel);
        if (!target.startsWith(tmp + path.sep)) throw new Error(`Refusing unsafe path: ${f}`);
        const data = await gh.file(ref, f);
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, data);
      }
    };
    await Promise.all(Array.from({ length: opts.concurrency ?? 8 }, worker));

    if (!(await exists(path.join(tmp, 'SKILL.md')))) throw new Error('SKILL.md missing from download');

    await fs.rm(dest, { recursive: true, force: true });
    await fs.rename(tmp, dest);
    return dest;
  } catch (err) {
    await fs.rm(tmp, { recursive: true, force: true });
    throw err;
  }
}

export interface LocalSkill {
  name: string;
  dir: string;
  description: string;
}

export async function listLocalSkills(skillsDir: string): Promise<LocalSkill[]> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(skillsDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: LocalSkill[] = [];
  for (const e of entries) {
    if (!(e.isDirectory() || e.isSymbolicLink()) || e.name.startsWith('.')) continue;
    const dir = path.join(skillsDir, e.name);
    let md: string;
    try {
      md = await fs.readFile(path.join(dir, 'SKILL.md'), 'utf8');
    } catch {
      continue;
    }
    out.push({ name: e.name, dir, description: frontmatter(md).description ?? '' });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Minimal YAML frontmatter reader: top-level `key: value` lines only. */
export function frontmatter(md: string): Record<string, string> {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const out: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kv) out[kv[1]] = kv[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

export async function exists(p: string): Promise<boolean> {
  try {
    await fs.stat(p);
    return true;
  } catch {
    return false;
  }
}
