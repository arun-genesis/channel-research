const API = 'https://www.googleapis.com/youtube/v3';
const DAY = 86_400_000;
const num = (value) => (value === undefined ? null : Number(value));
const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const round = (value, digits = 1) => (value === null || !Number.isFinite(value) ? null : Number(value.toFixed(digits)));

export function seconds(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? '');
  return m ? (+(m[1] ?? 0)) * 86400 + (+(m[2] ?? 0)) * 3600 + (+(m[3] ?? 0)) * 60 + +(m[4] ?? 0) : null;
}

export function median(values) {
  const list = values.filter((v) => v !== null).sort((a, b) => a - b);
  if (!list.length) return null;
  const mid = list.length >> 1;
  return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
}

/**
 * YouTube's API has no Shorts flag. A Short is a square or upright video of up to 3 minutes,
 * or up to 1 minute when it was uploaded before 15 October 2024.
 */
export function format(video) {
  const length = seconds(video.contentDetails?.duration);
  if (video.snippet?.liveBroadcastContent && video.snippet.liveBroadcastContent !== 'none') return 'live';
  if (length === null) return 'unknown';
  const limit = Date.parse(video.snippet.publishedAt) >= Date.parse('2024-10-15T00:00:00Z') ? 180 : 60;
  if (length > limit) return 'long';
  const { embedWidth, embedHeight } = video.player ?? {};
  if (!embedWidth || !embedHeight) return 'unknown';
  return Number(embedHeight) >= Number(embedWidth) ? 'short' : 'long';
}

