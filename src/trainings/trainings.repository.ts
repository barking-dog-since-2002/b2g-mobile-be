import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  and,
  arrayContains,
  asc,
  count,
  desc,
  eq,
  gte,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import type { Database } from '../database/database.js';
import { type Training, trainings } from '../database/schema.js';
import type { ListTrainingsQuery, TrainingKind } from './trainings.schemas.js';

/** Read-only queries for the mobile API. Only active trainings are visible. */
@Injectable()
export class TrainingsRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /**
   * Active trainings that haven't ended (Pacific `today`), oldest start first.
   * The sync archives ended ones within minutes; the date check covers the gap.
   */
  async list(
    query: ListTrainingsQuery,
    today: string,
  ): Promise<{ rows: Training[]; total: number }> {
    const where = and(
      this.upcoming(today),
      query.q ? this.matches(query.q) : undefined,
      query.kind ? eq(trainings.kind, query.kind) : undefined,
      query.state ? eq(trainings.stateCode, query.state) : undefined,
      query.course
        ? arrayContains(trainings.courseSlugs, [query.course])
        : undefined,
      query.from ? gte(trainings.startDate, query.from) : undefined,
      query.to ? lte(trainings.startDate, query.to) : undefined,
    );
    const [rows, [{ total }]] = await Promise.all([
      this.db
        .select()
        .from(trainings)
        .where(where)
        .orderBy(asc(trainings.startsAt), asc(trainings.wpId))
        .limit(query.perPage)
        .offset((query.page - 1) * query.perPage),
      this.db.select({ total: count() }).from(trainings).where(where),
    ]);
    return { rows, total };
  }

  /** By current slug, or by a former one (old links keep working). */
  async findBySlug(slug: string): Promise<Training | undefined> {
    const [row] = await this.db
      .select()
      .from(trainings)
      .where(
        and(
          isNull(trainings.archivedAt),
          or(
            eq(trainings.slug, slug),
            arrayContains(trainings.previousSlugs, [slug]),
          ),
        ),
      )
      .orderBy(desc(sql`${trainings.slug} = ${slug}`))
      .limit(1);
    return row;
  }

  /** What the filter menus can offer: only values that have upcoming trainings. */
  async filterOptions(today: string): Promise<{
    kinds: TrainingKind[];
    states: { label: string; value: string }[];
    courses: { label: string; value: string }[];
  }> {
    const upcoming = this.upcoming(today);
    const [kinds, states, courses] = await Promise.all([
      this.db
        .selectDistinct({ kind: trainings.kind })
        .from(trainings)
        .where(upcoming),
      this.db
        .selectDistinct({ label: trainings.state, value: trainings.stateCode })
        .from(trainings)
        .where(
          and(
            upcoming,
            isNotNull(trainings.stateCode),
            isNotNull(trainings.state),
          ),
        )
        .orderBy(asc(trainings.state)),
      this.db.execute(sql`
        select c->>'slug' as value, min(c->>'name') as label
        from ${trainings}, jsonb_array_elements(${trainings.courses}) as c
        where ${upcoming} and c->>'slug' is not null
        group by 1
        order by 2
      `),
    ]);
    return {
      kinds: kinds.map((k) => k.kind),
      states: states.map((s) => ({
        label: s.label ?? '',
        value: s.value ?? '',
      })),
      courses: (
        courses as unknown as { rows: { label: string; value: string }[] }
      ).rows,
    };
  }

  /**
   * Every word of `q` (already lowercased by the schema) appears somewhere in
   * the training's searchable text. A plain substring scan: a few hundred
   * active rows don't need an index, and results stay in start order.
   */
  private matches(q: string) {
    const text = sql`translate(lower(concat_ws(' ',
      ${trainings.title}, ${trainings.city}, ${trainings.state},
      ${trainings.stateCode}, ${trainings.venue},
      ${trainings.instructor}->>'name',
      (select string_agg(c->>'name', ' ')
         from jsonb_array_elements(${trainings.courses}) as c),
      ${trainings.summary})), ${'\u2018\u2019'}, ${"''"})`;
    return and(
      ...q
        .split(' ')
        .map((word) => sql`${text} like ${`%${escapeLike(word)}%`}`),
    );
  }

  private upcoming(today: string) {
    return and(isNull(trainings.archivedAt), gte(trainings.endDate, today));
  }
}

/** A user's word as a literal LIKE pattern: `%` and `_` match only themselves. */
function escapeLike(word: string): string {
  return word.replace(/[\\%_]/g, (char) => `\\${char}`);
}
