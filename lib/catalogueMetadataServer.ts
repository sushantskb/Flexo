import signHlsUrl from "@/lib/generateHSL";
import type { CatalogueMetadata } from "@/lib/catalogueMetadata";

export class MetadataValidationError extends Error {}

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const list = (value: unknown): string[] => {
  const entries = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  const seen = new Set<string>();
  return entries.flatMap((entry) => {
    const item = text(entry);
    if (!item || seen.has(item.toLowerCase())) return [];
    seen.add(item.toLowerCase());
    return [item];
  });
};

const score = (value: unknown, label: string, max: number): number | null => {
  if (value === "" || value === null || value === undefined) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > max) {
    throw new MetadataValidationError(`${label} must be between 0 and ${max}.`);
  }
  return number;
};

export async function parseCatalogueMetadata(raw: unknown) {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<CatalogueMetadata>;
  const releaseYear = score(value.releaseYear, "Release year", new Date().getFullYear() + 5);
  if (releaseYear !== null && (!Number.isInteger(releaseYear) || releaseYear < 1870)) {
    throw new MetadataValidationError("Enter a valid release year.");
  }
  const rottenTomatoes = score(value.rottenTomatoes, "Rotten Tomatoes", 100);
  const metacritic = score(value.metacritic, "Metacritic", 100);
  if ((rottenTomatoes !== null && !Number.isInteger(rottenTomatoes)) || (metacritic !== null && !Number.isInteger(metacritic))) {
    throw new MetadataValidationError("Rotten Tomatoes and Metacritic must be whole numbers.");
  }

  const cast = (Array.isArray(value.cast) ? value.cast : []).flatMap((member) => {
    const name = text(member?.name);
    const character = text(member?.character);
    const imageUrl = text(member?.imageUrl);
    if (!name && !character && !imageUrl) return [];
    if (!name) throw new MetadataValidationError("Each cast member needs a name.");
    return [{ name, character, imageUrl }];
  });

  const extras = await Promise.all((Array.isArray(value.extras) ? value.extras : []).flatMap((extra) => {
    const title = text(extra?.title);
    const description = text(extra?.description);
    const videoId = text(extra?.videoId);
    const existingUrl = text(extra?.videoUrl);
    const thumbnailUrl = text(extra?.thumbnailUrl);
    const duration = text(extra?.duration);
    if (!title && !description && !videoId && !existingUrl && !thumbnailUrl && !duration) return [];
    if (!title || (!videoId && !existingUrl)) {
      throw new MetadataValidationError("Each extra needs a title and a video upload or URL.");
    }
    return [async () => ({
      title,
      description,
      videoUrl: videoId ? await signHlsUrl(videoId) : existingUrl!,
      thumbnailUrl,
      duration,
    })];
  }).map((build) => build()));

  return {
    posterUrl: text(value.posterUrl),
    releaseYear: releaseYear as number | null,
    maturityRating: text(value.maturityRating),
    imdbRating: score(value.imdbRating, "IMDb rating", 10),
    rottenTomatoes,
    metacritic,
    director: text(value.director),
    writers: list(value.writers),
    cast,
    studio: text(value.studio),
    budget: text(value.budget),
    awards: text(value.awards),
    awardsNote: text(value.awardsNote),
    audioLanguages: list(value.audioLanguages),
    subtitleLanguages: list(value.subtitleLanguages),
    videoQualities: list(value.videoQualities),
    extras,
  };
}

export async function movieMetadataData(raw: unknown) {
  return parseCatalogueMetadata(raw);
}

export async function seriesMetadataData(raw: unknown) {
  const metadata = await parseCatalogueMetadata(raw);
  const { cast, maturityRating, ...shared } = metadata;
  return {
    ...shared,
    rating: maturityRating,
    cast: cast.map((member) => member.name),
    castDetails: cast,
  };
}
