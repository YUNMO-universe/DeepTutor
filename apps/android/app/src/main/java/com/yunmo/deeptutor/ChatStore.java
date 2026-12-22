package com.yunmo.deeptutor;

import android.content.Context;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Random;

/**
 * 独立模式的本地存储：模型设置、会话索引与每个会话的消息，全部保存在应用私有目录
 * files/standalone/ 下，不需要任何外部服务。
 */
class ChatStore {

    private static final String TAG = "DeepTutorStore";
    private static final int MAX_CONTEXT_CHARS = 60000;

    private static final String DEFAULT_SYSTEM_PROMPT =
            "你是 DeepTutor，一位耐心、严谨的个性化学习导师。回答时先给出清晰结论，再分步骤解释原理；"
                    + "使用 Markdown 组织内容，公式用 LaTeX（行内 $...$，独立成行 $$...$$）；"
                    + "如涉及代码，请给出完整可运行的示例。不确定时请明确说明，不要编造。";

    private final File dir;
    private final Object lock = new Object();
    private final Random random = new Random();

    private JSONObject settings;
    private JSONArray index;
    private String activeId;

    ChatStore(Context ctx) {
        dir = new File(ctx.getFilesDir(), "standalone");
        if (!dir.exists() && !dir.mkdirs()) {
            Log.w(TAG, "cannot create store dir: " + dir);
        }
        loadSettings();
        loadIndex();
        activeId = readText(new File(dir, "active.txt"));
    }

    // ------------------------------------------------------------ file helpers

    private static String readText(File f) {
        if (f == null || !f.isFile()) {
            return null;
        }
        FileInputStream in = null;
        try {
            in = new FileInputStream(f);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            Log.w(TAG, "read failed: " + f.getName(), e);
            return null;
        } finally {
            if (in != null) {
                try { in.close(); } catch (Exception ignored) { }
            }
        }
    }

    private static void writeText(File f, String content) {
        File tmp = new File(f.getParentFile(), f.getName() + ".tmp");
        FileOutputStream out = null;
        try {
            out = new FileOutputStream(tmp);
            out.write(content.getBytes(StandardCharsets.UTF_8));
            out.flush();
            out.getFD().sync();
        } catch (Exception e) {
            Log.w(TAG, "write failed: " + f.getName(), e);
        } finally {
            if (out != null) {
                try { out.close(); } catch (Exception ignored) { }
            }
        }
        if (tmp.exists()) {
            if (f.exists() && !f.delete()) {
                Log.w(TAG, "cannot replace " + f.getName());
            }
            if (!tmp.renameTo(f)) {
                Log.w(TAG, "rename failed for " + f.getName());
            }
        }
    }

    private File sessionFile(String id) {
        return new File(dir, "s_" + id + ".json");
    }

    private static String cleanId(String id) {
        if (id == null) {
            return "";
        }
        return id.replaceAll("[^A-Za-z0-9_\\-]", "");
    }

    // ---------------------------------------------------------------- settings

    private static JSONObject defaultSettings() {
        JSONObject s = new JSONObject();
        try {
            s.put("baseUrl", "https://api.openai.com/v1");
            s.put("apiKey", "");
            s.put("model", "gpt-4o-mini");
            s.put("systemPrompt", DEFAULT_SYSTEM_PROMPT);
            s.put("temperature", 0.7);
            s.put("historyLimit", 20);
            s.put("theme", "snow");
            s.put("defaultMode", "chat");
            s.put("serverUrl", "");
        } catch (JSONException ignored) { }
        return s;
    }

    private void loadSettings() {
        synchronized (lock) {
            JSONObject loaded = null;
            String raw = readText(new File(dir, "settings.json"));
            if (raw != null) {
                try {
                    loaded = new JSONObject(raw);
                } catch (Exception ignored) { }
            }
            settings = loaded != null ? mergeSettings(defaultSettings(), loaded) : defaultSettings();
        }
    }

