#!/usr/bin/env node
// EasyKOL API 实测脚本（只测不接）。
// 不改 data/、不改抓取管线。密钥只从 process.env.EASYKOL_API_KEY 读取，
// 不写死、不打印、不写入输出。
//
// 端点以 EasyKOL 公开文档为准（2026-12-25 查阅）：
//   POST https://app.easykol.com/external/v1/data/x/user
//        body: username | screenName
//        来源: https://easykol.com/en/twitter-api
//   POST https://app.easykol.com/external/v1/data/x/tweets
//        产品页写 tweetIds (string[], 1-10)
//        来源: https://easykol.com/en/twitter-api
//        另一页写 username + count (1-10)
//        来源: https://easykol.com/en/free-twitter-api-alternative
//        本脚本两种文档写法都实测，不猜第三种参数。
//   POST https://app.easykol.com/external/v1/data/instagram/user
//        body: username | id
//   POST https://app.easykol.com/external/v1/data/instagram/posts
//        body: username | id
//   POST https://app.easykol.com/external/v1/data/instagram/post
//        body: shortcode | postId
//        来源: https://easykol.com/en/instagram-api
// Header: ek-api-key
// 文档限流: 1 QPS / 60 QPM；错误码见 EasyKOL skill error-codes。
//
// 用法:
//   EASYKOL_API_KEY=... node scripts/test-easykol.mjs
// 本地无 key 时退出码 2。

const BASE = 'https://app.easykol.com/external/v1/data';
const MIN_INTERVAL_MS = 1100;
const TEXT_PREVIEW_CHARS = 48;

const ACCOUNTS = [
  { platform: 'x', handle: 'IVEstarship', role: 'IVE official KR/global staff X' },
  { platform: 'x', handle: 'IVEstarship_JP', role: 'IVE official Japan X' },
  { platform: 'instagram', handle: 'ivestarship', role: 'IVE official Instagram' },
];

function failMissingKey() {
  console.error('ERROR: EASYKOL_API_KEY is not set.');
  console.error('Read the key from the environment only. Do not hardcode it.');
  console.error('Local: export EASYKOL_API_KEY from a private shell, then rerun.');
  console.error('CI: GitHub Actions secret EASYKOL_API_KEY via workflow test-easykol.yml.');
  process.exit(2);
}

const apiKey = process.env.EASYKOL_API_KEY;
if (!apiKey || !String(apiKey).trim()) failMissingKey();

function redact(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (!text) return text;
  return text.split(apiKey).join('[REDACTED]');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function previewText(value) {
  if (value == null) return null;
  const text = String(value).replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length <= TEXT_PREVIEW_CHARS ? text : `${text.slice(0, TEXT_PREVIEW_CHARS)}…`;
}

function collectKeys(value, prefix = '', out = new Set()) {
  if (value == null) return out;
  if (Array.isArray(value)) {
    if (value.length) collectKeys(value[0], `${prefix}[]`, out);
    else out.add(`${prefix}[]`);
    return out;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const path = prefix ? `${prefix}.${k}` : k;
      out.add(path);
      collectKeys(v, path, out);
    }
    return out;
  }
  return out;
}

function pick(obj, names) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const name of names) {
    if (obj[name] != null && obj[name] !== '') return obj[name];
  }
  return undefined;
}

function headerMap(headers) {
  const interesting = {};
  for (const [k, v] of headers.entries()) {
    const key = k.toLowerCase();
    if (
      key.includes('rate') ||
      key.includes('limit') ||
      key.includes('retry') ||
      key.includes('quota') ||
      key.includes('queue') ||
      key.includes('remain') ||
      key === 'x-request-id' ||
      key === 'traceid' ||
      key === 'x-trace-id'
    ) {
      interesting[k] = v;
    }
  }
  return interesting;
}

function parseMaybeJson(text) {
  if (!text) return { json: null, parseError: null };
  try {
    return { json: JSON.parse(text), parseError: null };
  } catch (err) {
    return { json: null, parseError: err.message };
  }
}

