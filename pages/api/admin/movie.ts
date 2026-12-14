import { isNewTitleScope } from "@/lib/uploadPolicy";
import { publishDraft, DraftError } from "@/lib/adminDrafts";
import { withBunnyMigrationGuard } from "@/lib/withBunnyMigrationGuard";
import { NextApiRequest, NextApiResponse } from "next";
import prismadb from "@/lib/prismadb";
import signHlsUrl from "@/lib/generateHSL";
import serverAuth from "@/lib/serverAuth";
import { MetadataValidationError, movieMetadataData } from "@/lib/catalogueMetadataServer";
async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  try {
    if (req.method !== "POST") {
      return res.status(405).end();
    }
    const { currentUser } = await serverAuth(req);
    if (currentUser.role !== "admin") return res.status(403).json({ message: "Unauthorized" });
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

    if (
      !title ||
      !description ||
      !videoId ||
      !thumbnailUrl ||
      !genre ||
      !duration ||
      !regionId
    ) {
      return res.status(400).json({ message: "All fields are required" });
    }

    const videoUrl = await signHlsUrl(videoId);
    const trailerUrl = trailerId ? await signHlsUrl(trailerId) : null;
    const metadata = await movieMetadataData(req.body.metadata);

    const scope = req.body.draft?.scope || "movie:new";
    if (typeof scope !== "string" || !isNewTitleScope(scope, "movie")) throw new DraftError("Invalid publishing draft.", 400);
    const movie = await publishDraft(currentUser.id, scope, req.body.draft, async (tx) => tx.movie.create({
      data: {
        title,
        description,
        videoUrl,
        thumbnailUrl,
        trailerUrl,
        genre,
        duration,
        regionId,
        ...metadata,
      },
    }));
    return res.status(201).json(movie);
  } catch (error) {
    if (error instanceof DraftError) return res.status(error.status).json({ message: error.message });
    if (error instanceof MetadataValidationError) return res.status(400).json({ message: error.message });
    console.error(error);
    return res.status(500).end();
  }
}

export default withBunnyMigrationGuard(handler);
