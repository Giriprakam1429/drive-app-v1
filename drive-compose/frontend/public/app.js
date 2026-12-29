const $ = (id) => document.getElementById(id);
let signup = false;
let files = [];
let current = null; // file being downloaded

async function api(url, options = {}) {
  if (options.json) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(options.json);
  }
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/api/auth/')) showAuth();
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

// ---- Login / signup ----
for (const rule of PASSWORD_RULES) {
  const li = document.createElement('li');
  li.id = 'rule-' + rule.id;
  li.textContent = rule.label;
  $('rules').append(li);
}
const updateTicks = () => PASSWORD_RULES.forEach((r) =>
  $('rule-' + r.id).classList.toggle('ok', r.test($('password').value)));
$('password').addEventListener('input', updateTicks);

$('switch').onclick = () => {
  signup = !signup;
  $('authTitle').textContent = $('authButton').textContent = signup ? 'Create account' : 'Log in';
  $('switchText').textContent = signup ? 'Already have an account?' : "Don't have an account?";
  $('switch').textContent = signup ? 'Log in' : 'Create account';
  $('password').autocomplete = signup ? 'new-password' : 'current-password';
  $('rules').hidden = !signup;
  $('authError').textContent = '';
  updateTicks();
};

$('authForm').onsubmit = async (e) => {
  e.preventDefault();
  $('authError').textContent = '';
  try {
    const user = await api('/api/auth/' + (signup ? 'signup' : 'login'),
      { method: 'POST', json: { email: $('email').value, password: $('password').value } });
    $('authForm').reset();
    showDrive(user);
  } catch (err) { $('authError').textContent = err.message; }
};

function showAuth() {
  if ($('dialog').open) $('dialog').close();
  $('drive').hidden = true;
  $('auth').hidden = false;
}
async function showDrive(user) {
  $('auth').hidden = true;
  $('drive').hidden = false;
  $('who').textContent = user.email;
  await refresh();
}
$('logout').onclick = async () => {
  await api('/api/auth/logout', { method: 'POST' });
  location.reload();
};

// ---- Files ----
const size = (b) => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB';

async function refresh() {
  files = await api('/api/files');
  render();
}
function render() {
  const q = $('search').value.toLowerCase();
  const shown = files.filter((f) => f.name.toLowerCase().includes(q));
  $('list').replaceChildren(...shown.map((f) => {
    const tr = document.createElement('tr');
    for (const text of [f.name, size(f.size), new Date(f.created_at).toLocaleDateString()]) {
      tr.insertCell().textContent = text;
    }
    const actions = tr.insertCell();
    const download = Object.assign(document.createElement('button'), { textContent: 'Download' });
    download.onclick = () => openDownload(f);
    const remove = Object.assign(document.createElement('button'), { textContent: 'Delete' });
    remove.onclick = async () => {
      if (!confirm(`Delete ${f.name}?`)) return;
      try { await api('/api/files/' + f.id, { method: 'DELETE' }); await refresh(); }
      catch (err) { $('status').textContent = err.message; }
    };
    actions.append(download, ' ', remove);
    return tr;
  }));
  $('empty').hidden = shown.length > 0;
  $('empty').textContent = files.length ? 'No matching files.' : 'No files yet.';
}
$('search').oninput = render;

async function uploadFiles(list) {
  const failed = [];
  for (const file of list) {
    $('status').textContent = `Uploading ${file.name}...`;
    const body = new FormData();
    body.append('file', file);
    try { await api('/api/files', { method: 'POST', body }); }
    catch (err) { failed.push(`${file.name}: ${err.message}`); }
  }
  $('status').textContent = failed.join('; ') || 'Upload complete';
  await refresh();
}
$('file').onchange = async (e) => { await uploadFiles([...e.target.files]); e.target.value = ''; };
const zone = $('dropzone');
zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('drag'); };
zone.ondragleave = () => zone.classList.remove('drag');
zone.ondrop = (e) => { e.preventDefault(); zone.classList.remove('drag'); uploadFiles([...e.dataTransfer.files]); };

// ---- Download (password check, plus OTP when enabled) ----
function resetDialog() {
  $('step1').reset(); $('step2').reset();
  $('step1').hidden = false; $('step2').hidden = true;
  $('dError').textContent = '';
}
function openDownload(file) {
  current = file;
  resetDialog();
  $('fileName').textContent = file.name;
  $('dialog').showModal();
}
$('close').onclick = () => $('dialog').close();
$('again').onclick = resetDialog;

async function submit(form, action) {
  const button = form.querySelector('button');
  button.disabled = true;
  $('dError').textContent = '';
  try { await action(); }
  catch (err) { $('dError').textContent = err.message; }
  finally { button.disabled = false; }
}
$('step1').onsubmit = (e) => {
  e.preventDefault();
  submit($('step1'), async () => {
    const { url } = await api(`/api/files/${current.id}/otp`,
      { method: 'POST', json: { email: $('dEmail').value, password: $('dPassword').value } });
    if (url) { // OTP is switched off on the server
      $('dialog').close();
      location.href = url;
      return;
    }
    $('step1').hidden = true;
    $('step2').hidden = false;
    $('otp').focus();
  });
};
$('step2').onsubmit = (e) => {
  e.preventDefault();
  submit($('step2'), async () => {
    const { url } = await api(`/api/files/${current.id}/verify`, { method: 'POST', json: { otp: $('otp').value } });
    $('dialog').close();
    location.href = url;
  });
};

api('/api/auth/me').then(showDrive).catch(showAuth);
