export class RateLimiter {
  constructor(limitPerMinute) {
    // Store the per-client request limit for the rolling 60-second window.
    this.limitPerMinute = limitPerMinute;
    this.requests = new Map();
  }

  allow(clientKey) {
    // Check whether this client is still within its allowed request budget.
    const now = Date.now();
    const windowStart = now - 60_000;
    const entries = this.requests.get(clientKey) || [];
    const freshEntries = entries.filter((timestamp) => timestamp >= windowStart);
    if (freshEntries.length >= this.limitPerMinute) {
      this.requests.set(clientKey, freshEntries);
      return false;
    }
    freshEntries.push(now);
    this.requests.set(clientKey, freshEntries);
    return true;
  }
}
