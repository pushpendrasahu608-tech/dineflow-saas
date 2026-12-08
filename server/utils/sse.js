// Server-Sent Events (SSE) hub for real-time KOT orders, wallet updates, and admin notifications

const clients = new Set();

export function addSseClient(res, channel = 'all') {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const client = { res, channel };
  clients.add(client);

  res.write(`event: connected\ndata: ${JSON.stringify({ channel, ts: Date.now() })}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(keepAlive);
      clients.delete(client);
    }
  }, 25000);

  res.on('close', () => {
    clearInterval(keepAlive);
    clients.delete(client);
  });
}

export function broadcastEvent(channel, eventName, payload) {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    if (client.channel === 'all' || client.channel === channel || channel === 'all') {
      try {
        client.res.write(frame);
      } catch {
        clients.delete(client);
      }
    }
  }
}
