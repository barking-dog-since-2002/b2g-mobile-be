import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ResponseCache } from '../cache/response-cache.service.js';
import { PACIFIC, today } from '../common/pacific-time.js';
import type { Env } from '../config/env.js';
import { toDetail, toListItem } from './trainings.mapper.js';
import { TrainingsRepository } from './trainings.repository.js';
import {
  type ListTrainingsQuery,
  slugSchema,
  type TrainingDetail,
  type TrainingFilters,
  type TrainingGroups,
  type TrainingKind,
  type TrainingList,
} from './trainings.schemas.js';

/**
 * Every read goes through ResponseCache (local → Redis → Postgres), keyed by
 * what determines the answer: the query and, for lists, today's Pacific date
 * (trainings drop out after their end date). The sync invalidates on change.
 */
@Injectable()
export class TrainingsService {
  private readonly publicSiteUrl: string;

  constructor(
    private readonly repository: TrainingsRepository,
    private readonly cache: ResponseCache,
    config: ConfigService<Env, true>,
  ) {
    this.publicSiteUrl = config.get('PUBLIC_SITE_URL', { infer: true });
  }

  list(query: ListTrainingsQuery): Promise<TrainingList> {
    const day = today(PACIFIC);
    return this.cache.getOrLoad(
      `trainings:list:${day}:${queryKey(query)}`,
      () => this.loadList(query, day),
    );
  }

  filters(): Promise<TrainingFilters> {
    const day = today(PACIFIC);
    return this.cache.getOrLoad(`trainings:filters:${day}`, () =>
      this.repository.filterOptions(day),
    );
  }

  groups(limit: number): Promise<TrainingGroups> {
    const day = today(PACIFIC);
    return this.cache.getOrLoad(
      `trainings:groups:${day}:${limit}`,
      async () => {
        const first = (kind: TrainingKind) =>
          this.loadList({ kind, page: 1, perPage: limit }, day).then(
            (l) => l.items,
          );
        const [inPerson, liveOnline, freeWebinar] = await Promise.all([
          first('in-person'),
          first('live-online'),
          first('free-webinar'),
        ]);
        return { inPerson, liveOnline, freeWebinar };
      },
    );
  }

  async findOne(slug: string): Promise<TrainingDetail> {
    // A malformed slug can't exist: answer 404 without touching cache or DB.
    if (!slugSchema.safeParse(slug).success) throw notFound();
    const detail = await this.cache.getOrLoad(
      `trainings:detail:${slug}`,
      async () => {
        const row = await this.repository.findBySlug(slug);
        return row ? toDetail(row, this.publicSiteUrl) : null;
      },
    );
    if (!detail) throw notFound();
    return detail;
  }

  private async loadList(
    query: ListTrainingsQuery,
    day: string,
  ): Promise<TrainingList> {
    const { rows, total } = await this.repository.list(query, day);
    return {
      items: rows.map(toListItem),
      pagination: {
        page: query.page,
        perPage: query.perPage,
        total,
        totalPages: Math.ceil(total / query.perPage),
      },
    };
  }
}

/** The same query always gives the same key, whatever the parameter order. */
function queryKey(query: ListTrainingsQuery): string {
  return Object.entries(query)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join('&');
}

function notFound(): NotFoundException {
  return new NotFoundException('Training not found');
}
