import http from 'node:http';
import { loadConfig } from './config/env.js';
import { createPool } from './config/database.js';
import { createApp } from './app.js';
import { createSupportWebSocket } from './realtime/support-websocket.js';

const config = loadConfig();
const pool = createPool(config);
const app = createApp({ pool, config });
const server = http.createServer(app);
const supportWs = createSupportWebSocket({
  server,
  config,
  supportService: app.locals.supportService,
  repository: app.locals.repository,
});
app.locals.supportService.setRealtimePublisher(supportWs);

server.listen(config.port, '0.0.0.0', () => {
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), service: config.serviceName, event: 'started', port: config.port }));
});

async function shutdown(signal) {
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), service: config.serviceName, event: 'shutdown', signal }));
  await supportWs.close();
  server.close(async () => { await pool.end(); process.exit(0); });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
