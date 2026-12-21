import { sql } from "drizzle-orm";
import { db } from "@/db";

export interface DailyCountPoint {
  day: string;
  count: number;
}

export interface UserGrowthPoint {
  day: string;
  newUsers: number;
  totalUsers: number;
}

export interface PulseKpi {
  key: string;
  label: string;
  value: number;
  format?: "number" | "percent" | "ms" | "bytes";
  hint?: string;
}

export interface PulseSegment {
  key: string;
  label: string;
  count: number;
}

export interface PulseUserBadge {
  label: string;
  tone?: "info" | "accent" | "warn" | "ok" | "neutral";
}

export interface PulseUserListItem {
  id: string;
  name: string;
  email?: string;
  segmentKey?: string;
  segmentLabel?: string;
  statusKey?: string;
  statusLabel?: string;
  activitySummary?: string;
  badges?: PulseUserBadge[];
  createdAt: string;
  lastLoginAt: string | null;
}

export interface PulseSeries {
  key: string;
  title: string;
  subtitle?: string;
  unit?: string;
  points: Array<{ day: string; value: number }>;
}

export interface PulseBreakdown {
  key: string;
  title: string;
  subtitle?: string;
  items: Array<{ label: string; count: number }>;
}

export interface PulseAdoptionItem {
  key: string;
  label: string;
  value: number;
  tone?: "default" | "ok" | "warn" | "danger";
}

export interface PulseProductSnapshotV1 {
  schemaVersion: 1;
  generatedAt: string;
  health: {
    dbOk: boolean;
    latencyMs: number;
  };
  kpis?: PulseKpi[];
  users?: {
    total: number;
    today: number;
    last7d: number;
    last30d: number;
    onboardedPct?: number;
    active7d?: number;
    active30d?: number;
    dailyNew30d: DailyCountPoint[];
    growthTimeline: UserGrowthPoint[];
    segments?: PulseSegment[];
  };
  userList?: {
    items: PulseUserListItem[];
    limit: number;
    truncated: boolean;
    loadError: boolean;
  };
  series?: PulseSeries[];
  breakdowns?: PulseBreakdown[];
  adoption?: PulseAdoptionItem[];
}

const MAX_GROWTH_TIMELINE_DAYS = 365;
const USER_LIST_LIMIT = 500;

const SEGMENT_LABELS: Record<string, string> = {
  integracao_total: "Integração total",
  hibrido: "Híbrido",
  manual: "Manual",
};

function toInt(val: unknown): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function toIsoString(val: unknown): string | null {
  if (val == null) return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  const str = String(val).trim();
  if (!str) return null;
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? str : parsed.toISOString();
}

export function mapUsageProfileLabel(profile: string): string {
  return SEGMENT_LABELS[profile] ?? (profile || "Outro");
}

export function buildCumulativeUserGrowth(
  rows: Array<{ day: string; count: number }>,
  now = new Date(),
): UserGrowthPoint[] {
  if (rows.length === 0) return [];

  const countsByDay = new Map<string, number>();
  let minDay: string | null = null;

  for (const row of rows) {
    const day = String(row.day).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    countsByDay.set(day, (countsByDay.get(day) ?? 0) + toInt(row.count));
    if (minDay === null || day < minDay) {
      minDay = day;
    }
  }

  if (minDay === null) return [];

  const [y, m, d] = minDay.split("-").map(Number);
  const startUtc = new Date(Date.UTC(y, m - 1, d));
  const endUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const effectiveEndMs = Math.max(startUtc.getTime(), endUtc.getTime());
  const totalDays = Math.floor((effectiveEndMs - startUtc.getTime()) / 86_400_000) + 1;

  let windowStartMs = startUtc.getTime();
  let baseline = 0;

  if (totalDays > MAX_GROWTH_TIMELINE_DAYS) {
    windowStartMs = effectiveEndMs - (MAX_GROWTH_TIMELINE_DAYS - 1) * 86_400_000;
    const windowStartDay = new Date(windowStartMs).toISOString().slice(0, 10);
    for (const [day, count] of countsByDay.entries()) {
      if (day < windowStartDay) {
        baseline += count;
      }
    }
  }

  const daysInWindow = Math.min(totalDays, MAX_GROWTH_TIMELINE_DAYS);
  const points: UserGrowthPoint[] = [];
  let runningTotal = baseline;

  for (let i = 0; i < daysInWindow; i++) {
    const day = new Date(windowStartMs + i * 86_400_000).toISOString().slice(0, 10);
    const newUsers = countsByDay.get(day) ?? 0;
    runningTotal += newUsers;
    points.push({
      day,
      newUsers,
      totalUsers: runningTotal,
    });
  }

  return points;
}

