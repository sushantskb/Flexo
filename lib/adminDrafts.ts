import crypto from "crypto";
import { Prisma } from "@prisma/client";
import prismadb from "@/lib/prismadb";

export class DraftError extends Error {
  constructor(message: string, public status = 409) { super(message); }
}
export function draftId(ownerId: string, scope: string) {
  if (!/^(series|movie):(new|[a-f\d]{24})(?::[a-zA-Z\d:_-]{1,150})?$/.test(scope)) throw new DraftError("Invalid draft scope.", 400);
  return crypto.createHash("sha256").update(`${ownerId}:${scope}`).digest("hex");
}
export async function publishDraft<T extends { id: string }>(ownerId: string, scope: string, receipt: { revision?: number; generation?: string } | undefined, operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<{ id: string }> {
  if (!receipt?.generation || !Number.isInteger(receipt.revision)) throw new DraftError("Wait for the server draft to finish saving before publishing.", 400);
  const id = draftId(ownerId, scope);
  return prismadb.$transaction(async (tx) => {
    const draft = await tx.adminDraft.findUnique({ where: { id } });
    if (!draft || draft.ownerId !== ownerId || draft.generation !== receipt.generation) throw new DraftError("This draft changed. Reload it before publishing.");
    if (draft.publishedId) return { id: draft.publishedId };
    if (draft.revision !== receipt.revision) throw new DraftError("A newer draft exists. Reload it before publishing.");
    const children = await tx.adminDraft.findMany({ where: { ownerId, scope: { startsWith: `${scope}:` }, publishedId: null } });
    const unfinished = children.some((child) => {
      const data = child.data as Record<string, any>;
      return (Array.isArray(data.files) && data.files.length > 0) || (typeof data.metadataText === "string" && data.metadataText.trim()) || (Array.isArray(data.rows) && data.rows.some((row: any) => row.title || row.duration || row.videoId));
    });
    if (unfinished) throw new DraftError("Add the queued uploads to the draft, or clear that upload panel, before publishing.", 400);
    const record = await operation(tx);
    if (scope.endsWith(":new")) {
      await tx.adminUpload.updateMany({ where: { ownerId, scope }, data: { scope: `${scope.split(":")[0]}:${record.id}` } });
    }
    await tx.adminDraft.update({ where: { id }, data: { publishedId: record.id, revision: { increment: 1 } } });
    return { id: record.id };
  }, { maxWait: 10000, timeout: 60000 });
}
