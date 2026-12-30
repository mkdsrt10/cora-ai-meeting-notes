// First-run onboarding flow and permissions.
// Classic script sharing global scope with the other files in index.html (load order matters).

const ONBOARDING_STEPS = ['welcome', 'profile', 'meeting-types', 'people', 'permissions', 'models'];
let onboardingStepIndex = 0;
let onboardingSelectedMeetingTypes = new Set();
let onboardingPeople = [];
let onboardingSelectedWhisperModel = null;
let onboardingSelectedLiquidModel = null;

async function showOnboardingStep(index){
  onboardingStepIndex = index;
  const step = ONBOARDING_STEPS[index];
  // Match by data-step name, not DOM position — the DOM still holds a couple
  // of orphaned steps (api-key, the old identity step) that are no longer in
  // ONBOARDING_STEPS; positional indexing would show the wrong section for
  // every step after them.
  $$('.onboarding-step').forEach(el => el.hidden = el.dataset.step !== step);
  $('#onboardingSteps').innerHTML = ONBOARDING_STEPS.map((_, i) => `<span class="${i <= index ? 'done' : ''}"></span>`).join('');
  if(step === 'permissions') refreshPermissionStatus();
  if(step === 'meeting-types') loadOnboardingMeetingTypes();
  if(step === 'models') loadOnboardingModels();
  saveOnboardingProgress();
}

// Granting Screen Recording can mean restarting Cora in the middle of setup:
// keep the step and what was typed, so setup continues where it stopped.
const ONBOARDING_PROGRESS_KEY = 'cora.onboarding';
function saveOnboardingProgress(){
  try{
    localStorage.setItem(ONBOARDING_PROGRESS_KEY, JSON.stringify({
      step: ONBOARDING_STEPS[onboardingStepIndex],
      name: $('#onboardingName').value,
      profession: $('#onboardingProfession').value,
      meetingTypes: [...onboardingSelectedMeetingTypes],
      people: onboardingPeople,
    }));
  }catch(error){ /* storage may be off: setup starts from the first step */ }
}
function savedOnboardingProgress(){
  try{ return JSON.parse(localStorage.getItem(ONBOARDING_PROGRESS_KEY)) || {}; }catch(error){ return {}; }
}
function clearOnboardingProgress(){
  try{ localStorage.removeItem(ONBOARDING_PROGRESS_KEY); }catch(error){ /* storage may be off */ }
}

function renderMeetingTypesChecklist(meetingTypes){
  $('#onboardingMeetingTypes').innerHTML = meetingTypes.map(mt => `
    <label>
      <input type="checkbox" data-meeting-type-id="${esc(mt.id)}" ${onboardingSelectedMeetingTypes.has(mt.id) ? 'checked' : ''}>
      <span><span class="option-title">${esc(mt.name)}</span><small class="option-sub">${esc(mt.description)}</small></span>
    </label>
  `).join('');
  $$('#onboardingMeetingTypes input[type=checkbox]').forEach(input => {
    input.addEventListener('change', () => {
      const id = Number(input.dataset.meetingTypeId);
      if(input.checked) onboardingSelectedMeetingTypes.add(id); else onboardingSelectedMeetingTypes.delete(id);
    });
  });
}

async function loadOnboardingMeetingTypes(){
  try{
    const res = await api('/api/onboarding/meeting-types');
    if(onboardingSelectedMeetingTypes.size === 0) (res.selected || []).forEach(id => onboardingSelectedMeetingTypes.add(id));
    renderMeetingTypesChecklist(res.meeting_types || []);
  }catch(error){ toast(error.message, true); }
}

function renderOnboardingPeopleList(){
  $('#onboardingPeopleList').innerHTML = onboardingPeople.map((p, i) => `
    <div class="person-row">
      <strong>${esc(p.name)}</strong>
      <span class="muted">${esc(p.role || '')}</span>
      <span class="muted">${esc(p.relationship || '')}</span>
      <button type="button" class="person-remove" data-remove-person="${i}">&times;</button>
    </div>
  `).join('') || '<p class="muted" style="font-size:12px">No one added yet — optional, you can skip this.</p>';
  $$('[data-remove-person]').forEach(btn => btn.addEventListener('click', () => {
    onboardingPeople.splice(Number(btn.dataset.removePerson), 1);
    renderOnboardingPeopleList();
  }));
}

