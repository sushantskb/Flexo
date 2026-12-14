import { createHash } from "crypto";
import prismadb from "@/lib/prismadb";

type Seed = {
  watchedSeconds?: number | null;
  percentage: number;
  duration: number;
  updatedAt: Date;
};
type Playback = {
  profileId?: string | null;
  userId: string;
  contentType: "movie" | "episode";
  movieId?: string | null;
  episodeId?: string | null;
  seriesId?: string | null;
  duration: number;
  percentage: number;
  watchedSecondsDelta: number;
  seed?: Seed | null;
};

export function watchEngagementId(input: Playback) {
  return createHash("sha256").update(JSON.stringify([
    input.profileId ? "profile" : "user", input.profileId || input.userId,
    input.contentType, input.movieId || input.episodeId,
  ])).digest("hex");
}

// A zero delta preserves a supplied legacy snapshot without recording new playback.
export async function recordWatchEngagement(
  input: Playback,
  tx: Pick<typeof prismadb, "watchEngagement"> = prismadb,
) {
  const delta = input.watchedSecondsDelta;
  if (!Number.isFinite(delta) || delta < 0 || delta > 30 || (delta === 0 && !input.seed)) return;
  const engagement = tx.watchEngagement;
  const id = watchEngagementId(input);
  const now = new Date();
  const seed = input.seed;
  const watchedSeconds = Math.max(0, seed?.watchedSeconds || 0);
  const maxPercentage = Math.min(100, Math.max(0, seed?.percentage || 0));
  const completed = seed && seed.duration > 0 && maxPercentage >= 95 &&
    watchedSeconds >= Math.min(120, seed.duration * 0.5);
  // Seed only on creation: retries and existing durable rows never re-import resume totals.
  await engagement.upsert({
    where: { id }, update: {},
    create: {
      id, profileId: input.profileId || null, userId: input.profileId ? null : input.userId,
      contentType: input.contentType, movieId: input.movieId || null,
      episodeId: input.episodeId || null, seriesId: input.seriesId || null,
      watchedSeconds, maxPercentage, duration: seed?.duration || input.duration, completedAt: completed ? seed.updatedAt : null,
      lastPlaybackAt: seed?.updatedAt || now,
    },
  });
  if (delta === 0) return;
  await engagement.updateMany({ where: { id }, data: { watchedSeconds: { increment: delta }, duration: input.duration } });
  await engagement.updateMany({
    where: { id, lastPlaybackAt: { lt: now } }, data: { lastPlaybackAt: now },
  });
  await engagement.updateMany({
    where: { id, maxPercentage: { lt: input.percentage } },
    data: { maxPercentage: input.percentage },
  });
  await engagement.updateMany({
    where: {
      id, maxPercentage: { gte: 95 }, watchedSeconds: { gte: Math.min(120, input.duration * 0.5) },
      OR: [{ completedAt: null }, { completedAt: { isSet: false } }],
    },
    data: { completedAt: now },
  });
}
