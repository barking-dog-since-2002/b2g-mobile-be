import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { wpCalendarResponse, wpEventDetail } from './wordpress.schemas.js';

// Fixtures are real payloads from the local WordPress copy.
const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, '__fixtures__', name), 'utf8'),
  );

describe('wpCalendarResponse', () => {
  it('parses a real calendar page with one item of each kind', () => {
    const page = wpCalendarResponse.parse(fixture('training-calendar.json'));

    expect(page.items.map((i) => i.kind).sort()).toEqual([
      'free-webinar',
      'in-person',
      'live-online',
    ]);
    expect(page.pagination.total_pages).toBeGreaterThan(0);
    expect(page.filters.states).toContainEqual({
      label: 'Alabama',
      value: 'AL',
    });
  });

  it('rejects an item with an unknown kind', () => {
    const page = fixture('training-calendar.json') as {
      items: { kind: string }[];
    };
    page.items[0].kind = 'hybrid';

    expect(wpCalendarResponse.safeParse(page).success).toBe(false);
  });
});

describe('wpEventDetail', () => {
  it.each([
    'event-in-person-open.json',
    'event-in-person-closed.json',
    'event-live-online.json',
    'event-free-webinar.json',
  ])('parses %s', (name) => {
    expect(wpEventDetail.safeParse(fixture(name)).error).toBeUndefined();
  });

  it('keeps tickets and the registration URL of an open in-person training', () => {
    const detail = wpEventDetail.parse(fixture('event-in-person-open.json'));

    expect(detail.status).toBe('open');
    expect(detail.registrationOpen).toBe(true);
    expect(detail.registrationUrl).toMatch(
      /\/product\/roanoke-virginia-01112027/,
    );
    expect(detail.tickets[0]).toMatchObject({
      priceValue: 249,
      availability: 'Available',
    });
  });

  it('carries the webinar start instant with an offset', () => {
    const detail = wpEventDetail.parse(fixture('event-free-webinar.json'));

    expect(detail.kind).toBe('free-webinar');
    expect(detail.startAt).toMatch(/[+-]\d{2}:\d{2}$/);
  });

  it('defaults optional fields that WP leaves out', () => {
    const { tickets, webinarCourses, instructor, ...rest } = fixture(
      'event-live-online.json',
    ) as Record<string, unknown>;

    const detail = wpEventDetail.parse(rest);

    expect(detail.tickets).toEqual([]);
    expect(detail.webinarCourses).toEqual([]);
    expect(detail.instructor.name).toBe('');
    expect([tickets, webinarCourses, instructor]).toBeDefined();
  });

  // Seen on the local copy: two PLAC trainings send `"instructor": null`.
  it('accepts null for optional fields', () => {
    const detail = wpEventDetail.parse({
      ...(fixture('event-live-online.json') as object),
      instructor: null,
      tickets: null,
      imageAlt: null,
      registrationOpen: null,
    });

    expect(detail.instructor).toEqual({
      name: '',
      role: '',
      excerpt: '',
      image: '',
      path: '',
    });
    expect(detail.tickets).toEqual([]);
    expect(detail.imageAlt).toBe('');
    expect(detail.registrationOpen).toBe(false);
  });

  it('rejects a payload without the sync key', () => {
    const { id, ...rest } = fixture('event-live-online.json') as Record<
      string,
      unknown
    >;

    expect(id).toBeDefined();
    expect(wpEventDetail.safeParse(rest).success).toBe(false);
  });
});
