// floor.js - 도면 임포트/렌더링/줌
const Floor = (() => {
  const MAX_WIDTH = 2000;
  let currentFloorId = null;
  let zoomLevel = 100;

  function init() {
    document.getElementById('addFloorBtn').addEventListener('click', () => {
      document.getElementById('floorFileInput').click();
    });
    document.getElementById('floorFileInput').addEventListener('change', handleFloorFile);
    document.getElementById('zoomIn').addEventListener('click', () => setZoom(zoomLevel + 20));
    document.getElementById('zoomOut').addEventListener('click', () => setZoom(zoomLevel - 20));
    document.getElementById('zoomFit').addEventListener('click', zoomToFit);
    document.getElementById('zoomLevel').textContent = '100%';
  }

  function handleFloorFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';

    const name = prompt('층 이름을 입력하세요:', file.name.replace(/\.[^.]+$/, ''));
    if (!name) return;

    if (file.type === 'application/pdf') {
      renderPDF(file, name);
    } else if (file.type.startsWith('image/')) {
      renderImage(file, name);
    } else {
      alert('PDF 또는 이미지 파일만 지원합니다.');
    }
  }

  function renderImage(file, name) {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const dataUrl = resizeImage(img);
        addFloor(name, dataUrl);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  async function renderPDF(file, name) {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      const page = await pdf.getPage(1);
      const viewport = page.getViewport({ scale: 2 });

      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');

      await page.render({ canvasContext: ctx, viewport }).promise;

      const img = new Image();
      img.onload = () => {
        const dataUrl = resizeImage(img);
        addFloor(name, dataUrl);
      };
      img.src = canvas.toDataURL('image/png');
    } catch (err) {
      console.error('PDF rendering failed:', err);
      alert('PDF 렌더링에 실패했습니다.');
    }
  }

  function resizeImage(img) {
    const canvas = document.createElement('canvas');
    let w = img.width;
    let h = img.height;
    if (w > MAX_WIDTH) {
      h = Math.round(h * (MAX_WIDTH / w));
      w = MAX_WIDTH;
    }
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/png', 0.8);
  }

  function addFloor(name, imageDataUrl) {
    const state = Storage.load();
    const id = 'floor_' + Date.now();
    state.floors.push({
      id,
      name,
      order: state.floors.length,
      imageDataUrl
    });
    Storage.save(state);
    renderFloorTabs();
    switchFloor(id);
  }

  // --- Tab drag reorder state ---
  let _dragTab = null;
  let _dragOverTab = null;

  function renderFloorTabs() {
    const state = Storage.load();
    const tabBar = document.getElementById('floorTabs');
    tabBar.innerHTML = '';

    state.floors.sort((a, b) => a.order - b.order).forEach(floor => {
      const tab = document.createElement('button');
      tab.className = 'floor-tab' + (floor.id === currentFloorId ? ' active' : '');
      tab.textContent = floor.name;
      tab.dataset.floorId = floor.id;
      tab.draggable = true;
      tab.addEventListener('click', () => switchFloor(floor.id));

      // Double-click to rename
      tab.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        _startTabRename(tab, floor.id);
      });

      // Right-click to delete
      tab.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (confirm(`"${floor.name}" 층을 삭제하시겠습니까?\n해당 층의 모든 배치가 해제됩니다.`)) {
          deleteFloor(floor.id);
        }
      });

      // Drag reorder
      tab.addEventListener('dragstart', (e) => {
        _dragTab = tab;
        tab.classList.add('tab-dragging');
        e.dataTransfer.effectAllowed = 'move';
      });
      tab.addEventListener('dragend', () => {
        tab.classList.remove('tab-dragging');
        document.querySelectorAll('.floor-tab').forEach(t => t.classList.remove('tab-drag-over'));
        _dragTab = null;
        _dragOverTab = null;
      });
      tab.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (_dragTab && _dragTab !== tab) {
          e.dataTransfer.dropEffect = 'move';
          tab.classList.add('tab-drag-over');
          _dragOverTab = tab;
        }
      });
      tab.addEventListener('dragleave', () => {
        tab.classList.remove('tab-drag-over');
      });
      tab.addEventListener('drop', (e) => {
        e.preventDefault();
        tab.classList.remove('tab-drag-over');
        if (!_dragTab || _dragTab === tab) return;
        _reorderTabs(_dragTab.dataset.floorId, tab.dataset.floorId);
      });

      tabBar.appendChild(tab);
    });

    if (state.floors.length === 0) {
      currentFloorId = null;
      document.getElementById('floorImage').style.display = 'none';
      document.getElementById('emptyFloorMsg').style.display = 'flex';
    }
  }

  function _startTabRename(tab, floorId) {
    const state = Storage.load();
    const floor = state.floors.find(f => f.id === floorId);
    if (!floor) return;

    const input = document.createElement('input');
    input.type = 'text';
    input.value = floor.name;
    input.className = 'tab-rename-input';
    tab.textContent = '';
    tab.appendChild(input);
    input.focus();
    input.select();

    const finish = () => {
      const newName = input.value.trim();
      if (newName && newName !== floor.name) {
        const st = Storage.load();
        const f = st.floors.find(fl => fl.id === floorId);
        if (f) {
          f.name = newName;
          Storage.save(st);
        }
      }
      renderFloorTabs();
      if (typeof People !== 'undefined') People.renderSidebar();
    };

    input.addEventListener('blur', finish);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
      if (e.key === 'Escape') { input.value = floor.name; input.blur(); }
    });
  }

  function _reorderTabs(fromId, toId) {
    const state = Storage.load();
    state.floors.sort((a, b) => a.order - b.order);
    const fromIdx = state.floors.findIndex(f => f.id === fromId);
    const toIdx = state.floors.findIndex(f => f.id === toId);
    if (fromIdx === -1 || toIdx === -1) return;

    const [moved] = state.floors.splice(fromIdx, 1);
    state.floors.splice(toIdx, 0, moved);
    state.floors.forEach((f, i) => f.order = i);
    Storage.save(state);
    renderFloorTabs();
  }

  function switchFloor(floorId) {
    const state = Storage.load();
    const floor = state.floors.find(f => f.id === floorId);
    if (!floor) return;

    currentFloorId = floorId;

    // 마지막 층 기억
    state.lastFloorId = floorId;
    Storage.save(state);

    // Update tabs
    document.querySelectorAll('.floor-tab').forEach(t => {
      t.classList.toggle('active', t.dataset.floorId === floorId);
    });

    // Show image
    const img = document.getElementById('floorImage');
    img.src = floor.imageDataUrl;
    img.style.display = 'block';
    document.getElementById('emptyFloorMsg').style.display = 'none';

    // 이미지 로드 후 줌 적용
    img.onload = () => {
      const savedZoom = state.zoomLevel;
      if (savedZoom) {
        setZoom(savedZoom, false);
      } else {
        zoomToFit(); // 저장된 줌 없으면 자동 맞춤
      }
      if (typeof Drag !== 'undefined') {
        Drag.renderMarkers();
      }
    };

    // 이미 로드된 이미지 (캐시)
    if (img.complete && img.naturalWidth) {
      img.onload();
    }
  }

  function deleteFloor(floorId) {
    const state = Storage.load();
    state.floors = state.floors.filter(f => f.id !== floorId);
    state.assignments = state.assignments.filter(a => a.floorId !== floorId);
    state.seatZones = state.seatZones.filter(z => z.floorId !== floorId);
    Storage.save(state);

    if (currentFloorId === floorId) {
      currentFloorId = state.floors.length > 0 ? state.floors[0].id : null;
    }
    renderFloorTabs();
    if (currentFloorId) switchFloor(currentFloorId);
    if (typeof People !== 'undefined') People.renderSidebar();
  }

  function zoomToFit() {
    const img = document.getElementById('floorImage');
    const viewport = document.querySelector('.floor-viewport');
    if (!img || !viewport || !img.naturalWidth) { setZoom(100); return; }

    const vw = viewport.clientWidth - 20; // 여백
    const vh = viewport.clientHeight - 20;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;

    const fitZoom = Math.min(vw / iw, vh / ih) * 100;
    setZoom(Math.round(fitZoom));
  }

  function setZoom(level, save) {
    zoomLevel = Math.max(20, Math.min(300, level));
    document.getElementById('zoomLevel').textContent = zoomLevel + '%';
    const container = document.getElementById('floorContainer');
    container.style.transform = `scale(${zoomLevel / 100})`;
    container.style.transformOrigin = 'top left';
    // 줌 레벨 저장 (전체 공통)
    if (save !== false) {
      const state = Storage.load();
      state.zoomLevel = zoomLevel;
      Storage.save(state);
    }
  }

  function getCurrentFloorId() {
    return currentFloorId;
  }

  function getZoomLevel() {
    return zoomLevel;
  }

  return { init, renderFloorTabs, switchFloor, getCurrentFloorId, getZoomLevel, setZoom, zoomToFit };
})();
