// Helpers shared by the guest (/api/book) and host-only (/api/host-episode) routes.

export function parseSlotTimes(
  slotStart: unknown,
  slotEnd: unknown
): { start: Date; end: Date } | { error: string } {
  if (typeof slotStart !== 'string' || typeof slotEnd !== 'string') {
    return { error: 'slotStart and slotEnd are required' };
  }
  const start = new Date(slotStart);
  const end = new Date(slotEnd);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) {
    return { error: 'Invalid slot times' };
  }
  return { start, end };
}

export function formatCtLabel(date: Date): string {
  return date.toLocaleString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric',
    hour: 'numeric', minute: '2-digit',
    timeZone: 'America/Chicago', timeZoneName: 'short',
  });
}

export const MAX_GUEST_EMAILS = 10;

// Deliberately loose: one @, no spaces or address-list punctuation, a dot in
// the domain. Google Calendar does the real validation when it sends invites.
const EMAIL_RE = /^[^\s@<>(),;:"[\]]+@[^\s@<>(),;:"[\]]+\.[^\s@<>(),;:"[\]]+$/;

// Guest emails a host adds to an episode. Missing or empty means no guests.
// Trimmed, lowercased and de-duplicated; any invalid entry rejects the request
// rather than being dropped, so a typo never silently loses an invite.
export function parseGuestEmails(input: unknown): { emails: string[] } | { error: string } {
  if (input === undefined || input === null) return { emails: [] };
  if (!Array.isArray(input) || input.some((e) => typeof e !== 'string')) {
    return { error: 'guestEmails must be a list of email addresses' };
  }
  const emails = [...new Set((input as string[]).map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (emails.length > MAX_GUEST_EMAILS) {
    return { error: `Add at most ${MAX_GUEST_EMAILS} guest emails` };
  }
  const bad = emails.find((e) => e.length > 254 || !EMAIL_RE.test(e));
  if (bad) return { error: `Not a valid email address: ${bad}` };
  return { emails };
}
