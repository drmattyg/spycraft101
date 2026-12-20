import {
  PROTOCOL_VERSION,
  TUNING,
  type EntityState,
  type InputCommand,
  type SnapshotMsg,
  type Vec3,
} from '@spycraft/shared';
import { InputController } from './input/input.ts';
import { GameSocket } from './net/socket.ts';
import { GameScene } from './render/scene.ts';
import { buildStamp, startScreen, waitingRoom } from './ui/lobby.ts';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLElement;
const hud = document.getElementById('hud') as HTMLElement;

/** Read-only state for debugging and the browser smoke test. */
interface DebugState {
  phase: 'connecting' | 'start' | 'lobby' | 'playing' | 'disconnected';
  playerId: string;
  code: string;
  self: Vec3 | null;
  others: EntityState[];
  webgl: boolean;
}
const debug: DebugState = {
  phase: 'connecting',
  playerId: '',
  code: '',
  self: null,
  others: [],
  webgl: false,
};
(window as unknown as { __spycraft: DebugState }).__spycraft = debug;

const socket = new GameSocket();
const input = new InputController(canvas);
let scene: GameScene | null = null;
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
      debug.phase = 'playing';
      ui.replaceChildren();
      input.actions.yaw = msg.you.yaw;
      self = { ...msg.you.pos };
      target = { ...msg.you.pos };
      try {
        scene = new GameScene(canvas);
        scene.buildRoom(msg.room);
        debug.webgl = true;
      } catch (e) {
        console.error('WebGL unavailable', e);
        hud.textContent = 'WebGL is not available in this browser.';
      }
      hud.hidden = false;
      document.body.append(
        Object.assign(document.createElement('div'), { className: 'crosshair' }),
      );
      hint = Object.assign(document.createElement('div'), {
        className: 'hint',
        textContent: 'Click to look around. WASD to move.',
      });
      document.body.append(hint);
      lastFrame = performance.now();
      requestAnimationFrame(frame);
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
let target: Vec3 = { x: 0, y: 0, z: 0 };
let others: EntityState[] = [];
let seq = 0;
let acc = 0;
let lastFrame = 0;
let ping = 0;
let hint: HTMLElement | null = null;
const STEP_MS = 1000 / TUNING.net.moveStepHz;

function onSnapshot(s: SnapshotMsg): void {
  // No client prediction yet (phase 1.2): ease toward the server's position.
  target = s.you.pos;
  others = s.others;
  debug.self = s.you.pos;
  debug.others = s.others;
}

setInterval(() => {
  if (debug.phase === 'playing') socket.send({ t: 'ping', clientTime: performance.now() });
}, 2000);

function frame(now: number): void {
  const dt = Math.min(now - lastFrame, 250);
  lastFrame = now;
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

  const k = 1 - Math.exp(-dt / 60);
  self = {
    x: self.x + (target.x - self.x) * k,
    y: self.y + (target.y - self.y) * k,
    z: self.z + (target.z - self.z) * k,
  };
  if (hint && input.pointerLocked) {
    hint.remove();
    hint = null;
  }
  hud.textContent = `match ${debug.code}  ping ${ping}ms  ${others.length ? 'opponent in sight' : ''}`;
  scene?.setOthers(others, k);
  scene?.render(self, input.actions.yaw);
  if (debug.phase === 'playing') requestAnimationFrame(frame);
}
