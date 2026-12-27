> **Free Chrome Extension:** https://chromewebstore.google.com/detail/shopify-product-exporter/innpfdkhcoajoddbehlipcjjogfdhhfp · **$9 trial:** https://newkwlab.com/go/competitor-trial

# yt-intel-mcp

YouTube transcript, comments and stats MCP server. Local implementation, no API key.

[![Glama](https://glama.ai/mcp/servers/binbin7418-dotcom/yt-intel-mcp/badge)](https://glama.ai/mcp/servers/binbin7418-dotcom/yt-intel-mcp)

## Tools

- `get_youtube_transcript` — Full transcript/captions of a video with timestamps and available caption languages. Arguments: `video_id` (watch/youtu.be/shorts/embed URL or 11-character id), optional `language` (e.g. `en`, `zh-Hans`, `es`).
- `get_video_comments_and_stats` — Public stats (title, author, views, length, publish date, keywords, like count when shown) plus top comments. Arguments: `video_id`, optional `limit` (1–100, default 20).

## Local (stdio via npm)

```json
{ "mcpServers": { "yt-intel": { "command": "npx", "args": ["-y", "yt-intel-mcp"] } } }
```

The npm package is a self-contained Node.js (>=18) stdio MCP server with no dependencies. It fetches public YouTube watch pages and caption tracks directly from your machine; no API key, account, or hosted proxy is required.

## Remote (Streamable HTTP)

A hosted endpoint is also available at `https://newkwlab.com/yt-intel/mcp` (free tier: 5 calls/day).

```json
{ "mcpServers": { "yt-intel": { "url": "https://newkwlab.com/yt-intel/mcp" } } }
```

## License

MIT
