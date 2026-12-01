import { clerkClient } from "@clerk/nextjs/server";
import { periodForStoreProduct } from "@congtrade/shared/storeProducts";
import { grantsAccess, type SubscriptionRow } from "@congtrade/shared/subscriptionAccess";
import { sql } from "./db";
import { countFeedbackByStatus } from "./feedback";

/**
 * The numbers behind /admin/stats, read in one go when the admin opens it.
 *
 * Accounts come from Clerk, the only place that knows them; everything else
 * from the database. Store downloads are not here: neither store offers them
 * through a simple API, so the page links to their consoles instead. An app
 * install that allows notifications does register here (push_devices), which
 * is the nearest the site can see.
 *
 * Each part fails on its own: a Clerk outage blanks the account tiles and
 * leaves the rest of the page standing.
 */

const DAY = 86_400_000;
/** Days in the daily charts. */
export const CHART_DAYS = 30;

export type DayCount = { day: string; count: number };

export type AccountStats = {
  total: number;
  active7: number;
  active30: number;
  new7: number;
  new30: number;
  perDay: DayCount[];
};

export type SubscriptionStats = {
  /** People with Pro from any provider, counted once each. */
  members: number;
  /** Rows that grant access, by who bills and how often. */
  byPlan: { provider: SubscriptionRow["provider"]; period: string; count: number }[];
  /** Granting access now but set not to renew. */
  ending: number;
  /** Ever subscribed, whether or not they still are. */
  everSubscribed: number;
};

export type DeviceStats = {
  platforms: { platform: string; total: number; seen7: number; seen30: number }[];
  perDay: DayCount[];
};

export type StoreEvent = { provider: string; type: string; received_at: string };

export type AdminStats = {
  accounts: AccountStats | null;
  subscriptions: SubscriptionStats;
  devices: DeviceStats;
  alerts: { active: number; users: number; sent7: number };
  storeEvents: { recent: StoreEvent[]; last30: { label: string; count: number }[] };
  data: { lastCheck: string | null; awaitingApproval: number; published7: number; trades7: number };
  feedbackNew: number | null;
};

/** The last `CHART_DAYS` calendar days (UTC), oldest first, each with a count. */
function fillDays(counts: Map<string, number>): DayCount[] {
  const today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  return Array.from({ length: CHART_DAYS }, (_, i) => {
    const day = new Date(today - (CHART_DAYS - 1 - i) * DAY).toISOString().slice(0, 10);
    return { day, count: counts.get(day) ?? 0 };
  });
}

async function accountStats(): Promise<AccountStats | null> {
  try {
    const users = (await clerkClient()).users;
    const now = Date.now();
    const since30 = now - CHART_DAYS * DAY;
    const [total, active7, active30] = await Promise.all([
      users.getCount(),
      users.getUserList({ last_active_at_since: now - 7 * DAY, limit: 1 }).then((r) => r.totalCount),
      users.getUserList({ last_active_at_since: since30, limit: 1 }).then((r) => r.totalCount),
    ]);

    // Newest first, a page at a time, until the accounts are older than the
    // chart. Capped so a sudden flood of sign-ups cannot stall the page.
    const created: number[] = [];
    for (let offset = 0; offset < 2_000; offset += 200) {
      const page = await users.getUserList({ orderBy: "-created_at", limit: 200, offset });
      for (const u of page.data) if (u.createdAt >= since30) created.push(u.createdAt);
      const last = page.data.at(-1);
      if (page.data.length < 200 || !last || last.createdAt < since30) break;
    }

    const perDay = new Map<string, number>();
    for (const t of created) {
      const day = new Date(t).toISOString().slice(0, 10);
      perDay.set(day, (perDay.get(day) ?? 0) + 1);
    }
    return {
      total,
      active7,
      active30,
      new7: created.filter((t) => t >= now - 7 * DAY).length,
      new30: created.length,
      perDay: fillDays(perDay),
    };
  } catch (err) {
    console.error("admin stats: accounts", err);
    return null;
  }
}

const PERIOD_LABEL: Record<string, string> = { weekly: "Weekly", monthly: "Monthly", annual: "Yearly" };

function subscriptionStats(rows: SubscriptionRow[]): SubscriptionStats {
  const granting = rows.filter(grantsAccess);
  const byPlan = new Map<string, { provider: SubscriptionRow["provider"]; period: string; count: number }>();
  for (const r of granting) {
    const period =
      r.provider === "stripe"
        ? "Website"
        : (PERIOD_LABEL[periodForStoreProduct(r.product_id ?? "") ?? ""] ?? r.product_id ?? "Unknown");
    const key = `${r.provider}:${period}`;
    const entry = byPlan.get(key) ?? { provider: r.provider, period, count: 0 };
    entry.count++;
    byPlan.set(key, entry);
  }
  return {
    members: new Set(granting.map((r) => r.clerk_user_id)).size,
    byPlan: [...byPlan.values()].sort((a, b) => b.count - a.count),
    ending: granting.filter((r) => r.cancel_at_period_end || r.status === "canceled").length,
    everSubscribed: new Set(rows.map((r) => r.clerk_user_id)).size,
  };
}

