# Phase 5 — WebSockets + Real-Time Streaming

## 1. Core Concepts
- **WebSocket Upgrade**: Starts as HTTP `GET` with `Upgrade: websocket`, replies `101 Switching Protocols`, and keeps the TCP connection open bi-directionally.
- **Backpressure**: Checking `ws.bufferedAmount` prevents slow clients from exhausting server memory; interim (`isFinal: false`) chunks are dropped when a client's buffer exceeds 64KB.

## 2. What We Built
- [apps/streaming-gateway/src/index.ts](file:///Users/deepakmardi/dev/motivecho/apps/streaming-gateway/src/index.ts) — WebSocket server on port `4001` grouping clients by `meetingId`, subscribing to NATS `transcript.chunk`, and broadcasting with backpressure protection.
