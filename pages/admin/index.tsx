import Link from "next/link";
import { ArrowRight, Film, MapPin, Tv } from "lucide-react";

const frameClass = "font-mono text-xs tabular-nums text-[#a1a1a6]";

const createActions = [
  { number: "01", category: "Movies", title: "Add a movie", description: "Give a film its artwork, video, and place in the catalogue.", href: "/admin/add-movies", action: "Open movie editor", icon: Film },
  { number: "02", category: "Series", title: "Add a series", description: "Build a show with its seasons, episodes, and artwork.", href: "/admin/add-series", action: "Open series editor", icon: Tv },
  { number: "03", category: "Regions", title: "Add a region", description: "Organize local stories so viewers can find them easily.", href: "/admin/add-regions", action: "Open region editor", icon: MapPin },
] as const;

export default function AdminDashboard() {
  return (
    <main className="glass-dashboard min-h-screen text-[#ededed]">
      <div className="mx-auto max-w-6xl px-5 pb-20 pt-10 sm:px-8 sm:pt-14">
        <header className="grid gap-6 border-b border-white/10 pb-9 lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)] lg:items-end lg:gap-12">
          <div>
            <p className="mb-4 text-sm text-[#b9b5c6]">Flixo Studio / Catalogue</p>
            <h1 className="max-w-2xl text-4xl font-medium leading-[1.1] tracking-tight sm:text-5xl">Shape what plays next</h1>
          </div>
          <p className="max-w-sm border-l border-white/15 pl-5 text-sm leading-6 text-[#bbb8c5]">
            Publish new titles and keep the movies, shows, and regions viewers find on Flixo in order.
          </p>
        </header>

        <section aria-labelledby="create-heading" className="mt-9">
          <div className="mb-5 flex items-center justify-between gap-4">
            <h2 id="create-heading" className="text-xl font-medium">Create</h2>
            <span className={frameClass}>01—03</span>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {createActions.map(({ number, category, title, description, href, action, icon: Icon }) => (
              <Link key={href} href={href} className="glass-surface group flex min-h-[280px] flex-col rounded-2xl p-6 transition-colors hover:border-white/30 sm:p-7">
                <div className="flex items-start justify-between gap-4">
                  <span className={frameClass}>{number} / {category}</span>
                  <span className="glass-inset flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#e0d9ef]">
                    <Icon size={20} strokeWidth={1.5} aria-hidden="true" />
                  </span>
                </div>
                <div className="mt-8">
                  <h3 className="text-2xl font-medium tracking-tight">{title}</h3>
                  <p className="mt-3 max-w-xs text-sm leading-6 text-[#bbb8c5]">{description}</p>
                </div>
                <span className="mt-auto inline-flex items-center gap-2 pt-7 text-sm font-medium text-[#f5f2fc]">
                  {action} <ArrowRight size={16} strokeWidth={1.5} className="transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </section>

        <Link href="/admin/video-hosting" className="glass-surface mt-10 flex items-center justify-between gap-5 rounded-2xl p-6">
          <div><h2 className="text-xl font-medium">Video hosting</h2><p className="mt-2 text-sm text-[#bbb8c5]">Transfer your Bunny library and switch hosting from the admin.</p></div>
          <ArrowRight size={20} className="shrink-0" />
        </Link>
        <section aria-labelledby="manage-heading" className="mt-12">
          <div className="mb-5 flex items-center justify-between gap-4">
            <h2 id="manage-heading" className="text-xl font-medium">Manage</h2>
            <span className={frameClass}>04—05</span>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Link href="/admin/movies" className="glass-surface group flex min-h-[168px] flex-col justify-between rounded-2xl p-6 transition-colors hover:border-white/30 sm:p-7">
              <div className="flex items-start justify-between"><span className={frameClass}>04 / Catalogue</span><Film size={19} strokeWidth={1.5} className="text-[#b9b5c6]" aria-hidden="true" /></div>
              <div className="flex items-end justify-between gap-4">
                <div><h3 className="text-xl font-medium">Movies</h3><p className="mt-1 text-sm text-[#bbb8c5]">Review and edit published films</p></div>
                <ArrowRight size={18} strokeWidth={1.5} className="shrink-0 text-[#b9b5c6] transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </div>
            </Link>
            <Link href="/admin/manage-series" className="glass-surface group flex min-h-[168px] flex-col justify-between rounded-2xl p-6 transition-colors hover:border-white/30 sm:p-7">
              <div className="flex items-start justify-between"><span className={frameClass}>05 / Catalogue</span><Tv size={19} strokeWidth={1.5} className="text-[#b9b5c6]" aria-hidden="true" /></div>
              <div className="flex items-end justify-between gap-4">
                <div><h3 className="text-xl font-medium">Series</h3><p className="mt-1 text-sm text-[#bbb8c5]">Update shows, seasons, and episodes</p></div>
                <ArrowRight size={18} strokeWidth={1.5} className="shrink-0 text-[#b9b5c6] transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </div>
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
