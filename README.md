# Agent Island

**简体中文** · [English](README.en.md)

一个 **Windows** 上的「灵动岛」式悬浮胶囊。它常驻屏幕顶部正中，实时、并行地显示本机所有 AI 编程 Agent 在干什么：

**Claude Code · Codex · T3 Code · Antigravity · DeepSeek Harness · ZCode**

不用装插件，也不改任何配置。它只读取各 Agent 自己写下的日志和数据库，打开就能用。

## 功能

### 胶囊的几种形态

| 状态 | 显示内容 |
|---|---|
| 空闲 | 一颗极简小胶囊（样式可自定义，见下文） |
| 1 个 Agent 在工作 | 品牌图标、任务名、动态指示器、计时器 |
| 2 个以上并行 | 叠放的品牌图标和「N 个 Agent」 |
| 刚完成 / 出错 | 完成或出错的提示，保留 90 秒 |
| 展开（鼠标悬停，点击可固定） | 每个运行中或刚完成的 Agent 一张卡片，显示当前动作（如「Bash · 运行测试」）、耗时、目录和模型 |

各形态之间用弹簧动画变形，悬停后约 37 ms 开始展开。

### 不打扰

- 不抢键盘焦点，不出现在 Alt-Tab 里。
- 透明区域鼠标穿透，只有胶囊本身响应鼠标。
- 可以设置空闲时自动隐藏：胶囊缩成顶部一条细线，鼠标碰到就弹出来。

### 外观自定义

点展开态右上角的 ✦ 按钮打开外观面板，修改后立即生效，并保存到 `settings.json`。

**空闲时显示：**

- **呼吸点**：六个品牌色小圆点轮流呼吸（默认）。
- **Clawd 像素小人**：在胶囊里到处走，走累了停下来做个空闲动作，比如打瞌睡、喝咖啡、喝茶、打哈欠、戴耳机听歌、吹泡泡。动作集合可以自己勾选，也可以关掉走动让它原地表演，还能配一句短状态字。
- **颜文字**：内置 10 组，可以固定一个，也可以每 8 秒轮换；胶囊宽度随内容自适应。
- **自定义文字**：一句最多 40 个字的短文案。

**工作时的指示器：**

- **音浪**：经典的跳动声波（默认）。
- **Clawd 工作动作**：工作中、思考、等待、完成、出错五个状态，每个状态各选一个动作（每个状态有 4–6 个可选）。
- **自定义文字 / Emoji**：比如 `⚡ 搬砖中`，最多 20 个字。
- **SVG 小表情**：代码绘制，随状态变换表情。

34 个 Clawd 动作按原始像素网格无损保存，总共约 112 KB。显示时每个像素都放大成整数个屏幕像素，在 100 %、125 %、150 % 等各种缩放下都清晰锐利。

### 其他

- **系统托盘**：显示/隐藏、6 Agent 演示模式、空闲自动隐藏、切换语言、移回顶部居中、退出。
- **多语言**：简体中文和英文，默认跟随系统语言。可以用展开态右上角的「中 / EN」按钮切换，也可以在托盘菜单里切换。
- **可选的本地 Webhook**（`127.0.0.1:47890`）：接收 Claude Code 的 Hook 事件，状态几乎即时更新，还能可靠识别「等待你授权」。配置方法见 [docs/hooks.md](docs/hooks.md)。

## 数据从哪来（严格只读）

| Agent | 读取的位置 |
|---|---|
| Claude Code | `~/.claude/projects/*/*.jsonl` 中最近更新的文件尾部（可叠加 Hook 推送） |
| Codex | `~/.codex/sessions/**/rollout-*.jsonl` 中最近更新的文件尾部，会话名取自 `session_index.jsonl` |
| T3 Code | `~/.t3/userdata/statev2.sqlite` |
| Antigravity | `~/.gemini/antigravity{,-cli}/conversation_summaries.db` |
| DeepSeek Harness | `~/.dsh/sessions/*/*/session.v4.jsonl.zstd` 与 `storages/session_projcache/sessions/*.json` |
| ZCode | `~/.zcode/cli/db/db.sqlite` 与 `~/.zcode/v2/tasks-index.sqlite` |

只读是硬性保证，不只是约定：

- 日志文件只以读方式打开，只读末尾一段。
- SQLite 以 `SQLITE_OPEN_READ_ONLY` 加 `PRAGMA query_only` 打开，任何写语句都会被拒绝。
- 如果数据库旁边没有 WAL 辅助文件，就改用 `immutable=1` 打开，连 `-wal` / `-shm` 文件都不会创建。
- 唯一会写的文件是 Agent Island 自己的设置：`%APPDATA%\dev.agentisland.app\settings.json`。

各数据源的状态机见 [docs/DESIGN.md](docs/DESIGN.md)。

## 下载

