# Decisions log

Small choices made by build agents without asking Matt. One line each: date, choice, why.

- 2026-12-20: TypeScript 6.0, not 7.x. typescript-eslint does not support TypeScript 7 yet.
- 2026-12-20: Node 26 (current LTS) on Render and CI; code runs on Node 22.12+.
- 2026-12-20: Server is bundled with Vite's SSR build (shared TS inlined, `ws` external) and run in dev with `tsx watch`. Avoids adding a separate bundler.
- 2026-12-20: Shared package is consumed as TypeScript source (no separate build step).
- 2026-12-20: WebSocket lives at `/ws` on the same port as the page; Vite dev server proxies it to the game server on port 3000.
- 2026-12-20: Each input message carries a batch of 60 Hz input commands; the server applies at most 6 per player per 30 Hz tick and buffers up to 30. This is the base for client prediction in phase 1.2.
- 2026-12-20: M0 renders your own position eased toward the server's (no prediction until phase 1.2), so movement on the hosted build feels slightly laggy.
- 2026-12-20: Match codes are 4 letters without I or O.
- 2026-12-20: Render deploys with `autoDeployTrigger: checksPass`, so a commit on main only goes live after CI passes.
- 2026-12-20: Smoke-test screenshots are committed under `docs/screenshots/<phase>/` so PR descriptions can show them on a phone; CI also uploads them as an artifact.
- 2026-12-20: Client exposes read-only `window.__spycraft` state for the browser smoke test.
