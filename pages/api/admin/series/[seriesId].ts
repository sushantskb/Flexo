import { deleteCatalogueMedia } from "@/lib/deleteCatalogueMedia";
import { publishDraft, DraftError } from "@/lib/adminDrafts";
import { withBunnyMigrationGuard } from "@/lib/withBunnyMigrationGuard";
import { NextApiRequest, NextApiResponse } from "next";
import prismadb from "@/lib/prismadb";
import serverAuth from "@/lib/serverAuth";
import signHlsUrl from "@/lib/generateHSL";
import { MetadataValidationError, seriesMetadataData } from "@/lib/catalogueMetadataServer";

async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { currentUser } = await serverAuth(req);
  if (currentUser.role !== "admin") {
    return res.status(403).json({ message: "Unauthorized" });
  }

  const { seriesId } = req.query;
  if (typeof seriesId !== "string" || !seriesId) {
    return res.status(400).json({ message: "Invalid series ID" });
  }

  // DELETE — remove series and all its seasons/episodes (cascade)
  if (req.method === "DELETE") {
    try {
      const series = await prismadb.series.findUnique({
        where: { id: seriesId },
        include: { seasons: true },
      });
      if (!series) return res.status(404).json({ message: "Series not found" });

      await deleteCatalogueMedia("series", seriesId);

      // Delete episodes for each season, then seasons, then series
      for (const season of series.seasons) {
        await prismadb.episode.deleteMany({ where: { seasonId: season.id } });
      }
      await prismadb.season.deleteMany({ where: { seriesId } });
      await prismadb.series.delete({ where: { id: seriesId } });

      return res.status(200).json({ message: "Series deleted" });
    } catch (error) {
      if (error instanceof DraftError) return res.status(error.status).json({ message: error.message });
      console.error("Error deleting series:", error);
      return res.status(500).end();
    }
  }

  // PUT — update series info
  if (req.method === "PUT") {
    try {
      const { title, description, genre, trailerId, thumbnailUrl, regionId, lastModifiedNote } = req.body;

      const trailerUrl = trailerId ? await signHlsUrl(trailerId) : undefined;
      const metadata = req.body.metadata !== undefined ? await seriesMetadataData(req.body.metadata) : null;

      const stagedSeasons = Array.isArray(req.body.stagedSeasons) ? req.body.stagedSeasons : [];
      const additions = req.body.additions && typeof req.body.additions === "object" ? req.body.additions : {};
      const groups = [...stagedSeasons.map((season: any) => season.episodes), ...Object.values(additions)] as any[][];
      for (const episodes of groups) {
        if (!Array.isArray(episodes) || episodes.some((episode) => !episode.title?.trim() || !episode.videoId || !episode.duration?.trim())) return res.status(400).json({ message: "Each staged episode needs a title, completed video, and duration." });
      }
      const readyGroups = await Promise.all(groups.map((episodes) => Promise.all(episodes.map(async (episode) => ({ title: episode.title.trim(), duration: episode.duration.trim(), videoUrl: await signHlsUrl(episode.videoId), publishedAt: new Date() })))));
      const series = await publishDraft(currentUser.id, `series:${seriesId}`, req.body.draft, async (tx) => {
        let groupIndex = 0;
        const currentSeasons = await tx.season.findMany({ where: { seriesId }, select: { id: true, number: true } });
        let nextNumber = Math.max(0, ...currentSeasons.map((season) => season.number || 0)) + 1;
        for (const season of stagedSeasons) {
          const episodes = readyGroups[groupIndex++];
          await tx.season.create({ data: { seriesId, number: nextNumber++, episodes: { create: episodes.map((episode, index) => ({ ...episode, number: index + 1 })) } } });
        }
        for (const seasonId of Object.keys(additions)) {
          if (!currentSeasons.some((season) => season.id === seasonId)) throw new DraftError("A staged target season no longer exists in this series.", 400);
          const existing = await tx.episode.findMany({ where: { seasonId }, select: { number: true } });
          let number = Math.max(0, ...existing.map((episode) => episode.number || 0)) + 1;
          for (const episode of readyGroups[groupIndex++]) await tx.episode.create({ data: { ...episode, seasonId, number: number++ } });
        }
        return tx.series.update({
        where: { id: seriesId },
        data: {
          ...(title && { title }),
          ...(description && { description }),
          ...(genre && { genre }),
          ...(trailerUrl && { trailerUrl }),
          ...(thumbnailUrl && { thumbnailUrl }),
          ...(regionId && { regionId }),
          ...(lastModifiedNote !== undefined && { lastModifiedNote }),
          ...(metadata && metadata),
        },
        include: {
          seasons: { include: { episodes: true }, orderBy: { number: "asc" } },
        },
      });
      });

      return res.status(200).json(series);
    } catch (error) {
      if (error instanceof DraftError) return res.status(error.status).json({ message: error.message });
      if (error instanceof MetadataValidationError) return res.status(400).json({ message: error.message });
      console.error("Error updating series:", error);
      return res.status(500).end();
    }
  }

  return res.status(405).end();
}

export default withBunnyMigrationGuard(handler);
