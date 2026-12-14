import Input from "@/components/Input";
import { getServerSession } from "next-auth/next";
import { signIn } from "next-auth/react";
import { useRouter } from "next/router";
import { useCallback, useEffect, useState } from "react";
import { FaGithub } from "react-icons/fa";
import { FcGoogle } from "react-icons/fc";
import { authOptions } from "./api/auth/[...nextauth]";

export async function getServerSideProps(context: any) {
  const session = await getServerSession(context.req, context.res, authOptions);

  if (session) {
    return {
      redirect: {
        destination: "/admin",
        permanent: false,
      },
    };
  }

  return {
    props: {},
  };
}

const Auth = () => {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  // Pick up ?error= param set by the index gateway redirect or NextAuth
  useEffect(() => {
    const raw = router.query.error as string | undefined;
    if (!raw) return;

    const errorMap: Record<string, string> = {
      AccessDenied: "You are not an admin. Access denied.",
      CredentialsSignin: "Incorrect email or password.",
      OAuthAccountNotLinked: "This email is already linked to another account.",
    };

    setError(errorMap[raw] ?? decodeURIComponent(raw));
  }, [router.query.error]);


  const login = useCallback(async () => {
    setError("");
    setIsLoading(true);
    try {
      const res = await signIn("credentials", {
        email,
        password,
        redirect: false,
        callbackUrl: "/admin",
      });

      if (res?.error) {
        const errMap: Record<string, string> = {
          AccessDenied: "You are not an admin. Access denied.",
          CredentialsSignin: "Incorrect email or password.",
          "Access Denied: Admin role required": "You are not an admin. Access denied.",
        };
        setError(errMap[res.error] ?? res.error);
      } else {
        router.push("/admin");
      }
    } catch (err) {
      console.error(err);
      setError("An unexpected error occurred. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }, [email, password, router]);

  return (
    <main className="glass-auth">
      <header className="auth-header">
        <span className="auth-brand">Flixo<span className="text-[#c4a7ed]">.</span></span>
        <span className="auth-eyebrow">Admin studio</span>
      </header>
      <div className="auth-stage">
        <section className="glass-auth-card" aria-labelledby="signin-title">
          <div className="mb-7 flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-[#c4a7ed]" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /><path d="M12 14v3" /></svg>
          </div>
          <p className="auth-eyebrow">Your workspace, behind the scenes</p>
          <h1 id="signin-title" className="mt-3 text-3xl font-semibold tracking-tight">Welcome back.</h1>
          <p className="mt-3 text-sm leading-relaxed text-[#b0aab9]">Sign in to manage your catalogue.</p>
          {error && <div id="signin-error" role="alert" className="mt-6 rounded-xl border border-red-400/20 bg-red-400/[0.07] px-4 py-3 text-sm text-red-200">{error}</div>}
          <form className="mt-8 space-y-5" aria-busy={isLoading} aria-describedby={error ? "signin-error" : undefined} onSubmit={(event) => { event.preventDefault(); if (!isLoading && email && password) void login(); }}>
            <Input id="email" label="Email address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Input id="password" label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="submit" disabled={isLoading || !email || !password} className="glass-cta w-full rounded-xl px-5 py-3 text-sm font-semibold transition-colors">
              {isLoading ? "Signing in…" : "Sign in"}
            </button>
          </form>
          <div className="my-7 flex items-center gap-4"><div className="h-px flex-1 bg-white/[0.08]" /><span className="text-xs text-[#96909f]">Or continue with</span><div className="h-px flex-1 bg-white/[0.08]" /></div>
          <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
            <button type="button" disabled={isLoading} onClick={() => signIn("google", { callbackUrl: "/admin" })} className="glass-inset flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-medium transition-colors hover:bg-white/[0.06]"><FcGoogle size={18} aria-hidden="true" />Google</button>
            <button type="button" disabled={isLoading} onClick={() => signIn("github", { callbackUrl: "/admin" })} className="glass-inset flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-medium transition-colors hover:bg-white/[0.06]"><FaGithub size={18} aria-hidden="true" />GitHub</button>
          </div>
          <p className="mt-7 border-t border-white/[0.06] pt-5 text-center text-xs leading-relaxed text-[#96909f]">Access is limited to authorized administrators.</p>
        </section>
      </div>
      <footer className="auth-footer">Flixo · Catalogue administration</footer>
    </main>
  );
};

export default Auth;
