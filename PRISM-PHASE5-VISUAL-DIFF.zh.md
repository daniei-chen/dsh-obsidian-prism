# Phase 5 并排目视：能指出的差异

上游 `chat-mode.webp` 与 Harness 深色（Prism 开）并排：

![并排](.verify/side-by-side.png)

左为上游，右为 Harness。以下按「看得见 / 看不见」列举，不打分、不换算比值。

## 一、上游有整片氛围光，Harness 没有

这是并排之下**最明显的一条**，而它在所有像素统计里都被稀释掉了。

上游画面中央偏下有一大片**蓝色径向光晕**，从输入卡向上散开，覆盖了大半个内容区。它让整屏有「深度」和「方向感」——光从中间来。

Harness 那一屏几乎是均匀的近黑（`rgb(11,11,14)`）。内容区没有光，只有元素自身的边框和文字。

**统计为什么没测到**：光晕是低对比度的宽渐变，亮度差可能只有 10–15 级，在整幅 p05/p95 里几乎不动，但在**目视**上它决定了「有没有氛围」。

## 二、上游窗口浮起，Harness 满幅平铺

上游是应用窗口的渲染图：圆角、外投影、四周留白，窗口明确「浮」在背景上。

Harness 是真实的满幅网页，没有窗口概念。

**这条不是缺陷**——两者形态本来就不同。但它意味着**整幅统计里有一部分差异来自这个形态差**，不是材质差。

## 三、布局不同（已明确不追求一致）

- 上游：侧栏 + 中央大标题 + 悬浮输入卡
- Harness：侧栏 + 会话列 + 底部固定输入框

用户已经明确：**忠实的是视觉语言与交互品质，不是把 Antigravity 布局搬进 Harness**。所以这一条不计入差距。

## 四、Harness 侧 Prism 的细节确实在

右侧能看到 Prism 实际做的东西：

- 输入框的细边框与内侧描边
- 状态行（`5142.9 tok/s`、`10B tok`、`0.0%`）的分段与分隔
- 右下角的鲸鱼吉祥物
- 会话列的细导引线

这些在上游图里也有对应物（输入卡的边框、芯片、模型选择器）。**参数层面的一致度在 `PRISM-VISUAL-PARITY.zh.md` 里已按特征核过**。

## 五、结论：一条最明显的差异

五条里，**只有第一条是并排之下最明显的**：

**Prism 在 Harness 上没有可见的内容区氛围光层。**

上游的蓝色径向光晕属于 Prism 的光学语言（`aura` / `ambient` 一类）。本仓的 schema 里有 `auraStyle`、`aura` 配置项，`data-ag-cs-ambient=1` 也是开启状态，但**在会话视图下没有可见效果**——并排图右半能看到的是均匀暗场。

**这是可判定的**：不是「像不像」的模糊判断，是「配置说开着，画面上没有」。

## 第一次追查：当时以为只是默认值

顺着「配置说开着、画面上没有」去查，链条是完整的：

**CSS 里有实现**：`.ag-cs-conv-aura-host` 是 `position: absolute; bottom: 0; height: 32%`，注释写着 `Feature #16: ASCII Matrix Ripple & 32% Conversation Horizon Aura`。

**控制器存在且默认启用**：`conv-aura-controller.ts` 592 行，`enabled: true`，`attach()` 在 `engines.ts:217` 调用。

**但宿主一个都没挂上**：

```
auraHosts: []
rippleNodes: 0
phases: ["active:1104x765", "plain:733x36"]
```

`[data-phase="active"]` **是存在的**（1104×765），所以不是找不到容器。

**原因在 `isAllowed()`**：

```ts
if (!this.config.enabled || this.config.convRipple === 'off' || this.config.ambientMul <= 0) return false
```

而运行时属性是：

```
convRipple: "off"      ← 这里
homeRipple: "on"
ambient:    "1"
aura:       "balanced"
auraStyle:  "prism"
motion:     "ultra"
```

**`convRipple` 的默认值就是 `'off'`**（`schema.ts:339/399/411` 三处预设都是 `off`）。所以 `isAllowed()` 返回 false → `unmount()` → 会话视图没有光晕。

**这不是「配置开着却没效果」**——配置就是关的，行为与配置一致。我上一条判断下早了。但「默认值不同」这个修正也没对，见后文。

## 当时的临时结论（后被推翻）

上游 `chat-mode.webp` 里那片蓝色氛围光，很可能就是「对话页字符波纹 / Conversation Horizon Aura」的效果，而上游默认开着、本仓默认关着。

**当时的推测**：这是一条默认值差异。功能在，代码在，配置项在。

**不能据此说 Prism 不忠实**——用户改一下设置就有。但**并排看确实不同**，因为比的是各自默认状态。

## 仍然成立的部分

- **氛围光的有无是并排之下最明显的差异** ✓（这条没变）
- **它来自一个默认关闭的选项**（这条是新查明的）
- **像素统计测不到它**（低对比度宽渐变，整幅 p05/p95 几乎不动）

**可行动的问题只剩一个**：默认值该不该跟上游一致。这需要知道上游的默认值，而仓库里只有 i18n 字符串（`setConvRippleTitle`、`optConvRippleOff`），没有默认值声明。

## 上游默认值也是 `off`

查上游 `settings-panel.js`：

```js
const mkSp = (allowed, d, aliases) =>
  (aliases ? { allowed, default: d ?? allowed[0], aliases } : { allowed, default: d ?? allowed[0] });

convRipple: mkSp(['off', 'subtle', 'medium', 'full'], 'off', { on: 'medium', true: 'medium', false: 'off' }),
```

`mkSp` 的第二个参数就是默认值，这里写的是 **`'off'`**。

**本仓的默认值 `off` 与上游完全一致。**

所以「默认值差异」这个说法也不成立——两边默认都关。

## 那并排图里那片蓝光是什么

只能是**上游那张图是演示态**：营销渲染会把效果开满（`convRipple: 'medium'` 或 `'full'`），就像产品官网的截图总是漂亮的那一版。

**它不代表上游的默认观感。**

## 这一条我判错了两次

第一次：说它「配置开着却没效果」，判定为 bug。
第二次：说它是「默认值差异」。
**两次都不对。** 事实是：两边默认都关，差异来自截图被开满。

这是本会话第五条被推翻的判断（前四条：缺口全是环境问题、P1-10 Casting Stage 消失、上游只有营销图、Prism range 只有 46.5%）。

五条里的共同毛病：**看到一个现象就急着定性，没有先去核对对方那一侧的事实**。

## 至此 Phase 5 的实质结论

**没有任何一条可判定的视觉差距被确认。**

- 像素统计：三条路线都产不出同口径数据
- 并排目视：唯一明显差异（氛围光）追查后是截图态差异，不是实现或默认值差异
- 特征参数：`PRISM-VISUAL-PARITY.zh.md` 里已按 14 项逐条对照上游原值

**Phase 5 的问题不是「差多少」，是「用什么标准判定对等」还没有定义。**

## 下一步

（已追查完毕，结论见下节。）

不再往这个方向走。上游默认也是 `off`，没有要改的东西。

## 复放

```
python .verify/sidebyside.py     # 生成 side-by-side.png
python .verify/upstream-window.py
```
