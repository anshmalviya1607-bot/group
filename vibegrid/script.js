/* =============================================
   VIBEGRID - Main Control Script
   Logic: IndexedDB (Audio) + LocalStorage (Social)
   Theme: Neon-Green / Stealth-Black
 ============================================= */

// ---- STATE ----
let vibers = []; // All profiles
let activeViber = null; // Current logged in user
let activePrivacy = 'private';
let activeVibeIdx = -1;
let isVibing = false;
let queuedVibe = null; // Raw file handle
let queuedVisual = null; // Base64 thumb
let queuedTrackPrivacy = 'public';
let activeBlobURL = null;

// Guest State
let guestViber = null;
let guestVibeIdx = -1;
let guestIsVibing = false;
let guestBlobURL = null;
let guestReturnView = 'login-page';

const mainAudio = document.getElementById('main-audio');
const guestAudio = document.getElementById('guest-audio');

// =============================================
// DATABASE (IndexedDB)
// =============================================
let db = null;

function initDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open('vibegrid_vault', 1);
        req.onupgradeneeded = (e) => {
            const vault = e.target.result;
            if (!vault.objectStoreNames.contains('frequencies')) {
                vault.createObjectStore('frequencies');
            }
        };
        req.onsuccess = (e) => { db = e.target.result; resolve(); };
        req.onerror = (e) => reject(e);
    });
}

function saveFrequency(id, blob) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction('frequencies', 'readwrite');
        tx.objectStore('frequencies').put(blob, id).onsuccess = resolve;
        tx.onerror = reject;
    });
}

function getFrequency(id) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction('frequencies', 'readonly');
        const req = tx.objectStore('frequencies').get(id);
        req.onsuccess = () => resolve(req.result);
        req.onerror = reject;
    });
}

function deleteFrequency(id) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction('frequencies', 'readwrite');
        tx.objectStore('frequencies').delete(id).onsuccess = resolve;
        tx.onerror = reject;
    });
}

// =============================================
// STORAGE (LocalStorage)
// =============================================
function loadVibers() {
    const data = localStorage.getItem('vibegrid_networks');
    vibers = data ? JSON.parse(data) : [];
}

function saveVibers() {
    localStorage.setItem('vibegrid_networks', JSON.stringify(vibers));
}

// =============================================
// INITIALIZATION
// =============================================
window.addEventListener('DOMContentLoaded', async () => {
    await initDB();
    loadVibers();
    renderMiniExplore();

    mainAudio.addEventListener('timeupdate', updatePProgress);
    mainAudio.addEventListener('ended', () => vibeNext());
    mainAudio.addEventListener('loadedmetadata', () => {
        document.getElementById('p-total').textContent = formatClock(mainAudio.duration);
    });

    guestAudio.addEventListener('timeupdate', updateGProgress);
    guestAudio.addEventListener('ended', () => guestNext());
    guestAudio.addEventListener('loadedmetadata', () => {
        document.getElementById('g-total').textContent = formatClock(guestAudio.duration);
    });
});

// =============================================
// AUTH & IDENTITY
// =============================================

function detectUser() {
    const handle = document.getElementById('user-name').value.trim();
    const banner = document.getElementById('welcome-back');
    const pGroup = document.getElementById('playlist-wrap');

    const existing = vibers.find(v => v.handle.toLowerCase() === handle.toLowerCase());

    if (existing) {
        banner.textContent = `RECOGNIZED: ${existing.handle}. DESIGNATION "${existing.designation}" DETECTED.`;
        banner.classList.remove('hidden');
        document.getElementById('playlist-name').value = existing.designation;
        pGroup.style.opacity = '0.4';
        pGroup.style.pointerEvents = 'none';
        setPrivacy(existing.privacy);
    } else {
        banner.classList.add('hidden');
        pGroup.style.opacity = '1';
        pGroup.style.pointerEvents = 'auto';
    }
}

