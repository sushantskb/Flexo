import "@/styles/globals.css";
import type { AppProps } from "next/app";
import { SessionProvider } from "next-auth/react";
import { ToastProvider } from "@/components/Toast";
import AdminNav from "@/components/AdminNav";
import { useRouter } from "next/router";

export default function App({ Component, pageProps: { session, ...pageProps } }: AppProps) {
  const router = useRouter();
  const isAdminPage = router.pathname.startsWith("/admin");
  return (
    <SessionProvider session={session}>
      <ToastProvider>
        {isAdminPage && <AdminNav />}
        <Component {...pageProps} />
      </ToastProvider>
    </SessionProvider>
  );
}
