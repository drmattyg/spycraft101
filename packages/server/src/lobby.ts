import { randomInt } from 'node:crypto';
import { TUNING } from '@spycraft/shared';
import { Match } from './match.ts';

/** Owns every live match, keyed by its short join code. */
export class Lobby {
  private readonly matches = new Map<string, Match>();

  create(solo: boolean, seeds: { seed?: number; itemSeed?: number } = {}): Match {
    const code = this.newCode();
    const match = new Match(
      code,
      solo,
      seeds.seed ?? randomInt(2 ** 31),
      seeds.itemSeed ?? randomInt(2 ** 31),
      () => this.matches.delete(code),
    );
    this.matches.set(code, match);
    return match;
  }

  get(code: string): Match | undefined {
    return this.matches.get(code);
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