function setPrivacy(type) {
    activePrivacy = type;
    document.getElementById('priv-private').classList.toggle('active', type === 'private');
    document.getElementById('priv-public').classList.toggle('active', type === 'public');
}

function handleLogin() {
    const handle = document.getElementById('user-name').value.trim();
    const designation = document.getElementById('playlist-name').value.trim();
    const error = document.getElementById('login-error');

    if (!handle) { error.classList.remove('hidden'); return; }

    const existing = vibers.find(v => v.handle.toLowerCase() === handle.toLowerCase());

    if (existing) {
        activeViber = existing;
    } else {
        if (!designation) { error.textContent = 'DESIGNATION REQUIRED'; error.classList.remove('hidden'); return; }
        activeViber = {
            id: 'v' + Date.now(),
            handle,
            designation,
            privacy: activePrivacy,
            vibes: []
        };
        vibers.push(activeViber);
        saveVibers();
    }

    error.classList.add('hidden');
    syncDashboard();
    renderGrid();
    showView('dashboard');
}

function syncDashboard() {
    document.getElementById('nav-name').textContent = activeViber.handle;
    document.getElementById('nav-playlist').textContent = activeViber.designation;
    document.getElementById('nav-avatar').textContent = activeViber.handle[0].toUpperCase();
    document.getElementById('current-designation').textContent = activeViber.designation;
    updateDashPrivacyUI();
}

function updateDashPrivacyUI() {
    const isPub = activeViber.privacy === 'public';
    document.getElementById('stat-icon').textContent = isPub ? '🌍' : '🔒';
    document.getElementById('stat-label').textContent = `PUBLIC DOMAIN: ${isPub ? 'ON' : 'OFF'}`;
}

function toggleDashboardPrivacy() {
    activeViber.privacy = activeViber.privacy === 'public' ? 'private' : 'public';
    saveVibers();
    updateDashPrivacyUI();
}

function logout() {
    activeViber = null;
    showView('login-page');
    document.getElementById('user-name').value = '';
    document.getElementById('playlist-name').value = '';
    detectUser();
    renderMiniExplore();
}

// =============================================
// VIEW CONTROL
// =============================================
function showView(id) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById(id).classList.add('active');
    window.scrollTo(0, 0);

    if (id !== 'dashboard' && id !== 'guest-view') {
        stopAllAudio();
    }
}

function showTab(id) {
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    document.getElementById(id).classList.add('active');

    document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
    document.querySelectorAll('.mob-btn').forEach(b => b.classList.remove('active'));

    const activeLink = Array.from(document.querySelectorAll('.nav-link')).find(l => l.getAttribute('onclick').includes(`'${id}'`));
    if (activeLink) activeLink.classList.add('active');

    if (id === 'global-feed') renderGlobalFeed();
}

function stopAllAudio() {
    mainAudio.pause();
    guestAudio.pause();
}

// =============================================
// LOADING VIBES (UPLOAD)
// =============================================

function previewAudio(input) {
    if (input.files && input.files[0]) {
        queuedVibe = input.files[0];
        document.getElementById('audio-status').textContent = 'READY: ' + queuedVibe.name;
        document.getElementById('audio-status').style.color = 'var(--neon-green)';
    }
}

function previewThumb(input) {
    if (input.files && input.files[0]) {
        const reader = new FileReader();
        reader.onload = (e) => {
            queuedVisual = e.target.result;
            document.getElementById('thumb-preview-img').src = queuedVisual;
            document.getElementById('thumb-preview-wrap').classList.remove('hidden');
            document.getElementById('thumb-status').textContent = 'VISUAL LOADED';
            document.getElementById('thumb-status').style.color = 'var(--neon-green)';
        };
        reader.readAsDataURL(input.files[0]);
    }
}

function setTrackPrivacy(type) {
    queuedTrackPrivacy = type;
    document.getElementById('track-priv-private').classList.toggle('active', type === 'private');
    document.getElementById('track-priv-public').classList.toggle('active', type === 'public');
}

