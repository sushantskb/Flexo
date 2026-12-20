import { adminOrigin } from "@/lib/adminOrigin";
import { notifyPublishReady } from "@/lib/publishNotifications";
import type { NextApiRequest, NextApiResponse } from "next";
import axios from "axios";
import serverAuth from "@/lib/serverAuth";
import prismadb from "@/lib/prismadb";
import { getBunnyConfig } from "@/lib/bunnyConfig";
import { draftId } from "@/lib/adminDrafts";
import { videoProcessingState } from "@/lib/videoProcessing";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).end();
  try {
    const { currentUser } = await serverAuth(req);
    if (currentUser.role !== "admin") return res.status(403).end();
    const { libraryId, apiKey } = await getBunnyConfig();
    let where;
    if (typeof req.query.videoId === "string") where = { ownerId: currentUser.id, libraryId, id: req.query.videoId };
    else {
      const scope = String(req.query.scope || "");
      draftId(currentUser.id, scope);
      if (typeof req.query.slot !== "string" || !req.query.slot) return res.status(400).end();
      where = { ownerId: currentUser.id, libraryId, scope, slot: req.query.slot };
    }
    const upload = await prismadb.adminUpload.findFirst({ where, orderBy: { updatedAt: "desc" } });
    if (!upload) return req.query.videoId ? res.status(404).json({ message: "Upload not found." }) : res.json(null);
    const remote = await axios.get(`https://video.bunnycdn.com/library/${libraryId}/videos/${upload.id}`, {
      headers: { AccessKey: apiKey }, timeout: 10000,
    });
    const state = videoProcessingState(remote.data, upload.completed);
    // The provider can confirm acceptance even if the final browser checkpoint was interrupted.
    if (state.safeToClose && !upload.completed) await prismadb.adminUpload.update({ where: { id: upload.id }, data: { completed: true } });
    if (state.state === "ready") await notifyPublishReady(currentUser.id, upload.scope, adminOrigin(req)).catch(() => console.error("Publish-ready email check failed; maintenance will retry."));
    return res.json({ ...state, videoId: upload.id, name: upload.name });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "Not signed in" || message === "Not authorized") return res.status(message === "Not signed in" ? 401 : 403).end();
    return res.status(502).json({ message: "Could not refresh video processing status. Your upload is retained; retry shortly." });
  }
}
