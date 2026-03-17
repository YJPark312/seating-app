// app.js - 앱 초기화, 이벤트 연결
const App = (() => {
  async function init() {
    await Storage.initialize();

    Floor.init();
    People.init();
    Drag.init();
    Export.init();

    const state = Storage.load();
    Floor.renderFloorTabs();
    People.renderSidebar();

    if (state.floors.length > 0) {
      const lastFloor = state.lastFloorId && state.floors.find(f => f.id === state.lastFloorId)
        ? state.lastFloorId : state.floors[0].id;
      Floor.switchFloor(lastFloor);
    }

    updateUsage();

    // 인원 배치 패널 토글
    document.getElementById('placementToggle').addEventListener('click', () => {
      const panel = document.getElementById('placementPanel');
      panel.classList.toggle('collapsed');
    });
  }

  async function reload() {
    await Storage.initialize();
    Floor.renderFloorTabs();
    People.renderSidebar();
    Drag.renderMarkers();

    const state = Storage.load();
    if (state.floors.length > 0) {
      const lastFloor = state.lastFloorId && state.floors.find(f => f.id === state.lastFloorId)
        ? state.lastFloorId : state.floors[0].id;
      Floor.switchFloor(lastFloor);
    }
    updateUsage();
  }

  function updateUsage() {
    const mb = Storage.getUsageMB();
    const el = document.getElementById('storageUsage');
    if (el) {
      el.textContent = `저장: ${mb.toFixed(1)}MB`;
      el.style.color = mb > 80 ? '#e74c3c' : '#888';
    }
  }

  return { init, reload };
})();

document.addEventListener('DOMContentLoaded', () => App.init());
