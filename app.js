// ── Storage key ───────────────────────────────────────────────────────────────
const STORAGE_KEY = 'portfolio_entries';

// ── Sample entries (used only if localStorage is empty) ───────────────────────
const SAMPLE_ENTRIES = [
  {
    id: 1,
    title: 'Personal Blog',
    description: 'A minimal blog built with Next.js and MDX, featuring dark mode and full-text search.',
    category: 'Development',
    date: '2024-11-05',
    imageUrl: '',
    link: '',
  },
  {
    id: 2,
    title: 'Brand Redesign – Acme Co.',
    description: 'Complete visual identity refresh including logo, color system, and component library.',
    category: 'Design',
    date: '2025-01-18',
    imageUrl: '',
    link: '',
  },
  {
    id: 3,
    title: 'CLI Task Manager',
    description: 'A fast terminal-based task manager written in Go with priority queues and tags.',
    category: 'Development',
    date: '2025-03-30',
    imageUrl: '',
    link: '',
  },
];

// ── Helpers ───────────────────────────────────────────────────────────────────
function loadEntries() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) { /* ignore */ }
  // First visit — seed with samples
  saveEntries(SAMPLE_ENTRIES);
  return SAMPLE_ENTRIES;
}

function saveEntries(entries) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
}

function nextId(entries) {
  return entries.length ? Math.max(...entries.map(e => e.id)) + 1 : 1;
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${months[+m - 1]} ${+d}, ${y}`;
}

function placeholderIcon() {
  // Returns a simple SVG-based folder/image placeholder
  return `<div class="card-image-placeholder">&#x1F4C1;</div>`;
}

// ── Render ────────────────────────────────────────────────────────────────────
function renderEntries() {
  const entries = loadEntries();
  const grid = document.getElementById('portfolioGrid');
  const empty = document.getElementById('emptyState');

  if (!entries.length) {
    grid.innerHTML = '';
    empty.style.display = 'block';
    return;
  }

  empty.style.display = 'none';

  // LIFO: reverse by insertion order (highest id = most recent = first)
  const sorted = [...entries].sort((a, b) => b.id - a.id);

  grid.innerHTML = sorted.map(entry => `
    <article class="card" data-id="${entry.id}">
      ${entry.imageUrl
        ? `<img class="card-image" src="${escapeAttr(entry.imageUrl)}" alt="${escapeAttr(entry.title)}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'" /><div class="card-image-placeholder" style="display:none">&#x1F4C1;</div>`
        : placeholderIcon()
      }
      <div class="card-body">
        <div class="card-meta">
          ${entry.category ? `<span class="card-category">${escape(entry.category)}</span>` : '<span></span>'}
          ${entry.date ? `<span class="card-date">${formatDate(entry.date)}</span>` : ''}
        </div>
        <h2 class="card-title">${escape(entry.title)}</h2>
        <p class="card-description">${escape(entry.description)}</p>
        <div class="card-footer">
          ${entry.link
            ? `<a class="card-link" href="${escapeAttr(entry.link)}" target="_blank" rel="noopener">View project &rarr;</a>`
            : '<span></span>'
          }
          <button class="card-delete" title="Delete entry" onclick="deleteEntry(${entry.id})">&#x1F5D1;</button>
        </div>
      </div>
    </article>
  `).join('');
}

// Basic HTML escaping for text content
function escape(str) {
  return String(str)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;');
}

function escapeAttr(str) {
  return String(str).replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// ── Add entry ─────────────────────────────────────────────────────────────────
function addEntry(data) {
  const entries = loadEntries();
  const entry = { id: nextId(entries), ...data };
  entries.push(entry);
  saveEntries(entries);
  renderEntries();
}

// ── Delete entry ──────────────────────────────────────────────────────────────
function deleteEntry(id) {
  if (!confirm('Delete this entry?')) return;
  const entries = loadEntries().filter(e => e.id !== id);
  saveEntries(entries);
  renderEntries();
}

// ── Modal ─────────────────────────────────────────────────────────────────────
const overlay = document.getElementById('modalOverlay');
const form    = document.getElementById('entryForm');

function openModal() {
  // Default date = today
  const today = new Date().toISOString().slice(0, 10);
  document.getElementById('entryDate').value = today;
  overlay.classList.add('open');
  document.getElementById('entryTitle').focus();
}

function closeModal() {
  overlay.classList.remove('open');
  form.reset();
  clearValidation();
}

function clearValidation() {
  form.querySelectorAll('.invalid').forEach(el => el.classList.remove('invalid'));
}

document.getElementById('openModalBtn').addEventListener('click', openModal);
document.getElementById('closeModalBtn').addEventListener('click', closeModal);
document.getElementById('cancelBtn').addEventListener('click', closeModal);

// Close on overlay backdrop click
overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(); });

// Close on Escape
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && overlay.classList.contains('open')) closeModal();
});

// ── Form submit ───────────────────────────────────────────────────────────────
form.addEventListener('submit', e => {
  e.preventDefault();
  clearValidation();

  const title       = document.getElementById('entryTitle').value.trim();
  const description = document.getElementById('entryDescription').value.trim();
  const category    = document.getElementById('entryCategory').value.trim();
  const date        = document.getElementById('entryDate').value;
  const imageUrl    = document.getElementById('entryImage').value.trim();
  const link        = document.getElementById('entryLink').value.trim();

  let valid = true;
  if (!title) {
    document.getElementById('entryTitle').classList.add('invalid');
    valid = false;
  }
  if (!description) {
    document.getElementById('entryDescription').classList.add('invalid');
    valid = false;
  }
  if (!valid) return;

  addEntry({ title, description, category, date, imageUrl, link });
  closeModal();
});

// ── Init ──────────────────────────────────────────────────────────────────────
renderEntries();
