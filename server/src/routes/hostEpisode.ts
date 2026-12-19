import { Router } from 'express';
import { createEvent } from '../lib/google-calendar.js';
import { createZoomMeeting } from '../lib/zoom.js';
import { sendPushoverNotification } from '../lib/pushover.js';
import { formatCtLabel, parseSlotTimes } from '../lib/booking.js';
import { requireHost } from '../lib/hosts.js';
import { getAvailableSlots, parseSoloNames } from '../lib/slots.js';

const router = Router();

const MAX_TOPIC_LENGTH = 200;

// Schedules an episode with no guest. Separate from /api/book so the guest path
// is untouched and the host check is a route-level guard that can't be skipped
// by omitting a flag in the request body.
router.post('/', requireHost, async (req, res) => {
  const user = req.session!.user!;

  const { slotStart, slotEnd, topic, solo } = req.body as {
    slotStart?: string;
    slotEnd?: string;
    topic?: string;
    solo?: string;
  };

  const times = parseSlotTimes(slotStart, slotEnd);
  if ('error' in times) {
    res.status(400).json({ error: times.error });
    return;
  }
  const { start, end } = times;

  // The topic becomes the event summary, which downstream tooling reads as the
  // episode title, so it's required and kept to the topic alone.
  const summary = typeof topic === 'string' ? topic.trim() : '';
  if (!summary) {
    res.status(400).json({ error: 'Topic is required' });
    return;
  }
  if (summary.length > MAX_TOPIC_LENGTH) {
    res.status(400).json({ error: `Topic must be ${MAX_TOPIC_LENGTH} characters or fewer` });
    return;
  }

  // The client's slot list can be stale (both hosts with the page open, or a
  // guest booking in the meantime), so re-check against the calendars before
  // creating anything. `solo` mirrors the ?solo= the list was fetched with, so
  // a slot opened up by ignoring a cohost's blackout still validates.
  // Check-then-insert isn't atomic; two requests within the same second can
  // still both pass, which is acceptable for two hosts.
  let available;
  try {
    available = await getAvailableSlots(parseSoloNames(solo));
  } catch (err) {
    console.error('Availability check failed:', err);
    res.status(500).json({ error: 'Could not check availability' });
    return;
  }
  const stillOpen = available.some(
    (s) =>
      new Date(s.start).getTime() === start.getTime() &&
      new Date(s.end).getTime() === end.getTime()
  );
  if (!stillOpen) {
    res.status(409).json({ error: 'That time is no longer available. Pick another slot.' });
    return;
  }

  let zoomJoinUrl: string | undefined;
  try {
    const zoom = await createZoomMeeting(summary, start);
    zoomJoinUrl = zoom.joinUrl;
  } catch (err) {
    console.error('Zoom meeting creation failed (continuing without it):', err);
  }

  try {
    const eventLink = await createEvent(process.env.RECORDINGS_CALENDAR_ID!, {
      start,
      end,
      summary,
      description: `Host-only episode (no guest) of the Overtalking Podcast.\nScheduled by ${user.name}.`,
      // No attendees: the event lives on the recordings calendar only, and
      // nobody gets an invite email.
      attendees: [],
      zoomJoinUrl,
      episodeType: 'host-only',
      bookedBy: user.email,
    });

    sendPushoverNotification(
      `Host episode scheduled: ${summary}`,
      `Scheduled by ${user.name}\n${formatCtLabel(start)}`
    ).catch((e) => console.error('Pushover error:', e));

    res.json({ ok: true, eventLink, zoomJoinUrl });
  } catch (err) {
    console.error('Failed to schedule host episode:', err);
    res.status(500).json({ error: 'Failed to schedule episode' });
  }
});

export default router;
