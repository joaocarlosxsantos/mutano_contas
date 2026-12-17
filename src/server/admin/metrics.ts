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

export interface AdminUserListItem {
  id: string;
  name: string;
  email: string;
  usageProfile: string;
  onboarded: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  transactionsCount: number;
  accountsCount: number;
  hasOpenFinance: boolean;
  hasTelegram: boolean;
}

export interface DailyAccessPoint {
  day: string;
  views: number;
}

export interface RouteAccessPoint {
  route: string;
  views: number;
}

export interface AdminDashboardMetrics {
  users: {
    total: number;
    today: number;
    last7d: number;
    last30d: number;
    onboardedPct: number;
    active7d: number;
    active30d: number;
    byUsageProfile: Array<{ profile: string; count: number }>;
    dailyNew30d: DailyCountPoint[];
    growthTimeline: UserGrowthPoint[];
  };
  userList: {
    items: AdminUserListItem[];
    limit: number;
    truncated: boolean;
    loadError: boolean;
  };
  access: {
    today: number;
    last7d: number;
    last30d: number;
    daily30d: DailyAccessPoint[];
    topRoutes30d: RouteAccessPoint[];
  };
  transactions: {
    total: number;
    last7d: number;
    last30d: number;
    daily30d: DailyCountPoint[];
    byOrigin: Array<{ origin: string; count: number }>;
  };
  adoption: {
    accounts: number;
    creditCards: number;
    goals: number;
    budgets: number;
    debts: number;
    bills: number;
    sharedGroups: number;
    importBatches: number;
    openFinanceActive: number;
    openFinanceError: number;
    telegramLinks: number;
    pushSubscriptions: number;
    aiCredentials: number;
  };
  health: {
    dbOk: boolean;
    latencyMs: number;
    checkedAt: string;
  };
}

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

const MAX_GROWTH_TIMELINE_DAYS = 365;
const USER_LIST_LIMIT = 500;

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

export function fillDailyViews(
  rows: Array<{ day: string; views: number }>,
  days = 30,
  now = new Date(),
): DailyAccessPoint[] {
  const map = new Map(rows.map((r) => [String(r.day).slice(0, 10), toInt(r.views)]));
  return buildLastNDaysKeys(days, now).map((day) => ({
    day,
    views: map.get(day) ?? 0,
  }));
}

async function execRows<T extends Record<string, unknown>>(statement: ReturnType<typeof sql>): Promise<T[]> {
  return (await db.execute(statement)) as unknown as T[];
}

