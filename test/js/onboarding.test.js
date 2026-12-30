// First-run setup: permission states in plain words, the download note, the
// Cloud consent, and picking up after the restart Screen Recording can need.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, text } = require('./v2-dom');

const MODELS = {
  whisper_options: [{ id: 'org/speech', label: 'Speech', approx_size_gb: 0.5, already_downloaded: false }],
  liquid_options: [{ id: 'org/notes', label: 'Notes', approx_size_gb: 2.3, already_downloaded: false }],
  selected_liquid_model: 'org/notes',
};
const PROCESSING = { preferences: { mode: 'local_light', provider: 'local_mlx', transcription: 'local', model: '' }, templates: [], hardware: {},
  recommendation: { recommended_mode: 'local_light', modes: { local_light: { level: 'recommended' }, local_thorough: { level: 'ok' }, cloud: { level: 'ok' } } } };

async function open({ screen = 'denied', saved, extra = {} } = {}) {
  const status = { microphone: 'granted', screen, accessibility: 'not-determined' };
  const p = loadPage('index.html', {
    replies: { '/api/onboarding/status': { complete: false }, '/api/onboarding/models': MODELS, '/api/processing': PROCESSING,
      '/api/models/status': { whisper: { model_id: 'org/speech', ready: false, engine: 'local' }, liquid: { model_id: 'org/notes', ready: false } }, ...extra },
    before: (c) => {
      if (saved) c.localStorage.setItem('cora.onboarding', JSON.stringify(saved));
      c.electronAPI = new Proxy({ getPermissionStatus: async () => status }, { get: (t, k) => t[k] || (async () => null) });
      c.window.electronAPI = c.electronAPI;
    },
  });
  await p.flush();
  return { p, status };
}

test('permissions read On or Off, granted ones lose their button, and focus refreshes them', async () => {
  const { p, status } = await open();
  p.run("openOnboarding()"); await p.flush();
  p.run("showOnboardingStep(ONBOARDING_STEPS.indexOf('permissions'))"); await p.flush();
  assert.equal(text(p.$('#permMicStatus')), 'On');
  assert.equal(p.$('#permMicBtn').hidden, true);
  assert.equal(text(p.$('#permScreenStatus')), 'Off');
  assert.equal(p.$('#permRestartHint').hidden, false);
  status.screen = status.accessibility = 'granted';
  (p.doc.defaultView._listeners.focus || []).forEach((fn) => fn()); await p.flush();
  assert.equal(text(p.$('#permScreenStatus')), 'On');
  assert.equal(p.$('#permRestartHint').hidden, true);
});

test('setup continues at the saved step with what was typed', async () => {
  const { p } = await open({ saved: { step: 'permissions', name: 'Alex Rivera', profession: 'Designer', meetingTypes: [1], people: [] } });
  p.run("openOnboarding()"); await p.flush();
  assert.equal(p.$('[data-step="permissions"]').hidden, false);
  assert.equal(p.$('#onboardingName').value, 'Alex Rivera');
});

test('the last step says what will download, or asks consent for Cloud', async () => {
  const { p } = await open();
  p.run("showOnboardingStep(ONBOARDING_STEPS.indexOf('models'))"); await p.flush();
  assert.match(text(p.$('#onboardingDownloadNote')), /about 3 GB/);
  assert.equal(p.$('#onboardingCloudConsent').hidden, true);
  p.run("chooseOnboardingMode('cloud')"); await p.flush();
  assert.equal(p.$('#onboardingDownloadNote').hidden, true);
  assert.equal(p.$('#onboardingCloudConsent').hidden, false);
});

test('Finish setup starts the missing downloads and forgets the saved progress', async () => {
  const { p } = await open({ saved: { step: 'models', name: 'Alex Rivera' }, extra: { '/api/settings': { value: 'v2' } } });
  p.run("openOnboarding()"); await p.flush();
  await p.click('#onboardingFinish');
  const posts = p.posts().map((c) => c.url);
  assert.ok(posts.indexOf('/api/onboarding/complete') < posts.indexOf('/api/models/download'));
  assert.deepEqual(p.posts().filter((c) => c.url === '/api/models/download').map((c) => c.body.id), ['org/speech', 'org/notes']);
  assert.equal(p.context.localStorage.getItem('cora.onboarding'), null);
});