到 [Releases](https://github.com/Catabaka/agent-island/releases/latest) 下载：

- `AgentIsland_<版本>_x64-setup.exe`：**推荐**，安装版；
- `AgentIsland_<版本>_x64_portable.exe`：免安装，双击即用；
- `AgentIsland_<版本>_x64_en-US.msi`：MSI 安装包。

需要 64 位 Windows 10/11 和 WebView2（Windows 11 自带）。程序还没有代码签名，第一次运行时如果 SmartScreen 拦截，点「更多信息 → 仍要运行」。

## 从源码构建

**环境要求：**

- Rust（MSVC 工具链）
- Node.js 20 以上
- WebView2（Windows 11 已自带）

```bash
git clone https://github.com/Catabaka/agent-island.git
cd agent-island
npm install                 # 国内网络可加：--registry=https://registry.npmmirror.com
npm run tauri build         # 生成 release 可执行文件和 NSIS/MSI 安装包
```

构建好的程序位于 `src-tauri/target/release/agent-island.exe`（约 5 MB），安装包在 `src-tauri/target/release/bundle/` 下。启动后胶囊出现在屏幕顶部正中，托盘里也会有它的图标。

## 开发

```bash
npm run tauri dev           # 带热更新运行
npm run dev                 # 只开浏览器预览（演示数据）
npm run build               # 类型检查 + 构建前端
npm test                    # 前端测试（29 个，含属性测试）
cd src-tauri && cargo test  # Rust 测试（65 个，含属性测试）
cargo run --example probe   # 打印本机各数据源当前看到的内容（可加 -- --all / --files）
cargo run --release --example bench   # 测一次轮询的耗时
```

浏览器预览支持这些 URL 参数，方便截图：

- `?n=0..6`：演示 Agent 的数量；
- `?pin=1`：直接以展开态打开；
- `?autohide=1`：打开自动隐藏；
- `?lang=en|zh-CN`：指定界面语言。

### 测试与不变量

每个修过的 bug 都有对应的属性测试：用带种子的随机数生成成千上万个用例，去找反例。为了确认这些测试真能抓到 bug，把每个旧 bug 重新放回去时，对应的属性都会失败。

项目依赖的隐含规则都列在 [docs/INVARIANTS.md](docs/INVARIANTS.md)，比如：只读访问、文本清理、设置保存后再读取不变、合并排序、Webhook 存储有上限、悬停命中区域不抖动、Clawd 像素对齐。每条都标明是「已证明」「属性测试覆盖」还是「手动验证」。

```bash
PROP_SEED=42 cargo test merge_invariants    # 重放某个失败用例
PROP_CASES=100000 cargo test properties     # 加大搜索量
```

### 性能

- 一次轮询约 5.6 ms，每 1.5 秒一次，约占单核 0.4 %。
- 空闲时整个程序占单核约 1 %。
- 运行动画时占单核 5–9 %，主要是 WebView2 绘制动画帧的开销。

### 目录结构

```
src/                       React 界面
  components/              胶囊、卡片、外观面板、Clawd、指示器
  lib/                     纯逻辑：外观、Clawd 漫步规划、命中区域（都有测试）
  i18n/                    中英文词典
  assets/clawd/            Clawd 像素动画（CC BY 4.0）
src-tauri/src/
  sources/                 六个只读数据源 + SQLite / 文件工具
  aggregator.rs            合并、去重、完成后保留、排序
  webhook.rs               本地 HTTP 推送接口
  window.rs                Win32 窗口样式、鼠标穿透命中测试
  settings.rs              设置读写与规范化
  properties.rs            属性测试
docs/                      DESIGN.md · hooks.md · INVARIANTS.md
scripts/                   Claude Code Hook 转发脚本、Clawd 素材构建脚本
```

### 添加新语言

1. 新建 `src/i18n/<代码>.ts`，导出一个 `Messages` 对象。类型系统会强制所有键都齐全，`npm test` 还会检查键是否和英文版一致。
2. 在 `src/i18n/core.ts` 的 `DICTS` 和 `LANGS` 里注册它。
3. 在 `src-tauri/src/i18n.rs` 里加一个 `Lang` 变体。那里的 `match` 是穷尽匹配，漏掉任何一条托盘文案都会编译报错。

## 许可证

代码采用 [MIT](LICENSE) 许可。`src/assets/clawd/` 里的 Clawd 动画采用 CC BY 4.0 许可（见致谢）。

> 所有产品名称、图标与品牌商标均归其各自所有者所有。

## 致谢

Clawd pixel animations by khiqwq/clawd-400 (CC BY 4.0).

Clawd 像素动画的作者是风花叶，来自 <https://github.com/khiqwq/clawd-400>，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可使用。本项目对动画做了裁剪，走路动画取自其中一个动画的两帧并去掉了门，详见 [src/assets/clawd/ATTRIBUTION.md](src/assets/clawd/ATTRIBUTION.md)。
