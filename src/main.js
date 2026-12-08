import './styles.css';
import html2canvas from 'html2canvas';
import {
  preprocessAdminPanelImage,
  parseAdminPanelText,
  createOnlineOcrWorker
} from './ocr.js';
import {
  savePngOutput,
  saveCsvOutput,
  sharePngOutput,
  shareCsvOutput,
  isAndroidNative
} from './nativeBridge.js';

const STORAGE_KEY = 'redland_extractor_state_v2';

function getTodayFormatted() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}/${m}/${d}`;
}

const state = {
  serverName: 'Redland',
  globalDate: getTodayFormatted(),
  emptyRowsCount: 15,
  sortBy: 'name_asc',
  rows: [],
  uploadedImages: [],
  activeTab: 'scan',
  searchQuery: '',
  posterFitMode: true,
  lastExportedPng: null
};

function loadPersistedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (typeof saved.serverName === 'string') state.serverName = saved.serverName;
    if (typeof saved.globalDate === 'string') state.globalDate = saved.globalDate;
    if (saved.emptyRowsCount !== undefined) state.emptyRowsCount = saved.emptyRowsCount;
    if (typeof saved.sortBy === 'string') state.sortBy = saved.sortBy;
    if (Array.isArray(saved.rows)) state.rows = saved.rows;
  } catch (_) {
    // Ignore corrupt localStorage entries
  }
}

function persistState() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        serverName: state.serverName,
        globalDate: state.globalDate,
        emptyRowsCount: state.emptyRowsCount,
        sortBy: state.sortBy,
        rows: state.rows
      })
    );
  } catch (_) {
    // Ignore storage quota errors
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const styles = {
    success: 'bg-emerald-950/95 border-emerald-500/60 text-emerald-100',
    error: 'bg-red-950/95 border-red-500/60 text-red-100',
    info: 'bg-zinc-900/95 border-white/15 text-zinc-100'
  };
  const icons = {
    success: 'fa-circle-check text-emerald-400',
    error: 'fa-circle-exclamation text-red-400',
    info: 'fa-circle-info text-sky-400'
  };
  const toast = document.createElement('div');
  toast.className = `pointer-events-auto border rounded-2xl px-4 py-3 shadow-2xl text-xs font-bold flex items-center gap-2.5 transition-all duration-300 ${styles[type] || styles.info}`;
  toast.innerHTML = `<i class="fa-solid ${icons[type] || icons.info} text-sm shrink-0"></i><span class="leading-relaxed">${escapeHtml(message)}</span>`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(-6px)';
    setTimeout(() => toast.remove(), 280);
  }, 3400);
}

function getSortedRows() {
  const copy = [...state.rows];
  switch (state.sortBy) {
    case 'name_asc':
      return copy.sort((a, b) => a.helper.localeCompare(b.helper));
    case 'rating_desc':
      return copy.sort((a, b) => parseFloat(b.rating || 0) - parseFloat(a.rating || 0));
    case 'flags_desc':
      return copy.sort((a, b) => parseInt(b.weeklyFlags || 0, 10) - parseInt(a.weeklyFlags || 0, 10));
    case 'flagged_desc':
      return copy.sort((a, b) => parseInt(b.flagged || 0, 10) - parseInt(a.flagged || 0, 10));
    default:
      return copy;
  }
}

function updateHeaderAndKpis() {
  const count = state.rows.length;
  const headerSub = document.getElementById('header-subtitle');
  if (headerSub) {
    headerSub.textContent = `${state.serverName || 'Redland'} • ${count} سجل محفوظ`;
  }

  const badge = document.getElementById('nav-rows-badge');
  if (badge) {
    badge.textContent = String(count);
    badge.classList.toggle('hidden', count === 0);
  }

  const kpiCount = document.getElementById('kpi-count');
  const kpiRating = document.getElementById('kpi-avg-rating');
  const kpiFlags = document.getElementById('kpi-total-flags');

  if (kpiCount) kpiCount.textContent = String(count);
  if (kpiRating) {
    const validRatings = state.rows.map((r) => parseFloat(r.rating)).filter((n) => !Number.isNaN(n));
    const avg = validRatings.length
      ? validRatings.reduce((acc, v) => acc + v, 0) / validRatings.length
      : 0;
    kpiRating.textContent = avg.toFixed(2);
  }
  if (kpiFlags) {
    const totalFlags = state.rows.reduce((acc, r) => acc + (parseInt(r.weeklyFlags, 10) || 0), 0);
    kpiFlags.textContent = String(totalFlags);
  }
}

function renderThumbnails() {
  const section = document.getElementById('thumbnails-section');
  const grid = document.getElementById('thumbnails-grid');
  const countSpan = document.getElementById('uploaded-count');
  const clearBtn = document.getElementById('clear-images-btn');
  if (!section || !grid || !countSpan) return;

  const hasImages = state.uploadedImages.length > 0;
  section.classList.toggle('hidden', !hasImages);
  if (clearBtn) clearBtn.classList.toggle('hidden', !hasImages);
  if (!hasImages) return;

  countSpan.textContent = String(state.uploadedImages.length);
  grid.innerHTML = '';

  state.uploadedImages.forEach((imgObj) => {
    const card = document.createElement('div');
    card.className = 'bg-[#09090d] border border-white/10 rounded-2xl overflow-hidden flex flex-col';
    card.innerHTML = `
      <div class="relative h-20 bg-black overflow-hidden">
        <img src="${imgObj.thumb}" alt="${escapeHtml(imgObj.name)}" class="w-full h-full object-cover opacity-85" />
        <button type="button" data-raw-id="${imgObj.id}" class="view-raw-btn absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-lg bg-black/85 border border-white/15 text-[10px] font-bold text-amber-300 flex items-center gap-1">
          <i class="fa-solid fa-bug"></i> OCR
        </button>
        <button type="button" data-remove-img-id="${imgObj.id}" class="remove-img-btn absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/80 text-zinc-300 hover:text-red-400 text-[10px] flex items-center justify-center">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
      <div class="px-2.5 py-1.5 text-[11px] font-bold text-zinc-200 truncate" dir="ltr">${escapeHtml(imgObj.helper)}</div>
    `;
    grid.appendChild(card);
  });

  grid.querySelectorAll('.view-raw-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = state.uploadedImages.find((x) => x.id === btn.dataset.rawId);
      if (!found) return;
      document.getElementById('modal-raw-text').textContent = found.rawText || '(لا يوجد نص مستخرج)';
      openModal('raw-ocr-modal');
    });
  });

  grid.querySelectorAll('.remove-img-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.uploadedImages = state.uploadedImages.filter((x) => x.id !== btn.dataset.removeImgId);
      renderThumbnails();
    });
  });
}

function renderEditorCards() {
  const container = document.getElementById('editor-cards');
  if (!container) return;
  container.innerHTML = '';

  const query = state.searchQuery.trim().toLowerCase();
  const filteredRows = query
    ? state.rows.filter((r) => r.helper.toLowerCase().includes(query) || r.server.toLowerCase().includes(query))
    : state.rows;

  if (state.rows.length === 0) {
    container.innerHTML = `
      <div class="py-10 px-4 text-center rounded-2xl border border-dashed border-white/10 bg-[#08080c] space-y-3">
        <div class="w-12 h-12 mx-auto rounded-2xl bg-zinc-800/80 text-zinc-400 flex items-center justify-center text-lg">
          <i class="fa-solid fa-table-cells"></i>
        </div>
        <p class="text-xs font-bold text-zinc-300">لا توجد بيانات مستخرجة بعد</p>
        <p class="text-[11px] text-zinc-500">ارفع لقطات ADMIN PANEL من تبويب المسح أو أضف صفوفاً يدوياً</p>
        <div class="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button type="button" id="empty-add-row-btn" class="touch-target px-4 py-2 rounded-2xl bg-red-600 text-white text-xs font-extrabold">
            <i class="fa-solid fa-plus ml-1"></i> إضافة صف يدوياً
          </button>
          <button type="button" id="empty-goto-scan-btn" class="touch-target px-4 py-2 rounded-2xl bg-zinc-800 text-zinc-200 border border-white/10 text-xs font-bold">
            <i class="fa-solid fa-images ml-1 text-red-400"></i> رفع لقطات الشاشة
          </button>
        </div>
      </div>
    `;
    document.getElementById('empty-add-row-btn')?.addEventListener('click', addManualRow);
    document.getElementById('empty-goto-scan-btn')?.addEventListener('click', () => switchTab('scan'));
    return;
  }

  if (filteredRows.length === 0) {
    container.innerHTML = `<div class="py-8 text-center text-xs text-zinc-400">لا توجد نتائج مطابقة للبحث "${escapeHtml(state.searchQuery)}"</div>`;
    return;
  }

  filteredRows.forEach((row, idx) => {
    const card = document.createElement('div');
    card.className = 'rounded-2xl bg-[#09090e] border border-white/10 p-3.5 space-y-2.5';
    card.innerHTML = `
      <div class="flex items-center gap-2" dir="ltr">
        <span class="w-6 h-6 shrink-0 rounded-lg bg-red-600/20 border border-red-500/30 text-red-300 text-[11px] font-mono font-bold flex items-center justify-center">${idx + 1}</span>
        <input type="text" data-id="${row.id}" data-field="helper" value="${escapeHtml(row.helper)}" placeholder="Helper Name" class="row-edit-input flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#121219] border border-white/10 focus:border-red-500 text-xs font-extrabold text-white" />
        <button type="button" data-del-id="${row.id}" class="delete-row-btn w-10 h-10 shrink-0 rounded-xl bg-red-950/40 hover:bg-red-600/30 text-red-400 border border-red-500/20 flex items-center justify-center transition" title="حذف">
          <i class="fa-solid fa-trash-can text-xs"></i>
        </button>
      </div>
      <div class="grid grid-cols-3 gap-2" dir="ltr">
        <label class="block">
          <span class="block text-[10px] text-zinc-400 font-bold mb-1">Rating</span>
          <input type="text" inputmode="decimal" data-id="${row.id}" data-field="rating" value="${escapeHtml(row.rating)}" class="row-edit-input w-full h-9 px-2 rounded-xl bg-[#121219] border border-white/10 focus:border-red-500 text-xs font-mono font-bold text-amber-300 text-center" />
        </label>
        <label class="block">
          <span class="block text-[10px] text-zinc-400 font-bold mb-1">W.Flags</span>
          <input type="text" inputmode="numeric" data-id="${row.id}" data-field="weeklyFlags" value="${escapeHtml(row.weeklyFlags)}" class="row-edit-input w-full h-9 px-2 rounded-xl bg-[#121219] border border-white/10 focus:border-red-500 text-xs font-mono font-bold text-white text-center" />
        </label>
        <label class="block">
          <span class="block text-[10px] text-zinc-400 font-bold mb-1">Flagged</span>
          <input type="text" inputmode="numeric" data-id="${row.id}" data-field="flagged" value="${escapeHtml(row.flagged)}" class="row-edit-input w-full h-9 px-2 rounded-xl bg-[#121219] border border-white/10 focus:border-red-500 text-xs font-mono font-bold text-white text-center" />
        </label>
        <label class="block">
          <span class="block text-[10px] text-zinc-400 font-bold mb-1">Hours</span>
          <input type="text" data-id="${row.id}" data-field="hours" value="${escapeHtml(row.hours)}" class="row-edit-input w-full h-9 px-2 rounded-xl bg-[#121219] border border-white/10 focus:border-red-500 text-xs font-bold text-emerald-300 text-center" />
        </label>
        <label class="block">
          <span class="block text-[10px] text-zinc-400 font-bold mb-1">Date</span>
          <input type="text" data-id="${row.id}" data-field="date" value="${escapeHtml(row.date)}" class="row-edit-input w-full h-9 px-2 rounded-xl bg-[#121219] border border-white/10 focus:border-red-500 text-[11px] font-mono text-zinc-200 text-center" />
        </label>
        <label class="block">
          <span class="block text-[10px] text-zinc-400 font-bold mb-1">Server</span>
          <input type="text" data-id="${row.id}" data-field="server" value="${escapeHtml(row.server)}" class="row-edit-input w-full h-9 px-2 rounded-xl bg-[#121219] border border-white/10 focus:border-red-500 text-xs font-bold text-red-400 text-center" />
        </label>
      </div>
    `;
    container.appendChild(card);
  });

  container.querySelectorAll('.row-edit-input').forEach((input) => {
    input.addEventListener('input', (e) => {
      const row = state.rows.find((r) => r.id === e.target.dataset.id);
      if (!row) return;
      row[e.target.dataset.field] = e.target.value;
      persistState();
      updateHeaderAndKpis();
      renderPosterTable();
    });
  });

  container.querySelectorAll('.delete-row-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const delId = btn.dataset.delId;
      state.rows = state.rows.filter((r) => r.id !== delId);
      state.uploadedImages = state.uploadedImages.filter((img) => img.id !== delId);
      persistState();
      renderAll();
    });
  });
}

function updatePosterScale() {
  const stage = document.getElementById('poster-stage');
  const wrapper = document.getElementById('poster-scale-wrapper');
  const target = document.getElementById('redland-capture-target');
  const fitLabel = document.getElementById('poster-fit-label');
  if (!stage || !wrapper || !target) return;

  if (fitLabel) {
    fitLabel.textContent = state.posterFitMode ? 'الحجم الكامل' : 'ملاءمة للشاشة';
  }

  wrapper.style.transform = '';
  wrapper.style.width = '';
  wrapper.style.height = '';

  if (!state.posterFitMode) return;

  const availableWidth = stage.clientWidth - 20;
  const posterWidth = target.scrollWidth || 600;
  if (availableWidth > 0 && posterWidth > availableWidth) {
    const scale = availableWidth / posterWidth;
    wrapper.style.width = `${posterWidth}px`;
    wrapper.style.transform = `scale(${scale})`;
    wrapper.style.height = `${Math.ceil(target.offsetHeight * scale)}px`;
  }
}

function renderPosterTable() {
  const titleEl = document.getElementById('poster-server-title');
  const tbody = document.getElementById('poster-tbody');
  if (!titleEl || !tbody) return;

  titleEl.textContent = state.serverName || 'Redland';
  tbody.innerHTML = '';

  getSortedRows().forEach((row) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="cell-white">${escapeHtml(row.helper)}</td>
      <td class="cell-white">${escapeHtml(row.date)}</td>
      <td class="cell-server">${escapeHtml(row.server)}</td>
      <td class="cell-white">${escapeHtml(row.rating)}</td>
      <td class="cell-white">${escapeHtml(row.flagged)}</td>
      <td class="cell-white">${escapeHtml(row.weeklyFlags)}</td>
      <td class="cell-white">${escapeHtml(row.hours)}</td>
    `;
    tbody.appendChild(tr);
  });

  const emptyCount = Math.max(0, parseInt(state.emptyRowsCount, 10) || 0);
  for (let i = 0; i < emptyCount; i++) {
    const tr = document.createElement('tr');
    tr.className = 'empty-filler-row';
    tr.innerHTML = '<td></td><td></td><td></td><td></td><td></td><td></td><td></td>';
    tbody.appendChild(tr);
  }

  requestAnimationFrame(updatePosterScale);
}

