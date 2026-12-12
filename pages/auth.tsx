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

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") login();
  };

  return (
    <main className="glass-auth min-h-screen text-[#ededed] lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(440px,0.85fr)]">
      <div className="relative hidden min-h-screen overflow-hidden border-r border-white/10 lg:block">
        <div className="absolute inset-x-0 top-0 bottom-56 overflow-hidden"><img src="/images/landing/landing_page_hero.png" alt="" className="absolute left-1/2 -top-[22%] h-[155%] w-auto max-w-none -translate-x-1/2" style={{ maskImage: "linear-gradient(to bottom, transparent, black 38%)" }} /></div>
        <div className="absolute inset-x-0 top-0 bottom-56 bg-black/35" />
        <div className="absolute inset-x-0 bottom-0 h-56 border-t border-white/10 glass-surface" />
        <div className="absolute bottom-10 left-12 right-12 max-w-lg">
          <p className="mb-4 text-sm text-[#d571a8]">Flixo · Admin workspace</p>
          <h1 className="text-3xl font-medium leading-tight tracking-tight xl:text-4xl">The catalogue begins here.</h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-[#c4c4c7]">A quieter place to bring every film, series, and story to the screen.</p>
        </div>
      </div>
      <div className="flex min-h-screen items-center justify-center px-6 py-12 sm:px-10 lg:px-14">
        <div className="glass-auth-card w-full max-w-md">
          <div className="mb-14 flex items-center justify-between border-b border-white/10 pb-6">
            <div className="h-11 w-36 overflow-hidden"><img src="/logo_transparent.png" alt="Flixo" className="h-32 w-32 -translate-y-11 object-contain" /></div>
            <span className="text-xs text-[#85858b]">Admin access</span>
          </div>
          <p className="text-sm text-[#d571a8]">Welcome back</p>
          <h2 className="mt-3 text-3xl font-medium tracking-tight sm:text-4xl">Sign in to Flixo</h2>
          <p className="mt-3 text-sm leading-relaxed text-[#a1a1a6]">Manage the catalogue and keep every release moving.</p>
          {error && <div role="alert" className="mt-8 rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>}
          <div className="mt-9 space-y-5" onKeyDown={handleKeyDown}>
            <Input id="email" label="Email address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Input id="password" label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" onClick={login} disabled={isLoading || !email || !password} className="glass-cta mt-2 w-full rounded-xl px-5 py-3.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50">
              {isLoading ? "Signing in…" : "Sign in"}
            </button>
          </div>
          <div className="my-8 flex items-center gap-4"><div className="h-px flex-1 bg-white/10" /><span className="text-xs text-[#85858b]">Or continue with</span><div className="h-px flex-1 bg-white/10" /></div>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => signIn("google", { callbackUrl: "/admin" })} className="flex items-center justify-center gap-2 rounded-[10px] border border-white/10 glass-inset px-4 py-3 text-sm font-medium text-[#ededed] transition-colors hover:bg-white/15"><FcGoogle size={18} />Google</button>
            <button type="button" onClick={() => signIn("github", { callbackUrl: "/admin" })} className="flex items-center justify-center gap-2 rounded-[10px] border border-white/10 glass-inset px-4 py-3 text-sm font-medium text-[#ededed] transition-colors hover:bg-white/15"><FaGithub size={18} />GitHub</button>
          </div>
          <p className="mt-12 text-xs text-[#85858b]">Restricted to authorized catalogue editors.</p>
        </div>
      </div>
    </main>
  );
};

export default Auth;