function summarizePost(item) {
  if (!item || typeof item !== 'object') return null;
  const text = pick(item, ['text', 'caption', 'fullText', 'full_text', 'content', 'title']);
  const time = pick(item, [
    'createdAt', 'created_at', 'publishedAt', 'publishTime', 'takenAt',
    'taken_at', 'timestamp', 'postedAt', 'date', 'time',
  ]);
  const url = pick(item, ['url', 'permalink', 'link', 'postUrl', 'tweetUrl', 'shareUrl']);
  const shortcode = pick(item, ['shortcode', 'code']);
  const id = pick(item, ['tweetId', 'id', 'postId']) ?? shortcode;
  const media = pick(item, [
    'media', 'mediaUrl', 'mediaUrls', 'imageUrl', 'images', 'videoUrl',
    'thumbnailUrl', 'displayUrl', 'coverUrl', 'mediaType',
  ]);
  return {
    id: id ?? null,
    shortcode: shortcode ?? null,
    time: time ?? null,
    url: url ?? null,
    hasText: text != null && String(text).length > 0,
    textChars: text == null ? 0 : String(text).length,
    textPreview: previewText(text),
    hasMediaField: media != null,
    mediaKind: media == null ? null : Array.isArray(media) ? `array:${media.length}` : typeof media,
    fieldNames: Object.keys(item),
  };
}

function postCoverage(items) {
  const rows = Array.isArray(items) ? items : [];
  let nonemptyText = 0;
  let emptyText = 0;
  let withTime = 0;
  let withUrl = 0;
  let withShortcode = 0;
  let withMedia = 0;
  for (const item of rows) {
    const summary = summarizePost(item);
    if (!summary) continue;
    if (summary.hasText) nonemptyText += 1;
    else emptyText += 1;
    if (summary.time) withTime += 1;
    if (summary.url) withUrl += 1;
    if (summary.shortcode) withShortcode += 1;
    if (summary.hasMediaField) withMedia += 1;
  }
  return {
    count: rows.length,
    nonemptyText,
    emptyText,
    withTime,
    withUrl,
    withShortcode,
    withMedia,
  };
}

