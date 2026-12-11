import type { PrismLocaleCode } from '../../shared/i18n.ts'

type WorkshopCopy = readonly [
  directory: string, detect: string, connect: string, disconnect: string, scan: string,
  scanning: string, noLibraries: string, scene: string, cover: string, more: string, error: string,
]

export const WORKSHOP_COPY: Record<PrismLocaleCode, WorkshopCopy> = {
  'zh-CN': ['Steam 创意工坊目录', '查找 Steam 库', '连接目录', '断开目录', '扫描壁纸', '正在读取 Steam 创意工坊…', '未找到 Steam 库，可手动填写目录。', '场景静态封面', '静态封面', '加载更多', '无法读取 Steam 创意工坊'],
  'zh-TW': ['Steam 工作坊目錄', '尋找 Steam 收藏庫', '連接目錄', '中斷連接', '掃描桌布', '正在讀取 Steam 工作坊…', '找不到 Steam 收藏庫，可手動填寫目錄。', '場景靜態封面', '靜態封面', '載入更多', '無法讀取 Steam 工作坊'],
  en: ['Steam Workshop folder', 'Find Steam libraries', 'Connect folder', 'Disconnect folder', 'Scan wallpapers', 'Reading Steam Workshop…', 'Enter a folder to connect a library manually.', 'Static scene cover', 'Static cover', 'Load more', 'Could not read Steam Workshop'],
  ja: ['Steam ワークショップのフォルダー', 'Steam ライブラリを検索', 'フォルダーを接続', '接続を解除', '壁紙をスキャン', 'Steam ワークショップを読み込み中…', 'フォルダーを入力してライブラリを接続できます。', 'シーンの静止画', '静止画', 'もっと表示', 'Steam ワークショップを読み込めません'],
  ko: ['Steam 창작마당 폴더', 'Steam 라이브러리 찾기', '폴더 연결', '폴더 연결 해제', '배경화면 검색', 'Steam 창작마당 읽는 중…', '폴더를 입력하여 라이브러리를 연결하세요.', '장면 정지 이미지', '정지 이미지', '더 보기', 'Steam 창작마당을 읽을 수 없습니다'],
  es: ['Carpeta de Steam Workshop', 'Buscar bibliotecas de Steam', 'Conectar carpeta', 'Desconectar carpeta', 'Buscar fondos', 'Leyendo Steam Workshop…', 'Introduce una carpeta para conectar una biblioteca.', 'Portada estática de escena', 'Portada estática', 'Ver más', 'No se pudo leer Steam Workshop'],
  fr: ['Dossier Steam Workshop', 'Chercher les bibliothèques Steam', 'Connecter le dossier', 'Déconnecter le dossier', 'Rechercher les fonds', 'Lecture du Steam Workshop…', 'Saisissez un dossier pour connecter une bibliothèque.', 'Aperçu statique de scène', 'Aperçu statique', 'Afficher plus', 'Impossible de lire le Steam Workshop'],
  de: ['Steam-Workshop-Ordner', 'Steam-Bibliotheken suchen', 'Ordner verbinden', 'Ordner trennen', 'Wallpaper suchen', 'Steam Workshop wird gelesen…', 'Gib einen Ordner ein, um eine Bibliothek zu verbinden.', 'Statisches Szenenbild', 'Statisches Vorschaubild', 'Mehr anzeigen', 'Steam Workshop konnte nicht gelesen werden'],
  tr: ['Steam Atölyesi klasörü', 'Steam kütüphanelerini bul', 'Klasörü bağla', 'Klasör bağlantısını kes', 'Duvar kâğıtlarını tara', 'Steam Atölyesi okunuyor…', 'Kütüphaneyi bağlamak için bir klasör girin.', 'Statik sahne kapağı', 'Statik kapak', 'Daha fazla göster', 'Steam Atölyesi okunamadı'],
}
