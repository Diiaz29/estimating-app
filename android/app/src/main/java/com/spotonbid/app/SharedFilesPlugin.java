package com.spotonbid.app;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import android.widget.Toast;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/** Keeps photos and PDFs sent with the phone's Share button, and hands them to the site. src/lib/sharedFiles.ts is the other half. */
@CapacitorPlugin(name = "SharedFiles")
public class SharedFilesPlugin extends Plugin {

    private static final long MAX_BYTES = 25_000_000;
    private static final int MAX_FILES = 10;
    private static final String KEPT = "com.spotonbid.app.KEPT";

    /** Called for what started the app too. Copied right away, because the other app only lends the file for a moment. */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        keep(getContext(), intent);
    }

    private static void keep(Context context, Intent intent) {
        // Opening the app again from the list of recent ones brings the same share back. It was kept the first time.
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0 || intent.getBooleanExtra(KEPT, false)) return;
        List<Uri> shared = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            Uri one = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
            if (one != null) shared.add(one);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
            List<Uri> many = IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri.class);
            if (many != null) shared.addAll(many);
        } else return;
        intent.putExtra(KEPT, true);
        int kept = 0;
        for (Uri uri : shared) if (kept < MAX_FILES && keepOne(context, uri)) kept++;
        if (kept < shared.size() || kept == 0) Toast.makeText(context, R.string.share_problem, Toast.LENGTH_LONG).show();
    }

    private static boolean keepOne(Context context, Uri uri) {
        // Any app can send an address. Only take files another app lends, never one of this app's own.
        String from = uri.getAuthority();
        if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()) || from == null || from.contains(context.getPackageName())) return false;
        ContentResolver files = context.getContentResolver();
        String type = files.getType(uri);
        if (type == null || !(type.startsWith("image/") || type.equals("application/pdf"))) return false;
        File copy = new File(folder(context), String.format(Locale.ROOT, "%013d_%s_%s", System.currentTimeMillis(), UUID.randomUUID().toString().substring(0, 8), nameOf(files, uri, type)));
        try (InputStream in = files.openInputStream(uri); OutputStream out = new FileOutputStream(copy)) {
            if (in == null) throw new IOException("nothing to read");
            byte[] part = new byte[65536];
            long size = 0;
            for (int read; (read = in.read(part)) != -1; ) {
                if ((size += read) > MAX_BYTES) throw new IOException("too big");
                out.write(part, 0, read);
            }
            return true;
        } catch (IOException | SecurityException problem) {
            Logger.error("Shared file", problem);
            copy.delete();
            return false;
        }
    }

    private static String nameOf(ContentResolver files, Uri uri, String type) {
        String name = null;
        try (Cursor row = files.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (row != null && row.moveToFirst()) name = row.getString(0);
        } catch (RuntimeException ignored) {
            // Some apps don't say. It gets a plain name instead.
        }
        String safe = name == null || name.isBlank() ? "shared" : name.replaceAll("[/\\\\\\p{Cntrl}]", "-");
        String ending = MimeTypeMap.getSingleton().getExtensionFromMimeType(type);
        if (ending != null && typeOf(safe).isEmpty()) safe += "." + ending;
        return safe.substring(Math.max(0, safe.length() - 80));
    }

    private static String typeOf(String name) {
        String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT));
        return type == null ? "" : type;
    }

    private static File folder(Context context) {
        File folder = new File(context.getFilesDir(), "shared-files");
        folder.mkdirs();
        return folder;
    }

    /** Oldest first. */
    private File[] waiting() {
        File[] found = folder(getContext()).listFiles();
        if (found == null) return new File[0];
        Arrays.sort(found);
        return found;
    }

    /** Only ever a file in the folder, whatever name is asked for. */
    private File find(PluginCall call) {
        String id = call.getString("id");
        for (File file : waiting()) if (file.getName().equals(id)) return file;
        return null;
    }

    @PluginMethod
    public void list(PluginCall call) {
        JSArray files = new JSArray();
        for (File file : waiting()) {
            String[] parts = file.getName().split("_", 3);
            String name = parts[parts.length - 1];
            files.put(new JSObject().put("id", file.getName()).put("name", name).put("type", typeOf(name)));
        }
        call.resolve(new JSObject().put("files", files));
    }

    @PluginMethod
    public void read(PluginCall call) {
        File file = find(call);
        try {
            if (file == null) throw new IOException("missing");
            call.resolve(new JSObject().put("data", Base64.encodeToString(Files.readAllBytes(file.toPath()), Base64.NO_WRAP)));
        } catch (IOException problem) {
            call.reject("That file is no longer on this phone.", problem);
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        File file = find(call);
        if (file != null) file.delete();
        call.resolve();
    }
}
