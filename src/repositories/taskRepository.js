function toIso(value) {
  // Normalize DB dates into ISO strings for the app layer.
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return new Date(value).toISOString();
}

function toDbDate(value) {
  // Convert app timestamps into MySQL-friendly Date objects.
  if (!value) return null;
  return value instanceof Date ? value : new Date(value);
}

function fromRow(row) {
  // Map one MySQL row into the task shape used throughout the app.
  if (!row) return null;
  return {
    id: row.id,
    clientKey: row.client_key,
    type: row.type,
    priority: Number(row.priority),
    payload: typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload,
    status: row.status,
    progress: Number(row.progress),
    attempts: Number(row.attempts),
    maxRetries: Number(row.max_retries),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    startedAt: toIso(row.started_at),
    completedAt: toIso(row.completed_at),
    lastError: row.last_error,
    workerId: row.worker_id
  };
}

function buildStatusFilter(status) {
  // Split comma-separated status filters into an array for SQL IN clauses.
  const values = status ? (Array.isArray(status) ? status : String(status).split(",").map((item) => item.trim()).filter(Boolean)) : [];
  return values;
}

function buildPriorityFilter(priority) {
  // Split comma-separated priority filters into numeric values.
  const values = priority ? (Array.isArray(priority) ? priority : String(priority).split(",").map((item) => Number(item.trim())).filter((item) => Number.isInteger(item))) : [];
  return values;
}

function buildTypeFilter(type) {
  // Split comma-separated type filters into clean string values.
  const values = type ? (Array.isArray(type) ? type : String(type).split(",").map((item) => item.trim()).filter(Boolean)) : [];
  return values;
}

export class TaskRepository {
  constructor(pool) {
    // Keep a reference to the MySQL pool for all repository queries.
    this.pool = pool;
  }

  async init() {
    // Create the tasks table and supporting indexes if they do not already exist.
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS tasks (
        id VARCHAR(64) PRIMARY KEY,
        client_key VARCHAR(255) NOT NULL,
        type VARCHAR(255) NOT NULL,
        priority TINYINT NOT NULL,
        payload JSON NOT NULL,
        status VARCHAR(32) NOT NULL,
        progress INT NOT NULL DEFAULT 0,
        attempts INT NOT NULL DEFAULT 0,
        max_retries INT NOT NULL DEFAULT 3,
        created_at DATETIME(3) NOT NULL,
        updated_at DATETIME(3) NOT NULL,
        started_at DATETIME(3) NULL,
        completed_at DATETIME(3) NULL,
        last_error TEXT NULL,
        worker_id VARCHAR(64) NULL,
        INDEX idx_tasks_status (status),
        INDEX idx_tasks_priority (priority),
        INDEX idx_tasks_type (type),
        INDEX idx_tasks_client_key (client_key),
        INDEX idx_tasks_created_at (created_at)
      )
    `);
  }

  async recoverUnfinishedTasks() {
    // Put any interrupted running tasks back into the queue on startup.
    await this.pool.query(`
      UPDATE tasks
      SET status = 'queued',
          progress = 0,
          started_at = NULL,
          completed_at = NULL,
          worker_id = NULL,
          updated_at = NOW(3)
      WHERE status = 'running'
    `);
  }

  async createTask(task) {
    // Persist a new task record to MySQL.
    const now = new Date();
    const record = {
      ...task,
      status: task.status || "queued",
      progress: task.progress ?? 0,
      attempts: task.attempts ?? 0,
      maxRetries: task.maxRetries ?? 3,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      startedAt: task.startedAt || null,
      completedAt: task.completedAt || null,
      lastError: task.lastError || null,
      workerId: task.workerId || null
    };

    await this.pool.query(
      `
      INSERT INTO tasks (
        id, client_key, type, priority, payload, status, progress,
        attempts, max_retries, created_at, updated_at, started_at,
        completed_at, last_error, worker_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        record.id,
        record.clientKey,
        record.type,
        record.priority,
        JSON.stringify(record.payload),
        record.status,
        record.progress,
        record.attempts,
        record.maxRetries,
        toDbDate(record.createdAt),
        toDbDate(record.updatedAt),
        toDbDate(record.startedAt),
        toDbDate(record.completedAt),
        record.lastError,
        record.workerId
      ]
    );

