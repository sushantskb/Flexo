import { getBunnyConfig } from "@/lib/bunnyConfig";
import { withBunnyMigrationGuard } from "@/lib/withBunnyMigrationGuard";
import { NextApiRequest, NextApiResponse } from "next";
import prismadb from "@/lib/prismadb";
import serverAuth from "@/lib/serverAuth";
import { bunnyVideoId, deleteBunnyVideo, BunnyDeletionError } from "@/lib/bunnyVideoDeletion";

async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { currentUser } = await serverAuth(req);
  if (currentUser.role !== "admin") {
    return res.status(403).json({ message: "Unauthorized" });
  }

  const { seriesId } = req.query;
  if (typeof seriesId !== "string") {
    return res.status(400).json({ message: "Invalid series ID" });
  }

  // POST — add a new season
  if (req.method === "POST") return res.status(409).json({ message: "Add episodes and seasons to the server draft, then use Publish Series to make them visible." });

  // DELETE — remove a season by seasonId in body
  if (req.method === "DELETE") {
    try {
      const { seasonId } = req.body;
      if (!seasonId) return res.status(400).json({ message: "seasonId required" });

      const season = await prismadb.season.findFirst({
        where: { id: seasonId, seriesId },
        include: { episodes: true },
      });
      if (!season) return res.status(404).json({ message: "Season not found in this series" });
      // Validate all URLs before starting. Completed episodes are removed one at
      // a time so a failed request can resume with the remaining episodes.
      const bunnyConfig = await getBunnyConfig();
      const videos = season.episodes.map((episode) => ({ episode, videoId: bunnyVideoId(episode.videoUrl, bunnyConfig.hostname) }));
      for (const { episode, videoId } of videos) {
        await deleteBunnyVideo(videoId, bunnyConfig);
        await prismadb.episode.delete({ where: { id: episode.id } });
      }
      const deleted = await prismadb.season.delete({ where: { id: seasonId } });

      await prismadb.series.update({
        where: { id: seriesId },
        data: { lastModifiedNote: `Season ${deleted.number} removed` },
      });

      return res.status(200).json({ message: "Season deleted" });
    } catch (error) {
      if (error instanceof BunnyDeletionError) return res.status(502).json({ message: `${error.message} Any episodes already deleted remain deleted. Retry to remove the remaining episodes and season.` });
      console.error("Error deleting season");
      return res.status(500).json({ message: "Could not finish deleting the season. Refresh and retry; any completed deletions have been kept." });
    }
  }

  return res.status(405).end();
}

export default withBunnyMigrationGuard(handler);
