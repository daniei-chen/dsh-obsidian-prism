# 插件开发

[English](development.md) · 简体中文

## 环境要求

使用 Node.js 24+ 与 pnpm 11.7.0。实际集成验收针对已安装的 Harness `0.2.2-rc.5`，无需克隆 Harness 源码或替换其 CLI。

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm pack
```

`check` 检查核心配置、schema、发行与布局的类型，运行插件测试，构建两个入口及七个延迟模块，并检查包注册与文档链接。浏览器适配器由 esbuild 编译，再通过下方的宿主安装验收验证。生成的 `lib/` 和 `.tgz` 文件不进入 Git。

## 源码目录

| 路径 | 用途 |
| --- | --- |
| `src/` | 原生 Host/Client 入口、配置桥接与布局适配。 |
| `src/theme/` | 插件视觉模块、本地服务和保留的已授权主题资源。 |
| `assets/`、`locale/` | 透明小鲸标识与原生插件介绍。 |
| `tests/` | 插件单元测试与宿主安装后的浏览器验收。 |
| `scripts/` | 构建、隔离测试启动器与包校验。 |
| `docs/` | 安装、开发、验证和截图。 |

文件系统测试使用 `PRISM_TEST_TMP`，该目录必须位于 Git 仓库和操作系统保护目录之外。默认使用仓库旁的 `.dsh-prism-test-temp`，CI 则使用独立的 runner 临时目录。单元测试使用确定性本地服务，不发出真实模型请求。

## 验证安装包

将生成的 tarball 安装到隔离的 Harness `web` profile，再启动该现有应用。原生验收需要中文界面和预先准备的演示对话，覆盖控件、统计、光效、宠物叠放及六次会话切换，同时检查插件标识与顶部升级面板。

```sh
pnpm exec playwright install chromium
```

把 `PRISM_PROBE_URL` 设为该测试环境带认证信息的回环地址，可通过 `PRISM_PROBE_OUTPUT` 指定截图目录，然后运行 `pnpm run test:native`。不要指向日常使用的桌面 profile；测试也会明确拒绝桌面服务端口。

季节效果验收将浏览器日期固定在官方原始假期内，动画时钟和宿主时钟保持正常。
同时检查窗口失焦后宠物画布仍有像素，并只在隔离环境拦截模型目录响应，
验证浏览第二供应商时显示强度且不提交选择。
[雪效来源](seasonal-source.md)记录原始算法、提取位置和校验值。

`pnpm run test:native:browser` 检查右侧起始页、本地真实网页、两种链接打开方式、
标题栏颜色及 390px 布局。它只接受隔离的 5189/5193 端口。需要在测试 profile 中
启用宿主自带的 `ui-sidebar-browser`；Web 默认关闭它，Desktop 提供原生浏览器。
测试自行启动本地网页，不发送真实模型请求。

## 发版

保持 `package.json`、`src/theme/shared/prism-release.ts` 和语言描述中的版本一致。构建和验证通过后，生成 `dsh-obsidian-prism-<version>.tgz` 并在 GitHub Release 附上 SHA-256 校验文件。包名、资源文件名与下载地址格式共同构成持续升级渠道。已发布的发行版和标签保持不变，后续源码维护先进入 `main`，随下一版本发布。
