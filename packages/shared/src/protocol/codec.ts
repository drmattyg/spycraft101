import { isAvatarId } from '../content/avatars.ts';
import { isItemKind } from '../content/items.ts';
import { TUNING } from '../content/tuning.ts';
import { sanitizeInput, type InputCommand } from '../sim/movement.ts';
import type { ClientMessage, ServerMessage } from './messages.ts';

/**
 * JSON for now. Everything goes through these functions so a binary format
 * can replace it later without touching callers.
 */
export function encode(msg: ClientMessage | ServerMessage): string {
  return JSON.stringify(msg);
}

export function decodeServerMessage(data: string): ServerMessage {
  return JSON.parse(data) as ServerMessage;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Parses and validates untrusted client data. Returns null for anything malformed. */
export function decodeClientMessage(data: string): ClientMessage | null {
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isObj(raw)) return null;
  switch (raw.t) {
    case 'hello':
      if (typeof raw.protocol !== 'number') return null;
      return typeof raw.token === 'string' && raw.token.length <= 64
        ? { t: 'hello', protocol: raw.protocol, token: raw.token }
        : { t: 'hello', protocol: raw.protocol };
    case 'createMatch':
      if (!isAvatarId(raw.avatar)) return null;
      return {
        t: 'createMatch',
        avatar: raw.avatar,
        solo: raw.solo === true,
        ...(Number.isInteger(raw.seed) ? { seed: raw.seed as number } : {}),
        ...(Number.isInteger(raw.itemSeed) ? { itemSeed: raw.itemSeed as number } : {}),
        ...(Number.isInteger(raw.timerMinutes)
          ? {
              timerMinutes: Math.max(
                0,
                Math.min(TUNING.win.maxTimerMinutes, raw.timerMinutes as number),
              ),
            }
          : {}),
      };
    case 'joinMatch':
      return typeof raw.code === 'string' && isAvatarId(raw.avatar)
        ? { t: 'joinMatch', code: raw.code.toUpperCase().slice(0, 8), avatar: raw.avatar }
        : null;
    case 'ready':
      return { t: 'ready' };
    case 'rematch':
      return { t: 'rematch' };
    case 'debugTeleport': {
      const p = raw.pos;
      if (!isObj(p) || ![p.x, p.y, p.z].every((v) => typeof v === 'number' && Number.isFinite(v)))
        return null;
      return { t: 'debugTeleport', pos: { x: p.x as number, y: p.y as number, z: p.z as number } };
    }
    case 'input': {
      if (!Array.isArray(raw.cmds)) return null;
      const cmds: InputCommand[] = raw.cmds
        .slice(-TUNING.net.maxQueuedInputs)
        .filter(isObj)
        .map((c) => sanitizeInput(c as Partial<InputCommand>));
      return { t: 'input', cmds };
    }
    case 'action':
      if (
        raw.kind === 'use' ||
        raw.kind === 'useKey' ||
        raw.kind === 'useScanner' ||
        raw.kind === 'disarm' ||
        raw.kind === 'cancelPlacement' ||
        raw.kind === 'cancelBusy'
      ) {
        return { t: 'action', kind: raw.kind };
      }
      if (raw.kind === 'pickPress') {
        return typeof raw.time === 'number' && Number.isFinite(raw.time)
          ? { t: 'action', kind: 'pickPress', time: raw.time }
          : null;
      }
      if (raw.kind === 'craft') {
        const parts = raw.parts;
        return Array.isArray(parts) && parts.length <= 3 && parts.every(Number.isInteger)
          ? { t: 'action', kind: 'craft', parts: parts as number[] }
          : null;
      }
      if (raw.kind === 'placeTrap') {
        return Number.isInteger(raw.itemId)
          ? { t: 'action', kind: 'placeTrap', itemId: raw.itemId as number }
          : null;
      }
      if (raw.kind === 'equip') {
        const itemId = Number.isInteger(raw.itemId) ? (raw.itemId as number) : null;
        return { t: 'action', kind: 'equip', itemId };
      }
      return null;
    case 'debugGive':
      return isItemKind(raw.kind) ? { t: 'debugGive', kind: raw.kind } : null;
    case 'ping':
      return typeof raw.clientTime === 'number' ? { t: 'ping', clientTime: raw.clientTime } : null;
    default:
      return null;
  }
}
