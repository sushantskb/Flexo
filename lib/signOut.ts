import { signOut } from "next-auth/react";

// End the session before clearing local selection or navigating. Do not follow
// a server-returned URL: an old callback cookie may name another deployment.
export async function signOutOnCurrentOrigin(onSignedOut?: () => void) {
  const destination = new URL("/auth", window.location.origin).href;
  const response = await signOut({ redirect: false, callbackUrl: destination });
  if (!response?.url) throw new Error("Could not finish signing out.");
  onSignedOut?.();
  window.location.replace(destination);
}
