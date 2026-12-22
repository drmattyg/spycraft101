import { devices, expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screenshots';

const phase = (p: Page) =>
  p.evaluate(() => (window as unknown as { __spycraft: { phase: string } }).__spycraft.phase);
const send = (p: Page, m: object) =>
  p.evaluate((m) => (window as unknown as { __send: (m: object) => void }).__send(m), m);

test('iPad: the hotbar switches guns, the bag crafts a trap from picked parts', async ({
  browser,
}) => {
  const ipad = devices['iPad Pro 11 landscape'];
  const ctx = await browser.newContext({ ...ipad });
  const p = await ctx.newPage();
  await p.goto('/');
  await p.tap('#solo');
  await p.tap('#ready');
  await expect.poll(() => phase(p), { timeout: 15000 }).toBe('playing');
  for (const kind of ['handgun', 'rpg', 'explosive', 'battery', 'string', 'lockpick'])
    await send(p, { t: 'debugGive', kind });
  await expect(p.locator('#toast')).toContainText('Lockpick');
  await expect(p.locator('#hotbar .tile')).toHaveCount(4); // fists, handgun, RPG, bag

  // Tap the RPG on the hotbar to hold it.
  await p.tap('#hotbar .tile[data-slot="3"]');
  await expect(p.locator('#hud')).toContainText('RPG (2)');
  await p.screenshot({ path: `${SHOTS}/bag-1-hotbar.png` });

  // Open the bag, pick the explosive and the battery, craft a nasty trap.
  await p.tap('#hotbar .bagbutton');
  await expect(p.locator('#bag')).toBeVisible();
  await p.tap('#bag .tile:has-text("Plastic explosive")');
  await expect(p.locator('#bag .craftbar')).toContainText('Add one or two more parts');
  await p.tap('#bag .tile:has-text("Battery")');
  await expect(p.locator('#bag .craftbar')).toContainText('Makes a Nasty trap: 85 damage');
  await p.screenshot({ path: `${SHOTS}/bag-2-picked.png` });
  await p.tap('#bag .craftbar .craft');
  await expect(p.locator('#bag .tile:has-text("Nasty trap")')).toHaveClass(/selected/);
  await expect(p.locator('#bag .tile:has-text("Plastic explosive")')).toHaveCount(0);
  await p.screenshot({ path: `${SHOTS}/bag-3-crafted.png` });
  await p.tap('#bag .close');
  await expect(p.locator('#bag')).toBeHidden();

  // The mcguffin detector shows a compass at the top of the screen.
  await send(p, { t: 'debugGive', kind: 'mcguffinDetector' });
  await expect(p.locator('#compass')).toBeVisible();
  await expect(p.locator('#compass')).toContainText(/mcguffin \d+ m/);
  await p.screenshot({ path: `${SHOTS}/bag-4-detector.png` });

  // On a phone the map covers the MAP button: tapping the map closes it.
  await p.tap('#touch button:has-text("MAP")');
  await expect(p.locator('#map')).toBeVisible();
  await p.screenshot({ path: `${SHOTS}/bag-5-map.png` });
  await p.tap('#map');
  await expect(p.locator('#map')).toBeHidden();
  await ctx.close();
});
