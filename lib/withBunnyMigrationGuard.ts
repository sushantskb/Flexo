import type { NextApiHandler } from "next";
import serverAuth from "@/lib/serverAuth";
import prismadb from "@/lib/prismadb";

// Keep the source library stable while the inventory is copied and switched.
export function withBunnyMigrationGuard(handler: NextApiHandler): NextApiHandler {
  return async (req, res) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return handler(req, res);
    try {
      await serverAuth(req);
      const job = await prismadb.bunnyMigration.findUnique({ where: { id: "current" }, select: { status: true } });
      if (job && !["completed", "cancelled"].includes(job.status)) {
        return res.status(423).json({ message: "Video migration is in progress. Finish or cancel it in Video Hosting before changing the catalogue.", error: "Video migration is in progress. Finish or cancel it in Video Hosting before changing the catalogue." });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message === "Not signed in") return res.status(401).json({ message: "Sign in to continue." });
      if (message === "Not authorized") return res.status(403).json({ message: "Admin access is required." });
      return res.status(503).json({ message: "Could not check video hosting settings. Please retry." });
    }
    return handler(req, res);
  };
}
