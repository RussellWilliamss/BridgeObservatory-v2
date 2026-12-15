import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']]
]);

export function createDashboard({ engine, store }) {
  const streams = new Set();
  const sendEvent = (event) => {
    for (const response of streams) {
      if (!response.write(`id: ${event.sequence}\ndata: ${JSON.stringify(event)}\n\n`)) response.destroy();
    }
  };
  engine.on('event', sendEvent);
  const server = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'");
    const host = request.headers.host ?? '';
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) { response.writeHead(403).end(); return; }
    if (request.method !== 'GET') { response.writeHead(405, { Allow: 'GET' }).end(); return; }
    const url = new URL(request.url, 'http://localhost');
    const json = (data, status = 200) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(data)); };
    try {
      if (assets.has(url.pathname)) {
        const [file, type] = assets.get(url.pathname);
        response.writeHead(200, { 'content-type': type });
        response.end(await readFile(new URL(`../../web/${file}`, import.meta.url)));
      } else if (url.pathname === '/api/events') {
        response.writeHead(200, { 'content-type': 'text/event-stream', connection: 'keep-alive' });
        for (const event of engine.events) response.write(`id: ${event.sequence}\ndata: ${JSON.stringify(event)}\n\n`);
        streams.add(response);
        const heartbeat = setInterval(() => response.write(': heartbeat\n\n'), 20000);
        response.on('close', () => { clearInterval(heartbeat); streams.delete(response); });
      } else if (url.pathname === '/api/runs') {
        json(await store.list(50));
      } else if (url.pathname.startsWith('/api/runs/')) {
        const run = await store.read(url.pathname.slice('/api/runs/'.length));
        json(run ?? { error: 'Run not found.' }, run ? 200 : 404);
      } else if (url.pathname === '/api/status') {
        json({ mode: engine.mode, active: Boolean(engine.active), intervalMs: engine.config.intervalMs,
          providers: engine.config.providers.map(({ id, type }) => ({ id, type })) });
      } else if (url.pathname === '/metrics') {
        const { runs } = await store.list(1);
        const lines = ['# HELP integration_route_checks Latest diagnostic route results.', '# TYPE integration_route_checks gauge'];
        for (const provider of runs[0]?.providers ?? []) {
          for (const status of ['passed', 'failed', 'skipped']) lines.push(`integration_route_checks{provider="${provider.id}",status="${status}"} ${provider.summary[status]}`);
          lines.push(`integration_provider_passed{provider="${provider.id}"} ${provider.report.passed ? 1 : 0}`);
          if (provider.summary.p95Ms !== null) lines.push(`integration_quote_p95_ms{provider="${provider.id}"} ${provider.summary.p95Ms}`);
        }
        response.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' }); response.end(lines.join('\n') + '\n');
      } else json({ error: 'Not found.' }, 404);
    } catch { json({ error: 'Unable to load diagnostics.' }, 500); }
  });
  server.on('close', () => engine.off('event', sendEvent));
  server.closeStreams = () => { for (const response of streams) response.end(); };
  return server;
}
