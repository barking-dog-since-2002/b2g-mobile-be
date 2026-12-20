import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  and,
  eq,
  getTableColumns,
  inArray,
  isNull,
  ne,
  sql,
} from 'drizzle-orm';
import type { Database } from '../database/database.js';
import {
  type SyncRun,
  syncRuns,
  type Training,
  trainings,
} from '../database/schema.js';
import type { NormalizedTraining } from './training.normalizer.js';

/** What the sync needs to know about a stored training. */
export type StoredTraining = Pick<
  Training,
  'wpId' | 'slug' | 'previousSlugs' | 'contentHash' | 'archivedAt' | 'endDate'
>;

export type ArchiveReason = NonNullable<Training['archiveReason']>;

/** Columns an upsert overwrites: everything except identity and creation time. */
const UPSERT_SET = Object.fromEntries(
  Object.entries(getTableColumns(trainings))
    .filter(([field]) => !['id', 'wpId', 'createdAt'].includes(field))
    .map(([field, column]) => [field, sql.raw(`excluded."${column.name}"`)]),
);

/** Every database operation of the sync. Keeps SQL out of SyncService. */
@Injectable()
export class SyncRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async loadAll(): Promise<Map<number, StoredTraining>> {
    const rows = await this.db
      .select({
        wpId: trainings.wpId,
        slug: trainings.slug,
        previousSlugs: trainings.previousSlugs,
        contentHash: trainings.contentHash,
        archivedAt: trainings.archivedAt,
        endDate: trainings.endDate,
      })
      .from(trainings);
    return new Map(rows.map((row) => [row.wpId, row]));
  }

  /**
   * Inserts or updates a training by `wp_id`, and makes it active.
   *
   * WordPress keeps slugs unique among live posts, so an active row of another
   * training with the same slug is stale (WP reused the slug): it is archived
   * first, in the same transaction, to free the partial unique index.
   */
  async save(
    training: NormalizedTraining,
    meta: { contentHash: string; previousSlugs: string[]; now: Date },
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(trainings)
        .set({ archivedAt: meta.now, archiveReason: 'removed' })
        .where(
          and(
            eq(trainings.slug, training.slug),
            ne(trainings.wpId, training.wpId),
            isNull(trainings.archivedAt),
          ),
        );
      await tx
        .insert(trainings)
        .values({
          ...training,
          previousSlugs: meta.previousSlugs,
          contentHash: meta.contentHash,
          lastSeenAt: meta.now,
          syncedAt: meta.now,
          archivedAt: null,
          archiveReason: null,
        })
        .onConflictDoUpdate({ target: trainings.wpId, set: UPSERT_SET });
    });
  }

  /** Unchanged trainings the calendar listed: only `last_seen_at` moves. */
  async markSeen(wpIds: number[], now: Date): Promise<void> {
    if (wpIds.length === 0) return;
    await this.db
      .update(trainings)
      .set({ lastSeenAt: now })
      .where(inArray(trainings.wpId, wpIds));
  }

  async archive(wpId: number, reason: ArchiveReason, now: Date): Promise<void> {
    await this.db
      .update(trainings)
      .set({ archivedAt: now, archiveReason: reason })
      .where(and(eq(trainings.wpId, wpId), isNull(trainings.archivedAt)));
  }

  async startRun(): Promise<string> {
    const [run] = await this.db
      .insert(syncRuns)
      .values({})
      .returning({ id: syncRuns.id });
    return run.id;
  }

  async finishRun(
    id: string,
    result: Omit<SyncRun, 'id' | 'startedAt'>,
  ): Promise<void> {
    await this.db.update(syncRuns).set(result).where(eq(syncRuns.id, id));
  }
}
