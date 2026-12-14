// B2's free allowance is decimal GB, shared by the entire account.
export const STAGING_LIMIT = 10_000_000_000;
export const STAGING_PART_SIZE = 64 * 1024 * 1024;
export function useTemporaryStorage(size: number) {
  return Number.isSafeInteger(size) && size > 0 && size <= STAGING_LIMIT;
}
export function newTitleScope(kind: "movie" | "series", id?: unknown) {
  if (id === undefined) return `${kind}:new`;
  if (typeof id !== "string" || !/^[a-f\d-]{36}$/i.test(id))
    throw new Error("Invalid draft link.");
  return `${kind}:new:${id}`;
}
export function isNewTitleScope(scope: string, kind?: "movie" | "series") {
  return new RegExp(
    `^${kind || "(movie|series)"}:new(?::[a-f\\d-]{36})?$`,
    "i",
  ).test(scope);
}
