const $ = id => document.getElementById(id);
const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

const config = window.MOON_SUPABASE_CONFIG || {};
const configured = Boolean(
  config.url &&
  config.anonKey &&
  !config.url.includes('YOUR-PROJECT-REF') &&
  !config.anonKey.includes('YOUR_SUPABASE')
);

let supabaseClient = null;
let data = [];
let selected = -1;
let images = [];
let links = [];
let downloads = [];
let activeFactorId = null;

function setAuthStatus(message, isError = false) {
  const status = $('auth-status');
  status.textContent = message || '';
  status.classList.toggle('error', Boolean(isError));
}

function setSaveStatus(message, isError = false) {
  const status = $('save-status');
  status.textContent = message || '';
  status.classList.toggle('error', Boolean(isError));
}

function setBusy(buttonId, busy, busyText) {
  const button = $(buttonId);
  if (!button) return;
  if (busy) {
    button.dataset.originalText = button.textContent;
    button.textContent = busyText || 'Please wait…';
    button.disabled = true;
  } else {
    button.textContent = button.dataset.originalText || button.textContent;
    button.disabled = false;
  }
}

function showOnlyAuthStep(step) {
  $('login-form').hidden = step !== 'login';
  $('mfa-form').hidden = step !== 'mfa';
  $('enroll-panel').hidden = step !== 'enroll';
  $('invite-password-panel').hidden = step !== 'invite-password';
}

function lockAdmin(message) {
  $('admin-app').hidden = true;
  $('auth-gate').hidden = false;
  $('logout-admin').hidden = true;
  showOnlyAuthStep('login');
  if (message) $('auth-message').textContent = message;
}

function showAdminShell() {
  $('auth-gate').hidden = true;
  $('admin-app').hidden = false;
  $('logout-admin').hidden = false;
}

function isAdminUser(user) {
  return Boolean(user && user.app_metadata && user.app_metadata.role === 'admin');
}

async function signOutAndReject(message) {
  if (supabaseClient) await supabaseClient.auth.signOut();
  lockAdmin(message);
  throw new Error(message);
}

async function startEnrollment() {
  showOnlyAuthStep('enroll');
  $('auth-message').textContent = 'Set up Google Authenticator once. After setup, every new admin sign-in will require its 6-digit code.';
  setAuthStatus('Preparing your authenticator setup…');

  // Remove abandoned, unverified enrollments so a fresh QR code can be created.
  const { data: factorsData, error: factorsError } = await supabaseClient.auth.mfa.listFactors();
  if (factorsError) throw factorsError;

  const pending = (factorsData.totp || []).filter(factor => factor.status === 'unverified');
  for (const factor of pending) {
    const { error } = await supabaseClient.auth.mfa.unenroll({ factorId: factor.id });
    if (error) console.warn('Could not remove an old unverified factor:', error.message);
  }

  const { data, error } = await supabaseClient.auth.mfa.enroll({
    factorType: 'totp',
    issuer: 'M.O.O.N Admin',
    friendlyName: 'M.O.O.N Google Authenticator'
  });

  if (error) throw error;

  activeFactorId = data.id;
  $('totp-qr').src = data.totp.qr_code;
  $('totp-secret').textContent = data.totp.secret;
  setAuthStatus('Scan the QR code, then enter the current 6-digit code from Google Authenticator.');
}

async function continueAfterPassword(user) {
  if (!isAdminUser(user)) {
    await signOutAndReject('This account is not authorised as a M.O.O.N administrator.');
  }

  const { data: assurance, error: assuranceError } =
    await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assuranceError) throw assuranceError;

  if (assurance && assurance.currentLevel === 'aal2') {
    await openAdminAfterVerification();
    return;
  }

  const { data: factorsData, error: factorsError } = await supabaseClient.auth.mfa.listFactors();
  if (factorsError) throw factorsError;

  const verifiedFactor = (factorsData.totp || []).find(factor => factor.status === 'verified');
  if (verifiedFactor) {
    activeFactorId = verifiedFactor.id;
    showOnlyAuthStep('mfa');
    $('auth-message').textContent = 'Enter the current 6-digit code from Google Authenticator to unlock the admin dashboard.';
    setAuthStatus('Authenticator verification is required.');
    $('mfa-code').focus();
    return;
  }

  await startEnrollment();
}