let onboardingRecommendation = null;

function onboardingIsLocalMode(){
  const mode = $('#onboardingProcessing [data-processing="mode"]')?.value;
  return !!mode && mode.startsWith('local');
}

// Whisper/Qwen lists only apply to local modes; the Gemini key only to Cloud.
function syncOnboardingLocalModels(){
  const local = onboardingIsLocalMode();
  $('#onboardingLocalModels').hidden = !local;
  const key = $('#onboardingCloudKey');
  if(key) key.hidden = local;
  $('#onboardingCloudConsent').hidden = local;
  syncOnboardingDownloadNote();
}

// What Finish setup will download, in GB, for the models now selected.
let onboardingModels = null;
function syncOnboardingDownloadNote(){
  const note = $('#onboardingDownloadNote');
  const pick = (options, id) => (options || []).find(o => o.id === id && !o.already_downloaded);
  const missing = onboardingModels && onboardingIsLocalMode()
    ? [pick(onboardingModels.whisper_options, onboardingSelectedWhisperModel), pick(onboardingModels.liquid_options, onboardingSelectedLiquidModel)].filter(Boolean) : [];
  const gb = missing.reduce((sum, o) => sum + (o.approx_size_gb || 0), 0);
  note.hidden = !missing.length;
  note.textContent = missing.length
    ? `When you finish, Cora downloads its speech and notes models${gb ? ` (about ${Math.max(1, Math.round(gb))} GB)` : ''} from Hugging Face. This happens once, in the background, and you can use Cora meanwhile.` : '';
}

// The three mode cards drive the (hidden) mode select of the shared controls.
function renderOnboardingModeCards(){
  const select = $('#onboardingProcessing [data-processing="mode"]');
  $('#onboardingModeCards').innerHTML = processingModeCards(onboardingRecommendation, select?.value);
  $$('#onboardingModeCards input[name="processingMode"]').forEach(input => input.addEventListener('change', () => chooseOnboardingMode(input.value)));
}

function chooseOnboardingMode(mode){
  const host = $('#onboardingProcessing');
  if(!host?.querySelector('[data-processing="mode"]')) return;
  if(confirmProcessingMode(mode, onboardingRecommendation)) applyProcessingMode(host, mode);
  renderOnboardingModeCards();
  syncOnboardingLocalModels();
}

async function loadOnboardingModels(){
  try{
    onboardingRecommendation = await loadProcessingControls('#onboardingProcessing', { embedded: true, preferRecommended: true });
    $('#onboardingLowRam').innerHTML = lowRamBanner(onboardingRecommendation);
    const modeField = $('#onboardingProcessing [data-processing="mode"]')?.closest('label');
    if(modeField) modeField.hidden = true;
    renderOnboardingModeCards();
    syncOnboardingLocalModels();
    const res = onboardingModels = await api('/api/onboarding/models');
    if(!onboardingSelectedWhisperModel) onboardingSelectedWhisperModel = (res.whisper_options || [])[0]?.id;
    if(!onboardingSelectedLiquidModel) onboardingSelectedLiquidModel = res.selected_liquid_model;
    const renderOptions = (containerId, options, selected, groupName) => {
      $(containerId).innerHTML = options.map(opt => `
        <label>
          <input type="radio" name="${groupName}" value="${esc(opt.id)}" ${opt.id === selected ? 'checked' : ''}>
          <span>
            <span class="option-title">${esc(opt.label)} ${opt.already_downloaded ? '· already on your Mac' : (opt.approx_size_gb ? `· ~${opt.approx_size_gb}GB` : '')}</span>
            <small class="option-sub">${esc(opt.tradeoff)}</small>
          </span>
        </label>
      `).join('');
    };
    renderOptions('#onboardingWhisperOptions', res.whisper_options || [], onboardingSelectedWhisperModel, 'whisperModel');
    renderOptions('#onboardingLiquidOptions', res.liquid_options || [], onboardingSelectedLiquidModel, 'liquidModel');
    $$('#onboardingWhisperOptions input').forEach(input => input.addEventListener('change', () => { onboardingSelectedWhisperModel = input.value; syncOnboardingDownloadNote(); }));
    $$('#onboardingLiquidOptions input').forEach(input => input.addEventListener('change', () => { onboardingSelectedLiquidModel = input.value; syncOnboardingDownloadNote(); }));
    syncOnboardingDownloadNote();
  }catch(error){ toast(error.message, true); }
}

