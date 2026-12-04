import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { GitHubClient, parseSource } from '../src/github.js';
import { describeSkills, discoverSkills, frontmatter, installSkill, listLocalSkills, oneLine } from '../src/skills.js';
import { installTargets } from '../src/targets.js';

test('parseSource handles every supported form', () => {
  assert.deepEqual(parseSource('o/r'), { owner: 'o', repo: 'r', branch: '', path: '' });
  assert.deepEqual(parseSource('o/r/skills/x'), { owner: 'o', repo: 'r', branch: '', path: 'skills/x' });
  assert.deepEqual(parseSource('https://github.com/o/r.git'), { owner: 'o', repo: 'r', branch: '', path: '' });
  assert.deepEqual(parseSource('https://github.com/o/r/tree/main/skills/x'), {
    owner: 'o', repo: 'r', branch: 'main', path: 'skills/x',
  });
  assert.deepEqual(parseSource('https://github.com/o/r/blob/dev/skills/x/SKILL.md'), {
    owner: 'o', repo: 'r', branch: 'dev', path: 'skills/x',
  });
  assert.deepEqual(parseSource('https://raw.githubusercontent.com/o/r/main/a/SKILL.md'), {
    owner: 'o', repo: 'r', branch: 'main', path: 'a',
  });
  assert.throws(() => parseSource('http://github.com/o/r'));
  assert.throws(() => parseSource('https://gitlab.com/o/r'));
  assert.throws(() => parseSource('nope'));
});

const tree = [
  { path: 'README.md', type: 'blob' },
  { path: 'skills/a/SKILL.md', type: 'blob' },
  { path: 'skills/a/scripts/run.sh', type: 'blob' },
  { path: 'skills/a/inner/SKILL.md', type: 'blob' },
  { path: 'skills/b/SKILL.md', type: 'blob' },
  { path: 'skills/b', type: 'tree' },
];

test('discoverSkills finds folders and keeps nested skills separate', () => {
  const all = discoverSkills(tree, '', 'repo');
  assert.deepEqual(all.map((s) => s.folder), ['skills/a', 'skills/a/inner', 'skills/b']);
  assert.deepEqual(all[0].files, ['skills/a/SKILL.md', 'skills/a/scripts/run.sh']);
  assert.deepEqual(discoverSkills(tree, 'skills/b', 'repo').map((s) => s.name), ['b']);
  assert.equal(discoverSkills([{ path: 'SKILL.md', type: 'blob' }], '', 'my-repo')[0].name, 'my-repo');
});

test('frontmatter reads simple keys', () => {
  assert.deepEqual(frontmatter('---\nname: x\ndescription: "Does y"\n---\nbody'), { name: 'x', description: 'Does y' });
  assert.deepEqual(frontmatter('no frontmatter'), {});
});

test('frontmatter joins folded and literal block scalars', () => {
  const md = '---\nname: x\ndescription: >-\n  Does y\n  and z.\nlicense: MIT\n---\n';
  assert.deepEqual(frontmatter(md), { name: 'x', description: 'Does y and z.', license: 'MIT' });
  assert.equal(frontmatter('---\ndescription: |\n  a\n\n  b\n---\n').description, 'a b');
});

test('oneLine flattens whitespace and truncates with an ellipsis', () => {
  assert.equal(oneLine('a\n  b', 10), 'a b');
  assert.equal(oneLine('abcdefghij', 5), 'abcd…');
});

function fakeGitHub(files: Record<string, string>): GitHubClient {
  const fetchImpl = (async (url: string) => {
    const key = url.split('/main/')[1];
    if (key && key in files) return new Response(files[key]);
    return new Response('nope', { status: 404 });
  }) as unknown as typeof fetch;
  return new GitHubClient(undefined, fetchImpl);
}

test('installSkill writes files, refuses overwrite without force, lists them', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slliks-'));
  const gh = fakeGitHub({
    'skills/a/SKILL.md': '---\ndescription: Skill A\n---\n',
    'skills/a/scripts/run.sh': 'echo hi',
  });
  const ref = { owner: 'o', repo: 'r', branch: 'main' };
  const [a] = discoverSkills(tree, 'skills/a', 'r');

  const dest = await installSkill(gh, ref, a, root, { force: false });
  assert.equal(await fs.readFile(path.join(dest, 'scripts/run.sh'), 'utf8'), 'echo hi');
  await assert.rejects(installSkill(gh, ref, a, root, { force: false }), /already installed/);
  await installSkill(gh, ref, a, root, { force: true });

  const listed = await listLocalSkills(root);
  assert.deepEqual(listed.map((s) => [s.name, s.description]), [['a', 'Skill A']]);
  assert.deepEqual(await fs.readdir(root), ['a'], 'no temp dirs left behind');
});

