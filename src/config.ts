import 'dotenv/config';

export interface Config {
  mongoUri: string;
  googleClientIds: string[];
  frontendUrl: string;
  allowedOrigins: string[];
  production: boolean;
  sessionDays: number;
  cookieSameSite: 'lax' | 'none';
}
export function loadConfig(): Config {
  const required = (key: string) => {
    const value = process.env[key]?.trim();
    if (!value) throw new Error(`Missing environment variable: ${key}`);
    return value;
  };
  const production = process.env.NODE_ENV === 'production';
  const frontendUrl = new URL(required('FRONTEND_URL')).origin;
  const allowedOrigins = (process.env.CORS_ORIGINS || frontendUrl).split(',').map(v => new URL(v.trim()).origin);
  if (production && [frontendUrl, ...allowedOrigins].some(v => !v.startsWith('https://'))) {
    throw new Error('Production frontend and CORS origins must use HTTPS');
  }
  const cookieSameSite = process.env.COOKIE_SAME_SITE || 'lax';
  if (!['lax', 'none'].includes(cookieSameSite) || (cookieSameSite === 'none' && !production)) throw new Error('COOKIE_SAME_SITE must be lax, or none in production');
  return {
    mongoUri: required('MONGODB_URI'),
    googleClientIds: required('GOOGLE_CLIENT_IDS').split(',').map(v => v.trim()).filter(Boolean),
    frontendUrl, allowedOrigins, production, sessionDays: 30, cookieSameSite: cookieSameSite as 'lax' | 'none',
  };
}
