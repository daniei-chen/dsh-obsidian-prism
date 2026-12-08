import { useEffect, useRef, useState } from 'react'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import {
  isNativeStorageResult,
  NATIVE_STORAGE_LIMITS,
  NATIVE_STORAGE_WARNING_BYTES,
  type NativeStorageResult,
} from '../../shared/native-storage.ts'
import { callPrismApi } from '../runtime/prism-api.ts'
import css from './NativeStorageSettings.module.css'

interface StorageCopy {
  title: string; scope: string; ownership: string; refresh: string; loading: string
  unavailable: string; failed: string; partial: string; limited: string; overflow: string
  empty: string; knownBytes: string; maxBytes: string; knownCount: string; unknownCount: string
  unknown: string; sampled: string; cached: string; retained: string; thresholds: string; warning: string; cadence: string
}

const COPY: Record<PrismLocaleCode, StorageCopy> = {
  'zh-CN': {
    title: '会话日志大小', scope: '仅统计当前 profile 各会话当前物化文件的字节大小；不含附件、旧代文件或整个 profile 的磁盘用量。',
    ownership: '只读监测。原生归档由 Harness 管理；归档不代表释放磁盘空间。', refresh: '刷新大小', loading: '正在读取日志元数据…',
    unavailable: '当前无法获取原生日志大小。', failed: '读取失败，请手动重试。', partial: '存在未知大小，已知合计仅为下界，最大值仅涵盖已知文件。',
    limited: '部分元数据未纳入样本，统计仅涵盖已采样会话。', overflow: '合计超出安全整数范围，无法精确显示。', empty: '当前未列出会话文件。',
    knownBytes: '已知文件合计', maxBytes: '最大已知文件', knownCount: '大小已知的会话', unknownCount: '大小未知的会话', unknown: '未知',
    sampled: '采样完成时间', cached: '来自按需缓存', retained: '显示上次成功采样的数据，刷新成功后更新。', thresholds: '固定提醒阈值：已知合计 ≥ 1 GiB，或单个文件 ≥ 100 MiB。', warning: '日志大小已达到提醒阈值。',
    cadence: '仅在此面板可见时按需读取或手动刷新；缓存最长 30 秒，不持续更新。',
  },
  'zh-TW': {
    title: '工作階段記錄大小', scope: '僅統計目前 profile 各工作階段目前實體檔案的位元組大小；不含附件、舊代檔案或整個 profile 的磁碟用量。',
    ownership: '唯讀監測。原生封存由 Harness 管理；封存不代表釋放磁碟空間。', refresh: '重新整理大小', loading: '正在讀取記錄中繼資料…',
    unavailable: '目前無法取得原生記錄大小。', failed: '讀取失敗，請手動重試。', partial: '部分大小未知，已知總計僅為下限，最大值僅涵蓋已知檔案。',
    limited: '部分中繼資料未納入樣本，統計僅涵蓋已取樣的工作階段。', overflow: '總計超出安全整數範圍，無法精確顯示。', empty: '目前未列出工作階段檔案。',
    knownBytes: '已知檔案總計', maxBytes: '最大已知檔案', knownCount: '大小已知的工作階段', unknownCount: '大小未知的工作階段', unknown: '未知',
    sampled: '取樣完成時間', cached: '來自按需快取', retained: '顯示上次成功取樣的資料，重新整理成功後更新。', thresholds: '固定提醒門檻：已知總計 ≥ 1 GiB，或單一檔案 ≥ 100 MiB。', warning: '記錄大小已達提醒門檻。',
    cadence: '僅於此面板可見時按需讀取或手動重新整理；快取最長 30 秒，不持續更新。',
  },
  en: {
    title: 'Session log sizes', scope: 'Byte sizes of the current materialized file for each session in the current profile. Excludes attachments, older generations and whole-profile disk usage.',
    ownership: 'Read-only monitoring. Native archiving belongs to Harness; archiving does not imply freed disk space.', refresh: 'Refresh sizes', loading: 'Reading log metadata…',
    unavailable: 'Native log sizes are currently unavailable.', failed: 'Read failed. Retry manually.', partial: 'Some sizes are unknown. The known sum is a lower bound; the maximum covers known files only.',
    limited: 'Some metadata was omitted. Statistics cover sampled sessions only.', overflow: 'The sum exceeds the safe integer range and cannot be shown exactly.', empty: 'No session files were listed.',
    knownBytes: 'Known file total', maxBytes: 'Largest known file', knownCount: 'Sessions with known size', unknownCount: 'Sessions with unknown size', unknown: 'Unknown',
    sampled: 'Sample completed', cached: 'From on-demand cache', retained: 'Showing the last successful sample until a refresh succeeds.', thresholds: 'Fixed advisory thresholds: known total ≥ 1 GiB, or one file ≥ 100 MiB.', warning: 'Log sizes have reached an advisory threshold.',
    cadence: 'Read on demand while this panel is visible, or refresh manually. Cache lasts up to 30 seconds; values do not update continuously.',
  },
  ja: {
    title: 'セッションログのサイズ', scope: '現在のプロファイル内の各セッションについて、現在実体化されているファイルのバイト数です。添付、旧世代、プロファイル全体の使用量は含みません。',
    ownership: '読み取り専用です。アーカイブは Harness が管理し、ディスク容量の解放を意味しません。', refresh: 'サイズを更新', loading: 'ログのメタデータを取得中…',
    unavailable: 'ログのサイズを取得できません。', failed: '読み取りに失敗しました。手動で再試行してください。', partial: '不明なサイズがあります。既知の合計は下限で、最大値も既知のファイルのみです。',
    limited: '一部のメタデータを省略しました。統計は取得したセッションのみです。', overflow: '合計が安全な整数の範囲を超え、正確に表示できません。', empty: 'セッションファイルはありません。',
    knownBytes: '既知のファイルの合計', maxBytes: '既知の最大ファイル', knownCount: 'サイズが既知のセッション', unknownCount: 'サイズが不明なセッション', unknown: '不明',
    sampled: '取得完了時刻', cached: 'オンデマンドキャッシュ', retained: '更新が成功するまで、前回取得に成功したデータを表示します。', thresholds: '固定通知基準：既知の合計 ≥ 1 GiB、または単一ファイル ≥ 100 MiB。', warning: 'ログのサイズが通知基準に達しました。',
    cadence: 'このパネルの表示時または手動で取得します。キャッシュは最大30秒で、継続的な更新は行いません。',
  },
  ko: {
    title: '세션 로그 크기', scope: '현재 프로필에서 각 세션의 현재 생성된 파일 바이트 크기입니다. 첨부 파일, 이전 세대 및 전체 프로필 디스크 사용량은 제외합니다.',
    ownership: '읽기 전용입니다. 기본 보관은 Harness가 관리하며 디스크 공간 확보를 의미하지 않습니다.', refresh: '크기 새로 고침', loading: '로그 메타데이터 읽는 중…',
    unavailable: '기본 로그 크기를 가져올 수 없습니다.', failed: '읽기에 실패했습니다. 수동으로 다시 시도하세요.', partial: '일부 크기를 알 수 없습니다. 알려진 합계는 하한이며 최대값도 알려진 파일만 포함합니다.',
    limited: '일부 메타데이터가 제외되었습니다. 통계는 샘플 세션만 포함합니다.', overflow: '합계가 안전한 정수 범위를 초과하여 정확히 표시할 수 없습니다.', empty: '나열된 세션 파일이 없습니다.',
    knownBytes: '알려진 파일 합계', maxBytes: '알려진 최대 파일', knownCount: '크기가 알려진 세션', unknownCount: '크기를 알 수 없는 세션', unknown: '알 수 없음',
    sampled: '샘플 완료 시간', cached: '요청 시 캐시', retained: '새로 고침에 성공할 때까지 마지막으로 읽은 데이터를 표시합니다.', thresholds: '고정 알림 기준: 알려진 합계 ≥ 1 GiB 또는 단일 파일 ≥ 100 MiB.', warning: '로그 크기가 알림 기준에 도달했습니다.',
    cadence: '패널이 보일 때 요청하거나 수동으로 새로 고칩니다. 캐시는 최대 30초이며 지속적으로 갱신되지 않습니다.',
  },
  es: {
    title: 'Tamaño de los registros', scope: 'Bytes del archivo materializado actual de cada sesión del perfil actual. Excluye adjuntos, generaciones anteriores y uso de disco de todo el perfil.',
    ownership: 'Solo lectura. Harness gestiona el archivado nativo; archivar no implica liberar espacio en disco.', refresh: 'Actualizar tamaños', loading: 'Leyendo metadatos…',
    unavailable: 'Los tamaños nativos no están disponibles.', failed: 'Error de lectura. Reintenta manualmente.', partial: 'Hay tamaños desconocidos. La suma conocida es un límite inferior; el máximo solo incluye archivos conocidos.',
    limited: 'Se omitieron metadatos. Las estadísticas solo cubren las sesiones muestreadas.', overflow: 'La suma supera el rango de enteros seguros y no puede mostrarse con exactitud.', empty: 'No se enumeraron archivos de sesión.',
    knownBytes: 'Total de archivos conocidos', maxBytes: 'Mayor archivo conocido', knownCount: 'Sesiones con tamaño conocido', unknownCount: 'Sesiones con tamaño desconocido', unknown: 'Desconocido',
    sampled: 'Muestra completada', cached: 'De la caché bajo demanda', retained: 'Se muestra la última muestra válida hasta que la actualización tenga éxito.', thresholds: 'Umbrales fijos: total conocido ≥ 1 GiB o un archivo ≥ 100 MiB.', warning: 'Se ha alcanzado un umbral de aviso.',
    cadence: 'Lectura bajo demanda con este panel visible o actualización manual. Caché de hasta 30 segundos; sin actualización continua.',
  },
  fr: {
    title: 'Taille des journaux', scope: 'Octets du fichier matérialisé actuel de chaque session du profil courant. Exclut les pièces jointes, anciennes générations et utilisation de disque du profil complet.',
    ownership: 'Lecture seule. Harness gère les archives natives ; archiver ne signifie pas libérer de l’espace disque.', refresh: 'Actualiser les tailles', loading: 'Lecture des métadonnées…',
    unavailable: 'Les tailles natives sont indisponibles.', failed: 'Échec de lecture. Réessayez manuellement.', partial: 'Certaines tailles sont inconnues. La somme connue est un minimum ; le maximum ne couvre que les fichiers connus.',
    limited: 'Des métadonnées ont été omises. Les statistiques ne couvrent que les sessions échantillonnées.', overflow: 'La somme dépasse la plage des entiers sûrs et ne peut être affichée exactement.', empty: 'Aucun fichier de session répertorié.',
    knownBytes: 'Total des fichiers connus', maxBytes: 'Plus grand fichier connu', knownCount: 'Sessions de taille connue', unknownCount: 'Sessions de taille inconnue', unknown: 'Inconnu',
    sampled: 'Échantillon terminé', cached: 'Cache à la demande', retained: 'Le dernier échantillon valide reste affiché jusqu’à une actualisation réussie.', thresholds: 'Seuils fixes : total connu ≥ 1 GiB ou un fichier ≥ 100 MiB.', warning: 'Un seuil de taille des journaux est atteint.',
    cadence: 'Lecture à la demande lorsque ce panneau est visible, ou actualisation manuelle. Cache de 30 secondes maximum ; sans mise à jour continue.',
  },
  de: {
    title: 'Sitzungsprotokollgrößen', scope: 'Bytes der aktuellen materialisierten Datei jeder Sitzung im aktuellen Profil. Anhänge, ältere Generationen und der Speicherbedarf des gesamten Profils sind ausgenommen.',
    ownership: 'Nur lesend. Harness verwaltet die native Archivierung; Archivieren bedeutet keinen freigegebenen Speicherplatz.', refresh: 'Größen aktualisieren', loading: 'Metadaten werden gelesen…',
    unavailable: 'Native Protokollgrößen sind nicht verfügbar.', failed: 'Lesen fehlgeschlagen. Bitte manuell erneut versuchen.', partial: 'Einige Größen sind unbekannt. Die bekannte Summe ist eine Untergrenze; das Maximum umfasst nur bekannte Dateien.',
    limited: 'Metadaten wurden ausgelassen. Die Statistik umfasst nur erfasste Sitzungen.', overflow: 'Die Summe überschreitet den sicheren Ganzzahlbereich und ist nicht exakt darstellbar.', empty: 'Keine Sitzungsdateien aufgelistet.',
    knownBytes: 'Bekannte Dateisumme', maxBytes: 'Größte bekannte Datei', knownCount: 'Sitzungen mit bekannter Größe', unknownCount: 'Sitzungen mit unbekannter Größe', unknown: 'Unbekannt',
    sampled: 'Erfassung abgeschlossen', cached: 'Aus dem Bedarfscache', retained: 'Bis zur erfolgreichen Aktualisierung bleibt die letzte erfolgreiche Erfassung sichtbar.', thresholds: 'Feste Hinweise: bekannte Summe ≥ 1 GiB oder eine Datei ≥ 100 MiB.', warning: 'Eine Hinweisschwelle wurde erreicht.',
    cadence: 'Abruf bei sichtbarem Panel oder manuell. Cache bis zu 30 Sekunden; keine laufende Aktualisierung.',
  },
  tr: {
    title: 'Oturum günlüğü boyutları', scope: 'Geçerli profildeki her oturumun mevcut oluşturulmuş dosyasının bayt boyutu. Ekler, eski nesiller ve tüm profilin disk kullanımı dahil değildir.',
    ownership: 'Salt okunur. Yerel arşivlemeyi Harness yönetir; arşivleme disk alanının boşaldığı anlamına gelmez.', refresh: 'Boyutları yenile', loading: 'Günlük meta verileri okunuyor…',
    unavailable: 'Yerel günlük boyutları kullanılamıyor.', failed: 'Okuma başarısız. Elle yeniden deneyin.', partial: 'Bazı boyutlar bilinmiyor. Bilinen toplam alt sınırdır; en büyük değer yalnızca bilinen dosyaları kapsar.',
    limited: 'Bazı meta veriler atlandı. İstatistikler yalnızca örneklenen oturumları kapsar.', overflow: 'Toplam güvenli tam sayı aralığını aşıyor ve kesin gösterilemiyor.', empty: 'Oturum dosyası listelenmedi.',
    knownBytes: 'Bilinen dosya toplamı', maxBytes: 'Bilinen en büyük dosya', knownCount: 'Boyutu bilinen oturumlar', unknownCount: 'Boyutu bilinmeyen oturumlar', unknown: 'Bilinmiyor',
    sampled: 'Örnekleme tamamlandı', cached: 'İstek üzerine önbellekten', retained: 'Yenileme başarılı olana kadar son başarılı örnek gösterilir.', thresholds: 'Sabit uyarı eşikleri: bilinen toplam ≥ 1 GiB veya tek dosya ≥ 100 MiB.', warning: 'Günlük boyutu bir uyarı eşiğine ulaştı.',
    cadence: 'Panel görünürken istek üzerine veya elle yenilenir. Önbellek en fazla 30 saniye; sürekli güncellenmez.',
  },
}

