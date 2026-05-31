import { logger } from "./logger.js";
import express from "express";
import { createTasksRouter } from "./routes/tasks.js";

export function createApp({ store, sseHub, taskEngine }) {
  const app = express();

  // Basic request logging plus CORS handling for the browser app.
  app.use((request, response, next) => {
    const startedAt = Date.now();
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type, x-api-key");
    response.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");

    logger.info("request received", {
      method: request.method,
      path: request.path
    });

    response.on("finish", () => {
      logger.info("request completed", {
        method: request.method,
        path: request.path,
        statusCode: response.statusCode,
        durationMs: Date.now() - startedAt
      });
    });

    if (request.method === "OPTIONS") {
      return response.sendStatus(204);
    }
    return next();
  });

  // Parse JSON bodies for task submission, cancel, retry, and seed endpoints.
  app.use(express.json({ limit: "1mb" }));

  // Small landing response so `/` confirms the API is alive.
  app.get("/", (request, response) => {
    response.json({
      ok: true,
      name: "NuvertOS Task Engine API",
      health: "/health",
      tasks: "/tasks",
      stream: "/tasks/stream"
    });
  });

  // Health check used by Docker and local smoke tests.
  app.get("/health", (request, response) => response.json({ ok: true }));

  // Task router handles list, submit, cancel, retry, summary, seed, and SSE.
  app.use("/tasks", createTasksRouter({ store, sseHub, taskEngine }));

  // Central error handler keeps the API response consistent and logs failures.
  app.use((error, request, response, next) => {
    if (error) {
      logger.error("request failed", error, {
        method: request.method,
        path: request.path
      });
      return response.status(500).json({ error: "Internal server error." });
    }
    return next();
  });

  return app;
}
