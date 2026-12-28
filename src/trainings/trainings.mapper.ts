import { formatClock, PACIFIC, toZonedIso } from '../common/pacific-time.js';
import type { Training } from '../database/schema.js';
import type { TrainingDetail, TrainingListItem } from './trainings.schemas.js';

// Row → response. Pure functions: the response shape is the app's contract
// (docs/data-model.md), never the row.

export function toListItem(row: Training): TrainingListItem {
  return {
    slug: row.slug,
    kind: row.kind,
    title: row.title,
    status: row.status,
    statusText: row.statusText,
    startDate: row.startDate,
    endDate: row.endDate,
    timeText: timeText(row),
    startsAt: toZonedIso(row.startsAt, row.timezone),
    location:
      row.kind === 'in-person'
        ? { city: row.city, state: row.state, stateCode: row.stateCode }
        : null,
    displayPrice: row.displayPrice,
    imageUrl: row.imageUrl,
    instructorName: row.instructor?.name ?? null,
    courseNames: row.courses.map((c) => c.name),
  };
}

export function toDetail(row: Training, publicSiteUrl: string): TrainingDetail {
  return {
    slug: row.slug,
    kind: row.kind,
    title: row.title,
    status: row.status,
    statusText: row.statusText,
    startDate: row.startDate,
    endDate: row.endDate,
    timeText: timeText(row),
    startsAt: toZonedIso(row.startsAt, row.timezone),
    endsAt: toZonedIso(row.endsAt, row.timezone),
    multiDay: row.multiDay,
    location:
      row.kind === 'in-person'
        ? {
            city: row.city,
            state: row.state,
            stateCode: row.stateCode,
            venue: row.venue,
            address: row.address,
            address2: row.address2,
            postalCode: row.postalCode,
          }
        : null,
    registration: { open: row.registrationOpen, url: row.registrationUrl },
    displayPrice: row.displayPrice,
    tickets: row.tickets.map((t) => ({
      name: t.name,
      price: t.price,
      soldOut: t.soldOut,
    })),
    summary: row.summary,
    descriptionHtml: row.descriptionHtml,
    imageUrl: row.imageUrl,
    imageAlt: row.imageAlt,
    announcementUrl: row.announcementUrl,
    instructor: row.instructor
      ? {
          name: row.instructor.name,
          role: row.instructor.role,
          excerpt: row.instructor.excerpt,
          imageUrl: row.instructor.imageUrl,
        }
      : null,
    courses: row.courses.map((c) => ({ slug: c.slug, name: c.name })),
    webinar: row.webinar
      ? {
          descriptionHtml: row.webinar.descriptionHtml,
          videoEmbedUrl: row.webinar.videoEmbedUrl,
          certificateImageUrl: row.webinar.certificateImageUrl,
          isRaffle: row.webinar.isRaffle,
        }
      : null,
    shareUrl: `${publicSiteUrl.replace(/\/+$/, '')}${row.publicPath}`,
  };
}

/**
 * `8:00 AM – 5:00 PM local time` in person, `10:00 AM PT` online, or null without a start time.
 *
 * WordPress labels every class Pacific, but in-person hours are local to the class's city
 * (confirmed by Blue to Gold, 2026-12-29). Only the label changes; the hours are never converted.
 */
export function timeText(
  row: Pick<Training, 'kind' | 'startTime' | 'endTime' | 'timezone'>,
): string | null {
  if (!row.startTime) return null;
  const online = row.timezone === PACIFIC ? 'PT' : row.timezone;
  const zone = row.kind === 'in-person' ? 'local time' : online;
  const start = formatClock(row.startTime);
  const end =
    row.endTime && row.endTime !== row.startTime
      ? formatClock(row.endTime)
      : null;
  return end ? `${start} – ${end} ${zone}` : `${start} ${zone}`;
}
