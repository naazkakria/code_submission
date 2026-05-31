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
- Fairness is implemented as client round-robin scheduling with priority ordering inside each client queue, so one client cannot monopolize the workers.
