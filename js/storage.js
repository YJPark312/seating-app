// storage.js - IndexedDB 기반 저장 + 로컬 파일 자동 저장 (File System Access API)
const Storage = (() => {
  const DB_NAME = 'seatingAppDB';
  const DB_VERSION = 1;
  const STORE_NAME = 'state';
  const STATE_KEY = 'appState';
  const MAX_SIZE_MB = 100;

  let _cache = null;
  let _db = null;
  let _fileHandle = null; // File System Access API 핸들
  let _saving = false;    // 파일 저장 중 플래그

  function getDefaultState() {
    return {
      floors: [],
      people: [],
      assignments: [],
      seatZones: [],
      zones: []
    };
  }

  // ── IndexedDB ──

  function _openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = (e) => { _db = e.target.result; resolve(_db); };
      req.onerror = (e) => reject(e.target.error);
    });
  }

  function _readFromDB() {
    return new Promise((resolve, reject) => {
      if (!_db) { resolve(null); return; }
      const tx = _db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(STATE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  function _writeToDB(state) {
    if (!_db) return;
    try {
      const tx = _db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(state, STATE_KEY);
    } catch (e) {
      console.error('IndexedDB write failed:', e);
    }
  }

  function _clearDB() {
    if (!_db) return;
    try {
      const tx = _db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(STATE_KEY);
    } catch (e) {
      console.error('IndexedDB clear failed:', e);
    }
  }

  // ── File System Access API ──

  async function linkNewFile() {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: `seating_${new Date().toISOString().slice(0, 10)}.json`,
        types: [{ description: 'JSON 파일', accept: { 'application/json': ['.json'] } }]
      });
      _fileHandle = handle;
      await _writeToFile(_cache || getDefaultState());
      _updateFileLinkUI();
      return true;
    } catch (e) {
      if (e.name !== 'AbortError') console.error('File save picker failed:', e);
      return false;
    }
  }

  async function linkExistingFile() {
    try {
      const [handle] = await window.showOpenFilePicker({
        types: [{ description: 'JSON 파일', accept: { 'application/json': ['.json'] } }]
      });
      _fileHandle = handle;

      // 파일에서 데이터 읽기
      const file = await handle.getFile();
      const text = await file.text();
      const state = JSON.parse(text);

      if (!state.floors || !state.people || !state.assignments) {
        throw new Error('Invalid format');
      }
      if (!state.seatZones) state.seatZones = [];
      if (!state.zones) state.zones = [];

      // 기존 데이터와 병합 여부 확인
      const hasData = _cache && (_cache.floors.length > 0 || _cache.people.length > 0);
      if (hasData) {
        if (!confirm(`파일 데이터 로드: ${state.floors.length}개 층, ${state.people.length}명\n현재 데이터를 덮어쓰시겠습니까?`)) {
          _fileHandle = null;
          return false;
        }
      }

      _cache = state;
      _writeToDB(_cache);
      _updateFileLinkUI();
      return true;
    } catch (e) {
      if (e.name !== 'AbortError') {
        console.error('File open failed:', e);
        alert('파일을 열 수 없습니다. 올바른 JSON 파일인지 확인해주세요.');
      }
      return false;
    }
  }

  function unlinkFile() {
    _fileHandle = null;
    _updateFileLinkUI();
  }

  async function _writeToFile(state) {
    if (!_fileHandle || _saving) return;
    _saving = true;
    try {
      const writable = await _fileHandle.createWritable();
      await writable.write(JSON.stringify(state, null, 2));
      await writable.close();
    } catch (e) {
      console.error('File write failed:', e);
      // 권한 만료 등으로 실패하면 핸들 해제
      if (e.name === 'NotAllowedError') {
        _fileHandle = null;
        _updateFileLinkUI();
      }
    } finally {
      _saving = false;
    }
  }

  function _updateFileLinkUI() {
    const statusEl = document.getElementById('fileLinkStatus');
    const btn = document.getElementById('fileLinkBtn');
    const saveBtn = document.getElementById('fileSaveBtn');
    if (!statusEl || !btn) return;

    if (_fileHandle) {
      statusEl.textContent = _fileHandle.name;
      statusEl.className = 'file-link-connected';
      btn.textContent = '파일 연동';
      btn.classList.add('btn-file-linked');
      if (saveBtn) saveBtn.style.display = '';
    } else {
      statusEl.textContent = '';
      statusEl.className = '';
      btn.textContent = '파일 연동';
      btn.classList.remove('btn-file-linked');
      if (saveBtn) saveBtn.style.display = 'none';
    }
  }

  // 명시적 저장 (저장 버튼용)
  async function saveToFile() {
    if (!_fileHandle) {
      // 연동 안 되어 있으면 새 파일 만들기
      const linked = await linkNewFile();
      if (!linked) return false;
    }
    await _writeToFile(_cache || getDefaultState());
    return true;
  }

  function isFileLinked() {
    return !!_fileHandle;
  }

  function getFileName() {
    return _fileHandle ? _fileHandle.name : null;
  }

  // ── 초기화 ──

  async function initialize() {
    try {
      await _openDB();
      const dbState = await _readFromDB();

      if (dbState) {
        _cache = dbState;
      } else {
        const lsRaw = localStorage.getItem('seatingApp');
        if (lsRaw) {
          _cache = JSON.parse(lsRaw);
          _writeToDB(_cache);
          localStorage.removeItem('seatingApp');
          console.log('localStorage → IndexedDB 마이그레이션 완료');
        } else {
          _cache = getDefaultState();
        }
      }
    } catch (e) {
      console.error('IndexedDB init failed, using memory only:', e);
      try {
        const raw = localStorage.getItem('seatingApp');
        _cache = raw ? JSON.parse(raw) : getDefaultState();
      } catch {
        _cache = getDefaultState();
      }
    }
  }

  // 동기 로드
  function load() {
    if (!_cache) _cache = getDefaultState();
    return JSON.parse(JSON.stringify(_cache));
  }

  // 동기 저장 (캐시 + IndexedDB + 파일)
  function save(state) {
    try {
      const json = JSON.stringify(state);
      const sizeMB = new Blob([json]).size / (1024 * 1024);
      if (sizeMB > MAX_SIZE_MB) {
        alert(`저장 용량 초과! (${sizeMB.toFixed(1)}MB / ${MAX_SIZE_MB}MB)`);
        return false;
      }
      _cache = JSON.parse(json);
      _writeToDB(_cache);

      // 연동된 파일에도 자동 저장
      if (_fileHandle) {
        _writeToFile(_cache);
      }

      return true;
    } catch (e) {
      console.error('Failed to save state:', e);
      alert('저장에 실패했습니다.');
      return false;
    }
  }

  function clear() {
    _cache = getDefaultState();
    _clearDB();
    localStorage.removeItem('seatingApp');
    // 연동된 파일도 초기화
    if (_fileHandle) {
      _writeToFile(_cache);
    }
  }

  function getUsageMB() {
    if (!_cache) return 0;
    const json = JSON.stringify(_cache);
    return new Blob([json]).size / (1024 * 1024);
  }

  return {
    initialize, load, save, clear, getDefaultState, getUsageMB,
    linkNewFile, linkExistingFile, unlinkFile, isFileLinked, getFileName, saveToFile
  };
})();
