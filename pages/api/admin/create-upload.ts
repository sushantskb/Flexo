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

        const { title } = req.body;
        await serverAuth(req);

        const libraryId = process.env.BUNNY_LIBRARY_ID!.trim();
        const apiKey = process.env.BUNNY_API_KEY!.trim();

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
        console.error("Upload initialization failed:", error);
        res.status(500).json({ 
            error: error?.response?.data?.message || error?.message || "Failed to initialize upload" 
        });
    }
}
