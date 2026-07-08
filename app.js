(function() {
/**
 * Personal Mind Keep - Core Application Logic
 */

const db = window.mindKeepDb;
const { generateAiTags, generateProfileText } = window.mindKeepGemini;

// --- アプリケーションの状態管理 ---
let currentTab = 'tab-notes';
let selectedTagFilter = null;
let currentProfileMarkdown = '';

// --- DOM 要素の取得 ---
const elements = {
  // ナビゲーション & バッジ
  navItems: document.querySelectorAll('.nav-item'),
  tabContents: document.querySelectorAll('.tab-content'),
  persistenceBadge: document.getElementById('storage-persistence-badge'),
  
  // メモ一覧タブ
  pinnedSection: document.getElementById('pinned-section'),
  pinnedNotesList: document.getElementById('pinned-notes-list'),
  allNotesList: document.getElementById('all-notes-list'),
  notesEmptyState: document.getElementById('notes-empty-state'),
  
  // 検索タブ
  searchBar: document.getElementById('search-bar'),
  tagsCloudContainer: document.getElementById('tags-cloud-container'),
  searchResultsList: document.getElementById('search-results-list'),
  searchEmptyState: document.getElementById('search-empty-state'),
  
  // プロファイルタブ
  btnGenerateProfile: document.getElementById('btn-generate-profile'),
  btnCopyProfile: document.getElementById('btn-copy-profile'),
  profileTextContent: document.getElementById('profile-text-content'),
  
  // 設定タブ
  inputApiKey: document.getElementById('input-api-key'),
  btnSaveApiKey: document.getElementById('btn-save-api-key'),
  btnExportDb: document.getElementById('btn-export-db'),
  btnTriggerImport: document.getElementById('btn-trigger-import'),
  inputImportFile: document.getElementById('input-import-file'),
  btnResetDb: document.getElementById('btn-reset-db'),
  
  // ボトムシート
  btnFab: document.getElementById('btn-fab'),
  sheetBackdrop: document.getElementById('note-bottom-sheet-backdrop'),
  sheet: document.getElementById('note-bottom-sheet'),
  sheetTitle: document.getElementById('sheet-title'),
  btnCloseSheet: document.getElementById('btn-close-sheet'),
  noteForm: document.getElementById('note-form'),
  editNoteId: document.getElementById('edit-note-id'),
  inputNoteContent: document.getElementById('input-note-content'),
  inputNoteTags: document.getElementById('input-note-tags'),
  
  // トースト
  toastContainer: document.getElementById('toast-container')
};

// --- 初期化処理 ---
window.addEventListener('DOMContentLoaded', async () => {
  // 1. IndexedDB初期化とストレージ永続化確認
  try {
    await db.init();
    checkStoragePersistence();
  } catch (e) {
    showToast('データベースの初期化に失敗しました', 'danger');
  }

  // 2. イベントリスナー登録
  registerEventListeners();

  // 3. データ読み込みとレンダリング
  await loadAndRenderNotes();
  await loadSettings();
  
  // 4. サービスワーカーの登録 (PWA)
  registerServiceWorker();
});

// --- PWA サービスワーカー登録 ---
function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js')
      .then(reg => console.log('Service Worker Registered successfully', reg.scope))
      .catch(err => console.error('Service Worker registration failed', err));
  }
}

// --- ストレージ永続化確認 ---
async function checkStoragePersistence() {
  let isPersisted = await db.isStoragePersisted();
  if (!isPersisted) {
    // 永続化をリクエスト
    isPersisted = await db.requestPersistence();
  }

  if (isPersisted) {
    elements.persistenceBadge.className = 'persistence-badge';
    elements.persistenceBadge.innerHTML = '<i class="bi bi-shield-fill-check"></i><span>保護済</span>';
  } else {
    elements.persistenceBadge.className = 'persistence-badge unlocked';
    elements.persistenceBadge.innerHTML = '<i class="bi bi-shield-slash"></i><span>一時的</span>';
  }
}

