import { deleteCatalogueMedia } from "@/lib/deleteCatalogueMedia";
import { publishDraft, DraftError } from "@/lib/adminDrafts";
import { withBunnyMigrationGuard } from "@/lib/withBunnyMigrationGuard";
import { NextApiRequest, NextApiResponse } from "next";
import prismadb from "@/lib/prismadb";
import serverAuth from "@/lib/serverAuth";
import signHlsUrl from "@/lib/generateHSL";
import { MetadataValidationError, movieMetadataData } from "@/lib/catalogueMetadataServer";

async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const { currentUser } = await serverAuth(req);
    if (currentUser.role !== "admin") {
      return res.status(403).json({ message: "Unauthorized" });
    }

    const { movieId } = req.query;
    if (typeof movieId !== "string" || !movieId) {
      return res.status(400).json({ message: "Invalid movie ID" });
    }

    // DELETE movie
    if (req.method === "DELETE") {
      await deleteCatalogueMedia("movie", movieId);
      await prismadb.movie.delete({
        where: { id: movieId },
      });
      return res.status(200).json({ message: "Movie deleted successfully" });
    }

    // PUT update movie info
    if (req.method === "PUT") {
      const {
        title,
        description,
        videoId,
        thumbnailUrl,
        trailerId,
        genre,
        duration,
        regionId,
      } = req.body;

      const videoUrl = videoId ? await signHlsUrl(videoId) : undefined;
      const trailerUrl = trailerId ? await signHlsUrl(trailerId) : undefined;
      const metadata = req.body.metadata !== undefined ? await movieMetadataData(req.body.metadata) : null;

      const updatedMovie = await publishDraft(currentUser.id, `movie:${movieId}`, req.body.draft, async (tx) => tx.movie.update({
        where: { id: movieId },
        data: {
          ...(title && { title }),
          ...(description && { description }),
          ...(videoUrl && { videoUrl }),
          ...(thumbnailUrl && { thumbnailUrl }),
          ...(trailerUrl && { trailerUrl }),
          ...(genre && { genre }),
          ...(duration && { duration }),
          ...(regionId && { regionId }),
          ...(metadata && metadata),
        },
      }));

      return res.status(200).json(updatedMovie);
    }

    return res.status(405).end();
  } catch (error) {
    if (error instanceof DraftError) return res.status(error.status).json({ message: error.message });
    if (error instanceof MetadataValidationError) return res.status(400).json({ message: error.message });
    console.error(error);
    return res.status(500).json({ message: "Something went wrong" });
  }
}

export default withBunnyMigrationGuard(handler);
