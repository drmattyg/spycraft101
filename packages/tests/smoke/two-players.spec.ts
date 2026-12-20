import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screenshots';

interface DebugState {
  phase: string;
  code: string;
  self: { pos: { x: number; y: number; z: number } } | null;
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
  await expect.poll(async () => (await state(a)).phase).toBe('playing');
  await expect.poll(async () => (await state(b)).phase).toBe('playing');
  await expect.poll(async () => (await state(a)).server).not.toBeNull();
  // Opposite corners of the building: neither is sent the other's position.
  expect((await state(b)).others).toEqual([]);
  await b.screenshot({ path: `${SHOTS}/3-spawn.png` });

  // A spawns facing a door. With 150 ms round trip, prediction moves A at once,
  // well before the server has seen the input.
  const before = (await state(a)).self!.pos;
  await a.keyboard.down('KeyW');
  await a.waitForTimeout(80);
  const early = await state(a);
  expect(Math.hypot(early.self!.pos.x - before.x, early.self!.pos.z - before.z)).toBeGreaterThan(
    0.1,
  );
  expect(Math.hypot(early.server!.pos.x - before.x, early.server!.pos.z - before.z)).toBeLessThan(
    0.05,
  );
  await a.waitForTimeout(920);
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

  // Crafting panel lists the recipes and what is missing.
  await a.keyboard.press('Tab');
  await expect(a.locator('#craft')).toBeVisible();
  await expect(a.locator('#craft')).toContainText('Door gun');
  await expect(a.locator('#craft')).toContainText('Missing: String, Revolver');
  await a.screenshot({ path: `${SHOTS}/7-crafting.png` });
  await a.keyboard.press('Tab');
  await expect(a.locator('#craft')).toBeHidden();
});
