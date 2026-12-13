import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import axios from "axios";
import useSWR, { useSWRConfig } from "swr";
import { ArrowLeft, Camera, Check, Loader2 } from "lucide-react";
import fetcher from "@/lib/fetcher";
import { AVATARS } from "@/lib/profileAvatars";
import { uploadToCloudinary } from "@/lib/uploadToCloudinary";
import { useSelectionStore } from "@/zustand/useSelectStore";

export default function AccountSettingsPage() {
  const router = useRouter();
  const profileId = typeof router.query.profileId === "string" ? router.query.profileId : undefined;
  const endpoint = `/api/account-settings${profileId ? `?profileId=${encodeURIComponent(profileId)}` : ""}`;
  const { data, error, mutate: refresh } = useSWR(router.isReady ? endpoint : null, fetcher);
  const { mutate } = useSWRConfig();
  const { profile, setUser, setProfile } = useSelectionStore();
  const [name, setName] = useState("");
  const [image, setImage] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const targetRef = useRef(endpoint);
  targetRef.current = endpoint;

  useEffect(() => {
    setName(data?.name ?? "");
    setImage(data?.image ?? "");
    setFile(null);
    setMessage("");
    setSaved(false);
  }, [data?.id, endpoint]);

  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || !name.trim()) return;
    setSaving(true);
    setMessage("");
    setSaved(false);
    const target = endpoint;
    try {
      const avatar = file ? await uploadToCloudinary(file) : image;
      const { data: updated } = await axios.patch(target, { name: name.trim(), image: avatar });
      // Read the latest selection so saving never switches the active viewer.
      const selection = useSelectionStore.getState();
      if (profileId && selection.profile?.id === updated.id) setProfile({ ...updated, image: updated.image || undefined });
      if (!profileId && selection.user?.id === updated.id) setUser({ ...updated, image: updated.image || undefined });
      await Promise.all([mutate("/api/current"), mutate("/api/profiles/"), ...(profileId ? [mutate(`/api/profiles/profile?profileId=${profileId}`)] : [])]);
      if (targetRef.current === target) {
        await refresh(updated, false);
        setName(updated.name);
        setImage(updated.image || "");
        setFile(null);
        setSaved(true);
        setMessage("Changes saved.");
      }
    } catch (err) {
      if (targetRef.current === target) setMessage(axios.isAxiosError(err) ? err.response?.data?.message || "Could not save changes. Please try again." : "Image upload failed. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#08080b] text-white">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
        <Link href="/"><img src="/logo_transparent.png" alt="Flixo home" className="h-16 w-32 object-cover" /></Link>
        <Link href="/profiles" className="flex items-center gap-2 text-sm text-neutral-400 hover:text-white"><ArrowLeft size={16} /> Profiles</Link>
      </header>
      <main className="mx-auto max-w-3xl px-6 pb-20 pt-8">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-fuchsia-300">Make it yours</p>
        <h1 className="text-3xl font-bold sm:text-4xl">Account Settings</h1>
        <p className="mt-3 text-sm text-neutral-400">{profileId ? "Edit this profile’s name and avatar." : "Update your account name and avatar."}</p>
        <nav aria-label="Settings scope" className="my-8 flex flex-wrap gap-3">
          <Link href="/account-settings" aria-current={!profileId ? "page" : undefined} className={`rounded-full border px-4 py-2 text-sm ${!profileId ? "border-fuchsia-400/40 bg-fuchsia-500/10 text-fuchsia-200" : "border-white/10 text-neutral-400"}`}>Account</Link>
          {profile && <Link href={`/account-settings?profileId=${profile.id}`} aria-current={profileId === profile.id ? "page" : undefined} className={`rounded-full border px-4 py-2 text-sm ${profileId === profile.id ? "border-fuchsia-400/40 bg-fuchsia-500/10 text-fuchsia-200" : "border-white/10 text-neutral-400"}`}>{profile.name}’s profile</Link>}
        </nav>
        {error ? <div role="alert" className="rounded-2xl border border-red-500/20 p-6 text-red-300">Unable to load settings. <button onClick={() => refresh()} className="underline">Try again</button></div> : !data ? <div role="status" className="flex items-center gap-3 py-16 text-neutral-400"><Loader2 className="animate-spin" /> Loading settings…</div> : (
          <form onSubmit={save} className="rounded-3xl border border-white/10 bg-white/[0.03] p-6 sm:p-8">
            <fieldset disabled={saving} className="space-y-8 disabled:opacity-60">
              <div className="flex flex-wrap items-center gap-6">
                <img src={preview || image || `https://api.dicebear.com/9.x/adventurer/svg?seed=${encodeURIComponent(name || "Viewer")}`} alt="Avatar preview" className="h-28 w-28 rounded-2xl bg-white/5 object-cover ring-1 ring-white/10" />
                <div><button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-2 rounded-xl border border-white/15 px-4 py-3 text-sm font-semibold transition hover:bg-white/10"><Camera size={17} /> Upload image</button><p className="mt-2 text-xs text-neutral-500">JPG, PNG or WebP · up to 5 MB</p></div>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Upload avatar image" onChange={(event) => {
                  const selected = event.target.files?.[0];
                  event.target.value = "";
                  if (!selected) return;
                  setSaved(false);
                  if (!["image/jpeg", "image/png", "image/webp"].includes(selected.type) || selected.size > 5 * 1024 * 1024) { setMessage("Choose a JPG, PNG or WebP image smaller than 5 MB."); return; }
                  setFile(selected); setMessage("");
                }} />
              </div>
              <div><label htmlFor="display-name" className="mb-2 block text-sm font-semibold">{profileId ? "Profile name" : "Account name"}</label><input id="display-name" required maxLength={50} value={name} onChange={(event) => { setName(event.target.value); setSaved(false); setMessage(""); }} className="w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 outline-none focus:border-fuchsia-400 focus:ring-1 focus:ring-fuchsia-400" /></div>
              <div><h2 className="text-sm font-semibold">Or choose an avatar</h2><div className="mt-4 grid grid-cols-4 gap-3 sm:grid-cols-6">{AVATARS.map((avatar) => <button key={avatar.id} type="button" aria-label={`Choose ${avatar.label} avatar`} aria-pressed={!file && image === avatar.src} onClick={() => { setImage(avatar.src); setFile(null); setMessage(""); setSaved(false); }} className={`relative aspect-square overflow-hidden rounded-xl border-2 transition hover:border-fuchsia-400 ${!file && image === avatar.src ? "border-fuchsia-400 bg-fuchsia-500/10" : "border-white/10 bg-black/20"}`}><img src={avatar.src} alt="" className="h-full w-full object-cover" />{!file && image === avatar.src && <Check className="absolute bottom-1 right-1 h-5 w-5 rounded-full bg-fuchsia-600 p-0.5" />}</button>)}</div></div>
              <div className="flex flex-wrap items-center gap-4"><button type="submit" disabled={!name.trim()} className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-fuchsia-500 to-violet-600 px-6 py-3 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50">{saving && <Loader2 size={16} className="animate-spin" />}{saving ? "Saving…" : "Save changes"}</button><Link href="/profiles" className="text-sm text-neutral-400 hover:text-white">Cancel</Link></div>
            </fieldset>
            {message && <p role={saved ? "status" : "alert"} className={`mt-5 text-sm ${saved ? "text-emerald-300" : "text-red-300"}`}>{message}</p>}
          </form>
        )}
      </main>
    </div>
  );
}
