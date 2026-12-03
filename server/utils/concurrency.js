/**
 * Run `fn` over `items` with at most `limit` tasks in flight at once.
 * This is our rate-control for bulk CSV: a 50-row file never fires 50
 * simultaneous Gemini/DNS calls — only `limit` workers pull from the queue.
 * Results are returned in input order.
 */
export async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;

  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}
