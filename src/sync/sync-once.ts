// One sync, then exit: `npm run sync:once`. Same code path, lock and run log
// as the scheduled job; the schedule itself is off (SYNC_ENABLED=false).
import { NestFactory } from '@nestjs/core';

process.env.SYNC_ENABLED = 'false';

const { AppModule } = await import('../app.module.js');
const { SyncService } = await import('./sync.service.js');

const app = await NestFactory.createApplicationContext(AppModule);
app.enableShutdownHooks();
let exitCode = 0;
try {
  const result = await app.get(SyncService).run('manual');
  if (!result) {
    console.log('Another sync holds the lock; nothing done.');
  } else {
    const { changedSlugs, errors, ...summary } = result;
    console.log(
      JSON.stringify(
        { ...summary, changed: changedSlugs.length, errors },
        null,
        2,
      ),
    );
    exitCode = result.status === 'failed' ? 1 : 0;
  }
} finally {
  await app.close();
}
process.exit(exitCode);