// --- イベントリスナーの登録 ---
function registerEventListeners() {
  // タブ切り替え
  elements.navItems.forEach(item => {
    item.addEventListener('click', () => {
      const targetTab = item.getAttribute('data-tab');
      switchTab(targetTab);
    });
  });

  // ボトムシート制御 (FAB / 閉じる / 背景)
  elements.btnFab.addEventListener('click', () => openNoteSheet());
  elements.btnCloseSheet.addEventListener('click', closeNoteSheet);
  elements.sheetBackdrop.addEventListener('click', closeNoteSheet);

  // メモ保存
  elements.noteForm.addEventListener('submit', handleSaveNote);

  // 検索入力 (リアルタイム)
  elements.searchBar.addEventListener('input', () => renderSearchResults());

  // APIキー保存
  elements.btnSaveApiKey.addEventListener('click', handleSaveApiKey);

  // バックアップ (エクスポート)
  elements.btnExportDb.addEventListener('click', handleExportDb);

  // バックアップ (インポート)
  elements.btnTriggerImport.addEventListener('click', () => elements.inputImportFile.click());
  elements.inputImportFile.addEventListener('change', handleImportDb);

  // リセット
  elements.btnResetDb.addEventListener('click', handleResetDb);

  // プロファイル生成
  elements.btnGenerateProfile.addEventListener('click', handleGenerateProfile);
  elements.btnCopyProfile.addEventListener('click', handleCopyProfile);
}

// --- タブ切り替え ---
function switchTab(tabId) {
  if (tabId === currentTab) return;
  
  // ナビゲーションのアクティブクラス更新
  elements.navItems.forEach(item => {
    if (item.getAttribute('data-tab') === tabId) {
      item.classList.add('active');
    } else {
      item.classList.remove('active');
    }
  });

  // コンテンツの表示・非表示切り替え
  elements.tabContents.forEach(tab => {
    if (tab.id === tabId) {
      tab.classList.add('active');
    } else {
      tab.classList.remove('active');
    }
  });

  currentTab = tabId;

  // タブに応じた追加アクション
  if (tabId === 'tab-search') {
    renderTagsCloud();
    renderSearchResults();
    elements.searchBar.focus();
  }
}

// --- トースト通知の表示 ---
function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = 'toast';
  
  let icon = '<i class="bi bi-info-circle-fill"></i>';
  if (type === 'success') {
    icon = '<i class="bi bi-check-circle-fill" style="color: #10b981;"></i>';
  } else if (type === 'danger') {
    icon = '<i class="bi bi-exclamation-triangle-fill" style="color: #ef4444;"></i>';
  } else if (type === 'info') {
    icon = '<i class="bi bi-magic" style="color: #a78bfa;"></i>';
  }

  toast.innerHTML = `${icon}<span>${message}</span>`;
  elements.toastContainer.appendChild(toast);

  // アニメーション完了後に要素削除
  setTimeout(() => {
    toast.remove();
  }, 3000);
}

// --- ボトムシート制御 ---
function openNoteSheet(noteId = null) {
  if (noteId) {
    // 編集モード
    db.getAllNotes().then(notes => {
      const note = notes.find(n => n.id === noteId);
      if (note) {
        elements.sheetTitle.textContent = 'メモを編集';
        elements.editNoteId.value = note.id;
        elements.inputNoteContent.value = note.content;
        elements.inputNoteTags.value = note.tags.filter(t => t !== '一般' && t !== 'ブックマーク').join(', ');
        
        elements.sheetBackdrop.style.display = 'block';
        setTimeout(() => elements.sheet.classList.add('open'), 10);
        elements.inputNoteContent.focus();
      }
    });
  } else {
    // 新規作成モード
    elements.sheetTitle.textContent = '新規メモ';
    elements.editNoteId.value = '';
    elements.inputNoteContent.value = '';
    elements.inputNoteTags.value = '';
    
    elements.sheetBackdrop.style.display = 'block';
    setTimeout(() => elements.sheet.classList.add('open'), 10);
    elements.inputNoteContent.focus();
  }
}

function closeNoteSheet() {
  elements.sheet.classList.remove('open');
  setTimeout(() => {
    elements.sheetBackdrop.style.display = 'none';
  }, 3000); // アニメーション終了後に非表示
}

