// A party's dive: everyone builds the same floor from the run's seed, and one game (the authority:
// the first of the party, in order, still on the floor) runs the monsters for all of them. It
// streams them ten times a second; the others ease their copies toward that (mobSim `mirror`), and
// send their blows and arrows back to be struck on the authority's floor. A monster's blow on a
// teammate is sent to him and lands in his game, where his shield and armour count. Skeleton cuts
// are the exception: every game sweeps the mirrored swords against its own player.
//
// When the authority leaves the floor (back up to town, out through a portal, or offline), the next
// one in the party takes over the monsters from his copy, as they stand.
import { ITEM_DEFS, type Grid } from "../items";
import { KINDS, type MobKindId } from "../monsters/kinds";
import type { createMobSimulation, MobAgent } from "../mobSim";
import { sanitizeItem } from "../stats";
import { mp, type RunStatus, type RunView } from "./mp";

type Sim = ReturnType<typeof createMobSimulation>;

/** id, cx, cz, yaw (x100), hp (x10), flags (1 hostile, 2 dead, 4 shield up), swings, aim, lunge (x100). */
type MobRow = [number, number, number, number, number, number, number, number, number];
/** A monster the authority made since the floor was built: id, kind, room, elite. */
type NewRow = [number, string, number, 0 | 1];
/** id, x, y, z (x100), vx, vy, vz (x10), kind (0 arrow, 1 bolt), stuck, from. */
type ShotRow = [number, number, number, number, number, number, number, 0 | 1, 0 | 1, number];
/** x, y, z, r, t, life (x100). */
type PuddleRow = [number, number, number, number, number, number];

interface MobSnap {
  m: MobRow[];
  n: NewRow[];
  pr: ShotRow[];
  pu: PuddleRow[];
}

export interface HitIn {
  id: number;
  dx: number;
  dz: number;
  dmg: number;
}
export interface ShotIn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  dmg: number;
  /** What a headshot multiplies it by (the shooter's headshot damage). */
  hb?: number;
}
export interface HurtIn {
  mob: number;
  dmg: number;
  fx: number;
  fz: number;
  bl: boolean;
  how: "blade" | "lunge" | "arrow" | "bolt" | "acid";
  /** It struck the head. */
  hd?: boolean;
}
export interface DoorIn {
  i: number;
  open: boolean;
  x: number;
  z: number;
}

/** A sack on the ground as it now is (dropped, added to, or picked from): every game keeps the latest. */
/** A spell another player cast, where its light goes (only drawn; its effect is his game's). */
export interface SpellFxIn {
  spell: string;
  x: number;
  y: number;
  z: number;
  from: string;
}

export interface PileIn {
  id: string;
  x: number;
  y: number;
  z: number;
  grid: Grid;
}

const SNAP_S = 0.1;
/** A blow older than this when his game gets to it (it was paused) is dropped, not piled on. */
const HURT_TTL_MS = 1500;
/** Calm monsters further than this from every teammate go in every tenth snapshot only. */
const NEAR_M = 34;

const r2 = (v: number) => Math.round(v * 100);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const numOr = (v: unknown, d: number, lo: number, hi: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};
const intOr = (v: unknown, d: number, lo: number, hi: number): number => Math.floor(numOr(v, d, lo, hi));
const HOWS = ["blade", "lunge", "arrow", "bolt", "acid"] as const;
type How = (typeof HOWS)[number];
const isHow = (v: unknown): v is How => typeof v === "string" && (HOWS as readonly string[]).indexOf(v) >= 0;

function cleanGrid(raw: unknown): Grid | null {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as Partial<Grid>;
  if (!isNum(g.w) || !isNum(g.h) || !Number.isInteger(g.w) || !Number.isInteger(g.h) || g.w < 1 || g.h < 1 || g.w > 32 || g.h > 32) return null;
  if (!Array.isArray(g.items) || g.items.length > 64) return null;
  const items: Grid["items"] = [];
  const uids = new Set<string>();
  const used: boolean[] = [];
  for (let i = 0; i < g.w * g.h; i++) used.push(false);
  for (const p of g.items) {
    if (!p || typeof p !== "object") continue;
    const placed = p as Partial<Grid["items"][number]>;
    const item = sanitizeItem(placed.item);
    if (!item || uids.has(item.uid)) continue;
    const x = intOr(placed.x, -1, -1, 31);
    const y = intOr(placed.y, -1, -1, 31);
    const d = ITEM_DEFS[item.id];
    if (x < 0 || y < 0 || x + d.w > g.w || y + d.h > g.h) continue;
    let clash = false;
    for (let yy = y; yy < y + d.h && !clash; yy++) for (let xx = x; xx < x + d.w; xx++) if (used[yy * g.w + xx]) clash = true;
    if (clash) continue;
    for (let yy = y; yy < y + d.h; yy++) for (let xx = x; xx < x + d.w; xx++) used[yy * g.w + xx] = true;
    uids.add(item.uid);
    items.push({ item, x, y });
  }
  return { w: g.w, h: g.h, items };
}

