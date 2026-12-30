// First-run model download on Home: a missing model is offered, progress is
// shown while it downloads, a failure can be retried, and Cloud or lockdown
// never asks for one.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, text } = require('./v2-dom');

const SPEECH = 'mlx-community/whisper-small-mlx';
const NOTES = 'mlx-community/Qwen3-4B-Instruct-2507-4bit';

async function open({ speech = false, notes = false, engine = 'local', provider = 'local_mlx', lockdown = false, speechId = SPEECH, jobs = {} } = {}) {
  const state = { speech, notes, jobs };
  const p = loadPage('v2/index.html', { replies: {
    '/api/models/status': () => ({ whisper: { model_id: speechId, ready: state.speech, engine, lockdown }, liquid: { model_id: NOTES, ready: state.notes } }),
    '/api/processing': { preferences: { provider, transcription: engine, model: '' } },
    '/api/models/download-status': (url) => state.jobs[decodeURIComponent(url.split('id=')[1])] || { state: 'idle' },
    'POST /api/models/download': (url, body) => { state.jobs[body.id] = { state: 'downloading', downloaded_bytes: 0, total_bytes: 0 }; return state.jobs[body.id]; },
  } });
  await p.flush();
  return { p, state, downloads: () => p.posts().filter((c) => c.url === '/api/models/download').map((c) => c.body.id) };
}

test('missing models are offered, and Download now starts both', async () => {
  const { p, downloads } = await open();
  assert.equal(p.$('#modelNotice').hidden, false);
  assert.match(text(p.$('#modelNoticeTitle')), /needs its models/);
  assert.deepEqual(downloads(), [], 'nothing downloads before the click');
  await p.click('#modelNoticeBtn');
  assert.deepEqual(downloads(), [SPEECH, NOTES]);
  assert.match(text(p.$('#modelNoticeTitle')), /Downloading models/);
  assert.equal(p.$('#modelNoticeBtn').hidden, true);
});

test('progress adds up both downloads, then says Cora is ready and goes away', async () => {
  const { p, state } = await open({ jobs: {
    [SPEECH]: { state: 'downloading', downloaded_bytes: 250e6, total_bytes: 500e6 },
    [NOTES]: { state: 'downloading', downloaded_bytes: 750e6, total_bytes: 1500e6 },
  } });
  assert.equal(p.$('#modelNoticeBar').hidden, false);
  assert.equal(p.$('#modelNoticeBar i').style.width, '50%');
  state.speech = state.notes = true;
  await p.runTimers();
  assert.equal(text(p.$('#modelNoticeTitle')), 'Cora is ready.');
  await p.runTimers();
  assert.equal(p.$('#modelNotice').hidden, true);
});

test('a failed download can be tried again', async () => {
  const { p, downloads } = await open({ speech: true, jobs: { [NOTES]: { state: 'error', error: 'offline' } } });
  assert.match(text(p.$('#modelNotice')), /download stopped/);
  assert.equal(text(p.$('#modelNoticeBtn')), 'Try again');
  await p.click('#modelNoticeBtn');
  assert.deepEqual(downloads(), [NOTES]);
});

test('no notice when nothing is missing, for Cloud, under lockdown, or for a local folder', async () => {
  for (const opts of [{ speech: true, notes: true }, { engine: 'gemini', provider: 'gemini' }, { lockdown: true }, { speechId: '/Users/me/whisper', notes: true }]) {
    const { p } = await open(opts);
    assert.equal(p.$('#modelNotice').hidden, true, JSON.stringify(opts));
  }
});
