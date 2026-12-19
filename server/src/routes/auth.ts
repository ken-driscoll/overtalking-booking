import { Router } from 'express';
import { isHost } from '../lib/hosts.js';

const router = Router();

router.post('/verify-token', async (req, res) => {
  const { accessToken } = req.body as { accessToken?: string };
  if (typeof accessToken !== 'string' || !accessToken) {
    res.status(400).json({ error: 'Missing accessToken' });
    return;
  }

  // Fail closed: without a client ID there's nothing to check the token against.
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    console.error('GOOGLE_CLIENT_ID is not set; refusing sign-in');
    res.status(500).json({ error: 'Sign-in is not configured' });
    return;
  }

  try {
    // An access token proves nothing about *this* app on its own: any app the
    // user signed into with Google holds one that userinfo would accept. Check
    // that Google issued it to our client ID before trusting it, otherwise a
    // third-party site could replay a host's token here and get host rights.
    // POST keeps the token out of URLs and request logs.
    const tokenInfoRes = await fetch('https://oauth2.googleapis.com/tokeninfo', {
      method: 'POST',
      body: new URLSearchParams({ access_token: accessToken }),
    });
    if (!tokenInfoRes.ok) {
      res.status(401).json({ error: 'Invalid access token' });
      return;
    }
    const tokenInfo = await tokenInfoRes.json() as { aud?: string; azp?: string };
    if (tokenInfo.aud !== clientId && tokenInfo.azp !== clientId) {
      res.status(401).json({ error: 'Token was not issued to this app' });
      return;
    }

    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!userInfoRes.ok) {
      res.status(401).json({ error: 'Invalid access token' });
      return;
    }

    const info = await userInfoRes.json() as {
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    if (!info.email) {
      res.status(401).json({ error: 'Could not retrieve email' });
      return;
    }
    // Host rights are granted by email match, so the address must be one Google
    // has verified belongs to this account.
    if (info.email_verified !== true) {
      res.status(401).json({ error: 'Google account email is not verified' });
      return;
    }

    req.session!.user = {
      email: info.email,
      name: info.name ?? info.email,
    };

    res.json({ email: info.email, name: info.name ?? info.email, isHost: isHost(info.email) });
  } catch {
    res.status(401).json({ error: 'Token verification failed' });
  }
});

router.post('/signout', (req, res) => {
  req.session = null;
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  const user = req.session?.user;
  if (!user) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  // isHost is computed per request from HOST_EMAILS, never stored in the cookie.
  res.json({ ...user, isHost: isHost(user.email) });
});

export default router;
