import { Router } from "express";
import { storage } from "../storage";
import { log } from "../vite";

const router = Router();

/**
 * Liveness: the process is up and serving HTTP. Never touches the database.
 *
 * This is the path Render's health check should poll. Render calls its health
 * check path continuously, and every database query resets Neon's
 * scale-to-zero timer, so polling /api/health keeps the compute awake around
 * the clock and bills it for every hour. Reachability of the database is
 * still proven at deploy time, because the pre-deploy migration fails (and
 * cancels the deploy) when the database cannot be reached.
 */
router.get("/api/live", (_req, res) => {
  res.json({ status: "OK" });
});

/**
 * Liveness plus readiness. For manual checks and monitors that should notice
 * a database outage; do not point Render's health check here (see /api/live).
 *
 * Answering OK without touching the database would report only that Node is
 * running. The query is deliberately trivial and bounded: a hung connection
 * has to fail the check rather than hold the request open until the
 * platform's own timeout.
 */
export const HEALTH_DB_TIMEOUT_MS = 5000;

router.get("/api/health", async (_req, res) => {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      storage.ping(),
      new Promise((_resolve, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(`database did not answer within ${HEALTH_DB_TIMEOUT_MS}ms`),
            ),
          HEALTH_DB_TIMEOUT_MS,
        );
      }),
    ]);
    res.json({ status: "OK", database: "OK" });
  } catch (err) {
    log(
      `health check failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    res.status(503).json({ status: "unavailable", database: "unreachable" });
  } finally {
    if (timer) clearTimeout(timer);
  }
});

export default router;
