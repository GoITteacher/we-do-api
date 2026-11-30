import mongoose from 'mongoose';
import { models } from './models/index.js';

export function mongoConnector(uri: string) {
  let pending: Promise<void> | undefined;
  let initialized = false;
  return async () => {
    if (mongoose.connection.readyState === 1 && initialized) return;
    pending ??= (async () => {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
      // Collections and unique indexes must exist before the first transaction.
      await Promise.all(models.map(model => model.init()));
      initialized = true;
    })();
    try { await pending; } finally { pending = undefined; }
  };
}
