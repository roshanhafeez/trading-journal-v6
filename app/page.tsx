"use client";

import {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
  CSSProperties,
  ChangeEvent,
  ReactNode,
} from "react";

/* ─── TYPES ─── */
interface Contract {
  sym: string;
  name: string;
  tick: number;
  tickSize: number;
}

type Side = "Long" | "Short";
type Outcome = "" | "Win" | "Loss" | "BE";
type HtfBias = "" | "Bullish" | "Bearish" | "Neutral" | "Ranging";

interface Trade {
  id: string;
  contract: string;
  side: Side;
  qty: number;
  entryPrice: number | string;
  exitPrice: number | string;
  date: string;
  entryTime: string;
  exitTime: string;
  setup: string;
  commission: number | string;
  notes: string;
  rating: number;
  strategy: string;
  htfBias: HtfBias;
  rr: string;
  session: string;
  outcome: Outcome;
  images: string[];
  followedRules: boolean;
  tags: string[];
  mistakes: string;
}

interface SavedTrade extends Omit<Trade, "entryPrice" | "exitPrice" | "commission" | "qty"> {
  entryPrice: number;
  exitPrice: number;
  commission: number;
  qty: number;
}

interface SymStat { n: number; pnl: number; w: number }
interface SessStat { n: number; pnl: number; w: number }
interface EquityPoint { d: string; cum: number }

interface Stats {
  total: number; wr: number; avgW: number; avgL: number; pf: number;
  best: number; worst: number; n: number; w: number; l: number; be: number;
  eq: EquityPoint[]; bySym: Record<string, SymStat>; bySess: Record<string, SessStat>;
  currentStreak: number;
  longestWin: number;
  longestLoss: number;
  rulesFollowedCount: number;
  rulesViolatedCount: number;
  pnlWhenFollowed: number;
  pnlWhenViolated: number;
  avgPnlFollowed: number;
  avgPnlViolated: number;
}

type Page =
  | "journal"
  | "stats"
  | "calendar"
  | "add"
  | "detail"
  | "calculator"
  | "data"
  | "settings";

/* ─── CONSTANTS ─── */
const CONTRACTS: Contract[] = [
  { sym: "NQ", name: "E-mini Nasdaq", tick: 5, tickSize: 0.25 },
  { sym: "MNQ", name: "Micro Nasdaq", tick: 0.5, tickSize: 0.25 },
  { sym: "ES", name: "E-mini S&P 500", tick: 12.5, tickSize: 0.25 },
  { sym: "GC", name: "Gold", tick: 10, tickSize: 0.1 },
];
const SETUPS = ["Breakout", "Pullback", "Reversal", "Trend Follow", "Range", "Scalp", "News", "Other"];
const SESSIONS = ["Asia", "London", "New York AM", "New York PM", "Overnight"];
const HTF_OPTIONS: HtfBias[] = ["Bullish", "Bearish", "Neutral", "Ranging"];

const STORAGE_KEY = "ftj-v5";
const RULES_KEY = "ftj-rules-v1";
const EXPORT_VERSION = 2;

const DEFAULT_RULES = `1. No trading during news events
2. Maximum 3 trades per day
3. Risk no more than 1% per trade
4. Always use a stop loss
5. Don't revenge trade after a loss
6. Wait for confirmation before entry`;

const CREDITS = "made by @roshantradesdaq on instagram";

/* ─── COLOR SYSTEM ─── */
const C = {
  bg0: "#0e0f12",
  bg1: "#16181d",
  bg2: "#1c1f26",
  bg3: "#242832",

  border: "#252a35",
  borderSoft: "#1f232c",
  borderHover: "#323847",

  text: "#e6e8ee",
  textSoft: "#9ba3b3",
  textMuted: "#5d6478",
  textDim: "#3d4254",

  accent: "#6ee7b7",
  accentSoft: "rgba(110,231,183,0.12)",
  accentDim: "rgba(110,231,183,0.04)",

  green: "#4ade80",
  greenSoft: "rgba(74,222,128,0.12)",
  greenBorder: "rgba(74,222,128,0.28)",

  red: "#f87171",
  redSoft: "rgba(248,113,113,0.12)",
  redBorder: "rgba(248,113,113,0.28)",

  yellow: "#facc15",
  yellowSoft: "rgba(250,204,21,0.12)",
  yellowBorder: "rgba(250,204,21,0.28)",
};

/* ─── HELPERS ─── */
const calcPnL = (t: SavedTrade | Trade): number => {
  const c = CONTRACTS.find((x) => x.sym === t.contract);
  if (!c) return 0;
  const dir = t.side === "Long" ? 1 : -1;
  const entry = typeof t.entryPrice === "string" ? parseFloat(t.entryPrice) : t.entryPrice;
  const exit = typeof t.exitPrice === "string" ? parseFloat(t.exitPrice) : t.exitPrice;
  const qty = typeof t.qty === "string" ? parseInt(t.qty) : t.qty;
  const commission = typeof t.commission === "string" ? parseFloat(t.commission) : t.commission;
  if (isNaN(entry) || isNaN(exit)) return 0;
  return ((exit - entry) * dir / c.tickSize) * c.tick * (qty || 1) - (commission || 0);
};

const fmtDate = (d: string): string =>
  new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

const fmtMoney = (v: number): string =>
  (v >= 0 ? "+$" : "-$") +
  Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const fmtMoneyCompact = (v: number): string => {
  const abs = Math.abs(v);
  if (abs >= 1000) return (v >= 0 ? "+$" : "-$") + (abs / 1000).toFixed(1) + "k";
  return (v >= 0 ? "+$" : "-$") + abs.toFixed(0);
};

const today = (): string => new Date().toISOString().slice(0, 10);
const uid = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ─── STORAGE ─── */
function loadTradesFromStorage(): SavedTrade[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const migrated: SavedTrade[] = parsed.map((t: Partial<SavedTrade>) => ({
      id: String(t.id ?? uid()),
      contract: String(t.contract ?? "NQ"),
      side: t.side === "Short" ? "Short" : "Long",
      qty: Number(t.qty) || 1,
      entryPrice: Number(t.entryPrice) || 0,
      exitPrice: Number(t.exitPrice) || 0,
      date: String(t.date ?? today()),
      entryTime: String(t.entryTime ?? ""),
      exitTime: String(t.exitTime ?? ""),
      setup: String(t.setup ?? ""),
      commission: Number(t.commission) || 0,
      notes: String(t.notes ?? ""),
      rating: Number(t.rating) || 3,
      strategy: String(t.strategy ?? ""),
      htfBias: (t.htfBias ?? "") as HtfBias,
      rr: String(t.rr ?? ""),
      session: String(t.session ?? ""),
      outcome: (t.outcome ?? "") as Outcome,
      images: Array.isArray(t.images) ? t.images : [],
      followedRules: t.followedRules !== false,
      tags: Array.isArray(t.tags) ? t.tags : [],
      mistakes: String(t.mistakes ?? ""),
    }));
    return migrated;
  } catch (e) {
    console.error("[load] failed:", e);
    return [];
  }
}

function saveTradesToStorage(trades: SavedTrade[]): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trades));
    return true;
  } catch (e) {
    console.error("[save] failed:", e);
    return false;
  }
}

function loadRules(): string {
  if (typeof window === "undefined") return DEFAULT_RULES;
  try {
    const raw = window.localStorage.getItem(RULES_KEY);
    return raw ?? DEFAULT_RULES;
  } catch {
    return DEFAULT_RULES;
  }
}

function saveRules(rules: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(RULES_KEY, rules);
    return true;
  } catch {
    return false;
  }
}

/* ─── EXPORT / IMPORT ─── */
function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function tradesToCsv(trades: SavedTrade[]): string {
  const headers = [
    "id", "date", "contract", "side", "qty", "entryPrice", "exitPrice",
    "entryTime", "exitTime", "session", "setup", "rr", "htfBias", "outcome",
    "rating", "commission", "pnl", "followedRules", "tags", "mistakes", "strategy", "notes",
  ];
  const lines = [headers.join(",")];
  for (const t of trades) {
    lines.push([
      t.id, t.date, t.contract, t.side, t.qty, t.entryPrice, t.exitPrice,
      t.entryTime, t.exitTime, t.session, t.setup, t.rr, t.htfBias, t.outcome,
      t.rating, t.commission, calcPnL(t).toFixed(2),
      t.followedRules ? "yes" : "no",
      (t.tags || []).join("; "),
      t.mistakes, t.strategy, t.notes,
    ].map(csvEscape).join(","));
  }
  return lines.join("\n");
}

function downloadFile(content: string, filename: string, mime: string): void {
  if (typeof window === "undefined") return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

interface ExportPayload {
  version: number;
  exportedAt: string;
  count: number;
  trades: SavedTrade[];
  rules?: string;
}

function isValidTrade(t: SavedTrade): boolean {
  return (
    typeof t.id === "string" &&
    typeof t.contract === "string" &&
    t.contract.length > 0 &&
    (t.side === "Long" || t.side === "Short") &&
    typeof t.qty === "number" &&
    typeof t.entryPrice === "number" &&
    !isNaN(t.entryPrice) &&
    typeof t.exitPrice === "number" &&
    !isNaN(t.exitPrice) &&
    typeof t.date === "string"
  );
}

function parseImportFile(text: string): { trades: SavedTrade[]; rules?: string } {
  const parsed = JSON.parse(text);
  const candidate = Array.isArray(parsed) ? parsed : parsed?.trades;
  if (!Array.isArray(candidate)) {
    throw new Error("File does not contain a trades array.");
  }
  const valid: SavedTrade[] = [];
  for (const item of candidate) {
    const t: SavedTrade = {
      id: String(item?.id ?? uid()),
      contract: String(item?.contract ?? ""),
      side: item?.side === "Short" ? "Short" : "Long",
      qty: Number(item?.qty) || 1,
      entryPrice: Number(item?.entryPrice),
      exitPrice: Number(item?.exitPrice),
      date: String(item?.date ?? today()),
      entryTime: String(item?.entryTime ?? ""),
      exitTime: String(item?.exitTime ?? ""),
      setup: String(item?.setup ?? ""),
      commission: Number(item?.commission) || 0,
      notes: String(item?.notes ?? ""),
      rating: Number(item?.rating) || 3,
      strategy: String(item?.strategy ?? ""),
      htfBias: (item?.htfBias ?? "") as HtfBias,
      rr: String(item?.rr ?? ""),
      session: String(item?.session ?? ""),
      outcome: (item?.outcome ?? "") as Outcome,
      images: Array.isArray(item?.images) ? item.images.map(String) : [],
      followedRules: item?.followedRules !== false,
      tags: Array.isArray(item?.tags) ? item.tags.map(String) : [],
      mistakes: String(item?.mistakes ?? ""),
    };
    if (isValidTrade(t)) valid.push(t);
  }
  if (!valid.length) throw new Error("No valid trades found in file.");
  const rules = !Array.isArray(parsed) && typeof parsed?.rules === "string" ? parsed.rules : undefined;
  return { trades: valid, rules };
}

/* ─── IMAGE COMPRESSION ─── */
function compressImage(file: File, maxW = 800): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") {
      reject(new Error("Not in browser"));
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result;
      if (typeof result !== "string") return reject(new Error("Failed to read file"));
      const img = new window.Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, maxW / img.width);
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("No canvas context"));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.7));
      };
      img.onerror = () => reject(new Error("Failed to load image"));
      img.src = result;
    };
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

