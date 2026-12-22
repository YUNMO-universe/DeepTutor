package com.yunmo.deeptutor;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.PopupMenu;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 连接远程 DeepTutor 服务器：用 WebView 加载已部署的完整 Web 工作台。
 * 模型、知识库、会话都在服务端，手机端与电脑端共用同一套数据。
 * 从本机工作台的「设置 → 连接服务器」进入。
 */
public class RemoteActivity extends Activity {

    public static final String EXTRA_URL = "server_url";
    private static final String PREFS = "deeptutor_prefs";
    private static final String KEY_URL = "server_url";
    private static final int REQ_FILE = 1001;
    private static final int REQ_PERM = 1002;

    private WebView webView;
    private ScrollView setupPanel;
    private View errorPanel;
    private EditText urlInput;
    private TextView setupStatus;
    private TextView errorText;
    private TextView footer;
    private Button btnConnect;
    private ProgressBar progress;

    private SharedPreferences prefs;
    private String serverUrl;
    private String versionName = "2.1.0";

    private ValueCallback<Uri[]> filePathCallback;
    private PermissionRequest pendingPermissionRequest;

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        try {
            versionName = getPackageManager()
                    .getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception ignored) {
        }
        setContentView(R.layout.activity_remote);
        bindViews();
        configureWebView();
        applyBarTheme();

