// Run the actual stdio MCP server against an isolated loopback bridge.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'kha-mic-'));
let mode = 'deny';
const calls = [];
const bridge = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/policy') {
    res.end(JSON.stringify({ok:true, permissions:{microphone:mode}}));
    return;
  }
  calls.push(Object.fromEntries(url.searchParams));
  res.end('{"ok":true}');
});
bridge.listen(0, '127.0.0.1', async () => {
  fs.writeFileSync(path.join(tmp,'screenshot.port'), String(bridge.address().port));
  fs.writeFileSync(path.join(tmp,'screenshot.token'), 'test');
  const child = spawn(process.execPath, ['knhplus-mcp/server.mjs'], {
    env: {...process.env, KOKONA_APP_RUN:tmp}, stdio:['pipe','pipe','inherit']
  });
  const lines = require('node:readline').createInterface({input:child.stdout});
  let id = 0;
  async function call(args) {
    const next = once(lines,'line');
    child.stdin.write(JSON.stringify({jsonrpc:'2.0', id:++id, method:'tools/call',
      params:{name:'android_record_audio', arguments:args}})+'\n');
    return JSON.parse((await next)[0]);
  }
  try {
    const denied = await call({seconds:90});
    assert.ok(denied.error || denied.result.isError);
    assert.equal(calls.length, 0);
    mode = 'allow';
    await call({seconds:90});
    await call({});
    await call({op:'stop'});
    assert.deepEqual(calls.map(c=>[c.action,c.capability,c.op,c.seconds]), [
      ['record_audio','microphone','start','90'],
      ['record_audio','microphone','start','0'],
      ['record_audio','microphone','stop','0']
    ]);
    console.log('Microphone policy and duration routing OK');
  } finally {
    child.kill();
    bridge.close();
    fs.rmSync(tmp,{recursive:true});
  }
});
