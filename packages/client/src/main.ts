import {
  InterpolationBuffer,
  PROTOCOL_VERSION,
  Predictor,
  ROOF_INDEX,
  TUNING,
  buildingCollision,
  BUTTON,
  FURNITURE,
  ITEMS,
  MCGUFFINS,
  isMcguffin,
  WEAPONS,
  findFurniture,
  ringAngle,
  trapName,
  trapParts,
  weaponOfItem,
  wrapAngle,
  findTarget,
  generateBuilding,
  roomAt,
  setDoorSolid,
  type AvatarId,
  type BoxCollisionWorld,
  type Building,
  type ClientMessage,
  type DoorState,
  type EntityState,
  type FloorItemState,
  type GameEvent,
  type InputCommand,
  type BagState,
  type Item,
  type SelfStatus,
  type SoundKind,
  type TrapState,
  type WeaponKind,
  type MoverState,
  type SnapshotMsg,
  type Vec3,
  type ItemKind,
  type EffectTimes,
  EFFECTS,
  EFFECT_KINDS,
  type McguffinState,
  type OpenContainerState,
  containerItemSpot,
} from '@spycraft/shared';
import { SoundBoard, type Sfx } from './audio/sfx.ts';
import { InputController } from './input/input.ts';
import { GameSocket } from './net/socket.ts';
import { GameScene } from './render/scene.ts';
import { buildStamp, endScreen, startScreen, waitingRoom } from './ui/lobby.ts';
import { MapView } from './ui/map.ts';
import { Bag, Hotbar, weaponSlots } from './ui/bag.ts';
import { icon } from './ui/icons.ts';
import { StatusFx } from './ui/status-fx.ts';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLElement;
const hud = document.getElementById('hud') as HTMLElement;

/** Read-only state for debugging and the browser smoke test. */
interface DebugState {
  phase: 'connecting' | 'start' | 'lobby' | 'playing' | 'ended' | 'reconnecting' | 'disconnected';
  playerId: string;
  code: string;
  self: MoverState | null;
  server: MoverState | null;
  pending: number;
  lastCorrection: number;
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
  server: null,
  pending: 0,
  lastCorrection: 0,
  room: -1,
  visited: [],
  others: [],
  webgl: false,
};
(window as unknown as { __spycraft: DebugState }).__spycraft = debug;

const socket = new GameSocket();
// Lets smoke tests send test-server messages (debugGive); a normal server ignores them.
(window as unknown as { __send: (m: ClientMessage) => void }).__send = (m) => socket.send(m);
const input = new InputController(canvas);
// Lets smoke tests look up or down without a captured mouse.
(window as unknown as { __look: (pitch: number) => void }).__look = (pitch) =>
  (input.actions.pitch = pitch);
(window as unknown as { __yaw: (yaw: number) => void }).__yaw = (yaw) => (input.actions.yaw = yaw);
const sfx = new SoundBoard();
if (input.touch) {
  document.body.classList.add('touch');
  document.body.append(
    Object.assign(document.createElement('div'), {
      id: 'rotate',
      textContent: 'Turn your phone sideways to play.',
    }),
  );
}
for (const ev of ['pointerdown', 'keydown'] as const)
  window.addEventListener(ev, () => sfx.unlock(), { capture: true });
let scene: GameScene | null = null;
let building: Building | null = null;
let map: MapView | null = null;
let showError: (m: string) => void = () => {};
let soloMatch = false;

const presetCode = new URLSearchParams(location.search).get('m')?.toUpperCase() ?? '';

const TOKEN_KEY = 'spycraft.token';
let reconnectDeadline = 0;

socket.onOpen(() => {
  const token = sessionStorage.getItem(TOKEN_KEY) ?? undefined;
  socket.send({ t: 'hello', protocol: PROTOCOL_VERSION, ...(token ? { token } : {}) });
});

function showPanel(text: string): void {
  ui.replaceChildren(
    Object.assign(document.createElement('div'), { className: 'panel', textContent: text }),
  );
}

/** A banner at the top for server notices mid-game (new version, match closed, a bug). */
function showNotice(text: string): void {
  document.querySelector('#notice')?.remove();
  const box = Object.assign(document.createElement('div'), { id: 'notice' });
  const reload = Object.assign(document.createElement('button'), { textContent: 'Reload' });
  reload.addEventListener('click', () => location.reload());
  box.append(Object.assign(document.createElement('span'), { textContent: text }), reload);
  document.body.append(box);
}

socket.onClose(() => {
  if (debug.phase === 'playing' || debug.phase === 'reconnecting') {
    if (debug.phase === 'playing')
      reconnectDeadline = performance.now() + TUNING.net.reconnectGraceMs;
    debug.phase = 'reconnecting';
    if (performance.now() < reconnectDeadline) {
      showPanel('Connection lost. Reconnecting…');
      setTimeout(() => socket.connect(), 2000);
      return;
    }
  }
  debug.phase = 'disconnected';
  showPanel(
    'Lost the connection to the server. It may have restarted for an update. Reload to play again.',
  );
});

