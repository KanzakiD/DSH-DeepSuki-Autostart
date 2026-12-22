import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { downloadTo } from '../lib/release.js';

const payload = Buffer.alloc(96 * 1024);
for (let i = 0; i < payload.length; i++) payload[i] = (i * 31 + 7) & 0xff;

async function serve(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/asset.zip`,
    close() { server.closeAllConnections?.(); return new Promise((resolve) => server.close(resolve)); },
  };
}

function tempDestination() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-deepsuki-download-'));
  return { dir, dest: join(dir, 'asset.zip'), cleanup() { rmSync(dir, { recursive: true, force: true }); } };
}

test('downloadTo retries a reset connection and resumes with a Range request', async () => {
  const target = tempDestination();
  const ranges = [];
  const { url, close } = await serve((req, res) => {
    ranges.push(req.headers.range || '');
    const start = Number(/^bytes=(\d+)-$/.exec(req.headers.range || '')?.[1] || 0);
    if (start === 0) {
      res.writeHead(200, { 'Content-Length': payload.length });
      res.write(payload.subarray(0, 32768));
      setTimeout(() => res.socket.destroy(), 15);
      return;
    }
    res.writeHead(206, {
      'Content-Length': payload.length - start,
      'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}`,
    });
    res.end(payload.subarray(start));
  });
  try {
    const result = await downloadTo(url, target.dest, null, { expectedSize: payload.length, retryDelayMs: 5, idleTimeoutMs: 500 });
    assert.deepEqual(result, { received: payload.length, total: payload.length });
    assert.deepEqual(readFileSync(target.dest), payload);
    assert.equal(existsSync(`${target.dest}.part`), false);
    assert.equal(ranges.length, 2);
    assert.match(ranges[1], /^bytes=[1-9]\d*-$/);
  } finally {
    await close();
    target.cleanup();
  }
});

test('downloadTo recovers from an idle timeout without losing completed bytes', async () => {
  const target = tempDestination();
  const ranges = [];
  const { url, close } = await serve((req, res) => {
    ranges.push(req.headers.range || '');
    const start = Number(/^bytes=(\d+)-$/.exec(req.headers.range || '')?.[1] || 0);
    if (start === 0) {
      res.writeHead(200, { 'Content-Length': payload.length });
      res.write(payload.subarray(0, 24576));
      return;
    }
    res.writeHead(206, {
      'Content-Length': payload.length - start,
      'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}`,
    });
    res.end(payload.subarray(start));
  });
  try {
    const result = await downloadTo(url, target.dest, null, { expectedSize: payload.length, retryDelayMs: 5, idleTimeoutMs: 120 });
    assert.deepEqual(result, { received: payload.length, total: payload.length });
    assert.deepEqual(readFileSync(target.dest), payload);
    assert.equal(ranges.length, 2);
    assert.match(ranges[1], /^bytes=[1-9]\d*-$/);
  } finally {
    await close();
    target.cleanup();
  }
});

test('downloadTo restarts cleanly when the server ignores Range on retry', async () => {
  const target = tempDestination();
  let requests = 0;
  const { url, close } = await serve((req, res) => {
    requests += 1;
    res.writeHead(200, { 'Content-Length': payload.length });
    if (requests === 1) {
      res.write(payload.subarray(0, 16384));
      setTimeout(() => res.socket.destroy(), 15);
      return;
    }
    res.end(payload);
  });
  try {
    const result = await downloadTo(url, target.dest, null, { expectedSize: payload.length, retryDelayMs: 5, idleTimeoutMs: 500 });
    assert.equal(result.received, payload.length);
    assert.deepEqual(readFileSync(target.dest), payload);
    assert.equal(requests, 2);
  } finally {
    await close();
    target.cleanup();
  }
});

test('downloadTo does not retry a permanent HTTP error', async () => {
  const target = tempDestination();
  let requests = 0;
  const { url, close } = await serve((req, res) => { requests += 1; res.writeHead(404); res.end('missing'); });
  try {
    await assert.rejects(() => downloadTo(url, target.dest, null, { retryDelayMs: 5 }), /下载失败 HTTP 404/);
    assert.equal(requests, 1);
    assert.equal(existsSync(target.dest), false);
  } finally {
    await close();
    target.cleanup();
  }
});
