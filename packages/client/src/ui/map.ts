import {
  ROOF_INDEX,
  ROOM_PITCH,
  TUNING,
  forwardOf,
  roomIndex,
  type Building,
  type Vec3,
} from '@spycraft/shared';

const NX = TUNING.building.gridX;
const NZ = TUNING.building.gridZ;
const LABEL = 18;
const CELL = 60;
const GAP = 4;
const PAD = 22;

/**
 * Three 3x3 floor grids side by side. Only visited rooms are filled in, with
 * their doors and ladders. The opponent is never shown.
 */
export class MapView {
  readonly el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  readonly visited = new Set<number>();
  private gridW = NX * CELL + (NX - 1) * GAP;
  private gridH = NZ * CELL + (NZ - 1) * GAP;

  constructor(private readonly building: Building) {
    const floors = TUNING.building.floors;
    this.el = document.createElement('canvas');
    this.el.id = 'map';
    // Floors stacked like the building: top floor at the top.
    this.el.width = this.gridW + PAD * 2;
    this.el.height = PAD + floors * (this.gridH + LABEL + PAD);
    this.el.hidden = true;
    this.ctx = this.el.getContext('2d')!;
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  toggle(): void {
    this.el.hidden = !this.el.hidden;
  }

  private cellOrigin(ix: number, iz: number, floor: number): [number, number] {
    const row = TUNING.building.floors - 1 - floor;
    const gy = PAD + row * (this.gridH + LABEL + PAD) + LABEL;
    return [PAD + ix * (CELL + GAP), gy + iz * (CELL + GAP)];
  }

  draw(self: Vec3, yaw: number, current: number): void {
    const c = this.ctx;
    const b = this.building;
    c.fillStyle = 'rgba(10,10,16,0.92)';
    c.fillRect(0, 0, this.el.width, this.el.height);
    c.font = '13px Courier New, monospace';
    c.textBaseline = 'top';
    for (let f = 0; f < TUNING.building.floors; f++) {
      const [gx, gy] = this.cellOrigin(0, 0, f);
      c.fillStyle = '#c9a227';
      const label =
        f === TUNING.building.floors - 1 && current === ROOF_INDEX
          ? 'Floor 3 / roof'
          : `Floor ${f + 1}`;
      c.fillText(label, gx, gy - LABEL + 2);
      for (let iz = 0; iz < NZ; iz++) {
        for (let ix = 0; ix < NX; ix++) {
          const [x, y] = this.cellOrigin(ix, iz, f);
          const seen = this.visited.has(roomIndex(ix, iz, f));
          c.fillStyle = seen ? '#4b5563' : '#1a1a24';
          c.fillRect(x, y, CELL, CELL);
          c.strokeStyle = '#2c2c3a';
          c.strokeRect(x + 0.5, y + 0.5, CELL - 1, CELL - 1);
        }
      }
    }
    // Doors known from visited rooms.
    c.fillStyle = '#c9a227';
    for (const d of b.doors) {
      if (!this.visited.has(d.a) && !this.visited.has(d.b)) continue;
      const ra = b.rooms[d.a]!;
      const rb = b.rooms[d.b]!;
      const [ax, ay] = this.cellOrigin(ra.ix, ra.iz, ra.floor);
      if (rb.ix > ra.ix) c.fillRect(ax + CELL - 2, ay + CELL / 2 - 6, GAP + 4, 12);
      else c.fillRect(ax + CELL / 2 - 6, ay + CELL - 2, 12, GAP + 4);
    }
    // Ladders: up arrow where you can climb, down arrow where there is a hole in the floor.
    c.fillStyle = '#e8e4d8';
    for (const l of b.ladders) {
      const from = b.rooms[l.from]!;
      if (this.visited.has(l.from)) {
        const [x, y] = this.cellOrigin(from.ix, from.iz, from.floor);
        c.fillText(l.to === ROOF_INDEX ? 'R' : '▲', x + 3, y + 3);
      }
      if (l.to !== ROOF_INDEX && this.visited.has(l.to)) {
        const to = b.rooms[l.to]!;
        const [x, y] = this.cellOrigin(to.ix, to.iz, to.floor);
        c.fillText('▼', x + 3, y + 3);
      }
    }
    // You.
    if (current >= 0) {
      const floor = current === ROOF_INDEX ? TUNING.building.floors - 1 : b.rooms[current]!.floor;
      const ix = Math.min(NX - 1, Math.max(0, Math.floor(self.x / ROOM_PITCH)));
      const iz = Math.min(NZ - 1, Math.max(0, Math.floor(self.z / ROOM_PITCH)));
      const [x, y] = this.cellOrigin(ix, iz, floor);
      const fx = ((self.x % ROOM_PITCH) / ROOM_PITCH) * CELL;
      const fz = ((self.z % ROOM_PITCH) / ROOM_PITCH) * CELL;
      const px = x + fx;
      const py = y + fz;
      const f = forwardOf(yaw);
      c.strokeStyle = '#ff6b5b';
      c.fillStyle = '#ff6b5b';
      c.beginPath();
      c.arc(px, py, 4, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.moveTo(px, py);
      c.lineTo(px + f.x * 10, py + f.z * 10);
      c.lineWidth = 2;
      c.stroke();
      c.lineWidth = 1;
    }
  }
}
