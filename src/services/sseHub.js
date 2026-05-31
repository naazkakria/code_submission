export class SseHub {
  constructor() {
    // Keep track of all connected SSE clients.
    this.clients = new Set();
  }

  addClient(response) {
    // Register a new client and remove it automatically when the connection closes.
    this.clients.add(response);
    response.on("close", () => {
      this.clients.delete(response);
    });
  }

  broadcast(event, data) {
    // Send one SSE event to every connected client.
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const response of this.clients) {
      response.write(payload);
    }
  }

  heartbeat() {
    // Keep idle SSE connections alive with a lightweight heartbeat.
    for (const response of this.clients) {
      response.write(": heartbeat\n\n");
    }
  }
}
