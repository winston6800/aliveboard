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

// ── Journey geometry ────────────────────────────────────────────────────────
const journeyEl        = document.getElementById('journey');
const overlayEl        = document.getElementById('journeyOverlay');
const pathEl           = document.getElementById('trailPath');
const trailProgressEl  = document.getElementById('trailProgress');
const nightOverlayEl   = document.getElementById('nightOverlay');
const mountainBackEl   = document.querySelector('.mountain-back');
const emptyEl          = document.getElementById('emptyState');

let pathLength = 0;
let currentEntries = [];
let markerMeta = []; // { id, t, segment }
let hikerRAF = null;
let cycleStart = null;
let lastDustAt = 0;
let sparked = false;

const HIKER_SVG = `
  <svg class="hiker-figure" viewBox="0 0 40 66" aria-hidden="true">
    <rect class="backpack" x="7" y="19" width="9" height="19" rx="4" />
    <g class="leg leg-back"><rect class="limb limb-back" x="13" y="40" width="7" height="22" rx="3.5" /></g>
    <g class="leg leg-front"><rect class="limb limb-front" x="21" y="40" width="7" height="22" rx="3.5" /></g>
    <rect class="torso" x="12" y="16" width="17" height="26" rx="7" />
    <g class="arm arm-back"><rect class="limb limb-back" x="12" y="20" width="6" height="18" rx="3" /></g>
    <g class="arm arm-front">
      <rect class="limb limb-front" x="24" y="20" width="6" height="18" rx="3" />
      <rect class="pole" x="26.5" y="34" width="2" height="28" rx="1" />
    </g>
    <circle class="head" cx="20" cy="9" r="8" />
    <rect class="cap" x="12" y="3" width="16" height="5" rx="2.5" />
  </svg>`;

// Segment t-ranges along the trail (0 = trailhead, 1 = summit bowl)
const RANGE_HIKE  = [0.04, 0.32];
const RANGE_CLIMB = [0.34, 0.86];
const RANGE_BOWL  = [0.88, 0.97];

function segmentCounts(n) {
  if (n <= 0) return { hike: 0, climb: 0, bowl: 0 };
  if (n === 1) return { hike: 1, climb: 0, bowl: 0 };
  if (n === 2) return { hike: 1, climb: 0, bowl: 1 };
  let hike = Math.max(1, Math.round(n * 0.3));
  let bowl = Math.max(1, Math.round(n * 0.22));
  let climb = n - hike - bowl;
  if (climb < 1) { climb = 1; bowl = Math.max(1, n - hike - climb); }
  while (hike + climb + bowl > n) {
    if (climb > 1) climb--; else if (bowl > 1) bowl--; else hike--;
  }
  return { hike, climb, bowl };
}

function spreadInRange(range, index, count) {
  if (count <= 0) return range[0];
  const [start, end] = range;
  return start + ((index + 0.5) / count) * (end - start);
}

// deterministic small scatter so bowl morsels don't stack exactly on top of each other
function seededOffset(id, spread) {
  const v = Math.sin(id * 12.9898) * 43758.5453;
  const frac = v - Math.floor(v);
  return (frac - 0.5) * 2 * spread;
}

function pointAtT(t) {
  return pathEl.getPointAtLength(t * pathLength);
}

function svgToOverlay(pt) {
  const ctm = pathEl.getScreenCTM();
  const screenPt = pt.matrixTransform(ctm);
  const rect = journeyEl.getBoundingClientRect();
  return { x: screenPt.x - rect.left, y: screenPt.y - rect.top };
}

function tangentAngle(t) {
  const delta = 0.01;
  const t0 = Math.max(0, t - delta);
  const t1 = Math.min(1, t + delta);
  const p0 = pointAtT(t0);
  const p1 = pointAtT(t1);
  return Math.atan2(p1.y - p0.y, p1.x - p0.x) * (180 / Math.PI);
}

