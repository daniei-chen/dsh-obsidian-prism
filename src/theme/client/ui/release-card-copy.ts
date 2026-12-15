import type { PrismLocaleCode } from '../../shared/i18n.ts'
import { describePrismUpdateError, PrismUpdateError } from '../../shared/prism-update-error.ts'

type Highlights = readonly [string, string, string, string]
type ReleaseCardCopy = {
  description: string
  version: string
  channel: string
  preview: string
  stable: string
  releases: string
  check: string
  checking: string
  install: string
  installing: string
  verified: string
  available: string
  ready: string
  readyRestart: string
  details: string
  log: string
  download: string
  edition: string
  features: Highlights
  featureDetails: Highlights
  basedOn: string
  by: string
  adapted: string
}

/** Shared by the compact settings card and the detailed plugin page. */
export const RELEASE_CARD_COPY: Readonly<Record<PrismLocaleCode, ReleaseCardCopy>> = {
  'zh-CN': {
    description: '柔和光效、像素伙伴与专注的原生对话体验。',
    version: '当前版本', channel: '升级渠道', preview: '预览版', stable: '正式版',
    releases: '发行记录', check: '检查更新', checking: '正在检查…', install: '安装更新', installing: '正在安装…',
    verified: '已是当前渠道的最新版。', available: '可更新至', ready: '新版已安装。', readyRestart: '新版已安装，重启 Harness 后生效。',
    details: '诊断信息', log: '安装日志', download: '下载更新包',
    edition: '为 DeepSeek Harness 原生适配',
    features: ['流动的光', '常驻的伙伴', '原生的工作流', '持续更新'],
    featureDetails: ['字形波纹与柔和地平线', '像素伙伴与季节细节', '模型、工具与权限', '保留配置，原地升级'],
    basedOn: '基于', by: '由', adapted: '创作的上游主题 · 独立 Harness 适配',
  },
  'zh-TW': {
    description: '柔和光效、像素夥伴與專注的原生對話體驗。',
    version: '目前版本', channel: '更新管道', preview: '預覽版', stable: '正式版',
    releases: '發行紀錄', check: '檢查更新', checking: '正在檢查…', install: '安裝更新', installing: '正在安裝…',
    verified: '已是目前管道的最新版。', available: '可更新至', ready: '新版已安裝。', readyRestart: '新版已安裝，重新啟動 Harness 後生效。',
    details: '診斷資訊', log: '安裝記錄', download: '下載更新套件',
    edition: '為 DeepSeek Harness 原生適配',
    features: ['流動的光', '常駐的夥伴', '原生的工作流程', '持續更新'],
    featureDetails: ['字形波紋與柔和地平線', '像素夥伴與季節細節', '模型、工具與權限', '保留設定，原地更新'],
    basedOn: '基於', by: '由', adapted: '創作的上游主題 · 獨立 Harness 適配',
  },
  en: {
    description: 'Soft light, pixel companions, and a focused native conversation experience.',
    version: 'Installed version', channel: 'Update channel', preview: 'Preview', stable: 'Stable',
    releases: 'Release notes', check: 'Check for updates', checking: 'Checking…', install: 'Install update', installing: 'Installing…',
    verified: 'You have the latest version for this channel.', available: 'Update available', ready: 'Update installed.', readyRestart: 'Update installed. Restart Harness to use it.',
    details: 'Diagnostic details', log: 'Installation log', download: 'Download update',
    edition: 'NATIVE EDITION FOR DEEPSEEK HARNESS',
    features: ['A softer light', 'Little companions', 'Native workflow', 'Stay current'],
    featureDetails: ['Glyph ripples and a quiet horizon', 'Pixel friends and seasonal details', 'Your models, tools and permissions', 'In-place updates, settings retained'],
    basedOn: 'Built upon', by: 'by', adapted: '· independently adapted for Harness',
  },
  ja: {
    description: '柔らかな光とピクセルの仲間たちが、会話に集中できる空間をつくります。',
    version: 'インストール済みのバージョン', channel: '更新チャンネル', preview: 'プレビュー版', stable: '安定版',
    releases: 'リリースノート', check: '更新を確認', checking: '確認中…', install: '更新をインストール', installing: 'インストール中…',
    verified: 'このチャンネルの最新版です。', available: '更新可能なバージョン：', ready: '更新をインストールしました。',
    readyRestart: '更新をインストールしました。Harness を再起動すると反映されます。',
    details: '診断情報', log: 'インストールログ', download: '更新をダウンロード',
    edition: 'DeepSeek Harness ネイティブ版',
    features: ['柔らかな光', '小さな仲間たち', '使い慣れた操作', 'いつでも最新版に'],
    featureDetails: ['文字から広がる波紋と穏やかな地平線', 'ピクセルの仲間と季節の演出', 'モデル、ツール、権限の管理', '設定を引き継いで更新'],
    basedOn: 'ベーステーマ：', by: '作者：', adapted: '· Harness 向けに独自に移植',
  },
  ko: {
    description: '은은한 빛과 픽셀 친구들이 대화에 집중할 수 있는 공간을 만듭니다.',
    version: '설치된 버전', channel: '업데이트 채널', preview: '미리 보기', stable: '안정 버전',
    releases: '릴리스 노트', check: '업데이트 확인', checking: '확인 중…', install: '업데이트 설치', installing: '설치 중…',
    verified: '이 채널의 최신 버전을 사용 중입니다.', available: '업데이트 가능:', ready: '업데이트가 설치되었습니다.',
    readyRestart: '업데이트가 설치되었습니다. Harness를 다시 시작하면 적용됩니다.',
    details: '진단 정보', log: '설치 로그', download: '업데이트 다운로드',
    edition: 'DeepSeek Harness 네이티브 버전',
    features: ['은은한 빛', '작은 친구들', '익숙한 작업 방식', '최신 버전 유지'],
    featureDetails: ['글자에서 퍼지는 물결과 잔잔한 지평선', '픽셀 친구들과 계절별 장식', '모델, 도구 및 권한 관리', '기존 설정을 유지하며 업데이트'],
    basedOn: '기반 테마:', by: '제작자:', adapted: '· Harness용 독립 이식판',
  },
  es: {
    description: 'Luz suave y compañeros de píxeles para concentrarte en la conversación.',
    version: 'Versión instalada', channel: 'Canal de actualizaciones', preview: 'Versión preliminar', stable: 'Estable',
    releases: 'Notas de la versión', check: 'Buscar actualizaciones', checking: 'Buscando…', install: 'Instalar actualización', installing: 'Instalando…',
    verified: 'Tienes la última versión de este canal.', available: 'Actualización disponible:', ready: 'Actualización instalada.',
    readyRestart: 'Actualización instalada. Reinicia Harness para aplicar los cambios.',
    details: 'Detalles del diagnóstico', log: 'Registro de instalación', download: 'Descargar actualización',
    edition: 'Edición nativa para DeepSeek Harness',
    features: ['Luz tenue', 'Pequeños compañeros', 'Flujo de trabajo nativo', 'Siempre al día'],
    featureDetails: ['Ondas en las letras y un horizonte sereno', 'Amigos de píxeles y detalles de temporada', 'Tus modelos, herramientas y permisos', 'Actualizaciones que conservan tus ajustes'],
    basedOn: 'Basado en', by: 'de', adapted: '· adaptación independiente para Harness',
  },
  fr: {
    description: 'Une lumière douce et des compagnons en pixels pour mieux se concentrer sur la conversation.',
    version: 'Version installée', channel: 'Canal de mise à jour', preview: 'Aperçu', stable: 'Stable',
    releases: 'Notes de version', check: 'Rechercher des mises à jour', checking: 'Recherche…', install: 'Installer la mise à jour', installing: 'Installation…',
    verified: 'Vous utilisez la dernière version de ce canal.', available: 'Mise à jour disponible :', ready: 'Mise à jour installée.',
    readyRestart: 'Mise à jour installée. Redémarrez Harness pour appliquer les changements.',
    details: 'Détails du diagnostic', log: 'Journal d’installation', download: 'Télécharger la mise à jour',
    edition: 'Édition native pour DeepSeek Harness',
    features: ['Lumière douce', 'Petits compagnons', 'Environnement natif', 'Toujours à jour'],
    featureDetails: ['Ondulations des lettres et horizon paisible', 'Amis en pixels et décors de saison', 'Vos modèles, outils et autorisations', 'Mises à jour sans perdre vos réglages'],
    basedOn: 'Basé sur', by: 'de', adapted: '· adaptation indépendante pour Harness',
  },
  de: {
    description: 'Sanftes Licht und kleine Pixelfreunde für konzentrierte Gespräche.',
    version: 'Installierte Version', channel: 'Updatekanal', preview: 'Vorschau', stable: 'Stabil',
    releases: 'Versionshinweise', check: 'Nach Updates suchen', checking: 'Suche läuft…', install: 'Update installieren', installing: 'Installation läuft…',
    verified: 'Die aktuelle Version dieses Kanals ist installiert.', available: 'Update verfügbar:', ready: 'Update installiert.',
    readyRestart: 'Update installiert. Starte Harness neu, um die Änderungen zu übernehmen.',
    details: 'Diagnosedetails', log: 'Installationsprotokoll', download: 'Update herunterladen',
    edition: 'Native Version für DeepSeek Harness',
    features: ['Sanftes Licht', 'Kleine Begleiter', 'Vertraute Arbeitsabläufe', 'Immer aktuell'],
    featureDetails: ['Wellen um Buchstaben und ein ruhiger Horizont', 'Pixelfreunde und saisonale Details', 'Deine Modelle, Werkzeuge und Berechtigungen', 'Updates behalten deine Einstellungen bei'],
    basedOn: 'Basiert auf', by: 'von', adapted: '· eigenständige Anpassung für Harness',
  },
  tr: {
    description: 'Yumuşak ışık ve piksel dostlarınızla sohbete odaklanın.',
    version: 'Yüklü sürüm', channel: 'Güncelleme kanalı', preview: 'Önizleme', stable: 'Kararlı',
    releases: 'Sürüm notları', check: 'Güncellemeleri denetle', checking: 'Denetleniyor…', install: 'Güncellemeyi yükle', installing: 'Yükleniyor…',
    verified: 'Bu kanalın en son sürümünü kullanıyorsunuz.', available: 'Güncelleme mevcut:', ready: 'Güncelleme yüklendi.',
    readyRestart: 'Güncelleme yüklendi. Değişiklikleri uygulamak için Harness’i yeniden başlatın.',
    details: 'Tanılama ayrıntıları', log: 'Yükleme günlüğü', download: 'Güncellemeyi indir',
    edition: 'DeepSeek Harness için yerel sürüm',
    features: ['Yumuşak ışık', 'Küçük dostlar', 'Yerel iş akışı', 'Her zaman güncel'],
    featureDetails: ['Harflerin çevresinde dalgalar ve sakin bir ufuk', 'Piksel dostlar ve mevsimlik süslemeler', 'Modelleriniz, araçlarınız ve izinleriniz', 'Ayarlarınızı koruyan güncellemeler'],
    basedOn: 'Temel alınan tema:', by: '· Geliştirici:', adapted: '· Harness için bağımsız uyarlama',
  },
}

