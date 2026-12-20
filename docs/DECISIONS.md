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
- 2026-12-20: Phase 1.1: clients regenerate the building from the match seed instead of receiving geometry, so `matchStart` stays tiny. The protocol version check guarantees both sides run the same generator.
- 2026-12-20: Phase 1.1: doors start closed and open or close with E (server decides the target from its own position and aim). Open doors have no collision. Snapshots only carry door states for your own room, so far-off doors don't reveal the opponent.
- 2026-12-20: Phase 1.1: ladders stand in a room corner under a 1.2 m hatch. On a ladder, forward climbs, back descends and letting go slides down slowly; step sideways off the top.
- 2026-12-20: Phase 1.1: each room owns half of every shared wall and slab, so rooms can be shown or hidden independently. Drawn: your room, rooms through open doors, and rooms joined by a ladder.
- 2026-12-20: Phase 1.1: spawns are the centres of the two opposite ground-floor corner rooms, facing a door. Furniture sits in wall slots either side of each wall's centre, so doorways stay clear.
- 2026-12-20: Phase 1.1: arrow keys left/right turn, for playing without pointer lock.
- 2026-12-20: Phase 1.2: ladder hatches count as open for the visibility filter (plan updated), matching what the client draws.
- 2026-12-20: Phase 1.2: prediction and interpolation are pure classes in `shared/src/net` so they are unit-tested headless. Corrections are smoothed over ~100 ms; jumps over 2 m snap.
- 2026-12-20: Phase 1.2: remote players are drawn 100 ms behind the newest snapshot, timed from the server tick, with the clock offset taken from the fastest delivery seen.
- 2026-12-20: Phase 1.2: rejoin uses a session token kept in sessionStorage (per tab, survives reload), valid for 60 s after a drop. The match keeps running; the absent spy just stands there. A server restart (deploy) still ends matches.
- 2026-12-20: Phase 1.2: `?lag=N` in the page URL adds N ms each way on that client, for feeling latency locally and in the smoke test.
- 2026-12-20: Phase 1.3: all match rules moved into `MatchSim` in `shared/src/sim/match-sim.ts`; the server's `Match` only handles lobby, sockets, input queues and the tick timer.
- 2026-12-20: Phase 1.3: item placement and dice rolls use a second, secret seed that is never sent, because clients regenerate the building from the public seed.
- 2026-12-20: Phase 1.3: searching takes everything in the container (bag of 12). Painting = wall safe, 3 s. Drawers and TV are 1 s searches. Rugs and outlets hide nothing (they are trap anchors later).
- 2026-12-20: Phase 1.3: E on a locked door kicks it (1 s, 35% to smash, heard everywhere with the floor named). F locks or unlocks with a key. 5 keys per match; 10% of doors start locked, never a spawn room's.
- 2026-12-20: Phase 1.3: `createMatch` accepts fixed seeds only when the server is started with `allowFixedSeeds` (tests).
- 2026-12-20: Phase 1.4: fire is a button inside the 60 Hz input commands, so shots are ordered with movement. Each firing command carries the tick the client was drawing opponents at; the server rewinds targets up to 1 s to that tick.
- 2026-12-20: Phase 1.4: aim is horizontal; rays fly at eye height and hit anyone whose standing cylinder they cross. Shotgun pellets spread in yaw only.
- 2026-12-20: Phase 1.4: guns hold their rounds in the item's `uses` (handgun 12, revolver 6, shotgun 6). With the trigger held on an empty gun, an ammo box in your bag reloads it (1.2 s); no box means a click.
- 2026-12-20: Phase 1.4: gunshots are heard within 2 rooms (grid steps, floors count), melee only in the same room. Kicks stay building-wide.
- 2026-12-20: Phase 1.4: respawn picks a random room with nobody in it; the dead player's bag is searched like a container (1 s) and disappears when empty.
- 2026-12-20: Phase 1.4: number keys pick weapons (1 = fists, then carried weapons in pickup order), Q or the mouse wheel cycles. J or left Ctrl also fires.
