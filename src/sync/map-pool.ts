import { setTimeout as sleep } from 'node:timers/promises';

/**
 * Runs `fn` over `items` with at most `concurrency` calls in flight, waiting
 * `delayMs` after each call in a worker (to go easy on WordPress). Stops
 * taking new items once `signal` aborts. `fn` must not throw: it handles its
 * own errors, so one item can't stop the others.
 */
export async function mapPool<T>(
  items: readonly T[],
  options: { concurrency: number; delayMs: number; signal?: AbortSignal },
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length && !options.signal?.aborted) {
      const item = items[next++];
      await fn(item);
      if (options.delayMs > 0) await sleep(options.delayMs);
    }
  };
  const workers = Math.max(1, Math.min(options.concurrency, items.length));
  await Promise.all(Array.from({ length: workers }, worker));
}