function renderAll() {
  updateHeaderAndKpis();
  renderThumbnails();
  renderEditorCards();
  renderPosterTable();
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
  });
  document.querySelectorAll('[data-nav-tab]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.navTab === tabName);
  });
  if (tabName === 'poster') {
    requestAnimationFrame(updatePosterScale);
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('hidden');
  el.classList.add('flex');
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('hidden');
  el.classList.remove('flex');
}

async function checkInternetReachability() {
  if (!navigator.onLine) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    await fetch('https://cdn.jsdelivr.net/npm/tesseract.js@5/package.json', {
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal
    });
    return true;
  } catch (_) {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function enforceOnlineOnly(showFeedback = false) {
  const gate = document.getElementById('offline-gate-overlay');
  const badge = document.getElementById('online-mode-badge');
  const online = await checkInternetReachability();

  if (gate) {
    gate.classList.toggle('hidden', online);
    gate.classList.toggle('flex', !online);
  }
  if (badge) {
    badge.textContent = online ? 'Online Only' : 'Offline';
    badge.className = online
      ? 'px-1.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold shrink-0'
      : 'px-1.5 py-0.5 rounded-md bg-red-500/20 border border-red-500/40 text-red-300 text-[10px] font-bold shrink-0';
  }
  if (showFeedback) {
    showToast(online ? 'تم التحقق: الاتصال بالإنترنت نشط.' : 'لا يزال الاتصال بالإنترنت غير متاح.', online ? 'success' : 'error');
  }
  return online;
}

async function computeFileFingerprint(file) {
  try {
    const buf = await file.arrayBuffer();
    if (window.crypto?.subtle) {
      const hashBuf = await window.crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(hashBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    const bytes = new Uint8Array(buf);
    let h = 2166136261;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 16777619);
    }
    return `fnv_${bytes.length}_${(h >>> 0).toString(16)}`;
  } catch (_) {
    return `meta_${file.name}_${file.size}_${file.lastModified}`;
  }
}

function findDuplicateRow(parsedRow) {
  const targetHelper = String(parsedRow.helper || '').trim().toLowerCase();
  const isPlaceholder = !targetHelper || targetHelper.includes('يرجى التعديل');
  return state.rows.find((existing) => {
    if (parsedRow.imageHash && existing.imageHash && existing.imageHash === parsedRow.imageHash) {
      return true;
    }
    const existingHelper = String(existing.helper || '').trim().toLowerCase();
    if (!isPlaceholder && existingHelper === targetHelper) {
      return true;
    }
    return (
      existingHelper === targetHelper &&
      String(existing.rating) === String(parsedRow.rating) &&
      String(existing.flagged) === String(parsedRow.flagged) &&
      String(existing.weeklyFlags) === String(parsedRow.weeklyFlags) &&
      String(existing.hours) === String(parsedRow.hours)
    );
  });
}

async function processUploadedFiles(files) {
  const fileList = Array.from(files || []);
  if (fileList.length === 0) return;
  const imageFiles = fileList.filter((f) => f.type.startsWith('image/'));
  if (imageFiles.length === 0) {
    showToast('يرجى اختيار ملفات صور صالحة (PNG, JPG, WEBP).', 'error');
    return;
  }
  const isOnline = await enforceOnlineOnly(false);
  if (!isOnline) {
    showToast('التطبيق يعمل أونلاين فقط. يرجى الاتصال بالإنترنت أولاً.', 'error');
    return;
  }

  const progressWrapper = document.getElementById('progress-wrapper');
  const progressLabel = document.getElementById('progress-label');
  const progressPercent = document.getElementById('progress-percent');
  const progressBar = document.getElementById('progress-bar');
  const statusBadge = document.getElementById('ocr-status-badge');

  progressWrapper.classList.remove('hidden');
  if (statusBadge) statusBadge.innerHTML = '<i class="fa-solid fa-spinner fa-spin text-amber-400"></i> جاري القراءة';

  let worker = null;
  try {
    let extractedCount = 0;
    let skippedDuplicateCount = 0;

    for (let i = 0; i < imageFiles.length; i++) {
      const file = imageFiles[i];
      const pct = Math.round((i / imageFiles.length) * 100);
      progressLabel.innerHTML = `<i class="fa-solid fa-spinner fa-spin text-red-400"></i><span>تحليل (${i + 1}/${imageFiles.length}): ${escapeHtml(file.name)}</span>`;
      progressPercent.textContent = `${pct}%`;
      progressBar.style.width = `${pct}%`;

      const fileHash = await computeFileFingerprint(file);
      if (state.rows.some((r) => r.imageHash === fileHash)) {
        skippedDuplicateCount++;
        continue;
      }

      if (!worker) {
        worker = await createOnlineOcrWorker();
      }

      const { infoPanelUrl, leftListUrl, backupUrl, thumbDataUrl } = await preprocessAdminPanelImage(file);
      const primaryRes = await worker.recognize(infoPanelUrl);
      let finalText = primaryRes.data.text || '';

      if (!/Weekly|Flagged|nickname/i.test(finalText)) {
        const backupRes = await worker.recognize(backupUrl);
        finalText = `${finalText}\n${backupRes.data.text || ''}`;
      }

      let leftListText = '';
      try {
        const leftRes = await worker.recognize(leftListUrl);
        leftListText = leftRes.data.text || '';
      } catch (_) {}

      const parsedRow = parseAdminPanelText(
        finalText,
        file.name,
        { globalDate: state.globalDate, serverName: state.serverName },
        leftListText
      );
      parsedRow.imageHash = fileHash;

      if (findDuplicateRow(parsedRow)) {
        skippedDuplicateCount++;
        continue;
      }

      state.rows.push(parsedRow);
      state.uploadedImages.push({
        id: parsedRow.id,
        name: file.name,
        thumb: thumbDataUrl,
        rawText: finalText.trim(),
        helper: parsedRow.helper
      });
      extractedCount++;
    }

    progressBar.style.width = '100%';
    progressPercent.textContent = '100%';
    if (statusBadge) statusBadge.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span> تم الاستخراج';
    persistState();
    renderAll();

    if (extractedCount > 0 && skippedDuplicateCount > 0) {
      showToast(`تم استخراج ${extractedCount} صورة وتجاهل ${skippedDuplicateCount} مكررة.`, 'success');
    } else if (extractedCount === 0 && skippedDuplicateCount > 0) {
      showToast('تم منع التكرار: بيانات هذه الصورة مضافة مسبقاً.', 'info');
    } else if (extractedCount > 0) {
      showToast(`تم استخراج بيانات ${extractedCount} صورة أونلاين بنجاح!`, 'success');
    }
  } catch (err) {
    console.error('Offline OCR failed:', err);
    showToast('تعذر قراءة الصورة تلقائياً، يمكنك التعديل يدوياً في تبويب البيانات.', 'error');
  } finally {
    if (worker) await worker.terminate();
    setTimeout(() => progressWrapper.classList.add('hidden'), 1100);
  }
}

async function generatePosterDataUrl() {
  const target = document.getElementById('redland-capture-target');
  const wrapper = document.getElementById('poster-scale-wrapper');
  if (!target || !wrapper) throw new Error('Poster target not found');

  const prevTransform = wrapper.style.transform;
  const prevWidth = wrapper.style.width;
  const prevHeight = wrapper.style.height;

  wrapper.style.transform = 'none';
  wrapper.style.width = `${target.scrollWidth || 640}px`;
  wrapper.style.height = 'auto';
  target.classList.add('is-capturing');

  try {
    const canvas = await html2canvas(target, {
      scale: 2,
      backgroundColor: '#050507',
      useCORS: true,
      allowTaint: true,
      logging: false
    });
    const safeName = (state.serverName || 'Redland').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeDate = (state.globalDate || 'report').replace(/[\\/]/g, '-');
    const fileName = `${safeName}_Report_${safeDate}.png`;
    return {
      dataUrl: canvas.toDataURL('image/png'),
      fileName
    };
  } finally {
    target.classList.remove('is-capturing');
    wrapper.style.transform = prevTransform;
    wrapper.style.width = prevWidth;
    wrapper.style.height = prevHeight;
  }
}

async function handleExportPng(autoSave = true) {
  showToast('جاري إنشاء صورة البوستر عالية الدقة...', 'info');
  try {
    const { dataUrl, fileName } = await generatePosterDataUrl();
    state.lastExportedPng = { dataUrl, fileName };

    let savedHint = 'اضغط مشاركة أو حفظ لتنزيل الصورة.';
    if (autoSave) {
      const result = await savePngOutput(dataUrl, fileName);
      savedHint = result.native
        ? `تم الحفظ مباشرة في المعرض: ${result.location}`
        : `تم تنزيل الملف: ${result.location}`;
      showToast(result.native ? `تم حفظ الصورة في ${result.location}` : 'تم تنزيل صورة البوستر!', 'success');
    }

    document.getElementById('exported-preview-img').src = dataUrl;
    document.getElementById('export-saved-path-hint').textContent = savedHint;
    openModal('export-preview-modal');
  } catch (err) {
    console.error(err);
    showToast('حدث خطأ أثناء توليد صورة البوستر.', 'error');
  }
}

async function handleSharePng() {
  try {
    showToast('جاري تجهيز الصورة للمشاركة...', 'info');
    const payload = state.lastExportedPng || (await generatePosterDataUrl());
    state.lastExportedPng = payload;
    await sharePngOutput(payload.dataUrl, payload.fileName, `تقرير ${state.serverName || 'Redland'}`);
  } catch (err) {
    console.error(err);
    showToast('تعذر فتح نافذة المشاركة.', 'error');
  }
}

function buildCsvPayload() {
  const sorted = getSortedRows();
  if (sorted.length === 0) return null;
  const headers = ['Helper', 'Date', 'Server', 'Weekly Average Rating', 'Flagged', 'Weekly Flags', 'Hours'];
  const lines = [headers.join(',')];
  sorted.forEach((r) => {
    lines.push(
      [r.helper, r.date, r.server, r.rating, r.flagged, r.weeklyFlags, r.hours]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',')
    );
  });
  const safeName = (state.serverName || 'Redland').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeDate = (state.globalDate || 'stats').replace(/[\\/]/g, '-');
  return {
    csvText: lines.join('\n'),
    fileName: `${safeName}_Stats_${safeDate}.csv`
  };
}

