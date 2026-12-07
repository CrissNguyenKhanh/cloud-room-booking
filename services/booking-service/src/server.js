import { loadConfig } from './config/env.js';
import { createPool } from './config/database.js';
import { createApp } from './app.js';
import { authMiddleware } from './middleware/auth.js';
import { createIdentityClient } from './services/service-clients.js';

const config = loadConfig();
const pool = createPool(config);
const identityClient = createIdentityClient(config);
const app = createApp({ pool, config, identityClient, authenticate: authMiddleware(config, identityClient) });
const server = app.listen(config.port, '0.0.0.0', () => console.log(JSON.stringify({
  timestamp: new Date().toISOString(), service: config.serviceName, event: 'started', port: config.port
})));
async function shutdown(signal) {
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), service: config.serviceName, event: 'shutdown', signal }));
  server.close(async () => { await pool.end(); process.exit(0); });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
