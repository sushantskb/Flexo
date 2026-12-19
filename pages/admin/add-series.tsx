"use client";
import { newTitleScope } from "@/lib/uploadPolicy";
import { useCatalogueRefresh } from "@/hooks/useCatalogueRefresh";

import React, { useState, useRef, useEffect } from "react";
import axios from "axios";
import {
  Plus,
  Layers,
  ListVideo,
  Files,
  Check,
  ChevronDown,
  Tv,
} from "lucide-react";
import { useToast } from "@/components/Toast";
import { useServerDraft, flushDraftScope } from "@/hooks/useServerDraft";
import {
  UploadDraftScope,
  UploadDraftReady,
} from "@/components/UploadDraftScope";
import { useRouter } from "next/router";

import useGetRegions from "@/hooks/useRegions";
import useCurrentUser from "@/hooks/useCurrentUser";
import type {
  SeriesEpisode,
  SeriesSeason,
  SeriesFormData,
} from "@/zustand/useSeriesStore";
import VideoUploader from "@/components/VideoUploader";
import ImageUploader from "@/components/ImageUploader";
import BulkUploadTab from "@/components/BulkUploadTab";
import CatalogueMetadataFields from "@/components/CatalogueMetadataFields";
import {
  normalizeSeriesDraft,
  mergeMappedEpisodes,
  seriesDraftErrors,
} from "@/lib/seriesDraft";
import { emptyCatalogueMetadata } from "@/lib/catalogueMetadata";
import CatalogueCreateLayout, {
  CreateSection,
  CreateField,
  MediaSlot,
  type PublishCheck,
} from "@/components/studio/CatalogueCreateLayout";

const emptyEpisode = (): SeriesEpisode => ({
  number: 1,
  title: "",
  videoId: "",
  duration: "",
});

const emptyForm: Omit<SeriesFormData, "seasons"> = {
  title: "",
  description: "",
  genre: "",
  regionId: "",
  trailerId: "",
  thumbnailUrl: "",
  metadata: emptyCatalogueMetadata(),
};

