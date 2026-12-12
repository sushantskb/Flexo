export interface CastEntry {
  name: string;
  character: string;
  imageUrl: string;
}

export interface ExtraEntry {
  title: string;
  description: string;
  videoId: string;
  videoUrl: string;
  thumbnailUrl: string;
  duration: string;
}

export interface CatalogueMetadata {
  posterUrl: string;
  releaseYear: string;
  maturityRating: string;
  imdbRating: string;
  rottenTomatoes: string;
  metacritic: string;
  director: string;
  writers: string;
  cast: CastEntry[];
  studio: string;
  budget: string;
  awards: string;
  awardsNote: string;
  audioLanguages: string;
  subtitleLanguages: string;
  videoQualities: string;
  extras: ExtraEntry[];
}

export const emptyCatalogueMetadata = (): CatalogueMetadata => ({
  posterUrl: "",
  releaseYear: "",
  maturityRating: "",
  imdbRating: "",
  rottenTomatoes: "",
  metacritic: "",
  director: "",
  writers: "",
  cast: [],
  studio: "",
  budget: "",
  awards: "",
  awardsNote: "",
  audioLanguages: "",
  subtitleLanguages: "",
  videoQualities: "",
  extras: [],
});

const joinList = (value: unknown): string =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").join(", ") : "";

export function metadataFromRecord(record: Record<string, any> | null | undefined): CatalogueMetadata {
  const empty = emptyCatalogueMetadata();
  if (!record) return empty;
  const castSource = Array.isArray(record.castDetails) ? record.castDetails : record.cast;
  return {
    ...empty,
    posterUrl: record.posterUrl ?? "",
    releaseYear: record.releaseYear == null ? "" : String(record.releaseYear),
    maturityRating: record.maturityRating ?? record.rating ?? "",
    imdbRating: record.imdbRating == null ? "" : String(record.imdbRating),
    rottenTomatoes: record.rottenTomatoes == null ? "" : String(record.rottenTomatoes),
    metacritic: record.metacritic == null ? "" : String(record.metacritic),
    director: record.director ?? "",
    writers: joinList(record.writers),
    cast: Array.isArray(castSource) ? castSource.map((member: any) =>
      typeof member === "string"
        ? { name: member, character: "", imageUrl: "" }
        : { name: member?.name ?? "", character: member?.character ?? "", imageUrl: member?.imageUrl ?? "" }
    ) : [],
    studio: record.studio ?? "",
    budget: record.budget ?? "",
    awards: record.awards ?? "",
    awardsNote: record.awardsNote ?? "",
    audioLanguages: joinList(record.audioLanguages),
    subtitleLanguages: joinList(record.subtitleLanguages),
    videoQualities: joinList(record.videoQualities),
    extras: Array.isArray(record.extras) ? record.extras.map((extra: any) => ({
      title: extra?.title ?? "",
      description: extra?.description ?? "",
      videoId: "",
      videoUrl: extra?.videoUrl ?? "",
      thumbnailUrl: extra?.thumbnailUrl ?? "",
      duration: extra?.duration ?? "",
    })) : [],
  };
}
