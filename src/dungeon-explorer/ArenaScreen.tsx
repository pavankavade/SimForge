// The Arena Master's dialog (F by the fighting ground gate): choose which enemy to face, the
// difficulty gear they wear, and how many (1..5) to summon into the middle of the ring.
import React, { useState } from "react";
import {
  ARENA_DIFFICULTIES,
  ARENA_ENEMIES,
  MAX_ARENA_OPPONENTS,
  describeArenaOpponent,
  type ArenaBoutConfig,
  type ArenaEnemyDef,
} from "./arenaSim";
import { RARITY } from "./items";

const panel: React.CSSProperties = {
  background: "rgba(14, 12, 10, 0.95)",
  border: "1px solid rgba(214,186,128,0.35)",
  borderRadius: 4,
  color: "#e8dcc0",
  boxShadow: "0 8px 30px rgba(0,0,0,0.65)",
};
const button: React.CSSProperties = {
  background: "rgba(30,27,23,0.95)",
  color: "#eee3c8",
  border: "1px solid rgba(214,186,128,0.4)",
  borderRadius: 3,
  padding: "6px 12px",
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: "0.05em",
  cursor: "pointer",
  whiteSpace: "nowrap",
};
const gold: React.CSSProperties = {
  ...button,
  background: "linear-gradient(180deg, #f2d27a, #c99a3a)",
  color: "#1a1408",
  border: "1px solid #f2d27a",
};
const serif = "Georgia, 'Times New Roman', serif";

const counts = Array.from({ length: MAX_ARENA_OPPONENTS }, (_, i) => i + 1);

