// Trading at a stall: the merchant's name and greeting, Buy and Sell tabs, the wares with their
// stats and price, and the paladin's gold. Buying puts a new piece in his bag (if it fits); besides
// their plain stock, gear merchants offer a few randomly rolled, rarer pieces at a premium. Selling
// lists what he carries that this merchant deals in (worn pieces must come off first); shift-click
// picks several at once, and Sell all clears the sellable bag. Click a row to pick it, double-click
// (or the button) to deal.
import React, { useEffect, useMemo, useState } from "react";
import { RARITY, addItem, def, itemOf, newItem, removeItem, stackQty, type ItemDef, type ItemInst } from "./items";
import { ItemIcon, type Icons } from "./itemsUi";
import { buyQty, buysItem, css, premiumWares, priceOf, priceOfItem, sellPriceOf, soldPremium, type Merchant } from "./merchants";
import type { PlayerInv } from "./playerInv";
import { modLine } from "./stats";

const GOLD = "#ffd84d";
const LINE = "rgba(214,186,128,0.22)";

export interface ShopScreenProps {
  merchant: Merchant;
  inv: PlayerInv;
  onInv: (inv: PlayerInv) => void;
  icons: Icons;
  onClose: () => void;
  /** Narrow portrait screens: the panel is a sheet along the bottom. */
  compact: boolean;
  touch: boolean;
}

type Tab = "buy" | "sell";

const statLine = (it: ItemDef) => {
  if (it.damage) return `${it.damage} damage`;
  if (it.block) return `${it.block}% block`;
  if (it.armor) return `Armor ${it.armor}`;
  if (it.heal) return `Restores ${it.heal}`;
  return it.kind;
};

interface Row {
  key: string;
  id: string;
  item?: ItemInst;
}

/** The row's item as it is (a bag item or premium ware at its own rarity; plain stock at its base). */
const rowDef = (r: Row): ItemDef => (r.item ? itemOf(r.item) : def(r.id));

