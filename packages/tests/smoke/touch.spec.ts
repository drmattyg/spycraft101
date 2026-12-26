import { devices, expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screenshots';

interface DebugState {
  phase: string;
  self: { pos: { x: number; z: number }; yaw: number } | null;
}
const state = (p: Page) =>
  p.evaluate(() => (window as unknown as { __spycraft: DebugState }).__spycraft);

/** Sends a touch event at a point, to whatever element is there. */
async function touch(p: Page, type: string, id: number, x: number, y: number): Promise<void> {
  await p.evaluate(
    ({ type, id, x, y }) => {
      const target = document.elementFromPoint(x, y)!;
      const t = new Touch({ identifier: id, target, clientX: x, clientY: y });
      const list = type === 'touchend' ? [] : [t];
      target.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches: list,
          targetTouches: list,
          changedTouches: [t],
        }),
      );
    },
    { type, id, x, y },
  );
}

test('plays solo on an iPhone with the on-screen controls', async ({ browser }) => {
  const iphone = devices['iPhone 15'];
  const ctx = await browser.newContext({
    ...iphone,
    // Landscape.
    viewport: { width: iphone.viewport.height, height: iphone.viewport.width },
  });
  const p = await ctx.newPage();
  await p.goto('/');
  await p.tap('#solo');
  await p.tap('#ready');
  await expect.poll(async () => (await state(p)).phase, { timeout: 15000 }).toBe('playing');
  await expect(p.locator('#touch')).toBeVisible();
  await expect(p.locator('#touch .fire')).toBeVisible();
  const start = (await state(p)).self!;

  // Left thumb pushes forward: the spy walks.
  await touch(p, 'touchstart', 1, 120, 250);
  await touch(p, 'touchmove', 1, 120, 190);
  await expect
    .poll(async () => {
      const now = (await state(p)).self!.pos;
      return Math.hypot(now.x - start.pos.x, now.z - start.pos.z);
    })
    .toBeGreaterThan(0.5);
  await p.screenshot({ path: `${SHOTS}/touch-1-walk.png` });
  await touch(p, 'touchend', 1, 120, 190);

  // Dragging on the right half turns.
  await touch(p, 'touchstart', 2, 500, 200);
  await touch(p, 'touchmove', 2, 560, 200);
  await touch(p, 'touchend', 2, 560, 200);
  await expect.poll(async () => (await state(p)).self!.yaw).not.toBeCloseTo(start.yaw, 2);

  // The 🎒 on the hotbar opens the bag; ? shows the controls.
  await p.tap('#hotbar .bagbutton');
  await expect(p.locator('#bag')).toBeVisible();
  await p.screenshot({ path: `${SHOTS}/touch-2-bag.png` });
  // The bag's own ✕ closes it (it sits above the touch layer).
  const close = (await p.locator('#bag .close').boundingBox())!;
  const at = { x: close.x + close.width / 2, y: close.y + close.height / 2 };
  expect(await p.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className, at)).toBe(
    'close',
  );
  await p.tap('#bag .close');
  await expect(p.locator('#bag')).toBeHidden();

  // Messages stay small, in a column on the left (Matt: they covered the whole iPhone screen).
  for (const kind of ['bearTrap', 'proxMine', 'scanner'])
    await p.evaluate((m) => (window as unknown as { __send: (m: object) => void }).__send(m), {
      t: 'debugGive',
      kind,
    });
  await expect(p.locator('#toast')).toContainText('scanner');
  await p.tap('#touch button:has-text("TRAP")');
  await expect(p.locator('#feed > div').first()).toBeVisible();
  const vw = p.viewportSize()!.width;
  for (const sel of ['#toast', '#feed']) {
    const box = (await p.locator(sel).boundingBox())!;
    expect(box.x + box.width).toBeLessThan(vw * 0.45);
  }
  await p.screenshot({ path: `${SHOTS}/touch-3-messages.png` });
  await ctx.close();
});