async function verifyTotpCode(code, factorId) {
  const { data: challenge, error: challengeError } =
    await supabaseClient.auth.mfa.challenge({ factorId });
  if (challengeError) throw challengeError;

  const { error: verifyError } = await supabaseClient.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code
  });
  if (verifyError) throw verifyError;

  const { data: assurance, error: assuranceError } =
    await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assuranceError) throw assuranceError;

  if (!assurance || assurance.currentLevel !== 'aal2') {
    throw new Error('Authenticator verification did not complete. Please try again.');
  }

  await openAdminAfterVerification();
}

async function openAdminAfterVerification() {
  const { data: userData, error: userError } = await supabaseClient.auth.getUser();
  if (userError) throw userError;

  if (!isAdminUser(userData.user)) {
    await signOutAndReject('This account is not authorised as a M.O.O.N administrator.');
  }
  currentUserId = userData.user.id;

  const { data: assurance, error: assuranceError } =
    await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assuranceError) throw assuranceError;

  if (!assurance || assurance.currentLevel !== 'aal2') {
    lockAdmin('Google Authenticator verification is required before the dashboard can open.');
    return;
  }

  setAuthStatus('');
  showAdminShell();
  await loadProjectsFromCloud();
  await loadAdminUsers();
}

async function callAdminUsers(action, extra = {}) {
  const { data: result, error } = await supabaseClient.functions.invoke('admin-users', {
    body: { action, ...extra }
  });
  if (error) {
    let detail = error.message || 'Could not contact the administrator service.';
    if (error.context && typeof error.context.json === 'function') {
      try {
        const body = await error.context.json();
        if (body && body.error) detail = body.error;
      } catch (_) {}
    }
    throw new Error(detail);
  }
  if (result && result.error) throw new Error(result.error);
  return result || {};
}

function setAdminUsersStatus(message, isError = false) {
  const status = $('admin-users-status');
  status.textContent = message || '';
  status.classList.toggle('error', Boolean(isError));
}

async function loadAdminUsers() {
  const list = $('admin-users-list');
  if (!list || !supabaseClient) return;
  list.innerHTML = '<p class="helper-empty">Loading administrator accounts…</p>';
  try {
    const result = await callAdminUsers('list');
    const admins = Array.isArray(result.admins) ? result.admins : [];
    list.replaceChildren();
    if (!admins.length) {
      list.innerHTML = '<p class="helper-empty">No administrator accounts were returned.</p>';
      return;
    }
    admins.forEach(admin => {
      const row = document.createElement('div');
      row.className = 'admin-user-row';
      const email = document.createElement('span');
      email.className = 'admin-user-email';
      email.textContent = admin.email;
      const label = document.createElement('small');
      label.textContent = admin.id === currentUserId ? 'YOU · ACTIVE ACCOUNT' : 'ADMINISTRATOR';
      const identity = document.createElement('div');
      identity.className = 'admin-user-identity';
      identity.append(email, label);
      row.append(identity);
      if (admin.id !== currentUserId) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'remove-admin-btn';
        remove.textContent = 'Remove access';
        remove.addEventListener('click', async () => {
          if (!confirm(`Remove administrator access for ${admin.email}?`)) return;
          remove.disabled = true;
          try {
            const response = await callAdminUsers('revoke', { userId: admin.id });
            setAdminUsersStatus(response.message || 'Administrator access removed.');
            await loadAdminUsers();
          } catch (error) {
            setAdminUsersStatus(error.message, true);
            remove.disabled = false;
          }
        });
        row.append(remove);
      }
      list.append(row);
    });
  } catch (error) {
    list.innerHTML = '<p class="helper-empty">Could not load administrators. Deploy the admin-users Edge Function and try again.</p>';
    setAdminUsersStatus(error.message, true);
  }
}

