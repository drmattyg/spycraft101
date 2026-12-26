# Spycraft 101: Architecture and Milestone Plan

Status: decisions confirmed by Matt 2026-12-20. Written to be handed to a build agent (Opus 5.5, medium effort) that works autonomously, one phase per pull request.

Related docs: [HOSTING.md](HOSTING.md) (cloud setup walkthrough), [CONTENT.md](CONTENT.md) (characters and mcguffins), [../CLAUDE.md](../CLAUDE.md) (working rules for the build agent).

## 1. Decisions

Confirmed by Matt on 2026-12-20:

| #   | Decision                                                                                                                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Map view** shows the floors stacked like the building (top floor at the top), only rooms you have visited.                                                                     |
| 2   | **Locked doors can be kicked open.** Each kick has a chance to succeed, so it may take a few. Kicks are loud. A kicked-open door is destroyed for the rest of the match.         |
| 3   | **One shared set of 4 mcguffins.** You must hold all 4 to escape. A killed player's items, mcguffins included, stay in the room where they died, inside a container.             |
| 4   | **Hosting on Render's free tier** (see HOSTING.md). Render is an independent hosting company, not a Claude product. Matt creates one account after M0.                           |
| 5   | **Auto-merge.** The build agent opens one PR per phase and it merges automatically when CI is green. Matt reviews by playing the deployed build.                                 |
| 6   | **Playtesting is on a laptop.** Keyboard and mouse first, plus gamepad support so a Switch controller paired over Bluetooth works. Touch controls wait for the iPhone milestone. |
| 7   | **Keys have 3 uses** and can lock or unlock.                                                                                                                                     |

Still open:

- Matt's full gun and trap list, needed before M2 planning.

Matt's character and mcguffin lists are in [CONTENT.md](CONTENT.md), with the 4 mcguffins and 2 avatars chosen for M1.

## 2. Game summary

