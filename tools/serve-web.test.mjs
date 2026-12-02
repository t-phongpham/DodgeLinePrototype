import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('Local Web host serves music MIME, byte ranges, HEAD and invalid ranges', async () => {
  const tempRoot = path.resolve(tmpdir());
  const fixture = mkdtempSync(path.join(tempRoot, 'dl-audio-http-'));
  writeFileSync(path.join(fixture, 'music.mp3'), '0123456789');
  writeFileSync(path.join(fixture, 'music.ogg'), '0123456789');
  const server = spawn(process.execPath, ['tools/serve-web.mjs', '--root', fixture, '--port', '0'], { windowsHide: true });
  try {
    const url = await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(new Error('Server startup timed out')), 10000);
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.stdout.on('data', chunk => {
        output += chunk;
        const match = output.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) { clearTimeout(timer); resolve(match[0] + '/music.mp3'); }
      });
    });
    const full = await fetch(url);
    assert.equal(full.status, 200); assert.equal(full.headers.get('content-type'), 'audio/mpeg');
    assert.equal(await full.text(), '0123456789');
    const ogg = await fetch(url.replace('music.mp3', 'music.ogg'), { headers: { Range: 'bytes=2-5' } });
    assert.equal(ogg.status, 206); assert.equal(ogg.headers.get('content-type'), 'audio/ogg');
    assert.equal(await ogg.text(), '2345');
    const head = await fetch(url, { method: 'HEAD' });
    assert.equal(head.headers.get('content-length'), '10'); assert.equal(await head.text(), '');
    for (const [range, content, span] of [['bytes=2-5', '2345', '2-5'], ['bytes=7-', '789', '7-9'], ['bytes=-3', '789', '7-9']]) {
      const part = await fetch(url, { headers: { Range: range } });
      assert.equal(part.status, 206); assert.equal(part.headers.get('content-range'), `bytes ${span}/10`);
      assert.equal(await part.text(), content);
    }
    for (const range of ['bytes=10-', 'bytes=5-2', 'bytes=0-1,3-4', 'bytes=-0']) {
      const invalid = await fetch(url, { headers: { Range: range } });
      assert.equal(invalid.status, 416); assert.equal(invalid.headers.get('content-range'), 'bytes */10');
    }
  } finally {
    const exited = new Promise(resolve => server.once('exit', resolve));
    server.kill(); await exited;
    if (path.dirname(fixture) === tempRoot && path.basename(fixture).startsWith('dl-audio-http-')) rmSync(fixture, { recursive: true });
  }
});
