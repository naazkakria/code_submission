import { createId } from "../utils/id.js";
import { logger } from "../logger.js";

// Small normalization hook for future task-shape cleanup.
function parseTaskList(items) {
  return items.map((task) => task);
}

export class TaskStore {
  constructor({ repository }) {
    // Repository handles durable MySQL reads and writes.
    this.repository = repository;
    // In-memory snapshot used by the scheduler and API responses.
    this.tasks = new Map();
    // Per-client queues keep task priority ordering local to each client.
    this.clientQueues = new Map();
    // Round-robin order across clients for fairness.
    this.clientOrder = [];
  }

  async initialize() {
    logger.info("task store initialization started");
    await this.repository.init();
    await this.repository.recoverUnfinishedTasks();

    const tasks = await this.repository.getAllTasks();
    this.tasks.clear();
    this.clientQueues.clear();
    this.clientOrder = [];

    for (const task of parseTaskList(tasks)) {
      this.tasks.set(task.id, task);
      if (task.status === "queued") {
        this.enqueue(task);
      }
    }

    logger.info("task store initialization complete", {
      totalTasks: this.tasks.size,
      queuedTasks: this.clientOrder.reduce((count, clientKey) => {
        const queue = this.clientQueues.get(clientKey) || [];
        return count + queue.filter((taskId) => {
          const task = this.tasks.get(taskId);
          return task && task.status === "queued";
        }).length;
      }, 0),
      clientsInRotation: this.clientOrder.length
    });
  }

  enqueue(task) {
    // Ensure each client has its own queue before inserting work.
    if (!this.clientQueues.has(task.clientKey)) {
      this.clientQueues.set(task.clientKey, []);
    }

    const queue = this.clientQueues.get(task.clientKey);
    // Avoid duplicate IDs when a task is re-queued after updates.
    if (!queue.includes(task.id)) {
      queue.push(task.id);
    }

    // Sort by higher priority first, then by oldest task first.
    queue.sort((leftId, rightId) => {
      const left = this.tasks.get(leftId);
      const right = this.tasks.get(rightId);
      if (!left || !right) return 0;
      if (left.priority !== right.priority) return right.priority - left.priority;
      return new Date(left.createdAt) - new Date(right.createdAt);
    });

    // Add the client to the fairness rotation if needed.
    if (!this.clientOrder.includes(task.clientKey)) {
      this.clientOrder.push(task.clientKey);
    }
  }

  dequeueNextFairTask() {
    // No active clients means there is nothing to schedule.
    if (this.clientOrder.length === 0) return null;

    const visitedClients = [];

    // Round-robin over clients so one client cannot monopolize workers.
    while (this.clientOrder.length > 0) {
      const clientKey = this.clientOrder.shift();
      visitedClients.push(clientKey);
      // Only keep queued tasks in the local view before selecting the next one.
      const queue = (this.clientQueues.get(clientKey) || []).filter((taskId) => {
        const task = this.tasks.get(taskId);
        return task && task.status === "queued";
      });

      // Skip clients that no longer have queued work.
      if (queue.length === 0) {
        this.clientQueues.set(clientKey, queue);
        continue;
      }

      // Pick the highest-priority queued task for the current client.
      const nextTaskId = queue.shift();
      this.clientQueues.set(clientKey, queue);

      // Reinsert the client if it still has queued work.
      if (queue.length > 0 && !this.clientOrder.includes(clientKey)) {
        this.clientOrder.push(clientKey);
      }

      // Restore earlier visited clients that still have queued work.
      for (const visitedClient of visitedClients.slice(0, -1)) {
        const visitedQueue = this.clientQueues.get(visitedClient) || [];
        if (visitedQueue.some((taskId) => {
          const task = this.tasks.get(taskId);
          return task && task.status === "queued";
        }) && !this.clientOrder.includes(visitedClient)) {
          this.clientOrder.push(visitedClient);
        }
      }

      return this.tasks.get(nextTaskId);
    }

    // Remove stale clients that no longer have queued work.
    this.clientOrder = this.clientOrder.filter((clientKey) => {
      const queue = this.clientQueues.get(clientKey) || [];
      return queue.some((taskId) => {
        const task = this.tasks.get(taskId);
        return task && task.status === "queued";
      });
    });

    return null;
  }

