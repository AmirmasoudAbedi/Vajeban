(() => {
  const FILES = { extended: 'vajeban_extended.csv', pos: 'vajeban_pos_included.csv' };
  const PAGE_SIZE = 40;
  const labels = { NOUN: 'اسم', VERB: 'فعل', ADJ: 'صفت', ADV: 'قید', CCONJ: 'حرف ربط', ADP: 'حرف اضافه' };
  const SAVED_KEY = 'vajeban:saved-entries:v1';
  const savedEntries = (() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
      return new Set(Array.isArray(saved) ? saved.filter((value) => typeof value === 'string') : []);
    } catch { return new Set(); }
  })();
  const state = { datasets: { extended: null, pos: null }, mode: 'extended', query: '', pos: '', page: 1, savedOnly: false, savedEntries, toastTimer: null };
  const $ = (id) => document.getElementById(id);
  const elements = {
    status: $('load-status'), dot: document.querySelector('.status-dot'), search: $('search-input'), posFilter: $('pos-filter-group'), posTrigger: $('pos-trigger'), posValue: $('pos-value'), posMenu: $('pos-menu'), table: $('results-table'),
    body: $('results-body'), empty: $('empty-state'), emptyTitle: $('empty-title'), emptyCopy: $('empty-copy'), savedFilter: $('saved-filter'), savedCount: $('saved-count'),
    results: $('result-count'), pageSummary: $('page-summary'), pageLabel: $('page-label'), prev: $('prev-page'), next: $('next-page'), toast: $('toast')
  };

  const number = (value) => new Intl.NumberFormat('fa-IR').format(value);
  const posOptions = [...document.querySelectorAll('.pos-option')];
  const favoriteKey = (row) => `${encodeURIComponent(row.word)}|${encodeURIComponent(row.parsi)}`;
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const normalized = (value) => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\u064B-\u065F\u0670]/g, '').replace(/[\u200c\u200e\u200f]/g, ' ').replace(/\s+/g, ' ').trim();

  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    const source = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
    for (let i = 0; i < source.length; i++) {
      const char = source[i];
      if (char === '"') {
        if (quoted && source[i + 1] === '"') { cell += '"'; i++; }
        else quoted = !quoted;
      } else if (char === ',' && !quoted) {
        row.push(cell); cell = '';
      } else if ((char === '\n' || char === '\r') && !quoted) {
        if (char === '\r' && source[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some((value) => value !== '')) rows.push(row);
        row = [];
      } else cell += char;
    }
    if (cell !== '' || row.length) { row.push(cell); if (row.some((value) => value !== '')) rows.push(row); }
    if (!rows.length) return { mode: null, rows: [] };

    const headers = rows.shift().map((header) => header.trim().replace(/^\uFEFF/, '').toLowerCase());
    const wordIndex = headers.indexOf('word'), parsiIndex = headers.indexOf('parsi');
    if (wordIndex < 0 || parsiIndex < 0) throw new Error('ساختار این پرونده با واژه‌نامه سازگار نیست.');
    const posIndex = headers.indexOf('upos');
    const mode = posIndex >= 0 && rows.some((row) => Boolean(row[posIndex])) ? 'pos' : 'extended';
    const data = new Array(rows.length);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const word = row[wordIndex] ?? '', parsi = row[parsiIndex] ?? '';
      data[i] = { word, parsi, upos: posIndex >= 0 ? (row[posIndex] ?? '') : '', search: normalized(`${word} ${parsi}`) };
    }
    return { mode, rows: data };
  }

  function computeStats(data) {
    const words = new Set(), translations = new Set();
    for (const row of data) {
      words.add(row.word);
      for (const translation of row.parsi.split(/[،,]/)) {
        const value = translation.trim();
        if (value) translations.add(value);
      }
    }
    return { words: words.size, translations: translations.size, rows: data.length };
  }

  function setStatus(message, kind = '') {
    elements.status.textContent = message;
    elements.dot.className = `status-dot${kind ? ` ${kind}` : ''}`;
  }

  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => elements.toast.classList.remove('show'), 2800);
  }

  function updateTabs() {
    elements.posFilter.hidden = state.mode !== 'pos';
    elements.table.dataset.mode = state.mode;
    $('tab-pos').querySelector('.tab-text small').textContent = 'واژه‌ها همراه با نقش دستوری';
    for (const mode of ['extended', 'pos']) {
      const button = $(`tab-${mode}`);
      button.setAttribute('aria-selected', String(state.mode === mode));
      const dataset = state.datasets[mode];
      $(`count-${mode}`).textContent = dataset ? `${number(dataset.stats.rows)} ردیف` : 'بارگذاری نشده';
    }
  }

  function syncPosSelect() {
    const selected = posOptions.find((option) => option.dataset.value === state.pos);
    elements.posValue.textContent = selected?.dataset.label || 'همهٔ نقش‌ها';
    posOptions.forEach((option) => option.setAttribute('aria-selected', String(option === selected)));
  }

  function syncSavedFilter() {
    elements.savedCount.textContent = number(state.savedEntries.size);
    elements.savedFilter.setAttribute('aria-pressed', String(state.savedOnly));
  }

  function persistSavedEntries() {
    try { localStorage.setItem(SAVED_KEY, JSON.stringify([...state.savedEntries])); return true; }
    catch { return false; }
  }

  async function copyEntry(text) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(text);
      showToast('واژه و برابر فارسی کپی شد');
    } catch {
      const field = document.createElement('textarea');
      field.value = text; field.setAttribute('readonly', '');
      field.style.position = 'fixed'; field.style.opacity = '0';
      document.body.appendChild(field); field.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch { copied = false; }
      field.remove();
      showToast(copied ? 'واژه و برابر فارسی کپی شد' : 'کپی در این مرورگر در دسترس نیست');
    }
  }

  function closePosMenu(returnFocus = false) {
    elements.posMenu.hidden = true;
    elements.posTrigger.setAttribute('aria-expanded', 'false');
    if (returnFocus) elements.posTrigger.focus();
  }

  function openPosMenu(focusSelected = false) {
    elements.posMenu.hidden = false;
    elements.posTrigger.setAttribute('aria-expanded', 'true');
    if (focusSelected) (posOptions.find((option) => option.dataset.value === state.pos) || posOptions[0]).focus();
  }

  function updateView() {
    const dataset = state.datasets[state.mode];
    updateTabs();
    syncPosSelect();
    syncSavedFilter();
    if (!dataset) {
      $('stat-words').textContent = '—'; $('stat-translations').textContent = '—'; $('stat-rows').textContent = '—';
      elements.results.textContent = '۰'; elements.body.innerHTML = '';
      elements.empty.hidden = false; elements.emptyTitle.textContent = 'داده‌ای برای نمایش نیست';
      elements.emptyCopy.textContent = state.mode === 'pos' && state.pos ? 'پروندهٔ واژه‌بان برچسب‌دار را در همین پوشه بگذار و صفحه را تازه‌سازی کن.' : 'پروندهٔ این مجموعه در دسترس نیست؛ صفحه را تازه‌سازی کن.';
      elements.pageSummary.textContent = 'پروندهٔ واژه‌نامه در دسترس نیست';
      elements.pageLabel.textContent = '۱ / ۱'; elements.prev.disabled = true; elements.next.disabled = true;
      return;
    }
    $('stat-words').textContent = number(dataset.stats.words);
    $('stat-translations').textContent = number(dataset.stats.translations);
    $('stat-rows').textContent = number(dataset.stats.rows);
    $('stat-detail').textContent = state.mode === 'pos' ? 'با برچسب دستوری' : 'از فایل گسترده';

    const query = normalized(state.query);
    const filtered = [];
    for (let i = 0; i < dataset.rows.length; i++) {
      const row = dataset.rows[i];
      if (query && !row.search.includes(query)) continue;
      if (state.mode === 'pos' && state.pos && row.upos !== state.pos) continue;
      if (state.savedOnly && !state.savedEntries.has(favoriteKey(row))) continue;
      filtered.push(row);
    }
    const total = filtered.length, pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    state.page = Math.min(state.page, pages);
    const start = (state.page - 1) * PAGE_SIZE;
    const slice = filtered.slice(start, start + PAGE_SIZE);
    elements.results.textContent = number(total);
    elements.body.innerHTML = slice.map((row, index) => {
      const key = favoriteKey(row), saved = state.savedEntries.has(key);
      const favoriteLabel = saved ? 'برداشتن از نشان‌شده‌ها' : 'افزودن به نشان‌شده‌ها';
      return `<tr><td class="favorite-col"><button class="favorite-button" type="button" data-key="${escapeHtml(key)}" aria-label="${favoriteLabel}" title="${favoriteLabel}" aria-pressed="${saved}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.7 5.5 6.1.9-4.4 4.3-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z"/></svg></button></td><td class="row-num">${number(start + index + 1)}</td><td class="word-cell"><button class="word-copy" type="button" data-copy="${escapeHtml(`${row.word} — ${row.parsi}`)}" aria-label="کپی واژه و برابر فارسی" title="کپی واژه و برابر فارسی"><span dir="auto">${escapeHtml(row.word)}</span></button></td><td class="translation-cell" data-label="برابر فارسی" dir="auto">${escapeHtml(row.parsi)}</td><td class="pos-cell" data-label="نقش دستوری">${row.upos ? `<span class="pos-chip">${escapeHtml(labels[row.upos] || row.upos)}</span>` : '<span class="pos-empty">—</span>'}</td></tr>`;
    }).join('');
    elements.empty.hidden = total !== 0;
    elements.emptyTitle.textContent = state.savedOnly && !state.savedEntries.size ? 'هنوز واژه‌ای نشان نشده' : 'واژه‌ای پیدا نشد';
    elements.emptyCopy.textContent = state.savedOnly && !state.savedEntries.size ? 'برای نگه‌داشتن واژه، ستارهٔ کنار آن را بزن.' : 'املای دیگری را امتحان کن یا فیلترها را تغییر بده.';
    elements.pageSummary.textContent = total ? `نمایش ${number(start + 1)} تا ${number(Math.min(start + PAGE_SIZE, total))} از ${number(total)} ردیف` : 'هیچ ردیفی با این جست‌وجو پیدا نشد';
    elements.pageLabel.textContent = `${number(state.page)} / ${number(pages)}`;
    elements.prev.disabled = state.page <= 1; elements.next.disabled = state.page >= pages;
  }

  async function loadDefaultFiles() {
    const attempts = await Promise.allSettled(Object.entries(FILES).map(async ([mode, path]) => {
      const response = await fetch(path);
      if (!response.ok) throw new Error('فایل پیدا نشد');
      const parsed = parseCsv(await response.text());
      if (!parsed.mode) throw new Error('فایل خالی است');
      state.datasets[parsed.mode || mode] = { rows: parsed.rows, stats: computeStats(parsed.rows), filename: path };
    }));
    const ready = attempts.filter((result) => result.status === 'fulfilled').length;
    if (ready) {
      if (!state.datasets.extended && state.datasets.pos) state.mode = 'pos';
      const totalRows = Object.values(state.datasets).filter(Boolean).reduce((sum, data) => sum + data.stats.rows, 0);
      setStatus(`${number(totalRows)} ردیف آمادهٔ جست‌وجو`, 'ready');
    } else {
      setStatus('پرونده‌های واژه‌نامه پیدا نشدند', 'error');
    }
    updateView();
  }

  document.querySelectorAll('.dataset-tab').forEach((button) => button.addEventListener('click', () => {
    state.mode = button.dataset.mode; state.pos = ''; state.page = 1; updateView();
  }));
  elements.search.addEventListener('input', () => { state.query = elements.search.value; state.page = 1; updateView(); });
  elements.savedFilter.addEventListener('click', () => {
    state.savedOnly = !state.savedOnly; state.page = 1; updateView();
  });
  elements.body.addEventListener('click', async (event) => {
    const favorite = event.target.closest('.favorite-button');
    if (favorite) {
      const key = favorite.dataset.key;
      if (state.savedEntries.has(key)) {
        state.savedEntries.delete(key); showToast('از نشان‌شده‌ها برداشته شد');
      } else {
        state.savedEntries.add(key); showToast('به نشان‌شده‌ها افزوده شد');
      }
      if (!persistSavedEntries()) showToast('ذخیره روی این دستگاه در دسترس نیست');
      updateView();
      return;
    }
    const copy = event.target.closest('.word-copy');
    if (copy) await copyEntry(copy.dataset.copy);
  });
  elements.posTrigger.addEventListener('click', () => {
    if (elements.posMenu.hidden) openPosMenu(); else closePosMenu();
  });
  elements.posTrigger.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault(); openPosMenu(true);
    } else if (event.key === 'Escape' && !elements.posMenu.hidden) {
      event.preventDefault(); closePosMenu();
    }
  });
  elements.posMenu.addEventListener('keydown', (event) => {
    const current = posOptions.indexOf(document.activeElement);
    let next = current;
    if (event.key === 'ArrowDown') next = (current + 1) % posOptions.length;
    else if (event.key === 'ArrowUp') next = (current - 1 + posOptions.length) % posOptions.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = posOptions.length - 1;
    else if (event.key === 'Escape') { event.preventDefault(); closePosMenu(true); return; }
    else return;
    event.preventDefault(); posOptions[next].focus();
  });
  posOptions.forEach((option) => option.addEventListener('click', () => {
    state.pos = option.dataset.value;
    if (state.pos) {
      state.mode = 'pos';
      if (!state.datasets.pos) showToast('پروندهٔ برچسب‌دار پیدا نشد؛ صفحه را تازه‌سازی کن');
    }
    state.page = 1; updateView(); closePosMenu(true);
  }));
  document.addEventListener('click', (event) => {
    if (!document.getElementById('pos-select').contains(event.target)) closePosMenu();
  });
  elements.prev.addEventListener('click', () => { if (state.page > 1) { state.page--; updateView(); } });
  elements.next.addEventListener('click', () => { state.page++; updateView(); });
  updateView();
  loadDefaultFiles();
})();