async function handleExportCsv() {
  const payload = buildCsvPayload();
  if (!payload) return showToast('الجدول فارغ، أضف صفوفاً أولاً.', 'error');
  try {
    const res = await saveCsvOutput(payload.csvText, payload.fileName);
    showToast(
      res.native ? `تم حفظ ملف CSV في ${res.location}` : 'تم تنزيل ملف CSV بنجاح!',
      'success'
    );
  } catch (err) {
    console.error(err);
    showToast('تعذر حفظ ملف CSV.', 'error');
  }
}

async function handleShareCsv() {
  const payload = buildCsvPayload();
  if (!payload) return showToast('الجدول فارغ، أضف صفوفاً أولاً.', 'error');
  try {
    await shareCsvOutput(payload.csvText, payload.fileName);
  } catch (err) {
    console.error(err);
    showToast('تعذر مشاركة ملف CSV.', 'error');
  }
}

async function copyTableToClipboard() {
  const sorted = getSortedRows();
  if (sorted.length === 0) return showToast('لا توجد بيانات لنسخها.', 'error');
  const header = 'Helper\tDate\tServer\tWeekly Average Rating\tFlagged\tWeekly Flags\tHours';
  const body = sorted
    .map((r) => `${r.helper}\t${r.date}\t${r.server}\t${r.rating}\t${r.flagged}\t${r.weeklyFlags}\t${r.hours}`)
    .join('\n');
  const text = `${header}\n${body}`;

  try {
    await navigator.clipboard.writeText(text);
  } catch (_) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
  }
  showToast('تم نسخ الجدول إلى الحافظة!', 'success');
}

