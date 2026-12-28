import { Public } from '@nestjs/authentication';
import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { ApiQueryFrom, openApiSchema } from '../common/openapi.js';
import { SchemaPipe } from '../common/schema.pipe.js';
import { TrainingsService } from './trainings.service.js';
import {
  errorSchema,
  type GroupsQuery,
  groupsQuery,
  type ListTrainingsQuery,
  listTrainingsQuery,
  type TrainingDetail,
  trainingDetailSchema,
  type TrainingFilters,
  trainingFiltersSchema,
  type TrainingGroups,
  trainingGroupsSchema,
  type TrainingList,
  trainingListSchema,
} from './trainings.schemas.js';

const badRequest = ApiBadRequestResponse({
  description: 'Invalid query parameter; `message` lists each problem',
  schema: openApiSchema(errorSchema),
});

/**
 * Mobile API: `/v1/trainings`. Data comes from our database (synced from
 * WordPress), through the response cache; never from WordPress directly.
 * `Cache-Control` lets the app and any CDN reuse answers for a minute.
 */
@ApiTags('trainings')
@Public()
@Controller({ path: 'trainings', version: '1' })
export class TrainingsController {
  constructor(private readonly trainings: TrainingsService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({
    summary: 'Upcoming trainings',
    description:
      'Ordered by start time. Archived and ended trainings are excluded.',
  })
  @ApiQueryFrom(listTrainingsQuery)
  @ApiOkResponse({ schema: openApiSchema(trainingListSchema) })
  @badRequest
  list(
    @Query(new SchemaPipe(listTrainingsQuery)) query: ListTrainingsQuery,
  ): Promise<TrainingList> {
    return this.trainings.list(query);
  }

  // Static paths before `:slug`: the Express adapter matches in order.
  @Get('filters')
  @Header('Cache-Control', 'public, max-age=300')
  @ApiOperation({
    summary: 'Filter options',
    description: 'Kinds, states and courses that have upcoming trainings.',
  })
  @ApiOkResponse({ schema: openApiSchema(trainingFiltersSchema) })
  filters(): Promise<TrainingFilters> {
    return this.trainings.filters();
  }

  @Get('groups')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({
    summary: 'Next trainings of each kind',
    description: 'For the home screen.',
  })
  @ApiQueryFrom(groupsQuery)
  @ApiOkResponse({ schema: openApiSchema(trainingGroupsSchema) })
  @badRequest
  groups(
    @Query(new SchemaPipe(groupsQuery)) query: GroupsQuery,
  ): Promise<TrainingGroups> {
    return this.trainings.groups(query.limit);
  }

  @Get(':slug')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({
    summary: 'One training',
    description:
      'A former slug (renamed in WordPress) also finds the training.',
  })
  @ApiParam({ name: 'slug', example: 'roanoke-virginia-01112027' })
  @ApiOkResponse({ schema: openApiSchema(trainingDetailSchema) })
  @ApiNotFoundResponse({
    description: 'No such training',
    schema: openApiSchema(errorSchema),
  })
  findOne(@Param('slug') slug: string): Promise<TrainingDetail> {
    return this.trainings.findOne(slug);
  }
}
