#!/usr/bin/env node
'use strict';

// BlitzHash Launch-Ready Check MCP server (stdio, newline-delimited JSON-RPC).
// Usage: blitzhash-launch-ready-mcp   (configured in your editor's MCP settings)

const readline = require('readline');
const { handleMessage } = require('../src/mcp');

const rl = readline.createInterface({ input: process.stdin, terminal: false });

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    process.stdout.write(
      JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n'
    );
    return;
  }
  try {
    const response = await handleMessage(msg);
    if (response) process.stdout.write(JSON.stringify(response) + '\n');
  } catch (err) {
    if (msg && msg.id !== undefined && msg.id !== null) {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: -32603, message: String((err && err.message) || err) },
        }) + '\n'
      );
    }
  }
});
