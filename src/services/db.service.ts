import mongoose, { Document, Schema, model } from 'mongoose';
import { getEnv } from '../config/env.js';

// ─── Job Schema ────────────────────────────────────────────────────────────────

export type JobStatus = 'pending' | 'analyzed' | 'ignored';

export interface IJob extends Document {
  jobId: string;
  title: string;
  description: string;
  url: string;
  source: string;
  status: JobStatus;
  isRelevant: boolean;
  budget?: string;
  summary?: string;
  createdAt: Date;
}

const jobSchema = new Schema<IJob>(
  {
    jobId:       { type: String, required: true, unique: true },
    title:       { type: String, required: true },
    description: { type: String, required: false, default: '' },
    url:         { type: String, required: true },
    source:      { type: String, required: true },
    status: {
      type:    String,
      enum:    ['pending', 'analyzed', 'ignored'] satisfies JobStatus[],
      default: 'pending',
    },
    isRelevant: { type: Boolean, required: true, default: false },
    budget:     { type: String },
    summary:    { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

const TTL_7_DAYS = 7 * 24 * 60 * 60; // 604800 seconds
jobSchema.index({ createdAt: 1 }, { expireAfterSeconds: TTL_7_DAYS });

export const Job = model<IJob>('Job', jobSchema);

// ─── Connection ────────────────────────────────────────────────────────────────

export async function connectDB(): Promise<void> {
  const uri = getEnv('MONGODB_URI');

  mongoose.connection.on('disconnected', () =>
    console.warn('[DB] MongoDB disconnected — will auto-reconnect')
  );

  try {
    await mongoose.connect(uri);
    console.log('[DB] Connected to MongoDB');
  } catch (error) {
    console.error('[DB] Initial connection failed:', error);
    throw error;
  }
}

export async function isDuplicate(jobId: string): Promise<boolean> {
  const exists = await Job.exists({ jobId });
  return exists !== null;
}

export async function findJobById(id: string): Promise<IJob | null> {
  return Job.findById(id).exec();
}

export async function updateJobStatus(id: string, status: JobStatus): Promise<void> {
  await Job.findByIdAndUpdate(id, { status }).exec();
}
