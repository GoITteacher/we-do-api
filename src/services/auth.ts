import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import type { CookieOptions, RequestHandler } from 'express';
import type { Config } from '../config.js';
import { Session, User } from '../database/models/index.js';
import { ApiError, wrap } from '../utils/http.js';

export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const secret = () => randomBytes(32).toString('hex');
export interface GoogleIdentity { sub: string; email: string; name: string; picture?: string }
export type VerifyGoogle = (credential: string) => Promise<GoogleIdentity>;
export function googleVerifier(config: Config): VerifyGoogle {
  const client = new OAuth2Client();
  return async credential => {
    let payload;
    try {
      const ticket = await client.verifyIdToken({ idToken: credential, audience: config.googleClientIds });
      payload = ticket.getPayload();
    } catch {
      throw new ApiError(401, 'INVALID_GOOGLE_TOKEN', 'Google credential is invalid or expired');
    }
    if (!payload?.sub || !payload.email || payload.email_verified !== true) {
      throw new ApiError(401, 'INVALID_GOOGLE_TOKEN', 'A verified Google email is required');
    }
    return { sub: payload.sub, email: payload.email, name: payload.name || payload.email, picture: payload.picture };
  };
}
export function authHandlers(config: Config, verify: VerifyGoogle) {
  const cookieName = config.production ? '__Host-session' : 'session';
  const cookieOptions: CookieOptions = { httpOnly: true, secure: config.production, sameSite: config.cookieSameSite, path: '/' };
  const authenticate = wrap(async (req, _res, next) => {
    const token = req.cookies?.[cookieName];
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in with Google to continue');
    }
    const session = await Session.findOne({ tokenHash: hash(token), expiresAt: { $gt: new Date() } }).select('+csrfToken');
    if (!session) throw new ApiError(401, 'UNAUTHENTICATED', 'Session has expired or was revoked');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const csrf = req.get('X-CSRF-Token') || '';
      if (!timingSafeEqual(Buffer.from(hash(csrf)), Buffer.from(hash(session.csrfToken)))) {
        throw new ApiError(403, 'CSRF_INVALID', 'A valid X-CSRF-Token header is required');
      }
    }
    req.userId = session.userId.toString();
    req.sessionId = session.id;
    next();
  });
  const login = wrap(async (req, res) => {
    const identity = await verify(req.body.credential);
    const profile = { email: identity.email, name: identity.name, picture: identity.picture || null };
    // Google sub, never email, is the stable identity. Legacy password accounts are not linked.
    let user;
    try {
      user = await User.findOneAndUpdate({ googleSub: identity.sub }, { $set: profile }, { upsert: true, new: true, runValidators: true });
    } catch (error: any) {
      if (error?.code !== 11000) throw error;
      user = await User.findOneAndUpdate({ googleSub: identity.sub }, { $set: profile }, { new: true });
    }
    if (!user) throw new ApiError(500, 'INTERNAL_ERROR', 'Could not create user');
    const token = secret(); const csrfToken = secret();
    const expiresAt = new Date(Date.now() + config.sessionDays * 86400000);
    // Replace this browser's previous session on successful login.
    const previous = req.cookies?.[cookieName];
    if (typeof previous === 'string') await Session.deleteOne({ tokenHash: hash(previous) });
    await Session.create({ userId: user._id, tokenHash: hash(token), csrfToken, expiresAt });
    res.cookie(cookieName, token, { ...cookieOptions, expires: expiresAt });
    const publicUser = user.toObject() as Record<string, unknown>;
    delete publicUser.googleSub;
    res.json({ data: { user: publicUser, csrfToken, expiresAt } });
  });
  const csrf = wrap(async (req, res) => {
    const session = await Session.findById(req.sessionId).select('+csrfToken');
    if (!session) throw new ApiError(401, 'UNAUTHENTICATED', 'Session no longer exists');
    const csrfToken = session.csrfToken;
    res.set('Cache-Control', 'no-store').json({ data: { csrfToken } });
  });
  const logout = wrap(async (req, res) => {
    await Session.deleteOne({ _id: req.sessionId });
    res.clearCookie(cookieName, cookieOptions).status(204).end();
  });
  const me = wrap(async (req, res) => {
    const user = await User.findById(req.userId);
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'User no longer exists');
    res.json({ data: user });
  });
  // JSON + custom header makes sign-in a preflighted request. Require the configured browser origin.
  const browserGuard: RequestHandler = (req, _res, next) => {
    if (!config.allowedOrigins.includes(req.get('Origin') || '')) {
      next(new ApiError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed')); return;
    }
    if (req.get('X-Requested-With') !== 'we-do-web') {
      next(new ApiError(403, 'BROWSER_HEADER_REQUIRED', 'X-Requested-With: we-do-web is required')); return;
    }
    next();
  };
  return { authenticate, login, logout, me, csrf, browserGuard };
}
