<p align="center">
  <img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/docs/images/readme-banner.svg" width="100%" alt="Obsidian Prism：柔和光效，伙伴相伴">
</p>

<div align="center">

<img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/assets/icon.svg" width="88" alt="Prism 小鲸">

# DSH · Obsidian Prism

**柔和光效、像素伙伴，留出专注的空间。**

为 **DeepSeek Harness** 适配的光学主题：持续的地平线、小小的伙伴舞台，<br>配合打磨后的原生控件，在熟悉的工作区内持续升级。

[English](README.md) · [简体中文](README.zh.md)

<p>
  <a href="https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.36"><img src="https://img.shields.io/badge/release-v0.0.36-526EF0?style=flat-square" alt="v0.0.36"></a>
  <a href="docs/installation.zh.md"><img src="https://img.shields.io/badge/Harness-0.3.0--rc.2-1688BC?style=flat-square" alt="集成目标 Harness 0.3.0-rc.2"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--only-667085?style=flat-square" alt="GPL-3.0-only"></a>
  <a href="https://github.com/daniei-chen/dsh-obsidian-prism/actions/workflows/plugin.yml"><img src="https://github.com/daniei-chen/dsh-obsidian-prism/actions/workflows/plugin.yml/badge.svg" alt="插件检查"></a>
</p>
<p>
  <a href="#experience"><img src="https://img.shields.io/badge/appearance-light%20%26%20dark-7570C9?style=flat-square" alt="浅色与深色主题"></a>
  <a href="#install"><img src="https://img.shields.io/badge/updates-native%20installer-249C80?style=flat-square" alt="原生管理器升级"></a>
  <a href="https://github.com/RMvdesi/obsidian-prism"><img src="https://img.shields.io/badge/built%20upon-RMvdesi%2Fobsidian--prism-3D78C4?style=flat-square" alt="基于 RMvdesi/obsidian-prism"></a>
</p>