function publicIdentity(data) {
  if (!data || typeof data !== 'object') return null;
  const links = Array.isArray(data.links)
    ? data.links.filter((item) => typeof item === 'string' && /^https?:\/\//i.test(item))
    : [];
  return {
    username: data.username ?? null,
    displayName: data.displayName ?? null,
    verified: data.verified ?? null,
    followerCount: data.followerCount ?? null,
    postCount: data.postCount ?? null,
    links,
    asOf: data.asOf ?? null,
  };
}

function latestByTime(items) {
  if (!Array.isArray(items) || !items.length) return null;
  const scored = items.map((item, index) => {
    const summary = summarizePost(item);
    const ts = summary?.time ? Date.parse(summary.time) : NaN;
    return { item, summary, ts, index };
  });
  const withTime = scored.filter((row) => Number.isFinite(row.ts));
  if (withTime.length) {
    withTime.sort((a, b) => b.ts - a.ts);
    return withTime[0];
  }
  return scored[0];
}

function freshness(postTime, fetchedAt) {
  if (!postTime) return { postTime: null, delayMs: null, delayHuman: 'missing_post_time' };
  const postMs = Date.parse(postTime);
  const fetchMs = Date.parse(fetchedAt);
  if (!Number.isFinite(postMs) || !Number.isFinite(fetchMs)) {
    return { postTime, delayMs: null, delayHuman: 'unparsed_time' };
  }
  const delayMs = fetchMs - postMs;
  const abs = Math.abs(delayMs);
  const hours = Math.floor(abs / 3600000);
  const minutes = Math.floor((abs % 3600000) / 60000);
  return {
    postTime,
    delayMs,
    delayHuman: `${delayMs < 0 ? '-' : ''}${hours}h${minutes}m`,
  };
}

let lastCallAt = 0;
async function callApi({ name, method = 'POST', path, body, key = apiKey, skipThrottle = false }) {
  if (!skipThrottle) {
    const wait = MIN_INTERVAL_MS - (Date.now() - lastCallAt);
    if (wait > 0) await sleep(wait);
  }
  const url = path.startsWith('http') ? path : `${BASE}${path}`;
  const started = Date.now();
  const headers = {
    'Content-Type': 'application/json',
  };
  if (key != null) headers['ek-api-key'] = key;
  let httpStatus = null;
  let rawText = '';
  let responseHeaders = {};
  let networkError = null;
  try {
    const res = await fetch(url, {
      method,
      headers,
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
    httpStatus = res.status;
    responseHeaders = headerMap(res.headers);
    rawText = await res.text();
  } catch (err) {
    networkError = err.message;
  }
  lastCallAt = Date.now();
  const parsed = parseMaybeJson(rawText);
  const json = parsed.json;
  return {
    name,
    method,
    path,
    requestBodyKeys: body && typeof body === 'object' ? Object.keys(body) : [],
    httpStatus,
    elapsedMs: Date.now() - started,
    fetchedAt: new Date().toISOString(),
    businessStatus: json && typeof json === 'object' ? json.statusCode ?? null : null,
    errorKey: json && typeof json === 'object' ? json.error ?? null : null,
    message: json && typeof json === 'object' ? json.message ?? null : null,
    traceId: json && typeof json === 'object' ? json.traceId ?? json.trace_id ?? null : null,
    topLevelKeys: json && typeof json === 'object' ? Object.keys(json) : [],
    dataKeys: json && json.data && typeof json.data === 'object' && !Array.isArray(json.data)
      ? Object.keys(json.data)
      : [],
    nestedKeys: [...collectKeys(json)].slice(0, 80),
    responseHeaders,
    parseError: parsed.parseError,
    networkError,
    bodyPreview: parsed.json ? null : previewText(rawText),
    json,
  };
}

function publicCallView(call) {
  const { json, ...rest } = call;
  return rest;
}

function extractList(data, names) {
  if (!data || typeof data !== 'object') return [];
  for (const name of names) {
    if (Array.isArray(data[name])) return data[name];
  }
  return [];
}

async function probeX(handle) {
  const user = await callApi({
    name: `x/user:${handle}`,
    path: '/x/user',
    body: { username: handle },
  });
  const tweetsByUsername = await callApi({
    name: `x/tweets:username:${handle}`,
    path: '/x/tweets',
    body: { username: handle, count: 10 },
  });

  let tweets = extractList(tweetsByUsername.json?.data, ['tweets', 'items', 'posts']);
  let listSource = tweets.length ? 'username+count' : null;
  let tweetsByIds = null;

  const ids = [];
  for (const item of tweets) {
    const id = pick(item, ['tweetId', 'id']);
    if (id) ids.push(String(id));
  }
  if (!ids.length) {
    const userData = user.json?.data;
    const recentIds = extractList(userData, ['tweetIds', 'recentTweetIds', 'tweets']);
    for (const item of recentIds) {
      if (typeof item === 'string' || typeof item === 'number') ids.push(String(item));
      else if (item && typeof item === 'object') {
        const id = pick(item, ['tweetId', 'id']);
        if (id) ids.push(String(id));
      }
    }
  }
  if (ids.length) {
    tweetsByIds = await callApi({
      name: `x/tweets:tweetIds:${handle}`,
      path: '/x/tweets',
      body: { tweetIds: ids.slice(0, 10) },
    });
    if (!tweets.length) {
      tweets = extractList(tweetsByIds.json?.data, ['tweets', 'items', 'posts']);
      if (tweets.length) listSource = 'tweetIds-from-user';
    }
  }

  const latest = latestByTime(tweets);
  const fetchedAt = tweetsByUsername.fetchedAt;
  return {
    platform: 'x',
    handle,
    identity: publicIdentity(user.json?.data),
    user: publicCallView(user),
    tweetsByUsername: publicCallView(tweetsByUsername),
    tweetsByIds: tweetsByIds ? publicCallView(tweetsByIds) : null,
    listSource,
    tweetCount: tweets.length,
    coverage: postCoverage(tweets),
    latest: latest ? latest.summary : null,
    freshness: freshness(latest?.summary?.time, fetchedAt),
    asOf: tweetsByUsername.json?.data?.asOf ?? user.json?.data?.asOf ?? null,
  };
}

// 官方页上看到的公开帖 ID，只用来查看 /x/tweets 的字段，不能当成发现新帖。
const OBSERVED_TWEET_IDS = {
  IVEstarship: '2136356685359018179',
  IVEstarship_JP: '2134543831924380026',
};

async function probeObservedTweets() {
  const ids = Object.values(OBSERVED_TWEET_IDS);
  const call = await callApi({
    name: 'x/tweets:observed-ids',
    path: '/x/tweets',
    body: { tweetIds: ids },
  });
  const tweets = extractList(call.json?.data, ['tweets', 'items', 'posts']);
  return {
    note: 'Field inspection of tweet IDs seen on official X pages. Not a discovery result.',
    ids: OBSERVED_TWEET_IDS,
    call: publicCallView(call),
    tweetCount: tweets.length,
    coverage: postCoverage(tweets),
    items: tweets.map((item) => summarizePost(item)),
  };
}

async function probeInstagram(handle) {
  const user = await callApi({
    name: `instagram/user:${handle}`,
    path: '/instagram/user',
    body: { username: handle },
  });
  const postsCall = await callApi({
    name: `instagram/posts:${handle}`,
    path: '/instagram/posts',
    body: { username: handle },
  });
  const posts = extractList(postsCall.json?.data, ['posts', 'items', 'medias']);
  const latest = latestByTime(posts);
  let single = null;
  const shortcode = latest?.summary?.shortcode;
  if (shortcode) {
    single = await callApi({
      name: `instagram/post:${shortcode}`,
      path: '/instagram/post',
      body: { shortcode: String(shortcode) },
    });
  }
  return {
    platform: 'instagram',
    handle,
    identity: publicIdentity(user.json?.data),
    user: publicCallView(user),
    posts: publicCallView(postsCall),
    single: single ? publicCallView(single) : null,
    postCount: posts.length,
    coverage: postCoverage(posts),
    latest: latest ? latest.summary : null,
    singleSummary: single?.json?.data ? summarizePost(single.json.data) : null,
    freshness: freshness(latest?.summary?.time, postsCall.fetchedAt),
    asOf: postsCall.json?.data?.asOf ?? user.json?.data?.asOf ?? null,
  };
}

async function probeErrors() {
  const missingParam = await callApi({
    name: 'error:missing-username',
    path: '/x/user',
    body: {},
  });
  const badTweets = await callApi({
    name: 'error:tweets-empty-ids',
    path: '/x/tweets',
    body: { tweetIds: [] },
  });
  const invalidKey = await callApi({
    name: 'error:invalid-key',
    path: '/instagram/user',
    body: { username: 'ivestarship' },
    key: 'invalid-easykol-probe-key',
  });
  return {
    missingParam: publicCallView(missingParam),
    emptyTweetIds: publicCallView(badTweets),
    invalidKey: publicCallView(invalidKey),
  };
}

async function probeRateLimit() {
  const burst = [];
  for (let i = 0; i < 3; i += 1) {
    burst.push(await callApi({
      name: `ratelimit:burst:${i + 1}`,
      path: '/x/user',
      body: { username: 'IVEstarship' },
      skipThrottle: true,
    }));
  }
  return burst.map(publicCallView);
}

async function main() {
  const startedAt = new Date().toISOString();
  const report = {
    startedAt,
    note: 'EasyKOL probe only. Key is never printed. Post text is preview-truncated.',
    docs: {
      xUser: 'POST /external/v1/data/x/user {username|screenName}',
      xTweetsCanonical: 'POST /external/v1/data/x/tweets {tweetIds[1-10]}',
      xTweetsAltDoc: 'POST /external/v1/data/x/tweets {username,count}',
      igUser: 'POST /external/v1/data/instagram/user {username|id}',
      igPosts: 'POST /external/v1/data/instagram/posts {username|id}',
      igPost: 'POST /external/v1/data/instagram/post {shortcode|postId}',
    },
    accounts: [],
    errors: null,
    rateLimit: null,
  };

  for (const account of ACCOUNTS) {
    if (account.platform === 'x') report.accounts.push(await probeX(account.handle));
    else report.accounts.push(await probeInstagram(account.handle));
  }
  report.observedTweets = await probeObservedTweets();
  report.errors = await probeErrors();
  report.rateLimit = await probeRateLimit();
  report.finishedAt = new Date().toISOString();

  const text = redact(JSON.stringify(report, null, 2));
  console.log(text);

  const anySuccess = report.accounts.some((row) => {
    const calls = [row.user, row.tweetsByUsername, row.posts].filter(Boolean);
    return calls.some((call) => call.httpStatus === 200 && call.businessStatus === 1000);
  });
  process.exit(anySuccess ? 0 : 1);
}

main().catch((err) => {
  console.error('ERROR:', redact(err && err.stack ? err.stack : String(err)));
  process.exit(1);
});
