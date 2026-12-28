import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { channelRef, createYouTube, format, median, seconds, videoId } from '../server/youtube.js';
import { createHandler, csv } from '../server/mcp.js';
import { createUsage } from '../server/usage.js';

const now = () => Date.parse('2026-12-27T00:00:00Z');
const UC = 'UC' + 'a'.repeat(22);
const video = (id, views, duration, w, h, publishedAt = '2026-12-17T00:00:00Z') => ({
  id, snippet: { title: `T ${id}`, channelTitle: 'C', channelId: UC, publishedAt, liveBroadcastContent: 'none' },
  contentDetails: { duration }, statistics: { viewCount: String(views), likeCount: '10', commentCount: '1' }, player: { embedWidth: w, embedHeight: h },
});

function fake(videos) {
  const calls = [];
  const fetch = async (url, options) => {
    const resource = url.pathname.split('/').pop();
    const p = Object.fromEntries(url.searchParams);
    calls.push({ resource, p, options });
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
    if (resource === 'search') return reply({ items: videos.map((v) => ({ id: { videoId: v.id } })) });
    if (resource === 'videos') return reply({ items: videos.filter((v) => p.id.split(',').includes(v.id)).reverse() });
    if (resource === 'channels') return reply({ items: [{ id: UC, snippet: { title: 'C', publishedAt: '2020-01-01T00:00:00Z' }, statistics: { subscriberCount: '100', viewCount: '1000', videoCount: '10' }, contentDetails: { relatedPlaylists: { uploads: 'UU' } } }] });
    if (resource === 'playlistItems') {
      const start = Number(p.pageToken ?? 0), end = start + Number(p.maxResults);
      return reply({ items: videos.slice(start, end).map((v) => ({ contentDetails: { videoId: v.id } })), nextPageToken: end < videos.length ? String(end) : undefined });
    }
    return reply({ error: { message: 'bad key SECRET', errors: [{ reason: 'commentsDisabled' }] } }, 403);
  };
  const usage = createUsage({ file: join(mkdtempSync(join(tmpdir(), 'ytr-')), 'u.json'), now });
  return { calls, usage, yt: createYouTube({ apiKey: 'SECRET', usage, fetch, now }) };
}

