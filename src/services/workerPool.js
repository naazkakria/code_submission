import { Worker } from "node:worker_threads";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createId } from "../utils/id.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workerScript = path.join(__dirname, "../worker/taskWorker.js");

export class WorkerPool {
  constructor({ size, onTaskEvent, onTaskFailure }) {
    // Create the worker pool and prepare the idle/active tracking lists.
    this.size = size;
    this.onTaskEvent = onTaskEvent;
    this.onTaskFailure = onTaskFailure;
    this.workers = [];
    this.idleWorkers = [];
    this.activeJobs = new Map();

    for (let index = 0; index < size; index += 1) {
      this.spawnWorker();
    }
  }

  spawnWorker() {
    // Start a fresh worker thread and wire up its lifecycle events.
    const worker = new Worker(workerScript, {
      env: { ...process.env, WORKER_ID: createId("worker") }
    });

    const workerInfo = { worker, id: createId("worker"), alive: true };
    this.workers.push(workerInfo);
    this.idleWorkers.push(workerInfo);

    worker.on("message", (message) => {
      const active = this.activeJobs.get(workerInfo.id);
      if (!active) return;

      if (message.type === "progress") {
        this.onTaskEvent?.(active.taskId, { progress: message.progress, status: "running", workerId: workerInfo.id });
      }

      if (message.type === "complete") {
        this.activeJobs.delete(workerInfo.id);
        this.idleWorkers.push(workerInfo);
        this.onTaskEvent?.(active.taskId, { progress: 100, status: "completed", workerId: workerInfo.id, completedAt: new Date().toISOString() });
        this.dispatch?.();
      }

      if (message.type === "failed") {
        this.activeJobs.delete(workerInfo.id);
        this.idleWorkers.push(workerInfo);
        this.onTaskFailure?.(active.taskId, message.error || new Error("Worker task failed"));
        this.dispatch?.();
      }
    });

    worker.on("exit", (code) => {
      workerInfo.alive = false;
      const active = this.activeJobs.get(workerInfo.id);
      this.workers = this.workers.filter((entry) => entry.id !== workerInfo.id);
      this.idleWorkers = this.idleWorkers.filter((entry) => entry.id !== workerInfo.id);
      if (active) {
        this.activeJobs.delete(workerInfo.id);
        this.onTaskFailure?.(active.taskId, new Error(`Worker exited with code ${code}`));
      }
      this.spawnWorker();
      this.dispatch?.();
    });

    worker.on("error", (error) => {
      const active = this.activeJobs.get(workerInfo.id);
      if (active) {
        this.activeJobs.delete(workerInfo.id);
        this.onTaskFailure?.(active.taskId, error);
      }
    });
  }

  setDispatcher(dispatch) {
    // Store the dispatcher callback so workers can trigger another scheduling pass.
    this.dispatch = dispatch;
  }

  get availableWorkers() {
    return this.idleWorkers.filter((workerInfo) => workerInfo.alive);
  }

  run(task) {
    // Send one task to the next available idle worker.
    const workerInfo = this.idleWorkers.find((entry) => entry.alive);
    if (!workerInfo) return false;
    this.idleWorkers = this.idleWorkers.filter((entry) => entry.id !== workerInfo.id);
    this.activeJobs.set(workerInfo.id, { taskId: task.id, clientKey: task.clientKey });
    workerInfo.worker.postMessage({
      type: "run",
      task: {
        id: task.id,
        type: task.type,
        priority: task.priority,
        payload: task.payload,
        durationMs: task.durationMs || null,
        shouldCrash: Boolean(task.payload?.shouldCrash)
      }
    });
    return workerInfo.id;
  }
}
