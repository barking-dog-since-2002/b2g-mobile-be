import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Locks } from '@nestjs/locks';
import { ResponseCache } from '../cache/response-cache.service.js';
import type { Env } from '../config/env.js';
import type { SyncRunError } from '../database/schema.js';
import { WordPressClient } from '../wordpress/wordpress.client.js';
import type {
  WpCalendarItem,
  WpCalendarResponse,
} from '../wordpress/wordpress.schemas.js';
import { mapPool } from './map-pool.js';
import { PACIFIC, today } from '../common/pacific-time.js';
import { type StoredTraining, SyncRepository } from './sync.repository.js';
import {
  buildNormalizeContext,
  contentHash,
  type NormalizeContext,
  normalizeTraining,
  unmatchedCourses,
} from './training.normalizer.js';

export const SYNC_LOCK_KEY = 'sync:trainings';

export type SyncTrigger = 'schedule' | 'boot' | 'manual';

export interface SyncCounts {
  listed: number;
  fetched: number;
  updated: number;
  unchanged: number;
  archived: number;
  restored: number;
  failed: number;
}

export interface SyncResult extends SyncCounts {
  runId: string;
  status: 'success' | 'partial' | 'failed';
  calendarComplete: boolean;
  /** Current and former slugs of every training whose stored data changed: the cache keys to drop. */
  changedSlugs: string[];
  errors: SyncRunError[];
}

/**
 * One sync of WordPress trainings into Postgres. Algorithm and failure rules:
 * docs/architecture.md → "Sync algorithm".
 */
@Injectable()
export class SyncService {
  private readonly logger = new Logger(SyncService.name);
  private readonly concurrency: number;
  private readonly delayMs: number;

  constructor(
    private readonly wordpress: WordPressClient,
    private readonly repository: SyncRepository,
    private readonly locks: Locks,
    private readonly cache: ResponseCache,
    config: ConfigService<Env, true>,
  ) {
    this.concurrency = config.get('SYNC_CONCURRENCY', { infer: true });
    this.delayMs = config.get('SYNC_REQUEST_DELAY_MS', { infer: true });
  }

  /**
   * Runs one sync, unless another run holds the lock (on this or any other
   * instance): then it resolves `null` without doing anything.
   */
  async run(trigger: SyncTrigger): Promise<SyncResult | null> {
    const lock = await this.locks.acquire(SYNC_LOCK_KEY, { ttl: '2m' });
    if (!lock) {
      this.logger.log(`Sync (${trigger}) skipped: another run holds the lock`);
      return null;
    }
    try {
      this.logger.log(`Sync (${trigger}) started`);
      const result = await this.runLocked(lock.signal);
      this.logger.log(`Sync (${trigger}) finished: ${result.status}`, {
        ...result,
        changedSlugs: result.changedSlugs.length,
        errors: result.errors.length,
      });
      if (result.changedSlugs.length > 0) {
        // Every cached API response may now be stale: retire them all.
        await this.cache.invalidate();
      }
      return result;
    } finally {
      await lock.release();
    }
  }

  private async runLocked(signal: AbortSignal): Promise<SyncResult> {
    const now = new Date();
    const runId = await this.repository.startRun();
    const stored = await this.repository.loadAll();
    const counts: SyncCounts = {
      listed: 0,
      fetched: 0,
      updated: 0,
      unchanged: 0,
      archived: 0,
      restored: 0,
      failed: 0,
    };
    const errors: SyncRunError[] = [];
    const changedSlugs = new Set<string>();
    const fail = (target: string, error: unknown) => {
      counts.failed++;
      errors.push({ target, message: messageOf(error) });
      this.logger.warn(`Sync failed for ${target}: ${messageOf(error)}`);
    };

    // 1. Calendar pass.
    const calendar = await this.readCalendar(signal, fail);
    if (!calendar) {
      const result: SyncResult = {
        runId,
        status: 'failed',
        calendarComplete: false,
        changedSlugs: [],
        errors,
        ...counts,
      };
      await this.finish(result);
      return result;
    }
    counts.listed = calendar.items.length;
    const context = buildNormalizeContext(calendar.filters);
    const unmatched = new Set<string>();

    // 2. Detail pass: every listed training.
    const unchangedIds: number[] = [];
    await mapPool(
      calendar.items,
      { concurrency: this.concurrency, delayMs: this.delayMs, signal },
      async (item) => {
        try {
          const outcome = await this.syncOne(
            item,
            stored,
            context,
            now,
            unmatched,
          );
          counts.fetched++;
          if (outcome.kind === 'unchanged') {
            counts.unchanged++;
            unchangedIds.push(item.id);
          } else {
            counts[outcome.kind]++;
            outcome.slugs.forEach((slug) => changedSlugs.add(slug));
          }
        } catch (error) {
          fail(`${item.id}/${item.slug}`, error);
        }
      },
    );
    await this.repository.markSeen(unchangedIds, now);
    if (unmatched.size > 0) {
      this.logger.warn(
        `Course names with no calendar match: ${[...unmatched].join(' | ')}`,
      );
    }

    // 3. Archive pass: only after a complete calendar, so a missing page can't archive anything.
    if (calendar.complete && !signal.aborted) {
      const listed = new Set(calendar.items.map((item) => item.id));
      const candidates = [...stored.values()].filter(
        (row) => row.archivedAt === null && !listed.has(row.wpId),
      );
      await mapPool(
        candidates,
        { concurrency: this.concurrency, delayMs: this.delayMs, signal },
        async (row) => {
          try {
            if (await this.archiveIfGone(row, now)) {
              counts.archived++;
              changedSlugs.add(row.slug);
            }
          } catch (error) {
            fail(`${row.wpId}/${row.slug}`, error);
          }
        },
      );
    }

    if (signal.aborted)
      fail('run', 'Lock lost or shutting down: run stopped early');

    const result: SyncResult = {
      runId,
      status:
        signal.aborted || (counts.fetched === 0 && counts.listed > 0)
          ? 'failed'
          : counts.failed > 0 || !calendar.complete
            ? 'partial'
            : 'success',
      calendarComplete: calendar.complete,
      changedSlugs: [...changedSlugs],
      errors,
      ...counts,
    };
    await this.finish(result);
    return result;
  }

