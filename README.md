# Overtalking Booking

Guest booking site for the [Overtalking Podcast](https://overtalkingpod.libsyn.com/). Guests sign in with Google, pick an available 1-hour recording slot, and the app creates a Google Calendar event with a Zoom meeting link — no back-and-forth scheduling needed.

## Setup

### 1. Google Cloud

- Create a project, enable the **Google Calendar API**, and create an **OAuth 2.0 Web Application** credential
- Add `http://localhost:5173`, `http://localhost:8080`, and your production URL to authorized origins/redirect URIs
- Run the refresh token script to authorize the Overtalking Google account:
  ```bash
  GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... npx tsx scripts/get-refresh-token.ts
  ```
- Get both calendar IDs from Google Calendar settings (Overtalking Podcast calendar + Recording Blackout Dates calendar)

### 2. Zoom

- Create a **Server-to-Server OAuth** app at [marketplace.zoom.us](https://marketplace.zoom.us)
- Add scope `meeting:write:meeting:admin` and activate the app
- Copy the Account ID, Client ID, and Client Secret

### 3. Pushover (optional)

- Create an app at [pushover.net](https://pushover.net) to get a token
- Copy your user key from the Pushover dashboard
- If not set, booking notifications are silently skipped

### 4. Environment

```bash
cp .env.example .env
cp client/.env.example client/.env.local
# Fill in all values
```

### 5. Run

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

## Seasonal themes

Append `?theme=october` or `?theme=december` to the URL to activate a seasonal theme. Each theme swaps the background color and cover art:

| Theme | URL param | Background |
|---|---|---|
| Default | *(none)* | Yellow (#FDC02F) |
| Halloween | `?theme=october` | Orange (#E86B00) |
| Christmas | `?theme=december` | Green (#1B7033) |

Theme images live in `client/public/images/`. To add a new theme, add an entry to the `THEMES` object in `client/src/App.tsx`, drop the cover image in `public/images/`, and add background-color overrides in `client/src/index.css`.

## Solo recordings

Not every recording needs every cohost. Append `?solo=` with a comma-separated list of names to stop that person's blackout dates from hiding slots:

| URL param | Effect |
|---|---|
| `?solo=cj` | Blackout events mentioning CJ no longer block slots |
| `?solo=ken` | Same for Ken |
| `?solo=cj,ken` | Both |

Names are matched case-insensitively against the blackout event title on a word boundary, so `CJ`, `CJ busy`, `cj - work trip`, and `Out: CJ` all count as CJ's. A slot only opens up when *every* blackout covering it is ignorable — an overlapping `Vacation` still blocks it. Unrecognized names are ignored.

This is independent of `?theme=`; combine them freely (`?theme=october&solo=cj`). To make another person available to the param, add them to `SOLO_PATTERNS` in `server/src/lib/slots.ts`.

## Host-only episodes

Hosts can schedule an episode with no guest through the same site, so the recordings calendar stays the single schedule. Set `HOST_EMAILS` in `.env` to the hosts' Google account emails, comma-separated:

```bash
HOST_EMAILS=host-one@example.com,host-two@example.com
```

A signed-in host sees an **Schedule as host / Book as guest** switch above the slot list (host mode is the default). Scheduling an episode:

- uses the same slots guests see (and, like any recording, blocks that day for guests); the server re-checks the slot is still open and rejects it otherwise, so two hosts can't book the same day from stale pages
- requires a topic, which becomes the event title as-is
- creates a Zoom meeting and a recordings-calendar event with no attendees (nobody gets an invite email), with a description starting `Host-only episode (no guest)`
- sends a Pushover notification titled `Host episode scheduled: <topic>` instead of `New booking`

### Scheduling for a guest

To book a guest at a time you've already agreed with them, use the same host form and fill in **Guest emails** (optional, comma-separated, up to 10). Then the event invites only those guests (Google sends them the invite with the Zoom link), is marked `otEpisodeType: guest`, has a description starting `Recording session on the Overtalking Podcast.`, and the Pushover title is `Guest episode scheduled: <topic>`. The time still has to be one of the open slots. Guests are added by email only, so the attendee has no display name.

The server checks `HOST_EMAILS` on every request to `POST /api/host-episode`, so non-hosts get a `403` even calling the API directly. Host status is never stored in the session cookie: removing an address and restarting revokes access immediately.

Every event this app creates carries private extended properties: `otEpisodeType` (`guest` or `host-only`) and `otBookedBy` (the signed-in email; for a guest episode a host scheduled, this is the host, not the guest). Use `otEpisodeType` to tell episode types apart; don't infer it from attendees. Events from before this change have neither property and are all guest bookings.

## Deploy

```bash
docker compose up --build
```

Point Nginx Proxy Manager at port `3001`. The container serves both the API and the built React app.