let stamped = false;
socket.onMessage((msg) => {
  switch (msg.t) {
    case 'welcome':
      debug.playerId = msg.playerId;
      sessionStorage.setItem(TOKEN_KEY, msg.token);
      if (!stamped) document.body.append(buildStamp(msg.build));
      stamped = true;
      if (msg.resumed) return; // matchStart follows
      if (debug.phase === 'reconnecting') {
        debug.phase = 'disconnected';
        showPanel('The match is over or no longer exists. Reload to play again.');
        return;
      }
      debug.phase = 'start';
      showError = startScreen(ui, presetCode, {
        onCreate: (avatar, solo, timerMinutes) =>
          socket.send({ t: 'createMatch', avatar, solo, timerMinutes }),
        onJoin: (code, avatar) => socket.send({ t: 'joinMatch', code, avatar }),
      });
      return;
    case 'error':
      // On the title screen the form shows it; elsewhere a banner with a reload button.
      if (debug.phase === 'start') showError(msg.message);
      else showNotice(msg.message);
      return;
    case 'lobbyState':
      debug.phase = 'lobby';
      debug.code = msg.code;
      soloMatch = msg.solo;
      history.replaceState(null, '', msg.solo ? location.pathname : `?m=${msg.code}${lagParam()}`);
      waitingRoom(ui, msg, debug.playerId, () => socket.send({ t: 'ready' }));
      return;
    case 'matchStart':
      startMatch(msg.seed, msg.you.state, msg.ackSeq);
      return;
    case 'snapshot':
      onSnapshot(msg);
      return;
    case 'matchEnd':
      document.exitPointerLock?.();
      if (bag.open) bag.toggle();
      if (debug.phase !== 'ended' || !ui.querySelector('#end'))
        sfx.play(msg.winner === debug.playerId ? 'win' : 'lose');
      endScreen(ui, msg, debug.playerId, soloMatch, () => socket.send({ t: 'rematch' }));
      debug.phase = 'ended';
      return;
    case 'pong':
      ping = Math.round(performance.now() - msg.clientTime);
      return;
  }
});

function lagParam(): string {
  return socket.lagMs ? `&lag=${socket.lagMs}` : '';
}

// ---- Playing ----
let predictor: Predictor | null = null;
let collision: BoxCollisionWorld | null = null;
/** Visual offset left over from corrections, decayed to zero so snaps are smoothed. */
let correction: Vec3 = { x: 0, y: 0, z: 0 };
const remote = new Map<
  string,
  {
    avatar: AvatarId;
    buf: InterpolationBuffer;
    dead: boolean;
    weapon: WeaponKind;
    effects: EffectTimes;
  }
>();
/** Estimated (local seconds - server seconds). */
let clockOffset: number | null = null;
const doorStates: (DoorState | undefined)[] = [];
let inventory: Item[] = [];
let floorItems: FloorItemState[] = [];
let busy: SnapshotMsg['busy'] = null;
let me: SelfStatus = {
  hp: TUNING.combat.maxHp,
  dead: false,
  respawnIn: 0,
  equipped: null,
  snared: 0,
  effects: { burning: 0, stunned: 0, poisoned: 0, woozy: 0, webbed: 0 },
  placing: null,
  detector: null,
};
let traps: TrapState[] = [];
/** Local clock time (ms) the current lock picking started, or null. */
let pickStart: number | null = null;
let timeLeft: number | null = null;
/** Trap item T places next; falls back to the first trap in your bag. */
let selectedTrap: number | null = null;
let bags: BagState[] = [];
/** Local guess at weapon cooldown, only for instant recoil feedback. */
let localCooldown = 0;
/** Opened containers in view, and what is left in them. */
let openContainers: OpenContainerState[] = [];
/** Containers seen open this match, to play the opening sound once. */
const knownOpen = new Set<number>();
/** Containers opened within this many metres of you make a sound. */
const OPEN_SOUND_RANGE = 2.5;
let mcguffins: McguffinState[] = [];
let seq = 0;
let acc = 0;
let lastFrame = 0;
let ping = 0;
let hint: HTMLElement | null = null;
const STEP_MS = 1000 / TUNING.net.moveStepHz;

function startMatch(seed: number, state: MoverState, ackSeq: number): void {
  const resuming = building?.seed === seed && scene !== null;
  debug.phase = 'playing';
  ui.replaceChildren();
  seq = Math.max(seq, ackSeq);
  input.actions.yaw = state.yaw;
  input.actions.pitch = 0;
  remote.clear();
  clockOffset = null;
  if (resuming) {
    collision = buildingCollision(building!);
    doorStates.length = 0;
    predictor = new Predictor(state, { collision, ladders: building!.ladders });
    return;
  }
  const rematch = building !== null;
  building = generateBuilding(seed);
  collision = buildingCollision(building);
  predictor = new Predictor(state, { collision, ladders: building.ladders });
  if (rematch) resetMatchState();
  try {
    if (scene) scene.reset();
    else scene = new GameScene(canvas);
    scene.buildBuilding(building);
    debug.webgl = true;
  } catch (e) {
    console.error('WebGL unavailable', e);
    hud.textContent = 'WebGL is not available in this browser.';
  }
  map?.el.remove();
  map = new MapView(building);
  document.body.append(map.el);
  // Tap the map anywhere to close it (iPhone: it covers the MAP button).
  map.el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (map?.open) map.toggle();
  });
  if (rematch) {
    say('New building. Find the four mcguffins.');
    return;
  }
  hud.hidden = false;
  document.body.append(crosshair);
  if (input.touch) document.body.append(input.touch.root);
  hint = Object.assign(document.createElement('div'), {
    className: 'hint',
    textContent: input.touch
      ? 'Left thumb: move. Drag on the right: turn. 🎒 opens your bag. Tap ? for all controls.'
      : 'Click the game once: then the mouse looks around in every direction and clicks fire. Esc frees the mouse. Keys are listed on the left.',
  });
  document.body.append(hint);
  lastFrame = performance.now();
  requestAnimationFrame(frame);
}

/** Clears what the last match left behind, before a rematch on a new building. */
function resetMatchState(): void {
  doorStates.length = 0;
  inventory = [];
  floorItems = [];
  bags = [];
  traps = [];
  busy = null;
  selectedTrap = null;
  openContainers = [];
  knownOpen.clear();
  mcguffins = [];
  correction = { x: 0, y: 0, z: 0 };
}

