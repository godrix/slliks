const LETTERS: Record<string, [string, string, string]> = {
  s: ['█▀▀▀', '▀▀▀█', '▀▀▀▀'],
  l: ['█   ', '█   ', '▀▀▀▀'],
  i: ['█', '█', '▀'],
  k: ['█ ▄▀', '█▀▄ ', '▀  ▀'],
};

/**
 * Two-tone block logo: the leading "s" dimmed, "lliks" bright,
 * so both command names read in one mark.
 */
export function banner(version: string, useColor: boolean): string {
  const dim = (s: string) => (useColor ? `\x1b[90m${s}\x1b[0m` : s);
  const bright = (s: string) => (useColor ? `\x1b[1;97m${s}\x1b[0m` : s);

  const rows = [0, 1, 2].map((r) => {
    const head = LETTERS.s[r];
    const tail = [...'lliks'].map((ch) => LETTERS[ch][r]).join(' ');
    return `  ${dim(head)} ${bright(tail)}`;
  });

  return `\n${rows.join('\n')}\n  ${dim(`skills, backwards · v${version}`)}\n`;
}
