package com.redland.extractor;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(
    name = "RedlandStorage",
    permissions = {
        @Permission(
            alias = "storage",
            strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }
        )
    }
)
public class RedlandStoragePlugin extends Plugin {

    private String sanitizeFileName(String raw, String fallback) {
        if (raw == null || raw.trim().isEmpty()) return fallback;
        return raw.replaceAll("[^a-zA-Z0-9._-]", "_");
    }

    private boolean needsLegacyStoragePermission() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
            && getPermissionState("storage") != PermissionState.GRANTED;
    }

    @PluginMethod
    public void saveImage(PluginCall call) {
        String base64 = call.getString("base64");
        if (base64 == null || base64.isEmpty()) {
            call.reject("Missing base64 image data");
            return;
        }
        if (needsLegacyStoragePermission()) {
            requestPermissionForAlias("storage", call, "handleSaveImagePermission");
            return;
        }
        performSaveImage(call);
    }

    @PermissionCallback
    private void handleSaveImagePermission(PluginCall call) {
        if (getPermissionState("storage") == PermissionState.GRANTED) {
            performSaveImage(call);
        } else {
            call.reject("Storage permission denied");
        }
    }

    private void performSaveImage(PluginCall call) {
        String base64 = call.getString("base64");
        String fileName = sanitizeFileName(call.getString("fileName"), "Redland_Report.png");
        byte[] bytes;
        try {
            bytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            call.reject("Invalid base64 image data", e);
            return;
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Images.Media.DISPLAY_NAME, fileName);
                values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
                values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Redland");
                values.put(MediaStore.Images.Media.IS_PENDING, 1);

                Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    call.reject("Failed to create MediaStore image entry");
                    return;
                }

                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) throw new IOException("Unable to open output stream");
                    out.write(bytes);
                }

                values.clear();
                values.put(MediaStore.Images.Media.IS_PENDING, 0);
                resolver.update(uri, values, null, null);

                JSObject ret = new JSObject();
                ret.put("savedPath", "Pictures/Redland/" + fileName);
                ret.put("contentUri", uri.toString());
                call.resolve(ret);
            } else {
                File dir = new File(
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES),
                    "Redland"
                );
                if (!dir.exists() && !dir.mkdirs()) {
                    call.reject("Failed to create Pictures/Redland directory");
                    return;
                }
                File outFile = new File(dir, fileName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                }
                MediaScannerConnection.scanFile(
                    getContext(),
                    new String[] { outFile.getAbsolutePath() },
                    new String[] { "image/png" },
                    null
                );
                JSObject ret = new JSObject();
                ret.put("savedPath", "Pictures/Redland/" + fileName);
                call.resolve(ret);
            }
        } catch (Exception e) {
            call.reject("Error saving image: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void saveCsv(PluginCall call) {
        String content = call.getString("content");
        if (content == null) {
            call.reject("Missing CSV content");
            return;
        }
        if (needsLegacyStoragePermission()) {
            requestPermissionForAlias("storage", call, "handleSaveCsvPermission");
            return;
        }
        performSaveCsv(call);
    }

    @PermissionCallback
    private void handleSaveCsvPermission(PluginCall call) {
        if (getPermissionState("storage") == PermissionState.GRANTED) {
            performSaveCsv(call);
        } else {
            call.reject("Storage permission denied");
        }
    }

    private void performSaveCsv(PluginCall call) {
        String content = call.getString("content");
        String fileName = sanitizeFileName(call.getString("fileName"), "Redland_Stats.csv");
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                values.put(MediaStore.Downloads.MIME_TYPE, "text/csv");
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Redland");
                values.put(MediaStore.Downloads.IS_PENDING, 1);

                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    call.reject("Failed to create MediaStore download entry");
                    return;
                }

                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) throw new IOException("Unable to open output stream");
                    out.write(bytes);
                }

                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(uri, values, null, null);

                JSObject ret = new JSObject();
                ret.put("savedPath", "Downloads/Redland/" + fileName);
                ret.put("contentUri", uri.toString());
                call.resolve(ret);
            } else {
                File dir = new File(
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                    "Redland"
                );
                if (!dir.exists() && !dir.mkdirs()) {
                    call.reject("Failed to create Downloads/Redland directory");
                    return;
                }
                File outFile = new File(dir, fileName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                }
                JSObject ret = new JSObject();
                ret.put("savedPath", "Downloads/Redland/" + fileName);
                call.resolve(ret);
            }
        } catch (Exception e) {
            call.reject("Error saving CSV: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        String base64 = call.getString("base64");
        String content = call.getString("content");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        String fileName = sanitizeFileName(call.getString("fileName"), "Redland_Export");
        String title = call.getString("title", "مشاركة تقرير Redland");

        byte[] bytes;
        if (base64 != null && !base64.isEmpty()) {
            bytes = Base64.decode(base64, Base64.DEFAULT);
        } else if (content != null) {
            bytes = content.getBytes(StandardCharsets.UTF_8);
        } else {
            call.reject("Nothing to share");
            return;
        }

        try {
            File outFile = new File(getContext().getCacheDir(), fileName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
            }

            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                outFile
            );

            Intent shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType(mimeType);
            shareIntent.putExtra(Intent.EXTRA_STREAM, uri);
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(shareIntent, title);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("Error sharing file: " + e.getMessage(), e);
        }
    }
}