function onSnapshot(s: SnapshotMsg): void {
  if (!predictor || !building || !collision) return;
  for (const d of s.doors) {
    const old = doorStates[d.id];
    if (old && old.open === d.open && old.locked === d.locked && old.broken === d.broken) continue;
    if (old && old.open !== d.open && !d.broken) sfx.play('door', 0.8);
    doorStates[d.id] = d;
    setDoorSolid(collision, building.doors[d.id]!, d.open || d.broken);
    scene?.setDoor(d.id, d);
  }
  if (s.inventory.length > inventory.length) sfx.play('pickup');
  const had = new Set(inventory.map((i) => i.id));
  for (const it of s.inventory) if (!had.has(it.id)) showGot(it);
  inventory = s.inventory;
  floorItems = s.floorItems;
  for (const c of s.openContainers) {
    if (knownOpen.has(c.furnitureId)) continue;
    knownOpen.add(c.furnitureId);
    // First sight of it open: a creak if it was opened right next to you.
    const b = building.furniture[c.furnitureId]!.box;
    const p = predictor.state.pos;
    const near = Math.hypot((b.min.x + b.max.x) / 2 - p.x, (b.min.z + b.max.z) / 2 - p.z);
    if (near < OPEN_SOUND_RANGE) sfx.play('drawer');
  }
  openContainers = s.openContainers;
  mcguffins = s.mcguffins;
  if (map) map.mcguffins = mcguffins;
  scene?.setOpenContainers(openContainers);
  const now = performance.now();
  scene?.movers.setProjectiles(s.projectiles, now);
  scene?.movers.setHazards(s.hazards);
  scene?.movers.setChickens(s.chickens);
  if (s.busy && !busy && s.busy.kind === 'pick') {
    // The server doesn't say which container; it's the one you were looking at.
    const t = findTarget(
      building,
      { ...predictor.state, yaw: input.actions.yaw, pitch: input.actions.pitch },
      floorItems,
      { bags },
    );
    scene?.setSearching(t?.kind === 'furniture' ? t.furniture.id : null);
    if (t?.kind === 'furniture') sfx.play('drawer');
  } else if (!s.busy) scene?.setSearching(null);
  busy = s.busy;
  if (busy?.pick) {
    if (pickStart === null) pickStart = performance.now() - busy.pick.elapsed * 1000;
  } else {
    pickStart = null;
  }
  me = s.me;
  bags = s.bags;
  traps = s.traps;
  timeLeft = s.timeLeft;
  // A shot you can see already makes its own bang; don't play the distant one too.
  const sawShot = s.events.some((e) => e.t === 'shot');
  for (const e of s.events) onEvent(e, sawShot);
  const before = predictor.state.pos;
  const after = predictor.reconcile(s.you, s.ackSeq).pos;
  correction = {
    x: correction.x + before.x - after.x,
    y: correction.y + before.y - after.y,
    z: correction.z + before.z - after.z,
  };
  // Big jumps (respawn, teleport, rejoin) snap instead of sliding.
  if (Math.hypot(correction.x, correction.y, correction.z) > 2) correction = { x: 0, y: 0, z: 0 };

  const serverTime = s.tick / TUNING.net.tickHz;
  const sample = performance.now() / 1000 - serverTime;
  // Track the fastest delivery seen, drifting slowly so a lag spike doesn't stick.
  clockOffset = clockOffset === null ? sample : Math.min(sample, clockOffset + 0.002);
  const seen = new Set<string>();
  for (const e of s.others) {
    seen.add(e.id);
    let r = remote.get(e.id);
    if (!r) {
      r = {
        avatar: e.avatar,
        buf: new InterpolationBuffer(),
        dead: e.dead,
        weapon: e.weapon,
        effects: e.effects,
      };
      remote.set(e.id, r);
    }
    // A respawn is a teleport: don't slide across the building.
    if (r.dead && !e.dead) r.buf.clear();
    r.dead = e.dead;
    r.weapon = e.weapon;
    r.effects = e.effects;
    r.buf.push(serverTime, e.pos, e.yaw);
  }
  for (const id of remote.keys()) if (!seen.has(id)) remote.delete(id);

  debug.server = s.you;
  debug.others = s.others;
  debug.lastCorrection = predictor.lastCorrection;
}

setInterval(() => {
  if (debug.phase === 'playing') socket.send({ t: 'ping', clientTime: performance.now() });
}, 2000);

