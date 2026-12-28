import { describe, expect, it } from 'vitest';
import { PACIFIC } from '../common/pacific-time.js';
import { timeText } from './trainings.mapper.js';

describe('timeText', () => {
  const hours = {
    startTime: '08:00:00',
    endTime: '17:00:00',
    timezone: PACIFIC,
  };

  it('labels in-person hours as local time, unconverted', () => {
    expect(timeText({ ...hours, kind: 'in-person' })).toBe(
      '8:00 AM – 5:00 PM local time',
    );
  });

  it.each(['live-online', 'free-webinar'] as const)(
    'keeps the Pacific label for %s',
    (kind) => {
      expect(timeText({ ...hours, kind })).toBe('8:00 AM – 5:00 PM PT');
    },
  );

  it('shows one time when there is no separate end', () => {
    expect(timeText({ ...hours, endTime: null, kind: 'in-person' })).toBe(
      '8:00 AM local time',
    );
  });

  it('is null without a start time', () => {
    expect(timeText({ ...hours, startTime: null, kind: 'in-person' })).toBe(
      null,
    );
  });
});
