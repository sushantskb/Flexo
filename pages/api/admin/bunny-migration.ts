import type { NextApiRequest, NextApiResponse } from "next";
import serverAuth from "@/lib/serverAuth";
import { BunnyConfigError } from "@/lib/bunnyConfig";
import { advanceMigration, controlMigration, migrationStatus, MigrationError, startMigration } from "@/lib/bunnyMigration";

export const config = { maxDuration: 120 };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).end();
  try {
    const { currentUser } = await serverAuth(req);
    if (currentUser.role !== "admin") return res.status(403).json({ message: "Admin access is required." });
    if (req.method === "POST") {
      const { action } = req.body ?? {};
      if (action === "start") {
        if (req.body.uploadsFinished !== true) return res.status(400).json({ message: "Finish existing uploads before starting the migration." });
        await startMigration(req.body.destination, req.body.allowMp4 === true);
      } else if (action === "advance") await advanceMigration();
      else if (action === "retry" || action === "cancel") await controlMigration(action);
      else return res.status(400).json({ message: "Unknown migration action." });
    }
    return res.status(200).json(await migrationStatus());
  } catch (error) {
    if (error instanceof Error && error.message === "Not signed in") return res.status(401).json({ message: "Sign in to manage video hosting." });
    if (error instanceof Error && error.message === "Not authorized") return res.status(403).json({ message: "Admin access is required." });
    if (error instanceof BunnyConfigError || error instanceof MigrationError) return res.status(400).json({ message: error.message });
    // Never log request bodies, signed URLs, encrypted configs, or provider headers.
    return res.status(500).json({ message: "Could not update migration progress. Refresh and retry; saved progress is retained." });
  }
}
