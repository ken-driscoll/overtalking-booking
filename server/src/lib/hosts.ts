import type { RequestHandler } from 'express';

// Host allowlist, read from HOST_EMAILS (comma-separated) on every call rather
// than cached, so removing an address and restarting is the only step needed to
// revoke access. Host status is never stored in the session cookie for the same
// reason: a stale cookie must not keep host rights.
export function getHostEmails(): string[] {
  return (process.env.HOST_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

// verify-token only creates a session for a Google-verified email issued to
// this app's client ID, so an exact case-insensitive match is enough here.
export function isHost(email: string | undefined): boolean {
  if (!email) return false;
  return getHostEmails().includes(email.trim().toLowerCase());
}

export const requireHost: RequestHandler = (req, res, next) => {
  const user = req.session?.user;
  if (!user) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  if (!isHost(user.email)) {
    res.status(403).json({ error: 'Hosts only' });
    return;
  }
  next();
};
