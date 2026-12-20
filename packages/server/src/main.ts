import { startServer } from './server.ts';

const port = Number(process.env.PORT ?? 3000);
// Render sets RENDER_GIT_COMMIT on deploys.
const build = (process.env.RENDER_GIT_COMMIT ?? process.env.BUILD_ID ?? 'dev').slice(0, 7);

const server = await startServer({ port, build });
console.log(`Spycraft 101 server listening on :${server.port} (build ${build})`);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    void server.close().then(() => process.exit(0));
  });
}
