import { RateLimiter } from "../services/rateLimiter.js";
import { config } from "../config.js";

const limiter = new RateLimiter(config.rateLimitPerMinute);

export function rateLimitMiddleware(request, response, next) {
  if (!limiter.allow(request.apiKey)) {
    return response.status(429).json({ error: "Rate limit exceeded. Max 10 tasks per minute per API key." });
  }
  next();
}
