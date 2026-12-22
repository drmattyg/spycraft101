# Hosting Spycraft 101: a first cloud deployment

Goal: one URL you can open on any laptop or phone that always runs the latest merged build.

## The idea in one paragraph

The game is a single Node program. It does two jobs on one port: it hands the game's web page to the browser, and it keeps a live WebSocket connection to each player to run matches. "Hosting" means paying (or not) someone to run that program on a computer that is always on the internet, give it a public HTTPS address, and restart it with new code whenever `main` changes on GitHub.

## Why Render, free tier

Render is an independent hosting company, not a Claude or Anthropic product.

|            | Render free                            | What you give up                                                                      |
| ---------- | -------------------------------------- | ------------------------------------------------------------------------------------- |
| Cost       | $0                                     |                                                                                       |
| Setup      | Sign in with GitHub, pick the repo     |                                                                                       |
| Deploys    | Automatic on every merge to `main`     |                                                                                       |
| WebSockets | Supported                              |                                                                                       |
| Sleep      | Stops after 15 minutes with no traffic | First visit after a nap takes about a minute to wake. An active match keeps it awake. |
| Hours      | 750 instance hours per month           | Plenty for one service                                                                |
| Storage    | None that persists                     | Fine. Matches live in memory.                                                         |

When the wake-up delay gets annoying, switching the same service to the smallest paid instance (a few dollars a month, check the current price) removes it. Nothing in the code changes. Fly.io and Railway are equivalent alternatives if you ever want to compare.

## What you do (about 10 minutes, works from a phone)

1. Go to render.com and sign up with your GitHub account.
2. When asked, give Render access to the `drmattyg/spycraft101` repository only.
3. Choose **New**, then **Blueprint**, and pick the repo. Render reads `render.yaml` from the repo, which already says how to build and start the game. Tap **Apply**.
4. Wait for the first deploy to finish. Render shows a URL like `https://spycraft101.onrender.com`. Open it in a browser. That is the playtest link, and it never changes.
5. Send the URL to the project chat so it can be recorded.

This only works after M0 is merged, because that is when `render.yaml` and a runnable server exist.

## What the repo does for you

`render.yaml` describes the service:

- **Build command:** `npm ci && npm run build`. Installs dependencies and compiles the client and server.
- **Start command:** `npm start`. Runs the server, which listens on the port Render provides in the `PORT` environment variable.
- **Health check:** `/healthz`. Render calls this to know the new version is up before sending players to it.
- **Auto deploy:** on, after checks pass. Every merge to `main` that passes CI builds and replaces the running version.

## Things worth knowing as you learn

- **Logs:** the service page in Render has a Logs tab with everything the server prints. This is the first place to look when something is wrong.
  The server prints one JSON line per event: `server.start`, `match.create/join/start/end/drop/rejoin/leave/close`, `ws.close` (with the close code), a `stats` line every minute (sockets, matches by phase, memory), and `level:"error"` lines with a stack for anything that goes wrong (`ws.error`, `match.crash`, `message.crash`, `uncaughtException`). Search the Logs tab for `"level":"error"` first.
- **Deploys during play:** Render sends SIGTERM to the old server when a new deploy goes live. The old server stops taking new matches, tells lobbies and results screens to reload, lets running matches finish (up to `maxShutdownDelaySeconds: 300` in render.yaml), then exits (`drain.start`, `drain.done`, `server.exit` in the log).
- **A deploy restarts the server**, which ends any match in progress. Avoid merging mid-game.
- **HTTPS and WSS:** Render provides the certificate. The game connects to the same address it was loaded from, so there is nothing to configure.
- **Region:** pick the one closest to you and your friends when creating the service. Distance adds latency, which you feel in a shooter.
- **Environment variables:** settings passed to the program from outside the code. The only one needed at first is `PORT`, which Render sets itself.
- **Controller:** a Switch Pro Controller or Joy-Cons pair to a laptop over Bluetooth like any other device (hold the sync button, then pick it in Bluetooth settings). The game reads it through the browser. Chrome has the most reliable controller support.
- **Later topics, when relevant:** a custom domain, a paid instance, a second "staging" service for trying changes before friends see them, and running closer to players in several regions.
