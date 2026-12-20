import { PrismaClient } from "@prisma/client";

const cached = global.prismadb;
const client = cached && cached.publishNotification && cached.emailPublishLink && cached.adminImageUpload ? cached : new PrismaClient();

if (process.env.NODE_ENV === "production") global.prismadb = client;

export default client;
