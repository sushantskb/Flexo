import { metadataFromRecord } from "@/lib/catalogueMetadata";

export const seriesEditorForm = (data: Record<string, any>) => ({
  title: data.title || "",
  description: data.description || "",
  genre: data.genre || "",
  regionId: data.regionId || "",
  trailerId: "",
  thumbnailUrl: data.thumbnailUrl || "",
  metadata: metadataFromRecord(data),
});
export const movieEditorForm = (data: Record<string, any>) => ({
  ...seriesEditorForm(data),
  duration: data.duration || "",
  videoId: "",
});
