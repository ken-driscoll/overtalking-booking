import { google } from 'googleapis';
import { fromZonedTime } from 'date-fns-tz';

const TZ = 'America/Chicago';

function getOAuth2Client() {
  const client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET
  );
  client.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });
  return client;
}

export interface CalendarEvent {
  start: string;
  end: string;
  summary: string;
}

export async function listEvents(
  calendarId: string,
  timeMin: Date,
  timeMax: Date
): Promise<CalendarEvent[]> {
  const auth = getOAuth2Client();
  const calendar = google.calendar({ version: 'v3', auth });

  const res = await calendar.events.list({
    calendarId,
    timeMin: timeMin.toISOString(),
    timeMax: timeMax.toISOString(),
    singleEvents: true,
    orderBy: 'startTime',
  });

  return (res.data.items ?? []).map((e) => {
    // Timed events have dateTime; all-day events have only date (e.g. "2026-04-24").
    // Date-only strings must be parsed as CT midnight, not UTC midnight, otherwise
    // a Friday blackout ends at 2026-04-25T00:00:00Z which equals the 7pm CT slot start.
    const toUtc = (dt?: string | null, d?: string | null): string => {
      if (dt) return dt;
      if (d) return fromZonedTime(new Date(`${d}T00:00:00`), TZ).toISOString();
      return '';
    };
    return {
      start: toUtc(e.start?.dateTime, e.start?.date),
      end: toUtc(e.end?.dateTime, e.end?.date),
      summary: e.summary ?? '',
    };
  });
}

// Machine-readable marker on every recording event this app creates, stored in
// the event's private extended properties (invisible to attendees). Consumers
// such as the publishing pipeline should branch on this, not on attendees:
// host-only episodes have no attendees today, but don't rely on that to tell
// the types apart. Events created before this existed have no marker; treat those as guest.
export const EPISODE_TYPE_KEY = 'otEpisodeType';
export const BOOKED_BY_KEY = 'otBookedBy';
export type EpisodeType = 'guest' | 'host-only';

export interface Attendee {
  email: string;
  displayName?: string;
}

export async function createEvent(
  calendarId: string,
  {
    start,
    end,
    summary,
    description,
    attendees,
    zoomJoinUrl,
    episodeType,
    bookedBy,
  }: {
    start: Date;
    end: Date;
    summary: string;
    description: string;
    attendees: Attendee[];
    zoomJoinUrl?: string;
    episodeType: EpisodeType;
    bookedBy: string;
  }
): Promise<string> {
  const auth = getOAuth2Client();
  const calendar = google.calendar({ version: 'v3', auth });

  const res = await calendar.events.insert({
    calendarId,
    sendUpdates: 'all',
    requestBody: {
      summary,
      location: zoomJoinUrl,
      start: { dateTime: start.toISOString(), timeZone: 'America/Chicago' },
      end: { dateTime: end.toISOString(), timeZone: 'America/Chicago' },
      attendees,
      description: zoomJoinUrl ? `${description}\n\nJoin Zoom Meeting: ${zoomJoinUrl}` : description,
      extendedProperties: {
        private: { [EPISODE_TYPE_KEY]: episodeType, [BOOKED_BY_KEY]: bookedBy },
      },
    },
  });

  return res.data.htmlLink ?? '';
}
