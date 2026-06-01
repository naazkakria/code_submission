# End-to-End Testing Guide

This guide shows how to start the project and verify the main flows end to end.

## 1) Start the system

### Option A: Docker Compose

```bash
docker compose up --build
```

This starts:
- MySQL on `localhost:3306`
- Backend on `http://localhost:3000`
- Logs persisted in `logs/`

### Option B: Local backend + local frontend

Terminal 1:

```bash
npm install
npm start
```

Terminal 2:

```bash
cd frontend
npm install
npm start
```

Open the dashboard at `http://localhost:4200`.

## 2) Verify the backend

### Health check

```bash
curl http://localhost:3000/health
```

Expected:

```json
{ "ok": true }
```

### Seed (sample) data

```bash
curl -X POST http://localhost:3000/tasks/seed \
  -H 'Content-Type: application/json' \
  -d '{"count":50}'
```

Expected:
- HTTP `201`
- 50 tasks inserted
- SSE emits a `tasks.seeded` event

### Submit a task

```bash
curl -X POST http://localhost:3000/tasks \
  -H 'Content-Type: application/json' \
  -H 'x-api-key: demo-key' \
  -d '{"type":"report-generation","priority":5,"payload":{"sample":true}}'
```

Expected:
- HTTP `201`
- Task status starts as `queued` or quickly becomes `running`

### Query tasks

```bash
curl 'http://localhost:3000/tasks?status=queued,running&limit=20'
```

Try filtering by:
- `status`
- `priority`
- `type`
- `q`
- `from`
- `to`

### Summary counts

```bash
curl http://localhost:3000/tasks/summary
```

Expected:
- counts by `queued`, `running`, `completed`, `failed`, `dead-lettered`, `canceled`

## 3) Verify SSE updates

Open a stream in one terminal:

```bash
curl -N http://localhost:3000/tasks/stream
```

Then submit or seed tasks from another terminal.

Expected SSE events:
- `connected`
- `task.created`
- `task.updated`
- `tasks.seeded`

## 4) Verify worker execution

Submit a few tasks with different priorities and client keys.

Check that:
- higher priority tasks are selected first within a client queue
- workers run concurrently up to the configured limit
- progress updates increase over time

## 5) Verify cancel and retry

### Cancel a task

```bash
curl -X POST http://localhost:3000/tasks/<task-id>/cancel
```

Expected:
- queued/running task becomes `canceled`

### Retry a dead-lettered task

```bash
curl -X POST http://localhost:3000/tasks/<task-id>/retry
```

Expected:
- dead-lettered task returns to `queued`
- it can be picked up again by workers

## 6) Verify rate limiting

Use the same API key more than 10 times in a minute:

```bash
for i in {1..11}; do
  curl -o /dev/null -s -w "%{http_code}\n" \
    -X POST http://localhost:3000/tasks \
    -H 'Content-Type: application/json' \
    -H 'x-api-key: burst-key' \
    -d "{\"type\":\"report-generation\",\"priority\":1,\"payload\":{\"i\":$i}}"
done
```

Expected:
- first 10 requests: `201`
- 11th request: `429`

## 7) Verify analytics in the frontend

Open `http://localhost:4200` and check:
- dashboard grouped by status
- live progress bars
- worker utilization card
- submit / cancel / retry actions
- filters and search
- analytics view

## 8) Useful checks during debugging

- Backend logs: `logs/app.log`
- Error logs: `logs/error.log`
- Docker logs: `docker compose logs -f backend`

## Suggested test cases

- submit a valid task
- reject a task with invalid priority
- cancel a queued task
- cancel a running task
- retry a dead-lettered task
- query with filters and pagination
- stream SSE updates while tasks are running
- verify one API key hits the rate limit
- verify long-running tasks emit progress updates
- verify workers recover after a crash and retry tasks
