export const config = {
  // HTTP server settings.
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || "127.0.0.1",
  // File log location used by the logger helper.
  logDir: process.env.LOG_DIR || "logs",
  // MySQL connection settings.
  db: {
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "nuvertos"
  },
  // Worker pool and retry behavior.
  concurrency: Number(process.env.WORKER_CONCURRENCY || 3),
  maxRetries: Number(process.env.MAX_RETRIES || 3),
  // API throttling and fairness tuning.
  rateLimitPerMinute: Number(process.env.RATE_LIMIT_PER_MINUTE || 10),
  fairnessWindowMs: Number(process.env.FAIRNESS_WINDOW_MS || 0)
};
