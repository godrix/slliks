export interface RepoRef {
  owner: string;
  repo: string;
  branch: string;
}

export interface ParsedSource {
  owner: string;
  repo: string;
  /** Empty when the URL does not pin a branch (default branch is resolved later). */
  branch: string;
  /** Folder inside the repo, without leading/trailing slashes. Empty = repo root. */
  path: string;
}

export interface TreeItem {
  path: string;
  type: string;
}

const NAME_RE = /^[A-Za-z0-9_.-]+$/;

/**
 * Accepts:
 *  - owner/repo[/sub/folder]
 *  - https://github.com/owner/repo[.git]
 *  - https://github.com/owner/repo/tree/<branch>/<folder>
 *  - https://github.com/owner/repo/blob/<branch>/<folder>/SKILL.md
 *  - https://raw.githubusercontent.com/owner/repo/<branch>/<folder>/SKILL.md
 */
export function parseSource(input: string): ParsedSource {
  const raw = (input ?? '').trim();
  if (!raw) throw new Error('Missing source URL');

  // Shorthand: owner/repo[/path]
  if (!/^[a-z]+:\/\//i.test(raw)) {
    const segs = raw.split('/').filter(Boolean);
    if (segs.length < 2 || !NAME_RE.test(segs[0]) || !NAME_RE.test(segs[1])) {
      throw new Error(`Invalid source "${raw}". Use owner/repo or a GitHub URL.`);
    }
    return { owner: segs[0], repo: stripGit(segs[1]), branch: '', path: segs.slice(2).join('/') };
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid URL: ${raw}`);
  }
  if (url.protocol !== 'https:') throw new Error('Only https URLs are supported');

  const segs = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);

  if (url.hostname === 'raw.githubusercontent.com') {
    if (segs.length < 3) throw new Error('Raw URL must include owner, repo and branch');
    return {
      owner: segs[0],
      repo: segs[1],
      branch: segs[2],
      path: folderOf(segs.slice(3)),
    };
  }

  if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') {
    throw new Error('Only github.com URLs are supported for now');
  }
  if (segs.length < 2) throw new Error('URL must include owner and repository');

  const owner = segs[0];
  const repo = stripGit(segs[1]);
  const kind = segs[2];

  if (kind === undefined) return { owner, repo, branch: '', path: '' };

  if (kind === 'tree' || kind === 'blob') {
    if (!segs[3]) throw new Error('Missing branch name in URL');
    const rest = segs.slice(4);
    return {
      owner,
      repo,
      branch: segs[3],
      path: kind === 'blob' ? folderOf(rest) : rest.join('/'),
    };
  }

  throw new Error(`Unsupported GitHub URL: ${raw}`);
}

/** A blob URL pointing at a file means "the folder containing it". */
function folderOf(segs: string[]): string {
  if (segs.length === 0) return '';
  const last = segs[segs.length - 1];
  return /\.[A-Za-z0-9]+$/.test(last) ? segs.slice(0, -1).join('/') : segs.join('/');
}

function stripGit(name: string): string {
  return name.endsWith('.git') ? name.slice(0, -4) : name;
}

export class GitHubClient {
  constructor(
    private readonly token: string | undefined = process.env.GITHUB_TOKEN || process.env.GH_TOKEN,
    private readonly fetchImpl: typeof fetch = globalThis.fetch,
  ) {}

  private headers(accept: string): Record<string, string> {
    const h: Record<string, string> = { 'User-Agent': 'slliks', Accept: accept };
    if (this.token) h.Authorization = `Bearer ${this.token}`;
    return h;
  }

  private async get(url: string, accept: string): Promise<Response> {
    const res = await this.fetchImpl(url, {
      headers: this.headers(accept),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok) return res;
    if (res.status === 404) throw new Error(`Not found: ${url}${this.token ? '' : ' (private repo? set GITHUB_TOKEN)'}`);
    if (res.status === 403 || res.status === 429) {
      throw new Error(`GitHub rate limit or forbidden (HTTP ${res.status}). Set GITHUB_TOKEN to raise the limit.`);
    }
    throw new Error(`GitHub request failed (HTTP ${res.status}): ${url}`);
  }

  private async json(url: string): Promise<Record<string, unknown>> {
    const res = await this.get(url, 'application/vnd.github+json');
    const body = (await res.json()) as unknown;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error('Unexpected GitHub API response');
    }
    return body as Record<string, unknown>;
  }

  async defaultBranch(owner: string, repo: string): Promise<string> {
    const body = await this.json(`https://api.github.com/repos/${enc(owner)}/${enc(repo)}`);
    if (typeof body.default_branch !== 'string') throw new Error('Could not resolve default branch');
    return body.default_branch;
  }

  async tree(ref: RepoRef): Promise<TreeItem[]> {
    const body = await this.json(
      `https://api.github.com/repos/${enc(ref.owner)}/${enc(ref.repo)}/git/trees/${enc(ref.branch)}?recursive=1`,
    );
    if (!Array.isArray(body.tree)) throw new Error('Could not read repository tree');
    if (body.truncated === true) {
      process.stderr.write('warning: repository tree is truncated by GitHub; some skills may be missing\n');
    }
    return (body.tree as Array<Partial<TreeItem>>).filter(
      (i): i is TreeItem => typeof i.path === 'string' && typeof i.type === 'string',
    );
  }

  async file(ref: RepoRef, filePath: string): Promise<Buffer> {
    const p = filePath.split('/').map(enc).join('/');
    const res = await this.get(
      `https://raw.githubusercontent.com/${enc(ref.owner)}/${enc(ref.repo)}/${enc(ref.branch)}/${p}`,
      '*/*',
    );
    return Buffer.from(await res.arrayBuffer());
  }
}

function enc(s: string): string {
  return encodeURIComponent(s);
}
