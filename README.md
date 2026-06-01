# NuvertOS Task Engine Backend

This repository contains a backend scaffold for the distributed task execution assignment.

## Quick Start

```bash
docker compose up --build
```

Then open:
- backend: `http://localhost:3000`
- frontend: `http://localhost:4200`

For detailed testing steps, see `docs/end-to-end-testing.md`.
For a component-by-component explanation, see `docs/system-overview.md`.

## What’s included

- Express API for task submission, cancellation, querying, and retrying dead-lettered tasks
- SSE endpoint for live task updates
- In-memory worker pool with configurable concurrency
- Priority-aware, fairness-based scheduling across clients
- Crash recovery and dead-letter handling
- Per-client submission rate limiting
- JSON structured logging

## API overview

- `POST /tasks` — submit a task
- `GET /tasks` — query tasks with filters and pagination
- `GET /tasks/summary` — task counts by status
- `POST /tasks/:id/cancel` — cancel a queued or running task
- `POST /tasks/:id/retry` — retry a dead-lettered task
- `GET /tasks/stream` — SSE stream for live updates
- `POST /tasks/seed` — generate a batch of demo tasks

## Task submission body

```json
{
  "type": "image-processing",
  "priority": 5,
  "payload": { "fileId": "abc123" }
}
```

Send your API key in `x-api-key`.

## Run

```bash
npm install
npm start
```

## Docker

```bash
docker compose up --build
```

Then open:

- backend: `http://localhost:3000`
- health check: `http://localhost:3000/health`
- frontend: `http://localhost:4200`

## Frontend

The frontend is included in Docker Compose and is served at `http://localhost:4200`.

If you want to run it outside Docker:

```bash
cd frontend
npm install
npm start
```

The dashboard talks to the backend at `http://localhost:3000` by default. If you run the backend somewhere else, update `frontend/src/environments/environment.ts`.

## MySQL

Set these env vars before starting:

- `DB_HOST` — MySQL host
- `DB_PORT` — MySQL port
- `DB_USER` — MySQL user
- `DB_PASSWORD` — MySQL password
- `DB_NAME` — database name

The app creates the database if it does not exist and auto-initializes the `tasks` table.

For local testing without Docker Compose, you can point the app at any already running MySQL instance.

## Logs

- JSON logs are written to the terminal and also appended to `logs/app.log`
- Error logs are duplicated to `logs/error.log`
- When using Docker Compose, the `logs/` directory is mounted into the backend container so logs persist on the host

## Notes

- This backend currently stores state in memory. It is a good fit for the assignment setup and can be swapped to MySQL/Redis later.

## Fair Scheduling

Fairness is implemented with **per-client queues + round-robin client selection**:

- every client gets its own waiting queue
- tasks inside a client queue are still ordered by priority, then by age
- when a worker becomes free, the scheduler rotates across clients instead of always taking the global highest-priority task
- this prevents one client from starving others by flooding the system with high-priority work

### Why this approach

- It is simple to reason about and easy to debug
- It preserves priority ordering for each individual client
- It ensures that all active clients get a chance to run tasks

### Trade-off

- A very high-priority task from one client may wait behind one task from another client
- That is intentional: the goal is fairness across clients, not strict global priority ordering

In short: **priority decides order within a client, fairness decides which client gets the next worker slot**.

---

## Scaling Beyond a Single Node

To scale the system horizontally beyond a single node, we would need to decouple the API/routing layer from the execution layer and transition from in-memory coordination to a distributed architecture. Below are the key architectural enhancements required:

### 1. Decoupled Web and Worker Nodes
- **Web Nodes (API Instances):** Stateless API servers running Express behind a Load Balancer (e.g., NGINX, AWS ALB). Their responsibilities would be limited to authenticating requests, validating input, publishing tasks to a message queue, and serving real-time events.
- **Worker Nodes:** Independent pool of worker processes consuming tasks from a shared message broker. Since they do not listen on HTTP ports, they can scale up or down dynamically based on queue depth (e.g., using Kubernetes HPA or AWS Auto Scaling Groups).