  async createTask({ clientKey, type, priority, payload }) {
    // Build the canonical queued task record.
    const task = {
      id: createId("task"),
      clientKey,
      type,
      priority,
      payload,
      status: "queued",
      progress: 0,
      attempts: 0,
      maxRetries: 3,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      startedAt: null,
      completedAt: null,
      lastError: null,
      workerId: null
    };

    logger.info("task created", {
      taskId: task.id,
      clientKey: task.clientKey,
      type: task.type,
      priority: task.priority
    });

    // Persist first, then keep the in-memory scheduler in sync.
    await this.repository.createTask(task);
    this.tasks.set(task.id, task);
    this.enqueue(task);
    return task;
  }

  async updateTask(taskId, patch) {
    // Read the current snapshot so partial patches can preserve missing fields.
    const current = this.tasks.get(taskId);
    if (!current) return null;

    // Merge carefully so undefined does not wipe out existing values.
    const updated = {
      ...current,
      ...patch,
      clientKey: patch.clientKey ?? current.clientKey,
      type: patch.type ?? current.type,
      priority: patch.priority ?? current.priority,
      payload: Object.prototype.hasOwnProperty.call(patch, "payload") ? patch.payload : current.payload,
      status: patch.status ?? current.status,
      progress: patch.progress ?? current.progress,
      attempts: patch.attempts ?? current.attempts,
      maxRetries: patch.maxRetries ?? current.maxRetries,
      startedAt: Object.prototype.hasOwnProperty.call(patch, "startedAt") ? patch.startedAt : current.startedAt,
      completedAt: Object.prototype.hasOwnProperty.call(patch, "completedAt") ? patch.completedAt : current.completedAt,
      lastError: Object.prototype.hasOwnProperty.call(patch, "lastError") ? patch.lastError : current.lastError,
      workerId: Object.prototype.hasOwnProperty.call(patch, "workerId") ? patch.workerId : current.workerId,
      updatedAt: new Date().toISOString()
    };

    logger.info("task updated", {
      taskId,
      status: updated.status,
      progress: updated.progress,
      attempts: updated.attempts
    });

    // Persist the new state before updating the in-memory copy.
    await this.repository.updateTask(taskId, updated);
    this.tasks.set(taskId, updated);

    // Keep queued tasks visible to the scheduler.
    if (updated.status === "queued") {
      this.enqueue(updated);
    }

    return updated;
  }

  getTask(taskId) {
    // Fast lookup from the in-memory snapshot.
    return this.tasks.get(taskId) || null;
  }

  async cancelTask(taskId) {
    // Only active tasks should be cancelable.
    const current = this.tasks.get(taskId);
    if (!current) return null;
    if (current.status === "completed" || current.status === "dead-lettered" || current.status === "canceled") return current;
    logger.info("task canceled", { taskId, clientKey: current.clientKey });
    return this.updateTask(taskId, { status: "canceled" });
  }

  async retryTask(taskId) {
    // Only dead-lettered tasks are eligible for retry.
    const current = this.tasks.get(taskId);
    if (!current) return null;
    if (current.status !== "dead-lettered") return current;
    logger.info("task retried", { taskId, clientKey: current.clientKey });
    return this.updateTask(taskId, {
      status: "queued",
      progress: 0,
      attempts: 0,
      lastError: null,
      startedAt: null,
      completedAt: null,
      workerId: null
    });
  }

  async listTasks(filters = {}) {
    // Querying and pagination are handled directly by MySQL.
    return this.repository.listTasks(filters);
  }

  async summary() {
    // Summary counters also come from the database.
    return this.repository.summary();
  }
}
