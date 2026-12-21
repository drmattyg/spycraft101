import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screenshots';

const phase = (p: Page) =>
  p.evaluate(() => (window as unknown as { __spycraft: { phase: string } }).__spycraft.phase);
const send = (p: Page, m: object) =>
  p.evaluate((m) => (window as unknown as { __send: (m: object) => void }).__send(m), m);

test('picks a lock and tries to disarm: the overlay shows the rings, X stops', async ({
  browser,
}) => {
  const p = await (await browser.newContext()).newPage();
  await p.goto('/');
  await p.click('#solo');
  await p.click('#ready');
  await expect.poll(() => phase(p), { timeout: 15000 }).toBe('playing');
  // The smoke server runs in test mode, so it hands out items.
  await send(p, { t: 'debugGive', kind: 'key' });
  await send(p, { t: 'debugGive', kind: 'lockpick' });
  await expect(p.locator('#toast')).toContainText('Lockpick');

  // Spawn faces a door: walk up to it.
  await p.keyboard.down('KeyW');
  await expect(p.locator('#prompt')).toContainText(/door/, { timeout: 5000 });
  await p.keyboard.up('KeyW');
  // Let the server catch up with where we stopped, so it agrees we face the door.
  await expect
    .poll(async () => {
      const s = await p.evaluate(
        () =>
          (
            window as unknown as {
              __spycraft: {
                self: { pos: { x: number; z: number } };
                server: { pos: { x: number; z: number } };
              };
            }
          ).__spycraft,
      );
      return Math.hypot(s.self.pos.x - s.server.pos.x, s.self.pos.z - s.server.pos.z);
    })
    .toBeLessThan(0.01);
  // Lock it with the key if it is not locked already.
  await expect(async () => {
    if (/open door/.test((await p.locator('#prompt').textContent()) ?? '')) {
      await p.keyboard.press('KeyF');
    }
    await expect(p.locator('#prompt')).toContainText('[E] pick the lock', { timeout: 1000 });
  }).toPass({ timeout: 8000 });
  await p.keyboard.press('KeyE');
  await expect(p.locator('#pick')).toBeVisible();
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${SHOTS}/8-lockpick.png` });
  await p.keyboard.press('KeyX');
  await expect(p.locator('#pick')).toBeHidden();

  // Snippers: R at the same door plays the disarm version.
  await send(p, { t: 'debugGive', kind: 'snippers' });
  await expect(p.locator('#prompt')).toContainText('[R] disarm');
  await p.keyboard.press('KeyR');
  await expect(p.locator('#pick')).toBeVisible();
  await expect(p.locator('#prompt')).toContainText('One miss sets it off');
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${SHOTS}/9-disarm.png` });
  await p.keyboard.press('KeyX');
  await expect(p.locator('#pick')).toBeHidden();
});
