import { config } from "../config.js";
import { logger } from "../logger.js";
import { WorkerPool } from "./workerPool.js";

export class TaskEngine {
  constructor({ store, sseHub }) {
    // Create the task engine that connects the store, worker pool, and SSE updates.
    this.store = store;
    this.sseHub = sseHub;
    this.dispatchRunning = false;
    this.dispatchAgain = false;
    this.pool = new WorkerPool({
      size: config.concurrency,
      onTaskEvent: (taskId, patch) => void this.applyTaskEvent(taskId, patch),
      onTaskFailure: (taskId, error) => void this.handleFailure(taskId, error)
    });
    this.pool.setDispatcher(() => this.dispatch());
  }

  start() {
    // Kick off dispatching and keep SSE connections alive with heartbeats.
    void this.dispatch();
    this.heartbeatTimer = setInterval(() => this.sseHub.heartbeat(), 15_000);
  }

  stop() {
    // Stop the heartbeat timer when the engine is shutting down.
    clearInterval(this.heartbeatTimer);
  }

  async dispatch() {
    // Assign queued tasks to any free worker using the fairness queue.
    if (this.dispatchRunning) {
      this.dispatchAgain = true;
      return;
    }

    this.dispatchRunning = true;
    try {
      do {
        this.dispatchAgain = false;

        while (this.pool.availableWorkers.length > 0) {
          const nextTask = this.store.dequeueNextFairTask();
          if (!nextTask) return;

          if (nextTask.status !== "queued") {
            continue;
          }

          const runningTask = await this.store.updateTask(nextTask.id, {
            status: "running",
            startedAt: nextTask.startedAt || new Date().toISOString(),
            workerId: null
          });

          const workerId = this.pool.run(runningTask);
          if (!workerId) {
            await this.store.updateTask(nextTask.id, { status: "queued" });
            this.store.enqueue(nextTask);
            return;
          }

          const updated = await this.store.updateTask(nextTask.id, { workerId });
          this.sseHub.broadcast("task.updated", updated);
          logger.info("task dispatched", { taskId: nextTask.id, clientKey: nextTask.clientKey });
        }
      } while (this.dispatchAgain);
    } finally {
      this.dispatchRunning = false;
    }
  }

  async applyTaskEvent(taskId, patch) {
    // Merge a worker update into the task record and broadcast the change.
    const current = this.store.getTask(taskId);
    if (!current) return;
    if (current.status === "canceled" || current.status === "dead-lettered" || current.status === "completed") {
      return;
    }
    const updated = await this.store.updateTask(taskId, patch);
    if (updated) {
      this.sseHub.broadcast("task.updated", updated);
    }
  }

  async handleFailure(taskId, error) {
    // Retry failed tasks until the retry limit is reached, then dead-letter them.
    const task = this.store.getTask(taskId);
    if (!task) return;
    if (task.status === "canceled" || task.status === "dead-lettered" || task.status === "completed") {
      return;
    }

    const attempts = (task.attempts || 0) + 1;
    const nextStatus = attempts > config.maxRetries ? "dead-lettered" : "queued";
    const updated = await this.store.updateTask(taskId, {
      attempts,
      status: nextStatus,
      lastError: error?.message || String(error),
      progress: nextStatus === "queued" ? 0 : task.progress,
      workerId: null
    });

    if (nextStatus === "queued") {
      this.store.enqueue(updated);
      logger.warn("task requeued after failure", { taskId, attempts });
    } else {
      logger.error("task moved to dead letter queue", error, { taskId, attempts });
    }

    this.sseHub.broadcast("task.updated", updated);
    void this.dispatch();
  }
}
