import type { NextApiRequest, NextApiResponse } from "next";
import prismadb from "@/lib/prismadb";
import serverAuth from "@/lib/serverAuth";
import {
  buildAudienceAnalytics,
  mergeAudienceRecords,
  defaultAudiencePolicy,
  inactivityWindows,
  type AudienceRecord,
} from "@/lib/audienceAnalytics";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).end();
  }
  try {
    const { currentUser } = await serverAuth(req);
    if (currentUser.role !== "admin")
      return res.status(403).json({ message: "Admin access required." });
    const readWindow = (name: string, fallback: number) => {
      const raw = req.query[name];
      if (raw === undefined) return fallback;
      if (typeof raw !== "string" || !inactivityWindows.includes(Number(raw)))
        throw new RangeError(
          "Choose an inactivity window between 3 and 90 days.",
        );
      return Number(raw);
    };
    const policy = {
      movieDays: readWindow("movieDays", defaultAudiencePolicy.movieDays),
      seriesDays: readWindow("seriesDays", defaultAudiencePolicy.seriesDays),
    };
    const [movies, series, durable, legacy, drafts] = await Promise.all([
      prismadb.movie.findMany({
        select: {
          id: true,
          title: true,
          posterUrl: true,
          thumbnailUrl: true,
          createdAt: true,
        },
      }),
      prismadb.series.findMany({
        select: {
          id: true,
          title: true,
          posterUrl: true,
          thumbnailUrl: true,
          createdAt: true,
          seasons: {
            select: { episodes: { select: { id: true, publishedAt: true } } },
          },
        },
      }),
      prismadb.watchEngagement.findMany({
        select: {
          profileId: true,
          userId: true,
          contentType: true,
          movieId: true,
          episodeId: true,
          seriesId: true,
          watchedSeconds: true,
          maxPercentage: true,
          completedAt: true,
          lastPlaybackAt: true,
          duration: true,
        },
      }),
      prismadb.watchProgress.findMany({
        where: { watchedSeconds: { gt: 0 } },
        select: {
          profileId: true,
          userId: true,
          contentType: true,
          movieId: true,
          episodeId: true,
          seriesId: true,
          watchedSeconds: true,
          percentage: true,
          updatedAt: true,
          duration: true,
        },
      }),
      prismadb.adminDraft.count({
        where: { ownerId: currentUser.id, publishedId: null },
      }),
    ]);
    const titles = [
      ...movies.map((movie) => ({
        ...movie,
        type: "movie" as const,
        posterUrl: movie.posterUrl || movie.thumbnailUrl,
        episodes: [],
      })),
      ...series.map((show) => ({
        id: show.id,
        title: show.title,
        type: "series" as const,
        posterUrl: show.posterUrl || show.thumbnailUrl,
        createdAt: show.createdAt,
        episodes: show.seasons.flatMap((season) => season.episodes),
      })),
    ];
    const old: AudienceRecord[] = legacy.map(
      ({ percentage, updatedAt, ...row }) => ({
        ...row,
        maxPercentage: percentage,
        completedAt: null,
        lastPlaybackAt: updatedAt,
      }),
    );
    const records = mergeAudienceRecords(durable, old);
    const result = buildAudienceAnalytics(titles, records, policy);
    return res.json({
      ...result,
      catalogue: {
        movies: movies.length,
        series: series.length,
        episodes: titles.reduce((sum, title) => sum + title.episodes.length, 0),
        drafts,
      },
      legacyRecords: Math.max(0, records.length - durable.length),
    });
  } catch (error) {
    if (error instanceof RangeError)
      return res.status(400).json({ message: error.message });
    if (
      error instanceof Error &&
      ["Not signed in", "Not authorized"].includes(error.message)
    )
      return res
        .status(401)
        .json({ message: "Sign in as an admin to view analytics." });
    console.error(
      "Audience analytics unavailable",
      (error as { code?: string })?.code || "unknown",
    );
    return res
      .status(500)
      .json({ message: "Could not load audience analytics. Please retry." });
  }
}
