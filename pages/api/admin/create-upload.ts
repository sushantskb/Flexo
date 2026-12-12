import serverAuth from "@/lib/serverAuth";
import axios from "axios";
import crypto from "crypto";
import { NextApiRequest, NextApiResponse } from "next";

export default async function handler(
    req: NextApiRequest,
    res: NextApiResponse
) {
    try {
        if (req.method !== "POST") {
            return res.status(405).end();
        }

        const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
        if (!title) return res.status(400).json({ error: "Choose a video with a valid filename." });
        await serverAuth(req);

        const libraryId = process.env.BUNNY_LIBRARY_ID?.trim();
        const apiKey = process.env.BUNNY_API_KEY?.trim();
        if (!libraryId || !apiKey) {
            return res.status(503).json({ error: "Video upload is not configured on this server. Restart the server after updating its environment." });
        }

        const videoResponse = await axios.post(
            `https://video.bunnycdn.com/library/${libraryId}/videos`,
            { title },
            {
                headers: {
                    AccessKey: apiKey,
                    "Content-Type": "application/json",
                },
            }
        );

        const videoId = videoResponse.data.guid;

        const expires = Math.floor(Date.now() / 1000) + 3600;

        const signature = crypto
            .createHash("sha256")
            .update(libraryId + apiKey + expires + videoId)
            .digest("hex");

        return res.json({
            videoId,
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
            error: providerMessage ? `Video service rejected the upload: ${providerMessage}` : "Could not initialize the video upload. Check the server log and Bunny credentials.",
        });
    }
}
