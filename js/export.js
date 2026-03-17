// export.js - JSON 내보내기/가져오기
const Export = (() => {
  function init() {
    document.getElementById('exportImageBtn').addEventListener('click', exportImage);
    document.getElementById('importBtn').addEventListener('click', () => {
      document.getElementById('importFileInput').click();
    });
    document.getElementById('importFileInput').addEventListener('change', importJSON);
    document.getElementById('resetBtn').addEventListener('click', resetAll);
    document.getElementById('fileLinkBtn').addEventListener('click', showFileLinkMenu);
    document.getElementById('fileSaveBtn').addEventListener('click', async () => {
      const ok = await Storage.saveToFile();
      if (ok) {
        const btn = document.getElementById('fileSaveBtn');
        btn.textContent = '저장 완료!';
        btn.classList.add('btn-save-done');
        setTimeout(() => { btn.textContent = '저장'; btn.classList.remove('btn-save-done'); }, 1500);
      }
    });
  }

  function showFileLinkMenu(e) {
    // 이미 연동 중이면 해제/변경 메뉴
    const items = [];

    if (Storage.isFileLinked()) {
      items.push({ label: `현재: ${Storage.getFileName()}`, disabled: true });
      items.push({ label: '다른 파일로 변경 (새 파일)', action: async () => {
        if (await Storage.linkNewFile()) App.reload();
      }});
      items.push({ label: '다른 파일 열기', action: async () => {
        if (await Storage.linkExistingFile()) App.reload();
      }});
      items.push({ label: '파일 연동 해제', action: () => Storage.unlinkFile() });
    } else {
      items.push({ label: '새 파일 만들기', action: async () => {
        await Storage.linkNewFile();
      }});
      items.push({ label: '기존 파일 열기', action: async () => {
        if (await Storage.linkExistingFile()) App.reload();
      }});
    }

    // People.showContextMenu 재활용
    if (typeof People !== 'undefined' && People.showContextMenu) {
      People.showContextMenu(e.clientX, e.clientY, items);
    }
  }

  async function exportImage() {
    const floorId = Floor.getCurrentFloorId();
    if (!floorId) {
      alert('내보낼 도면이 없습니다.');
      return;
    }

    const container = document.getElementById('floorContainer');
    if (!container) return;

    // 줌을 임시로 리셋해서 원본 크기로 캡처
    const originalTransform = container.style.transform;
    const originalTransformOrigin = container.style.transformOrigin;
    container.style.transform = 'none';
    container.style.transformOrigin = '';

    // 리사이즈 핸들 임시 숨김
    const resizeHandles = container.querySelectorAll('.zone-resize-handle');
    resizeHandles.forEach(h => h.style.display = 'none');

    try {
      const state = Storage.load();
      const floor = state.floors.find(f => f.id === floorId);
      const floorName = floor ? floor.name : 'floor';

      const canvas = await html2canvas(container, {
        backgroundColor: '#ffffff',
        scale: 2,
        useCORS: true,
        logging: false
      });

      canvas.toBlob((blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `seating_${floorName}_${new Date().toISOString().slice(0, 10)}.png`;
        a.click();
        URL.revokeObjectURL(url);
      }, 'image/png');
    } catch (err) {
      console.error('Image export failed:', err);
      alert('이미지 내보내기에 실패했습니다.');
    } finally {
      // 줌 복원
      container.style.transform = originalTransform;
      container.style.transformOrigin = originalTransformOrigin;
      // 리사이즈 핸들 복원
      resizeHandles.forEach(h => h.style.display = '');
    }
  }

  function importJSON(e) {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';

    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const state = JSON.parse(ev.target.result);
        // Validate structure
        if (!state.floors || !state.people || !state.assignments) {
          throw new Error('Invalid format');
        }
        if (!state.seatZones) state.seatZones = [];
        if (!state.zones) state.zones = [];

        if (!confirm(`가져오기: ${state.floors.length}개 층, ${state.people.length}명\n현재 데이터를 덮어쓰시겠습니까?`)) {
          return;
        }

        Storage.save(state);
        App.reload();
        alert('가져오기 완료!');
      } catch (err) {
        console.error('Import error:', err);
        alert('올바른 JSON 파일이 아닙니다.');
      }
    };
    reader.readAsText(file);
  }

  function resetAll() {
    if (!confirm('모든 데이터를 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.')) return;
    if (!confirm('정말로 초기화하시겠습니까?')) return;

    Storage.clear();
    App.reload();
  }

  return { init };
})();