function addManualRow() {
  state.rows.push({
    id: 'row_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    helper: 'Helper New',
    date: state.globalDate,
    server: state.serverName,
    rating: '5',
    flagged: '0',
    weeklyFlags: '0',
    hours: '0'
  });
  persistState();
  renderAll();
}

window.addEventListener('DOMContentLoaded', () => {
  loadPersistedState();

  // Sync settings inputs with persisted state
  const serverInput = document.getElementById('server-name-input');
  const dateInput = document.getElementById('global-date-input');
  const emptyInput = document.getElementById('empty-rows-input');
  const sortSelect = document.getElementById('sort-select');

  if (serverInput) serverInput.value = state.serverName;
  if (dateInput) dateInput.value = state.globalDate;
  if (emptyInput) emptyInput.value = String(state.emptyRowsCount);
  if (sortSelect) sortSelect.value = state.sortBy;

  renderAll();

  // Navigation tabs
  document.querySelectorAll('[data-nav-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.navTab;
      if (target === 'quick-save') {
        switchTab('poster');
        setTimeout(() => handleExportPng(true), 220);
      } else {
        switchTab(target);
      }
    });
  });

  document.getElementById('goto-data-from-scan')?.addEventListener('click', () => switchTab('data'));

  // File & camera pickers
  const fileInput = document.getElementById('file-input');
  const cameraInput = document.getElementById('camera-input');
  const dropZone = document.getElementById('drop-zone');

  document.getElementById('pick-gallery-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    fileInput?.click();
  });
  document.getElementById('pick-camera-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    cameraInput?.click();
  });
  dropZone?.addEventListener('click', () => fileInput?.click());

  fileInput?.addEventListener('change', (e) => {
    const picked = Array.from(e.target.files || []);
    fileInput.value = '';
    processUploadedFiles(picked);
  });
  cameraInput?.addEventListener('change', (e) => {
    const picked = Array.from(e.target.files || []);
    cameraInput.value = '';
    processUploadedFiles(picked);
  });
  dropZone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('border-red-500');
  });
  dropZone?.addEventListener('dragleave', () => dropZone.classList.remove('border-red-500'));
  dropZone?.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('border-red-500');
    processUploadedFiles(e.dataTransfer.files);
  });

  document.getElementById('clear-images-btn')?.addEventListener('click', () => {
    state.uploadedImages = [];
    renderThumbnails();
  });

  // Settings listeners
  serverInput?.addEventListener('input', (e) => {
    state.serverName = e.target.value;
    state.rows.forEach((r) => (r.server = e.target.value));
    persistState();
    renderAll();
  });

  dateInput?.addEventListener('input', (e) => {
    state.globalDate = e.target.value;
    state.rows.forEach((r) => (r.date = e.target.value));
    persistState();
    renderAll();
  });

  document.getElementById('today-date-btn')?.addEventListener('click', () => {
    const today = getTodayFormatted();
    state.globalDate = today;
    if (dateInput) dateInput.value = today;
    state.rows.forEach((r) => (r.date = today));
    persistState();
    renderAll();
  });

  const setEmptyRows = (val) => {
    const clamped = Math.max(0, Math.min(40, parseInt(val, 10) || 0));
    state.emptyRowsCount = clamped;
    if (emptyInput) emptyInput.value = String(clamped);
    persistState();
    renderPosterTable();
  };

  emptyInput?.addEventListener('input', (e) => setEmptyRows(e.target.value));
  document.getElementById('empty-rows-dec')?.addEventListener('click', () => setEmptyRows((parseInt(state.emptyRowsCount, 10) || 0) - 1));
  document.getElementById('empty-rows-inc')?.addEventListener('click', () => setEmptyRows((parseInt(state.emptyRowsCount, 10) || 0) + 1));

  sortSelect?.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    persistState();
    renderPosterTable();
  });

  // Data editor listeners
  document.getElementById('search-rows-input')?.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderEditorCards();
  });
  document.getElementById('add-row-btn')?.addEventListener('click', addManualRow);
  document.getElementById('clear-rows-btn')?.addEventListener('click', () => {
    if (state.rows.length === 0) return;
    openModal('confirm-clear-modal');
  });
  document.getElementById('cancel-clear-btn')?.addEventListener('click', () => closeModal('confirm-clear-modal'));
  document.getElementById('confirm-clear-btn')?.addEventListener('click', () => {
    state.rows = [];
    state.uploadedImages = [];
    persistState();
    renderAll();
    closeModal('confirm-clear-modal');
    showToast('تم تفريغ الجدول.', 'info');
  });

  // Poster & Export listeners
  document.getElementById('toggle-poster-fit-btn')?.addEventListener('click', () => {
    state.posterFitMode = !state.posterFitMode;
    updatePosterScale();
  });
  window.addEventListener('resize', () => {
    if (state.activeTab === 'poster') updatePosterScale();
  });

  document.getElementById('header-save-png-btn')?.addEventListener('click', () => handleExportPng(true));
  document.getElementById('export-png-btn')?.addEventListener('click', () => handleExportPng(true));
  document.getElementById('share-png-btn')?.addEventListener('click', handleSharePng);
  document.getElementById('export-csv-btn')?.addEventListener('click', handleExportCsv);
  document.getElementById('share-csv-btn')?.addEventListener('click', handleShareCsv);
  document.getElementById('copy-table-text-btn')?.addEventListener('click', copyTableToClipboard);

  // Modals
  document.getElementById('close-raw-modal-btn')?.addEventListener('click', () => closeModal('raw-ocr-modal'));
  document.getElementById('close-export-modal-btn')?.addEventListener('click', () => closeModal('export-preview-modal'));
  document.getElementById('modal-save-again-btn')?.addEventListener('click', async () => {
    if (!state.lastExportedPng) return;
    const res = await savePngOutput(state.lastExportedPng.dataUrl, state.lastExportedPng.fileName);
    showToast(res.native ? `تم الحفظ في ${res.location}` : 'تم تنزيل الصورة!', 'success');
  });
  document.getElementById('modal-share-btn')?.addEventListener('click', handleSharePng);

  if (isAndroidNative()) {
    const badge = document.getElementById('ocr-status-badge');
    if (badge) badge.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span> Android Online';
  }

  enforceOnlineOnly(false);
  window.addEventListener('online', () => enforceOnlineOnly(true));
  window.addEventListener('offline', () => enforceOnlineOnly(false));
  document.getElementById('retry-online-btn')?.addEventListener('click', () => enforceOnlineOnly(true));
});
