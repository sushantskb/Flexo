import { adminOrigin } from "@/lib/adminOrigin";
import { notifyPublishReady } from "@/lib/publishNotifications";
import crypto from "crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { maintainStagedUploads } from "@/lib/stagedUploads";
export const config = { maxDuration: 300 };
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).end();
  const expected = `Bearer ${process.env.CRON_SECRET || ""}`;
  const auth = req.headers.authorization || "";
  if (
    !process.env.CRON_SECRET ||
    Buffer.byteLength(auth) !== Buffer.byteLength(expected) ||
    !crypto.timingSafeEqual(Buffer.from(auth), Buffer.from(expected))
  )
    return res.status(401).end();
  try {
    const notifications = await notifyPublishReady(undefined, undefined, adminOrigin(req));
    return res.json({notifications, staging: await maintainStagedUploads()});
  } catch {
    return res
      .status(503)
      .json({ message: "Upload maintenance will retry on the next run." });
  }
}
