# DeepTutor for Android

DeepTutor 的 Android 客户端，提供两种使用方式：

| 模式 | 说明 | 需要什么 |
| --- | --- | --- |
| **本机独立对话**（v1.8.0 新增） | 应用内直接连接任意 OpenAI 兼容的大模型接口（OpenAI、DeepSeek、通义千问、智谱、硅基流动、Ollama 等），在手机上完成多轮对话，会话与设置只保存在本机 | 一个模型 API 地址 + Key（本地 Ollama 可免 Key） |
| 连接 DeepTutor 服务器 | 作为 WebView 客户端连接已部署的 DeepTutor 服务（电脑、NAS 或服务器），使用知识库、Books、Mastery Path 等完整工作台 | 一台运行着 `deeptutor start` 的机器 |

DeepTutor 的服务端核心是 Python + Next.js，无法在 APK 内完整运行，因此"独立模式"是在手机上
原生实现一个兼容 OpenAI Chat Completions 协议的轻量客户端，而不是把服务端塞进手机。

## 独立模式特性

- 首次进入点「本机独立对话」→ 右上角 ⚙ 配置：服务商预设、API 地址、API Key、模型、系统提示词、
  温度、携带历史条数；支持「测试连接」验证地址与密钥
- 流式输出（SSE），支持 `reasoning_content` 思考过程折叠显示；可随时「停止生成」
- 完整 Markdown 渲染：标题、列表、表格、引用、任务列表、代码块（highlight.js 高亮 + 一键复制）、
  数学公式（KaTeX，`$...$` / `$$...$$` / `\(...\)` / `\[...\]`），全部资源离线打包，不依赖外网 CDN
- 多会话：侧边抽屉新建 / 切换 / 删除、自动按首条提问生成标题、本地持久化（消息、思考过程、
  手动停止标记），退出重进不丢
- 失败提示可读（401 / 404 / 429 / 超时 / 无法连接等），出错后可一键重试或重新生成
- 复制消息 / 整段会话分享（系统分享面板）
- 跟随系统深浅色
- 零第三方依赖（只用 Android Framework 与 WebView），APK 约 0.5 MB

### 独立模式数据存在哪

应用私有目录 `files/standalone/`：`settings.json`（模型设置，含 API Key）、`index.json`（会话索引）、
`s_<id>.json`（每个会话的消息）。卸载应用即清空；不会上传到任何服务器，也不经过 DeepTutor。

> 提示：API Key 以明文保存在应用私有存储中，请勿在已 root 的设备上存放重要密钥；
> 独立模式不会把 Key 发送给所配置 API 之外的地方。

## 使用

### 路径 A：本机独立对话（无需服务器）

1. 安装 APK，打开后点「**本机独立对话**」
2. 点右上角 ⚙，选择服务商预设（或手动填写 Base URL 与模型），填入 API Key
3. 点「测试连接」确认可用后「保存设置」
4. 回到对话页输入问题即可；示例配置：
   - OpenAI：`https://api.openai.com/v1`，模型 `gpt-4o-mini`
   - DeepSeek：`https://api.deepseek.com/v1`，模型 `deepseek-chat`
   - 通义千问：`https://dashscope.aliyuncs.com/compatible-mode/v1`，模型 `qwen-plus`
   - 硅基流动：`https://api.siliconflow.cn/v1`
   - 智谱：`https://open.bigmodel.cn/api/paas/v4`，模型 `glm-4-flash`
   - Ollama（局域网内的电脑）：`http://电脑IP:11434/v1`，模型如 `qwen2.5:7b`

### 路径 B：连接 DeepTutor 服务器（完整工作台）

1. 在电脑上启动 DeepTutor（`deeptutor start`、Docker 或桌面版），默认监听 `3782` 端口
2. 确保手机与电脑处于同一局域网；远程访问时填写反向代理 / 内网穿透的 `https://` 地址
3. 打开应用，在下方填写地址（如 `http://192.168.1.100:3782`）并点「连接服务器」
4. 通过连通性探测后进入完整 Web 工作台；地址会被记住，下次打开直连
   （远程模式右上角菜单里也能随时切回「本机独立对话」）

> 远程模式下首次使用请在电脑端完成模型与知识库设置；手机端与电脑端读取的是同一份服务端数据。
> 启用多用户认证时，手机端同样会显示登录页并保持登录状态（Cookie 由 WebView 管理）。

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
│       ├── assets/chat/                              # 独立模式离线页面
│       │   ├── index.html  style.css  app.js  logo.png
│       │   └── vendor/                               # marked / DOMPurify / highlight.js / KaTeX（字体已内联）
│       ├── java/com/yunmo/deeptutor/
│       │   ├── MainActivity.java                     # 启动/选择页 + 远程 WebView 模式
│       │   ├── StandaloneActivity.java               # 独立模式容器 + window.DT 桥接
│       │   ├── ChatStore.java                        # 本地会话/设置存储与上下文裁剪
│       │   └── LlmClient.java                        # OpenAI 兼容 SSE 流式客户端
│       └── res/                                      # 布局、主题、图标、文案
├── build.gradle.kts
├── settings.gradle.kts
└── README.md
```

## 已知限制

- 独立模式只实现对话链路（含思考过程显示），不含 DeepTutor 的知识库 RAG、深度研究、视频/播客生成等
  多阶段能力；需要这些能力请连接 DeepTutor 服务器
- 独立模式需要能访问所配置的模型接口（离线时无法推理）；未内置本地模型运行引擎
- 远程模式依赖服务端，网页内通过 `blob:` 动态生成的文件暂不支持直接下载（会在应用内提示）
- 需要 Android 7.0（API 24）及以上
