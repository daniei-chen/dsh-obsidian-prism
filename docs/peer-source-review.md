# 同行源码核查与吸收记录

2026-12-12。两份用户调研报告用于定位线索；结论再以实际源码、Harness 契约和本项目测试核实。报告中的任务书不直接成为实现要求。固定上游仍为 Obsidian Prism beta.10 `6a8919dd41ee5db907692d79cbf7094f18787456`。

本轮独立查看了以下九个移植项目中的 17 个文件。范围限于表内功能及证据文件列出的代码段，没有声称读完九个仓库，也没有安装运行同行插件。[逐文件摘要、许可证和 SHA-256](upstream-evidence/peer-source-review-20261212.json)区分本地源码快照、观察到的远程提交和已比对的远程文件；远程 HEAD 相同本身不证明整个本地快照相同。

| 仓库与实读入口 | 源码观察 | 本项目处理 |
| --- | --- | --- |
| [Neflibata02](https://github.com/Neflibata02/dsh-Obsidian-Prism)：`facet-theme/session-manager.js`、Host 注册、heatmap | 会话删除先取得原生持久化写租约；活动会话先归档，串行队列在后续启动处理。热力图读取原生投影。 | 保留为会话管理设计依据。当前存储统计继续只读，不引入自动删除或自行扫描并删除用户 JSONL。后续需核实目标 Harness 的原生删除契约和明确交互。 |
| [Lumid0uce](https://github.com/Lumid0uce/dsh-obsidian-prism)：tokens.css、liquid-vial、overview-card | 菜单、卡片、链接、tooltip、dimmed text 等语义色覆盖较完整；简版用量瓶还包含文本估算。 | 在现有 overrideTokens 中新增九个语义别名。保留浅灰侧栏、白色标题与 Deepy 形象，用量继续来自原生投影。 |
| [IuriX234](https://github.com/IuriX234/dsh-obsidian-prism)：telemetry-vial | 原生 contextBreakdown 三段比例与 hoveredSlice 实际进入上游物理液体瓶。 | 补齐本项目已有 telemetry 到 shader 的数据链；鼠标和键盘焦点都能选择分段。缺失数据不伪造成估算分段。 |
| [Xintao-H](https://github.com/Xintao-H/Obsidian-Prism4DSH)：frame-clock、outline-rail | 通过累计 deadline 保持分数帧率；大纲只在展开时监听正文，支持搜索、键盘、局部 Escape 和短暂移出宽限。 | 我们的共享帧时钟已有累计 deadline，继续使用。原生大纲的可访问性作为后续逐项比较项，避免叠加第二套导航。 |
| [sshanersshaner](https://github.com/sshanersshaner/dsh-obsidian-prism)：surface-layout、preferences | 只读测量输入卡片坐标，观察尺寸和圆角过渡，清理可重复调用。 | 作为几何与资源寿命设计参照，保留原生 slot 和共享 observer 对布局的所有权。 |
| [xzjhhh](https://github.com/xzjhhh/dsh-obsidian-prism)：view-guard、context-vial | 显式识别可见的非聊天页、插件面板和终端，避免环境画布覆盖；用量兼容层包含旧数据回退。 | 保留并验证我们的 browser hole 和 active-view 机制，不加入旧式轮询或假设的上下文容量。 |
| [Tirtrid](https://github.com/Tirtrid/dsh-obsidian-claudiho)：reveal | 用 CSS Highlights 显现新增文本，不替换原生文本节点；每桶 range 数量有上限，stop 清理 observer 和 rAF。 | 现有 InkStream 已采用保留文本节点的方案。继续检查其有界工作与清理，不同时运行另一套 reveal。 |
| [twhiteriver5-dotcom](https://github.com/twhiteriver5-dotcom/dsh-prism-style)：boot-intro | 无依赖光学开屏，支持 reduced motion 和每会话一次；同时会设置 palette/theme 属性。 | 不默认添加启动遮罩。若后续提供可选开屏，必须保留 Harness 主题所有权及快速输入能力。 |
| [yhPrime](https://github.com/yhPrime/dsh-obsidian-prism)：Host 入口、client 数据桥 | 读原生 contextPressure/contextTimeline、costMeter，切换会话后拒绝旧响应；还每四秒轮询并使用宽松数值回退。 | 沿用原生投影订阅和有界刷新。采用新的成本来源前核实单位、数据缺失与预算含义。所读 client 文件与 GitHub 内容 blob 相同。 |

这些吸收基于接口和行为的比较，本轮没有复制同行源码或美术资源。既有上游 GPL/MIT 通知继续保留。包级 MIT 标签不能覆盖文件内继承的 GPL 来源。

## 报告缺口的独立核实

| 报告条目 | 核实与处理 |
| --- | --- |
| 深读 P0-1 私有路径 | 确认真实的 ui-prism-*.json、.credentials.yaml 与迁移后的 DSH_HOME 需要保护。已集中路径来源，拦截临时/恢复副本、快照和配置目录；普通工作区 YAML 保持可预览。媒体读取沿用专门的签名、文件描述符及大小校验。 |
| P0-2 HTML 隔离 | 原 iframe 已有不含 same-origin 的 sandbox，报告的“完全未隔离”说法过度。已补服务端 CSP，直接打开 HTML/SVG/XHTML 也保持 opaque origin。保留有限 HMAC 资源凭据，不向 HTML 提供主 token。 |
| P0-3 配置损坏 | 确认不能将不可读、超限或非法 JSON 当作可覆盖的默认配置。已拒绝后续保存，保留原字节并显示恢复提示；写前再次校验磁盘文件。未宣称跨进程锁。 |
| P0-4 构建路径 | 确认虚拟 CSS 模块标识包含构建机绝对路径。已改为仓库相对标识并增加全部 JS 产物检查。UTF-8 输出减少字典转义，具体大小以候选包记录为准。 |
| P0-5 / P1-9 启动与加载 | 已增加分阶段资源归属、构造失败回滚和独立清理；同步/缓存的 optional factory 失败可重试。其余 deferred stage 按钮失败展示仍待单独核查。 |
| P1-1 effort 重建 | 当前源码公共出口已有 hideNativeEffort(panel)；不按报告重复修补。 |
| P1-2 上下文比例 | 确认 adapter 丢失已有比例；已补齐，同行源码也验证了所需状态。 |
| P1-3 / P1-4 翻译 | 确认两层缓存 identity 与刷新行为不一致。客户端加入 Host revision，取消旧请求、保留旧 overlay 到新响应，拒绝失效回执；显式清缓存仍按用户要求执行。 |
| P1-5 视频 | 确认 performance/motion 门控需要同时覆盖实际 video。已统一门控，禁止重复 pending play；NotAllowedError 只在可信输入后重试。 |
| P3-1 / P3-5 主题 | 补齐高频语义 token；替换同源 override 时不先广播一次移除。Host palette 的有限覆盖和浅灰侧栏是现有产品策略，保留。 |
| API token / 前台刷新 | 无初始 token 的显式 401 可刷新并补建 meta；前台同区读取合并，具名保存事件仍取代旧读。 |

## 后续范围

完整报告尚未关闭。本轮已经修正设置搜索重复扫描、图库 decode／离屏生命周期、雪景输入栏分离清理和语言别名，具名安装结果见 [v0.0.17 证据](upstream-evidence/native-v0.0.17.json)。共享 i18n chunk、实际生成有界尺寸缩略图、烘焙缓存保留上限、其余独立 observer、季节窗口与帧率策略仍需逐段核实。IPv6/TUN/代理传输扩展已按用户要求排除本版主题范围，不作为本轮待办。缩略图不是简单给原图 URL 加参数；必须保留媒体校验并实际生成有界尺寸的图像。WebGL context lost 后不能通过空泛的 delete 调用证明资源已释放。

保留 completeParity:false。这里的源码比较不等于同行运行验收，也不替代本项目最终构建的安装态记录。已发布 v0.0.16 的标签、归档及校验和不变；当前内容属于下一版源码工作。
