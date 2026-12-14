import { isNewTitleScope } from "@/lib/uploadPolicy";
import { normalizeSeriesDraft, seriesDraftErrors } from "@/lib/seriesDraft";
import { publishDraft, DraftError } from "@/lib/adminDrafts";
import { withBunnyMigrationGuard } from "@/lib/withBunnyMigrationGuard";
import { NextApiRequest, NextApiResponse } from "next";
import prismadb from "@/lib/prismadb";
import signHlsUrl from "@/lib/generateHSL";
import serverAuth from "@/lib/serverAuth";
import { MetadataValidationError, seriesMetadataData } from "@/lib/catalogueMetadataServer";

async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).end();
  }

  try {
    const { currentUser } = await serverAuth(req);
    if (currentUser.role !== "admin") return res.status(403).json({ message: "Unauthorized" });

    const { title, description, trailerId, thumbnailUrl, genre, releaseYear, cast, rating, regionId, seasons: rawSeasons } =
      req.body;

    if (!title || !description || !trailerId || !genre || !regionId || !rawSeasons) {
      return res.status(400).json({ message: "All fields are required" });
    }

    if (!Array.isArray(rawSeasons) || rawSeasons.some((season: any) => !season || !Array.isArray(season.episodes) || season.episodes.some((episode: any) => !episode || typeof episode !== "object"))) return res.status(400).json({ message: "Invalid season and episode data." });
    const seasons = normalizeSeriesDraft(rawSeasons);
    const errors = seriesDraftErrors(seasons);
    if (errors.length) return res.status(400).json({ message: errors[0], errors });
    const trailerUrl = trailerId ? await signHlsUrl(trailerId) : null;
    const metadata = await seriesMetadataData(req.body.metadata ?? {
      releaseYear, maturityRating: rating,
      cast: Array.isArray(cast) ? cast.map((name: string) => ({ name })) : [],
    });

    const scope = req.body.draft?.scope || "series:new";
    if (typeof scope !== "string" || !isNewTitleScope(scope, "series")) throw new DraftError("Invalid publishing draft.", 400);
    const series = await publishDraft(currentUser.id, scope, req.body.draft, async (tx) => tx.series.create({
      data: {
        title,
        description,
        trailerUrl,
        thumbnailUrl,
        genre,
        ...metadata,
        regionId,
        seasons: {
          create: await Promise.all(seasons.map(async (season: any) => ({
            number: Number(season.number),
            title: season.title,
            thumbnailUrl: season.thumbnailUrl,
            episodes: {
              create: await Promise.all(season.episodes.map(async (episode: any) => ({
                number: Number(episode.number),
                title: episode.title,
                videoUrl: episode.videoId ? await signHlsUrl(episode.videoId) : "",
                duration: episode.duration,
                publishedAt: new Date(),
              }))),
            },
          }))),
        },
      },
      include: {
        seasons: {
          include: { episodes: true },
        },
      },
    }));

    return res.status(201).json(series);
  } catch (error) {
    if (error instanceof DraftError) return res.status(error.status).json({ message: error.message });
    if (error instanceof MetadataValidationError) return res.status(400).json({ message: error.message });
    console.error("Error creating series:", error);
    return res.status(500).end();
  }
}

export default withBunnyMigrationGuard(handler);
