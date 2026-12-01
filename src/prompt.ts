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
 * Tiny raw-mode list prompt. Single select: ↑/↓ + enter.
 * Multi select: ↑/↓, space toggles, `a` toggles all, enter confirms.
 */
function run<T>(title: string, choices: Choice<T>[], multi: boolean, initial: number, checked: boolean[]): Promise<T[]> {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    let cursor = initial;
    let drawn = 0;
    const help = multi ? dim('↑/↓ move · space select · a all · enter confirm') : dim('↑/↓ move · enter confirm');

    const render = () => {
      const lines = [`${cyan('?')} ${bold(title)} ${help}`];
      choices.forEach((c, i) => {
        const active = i === cursor;
        const mark = multi ? (checked[i] ? cyan('◉') : dim('◯')) : active ? cyan('●') : dim('○');
        const label = active ? cyan(c.label) : c.label;
        // A wrapped line would break the cursor-up redraw, so hints are cut to the terminal width.
        const room = (out.columns || 80) - c.label.length - 7;
        const hint = c.hint && room > 3 ? oneLine(c.hint, room) : '';
        lines.push(`${active ? cyan('❯') : ' '} ${mark} ${label}${hint ? `  ${dim(hint)}` : ''}`);
      });
      if (drawn) out.write(`\x1b[${drawn}A`);
      for (const l of lines) out.write(`\x1b[2K${l}\n`);
      drawn = lines.length;
    };

    const finish = (result: T[] | null) => {
      stdin.off('keypress', onKey);
      stdin.setRawMode(false);
      stdin.pause();
      out.write(`\x1b[${drawn}A\x1b[J`);
      out.write('\x1b[?25h');
      if (result === null) {
        out.write(`${dim('cancelled')}\n`);
        process.exit(130);
      }
      const summary = choices.filter((c) => result.includes(c.value)).map((c) => c.label).join(', ');
      out.write(`${cyan('✔')} ${bold(title)} ${dim('›')} ${summary || dim('nothing')}\n`);
      resolve(result);
    };

    const onKey = (_: string, key: readline.Key) => {
      if (!key) return;
      if ((key.ctrl && key.name === 'c') || key.name === 'escape') return finish(null);
      if (key.name === 'up' || key.name === 'k') cursor = (cursor - 1 + choices.length) % choices.length;
      else if (key.name === 'down' || key.name === 'j') cursor = (cursor + 1) % choices.length;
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
