# System Overview

This project is a distributed task execution demo with a Node.js backend, MySQL persistence, worker threads, SSE updates, and an Angular dashboard.

## What the system does

- accepts long-running task submissions
- queues tasks by priority
- schedules work fairly across API keys
- executes tasks with a configurable worker pool
- streams live updates to the frontend
- persists task state in MySQL
- shows a real-time dashboard and analytics UI

## Main components

### Backend API

Location: `src/routes/tasks.js`

Responsibilities:
- create tasks
- query tasks with filters and pagination
- cancel tasks
- retry dead-lettered tasks
- expose an SSE stream
- seed demo data

### Task store

Location: `src/store/taskStore.js`

Responsibilities:
- keeps the in-memory scheduling queues
- mirrors task state in MySQL through the repository
- restores queued tasks on startup
- preserves the fair round-robin order across clients

### Task repository

Location: `src/repositories/taskRepository.js`

Responsibilities:
- create and update task rows in MySQL
- read tasks for queries and summaries
- filter by status, priority, type, search text, and date range
- recover tasks that were running during a restart

### Worker engine

Locations:
- `src/services/taskEngine.js`
- `src/services/workerPool.js`
- `src/worker/taskWorker.js`

Responsibilities:
- dispatch queued tasks into available workers
- keep concurrency bounded
- simulate work for 5–30 seconds
- emit progress updates
- retry crashed tasks up to the retry limit
- move permanently failed tasks to the dead-letter state

### SSE hub

Location: `src/services/sseHub.js`

Responsibilities:
- keeps client connections open
- pushes task lifecycle events to the browser
- sends heartbeat messages

### Rate limiting

Location: `src/middleware/rateLimit.js`

Responsibilities:
- limits each API key to 10 task submissions per minute

### Structured logging

Location: `src/logger.js`

Responsibilities:
- emits JSON logs to the terminal
- appends logs to `logs/app.log`
- writes error entries to `logs/error.log`

### Frontend dashboard

Location: `frontend/src/app/`

Responsibilities:
- shows live task groups by status
- displays running-task progress bars
- shows worker utilization
- supports task submission, cancel, retry, filters, and search
- shows analytics for execution time, throughput, failures, and queue wait time

## Request flow

```mermaid
flowchart LR
  Client["Frontend / API client"] --> API["Express API"]
  API --> Repo["MySQL repository"]
  API --> Store["In-memory task store"]
  Store --> Engine["Worker engine"]
  Engine --> Worker["Worker threads"]
  Worker --> Store
  Store --> SSE["SSE hub"]
  SSE --> Client
```

## Scheduling and fairness

The scheduler uses:
- priority ordering inside each client queue
- round-robin client selection across the queue heads

That means:
- high-priority tasks win inside the same client
- one client cannot monopolize all workers
- already-running tasks are not killed when a new higher-priority task arrives

## Persistence model

MySQL stores the task records and their lifecycle state.

The live queue remains in memory because:
- it keeps dispatch logic simple
- it is enough for the assignment scope
- the durable task state still survives restarts

## Configuration

Important env vars:
- `PORT`
- `HOST`
- `DB_HOST`
- `DB_PORT`
- `DB_USER`
- `DB_PASSWORD`
- `DB_NAME`
- `WORKER_CONCURRENCY`
- `MAX_RETRIES`
- `RATE_LIMIT_PER_MINUTE`
- `LOG_DIR`

## How to start

### Docker

```bash
docker compose up --build
```

### Local backend + frontend

Backend:

```bash
npm install
npm start
```

Frontend:

```bash
cd frontend
npm install
npm start
```

Open:
- backend: `http://localhost:3000`
- frontend: `http://localhost:4200`

