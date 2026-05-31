import { HttpClient, HttpHeaders, HttpParams } from "@angular/common/http";
import { Injectable } from "@angular/core";
import { BehaviorSubject, firstValueFrom } from "rxjs";
import { environment } from "../../environments/environment";
import type { AppState, DashboardFilters, TaskListResponse, TaskRecord, TaskSummary } from "../models/task.model";

const statusOrder = ["running", "queued", "completed", "failed", "dead-lettered", "canceled"] as const;

function initialSummary(): TaskSummary {
  return {
    queued: 0,
    running: 0,
    completed: 0,
    failed: 0,
    "dead-lettered": 0,
    canceled: 0
  };
}

function defaultFilters(): DashboardFilters {
  return {
    status: "",
    priority: "",
    type: "",
    q: "",
    from: "",
    to: "",
    page: 1,
    limit: 200
  };
}

@Injectable({ providedIn: "root" })
export class TaskApiService {
  private readonly stateSubject = new BehaviorSubject<AppState>({
    tasks: [],
    summary: initialSummary(),
    pagination: { page: 1, limit: 200, total: 0, totalPages: 1 },
    connected: false,
    loading: false,
    error: null,
    filters: defaultFilters()
  });

  readonly state$ = this.stateSubject.asObservable();
  private stream: EventSource | null = null;

  constructor(private readonly http: HttpClient) {}

  get snapshot(): AppState {
    return this.stateSubject.value;
  }

  setFilters(partial: Partial<DashboardFilters>): void {
    this.stateSubject.next({
      ...this.snapshot,
      filters: { ...this.snapshot.filters, ...partial }
    });
  }

  async connectStream(): Promise<void> {
    if (this.stream) return;
    const nextStream = new EventSource(`${environment.apiUrl}/tasks/stream`);
    this.stream = nextStream;

    nextStream.onopen = () => {
      this.stateSubject.next({ ...this.snapshot, connected: true });
    };

    nextStream.onerror = () => {
      this.stateSubject.next({ ...this.snapshot, connected: false });
    };

    nextStream.addEventListener("task.created", () => void this.refresh());
    nextStream.addEventListener("task.updated", () => void this.refresh());
    nextStream.addEventListener("tasks.seeded", () => void this.refresh());
  }

  async refresh(): Promise<void> {
    await this.loadDashboardTasks();
  }

  async loadDashboardTasks(): Promise<void> {
    const state = this.snapshot;
    this.stateSubject.next({ ...state, loading: true, error: null });

    try {
      const [taskList, summary] = await Promise.all([
        firstValueFrom(this.http.get<TaskListResponse>(`${environment.apiUrl}/tasks`, {
          params: new HttpParams()
            .set("page", "1")
            .set("limit", "200")
        })),
        firstValueFrom(this.http.get<TaskSummary>(`${environment.apiUrl}/tasks/summary`))
      ]);

      this.stateSubject.next({
        ...this.snapshot,
        tasks: taskList.items,
        summary,
        pagination: taskList.pagination,
        loading: false,
        error: null
      });
    } catch (error) {
      this.stateSubject.next({
        ...this.snapshot,
        loading: false,
        error: error instanceof Error ? error.message : "Failed to load tasks"
      });
    }
  }

  async loadFilteredTasks(filters: DashboardFilters): Promise<TaskListResponse> {
    const params = new HttpParams()
      .set("page", String(filters.page))
      .set("limit", String(filters.limit))
      .set("status", filters.status)
      .set("priority", filters.priority)
      .set("type", filters.type)
      .set("q", filters.q)
      .set("from", filters.from)
      .set("to", filters.to);

    return firstValueFrom(this.http.get<TaskListResponse>(`${environment.apiUrl}/tasks`, { params }));
  }

  async submitTask(payload: { apiKey: string; type: string; priority: number; payload: unknown }): Promise<void> {
    const headers = new HttpHeaders({ "x-api-key": payload.apiKey });
    await firstValueFrom(
      this.http.post(`${environment.apiUrl}/tasks`, {
        type: payload.type,
        priority: payload.priority,
        payload: payload.payload
      }, { headers })
    );
    await this.loadDashboardTasks();
  }

  async cancelTask(taskId: string): Promise<void> {
    await firstValueFrom(this.http.post(`${environment.apiUrl}/tasks/${taskId}/cancel`, {}));
    await this.loadDashboardTasks();
  }

  async retryTask(taskId: string): Promise<void> {
    await firstValueFrom(this.http.post(`${environment.apiUrl}/tasks/${taskId}/retry`, {}));
    await this.loadDashboardTasks();
  }

  async seedTasks(count: number): Promise<void> {
    await firstValueFrom(this.http.post(`${environment.apiUrl}/tasks/seed`, { count }));
    await this.loadDashboardTasks();
  }

  async applyCurrentFilters(): Promise<void> {
    await this.refresh();
  }

  statusBuckets(tasks: TaskRecord[]): Record<string, TaskRecord[]> {
    return statusOrder.reduce<Record<string, TaskRecord[]>>((accumulator, status) => {
      accumulator[status] = tasks.filter((task) => task.status === status);
      return accumulator;
    }, { running: [], queued: [], completed: [], failed: [], "dead-lettered": [], canceled: [] });
  }
}
