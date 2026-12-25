const grid=document.getElementById('project-grid');
const projects=Array.isArray(window.MOON_PROJECTS)?window.MOON_PROJECTS:[];
const safe=(v='')=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
document.getElementById('project-count').textContent=String(projects.length).padStart(2,'0')+' PROJECTS';
function renderProjects(){
 if(!projects.length){grid.innerHTML='<div class="empty-state">No projects have been published yet. Check back soon — something is taking shape.</div>';return;}
 grid.innerHTML=projects.map((p,i)=>{const cover=p.images&&p.images[0]&&p.images[0].src;return `<article class="project-card" tabindex="0" role="button" data-project="${i}" aria-label="Open ${safe(p.title)}"><div class="card-visual">${cover?`<img src="${cover}" alt="${safe(p.images[0].caption||p.title)}">`:`<div class="visual-placeholder">M.O.O.N</div>`}<span class="card-index">PROJECT / ${String(i+1).padStart(2,'0')}</span></div><div class="card-body"><div class="card-category">${safe(p.category||'PROJECT')}</div><h3>${safe(p.title)}</h3><p>${safe(p.summary||'Explore this project and its resources.')}</p><div class="card-bottom"><span>${safe(p.date||'M.O.O.N ARCHIVE')}</span><b>↗</b></div></div></article>`}).join('');
 grid.querySelectorAll('.project-card').forEach(card=>{const open=()=>showProject(projects[Number(card.dataset.project)]);card.addEventListener('click',open);card.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}})});
}
function showProject(p){
 const imgs=(p.images||[]).map(im=>`<figure><img src="${im.src}" alt="${safe(im.caption||p.title)}">${im.caption?`<figcaption>${safe(im.caption)}</figcaption>`:''}</figure>`).join('');
 const links=(p.links||[]).map(l=>`<a class="resource-link" href="${safe(l.url)}" target="_blank" rel="noopener noreferrer"><strong>${safe(l.label||'Open resource')} ↗</strong>${l.description?`<small>${safe(l.description)}</small>`:''}</a>`).join('');
 document.getElementById('modal-content').innerHTML=`<div class="eyebrow">${safe(p.category||'PROJECT')} · ${safe(p.date||'')}</div><h2>${safe(p.title)}</h2><p class="modal-summary">${safe(p.summary||'')}</p>${p.tags&&p.tags.length?`<div class="tags">${p.tags.map(t=>`<span>${safe(t)}</span>`).join('')}</div>`:''}<div class="modal-description">${safe(p.description||'More details coming soon.')}</div>${imgs?`<div class="modal-gallery">${imgs}</div>`:''}${links?`<div class="modal-links">${links}</div>`:''}`;
 const modal=document.getElementById('project-modal');modal.classList.add('open');modal.setAttribute('aria-hidden','false');document.body.style.overflow='hidden';
}
function closeModal(){const m=document.getElementById('project-modal');m.classList.remove('open');m.setAttribute('aria-hidden','true');document.body.style.overflow=''}
document.querySelectorAll('[data-close]').forEach(x=>x.addEventListener('click',closeModal));document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal()});
renderProjects();