let currentUserId = null;

async function grantAdminAccess(event) {
  event.preventDefault();
  const email = $('new-admin-email').value.trim().toLowerCase();
  if (!email) return;
  setBusy('add-admin-button', true, 'Authorizing…');
  setAdminUsersStatus('Checking your verified administrator session…');
  try {
    const result = await callAdminUsers('grant', { email });
    $('new-admin-email').value = '';
    setAdminUsersStatus(result.message || 'Administrator access granted.');
    await loadAdminUsers();
  } catch (error) {
    setAdminUsersStatus(error.message || 'Could not grant administrator access.', true);
  } finally {
    setBusy('add-admin-button', false);
  }
}

async function loadProjectsFromCloud() {
  setSaveStatus('Loading projects from the shared cloud database…');
  const { data: rows, error } = await supabaseClient
    .from('projects')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    data = [];
    clearForm();
    setSaveStatus('Could not load projects: ' + error.message, true);
    return;
  }

  data = Array.isArray(rows) ? rows : [];
  clearForm();
  setSaveStatus('Cloud connected. Your saved projects are shared with the public website.');
}

function refreshList() {
  const element = $('project-list');
  element.innerHTML = data.length
    ? data.map((project, index) => `
      <button type="button" class="${index === selected ? 'active' : ''}" data-index="${index}">
        ${esc(project.title || 'Untitled project')}
        <small>${esc(project.category || 'PROJECT')}</small>
      </button>`).join('')
    : '<div class="helper-empty">No projects yet. Create your first project.</div>';

  element.querySelectorAll('button[data-index]').forEach(button => {
    button.addEventListener('click', () => loadProject(Number(button.dataset.index)));
  });
}

function clearForm() {
  selected = -1;
  images = [];
  links = [];
  downloads = [];
  $('project-form').reset();
  $('editor-title').textContent = 'Create a project';
  $('delete-project').hidden = true;
  renderImages();
  renderLinks();
  renderDownloads();
  refreshList();
}

