import { calendarFixture, eventFixture } from '../test-support/fixtures.js';
import { zonedToInstant } from '../common/pacific-time.js';
import {
  buildNormalizeContext,
  cityName,
  contentHash,
  normalizeTraining,
  unmatchedCourses,
} from './training.normalizer.js';

const context = buildNormalizeContext(calendarFixture().filters);

describe('normalizeTraining', () => {
  it('normalizes an open in-person training', () => {
    const t = normalizeTraining(eventFixture('in-person-open'), context);

    expect(t).toMatchObject({
      wpId: 191813,
      slug: 'roanoke-virginia-01112027',
      kind: 'in-person',
      title: 'Roanoke, Virginia',
      status: 'open',
      statusText: null,
      registrationOpen: true,
      publicPath: '/training/roanoke-virginia-01112027',
      startDate: '2027-01-11',
      startTime: '08:00:00',
      timezone: 'America/Los_Angeles',
      multiDay: false,
      city: 'Roanoke',
      state: 'Virginia',
      stateCode: 'VA',
      displayPrice: '$249.00',
      courses: [
        {
          name: 'Mastering Proactive Policing For Patrol',
          slug: 'mastering-proactive-policing-for-patrol',
        },
      ],
      courseSlugs: ['mastering-proactive-policing-for-patrol'],
      webinar: null,
    });
    expect(t.registrationUrl).toMatch(/\/product\/roanoke-virginia-01112027/);
    // 08:00 Pacific in January is UTC-8.
    expect(t.startsAt).toEqual(new Date('2027-01-11T16:00:00Z'));
    expect(t.tickets).toEqual([
      expect.objectContaining({
        priceCents: 24900,
        price: '$249.00',
        soldOut: false,
      }),
    ]);
    expect(t.instructor?.name).toBe('Sean Meyer');
  });

  it('strips "(CLOSED Training)" and keeps a multi-day span', () => {
    const t = normalizeTraining(eventFixture('in-person-closed'), context);

    expect(t.title).toBe('Coeur d’Alene, Idaho');
    expect(t.city).toBe('Coeur d’Alene'); // WP: "Coeur d’Alene, Idaho (CLOSED Training)"
    expect(t.state).toBe('Idaho');
    expect(t.status).toBe('closed');
    expect(t.stateCode).toBe('ID');
    expect(t.multiDay).toBe(true);
    expect(t.tickets).toEqual([]);
    expect(t.endsAt.getTime()).toBeGreaterThan(t.startsAt.getTime());
  });

  it('gives live online trainings no location', () => {
    const t = normalizeTraining(eventFixture('live-online'), context);

    expect(t.kind).toBe('live-online');
    expect(t).toMatchObject({
      city: null,
      state: null,
      stateCode: null,
      venue: null,
      address: null,
    });
  });

  it('uses the webinar instants and webinar courses', () => {
    const wp = eventFixture('free-webinar');
    const t = normalizeTraining(wp, context);

    expect(t.kind).toBe('free-webinar');
    expect(t.startsAt).toEqual(new Date(wp.startAt));
    expect(t.endsAt).toEqual(new Date(wp.endAt));
    expect(t.city).toBeNull();
    expect(t.venue).toBeNull();
    expect(t.courses).toEqual(
      wp.webinarCourses.map((name) => ({ name, slug: null })),
    );
    expect(t.webinar).toMatchObject({
      courses: wp.webinarCourses,
      isRaffle: false,
    });
  });

  it('spans whole days when WordPress gives no times', () => {
    const t = normalizeTraining(
      { ...eventFixture('in-person-open'), startTime: '', endTime: '' },
      context,
    );

    expect(t.startTime).toBeNull();
    expect(t.startsAt).toEqual(new Date('2027-01-11T08:00:00Z'));
    expect(t.endsAt).toEqual(new Date('2027-01-12T08:00:00Z'));
  });

  it('matches course names case-insensitively and reports the rest', () => {
    const t = normalizeTraining(
      {
        ...eventFixture('in-person-open'),
        courses: ['mastering proactive policing for PATROL', 'Not A Course'],
      },
      context,
    );

    expect(t.courseSlugs).toEqual(['mastering-proactive-policing-for-patrol']);
    expect(t.courses?.[0]).toEqual({
      name: 'Mastering Proactive Policing For Patrol',
      slug: 'mastering-proactive-policing-for-patrol',
    });
    expect(unmatchedCourses(t)).toEqual(['Not A Course']);
  });

  it('marks sold-out tickets', () => {
    const wp = eventFixture('in-person-open');
    const t = normalizeTraining(
      { ...wp, tickets: [{ ...wp.tickets[0], availability: 'Sold out' }] },
      context,
    );

    expect(t.tickets?.[0]?.soldOut).toBe(true);
  });
});

describe('cityName', () => {
  it.each([
    ['Roanoke', 'Virginia', 'Roanoke'],
    ['Austin, Texas', 'Texas', 'Austin'],
    ['Austin, Texas (CLOSED Training)', 'Texas', 'Austin'],
    ['Saint Paul, MINNESOTA', 'Minnesota', 'Saint Paul'],
    ['Bolivia, North Carolina', 'North Carolina', 'Bolivia'],
    ['Iowa City', 'Iowa', 'Iowa City'], // the state inside a real city name stays
    ['Kansas City, Missouri', 'Kansas', 'Kansas City, Missouri'], // another state: kept
    ['Austin, Texas', null, 'Austin, Texas'],
    [', Texas', 'Texas', null],
    ['', 'Texas', null],
  ])('%j in %j → %j', (wpCity, state, expected) => {
    expect(cityName(wpCity, state)).toBe(expected);
  });
});

describe('zonedToInstant', () => {
  it('follows daylight saving time', () => {
    expect(
      zonedToInstant('2027-01-11', '08:00:00', 'America/Los_Angeles'),
    ).toEqual(new Date('2027-01-11T16:00:00Z'));
    expect(
      zonedToInstant('2027-07-01', '08:00:00', 'America/Los_Angeles'),
    ).toEqual(new Date('2027-07-01T15:00:00Z'));
  });
});

describe('contentHash', () => {
  const base = normalizeTraining(eventFixture('in-person-open'), context);

  it('is stable across key order and ignores wpModifiedAt', () => {
    const reordered = Object.fromEntries(
      Object.entries(base).reverse(),
    ) as typeof base;

    expect(contentHash(reordered)).toBe(contentHash(base));
    expect(contentHash({ ...base, wpModifiedAt: new Date() })).toBe(
      contentHash(base),
    );
  });

  it('changes when content changes', () => {
    expect(contentHash({ ...base, status: 'sold-out' })).not.toBe(
      contentHash(base),
    );
  });
});
