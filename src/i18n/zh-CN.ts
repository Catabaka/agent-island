// 简体中文界面文案。
import type { Messages } from "./en";

const zhCN: Messages = {
  langName: "简体中文",
  langShort: "中",
  switchLanguage: "语言：简体中文（点击切换）",

  status: { running: "运行中", waiting: "等待中", done: "已完成", error: "已停止" },
  waiting: "等待中",
  agentsCount: (n) => `${n} 个 Agent`,
  waitingCount: (n) => `${n} 个等待中`,

  headingNone: "没有正在运行的 Agent",
  headingAllDone: "全部完成",
  headingRunning: (n) => `${n} 个 Agent 运行中`,

  demo: "演示",
  demoTitle: "用 6 个模拟 Agent 预览效果",
  autoHide: "自动隐藏",
  autoHideTitle: "没有任务运行时自动收起",
  pin: "固定展开",
  unpin: "取消固定（鼠标移开后收起）",

  appearance: "外观",
  appearanceTitle: "自定义空闲胶囊和工作指示器",
  appearanceDone: "完成",
  idleSection: "空闲时",
  activeSection: "工作时",
  idleStyles: { dots: "圆点", clawd: "Clawd", kaomoji: "颜文字", text: "文字", autoHide: "自动隐藏" },
  indicators: { waveform: "音浪", clawd: "Clawd", text: "文字", mascot: "小表情" },
  clawdWander: "到处走动",
  clawdWanderTitle: "空闲动作之间，Clawd 会在胶囊里走来走去",
  clawdIdleSet: "空闲动作 · 点选加入或移出",
  clawdWorkSet: "为每个状态选一个动作",
  workStates: { running: "工作中", thinking: "思考", waiting: "等待", done: "完成", error: "出错" },
  clawdCurrent: (name) => `当前：${name}`,
  clawdCaptionPlaceholder: "可选的简短状态字，如 摸鱼中",
  clawdCredit: "Clawd 像素动画：风花叶（khiqwq/clawd-400）· CC BY 4.0",
  kaomojiRotate: "轮播",
  kaomojiRotateTitle: "每 8 秒换一个",
  idleTextPlaceholder: "一句短文案：签名、提醒……",
  activeTextPlaceholder: "如 Cooking… 或 ⚡ 搬砖中",
  idleTextDefault: "一切安好",
  activeTextDefault: "⚡ 搬砖中",
  autoHideHint: "没有任务运行时缩成屏幕顶部的一条细线。",
  mascotStates: { typing: "敲代码", thinking: "思考中", waiting: "等你确认", done: "完成", error: "已停止" },
  preview: "预览",

  emptyBody: "Claude Code、Codex、T3 Code、Antigravity、DeepSeek Harness 和 ZCode 运行时会自动出现在这里。",
  emptyCta: "试试 6-Agent 演示",

  footerDemo: "演示数据",
  footerHookOn: (port) => `Hook :${port}`,
  footerHookOff: "Hook 未启用",
  sourceActive: (n) => `${n} 个活跃`,

  justNow: "刚刚",
  secondsAgo: (n) => `${n} 秒前`,
  minutesAgo: (n) => `${n} 分钟前`,

  actions: {
    // whole actions
    Thinking: "思考中",
    Writing: "输出中",
    Done: "已完成",
    Finished: "已结束",
    Interrupted: "已中断",
    Error: "出错",
    Running: "运行中",
    "Waiting for approval": "等待批准",
    "Waiting for input": "等待输入",
    "Waiting for you": "等待你的操作",
    Retrying: "重试中",
    Cancelled: "已取消",
    // T3 item / run labels (before " · ")
    Command: "命令",
    Edit: "编辑",
    Tool: "工具",
    Subagent: "子代理",
    queued: "排队中",
    preparing: "准备中",
    starting: "启动中",
    failed: "失败",
    cancelled: "已取消",
    interrupted: "已中断",
    error: "出错",
    // Antigravity run phases
    running: "运行中",
    finishing: "收尾中",
    "waiting for user": "等待用户",
  },
  step: (n) => `第 ${n} 步`,

  demoTitles: {
    claude: "修复 Token 刷新竞态",
    codex: "把解析器迁移到 nom 8",
    t3: "撰写 v0.4 发布说明",
    antigravity: "生成新手引导页面",
    deepseek: "渲染动效视频",
    zcode: "压测哈夫曼编解码",
  },
};

export default zhCN;
