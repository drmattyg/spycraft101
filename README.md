# Spycraft 101

A 1v1 networked, low-poly retro spy shooter with booby traps, played in the browser. Working title.

- [docs/PLAN.md](docs/PLAN.md): architecture and milestones
- [docs/HOSTING.md](docs/HOSTING.md): cloud hosting walkthrough
- [docs/CONTENT.md](docs/CONTENT.md): characters and mcguffins
- [docs/DECISIONS.md](docs/DECISIONS.md): small choices made along the way
- [CLAUDE.md](CLAUDE.md): working rules for build agents

## Run it locally

Needs Node 22.12 or newer (26 recommended).

```sh
npm install
npm run dev        # game server on :3000, client with hot reload on http://localhost:5173
```

Production-style:

```sh
npm run build
npm start          # serves everything on http://localhost:3000 (or $PORT)
```

## Checks

```sh
npm run typecheck
npm run lint
npm test           # unit tests + two bots playing against a real server
npx playwright install chromium   # once
npm run test:smoke # two headless browsers join a match; screenshots in test-results/screenshots
```

## Layout

- `packages/shared`: game rules, protocol, content tables. Pure TypeScript, no DOM or Node.
- `packages/server`: HTTP + WebSocket server, lobby, match loop.
- `packages/client`: Three.js client and DOM UI.
- `packages/tests`: integration bots and Playwright smoke test.
