import { describe, expect, it } from 'vitest';
import { COMPONENT_KINDS, matchSelection } from './recipes.ts';

describe('matching picked components to a recipe', () => {
  it('nothing picked makes nothing', () => {
    expect(matchSelection([])).toEqual({ t: 'none' });
  });

  it('an exact set names its recipe, in any order', () => {
    const m = matchSelection(['battery', 'explosive']);
    expect(m.t === 'exact' && m.recipe.id).toBe('proxMine');
    const snap = matchSelection(['springSnap']);
    expect(snap.t === 'exact' && snap.recipe.id).toBe('snap');
  });

  it('part of a recipe says what to add', () => {
    const m = matchSelection(['propaneTank']);
    expect(m.t).toBe('partial');
    if (m.t === 'partial') {
      expect(m.recipe.id).toBe('propane');
      expect(m.add).toEqual([{ kind: 'string', count: 1 }]);
    }
  });

  it('a mix no recipe uses makes nothing', () => {
    expect(matchSelection(['battery', 'string']).t).toBe('none');
    expect(matchSelection(['springSnap', 'springSnap']).t).toBe('none');
  });

  it('revolvers count as components', () => {
    expect(COMPONENT_KINDS.has('revolver')).toBe(true);
    expect(COMPONENT_KINDS.has('handgun')).toBe(false);
  });
});
