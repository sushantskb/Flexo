import { adminOrigin } from "@/lib/adminOrigin";
import type { NextApiRequest, NextApiResponse } from "next";
import crypto from "crypto";
import prismadb from "@/lib/prismadb";
import serverAuth from "@/lib/serverAuth";
import { draftId, DraftError } from "@/lib/adminDrafts";

export const config = { api: { bodyParser: { sizeLimit: "2mb" } } };
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "PUT", "DELETE"].includes(req.method || "")) return res.status(405).end();
  try {
    const { currentUser } = await serverAuth(req);
    if (currentUser.role !== "admin") return res.status(403).json({ message: "Admin access required." });
    if (!prismadb.adminDraft) return res.status(503).json({ message: "Restart the admin server to load the new draft models." });
    const scope = typeof req.query.scope === "string" ? req.query.scope : "";
    const id = draftId(currentUser.id, scope);
    const existing = await prismadb.adminDraft.findUnique({ where: { id } });
    if (req.method === "GET") return res.json(existing ? { data: existing.publishedId ? null : existing.data, revision: existing.revision, generation: existing.generation, updatedAt: existing.updatedAt } : { data: null, revision: 0, generation: null });
    const { revision, generation: clientGeneration } = req.body ?? {};
    if (req.method === "DELETE" && !existing && req.body?.discardWorkspace !== true) return res.json({ data: null, revision: 0, generation: null });
    if (req.method === "DELETE" && clientGeneration && existing?.generation !== clientGeneration) throw new DraftError("A different draft now exists. Reload before clearing it.");
    if (!Number.isInteger(revision) || revision !== (existing?.revision ?? 0)) throw new DraftError("This draft was changed in another tab. Reload to use the latest saved version.");
    if (req.method === "DELETE") {
      if (req.body?.discardWorkspace === true) {
        const { discardDraftMedia } = await import("@/lib/discardDraftMedia");
        await discardDraftMedia(currentUser.id, scope);
      }
      if (existing) {
        const removed = await prismadb.adminDraft.deleteMany({ where: { id, ownerId: currentUser.id, revision } });
        if (!removed.count) throw new DraftError("The draft changed. Reload before clearing it.");
      }
      if (req.body?.discardWorkspace === true) {
      const children = await prismadb.adminDraft.findMany({ where: { ownerId: currentUser.id, scope: { startsWith: `${scope}:` } }, select: { id: true, scope: true } });
      const ownedChildren = children.filter(child => !(scope.endsWith(":new") && /^[a-f\d-]{36}(?::|$)/i.test(child.scope.slice(scope.length + 1))));
      await prismadb.adminDraft.deleteMany({ where: { ownerId: currentUser.id, id: { in: ownedChildren.map(child => child.id) } } });
      await prismadb.adminUpload.deleteMany({ where: { ownerId: currentUser.id, scope } });
      await prismadb.stagedUpload.updateMany({ where: { ownerId: currentUser.id, scope }, data: { slot: "discarded", scope: `discarded:${scope}` } });
      }
      return res.json({ data: null, revision: 0, generation: null });
    }
    const data = req.body.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new DraftError("Draft data must be an object.", 400);
    if (JSON.stringify(data).length > 1800000) throw new DraftError("This draft is too large to save.", 413);
    const generation = existing && !existing.publishedId ? existing.generation : crypto.randomUUID();
    if (existing) {
      const changed = await prismadb.adminDraft.updateMany({ where: { id, ownerId: currentUser.id, revision }, data: { data, generation, publishedId: null, revision: { increment: 1 } } });
      if (!changed.count) throw new DraftError("The draft changed while saving. Reload before continuing.");
    } else await prismadb.adminDraft.create({ data: { id, ownerId: currentUser.id, scope, data, revision: 1, generation, publishedId: null } });
    // Final metadata or video-ID persistence may happen after video polling stops.
    try {
      const { notifyPublishReady } = await import("@/lib/publishNotifications");
      await notifyPublishReady(currentUser.id, scope, adminOrigin(req));
    } catch (error) {
      console.error("Draft readiness email failed", { message: error instanceof Error ? error.message : "Unknown error" });
    }
    return res.json({ revision: revision + 1, generation, updatedAt: new Date() });
  } catch (error) {
    if (error instanceof DraftError) return res.status(error.status).json({ message: error.message });
    if (error instanceof Error && ["Not signed in", "Not authorized"].includes(error.message)) return res.status(401).json({ message: "Sign in as an admin to save drafts." });
    if ((error as { code?: string })?.code === "P2002") return res.status(409).json({ message: "Another tab saved this draft first. Reload to continue." });
    return res.status(500).json({ message: req.method === "DELETE" ? "Cloud cleanup failed. Draft retained. Restart admin after the Prisma update, then retry." : "Could not save the server draft. Keep this page open and retry." });
  }
}
