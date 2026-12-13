export interface DraftEpisode {
  number: number;
  title: string;
  videoId: string;
  duration: string;
}
export interface DraftSeason {
  number: number;
  episodes: DraftEpisode[];
  title?: string;
  thumbnailUrl?: string;
}
const filled = (value: unknown) => typeof value === "string" && value.trim().length > 0;
export const isBlankDraftEpisode = (episode: DraftEpisode) => !filled(episode.title) && !filled(episode.videoId) && !filled(episode.duration);
const isBlankSeason = (season: DraftSeason) => !filled(season.title) && !filled(season.thumbnailUrl) && season.episodes.every(isBlankDraftEpisode);

// New-series editors generate their own sequential numbering. Empty starter
// rows are placeholders, while partially filled rows must remain for validation.
export function normalizeSeriesDraft(seasons: DraftSeason[]): DraftSeason[] {
  return seasons.filter((season) => !isBlankSeason(season)).map((season, index) => ({
    ...season,
    number: index + 1,
    episodes: season.episodes.filter((episode) => !isBlankDraftEpisode(episode)).map((episode, index) => ({ ...episode, number: index + 1 })),
  }));
}

export function mergeMappedEpisodes(seasons: DraftSeason[], params: {
  isNewSeason: boolean;
  seasonNumber?: number;
  episodes: Omit<DraftEpisode, "number">[];
}): DraftSeason[] {
  const next = seasons.map((season) => ({ ...season, episodes: [...season.episodes] }));
  const known = new Set(next.flatMap((season) => season.episodes.map((episode) => episode.videoId)).filter(Boolean));
  const incoming = params.episodes.filter((episode) => {
    if (known.has(episode.videoId)) return false;
    known.add(episode.videoId); return true;
  });
  if (!incoming.length) return normalizeSeriesDraft(next);
  let target = params.isNewSeason ? next.find(isBlankSeason) : next.find((season) => season.number === params.seasonNumber);
  if (!target && !params.isNewSeason) throw new Error("Select an existing season for these episodes.");
  if (!target) {
    target = { number: Math.max(0, ...next.map((season) => season.number)) + 1, episodes: [] };
    next.push(target);
  }
  target.episodes = target.episodes.filter((episode) => !isBlankDraftEpisode(episode));
  target.episodes.push(...incoming.map((episode, index) => ({ ...episode, number: target!.episodes.length + index + 1 })));
  return normalizeSeriesDraft(next);
}

export function seriesDraftErrors(seasons: DraftSeason[]): string[] {
  if (!seasons.length) return ["Add at least one season with completed episodes before publishing."];
  return seasons.flatMap((season) => {
    if (!season.episodes.length) return [`Season ${season.number} has no episodes.`];
    return season.episodes.flatMap((episode) => {
      const missing = [!filled(episode.title) && "title", !filled(episode.videoId) && "completed video upload", !filled(episode.duration) && "duration"].filter(Boolean);
      return missing.length ? [`Season ${season.number}, Episode ${episode.number}: add ${missing.join(", ")}.`] : [];
    });
  });
}
