import { createHash } from 'node:crypto';
import type { Response } from 'express';

export const MAX_SESSION_EXTENSIONS = 10;

export function writeSessionCookie(response: Response, token: string, ttlSeconds: number) {
  response.cookie('access_token', token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: ttlSeconds * 1000,
  });
}

// Pre-rotation cookies lack a sid. Derive a stable UUID-sized revocation key
// from signed claims without storing the bearer token or granting renewal.
export function legacySessionKey(subject: string, expiry: number) {
  return createHash('sha256').update(`legacy:${subject}:${expiry}`).digest('hex').slice(0, 32);
}
