// Fighting-ground AI simulation: spawns configurable opponents in the middle of the town arena
// ring when the player asks the Arena Master, scales their 3D gear and combat stats by difficulty
// tier, keeps them inside the ring, and engages anyone who steps onto the sand.
import { ARMOR_SLOTS, type ArmorEquipment, type Finishes } from "../artifacts/characters/paladin";
import { CELL_M } from "./dungeon/view";
import { RARITY_POWER, type Rarity } from "./items";
import {
  SNARE_ARM_S,
  SNARE_BITE,
  SNARE_HOLD_S,
  SNARE_LIFE_S,
  armorOf,
  armorReduction,
  type AcidPuddle,
  type MobAgent,
  type MobEvent,
  type MobStats,
  type PlayerView,
  type Projectile,
  type Snare,
} from "./mobSim";
import { KINDS, type MobFamily, type MobKind } from "./monsters/kinds";
import { ARENA_CENTER, RING, inArena } from "./town/layout";

export const MAX_ARENA_OPPONENTS = 5;

export type ArenaDifficulty = "common" | "uncommon" | "rare" | "epic" | "legendary" | "artifact";

export interface ArenaDifficultyDef {
  id: ArenaDifficulty;
  title: string;
  gearLabel: string;
  summary: string;
  hpMult: number;
  armorBonus: number;
  speedMult: number;
  atkSpeedMult: number;
  blockChance: number;
  elite: boolean;
}

export const ARENA_DIFFICULTIES: ArenaDifficultyDef[] = [
  {
    id: "common",
    title: "Novice",
    gearLabel: "Rags / Gambeson",
    summary: "Cloth tunic, unhelmeted, no shield, slow strikes",
    hpMult: 0.85,
    armorBonus: 0,
    speedMult: 0.9,
    atkSpeedMult: 0.84,
    blockChance: 0.12,
    elite: false,
  },
  {
    id: "uncommon",
    title: "Skirmisher",
    gearLabel: "Leather Kit",
    summary: "Boiled leather cap, jerkin and greaves",
    hpMult: 1.05,
    armorBonus: 15,
    speedMult: 0.98,
    atkSpeedMult: 0.95,
    blockChance: 0.24,
    elite: false,
  },
  {
    id: "rare",
    title: "Veteran",
    gearLabel: "Mail & Half-Plate",
    summary: "Kettle hat, mail hauberk, steel gauntlets and shield",
    hpMult: 1.32,
    armorBonus: 35,
    speedMult: 1.03,
    atkSpeedMult: 1.06,
    blockChance: 0.38,
    elite: false,
  },
  {
    id: "epic",
    title: "Knight",
    gearLabel: "Full Plate",
    summary: "Great helm, full steel harness, cloak and shield",
    hpMult: 1.65,
    armorBonus: 60,
    speedMult: 1.08,
    atkSpeedMult: 1.16,
    blockChance: 0.52,
    elite: false,
  },
  {
    id: "legendary",
    title: "Champion",
    gearLabel: "Masterwork Plate",
    summary: "Elite full plate, tabard, cloak and fierce parries",
    hpMult: 2.15,
    armorBonus: 95,
    speedMult: 1.15,
    atkSpeedMult: 1.28,
    blockChance: 0.65,
    elite: true,
  },
  {
    id: "artifact",
    title: "Grandmaster",
    gearLabel: "Artifact Harness",
    summary: "Mythic arms, heavy resilience and relentless pressure",
    hpMult: 2.75,
    armorBonus: 140,
    speedMult: 1.22,
    atkSpeedMult: 1.42,
    blockChance: 0.78,
    elite: true,
  },
];

export type ArenaEnemyId =
  | "arenaSwordsman"
  | "arenaTemplar"
  | "arenaCutthroat"
  | "arenaArcher"
  | "arenaMage"
  | "skeletonSoldier"
  | "skeletonArcher"
  | "skeletonMage"
  | "skeletonKnight"
  | "slime"
  | "acidSlime"
  | "bloatedSlime";

export interface ArenaEnemyDef {
  id: ArenaEnemyId;
  name: string;
  group: "human" | "monster";
  role: string;
  family: MobFamily | "human";
  /** Base template (humanoids borrow skeleton weapon/ranged timing conventions). */
  baseKind: MobKind;
  mainHand?: "mace" | "staff" | "dagger";
  prefersShield: boolean;
}

const HUMAN_SWORDSMAN_KIND: MobKind = {
  ...KINDS.skeletonSoldier,
  hp: 95,
  damage: 24,
  armor: 0,
  attackEvery: 1.65,
  speed: 1.0,
  reach: 1.6,
  blockChance: 0.4,
  scale: 1,
  radius: 0.34,
  height: 1.8,
  weapon: "sword",
  glow: 0xf2d27a,
};

const HUMAN_TEMPLAR_KIND: MobKind = {
  ...HUMAN_SWORDSMAN_KIND,
  hp: 115,
  damage: 27,
  attackEvery: 1.8,
  speed: 0.94,
  reach: 1.55,
  blockChance: 0.48,
};

const HUMAN_CUTTHROAT_KIND: MobKind = {
  ...HUMAN_SWORDSMAN_KIND,
  hp: 80,
  damage: 19,
  attackEvery: 1.1,
  speed: 1.18,
  reach: 1.4,
  blockChance: 0,
};

const HUMAN_ARCHER_KIND: MobKind = {
  ...KINDS.skeletonArcher,
  hp: 75,
  damage: 20,
  armor: 0,
  attackEvery: 2.0,
  speed: 1.02,
  reach: 1.4,
  ranged: { min: 3.4, max: 11, projectile: "arrow", speed: 22, windup: 0.68 },
  blockChance: 0,
  scale: 1,
  radius: 0.34,
  height: 1.8,
  weapon: "bow",
  glow: 0xf2d27a,
};