### 2. Distributed Message Broker & Queue (e.g., Redis / BullMQ / RabbitMQ)
- Replace the in-memory scheduler and queue maps (`TaskStore`'s `clientQueues` and `clientOrder`) with a central broker.
- **Queue Implementation:** Use **Redis** with **BullMQ** or a custom **Sorted Set** implementation.
- **Distributed Fairness:** Instead of round-robin client queues in application memory, we can maintain per-client queues inside Redis (e.g., `queue:client_{client_key}`). A scheduler daemon or a Redis Lua script can pull from these queues in a round-robin fashion, maintaining both priority sorted sets within each client queue and fair round-robin scheduling across queues.
- **Dead-Letter Handling:** Failed/poison-pill tasks can be pushed to a dedicated Redis queue (`queue:dead_letter_queue`) or DB state after exhaustive retries, decoupling failure handling from active processing queues.

### 3. Distributed SSE Hub with Redis Pub/Sub
- In a multi-node API setup, clients subscribing to SSE (`/tasks/stream`) are spread across different Express servers. When a worker completes a task and updates the DB, only that worker's node or a single Express node might know about it.
- **Solution:** Introduce a **Redis Pub/Sub** bus. Every API node subscribes to a channel (e.g., `task_events`). When any worker completes/progresses a task, it publishes the update to the Redis channel. All Express API nodes receive this event and broadcast it to their locally connected SSE clients.

### 4. Distributed Rate Limiting
- The current rate limiter relies on local in-memory stores. Across multiple nodes, a client could submit up to `10 * N` requests (where `N` is the number of API nodes).
- **Solution:** Migrate to a distributed rate limiter using Redis. Implement a **Sliding Window Log** or **Token Bucket** algorithm in Redis utilizing `Redis commands (e.g., MULTI/EXEC)` or Lua scripts to atomically track client key rates across all servers.

### 5. Database Scaling & Optimization (MySQL)
- As task volumes grow, MySQL can become a bottleneck.
- **Read-Write Splitting:** Route writes to a Primary MySQL database and heavy analytics/list queries (the dashboard statistics and historical lists) to Read Replicas.
- **Partitioning & Sharding:** Partition the `tasks` table by time (e.g., monthly) or shard it by `client_key` if scaling limits are reached.
- **Archival Policies:** Periodically archive older `completed`, `canceled`, or `dead-lettered` tasks into cold storage (e.g., S3 or a data warehouse) to keep the operational database lean.

---

## Production-Ready Improvements

If this were production-ready code, the following changes would be made to ensure high availability, resilience, security, and observability:

### 1. Robust Distributed State & Transaction Management
- **ACID Transactions:** Use explicit MySQL transactions (`SELECT ... FOR UPDATE` or optimistic locking using a `version` column) when workers transition task status from `queued` -> `running` to prevent race conditions (double execution) in a multi-worker environment.
- **Worker Heartbeats (Liveness Monitoring):** Currently, the system assumes worker thread exits or restarts handle recovery. In a distributed environment, if a worker node crashes abruptly or suffers from network partitioning, its tasks will hang in `running`.
  - *Improvement:* Workers should register a heartbeat in Redis/MySQL every few seconds. A background "reaper" process scans for tasks in `running` status with stale heartbeats, marking them for retry or dead-lettering.

### 2. Task Sandboxing & Execution Isolation
- Running code tasks in the same process or even VM poses significant security and resource leakage risks (e.g., infinite loops, heavy disk writes, memory leaks, malicious payloads).
- **Isolation:** Instead of Node.js worker threads inside the main server process, execute tasks within isolated ephemeral environments like **Docker containers** (via ECS/Kubernetes), **Serverless Functions** (e.g., AWS Lambda), or **Secure Sandboxes** (e.g., gVisor, Firecracker VMs) with strict CPU, memory, and timeout limits.

### 3. Bidirectional & Scalable Real-time Communication
- While SSE is simple and lightweight, it requires persistent HTTP connections that can exhaust socket pools.
- **WebSockets / Managed Real-time Hubs:** Use **Socket.io** or a managed service like **AWS AppSync** / **Pusher** to offload the overhead of maintaining thousands of open HTTP connections from the Express API servers.

### 4. Enterprise-Grade Security
- **API Key Management:** Replace raw `x-api-key` header checks with a secure key management system. Keys should be cryptographically hashed (e.g., bcrypt or SHA-256) in the database and support features like key rotation, expiration, and granular scoping.
- **Payload Validation & Sanitization:** Use validation libraries (e.g., `Joi` or `Zod`) to enforce strict schemas for payload JSON, protecting the execution environment from malicious injections.

### 5. Database Migrations
- Avoid raw `CREATE TABLE IF NOT EXISTS` queries in startup code.
- **Database Migrations:** Utilize professional database migration frameworks (e.g., **Knex.js**, **Sequelize Migrations**, or **Prisma**) to track schema changes, manage seeds, and ensure consistent staging/production state.

### 6. Comprehensive Observability & Monitoring
- **Centralized Logging:** Ship structured JSON logs to a centralized logging system (e.g., **Elasticsearch/Kibana (ELK)**, **Datadog**, or **Grafana Loki**).
- **APM & Tracing:** Integrate **OpenTelemetry** or **Datadog APM** to trace task lifecycles from the initial client request to final worker completion across service boundaries.
- **System Metrics:** Expose a `/metrics` Prometheus endpoint to track critical KPIs such as queue depth, average execution time, worker utilization, rate-limiting triggers, and failure/retry rates.