type FailureCode = 'profile-moved' | 'package-files-missing' | 'network' | 'timeout' | 'disk-full'
  | 'permission' | 'incompatible-version' | 'integrity' | 'build-blocked' | 'release-changed'
  | 'verification' | 'cancelled' | 'rate-limit' | 'unknown'

type FailureCopy = {
  title: Record<PrismUpdateError['stage'], string>
  reasons: Record<FailureCode, string>
}

// The shared formatter already supplies the original English and Simplified Chinese messages.
const failures: Record<Exclude<PrismLocaleCode, 'en' | 'zh-CN'>, FailureCopy> = {
  'zh-TW': {
    title: { check: '檢查更新失敗', install: '安裝更新失敗', enable: '啟用新版失敗' },
    reasons: {
      'profile-moved': 'DSH 資料目錄已移動，但相依套件仍指向舊路徑。請修復此設定檔的相依套件路徑後再試，無須解除安裝主題或刪除設定。',
      'package-files-missing': '安裝目錄缺少外掛程式進入點或語言檔。請在「外掛程式 → 新增外掛程式」貼上官方發行頁的 .tgz 下載網址重新安裝，再完全結束並重新開啟 Harness。請保留設定檔、對話和設定，勿選取解壓縮不完整的目錄。',
      network: '無法連線至更新伺服器。請檢查網路或代理伺服器後再試。',
      timeout: '下載逾時。請檢查網路後再試，設定會保留。',
      'disk-full': '磁碟空間不足。請釋出空間後再試。',
      permission: '無法寫入目前的設定檔。請檢查資料目錄的權限後再試。',
      'incompatible-version': '此版本與目前的 Harness 不相容。請先更新 Harness，再檢查主題更新。',
      integrity: '套件驗證失敗，已停止安裝。請重新檢查更新。',
      'build-blocked': 'Harness 已封鎖相依套件的建置指令碼。請在原生外掛程式管理員中查看待核准項目。',
      'release-changed': '可用版本已變更。請重新檢查更新。',
      verification: 'Harness 尚未確認目標版本已安裝。請先到外掛程式頁面核對已安裝的版本，再重試。',
      cancelled: '已取消安裝。您可以重新檢查並安裝更新。',
      'rate-limit': '已達 GitHub 請求上限。請稍後再試，仍可查看發行紀錄。',
      unknown: '操作未完成。請先查看下方的診斷資訊或原生外掛程式管理員的記錄，再重試。',
    },
  },
  ja: {
    title: { check: '更新の確認に失敗しました', install: '更新のインストールに失敗しました', enable: '新しいバージョンの有効化に失敗しました' },
    reasons: {
      'profile-moved': 'DSH のデータフォルダーを移動した後も依存関係が古い場所を参照しています。このプロファイルの依存関係のパスを修復し、再試行してください。テーマや設定を削除する必要はありません。',
      'package-files-missing': 'プラグインの起動ファイルまたは言語ファイルがありません。「プラグイン → プラグインを追加」で公式リリースの .tgz の URL から再インストールし、Harness を完全に終了して開き直してください。プロファイル、会話、設定を残し、不完全な展開先は選択しないでください。',
      network: '更新サーバーに接続できません。ネットワークまたはプロキシを確認して再試行してください。',
      timeout: 'ダウンロードがタイムアウトしました。接続を確認して再試行してください。設定は保持されます。',
      'disk-full': 'ディスクの空き容量を増やしてから再試行してください。',
      permission: 'このプロファイルに書き込めません。データフォルダーの権限を確認して再試行してください。',
      'incompatible-version': '現在の Harness には対応していません。Harness を更新してから再度確認してください。',
      integrity: 'パッケージの検証に失敗したため、インストールを停止しました。更新を再度確認してください。',
      'build-blocked': 'Harness が依存パッケージのビルドスクリプトをブロックしました。プラグインマネージャーで承認待ちの項目を確認してください。',
      'release-changed': '利用可能なバージョンが変わりました。更新を再度確認してください。',
      verification: 'Harness が指定バージョンのインストールを確認できません。プラグイン画面でインストール済みのバージョンを確認してから再試行してください。',
      cancelled: 'インストールをキャンセルしました。必要なときに更新を再度確認してインストールしてください。',
      'rate-limit': 'GitHub のリクエスト上限に達しました。しばらくしてから再試行してください。リリースノートは引き続き閲覧できます。',
      unknown: '処理が完了しませんでした。下の診断情報またはプラグインマネージャーのログを確認してから再試行してください。',
    },
  },
  ko: {
    title: { check: '업데이트 확인 실패', install: '업데이트 설치 실패', enable: '새 버전 활성화 실패' },
    reasons: {
      'profile-moved': 'DSH 데이터 폴더가 이동했지만 종속 항목이 이전 경로를 참조합니다. 이 프로필의 종속 항목 경로를 수정한 후 다시 시도하세요. 테마나 설정은 삭제하지 않아도 됩니다.',
      'package-files-missing': '플러그인 실행 파일 또는 언어 파일이 없습니다. 플러그인 → 플러그인 추가에서 공식 릴리스의 .tgz 주소로 다시 설치한 후 Harness를 완전히 종료하고 다시 여세요. 프로필, 대화, 설정을 유지하고 압축이 덜 풀린 폴더는 선택하지 마세요.',
      network: '업데이트 서버에 연결할 수 없습니다. 네트워크 또는 프록시를 확인한 후 다시 시도하세요.',
      timeout: '다운로드 시간이 초과되었습니다. 연결을 확인한 후 다시 시도하세요. 설정은 유지됩니다.',
      'disk-full': '디스크 공간이 부족합니다. 공간을 확보한 후 다시 시도하세요.',
      permission: '이 프로필에 쓸 수 없습니다. 데이터 폴더 권한을 확인한 후 다시 시도하세요.',
      'incompatible-version': '현재 Harness 버전과 호환되지 않습니다. Harness를 업데이트한 후 다시 확인하세요.',
      integrity: '패키지 검증에 실패하여 설치를 중지했습니다. 업데이트를 다시 확인하세요.',
      'build-blocked': 'Harness가 종속 항목의 빌드 스크립트를 차단했습니다. 플러그인 관리자에서 승인 대기 항목을 확인하세요.',
      'release-changed': '사용 가능한 버전이 변경되었습니다. 업데이트를 다시 확인하세요.',
      verification: 'Harness에서 요청한 버전의 설치를 확인하지 못했습니다. 플러그인 페이지에서 설치된 버전을 확인한 후 다시 시도하세요.',
      cancelled: '설치가 취소되었습니다. 준비되면 업데이트를 다시 확인하고 설치하세요.',
      'rate-limit': 'GitHub 요청 한도에 도달했습니다. 잠시 후 다시 시도하세요. 릴리스 노트는 계속 볼 수 있습니다.',
      unknown: '작업을 완료하지 못했습니다. 아래 진단 정보 또는 플러그인 관리자 로그를 확인한 후 다시 시도하세요.',
    },
  },
  es: {
    title: { check: 'Error al buscar actualizaciones', install: 'Error al instalar la actualización', enable: 'Error al activar la nueva versión' },
    reasons: {
      'profile-moved': 'La carpeta de datos de DSH se movió, pero las dependencias apuntan a la ruta anterior. Corrige las rutas de este perfil y vuelve a intentarlo. No desinstales el tema ni borres los ajustes.',
      'package-files-missing': 'Falta un archivo de inicio o de idioma. En Complementos → Añadir complemento, reinstala desde la URL del archivo .tgz de la versión oficial. Cierra Harness por completo y vuelve a abrirlo. Conserva el perfil, los chats y los ajustes. No elijas una carpeta extraída parcialmente.',
      network: 'No se pudo conectar con el servidor de actualizaciones. Comprueba la red o el proxy y vuelve a intentarlo.',
      timeout: 'Se agotó el tiempo de descarga. Comprueba la conexión y vuelve a intentarlo. Se conservan los ajustes.',
      'disk-full': 'No hay espacio suficiente en el disco. Libera espacio y vuelve a intentarlo.',
      permission: 'No se puede escribir en este perfil. Comprueba los permisos de la carpeta de datos y vuelve a intentarlo.',
      'incompatible-version': 'Esta versión no es compatible con tu versión de Harness. Actualiza Harness y vuelve a buscar actualizaciones.',
      integrity: 'La verificación del paquete falló y la instalación se detuvo. Vuelve a buscar actualizaciones.',
      'build-blocked': 'Harness bloqueó el script de compilación de una dependencia. Revisa las aprobaciones pendientes en el gestor de complementos.',
      'release-changed': 'La versión disponible ha cambiado. Vuelve a buscar actualizaciones.',
      verification: 'Harness no ha confirmado la instalación de la versión solicitada. Comprueba la versión instalada en Complementos antes de volver a intentarlo.',
      cancelled: 'Se canceló la instalación. Puedes volver a buscar e instalar la actualización cuando quieras.',
      'rate-limit': 'Se alcanzó el límite de solicitudes de GitHub. Vuelve a intentarlo más tarde. Las notas de la versión siguen disponibles.',
      unknown: 'No se completó la operación. Revisa el diagnóstico o el registro del gestor de complementos antes de volver a intentarlo.',
    },
  },
  fr: {
    title: { check: 'Échec de la recherche de mises à jour', install: 'Échec de l’installation de la mise à jour', enable: 'Échec de l’activation de la nouvelle version' },
    reasons: {
      'profile-moved': 'Le dossier de données de DSH a été déplacé, mais les dépendances pointent toujours vers l’ancien emplacement. Corrigez les chemins de ce profil, puis réessayez. Conservez le thème et les réglages.',
      'package-files-missing': 'Un fichier de démarrage ou de langue manque. Dans Extensions → Ajouter une extension, réinstallez depuis l’URL du fichier .tgz de la version officielle. Quittez complètement Harness et rouvrez-le. Conservez le profil, les discussions et les réglages. Ne choisissez pas de dossier partiellement extrait.',
      network: 'Impossible de joindre le serveur de mise à jour. Vérifiez le réseau ou le proxy, puis réessayez.',
      timeout: 'Le délai de téléchargement a expiré. Vérifiez la connexion et réessayez. Vos réglages sont conservés.',
      'disk-full': 'Espace disque insuffisant. Libérez de l’espace, puis réessayez.',
      permission: 'Impossible d’écrire dans ce profil. Vérifiez les autorisations du dossier de données, puis réessayez.',
      'incompatible-version': 'Cette version est incompatible avec votre version de Harness. Mettez Harness à jour, puis relancez la recherche.',
      integrity: 'La vérification du paquet a échoué et l’installation s’est arrêtée. Relancez la recherche de mises à jour.',
      'build-blocked': 'Harness a bloqué un script de compilation d’une dépendance. Vérifiez les demandes en attente dans le gestionnaire d’extensions.',
      'release-changed': 'La version disponible a changé. Relancez la recherche de mises à jour.',
      verification: 'Harness n’a pas confirmé l’installation de la version demandée. Vérifiez la version installée dans Extensions avant de réessayer.',
      cancelled: 'Installation annulée. Vous pouvez relancer la recherche et installer la mise à jour plus tard.',
      'rate-limit': 'La limite de requêtes de GitHub est atteinte. Réessayez plus tard. Les notes de version restent accessibles.',
      unknown: 'L’opération n’a pas abouti. Consultez le diagnostic ou le journal du gestionnaire d’extensions avant de réessayer.',
    },
  },
  de: {
    title: { check: 'Suche nach Updates fehlgeschlagen', install: 'Installation des Updates fehlgeschlagen', enable: 'Aktivierung der neuen Version fehlgeschlagen' },
    reasons: {
      'profile-moved': 'Der DSH-Datenordner wurde verschoben, aber Abhängigkeiten verweisen noch auf den alten Pfad. Korrigiere die Pfade dieses Profils und versuche es erneut. Behalte das Design und deine Einstellungen.',
      'package-files-missing': 'Eine Start- oder Sprachdatei fehlt. Installiere das Plugin unter „Plugins → Plugin hinzufügen“ über die .tgz-URL der offiziellen Version neu. Beende Harness vollständig und öffne es erneut. Behalte Profil, Chats und Einstellungen. Wähle keinen unvollständig entpackten Ordner aus.',
      network: 'Der Updateserver ist nicht erreichbar. Prüfe die Netzwerk- oder Proxyeinstellungen und versuche es erneut.',
      timeout: 'Zeitüberschreitung beim Download. Prüfe die Verbindung und versuche es erneut. Deine Einstellungen bleiben erhalten.',
      'disk-full': 'Nicht genug Speicherplatz. Gib Speicherplatz frei und versuche es erneut.',
      permission: 'Kein Schreibzugriff auf dieses Profil. Prüfe die Zugriffsrechte für den Datenordner und versuche es erneut.',
      'incompatible-version': 'Diese Version ist mit deiner Harness-Version nicht kompatibel. Aktualisiere zuerst Harness und suche dann erneut nach Updates.',
      integrity: 'Die Paketprüfung ist fehlgeschlagen. Die Installation wurde gestoppt. Suche erneut nach Updates.',
      'build-blocked': 'Harness hat ein Build-Skript einer Abhängigkeit blockiert. Prüfe die ausstehenden Freigaben in der Pluginverwaltung.',
      'release-changed': 'Die verfügbare Version hat sich geändert. Suche erneut nach Updates.',
      verification: 'Harness konnte die Installation der angeforderten Version nicht bestätigen. Prüfe vor dem nächsten Versuch die installierte Version unter „Plugins“.',
      cancelled: 'Installation abgebrochen. Du kannst später erneut nach Updates suchen und sie installieren.',
      'rate-limit': 'Das Anfragelimit von GitHub ist erreicht. Versuche es später erneut. Die Versionshinweise bleiben verfügbar.',
      unknown: 'Der Vorgang wurde nicht abgeschlossen. Prüfe vor dem nächsten Versuch die Diagnosedetails oder das Protokoll der Pluginverwaltung.',
    },
  },
  tr: {
    title: { check: 'Güncellemeler denetlenemedi', install: 'Güncelleme yüklenemedi', enable: 'Yeni sürüm etkinleştirilemedi' },
    reasons: {
      'profile-moved': 'DSH veri klasörü taşındı ancak bağımlılıklar hâlâ eski yolu kullanıyor. Bu profilin bağımlılık yollarını düzeltip yeniden deneyin. Temayı kaldırmanız veya ayarları silmeniz gerekmez.',
      'package-files-missing': 'Eklentinin başlangıç dosyası veya dil dosyası eksik. Eklentiler → Eklenti ekle bölümünde resmî sürümün .tgz bağlantısını kullanarak yeniden yükleyin. Harness’i tamamen kapatıp yeniden açın. Profili, sohbetleri ve ayarları koruyun. Eksik ayıklanmış bir klasör seçmeyin.',
      network: 'Güncelleme sunucusuna ulaşılamadı. Ağı veya proxy ayarlarını denetleyip yeniden deneyin.',
      timeout: 'İndirme zaman aşımına uğradı. Bağlantıyı denetleyip yeniden deneyin. Ayarlarınız korunur.',
      'disk-full': 'Yeterli disk alanı yok. Yer açıp yeniden deneyin.',
      permission: 'Bu profile yazılamıyor. Veri klasörünün izinlerini denetleyip yeniden deneyin.',
      'incompatible-version': 'Bu sürüm kullandığınız Harness sürümüyle uyumlu değil. Önce Harness’i güncelleyin, ardından yeniden denetleyin.',
      integrity: 'Paket doğrulanamadığı için yükleme durduruldu. Güncellemeleri yeniden denetleyin.',
      'build-blocked': 'Harness bir bağımlılığın derleme betiğini engelledi. Eklenti yöneticisinde onay bekleyen öğeleri inceleyin.',
      'release-changed': 'Kullanılabilir sürüm değişti. Güncellemeleri yeniden denetleyin.',
      verification: 'Harness istenen sürümün yüklendiğini doğrulamadı. Yeniden denemeden önce Eklentiler sayfasında yüklü sürümü denetleyin.',
      cancelled: 'Yükleme iptal edildi. Hazır olduğunuzda güncellemeyi yeniden denetleyip yükleyebilirsiniz.',
      'rate-limit': 'GitHub istek sınırına ulaşıldı. Daha sonra yeniden deneyin. Sürüm notlarına hâlâ erişebilirsiniz.',
      unknown: 'İşlem tamamlanamadı. Yeniden denemeden önce aşağıdaki tanılama ayrıntılarını veya eklenti yöneticisi günlüğünü inceleyin.',
    },
  },
}

/** Translate presentation only. Keep the shared diagnostic, manager code and log path intact. */
export function describeReleaseCardError(error: unknown, locale: PrismLocaleCode, stage: 'check' | 'install') {
  const failure = describePrismUpdateError(error, locale, stage)
  if (locale === 'en' || locale === 'zh-CN') return failure
  const { title, reasons } = failures[locale]
  const phase = error instanceof PrismUpdateError ? error.stage : stage
  const code = Object.hasOwn(reasons, failure.code) ? failure.code as FailureCode : 'unknown'
  return { ...failure, title: title[phase], reason: reasons[code] }
}
