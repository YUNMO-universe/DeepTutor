# DeepTutor for Android

DeepTutor 的 Android 客户端（WebView 外壳）。它不包含模型、知识库或服务端，
而是连接你已经部署好的 DeepTutor 服务（电脑、NAS 或云服务器），在手机上使用
同一套工作台、会话与学习数据。

## 特性

- 首次启动输入服务器地址（默认端口 `3782`），连通性探测通过后自动保存
- 完整加载 DeepTutor Web 工作台：聊天、知识库、Books、Mastery Path、题库等
- 支持网页文件选择（上传文档）、文件下载到系统"下载"目录、外部链接跳转浏览器
- 支持语音/相机输入（`getUserMedia` 按需申请麦克风、相机权限）
- 支持局域网 `http://` 与远程 `https://`（自签名证书会弹窗确认）
- 返回键按网页历史后退；右上角菜单可刷新、切换服务器、在浏览器打开、查看关于
- 零第三方依赖（只用 Android Framework），APK 体积约 1 MB

## 使用

1. 在电脑上启动 DeepTutor（`deeptutor start`、Docker 或桌面版），默认监听 `3782` 端口
2. 确保手机与电脑在同一局域网；也可通过反向代理/内网穿透使用公网地址
3. 安装 `DeepTutor-Android-v1.7.7.apk`，打开后填写地址，例如 `http://192.168.1.100:3782`
4. 点击「连接服务器」，即可进入工作台

> 首次使用请在电脑端完成模型与知识库设置；手机端与电脑端读取的是同一份服务端数据。
> 如果网页端启用了多用户认证，手机端同样会显示登录页并保持登录状态（Cookie 由 WebView 管理）。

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
│       ├── java/com/yunmo/deeptutor/MainActivity.java   # 全部客户端逻辑
│       └── res/                                         # 布局、主题、图标、文案
├── build.gradle.kts
├── settings.gradle.kts
└── README.md
```

## 已知限制

- 这是 WebView 客户端，离线时无法使用；它依赖服务端完成推理与数据存取
- 网页内通过 `blob:` 动态生成的文件暂不支持直接下载（会在应用内提示）
- 需要 Android 7.0（API 24）及以上
