#!/usr/bin/env node
'use strict';
// yt-intel-mcp: local MCP server. Fetches public YouTube pages directly;
// no API key and no hosted proxy are involved.
const readline = require('node:readline');

const VERSION = '1.0.1';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const HEADERS = {
  'user-agent': UA,
  'accept-language': 'en-US,en;q=0.9',
  cookie: 'CONSENT=YES+cb; SOCS=CAI'
};

function parseVideoId(input) {
  const s = String(input || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  let u;
  try { u = new URL(s); } catch { throw new Error('Expected a YouTube URL or 11-character video id, got: ' + s); }
  const host = u.hostname.replace(/^www\./, '').replace(/^m\./, '');
  let id = '';
  if (host === 'youtu.be') id = u.pathname.split('/')[1] || '';
  else if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
    id = u.searchParams.get('v') || '';
    if (!id) {
      const parts = u.pathname.split('/').filter(Boolean);
      if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) id = parts[1] || '';
    }
  }
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) throw new Error('Could not extract a video id from: ' + s);
  return id;
}

async function fetchText(url, options) {
  const res = await fetch(url, Object.assign({ headers: HEADERS, redirect: 'follow' }, options || {}));
  const text = await res.text();
  if (!res.ok) throw new Error('HTTP ' + res.status + ' fetching ' + url + ': ' + text.slice(0, 200));
  return text;
}

// Extract a balanced {...} JSON object that follows a marker in page HTML.
function extractJson(html, markers) {
  for (const marker of markers) {
    let idx = html.indexOf(marker);
    while (idx !== -1) {
      const start = html.indexOf('{', idx + marker.length);
      if (start === -1) break;
      let depth = 0, inStr = false, esc = false;
      for (let i = start; i < html.length; i++) {
        const c = html[i];
        if (inStr) {
          if (esc) esc = false;
          else if (c === '\\') esc = true;
          else if (c === '"') inStr = false;
        } else if (c === '"') inStr = true;
        else if (c === '{') depth++;
        else if (c === '}') {
          depth--;
          if (depth === 0) {
            try { return JSON.parse(html.slice(start, i + 1)); } catch { break; }
          }
        }
      }
      idx = html.indexOf(marker, idx + marker.length);
    }
  }
  return null;
}