const HUMAN_MAGE_KIND: MobKind = {
  ...KINDS.skeletonMage,
  hp: 75,
  damage: 26,
  armor: 0,
  attackEvery: 2.35,
  speed: 0.96,
  reach: 1.4,
  ranged: { min: 4.0, max: 10, projectile: "bolt", speed: 9.5, windup: 0.85 },
  blockChance: 0,
  scale: 1,
  radius: 0.34,
  height: 1.8,
  weapon: "staff",
  glow: 0x7a9cff,
};

export const ARENA_ENEMIES: ArenaEnemyDef[] = [
  { id: "arenaSwordsman", name: "Arena Swordsman", group: "human", role: "Sword & Shield", family: "human", baseKind: HUMAN_SWORDSMAN_KIND, prefersShield: true },
  { id: "arenaTemplar", name: "Arena Templar", group: "human", role: "Mace & Shield", family: "human", baseKind: HUMAN_TEMPLAR_KIND, mainHand: "mace", prefersShield: true },
  { id: "arenaCutthroat", name: "Arena Cutthroat", group: "human", role: "Fast Dagger", family: "human", baseKind: HUMAN_CUTTHROAT_KIND, mainHand: "dagger", prefersShield: false },
  { id: "arenaArcher", name: "Arena Archer", group: "human", role: "Ranged Bow", family: "human", baseKind: HUMAN_ARCHER_KIND, prefersShield: false },
  { id: "arenaMage", name: "Arena Battlemage", group: "human", role: "Staff & Bolts", family: "human", baseKind: HUMAN_MAGE_KIND, mainHand: "staff", prefersShield: false },
  { id: "skeletonSoldier", name: "Skeleton Soldier", group: "monster", role: "Undead Melee", family: "skeleton", baseKind: KINDS.skeletonSoldier, prefersShield: true },
  { id: "skeletonArcher", name: "Skeleton Archer", group: "monster", role: "Undead Bow", family: "skeleton", baseKind: KINDS.skeletonArcher, prefersShield: false },
  { id: "skeletonMage", name: "Skeleton Mage", group: "monster", role: "Undead Caster", family: "skeleton", baseKind: KINDS.skeletonMage, prefersShield: false },
  { id: "skeletonKnight", name: "Skeleton Knight", group: "monster", role: "Heavy Undead", family: "skeleton", baseKind: KINDS.skeletonKnight, prefersShield: true },
  { id: "slime", name: "Slime", group: "monster", role: "Melee Ooze", family: "slime", baseKind: KINDS.slime, prefersShield: false },
  { id: "acidSlime", name: "Acid Slime", group: "monster", role: "Acid Pools", family: "slime", baseKind: KINDS.acidSlime, prefersShield: false },
  { id: "bloatedSlime", name: "Bloated Slime", group: "monster", role: "Splits on Death", family: "slime", baseKind: KINDS.bloatedSlime, prefersShield: false },
];

export interface ArenaBoutConfig {
  enemyId: ArenaEnemyId;
  difficulty: ArenaDifficulty;
  count: number;
}

export const DEFAULT_ARENA_CONFIG: ArenaBoutConfig = {
  enemyId: "arenaSwordsman",
  difficulty: "uncommon",
  count: 1,
};

export const difficultyDef = (id: ArenaDifficulty): ArenaDifficultyDef =>
  ARENA_DIFFICULTIES.find((d) => d.id === id) ?? ARENA_DIFFICULTIES[0];

export const enemyDef = (id: ArenaEnemyId): ArenaEnemyDef =>
  ARENA_ENEMIES.find((e) => e.id === id) ?? ARENA_ENEMIES[0];

const emptyEquipment = (): ArmorEquipment & { finish?: Finishes; mainHand?: "mace" | "staff" | "dagger" } => {
  const eq = {} as ArmorEquipment & { finish?: Finishes; mainHand?: "mace" | "staff" | "dagger" };
  for (const s of ARMOR_SLOTS) eq[s] = false;
  return eq;
};

/**
 * Dress a humanoid opponent according to their archetype and selected gear difficulty.
 * Uses the game's real 16-piece rig + leather/cloth/plate finishes (`mace.ts`).
 */
