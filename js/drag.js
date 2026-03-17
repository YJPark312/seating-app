// drag.js - 영역 박스 기반 배치, 드래그, 겹침 방지
const Drag = (() => {
  const BASE_MARKER_W = 70;
  const BASE_MARKER_H = 32;
  let markerScale = 1.0;

  // 영역 배치 모드
  let areaMode = false;
  let areaStart = null;
  let areaDrawing = false;

  // 다중 선택 (자유 핀용)
  let selectedIds = new Set();
  let selectDragging = false;
  let selectStart = null;

  // 영역에 인원 추가 모달용
  let _addToZoneId = null;

  function init() {
    const dropZone = document.getElementById('floorContainer');
    dropZone.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; });
    dropZone.addEventListener('drop', handleDrop);

    document.getElementById('areaAssignBtn').addEventListener('click', toggleAreaMode);

    const viewport = document.querySelector('.floor-viewport');
    viewport.addEventListener('mousedown', onViewportMouseDown);
    document.addEventListener('mousemove', onViewportMouseMove);
    document.addEventListener('mouseup', onViewportMouseUp);
    viewport.addEventListener('selectstart', (e) => e.preventDefault());

    document.getElementById('teamModalCancel').addEventListener('click', closeGroupModal);

    // 핀 크기 슬라이더 (저장)
    const savedPin = Storage.load().pinScale;
    if (savedPin) {
      markerScale = savedPin / 100;
      document.getElementById('markerSizeSlider').value = savedPin;
      document.getElementById('markerSizeLabel').textContent = savedPin + '%';
    }
    document.getElementById('markerSizeSlider').addEventListener('input', (e) => {
      markerScale = parseInt(e.target.value) / 100;
      document.getElementById('markerSizeLabel').textContent = e.target.value + '%';
      const st = Storage.load();
      st.pinScale = parseInt(e.target.value);
      Storage.save(st);
      renderMarkers();
    });

    // 재정렬 버튼
    document.getElementById('rearrangeBtn').addEventListener('click', rearrangeCurrentFloor);

    // Shift 키로 영역 배치 토글
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Shift' && !e.repeat && !e.target.matches('input, textarea, select')) {
        toggleAreaMode();
      }
    });

    // 영역에 인원 추가 모달
    document.getElementById('addToZoneCancel').addEventListener('click', closeAddToZoneModal);
    document.getElementById('addToZoneConfirm').addEventListener('click', () => {
      if (_addToZoneConfirmFn) _addToZoneConfirmFn();
    });
  }

  let _addToZoneConfirmFn = null;

  function setConfirmFn(fn) {
    _addToZoneConfirmFn = fn;
  }

  // ══════════════════════════════════════
  // 영역 박스 (Zone) 관리
  // ══════════════════════════════════════

  // 프로젝트 영역 생성 → 인원 선택 모달
  let _pendingZone = null;

  function createZone(groupValue, floorId, xPct, yPct, widthPct) {
    const state = Storage.load();
    const assignedIds = new Set(state.assignments.map(a => a.personId));
    const matchPeople = state.people.filter(p =>
      !assignedIds.has(p.id) && p.project === groupValue
    );
    if (matchPeople.length === 0) { alert('배치할 미배정 인원이 없습니다.'); return; }

    _pendingZone = { groupValue, floorId, x: xPct, y: yPct, width: widthPct };
    showZonePeopleSelector(groupValue, matchPeople);
  }

  function showZonePeopleSelector(project, people) {
    const projColor = People.getProjectColor(project);
    document.getElementById('addToZoneTitle').textContent = `${project} - 배치할 인원 선택`;

    const list = document.getElementById('addToZoneList');
    list.innerHTML = '';

    // 전체 선택 / 전체 해제
    const controls = document.createElement('div');
    controls.className = 'zone-select-controls';
    const selectAllBtn = document.createElement('button');
    selectAllBtn.className = 'zone-select-btn';
    selectAllBtn.textContent = '전체 선택';
    selectAllBtn.addEventListener('click', () => {
      list.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = true);
    });
    const deselectAllBtn = document.createElement('button');
    deselectAllBtn.className = 'zone-select-btn';
    deselectAllBtn.textContent = '전체 해제';
    deselectAllBtn.addEventListener('click', () => {
      list.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false);
    });
    controls.appendChild(selectAllBtn);
    controls.appendChild(deselectAllBtn);
    list.appendChild(controls);

    // 업체별 그룹
    const byCompany = {};
    people.forEach(p => {
      const c = p.company || '미지정';
      if (!byCompany[c]) byCompany[c] = [];
      byCompany[c].push(p);
    });

    Object.keys(byCompany).sort().forEach(company => {
      const compPeople = byCompany[company].sort((a, b) => a.name.localeCompare(b.name));
      const compColor = People.getGroupColor(company);

      // 업체 헤더 (체크하면 업체 전체 선택/해제)
      const compHeader = document.createElement('label');
      compHeader.className = 'zone-selector-company';

      const compCb = document.createElement('input');
      compCb.type = 'checkbox';
      compCb.checked = true;
      compCb.dataset.company = company;
      compCb.addEventListener('change', () => {
        // 하위 개인 체크박스 연동
        const personCbs = list.querySelectorAll(`input[data-person-company="${CSS.escape(company)}"]`);
        personCbs.forEach(cb => cb.checked = compCb.checked);
      });

      const colorDot = document.createElement('span');
      colorDot.className = 'proj-color-dot';
      colorDot.style.background = compColor;

      const nameSpan = document.createElement('span');
      nameSpan.className = 'zone-selector-company-name';
      nameSpan.textContent = `${company} (${compPeople.length}명)`;

      // 접기/펼치기 토글
      const toggleIcon = document.createElement('span');
      toggleIcon.className = 'zone-selector-toggle';
      toggleIcon.textContent = '▶';

      compHeader.appendChild(compCb);
      compHeader.appendChild(colorDot);
      compHeader.appendChild(nameSpan);
      compHeader.appendChild(toggleIcon);

      list.appendChild(compHeader);

      // 개인 목록 (기본 접힘)
      const personList = document.createElement('div');
      personList.className = 'zone-selector-people';
      personList.style.display = 'none';

      compPeople.forEach(p => {
        const item = document.createElement('label');
        item.className = 'zone-selector-person';

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = true;
        cb.value = p.id;
        cb.dataset.personCompany = company;
        cb.addEventListener('change', () => {
          const personCbs = personList.querySelectorAll(`input[data-person-company="${CSS.escape(company)}"]`);
          const allChecked = [...personCbs].every(c => c.checked);
          const anyChecked = [...personCbs].some(c => c.checked);
          compCb.checked = allChecked;
          compCb.indeterminate = !allChecked && anyChecked;
        });

        const posText = p.position ? ` (${p.position})` : '';
        const nameEl = document.createElement('span');
        nameEl.textContent = `${p.name}${posText}`;

        item.appendChild(cb);
        item.appendChild(nameEl);
        personList.appendChild(item);
      });

      list.appendChild(personList);

      // 헤더 클릭 → 접기/펼치기 (체크박스 클릭은 제외)
      compHeader.addEventListener('click', (e) => {
        if (e.target === compCb) return;
        const isHidden = personList.style.display === 'none';
        personList.style.display = isHidden ? 'block' : 'none';
        toggleIcon.textContent = isHidden ? '▼' : '▶';
      });
    });

    _addToZoneConfirmFn = () => {
      if (!_pendingZone) return;
      const checked = list.querySelectorAll('input[type="checkbox"][value]:checked');
      if (checked.length === 0) { alert('배치할 인원을 선택해주세요.'); return; }

      const state = Storage.load();
      if (!state.zones) state.zones = [];

      const zoneId = 'zone_' + Date.now();
      const zone = {
        id: zoneId, floorId: _pendingZone.floorId, groupType: 'project',
        groupValue: _pendingZone.groupValue,
        x: _pendingZone.x, y: _pendingZone.y, width: _pendingZone.width
      };
      state.zones.push(zone);

      checked.forEach(cb => {
        state.assignments.push({ personId: cb.value, floorId: _pendingZone.floorId, zoneId });
      });

      Storage.save(state);
      _pendingZone = null;
      closeAddToZoneModal();
      renderMarkers();
      People.renderSidebar(document.getElementById('searchInput').value.trim());
    };

    document.getElementById('addToZoneModal').style.display = 'flex';
  }

  function deleteZone(zoneId) {
    const state = Storage.load();
    state.zones = (state.zones || []).filter(z => z.id !== zoneId);
    state.assignments = state.assignments.filter(a => a.zoneId !== zoneId);
    Storage.save(state);
    renderMarkers();
    People.renderSidebar(document.getElementById('searchInput').value.trim());
  }

  function addPersonToZone(personId, zoneId) {
    const state = Storage.load();
    if (state.assignments.find(a => a.personId === personId)) return;
    const zone = (state.zones || []).find(z => z.id === zoneId);
    if (!zone) return;

    state.assignments.push({ personId, floorId: zone.floorId, zoneId });
    Storage.save(state);
    renderMarkers();
    People.renderSidebar(document.getElementById('searchInput').value.trim());
  }

  function estimateZoneHeightPct(numPeople, zoneWidthPct) {
    const img = document.getElementById('floorImage');
    const cw = img.clientWidth || 800;
    const ch = img.clientHeight || 600;
    const mw = BASE_MARKER_W * markerScale;
    const mh = BASE_MARKER_H * markerScale;
    const gap = 3;
    const headerH = 24;
    const pad = 4;

    const zonePx = (zoneWidthPct / 100) * cw;
    const cols = Math.max(1, Math.floor((zonePx - pad * 2 + gap) / (mw + gap)));
    const rows = Math.ceil(numPeople / cols);
    const totalH = headerH + pad * 2 + rows * (mh + gap) - gap;
    return (totalH / ch) * 100;
  }

  function checkZoneOverlap(state, floorId, x, y, w, h, excludeZoneId) {
    return (state.zones || []).some(z => {
      if (z.floorId !== floorId) return false;
      if (z.id === excludeZoneId) return false;
      const zh = getRenderedZoneHeight(z, state) || estimateZoneHeightPct(
        state.assignments.filter(a => a.zoneId === z.id).length, z.width
      );
      return !(x + w <= z.x || x >= z.x + z.width ||
               y + h <= z.y || y >= z.y + zh);
    });
  }

  function getRenderedZoneHeight(zone, state) {
    const el = document.querySelector(`.zone-box[data-zone-id="${zone.id}"]`);
    if (!el) return null;
    const img = document.getElementById('floorImage');
    const ch = img.clientHeight || 600;
    return (el.getBoundingClientRect().height / (Floor.getZoomLevel() / 100)) / ch * 100;
  }

  // ══════════════════════════════════════
  // 영역에 인원 추가 모달
  // ══════════════════════════════════════

  function showAddToZoneModal(zoneId) {
    const state = Storage.load();
    const zone = (state.zones || []).find(z => z.id === zoneId);
    if (!zone) return;

    _addToZoneId = zoneId;
    const assignedIds = new Set(state.assignments.map(a => a.personId));
    const unassigned = state.people.filter(p => !assignedIds.has(p.id));

    if (unassigned.length === 0) { alert('추가할 미배정 인원이 없습니다.'); return; }

    document.getElementById('addToZoneTitle').textContent = `${zone.groupValue} - 인원 추가`;

    const list = document.getElementById('addToZoneList');
    list.innerHTML = '';

    // 전체 선택 / 전체 해제
    const controls = document.createElement('div');
    controls.className = 'zone-select-controls';
    const selectAllBtn = document.createElement('button');
    selectAllBtn.className = 'zone-select-btn';
    selectAllBtn.textContent = '전체 선택';
    selectAllBtn.addEventListener('click', () => {
      list.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = true);
    });
    const deselectAllBtn = document.createElement('button');
    deselectAllBtn.className = 'zone-select-btn';
    deselectAllBtn.textContent = '전체 해제';
    deselectAllBtn.addEventListener('click', () => {
      list.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.checked = false; cb.indeterminate = false; });
    });
    controls.appendChild(selectAllBtn);
    controls.appendChild(deselectAllBtn);
    list.appendChild(controls);

    // 같은 프로젝트 우선, 나머지 아래
    const matching = unassigned.filter(p => p.project === zone.groupValue);
    const others = unassigned.filter(p => p.project !== zone.groupValue);

    [
      { label: `같은 프로젝트 (${matching.length}명)`, people: matching },
      ...(others.length > 0 ? [{ label: `다른 프로젝트 (${others.length}명)`, people: others }] : [])
    ].forEach(section => {
      if (section.people.length === 0) return;

      const divider = document.createElement('div');
      divider.className = 'add-zone-divider';
      divider.textContent = section.label;
      list.appendChild(divider);

      // 업체별 그룹
      const byComp = {};
      section.people.forEach(p => {
        const c = p.company || '미지정';
        if (!byComp[c]) byComp[c] = [];
        byComp[c].push(p);
      });

      Object.keys(byComp).sort().forEach(company => {
        const compPeople = byComp[company].sort((a, b) => a.name.localeCompare(b.name));
        const compColor = People.getGroupColor(company);

        const compHeader = document.createElement('label');
        compHeader.className = 'zone-selector-company';
        const compCb = document.createElement('input');
        compCb.type = 'checkbox';
        compCb.dataset.company = company;
        compCb.addEventListener('change', () => {
          list.querySelectorAll(`input[data-person-company="${CSS.escape(company)}"]`)
            .forEach(cb => cb.checked = compCb.checked);
        });
        const dot = document.createElement('span');
        dot.className = 'proj-color-dot';
        dot.style.background = compColor;
        const name = document.createElement('span');
        name.className = 'zone-selector-company-name';
        name.textContent = `${company} (${compPeople.length}명)`;
        const toggleIcon = document.createElement('span');
        toggleIcon.className = 'zone-selector-toggle';
        toggleIcon.textContent = '▶';

        compHeader.appendChild(compCb);
        compHeader.appendChild(dot);
        compHeader.appendChild(name);
        compHeader.appendChild(toggleIcon);
        list.appendChild(compHeader);

        const personList = document.createElement('div');
        personList.className = 'zone-selector-people';
        personList.style.display = 'none';

        compPeople.forEach(p => {
          const item = document.createElement('label');
          item.className = 'zone-selector-person';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.value = p.id;
          cb.dataset.personCompany = company;
          cb.addEventListener('change', () => {
            const cbs = personList.querySelectorAll(`input[data-person-company="${CSS.escape(company)}"]`);
            const all = [...cbs].every(c => c.checked);
            const any = [...cbs].some(c => c.checked);
            compCb.checked = all;
            compCb.indeterminate = !all && any;
          });
          const posText = p.position ? ` (${p.position})` : '';
          const nameEl = document.createElement('span');
          nameEl.textContent = `${p.name}${posText}`;
          item.appendChild(cb);
          item.appendChild(nameEl);
          personList.appendChild(item);
        });

        list.appendChild(personList);

        compHeader.addEventListener('click', (e) => {
          if (e.target === compCb) return;
          const isHidden = personList.style.display === 'none';
          personList.style.display = isHidden ? 'block' : 'none';
          toggleIcon.textContent = isHidden ? '▼' : '▶';
        });
      });
    });

    _addToZoneConfirmFn = () => {
      if (!_addToZoneId) return;
      const checked = list.querySelectorAll('input[type="checkbox"][value]:checked');
      if (checked.length === 0) { alert('추가할 인원을 선택해주세요.'); return; }

      const state = Storage.load();
      const zone = (state.zones || []).find(z => z.id === _addToZoneId);
      if (!zone) return;

      checked.forEach(cb => {
        if (!state.assignments.find(a => a.personId === cb.value)) {
          state.assignments.push({ personId: cb.value, floorId: zone.floorId, zoneId: _addToZoneId });
        }
      });

      Storage.save(state);
      closeAddToZoneModal();
      renderMarkers();
      People.renderSidebar(document.getElementById('searchInput').value.trim());
    };

    document.getElementById('addToZoneModal').style.display = 'flex';
  }

  function closeAddToZoneModal() {
    document.getElementById('addToZoneModal').style.display = 'none';
    _addToZoneId = null;
  }


  // ══════════════════════════════════════
  // 범례
  // ══════════════════════════════════════

  function renderLegend(state, floorId) {
    let legend = document.getElementById('floorLegend');
    if (!legend) {
      legend = document.createElement('div');
      legend.id = 'floorLegend';
      document.querySelector('.floor-viewport').appendChild(legend);
    }

    const zones = (state.zones || []).filter(z => z.floorId === floorId);
    if (zones.length === 0) { legend.style.display = 'none'; return; }

    legend.style.display = 'block';
    let html = '<div class="legend-title">범례</div>';

    // 프로젝트
    zones.forEach(z => {
      const pColor = People.getProjectColor(z.groupValue);
      const people = state.assignments.filter(a => a.zoneId === z.id)
        .map(a => state.people.find(p => p.id === a.personId)).filter(Boolean);
      html += `<div class="legend-item"><span class="legend-dot" style="background:${pColor}"></span>
        <span class="legend-label">${z.groupValue}</span><span class="legend-count">${people.length}명</span></div>`;
    });

    // 업체 색상
    const allCompanies = new Set();
    state.assignments.filter(a => zones.some(z => z.id === a.zoneId))
      .forEach(a => { const p = state.people.find(p => p.id === a.personId); if (p) allCompanies.add(p.company || '미지정'); });

    if (allCompanies.size > 0) {
      html += '<div class="legend-divider"></div>';
      [...allCompanies].sort().forEach(c => {
        html += `<div class="legend-item"><span class="legend-dot" style="background:${People.getGroupColor(c)}"></span>
          <span class="legend-label">${c}</span></div>`;
      });
    }

    legend.innerHTML = html;
  }

  // ══════════════════════════════════════
  // 렌더링
  // ══════════════════════════════════════

  // ══════════════════════════════════════
  // 박스 컨트롤 버튼 (잠금 + 닫기)
  // ══════════════════════════════════════

  function addBoxControls(box, opts) {
    // opts: { locked, onToggleLock, onClose }
    const controls = document.createElement('div');
    controls.className = 'box-controls';

    const lockBtn = document.createElement('button');
    lockBtn.className = 'box-ctrl-btn';
    lockBtn.textContent = opts.locked ? '🔒' : '🔓';
    lockBtn.title = opts.locked ? '잠금 해제' : '고정';
    lockBtn.addEventListener('click', (e) => { e.stopPropagation(); opts.onToggleLock(); });
    controls.appendChild(lockBtn);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'box-ctrl-btn box-ctrl-close';
    closeBtn.textContent = '✕';
    closeBtn.title = '삭제';
    closeBtn.addEventListener('click', (e) => { e.stopPropagation(); opts.onClose(); });
    controls.appendChild(closeBtn);

    box.appendChild(controls);
    if (opts.locked) box.classList.add('zone-locked');
  }

  function toggleZoneLock(zoneId) {
    const state = Storage.load();
    const zone = (state.zones || []).find(z => z.id === zoneId);
    if (!zone) return;
    zone.locked = !zone.locked;
    Storage.save(state);
    renderMarkers();
  }

  function toggleFreePinLock(personId) {
    const state = Storage.load();
    const a = state.assignments.find(a => a.personId === personId && !a.zoneId);
    if (!a) return;
    a.locked = !a.locked;
    Storage.save(state);
    renderMarkers();
  }

  function createZonePin(p, zone, mw, mh, teamFs, nameFs, bgColor) {
    const pin = document.createElement('div');
    pin.className = 'seat-marker zone-pin';
    pin.dataset.personId = p.id;
    pin.style.backgroundColor = bgColor;
    pin.style.width = mw + 'px';
    pin.style.height = Math.round(mh * 1.3) + 'px';

    const posText = p.position ? `${p.position}` : '';
    pin.innerHTML = `
      <span class="marker-company" style="font-size:${Math.round(nameFs * 0.9)}px">${p.company || ''}</span>
      <span class="marker-name" style="font-size:${teamFs}px">${p.name}</span>
      <span class="marker-position" style="font-size:${Math.round(nameFs * 0.9)}px">${posText}</span>
    `;

    // 클릭 → 상세보기
    pin.addEventListener('click', (e) => {
      e.stopPropagation();
      People.showPersonDetail(p.id);
    });

    pin.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      People.showContextMenu(e.pageX, e.pageY, [
        { label: `"${p.name}" 배정 해제`, action: () => removeFromZone(p.id, zone.id) },
        { label: '인원 추가', action: () => showAddToZoneModal(zone.id) },
        { label: `"${zone.groupValue}" 영역 삭제 + 전체 해제`, action: () => deleteZone(zone.id) }
      ]);
    });

    return pin;
  }

  function renderMarkers() {
    const floorId = Floor.getCurrentFloorId();
    const container = document.getElementById('markerLayer');
    container.innerHTML = '';
    if (!floorId) return;

    const state = Storage.load();
    if (!state.zones) state.zones = [];

    // 도면 크기에 비례한 핀 크기 자동 조절
    const img = document.getElementById('floorImage');
    const imgW = img.naturalWidth || 1000;
    const autoScale = Math.max(0.5, Math.min(2.0, imgW / 1200)); // 1200px 기준
    const effectiveScale = markerScale * autoScale;

    const mw = Math.round(BASE_MARKER_W * effectiveScale);
    const mh = Math.round(BASE_MARKER_H * effectiveScale);
    const teamFs = Math.round(11 * effectiveScale);
    const nameFs = Math.round(8 * effectiveScale);

    // ── 프로젝트 박스 (업체별 서브그룹 포함) ──
    state.zones.filter(z => z.floorId === floorId).forEach(zone => {
      const people = state.assignments
        .filter(a => a.zoneId === zone.id)
        .map(a => state.people.find(p => p.id === a.personId))
        .filter(Boolean);

      const projColor = People.getProjectColor(zone.groupValue);

      const box = document.createElement('div');
      box.className = 'zone-box zone-project';
      box.dataset.zoneId = zone.id;
      box.style.left = zone.x + '%';
      box.style.top = zone.y + '%';
      box.style.width = zone.width + '%';
      if (zone.height) { box.style.height = zone.height + '%'; box.style.overflow = 'auto'; }
      box.style.borderColor = projColor;

      // 드롭 대상
      box.addEventListener('dragover', (e) => {
        if (areaMode) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        box.classList.add('zone-drop-target');
      });
      box.addEventListener('dragleave', (e) => {
        if (!box.contains(e.relatedTarget)) box.classList.remove('zone-drop-target');
      });
      box.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        box.classList.remove('zone-drop-target');
        handleZoneDrop(e, zone.id);
      });

      // 헤더
      const header = document.createElement('div');
      header.className = 'zone-header';
      header.style.background = projColor;
      header.innerHTML = `<span class="zone-title">${zone.groupValue} (${people.length}명)</span>`;
      header.addEventListener('mousedown', (e) => {
        if (zone.locked) return;
        startZoneDrag(e, zone.id);
      });
      box.appendChild(header);

      // 컨트롤 버튼
      addBoxControls(box, {
        locked: zone.locked,
        onToggleLock: () => toggleZoneLock(zone.id),
        onClose: () => deleteZone(zone.id)
      });

      // 콘텐츠: 핀 나열
      const content = document.createElement('div');
      content.className = 'zone-content';
      content.style.gap = '3px';
      content.style.padding = '4px';

      people.sort((a, b) => (a.company || '').localeCompare(b.company) || a.name.localeCompare(b.name))
        .forEach(p => {
          const pin = createZonePin(p, zone, mw, mh, teamFs, nameFs, People.getGroupColor(p.company));
          content.appendChild(pin);
        });

      box.appendChild(content);

      // 리사이즈 (잠금 시 숨김)
      if (!zone.locked) {
        ['right', 'bottom', 'corner'].forEach(mode => {
          const cls = mode === 'right' ? 'zone-resize-r' : mode === 'bottom' ? 'zone-resize-b' : 'zone-resize-br';
          const h = document.createElement('div');
          h.className = 'zone-resize-handle ' + cls;
          h.addEventListener('mousedown', (e) => startZoneResize(e, zone.id, mode));
          box.appendChild(h);
        });
      }

      container.appendChild(box);
    });

    // ── 자유 핀 렌더링 ──
    state.assignments
      .filter(a => a.floorId === floorId && !a.zoneId)
      .forEach(assignment => {
        const person = state.people.find(p => p.id === assignment.personId);
        if (!person) return;

        const marker = document.createElement('div');
        marker.className = 'seat-marker free-pin';
        if (selectedIds.has(person.id)) marker.classList.add('marker-selected');
        marker.dataset.personId = person.id;
        marker.style.left = assignment.x + '%';
        marker.style.top = assignment.y + '%';
        marker.style.backgroundColor = People.getGroupColor(person.company);
        marker.style.width = mw + 'px';
        marker.style.height = Math.round(mh * 1.3) + 'px';

        const posText = person.position ? `${person.position}` : '';
        marker.innerHTML = `
          <span class="marker-company" style="font-size:${Math.round(nameFs * 0.9)}px">${person.company || ''}</span>
          <span class="marker-name" style="font-size:${teamFs}px">${person.name}</span>
          <span class="marker-position" style="font-size:${Math.round(nameFs * 0.9)}px">${posText}</span>
        `;

        marker.addEventListener('dragstart', (e) => e.preventDefault());
        // 클릭 → 상세보기 (드래그와 구분: mousedown→mouseup 거리 짧으면 클릭)
        let _pinClickOk = false;
        marker.addEventListener('mousedown', () => { _pinClickOk = true; });
        marker.addEventListener('mousemove', () => { _pinClickOk = false; });
        marker.addEventListener('mouseup', () => {
          if (_pinClickOk) People.showPersonDetail(person.id);
        });
        if (!assignment.locked) {
          marker.addEventListener('mousedown', (e) => onFreePinMouseDown(e, person.id));
        } else {
          marker.classList.add('zone-locked');
        }
        marker.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const items = [
            { label: assignment.locked ? '잠금 해제' : '고정', action: () => toggleFreePinLock(person.id) },
            { label: '배정 해제', action: () => unassignPerson(person.id) },
            { label: `"${person.company}" 전체 해제`, action: () => unassignGroup('company', person.company) }
          ];
          if (selectedIds.size > 1 && selectedIds.has(person.id)) {
            items.unshift({ label: `선택된 ${selectedIds.size}명 해제`, action: () => unassignSelected() });
          }
          People.showContextMenu(e.pageX, e.pageY, items);
        });

        container.appendChild(marker);
      });

    // 범례 렌더링
    renderLegend(state, floorId);
  }

  // ══════════════════════════════════════
  // 영역 박스 드래그
  // ══════════════════════════════════════

  function startZoneDrag(e, zoneId) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const state = Storage.load();
    const zone = (state.zones || []).find(z => z.id === zoneId);
    if (!zone) return;

    const origX = zone.x;
    const origY = zone.y;
    const startMx = e.clientX;
    const startMy = e.clientY;
    const boxEl = document.querySelector(`.zone-box[data-zone-id="${zoneId}"]`);
    if (boxEl) boxEl.classList.add('zone-dragging');

    const onMove = (ev) => {
      ev.preventDefault();
      const containerRect = getContainerRect();
      const dx = (ev.clientX - startMx) / containerRect.zoom;
      const dy = (ev.clientY - startMy) / containerRect.zoom;
      const dxPct = (dx / containerRect.width) * 100;
      const dyPct = (dy / containerRect.height) * 100;

      let nx = Math.max(0, Math.min(100 - zone.width, origX + dxPct));
      let ny = Math.max(0, origY + dyPct);

      if (boxEl) {
        boxEl.style.left = nx + '%';
        boxEl.style.top = ny + '%';
        const estH = zone.height || estimateZoneHeightPct(
          state.assignments.filter(a => a.zoneId === zoneId).length, zone.width
        );
        boxEl.classList.toggle('zone-overlap', checkZoneOverlap(state, zone.floorId, nx, ny, zone.width, estH, zoneId));
      }
    };

    const onUp = (ev) => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      if (boxEl) { boxEl.classList.remove('zone-dragging'); boxEl.classList.remove('zone-overlap'); }

      const containerRect = getContainerRect();
      const dx = (ev.clientX - startMx) / containerRect.zoom;
      const dy = (ev.clientY - startMy) / containerRect.zoom;
      let nx = Math.max(0, Math.min(100 - zone.width, origX + (dx / containerRect.width) * 100));
      let ny = Math.max(0, origY + (dy / containerRect.height) * 100);

      const freshState = Storage.load();
      const z = (freshState.zones || []).find(z => z.id === zoneId);
      if (!z) return;

      const estH = z.height || estimateZoneHeightPct(
        freshState.assignments.filter(a => a.zoneId === zoneId).length, z.width
      );
      if (checkZoneOverlap(freshState, z.floorId, nx, ny, z.width, estH, zoneId)) {
        showOverlapWarning();
        renderMarkers();
        return;
      }

      z.x = nx;
      z.y = ny;
      Storage.save(freshState);
      renderMarkers();
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  function startZoneResize(e, zoneId, mode) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const state = Storage.load();
    const zone = (state.zones || []).find(z => z.id === zoneId);
    if (!zone) return;

    const boxEl = document.querySelector(`.zone-box[data-zone-id="${zoneId}"]`);
    const origW = zone.width;
    const origH = zone.height || (() => {
      if (!boxEl) return 10;
      const img = document.getElementById('floorImage');
      const ch = img.clientHeight || 600;
      return (boxEl.getBoundingClientRect().height / (Floor.getZoomLevel() / 100)) / ch * 100;
    })();
    const startMx = e.clientX;
    const startMy = e.clientY;

    const onMove = (ev) => {
      ev.preventDefault();
      const cr = getContainerRect();
      const dx = (ev.clientX - startMx) / cr.zoom;
      const dy = (ev.clientY - startMy) / cr.zoom;

      if (boxEl) {
        if (mode === 'right' || mode === 'corner') {
          boxEl.style.width = Math.max(5, Math.min(100 - zone.x, origW + (dx / cr.width) * 100)) + '%';
        }
        if (mode === 'bottom' || mode === 'corner') {
          boxEl.style.height = Math.max(3, origH + (dy / cr.height) * 100) + '%';
          boxEl.style.overflow = 'hidden';
        }
      }
    };

    const onUp = (ev) => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);

      const cr = getContainerRect();
      const dx = (ev.clientX - startMx) / cr.zoom;
      const dy = (ev.clientY - startMy) / cr.zoom;
      const dxPct = (dx / cr.width) * 100;
      const dyPct = (dy / cr.height) * 100;

      const freshState = Storage.load();
      const z = (freshState.zones || []).find(z => z.id === zoneId);
      if (!z) return;

      let nw = (mode === 'right' || mode === 'corner') ? Math.max(5, Math.min(100 - z.x, origW + dxPct)) : z.width;
      let nh = (mode === 'bottom' || mode === 'corner') ? Math.max(3, origH + dyPct) : null;

      const checkH = nh || estimateZoneHeightPct(
        freshState.assignments.filter(a => a.zoneId === zoneId).length, nw
      );
      if (checkZoneOverlap(freshState, z.floorId, z.x, z.y, nw, checkH, zoneId)) {
        showOverlapWarning();
        renderMarkers();
        return;
      }

      z.width = nw;
      if (nh !== null) z.height = nh;
      Storage.save(freshState);
      renderMarkers();
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  function removeFromZone(personId, zoneId) {
    const state = Storage.load();
    state.assignments = state.assignments.filter(a => !(a.personId === personId && a.zoneId === zoneId));
    const remaining = state.assignments.filter(a => a.zoneId === zoneId);
    if (remaining.length === 0) {
      state.zones = (state.zones || []).filter(z => z.id !== zoneId);
    }
    Storage.save(state);
    renderMarkers();
    People.renderSidebar(document.getElementById('searchInput').value.trim());
  }


  // ══════════════════════════════════════
  // 재정렬
  // ══════════════════════════════════════

  function rearrangeCurrentFloor() {
    const floorId = Floor.getCurrentFloorId();
    if (!floorId) return;

    const state = Storage.load();
    if (!state.zones) state.zones = [];
    const zones = state.zones.filter(z => z.floorId === floorId);
    if (zones.length === 0) { alert('현재 층에 영역이 없습니다.'); return; }

    zones.sort((a, b) => a.y - b.y || a.x - b.x);

    const placed = [];
    zones.forEach(zone => {
      const numPeople = state.assignments.filter(a => a.zoneId === zone.id).length;
      const h = estimateZoneHeightPct(numPeople, zone.width);
      let ny = zone.y;
      let tries = 0;
      while (tries < 200) {
        const overlaps = placed.some(p =>
          !(zone.x + zone.width <= p.x || zone.x >= p.x + p.w ||
            ny + h <= p.y || ny >= p.y + p.h)
        );
        if (!overlaps) break;
        ny += 1;
        tries++;
      }
      zone.y = Math.max(0, ny);
      placed.push({ x: zone.x, y: zone.y, w: zone.width, h });
    });

    Storage.save(state);
    renderMarkers();
  }

  // ══════════════════════════════════════
  // Viewport 이벤트
  // ══════════════════════════════════════

  function toggleAreaMode() {
    areaMode = !areaMode;
    const btn = document.getElementById('areaAssignBtn');
    btn.classList.toggle('btn-active', areaMode);
    btn.textContent = areaMode ? '영역 배치 (ON)' : '영역 배치';
    document.querySelector('.floor-viewport').style.cursor = areaMode ? 'crosshair' : '';
    if (!areaMode) hideSelectionRect();
  }

  function onViewportMouseDown(e) {
    if (e.button !== 0) return;
    if (e.target.closest('.seat-marker') || e.target.closest('.zone-header')) return;

    const startPt = { clientX: e.clientX, clientY: e.clientY };
    if (areaMode) {
      areaDrawing = true;
      areaStart = startPt;
    } else {
      selectDragging = true;
      selectStart = startPt;
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey) clearSelection();
    }

    const rect = document.getElementById('selectionRect');
    rect.style.left = e.clientX + 'px';
    rect.style.top = e.clientY + 'px';
    rect.style.width = '0px';
    rect.style.height = '0px';
    rect.style.display = 'block';
    rect.classList.toggle('select-mode', !areaMode);
    e.preventDefault();
  }

  function onViewportMouseMove(e) {
    if (!areaDrawing && !selectDragging) return;
    const start = areaDrawing ? areaStart : selectStart;
    const rect = document.getElementById('selectionRect');
    const x = Math.min(start.clientX, e.clientX);
    const y = Math.min(start.clientY, e.clientY);
    const w = Math.abs(e.clientX - start.clientX);
    const h = Math.abs(e.clientY - start.clientY);
    rect.style.left = x + 'px';
    rect.style.top = y + 'px';
    rect.style.width = w + 'px';
    rect.style.height = h + 'px';

    if (selectDragging && w > 5 && h > 5) highlightPinsInRect(x, y, w, h);
  }

  function onViewportMouseUp(e) {
    if (areaDrawing) {
      areaDrawing = false;
      hideSelectionRect();
      const floorId = Floor.getCurrentFloorId();
      if (!floorId) { alert('먼저 도면을 추가해주세요.'); return; }

      const w = Math.abs(e.clientX - areaStart.clientX);
      const h = Math.abs(e.clientY - areaStart.clientY);
      if (w < 30 || h < 20) return;

      const containerRect = getContainerRect();
      const zoom = containerRect.zoom;
      const x1 = (Math.min(areaStart.clientX, e.clientX) - containerRect.left) / zoom;
      const y1 = (Math.min(areaStart.clientY, e.clientY) - containerRect.top) / zoom;
      const x2 = (Math.max(areaStart.clientX, e.clientX) - containerRect.left) / zoom;

      const areaPct = {
        x: Math.max(0, pxToPercent(x1, containerRect.width)),
        y: Math.max(0, pxToPercent(y1, containerRect.height)),
        w: pxToPercent(x2 - x1, containerRect.width)
      };
      areaPct.w = Math.min(100 - areaPct.x, areaPct.w);

      showGroupModal(areaPct, floorId);
      return;
    }

    if (selectDragging) {
      selectDragging = false;
      hideSelectionRect();
      const w = Math.abs(e.clientX - selectStart.clientX);
      const h = Math.abs(e.clientY - selectStart.clientY);
      if (w < 5 && h < 5) {
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey) clearSelection();
        return;
      }
      selectPinsInRect(
        Math.min(selectStart.clientX, e.clientX),
        Math.min(selectStart.clientY, e.clientY),
        w, h,
        e.ctrlKey || e.metaKey || e.shiftKey
      );
    }
  }

  function hideSelectionRect() {
    document.getElementById('selectionRect').style.display = 'none';
    document.querySelectorAll('.marker-select-preview').forEach(m => m.classList.remove('marker-select-preview'));
  }

  // ══════════════════════════════════════
  // 그룹 선택 모달 (프로젝트/업체별)
  // ══════════════════════════════════════

  function showGroupModal(areaPct, floorId) {
    const state = Storage.load();
    const assignedIds = new Set(state.assignments.map(a => a.personId));
    const unassigned = state.people.filter(p => !assignedIds.has(p.id));
    if (unassigned.length === 0) { alert('배치할 미배정 인원이 없습니다.'); return; }

    const projectCounts = {};
    unassigned.forEach(p => {
      const proj = p.project || '미지정';
      projectCounts[proj] = (projectCounts[proj] || 0) + 1;
    });

    document.getElementById('teamModalInfo').textContent = '배치할 프로젝트를 선택하세요';

    const list = document.getElementById('teamModalList');
    list.innerHTML = '';

    Object.keys(projectCounts).sort().forEach(project => {
      const count = projectCounts[project];
      const color = People.getProjectColor(project);
      const btn = document.createElement('button');
      btn.className = 'modal-team-btn';
      btn.innerHTML = `
        <span class="modal-team-color" style="background:${color}"></span>
        <span class="modal-team-name">${project}</span>
        <span class="modal-team-count">${count}명</span>
      `;
      btn.addEventListener('click', () => {
        closeGroupModal();
        createZone(project, floorId, areaPct.x, areaPct.y, areaPct.w);
      });
      list.appendChild(btn);
    });

    document.getElementById('teamModal').style.display = 'flex';
  }

  function closeGroupModal() {
    document.getElementById('teamModal').style.display = 'none';
  }

  // ══════════════════════════════════════
  // 사이드바 드래그 (개별 + 프로젝트 + 업체)
  // ══════════════════════════════════════

  function handleDrop(e) {
    if (areaMode) return;
    e.preventDefault();
    const floorId = Floor.getCurrentFloorId();
    if (!floorId) { alert('먼저 도면을 추가해주세요.'); return; }

    let data;
    try { data = JSON.parse(e.dataTransfer.getData('text/plain')); } catch { return; }

    const rect = getContainerRect();
    const xPct = pxToPercent((e.clientX - rect.left) / rect.zoom, rect.width);
    const yPct = pxToPercent((e.clientY - rect.top) / rect.zoom, rect.height);

    if (data.type === 'person') {
      placeFreePerson(data.personId, floorId, xPct, yPct);
    } else if (data.type === 'project') {
      const state = Storage.load();
      const assignedIds = new Set(state.assignments.map(a => a.personId));
      const matchPeople = state.people.filter(p => !assignedIds.has(p.id) && p.project === data.project);
      if (matchPeople.length === 0) { alert('배치할 미배정 인원이 없습니다.'); return; }

      // 드래그 드롭은 전체 인원 바로 배치
      if (!state.zones) state.zones = [];
      const zoneId = 'zone_' + Date.now();
      const mw = BASE_MARKER_W * markerScale;
      const cols = Math.min(matchPeople.length, 6);
      const widthPx = cols * (mw + 3) - 3 + 8;
      const widthPct = Math.min((widthPx / (rect.width || 800)) * 100, 100 - xPct);

      state.zones.push({
        id: zoneId, floorId, groupType: 'project', groupValue: data.project,
        x: Math.max(0, xPct), y: Math.max(0, yPct), width: widthPct
      });
      matchPeople.forEach(p => {
        state.assignments.push({ personId: p.id, floorId, zoneId });
      });
      Storage.save(state);
      renderMarkers();
      People.renderSidebar(document.getElementById('searchInput').value.trim());
    } else if (data.type === 'company') {
      // 업체 드래그 → 같은 프로젝트 내 해당 업체 인원만 프로젝트 박스에 배치
      const state = Storage.load();
      const assignedIds = new Set(state.assignments.map(a => a.personId));
      const project = data.project;
      const matchPeople = state.people.filter(p =>
        !assignedIds.has(p.id) && p.company === data.company && p.project === project
      );
      if (matchPeople.length === 0) { alert('배치할 미배정 인원이 없습니다.'); return; }
      if (!state.zones) state.zones = [];

      // 같은 프로젝트 zone이 이 층에 있으면 거기에 추가
      const existingZone = state.zones.find(z =>
        z.floorId === floorId && z.groupType === 'project' && z.groupValue === project
      );

      if (existingZone) {
        matchPeople.forEach(p => {
          state.assignments.push({ personId: p.id, floorId, zoneId: existingZone.id });
        });
      } else {
        const zoneId = 'zone_' + Date.now();
        const mw = BASE_MARKER_W * markerScale;
        const cols = Math.min(matchPeople.length, 6);
        const widthPx = cols * (mw + 3) - 3 + 8;
        const widthPct = Math.min((widthPx / (rect.width || 800)) * 100, 100 - xPct);

        state.zones.push({
          id: zoneId, floorId, groupType: 'project', groupValue: project,
          x: Math.max(0, xPct), y: Math.max(0, yPct), width: widthPct
        });
        matchPeople.forEach(p => {
          state.assignments.push({ personId: p.id, floorId, zoneId });
        });
      }

      Storage.save(state);
      renderMarkers();
      People.renderSidebar(document.getElementById('searchInput').value.trim());
    }
  }

  function handleZoneDrop(e, zoneId) {
    let data;
    try { data = JSON.parse(e.dataTransfer.getData('text/plain')); } catch { return; }

    if (data.type === 'person') {
      addPersonToZone(data.personId, zoneId);
    } else if (data.type === 'project') {
      const state = Storage.load();
      const assignedIds = new Set(state.assignments.map(a => a.personId));
      const zone = (state.zones || []).find(z => z.id === zoneId);
      if (!zone) return;

      const matchPeople = state.people.filter(p =>
        !assignedIds.has(p.id) && p.project === data.project
      );

      matchPeople.forEach(p => {
        state.assignments.push({ personId: p.id, floorId: zone.floorId, zoneId });
      });

      if (matchPeople.length > 0) {
        Storage.save(state);
        renderMarkers();
        People.renderSidebar(document.getElementById('searchInput').value.trim());
      }
    } else if (data.type === 'company') {
      // 업체를 기존 zone에 드롭 → 같은 프로젝트 내 해당 업체 인원 추가
      const state = Storage.load();
      const assignedIds = new Set(state.assignments.map(a => a.personId));
      const zone = (state.zones || []).find(z => z.id === zoneId);
      if (!zone) return;

      const matchPeople = state.people.filter(p =>
        !assignedIds.has(p.id) && p.company === data.company && p.project === data.project
      );

      matchPeople.forEach(p => {
        state.assignments.push({ personId: p.id, floorId: zone.floorId, zoneId });
      });

      if (matchPeople.length > 0) {
        Storage.save(state);
        renderMarkers();
        People.renderSidebar(document.getElementById('searchInput').value.trim());
      }
    }
  }

  function placeFreePerson(personId, floorId, xPct, yPct) {
    const state = Storage.load();
    if (state.assignments.find(a => a.personId === personId)) return;

    const mwPct = getMarkerWidthPct();
    const mhPct = getMarkerHeightPct();
    xPct = Math.max(0, Math.min(100 - mwPct, xPct));
    yPct = Math.max(0, Math.min(100 - mhPct, yPct));

    state.assignments.push({ personId, floorId, x: xPct, y: yPct });
    state.seatZones.push({ assignmentPersonId: personId, floorId, x: xPct, y: yPct, width: mwPct, height: mhPct });

    Storage.save(state);
    renderMarkers();
    People.renderSidebar(document.getElementById('searchInput').value.trim());
  }

  // ══════════════════════════════════════
  // 자유 핀 드래그 & 다중선택
  // ══════════════════════════════════════

  function onFreePinMouseDown(e, personId) {
    if (areaMode) return;
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const isCtrl = e.ctrlKey || e.metaKey || e.shiftKey;
    if (!isCtrl && !selectedIds.has(personId)) {
      selectedIds.clear();
      selectedIds.add(personId);
      updateSelectionVisuals();
    } else if (isCtrl) {
      toggleSelect(personId, true);
    }

    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;

    const state = Storage.load();
    const floorId = Floor.getCurrentFloorId();
    const origPositions = {};
    selectedIds.forEach(id => {
      const a = state.assignments.find(a => a.personId === id && a.floorId === floorId && !a.zoneId);
      if (a) origPositions[id] = { x: a.x, y: a.y };
    });

    const marker = document.querySelector(`.seat-marker[data-person-id="${personId}"]`);
    if (!marker) return;
    const mr = marker.getBoundingClientRect();
    const offsetX = e.clientX - mr.left;
    const offsetY = e.clientY - mr.top;

    const onMove = (ev) => {
      if (!dragging && (Math.abs(ev.clientX - startX) > 4 || Math.abs(ev.clientY - startY) > 4)) {
        dragging = true;
        selectedIds.forEach(id => {
          const el = document.querySelector(`.free-pin[data-person-id="${id}"]`);
          if (el) el.classList.add('marker-dragging');
        });
      }
      if (!dragging) return;
      ev.preventDefault();

      const cr = getContainerRect();
      const baseXPct = pxToPercent((ev.clientX - cr.left) / cr.zoom - offsetX, cr.width);
      const baseYPct = pxToPercent((ev.clientY - cr.top) / cr.zoom - offsetY, cr.height);
      const orig = origPositions[personId];
      if (!orig) return;
      const dx = baseXPct - orig.x;
      const dy = baseYPct - orig.y;

      selectedIds.forEach(id => {
        const o = origPositions[id];
        if (!o) return;
        const el = document.querySelector(`.free-pin[data-person-id="${id}"]`);
        if (el) { el.style.left = (o.x + dx) + '%'; el.style.top = (o.y + dy) + '%'; }
      });
    };

    const onUp = (ev) => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      selectedIds.forEach(id => {
        const el = document.querySelector(`.free-pin[data-person-id="${id}"]`);
        if (el) el.classList.remove('marker-dragging');
      });

      if (!dragging) {
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
          selectedIds.clear(); selectedIds.add(personId); updateSelectionVisuals();
        }
        return;
      }

      const cr = getContainerRect();
      const mwPct = getMarkerWidthPct();
      const mhPct = getMarkerHeightPct();
      const baseXPct = pxToPercent((ev.clientX - cr.left) / cr.zoom - offsetX, cr.width);
      const baseYPct = pxToPercent((ev.clientY - cr.top) / cr.zoom - offsetY, cr.height);
      const orig = origPositions[personId];
      if (!orig) { renderMarkers(); return; }
      const dx = baseXPct - orig.x;
      const dy = baseYPct - orig.y;

      const freshState = Storage.load();
      selectedIds.forEach(id => {
        const o = origPositions[id];
        if (!o) return;
        const a = freshState.assignments.find(a => a.personId === id && !a.zoneId);
        if (a) {
          a.x = Math.max(0, Math.min(100 - mwPct, o.x + dx));
          a.y = Math.max(0, Math.min(100 - mhPct, o.y + dy));
        }
        const sz = freshState.seatZones.find(z => z.assignmentPersonId === id);
        if (sz) { sz.x = a.x; sz.y = a.y; }
      });

      Storage.save(freshState);
      renderMarkers();
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  // ══════════════════════════════════════
  // 선택 관리
  // ══════════════════════════════════════

  function toggleSelect(personId, additive) {
    if (additive) {
      selectedIds.has(personId) ? selectedIds.delete(personId) : selectedIds.add(personId);
    } else {
      selectedIds.clear();
      selectedIds.add(personId);
    }
    updateSelectionVisuals();
  }

  function clearSelection() {
    if (selectedIds.size === 0) return;
    selectedIds.clear();
    updateSelectionVisuals();
  }

  function updateSelectionVisuals() {
    document.querySelectorAll('.free-pin').forEach(m => {
      m.classList.toggle('marker-selected', selectedIds.has(m.dataset.personId));
    });
  }

  function selectPinsInRect(rx, ry, rw, rh, additive) {
    if (!additive) selectedIds.clear();
    document.querySelectorAll('.free-pin').forEach(m => {
      const mr = m.getBoundingClientRect();
      const cx = mr.left + mr.width / 2;
      const cy = mr.top + mr.height / 2;
      if (cx >= rx && cx <= rx + rw && cy >= ry && cy <= ry + rh) {
        selectedIds.add(m.dataset.personId);
      }
    });
    updateSelectionVisuals();
  }

  function highlightPinsInRect(rx, ry, rw, rh) {
    document.querySelectorAll('.free-pin').forEach(m => {
      const mr = m.getBoundingClientRect();
      const cx = mr.left + mr.width / 2;
      const cy = mr.top + mr.height / 2;
      m.classList.toggle('marker-select-preview', cx >= rx && cx <= rx + rw && cy >= ry && cy <= ry + rh);
    });
  }

  // ══════════════════════════════════════
  // 해제
  // ══════════════════════════════════════

  function unassignPerson(personId) {
    const state = Storage.load();
    state.assignments = state.assignments.filter(a => a.personId !== personId);
    state.seatZones = state.seatZones.filter(z => z.assignmentPersonId !== personId);
    selectedIds.delete(personId);
    Storage.save(state);
    renderMarkers();
    People.renderSidebar(document.getElementById('searchInput').value.trim());
  }

  function unassignSelected() {
    const state = Storage.load();
    state.assignments = state.assignments.filter(a => !selectedIds.has(a.personId));
    state.seatZones = state.seatZones.filter(z => !selectedIds.has(z.assignmentPersonId));
    selectedIds.clear();
    Storage.save(state);
    renderMarkers();
    People.renderSidebar(document.getElementById('searchInput').value.trim());
  }

  function unassignGroup(groupType, groupValue) {
    const state = Storage.load();
    const ids = new Set(state.people.filter(p =>
      groupType === 'project' ? p.project === groupValue : p.company === groupValue
    ).map(p => p.id));

    state.assignments = state.assignments.filter(a => !ids.has(a.personId));
    state.seatZones = state.seatZones.filter(z => !ids.has(z.assignmentPersonId));
    state.zones = (state.zones || []).filter(z => {
      if (z.groupType === groupType && z.groupValue === groupValue) return false;
      // 영역에 인원이 남아있는지도 확인
      const remaining = state.assignments.filter(a => a.zoneId === z.id);
      return remaining.length > 0;
    });

    ids.forEach(id => selectedIds.delete(id));
    Storage.save(state);
    renderMarkers();
    People.renderSidebar(document.getElementById('searchInput').value.trim());
  }

  // ══════════════════════════════════════
  // 유틸
  // ══════════════════════════════════════

  function getContainerRect() {
    const container = document.getElementById('floorContainer');
    const img = document.getElementById('floorImage');
    const zoom = Floor.getZoomLevel() / 100;
    return {
      left: container.getBoundingClientRect().left,
      top: container.getBoundingClientRect().top,
      width: img.naturalWidth ? img.clientWidth : container.clientWidth,
      height: img.naturalHeight ? img.clientHeight : container.clientHeight,
      zoom
    };
  }

  function pxToPercent(px, total) { return (px / total) * 100; }

  function getMarkerWidthPct() {
    const img = document.getElementById('floorImage');
    return (BASE_MARKER_W * markerScale / (img.clientWidth || 800)) * 100;
  }

  function getMarkerHeightPct() {
    const img = document.getElementById('floorImage');
    return (BASE_MARKER_H * markerScale / (img.clientHeight || 600)) * 100;
  }

  function showOverlapWarning() {
    const msg = document.getElementById('overlapWarning');
    msg.style.display = 'block';
    setTimeout(() => { msg.style.display = 'none'; }, 2000);
  }

  function highlightMarker(personId) {
    document.querySelectorAll('.seat-marker.highlighted').forEach(m => m.classList.remove('highlighted'));
    const marker = document.querySelector(`.seat-marker[data-person-id="${personId}"]`);
    if (marker) {
      marker.classList.add('highlighted');
      marker.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      setTimeout(() => marker.classList.remove('highlighted'), 3000);
    }
  }

  return { init, renderMarkers, highlightMarker, unassignPerson, unassignGroup, setConfirmFn };
})();