test('reads lengths and medians', () => {
  assert.equal(seconds('PT1H2M3S'), 3723);
  assert.equal(seconds('P1DT1S'), 86401);
  assert.equal(seconds('P0D'), 0);
  assert.equal(median([3, 1, null, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([]), null);
});

test('tells Shorts from long videos by length, shape and date', () => {
  assert.equal(format(video('a', 1, 'PT2M', 405, 720)), 'short');
  assert.equal(format(video('a', 1, 'PT2M', 720, 720)), 'short');
  assert.equal(format(video('a', 1, 'PT30S', 720, 405)), 'long');
  assert.equal(format(video('a', 1, 'PT4M', 405, 720)), 'long');
  assert.equal(format(video('a', 1, 'PT2M', 405, 720, '2024-01-01T00:00:00Z')), 'long');
  assert.equal(format(video('a', 1, 'PT30S')), 'unknown');
});

test('accepts handles, IDs and links', () => {
  assert.deepEqual(channelRef(UC), { id: UC });
  assert.deepEqual(channelRef(`https://www.youtube.com/channel/${UC}/videos`), { id: UC });
  assert.deepEqual(channelRef('https://www.youtube.com/@MrBeast/shorts'), { forHandle: '@MrBeast' });
  assert.deepEqual(channelRef('MrBeast'), { forHandle: '@MrBeast' });
  assert.throws(() => channelRef('https://example.com/x'));
  for (const link of ['abcdefghijk', 'https://youtu.be/abcdefghijk?t=1', 'https://www.youtube.com/shorts/abcdefghijk', 'https://www.youtube.com/watch?x=1&v=abcdefghijk']) assert.equal(videoId(link), 'abcdefghijk');
  assert.throws(() => videoId('nope'));
});

test('search filters by format and size, keeps order, and spends one search', async () => {
  const { yt, calls, usage } = fake([video('aaaaaaaaaaa', 500, 'PT30S', 405, 720), video('bbbbbbbbbbb', 900, 'PT30S', 405, 720), video('ccccccccccc', 5, 'PT9M', 720, 405)]);
  const rows = await yt.searchVideos({ query: 'x', format: 'short', days: 7 });
  assert.deepEqual(rows.map((r) => r.id), ['aaaaaaaaaaa', 'bbbbbbbbbbb']);
  assert.equal(rows[0].viewsPerSubscriber, 5);
  assert.equal(rows[0].viewsPerDay, 50);
  assert.equal(calls[0].p.publishedAfter, '2026-12-20T00:00:00.000Z');
  assert.equal((await yt.searchVideos({ query: 'x', maxSubscribers: 50 })).length, 0);
  assert.match(usage.report(), /2 of 100 searches, 4 of/);
  assert.ok(calls.every((c) => c.options.headers['X-Goog-Api-Key'] === 'SECRET'));
});

test('channel videos page through uploads without searching', async () => {
  const list = Array.from({ length: 60 }, (_, i) => video(`v${String(i).padStart(10, '0')}`, i === 0 ? 1000 : 100, 'PT30S', 405, 720));
  const { yt, calls } = fake(list);
  const result = await yt.channelVideos({ channel: '@c', limit: 55 });
  assert.equal(result.videos.length, 55);
  assert.equal(result.medianViewsShorts, 100);
  assert.equal(result.medianViewsLong, null);
  assert.equal(result.videos[0].timesTypical, 10);
  assert.ok(!calls.some((c) => c.resource === 'search'));
});

test('errors reach the caller without the key', async () => {
  const { yt, usage } = fake([]);
  const handle = createHandler({ youtube: yt, usage });
  const { result } = await handle({ id: 1, method: 'tools/call', params: { name: 'get_comments', arguments: { video: 'abcdefghijk' } } });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /commentsDisabled/);
  assert.doesNotMatch(result.content[0].text, /SECRET/);
  const bad = await handle({ id: 2, method: 'tools/call', params: { name: 'search_videos', arguments: { query: 'x', limit: 9999 } } });
  assert.match(bad.result.content[0].text, /from 1 to 200/);
});

test('csv quotes commas, quotes and line breaks', () => {
  assert.equal(csv([{ a: 'x,"y"\nz', b: null }]), 'a,b\n"x,""y""\nz",');
});

test('the server answers over stdio and reports a missing key', async () => {
  const home = mkdtempSync(join(tmpdir(), 'ytr-'));
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server/index.js', import.meta.url))], { env: { ...process.env, HOME: home, USERPROFILE: home, YOUTUBE_API_KEY: '' } });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stdin.end([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_channels', arguments: { channels: ['@x'] } } },
  ].map((m) => JSON.stringify(m)).join('\n') + '\n');
  await new Promise((done) => child.on('close', done));
  const replies = Object.fromEntries(out.trim().split('\n').map((l) => JSON.parse(l)).map((m) => [m.id, m.result]));
  assert.equal(Object.keys(replies).length, 3);
  assert.equal(replies[2].tools.length, 6);
  assert.match(replies[3].content[0].text, /No YouTube API key/);
});

test('the manifest lists every tool, and the versions match', async () => {
  const read = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url)));
  const handle = createHandler({});
  const { result: list } = await handle({ id: 1, method: 'tools/list' });
  const { result: hello } = await handle({ id: 2, method: 'initialize' });
  const manifest = read('manifest.json');
  assert.deepEqual(list.tools.map((tool) => tool.name), manifest.tools.map((tool) => tool.name));
  assert.deepEqual([hello.serverInfo.version, read('package.json').version], [manifest.version, manifest.version]);
});