        String extra = getIntent() == null ? null : getIntent().getStringExtra(EXTRA_URL);
        String saved = !TextUtils.isEmpty(extra) ? extra : prefs.getString(KEY_URL, null);
        if (TextUtils.isEmpty(saved)) {
            showSetup();
        } else {
            serverUrl = saved;
            openUrl(saved);
        }
    }

    /** 远程页顶栏为黑色，状态栏使用浅色图标。 */
    private void applyBarTheme() {
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(0xFF0D0D0D);
        window.setNavigationBarColor(0xFFFFFFFF);
        View decor = window.getDecorView();
        int flags = decor.getSystemUiVisibility() & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        decor.setSystemUiVisibility(flags);
    }

    private void bindViews() {
        webView = findViewById(R.id.webView);
        setupPanel = findViewById(R.id.setupPanel);
        errorPanel = findViewById(R.id.errorPanel);
        urlInput = findViewById(R.id.urlInput);
        setupStatus = findViewById(R.id.setupStatus);
        errorText = findViewById(R.id.errorText);
        footer = findViewById(R.id.footer);
        btnConnect = findViewById(R.id.btnConnect);
        progress = findViewById(R.id.progress);

        footer.setText(getString(R.string.footer, versionName));
        btnConnect.setOnClickListener(v -> startConnect());
        findViewById(R.id.btnRetry).setOnClickListener(v -> reloadServer());
        findViewById(R.id.btnChangeServer).setOnClickListener(v -> showSetup());
        findViewById(R.id.btnMore).setOnClickListener(this::showMenu);

        urlInput.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_GO) {
                startConnect();
                return true;
            }
            return false;
        });
    }

    // ---------------------------------------------------------------- WebView

    private void configureWebView() {
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setLoadWithOverviewMode(true);
        ws.setUseWideViewPort(true);
        ws.setSupportZoom(false);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setJavaScriptCanOpenWindowsAutomatically(true);
        ws.setSupportMultipleWindows(false);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ws.setSafeBrowsingEnabled(true);
        }
        ws.setUserAgentString(ws.getUserAgentString() + " DeepTutorAndroid/" + versionName);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.setBackgroundColor(0xFFFFFFFF);
        webView.setWebViewClient(new AppWebViewClient());
        webView.setWebChromeClient(new AppChromeClient());
        webView.setDownloadListener(this::onDownloadRequest);
    }

    private final class AppWebViewClient extends WebViewClient {

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return handleUri(request.getUrl());
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            progress.setVisibility(View.VISIBLE);
            errorPanel.setVisibility(View.GONE);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            progress.setVisibility(View.GONE);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) {
                String desc = error.getDescription() == null ? "" : String.valueOf(error.getDescription());
                showError(desc + "\n" + request.getUrl());
            }
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame() && response.getStatusCode() >= 500) {
                showError(getString(R.string.connect_failed_http, response.getStatusCode()));
            }
        }

        @Override
        public void onReceivedSslError(WebView view, final SslErrorHandler handler, SslError error) {
            String host = error.getUrl() == null ? "" : Uri.parse(error.getUrl()).getHost();
            new AlertDialog.Builder(RemoteActivity.this)
                    .setTitle(R.string.ssl_title)
                    .setMessage(getString(R.string.ssl_message, host == null ? "" : host))
                    .setPositiveButton(R.string.ssl_continue, (d, w) -> handler.proceed())
                    .setNegativeButton(R.string.ssl_cancel, (d, w) -> handler.cancel())
                    .setOnCancelListener(d -> handler.cancel())
                    .show();
        }
    }

    private boolean handleUri(Uri uri) {
        if (uri == null) {
            return false;
        }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if ("http".equals(scheme) || "https".equals(scheme)) {
            if (isSameServer(uri)) {
                return false;
            }
            openExternal(uri);
            return true;
        }
        if ("about".equals(scheme) || "javascript".equals(scheme)
                || "data".equals(scheme) || "blob".equals(scheme)) {
            return false;
        }
        openExternal(uri);
        return true;
    }

    private boolean isSameServer(Uri uri) {
        if (TextUtils.isEmpty(serverUrl)) {
            return false;
        }
        Uri base = Uri.parse(serverUrl);
        String host = base.getHost();
        if (host == null || uri.getHost() == null || !host.equalsIgnoreCase(uri.getHost())) {
            return false;
        }
        return effectivePort(base) == effectivePort(uri);
    }

    private static int effectivePort(Uri uri) {
        int port = uri.getPort();
        if (port != -1) {
            return port;
        }
        return "https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80;
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception e) {
            Toast.makeText(this, "无法打开链接：" + uri, Toast.LENGTH_SHORT).show();
        }
    }

    // ------------------------------------------------------------ ChromeClient

    private final class AppChromeClient extends WebChromeClient {

        @Override
        public void onProgressChanged(WebView view, int newProgress) {
            progress.setProgress(newProgress);
            if (newProgress < 100) {
                progress.setVisibility(View.VISIBLE);
            }
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (filePathCallback != null) {
                filePathCallback.onReceiveValue(null);
            }
            filePathCallback = callback;
            Intent intent;
            try {
                intent = params.createIntent();
            } catch (Exception e) {
                intent = null;
            }
            if (intent == null) {
                intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.setType("*/*");
            }
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            }
            try {
                startActivityForResult(Intent.createChooser(intent, "选择文件"), REQ_FILE);
            } catch (Exception e) {
                filePathCallback = null;
                callback.onReceiveValue(null);
                Toast.makeText(RemoteActivity.this, "无法打开文件选择器", Toast.LENGTH_SHORT).show();
                return false;
            }
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            if (pendingPermissionRequest != null) {
                pendingPermissionRequest.deny();
                pendingPermissionRequest = null;
            }
            List<String> missing = new ArrayList<>();
            for (String resource : request.getResources()) {
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)
                        && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED
                        && !missing.contains(Manifest.permission.RECORD_AUDIO)) {
                    missing.add(Manifest.permission.RECORD_AUDIO);
                } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)
                        && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED
                        && !missing.contains(Manifest.permission.CAMERA)) {
                    missing.add(Manifest.permission.CAMERA);
                }
            }
            if (missing.isEmpty()) {
                request.grant(request.getResources());
                return;
            }
            pendingPermissionRequest = request;
            requestPermissions(missing.toArray(new String[0]), REQ_PERM);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_PERM || pendingPermissionRequest == null) {
            return;
        }
        PermissionRequest request = pendingPermissionRequest;
        pendingPermissionRequest = null;
        boolean granted = grantResults.length > 0;
        for (int result : grantResults) {
            if (result != PackageManager.PERMISSION_GRANTED) {
                granted = false;
                break;
            }
        }
        if (granted) {
            request.grant(request.getResources());
        } else {
            request.deny();
            Toast.makeText(this, R.string.permission_denied, Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE) {
            if (filePathCallback == null) {
                return;
            }
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    List<Uri> uris = new ArrayList<>();
                    int count = data.getClipData().getItemCount();
                    for (int i = 0; i < count; i++) {
                        Uri item = data.getClipData().getItemAt(i).getUri();
                        if (item != null) {
                            uris.add(item);
                        }
                    }
                    if (!uris.isEmpty()) {
                        results = uris.toArray(new Uri[0]);
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    // -------------------------------------------------------------- Downloads

    private void onDownloadRequest(String url, String userAgent, String contentDisposition,
                                   String mimetype, long contentLength) {
        if (url == null) {
            return;
        }
        if (url.startsWith("blob:") || url.startsWith("data:")) {
            Toast.makeText(this, R.string.download_blob, Toast.LENGTH_LONG).show();
            return;
        }
        try {
            String fileName = URLUtil.guessFileName(url, contentDisposition, mimetype);
            android.app.DownloadManager.Request request =
                    new android.app.DownloadManager.Request(Uri.parse(url));
            if (mimetype != null) {
                request.setMimeType(mimetype);
            }
            request.addRequestHeader("User-Agent", webView.getSettings().getUserAgentString());
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) {
                request.addRequestHeader("Cookie", cookie);
            }
            request.setTitle(fileName);
            request.setNotificationVisibility(
                    android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    || checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                    == PackageManager.PERMISSION_GRANTED) {
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
            } else {
                // Android 7–9 未授予存储权限时退回到应用专属下载目录，避免直接失败。
                request.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, fileName);
            }
            android.app.DownloadManager dm =
                    (android.app.DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) {
                Toast.makeText(this, R.string.download_failed, Toast.LENGTH_SHORT).show();
                return;
            }
            dm.enqueue(request);
            Toast.makeText(this, getString(R.string.download_started, fileName),
                    Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, getString(R.string.download_failed) + "：" + e.getMessage(),
                    Toast.LENGTH_LONG).show();
        }
    }

    // -------------------------------------------------------------- Server UI

    private void showSetup() {
        setupPanel.setVisibility(View.VISIBLE);
        errorPanel.setVisibility(View.GONE);
        webView.setVisibility(View.INVISIBLE);
        progress.setVisibility(View.GONE);
        setupStatus.setVisibility(View.GONE);
        btnConnect.setEnabled(true);
        btnConnect.setText(R.string.connect);
        if (!TextUtils.isEmpty(serverUrl)) {
            urlInput.setText(serverUrl);
        }
        urlInput.postDelayed(() -> {
            urlInput.requestFocus();
            InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) {
                imm.showSoftInput(urlInput, InputMethodManager.SHOW_IMPLICIT);
            }
        }, 150);
    }

    private void startConnect() {
        String raw = urlInput.getText().toString().trim();
        if (raw.isEmpty()) {
            showSetupStatus(getString(R.string.url_empty), true);
            return;
        }
        final String normalized = normalize(raw);
        if (normalized == null) {
            showSetupStatus(getString(R.string.url_invalid), true);
            return;
        }
        hideKeyboard();
        btnConnect.setEnabled(false);
        btnConnect.setText(R.string.connecting);
        setupStatus.setVisibility(View.VISIBLE);
        setupStatus.setTextColor(0xFF6E6E6E);
        setupStatus.setText(R.string.connecting);

        io.execute(() -> {
            final String failure = probe(normalized);
            main.post(() -> {
                if (isFinishing() || isDestroyed()) {
                    return;
                }
                btnConnect.setEnabled(true);
                btnConnect.setText(R.string.connect);
                if (failure == null) {
                    serverUrl = normalized;
                    prefs.edit().putString(KEY_URL, normalized).apply();
                    rememberServerUrl(normalized);
                    setupPanel.setVisibility(View.GONE);
                    openUrl(normalized);
                } else {
                    setupStatus.setTextColor(0xFFA15C00);
                    setupStatus.setText(failure);
                }
            });
        });
    }

    /** 同时写回本机工作台的设置，方便下次在「设置 → 连接服务器」里直接看到。 */
    private void rememberServerUrl(String url) {
        try {
            ChatStore store = new ChatStore(this);
            JSONObject st = store.getSettings();
            st.put("serverUrl", url);
            store.saveSettings(st);
        } catch (Exception ignored) {
        }
    }

    /** 补全协议与默认端口，返回规范化后的地址；格式不合法返回 null。 */
    private static String normalize(String raw) {
        String s = raw.trim();
        if (!s.contains("://")) {
            s = "http://" + s;
        }
        Uri uri;
        try {
            uri = Uri.parse(s);
        } catch (Exception e) {
            return null;
        }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!"http".equals(scheme) && !"https".equals(scheme)) {
            return null;
        }
        String host = uri.getHost();
        if (host == null || host.isEmpty()) {
            return null;
        }
        StringBuilder sb = new StringBuilder();
        sb.append(scheme).append("://").append(host);
        int port = uri.getPort();
        if (port != -1) {
            sb.append(':').append(port);
        } else if ("http".equals(scheme)) {
            sb.append(":3782");
        }
        String path = uri.getEncodedPath();
        if (path == null || path.isEmpty()) {
            sb.append('/');
        } else {
            sb.append(path);
        }
        if (uri.getEncodedQuery() != null) {
            sb.append('?').append(uri.getEncodedQuery());
        }
        return sb.toString();
    }

    /** 连通性探测：返回 null 表示可用，否则返回给用户看的错误说明。 */
    private String probe(String target) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(target);
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(8000);
            conn.setRequestMethod("GET");
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("Accept", "text/html,application/xhtml+xml");
            conn.setRequestProperty("User-Agent", "DeepTutorAndroid/" + versionName);
            int code = conn.getResponseCode();
            if ((code >= 200 && code < 400) || code == 401 || code == 403) {
                return null;
            }
            return getString(R.string.connect_failed_http, code);
        } catch (SocketTimeoutException e) {
            return getString(R.string.connect_failed_timeout);
        } catch (ConnectException e) {
            return getString(R.string.connect_failed_refused);
        } catch (Exception e) {
            String detail = e.getClass().getSimpleName();
            if (e.getMessage() != null) {
                detail = detail + ": " + e.getMessage();
            }
            return getString(R.string.connect_failed_generic, detail);
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private void showSetupStatus(String message, boolean error) {
        setupStatus.setVisibility(View.VISIBLE);
        setupStatus.setTextColor(error ? 0xFFA15C00 : 0xFF6E6E6E);
        setupStatus.setText(message);
    }

    // ---------------------------------------------------------------- Actions

    private void openUrl(String url) {
        errorPanel.setVisibility(View.GONE);
        setupPanel.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
        webView.loadUrl(url);
    }

    private void reloadServer() {
        if (TextUtils.isEmpty(serverUrl)) {
            showSetup();
            return;
        }
        errorPanel.setVisibility(View.GONE);
        webView.loadUrl(serverUrl);
    }

    private void showError(String message) {
        progress.setVisibility(View.GONE);
        errorText.setText(message);
        errorPanel.setVisibility(View.VISIBLE);
    }

    private void showMenu(android.view.View anchor) {
        PopupMenu popup = new PopupMenu(this, anchor);
        popup.getMenu().add(0, 1, 0, R.string.menu_refresh);
        popup.getMenu().add(0, 2, 1, R.string.menu_server);
        popup.getMenu().add(0, 3, 2, R.string.menu_browser);
        popup.getMenu().add(0, 4, 3, R.string.menu_about);
        popup.setOnMenuItemClickListener(item -> {
            switch (item.getItemId()) {
                case 1:
                    reloadServer();
                    return true;
                case 2:
                    showSetup();
                    return true;
                case 3:
                    if (!TextUtils.isEmpty(serverUrl)) {
                        openExternal(Uri.parse(serverUrl));
                    }
                    return true;
                case 4:
                    new AlertDialog.Builder(this)
                            .setTitle(R.string.about)
                            .setMessage(getString(R.string.about_message, versionName))
                            .setPositiveButton(android.R.string.ok, null)
                            .show();
                    return true;
                default:
                    return false;
            }
        });
        popup.show();
    }

    private void hideKeyboard() {
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null && getCurrentFocus() != null) {
            imm.hideSoftInputFromWindow(getCurrentFocus().getWindowToken(), 0);
        }
    }

    // -------------------------------------------------------------- Lifecycle

    @Override
    public void onBackPressed() {
        if (setupPanel.getVisibility() == View.VISIBLE) {
            finish();
            return;
        }
        if (errorPanel.getVisibility() == View.VISIBLE) {
            finish();
            return;
        }
        if (webView.canGoBack()) {
            webView.goBack();
            return;
        }
        finish();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        io.shutdownNow();
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
