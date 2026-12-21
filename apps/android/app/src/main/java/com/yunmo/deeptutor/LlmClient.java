package com.yunmo.deeptutor;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.MalformedURLException;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;

import javax.net.ssl.SSLException;

/**
 * 极简的 OpenAI 兼容 Chat Completions 客户端（零第三方依赖）：
 * 支持流式 SSE、推理过程字段（reasoning_content）、非流式回退与取消。
 */
class LlmClient {

    interface Listener {
        void onDelta(String text);

        void onReasoning(String text);

        void onDone();

        void onStopped();

        void onError(String message);
    }

    /** 一次请求的句柄，可在其它线程调用 cancel() 中断。 */
    static class Request {
        volatile HttpURLConnection conn;
        volatile boolean stopped;
        volatile Thread thread;

        void cancel() {
            stopped = true;
            HttpURLConnection c = conn;
            if (c != null) {
                try {
                    c.disconnect();
                } catch (Exception ignored) {
                }
            }
            Thread t = thread;
            if (t != null) {
                t.interrupt();
            }
        }
    }

    private static class ApiException extends Exception {
        final int status;

        ApiException(int status, String message) {
            super(message);
            this.status = status;
        }
    }

    private static final int CONNECT_TIMEOUT = 15000;
    private static final int READ_TIMEOUT = 180000;

    private LlmClient() {
    }

    // ---------------------------------------------------------------- stream

    /**
     * 同步执行一次流式补全请求（应在后台线程调用）。无论成功、失败还是被取消，
     * 都会且只会回调一次终止事件（onDone / onStopped / onError）。
     */
    static void stream(JSONObject cfg, JSONArray messages, Request req, Listener listener) {
        req.thread = Thread.currentThread();
        boolean withTemp = cfg.has("temperature") && !cfg.isNull("temperature");
        try {
            execute(cfg, messages, req, listener, withTemp);
        } catch (ApiException e) {
            // 部分推理模型不接受 temperature 参数：仅在尚未产生任何输出时自动去掉后重试一次
            if (withTemp && e.status == 400 && isParamRejection(e.getMessage())) {
                if (req.stopped) {
                    listener.onStopped();
                    return;
                }
                try {
                    execute(cfg, messages, req, listener, false);
                    return;
                } catch (ApiException e2) {
                    listener.onError(e2.getMessage());
                    return;
                } catch (Exception e2) {
                    if (req.stopped) {
                        listener.onStopped();
                    } else {
                        listener.onError(describe(e2));
                    }
                    return;
                }
            }
            listener.onError(e.getMessage());
        } catch (Exception e) {
            if (req.stopped) {
                listener.onStopped();
            } else {
                listener.onError(describe(e));
            }
        } finally {
            HttpURLConnection c = req.conn;
            req.conn = null;
            if (c != null) {
                try {
                    c.disconnect();
                } catch (Exception ignored) {
                }
            }
        }
    }

    private static String completionsUrl(String baseUrl) {
        String base = baseUrl == null ? "" : baseUrl.trim();
        while (base.endsWith("/")) {
            base = base.substring(0, base.length() - 1);
        }
        return base.endsWith("/chat/completions") ? base : base + "/chat/completions";
    }

