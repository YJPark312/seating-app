// people.js - 인원 관리 (프로젝트>업체>이름>직급)
const People = (() => {
  const GROUP_COLORS = {};
  let collapsedGroups = {};

  function init() {
    document.getElementById('addPeopleBtn').addEventListener('click', showAddPeopleMenu);
    document.getElementById('peopleFileInput').addEventListener('change', handlePeopleFile);
    document.getElementById('searchInput').addEventListener('input', (e) => {
      renderSidebar(e.target.value.trim());
    });
    document.getElementById('searchInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        hidePersonDetail();
        renderSidebar(e.target.value.trim());
      }
    });

    // 직접 입력 모달
    document.getElementById('addBulkCancel').addEventListener('click', () => {
      document.getElementById('addBulkModal').style.display = 'none';
    });
    document.getElementById('addBulkConfirm').addEventListener('click', addBulkPeople);
    document.getElementById('addBulkText').addEventListener('input', updateBulkPreview);

    // 상세 보기 뒤로 버튼
    document.getElementById('detailBack').addEventListener('click', hidePersonDetail);
  }

  function showAddPeopleMenu(e) {
    showContextMenu(e.clientX, e.clientY, [
      { label: '파일로 추가 (CSV/Excel)', action: () => document.getElementById('peopleFileInput').click() },
      { label: '직접 입력', action: openAddBulkModal }
    ]);
  }

  // ══════════════════════════════════════
  // 파일 임포트
  // ══════════════════════════════════════

  let _pendingRows = null; // 매핑 대기 중인 데이터

  function handlePeopleFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';

    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = new Uint8Array(ev.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet);

        if (rows.length === 0) { alert('데이터가 없습니다.'); return; }

        _pendingRows = rows;
        showColumnMappingModal(rows);
      } catch (err) {
        console.error('File parse error:', err);
        alert('파일을 읽을 수 없습니다.');
      }
    };
    reader.readAsArrayBuffer(file);
  }

  // ══════════════════════════════════════
  // 컬럼 매핑 모달
  // ══════════════════════════════════════

  const FIELD_DEFS = [
    { key: 'name', label: '이름 (필수)', patterns: /^성명$|^이름$|^name$/i, required: true },
    { key: 'project', label: '프로젝트', patterns: /^프로젝트$|^project$/i },
    { key: 'company', label: '소속업체', patterns: /^소속업체$|^업체$|^회사$/i },
    { key: 'position', label: '직위', patterns: /^직위$|^직급$|^직책$/i },
  ];

  function showColumnMappingModal(rows) {
    const cols = Object.keys(rows[0]);

    // 자동 매핑 추측
    const autoMap = {};
    FIELD_DEFS.forEach(f => {
      const match = cols.find(c => f.patterns.test(c.trim()));
      if (match) autoMap[f.key] = match;
    });

    // 모달 내용 생성
    const modal = document.getElementById('addToZoneModal');
    document.getElementById('addToZoneTitle').textContent = '컬럼 매핑 설정';

    const list = document.getElementById('addToZoneList');
    list.innerHTML = '';

    // 안내
    const info = document.createElement('div');
    info.className = 'mapping-info';
    info.innerHTML = `파일 컬럼 <b>${cols.length}개</b> 감지, 데이터 <b>${rows.length}행</b><br>각 항목에 맞는 컬럼을 선택하세요.`;
    list.appendChild(info);

    // 미리보기 (첫 행)
    const preview = document.createElement('div');
    preview.className = 'mapping-preview';
    preview.innerHTML = '<b>첫 행 미리보기:</b> ' +
      cols.slice(0, 5).map(c => `${c}="${rows[0][c] || ''}"`).join(', ') +
      (cols.length > 5 ? ` ... 외 ${cols.length - 5}개` : '');
    list.appendChild(preview);

    // 매핑 셀렉트
    const selects = {};
    FIELD_DEFS.forEach(f => {
      const row = document.createElement('div');
      row.className = 'mapping-row';

      const label = document.createElement('span');
      label.className = 'mapping-label';
      label.textContent = f.label;
      if (f.required) label.style.fontWeight = '700';

      const select = document.createElement('select');
      select.className = 'mapping-select';

      // 빈 옵션
      const emptyOpt = document.createElement('option');
      emptyOpt.value = '';
      emptyOpt.textContent = f.required ? '-- 선택 필수 --' : '-- 사용 안 함 --';
      select.appendChild(emptyOpt);

      cols.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c;
        opt.textContent = c;
        if (autoMap[f.key] === c) opt.selected = true;
        select.appendChild(opt);
      });

      selects[f.key] = select;
      row.appendChild(label);
      row.appendChild(select);
      list.appendChild(row);
    });

    // 나머지 컬럼 안내
    const extraNote = document.createElement('div');
    extraNote.className = 'mapping-info';
    extraNote.style.marginTop = '8px';
    extraNote.textContent = '매핑하지 않은 컬럼은 자동으로 부가 정보(extras)에 저장됩니다.';
    list.appendChild(extraNote);

    // 확인 동작
    Drag.setConfirmFn(() => {
      const nameCol = selects.name.value;
      if (!nameCol) { alert('이름 컬럼은 필수입니다.'); return; }

      const mapping = {
        nameCol,
        projectCol: selects.project.value || null,
        companyCol: selects.company.value || null,
        positionCol: selects.position.value || null,
      };

      const people = parsePeopleWithMapping(_pendingRows, mapping);
      if (people.length === 0) { alert('유효한 데이터가 없습니다.'); return; }

      const state = Storage.load();
      migrateOldData(state);
      const existing = new Set(state.people.map(p => p.name + '|' + p.company));
      let added = 0;
      people.forEach(p => {
        const key = p.name + '|' + p.company;
        if (!existing.has(key)) {
          state.people.push(p);
          existing.add(key);
          added++;
        }
      });
      Storage.save(state);

      _pendingRows = null;
      document.getElementById('addToZoneModal').style.display = 'none';
      renderSidebar();
      alert(`${added}명 추가됨 (중복 ${people.length - added}명 제외)`);
    });

    modal.style.display = 'flex';
  }

  function parsePeopleWithMapping(rows, mapping) {
    const cols = Object.keys(rows[0]);
    const knownCols = [mapping.nameCol, mapping.projectCol, mapping.companyCol, mapping.positionCol].filter(Boolean);

    // 알려진 부가 컬럼 자동 감지
    const categoryCol = cols.find(c => /^인력구분$|^인원구분$/i.test(c.trim()));
    const phoneCol = cols.find(c => /^휴대전화$|^휴대폰$|^연락처$/i.test(c.trim()));
    const teamCol = cols.find(c => /^팀$/i.test(c.trim()));
    const deptCol = cols.find(c => /^인사부서$|^부서$/i.test(c.trim()));
    const gradeCol = cols.find(c => /^등급$/i.test(c.trim()));
    const emailCol = cols.find(c => /^E-Mail$|^이메일$|^email$/i.test(c.trim()));
    const internalPhoneCol = cols.find(c => /^내선번호$|^내선$/i.test(c.trim()));

    const knownExtra = [categoryCol, phoneCol, teamCol, deptCol, gradeCol, emailCol, internalPhoneCol].filter(Boolean);
    const extraCols = cols.filter(c => !knownCols.includes(c) && !knownExtra.includes(c));

    return rows.map((row, i) => {
      const extras = {};
      if (categoryCol && row[categoryCol]) extras['인력구분'] = String(row[categoryCol]);
      if (phoneCol && row[phoneCol]) extras['휴대전화'] = String(row[phoneCol]);
      if (teamCol && row[teamCol]) extras['팀'] = String(row[teamCol]);
      if (deptCol && row[deptCol]) extras['인사부서'] = String(row[deptCol]);
      if (gradeCol && row[gradeCol]) extras['등급'] = String(row[gradeCol]);
      if (emailCol && row[emailCol]) extras['E-Mail'] = String(row[emailCol]);
      if (internalPhoneCol && row[internalPhoneCol]) extras['내선번호'] = String(row[internalPhoneCol]);
      extraCols.forEach(c => { if (row[c]) extras[c] = String(row[c]); });

      return {
        id: 'person_' + Date.now() + '_' + i,
        name: String(row[mapping.nameCol] || '').trim(),
        project: mapping.projectCol ? String(row[mapping.projectCol] || '').trim() : '미지정',
        company: mapping.companyCol ? String(row[mapping.companyCol] || '').trim() : '미지정',
        position: mapping.positionCol ? String(row[mapping.positionCol] || '').trim() : '',
        extras
      };
    }).filter(p => p.name);
  }

  function parsePeople(rows) {
    const cols = Object.keys(rows[0]);

    // 주요 컬럼 매핑
    const nameCol = cols.find(c => /^성명$|^이름$|^name$/i.test(c.trim()));
    const projectCol = cols.find(c => /^프로젝트$|^project$/i.test(c.trim()));
    const companyCol = cols.find(c => /^소속업체$|^업체$|^회사$/i.test(c.trim()));
    const positionCol = cols.find(c => /^직위$|^직급$|^직책$/i.test(c.trim()));
    const categoryCol = cols.find(c => /^인력구분$|^인원구분$/i.test(c.trim()));
    const phoneCol = cols.find(c => /^휴대전화$|^휴대폰$|^연락처$/i.test(c.trim()));
    const teamCol = cols.find(c => /^팀$/i.test(c.trim()));
    const deptCol = cols.find(c => /^인사부서$|^부서$/i.test(c.trim()));
    const gradeCol = cols.find(c => /^등급$/i.test(c.trim()));
    const emailCol = cols.find(c => /^E-Mail$|^이메일$|^email$/i.test(c.trim()));
    const internalPhoneCol = cols.find(c => /^내선번호$|^내선$/i.test(c.trim()));

    if (!nameCol) return [];

    // 주요 컬럼 목록 (extras에서 제외)
    const knownCols = [nameCol, projectCol, companyCol, positionCol, categoryCol,
      phoneCol, teamCol, deptCol, gradeCol, emailCol, internalPhoneCol].filter(Boolean);
    const extraCols = cols.filter(c => !knownCols.includes(c));

    return rows.map((row, i) => {
      const extras = {};
      // 알려진 부가 정보
      if (categoryCol && row[categoryCol]) extras['인력구분'] = String(row[categoryCol]);
      if (phoneCol && row[phoneCol]) extras['휴대전화'] = String(row[phoneCol]);
      if (teamCol && row[teamCol]) extras['팀'] = String(row[teamCol]);
      if (deptCol && row[deptCol]) extras['인사부서'] = String(row[deptCol]);
      if (gradeCol && row[gradeCol]) extras['등급'] = String(row[gradeCol]);
      if (emailCol && row[emailCol]) extras['E-Mail'] = String(row[emailCol]);
      if (internalPhoneCol && row[internalPhoneCol]) extras['내선번호'] = String(row[internalPhoneCol]);
      // 나머지 컬럼
      extraCols.forEach(c => { if (row[c]) extras[c] = String(row[c]); });

      return {
        id: 'person_' + Date.now() + '_' + i,
        name: String(row[nameCol] || '').trim(),
        project: projectCol ? String(row[projectCol] || '').trim() : '미지정',
        company: companyCol ? String(row[companyCol] || '').trim() : '미지정',
        position: positionCol ? String(row[positionCol] || '').trim() : '',
        extras
      };
    }).filter(p => p.name);
  }

  // ══════════════════════════════════════
  // 데이터 마이그레이션 (team → project/company)
  // ══════════════════════════════════════

  function migrateOldData(state) {
    let changed = false;
    state.people.forEach(p => {
      if (p.team !== undefined && p.company === undefined) {
        p.company = p.team;
        if (!p.project) p.project = '미지정';
        if (!p.position) p.position = '';
        delete p.team;
        changed = true;
      }
    });
    (state.zones || []).forEach(z => {
      if (z.team !== undefined && z.groupType === undefined) {
        z.groupType = 'project';
        z.groupValue = z.team;
        delete z.team;
        changed = true;
      }
    });
    if (changed) Storage.save(state);
  }

  // ══════════════════════════════════════
  // 색상 (프로젝트: 선명 / 업체: 파스텔)
  // ══════════════════════════════════════

  const PROJECT_PALETTE = [
    '#2c7be5', '#00b894', '#e17055', '#6c5ce7', '#fdcb6e',
    '#d63031', '#0984e3', '#00cec9', '#e84393', '#636e72'
  ];
  const PROJECT_COLOR_MAP = {};

  function getProjectColor(name) {
    if (!name) return '#999';
    if (PROJECT_COLOR_MAP[name]) return PROJECT_COLOR_MAP[name];
    const state = Storage.load();
    const projects = [...new Set(state.people.map(p => p.project || '미지정'))].sort();
    const idx = projects.indexOf(name);
    PROJECT_COLOR_MAP[name] = PROJECT_PALETTE[(idx >= 0 ? idx : Object.keys(PROJECT_COLOR_MAP).length) % PROJECT_PALETTE.length];
    return PROJECT_COLOR_MAP[name];
  }

  function getGroupColor(name) {
    if (!name) return '#999';
    if (GROUP_COLORS[name]) return GROUP_COLORS[name];
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    const h = Math.abs(hash) % 360;
    const s = 35 + (Math.abs(hash >> 8) % 15);
    const l = 55 + (Math.abs(hash >> 16) % 10);
    GROUP_COLORS[name] = `hsl(${h}, ${s}%, ${l}%)`;
    return GROUP_COLORS[name];
  }


  // ══════════════════════════════════════
  // 사이드바 렌더링
  // ══════════════════════════════════════

  function renderSidebar(searchQuery) {
    const state = Storage.load();
    migrateOldData(state);

    const currentFloorId = Floor.getCurrentFloorId();
    const query = (searchQuery || '').toLowerCase();

    const assignmentMap = {};
    state.assignments.forEach(a => { assignmentMap[a.personId] = a; });
    const floorMap = {};
    state.floors.forEach(f => { floorMap[f.id] = f; });

    const filterFn = (p) => !query ||
      p.name.toLowerCase().includes(query) ||
      (p.company || '').toLowerCase().includes(query) ||
      (p.project || '').toLowerCase().includes(query) ||
      (p.position || '').toLowerCase().includes(query) ||
      ((p.extras || {})['휴대전화'] || '').includes(query) ||
      ((p.extras || {})['인력구분'] || '').toLowerCase().includes(query) ||
      ((p.extras || {})['팀'] || '').toLowerCase().includes(query);

    // 인원 통계 테이블
    renderStatsTable(state, floorMap);

    // ── 사이드바: 전체 인원 목록 (읽기 전용) ──
    const allList = document.getElementById('allPersonList');
    if (allList) {
      allList.innerHTML = '';
      const filtered = state.people.filter(filterFn);
      renderGroupedPeople(allList, filtered, 'info', null, assignmentMap, floorMap);
    }

    // ── 플로팅 패널: 미배정 인원 (배치용) ──
    renderPlacementPanel(state, assignmentMap);
  }

  function renderPlacementPanel(state, assignmentMap) {
    const list = document.getElementById('placementList');
    const countEl = document.getElementById('placementCount');
    if (!list) return;

    const unassigned = state.people.filter(p => !assignmentMap[p.id]);
    if (countEl) countEl.textContent = `(${unassigned.length})`;

    list.innerHTML = '';
    renderGroupedPeople(list, unassigned, 'placement');
  }

  // ══════════════════════════════════════
  // 인원 통계 테이블
  // ══════════════════════════════════════

  function isKB(company) {
    return (company || '').toUpperCase().includes('KB');
  }

  function renderStatsTable(state, floorMap) {
    const wrap = document.getElementById('statsTableWrap');
    if (!wrap) return;

    if (state.floors.length === 0 && state.people.length === 0) {
      wrap.innerHTML = '<div style="color:#999;font-size:12px;padding:8px;">데이터 없음</div>';
      return;
    }

    const currentFloorId = Floor.getCurrentFloorId();
    if (!state.floorCapacity) state.floorCapacity = {};

    // 층별 KB/SI 카운트
    const floorData = state.floors.sort((a, b) => a.order - b.order).map(floor => {
      const assignedPeople = state.assignments
        .filter(a => a.floorId === floor.id)
        .map(a => state.people.find(p => p.id === a.personId))
        .filter(Boolean);

      let kb = 0, si = 0;
      assignedPeople.forEach(p => { isKB(p.company) ? kb++ : si++; });

      const capacity = state.floorCapacity[floor.id] || 0;
      const vacant = capacity > 0 ? capacity - assignedPeople.length : 0;

      return { id: floor.id, name: floor.name, total: assignedPeople.length, kb, si, capacity, vacant };
    });

    const totalAssigned = state.assignments.length;
    const totalPeople = state.people.length;
    const unassignedCount = totalPeople - totalAssigned;

    let html = '<table class="stats-table"><thead><tr>';
    html += '<th>위치</th><th>좌석</th><th>배정</th><th>KB</th><th>SI</th><th>공석</th>';
    html += '</tr></thead><tbody>';

    floorData.forEach(fd => {
      const isActive = fd.id === currentFloorId;
      html += `<tr class="${isActive ? 'stats-active' : ''}" data-floor-id="${fd.id}" style="cursor:pointer">`;
      html += `<td>${fd.name}</td>`;
      html += `<td class="stats-capacity" data-floor-id="${fd.id}" title="클릭하여 좌석 수 수정">${fd.capacity || '-'}</td>`;
      html += `<td>${fd.total}</td>`;
      html += `<td class="${fd.kb === 0 ? 'stats-zero' : ''}">${fd.kb}</td>`;
      html += `<td class="${fd.si === 0 ? 'stats-zero' : ''}">${fd.si}</td>`;
      const vacantClass = fd.vacant < 0 ? 'stats-over' : (fd.vacant === 0 && fd.capacity > 0 ? 'stats-full' : '');
      html += `<td class="${fd.capacity === 0 ? 'stats-zero' : vacantClass}">${fd.capacity > 0 ? fd.vacant : '-'}</td>`;
      html += '</tr>';
    });

    // 합계
    const totalCap = floorData.reduce((s, f) => s + f.capacity, 0);
    const totalKB = floorData.reduce((s, f) => s + f.kb, 0);
    const totalSI = floorData.reduce((s, f) => s + f.si, 0);
    const totalVacant = totalCap > 0 ? totalCap - totalAssigned : 0;
    html += `<tr class="stats-total"><td>합계</td>`;
    html += `<td>${totalCap || '-'}</td>`;
    html += `<td>${totalAssigned} / ${totalPeople}</td>`;
    html += `<td>${totalKB}</td><td>${totalSI}</td>`;
    html += `<td>${totalCap > 0 ? totalVacant : '-'}</td></tr>`;

    // 미배정
    if (unassignedCount > 0) {
      const assignedIds = new Set(state.assignments.map(a => a.personId));
      let uKB = 0, uSI = 0;
      state.people.filter(p => !assignedIds.has(p.id)).forEach(p => {
        isKB(p.company) ? uKB++ : uSI++;
      });
      html += `<tr style="color:var(--danger)"><td>미배정</td><td></td><td>${unassignedCount}</td>`;
      html += `<td class="${uKB === 0 ? 'stats-zero' : ''}">${uKB}</td>`;
      html += `<td class="${uSI === 0 ? 'stats-zero' : ''}">${uSI}</td><td></td></tr>`;
    }

    html += '</tbody></table>';
    wrap.innerHTML = html;

    // 행 클릭 → 층 전환
    wrap.querySelectorAll('tr[data-floor-id]').forEach(tr => {
      tr.addEventListener('click', (e) => {
        if (e.target.closest('.stats-capacity')) return;
        Floor.switchFloor(tr.dataset.floorId);
      });
    });

    // 좌석 수 클릭 → 인라인 편집
    wrap.querySelectorAll('.stats-capacity').forEach(td => {
      td.addEventListener('click', (e) => {
        e.stopPropagation();
        const fId = td.dataset.floorId;
        const current = state.floorCapacity[fId] || '';
        const input = document.createElement('input');
        input.type = 'number';
        input.className = 'stats-capacity-input';
        input.value = current;
        input.min = '0';
        td.textContent = '';
        td.appendChild(input);
        input.focus();
        input.select();

        const save = () => {
          const val = parseInt(input.value) || 0;
          const st = Storage.load();
          if (!st.floorCapacity) st.floorCapacity = {};
          st.floorCapacity[fId] = val;
          Storage.save(st);
          renderSidebar(document.getElementById('searchInput').value.trim());
        };
        input.addEventListener('blur', save);
        input.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') input.blur();
          if (ev.key === 'Escape') {
            input.value = current;
            input.blur();
          }
        });
      });
    });
  }

  // ══════════════════════════════════════
  // 상세 보기 (Detail View)
  // ══════════════════════════════════════

  function showPersonDetail(personId) {
    const state = Storage.load();
    migrateOldData(state);
    const person = state.people.find(p => p.id === personId);
    if (!person) return;

    const assignment = state.assignments.find(a => a.personId === personId);
    const floor = assignment ? state.floors.find(f => f.id === assignment.floorId) : null;
    const zone = assignment && assignment.zoneId
      ? (state.zones || []).find(z => z.id === assignment.zoneId) : null;

    const color = getGroupColor(person.company);
    const extras = Object.entries(person.extras || {});

    const ex = person.extras || {};

    let html = `<div class="detail-card">`;
    html += `<div class="detail-name" style="border-bottom-color:${color}">${person.name}</div>`;

    // 주요 정보 (이름, 직위, 소속업체, 연락처)
    html += `<div class="detail-row"><span class="detail-label">직위</span><span class="detail-value">${person.position || '-'}</span></div>`;
    html += `<div class="detail-row"><span class="detail-label">소속업체</span><span class="detail-value" style="color:${color};font-weight:600">${person.company || '-'}</span></div>`;
    if (ex['휴대전화']) {
      html += `<div class="detail-row"><span class="detail-label">연락처</span><span class="detail-value">${ex['휴대전화']}</span></div>`;
    }

    html += `<div class="detail-divider"></div>`;

    // 배치 정보
    html += `<div class="detail-row"><span class="detail-label">프로젝트</span><span class="detail-value">${person.project || '-'}</span></div>`;
    html += `<div class="detail-row"><span class="detail-label">위치</span><span class="detail-value">${floor ? floor.name : '미배정'}</span></div>`;
    if (zone) {
      html += `<div class="detail-row"><span class="detail-label">영역</span><span class="detail-value">${zone.groupValue}</span></div>`;
    }

    // 부가 정보 (인력구분, 팀, 인사부서, 등급, 내선, 이메일 등)
    const mainKeys = ['휴대전화']; // 이미 위에서 표시한 것 제외
    const extraEntries = Object.entries(ex).filter(([k]) => !mainKeys.includes(k));
    if (extraEntries.length > 0) {
      html += `<div class="detail-divider"></div>`;
      extraEntries.forEach(([k, v]) => {
        html += `<div class="detail-row"><span class="detail-label">${k}</span><span class="detail-value">${v}</span></div>`;
      });
    }

    html += '</div>';

    // 액션 버튼
    html += '<div class="detail-actions">';
    if (assignment) {
      html += `<button class="btn-primary-sm" onclick="(function(){ Floor.switchFloor('${assignment.floorId}'); Drag.highlightMarker('${personId}'); })()">위치 보기</button>`;
      html += `<button class="btn-danger-sm" onclick="(function(){ Drag.unassignPerson('${personId}'); People.hidePersonDetail(); })()">배정 해제</button>`;
    }
    html += '</div>';

    document.getElementById('detailContent').innerHTML = html;
    document.getElementById('personDetail').style.display = 'block';
    document.getElementById('personListView').style.display = 'none';
  }

  function hidePersonDetail() {
    document.getElementById('personDetail').style.display = 'none';
    document.getElementById('personListView').style.display = 'block';
  }

  // ══════════════════════════════════════
  // 프로젝트 > 업체 > 인원 그룹 렌더링
  // ══════════════════════════════════════

  function renderGroupedPeople(container, people, mode, floorId, assignmentMap, floorMap) {
    const byProject = {};
    people.forEach(p => {
      const proj = p.project || '미지정';
      const comp = p.company || '미지정';
      if (!byProject[proj]) byProject[proj] = {};
      if (!byProject[proj][comp]) byProject[proj][comp] = [];
      byProject[proj][comp].push(p);
    });

    Object.keys(byProject).sort().forEach(project => {
      const allInProject = Object.values(byProject[project]).flat();
      container.appendChild(
        createProjectGroup(project, allInProject.length, byProject[project], mode, floorId, assignmentMap, floorMap)
      );
    });
  }

  function createProjectGroup(project, totalCount, companiesMap, mode, floorId, assignmentMap, floorMap) {
    const group = document.createElement('div');
    group.className = 'project-group';

    const collapseKey = mode + '_proj_' + project + (floorId || '');
    const isCollapsed = collapsedGroups[collapseKey] !== false;

    const projColor = getProjectColor(project);
    const state = Storage.load();
    const currentFloorId = Floor.getCurrentFloorId();
    const hasZone = (state.zones || []).some(
      z => z.groupType === 'project' && z.groupValue === project && z.floorId === currentFloorId
    );

    const header = document.createElement('div');
    header.className = 'project-header';
    header.style.borderLeftColor = projColor;

    const badge = hasZone
      ? `<span class="proj-badge proj-badge-placed">배치됨</span>`
      : `<span class="proj-badge proj-badge-pending">미배치</span>`;

    header.innerHTML = `
      <span class="team-toggle">${isCollapsed ? '▶' : '▼'}</span>
      <span class="proj-color-dot" style="background:${projColor}"></span>
      <span class="project-name">${project}</span>
      <span class="team-count">(${totalCount}명)</span>
      ${mode !== 'info' ? badge : ''}
    `;

    header.addEventListener('click', () => {
      collapsedGroups[collapseKey] = isCollapsed ? false : true;
      renderSidebar(document.getElementById('searchInput').value.trim());
    });

    // 배치 모드: 헤더 전체 드래그 가능
    if (mode === 'placement') {
      header.draggable = true;
      header.style.cursor = 'grab';
      header.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'project', project }));
        e.dataTransfer.effectAllowed = 'move';
        header.classList.add('dragging');
      });
      header.addEventListener('dragend', () => header.classList.remove('dragging'));
    }

    group.appendChild(header);

    if (!isCollapsed) {
      Object.keys(companiesMap).sort().forEach(company => {
        group.appendChild(
          createCompanyGroup(company, companiesMap[company], mode, floorId, project, assignmentMap, floorMap)
        );
      });
    }

    return group;
  }

  function createCompanyGroup(company, people, mode, floorId, project, assignmentMap, floorMap) {
    const color = getGroupColor(company);
    const group = document.createElement('div');
    group.className = 'company-group';

    const collapseKey = mode + '_comp_' + company + '_' + (project || '') + (floorId || '');
    const isCollapsed = collapsedGroups[collapseKey] !== false;

    const header = document.createElement('div');
    header.className = 'team-header company-header-indent';
    header.style.borderLeftColor = color;

    header.innerHTML = `
      <span class="team-toggle">${isCollapsed ? '▶' : '▼'}</span>
      <span class="team-name" style="color: ${color}">${company}</span>
      <span class="team-count">(${people.length})</span>
    `;

    header.addEventListener('click', (e) => {
      if (e.defaultPrevented) return;
      collapsedGroups[collapseKey] = isCollapsed ? false : true;
      renderSidebar(document.getElementById('searchInput').value.trim());
    });

    // 배치 모드: 업체 헤더도 드래그 가능
    if (mode === 'placement') {
      header.draggable = true;
      header.style.cursor = 'grab';
      header.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'company', company, project }));
        e.dataTransfer.effectAllowed = 'move';
        header.classList.add('dragging');
      });
      header.addEventListener('dragend', () => header.classList.remove('dragging'));
    }

    group.appendChild(header);

    if (!isCollapsed) {
      const list = document.createElement('div');
      list.className = 'team-people company-people-indent';

      people.forEach(p => {
        const card = document.createElement('div');
        card.className = 'person-card';
        card.style.borderLeftColor = color;
        card.dataset.personId = p.id;

        const posText = p.position ? ` (${p.position})` : '';

        if (mode === 'info') {
          // 정보 모드: 배정 상태 표시, 클릭→상세
          const a = assignmentMap ? assignmentMap[p.id] : null;
          const floor = a && floorMap ? floorMap[a.floorId] : null;
          const statusHtml = a
            ? `<span class="person-status person-status-assigned">${floor ? floor.name : '배정'}</span>`
            : `<span class="person-status person-status-unassigned">미배정</span>`;

          card.innerHTML = `
            <div style="display:flex;align-items:center;gap:4px">
              <span class="person-name">${p.name}${posText}</span>
              ${statusHtml}
            </div>
          `;
          card.addEventListener('click', () => showPersonDetail(p.id));

        } else if (mode === 'placement') {
          // 배치 모드: 드래그 가능
          card.innerHTML = `<span class="person-name">${p.name}${posText}</span>`;
          card.draggable = true;
          card.style.cursor = 'grab';
          card.addEventListener('dragstart', (e) => {
            e.stopPropagation();
            e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'person', personId: p.id }));
            e.dataTransfer.effectAllowed = 'move';
            card.classList.add('dragging');
          });
          card.addEventListener('dragend', () => card.classList.remove('dragging'));
        }

        list.appendChild(card);
      });

      group.appendChild(list);
    }

    return group;
  }

  // ══════════════════════════════════════
  // 직접 입력
  // ══════════════════════════════════════

  function openAddBulkModal() {
    document.getElementById('addBulkText').value = '';
    document.getElementById('addBulkPreview').innerHTML = '';
    document.getElementById('addBulkModal').style.display = 'flex';
    document.getElementById('addBulkText').focus();
  }

  function parseBulkText(text) {
    return text.split('\n')
      .map(line => line.trim())
      .filter(line => line)
      .map(line => {
        const parts = line.split(/[,\t]/).map(s => s.trim());
        return {
          name: parts[0] || '',
          company: parts[1] || '',
          project: parts[2] || '',
          position: parts[3] || ''
        };
      })
      .filter(p => p.name);
  }

  function updateBulkPreview() {
    const parsed = parseBulkText(document.getElementById('addBulkText').value);
    const preview = document.getElementById('addBulkPreview');
    if (parsed.length === 0) { preview.innerHTML = ''; return; }
    const noComp = parsed.filter(p => !p.company).length;
    let html = `<span class="preview-count">${parsed.length}명 인식됨</span>`;
    if (noComp > 0) html += `<span class="preview-warn"> (업체 미입력 ${noComp}명)</span>`;
    preview.innerHTML = html;
  }

  function addBulkPeople() {
    const parsed = parseBulkText(document.getElementById('addBulkText').value);
    if (parsed.length === 0) { alert('추가할 인원이 없습니다.'); return; }

    const noComp = parsed.filter(p => !p.company);
    if (noComp.length > 0) {
      if (!confirm(`업체가 입력되지 않은 ${noComp.length}명은 "미지정"으로 추가됩니다.\n계속하시겠습니까?`)) return;
    }

    const state = Storage.load();
    migrateOldData(state);
    const existing = new Set(state.people.map(p => p.name + '|' + p.company));
    let added = 0;

    parsed.forEach((p, i) => {
      const company = p.company || '미지정';
      const project = p.project || '미지정';
      const key = p.name + '|' + company;
      if (!existing.has(key)) {
        state.people.push({
          id: 'person_' + Date.now() + '_' + i,
          name: p.name,
          company,
          project,
          position: p.position || '',
          extras: {}
        });
        existing.add(key);
        added++;
      }
    });

    Storage.save(state);
    renderSidebar();
    document.getElementById('addBulkModal').style.display = 'none';
    alert(`${added}명 추가됨 (중복 ${parsed.length - added}명 제외)`);
  }

  // ══════════════════════════════════════
  // 컨텍스트 메뉴
  // ══════════════════════════════════════

  function showContextMenu(x, y, items) {
    removeContextMenu();
    const menu = document.createElement('div');
    menu.className = 'context-menu';
    menu.id = 'contextMenu';
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';

    items.forEach(item => {
      const btn = document.createElement('button');
      btn.textContent = item.label;
      if (item.disabled) {
        btn.disabled = true;
        btn.style.opacity = '0.5';
        btn.style.cursor = 'default';
        btn.style.fontWeight = '600';
        btn.style.fontSize = '12px';
      } else {
        btn.addEventListener('click', () => {
          item.action();
          removeContextMenu();
        });
      }
      menu.appendChild(btn);
    });

    document.body.appendChild(menu);
    setTimeout(() => {
      document.addEventListener('click', removeContextMenu, { once: true });
    }, 0);
  }

  function removeContextMenu() {
    const menu = document.getElementById('contextMenu');
    if (menu) menu.remove();
  }

  return { init, renderSidebar, getGroupColor, getProjectColor, showContextMenu, removeContextMenu, showPersonDetail, hidePersonDetail };
})();
