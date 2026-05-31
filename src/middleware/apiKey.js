export function apiKeyMiddleware(request, response, next) {
  const apiKey = request.header("x-api-key") || request.query.apiKey;
  if (!apiKey) {
    return response.status(401).json({ error: "Missing API key. Send x-api-key header." });
  }
  request.apiKey = String(apiKey);
  next();
}
