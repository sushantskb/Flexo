import { withBunnyMigrationGuard } from "@/lib/withBunnyMigrationGuard";
import prismadb from "@/lib/prismadb";
import { draftId } from "@/lib/adminDrafts";
import { getBunnyConfig } from "@/lib/bunnyConfig";
import serverAuth from "@/lib/serverAuth";
import axios from "axios";
import crypto from "crypto";
import { NextApiRequest, NextApiResponse } from "next";

async function handler(
    req: NextApiRequest,
    res: NextApiResponse
) {
    try {
        if (req.method !== "POST") {
            return res.status(405).end();
        }

        const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
        if (!title) return res.status(400).json({ error: "Choose a video with a valid filename." });
        const { currentUser } = await serverAuth(req);

        const { libraryId, apiKey } = await getBunnyConfig();

        const scope = typeof req.body.scope === "string" ? req.body.scope : "series:new";
        draftId(currentUser.id, scope);
        const file = req.body.file;
        if (!file || typeof file.name !== "string" || !Number.isFinite(file.size) || file.size <= 0 || !Number.isFinite(file.lastModified)) return res.status(400).json({ error: "Select a valid local video file." });
        const fingerprint = crypto.createHash("sha256").update(JSON.stringify([file.name, file.size, file.lastModified])).digest("hex");
        let previous = await prismadb.adminUpload.findFirst({ where: { ownerId: currentUser.id, scope, fingerprint, libraryId } });
        if (previous) {
          const existingVideo = await axios.get(`https://video.bunnycdn.com/library/${libraryId}/videos/${previous.id}`, {
            headers: { AccessKey: apiKey }, timeout: 10000, validateStatus: () => true,
          });
          if (existingVideo.status === 404) {
            // A deleted remote video cannot accept a signed TUS upload. Remove
            // only its stale checkpoint, then authorize a fresh video below.
            await prismadb.adminUpload.deleteMany({ where: { id: previous.id, ownerId: currentUser.id, scope, fingerprint, libraryId } });
            previous = null;
          } else if (existingVideo.status < 200 || existingVideo.status >= 300) {
            return res.status(502).json({ error: "Could not verify the saved video upload. Your checkpoint is retained; retry shortly." });
          }
        }
        let videoId = previous?.id;
        if (!videoId) {
          const videoResponse = await axios.post(`https://video.bunnycdn.com/library/${libraryId}/videos`, { title }, { headers: { AccessKey: apiKey, "Content-Type": "application/json" } });
          videoId = videoResponse.data.guid;
          if (typeof videoId !== "string") throw new Error("Bunny did not return a video ID.");
          await prismadb.adminUpload.create({ data: { id: videoId, ownerId: currentUser.id, scope, fingerprint, libraryId } });
        }

        // A new direct upload replaces this slot's prior completed background
        // result. Keep its video, but stop restoring it over the newer draft ID.
        const slot = req.body.slot;
        if (typeof slot === "string" && slot.length > 0 && slot.length <= 160) {
          await prismadb.stagedUpload.updateMany({ where: { ownerId: currentUser.id, scope, slot, state: "ready" }, data: { slot: `retired:${slot}` } });
        }

        const expires = Math.floor(Date.now() / 1000) + 86400;

        const signature = crypto
            .createHash("sha256")
            .update(libraryId + apiKey + expires + videoId)
            .digest("hex");

        let uploadedBytes = previous?.completed ? file.size : 0;
        let uploadUrl = previous?.uploadUrl || undefined;
        if (uploadUrl && !previous?.completed) {
          const head = await axios.head(uploadUrl, {
            headers: { AuthorizationSignature: signature, AuthorizationExpire: String(expires), VideoId: videoId, LibraryId: libraryId, "Tus-Resumable": "1.0.0" },
            timeout: 10000, validateStatus: () => true,
          });
          if (head.status === 404 || head.status === 410) {
            uploadUrl = undefined;
            await prismadb.adminUpload.update({ where: { id: videoId }, data: { uploadUrl: null } });
          } else if (head.status >= 200 && head.status < 300) {
            const offset = Number(head.headers["upload-offset"]);
            if (Number.isFinite(offset) && offset >= 0 && offset <= file.size) uploadedBytes = offset;
          } else return res.status(502).json({ error: `The video server could not resume the saved upload (HTTP ${head.status}). Your saved chunks have been kept.` });
        }
        return res.json({
            videoId,
            transport: process.env.VIDEO_UPLOAD_TRANSPORT === "browser" ? "browser" : "relay",
            uploadUrl,
            uploadedBytes,
            completed: previous?.completed || false,
            libraryId,
            signature,
            expires,
        });
    } catch (error: any) {
        if (error?.message === "Not signed in") return res.status(401).json({ error: "Your session expired. Sign in again to upload videos." });
        if (error?.message === "Not authorized") return res.status(403).json({ error: "Admin access is required to upload videos." });
        const providerMessage = error?.response?.data?.Message || error?.response?.data?.message;
        console.error("Upload initialization failed:", { status: error?.response?.status, message: providerMessage || error?.message });
        return res.status(502).json({
            error: "Could not initialize the video upload. Check the video server settings.",
        });
    }
}

export default withBunnyMigrationGuard(handler);