// ── Build markers for current entries ──────────────────────────────────────
function buildMarkerMeta(entries) {
  const ordered = [...entries].sort((a, b) => a.id - b.id);
  const { hike, climb, bowl } = segmentCounts(ordered.length);
  const meta = [];
  ordered.slice(0, hike).forEach((e, i) => {
    meta.push({ entry: e, segment: 'hike', t: spreadInRange(RANGE_HIKE, i, hike), count: hike });
  });
  ordered.slice(hike, hike + climb).forEach((e, i) => {
    meta.push({ entry: e, segment: 'climb', t: spreadInRange(RANGE_CLIMB, i, climb), count: climb });
  });
  ordered.slice(hike + climb).forEach((e, i) => {
    meta.push({ entry: e, segment: 'bowl', t: spreadInRange(RANGE_BOWL, i, bowl), count: bowl });
  });
  return meta;
}

function iconForSegment(segment) {
  if (segment === 'hike') return '&#x1F9FE;';   // small marker flag
  if (segment === 'climb') return '&#x1FAA8;';  // rock
  return '&#x1F372;';                            // stew/morsel
}

function renderJourney() {
  const entries = loadEntries();
  currentEntries = entries;

  if (!entries.length) {
    emptyEl.style.display = 'block';
    overlayEl.innerHTML = '';
    stopHiker();
    return;
  }
  emptyEl.style.display = 'none';

  pathLength = pathEl.getTotalLength();
  markerMeta = buildMarkerMeta(entries);

  trailProgressEl.style.strokeDasharray = `${pathLength}`;
  trailProgressEl.style.strokeDashoffset = `${pathLength}`;

  overlayEl.innerHTML = '';

  // Summit bowl
  const bowlEl = document.createElement('div');
  bowlEl.className = 'summit-bowl';
  bowlEl.id = 'summitBowl';
  bowlEl.innerHTML = `
    <span class="steam s1">&#x1F32B;&#xFE0F;</span>
    <span class="steam s2">&#x1F32B;&#xFE0F;</span>
    &#x1F963;`;
  overlayEl.appendChild(bowlEl);

  // Entry markers
  markerMeta.forEach(m => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `marker marker--${m.segment}`;
    btn.dataset.id = m.entry.id;
    btn.dataset.t = m.t;
    btn.dataset.segCount = m.count;
    btn.setAttribute('aria-label', m.entry.title);
    const shortTitle = m.entry.title.length > 16 ? m.entry.title.slice(0, 15) + '…' : m.entry.title;
    btn.innerHTML = `<span class="marker-label">${escape(shortTitle)}</span>${iconForSegment(m.segment)}`;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openMarkerDetail(m.entry, btn);
    });
    overlayEl.appendChild(btn);
  });

  // Hiker
  const hikerEl = document.createElement('div');
  hikerEl.className = 'hiker phase-hike';
  hikerEl.id = 'hiker';
  hikerEl.innerHTML = HIKER_SVG;
  overlayEl.appendChild(hikerEl);

  positionAll();
  startHiker();
}

function positionAll() {
  if (!pathLength) return;

  const bowlEl = document.getElementById('summitBowl');
  if (bowlEl) {
    const p = svgToOverlay(pointAtT(1));
    bowlEl.style.left = `${p.x}px`;
    bowlEl.style.top = `${p.y}px`;
  }

  overlayEl.querySelectorAll('.marker').forEach(btn => {
    const t = parseFloat(btn.dataset.t);
    const segCount = parseInt(btn.dataset.segCount, 10) || 1;
    let p = svgToOverlay(pointAtT(t));

    if (btn.classList.contains('marker--bowl')) {
      // scatter radius grows with how many morsels need to fit around the bowl
      const spread = Math.min(70, 20 + segCount * 5);
      p = {
        x: p.x + seededOffset(+btn.dataset.id, spread),
        y: p.y + seededOffset(+btn.dataset.id + 1, spread * 0.6) - 10,
      };
    } else if (btn.classList.contains('marker--climb')) {
      // nudge rocks off the centerline (perpendicular to the trail) so dense
      // climbs don't stack directly on top of one another
      const normalDeg = tangentAngle(t) + 90;
      const normalRad = normalDeg * Math.PI / 180;
      const jitter = seededOffset(+btn.dataset.id, 1) * Math.min(30, 10 + segCount * 1.6);
      p = { x: p.x + Math.cos(normalRad) * jitter, y: p.y + Math.sin(normalRad) * jitter };
    }

    // shrink markers a bit in crowded segments so they stay legible
    const idealPerSegment = 6;
    const scale = segCount > idealPerSegment ? Math.max(0.55, idealPerSegment / segCount) : 1;
    btn.style.setProperty('--m-scale', scale);

    btn.style.left = `${p.x}px`;
    btn.style.top = `${p.y}px`;
  });

  if (hikerRAF !== null) {
    const now = performance.now();
    positionHikerFromElapsed((now - cycleStart) % CYCLE_MS, now);
  }
}