export async function getAdminDashboardMetrics(): Promise<AdminDashboardMetrics> {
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
  const mapUserListRow = (r: RawUserListRow): AdminUserListItem => ({
    id: String(r.id),
    name: String(r.name ?? ""),
    email: String(r.email ?? ""),
    usageProfile: String(r.usage_profile ?? "hibrido"),
    onboarded: Boolean(r.onboarded),
    createdAt: toIsoString(r.created_at) ?? new Date(0).toISOString(),
    lastLoginAt: toIsoString(r.last_login_at),
    transactionsCount: toInt(r.transactions_count),
    accountsCount: toInt(r.accounts_count),
    hasOpenFinance: Boolean(r.has_open_finance),
    hasTelegram: Boolean(r.has_telegram),
  });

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
    { accessToday, access7d, access30d, accessDailyRows, topRoutesRows },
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

    // Usuários ativos: last_login_at (quando disponível) OU criação de transação no período.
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

    // Acessos diários sem PII (tratamento gracioso se tabela estiver vazia ou ausente).
    (async () => {
      try {
        const [summaryRows, dailyRows, routesRows] = await Promise.all([
          execRows<{ today: number; last_7d: number; last_30d: number }>(sql`
            SELECT
              COALESCE(SUM(views) FILTER (WHERE day = CURRENT_DATE), 0)::int AS today,
              COALESCE(SUM(views) FILTER (WHERE day >= CURRENT_DATE - INTERVAL '6 days'), 0)::int AS last_7d,
              COALESCE(SUM(views) FILTER (WHERE day >= CURRENT_DATE - INTERVAL '29 days'), 0)::int AS last_30d
            FROM site_access_daily
          `),
          execRows<{ day: string; views: number }>(sql`
            SELECT TO_CHAR(day, 'YYYY-MM-DD') AS day, COALESCE(SUM(views), 0)::int AS views
            FROM site_access_daily
            WHERE day >= CURRENT_DATE - INTERVAL '29 days'
            GROUP BY day
            ORDER BY day ASC
          `),
          execRows<{ route: string; views: number }>(sql`
            SELECT route, COALESCE(SUM(views), 0)::int AS views
            FROM site_access_daily
            WHERE day >= CURRENT_DATE - INTERVAL '29 days'
            GROUP BY route
            ORDER BY views DESC, route ASC
            LIMIT 10
          `),
        ]);
        return {
          accessToday: toInt(summaryRows[0]?.today),
          access7d: toInt(summaryRows[0]?.last_7d),
          access30d: toInt(summaryRows[0]?.last_30d),
          accessDailyRows: dailyRows,
          topRoutesRows: routesRows.map((r) => ({ route: r.route, views: toInt(r.views) })),
        };
      } catch {
        return {
          accessToday: 0,
          access7d: 0,
          access30d: 0,
          accessDailyRows: [] as Array<{ day: string; views: number }>,
          topRoutesRows: [] as Array<{ route: string; views: number }>,
        };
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
          return { userListItems: [] as AdminUserListItem[], userListLoadError: true };
        }
      }
    })(),
  ]);

  const latencyMs = Math.max(1, Date.now() - startedAt);
  const u = userSummaryRows[0];
  const totalUsers = toInt(u?.total);
  const onboarded = toInt(u?.onboarded);
  const tx = txSummaryRows[0];
  const ad = adoptionRows[0];

  return {
    users: {
      total: totalUsers,
      today: toInt(u?.today),
      last7d: toInt(u?.last_7d),
      last30d: toInt(u?.last_30d),
      onboardedPct: totalUsers > 0 ? Math.round((onboarded / totalUsers) * 100) : 0,
      active7d,
      active30d,
      byUsageProfile: usageProfileRows.map((r) => ({
        profile: r.profile,
        count: toInt(r.count),
      })),
      dailyNew30d: fillDailyCounts(dailyNewUsersRows, 30),
      growthTimeline: buildCumulativeUserGrowth(growthRows),
    },
    userList: {
      items: userListItems,
      limit: USER_LIST_LIMIT,
      truncated: totalUsers > userListItems.length,
      loadError: userListLoadError,
    },
    access: {
      today: accessToday,
      last7d: access7d,
      last30d: access30d,
      daily30d: fillDailyViews(accessDailyRows, 30),
      topRoutes30d: topRoutesRows,
    },
    transactions: {
      total: toInt(tx?.total),
      last7d: toInt(tx?.last_7d),
      last30d: toInt(tx?.last_30d),
      daily30d: fillDailyCounts(dailyTxRows, 30),
      byOrigin: txOriginRows.map((r) => ({
        origin: r.origin,
        count: toInt(r.count),
      })),
    },
    adoption: {
      accounts: toInt(ad?.accounts),
      creditCards: toInt(ad?.credit_cards),
      goals: toInt(ad?.goals),
      budgets: toInt(ad?.budgets),
      debts: toInt(ad?.debts),
      bills: toInt(ad?.bills),
      sharedGroups: toInt(ad?.shared_groups),
      importBatches: toInt(ad?.import_batches),
      openFinanceActive: toInt(ad?.open_finance_active),
      openFinanceError: toInt(ad?.open_finance_error),
      telegramLinks: toInt(ad?.telegram_links),
      pushSubscriptions: toInt(ad?.push_subscriptions),
      aiCredentials: toInt(ad?.ai_credentials),
    },
    health: {
      dbOk,
      latencyMs,
      checkedAt: new Date().toISOString(),
    },
  };
}
