import type { NextApiRequest, NextApiResponse } from "next";
import serverAuth from "@/lib/serverAuth";
import prismadb from "@/lib/prismadb";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "PATCH") return res.status(405).end();
  try {
    const { currentUser } = await serverAuth(req);
    if (currentUser.role !== "admin") return res.status(403).end();
    const { videoId, uploadUrl, completed } = req.body ?? {};
    if (typeof videoId !== "string") return res.status(400).end();
    const record = await prismadb.adminUpload.findFirst({ where: { id: videoId, ownerId: currentUser.id } });
    if (!record) return res.status(404).json({ message: "Upload session not found." });
    if (uploadUrl !== undefined && (typeof uploadUrl !== "string" || !/^https:\/\/video\.bunnycdn\.com\/tusupload\/[a-f\d-]+$/i.test(uploadUrl))) return res.status(400).json({ message: "Invalid upload session URL." });
    await prismadb.adminUpload.update({ where: { id: record.id }, data: { ...(uploadUrl ? { uploadUrl } : {}), ...(completed === true ? { completed: true } : {}) } });
    return res.json({ saved: true });
  } catch {
    return res.status(500).json({ message: "Could not save the upload checkpoint. Retry to resume." });
  }
}
