package app.sagonotes.notes;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;

/**
 * Sago Notes Android MainActivity:
 * - Relies on Capacitor 9's built-in BridgeWebChromeClient (which handles RECORD_AUDIO,
 *   MODIFY_AUDIO_SETTINGS, origin verification, and file pickers cleanly).
 * - Exposes SagoNativeRecorder (Foreground Microphone Service for 1-2h lecture recordings)
 *   and SagoNativeIntents (race-free cold-start & warm-start ACTION_SEND / ACTION_VIEW bridge).
 */
public class MainActivity extends BridgeActivity {
    private static final int MAX_DIRECT_IMPORT_BYTES = 64 * 1024 * 1024; // 64 MB safe bridge ceiling
    private static final Pattern URL_PATTERN = Pattern.compile("(https?://\\S+)");

    private volatile String pendingShareJson = null;
    private volatile String pendingFileJson = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureNativeJsInterfaces();
        handleIncomingIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    private void configureNativeJsInterfaces() {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        WebView webView = this.bridge.getWebView();

        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void startForegroundRecording() {
                runOnUiThread(() -> {
                    try {
                        Intent svc = new Intent(MainActivity.this, RecordingForegroundService.class);
                        ContextCompat.startForegroundService(MainActivity.this, svc);
                    } catch (Exception ignored) {
                        // Safe fallback if OS restricts foreground start
                    }
                });
            }

            @JavascriptInterface
            public void stopForegroundRecording() {
                runOnUiThread(() -> {
                    try {
                        stopService(new Intent(MainActivity.this, RecordingForegroundService.class));
                    } catch (Exception ignored) {
                        // Ignore if not running
                    }
                });
            }
        }, "SagoNativeRecorder");

        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public String consumePendingShareJson() {
                String val = pendingShareJson;
                pendingShareJson = null;
                return val != null ? val : "";
            }

            @JavascriptInterface
            public String consumePendingFileJson() {
                String val = pendingFileJson;
                pendingFileJson = null;
                return val != null ? val : "";
            }
        }, "SagoNativeIntents");
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_SEND.equals(action)) {
            handleShareIntent(intent);
        } else if (Intent.ACTION_VIEW.equals(action) && intent.getData() != null) {
            handleFileOpenIntent(intent.getData());
        }
    }

    private void handleShareIntent(Intent intent) {
        if (!"text/plain".equals(intent.getType())) return;

        String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if ((subject == null || subject.isEmpty()) && (text == null || text.isEmpty())) return;

        String url = "";
        if (text != null) {
            Matcher m = URL_PATTERN.matcher(text);
            if (m.find()) {
                url = m.group(1);
            }
        }

        try {
            JSONObject payload = new JSONObject();
            payload.put("title", subject != null ? subject : "");
            payload.put("text", text != null ? text : "");
            payload.put("url", url);
            String jsonStr = payload.toString();

            // Buffer for race-free cold-start pull + dispatch live event for warm start
            pendingShareJson = jsonStr;
            final String js = "window.dispatchEvent(new CustomEvent('sago-share-intent', { detail: " + jsonStr + " }));";

            if (this.bridge != null && this.bridge.getWebView() != null) {
                this.bridge.getWebView().post(() -> this.bridge.getWebView().evaluateJavascript(js, null));
            }
        } catch (Exception ignored) {
            // Safe no-op on malformed share extras
        }
    }

    private void handleFileOpenIntent(Uri uri) {
        new Thread(() -> {
            try {
                String fileName = queryDisplayName(uri);
                String lower = fileName.toLowerCase();
                if (!lower.endsWith(".sago") && !lower.endsWith(".sagobackup") && !lower.endsWith(".zip")) {
                    return;
                }

                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                try (InputStream is = getContentResolver().openInputStream(uri)) {
                    if (is == null) return;
                    byte[] buf = new byte[32768];
                    int read;
                    int total = 0;
                    while ((read = is.read(buf)) != -1) {
                        total += read;
                        if (total > MAX_DIRECT_IMPORT_BYTES) return;
                        baos.write(buf, 0, read);
                    }
                }

                String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                JSONObject payload = new JSONObject();
                payload.put("name", fileName);
                payload.put("base64", b64);
                String jsonStr = payload.toString();

                // Buffer for race-free cold-start pull + dispatch live event for warm start
                pendingFileJson = jsonStr;
                final String js = "window.dispatchEvent(new CustomEvent('sago-open-file', { detail: " + jsonStr + " }));";

                runOnUiThread(() -> {
                    if (this.bridge != null && this.bridge.getWebView() != null) {
                        this.bridge.getWebView().evaluateJavascript(js, null);
                    }
                });
            } catch (Exception ignored) {
                // Ignore unreadable URIs safely
            }
        }).start();
    }

    private String queryDisplayName(Uri uri) {
        String fallback = "imported.sago";
        try (Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.isEmpty()) return name;
                }
            }
        } catch (Exception ignored) {
            // Fall through to path segment
        }
        String segment = uri.getLastPathSegment();
        return (segment != null && !segment.isEmpty()) ? segment : fallback;
    }
}
