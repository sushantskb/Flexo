import { isNewTitleScope } from "@/lib/uploadPolicy";
import crypto from "crypto";
import { Prisma } from "@prisma/client";
import prismadb from "@/lib/prismadb";

export class DraftError extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}
export function draftId(ownerId: string, scope: string) {
  if (
    !/^(series|movie):(new|[a-f\d]{24})(?::[a-zA-Z\d:_-]{1,150})?$/.test(scope)
  )
    throw new DraftError("Invalid draft scope.", 400);
  return crypto
    .createHash("sha256")
    .update(`${ownerId}:${scope}`)
    .digest("hex");
}
export async function publishDraft<T extends { id: string }>(
  ownerId: string,
  scope: string,
  receipt: { revision?: number; generation?: string } | undefined,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<{ id: string }> {
  if (!receipt?.generation || !Number.isInteger(receipt.revision))
    throw new DraftError(
      "Wait for the server draft to finish saving before publishing.",
      400,
    );
  const id = draftId(ownerId, scope);
  return prismadb.$transaction(
    async (tx) => {
      const draft = await tx.adminDraft.findUnique({ where: { id } });
      if (
        !draft ||
        draft.ownerId !== ownerId ||
        draft.generation !== receipt.generation
      )
        throw new DraftError(
          "This draft changed. Reload it before publishing.",
        );
      if (draft.publishedId) return { id: draft.publishedId };
      if (draft.revision !== receipt.revision)
        throw new DraftError(
          "A newer draft exists. Reload it before publishing.",
        );
      const children = await tx.adminDraft.findMany({
        where: {
          ownerId,
          scope: { startsWith: `${scope}:` },
          publishedId: null,
        },
      });
      const parent = draft.data as Record<string, any>;
      const mappedVideos = new Set<string>(
        (Array.isArray(parent.seasons) ? parent.seasons : []).flatMap(
          (season: any) =>
            (Array.isArray(season.episodes) ? season.episodes : [])
              .map((episode: any) => episode.videoId)
              .filter(Boolean),
        ),
      );
      const unfinished = children.some((child) => {
        // The legacy :new workspace must not treat independent UUID drafts as
        // its child upload panels.
        if (
          scope.endsWith(":new") &&
          /^[a-f\d-]{36}(?::|$)/i.test(child.scope.slice(scope.length + 1))
        )
          return false;
        const data = child.data as Record<string, any>;
        // A completed batch can survive a failed panel cleanup. Its videos are
        // already durable in the parent draft; do not require another mapping.
        if (
          child.scope === `${scope}:bulk` &&
          Array.isArray(data.files) &&
          data.files.length > 0
        ) {
          const allMapped = data.files.every(
            (file: any) =>
              file.status === "done" &&
              file.videoId &&
              mappedVideos.has(file.videoId),
          );
          const identifiers = new Set(
            data.files.map((file: any) => file.normalizedIdentifier),
          );
          const lines =
            typeof data.metadataText === "string"
              ? data.metadataText
                  .split(/\r?\n/)
                  .filter((line: string) => line.trim())
              : [];
          const allLinesMapped = lines.every((line: string) => {
            const match = line.match(/[eE](\d+)/);
            return match && identifiers.has(`E${Number(match[1])}`);
          });
          if (
            allMapped &&
            allLinesMapped &&
            !(Array.isArray(data.rows) && data.rows.length)
          )
            return false;
        }
        return (
          (Array.isArray(data.files) && data.files.length > 0) ||
          (typeof data.metadataText === "string" && data.metadataText.trim()) ||
          (Array.isArray(data.rows) &&
            data.rows.some(
              (row: any) => row.title || row.duration || row.videoId,
            ))
        );
      });
      if (unfinished)
        throw new DraftError(
          "Add the queued uploads to the draft, or clear that upload panel, before publishing.",
          400,
        );
      const pendingTransfer = await tx.stagedUpload.findFirst({
        where: {
          ownerId,
          scope,
          state: { notIn: ["ready", "cancelled", "expired"] },
        },
      });
      if (pendingTransfer)
        throw new DraftError(
          "A video is still uploading or processing. Finish or discard that upload before publishing.",
          400,
        );
      const record = await operation(tx);
      if (isNewTitleScope(scope)) {
        await tx.stagedUpload.updateMany({
          where: { ownerId, scope },
          data: { scope: `${scope.split(":")[0]}:${record.id}` },
        });
        await tx.adminUpload.updateMany({
          where: { ownerId, scope },
          data: { scope: `${scope.split(":")[0]}:${record.id}` },
        });
      }
      await tx.adminDraft.update({
        where: { id },
        data: { publishedId: record.id, revision: { increment: 1 } },
      });
      return { id: record.id };
    },
    { maxWait: 10000, timeout: 60000 },
  );
}
