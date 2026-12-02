# P1-17 复核：四个「门禁特例」的实际性质

审计 P1-17 记录「4 个仓库门禁为 Prism 开特例」。逐个核对源码后，实际是**一个真特例、一个设计、一个不存在、一个误判**。

## 一、许可证：真特例，且必要

`scripts/verify-dsh-package-licenses.ts:12` 有一行：

```ts
'@deepseek-ai/dsh-client-ui-prism': 'GPL-3.0-only',
```

仓库其余 **227 个包全部是 MIT**，只有 Prism 是 GPL-3.0-only。核对上游 `obsidian-prism/LICENSE`，首行确为 `GNU GENERAL PUBLIC LICENSE`——**GPL 来自上游，不是本仓选择的**。

这不是「门禁被放宽」，而是「门禁必须能表达一个真实存在的不同许可证」。把它删掉，Prism 包会立刻被判违规；把它改成 MIT，就是谎报许可证。

真正需要写清楚的是**边界**：Prism 包 `private: true`、不进 npm 发布物，所以 GPL 代码没有被分发到 MIT 的发布流里。

## 二、no-publish：设计，不是特例

`scripts/check-workspace-constraints.ts:56` 有 `noPublishPrismDirectory = 'packages/client/ui-prism'`，检查该包必须 `private: true` 且不得有 `publishConfig`。

这不是「给 Prism 开后门」，而是**给 Prism 加了一道别的包没有的额外约束**——它必须保持私有。方向与「放宽」相反。

## 三、README 门禁：不存在

`verify-package-readme-limitations.ts` 里搜不到任何 Prism 相关条目。审计这一条对不上源码。

## 四、发布脚本：不是特例，是新增覆盖

`scripts/release/packed-prism-web.ts` 是**专门为 Prism 写的浏览器验证**（启动打包后的 CLI、打开原生设置、发一轮 mock 对话）。它是**增加的检查**，不是豁免。

## 结论

| 审计原述 | 实际 |
|---|---|
| 4 个门禁开特例 | 1 个许可证条目（必要且来自上游） |
| — | 1 个额外私有化约束（收紧而非放宽） |
| — | 1 个搜不到（记录有误） |
| — | 1 个是新增验证（不是豁免） |

**P1-17 无可执行的修复动作。** 唯一值得补的是许可证边界的文字说明，本条已承担这个作用。

**未验证**：没有律师意见，GPL 与 MIT 混仓的分发合规性需要法务判断，不在本仓能给定的范围。
