/**
 * Free hosts put a site to sleep after about 15 minutes without a visitor, and the next visitor waits for it to start.
 * Opening our own public address keeps it awake. A failed ping does not matter: the next one comes soon.
 */
export function stayAwake(url: string, everyMs = 5 * 60_000): () => void {
  const ping = () => void fetch(`${url.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(30_000) }).then((r) => r.body?.cancel()).catch(() => {});
  const timer = setInterval(ping, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