export function buildLastNDaysKeys(days = 30, now = new Date()): string[] {
  const keys: string[] = [];
  const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(base.getTime() - i * 86_400_000);
    keys.push(d.toISOString().slice(0, 10));
  }
  return keys;
}

export function fillDailyCounts(
  rows: Array<{ day: string; count: number }>,
  days = 30,
  now = new Date(),
): DailyCountPoint[] {
  const map = new Map(rows.map((r) => [String(r.day).slice(0, 10), toInt(r.count)]));
  return buildLastNDaysKeys(days, now).map((day) => ({
    day,
    count: map.get(day) ?? 0,
  }));
}

async function execRows<T extends Record<string, unknown>>(
  statement: ReturnType<typeof sql>,
): Promise<T[]> {
  return (await db.execute(statement)) as unknown as T[];
}

export async function getPulseProductSnapshot(): Promise<PulseProductSnapshotV1> {
  const startedAt = Date.now();
  let dbOk = true;

  type RawUserListRow = {
    id: string;
    name: string;
    email: string;
    usage_profile: string;
    onboarded: boolean;
    created_at: unknown;
    last_login_at: unknown;
    transactions_count: number;
    accounts_count: number;
    has_open_finance: boolean;
    has_telegram: boolean;
  };

  const mapUserListRow = (r: RawUserListRow): PulseUserListItem => {
    const segmentKey = String(r.usage_profile || "hibrido").slice(0, 128);
    const onboarded = Boolean(r.onboarded);
    const txCount = toInt(r.transactions_count);
    const accCount = toInt(r.accounts_count);
    const badges: PulseUserBadge[] = [];
    if (r.has_open_finance) badges.push({ label: "Pluggy", tone: "info" });
    if (r.has_telegram) badges.push({ label: "Telegram", tone: "accent" });

    const rawName = String(r.name ?? "").trim();
    const rawEmail = String(r.email ?? "").trim();

    return {
      id: String(r.id).slice(0, 128),
      name: (rawName || rawEmail || String(r.id)).slice(0, 200),
      ...(rawEmail ? { email: rawEmail.slice(0, 254) } : {}),
      segmentKey,
      segmentLabel: mapUsageProfileLabel(segmentKey).slice(0, 200),
      statusKey: onboarded ? "onboarded" : "pending",
      statusLabel: onboarded ? "Onboarded" : "Pendente",
      activitySummary: `${txCount} tx · ${accCount} contas`,
      ...(badges.length > 0 ? { badges } : {}),
      createdAt: toIsoString(r.created_at) ?? new Date(0).toISOString(),
      lastLoginAt: toIsoString(r.last_login_at),
    };
  };

  const [
    [
      userSummaryRows,
      usageProfileRows,
      dailyNewUsersRows,
      txSummaryRows,
      txOriginRows,
      dailyTxRows,
      adoptionRows,
      growthRows,
    ],
    { active7d, active30d },
    { userListItems, userListLoadError },
  ] = await Promise.all([
    Promise.all([
      execRows<{
        total: number;
        today: number;
        last_7d: number;
        last_30d: number;
        onboarded: number;
      }>(sql`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE)::int AS today,
          COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS last_7d,
          COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS last_30d,
          COUNT(*) FILTER (WHERE onboarded_at IS NOT NULL)::int AS onboarded
        FROM users
      `),
      execRows<{ profile: string; count: number }>(sql`
        SELECT usage_profile AS profile, COUNT(*)::int AS count
        FROM users
        GROUP BY usage_profile
        ORDER BY count DESC
      `),
      execRows<{ day: string; count: number }>(sql`
        SELECT TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
        FROM users
        WHERE created_at >= NOW() - INTERVAL '30 days'
        GROUP BY 1
        ORDER BY 1 ASC
      `),
      execRows<{ total: number; last_7d: number; last_30d: number }>(sql`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS last_7d,
          COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS last_30d
        FROM transactions
      `),
      execRows<{ origin: string; count: number }>(sql`
        SELECT origin::text AS origin, COUNT(*)::int AS count
        FROM transactions
        GROUP BY origin
        ORDER BY count DESC
      `),
      execRows<{ day: string; count: number }>(sql`
        SELECT TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
        FROM transactions
        WHERE created_at >= NOW() - INTERVAL '30 days'
        GROUP BY 1
        ORDER BY 1 ASC
      `),
      execRows<{
        accounts: number;
        credit_cards: number;
        goals: number;
        budgets: number;
        debts: number;
        bills: number;
        shared_groups: number;
        import_batches: number;
        open_finance_active: number;
        open_finance_error: number;
        telegram_links: number;
        push_subscriptions: number;
        ai_credentials: number;
      }>(sql`
        SELECT
          (SELECT COUNT(*)::int FROM accounts) AS accounts,
          (SELECT COUNT(*)::int FROM accounts WHERE type = 'CREDIT_CARD') AS credit_cards,
          (SELECT COUNT(*)::int FROM goals) AS goals,
          (SELECT COUNT(*)::int FROM budgets) AS budgets,
          (SELECT COUNT(*)::int FROM debts) AS debts,
          (SELECT COUNT(*)::int FROM bills) AS bills,
          (SELECT COUNT(*)::int FROM shared_groups) AS shared_groups,
          (SELECT COUNT(*)::int FROM import_batches) AS import_batches,
          (SELECT COUNT(*)::int FROM open_finance_connections WHERE status <> 'ERROR' AND last_error_code IS NULL) AS open_finance_active,
          (SELECT COUNT(*)::int FROM open_finance_connections WHERE status = 'ERROR' OR last_error_code IS NOT NULL) AS open_finance_error,
          (SELECT COUNT(*)::int FROM telegram_links) AS telegram_links,
          (SELECT COUNT(*)::int FROM push_subscriptions) AS push_subscriptions,
          (SELECT COUNT(*)::int FROM user_ai_credentials) AS ai_credentials
      `),
      execRows<{ day: string; count: number }>(sql`
        SELECT TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
        FROM users
        GROUP BY 1
        ORDER BY 1 ASC
      `),
    ]).catch((err) => {
      dbOk = false;
      throw err;
    }),

    (async () => {
      try {
        const activeRows = await execRows<{ active_7d: number; active_30d: number }>(sql`
          SELECT
            (
              SELECT COUNT(DISTINCT uid)::int FROM (
                SELECT id AS uid FROM users WHERE last_login_at >= NOW() - INTERVAL '7 days'
                UNION
                SELECT user_id AS uid FROM transactions WHERE created_at >= NOW() - INTERVAL '7 days'
              ) a7
            ) AS active_7d,
            (
              SELECT COUNT(DISTINCT uid)::int FROM (
                SELECT id AS uid FROM users WHERE last_login_at >= NOW() - INTERVAL '30 days'
                UNION
                SELECT user_id AS uid FROM transactions WHERE created_at >= NOW() - INTERVAL '30 days'
              ) a30
            ) AS active_30d
        `);
        return {
          active7d: toInt(activeRows[0]?.active_7d),
          active30d: toInt(activeRows[0]?.active_30d),
        };
      } catch {
        try {
          const fallbackRows = await execRows<{ active_7d: number; active_30d: number }>(sql`
            SELECT
              COUNT(DISTINCT user_id) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS active_7d,
              COUNT(DISTINCT user_id) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS active_30d
            FROM transactions
          `);
          return {
            active7d: toInt(fallbackRows[0]?.active_7d),
            active30d: toInt(fallbackRows[0]?.active_30d),
          };
        } catch {
          return { active7d: 0, active30d: 0 };
        }
      }
    })(),

    (async () => {
      try {
        const rows = await execRows<RawUserListRow>(sql`
          SELECT
            u.id,
            u.name,
            u.email,
            u.usage_profile,
            (u.onboarded_at IS NOT NULL) AS onboarded,
            u.created_at,
            u.last_login_at,
            (SELECT COUNT(*)::int FROM transactions t WHERE t.user_id = u.id) AS transactions_count,
            (SELECT COUNT(*)::int FROM accounts a WHERE a.user_id = u.id) AS accounts_count,
            EXISTS (SELECT 1 FROM open_finance_connections c WHERE c.user_id = u.id) AS has_open_finance,
            EXISTS (SELECT 1 FROM telegram_links tl WHERE tl.user_id = u.id) AS has_telegram
          FROM users u
          ORDER BY u.created_at DESC
          LIMIT 500
        `);
        return { userListItems: rows.map(mapUserListRow), userListLoadError: false };
      } catch {
        try {
          const fallbackRows = await execRows<RawUserListRow>(sql`
            SELECT
              u.id,
              u.name,
              u.email,
              u.usage_profile,
              (u.onboarded_at IS NOT NULL) AS onboarded,
              u.created_at,
              NULL::timestamptz AS last_login_at,
              (SELECT COUNT(*)::int FROM transactions t WHERE t.user_id = u.id) AS transactions_count,
              (SELECT COUNT(*)::int FROM accounts a WHERE a.user_id = u.id) AS accounts_count,
              EXISTS (SELECT 1 FROM open_finance_connections c WHERE c.user_id = u.id) AS has_open_finance,
              EXISTS (SELECT 1 FROM telegram_links tl WHERE tl.user_id = u.id) AS has_telegram
            FROM users u
            ORDER BY u.created_at DESC
            LIMIT 500
          `);
          return { userListItems: fallbackRows.map(mapUserListRow), userListLoadError: false };
        } catch {
          return { userListItems: [] as PulseUserListItem[], userListLoadError: true };
        }
      }
    })(),
  ]);

  const latencyMs = Math.max(1, Date.now() - startedAt);
  const u = userSummaryRows[0];
  const totalUsers = toInt(u?.total);
  const onboarded = toInt(u?.onboarded);
  const tx = txSummaryRows[0];
  const txTotal = toInt(tx?.total);
  const txLast7d = toInt(tx?.last_7d);
  const txLast30d = toInt(tx?.last_30d);
  const ad = adoptionRows[0];
  const openFinanceErrorCount = toInt(ad?.open_finance_error);

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    health: {
      dbOk,
      latencyMs,
    },
    kpis: [
      {
        key: "transactions",
        label: "Transações registradas",
        value: txTotal,
        format: "number",
        hint: `7d: ${txLast7d} · 30d: ${txLast30d}`,
      },
    ],
    users: {
      total: totalUsers,
      today: toInt(u?.today),
      last7d: toInt(u?.last_7d),
      last30d: toInt(u?.last_30d),
      onboardedPct: totalUsers > 0 ? Math.round((onboarded / totalUsers) * 100) : 0,
      active7d,
      active30d,
      dailyNew30d: fillDailyCounts(dailyNewUsersRows, 30),
      growthTimeline: buildCumulativeUserGrowth(growthRows),
      segments: usageProfileRows.map((r) => {
        const key = String(r.profile || "outro").slice(0, 128);
        return {
          key,
          label: mapUsageProfileLabel(key).slice(0, 200),
          count: toInt(r.count),
        };
      }),
    },
    userList: {
      items: userListItems,
      limit: USER_LIST_LIMIT,
      truncated: totalUsers > userListItems.length,
      loadError: userListLoadError,
    },
    series: [
      {
        key: "transactions_daily_30d",
        title: "Transações diárias (30d)",
        unit: "tx",
        points: fillDailyCounts(dailyTxRows, 30).map((d) => ({
          day: d.day,
          value: d.count,
        })),
      },
    ],
    breakdowns: [
      {
        key: "transactions_by_origin",
        title: "Origem das transações",
        items: txOriginRows.map((r) => ({
          label: String(r.origin || "DESCONHECIDA").slice(0, 200),
          count: toInt(r.count),
        })),
      },
    ],
    adoption: [
      { key: "accounts", label: "Contas", value: toInt(ad?.accounts), tone: "default" },
      { key: "creditCards", label: "Cartões de crédito", value: toInt(ad?.credit_cards), tone: "default" },
      { key: "goals", label: "Metas", value: toInt(ad?.goals), tone: "default" },
      { key: "budgets", label: "Orçamentos", value: toInt(ad?.budgets), tone: "default" },
      { key: "debts", label: "Dívidas", value: toInt(ad?.debts), tone: "default" },
      { key: "bills", label: "Contas a pagar", value: toInt(ad?.bills), tone: "default" },
      { key: "sharedGroups", label: "Grupos compartilhados", value: toInt(ad?.shared_groups), tone: "default" },
      { key: "importBatches", label: "Lotes importados", value: toInt(ad?.import_batches), tone: "default" },
      { key: "openFinanceActive", label: "Open Finance ativo", value: toInt(ad?.open_finance_active), tone: "ok" },
      {
        key: "openFinanceError",
        label: "Open Finance com erro",
        value: openFinanceErrorCount,
        tone: openFinanceErrorCount > 0 ? "danger" : "ok",
      },
      { key: "telegramLinks", label: "Vínculos Telegram", value: toInt(ad?.telegram_links), tone: "default" },
      { key: "pushSubscriptions", label: "Assinaturas Push", value: toInt(ad?.push_subscriptions), tone: "default" },
      { key: "aiCredentials", label: "Credenciais de IA", value: toInt(ad?.ai_credentials), tone: "default" },
    ],
  };
}
