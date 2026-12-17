// SPDX-License-Identifier: GPL-3.0-only
// Local copy needed because organization i18n is shared with non-sidebar features.

export interface PrismSidebarStudioCopy {
  pinChat: string
  unpinChat: string
  renameChat: string
  archiveChat: string
  restoreChat: string
  moreActions: string
  batchArchive: string
  dropToPin: string
  pureRoot: string
  moveToPure: string
  chooseProjectInFolder: string
  archivedToast: string
  restoredToast: string
  batchArchDone: string
  batchArchSkip: string
  delFolderOnly: string
  delFolderArchAll: string
  delWsUnbind: string
  delWsArchAll: string
  cancel: string
  save: string
  newChat: string
  newChatInWs: string
}

const COPY: Readonly<Record<string, PrismSidebarStudioCopy>> = {
  'zh-CN': {
    pinChat: '置顶对话', unpinChat: '取消置顶', renameChat: '重命名对话', archiveChat: '归档对话',
    restoreChat: '从归档恢复', moreActions: '更多操作', batchArchive: '归档', dropToPin: '拖到此处快速置顶',
    pureRoot: 'Pure 根目录', moveToPure: '移回 Pure 根目录', chooseProjectInFolder: '请将对话拖到文件夹内的具体项目', archivedToast: '已归档该对话', restoredToast: '已恢复该对话',
    batchArchDone: '已批量归档 {0} 条对话', batchArchSkip: '已批量归档 {0} 条对话（跳过 {1} 条运行中或受限项）',
    delFolderOnly: '仅删文件夹（{0} 条对话移回 Pure）', delFolderArchAll: '归档全部 {0} 条对话并删除文件夹',
    delWsUnbind: '解绑工作区（{0} 条对话移回 Pure）', delWsArchAll: '归档全部 {0} 条对话并移除工作区',
    cancel: '取消', save: '保存', newChat: '新建对话', newChatInWs: '在此工作区新建对话',
  },
  'zh-TW': {
    pinChat: '釘選對話', unpinChat: '取消釘選', renameChat: '重新命名對話', archiveChat: '封存對話',
    restoreChat: '從封存還原', moreActions: '更多操作', batchArchive: '封存', dropToPin: '拖到此處快速釘選',
    pureRoot: 'Pure 根目錄', moveToPure: '移回 Pure 根目錄', chooseProjectInFolder: '請將對話拖到資料夾內的具體專案', archivedToast: '已封存此對話', restoredToast: '已還原此對話',
    batchArchDone: '已批次封存 {0} 筆對話', batchArchSkip: '已批次封存 {0} 筆對話（跳過 {1} 筆執行中或受限項）',
    delFolderOnly: '僅刪資料夾（{0} 筆對話移回 Pure）', delFolderArchAll: '封存全部 {0} 筆對話並刪除資料夾',
    delWsUnbind: '解除綁定工作區（{0} 筆對話移回 Pure）', delWsArchAll: '封存全部 {0} 筆對話並移除工作區',
    cancel: '取消', save: '儲存', newChat: '新增對話', newChatInWs: '在此工作區新增對話',
  },
  en: {
    pinChat: 'Pin chat', unpinChat: 'Unpin chat', renameChat: 'Rename chat', archiveChat: 'Archive chat',
    restoreChat: 'Restore from archive', moreActions: 'More actions', batchArchive: 'Archive', dropToPin: 'Drop here to pin',
    pureRoot: 'Pure root', moveToPure: 'Move to Pure root', chooseProjectInFolder: 'Drop the chat on a specific project inside this folder', archivedToast: 'Chat archived', restoredToast: 'Chat restored',
    batchArchDone: 'Archived {0} chats', batchArchSkip: 'Archived {0} chats ({1} running or protected skipped)',
    delFolderOnly: 'Delete folder only (move {0} chats to Pure)', delFolderArchAll: 'Archive all {0} chats & delete folder',
    delWsUnbind: 'Unlink workspace (move {0} chats to Pure)', delWsArchAll: 'Archive all {0} chats & remove workspace',
    cancel: 'Cancel', save: 'Save', newChat: 'New chat', newChatInWs: 'New chat in this workspace',
  },
  ja: {
    pinChat: 'ピン留め', unpinChat: 'ピン留めを解除', renameChat: '名前を変更', archiveChat: 'アーカイブ',
    restoreChat: 'アーカイブから復元', moreActions: 'その他の操作', batchArchive: 'アーカイブ', dropToPin: 'ここにドロップしてピン留め',
    pureRoot: 'Pure ルート', moveToPure: 'Pure ルートへ移動', chooseProjectInFolder: 'フォルダー内のプロジェクトにドロップしてください', archivedToast: 'チャットをアーカイブしました', restoredToast: 'チャットを復元しました',
    batchArchDone: '{0} 件のチャットをアーカイブしました', batchArchSkip: '{0} 件のチャットをアーカイブしました（{1} 件スキップ）',
    delFolderOnly: 'フォルダのみ削除（{0} 件は Pure へ戻す）', delFolderArchAll: '全 {0} 件をアーカイブしてフォルダ削除',
    delWsUnbind: '紐付け解除（{0} 件を Pure へ戻す）', delWsArchAll: '全 {0} 件をアーカイブして解除',
    cancel: 'キャンセル', save: '保存', newChat: '新しいチャット', newChatInWs: 'このワークスペースで新規チャット',
  },
  ko: {
    pinChat: '채팅 고정', unpinChat: '고정 해제', renameChat: '채팅 이름 변경', archiveChat: '채팅 보관',
    restoreChat: '보관에서 복원', moreActions: '더 보기', batchArchive: '보관', dropToPin: '여기에 놓아 고정',
    pureRoot: 'Pure 루트', moveToPure: 'Pure 루트로 이동', chooseProjectInFolder: '폴더 안의 특정 프로젝트에 채팅을 놓으세요', archivedToast: '채팅을 보관했습니다', restoredToast: '채팅을 복원했습니다',
    batchArchDone: '채팅 {0}개를 보관했습니다', batchArchSkip: '채팅 {0}개 보관됨 ({1}개 건너뜀)',
    delFolderOnly: '폴더만 삭제 ({0}개 Pure로 이동)', delFolderArchAll: '채팅 {0}개 모두 보관 후 폴더 삭제',
    delWsUnbind: '연결 해제 ({0}개 Pure로 이동)', delWsArchAll: '채팅 {0}개 모두 보관 후 제거',
    cancel: '취소', save: '저장', newChat: '새 채팅', newChatInWs: '이 워크스페이스에서 새 채팅',
  },
  es: {
    pinChat: 'Fijar chat', unpinChat: 'Desfijar chat', renameChat: 'Renombrar chat', archiveChat: 'Archivar chat',
    restoreChat: 'Restaurar del archivo', moreActions: 'Más acciones', batchArchive: 'Archivar', dropToPin: 'Suelta aquí para fijar',
    pureRoot: 'Raíz de Pure', moveToPure: 'Mover a raíz de Pure', chooseProjectInFolder: 'Suelta el chat en un proyecto dentro de esta carpeta', archivedToast: 'Chat archivado', restoredToast: 'Chat restaurado',
    batchArchDone: '{0} chats archivados', batchArchSkip: '{0} chats archivados ({1} omitidos)',
    delFolderOnly: 'Solo eliminar carpeta (mover {0} a Pure)', delFolderArchAll: 'Archivar los {0} chats y eliminar carpeta',
    delWsUnbind: 'Desvincular (mover {0} chats a Pure)', delWsArchAll: 'Archivar {0} chats y quitar espacio',
    cancel: 'Cancelar', save: 'Guardar', newChat: 'Nuevo chat', newChatInWs: 'Nuevo chat en este espacio',
  },
  fr: {
    pinChat: 'Épingler', unpinChat: 'Désépingler', renameChat: 'Renommer le chat', archiveChat: 'Archiver',
    restoreChat: 'Restaurer', moreActions: 'Plus d’actions', batchArchive: 'Archiver', dropToPin: 'Déposer ici pour épingler',
    pureRoot: 'Racine Pure', moveToPure: 'Vers la racine Pure', chooseProjectInFolder: 'Déposez le chat sur un projet du dossier', archivedToast: 'Discussion archivée', restoredToast: 'Discussion restaurée',
    batchArchDone: '{0} chats archivés', batchArchSkip: '{0} chats archivés ({1} ignorés)',
    delFolderOnly: 'Dossier seul ({0} chats vers Pure)', delFolderArchAll: 'Archiver les {0} chats et supprimer le dossier',
    delWsUnbind: 'Dissocier ({0} chats vers Pure)', delWsArchAll: 'Archiver {0} chats et retirer l’espace',
    cancel: 'Annuler', save: 'Enregistrer', newChat: 'Nouveau chat', newChatInWs: 'Nouveau chat dans cet espace',
  },
  de: {
    pinChat: 'Anheften', unpinChat: 'Lösen', renameChat: 'Chat umbenennen', archiveChat: 'Archivieren',
    restoreChat: 'Wiederherstellen', moreActions: 'Weitere Aktionen', batchArchive: 'Archivieren', dropToPin: 'Hier ablegen zum Anheften',
    pureRoot: 'Pure-Stammordner', moveToPure: 'In Pure-Stammordner', chooseProjectInFolder: 'Chat auf ein Projekt in diesem Ordner ziehen', archivedToast: 'Chat archiviert', restoredToast: 'Chat wiederhergestellt',
    batchArchDone: '{0} Chats archiviert', batchArchSkip: '{0} Chats archiviert ({1} übersprungen)',
    delFolderOnly: 'Nur Ordner löschen ({0} Chats nach Pure)', delFolderArchAll: 'Alle {0} Chats archivieren & Ordner löschen',
    delWsUnbind: 'Trennen ({0} Chats nach Pure)', delWsArchAll: 'Alle {0} Chats archivieren & entfernen',
    cancel: 'Abbrechen', save: 'Speichern', newChat: 'Neuer Chat', newChatInWs: 'Neuer Chat in diesem Bereich',
  },
  tr: {
    pinChat: 'Sohbeti sabitle', unpinChat: 'Sabitlemeyi kaldır', renameChat: 'Sohbeti yeniden adlandır', archiveChat: 'Sohbeti arşivle',
    restoreChat: 'Arşivden geri yükle', moreActions: 'Diğer işlemler', batchArchive: 'Arşivle', dropToPin: 'Sabitlemek için buraya bırakın',
    pureRoot: 'Pure kök dizini', moveToPure: 'Pure köküne taşı', chooseProjectInFolder: 'Sohbeti bu klasördeki bir projeye bırakın', archivedToast: 'Sohbet arşivlendi', restoredToast: 'Sohbet geri yüklendi',
    batchArchDone: '{0} sohbet arşivlendi', batchArchSkip: '{0} sohbet arşivlendi ({1} atlandı)',
    delFolderOnly: 'Yalnızca klasörü sil ({0} sohbeti Pure’a taşı)', delFolderArchAll: 'Tüm {0} sohbeti arşivle ve klasörü sil',
    delWsUnbind: 'Bağlantıyı kes ({0} sohbeti Pure’a taşı)', delWsArchAll: 'Tüm {0} sohbeti arşivle ve kaldır',
    cancel: 'İptal', save: 'Kaydet', newChat: 'Yeni sohbet', newChatInWs: 'Bu alanda yeni sohbet',
  },
}

export function prismSidebarStudioCopy(language: string): PrismSidebarStudioCopy {
  const locale = language.trim().toLowerCase().replaceAll('_', '-')
  const key = /^(?:zh-(?:tw|hk|mo|hant)(?:-|$))/.test(locale) ? 'zh-TW'
    : locale.startsWith('zh') || locale === 'yue' ? 'zh-CN' : locale.split('-')[0]!
  return COPY[key] ?? COPY.en!
}

export function formatPrismStudioCopy(template: string, ...values: readonly (string | number)[]): string {
  return values.reduce<string>((text, value, index) => text.replaceAll(`{${index}}`, String(value)), template)
}
