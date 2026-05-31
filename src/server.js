import http from "node:http";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { SseHub } from "./services/sseHub.js";
import { TaskEngine } from "./services/taskEngine.js";
import { createApp } from "./app.js";
import { createDatabasePool } from "./db/mysql.js";
import { TaskRepository } from "./repositories/taskRepository.js";
import { TaskStore } from "./store/taskStore.js";

async function main() {
  // Create the MySQL pool first so the app can fail fast if the database is unavailable.
  const pool = await createDatabasePool();

  // Wrap the database in a repository so the rest of the app does not talk SQL directly.
  const repository = new TaskRepository(pool);

  // Load persisted tasks into memory and rebuild the live scheduling queues.
  const store = new TaskStore({ repository });
  await store.initialize();

  // SSE hub keeps browser clients subscribed to live task updates.
  const sseHub = new SseHub();

  // Worker engine owns task dispatch, retries, crash recovery, and progress updates.
  const taskEngine = new TaskEngine({ store, sseHub });

  // Express app wires routes, middleware, and API endpoints together.
  const app = createApp({ store, sseHub, taskEngine });
  const server = http.createServer(app);

  // Start worker scheduling after the store is ready.
  taskEngine.start();

  // Bind the HTTP server to the configured host and port.
  server.listen(config.port, config.host, () => {
    logger.info("backend started", {
      port: config.port,
      host: config.host,
      concurrency: config.concurrency
    });
  });
}

// Only run the server when this file is executed directly, not when imported by tests.
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    logger.error("failed to start backend", error);
    process.exit(1);
  });
}
