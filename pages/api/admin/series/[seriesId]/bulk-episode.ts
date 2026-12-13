import { withBunnyMigrationGuard } from "@/lib/withBunnyMigrationGuard";
import { NextApiRequest, NextApiResponse } from "next";
import prismadb from "@/lib/prismadb";
import serverAuth from "@/lib/serverAuth";
import signHlsUrl from "@/lib/generateHSL";

// POST /api/admin/series/[seriesId]/bulk-episode
// Body: { seasonId: string, episodes: { title: string, videoId: string, duration: string }[] }
async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { currentUser } = await serverAuth(req);
  if (currentUser.role !== "admin") {
    return res.status(403).json({ message: "Unauthorized" });
  }

  const { seriesId } = req.query;
  if (typeof seriesId !== "string") {
    return res.status(400).json({ message: "Invalid series ID" });
  }

  if (req.method !== "POST") return res.status(405).end();

  return res.status(409).json({ message: "Add these episodes to the server draft, then use Publish Series to make them visible." });
}

export default withBunnyMigrationGuard(handler);
