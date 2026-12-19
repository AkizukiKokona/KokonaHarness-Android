<p align="center">
  <img src="branding/brand.svg" alt="KokonaHarness" width="380">
</p>

# KokonaHarness

**一整套桌面级 AI 引擎，装进 Android 手机。不用电脑、不用 Root、不用 Termux，也不必先塞一个 Linux 发行版进去。**

[DSH（DeepSeek Harness）](https://github.com/deepseek-ai/deepseek-harness) 会读文件、跑脚本、调工具，只是它一向住在电脑和服务器上。KokonaHarness 把这套引擎原样搬进手机：**Node 26、Python 3.15、git 和整套命令行工具都在包里**，界面仍是官方 DSH Web UI，手机自己的屏幕、通知、剪贴板、截图再按你的授权一项项交给它。

**它和「手机上装个 AI 客户端」的区别，在四个可以自己核对的地方：**

- **零 PRoot、零容器、零 ptrace。** Node 直接跑在 Android 原生 bionic 上，启动就是启动一个普通进程。在一台 2.9 GB 内存的华强北手表上，跑一个 glibc 程序 **16.6 ms**，比同机系统自带的 `/system/bin/true`（21.8 ms）还快——数据和测量方法在下面，[实机录屏在这儿](https://www.bilibili.com/video/BV1XLW96NEqS/)。
- **电脑上能用的插件，这里直接装。** DSH 插件一半是浏览器界面、一半是 Node 宿主，手机跑的是同一套运行时、同一个插件协议——除移动端显示效果之外，**不需要任何额外适配**。
- **它真的能动手。** 读屏幕、点按钮、看通知、截图、改音量亮度——十项能力各有独立的「允许 / 询问 / 关闭」，其中悬浮窗可以先让插件把桌宠画到桌面之上。
- **装一次，之后不用管。** 运行时随包分发，升级先解到临时目录再原子替换，不会留下半套。

> Android 8.1+ · arm64 · 当前 **1.3.0**（168）· 内置 DSH **0.3.0-rc.4** / **KokonaRuntime r56**

## 实测性能：手表上的启动开销

> 测试时间 2026-11-12 · 运行时 r46
>
> **以下数据全部来自一台极限低端设备（华强北手表 / 紫光 UWS6152 / Android 9）。这是下限成绩，主流手机上的启动只会更快。**

### 测试设备条件

| 项 | 值 |
|---|---|
| 机型 | 华强北手表 M60T / hesc（`uws6152_1h10_go`） |
| SoC | 紫光展锐 W527（设备内上报 UWS6152，ums312 平台） |
| CPU | 1× Cortex-A75 + 3× Cortex-A55，全核上限 1.82 GHz，`schedutil` |
| 内存 | 2.9 GB（3+32 配置） |
| 存储 | 32 GB（可用约 25 GB） |
| 系统 | Android 9.0（SDK 28），已停更 |
| 屏幕 | 492×602，226 dpi，74 Hz |
| 性能定位 | 单核约为 2024 年旗舰的 1/5–1/6，进程创建开销远高于主流手机 |

按手机 / 旗舰的尺度，这是一台**极限低端设备**：单核性能、进程创建开销、内存带宽都远低于主流机型。所以下面这组数字应当被当作**下限**来看，而不是「在好机器上也就这样」。

### 启动耗时

同一程序、同一设备、各 **20 次均值**；`kokona-grun` 裸名含 DNS/locale 准备，`--exec` 跳过准备：

| 路径 | 耗时 |
|---|---:|
| bionic 基线（`/system/bin/true`） | 21.8 ms |
| `kokona-grun --exec` | 17.9 ms |
| `kokona-grun` 裸名 | 16.6 ms |

**结论：在该设备上，`kokona-grun` 启动已快于 bionic 原生程序（16.6–17.9 ms vs 21.8 ms）。** 剩余开销主要是每次启动都要做的环境准备（DNS 校验、locale、前缀、清理 bionic 的 `LD_*`），不是 glibc 本身重。

### 测量方法

- 使用**外部计时**（`/usr/bin/time`，或 `date +%s%N` 前后差值），**不是 shell 内循环累计计时**——后者会把 shell 自身约 35 ms 的启动成本算进被测程序，让每个数字整体虚高。
- 每条路径各 20 次取均值，并**已扣除 1.9 ms/次的循环固定开销**。
- 与 r42 的独立测试（bionic 24 ms / `--exec` 16 ms / 裸名 18 ms）互相印证：几轮测量都落在「十几毫秒、快于 bionic」这个结论上。

### 这台设备的计算基线

| 测试 | 结果 |
|---|---|
| AES-256-CBC 单核加密 | 约 977 MB/s |
| Shell 整数循环 20 万次 | 2561 ms |
| 进程创建（`/system/bin/true`） | 21.8 ms（公开资料中主流机型常见 3–8 ms） |

设备不是慢到不能用，但**高频创建进程的成本极高**——这正是早期 sh 包装脚本慢的底层原因：它每跑一次都要 fork 一串 `dirname` / `tr` / `getprop`，在这台机器上每一步都被放大。

### 为什么这是竞争力

- **16.6–17.9 ms 的启动开销**：已经快于 bionic 原生程序（21.8 ms），且是固定成本，不随程序运行时长增长。
- **一次 `execve` 直达 loader**：原生 ELF launcher 在进程内完成准备，没有 toybox sh、没有 fork、没有 `getprop`。
- **开销是固定的启动税**：与程序运行时长、IO 次数无关，和 proot 那种按 syscall 逐次拦截的性质不同。

> 一句话：**在这台低端手表上，KHA 的 glibc 运行路径把启动做到 16.6–17.9 ms，快于系统原生的 bionic 程序（21.8 ms）；开销是固定的启动税，不是架构包袱。**

### 实机演示（B 站）

▶ **[什么，你在华强北上用本地 dsh 吗喵？](https://www.bilibili.com/video/BV1XLW96NEqS/)** · 约 6 分钟

上面这些数字就是在同一台设备上跑出来的。视频是不接电脑、不用 Root，直接在这块手表上跑本地 DSH 的实机录屏——原始录屏，没有剪辑也没有加速，看一遍比看表格直观（录屏时提到的 doc 问题已在本版修复）。

<p align="center">
  <img src="docs/media/watch-dsh-home.jpg" alt="手表上的 DSH 首页（还没开始对话）" width="240">
  <img src="docs/media/watch-device.jpg" alt="同一台手表的系统信息：HESC M60T / Android 9 / 2.83 GB / Unisoc W527" width="240">
  <img src="docs/media/watch-terminal.jpg" alt="内置终端里 dsh --version 输出（截图时为 0.2.2-rc.1）" width="240">
  <img src="docs/media/watch-settings.jpg" alt="KHA 设置里的运行模式：普通 / 无障碍 / 高级" width="240">
</p>

<sub>四张都是同一台手表上的原始截图：首页 → 系统信息 → 内置终端（<code>dsh --version</code> → <code>0.2.2-rc.1</code>，截图时；现为 0.3.0-rc.4）→ KHA 设置。首页置顶，其余按录制先后。</sub>

**真正手机上的测试还没有**：本轮只有这台极限低端设备的成绩。主流手机（骁龙 / 天玑）上的启动与日常使用测试，将尽可能在本周末完成，并会一并制作完整的介绍视频喵。下面这栏先空着，测完就填：

| 设备 | `kokona-grun` 裸名启动 | 备注 |
|---|---:|---|
| 主流手机（待测） | _待补_ | 本周末测试后填写 |

## 路线：从引擎到兼容层，全程不用 PRoot

把 Linux 工具搬上 Android，常见做法是先造一个完整的 Linux 用户空间，再让所有程序住进去。KokonaHarness 选了另一条路，关键在两个点：

- **Node.js 直接跑在 Android 原生的 bionic 上。** 没有 PRoot、没有 Ubuntu 根文件系统、没有 ptrace 拦截——引擎启动就是启动一个普通进程。KokonaRuntime 因此做得更轻，升级按整包全量替换，状态干净、不残留半更新文件。
- **遇到 glibc 程序，交给 `kokona-grun` 按需接住，而不是回头开一个容器。** 默认所有命令仍走 bionic、性能不变；只有以 glibc 链接的 Linux arm64 程序才切换到构建时可带入的独立 glibc 运行器，同样零 PRoot、零 ptrace，启动接近原生。用法与边界见 [`runtime-skills/glibc-runtime/SKILL.md`](runtime-skills/glibc-runtime/SKILL.md)。

换句话说：**从引擎到兼容层，整套运行时都不依赖 PRoot**。这是本项目与「内置完整 Linux 环境」那类路线最根本的区别。

## 它能替你做什么

- **出门在外也能把活交出去。** 通勤、排队、临时没带电脑，一样可以丢一句「把这个月的账单按类别汇总，做成表格和趋势图」，让它读文件、写脚本、把结果交回你手里。
- **让 AI 帮你点手机。** 读屏幕、看通知、点按输入、截图、调媒体和亮度——十项能力各自设成「允许 / 每次询问 / 关闭」，需要确认时由系统弹窗问你，模型没法自己改授权。
- **还是你熟悉的那套 DSH。** 会话、模型切换、插件市场、终端标签、文件树工作台都在，界面是官方 Web UI 加了一点移动端适配，不是另起炉灶的简化版。
- **Linux 命令行工具也能带进来。** 碰到以 glibc 链接的 arm64 程序，不必为了一个工具先装一整套 Linux；`kokona-grun` 直接接住，模型会按 `glibc-runtime` 技能先判断 ELF 解释器再决定怎么跑。
- **装一次，升级不折腾。** KokonaRuntime 随 App 一起打包；升级时先解到临时目录再原子替换旧树，不会留下半套运行时。小修复走启动时自愈，不必重打整包。

### 界面样式：默认心夏 / 简洁模式

设置 → KHA 设置 → 运行模式下面就是「界面样式」，两选一，和运行模式一样是按钮，不是开关：

- **默认样式**：自定义背景图 + 磨砂（模糊）+ 心夏图标。同一栏下面还有两个按钮——**上传图片**（从系统相册/文件里挑一张，作为自己的背景）和 **恢复默认心夏喵**（删掉自定义图，回到随包的那张）。
- **简洁模式**：一次把三样一起关掉——背景图、磨砂模糊、以及自定义图标（桌面图标换回 DSH 默认的鲸鱼图标），界面变成纯色；切回默认样式即全部恢复，图标也会换回心夏。

上传的图片会自动缩到长边 1280 px 再存，避免一张原图把手机内存和启动速度拖下去；它只存在 App 私有目录里，卸载即清。

## 插件：电脑上能用的，这里基本都能用

DSH 的插件由两半组成：浏览器里的界面（client）和 Node 侧的宿主（host）。KokonaHarness 跑的是同一套 DSH 运行时、同一份插件协议，所以**安装方式与桌面完全一致**——在插件市场里点安装，或把打包好的 bundle 放进 profile 目录。

- **功能逻辑不用改。** 插件拿到的仍是同一份会话、同一个文件系统接口、同一张工具注册表。写插件的人不需要为「手机版」单独做一套。
- **只有界面需要照顾窄屏。** 手机上的侧栏会变成抽屉、设置面板铺满屏幕，这些由 App 的注入层统一处理；插件按标准 Web UI 写，窄屏下自然能用。真正需要精细适配的，只是那些依赖横向大画布或鼠标悬停的交互。
- **依赖原生模块的插件要留意。** 用到 Node 原生扩展（N-API）的插件，需要有 Android arm64 的构建产物。本包已经内置 `node-pty`，所以终端类插件开箱可用；其它原生模块要么等作者提供 arm64 版本，要么用 `kokona-grun` 走 glibc 路线。
- **已经在手机上跑通的例子**：`dshmarket`（插件市场）、`dsh-better-sidebar`（文件树 / 编辑器 / 任务工作台）、`dsh-thinking-slider`，以及本仓库自带的 `kha-setthings`（KHA 自有设置页与终端入口）。

### 装坏了怎么办：安全模式

插件是第三方代码，装到一个起不来的版本、或者两个插件互相抢同一个服务，都可能让引擎在打印地址之前就退出。DSH 0.3.0-rc.4 本身已经能兜住大部分情况——普通插件导入失败只记一条警告，其余插件照常启动；只有同步回调里抛出的异常会拖死整个进程。

剩下的情况由安全模式接住：

- **触发条件**：连续 **2 次**启动都没能走到「引擎已就绪」。偶发的一次失败（比如小内存设备上被系统杀掉）不会触发。
- **做了什么**：下一次启动只加载 `@deepseek-ai/dsh-base`、`@deepseek-ai/dsh-web-app`、插件市场和 KHA 设置，**你自己装的插件全部不加载**——但一个都不会被卸载或删除。原来的插件列表和两层 `cordis.patch.yml` 会先备份成 `*.safemode` 留在 profile 目录里。
- **怎么操作**：进入安全模式后，界面顶部有一条黄色横幅。先在插件页把最近安装/刚更新的那个卸载掉，再点横幅 →「退出并重启」。插件列表会按备份恢复（你在安全模式里卸载的不会回来）。
- **如果安全模式下还是起不来**：问题就不在插件，而是运行时或数据目录，错误页会直接这么写。

## 几点须知

- 手机上跑的是 **DSH 引擎和工具环境**；真正动脑的模型请求仍发给你自己配置的服务方，需要联网、按你的账户计费。这里没有离线大模型，和其它 DSH 客户端一样。
- 本项目是**社区第三方作品，与 DeepSeek 官方无关**；DSH 本身由 DeepSeek 开源。
- 仓库已**公开**，[Release](../../releases/latest) 提供可直接安装的 APK，也可按下面的「构建」章节自行打包。设备要求 Android 8.1（API 27）及以上、**仅 arm64-v8a**。<br>
  <sub><i>注：Android 10 以下内核版本过低，沙箱无法启动，只能使用完全权限运行，其余功能正常。</i></sub>
- 让 AI 操作手机需要你主动开启无障碍等权限；不授权的话，它就是一个跑在手机里的 DSH，不涉及屏幕操控。
- **长期放后台再切回前台时，界面可能会重新加载一次**：WebView 被系统回收后恢复，会短暂显示为空白/无内容，这不是崩溃，等几秒它自己刷完就好，期间不要反复切后台或强杀 App。
- 仓库同时在 [GitHub](https://github.com/AkizukiKokona/KokonaHarness-Android) 与 [Codeberg](https://codeberg.org/AkizukiKokona/KokonaHarness-Android) 托管，代码、标签与发行说明两边同步；**两边都发布同名发行版**（Codeberg 侧用 `tools/publish-codeberg-release.sh` 同步，token 从 git 凭据管理器读取，可重复执行，也可用 `CB_REPO` 指定其它仓库）。Codeberg 有 1.5 GiB 的发行版附件配额，因此 **Codeberg 侧仅最新版本保留安装包附件**：更老版本只保留发行页面与说明，并指向 GitHub 同版本的安装包；**GitHub 侧附件不受影响、始终保留**。若配额临时不足，脚本会自动降级为「完整说明 + GitHub 下载链接 + SHA256」。

## 开始使用

1. 直接装 [Release 里的 APK](../../releases/latest)，或准备构建环境（Node/npm 依赖、Android SDK/NDK、Termux arm64 运行时素材）后依次执行 `build-nodepty.sh` → `build-runtime.sh` → `build.sh`。
2. 安装后按系统提示允许「安装未知来源」（项目以侧载为目标，`targetSdk 28`）。
3. 首次启动会解包 `KokonaRuntime`（约 583 MiB），稍等片刻；小修复与执行位补会在每次启动时自愈，无需重装。
4. 在 DSH 设置里配好模型凭据（服务方 / API Key），就可以开始派活了。建议先从不涉及删除、支付的任务试起。

### 麦克风录音

在 KHA 设置的手机权限里控制麦克风，默认每次询问。首次授予 Android 麦克风权限后重试。Agent 调用 `android_record_audio` 时可指定秒数，省略或设为 0 时持续到调用 `op=stop` 或用户停止。离开前台会停止并保存。录音保存在应用私有目录 `~/Documents/Recordings`，清除应用数据或卸载会删除文件。

## 和 DSH Go：同一个目标，两条路线

社区里还有一个很受关注的项目 [DSH Go](https://github.com/ccch1mneyyy/dsh-go)（由 ccch1mneyyy 开发），目标同样是「让 DeepSeek Harness 装进口袋」。两者都是围绕开源 DSH 的非官方客户端，工程取舍不同，谈不上谁替代谁：

| | KokonaHarness（本项目） | DSH Go |
|---|---|---|
| 想解决的事 | 让 DSH 引擎在手机本机独立跑起来 | 手机本机可跑，也能接着用电脑上的 DSH 工作区 |
| 引擎落在哪 | Android **bionic 上直接跑 Node.js**，**不用 PRoot**、不装 Ubuntu 根文件系统、无 ptrace | **PRoot 中的 Ubuntu 24.04** 环境，Node.js 与 DSH 在其中 |
| 遇到 glibc 程序 | 默认仍走 bionic；按需用 **`kokona-grun`** 加载独立 glibc，**同样不用 PRoot**（构建时可带入） | 本机环境本身即完整 Ubuntu 用户空间，glibc 程序在其中直接运行 |
| 界面 | 复用**官方 DSH Web UI**（WebView）+ 移动端定制 | 自研 **Flutter 原生界面**，可切网页版 |
| 连回电脑 | 暂未提供 | **SSH / DSH Remote** |
| 手机操控的授权 | **十项能力**各自 allow / ask / deny，ask 走原生确认闸门 | 三档确认（每次询问 / 本任务 / 始终），敏感操作默认交还用户 |
| 运行环境形态 | KokonaRuntime 快照压缩约 110 MiB、原始 tar 约 527 MiB，整包全量替换 | 首次本机环境建议预留约 1.5 GB，arm64 APK 约 115 MiB |
| 获取方式 | 源码发布，自行构建 | Release 提供 arm64 APK 与完整使用文档 |

> 表中体积与占用取自各自公开记录中的构建数据，会随版本变化。

简单说：DSH Go 用一套完整 Linux 环境换来与桌面更一致的体验，并打通了远程主机；我们选择贴着 Android 原生跑——引擎不用 PRoot，遇到 glibc 程序再用 `kokona-grun` 按需接住，把运行时做轻，同时尽量把界面交还给官方 Web UI。两条路线把复杂度放在了不同的地方，没有高下之分。**如果你的工作区在电脑上、想随时切回去，DSH Go 的远程路线更顺手；如果你更在意「引擎就长在手机里」、不引入容器，以及逐项可控的手机能力授权，欢迎试试我们。** 两个项目都在快速迭代，具体功能以各自最新版本为准——也向社区先行者致意。

## 整体架构

一句话概括：WebView 负责「看得见的界面」，Android 原生层负责「手机才有的能力」，最底下是随 App 一起打包的 `KokonaRuntime`（内置 Node.js 运行时）。

```
┌─────────────────────────────────────────────────────────┐
│  WebView: DSH Web UI（0.3.0-rc.4 + KokonaHarness 定制）  │
│  设置页 / 会话页 / 侧栏 / 插件市场 / 终端标签            │
└───────────────┬─────────────────────────────────────────┘
                │ KokonaBridge (JavaScriptInterface)
┌───────────────▼─────────────────────────────────────────┐
│  Android 壳（Kotlin/Java）                               │
│  MainActivity · EngineService · RuntimeInstaller         │
│  LocalBridgeServer (loopback HTTP + token)               │
│  ConfirmationGate · AndroidPermissions · RunMode         │
│  Accessibility / Notification / Media / Screenshot 服务  │
└───────────────┬─────────────────────────────────────────┘
                │ loopback HTTP / stdio / MCP
┌───────────────▼─────────────────────────────────────────┐
│  KokonaRuntime（App 私有目录）                           │
│  node (Termux bionic arm64) + bash + git/ripgrep/…        │
│  node_modules: @deepseek-ai/dsh 及全部官方依赖            │
│  runtime-skills: android-capabilities / python-runtime    │
│                 / glibc-runtime                           │
│  knhplus-mcp: KNHPlus MCP server（手机能力工具集）         │
└─────────────────────────────────────────────────────────┘
```

### 关键设计

- **不套容器**：Node 直接跑在 Android 的 bionic 上，启动快、体积小，也没有 ptrace 的额外开销；代价是依赖 glibc 的预编译包需要单独适配（现在可按需用 `kokona-grun`，见「已知限制」）。
- **薄原生桥**：Java 侧只做 Android 特有的事（无障碍、通知读取、Shizuku/Root、截图、剪贴板、震动、TTS），其余全部交给 DSH 插件与 MCP。
- **能力逐项授权**：授权状态由 `AndroidPermissions` 持久化到 SharedPreferences（`kokona_permissions`），十项能力各自可选 `allow` / `ask` / `deny`。MCP 每次调用通过 `/policy` 实时读取，模型只能读、不能改；授权项在 `kha-setthings` 插件提供的专属设置页中展示与修改。
- **确认闸门**：`ask` 能力触发 `ConfirmationGate` 原生弹窗，45 秒无响应按拒绝处理；App 不可见时不弹窗，并提示先打开 App。
- **KokonaRuntime 全量安装**：`RuntimeInstaller` 把新快照解到 `KokonaRuntime.new`，确认完整后把旧目录 rename 为 `KokonaRuntime.old`、staging 转正，再删旧树；`runtimeLooksComplete()` 抽查关键文件，避免「版本号相同但目录是空的」被误判为已安装。小修复（JS 补丁、执行位）由 `EngineService` 每次启动幂等写入，不重打整包。

## 手机能力：十项授权

AI 想动手机上的东西，得先过这十道开关。每一项都能单独设成「直接允许 / 每次问我 / 关掉」：

| capability | 含义 | 默认 |
|---|---|---|
| `screen` | 读取屏幕（无障碍节点/前台应用） | allow |
| `screenshot` | 截图 | allow |
| `input` | 点击、滑动、输入 | ask |
| `system` | 打开应用、返回/Home、系统设置 | ask |
| `notifications_read` | 读取通知 | allow |
| `notifications_act` | 点击/清除通知 | ask |
| `media` | 媒体控制、音量/亮度 | ask |
| `clipboard` | 读写剪贴板 | ask |
| `feedback` | TTS、震动/提示 | allow |
| `overlay` | 在其他应用上层显示窗口（桌宠/HUD） | ask |

`allow` 直接执行；`ask` 弹原生确认；`deny` 返回「权限已关闭」。模型通过 `android_policy` 只能读取当前状态。

### 悬浮窗（桌宠 / HUD）

桌宠这类插件要把画面画在其他应用上面，Android 只给了一个入口：`SYSTEM_ALERT_WINDOW`。它是**特殊权限**——没有 `requestPermissions()` 那种弹窗，用户只能去系统「显示在其他应用上层」里手动开。所以这里做的是三件事：

- **设置页「悬浮窗」**：显示当前状态，未授权时给一个「去授权」，直接跳 `ACTION_MANAGE_OVERLAY_PERMISSION`（带包名）；从系统页返回会自动刷新，不需要重启。
- **MCP / bridge**：`android_overlay op=status|request|show|hide`；`android_status` 也带 `canDrawOverlays`，`android_open_settings panel=overlay` 可直达。
- **真的能画**：授权后 `op=show url=file:///...` 会开一块透明 WebView 悬浮窗（`TYPE_APPLICATION_OVERLAY`），参数有 `widthDp` / `heightDp` / `x` / `y` / `alpha` / `draggable` / `touchable`；页面里还能调 `window.KokonaOverlay.moveBy(dx,dy)` / `moveTo(x,y)` / `resize(wDp,hDp)` / `hide()` 自己控制窗口，桌宠不用让 JS 和原生抢触摸。

窗口同一时刻只有一块，重复 `show` 就是更新；引擎停止时它会一并关掉，不会在桌面上留一个没人管的宠物。

## 安全模型与边界

**定位**：十项授权是「防误操作」的 UX 闸门，不是对抗同 UID 代码的安全边界。引擎、插件、MCP 与 App 同 UID 运行，恶意代码原则上可以读写 App 私有文件；这里能防的是模型手滑、网页静默提权和错误调用。

已实施（1.1.0）：

1. **桥接双重校验**：MCP 先按能力判断，Java 侧 `/plus` 再用自己的 `action → capability` 映射复核；能力声明不匹配、未知 action 一律 403。`deny` 在 App 侧最终生效，过期授权无法复活。
2. **一次性审批凭据**：`ask` 由 `/confirm` 在用户点「允许」后签发随机 grant，绑定能力、120 秒过期、单次消费；`/plus` 必须携带且校验通过才执行。
3. **token 不再进 URL**：改为 `Authorization: Bearer`；控制文件权限从错误的全局可读修正为仅 owner 可读写。token 不进 WebView、不进日志。
4. **确认框防轰炸**：用 `onResume`/`onPause` 判断真实可见性，不可见立即返回 `app_not_visible`，不再空等 45 秒；最多 3 个待处理请求，弹窗最小间隔 1.2 秒。
5. **敏感 Bridge 方法加原生确认**：修改授权、恢复默认、切换运行模式、请求 Root/Shizuku 都会先弹原生框，网页脚本无法静默提权。

已知边界（未覆盖）：

- **fs 不在授权内**：`dsh-fs-local` 没有 allow/ask/deny 检查；DSH 权限 preset 在内核 < 5.13 时直接 `danger-full-access`。
- **同 UID 信任边界**：bash/插件可读写 `kokona_permissions.xml`、token、runtime 中的 `server.mjs`；Root 模式下整个引擎以 root 启动，十项授权对 shell/fs 无约束力。
- **审批绑定粒度**：`/confirm` 文案仍由调用方构造（含模型参数），grant 绑定的是「能力」而非单次具体动作。
- **持久化未脱敏**：截图与无障碍文本会以明文进入 DSH 会话 JSONL；本轮未做字段级脱敏。

## 已知限制

- **glibc 程序按需运行**：默认所有命令仍走 bionic，不经任何兼容层；构建时可带入独立的 `kokona-glibc` 与 `kokona-grun` 启动器，让以 glibc 链接的 arm64 程序直接运行，无需 proot / ptrace。若构建时未提供 glibc staging，该 KokonaRuntime 不附带此能力。用法与限制见 [`runtime-skills/glibc-runtime/SKILL.md`](runtime-skills/glibc-runtime/SKILL.md)；硬编码 `/etc/resolv.conf`、`/etc/ssl` 的 Go/Rust 静态二进制仍无法覆盖。
- **语音与 Office 转换**：上游 `sherpa-onnx`、`libreoffice-kit` 的二进制面向 glibc 且在 `process.platform === "android"` 时主动拒绝启动，Android 上这两类能力默认不可用；图像处理走 `sharp-wasm32`。随包的 `libreoffice-kit-wasm`（约 146 MB）在 Android 上是纯死重，已从 KokonaRuntime 移除。
- **终端 PTY**：已用 NDK 交叉编译 `node-pty` 的 N-API 模块（`prebuilds/android-arm64/pty.node`），不再依赖上游预编译。
- **Android 10+ 执行限制**：依赖 `targetSdk 28` 的兼容豁免才能从 App 私有目录 exec / 加载本地二进制；因此目前以 APK 侧载为目标，不走应用商店。

## 构建

这几条命令做的是「组装」而不是「从零编译」——Node、Python、Termux 工具链都是预先备好的素材，
脚本负责裁剪、打包、签名。动手前先确认下面三份素材，否则会在中途报 `missing ...`。

> **构建前须知**
>
> 首个 Release 提供预编译 APK；模型 API Key 需自备。三个脚本默认按 Linux 布局
> （`/workspace/build`、无后缀 `aapt2`、`prebuilt/linux-x86_64`），在 Windows 上可用
> `BUILD_DIR` / `ANDROID_SDK_ROOT` / `ANDROID_NDK_HOME` / `NODE_MODULES` / `PY_SRC`
> 等环境变量重定向，或直接在 WSL 里跑，不必改代码。
> **Windows 上完整跑通踩过的坑**（路径转换、classpath 分隔符、`-encoding UTF-8`、
> Unix 执行位丢失、tar/PAX、`xz`、批量删除保护、CPython 只能 Linux 宿主等）
> 集中记在 [`WINDOWS-BUILD.md`](WINDOWS-BUILD.md)。
>
> **运行时压缩用 zstd**：`build-runtime.sh` / `wsl-repack.sh` 调用 `zstd`（可用 `ZSTD_BIN` 指定路径），
> 设备端的解码器 `app/assets/kunzstd` 已随仓库提供（93 KB，aarch64），无需自己编译。

> **自己编译要留意的四件事**
> 1. **签名**：`build.sh` 把 keystore 放在 `$BUILD_DIR/kokona.keystore`，**不存在就现场生成一个**。
>    想产出能覆盖安装到现有设备上的包，请复用同一个 keystore（换 `BUILD_DIR` 时记得先复制）。
> 2. **SDK 版本可覆盖**：脚本默认 `build-tools/35.0.0` + `platforms/android-35`，SDK 里没装这两个时用
>    `ANDROID_BUILD_TOOLS` / `ANDROID_PLATFORM` 指过去，不用改脚本。
> 3. **缺 `zip` 也能打**：Git Bash 不附带 `zip`，脚本会自动改用 `tools/zip.py`。
> 4. **SHIM 语法门禁**：注入 WebView 的脚本是一串拼接的 Java 字符串字面量，少一个引号就会整段
>    语法错误且 `evaluateJavascript()` **静默失败**（所有样式与侧栏品牌一起失效，日志里却什么都没有）。
>    打包前会先跑 `tools/check-shim.cjs`，不通过直接中断。

**三份必备素材**

| 素材 | 位置 | 说明 |
|---|---|---|
| Termux arm64 运行时 | `$BUILD_DIR/termux-debs/ext/` | 约 40 个 `.deb` 解包，提供 node / bash / rg 及依赖库。脚本按**固定版本**引用 `.so`（如 `libicu.so.78.3`、`libz.so.1.3.2`），换快照需同步改脚本 |
| DSH 的 npm 树 | `$BUILD_DIR/rt/node_modules/` | 安装 `@deepseek-ai/dsh@0.3.0-rc.4` 后打上 `runtime-patches/`、`tools/*.mjs` 的定制补丁；国内可用 npmmirror |
| Python 3.15.2 | `$BUILD_DIR/py-build/pyinstall/`（可用 `PY_SRC` 覆盖） | **完整 CPython 发行版**：`bin/python3.15` + `lib/libpython3.15.so` + 整套 `lib/python3.15`。仓库不生成它，需自行交叉编译 |

**Python 这份要特别留意**：CPython 的 Android 交叉编译只支持 **Linux / macOS 宿主**
（官方 `Android/README.md`：Windows 上不能在本机完成构建，需从别处拷 `prefix`），
因为它要先用宿主工具链编一份 build Python 来引导。Windows 用户走 WSL2 时，
NDK 也必须用 **Linux 版**（`prebuilt/linux-x86_64`）——`build-nodepty.sh` 用的 Windows 版
不能拿来编 CPython。编好后把 prefix 放进 `pyinstall/`，后续组装在 Windows 上照样能跑。

可选：`$BUILD_DIR/glibc-run/staging/` 提供 `kokona-grun`，缺失时只打印 warning；
上面三份缺任意一份会直接报错退出。

```bash
# 先用 bsdtar（Windows 自带 tar.exe）提取新版 Android 二进制，保留原 Termux 目录中的 OpenSSL 3 等依赖
python tools/fetch-runtime-debs.py "$BUILD_DIR"
# 1) 准备 /workspace/build/rt/node_modules（npm 安装 @deepseek-ai/dsh 后打入定制补丁）
# 2) 交叉编译 Android PTY（NDK 27.2 + Termux node 头文件）
./build-nodepty.sh

# 3) 组装 KokonaRuntime（产出 app/assets/runtime.tar.zst）
./build-runtime.sh

# 4) 打包 APK
ANDROID_SDK_ROOT=/workspace/build/android-sdk ./build.sh
```

`build-runtime.sh` 会自动：

- 复制 Termux bionic arm64 的 node/bash/rg 与依赖库；
- 复制 `node_modules`，删除 `.bin` 与符号链接；
- 移除 Linux 桌面专属的 ripgrep、sherpa-onnx、sharp、koffi 二进制；
- 移除 Android 无法使用的 `libreoffice-kit-wasm`（约 146MB）；
- 清理 `.d.ts` 与嵌套重复的 `zod/src`；
- 保留 `node-pty` 的 `android-arm64` / `linux-arm64` 预编译；
- 用 `runtime-patches/node-addon-require-builtin-android.js` 替换 `node-addon-require-builtin` 的原生入口；
- 装入 pnpm 原生 arm64 与 dshmarket；
- 写入 CLI shim（`dsh`、`pnpm`、`gunzip` 等）；
- 视构建环境带入可选的 `kokona-glibc` / `kokona-grun`。

## 目录结构

```
KokonaHarness-Android/
├── app/
│   ├── AndroidManifest.xml        # versionCode 168 / versionName 1.3.0
│   ├── java/com/kokonaharness/android/akizuki/
│   │   ├── MainActivity.java      # WebView、KokonaBridge、SHIM、生命周期
│   │   ├── EngineService.java     # 前台服务、引擎进程、profile 与启动自愈补丁
│   │   ├── RuntimeInstaller.java  # 运行时全量解包 + 原子替换 + 执行位修复
│   │   ├── TarExtractor.java      # 精简 tar/PAX 解包器
│   │   ├── LocalBridgeServer.java # loopback HTTP：/policy /confirm /screenshot …
│   │   ├── AndroidPermissions.java# 十项能力授权持久化
│   │   ├── ConfirmationGate.java  # 原生确认弹窗
│   │   ├── AndroidCapabilities.java # 无障碍/通知/媒体/剪贴板等实现
│   │   ├── RunMode.java           # 普通 / Shizuku / Root
│   │   ├── Diagnostics.java       # 错误页诊断信息
│   │   ├── ScreenshotAccessibilityService.java
│   │   ├── NotificationAccessService.java
│   │   └── ToastCompat.java
│   ├── res/                       # 图标、无障碍说明等
│   ├── libs/                      # Shizuku、xz.jar
│   └── assets/
│       ├── runtime.tar.zst        # 构建产物（不入库）
│       ├── kha-node-patch.cjs     # Node 26 package.json reader 兜底
│       ├── official-settings-client.js # 官方设置页原版（启动时覆盖）
│       ├── kha-setthings/         # 专属设置插件（启动时解压进 runtime）
│       └── seed/                  # DSH profile 种子
├── knhplus-mcp/                   # KNHPlus MCP server（server.mjs）
├── runtime-skills/                # 随 KokonaRuntime 下发的技能说明
│   ├── android-capabilities/
│   ├── python-runtime/
│   └── glibc-runtime/
├── branding/                      # 品牌矢量与图标源素材
├── assets-src/                    # 背景等源资源
├── tools/                         # 构建期补丁脚本 + check-shim.cjs
├── build-runtime.sh               # 组装 KokonaRuntime 快照
├── build-nodepty.sh               # 交叉编译 node-pty（NDK + Termux 头文件）
├── build.sh                       # aapt2 + javac + d8 + zipalign + apksigner
├── runtime-patches/               # 历史定制补丁存档（设置页已停用、require-builtin 回退）
├── WINDOWS-BUILD.md               # Windows 构建踩坑与速查表
└── README.md
```

设置页现已退回官方原版：`EngineService.restoreOfficialSettings()` 每次启动把 `assets/official-settings-client.js` 覆盖到已安装的 `KokonaRuntime`，不必重打 100 MB 快照；`runtime-patches/` 里的设置页补丁仅作历史存档、不再生效。我们的自有功能改由独立插件 **`kha-setthings`** 提供：启动时把 `assets/kha-setthings/` 的四个小文件解压到 `KokonaRuntime/lib/node_modules/kha-setthings/`，并在**每次启动**时与 profile 对账（缺了补上、重名去重、旧的大写包名一并清掉）。插件只注册一个 `settings.section`（运行模式 / 手机能力授权 / 关于，上下排列）和右上角的终端 `settings.action`，**完全不改官方设置布局**；桌面端专属的「打开配置文件」按钮由 WebView shim 一条 CSS 隐藏。其余 DSH UI 定制仍打在 `node_modules/@deepseek-ai/...` 的构建树上，清单见本文末「运行时定制」。

## 最近更新

<details>
<summary>展开开发记录</summary>

**1.3.0**：DSH 0.3.0-rc.4、Node 26.15.1、pnpm 12.30.1、dshmarket 1.88.5、dsh-thinking-slider 0.4.6、dsh-better-sidebar 0.35.1。增加麦克风录音和独立权限控制。

**1.2.9**：修复 GH 本地账号登录 popup：显式启用第一方与第三方 Cookie；provider 页面调用 `window.close()` 时不再由宿主立即销毁 WebView，登录成功仅在 DSH `/dsh/authorized` 结果页加载后关闭，避免 callback/exchange 竞态并保留可读的失败页。新增认证 popup 静态回归门禁。**1.2.8**：恢复左侧栏展开时的心夏签名与 HARNESS 字标，以及窄栏的 K 标志。

**1.2.7**：修复 GH 本地账号授权弹窗提前关闭导致持续登录失败；OAuth 回调到达后继续等待 DSH 完成 token exchange 与授权页完整加载，失败页面仍可自行关闭。修复 runtime 升级目录切换失败时删除旧 runtime、以及版本标记写入失败时遗留新旧状态的问题，切换失败会保留或恢复旧版。添加认证导航回归检查，随 APK 构建执行。**1.2.6**：修复性能下降、权限错误与无法启动。① **根因**：1.2.2 起重新 `npm install` DSH rc.5，覆盖了 1.2.1 打在 `node_modules/@deepseek-ai/*` 里的 Android 兼容补丁（应用私有目录不支持 `link()`、祖先目录不可读导致目录 fsync 报 EACCES、无 `xdg-user-dir`），附件/会话/文件写入因此报权限错误。现由 `tools/patch-android-compat.mjs` 在每次构建时幂等重打（fs-local、attachment-local、session-persistence-jsonl、storage-json、workspace-controller、flock、web-frontend）。② `build-runtime.sh` 每次打包会冲掉 seed 里的 `workspace-controller` 配置，已写进 heredoc，安全模式补丁同步补上。③ 移除每次启动用旧版设置页 `client.js` 覆盖 rc.5 的做法。④ 补全 `spawn-helper`、`rg`、glibc 工具的执行位，解包文件一律至少 0600。⑤ 性能：WebView 注入脚本去掉全文档 MutationObserver 与 4 秒常驻轮询，毛玻璃模糊半径 22→12px。⑥ 体积：清理所有 `@*` 作用域的 npm staging 隐藏目录、Windows ConPTY、桌面 frame-forwarding、`dsh*` 的 src/docs 与 `.map`，runtime 103 MiB / APK 约 103 MiB。运行时 r55，覆盖安装会重解压一次。

**1.2.5**：默认工作区修复 + 终端交互。① **根因**：DSH 0.2.2-rc.5 用 `xdg-user-dir DOCUMENTS` 定位首次工作区（`<Documents>/deepseek-harness/default-workspace`），Android runtime 没有这个命令 → 抛 `system Documents directory is unavailable` → 工作区建不出来，会话/主题读不到，前端反复重试导致卡顿。真机证据：`workspace.json` 里 `initialized:true`、`workspaceIds:[]`，且 `.dsh/workspaces/` 从不存在。② **修复**：在 `cordis.patch.yml` 给 `workspace-controller` 注入 `documentsDirectory: !!js process.env.HOME + '/Documents'`；新 profile 由 seed 提供，老 profile 由 `ensureWorkspaceDocumentsPatch()` 幂等补入（不动用户自己的 patch 内容）。③ **终端**：提示符与输入输出同区、回车执行、上下键历史且跨会话持久化、复制按钮换清屏、首次提示只显示一次并打印上次进入时间。版本 1.2.5 / 163。**④ 体积修复**：APK 从 210 MiB 回落到约 139 MiB。根因是这次 rc.5 在 Windows 上 `npm install`，npm 把 win32-x64 的 optionalDependencies 全装进 node_modules（`libreoffice-kit-win32-x64` 192 MiB、`sherpa-onnx-win-x64` 23 MiB、`sharp-win32-x64` 19 MiB 等约 240 MiB）；已验证可跑的 1.2.1 runtime 里没有这些包。build-runtime.sh 现在显式删除这批 win32 平台包，构建结果不再取决于 npm 当时装了哪些平台包；runtime 升到 r54 触发重解压，让老用户拿到瘦身后的快照。

**1.2.4**：数据目录误重置修复。此前 `resetDshStateIfUnwritable` 在判定 `.dsh` 树里有文件不可写时，会把整个目录改名搬到 `.dsh.reset.<时间戳>`，然后**顺手删掉这个备份**——用户会话、主题、自定义设置与插件配置一次性丢失，且每次启动都可能重复。现在备份**永久保留**，路径写入偏好并在设置页「关于 KHA」显示，不再自动删除。另外原生 launcher 补上 `OPENSSL_CONF`：此前每个经 launcher 启动的 node 都会去读编译进 libcrypto 的 Termux 路径 `/data/data/com.termux/files/usr/etc/tls/openssl.cnf`，被拒绝后向 engine.log 刷 OpenSSL configuration error，现在指向运行时自带的 `etc/tls/openssl.cnf`。**③ 终端输出**：内置终端的日志区现在支持系统长按选择/复制，标题栏另加「复制」一键复制全部输出。运行时升到 r52，只为把重编的 launcher 打进快照（覆盖安装会重解压一次）。

**1.2.3**：悬浮窗权限与宿主。**① 权限**：清单加 `SYSTEM_ALERT_WINDOW`；设置页新增「悬浮窗」一栏，状态自动刷新，「去授权」直接跳 `ACTION_MANAGE_OVERLAY_PERMISSION`（带包名）——这是特殊权限，系统没有运行时弹窗，只能这样授予；`android_status` 增加 `canDrawOverlays`，`android_open_settings` 增加 `panel=overlay`。**② 宿主**：`OverlayHost` 用 `TYPE_APPLICATION_OVERLAY` 托一块透明 WebView，`android_overlay op=show` 传 URL 即可显示桌宠页面，支持尺寸/坐标/透明度/拖动/触摸穿透，页面内可调 `KokonaOverlay.moveBy/moveTo/resize/hide`；同一时刻一块窗口，重复 show 即更新，引擎停止时一并关闭。**③ 授权档位**：新增第十项能力 `overlay`（默认 `ask`），悬浮窗能盖住其他应用，值得单独关。运行时 r51（`knhplus-mcp` 在运行时内），升级会重解压一次。

**1.2.2**：两件事。**① 安全模式**：连续 2 次启动都没走到「引擎已就绪」，下一次只加载 `@deepseek-ai/dsh-base`、`dsh-web-app`、插件市场和 KHA 设置；原插件列表与两层 `cordis.patch.yml` 先备份成 `*.safemode`，界面顶部黄色横幅可一键退出并恢复（安全模式下卸载的插件不会回来）。**② DSH 0.2.2-rc.5**：CLI 入口换成转发 shim（新增 `./profile-boot` export），启动参数契约不变——`--host` / `--port` / `--no-open` 仍由 web-app 解析，launcher 只认 `--profile` / `--patch` / `--dump-*`。rc.5 新增插件兼容性预检：`engines.dsh` 或 DSH peer 不满足的插件会**被禁用并记一条日志**，其余插件继续启动，不再整体退出；因此安全模式现在只兜「同步回调抛异常」这类无法降级的致命路径。内置插件随版本对齐：`dshmarket` 1.74.0、`dsh-better-sidebar` 0.32.1、`dsh-thinking-slider` 0.4.0——旧版 peer 在 rc.5 下会被预检禁用，等于拿掉唯一的插件控制面。运行时 r50，升级需重解压一次。

**1.1.0**（运行时 r39）把 `kokona-grun` 从 170 行 sh 包装脚本**整个换成原生 ELF launcher** （`app/native/kokona-run.c`）：进程内完成 DNS 校验、locale、前缀与环境准备，最后一次 `execve()` 直达 glibc loader，**没有 toybox sh、没有 fork、没有外部命令**。设备实测旧脚本单次 175–192ms，其中 65% 花在 `dirname`/`tr`/`getprop`/`cd+pwd` 的 fork+exec 上；（当时记录的 6ms/26ms 对比数据测量方法不同，已不再作为结论引用）——瓶颈从来不是 glibc。七个 `k*` 工具改成同一个 ELF 按 `argv[0]` 分派（设备端 tar 会丢链接，所以是实体副本），新增 `--exec`（跳过准备）与 `--shell`（一次准备、连续跑多个程序）。同批修掉：无 locale 数据时 `LANG`/`LC_ALL` 一起强制为 C（消除 `locale` 的三行 `Cannot set LC_*`）、DNS 先比对再写（`resolv.conf` 的 mtime 不再无故变化）、热路径彻底不调 `getprop`、`--version`/`--help` 给友好输出。另把「打开目录」统一按平台分派：Android 走系统文件管理器 （`ACTION_VIEW` + externalstorage 文档 URI），Windows / WSL / macOS 行为一行未动；补上 `KOKONA_ANDROID=1` 供运行时判定平台（Node 在 Android 上也报 `linux`）。版本号 1.1.0 / versionCode 149，正式发行版。

**1.0.48**（运行时 r38）`kldd` 连修三轮才走对：`kokona-glibc/bin/ldd` 是 `/system/bin/sh` 脚本，r36 把它交给 loader → `invalid ELF header`；r37 改用 `/system/bin/sh` 却顺手导出了 `LD_LIBRARY_PATH`，bionic 的 sh 自己去加载 glibc 的 `libc.so`（链接脚本）→ `bad ELF magic`。现在**绕开脚本**，直接用 loader 自带的 `--list` 模式，`--library-path` 同时带上前缀与 `~/.local/lib/kokona-glibc`，补充库照样解析，且**一个环境变量都不碰**（skill 里那条禁令就是这么来的）。同批还修了 `dns.servers` 逐行校验与多条 nameserver 拼成一行的老问题、无障碍未授权时改为打开系统设置页、开屏改成分阶段反馈：解压阶段有真实字节进度，显示连续百分比；启动引擎阶段没有可测进度，只保留转圈与「（没有卡死喵）」安抚文字，不再出现 0→88→100 那种跳数字。版本号 1.0.48（versionCode 148），本轮为本地试装包，未发 Release。

**1.0.43** **左侧抽屉**与**设置面板**加上毛玻璃（`backdrop-filter:blur(14px)` + 72% 底）。抽屉原本是实底色，压在主页上亮度几乎一致，两块会读成同一层，所以必须配一点模糊才有边界；设置面板的 `::before` 从 82% 降到 70%，让模糊透出来而不是被近不透明的白盖住。**终端改为全屏**：原先 `MATCH_PARENT` 仍留着 72dp 顶边距和 16dp 圆角，看着像半屏抽屉；现在边距与圆角归零，整个屏幕就是一层终端，点 × 或返回键回到仍然打开的设置界面。README 另补「自己编译要留意的四件事」（keystore、SDK 版本覆盖、zip、SHIM 门禁）。版本号 1.0.43（versionCode 143）。

**1.0.42** 找到 1.0.39 之后「怎么改都没反应」的真正原因：合并 CSS 规则时少了一个引号，注入脚本拼接出来是 `...{'background:...}`，整段 JS 语法错误。而 `evaluateJavascript()` **不上报语法错误**，于是那几版里样式与侧栏品牌一起静默失效，日志干干净净。修复拼接；`brand.svg` 内嵌的 82 KB PNG 用 ImageIO 重编码到 96px 高（SVG 115 KB → 20 KB），品牌图不再走 CSS 变量而是直接内联进 `::after`；`build.sh` 增加 `check-shim.cjs` 门禁。版本号 1.0.42（versionCode 142）。

**1.0.40** 插件页那两条**纯白**其实不是"浓度"问题，是**叠加**：设置面板自己有一层 `::before{background:var(--token);opacity:.82}`，顶栏再叠一层 82% 白，合成就是 1−0.18×0.18≈**96.8%**，肉眼等同纯白，所以怎么调 alpha 都"没有半透明效果"。现在把内置插件管理器的 `.pageBar:before` 与 dshmarket 的 `_stickyHead` / `_head` / `_cats` 一律设为 `transparent`，直接露出面板那一层——顶栏与周围**同一块表面**，边界自然消失。同时修掉 `pageBar::after` 被误加背景（compact 时它只有边框）造成的又一层叠加。侧栏品牌标识也加了两道保险：`--kn-brand` 改为每次加载只写一次（原来用 getPropertyValue 比对 150 KB 的 data URL 永远不相等，等于每轮同步都写 `documentElement.style`，会触发侧栏观察者），并在 `html[data-kn-sb="closed"]` 下把普通 toggle 也纳入品牌锚点，展开态仍然完全不动。版本号 1.0.40（versionCode 140，可覆盖安装）。

**1.0.39** 插件页顶部的**纯白块**（设置 →「插件」，管理页与市场页都有）。真因两条，都不是浓度问题：其一，`color-mix()` 是 Chrome 111+ 语法，设备 WebView 较旧时整条声明被丢弃，回退到 `background: var(--dsw-alias-bg-layer-2)` —— 纯色令牌，于是变成完全不透明的白；现改回 `rgba(255,255,255,.82)` / `rgba(26,26,29,.82)`，任何 WebView 都认。其二，设置面板本身已有 `::before{inset:0;background:var(--dsw-alias-bg-layer-2);opacity:.82}` 铺底，上一版又给面板加了一层背景，两层叠加把弹窗推向实心白；现改为 `background:transparent`，半透明交还上游的 `::before`。另外侧栏收起时的**品牌标识**改为脚本标记锚点（优先 `[data-sidebar-opener]`，否则取非弹窗内的收起态按钮），不再因为某个界面渲染了别的按钮就退回官方图标；展开态不受影响。版本号 1.0.39（versionCode 139，可覆盖安装）。

**1.0.38** 修掉插件化之后的四个真机问题。其一，**客户端插件没声明 `inject`**：`ctx.slots` 属于受声明保护的服务，不导出 `exports.inject = ['slots']` 就会被上下文守卫直接拒绝，异常又被注册守卫吞掉，结果插件市场里能看到这个包、日志里却什么都没有，设置页**始终不出现 KHA 选项卡**。其二，**运行时版本没升导致新旧插件重叠**：r33 的快照里已经带着旧的设置页与旧插件目录，升级后只覆盖了少量文件，旧的 `KHA-Setthings` 与新的 `kha-setthings` 叠在一起；运行时提到 **r34**，强制一次全量重解压 + 原子替换，启动时再对大写旧包名做四处清理（运行时目录、profile 软链、`dependencies` 与 `dsh.profile.bundles`、`cordis.patch.yml` 的 `insert` 行）。其三，`kha-setthings` 不再写进 `dependencies`：它是随运行时下发的自有包、没有 registry 条目，假版本号会让插件管理器一跑 `pnpm install` 就整盘解析失败；改由 `node_modules` 软链 + `bundles` 行挂载，并修好悬空软链不会被重建的问题。其四，**品牌标识固化**：原先的 `html:not([data-kn-modal="1"])` 条件会随任何可见的 `[role=dialog]` 翻转，切界面回来或弹出全屏提示时就退回官方图标；现改为无条件生效。另外半透明不再是写死的白色，顶栏与设置面板改用 `color-mix()` 跟随主题令牌，并显式补 `body[data-ds-dark-theme]` 分支。版本号 1.0.38（versionCode 138，可覆盖安装）。

**1.0.37** 设置页**退回官方原版**，不再打任何设置页补丁：竖屏文字强制横排、桌面端「打开配置文件」按钮隐藏，两处由 WebView shim 处理；原生终端覆盖界面（持久 bash、左滑 / 返回键退出、启动打印提示）保留。随后改为**插件化**：新增独立 bundle `kha-setthings`，注册唯一一个自有设置选项卡（运行模式、手机能力授权、关于，上下排列）并把终端按钮注册到官方 header 右上角的 `settings.action`，因此官方设置布局完全不受影响。侧栏收起时左上角品牌标识恢复：依据 `[data-sidebar-opener]` 元素本身判断，**展开态样式完全未改**。版本号 1.0.37（versionCode 137，保证可覆盖安装）。

**1.0.37** 修掉真机启动失败（Termux `libcrypto.so.3` 写死 `OPENSSLDIR`，改用自带 `openssl.cnf` + `OPENSSL_CONF`）；用 `kha-node-patch.cjs` 兜住 Node 26 原生 package.json reader 的 `ERR_INVALID_PACKAGE_CONFIG`；修 `.dsh` 目录不可写导致的插件装卸 EACCES、pnpm 执行位丢失，以及内置插件每次启动复活（现在可自由安装 / 卸载）；**彻底移除 manifest 增量更新，改为全量原子替换**并加完整性自检；设置页改为启动时幂等补丁（终端入口、禁用桌面端「打开配置文件」、去掉造成花屏的全屏半透明层与 blur）。首个 Release 同时提供 APK，跳过此前所有版本。

**1.0.37** 修掉设置页被侧栏抽屉遮挡的问题，品牌图标只在无对话框时生效；引擎启动时写入系统真实 DNS，为 `kokona-grun` 增加兜底；新增 `brand.svg`、runtime manifest 工具与 `glibc-runtime` 技能说明，并同步构建脚本。

**1.0.37** 运行时改为按 manifest 增量更新，比对 sha256 后只重写变化文件，失败保留旧版本下次重试；版本滚动到 r29。修掉插件市场侧栏图标重复，并预装 `dsh-better-sidebar@0.30.1`（右侧文件树 / 编辑器 / 变更 / 任务 / 侧聊工作台），补上窄屏 CSS 与手势避让。

**1.0.37** 修复早期版本的启动崩溃：丢失的 `node-addon-require-builtin` Android 补丁会让引擎在 host preparation 阶段退出；现以 `--expose-internals` 的 JS 回退替代，并由 `EngineService.ensureRuntimePatch()` 每次启动写入。同时加入侧栏左右滑开合、Kokona 签名展开按钮，修掉 shim 冲突让键盘 inset 真正生效。

**1.0.37** 安全加固：Java 侧 `/plus` 独立复核 `action → capability`，`deny` 最终生效，`ask` 需一次性 120 秒 grant；token 改 `Authorization: Bearer`、控制文件 0600；确认框按真实前后台可见性判定，最多 3 个待处理、间隔 1.2 秒；改授权、重置、切模式、请求 Root/Shizuku 均需原生确认。

**1.0.37** 设置页右上角加入终端入口；为 Android 交叉编译 `node-pty@1.2.0-beta.15` 的 N-API 模块；包体瘦身（移除 146 MB 办公 WASM、桌面原生二进制、`.d.ts` 与重复 `zod/src`），APK 约 90.3 MiB（94,684,584 字节）；软键盘遮挡适配（viewport meta、`visualViewport` inset、原生 IME 兜底）。

</details>

## 运行时定制

构建树中已应用的品牌 / 移动端定制（升级 DSH 时需重新移植）：

- `dsh-client-ui-settings-general`：**已退回官方原版**，不再打任何设置页补丁；竖屏文字横排与「打开配置文件」隐藏由 WebView shim 提供，运行模式 / 权限 / 终端入口改由 `kha-setthings` 插件提供。
- `dsh-client-ui-sidebar`：收起为小 K，展开为完整 Kokona 签名 + HARNESS；App 侧另将完全收起的展开按钮换成签名图，并加入左右滑手势。
- `dsh-client-ui-conversation`：居中布局、移除 Hero 小 K 标记。
- `dsh-client-ui-brand-official`：品牌签名与 HARNESS pill。
- `dsh-client-ui-settings-models`：移动端模型行布局。
- `dsh-client-ui-plugin-manager`：品牌文案。
- `dshmarket`：关闭自带侧栏市场行（`tools/patch-dshmarket-sidebar.mjs`），避免与插件页图标重复。
- `dsh-better-sidebar`：随包预装，bundle 自挂载；App 侧窄屏 CSS 与手势避让。
- `dsh-web-frontend`：标题、KokonaBridge shim、背景层。
- `dsh-fs-local`：Android 硬链接不可用时的独占复制回退。
- `node-addon-require-builtin`：Android 无预编译绑定，`lib/index.js` 换成基于 `--expose-internals` 的 JS 回退（`runtime-patches/node-addon-require-builtin-android.js`）。
- `dsh-node-addon-system`、`dsh-api-workspace-controller`、`dsh-attachment-local`、`dsh-session-persistence-jsonl` 等兼容补丁。

## 许可证

本项目以 **[Apache License 2.0](LICENSE)** 发布，版权归 **AkizukiKokona** 所有（`Copyright 2026 AkizukiKokona`）。

你可以自由使用、修改、分发本项目（包括商业用途），只需保留版权与许可声明，并在分发时附上 Apache 2.0 的许可证副本。完整条款见仓库根目录的 [`LICENSE`](LICENSE)。

## 版本

- App：**1.3.0**（versionCode 168）
- DSH：**0.3.0-rc.4**
- KokonaRuntime：**dsh-0.3.0-rc.4-r56**
- 平台：Android 8.1+（API 27）/ arm64-v8a / `targetSdk 28`
- KokonaRuntime 快照 `runtime.tar.zst` 约 110 MiB、原始 tar 约 527 MiB（不入库，随 Release 的 APK 分发）
- 仓库：public · Release 以当前版本为准，跳过此前所有版本

**1.2.1**：两件事。**① 更正文档性能数据**：此前 README 与 `glibc-runtime/SKILL.md` 里的性能数字来自在 shell 内对循环计时——shell 自身约 35ms 的启动开销被算进了被测程序，数值整体虚高，属测量方法污染，已全部作废。现按 r46 外部计时（父进程记 `fork`+`exec` 到子进程退出，20 次均值，已扣除 1.9ms/次循环固定开销）重写：**bionic 基线 21.8ms、`--exec` 17.9ms、裸名 16.6ms**，结论是 **`kokona-grun` 启动已快于系统原生 bionic 程序**。「裸 loader 约 6ms」保留但注明是跳过 launcher 的理论下限；24/26ms 等旧值标注为不同设备/计时方式的结果。**② 界面样式补齐**：简洁模式现在一次关掉三样——自定义背景、磨砂（`backdrop-filter`）、以及自定义图标（桌面图标切回 DSH 默认鲸鱼图标，用两个 `<activity-alias>` 互斥启用实现，无需重装）；默认样式下同一栏新增「上传图片」（系统选图，自动缩到长边 1280px、JPEG 84 存入 App 私有目录，经 bridge 以 data URL 注入 `#kokona-bg`）与「恢复默认心夏喵」。运行时 r49（仅为让升级用户拿到更正后的 SKILL.md）。


**1.2.0**：**运行时压缩格式 xz → zstd**。启动/升级时那一次解包从 `xz -6` 换成 `zstd -19`：压缩包大几 MB，但设备端解压是单线程的，zstd 的解码速度是 xz 的数倍，首次安装与每次版本升级的等待明显缩短。解码不用 Java 库（Android 没有 zstd API），而是随包带一个 92 KB 的原生解码器 `kunzstd`：压缩资源从 stdin 灌进去、tar 从 stdout 直接进 `TarExtractor`，全程不落临时文件；`app/libs/xz.jar` 与 XZ 依赖一并移除。**新增「简洁模式」**（设置 → KHA 设置 → 运行模式下方，与运行模式一样是两选一按钮，不是开关）：选「简洁模式」会同时关掉自定义背景（`#kokona-bg`）与磨砂/模糊（`backdrop-filter`），界面回到纯白；选「默认样式」恢复原状，状态持久化。同时把「检查更新」移到该页最下方。文档补一句：长期后台再切回前台，WebView 可能重载并短暂空白，等几秒即恢复。运行时 r48。

**1.1.8**：修 r46 唯一阻塞项 DOC-1（文档说反话）。**根因**：`--shell` 把每一行都送进 glibc loader（`ld-linux --library-path <prefix>/lib <prog>`），而 k* 启动器是 **bionic ELF**，ld.so 会按 `--library-path` 去找它自己的 `libdl.so`，于是报 `libdl.so: cannot open shared object file`。**修复**（方案 A，改实现）：launcher 先读 ELF 的 `PT_INTERP` 分流——glibc 程序仍走内置 loader；所有 bionic ELF 直接 `execv`，并清掉 `LD_LIBRARY_PATH`/`LD_PRELOAD`/`LD_DEBUG`/`LD_DEBUG_OUTPUT`/`LD_BIND_NOW`。同一规则也用于单条命令（`kokona-grun klocale` 此前同样失败）。现在 `--shell` 内 `kgetconf LONG_BIT` → `64`、`klocale` → `C`，同时 `getconf` 等 glibc 程序行为不变。`--help` 与 `glibc-runtime/SKILL.md` 已按实际分流规则改写。运行时 r47。

**1.1.7**：修 r45 遗留。**P0 D4 读回假阴性**：`android_set_text` 根因是 WebView 输入框的 `text` 属性恒空，旧代码把「读回为空」当成失败抛错，导致 Agent 看到 `ok:false` 重试、重复写入。现改为：读回匹配 → `verified:true`；读回为空/不一致 → **`ok:true` + `verified:false` + `reason`**（不再 `ok:false`）；清空仍 `verified:true`；`node_action set_text` 同步。**P1**：`android_status.screenshotSupported` 恒 true + `screenshotMethod`；MediaProjection 授权缓存（首次弹框、之后同一会话复用不弹）；`--shell` 内 k* 已可用（`resolve_bare` 兼容 runtime bin）。**P2**：文档补 WebView text 恒空、已授权不弹框；README 性能段当时写法有误（在 shell 内计时，混入了 shell 自身开销），已在 1.2.1 更正为外部计时结果。运行时 r46。

**1.1.6**：按缺陷清单修功能项。**D4 文本输入闭环**：`android_set_text` 写入后**回读节点树校验**，读回不一致直接返回失败（根因：此前只要 `performAction` 返回 true 就报 ok；且 `callBridge` 过滤空字符串，清空请求到 Java 变成 missing text）。清空支持 `text=""` 或 `clear=true`；`node_action set_text` 同步加回读校验。**DOC-1** `android_status.screenshotSupported` 改为恒 true 并加 `screenshotMethod`（SDK<30 由 MediaProjection 支撑）。**DOC-4** `kldd` 对 bionic/脚本/静态 ELF 直接非零 rc 并打印原因（根因：loader `--list` 对非 glibc 目标也返回 0）。**DOC-5** `--version` 补版本号。**DOC-3** `--shell` 裸名解析同时尝试 prefix `bin/` 与 runtime `bin/`，k* 启动器在 --shell 内可用。**DOC-2/DOC-6** 文档注明 `android_foreground` 可能返回 IME、set_text 清空与校验语义。运行时 r45。

**1.1.5**：按实测缺陷清单修复。**P0-1 git HTTPS**：内置 git 的信任锚硬编码为 Termux 路径、且不认 `SSL_CERT_FILE`；已在引擎与终端环境补 `GIT_SSL_CAINFO=<runtime>/etc/tls/cert.pem`，HTTPS 远端恢复（本地仓库不受影响）。**P0-2 通知使用权**：`android_open_settings` 新增 `notification_listener` 面板直达系统「通知使用权」，错误提示也改为指向该系统页，不再引导到走不通的「环境高级设置」。**P0-3 截图**：修 `android_screenshot` 的 `Body is unusable`（响应体被读两次，改为只读一次）；SDK<30 改走 `MediaProjection`（系统授权弹窗 → VirtualDisplay/ImageReader 抓一帧 → PNG，不落盘），不再只报「不可用」。**文档**：`python-runtime` 移除「curses/readline 已内置」的错误声明；`glibc-runtime` 注明 `kldd` 仅适用 glibc 目标；`android-capabilities` 更新截图/通知说明。运行时 r44（skills 与 knhplus-mcp 更新，升级需重解压一次）。

**1.1.4**：修 `kokona-grun` 的裸命令名解析与 `--help` 文案不一致。此前 `kokona-grun getconf LONG_BIT` 把 `getconf` 当相对路径直接交给 loader，报 `cannot open shared object file: getconf`（rc=127）；现 launcher 在 `execve` 前把**不含 `/`** 的参数解析为 `<prefix>/bin/<name>`（先确认存在且可执行；否则保持原样、由 loader 报原语义，不新增 ENOENT 误报），**含 `/`** 的路径原样传递。`--help` 与 `glibc-runtime/SKILL.md` 已同步改写，消除「必须写路径」与「裸名解析」的矛盾；并注明 `prefix/bin/ldd` 是 shell 脚本、查依赖请用 `kldd`。运行时 r43（launcher 与 SKILL.md 均更新，升级需重解压一次）。

**1.1.3**：**WebView 键盘避让**——原生侧改用 `WindowInsets`（API 30+ 取 `Type.ime()` 精确高度，低于 30 回落 `getSystemWindowInsetBottom`）在根视图监听键盘，经 `evaluateJavascript` 注入 `window.onKeyboardHeight(<px>)` 把高度推给网页；网页据此给 body 加 `padding-bottom` 并复用 `--kn-keyboard-inset`，聚焦输入框 `scrollIntoView({block:'center'})`。原生不再给 WebView 加底部 padding（单一来源，杜绝双重留白），也不依赖旧系统 WebView（Chrome/131，低于 M139）的 `visualViewport` resize。**R3 收尾**：`glibc-runtime/SKILL.md` 新增「getconf 变量限制」小节，明确 `PATH_SEPARATOR` 不可用并列出已确认可用的 7 个变量。运行时 r41 不变（仅 App 侧改动）。

**1.1.2**：修 r40 回归。**R1（发行阻断）**：CPython 扩展模块 `_sqlite3`/`_ssl`/`_hashlib` 依赖的 `libsqlite3_python.so`/`libssl_python.so`/`libcrypto_python.so` 此前漏打（打包只拷了 `libpython3.15.so`），导致 `import sqlite3`/`import ssl` 报 "library lib*_python.so not found"；现从原始交叉构建 prefix 补进 `lib/`。`ensurepip` 自带的 `pip-26.2.2-py3-none-any.whl` 此前未解包，`pip` 不可用；现解压进 `site-packages`，`python -m pip` 可用。**R2**：`--shell` 原把每行直接当程序路径 exec，无解析；现跳过空行与 `#` 注释、按空白切分参数、bare 命令名解析到 `$G/bin`，`--help` 写清语义（它**不是** shell）。**R3**：`glibc-runtime/SKILL.md` 明确标注 `getconf PATH_SEPARATOR` 在 glibc 2.44 下已确认不可用（用字面 `:` 代替）。打包新增强制自检：扫描全部 `lib-dynload` 模块的 `DT_NEEDED`，任一依赖不在 `lib/` 且非 Android 系统库则构建失败；并校验 `site-packages/pip` 存在、`python3.15` 为 0755。

**1.1.1**：修复 Python 启动器 `python/bin/python3.15` 权限位丢失（0644 → 0755，否则 `python`/`python3`/`pip` 一律 rc=126）；设备端 `ensureExecutables` 与打包自检双重兜底。文档补充：Android 无 `/tmp`（用 `$TMPDIR`）、不内置编译器/工具链（需编译请在开发机完成再推送设备）。P11（`.so` 的 x 位）经核实无需改动。
