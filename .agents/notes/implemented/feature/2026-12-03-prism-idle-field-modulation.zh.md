# Agent Note: Prism 空闲字符场恢复上游空间调制

Status: implemented

[English](2026-12-03-prism-idle-field-modulation.md) | 中文

## 问题

在官方 DeepSeek Harness 0.2.2-rc.5 上运行 Prism 插件时，首页工作区背景被均匀的字符铺满，观感是「字符墙」而不是上游的稀疏星云。同时窗口失焦会让整个宿主的动画停住。

## 根因

**字符场**：上游 `ripple-core.js` 的空闲不透明度是三个因子的乘积——`idleAlpha × colClouds[column][row] × breath`。`colClouds` 来自 `cloudClear()` 的三层分形噪声阈值化（返回 0.22–1），`breath` 是以每格噪声相位为初相的正弦呼吸（0.76–1）。本仓只保留了常数 `idleAlpha`，两个空间调制因子整体缺失，于是每个网格单元以相同不透明度显形。另外本仓把星云亮度 `nebBoost` 加进了 alpha，而上游星云只作用于颜色。

**失焦冻结**：`prism-core.css` 把 `[data-ag-cs-win-blur="1"]` 与 `*` 组合，一并关闭 `backdrop-filter`、把 `animation-duration` 和 `transition-duration` 压到 `0.001ms`。上游 `style.css:634` 的做法是：仅在 `perf-mode=performance|eco` 下，对逐一列举的元素设置 `animation-play-state: paused`，且从不改动毛玻璃与过渡时长。

## 决策

1. 移植上游的 `valueNoise` / `fractalNoise` / `cloudClear` / 呼吸相位，而不是用更便宜的近似替代。字符场的形状由噪声阈值决定，换近似会直接改变观感，就不再是同一效果。
2. 云遮罩按列缓存、呼吸相位按网格缓存。每次绘制重算每格噪声是 20 万级哈希调用，缓存后每帧只剩正弦与查表。
3. 星云从 alpha 移出，只保留在色彩通道。
4. `win-blur` 退出 CSS 降级规则，但运行时仍发布该属性——Prism 自己的画布需要它来暂停绘制。失效的是它对宿主 CSS 的副作用，不是这个属性本身。
5. 步进旋转改为 `linear`，与上游一致（上游 `steps(` 出现 0 次）。

## 证据

- 修复前后截图：字符场由均匀墙变为稀疏云团，地平线渐变透出。
- 与上游 `assets/screenshots/hero-light.webp` 目视比较，密度与光晕方向一致。
- `scripts/verify-prism-parity.mjs` 9 条断言；已做反向验证：注入违规写法后立即 2 项失败并 `exit 1`，恢复后 9/9 通过。
- `tsc -b packages/client/ui-prism` 通过。
- 全部在隔离 profile（独立 `DSH_HOME`、端口 52380、官方 npm 包）中完成，未触碰日常实例。

## 未覆盖

真实对话链路（需要 API key）、性能指标、Linux 平台、与上游的像素差分析均未验证，详见 `PRISM-VERIFICATION.zh.md`。

## 备选方案

保留常量不透明度、只调 `idleAlpha` 被否决：那只能改变整体亮度，做不出逐格差异，而逐格差异就是这个效果本身。预生成一张静态云图也被否决，因为呼吸相位逐帧推进。在读了上游实现之后，继续把 `win-blur` 留在 CSS 降级里同样被否决——上游是在特定 perf mode 下对一份固定元素清单暂停动画，而关掉宿主的全部滤镜影响面大得多。

## 影响

字符场现在每格是一次正弦加一次查表，而不是重算分形噪声，因此空间调制到手时没有带来绘制预算回退。失焦不再冻结宿主，Prism 自己的画布成为唯一停止绘制的部分——该属性保留这个职责，只是不再产生 CSS 副作用。
