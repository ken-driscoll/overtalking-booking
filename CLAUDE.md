# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Development (runs both Vite dev server on :5173 and Express on :3001 concurrently)
npm run dev

# Type-check only (no emit) — use the local tsc binary, not npx tsc
node_modules/typescript/bin/tsc --project server/tsconfig.json --noEmit
node_modules/typescript/bin/tsc --project client/tsconfig.json --noEmit

# Production build
npm run build        # builds client then server
npm start            # runs Express serving built client

# Docker
docker compose up --build
```

Vite proxies `/api/*` to Express in dev (`client/vite.config.ts`), so the client always hits `/api/...` regardless of environment.

## Architecture

**Monorepo** with two npm workspaces: `client/` (Vite + React + TypeScript SPA) and `server/` (Express + TypeScript API). In production, Express serves the built React app from `client/dist` as static files alongside the API.

**Auth flow:** Guest clicks the native Google Sign-In button (`@react-oauth/google`), which returns a Google access token. The client sends it to `POST /api/auth/verify-token`. The server first checks the token with Google's tokeninfo endpoint and rejects it unless its `aud`/`azp` is `GOOGLE_CLIENT_ID` (otherwise any app a user signed into could replay their token here; the client's `VITE_GOOGLE_CLIENT_ID` must be the same client). It then calls userinfo for name + email, requires `email_verified`, and sets a signed `cookie-session`. All API routes check `req.session.user` for auth.

**Booking flow (`POST /api/book`):**
1. Creates a Zoom meeting via Server-to-Server OAuth (`server/src/lib/zoom.ts`)
2. Creates a Google Calendar event on the Overtalking recordings calendar with the guest as an attendee and the Zoom join URL in the location/description (`server/src/lib/google-calendar.ts`)
3. Sends a Pushover push notification to the host with guest name, email, and formatted CT start time (`server/src/lib/pushover.ts`) — fire-and-forget, failure doesn't affect the booking response
4. Returns `{ eventLink, zoomJoinUrl }` to the client

**Host-only episodes (`POST /api/host-episode`, `server/src/routes/hostEpisode.ts`):** Hosts schedule guestless episodes through the same slot picker. `HOST_EMAILS` (comma-separated, case-insensitive) is the allowlist, read per request by `server/src/lib/hosts.ts`; the `requireHost` middleware returns 403 to anyone else. `isHost` is computed on each `/api/auth/me` and `verify-token` response and is **never stored in the session cookie**, so a stale cookie can't keep host rights. The route requires a topic (≤200 chars, used verbatim as the summary), creates Zoom + a recordings event with **no attendees** (no invite emails) and a description starting `Host-only episode (no guest)`, and sends a `Host episode scheduled` Pushover instead of `New booking`. If the host fills in the optional guest emails (`guestEmails` array, ≤10, parsed by `parseGuestEmails` in `server/src/lib/booking.ts`; any invalid entry is a 400, never silently dropped), the same route instead makes a guest episode: only those emails are attendees (no display names), `otEpisodeType` is `guest`, the description starts `Recording session on the Overtalking Podcast.`, and the Pushover is `Guest episode scheduled`. Hosts are never attendees. It's a separate route rather than a flag on `/api/book` so the guest path stays untouched and the check can't be bypassed by omitting a field. Client side, `User.isHost` shows a Schedule-as-host / Book-as-guest switch in `SlotPicker` (host mode by default) and `BookingModal`'s `hostEpisode` prop swaps the endpoint, requires the topic, and skips the October film dropdown. Host episodes use the same slots as guests; no host-only times exist. Before creating anything, the route re-runs `getAvailableSlots` (with the `solo` names the client sends from its URL) and returns 409 if the requested start/end is no longer an open slot; the modal then disables submit and the list refetches when it closes. The check isn't atomic with the insert.

**Episode-type marker:** `createEvent` writes private extended properties `otEpisodeType` (`guest` | `host-only`) and `otBookedBy` on every event (keys exported from `google-calendar.ts`). Downstream tools should branch on `otEpisodeType`, not attendees. Events created before this have no marker and are guest bookings.

**Slot availability (`GET /api/slots`):** Fetches events from both the recordings calendar and the blackout calendar for the next 8 weeks, then filters a generated list of candidate slots against them. Weekdays: 7:00 PM CT only. Weekends: every half hour from 2:00 to 4:00 PM CT (all ending by 5 PM). All slot logic is in `server/src/lib/slots.ts`, timezone handled with `date-fns-tz` using `America/Chicago`.

**Weekend hours on a weekday:** For a weekday the hosts have off work, add an all-day event to the blackout calendar whose title starts with `Weekend hours` (case-insensitive, e.g. `Weekend hours: MLK Day`). Every CT day it touches gets the weekend slots *instead of* 7:00 PM, for guests and hosts alike. These events never block slots, regardless of `solo`; other blackouts and existing recordings on the day still do. Any other title, including a typo, is an ordinary blackout. Matched by `WEEKEND_HOURS_PATTERN` in `slots.ts`.

The route accepts an optional `?solo=cj,ken` query param, forwarded verbatim by `useSlots.ts` from the page URL and validated server-side by `parseSoloNames`. Each name maps to a word-boundary regex in `SOLO_PATTERNS`; matching blackout events are dropped from the list *before* slots are tested against it, so a slot only frees up when every blackout covering it is ignorable. This is orthogonal to the seasonal themes — no theme implies a `solo` value.

**Google Calendar** uses a pre-authorized refresh token stored in `.env` (`GOOGLE_REFRESH_TOKEN`) for the `overtalkingpod@gmail.com` account — no per-request OAuth needed. The OAuth2 client is created fresh per request in `google-calendar.ts`.

**Zoom** uses Server-to-Server OAuth: exchanges `ZOOM_ACCOUNT_ID` + `ZOOM_CLIENT_ID` + `ZOOM_CLIENT_SECRET` for a short-lived access token on each meeting creation. No token caching — each booking makes a fresh token request.

**Seasonal themes (`?theme=october` / `?theme=december`):** A `theme` URL query param activates a seasonal skin. `App.tsx` reads the param at module load (synchronously, before first render), sets `data-theme` on `<html>`, and passes a `coverImage` path as a prop to child components. Background colors are applied via CSS override selectors in `index.css` (`html[data-theme="october"] .bg-ot-yellow { ... }`) so the literal `#FDC02F` Tailwind token is preserved and Dark Reader can parse it correctly. The October theme also injects `<meta name="darkreader-lock">` to prevent Dark Reader from shifting orange to green. Text contrast is handled by a single CSS variable `--ot-on-bg` (dark for yellow/orange, white for green), exposed as the `ot-onbg` Tailwind token. To add a theme: add an entry to `THEMES` in `App.tsx`, add the cover image to `client/public/images/`, and add `--ot-on-bg` and `bg-ot-yellow` overrides in `index.css`.

The October theme additionally swaps the booking modal's free-text "Movie or topic" input for a **required** dropdown of pre-2010 Stephen King films (`client/src/data/stephenKingMovies.ts`, formatted `"Title (Year)"`). `BookingModal.tsx` reads the exported `theme` constant from `App.tsx` to detect October (`isOctober`); the selected value flows through the existing `topic` field, so the booking writes it as the calendar event summary.

To keep each film to one recording, already-booked films are hidden from the dropdown. `GET /api/booked-movies` (`server/src/routes/bookedMovies.ts`) returns recording event summaries within a ±2-month window; `BookingModal` fetches it on mount (October only) and filters `STEPHEN_KING_MOVIES` against it. This is **hide-only** (no booking-time enforcement), and on fetch failure the modal falls back to the full list so booking still works.

## Deploy

Pushing to `main` triggers GitHub Actions (`.github/workflows/docker.yml`) which builds and pushes to `ghcr.io/ken-driscoll/overtalking-booking:latest`. Watchtower on infra-services (192.168.5.235) pulls the new image automatically at 3am daily. For an immediate redeploy, run on the Proxmox host (192.168.4.41):

```bash
pct exec 110 -- docker compose -f /opt/compose/compose.yml pull overtalking-booking \
  && pct exec 110 -- docker compose -f /opt/compose/compose.yml up -d overtalking-booking
```

The `.env` lives at `/opt/appdata/overtalking-booking/.env` on infra-services. `VITE_GOOGLE_CLIENT_ID` must also be set as a GitHub Actions secret for the build.

## Environment

`.env` lives at the project root and is loaded by the server via `dotenv` at startup. `HOST_EMAILS` must be set on infra-services for host scheduling to work; empty disables it. The client needs `VITE_GOOGLE_CLIENT_ID` in `client/.env.local` for local dev (Vite build-time injection). See `.env.example` and `client/.env.example` for all required variables.

The one-time refresh token for the Overtalking Google account is obtained by running `npx tsx scripts/get-refresh-token.ts` with `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` set — starts a local HTTP server on port 8080 to catch the OAuth redirect.
