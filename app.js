(() => {
  'use strict';

  const STORAGE_KEY = 'weightRecordAppDataV1';
  const THEME_KEY = 'weightRecordAppThemeV1';
  const LAST_PERSONAL_KEY = 'weightRecordAppLastPersonalV1';
  const DATA_VERSION = 1;
  const PRESET_VERSION = 1;
  const VALID_UNITS = ['kg', 'g'];
  let storageAvailable = true;

  const state = {
    data: loadData(),
    currentPersonalId: null,
    draftMode: true,
    draftUnit: 'kg',
    selectedDate: toDateKey(new Date()),
    visibleMonth: startOfMonth(new Date()),
    chartPoints: [],
    importedCsv: null
  };

  const el = {
    themeSelect: document.getElementById('themeSelect'),
    storageStatus: document.getElementById('storageStatus'),
    personalSelect: document.getElementById('personalSelect'),
    nicknameInput: document.getElementById('nicknameInput'),
    weightUnitSelect: document.getElementById('weightUnitSelect'),
    newPersonalButton: document.getElementById('newPersonalButton'),
    restorePresetButton: document.getElementById('restorePresetButton'),
    saveNicknameButton: document.getElementById('saveNicknameButton'),
    prevMonthButton: document.getElementById('prevMonthButton'),
    nextMonthButton: document.getElementById('nextMonthButton'),
    monthLabel: document.getElementById('monthLabel'),
    calendarGrid: document.getElementById('calendarGrid'),
    selectedDateLabel: document.getElementById('selectedDateLabel'),
    currentWeightDisplay: document.getElementById('currentWeightDisplay'),
    previousDiffDisplay: document.getElementById('previousDiffDisplay'),
    weightForm: document.getElementById('weightForm'),
    weightInputLabel: document.getElementById('weightInputLabel'),
    weightInput: document.getElementById('weightInput'),
    memoInput: document.getElementById('memoInput'),
    deleteEntryButton: document.getElementById('deleteEntryButton'),
    entryMessage: document.getElementById('entryMessage'),
    chartRangeSelect: document.getElementById('chartRangeSelect'),
    weightChart: document.getElementById('weightChart'),
    chartEmpty: document.getElementById('chartEmpty'),
    chartTooltip: document.getElementById('chartTooltip'),
    recordsTableBody: document.getElementById('recordsTableBody'),
    recordCountBadge: document.getElementById('recordCountBadge'),
    analyticsRangeSelect: document.getElementById('analyticsRangeSelect'),
    analyticsGrid: document.getElementById('analyticsGrid'),
    analyticsNote: document.getElementById('analyticsNote'),
    goalDateInput: document.getElementById('goalDateInput'),
    goalWeightLabel: document.getElementById('goalWeightLabel'),
    goalWeightInput: document.getElementById('goalWeightInput'),
    saveGoalButton: document.getElementById('saveGoalButton'),
    deleteGoalButton: document.getElementById('deleteGoalButton'),
    goalStatusBadge: document.getElementById('goalStatusBadge'),
    goalSummary: document.getElementById('goalSummary'),
    goalMessage: document.getElementById('goalMessage'),
    exportCurrentButton: document.getElementById('exportCurrentButton'),
    exportAllButton: document.getElementById('exportAllButton'),
    deleteCurrentButton: document.getElementById('deleteCurrentButton'),
    deleteAllButton: document.getElementById('deleteAllButton'),
    csvFileInput: document.getElementById('csvFileInput'),
    csvImportScopeSelect: document.getElementById('csvImportScopeSelect'),
    importCsvButton: document.getElementById('importCsvButton'),
    csvImportMessage: document.getElementById('csvImportMessage')
  };

  const missingElements = Object.entries(el)
    .filter(([, element]) => !element)
    .map(([name]) => name);

  if (missingElements.length > 0) {
    const message = `画面ファイルとスクリプトの構成が一致していません: ${missingElements.join(', ')}`;
    console.error(message);
    document.body.insertAdjacentHTML(
      'afterbegin',
      `<div role="alert" style="margin:16px;padding:16px;border:1px solid #b42318;border-radius:12px;background:#fff1f0;color:#7a271a;font-weight:700;">${message}<br>ZIPを空のフォルダへ展開し直してください。</div>`
    );
    return;
  }

  init();

  function init() {
    ensurePresetData();
    persist();

    const savedTheme = readStorage(THEME_KEY) || 'light';
    applyTheme(savedTheme);
    bindEvents();
    updateStorageStatus();

    const ids = getPersonalIds();
    const lastPersonalId = readStorage(LAST_PERSONAL_KEY);
    if (ids.length > 0) {
      state.currentPersonalId = lastPersonalId && state.data.personals[lastPersonalId] ? lastPersonalId : ids[0];
      state.draftMode = false;
      rememberCurrentPersonal();
    }
    renderAll();
  }

  function bindEvents() {
    el.themeSelect.addEventListener('change', () => applyTheme(el.themeSelect.value));
    el.personalSelect.addEventListener('change', handlePersonalChange);
    el.weightUnitSelect.addEventListener('change', handleUnitPreviewChange);
    el.newPersonalButton.addEventListener('click', beginNewPersonal);
    if (el.restorePresetButton) {
      el.restorePresetButton.addEventListener('click', restorePresetData);
    }
    el.saveNicknameButton.addEventListener('click', savePersonalSettings);
    el.prevMonthButton.addEventListener('click', () => changeMonth(-1));
    el.nextMonthButton.addEventListener('click', () => changeMonth(1));
    el.weightForm.addEventListener('submit', saveWeightEntry);
    el.deleteEntryButton.addEventListener('click', deleteSelectedEntry);
    el.chartRangeSelect.addEventListener('change', drawChart);
    el.analyticsRangeSelect.addEventListener('change', renderAnalytics);
    el.saveGoalButton.addEventListener('click', saveGoal);
    el.deleteGoalButton.addEventListener('click', deleteGoal);
    el.csvFileInput.addEventListener('change', prepareCsvImport);
    el.importCsvButton.addEventListener('click', importCsvData);
    el.exportCurrentButton.addEventListener('click', exportCurrentCsv);
    el.exportAllButton.addEventListener('click', exportAllCsv);
    el.deleteCurrentButton.addEventListener('click', deleteCurrentPersonal);
    el.deleteAllButton.addEventListener('click', deleteAllData);
    window.addEventListener('resize', debounce(drawChart, 120));
    el.weightChart.addEventListener('mousemove', showChartTooltip);
    el.weightChart.addEventListener('mouseleave', hideChartTooltip);
  }

  function createEmptyData() {
    return {
      version: DATA_VERSION,
      presetVersion: 0,
      nextPersonalNumber: 1,
      personals: {}
    };
  }

  function loadData() {
    try {
      const parsed = JSON.parse(readStorage(STORAGE_KEY));
      if (!parsed || typeof parsed !== 'object' || !parsed.personals || typeof parsed.personals !== 'object') {
        return createEmptyData();
      }

      const data = {
        version: DATA_VERSION,
        presetVersion: Number(parsed.presetVersion) || 0,
        nextPersonalNumber: Number(parsed.nextPersonalNumber) || 1,
        personals: {}
      };

      Object.entries(parsed.personals).forEach(([id, personal]) => {
        if (!personal || typeof personal !== 'object') return;
        const records = {};
        Object.entries(personal.records || {}).forEach(([dateKey, record]) => {
          const weightGrams = Math.round(Number(record?.weightGrams));
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !Number.isFinite(weightGrams) || weightGrams <= 0) return;
          records[dateKey] = {
            date: dateKey,
            weightGrams,
            memo: String(record.memo || ''),
            createdAt: String(record.createdAt || ''),
            updatedAt: String(record.updatedAt || '')
          };
        });

        data.personals[id] = {
          id,
          nickname: String(personal.nickname || ''),
          unit: normalizeUnit(personal.unit),
          presetKey: personal.presetKey ? String(personal.presetKey) : undefined,
          createdAt: String(personal.createdAt || ''),
          updatedAt: String(personal.updatedAt || ''),
          records,
          goal: normalizeGoal(personal.goal)
        };
      });

      const maxIdNumber = Object.keys(data.personals).reduce((max, id) => Math.max(max, numericId(id)), 0);
      data.nextPersonalNumber = Math.max(data.nextPersonalNumber, maxIdNumber + 1);
      return data;
    } catch (error) {
      console.warn('保存データを読み込めませんでした。', error);
      return createEmptyData();
    }
  }

  function persist() {
    const saved = writeStorage(STORAGE_KEY, JSON.stringify(state.data));
    updateStorageStatus();
    return saved;
  }

  function readStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      storageAvailable = false;
      console.warn('ローカルストレージを読み込めませんでした。', error);
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
      storageAvailable = true;
      return true;
    } catch (error) {
      storageAvailable = false;
      console.warn('ローカルストレージへ保存できませんでした。', error);
      return false;
    }
  }

  function updateStorageStatus() {
    if (!el?.storageStatus) return;
    el.storageStatus.textContent = storageAvailable ? 'ローカル保存' : '保存利用不可';
    el.storageStatus.title = storageAvailable
      ? 'データはこのブラウザのローカルストレージに保存されます。'
      : 'ブラウザ設定によりローカルストレージを利用できません。HTTPでの起動をお試しください。';
    el.storageStatus.classList.toggle('is-error', !storageAvailable);
  }

  function ensurePresetData() {
    if (state.data.presetVersion >= PRESET_VERSION) return;
    createMissingPresetData();
    state.data.presetVersion = PRESET_VERSION;
  }

  function getPresetDefinitions() {
    return [
      {
        nickname: '動作確認：成人男性（1年）',
        unit: 'kg',
        presetKey: 'adult_demo_year',
        generator: generateAdultPresetWeight
      },
      {
        nickname: '動作確認：0歳〜1歳（1年）',
        unit: 'g',
        presetKey: 'infant_demo_year',
        generator: generateInfantPresetWeight
      }
    ];
  }

  function createMissingPresetData() {
    const restoredIds = [];
    getPresetDefinitions().forEach(definition => {
      if (findPersonalByPresetKey(definition.presetKey)) return;
      restoredIds.push(createPresetPersonal(definition));
    });
    return restoredIds;
  }

  function hasMissingPresetData() {
    return getPresetDefinitions().some(definition => !findPersonalByPresetKey(definition.presetKey));
  }

  function restorePresetData() {
    if (!hasMissingPresetData()) return;

    const restoredIds = createMissingPresetData();
    state.data.presetVersion = PRESET_VERSION;

    if (!getCurrentPersonal() && restoredIds.length > 0) {
      state.currentPersonalId = restoredIds[0];
      state.draftMode = false;
    }

    persist();
    el.entryMessage.textContent = `${restoredIds.length}件の動作確認用プリセットを復活しました。`;
    renderAll();
  }

  function findPersonalByPresetKey(presetKey) {
    return Object.values(state.data.personals).find(personal => personal.presetKey === presetKey) || null;
  }

  function createPresetPersonal({ nickname, unit, presetKey, generator }) {
    const id = allocatePersonalId();
    const now = new Date().toISOString();
    const records = {};
    const startDate = addDays(new Date(), -364);

    for (let index = 0; index < 365; index += 1) {
      const date = addDays(startDate, index);
      const dateKey = toDateKey(date);
      records[dateKey] = {
        date: dateKey,
        weightGrams: generator(index, 364),
        memo: index === 0 ? '動作確認用の架空データです。健康判断には使用しないでください。' : '',
        createdAt: now,
        updatedAt: now
      };
    }

    state.data.personals[id] = {
      id,
      nickname,
      unit,
      presetKey,
      createdAt: now,
      updatedAt: now,
      records,
      goal: null
    };
    return id;
  }

  function generateAdultPresetWeight(index, lastIndex) {
    const progress = index / lastIndex;
    const trendKg = 78.4 - 1.9 * progress;
    const monthlyWave = 0.55 * Math.sin(index * Math.PI * 2 / 31);
    const weeklyWave = 0.22 * Math.sin(index * Math.PI * 2 / 7 + 0.8);
    const noise = deterministicNoise(index, 17) * 0.16;
    return Math.round((trendKg + monthlyWave + weeklyWave + noise) * 10) * 100;
  }

  function generateInfantPresetWeight(index, lastIndex) {
    const anchors = [2945, 4620, 5625, 6345, 6975, 7420, 7765, 8045, 8270, 8465, 8640, 8815, 8995];
    const monthPosition = index / lastIndex * 12;
    const lower = Math.min(11, Math.floor(monthPosition));
    const ratio = monthPosition - lower;
    const base = anchors[lower] + (anchors[lower + 1] - anchors[lower]) * ratio;
    const wave = 12 * Math.sin(index * Math.PI * 2 / 19) + deterministicNoise(index, 41) * 8;
    return Math.max(2500, Math.round((base + wave) / 5) * 5);
  }

  function deterministicNoise(index, seed) {
    const value = Math.sin((index + 1) * (12.9898 + seed) + seed * 78.233) * 43758.5453;
    return (value - Math.floor(value)) * 2 - 1;
  }

  function allocatePersonalId() {
    const id = `P${String(state.data.nextPersonalNumber).padStart(4, '0')}`;
    state.data.nextPersonalNumber += 1;
    return id;
  }

  function getPersonalIds() {
    return Object.keys(state.data.personals).sort((a, b) => numericId(a) - numericId(b));
  }

  function numericId(id) {
    return Number(String(id).replace(/\D/g, '')) || 0;
  }

  function createPersonalIfNeeded(unit = 'kg') {
    if (!state.draftMode && state.currentPersonalId && state.data.personals[state.currentPersonalId]) {
      return state.currentPersonalId;
    }

    const id = allocatePersonalId();
    const now = new Date().toISOString();
    state.data.personals[id] = {
      id,
      nickname: '',
      unit: normalizeUnit(unit),
      createdAt: now,
      updatedAt: now,
      records: {},
      goal: null
    };
    state.currentPersonalId = id;
    state.draftMode = false;
    rememberCurrentPersonal();
    persist();
    return id;
  }

  function getCurrentPersonal() {
    if (!state.currentPersonalId) return null;
    return state.data.personals[state.currentPersonalId] || null;
  }

  function getActiveUnit() {
    return normalizeUnit(el.weightUnitSelect?.value || state.draftUnit || getCurrentPersonal()?.unit);
  }

  function normalizeUnit(unit) {
    return VALID_UNITS.includes(unit) ? unit : 'kg';
  }

  function renderAll() {
    renderPersonalSelect();
    renderPersonalSettings();
    renderWeightViews();
    updateActionButtons();
  }

  function renderWeightViews() {
    document.querySelector('.chart-panel')?.classList.toggle('unit-g', getActiveUnit() === 'g');
    renderCalendar();
    renderEntryForm();
    renderRecords();
    renderAnalytics();
    renderGoal();
    requestAnimationFrame(drawChart);
  }

  function renderPersonalSelect() {
    const ids = getPersonalIds();
    el.personalSelect.innerHTML = '';

    if (state.draftMode || ids.length === 0) {
      const option = document.createElement('option');
      option.value = '__new__';
      option.textContent = '新規（未採番）';
      el.personalSelect.appendChild(option);
    }

    ids.forEach(id => {
      const personal = state.data.personals[id];
      const option = document.createElement('option');
      option.value = id;
      const presetLabel = personal.presetKey ? '［プリセット］' : '';
      option.textContent = `${id}｜${personal.nickname || 'ニックネーム未設定'} ${presetLabel}`.trim();
      el.personalSelect.appendChild(option);
    });

    el.personalSelect.value = state.draftMode ? '__new__' : state.currentPersonalId;
  }

  function renderPersonalSettings() {
    const personal = getCurrentPersonal();
    if (state.draftMode) {
      el.nicknameInput.value = '';
      el.weightUnitSelect.value = state.draftUnit;
    } else {
      el.nicknameInput.value = personal?.nickname || '';
      el.weightUnitSelect.value = normalizeUnit(personal?.unit);
    }
  }

  function handlePersonalChange() {
    if (el.personalSelect.value === '__new__') {
      beginNewPersonal();
      return;
    }
    state.currentPersonalId = el.personalSelect.value;
    state.draftMode = false;
    rememberCurrentPersonal();
    el.entryMessage.textContent = '';
    renderAll();
  }

  function handleUnitPreviewChange() {
    if (state.draftMode) state.draftUnit = getActiveUnit();
    renderWeightViews();
  }

  function beginNewPersonal() {
    state.currentPersonalId = null;
    state.draftMode = true;
    writeStorage(LAST_PERSONAL_KEY, '');
    state.draftUnit = 'kg';
    el.entryMessage.textContent = 'ニックネームまたは体重を保存すると、パーソナルIDが採番されます。';
    renderAll();
  }

  function savePersonalSettings() {
    const nickname = el.nicknameInput.value.trim();
    const unit = getActiveUnit();
    if (!nickname && state.draftMode) {
      el.entryMessage.textContent = '新規作成時は、ニックネームを入力するか体重を登録してください。';
      return;
    }

    const id = createPersonalIfNeeded(unit);
    const personal = state.data.personals[id];
    personal.nickname = nickname;
    personal.unit = unit;
    personal.updatedAt = new Date().toISOString();
    persist();
    el.entryMessage.textContent = `${id} の設定を保存しました。`;
    renderAll();
  }

  function changeMonth(delta) {
    state.visibleMonth = new Date(state.visibleMonth.getFullYear(), state.visibleMonth.getMonth() + delta, 1);
    renderCalendar();
  }

  function renderCalendar() {
    const year = state.visibleMonth.getFullYear();
    const month = state.visibleMonth.getMonth();
    const unit = getActiveUnit();
    el.monthLabel.textContent = `${year}年${month + 1}月`;
    el.calendarGrid.innerHTML = '';

    const firstGridDate = new Date(year, month, 1 - new Date(year, month, 1).getDay());
    const personal = getCurrentPersonal();

    for (let i = 0; i < 42; i += 1) {
      const date = addDays(firstGridDate, i);
      const dateKey = toDateKey(date);
      const record = personal?.records?.[dateKey];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'calendar-day';
      if (date.getMonth() !== month) button.classList.add('other-month');
      if (date.getDay() === 0 || date.getDay() === 6) button.classList.add('weekend');
      if (dateKey === toDateKey(new Date())) button.classList.add('today');
      if (dateKey === state.selectedDate) button.classList.add('selected');

      const weightMarkup = record
        ? `<span class="record-dot"></span><span class="day-weight">${formatWeightWithUnit(record.weightGrams, unit, false)}</span>`
        : '';
      button.innerHTML = `<span class="day-number">${date.getDate()}</span>${weightMarkup}`;
      button.addEventListener('click', () => {
        state.selectedDate = dateKey;
        if (date.getMonth() !== month) state.visibleMonth = startOfMonth(date);
        el.entryMessage.textContent = '';
        renderCalendar();
        renderEntryForm();
      });
      el.calendarGrid.appendChild(button);
    }
  }

  function renderEntryForm() {
    const personal = getCurrentPersonal();
    const record = personal?.records?.[state.selectedDate];
    const unit = getActiveUnit();
    configureWeightInput(unit);

    el.selectedDateLabel.textContent = formatDateJapanese(state.selectedDate);
    el.weightInput.value = record ? formatWeightValue(record.weightGrams, unit) : '';
    el.memoInput.value = record ? record.memo || '' : '';
    el.currentWeightDisplay.textContent = record ? formatWeightWithUnit(record.weightGrams, unit) : '—';

    const diffGrams = record ? calculatePreviousDifferenceGrams(personal.records, state.selectedDate) : null;
    el.previousDiffDisplay.textContent = diffGrams === null ? '—' : formatDifference(diffGrams, unit);
    el.previousDiffDisplay.className = getDifferenceClass(diffGrams, unit);
    el.deleteEntryButton.disabled = !record;
  }

  function configureWeightInput(unit) {
    el.weightInputLabel.textContent = `体重（${unit}）`;
    if (unit === 'g') {
      el.weightInput.min = '100';
      el.weightInput.max = '500000';
      el.weightInput.step = '1';
      el.weightInput.inputMode = 'numeric';
      el.weightInput.placeholder = '例：3456';
    } else {
      el.weightInput.min = '0.1';
      el.weightInput.max = '500';
      el.weightInput.step = '0.1';
      el.weightInput.inputMode = 'decimal';
      el.weightInput.placeholder = '例：65.4';
    }
  }

  function saveWeightEntry(event) {
    event.preventDefault();
    const unit = getActiveUnit();
    const parsed = parseWeightInput(el.weightInput.value, unit);
    if (!parsed.ok) {
      el.entryMessage.textContent = parsed.message;
      return;
    }

    const id = createPersonalIfNeeded(unit);
    const personal = state.data.personals[id];
    personal.nickname = el.nicknameInput.value.trim();
    personal.unit = unit;

    const now = new Date().toISOString();
    const existing = personal.records[state.selectedDate];
    personal.records[state.selectedDate] = {
      date: state.selectedDate,
      weightGrams: parsed.weightGrams,
      memo: el.memoInput.value.trim(),
      createdAt: existing?.createdAt || now,
      updatedAt: now
    };
    personal.updatedAt = now;
    persist();
    el.entryMessage.textContent = `${formatDateJapanese(state.selectedDate)} の記録を保存しました。`;
    renderAll();
  }

  function parseWeightInput(rawValue, unit) {
    const value = Number(rawValue);
    if (!Number.isFinite(value)) {
      return { ok: false, message: '体重を数値で入力してください。' };
    }

    if (unit === 'g') {
      if (!Number.isInteger(value)) {
        return { ok: false, message: 'gの場合は、3456gのように整数で入力してください。' };
      }
      if (value < 100 || value > 500000) {
        return { ok: false, message: '体重は100〜500000gの範囲で入力してください。' };
      }
      return { ok: true, weightGrams: value };
    }

    if (value < 0.1 || value > 500) {
      return { ok: false, message: '体重は0.1〜500.0kgの範囲で入力してください。' };
    }
    if (Math.abs(value * 10 - Math.round(value * 10)) > 0.000001) {
      return { ok: false, message: 'kgの場合は、小数第1位までで入力してください。' };
    }
    return { ok: true, weightGrams: Math.round(value * 1000) };
  }

  function deleteSelectedEntry() {
    const personal = getCurrentPersonal();
    if (!personal?.records?.[state.selectedDate]) return;
    if (!window.confirm(`${formatDateJapanese(state.selectedDate)} の体重記録を削除しますか？`)) return;
    delete personal.records[state.selectedDate];
    personal.updatedAt = new Date().toISOString();
    persist();
    el.entryMessage.textContent = '選択日の記録を削除しました。';
    renderAll();
  }

  function calculatePreviousDifferenceGrams(records, dateKey) {
    const previousKey = toDateKey(addDays(parseDateKey(dateKey), -1));
    if (!records[previousKey] || !records[dateKey]) return null;
    return Math.round(Number(records[dateKey].weightGrams) - Number(records[previousKey].weightGrams));
  }

  function getSortedRecords(personal) {
    if (!personal) return [];
    return Object.values(personal.records || {}).sort((a, b) => a.date.localeCompare(b.date));
  }

  function renderRecords() {
    const personal = getCurrentPersonal();
    const records = getSortedRecords(personal).reverse();
    const unit = getActiveUnit();
    el.recordsTableBody.innerHTML = '';
    el.recordCountBadge.textContent = `${records.length}件`;

    if (records.length === 0) {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td colspan="5" class="empty-table">登録された体重実績はありません。</td>';
      el.recordsTableBody.appendChild(tr);
      return;
    }

    records.forEach(record => {
      const diffGrams = calculatePreviousDifferenceGrams(personal.records, record.date);
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${escapeHtml(formatDateJapanese(record.date))}</td>
        <td><strong>${formatWeightWithUnit(record.weightGrams, unit)}</strong></td>
        <td class="${getDifferenceClass(diffGrams, unit)}">${diffGrams === null ? '—' : formatDifference(diffGrams, unit)}</td>
        <td>${escapeHtml(record.memo || '—')}</td>
        <td><button type="button" class="table-button">編集</button></td>
      `;
      tr.querySelector('button').addEventListener('click', () => {
        state.selectedDate = record.date;
        state.visibleMonth = startOfMonth(parseDateKey(record.date));
        renderCalendar();
        renderEntryForm();
        document.querySelector('.input-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      el.recordsTableBody.appendChild(tr);
    });
  }

  function updateActionButtons() {
    const hasCurrent = Boolean(getCurrentPersonal());
    const hasAny = getPersonalIds().length > 0;
    el.exportCurrentButton.disabled = !hasCurrent;
    el.deleteCurrentButton.disabled = !hasCurrent;
    el.exportAllButton.disabled = !hasAny;
    el.deleteAllButton.disabled = !hasAny;
    if (el.restorePresetButton) {
      el.restorePresetButton.disabled = !hasMissingPresetData();
    }
  }

  function drawChart() {
    const canvas = el.weightChart;
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const personal = getCurrentPersonal();
    const unit = getActiveUnit();
    let records = getSortedRecords(personal);
    const range = el.chartRangeSelect.value;
    if (range !== 'all') {
      const cutoff = addDays(new Date(), -Number(range) + 1);
      cutoff.setHours(0, 0, 0, 0);
      records = records.filter(record => parseDateKey(record.date) >= cutoff);
    }

    if (records.length === 0) {
      el.chartEmpty.hidden = false;
      state.chartPoints = [];
      return;
    }
    el.chartEmpty.hidden = true;

    const styles = getComputedStyle(document.documentElement);
    const colors = {
      primary: styles.getPropertyValue('--primary').trim(),
      muted: styles.getPropertyValue('--muted').trim(),
      grid: styles.getPropertyValue('--chart-grid').trim(),
      increase: styles.getPropertyValue('--increase').trim(),
      decrease: styles.getPropertyValue('--decrease').trim(),
      same: styles.getPropertyValue('--same').trim(),
      surface: styles.getPropertyValue('--surface').trim()
    };

    const width = rect.width;
    const height = rect.height;
    const pad = { left: unit === 'g' ? 66 : 56, right: 22, top: 26, bottom: 46 };
    const chartW = width - pad.left - pad.right;
    const chartH = height - pad.top - pad.bottom;
    const values = records.map(record => weightToUnitValue(record.weightGrams, unit));
    const bounds = calculateChartBounds(values, unit);
    const min = bounds.min;
    const max = bounds.max;

    ctx.font = '12px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
    ctx.lineWidth = 1;
    ctx.textBaseline = 'middle';

    const ticks = 5;
    for (let i = 0; i <= ticks; i += 1) {
      const y = pad.top + chartH * i / ticks;
      const value = max - (max - min) * i / ticks;
      ctx.strokeStyle = colors.grid;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(width - pad.right, y);
      ctx.stroke();
      ctx.fillStyle = colors.muted;
      ctx.textAlign = 'right';
      ctx.fillText(formatAxisValue(value, unit), pad.left - 9, y);
    }

    const pointX = index => records.length === 1 ? pad.left + chartW / 2 : pad.left + chartW * index / (records.length - 1);
    const pointY = value => pad.top + (max - value) / (max - min) * chartH;

    const maxLabels = Math.max(2, Math.floor(chartW / 85));
    const labelStep = Math.max(1, Math.ceil(records.length / maxLabels));
    records.forEach((record, index) => {
      if (index % labelStep !== 0 && index !== records.length - 1) return;
      const x = pointX(index);
      ctx.fillStyle = colors.muted;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(formatShortDate(record.date), x, height - pad.bottom + 13);
    });

    if (records.length > 1) {
      ctx.strokeStyle = colors.primary;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      records.forEach((record, index) => {
        const x = pointX(index);
        const y = pointY(weightToUnitValue(record.weightGrams, unit));
        if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    const pointRadius = records.length > 180 ? 2.2 : records.length > 90 ? 3.2 : 5.5;
    state.chartPoints = records.map((record, index) => {
      const x = pointX(index);
      const y = pointY(weightToUnitValue(record.weightGrams, unit));
      const diffGrams = calculatePreviousDifferenceGrams(personal.records, record.date);
      const color = diffGrams === null || diffGrams === 0 ? colors.same : getDifferenceColor(diffGrams, unit, colors);
      ctx.fillStyle = color;
      ctx.strokeStyle = colors.surface;
      ctx.lineWidth = pointRadius >= 5 ? 3 : 1.5;
      ctx.beginPath();
      ctx.arc(x, y, pointRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      return { x, y, record, diffGrams, unit };
    });

    ctx.save();
    ctx.translate(15, pad.top + chartH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = colors.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`体重（${unit}）`, 0, 0);
    ctx.restore();
  }

  function calculateChartBounds(values, unit) {
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    if (unit === 'g') {
      const spread = rawMax - rawMin;
      const margin = Math.max(100, spread * 0.08);
      let min = Math.max(0, Math.floor((rawMin - margin) / 100) * 100);
      let max = Math.ceil((rawMax + margin) / 100) * 100;
      if (max - min < 500) {
        min = Math.max(0, min - 250);
        max += 250;
      }
      return { min, max };
    }

    let min = Math.floor((rawMin - 1) * 2) / 2;
    let max = Math.ceil((rawMax + 1) * 2) / 2;
    if (max - min < 2) {
      min -= 1;
      max += 1;
    }
    return { min, max };
  }

  function showChartTooltip(event) {
    if (state.chartPoints.length === 0) return;
    const rect = el.weightChart.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    let nearest = null;
    let nearestDistance = Infinity;
    state.chartPoints.forEach(point => {
      const distance = Math.hypot(point.x - x, point.y - y);
      if (distance < nearestDistance) {
        nearest = point;
        nearestDistance = distance;
      }
    });
    if (!nearest || nearestDistance > 28) {
      hideChartTooltip();
      return;
    }

    const diffText = nearest.diffGrams === null ? '比較なし' : formatDifference(nearest.diffGrams, nearest.unit);
    el.chartTooltip.innerHTML = `<strong>${escapeHtml(formatDateJapanese(nearest.record.date))}</strong><br>${formatWeightWithUnit(nearest.record.weightGrams, nearest.unit)}<br>前日差：${diffText}${nearest.record.memo ? `<br>メモ：${escapeHtml(nearest.record.memo)}` : ''}`;
    el.chartTooltip.hidden = false;
    const tooltipWidth = el.chartTooltip.offsetWidth;
    const left = Math.min(rect.width - tooltipWidth - 10, Math.max(10, nearest.x + 12));
    const top = Math.max(10, nearest.y - 74);
    el.chartTooltip.style.left = `${left}px`;
    el.chartTooltip.style.top = `${top}px`;
  }

  function hideChartTooltip() {
    el.chartTooltip.hidden = true;
  }

  function exportCurrentCsv() {
    const personal = getCurrentPersonal();
    if (!personal) return;
    downloadCsv(buildCsv([personal]), `weight_records_${personal.id}_${timestamp()}.csv`);
  }

  function exportAllCsv() {
    const personals = getPersonalIds().map(id => state.data.personals[id]);
    if (personals.length === 0) return;
    downloadCsv(buildCsv(personals), `weight_records_all_${timestamp()}.csv`);
  }

  function buildCsv(personals) {
    const rows = [[
      'personal_id',
      'nickname',
      'preferred_unit',
      'preset_type',
      'goal_date',
      'goal_weight_value',
      'goal_weight_unit',
      'goal_weight_grams',
      'date',
      'weight_value',
      'weight_unit',
      'weight_grams',
      'previous_day_difference_value',
      'previous_day_difference_unit',
      'previous_day_difference_grams',
      'memo',
      'created_at',
      'updated_at'
    ]];

    personals.forEach(personal => {
      const unit = normalizeUnit(personal.unit);
      const records = getSortedRecords(personal);
      if (records.length === 0) {
        rows.push([
          personal.id, personal.nickname, unit, personal.presetKey || '', personal.goal?.date || '', personal.goal ? formatWeightValue(personal.goal.weightGrams, unit) : '', unit, personal.goal?.weightGrams || '', '', '', unit, '', '', unit, '', '', personal.createdAt, personal.updatedAt
        ]);
        return;
      }

      records.forEach(record => {
        const diffGrams = calculatePreviousDifferenceGrams(personal.records, record.date);
        rows.push([
          personal.id,
          personal.nickname,
          unit,
          personal.presetKey || '',
          personal.goal?.date || '',
          personal.goal ? formatWeightValue(personal.goal.weightGrams, unit) : '',
          unit,
          personal.goal?.weightGrams || '',
          record.date,
          formatWeightValue(record.weightGrams, unit),
          unit,
          record.weightGrams,
          diffGrams === null ? '' : formatDifferenceValue(diffGrams, unit),
          unit,
          diffGrams === null ? '' : diffGrams,
          record.memo || '',
          record.createdAt || '',
          record.updatedAt || ''
        ]);
      });
    });
    return '\uFEFF' + rows.map(row => row.map(csvEscape).join(',')).join('\r\n');
  }

  function downloadCsv(content, filename) {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  function deleteCurrentPersonal() {
    const personal = getCurrentPersonal();
    if (!personal) return;
    const label = `${personal.id}${personal.nickname ? `（${personal.nickname}）` : ''}`;
    if (!window.confirm(`${label} と、その全体重記録を削除しますか？\nこの操作は元に戻せません。`)) return;
    delete state.data.personals[personal.id];
    persist();
    const ids = getPersonalIds();
    state.currentPersonalId = ids[0] || null;
    state.draftMode = ids.length === 0;
    rememberCurrentPersonal();
    state.draftUnit = 'kg';
    el.entryMessage.textContent = `${label} を削除しました。`;
    renderAll();
  }

  function deleteAllData() {
    if (!window.confirm('すべてのパーソナルID、ニックネーム、体重実績を削除しますか？\n動作確認用プリセットも削除されます。\nこの操作は元に戻せません。')) return;
    if (!window.confirm('最終確認です。本当に全データを削除しますか？')) return;
    state.data = {
      version: DATA_VERSION,
      presetVersion: PRESET_VERSION,
      nextPersonalNumber: 1,
      personals: {}
    };
    state.currentPersonalId = null;
    state.draftMode = true;
    writeStorage(LAST_PERSONAL_KEY, '');
    state.draftUnit = 'kg';
    persist();
    el.entryMessage.textContent = 'すべてのデータを削除しました。';
    renderAll();
  }

  function rememberCurrentPersonal() {
    writeStorage(LAST_PERSONAL_KEY, state.currentPersonalId || '');
  }

  function getDifferenceClass(diffGrams, unit) {
    if (diffGrams === null || diffGrams === 0) return 'diff-same';
    if (unit === 'g') return diffGrams > 0 ? 'diff-down' : 'diff-up';
    return diffGrams > 0 ? 'diff-up' : 'diff-down';
  }

  function getDifferenceColor(diffGrams, unit, colors) {
    if (unit === 'g') return diffGrams > 0 ? colors.decrease : colors.increase;
    return diffGrams > 0 ? colors.increase : colors.decrease;
  }

  function normalizeGoal(goal) {
    if (!goal || !/^\d{4}-\d{2}-\d{2}$/.test(String(goal.date || ''))) return null;
    const weightGrams = Math.round(Number(goal.weightGrams));
    if (!Number.isFinite(weightGrams) || weightGrams <= 0) return null;
    return { date: String(goal.date), weightGrams, updatedAt: String(goal.updatedAt || '') };
  }

  function filterRecordsByRange(records, rangeValue) {
    if (rangeValue === 'all') return records;
    const cutoff = addDays(new Date(), -Number(rangeValue) + 1);
    cutoff.setHours(0, 0, 0, 0);
    return records.filter(record => parseDateKey(record.date) >= cutoff);
  }

  function renderAnalytics() {
    const personal = getCurrentPersonal();
    const unit = getActiveUnit();
    const records = filterRecordsByRange(getSortedRecords(personal), el.analyticsRangeSelect.value);
    el.analyticsGrid.innerHTML = '';
    if (records.length === 0) {
      el.analyticsGrid.innerHTML = '<div class="metric-card wide"><span>集計結果</span><strong>対象期間の登録がありません</strong></div>';
      el.analyticsNote.textContent = '平均増減は、期間内で日付が連続する登録同士の前日差を平均します。';
      return;
    }

    const weights = records.map(record => record.weightGrams);
    const diffs = [];
    records.forEach(record => {
      const diff = calculatePreviousDifferenceGrams(personal.records, record.date);
      if (diff !== null) diffs.push(diff);
    });
    const averageDiff = diffs.length ? diffs.reduce((sum, value) => sum + value, 0) / diffs.length : null;
    const netChange = records.length > 1 ? records[records.length - 1].weightGrams - records[0].weightGrams : null;
    const averageWeight = weights.reduce((sum, value) => sum + value, 0) / weights.length;
    const metrics = [
      ['総登録件数', `${records.length}件`],
      ['比較可能件数', `${diffs.length}件`],
      ['増加件数', `${diffs.filter(value => value > 0).length}件`],
      ['減少件数', `${diffs.filter(value => value < 0).length}件`],
      ['変化なし', `${diffs.filter(value => value === 0).length}件`],
      ['平均増減', averageDiff === null ? '—' : formatDifference(Math.round(averageDiff), unit)],
      ['期間内の純増減', netChange === null ? '—' : formatDifference(netChange, unit)],
      ['最大値', formatWeightWithUnit(Math.max(...weights), unit)],
      ['最小値', formatWeightWithUnit(Math.min(...weights), unit)],
      ['平均値', formatWeightWithUnit(Math.round(averageWeight), unit)]
    ];
    metrics.forEach(([label, value]) => {
      const card = document.createElement('div');
      card.className = 'metric-card';
      card.innerHTML = `<span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong>`;
      el.analyticsGrid.appendChild(card);
    });
    el.analyticsNote.textContent = `${formatDateJapanese(records[0].date)}〜${formatDateJapanese(records[records.length - 1].date)}を集計。平均増減は、日付が連続する登録同士の前日差の平均です。`;
  }

  function configureGoalInput(unit) {
    el.goalWeightLabel.textContent = `目標体重（${unit}）`;
    if (unit === 'g') {
      el.goalWeightInput.min = '100';
      el.goalWeightInput.max = '500000';
      el.goalWeightInput.step = '1';
      el.goalWeightInput.placeholder = '例：9000';
    } else {
      el.goalWeightInput.min = '0.1';
      el.goalWeightInput.max = '500';
      el.goalWeightInput.step = '0.1';
      el.goalWeightInput.placeholder = '例：65.0';
    }
  }

  function renderGoal() {
    const personal = getCurrentPersonal();
    const unit = getActiveUnit();
    configureGoalInput(unit);
    const goal = personal?.goal || null;
    el.goalDateInput.value = goal?.date || '';
    el.goalWeightInput.value = goal ? formatWeightValue(goal.weightGrams, unit) : '';
    el.deleteGoalButton.disabled = !goal;
    el.saveGoalButton.disabled = !personal;
    el.goalDateInput.disabled = !personal;
    el.goalWeightInput.disabled = !personal;
    el.goalStatusBadge.textContent = goal ? '設定済み' : '未設定';
    el.goalSummary.innerHTML = '';
    if (!personal) {
      el.goalSummary.innerHTML = '<div class="goal-summary-card"><span>案内</span><strong>パーソナルIDを作成すると目標を設定できます。</strong></div>';
      return;
    }
    if (!goal) {
      el.goalSummary.innerHTML = '<div class="goal-summary-card"><span>案内</span><strong>目標日付と目標体重を入力してください。</strong></div>';
      return;
    }
    const records = getSortedRecords(personal);
    const latest = records.at(-1);
    const today = new Date(); today.setHours(0,0,0,0);
    const targetDate = parseDateKey(goal.date); targetDate.setHours(0,0,0,0);
    const remainingDays = Math.ceil((targetDate - today) / 86400000);
    const required = latest && remainingDays > 0 ? (goal.weightGrams - latest.weightGrams) / remainingDays : null;
    const items = [
      ['目標日', formatDateJapanese(goal.date)],
      ['目標体重', formatWeightWithUnit(goal.weightGrams, unit)],
      ['残日数', remainingDays >= 0 ? `${remainingDays}日` : `${Math.abs(remainingDays)}日超過`],
      ['現在値', latest ? `${formatWeightWithUnit(latest.weightGrams, unit)}（${formatDateJapanese(latest.date)}）` : '記録なし'],
      ['目標までの差', latest ? formatDifference(goal.weightGrams - latest.weightGrams, unit) : '—'],
      ['必要な平均増減', required === null ? '—' : `${formatDifference(Math.round(required), unit)}／日`]
    ];
    items.forEach(([label, value]) => {
      const card = document.createElement('div');
      card.className = 'goal-summary-card';
      card.innerHTML = `<span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong>`;
      el.goalSummary.appendChild(card);
    });
  }

  function saveGoal() {
    const personal = getCurrentPersonal();
    if (!personal) return;
    const date = el.goalDateInput.value;
    const parsed = parseWeightInput(el.goalWeightInput.value, getActiveUnit());
    if (!date) { el.goalMessage.textContent = '目標日付を入力してください。'; return; }
    if (!parsed.ok) { el.goalMessage.textContent = parsed.message; return; }
    personal.goal = { date, weightGrams: parsed.weightGrams, updatedAt: new Date().toISOString() };
    personal.updatedAt = new Date().toISOString();
    persist();
    el.goalMessage.textContent = '目標を保存しました。';
    renderGoal();
  }

  function deleteGoal() {
    const personal = getCurrentPersonal();
    if (!personal?.goal) return;
    if (!window.confirm('設定中の目標を削除しますか？')) return;
    personal.goal = null;
    personal.updatedAt = new Date().toISOString();
    persist();
    el.goalMessage.textContent = '目標を削除しました。';
    renderGoal();
  }

  async function prepareCsvImport() {
    const file = el.csvFileInput.files?.[0];
    state.importedCsv = null;
    el.csvImportScopeSelect.innerHTML = '<option value="all">ファイル全体</option>';
    el.csvImportScopeSelect.disabled = true;
    el.importCsvButton.disabled = true;
    el.csvImportMessage.textContent = '';
    if (!file) return;
    try {
      const text = await file.text();
      const rows = parseCsv(text.replace(/^\uFEFF/, ''));
      if (rows.length < 2) throw new Error('データ行がありません。');
      const headers = rows[0].map(value => value.trim());
      const required = ['personal_id', 'nickname', 'preferred_unit', 'date', 'weight_grams'];
      const missing = required.filter(name => !headers.includes(name));
      if (missing.length) throw new Error(`必要な列がありません: ${missing.join(', ')}`);
      const objects = rows.slice(1).filter(row => row.some(value => value !== '')).map(row => Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ''])));
      const ids = [...new Set(objects.map(row => row.personal_id).filter(Boolean))];
      if (!ids.length) throw new Error('パーソナルIDを確認できません。');
      ids.forEach(id => {
        const option = document.createElement('option');
        option.value = id;
        const sample = objects.find(row => row.personal_id === id);
        option.textContent = `${id}｜${sample?.nickname || 'ニックネーム未設定'}`;
        el.csvImportScopeSelect.appendChild(option);
      });
      state.importedCsv = { objects, ids };
      el.csvImportScopeSelect.disabled = false;
      el.importCsvButton.disabled = false;
      el.csvImportMessage.textContent = `${ids.length}件のパーソナルIDを検出しました。`;
    } catch (error) {
      el.csvImportMessage.textContent = `CSVを読み込めませんでした。${error.message}`;
    }
  }

  function importCsvData() {
    if (!state.importedCsv) return;
    const scope = el.csvImportScopeSelect.value;
    const targetIds = scope === 'all' ? state.importedCsv.ids : [scope];
    let importedPersonals = 0;
    let importedRecords = 0;
    const remaps = [];
    targetIds.forEach(sourceId => {
      const rows = state.importedCsv.objects.filter(row => row.personal_id === sourceId);
      if (!rows.length) return;
      let targetId = sourceId;
      if (state.data.personals[targetId]) {
        targetId = allocatePersonalId();
        remaps.push(`${sourceId}→${targetId}`);
      } else {
        state.data.nextPersonalNumber = Math.max(state.data.nextPersonalNumber, numericId(targetId) + 1);
      }
      const first = rows[0];
      const unit = normalizeUnit(first.preferred_unit || first.weight_unit);
      const now = new Date().toISOString();
      const personal = {
        id: targetId,
        nickname: String(first.nickname || ''),
        unit,
        createdAt: first.created_at || now,
        updatedAt: now,
        records: {},
        goal: null
      };
      if (first.goal_date && Number(first.goal_weight_grams) > 0) {
        personal.goal = { date: first.goal_date, weightGrams: Math.round(Number(first.goal_weight_grams)), updatedAt: now };
      }
      rows.forEach(row => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date || '')) return;
        const weightGrams = Math.round(Number(row.weight_grams));
        if (!Number.isFinite(weightGrams) || weightGrams <= 0) return;
        personal.records[row.date] = {
          date: row.date,
          weightGrams,
          memo: String(row.memo || ''),
          createdAt: row.created_at || now,
          updatedAt: row.updated_at || now
        };
        importedRecords += 1;
      });
      state.data.personals[targetId] = personal;
      state.currentPersonalId = targetId;
      state.draftMode = false;
      importedPersonals += 1;
    });
    persist();
    rememberCurrentPersonal();
    el.csvImportMessage.textContent = `${importedPersonals}件のパーソナル設定、${importedRecords}件の実績を取り込みました。${remaps.length ? ` 重複IDは新規採番しました（${remaps.join('、')}）。` : ''}`;
    renderAll();
  }

  function parseCsv(text) {
    const rows = [];
    let row = [], field = '', quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const char = text[i];
      if (quoted) {
        if (char === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
        else if (char === '"') quoted = false;
        else field += char;
      } else if (char === '"') quoted = true;
      else if (char === ',') { row.push(field); field = ''; }
      else if (char === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
      else field += char;
    }
    if (field !== '' || row.length) { row.push(field.replace(/\r$/, '')); rows.push(row); }
    return rows;
  }

  function applyTheme(theme) {
    const allowed = ['light', 'dark', 'pastel', 'retro', 'grayscale'];
    const selected = allowed.includes(theme) ? theme : 'light';
    document.documentElement.dataset.theme = selected;
    if (el.themeSelect) el.themeSelect.value = selected;
    writeStorage(THEME_KEY, selected);
    updateStorageStatus();
    requestAnimationFrame(drawChart);
  }

  function weightToUnitValue(weightGrams, unit) {
    return unit === 'g' ? Number(weightGrams) : Number(weightGrams) / 1000;
  }

  function formatWeightValue(weightGrams, unit) {
    return unit === 'g' ? String(Math.round(Number(weightGrams))) : (Number(weightGrams) / 1000).toFixed(1);
  }

  function formatWeightWithUnit(weightGrams, unit, withSpace = true) {
    return `${formatWeightValue(weightGrams, unit)}${withSpace ? ' ' : ''}${unit}`;
  }

  function formatDifferenceValue(diffGrams, unit) {
    return unit === 'g' ? String(Math.round(diffGrams)) : (diffGrams / 1000).toFixed(1);
  }

  function formatDifference(diffGrams, unit) {
    const value = formatDifferenceValue(diffGrams, unit);
    if (diffGrams === 0) return unit === 'g' ? '±0 g' : '±0.0 kg';
    return `${diffGrams > 0 ? '+' : ''}${value} ${unit}`;
  }

  function formatAxisValue(value, unit) {
    return unit === 'g' ? String(Math.round(value)) : Number(value).toFixed(1);
  }

  function csvEscape(value) {
    const stringValue = String(value ?? '');
    return /[",\r\n]/.test(stringValue) ? `"${stringValue.replace(/"/g, '""')}"` : stringValue;
  }

  function timestamp() {
    const now = new Date();
    return `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}_${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
  }

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function toDateKey(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function parseDateKey(dateKey) {
    const [year, month, day] = dateKey.split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  function startOfMonth(date) {
    return new Date(date.getFullYear(), date.getMonth(), 1);
  }

  function addDays(date, days) {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
  }

  function formatDateJapanese(dateKey) {
    const date = parseDateKey(dateKey);
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
  }

  function formatShortDate(dateKey) {
    const date = parseDateKey(dateKey);
    return `${date.getMonth() + 1}/${date.getDate()}`;
  }

  function debounce(fn, wait) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), wait);
    };
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>'"]/g, char => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;'
    }[char]));
  }
})();
