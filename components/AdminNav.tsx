import Link from "next/link";
import { useRouter } from "next/router";
import { signOut, useSession } from "next-auth/react";
import { LogOut } from "lucide-react";

const items = [
  { label: "Overview", href: "/admin" },
  { label: "Movies", href: "/admin/movies" },
  { label: "Series", href: "/admin/manage-series" },
  { label: "Video Hosting", href: "/admin/video-hosting" },
  { label: "Regions", href: "/admin/add-regions" },
];

export default function AdminNav() {
  const router = useRouter();
  const { data: session } = useSession();

  return (
    <header className="admin-nav glass-nav sticky top-0 z-50 border-b border-white/10">
      <div className="mx-auto flex h-20 max-w-7xl items-center gap-8 px-4 sm:px-6 lg:px-8">
        <Link href="/admin" className="flex shrink-0 items-center gap-2" aria-label="Flixo admin home">
          <span className="flex h-14 w-32 items-center justify-center overflow-hidden">
            <img src="/logo_transparent.png" alt="Flixo" className="h-40 w-40 max-w-none object-contain" />
          </span>
          <span className="border-l border-white/10 pl-3 text-xs font-medium text-neutral-400">
            Studio
          </span>
        </Link>

        <nav className="hidden h-full items-center gap-7 md:flex" aria-label="Admin navigation">
          {items.map(({ label, href }) => {
            const active = href === "/admin" ? router.pathname === href : router.pathname.startsWith(href);
            return (
              <Link key={href} href={href} className={`group admin-nav-link relative flex h-full items-center text-sm font-medium transition-colors ${active ? "text-white" : "text-neutral-400 hover:text-white"}`}>
                {label}
                <span className={`absolute bottom-5 left-0 h-0.5 w-full rounded-full bg-[#d571a8] transition-opacity duration-150 ${active ? "opacity-100" : "opacity-0 group-hover:opacity-60"}`} />
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-3 sm:gap-4">
          <span className="hidden max-w-44 truncate text-xs text-neutral-400 lg:block">{session?.user?.email}</span>
          <span className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 glass-inset text-sm font-medium text-white" aria-hidden="true">
            {session?.user?.email?.charAt(0).toUpperCase() || "A"}
          </span>
          <button onClick={() => signOut({ callbackUrl: "/auth" })} className="rounded-lg border border-white/10 bg-white/5 p-2.5 text-neutral-300 transition-colors duration-150 hover:bg-white/10 hover:text-white" aria-label="Sign out" title="Sign out">
            <LogOut size={17} />
          </button>
        </div>
      </div>
      <nav className="flex gap-6 overflow-x-auto px-5 pb-3 md:hidden" aria-label="Admin navigation mobile">
        {items.map(({ label, href }) => {
          const active = href === "/admin" ? router.pathname === href : router.pathname.startsWith(href);
          return <Link key={href} href={href} className={`shrink-0 whitespace-nowrap text-xs font-semibold ${active ? "text-[#e9c6f4]" : "text-neutral-400"}`}>{label}</Link>;
        })}
      </nav>
    </header>
  );
}