/** Your room, rooms through open doors, and rooms joined by a ladder. */
function visibleRooms(b: Building, room: number): Set<number> {
  const out = new Set([room]);
  for (const d of b.doors) {
    const s = doorStates[d.id];
    if (!s?.open && !s?.broken) continue;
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

const crosshair = Object.assign(document.createElement('div'), { className: 'crosshair' });
const prompt = document.createElement('div');
prompt.id = 'prompt';
document.body.append(prompt);
const feed = document.createElement('div');
feed.id = 'feed';
document.body.append(feed);

function say(text: string): void {
  const line = Object.assign(document.createElement('div'), { textContent: text });
  feed.append(line);
  while (feed.children.length > 5) feed.firstChild?.remove();
  setTimeout(() => line.remove(), 6000);
}

/** Mcguffin detector: a compass arrow at the top of the screen, and beeps that speed up as you close in. */
const compass = Object.assign(document.createElement('div'), { id: 'compass', hidden: true });
const compassArrow = Object.assign(document.createElement('span'), {
  className: 'arrow',
  textContent: '⬆',
});
const compassText = document.createElement('span');
compass.append(compassArrow, compassText);
document.body.append(compass);
let nextDetectorBeep = 0;
const DETECTOR = { beepFrom: 15, minMs: 140, msPerMetre: 90 };
function drawDetector(now: number): void {
  const d = me.detector;
  compass.hidden = !d || me.dead || debug.phase !== 'playing';
  if (!d || compass.hidden) return;
  // Screen rotation is clockwise; yaw grows turning left.
  const rel = wrapAngle(d.yaw - input.actions.yaw);
  compassArrow.style.transform = `rotate(${-rel}rad)`;
  const floors =
    d.floors === 0
      ? ''
      : `  ${Math.abs(d.floors)} floor${Math.abs(d.floors) > 1 ? 's' : ''} ${d.floors > 0 ? 'up' : 'down'}`;
  compassText.textContent = `🧭 mcguffin ${Math.round(d.dist)} m${floors}`;
  if (d.floors === 0 && d.dist < DETECTOR.beepFrom && now >= nextDetectorBeep) {
    sfx.play('beep', 0.4);
    nextDetectorBeep = now + Math.max(DETECTOR.minMs, d.dist * DETECTOR.msPerMetre);
  }
}

/** A big icon and name in the middle of the screen when something lands in your bag. */
const toast = document.createElement('div');
toast.id = 'toast';
document.body.append(toast);
function showGot(it: Item): void {
  const name = it.kind === 'rigTrap' ? trapName(it.parts ?? []) : ITEMS[it.kind].name;
  const line = Object.assign(document.createElement('div'), {
    textContent: `+ ${icon(it.kind)} ${name}`,
  });
  toast.append(line);
  while (toast.children.length > 3) toast.firstChild?.remove();
  setTimeout(() => line.remove(), 2200);
}

function floorName(room: number): string {
  if (room === ROOF_INDEX) return 'the roof';
  const r = building?.rooms[room];
  return r ? `floor ${r.floor + 1}` : 'somewhere';
}

const flash = document.createElement('div');
flash.id = 'flash';
document.body.append(flash);
const deathPanel = document.createElement('div');
deathPanel.id = 'death';
deathPanel.hidden = true;
document.body.append(deathPanel);

/** Red view when hurt: a flash per hit, and red edges that stay while health is low. */
const HURT = { centre: 0.35, edge: 0.85, lowHp: 40, lowHpOpacity: 0.8 };
const hurtVignette = document.createElement('div');
hurtVignette.id = 'hurt';
document.body.append(hurtVignette);
const statusFx = new StatusFx(canvas);
document.body.append(statusFx.el);

function flashScreen(color: string): void {
  flash.style.background = color;
  flash.style.opacity = '1';
  requestAnimationFrame(() => requestAnimationFrame(() => (flash.style.opacity = '0')));
}

const SOUND_TEXT = {
  kick: (w: string) => `BANG! Someone is kicking a door on ${w}.`,
  doorBreak: (w: string) => `CRASH! A door gave way on ${w}.`,
  gunshot: (w: string) => `Gunshot on ${w}!`,
  punch: () => 'You hear a scuffle nearby.',
  arming: (w: string) => `Faint clicking and scraping on ${w}…`,
  snap: (w: string) => `SNAP! A trap went off on ${w}.`,
  beep: () => 'Beep… beep… beep…',
  explosion: (w: string) => `BOOM! An explosion on ${w}.`,
  extinguisher: () => 'A fire extinguisher hisses nearby.',
  cluck: () => 'Bawk bawk!',
  fart: () => 'Pfffrrrt.',
};

const WEAPON_SFX: Record<WeaponKind, Sfx> = {
  fists: 'swing',
  pipe: 'swing',
  handgun: 'handgun',
  revolver: 'revolver',
  shotgun: 'shotgun',
  smg: 'smg',
  taser: 'taser',
  laser: 'laser',
  flamethrower: 'flame',
  blowgun: 'blowgun',
  rpg: 'rpg',
  webShooter: 'web',
  fartGun: 'fart',
  chickenGun: 'cluck',
};
const SOUND_SFX: Record<SoundKind, Sfx> = {
  kick: 'kick',
  doorBreak: 'doorBreak',
  gunshot: 'revolver',
  punch: 'punch',
  arming: 'arming',
  snap: 'snap',
  beep: 'beep',
  explosion: 'explosion',
  extinguisher: 'hiss',
  cluck: 'cluck',
  fart: 'fart',
};

/** Loudness by how many rooms away a sound is (floors count as steps). */
function loudness(room: number): number {
  const b = building;
  const here = b?.rooms[roomAt(predictor?.state.pos ?? { x: 0, y: 0, z: 0 })];
  const there = b?.rooms[room];
  if (!here || !there) return 0.4;
  const d =
    Math.abs(here.ix - there.ix) +
    Math.abs(here.iz - there.iz) +
    Math.abs(here.floor - there.floor);
  return 1 / (1 + d);
}

function onEvent(e: GameEvent, sawShot = false): void {
  switch (e.t) {
    case 'message':
      say(e.text);
      return;
    case 'sound':
      say(SOUND_TEXT[e.sound](floorName(e.room)));
      if (!(sawShot && e.sound === 'gunshot')) sfx.play(SOUND_SFX[e.sound], loudness(e.room));
      return;
    case 'shot':
      scene?.shotFx(e.from, e.to, e.by === debug.playerId, e.weapon);
      if (e.by !== debug.playerId) sfx.play(WEAPON_SFX[e.weapon]);
      return;
    case 'hurt':
      flashScreen(
        `radial-gradient(ellipse at center, rgba(200,0,0,${HURT.centre}) 30%, rgba(170,0,0,${HURT.edge}) 100%)`,
      );
      sfx.play('hurt');
      return;
    case 'hitConfirm':
      sfx.play('hit');
      crosshair.classList.add('hit');
      setTimeout(() => crosshair.classList.remove('hit'), 150);
      return;
    case 'died':
      sfx.play('died');
      say(e.by ? 'You were killed. Your things are in a bag where you fell.' : 'You died.');
      return;
    case 'killed':
      sfx.play('thud');
      say('Kill! Their things dropped in a bag.');
      return;
    case 'respawned':
      say('Back in the game.');
      return;
    case 'explosion':
      scene?.explosion(e.pos, e.radius);
      return;
  }
}

/** Footsteps: yours every stride, and the opponent's when you can see them move. */
const STRIDE = 1.7;
let stepAcc = 0;
let lastStep: Vec3 | null = null;
const otherSteps = new Map<string, { at: Vec3; acc: number }>();
function stepSounds(eye: Vec3, grounded: boolean, renderTime: number): void {
  if (lastStep && grounded) {
    stepAcc += Math.hypot(eye.x - lastStep.x, eye.z - lastStep.z);
    if (stepAcc > STRIDE && stepAcc < STRIDE * 4) sfx.play('footstep', 0.8);
    if (stepAcc > STRIDE) stepAcc = 0;
  }
  lastStep = { ...eye };
  for (const [id, r] of remote) {
    const p = r.buf.sample(renderTime)?.pos;
    if (!p || r.dead) continue;
    const o = otherSteps.get(id) ?? { at: p, acc: 0 };
    o.acc += Math.hypot(p.x - o.at.x, p.z - o.at.z);
    o.at = p;
    if (o.acc > STRIDE) {
      if (o.acc < STRIDE * 4) {
        const d = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
        sfx.play('footstep', Math.max(0, 1 - d / 14));
      }
      o.acc = 0;
    }
    otherSteps.set(id, o);
  }
}

/** Music on/off, bottom-right corner. */
const musicButton = Object.assign(document.createElement('button'), {
  id: 'music',
  title: 'Music on/off',
  textContent: sfx.musicOn ? '♪' : '♪̸',
});
musicButton.addEventListener('click', (ev) => {
  ev.stopPropagation();
  musicButton.textContent = sfx.toggleMusic() ? '♪' : '♪̸';
});
document.body.append(musicButton);

function heldKind(): WeaponKind {
  const item = inventory.find((i) => i.id === me.equipped);
  return (item && weaponOfItem(item.kind)) || 'fists';
}

function equipSlot(n: number): void {
  const slots = weaponSlots(inventory);
  if (n < slots.length) socket.send({ t: 'action', kind: 'equip', itemId: slots[n]?.id ?? null });
}

/** The trap item T will place. */
function trapItem(): Item | undefined {
  if (me.placing) return inventory.find((i) => i.id === me.placing!.itemId);
  const sel = inventory.find((i) => i.id === selectedTrap);
  // Crafted traps first, then dangerous parts on their own.
  return (
    sel ??
    inventory.find((i) => i.kind === 'rigTrap') ??
    inventory.find((i) => trapParts(i) !== null)
  );
}

/** "Nasty trap", or a single part's own name. */
function trapLabel(it: Item): string {
  const parts = trapParts(it) ?? [];
  return parts.length === 1 ? ITEMS[parts[0]!].name.toLowerCase() : trapName(parts).toLowerCase();
}

/** Looking down with a trap: where T puts it. Doors and containers say so in their own prompt. */
function placePrompt(b: Building, mover: MoverState): string | null {
  const t = trapItem();
  if (!t || mover.pitch > -TUNING.player.lookDownPitch) return null;
  return findFurniture(b, mover, ['rug'])
    ? `[T] hide the ${trapLabel(t)} under the rug`
    : `[T] set the ${trapLabel(t)} on the floor`;
}

/** Items showing in opened containers in a room, where they are drawn. */
function insideItems(room: number): { id: number; kind: ItemKind; pos: Vec3 }[] {
  const out: { id: number; kind: ItemKind; pos: Vec3 }[] = [];
  for (const c of openContainers) {
    const f = building!.furniture[c.furnitureId]!;
    if (f.room !== room) continue;
    c.items.forEach((it, i) =>
      out.push({ id: it.id, kind: it.kind, pos: containerItemSpot(f, i, c.items.length) }),
    );
  }
  return out;
}

function promptFor(b: Building, mover: MoverState): string {
  const place = placePrompt(b, mover);
  if (place) return place;
  const inside = insideItems(roomAt(mover.pos));
  const t = findTarget(b, mover, [...floorItems, ...inside], { bags });
  const hasKey = inventory.some((i) => i.kind === 'key');
  const snips = inventory.some((i) => i.kind === 'snippers');
  if (snips && (!t || mover.pitch <= -TUNING.player.lookDownPitch)) {
    const rug = findFurniture(b, mover, ['rug']);
    if (rug) return '[R] check under the rug for a trap';
    if (mover.pitch <= -TUNING.player.lookDownPitch) return '[R] check the floor for a mine';
  }
  if (!t) return '';
  if (t.kind === 'bag') return '[E] take everything from the dropped bag';
  if (t.kind === 'floorItem') {
    const it = floorItems.find((f) => f.id === t.itemId) ?? inside.find((f) => f.id === t.itemId);
    return it ? `[E] pick up ${icon(it.kind)} ${ITEMS[it.kind].name}` : '';
  }
  if (t.kind === 'furniture') {
    const name = FURNITURE[t.furniture.kind].name.toLowerCase();
    if (t.furniture.kind === 'extinguisher')
      return me.effects.burning > 0
        ? '[E] put yourself out!'
        : 'Fire extinguisher, for when you catch fire';
    const open = openContainers.find((c) => c.furnitureId === t.furniture.id);
    if (open) {
      const first = open.items[0];
      return first
        ? `[E] take ${icon(first.kind)} ${ITEMS[first.kind].name}`
        : `The ${name} is empty`;
    }
    const pick = inventory.some((i) => i.kind === 'lockpick');
    if (t.furniture.kind === 'painting' && !pick)
      return 'Wall safe behind the painting: needs a lockpick';
    const what =
      t.furniture.kind === 'painting'
        ? 'pick the wall safe behind the painting'
        : `open the ${name}`;
    const ti = trapItem();
    const hide =
      ti && FURNITURE[t.furniture.kind].container ? `  [T] hide the ${trapLabel(ti)} in it` : '';
    return `[E] ${what}${hide}`;
  }
  const d = doorStates[t.door.id];
  if (d?.broken) return 'Smashed door';
  const key = hasKey && !d?.open ? `  [F] ${d?.locked ? 'unlock' : 'lock'} with key` : '';
  const snip = snips && !d?.open ? '  [R] disarm' : '';
  if (d?.locked) {
    const pick = inventory.some((i) => i.kind === 'lockpick');
    if (pick) return `[E] pick the lock (quiet)${hasKey ? key : '  [F] kick it (loud)'}${snip}`;
    return `[E] kick the locked door (loud)${key}${snip}`;
  }
  const ti = trapItem();
  const rig = ti && !d?.open ? `  [T] rig the ${trapLabel(ti)} to it` : '';
  return `[E] ${d?.open ? 'close' : 'open'} door${key}${rig}${snip}`;
}

/** Shown when the mouse isn't captured: one click on the game view turns mouse look back on. */
const lookHint = Object.assign(document.createElement('div'), {
  id: 'lookhint',
  textContent: 'Click the game to look around with the mouse',
  hidden: true,
});
document.body.append(lookHint);

/** Always-on key card on a computer (K hides it); H opens the full table. */
const KEY_CARD: [string, string][] = [
  ['Mouse', 'look (click once)'],
  ['Click', 'fire'],
  ['WASD', 'move'],
  ['Space', 'jump'],
  ['E', 'use / open / take'],
  ['1-9 Q', 'weapons'],
  ['Tab', 'bag + crafting'],
  ['T', 'place trap'],
  ['R', 'disarm (snippers)'],
  ['F', 'key: lock / unlock'],
  ['G', 'trap scanner'],
  ['M', 'map'],
  ['H', 'all controls'],
  ['K', 'hide this'],
];
let keysShown = localStorage.getItem('spycraft.keys') !== 'off';
const keyCard = Object.assign(document.createElement('div'), { id: 'keys', hidden: true });
for (const [k, what] of KEY_CARD) {
  const row = document.createElement('div');
  row.append(Object.assign(document.createElement('b'), { textContent: k }), ` ${what}`);
  keyCard.append(row);
}
document.body.append(keyCard);
function toggleKeys(): void {
  keysShown = !keysShown;
  localStorage.setItem('spycraft.keys', keysShown ? 'on' : 'off');
}

const helpPanel = document.createElement('div');
helpPanel.id = 'help';
helpPanel.hidden = true;
document.body.append(helpPanel);
const CONTROLS: [string, string, string][] = [
  ['Move', 'WASD / arrows', 'Left stick'],
  ['Look', 'Mouse (click the game once; Esc frees it) / ← →', 'Right stick'],
  ['Fire', 'Left click / J / Ctrl', 'ZR or ZL'],
  ['Jump', 'Space', 'B (bottom)'],
  ['Use, open, take, kick', 'E', 'A (right)'],
  ['Lock or unlock with a key', 'F', 'Y (left)'],
  ['Next weapon', 'Q / wheel', 'X (top)'],
  ['Pick weapon', '1-9, or click the bar at the bottom', 'D-pad'],
  ['Place trap', 'T', 'L'],
  ['Scanner', 'G', 'R'],
  ['Disarm a trap (snippers)', 'R', 'Right stick click'],
  ['Bag and crafting', 'Tab or I', '+'],
  ['Cancel', 'X / Esc', 'Left stick click'],
  ['Map', 'M', '−'],
  ['Key card on the left', 'K shows or hides it', ''],
  ['This help', 'H', 'Home'],
];
/** A big ✕ in a panel's corner, easy to hit with a thumb. */
function closeButton(close: () => void): HTMLButtonElement {
  const b = Object.assign(document.createElement('button'), {
    className: 'close',
    textContent: '✕',
    title: 'Close',
  });
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    close();
  });
  b.addEventListener('touchend', (e) => {
    e.preventDefault();
    e.stopPropagation();
    close();
  });
  return b;
}

