// First-run model download, under the top bar: which on-device models are
// still missing, progress while they download, and a button to start or retry.
// Classic script sharing global scope with the other v2 files.

const MODEL_NOTICE_POLL_MS = 1500;
let modelNoticeWasMissing = false;

function drawModelNotice({ title, detail = '', percent = null, button = '' }){
  $('#modelNotice').hidden = false;
  $('#modelNoticeTitle').textContent = title;
  $('#modelNoticeText').textContent = detail;
  $('#modelNoticeBar').hidden = percent === null;
  $('#modelNoticeBar i').style.width = `${percent || 0}%`;
  $('#modelNoticeBtn').hidden = !button;
  $('#modelNoticeBtn').textContent = button;
}

async function refreshModelNotice(){
  let missing, jobs;
  try{
    missing = await missingModels();
    jobs = await Promise.all(missing.map(m => api(`/api/models/download-status?id=${encodeURIComponent(m.id)}`)));
  }catch(error){ console.error('Model status check failed:', error); return; }
  if(!missing.length){
    if(!modelNoticeWasMissing){ $('#modelNotice').hidden = true; return; }
    modelNoticeWasMissing = false;
    drawModelNotice({ title: 'Cora is ready.', detail: 'The models are on your Mac.' });
    setTimeout(refreshModelNotice, 8000);
    return;
  }
  modelNoticeWasMissing = true;
  if(jobs.some(j => j.state === 'downloading')){
    const sum = key => jobs.reduce((n, j) => n + (j[key] || 0), 0);
    const [got, total] = [sum('downloaded_bytes'), sum('total_bytes')];
    // A size is unknown until Hugging Face answers for every model.
    const known = jobs.every(j => j.total_bytes);
    drawModelNotice({
      title: 'Downloading models, once.',
      detail: `${known ? `${fmtBytes(got)} of ${fmtBytes(total)}. ` : ''}You can record now; notes are written when this is done.`,
      percent: known ? Math.min(100, Math.round(100 * got / total)) : null,
    });
    setTimeout(refreshModelNotice, MODEL_NOTICE_POLL_MS);
  } else if(jobs.some(j => j.state === 'error')){
    drawModelNotice({ title: 'The model download stopped.', detail: 'Check your internet connection and free disk space (about 3 GB).', button: 'Try again' });
  } else {
    drawModelNotice({ title: 'Cora needs its models to write notes.', detail: 'One download of up to 3 GB, kept on your Mac.', button: 'Download now' });
  }
}

$('#modelNoticeBtn').addEventListener('click', async () => {
  $('#modelNoticeBtn').hidden = true;
  try{ await downloadMissingModels(); }catch(error){ toast(error.message, true); }
  refreshModelNotice();
});