    private static JSONObject mergeSettings(JSONObject base, JSONObject over) {
        JSONObject out = new JSONObject();
        try {
            out.put("baseUrl", over.optString("baseUrl", base.optString("baseUrl")));
            out.put("apiKey", over.optString("apiKey", base.optString("apiKey")));
            out.put("model", over.optString("model", base.optString("model")));
            out.put("systemPrompt", over.optString("systemPrompt", base.optString("systemPrompt")));
            out.put("temperature", over.optDouble("temperature", base.optDouble("temperature", 0.7)));
            out.put("historyLimit", over.optInt("historyLimit", base.optInt("historyLimit", 20)));
            out.put("theme", validTheme(over.optString("theme", base.optString("theme", "snow"))));
            out.put("defaultMode", validMode(over.optString("defaultMode", base.optString("defaultMode", "chat"))));
            out.put("serverUrl", over.optString("serverUrl", base.optString("serverUrl", "")));
        } catch (JSONException ignored) { }
        return out;
    }

    JSONObject getSettings() {
        synchronized (lock) {
            return mergeSettings(defaultSettings(), settings);
        }
    }

    /** 校验并保存设置，返回规范化后的设置；校验失败抛出 JSONException（message 直接给用户看）。 */
    JSONObject saveSettings(JSONObject in) throws JSONException {
        synchronized (lock) {
            String baseUrl = in.optString("baseUrl", "").trim();
            if (!baseUrl.startsWith("http://") && !baseUrl.startsWith("https://")) {
                throw new JSONException("API 地址需要以 http:// 或 https:// 开头");
            }
            while (baseUrl.endsWith("/")) {
                baseUrl = baseUrl.substring(0, baseUrl.length() - 1);
            }
            String model = in.optString("model", "").trim();
            if (model.isEmpty()) {
                throw new JSONException("请填写模型名称");
            }
            double temp = in.optDouble("temperature", 0.7);
            if (Double.isNaN(temp)) {
                temp = 0.7;
            }
            if (temp < 0) {
                temp = 0;
            }
            if (temp > 2) {
                temp = 2;
            }
            int hist = in.optInt("historyLimit", 20);
            if (hist < 1) {
                hist = 1;
            }
            if (hist > 100) {
                hist = 100;
            }
            JSONObject out = new JSONObject();
            out.put("baseUrl", baseUrl);
            out.put("apiKey", in.optString("apiKey", "").trim());
            out.put("model", model);
            out.put("systemPrompt", in.optString("systemPrompt", DEFAULT_SYSTEM_PROMPT));
            out.put("temperature", temp);
            out.put("historyLimit", hist);
            out.put("theme", validTheme(in.optString("theme", settings == null ? "snow" : settings.optString("theme", "snow"))));
            out.put("defaultMode", validMode(in.optString("defaultMode", settings == null ? "chat" : settings.optString("defaultMode", "chat"))));
            String serverUrl = in.optString("serverUrl", settings == null ? "" : settings.optString("serverUrl", "")).trim();
            if (serverUrl.length() > 400) {
                serverUrl = serverUrl.substring(0, 400);
            }
            out.put("serverUrl", serverUrl);
            settings = out;
            writeText(new File(dir, "settings.json"), out.toString());
            return out;
        }
    }

    // ---------------------------------------------------------------- sessions

    private void loadIndex() {
        synchronized (lock) {
            JSONArray loaded = null;
            String raw = readText(new File(dir, "index.json"));
            if (raw != null) {
                try {
                    loaded = new JSONArray(raw);
                } catch (Exception ignored) { }
            }
            index = loaded != null ? loaded : new JSONArray();
            // 清理指向不存在文件的索引项
            JSONArray clean = new JSONArray();
            for (int i = 0; i < index.length(); i++) {
                JSONObject o = index.optJSONObject(i);
                if (o == null) {
                    continue;
                }
                String id = cleanId(o.optString("id", ""));
                if (!id.isEmpty() && sessionFile(id).isFile()) {
                    clean.put(o);
                }
            }
            index = clean;
            sortIndex();
        }
    }

    private void sortIndex() {
        List<JSONObject> list = new ArrayList<>();
        for (int i = 0; i < index.length(); i++) {
            JSONObject o = index.optJSONObject(i);
            if (o != null) {
                list.add(o);
            }
        }
        Collections.sort(list, (a, b) -> Long.compare(b.optLong("updatedAt", 0), a.optLong("updatedAt", 0)));
        JSONArray sorted = new JSONArray();
        for (JSONObject o : list) {
            sorted.put(o);
        }
        index = sorted;
    }

    private void saveIndex() {
        writeText(new File(dir, "index.json"), index.toString());
    }

    private void setActiveInternal(String id) {
        activeId = id;
        writeText(new File(dir, "active.txt"), id == null ? "" : id);
    }

