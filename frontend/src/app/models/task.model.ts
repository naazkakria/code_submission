export type TaskStatus = "queued" | "running" | "completed" | "failed" | "dead-lettered" | "canceled";

export interface TaskRecord {
  id: string;
  clientKey: string;
  type: string;
  priority: number;
  payload: Record<string, unknown>;
  status: TaskStatus;
  progress: number;
  attempts: number;
  maxRetries: number;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  lastError: string | null;
  workerId: string | null;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface TaskListResponse {
  items: TaskRecord[];
  pagination: Pagination;
}

export interface TaskSummary {
  queued: number;
  running: number;
  completed: number;
  failed: number;
  "dead-lettered": number;
  canceled: number;
}

export interface DashboardFilters {
  status: string;
  priority: string;
  type: string;
  q: string;
  from: string;
  to: string;
  page: number;
  limit: number;
}

export interface AppState {
  tasks: TaskRecord[];
  summary: TaskSummary;
  pagination: Pagination;
  connected: boolean;
  loading: boolean;
  error: string | null;
  filters: DashboardFilters;
}
