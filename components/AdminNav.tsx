import Link from "next/link";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import { signOutOnCurrentOrigin } from "@/lib/signOut";
import { useEffect, useRef, useState } from "react";
import {
  BarChart3,
  ChevronDown,
  Clapperboard,
  Film,
  Home,
  LogOut,
  MapPin,
  Radio,
  Tv,
} from "lucide-react";

const items = [
  { label: "Overview", href: "/admin", icon: Home },
  { label: "Audience", href: "/admin/analytics", icon: BarChart3 },
  { label: "Movies", href: "/admin/movies", icon: Film },
  { label: "Series", href: "/admin/manage-series", icon: Tv },
  { label: "Video hosting", href: "/admin/video-hosting", icon: Radio },
  { label: "Regions", href: "/admin/add-regions", icon: MapPin },
];

export default function AdminNav() {
  const router = useRouter();
  const { data: session } = useSession();
  const [accountOpen, setAccountOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const accountRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const name = session?.user?.name || "Administrator";
  const active = (href: string) =>
    href === "/admin"
      ? router.pathname === href
      : router.pathname.startsWith(href) ||
        (href === "/admin/movies" && router.pathname === "/admin/add-movies") ||
        (href === "/admin/manage-series" &&
          router.pathname === "/admin/add-series");

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!accountRef.current?.contains(event.target as Node))
        setAccountOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAccountOpen(false);
        if (accountRef.current?.contains(document.activeElement))
          accountButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);

  return (
    <>
      <header className="admin-nav studio-header">
        <Link
          href="/admin"
          className="studio-brand"
          aria-label="Flixo Studio home"
        >
          <span className="studio-brand-mark">
            <Clapperboard size={21} strokeWidth={1.7} />
          </span>
          <span>
            Flixo <span className="studio-brand-secondary">Studio</span>
          </span>
        </Link>
        <nav className="studio-top-nav" aria-label="Main navigation">
          {items.slice(0, 4).map(({ label, href }) => (
            <Link
              key={href}
              href={href}
              aria-current={active(href) ? "page" : undefined}
              className={active(href) ? "is-active" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
        <div
          className="studio-account"
          ref={accountRef}
          onBlur={(event) => {
            if (
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            )
              setAccountOpen(false);
          }}
        >
          <button
            ref={accountButtonRef}
            type="button"
            className="studio-account-chip"
            aria-expanded={accountOpen}
            aria-controls="studio-account-dropdown"
            onClick={() => setAccountOpen(!accountOpen)}
          >
            <span className="studio-avatar">
              {(session?.user?.name || session?.user?.email || "A")
                .charAt(0)
                .toUpperCase()}
            </span>
            <span className="studio-account-name">{name}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </button>
          {accountOpen && (
            <div
              id="studio-account-dropdown"
              className="studio-account-dropdown"
            >
              <p>{name}</p>
              <span>{session?.user?.email || "Studio account"}</span>
              <button
                type="button"
                disabled={signingOut}
                onClick={async () => {
                  setSigningOut(true);
                  setLogoutError("");
                  try {
                    await signOutOnCurrentOrigin();
                  } catch {
                    setSigningOut(false);
                    setLogoutError("Could not sign out. Please try again.");
                  }
                }}
              >
                <LogOut size={16} />
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
              {logoutError && (
                <p role="alert" className="mt-2 text-xs text-red-300">
                  {logoutError}
                </p>
              )}
            </div>
          )}
        </div>
        <nav className="studio-mobile-tools" aria-label="Workspace tools">
          {items.slice(4).map(({ label, href }) => (
            <Link
              key={href}
              href={href}
              aria-current={active(href) ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      </header>
      <aside className="admin-nav studio-rail">
        <nav aria-label="Workspace navigation">
          {items.map(({ label, href, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              title={label}
              aria-label={label}
              aria-current={active(href) ? "page" : undefined}
              className={active(href) ? "is-active" : undefined}
            >
              <Icon size={19} strokeWidth={1.65} />
            </Link>
          ))}
        </nav>
      </aside>
    </>
  );
}
