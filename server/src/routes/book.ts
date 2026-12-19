import { Router } from 'express';
import { createEvent } from '../lib/google-calendar.js';
import { createZoomMeeting } from '../lib/zoom.js';
import { sendPushoverNotification } from '../lib/pushover.js';
import { formatCtLabel, parseSlotTimes } from '../lib/booking.js';

const router = Router();

router.post('/', async (req, res) => {
  const user = req.session?.user;
  if (!user) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }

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

  const summary = topic?.trim() ? topic.trim() : 'Recording';

  // Create Zoom meeting first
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
      description: `Recording session with ${user.name} on the Overtalking Podcast.`,
      attendees: [{ email: user.email, displayName: user.name }],
      zoomJoinUrl,
      episodeType: 'guest',
      bookedBy: user.email,
    });

    sendPushoverNotification(
      `New booking: ${summary}`,
      `${user.name} (${user.email})\n${formatCtLabel(start)}`
    ).catch((e) => console.error('Pushover error:', e));

    res.json({ ok: true, eventLink, zoomJoinUrl });
  } catch (err) {
    console.error('Failed to create booking:', err);
    res.status(500).json({ error: 'Failed to create booking' });
  }
});

export default router;