async function uploadVibe() {
    const title = document.getElementById('vibe-title').value.trim();
    const artist = document.getElementById('vibe-artist').value.trim();
    const btn = document.getElementById('btn-load-vibe');
    const err = document.getElementById('loader-error');

    if (!title || !queuedVibe) { err.classList.remove('hidden'); return; }
    err.classList.add('hidden');

    btn.textContent = 'INJECTING...';
    btn.disabled = true;

    try {
        const vibeId = 't' + Date.now();
        await saveFrequency(vibeId, queuedVibe);

        const newVibe = {
            id: vibeId,
            title,
            artist: artist || 'ANONYMOUS',
            visual: queuedVisual,
            privacy: queuedTrackPrivacy
        };

        activeViber.vibes.push(newVibe);
        saveVibers();

        // Reset
        document.getElementById('vibe-title').value = '';
        document.getElementById('vibe-artist').value = '';
        document.getElementById('audio-file').value = '';
        document.getElementById('thumb-file').value = '';
        document.getElementById('audio-status').textContent = 'SELECT FREQUENCY';
        document.getElementById('thumb-status').textContent = 'SELECT VISUAL';
        document.getElementById('thumb-preview-wrap').classList.add('hidden');
        queuedVibe = null;
        queuedVisual = null;
        setTrackPrivacy('public');

        renderGrid();
        showTab('my-grid');
    } catch (e) {
        console.error(e);
        alert('INJECTION FAILED. RETRY.');
    } finally {
        btn.textContent = 'INJECT INTO GRID';
        btn.disabled = false;
    }
}

function renderGrid() {
    const container = document.getElementById('grid-list');
    const badge = document.getElementById('track-count');
    container.innerHTML = '';
    badge.textContent = `${activeViber.vibes.length} VIBES`;

    if (activeViber.vibes.length === 0) {
        container.innerHTML = `
            <div class="empty-notif">
                <div class="empty-icon">⚡</div>
                <p>GRID EMPTY. LOAD VIBES TO COMMENCE.</p>
                <button class="btn-neon small" onclick="showTab('vibe-loader')">GO TO LOADER</button>
            </div>`;
        return;
    }

    activeViber.vibes.forEach((v, i) => {
        const card = document.createElement('div');
        const isPriv = v.privacy === 'private';
        card.className = `vibe-card ${activeVibeIdx === i ? 'active' : ''} ${isPriv ? 'is-private' : ''}`;
        card.innerHTML = `
            <img src="${v.visual || ''}" class="thumb" onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2250%22 height=%2250%22><rect width=%2250%22 height=%2250%22 fill=%22%23111%22/><text x=%2250%%22 y=%2250%%22 dominant-baseline=%22middle%22 text-anchor=%22middle%22 fill=%22%23333%22 font-size=%2220%22>⚡</text></svg>'">
            <div class="info" onclick="initVibe(${i})">
                <div class="title">${isPriv ? '🔒 ' : ''}${v.title}</div>
                <div class="artist">${v.artist}</div>
            </div>
            <div class="actions">
                <button class="act-btn" onclick="initVibe(${i})">${activeVibeIdx === i && isVibing ? '⏸' : '▶'}</button>
                <button class="act-btn del" onclick="deleteVibe(${i})">🗑</button>
            </div>
        `;
        container.appendChild(card);
    });
}

async function deleteVibe(i) {
    if (!confirm('DELETE FROM GRID?')) return;
    const v = activeViber.vibes[i];
    await deleteFrequency(v.id);
    activeViber.vibes.splice(i, 1);
    saveVibers();
    if (activeVibeIdx === i) { mainAudio.pause(); isVibing = false; activeVibeIdx = -1; }
    else if (activeVibeIdx > i) activeVibeIdx--;
    renderGrid();
}