function toggleHelp(): void {
  helpPanel.hidden = !helpPanel.hidden;
  if (helpPanel.hidden) return input.relock();
  if (bag.open) bag.toggle();
  const cell = (tag: string, text: string) =>
    Object.assign(document.createElement(tag), { textContent: text });
  const table = document.createElement('table');
  const head = document.createElement('tr');
  head.append(cell('th', ''), cell('th', 'Keyboard and mouse'), cell('th', 'Controller'));
  table.append(head);
  for (const row of CONTROLS) {
    const tr = document.createElement('tr');
    tr.append(...row.map((t) => cell('td', t)));
    table.append(tr);
  }
  const goal = cell(
    'p',
    'Find the four mcguffins on floors 2 and 3, then climb to the roof and step onto the helipad.',
  );
  helpPanel.replaceChildren(
    closeButton(toggleHelp),
    cell('h2', 'Controls  (H to close)'),
    goal,
    table,
  );
}

const pickCanvas = Object.assign(document.createElement('canvas'), {
  id: 'pick',
  width: 220,
  height: 220,
});
pickCanvas.hidden = true;
document.body.append(pickCanvas);

/** The lockpick: spinning rings, a pin at the top; set each ring when its notch reaches the pin. */
function drawPick(now: number): void {
  const pick = busy?.pick;
  pickCanvas.hidden = !pick || pickStart === null;
  if (!pick || pickStart === null) return;
  const c = pickCanvas.getContext('2d')!;
  const t = (now - pickStart) / 1000;
  const W = pickCanvas.width;
  c.clearRect(0, 0, W, W);
  c.fillStyle = 'rgba(10,10,16,0.85)';
  c.beginPath();
  c.arc(W / 2, W / 2, W / 2, 0, Math.PI * 2);
  c.fill();
  const notch = TUNING.lockpick.notchWidth;
  pick.rings.forEach((r, i) => {
    const radius = 26 + i * 20;
    const set = i < pick.done;
    const angle = set ? 0 : ringAngle(r, t);
    c.lineWidth = 12;
    c.strokeStyle = set ? '#4caf50' : i === pick.done ? '#c9a227' : '#6a6a70';
    // Canvas angle 0 points right; the pin is straight up.
    const a = angle - Math.PI / 2;
    c.beginPath();
    c.arc(W / 2, W / 2, radius, a + notch / 2, a - notch / 2 + Math.PI * 2);
    c.stroke();
  });
  c.fillStyle = '#ff6b5b';
  c.fillRect(W / 2 - 3, 2, 6, 26 + pick.rings.length * 20 - 8);
}

