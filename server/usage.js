import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** Counts requests made with this tool. YouTube's day starts at midnight Pacific time. */
export function createUsage({ file = join(homedir(), '.channel-research', 'usage.json'), now = Date.now } = {}) {
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(now());
  const read = () => {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      if (saved.day === today()) return saved;
    } catch { /* first use, or an unreadable file: start again from zero */ }
    return { day: today(), searches: 0, lookups: 0 };
  };
  return {
    add(kind) {
      const count = read();
      count[kind] += 1;
      try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(count));
      } catch { /* the count is only a guide, so never fail a request over it */ }
    },
    report() {
      const count = read();
      return `Used today by this tool: ${count.searches} of 100 searches, ${count.lookups} of 10,000 lookups.`;
    },
  };
}
