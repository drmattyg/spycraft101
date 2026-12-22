import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screenshots';

interface DebugState {
  phase: string;
  code: string;
  self: { pos: { x: number; y: number; z: number }; pitch: number } | null;
  server: { pos: { x: number; y: number; z: number } } | null;
  room: number;
  visited: number[];
  others: { pos: { x: number; z: number } }[];
  webgl: boolean;
}
const state = (p: Page) =>
  p.evaluate(() => (window as unknown as { __spycraft: DebugState }).__spycraft);

test('two players join, move, open a door, and use the map', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  // B plays with a fake controller: tests set its stick and buttons through window.__pad.
  await b.addInitScript(() => {
    const pad = {
      id: 'Fake Pro Controller (STANDARD GAMEPAD)',
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    };
    (window as unknown as { __pad: typeof pad }).__pad = pad;
    navigator.getGamepads = () => [pad as unknown as Gamepad];
  });

  // Player A plays with 75 ms added each way (150 ms round trip).
  await a.goto('/?lag=75');
  await expect(a.locator('#build')).toHaveText('build smoke');
  await a.screenshot({ path: `${SHOTS}/1-title.png` });

  await a.selectOption('#timer', '10');
  await a.click('#create');
  const code = (await a.locator('#match-code').textContent())!.trim();
  expect(code).toMatch(/^[A-Z]{4}$/);

  await b.goto(`/?m=${code}`);
  await expect(b.locator('#join-code')).toHaveValue(code);
  await b.click('#avatar-ginger');
  await b.click('#join');
  await expect(a.locator('.players li')).toHaveCount(2);
  await expect(a.locator('.panel')).toContainText('10 minute timer');
  await a.screenshot({ path: `${SHOTS}/2-lobby.png` });

  await a.click('#ready');
  await b.click('#ready');
  await expect.poll(async () => (await state(a)).phase, { timeout: 15000 }).toBe('playing');
  await expect.poll(async () => (await state(b)).phase, { timeout: 15000 }).toBe('playing');
  await expect.poll(async () => (await state(a)).server).not.toBeNull();
  // Opposite corners of the building: neither is sent the other's position.
  expect((await state(b)).others).toEqual([]);
  await b.screenshot({ path: `${SHOTS}/3-spawn.png` });

  // B: the controller's left stick walks, + opens crafting, Home shows the controls.
  type Pad = { axes: number[]; buttons: { pressed: boolean; value: number }[] };
  const setPad = (f: (p: Pad) => void) =>
    b.evaluate((src) => {
      const pad = (window as unknown as { __pad: Pad }).__pad;
      new Function('p', src)(pad);
    }, `(${f.toString()})(p)`);
  await expect(b.locator('#hud')).toContainText('[controller]');
  const bStart = (await state(b)).self!.pos;
  await setPad((p) => (p.axes[1] = -1));
  await expect
    .poll(async () => {
      const now = (await state(b)).self!.pos;
      return Math.hypot(now.x - bStart.x, now.z - bStart.z);
    })
    .toBeGreaterThan(0.5);
  await setPad((p) => (p.axes[1] = 0));
  // Right stick up looks up.
  await setPad((p) => (p.axes[3] = -1));
  await expect.poll(async () => (await state(b)).self!.pitch).toBeGreaterThan(0.3);
  await setPad((p) => (p.axes[3] = 0));
  await setPad((p) => (p.buttons[9]!.pressed = true));
  await expect(b.locator('#bag')).toBeVisible();
  await setPad((p) => (p.buttons[9]!.pressed = false));
  await setPad((p) => (p.buttons[16]!.pressed = true));
  await expect(b.locator('#help')).toBeVisible();
  await b.screenshot({ path: `${SHOTS}/3b-controls.png` });
  await setPad((p) => (p.buttons[16]!.pressed = false));

  // A spawns facing a door. With 150 ms round trip, prediction moves A at once,
  // well before the server has seen the input.
  // Watch every frame (a slow CI frame must not fail this): on the first frame A has moved
  // 0.1 m, the server must not have moved A yet.
  const before = (await state(a)).self!.pos;
  const firstMove = a.evaluate(
    (from) =>
      new Promise<number>((resolve) => {
        const w = window as unknown as { __spycraft: DebugState };
        const look = () => {
          const s = w.__spycraft;
          const moved = Math.hypot(s.self!.pos.x - from.x, s.self!.pos.z - from.z);
          if (moved > 0.1) resolve(Math.hypot(s.server!.pos.x - from.x, s.server!.pos.z - from.z));
          else requestAnimationFrame(look);
        };
        look();
      }),
    before,
  );
  await a.keyboard.down('KeyW');
  expect(await firstMove).toBeLessThan(0.05);
  await a.waitForTimeout(1000);
  await a.keyboard.up('KeyW');
  // The server agrees with where A ended up.
  await expect
    .poll(async () => {
      const s = await state(a);
      return Math.hypot(s.self!.pos.x - s.server!.pos.x, s.self!.pos.z - s.server!.pos.z);
    })
    .toBeLessThan(0.01);

  // Jump.
  await b.keyboard.down('Space');
  await expect.poll(async () => (await state(b)).self!.pos.y).toBeGreaterThan(0.3);
  await b.keyboard.up('Space');

  const webgl = (await state(a)).webgl && (await state(b)).webgl;
  test.info().annotations.push({ type: 'webgl', description: String(webgl) });

  // Open the door and walk through into the next room.
  const home = (await state(a)).room;
  await expect(a.locator('#prompt')).toContainText('[E] open door');
  await a.keyboard.press('KeyE');
  await expect(a.locator('#prompt')).toContainText('[E] close door');
  await a.waitForTimeout(300);
  await a.screenshot({ path: `${SHOTS}/4-door-open.png` });
  await a.keyboard.down('KeyW');
  await expect.poll(async () => (await state(a)).room).not.toBe(home);
  await a.waitForTimeout(400);
  await a.keyboard.up('KeyW');

  // Punch the air (J fires without pointer lock); the HUD shows health and weapon.
  await expect(a.locator('#hud')).toContainText('HP 100');
  await expect(a.locator('#hud')).toContainText('Mcguffins 0/4');
  await expect(a.locator('#hud')).toContainText(/ [0-9]{1,2}:[0-5][0-9]\n/);
  await expect(a.locator('#hud')).toContainText('Fists');
  await a.keyboard.down('KeyJ');
  await a.waitForTimeout(60);
  await a.screenshot({ path: `${SHOTS}/5-punch.png` });
  await a.keyboard.up('KeyJ');

  // Map shows both visited rooms.
  expect((await state(a)).visited).toEqual(expect.arrayContaining([home, (await state(a)).room]));
  await a.keyboard.press('KeyM');
  await expect(a.locator('#map')).toBeVisible();
  await a.screenshot({ path: `${SHOTS}/6-map.png` });
  await a.keyboard.press('KeyM');

  // The bag explains how traps are made.
  await a.keyboard.press('Tab');
  await expect(a.locator('#bag')).toBeVisible();
  await expect(a.locator('#bag')).toContainText('Make a trap');
  await expect(a.locator('#bag')).toContainText('2 parts 85');
  await a.screenshot({ path: `${SHOTS}/7-crafting.png` });
  await a.keyboard.press('Tab');
  await expect(a.locator('#bag')).toBeHidden();

  // A third spy opens the same link mid-match and drops straight in.
  const c = await (await browser.newContext()).newPage();
  await c.goto(`/?m=${code}`);
  await expect(c.locator('#join-code')).toHaveValue(code);
  await c.click('#join');
  await expect.poll(async () => (await state(c)).phase, { timeout: 15000 }).toBe('playing');
  await expect.poll(async () => (await state(c)).server).not.toBeNull();
  await c.screenshot({ path: `${SHOTS}/8-third-spy.png` });
});