[已发布版本](https://github.com/daniei-chen/dsh-obsidian-prism/releases) · [安装与升级](#install) · [本版更新](#v0036) · [上游致谢](#credits)

</div>

> 基于 [@RMvdesi](https://github.com/RMvdesi) 的 [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)，遵循 [GPL-3.0](LICENSE)。本项目是独立维护的 Harness 适配版，在 [NOTICE](NOTICE)、[NOTICE.upstream](NOTICE.upstream) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 中保留上游完整署名链。

---

<a id="experience"></a>

![Prism 新会话：地平线光效与像素伙伴](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/docs/images/prism-home.jpg)

静态外观预览使用已发布 v0.0.17 的资源。

## 更舒服的工作界面

| | 插件提供的体验 |
| --- | --- |
| **持续的光效** | 新会话保留字符波纹，发送后呈现柔和地平线；已有会话之间切换，底部光效持续保留。 |
| **有记忆的伙伴** | 像素伙伴的位置、互动与叠放状态不受会话切换影响。 |
| **季节飘雪** | 使用 Antigravity 原版飘雪渲染器，在官方节日期间呈现雪粒和输入框边沿积雪。 |
| **原生操作** | 项目、权限、工具、供应商模型与推理档位仍由 Harness 管理。 |
| **清楚的数据** | 速度、缓存命中率和上下文分别显示真实读数；宿主未提供容量时明确说明。 |

![Prism 在 DeepSeek Harness 中的对话界面](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/docs/images/prism-chat.jpg)

<details>
<summary><strong>细节预览 · 模型、统计、指令与浏览器</strong></summary>

| 模型与推理 | 缓存详情 | 紧凑指令 |
| :---: | :---: | :---: |
| ![默认展开模型与推理滑块](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/docs/images/prism-models.jpg) | ![紧凑的真实缓存读数](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/docs/images/prism-cache.jpg) | ![纯白、跟随语言的添加菜单](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/docs/images/prism-add.jpg) |

![原生浏览器起始页](https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.17/docs/images/prism-browser.jpg)

</details>

<a id="v0036"></a>

## v0.0.36 更新

- 工作区移动会话时先检查目标项目和运行状态；批量移动通过完整预检后再提交，保留 Harness 对会话、路由与权限的管理。
- 思考翻译补齐请求超时、取消清理与输出清理；隐藏的 `<think>` 内容不会混入翻译结果。设置语言与代理地址按固定上游行为校验。
- 文件预览补充 XHTML、外链协议检查、文件流释放和临时占用重试；错误提示进行脱敏并支持重试。
- 优化原生侧栏完成提示、工作区代码导航与折叠、Home Studio 用量状态，以及伙伴输入和滚动互动。
- 创意工坊图库筛选、视频回退与场景设置继续对齐上游，同时保留 Harness 的原生浏览器和会话所有权。

[版本说明与适配范围](docs/releases/v0.0.36.md#integration-status)

<a id="v0035"></a>

## v0.0.35 更新

- 设置页等待 Harness 返回已确认的配置后才显示开关；等待和读取失败均以当前软件语言提示，不会把临时的“关闭”默认值写回。
- Harness 将配置标为只读时，Prism 保留已确认状态并锁定写控件，配置导航、搜索与导出仍可使用；真实保存的“关闭”状态仍显示为关闭。
- 壁纸透明度、模糊、压暗和对话遮罩均支持窗口内预览，提交时只保存一次。

[版本说明与适配范围](docs/releases/v0.0.35.md#integration-status)

<a id="v0034"></a>

## v0.0.34 更新

- 修复普通聊天中输入卡遮住底光的问题。开启「输入框棱镜卡片化」后，光带可柔和透过卡片；离开全屏浏览器时恢复对话光效。
- 拖动壁纸透明度时实时预览，松手保存一次，拖回原值不写入。
- “仅显示已修改”并排显示默认值和当前值。恢复原生主题时保留 Prism 配色。
- 可读取上游 Dock 导出的主题偏好。鼠标悬停或键盘聚焦时，浅色暂停提示会等你操作。
- 补齐九种语言的更新卡片、自动压缩阈值和账户操作文案。

[版本说明与适配范围](docs/releases/v0.0.34.md#integration-status)

<a id="v0033"></a>

## v0.0.33 更新

- 对话底部光晕的画布脱离页面后会自动恢复。切换会话时恰好丢失 WebGL 上下文，光晕也能恢复。
- 推理等级滑块的颜色分界在各档都对齐滑钮中心，水晶边缘的高光跟随指针移动。
- 搜索受上级开关限制的设置时，可直接定位到对应开关，查看需要先开启哪一项。
- 创意工坊视频回退到封面时，图库仍选中原作品。

[版本说明与适配范围](docs/releases/v0.0.33.md#integration-status)

<a id="v0028"></a>

## v0.0.32 更新

- 在 Prism 设置中按 `/` 搜索，方向键切换结果，回车定位到控件。中文选词时保留当前页面。
- 优化输入光标、边缘光效和推理等级水晶，保留原生输入与模型菜单。
- 首页统计跟随当前工作区，切换目录时及时更新。

[版本说明与适配范围](docs/releases/v0.0.32.md#integration-status)

<a id="v0027"></a>

## v0.0.27 更新

- 在工作区选择伙伴阵容，关闭后 8 秒内可撤销。星光酒馆加载失败时仍能逐个选择角色。
- 一键切换视觉点缀，预览光晕强度和气泡材质。成组切换字体和 CSS 时保留编辑中的草稿。
- 调整状态栏时至少保留一项可见指标。

[版本说明与适配范围](docs/releases/v0.0.27.md#integration-status)

<a id="v0026"></a>

## v0.0.26 更新

- 在工作区直接查看羁绊等级和发现进度，按 Enter 打开图鉴。星光酒馆在失焦时继续，遮挡达到 80% 时暂停。
- 服务设置分别显示翻译、联想和提示增强的账户。切换服务时可以先保存草稿，拉取模型后可在本地筛选。

[版本说明与适配范围](docs/releases/v0.0.26.md#integration-status)

<a id="v0025"></a>

## v0.0.25 更新

- 翻译专用模型按服务保存。多行提示词可用 Ctrl/Cmd+S 单独保存。清除翻译缓存后，其他已连接的窗口会刷新译文。
- 一键诊断区分模型已列出、未列出、空目录和权限问题。用「发送测试」验证实际译文。
- 切换更新渠道立即检查新渠道，旧请求迟到也不会覆盖结果。增强设置保留另一个窗口未提交的修改。

[版本说明与适配范围](docs/releases/v0.0.25.md#integration-status)

<a id="v0024"></a>

## v0.0.24 更新

- **推理档位**。选中档位后，标签立即更新。滑块吸附到目标位置的过程中，刻度着色、填充透明度和星光速度逐帧跟随滑块。
- **自定义 CSS**。在 `custom.css` 中分别设置界面、对话和代码字体。编辑器保存后，较早发出的读取请求即使晚到，也不会覆盖新样式。
- **项目分区**。移动项目时可直接新建分区，也可调整分区顺序。搜索时临时展开匹配项，清空搜索后恢复原来的折叠状态。
- **Chat 工具**。适配 Harness 0.3.0-rc.1 和 rc.2，按当前作用域读取工具列表。列表暂时不可用时，Chat 会暂停工具调用，等列表恢复后再核对权限。
- **提示词增强**。可手填模型 ID，也可按需获取所选服务的模型目录。固定的服务不可用时，增强器会停止请求，避免把草稿发往其他服务。连接测试只用固定消息，不带草稿或对话历史。

[版本说明与适配范围](docs/releases/v0.0.24.md#integration-status)

<a id="v0023"></a>

## v0.0.23 更新

- 按模型记住推理档位。Low、High、Max 等档位在滑轨、模型菜单和输入框旁同步着色。拖动时实时预览，松手后只提交一次。
- 换档时星光连续变速。鼠标移出窗口后继续播放，测得窗口被遮挡 80% 时暂停。
- 原生侧栏支持选择终端 Shell、标签编号和标签切换动效。输入联想按配置隔离模型列表，复制配置时不复制密钥。

[本版详情与验证](docs/releases/v0.0.23.md#integration-status)

<a id="v0020"></a>

## v0.0.20 更新

- 适配 Harness 0.3.0-rc.1 和 rc.2，修复「检查更新」参数报错，隐藏右下角的 Inspector 悬浮入口。
- 推理等级 Low、High、Max 在滑轨、选中模型和输入框旁同步变色。快捷键收放侧栏时，正文和输入框同步移动。
- 用量浮窗支持长按排序和齿轮快捷设置。壁纸图库可分开筛选创意工坊媒体和场景。
- 建议提示保护输入、选区、IME 和已有草稿，禁用后拒绝迟到响应。
- 侧栏动效在支持的固定列宽下补充正文／输入框位移，原生网格与资源面板保留所有权。

[源码、验证与安装包](docs/releases/v0.0.20.md#integration-status)。保留现有布局、美术和动态策略；全上游逐段迁移仍在推进，`completeParity:false`。

<a id="v0019"></a>

## v0.0.19 更新

**v0.0.19：光标、菜单与流式动效适配。** 通过固定上游夹具的 173 文件／2,103 项测试，以及相同 18 个 JavaScript 文件的 88 项安装态功能检查。[验证与安装包信息](docs/releases/v0.0.19.md#integration-status)。

- **微交互跟随目标控件。** 委托事件定位最近的图标／控件，按压弹簧排除原生模型、权限、发送／停止和会话控件，并在图标动画写入前读取按钮几何。
- **焦点与主题切换保留单一所有者。** 补全判断跟随当前输入框可见的建议或关联浮层，停止与发送分别识别。原生主题渐显补齐有时限的清理和取消结算，偏好继续由 Harness 管理。
- **光标几何跟随原生选区。** 针对引用标签、换行、滚动／边框偏移和设备像素对齐继续补齐适配。IME 组合或选区不可用时恢复原生光标，过期回调和已关闭的覆盖层释放效果。
- **流式效果跟随实时正文。** 墨迹路径识别原生回复结构，先记录既有文字，再高亮追加范围；关闭／分离时清理待处理批次、高亮和限时回退。完成点缀定位原生输入框与差异标题。
- **动画图标补齐右侧栏线。** DOM／React 共用描述和动效状态加入 `panel-right`，安全处理别名与缺省属性；实际原生右面板按钮已接入右侧栏线，并继续打开原生资源入口。
- **右键菜单保护原生操作。** 选区引用、复制、键盘导航、草稿保留与失效清理补齐；编辑器、链接、模型菜单和资源面板保留原生操作。命令只在原生目录可用时出现。

输入、会话、模型、权限、布局和 UI／终端资源继续由 Harness 管理，保留浅灰侧栏、白色聊天区及伙伴美术。精确侧栏 FLIP 仍为部分完成，保留 `completeParity:false`，全量源码审计尚未完成。[v0.0.19 源码、证据与集成状态](docs/releases/v0.0.19.md)

<a id="v0013"></a>

<a id="v0018"></a>

## v0.0.18 更新

- **阅读操作留在当前对话。** Alt+ArrowUp/Down 让出原生编辑器、控件和对话框；中键阅读尊重嵌套阅读区，对话变化时及时取消。
- **雪景跟随真实编辑。** 等长替换和 IME 提交触发输入效果；无变化通知及提交后的重复事件不再重复触发。保留原版季节绘制器与同画布恢复。
- **自定义字体更可靠。** 字体名称统一校验，本地列表过滤并去重；代码字体输入为空时沿用原生默认。保留既有预设、连字及独立的 UI／终端偏好。
- **节能与减少动态效果协同。** 迟到的电池回执不干扰新探测，清理尊重当前设置，主题过渡遵循实际减少动态效果策略；鼠标移出、失焦和闲置仍继续环境动效。
- **Bond 保留待保存进度。** 保存失败后保留可重试的 XP，已打开的伙伴视图刷新可见进度，再判断等级／发现反馈。
- **性能控制同步清理。** 媒体提示与动画控制器遵循同一启停周期，保留原生后续编辑并拒绝过期回调。
- **气泡与图标保持作用范围。** 用户气泡仅作用于用户消息，复用的权限图标清理旧装饰；权限语义与确认继续由原生宿主管理。

输入、会话、模型、权限、布局和 UI／终端资源继续由 Harness 管理。精确侧栏 FLIP 仍为部分完成，保留 `completeParity:false`。[v0.0.18 更新与验证状态](docs/releases/v0.0.18.md)

<a id="v0017"></a>

## v0.0.17 更新

- 图库图片离开可见范围后释放来源，滚回时重新加载；四个并发位同时约束加载与异步解码。
- 输入栏不可用时雪景清理临时效果，恢复后继续复用同一画布；鼠标移出、失焦和闲置继续运行。
- 设置搜索复用索引、跟踪条件控件并清理焦点高亮；遥测分段实际进入试管着色器，翻译切换设置时保留旧译文直到新结果到达。
- 本地 HTML 预览增加服务端隔离，损坏壁纸配置保留原文件；补齐语言别名和语义颜色。继续保留自定义布局和 Harness 原生资源。[v0.0.17 更新说明](docs/releases/v0.0.17.md)

<a id="v0016"></a>

## v0.0.16 更新

- 鼠标移出窗口、失焦或闲置时，飘雪及环境动效继续运行。Windows 测得窗口被覆盖达到 80% 或最小化时暂停，恢复可见后继续。
- 补齐壁纸导演与旧配方的原生衔接：静态视差、性能模式颗粒、实时场景忙碌降帧、曝光优先级及旧作品重置。
- 共用 DOM 观察器补齐尺寸缓存、分离节点回收和观察记录的排空、丢弃与重放。[v0.0.16 更新说明](docs/releases/v0.0.16.md)

<a id="v0015"></a>

## v0.0.15 更新

- 旧版壁纸双槽保留独立作品、预设与取景，支持局部编辑、同步重置和重载；Workshop 视频按 Steam 作品身份恢复，也可复用匹配录像。
- 实时场景首帧为黑色时可恢复色板，换景清理旧采样；内置氛围与季节雪景共用原生活动和尺寸观测。
- 原生新会话切换完成宠物潜入、弹出两阶段，继续复用角色和画布。[v0.0.15 更新说明](docs/releases/v0.0.15.md)

## v0.0.13 更新

- 壁纸图库支持本地 Workshop 视频和场景封面、逐作品取景、对比预览与光学预设。Mica、WebGL 景深、视频恢复和浅色暂停接入原生设置。
- 宠物在新会话切换时保留原有角色和画布。季节雪景支持按积雪量喷散，闲置后可由键盘或指针唤醒。
- 遥测保留原生会话的已结算用量和子任务覆盖状态。浏览器、侧栏和终端继续使用 Harness 原生入口。

[v0.0.13 更新说明](docs/releases/v0.0.13.md) · [设置与兼容范围](docs/adaptation.zh.md) · [验证记录](docs/verification.md)

<a id="v0012"></a>


## v0.0.12 更新

**继续把 Obsidian Prism 1.0.9-beta.10 的可移植功能接入 Harness 原生界面。** 新版加入上游光学控制、两种伙伴和更顺滑的原生主题切换；浏览器、标签与侧栏继续由 Harness 原生组件管理。

- **光学壁纸控制。** 内置与本地背景加入可移植的舞台、色彩氛围、焦点、适应性染色、胶片颗粒和可读性控制，并保存到原生设置。
- **Codex 与 Bond 伙伴。** 新增按需加载的伙伴面板、冬日装饰和切换跃动，沿用现有伙伴舞台与原生导航。
- **控件跟随实时状态。** 对话右键菜单只展示当前会话实际注册的指令；可选终端标题读取原生公开元数据；土耳其语主界面使用精确匹配词典。
- **更顺滑的原生外观。** 明暗主题按钮采用圆形过渡，并遵守减少动态效果和性能设置；浏览器与侧栏仍使用 Harness 自己的组件。
- **适配稳定性。** 补充 Chat 策略取消、键盘焦点、会话切换和壁纸生命周期回归检查。
- **快速定位设置。** 可按本地化名称或设置键跨页搜索、只看已修改项目，并单独恢复某项默认值。
- **周期表详情与统计。** 2D/3D 原生选择器都加载上游九语言详情；仅在同一会话存在真实原生采样时显示上下文、缓存和速度，缺失容量保持未知。

发行包包含 15 个独立加载的可选模块。[v0.0.12 更新说明](docs/releases/v0.0.12.md) · [上版 v0.0.11](docs/releases/v0.0.11.md) · [设置与兼容范围](docs/adaptation.zh.md) · [验证记录](docs/verification.md)

<a id="v0011"></a>

## v0.0.11 更新

**继续适配 Obsidian Prism 1.0.9-beta.10。** 本版将已审计的光效、Home Studio、原生侧栏与 Chat 集成正式装入发行包。

- **光效与滚动。** 补齐中键自动滚动、低频空闲光晕、几何/反射修正和翻译暖缓存回填，保留原生输入与内容归属。
- **Home Studio 与 Chat 策略。** Pure/Spark 独立保存指令、确切工具/MCP 授权和初始文件权限；重启保留用户后来修改的原生权限。
- **原生侧栏工具。** 逐项隐藏/恢复引导入口，纵向导航已打开的标签；切换后保留原生自动聚焦，键盘操作正确处理标签关闭与 Escape。
- **日志大小只读统计。** 按需读取当前会话文件大小，缓存最长 30 秒，支持手动刷新；等待或失败时保留上次成功数据与采样时间。
- **运行时拆分与验证。** 十四个延迟模块独立加载，真实原生 MCP/PTC、终端输入、窄窗布局和存储响应恢复均有验收记录。

通过原生升级卡即可原地更新，保留 profile 设置；可选空闲自动安装仍默认关闭。

<p align="center">
  <img src="https://raw.githubusercontent.com/daniei-chen/dsh-obsidian-prism/v0.0.11/docs/images/prism-context-bottle.png" width="284" alt="实际上下文漂流瓶，图中为明确提供容量的半满测试样本">
</p>

[v0.0.11 更新说明](docs/releases/v0.0.11.md) · [设置与兼容范围](docs/adaptation.zh.md) · [视觉核对](docs/design-qa.md) · [验证记录](docs/verification.md)

[实现复核](docs/upstream-audit.zh.md)与[原生 Chat 策略](docs/chat-policies.zh.md)
说明本版行为。[原生边界](docs/host-capabilities.md)仍明确记录动态标签标题、全屏侧栏
集成、全局 hook 隔离、缺少归属的工具别名、内置图片供应商和退出归档的限制；日志
统计不包含附件和旧文件代次。

图中明确提供了测试容量，用于展示水位；实际读数以原生采样为准。
已验证的 Harness 接口未提供 Antigravity 配额/进程数据和退出归档钩子，
这些差异已记录，不作为有效设置展示。

<a id="install"></a>

## 安装与持续升级

1. 下载 [dsh-obsidian-prism-0.0.36.tgz](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.36/dsh-obsidian-prism-0.0.36.tgz)。
2. 在 **Harness → 插件 → 添加插件** 中选择文件或粘贴下载地址，然后启用 **Prism 主题**。
3. 进入 **设置 → Prism 主题** 调整外观与伙伴。插件详情和主题设置顶部的升级卡会自动检查 GitHub，发现后续正式版后点击 **安装更新**，通过原生管理器原地升级。

**直接安装 `.tgz`，不要手动解压后选择目录。** 如果出现 `ENOENT`、缺少 `lib/index.js` 或 `locale`，请在 **添加插件** 中用上面的发行包链接覆盖安装，然后**完全退出并重新打开 Harness**，保留原有会话和设置。[缺文件恢复步骤](docs/installation.zh.md#missing-package-files)已在 v0.0.9 的隔离环境中验证。

自动安装默认关闭，可在 Prism 设置中开启，等待所有会话空闲时安装，
并选择 Stable 或 Beta 渠道。刷新或重启要求由 Harness 提示。

**从 v0.0.1 或 v0.0.2 升级？** 如果旧版按钮失败，在 **添加插件** 中粘贴已发布安装包的下载地址覆盖安装一次即可，保留现有主题和 profile 配置。自 v0.0.4 起已显式声明升级卡所需的 Remote 服务；已发布的旧版客户端无法事后获得该声明。是否需要刷新或重启，由 Harness 提示。

集成目标为 **Harness 0.3.0-rc.2**，声明兼容范围为 `>=0.2.2-rc.5 <0.3.0 || 0.3.0-rc.1 || 0.3.0-rc.2`。配置仍由 Harness 的 profile 管理，需要刷新或重启时会提示。[安装详情](docs/installation.zh.md) · [SHA-256 校验文件](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.36/SHA256SUMS.txt)

## 开发插件

本仓库只维护独立插件的源码、资源和测试。宿主应用由已安装的 Harness 提供。

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm pack
```

需要 Node.js 24+ 与 pnpm 11.7.0。[开发与测试](docs/development.zh.md) · [验证记录](docs/verification.md)

<a id="credits"></a>

## 上游、致谢与许可

**Obsidian Prism · Copyright © 2026 RMvdesi** 提供原始主题设计、光学效果、像素美术与伙伴舞台。感谢 [@RMvdesi](https://github.com/RMvdesi) 和[上游社区贡献者](https://github.com/RMvdesi/obsidian-prism/blob/main/docs/CONTRIBUTORS.md)。本仓库维护原生 Harness 适配、状态保持、界面布局、统计呈现与升级渠道，作为独立衍生版本按 **GPL-3.0-only** 分发，并公开对应源码。

以下完整保留上游 README 与声明中列出的仓库致谢。表内说明的是它们在上游的贡献与参考关系；本适配版实际提供的功能以上文介绍为准。

| 致谢仓库 | 上游贡献与参考关系 |
| --- | --- |
| [0DNANCY / agy-claude-style](https://github.com/0DNANCY/agy-claude-style) | 基础配色、弹簧动效、WebGL 地平线与字符波纹、像素伙伴底座及初始打包方案。MIT。 |
| [ATtacK030130 / antigrative-dashboard](https://github.com/ATtacK030130/antigrative-dashboard) | 上游吞吐、缓存、配额及进程归属遥测。MIT；上游采用 v0.9.1。 |
| [LLYSH-HANNARI / antigravity-Codex-Claude-effort-slider](https://github.com/LLYSH-HANNARI/antigravity-Codex-Claude-effort-slider) | 推理等级滑块与智能共存逻辑。MIT；月上寒 / LLYSH-HANNARI。 |
| [yiheng8023 / antigravity-chinese](https://github.com/yiheng8023/antigravity-chinese) | 中文词库与运行时界面本地化思路。MIT；上游参考 v3.3.63。 |
| [Nwflower / dsh-claude-style](https://github.com/Nwflower/dsh-claude-style) | 极简排版、输入框结构与暖白配色参考。 |
| [Microqian2th / dsh-codex-effort-slider](https://github.com/Microqian2th/dsh-codex-effort-slider) | 分档刻度、迟滞吸附与阻尼运动曲线参考。 |
| [mobius / dsh-performance-slider](https://github.com/mobius/dsh-performance-slider) | 性能档位交互与实时视觉反馈参考。 |
| [claudenoshujin / claude-web](https://github.com/claudenoshujin/claude-web) · lulu | 宠物堆叠与微生态互动设计参考。 |
| [wp3171216237 / dsh-TUI](https://github.com/wp3171216237/dsh-TUI) · chimney | Deepy 蓝鲸轮廓、配色和喷水动画概念参考。MIT。 |

上游还将 [RMvdesi / prism-periodic-console](https://github.com/RMvdesi/prism-periodic-console) 标为周期表模型选择器的设计研究来源。当前源码保留的是 **obsidian-prism** 中的 GPL 键盘，并接入 Harness 原生目录；独立研究仓库的源码许可仍以其自身声明为准。上下文漂流瓶直接改自上游 `vial-core.js` 的求解器、光学 Shader 和刻度渲染，来源版本与修改记录见 [NOTICE](NOTICE)。

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 提供宿主与原生插件接口，保留的接口材料沿用其 [MIT 声明](LICENSE.harness)。Google Antigravity 季节算法在[来源记录](docs/seasonal-source.md)中单独标明。本适配版不是 RMvdesi、DeepSeek AI 或 Google 的官方发行版。

[GPL-3.0-only](LICENSE) · [修改与来源声明](NOTICE) · [原始上游声明](NOTICE.upstream) · [第三方署名](THIRD_PARTY_NOTICES.md) · [保留的 Harness MIT 声明](LICENSE.harness)