function craft(parts: number[]): void {
  socket.send({ t: 'action', kind: 'craft', parts });
}

const bagActions = {
  equip: (itemId: number | null) => socket.send({ t: 'action', kind: 'equip', itemId }),
  craft,
  selectTrap: (itemId: number) => (selectedTrap = itemId),
};
const bag = new Bag(bagActions, closeButton(toggleCraft));
document.body.append(bag.root);
const hotbar = new Hotbar(bagActions, toggleCraft);
hotbar.root.hidden = true;
document.body.append(hotbar.root);

/** Opens or closes the bag, which is also where you craft. */
function toggleCraft(): void {
  bag.toggle();
  if (!bag.open) return input.relock();
  helpPanel.hidden = true;
  document.exitPointerLock?.();
}

function drawBag(): void {
  const state = { inventory, equipped: me.equipped, trap: trapItem() };
  bag.update(state);
  hotbar.update(state);
}

/** Active status effects for the HUD, e.g. "  ON FIRE 4s". */
function effectsLine(): string {
  const parts: string[] = [];
  for (const k of EFFECT_KINDS) {
    const left = me.effects[k];
    if (left > 0 && k !== 'poisoned')
      parts.push(`${EFFECTS[k].name.toUpperCase()} ${Math.ceil(left)}s`);
    if (left > 0 && k === 'poisoned') parts.push('POISONED');
  }
  return parts.length ? `  ${parts.join('  ')}` : '';
}

