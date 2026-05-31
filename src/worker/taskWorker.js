import { parentPort } from "node:worker_threads";
import { logger } from "../logger.js";

// Pause between progress updates so the worker can simulate real execution time.
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Choose a random runtime between 5 and 30 seconds when no explicit duration is supplied.
function randomDuration() {
  return Math.floor(5_000 + Math.random() * 25_000);
}

// Listen for a single task payload from the parent thread and simulate execution.
parentPort.on("message", async (message) => {
  if (message.type !== "run") {
    logger.warn("worker ignored message", { messageType: message.type });
    return;
  }

  const task = message.task;
  const durationMs = task.durationMs || randomDuration();
  const startedAt = Date.now();
  const progressInterval = 1_000;
  const crashAt = task.shouldCrash ? Math.floor(Math.random() * 70) + 10 : null;
  let lastLoggedBucket = 0;

  logger.info("worker accepted task", {
    taskId: task.id,
    taskType: task.type,
    clientKey: task.clientKey
  });

  if (!task.durationMs) {
    logger.info("worker chose random duration", {
      taskId: task.id,
      taskType: task.type,
      clientKey: task.clientKey,
      durationMs
    });
  }

  logger.info("worker started task", {
    taskId: task.id,
    taskType: task.type,
    clientKey: task.clientKey,
    durationMs
  });

  try {
    while (true) {
      const elapsed = Date.now() - startedAt;
      const progress = Math.min(100, Math.floor((elapsed / durationMs) * 100));
      const normalizedProgress = Math.max(progress, 1);
      parentPort.postMessage({ type: "progress", progress: normalizedProgress });

      const progressBucket = Math.floor(normalizedProgress / 25) * 25;
      if (progressBucket > lastLoggedBucket || normalizedProgress === 100) {
        lastLoggedBucket = progressBucket;
        logger.info("worker progress update", {
          taskId: task.id,
          taskType: task.type,
          clientKey: task.clientKey,
          progress: normalizedProgress
        });
      }

      if (crashAt && progress >= crashAt) {
        logger.warn("worker simulated crash", {
          taskId: task.id,
          taskType: task.type,
          clientKey: task.clientKey,
          crashAt
        });
        process.exit(1);
      }

      if (elapsed >= durationMs) {
        break;
      }

      await sleep(progressInterval);
    }

    logger.info("worker completed task", {
      taskId: task.id,
      taskType: task.type,
      clientKey: task.clientKey,
      elapsedMs: Date.now() - startedAt
    });
    parentPort.postMessage({ type: "complete" });
  } catch (error) {
    logger.error("worker failed task", error, {
      taskId: task.id,
      taskType: task.type,
      clientKey: task.clientKey
    });
    parentPort.postMessage({ type: "failed", error: error?.message || "Worker failure" });
  }
});
