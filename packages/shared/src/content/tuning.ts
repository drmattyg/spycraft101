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
    /** How long a dropped player's spy waits for them to rejoin. */
    reconnectGraceMs: 60_000,
    /** A lobby nobody starts closes after this long. */
    lobbyIdleMs: 30 * 60_000,
    /** A results screen nobody rematches from closes after this long. */
    endedIdleMs: 15 * 60_000,
    /** Remote players are drawn this far in the past, so there are snapshots either side. */
    interpolationDelayMs: 100,
  },
  lockpick: {
    /** Rings to set = lock level + this. */
    extraRings: 1,
    /** Width of the notch you must line up with the pin, radians. */
    notchWidth: 0.6,
    /** Ring speeds, radians per second (direction is random). */
    minSpeed: 1.6,
    maxSpeed: 3.2,
    /** Seconds before you give up. */
    timeLimit: 20,
    /** A press may claim a time this far ahead of the server's clock (network jitter). */
    pressSlack: 0.35,
  },
  win: {
    /** Mcguffins you must carry to board the helicopter. */
    mcguffinsNeeded: 4,
    /** Timer choices offered when creating a match, in minutes; 0 is off. */
    timerChoices: [0, 5, 10, 15],
    maxTimerMinutes: 30,
    /** Side of the square landing pad on the roof, m. */
    helipadSize: 3,
  },
  lobby: {
    codeLength: 4,
    /** No I or O, to avoid confusion with 1 and 0. */
    codeAlphabet: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
    /** Spies in one room (Matt, 2026-12-22: up to 6). */
    maxPlayers: 6,
    /** Spies needed to start a non-solo match; more can join while it runs. */
    minPlayers: 2,
  },
  building: {
    /** Rooms along x and z on each floor (Matt, 2026-12-21: 3 floors; playtest 3 asked for about 2x the rooms, so 3x2 per floor = 18). */
    gridX: 3,
    gridZ: 2,
    floors: 3,
    /** Room interior width and depth in metres. */
    roomSize: 12,
    /** Room interior height. */
    roomHeight: 4,
    wallThickness: 0.2,
    slabThickness: 0.2,
    doorWidth: 1.2,
    doorHeight: 2.2,
    /** Chance of each extra door beyond the spanning tree. */
    extraDoorChance: 0.3,
    /** Ladders between each pair of floors. */
    verticalLinksMin: 2,
    verticalLinksMax: 3,
    hatchSize: 1.2,
    /** Gap between a hatch and the walls of its corner. Keep 0 so a climber pressed into the corner fits. */
    hatchInset: 0,
    /** Ladder volume reaches this far above the upper floor so you can step off. */
    ladderTopClearance: 0.3,
    parapetHeight: 1.0,
    /** Furniture wall slots sit this far either side of a wall's centre (doors use the centre). */
    furnitureSlotOffset: 3.6,
    /** Pillars and short walls to fight around (Matt, 2026-12-26). */
    cover: {
      /** Spots sit this fraction of the room size off the centre on each axis. */
      quadrant: 0.22,
      pillarChance: 0.35,
      wallChance: 0.35,
      pillarSize: 1.0,
      wallLength: 2.6,
      wallThickness: 0.3,
      /** Above head height, so it blocks shots and sight. */
      wallHeight: 2.4,
    },
  },
  items: {
    /** Bag slots. */
    bagSize: 20,
    /** Chance a spawned item goes in a container rather than on the floor. */
    containerChance: 0.25,
    /** Seconds per kick at a locked door. */
    kickTime: 1,
    /** Chance each kick breaks a locked door. */
    kickBreakChance: 0.35,
    /** A timed action is cancelled if you move further than this from where it started. */
    actionMoveTolerance: 0.75,
    /** Lock level of a door you lock with a key, and of every wall safe. */
    keyLockLevel: 2,
    safeLockLevel: 2,
    /** Doors that start locked get a level from 1 to this. */
    maxLockLevel: 3,
    /** Chance each door starts the match locked. */
    initiallyLockedChance: 0.1,
  },
  combat: {
    maxHp: 100,
    respawnSeconds: 10,
    /** How far back the server will rewind targets for a shot (lag compensation). */
    maxRewindSeconds: 1,
    /** Hitscan rays start at eye height. */
    rayHeight: 1.55,
    /** Seconds to reload from an ammo box. */
    reloadSeconds: 1.2,
  },
  /** Body armor: the share of one hit it stops, then it is spent. */
  armor: { reduction: 0.25 },
  traps: {
    /** Seconds a scanner reveals the traps in your room. */
    scanSeconds: 10,
    /** Height above the floor where a trap on a door or in furniture sits. */
    gunHeight: 1.2,
    /** A thrown mine flies at this speed, m/s, and sticks to the first wall it hits. */
    mineThrowSpeed: 14,
    /** A thrown mine that hits nothing within this range drops where it got to, metres. */
    mineThrowRange: 16,
    /** A thrown mine sticks at this height above the floor when it hits a wall. */
    mineHeight: 1.0,
    /** Arming is heard within this many rooms. */
    armingNoiseRooms: 1,
    /** Disarming plays the lockpick game at this lock level (rings = level + extraRings). */
    disarmLevel: 2,
    /** A proximity mine starts beeping when someone comes this close, metres. */
    mineTriggerRadius: 1.4,
    /** Seconds from the first beep to the bang. */
    mineFuseSeconds: 0.8,
    /** Disarming a mine: it must be this close to you, metres, and roughly in front. */
    mineDisarmReach: 2.5,
    /** Explosions are heard this many rooms away. */
    blastNoiseRooms: 2,
  },
  critters: {
    /** Chickens wander at this speed, m/s, turning now and then. */
    chickenSpeed: 1.5,
    chickenTurnChance: 0.03,
    chickenRadius: 0.25,
    chickenHeight: 0.45,
    chickenLifeSeconds: 90,
    maxChickens: 8,
    /** A shot chicken pops: a small blast, and a cooked chicken drops. */
    chickenBlastRadius: 1.5,
    chickenBlastDamage: 12,
    /** Eating a cooked chicken. */
    cookedChickenHeal: 40,
  },
  hazards: {
    webRadius: 1.0,
    webSeconds: 30,
    gasRadius: 2.0,
    gasSeconds: 6,
  },
  player: {
    radius: 0.35,
    height: 1.7,
    eyeHeight: 1.55,
    walkSpeed: 4.5,
    gravity: 20,
    jumpSpeed: 6.5,
    climbSpeed: 2.5,
    /** Sinking speed on a ladder when not pressing up or down. */
    ladderSlideSpeed: 1.0,
    /** Horizontal speed multiplier while on a ladder. */
    ladderMoveScale: 0.5,
    /** How far you can reach to use doors and furniture. */
    reach: 2.0,
    /** Cosine of the widest angle off your facing that still counts as aiming at something. */
    aimCone: 0.6,
    /** Furthest you can look up or down, radians. */
    maxPitch: 1.3,
    /** Looking at least this far down picks what your view hits on the floor. */
    lookDownPitch: 0.15,
  },
} as const;
