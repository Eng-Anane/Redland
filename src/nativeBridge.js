import { Capacitor, registerPlugin } from '@capacitor/core';

const RedlandStorage = registerPlugin('RedlandStorage');

/**
 * Returns true when running inside the Capacitor Android native shell.
 */
export function isAndroidNative() {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

function triggerBrowserDownload(url, fileName) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

/**
 * Save a PNG dataUrl either to Android Gallery (Pictures/Redland) or browser downloads.
 */
export async function savePngOutput(dataUrl, fileName) {
  if (isAndroidNative()) {
    const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    const res = await RedlandStorage.saveImage({ base64, fileName });
    return { native: true, location: res.savedPath || 'Pictures/Redland' };
  }
  triggerBrowserDownload(dataUrl, fileName);
  return { native: false, location: fileName };
}

/**
 * Save a CSV string (with UTF-8 BOM) either to Android Downloads/Redland or browser downloads.
 */
export async function saveCsvOutput(csvText, fileName) {
  const bomCsv = '\uFEFF' + csvText;
  if (isAndroidNative()) {
    const res = await RedlandStorage.saveCsv({ content: bomCsv, fileName });
    return { native: true, location: res.savedPath || 'Downloads/Redland' };
  }
  const blob = new Blob([bomCsv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  triggerBrowserDownload(url, fileName);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { native: false, location: fileName };
}

/**
 * Share a PNG image using Android native share sheet (or Web Share API fallback).
 */
export async function sharePngOutput(dataUrl, fileName, title = 'تقرير Redland') {
  if (isAndroidNative()) {
    const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    await RedlandStorage.shareFile({
      base64,
      fileName,
      mimeType: 'image/png',
      title
    });
    return { shared: true };
  }

  if (navigator.share && navigator.canShare) {
    const resp = await fetch(dataUrl);
    const blob = await resp.blob();
    const file = new File([blob], fileName, { type: 'image/png' });
    if (navigator.canShare({ files: [file] })) {
      await navigator.share({ title, files: [file] });
      return { shared: true };
    }
  }

  triggerBrowserDownload(dataUrl, fileName);
  return { shared: false };
}

/**
 * Share a CSV file using Android native share sheet (or browser download fallback).
 */
export async function shareCsvOutput(csvText, fileName, title = 'إحصائيات Redland CSV') {
  const bomCsv = '\uFEFF' + csvText;
  if (isAndroidNative()) {
    await RedlandStorage.shareFile({
      content: bomCsv,
      fileName,
      mimeType: 'text/csv',
      title
    });
    return { shared: true };
  }

  const blob = new Blob([bomCsv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  triggerBrowserDownload(url, fileName);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { shared: false };
}
