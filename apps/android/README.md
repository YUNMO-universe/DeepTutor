# DeepTutor for Android

DeepTutor 的 Android 客户端。**v2.1.0 起，所有功能都可以在本机独立运行，不需要服务器**：
界面从头复刻电脑端 `web/` 的设计（Snow / Cream / Dark 三主题、衬线体问候语、圆角气泡与输入框、
左侧栏、Learning 卡片、Settings 行式设置），并针对手机与平板分别适配，图标为黑白配色。

| 入口 | 说明 | 需要什么 |
| --- | --- | --- |
| **本机工作台**（默认，全部功能） | 应用内原生实现 OpenAI 兼容的流式对话 + 八个进阶功能，全部离线运行、数据只存本机 | 一个模型 API 地址 + Key（本地 Ollama 可免 Key） |
| 连接 DeepTutor 服务器（可选） | 从「设置 → 连接服务器」进入，加载完整 `web/` 工作台，与桌面端共享服务端数据 | 一台运行着 `deeptutor start` 的机器 |

DeepTutor 的服务端核心是 Python + Next.js，无法在 APK 内完整运行，因此本机工作台是在手机上
原生实现一个兼容 OpenAI Chat Completions 协议的轻量客户端，用你配置的模型 API 完成推理。
**v2.1.0 把原先需要服务器的八个功能全部改造为本地等价实现，功能一项不删。**

## 本机工作台特性

- **完全复刻电脑端设计**：Snow / Cream / Dark 三套主题令牌与桌面端一致；Chat 空状态
  `black-logo` + 衬线体「今天我能帮您什么？」；用户气泡 `rounded-2xl`、输入框 `rounded-[26px]`；
  侧边栏导航项（Home / Partners / Personalized Learning / Learning Space / Calendar / Task Board /
  Co-Writer / Settings）与会话分组（今天 / 昨天 / 过去 7 天 / 更早）
- **手机适配**：侧边栏改为顶部抽屉 + 底部四个 Tab（Chat / Learning / Library / Settings）；
  弹层用底部 Sheet，确认与输入用居中 Dialog
- **平板适配**：≥720dp 时侧栏常驻左侧、内容区右移限宽居中（接近桌面端 960px）；
  ≥1024dp 学习卡片三列；横屏矮屏自动压缩垂直留白；远程页表单在大屏居中限宽
- **黑白图标**：应用图标为黑底白色 Logo，支持自适应图标与单色图标（Monochrome）
- 四个对话模式：通用对话 / 苏格拉底导师 / 出题练习 / 简明解释，模式提示词自动注入 system
- 流式输出（SSE），支持 `reasoning_content` 思考过程折叠显示；可随时「停止生成」
- 完整 Markdown 渲染：标题、列表、表格、引用、任务列表、代码块（highlight.js 高亮 + 一键复制）、
  数学公式（KaTeX，`$...$` / `$$...$$` / `\(...\)` / `\[...\]`），全部资源离线打包，不依赖外网 CDN
- 多会话：抽屉新建 / 切换 / 重命名 / 删除 / 清空，自动按首条提问生成标题，本地持久化
- 失败提示可读（401 / 404 / 429 / 超时 / 无法连接等），出错后可一键重试或重新生成
- 复制消息 / 整段会话分享（系统分享面板）；聊天附件可直接导入本地文本文件
- 零第三方依赖（只用 Android Framework 与 WebView），APK 约 0.55 MB

## 八个进阶功能（全部本地、无需服务器）

| 功能 | 本地实现 |
| --- | --- |
| **Partners** | 预设苏格拉底导师 / 学习教练 / 辩论对手 / 写作伙伴 / 考官，并可自定义人格；一键进入带专属 system 人格的对话 |
| **Learning Space** | 笔记本（Markdown）与记忆卡（问答）本地增删改查，可就笔记内容提问 |
| **Calendar** | 月历视图 + 当日日程，创建 / 删除带日期、时间、颜色、备注的学习安排 |
| **Task Board** | 待办 / 进行中 / 已完成三列看板，任务增删改与状态移动 |
| **Co-Writer** | 文档编辑器，AI 续写 / 润色 / 生成提纲 / 扩写，全部调用你配置的模型 |
| **书籍** | 从文件导入或粘贴文本，AI 生成导读，逐段「问这段」或进入对话精读 |
| **掌握路径** | 输入主题 + 基础，AI 生成分阶段路线，每阶段可「开始学习」进入专属会话 |
| **沉浸阅读** | 导入长文，选中文字提问、答案存为批注，或进入对话精读 |

学习活动（练习 / 引导课）与这八个功能共用同一套本地存储；所有数据经 `window.DTApp` 的
通用集合接口保存在应用私有目录，AI 能力经一次性 `ask()` 接口调用你配置的模型，均不依赖 DeepTutor 服务器。

### 数据存在哪

应用私有目录 `files/standalone/`：`settings.json`（模型设置，含 API Key、主题、默认模式、
服务器地址）、`index.json`（会话索引）、`s_<id>.json`（每个会话的消息，含会话级人格提示）、
`activities.json`（学习活动）、`col_<name>.json`（伙伴 / 笔记 / 记忆 / 日程 / 任务 / 文档 /
书籍 / 路径 / 阅读 / 批注等通用集合）。卸载应用即清空；不会上传到任何服务器。

