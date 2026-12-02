# Prism 在 Harness 上的性能测量

本文记录**实测**数据，方法是运行时钩住绘制调用并计数，不是估算，也不是从代码推断。

测量日期：2026-12-03
宿主：`@deepseek-ai/dsh@0.2.2-rc.5`，隔离 profile，空会话首页，light 主题
页面尺寸：1384×805，DPR 受 `Math.min(1.5, devicePixelRatio)` 约束
工具：CDP `Runtime.evaluate`，脚本见 `.verify/probe.js` 与 `.verify/eval.mjs`

## 一、空闲预算：达标

在无任何输入的静止首页上连续采样 3 秒，同时钩住 `CanvasRenderingContext2D.prototype.fillText`、`drawImage` 与 `window.requestAnimationFrame`：

| 指标 | 实测 |
| --- | --- |
| `fillText` 调用 | **0** |
| `drawImage` 调用 | **0** |
| `requestAnimationFrame` 调用 | **0** |
| 字符场 canvas backing | `0x0` |
| 光晕 canvas backing | `0x0` |
| 承载视觉的静态图 | `background-image` 内联 base64 PNG，字符串长度 1,564,976 |

结论：静止时 Prism 确实**完全不绘制**。实现方式是 `home-ripple-controller.ts` 的 `rest()`——先把当前帧烘焙成 data URI 挂到 host 的 `background-image`，再 `reclaimBacking()` 把 canvas 尺寸归零。1.5 MB 的 base64 常驻字符串是这条路径的代价，换来的是每帧零绘制与 canvas 位图释放。

## 二、唤醒预算：帧率达标，但绘制次数极高

对 hero 连续派发 pointermove 后采样，1 秒预热 + 1 秒统计：

| 指标 | 实测 |
| --- | --- |
| 预热阶段 rAF | 43 / 秒 |
| 唤醒后 rAF | **57 / 秒** |
| 唤醒后 `fillText` | **467,631 / 秒** |
| 唤醒后 `drawImage` | 0 |
| 字符场 backing | 恢复为 `1104x805` |
| 静态背景图 | 已移除（`background-image: none`） |

唤醒链路是正确的：backing 从 `0x0` 恢复、烘焙图让位给实时 canvas、帧率回到 57 fps。

代价在绘制次数：按 `cellWidth 7` / `cellHeight 15` 与 1104×805 计算，格子总数约 `158 × 54 = 8,532`；467,631 ÷ 57 ≈ **每帧 8,205 次 `fillText`**，即约 96% 的格子都在逐个绘制。代码里确有一处低透明度剔除（`ripple-engine.ts:594`，`alpha <= 0.015 → continue`），说明这些格子并非透明，只是**透明度低到肉眼几乎不可见却仍然调用 `fillText`**。

## 三、与上游的渲染架构偏差

上游 `ripple-core.js` 全文只有 **2 处 `fillText`**，且都出现在初始化阶段：

1. 把 `GLYPHS` 数组预渲染成一张字形图集（atlas texture），`atlasContext.fillText(GLYPHS[i], …)`；
2. 2D 回退路径同样只写一次图集，再 `getImageData` 上传。

也就是说，上游每帧绘制字符场时**不调用 `fillText`**——它用 WebGL 采样图集批量画四边形。移植版走的是 2D canvas 逐格 `fillText`，每帧 8,205 次，每次都要走字体光栅化路径。

这不是「快」与「慢」的措辞问题，而是两条不同的渲染架构：

| | 上游 | 当前移植 |
| --- | --- | --- |
| 字形来源 | 预渲染图集 | 每帧 `fillText` |
| 每帧绘制调用 | 约 1 次批量 | 约 8,205 次 |
| 字符场后端 | WebGL2 | Canvas2D |
| 光晕后端 | WebGL2 | WebGL2（一致） |

## 四、判定与风险

- **空闲零帧**：已达成，有实测数字。
- **交互帧率**：空会话、1104×805 下 57 fps，接近 60 Hz 上限但未掉帧。**达标**。
- **大屏风险**：格子数随面积线性增长。在 2560×1440 下格子数约为当前的 4.2 倍，`fillText` 将达每帧约 3.4 万次，存在明显掉帧风险。这是「架构偏差」的直接后果，不是参数微调能掩盖的。
- **未验证项**：10k 消息滚动下的 55 fps P95、30 分钟内存斜率、Linux 平台——都需要真实会话与更长的观测窗口。

## 五、可选的优化方向（未实施）

1. **字形图集 + `drawImage`**：把每个字形预渲染到一张图集，每帧用 `drawImage` 取子矩形。仍是 8,205 次调用，但绕开字体光栅化，通常有数倍收益，且不改变视觉。
2. **WebGL 批量**：对齐上游架构，彻底消除逐格调用。工作量最大，但这是唯一能在大屏上保持 Budget 的路径。
3. **提高剔除阈值**：把 `0.015` 提到接近肉眼阈值，可减少调用次数，但会改变字符场观感，需要先有可靠的视觉基准才能判断是否偏离上游。

本次未实施任何一项：当前帧率达标，而在缺少大屏与真实会话数据前改动渲染路径，只会引入无法验证的回归风险。

## 六、复现

```powershell
# 空闲预算：写入 .verify/probe.js 后
node .verify/eval.mjs

# 像素密度对比（需先 Page.captureScreenshot 生成 shot-clean.png）
node .verify/cdp.mjs Page.captureScreenshot shot-params.json shot-clean.png
& '<bundled python>' .verify/density.py
```