/* ─── MAIN APP ─── */
export default function App() {
  const [trades, setTrades] = useState<SavedTrade[]>([]);
  const [rules, setRules] = useState<string>(DEFAULT_RULES);
  const [page, setPage] = useState<Page>("journal");
  const [editing, setEditing] = useState<SavedTrade | null>(null);
  const [viewing, setViewing] = useState<SavedTrade | null>(null);
  const [loading, setLoading] = useState(true);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    setTrades(loadTradesFromStorage());
    setRules(loadRules());
    setLoading(false);
  }, []);

  const sorted = useMemo(
    () => [...trades].sort((a, b) => b.date.localeCompare(a.date)),
    [trades]
  );

  const persistAndSet = useCallback((next: SavedTrade[]): boolean => {
    const ok = saveTradesToStorage(next);
    if (ok) setTrades(next);
    return ok;
  }, []);

  const save = useCallback(async (t: SavedTrade): Promise<void> => {
    setSaveStatus("saving");
    const i = trades.findIndex((x) => x.id === t.id);
    const next = i >= 0 ? trades.map((x, idx) => (idx === i ? t : x)) : [...trades, t];
    const ok = persistAndSet(next);
    if (!ok) {
      setSaveStatus("error");
      alert(
        "Failed to save trade. Browser storage may be full.\n\n" +
        "Tip: export your journal as JSON, then delete some old screenshots to free space."
      );
      return;
    }
    setSaveStatus("saved");
    setPage("journal");
    setEditing(null);
    setTimeout(() => setSaveStatus("idle"), 1500);
  }, [trades, persistAndSet]);

  const remove = useCallback((id: string): void => {
    const next = trades.filter((t) => t.id !== id);
    const ok = persistAndSet(next);
    if (!ok) { alert("Failed to delete trade."); return; }
    setViewing(null);
    setPage("journal");
  }, [trades, persistAndSet]);

  const importTrades = useCallback((incoming: SavedTrade[]): { ok: number; failed: number } => {
    const map = new Map<string, SavedTrade>();
    for (const t of trades) map.set(t.id, t);
    for (const t of incoming) map.set(t.id, t);
    const merged = Array.from(map.values());
    const ok = persistAndSet(merged);
    return ok ? { ok: incoming.length, failed: 0 } : { ok: 0, failed: incoming.length };
  }, [trades, persistAndSet]);

  const updateRules = useCallback((newRules: string): boolean => {
    const ok = saveRules(newRules);
    if (ok) setRules(newRules);
    return ok;
  }, []);

  const stats = useMemo<Stats | null>(() => {
    if (!trades.length) return null;
    const sortedByDate = [...trades].sort((a, b) => a.date.localeCompare(b.date));
    const pnls = sortedByDate.map(calcPnL);
    const total = pnls.reduce((s, v) => s + v, 0);
    const wins = pnls.filter((p) => p > 0);
    const losses = pnls.filter((p) => p < 0);
    const bes = trades.filter((t) => t.outcome === "BE").length;
    const avgW = wins.length ? wins.reduce((s, v) => s + v, 0) / wins.length : 0;
    const avgL = losses.length ? Math.abs(losses.reduce((s, v) => s + v, 0) / losses.length) : 0;
    const pf = avgL > 0 ? (avgW * wins.length) / (avgL * losses.length) : wins.length ? Infinity : 0;

    let currentStreak = 0;
    let longestWin = 0;
    let longestLoss = 0;
    let runWin = 0;
    let runLoss = 0;
    for (const p of pnls) {
      if (p > 0) {
        runWin++; runLoss = 0;
        if (runWin > longestWin) longestWin = runWin;
      } else if (p < 0) {
        runLoss++; runWin = 0;
        if (runLoss > longestLoss) longestLoss = runLoss;
      } else { runWin = 0; runLoss = 0; }
    }
    if (runWin > 0) currentStreak = runWin;
    else if (runLoss > 0) currentStreak = -runLoss;

    const byDate: Record<string, number> = {};
    trades.forEach((t) => { byDate[t.date] = (byDate[t.date] || 0) + calcPnL(t); });
    let cum = 0;
    const eq: EquityPoint[] = Object.keys(byDate).sort().map((d) => {
      cum += byDate[d];
      return { d, cum };
    });

    const bySym: Record<string, SymStat> = {};
    trades.forEach((t) => {
      if (!bySym[t.contract]) bySym[t.contract] = { n: 0, pnl: 0, w: 0 };
      const p = calcPnL(t);
      bySym[t.contract].n++;
      bySym[t.contract].pnl += p;
      if (p > 0) bySym[t.contract].w++;
    });

    const bySess: Record<string, SessStat> = {};
    trades.forEach((t) => {
      const sess = t.session || "Unset";
      if (!bySess[sess]) bySess[sess] = { n: 0, pnl: 0, w: 0 };
      const p = calcPnL(t);
      bySess[sess].n++;
      bySess[sess].pnl += p;
      if (p > 0) bySess[sess].w++;
    });

    const followed = trades.filter((t) => t.followedRules);
    const violated = trades.filter((t) => !t.followedRules);
    const pnlWhenFollowed = followed.reduce((s, t) => s + calcPnL(t), 0);
    const pnlWhenViolated = violated.reduce((s, t) => s + calcPnL(t), 0);

    return {
      total, wr: (wins.length / pnls.length) * 100,
      avgW, avgL, pf,
      best: Math.max(...pnls), worst: Math.min(...pnls),
      n: pnls.length, w: wins.length, l: losses.length, be: bes,
      eq, bySym, bySess,
      currentStreak, longestWin, longestLoss,
      rulesFollowedCount: followed.length,
      rulesViolatedCount: violated.length,
      pnlWhenFollowed, pnlWhenViolated,
      avgPnlFollowed: followed.length ? pnlWhenFollowed / followed.length : 0,
      avgPnlViolated: violated.length ? pnlWhenViolated / violated.length : 0,
    };
  }, [trades]);

  const navItems: Array<[Page, string, string]> = [
    ["journal", "📋", "Journal"],
    ["calendar", "📅", "Calendar"],
    ["stats", "📊", "Dashboard"],
    ["add", "✚", "New Trade"],
    ["calculator", "🧮", "Calc"],
    ["data", "💾", "Export"],
    ["settings", "⚙", "Rules"],
  ];

  const navigate = (k: Page) => {
    setPage(k);
    if (k === "add") setEditing(null);
  };

  if (loading) {
    return (
      <div style={{ ...S.root, alignItems: "center", justifyContent: "center" }}>
        <style>{CSS}</style>
        <div style={{ color: C.textSoft, display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
          <Logo size={32} />
          <span style={{ fontSize: 13 }}>Loading…</span>
        </div>
      </div>
    );
  }

  return (
    <div style={S.root}>
      <style>{CSS}</style>

      {/* ─── Sidebar (desktop only) ─── */}
      <aside style={S.sidebar} className="sidebar">
        <div style={S.sideTop}>
          <Logo size={22} />
          <div>
            <div style={S.sideTitle}>Trade Journal</div>
            <a
              href="https://instagram.com/roshantradesdaq"
              target="_blank"
              rel="noopener noreferrer"
              style={S.sideHandle}
            >
              @roshantradesdaq
            </a>
          </div>
        </div>

        <nav style={S.sideNav}>
          {navItems.map(([k, ico, label]) => (
            <button
              key={k}
              onClick={() => navigate(k)}
              style={{ ...S.sideBtn, ...(page === k ? S.sideBtnA : {}) }}
              className="sideBtn"
            >
              <span style={{ width: 22, textAlign: "center", fontSize: 13 }}>{ico}</span>
              <span>{label}</span>
              {page === k && <span style={S.sideBtnDot} />}
            </button>
          ))}
        </nav>

        {stats && (
          <div style={S.sideStats}>
            <div style={{ fontSize: 10, color: C.textMuted, fontWeight: 600, letterSpacing: 1, textTransform: "uppercase", marginBottom: 6 }}>
              Snapshot
            </div>
            <div style={{ color: stats.total >= 0 ? C.green : C.red, fontSize: 22, fontWeight: 700, fontVariantNumeric: "tabular-nums", letterSpacing: -0.5 }}>
              {fmtMoney(stats.total)}
            </div>
            <div style={{ fontSize: 11, color: C.textMuted, marginTop: 4, display: "flex", justifyContent: "space-between" }}>
              <span>{stats.n} trades</span>
              <span>{stats.wr.toFixed(0)}% WR</span>
            </div>
            {stats.currentStreak !== 0 && (
              <div style={{
                marginTop: 10, padding: "5px 10px", borderRadius: 6,
                display: "inline-flex", alignItems: "center", gap: 6,
                fontSize: 11, fontWeight: 600,
                background: stats.currentStreak > 0 ? C.greenSoft : C.redSoft,
                color: stats.currentStreak > 0 ? C.green : C.red,
                border: `1px solid ${stats.currentStreak > 0 ? C.greenBorder : C.redBorder}`,
              }}>
                <span>{stats.currentStreak > 0 ? "🔥" : "❄"}</span>
                {Math.abs(stats.currentStreak)} {stats.currentStreak > 0 ? "win" : "loss"} streak
              </div>
            )}
          </div>
        )}

        {saveStatus !== "idle" && (
          <div style={{
            margin: "8px 4px 0", padding: "6px 10px", borderRadius: 6, fontSize: 11,
            color: saveStatus === "error" ? C.red : saveStatus === "saved" ? C.green : C.textMuted,
            background: saveStatus === "error" ? C.redSoft : saveStatus === "saved" ? C.greenSoft : "transparent",
            border: `1px solid ${saveStatus === "error" ? C.redBorder : saveStatus === "saved" ? C.greenBorder : "transparent"}`,
            transition: "all .2s",
          }}>
            {saveStatus === "saving" && "Saving…"}
            {saveStatus === "saved" && "✓ Saved"}
            {saveStatus === "error" && "✗ Save failed"}
          </div>
        )}
      </aside>

      {/* ─── Main content ─── */}
      <main style={S.main}>
        {page === "journal" && (
          <Journal
            trades={sorted}
            onView={(t) => { setViewing(t); setPage("detail"); }}
            onNew={() => { setEditing(null); setPage("add"); }}
          />
        )}
        {page === "calendar" && <CalendarPage trades={trades} />}
        {page === "stats" && <StatsPage stats={stats} />}
        {page === "add" && (
          <TradeForm
            trade={editing}
            rules={rules}
            onSave={save}
            onCancel={() => { setPage("journal"); setEditing(null); }}
          />
        )}
        {page === "detail" && (
          <Detail
            trade={viewing}
            onEdit={(t) => { setEditing(t); setPage("add"); }}
            onDelete={remove}
            onBack={() => setPage("journal")}
          />
        )}
        {page === "calculator" && <LotSizeCalculator />}
        {page === "data" && <DataPage trades={trades} rules={rules} onImport={importTrades} onImportRules={updateRules} />}
        {page === "settings" && <RulesPage rules={rules} onSave={updateRules} />}

        <div style={S.pageFooter}>
          <a href="https://instagram.com/roshantradesdaq" target="_blank" rel="noopener noreferrer" style={S.footerLink}>
            <InstagramIcon size={11} />
            <span>{CREDITS}</span>
          </a>
        </div>
      </main>

      {/* ─── Mobile bottom nav ─── */}
      <nav style={S.mobileBottomNav} className="mobileBottomNav">
        {navItems.map(([k, ico, label]) => (
          <button
            key={k}
            onClick={() => navigate(k)}
            style={{ ...S.mobileNavBtn, ...(page === k ? S.mobileNavBtnA : {}) }}
            className="mobileNavBtn"
            type="button"
          >
            <span style={{ fontSize: 20, lineHeight: 1 }}>{ico}</span>
            <span style={{ fontSize: 9, marginTop: 3, letterSpacing: 0.2 }}>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

/* ─── BRAND COMPONENTS ─── */
function Logo({ size = 22 }: { size?: number }) {
  return (
    <div style={{
      width: size, height: size, borderRadius: size * 0.28,
      background: `linear-gradient(135deg, ${C.accent} 0%, #34d399 100%)`,
      display: "flex", alignItems: "center", justifyContent: "center",
      flexShrink: 0,
      boxShadow: "0 4px 14px rgba(110,231,183,0.25)",
    }}>
      <svg width={size * 0.55} height={size * 0.55} viewBox="0 0 24 24" fill="none">
        <path d="M3 17l6-6 4 4 8-8" stroke="#0e0f12" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

function InstagramIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect>
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path>
      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line>
    </svg>
  );
}

/* ─── JOURNAL ─── */
interface JournalProps {
  trades: SavedTrade[];
  onView: (t: SavedTrade) => void;
  onNew: () => void;
}
function Journal({ trades, onView, onNew }: JournalProps) {
  const [search, setSearch] = useState("");
  const [filterContract, setFilterContract] = useState("");
  const [filterOutcome, setFilterOutcome] = useState("");
  const [filterRules, setFilterRules] = useState<"" | "yes" | "no">("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trades.filter((t) => {
      if (filterContract && t.contract !== filterContract) return false;
      if (filterOutcome && t.outcome !== filterOutcome) return false;
      if (filterRules === "yes" && !t.followedRules) return false;
      if (filterRules === "no" && t.followedRules) return false;
      if (q) {
        const hay = [t.contract, t.setup, t.session, t.notes, t.strategy, t.mistakes, (t.tags || []).join(" ")].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [trades, search, filterContract, filterOutcome, filterRules]);

  const hasFilter = search || filterContract || filterOutcome || filterRules;
  const totalPnL = filtered.reduce((s, t) => s + calcPnL(t), 0);

  return (
    <div>
      <div style={S.pgHead}>
        <div>
          <h1 style={S.pgTitle}>Journal</h1>
          <p style={S.pgSub}>Track and review your futures trades</p>
        </div>
        <button onClick={onNew} style={S.primaryBtn} className="primaryBtn">+ New Trade</button>
      </div>

      {trades.length > 0 && (
        <div style={S.filterBar}>
          <input type="text" placeholder="Search notes, tags, setup…" value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ ...S.inp, flex: "1 1 220px", minWidth: 0 }} className="inp" />
          <select value={filterContract} onChange={(e) => setFilterContract(e.target.value)}
            style={{ ...S.inp, width: "auto", flex: "0 0 auto" }} className="inp">
            <option value="">All contracts</option>
            {CONTRACTS.map((c) => <option key={c.sym} value={c.sym}>{c.sym}</option>)}
          </select>
          <select value={filterOutcome} onChange={(e) => setFilterOutcome(e.target.value)}
            style={{ ...S.inp, width: "auto", flex: "0 0 auto" }} className="inp">
            <option value="">All outcomes</option>
            <option value="Win">Win</option>
            <option value="Loss">Loss</option>
            <option value="BE">Breakeven</option>
          </select>
          <select value={filterRules} onChange={(e) => setFilterRules(e.target.value as "" | "yes" | "no")}
            style={{ ...S.inp, width: "auto", flex: "0 0 auto" }} className="inp">
            <option value="">All rule status</option>
            <option value="yes">Followed rules</option>
            <option value="no">Broke rules</option>
          </select>
          {hasFilter && (
            <button onClick={() => { setSearch(""); setFilterContract(""); setFilterOutcome(""); setFilterRules(""); }}
              style={{ ...S.ghostBtn, padding: "8px 14px", fontSize: 12 }} className="ghostBtn" type="button">
              Clear
            </button>
          )}
        </div>
      )}

      {!trades.length ? (
        <div style={S.empty}>
          <div style={S.emptyIcon}>📋</div>
          <h3 style={S.emptyTitle}>No trades yet</h3>
          <p style={S.emptyText}>Click &ldquo;New Trade&rdquo; to log your first trade and start building your edge.</p>
          <button onClick={onNew} style={{ ...S.primaryBtn, marginTop: 18 }} className="primaryBtn">+ New Trade</button>
        </div>
      ) : !filtered.length ? (
        <div style={S.empty}>
          <div style={S.emptyIcon}>🔍</div>
          <p style={S.emptyText}>No trades match your filters.</p>
        </div>
      ) : (
        <div style={S.tbl}>
          <div style={S.tH}>
            <span style={{ flex: 1.2 }}>Date</span>
            <span style={{ flex: 0.7 }}>Contract</span>
            <span style={{ flex: 0.6 }}>Side</span>
            <span style={{ flex: 0.4 }}>Qty</span>
            <span style={{ flex: 0.6 }}>Outcome</span>
            <span style={{ flex: 0.4 }}>Rules</span>
            <span style={{ flex: 0.7 }}>Session</span>
            <span style={{ flex: 0.7 }}>Setup</span>
            <span style={{ flex: 1, textAlign: "right" }}>P&L</span>
          </div>
          {filtered.map((t) => {
            const p = calcPnL(t);
            return (
              <div key={t.id} className="trow" style={S.tR} onClick={() => onView(t)}>
                <span style={{ flex: 1.2, color: C.textSoft, fontSize: 13 }}>{fmtDate(t.date)}</span>
                <span style={{ flex: 0.7 }}><span style={S.badge}>{t.contract}</span></span>
                <span style={{ flex: 0.6 }}>
                  <span style={{
                    ...S.pill,
                    background: t.side === "Long" ? C.greenSoft : C.redSoft,
                    color: t.side === "Long" ? C.green : C.red,
                    border: `1px solid ${t.side === "Long" ? C.greenBorder : C.redBorder}`,
                  }}>
                    {t.side === "Long" ? "↑" : "↓"} {t.side}
                  </span>
                </span>
                <span style={{ flex: 0.4, color: C.textSoft, fontSize: 13 }}>{t.qty}</span>
                <span style={{ flex: 0.6 }}>
                  {t.outcome ? (
                    <span style={{
                      ...S.pill, fontSize: 11,
                      background: t.outcome === "Win" ? C.greenSoft : t.outcome === "Loss" ? C.redSoft : C.yellowSoft,
                      color: t.outcome === "Win" ? C.green : t.outcome === "Loss" ? C.red : C.yellow,
                      border: `1px solid ${t.outcome === "Win" ? C.greenBorder : t.outcome === "Loss" ? C.redBorder : C.yellowBorder}`,
                    }}>{t.outcome}</span>
                  ) : <span style={{ color: C.textDim }}>—</span>}
                </span>
                <span style={{ flex: 0.4 }}>
                  {t.followedRules
                    ? <span style={{ color: C.green, fontSize: 14 }} title="Followed rules">✓</span>
                    : <span style={{ color: C.red, fontSize: 14 }} title="Broke rules">✗</span>}
                </span>
                <span style={{ flex: 0.7, color: C.textMuted, fontSize: 12 }}>{t.session || "—"}</span>
                <span style={{ flex: 0.7, color: C.textMuted, fontSize: 12 }}>{t.setup || "—"}</span>
                <span style={{
                  flex: 1, textAlign: "right", fontWeight: 700,
                  fontVariantNumeric: "tabular-nums", fontSize: 14,
                  color: p >= 0 ? C.green : C.red,
                }}>{fmtMoney(p)}</span>
              </div>
            );
          })}
          <div style={S.tF}>
            <span>{filtered.length} of {trades.length} trade{trades.length !== 1 ? "s" : ""}{hasFilter ? " (filtered)" : ""}</span>
            <span style={{ marginLeft: "auto", fontWeight: 700, color: totalPnL >= 0 ? C.green : C.red, fontVariantNumeric: "tabular-nums" }}>
              Total: {fmtMoney(totalPnL)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── CALENDAR PAGE ─── */
interface CalendarPageProps { trades: SavedTrade[] }
function CalendarPage({ trades }: CalendarPageProps) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());

  const dayMap = useMemo(() => {
    const map: Record<string, { pnl: number; n: number; w: number; l: number; followed: number; violated: number }> = {};
    for (const t of trades) {
      if (!map[t.date]) map[t.date] = { pnl: 0, n: 0, w: 0, l: 0, followed: 0, violated: 0 };
      const p = calcPnL(t);
      map[t.date].pnl += p;
      map[t.date].n++;
      if (p > 0) map[t.date].w++;
      if (p < 0) map[t.date].l++;
      if (t.followedRules) map[t.date].followed++;
      else map[t.date].violated++;
    }
    return map;
  }, [trades]);

  const firstOfMonth = new Date(year, month, 1);
  const lastOfMonth = new Date(year, month + 1, 0);
  const leadingBlanks = firstOfMonth.getDay();
  const daysInMonth = lastOfMonth.getDate();
  const totalCells = leadingBlanks + daysInMonth;
  const trailingBlanks = (7 - (totalCells % 7)) % 7;
  const cells: Array<{ day: number | null; dateStr: string }> = [];
  for (let i = 0; i < leadingBlanks; i++) cells.push({ day: null, dateStr: "" });
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push({ day: d, dateStr });
  }
  for (let i = 0; i < trailingBlanks; i++) cells.push({ day: null, dateStr: "" });

  const weeks: Array<typeof cells> = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  const monthTrades = trades.filter((t) => {
    const d = new Date(t.date + "T12:00:00");
    return d.getFullYear() === year && d.getMonth() === month;
  });
  const monthPnL = monthTrades.reduce((s, t) => s + calcPnL(t), 0);
  const monthWins = monthTrades.filter((t) => calcPnL(t) > 0).length;
  const monthFollowed = monthTrades.filter((t) => t.followedRules).length;
  const monthCompliance = monthTrades.length ? (monthFollowed / monthTrades.length) * 100 : 0;

  const monthName = new Date(year, month, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const todayStr = today();

  const goPrev = () => { if (month === 0) { setMonth(11); setYear(year - 1); } else setMonth(month - 1); };
  const goNext = () => { if (month === 11) { setMonth(0); setYear(year + 1); } else setMonth(month + 1); };
  const goToday = () => { const n = new Date(); setYear(n.getFullYear()); setMonth(n.getMonth()); };

  return (
    <div>
      <div style={S.pgHead}>
        <div>
          <h1 style={S.pgTitle}>Calendar</h1>
          <p style={S.pgSub}>Daily P&L and rule compliance</p>
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <button onClick={goPrev} style={S.iconBtn} className="iconBtn" type="button" aria-label="Previous month">‹</button>
          <button onClick={goToday} style={{ ...S.ghostBtn, padding: "8px 14px", fontSize: 13 }} className="ghostBtn" type="button">Today</button>
          <button onClick={goNext} style={S.iconBtn} className="iconBtn" type="button" aria-label="Next month">›</button>
        </div>
      </div>

      <div style={{ ...S.sec, marginTop: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 18 }}>
          <h2 style={{ fontSize: 22, fontWeight: 700, color: C.text, letterSpacing: -0.5 }}>{monthName}</h2>
          <div style={{ display: "flex", gap: 14, fontSize: 12, color: C.textSoft, flexWrap: "wrap" }}>
            <SmallStat label="Net" value={fmtMoney(monthPnL)} color={monthPnL >= 0 ? C.green : C.red} />
            <SmallStat label="Trades" value={String(monthTrades.length)} />
            <SmallStat label="Win days" value={monthTrades.length > 0 ? `${monthWins}/${monthTrades.length}` : "—"} />
            {monthTrades.length > 0 && (
              <SmallStat
                label="Rules"
                value={`${monthCompliance.toFixed(0)}%`}
                color={monthCompliance >= 80 ? C.green : monthCompliance >= 50 ? C.yellow : C.red}
              />
            )}
          </div>
        </div>

        <div style={{ overflowX: "auto" }}>
          <div style={{ minWidth: 720 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr) 96px", gap: 6, marginBottom: 6 }}>
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <div key={d} style={S.calHeader}>{d}</div>
              ))}
              <div style={S.calHeader}>Week</div>
            </div>

            {weeks.map((week, wi) => {
              const weekPnL = week.reduce((s, c) => s + (c.dateStr && dayMap[c.dateStr] ? dayMap[c.dateStr].pnl : 0), 0);
              const weekTrades = week.reduce((s, c) => s + (c.dateStr && dayMap[c.dateStr] ? dayMap[c.dateStr].n : 0), 0);
              return (
                <div key={wi} style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr) 96px", gap: 6, marginBottom: 6 }}>
                  {week.map((cell, di) => {
                    if (cell.day === null) return <div key={di} style={{ minHeight: 84 }} />;
                    const data = dayMap[cell.dateStr];
                    const isToday = cell.dateStr === todayStr;
                    const hasData = !!data;
                    const positive = hasData && data.pnl > 0;
                    const negative = hasData && data.pnl < 0;
                    return (
                      <div key={di} className="calCell" style={{
                        minHeight: 84,
                        background: hasData
                          ? positive ? C.greenSoft
                          : negative ? C.redSoft
                          : C.yellowSoft
                          : C.bg1,
                        border: `1px solid ${
                          isToday ? C.accent
                          : positive ? C.greenBorder
                          : negative ? C.redBorder
                          : C.borderSoft
                        }`,
                        borderRadius: 8,
                        padding: "8px 10px",
                        display: "flex", flexDirection: "column",
                        position: "relative",
                        transition: "all .15s",
                        boxShadow: isToday ? `0 0 0 1px ${C.accent}, 0 4px 14px rgba(110,231,183,0.15)` : "none",
                      }}>
                        <div style={{
                          fontSize: 11, color: isToday ? C.accent : hasData ? C.textSoft : C.textDim,
                          fontWeight: isToday ? 700 : 500,
                        }}>{cell.day}</div>
                        {hasData && (
                          <>
                            <div style={{
                              fontSize: 14, fontWeight: 700, marginTop: 4,
                              color: positive ? C.green : negative ? C.red : C.yellow,
                              fontVariantNumeric: "tabular-nums", letterSpacing: -0.3,
                            }}>{fmtMoneyCompact(data.pnl)}</div>
                            <div style={{ fontSize: 10, color: C.textMuted, marginTop: "auto", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                              <span>{data.n} trade{data.n !== 1 ? "s" : ""}</span>
                              {data.violated > 0 ? (
                                <span style={{ color: C.red, fontSize: 12 }} title={`${data.violated} rule violation${data.violated !== 1 ? "s" : ""}`}>✗</span>
                              ) : (
                                <span style={{ color: C.green, fontSize: 12 }} title="All rules followed">✓</span>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                  <div style={{
                    minHeight: 84, background: C.bg2, border: `1px solid ${C.borderSoft}`,
                    borderRadius: 8, padding: "8px 10px",
                    display: "flex", flexDirection: "column", justifyContent: "center",
                  }}>
                    <div style={{ fontSize: 10, color: C.textMuted, marginBottom: 2, textTransform: "uppercase", letterSpacing: 0.5 }}>W{wi + 1}</div>
                    <div style={{
                      fontSize: 14, fontWeight: 700,
                      color: weekPnL > 0 ? C.green : weekPnL < 0 ? C.red : C.textDim,
                      fontVariantNumeric: "tabular-nums", letterSpacing: -0.3,
                    }}>{weekTrades > 0 ? fmtMoneyCompact(weekPnL) : "—"}</div>
                    {weekTrades > 0 && <div style={{ fontSize: 10, color: C.textMuted, marginTop: 2 }}>{weekTrades} trade{weekTrades !== 1 ? "s" : ""}</div>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div style={{ display: "flex", gap: 18, marginTop: 18, fontSize: 11, color: C.textMuted, flexWrap: "wrap", paddingTop: 14, borderTop: `1px solid ${C.borderSoft}` }}>
          <span><span style={{ display: "inline-block", width: 10, height: 10, background: C.greenSoft, border: `1px solid ${C.greenBorder}`, borderRadius: 3, marginRight: 6, verticalAlign: "middle" }} />Profit</span>
          <span><span style={{ display: "inline-block", width: 10, height: 10, background: C.redSoft, border: `1px solid ${C.redBorder}`, borderRadius: 3, marginRight: 6, verticalAlign: "middle" }} />Loss</span>
          <span><span style={{ display: "inline-block", width: 10, height: 10, background: C.yellowSoft, border: `1px solid ${C.yellowBorder}`, borderRadius: 3, marginRight: 6, verticalAlign: "middle" }} />Breakeven</span>
          <span style={{ color: C.green }}>✓ All rules followed</span>
          <span style={{ color: C.red }}>✗ Rule violation</span>
        </div>
      </div>
    </div>
  );
}

function SmallStat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <span style={{ fontSize: 10, color: C.textMuted, textTransform: "uppercase", letterSpacing: 0.6, fontWeight: 600 }}>{label}</span>
      <span style={{ fontSize: 14, fontWeight: 700, color: color || C.text, fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </div>
  );
}

/* ─── STATS ─── */
interface StatsPageProps { stats: Stats | null }
function StatsPage({ stats }: StatsPageProps) {
  if (!stats) return (
    <div>
      <h1 style={S.pgTitle}>Dashboard</h1>
      <div style={S.empty}>
        <div style={S.emptyIcon}>📊</div>
        <h3 style={S.emptyTitle}>Waiting for data</h3>
        <p style={S.emptyText}>Add some trades to see analytics here.</p>
      </div>
    </div>
  );

  const maxAbs = Math.max(...stats.eq.map((e) => Math.abs(e.cum)), 1);
  const W = Math.max(stats.eq.length * 56, 280);
  const H = 160;
  const pts = stats.eq.map((e, i) => ({
    x: (i / (stats.eq.length - 1 || 1)) * (W - 40) + 20,
    y: H / 2 - (e.cum / maxAbs) * (H / 2 - 14),
  }));
  const line = pts.map((p, i) => (i === 0 ? "M" : "L") + p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" ");

  const compliancePct = stats.n > 0 ? (stats.rulesFollowedCount / stats.n) * 100 : 0;
  const ruleEdge = stats.avgPnlFollowed - stats.avgPnlViolated;

  return (
    <div>
      <h1 style={S.pgTitle}>Dashboard</h1>
      <p style={S.pgSub}>Your performance at a glance</p>

      <div style={S.heroCard}>
        <div style={{ position: "relative", zIndex: 1 }}>
          <div style={{ fontSize: 11, color: C.textMuted, fontWeight: 600, letterSpacing: 1, textTransform: "uppercase", marginBottom: 8 }}>Net P&L</div>
          <div style={{
            fontSize: 44, fontWeight: 700,
            color: stats.total >= 0 ? C.green : C.red,
            fontVariantNumeric: "tabular-nums", letterSpacing: -1.5,
            lineHeight: 1,
          }}>{fmtMoney(stats.total)}</div>
          <div style={{ display: "flex", gap: 18, marginTop: 14, fontSize: 12, color: C.textSoft, flexWrap: "wrap" }}>
            <span><strong style={{ color: C.text }}>{stats.n}</strong> trades</span>
            <span><strong style={{ color: stats.wr >= 50 ? C.green : C.red }}>{stats.wr.toFixed(1)}%</strong> win rate</span>
            <span><strong style={{ color: stats.pf >= 1 ? C.green : C.red }}>{stats.pf === Infinity ? "∞" : stats.pf.toFixed(2)}</strong> profit factor</span>
          </div>
        </div>
      </div>

      <div style={{ ...S.sGrid, marginTop: 18 }}>
        <SCard l="Win Rate" v={stats.wr.toFixed(1) + "%"} c={stats.wr >= 50 ? C.green : C.red} />
        <SCard l="Profit Factor" v={stats.pf === Infinity ? "∞" : stats.pf.toFixed(2)} c={stats.pf >= 1 ? C.green : C.red} />
        <SCard l="Total Trades" v={String(stats.n)} />
        <SCard l="Avg Win" v={fmtMoney(stats.avgW)} c={C.green} />
        <SCard l="Avg Loss" v={fmtMoney(-stats.avgL)} c={C.red} />
        <SCard l="Best Trade" v={fmtMoney(stats.best)} c={C.green} />
        <SCard l="Worst Trade" v={fmtMoney(stats.worst)} c={C.red} />
        <SCard l="W / L / BE" v={`${stats.w} / ${stats.l} / ${stats.be}`} />
      </div>

      <div style={S.sec}>
        <h3 style={S.secT}>🔥 Streaks</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: 12, marginTop: 12 }}>
          <div style={S.sCard}>
            <div style={S.sCardLabel}>Current Streak</div>
            <div style={{
              fontSize: 28, fontWeight: 700, marginTop: 4,
              color: stats.currentStreak > 0 ? C.green : stats.currentStreak < 0 ? C.red : C.textMuted,
              letterSpacing: -0.8,
            }}>
              {stats.currentStreak === 0 ? "—" :
                stats.currentStreak > 0 ? `${stats.currentStreak} W` : `${Math.abs(stats.currentStreak)} L`}
            </div>
          </div>
          <div style={S.sCard}>
            <div style={S.sCardLabel}>Longest Win Streak</div>
            <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4, color: C.green, letterSpacing: -0.8 }}>{stats.longestWin || "—"}</div>
          </div>
          <div style={S.sCard}>
            <div style={S.sCardLabel}>Longest Loss Streak</div>
            <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4, color: C.red, letterSpacing: -0.8 }}>{stats.longestLoss || "—"}</div>
          </div>
        </div>
      </div>

      <div style={S.sec}>
        <h3 style={S.secT}>📏 Rule Compliance</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: 12, marginTop: 12 }}>
          <div style={{
            ...S.sCard,
            background: compliancePct >= 80 ? C.greenSoft : compliancePct >= 50 ? C.yellowSoft : C.redSoft,
            border: `1px solid ${compliancePct >= 80 ? C.greenBorder : compliancePct >= 50 ? C.yellowBorder : C.redBorder}`,
          }}>
            <div style={S.sCardLabel}>Compliance Rate</div>
            <div style={{
              fontSize: 28, fontWeight: 700, marginTop: 4, letterSpacing: -0.8,
              color: compliancePct >= 80 ? C.green : compliancePct >= 50 ? C.yellow : C.red,
            }}>{compliancePct.toFixed(0)}%</div>
            <div style={{ fontSize: 11, color: C.textMuted, marginTop: 6 }}>
              {stats.rulesFollowedCount} followed · {stats.rulesViolatedCount} broke
            </div>
          </div>
          <div style={S.sCard}>
            <div style={S.sCardLabel}>Avg P&L (followed)</div>
            <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: stats.avgPnlFollowed >= 0 ? C.green : C.red, letterSpacing: -0.5 }}>
              {stats.rulesFollowedCount > 0 ? fmtMoney(stats.avgPnlFollowed) : "—"}
            </div>
          </div>
          <div style={S.sCard}>
            <div style={S.sCardLabel}>Avg P&L (broke)</div>
            <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: stats.avgPnlViolated >= 0 ? C.green : C.red, letterSpacing: -0.5 }}>
              {stats.rulesViolatedCount > 0 ? fmtMoney(stats.avgPnlViolated) : "—"}
            </div>
          </div>
          {stats.rulesFollowedCount > 0 && stats.rulesViolatedCount > 0 && (
            <div style={S.sCard}>
              <div style={S.sCardLabel}>Discipline Edge</div>
              <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: ruleEdge >= 0 ? C.green : C.red, letterSpacing: -0.5 }}>
                {ruleEdge >= 0 ? "+" : ""}{fmtMoney(ruleEdge)}
              </div>
              <div style={{ fontSize: 11, color: C.textMuted, marginTop: 6 }}>per trade vs broken</div>
            </div>
          )}
        </div>
      </div>

      <div style={S.sec}>
        <h3 style={S.secT}>Equity Curve</h3>
        <div style={{ overflowX: "auto", padding: "8px 0" }}>
          <svg width={W} height={H + 28} style={{ display: "block" }}>
            <line x1="20" y1={H / 2} x2={W - 20} y2={H / 2} stroke={C.borderSoft} strokeWidth="1" strokeDasharray="2 4" />
            <defs>
              <linearGradient id="eq" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={C.green} stopOpacity="0.25" />
                <stop offset="100%" stopColor={C.green} stopOpacity="0" />
              </linearGradient>
            </defs>
            {pts.length > 1 && (
              <path d={line + `L${pts[pts.length - 1].x},${H / 2}L${pts[0].x},${H / 2}Z`} fill="url(#eq)" />
            )}
            {pts.length > 1 && <path d={line} fill="none" stroke={C.green} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
            {pts.map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r="4"
                fill={stats.eq[i].cum >= 0 ? C.green : C.red} stroke={C.bg1} strokeWidth="2" />
            ))}
            {stats.eq.map((e, i) => (
              <text key={i} x={pts[i].x} y={H + 18} fill={C.textMuted} fontSize="10" textAnchor="middle" fontFamily="'DM Sans'">
                {e.d.slice(5)}
              </text>
            ))}
          </svg>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 14, marginTop: 14 }}>
        <div style={S.sec}>
          <h3 style={S.secT}>By Contract</h3>
          {Object.entries(stats.bySym).map(([s, d]) => (
            <div key={s} style={S.bRow}>
              <span style={S.badge}>{s}</span>
              <span style={{ color: C.textMuted, fontSize: 12, flex: 1 }}>
                {d.n}t · {((d.w / d.n) * 100).toFixed(0)}%
              </span>
              <span style={{ fontWeight: 700, color: d.pnl >= 0 ? C.green : C.red, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(d.pnl)}</span>
            </div>
          ))}
        </div>
        <div style={S.sec}>
          <h3 style={S.secT}>By Session</h3>
          {Object.entries(stats.bySess).map(([s, d]) => (
            <div key={s} style={S.bRow}>
              <span style={{ color: C.textSoft, width: 110, fontSize: 13 }}>{s}</span>
              <span style={{ color: C.textMuted, fontSize: 12, flex: 1 }}>
                {d.n}t · {((d.w / d.n) * 100).toFixed(0)}%
              </span>
              <span style={{ fontWeight: 700, color: d.pnl >= 0 ? C.green : C.red, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(d.pnl)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface SCardProps { l: string; v: string; c?: string; big?: boolean }
function SCard({ l, v, c, big }: SCardProps) {
  return (
    <div style={{ ...S.sCard, ...(big ? { gridColumn: "span 2" } : {}) }}>
      <div style={S.sCardLabel}>{l}</div>
      <div style={{
        fontSize: big ? 28 : 20, fontWeight: 700, marginTop: 4,
        color: c || C.text, fontVariantNumeric: "tabular-nums", letterSpacing: -0.5,
      }}>{v}</div>
    </div>
  );
}

/* ─── LOT SIZE CALCULATOR ─── */
function LotSizeCalculator() {
  const [contract, setContract] = useState<string>("NQ");
  const [account, setAccount] = useState<string>("10000");
  const [riskPct, setRiskPct] = useState<string>("1");
  const [entry, setEntry] = useState<string>("");
  const [stop, setStop] = useState<string>("");
  const [target, setTarget] = useState<string>("");

  const c = CONTRACTS.find((x) => x.sym === contract);

  const result = useMemo(() => {
    if (!c) return null;
    const acc = parseFloat(account);
    const pct = parseFloat(riskPct);
    const e = parseFloat(entry);
    const s = parseFloat(stop);
    if (isNaN(acc) || isNaN(pct) || isNaN(e) || isNaN(s)) return null;
    if (acc <= 0 || pct <= 0) return null;
    if (e === s) return { error: "Entry and stop are the same price." };

    const riskDollars = acc * (pct / 100);
    const priceDistance = Math.abs(e - s);
    const ticks = Math.round(priceDistance / c.tickSize);
    if (ticks <= 0) return { error: "Stop distance is less than one tick." };

    const riskPerContract = ticks * c.tick;
    const contracts = Math.floor(riskDollars / riskPerContract);
    const actualRisk = contracts * riskPerContract;

    const tp = parseFloat(target);
    let rrRatio: number | null = null;
    let rewardPerContract: number | null = null;
    let totalReward: number | null = null;
    if (!isNaN(tp) && tp !== e && contracts > 0) {
      const rewardTicks = Math.round(Math.abs(tp - e) / c.tickSize);
      rewardPerContract = rewardTicks * c.tick;
      totalReward = rewardPerContract * contracts;
      rrRatio = rewardPerContract / riskPerContract;
    }

    return {
      error: null as string | null,
      contracts, ticks, riskDollars, actualRisk, riskPerContract,
      tickValue: c.tick, tickSize: c.tickSize,
      rrRatio, rewardPerContract, totalReward,
      side: e > s ? "Long" : "Short",
    };
  }, [c, account, riskPct, entry, stop, target]);

  return (
    <div style={{ maxWidth: 720 }}>
      <h1 style={S.pgTitle}>Lot Size Calculator</h1>
      <p style={S.pgSub}>Position sizing for fixed-fractional risk</p>

      <div style={S.fSec}>
        <div style={S.fRow}>
          <FG l="Contract">
            <select value={contract} onChange={(e) => setContract(e.target.value)} style={S.inp} className="inp">
              {CONTRACTS.map((c) => (
                <option key={c.sym} value={c.sym}>{c.sym} — {c.name}</option>
              ))}
            </select>
          </FG>
          <FG l="Account Size ($)">
            <input type="number" min="0" step="any" value={account}
              onChange={(e) => setAccount(e.target.value)} style={S.inp} className="inp" placeholder="10000" />
          </FG>
          <FG l="Risk Per Trade (%)">
            <input type="number" min="0" step="0.1" value={riskPct}
              onChange={(e) => setRiskPct(e.target.value)} style={S.inp} className="inp" placeholder="1" />
          </FG>
        </div>
        <div style={S.fRow}>
          <FG l="Entry Price">
            <input type="number" step="any" value={entry}
              onChange={(e) => setEntry(e.target.value)} style={S.inp} className="inp" placeholder="0.00" />
          </FG>
          <FG l="Stop Loss">
            <input type="number" step="any" value={stop}
              onChange={(e) => setStop(e.target.value)} style={S.inp} className="inp" placeholder="0.00" />
          </FG>
          <FG l="Take Profit (optional)">
            <input type="number" step="any" value={target}
              onChange={(e) => setTarget(e.target.value)} style={S.inp} className="inp" placeholder="0.00" />
          </FG>
        </div>
      </div>

      {c && (
        <div style={{ ...S.sec, marginTop: 18 }}>
          <h3 style={S.secT}>{c.sym} Contract Spec</h3>
          <div style={{ display: "flex", gap: 24, fontSize: 13, color: C.textSoft, marginTop: 6 }}>
            <span>Tick size: <strong style={{ color: C.text }}>{c.tickSize}</strong></span>
            <span>Tick value: <strong style={{ color: C.text }}>${c.tick}</strong></span>
          </div>
        </div>
      )}

      {result && result.error && (
        <div style={S.warning}>{result.error}</div>
      )}

      {result && !result.error && (
        <>
          <div style={S.heroCard}>
            <div style={{ fontSize: 11, color: C.textMuted, fontWeight: 600, letterSpacing: 1, textTransform: "uppercase", marginBottom: 8 }}>
              Recommended Position
            </div>
            <div style={{
              fontSize: 44, fontWeight: 700,
              color: result.contracts > 0 ? C.green : C.red,
              fontVariantNumeric: "tabular-nums", letterSpacing: -1.5, lineHeight: 1,
            }}>
              {result.contracts} <span style={{ fontSize: 18, fontWeight: 500, color: C.textSoft, letterSpacing: 0 }}>contract{result.contracts !== 1 ? "s" : ""}</span>
            </div>
            {result.contracts === 0 && (
              <div style={{ fontSize: 12, color: C.red, marginTop: 12, lineHeight: 1.5 }}>
                Stop is too wide for your risk budget. Reduce stop distance, increase risk %, or grow account.
              </div>
            )}
          </div>

          <div style={{ ...S.sGrid, marginTop: 16 }}>
            <SCard l="Direction" v={result.side} c={result.side === "Long" ? C.green : C.red} />
            <SCard l="Stop Distance" v={`${result.ticks} ticks`} />
            <SCard l="Risk per Contract" v={"$" + result.riskPerContract.toFixed(2)} />
            <SCard l="Risk Budget" v={"$" + result.riskDollars.toFixed(2)} />
            <SCard l="Actual Risk" v={"$" + result.actualRisk.toFixed(2)}
              c={result.actualRisk > result.riskDollars ? C.red : C.green} />
            {result.rrRatio !== null && (
              <SCard l="R:R Ratio" v={`1 : ${result.rrRatio.toFixed(2)}`}
                c={result.rrRatio >= 1 ? C.green : C.red} />
            )}
            {result.totalReward !== null && (
              <SCard l="Potential Reward" v={"$" + result.totalReward.toFixed(2)} c={C.green} />
            )}
          </div>

          <div style={{ ...S.sec, marginTop: 16 }}>
            <h3 style={S.secT}>How this is calculated</h3>
            <div style={{ color: C.textSoft, fontSize: 13, lineHeight: 1.8, marginTop: 8 }}>
              Risk budget = account × risk% = <strong style={{ color: C.text }}>${result.riskDollars.toFixed(2)}</strong>
              <br />
              Stop = {result.ticks} ticks × ${result.tickValue}/tick = <strong style={{ color: C.text }}>${result.riskPerContract.toFixed(2)}</strong> per contract
              <br />
              Contracts = floor(${result.riskDollars.toFixed(2)} ÷ ${result.riskPerContract.toFixed(2)}) = <strong style={{ color: C.text }}>{result.contracts}</strong>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ─── RULES PAGE ─── */
interface RulesPageProps { rules: string; onSave: (rules: string) => boolean }
function RulesPage({ rules, onSave }: RulesPageProps) {
  const [draft, setDraft] = useState(rules);
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");
  const [editing, setEditing] = useState(false);

  useEffect(() => { setDraft(rules); }, [rules]);

  const handleSave = () => {
    const ok = onSave(draft);
    if (ok) {
      setStatus("saved");
      setEditing(false);
      setTimeout(() => setStatus("idle"), 1500);
    } else setStatus("error");
  };

  return (
    <div style={{ maxWidth: 720 }}>
      <h1 style={S.pgTitle}>Trading Rules</h1>
      <p style={S.pgSub}>Your personal rulebook — shown when logging trades and tracked for compliance</p>

      <div style={{ ...S.sec, marginTop: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h3 style={S.secT}>My Rules</h3>
          {!editing && (
            <button onClick={() => setEditing(true)} style={{ ...S.ghostBtn, padding: "7px 16px", fontSize: 13 }} className="ghostBtn" type="button">
              Edit
            </button>
          )}
        </div>

        {editing ? (
          <>
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)}
              style={{ ...S.inp, minHeight: 260, resize: "vertical", lineHeight: 1.7 }}
              className="inp"
              placeholder="Write one rule per line…" />
            <div style={{ display: "flex", gap: 10, marginTop: 14, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
              <button onClick={() => setDraft(DEFAULT_RULES)} style={{ ...S.ghostBtn, fontSize: 13, padding: "8px 14px" }} className="ghostBtn" type="button">
                Reset to defaults
              </button>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => { setDraft(rules); setEditing(false); }}
                  style={{ ...S.ghostBtn, fontSize: 13, padding: "8px 14px" }} className="ghostBtn" type="button">
                  Cancel
                </button>
                <button onClick={handleSave} style={{ ...S.primaryBtn, fontSize: 13, padding: "8px 18px" }} className="primaryBtn" type="button">
                  Save Rules
                </button>
              </div>
            </div>
          </>
        ) : (
          <pre style={{
            color: C.textSoft, lineHeight: 1.9, whiteSpace: "pre-wrap", fontSize: 14,
            fontFamily: "'DM Sans', sans-serif", margin: 0,
          }}>{rules || "(No rules set. Click Edit to create your rulebook.)"}</pre>
        )}

        {status === "saved" && <div style={{ color: C.green, fontSize: 13, marginTop: 12 }}>✓ Rules saved.</div>}
        {status === "error" && <div style={{ color: C.red, fontSize: 13, marginTop: 12 }}>Failed to save.</div>}
      </div>

      <div style={{ ...S.sec, marginTop: 14 }}>
        <h3 style={S.secT}>How this works</h3>
        <ul style={{ color: C.textSoft, fontSize: 13, lineHeight: 1.9, paddingLeft: 20, marginTop: 8 }}>
          <li>Your rules show up at the top of the New Trade form as a reminder.</li>
          <li>When logging a trade, check the &ldquo;Followed my rules&rdquo; box if you stuck to them.</li>
          <li>The Dashboard tracks compliance and shows your <em style={{ color: C.accent, fontStyle: "normal", fontWeight: 600 }}>discipline edge</em>.</li>
          <li>The Calendar marks each day with ✓ or ✗ for at-a-glance discipline tracking.</li>
        </ul>
      </div>
    </div>
  );
}

/* ─── DATA / EXPORT-IMPORT ─── */
interface DataPageProps {
  trades: SavedTrade[];
  rules: string;
  onImport: (trades: SavedTrade[]) => { ok: number; failed: number };
  onImportRules: (rules: string) => boolean;
}
function DataPage({ trades, rules, onImport, onImportRules }: DataPageProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importStatus, setImportStatus] = useState<{ type: "info" | "success" | "error"; msg: string } | null>(null);
  const [importing, setImporting] = useState(false);

  const handleExportCsv = () => {
    if (!trades.length) { setImportStatus({ type: "error", msg: "No trades to export yet." }); return; }
    const csv = tradesToCsv(trades);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadFile(csv, `trade-journal-${stamp}.csv`, "text/csv;charset=utf-8");
    setImportStatus({ type: "success", msg: `Exported ${trades.length} trade${trades.length !== 1 ? "s" : ""} to CSV.` });
  };

  const handleExportJson = () => {
    if (!trades.length) { setImportStatus({ type: "error", msg: "No trades to export yet." }); return; }
    const payload: ExportPayload = {
      version: EXPORT_VERSION, exportedAt: new Date().toISOString(),
      count: trades.length, trades, rules,
    };
    const json = JSON.stringify(payload, null, 2);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadFile(json, `trade-journal-${stamp}.json`, "application/json");
    setImportStatus({ type: "success", msg: `Exported ${trades.length} trade${trades.length !== 1 ? "s" : ""} + rules to JSON.` });
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportStatus({ type: "info", msg: "Reading file…" });
    try {
      const text = await file.text();
      const { trades: parsed, rules: parsedRules } = parseImportFile(text);

      const proceed = window.confirm(
        `About to import ${parsed.length} trade${parsed.length !== 1 ? "s" : ""}` +
        (parsedRules ? " and your saved rules" : "") +
        ".\n\nMatching trade IDs will be updated; new ones added. Existing trades NOT in this file are kept.\n\nContinue?"
      );
      if (!proceed) { setImportStatus({ type: "info", msg: "Import cancelled." }); return; }

      const { ok, failed } = onImport(parsed);
      if (parsedRules) onImportRules(parsedRules);

      if (failed > 0) {
        setImportStatus({ type: "error", msg: "Import failed — browser storage may be full." });
      } else {
        setImportStatus({
          type: "success",
          msg: `Imported ${ok} trade${ok !== 1 ? "s" : ""}` + (parsedRules ? " and rules." : "."),
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown error";
      setImportStatus({ type: "error", msg: `Import failed: ${msg}` });
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div style={{ maxWidth: 720 }}>
      <h1 style={S.pgTitle}>Export / Import</h1>
      <p style={S.pgSub}>Back up your journal or restore from a previous export</p>

      <div style={S.warning}>
        <strong style={{ color: C.yellow }}>Heads up:</strong> Trades are stored in this browser only.
        Export regularly so you don&apos;t lose data.
      </div>

      <div style={{ ...S.sec, marginTop: 14 }}>
        <h3 style={S.secT}>Export</h3>
        <p style={{ fontSize: 13, color: C.textSoft, lineHeight: 1.6, marginTop: 6, marginBottom: 16 }}>
          You currently have <strong style={{ color: C.text }}>{trades.length}</strong> trade{trades.length !== 1 ? "s" : ""} logged.
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button onClick={handleExportCsv} style={S.primaryBtn} className="primaryBtn" type="button" disabled={!trades.length}>
            ↓ Export as CSV
          </button>
          <button onClick={handleExportJson} style={S.ghostBtn} className="ghostBtn" type="button" disabled={!trades.length}>
            ↓ Export as JSON (full backup)
          </button>
        </div>
        <div style={{ fontSize: 12, color: C.textMuted, marginTop: 14, lineHeight: 1.7 }}>
          <strong style={{ color: C.textSoft }}>CSV</strong> — opens in Excel/Sheets. No screenshots.<br />
          <strong style={{ color: C.textSoft }}>JSON</strong> — full backup with screenshots and rules. Use for restoring.
        </div>
      </div>

      <div style={{ ...S.sec, marginTop: 14 }}>
        <h3 style={S.secT}>Import</h3>
        <p style={{ fontSize: 13, color: C.textSoft, lineHeight: 1.6, marginTop: 6, marginBottom: 16 }}>
          Restore from a JSON backup. Matching IDs are updated; new IDs are added. Existing trades not in the file are kept.
        </p>
        <button onClick={() => fileRef.current?.click()} style={S.primaryBtn} className="primaryBtn"
          type="button" disabled={importing}>
          {importing ? "Importing…" : "↑ Import JSON"}
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json"
          onChange={handleImportFile} style={{ display: "none" }} />
      </div>

      {importStatus && (
        <div style={{
          marginTop: 18, padding: "12px 16px", borderRadius: 8, fontSize: 13,
          color: importStatus.type === "error" ? C.red : importStatus.type === "success" ? C.green : C.textSoft,
          background: importStatus.type === "error" ? C.redSoft : importStatus.type === "success" ? C.greenSoft : C.bg2,
          border: `1px solid ${importStatus.type === "error" ? C.redBorder : importStatus.type === "success" ? C.greenBorder : C.borderSoft}`,
        }}>{importStatus.msg}</div>
      )}
    </div>
  );
}

/* ─── FORM ─── */
interface TradeFormProps {
  trade: SavedTrade | null;
  rules: string;
  onSave: (t: SavedTrade) => void | Promise<void>;
  onCancel: () => void;
}
function TradeForm({ trade, rules, onSave, onCancel }: TradeFormProps) {
  const initialState: Trade = trade ? { ...trade } : {
    id: uid(), contract: "NQ", side: "Long", qty: 1,
    entryPrice: "", exitPrice: "",
    date: today(), entryTime: "", exitTime: "",
    setup: "", commission: 0, notes: "",
    rating: 3, strategy: "", htfBias: "", rr: "",
    session: "", outcome: "", images: [],
    followedRules: true, tags: [], mistakes: "",
  };

  const [f, sf] = useState<Trade>(initialState);
  const [err, setErr] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const [showRules, setShowRules] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  function s<K extends keyof Trade>(k: K, v: Trade[K]): void {
    sf((p) => ({ ...p, [k]: v }));
  }

  const pnl = f.entryPrice !== "" && f.exitPrice !== ""
    ? calcPnL({
        ...f,
        entryPrice: typeof f.entryPrice === "string" ? parseFloat(f.entryPrice) : f.entryPrice,
        exitPrice: typeof f.exitPrice === "string" ? parseFloat(f.exitPrice) : f.exitPrice,
      })
    : null;

  const handleImages = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const fileList = e.target.files;
    if (!fileList) return;
    const files = Array.from(fileList);
    const newImgs: string[] = [];
    const remaining = 5 - (f.images || []).length;
    for (const file of files.slice(0, remaining)) {
      try {
        const data = await compressImage(file);
        newImgs.push(data);
      } catch (err) { console.error("Image compression failed:", err); }
    }
    s("images", [...(f.images || []), ...newImgs]);
    if (fileRef.current) fileRef.current.value = "";
  };

  const removeImg = (i: number): void => {
    s("images", (f.images || []).filter((_, idx) => idx !== i));
  };

  const addTag = () => {
    const tag = tagInput.trim();
    if (!tag) return;
    if ((f.tags || []).includes(tag)) { setTagInput(""); return; }
    s("tags", [...(f.tags || []), tag]);
    setTagInput("");
  };

  const removeTag = (tag: string) => {
    s("tags", (f.tags || []).filter((t) => t !== tag));
  };

  const submit = async (): Promise<void> => {
    const entryNum = typeof f.entryPrice === "string" ? parseFloat(f.entryPrice) : f.entryPrice;
    const exitNum = typeof f.exitPrice === "string" ? parseFloat(f.exitPrice) : f.exitPrice;
    if (!f.entryPrice || !f.exitPrice || isNaN(entryNum) || isNaN(exitNum)) {
      setErr("Entry and exit prices are required.");
      return;
    }
    setErr("");
    setSubmitting(true);
    const qtyNum = typeof f.qty === "string" ? parseInt(f.qty) : f.qty;
    const commNum = typeof f.commission === "string" ? parseFloat(f.commission) : f.commission;
    const saved: SavedTrade = {
      ...f,
      entryPrice: entryNum, exitPrice: exitNum,
      qty: isNaN(qtyNum) ? 1 : qtyNum || 1,
      commission: isNaN(commNum) ? 0 : commNum || 0,
    };
    try {
      await onSave(saved);
    } finally { setSubmitting(false); }
  };

  return (
    <div style={{ maxWidth: 720 }}>
      <h1 style={S.pgTitle}>{trade ? "Edit Trade" : "New Trade"}</h1>
      <p style={S.pgSub}>{trade ? "Update this entry" : "Log a new futures trade"}</p>

      {rules.trim() && (
        <div style={{
          marginTop: 18, padding: "12px 16px", borderRadius: 10,
          background: `linear-gradient(135deg, ${C.accentSoft} 0%, ${C.accentDim} 100%)`,
          border: `1px solid ${C.greenBorder}`,
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }}
            onClick={() => setShowRules(!showRules)}>
            <span style={{ fontSize: 12, fontWeight: 600, color: C.green, display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 13 }}>📏</span> Your trading rules
              <span style={{ color: C.textMuted, marginLeft: 4 }}>{showRules ? "▾" : "▸"}</span>
            </span>
            <span style={{ fontSize: 11, color: C.textMuted }}>{showRules ? "Hide" : "Show"}</span>
          </div>
          {showRules && (
            <pre style={{
              color: C.textSoft, lineHeight: 1.8, whiteSpace: "pre-wrap", fontSize: 12,
              fontFamily: "'DM Sans', sans-serif", margin: "10px 0 0 0",
            }}>{rules}</pre>
          )}
        </div>
      )}

      <div style={S.fSec}>
        <div style={S.fRow}>
          <FG l="Contract">
            <select value={f.contract} onChange={(e) => s("contract", e.target.value)} style={S.inp} className="inp">
              {CONTRACTS.map((c) => (<option key={c.sym} value={c.sym}>{c.sym} — {c.name}</option>))}
            </select>
          </FG>
          <FG l="Side">
            <div style={{ display: "flex", gap: 8 }}>
              {(["Long", "Short"] as const).map((sd) => (
                <button key={sd} onClick={() => s("side", sd)} type="button"
                  className="sideT"
                  style={{
                    ...S.sideT,
                    ...(f.side === sd
                      ? sd === "Long"
                        ? { background: C.greenSoft, color: C.green, borderColor: C.greenBorder }
                        : { background: C.redSoft, color: C.red, borderColor: C.redBorder }
                      : {}),
                  }}>
                  {sd === "Long" ? "↑" : "↓"} {sd}
                </button>
              ))}
            </div>
          </FG>
          <FG l="Qty">
            <input type="number" min="1" value={f.qty}
              onChange={(e) => s("qty", e.target.value === "" ? 1 : Number(e.target.value))}
              style={S.inp} className="inp" />
          </FG>
        </div>

        <div style={S.fRow}>
          <FG l="Entry Price">
            <input type="number" step="any" value={f.entryPrice}
              onChange={(e) => s("entryPrice", e.target.value)} style={S.inp} className="inp" placeholder="0.00" />
          </FG>
          <FG l="Exit Price">
            <input type="number" step="any" value={f.exitPrice}
              onChange={(e) => s("exitPrice", e.target.value)} style={S.inp} className="inp" placeholder="0.00" />
          </FG>
          <FG l="Commission">
            <input type="number" step="0.01" value={f.commission}
              onChange={(e) => s("commission", e.target.value)} style={S.inp} className="inp" placeholder="0.00" />
          </FG>
        </div>

        <div style={S.fRow}>
          <FG l="Date">
            <input type="date" value={f.date} onChange={(e) => s("date", e.target.value)} style={S.inp} className="inp" />
          </FG>
          <FG l="Entry Time">
            <input type="time" value={f.entryTime} onChange={(e) => s("entryTime", e.target.value)} style={S.inp} className="inp" />
          </FG>
          <FG l="Exit Time">
            <input type="time" value={f.exitTime} onChange={(e) => s("exitTime", e.target.value)} style={S.inp} className="inp" />
          </FG>
        </div>

        <div style={S.fRow}>
          <FG l="Session">
            <select value={f.session} onChange={(e) => s("session", e.target.value)} style={S.inp} className="inp">
              <option value="">— Select —</option>
              {SESSIONS.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </FG>
          <FG l="Setup">
            <select value={f.setup} onChange={(e) => s("setup", e.target.value)} style={S.inp} className="inp">
              <option value="">— Select —</option>
              {SETUPS.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </FG>
          <FG l="R:R">
            <input type="text" value={f.rr} onChange={(e) => s("rr", e.target.value)} style={S.inp} className="inp" placeholder="e.g. 1:3" />
          </FG>
        </div>

        <div style={S.fRow}>
          <FG l="HTF Bias">
            <select value={f.htfBias} onChange={(e) => s("htfBias", e.target.value as HtfBias)} style={S.inp} className="inp">
              <option value="">— Select —</option>
              {HTF_OPTIONS.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </FG>
          <FG l="Outcome">
            <div style={{ display: "flex", gap: 6 }}>
              {(["Win", "Loss", "BE"] as const).map((o) => (
                <button key={o} onClick={() => s("outcome", o)} type="button" className="sideT"
                  style={{
                    ...S.sideT, fontSize: 12, padding: "8px 6px",
                    ...(f.outcome === o
                      ? o === "Win" ? { background: C.greenSoft, color: C.green, borderColor: C.greenBorder }
                      : o === "Loss" ? { background: C.redSoft, color: C.red, borderColor: C.redBorder }
                      : { background: C.yellowSoft, color: C.yellow, borderColor: C.yellowBorder }
                      : {}),
                  }}>{o}</button>
              ))}
            </div>
          </FG>
          <FG l="Rating">
            <div style={{ display: "flex", gap: 4, marginTop: 2 }}>
              {[1, 2, 3, 4, 5].map((r) => (
                <button key={r} onClick={() => s("rating", r)} type="button" className="rBtn"
                  style={{ ...S.rBtn, ...(f.rating >= r ? { background: C.text, color: C.bg0, borderColor: C.text } : {}) }}>
                  {r}
                </button>
              ))}
            </div>
          </FG>
        </div>

        <FG l="Did you follow your rules?">
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => s("followedRules", true)} type="button" className="sideT"
              style={{
                ...S.sideT,
                ...(f.followedRules
                  ? { background: C.greenSoft, color: C.green, borderColor: C.greenBorder, fontWeight: 600 }
                  : {}),
              }}>
              ✓ Yes, followed rules
            </button>
            <button onClick={() => s("followedRules", false)} type="button" className="sideT"
              style={{
                ...S.sideT,
                ...(!f.followedRules
                  ? { background: C.redSoft, color: C.red, borderColor: C.redBorder, fontWeight: 600 }
                  : {}),
              }}>
              ✗ No, broke rules
            </button>
          </div>
        </FG>

        {!f.followedRules && (
          <FG l="What rule did you break? / What was the mistake?">
            <textarea value={f.mistakes} onChange={(e) => s("mistakes", e.target.value)}
              style={{ ...S.inp, height: 70, resize: "vertical" }} className="inp"
              placeholder="e.g. Took trade during news, oversized position, no stop loss…" />
          </FG>
        )}

        <FG l="Tags">
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input type="text" value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTag(); } }}
              style={{ ...S.inp, flex: 1 }} className="inp"
              placeholder="Type a tag and press Enter (e.g. FOMO, good entry)" />
            <button onClick={addTag} type="button"
              style={{ ...S.ghostBtn, padding: "8px 14px", fontSize: 13 }} className="ghostBtn">+ Add</button>
          </div>
          {(f.tags || []).length > 0 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
              {f.tags.map((tag) => (
                <span key={tag} style={S.tag}>
                  {tag}
                  <button onClick={() => removeTag(tag)} type="button" aria-label={`Remove ${tag}`}
                    style={{ background: "none", border: "none", color: C.textMuted, cursor: "pointer", padding: 0, fontSize: 16, lineHeight: 1, marginLeft: 2 }}>×</button>
                </span>
              ))}
            </div>
          )}
        </FG>

        <FG l="Strategy">
          <textarea value={f.strategy} onChange={(e) => s("strategy", e.target.value)}
            style={{ ...S.inp, height: 80, resize: "vertical" }} className="inp"
            placeholder="Describe your strategy for this trade..." />
        </FG>

        <FG l="Notes">
          <textarea value={f.notes} onChange={(e) => s("notes", e.target.value)}
            style={{ ...S.inp, height: 80, resize: "vertical" }} className="inp"
            placeholder="What was your thesis? How did you manage the trade?" />
        </FG>

        <FG l="Screenshots">
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 4 }}>
            {(f.images || []).map((img, i) => (
              <div key={i} style={S.imgThumb}>
                <img src={img} alt="Screenshot"
                  style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 6 }} />
                <button onClick={() => removeImg(i)} style={S.imgDel} aria-label="Remove image" type="button">✕</button>
              </div>
            ))}
            {(f.images || []).length < 5 && (
              <button onClick={() => fileRef.current?.click()} style={S.imgAdd} className="imgAdd" type="button">
                <span style={{ fontSize: 22, lineHeight: 1 }}>+</span>
                <span style={{ fontSize: 10, marginTop: 2 }}>Add image</span>
              </button>
            )}
          </div>
          <input ref={fileRef} type="file" accept="image/*" multiple
            onChange={handleImages} style={{ display: "none" }} />
          <div style={{ fontSize: 11, color: C.textMuted, marginTop: 8 }}>Up to 5 images. Charts, setups, results.</div>
        </FG>
      </div>

      {pnl !== null && !isNaN(pnl) && (
        <div style={S.pnlBox}>
          <span style={{ fontSize: 11, color: C.textMuted, fontWeight: 600, letterSpacing: 1, textTransform: "uppercase" }}>Estimated P&L</span>
          <span style={{ fontSize: 26, fontWeight: 700, color: pnl >= 0 ? C.green : C.red, fontVariantNumeric: "tabular-nums", letterSpacing: -0.6 }}>
            {fmtMoney(pnl)}
          </span>
        </div>
      )}

      {err && (
        <div style={{
          color: C.red, fontSize: 13, marginTop: 14,
          padding: "10px 14px", background: C.redSoft, borderRadius: 8,
          border: `1px solid ${C.redBorder}`,
        }}>{err}</div>
      )}

      <div style={{ display: "flex", gap: 10, marginTop: 26, justifyContent: "flex-end" }}>
        <button onClick={onCancel} style={S.ghostBtn} className="ghostBtn" type="button" disabled={submitting}>Cancel</button>
        <button onClick={submit} style={S.primaryBtn} className="primaryBtn" type="button" disabled={submitting}>
          {submitting ? "Saving…" : trade ? "Update" : "Save Trade"}
        </button>
      </div>
    </div>
  );
}

interface FGProps { l: string; children: ReactNode }
function FG({ l, children }: FGProps) {
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <label style={S.fLabel}>{l}</label>
      {children}
    </div>
  );
}

/* ─── DETAIL ─── */
interface DetailProps {
  trade: SavedTrade | null;
  onEdit: (t: SavedTrade) => void;
  onDelete: (id: string) => void;
  onBack: () => void;
}
function Detail({ trade, onEdit, onDelete, onBack }: DetailProps) {
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);

  if (!trade) return <div style={S.empty}><p style={S.emptyText}>Trade not found.</p></div>;

  const p = calcPnL(trade);
  const c = CONTRACTS.find((x) => x.sym === trade.contract);

  return (
    <div style={{ maxWidth: 720 }}>
      <button onClick={onBack} style={S.backLink} className="backLink" type="button">← Back to journal</button>

      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 24, flexWrap: "wrap" }}>
        <span style={{ ...S.badge, fontSize: 14, padding: "6px 14px" }}>{trade.contract}</span>
        <span style={{
          ...S.pill, fontSize: 13, padding: "4px 12px",
          background: trade.side === "Long" ? C.greenSoft : C.redSoft,
          color: trade.side === "Long" ? C.green : C.red,
          border: `1px solid ${trade.side === "Long" ? C.greenBorder : C.redBorder}`,
        }}>{trade.side === "Long" ? "↑" : "↓"} {trade.side}</span>
        <span style={{ color: C.textMuted, fontSize: 13 }}>×{trade.qty}</span>
        <span style={{
          ...S.pill, fontSize: 12, padding: "4px 12px",
          background: trade.followedRules ? C.greenSoft : C.redSoft,
          color: trade.followedRules ? C.green : C.red,
          border: `1px solid ${trade.followedRules ? C.greenBorder : C.redBorder}`,
        }}>
          {trade.followedRules ? "✓ Rules followed" : "✗ Broke rules"}
        </span>
        <span style={{
          marginLeft: "auto", fontSize: 28, fontWeight: 700,
          color: p >= 0 ? C.green : C.red,
          fontVariantNumeric: "tabular-nums", letterSpacing: -0.6,
        }}>{fmtMoney(p)}</span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
        <DF l="Date" v={fmtDate(trade.date)} />
        <DF l="Entry" v={String(trade.entryPrice)} />
        <DF l="Exit" v={String(trade.exitPrice)} />
        <DF l="Entry Time" v={trade.entryTime || "—"} />
        <DF l="Exit Time" v={trade.exitTime || "—"} />
        <DF l="Commission" v={trade.commission ? "$" + trade.commission.toFixed(2) : "—"} />
        <DF l="Session" v={trade.session || "—"} />
        <DF l="Setup" v={trade.setup || "—"} />
        <DF l="R:R" v={trade.rr || "—"} />
        <DF l="HTF Bias" v={trade.htfBias || "—"} />
        <DF l="Outcome" v={trade.outcome || "—"} />
        <DF l="Rating" v={trade.rating ? "★".repeat(trade.rating) + "☆".repeat(5 - trade.rating) : "—"} />
        {c && <DF l="Tick Value" v={"$" + c.tick} />}
      </div>

      {(trade.tags || []).length > 0 && (
        <div style={{ ...S.sec, marginTop: 16 }}>
          <h3 style={S.secT}>Tags</h3>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
            {trade.tags.map((tag) => (<span key={tag} style={S.tag}>{tag}</span>))}
          </div>
        </div>
      )}

      {!trade.followedRules && trade.mistakes && (
        <div style={{ ...S.sec, marginTop: 16, borderColor: C.redBorder, background: `linear-gradient(135deg, ${C.redSoft} 0%, ${C.bg1} 100%)` }}>
          <h3 style={{ ...S.secT, color: C.red }}>⚠ Mistakes / Rules Broken</h3>
          <p style={{ color: C.textSoft, lineHeight: 1.7, whiteSpace: "pre-wrap", marginTop: 8 }}>{trade.mistakes}</p>
        </div>
      )}

      {trade.strategy && (
        <div style={{ ...S.sec, marginTop: 16 }}>
          <h3 style={S.secT}>Strategy</h3>
          <p style={{ color: C.textSoft, lineHeight: 1.7, whiteSpace: "pre-wrap", marginTop: 8 }}>{trade.strategy}</p>
        </div>
      )}

      {trade.notes && (
        <div style={{ ...S.sec, marginTop: 14 }}>
          <h3 style={S.secT}>Notes</h3>
          <p style={{ color: C.textSoft, lineHeight: 1.7, whiteSpace: "pre-wrap", marginTop: 8 }}>{trade.notes}</p>
        </div>
      )}

      {(trade.images || []).length > 0 && (
        <div style={{ ...S.sec, marginTop: 14 }}>
          <h3 style={S.secT}>Screenshots</h3>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
            {trade.images.map((img, i) => (
              <div key={i} style={{ ...S.imgThumb, width: 150, height: 110, cursor: "pointer" }}
                onClick={() => setLightbox(img)} className="imgThumbHover">
                <img src={img} alt={`Screenshot ${i + 1}`}
                  style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 6 }} />
              </div>
            ))}
          </div>
        </div>
      )}

      {lightbox && (
        <div style={S.lightbox} onClick={() => setLightbox(null)}>
          <img src={lightbox} alt="Expanded screenshot"
            style={{ maxWidth: "90%", maxHeight: "90%", borderRadius: 10, boxShadow: "0 20px 60px rgba(0,0,0,0.6)" }} />
          <button onClick={() => setLightbox(null)} style={S.lbClose} aria-label="Close lightbox" type="button">✕</button>
        </div>
      )}

      <div style={{ display: "flex", gap: 10, marginTop: 26, alignItems: "center", flexWrap: "wrap" }}>
        <button onClick={() => onEdit(trade)} style={S.primaryBtn} className="primaryBtn" type="button">Edit</button>
        {!confirmDel ? (
          <button onClick={() => setConfirmDel(true)}
            style={{ ...S.ghostBtn, color: C.red, borderColor: C.redBorder }}
            className="ghostBtn" type="button">
            Delete
          </button>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 13, color: C.red }}>Delete this trade?</span>
            <button onClick={() => onDelete(trade.id)} type="button"
              style={{
                background: C.redSoft, color: C.red,
                border: `1px solid ${C.redBorder}`,
                padding: "8px 14px", borderRadius: 6, fontSize: 13, cursor: "pointer",
                fontFamily: "'DM Sans',sans-serif", fontWeight: 600,
              }}>
              Yes, delete
            </button>
            <button onClick={() => setConfirmDel(false)} type="button"
              style={{ ...S.ghostBtn, padding: "7px 14px", fontSize: 13 }} className="ghostBtn">Cancel</button>
          </div>
        )}
      </div>
    </div>
  );
}

interface DFProps { l: string; v: string }
function DF({ l, v }: DFProps) {
  return (
    <div style={S.dField}>
      <div style={{ fontSize: 10, color: C.textMuted, marginBottom: 4, textTransform: "uppercase", letterSpacing: 0.6, fontWeight: 600 }}>{l}</div>
      <div style={{ fontSize: 14, color: C.text, fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{v}</div>
    </div>
  );
}

/* ─── CSS + STYLES ─── */
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,300;0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
body{background:${C.bg0};color:${C.text}}

::selection{background:rgba(110,231,183,0.25);color:${C.text}}
::-webkit-scrollbar{width:6px;height:6px}
::-webkit-scrollbar-track{background:transparent}
::-webkit-scrollbar-thumb{background:${C.border};border-radius:10px}
::-webkit-scrollbar-thumb:hover{background:${C.borderHover}}

input[type="date"]::-webkit-calendar-picker-indicator,
input[type="time"]::-webkit-calendar-picker-indicator{filter:invert(0.7);cursor:pointer}
option{background:${C.bg2};color:${C.text}}

button:disabled{opacity:0.45;cursor:not-allowed}

.trow{transition:background .12s ease, transform .12s ease}
.trow:hover{background:${C.bg2} !important}

.sideBtn{transition:all .15s ease}
.sideBtn:hover{background:${C.bg2};color:${C.text}}

.primaryBtn{transition:all .15s ease;box-shadow:0 4px 14px rgba(110,231,183,0.18)}
.primaryBtn:hover:not(:disabled){background:#fff;transform:translateY(-1px);box-shadow:0 6px 18px rgba(110,231,183,0.28)}
.primaryBtn:active:not(:disabled){transform:translateY(0)}

.ghostBtn{transition:all .15s ease}
.ghostBtn:hover:not(:disabled){border-color:${C.borderHover};color:${C.text};background:${C.bg2}}

.iconBtn{transition:all .15s ease}
.iconBtn:hover{background:${C.bg2};border-color:${C.borderHover};color:${C.text}}

.inp{transition:border-color .15s ease, box-shadow .15s ease}
.inp:focus{border-color:${C.accent} !important;box-shadow:0 0 0 3px rgba(110,231,183,0.12)}

.sideT{transition:all .15s ease}
.sideT:hover{border-color:${C.borderHover};color:${C.text}}

.rBtn{transition:all .12s ease}
.rBtn:hover{border-color:${C.borderHover};color:${C.text}}

.calCell{transition:transform .12s ease, box-shadow .12s ease}
.calCell:hover{transform:translateY(-1px)}

.imgAdd{transition:all .15s ease}
.imgAdd:hover{border-color:${C.accent};color:${C.accent}}

.imgThumbHover{transition:transform .15s ease}
.imgThumbHover:hover{transform:scale(1.03)}

.backLink{transition:color .15s ease}
.backLink:hover{color:${C.accent}}

a{color:inherit;text-decoration:none}
a:hover{color:${C.accent}}

/* Mobile bottom nav — hidden on desktop */
.mobileBottomNav{display:none}

.mobileNavBtn{transition:all .15s ease}
.mobileNavBtn:hover{color:${C.text}}

@media (max-width: 768px){
  .sidebar{display:none !important}
  .mobileBottomNav{
    display:flex !important;
    position:fixed;bottom:0;left:0;right:0;
    background:${C.bg1};
    border-top:1px solid ${C.borderSoft};
    z-index:200;
    padding-bottom:env(safe-area-inset-bottom, 0);
  }
  .main-content{padding:20px 16px 90px !important}
}
`;

const S: Record<string, CSSProperties> = {
  root: {
    fontFamily: "'DM Sans',sans-serif",
    display: "flex",
    minHeight: "100vh",
    background: C.bg0,
    color: C.text,
    fontSize: 14,
  },

  sidebar: {
    width: 240,
    background: C.bg1,
    borderRight: `1px solid ${C.borderSoft}`,
    padding: "22px 14px 14px",
    display: "flex",
    flexDirection: "column",
    flexShrink: 0,
    position: "sticky" as const,
    top: 0,
    height: "100vh",
    overflowY: "auto",
  },
  sideTop: { display: "flex", alignItems: "center", gap: 11, padding: "0 8px", marginBottom: 26 },
  sideTitle: { fontSize: 14, fontWeight: 700, color: C.text, letterSpacing: -0.2, lineHeight: 1.2 },
  sideHandle: {
    fontSize: 11, color: C.textMuted, lineHeight: 1, marginTop: 2,
    display: "inline-block",
  },
  sideNav: { display: "flex", flexDirection: "column", gap: 2 },
  sideBtn: {
    display: "flex", alignItems: "center", gap: 10,
    padding: "9px 11px", background: "none", border: "none",
    borderRadius: 7, cursor: "pointer",
    fontSize: 13.5, color: C.textSoft,
    fontFamily: "'DM Sans',sans-serif", textAlign: "left",
    fontWeight: 500,
    position: "relative",
  },
  sideBtnA: {
    background: C.bg2,
    color: C.text,
    fontWeight: 600,
  },
  sideBtnDot: {
    position: "absolute",
    left: 0, top: "50%", transform: "translateY(-50%)",
    width: 3, height: 18,
    background: C.accent,
    borderRadius: "0 2px 2px 0",
  },
  sideStats: {
    marginTop: "auto",
    padding: "14px 12px",
    background: C.bg2,
    border: `1px solid ${C.borderSoft}`,
    borderRadius: 10,
  },

  main: {
    flex: 1,
    padding: "32px 36px 80px",
    maxWidth: 1200,
    overflowX: "auto",
  },
  pageFooter: {
    marginTop: 60,
    paddingTop: 20,
    borderTop: `1px solid ${C.borderSoft}`,
    display: "flex",
    justifyContent: "center",
  },
  footerLink: {
    display: "flex", alignItems: "center", gap: 6,
    fontSize: 11, color: C.textMuted, fontWeight: 500,
    padding: "8px 14px",
    borderRadius: 6,
    transition: "color .15s ease",
  },

  // Mobile bottom nav
  mobileBottomNav: {
    display: "none",
  },
  mobileNavBtn: {
    flex: 1,
    display: "flex", flexDirection: "column",
    alignItems: "center", justifyContent: "center",
    padding: "10px 4px",
    background: "none", border: "none",
    cursor: "pointer",
    color: C.textMuted,
    fontFamily: "'DM Sans',sans-serif",
    minHeight: 56,
  },
  mobileNavBtnA: {
    color: C.accent,
  },

  pgHead: {
    display: "flex", justifyContent: "space-between", alignItems: "flex-start",
    marginBottom: 26, flexWrap: "wrap", gap: 14,
  },
  pgTitle: { fontSize: 28, fontWeight: 700, color: C.text, letterSpacing: -0.8, lineHeight: 1.1 },
  pgSub: { fontSize: 13, color: C.textMuted, marginTop: 5, lineHeight: 1.5 },

  filterBar: { display: "flex", gap: 8, marginBottom: 18, flexWrap: "wrap", alignItems: "center" },

  tbl: {
    border: `1px solid ${C.borderSoft}`,
    borderRadius: 12,
    overflow: "hidden",
    background: C.bg1,
  },
  tH: {
    display: "flex", gap: 4, padding: "12px 16px",
    background: C.bg2,
    fontSize: 11, color: C.textMuted, fontWeight: 600,
    textTransform: "uppercase", letterSpacing: 0.7,
    borderBottom: `1px solid ${C.borderSoft}`, minWidth: 720,
  },
  tR: {
    display: "flex", gap: 4, padding: "13px 16px",
    borderBottom: `1px solid ${C.borderSoft}`, cursor: "pointer",
    alignItems: "center", minWidth: 720,
  },
  tF: {
    display: "flex", padding: "12px 16px", fontSize: 12,
    color: C.textMuted, background: C.bg2,
    borderTop: `1px solid ${C.borderSoft}`,
  },

  badge: {
    background: C.bg3, padding: "4px 11px", borderRadius: 5,
    fontSize: 12, fontWeight: 700, color: C.text,
    letterSpacing: 0.3,
  },
  pill: { padding: "3px 10px", borderRadius: 5, fontSize: 12, fontWeight: 600 },
  tag: {
    display: "inline-flex", alignItems: "center", gap: 6,
    padding: "5px 11px", background: C.bg3, borderRadius: 14,
    fontSize: 12, color: C.textSoft, fontWeight: 500,
    border: `1px solid ${C.borderSoft}`,
  },

  heroCard: {
    background: `linear-gradient(135deg, ${C.bg1} 0%, ${C.bg2} 100%)`,
    border: `1px solid ${C.borderSoft}`,
    borderRadius: 14,
    padding: "24px 28px",
    marginTop: 8,
    position: "relative",
    overflow: "hidden",
    boxShadow: "0 4px 20px rgba(0,0,0,0.2)",
  },

  sGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill,minmax(155px,1fr))",
    gap: 12, marginTop: 18, marginBottom: 18,
  },
  sCard: {
    background: C.bg1,
    border: `1px solid ${C.borderSoft}`,
    borderRadius: 10,
    padding: "14px 16px",
    transition: "border-color .15s ease",
  },
  sCardLabel: {
    fontSize: 10, color: C.textMuted,
    fontWeight: 600, letterSpacing: 0.7, textTransform: "uppercase",
  },
  sec: {
    background: C.bg1,
    border: `1px solid ${C.borderSoft}`,
    borderRadius: 12,
    padding: "18px 20px",
    marginTop: 16,
  },
  secT: {
    fontSize: 13, fontWeight: 700, color: C.text,
    marginBottom: 4, letterSpacing: -0.2,
    display: "flex", alignItems: "center", gap: 6,
  },
  bRow: {
    display: "flex", alignItems: "center", gap: 12,
    padding: "8px 0", borderBottom: `1px solid ${C.borderSoft}`, fontSize: 13,
  },

  fSec: { display: "flex", flexDirection: "column", gap: 18, marginTop: 22 },
  fRow: { display: "flex", gap: 12, flexWrap: "wrap" },
  fLabel: {
    display: "block", fontSize: 11, color: C.textMuted,
    marginBottom: 7, fontWeight: 600,
    textTransform: "uppercase", letterSpacing: 0.5,
  },
  inp: {
    width: "100%", padding: "10px 13px",
    border: `1px solid ${C.border}`, borderRadius: 8,
    fontSize: 14, fontFamily: "'DM Sans',sans-serif",
    color: C.text, background: C.bg2,
    outline: "none",
  },
  sideT: {
    flex: 1, padding: "10px",
    background: C.bg2, border: `1px solid ${C.border}`,
    borderRadius: 8, cursor: "pointer",
    fontSize: 13, fontFamily: "'DM Sans',sans-serif",
    color: C.textSoft, fontWeight: 500,
  },
  rBtn: {
    width: 34, height: 34,
    background: C.bg2, border: `1px solid ${C.border}`,
    borderRadius: 8, cursor: "pointer",
    fontSize: 13, fontFamily: "'DM Sans',sans-serif",
    color: C.textSoft, fontWeight: 600,
  },
  pnlBox: {
    display: "flex", justifyContent: "space-between", alignItems: "center",
    background: `linear-gradient(135deg, ${C.bg1} 0%, ${C.bg2} 100%)`,
    border: `1px solid ${C.borderSoft}`, borderRadius: 12,
    padding: "16px 22px", marginTop: 22,
  },

  imgThumb: {
    width: 110, height: 80, borderRadius: 7,
    overflow: "hidden", position: "relative",
    border: `1px solid ${C.borderSoft}`,
  },
  imgDel: {
    position: "absolute", top: 4, right: 4,
    width: 22, height: 22, borderRadius: "50%",
    background: "rgba(0,0,0,0.7)", color: "#fff",
    border: "none", cursor: "pointer", fontSize: 11,
    display: "flex", alignItems: "center", justifyContent: "center",
  },
  imgAdd: {
    width: 110, height: 80, borderRadius: 7,
    border: `1px dashed ${C.border}`, background: C.bg1,
    color: C.textMuted, cursor: "pointer",
    display: "flex", flexDirection: "column",
    alignItems: "center", justifyContent: "center",
    fontFamily: "'DM Sans',sans-serif",
  },

  primaryBtn: {
    background: C.text, color: C.bg0,
    border: "none", padding: "10px 22px",
    borderRadius: 8, cursor: "pointer",
    fontSize: 14, fontFamily: "'DM Sans',sans-serif",
    fontWeight: 600,
  },
  ghostBtn: {
    background: "transparent", color: C.textSoft,
    border: `1px solid ${C.border}`,
    padding: "10px 22px", borderRadius: 8, cursor: "pointer",
    fontSize: 14, fontFamily: "'DM Sans',sans-serif", fontWeight: 500,
  },
  iconBtn: {
    width: 36, height: 36,
    background: C.bg1, color: C.textSoft,
    border: `1px solid ${C.border}`,
    borderRadius: 8, cursor: "pointer",
    fontSize: 18, fontFamily: "'DM Sans',sans-serif",
    display: "flex", alignItems: "center", justifyContent: "center",
    fontWeight: 600, lineHeight: 1,
  },
  backLink: {
    background: "none", border: "none",
    color: C.textMuted, cursor: "pointer",
    fontSize: 13, fontFamily: "'DM Sans',sans-serif",
    padding: 0, marginBottom: 22, fontWeight: 500,
  },

  dField: {
    background: C.bg1, border: `1px solid ${C.borderSoft}`,
    borderRadius: 8, padding: "12px 14px",
  },

  empty: {
    display: "flex", flexDirection: "column",
    alignItems: "center", justifyContent: "center",
    padding: "70px 20px",
    background: C.bg1, border: `1px solid ${C.borderSoft}`,
    borderRadius: 14, marginTop: 16,
  },
  emptyIcon: { fontSize: 44, marginBottom: 16, opacity: 0.7 },
  emptyTitle: { fontSize: 18, fontWeight: 700, color: C.text, marginBottom: 6, letterSpacing: -0.3 },
  emptyText: { color: C.textMuted, fontSize: 13.5, textAlign: "center", maxWidth: 380, lineHeight: 1.6 },

  warning: {
    marginTop: 18, padding: "12px 16px", borderRadius: 8,
    fontSize: 12.5, color: C.textSoft, lineHeight: 1.6,
    background: C.yellowSoft,
    border: `1px solid ${C.yellowBorder}`,
  },

  calHeader: {
    fontSize: 10, fontWeight: 700, color: C.textMuted,
    textTransform: "uppercase", letterSpacing: 0.7,
    padding: "10px 4px", textAlign: "center",
  },

  lightbox: {
    position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
    background: "rgba(0,0,0,0.88)",
    display: "flex", alignItems: "center", justifyContent: "center",
    zIndex: 999, cursor: "pointer",
    backdropFilter: "blur(8px)",
  },
  lbClose: {
    position: "absolute", top: 24, right: 24,
    background: "rgba(255,255,255,0.06)",
    border: `1px solid rgba(255,255,255,0.12)`,
    color: "#fff", fontSize: 18,
    cursor: "pointer", width: 40, height: 40,
    borderRadius: "50%",
    display: "flex", alignItems: "center", justifyContent: "center",
  },
};