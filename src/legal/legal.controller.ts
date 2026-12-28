import { Public } from '@nestjs/authentication';
import { Controller, Get, Header, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import {
  PRIVACY_LAST_UPDATED,
  privacyPolicyHtml,
} from './privacy-policy.html.js';

/** Web pages for people, not part of the `/v1` contract. Static: no database, cache or WordPress. */
@ApiExcludeController()
@Public()
@Controller({ version: VERSION_NEUTRAL })
export class LegalController {
  private readonly privacyPage = privacyPolicyHtml(PRIVACY_LAST_UPDATED);

  @Get('privacy')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'public, max-age=300')
  @Header(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  )
  @Header('X-Content-Type-Options', 'nosniff')
  privacy(): string {
    return this.privacyPage;
  }
}