    private static void execute(JSONObject cfg, JSONArray messages, Request req, Listener listener,
                                boolean withTemp) throws Exception {
        String url = completionsUrl(cfg.optString("baseUrl", ""));
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(CONNECT_TIMEOUT);
        conn.setReadTimeout(READ_TIMEOUT);
        conn.setDoOutput(true);
        conn.setUseCaches(false);
        conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
        conn.setRequestProperty("Accept", "text/event-stream, application/json");
        conn.setRequestProperty("User-Agent", "DeepTutorAndroid");
        String key = cfg.optString("apiKey", "").trim();
        if (!key.isEmpty()) {
            conn.setRequestProperty("Authorization", "Bearer " + key);
        }
        req.conn = conn;

        JSONObject body = new JSONObject();
        body.put("model", cfg.optString("model", ""));
        body.put("messages", messages);
        body.put("stream", true);
        if (withTemp) {
            body.put("temperature", cfg.optDouble("temperature", 0.7));
        }
        byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
        OutputStream os = conn.getOutputStream();
        try {
            os.write(payload);
            os.flush();
        } finally {
            try {
                os.close();
            } catch (Exception ignored) {
            }
        }

        int code = conn.getResponseCode();
        if (code < 200 || code >= 300) {
            String err = readAll(conn.getErrorStream());
            throw new ApiException(code, friendlyHttpError(code, err));
        }
        String ctype = conn.getContentType();
        InputStream is = conn.getInputStream();
        BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8), 8192);
        String first = br.readLine();
        if (first == null) {
            if (req.stopped) {
                listener.onStopped();
                return;
            }
            throw new ApiException(0, "模型服务返回了空响应");
        }
        boolean looksSse = first.startsWith("data:") || first.startsWith("event:") || first.startsWith(":")
                || (ctype != null && ctype.toLowerCase().contains("text/event-stream"));
        if (looksSse) {
            readSse(first, br, req, listener);
        } else {
            StringBuilder sb = new StringBuilder(first);
            String line;
            while ((line = br.readLine()) != null) {
                sb.append('\n').append(line);
            }
            if (req.stopped) {
                listener.onStopped();
                return;
            }
            try {
                dispatchChunk(new JSONObject(sb.toString().trim()), listener);
            } catch (JSONException e) {
                throw new ApiException(0, "无法解析模型返回：" + preview(sb.toString()));
            }
            listener.onDone();
        }
    }

    private static void readSse(String first, BufferedReader br, Request req, Listener listener)
            throws Exception {
        StringBuilder pending = new StringBuilder();
        String line = first;
        while (true) {
            if (req.stopped) {
                listener.onStopped();
                return;
            }
            if (line == null) {
                break;
            }
            String t = line.trim();
            if (t.startsWith("data:")) {
                String data = t.substring(5).trim();
                if ("[DONE]".equals(data)) {
                    if (pending.length() > 0) {
                        dispatchPending(pending, listener);
                    }
                    break;
                }
                if (!data.isEmpty()) {
                    if (pending.length() > 0) {
                        pending.append('\n');
                    }
                    pending.append(data);
                    if (pending.length() > 4 * 1024 * 1024) {
                        pending.setLength(0);
                    }
                    try {
                        JSONObject obj = new JSONObject(pending.toString());
                        pending.setLength(0);
                        dispatchChunk(obj, listener);
                    } catch (JSONException incomplete) {
                        // 多行 data 负载：等待后续行拼成完整 JSON
                    }
                }
            }
            line = br.readLine();
        }
        if (req.stopped) {
            listener.onStopped();
            return;
        }
        listener.onDone();
    }

    private static void dispatchPending(StringBuilder pending, Listener listener) throws ApiException {
        String raw = pending.toString();
        pending.setLength(0);
        try {
            dispatchChunk(new JSONObject(raw), listener);
        } catch (JSONException ignored) {
            // 丢弃无法解析的残片
        }
    }

    private static void dispatchChunk(JSONObject obj, Listener listener) throws ApiException {
        if (obj.has("error") && !obj.isNull("error")) {
            Object err = obj.opt("error");
            String msg;
            if (err instanceof JSONObject) {
                msg = ((JSONObject) err).optString("message", err.toString());
            } else {
                msg = String.valueOf(err);
            }
            throw new ApiException(0, "模型返回错误：" + msg);
        }
        JSONArray choices = obj.optJSONArray("choices");
        if (choices == null || choices.length() == 0) {
            return;
        }
        JSONObject choice = choices.optJSONObject(0);
        if (choice == null) {
            return;
        }
        JSONObject delta = choice.optJSONObject("delta");
        if (delta == null) {
            delta = choice.optJSONObject("message");
        }
        if (delta == null) {
            return;
        }
        String reasoning = optText(delta, "reasoning_content");
        if (reasoning == null) {
            reasoning = optText(delta, "reasoning");
        }
        if (reasoning != null && !reasoning.isEmpty()) {
            listener.onReasoning(reasoning);
        }
        String content = optText(delta, "content");
        if (content != null && !content.isEmpty()) {
            listener.onDelta(content);
        }
    }

    /** 兼容 content 为字符串或 [{type:"text", text:"..."}] 数组两种形态。 */
    private static String optText(JSONObject obj, String key) {
        if (!obj.has(key) || obj.isNull(key)) {
            return null;
        }
        Object v = obj.opt(key);
        if (v instanceof String) {
            return (String) v;
        }
        if (v instanceof JSONArray) {
            JSONArray arr = (JSONArray) v;
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < arr.length(); i++) {
                Object item = arr.opt(i);
                if (item instanceof JSONObject) {
                    sb.append(((JSONObject) item).optString("text", ""));
                } else if (item instanceof String) {
                    sb.append((String) item);
                }
            }
            return sb.toString();
        }
        return null;
    }

    // ------------------------------------------------------------- test call

    /** 用一次最小化的非流式请求验证地址、密钥与模型是否可用。 */
    static JSONObject test(JSONObject cfg) {
        JSONObject out = new JSONObject();
        HttpURLConnection conn = null;
        long start = System.currentTimeMillis();
        try {
            String base = cfg.optString("baseUrl", "").trim();
            if (!base.startsWith("http://") && !base.startsWith("https://")) {
                throw new ApiException(0, "API 地址需要以 http:// 或 https:// 开头");
            }
            String model = cfg.optString("model", "").trim();
            if (model.isEmpty()) {
                throw new ApiException(0, "请填写模型名称");
            }
            JSONObject body = new JSONObject();
            body.put("model", model);
            JSONArray msgs = new JSONArray();
            JSONObject m = new JSONObject();
            m.put("role", "user");
            m.put("content", "Hi");
            msgs.put(m);
            body.put("messages", msgs);
            body.put("stream", false);

            conn = (HttpURLConnection) new URL(completionsUrl(base)).openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(CONNECT_TIMEOUT);
            conn.setReadTimeout(30000);
            conn.setDoOutput(true);
            conn.setUseCaches(false);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "DeepTutorAndroid");
            String key = cfg.optString("apiKey", "").trim();
            if (!key.isEmpty()) {
                conn.setRequestProperty("Authorization", "Bearer " + key);
            }
            byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
                OutputStream os = conn.getOutputStream();
            try {
                os.write(payload);
                os.flush();
            } finally {
                try {
                    os.close();
                } catch (Exception ignored) {
                }
            }
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new ApiException(code, friendlyHttpError(code, readAll(conn.getErrorStream())));
            }
            String text = readAll(conn.getInputStream());
            JSONObject obj = new JSONObject(text.trim());
            if (obj.has("error") && !obj.isNull("error")) {
                Object err = obj.opt("error");
                String msg = err instanceof JSONObject
                        ? ((JSONObject) err).optString("message", err.toString())
                        : String.valueOf(err);
                throw new ApiException(0, "模型返回错误：" + msg);
            }
            long ms = System.currentTimeMillis() - start;
            out.put("ok", true);
            out.put("message", "连接成功：模型 " + model + " 已响应（" + ms + " ms）");
        } catch (ApiException e) {
            try {
                out.put("ok", false);
                out.put("message", e.getMessage());
            } catch (JSONException ignored) {
            }
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("message", describe(e));
            } catch (JSONException ignored) {
            }
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Exception ignored) {
                }
            }
        }
        return out;
    }

    // ---------------------------------------------------------------- errors

    private static String readAll(InputStream is) {
        if (is == null) {
            return "";
        }
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try {
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) > 0) {
                if (bos.size() > 256 * 1024) {
                    break;
                }
                bos.write(buf, 0, n);
            }
        } catch (IOException ignored) {
        } finally {
            try {
                is.close();
            } catch (Exception ignored) {
            }
        }
        return new String(bos.toByteArray(), StandardCharsets.UTF_8);
    }

    private static String friendlyHttpError(int code, String body) {
        String detail = extractError(body);
        String hint;
        switch (code) {
            case 400:
                hint = "请求被拒绝（400）";
                break;
            case 401:
                hint = "API Key 无效或未授权（401）";
                break;
            case 403:
                hint = "没有访问权限（403）";
                break;
            case 404:
                hint = "接口地址不存在（404），请检查 API 地址是否缺少 /v1 等版本路径";
                break;
            case 429:
                hint = "请求过于频繁或额度不足（429）";
                break;
            case 500:
            case 502:
            case 503:
            case 504:
                hint = "模型服务暂时不可用（" + code + "）";
                break;
            default:
                hint = "请求失败（HTTP " + code + "）";
        }
        if (detail != null && !detail.isEmpty()) {
            return hint + "：" + preview(detail);
        }
        return hint;
    }

    private static String extractError(String body) {
        if (body == null) {
            return null;
        }
        String t = body.trim();
        if (t.isEmpty()) {
            return null;
        }
        try {
            JSONObject o = new JSONObject(t);
            Object err = o.opt("error");
            if (err instanceof JSONObject) {
                String m = ((JSONObject) err).optString("message", "");
                if (!m.isEmpty()) {
                    return m;
                }
            } else if (err instanceof String && !((String) err).isEmpty()) {
                return (String) err;
            }
            String m = o.optString("message", "");
            if (!m.isEmpty()) {
                return m;
            }
            String d = o.optString("detail", "");
            if (!d.isEmpty()) {
                return d;
            }
        } catch (Exception ignored) {
        }
        return t;
    }

    private static String preview(String s) {
        if (s == null) {
            return "";
        }
        String t = s.trim().replaceAll("\\s+", " ");
        return t.length() > 240 ? t.substring(0, 240) + "…" : t;
    }

    private static boolean isParamRejection(String msg) {
        if (msg == null) {
            return false;
        }
        String m = msg.toLowerCase();
        return m.contains("temperature") || m.contains("max_tokens")
                || m.contains("max_completion_tokens") || m.contains("unsupported parameter")
                || m.contains("unrecognized request argument");
    }

    private static String safeMsg(Exception e) {
        return e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
    }

    private static String describe(Exception e) {
        if (e instanceof SocketTimeoutException) {
            return "请求超时：模型长时间没有响应，请检查网络或稍后重试";
        }
        if (e instanceof UnknownHostException) {
            return "无法解析域名，请检查网络连接或 API 地址";
        }
        if (e instanceof ConnectException) {
            return "无法连接到服务器，请检查 API 地址、端口与网络";
        }
        if (e instanceof SSLException) {
            return "HTTPS 安全连接失败：" + safeMsg(e);
        }
        if (e instanceof SocketException) {
            return "网络连接中断：" + safeMsg(e);
        }
        if (e instanceof MalformedURLException) {
            return "API 地址格式不正确：" + safeMsg(e);
        }
        if (e instanceof JSONException) {
            return "解析模型返回失败：" + safeMsg(e);
        }
        if (e instanceof InterruptedException) {
            return "请求已取消";
        }
        return "请求失败：" + safeMsg(e);
    }
}
