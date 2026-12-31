# topic-demo

English | [简体中文](README.zh-CN.md)

A static topic demo powered by the DeepSeek API. No application backend is required: the browser connects directly to the configured API service. The dev server and the local static server (`pnpm start`) also expose a same-origin proxy, so providers that reject CORS preflight requests still work.

You can [try the app online](https://deepseek-ai.github.io/chat-demo/) or download the archive from [Releases](https://github.com/deepseek-ai/deepseek-chat-demo/releases), extract it, and double-click `index.html` to use it locally without installation or a build. Enter your API key in Settings before your first topic.

## Getting started

Install Node.js 22.12+ and pnpm, then run:

```sh
git clone https://github.com/deepseek-ai/chat-demo.git
cd chat-demo
pnpm install
pnpm dev
```

Open http://localhost:8090.

To build the static site:

```sh
pnpm build
```

The output is written to `dist/`. Deploy it to a static web server or open `dist/index.html` directly. Opening the file directly requires browser support for storage on `file://` pages and an API service that permits their cross-origin requests.

To preview the build locally, run `pnpm start` (http://127.0.0.1:8091 by default). It serves `dist/` with the same same-origin proxy as `pnpm dev`, so providers that do not support CORS work there too.

## Features

- Multiple topics with automatic titles, renaming, and deletion; edit prompts, regenerate replies, and switch between message branches.
- Streaming replies, deep thinking, smart search, link reading, and source citations; stop generation or continue eligible replies.
- Upload, paste, or drag and drop attachments; use voice input and read replies aloud. A live audio spectrum appears in the first row of the input area while recording on mobile.
- Markdown, syntax highlighting, KaTeX math, and Mermaid diagrams.
- Simplified Chinese and English, light and dark themes, mobile layouts, location settings, and topic history import and export.

## Data and storage

Your API key and settings are stored in the browser's localStorage. Topics and original attachments are stored in IndexedDB. Local data is isolated by browser profile and site origin. Sending messages, uploading attachments, and using speech features sends the relevant content to the configured API service.

History import and export in Settings use ZIP archives. After confirmation and successful validation, importing replaces all local topics and attachments. Exports include topics and locally available original images, but exclude API keys, settings, and original non-image attachments. See the [history import/export documentation (Chinese)](src/services/topic/history/README.md) for the archive format and preservation details.

Settings → Data → Delete all topics clears all local topics, original attachments, and unsent drafts after confirmation. It stops ongoing replies and returns to a new topic. Your API key and settings are preserved; files already uploaded to the API service are not deleted.

## Development

| Command       | Description                  |
| ------------- | ---------------------------- |
| `pnpm dev`    | Start the development server |
| `pnpm build`  | Build into `dist/`           |
| `pnpm start`  | Serve `dist/` with the proxy |
| `pnpm artifacts` | Collect build artifacts into `release/` |
| `pnpm type`   | Run TypeScript type checks   |
| `pnpm lint`   | Lint with oxlint             |
| `pnpm format` | Format with oxfmt            |

[rspack.config.ts](rspack.config.ts) takes `createConfig({ devServer })` for development server options. Both `pnpm dev` and `pnpm start` mount the same-origin proxy in [server/proxy.js](server/proxy.js): the browser sends cross-origin API requests to `/__proxy/<scheme>/<host>/<path>` and the server forwards them from the target in the path. Adding a provider therefore needs no whitelist, configuration file, or restart. The client probes `/__proxy/__health` once and falls back to direct requests when no proxy is available, such as on plain static hosting; deploying without the proxy still requires a CORS-enabled gateway for those providers. The proxy accepts local and private-network connections by default, so devices on the same LAN (such as a phone) can reach it through `pnpm dev`; `pnpm start` also needs `HOST=0.0.0.0` to listen on the LAN, and set `PROXY_ALLOW_REMOTE=1` only when connections from public addresses must be accepted.

`pnpm artifacts` copies built outputs from every target into `release/` (not tracked by git): `release/web/` holds the shared desktop/mobile web static site, `release/windows/` holds the executable, MSI, and NSIS installer, and `release/android/` holds the signed release APK and AAB. Build each target first (`pnpm build`, `pnpm tauri build`, and the Android release build); a target whose source output is missing is skipped and its previous directory is kept.

Topic uses the model selected in the composer (falling back to the model marked as default), configured in Settings → Providers / Models; there is no built-in endpoint. Each model card can set a system prompt; leave it empty to send no `system` field. The DeepSeek extensions switch controls `latest_reminder`, `safety_check`, title generation, and `deepseek_*` tools, so turn it off for other providers. Speech features use ASR / TTS endpoints derived from the provider Base URL. Supported attachment formats are determined by server-side validation.

```text
src/
  app/                 Application layout, themes, and global styles
  components/          Topic, settings, Markdown, and other UI components
  i18n/                English and Chinese translations
  services/
    api/               API requests, SSE, and protocol types
    topic/              Topics, message branches, storage, and history import/export
    markdown/          Markdown parsing, syntax highlighting, and diagrams
    speech/            Audio recording and read-aloud playback
  utils/               Shared utilities
server/
  proxy.js             Same-origin API proxy shared by dev and local preview
  static.js            Serve dist/ locally
scripts/
  collect-artifacts.mjs Collect build artifacts into release/
```

## License

[MIT](LICENSE). The build copies the license to `dist/LICENSE`; include it when distributing the app. Third-party dependencies are subject to their own licenses.