test('installSkill cleans up on failure', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slliks-'));
  const gh = fakeGitHub({ 'skills/a/SKILL.md': 'x' });
  const [a] = discoverSkills(tree, 'skills/a', 'r');
  await assert.rejects(installSkill(gh, { owner: 'o', repo: 'r', branch: 'main' }, a, root, { force: false }));
  assert.deepEqual(await fs.readdir(root), []);
});

test('installTargets precedence', async () => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'slliks-'));
  delete process.env.SLLIKS_AGENT;
  assert.deepEqual(installTargets({ global: false, cwd }), [{ agent: 'agents', dir: path.join(cwd, '.agents/skills') }]);
  await fs.mkdir(path.join(cwd, '.claude'));
  assert.equal(installTargets({ global: false, cwd }).at(0)?.dir, path.join(cwd, '.agents/skills'), 'existing folders do not change the default');
  assert.equal(installTargets({ global: false, cwd, agent: 'claude' }).at(0)?.dir, path.join(cwd, '.claude/skills'));
  process.env.SLLIKS_AGENT = 'cursor';
  assert.equal(installTargets({ global: false, cwd }).at(0)?.dir, path.join(cwd, '.cursor/skills'));
  delete process.env.SLLIKS_AGENT;
  assert.equal(installTargets({ global: false, cwd, agent: 'all' }).length, 3);
  assert.equal(installTargets({ global: true, cwd, home: '/h' }).at(0)?.dir, '/h/.agents/skills');
  assert.equal(installTargets({ global: false, cwd, dir: 'x' }).at(0)?.dir, path.join(cwd, 'x'));
  assert.throws(() => installTargets({ global: false, cwd, agent: 'vim' }));
});

test('linkSkill creates relative links and protects real copies', async () => {
  const { linkSkill, linkTarget } = await import('../src/link.js');
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'slliks-'));
  const canonical = path.join(base, '.agents/skills/a');
  await fs.mkdir(canonical, { recursive: true });
  await fs.writeFile(path.join(canonical, 'SKILL.md'), 'x');

  const link = path.join(base, '.claude/skills/a');
  assert.equal(await linkSkill(canonical, link, false), 'linked');
  assert.equal(await fs.readFile(path.join(link, 'SKILL.md'), 'utf8'), 'x');
  assert.equal(await linkTarget(link), canonical);
  if (process.platform !== 'win32') assert.equal(await fs.readlink(link), '../../.agents/skills/a');
  assert.equal(await linkSkill(canonical, link, false), 'already-linked');

  const copy = path.join(base, '.cursor/skills/a');
  await fs.mkdir(copy, { recursive: true });
  await assert.rejects(linkSkill(canonical, copy, false), /real copy/);
  assert.equal(await linkSkill(canonical, copy, true), 'replaced');
  assert.equal(await linkTarget(copy), canonical);
});

test('describeSkills reads each SKILL.md description and tolerates failures', async () => {
  const gh = fakeGitHub({
    'skills/a/SKILL.md': '---\nname: a\ndescription: Does A\n---\n',
    'SKILL.md': '---\ndescription: Root skill\n---\n',
  });
  const ref = { owner: 'o', repo: 'r', branch: 'main' };
  const skills = [
    { folder: 'skills/a', name: 'a', files: [] },
    { folder: 'skills/missing', name: 'missing', files: [] },
    { folder: '', name: 'r', files: [] },
  ];
  const progress: string[] = [];
  const out = await describeSkills(gh, ref, skills, (done, total) => progress.push(`${done}/${total}`));
  assert.deepEqual(out.map((s) => s.description), ['Does A', '', 'Root skill']);
  assert.deepEqual(progress, ['1/3', '2/3', '3/3'], 'reports progress, failures included');
  assert.ok(!('description' in skills[0]), 'input is not mutated');
});

test('scrollTop keeps the cursor visible without jumping', async () => {
  const { scrollTop } = await import('../src/prompt.js');
  assert.equal(scrollTop(5, 0, 10, 8), 0, 'short lists never scroll');
  assert.equal(scrollTop(9, 0, 10, 50), 0, 'cursor inside the window: stay');
  assert.equal(scrollTop(10, 0, 10, 50), 1, 'one past the bottom: scroll by one');
  assert.equal(scrollTop(4, 5, 10, 50), 4, 'above the top: scroll up to it');
  assert.equal(scrollTop(49, 0, 10, 50), 40, 'wrap to the end shows the last page');
  assert.equal(scrollTop(0, 40, 10, 50), 0, 'wrap to the start shows the first page');
  assert.equal(scrollTop(45, 45, 10, 50), 40, 'never leaves empty rows after a resize');
});

test('spinner is silent outside a terminal', async () => {
  const { spinner } = await import('../src/spinner.js');
  let written = '';
  const stream = { isTTY: false, write: (s: string) => ((written += s), true) } as unknown as NodeJS.WriteStream;
  const sp = spinner('loading', stream);
  sp.update('still loading');
  sp.stop();
  assert.equal(written, '');
});