// =============================================
// PLAYER LOGIC
// =============================================
async function initVibe(i) {
    if (i === activeVibeIdx) { vibeToggle(); return; }
    activeVibeIdx = i;
    const v = activeViber.vibes[i];
    if (activeBlobURL) URL.revokeObjectURL(activeBlobURL);

    try {
        const blob = await getFrequency(v.id);
        activeBlobURL = URL.createObjectURL(blob);
        mainAudio.src = activeBlobURL;
        mainAudio.play();
        isVibing = true;
        updatePlayerUI(v);
        renderGrid();
    } catch (e) {
        console.error(e);
    }
}

function vibeToggle() {
    if (activeVibeIdx === -1) return;
    if (isVibing) mainAudio.pause(); else mainAudio.play();
    isVibing = !isVibing;
    document.getElementById('p-play').textContent = isVibing ? '⏸' : '▶';
    renderGrid();
}

function vibeNext() { if (activeVibeIdx < activeViber.vibes.length - 1) initVibe(activeVibeIdx + 1); }
function vibePrev() { if (activeVibeIdx > 0) initVibe(activeVibeIdx - 1); }

function updatePlayerUI(v) {
    document.getElementById('p-title').textContent = v.title;
    document.getElementById('p-artist').textContent = v.artist;
    document.getElementById('p-thumb').src = v.visual || '';
    document.getElementById('p-play').textContent = '⏸';
}

function updatePProgress() {
    const fill = document.getElementById('seek-fill');
    const cur = document.getElementById('p-cur');
    if (mainAudio.duration) {
        fill.style.width = (mainAudio.currentTime / mainAudio.duration) * 100 + '%';
        cur.textContent = formatClock(mainAudio.currentTime);
    }
}

function vibeSeek(e) {
    const track = e.currentTarget;
    if (mainAudio.duration) mainAudio.currentTime = (e.offsetX / track.offsetWidth) * mainAudio.duration;
}

function vibeVol(v) { mainAudio.volume = v; }

function formatClock(sec) {
    if (isNaN(sec)) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
}

// =============================================
// GLOBAL FEED & EXPLORE
// =============================================
function showExplore() {
    loadVibers();
    showView('explore-view');
    renderGlobalFeed('feed-grid');
}

function exitExplore() { showView('login-page'); }

function renderMiniExplore() {
    loadVibers();
    // Only grids with at least one PUBLIC track
    const pub = vibers.filter(v => v.privacy === 'public' && v.vibes.some(track => track.privacy !== 'private'));
    const list = document.getElementById('mini-grid-list');
    list.innerHTML = '';
    if (pub.length === 0) { list.innerHTML = '<div class="mini-header" style="text-align:center">NO SIGNALS IN PUBLIC DOMAIN</div>'; return; }
    pub.slice(0, 5).forEach(v => {
        const card = document.createElement('div');
        card.className = 'mini-card';
        card.onclick = () => openGuest(v.id, 'login-page');
        card.innerHTML = `<div class="av">${v.handle[0]}</div><div class="text">${v.designation}</div>`;
        list.appendChild(card);
    });
}

function renderGlobalFeed(id = 'global-grid') {
    loadVibers();
    const query = (document.getElementById('feed-search')?.value || '').toLowerCase();
    const pub = vibers.filter(v =>
        v.privacy === 'public' &&
        v.vibes.some(track => track.privacy !== 'private') &&
        (!query || v.handle.toLowerCase().includes(query) || v.designation.toLowerCase().includes(query))
    );

    const container = document.getElementById(id);
    container.innerHTML = '';

    if (pub.length === 0) {
        container.innerHTML = '<div class="empty-notif" style="grid-column:1/-1">NO RESULTS IN THE GRID</div>';
        return;
    }

    pub.forEach(v => {
        const card = document.createElement('div');
        card.className = 'feed-card';
        card.onclick = () => openGuest(v.id, id === 'global-grid' ? 'dashboard' : 'explore-view');
        const publicCount = v.vibes.filter(track => track.privacy !== 'private').length;
        card.innerHTML = `
            <div class="ico">${v.handle[0]}</div>
            <div class="meta">
                <div class="t">${v.designation}</div>
                <div class="o">SIGNAL BY: ${v.handle.toUpperCase()} • ${publicCount} PUBLIC VIBES</div>
            </div>
        `;
        container.appendChild(card);
    });
}

