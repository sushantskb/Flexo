import { ConfirmProvider } from "@/components/ConfirmDialog";
import "@/styles/globals.css";
import "@/styles/studio-dashboard.css";
import "@/styles/catalogue-create.css";
import type { AppProps } from "next/app";
import { SessionProvider } from "next-auth/react";
import { ToastProvider } from "@/components/Toast";
import AdminNav from "@/components/AdminNav";
import { useRouter } from "next/router";

export default function App({
  Component,
  pageProps: { session, ...pageProps },
}: AppProps) {
  const router = useRouter();
  const isAdminPage = router.pathname.startsWith("/admin");
  const hasGlassBackdrop = isAdminPage || router.pathname === "/auth";
  return (
    <SessionProvider session={session}>
      <ToastProvider>
      <ConfirmProvider>
        <div
          className={
            isAdminPage
              ? "studio-shell"
              : hasGlassBackdrop
                ? "studio-auth-shell"
                : undefined
          }
        >
          {hasGlassBackdrop && (
            <div className="glass-backdrop" aria-hidden="true">
              <span className="glass-backdrop-light glass-backdrop-light-one" />
              <span className="glass-backdrop-light glass-backdrop-light-two" />
            </div>
          )}
          {isAdminPage && <AdminNav />}
          <div className={isAdminPage ? "studio-content" : "relative z-10"}>
            <Component {...pageProps} />
          </div>
        </div>
      </ConfirmProvider>
      </ToastProvider>
    </SessionProvider>
  );
}
