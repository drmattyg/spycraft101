import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screenshots';

interface DebugState {
  phase: string;
  code: string;
  self: { pos: { x: number; y: number; z: number } } | null;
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

  await a.goto('/');
  await expect(a.locator('#build')).toHaveText('build smoke');
  await a.screenshot({ path: `${SHOTS}/1-title.png` });

  await a.click('#create');
  const code = (await a.locator('#match-code').textContent())!.trim();
  expect(code).toMatch(/^[A-Z]{4}$/);

  await b.goto(`/?m=${code}`);
  await expect(b.locator('#join-code')).toHaveValue(code);
  await b.click('#avatar-ginger');
  await b.click('#join');
  await expect(a.locator('.players li')).toHaveCount(2);
  await a.screenshot({ path: `${SHOTS}/2-lobby.png` });

  await a.click('#ready');
  await b.click('#ready');
  await expect.poll(async () => (await state(a)).phase).toBe('playing');
  await expect.poll(async () => (await state(b)).phase).toBe('playing');
  await expect.poll(async () => (await state(b)).others.length).toBe(1);

  const before = (await state(b)).others[0]!.pos;
  await b.screenshot({ path: `${SHOTS}/3-spawn.png` });

  // A spawns facing a door: walk up to it; B should see A move.
  await a.keyboard.down('KeyW');
  await a.waitForTimeout(1000);
  await a.keyboard.up('KeyW');
  await expect
    .poll(async () => {
      const now = (await state(b)).others[0]!.pos;
      return Math.hypot(now.x - before.x, now.z - before.z);
    })
    .toBeGreaterThan(1);

  // Jump.
  await b.keyboard.down('Space');
  await expect.poll(async () => (await state(b)).self!.pos.y).toBeGreaterThan(0.3);
  await b.keyboard.up('Space');

  const webgl = (await state(a)).webgl && (await state(b)).webgl;
  test.info().annotations.push({ type: 'webgl', description: String(webgl) });

  // Open the door and walk through into the next room.
  const home = (await state(a)).room;
  await expect(a.locator('#hud')).toContainText('[E] open door');
  await a.keyboard.press('KeyE');
  await expect(a.locator('#hud')).toContainText('[E] close door');
  await a.waitForTimeout(300);
  await a.screenshot({ path: `${SHOTS}/4-door-open.png` });
  await a.keyboard.down('KeyW');
  await expect.poll(async () => (await state(a)).room).not.toBe(home);
  await a.waitForTimeout(400);
  await a.keyboard.up('KeyW');

  // Map shows both visited rooms.
  expect((await state(a)).visited).toEqual(expect.arrayContaining([home, (await state(a)).room]));
  await a.keyboard.press('KeyM');
  await expect(a.locator('#map')).toBeVisible();
  await a.screenshot({ path: `${SHOTS}/5-map.png` });
});