export interface NativeStorageSettingsProps {
  readonly storageGuard: 'off' | 'on'
  /** Parent must include the actual settings visibility and selected slot/tab. */
  readonly visible: boolean
  readonly locale: PrismLocaleCode
}

/** Gate the request-owning child by the parent opt-in, slot visibility and document visibility. */
export function NativeStorageSettings({ storageGuard, visible, locale }: NativeStorageSettingsProps) {
  const enabled = storageGuard === 'on' && visible
  const [pageVisible, setPageVisible] = useState(() => typeof document !== 'undefined' && document.visibilityState !== 'hidden')
  useEffect(() => {
    if (!enabled) return
    const update = () => setPageVisible(document.visibilityState !== 'hidden')
    update()
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [enabled])
  return enabled && pageVisible && document.visibilityState !== 'hidden' ? <StoragePanel locale={locale} /> : null
}

function formatBytes(bytes: number | null, locale: PrismLocaleCode, unknown: string): string {
  if (bytes === null) return unknown
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
  let unit = 0
  let amount = bytes
  while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit++ }
  // Use integer B below 1 KiB and at most two decimal places otherwise.
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: unit === 0 ? 0 : 2 }).format(amount)} ${units[unit]}`
}

function StoragePanel({ locale }: { locale: PrismLocaleCode }) {
  const copy = COPY[locale]
  const [generation, setGeneration] = useState(0)
  const [busy, setBusy] = useState(true)
  const [result, setResult] = useState<NativeStorageResult | null>(null)
  const [lastSuccess, setLastSuccess] = useState<Extract<NativeStorageResult, { ok: true }>>()
  const request = useRef<AbortController>()
  useEffect(() => {
    const read = new AbortController()
    request.current = read
    setBusy(true)
    setResult(null)
    const route = generation === 0 ? '/prism-api/storage' : '/prism-api/storage?refresh=1'
    void callPrismApi<unknown>(route, { method: 'GET', signal: read.signal }).then(value => {
      if (read.signal.aborted) return
      const outcome: NativeStorageResult = isNativeStorageResult(value) ? value : { ok: false, reason: 'read-failed' }
      setResult(outcome)
      if (outcome.ok) setLastSuccess(outcome)
    }).catch(() => {
      if (!read.signal.aborted) setResult({ ok: false, reason: 'read-failed' })
    }).finally(() => {
      if (!read.signal.aborted) { request.current = undefined; setBusy(false) }
    })
    return () => { read.abort(); if (request.current === read) request.current = undefined }
  }, [generation])
  const sample = lastSuccess?.snapshot
  const warning = sample && (sample.overflow
    || (sample.knownBytes !== null && sample.knownBytes >= NATIVE_STORAGE_WARNING_BYTES.total)
    || (sample.maxBytes !== null && sample.maxBytes >= NATIVE_STORAGE_WARNING_BYTES.session))
  return <fieldset className={css.panel} data-prism-native-storage="" aria-busy={busy}>
    <legend>{copy.title}</legend>
    <p>{copy.scope}</p><p>{copy.ownership}</p>
    <button type="button" disabled={busy} onClick={() => {
      if (!request.current) setGeneration(value => value + 1)
    }} data-prism-native-storage-refresh="">{copy.refresh}</button>
    {busy && <p role="status">{copy.loading}</p>}
    {result && !result.ok && <p role="alert">{result.reason === 'read-failed' ? copy.failed : copy.unavailable}</p>}
    {sample && (busy || result && !result.ok) && <p role="note" data-prism-storage-retained="">{copy.retained}</p>}
    {sample && <>
      <dl className={css.stats}>
        <div><dt>{copy.knownBytes}</dt><dd data-prism-storage-bytes="">{formatBytes(sample.knownBytes, locale, copy.unknown)}</dd></div>
        <div><dt>{copy.maxBytes}</dt><dd data-prism-storage-max="">{formatBytes(sample.maxBytes, locale, copy.unknown)}</dd></div>
        <div><dt>{copy.knownCount}</dt><dd data-prism-storage-known="">{sample.knownCount}</dd></div>
        <div><dt>{copy.unknownCount}</dt><dd data-prism-storage-unknown="">{sample.unknownCount}</dd></div>
      </dl>
      {sample.listedCount === 0 && <p>{copy.empty}</p>}
      {sample.unknownCount > 0 && <p role="note">{copy.partial}</p>}
      {(sample.truncated || sample.invalidCount > 0) && <p role="note" data-prism-storage-limited="">{copy.limited} ({sample.scannedCount}/{sample.listedCount})</p>}
      {sample.overflow && <p role="note">{copy.overflow}</p>}
      {warning && <p role="status" className={css.warning} data-prism-storage-warning="">{copy.warning}</p>}
      <p className={css.timestamp}>{copy.sampled}: <time dateTime={new Date(sample.sampledAt).toISOString()}>{new Date(sample.sampledAt).toLocaleString(locale)}</time>
        {lastSuccess?.cached && ` · ${copy.cached}`}</p>
    </>}
    <p>{copy.thresholds}</p><p data-prism-storage-cadence="" data-cache-ttl-ms={NATIVE_STORAGE_LIMITS.cacheTtlMs}>{copy.cadence}</p>
  </fieldset>
}
