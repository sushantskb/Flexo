import { createHash } from "crypto";
import { NextApiRequest, NextApiResponse } from "next";
import prismadb from "@/lib/prismadb";
import serverAuth from "@/lib/serverAuth";
import { recordWatchEngagement } from "@/lib/watchEngagement";

const objectId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f\d]{24}$/i.test(value);

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const { currentUser } = await serverAuth(req);
    const profileId = req.method === "POST" ? req.body?.profileId : req.query.profileId;
    if (profileId !== undefined && profileId !== null && !objectId(profileId)) {
      return res.status(400).json({ error: "Invalid profileId" });
    }
    if (profileId && !await prismadb.profiles.findFirst({ where: { id: profileId, userId: currentUser.id } })) {
      return res.status(404).json({ error: "Profile not found" });
    }
    const viewer = profileId ? { profileId } : { userId: currentUser.id, profileId: null };

    if (req.method === "GET") {
      const seriesId = req.query.seriesId;
      if (seriesId !== undefined && !objectId(seriesId)) return res.status(400).json({ error: "Invalid seriesId" });
      const progress = await prismadb.watchProgress.findMany({
        where: { ...viewer, ...(seriesId ? { seriesId } : {}), ...(req.query.all === "true" ? {} : { percentage: { lt: 99.5 }, currentTime: { gt: 5 } }) },
        orderBy: { updatedAt: "desc" }, ...(req.query.all === "true" && seriesId ? {} : { take: 20 }),
      });
      return res.status(200).json(progress);
    }

    if (req.method === "POST") {
      const { contentType, movieId, episodeId, title, thumbnailUrl, episodeLabel,
        currentTime, duration, watchedSecondsDelta, playbackContext } = req.body || {};
      if (!((contentType === "movie" && objectId(movieId) && episodeId == null) ||
        (contentType === "episode" && objectId(episodeId) && movieId == null))) {
        return res.status(400).json({ error: "Valid contentType and exactly one matching asset are required" });
      }
      if (!Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0 || currentTime < 0 ||
        (watchedSecondsDelta !== undefined && (!Number.isFinite(watchedSecondsDelta) || watchedSecondsDelta < 0 || watchedSecondsDelta > 30))) {
        return res.status(400).json({ error: "Invalid playback time" });
      }
      const movie = contentType === "movie" ? await prismadb.movie.findUnique({ where: { id: movieId }, select: { id: true } }) : null;
      const episode = contentType === "episode" ? await prismadb.episode.findUnique({
        where: { id: episodeId }, select: { seasonId: true, season: { select: { seriesId: true } } },
      }) : null;
      if (!movie && !episode) return res.status(404).json({ error: "Content not found" });
      const delta = watchedSecondsDelta || 0;
      const percentage = Math.min(100, (currentTime / duration) * 100);
      const where = { ...viewer, ...(contentType === "movie" ? { movieId } : { episodeId }) };
      const result = await prismadb.$transaction(async (tx) => {
        // Read before any resume mutation so first durable creation preserves legacy totals.
        const previous = await tx.watchProgress.findFirst({ where });
        const playback = {
          profileId, userId: currentUser.id, contentType: contentType as "movie" | "episode",
          movieId, episodeId, seriesId: episode?.season.seriesId || null,
          duration, percentage, watchedSecondsDelta: delta, seed: previous,
        };
        if (playbackContext === "party") {
          // Party resume lives in WatchPartyHistory; keep audience analytics without changing solo resume.
          await recordWatchEngagement(playback, tx);
          return { saved: true, analyticsOnly: true, percentage };
        }
        if (currentTime === 0 && episodeId) {
          await recordWatchEngagement(playback, tx);
          await tx.watchProgress.updateMany({ where, data: { currentTime: 0, percentage: 0 } });
          return { reset: true };
        }
        const baseData = {
          contentType, movieId: movieId || null, episodeId: episodeId || null,
          seriesId: playback.seriesId, seasonId: episode?.seasonId || null,
          title: title || null, thumbnailUrl: thumbnailUrl || null, episodeLabel: episodeLabel || null,
          currentTime, duration, percentage,
        };
        const update = { ...baseData, watchedSeconds: { increment: delta } };
        const create = { ...baseData, profileId: profileId || null, userId: profileId ? null : currentUser.id, watchedSeconds: delta };
        // Use a stable ObjectId for new records; retain legacy record IDs.
        const id = previous?.id || createHash("sha256").update(JSON.stringify([
          profileId ? "profile" : "user", profileId || currentUser.id,
          contentType, movieId || episodeId,
        ])).digest("hex").slice(0, 24);
        await tx.watchProgress.upsert({ where: { id }, update, create: { ...create, id } });
        await recordWatchEngagement(playback, tx);
        return { saved: true, percentage };
      });
      return res.status(200).json(result);
    }

    if (req.method === "DELETE") {
      const { id } = req.query;
      if (!objectId(id)) return res.status(400).json({ error: "Valid id required" });
      const deleted = await prismadb.$transaction(async (tx) => {
        const progress = await tx.watchProgress.findUnique({ where: { id } });
        if (!progress) return false;
        if (progress.profileId) {
          const profile = await tx.profiles.findFirst({ where: { id: progress.profileId, userId: currentUser.id } });
          if (!profile || (profileId && profileId !== progress.profileId)) return false;
        } else if (progress.userId !== currentUser.id || profileId) {
          return false;
        }
        if (progress.contentType !== "movie" && progress.contentType !== "episode") {
          throw new Error("Invalid legacy content type");
        }
        await recordWatchEngagement({
          profileId: progress.profileId, userId: currentUser.id,
          contentType: progress.contentType, movieId: progress.movieId, episodeId: progress.episodeId,
          seriesId: progress.seriesId, duration: progress.duration, percentage: progress.percentage,
          watchedSecondsDelta: 0, seed: progress,
        }, tx);
        await tx.watchProgress.delete({ where: { id } });
        return true;
      });
      if (!deleted) return res.status(404).json({ error: "Progress not found" });
      return res.status(200).json({ deleted: true });
    }
    return res.status(405).end();
  } catch (error) {
    if (error instanceof Error && error.message === "Not signed in") return res.status(401).json({ error: "Not signed in" });
    console.error(error);
    return res.status(500).json({ error: "Internal server error" });
  }
}
