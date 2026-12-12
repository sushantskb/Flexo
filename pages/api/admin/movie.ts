import { NextApiRequest, NextApiResponse } from "next";
import prismadb from "@/lib/prismadb";
import signHlsUrl from "@/lib/generateHSL";
import serverAuth from "@/lib/serverAuth";
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  try {
    if (req.method !== "POST") {
      return res.status(405).end();
    }
    await serverAuth(req);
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
    const trailerUrl = await signHlsUrl(trailerId);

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
      },
    });
    return res.status(201).json("Movie published successfully");
  } catch (error) {
    console.error(error);
    return res.status(500).end();
  }
}
