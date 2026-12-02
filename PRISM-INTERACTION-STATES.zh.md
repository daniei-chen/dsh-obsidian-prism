# Prism 交互状态实测：focus / hover / disabled

测量对象：隔离实例 `127.0.0.1:52380`，Prism 主题激活（`data-ag-cs-palette=obsidian`）。

hover 必须用**真实指针**测：合成 `mouseover` 事件不会让 `:hover` 匹配，那样测出来的「无变化」是方法错误。这里通过 CDP `Input.dispatchMouseEvent` 移动真实鼠标，再用 `matches(':hover')` 确认命中，才读计算样式。

## focus：有可见反馈

对按钮调用 `focus()` 前后读样式：

```
before: outline: 3px none;  boxShadow: none
after:  outline: 2px solid rgba(0,0,0,0);
        boxShadow: color(srgb 0.145 0.388 0.922 / 0.72) 0 0 0 2px,
                   color(srgb 0.145 0.388 0.922 / 0.18) 0 0 0 4px
```

**蓝色的双层 `box-shadow` 环**。outline 本身是透明的——这和上一轮可访问性的结论一致：宿主用 `box-shadow` 表达焦点，把 outline 设为全透明。焦点**看得见**，只是不通过 outline。

## disabled：有可见反馈

把发送按钮置为 `disabled`：

| | opacity | background | color |
|---|---|---|---|
| before | 1 | `rgb(37, 99, 235)` | white |
| after | **0.4** | `rgb(37, 99, 235)` | white |

**降到 0.4 透明度**，`changed: true`。

## hover：四个控件里两个有反馈

移动真实鼠标到控件中心，确认 `:hover` 命中断后比较样式：

| 控件 | 尺寸 | hover 命中 | 变化的属性 |
|---|---|---|---|
| 新建会话（标题栏） | 220×24 | ✅ | **无** |
| 收起侧边栏 | 28×28 | ✅ | `bg` |
| 新建会话（侧边栏条目） | 256×38 | ✅ | `bg` |
| 插件 | 258×32 | ✅ | **无** |

两个有背景变化，两个没有任何变化。**都 `hoverActive: true`**，所以不是鼠标没移上去。

## 归因

这三项测的都是**宿主控件**，不是 Prism 的：选择器里没有任何 Prism class 祖先。Prism 活跃在这个页面上（11 个装饰节点、2 个 canvas），但它不拥有这些按钮。

因此结论是**关于宿主的**：

- focus 有反馈（`box-shadow` 环），disabled 有反馈（opacity 0.4）
- hover 反馈不一致：两处有，两处没有

**Prism 没有破坏这三项中的任何一项**，但也没有替它们提供统一的行为——它本来就不该提供。

## 判定

`PRISM-PLAN.md` 的 Visuals 一项**仍不勾选**。原缺口是「focus/hover/disabled 状态未测」，现在测了；剩下的缺口是：

- 排版与配色没有和上游做同尺寸对照（上游是 Antigravity 布局，见 `PRISM-VISUAL-PARITY.zh.md` 的说明）
- 动效没有做相位对齐的时间轴对比
- hover 不一致的两处属于宿主，需要宿主侧决定要不要统一

## 复放

- `node visuals.mjs` 测 focus / disabled / hover（含真实鼠标）
- `node hover.mjs` 单独测 hover 并落盘 `hover.json`
- 两者都要求页面在前台，否则 `Input.dispatchMouseEvent` 的坐标命中会偏
