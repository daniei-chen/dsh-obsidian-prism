# 会话页 32% 底边光晕：为什么它一直没出现

## 用户指出的事实

截图里输入框下方有一层紫色氛围光，Harness 里同一位置是纯白。上一轮我在 `PRISM-PHASE5-VISUAL-DIFF.zh.md` 里写「没有任何一条可判定的视觉差距被确认」——**这个判断是错的**，用户一眼就看到了它。

## 上游到底是什么

用 Antigravity 自己的调试端口（`127.0.0.1:56175`，它跑在 Electron 里，页面是 `https://127.0.0.1:56180/c/...`）直接读活的 DOM：

```html
<div class="ag-cs-conv-aura-host"
     data-aura-phase="idle"
     data-aura-sleep="1"
     style="inset: auto 0px 0px !important; height: 32% !important;">
  <canvas class="ag-cs-conv-glow"></canvas>
</div>
```

- 位置：`[257, 662, 1021, 278]`，视口 1278×940 ——**底部 32%，覆盖输入框和它下方**
- canvas backing 是 `0×0`（休眠态，把最后一帧快照成 `background-image` 贴在宿主上）

上游 `workbench/app.js:1869` 决定它何时休眠：

```js
data-dormant="${isHome || state.scene === 'settings' || isM3Lab}"
```

**只按「是否首页 / 设置页 / M3 实验室」判定。** 与 `convRipple` 毫无关系——活的 Antigravity 页面上根本没有 `data-ag-cs-conv-ripple` 属性，光晕照样在。

## 本仓错在哪

`conv-aura-controller.ts` 把两件无关的事绑在了一起：

```ts
if (!this.config.enabled || this.config.convRipple === 'off' || this.config.ambientMul <= 0) return false
```

而 `convRipple` 的默认值就是 `'off'`，强度乘数表里 `off: 0`。于是：

1. `isAllowed()` 直接返回 false → 宿主完全不挂载
2. 就算绕过，`computeConvAuraOptics` 收到的乘数也是 0 → 画出来还是空

实测确认：修复前 `auraHosts: []`。

## 修复

两处，都在 `conv-aura-controller.ts`：

- `isAllowed()` 去掉 `convRipple === 'off'` 条件，保留 `enabled` 与 `ambientMul > 0`
- `frameParams()` 不再把 `config.convRipple` 传给 `computeConvAuraOptics`，改传中性值 `'medium'`（乘数 1.0）；强度由 `ambientMul` 与 `darkAura` 决定

`convRipple` 保留在配置里——它在上游控制的是**字符矩阵波纹**（另一个 canvas），不是这层光晕。

## 修复后实测

```
auraHosts: 1
box: [280, 520, 1104, 245]
canvas: [0, 0]                      ← 休眠态，与上游一致
hostBgImage: "url(data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAigAAAB7..."
hostBgSize: "100% 100%"
```

`auraPhase: idle`，快照已生成并作为背景图铺在宿主上。1440×810 截图（`.verify/after-aura.png`）里，输入框下方出现淡紫蓝色地平线光，之前那里是纯白。

## 单测

`pnpm run test:prism:unit` → **5 failed / 1109 passed**，与改动前完全一致（那 5 个是 pre-existing，见 `CONTINUATION.md`）。无回归。

## 这次暴露的方法问题

上一轮我用了三条统计路线（整幅、自有像素、裁窗口）去判 Phase 5，全部失败后写下「没有确认的视觉差距」。**但用户打开应用一眼就看到了。**

统计测的是我设计好的那些量，光晕不在其中：它是一层低对比度、大面积的渐变，整幅 p05/p95 几乎不动，也不改变 Prism 自有像素的划分。

**教训不是「统计没用」，是「统计只能回答我问的问题」。** 判定视觉对等时，先并排看，再决定测什么。
