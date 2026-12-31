# topic-demo

[English](README.md) | 简体中文

基于 DeepSeek API 的静态话题示例。无需应用后端，浏览器直接请求配置的 API 服务；开发服务器与本地静态服务器（`pnpm start`）还提供同源代理，不支持 CORS 预检的服务商也能正常使用。

点击 [在线体验](https://deepseek-ai.github.io/chat-demo/) 即可使用，也可以前往 [Releases](https://github.com/deepseek-ai/deepseek-chat-demo/releases) 下载压缩包，解压后双击 `index.html` 在本地使用，无需安装或构建。首次使用时，请在设置中填写 API Key。

## 运行

准备 Node.js 22.12+ 和 pnpm：

```sh
git clone https://github.com/deepseek-ai/chat-demo.git
cd chat-demo
pnpm install
pnpm dev
```

打开 http://localhost:8090 。

生成静态产物：

```sh
pnpm build
```

产物位于 `dist/`，可部署到静态服务器，也可直接打开 `dist/index.html`。直接打开时，浏览器和 API 服务需允许 `file://` 页面的存储与跨域请求。

本地预览构建产物：

```sh
pnpm start
```

默认打开 http://127.0.0.1:8091 ，它和 `pnpm dev` 使用同一套同源代理，因此不支持 CORS 的服务商同样可用。

## 功能

- 多话题、自动标题、重命名与删除；编辑提问、重新生成和切换消息分支。
- 流式回答、深度思考、智能搜索、链接阅读与来源引用；支持停止和符合条件的继续生成。
- 附件上传、粘贴与拖拽，语音输入和回复朗读；移动端录音时输入框首行显示实时频谱。
- Markdown、代码高亮、KaTeX 公式和 Mermaid 图表。
- 简体中文与英文、浅色与深色主题、移动端布局、位置设置、历史导入导出。

## 数据

API Key 和设置保存在浏览器 localStorage，话题及附件原件保存在 IndexedDB，本地数据按浏览器用户配置和站点源（origin）隔离。发送消息、上传附件和使用语音功能时，相应内容会提交给配置的 API 服务。

设置中的历史导入导出使用 ZIP 格式。导入会在确认并校验成功后替换全部本地话题和附件；导出包含话题与本地可用的图片原件，不包含 API Key、设置或非图片附件原件。格式与保留范围见[历史导入导出](src/services/topic/history/README.md)。

设置 → 数据管理 → 删除所有话题，会在确认后清空全部本地话题、附件原件和未发送的草稿，停止正在生成的回复并回到新话题。API Key 和其他设置保留，已上传到 API 服务的文件不受影响。

## 开发

| 命令          | 用途                |
| ------------- | ------------------- |
| `pnpm dev`    | 启动开发服务器      |
| `pnpm build`  | 构建到 `dist/`      |
| `pnpm start`  | 用代理预览 `dist/`  |
| `pnpm artifacts` | 收集各端构建物到 `release/` |
| `pnpm type`   | TypeScript 类型检查 |
| `pnpm lint`   | oxlint 检查         |
| `pnpm format` | oxfmt 格式化        |

[rspack.config.ts](rspack.config.ts) 通过 `createConfig({ devServer })` 支持自定义开发服务器选项。`pnpm dev` 与 `pnpm start` 都会挂载 [server/proxy.js](server/proxy.js) 里的同源代理：浏览器把跨源请求发到 `/__proxy/<scheme>/<host>/<path>`，服务器按路径中的目标地址转发。新增服务商无需白名单、配置文件或重启。客户端只会探测一次 `/__proxy/__health`，没有代理时（如纯静态托管）回退为直连；这类部署仍需支持 CORS 的网关。代理默认接受本机与局域网设备连接，手机等同一局域网设备可直接访问开发服务器；`pnpm start` 监听局域网还需设置 `HOST=0.0.0.0`，需要接受公网来源连接时再设置 `PROXY_ALLOW_REMOTE=1`。

`pnpm artifacts` 把已打包的各端构建物统一复制到 `release/`（不纳入版本库）：`release/web/` 为 Web 端静态站（桌面与移动 Web 共用），`release/windows/` 为可执行文件、MSI 与 NSIS 安装包，`release/android/` 为正式签名的 APK 与 AAB。执行前需先完成对应端构建（`pnpm build`、`pnpm tauri build` 与 Android release 构建）；某端源产物不存在时跳过并保留该端旧目录。

发送消息使用输入区选择的模型（未选择时使用标记为默认的模型），模型在设置的「模型服务商」「模型管理」中配置，不再内置任何接口地址。模型卡片可设置系统提示，留空则不发送 `system`；「DeepSeek 扩展」控制 `latest_reminder`、`safety_check`、标题生成与 `deepseek_*` 工具，其他服务商请关闭。语音使用由服务商 Base URL 推导的 ASR / TTS 接口。附件实际支持的格式以服务端校验为准。

```text
src/
  app/                 应用布局、主题与全局样式
  components/          话题、设置、Markdown 等界面组件
  i18n/                中英文文案
  services/
    api/               API 请求、SSE 与协议类型
    topic/             话题、消息分支、本地存储与历史导入导出
    markdown/          Markdown 解析、代码高亮与图表
    speech/            录音与朗读
  utils/               通用工具
server/
  proxy.js             同源 API 代理（开发与本地预览共用）
  static.js            本地预览 dist/
scripts/
  collect-artifacts.mjs 收集各端构建物到 release/
```

## 许可证

[MIT](LICENSE)。构建会将许可证复制到 `dist/LICENSE`，分发时请一并保留；第三方依赖遵循各自的许可证。