    String getActiveId() {
        synchronized (lock) {
            return activeId;
        }
    }

    void setActive(String id) {
        synchronized (lock) {
            String cid = cleanId(id);
            if (!cid.isEmpty() && sessionFile(cid).isFile()) {
                setActiveInternal(cid);
            }
        }
    }

    JSONArray listSessions() {
        synchronized (lock) {
            return index;
        }
    }

    JSONObject getSession(String id) {
        synchronized (lock) {
            String cid = cleanId(id);
            if (cid.isEmpty()) {
                return null;
            }
            String raw = readText(sessionFile(cid));
            if (raw == null) {
                return null;
            }
            try {
                return new JSONObject(raw);
            } catch (Exception e) {
                return null;
            }
        }
    }

    private JSONObject readSession(String id) {
        return getSession(id);
    }

    private void writeSession(JSONObject session) {
        String id = cleanId(session.optString("id", ""));
        if (id.isEmpty()) {
            return;
        }
        writeText(sessionFile(id), session.toString());
        updateIndexEntry(session);
    }

    private void updateIndexEntry(JSONObject session) {
        String id = session.optString("id");
        JSONObject entry = new JSONObject();
        try {
            entry.put("id", id);
            entry.put("title", session.optString("title", "新对话"));
            entry.put("updatedAt", session.optLong("updatedAt", System.currentTimeMillis()));
            JSONArray msgs = session.optJSONArray("messages");
            entry.put("count", msgs == null ? 0 : msgs.length());
        } catch (JSONException ignored) { }
        boolean found = false;
        JSONArray next = new JSONArray();
        for (int i = 0; i < index.length(); i++) {
            JSONObject o = index.optJSONObject(i);
            if (o == null) {
                continue;
            }
            if (id.equals(o.optString("id"))) {
                next.put(entry);
                found = true;
            } else {
                next.put(o);
            }
        }
        if (!found) {
            next.put(entry);
        }
        index = next;
        sortIndex();
        saveIndex();
    }

    JSONObject createSession() {
        synchronized (lock) {
            long now = System.currentTimeMillis();
            String id = "s" + now + Integer.toHexString(random.nextInt(0x10000));
            JSONObject s = new JSONObject();
            try {
                s.put("id", id);
                s.put("title", "新对话");
                s.put("createdAt", now);
                s.put("updatedAt", now);
                s.put("messages", new JSONArray());
            } catch (JSONException ignored) { }
            writeSession(s);
            setActiveInternal(id);
            return s;
        }
    }

    /** 追加一条消息并自动生成会话标题；返回更新后的会话。 */
    JSONObject appendMessage(String sessionId, JSONObject message) {
        synchronized (lock) {
            JSONObject s = readSession(sessionId);
            if (s == null) {
                return null;
            }
            JSONArray msgs = s.optJSONArray("messages");
            if (msgs == null) {
                msgs = new JSONArray();
                try { s.put("messages", msgs); } catch (JSONException ignored) { }
            }
            msgs.put(message);
            try {
                if ("user".equals(message.optString("role"))) {
                    String title = s.optString("title", "新对话");
                    if (title.isEmpty() || "新对话".equals(title)) {
                        String t = message.optString("content", "").replaceAll("\\s+", " ").trim();
                        if (t.length() > 26) {
                            t = t.substring(0, 26) + "…";
                        }
                        if (!t.isEmpty()) {
                            s.put("title", t);
                        }
                    }
                }
                s.put("updatedAt", System.currentTimeMillis());
            } catch (JSONException ignored) { }
            writeSession(s);
            return s;
        }
    }

    /** 删除会话末尾的助手消息（供"重新生成"使用）；没有可删的返回 false。 */
    boolean popLastAssistant(String sessionId) {
        synchronized (lock) {
            JSONObject s = readSession(sessionId);
            if (s == null) {
                return false;
            }
            JSONArray msgs = s.optJSONArray("messages");
            if (msgs == null) {
                return false;
            }
            boolean removed = false;
            while (msgs.length() > 0) {
                JSONObject last = msgs.optJSONObject(msgs.length() - 1);
                if (last == null || !"assistant".equals(last.optString("role"))) {
                    break;
                }
                msgs.remove(msgs.length() - 1);
                removed = true;
            }
            if (!removed) {
                return false;
            }
            try { s.put("updatedAt", System.currentTimeMillis()); } catch (JSONException ignored) { }
            writeSession(s);
            return true;
        }
    }

