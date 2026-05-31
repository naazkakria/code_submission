import { CommonModule } from "@angular/common";
import { Component, OnInit, inject } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { AnalyticsComponent } from "./components/analytics.component";
import { TaskApiService } from "./services/task-api.service";
import type { DashboardFilters, TaskRecord } from "./models/task.model";

type TabName = "dashboard" | "analytics";

@Component({
  selector: "app-root",
  standalone: true,
  imports: [CommonModule, FormsModule, AnalyticsComponent],
  template: `
    <div class="shell">
      <header class="topbar panel">
        <div>
          <h1>NuvertOS Task Dashboard</h1>
          <p>Real-time task orchestration with SSE updates, worker visibility, and analytics.</p>
        </div>

        <div class="topbar-actions">
          <span class="status-pill" [class.ok]="state.connected">SSE: {{ state.connected ? 'connected' : 'disconnected' }}</span>
          <button type="button" class="ghost" (click)="refresh()">Refresh</button>
          <button type="button" class="ghost" (click)="seed()">Seed 50</button>
        </div>
      </header>

      <nav class="tabs panel">
        <button type="button" [class.active]="activeTab === 'dashboard'" (click)="activeTab = 'dashboard'">Dashboard</button>
        <button type="button" [class.active]="activeTab === 'analytics'" (click)="activeTab = 'analytics'">Analytics</button>
      </nav>

      <main *ngIf="activeTab === 'dashboard'; else analyticsTab" class="layout">
        <section class="panel summary-grid">
          <article class="summary-card" *ngFor="let item of summaryCards">
            <span>{{ item.label }}</span>
            <strong>{{ item.value }}</strong>
          </article>
          <article class="summary-card wide">
            <span>Worker utilization</span>
            <strong>{{ busyWorkers }}/{{ workerCount }} busy</strong>
            <small>{{ idleWorkers }} idle</small>
            <div class="progress">
              <div class="progress-fill" [style.width.%]="workerPercent"></div>
            </div>
          </article>
        </section>

        <section class="panel form-panel">
          <div class="section-header">
            <h2>Submit task</h2>
            <p>Push new work into the queue using an API key.</p>
          </div>
          <div class="grid-form">
            <label>
              <span>API key</span>
              <input [(ngModel)]="form.apiKey" placeholder="demo-key" />
            </label>
            <label>
              <span>Type</span>
              <input [(ngModel)]="form.type" placeholder="report-generation" />
            </label>
            <label>
              <span>Priority</span>
              <select [(ngModel)]="form.priority">
                <option [ngValue]="1">1</option>
                <option [ngValue]="2">2</option>
                <option [ngValue]="3">3</option>
                <option [ngValue]="4">4</option>
                <option [ngValue]="5">5</option>
              </select>
            </label>
            <label class="wide">
              <span>Payload JSON</span>
              <textarea [(ngModel)]="form.payloadJson" rows="5"></textarea>
            </label>
          </div>
          <div class="actions">
            <button type="button" (click)="submitTask()">Submit</button>
          </div>
        </section>

        <section class="panel filters-panel">
          <div class="section-header">
            <h2>Filters & search</h2>
            <p>Filter backend results and search task metadata.</p>
          </div>
          <div class="grid-form">
            <label>
              <span>Status</span>
              <select [(ngModel)]="draftFilters.status">
                <option value="">All</option>
                <option value="running">running</option>
                <option value="queued">queued</option>
                <option value="completed">completed</option>
                <option value="failed">failed</option>
                <option value="dead-lettered">dead-lettered</option>
                <option value="canceled">canceled</option>
              </select>
            </label>
            <label>
              <span>Type</span>
              <input [(ngModel)]="draftFilters.type" placeholder="report-generation" />
            </label>
            <label>
              <span>Priority</span>
              <input [(ngModel)]="draftFilters.priority" placeholder="5" />
            </label>
            <label>
              <span>Search</span>
              <input [(ngModel)]="draftFilters.q" placeholder="task id, type, client key" />
            </label>
            <label>
              <span>From</span>
              <input [(ngModel)]="draftFilters.from" type="datetime-local" />
            </label>
            <label>
              <span>To</span>
              <input [(ngModel)]="draftFilters.to" type="datetime-local" />
            </label>
          </div>
          <div class="actions">
            <button type="button" (click)="applyFilters()">Apply filters</button>
            <button type="button" class="ghost" (click)="clearFilters()">Clear</button>
          </div>
          <div class="applied-filters" *ngIf="hasAppliedFilters">
            <span class="applied-filters__label">Last applied</span>
            <span class="applied-filters__chip" *ngIf="appliedFilters.status">status: {{ appliedFilters.status }}</span>
            <span class="applied-filters__chip" *ngIf="appliedFilters.type">type: {{ appliedFilters.type }}</span>
            <span class="applied-filters__chip" *ngIf="appliedFilters.priority">priority: {{ appliedFilters.priority }}</span>
            <span class="applied-filters__chip" *ngIf="appliedFilters.q">search: {{ appliedFilters.q }}</span>
            <span class="applied-filters__chip" *ngIf="appliedFilters.from">from: {{ appliedFilters.from }}</span>
            <span class="applied-filters__chip" *ngIf="appliedFilters.to">to: {{ appliedFilters.to }}</span>
          </div>
        </section>

        <section class="panel filtered-panel" *ngIf="hasAppliedFilters">
          <div class="section-header">
            <h2>Filtered results</h2>
            <p>Matching tasks shown separately from the full status board.</p>
          </div>

          <div class="pagination-bar" *ngIf="filteredTasks.length || filteredPagination.total > 0">
            <div class="pagination-meta">
              <strong>Page {{ filteredPagination.page }} of {{ filteredPagination.totalPages }}</strong>
              <small>{{ filteredPagination.total }} matching task(s)</small>
            </div>
            <div class="pagination-controls">
              <button type="button" class="ghost" [disabled]="!canGoToPreviousFilteredPage" (click)="previousFilteredPage()">Previous</button>
              <button type="button" class="ghost" [disabled]="!canGoToNextFilteredPage" (click)="nextFilteredPage()">Next</button>
            </div>
          </div>

          <div class="task-columns filtered-columns">
            <article class="panel task-column compact" *ngFor="let bucket of filteredStatusBuckets">
              <div class="section-header">
                <h2>{{ bucket.label }}</h2>
                <p>{{ bucket.tasks.length }} task(s)</p>
              </div>

              <div class="task-card compact-card" *ngFor="let task of bucket.tasks">
                <div class="task-card__head">
                  <strong>{{ task.type }}</strong>
                  <span class="status-pill" [class.ok]="task.status === 'completed'" [class.warn]="task.status === 'running'" [class.bad]="task.status === 'failed' || task.status === 'dead-lettered'">
                    {{ task.status }}
                  </span>
                </div>

                <p class="meta">#{{ task.id }} · {{ task.clientKey }} · priority {{ task.priority }}</p>

                <div class="task-actions">
                  <button class="ghost" *ngIf="task.status === 'running' || task.status === 'queued'" (click)="cancel(task.id)">Cancel</button>
                  <button class="ghost" *ngIf="task.status === 'dead-lettered'" (click)="retry(task.id)">Retry</button>
                </div>
              </div>
            </article>
          </div>
        </section>

        <section class="task-columns">
          <article class="panel task-column" *ngFor="let bucket of statusBuckets">
            <div class="section-header">
              <h2>{{ bucket.label }}</h2>
              <p>{{ bucket.tasks.length }} task(s)</p>
            </div>

            <div class="task-card" *ngFor="let task of bucket.tasks">
              <div class="task-card__head">
                <strong>{{ task.type }}</strong>
                <span class="status-pill" [class.ok]="task.status === 'completed'" [class.warn]="task.status === 'running'" [class.bad]="task.status === 'failed' || task.status === 'dead-lettered'">
                  {{ task.status }}
                </span>
              </div>

              <p class="meta">#{{ task.id }} · {{ task.clientKey }} · priority {{ task.priority }}</p>

              <div class="progress task-progress" *ngIf="task.status === 'running' || task.status === 'queued'">
                <div class="progress-fill" [style.width.%]="task.progress"></div>
              </div>
              <small *ngIf="task.status === 'running'">Progress: {{ task.progress }}%</small>

              <div class="task-actions">
                <button class="ghost" *ngIf="task.status === 'running' || task.status === 'queued'" (click)="cancel(task.id)">Cancel</button>
                <button class="ghost" *ngIf="task.status === 'dead-lettered'" (click)="retry(task.id)">Retry</button>
              </div>
            </div>
          </article>
        </section>
      </main>

      <ng-template #analyticsTab>
        <app-analytics [tasks]="state.tasks"></app-analytics>
      </ng-template>

      <footer class="panel footer" *ngIf="state.error">
        <strong>Error:</strong> {{ state.error }}
      </footer>
    </div>
  `,
  styles: [`
    .shell {
      max-width: 1440px;
      margin: 0 auto;
      padding: 1rem;
    }

    .panel {
      background: rgba(18, 25, 51, 0.92);
      border: 1px solid var(--border);
      border-radius: 20px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.22);
      padding: 1rem 1.25rem;
      backdrop-filter: blur(12px);
    }

    .topbar {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      align-items: start;
      margin-bottom: 1rem;
    }

    h1, h2, h3, p {
      margin: 0;
    }

    p {
      color: var(--muted);
    }

    .topbar-actions, .actions, .task-actions {
      display: flex;
      gap: 0.75rem;
      flex-wrap: wrap;
      align-items: center;
    }

    .tabs {
      display: inline-flex;
      gap: 0.5rem;
      margin-bottom: 1rem;
    }

    .tabs button, button {
      border: 0;
      border-radius: 999px;
      padding: 0.75rem 1rem;
      background: var(--accent);
      color: white;
      cursor: pointer;
      transition: transform 0.15s ease;
    }

    .tabs button.active {
      background: white;
      color: #0b1020;
    }

    .ghost {
      background: transparent;
      border: 1px solid var(--border);
      color: var(--text);
    }

    .layout {
      display: grid;
      gap: 1rem;
    }

    .summary-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 1rem;
    }

    .summary-card {
      padding: 1rem;
      border-radius: 16px;
      background: var(--panel-2);
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }

    .summary-card strong {
      font-size: 1.6rem;
    }

    .summary-card.wide {
      grid-column: span 2;
    }

    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      padding: 0.35rem 0.75rem;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.16);
      color: var(--text);
      font-size: 0.85rem;
    }

    .status-pill.ok { background: rgba(74, 222, 128, 0.18); }
    .status-pill.warn { background: rgba(245, 158, 11, 0.18); }
    .status-pill.bad { background: rgba(251, 113, 133, 0.18); }

    .progress {
      width: 100%;
      height: 12px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.12);
      overflow: hidden;
      margin-top: 0.35rem;
    }

    .progress-fill {
      height: 100%;
      background: linear-gradient(90deg, #4ade80, #7c9cff);
    }

    .grid-form {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.85rem;
    }

    label {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }

    input, select, textarea {
      width: 100%;
      border: 1px solid var(--border);
      border-radius: 14px;
      background: rgba(255, 255, 255, 0.03);
      color: var(--text);
      padding: 0.8rem 0.9rem;
    }

    textarea {
      resize: vertical;
    }

    .wide {
      grid-column: 1 / -1;
    }

    .task-columns {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 1rem;
      align-items: start;
    }

    .filtered-columns {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }

    .task-column {
      min-height: 240px;
    }

    .compact {
      min-height: 180px;
    }

    .task-card {
      margin-top: 0.85rem;
      padding: 0.9rem;
      border-radius: 16px;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(148, 163, 184, 0.14);
      display: grid;
      gap: 0.65rem;
    }

    .compact-card {
      padding: 0.75rem;
    }

    .task-card__head {
      display: flex;
      justify-content: space-between;
      gap: 0.75rem;
      align-items: start;
    }

    .meta {
      font-size: 0.88rem;
      color: var(--muted);
      word-break: break-all;
    }

    .task-progress {
      height: 10px;
      margin-top: 0;
    }

    .footer {
      margin-top: 1rem;
      color: var(--danger);
    }

    .section-header {
      margin-bottom: 1rem;
      display: grid;
      gap: 0.25rem;
    }

    .filtered-panel {
      display: grid;
      gap: 1rem;
    }

    .pagination-bar {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      align-items: center;
      padding: 0.9rem 1rem;
      border-radius: 16px;
      background: rgba(148, 163, 184, 0.08);
      border: 1px solid rgba(148, 163, 184, 0.12);
      flex-wrap: wrap;
    }

    .pagination-meta {
      display: grid;
      gap: 0.2rem;
    }

    .pagination-controls {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
    }

    .applied-filters {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
      align-items: center;
      margin-top: 1rem;
      padding-top: 1rem;
      border-top: 1px solid rgba(148, 163, 184, 0.14);
    }

    .applied-filters__label {
      color: var(--muted);
      font-size: 0.9rem;
    }

    .applied-filters__chip {
      padding: 0.35rem 0.7rem;
      border-radius: 999px;
      background: rgba(124, 156, 255, 0.12);
      border: 1px solid rgba(124, 156, 255, 0.18);
      font-size: 0.85rem;
    }

    @media (max-width: 1200px) {
      .task-columns, .summary-grid, .filtered-columns {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 760px) {
      .topbar, .grid-form, .task-columns, .summary-grid, .filtered-columns {
        grid-template-columns: 1fr;
        display: grid;
      }

      .summary-card.wide, .wide {
        grid-column: auto;
      }
    }
  `]
})
export class AppComponent implements OnInit {
  private readonly api = inject(TaskApiService);
  private readonly filteredPageSize = 8;

