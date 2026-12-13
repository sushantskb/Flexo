import { withBunnyMigrationGuard } from "@/lib/withBunnyMigrationGuard";
import { NextApiRequest, NextApiResponse } from "next";


import serverAuth from "@/lib/serverAuth";
import prismadb from "@/lib/prismadb";

async function handler(
    req: NextApiRequest,
    res: NextApiResponse
) {
    try {
        if (req.method === "POST") {
            await serverAuth(req);

            const { region } = req.body;

            await prismadb.region.create({
                data: {
                    region
                }
            });

            return res.status(200).json("Region added successfully");
        }


        return res.status(405).end();
    } catch (error) {
        console.log(error);
        return res.status(400).end();
    }
}

export default withBunnyMigrationGuard(handler);
