package io.github.rootscripts.riff;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Updates from the public GitHub release. */
@CapacitorPlugin(name = "RiffUpdate")
public class RiffUpdatePlugin extends Plugin {
    private static final String API = "https://api.github.com/repos/soprosigmasmegma/riff-app/releases/";
    private volatile boolean busy = false;

    private String version() {
        try {
            return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "";
        }
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject out = new JSObject();
        out.put("version", version());
        call.resolve(out);
    }

    // Follows redirects by hand so every hop stays on https.
    private HttpURLConnection open(String address, String accept) throws IOException {
        for (int hop = 0; hop < 5; hop++) {
            URL url = new URL(address);
            if (!"https".equals(url.getProtocol())) throw new IOException("insecure");
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "Riff");
            c.setRequestProperty("Accept", accept);
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) {
                address = c.getHeaderField("Location");
                c.disconnect();
                if (address == null) throw new IOException("bad redirect");
                continue;
            }
            if (code != 200) {
                c.disconnect();
                throw new IOException("HTTP " + code);
            }
            return c;
        }
        throw new IOException("too many redirects");
    }

    private JSONObject release() throws Exception {
        HttpURLConnection c = open(API + "tags/riff-latest", "application/vnd.github+json");
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            copy(in, bytes);
            return new JSONObject(bytes.toString("UTF-8"));
        } finally {
            c.disconnect();
        }
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[65536];
        int n;
        while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
    }

    @PluginMethod
    public void check(PluginCall call) {
        new Thread(() -> {
            try {
                JSObject out = new JSObject();
                out.put("notes", release().optString("body", ""));
                out.put("version", version());
                call.resolve(out);
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        }).start();
    }

    @PluginMethod
    public void install(PluginCall call) {
        Context context = getContext();
        // Android asks once whether Riff may install apps.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.getPackageManager().canRequestPackageInstalls()) {
            context.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + context.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            call.reject("permission");
            return;
        }
        if (busy) {
            call.reject("busy");
            return;
        }
        busy = true;
        new Thread(() -> {
            try {
                JSONArray assets = release().getJSONArray("assets");
                String address = null;
                for (int i = 0; i < assets.length(); i++) {
                    if ("Riff.apk".equals(assets.getJSONObject(i).optString("name"))) {
                        address = assets.getJSONObject(i).getString("url");
                    }
                }
                if (address == null) throw new IOException("no app file");
                File apk = new File(context.getCacheDir(), "riff-update.apk");
                HttpURLConnection c = open(address, "application/octet-stream");
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(apk)) {
                    copy(in, out);
                } finally {
                    c.disconnect();
                }
                Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", apk);
                context.startActivity(new Intent(Intent.ACTION_VIEW)
                        .setDataAndType(uri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK));
                call.resolve();
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            } finally {
                busy = false;
            }
        }).start();
    }
}
