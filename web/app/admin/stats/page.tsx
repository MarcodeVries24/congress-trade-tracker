import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import Link from "@/components/Link";
import { adminUserId } from "@/lib/admin";
import { APP_STORE_ID } from "@/lib/appLinks";
import { loadAdminStats, storeEventLabel, type DayCount } from "@/lib/adminStats";

export const metadata: Metadata = {
  title: "Statistics | CongTrade",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const PROVIDER_LABEL: Record<string, string> = { apple: "App Store", google: "Google Play", stripe: "Website" };
const PLATFORM_LABEL: Record<string, string> = { ios: "iPhone", android: "Android" };

// The stores' own pages for CongTrade. Play Console's address needs the
// developer account's number; the app is picked from its list from there.
const CONSOLE_LINKS = [
  { label: "App Store Connect: CongTrade", href: `https://appstoreconnect.apple.com/apps/${APP_STORE_ID}` },
  { label: "App Store Connect: Analytics", href: "https://appstoreconnect.apple.com/analytics" },
  { label: "Apple Developer account", href: "https://developer.apple.com/account" },
  { label: "Play Console: apps", href: "https://play.google.com/console/u/0/developers/8472472359801338586/app-list" },
];

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Amsterdam",
  });
}

const shortDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function Tile({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{value}</p>
      {note ? <p className="mt-0.5 text-xs text-ink-muted">{note}</p> : null}
    </div>
  );
}

/**
 * One count a day, as thin bars from a shared baseline. Hovering a day shows
 * its date and count; the same numbers are in the table underneath.
 */
