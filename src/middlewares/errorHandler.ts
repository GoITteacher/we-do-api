import type { ErrorRequestHandler } from 'express';
import { isCelebrateError } from 'celebrate';
import mongoose from 'mongoose';
import { ApiError } from '../utils/http.js';

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (isCelebrateError(error)) {
    const details = [...error.details.entries()].flatMap(([segment, value]) =>
      value.details.map(detail => ({ field: `${segment}.${detail.path.join('.')}`, message: detail.message })));
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Request validation failed', details } });
    return;
  }
  if (error instanceof ApiError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } }); return;
  }
  if (error?.code === 11000) {
    res.status(409).json({ error: { code: 'CONFLICT', message: 'A record with this unique value already exists' } }); return;
  }
  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError || error?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid request data' } }); return;
  }
  if (error?.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'JSON body exceeds 32 KB' } }); return;
  }
  console.error('Request failed', error instanceof Error ? error.name : 'Unknown error');
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' } });
};
