import SendTestEmail from "@/components/SendTestEmail";
import { useMemo, useState } from "react";
import Link from "next/link";
import Head from "next/head";
import useSWR from "swr";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock3,
  Eye,
  Film,
  Info,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Tv,
  Users,
} from "lucide-react";
import {
  defaultAudiencePolicy,
  inactivityWindows,
  type AudienceAnalytics,
  type AudienceTitleResult,
} from "@/lib/audienceAnalytics";

const count = (value: number) =>
  new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(value);
const hours = (value: number) =>
  value > 0 && value < 0.01
    ? "<0.01"
    : new Intl.NumberFormat("en", {
        maximumFractionDigits: value < 1 ? 2 : 1,
      }).format(value);
const percent = (value: number) => `${Math.round(value)}%`;
const editUrl = (title: AudienceTitleResult) =>
  title.type === "movie"
    ? `/admin/movies/${title.id}`
    : `/admin/manage-series/${title.id}`;
const fetcher = async (url: string): Promise<AudienceAnalytics> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Could not load analytics");
  return response.json();
};

export default function AudienceDashboard({
  analyticsOnly = false,
}: {
  analyticsOnly?: boolean;
}) {
  const [policy, setPolicy] = useState(defaultAudiencePolicy);
  const [type, setType] = useState<"all" | "movie" | "series">("all");
  const [ranking, setRanking] = useState<"views" | "watchHours" | "dropped">(
    "watchHours",
  );
  const [chartMetric, setChartMetric] = useState<"views" | "watchHours">(
    "watchHours",
  );
  const [search, setSearch] = useState("");
  const [showPolicy, setShowPolicy] = useState(false);
  const [page, setPage] = useState(0);
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    `/api/admin/analytics?movieDays=${policy.movieDays}&seriesDays=${policy.seriesDays}`,
    fetcher,
    {
      refreshInterval: 30000,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      refreshWhenHidden: false,
      refreshWhenOffline: false,
    },
  );
  const summary = data?.summary;
  const titles = useMemo(
    () =>
      (data?.titles || []).filter(
        (title) =>
          (type === "all" || title.type === type) &&
          title.title.toLowerCase().includes(search.toLowerCase()),
      ),
    [data, type, search],
  );
  const rows = useMemo(
    () =>
      [...titles].sort(
        (a, b) => b[ranking] - a[ranking] || a.title.localeCompare(b.title),
      ),
    [titles, ranking],
  );
  const topDropped = [...titles]
    .sort(
      (a, b) =>
        b.droppedRate - a.droppedRate ||
        b.dropped - a.dropped ||
        a.title.localeCompare(b.title),
    )
    .slice(0, 4);
  const visibleRows = rows.slice(page * 8, page * 8 + 8);
  const value = (display: string | undefined) => (data ? display || "0" : "—");
  const openPolicy = () => {
    setShowPolicy(true);
    requestAnimationFrame(() =>
      document
        .getElementById("audience-policy")
        ?.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "auto"
            : "smooth",
          block: "center",
        }),
    );
  };

  return (
    <main className="admin-page studio-dashboard">
      <Head>
        <title>{analyticsOnly ? "Audience" : "Dashboard"} · Flixo Studio</title>
      </Head>
      <div className="studio-heading-row">
        <div>
          <p className="studio-eyebrow">YOUR CREATIVE CONTROL ROOM</p>
          <h1>
            {analyticsOnly ? "Audience insights" : "Dashboard"}
            <span className="studio-heading-dot">.</span>
          </h1>
        </div>
        <div className="studio-heading-actions">
          {!analyticsOnly && <SendTestEmail />}
          <label className="studio-search">
            <Search size={18} />
            <input
              aria-label="Search titles"
              placeholder="Find a film or series…"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
            />
            {search && (
              <button aria-label="Clear search" onClick={() => setSearch("")}>
                ×
              </button>
            )}
          </label>
          <button className="studio-dark-button" onClick={openPolicy}>
            <SlidersHorizontal size={16} />
            Filters
          </button>
          <button
            className="studio-icon-button"
            aria-label="Refresh analytics"
            title="Refresh analytics"
            disabled={isValidating}
            onClick={() => void mutate()}
          >
            <RefreshCw
              size={17}
              className={isValidating ? "animate-spin" : ""}
            />
          </button>
        </div>
      </div>
      {error && (
        <div role="alert" className="studio-error">
          <span>
            Could not refresh audience data.{" "}
            {data ? "Showing the last available results." : "Please try again."}
          </span>
          <button onClick={() => void mutate()}>Retry</button>
        </div>
      )}
      <div className="studio-bento">
        <section
          className="studio-card studio-library"
          aria-labelledby="releases-heading"
        >
          <div className="studio-card-heading">
            <div>
              <h2 id="releases-heading">Your releases</h2>
              <p>Great stories start here.</p>
            </div>
            <Link
              href="/admin/add-movies"
              className="studio-icon-button"
              aria-label="Create a movie"
            >
              <ArrowUpRight size={19} />
            </Link>
          </div>
          <div className="studio-kind-tabs" aria-label="Content type">
            {(["all", "movie", "series"] as const).map((kind) => (
              <button
                key={kind}
                aria-pressed={type === kind}
                onClick={() => {
                  setType(kind);
                  setPage(0);
                }}
              >
                {kind === "all"
                  ? "All releases"
                  : kind === "movie"
                    ? "Movies"
                    : "Series"}
              </button>
            ))}
          </div>
          <div className="studio-release-list">
            {isLoading ? (
              <LoadingRows />
            ) : !titles.length ? (
              <p className="studio-empty">
                {search
                  ? "No titles match your search."
                  : "Your published releases will appear here."}
              </p>
            ) : (
              titles.slice(0, 4).map((title, index) => (
                <Link
                  className="studio-release"
                  key={`${title.type}:${title.id}`}
                  href={editUrl(title)}
                >
                  <div className="studio-release-meta">
                    <span className="studio-release-type">
                      {title.type === "movie" ? (
                        <Film size={12} />
                      ) : (
                        <Tv size={12} />
                      )}{" "}
                      {title.type === "movie"
                        ? "FEATURE FILM"
                        : `${title.episodeCount} EPISODES`}
                    </span>
                    <span className="studio-release-number">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                  </div>
                  <div className="studio-release-info">
                    <Artwork title={title} />
                    <div>
                      <h3>{title.title}</h3>
                      <p>
                        {count(title.views)} viewers <span>·</span>{" "}
                        {hours(title.watchHours)} hrs watched
                      </p>
                    </div>
                    <ArrowUpRight size={16} className="studio-release-arrow" />
                  </div>
                </Link>
              ))
            )}
          </div>
          <div className="studio-library-footer">
            <p>A home for your next big story.</p>
            <Link href="/admin/add-series" className="studio-outline-link">
              <Plus size={15} />
              Create a series
              <ArrowRight size={15} />
            </Link>
          </div>
        </section>
        <section
          className="studio-card studio-performance"
          aria-labelledby="performance-chart-heading"
        >
          <div className="studio-card-heading">
            <div>
              <h2 id="performance-chart-heading">Viewing performance</h2>
              <p>A closer look at what your audience chooses.</p>
            </div>
            <div className="studio-chart-controls">
              <span className="studio-pill">All time</span>
              <Link
                href={analyticsOnly ? "/admin" : "/admin/analytics"}
                className="studio-icon-button"
                aria-label={
                  analyticsOnly ? "Open dashboard" : "Open audience analytics"
                }
              >
                <ArrowUpRight size={19} />
              </Link>
            </div>
          </div>
          <div className="studio-chart-summary">
            <div>
              <span className="studio-large-number">
                {value(
                  chartMetric === "watchHours"
                    ? hours(
                        titles.reduce(
                          (sum, title) => sum + title.watchHours,
                          0,
                        ),
                      )
                    : count(
                        titles.reduce((sum, title) => sum + title.views, 0),
                      ),
                )}
              </span>
              <span className="studio-secondary">
                {chartMetric === "watchHours"
                  ? "hours watched"
                  : "qualified title views"}
              </span>
            </div>
            <div className="studio-chart-tabs">
              {(["watchHours", "views"] as const).map((metric) => (
                <button
                  key={metric}
                  aria-pressed={chartMetric === metric}
                  onClick={() => setChartMetric(metric)}
                >
                  {metric === "watchHours" ? (
                    <Clock3 size={13} />
                  ) : (
                    <Eye size={13} />
                  )}{" "}
                  {metric === "watchHours" ? "Hours" : "Views"}
                </button>
              ))}
            </div>
          </div>
          <PerformanceChart
            titles={titles.slice(0, 6)}
            metric={chartMetric}
            loading={isLoading}
          />
          <div className="studio-chart-note">
            <span className="studio-live-dot" />
            Actual viewing data <span>·</span>{" "}
            {titles.length > 6
              ? "First 6 matching titles"
              : "All matching titles"}
          </div>
        </section>
        <section
          className="studio-card studio-retention"
          aria-labelledby="journey-heading"
        >
          <div className="studio-card-heading">
            <div>
              <h2 id="journey-heading">Audience progress</h2>
              <p>From the opening scene to the credits.</p>
            </div>
            <Users size={19} className="studio-muted" />
          </div>
          <div className="studio-progress-item">
            <div className="studio-progress-label">
              <span>
                <Check size={15} />
                Completed / caught up
              </span>
              <span className="studio-pill">
                {count(summary?.completed || 0)} completions
              </span>
            </div>
            <p className="studio-progress-value">
              {value(
                summary
                  ? String(Math.round(summary.completionRate))
                  : undefined,
              )}
              <span>/100%</span>
            </p>
            <div className="studio-progress-track">
              <div
                className="studio-progress-complete"
                style={{ width: `${summary?.completionRate || 0}%` }}
              />
            </div>
          </div>
          <div className="studio-progress-item">
            <div className="studio-progress-label">
              <span>
                <Clock3 size={15} />
                Still in the story
              </span>
              <span className="studio-pill">Continuing</span>
            </div>
            <p className="studio-progress-value">
              {value(summary ? count(summary.active) : undefined)}
              <span> title starts</span>
            </p>
            <div className="studio-progress-track">
              <div
                className="studio-progress-active"
                style={{
                  width: `${summary?.views ? (summary.active / summary.views) * 100 : 0}%`,
                }}
              />
            </div>
          </div>
          <div className="studio-progress-footer">
            <span>
              <Users size={14} />
              {value(summary ? count(summary.viewers) : undefined)} unique
              viewers
            </span>
            <Info size={14} />
          </div>
        </section>
        <section
          className="studio-card studio-dropoff"
          aria-labelledby="dropoff-heading"
        >
          <div className="studio-card-heading">
            <div>
              <h2 id="dropoff-heading">Where viewers leave</h2>
              <p>A little attention can bring them back.</p>
            </div>
            <button
              onClick={openPolicy}
              className="studio-pill studio-policy-shortcut"
            >
              Rules <ChevronDown size={12} />
            </button>
          </div>
          <div className="studio-dropoff-list">
            {isLoading ? (
              <LoadingRows />
            ) : topDropped.length ? (
              topDropped.map((title) => (
                <Link
                  href={editUrl(title)}
                  className="studio-dropoff-row"
                  key={`${title.type}:${title.id}`}
                >
                  <Artwork title={title} small />
                  <div className="studio-dropoff-detail">
                    <h3>{title.title}</h3>
                    <div className="studio-dropoff-track">
                      <span style={{ width: `${title.droppedRate}%` }} />
                    </div>
                    <p>
                      {count(title.dropped)} dropped · {count(title.views)}{" "}
                      qualified viewers
                    </p>
                  </div>
                  <strong>{percent(title.droppedRate)}</strong>
                </Link>
              ))
            ) : (
              <p className="studio-empty">
                Retention insights will appear as your audience watches.
              </p>
            )}
          </div>
          <div className="studio-dropoff-footer">
            <ArrowDownRight size={15} />
            <strong>
              {value(summary ? count(summary.dropped) : undefined)}
            </strong>
            <span>inactive, unfinished title starts</span>
          </div>
        </section>
      </div>
      <section
        className="studio-card studio-title-table"
        aria-labelledby="titles-heading"
      >
        <div className="studio-card-heading">
          <div>
            <h2 id="titles-heading">Every story, in numbers</h2>
            <p>Views, hours, and the audience that stays.</p>
          </div>
          <label className="studio-sort">
            Sort by
            <select
              aria-label="Rank titles by"
              value={ranking}
              onChange={(event) => {
                setRanking(event.target.value as typeof ranking);
                setPage(0);
              }}
            >
              <option value="watchHours">Watch hours</option>
              <option value="views">Most viewed</option>
              <option value="dropped">Most dropped</option>
            </select>
          </label>
        </div>
        <div className="studio-table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Title</th>
                <th scope="col">Views</th>
                <th scope="col">Watch hours</th>
                <th scope="col">Completed</th>
                <th scope="col">Dropped</th>
                <th scope="col">Audience journey</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={6}>
                    <LoadingRows />
                  </td>
                </tr>
              ) : visibleRows.length ? (
                visibleRows.map((title) => (
                  <tr key={`${title.type}:${title.id}`}>
                    <td>
                      <Link
                        className="studio-table-title"
                        href={editUrl(title)}
                      >
                        <Artwork title={title} small />
                        <span>
                          <strong>{title.title}</strong>
                          <small>
                            {title.type === "movie"
                              ? "Movie"
                              : `Series · ${title.episodeCount} episodes`}
                          </small>
                        </span>
                      </Link>
                    </td>
                    <td>{count(title.views)}</td>
                    <td>{hours(title.watchHours)}</td>
                    <td>
                      {count(title.completed)}{" "}
                      <small>{percent(title.completionRate)}</small>
                    </td>
                    <td>
                      {count(title.dropped)}{" "}
                      <small>{percent(title.droppedRate)}</small>
                    </td>
                    <td>
                      <div
                        className="studio-segment-bar"
                        role="img"
                        aria-label={`${title.completed} completed, ${title.active} continuing, ${title.dropped} dropped`}
                      >
                        {title.views > 0 && (
                          <>
                            <span
                              style={{ width: `${title.completionRate}%` }}
                            />
                            <span
                              style={{
                                width: `${(title.active / title.views) * 100}%`,
                              }}
                            />
                            <span style={{ width: `${title.droppedRate}%` }} />
                          </>
                        )}
                      </div>
                      <small>
                        {title.views
                          ? `${title.active} continuing`
                          : "No qualified starts yet"}
                      </small>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6}>
                    <p className="studio-empty">
                      {search
                        ? "No matching titles."
                        : "Publish your first title to get started."}
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="studio-pagination">
          <span>
            {rows.length
              ? `${page * 8 + 1}–${Math.min(page * 8 + 8, rows.length)} of ${rows.length} titles`
              : "0 titles"}
          </span>
          <div>
            <button disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
              Previous
            </button>
            <button
              disabled={(page + 1) * 8 >= rows.length}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
              <ArrowRight size={13} />
            </button>
          </div>
        </div>
      </section>
      <section className="studio-card studio-rules" id="audience-policy">
        <button
          onClick={() => setShowPolicy((open) => !open)}
          aria-expanded={showPolicy}
          aria-controls="policy-content"
          className="studio-rules-toggle"
        >
          <span className="studio-rule-icon">
            <Info size={18} />
          </span>
          <span>
            <strong>Thoughtful rules. A clearer picture.</strong>
            <small>
              Movies: {policy.movieDays} inactive days · Series:{" "}
              {policy.seriesDays} inactive days · Automatically re-evaluated
            </small>
          </span>
          <ChevronDown size={17} className={showPolicy ? "rotate-180" : ""} />
        </button>
        {showPolicy && (
          <div id="policy-content" className="studio-rules-content">
            <div>
              <h3>Define the return window</h3>
              <div className="studio-window-controls">
                {(["movie", "series"] as const).map((kind) => (
                  <label key={kind}>
                    {kind === "movie" ? "Movies" : "Series"}
                    <select
                      aria-label={`${kind} inactivity window`}
                      value={
                        policy[kind === "movie" ? "movieDays" : "seriesDays"]
                      }
                      onChange={(event) =>
                        setPolicy((previous) => ({
                          ...previous,
                          [kind === "movie" ? "movieDays" : "seriesDays"]:
                            Number(event.target.value),
                        }))
                      }
                    >
                      {inactivityWindows.map((days) => (
                        <option key={days} value={days}>
                          {days} days
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <p>
                Report settings only; playback and saved progress stay intact.
              </p>
            </div>
            <div>
              <p>
                <strong>Meaningful viewing.</strong> At least two minutes of
                playback, or half the runtime for short films. Views count each
                viewer once per title; rewatches add hours.
              </p>
              <p>
                <strong>A return is never a drop.</strong> Resuming clears the
                inactive status. A movie completed to 95%, or a series caught up
                on all available episodes, is excluded. New episodes receive a
                publication grace period.
              </p>
              <p>
                <strong>Always re-evaluated.</strong> The inactivity clock
                starts at the last actual playback across the title. Reports
                refresh every 30 seconds. Removing a resume card preserves new
                analytics; already deleted historical records cannot be
                recovered.
              </p>
            </div>
          </div>
        )}
      </section>
      <footer className="studio-page-footer">
        <span>Made for the stories worth watching.</span>
        <span>
          {data
            ? `${data.catalogue.movies + data.catalogue.series} published titles · ${data.catalogue.drafts} drafts · Updated ${new Date(data.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
            : "Your studio is getting ready…"}
        </span>
      </footer>
    </main>
  );
}
function Artwork({
  title,
  small = false,
}: {
  title: AudienceTitleResult;
  small?: boolean;
}) {
  return (
    <span className={`studio-artwork ${small ? "studio-artwork-small" : ""}`}>
      {title.posterUrl ? (
        <img
          src={title.posterUrl}
          alt=""
          loading="lazy"
          onError={(event) => {
            event.currentTarget.style.display = "none";
          }}
        />
      ) : title.type === "movie" ? (
        <Film size={18} />
      ) : (
        <Tv size={18} />
      )}
    </span>
  );
}
function LoadingRows() {
  return (
    <div
      role="status"
      aria-label="Loading audience analytics"
      className="studio-loading"
    >
      <span className="sr-only">Loading analytics</span>
      {[1, 2, 3].map((index) => (
        <span key={index} />
      ))}
    </div>
  );
}
function PerformanceChart({
  titles,
  metric,
  loading,
}: {
  titles: AudienceTitleResult[];
  metric: "views" | "watchHours";
  loading: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  if (loading) return <LoadingRows />;
  if (!titles.length)
    return (
      <div className="studio-chart-empty">
        <Clock3 size={28} />
        <p>Your audience story starts with the first play.</p>
      </div>
    );
  const values = titles.map((title) => title[metric]);
  const maximum = Math.max(...values, metric === "views" ? 1 : 0.01);
  const points = values.map((v, index) => ({
    x: 64 + (index + 0.5) * (696 / titles.length),
    y: 174 - (v / maximum) * 133,
  }));
  const line = points
    .map((point, index) => {
      if (!index) return `M ${point.x} ${point.y}`;
      const previous = points[index - 1];
      const middle = (point.x + previous.x) / 2;
      return `C ${middle} ${previous.y}, ${middle} ${point.y}, ${point.x} ${point.y}`;
    })
    .join(" ");
  return (
    <div className="studio-chart">
      <svg
        viewBox="0 0 790 224"
        role="img"
        aria-label={`All-time ${metric === "watchHours" ? "watch hours" : "qualified views"} per title`}
      >
        <defs>
          <pattern
            id="audience-stripes"
            width="5"
            height="5"
            patternUnits="userSpaceOnUse"
          >
            <path d="M1 0V5" stroke="#c13dff" strokeWidth="1" />
          </pattern>
          <linearGradient id="audience-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#c13dff" stopOpacity=".19" />
            <stop offset="100%" stopColor="#c13dff" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((fraction) => (
          <g key={fraction}>
            <line
              x1="64"
              x2="760"
              y1={174 - fraction * 133}
              y2={174 - fraction * 133}
              stroke="#b9acb5"
              strokeOpacity=".2"
              strokeDasharray="3 6"
            />
            <text x="8" y={178 - fraction * 133} fill="#b9acb5" fontSize="11">
              {metric === "watchHours"
                ? hours(maximum * fraction)
                : count(maximum * fraction)}
            </text>
          </g>
        ))}
        {points.map((point, index) => (
          <rect
            key={titles[index].id}
            x={point.x - Math.min(42, 240 / titles.length)}
            y={point.y}
            width={Math.min(84, 480 / titles.length)}
            height={Math.max(1, 174 - point.y)}
            fill="url(#audience-stripes)"
            opacity=".37"
            rx="2"
          />
        ))}
        {points.length > 1 && (
          <>
            <path
              d={`${line} L ${points[points.length - 1].x} 178 L ${points[0].x} 178 Z`}
              fill="url(#audience-area)"
            />
            <path d={line} fill="none" stroke="#e9a8f7" strokeWidth="2" />
          </>
        )}
        {points.map((point, index) => (
          <g key={titles[index].id}>
            <circle
              cx={point.x}
              cy={point.y}
              r="5"
              fill={selected === titles[index].id ? "#ff4d8d" : "#c13dff"}
              stroke="#211924"
              strokeWidth="3"
            />
            <text
              x={point.x}
              y="207"
              textAnchor="middle"
              className="studio-chart-axis-title"
              fill="#b9acb5"
              fontSize="10"
            >
              {titles[index].title.length > 17
                ? `${titles[index].title.slice(0, 16)}…`
                : titles[index].title}
            </text>
          </g>
        ))}
      </svg>
      <div className="studio-chart-points">
        {titles.map((title) => (
          <button
            key={title.id}
            aria-pressed={selected === title.id}
            aria-label={`${title.title}: ${metric === "watchHours" ? hours(title.watchHours) + " watch hours" : count(title.views) + " views"}`}
            onClick={() => setSelected(selected === title.id ? null : title.id)}
          >
            {title.title}
            <strong>
              {metric === "watchHours"
                ? `${hours(title.watchHours)} hrs`
                : count(title.views)}
            </strong>
          </button>
        ))}
      </div>
      {selected && titles.some((title) => title.id === selected) && (
        <p className="studio-chart-selection">
          {titles.find((title) => title.id === selected)?.title} <span>·</span>{" "}
          {metric === "watchHours"
            ? `${hours(titles.find((title) => title.id === selected)?.watchHours || 0)} hours watched`
            : `${count(titles.find((title) => title.id === selected)?.views || 0)} qualified views`}
        </p>
      )}
    </div>
  );
}
