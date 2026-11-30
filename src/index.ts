import { fileURLToPath } from 'node:url';
import serverless from 'serverless-http';
import { createApp } from './app.js';
import { loadConfig } from './config.js';

const app = createApp(loadConfig());
export const handler = serverless(app);
if (process.argv[1] === fileURLToPath(import.meta.url) && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => console.log(`We Do API listening on http://localhost:${port}`));
}
