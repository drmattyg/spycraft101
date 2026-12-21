import { startServer } from './server.ts';

const port = Number(process.env.PORT ?? 3000);
// Render sets RENDER_GIT_COMMIT on deploys.
const build = (process.env.RENDER_GIT_COMMIT ?? process.env.BUILD_ID ?? 'dev').slice(0, 7);

// TEST_MODE=1 (smoke tests only) allows fixed seeds and debug items. Never set it on Render.
const testMode = process.env.TEST_MODE === '1';
const server = await startServer({ port, build, testMode });
console.log(`Spycraft 101 server listening on :${server.port} (build ${build})`);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    void server.close().then(() => process.exit(0));
  });
}
