import { describe, expect, it } from 'vitest';
import { decodeClientMessage, encode } from './codec.ts';

describe('decodeClientMessage', () => {
  it('round-trips valid messages', () => {
    const msg = { t: 'createMatch', avatar: 'ginger', solo: true } as const;
    expect(decodeClientMessage(encode(msg))).toEqual(msg);
  });

  it('rejects garbage', () => {
    expect(decodeClientMessage('not json')).toBeNull();
    expect(decodeClientMessage('[]')).toBeNull();
    expect(decodeClientMessage('{"t":"nope"}')).toBeNull();
    expect(decodeClientMessage('{"t":"createMatch","avatar":"bond"}')).toBeNull();
  });

  it('normalises join codes and sanitises inputs', () => {
    expect(decodeClientMessage('{"t":"joinMatch","code":"abcd","avatar":"walther"}')).toEqual({
      t: 'joinMatch',
      code: 'ABCD',
      avatar: 'walther',
    });
    const m = decodeClientMessage('{"t":"input","cmds":[{"seq":1,"moveX":9},5]}');
    expect(m).toEqual({
      t: 'input',
      cmds: [{ seq: 1, moveX: 1, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }],
    });
  });
});