const isId = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= 0 && v <= 1_000_000;

const isMobSnap = (v: unknown): v is MobSnap => {
  const s = v as Partial<MobSnap>;
  if (!s || typeof s !== "object") return false;
  if (!Array.isArray(s.m) || !Array.isArray(s.n) || !Array.isArray(s.pr) || !Array.isArray(s.pu)) return false;
  if (s.m.length > 512 || s.n.length > 128 || s.pr.length > 256 || s.pu.length > 256) return false;
  if (!s.m.every((r) => Array.isArray(r) && r.length >= 9 && isId(r[0]) && r.slice(1, 9).every(isNum))) return false;
  if (
    !s.n.every(
      (r) =>
        Array.isArray(r) &&
        r.length >= 4 &&
        isId(r[0]) &&
        typeof r[1] === "string" &&
        Object.prototype.hasOwnProperty.call(KINDS, r[1]) &&
        isNum(r[2]) &&
        (r[3] === 0 || r[3] === 1)
    )
  )
    return false;
  if (
    !s.pr.every(
      (r) =>
        Array.isArray(r) &&
        r.length >= 10 &&
        isId(r[0]) &&
        r.slice(1, 7).every(isNum) &&
        (r[7] === 0 || r[7] === 1) &&
        (r[8] === 0 || r[8] === 1) &&
        isNum(r[9])
    )
  )
    return false;
  return s.pu.every((r) => Array.isArray(r) && r.length >= 6 && r.slice(0, 6).every(isNum));
};

function cleanHit(m: Record<string, unknown>): HitIn | null {
  if (!isNum(m.id) || !isNum(m.dx) || !isNum(m.dz) || !isNum(m.dmg)) return null;
  return { id: Math.floor(m.id), dx: numOr(m.dx, 0, -1, 1), dz: numOr(m.dz, 0, -1, 1), dmg: numOr(m.dmg, 0, 0, 1000) };
}

function cleanShot(m: Record<string, unknown>): ShotIn | null {
  if (!isNum(m.x) || !isNum(m.y) || !isNum(m.z) || !isNum(m.vx) || !isNum(m.vy) || !isNum(m.vz) || !isNum(m.dmg)) return null;
  const s: ShotIn = {
    x: numOr(m.x, 0, -10000, 10000),
    y: numOr(m.y, 0, -10000, 10000),
    z: numOr(m.z, 0, -10000, 10000),
    vx: numOr(m.vx, 0, -1000, 1000),
    vy: numOr(m.vy, 0, -1000, 1000),
    vz: numOr(m.vz, 0, -1000, 1000),
    dmg: numOr(m.dmg, 0, 0, 1000),
  };
  if (isNum(m.hb)) s.hb = Math.max(1, Math.min(3, m.hb));
  return s;
}

function cleanHurt(m: Record<string, unknown>): HurtIn | null {
  if (!isNum(m.mob) || !isNum(m.dmg) || !isNum(m.fx) || !isNum(m.fz) || !isHow(m.how)) return null;
  return {
    mob: Math.floor(m.mob),
    dmg: numOr(m.dmg, 0, 0, 1000),
    fx: numOr(m.fx, 0, -10000, 10000),
    fz: numOr(m.fz, 0, -10000, 10000),
    bl: !!m.bl,
    how: m.how,
    hd: !!m.hd,
  };
}