  activeTab: TabName = "dashboard";
  workerCount = 3;
  draftFilters: DashboardFilters = {
    status: "",
    priority: "",
    type: "",
    q: "",
    from: "",
    to: "",
    page: 1,
    limit: 200
  };
  appliedFilters: DashboardFilters = {
    status: "",
    priority: "",
    type: "",
    q: "",
    from: "",
    to: "",
    page: 1,
    limit: this.filteredPageSize
  };
  filteredTasks: TaskRecord[] = [];
  filteredPagination = {
    page: 1,
    limit: this.filteredPageSize,
    total: 0,
    totalPages: 1
  };
  private syncingFilteredResults = false;
  form = {
    apiKey: "demo-key",
    type: "report-generation",
    priority: 3,
    payloadJson: "{\n  \"example\": true\n}"
  };

  state = this.api.snapshot;

  constructor() {
    this.draftFilters = { ...this.api.snapshot.filters };
    this.api.state$.subscribe((state) => {
      this.state = state;
      void this.syncFilteredResults();
    });
  }

  async ngOnInit(): Promise<void> {
    await this.api.connectStream();
    await this.api.loadDashboardTasks();
  }

  get busyWorkers(): number {
    return this.state.summary.running;
  }

  get idleWorkers(): number {
    return Math.max(this.workerCount - this.busyWorkers, 0);
  }