export const ArenaScreen: React.FC<{
  config: ArenaBoutConfig;
  activeCount: number;
  totalCount: number;
  onSummon: (cfg: ArenaBoutConfig) => void;
  onClear: () => void;
  onClose: () => void;
  compact: boolean;
}> = ({ config, activeCount, totalCount, onSummon, onClear, onClose, compact }) => {
  const [draft, setDraft] = useState<ArenaBoutConfig>(config);
  const preview = describeArenaOpponent(draft.enemyId, draft.difficulty);
  const previewColor = RARITY[preview.rarity].color;

  const humanEnemies = ARENA_ENEMIES.filter((e) => e.group === "human");
  const monsterEnemies = ARENA_ENEMIES.filter((e) => e.group === "monster");

  const renderEnemyGroup = (title: string, list: ArenaEnemyDef[]) => (
    <div style={{ marginTop: 10 }}>
      <div style={{ fontSize: 10, letterSpacing: "0.14em", color: "#9a8c6c", marginBottom: 6 }}>{title}</div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: compact ? "repeat(2, minmax(0, 1fr))" : "repeat(3, minmax(0, 1fr))",
          gap: 6,
        }}
      >
        {list.map((e) => {
          const picked = draft.enemyId === e.id;
          return (
            <button
              key={e.id}
              type="button"
              onClick={() => setDraft((d) => ({ ...d, enemyId: e.id }))}
              style={{
                textAlign: "left",
                padding: "7px 9px",
                borderRadius: 3,
                cursor: "pointer",
                background: picked ? "rgba(214,186,128,0.18)" : "rgba(24,21,18,0.9)",
                border: picked ? "1px solid #f2d27a" : "1px solid rgba(214,186,128,0.22)",
                color: picked ? "#fff3d0" : "#d8ccb0",
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 700, fontFamily: serif, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {e.name}
              </div>
              <div style={{ fontSize: 10, color: picked ? "#e0c890" : "#8f8368", marginTop: 1 }}>{e.role}</div>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 28, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.5)" }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div style={{ ...panel, width: compact ? "min(95vw, 480px)" : 640, maxHeight: "90vh", overflow: "auto", padding: compact ? 14 : 20 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
          <div style={{ fontFamily: serif, fontSize: compact ? 18 : 22, color: "#f3e6c4", letterSpacing: "0.06em" }}>The Arena Master</div>
          <button type="button" style={button} onClick={onClose}>
            Close (F)
          </button>
        </div>
        <div style={{ fontSize: 13, color: "#b9a982", fontStyle: "italic", marginBottom: 10 }}>
          {activeCount > 0
            ? `"${activeCount} challenger${activeCount === 1 ? " waits" : "s wait"} on the sand. Step through the gate to fight, or call a new match below."`
            : `"Pick who steps onto the sand, what gear they wear, and how many you dare face at once."`}
        </div>

        <div style={{ fontSize: 11, letterSpacing: "0.14em", color: "#b9a982", marginTop: 6 }}>1. CHOOSE OPPONENT</div>
        {renderEnemyGroup("ARENA FIGHTERS (WEAR DIFFICULTY GEAR)", humanEnemies)}
        {renderEnemyGroup("DUNGEON FOES", monsterEnemies)}

        <div style={{ fontSize: 11, letterSpacing: "0.14em", color: "#b9a982", marginTop: 14, marginBottom: 6 }}>2. DIFFICULTY &amp; GEAR</div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: compact ? "repeat(2, minmax(0, 1fr))" : "repeat(3, minmax(0, 1fr))",
            gap: 6,
          }}
        >
          {ARENA_DIFFICULTIES.map((d) => {
            const picked = draft.difficulty === d.id;
            const col = RARITY[d.id].color;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, difficulty: d.id }))}
                style={{
                  textAlign: "left",
                  padding: "7px 9px",
                  borderRadius: 3,
                  cursor: "pointer",
                  background: picked ? "rgba(214,186,128,0.16)" : "rgba(24,21,18,0.9)",
                  border: picked ? `1px solid ${col}` : "1px solid rgba(214,186,128,0.22)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, fontFamily: serif, color: col }}>{d.title}</span>
                  <span style={{ fontSize: 10, color: col, opacity: 0.85 }}>{RARITY[d.id].label}</span>
                </div>
                <div style={{ fontSize: 10, color: picked ? "#e8dcc0" : "#9a8c6c", marginTop: 2 }}>{d.gearLabel}</div>
              </button>
            );
          })}
        </div>

        <div style={{ fontSize: 11, letterSpacing: "0.14em", color: "#b9a982", marginTop: 14, marginBottom: 6 }}>
          3. NUMBER OF OPPONENTS <span style={{ color: "#8f8368", letterSpacing: "0.06em" }}>(MAX {MAX_ARENA_OPPONENTS})</span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {counts.map((n) => {
            const picked = draft.count === n;
            return (
              <button
                key={n}
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, count: n }))}
                style={{
                  ...button,
                  minWidth: 44,
                  padding: "7px 14px",
                  background: picked ? "rgba(214,186,128,0.24)" : "rgba(24,21,18,0.9)",
                  border: picked ? "1px solid #f2d27a" : "1px solid rgba(214,186,128,0.25)",
                  color: picked ? "#fff3d0" : "#d8ccb0",
                }}
              >
                {n}
              </button>
            );
          })}
        </div>

        <div
          style={{
            marginTop: 14,
            padding: "9px 11px",
            background: "rgba(0,0,0,0.42)",
            border: "1px solid rgba(214,186,128,0.22)",
            borderRadius: 3,
          }}
        >
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <div style={{ fontFamily: serif, fontSize: 14, color: previewColor, fontWeight: 700 }}>
              {draft.count}x {preview.name}
            </div>
            <div style={{ fontSize: 12, color: "#e8dcc0", fontVariantNumeric: "tabular-nums" }}>
              HP <b>{preview.hp}</b> · Damage <b>{preview.damage}</b> · Armor <b>{preview.armor}</b>
            </div>
          </div>
          <div style={{ fontSize: 11, color: "#9a8c6c", marginTop: 3 }}>Gear: {preview.gearText}</div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
          <div style={{ fontSize: 11, color: "#7d7258" }}>Opponents spawn in the middle of the ring. No gear is lost on a knockout.</div>
          <div style={{ display: "flex", gap: 8, marginLeft: "auto" }}>
            {totalCount > 0 ? (
              <button type="button" style={button} onClick={onClear}>
                {activeCount > 0 ? "Clear the Ring" : "Clear Sand"}
              </button>
            ) : null}
            <button type="button" style={gold} onClick={() => onSummon(draft)}>
              {totalCount > 0 ? `Summon ${draft.count}` : `Summon to the Ring`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
