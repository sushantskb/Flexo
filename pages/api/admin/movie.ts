import { NextApiRequest, NextApiResponse } from "next";
import prismadb from "@/lib/prismadb";
import signHlsUrl from "@/lib/generateHSL";
import serverAuth from "@/lib/serverAuth";
import { MetadataValidationError, movieMetadataData } from "@/lib/catalogueMetadataServer";
export default async function handler(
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

    await prismadb.movie.create({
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
    });
    return res.status(201).json("Movie published successfully");
  } catch (error) {
    if (error instanceof MetadataValidationError) return res.status(400).json({ message: error.message });
    console.error(error);
    return res.status(500).end();
  }
}