  get workerPercent(): number {
    return this.workerCount === 0 ? 0 : (this.busyWorkers / this.workerCount) * 100;
  }

  get summaryCards() {
    return [
      { label: "Running", value: this.state.summary.running },
      { label: "Queued", value: this.state.summary.queued },
      { label: "Completed", value: this.state.summary.completed },
      { label: "Dead-lettered", value: this.state.summary["dead-lettered"] }
    ];
  }

  get statusBuckets() {
    const buckets = this.api.statusBuckets(this.state.tasks);
    return [
      { label: "Running", tasks: buckets["running"] },
      { label: "Queued", tasks: buckets["queued"] },
      { label: "Completed", tasks: buckets["completed"] },
      { label: "Failed", tasks: buckets["failed"] },
      { label: "Dead-lettered", tasks: buckets["dead-lettered"] }
    ];
  }

  get hasAppliedFilters(): boolean {
    const { appliedFilters } = this;
    return Boolean(appliedFilters.status || appliedFilters.priority || appliedFilters.type || appliedFilters.q || appliedFilters.from || appliedFilters.to);
  }

  get canGoToPreviousFilteredPage(): boolean {
    return this.filteredPagination.page > 1;
  }

  get canGoToNextFilteredPage(): boolean {
    return this.filteredPagination.page < this.filteredPagination.totalPages;
  }

