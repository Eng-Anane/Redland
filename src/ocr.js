import { createWorker, OEM } from 'tesseract.js';

/**
 * Crop a fractional region, upscale cleanly, and apply soft contrast stretching
 * (keeps anti-aliased edges intact for Tesseract LSTM accuracy).
 */
function cropAndStretchContrast(img, rx, ry, rw, rh, scale = 3.5) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const sx = Math.max(0, Math.floor(img.width * rx));
  const sy = Math.max(0, Math.floor(img.height * ry));
  const sw = Math.max(1, Math.min(img.width - sx, Math.floor(img.width * rw)));
  const sh = Math.max(1, Math.min(img.height - sy, Math.floor(img.height * rh)));

  canvas.width = Math.max(1, Math.floor(sw * scale));
  canvas.height = Math.max(1, Math.floor(sh * scale));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;

  // Soft contrast stretch: dark ink -> black, light background -> pure white
  const low = 85;
  const high = 185;
  const span = high - low;
  for (let i = 0; i < data.length; i += 4) {
    const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    let v;
    if (gray <= low) v = 0;
    else if (gray >= high) v = 255;
    else v = Math.round(((gray - low) / span) * 255);
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Preprocess an ADMIN PANEL screenshot into:
 * - infoPanelUrl: clean right-hand Info text box (avoids left border & top tabs)
 * - leftListUrl: left-hand large admin roster for fuzzy nickname verification
 * - backupUrl: wider fallback region
 */
export function preprocessAdminPanelImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        try {
          const infoPanelUrl = cropAndStretchContrast(img, 0.503, 0.275, 0.490, 0.680, 3.5);
          const leftListUrl = cropAndStretchContrast(img, 0.005, 0.175, 0.485, 0.720, 2.0);
          const backupUrl = cropAndStretchContrast(img, 0.460, 0.180, 0.535, 0.800, 2.5);
          resolve({
            infoPanelUrl,
            leftListUrl,
            backupUrl,
            thumbDataUrl: e.target.result
          });
        } catch (_) {
          resolve({
            infoPanelUrl: e.target.result,
            leftListUrl: e.target.result,
            backupUrl: e.target.result,
            thumbDataUrl: e.target.result
          });
        }
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function normalizeRoleWord(word) {
  const w = word.toLowerCase();
  if (w.startsWith('h')) return 'Helper';
  if (w.startsWith('a')) return 'Administrator';
  if (w.startsWith('c')) return 'Cm';
  return word;
}

function cleanExtractedName(raw) {
  if (!raw) return '';
  let s = raw.replace(/[|{}\[\]<>~`"'\\]/g, '').replace(/\s+/g, ' ').trim();
  s = s
    .replace(/^H[e3]lp[e3]r\b/i, 'Helper')
    .replace(/^Adm[i1l]n[i1l]strator\b/i, 'Administrator')
    .replace(/^Cm\b/i, 'Cm');
  return s;
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function extractAdminRosterCandidates(leftListText) {
  const candidates = [];
  const lines = (leftListText || '').split(/\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const m = line.match(/\b(H[e3]lp[e3]r|Adm[i1l]n[i1l]strator|Cm)\s+([A-Za-z0-9_.-]{2,})/i);
    if (m) {
      candidates.push(`${normalizeRoleWord(m[1])} ${m[2].replace(/[^A-Za-z0-9_.-]/g, '')}`);
    }
  }
  return candidates;
}

function snapNicknameToRoster(extractedName, leftListText) {
  if (!extractedName || !leftListText) return extractedName;
  const candidates = extractAdminRosterCandidates(leftListText);
  if (candidates.length === 0) return extractedName;

  const extractedLower = extractedName.toLowerCase();
  const exact = candidates.find((c) => c.toLowerCase() === extractedLower);
  if (exact) return exact;

  const extractedRole = extractedName.split(/\s+/)[0].toLowerCase();
  let best = null;
  let bestDist = Infinity;
  for (const cand of candidates) {
    const candRole = cand.split(/\s+/)[0].toLowerCase();
    if (candRole !== extractedRole) continue;
    const dist = levenshtein(extractedLower, cand.toLowerCase());
    if (dist < bestDist) {
      bestDist = dist;
      best = cand;
    }
  }
  const maxAllowed = extractedName.length >= 12 ? 3 : 2;
  return best && bestDist <= maxAllowed ? best : extractedName;
}

function extractHelperName(text, fileName, leftListText) {
  const lines = (text || '')
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let found = '';

  for (const line of lines) {
    const nickMatch = line.match(/(?:Player\s*)?n[i1l]ck\s*n[a-z0-9]{2,4}\s*[:;\-=\.]\s*(.+)$/i);
    if (nickMatch && nickMatch[1]) {
      const cleaned = cleanExtractedName(nickMatch[1]);
      if (cleaned && cleaned.length >= 3) {
        found = cleaned;
        break;
      }
    }
  }

  if (!found) {
    for (const line of lines) {
      if (/level\s*rights/i.test(line)) continue;
      const roleMatch = line.match(/\b(H[e3]lp[e3]r|Adm[i1l]n[i1l]strator|Cm)\s+([A-Za-z0-9_.-]{2,})/i);
      if (roleMatch) {
        found = `${normalizeRoleWord(roleMatch[1])} ${roleMatch[2].replace(/[^A-Za-z0-9_.-]/g, '')}`;
        break;
      }
    }
  }

  if (!found && fileName) {
    const baseName = fileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
    const fileRoleMatch = baseName.match(/\b(Helper|Administrator|Cm)\s+([A-Za-z0-9]{2,})/i);
    if (fileRoleMatch) {
      found = `${normalizeRoleWord(fileRoleMatch[1])} ${fileRoleMatch[2]}`;
    }
  }

  if (!found) return 'Helper (يرجى التعديل)';
  return snapNicknameToRoster(found, leftListText);
}

function parseHoursFromAfterColon(afterColon) {
  // 4-part format: D.HH:MM:SS (or OCR variant D:HH:MM:SS)
  const fourPart = afterColon.match(/\b(\d+)[.,:](\d{1,2})[:;.,](\d{2})[:;.,](\d{2})\b/);
  if (fourPart) {
    const d = parseInt(fourPart[1], 10);
    return d >= 1 ? `${d} Day` : `${parseInt(fourPart[2], 10)}`;
  }
  // 3-part format: HH:MM:SS
  const threePart = afterColon.match(/\b(\d{1,3})[:;.,](\d{2})[:;.,](\d{2})\b/);
  if (threePart) {
    const h = parseInt(threePart[1], 10);
    return h >= 24 ? `${Math.floor(h / 24)} Day` : `${h}`;
  }
  return '0';
}

/**
 * Parse raw OCR output from an Admin Panel screenshot into a Redland row object.
 */
export function parseAdminPanelText(rawText, fileName, defaults, leftListText = '') {
  const cleanText = (rawText || '').replace(/\r/g, '');
  const lines = cleanText
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const helper = extractHelperName(cleanText, fileName, leftListText);

  let flagged = '0';
  for (const line of lines) {
    if (/week[l1i]y\s*f[l1i]ags/i.test(line)) continue;
    const m = line.match(/F[l1i]agged\s*[:;\-=\.]?\s*(\d+)/i);
    if (m) {
      flagged = m[1];
      break;
    }
  }

  let rating = '0';
  let weeklyFlags = '0';
  for (const line of lines) {
    if (/week[l1i]y.*rat[i1l]ng/i.test(line)) {
      const afterColon = line.includes(':') ? line.split(':').slice(1).join(':') : line;
      const ratingNum = afterColon.match(/\b([0-5](?:[.,]\d+)?)\b/);
      if (ratingNum) rating = ratingNum[1].replace(',', '.');
      const bracketNum = afterColon.match(/[\[\(\{I|]\s*(\d+)\s*[\]\)\}I|]/);
      if (bracketNum) {
        weeklyFlags = bracketNum[1];
      } else {
        const allNums = afterColon.match(/\b\d+(?:[.,]\d+)?\b/g);
        if (allNums && allNums.length >= 2) weeklyFlags = allNums[1];
      }
      break;
    }
  }

  let hours = '0';
  for (const line of lines) {
    if (/last\s*week\s*t[i1l]me/i.test(line) && !/average/i.test(line)) {
      const afterColon = line.includes(':') ? line.split(':').slice(1).join(':').trim() : line;
      hours = parseHoursFromAfterColon(afterColon);
      break;
    }
  }

  return {
    id: 'row_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    helper,
    date: defaults.globalDate,
    server: defaults.serverName,
    rating,
    flagged,
    weeklyFlags,
    hours
  };
}

/**
 * Create an online Tesseract worker loading worker, WASM core, and language data via CDN.
 */
export async function createOnlineOcrWorker() {
  if (!navigator.onLine) {
    throw new Error('OFFLINE_MODE_BLOCKED');
  }
  const worker = await createWorker('eng', OEM.LSTM_ONLY);
  await worker.setParameters({
    tessedit_pageseg_mode: '6',
    preserve_interword_spaces: '1'
  });
  return worker;
}
