import { describe, expect, it } from 'vitest';
import { FURNITURE } from '../content/furniture.ts';
import type { FurnitureInfo } from './building.ts';
import { containerItemSpot } from './containers.ts';

function piece(kind: FurnitureInfo['kind'], facing: number): FurnitureInfo {
  const { w, h, d } = FURNITURE[kind].size;
  const sideways = Math.abs(Math.sin(facing)) > 0.5;
  const hx = (sideways ? d : w) / 2;
  const hz = (sideways ? w : d) / 2;
  return {
    id: 0,
    kind,
    room: 0,
    facing,
    box: { min: { x: 10 - hx, y: 2, z: 5 - hz }, max: { x: 10 + hx, y: 2 + h, z: 5 + hz } },
  };
}

describe('containerItemSpot', () => {
  it('puts drawer items in the slid-out top drawer', () => {
    const spot = FURNITURE.drawers.itemSpot;
    // Facing 0 looks towards -z.
    const p = containerItemSpot(piece('drawers', 0), 0, 1);
    expect(p.x).toBeCloseTo(10);
    expect(p.y).toBeCloseTo(2 + spot.up);
    expect(p.z).toBeCloseTo(5 - spot.out);
  });

  it('turns with the furniture and spreads items along its width', () => {
    const f = piece('drawers', Math.PI / 2);
    const a = containerItemSpot(f, 0, 2);
    const b = containerItemSpot(f, 1, 2);
    // Facing +90 degrees looks towards -x, so the row runs along z.
    expect(a.x).toBeCloseTo(10 - FURNITURE.drawers.itemSpot.out);
    expect(b.x).toBeCloseTo(a.x);
    expect(Math.abs(a.z - b.z)).toBeGreaterThan(0.1);
    expect(Math.abs(a.z - 5)).toBeLessThan(FURNITURE.drawers.itemSpot.width / 2);
  });

  it('keeps many items inside the row width', () => {
    const f = piece('painting', 0);
    const n = 6;
    const xs = Array.from({ length: n }, (_, i) => containerItemSpot(f, i, n).x);
    const span = Math.max(...xs) - Math.min(...xs);
    expect(span).toBeLessThanOrEqual(FURNITURE.painting.itemSpot.width);
  });
});
