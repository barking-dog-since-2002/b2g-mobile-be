// Wall-clock ↔ instant conversion with Temporal (built into Node 26), so DST
// is handled by the time zone database, never by a fixed offset.

export const PACIFIC = 'America/Los_Angeles';

/** `date` (`YYYY-MM-DD`) at `time` (`HH:MM[:SS]`) in `timeZone`, as an instant. */
export function zonedToInstant(
  date: string,
  time: string,
  timeZone: string,
): Date {
  const instant = Temporal.PlainDateTime.from(`${date}T${time}`)
    .toZonedDateTime(timeZone)
    .toInstant();
  return new Date(instant.epochMilliseconds);
}

/** The first instant of `date` in `timeZone`. */
export function startOfDay(date: string, timeZone: string): Date {
  const instant = Temporal.PlainDate.from(date)
    .toZonedDateTime({ timeZone })
    .toInstant();
  return new Date(instant.epochMilliseconds);
}

/** The first instant of the day after `date` in `timeZone`. */
export function endOfDay(date: string, timeZone: string): Date {
  return startOfDay(
    Temporal.PlainDate.from(date).add({ days: 1 }).toString(),
    timeZone,
  );
}

/** Today's date (`YYYY-MM-DD`) in `timeZone`. */
export function today(timeZone: string, now: Date = new Date()): string {
  return Temporal.Instant.fromEpochMilliseconds(now.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate()
    .toString();
}

/** An instant as ISO 8601 with the zone's offset, e.g. `2027-01-11T08:00:00-08:00`. */
export function toZonedIso(instant: Date, timeZone: string): string {
  return Temporal.Instant.fromEpochMilliseconds(instant.getTime())
    .toZonedDateTimeISO(timeZone)
    .toString({ timeZoneName: 'never', smallestUnit: 'second' });
}

/** The wall-clock time (`HH:MM:SS`) of an instant in `timeZone`. */
export function wallClock(instant: Date, timeZone: string): string {
  return Temporal.Instant.fromEpochMilliseconds(instant.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainTime()
    .toString({ smallestUnit: 'second' });
}

/** `HH:MM[:SS]` → `8:00 AM`. */
export function formatClock(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  const suffix = hours < 12 ? 'AM' : 'PM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(minutes).padStart(2, '0')} ${suffix}`;
}
