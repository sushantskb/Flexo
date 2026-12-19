"use client";
import { newTitleScope } from "@/lib/uploadPolicy";
import { useState, useEffect, type FormEvent } from "react";
import axios from "axios";
import { useRouter } from "next/router";
import { Film } from "lucide-react";
import { useCatalogueRefresh } from "@/hooks/useCatalogueRefresh";
import useGetRegions from "@/hooks/useRegions";
import { useServerDraft, flushDraftScope } from "@/hooks/useServerDraft";
import { useToast } from "@/components/Toast";
import {
  UploadDraftScope,
  UploadDraftReady,
} from "@/components/UploadDraftScope";
import VideoUploader from "@/components/VideoUploader";
import ImageUploader from "@/components/ImageUploader";
import CatalogueMetadataFields from "@/components/CatalogueMetadataFields";
import CatalogueCreateLayout, {
  CreateSection,
  CreateField,
  MediaSlot,
  type PublishCheck,
} from "@/components/studio/CatalogueCreateLayout";
import { emptyCatalogueMetadata } from "@/lib/catalogueMetadata";

const emptyForm = {
  title: "",
  description: "",
  videoId: "",
  thumbnailUrl: "",
  trailerId: "",
  genre: "",
  duration: "",
  regionId: "",
  metadata: emptyCatalogueMetadata(),
};
export default function AdminMoviesPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Router readiness may differ between SSR and the first client render.
  // Wait for hydration before choosing the independent draft workspace.
  if (!mounted || !router.isReady) return null;
  let scope: string;
  try {
    scope = newTitleScope("movie", router.query.draft);
  } catch {
    return (
      <p role="alert" className="admin-page">
        Invalid draft link. Open the catalogue to start again.
      </p>
    );
  }
  return <MovieWorkspace key={scope} draftScope={scope} />;
}
function MovieWorkspace({ draftScope }: { draftScope: string }) {
  const router = useRouter();
  const { data: regionsData } = useGetRegions();
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [publishError, setPublishError] = useState("");
  const toast = useToast();
  const refreshCatalogue = useCatalogueRefresh();
  const draft = useServerDraft(draftScope, form, (saved) =>
    setForm({
      ...emptyForm,
      ...saved,
      metadata: { ...emptyCatalogueMetadata(), ...saved.metadata },
    }),
  );
  const checks: PublishCheck[] = [
    {
      label: "Story & synopsis",
      hint: "Add a title and description",
      done: !!form.title.trim() && !!form.description.trim(),
      section: "movie-story",
    },
    {
      label: "Discovery details",
      hint: "Choose genre, runtime and region",
      done: !!form.genre.trim() && !!form.duration.trim() && !!form.regionId,
      section: "movie-story",
    },
    {
      label: "Movie video",
      hint: "Finish uploading the main feature",
      done: !!form.videoId,
      section: "movie-media",
    },
    {
      label: "Landscape backdrop",
      hint: "Add the required backdrop image",
      done: !!form.thumbnailUrl,
      section: "movie-media",
    },
  ];
  const handlePublish = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPublishError("");
    const missing = checks.filter((item) => !item.done);
    if (missing.length) {
      setPublishError(missing.map((item) => item.hint).join(". ") + ".");
      document
        .getElementById(missing[0].section)
        ?.scrollIntoView({ block: "start" });
      return;
    }
    setSaving(true);
    try {
      await flushDraftScope(draftScope);
      const receipt = await draft.flush();
      const response = await axios.post("/api/admin/movie", {
        ...form,
        draft: { ...receipt, scope: draftScope },
      });
      if (response.status === 201) {
        toast.success("Movie published successfully!");
        draft.stop();
        await refreshCatalogue();
        void router.push("/admin/movies");
      }
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || "Could not publish movie."
        : error instanceof Error
          ? error.message
          : "Could not publish movie.";
      setPublishError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <UploadDraftScope.Provider value={draftScope}>
      <UploadDraftReady.Provider value={draft.ready}>
        <CatalogueCreateLayout
          kind="movie"
          title={form.title}
          description={form.description}
          genre={form.genre}
          posterUrl={form.metadata.posterUrl}
          backdropUrl={form.thumbnailUrl}
          checklist={checks}
          draft={draft}
          saving={saving}
          error={publishError}
          onSubmit={handlePublish}
          summary={form.duration || "Feature film"}
          sections={[
            {
              id: "movie-story",
              title: "The story",
              subtitle: "Title & discovery",
            },
            {
              id: "movie-media",
              title: "Media & artwork",
              subtitle: "Video & first impressions",
            },
            {
              id: "movie-details",
              title: "Finishing touches",
              subtitle: "Optional details",
            },
          ]}
        >
          <CreateSection
            id="movie-story"
            number="01"
            title="Tell the story"
            description="The essentials that help viewers discover your film. Fields marked * are required."
          >
            <CreateField id="movie-title" label="Movie title" required>
              <input
                id="movie-title"
                required
                placeholder="What’s your film called?"
                value={form.title}
                onChange={(event) =>
                  setForm({ ...form, title: event.target.value })
                }
              />
            </CreateField>
            <CreateField
              id="movie-description"
              label="Synopsis"
              required
              hint="Set up the story and give viewers a reason to press play."
            >
              <textarea
                id="movie-description"
                required
                rows={4}
                placeholder="A short introduction to the world, characters, and story…"
                value={form.description}
                onChange={(event) =>
                  setForm({ ...form, description: event.target.value })
                }
              />
            </CreateField>
            <div className="create-fields-row">
              <CreateField
                id="movie-genre"
                label="Genres"
                required
                hint="Separate multiple genres with commas."
              >
                <input
                  id="movie-genre"
                  required
                  placeholder="Adventure, Drama"
                  value={form.genre}
                  onChange={(event) =>
                    setForm({ ...form, genre: event.target.value })
                  }
                />
              </CreateField>
              <CreateField
                id="movie-duration"
                label="Runtime"
                required
                hint="Use hours and minutes, for example 2h 15m."
              >
                <input
                  id="movie-duration"
                  required
                  placeholder="2h 15m"
                  value={form.duration}
                  onChange={(event) =>
                    setForm({ ...form, duration: event.target.value })
                  }
                />
              </CreateField>
            </div>
            <CreateField
              id="movie-region"
              label="Catalogue region"
              required
              hint="Choose the collection where viewers will find this film."
            >
              <select
                id="movie-region"
                required
                value={form.regionId}
                onChange={(event) =>
                  setForm({ ...form, regionId: event.target.value })
                }
              >
                <option value="">Choose a region</option>
                {regionsData?.map(
                  ({ id, region }: { id: string; region: string }) => (
                    <option key={id} value={id}>
                      {region}
                    </option>
                  ),
                )}
              </select>
            </CreateField>
          </CreateSection>
          <CreateSection
            id="movie-media"
            number="02"
            title="Set the first impression"
            description="Upload the feature, then give it artwork that feels like the film."
          >
            <div className="create-feature-upload">
              <span className="create-feature-icon">
                <Film size={23} />
              </span>
              <div>
                <h3>
                  Main feature <span className="create-required">*</span>
                </h3>
                <p>
                  The full movie viewers will watch. Upload progress is saved
                  for recovery.
                </p>
              </div>
              <MediaSlot
                title="Movie video"
                hint="Choose your video file. If interrupted, reselect the same file to resume."
                linked={!!form.videoId}
              >
                <VideoUploader
                  slot="feature"
                  label={
                    form.videoId ? "Replace movie video" : "Upload movie video"
                  }
                  onSuccess={(videoId) =>
                    setForm((previous) => ({ ...previous, videoId }))
                  }
                />
              </MediaSlot>
            </div>
            <div className="create-media-grid">
              <MediaSlot
                title="Landscape backdrop *"
                hint="Wide artwork for the title’s hero section. Recommended ratio: 16:9."
                linked={!!form.thumbnailUrl}
                preview={form.thumbnailUrl}
              >
                <ImageUploader
                  label={
                    form.thumbnailUrl ? "Replace backdrop" : "Choose a backdrop"
                  }
                  onSuccess={(thumbnailUrl) =>
                    setForm((previous) => ({ ...previous, thumbnailUrl }))
                  }
                />
              </MediaSlot>
              <MediaSlot
                title="Portrait poster"
                hint="Optional. Used on catalogue cards. Recommended ratio: 2:3."
                linked={!!form.metadata.posterUrl}
                preview={form.metadata.posterUrl}
              >
                <ImageUploader
                  label={
                    form.metadata.posterUrl
                      ? "Replace poster"
                      : "Choose a poster"
                  }
                  onSuccess={(posterUrl) =>
                    setForm((previous) => ({
                      ...previous,
                      metadata: { ...previous.metadata, posterUrl },
                    }))
                  }
                />
              </MediaSlot>
            </div>
            <MediaSlot
              title="Trailer"
              hint="Optional. Give viewers a preview before the feature begins."
              linked={!!form.trailerId}
            >
              <VideoUploader
                slot="trailer"
                label={
                  form.trailerId
                    ? "Replace movie trailer"
                    : "Upload movie trailer"
                }
                onSuccess={(trailerId) =>
                  setForm((previous) => ({ ...previous, trailerId }))
                }
              />
            </MediaSlot>
          </CreateSection>
          <div id="movie-details" className="create-finishing">
            <div className="create-finishing-heading">
              <span>03</span>
              <div>
                <h2>Make it your own</h2>
                <p>
                  Add release information, credits and bonus content when you’re
                  ready.
                </p>
              </div>
              <span className="create-optional-tag">Optional</span>
            </div>
            <CatalogueMetadataFields onTextImport={(text) => setForm(previous => ({ ...previous,
              ...Object.fromEntries(Object.entries(text).filter(([key, value]) => value && key in previous && !previous[key as keyof typeof previous]))
            }))}
              kind="movie"
              value={form.metadata}
              update={(update) =>
                setForm((previous) => ({
                  ...previous,
                  metadata: update(previous.metadata),
                }))
              }
              collapsible
              showPoster={false}
            />
          </div>
        </CatalogueCreateLayout>
      </UploadDraftReady.Provider>
    </UploadDraftScope.Provider>
  );
}
