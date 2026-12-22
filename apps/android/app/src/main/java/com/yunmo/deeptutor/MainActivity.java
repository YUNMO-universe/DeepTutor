package com.yunmo.deeptutor;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.provider.OpenableColumns;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * DeepTutor Android 客户端（v2 本机工作台）。
 *
 * 界面完全复刻桌面端 Web 设计（三套主题、会话/学习/资料库/设置四大视图），
 * 由打包在 assets/app 下的离线页面渲染；会话、活动与设置保存在本机，
 * 模型请求由原生层经 OpenAI 兼容接口流式完成。
 * 需要连接已部署的 DeepTutor 服务器时，从这里跳转到 {@link RemoteActivity}。
 */
public class MainActivity extends Activity {

    private static final String TAG = "DeepTutorApp";
    private static final String ASSET_PREFIX = "file:///android_asset/app/";
    private static final String PREFS = "deeptutor_prefs";
    private static final String KEY_URL = "server_url";

    private WebView webView;
    private SharedPreferences prefs;
    private ChatStore store;
    private String versionName = "2.1.0";
    private String currentTheme = "snow";

    private static final int REQ_PICK_TEXT = 2101;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService net = Executors.newSingleThreadExecutor();
    private final ExecutorService testExec = Executors.newSingleThreadExecutor();
    private final ExecutorService askExec = Executors.newSingleThreadExecutor();

    private volatile boolean generating = false;
    private volatile LlmClient.Request activeRequest;
    private volatile LlmClient.Request askRequest;

