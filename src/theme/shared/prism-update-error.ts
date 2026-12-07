/** Actionable update failures, shared by native installation and every update entry. */
export class PrismUpdateError extends Error {
  constructor(readonly code: string, readonly stage: 'check' | 'install' | 'enable', message: string, readonly logPath?: string) {
    super(message)
    this.name = 'PrismUpdateError'
  }
}

/** Read the native manager's diagnostic without throwing away its failure stage or log location. */
export function nativeUpdateFailure(result: {
  stage?: string
  error?: { code?: string; diagnostic?: string }
  packageResult?: { output?: string; kind?: string; logPath?: string; incompatible?: unknown[]; unmet?: string }
}): PrismUpdateError {
  const pkg = result.packageResult
  const diagnostic = result.error?.diagnostic ?? ''
  const output = `${diagnostic}\n${pkg?.output ?? ''}`
  const code = /ERR_PNPM_UNEXPECTED_VIRTUAL_STORE|ERR_PNPM_UNEXPECTED_STORE/.test(output) ? 'profile-moved'
    : /ENOENT[\s\S]*(?:[\\/]lib(?:[\\/](?:index|client(?:\.[\w-]+)?)\.js)?|[\\/]locale(?:[\\/][\w-]+\.json)?)(?:['"\s]|$)/i.test(output) ? 'package-files-missing'
    : pkg?.incompatible?.length ? 'incompatible-version'
      : pkg?.unmet ?? (pkg?.kind && pkg.kind !== 'unknown' ? pkg.kind : result.error?.code) ?? 'unknown'
  const failure = code === 'unexpected-package' || code === 'not-bundle' ? 'verification' : code
  const stage = result.stage === 'check' ? 'check' : result.stage === 'enable' ? 'enable' : 'install'
  return new PrismUpdateError(failure, stage, diagnostic || output.trim() || code, pkg?.logPath)
}

/** Localized recovery guidance; raw command output stays in the native manager's own log. */
export function describePrismUpdateError(error: unknown, locale: string, stage: 'check' | 'install') {
  const zh = locale.startsWith('zh')
  const code = error instanceof PrismUpdateError ? error.code : 'unknown'
  const phase = error instanceof PrismUpdateError ? error.stage : stage
  const reasons: Record<string, [string, string]> = {
    'profile-moved': ['DSH 数据目录已迁移，依赖仍指向旧路径。请先修复该 profile 的依赖路径，再安装更新；无需卸载主题或删除设置。', 'The DSH data directory moved, but its dependencies still reference the old path. Repair this profile’s dependency paths, then retry. Keep the theme and settings installed.'],
    'package-files-missing': ['安装目录缺少插件入口或语言文件。请在“插件 → 添加插件”粘贴官方 Release 的 .tgz 下载链接覆盖安装，然后完全退出并重新打开 Harness。保留原 profile、会话和设置；不要选择不完整的解压目录。', 'The installed directory is missing an entry or locale file. In Plugins → Add Plugin, reinstall from the official Release .tgz URL, then fully quit and reopen Harness. Keep the profile, chats and settings; do not select an incomplete extracted directory.'],
    network: ['无法连接更新服务器。检查网络或代理后重试。', 'The update server could not be reached. Check the network or proxy and retry.'],
    timeout: ['下载超时。检查网络后重试，设置会保留。', 'The download timed out. Check the connection and retry; settings are retained.'],
    'disk-full': ['磁盘空间不足。释放空间后重试。', 'There is not enough disk space. Free space and retry.'],
    permission: ['当前 profile 没有写入权限。检查数据目录权限后重试。', 'This profile cannot be written. Check the data directory permissions and retry.'],
    'incompatible-version': ['此版本不兼容当前 Harness。请先升级 Harness，再检查主题更新。', 'This release is incompatible with the current Harness version. Update Harness, then check again.'],
    integrity: ['下载包校验失败，安装已停止。请重新检查更新。', 'Package verification failed and installation stopped. Check for updates again.'],
    'build-blocked': ['Harness 拒绝了依赖构建脚本。请在原生插件管理器查看待批准项。', 'Harness blocked a dependency build script. Review the pending items in the native plugin manager.'],
    'release-changed': ['可用版本已变化。请重新检查更新。', 'The available release changed. Check for updates again.'],
    'verification': ['Harness 尚未确认目标版本安装成功。请在插件页核实安装结果后重试。', 'Harness has not confirmed installation of the requested version. Check the installed version on the Plugins page before retrying.'],
    'cancelled': ['安装已取消。可以重新检查并安装更新。', 'Installation was cancelled. Check and install again when ready.'],
    'rate-limit': ['GitHub 检查频率已达上限。请稍后重试；发行记录仍可打开。', 'GitHub’s request limit was reached. Retry later; the release notes remain available.'],
  }
  const reason = reasons[code]?.[zh ? 0 : 1] ?? (zh
    ? '操作未完成。请查看下方诊断或原生插件管理器日志，再重试。'
    : 'The operation did not complete. Review the diagnostic or native plugin-manager log before retrying.')
  const raw = error instanceof Error ? error.message : ''
  // Keep diagnostics useful without copying download credentials or long terminal output into the card.
  const diagnostic = raw.replace(/https?:\/\/\S+/gi, '[URL]').replace(/(?:bearer|token|password|authorization)[\s:=]+[^\s,;]+/gi, '[redacted]').slice(0, 600)
  return {
    title: zh ? `${phase === 'check' ? '检查更新' : phase === 'enable' ? '启用新版' : '安装更新'}失败` : `${phase === 'check' ? 'Update check' : phase === 'enable' ? 'Activation' : 'Installation'} failed`,
    reason, code, diagnostic,
    logPath: error instanceof PrismUpdateError ? error.logPath : undefined,
  }
}