async function loadWatchPage(videoId) {
  const html = await fetchText('https://www.youtube.com/watch?v=' + videoId + '&hl=en');
  const player = extractJson(html, ['ytInitialPlayerResponse =', 'ytInitialPlayerResponse=']);
  const initialData = extractJson(html, ['var ytInitialData =', 'ytInitialData =', 'ytInitialData=']);
  if (!player && !initialData) throw new Error('YouTube returned a page without player data (possible consent or bot wall).');
  return { html, player: player || {}, initialData: initialData || {} };
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

async function getTranscript(args) {
  const videoId = parseVideoId(args.video_id || args.url || args.videoId);
  const { player } = await loadWatchPage(videoId);
  const details = player.videoDetails || {};
  const tracks = (((player.captions || {}).playerCaptionsTracklistRenderer || {}).captionTracks) || [];
  if (!tracks.length) {
    throw new Error('No caption tracks are available for this video (captions disabled or none published).');
  }
  const wanted = String(args.language || '').toLowerCase();
  const track =
    tracks.find(t => wanted && String(t.languageCode).toLowerCase() === wanted) ||
    tracks.find(t => wanted && String(t.languageCode).toLowerCase().startsWith(wanted)) ||
    tracks.find(t => t.languageCode === 'en' && t.kind !== 'asr') ||
    tracks.find(t => String(t.languageCode).startsWith('en')) ||
    tracks[0];
  const sep = track.baseUrl.includes('?') ? '&' : '?';
  let segments = [];
  try {
    const data = JSON.parse(await fetchText(track.baseUrl + sep + 'fmt=json3'));
    for (const ev of data.events || []) {
      if (!ev.segs) continue;
      const text = decodeEntities(ev.segs.map(s => s.utf8 || '').join('')).replace(/\s+/g, ' ').trim();
      if (text) segments.push({ start_seconds: Math.round((ev.tStartMs || 0) / 100) / 10, duration_seconds: Math.round((ev.dDurationMs || 0) / 100) / 10, text });
    }
  } catch { segments = []; }
  if (!segments.length) {
    const xml = await fetchText(track.baseUrl);
    const re = /<text start="([\d.]+)"(?: dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g;
    let m;
    while ((m = re.exec(xml)) !== null) {
      const text = decodeEntities(m[3].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      if (text) segments.push({ start_seconds: Number(m[1]), duration_seconds: Number(m[2] || 0), text });
    }
  }
  if (!segments.length) throw new Error('Caption track was found but contained no readable segments.');
  return {
    video_id: videoId,
    title: details.title || null,
    author: details.author || null,
    language: track.languageCode,
    is_auto_generated: track.kind === 'asr',
    available_languages: tracks.map(t => ({ code: t.languageCode, name: ((t.name || {}).simpleText) || t.languageCode, auto: t.kind === 'asr' })),
    segment_count: segments.length,
    transcript: segments.map(s => s.text).join(' '),
    segments
  };
}

function walk(node, visit, seen) {
  if (!node || typeof node !== 'object') return;
  seen = seen || new Set();
  if (seen.has(node)) return;
  seen.add(node);
  visit(node);
  for (const v of Object.values(node)) walk(v, visit, seen);
}

function findCommentsContinuation(initialData) {
  let token = null;
  walk(initialData, node => {
    if (token) return;
    const item = node.continuationItemRenderer;
    if (item && JSON.stringify(item).includes('comments-section')) {
      const ep = item.continuationEndpoint || {};
      token = ((ep.continuationCommand || {}).token) || null;
    }
  });
  if (!token) {
    walk(initialData, node => {
      if (!token && node.continuationCommand && node.continuationCommand.request === 'CONTINUATION_REQUEST_TYPE_WATCH_NEXT') {
        token = node.continuationCommand.token;
      }
    });
  }
  return token;
}

function collectComments(payload, limit) {
  const comments = [];
  const seenIds = new Set();
  walk(payload, node => {
    if (comments.length >= limit) return;
    const c = node.commentRenderer;
    if (c && c.commentId && !seenIds.has(c.commentId)) {
      seenIds.add(c.commentId);
      const text = (((c.contentText || {}).runs) || []).map(r => r.text).join('') || (c.contentText || {}).simpleText || '';
      comments.push({
        id: c.commentId,
        author: ((c.authorText || {}).simpleText) || null,
        text,
        like_count: (c.voteCount || {}).simpleText || null,
        published: ((c.publishedTimeText || {}).runs || []).map(r => r.text).join('') || null,
        reply_count: c.replyCount || 0
      });
      return;
    }
    const p = node.commentEntityPayload;
    if (p && p.properties && p.properties.commentId && !seenIds.has(p.properties.commentId)) {
      seenIds.add(p.properties.commentId);
      comments.push({
        id: p.properties.commentId,
        author: ((p.author || {}).displayName) || null,
        text: ((p.properties.content || {}).content) || '',
        like_count: ((p.toolbar || {}).likeCountNotliked) || ((p.toolbar || {}).likeCountLiked) || null,
        published: p.properties.publishedTime || null,
        reply_count: Number(((p.toolbar || {}).replyCount) || 0) || 0
      });
    }
  });
  return comments;
}

async function fetchComments(html, initialData, limit) {
  const token = findCommentsContinuation(initialData);
  if (!token) throw new Error('No comments continuation found (comments may be disabled).');
  const keyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
  const verMatch = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/);
  if (!keyMatch) throw new Error('Innertube API key not present in watch page.');
  const body = {
    context: { client: { clientName: 'WEB', clientVersion: verMatch ? verMatch[1] : '2.20240101.00.00', hl: 'en', gl: 'US' } },
    continuation: token
  };
  const text = await fetchText('https://www.youtube.com/youtubei/v1/next?key=' + keyMatch[1] + '&prettyPrint=false', {
    method: 'POST',
    headers: Object.assign({}, HEADERS, { 'content-type': 'application/json' }),
    body: JSON.stringify(body)
  });
  return collectComments(JSON.parse(text), limit);
}

async function getCommentsAndStats(args) {
  const videoId = parseVideoId(args.video_id || args.url || args.videoId);
  const limit = Math.min(Math.max(parseInt(args.limit, 10) || 20, 1), 100);
  const { html, player, initialData } = await loadWatchPage(videoId);
  const d = player.videoDetails || {};
  const micro = ((player.microformat || {}).playerMicroformatRenderer) || {};
  let likeCount = null;
  walk(initialData, node => {
    if (likeCount) return;
    const b = node.segmentedLikeDislikeButtonViewModel || node.likeButtonViewModel;
    if (b) {
      const s = JSON.stringify(b);
      const m = s.match(/"accessibilityText":"([^"]*like[^"]*)"/i) || s.match(/"title":"([\d.,]+[KMB]?)"/);
      if (m) likeCount = m[1];
    }
  });
  const result = {
    video_id: videoId,
    url: 'https://www.youtube.com/watch?v=' + videoId,
    title: d.title || ((micro.title || {}).simpleText) || null,
    author: d.author || micro.ownerChannelName || null,
    channel_id: d.channelId || micro.externalChannelId || null,
    description: (d.shortDescription || '').slice(0, 2000) || null,
    view_count: d.viewCount ? Number(d.viewCount) : null,
    length_seconds: d.lengthSeconds ? Number(d.lengthSeconds) : null,
    is_live: Boolean(d.isLiveContent),
    publish_date: micro.publishDate || null,
    upload_date: micro.uploadDate || null,
    category: micro.category || null,
    keywords: d.keywords || [],
    like_count_text: likeCount,
    comments: []
  };
  try {
    result.comments = await fetchComments(html, initialData, limit);
    result.comment_count_returned = result.comments.length;
  } catch (e) {
    result.comments_error = String(e && e.message || e);
  }
  return result;
}

const TOOLS = [
  {
    name: 'get_youtube_transcript',
    description: 'Get the full transcript/captions of a YouTube video, with timestamps and available caption languages. Accepts a video URL or id; optional language code (e.g. en, zh-Hans, es). No API key required.',
    inputSchema: {
      type: 'object',
      properties: {
        video_id: { type: 'string', description: 'YouTube video URL (watch, youtu.be, shorts, embed) or 11-character video id.' },
        language: { type: 'string', description: 'Preferred caption language code, e.g. en, zh-Hans, es. Defaults to English when available.' }
      },
      required: ['video_id']
    }
  },
  {
    name: 'get_video_comments_and_stats',
    description: 'Get public stats for a YouTube video (title, author, views, length, publish date, keywords, like count when shown) plus top comments with author, text and like counts. No API key required.',
    inputSchema: {
      type: 'object',
      properties: {
        video_id: { type: 'string', description: 'YouTube video URL (watch, youtu.be, shorts, embed) or 11-character video id.' },
        limit: { type: 'integer', description: 'Maximum number of comments to return (1-100, default 20).', minimum: 1, maximum: 100 }
      },
      required: ['video_id']
    }
  }
];

async function callTool(name, args) {
  if (name === 'get_youtube_transcript') return getTranscript(args || {});
  if (name === 'get_video_comments_and_stats') return getCommentsAndStats(args || {});
  throw new Error('Unknown tool: ' + name);
}

async function handle(msg) {
  if (!msg || msg.id === undefined || msg.id === null) return null; // notification
  const reply = result => ({ jsonrpc: '2.0', id: msg.id, result });
  try {
    switch (msg.method) {
      case 'initialize':
        return reply({
          protocolVersion: (msg.params && msg.params.protocolVersion) || '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'yt-intel-mcp', version: VERSION }
        });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: TOOLS });
      case 'tools/call': {
        const params = msg.params || {};
        try {
          const data = await callTool(params.name, params.arguments);
          return reply({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] });
        } catch (e) {
          return reply({ content: [{ type: 'text', text: 'Error: ' + String(e && e.message || e) }], isError: true });
        }
      }
      default:
        return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found: ' + msg.method } };
    }
  } catch (e) {
    return { jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: String(e && e.message || e) } };
  }
}

const rl = readline.createInterface({ input: process.stdin });
let chain = Promise.resolve();
rl.on('line', line => {
  if (!line.trim()) return;
  chain = chain.then(async () => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const messages = Array.isArray(msg) ? msg : [msg];
    for (const m of messages) {
      const out = await handle(m);
      if (out) process.stdout.write(JSON.stringify(out) + '\n');
    }
  });
});
