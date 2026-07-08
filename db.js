(function() {
/**
 * Personal Mind Keep - IndexedDB Helper
 * ブラウザ標準のIndexedDB APIをPromiseでラップした軽量DBヘルパー
 */

const DB_NAME = 'PersonalMindKeepDB';
const DB_VERSION = 1;

class MindKeepDB {
  constructor() {
    this.db = null;
  }

  /**
   * データベースの初期化
   */
  async init() {
    if (this.db) return this.db;

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onerror = (event) => {
        console.error('Database failed to open:', event.target.error);
        reject(event.target.error);
      };

      request.onsuccess = (event) => {
        this.db = event.target.result;
        resolve(this.db);
      };

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        // メモストアの作成 (キーはid)
        if (!db.objectStoreNames.contains('notes')) {
          const notesStore = db.createObjectStore('notes', { keyPath: 'id' });
          notesStore.createIndex('createdAt', 'createdAt', { unique: false });
          notesStore.createIndex('pinned', 'pinned', { unique: false });
        }

        // 設定ストアの作成 (キーはkey)
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      };
    });
  }

  /**
   * 永続ストレージの要求 (Persistent Storage API)
   * ブラウザに対して、自動的なキャッシュクリアから保護するよう要求
   */
  async requestPersistence() {
    if (navigator.storage && navigator.storage.persist) {
      try {
        const isPersisted = await navigator.storage.persist();
        console.log(`Storage persistence requested. Allowed: ${isPersisted}`);
        return isPersisted;
      } catch (err) {
        console.error('Failed to request persistence:', err);
        return false;
      }
    }
    return false;
  }

  /**
   * 現在の永続化ステータスを取得
   */
  async isStoragePersisted() {
    if (navigator.storage && navigator.storage.persisted) {
      return await navigator.storage.persisted();
    }
    return false;
  }

  /* --- メモ操作 (notes Store) --- */

  async getAllNotes() {
    await this.init();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['notes'], 'readonly');
      const store = transaction.objectStore('notes');
      const request = store.getAll();

      request.onsuccess = () => {
        // デフォルトではピン留め優先、作成日時逆順でソート
        const notes = request.result || [];
        notes.sort((a, b) => {
          if (a.pinned && !b.pinned) return -1;
          if (!a.pinned && b.pinned) return 1;
          return b.createdAt - a.createdAt; // 新しい順
        });
        resolve(notes);
      };

      request.onerror = () => reject(request.error);
    });
  }

  async saveNote(note) {
    await this.init();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['notes'], 'readwrite');
      const store = transaction.objectStore('notes');
      
      if (!note.id) {
        note.id = 'note_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
      }
      
      const request = store.put(note);

      request.onsuccess = () => resolve(note);
      request.onerror = () => reject(request.error);
    });
  }

  async deleteNote(id) {
    await this.init();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['notes'], 'readwrite');
      const store = transaction.objectStore('notes');
      const request = store.delete(id);

      request.onsuccess = () => resolve(true);
      request.onerror = () => reject(request.error);
    });
  }

  /* --- 設定操作 (settings Store) --- */

  async getSetting(key, defaultValue = null) {
    await this.init();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['settings'], 'readonly');
      const store = transaction.objectStore('settings');
      const request = store.get(key);

      request.onsuccess = () => {
        resolve(request.result ? request.result.value : defaultValue);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async setSetting(key, value) {
    await this.init();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['settings'], 'readwrite');
      const store = transaction.objectStore('settings');
      const request = store.put({ key, value });

      request.onsuccess = () => resolve(true);
      request.onerror = () => reject(request.error);
    });
  }

  /* --- バックアップ & 復元 (エクスポート/インポート) --- */

  /**
   * 全データをJSONオブジェクトとしてエクスポート
   */
  async exportBackup() {
    await this.init();
    const notes = await this.getAllNotes();
    
    // 設定を全取得
    const settings = await new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['settings'], 'readonly');
      const store = transaction.objectStore('settings');
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });

    return {
      version: 1,
      exportedAt: Date.now(),
      notes,
      settings
    };
  }

  /**
   * バックアップJSONからデータを復元
   */
  async importBackup(backupData) {
    if (!backupData || !backupData.notes) {
      throw new Error('無効なバックアップデータ形式です。');
    }

    await this.init();

    // トランザクションを開始して一括書き込み
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['notes', 'settings'], 'readwrite');
      
      transaction.oncomplete = () => {
        resolve(true);
      };

      transaction.onerror = (event) => {
        reject(event.target.error);
      };

      const notesStore = transaction.objectStore('notes');
      const settingsStore = transaction.objectStore('settings');

      // 既存のメモをクリアして再登録（あるいはマージ）
      notesStore.clear();
      backupData.notes.forEach((note) => {
        notesStore.put(note);
      });

      // 設定を上書き
      if (backupData.settings) {
        backupData.settings.forEach((set) => {
          // セキュリティ保護のため、APIキーはインポートに含めるか確認する設計にするが、ここではそのまま上書き
          settingsStore.put(set);
        });
      }
    });
  }

  /**
   * データベースの全削除 (リセット)
   */
  async resetDatabase() {
    await this.init();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['notes', 'settings'], 'readwrite');
      
      transaction.oncomplete = () => {
        resolve(true);
      };

      transaction.onerror = (event) => {
        reject(event.target.error);
      };

      transaction.objectStore('notes').clear();
      transaction.objectStore('settings').clear();
    });
  }
}

// グローバルインスタンスの作成
const db = new MindKeepDB();
window.mindKeepDb = db; // グローバルからアクセス可能にする
})();
