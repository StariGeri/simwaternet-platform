/** Numbers and times as the pages print them. Run times are stored in UTC and shown in UTC. */

const LOCALE = 'en-GB';

export const formatNumber = (value: number, decimals = 0) =>
  value.toLocaleString(LOCALE, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/** "2026-03-07T14:00:00Z" -> "7 Mar, 14:00" */
export const formatHour = (iso: string) =>
  new Date(iso).toLocaleString(LOCALE, {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/** "2026-03-07" or a full timestamp -> "7 Mar 2026" */
export const formatDay = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString(LOCALE, {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

/** A moment in the viewer's own time zone: when a run was started or finished. */
export const formatMoment = (iso: string) =>
  new Date(iso).toLocaleString(LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/** "7 Mar 2026" for one day, "7 Mar 2026 - 9 Mar 2026" for more. */
export const formatDateRange = (start: string, end: string) =>
  start === end ? formatDay(start) : `${formatDay(start)} - ${formatDay(end)}`;

/** A duration as a clock: "0:07", "12:34", "1:02:03". Never negative. */
export const formatElapsed = (milliseconds: number) => {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
};