$('#onboardingAddPerson')?.addEventListener('click', async () => {
  const name = $('#onboardingPersonName').value.trim();
  const role = $('#onboardingPersonTitle').value.trim();
  const relationship = $('#onboardingPersonRelationship').value;
  if(!name) return toast('Enter a name first', true);
  try{
    await api('/api/people/create', { method: 'POST', body: JSON.stringify({ name, role, relationship }) });
    onboardingPeople.push({ name, role, relationship });
    renderOnboardingPeopleList();
    $('#onboardingPersonName').value = '';
    $('#onboardingPersonTitle').value = '';
    $('#onboardingPersonRelationship').value = '';
  }catch(error){ toast(error.message, true); }
});

async function refreshPermissionStatus(){
  if(!window.electronAPI?.getPermissionStatus) return;
  const status = await window.electronAPI.getPermissionStatus();
  const paint = (el, value) => { el.textContent = value === 'granted' ? 'On' : 'Off'; el.className = 'stage-pill ' + (value === 'granted' ? 'coached' : 'needs_diarization'); };
  $('#permMicBtn').hidden = status.microphone === 'granted';
  $('#permScreenBtn').hidden = status.screen === 'granted';
  $('#permAccessibilityBtn').hidden = status.accessibility === 'granted';
  $('#permRestartHint').hidden = status.screen === 'granted' && status.accessibility === 'granted';
  paint($('#permMicStatus'), status.microphone);
  paint($('#permScreenStatus'), status.screen);
  if($('#permAccessibilityStatus')) paint($('#permAccessibilityStatus'), status.accessibility);
  // Microphone picker appears once mic access is granted; optional (unset = System default).
  const micField = $('#onboardingMicrophoneField');
  if(micField){
    micField.hidden = status.microphone !== 'granted';
    if(!micField.hidden) await loadMicrophonePicker('#onboardingMicrophone');
  }
}
wireMicrophonePicker('#onboardingMicrophone', '#onboardingMicrophoneRefresh');

async function openOnboarding(){
  $('#onboardingOverlay').style.display = 'flex';
  $('.app-shell').style.display = 'none';
  try{
    const status = await api('/api/onboarding/status');
    if(status.self_name) $('#onboardingName').value = status.self_name;
    if(status.profession) $('#onboardingProfession').value = status.profession;
    if(status.credentials) syncCredentialsUI('', status.credentials);
  }catch{}
  const saved = savedOnboardingProgress();
  if(saved.name) $('#onboardingName').value = saved.name;
  if(saved.profession) $('#onboardingProfession').value = saved.profession;
  (saved.meetingTypes || []).forEach(id => onboardingSelectedMeetingTypes.add(id));
  if(saved.people?.length) onboardingPeople = saved.people;
  renderOnboardingPeopleList();
  showOnboardingStep(Math.max(0, ONBOARDING_STEPS.indexOf(saved.step)));
}

function closeOnboarding(){
  $('#onboardingOverlay').style.display = 'none';
  $('.app-shell').style.display = '';
  load().catch(error=>toast(error.message,true));
  // The model picked during onboarding may not actually be downloaded yet —
  // surface the same download-with-progress prompt used on later launches
  // immediately, instead of waiting for the next app start (or a recording
  // silently triggering a blind download with no UI feedback).
  checkModelsOnStartup();
}

// Onboarding tabs
$('#tabVertex')?.addEventListener('click', () => {
  activeOnboardingProvider = 'vertex';
  $('#tabVertex').classList.add('active');
  $('#tabAiStudio').classList.remove('active');
  $('#vertexForm').style.display = 'block';
  $('#aiStudioForm').style.display = 'none';
});

$('#tabAiStudio')?.addEventListener('click', () => {
  activeOnboardingProvider = 'ai_studio';
  $('#tabAiStudio').classList.add('active');
  $('#tabVertex').classList.remove('active');
  $('#aiStudioForm').style.display = 'block';
  $('#vertexForm').style.display = 'none';
});

$('#vertexAuthType')?.addEventListener('change', () => toggleAuthTypeFields(''));
$('#btnTestCredentials')?.addEventListener('click', () => doTestCredentials(''));
$('#onboardingApiKeySave')?.addEventListener('click', () => {
  doSaveCredentials('', () => showOnboardingStep(ONBOARDING_STEPS.indexOf('permissions')));
});