Networked (2 to 6 spies, free-for-all; 1v1 until 2026-12-22), first person, low-poly retro shooter with a heavy emphasis on booby traps. The spies search an 18-room building (3 floors of 3x2 rooms; it was 3x3x3, then 9 rooms after Matt's first playtest, then 18 after playtest 3 on 2026-12-22) for 4 mcguffins. Whoever holds all 4 and reaches the helicopter on the roof wins.

Agreed in the interview:

- Browser first (desktop and phone browser), iPhone app wrapper only if the game turns out fun.
- Three.js + TypeScript client, authoritative Node WebSocket server.
- Real 1v1 networking from the first milestone. Solo practice is a match with one player. Since 2026-12-22 a room holds up to 6 spies: it starts when at least 2 are in and all are ready, and more can join while the match runs (the room model from trampoline-skate; the server stays authoritative).
- First person with full look and aim (yaw and pitch; pitch added after the first playtest so you can look down at rugs). Keyboard + mouse on desktop.
- 100 HP. On death, respawn in a random room after about 10 s. Everything you carried stays in the room where you died, inside a container.
- Match timer is optional, chosen when creating the match. On expiry, most mcguffins wins.
- No free trap indicator. A findable scanner with limited charges reveals traps in the current room, and there is a faint audio cue when the opponent arms a trap nearby.
- Placeholder art in M1.

## 3. Milestones

Each phase is one PR, leaves `main` playable, and ends with a deploy Matt can open on his phone.

### M0: Foundations and hosting

Goal: two browsers connect to a hosted URL and see each other move as boxes in one room.

- Repo scaffold (section 5), CI, lint, tests, Render blueprint.
- Server serves the built client and the WebSocket on one port.
- Lobby: create match, get a short code and share link, second player joins.
- **Matt's part:** create the Render account and connect the repo (HOSTING.md, about 10 minutes, doable from a phone).

### M1: Simple playable

| Phase               | Scope                                                                                                               | Done when                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1.1 World           | Seeded 3x3x3 generator, rooms, doors, ladders, roof. Movement, jump, collision. Furniture as boxes. Map view.       | You can walk the whole building and the map fills in.                                        |
| 1.2 Netcode         | Client prediction, opponent interpolation, visibility filtering, reconnect.                                         | Two players move smoothly at 150 ms simulated latency.                                       |
| 1.3 Items           | Inventory, searching furniture, pickups, keys, locked doors, door kicking.                                          | You can find a key and lock your opponent out; they can kick the door down.                  |
| 1.4 Combat          | Handgun, revolver, shotgun, fists, lead pipe. HP, death, loot container, respawn.                                   | A full fight and respawn loop works.                                                         |
| 1.5 Traps           | Crafting screen, placing and arming, string + revolver door trap, spring snap under rug, scanner, arming audio cue. | You can kill your opponent with each trap.                                                   |
| 1.6 Win loop        | Mcguffins, helicopter, optional timer, end screen, rematch.                                                         | A match can be won and restarted.                                                            |
| 1.7 Playtest polish | Gamepad support, HUD, placeholder sounds, balance pass, solo practice.                                              | Matt and a friend can play a full match on laptops, with keyboard and mouse or a controller. |

Not in M1: lockpicking, disarming, status effects beyond the snap trap's snare, real art, TV video. Basic touch controls (thumb stick, drag to turn, on-screen buttons) were pulled forward after M1 at Matt's request on 2026-12-20, so he can playtest from his phone; the rest of the iPhone milestone (installable web app, native wrapper) stays later.

### M2: More traps

- Lockpick minigame (rotating rings, difficulty scales with lock level). Becomes the quiet alternative to kicking, and leaves the door intact. Wall safes start requiring it.
- Snippers (3 uses) and trap disarming, reusing the minigame. Disarm can be attempted where no trap exists and can set the trap off. Done in Phase 2.2: one miss sets the trap off; a disarmed trap is yours to place.
- Status effects in full: stun, burning (damage over time), shocked.
- Fire extinguisher in about 30% of rooms, puts out burning.
- Traps from Matt's list: electrical wire on doorknob, whoopee cushion gas, propane tank in drawers or painting, tranq darts, fire darts, proximity mine with warning beep and area damage, anvil on door, anvil + string on rug, and the +50% damage combos.
- Trap components respawn over time in long matches.

### M3: More guns

- Flamethrower, taser, RPG (area effect), drone gun (follows the target, cannot open doors), katana, chainsaw, sick stick.
- Physics decision gate (section 7) happens before this milestone starts.
- Vertical aim if any weapon or room design needs it.

### Art pass (pulled forward, runs alongside M2)

At Matt's request on 2026-12-21 the N64-style art pass runs in parallel with M2, client rendering only: textured rooms with baked vertex lighting, modelled furniture whose drawers open to show their contents, animated spy models, and gun models. One PR per piece.

### M4 and later (not planned in detail)

Sound and music, TVs playing lo-fi video, richer room layouts, iPhone version (touch controls, installable web app, then a native wrapper if released), accounts or friend lists if wanted.

**Input needed before M2:** Matt's full gun and trap list. The systems in section 6 are designed so new entries are data, but anything that needs new physics should be known before M2 planning.

## 4. Architecture overview

```
Browser client (Vite, Three.js)          Node server (one process)
  render, input, audio, UI        wss     HTTP: static client, /healthz
  prediction of own movement   <------>   WebSocket: lobby + matches
        \                                   /
         \--------- shared package --------/
           types, protocol, content tables,
           world generator, simulation step
```

Principles:

1. **The server is the only authority.** Clients send inputs and action requests. The server simulates and sends back what each player is allowed to know.
2. **One simulation, shared.** All game rules live in `shared` as pure TypeScript with no browser or Node dependencies, so the server runs it, the client reuses the movement code for prediction, and tests run it headless.
3. **Hidden information stays on the server.** A client never receives traps it has not detected, contents of containers it has not opened, or the opponent's position when they are out of sight. This matters more than usual here because the game is about traps.
4. **Content is data.** Weapons, trap components, recipes and furniture are typed tables. Adding a gun or trap should rarely need engine changes.
5. **One deployable.** A single Node service serves the client and the socket from the same origin. No database; match state is in memory.

## 5. Repository layout

npm workspaces monorepo, TypeScript strict everywhere.

```
package.json            workspaces, root scripts: dev, build, start, test, lint, typecheck
render.yaml             hosting blueprint
CLAUDE.md               rules for the build agent
docs/                   PLAN.md, HOSTING.md, DECISIONS.md (agent's log of choices made)
packages/
  shared/src/
    protocol/           message types, codec
    content/            weapons.ts, components.ts, recipes.ts, furniture.ts, tuning.ts
    world/              generator, room graph, geometry
    sim/                step(), movement, combat, traps, items, effects, win rules
    util/               seeded rng, math
  server/src/
    index.ts            http + ws bootstrap
    lobby.ts            match codes, join, reconnect
    match.ts            tick loop, input queues, visibility filter, snapshots
  client/src/
    main.ts             bootstrap, screens
    net/                socket, prediction, interpolation
    render/             scene, rooms, entities, retro pipeline
    input/              keyboard+mouse, touch
    ui/                 HUD, map, inventory, crafting, lobby (plain DOM over the canvas)
    audio/
  tests/                bot clients, integration and browser smoke tests
```

Tooling: Vite for the client, `tsx` or a plain `tsc` build for the server, Vitest for unit and integration tests, Playwright for browser smoke tests, ESLint + Prettier. Use the current stable versions at scaffold time and commit the lockfile. Use the active Node LTS. Use Three.js's WebGL renderer, not WebGPU, for the widest phone support.

## 6. Core systems

### 6.1 World

- Grid of 18 rooms (`gridX` 3 by `gridZ` 2 by 3 floors, tunable) addressed `(x, z, floor)`. Room interior about 12 x 12 m (8 until 2026-12-26), 4 m high (tunable). About 70% of rooms have cover: one or two pillars or two short walls, off the centre and the doorway lines.
- Generator takes a seed and produces a room graph: build a random spanning tree over each floor's rooms so everything is connected, then add extra doors at random. Vertical links (ladders through a floor hatch) exist in only 1 or 2 rooms per floor boundary (tunable), to make it maze-like. One top-floor room has the roof ladder. The roof holds the helicopter.
- Doors sit in the wall between horizontally adjacent rooms. State: open, closed or destroyed, locked or unlocked, optional trap anchor. A destroyed door is a permanent open doorway: it cannot be closed, locked or trapped.
- Furniture per room is a random subset of: chest of drawers, TV, rug, wall painting (hides a wall safe), outlet. Each is a hiding spot and a trap anchor. Fire extinguisher flag is generated from M1 but unused until M2.
- Item spawning: the 4 mcguffins for the match (CONTENT.md) go in 4 different rooms, never on the spawn floor of either player. Guns, ammo, keys, trap components and the scanner are scattered in hiding spots and on floors, weighted by a table in `tuning.ts`.
- Players spawn in opposite corners of the ground floor.

### 6.2 Movement and collision

- Player is an upright capsule approximated as a vertical cylinder against axis-aligned boxes (walls, doorways, furniture). Move and slide, gravity, jump, ladder climb volumes.
- Fixed 60 Hz movement step driven by input commands, identical on client and server.
- Aim is yaw only. The protocol carries a pitch field, always 0 for now, so vertical aim can be added without a protocol change.
- All collision goes through one `CollisionWorld` interface (`moveAndSlide`, `raycast`, `overlap`). See section 7.

### 6.3 Networking

- Transport: WebSocket (`ws` on the server). JSON messages in M1 behind a codec interface, so a binary format can replace it if bandwidth ever matters. With up to six players it is still small.
- Server tick 30 Hz, snapshots to each client at 20 Hz.
- Own movement: client-side prediction with sequence-numbered inputs and reconciliation against the server's acknowledged state.
- Opponent: interpolated about 100 ms in the past.
- Shooting: the client sends a fire request with its view time; the server keeps one second of position history and rewinds the target to that time before testing the shot.
- Everything else (doors, items, traps, crafting, damage) is a request to the server and happens when the server says so. A short local animation covers the round trip.
- Visibility filter: the opponent is included in your snapshot only when they are in your room, in an adjacent room joined to yours by an open door, or in the room above or below through a ladder hatch (added in phase 1.2, since hatches are always open). Sounds are sent as events with a room and loudness, and the server decides who hears them.
- Lobby: create match returns a 4-letter code and a link (`/?m=ABCD`). Options at creation: timer off or N minutes. Each player picks an avatar. The match starts when both are ready, or immediately in solo practice.
- Reconnect: a session token in local storage lets a dropped player rejoin within 60 s. The match pauses for nobody; the absent player just stands there.

Message sketch (exact shapes live in `shared/protocol`):

| Direction        | Messages                                                                                                                                                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Client to server | `hello`, `createMatch`, `joinMatch`, `ready`, `input` (seq, move axes, yaw, buttons), `action` (use, search, take, drop, equip, craft, placeTrap, kickDoor, useKey, useScanner), `ping`                                           |
| Server to client | `welcome`, `lobbyState`, `matchStart` (seed-derived static world, your spawn), `snapshot` (tick, acked input seq, your state, visible entities, changed room state), `events` (sounds, hits, deaths, pickups), `matchEnd`, `pong` |

### 6.4 Items and inventory

- Inventory: one equipped weapon, a small number of weapon slots, and a bag for keys, components, crafted traps, scanner and mcguffins. Fists are always available.
- Interact key targets whatever is under the crosshair within reach. Searching furniture takes about 1 s and reveals its contents to you only.
- Keys: 3 uses, lock or unlock a door you are facing.
- Kick: interact with a locked door to kick it, about 1 s per kick. Each kick has a chance to break the door (start at 35%, in `tuning.ts`), rolled on the server with the seeded RNG. Every kick is loud and heard building-wide. Success destroys the door. A trap anchored on the door triggers when it breaks.
- Wall safe: in M1 it simply took longer to open (3 s). From M2 (Phase 2.1) it needs the lockpick minigame.
- Death container: a duffel bag entity in the room where you died, holding everything you carried, lootable by either player.

### 6.5 Combat

All numbers are starting points in `tuning.ts`.

| Weapon    | Type            | Damage | Notes                                    |
| --------- | --------------- | ------ | ---------------------------------------- |
| Fists     | melee           | 8      | fast                                     |
| Lead pipe | melee           | 20     | medium                                   |
| Handgun   | hitscan         | 12     | 12 rounds, fast                          |
| Revolver  | hitscan         | 35     | 6 rounds, slow. Also a trap component.   |
| Shotgun   | hitscan pellets | 8 x 9  | wide spread, damage falls off with range |

- Weapon definitions are data: fire mode (melee arc, hitscan, projectile), damage, rate, spread, ammo, effects applied on hit.
- A projectile entity type exists in the sim from M1 even though no M1 gun uses it, so the RPG, darts and drone in later milestones are additions, not rewrites.
- A status effect system exists from M1 with one effect (snared, from the spring snap). Stun, burning and shocked are added in M2 as data plus small handlers.

### 6.6 Traps and crafting

Data model:

- **Component:** an inventory item usable in recipes (string, revolver, spring snap; later wire, propane, darts, anvil and so on).
- **Recipe:** a set of components that produces a trap kind, plus optional modifier components (for example +50% damage).
- **Trap kind:** allowed anchors (door, rug, drawers, painting, TV, outlet, floor), trigger (door opened, stepped on, container opened, proximity), and payload (damage, status effects, area radius, delay).
- **Placed trap:** kind, owner, anchor, armed flag. Known only to the server and to players who placed or detected it.

Flow: open the crafting screen, which lists every recipe, highlights the ones you can make now, shows missing parts for the rest, and shows a stats popup. Crafting produces a trap item. Select it, aim at a valid anchor (valid anchors highlight), and hold to arm for about 3 s. Arming makes a faint sound that the opponent hears if they are in the same or an adjacent room.

M1 traps:

- **String + revolver door trap.** Two clicks: the door, then a piece of furniture in the room to mount the gun. When the door opens, the server fires a real shot from the mount through the doorway. Whoever is in the line gets hit, so it is resolved by the same code as normal shooting.
- **Spring snap under rug.** Triggers when anyone steps on the rug. Damage plus a 2 s snare.

**Current design (Matt, 2026-12-26; replaces the parts and recipes above).** Four trap items, each with a level from 1 to 3, all data in `content/traps.ts`:

- **Bear trap:** under a rug, snaps on whoever steps on it (damage and a snare).
- **Propane trap:** in a closed drawer, TV cabinet or wall safe, a fireball when it is opened (blast and burning).
- **Anvil trap:** over a closed door, drops on whoever opens or kicks it (damage and a stun).
- **Proximity mine:** thrown flat in the direction you face, sticks to the first wall or furniture it hits, beeps and blows up when someone comes close (blast and burning).

One generic **trap upgrade** gizmo raises any trap one level (pick the trap in the bag, tap Upgrade). Level 1 does 30 damage, blinks and is seen by anyone who can see its room; level 2 does 70 and is spotted only within 3 m; level 3 does 150 (kills through armor) and is never seen without a scanner. Setting takes 1, 2 or 3.5 s by level. T needs no aiming: the server picks the nearest free spot of the right kind in your room. The server decides who has spotted which trap and only sends those.

Rules: traps fire once and are consumed. Owners are not immune to their own traps. Scanner: 3 charges, reveals all traps in your current room for 10 s. No disarming until M2, so the M1 counters are the scanner, taking another route, and jumping the rug.

### 6.7 Win condition

- Boarding the helicopter requires all 4 mcguffins. Anyone can reach the roof.
- Optional timer: at expiry, most mcguffins wins; a tie is a draw.
- End screen with rematch (same players, new seed).

### 6.8 Client rendering and UI

- Retro look: render to a low internal resolution (about 480 lines) and upscale with nearest-neighbour filtering, flat or vertex colours, unfiltered low-res textures, distance fog. This is also what keeps phones fast.
- Only the current room and rooms visible through open doors are drawn.
- Target 60 fps on a laptop with integrated graphics now, and on a recent iPhone in Safari later. Do not add anything that rules the phone out.
- UI is plain HTML over the canvas: HUD (HP, ammo, mcguffin count, timer), inventory, crafting, map, lobby, end screen.
- Map: one grid per floor, stacked and labelled by floor, visited rooms filled in, known doors and ladders drawn, your position marked. The opponent is never shown.
- Input: WASD, mouse look (pointer lock), space to jump, click to fire, E to interact, Tab for inventory and crafting, M for map, number keys for weapons. Gamepad (browser Gamepad API, standard mapping): left stick to move, right stick to turn, triggers and face buttons for fire, interact, jump, craft and map. All input devices feed one action layer, so touch controls (left thumb stick, drag to turn, on-screen buttons) can be added in the iPhone milestone without touching game code.
- Audio: Web Audio with simple distance falloff and synthesized placeholder sounds in M1.
- TVs: an animated static texture in M1. Later, low-resolution muted video textures that play only in the room you are in. If the game is ever released, clips must be original parodies or public domain, not real commercials.
- Avatars: two in M1 as simple low-poly placeholders. Later avatars evoke classic spy archetypes in style without using real character names or likenesses.

## 7. Physics engine decision

M1 uses the small custom collision code described in 6.2 and no physics library. Rooms are boxes, M1 guns are hitscan, and a kinematic controller is easier to keep identical on client and server.

Room is left for Matt's gun and trap list in three ways:

1. All collision queries go through `CollisionWorld`, so a library can be put behind it.
2. Projectiles and area effects are first-class in the sim from M1.
3. A decision gate before M3: if the list needs bouncing or rolling objects, ragdolls, or destructible pieces, adopt Rapier (runs in both Node and the browser and is deterministic). If it only needs straight or arcing projectiles, explosions, and homing drones, stay custom.

## 8. Testing and how an autonomous agent verifies its work

- **Unit tests** (Vitest) on `shared`: generator connectivity for many seeds, movement and collision, weapon damage, trap triggers, win rules. The sim is deterministic given a seed and inputs.
- **Integration tests:** start a real server in-process, connect two scripted bot clients over WebSocket, play a scripted match to the end (find items, fight, set a trap, collect mcguffins, escape), with artificial latency.
- **Browser smoke test** (Playwright, headless Chromium): load the client, create and join a match in two pages, move, and save screenshots. The agent attaches screenshots to each PR so Matt can see progress from his phone. If headless WebGL is unavailable in CI, the test falls back to checking the lobby and network flow only.
- **CI** (GitHub Actions) on every PR: typecheck, lint, unit, integration, build, smoke.
- The server exposes `/healthz` and a build stamp (commit hash) shown in the lobby, so Matt can tell which build he is playing.

## 9. Handoff

Start each milestone or phase in its own thread with a prompt like:

> Build phase 1.3 of docs/PLAN.md in drmattyg/spycraft101. Follow CLAUDE.md. Open one PR, attach screenshots, turn on auto-merge, and tell me what to try on the playtest URL once it has deployed.

Rules for the build agent are in CLAUDE.md. The short version: follow this plan, make small reversible choices yourself and log them in docs/DECISIONS.md, and ask Matt only when a choice changes how the game plays.