// --- 設定値の読み込み ---
async function loadSettings() {
  const apiKey = await db.getSetting('gemini_api_key', '');
  elements.inputApiKey.value = apiKey;
}

// --- メモの読み込みとレンダリング ---
async function loadAndRenderNotes() {
  const notes = await db.getAllNotes();
  
  const pinnedNotes = notes.filter(n => n.pinned);
  const regularNotes = notes.filter(n => !n.pinned);

  // ピン留めセクション
  if (pinnedNotes.length > 0) {
    elements.pinnedSection.style.display = 'block';
    renderNoteGrid(pinnedNotes, elements.pinnedNotesList);
  } else {
    elements.pinnedSection.style.display = 'none';
    elements.pinnedNotesList.innerHTML = '';
  }

  // すべてのメモ
  if (regularNotes.length > 0 || pinnedNotes.length > 0) {
    elements.notesEmptyState.style.display = 'none';
    renderNoteGrid(regularNotes, elements.allNotesList);
  } else {
    elements.notesEmptyState.style.display = 'flex';
    elements.allNotesList.innerHTML = '';
  }
}

// --- メモカードのDOM生成 ---
function renderNoteGrid(notes, container) {
  container.innerHTML = '';
  
  notes.forEach(note => {
    const card = document.createElement('div');
    card.className = `note-card ${note.pinned ? 'pinned' : ''}`;
    
    // 日付フォーマット
    const date = new Date(note.createdAt);
    const dateStr = `${date.getMonth() + 1}/${date.getDate()} ${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;

    // タグのHTML
    const tagsHtml = note.tags.map(t => `<span class="tag-badge">${escapeHTML(t)}</span>`).join('');

    // リンクプレビューHTML
    let linksHtml = '';
    if (note.links && note.links.length > 0) {
      note.links.forEach(url => {
        // 表示用のドメイン名抽出
        let domain = url;
        try {
          domain = new URL(url).hostname;
        } catch (_) {}
        linksHtml += `
          <div class="link-preview">
            <a href="${url}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation();">
              <i class="bi bi-link-45deg"></i>
              <span>${escapeHTML(domain)}</span>
            </a>
          </div>
        `;
      });
    }

    card.innerHTML = `
      <div class="note-header">
        <button class="note-action-btn pin-btn ${note.pinned ? 'pin-active' : ''}" title="ピン留め">
          <i class="bi ${note.pinned ? 'bi-pin-angle-fill' : 'bi-pin-angle'}"></i>
        </button>
        <button class="note-action-btn delete-btn" title="削除">
          <i class="bi bi-trash3"></i>
        </button>
      </div>
      <div class="note-body">${escapeHTML(note.content).replace(/\n/g, '<br>')}</div>
      ${linksHtml}
      <div class="note-footer">
        <div class="note-tags">${tagsHtml}</div>
        <div class="note-date">${dateStr}</div>
      </div>
    `;

    // カードタップで編集
    card.addEventListener('click', (e) => {
      // ボタンクリック時は除外
      if (e.target.closest('.note-action-btn') || e.target.closest('.link-preview')) return;
      openNoteSheet(note.id);
    });

    // ピン留めイベント
    card.querySelector('.pin-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      note.pinned = !note.pinned;
      note.updatedAt = Date.now();
      await db.saveNote(note);
      await loadAndRenderNotes();
      showToast(note.pinned ? 'ピン留めしました' : 'ピン留めを解除しました');
    });

    // 削除イベント
    card.querySelector('.delete-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      if (confirm('このメモを削除してもよろしいですか？')) {
        await db.deleteNote(note.id);
        await loadAndRenderNotes();
        if (currentTab === 'tab-search') {
          renderTagsCloud();
          renderSearchResults();
        }
        showToast('メモを削除しました');
      }
    });

    container.appendChild(card);
  });
}

// --- メモの新規保存 & 編集処理 ---
async function handleSaveNote() {
  const content = elements.inputNoteContent.value.trim();
  const rawTags = elements.inputNoteTags.value.trim();
  const id = elements.editNoteId.value;

  if (!content) {
    showToast('メモ内容を入力してください', 'danger');
    return;
  }

  closeNoteSheet();
  showToast(id ? '更新中...' : '自動タグ付け & 保存中...', 'info');

  // URLリンクの自動検出
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const links = content.match(urlRegex) || [];

  let note = {
    content,
    links,
    updatedAt: Date.now()
  };

  if (id) {
    // 既存メモ編集時の情報補完
    const notes = await db.getAllNotes();
    const existing = notes.find(n => n.id === id);
    note = { ...existing, ...note };
  } else {
    // 新規作成
    note.id = null; // db.js で自動生成
    note.createdAt = Date.now();
    note.pinned = false;
  }

  // タグ処理
  if (rawTags) {
    // 手動タグ指定
    note.tags = rawTags.split(',').map(t => t.trim()).filter(Boolean);
  } else {
    // 自動タグ生成の呼び出し
    note.tags = await generateAiTags(content);
  }

  if (note.tags.length === 0) {
    note.tags.push('一般');
  }
  
  if (links.length > 0 && !note.tags.includes('ブックマーク')) {
    note.tags.push('ブックマーク');
  }

  await db.saveNote(note);
  await loadAndRenderNotes();
  showToast(id ? 'メモを更新しました' : 'メモを保存しました');
}

// --- タグクラウドの生成・描画 ---
async function renderTagsCloud() {
  const notes = await db.getAllNotes();
  const tagCounts = {};
  
  notes.forEach(note => {
    note.tags.forEach(tag => {
      tagCounts[tag] = (tagCounts[tag] || 0) + 1;
    });
  });

  elements.tagsCloudContainer.innerHTML = '';

  // タグクラウド全体のクリアボタン
  const clearPill = document.createElement('div');
  clearPill.className = `tag-pill ${!selectedTagFilter ? 'active' : ''}`;
  clearPill.innerHTML = `すべて <span class="count">${notes.length}</span>`;
  clearPill.addEventListener('click', () => {
    selectedTagFilter = null;
    renderTagsCloud();
    renderSearchResults();
  });
  elements.tagsCloudContainer.appendChild(clearPill);

  // 個別タグ
  Object.keys(tagCounts).sort((a, b) => tagCounts[b] - tagCounts[a]).forEach(tag => {
    const pill = document.createElement('div');
    const isActive = selectedTagFilter === tag;
    pill.className = `tag-pill ${isActive ? 'active' : ''}`;
    pill.innerHTML = `#${escapeHTML(tag)} <span class="count">${tagCounts[tag]}</span>`;
    
    pill.addEventListener('click', () => {
      if (isActive) {
        selectedTagFilter = null;
      } else {
        selectedTagFilter = tag;
      }
      renderTagsCloud();
      renderSearchResults();
    });
    
    elements.tagsCloudContainer.appendChild(pill);
  });
}

