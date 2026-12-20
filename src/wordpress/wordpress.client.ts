import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  isClientError,
  type ResiliencePolicy,
  ResilienceService,
} from '@nestjs/resilience';
import type { z } from 'zod';
import type { Env } from '../config/env.js';
import {
  WordPressHttpError,
  WordPressPayloadError,
} from './wordpress.errors.js';
import {
  type WpCalendarResponse,
  type WpEventDetail,
  wpCalendarResponse,
  wpEventDetail,
} from './wordpress.schemas.js';

/** Max page size the calendar accepts. */
export const CALENDAR_PAGE_SIZE = 24;

/**
 * The only code that talks to WordPress. Read-only GETs, each with a timeout
 * and retries (5xx, 408, 429, network errors). Responses are validated with
 * the Zod schemas; no normalization happens here.
 */
@Injectable()
export class WordPressClient {
  private readonly logger = new Logger(WordPressClient.name);
  private readonly baseUrl: string;
  private readonly policy: ResiliencePolicy;

  constructor(config: ConfigService<Env, true>, resilience: ResilienceService) {
    this.baseUrl = config
      .get('WP_BASE_URL', { infer: true })
      .replace(/\/+$/, '');
    this.policy = resilience.create(
      {
        timeout: config.get('WP_TIMEOUT_MS', { infer: true }),
        retry: {
          attempts: 3,
          backoff: { delay: '1s', maxDelay: '10s' },
          retryIf: (error) =>
            !(error instanceof WordPressPayloadError) && !isClientError(error),
        },
      },
      'wordpress',
    );
  }

  /** One page of upcoming trainings (oldest first), with filters and pagination. */
  getCalendarPage(page: number): Promise<WpCalendarResponse> {
    return this.get(
      `/btg-headless/v1/training-calendar?page=${page}&per_page=${CALENDAR_PAGE_SIZE}`,
      wpCalendarResponse,
    );
  }

  /** One training's detail, or `null` when WordPress answers 404. */
  async getEvent(slug: string): Promise<WpEventDetail | null> {
    try {
      return await this.get(
        `/btg-headless/v1/events/${encodeURIComponent(slug)}`,
        wpEventDetail,
      );
    } catch (error) {
      if (error instanceof WordPressHttpError && error.status === 404) {
        return null;
      }
      throw error;
    }
  }

  private get<T extends z.ZodType>(
    path: string,
    schema: T,
  ): Promise<z.output<T>> {
    const url = `${this.baseUrl}${path}`;
    return this.policy.execute(
      async ({ signal, attempt }) => {
        if (attempt > 1)
          this.logger.warn(`Retrying ${url} (attempt ${attempt})`);
        const response = await fetch(url, {
          signal,
          headers: {
            accept: 'application/json',
            'user-agent': 'b2g-mobile-be/sync',
          },
        });
        if (!response.ok) {
          await response.body?.cancel();
          // `status` is read by isClientError(): 4xx (except 408/429) is not retried.
          throw new WordPressHttpError(url, response.status);
        }
        const parsed = schema.safeParse(await response.json());
        if (!parsed.success) {
          throw new WordPressPayloadError(url, parsed.error.message);
        }
        return parsed.data;
      },
      { source: 'WordPressClient' },
    );
  }
}
