import * as readline from 'node:readline';
import { oneLine } from './skills.js';

export interface Choice<T> {
  label: string;
  hint?: string;
  value: T;
}

const out = process.stdout;
const color = out.isTTY && !process.env.NO_COLOR;
const esc = (code: number) => (s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const dim = esc(2);
const cyan = esc(36);
const bold = esc(1);

export function canPrompt(): boolean {
  return !!process.stdin.isTTY && !!out.isTTY && !process.env.CI;
}

/**
 * First visible row of a scrolling list: moves only as far as needed to keep `cursor`
 * inside a window of `size` rows, so the list doesn't jump around while you move.
 */
export function scrollTop(cursor: number, top: number, size: number, total: number): number {
  if (total <= size) return 0;
  if (cursor < top) return cursor;
  if (cursor >= top + size) return cursor - size + 1;
  return Math.min(top, total - size);
}

/**
 * Tiny raw-mode list prompt. Single select: ↑/↓ + enter.
 * Multi select: ↑/↓, space toggles, `a` toggles all, enter confirms.
 * Long lists scroll inside a window that fits the terminal: drawing more rows than the
 * screen has makes the cursor-up redraw lose track and smear the list.
 */
function run<T>(title: string, choices: Choice<T>[], multi: boolean, initial: number, checked: boolean[]): Promise<T[]> {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    let cursor = initial;
    let top = 0;
    let drawn = 0;
    const help = multi
      ? dim('↑/↓ move · space select · a all · enter confirm')
      : dim('↑/↓ move · enter confirm');
    // Title, help line, the two "more" markers and the line the cursor rests on.
    const size = () => Math.max(3, Math.min(choices.length, (out.rows || 24) - 5));
    const width = () => out.columns || 80;

    const render = () => {
      const rows = size();
      top = scrollTop(cursor, top, rows, choices.length);
      const scrolls = choices.length > rows;
      const count = multi ? `${checked.filter(Boolean).length}/${choices.length} selected` : `${cursor + 1}/${choices.length}`;
      const lines = [`${cyan('?')} ${bold(title)} ${scrolls || multi ? dim(`(${count})`) : ''}`, `  ${help}`];
      if (scrolls) lines.push(dim(top > 0 ? `  ↑ ${top} more` : ''));
      for (let i = top; i < Math.min(top + rows, choices.length); i++) {
        const c = choices[i];
        const active = i === cursor;
        const mark = multi ? (checked[i] ? cyan('◉') : dim('◯')) : active ? cyan('●') : dim('○');
        // Every row must fit in one terminal line, or the redraw drifts.
        const name = oneLine(c.label, Math.max(4, width() - 8));
        const room = width() - name.length - 8;
        const hint = c.hint && room > 3 ? oneLine(c.hint, room) : '';
        lines.push(`${active ? cyan('❯') : ' '} ${mark} ${active ? cyan(name) : name}${hint ? `  ${dim(hint)}` : ''}`);
      }
      if (scrolls) {
        const below = choices.length - top - rows;
        lines.push(dim(below > 0 ? `  ↓ ${below} more` : ''));
      }
      if (drawn) out.write(`\x1b[${drawn}A\r`);
      out.write(`\x1b[J${lines.join('\n')}\n`);
      drawn = lines.length;
    };

    const finish = (result: T[] | null) => {
      stdin.off('keypress', onKey);
      out.off('resize', render);
      stdin.setRawMode(false);
      stdin.pause();
      out.write(`\x1b[${drawn}A\r\x1b[J`);
      out.write('\x1b[?25h');
      if (result === null) {
        out.write(`${dim('cancelled')}\n`);
        process.exit(130);
      }
      const picked = choices.filter((c) => result.includes(c.value)).map((c) => c.label);
      const summary = picked.length > 5 ? `${picked.slice(0, 5).join(', ')} +${picked.length - 5} more` : picked.join(', ');
      out.write(`${cyan('✔')} ${bold(title)} ${dim('›')} ${summary || dim('nothing')}\n`);
      resolve(result);
    };

    const onKey = (_: string, key: readline.Key) => {
      if (!key) return;
      const last = choices.length - 1;
      if ((key.ctrl && key.name === 'c') || key.name === 'escape') return finish(null);
      if (key.name === 'up' || key.name === 'k') cursor = cursor === 0 ? last : cursor - 1;
      else if (key.name === 'down' || key.name === 'j') cursor = cursor === last ? 0 : cursor + 1;
      else if (key.name === 'pageup') cursor = Math.max(0, cursor - size());
      else if (key.name === 'pagedown') cursor = Math.min(last, cursor + size());
      else if (key.name === 'home') cursor = 0;
      else if (key.name === 'end') cursor = last;
      else if (multi && key.name === 'space') checked[cursor] = !checked[cursor];
      else if (multi && key.name === 'a') {
        const all = checked.every(Boolean);
        checked.fill(!all);
      } else if (key.name === 'return') {
        return finish(multi ? choices.filter((_, i) => checked[i]).map((c) => c.value) : [choices[cursor].value]);
      }
      render();
    };

    readline.emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('keypress', onKey);
    out.on('resize', render);
    out.write('\x1b[?25l');
    render();
  });
}

export async function select<T>(title: string, choices: Choice<T>[], initial = 0): Promise<T> {
  const [v] = await run(title, choices, false, Math.max(0, initial), []);
  return v;
}

export function multiselect<T>(
  title: string,
  choices: Choice<T>[],
  preselected: boolean | ((value: T) => boolean) = true,
): Promise<T[]> {
  const pick = typeof preselected === 'function' ? preselected : () => preselected;
  return run(title, choices, true, 0, choices.map((c) => pick(c.value)));
}
