import type { NextApiRequest, NextApiResponse } from "next";
import https from "https";
import crypto from "crypto";
import { Transform } from "stream";
import prismadb from "@/lib/prismadb";
import serverAuth from "@/lib/serverAuth";
import { getBunnyConfig } from "@/lib/bunnyConfig";

// Stream bounded chunks without parsing or buffering the video in memory.
export const config = { api: { bodyParser: false }, maxDuration: 120 };
const sessionPattern = /^https:\/\/video\.bunnycdn\.com\/tusupload\/[a-f\d-]+$/i;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (!["POST", "HEAD", "PATCH"].includes(req.method || "")) return res.status(405).end();
  try {
    const { currentUser } = await serverAuth(req);
    if (currentUser.role !== "admin") return res.status(403).end();
    const videoId = typeof req.query.videoId === "string" ? req.query.videoId : "";
    const upload = await prismadb.adminUpload.findFirst({ where: { id: videoId, ownerId: currentUser.id } });
    if (!upload) return res.status(404).end();
    const active = await getBunnyConfig();
    if (upload.libraryId !== active.libraryId) return res.status(409).end("The active video library changed. Reselect the file to resume.");
    if (upload.uploadUrl && !sessionPattern.test(upload.uploadUrl)) return res.status(400).end();
    if (req.method !== "POST" && !upload.uploadUrl) return res.status(404).end();
    const localUrl = `/api/admin/tus/${videoId}`;
    if (req.method === "POST" && upload.uploadUrl) {
      res.setHeader("Location", localUrl);
      res.setHeader("Tus-Resumable", "1.0.0");
      return res.status(201).end();
    }
    const length = Number(req.headers["content-length"] || 0);
    if (!Number.isSafeInteger(length) || length < 0 || length > 2 * 1024 * 1024) return res.status(413).end("Video chunks must be 2 MiB or smaller.");
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const signature = crypto.createHash("sha256").update(active.libraryId + active.apiKey + expires + videoId).digest("hex");
    const headers: Record<string, string> = {
      AuthorizationSignature: signature, AuthorizationExpire: String(expires), VideoId: videoId, LibraryId: active.libraryId, "Tus-Resumable": "1.0.0",
    };
    for (const name of ["upload-offset", "upload-length", "upload-metadata", "content-type", "content-length"]) {
      const value = req.headers[name];
      if (typeof value === "string") headers[name] = value;
    }
    await new Promise<void>((resolve) => {
      const upstream = https.request(req.method === "POST" ? "https://video.bunnycdn.com/tusupload" : upload.uploadUrl!, {
        method: req.method, headers, timeout: 90000,
      }, (response) => {
        void (async () => {
          const status = response.statusCode || 502;
          if (req.method === "POST" && status === 201) {
            response.resume();
            const location = response.headers.location;
            const savedUrl = location ? new URL(location, "https://video.bunnycdn.com/tusupload").href : "";
            if (!sessionPattern.test(savedUrl)) throw new Error("Invalid provider upload location");
            await prismadb.adminUpload.update({ where: { id: videoId }, data: { uploadUrl: savedUrl } });
            res.setHeader("Location", localUrl);
            res.setHeader("Tus-Resumable", "1.0.0");
            res.status(201).end(); resolve(); return;
          }
          if (req.method === "HEAD" && [404, 410].includes(status)) {
            await prismadb.adminUpload.update({ where: { id: videoId }, data: { uploadUrl: null } });
          }
          for (const name of ["tus-resumable", "upload-offset", "upload-length", "upload-expires", "retry-after", "content-type"]) {
            const value = response.headers[name];
            if (value !== undefined) res.setHeader(name, value);
          }
          res.status(status);
          response.on("end", resolve);
          response.on("error", () => { if (!res.writableEnded) res.destroy(); resolve(); });
          response.pipe(res);
        })().catch(() => {
          response.resume();
          if (!res.headersSent) res.status(503).end("Upload checkpoint could not be saved. Retry the upload.");
          else res.destroy();
          resolve();
        });
      });
      upstream.on("timeout", () => upstream.destroy(new Error("Upload connection timed out")));
      upstream.on("error", () => {
        if (!res.headersSent) res.status(502).end("Connection to the video server interrupted. Retry to resume saved chunks.");
        else if (!res.writableEnded) res.destroy();
        resolve();
      });
      req.on("aborted", () => { upstream.destroy(); resolve(); });
      res.on("close", () => { if (!res.writableEnded) upstream.destroy(); resolve(); });
      if (req.method === "PATCH") {
        let received = 0;
        const bounded = new Transform({ transform(chunk, _encoding, callback) {
          received += chunk.length;
          if (received > 2 * 1024 * 1024) callback(new Error("Upload chunk too large"));
          else callback(null, chunk);
        } });
        bounded.on("error", () => { upstream.destroy(); if (!res.headersSent) res.status(413).end("Video chunks must be 2 MiB or smaller."); resolve(); });
        req.pipe(bounded).pipe(upstream);
      } else upstream.end();
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!res.headersSent) res.status(message === "Not signed in" ? 401 : message === "Not authorized" ? 403 : 503).end("Could not open the saved upload session. Retry after signing in.");
  }
}
