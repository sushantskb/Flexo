import { NextApiRequest, NextApiResponse } from "next";
import prismadb from "@/lib/prismadb";
import serverAuth from "@/lib/serverAuth";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "PATCH") return res.status(405).end();
  try {
    const { currentUser } = await serverAuth(req);
    const { profileId } = req.query;
    if (profileId !== undefined && (typeof profileId !== "string" || !/^[a-f\d]{24}$/i.test(profileId))) {
      return res.status(400).json({ message: "Invalid profile." });
    }
    const profile = profileId ? await prismadb.profiles.findFirst({ where: { id: profileId, userId: currentUser.id } }) : null;
    if (profileId && !profile) return res.status(404).json({ message: "Profile not found." });
    if (req.method === "GET") {
      return res.status(200).json({ id: profile?.id ?? currentUser.id, name: profile?.name ?? currentUser.name, image: profile?.avatar ?? currentUser.image });
    }
    const { name, image } = req.body ?? {};
    if (typeof name !== "string" || !name.trim() || name.trim().length > 50) {
      return res.status(400).json({ message: "Enter a name between 1 and 50 characters." });
    }
    if (typeof image !== "string" || image.length > 2048) return res.status(400).json({ message: "Choose a valid avatar." });
    if (image) {
      try {
        if (new URL(image).protocol !== "https:") throw new Error();
      } catch {
        return res.status(400).json({ message: "Avatar must be a secure image URL." });
      }
    }
    if (profile) {
      const updated = await prismadb.profiles.update({ where: { id: profile.id }, data: { name: name.trim(), avatar: image } });
      return res.status(200).json({ id: updated.id, name: updated.name, image: updated.avatar });
    }
    const updated = await prismadb.user.update({ where: { id: currentUser.id }, data: { name: name.trim(), image: image || null }, select: { id: true, name: true, image: true } });
    return res.status(200).json(updated);
  } catch (error) {
    if (error instanceof Error && error.message === "Not signed in") return res.status(401).json({ message: "Sign in to edit your settings." });
    return res.status(500).json({ message: "Could not save settings. Please try again." });
  }
}
