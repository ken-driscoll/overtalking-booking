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