> 提示：API Key 以明文保存在应用私有存储中，请勿在已 root 的设备上存放重要密钥；
> 本机工作台不会把 Key 发送给所配置 API 之外的地方。

## 使用

### 路径 A：本机工作台（无需服务器，全部功能）

1. 安装 APK，打开即是工作台；首次进入会显示「尚未配置模型 API，点此配置」
2. 点底部 **Settings**，选择服务商预设（OpenAI / DeepSeek / 通义千问 / 硅基流动 / 智谱 / Ollama），
   填写 API 地址、Key、模型；可点「测试连接」验证
3. 在 Settings 里还能切换主题、默认模式；保存后自动生效
4. 回到 **Chat** 输入问题即可；从抽屉侧栏可进入 Partners / Learning Space / Calendar /
   Task Board / Co-Writer；从 Personalized Learning 的标签可进入书籍 / 掌握路径 / 沉浸阅读
5. 示例配置：
   - OpenAI：`https://api.openai.com/v1`，模型 `gpt-4o-mini`
   - DeepSeek：`https://api.deepseek.com/v1`，模型 `deepseek-chat`
   - 通义千问：`https://dashscope.aliyuncs.com/compatible-mode/v1`，模型 `qwen-plus`
   - 硅基流动：`https://api.siliconflow.cn/v1`
   - 智谱：`https://open.bigmodel.cn/api/paas/v4`，模型 `glm-4-flash`
   - Ollama（局域网内的电脑）：`http://电脑IP:11434/v1`，模型如 `qwen2.5:7b`

### 路径 B：连接 DeepTutor 服务器（可选，完整工作台）

1. 在电脑上启动 DeepTutor（`deeptutor start`、Docker 或桌面版），默认监听 `3782` 端口
2. 确保手机 / 平板与电脑处于同一局域网；远程访问时填写反向代理 / 内网穿透的 `https://` 地址
3. 在 **Settings → 连接服务器** 填入地址（如 `http://192.168.1.100:3782`）并确认
4. 通过连通性探测后进入完整的 Web 工作台；地址会被记住，下次直接打开
   （服务器页右上角菜单可刷新、切换服务器、浏览器打开、查看关于）

> 需要知识库 RAG、深度研究、视频/播客生成等服务端多阶段能力时，用路径 B。
> 启用多用户认证时，服务器页会显示登录页并保持登录状态（Cookie 由 WebView 管理）。

## 构建

要求：JDK 17+、Android SDK（Platform 34、Build-Tools 34.0.0）。不需要 Node.js。

```sh
cd apps/android
./gradlew :app:assembleRelease
# 产物：app/build/outputs/apk/release/app-release.apk
```

也可以在本机配置 `ANDROID_HOME` 后打开 Android Studio 同步构建。
仓库自带的 GitHub Actions 工作流 `.github/workflows/android-build.yml`
会在 `ubuntu-latest` 上使用预装 Android SDK 构建并上传 APK 产物。

### 签名说明

`release` 构建默认复用 Android 标准 debug 签名，便于直接侧载安装。
若要上架应用商店或长期分发，请在 `app/build.gradle.kts` 中改为自己的
keystore（勿把私钥提交到公开仓库，使用 CI Secrets 注入）。

## 目录

```
apps/android/
├── app/
│   ├── build.gradle.kts
│   └── src/main/
│       ├── AndroidManifest.xml
│       ├── assets/app/                               # 本机工作台离线页面（复刻桌面端设计）
│       │   ├── index.html  style.css  app.js          # 外壳 + 聊天/学习/库/设置
│       │   ├── local.js  local2.js                    # 八个本地功能工作台
│       │   ├── logo-black.png  logo-white.png
│       │   └── vendor/                               # marked / DOMPurify / highlight.js / KaTeX / Lucide
│       ├── java/com/yunmo/deeptutor/
│       │   ├── MainActivity.java                     # 工作台容器 + window.DTApp 桥接 + ask/文件导入
│       │   ├── RemoteActivity.java                   # 远程服务器 WebView（上传/下载/权限/SSL/错误重试）
│       │   ├── ChatStore.java                        # 本地会话/活动/设置/通用集合存储与上下文裁剪
│       │   └── LlmClient.java                        # OpenAI 兼容 SSE 流式客户端
│       └── res/                                      # 布局、主题、黑白图标、文案、平板 dimens
├── build.gradle.kts
├── settings.gradle.kts
└── README.md
```

## 已知限制

- 本机工作台的 AI 能力依赖你配置的模型接口（离线时无法推理）；未内置本地模型运行引擎。
  若电脑上运行 Ollama 等本地模型，手机在同一局域网即可实现端到端离线
- 文本文件导入支持 txt / md / json / html；PDF / EPUB 等二进制文档请连接服务器使用完整工作台
- 知识库 RAG、深度研究、视频/播客生成等多阶段能力仅在连接服务器时提供
- 远程模式下网页内通过 `blob:` 动态生成的文件暂不支持直接下载（会在应用内提示）
- 需要 Android 7.0（API 24）及以上