function loadProject(index) {
  const project = data[index];
  if (!project) return;

  selected = index;
  images = JSON.parse(JSON.stringify(project.images || []));
  links = JSON.parse(JSON.stringify(project.links || []));
  downloads = JSON.parse(JSON.stringify(project.downloads || []));

  $('title').value = project.title || '';
  $('category').value = project.category || '';
  $('date').value = project.date || '';
  $('tags').value = (project.tags || []).join(', ');
  $('summary').value = project.summary || '';
  $('description').value = project.description || '';
  $('editor-title').textContent = 'Edit project';
  $('delete-project').hidden = false;

  renderImages();
  renderLinks();
  renderDownloads();
  refreshList();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderImages() {
  const element = $('image-list');
  if (!images.length) {
    element.innerHTML = '<div class="helper-empty">No images added yet.</div>';
    return;
  }

  element.innerHTML = images.map((image, index) => `
    <div class="image-item">
      <img src="${esc(image.src)}" alt="">
      <label>Image caption
        <input data-caption="${index}" value="${esc(image.caption || '')}" placeholder="What does this image show?">
      </label>
      <button type="button" data-remove-image="${index}">Remove</button>
    </div>`).join('');

  element.querySelectorAll('[data-caption]').forEach(input => {
    input.addEventListener('input', () => {
      images[Number(input.dataset.caption)].caption = input.value;
      setSaveStatus('Unsaved image caption change. Click Save project to publish it.');
    });
  });

  element.querySelectorAll('[data-remove-image]').forEach(button => {
    button.addEventListener('click', () => {
      images.splice(Number(button.dataset.removeImage), 1);
      renderImages();
      setSaveStatus('Image removed from this draft. Click Save project to publish the change.');
    });
  });
}

function renderLinks() {
  const element = $('link-list');
  if (!links.length) {
    element.innerHTML = '<div class="helper-empty">No links added yet.</div>';
    return;
  }

  element.innerHTML = links.map((link, index) => `
    <div class="link-item">
      <input data-link-label="${index}" value="${esc(link.label || '')}" placeholder="Button label" aria-label="Link label">
      <input data-link-url="${index}" value="${esc(link.url || '')}" placeholder="https://..." aria-label="Link URL">
      <input data-link-desc="${index}" value="${esc(link.description || '')}" placeholder="What is this link?" aria-label="Link description">
      <button type="button" data-remove-link="${index}" title="Remove link">×</button>
    </div>`).join('');

  element.querySelectorAll('[data-link-label]').forEach(input => {
    input.addEventListener('input', () => {
      links[Number(input.dataset.linkLabel)].label = input.value;
      setSaveStatus('Unsaved link change. Click Save project to publish it.');
    });
  });
  element.querySelectorAll('[data-link-url]').forEach(input => {
    input.addEventListener('input', () => {
      links[Number(input.dataset.linkUrl)].url = input.value;
      setSaveStatus('Unsaved link change. Click Save project to publish it.');
    });
  });
  element.querySelectorAll('[data-link-desc]').forEach(input => {
    input.addEventListener('input', () => {
      links[Number(input.dataset.linkDesc)].description = input.value;
      setSaveStatus('Unsaved link change. Click Save project to publish it.');
    });
  });
  element.querySelectorAll('[data-remove-link]').forEach(button => {
    button.addEventListener('click', () => {
      links.splice(Number(button.dataset.removeLink), 1);
      renderLinks();
      setSaveStatus('Link removed from this draft. Click Save project to publish the change.');
    });
  });
}

function renderDownloads() {
  const element = $('download-list');
  if (!downloads.length) {
    element.innerHTML = '<div class="helper-empty">No downloads added yet.</div>';
    return;
  }
  element.innerHTML = downloads.map((item, index) => `
    <div class="download-item">
      <label>Resource name<input data-download-title="${index}" value="${esc(item.title || '')}" placeholder="e.g. Project source code"></label>
      <label>Resource type<select data-download-type="${index}">
        <option value="auto" ${(!item.type || item.type === 'auto') ? 'selected' : ''}>Auto detect</option>
        <option value="direct" ${item.type === 'direct' ? 'selected' : ''}>Direct file URL</option>
        <option value="drive" ${item.type === 'drive' ? 'selected' : ''}>Google Drive file</option>
        <option value="kaggle" ${item.type === 'kaggle' ? 'selected' : ''}>Kaggle public dataset</option>
        <option value="colab" ${item.type === 'colab' ? 'selected' : ''}>Google Colab notebook</option>
      </select></label>
      <label class="download-url-label">Share / download URL<input data-download-url="${index}" value="${esc(item.url || '')}" placeholder="Paste the share or direct download link"></label>
      <label>File name (optional)<input data-download-filename="${index}" value="${esc(item.filename || '')}" placeholder="e.g. moon-rover.zip"></label>
      <button type="button" class="remove-download" data-remove-download="${index}" title="Remove download">Remove</button>
    </div>`).join('');

  element.querySelectorAll('[data-download-title]').forEach(input => input.addEventListener('input', () => {
    downloads[Number(input.dataset.downloadTitle)].title = input.value;
    setSaveStatus('Unsaved download change. Click Save project to publish it.');
  }));
  element.querySelectorAll('[data-download-type]').forEach(input => input.addEventListener('change', () => {
    downloads[Number(input.dataset.downloadType)].type = input.value;
    setSaveStatus('Unsaved download change. Click Save project to publish it.');
  }));
  element.querySelectorAll('[data-download-url]').forEach(input => input.addEventListener('input', () => {
    downloads[Number(input.dataset.downloadUrl)].url = input.value;
    setSaveStatus('Unsaved download change. Click Save project to publish it.');
  }));
  element.querySelectorAll('[data-download-filename]').forEach(input => input.addEventListener('input', () => {
    downloads[Number(input.dataset.downloadFilename)].filename = input.value;
    setSaveStatus('Unsaved download change. Click Save project to publish it.');
  }));
  element.querySelectorAll('[data-remove-download]').forEach(button => button.addEventListener('click', () => {
    downloads.splice(Number(button.dataset.removeDownload), 1);
    renderDownloads();
    setSaveStatus('Download removed from this draft. Click Save project to publish the change.');
  }));
}

function cleanDownloads() {
  return downloads.filter(item => String(item.url || '').trim()).map(item => {
    const url = String(item.url).trim();
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Download URLs must use http:// or https://');
    return {
      title: String(item.title || 'Project resource').trim(),
      type: ['auto', 'direct', 'drive', 'kaggle', 'colab'].includes(item.type) ? item.type : 'auto',
      url,
      filename: String(item.filename || '').trim()
    };
  });
}

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const image = new Image();
      image.onerror = reject;
      image.onload = () => {
        const scale = Math.min(1, 1280 / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.76));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function makeProjectId() {
  return 'project-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
}

function cleanResourceLinks() {
  return links.filter(link => String(link.url || '').trim()).map(link => {
    const url = String(link.url).trim();
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('Resource links must use http:// or https://');
    }
    return {
      label: String(link.label || 'Open resource').trim(),
      url,
      description: String(link.description || '').trim()
    };
  });
}