// --- 検索結果の描画 ---
async function renderSearchResults() {
  const query = elements.searchBar.value.trim().toLowerCase();
  const notes = await db.getAllNotes();

  const filtered = notes.filter(note => {
    // 検索ワードフィルタ
    const matchesQuery = !query || 
      note.content.toLowerCase().includes(query) || 
      note.tags.some(t => t.toLowerCase().includes(query));

    // タグフィルタ
    const matchesTag = !selectedTagFilter || note.tags.includes(selectedTagFilter);

    return matchesQuery && matchesTag;
  });

  if (filtered.length > 0) {
    elements.searchEmptyState.style.display = 'none';
    renderNoteGrid(filtered, elements.searchResultsList);
  } else {
    elements.searchEmptyState.style.display = 'flex';
    elements.searchResultsList.innerHTML = '';
  }
}

// --- Gemini 前提条件プロファイルの生成 ---
async function handleGenerateProfile() {
  elements.btnGenerateProfile.disabled = true;
  elements.btnGenerateProfile.innerHTML = '<i class="bi bi-hourglass-split"></i> 分析中...';
  elements.profileTextContent.innerHTML = `<h3>思考・趣味趣向の分析を開始しました</h3><p>全メモデータのスキャンを行っています。AIによるプロフィール生成には5〜10秒ほどかかる場合があります。画面を閉じずにお待ちください...</p>`;
  
  try {
    const profileText = await generateProfileText();
    currentProfileMarkdown = profileText;
    
    // Markdownの超簡易パーサー（HTMLに変換してプレビュー）
    elements.profileTextContent.innerHTML = parseMarkdown(profileText);
    elements.btnCopyProfile.disabled = false;
    showToast('プロファイルを生成しました');
  } catch (error) {
    elements.profileTextContent.innerHTML = `<h3>生成失敗</h3><p>申し訳ありません。プロファイル生成中にエラーが発生しました。設定タブでGemini APIキーの有効性を確認してください。</p>`;
    showToast('プロファイルの生成に失敗しました', 'danger');
  } finally {
    elements.btnGenerateProfile.disabled = false;
    elements.btnGenerateProfile.innerHTML = '<i class="bi bi-arrow-repeat"></i> プロファイルを再生成';
  }
}