export function channelRef(text) {
  const value = text.trim();
  const id = /(?:^|\/channel\/)(UC[\w-]{22})(?:$|[/?#])/.exec(value);
  if (id) return { id: id[1] };
  const handle = /(?:^|youtube\.com\/)@([^/?#\s]+)/.exec(value);
  if (handle) return { forHandle: `@${decodeURIComponent(handle[1])}` };
  if (/^[\w.-]+$/.test(value)) return { forHandle: `@${value}` };
  throw new Error(`"${text}" is not a channel handle, ID or link.`);
}

export function videoId(text) {
  const value = text.trim();
  const m = /(?:v=|youtu\.be\/|\/shorts\/|\/live\/|\/embed\/)([\w-]{11})/.exec(value) ?? /^([\w-]{11})$/.exec(value);
  if (!m) throw new Error(`"${text}" is not a video ID or link.`);
  return m[1];
}

export function createYouTube({ apiKey, usage, fetch = globalThis.fetch, now = Date.now }) {
  async function call(resource, params) {
    if (!apiKey) throw new Error('No YouTube API key is set. Add it in the extension settings.');
    const url = new URL(`${API}/${resource}`);
    for (const [key, value] of Object.entries(params)) if (value !== undefined) url.searchParams.set(key, value);
    let response;
    try {
      // The key goes in a header, and no error text includes the request, so it can't leak into a chat.
      response = await fetch(url, { headers: { 'X-Goog-Api-Key': apiKey }, signal: AbortSignal.timeout(20_000) });
    } catch {
      throw new Error('YouTube could not be reached within 20 seconds.');
    }
    usage.add(resource === 'search' ? 'searches' : 'lookups');
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const reason = body.error?.errors?.[0]?.reason;
      const detail = String(body.error?.message ?? 'no reason given').replaceAll(apiKey, '[key]').replace(/<[^>]+>/g, '');
      throw Object.assign(new Error(`YouTube refused the request (HTTP ${response.status}, ${reason ?? 'no code'}): ${detail}`), { reason });
    }
    return body;
  }

  async function pages(resource, params, limit, size = 50) {
    const items = [];
    let pageToken;
    do {
      const body = await call(resource, { ...params, maxResults: Math.min(size, limit - items.length), pageToken });
      items.push(...(body.items ?? []));
      pageToken = body.nextPageToken;
    } while (pageToken && items.length < limit);
    return items.slice(0, limit);
  }

  function toVideo(v) {
    const ageDays = Math.max((now() - Date.parse(v.snippet.publishedAt)) / DAY, 1 / 24);
    const views = num(v.statistics?.viewCount);
    const likes = num(v.statistics?.likeCount);
    const comments = num(v.statistics?.commentCount);
    return {
      id: v.id,
      title: v.snippet.title,
      channel: v.snippet.channelTitle,
      channelId: v.snippet.channelId,
      publishedAt: v.snippet.publishedAt,
      format: format(v),
      seconds: seconds(v.contentDetails?.duration),
      views,
      viewsPerDay: views === null ? null : round(views / Math.max(ageDays, 1), 0),
      likes,
      comments,
      likesPer100Views: likes === null || !views ? null : round((likes / views) * 100, 2),
    };
  }

  async function rawVideos(ids, part = 'snippet,contentDetails,statistics,player') {
    const found = new Map();
    for (const group of chunk([...new Set(ids)], 50)) {
      const body = await call('videos', { part, id: group.join(','), maxHeight: 720, maxWidth: 720 });
      for (const item of body.items ?? []) found.set(item.id, item);
    }
    return ids.map((id) => found.get(id)).filter(Boolean);
  }

  const toChannel = (c) => {
    const subs = c.statistics?.hiddenSubscriberCount ? null : num(c.statistics?.subscriberCount);
    const views = num(c.statistics?.viewCount);
    const videos = num(c.statistics?.videoCount);
    return {
      id: c.id,
      name: c.snippet.title,
      handle: c.snippet.customUrl ?? null,
      country: c.snippet.country ?? null,
      createdAt: c.snippet.publishedAt,
      subscribers: subs,
      totalViews: views,
      videos,
      viewsPerVideo: views && videos ? round(views / videos, 0) : null,
    };
  };

  async function channelsById(ids) {
    const found = new Map();
    for (const group of chunk([...new Set(ids)], 50)) {
      const body = await call('channels', { part: 'snippet,statistics', id: group.join(','), maxResults: 50 });
      for (const item of body.items ?? []) found.set(item.id, toChannel(item));
    }
    return found;
  }

  async function findChannel(text) {
    const body = await call('channels', { part: 'snippet,statistics,contentDetails', ...channelRef(text) });
    if (!body.items?.[0]) throw new Error(`YouTube has no channel for "${text}".`);
    return body.items[0];
  }

  return {
    async searchVideos({ query, format: wanted = 'any', days, order = 'relevance', region, language, limit = 50, minViews = 0, maxSubscribers }) {
      const results = await pages('search', {
        part: 'snippet',
        type: 'video',
        q: query,
        order,
        regionCode: region,
        relevanceLanguage: language,
        // "short" here means under 4 minutes; real Shorts are picked out below by length and shape.
        videoDuration: wanted === 'short' ? 'short' : undefined,
        publishedAfter: days ? new Date(now() - days * DAY).toISOString() : undefined,
      }, limit);
      const videos = (await rawVideos(results.map((r) => r.id.videoId).filter(Boolean))).map(toVideo);
      const channels = await channelsById(videos.map((v) => v.channelId));
      return videos
        .map((v) => {
          const subscribers = channels.get(v.channelId)?.subscribers ?? null;
          return { ...v, subscribers, viewsPerSubscriber: subscribers && v.views !== null ? round(v.views / subscribers, 2) : null };
        })
        .filter((v) => (wanted === 'any' || v.format === wanted) && (v.views ?? 0) >= minViews)
        .filter((v) => maxSubscribers === undefined || (v.subscribers !== null && v.subscribers <= maxSubscribers));
    },

    async channelVideos({ channel, limit = 50, format: wanted = 'any' }) {
      const found = await findChannel(channel);
      const uploads = await pages('playlistItems', {
        part: 'contentDetails', playlistId: found.contentDetails.relatedPlaylists.uploads,
      }, limit);
      const all = (await rawVideos(uploads.map((u) => u.contentDetails.videoId))).map(toVideo);
      const typical = {};
      for (const kind of ['short', 'long']) typical[kind] = median(all.filter((v) => v.format === kind).map((v) => v.views));
      const videos = all
        .filter((v) => wanted === 'any' || v.format === wanted)
        .map((v) => ({ ...v, timesTypical: typical[v.format] && v.views !== null ? round(v.views / typical[v.format], 2) : null }));
      return { channel: toChannel(found), videosRead: all.length, medianViewsShorts: typical.short, medianViewsLong: typical.long, videos };
    },

    async channels({ channels }) {
      const list = [];
      for (const text of channels) list.push(toChannel(await findChannel(text)));
      return list;
    },

    async videoDetails({ videos }) {
      const items = await rawVideos(videos.map(videoId), 'snippet,contentDetails,statistics,player,topicDetails,status');
      return items.map((v) => ({
        ...toVideo(v),
        description: v.snippet.description,
        tags: v.snippet.tags ?? [],
        categoryId: v.snippet.categoryId,
        language: v.snippet.defaultAudioLanguage ?? null,
        captions: v.contentDetails?.caption === 'true',
        aiOrAlteredLabel: v.status?.containsSyntheticMedia ?? null,
        topics: (v.topicDetails?.topicCategories ?? []).map((t) => t.split('/').pop()),
      }));
    },

    async comments({ video, limit = 50, order = 'relevance' }) {
      const threads = await pages('commentThreads', {
        part: 'snippet', videoId: videoId(video), order, textFormat: 'plainText',
      }, limit, 100);
      return threads.map(({ snippet }) => ({
        text: snippet.topLevelComment.snippet.textDisplay,
        likes: snippet.topLevelComment.snippet.likeCount ?? 0,
        replies: snippet.totalReplyCount ?? 0,
        publishedAt: snippet.topLevelComment.snippet.publishedAt,
      }));
    },

    async popular({ region = 'IN', categoryId, limit = 50 }) {
      const items = await pages('videos', {
        part: 'snippet,contentDetails,statistics,player', chart: 'mostPopular', regionCode: region,
        videoCategoryId: categoryId, maxHeight: 720, maxWidth: 720,
      }, limit);
      return items.map(toVideo);
    },
  };
}
