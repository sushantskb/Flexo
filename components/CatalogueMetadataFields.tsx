import TmdbImport from "@/components/TmdbImport";
import {
  useId,
  cloneElement,
  isValidElement,
  type ReactNode,
  type ReactElement,
} from "react";
import { Plus, Trash2, ChevronDown } from "lucide-react";
import ImageUploader from "@/components/ImageUploader";
import VideoUploader from "@/components/VideoUploader";
import type {
  CatalogueMetadata,
  CastEntry,
  ExtraEntry,
} from "@/lib/catalogueMetadata";

type Update = (
  update: (previous: CatalogueMetadata) => CatalogueMetadata,
) => void;

const inputClass =
  "w-full rounded-xl border border-white/15 glass-inset px-4 py-3 text-sm text-white outline-none focus:border-[#d571a8]";
const panelClass = "admin-panel glass-surface rounded-2xl p-5 sm:p-8 space-y-6";

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  const id = useId();
  const input =
    isValidElement(children) &&
    typeof children.type === "string" &&
    ["input", "select", "textarea"].includes(children.type)
      ? cloneElement(children as ReactElement<{ id?: string }>, { id })
      : children;
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-medium text-[#c8c5d0]">
        {label}
      </label>
      {input}
      {hint && <p className="text-xs text-[#9290a0]">{hint}</p>}
    </div>
  );
}
function MetadataPanel({
  id,
  title,
  description,
  collapsible,
  children,
  action,
}: {
  id: string;
  title: string;
  description: string;
  collapsible: boolean;
  children: ReactNode;
  action?: ReactNode;
}) {
  if (collapsible)
    return (
      <details className="create-metadata-panel glass-surface">
        <summary>
          <span>
            <strong>{title}</strong>
            <small>{description}</small>
          </span>
          <ChevronDown size={17} />
        </summary>
        <div className="create-metadata-body">
          {action && <div className="mb-5 flex justify-end">{action}</div>}
          {children}
        </div>
      </details>
    );
  return (
    <section className={panelClass} aria-labelledby={id}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id={id} className="admin-section-title">
            {title}
          </h2>
          <p className="mt-1 text-sm text-[#a1a1a6]">{description}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function CatalogueMetadataFields({
  value,
  update,
  kind,
  collapsible = false,
  showPoster = true,
  onTextImport,
}: {
  value: CatalogueMetadata;
  update: Update;
  kind: "movie" | "series";
  collapsible?: boolean;
  showPoster?: boolean;
  onTextImport?: (text: Record<string,string>) => void;
}) {
  const set = <K extends keyof CatalogueMetadata>(
    key: K,
    next: CatalogueMetadata[K],
  ) => update((previous) => ({ ...previous, [key]: next }));
  const setCast = (index: number, patch: Partial<CastEntry>) =>
    update((previous) => ({
      ...previous,
      cast: previous.cast.map((member, i) =>
        i === index ? { ...member, ...patch } : member,
      ),
    }));
  const setExtra = (index: number, patch: Partial<ExtraEntry>) =>
    update((previous) => ({
      ...previous,
      extras: previous.extras.map((extra, i) =>
        i === index ? { ...extra, ...patch } : extra,
      ),
    }));

  return (
    <>
      <MetadataPanel
        id="release-details-heading"
        title={showPoster ? "Artwork and release" : "Release & ratings"}
        description="Release year, maturity guidance, and external ratings."
        collapsible={collapsible}
      >
        <div
          className={
            showPoster
              ? "grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"
              : "grid gap-6"
          }
        >
          {showPoster && (
            <Field
              label="Portrait poster"
              hint="Optional. The client uses the thumbnail if no poster is supplied."
            >
              {value.posterUrl && (
                <img
                  src={value.posterUrl}
                  alt="Poster preview"
                  className="mb-3 aspect-[3/4] w-36 rounded-xl border border-white/10 object-cover"
                />
              )}
              <ImageUploader
                label="Choose a portrait poster"
                onSuccess={(url) => set("posterUrl", url)}
              />
            </Field>
          )}
          <div className="grid content-start gap-4 sm:grid-cols-2">
            <Field label="Release year">
              <input
                className={inputClass}
                type="number"
                min="1870"
                max={new Date().getFullYear() + 5}
                placeholder="2025"
                value={value.releaseYear}
                onChange={(e) => set("releaseYear", e.target.value)}
              />
            </Field>
            <Field label="Maturity rating">
              <input
                className={inputClass}
                placeholder={kind === "series" ? "TV-MA" : "PG-13"}
                value={value.maturityRating}
                onChange={(e) => set("maturityRating", e.target.value)}
              />
            </Field>
            <Field label="IMDb / 10">
              <input
                className={inputClass}
                type="number"
                min="0"
                max="10"
                step="0.1"
                placeholder="8.4"
                value={value.imdbRating}
                onChange={(e) => set("imdbRating", e.target.value)}
              />
            </Field>
            <Field label="Rotten Tomatoes / 100">
              <input
                className={inputClass}
                type="number"
                min="0"
                max="100"
                step="1"
                placeholder="91"
                value={value.rottenTomatoes}
                onChange={(e) => set("rottenTomatoes", e.target.value)}
              />
            </Field>
            <Field label="Metacritic / 100">
              <input
                className={inputClass}
                type="number"
                min="0"
                max="100"
                step="1"
                placeholder="78"
                value={value.metacritic}
                onChange={(e) => set("metacritic", e.target.value)}
              />
            </Field>
          </div>
        </div>
      </MetadataPanel>

      <MetadataPanel
        id="credits-heading"
        title="Cast & production"
        description="The people and studio behind the story."
        collapsible={collapsible}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Director">
            <input
              className={inputClass}
              placeholder="Director name"
              value={value.director}
              onChange={(e) => set("director", e.target.value)}
            />
          </Field>
          <Field label="Writers" hint="Separate names with commas.">
            <input
              className={inputClass}
              placeholder="Writer one, writer two"
              value={value.writers}
              onChange={(e) => set("writers", e.target.value)}
            />
          </Field>
          <Field label="Studio">
            <input
              className={inputClass}
              placeholder="Production studio"
              value={value.studio}
              onChange={(e) => set("studio", e.target.value)}
            />
          </Field>
          <Field label="Budget">
            <input
              className={inputClass}
              placeholder="$20 million"
              value={value.budget}
              onChange={(e) => set("budget", e.target.value)}
            />
          </Field>
          <Field label="Awards">
            <input
              className={inputClass}
              placeholder="Award or nomination"
              value={value.awards}
              onChange={(e) => set("awards", e.target.value)}
            />
          </Field>
          <Field label="Awards note">
            <input
              className={inputClass}
              placeholder="Optional supporting detail"
              value={value.awardsNote}
              onChange={(e) => set("awardsNote", e.target.value)}
            />
          </Field>
        </div>
        <div className="border-t border-white/10 pt-5">
          <div className="mb-5"><TmdbImport kind={kind} update={update} onTextImport={onTextImport} /></div>
          <div className="mb-4 flex items-center justify-between gap-4">
            <h3 className="text-base font-medium">Cast</h3>
            <button
              type="button"
              className="admin-secondary-action inline-flex items-center gap-2 px-3 py-2"
              onClick={() =>
                set("cast", [
                  ...value.cast,
                  { name: "", character: "", imageUrl: "" },
                ])
              }
            >
              <Plus size={15} /> Add person
            </button>
          </div>
          <div className="cast-editor-grid">
            {value.cast.map((member, index) => (
              <div
                key={index}
                className="cast-editor-card glass-inset rounded-xl border border-white/10 p-4"
              >
                <div className="mb-4 flex items-center justify-between">
                  <span className="cast-editor-person">{member.imageUrl ? <img src={member.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={event => { event.currentTarget.style.display = "none"; }} /> : <span className="cast-editor-initial">{member.name.trim().charAt(0) || String(index + 1)}</span>}<span><strong>{member.name || `Cast member ${index + 1}`}</strong><small>{member.character || "Character details"}</small></span></span>
                  <button
                    type="button"
                    aria-label={`Remove cast member ${index + 1}`}
                    className="admin-danger-action p-2"
                    onClick={() =>
                      set(
                        "cast",
                        value.cast.filter((_, i) => i !== index),
                      )
                    }
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Name">
                    <input
                      className={inputClass}
                      value={member.name}
                      onChange={(e) => setCast(index, { name: e.target.value })}
                    />
                  </Field>
                  <Field label="Character">
                    <input
                      className={inputClass}
                      value={member.character}
                      onChange={(e) =>
                        setCast(index, { character: e.target.value })
                      }
                    />
                  </Field>
                </div>
                <div className="mt-4">
                  <Field label="Portrait URL">
                    <input
                      className={inputClass}
                      type="url"
                      placeholder="https://…"
                      value={member.imageUrl}
                      onChange={(e) =>
                        setCast(index, { imageUrl: e.target.value })
                      }
                    />
                  </Field>
                </div>
              </div>
            ))}
            {value.cast.length === 0 && (
              <p className="text-sm text-[#9290a0]">
                No cast members added yet.
              </p>
            )}
          </div>
        </div>
      </MetadataPanel>

      <MetadataPanel
        id="playback-heading"
        title="Languages & quality"
        description="Audio, subtitles, and available playback formats."
        collapsible={collapsible}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Audio languages"
            hint="Comma-separated, for example English, Hindi."
          >
            <input
              className={inputClass}
              value={value.audioLanguages}
              onChange={(e) => set("audioLanguages", e.target.value)}
            />
          </Field>
          <Field
            label="Subtitle languages"
            hint="Comma-separated, for example English, French."
          >
            <input
              className={inputClass}
              value={value.subtitleLanguages}
              onChange={(e) => set("subtitleLanguages", e.target.value)}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field
              label="Video and audio quality"
              hint="Comma-separated, for example 4K Ultra HD, Dolby Vision, Atmos."
            >
              <input
                className={inputClass}
                value={value.videoQualities}
                onChange={(e) => set("videoQualities", e.target.value)}
              />
            </Field>
          </div>
        </div>
      </MetadataPanel>

      <MetadataPanel
        id="extras-heading"
        title="Bonus content"
        description="Clips, featurettes, and behind-the-scenes moments."
        collapsible={collapsible}
        action={
          <button
            type="button"
            className="admin-secondary-action inline-flex shrink-0 items-center gap-2 px-3 py-2"
            onClick={() =>
              set("extras", [
                ...value.extras,
                {
                  title: "",
                  description: "",
                  videoId: "",
                  videoUrl: "",
                  thumbnailUrl: "",
                  duration: "",
                },
              ])
            }
          >
            <Plus size={15} /> Add clip
          </button>
        }
      >
        <div className="space-y-4">
          {value.extras.map((extra, index) => (
            <div
              key={index}
              className="glass-inset rounded-xl border border-white/10 p-4 sm:p-5"
            >
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-sm font-medium">Clip {index + 1}</h3>
                <button
                  type="button"
                  aria-label={`Remove clip ${index + 1}`}
                  className="admin-danger-action p-2"
                  onClick={() =>
                    set(
                      "extras",
                      value.extras.filter((_, i) => i !== index),
                    )
                  }
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Title">
                  <input
                    className={inputClass}
                    value={extra.title}
                    onChange={(e) => setExtra(index, { title: e.target.value })}
                  />
                </Field>
                <Field label="Duration">
                  <input
                    className={inputClass}
                    placeholder="2m 30s"
                    value={extra.duration}
                    onChange={(e) =>
                      setExtra(index, { duration: e.target.value })
                    }
                  />
                </Field>
              </div>
              <div className="mt-4">
                <Field label="Description">
                  <input
                    className={inputClass}
                    value={extra.description}
                    onChange={(e) =>
                      setExtra(index, { description: e.target.value })
                    }
                  />
                </Field>
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field
                  label="Video URL"
                  hint="Keep an existing URL, paste a URL, or upload a new video below."
                >
                  <input
                    className={inputClass}
                    type="url"
                    placeholder="https://…"
                    value={extra.videoUrl}
                    onChange={(e) =>
                      setExtra(index, { videoUrl: e.target.value })
                    }
                  />
                </Field>
                <Field label="Thumbnail URL">
                  <input
                    className={inputClass}
                    type="url"
                    placeholder="https://…"
                    value={extra.thumbnailUrl}
                    onChange={(e) =>
                      setExtra(index, { thumbnailUrl: e.target.value })
                    }
                  />
                </Field>
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="Upload video">
                  <VideoUploader
                    slot={`extra:${index}`}
                    onSuccess={(id) => setExtra(index, { videoId: id })}
                  />
                  {extra.videoId && (
                    <p className="text-xs text-emerald-300">New video linked</p>
                  )}
                </Field>
                <Field label="Upload thumbnail">
                  <ImageUploader
                    label="Choose a clip thumbnail"
                    onSuccess={(url) => setExtra(index, { thumbnailUrl: url })}
                  />
                </Field>
              </div>
            </div>
          ))}
          {value.extras.length === 0 && (
            <p className="text-sm text-[#9290a0]">No bonus clips added yet.</p>
          )}
        </div>
      </MetadataPanel>
    </>
  );
}