    void deleteSession(String id) {
        synchronized (lock) {
            String cid = cleanId(id);
            if (cid.isEmpty()) {
                return;
            }
            File f = sessionFile(cid);
            if (f.exists() && !f.delete()) {
                Log.w(TAG, "cannot delete " + f.getName());
            }
            JSONArray next = new JSONArray();
            for (int i = 0; i < index.length(); i++) {
                JSONObject o = index.optJSONObject(i);
                if (o != null && !cid.equals(o.optString("id"))) {
                    next.put(o);
                }
            }
            index = next;
            saveIndex();
            if (cid.equals(activeId)) {
                String first = index.length() > 0 && index.optJSONObject(0) != null
                        ? index.optJSONObject(0).optString("id", null) : null;
                setActiveInternal(first);
            }
        }
    }

    void clearSession(String id) {
        synchronized (lock) {
            JSONObject s = readSession(id);
            if (s == null) {
                return;
            }
            try {
                s.put("messages", new JSONArray());
                s.put("title", "新对话");
                s.put("updatedAt", System.currentTimeMillis());
            } catch (JSONException ignored) { }
            writeSession(s);
        }
    }

    /** 设置会话级系统提示词（伙伴/角色人格），写入会话对象供 context() 读取。 */
    void setSessionSystem(String id, String system) {
        synchronized (lock) {
            JSONObject s = readSession(id);
            if (s == null) {
                return;
            }
            try {
                s.put("sessionSystem", system == null ? "" : system);
                writeSession(s);
            } catch (JSONException ignored) { }
        }
    }

    void renameSession(String id, String title) {
        synchronized (lock) {
            JSONObject s = readSession(id);
            if (s == null) {
                return;
            }
            try {
                String t = title == null ? "" : title.trim();
                s.put("title", t.isEmpty() ? "新对话" : (t.length() > 60 ? t.substring(0, 60) : t));
                s.put("updatedAt", System.currentTimeMillis());
            } catch (JSONException ignored) { }
            writeSession(s);
        }
    }

    private static String validTheme(String t) {
        if ("cream".equals(t) || "dark".equals(t) || "snow".equals(t)) {
            return t;
        }
        return "snow";
    }

    private static String validMode(String m) {
        if ("tutor".equals(m) || "quiz".equals(m) || "concise".equals(m) || "chat".equals(m)) {
            return m;
        }
        return "chat";
    }

    /** 对话模式对应的附加系统提示（与移动端界面的四种模式一致）。 */
    static String modePrompt(String mode) {
        if (mode == null) {
            return "";
        }
        switch (mode) {
            case "tutor":
                return "【当前模式：苏格拉底导师】请优先通过提问与引导帮助我思考，不要直接给出完整答案；每次只推进一步，并检查我是否理解。";
            case "quiz":
                return "【当前模式：出题练习】你是一位出题老师。请围绕当前话题出题；在我作答之前不要公布答案，等我作答后再逐题批改并讲解。";
            case "concise":
                return "【当前模式：简明解释】请用最简洁清晰的语言回答，先给结论，重点突出，避免冗余铺垫。";
            default:
                return "";
        }
    }

    JSONArray context(String sessionId, JSONObject st) throws JSONException {
        return context(sessionId, st, null);
    }

