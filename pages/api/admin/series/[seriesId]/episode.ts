import { getBunnyConfig } from "@/lib/bunnyConfig";
import { withBunnyMigrationGuard } from "@/lib/withBunnyMigrationGuard";
import { NextApiRequest, NextApiResponse } from "next";
import prismadb from "@/lib/prismadb";
import serverAuth from "@/lib/serverAuth";
import { bunnyVideoId, deleteBunnyVideo, BunnyDeletionError } from "@/lib/bunnyVideoDeletion";
import signHlsUrl from "@/lib/generateHSL";

async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { currentUser } = await serverAuth(req);
  if (currentUser.role !== "admin") {
    return res.status(403).json({ message: "Unauthorized" });
  }

  const { seriesId } = req.query;
  if (typeof seriesId !== "string") {
    return res.status(400).json({ message: "Invalid series ID" });
  }

  // POST — add a new episode to a season
  if (req.method === "POST") return res.status(409).json({ message: "Add episodes and seasons to the server draft, then use Publish Series to make them visible." });

  // DELETE — remove an episode
  if (req.method === "DELETE") {
    try {
      const { episodeId } = req.body;
      if (!episodeId) return res.status(400).json({ message: "episodeId required" });

      const episode = await prismadb.episode.findFirst({
        where: { id: episodeId, season: { seriesId } },
      });
      if (!episode) return res.status(404).json({ message: "Episode not found in this series" });
      const bunnyConfig = await getBunnyConfig();
      await deleteBunnyVideo(bunnyVideoId(episode.videoUrl, bunnyConfig.hostname), bunnyConfig);
      await prismadb.episode.delete({ where: { id: episodeId } });

      return res.status(200).json({ message: "Episode deleted" });
    } catch (error) {
      if (error instanceof BunnyDeletionError) return res.status(502).json({ message: error.message });
      console.error("Error deleting episode");
      return res.status(500).json({ message: "Could not finish deleting the episode. Refresh and retry; any completed deletions have been kept." });
    }
  }

  return res.status(405).end();
}

export default withBunnyMigrationGuard(handler);
