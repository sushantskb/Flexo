const positiveNumber = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);
  return value && Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const trendingMinimumViewerMinutes = positiveNumber(process.env.TRENDING_MIN_VIEWER_MINUTES, 15);
export const trendingMinimumTotalHours = positiveNumber(process.env.TRENDING_MIN_TOTAL_HOURS, 1);
export const trendingLimit = 20;

type Progress = {
  movieId: string | null;
  seriesId: string | null;
  profileId: string | null;
  userId: string | null;
  watchedSeconds: number | null;
};

export function rankTrending(progress: Progress[]) {
  const perViewer = new Map<string, number>();
  for (const row of progress) {
    const title = row.movieId ? `movie:${row.movieId}` : row.seriesId ? `series:${row.seriesId}` : null;
    const viewer = row.profileId || row.userId;
    const seconds = row.watchedSeconds;
    if (!title || !viewer || !seconds || !Number.isFinite(seconds) || seconds <= 0) continue;
    const key = `${title}|${viewer}`;
    perViewer.set(key, (perViewer.get(key) || 0) + seconds);
  }

  const totals = new Map<string, number>();
  for (const [key, seconds] of perViewer) {
    if (seconds < trendingMinimumViewerMinutes * 60) continue;
    const title = key.split("|")[0];
    totals.set(title, (totals.get(title) || 0) + seconds);
  }

  return [...totals]
    .filter(([, seconds]) => seconds >= trendingMinimumTotalHours * 3600)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, trendingLimit)
    .map(([key, watchedSeconds]) => {
      const [type, id] = key.split(":");
      return { type: type as "movie" | "series", id, watchedSeconds };
    });
}
