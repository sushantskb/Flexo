// NextAuth validates sign-in, sign-out, and stored callback URLs here.
export function sameOriginAuthRedirect({
  url,
  baseUrl,
}: {
  url: string;
  baseUrl: string;
}) {
  const base = new URL(baseUrl);
  try {
    const target = new URL(url, base.origin);
    if (
      ["http:", "https:"].includes(target.protocol) &&
      target.origin === base.origin &&
      !target.username &&
      !target.password
    )
      return target.href;
  } catch {
    /* Malformed callback URLs return to this app's sign-in page. */
  }
  return new URL("/auth", base.origin).href;
}