/**
 * Store notifications in words. Apple names its own; Google sends a number
 * (Play's SubscriptionNotification types).
 */
const GOOGLE_TYPES: Record<string, string> = {
  "1": "Recovered",
  "2": "Renewed",
  "3": "Cancelled",
  "4": "Purchased",
  "5": "On hold",
  "6": "Grace period",
  "7": "Restarted",
  "9": "Deferred",
  "10": "Paused",
  "12": "Revoked",
  "13": "Expired",
  "20": "Pending purchase cancelled",
};
const APPLE_TYPES: Record<string, string> = {
  SUBSCRIBED: "Purchased",
  DID_RENEW: "Renewed",
  DID_CHANGE_RENEWAL_STATUS: "Renewal switched on/off",
  DID_CHANGE_RENEWAL_PREF: "Plan changed",
  EXPIRED: "Expired",
  DID_FAIL_TO_RENEW: "Renewal failed",
  GRACE_PERIOD_EXPIRED: "Grace period ended",
  REFUND: "Refunded",
  REVOKE: "Revoked",
};
export function storeEventLabel(provider: string, type: string): string {
  const table = provider === "google" ? GOOGLE_TYPES : provider === "apple" ? APPLE_TYPES : {};
  return table[type] ?? type;
}

export async function loadAdminStats(): Promise<AdminStats> {
  const [accounts, subs, devices, devicesPerDay, alerts, sent7, recentEvents, events30, data, feedbackNew] =
    await Promise.all([
      accountStats(),
      sql.query(
        `SELECT clerk_user_id, provider, provider_account_id, provider_subscription_id, status, product_id,
                current_period_end, cancel_at_period_end
         FROM subscriptions`,
      ) as unknown as Promise<SubscriptionRow[]>,
      sql.query(
        `SELECT platform, COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE last_seen_at > NOW() - INTERVAL '7 days')::int AS seen7,
                COUNT(*) FILTER (WHERE last_seen_at > NOW() - INTERVAL '30 days')::int AS seen30
         FROM push_devices GROUP BY platform ORDER BY platform DESC`,
      ) as unknown as Promise<DeviceStats["platforms"]>,
      sql.query(
        `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
         FROM push_devices WHERE created_at > NOW() - INTERVAL '${CHART_DAYS} days' GROUP BY 1`,
      ) as unknown as Promise<DayCount[]>,
      sql.query(
        `SELECT COUNT(*) FILTER (WHERE active)::int AS active,
                COUNT(DISTINCT user_id) FILTER (WHERE active)::int AS users
         FROM alerts`,
      ) as unknown as Promise<{ active: number; users: number }[]>,
      sql.query(
        `SELECT COUNT(*)::int AS count FROM alert_matches WHERE sent_at > NOW() - INTERVAL '7 days'`,
      ) as unknown as Promise<{ count: number }[]>,
      sql.query(
        `SELECT provider, type, received_at FROM store_events ORDER BY received_at DESC LIMIT 8`,
      ) as unknown as Promise<StoreEvent[]>,
      sql.query(
        `SELECT provider, type, COUNT(*)::int AS count FROM store_events
         WHERE received_at > NOW() - INTERVAL '30 days' GROUP BY 1, 2`,
      ) as unknown as Promise<{ provider: string; type: string; count: number }[]>,
      sql.query(
        `SELECT (SELECT checked_at FROM ingest_runs LIMIT 1) AS last_check,
                (SELECT COUNT(*)::int FROM filings
                  WHERE parse_status IN ('ok', 'manual') AND approved_at IS NULL) AS awaiting,
                (SELECT COUNT(*)::int FROM filings
                  WHERE approved_at > NOW() - INTERVAL '7 days') AS published7,
                (SELECT COUNT(*)::int FROM transactions t JOIN filings f ON f.doc_id = t.doc_id
                  WHERE f.approved_at > NOW() - INTERVAL '7 days') AS trades7`,
      ) as unknown as Promise<{ last_check: string | null; awaiting: number; published7: number; trades7: number }[]>,
      countFeedbackByStatus()
        .then((c) => c.new)
        .catch(() => null),
    ]);

  // Apple and Google name the same moments differently; counted under one word.
  const byLabel = new Map<string, number>();
  for (const e of events30) {
    const label = storeEventLabel(e.provider, e.type);
    byLabel.set(label, (byLabel.get(label) ?? 0) + e.count);
  }

  return {
    accounts,
    subscriptions: subscriptionStats(subs),
    devices: { platforms: devices, perDay: fillDays(new Map(devicesPerDay.map((d) => [d.day, d.count]))) },
    alerts: { ...alerts[0], sent7: sent7[0].count },
    storeEvents: {
      recent: recentEvents,
      last30: [...byLabel].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
    },
    data: {
      lastCheck: data[0].last_check,
      awaitingApproval: data[0].awaiting,
      published7: data[0].published7,
      trades7: data[0].trades7,
    },
    feedbackNew,
  };
}
