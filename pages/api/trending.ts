import type { NextApiRequest, NextApiResponse } from "next";
import prismadb from "@/lib/prismadb";
import serverAuth from "@/lib/serverAuth";
import { rankTrending } from "@/lib/trending";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).end();
  try {
    await serverAuth(req);
    const progress = await prismadb.watchProgress.findMany({
      where: { watchedSeconds: { gt: 0 } },
      select: { movieId: true, seriesId: true, profileId: true, userId: true, watchedSeconds: true },
    });
    const ranked = rankTrending(progress);
    const [movies, series] = await Promise.all([
      prismadb.movie.findMany({ where: { id: { in: ranked.filter((item) => item.type === "movie").map((item) => item.id) } } }),
      prismadb.series.findMany({ where: { id: { in: ranked.filter((item) => item.type === "series").map((item) => item.id) } } }),
    ]);
    const movieById = new Map(movies.map((movie) => [movie.id, movie]));
    const seriesById = new Map(series.map((show) => [show.id, show]));
    const result = ranked.flatMap((item) => {
      const title = item.type === "movie" ? movieById.get(item.id) : seriesById.get(item.id);
      return title ? [{ ...title, contentType: item.type, watchedSeconds: item.watchedSeconds }] : [];
    });
    res.setHeader("Cache-Control", "private, max-age=60");
    return res.status(200).json(result);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Could not load trending titles" });
  }
}
