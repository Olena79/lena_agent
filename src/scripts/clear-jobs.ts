import 'dotenv/config';
import mongoose from 'mongoose';
import { getEnv } from '../config/env.js';

async function clearJobs(): Promise<void> {
  const uri = getEnv('MONGODB_URI');
  await mongoose.connect(uri);
  console.log('[clear-jobs] Connected to MongoDB');

  const result = await mongoose.connection.collection('jobs').deleteMany({});
  console.log(`[clear-jobs] Deleted ${result.deletedCount} job(s) from the collection`);

  await mongoose.disconnect();
  console.log('[clear-jobs] Done');
}

clearJobs().catch((err) => {
  console.error('[clear-jobs] Error:', err);
  process.exit(1);
});
