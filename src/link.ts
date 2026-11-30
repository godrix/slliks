import { promises as fs } from 'node:fs';
import * as path from 'node:path';

/** `.claude/skills/pdf` instead of a long absolute path in messages. */
function short(p: string): string {
  return p.split(path.sep).slice(-3).join('/');
}

export type LinkResult = 'linked' | 'already-linked' | 'replaced';

/**
 * Makes `linkPath` a symlink to `targetDir`.
 * Relative links on POSIX (survive moving the repo / home), junctions on Windows
 * (no admin rights needed). Never deletes a real folder unless `force`.
 */
export async function linkSkill(targetDir: string, linkPath: string, force: boolean): Promise<LinkResult> {
  let replaced = false;
  const st = await fs.lstat(linkPath).catch(() => null);

  if (st) {
    if (st.isSymbolicLink()) {
      const current = path.resolve(path.dirname(linkPath), await fs.readlink(linkPath));
      if (path.resolve(current) === path.resolve(targetDir)) return 'already-linked';
      if (!force) throw new Error(`${short(linkPath)} links somewhere else (use --force to relink)`);
    } else if (!force) {
      throw new Error(`a real copy already exists at ${short(linkPath)} (use --force to replace it with a link)`);
    }
    await fs.rm(linkPath, { recursive: true, force: true });
    replaced = true;
  }

  await fs.mkdir(path.dirname(linkPath), { recursive: true });
  if (process.platform === 'win32') {
    await fs.symlink(path.resolve(targetDir), linkPath, 'junction');
  } else {
    await fs.symlink(path.relative(path.dirname(linkPath), targetDir), linkPath, 'dir');
  }
  return replaced ? 'replaced' : 'linked';
}

/** Where a symlinked skill points to, or null if it is a real folder. */
export async function linkTarget(p: string): Promise<string | null> {
  const st = await fs.lstat(p).catch(() => null);
  if (!st?.isSymbolicLink()) return null;
  return path.resolve(path.dirname(p), await fs.readlink(p));
}