  /**
   * Every calendar page, 1..total_pages (a page past the end returns the last
   * page again, so never "until empty"), deduplicated by id. `null` when the
   * first page fails: then nothing is known about the list.
   */
  private async readCalendar(
    signal: AbortSignal,
    fail: (target: string, error: unknown) => void,
  ): Promise<{
    items: WpCalendarItem[];
    filters: WpCalendarResponse['filters'];
    complete: boolean;
  } | null> {
    let first: WpCalendarResponse;
    try {
      first = await this.wordpress.getCalendarPage(1);
    } catch (error) {
      fail('calendar page 1', error);
      return null;
    }
    const items = new Map(first.items.map((item) => [item.id, item]));
    let complete = true;
    for (let page = 2; page <= first.pagination.total_pages; page++) {
      if (signal.aborted) {
        complete = false;
        break;
      }
      try {
        const next = await this.wordpress.getCalendarPage(page);
        next.items.forEach((item) => items.set(item.id, item));
      } catch (error) {
        complete = false;
        fail(`calendar page ${page}`, error);
      }
    }
    return { items: [...items.values()], filters: first.filters, complete };
  }

  private async syncOne(
    item: WpCalendarItem,
    stored: Map<number, StoredTraining>,
    context: NormalizeContext,
    now: Date,
    unmatched: Set<string>,
  ): Promise<
    { kind: 'unchanged' } | { kind: 'updated' | 'restored'; slugs: string[] }
  > {
    const detail = await this.wordpress.getEvent(item.slug);
    if (!detail) {
      // Listed but gone: it drops out of the calendar soon, then gets archived.
      throw new Error('Listed in the calendar, but its detail answered 404');
    }
    const training = normalizeTraining(detail, context);
    unmatchedCourses(training).forEach((name) => unmatched.add(name));
    const hash = contentHash(training);
    const existing = stored.get(training.wpId);

    if (
      existing &&
      existing.contentHash === hash &&
      existing.archivedAt === null
    ) {
      return { kind: 'unchanged' };
    }

    const renamed = existing && existing.slug !== training.slug;
    const previousSlugs = renamed
      ? [...new Set([...existing.previousSlugs, existing.slug])].filter(
          (slug) => slug !== training.slug,
        )
      : (existing?.previousSlugs ?? []);
    await this.repository.save(training, {
      contentHash: hash,
      previousSlugs,
      now,
    });

    return {
      kind: existing?.archivedAt ? 'restored' : 'updated',
      slugs: renamed ? [training.slug, existing.slug] : [training.slug],
    };
  }

  /**
   * An active training the complete calendar didn't list. Past its end date
   * (Pacific) → `past` without a call; otherwise its detail decides: 404 →
   * `removed`, status past → `past`, still there → `hidden`.
   */
  private async archiveIfGone(
    row: StoredTraining,
    now: Date,
  ): Promise<boolean> {
    if (row.endDate < today(PACIFIC, now)) {
      await this.repository.archive(row.wpId, 'past', now);
      return true;
    }
    const detail = await this.wordpress.getEvent(row.slug);
    const reason =
      !detail || detail.id !== row.wpId
        ? 'removed'
        : detail.status === 'past'
          ? 'past'
          : 'hidden';
    await this.repository.archive(row.wpId, reason, now);
    return true;
  }

  private async finish(result: SyncResult): Promise<void> {
    const { runId, changedSlugs: _changed, ...rest } = result;
    await this.repository.finishRun(runId, { ...rest, finishedAt: new Date() });
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
