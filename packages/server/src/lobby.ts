import { randomInt } from 'node:crypto';
import { TUNING } from '@spycraft/shared';
import { Match } from './match.ts';

/** Owns every live match, keyed by its short join code. */
export class Lobby {
  private readonly matches = new Map<string, Match>();

  create(solo: boolean, seeds: { seed?: number; itemSeed?: number } = {}, timerMinutes = 0): Match {
    const code = this.newCode();
    const fresh = () => ({ seed: randomInt(2 ** 31), itemSeed: randomInt(2 ** 31) });
    const first = fresh();
    const match = new Match(
      code,
      solo,
      seeds.seed ?? first.seed,
      seeds.itemSeed ?? first.itemSeed,
      timerMinutes,
      fresh,
      () => this.matches.delete(code),
    );
    this.matches.set(code, match);
    return match;
  }

  get(code: string): Match | undefined {
    return this.matches.get(code);
  }

  all(): Match[] {
    return [...this.matches.values()];
  }

  get size(): number {
    return this.matches.size;
  }

  closeAll(): void {
    for (const m of [...this.matches.values()]) m.close();
  }

  private newCode(): string {
    const { codeAlphabet, codeLength } = TUNING.lobby;
    for (;;) {
      let code = '';
      for (let i = 0; i < codeLength; i++) code += codeAlphabet[randomInt(codeAlphabet.length)];
      if (!this.matches.has(code)) return code;
    }
  }
}
