const grid = document.getElementById('project-grid');
const count = document.getElementById('project-count');
let projects = Array.isArray(window.MOON_PROJECTS)
  ? JSON.parse(JSON.stringify(window.MOON_PROJECTS))
  : [];

const safe = (value = '') => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

function safeImageUrl(value) {
  const raw = String(value || '');
  if (/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,/i.test(raw)) return safe(raw);
  try {
    const parsed = new URL(raw, window.location.href);
    if (['http:', 'https:'].includes(parsed.protocol)) return safe(raw);
  } catch (_) {}
  return '';
}

function safeExternalUrl(value) {
  try {
    const parsed = new URL(String(value || ''));
    if (['http:', 'https:'].includes(parsed.protocol)) return safe(parsed.href);
  } catch (_) {}
  return '';
}

const config = window.MOON_SUPABASE_CONFIG || {};
const configured = Boolean(
  config.url &&
  config.anonKey &&
  !config.url.includes('YOUR-PROJECT-REF') &&
  !config.anonKey.includes('YOUR_SUPABASE')
);

let cloudClient = null;
let reloadTimer = null;

function updateProjectCount() {
  if (count) count.textContent = String(projects.length).padStart(2, '0') + ' PROJECTS';
}

function renderProjects() {
  if (!grid) return;
  updateProjectCount();

  if (!projects.length) {
    grid.innerHTML = '<div class="empty-state">No projects have been published yet. Check back soon — something is taking shape.</div>';
    return;
  }

  grid.innerHTML = projects.map((project, index) => {
    const cover = project.images && project.images[0] && safeImageUrl(project.images[0].src);
    const coverHtml = cover
      ? `<img src="${cover}" alt="${safe(project.images[0].caption || project.title)}">`
      : '<div class="visual-placeholder">M.O.O.N</div>';

    return `<article class="project-card" tabindex="0" role="button" data-project="${index}"
      aria-label="Open ${safe(project.title)}">
      <div class="card-visual">${coverHtml}
        <span class="card-index">PROJECT / ${String(index + 1).padStart(2, '0')}</span>
      </div>
      <div class="card-body">
        <div class="card-category">${safe(project.category || 'PROJECT')}</div>
        <h3>${safe(project.title)}</h3>
        <p>${safe(project.summary || 'Explore this project and its resources.')}</p>
        <div class="card-bottom">
          <span>${safe(project.date || 'M.O.O.N ARCHIVE')}</span><b>↗</b>
        </div>
      </div>
    </article>`;
  }).join('');

  grid.querySelectorAll('.project-card').forEach(card => {
    const open = () => showProject(projects[Number(card.dataset.project)]);
    card.addEventListener('click', open);
    card.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    });
  });
}


function extractGoogleDriveId(value) {
  const raw = String(value || '');
  const patterns = [
    /\/file\/d\/([a-zA-Z0-9_-]+)/,
    /\/document\/d\/([a-zA-Z0-9_-]+)/,
    /\/drive\/folders?\/([a-zA-Z0-9_-]+)/,
    /[?&]id=([a-zA-Z0-9_-]+)/,
    /colab\.research\.google\.com\/drive\/([a-zA-Z0-9_-]+)/
  ];
  for (const pattern of patterns) {
    const match = raw.match(pattern);
    if (match) return match[1];
  }
  return '';
}

function resolveDownloadUrl(item) {
  const original = safeExternalUrl(item.url);
  if (!original) return '';
  const type = item.type || 'auto';
  const driveId = extractGoogleDriveId(original);

  if ((type === 'drive' || type === 'colab' || type === 'auto') && driveId) {
    return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(driveId)}`;
  }

  if (type === 'kaggle' || (type === 'auto' && /kaggle\.com\/datasets\//i.test(original))) {
    const match = original.match(/kaggle\.com\/datasets\/([^/?#]+\/[^/?#]+)/i);
    if (match) return `https://www.kaggle.com/api/v1/datasets/download/${match[1]}`;
  }

  // A Colab URL without a recognizable Drive file ID cannot be converted
  // safely. Keep it as a link rather than fabricating a download URL.
  return original;
}