function filterExplore() { renderGlobalFeed('feed-grid'); }

// =============================================
// GUEST LOGIC
// =============================================
function openGuest(id, returnPage) {
    loadVibers();
    guestViber = vibers.find(v => v.id === id);
    if (!guestViber) return;
    guestReturnView = returnPage;
    guestVibeIdx = -1;
    guestIsVibing = false;
    guestAudio.pause();
    document.getElementById('guest-owner').textContent = `${guestViber.handle.toUpperCase()}'S GRID`;
    renderGuestList();
    showView('guest-view');
}

function renderGuestList() {
    const list = document.getElementById('guest-vibe-list');
    list.innerHTML = '';
    // IMPORTANT: Strictly hide private tracks from guest view
    const publicVibes = guestViber.vibes.filter(v => v.privacy !== 'private');

    publicVibes.forEach((v, i) => {
        const item = document.createElement('div');
        item.className = 'vibe-card';
        // Need to find the REAL index in guestViber.vibes for initGuestVibe
        const realIdx = guestViber.vibes.indexOf(v);

        item.innerHTML = `
            <img src="${v.visual || ''}" class="thumb" onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2250%22 height=%2250%22><rect width=%2250%22 height=%2250%22 fill=%22%23111%22/><text x=%2250%%22 y=%2250%%22 dominant-baseline=%22middle%22 text-anchor=%22middle%22 fill=%22%23333%22 font-size=%2220%22>⚡</text></svg>'">
            <div class="info" onclick="initGuestVibe(${realIdx})">
                <div class="title">${v.title}</div>
                <div class="artist">${v.artist}</div>
            </div>
            <button class="act-btn" onclick="initGuestVibe(${realIdx})">${guestVibeIdx === realIdx && guestIsVibing ? '⏸' : '▶'}</button>
        `;
        list.appendChild(item);
    });
}

async function initGuestVibe(i) {
    if (i === guestVibeIdx) { guestToggle(); return; }
    guestVibeIdx = i;
    const v = guestViber.vibes[i];
    if (guestBlobURL) URL.revokeObjectURL(guestBlobURL);
    try {
        const blob = await getFrequency(v.id);
        guestBlobURL = URL.createObjectURL(blob);
        guestAudio.src = guestBlobURL;
        guestAudio.play();
        guestIsVibing = true;
        updateGuestPlayerUI(v);
        renderGuestList();
    } catch (e) { console.error(e); }
}

function guestToggle() {
    if (guestVibeIdx === -1) return;
    if (guestIsVibing) guestAudio.pause(); else guestAudio.play();
    guestIsVibing = !guestIsVibing;
    document.getElementById('g-play').textContent = guestIsVibing ? '⏸' : '▶';
    renderGuestList();
}

function guestNext() { if (guestVibeIdx < guestViber.vibes.length - 1) initGuestVibe(guestVibeIdx + 1); }
function guestPrev() { if (guestVibeIdx > 0) initGuestVibe(guestVibeIdx - 1); }

function updateGuestPlayerUI(v) {
    document.getElementById('g-title').textContent = v.title;
    document.getElementById('g-artist').textContent = v.artist;
    document.getElementById('g-thumb').src = v.visual || '';
    document.getElementById('g-play').textContent = '⏸';
}

function updateGProgress() {
    const fill = document.getElementById('g-fill');
    const cur = document.getElementById('g-cur');
    if (guestAudio.duration) {
        fill.style.width = (guestAudio.currentTime / guestAudio.duration) * 100 + '%';
        cur.textContent = formatClock(guestAudio.currentTime);
    }
}

function guestSeek(e) {
    const track = e.currentTarget;
    if (guestAudio.duration) guestAudio.currentTime = (e.offsetX / track.offsetWidth) * guestAudio.duration;
}

function closeGuest() {
    guestAudio.pause();
    showView(guestReturnView);
}
