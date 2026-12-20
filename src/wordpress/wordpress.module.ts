import { Module } from '@nestjs/common';
import { WordPressClient } from './wordpress.client.js';

/** Only `src/sync/` may import this module: mobile requests never reach WordPress. */
@Module({
  providers: [WordPressClient],
  exports: [WordPressClient],
})
export class WordPressModule {}
