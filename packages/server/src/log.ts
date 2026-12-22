/**
 * Server logging: one JSON object per line on stdout (errors on stderr), which
 * Render's log viewer shows and can search. Player ids are random per
 * connection; nothing personal is logged.
 */
export type LogFields = Record<string, string | number | boolean | null | undefined>;

// Vitest starts many servers; routine lines would bury test output.
let quiet = typeof process !== 'undefined' && !!process.env.VITEST;

/** Tests run many servers; they can turn routine lines off. Errors still print. */
export function setQuiet(on: boolean): void {
  quiet = on;
}

export function log(event: string, fields: LogFields = {}): void {
  if (quiet) return;
  console.log(JSON.stringify({ t: new Date().toISOString(), event, ...fields }));
}

export function logError(event: string, err: unknown, fields: LogFields = {}): void {
  const e = err instanceof Error ? err : new Error(String(err));
  console.error(
    JSON.stringify({
      t: new Date().toISOString(),
      level: 'error',
      event,
      ...fields,
      error: e.message,
      stack: e.stack,
    }),
  );
}
