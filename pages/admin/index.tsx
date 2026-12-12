import Link from "next/link";
import { ArrowUpRight, Clapperboard, Film, MapPin, PlaySquare, Plus, Tv } from "lucide-react";

const actions = [
  { title: "Add a movie", description: "Publish a new film with artwork, region, and video.", href: "/admin/add-movies", icon: Film, label: "Create" },
  { title: "Add a series", description: "Build a show with seasons and episodes.", href: "/admin/add-series", icon: Tv, label: "Create" },
  { title: "Add a region", description: "Organize the catalogue for your audience.", href: "/admin/add-regions", icon: MapPin, label: "Create" },
  { title: "Manage movies", description: "Review, update, and organize published films.", href: "/admin/movies", icon: Clapperboard, label: "Browse" },
  { title: "Manage series", description: "Edit shows, seasons, and episodes.", href: "/admin/manage-series", icon: PlaySquare, label: "Browse" },
];

export default function AdminDashboard() {
  return (
    <main className="admin-page min-h-screen text-white">
      <section className="relative isolate overflow-hidden border-b border-white/10">
        <div className="absolute inset-0 bg-[url('/images/landing/landing_page_hero.png')] bg-cover bg-center opacity-35" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#050505] via-[#050505]/90 to-[#050505]/40" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#050505] via-transparent to-transparent" />
        <div className="relative mx-auto flex min-h-[380px] max-w-7xl flex-col justify-center px-5 py-20 sm:px-8">
          <span className="mb-5 inline-flex w-fit items-center gap-2 rounded-full border border-fuchsia-400/25 bg-fuchsia-400/10 px-4 py-2 text-xs font-bold uppercase tracking-[0.22em] text-fuchsia-200 backdrop-blur-md">
            <span className="h-2 w-2 rounded-full bg-fuchsia-400 shadow-[0_0_12px_#d946ef]" />
            Flixo Studio
          </span>
          <h1 className="max-w-2xl text-4xl font-black tracking-tight sm:text-6xl">Your content, <span className="bg-gradient-to-r from-fuchsia-400 via-pink-400 to-violet-400 bg-clip-text text-transparent">center stage.</span></h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-neutral-300 sm:text-lg">Create and curate the movies and shows your viewers discover on Flixo.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/admin/add-movies" className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-fuchsia-600 to-pink-600 px-6 py-3 text-sm font-bold text-white shadow-lg shadow-fuchsia-900/30 transition hover:brightness-110">
              <Plus size={18} /> Add a movie
            </Link>
            <Link href="/admin/add-series" className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-6 py-3 text-sm font-bold text-white backdrop-blur-md transition hover:bg-white/20">
              <Plus size={18} /> Add a series
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-12 sm:px-8 sm:py-16">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.25em] text-fuchsia-300">Workspace</p>
            <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Manage your catalogue</h2>
          </div>
          <p className="text-sm text-neutral-500">Everything you need to keep Flixo fresh.</p>
        </div>
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {actions.map(({ title, description, href, icon: Icon, label }) => (
            <Link key={href} href={href} className="group relative min-h-52 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.045] p-6 transition duration-300 hover:-translate-y-1 hover:border-fuchsia-400/40 hover:bg-white/[0.075] hover:shadow-xl hover:shadow-fuchsia-950/20">
              <div className="absolute -right-16 -top-16 h-40 w-40 rounded-full bg-fuchsia-500/10 blur-3xl transition group-hover:bg-fuchsia-500/20" />
              <div className="relative flex items-start justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-fuchsia-400/20 bg-gradient-to-br from-fuchsia-500/20 to-violet-500/10 text-fuchsia-300"><Icon size={24} /></span>
                <ArrowUpRight size={19} className="text-neutral-500 transition group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:text-fuchsia-300" />
              </div>
              <div className="relative mt-8">
                <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-fuchsia-400">{label}</span>
                <h3 className="mt-1 text-xl font-bold text-white">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-neutral-400">{description}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