// --- プロファイルのコピー ---
function handleCopyProfile() {
  if (!currentProfileMarkdown) return;
  
  navigator.clipboard.writeText(currentProfileMarkdown)
    .then(() => {
      showToast('クリップボードにコピーしました！');
    })
    .catch(() => {
      showToast('コピーに失敗しました', 'danger');
    });
}

// --- APIキーの保存 ---
async function handleSaveApiKey() {
  const key = elements.inputApiKey.value.trim();
  await db.setSetting('gemini_api_key', key);
  showToast(key ? 'Gemini APIキーを保存しました' : 'Gemini APIキーを解除しました');
}

// --- データベースエクスポート ---
async function handleExportDb() {
  try {
    const backup = await db.exportBackup();
    const dataStr = JSON.stringify(backup, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().split('T')[0];
    a.href = url;
    a.download = `mind-keep-backup-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    
    // クリーンアップ
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    showToast('バックアップを保存しました');
  } catch (err) {
    showToast('バックアップ作成に失敗しました', 'danger');
  }
}

// --- データベースインポート ---
function handleImportDb(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const backup = JSON.parse(e.target.result);
      if (confirm('バックアップを読み込みますか？現在のメモデータは上書きされます。')) {
        await db.importBackup(backup);
        await loadAndRenderNotes();
        await loadSettings();
        showToast('データを正常に復元しました');
      }
    } catch (err) {
      showToast('インポートに失敗しました。正しいJSONファイルか確認してください。', 'danger');
    }
  };
  reader.readAsText(file);
  
  // ファイル入力クリア
  elements.inputImportFile.value = '';
}

// --- データベースのリセット ---
async function handleResetDb() {
  if (confirm('本当にすべてのデータを完全に消去しますか？\nこの操作は取り消せません。')) {
    if (confirm('最終確認：メモ、タグ、設定がすべて削除され初期化されます。よろしいですか？')) {
      await db.resetDatabase();
      await loadAndRenderNotes();
      await loadSettings();
      // タブ初期化
      switchTab('tab-notes');
      showToast('アプリを完全に初期化しました', 'danger');
    }
  }
}

// --- 簡易ユーティリティ ---

// HTMLエスケープ (XSS対策)
function escapeHTML(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// 超簡易的なMarkdownパーサー (プレビュー用)
function parseMarkdown(md) {
  let html = md;
  
  // 見出し
  html = html.replace(/^# (.*?)$/gm, '<h1>$1</h1>');
  html = html.replace(/^## (.*?)$/gm, '<h2>$1</h2>');
  html = html.replace(/^### (.*?)$/gm, '<h3>$1</h3>');
  
  // 太字
  html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  
  // リスト項目
  html = html.replace(/^\- (.*?)$/gm, '<li>$1</li>');
  // リストのラップ処理
  html = html.replace(/(<li>.*?<\/li>)+/gs, '<ul>$&</ul>');
  
  // 改行
  html = html.replace(/^(?!<h|<ul|<li|<p)(.*?)$/gm, '<p>$1</p>');
  
  return html;
}
})();