function DailyBars({ title, days, unit }: { title: string; days: DayCount[]; unit: string }) {
  const W = 600;
  const H = 120;
  const max = Math.max(1, ...days.map((d) => d.count));
  const slot = W / days.length;
  const bar = Math.max(2, slot - 4);
  const total = days.reduce((s, d) => s + d.count, 0);

  return (
    <section className="rounded-lg border border-line bg-panel p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <p className="text-xs text-ink-muted">
          {total} in {days.length} days · most in a day: {max === 1 && total === 0 ? 0 : max}
        </p>
      </div>
      <svg viewBox={`0 0 ${W} ${H + 18}`} className="mt-3 w-full" role="img" aria-label={`${title}: ${total} in ${days.length} days`}>
        <line x1={0} x2={W} y1={H} y2={H} stroke="rgb(var(--line-strong))" strokeWidth={1} />
        {days.map((d, i) => {
          const h = d.count ? Math.max(4, (d.count / max) * (H - 8)) : 0;
          const x = i * slot + (slot - bar) / 2;
          return (
            <g key={d.day}>
              {/* The whole column is the hover target, not just the bar. */}
              <rect x={i * slot} y={0} width={slot} height={H} fill="transparent">
                <title>{`${shortDay(d.day)}: ${d.count} ${unit}`}</title>
              </rect>
              {h ? (
                <path
                  d={`M${x},${H} V${H - h + 2} q0,-2 2,-2 h${bar - 4} q2,0 2,2 V${H} Z`}
                  fill="rgb(var(--accent))"
                  pointerEvents="none"
                />
              ) : null}
            </g>
          );
        })}
        <text x={0} y={H + 14} className="fill-ink-faint text-[11px]">
          {shortDay(days[0].day)}
        </text>
        <text x={W} y={H + 14} textAnchor="end" className="fill-ink-faint text-[11px]">
          Today
        </text>
      </svg>
      <details className="mt-2 text-xs text-ink-muted">
        <summary className="cursor-pointer select-none">As a table</summary>
        <table className="mt-2 w-full max-w-xs">
          <tbody>
            {days
              .filter((d) => d.count)
              .reverse()
              .map((d) => (
                <tr key={d.day} className="border-b border-line/60 last:border-0">
                  <td className="py-1">{shortDay(d.day)}</td>
                  <td className="py-1 text-right tabular-nums text-ink">{d.count}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

/** Everything worth watching after launch, on one page, for the admin only. */
export default async function StatsPage() {
  if (!(await adminUserId())) notFound();

  const s = await loadAdminStats();
  const a = s.accounts;
  const appInstalls = s.devices.platforms.reduce((n, p) => n + p.total, 0);

  return (
    <>
      <Header />
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <Link href="/admin" className="text-sm text-ink-muted hover:text-ink">
          ← Filings to approve
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-3xl">Statistics</h1>
        <p className="mt-1 text-sm text-ink-muted">Live, as of {when(new Date().toISOString())}. Days are UTC.</p>

        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Tile label="Accounts" value={a ? a.total : "–"} note={a ? `+${a.new7} this week` : "Clerk did not answer"} />
          <Tile label="Active accounts" value={a ? a.active7 : "–"} note={a ? `last 7 days · ${a.active30} in 30` : undefined} />
          <Tile
            label="Pro members"
            value={s.subscriptions.members}
            note={s.subscriptions.ending ? `${s.subscriptions.ending} not renewing` : "all renewing"}
          />
          <Tile
            label="App installs"
            value={appInstalls}
            note={s.devices.platforms.map((p) => `${PLATFORM_LABEL[p.platform] ?? p.platform} ${p.total}`).join(" · ") || "none yet"}
          />
          <Tile label="Active alerts" value={s.alerts.active} note={`${s.alerts.users} accounts · ${s.alerts.sent7} trades sent this week`} />
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {a ? <DailyBars title="New accounts per day" days={a.perDay} unit="accounts" /> : null}
          <DailyBars title="New app installs per day" days={s.devices.perDay} unit="installs" />
        </div>
        <p className="mt-2 text-xs text-ink-faint">
          App installs are the phones that registered for notifications, so an install that declines them is not
          counted. Downloads themselves are in the stores&apos; own consoles, below.
        </p>

        <div className="mt-8 grid gap-3 lg:grid-cols-2">
          <section className="rounded-lg border border-line bg-panel p-4">
            <h2 className="text-sm font-semibold text-ink">Pro, by plan</h2>
            {s.subscriptions.byPlan.length ? (
              <table className="mt-2 w-full text-sm">
                <tbody>
                  {s.subscriptions.byPlan.map((p) => (
                    <tr key={`${p.provider}:${p.period}`} className="border-b border-line/60 last:border-0">
                      <td className="py-1.5 text-ink">{PROVIDER_LABEL[p.provider] ?? p.provider}</td>
                      <td className="py-1.5 text-ink-muted">{p.provider === "stripe" ? "" : p.period}</td>
                      <td className="py-1.5 text-right tabular-nums text-ink">{p.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="mt-2 text-sm text-ink-muted">No one yet.</p>
            )}
            <p className="mt-2 text-xs text-ink-faint">
              {s.subscriptions.everSubscribed} accounts have ever subscribed. Test purchases count too, so expect a few of
              your own.
            </p>
          </section>

          <section className="rounded-lg border border-line bg-panel p-4">
            <h2 className="text-sm font-semibold text-ink">Store activity, last 30 days</h2>
            {s.storeEvents.last30.length ? (
              <p className="mt-2 text-sm text-ink-muted">
                {s.storeEvents.last30.map((e) => `${e.label} ${e.count}`).join(" · ")}
              </p>
            ) : (
              <p className="mt-2 text-sm text-ink-muted">Nothing from Apple or Google.</p>
            )}
            <ul className="mt-3 space-y-1 text-xs">
              {s.storeEvents.recent.map((e, i) => (
                <li key={i} className="flex justify-between gap-3 text-ink-muted">
                  <span>
                    <span className="text-ink">{PROVIDER_LABEL[e.provider] ?? e.provider}</span> ·{" "}
                    {storeEventLabel(e.provider, e.type)}
                  </span>
                  <span className="whitespace-nowrap text-ink-faint">{when(e.received_at)}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-lg border border-line bg-panel p-4">
            <h2 className="text-sm font-semibold text-ink">Data</h2>
            <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-ink-muted">Last check for filings</dt>
              <dd className="text-right text-ink">{s.data.lastCheck ? when(s.data.lastCheck) : "never"}</dd>
              <dt className="text-ink-muted">Waiting for approval</dt>
              <dd className="text-right">
                <Link href="/admin" className="font-medium text-accent hover:underline">
                  {s.data.awaitingApproval}
                </Link>
              </dd>
              <dt className="text-ink-muted">Filings published this week</dt>
              <dd className="text-right tabular-nums text-ink">{s.data.published7}</dd>
              <dt className="text-ink-muted">Trades published this week</dt>
              <dd className="text-right tabular-nums text-ink">{s.data.trades7}</dd>
              {s.feedbackNew !== null ? (
                <>
                  <dt className="text-ink-muted">New feedback</dt>
                  <dd className="text-right">
                    <Link href="/admin/feedback" className="font-medium text-accent hover:underline">
                      {s.feedbackNew}
                    </Link>
                  </dd>
                </>
              ) : null}
            </dl>
          </section>

          <section className="rounded-lg border border-line bg-panel p-4">
            <h2 className="text-sm font-semibold text-ink">Downloads</h2>
            <p className="mt-2 text-sm text-ink-muted">
              Only the stores count these, a day or two behind.
            </p>
            <ul className="mt-2 space-y-1 text-sm">
              {CONSOLE_LINKS.map((l) => (
                <li key={l.href}>
                  <a
                    href={l.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-accent hover:underline"
                  >
                    {l.label} ↗
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}