// Modal tabs
$('#modalTabVertex')?.addEventListener('click', () => {
  activeModalProvider = 'vertex';
  $('#modalTabVertex').classList.add('active');
  $('#modalTabAiStudio').classList.remove('active');
  $('#modalVertexForm').style.display = 'block';
  $('#modalAiStudioForm').style.display = 'none';
});

$('#modalTabAiStudio')?.addEventListener('click', () => {
  activeModalProvider = 'ai_studio';
  $('#modalTabAiStudio').classList.add('active');
  $('#modalTabVertex').classList.remove('active');
  $('#modalAiStudioForm').style.display = 'block';
  $('#modalVertexForm').style.display = 'none';
});

$('#modalVertexAuthType')?.addEventListener('change', () => toggleAuthTypeFields('modal'));
$('#modalBtnTest')?.addEventListener('click', () => doTestCredentials('modal'));
$('#modalBtnSave')?.addEventListener('click', () => {
  doSaveCredentials('modal', () => setTimeout(closeCredentialsModal, 700));
});

$('#onboardingCloudKeyBtn')?.addEventListener('click', () => openCredentialsModal());
$('#closeCredentialsModal')?.addEventListener('click', closeCredentialsModal);
$('#credentialsModal')?.addEventListener('click', (e) => {
  if (e.target.id === 'credentialsModal') closeCredentialsModal();
});

$$('[data-onboarding-next]').forEach(btn => btn.addEventListener('click', () => showOnboardingStep(Math.min(onboardingStepIndex + 1, ONBOARDING_STEPS.length - 1))));
$$('[data-onboarding-back]').forEach(btn => btn.addEventListener('click', () => showOnboardingStep(Math.max(onboardingStepIndex - 1, 0))));

$('#permMicBtn')?.addEventListener('click', async () => { await window.electronAPI?.requestMicrophoneAccess(); refreshPermissionStatus(); });
$('#permScreenBtn')?.addEventListener('click', () => window.electronAPI?.openScreenRecordingSettings());
$('#permAccessibilityBtn')?.addEventListener('click', () => window.electronAPI?.openAccessibilitySettings());
$('#permRecheckBtn')?.addEventListener('click', refreshPermissionStatus);
// Coming back from System Settings updates the list without "Check again".
window.addEventListener('focus', () => {
  if($('#onboardingOverlay')?.style.display === 'flex' && ONBOARDING_STEPS[onboardingStepIndex] === 'permissions') refreshPermissionStatus();
});

async function saveSetting(key, value){
  await api('/api/settings', { method: 'POST', body: JSON.stringify({ key, value }) });
  trackSettingChanged(key, value);
}

$('#onboardingFinish')?.addEventListener('click', async () => {
  const name = $('#onboardingName').value.trim();
  const profession = $('#onboardingProfession').value.trim();
  try{
    if(name) await api('/api/onboarding/name', { method: 'POST', body: JSON.stringify({ name }) });
    if(profession) await saveSetting('profession', profession);
    await saveSetting('meeting_types', [...onboardingSelectedMeetingTypes]);
    if(onboardingIsLocalMode()){
      if(onboardingSelectedWhisperModel) await saveSetting('whisper_model_choice', onboardingSelectedWhisperModel);
      if(onboardingSelectedLiquidModel) await saveSetting('liquid_model', onboardingSelectedLiquidModel);
    }
    await saveSetting('retain_audio', $('#onboardingRetainAudio').checked);
    const processingMode = $('#onboardingProcessing [data-processing="mode"]')?.value || null;
    await saveProcessingControls("#onboardingProcessing");
    await api('/api/onboarding/complete', { method: 'POST', body: '{}' });
    track('onboarding_completed', { processing_mode: processingMode });
    clearOnboardingProgress();
    // Not awaited to the end: the server downloads in the background and Home shows progress.
    await downloadMissingModels().catch(error => console.error('Model download did not start:', error));
    // Setup lives in the classic page; the new look is the default once it is done.
    const shell = await api('/api/settings?key=ui_shell').catch(() => ({}));
    if(shell.value === 'v2'){ location.assign('/v2/'); return; }
    closeOnboarding();
    maybeShowTour();  // tour.js
  }catch(error){ toast(error.message, true); }
});
