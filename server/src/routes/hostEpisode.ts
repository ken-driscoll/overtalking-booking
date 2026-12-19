import { Router } from 'express';
import { createEvent } from '../lib/google-calendar.js';
import { createZoomMeeting } from '../lib/zoom.js';
import { sendPushoverNotification } from '../lib/pushover.js';
import { formatCtLabel, parseSlotTimes } from '../lib/booking.js';
import { getHostEmails, requireHost } from '../lib/hosts.js';

const router = Router();

const MAX_TOPIC_LENGTH = 200;

// Schedules an episode with no guest. Separate from /api/book so the guest path
// is untouched and the host check is a route-level guard that can't be skipped
// by omitting a flag in the request body.
router.post('/', requireHost, async (req, res) => {
  const user = req.session!.user!;

  const { slotStart, slotEnd, topic } = req.body as {
    slotStart?: string;
    slotEnd?: string;
    topic?: string;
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
      attendees: getHostEmails().map((email) => ({ email })),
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