// ── Hiker animation ─────────────────────────────────────────────────────────
const HIKE_MS  = 4200;
const CLIMB_MS = 6200;
const EAT_MS   = 2200;
const FADE_MS  = 500;
const RESET_MS = 1400;
const CYCLE_MS = HIKE_MS + CLIMB_MS + EAT_MS + FADE_MS + RESET_MS;

function easeInOut(x) { return x < 0.5 ? 2*x*x : 1 - Math.pow(-2*x+2, 2)/2; }

function spawnParticle(cls, x, y, html) {
  const el = document.createElement(cls === 'sparkle' ? 'span' : 'div');
  el.className = cls;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  if (html !== undefined) el.innerHTML = html;
  overlayEl.appendChild(el);
  el.addEventListener('animationend', () => el.remove());
  return el;
}

function spawnDust(x, y) {
  spawnParticle('dust', x, y + 4);
}

function spawnSparkles(x, y) {
  const icons = ['&#x2728;', '&#x2B50;', '&#x1F4AB;'];
  for (let i = 0; i < 10; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 26 + Math.random() * 42;
    const el = spawnParticle('sparkle', x, y - 10, icons[i % icons.length]);
    el.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
    el.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
  }
}

function positionHikerFromElapsed(elapsed, now) {
  const hikerEl = document.getElementById('hiker');
  const bowlEl = document.getElementById('summitBowl');
  if (!hikerEl) return;

  let t, phase, opacity = 1, rotation = 0;

  if (elapsed < HIKE_MS) {
    phase = 'hike';
    const p = easeInOut(elapsed / HIKE_MS);
    t = RANGE_HIKE[0] + p * (RANGE_CLIMB[0] - RANGE_HIKE[0]);
  } else if (elapsed < HIKE_MS + CLIMB_MS) {
    phase = 'climb';
    const p = easeInOut((elapsed - HIKE_MS) / CLIMB_MS);
    t = RANGE_CLIMB[0] + p * (1 - RANGE_CLIMB[0]);
    rotation = Math.max(-30, Math.min(0, tangentAngle(t) * 0.5));
  } else if (elapsed < HIKE_MS + CLIMB_MS + EAT_MS) {
    phase = 'eat';
    t = 1;
  } else if (elapsed < HIKE_MS + CLIMB_MS + EAT_MS + FADE_MS) {
    phase = 'eat';
    t = 1;
    opacity = 1 - (elapsed - (HIKE_MS + CLIMB_MS + EAT_MS)) / FADE_MS;
  } else {
    phase = 'hike';
    t = RANGE_HIKE[0];
    const fadeInStart = HIKE_MS + CLIMB_MS + EAT_MS + FADE_MS;
    opacity = Math.min(1, (elapsed - fadeInStart) / (RESET_MS * 0.6));
    // reset "visited" reveal and the sparkle guard for the next lap once fully faded out
    if (elapsed - fadeInStart < 40) { resetVisited(); sparked = false; }
  }

  const p = svgToOverlay(pointAtT(t));
  hikerEl.style.left = `${p.x}px`;
  hikerEl.style.top = `${p.y}px`;
  hikerEl.style.opacity = opacity;
  hikerEl.style.transform = `translate(-50%, -92%) rotate(${rotation}deg)`;
  hikerEl.classList.remove('phase-hike', 'phase-climb', 'phase-eat');
  hikerEl.classList.add(`phase-${phase}`);

  if (bowlEl) bowlEl.classList.toggle('serving', phase === 'eat');

  // the trail glows in behind the hiker as it advances, and fades with it on reset
  trailProgressEl.style.strokeDashoffset = `${pathLength * (1 - t)}`;
  trailProgressEl.style.opacity = opacity;

  // sky darkens and the mountains drift as altitude increases
  nightOverlayEl.style.opacity = Math.max(0, Math.min(1, (t - 0.22) / 0.65));
  if (mountainBackEl) mountainBackEl.style.transform = `translateX(${(t - 0.5) * 26}px)`;

  // reveal markers the hiker has passed (only meaningful during hike/climb)
  if (phase === 'hike' || phase === 'climb') {
    overlayEl.querySelectorAll('.marker').forEach(btn => {
      const mt = parseFloat(btn.dataset.t);
      if (t >= mt - 0.01) btn.classList.add('visited');
    });
    if (now - lastDustAt > 200) { spawnDust(p.x, p.y); lastDustAt = now; }
  } else if (phase === 'eat') {
    overlayEl.querySelectorAll('.marker--bowl').forEach(btn => btn.classList.add('visited'));
    if (!sparked) { spawnSparkles(p.x, p.y); sparked = true; }
  }
}

