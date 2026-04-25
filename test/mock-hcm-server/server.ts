import * as http from 'http';

type Scenario = 'accept' | 'reject' | 'timeout' | 'unavailable';

let currentScenario: Scenario = 'accept';
let currentBalance: number = 10;

export function setScenario(s: Scenario): void {
  currentScenario = s;
}

export function setBalance(b: number): void {
  currentBalance = b;
}

function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
  const { method, url } = req;

  if (method === 'GET' && url && url.startsWith('/hcm/balance')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ balance: currentBalance }));
    return;
  }

  if (method === 'POST' && url === '/hcm/timeoff') {
    switch (currentScenario) {
      case 'accept':
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'accepted' }));
        break;

      case 'reject':
        res.writeHead(422, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Request rejected by HCM' }));
        break;

      case 'timeout':
        // Never respond — simulates a timeout
        break;

      case 'unavailable':
        // Immediately destroy the socket to simulate ECONNRESET
        req.socket.destroy();
        break;
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
}

export function startMockHcmServer(port: number = 4001): Promise<http.Server> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handleRequest);
    server.on('error', reject);
    server.listen(port, () => resolve(server));
  });
}

export function stopMockHcmServer(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}
