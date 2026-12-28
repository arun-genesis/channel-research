import { createInterface } from 'node:readline';
import { createYouTube } from './youtube.js';
import { createUsage } from './usage.js';
import { createHandler } from './mcp.js';

const usage = createUsage();
const handle = createHandler({ youtube: createYouTube({ apiKey: process.env.YOUTUBE_API_KEY?.trim(), usage }), usage });
const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

createInterface({ input: process.stdin }).on('line', async (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Unreadable message' } });
  }
  const answer = await handle(message);
  if (answer) send(answer);
});