async function saveProject(event) {
  event.preventDefault();
  const title = $('title').value.trim();
  if (!title) {
    setSaveStatus('Please enter a project title.', true);
    return;
  }

  const existing = selected >= 0 ? data[selected] : null;
  let payload;

  try {
    payload = {
      id: existing ? existing.id : makeProjectId(),
      title,
      category: $('category').value.trim(),
      date: $('date').value.trim(),
      tags: $('tags').value.split(',').map(value => value.trim()).filter(Boolean),
      summary: $('summary').value.trim(),
      description: $('description').value.trim(),
      images: JSON.parse(JSON.stringify(images)),
      links: cleanResourceLinks(),
      downloads: cleanDownloads()
    };
  } catch (error) {
    setSaveStatus(error.message || 'Please check the resource links.', true);
    return;
  }

  setBusy('save-project', true, 'Saving to cloud…');
  setSaveStatus('Saving project to the shared database…');

  try {
    let result;
    if (existing) {
      result = await supabaseClient
        .from('projects')
        .update({ ...payload, updated_at: new Date().toISOString() })
        .eq('id', existing.id)
        .select()
        .single();
    } else {
      result = await supabaseClient
        .from('projects')
        .insert(payload)
        .select()
        .single();
    }

    if (result.error) throw result.error;

    const savedProject = result.data;
    const existingIndex = data.findIndex(project => project.id === savedProject.id);
    if (existingIndex >= 0) data[existingIndex] = savedProject;
    else data.unshift(savedProject);

    data.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
    selected = data.findIndex(project => project.id === savedProject.id);
    loadProject(selected);
    setSaveStatus('Saved successfully. The public website will update automatically.');
  } catch (error) {
    console.error(error);
    setSaveStatus('Save failed: ' + (error.message || 'Please check your Supabase setup and admin permissions.'), true);
  } finally {
    setBusy('save-project', false);
  }
}

async function deleteProject() {
  if (selected < 0) return;
  const project = data[selected];
  if (!confirm('Delete "' + (project.title || 'this project') + '" from the live website?')) return;

  setBusy('delete-project', true, 'Deleting…');
  try {
    const { error } = await supabaseClient.from('projects').delete().eq('id', project.id);
    if (error) throw error;

    data = data.filter(item => item.id !== project.id);
    clearForm();
    setSaveStatus('Project deleted. The public website will update automatically.');
  } catch (error) {
    setSaveStatus('Delete failed: ' + (error.message || 'Please try again.'), true);
  } finally {
    setBusy('delete-project', false);
  }
}