    return record;
  }

  async updateTask(taskId, patch) {
    // Read-modify-write a task so partial updates stay consistent.
    const current = await this.getTask(taskId);
    if (!current) return null;

    const next = {
      ...current,
      ...patch,
      clientKey: patch.clientKey ?? current.clientKey,
      type: patch.type ?? current.type,
      priority: patch.priority ?? current.priority,
      payload: patch.payload ?? current.payload,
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

    await this.pool.query(
      `
      UPDATE tasks
      SET client_key = ?, type = ?, priority = ?, payload = ?, status = ?, progress = ?,
          attempts = ?, max_retries = ?, updated_at = ?, started_at = ?, completed_at = ?,
          last_error = ?, worker_id = ?
      WHERE id = ?
      `,
      [
        next.clientKey,
        next.type,
        next.priority,
        JSON.stringify(next.payload),
        next.status,
        next.progress,
        next.attempts,
        next.maxRetries,
        toDbDate(next.updatedAt),
        toDbDate(next.startedAt),
        toDbDate(next.completedAt),
        next.lastError,
        next.workerId,
        taskId
      ]
    );

    return next;
  }

  async getTask(taskId) {
    // Fetch one task by ID from the database.
    const [rows] = await this.pool.query(`SELECT * FROM tasks WHERE id = ? LIMIT 1`, [taskId]);
    return fromRow(rows[0]);
  }

  async getAllTasks() {
    // Load all tasks so the in-memory store can rebuild its queues.
    const [rows] = await this.pool.query(`SELECT * FROM tasks ORDER BY created_at DESC`);
    return rows.map(fromRow);
  }

  async cancelTask(taskId) {
    // Cancel only tasks that are still active.
    const current = await this.getTask(taskId);
    if (!current) return null;
    if (["completed", "dead-lettered", "canceled"].includes(current.status)) return current;
    return this.updateTask(taskId, { status: "canceled" });
  }

  async retryTask(taskId) {
    // Requeue only tasks that have landed in the dead-letter state.
    const current = await this.getTask(taskId);
    if (!current) return null;
    if (current.status !== "dead-lettered") return current;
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
    // Build a filtered, paginated query for the dashboard.
    const where = [];
    const values = [];

    const statuses = buildStatusFilter(filters.status);
    if (statuses.length > 0) {
      where.push(`status IN (${statuses.map(() => "?").join(",")})`);
      values.push(...statuses);
    }

    const priorities = buildPriorityFilter(filters.priority);
    if (priorities.length > 0) {
      where.push(`priority IN (${priorities.map(() => "?").join(",")})`);
      values.push(...priorities);
    }

    const types = buildTypeFilter(filters.type);
    if (types.length > 0) {
      where.push(`type IN (${types.map(() => "?").join(",")})`);
      values.push(...types);
    }

    if (filters.q) {
      where.push(`(id LIKE ? OR client_key LIKE ? OR type LIKE ? OR status LIKE ?)`);
      const search = `%${String(filters.q).trim()}%`;
      values.push(search, search, search, search);
    }

    if (filters.from) {
      where.push(`created_at >= ?`);
      values.push(new Date(filters.from));
    }

    if (filters.to) {
      where.push(`created_at <= ?`);
      values.push(new Date(filters.to));
    }

    const page = Math.max(Number(filters.page || 1), 1);
    const limit = Math.max(Number(filters.limit || 20), 1);
    const offset = (page - 1) * limit;
    const whereClause = where.length ? `WHERE ${where.join(" AND ")}` : "";

    const [[countRow]] = await this.pool.query(
      `SELECT COUNT(*) AS total FROM tasks ${whereClause}`,
      values
    );

    const [rows] = await this.pool.query(
      `SELECT * FROM tasks ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...values, limit, offset]
    );

    const total = Number(countRow?.total || 0);
    return {
      items: rows.map(fromRow),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(Math.ceil(total / limit), 1)
      }
    };
  }

  async summary() {
    // Count tasks per status for the summary cards.
    const [rows] = await this.pool.query(`
      SELECT status, COUNT(*) AS count
      FROM tasks
      GROUP BY status
    `);

    const counts = {
      queued: 0,
      running: 0,
      completed: 0,
      failed: 0,
      "dead-lettered": 0,
      canceled: 0
    };

    for (const row of rows) {
      counts[row.status] = Number(row.count);
    }

    return counts;
  }
}
