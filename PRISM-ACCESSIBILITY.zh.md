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

## 四、这一项的判定

**Prism 无 a11y 回归**——这是能下的结论。

**「整体可访问性达标」不能下**：宿主的焦点可见性与两处对比度问题仍需要宿主侧决定，而 200% 缩放、屏幕阅读器语义、键盘完整走查都还没做。

因此 `PRISM-PLAN.md` 的 Accessibility 一项保持未勾选，但理由从「完全没测」变成「测了，Prism 侧干净，宿主侧未评估」。

## 复放

探针在 `.verify/probe.js`，经 `node eval.mjs` 执行（需要 `PRISM_EVAL_TIMEOUT` 放宽到 40 秒以上）。它逐元素 `focus()` 后读 `outline-width`/`outline-style`/`outline-color` 的 alpha，并对每处可见文本按 WCAG 相对亮度公式计算对比度。
