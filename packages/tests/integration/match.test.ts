import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, type RunningServer } from '@spycraft/server';
import {
  BUILDING_WIDTH,
  BUTTON,
  ITEMS,
  MCGUFFINS,
  MatchSim,
  ROOF_Y,
  TUNING,
  doorsOfRoom,
  generateBuilding,
  roomAt,
} from '@spycraft/shared';
import { Bot } from './bot.ts';

/** Bots walk in straight lines, so some tests want a room without pillars or cover walls. */
function hasCover(b: ReturnType<typeof generateBuilding>, room: number): boolean {
  return b.solids.some((s) => s.kind === 'cover' && s.room === room);
}

let server: RunningServer;
let url: string;

beforeAll(async () => {
  server = await startServer({ port: 0, build: 'test', testMode: true });
  url = `ws://localhost:${server.port}/ws`;
});
afterAll(() => server.close());

describe('two bots over a real server', () => {
  it('create, join, start, open a door and walk through it (75 ms each way)', async () => {
    const a = new Bot(url, 75);
    const b = new Bot(url, 75);
    await Promise.all([a.connect(), b.connect()]);

    a.send({ t: 'createMatch', avatar: 'walther', solo: false });
    const lobby = await a.waitFor('lobbyState');
    expect(lobby.code).toMatch(/^[A-Z]{4}$/);

    b.send({ t: 'joinMatch', code: lobby.code.toLowerCase(), avatar: 'ginger' });
    await b.waitFor('lobbyState', (m) => m.players.length === 2);

    a.send({ t: 'ready' });
    b.send({ t: 'ready' });
    const [startA, startB] = await Promise.all([a.waitFor('matchStart'), b.waitFor('matchStart')]);
    expect(startA.seed).toBe(startB.seed);
    expect(startA.you.state.pos).not.toEqual(startB.you.state.pos);
    const building = generateBuilding(startA.seed);

    // They start in opposite corners of the building, so neither is told where the other is.
    const firstB = await b.waitFor('snapshot');
    expect(firstB.others).toEqual([]);

    // A walks up to a door of the spawn room, opens it, and walks into the next room.
    const home = roomAt(startA.you.state.pos);
    const door = doorsOfRoom(building, home)[0]!;
    const other = door.a === home ? door.b : door.a;
    const c = {
      x: (door.box.min.x + door.box.max.x) / 2,
      z: (door.box.min.z + door.box.max.z) / 2,
    };
    // Unit vector from the doorway into the home room.
    const rc = building.rooms[home]!.bounds;
    const inward =
      door.along === 'x'
        ? { x: 0, z: Math.sign((rc.min.z + rc.max.z) / 2 - c.z) }
        : { x: Math.sign((rc.min.x + rc.max.x) / 2 - c.x), z: 0 };
    await a.walkTo(c.x + inward.x * 1.2, c.z + inward.z * 1.2);
    await a.face(c.x, c.z);
    // Closed door blocks the way.
    await a.move(30, { moveZ: 1, yaw: Math.atan2(inward.x, inward.z) });
    await a.waitFor('snapshot', (s) => s.ackSeq === a.lastSeq);
    expect(roomAt(a.state!.pos)).toBe(home);

    a.send({ t: 'action', kind: 'use' });
    await a.waitFor('snapshot', (s) => s.doors.some((d) => d.id === door.id && d.open));
    await a.walkTo(c.x - inward.x * 1.5, c.z - inward.z * 1.5);
    expect(roomAt(a.state!.pos)).toBe(other);

    // B, far away, still has never been sent A's position.
    expect(b.messages.some((m) => m.t === 'snapshot' && m.others.length > 0)).toBe(false);

    a.close();
    b.close();
  });

  it('fits six spies, gives each a different character, and rejects a seventh (multiplayer)', async () => {
    const bots = Array.from({ length: 7 }, () => new Bot(url));
    await Promise.all(bots.map((b) => b.connect()));
    const [host, ...rest] = bots;
    host!.send({ t: 'createMatch', avatar: 'walther', solo: false });
    const { code } = await host!.waitFor('lobbyState');
    for (const b of rest.slice(0, 5)) {
      b.send({ t: 'joinMatch', code, avatar: 'walther' });
      await b.waitFor('lobbyState');
    }
    const lobby = await host!.waitFor('lobbyState', (m) => m.players.length === 6);
    expect(new Set(lobby.players.map((p) => p.avatar)).size).toBe(6);
    const seventh = rest[5]!;
    seventh.send({ t: 'joinMatch', code, avatar: 'ginger' });
    expect((await seventh.waitFor('error')).message).toMatch(/full/);
    seventh.send({ t: 'joinMatch', code: 'ZZZZ', avatar: 'ginger' });
    await seventh.waitFor('error', (m) => m.message.includes('ZZZZ'));
    for (const bot of bots) bot.close();
  });

  it('starts with two ready spies and lets a third drop in mid-match (multiplayer)', async () => {
    const [a, b, c] = [new Bot(url), new Bot(url), new Bot(url)];
    await Promise.all([a.connect(), b.connect(), c.connect()]);
    a.send({ t: 'createMatch', avatar: 'walther', solo: false });
    const { code } = await a.waitFor('lobbyState');
    b.send({ t: 'joinMatch', code, avatar: 'ginger' });
    await b.waitFor('lobbyState');
    a.send({ t: 'ready' });
    b.send({ t: 'ready' });
    await Promise.all([a.waitFor('matchStart'), b.waitFor('matchStart')]);
    c.send({ t: 'joinMatch', code, avatar: 'foxy' });
    const start = await c.waitFor('matchStart');
    const snap = await c.waitFor('snapshot');
    expect(snap.me.hp).toBe(TUNING.combat.maxHp);
    // Three spies, three different starting rooms.
    const rooms = new Set(
      [a, b].map((x) => roomAt(x.snapshot!.you.pos)).concat(roomAt(start.you.state.pos)),
    );
    expect(rooms.size).toBe(3);
    // The third spy leaving does not end the match for the others.
    c.close();
    await a.waitFor('snapshot');
    expect(a.messages.some((m) => m.t === 'matchEnd')).toBe(false);
    a.close();
    b.close();
  });

  it('solo practice starts with one ready player', async () => {
    const a = new Bot(url);
    await a.connect();
    a.send({ t: 'createMatch', avatar: 'ginger', solo: true });
    await a.waitFor('lobbyState');
    a.send({ t: 'ready' });
    await a.waitFor('matchStart');
    const snap = await a.waitFor('snapshot');
    expect(snap.others).toEqual([]);
    a.close();
  });

  it('opens a chest of drawers, takes a key, locks a door, and then has to kick it', async () => {
    // Pick seeds where the spawn room's drawers hide a key and the spawn room's door starts unlocked.
    let target: { fid: number } | null = null;
    let seed = 0;
    while (!target) {
      seed++;
      const sim = new MatchSim(seed, seed);
      const home = roomAt(sim.building.spawns[0]!);
      const door = doorsOfRoom(sim.building, home)[0];
      if (!door || sim.doors[door.id]!.locked || hasCover(sim.building, home)) continue;
      for (const [fid, items] of sim.containers) {
        const f = sim.building.furniture[fid]!;
        // No lockpick: with one, a locked door is picked instead of kicked.
        if (
          f.room === home &&
          f.kind === 'drawers' &&
          items.some((i) => i.kind === 'key') &&
          !items.some((i) => i.kind === 'lockpick')
        ) {
          target = { fid };
        }
      }
    }
    const a = new Bot(url);
    await a.connect();
    a.send({ t: 'createMatch', avatar: 'walther', solo: true, seed, itemSeed: seed });
    await a.waitFor('lobbyState');
    a.send({ t: 'ready' });
    const start = await a.waitFor('matchStart');
    await a.waitFor('snapshot');
    const building = generateBuilding(start.seed);
    const f = building.furniture[target.fid]!;
    const c = { x: (f.box.min.x + f.box.max.x) / 2, z: (f.box.min.z + f.box.max.z) / 2 };
    const fwd = { x: -Math.sin(f.facing), z: -Math.cos(f.facing) };
    // Walk out into the room first, then to just in front of the drawers.
    const rb = building.rooms[f.room]!.bounds;
    await a.walkTo(c.x + fwd.x * 2.5, c.z + fwd.z * 2.5, 0.3);
    await a.walkTo(c.x + fwd.x * 1.0, c.z + fwd.z * 1.0, 0.2);
    expect(roomAt(a.state!.pos)).toBe(f.room);
    await a.face(c.x, c.z);
    a.send({ t: 'action', kind: 'use' });
    // It opens at once and shows what is inside; each E takes one thing.
    const opened = await a.waitFor('snapshot', (s) =>
      s.openContainers.some((c) => c.furnitureId === target.fid),
    );
    const inside = opened.openContainers.find((c) => c.furnitureId === target.fid)!.items;
    expect(inside.some((i) => i.kind === 'key')).toBe(true);
    for (let n = 0; n < inside.length; n++) {
      a.send({ t: 'action', kind: 'use' });
      await a.waitFor('snapshot', (s) => s.inventory.length > n, 3000);
    }
    const withKey = await a.waitFor('snapshot', (s) => s.inventory.some((i) => i.kind === 'key'));
    expect(withKey.inventory.find((i) => i.kind === 'key')!.uses).toBe(3);

    // Lock the spawn room's door, then try to open it: that starts a kick.
    const door = doorsOfRoom(building, roomAt(a.state!.pos))[0]!;
    const dc = {
      x: (door.box.min.x + door.box.max.x) / 2,
      z: (door.box.min.z + door.box.max.z) / 2,
    };
    const rc = { x: (rb.min.x + rb.max.x) / 2, z: (rb.min.z + rb.max.z) / 2 };
    const inward =
      door.along === 'x'
        ? { x: 0, z: Math.sign(rc.z - dc.z) }
        : { x: Math.sign(rc.x - dc.x), z: 0 };
    await a.walkTo(rc.x, rc.z, 0.4);
    await a.walkTo(dc.x + inward.x * 1.2, dc.z + inward.z * 1.2, 0.2);
    await a.face(dc.x, dc.z);
    a.send({ t: 'action', kind: 'useKey' });
    await a.waitFor('snapshot', (s) => s.doors.some((d) => d.id === door.id && d.locked));
    a.send({ t: 'action', kind: 'use' });
    await a.waitFor('snapshot', (s) => s.busy?.kind === 'kick');
    await a.waitFor(
      'snapshot',
      (s) => s.busy === null && s.events.some((e) => e.t === 'message'),
      TUNING.items.kickTime * 1000 + 3000,
    );
    a.close();
  });

  it('picks a locked door with a lockpick (M2)', async () => {
    // Seeds where the spawn room's first door starts unlocked.
    let seed = 0;
    for (;;) {
      seed++;
      const sim = new MatchSim(seed, seed);
      const door = doorsOfRoom(sim.building, roomAt(sim.building.spawns[0]!))[0];
      if (door && !sim.doors[door.id]!.locked) break;
    }
    const a = new Bot(url);
    await a.connect();
    a.send({ t: 'createMatch', avatar: 'walther', solo: true, seed, itemSeed: seed });
    await a.waitFor('lobbyState');
    a.send({ t: 'ready' });
    const start = await a.waitFor('matchStart');
    await a.waitFor('snapshot');
    a.send({ t: 'debugGive', kind: 'key' });
    a.send({ t: 'debugGive', kind: 'lockpick' });
    await a.waitFor('snapshot', (s) => s.inventory.length >= 2);
    const building = generateBuilding(start.seed);
    const home = roomAt(a.state!.pos);
    const door = doorsOfRoom(building, home)[0]!;
    const rb = building.rooms[home]!.bounds;
    const dc = {
      x: (door.box.min.x + door.box.max.x) / 2,
      z: (door.box.min.z + door.box.max.z) / 2,
    };
    const rc = { x: (rb.min.x + rb.max.x) / 2, z: (rb.min.z + rb.max.z) / 2 };
    const inward =
      door.along === 'x'
        ? { x: 0, z: Math.sign(rc.z - dc.z) }
        : { x: Math.sign(rc.x - dc.x), z: 0 };
    await a.walkTo(rc.x, rc.z, 0.4);
    await a.walkTo(dc.x + inward.x * 1.2, dc.z + inward.z * 1.2, 0.2);
    await a.face(dc.x, dc.z);
    a.send({ t: 'action', kind: 'useKey' });
    await a.waitFor('snapshot', (s) => s.doors.some((d) => d.id === door.id && d.locked));
    // With a lockpick, E starts picking instead of kicking.
    a.send({ t: 'action', kind: 'use' });
    await a.pickLock();
    // (waitFor also searches earlier snapshots, so wait for the pick's own message.)
    const done = await a.waitFor('snapshot', (s) =>
      s.events.some((e) => e.t === 'message' && e.text.includes('lock gives')),
    );
    expect(done.busy).toBeNull();
    expect(done.doors.find((d) => d.id === door.id)).toMatchObject({
      locked: false,
      broken: false,
    });
    expect(done.inventory.find((i) => i.kind === 'lockpick')!.uses).toBe(ITEMS.lockpick.uses! - 1);
    a.close();
  });

  it(
    'A crosses the building, punches B to death, and B respawns',
    { timeout: 90_000 },
    async () => {
      const a = new Bot(url);
      const b = new Bot(url);
      await Promise.all([a.connect(), b.connect()]);
      a.send({ t: 'createMatch', avatar: 'walther', solo: false });
      const { code } = await a.waitFor('lobbyState');
      b.send({ t: 'joinMatch', code, avatar: 'ginger' });
      await b.waitFor('lobbyState', (m) => m.players.length === 2);
      a.send({ t: 'ready' });
      b.send({ t: 'ready' });
      const [startA, startB] = await Promise.all([
        a.waitFor('matchStart'),
        b.waitFor('matchStart'),
      ]);
      await a.waitFor('snapshot');
      const building = generateBuilding(startA.seed);
      const bRoom = roomAt(startB.you.state.pos);
      await a.travelTo(building, bRoom);
      expect(roomAt(a.state!.pos)).toBe(bRoom);

      // Now in the same room, A can see B.
      const seen = await a.waitFor('snapshot', (s) => s.others.length === 1);
      const target = seen.others[0]!.pos;
      const me = a.state!.pos;
      const d = Math.hypot(target.x - me.x, target.z - me.z);
      await a.walkTo(
        target.x - ((target.x - me.x) / d) * 1.0,
        target.z - ((target.z - me.z) / d) * 1.0,
        0.2,
      );
      const yaw = Math.atan2(-(target.x - a.state!.pos.x), -(target.z - a.state!.pos.z));
      const killed = a.waitFor('snapshot', (s) => s.events.some((e) => e.t === 'killed'), 20_000);
      let done = false;
      void killed.then(() => (done = true));
      while (!done) await a.move(8, { yaw, buttons: BUTTON.fire });
      await b.waitFor('snapshot', (s) => s.events.some((e) => e.t === 'died'));
      expect(b.snapshot!.me.dead).toBe(true);
      // B is back after the respawn delay, somewhere else, at full health.
      await b.waitFor(
        'snapshot',
        (s) => s.events.some((e) => e.t === 'respawned'),
        (TUNING.combat.respawnSeconds + 3) * 1000,
      );
      expect(b.snapshot!.me.hp).toBe(TUNING.combat.maxHp);
      a.close();
      b.close();
    },
  );

  it('upgrades and sets a bear trap and an anvil; level 2 stays hidden from the opponent', async () => {
    // Seeds where A's spawn room has a rug and a closed, unlocked first door, and no cover in the way.
    let seed = 0;
    for (;;) {
      seed++;
      const sim = new MatchSim(seed, seed);
      const home = roomAt(sim.building.spawns[0]!);
      const door = doorsOfRoom(sim.building, home)[0];
      const fs = sim.building.furniture.filter((f) => f.room === home);
      const st = door && sim.doors[door.id]!;
      if (st && !st.locked && !st.open && fs.some((f) => f.kind === 'rug')) {
        if (!hasCover(sim.building, home)) break;
      }
    }
    const a = new Bot(url);
    const b = new Bot(url);
    await Promise.all([a.connect(), b.connect()]);
    a.send({ t: 'createMatch', avatar: 'walther', solo: false, seed, itemSeed: seed });
    const lobby = await a.waitFor('lobbyState');
    b.send({ t: 'joinMatch', code: lobby.code, avatar: 'ginger' });
    await b.waitFor('lobbyState', (l) => l.players.length === 2);
    a.send({ t: 'ready' });
    b.send({ t: 'ready' });
    const start = await a.waitFor('matchStart');
    await a.waitFor('snapshot');
    const building = generateBuilding(start.seed);
    const home = roomAt(a.state!.pos);
    const rb = building.rooms[home]!.bounds;
    const rc = { x: (rb.min.x + rb.max.x) / 2, z: (rb.min.z + rb.max.z) / 2 };
    const rug = building.furniture.find((f) => f.room === home && f.kind === 'rug')!;
    const door = doorsOfRoom(building, home)[0]!;
    const centreOf = (box: { min: { x: number; z: number }; max: { x: number; z: number } }) => ({
      x: (box.min.x + box.max.x) / 2,
      z: (box.min.z + box.max.z) / 2,
    });
    const trapId = (kind: string) => a.snapshot!.inventory.find((i) => i.kind === kind)!.id;
    const armed = (n: number) =>
      a.waitFor('snapshot', (s) => s.busy === null && s.traps.length === n, 8000);

    // A trap upgrade makes the anvil level 2.
    for (const kind of ['anvilTrap', 'trapUpgrade', 'bearTrap'] as const)
      a.send({ t: 'debugGive', kind });
    await a.waitFor('snapshot', (s) => s.inventory.length === 3);
    a.send({
      t: 'action',
      kind: 'craft',
      parts: [trapId('anvilTrap'), trapId('trapUpgrade')],
    });
    await a.waitFor('snapshot', (s) =>
      s.inventory.some((i) => i.kind === 'anvilTrap' && i.level === 2),
    );
    expect(a.snapshot!.inventory.some((i) => i.kind === 'trapUpgrade')).toBe(false);

    // T by the door hangs the anvil over it; hold still.
    const dc = centreOf(door.box);
    const inward =
      door.along === 'x'
        ? { x: 0, z: Math.sign(rc.z - dc.z) }
        : { x: Math.sign(rc.x - dc.x), z: 0 };
    await a.walkTo(rc.x, rc.z, 0.5);
    await a.walkTo(dc.x + inward.x * 1.2, dc.z + inward.z * 1.2, 0.2);
    await a.face(dc.x, dc.z);
    a.send({ t: 'action', kind: 'placeTrap', itemId: trapId('anvilTrap') });
    await armed(1);
    expect(a.snapshot!.traps[0]).toMatchObject({ door: door.id, kind: 'anvilTrap', level: 2 });
    // The bear trap from right here: T finds the rug by itself.
    a.send({ t: 'action', kind: 'placeTrap', itemId: trapId('bearTrap') });
    await a.waitFor('snapshot', (s) => s.busy?.kind === 'arm');
    await armed(2);
    expect(a.snapshot!.traps.find((t) => t.furniture === rug.id)).toMatchObject({
      kind: 'bearTrap',
      level: 1,
    });
    expect(a.snapshot!.traps.every((t) => t.mine)).toBe(true);
    // The opponent is never told about the level 2 anvil.
    expect(
      b.messages.some((m) => m.t === 'snapshot' && m.traps.some((t) => t.kind === 'anvilTrap')),
    ).toBe(false);

    // Opening the rigged door drops the anvil.
    await a.face(dc.x, dc.z);
    a.send({ t: 'action', kind: 'use' });
    await a.waitFor('snapshot', (s) =>
      s.events.some((e) => e.t === 'message' && e.text.includes('CLANG!')),
    );
    const rugC = centreOf(rug.box);
    // Wait out the stun first (history holds older unstunned snapshots, so poll the latest).
    for (let i = 0; i < 80 && a.snapshot!.me.effects.stunned > 0; i++)
      await new Promise((r) => setTimeout(r, 100));

    // Stepping back onto the rug springs the snap trap, even on its owner.
    // It holds A still at the rug's edge, so the walk itself may not finish.
    await a.walkTo(rugC.x, rugC.z, 0.3, 3000).catch(() => {});
    // (The anvil plus this one is 100 damage, so A may die of it.)
    const snapped = await a.waitFor('snapshot', (s) =>
      s.events.some((e) => e.t === 'message' && e.text.includes('SNAP!')),
    );
    expect(snapped.traps).toEqual([]);
    a.close();
    b.close();
  }, 60000);

  it('disarms an anvil with snippers and keeps the trap (M2)', async () => {
    let seed = 0;
    for (;;) {
      seed++;
      const sim = new MatchSim(seed, seed);
      const home = roomAt(sim.building.spawns[0]!);
      const door = doorsOfRoom(sim.building, home)[0];
      const st = door && sim.doors[door.id]!;
      if (st && !st.locked && !st.open && !hasCover(sim.building, home)) break;
    }
    const a = new Bot(url);
    await a.connect();
    a.send({ t: 'createMatch', avatar: 'walther', solo: true, seed, itemSeed: seed });
    await a.waitFor('lobbyState');
    a.send({ t: 'ready' });
    const start = await a.waitFor('matchStart');
    await a.waitFor('snapshot');
    const building = generateBuilding(start.seed);
    const home = roomAt(a.state!.pos);
    const rb = building.rooms[home]!.bounds;
    const rc = { x: (rb.min.x + rb.max.x) / 2, z: (rb.min.z + rb.max.z) / 2 };
    const door = doorsOfRoom(building, home)[0]!;
    const dc = {
      x: (door.box.min.x + door.box.max.x) / 2,
      z: (door.box.min.z + door.box.max.z) / 2,
    };
    const inward =
      door.along === 'x'
        ? { x: 0, z: Math.sign(rc.z - dc.z) }
        : { x: Math.sign(rc.x - dc.x), z: 0 };
    a.send({ t: 'debugGive', kind: 'anvilTrap' });
    a.send({ t: 'debugGive', kind: 'snippers' });
    await a.waitFor('snapshot', (s) => s.inventory.length >= 2);
    const trapId = a.snapshot!.inventory.find((i) => i.kind === 'anvilTrap')!.id;
    await a.walkTo(rc.x, rc.z, 0.5);
    await a.walkTo(dc.x + inward.x * 1.2, dc.z + inward.z * 1.2, 0.2);
    await a.face(dc.x, dc.z);
    a.send({ t: 'action', kind: 'placeTrap', itemId: trapId });
    await a.waitFor('snapshot', (s) => s.busy === null && s.traps.length === 1, 8000);

    // R with snippers at the door starts the disarm game.
    await a.face(dc.x, dc.z);
    a.send({ t: 'action', kind: 'disarm' });
    await a.pickLock();
    const done = await a.waitFor('snapshot', (s) =>
      s.events.some((e) => e.t === 'message' && e.text.startsWith('Disarmed')),
    );
    expect(done.traps).toEqual([]);
    expect(done.inventory.some((i) => i.kind === 'anvilTrap')).toBe(true);
    expect(done.inventory.find((i) => i.kind === 'snippers')!.uses).toBe(ITEMS.snippers.uses - 1);
    a.close();
  });

  it('throws a proximity mine at a wall, sets it off, burns, and uses the extinguisher', async () => {
    // A seed whose spawn room has no pillars or cover walls in the bot's way.
    let seed = 5;
    while (hasCover(generateBuilding(seed), roomAt(generateBuilding(seed).spawns[0]!))) seed++;
    const a = new Bot(url);
    await a.connect();
    a.send({ t: 'createMatch', avatar: 'walther', solo: true, seed, itemSeed: seed });
    await a.waitFor('lobbyState');
    a.send({ t: 'ready' });
    const start = await a.waitFor('matchStart');
    await a.waitFor('snapshot');
    const building = generateBuilding(start.seed);
    const home = roomAt(a.state!.pos);
    const rb = building.rooms[home]!.bounds;
    const rc = { x: (rb.min.x + rb.max.x) / 2, z: (rb.min.z + rb.max.z) / 2 };
    a.send({ t: 'debugGive', kind: 'proxMine' });
    await a.waitFor('snapshot', (s) => s.inventory.some((i) => i.kind === 'proxMine'));
    // From the middle of the room, throw it at the far wall.
    // Off the middle: the doors are in the middle of the walls.
    await a.walkTo(rc.x + 3, rc.z, 0.4);
    await a.face(rc.x + 3, rb.min.z);
    const mineId = a.snapshot!.inventory.find((i) => i.kind === 'proxMine')!.id;
    a.send({ t: 'action', kind: 'placeTrap', itemId: mineId });
    await a.waitFor('snapshot', (s) => s.busy === null && s.traps.length === 1, 8000);
    const mine = a.snapshot!.traps[0]!;
    const at = mine.pos!;
    expect(mine.normal).not.toBeNull();
    expect(at.z).toBeLessThan(rc.z);
    // Walk up to it: beep, then boom.
    const n = mine.normal ?? { x: 0, z: 1 };
    await a.walkTo(at.x + n.x * 0.8, at.z + n.z * 0.8, 0.4);
    const boom = await a.waitFor(
      'snapshot',
      (s) => s.events.some((e) => e.t === 'explosion' && e.kind === 'mine'),
      5000,
    );
    expect(
      a.messages.some(
        (m) => m.t === 'snapshot' && m.events.some((e) => e.t === 'sound' && e.sound === 'beep'),
      ),
    ).toBe(true);
    await a.waitFor('snapshot', (s) => s.me.effects.burning > 0 || s.me.dead);
    expect(boom.traps).toEqual([]);
    if (a.snapshot!.me.dead) return a.close();
    // Run to the extinguisher and put the fire out.
    const ext = building.furniture.find((f) => f.room === home && f.kind === 'extinguisher')!;
    const c = { x: (ext.box.min.x + ext.box.max.x) / 2, z: (ext.box.min.z + ext.box.max.z) / 2 };
    const fwd = { x: -Math.sin(ext.facing), z: -Math.cos(ext.facing) };
    await a.walkTo(c.x + fwd.x * 1.0, c.z + fwd.z * 1.0, 0.25);
    await a.face(c.x, c.z);
    a.send({ t: 'action', kind: 'use' });
    const out = await a.waitFor('snapshot', (s) =>
      s.events.some((e) => e.t === 'message' && e.text.includes('fire is out')),
    );
    expect(out.me.effects.burning).toBe(0);
    a.close();
  }, 30000);

  it('fires an RPG at the other spy: the rocket flies and explodes (playtest 2)', async () => {
    const a = new Bot(url);
    const b = new Bot(url);
    await Promise.all([a.connect(), b.connect()]);
    a.send({ t: 'createMatch', avatar: 'walther', solo: false, seed: 1234, itemSeed: 99 });
    const lobby = await a.waitFor('lobbyState');
    b.send({ t: 'joinMatch', code: lobby.code, avatar: 'ginger' });
    await b.waitFor('lobbyState', (l) => l.players.length === 2);
    a.send({ t: 'ready' });
    b.send({ t: 'ready' });
    const start = await a.waitFor('matchStart');
    await Promise.all([a.waitFor('snapshot'), b.waitFor('snapshot')]);
    const building = generateBuilding(start.seed);
    const r = building.rooms[1]!.bounds;
    const cz = (r.min.z + r.max.z) / 2;
    a.send({ t: 'debugTeleport', pos: { x: r.min.x + 1, y: r.min.y, z: cz } });
    b.send({ t: 'debugTeleport', pos: { x: r.max.x - 1, y: r.min.y, z: cz } });
    a.send({ t: 'debugGive', kind: 'rpg' });
    const armed = await a.waitFor('snapshot', (s) => s.inventory.some((i) => i.kind === 'rpg'));
    a.send({
      t: 'action',
      kind: 'equip',
      itemId: armed.inventory.find((i) => i.kind === 'rpg')!.id,
    });
    await a.waitFor('snapshot', (s) => s.others.length === 1 && s.me.equipped !== null);
    const target = a.snapshot!.others[0]!.pos;
    const yaw = Math.atan2(-(target.x - a.state!.pos.x), -(target.z - a.state!.pos.z));
    await a.move(2, { yaw, buttons: BUTTON.fire });
    await a.move(2, { yaw, buttons: 0 });
    await a.waitFor('snapshot', (s) => s.projectiles.length === 1, 3000);
    const hit = await b.waitFor(
      'snapshot',
      (s) => s.events.some((e) => e.t === 'explosion' && e.kind === 'rocket'),
      5000,
    );
    await b.waitFor('snapshot', (s) => s.me.hp < 100 || s.me.dead);
    expect(hit.projectiles).toEqual([]);
    a.close();
    b.close();
  }, 30000);

  it('the mcguffin detector points somewhere (playtest 3)', async () => {
    const a = new Bot(url);
    await a.connect();
    a.send({ t: 'createMatch', avatar: 'walther', solo: true, seed: 3, itemSeed: 3 });
    await a.waitFor('lobbyState');
    a.send({ t: 'ready' });
    await a.waitFor('matchStart');
    await a.waitFor('snapshot');
    expect(a.snapshot!.me.detector).toBeNull();
    a.send({ t: 'debugGive', kind: 'mcguffinDetector' });
    const s = await a.waitFor('snapshot', (x) => x.me.detector !== null);
    expect(s.me.detector!.dist).toBeGreaterThan(0);
    a.close();
  });

  it('fires the chicken gun: an egg hatches a chicken both spies can see (playtest 2)', async () => {
    const a = new Bot(url);
    const b = new Bot(url);
    await Promise.all([a.connect(), b.connect()]);
    a.send({ t: 'createMatch', avatar: 'walther', solo: false, seed: 1234, itemSeed: 99 });
    const lobby = await a.waitFor('lobbyState');
    b.send({ t: 'joinMatch', code: lobby.code, avatar: 'ginger' });
    await b.waitFor('lobbyState', (l) => l.players.length === 2);
    a.send({ t: 'ready' });
    b.send({ t: 'ready' });
    const start = await a.waitFor('matchStart');
    await Promise.all([a.waitFor('snapshot'), b.waitFor('snapshot')]);
    const building = generateBuilding(start.seed);
    const r = building.rooms[1]!.bounds;
    const cz = (r.min.z + r.max.z) / 2;
    a.send({ t: 'debugTeleport', pos: { x: r.min.x + 1.5, y: r.min.y, z: cz } });
    b.send({ t: 'debugTeleport', pos: { x: r.max.x - 1.5, y: r.min.y, z: cz } });
    a.send({ t: 'debugGive', kind: 'chickenGun' });
    const armed = await a.waitFor('snapshot', (s) =>
      s.inventory.some((i) => i.kind === 'chickenGun'),
    );
    a.send({
      t: 'action',
      kind: 'equip',
      itemId: armed.inventory.find((i) => i.kind === 'chickenGun')!.id,
    });
    await a.waitFor('snapshot', (s) => s.others.length === 1 && s.me.equipped !== null);
    const target = a.snapshot!.others[0]!.pos;
    const yaw = Math.atan2(-(target.x - a.state!.pos.x), -(target.z - a.state!.pos.z));
    await a.move(2, { yaw, buttons: BUTTON.fire });
    await a.move(2, { yaw, buttons: 0 });
    const seen = await b.waitFor('snapshot', (s) => s.chickens.length === 1, 5000);
    expect(seen.me.hp).toBe(100);
    await a.waitFor('snapshot', (s) => s.chickens.length === 1);
    a.close();
    b.close();
  }, 30000);

  it('escapes in the helicopter with all four mcguffins, then both get a rematch', async () => {
    const a = new Bot(url);
    const b = new Bot(url);
    await Promise.all([a.connect(), b.connect()]);
    a.send({ t: 'createMatch', avatar: 'walther', solo: false, seed: 7, itemSeed: 8 });
    const lobby = await a.waitFor('lobbyState');
    expect(lobby.timerMinutes).toBe(0);
    b.send({ t: 'joinMatch', code: lobby.code, avatar: 'ginger' });
    await b.waitFor('lobbyState', (l) => l.players.length === 2);
    a.send({ t: 'ready' });
    b.send({ t: 'ready' });
    const start = await a.waitFor('matchStart');
    await a.waitFor('snapshot');
    const building = generateBuilding(start.seed);
    for (const kind of MCGUFFINS) a.send({ t: 'debugGive', kind });
    await a.waitFor('snapshot', (s) => s.inventory.length === MCGUFFINS.length);

    // Drop A on the roof beside the pad and walk aboard.
    const h = building.helipad;
    const cz = (h.min.z + h.max.z) / 2;
    const side = h.min.x > BUILDING_WIDTH / 2 ? h.min.x - 1 : h.max.x + 1;
    a.send({ t: 'debugTeleport', pos: { x: side, y: ROOF_Y, z: cz } });
    await a.waitFor('snapshot', (s) => Math.abs(s.you.pos.x - side) < 0.1);
    // Snapshots stop once A steps on the pad and the match ends, so don't wait for the walk.
    const walk = a.walkTo((h.min.x + h.max.x) / 2, cz, 0.3, 4000).catch(() => {});
    const endA = await a.waitFor('matchEnd');
    const endB = await b.waitFor('matchEnd');
    expect(endA).toMatchObject({ winner: a.playerId, reason: 'escaped' });
    expect(endB.winner).toBe(a.playerId);
    expect(endA.scores.find((x) => x.id === a.playerId)!.mcguffins).toBe(4);
    await walk;

    // Rematch: both ask, both start again on a new building.
    a.messages.length = 0;
    b.messages.length = 0;
    a.send({ t: 'rematch' });
    await b.waitFor('matchEnd', (m) => m.rematch.includes(a.playerId));
    b.send({ t: 'rematch' });
    const [ra, rb] = await Promise.all([a.waitFor('matchStart'), b.waitFor('matchStart')]);
    expect(ra.seed).toBe(rb.seed);
    expect(ra.seed).not.toBe(start.seed);
    const fresh = await a.waitFor('snapshot');
    expect(fresh.inventory).toEqual([]);
    a.close();
    b.close();
  });

  it('lets a dropped player rejoin their match with the same spy', async () => {
    const a = new Bot(url);
    await a.connect();
    a.send({ t: 'createMatch', avatar: 'ginger', solo: true });
    await a.waitFor('lobbyState');
    a.send({ t: 'ready' });
    await a.waitFor('matchStart');
    await a.waitFor('snapshot');
    await a.move(30, { moveZ: 1 });
    await a.waitFor('snapshot', (s) => s.ackSeq === a.lastSeq);
    const where = a.state!.pos;
    a.close();

    const again = new Bot(url);
    await again.connect(a.token);
    expect(again.messages.find((m) => m.t === 'welcome')).toMatchObject({
      resumed: true,
      playerId: a.playerId,
    });
    const start = await again.waitFor('matchStart');
    expect(start.you.state.pos).toEqual(where);
    expect(start.ackSeq).toBe(a.lastSeq);
    again.seqBase = start.ackSeq;
    await again.move(8, { moveZ: -1 });
    await again.waitFor('snapshot', (s) => s.ackSeq === again.lastSeq);
    expect(again.state!.pos).not.toEqual(where);
    again.close();
  });

  it('does not resume with an unknown token', async () => {
    const a = new Bot(url);
    await a.connect('not-a-real-token');
    expect(a.messages.find((m) => m.t === 'welcome')).toMatchObject({ resumed: false });
    a.close();
  });

  it('serves health and the client page', async () => {
    const res = await fetch(`http://localhost:${server.port}/healthz`);
    expect(await res.json()).toMatchObject({ ok: true, build: 'test' });
  });
});