export default function AdminSeriesPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || !router.isReady) return null;
  let scope: string;
  try {
    scope = newTitleScope("series", router.query.draft);
  } catch {
    return (
      <p role="alert" className="admin-page">
        Invalid draft link. Open the catalogue to start again.
      </p>
    );
  }
  return <SeriesWorkspace key={scope} draftScope={scope} />;
}
function SeriesWorkspace({ draftScope }: { draftScope: string }) {
  const router = useRouter();
  const { data: currentUser } = useCurrentUser();
  const { data: regionsData } = useGetRegions();

  const [isPublishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");

  const toast = useToast();
  const refreshCatalogue = useCatalogueRefresh();

  const [form, setForm] = useState(emptyForm);
  const [seasons, setSeasons] = useState<SeriesSeason[]>([]);
  const [activeTab, setActiveTab] = useState<"manual" | "bulk">("manual");
  const draft = useServerDraft(
    draftScope,
    { form, seasons, activeTab },
    (saved) => {
      setForm({
        ...emptyForm,
        ...saved.form,
        metadata: { ...emptyCatalogueMetadata(), ...saved.form?.metadata },
      });
      setSeasons(normalizeSeriesDraft(saved.seasons || []));
      setActiveTab(saved.activeTab || "manual");
    },
  );

  const addSeason = () => {
    setSeasons((prev) => [
      ...prev,
      { number: prev.length + 1, episodes: [{ ...emptyEpisode() }] },
    ]);
  };

  const addEpisode = (sIdx: number) => {
    setSeasons((prev) => {
      const next = [...prev];
      next[sIdx] = {
        ...next[sIdx],
        episodes: [
          ...next[sIdx].episodes,
          { ...emptyEpisode(), number: next[sIdx].episodes.length + 1 },
        ],
      };
      return next;
    });
  };

  const updateEpisode = (
    sIdx: number,
    eIdx: number,
    data: Partial<SeriesEpisode>,
  ) => {
    setSeasons((prev) => {
      const next = [...prev];
      next[sIdx] = {
        ...next[sIdx],
        episodes: next[sIdx].episodes.map((ep, i) =>
          i === eIdx ? { ...ep, ...data } : ep,
        ),
      };
      return next;
    });
  };

  const handleSaveBulk = async (params: {
    isNewSeason: boolean;
    seasonNumber?: number;
    episodes: { title: string; videoId: string; duration: string }[];
  }) => {
    const next = mergeMappedEpisodes(seasons, params);
    setSeasons(next);
    setActiveTab("manual");
    await draft.flush({ form, seasons: next, activeTab: "manual" });
  };

  const handlePublish = async () => {
    setPublishError("");
    const missing = [
      !form.title.trim() && "Add a series title",
      !form.description.trim() && "Write a synopsis",
      !form.genre.trim() && "Add a genre",
      !form.regionId && "Choose a catalogue region",
      !form.trailerId && "Upload the required series trailer",
    ].filter(Boolean);
    if (missing.length) {
      setPublishError(missing.join(". ") + ".");
      document
        .getElementById(
          !form.title.trim() ||
            !form.description.trim() ||
            !form.genre.trim() ||
            !form.regionId
            ? "series-story"
            : "series-media",
        )
        ?.scrollIntoView({ block: "start" });
      return;
    }
    setPublishing(true);
    try {
      const readySeasons = normalizeSeriesDraft(seasons);
      const errors = seriesDraftErrors(readySeasons);
      if (errors.length) {
        setActiveTab("manual");
        requestAnimationFrame(() => {
          const seasonIndex = seasons.findIndex((season) =>
            season.episodes.some(
              (episode) =>
                !episode.title.trim() ||
                !episode.duration.trim() ||
                !episode.videoId,
            ),
          );
          const episodeIndex =
            seasonIndex < 0
              ? -1
              : seasons[seasonIndex].episodes.findIndex(
                  (episode) =>
                    !episode.title.trim() ||
                    !episode.duration.trim() ||
                    !episode.videoId,
                );
          const input = document.getElementById(
            `episode-${seasonIndex}-${episodeIndex}-title`,
          );
          let parent = input?.parentElement;
          while (parent) {
            if (parent instanceof HTMLDetailsElement) parent.open = true;
            parent = parent.parentElement;
          }
          (input || document.getElementById("series-episodes"))?.scrollIntoView(
            { block: "center" },
          );
        });
        throw new Error(errors[0]);
      }
      setSeasons(readySeasons);
      await flushDraftScope(draftScope);
      const receipt = await draft.flush({
        form,
        seasons: readySeasons,
        activeTab,
      });
      const response = await axios.post("/api/admin/series", {
        ...form,
        seasons: readySeasons,
        draft: { ...receipt, scope: draftScope },
      });
      if (response.status === 200 || response.status === 201) {
        toast.success("Series published successfully!");
        draft.stop();
        await refreshCatalogue();
        router.push("/admin/manage-series");
      }
    } catch (err) {
      const message = axios.isAxiosError(err)
        ? err.response?.data?.message ||
          "Error publishing series. Please try again."
        : err instanceof Error
          ? err.message
          : "Error publishing series. Please try again.";
      setPublishError(message);
      toast.error(message);
    } finally {
      setPublishing(false);
    }
  };

  const readySeasons = normalizeSeriesDraft(seasons);
  const episodeCount = readySeasons.reduce(
    (sum, season) => sum + season.episodes.length,
    0,
  );
  const readyEpisodes = readySeasons.reduce(
    (sum, season) =>
      sum +
      season.episodes.filter(
        (episode) =>
          episode.title.trim() && episode.duration.trim() && episode.videoId,
      ).length,
    0,
  );
  const checks: PublishCheck[] = [
    {
      label: "Story & synopsis",
      hint: "Add a title and description",
      done: !!form.title.trim() && !!form.description.trim(),
      section: "series-story",
    },
    {
      label: "Discovery details",
      hint: "Choose genres and a catalogue region",
      done: !!form.genre.trim() && !!form.regionId,
      section: "series-story",
    },
    {
      label: "Series trailer",
      hint: "Finish uploading the required trailer",
      done: !!form.trailerId,
      section: "series-media",
    },
    {
      label: "Seasons & episodes",
      hint: episodeCount
        ? `${episodeCount - readyEpisodes} episodes still need details or video`
        : "Add at least one complete episode",
      done: seriesDraftErrors(readySeasons).length === 0,
      section: "series-episodes",
    },
  ];
  return (
    <UploadDraftScope.Provider value={draftScope}>
      <UploadDraftReady.Provider value={draft.ready}>
        <CatalogueCreateLayout
          kind="series"
          title={form.title}
          description={form.description}
          genre={form.genre}
          posterUrl={form.metadata.posterUrl}
          backdropUrl={form.thumbnailUrl}
          checklist={checks}
          draft={draft}
          saving={isPublishing}
          error={publishError}
          onSubmit={(event) => {
            event.preventDefault();
            void handlePublish();
          }}
          summary={`${readySeasons.length} ${readySeasons.length === 1 ? "season" : "seasons"} · ${episodeCount} ${episodeCount === 1 ? "episode" : "episodes"}`}
          sections={[
            {
              id: "series-story",
              title: "The story",
              subtitle: "Title & discovery",
            },
            {
              id: "series-media",
              title: "Media & artwork",
              subtitle: "Trailer & first impressions",
            },
            {
              id: "series-episodes",
              title: "Build the series",
              subtitle: "Seasons & episodes",
            },
            {
              id: "series-details",
              title: "Finishing touches",
              subtitle: "Optional details",
            },
          ]}
        >
          <CreateSection
            id="series-story"
            number="01"
            title="Introduce your world"
            description="Start with the essentials viewers will see. Fields marked * are required."
          >
            <CreateField id="series-title" label="Series title" required>
              <input
                id="series-title"
                required
                placeholder="What’s your series called?"
                value={form.title}
                onChange={(event) =>
                  setForm({ ...form, title: event.target.value })
                }
              />
            </CreateField>
            <CreateField
              id="series-description"
              label="Synopsis"
              required
              hint="Introduce the premise, characters, and what makes this series worth watching."
            >
              <textarea
                id="series-description"
                required
                rows={4}
                placeholder="A glimpse into the story, without giving it all away…"
                value={form.description}
                onChange={(event) =>
                  setForm({ ...form, description: event.target.value })
                }
              />
            </CreateField>
            <div className="create-fields-row">
              <CreateField
                id="series-genre"
                label="Genres"
                required
                hint="Separate multiple genres with commas."
              >
                <input
                  id="series-genre"
                  required
                  placeholder="Adventure, Fantasy"
                  value={form.genre}
                  onChange={(event) =>
                    setForm({ ...form, genre: event.target.value })
                  }
                />
              </CreateField>
              <CreateField
                id="series-region"
                label="Catalogue region"
                required
                hint="Choose the collection where this series belongs."
              >
                <select
                  id="series-region"
                  required
                  value={form.regionId}
                  onChange={(event) =>
                    setForm({ ...form, regionId: event.target.value })
                  }
                >
                  <option value="">Choose a region</option>
                  {regionsData?.map(
                    (region: { id: string; region: string }) => (
                      <option key={region.id} value={region.id}>
                        {region.region}
                      </option>
                    ),
                  )}
                </select>
              </CreateField>
            </div>
          </CreateSection>
          <CreateSection
            id="series-media"
            number="02"
            title="Give your series a face"
            description="A great trailer and distinctive artwork invite viewers into your world."
          >
            <MediaSlot
              title="Series trailer *"
              hint="Required before publishing. Episode videos are added in the next section."
              linked={!!form.trailerId}
            >
              <VideoUploader
                slot="trailer"
                label={
                  form.trailerId
                    ? "Replace series trailer"
                    : "Upload series trailer"
                }
                onSuccess={(trailerId) =>
                  setForm((previous) => ({ ...previous, trailerId }))
                }
              />
            </MediaSlot>
            <div className="create-media-grid">
              <MediaSlot
                title="Landscape backdrop"
                hint="Optional. Wide artwork for the series hero. Recommended ratio: 16:9."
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
                hint="Optional. The poster shown on catalogue cards. Recommended ratio: 2:3."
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
          </CreateSection>
          <CreateSection
            id="series-episodes"
            number="03"
            title="Build the series"
            description="Add episodes one by one, or upload a whole season and map it in bulk."
            action={
              <span className="create-episode-count">
                {readyEpisodes} ready / {episodeCount} episodes
              </span>
            }
          >
            <div className="create-episode-toolbar">
              <div
                className="create-mode-tabs"
                role="tablist"
                aria-label="Episode entry mode"
              >
                <button
                  id="manual-mode"
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "manual"}
                  aria-controls="manual-episodes"
                  onClick={() => setActiveTab("manual")}
                >
                  <ListVideo size={15} />
                  Episode editor
                </button>
                <button
                  id="bulk-mode"
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "bulk"}
                  aria-controls="bulk-episodes"
                  onClick={() => setActiveTab("bulk")}
                >
                  <Files size={15} />
                  Bulk upload
                </button>
              </div>
              {activeTab === "manual" && seasons.length > 0 && (
                <button
                  type="button"
                  onClick={addSeason}
                  className="create-small-action"
                >
                  <Plus size={14} />
                  Add season
                </button>
              )}
            </div>
            <div
              id="manual-episodes"
              role="tabpanel"
              aria-labelledby="manual-mode"
              hidden={activeTab !== "manual"}
            >
              {!seasons.length && (
                <div className="create-empty-seasons">
                  <span>
                    <Layers size={29} strokeWidth={1.2} />
                  </span>
                  <h3>Start with season one</h3>
                  <p>
                    Add your first season, then give each episode a title,
                    runtime, and video.
                  </p>
                  <button
                    type="button"
                    className="admin-secondary-action"
                    onClick={addSeason}
                  >
                    <Plus size={16} />
                    Add first season
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("bulk")}
                    className="create-text-link"
                  >
                    Have a full season ready? Try bulk upload{" "}
                    <Files size={13} />
                  </button>
                </div>
              )}
              <div className="create-season-list">
                {seasons.map((season, sIdx) => (
                  <details className="create-season" key={sIdx} open>
                    <summary>
                      <span className="create-season-icon">
                        <Layers size={18} />
                      </span>
                      <span>
                        <strong>Season {season.number}</strong>
                        <small>
                          {season.episodes.length}{" "}
                          {season.episodes.length === 1
                            ? "episode"
                            : "episodes"}{" "}
                          ·{" "}
                          {
                            season.episodes.filter(
                              (episode) =>
                                episode.title.trim() &&
                                episode.duration.trim() &&
                                episode.videoId,
                            ).length
                          }{" "}
                          ready
                        </small>
                      </span>
                      <ChevronDown size={17} />
                    </summary>
                    <div className="create-season-body">
                      {season.episodes.map((episode, eIdx) => (
                        <EpisodeDisclosure
                          key={eIdx}
                          initiallyOpen={eIdx === 0 || !episode.videoId}
                        >
                          <summary className="create-episode-heading">
                            <span>
                              {String(episode.number).padStart(2, "0")}
                            </span>
                            <strong>
                              {episode.title.trim() ||
                                `Episode ${episode.number}`}
                            </strong>
                            <small
                              className={episode.videoId ? "is-ready" : ""}
                            >
                              {episode.videoId ? (
                                <>
                                  <Check size={12} />
                                  Video ready
                                </>
                              ) : (
                                "Video needed"
                              )}
                            </small>
                            <ChevronDown size={14} />
                          </summary>
                          <div className="create-episode-body">
                            <div className="create-fields-row">
                              <CreateField
                                id={`episode-${sIdx}-${eIdx}-title`}
                                label="Episode title"
                                required
                              >
                                <input
                                  id={`episode-${sIdx}-${eIdx}-title`}
                                  placeholder="Give this episode a title"
                                  value={episode.title}
                                  onChange={(event) =>
                                    updateEpisode(sIdx, eIdx, {
                                      title: event.target.value,
                                    })
                                  }
                                />
                              </CreateField>
                              <CreateField
                                id={`episode-${sIdx}-${eIdx}-duration`}
                                label="Runtime"
                                required
                              >
                                <input
                                  id={`episode-${sIdx}-${eIdx}-duration`}
                                  placeholder="24m"
                                  value={episode.duration}
                                  onChange={(event) =>
                                    updateEpisode(sIdx, eIdx, {
                                      duration: event.target.value,
                                    })
                                  }
                                />
                              </CreateField>
                            </div>
                            <VideoUploader
                              slot={`season:${season.number}:episode:${episode.number}`}
                              label={
                                episode.videoId
                                  ? `Replace video for episode ${episode.number}`
                                  : `Upload video for episode ${episode.number}`
                              }
                              onSuccess={(videoId) =>
                                updateEpisode(sIdx, eIdx, { videoId })
                              }
                            />
                          </div>
                        </EpisodeDisclosure>
                      ))}
                      <button
                        type="button"
                        onClick={() => addEpisode(sIdx)}
                        className="create-add-episode"
                      >
                        <Plus size={16} />
                        Add episode to season {season.number}
                      </button>
                    </div>
                  </details>
                ))}
              </div>
            </div>
            <div
              id="bulk-episodes"
              role="tabpanel"
              aria-labelledby="bulk-mode"
              hidden={activeTab !== "bulk"}
            >
              {currentUser?.email ? (
                <div className="create-bulk">
                  <div className="create-bulk-hint">
                    <Tv size={17} />
                    <p>
                      Uploaded episodes stay in your draft. Review the mapped
                      season in the episode editor before publishing.
                    </p>
                  </div>
                  <BulkUploadTab
                    existingSeasons={seasons.map((season) => ({
                      number: season.number,
                      episodeCount: season.episodes.filter(
                        (episode) =>
                          episode.title.trim() ||
                          episode.videoId ||
                          episode.duration.trim(),
                      ).length,
                    }))}
                    userEmail={currentUser.email}
                    onSave={handleSaveBulk}
                  />
                </div>
              ) : (
                <p className="create-loading-note">
                  Loading your upload workspace…
                </p>
              )}
            </div>
          </CreateSection>
          <div id="series-details" className="create-finishing">
            <div className="create-finishing-heading">
              <span>04</span>
              <div>
                <h2>Finishing touches</h2>
                <p>
                  Credits, release information, and bonus content make the
                  series feel complete.
                </p>
              </div>
              <span className="create-optional-tag">Optional</span>
            </div>
            <CatalogueMetadataFields onTextImport={(text) => setForm(previous => ({ ...previous,
              ...Object.fromEntries(Object.entries(text).filter(([key, value]) => value && key in previous && !previous[key as keyof typeof previous]))
            }))}
              kind="series"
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

// Keep disclosure state stable while edits and upload callbacks re-render the page.
function EpisodeDisclosure({
  initiallyOpen,
  children,
}: {
  initiallyOpen: boolean;
  children: React.ReactNode;
}) {
  const initial = useRef(initiallyOpen);
  return (
    <details className="create-episode" open={initial.current}>
      {children}
    </details>
  );
}
