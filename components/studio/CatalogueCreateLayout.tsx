import {
  cloneElement,
  isValidElement,
  type FormEvent,
  type ReactNode,
  type ReactElement,
} from "react";
import Link from "next/link";
import Head from "next/head";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Circle,
  CloudCheck,
  Film,
  Loader2,
  LockKeyhole,
  Sparkles,
  Tv,
} from "lucide-react";
import DraftWorkspaceActions from "@/components/studio/DraftWorkspaceActions";
import DraftStatus from "@/components/DraftStatus";

export type PublishCheck = {
  label: string;
  hint: string;
  done: boolean;
  section: string;
};
type Props = {
  kind: "movie" | "series";
  title: string;
  description: string;
  genre: string;
  posterUrl: string;
  backdropUrl: string;
  checklist: PublishCheck[];
  sections: { id: string; title: string; subtitle: string }[];
  draft: {
    ready: boolean;
    status: string;
    error: string;
    flush: () => Promise<unknown>;
  };
  saving: boolean;
  error: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  children: ReactNode;
  summary?: string;
};
export function CreateSection({
  id,
  number,
  title,
  description,
  children,
  action,
}: {
  id: string;
  number: string;
  title: string;
  description: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section
      id={id}
      className="create-section glass-surface"
      aria-labelledby={`${id}-heading`}
    >
      <div className="create-section-header">
        <span className="create-section-number">{number}</span>
        <div>
          <h2 id={`${id}-heading`}>{title}</h2>
          <p>{description}</p>
        </div>
        {action && <div className="create-section-action">{action}</div>}
      </div>
      <div className="create-section-body">{children}</div>
    </section>
  );
}
export function CreateField({
  id,
  label,
  required = false,
  hint,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  children: ReactNode;
}) {
  const control = isValidElement(children)
    ? cloneElement(
        children as ReactElement<{
          "aria-describedby"?: string;
          "aria-required"?: boolean;
        }>,
        {
          ...(hint ? { "aria-describedby": `${id}-hint` } : {}),
          ...(required ? { "aria-required": true } : {}),
        },
      )
    : children;
  return (
    <div className="create-field">
      <label htmlFor={id}>
        {label}
        {required && (
          <span className="create-required" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {control}
      {hint && <p id={`${id}-hint`}>{hint}</p>}
    </div>
  );
}
export function MediaSlot({
  title,
  hint,
  linked,
  children,
  preview,
}: {
  title: string;
  hint: string;
  linked?: boolean;
  children: ReactNode;
  preview?: string;
}) {
  return (
    <div className="create-media-slot">
      <div className="create-media-label">
        <h3>{title}</h3>
        {linked && (
          <span>
            <Check size={12} />
            Ready
          </span>
        )}
      </div>
      <p>{hint}</p>
      {preview && (
        <img
          className="create-media-preview"
          src={preview}
          alt={`${title} preview`}
        />
      )}
      <div className="create-uploader">{children}</div>
    </div>
  );
}
export default function CatalogueCreateLayout({
  kind,
  title,
  description,
  genre,
  posterUrl,
  backdropUrl,
  checklist,
  sections,
  draft,
  saving,
  error,
  onSubmit,
  children,
  summary,
}: Props) {
  const label = kind === "movie" ? "movie" : "series";
  const listUrl = kind === "movie" ? "/admin/movies" : "/admin/manage-series";
  const complete = checklist.filter((item) => item.done).length;
  const KindIcon = kind === "movie" ? Film : Tv;
  const artwork = posterUrl || backdropUrl;
  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: "start",
    });
  };
  return (
    <main className="admin-page create-workspace">
      <Head>
        <title>Add {label} · Flixo Studio</title>
      </Head>
      <header className="create-header">
        <div>
          <Link href={listUrl} className="create-back">
            <ArrowLeft size={14} /> {kind === "movie" ? "Movies" : "Series"}{" "}
            catalogue
          </Link>
          <div className="create-title-row">
            <span className="create-title-icon">
              <KindIcon size={23} />
            </span>
            <div>
              <p className="create-eyebrow">A NEW STORY STARTS HERE</p>
              <h1>Add a {label}</h1>
            </div>
          </div>
          <p className="create-subtitle">
            {kind === "movie"
              ? "Bring your film to the screen, one detail at a time."
              : "Set the scene, build your seasons, and get your show ready to stream."}
          </p>
        </div>
        <span className="create-private-badge">
          <LockKeyhole size={13} />
          Private until published
        </span>
      </header>
      <DraftWorkspaceActions kind={kind} ready={draft.ready} />
      <div id="tmdb-import-top" className="mb-6" />
      <div className="create-draft">
        <CloudCheck size={17} />
        <DraftStatus
          status={draft.status}
          error={draft.error}
          retry={() => {
            void draft.flush().catch(() => {});
          }}
        />
      </div>
      <form
        id="create-title-form"
        onSubmit={onSubmit}
        onInvalidCapture={(event) => {
          let node = event.target as HTMLElement | null;
          while (node) {
            if (node instanceof HTMLDetailsElement) node.open = true;
            node = node.parentElement;
          }
        }}
      >
        <fieldset className="create-fieldset" disabled={!draft.ready || saving}>
          <nav className="create-section-nav" aria-label="Creation sections">
            {sections.map((section, index) => (
              <button
                key={section.id}
                type="button"
                onClick={() => scrollTo(section.id)}
              >
                <span>{String(index + 1).padStart(2, "0")}</span>
                <span>
                  {section.title}
                  <small>{section.subtitle}</small>
                </span>
              </button>
            ))}
          </nav>
          <details className="create-mobile-review">
            <summary>
              <span>Publishing checklist</span>
              <span>
                {complete}/{checklist.length} ready
              </span>
            </summary>
            <ul>
              {checklist.map((item) => (
                <li key={item.label}>
                  <button type="button" onClick={() => scrollTo(item.section)}>
                    {item.done ? (
                      <Check size={14} className="create-check-done" />
                    ) : (
                      <Circle size={14} className="create-check-empty" />
                    )}
                    <span>
                      <strong>{item.label}</strong>
                      <small>{item.done ? "All set" : item.hint}</small>
                    </span>
                    <ArrowUpRight size={13} />
                  </button>
                </li>
              ))}
            </ul>
          </details>
          <div className="create-grid">
            <div className="create-main">
              {error && (
                <div role="alert" className="create-error">
                  <strong>We couldn’t publish just yet.</strong>
                  <p>{error}</p>
                </div>
              )}
              {children}
            </div>
            <aside
              className="create-sidebar"
              aria-label="Preview and publishing"
            >
              <div className="create-sticky">
                <section className="create-preview glass-surface">
                  <div className="create-sidebar-heading">
                    <h2>On your screen</h2>
                    <span>Live preview</span>
                  </div>
                  <div className="create-preview-art">
                    {artwork ? (
                      <img src={artwork} alt="Title artwork preview" />
                    ) : (
                      <>
                        <KindIcon size={38} strokeWidth={1} />
                        <span>Your artwork goes here</span>
                      </>
                    )}
                    <div className="create-preview-shade" />
                    <span className="create-preview-kind">
                      {kind === "movie" ? "MOVIE" : "SERIES"}
                    </span>
                  </div>
                  <div className="create-preview-copy">
                    <p className="create-preview-genre">
                      {genre.trim() || "YOUR NEXT RELEASE"}
                    </p>
                    <h3>
                      {title.trim() ||
                        (kind === "movie"
                          ? "An untold story"
                          : "A new world to discover")}
                    </h3>
                    <p>
                      {description.trim() ||
                        "Your synopsis will give viewers their first glimpse of the story."}
                    </p>
                    {summary && (
                      <span className="create-preview-summary">{summary}</span>
                    )}
                  </div>
                </section>
                <section className="create-checklist glass-surface">
                  <div className="create-sidebar-heading">
                    <h2>Publishing checklist</h2>
                    <span>
                      {complete}/{checklist.length}
                    </span>
                  </div>
                  <div
                    className="create-check-progress"
                    role="progressbar"
                    aria-label="Required publishing details"
                    aria-valuenow={complete}
                    aria-valuemin={0}
                    aria-valuemax={checklist.length}
                  >
                    <span
                      style={{
                        width: `${(complete / checklist.length) * 100}%`,
                      }}
                    />
                  </div>
                  <ul>
                    {checklist.map((item) => (
                      <li key={item.label}>
                        <button
                          type="button"
                          onClick={() => scrollTo(item.section)}
                        >
                          <span
                            className={
                              item.done
                                ? "create-check-done"
                                : "create-check-empty"
                            }
                          >
                            {item.done ? (
                              <Check size={13} />
                            ) : (
                              <Circle size={13} />
                            )}
                          </span>
                          <span>
                            <strong>{item.label}</strong>
                            <small>{item.done ? "All set" : item.hint}</small>
                          </span>
                          <ArrowUpRight size={13} />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="create-check-note">
                    <Sparkles size={14} />
                    <p>
                      Credits and extras are optional. You can enrich this
                      release later.
                    </p>
                  </div>
                </section>
              </div>
            </aside>
          </div>
          <footer className="create-publish-bar">
            <div>
              <span className="create-publish-dot" />
              <span>
                <strong>
                  {complete === checklist.length
                    ? "Your required details are ready"
                    : `${checklist.length - complete} ${checklist.length - complete === 1 ? "item" : "items"} left on your checklist`}
                </strong>
                <small>
                  Drafts save automatically. Publishing makes this title visible
                  to viewers.
                </small>
              </span>
            </div>
            <button
              type="submit"
              className="admin-primary-action"
              disabled={!draft.ready || saving}
            >
              {saving ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <ArrowUpRight size={16} />
              )}{" "}
              {saving
                ? "Publishing…"
                : `Publish ${kind === "movie" ? "Movie" : "Series"}`}
            </button>
          </footer>
        </fieldset>
      </form>
    </main>
  );
}
