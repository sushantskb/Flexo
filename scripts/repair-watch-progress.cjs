// Run once against the shared database. Preserves all watch records.
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const db = new PrismaClient();
(async () => {
 const result = await db.$runCommandRaw({listIndexes:'WatchProgress'});
 for (const index of result.cursor.firstBatch) {
   const keys = Object.keys(index.key);
   if (index.unique && keys.length === 2 && keys.includes('movieId') && (keys.includes('profileId') || keys.includes('userId'))) {
     await db.$runCommandRaw({dropIndexes:'WatchProgress',index:index.name});
     console.log('Removed conflicting index:',index.name);
   }
 }
 await db.$runCommandRaw({createIndexes:'WatchProgress',indexes:[
   {key:{profileId:1,movieId:1},name:'WatchProgress_profileId_movieId_idx'},
   {key:{userId:1,movieId:1},name:'WatchProgress_userId_movieId_idx'},
   {key:{profileId:1,episodeId:1},name:'WatchProgress_profileId_episodeId_idx'},
   {key:{userId:1,episodeId:1},name:'WatchProgress_userId_episodeId_idx'},
 ]});
 console.log('Watch progress indexes repaired; records preserved.');
})().catch(error=>{console.error(error.message);process.exitCode=1}).finally(()=>db.$disconnect());
