import { log, logError } from './log.ts';
import { startServer } from './server.ts';

const port = Number(process.env.PORT ?? 3000);
// Render sets RENDER_GIT_COMMIT on deploys.
const build = (process.env.RENDER_GIT_COMMIT ?? process.env.BUILD_ID ?? 'dev').slice(0, 7);

// TEST_MODE=1 (smoke tests only) allows fixed seeds and debug items. Never set it on Render.
const testMode = process.env.TEST_MODE === '1';
const server = await startServer({ port, build, testMode });
log('server.start', { port: server.port, build, testMode, node: process.version });

// Keep running after a stray exception: one bad message or match must not end
// everyone else's game. Each one is logged with its stack.
process.on('uncaughtException', (err) => logError('uncaughtException', err));
process.on('unhandledRejection', (err) => logError('unhandledRejection', err));

// Render sends SIGTERM when a new deploy takes over. Running matches may finish
// first (render.yaml maxShutdownDelaySeconds), then the server exits.
const DRAIN_MS = Number(process.env.DRAIN_MS ?? 280_000);
let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    log('server.signal', { signal: sig, stopping });
    if (stopping || sig === 'SIGINT') {
      void server.close().then(() => process.exit(0));
      return;
    }
    stopping = true;
    void server
      .drain(DRAIN_MS)
      .then(() => server.close())
      .then(() => {
        log('server.exit', { build });
        process.exit(0);
      });
  });
}
