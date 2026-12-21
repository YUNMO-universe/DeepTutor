# DeepTutor Apps

Clients that host DeepTutor outside a browser tab. Each folder is
self-contained (its own README, dependencies and build scripts) and never
copies core code: apps start or connect to the DeepTutor core and display the
same `web/` interface.

| Folder     | Client                  | Platforms          | Status                     |
| ---------- | ----------------------- | ------------------ | -------------------------- |
| `desktop/` | Open DeepTutor (Electron) | MacOS (Apple Silicon, Intel), Windows (x64) | Preview, built on every release |
| `android/` | DeepTutor for Android | Android 7.0+ (API 24) | Community client: standalone chat via any OpenAI-compatible API, or WebView connected to a running core |

Desktop platforms share `desktop/`; each build target has its own folder in
`desktop/platforms/`, so a Linux build belongs there rather than in a new app. Mobile clients cannot run the Python core locally,
so they live in their own folders as remote clients. The Android client has two
modes. "Standalone" needs no server at all: it talks to any OpenAI-compatible
chat API configured on the phone and keeps sessions locally. "Server" is a
WebView shell: it asks for the address of a running DeepTutor server (default
port 3782) and loads the same `web/` workspace, so models, knowledge bases and
sessions stay on the server and are shared with the desktop and browser.

Every app is versioned with the core it ships and names itself in full, e.g.
`Open DeepTutor for MacOS with Apple Silicon v<version>` or
`Open DeepTutor for Windows v<version>`, next to the web UI's
`Open DeepTutor Web v<version>`.
