# yt-intel-mcp

YouTube transcript, comments and stats MCP server. Free remote, no key.

[![Glama](https://glama.ai/mcp/servers/binbin7418-dotcom/yt-intel-mcp/badge)](https://glama.ai/mcp/servers/binbin7418-dotcom/yt-intel-mcp)

## Tools

- `get_youtube_transcript` — Get a YouTube video transcript.
- `get_video_comments_and_stats` — Get video comments and statistics.

Free tier: 5 calls/day. See the remote endpoint for upgrade options.

## Remote (Streamable HTTP)

`https://newkwlab.com/yt-intel/mcp`

```json
{ "mcpServers": { "yt-intel": { "url": "https://newkwlab.com/yt-intel/mcp" } } }
```

## Local (stdio via npm)

```json
{ "mcpServers": { "yt-intel": { "command": "npx", "args": ["-y", "yt-intel-mcp"] } } }
```

The npm package is a thin stdio wrapper that forwards JSON-RPC to the hosted remote endpoint. Optional environment variables: `YT_INTEL_API_KEY` (or `NEWKWLAB_API_KEY`) for authenticated access, `YT_INTEL_MCP_URL` to override the endpoint.

## License

MIT
