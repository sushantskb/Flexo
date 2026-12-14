import type { NextApiRequest, NextApiResponse } from "next";
import serverAuth from "@/lib/serverAuth";
import prismadb from "@/lib/prismadb";
import { isNewTitleScope } from "@/lib/uploadPolicy";
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).end();
  try {
    const { currentUser } = await serverAuth(req);
    const kind = req.query.kind;
    if (kind !== "movie" && kind !== "series") return res.status(400).end();
    const rows = await prismadb.adminDraft.findMany({
      where: {
        ownerId: currentUser.id,
        scope: { startsWith: `${kind}:new` },
        publishedId: null,
      },
      orderBy: { updatedAt: "desc" },
    });
    const uploads = await prismadb.stagedUpload.findMany({
      where: {
        ownerId: currentUser.id,
        scope: { startsWith: `${kind}:new` },
        state: { notIn: ["cancelled", "expired"] },
      },
      orderBy: { updatedAt: "desc" },
      select: { scope: true, updatedAt: true, state: true },
    });
    const scopes = new Set(rows.map((row) => row.scope));
    const recovered = uploads
      .filter(
        (job) => isNewTitleScope(job.scope, kind) && !scopes.has(job.scope),
      )
      .filter(
        (job, index, all) =>
          all.findIndex((other) => other.scope === job.scope) === index,
      )
      .map((job) => ({
        scope: job.scope,
        data: {} as any,
        updatedAt: job.updatedAt,
      }));
    return res.json(
      [...rows, ...recovered]
        .filter((row) => isNewTitleScope(row.scope, kind))
        .map((row) => {
          const data = row.data as any;
          const id = row.scope.split(":")[2];
          return {
            scope: row.scope,
            title:
              (kind === "series" ? data.form?.title : data.title) ||
              `Untitled ${kind}`,
            updatedAt: row.updatedAt,
            href: `/admin/add-${kind === "movie" ? "movies" : "series"}${id ? `?draft=${id}` : ""}`,
          };
        }),
    );
  } catch {
    return res.status(401).json({ message: "Sign in to view your drafts." });
  }
}
