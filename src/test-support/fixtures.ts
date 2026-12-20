import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type WpCalendarResponse,
  type WpEventDetail,
  wpCalendarResponse,
  wpEventDetail,
} from '../wordpress/wordpress.schemas.js';

const dir = join(import.meta.dirname, '..', 'wordpress', '__fixtures__');
const read = (name: string): unknown =>
  JSON.parse(readFileSync(join(dir, name), 'utf8'));

/** A real calendar page from the local WordPress copy (one item per kind). */
export const calendarFixture = (): WpCalendarResponse =>
  wpCalendarResponse.parse(read('training-calendar.json'));

export type EventFixture =
  'in-person-open' | 'in-person-closed' | 'live-online' | 'free-webinar';

/** A real `events/{slug}` payload from the local WordPress copy. */
export const eventFixture = (name: EventFixture): WpEventDetail =>
  wpEventDetail.parse(read(`event-${name}.json`));
