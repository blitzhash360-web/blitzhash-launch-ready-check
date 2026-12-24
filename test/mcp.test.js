'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { handleMessage, TOOLS, OFFERS } = require('../src/mcp');

describe('MCP server', () => {
  it('initializes with server info', async () => {
    const res = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    assert.equal(res.result.serverInfo.name, 'blitzhash-launch-ready-check');
    assert.ok(res.result.capabilities.tools);
  });

  it('lists the three tools with schemas', async () => {
    const res = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const names = res.result.tools.map((t) => t.name);
    assert.deepEqual(names, ['scan_launch_readiness', 'explain_finding', 'blitzhash_offers']);
    for (const tool of TOOLS) assert.equal(tool.inputSchema.type, 'object');
  });

  it('returns published offers with correct prices', async () => {
    const res = await handleMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'blitzhash_offers', arguments: {} },
    });
    const text = res.result.content[0].text;
    assert.match(text, /\$299/);
    assert.match(text, /from \$750/);
    assert.equal(OFFERS.offers.length, 6);
  });

  it('explains a finding category and rejects unknown ones', async () => {
    const ok = await handleMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'explain_finding', arguments: { category: 'secrets' } },
    });
    assert.match(ok.result.content[0].text, /rotate/i);
    const bad = await handleMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'explain_finding', arguments: { category: 'nope' } },
    });
    assert.equal(bad.result.isError, true);
  });

  it('scan without url is an error, unknown method is -32601, notifications get no reply', async () => {
    const noUrl = await handleMessage({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'scan_launch_readiness', arguments: {} },
    });
    assert.equal(noUrl.result.isError, true);
    const unknown = await handleMessage({ jsonrpc: '2.0', id: 7, method: 'nope/nope' });
    assert.equal(unknown.error.code, -32601);
    const notif = await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(notif, null);
  });
});