    // 仅主线程访问的流式缓冲，用于把高频 token 合并后推给页面
    private final StringBuilder deltaBuf = new StringBuilder();
    private final StringBuilder reasoningBuf = new StringBuilder();
    private boolean deltaScheduled = false;
    private boolean reasoningScheduled = false;
    private final Runnable flushDeltaTask = this::flushDelta;
    private final Runnable flushReasoningTask = this::flushReasoning;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        try {
            versionName = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception ignored) {
        }
        store = new ChatStore(this);
        currentTheme = store.getSettings().optString("theme", "snow");
        setContentView(R.layout.activity_main);
        webView = findViewById(R.id.appWebView);
        configureWebView();
        applySystemBars(currentTheme);
        webView.loadUrl(ASSET_PREFIX + "index.html");
    }

    // ---------------------------------------------------------------- WebView

    private void configureWebView() {
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setSupportZoom(false);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setLoadWithOverviewMode(true);
        ws.setUseWideViewPort(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setJavaScriptCanOpenWindowsAutomatically(false);
        ws.setUserAgentString(ws.getUserAgentString() + " DeepTutorAndroid/" + versionName);

        webView.addJavascriptInterface(new Bridge(), "DTApp");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUri(request.getUrl());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUri(Uri.parse(url));
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                View loading = findViewById(R.id.appLoading);
                if (loading != null) {
                    loading.setVisibility(View.VISIBLE);
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                View loading = findViewById(R.id.appLoading);
                if (loading != null) {
                    loading.setVisibility(View.GONE);
                }
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage cm) {
                Log.d(TAG + "Web", cm.message() + " @" + cm.sourceId() + ":" + cm.lineNumber());
                return true;
            }
        });
    }

    /** 本地工作台页面内导航放行，其余链接（http/https/mailto 等）交给系统浏览器。 */
    private boolean handleUri(Uri uri) {
        if (uri == null) {
            return false;
        }
        String s = uri.toString();
        if (s.startsWith(ASSET_PREFIX)) {
            return false;
        }
        openExternalUri(uri);
        return true;
    }

    private void openExternalUri(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception e) {
            Toast.makeText(this, "无法打开链接：" + uri, Toast.LENGTH_SHORT).show();
        }
    }

    // ------------------------------------------------------------- JS bridge

    private class Bridge {

        @JavascriptInterface
        public String boot() {
            JSONObject out = new JSONObject();
            try {
                out.put("settings", store.getSettings());
                JSONArray sessions = store.listSessions();
                out.put("sessions", sessions);
                out.put("activities", store.listActivities());
                String active = store.getActiveId();
                if ((active == null || active.isEmpty()) && sessions.length() > 0) {
                    JSONObject first = sessions.optJSONObject(0);
                    if (first != null) {
                        active = first.optString("id", null);
                    }
                }
                out.put("activeId", active == null || active.isEmpty() ? JSONObject.NULL : active);
                out.put("version", versionName);
            } catch (JSONException ignored) {
            }
            return out.toString();
        }

        @JavascriptInterface
        public String saveSettings(String json) {
            JSONObject res = new JSONObject();
            try {
                JSONObject saved = store.saveSettings(new JSONObject(json));
                res.put("ok", true);
                res.put("settings", saved);
            } catch (Exception e) {
                try {
                    res.put("ok", false);
                    res.put("error", e.getMessage() == null ? "保存失败" : e.getMessage());
                } catch (JSONException ignored) {
                }
            }
            return res.toString();
        }

        @JavascriptInterface
        public String listSessions() {
            return store.listSessions().toString();
        }

        @JavascriptInterface
        public String createSession() {
            return store.createSession().toString();
        }

        @JavascriptInterface
        public String getSession(String id) {
            JSONObject s = store.getSession(id);
            return s == null ? JSONObject.NULL.toString() : s.toString();
        }

        @JavascriptInterface
        public void setActive(String id) {
            store.setActive(id);
        }

        @JavascriptInterface
        public void deleteSession(String id) {
            if (generating && id != null && id.equals(store.getActiveId())) {
                stopGeneration();
            }
            store.deleteSession(id);
        }

        @JavascriptInterface
        public void renameSession(String id, String title) {
            store.renameSession(id, title);
        }

        @JavascriptInterface
        public void setSessionSystem(String id, String system) {
            store.setSessionSystem(id, system);
        }

        @JavascriptInterface
        public void clearSession(String id) {
            if (generating && id != null && id.equals(store.getActiveId())) {
                stopGeneration();
            }
            store.clearSession(id);
        }

        @JavascriptInterface
        public void clearAllSessions() {
            stopGeneration();
            store.clearAllSessions();
        }

        @JavascriptInterface
        public String send(String sessionId, String text, boolean regenerate, String mode) {
            return doSend(sessionId, text, regenerate, mode);
        }

        @JavascriptInterface
        public void stop() {
            stopGeneration();
        }

        @JavascriptInterface
        public void copy(String text) {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) {
                cm.setPrimaryClip(ClipData.newPlainText("DeepTutor", text == null ? "" : text));
            }
        }

        @JavascriptInterface
        public void shareText(final String title, final String text) {
            runOnUiThread(() -> {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("text/plain");
                send.putExtra(Intent.EXTRA_SUBJECT, title == null ? "DeepTutor" : title);
                send.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
                try {
                    startActivity(Intent.createChooser(send, "分享对话"));
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "无法分享", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void testConnection(final String json) {
            testExec.execute(() -> {
                JSONObject res;
                try {
                    res = LlmClient.test(new JSONObject(json));
                } catch (Exception e) {
                    res = new JSONObject();
                    try {
                        res.put("ok", false);
                        res.put("message", "测试失败：" + e.getMessage());
                    } catch (JSONException ignored) {
                    }
                }
                final String payload = res.toString();
                main.post(() -> eval("window.__dtTest && window.__dtTest(" + jsStr(payload) + ")"));
            });
        }

        @JavascriptInterface
        public String listActivities() {
            return store.listActivities().toString();
        }

        @JavascriptInterface
        public String saveActivity(String json) {
            JSONObject res = new JSONObject();
            try {
                JSONObject saved = store.saveActivity(new JSONObject(json));
                res.put("ok", true);
                res.put("activity", saved);
            } catch (Exception e) {
                try {
                    res.put("ok", false);
                    res.put("error", e.getMessage() == null ? "保存失败" : e.getMessage());
                } catch (JSONException ignored) {
                }
            }
            return res.toString();
        }

        @JavascriptInterface
        public void deleteActivity(String id) {
            store.deleteActivity(id);
        }

        @JavascriptInterface
        public void openRemote(String url) {
            if (url == null) {
                return;
            }
            final String u = url.trim();
            if (!u.startsWith("http://") && !u.startsWith("https://")) {
                return;
            }
            prefs.edit().putString(KEY_URL, u).apply();
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(MainActivity.this, RemoteActivity.class)
                            .putExtra(RemoteActivity.EXTRA_URL, u));
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "无法打开服务器页面", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void openExternal(final String url) {
            if (url == null) {
                return;
            }
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "无法打开链接", Toast.LENGTH_SHORT).show();
                }
            });
        }

        // ----- 通用本地集合存储：伙伴/笔记/日程/任务/文档/书籍/路径/阅读全部离线保存 -----

        @JavascriptInterface
        public String colList(String name) {
            return store.colList(name).toString();
        }

        @JavascriptInterface
        public String colSave(String name, String json) {
            JSONObject res = new JSONObject();
            try {
                JSONObject saved = store.colSave(name, new JSONObject(json));
                res.put("ok", true);
                res.put("item", saved);
            } catch (Exception e) {
                try {
                    res.put("ok", false);
                    res.put("error", e.getMessage() == null ? "保存失败" : e.getMessage());
                } catch (JSONException ignored) { }
            }
            return res.toString();
        }

        @JavascriptInterface
        public void colDelete(String name, String id) {
            store.colDelete(name, id);
        }

        @JavascriptInterface
        public void colClear(String name) {
            store.colClear(name);
        }

        /**
         * 一次性生成（不写入会话、不占用聊天流式通道），用于本地功能里的
         * 大纲/导读/批改/续写等。完成后回调 window.__dtAskResult(id, text, error)。
         */
        @JavascriptInterface
        public void ask(final String id, final String system, final String prompt) {
            askExec.execute(() -> {
                JSONObject settings = store.getSettings();
                if (settings.optString("baseUrl", "").isEmpty() || settings.optString("model", "").isEmpty()) {
                    askResult(id, null, "请先配置模型 API");
                    return;
                }
                try {
                    JSONArray messages = new JSONArray();
                    JSONObject sys = new JSONObject();
                    sys.put("role", "system");
                    sys.put("content", system == null || system.isEmpty()
                            ? "你是 DeepTutor，一位严谨的个性化学习导师。请用清晰的中文 Markdown 回答。"
                            : system);
                    messages.put(sys);
                    JSONObject user = new JSONObject();
                    user.put("role", "user");
                    user.put("content", prompt == null ? "" : prompt);
                    messages.put(user);

                    final StringBuilder content = new StringBuilder();
                    final LlmClient.Request req = new LlmClient.Request();
                    askRequest = req;
                    LlmClient.stream(settings, messages, req, new LlmClient.Listener() {
                        @Override public void onDelta(String text) { content.append(text); }
                        @Override public void onReasoning(String text) { }
                        @Override public void onDone() { askResult(id, content.toString(), null); }
                        @Override public void onStopped() { askResult(id, content.toString(), null); }
                        @Override public void onError(String message) { askResult(id, null, message); }
                    });
                } catch (Exception e) {
                    askResult(id, null, e.getMessage() == null ? "生成失败" : e.getMessage());
                }
            });
        }

        @JavascriptInterface
        public void stopAsk() {
            LlmClient.Request r = askRequest;
            if (r != null) {
                r.cancel();
            }
        }

        /** 打开系统文件选择器，读取纯文本导入到书籍/阅读/文档等本地功能。 */
        @JavascriptInterface
        public void pickText() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                            "text/plain", "text/markdown", "application/json", "text/html", "text/*"
                    });
                    startActivityForResult(intent, REQ_PICK_TEXT);
                } catch (Exception e) {
                    eval("window.__dtPickedText && window.__dtPickedText(null, null, " + jsStr("无法打开文件选择器") + ")");
                }
            });
        }

        @JavascriptInterface
        public void setSystemBars(final String theme) {
            currentTheme = theme == null ? "snow" : theme;
            runOnUiThread(() -> applySystemBars(currentTheme));
        }
    }

    private void askResult(final String id, final String text, final String error) {
        main.post(() -> {
            String t = text == null ? "null" : jsStr(text);
            String e = error == null ? "null" : jsStr(error);
            eval("window.__dtAskResult && window.__dtAskResult(" + jsStr(id) + ", " + t + ", " + e + ")");
        });
    }

    // ------------------------------------------------------- system bar theming

    /** 让状态栏/导航栏颜色与页面主题一致（snow / cream 用深色图标，dark 用浅色图标）。 */
    private void applySystemBars(String theme) {
        int bg;
        boolean light;
        if ("dark".equals(theme)) {
            bg = 0xFF1A1918;
            light = false;
        } else if ("cream".equals(theme)) {
            bg = 0xFFFDFCF9;
            light = true;
        } else {
            bg = 0xFFFFFFFF;
            light = true;
        }
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(bg);
        window.setNavigationBarColor(bg);
        View decor = window.getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (light) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
        } else {
            flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
        }
        decor.setSystemUiVisibility(flags);
        if (webView != null) {
            webView.setBackgroundColor(bg);
        }
    }

    // -------------------------------------------------------------- generating

    private String doSend(String sessionId, String text, boolean regenerate, String mode) {
        JSONObject res = new JSONObject();
        try {
            if (generating) {
                res.put("ok", false);
                res.put("error", "正在生成回答，请稍候");
                return res.toString();
            }
            if (sessionId == null || sessionId.isEmpty()) {
                res.put("ok", false);
                res.put("error", "会话不存在");
                return res.toString();
            }
            JSONObject session = store.getSession(sessionId);
            if (session == null) {
                res.put("ok", false);
                res.put("error", "会话不存在");
                return res.toString();
            }
            JSONObject settings = store.getSettings();
            if (settings.optString("baseUrl", "").isEmpty() || settings.optString("model", "").isEmpty()) {
                res.put("ok", false);
                res.put("error", "请先配置模型");
                return res.toString();
            }
            if (regenerate) {
                if (!store.popLastAssistant(sessionId)) {
                    res.put("ok", false);
                    res.put("error", "没有可重新生成的提问");
                    return res.toString();
                }
            } else {
                String t = text == null ? "" : text.trim();
                if (t.isEmpty()) {
                    res.put("ok", false);
                    res.put("error", "消息不能为空");
                    return res.toString();
                }
                JSONObject msg = new JSONObject();
                msg.put("role", "user");
                msg.put("content", t);
                msg.put("ts", System.currentTimeMillis());
                store.appendMessage(sessionId, msg);
            }
            String m = mode == null ? "" : mode;
            if (m.isEmpty()) {
                m = settings.optString("defaultMode", "chat");
            }
            final JSONArray context = store.context(sessionId, settings, m);
            if (!hasUserMessage(context)) {
                res.put("ok", false);
                res.put("error", "没有可发送的提问");
                return res.toString();
            }
            generating = true;
            res.put("ok", true);
            final String sid = sessionId;
            final JSONObject cfg = settings;
            net.execute(() -> runGeneration(sid, cfg, context));
            return res.toString();
        } catch (Exception e) {
            generating = false;
            try {
                res.put("ok", false);
                res.put("error", "发送失败：" + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()));
            } catch (JSONException ignored) {
            }
            return res.toString();
        }
    }

    private static boolean hasUserMessage(JSONArray context) {
        for (int i = 0; i < context.length(); i++) {
            JSONObject o = context.optJSONObject(i);
            if (o != null && "user".equals(o.optString("role"))) {
                return true;
            }
        }
        return false;
    }

    private void stopGeneration() {
        LlmClient.Request r = activeRequest;
        if (r != null) {
            r.cancel();
        }
    }

    private void runGeneration(final String sessionId, final JSONObject settings, final JSONArray context) {
        final LlmClient.Request req = new LlmClient.Request();
        activeRequest = req;
        final StringBuilder content = new StringBuilder();
        final StringBuilder reasoning = new StringBuilder();
        LlmClient.stream(settings, context, req, new LlmClient.Listener() {
            @Override
            public void onDelta(String text) {
                content.append(text);
                pushDelta(text);
            }

            @Override
            public void onReasoning(String text) {
                reasoning.append(text);
                pushReasoning(text);
            }

            @Override
            public void onDone() {
                finishGeneration(sessionId, content, reasoning, false);
            }

            @Override
            public void onStopped() {
                finishGeneration(sessionId, content, reasoning, true);
            }

            @Override
            public void onError(String message) {
                failGeneration(message);
            }
        });
    }

    private void finishGeneration(String sessionId, StringBuilder content, StringBuilder reasoning,
                                  boolean stopped) {
        String c = content.toString();
        String r = reasoning.toString();
        try {
            if (!c.isEmpty() || !r.isEmpty()) {
                JSONObject msg = new JSONObject();
                msg.put("role", "assistant");
                msg.put("content", c);
                if (!r.isEmpty()) {
                    msg.put("reasoning", r);
                }
                msg.put("ts", System.currentTimeMillis());
                if (stopped) {
                    msg.put("stopped", true);
                }
                store.appendMessage(sessionId, msg);
            }
        } catch (Exception e) {
            Log.w(TAG, "save assistant message failed", e);
        }
        generating = false;
        activeRequest = null;
        final String payload;
        try {
            JSONObject o = new JSONObject();
            o.put("id", sessionId);
            o.put("stopped", stopped);
            payload = o.toString();
        } catch (JSONException e) {
            return;
        }
        main.post(() -> {
            flushDelta();
            flushReasoning();
            eval("window.__dtDone && window.__dtDone(" + jsStr(payload) + ")");
        });
    }

    private void failGeneration(String message) {
        generating = false;
        activeRequest = null;
        final String msg = message == null ? "请求失败" : message;
        main.post(() -> {
            deltaBuf.setLength(0);
            reasoningBuf.setLength(0);
            main.removeCallbacks(flushDeltaTask);
            main.removeCallbacks(flushReasoningTask);
            deltaScheduled = false;
            reasoningScheduled = false;
            eval("window.__dtError && window.__dtError(" + jsStr(msg) + ")");
        });
    }

    // ------------------------------------------------------------ streaming UI

    private void pushDelta(String text) {
        main.post(() -> {
            deltaBuf.append(text);
            if (!deltaScheduled) {
                deltaScheduled = true;
                main.postDelayed(flushDeltaTask, 45);
            }
        });
    }

    private void pushReasoning(String text) {
        main.post(() -> {
            reasoningBuf.append(text);
            if (!reasoningScheduled) {
                reasoningScheduled = true;
                main.postDelayed(flushReasoningTask, 45);
            }
        });
    }

    private void flushDelta() {
        deltaScheduled = false;
        if (deltaBuf.length() == 0) {
            return;
        }
        String text = deltaBuf.toString();
        deltaBuf.setLength(0);
        eval("window.__dtDelta && window.__dtDelta(" + jsStr(text) + ")");
    }

    private void flushReasoning() {
        reasoningScheduled = false;
        if (reasoningBuf.length() == 0) {
            return;
        }
        String text = reasoningBuf.toString();
        reasoningBuf.setLength(0);
        eval("window.__dtReasoning && window.__dtReasoning(" + jsStr(text) + ")");
    }

    private void eval(final String js) {
        final WebView wv = webView;
        if (wv == null) {
            return;
        }
        wv.post(() -> {
            if (webView != null) {
                webView.evaluateJavascript(js, null);
            }
        });
    }

    private static String jsStr(String s) {
        String q = JSONObject.quote(s == null ? "" : s);
        return q.replace("<", "\\u003c")
                .replace(">", "\\u003e")
                .replace("&", "\\u0026")
                .replace("\u2028", "\\u2028")
                .replace("\u2029", "\\u2029");
    }

    // ---------------------------------------------------------------- lifecycle

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        WebView wv = webView;
        if (wv == null) {
            super.onBackPressed();
            return;
        }
        wv.evaluateJavascript("(window.DTBack && window.DTBack()) ? 1 : 0", value -> {
            if (value == null || !value.contains("1")) {
                finish();
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
        applySystemBars(currentTheme);
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_PICK_TEXT || resultCode != RESULT_OK || data == null || data.getData() == null) {
            return;
        }
        Uri uri = data.getData();
        String name = "";
        try {
            Cursor cursor = getContentResolver().query(uri, null, null, null, null);
            if (cursor != null) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0 && cursor.moveToFirst()) {
                    name = cursor.getString(idx);
                }
                cursor.close();
            }
        } catch (Exception ignored) { }
        final String fileName = name == null ? "" : name;
        final String content = readUriText(uri);
        eval("window.__dtPickedText && window.__dtPickedText(" + jsStr(fileName) + ", "
                + (content == null ? "null" : jsStr(content)) + ", null)");
    }

    /** 读取 content:// 文本，上限 400K 字符，避免超大文件卡死 WebView。 */
    private String readUriText(Uri uri) {
        java.io.InputStream in = null;
        try {
            in = getContentResolver().openInputStream(uri);
            if (in == null) {
                return null;
            }
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int total = 0;
            int n;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > 400 * 1024) {
                    break;
                }
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        } finally {
            if (in != null) {
                try { in.close(); } catch (Exception ignored) { }
            }
        }
    }

    @Override
    protected void onDestroy() {
        stopGeneration();
        LlmClient.Request ar = askRequest;
        if (ar != null) {
            ar.cancel();
        }
        net.shutdownNow();
        testExec.shutdownNow();
        askExec.shutdownNow();
        if (webView != null) {
            webView.stopLoading();
            webView.removeJavascriptInterface("DTApp");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