function exportBackup() {
  const content = JSON.stringify(data, null, 2);
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'moon-projects-backup.json';
  anchor.click();
  URL.revokeObjectURL(url);
}

async function importBackup(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  try {
    const text = await file.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      const match = text.match(/window\.MOON_PROJECTS\s*=\s*([\s\S]*?)\s*;?\s*$/);
      if (!match) throw new Error('Could not read this backup. Choose a JSON file or a projects.js export.');
      parsed = JSON.parse(match[1].replace(/;\s*$/, ''));
    }

    if (!Array.isArray(parsed)) throw new Error('The backup must contain a project array.');

    const rows = parsed.map((project, index) => ({
      id: project.id || makeProjectId() + '-' + index,
      title: String(project.title || 'Untitled project'),
      category: String(project.category || ''),
      date: String(project.date || ''),
      tags: Array.isArray(project.tags) ? project.tags : [],
      summary: String(project.summary || ''),
      description: String(project.description || ''),
      images: Array.isArray(project.images) ? project.images : [],
      links: Array.isArray(project.links) ? project.links : [],
      downloads: Array.isArray(project.downloads) ? project.downloads : []
    }));

    if (!rows.length) throw new Error('The backup does not contain any projects.');

    setSaveStatus('Importing projects into the cloud…');
    const { error } = await supabaseClient.from('projects').upsert(rows, { onConflict: 'id' });
    if (error) throw error;

    await loadProjectsFromCloud();
    setSaveStatus('Backup imported successfully. The public website will update automatically.');
  } catch (error) {
    setSaveStatus('Import failed: ' + (error.message || 'Please check the backup file.'), true);
  } finally {
    event.target.value = '';
  }
}

$('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!supabaseClient) return;

  setBusy('login-button', true, 'Signing in…');
  setAuthStatus('Checking administrator account…');

  try {
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: $('login-email').value.trim(),
      password: $('login-password').value
    });
    if (error) throw error;
    await continueAfterPassword(data.user);
  } catch (error) {
    console.error(error);
    setAuthStatus(error.message || 'Sign-in failed. Check your credentials and Supabase setup.', true);
  } finally {
    setBusy('login-button', false);
  }
});

$('mfa-form').addEventListener('submit', async event => {
  event.preventDefault();
  const code = $('mfa-code').value.trim();
  if (!/^[0-9]{6}$/.test(code) || !activeFactorId) {
    setAuthStatus('Enter the current 6-digit authenticator code.', true);
    return;
  }

  setBusy('mfa-button', true, 'Verifying code…');
  setAuthStatus('Verifying Google Authenticator code…');
  try {
    await verifyTotpCode(code, activeFactorId);
  } catch (error) {
    console.error(error);
    setAuthStatus(error.message || 'The code could not be verified. Try the latest code.', true);
    $('mfa-code').value = '';
    $('mfa-code').focus();
  } finally {
    setBusy('mfa-button', false);
  }
});

$('enroll-form').addEventListener('submit', async event => {
  event.preventDefault();
  const code = $('enroll-code').value.trim();
  if (!/^[0-9]{6}$/.test(code) || !activeFactorId) {
    setAuthStatus('Enter the current 6-digit authenticator code.', true);
    return;
  }

  setBusy('enroll-button', true, 'Verifying setup…');
  setAuthStatus('Confirming your authenticator setup…');
  try {
    await verifyTotpCode(code, activeFactorId);
  } catch (error) {
    console.error(error);
    setAuthStatus(error.message || 'Setup verification failed. Try the latest code.', true);
    $('enroll-code').value = '';
    $('enroll-code').focus();
  } finally {
    setBusy('enroll-button', false);
  }
});

