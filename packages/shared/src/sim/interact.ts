import { TUNING } from '../content/tuning.ts';
import { doorsOfRoom, roomAt, type Building, type DoorInfo } from '../world/building.ts';
import { forwardOf, type MoverState } from './movement.ts';

/** The door a player at this state would use: in their room, within reach, roughly in front. */
export function findDoorInReach(b: Building, s: MoverState): DoorInfo | null {
  const f = forwardOf(s.yaw);
  let best: DoorInfo | null = null;
  let bestDist = Infinity;
  for (const d of doorsOfRoom(b, roomAt(s.pos))) {
    // Nearest point of the doorway to the player, horizontally.
    const nx = Math.max(d.box.min.x, Math.min(s.pos.x, d.box.max.x));
    const nz = Math.max(d.box.min.z, Math.min(s.pos.z, d.box.max.z));
    const dist = Math.hypot(nx - s.pos.x, nz - s.pos.z);
    if (dist > TUNING.player.reach || Math.abs(s.pos.y - d.box.min.y) > 1) continue;
    const cx = (d.box.min.x + d.box.max.x) / 2 - s.pos.x;
    const cz = (d.box.min.z + d.box.max.z) / 2 - s.pos.z;
    const cl = Math.hypot(cx, cz) || 1;
    if ((cx * f.x + cz * f.z) / cl < TUNING.player.aimCone) continue;
    if (dist < bestDist) {
      best = d;
      bestDist = dist;
    }
  }
  return best;
}