    /**
     * 构造发送给模型的上下文：模式提示 + system 提示 + 最近 historyLimit 条消息，
     * 并按总字符上限从最旧的消息开始裁剪，避免超出模型上下文窗口。
     */
    JSONArray context(String sessionId, JSONObject st, String mode) throws JSONException {
        JSONArray out = new JSONArray();
        String modePart = modePrompt(mode);
        String userPart = st.optString("systemPrompt", "").trim();
        // 会话级系统提示（伙伴/精读等角色的独立人格），优先于全局提示
        String sessionPart = "";
        JSONObject sessionObj = readSession(sessionId);
        if (sessionObj != null) {
            sessionPart = sessionObj.optString("sessionSystem", "").trim();
        }
        String combined = userPart;
        if (!sessionPart.isEmpty()) {
            combined = combined.isEmpty() ? sessionPart : combined + "\n\n" + sessionPart;
        }
        String sys = modePart.isEmpty() ? combined : (combined.isEmpty() ? modePart : modePart + "\n\n" + combined);
        sys = sys.trim();
        if (!sys.isEmpty()) {
            JSONObject m = new JSONObject();
            m.put("role", "system");
            m.put("content", sys);
            out.put(m);
        }
        synchronized (lock) {
            JSONObject s = sessionObj;
            if (s == null) {
                return out;
            }
            JSONArray msgs = s.optJSONArray("messages");
            if (msgs == null) {
                return out;
            }
            int limit = st.optInt("historyLimit", 20);
            if (limit < 1) {
                limit = 1;
            }
            List<JSONObject> picked = new ArrayList<>();
            int chars = 0;
            for (int i = msgs.length() - 1; i >= 0 && picked.size() < limit; i--) {
                JSONObject m = msgs.optJSONObject(i);
                if (m == null) {
                    continue;
                }
                String role = m.optString("role", "");
                if (!"user".equals(role) && !"assistant".equals(role)) {
                    continue;
                }
                String content = m.optString("content", "");
                if (content.isEmpty()) {
                    continue;
                }
                if (chars + content.length() > MAX_CONTEXT_CHARS && !picked.isEmpty()) {
                    break;
                }
                chars += content.length();
                JSONObject o = new JSONObject();
                o.put("role", role);
                o.put("content", content);
                picked.add(o);
            }
            Collections.reverse(picked);
            for (JSONObject o : picked) {
                out.put(o);
            }
        }
        return out;
    }

    // -------------------------------------------------------------- activities

    private static final String ACTIVITIES_FILE = "activities.json";

    private JSONArray loadActivitiesLocked() {
        JSONArray arr = null;
        String raw = readText(new File(dir, ACTIVITIES_FILE));
        if (raw != null) {
            try {
                arr = new JSONArray(raw);
            } catch (Exception ignored) { }
        }
        if (arr == null) {
            arr = new JSONArray();
        }
        sortActivities(arr);
        return arr;
    }

