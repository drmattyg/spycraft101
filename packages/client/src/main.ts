import {
  PROTOCOL_VERSION,
  ROOF_INDEX,
  TUNING,
  findDoorInReach,
  generateBuilding,
  roomAt,
  type Building,
  type EntityState,
  type InputCommand,
  type MoverState,
  type SnapshotMsg,
  type Vec3,
} from '@spycraft/shared';
import { InputController } from './input/input.ts';
import { GameSocket } from './net/socket.ts';
import { GameScene } from './render/scene.ts';
import { buildStamp, startScreen, waitingRoom } from './ui/lobby.ts';
import { MapView } from './ui/map.ts';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLElement;
const hud = document.getElementById('hud') as HTMLElement;

/** Read-only state for debugging and the browser smoke test. */
interface DebugState {
  phase: 'connecting' | 'start' | 'lobby' | 'playing' | 'disconnected';
  playerId: string;
  code: string;
  self: MoverState | null;
  room: number;
  visited: number[];
  others: EntityState[];
  webgl: boolean;
}
const debug: DebugState = {
  phase: 'connecting',
  playerId: '',
  code: '',
  self: null,
  room: -1,
  visited: [],
  others: [],
  webgl: false,
};
(window as unknown as { __spycraft: DebugState }).__spycraft = debug;

const socket = new GameSocket();
const input = new InputController(canvas);
let scene: GameScene | null = null;
let building: Building | null = null;
let map: MapView | null = null;
let showError: (m: string) => void = () => {};

const presetCode = new URLSearchParams(location.search).get('m')?.toUpperCase() ?? '';

socket.onOpen(() => socket.send({ t: 'hello', protocol: PROTOCOL_VERSION }));
socket.onClose(() => {
  debug.phase = 'disconnected';
  ui.replaceChildren(
    Object.assign(document.createElement('div'), {
      className: 'panel',
      textContent: 'Disconnected from server. Reload to play again.',
    }),
  );
});

socket.onMessage((msg) => {
  switch (msg.t) {
    case 'welcome':
      debug.playerId = msg.playerId;
      debug.phase = 'start';
      document.body.append(buildStamp(msg.build));
      showError = startScreen(ui, presetCode, {
        onCreate: (avatar, solo) => socket.send({ t: 'createMatch', avatar, solo }),
        onJoin: (code, avatar) => socket.send({ t: 'joinMatch', code, avatar }),
      });
      return;
    case 'error':
      showError(msg.message);
      return;
    case 'lobbyState':
      debug.phase = 'lobby';
      debug.code = msg.code;
      history.replaceState(null, '', msg.solo ? '/' : `/?m=${msg.code}`);
      waitingRoom(ui, msg, debug.playerId, () => socket.send({ t: 'ready' }));
      return;
    case 'matchStart':
      startMatch(msg.seed, msg.you.state);
      return;
    case 'snapshot':
      onSnapshot(msg);
      return;
    case 'pong':
      ping = Math.round(performance.now() - msg.clientTime);
      return;
  }
});

// ---- Playing ----
let self: Vec3 = { x: 0, y: 0, z: 0 };
let server: MoverState | null = null;
let others: EntityState[] = [];
const doorOpen: boolean[] = [];
let seq = 0;
let acc = 0;
let lastFrame = 0;
let ping = 0;
let hint: HTMLElement | null = null;
const STEP_MS = 1000 / TUNING.net.moveStepHz;

function startMatch(seed: number, state: MoverState): void {
  debug.phase = 'playing';
  ui.replaceChildren();
  building = generateBuilding(seed);
  input.actions.yaw = state.yaw;
  server = state;
  self = { ...state.pos };
  try {
    scene = new GameScene(canvas);
    scene.buildBuilding(building);
    debug.webgl = true;
  } catch (e) {
    console.error('WebGL unavailable', e);
    hud.textContent = 'WebGL is not available in this browser.';
  }
  map = new MapView(building);
  document.body.append(map.el);
  hud.hidden = false;
  document.body.append(Object.assign(document.createElement('div'), { className: 'crosshair' }));
  hint = Object.assign(document.createElement('div'), {
    className: 'hint',
    textContent: 'Click to look around. WASD move, Space jump, E open doors, M map.',
  });
  document.body.append(hint);
  lastFrame = performance.now();
  requestAnimationFrame(frame);
}

function onSnapshot(s: SnapshotMsg): void {
  // No client prediction yet (phase 1.2): ease toward the server's position.
  server = s.you;
  others = s.others;
  for (const d of s.doors) {
    if (doorOpen[d.id] !== d.open) {
      doorOpen[d.id] = d.open;
      scene?.setDoorOpen(d.id, d.open);
    }
  }
  debug.self = s.you;
  debug.others = s.others;
}

setInterval(() => {
  if (debug.phase === 'playing') socket.send({ t: 'ping', clientTime: performance.now() });
}, 2000);

/** Your room, rooms through open doors, and rooms joined by a ladder. */
function visibleRooms(b: Building, room: number): Set<number> {
  const out = new Set([room]);
  for (const d of b.doors) {
    if (!doorOpen[d.id]) continue;
    if (d.a === room) out.add(d.b);
    if (d.b === room) out.add(d.a);
  }
  for (const l of b.ladders) {
    if (l.from === room) out.add(l.to);
    if (l.to === room) out.add(l.from);
  }
  return out;
}

const ROOM_LABELS = 'ABC';
function roomLabel(b: Building, room: number): string {
  if (room === ROOF_INDEX) return 'Roof';
  const r = b.rooms[room];
  return r ? `Floor ${r.floor + 1}, room ${ROOM_LABELS[r.ix]}${r.iz + 1}` : '';
}

function frame(now: number): void {
  const dt = Math.min(now - lastFrame, 250);
  lastFrame = now;
  for (const p of input.poll(dt / 1000)) {
    if (p === 'use') socket.send({ t: 'action', kind: 'use' });
    if (p === 'map') map?.toggle();
  }
  acc += dt;
  const cmds: InputCommand[] = [];
  while (acc >= STEP_MS) {
    acc -= STEP_MS;
    const a = input.actions;
    cmds.push({
      seq: ++seq,
      moveX: a.moveX,
      moveZ: a.moveZ,
      yaw: a.yaw,
      pitch: 0,
      buttons: a.buttons,
    });
  }
  if (cmds.length) socket.send({ t: 'input', cmds });

  const target = server?.pos ?? self;
  const k = 1 - Math.exp(-dt / 50);
  self = {
    x: self.x + (target.x - self.x) * k,
    y: self.y + (target.y - self.y) * k,
    z: self.z + (target.z - self.z) * k,
  };
  if (hint && input.pointerLocked) {
    hint.remove();
    hint = null;
  }
  const b = building!;
  const room = roomAt(target);
  if (room >= 0 && room !== ROOF_INDEX) map?.visited.add(room);
  debug.room = room;
  debug.visited = [...(map?.visited ?? [])];
  const door = server ? findDoorInReach(b, { ...server, yaw: input.actions.yaw }) : null;
  const prompt = door ? `  [E] ${doorOpen[door.id] ? 'close' : 'open'} door` : '';
  hud.textContent = `${roomLabel(b, room)}  ping ${ping}ms${prompt}`;
  if (map?.open) map.draw(target, input.actions.yaw, room);
  scene?.setVisibleRooms(visibleRooms(b, room));
  scene?.setOthers(others, k);
  scene?.render(self, input.actions.yaw);
  if (debug.phase === 'playing') requestAnimationFrame(frame);
}