function renderDownloads() {
  const section = document.getElementById('downloads-section');
  const list = document.getElementById('downloads-list');
  if (!section || !list) return;

  const entries = projects.flatMap(project => (Array.isArray(project.downloads) ? project.downloads : [])
    .filter(item => item && safeExternalUrl(item.url))
    .map(item => ({ ...item, projectTitle: project.title || 'M.O.O.N Project' })));

  section.hidden = entries.length === 0;
  if (!entries.length) {
    list.innerHTML = '';
    return;
  }

  list.innerHTML = entries.map(item => {
    const url = resolveDownloadUrl(item);
    return `<article class="download-card">
      <div class="download-card-copy"><span>${safe(item.projectTitle)}</span><h3>${safe(item.title || 'Project resource')}</h3></div>
      <a class="download-now-btn" href="${url}" target="_blank" rel="noopener noreferrer" ${item.filename ? `download="${safe(item.filename)}"` : ''}>
        <span>Download Now</span><b>↓</b>
      </a>
    </article>`;
  }).join('');
}

function showProject(project) {
  if (!project) return;

  const images = (project.images || []).map(image => {
    const src = safeImageUrl(image.src);
    if (!src) return '';
    return `<figure>
      <img src="${src}" alt="${safe(image.caption || project.title)}">
      ${image.caption ? `<figcaption>${safe(image.caption)}</figcaption>` : ''}
    </figure>`;
  }).join('');

  const links = (project.links || []).map(link => {
    const url = safeExternalUrl(link.url);
    if (!url) return '';
    return `<a class="resource-link" href="${url}" target="_blank" rel="noopener noreferrer">
      <strong>${safe(link.label || 'Open resource')} ↗</strong>
      ${link.description ? `<small>${safe(link.description)}</small>` : ''}
    </a>`;
  }).join('');

  document.getElementById('modal-content').innerHTML = `
    <div class="eyebrow">${safe(project.category || 'PROJECT')} · ${safe(project.date || '')}</div>
    <h2>${safe(project.title)}</h2>
    <p class="modal-summary">${safe(project.summary || '')}</p>
    ${project.tags && project.tags.length
      ? `<div class="tags">${project.tags.map(tag => `<span>${safe(tag)}</span>`).join('')}</div>`
      : ''}
    <div class="modal-description">${safe(project.description || 'More details coming soon.')}</div>
    ${images ? `<div class="modal-gallery">${images}</div>` : ''}
    ${links ? `<div class="modal-links">${links}</div>` : ''}`;

  const modal = document.getElementById('project-modal');
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  const modal = document.getElementById('project-modal');
  if (!modal) return;
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

document.querySelectorAll('[data-close]').forEach(element => {
  element.addEventListener('click', closeModal);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeModal();
});

async function loadCloudProjects() {
  if (!cloudClient) return;

  const { data, error } = await cloudClient
    .from('projects')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('M.O.O.N cloud project load failed:', error.message);
    return; // Keep the bundled projects.js copy as a safe fallback.
  }

  projects = Array.isArray(data) ? data : [];
  renderProjects();
  renderDownloads();
}

function startLiveProjectUpdates() {
  if (!configured || !window.supabase || !window.supabase.createClient) return;

  cloudClient = window.supabase.createClient(config.url, config.anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    }
  });

  // Subscribe first, then load the current data. Any later insert/update/delete
  // triggers a fresh read and redraws the project grid without a page refresh.
  cloudClient
    .channel('moon-public-projects')
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'projects'
    }, () => {
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(loadCloudProjects, 180);
    })
    .subscribe((status, error) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        console.warn('M.O.O.N live updates are unavailable:', error || status);
      }
    });

  loadCloudProjects();
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && cloudClient) loadCloudProjects();
});

renderProjects();
renderDownloads();
startLiveProjectUpdates();
