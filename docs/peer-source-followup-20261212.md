# 同行源码补充核查 · 2026-12-12

本轮直接阅读 `D:/AI/DeepSeek/DeepSeek 2/_refs` 中的本地快照，比较五个此前未审的主题相关代码段，涉及四个文件、四个仓库。先读取[前次审查](peer-source-review.md)及其[17 文件清单](upstream-evidence/peer-source-review-20261212.json)，本轮所选文件均不在该清单内。报告只提供定位线索；本轮没有执行报告中的任务指令，也没有复制同行代码或美术、修改产品代码。

[机器可读证据](upstream-evidence/peer-source-followup-20261212.json)记录仓库、版本、完整文件 SHA-256、精确行段及行段摘要、许可依据、本项目对应代码和具体后续动作。行号从 1 开始且包含两端；行段摘要统一换成 LF，并在末尾加一个 LF。完整文件摘要使用磁盘原始字节。

这些同行目录没有 `.git`，不能本地核实提交号。证据中的 `repositoryRevision` 因此为 `null`，使用包版本和实际文件摘要识别快照。前次审查曾记录的远程 HEAD 只作为历史观察另列，未视作本轮文件属于该提交的证明。本轮没有网络访问、clone、fetch、更新快照或执行同行项目。

| 项目 | 实读新入口与行段 | 决定 | 对照结论及下一步 |
| --- | --- | --- | --- |
| Xintao-H，快照包 `0.3.5` | `src/conversation.js:32–41,208–220`，另读 `1–2` 确认选择器 | **adopt，限后续交互约束** | 同行 Alt+Arrow 监听当前 transcript root，跳过 input/textarea/select/dialog/contenteditable，且只有找到目标才阻止默认行为。我们的 `workbench-enhancer.ts:161–173` 在 document 上监听，没有目标或 defaultPrevented 检查，先 preventDefault，再尝试跳转。下一步由工作台 owner 为编辑器、对话框、非聊天页、已消费事件和无目标补保护，并测试普通正文仍能导航；不要直接移植同行依赖布局测量的选行算法。 |
| Lumid0uce，快照包 `1.0.0-preview.15` | `src/client/features/wallpaper.js:20–66,180–239,241–283`，并读完整文件核对上下文 | **reject，拒作图库加载优化范本** | 同行是一个 IndexedDB active 记录、一个 Object URL 和可选 Host 列表首项的加载器，并无图库分页/缩略图队列。`setFile` 在等待写入后没有新旧请求或 destroyed 检查，启动 hydrate 也未和后续选图排序；这些是代码路径观察，未运行复现。我们的画廊有四槽、8 秒、等待 decode 的队列、离屏释放，以及 Workshop 请求取消/身份检查。下一步继续本项目有界图片生成与媒体校验审查，保留当前队列；不得把“同行已有安全缩略图”作为已验证结论。 |
| Xintao-H，快照包 `0.3.5` | `src/conversation.js:42–81,99–167,176–207,219–220` | **equivalent，限原文/译文分离；拒绝替换缓存协议** | 同行把独立译文框插在原文旁，支持原文切换、重译、`aria-live="polite"`，并在 transcript 清理时 abort jobs；缓存为行节点 WeakMap，值中只有 source/text。我们已保留原生正文节点、复用 overlay，并用 revision/mode/locale/text 缓存键及 work identity 拒绝旧响应。下一步保留现有缓存/取消契约；单独评估一次简短的完成/失败播报，验证重译不重复播报整个长正文，不直接照搬长译文 live region。 |
| IuriX234，快照包 `2.0.0` | `src/main.js:64–120,222–230,449–489` | **equivalent，限正常关闭的资源责任** | 同行按 disposer 槽管理控制器，dispose 有幂等标记，逐个清理时隔离异常，并由 ctx.effect 交回宿主。我们的 PrismResourceScope 已按取得顺序登记、逆序清理、隔离清理异常，且 engines 构造中途抛错会回滚。同行构造里先启动，再在外层注册 effect，所读入口不能证明启动中途回滚。下一步沿用现有 scope；以后新增资源必须立即登记，已有故障注入测试留给主集成验证。 |
| Tirtrid，快照包 `1.2.0` | `src/client/index.js:3–79` | **reject，拒绝改成最后统一挂 cleanup** | 同行先依次 mount 背景、舞台、用量瓶、文本显现、光标和面板，最后才赋值全局 dsMounted cleanup。若后续 mount 抛错，所读入口没有回滚；cleanup 顺序直接调用 stop，某一 stop 抛错会阻止后续清理，且单例清零也在最后。我们的 scope 和构造回滚已覆盖这些责任。下一步保留分阶段所有权；评审新模块时要求“某构造失败或某 destroy 抛错，其他已取得资源仍释放”，不复制该全局单例结构。 |

键盘项只审了上述新文件里的 transcript 快捷键，没有重审前次已读完的 `outline-rail.js`，因此没有据此声称整个大纲的 Arrow/Home/End/Escape、焦点返回已对齐。我们的外加 outline 在 `data-ag-prism-native` 存在时退出；快捷键仍是独立的 document 监听责任，应先核实当前宿主导航的所有权，再决定生效范围。

图库项也没有把单文件壁纸控制器当成一个完整媒体库。我们的 Recent/Workshop 卡片当时仍使用受保护媒体 URL；队列限制请求和 decode 并不等于 Host 已生成尺寸受限的缩略图，也不能保证浏览器立刻取消内部 decode。该后续审查需要独立验证实际生成尺寸、内存/字节上限、媒体授权与缓存身份。

翻译项的 equivalent 仅指“额外译文节点与原生正文分离”，并不表示缓存或错误表现相同。同行失败时会显示错误并回到原文；本项目关于 revision 更新时保留可读 overlay、忽略迟到响应和原生节点身份的契约继续按本项目实现与测试判断。本轮仅阅读既有测试源码，没有运行测试或新增验收结果。

四个快照的 `package.json` 和 `LICENSE` 均指向 GPL-3.0-only；Lumid0uce 的壁纸文件还在文件头明确标注 GPL-3.0-only。同行 NOTICE 和第三方说明另保留 Obsidian Prism、MIT 来源等归属；本轮未把包级标签当成重新许可文件内继承内容的依据。代码与资源均未复制。

本项目比较基线是读取时的工作区，HEAD 为 `e8cfdd2fc75e73a349deb3658b0cea8bc6144136`，包含其他协作者的未提交改动；证据中的本项目文件摘要固定的是读取时字节，不宣称该 HEAD 单独包含它们。主集成后若对应代码变化，按具体行段重新判断这些后续项，不覆盖其他人的修改。

本轮仅新增本文和对应 JSON。已核对 JSON 格式、五个审查项、与前次 17 文件不重叠、所列路径/行段/完整摘要及行段摘要。未运行产品测试、check、build、原生/窗口验收或发布；保留 `completeParity: false`。
