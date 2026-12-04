const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

export interface Spinner {
  update(text: string): void;
  stop(): void;
}

/**
 * Progress indicator for slow network steps. Drawn on stderr and only in an interactive
 * terminal, so piped stdout and CI logs stay clean.
 */
export function spinner(text: string, stream: NodeJS.WriteStream = process.stderr): Spinner {
  if (!stream.isTTY || process.env.CI) return { update() {}, stop() {} };
  let i = 0;
  let current = text;
  const draw = () => {
    const width = (stream.columns || 80) - 3;
    const line = current.length > width ? `${current.slice(0, width - 1)}…` : current;
    stream.write(`\r\x1b[2K${FRAMES[i++ % FRAMES.length]} ${line}`);
  };
  stream.write('\x1b[?25l');
  draw();
  const timer = setInterval(draw, 80);
  return {
    update(t) {
      current = t;
      draw();
    },
    stop() {
      clearInterval(timer);
      stream.write('\r\x1b[2K\x1b[?25h');
    },
  };
}

/** Runs `task` with a spinner and always clears it, even when the task throws. */
export async function withSpinner<T>(text: string, task: (s: Spinner) => Promise<T>): Promise<T> {
  const s = spinner(text);
  try {
    return await task(s);
  } finally {
    s.stop();
  }
}
