export type AudiencePolicy = { movieDays: number; seriesDays: number };
export const defaultAudiencePolicy: AudiencePolicy = {
  movieDays: 7,
  seriesDays: 14,
};
export const inactivityWindows = [3, 7, 14, 30, 60, 90];
export const completionPercentage = 95;
const day = 86400000;

type DateValue = Date | string | null;
export type AudienceTitle = {
  id: string;
  title: string;
  type: "movie" | "series";
  posterUrl: string | null;
  createdAt: DateValue;
  episodes: { id: string; publishedAt: DateValue }[];
};
export type AudienceRecord = {
  profileId: string | null;
  userId: string | null;
  contentType: string;
  movieId: string | null;
  episodeId: string | null;
  seriesId: string | null;
  watchedSeconds: number | null;
  maxPercentage: number;
  completedAt: DateValue;
  lastPlaybackAt: DateValue;
  duration?: number;
};
export type AudienceTitleResult = {
  id: string;
  title: string;
  type: "movie" | "series";
  posterUrl: string | null;
  views: number;
  watchHours: number;
  completed: number;
  active: number;
  dropped: number;
  droppedRate: number;
  completionRate: number;
  episodeCount: number;
};
const time = (date: DateValue) => (date ? new Date(date).getTime() || 0 : 0);
const seconds = (value: number | null) =>
  value && Number.isFinite(value) ? Math.max(0, value) : 0;
export function audienceAssetKey(row: AudienceRecord) {
  const viewer = row.profileId
    ? `profile:${row.profileId}`
    : row.userId
      ? `user:${row.userId}`
      : "";
  const asset = row.movieId
    ? `movie:${row.movieId}`
    : row.episodeId
      ? `episode:${row.episodeId}`
      : "";
  return viewer && asset ? `${viewer}|${asset}` : "";
}
// Durable data supersedes a resume row. Legacy rows are retained until that asset
// first reports to the new recorder; totals must never be added twice.
export function mergeAudienceRecords(
  durable: AudienceRecord[],
  legacy: AudienceRecord[],
) {
  const map = new Map<string, AudienceRecord>();
  for (const row of legacy) {
    const key = audienceAssetKey(row);
    if (!key) continue;
    const previous = map.get(key);
    if (
      !previous ||
      seconds(row.watchedSeconds) > seconds(previous.watchedSeconds)
    )
      map.set(key, row);
  }
  for (const row of durable) {
    const key = audienceAssetKey(row);
    if (key) map.set(key, row);
  }
  return [...map.values()];
}
export function buildAudienceAnalytics(
  titles: AudienceTitle[],
  records: AudienceRecord[],
  policy: AudiencePolicy = defaultAudiencePolicy,
  now = new Date(),
) {
  const assets = new Map<string, AudienceTitle>();
  for (const title of titles) {
    if (title.type === "movie") assets.set(`movie:${title.id}`, title);
    else
      for (const episode of title.episodes)
        assets.set(`episode:${episode.id}`, title);
  }
  const cohorts = new Map<
    string,
    Map<
      string,
      {
        seconds: number;
        lastAt: number;
        completed: Set<string>;
        duration: number;
      }
    >
  >();
  const viewers = new Set<string>();
  for (const row of records) {
    const asset = row.movieId
      ? `movie:${row.movieId}`
      : row.episodeId
        ? `episode:${row.episodeId}`
        : "";
    // Resolve series from the published catalogue, not from a client's series ID.
    const title = assets.get(asset);
    const viewer = row.profileId
      ? `profile:${row.profileId}`
      : row.userId
        ? `user:${row.userId}`
        : "";
    if (!title || !viewer || seconds(row.watchedSeconds) <= 0) continue;
    const key = `${title.type}:${title.id}`;
    if (!cohorts.has(key)) cohorts.set(key, new Map());
    const perTitle = cohorts.get(key)!;
    const entry = perTitle.get(viewer) || {
      seconds: 0,
      lastAt: 0,
      completed: new Set<string>(),
      duration: 0,
    };
    entry.seconds += seconds(row.watchedSeconds);
    entry.lastAt = Math.max(entry.lastAt, time(row.lastPlaybackAt));
    if (row.duration && row.duration > 0) entry.duration = row.duration;
    const completionMinimum =
      row.duration && row.duration > 0
        ? Math.min(120, row.duration * 0.5)
        : 120;
    if (
      row.completedAt ||
      (row.maxPercentage >= completionPercentage &&
        seconds(row.watchedSeconds) >= completionMinimum)
    )
      entry.completed.add(row.movieId || row.episodeId!);
    perTitle.set(viewer, entry);
  }
  const results: AudienceTitleResult[] = titles.map((title) => {
    const entries = cohorts.get(`${title.type}:${title.id}`) || new Map();
    let views = 0,
      totalSeconds = 0,
      completed = 0,
      active = 0,
      dropped = 0;
    const windowDays =
      title.type === "movie" ? policy.movieDays : policy.seriesDays;
    const latestPublication =
      title.type === "series"
        ? Math.max(
            time(title.createdAt),
            ...title.episodes.map((e) => time(e.publishedAt)),
          )
        : 0;
    for (const [viewer, entry] of entries) {
      totalSeconds += entry.seconds;
      // Exclude accidental starts. Short films qualify after half their runtime.
      const minimum =
        title.type === "movie" && entry.duration > 0
          ? Math.min(120, entry.duration * 0.5)
          : 120;
      if (entry.seconds < minimum) continue;
      views++;
      viewers.add(viewer);
      const finished =
        title.type === "movie"
          ? entry.completed.has(title.id)
          : title.episodes.length > 0 &&
            title.episodes.every((episode) => entry.completed.has(episode.id));
      if (finished) {
        completed++;
        continue;
      }
      const graceStart = Math.max(entry.lastAt, latestPublication);
      if (graceStart > 0 && now.getTime() - graceStart >= windowDays * day)
        dropped++;
      else active++;
    }
    return {
      id: title.id,
      title: title.title,
      type: title.type,
      posterUrl: title.posterUrl,
      episodeCount: title.episodes.length,
      views,
      watchHours: totalSeconds / 3600,
      completed,
      active,
      dropped,
      droppedRate: views ? (dropped / views) * 100 : 0,
      completionRate: views ? (completed / views) * 100 : 0,
    };
  });
  const total = results.reduce(
    (sum, row) => ({
      views: sum.views + row.views,
      watchHours: sum.watchHours + row.watchHours,
      completed: sum.completed + row.completed,
      active: sum.active + row.active,
      dropped: sum.dropped + row.dropped,
    }),
    { views: 0, watchHours: 0, completed: 0, active: 0, dropped: 0 },
  );
  return {
    titles: results,
    summary: {
      ...total,
      viewers: viewers.size,
      completionRate: total.views ? (total.completed / total.views) * 100 : 0,
      droppedRate: total.views ? (total.dropped / total.views) * 100 : 0,
    },
    policy,
    generatedAt: now.toISOString(),
  };
}
export type AudienceAnalytics = ReturnType<typeof buildAudienceAnalytics> & {
  catalogue: {
    movies: number;
    series: number;
    episodes: number;
    drafts: number;
  };
  legacyRecords: number;
};
