# Prism 可访问性实测

测量对象：隔离实例 `127.0.0.1:52380`，Prism 主题已激活（`data-ag-cs-style=1`、`data-ag-cs-palette=obsidian`、`data-ag-cs-theme=light`，页面上 11 个 Prism 元素）。

## 结论先说

**Prism 本身没有引入对比度问题**，因为它在已激活状态下**不渲染任何文本节点**（`prismTextNodes: 0`）。Prism 工作在这一层：字符场、光晕、材质、动效钩子、以及改写宿主元素的外观。文本仍然是宿主的文本。

测出的两处问题都归**宿主**，不归 Prism。

## 一、焦点可见性

遍历了 77 个可聚焦元素，逐个 `focus()` 并读计算样式：

- 大量元素的 outline 是 `solid 2px rgba(0, 0, 0, 0)` —— **有 outline 但完全透明**
- 一部分是 `none`（例如输入框）

这是宿主统一的焦点呈现方式：它用 `box-shadow` 或其它视觉变化来表达焦点，把 `outline-color` 设成全透明。**这不是 Prism 的改动**——这些元素都没有 Prism 的 class 祖先。

要对宿主下判断需要它自己的可访问性标准，而本仓库不拥有那套样式。所以这一项记为：**Prism 未改变焦点表现，宿主行为未评估**。

## 二、文本对比度

对 132 处可见文本按 WCAG 公式计算对比度（前景色与有效背景做 alpha 合成后比较；有效背景沿祖先链逐层合成，避免把半透明表层当成不透明）：

- 失败 6 处，**全部是宿主元素**（`prism: false`）
- 其中 5 处是 `span.Sixlwa_turnErrorTitle`「本轮运行失败」，对比度 **4.49**，要求 **4.5** —— 差 0.01
- 另 1 处是 effort 菜单里的「High」，**3.41**

`4.49` 与 `4.5` 的差别是四舍五入级别的，但按规则仍算不通过。它反映的是宿主错误提示文字的颜色，不是 Prism 的调色板。

## 三、Prism 侧的确认

为确认 Prism 真的不参与文本渲染，单独查了一遍带 Prism class 祖先的文本节点：

```
prismTextNodes: 0
```

Prism 的元素是装饰层（画布、覆盖层、材质壳），不含自有文本。因此：

- **对比度**：Prism 不产生文本，也就不产生对比度风险
- **焦点**：Prism 不改写宿主的 outline 规则
- **键盘顺序**：Prism 不插入可聚焦元素（可聚焦集合里没有 Prism 节点）

## 四、200% 缩放

用 CDP 把设备度量减半、`deviceScaleFactor` 设为 2，模拟用户看到 200% 缩放时的视口（CSS 像素不变，可用区域减半）。

| | 视口 | scrollWidth | clientWidth | 横向溢出 | 超出视口控件 |
|---|---|---|---|---|---|
| 100% | 1384×765 | 1384 | 1384 | **0** | 4 |
| 200% | 700×430 | 700 | 700 | **0** | 4 |

**200% 缩放没有引入横向溢出**（`zoomCausedOverflow: false`）。两次都是同样那 4 个控件超出视口（「新标签页」「分栏」「全屏/退出全屏」「收起右侧边栏」）——它们在 100% 时就已超出，属于宿主顶栏的既有布局，不是缩放导致的。

## 五、无障碍树

从 CDP 取完整无障碍树（不是读 HTML 属性，而是读计算后的语义）：

- 节点 **490** 个，其中 **226** 个标记 `ignored`
- **未命名交互元素：0** —— 53 个 `button`、5 个 `treeitem`、2 个 `textbox`、2 个 `tab` 全部有可访问名称
- 语义角色分布合理：`navigation` 3、`banner` 1、`status` 5、`paragraph` 4

这条回答了一个具体问题：**屏幕上那些只有图标没有可见文字的按钮，读屏用户能不能辨认。** 答案是能，它们都有 `aria-label`。

仍未验证的：屏幕阅读器的实际朗读顺序、`aria-live` 区域在流式输出期间是否按预期播报。

## 六、这一项的判定

**Prism 无 a11y 回归**——这是能下的结论，而且现在覆盖四项：焦点、对比度、200% 缩放、无障碍树。

测过的四项里，Prism 侧全部干净：

| 项 | 结果 |
|---|---|
| 对比度 | Prism 不渲染文本（`prismTextNodes: 0`），不引入风险 |
| 焦点 | Prism 不改写 outline 规则，也不插入可聚焦元素 |
| 200% 缩放 | 无横向溢出（`zoomCausedOverflow: false`） |
| 无障碍树 | 未命名交互元素 0 个 |

归宿主的两处问题仍然挂着：多数焦点元素的 `outline-color` 全透明，以及 6 处文本对比度略低于 4.5（五处 4.49、一处 3.41）。

还剩两项没做：屏幕阅读器的实际朗读顺序，以及流式输出期间 `aria-live` 是否按预期播报。

因此 `PRISM-PLAN.md` 的 Accessibility 一项**仍不勾选**——但现在的理由只剩「朗读顺序与 aria-live 播报未验证」，不再包含任何「完全没测」的空白。

## 复放

- `node eval.mjs`（`PRISM_EVAL_TIMEOUT=60000`）：焦点与对比度。探针在 `.verify/probe.js`，逐元素 `focus()` 后读 `outline-width`/`outline-style`/`outline-color` 的 alpha，并对每处可见文本按 WCAG 相对亮度公式计算对比度。
- `node a11y-zoom.mjs`：200% 缩放与无障碍树。用 `Emulation.setDeviceMetricsOverride` 减半视口并设 `deviceScaleFactor: 2`，再取 `Accessibility.getFullAXTree`；结果落盘 `a11y-zoom.json`。