$('invite-password-form').addEventListener('submit', async event => {
  event.preventDefault();
  const password = $('invite-password').value;
  const confirmation = $('invite-password-confirm').value;
  if (password.length < 8) {
    setAuthStatus('Use a password with at least 8 characters.', true);
    return;
  }
  if (password !== confirmation) {
    setAuthStatus('The passwords do not match.', true);
    return;
  }
  setBusy('invite-password-button', true, 'Saving password…');
  try {
    const { data, error } = await supabaseClient.auth.updateUser({ password });
    if (error) throw error;
    await continueAfterPassword(data.user);
  } catch (error) {
    setAuthStatus(error.message || 'Could not save your password. Please try again.', true);
  } finally {
    setBusy('invite-password-button', false);
  }
});

$('back-to-login').addEventListener('click', async () => {
  if (supabaseClient) await supabaseClient.auth.signOut();
  activeFactorId = null;
  lockAdmin('Sign in with the administrator account to continue.');
  setAuthStatus('');
});

$('logout-admin').addEventListener('click', async () => {
  if (supabaseClient) await supabaseClient.auth.signOut();
  activeFactorId = null;
  data = [];
  lockAdmin('You have signed out. Sign in again and verify with Google Authenticator.');
  setAuthStatus('Signed out successfully.');
});

$('new-project').addEventListener('click', clearForm);
$('add-admin-form').addEventListener('submit', grantAdminAccess);
$('refresh-admin-users').addEventListener('click', loadAdminUsers);
$('add-link').addEventListener('click', () => {
  links.push({ label: 'Open resource', url: '', description: '' });
  renderLinks();
});
// Delegate this control from document so the Add Download action continues
// to work even if the editor panel is re-rendered while switching projects.
document.addEventListener('click', event => {
  const addButton = event.target.closest && event.target.closest('#add-download');
  if (!addButton) return;
  event.preventDefault();
  event.stopPropagation();
  downloads.push({ title: '', type: 'auto', url: '', filename: '' });
  renderDownloads();
  setSaveStatus('New download added. Enter its details, then click Save project to publish it.');
  const firstInput = $('download-list').querySelector('[data-download-title]:last-of-type');
  if (firstInput) firstInput.focus();
});
$('image-input').addEventListener('change', async event => {
  for (const file of event.target.files) {
    if (!file.type.startsWith('image/')) continue;
    try {
      const src = await compressImage(file);
      images.push({ src, caption: file.name.replace(/\.[^.]+$/, '') });
    } catch (error) {
      alert('Could not load ' + file.name);
    }
  }
  event.target.value = '';
  renderImages();
  setSaveStatus('Images added to this draft. Click Save project to publish them.');
});
$('project-form').addEventListener('submit', saveProject);
$('delete-project').addEventListener('click', deleteProject);
$('export-file').addEventListener('click', exportBackup);
$('import-file').addEventListener('click', () => $('import-input').click());
$('import-input').addEventListener('change', importBackup);

showOnlyAuthStep('login');
const inviteCallback = new URLSearchParams(window.location.search).get('moon_invite') === '1' ||
  new URLSearchParams(window.location.hash.replace(/^#/, '')).get('type') === 'invite';

if (!configured || !window.supabase || !window.supabase.createClient) {
  $('auth-message').textContent =
    'Admin setup is not complete. Add your Supabase Project URL and publishable/anon key in supabase-config.js, then complete the setup steps in README.md.';
  $('login-form').querySelectorAll('input,button').forEach(element => element.disabled = true);
  setAuthStatus('Supabase configuration is missing or the Supabase client could not load.', true);
} else {
  // Do not persist the admin session in browser storage. Opening or reloading
  // admin.html requires a fresh password sign-in and TOTP verification.
  supabaseClient = window.supabase.createClient(config.url, config.anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  });

  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') {
      $('admin-app').hidden = true;
      $('logout-admin').hidden = true;
      $('auth-gate').hidden = false;
      showOnlyAuthStep('login');
    }
    if (inviteCallback && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session) {
      showOnlyAuthStep('invite-password');
      $('auth-message').textContent = 'Your administrator invitation is valid. Set a password for your personal account to continue.';
      setAuthStatus('Invitation accepted. Create your password.');
      history.replaceState(null, '', window.location.pathname);
    }
  });
}