function buildArenaGear(
  enemy: ArenaEnemyDef,
  diff: ArenaDifficulty,
): { equipment: ArmorEquipment; gearText: string } {
  const eq = emptyEquipment();
  if (enemy.family === "slime") {
    return { equipment: eq, gearText: "Gelatinous hide (scales with tier)" };
  }

  const weapon = enemy.baseKind.weapon;
  eq.sword = weapon === "sword" || (enemy.family === "human" && weapon === "staff");
  if (enemy.mainHand) eq.mainHand = enemy.mainHand;

  const isCaster = weapon === "staff";
  const isLight = weapon === "bow" || enemy.mainHand === "dagger";
  const finish: Finishes = {};
  let gearText = "";

  if (diff === "common") {
    eq.doublet = true;
    if (isCaster && enemy.family === "human") finish.doublet = "cloth";
    gearText = enemy.family === "skeleton" ? "Bare bones, common arms" : "Padded gambeson, no shield";
  } else if (diff === "uncommon") {
    if (isCaster) {
      eq.doublet = true;
      eq.tabard = enemy.family === "human";
      eq.cuisses = true;
      eq.greaves = true;
      eq.sabatons = true;
      for (const p of ["doublet", "tabard", "cuisses", "greaves", "sabatons"] as const) finish[p] = "cloth";
      gearText = "Scholar's cloth robes";
    } else {
      eq.helm = true;
      eq.cuirass = true;
      eq.doublet = true;
      eq.gauntlets = true;
      eq.cuisses = true;
      eq.greaves = true;
      eq.sabatons = true;
      for (const p of ["helm", "cuirass", "gauntlets", "cuisses", "greaves", "sabatons"] as const) finish[p] = "leather";
      gearText = "Leather cap, jerkin, gloves & boots";
    }
  } else if (diff === "rare") {
    if (isCaster) {
      eq.doublet = true;
      eq.tabard = enemy.family === "human";
      eq.gauntlets = true;
      eq.cuisses = true;
      eq.greaves = true;
      eq.sabatons = true;
      eq.cape = true;
      for (const p of ["doublet", "tabard", "gauntlets", "cuisses", "greaves", "sabatons", "cape"] as const) finish[p] = "cloth";
      gearText = "Reinforced robes & mantle";
    } else if (isLight) {
      eq.helm = true;
      eq.cuirass = true;
      eq.pauldrons = true;
      eq.doublet = true;
      eq.gauntlets = true;
      eq.cuisses = true;
      eq.greaves = true;
      eq.sabatons = true;
      eq.cape = true;
      for (const p of ["helm", "cuirass", "pauldrons", "gauntlets", "cuisses", "greaves", "sabatons", "cape"] as const) finish[p] = "leather";
      gearText = "Brigandine, leather kit & cloak";
    } else {
      eq.helm = true;
      eq.mail = true;
      eq.cuirass = true;
      eq.gauntlets = true;
      eq.greaves = true;
      eq.sabatons = true;
      eq.shield = enemy.prefersShield;
      gearText = eq.shield ? "Kettle helm, mail, half-plate & shield" : "Kettle helm, mail & half-plate";
    }
  } else if (diff === "epic") {
    if (isCaster) {
      eq.cuirass = true;
      eq.pauldrons = true;
      eq.doublet = true;
      eq.tabard = enemy.family === "human";
      eq.gauntlets = true;
      eq.cuisses = true;
      eq.greaves = true;
      eq.sabatons = true;
      eq.cape = true;
      for (const p of ["doublet", "tabard", "cuisses", "greaves", "sabatons", "cape"] as const) finish[p] = "cloth";
      gearText = "Battlemage plate shoulders, robe & cloak";
    } else if (isLight) {
      eq.helm = true;
      eq.gorget = true;
      eq.cuirass = true;
      eq.pauldrons = true;
      eq.gauntlets = true;
      eq.waist = true;
      eq.cuisses = true;
      eq.greaves = true;
      eq.sabatons = true;
      eq.cape = true;
      for (const p of ["helm", "cuisses", "greaves", "sabatons", "cape"] as const) finish[p] = "leather";
      gearText = "Steel-plated brigandine & cloak";
    } else {
      eq.helm = true;
      eq.gorget = true;
      eq.cuirass = true;
      eq.pauldrons = true;
      eq.arms = true;
      eq.gauntlets = true;
      eq.waist = true;
      eq.cuisses = true;
      eq.greaves = true;
      eq.sabatons = true;
      eq.mail = true;
      eq.cape = true;
      eq.shield = enemy.prefersShield;
      gearText = eq.shield ? "Full steel plate harness, cloak & shield" : "Full steel plate harness & cloak";
    }
  } else {
    // Legendary & Artifact: full harness + tabard + cape + shield.
    if (isCaster) {
      eq.helm = true;
      eq.gorget = true;
      eq.cuirass = true;
      eq.pauldrons = true;
      eq.doublet = true;
      eq.tabard = enemy.family === "human";
      eq.gauntlets = true;
      eq.cuisses = true;
      eq.greaves = true;
      eq.sabatons = true;
      eq.cape = true;
      for (const p of ["doublet", "tabard", "cape"] as const) finish[p] = "cloth";
      gearText = diff === "artifact" ? "Artifact battlemage harness & cloak" : "Masterwork battlemage plate & cloak";
    } else {
      eq.helm = true;
      eq.gorget = true;
      eq.cuirass = true;
      eq.pauldrons = true;
      eq.arms = true;
      eq.gauntlets = true;
      eq.waist = true;
      eq.cuisses = true;
      eq.greaves = true;
      eq.sabatons = true;
      eq.mail = true;
      eq.tabard = enemy.family === "human";
      eq.cape = true;
      eq.shield = enemy.prefersShield;
      gearText = diff === "artifact"
        ? (eq.shield ? "Artifact full plate, tabard, cloak & shield" : "Artifact full plate, tabard & cloak")
        : (eq.shield ? "Masterwork full plate, tabard & shield" : "Masterwork full plate & tabard");
    }
  }

  if (enemy.family === "human") eq.finish = finish;
  return { equipment: eq, gearText };
}

function buildArenaStats(enemy: ArenaEnemyDef, diffId: ArenaDifficulty, equipment: ArmorEquipment): MobStats {
  const diff = difficultyDef(diffId);
  const base = enemy.baseKind;
  const gearArmor = enemy.family === "slime" ? 0 : armorOf(equipment);
  return {
    maxHp: Math.round(base.hp * diff.hpMult),
    damage: Math.round(base.damage * RARITY_POWER[diffId]),
    armor: Math.round(base.armor * 0.4 + gearArmor + diff.armorBonus),
    attackEvery: Math.max(0.55, base.attackEvery / diff.atkSpeedMult),
    blockChance: equipment.shield ? Math.max(base.blockChance, diff.blockChance) : 0,
    speed: base.speed * diff.speedMult,
  };
}

export function describeArenaOpponent(
  enemyId: ArenaEnemyId,
  difficulty: ArenaDifficulty,
): { name: string; rarity: Rarity; hp: number; damage: number; armor: number; gearText: string } {
  const enemy = enemyDef(enemyId);
  const diff = difficultyDef(difficulty);
  const { equipment, gearText } = buildArenaGear(enemy, difficulty);
  const stats = buildArenaStats(enemy, difficulty, equipment);
  return {
    name: `${diff.title} ${enemy.name}`,
    rarity: difficulty,
    hp: stats.maxHp,
    damage: stats.damage,
    armor: stats.armor,
    gearText,
  };
}

