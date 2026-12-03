# DSH Prism 当前状态

## 当前发行版

当前可安装版本为 `dsh-obsidian-prism` `0.0.1-rc.6`，目标宿主为 `@deepseek-ai/dsh` `>=0.2.2-rc.5 <0.3.0`。[GitHub Releases](https://github.com/daniei-chen/dsh-obsidian-prism/releases) 提供 Harness 插件 tarball。

在 Harness 的设置页打开 Prism 发行卡即可检查更新。发行卡会核对公开 Release、精确的 `.tgz` 文件名、下载地址、SHA-256 摘要和大小，再交给 Harness 原生插件管理器安装。安装后的刷新或重启行为由宿主决定。

从 GitHub 手动安装时使用 `dsh-obsidian-prism-0.0.1-rc.6.tgz`。通过本地文件或 GitHub tarball 安装后，后续版本仍可从 Prism 发行卡直接升级。

## 适配内容

Prism 使用 Harness 原生设置、主题 token、slots、会话状态和插件管理器，保留宿主的侧栏、导航、会话、输入区和权限控件。上游 `ripple-core`、`home-ripple-host`、`conv-aura`、`prism-rim-canvas` 与 companion stage 已接入现有宿主生命周期。

输入区边缘光效、首页波纹、会话光晕、桌宠、模型徽标、推理档位材质、Home Studio 和可选本地服务均随 Prism 设置管理。隐藏页面、窗口失焦、减少动效、导航移除和插件销毁路径会释放对应画布、观察器、请求和定时器。

## 宿主边界

官方 `@deepseek-ai/dsh@0.2.2-rc.5` 没有声明 `conversation.input.context` slot，因此上下文入口在该宿主上继续由 Harness 自带控件负责。其他 Prism 适配依赖随附宿主提供的原生扩展点。

上游桌宠和光学运行时保留 GPL-3.0-only 许可及来源声明。适配代码和组合衍生版本遵循仓库中的许可证、NOTICE 与第三方声明。

## 本地验证

```powershell
pnpm run typecheck
node plugin/build.mjs
pnpm run doc-sync
pnpm run hygiene
node scripts/verify-prism-parity.mjs
pnpm run test:prism:unit
```

当前 Prism 单元测试基线为 `1109 passed / 5 failed`。5 个失败来自 `engines-conditional.client.spec.ts` 的 3 条和 `engines-observation.client.spec.ts` 的 2 条既有断言。

## 维护入口

源码位于 `packages/client/ui-prism`，外部 Harness 插件位于 `plugin`。发布前运行 `node plugin/build.mjs`，在 `plugin` 目录执行 `npm pack --ignore-scripts`，将生成的 tarball 作为 GitHub Release asset 上传，并保留文件名 `dsh-obsidian-prism-<version>.tgz`。
