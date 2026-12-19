import type { NextApiRequest, NextApiResponse } from "next";
import serverAuth from "@/lib/serverAuth";
import prismadb from "@/lib/prismadb";
import { draftId } from "@/lib/adminDrafts";
import { withBunnyMigrationGuard } from "@/lib/withBunnyMigrationGuard";
import {
  advanceStagedUpload,
  cancelStagedUpload,
  finishStaging,
  maintainStagedUploads,
  ownedStagingJob,
  retryStagedUpload,
  signedStagingPart,
  stagingStatus,
  StagingError,
  startStaging,
  switchStagedToDirect,
} from "@/lib/stagedUploads";
import { stagingParts } from "@/lib/stagingStorage";
export const config = { maxDuration: 60 };
async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "POST"].includes(req.method || "")) return res.status(405).end();
  try {
    const { currentUser } = await serverAuth(req);
    if (req.method === "GET") {
      if (req.query.id) {
        const job = await ownedStagingJob(currentUser.id, req.query.id);
        if (job.state === "uploading_temp") {
          try {
            return res.json(
              stagingStatus(job, {
                parts: (await stagingParts(job)).map((p) => ({
                  number: p.PartNumber,
                  size: p.Size,
                })),
              }),
            );
          } catch (error: any) {
            if (error.name === "NoSuchUpload")
              return res.json(await advanceStagedUpload(job.id));
            throw error;
          }
        }
        return res.json(stagingStatus(job));
      }
      const scope = String(req.query.scope || "");
      draftId(currentUser.id, scope);
      const slot = String(req.query.slot || "");
      const job = await prismadb.stagedUpload.findFirst({
        where: {
          ownerId: currentUser.id,
          scope,
          slot,
          state: { notIn: ["cancelled", "expired"] },
        },
        orderBy: { createdAt: "desc" },
      });
      return res.json(job ? stagingStatus(job) : null);
    }
    const { action } = req.body || {};
    if (action === "maintain") return res.json(await maintainStagedUploads(3));
    if (["start", "part", "complete", "retry"].includes(action))
      return res.status(410).json({ message: "Secondary-storage uploads have been removed. Select the original file to upload directly to the video server." });
    const job = await ownedStagingJob(currentUser.id, req.body.id);
    if (action === "switch-direct")
      return res.json(await switchStagedToDirect(job, req.body.file));
    if (action === "part")
      return res.json(await signedStagingPart(job, req.body.part));
    if (action === "complete") return res.json(await finishStaging(job));
    if (action === "advance")
      return res.json(await advanceStagedUpload(job.id));
    if (action === "retry") return res.json(await retryStagedUpload(job));
    if (action === "cancel") return res.json(await cancelStagedUpload(job));
    return res.status(400).json({ message: "Unknown upload action." });
  } catch (error) {
    if (
      error instanceof Error &&
      ["Not signed in", "Not authorized"].includes(error.message)
    )
      return res
        .status(error.message === "Not signed in" ? 401 : 403)
        .json({ message: "Sign in as an administrator to manage uploads." });
    if (error instanceof StagingError)
      return res.status(error.status).json({ message: error.message });
    return res.status(502).json({
      message: "Could not update the upload. Progress is saved; retry shortly.",
    });
  }
}
export default withBunnyMigrationGuard(handler);
