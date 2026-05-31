import mysql from "mysql2/promise";
import { config } from "../config.js";

async function ensureDatabaseExists() {
  // Use a temporary admin pool so we can create the database if needed.
  const adminPool = mysql.createPool({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    multipleStatements: false
  });

  try {
    await adminPool.query(`CREATE DATABASE IF NOT EXISTS \`${config.db.database}\``);
  } finally {
    await adminPool.end();
  }
}

export async function createDatabasePool() {
  // Make sure the database exists before creating the app pool.
  await ensureDatabaseExists();

  const pool = mysql.createPool({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    connectionLimit: 10,
    multipleStatements: false
  });

  return pool;
}

export async function ensureTaskSchema(pool) {
  // Create the tasks table if the repository needs to bootstrap schema separately.
  await pool.query(`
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