  get filteredStatusBuckets() {
    const buckets = this.api.statusBuckets(this.filteredTasks);
    return [
      { label: "Running", tasks: buckets["running"] },
      { label: "Queued", tasks: buckets["queued"] },
      { label: "Completed", tasks: buckets["completed"] },
      { label: "Failed", tasks: buckets["failed"] },
      { label: "Dead-lettered", tasks: buckets["dead-lettered"] }
    ];
  }

  async refresh(): Promise<void> {
    await this.api.loadDashboardTasks();
  }

  async seed(): Promise<void> {
    await this.api.seedTasks(50);
  }

  async submitTask(): Promise<void> {
    const payload = JSON.parse(this.form.payloadJson) as Record<string, unknown>;
    await this.api.submitTask({
      apiKey: this.form.apiKey,
      type: this.form.type,
      priority: Number(this.form.priority),
      payload
    });
  }

  async cancel(taskId: string): Promise<void> {
    await this.api.cancelTask(taskId);
  }

  async retry(taskId: string): Promise<void> {
    await this.api.retryTask(taskId);
  }

  async applyFilters(): Promise<void> {
    this.appliedFilters = { ...this.draftFilters, page: 1, limit: this.filteredPageSize };
    await this.syncFilteredResults();
  }

  clearFilters(): void {
    const defaults: DashboardFilters = {
      status: "",
      priority: "",
      type: "",
      q: "",
      from: "",
      to: "",
      page: 1,
      limit: this.filteredPageSize
    };
    this.draftFilters = { ...defaults };
    this.appliedFilters = { ...defaults };
    this.filteredTasks = [];
    this.filteredPagination = {
      page: 1,
      limit: this.filteredPageSize,
      total: 0,
      totalPages: 1
    };
  }

  async previousFilteredPage(): Promise<void> {
    if (!this.canGoToPreviousFilteredPage) return;
    this.appliedFilters = { ...this.appliedFilters, page: this.filteredPagination.page - 1 };
    await this.syncFilteredResults();
  }

  async nextFilteredPage(): Promise<void> {
    if (!this.canGoToNextFilteredPage) return;
    this.appliedFilters = { ...this.appliedFilters, page: this.filteredPagination.page + 1 };
    await this.syncFilteredResults();
  }

  private async syncFilteredResults(): Promise<void> {
    if (!this.hasAppliedFilters || this.syncingFilteredResults) {
      return;
    }

    this.syncingFilteredResults = true;
    try {
      const result = await this.api.loadFilteredTasks(this.appliedFilters);
      this.filteredTasks = result.items;
      this.filteredPagination = result.pagination;
    } finally {
      this.syncingFilteredResults = false;
    }
  }
}