    private static void sortActivities(JSONArray arr) {
        List<JSONObject> list = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o != null) {
                list.add(o);
            }
        }
        Collections.sort(list, (a, b) -> Long.compare(b.optLong("updatedAt", 0), a.optLong("updatedAt", 0)));
        while (arr.length() > 0) {
            arr.remove(arr.length() - 1);
        }
        for (JSONObject o : list) {
            arr.put(o);
        }
    }

    JSONArray listActivities() {
        synchronized (lock) {
            return loadActivitiesLocked();
        }
    }

    /** 新建或更新一条学习活动；返回规范化后的活动对象。 */
    JSONObject saveActivity(JSONObject in) throws JSONException {
        synchronized (lock) {
            String title = in.optString("title", "").trim();
            if (title.isEmpty()) {
                throw new JSONException("请填写学习活动标题");
            }
            String kind = in.optString("kind", "practice");
            if (!"practice".equals(kind) && !"lesson".equals(kind) && !"books".equals(kind)
                    && !"mastery".equals(kind) && !"reading".equals(kind)) {
                kind = "practice";
            }
            String sessionId = cleanId(in.optString("sessionId", ""));
            long now = System.currentTimeMillis();
            String id = cleanId(in.optString("id", ""));
            if (id.isEmpty()) {
                id = "a" + now + Integer.toHexString(random.nextInt(0x1000));
            }
            JSONObject out = new JSONObject();
            out.put("id", id);
            out.put("kind", kind);
            out.put("title", title.length() > 80 ? title.substring(0, 80) : title);
            out.put("sessionId", sessionId);
            if (in.has("meta")) {
                String meta = in.optString("meta", "");
                if (meta.length() > 80) {
                    meta = meta.substring(0, 80);
                }
                out.put("meta", meta);
            }
            out.put("createdAt", in.optLong("createdAt", now));
            out.put("updatedAt", now);

            JSONArray arr = loadActivitiesLocked();
            JSONArray next = new JSONArray();
            boolean replaced = false;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) {
                    continue;
                }
                if (id.equals(o.optString("id"))) {
                    next.put(out);
                    replaced = true;
                } else {
                    next.put(o);
                }
            }
            if (!replaced) {
                next.put(out);
            }
            sortActivities(next);
            writeText(new File(dir, ACTIVITIES_FILE), next.toString());
            return out;
        }
    }

    void deleteActivity(String id) {
        synchronized (lock) {
            String cid = cleanId(id);
            if (cid.isEmpty()) {
                return;
            }
            JSONArray arr = loadActivitiesLocked();
            JSONArray next = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o != null && !cid.equals(o.optString("id"))) {
                    next.put(o);
                }
            }
            writeText(new File(dir, ACTIVITIES_FILE), next.toString());
        }
    }

    /** 清除全部会话（模型设置保留）及其关联的学习活动。 */
    void clearAllSessions() {
        synchronized (lock) {
            for (int i = 0; i < index.length(); i++) {
                JSONObject o = index.optJSONObject(i);
                if (o == null) {
                    continue;
                }
                String id = cleanId(o.optString("id", ""));
                if (!id.isEmpty()) {
                    File f = sessionFile(id);
                    if (f.exists() && !f.delete()) {
                        Log.w(TAG, "cannot delete " + f.getName());
                    }
                }
            }
            index = new JSONArray();
            saveIndex();
            setActiveInternal(null);
            writeText(new File(dir, ACTIVITIES_FILE), "[]");
        }
    }

    // ---------------------------------------------------------- collections
    // 通用本地集合存储，支撑伙伴、笔记、日程、任务、文档、书籍、路径、阅读等
    // 全部功能。每个集合一个 col_<name>.json 文件，存放在应用私有目录，全程离线。

    private static String cleanCol(String name) {
        if (name == null) {
            return "";
        }
        String n = name.replaceAll("[^A-Za-z0-9_-]", "");
        return n.length() > 40 ? n.substring(0, 40) : n;
    }

    private File colFile(String name) {
        return new File(dir, "col_" + cleanCol(name) + ".json");
    }

    private JSONArray loadColLocked(String name) {
        JSONArray arr = null;
        String raw = readText(colFile(name));
        if (raw != null) {
            try {
                arr = new JSONArray(raw);
            } catch (Exception ignored) { }
        }
        return arr == null ? new JSONArray() : arr;
    }

    /** 列出集合中的全部对象；若每条都带 updatedAt，则按时间倒序。 */
    JSONArray colList(String name) {
        synchronized (lock) {
            JSONArray arr = loadColLocked(name);
            boolean sortable = arr.length() > 0;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null || !o.has("updatedAt")) {
                    sortable = false;
                    break;
                }
            }
            if (!sortable) {
                return arr;
            }
            List<JSONObject> list = new ArrayList<>();
            for (int i = 0; i < arr.length(); i++) {
                list.add(arr.optJSONObject(i));
            }
            Collections.sort(list, (a, b) -> Long.compare(b.optLong("updatedAt", 0), a.optLong("updatedAt", 0)));
            JSONArray next = new JSONArray();
            for (JSONObject o : list) {
                next.put(o);
            }
            return next;
        }
    }

    /** 新建或更新一条记录（按 id 匹配），自动补全 id/createdAt/updatedAt。 */
    JSONObject colSave(String name, JSONObject in) throws JSONException {
        synchronized (lock) {
            long now = System.currentTimeMillis();
            String id = cleanId(in.optString("id", ""));
            if (id.isEmpty()) {
                id = "c" + now + Integer.toHexString(random.nextInt(0x1000));
            }
            JSONObject out = new JSONObject(in.toString());
            out.put("id", id);
            if (!out.has("createdAt") || out.isNull("createdAt")) {
                out.put("createdAt", in.optLong("createdAt", now));
            }
            out.put("updatedAt", now);
            JSONArray arr = loadColLocked(name);
            JSONArray next = new JSONArray();
            boolean replaced = false;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) {
                    continue;
                }
                if (id.equals(o.optString("id"))) {
                    next.put(out);
                    replaced = true;
                } else {
                    next.put(o);
                }
            }
            if (!replaced) {
                next.put(out);
            }
            writeText(colFile(name), next.toString());
            return out;
        }
    }

    void colDelete(String name, String id) {
        synchronized (lock) {
            String cid = cleanId(id);
            if (cid.isEmpty()) {
                return;
            }
            JSONArray arr = loadColLocked(name);
            JSONArray next = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o != null && !cid.equals(o.optString("id"))) {
                    next.put(o);
                }
            }
            writeText(colFile(name), next.toString());
        }
    }

    void colClear(String name) {
        synchronized (lock) {
            writeText(colFile(name), "[]");
        }
    }
}
