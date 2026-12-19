import type { NextApiRequest, NextApiResponse } from 'next';
import serverAuth from '@/lib/serverAuth';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).end();
  try {
    const { currentUser } = await serverAuth(req);
    if (currentUser.role !== 'admin') return res.status(403).end();
    const token = (process.env.TMDB_API_READ_ACCESS_TOKEN || process.env.TMDB_API_KEY || "").trim();
    if (!token) return res.status(503).json({message:'Add TMDB_API_READ_ACCESS_TOKEN to the admin environment, then restart the service.'});
    const kind = req.query.kind === 'movie' ? 'movie' : req.query.kind === 'series' ? 'tv' : null;
    if (!kind) return res.status(400).end();
    let path: string;
    const params = new URLSearchParams({language:'en-US'});
    if (req.query.id) {
      if (typeof req.query.id !== 'string' || !/^[1-9]\d{0,9}$/.test(req.query.id)) return res.status(400).end();
      path = `/${kind}/${req.query.id}`;
      params.set("append_to_response", kind === "tv" ? "aggregate_credits,content_ratings" : "credits,release_dates");
    } else {
      const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (query.length < 2 || query.length > 200) return res.status(400).json({message:'Enter a title between 2 and 200 characters.'});
      path = `/search/${kind}`; params.set('query',query);params.set('include_adult','false');
    }
    const bearer = token.split('.').length === 3;
    if (!bearer) params.set('api_key', token);
    const response = await fetch(`https://api.themoviedb.org/3${path}?${params}`,{headers:{...(bearer ? {Authorization:`Bearer ${token}`} : {}),Accept:'application/json'},signal:AbortSignal.timeout(12000)});
    if (!response.ok) return res.status(502).json({message:response.status === 401 ? 'TMDB rejected the API credential. Check the admin environment.' : 'TMDB is unavailable or rate limiting requests. Try again shortly.'});
    const data = await response.json();
    if (!req.query.id) return res.json({results:(data.results || []).slice(0,12).map((item:any)=>({id:item.id,title:item.title || item.name,year:(item.release_date || item.first_air_date || '').slice(0,4),overview:item.overview || ''}))});
    const details = data;
    const credits = data.credits || data.aggregate_credits || {};
    const portrait=(path:unknown)=>typeof path==='string' && /^\/[a-zA-Z0-9_.-]+$/.test(path)?`https://image.tmdb.org/t/p/w185${path}`:'';
    const cast=(credits.cast || []).map((person:any)=>({name:person.name,character:person.character || (person.roles || []).map((role:any)=>role.character).filter(Boolean).join(' / '),imageUrl:portrait(person.profile_path)}));
    const jobs = new Set(['Director','Writer','Screenplay','Story','Creator','Executive Producer','Producer','Original Music Composer','Director of Photography']);
    const crew=(credits.crew || []).flatMap((person:any)=>{
      const roles = person.jobs || [{job:person.job}];
      const labels=roles.map((role:any)=>role.job).filter((job:string)=>jobs.has(job));
      return labels.length ? [{name:person.name,character:labels.join(' / '),imageUrl:portrait(person.profile_path)}] : [];
    });
    const runtime = details.runtime || details.episode_run_time?.[0];
    const certification = kind === 'movie'
      ? details.release_dates?.results?.find((entry:any)=>entry.iso_3166_1==='US')?.release_dates?.find((entry:any)=>entry.certification)?.certification
      : details.content_ratings?.results?.find((entry:any)=>entry.iso_3166_1==='US')?.rating;
    return res.json({cast,crew,text:{
      title:details.title || details.name || '', description:details.overview || '',
      genre:(details.genres || []).map((entry:any)=>entry.name).join(', '),
      duration:runtime ? `${Math.floor(runtime/60) ? `${Math.floor(runtime/60)}h ` : ''}${runtime%60}m`.trim() : '',
    },metadata:{
      releaseYear:(details.release_date || details.first_air_date || '').slice(0,4),
      maturityRating:certification || '', studio:(details.production_companies || []).map((entry:any)=>entry.name).join(', '),
      budget:details.budget > 0 ? `USD ${Number(details.budget).toLocaleString('en-US')}` : '',
    }});
  } catch(error) {
    const message=error instanceof Error ? error.message : '';
    if (message==='Not signed in' || message==='Not authorized') return res.status(message==='Not signed in'?401:403).end();
    return res.status(502).json({message:'Could not fetch TMDB data. Try again.'});
  }
}
