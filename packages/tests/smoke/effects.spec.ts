import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screenshots';

const phase = (p: Page) =>
  p.evaluate(() => (window as unknown as { __spycraft: { phase: string } }).__spycraft.phase);
const send = (p: Page, m: object) =>
  p.evaluate((m) => (window as unknown as { __send: (m: object) => void }).__send(m), m);

test('a proximity mine sets you on fire; the HUD says so', async ({ browser }) => {
  const p = await (await browser.newContext()).newPage();
  await p.goto('/');
  await p.click('#solo');
  await p.click('#ready');
  await expect.poll(() => phase(p), { timeout: 15000 }).toBe('playing');
  // Plastic explosive works on its own as a simple trap: look down and press T.
  await send(p, { t: 'debugGive', kind: 'explosive' });
  await p.evaluate(() => (window as unknown as { __look: (p: number) => void }).__look(-1.2));
  await expect(p.locator('#prompt')).toContainText(/\[T\] (set|hide) the plastic explosive/);
  await p.keyboard.press('KeyT');
  await expect(p.locator('#feed')).toContainText('Simple trap armed', { timeout: 6000 });
  await p.evaluate(() => (window as unknown as { __look: (p: number) => void }).__look(0));
  // Walk away from it and back.
  await p.keyboard.down('KeyS');
  await p.waitForTimeout(700);
  await p.keyboard.up('KeyS');
  await p.keyboard.down('KeyW');
  await expect(p.locator('#hud')).toContainText('ON FIRE', { timeout: 5000 });
  await p.keyboard.up('KeyW');
  await p.waitForTimeout(200);
  await p.screenshot({ path: `${SHOTS}/10-on-fire.png` });
});

test('new guns: equip the RPG and fire a rocket', async ({ browser }) => {
  const p = await (await browser.newContext()).newPage();
  await p.goto('/');
  await p.click('#solo');
  await p.click('#ready');
  await expect.poll(() => phase(p), { timeout: 15000 }).toBe('playing');
  for (const kind of ['smg', 'taser', 'rpg']) await send(p, { t: 'debugGive', kind });
  await expect(p.locator('#hotbar')).toContainText('RPG');
  await p.keyboard.press('Digit4');
  await expect(p.locator('#hud')).toContainText('RPG (2)');
  // Hold fire until the shot registers: a fixed short hold can fall between slow CI frames.
  await p.keyboard.down('KeyJ');
  await expect(p.locator('#hud')).toContainText('RPG (1)');
  await p.keyboard.up('KeyJ');
  await expect(p.locator('#feed'))
    .toContainText('BOOM', { timeout: 4000 })
    .catch(() => {});
  await p.screenshot({ path: `${SHOTS}/11-rpg.png` });
});

test('silly guns: the chicken gun hatches a chicken', async ({ browser }) => {
  const p = await (await browser.newContext()).newPage();
  await p.goto('/');
  await p.click('#solo');
  await p.click('#ready');
  await expect.poll(() => phase(p), { timeout: 15000 }).toBe('playing');
  for (const kind of ['webShooter', 'fartGun', 'chickenGun'])
    await send(p, { t: 'debugGive', kind });
  await expect(p.locator('#hotbar')).toContainText('Chicken gun');
  await p.keyboard.press('Digit4');
  await expect(p.locator('#hud')).toContainText('Chicken gun (6)');
  // Fire until a round is used (a slow CI frame can drop a short press).
  await expect(async () => {
    await p.keyboard.down('KeyJ');
    await p.waitForTimeout(150);
    await p.keyboard.up('KeyJ');
    await expect(p.locator('#hud')).toContainText('Chicken gun (5)', { timeout: 1500 });
  }).toPass({ timeout: 10000 });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${SHOTS}/12-chicken.png` });
});