export function createCoop(run: RunView) {
  const me = () => mp.state.me ?? "";
  let status: Record<string, RunStatus> = { ...run.status };
  let away: Record<string, boolean> = { ...(run.away ?? {}) };
  let authority = "";
  /** The monsters' count on the authority's floor as built (higher ids were made later). */
  let builtMobs = -1;
  const snaps: MobSnap[] = [];
  const hits: HitIn[] = [];
  const shots: ShotIn[] = [];
  /** Snares a teammate set, for the authority's floor. */
  const snares: Array<{ x: number; y: number; z: number }> = [];
  /** Blows on him, stamped when they came in (performance.now()). */
  const hurts: Array<HurtIn & { at: number }> = [];
  const doors: DoorIn[] = [];
  /** Traps a teammate set off (traps.ts: a boulder's wire, burners), by index on the shared floor. */
  const trapsIn: Array<{ i: number; dir: number }> = [];
  /** Healing a teammate's spell sent him, and spell lights the others cast (for show). */
  const heals: Array<{ amount: number; at: number }> = [];
  const spellFx: SpellFxIn[] = [];
  /** Sacks the others dropped or picked from, and who wants to hear of them (the loot screen). */
  let pileSink: ((p: PileIn) => void) | null = null;
  let snapT = 0;
  let snapN = 0;

  const onFloor = (st: RunStatus | undefined) => st === "in" || st === "dead";
  /**
   * The hub says whose game runs the monsters (the one there was while he is on the floor and
   * playing, then the first in party order who is), so a teammate joining late agrees with all.
   * Alone (the party broke up), it is this game.
   */
  const pick = (auth: string) => {
    authority = auth;
  };
  pick(run.auth ?? "");

  const offs = [
    mp.on("runstate", (m) => {
      if (m.run !== run.id) return;
      status = { ...(m.status as Record<string, RunStatus>) };
      away = { ...((m.away as Record<string, boolean>) ?? {}) };
      if (Array.isArray(m.members)) run.members = (m.members as string[]).slice();
      pick(String(m.auth ?? ""));
    }),
    mp.on("party", (m) => {
      // The party broke up (the others went offline): he plays the rest of the floor alone.
      if (!m.party) {
        for (const id of Object.keys(status)) if (id !== me()) status[id] = "out";
        pick(me());
      }
    }),
    mp.on("g", (m) => {
      const from = typeof m.from === "string" ? m.from : "";
      if (!from || from === me()) return;
      switch (m.k) {
        case "mobs":
          if (from === authority && isMobSnap(m)) {
            snaps.push(m);
            if (snaps.length > 4) snaps.shift();
          }
          return;
        case "hit": {
          const h = cleanHit(m);
          if (h) hits.push(h);
          return;
        }
        case "shot": {
          const s = cleanShot(m);
          if (s) shots.push(s);
          return;
        }
        case "snare":
          if (isNum(m.x) && isNum(m.y) && isNum(m.z)) {
            snares.push({
              x: numOr(m.x, 0, -10000, 10000),
              y: numOr(m.y, 0, -10000, 10000),
              z: numOr(m.z, 0, -10000, 10000),
            });
          }
          return;
        case "hurt":
          if (from === authority) {
            const h = cleanHurt(m);
            if (h) hurts.push({ ...h, at: performance.now() });
          }
          return;
        case "heal":
          heals.push({ amount: numOr(m.amount, 0, 0, 200), at: performance.now() });
          return;
        case "spellfx":
          if (isNum(m.x) && isNum(m.y) && isNum(m.z)) {
            spellFx.push({
              spell: String(m.spell ?? "").slice(0, 32),
              x: numOr(m.x, 0, -10000, 10000),
              y: numOr(m.y, 0, -10000, 10000),
              z: numOr(m.z, 0, -10000, 10000),
              from,
            });
            if (spellFx.length > 16) spellFx.shift();
          }
          return;
        case "door":
          if (isNum(m.i) && isNum(m.x) && isNum(m.z)) {
            doors.push({
              i: intOr(m.i, 0, 0, 255),
              open: !!m.open,
              x: numOr(m.x, 0, -10000, 10000),
              z: numOr(m.z, 0, -10000, 10000),
            });
          }
          return;
        case "trap":
          trapsIn.push({ i: intOr(m.i, 0, 0, 1000), dir: isNum(m.dir) && m.dir < 0 ? -1 : 1 });
          if (trapsIn.length > 16) trapsIn.shift();
          return;
        case "pile": {
          if (typeof m.id !== "string" || !m.id.startsWith("pile-") || m.id.length > 80) return;
          if (!isNum(m.x) || !isNum(m.y) || !isNum(m.z)) return;
          const grid = cleanGrid(m.grid);
          if (!grid) return;
          pileSink?.({
            id: m.id,
            x: numOr(m.x, 0, -10000, 10000),
            y: numOr(m.y, 0, -10000, 10000),
            z: numOr(m.z, 0, -10000, 10000),
            grid,
          });
          return;
        }
      }
    }),
  ];

  const encode = (sim: Sim, mates: Array<{ x: number; z: number }>, full: boolean): MobSnap => {
    const near = (m: MobAgent) => mates.some((t) => Math.hypot(t.x - m.wx, t.z - m.wz) < NEAR_M);
    const m: MobRow[] = [];
    const n: NewRow[] = [];
    for (const a of sim.mobs) {
      if (a.id > builtMobs) n.push([a.id, a.kind.id, a.homeRoomId, a.elite ? 1 : 0]);
      const recent = !a.dead || a.deadT < 3;
      if (!full && !(recent && (a.hostile || a.dead || near(a)))) continue;
      m.push([
        a.id,
        r2(a.cx),
        r2(a.cz),
        r2(a.yaw),
        Math.round(a.hp * 10),
        (a.hostile ? 1 : 0) | (a.dead ? 2 : 0) | (a.blockT > 0 ? 4 : 0),
        a.swings,
        r2(a.aimT),
        r2(a.lungeT),
      ]);
    }
    const pr: ShotRow[] = [];
    for (const p of sim.projectiles) {
      if (p.dead) continue;
      pr.push([p.id, r2(p.x), r2(p.y), r2(p.z), Math.round(p.vx * 10), Math.round(p.vy * 10), Math.round(p.vz * 10), p.kind === "bolt" ? 1 : 0, p.stuck ? 1 : 0, p.from]);
    }
    const pu: PuddleRow[] = sim.puddles.map((q) => [r2(q.x), r2(q.y), r2(q.z), r2(q.r), r2(q.t), r2(q.life)]);
    return { m, n, pr, pu };
  };

  const apply = (sim: Sim, s: MobSnap) => {
    const byId = new Map(sim.mobs.map((a) => [a.id, a]));
    for (const [id, kind, room, elite] of s.n) {
      if (byId.has(id)) continue;
      const row = s.m.find((r) => r[0] === id);
      if (!row) continue;
      byId.set(id, sim.adopt(id, kind as MobKindId, numOr(row[1], 0, -1e6, 1e6) / 100, numOr(row[2], 0, -1e6, 1e6) / 100, intOr(room, 0, 0, 999), !!elite));
    }
    const now = performance.now();
    for (const r of s.m) {
      const a = byId.get(r[0]);
      if (!a) continue;
      const [, cx, cz, yaw, hp, flags, swings, aim, lunge] = r;
      const y = numOr(yaw, 0, -1e5, 1e5) / 100;
      a.net = { cx: numOr(cx, 0, -1e6, 1e6) / 100, cz: numOr(cz, 0, -1e6, 1e6) / 100, yaw: y, seen: now };
      const h = numOr(hp, 0, 0, 1e7) / 10;
      if (h < a.hp - 0.05) a.flinch = 0.22;
      a.hp = h;
      const f = intOr(flags, 0, 0, 7);
      a.hostile = !!(f & 1);
      const dead = !!(f & 2);
      if (dead && !a.dead) {
        a.dead = true;
        a.deadT = 0;
        a.yaw = y;
      } else if (!dead && a.dead) a.dead = false;
      a.blockT = f & 4 ? 0.3 : Math.min(a.blockT, 0);
      const sw = Math.max(0, Math.floor(numOr(swings, a.swings, 0, 1e9)));
      if (sw > a.swings) a.attack = true;
      a.swings = sw;
      a.aimT = numOr(aim, 0, -1e5, 1e5) / 100;
      a.lungeT = numOr(lunge, 0, -1e5, 1e5) / 100;
    }
    // Projectiles and puddles: the authority's, as they are.
    const old = new Map(sim.projectiles.map((p) => [p.id, p]));
    sim.projectiles.length = 0;
    for (const [id, x, y, z, vx, vy, vz, kind, stuck, from] of s.pr) {
      const p = old.get(id) ?? { id, kind: kind ? "bolt" : "arrow", x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, damage: 0, from, life: 3, stuck: false, dead: false };
      p.x = numOr(x, 0, -1e6, 1e6) / 100;
      p.y = numOr(y, 0, -1e6, 1e6) / 100;
      p.z = numOr(z, 0, -1e6, 1e6) / 100;
      p.vx = numOr(vx, 0, -1e5, 1e5) / 10;
      p.vy = numOr(vy, 0, -1e5, 1e5) / 10;
      p.vz = numOr(vz, 0, -1e5, 1e5) / 10;
      p.stuck = !!stuck;
      sim.projectiles.push(p as (typeof sim.projectiles)[number]);
    }
    sim.puddles.length = 0;
    for (const [x, y, z, r, t, life] of s.pu) {
      sim.puddles.push({
        x: numOr(x, 0, -1e6, 1e6) / 100,
        y: numOr(y, 0, -1e6, 1e6) / 100,
        z: numOr(z, 0, -1e6, 1e6) / 100,
        r: numOr(r, 0, 0, 1e5) / 100,
        t: numOr(t, 0, 0, 1e7) / 100,
        life: numOr(life, 0, 0, 1e7) / 100,
      });
    }
  };

  return {
    run,
    status: () => status,
    authority: () => authority,
    /** This game runs the monsters (also when he is alone on the floor). */
    leads: () => authority === me() || !authority,
    /** His game is paused (window hidden): the monsters leave him be until he is back. */
    isAway: (id: string) => !!away[id],
    /** The others on the floor (alive or down, not gone). */
    mates: () => run.members.filter((id) => id !== me() && onFloor(status[id])),
    /** The floor was built with this many monsters (ids above it come from the authority later). */
    built(sim: Sim) {
      builtMobs = sim.mobs.reduce((n, a) => Math.max(n, a.id), 0);
    },
    /**
     * The authority's share of a frame: strike the blows and arrows the others sent, then now and
     * then send the monsters as they stand.
     */
    lead(dt: number, sim: Sim, mates: Array<{ x: number; z: number }>, onStruck: (m: MobAgent, r: "blocked" | "hit" | "killed") => void) {
      for (const h of hits.splice(0)) {
        const m = sim.mobs.find((o) => o.id === h.id);
        const r = sim.hit(h.id, h.dx, h.dz, h.dmg);
        if (m && r) onStruck(m, r);
      }
      for (const s of shots.splice(0)) sim.shoot(s.x, s.y, s.z, s.vx, s.vy, s.vz, s.dmg, typeof s.hb === "number" ? Math.max(1, Math.min(3, s.hb)) : undefined, true);
      for (const q of snares.splice(0)) sim.setSnare(q.x, q.y, q.z);
      snaps.length = 0;
      snapT += dt;
      if (snapT < SNAP_S || !mates.length) return;
      snapT = 0;
      snapN++;
      mp.game({ k: "mobs", ...encode(sim, mates, snapN % 10 === 0) });
    },
    /** A teammate's share: take the latest snapshot into the copy (after `sim.mirror`). */
    follow(sim: Sim) {
      hits.length = 0;
      shots.length = 0;
      snares.length = 0;
      for (const s of snaps.splice(0)) apply(sim, s);
    },
    /** His blow or arrow, for the authority to strike. */
    sendHit(id: number, dx: number, dz: number, dmg: number) {
      mp.game({ k: "hit", to: authority, id, dx, dz, dmg });
    },
    sendShot(s: ShotIn) {
      mp.game({ k: "shot", to: authority, ...s });
    },
    /** A snare he set (the authority's floor springs it). */
    sendSnare(q: { x: number; y: number; z: number }) {
      mp.game({ k: "snare", to: authority, ...q });
    },
    /** A monster's blow on a teammate (the authority tells him). */
    sendHurt(to: string, h: HurtIn) {
      mp.game({ k: "hurt", to, ...h });
    },
    /** Blows to take now; any that waited out a paused game (hidden window) are let go. */
    takeHurts: (): HurtIn[] => {
      const now = performance.now();
      return hurts.splice(0).filter((h) => now - h.at < HURT_TTL_MS);
    },
    /** Healing for a teammate (his spell): his game adds it to his health. */
    sendHeal(to: string, amount: number) {
      mp.game({ k: "heal", to, amount: Math.round(amount * 10) / 10 });
    },
    /** Healing sent to him; any that waited out a paused game is let go, like blows. */
    takeHeals: (): number => {
      const now = performance.now();
      return heals.splice(0).reduce((n, h) => n + (now - h.at < HURT_TTL_MS * 2 ? h.amount : 0), 0);
    },
    /** A spell's light for the others to see. */
    sendSpellFx(spell: string, at: { x: number; y: number; z: number }) {
      mp.game({ k: "spellfx", spell, x: r2(at.x) / 100, y: r2(at.y) / 100, z: r2(at.z) / 100 });
    },
    takeSpellFx: (): SpellFxIn[] => spellFx.splice(0),
    sendDoor(d: DoorIn) {
      mp.game({ k: "door", ...d });
    },
    takeDoors: () => doors.splice(0),
    /** He set off a trap (traps.ts `trigger`): the others' copies go off too. */
    sendTrap(i: number, dir: number) {
      mp.game({ k: "trap", i, dir });
    },
    takeTraps: () => trapsIn.splice(0),
    /** A sack he dropped, filled or picked from: the others see it as it now is. */
    sendPile(p: PileIn) {
      mp.game({ k: "pile", ...p });
    },
    /** Where the others' sacks go (the floor's containers); applied the moment they arrive. */
    onPile(fn: ((p: PileIn) => void) | null) {
      pileSink = fn;
    },
    dispose() {
      for (const off of offs) off();
    },
  };
}

export type Coop = ReturnType<typeof createCoop>;
