/** Every tuning number lives here. Sim code reads these, never literals. */
export const TUNING = {
  net: {
    /** Server simulation ticks per second. */
    tickHz: 30,
    /** Snapshots sent to each client per second. */
    snapshotHz: 20,
    /** Fixed movement step rate; one client input command = one step. */
    moveStepHz: 60,
    /** Inputs the server will apply per player per tick (stops speed hacks, absorbs jitter). */
    maxInputsPerTick: 6,
    /** Inputs buffered per player before old ones are dropped. */
    maxQueuedInputs: 30,
  },
  lobby: {
    codeLength: 4,
    /** No I or O, to avoid confusion with 1 and 0. */
    codeAlphabet: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
    maxPlayers: 2,
  },
  room: {
    /** Interior width and depth in metres. */
    size: 8,
    height: 4,
    wallThickness: 0.2,
  },
  player: {
    radius: 0.35,
    height: 1.7,
    eyeHeight: 1.55,
    walkSpeed: 4.5,
    /** Distance from the walls at spawn. */
    spawnInset: 1.2,
  },
} as const;
