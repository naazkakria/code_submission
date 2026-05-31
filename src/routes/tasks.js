import { Router } from "express";
import { apiKeyMiddleware } from "../middleware/apiKey.js";
import { rateLimitMiddleware } from "../middleware/rateLimit.js";

function validateTaskInput(body) {
  // Keep the task payload simple and reject malformed submissions early.
  if (!body || typeof body !== "object") return "Request body must be JSON.";
  if (typeof body.type !== "string" || !body.type.trim()) return "type must be a non-empty string.";
  const priority = Number(body.priority);
  if (!Number.isInteger(priority) || priority < 1 || priority > 5) return "priority must be an integer from 1 to 5.";
  if (!Object.prototype.hasOwnProperty.call(body, "payload")) return "payload is required.";
  return null;
}

export function createTasksRouter({ store, sseHub, taskEngine }) {
  const router = Router();

  // Seed helper creates a batch of demo tasks for testing and demos.
  router.post("/seed", async (request, response, next) => {
    const count = Math.min(Math.max(Number(request.body?.count || 50), 1), 250);
    const taskTypes = ["image-processing", "report-generation", "data-import", "etl", "webhook"];
    const clientKeys = ["client_alpha", "client_beta", "client_gamma", "client_delta", "client_epsilon"];
    const tasks = [];

    try {
      for (let index = 0; index < count; index += 1) {
        const task = await store.createTask({
          clientKey: clientKeys[index % clientKeys.length],
          type: taskTypes[index % taskTypes.length],
          priority: 1 + (index % 5),
          payload: {
            index,
            seed: true,
            shouldCrash: index % 17 === 0
          }
        });
        tasks.push(task);
      }

      sseHub.broadcast("tasks.seeded", { count: tasks.length });
      void taskEngine.dispatch();
      return response.status(201).json({ count: tasks.length, tasks });
    } catch (error) {
      return next(error);
    }
  });

  // Submit a new task after validating the request and applying rate limits.
  router.post("/", apiKeyMiddleware, rateLimitMiddleware, async (request, response, next) => {
    const validationError = validateTaskInput(request.body);
    if (validationError) {
      return response.status(400).json({ error: validationError });
    }

    try {
      const task = await store.createTask({
        clientKey: request.apiKey,
        type: request.body.type.trim(),
        priority: Number(request.body.priority),
        payload: request.body.payload
      });

      sseHub.broadcast("task.created", task);
      void taskEngine.dispatch();
      return response.status(201).json({ task });
    } catch (error) {
      return next(error);
    }
  });

  // Return a paginated and filtered task list for the dashboard.
  router.get("/", async (request, response, next) => {
    try {
      const { items, pagination } = await store.listTasks({
        status: request.query.status,
        priority: request.query.priority,
        type: request.query.type,
        q: request.query.q,
        from: request.query.from,
        to: request.query.to,
        page: request.query.page,
        limit: request.query.limit
      });

      response.json({ items, pagination });
    } catch (error) {
      return next(error);
    }
  });

  // Return a compact status summary for the dashboard cards.
  router.get("/summary", async (request, response, next) => {
    try {
      response.json(await store.summary());
    } catch (error) {
      return next(error);
    }
  });

  // Cancel a queued or running task and broadcast the update.
  router.post("/:id/cancel", async (request, response, next) => {
    try {
      const task = store.getTask(request.params.id);
      if (!task) {
        return response.status(404).json({ error: "Task not found." });
      }
      const updated = await store.cancelTask(task.id);
      sseHub.broadcast("task.updated", updated);
      void taskEngine.dispatch();
      return response.json({ task: updated });
    } catch (error) {
      return next(error);
    }
  });

  // Retry a dead-lettered task by resetting it back to queued.
  router.post("/:id/retry", async (request, response, next) => {
    try {
      const task = await store.retryTask(request.params.id);
      if (!task) {
        return response.status(404).json({ error: "Task not found." });
      }
      if (task.status !== "queued") {
        return response.status(400).json({ error: "Only dead-lettered tasks can be retried." });
      }
      sseHub.broadcast("task.updated", task);
      void taskEngine.dispatch();
      return response.json({ task });
    } catch (error) {
      return next(error);
    }
  });

  // Open an SSE stream so the browser can receive live task events.
  router.get("/stream", (request, response) => {
    response.setHeader("Content-Type", "text/event-stream");
    response.setHeader("Cache-Control", "no-cache, no-transform");
    response.setHeader("Connection", "keep-alive");
    response.flushHeaders?.();
    response.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    sseHub.addClient(response);
  });

  return router;
}
