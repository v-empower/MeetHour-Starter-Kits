// Starts the HTTP server and remembers the port it listens on: requests the server sends to itself (the webhook test)
// go to http://127.0.0.1:<that port>, never to the request's Host header (user input, and wrong behind Docker's port
// mapping).
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

let port = Number(process.env.PORT) || 3000;

export function setListenPort(p: number): void {
  port = p;
}

export function selfOrigin(): string {
  return `http://127.0.0.1:${port}`;
}

/** Listen on PORT (default 3000) on all addresses (HOST to change it), so phones and emulators reach the kit API too. */
export function listen(handler?: RequestListener, server: Server = createServer(handler)): Promise<Server> {
  const wanted = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  return new Promise((resolve) => {
    server.listen(wanted, host, () => {
      setListenPort((server.address() as AddressInfo).port);
      console.log(`Meet Hour starter kit on http://localhost:${(server.address() as AddressInfo).port}`);
      resolve(server);
    });
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => server.close(() => process.exit(0)).closeAllConnections());
  });
}