function resetVisited() {
  overlayEl.querySelectorAll('.marker').forEach(btn => btn.classList.remove('visited'));
}

function tick(now) {
  if (cycleStart === null) cycleStart = now;
  let elapsed = (now - cycleStart) % CYCLE_MS;
  positionHikerFromElapsed(elapsed, now);
  hikerRAF = requestAnimationFrame(tick);
}

function startHiker() {
  stopHiker();
  cycleStart = null;
  hikerRAF = requestAnimationFrame(tick);
}

function stopHiker() {
  if (hikerRAF !== null) cancelAnimationFrame(hikerRAF);
  hikerRAF = null;
}

// ── Detail popover ──────────────────────────────────────────────────────────
const detailEl = document.getElementById('markerDetail');

function openMarkerDetail(entry, btn) {
  document.getElementById('detailTitle').textContent = entry.title;
  document.getElementById('detailDescription').textContent = entry.description;
  document.getElementById('detailCategory').style.display = entry.category ? 'inline-block' : 'none';
  document.getElementById('detailCategory').textContent = entry.category || '';
  document.getElementById('detailDate').textContent = formatDate(entry.date);

  const linkEl = document.getElementById('detailLink');
  if (entry.link) {
    linkEl.href = entry.link;
    linkEl.style.display = 'inline';
  } else {
    linkEl.style.display = 'none';
  }

  document.getElementById('detailDelete').onclick = () => {
    deleteEntry(entry.id);
    detailEl.classList.remove('open');
  };

  const journeyRect = journeyEl.getBoundingClientRect();
  const btnRect = btn.getBoundingClientRect();
  let left = btnRect.left - journeyRect.left + btnRect.width / 2 - detailEl.offsetWidth / 2;
  let top = btnRect.top - journeyRect.top - detailEl.offsetHeight - 12;
  if (top < 0) top = btnRect.bottom - journeyRect.top + 12;
  left = Math.max(8, Math.min(left, journeyEl.clientWidth - detailEl.offsetWidth - 8));

  detailEl.style.left = `${left}px`;
  detailEl.style.top = `${top}px`;
  detailEl.classList.add('open');
}

document.getElementById('markerDetailClose').addEventListener('click', () => detailEl.classList.remove('open'));
document.addEventListener('click', (e) => {
  if (detailEl.classList.contains('open') && !detailEl.contains(e.target)) {
    detailEl.classList.remove('open');
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') detailEl.classList.remove('open');
});

// ── Add entry ─────────────────────────────────────────────────────────────────
function addEntry(data) {
  const entries = loadEntries();
  const entry = { id: nextId(entries), ...data };
  entries.push(entry);
  saveEntries(entries);
  renderJourney();
}

// ── Delete entry ──────────────────────────────────────────────────────────────
function deleteEntry(id) {
  if (!confirm('Delete this entry?')) return;
  const entries = loadEntries().filter(e => e.id !== id);
  saveEntries(entries);
  renderJourney();
}

// ── Modal ─────────────────────────────────────────────────────────────────────
const overlay = document.getElementById('modalOverlay');
const form    = document.getElementById('entryForm');

function openModal() {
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
document.getElementById('replayBtn').addEventListener('click', () => { resetVisited(); sparked = false; startHiker(); });

overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(); });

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

// ── Resize handling ───────────────────────────────────────────────────────────
let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(positionAll, 120);
});

// ── Init ──────────────────────────────────────────────────────────────────────
renderJourney();
