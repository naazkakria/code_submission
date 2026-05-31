import { CommonModule } from "@angular/common";
import { Component, Input } from "@angular/core";
import type { TaskRecord } from "../models/task.model";

function formatMs(milliseconds: number): string {
  if (!Number.isFinite(milliseconds)) return "—";
  if (milliseconds < 1000) return `${Math.round(milliseconds)} ms`;
  return `${(milliseconds / 1000).toFixed(1)} s`;
}

function formatMinuteLabel(date: Date): string {
  return `${date.getHours().toString().padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

@Component({
  selector: "app-analytics",
  standalone: true,
  imports: [CommonModule],
  template: `
    <section class="panel analytics">
      <div class="hero">
        <div>
          <h2>Analytics</h2>
          <p>Execution time, throughput, failure rate, and queue wait trends.</p>
        </div>
        <div class="hero-pill">Based on {{ tasks.length }} task(s)</div>
      </div>

      <div class="analytics-grid">
        <article class="card">
          <h3>Average execution time by type</h3>
          <ng-container *ngIf="averageExecutionRows.length; else noExecution">
            <div class="metric-row" *ngFor="let row of averageExecutionRows">
              <span>
                <strong>{{ row.type }}</strong>
                <small>{{ row.sampleCount }} completed</small>
              </span>
              <strong>{{ row.value }}</strong>
            </div>
          </ng-container>
          <ng-template #noExecution>
            <div class="empty-state">No completed tasks yet.</div>
          </ng-template>
        </article>

        <article class="card">
          <h3>Failure rate by type</h3>
          <ng-container *ngIf="failureRateRows.length; else noFailures">
            <div class="metric-row" *ngFor="let row of failureRateRows">
              <span>
                <strong>{{ row.type }}</strong>
                <small>{{ row.failureCount }}/{{ row.totalCount }} failed</small>
              </span>
              <strong>{{ row.value }}</strong>
            </div>
          </ng-container>
          <ng-template #noFailures>
            <div class="empty-state">No task history available.</div>
          </ng-template>
        </article>

        <article class="card wide">
          <div class="card-head">
            <h3>Throughput over time</h3>
            <p>Tasks completed per minute</p>
          </div>
          <ng-container *ngIf="throughputSeries.length; else noThroughput">
            <div class="chart-shell">
              <svg class="line-chart" viewBox="0 0 900 280" preserveAspectRatio="none" aria-label="Throughput over time line chart">
                <defs>
                  <linearGradient id="throughputLine" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stop-color="#7c9cff" stop-opacity="0.95" />
                    <stop offset="100%" stop-color="#4ade80" stop-opacity="0.95" />
                  </linearGradient>
                </defs>

                <g class="grid-lines">
                  <line *ngFor="let line of throughputGridLines" [attr.x1]="line" y1="20" [attr.x2]="line" y2="220"></line>
                  <line *ngFor="let line of throughputHorizontalLines" x1="60" [attr.y1]="line" x2="860" [attr.y2]="line"></line>
                </g>

                <g class="axis-labels">
                  <text *ngFor="let tick of throughputAxisTicks" [attr.x]="tick.x" y="250" text-anchor="middle">{{ tick.label }}</text>
                  <text *ngFor="let tick of throughputYAxisTicks" x="45" [attr.y]="tick.y" text-anchor="end">{{ tick.label }}</text>
                </g>

                <polyline
                  class="line"
                  [attr.points]="throughputPolyline"
                ></polyline>

                <circle
                  *ngFor="let point of throughputSeries"
                  class="point"
                  [attr.cx]="point.cx"
                  [attr.cy]="point.cy"
                  r="4"
                ></circle>

                <g *ngFor="let point of throughputSeries">
                  <rect [attr.x]="point.cx - 18" [attr.y]="point.cy - 34" width="36" height="20" rx="10" class="tooltip-chip"></rect>
                  <text [attr.x]="point.cx" [attr.y]="point.cy - 20" text-anchor="middle" class="tooltip-text">{{ point.count }}</text>
                </g>
              </svg>

              <div class="series-legend">
                <span *ngFor="let point of throughputSeries">
                  <strong>{{ point.label }}</strong>
                  <small>{{ point.count }} completed</small>
                </span>
              </div>
            </div>
          </ng-container>
          <ng-template #noThroughput>
            <div class="empty-state">No completed tasks yet to chart throughput.</div>
          </ng-template>
        </article>

        <article class="card wide">
          <div class="card-head">
            <h3>Queue wait time distribution</h3>
            <p>How long tasks waited before starting</p>
          </div>
          <ng-container *ngIf="queueWaitBuckets.length; else noWaits">
            <div class="histogram">
              <div class="bucket" *ngFor="let bucket of queueWaitBuckets">
                <div class="bucket-bar">
                  <div class="fill wait" [style.height.%]="bucket.height"></div>
                  <span class="bucket-count">{{ bucket.count }}</span>
                </div>
                <strong>{{ bucket.label }}</strong>
                <small>{{ bucket.description }}</small>
              </div>
            </div>
          </ng-container>
          <ng-template #noWaits>
            <div class="empty-state">No queue wait data available yet.</div>
          </ng-template>
        </article>
      </div>
    </section>
  `,
  styles: [`
    .analytics {
      display: grid;
      gap: 1rem;
    }

    .hero {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      align-items: center;
    }

    .hero-pill {
      padding: 0.6rem 0.9rem;
      border-radius: 999px;
      background: rgba(124, 156, 255, 0.14);
      color: var(--text);
      border: 1px solid rgba(124, 156, 255, 0.28);
      white-space: nowrap;
    }

    .analytics-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1rem;
    }

    .wide {
      grid-column: 1 / -1;
    }

    .card {
      padding: 1rem 1.1rem;
      border-radius: 18px;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(148, 163, 184, 0.12);
    }

    .card-head {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      align-items: baseline;
    }

    .metric-row {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.85rem 0;
      border-bottom: 1px solid rgba(148, 163, 184, 0.12);
    }

    .metric-row:last-child {
      border-bottom: 0;
      padding-bottom: 0;
    }

    .metric-row span {
      display: grid;
      gap: 0.2rem;
    }

    .metric-row small,
    .card-head p,
    .bucket small {
      color: var(--muted);
    }

    .empty-state {
      margin-top: 0.9rem;
      padding: 1rem;
      border-radius: 14px;
      background: rgba(148, 163, 184, 0.08);
      color: var(--muted);
      text-align: center;
    }

    .chart-shell {
      display: grid;
      gap: 0.85rem;
      margin-top: 0.9rem;
    }

    .line-chart {
      width: 100%;
      min-height: 280px;
      overflow: visible;
    }

    .grid-lines line {
      stroke: rgba(148, 163, 184, 0.14);
      stroke-width: 1;
    }

    .axis-labels text {
      fill: var(--muted);
      font-size: 12px;
    }

    .line {
      fill: none;
      stroke: url(#throughputLine);
      stroke-width: 4;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .point {
      fill: #7c9cff;
      stroke: #fff;
      stroke-width: 2;
    }

    .tooltip-chip {
      fill: rgba(18, 25, 51, 0.92);
      stroke: rgba(124, 156, 255, 0.3);
    }

    .tooltip-text {
      fill: var(--text);
      font-size: 12px;
      font-weight: 600;
    }

    .series-legend {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 0.6rem;
    }

    .series-legend span {
      display: grid;
      gap: 0.15rem;
      padding: 0.7rem 0.85rem;
      border-radius: 14px;
      background: rgba(148, 163, 184, 0.08);
    }

    .histogram {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 0.85rem;
      margin-top: 0.9rem;
      align-items: end;
    }

    .bucket {
      display: grid;
      gap: 0.45rem;
      text-align: center;
    }

    .bucket-bar {
      position: relative;
      min-height: 190px;
      display: flex;
      align-items: end;
      border-radius: 18px;
      background: rgba(148, 163, 184, 0.08);
      overflow: hidden;
      padding: 0.6rem;
    }

    .fill {
      width: 100%;
      min-height: 16px;
      border-radius: 14px;
      background: linear-gradient(180deg, #f59e0b, #d97706);
      box-shadow: 0 8px 24px rgba(217, 119, 6, 0.2);
    }

    .bucket-count {
      position: absolute;
      top: 0.75rem;
      left: 50%;
      transform: translateX(-50%);
      padding: 0.25rem 0.55rem;
      border-radius: 999px;
      background: rgba(18, 25, 51, 0.88);
      border: 1px solid rgba(255, 255, 255, 0.08);
      font-size: 0.8rem;
    }

    @media (max-width: 860px) {
      .analytics-grid {
        grid-template-columns: 1fr;
      }

      .hero {
        align-items: start;
        flex-direction: column;
      }
    }
  `]
})
export class AnalyticsComponent {
  @Input({ required: true }) tasks: TaskRecord[] = [];

  private averageByType(): Array<{ type: string; value: string; sampleCount: number }> {
    const map = new Map<string, number[]>();
    for (const task of this.tasks) {
      if (task.status !== "completed" || !task.startedAt || !task.completedAt) continue;
      const duration = new Date(task.completedAt).getTime() - new Date(task.startedAt).getTime();
      const list = map.get(task.type) ?? [];
      list.push(duration);
      map.set(task.type, list);
    }
    return Array.from(map.entries())
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([type, durations]) => ({
        type,
        sampleCount: durations.length,
        value: formatMs(durations.reduce((sum, item) => sum + item, 0) / durations.length)
      }));
  }

  private failureByType(): Array<{ type: string; value: string; failureCount: number; totalCount: number }> {
    const map = new Map<string, { failures: number; total: number }>();
    for (const task of this.tasks) {
      const entry = map.get(task.type) ?? { failures: 0, total: 0 };
      entry.total += 1;
      if (task.status === "failed" || task.status === "dead-lettered") {
        entry.failures += 1;
      }
      map.set(task.type, entry);
    }
    return Array.from(map.entries())
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([type, stats]) => ({
        type,
        value: stats.total === 0 ? "—" : `${Math.round((stats.failures / stats.total) * 100)}%`,
        failureCount: stats.failures,
        totalCount: stats.total
      }));
  }

  private throughputData(): Array<{ label: string; count: number; cx: number; cy: number }> {
    const buckets = new Map<number, number>();

    for (const task of this.tasks) {
      if (!task.completedAt) continue;
      const completed = new Date(task.completedAt);
      const bucketStart = Math.floor(completed.getTime() / 60_000) * 60_000;
      buckets.set(bucketStart, (buckets.get(bucketStart) ?? 0) + 1);
    }

    const ordered = Array.from(buckets.entries())
      .sort((left, right) => left[0] - right[0])
      .slice(-12);

    if (ordered.length === 0) return [];

    const max = Math.max(...ordered.map(([, count]) => count), 1);
    const width = 800;
    const height = 200;
    const leftPadding = 60;
    const topPadding = 20;
    const rightPadding = 40;
    const usableWidth = width - leftPadding - rightPadding;
    const usableHeight = height - topPadding;

    return ordered.map(([timestamp, count], index) => {
      const x = ordered.length === 1 ? leftPadding + usableWidth / 2 : leftPadding + (index / (ordered.length - 1)) * usableWidth;
      const y = topPadding + usableHeight - (count / max) * usableHeight;
      return {
        label: formatMinuteLabel(new Date(timestamp)),
        count,
        cx: x,
        cy: y
      };
    });
  }

  private queueWaitData(): Array<{ label: string; description: string; count: number; height: number }> {
    const buckets = [
      { label: "< 5s", description: "fast lane", count: 0 },
      { label: "5–15s", description: "short wait", count: 0 },
      { label: "15–30s", description: "medium wait", count: 0 },
      { label: "30s+", description: "long wait", count: 0 }
    ];

    for (const task of this.tasks) {
      if (!task.startedAt) continue;
      const waitSeconds = (new Date(task.startedAt).getTime() - new Date(task.createdAt).getTime()) / 1000;
      if (waitSeconds < 5) buckets[0].count += 1;
      else if (waitSeconds < 15) buckets[1].count += 1;
      else if (waitSeconds < 30) buckets[2].count += 1;
      else buckets[3].count += 1;
    }

    const max = Math.max(...buckets.map((bucket) => bucket.count), 1);
    return buckets.map((bucket) => ({
      ...bucket,
      height: clamp((bucket.count / max) * 100, 8, 100)
    }));
  }

  get averageExecutionRows() {
    return this.averageByType();
  }

  get failureRateRows() {
    return this.failureByType();
  }

  get throughputSeries() {
    return this.throughputData();
  }

  get throughputPolyline(): string {
    return this.throughputSeries.map((point) => `${point.cx},${point.cy}`).join(" ");
  }

  get throughputGridLines(): number[] {
    return [140, 280, 420, 560, 700];
  }

  get throughputHorizontalLines(): number[] {
    return [20, 70, 120, 170, 220];
  }

  get throughputAxisTicks(): Array<{ x: number; label: string }> {
    if (this.throughputSeries.length === 0) return [];
    const first = this.throughputSeries[0];
    const middle = this.throughputSeries[Math.floor(this.throughputSeries.length / 2)];
    const last = this.throughputSeries[this.throughputSeries.length - 1];
    return [
      { x: first.cx, label: first.label },
      { x: middle.cx, label: middle.label },
      { x: last.cx, label: last.label }
    ];
  }

  get throughputYAxisTicks(): Array<{ y: number; label: string }> {
    return [
      { y: 220, label: "0" },
      { y: 170, label: "1" },
      { y: 120, label: "2" },
      { y: 70, label: "3" },
      { y: 20, label: "4+" }
    ];
  }

  get queueWaitBuckets() {
    return this.queueWaitData();
  }
}