const WALK_MS = 1.3;
const CHASE_MS = 3.1;
const HOP_S = 0.78;
const HOP_AIR: [number, number] = [0.22, 0.82];
const LUNGE_S = 0.5;
const DRIP_S = 1.1;
const PUDDLE_S = 7;
const PUDDLE_BURN = 7;
const MAX_PUDDLES = 24;
const ARROW_G = 6.5;
const ARROW_DRAG = 0.12;
const HEAD_BONUS = 1.5;
const STUCK_WALL_S = 60;
const STUCK_MOB_S = 8;
const PLAYER_R = 0.36;

export function createArenaSimulation(solid: (x: number, y: number, z: number) => boolean) {
  let seed = 0x41a7e29;
  const rng = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

  const mobs: MobAgent[] = [];
  const projectiles: Projectile[] = [];
  const puddles: AcidPuddle[] = [];
  const snares: Snare[] = [];
  const events: MobEvent[] = [];
  const homes = new Map<number, { x: number; z: number }>();
  let nextId = 1;
  let nextShot = 1;

  const clampInRing = (m: MobAgent, x: number, z: number) => {
    const pad = m.radius + 0.28;
    return {
      x: Math.max(RING.x0 + pad, Math.min(RING.x1 - pad, x)),
      z: Math.max(RING.z0 + pad, Math.min(RING.z1 - pad, z)),
    };
  };

  const makeAgent = (
    enemy: ArenaEnemyDef,
    diffId: ArenaDifficulty,
    wx: number,
    wz: number,
    overrideBase?: MobKind,
  ): MobAgent => {
    const diff = difficultyDef(diffId);
    const kind = overrideBase ?? enemy.baseKind;
    const { equipment } = overrideBase ? { equipment: buildArenaGear({ ...enemy, baseKind: overrideBase }, diffId).equipment } : buildArenaGear(enemy, diffId);
    const stats = overrideBase
      ? {
          maxHp: Math.round(overrideBase.hp * diff.hpMult),
          damage: Math.round(overrideBase.damage * RARITY_POWER[diffId]),
          armor: 0,
          attackEvery: Math.max(0.55, overrideBase.attackEvery / diff.atkSpeedMult),
          blockChance: 0,
          speed: overrideBase.speed * diff.speedMult,
        }
      : buildArenaStats(enemy, diffId, equipment);
    const scale = kind.scale * (diff.elite ? 1.06 : 1);
    const id = nextId++;
    const m: MobAgent = {
      id,
      kind,
      family: overrideBase ? overrideBase.family : enemy.family,
      name: overrideBase ? `${diff.title} ${overrideBase.name}` : `${diff.title} ${enemy.name}`,
      rarity: diffId,
      elite: diff.elite,
      mods: [diff.gearLabel],
      equipment,
      stats,
      scale,
      radius: kind.radius * scale,
      height: kind.height * scale,
      hp: stats.maxHp,
      hostile: false,
      notice: 0,
      dead: false,
      deadT: 0,
      homeRoomId: 0,
      cx: wx / CELL_M,
      cz: wz / CELL_M,
      wx,
      wy: 0,
      wz,
      yaw: -Math.PI / 2,
      vx: 0,
      vz: 0,
      path: [],
      repath: 0,
      gated: false,
      waitTimer: 0,
      stun: 0,
      kx: 0,
      kz: 0,
      flinch: 0,
      attackCd: 0.35 + rng() * 0.35,
      attack: false,
      blockT: 0,
      aimT: 0,
      loosed: false,
      hopU: rng(),
      lungeT: 0,
      dripCd: DRIP_S,
      target: 0,
      swings: 0,
    };
    const clamped = clampInRing(m, wx, wz);
    m.wx = clamped.x;
    m.wz = clamped.z;
    m.cx = m.wx / CELL_M;
    m.cz = m.wz / CELL_M;
    homes.set(m.id, { x: m.wx, z: m.wz });
    mobs.push(m);
    return m;
  };

  const clearBout = () => {
    mobs.length = 0;
    projectiles.length = 0;
    puddles.length = 0;
    snares.length = 0;
    events.length = 0;
    homes.clear();
  };

  /** Spawn 1..5 configured opponents in the middle of the fighting ground. */
  const spawnBout = (cfg: ArenaBoutConfig) => {
    clearBout();
    const count = Math.max(1, Math.min(MAX_ARENA_OPPONENTS, Math.floor(cfg.count)));
    const enemy = enemyDef(cfg.enemyId);
    for (let i = 0; i < count; i++) {
      let wx = ARENA_CENTER.x;
      let wz = ARENA_CENTER.z;
      if (count > 1) {
        // Neat formation right around the center of the ring, facing the gate.
        const mid = (count - 1) / 2;
        const offset = i - mid;
        wz = ARENA_CENTER.z + offset * 1.55;
        wx = ARENA_CENTER.x + Math.abs(offset) * 0.45;
      }
      makeAgent(enemy, cfg.difficulty, wx, wz);
    }
  };

  const turnTo = (m: MobAgent, yaw: number, rate: number, dt: number) => {
    const diff = Math.atan2(Math.sin(yaw - m.yaw), Math.cos(yaw - m.yaw));
    m.yaw += diff * Math.min(1, dt * rate);
  };

  const bodies: number[] = [];

  const moveToward = (m: MobAgent, i: number, tx: number, tz: number, speedM: number, dt: number): number => {
    let dx = tx - m.wx;
    let dz = tz - m.wz;
    const dist = Math.hypot(dx, dz) || 1;
    dx /= dist;
    dz /= dist;
    let sx = 0;
    let sz = 0;
    for (let j = 0; j < mobs.length; j++) {
      const o = mobs[j];
      if (i === j || o.dead) continue;
      const ox = m.wx - o.wx;
      const oz = m.wz - o.wz;
      const q = ox * ox + oz * oz;
      const gap = Math.max(0.75, m.radius + o.radius + 0.16);
      if (q < gap * gap && q > 1e-6) {
        const l = Math.sqrt(q);
        const push = (gap - l) * 3.0;
        sx += (ox / l) * push;
        sz += (oz / l) * push;
      }
    }
    for (let k = 0; k + 1 < bodies.length; k += 2) {
      const ox = m.wx - bodies[k];
      const oz = m.wz - bodies[k + 1];
      const q = ox * ox + oz * oz;
      const gap = Math.max(0.75, m.radius + 0.36);
      if (q < gap * gap && q > 1e-6) {
        const l = Math.sqrt(q);
        const push = (gap - l) * 3.2;
        sx += (ox / l) * push;
        sz += (oz / l) * push;
      }
    }
    const vx = dx * speedM + sx;
    const vz = dz * speedM + sz;
    const vLen = Math.hypot(vx, vz) || 1;
    const stepDist = Math.min(speedM * dt, vLen * dt);
    const next = clampInRing(m, m.wx + (vx / vLen) * stepDist, m.wz + (vz / vLen) * stepDist);
    const moved = Math.hypot(next.x - m.wx, next.z - m.wz);
    if (dt > 0) {
      m.vx = (next.x - m.wx) / dt;
      m.vz = (next.z - m.wz) / dt;
    }
    m.wx = next.x;
    m.wz = next.z;
    m.cx = m.wx / CELL_M;
    m.cz = m.wz / CELL_M;
    return moved;
  };

  const hopPace = (m: MobAgent, dt: number, moving: boolean): number => {
    if (m.family !== "slime") return 1;
    const before = m.hopU;
    m.hopU = (m.hopU + (dt / HOP_S) * (moving ? 1 : 0.35) * Math.pow(m.scale, -0.35)) % 1;
    if (moving && before < HOP_AIR[1] && (m.hopU >= HOP_AIR[1] || m.hopU < before)) events.push({ type: "hop", mob: m });
    if (!moving) return 0;
    return m.hopU > HOP_AIR[0] && m.hopU < HOP_AIR[1] ? 1 / (HOP_AIR[1] - HOP_AIR[0]) : 0;
  };

  const loose = (m: MobAgent, pl: PlayerView) => {
    const r = m.kind.ranged;
    if (!r) return;
    const fx = Math.sin(m.yaw);
    const fz = Math.cos(m.yaw);
    const sx = m.wx + fx * 0.45;
    const sy = m.wy + 1.38 * m.scale;
    const sz = m.wz + fz * 0.45;
    const tx = pl.wx + (rng() - 0.5) * (r.projectile === "arrow" ? 0.42 : 0.18);
    const ty = pl.wy + 1.15 + (rng() - 0.5) * 0.28;
    const tz = pl.wz + (rng() - 0.5) * (r.projectile === "arrow" ? 0.42 : 0.18);
    const dx = tx - sx;
    const dz = tz - sz;
    const flat = Math.hypot(dx, dz) || 1;
    const t = flat / r.speed;
    const dy = ty - sy + (r.projectile === "arrow" ? 0.5 * ARROW_G * t * t : 0);
    const len = Math.hypot(flat, dy) || 1;
    projectiles.push({
      id: nextShot++,
      kind: r.projectile,
      x: sx,
      y: sy,
      z: sz,
      vx: (dx / len) * r.speed,
      vy: (dy / len) * r.speed,
      vz: (dz / len) * r.speed,
      damage: m.stats.damage,
      from: m.id,
      life: r.projectile === "arrow" ? 2.4 : 3.2,
      stuck: false,
      dead: false,
    });
    m.loosed = true;
    events.push({ type: "loose", mob: m, projectile: r.projectile });
  };

  const hit = (id: number, dirX: number, dirZ: number, damage: number, soft = false): "blocked" | "hit" | "killed" | null => {
    const m = mobs.find((o) => o.id === id);
    if (!m || m.dead) return null;
    m.hostile = true;
    if (!soft && m.blockT > 0 && m.equipment.shield && Math.cos(m.yaw - Math.atan2(-dirX, -dirZ)) > 0.4) {
      m.blockT = Math.max(m.blockT, 0.3);
      return "blocked";
    }
    m.hp -= soft ? damage : damage * (1 - armorReduction(m.stats.armor));
    if (!soft) {
      m.flinch = 0.22;
      m.aimT = 0;
    }
    if (m.hp <= 0) {
      m.hp = 0;
      m.dead = true;
      m.deadT = 0;
      m.yaw = Math.atan2(-dirX, -dirZ);
      if (m.kind.id === "bloatedSlime") {
        const diffId = m.rarity as ArenaDifficulty;
        const enemy = enemyDef("bloatedSlime");
        for (let k = 0; k < 3; k++) {
          const a = m.yaw + Math.PI + (k - 1) * 1.1;
          const c = makeAgent(enemy, diffId, m.wx + Math.sin(a) * 0.45, m.wz + Math.cos(a) * 0.45, KINDS.slimelet);
          c.hostile = true;
          c.kx = (Math.sin(a) * 2.6) / CELL_M;
          c.kz = (Math.cos(a) * 2.6) / CELL_M;
          c.stun = 0.45;
          c.yaw = a;
          c.attackCd = 0.8 + k * 0.3;
        }
        events.push({ type: "split", mob: m });
      }
      return "killed";
    }
    if (soft) return "hit";
    const knock = m.family === "slime" ? 1.0 / m.scale : m.kind.boss ? 0.6 : 1.4;
    m.stun = m.kind.boss ? 0.18 : 0.32;
    m.lungeT = 0;
    m.kx = (dirX * knock) / CELL_M;
    m.kz = (dirZ * knock) / CELL_M;
    m.blockT = 0;
    m.attackCd = Math.min(m.attackCd, 0.45);
    return "hit";
  };

  const shoot = (x: number, y: number, z: number, vx: number, vy: number, vz: number, damage: number, headBonus = HEAD_BONUS, theirs = false) => {
    projectiles.push({ id: nextShot++, kind: "arrow", x, y, z, vx, vy, vz, damage, from: 0, life: 4, stuck: false, dead: false, headBonus, theirs });
  };

  const setSnare = (x: number, y: number, z: number) => {
    snares.push({ x, y, z, t: 0, life: SNARE_LIFE_S, caught: null, caughtT: 0 });
    if (snares.length > 3) snares.shift();
  };

  const stepProjectiles = (dt: number, party: PlayerView[]) => {
    for (const p of projectiles) {
      if (p.dead) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.dead = true;
        continue;
      }
      if (p.stuck) {
        if (p.stuckTo !== undefined) {
          const m = mobs.find((o) => o.id === p.stuckTo);
          if (!m || m.dead) {
            p.dead = true;
            continue;
          }
          const c = Math.cos(m.yaw);
          const s = Math.sin(m.yaw);
          p.x = m.wx + (p.ox ?? 0) * c + (p.oz ?? 0) * s;
          p.z = m.wz - (p.ox ?? 0) * s + (p.oz ?? 0) * c;
          p.y = m.wy + (p.oy ?? 1);
        }
        continue;
      }
      const caster = p.kind === "bolt" ? mobs.find((o) => o.id === p.from) : undefined;
      const pl = party[caster ? caster.target : 0] ?? party[0];
      if (p.kind === "bolt" && pl && !pl.dead && inArena(pl.wx, pl.wz)) {
        const tx = pl.wx - p.x;
        const ty = pl.wy + 1.15 - p.y;
        const tz = pl.wz - p.z;
        const tl = Math.hypot(tx, ty, tz) || 1;
        const sp = Math.hypot(p.vx, p.vy, p.vz) || 1;
        const k = Math.min(1, dt * 1.3);
        p.vx += ((tx / tl) * sp - p.vx) * k;
        p.vy += ((ty / tl) * sp - p.vy) * k;
        p.vz += ((tz / tl) * sp - p.vz) * k;
      } else if (p.kind === "arrow") {
        p.vy -= ARROW_G * dt;
        const drag = Math.exp(-ARROW_DRAG * dt);
        p.vx *= drag;
        p.vy *= drag;
        p.vz *= drag;
      }
      const n = Math.max(1, Math.ceil((Math.hypot(p.vx, p.vy, p.vz) * dt) / 0.2));
      for (let k = 0; k < n && !p.dead && !p.stuck; k++) {
        p.x += (p.vx * dt) / n;
        p.y += (p.vy * dt) / n;
        p.z += (p.vz * dt) / n;
        if (p.from === 0) {
          for (const m of mobs) {
            if (m.dead) continue;
            const hy = Math.max(m.wy + 0.1, Math.min(m.wy + m.height, p.y));
            if (Math.hypot(p.x - m.wx, p.y - hy, p.z - m.wz) < m.radius + 0.06) {
              const sp = Math.hypot(p.vx, p.vz) || 1;
              const head = m.family !== "slime" && p.y > m.wy + m.height * 0.86;
              const before = m.hp;
              const result = hit(m.id, p.vx / sp, p.vz / sp, p.damage * (head ? p.headBonus ?? HEAD_BONUS : 1));
              if (result) events.push({ type: "struck", mob: m, result, head, dealt: before - m.hp, mine: !p.theirs });
              if (result === "hit") {
                const c = Math.cos(m.yaw);
                const s = Math.sin(m.yaw);
                const dx = p.x - m.wx;
                const dz = p.z - m.wz;
                p.stuck = true;
                p.stuckTo = m.id;
                p.ox = dx * c - dz * s;
                p.oz = dx * s + dz * c;
                p.oy = p.y - m.wy;
                p.life = STUCK_MOB_S;
              } else p.dead = true;
              break;
            }
          }
          // It struck a monster (dead or stuck in him): do not also test the wall or floor.
          if (p.dead || p.stuck) break;
        }
        if (p.from !== 0) {
          // A monster's arrow or bolt can strike another monster in its path (friendly fire).
          for (const m of mobs) {
            if (m.dead || m.id === p.from) continue;
            const hy = Math.max(m.wy + 0.1, Math.min(m.wy + m.height, p.y));
            if (Math.hypot(p.x - m.wx, p.y - hy, p.z - m.wz) < m.radius + 0.06) {
              const sp = Math.hypot(p.vx, p.vz) || 1;
              const before = m.hp;
              const result = hit(m.id, p.vx / sp, p.vz / sp, p.damage);
              if (result) events.push({ type: "struck", mob: m, result, head: false, dealt: before - m.hp, mine: false, friendly: true });
              p.dead = true;
              break;
            }
          }
          if (p.dead) break;
          for (let w = 0; w < party.length; w++) {
            const f = party[w];
            if (f.dead || !inArena(f.wx, f.wz)) continue;
            const hy = Math.max(f.wy + 0.2, Math.min(f.wy + 1.65, p.y));
            if (Math.hypot(p.x - f.wx, p.y - hy, p.z - f.wz) < PLAYER_R) {
              p.dead = true;
              events.push({
                type: "hit",
                mob: mobs.find((o) => o.id === p.from) ?? mobs[0],
                damage: p.damage,
                fromX: p.x - p.vx,
                fromZ: p.z - p.vz,
                blockable: true,
                how: p.kind,
                who: w,
                head: p.y > f.wy + 1.45,
              });
              break;
            }
          }
          if (p.dead) break;
        }
        if (p.y <= 0.02 || solid(p.x, p.y, p.z)) {
          events.push({ type: "impact", projectile: p, wall: true });
          if (p.kind === "arrow") {
            const sp = Math.hypot(p.vx, p.vy, p.vz) || 1;
            p.x -= (p.vx / sp) * 0.12;
            p.y = Math.max(0.03, p.y - (p.vy / sp) * 0.12);
            p.z -= (p.vz / sp) * 0.12;
            p.stuck = true;
            p.life = p.from === 0 ? STUCK_WALL_S : 9;
          } else p.dead = true;
        }
      }
    }
    if (projectiles.length > 60) {
      const live = projectiles.filter((p) => !p.dead);
      projectiles.length = 0;
      projectiles.push(...live);
    }
  };

  const acidTick: number[] = [];
  const acidMobTick = new Map<number, number>();
  const stepPuddles = (dt: number, party: PlayerView[]) => {
    for (const p of puddles) p.t += dt;
    for (let i = puddles.length - 1; i >= 0; i--) if (puddles[i].t > puddles[i].life) puddles.splice(i, 1);
    for (let w = 0; w < party.length; w++) {
      const pl = party[w];
      acidTick[w] = (acidTick[w] ?? 0) - dt;
      if (pl.dead || !inArena(pl.wx, pl.wz) || acidTick[w] > 0) continue;
      for (const p of puddles) {
        const fresh = Math.min(1, (p.life - p.t) / 1.5);
        if (fresh > 0.2 && Math.hypot(p.x - pl.wx, p.z - pl.wz) < p.r && Math.abs(p.y - pl.wy) < 0.6) {
          acidTick[w] = 0.5;
          const owner = mobs.find((m) => m.kind.id === "acidSlime") ?? mobs[0];
          if (owner) events.push({ type: "hit", mob: owner, damage: PUDDLE_BURN * 0.5, fromX: p.x, fromZ: p.z, blockable: false, how: "acid", who: w });
          break;
        }
      }
    }
    // Acid pools burn other monsters standing in them too (acid slimes are inured to their own).
    for (const m of mobs) {
      if (m.dead || m.kind.id === "acidSlime") continue;
      const left = (acidMobTick.get(m.id) ?? 0) - dt;
      acidMobTick.set(m.id, left);
      if (left > 0) continue;
      for (const p of puddles) {
        const fresh = Math.min(1, (p.life - p.t) / 1.5);
        if (fresh > 0.2 && Math.hypot(p.x - m.wx, p.z - m.wz) < p.r && Math.abs(p.y - m.wy) < 0.6) {
          acidMobTick.set(m.id, 0.5);
          const before = m.hp;
          const result = hit(m.id, 0, 0, PUDDLE_BURN * 0.5, true);
          if (result) events.push({ type: "struck", mob: m, result, head: false, dealt: before - m.hp, mine: false, friendly: true });
          break;
        }
      }
    }
  };

  const stepSnares = (dt: number) => {
    for (const q of snares) {
      q.t += dt;
      if (q.caught !== null) q.caughtT += dt;
    }
    for (let i = snares.length - 1; i >= 0; i--) {
      const q = snares[i];
      if ((q.caught === null && q.t > q.life) || q.caughtT > SNARE_HOLD_S + 1.5) snares.splice(i, 1);
    }
    for (const q of snares) {
      if (q.t < SNARE_ARM_S) continue;
      if (q.caught !== null) {
        const m = mobs.find((o) => o.id === q.caught);
        if (m && !m.dead && q.caughtT < (m.kind.boss ? 1.2 : SNARE_HOLD_S)) {
          m.stun = Math.max(m.stun, 0.1);
          m.kx = m.kz = 0;
        }
        continue;
      }
      const m = mobs.find((o) => !o.dead && Math.hypot(o.wx - q.x, o.wz - q.z) < 0.35 + o.radius * 0.6);
      if (!m) continue;
      q.caught = m.id;
      q.caughtT = 0;
      m.blockT = 0;
      const before = m.hp;
      const result = hit(m.id, 0, 0, SNARE_BITE);
      if (result) events.push({ type: "struck", mob: m, result, head: false, dealt: before - m.hp, mine: true });
      events.push({ type: "snared", mob: m, snare: q });
      if (!m.dead) {
        m.stun = m.kind.boss ? 1.2 : SNARE_HOLD_S;
        m.kx = m.kz = 0;
      }
    }
  };

  const step = (dt: number, me: PlayerView, others: PlayerView[] = []) => {
    events.length = 0;
    if (!mobs.length && !projectiles.length && !puddles.length && !snares.length) return;
    const party = others.length ? [me, ...others] : [me];
    bodies.length = 0;
    for (const f of party) {
      if (!f.dead && inArena(f.wx, f.wz)) bodies.push(f.wx, f.wz);
    }

    for (let i = 0; i < mobs.length; i++) {
      const m = mobs[i];
      m.attack = false;
      m.loosed = false;
      m.flinch *= Math.exp(-dt * 6);
      if (m.dead) {
        m.deadT += dt;
        m.vx = m.vz = 0;
        continue;
      }
      m.attackCd -= dt;
      m.blockT -= dt;
      if (m.stun > 0) {
        m.stun -= dt;
        m.aimT = 0;
        const next = clampInRing(m, m.wx + m.kx * CELL_M * dt, m.wz + m.kz * CELL_M * dt);
        m.vx = (next.x - m.wx) / Math.max(dt, 1e-4);
        m.vz = (next.z - m.wz) / Math.max(dt, 1e-4);
        m.wx = next.x;
        m.wz = next.z;
        m.cx = m.wx / CELL_M;
        m.cz = m.wz / CELL_M;
        const drag = Math.exp(-dt * 7);
        m.kx *= drag;
        m.kz *= drag;
        continue;
      }

      if (m.kind.id === "acidSlime" && Math.hypot(m.vx, m.vz) > 0.2) {
        m.dripCd -= dt;
        if (m.dripCd <= 0) {
          m.dripCd = DRIP_S;
          puddles.push({ x: m.wx, y: m.wy, z: m.wz, r: 0.55 + rng() * 0.2, t: 0, life: PUDDLE_S });
          if (puddles.length > MAX_PUDDLES) puddles.shift();
        }
      }

      // Pick the nearest living visible challenger inside the fighting ground.
      let targetIdx = -1;
      let targetDist = Infinity;
      for (let w = 0; w < party.length; w++) {
        const f = party[w];
        if (f.dead || f.hidden || !inArena(f.wx, f.wz)) continue;
        const d = Math.hypot(f.wx - m.wx, f.wz - m.wz);
        if (d < targetDist) {
          targetDist = d;
          targetIdx = w;
        }
      }

      if (targetIdx < 0) {
        // Challenger stepped out or fell: hold the sand around the middle, waiting.
        m.hostile = false;
        m.aimT = 0;
        m.lungeT = 0;
        m.blockT = 0;
        const home = homes.get(m.id) ?? ARENA_CENTER;
        const dh = Math.hypot(home.x - m.wx, home.z - m.wz);
        if (dh > 0.35) {
          const speed = WALK_MS * m.stats.speed * hopPace(m, dt, true);
          moveToward(m, i, home.x, home.z, speed, dt);
          turnTo(m, Math.atan2(m.vx, m.vz) || -Math.PI / 2, 7, dt);
        } else {
          m.vx = m.vz = 0;
          hopPace(m, dt, false);
          const lookAtMe = inArena(me.wx, me.wz) ? Math.atan2(me.wx - m.wx, me.wz - m.wz) : -Math.PI / 2;
          turnTo(m, lookAtMe, 5, dt);
        }
        continue;
      }

      m.target = targetIdx;
      m.hostile = true;
      const pl = party[targetIdx];
      const toX = pl.wx - m.wx;
      const toZ = pl.wz - m.wz;
      const distM = Math.hypot(toX, toZ);
      const facePlayer = Math.atan2(toX, toZ);

      const r = m.kind.ranged;
      if (r) {
        if (m.aimT > 0) {
          m.vx = m.vz = 0;
          turnTo(m, facePlayer, 7, dt);
          m.aimT -= dt;
          if (m.aimT <= 0) {
            m.aimT = 0;
            loose(m, pl);
            m.attackCd = m.stats.attackEvery * (0.85 + rng() * 0.3);
          }
        } else if (distM > r.max) {
          const speed = CHASE_MS * m.stats.speed * 0.85;
          moveToward(m, i, pl.wx, pl.wz, speed, dt);
          turnTo(m, facePlayer, 9, dt);
        } else if (distM < r.min) {
          const ax = m.wx - (toX / (distM || 1)) * 2.5;
          const az = m.wz - (toZ / (distM || 1)) * 2.5;
          const moved = moveToward(m, i, ax, az, WALK_MS * 1.15 * m.stats.speed, dt);
          turnTo(m, facePlayer, 9, dt);
          if ((moved < 0.002 || distM < 1.6) && m.attackCd <= 0) m.aimT = r.windup * 0.7;
        } else {
          m.vx = m.vz = 0;
          turnTo(m, facePlayer, 8, dt);
          if (m.attackCd <= 0 && Math.cos(m.yaw - facePlayer) > 0.8) m.aimT = r.windup;
        }
        continue;
      }

      if (pl.swingStarted && distM < 3 && rng() < m.stats.blockChance) m.blockT = 0.75;
      if (m.lungeT > 0) {
        const before = m.lungeT;
        m.lungeT -= dt;
        const fx = Math.sin(m.yaw);
        const fz = Math.cos(m.yaw);
        const pace = (m.lungeT > LUNGE_S * 0.35 ? 2.4 : 0.4) * m.scale ** 0.5;
        moveToward(m, i, m.wx + fx, m.wz + fz, pace, dt);
        if (before > LUNGE_S * 0.45 && m.lungeT <= LUNGE_S * 0.45) {
          const lungeReach = m.kind.reach + m.radius + 0.45;
          // Friendly fire: another monster caught in the lunge takes the blow instead of the fighter.
          let victim: MobAgent | null = null;
          let bestD = Infinity;
          for (const o of mobs) {
            if (o === m || o.dead) continue;
            const ox = o.wx - m.wx;
            const oz = o.wz - m.wz;
            const d = Math.hypot(ox, oz);
            if (d > lungeReach + o.radius) continue;
            if (d > 0.05 && (ox * fx + oz * fz) / d < 0.35) continue;
            if (d < bestD) {
              bestD = d;
              victim = o;
            }
          }
          if (victim) {
            const hpBefore = victim.hp;
            const result = hit(victim.id, fx, fz, m.stats.damage);
            if (result) events.push({ type: "struck", mob: victim, result, head: false, dealt: hpBefore - victim.hp, mine: false, friendly: true });
          } else if (distM < lungeReach) {
            events.push({ type: "hit", mob: m, damage: m.stats.damage, fromX: m.wx, fromZ: m.wz, blockable: true, how: "lunge", who: m.target });
          }
        }
        if (m.lungeT <= 0) m.lungeT = 0;
        continue;
      }

      const reach = m.kind.reach + (m.family === "slime" ? m.radius : 0);
      if (distM > reach) {
        const speed = (m.blockT > 0 ? 0.35 : 1) * CHASE_MS * m.stats.speed * hopPace(m, dt, true);
        moveToward(m, i, pl.wx, pl.wz, speed, dt);
        turnTo(m, distM < 4 ? facePlayer : Math.atan2(m.vx, m.vz) || m.yaw, 10, dt);
      } else {
        m.vx = m.vz = 0;
        turnTo(m, facePlayer, 9, dt);
        const facing = Math.cos(m.yaw - facePlayer) > 0.85;
        if (m.attackCd <= 0 && m.blockT <= 0 && facing) {
          m.attackCd = m.stats.attackEvery * (0.85 + rng() * 0.3);
          if (m.family === "slime") m.lungeT = LUNGE_S;
          else {
            m.attack = true;
            m.swings++;
          }
        }
        hopPace(m, dt, false);
      }
    }

    stepProjectiles(dt, party);
    stepPuddles(dt, party);
    stepSnares(dt);
  };

  return { mobs, projectiles, puddles, snares, events, step, hit, shoot, setSnare, spawnBout, clearBout };
}

export type ArenaSim = ReturnType<typeof createArenaSimulation>;
