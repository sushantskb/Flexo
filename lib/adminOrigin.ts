import type { NextApiRequest } from 'next';
export function adminOrigin(req?: Pick<NextApiRequest,'headers'>) {
 const configured = process.env.RENDER_EXTERNAL_URL || process.env.NEXTAUTH_URL;
 const host = req?.headers.host;
 if (host && /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/.test(host)) return `http://${host}`;
 if (configured) {
  const url = new URL(configured);
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid admin public URL.');
  return url.origin;
 }
 throw new Error('Configure NEXTAUTH_URL or RENDER_EXTERNAL_URL for public email links.');
}
