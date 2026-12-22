# DeepTutor Apps

Clients that host DeepTutor outside a browser tab. Each folder is
self-contained (its own README, dependencies and build scripts) and never
copies core code: apps start or connect to the DeepTutor core and display the
same `web/` interface. The Android client (v2+) mirrors the desktop design on both phones
and tablets: a bottom-tab layout on phones, a permanent left sidebar on tablets, and an
optional WebView entry to the full server workspace.

| Folder     | Client                  | Platforms          | Status                     |
| ---------- | ----------------------- | ------------------ | -------------------------- |
| `desktop/` | Open DeepTutor (Electron) | MacOS (Apple Silicon, Intel), Windows (x64) | Preview, built on every release |
| `android/` | DeepTutor for Android | Android 7.0+ (API 24), phones & tablets | Community client: desktop-style local workspace via any OpenAI-compatible API, or WebView connected to a running core |

Desktop platforms share `desktop/`; each build target has its own folder in
`desktop/platforms/`, so a Linux build belongs there rather than in a new app. Mobile clients cannot run the Python core locally,
so they live in their own folders. The Android client has two entries. The
default "local workspace" needs no server at all: it mirrors the desktop UI,
talks to any OpenAI-compatible chat API configured on the device, and keeps all
data locally. Since v2.1.0 every feature runs offline — Partners, Learning
Space (notes & memory), Calendar, Task Board, Co-Writer, Books, Mastery Paths
and Immersive Reading are all implemented natively with the device's configured
model, not just chat. "Connect server" is an optional WebView shell that loads
the same `web/` workspace from a running DeepTutor server (default port 3782)
for server-only capabilities like knowledge-base RAG and deep research, sharing
models, knowledge bases and sessions with the desktop and browser.

Every app is versioned with the core it ships and names itself in full, e.g.
`Open DeepTutor for MacOS with Apple Silicon v<version>` or
`Open DeepTutor for Windows v<version>`, next to the web UI's
`Open DeepTutor Web v<version>`.