export const ShopScreen: React.FC<ShopScreenProps> = ({ merchant, inv, onInv, icons, onClose, compact, touch }) => {
  // A merchant with nothing for sale opens on the sell tab (they all buy loot).
  const [tab, setTab] = useState<Tab>(merchant.stock.length ? "buy" : "sell");
  const [pick, setPick] = useState<string | null>(null);
  const [multi, setMulti] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);

  const rows = useMemo<Row[]>(() => {
    if (tab === "buy") {
      const plain = merchant.stock.map((id): Row => ({ key: id, id }));
      const rare = premiumWares(merchant).map((item): Row => ({ key: `premium:${item.uid}`, id: item.id, item }));
      return plain.concat(rare);
    }
    return inv.bag.items.filter((p) => buysItem(merchant, p.item.id)).map((p) => ({ key: p.item.uid, id: p.item.id, item: p.item }));
  }, [tab, merchant, inv]);
  useEffect(() => {
    if (!pick || !rows.some((r) => r.key === pick)) setPick(rows[0]?.key ?? null);
  }, [rows, pick]);
  useEffect(() => {
    if (!multi.length) return;
    const live = multi.filter((k) => rows.some((r) => r.key === k));
    if (live.length !== multi.length) setMulti(live);
  }, [rows, multi]);
  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(null), 1800);
    return () => window.clearTimeout(t);
  }, [note]);

  const have = (id: string) => {
    const worn = Object.keys(inv.equipped).filter((k) => inv.equipped[k as keyof typeof inv.equipped]?.id === id).length;
    return worn + inv.bag.items.reduce((a, p) => a + (p.item.id === id ? stackQty(p.item) : 0), 0);
  };

  const buyPrice = (r: Row): number => (r.item ? priceOfItem(r.item) : priceOf(r.id));

  const sellItems = (items: ItemInst[]) => {
    if (!items.length) return;
    let gold = 0;
    let bag = inv.bag;
    for (const item of items) {
      gold += sellPriceOf(item);
      bag = removeItem(bag, item.uid);
    }
    onInv({ ...inv, gold: inv.gold + gold, bag });
    setMulti([]);
    if (items.length === 1) setNote(`Sold the ${def(items[0].id).name.toLowerCase()} for ${gold} gold.`);
    else setNote(`Sold ${items.length} items for ${gold} gold.`);
  };

  const act = (r: Row) => {
    const name = def(r.id).name.toLowerCase();
    if (tab === "buy") {
      const price = buyPrice(r);
      if (inv.gold < price) return setNote("Not enough gold.");
      if (r.item) {
        // A rarer ware: one piece, as rolled, that leaves the merchant's stock once bought.
        const bag = addItem(inv.bag, { ...r.item });
        if (!bag) return setNote("No room in your bag.");
        soldPremium(r.item);
        onInv({ ...inv, gold: inv.gold - price, bag });
        setNote(`Bought the ${name} for ${price} gold.`);
        return;
      }
      const n = buyQty(r.id);
      const bag = addItem(inv.bag, newItem(r.id, n > 1 ? n : undefined));
      if (!bag) return setNote("No room in your bag.");
      onInv({ ...inv, gold: inv.gold - price, bag });
      setNote(n > 1 ? `Bought ${n} ${name} for ${price} gold.` : `Bought the ${name} for ${price} gold.`);
    } else if (r.item) {
      sellItems([r.item]);
    }
  };

  const clickRow = (r: Row, e: React.MouseEvent) => {
    if (tab === "sell" && e.shiftKey) {
      setMulti((m) => (m.indexOf(r.key) >= 0 ? m.filter((k) => k !== r.key) : m.concat([r.key])));
    } else if (tab === "sell") {
      setMulti([]);
    }
    setPick(r.key);
  };

  const goTab = (t: Tab) => {
    setTab(t);
    setPick(null);
    setMulti([]);
  };

  const empty = merchant.stock.length === 0 && premiumWares(merchant).length === 0;
  const width = compact ? "100%" : "min(460px, 46vw)";
  const picked = rows.find((r) => r.key === pick) ?? null;
  const it = picked ? rowDef(picked) : null;
  const selected = tab === "sell" ? rows.filter((r) => r.item && multi.indexOf(r.key) >= 0) : [];
  const multiMode = selected.length > 0;
  const selectedGold = selected.reduce((a, r) => a + (r.item ? sellPriceOf(r.item) : 0), 0);
  const allGold = tab === "sell" ? rows.reduce((a, r) => a + (r.item ? sellPriceOf(r.item) : 0), 0) : 0;
  const canAct = multiMode ? true : picked ? (tab === "buy" ? inv.gold >= buyPrice(picked) : true) : false;
  const deal = () => {
    if (multiMode) {
      const items: ItemInst[] = [];
      for (const r of selected) if (r.item) items.push(r.item);
      sellItems(items);
    } else if (picked) {
      act(picked);
    }
  };
  const first = merchant.name.split(" ")[0];

  const tabBtn = (t: Tab, label: string) => (
    <button
      type="button"
      onClick={() => goTab(t)}
      style={{
        flex: 1,
        padding: "8px 0",
        background: tab === t ? "rgba(214,186,128,0.16)" : "transparent",
        color: tab === t ? "#f3e6c4" : "#8f8676",
        border: "none",
        borderBottom: tab === t ? `2px solid ${GOLD}` : `2px solid transparent`,
        fontSize: 13,
        fontWeight: 700,
        letterSpacing: "0.16em",
        cursor: "pointer",
      }}
    >
      {label}
    </button>
  );

  return (
    <div
      style={{
        position: "fixed",
        zIndex: 16,
        top: compact ? "auto" : 0,
        bottom: 0,
        right: 0,
        left: compact ? 0 : "auto",
        width,
        height: compact ? "62%" : "100%",
        display: "flex",
        flexDirection: "column",
        background: "linear-gradient(180deg, rgba(14,12,10,0.95), rgba(8,7,6,0.97))",
        borderLeft: compact ? "none" : `1px solid ${LINE}`,
        borderTop: compact ? `1px solid ${LINE}` : "none",
        color: "#eee6d4",
        fontFamily: "system-ui, sans-serif",
        userSelect: "none",
        boxShadow: "-12px 0 40px rgba(0,0,0,0.55)",
      }}
    >
      {/* The merchant. */}
      <div style={{ padding: compact ? "12px 16px 10px" : "22px 24px 14px", borderBottom: `1px solid ${LINE}` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: css(merchant.cloth), boxShadow: `0 0 0 1px ${css(merchant.trim)}` }} />
          <span style={{ fontSize: 11, letterSpacing: "0.22em", color: "#c9b27a", textTransform: "uppercase" }}>{merchant.trade}</span>
          <div style={{ flex: 1 }} />
          <button type="button" onClick={onClose} style={closeBtn}>
            {touch ? "Leave" : "Leave (Esc)"}
          </button>
        </div>
        <div style={{ fontFamily: "Georgia, 'Times New Roman', serif", fontSize: compact ? 22 : 28, color: "#f3e6c4", marginTop: 4 }}>{merchant.name}</div>
        <div style={{ fontSize: 12, color: "#8f8676", fontStyle: "italic" }}>{merchant.shop}</div>
        <div style={{ marginTop: 10, fontSize: 13, color: "#d8cdb4", fontFamily: "Georgia, 'Times New Roman', serif", fontStyle: "italic" }}>
          “{empty ? merchant.empty : merchant.greeting}”
        </div>
      </div>

      {
        <>
          <div style={{ display: "flex", borderBottom: `1px solid ${LINE}` }}>
            {tabBtn("buy", "BUY")}
            {tabBtn("sell", "SELL")}
          </div>
          {tab === "sell" && rows.length > 0 ? (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "5px 12px", borderBottom: `1px solid ${LINE}` }}>
              <span style={{ fontSize: 11, color: "#8f8676" }}>{touch ? "Double-tap to sell one" : "Shift-click to select several"}</span>
              <button
                type="button"
                onClick={() => sellItems(rows.map((r) => r.item).filter((x): x is ItemInst => !!x))}
                style={{
                  padding: "4px 10px",
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: "0.1em",
                  borderRadius: 3,
                  cursor: "pointer",
                  color: "#f3e6c4",
                  background: "rgba(214,186,128,0.14)",
                  border: `1px solid ${LINE}`,
                }}
              >
                SELL ALL ({rows.length}) · {allGold}g
              </button>
            </div>
          ) : null}
          <div style={{ flex: 1, overflowY: "auto", padding: "6px 8px", minHeight: 0 }}>
            {rows.length === 0 ? (
              <div style={{ padding: 24, textAlign: "center", fontSize: 12, color: "#6e675b" }}>
                {tab === "buy" ? `Nothing for sale until ${first} has new stock. ${first} still buys what you bring up.` : `Nothing in your bag to sell. Worn pieces and the belt must go back in the bag first.`}
              </div>
            ) : null}
            {rows.map((r) => {
              const item = rowDef(r);
              const col = RARITY[item.rarity].color;
              const price = tab === "buy" ? buyPrice(r) : r.item ? sellPriceOf(r.item) : priceOf(r.id);
              const owned = tab === "buy" ? have(r.id) : 0;
              const sel = r.key === pick;
              const inMulti = tab === "sell" && multi.indexOf(r.key) >= 0;
              const dim = tab === "buy" && inv.gold < price;
              return (
                <div
                  key={r.key}
                  onClick={(e) => clickRow(r, e)}
                  onDoubleClick={() => act(r)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "6px 8px",
                    borderRadius: 3,
                    cursor: "pointer",
                    background: inMulti ? "rgba(214,186,128,0.22)" : sel ? "rgba(214,186,128,0.14)" : "transparent",
                    border: inMulti ? `1px solid ${GOLD}` : sel ? `1px solid ${LINE}` : "1px solid transparent",
                  }}
                >
                  <div style={{ width: 40, height: 40, flex: "0 0 40px", display: "flex", alignItems: "center", justifyContent: "center", background: `radial-gradient(circle, ${col}22, rgba(18,16,14,0.9) 70%)`, border: `1px solid ${col}44`, borderRadius: 3 }}>
                    <ItemIcon id={r.id} icons={icons} w={34} h={34} ghost={dim} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, color: dim ? `${col}88` : col, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {item.name}
                      {r.item && stackQty(r.item) > 1 ? ` × ${stackQty(r.item)}` : ""}
                    </div>
                    <div style={{ fontSize: 11, color: "#8f8676" }}>
                      {item.kind} · {statLine(item)} · {item.weight} kg
                    </div>
                  </div>
                  {owned ? (
                    <span style={{ fontSize: 10, letterSpacing: "0.12em", color: "#7fb07f", border: "1px solid #7fb07f55", borderRadius: 2, padding: "2px 5px" }}>HAVE {owned}</span>
                  ) : null}
                  <div style={{ minWidth: 58, textAlign: "right", fontVariantNumeric: "tabular-nums", fontSize: 14, color: dim ? "#c0584c" : GOLD }}>
                    {price} <span style={{ fontSize: 11, color: "#a69c88" }}>g</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* The picked item and the deal. */}
          {it && picked ? (
            <div style={{ padding: compact ? "8px 14px" : "12px 20px", borderTop: `1px solid ${LINE}`, display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                {multiMode ? (
                  <>
                    <div style={{ fontSize: 13, color: GOLD, fontWeight: 600 }}>
                      {selected.length} item{selected.length === 1 ? "" : "s"} selected
                    </div>
                    <div style={{ fontSize: 12, color: "#a69c88" }}>Shift-click to add or remove</div>
                  </>
                ) : (
                  <>
                    <div style={{ fontSize: 13, color: RARITY[it.rarity].color, fontWeight: 600 }}>
                      {it.name}
                      {picked.item && stackQty(picked.item) > 1 ? ` × ${stackQty(picked.item)}` : ""}{" "}
                      <span style={{ fontSize: 11, color: "#8f8676", fontWeight: 400 }}>{RARITY[it.rarity].label}</span>
                    </div>
                    {picked.item?.mods?.length ? (
                      <div style={{ fontSize: 11, color: "#8fd0ff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {picked.item.mods.map(modLine).join(" · ")}
                      </div>
                    ) : (
                      <div style={{ fontSize: 12, color: "#a69c88", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{it.note}</div>
                    )}
                  </>
                )}
              </div>
              <button
                type="button"
                disabled={!canAct}
                onClick={deal}
                style={{
                  padding: "9px 18px",
                  fontSize: 13,
                  fontWeight: 800,
                  letterSpacing: "0.12em",
                  borderRadius: 3,
                  cursor: canAct ? "pointer" : "default",
                  color: canAct ? "#1a1408" : "#6e675b",
                  background: canAct ? "linear-gradient(180deg, #f2d27a, #c99a3a)" : "rgba(40,36,30,0.9)",
                  border: canAct ? "1px solid #ffe7a0" : `1px solid ${LINE}`,
                }}
              >
                {multiMode
                  ? `SELL ${selected.length} (${selectedGold}g)`
                  : tab === "buy"
                    ? `BUY ${buyPrice(picked)}g`
                    : `SELL ${picked.item ? sellPriceOf(picked.item) : 0}g`}
              </button>
            </div>
          ) : null}
        </>
      }

      {/* The purse. */}
      <div style={{ padding: compact ? "8px 16px" : "12px 24px", borderTop: `1px solid ${LINE}`, display: "flex", alignItems: "center", gap: 10, background: "rgba(0,0,0,0.25)" }}>
        <span style={{ width: 14, height: 14, borderRadius: "50%", background: "radial-gradient(circle at 35% 35%, #fff2b0, #d9a530 60%, #8a5a10)", boxShadow: "0 0 6px rgba(255,200,80,0.5)" }} />
        <span style={{ fontSize: 16, fontWeight: 700, color: GOLD, fontVariantNumeric: "tabular-nums" }}>{inv.gold}</span>
        <span style={{ fontSize: 12, color: "#8f8676" }}>gold</span>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: note ? "#f3d98a" : "#6e675b", textAlign: "right" }}>
          {note || (empty ? "" : touch ? "Tap to pick, then buy or sell" : "Double-click to buy or sell")}
        </span>
      </div>
    </div>
  );
};

const closeBtn: React.CSSProperties = {
  background: "rgba(30,27,23,0.95)",
  color: "#e8dcc0",
  border: "1px solid rgba(214,186,128,0.3)",
  borderRadius: 3,
  padding: "5px 10px",
  fontSize: 12,
  cursor: "pointer",
};
