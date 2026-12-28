import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { Controller, Get, Header } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { AuthUser } from '../auth/auth.types.js';
import { openApiSchema } from '../common/openapi.js';
import { type Me, meSchema } from './me.schemas.js';

/** The signed-in person's own data. Personal: never cached or shared. */
@ApiTags('me')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Not signed in, or the token expired' })
@ApiForbiddenResponse({ description: 'The email address is not verified' })
@ApiServiceUnavailableResponse({ description: 'Sign-in is unavailable; retry' })
@Authenticate({ verifiedEmail: true })
@Controller({ path: 'me', version: '1' })
export class MeController {
  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Who is signed in' })
  @ApiOkResponse({ schema: openApiSchema(meSchema) })
  me(@CurrentUser() user: AuthUser): Me {
    return meSchema.parse(user);
  }
}