/** Prompts name keyboard keys; on a phone, name the on-screen buttons instead. */
function touchLabels(text: string): string {
  return text
    .replace(/\[E\]/g, '[USE]')
    .replace(/\[F\]/g, '[KEY]')
    .replace(/\[T\]/g, '[TRAP]')
    .replace(/\[R\]/g, '[SNIP]')
    .replace(/\[X\]/g, '[✕]');
}

const BUSY_TEXT = {
  kick: 'Kicking',
  search: 'Searching',
  arm: 'Arming the trap (hold still)',
  pick: 'Picking the lock',
  disarm: 'Disarming',
};

function frame(now: number): void {
  const dt = Math.min(now - lastFrame, 250);
  lastFrame = now;
  for (const p of input.poll(dt / 1000)) {
    if (busy?.pick && pickStart !== null && p === 'use') {
      const time = (performance.now() - pickStart) / 1000;
      socket.send({ t: 'action', kind: 'pickPress', time });
      sfx.play('click');
      continue;
    }
    if (busy && p === 'cancel') socket.send({ t: 'action', kind: 'cancelBusy' });
    if (p === 'use' && debug.phase === 'ended') {
      ui.querySelector<HTMLButtonElement>('#rematch')?.click();
      continue;
    }
    if (p === 'craft') toggleCraft();
    if (p === 'help') toggleHelp();
    if (p === 'placeTrap') {
      const t = trapItem();
      if (t) socket.send({ t: 'action', kind: 'placeTrap', itemId: t.id });
      else say('No trap in your bag. Press Tab to craft one.');
    }
    if (p === 'scanner') socket.send({ t: 'action', kind: 'useScanner' });
    if (p === 'disarm') socket.send({ t: 'action', kind: 'disarm' });
    if (p === 'cancel') {
      if (me.placing) socket.send({ t: 'action', kind: 'cancelPlacement' });
      if (bag.open) toggleCraft();
      if (!helpPanel.hidden) toggleHelp();
      if (map?.open) map.toggle();
    }
    if (p === 'use') socket.send({ t: 'action', kind: 'use' });
    if (p === 'useKey') socket.send({ t: 'action', kind: 'useKey' });
    if (p.startsWith('slot')) equipSlot(Number(p.slice(4)) - 1);
    if (p === 'nextWeapon') {
      const slots = weaponSlots(inventory);
      const i = slots.findIndex((x) => (x?.id ?? null) === me.equipped);
      equipSlot((i + 1) % slots.length);
    }
    if (p === 'map') map?.toggle();
    if (p === 'keys') toggleKeys();
  }
  acc += dt;
  const cmds: InputCommand[] = [];
  const playing = debug.phase === 'playing';
  // The server tick that opponents are drawn at, for lag-compensated shots.
  const renderTime = now / 1000 - (clockOffset ?? 0) - TUNING.net.interpolationDelayMs / 1000;
  const viewTick = renderTime * TUNING.net.tickHz;
  localCooldown -= dt / 1000;
  while (acc >= STEP_MS) {
    acc -= STEP_MS;
    if (!playing || !predictor) continue;
    const a = input.actions;
    // The server holds you still while snared, stunned, webbed or dead; predict the same.
    const stuck = me.snared > 0 || me.dead || me.effects.stunned > 0 || me.effects.webbed > 0;
    const cmd: InputCommand = {
      seq: ++seq,
      moveX: stuck ? 0 : a.moveX,
      moveZ: stuck ? 0 : a.moveZ,
      yaw: a.yaw,
      pitch: a.pitch,
      buttons: stuck ? a.buttons & ~BUTTON.jump : a.buttons,
      ...(a.buttons & BUTTON.fire ? { viewTick } : {}),
    };
    if (a.buttons & BUTTON.fire && localCooldown <= 0 && !me.dead) {
      const kind = heldKind();
      localCooldown = WEAPONS[kind].cooldown;
      const rounds = inventory.find((i) => i.id === me.equipped)?.uses;
      sfx.play(rounds === 0 ? 'click' : WEAPON_SFX[kind]);
      scene?.recoilKick();
    }
    predictor.apply(cmd);
    cmds.push(cmd);
  }
  if (cmds.length) socket.send({ t: 'input', cmds });

  const mover = predictor!.state;
  const decay = Math.exp(-dt / 100);
  correction = { x: correction.x * decay, y: correction.y * decay, z: correction.z * decay };
  const eye = {
    x: mover.pos.x + correction.x,
    y: mover.pos.y + correction.y,
    z: mover.pos.z + correction.z,
  };
  stepSounds(eye, mover.grounded && !me.dead, renderTime);
  const touched = !!input.touch && (input.actions.moveX !== 0 || input.actions.moveZ !== 0);
  if (hint && (input.pointerLocked || input.gamepad || touched || !helpPanel.hidden)) {
    hint.remove();
    hint = null;
  }
  // Desktop: say how to get mouse look back whenever it is off and nothing is open.
  lookHint.hidden =
    !!hint ||
    !!input.touch ||
    !!input.gamepad ||
    input.pointerLocked ||
    debug.phase !== 'playing' ||
    bag.open ||
    !helpPanel.hidden ||
    !!busy?.pick;
  keyCard.hidden = !!input.touch || debug.phase !== 'playing' || !keysShown;
  const b = building!;
  const room = roomAt(mover.pos);
  if (room >= 0 && room !== ROOF_INDEX) map?.visited.add(room);
  debug.room = room;
  debug.self = mover;
  debug.pending = predictor!.pendingCount;
  debug.visited = [...(map?.visited ?? [])];
  const got = inventory.filter((i) => isMcguffin(i.kind)).length;
  const clock =
    timeLeft === null
      ? ''
      : `   ${Math.floor(timeLeft / 60)}:${String(Math.floor(timeLeft % 60)).padStart(2, '0')}`;
  const pad = input.gamepad ? '  [controller]' : '';
  const lag = socket.lagMs ? ` (+${socket.lagMs * 2} sim)` : '';
  const held = heldKind();
  const heldItem = inventory.find((i) => i.id === me.equipped);
  const ammo = heldItem?.uses !== undefined ? ` (${heldItem.uses})` : '';
  hud.textContent =
    `${roomLabel(b, room)}  ping ${ping}ms${lag}${clock}${pad}\n` +
    `Mcguffins ${got}/${MCGUFFINS.length} ${inventory
      .filter((i) => isMcguffin(i.kind))
      .map((i) => icon(i.kind))
      .join('')}${got === MCGUFFINS.length ? '  Get to the helicopter on the roof!' : ''}\n` +
    `HP ${me.hp}${me.snared > 0 ? '  SNARED' : ''}${effectsLine()}   ${icon(heldItem?.kind ?? 'fists')} ${WEAPONS[held].name}${ammo}`;
  const label = busy?.pick
    ? busy.kind === 'disarm'
      ? `Disarming: [E] at the pin. One miss sets it off!   ${busy.pick.done}/${busy.pick.rings.length}   [X] stop`
      : `[E] when the gap in the gold ring reaches the pin   ${busy.pick.done}/${busy.pick.rings.length}   [X] stop`
    : busy
      ? `${BUSY_TEXT[busy.kind]}… ${Math.round(busy.progress * 100)}%`
      : promptFor(b, { ...mover, yaw: input.actions.yaw, pitch: input.actions.pitch });
  const shown = input.touch ? touchLabels(label) : label;
  if (prompt.textContent !== shown) prompt.textContent = shown;
  prompt.style.setProperty('--progress', busy ? String(busy.progress) : '0');
  prompt.classList.toggle('busy', !!busy);
  prompt.classList.toggle('picking', !!busy?.pick);
  if (map?.open) map.draw(mover.pos, input.actions.yaw, room);

  // Opponents, drawn slightly in the past between two snapshots.
  const others: EntityState[] = [];
  for (const [id, r] of remote) {
    const at = r.buf.sample(renderTime);
    if (at)
      others.push({
        id,
        avatar: r.avatar,
        pos: at.pos,
        yaw: at.yaw,
        dead: r.dead,
        weapon: r.weapon,
        effects: r.effects,
      });
  }
  scene?.setBags(bags);
  scene?.setTraps(traps);
  drawPick(now);
  drawBag();
  hotbar.root.hidden = debug.phase !== 'playing';
  scene?.setViewModel(heldKind());
  crosshair.hidden = debug.phase !== 'playing';
  if (input.touch) input.touch.root.hidden = debug.phase !== 'playing';
  scene?.setSelfDead(me.dead);
  scene?.setSelfEffects(me.effects);
  statusFx.update(me.effects, me.dead);
  hurtVignette.style.opacity = me.dead
    ? '1'
    : String(Math.max(0, 1 - me.hp / HURT.lowHp) * HURT.lowHpOpacity);
  deathPanel.hidden = !me.dead;
  drawDetector(now);
  if (me.dead) deathPanel.textContent = `You are dead. Respawning in ${Math.ceil(me.respawnIn)}…`;
  scene?.setVisibleRooms(visibleRooms(b, room));
  scene?.setFloorItems(floorItems);
  scene?.setOthers(others);
  scene?.render(eye, input.actions.yaw, input.actions.pitch);
  requestAnimationFrame(frame);
}
