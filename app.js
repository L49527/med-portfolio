/* Global State */
let historyData = [];
let currentFilter = 'all';
let currentTrainingFilter = 'all';
let currentInstrumentFilter = 'all';
let currentStudentFilter = 'all';
let pendingOnly = false; // 只看未完成
// Report parts the user chose to show and print; the cover page is always included.
const REPORT_SECTIONS = ['overview', 'growth', 'charts', 'feedback', 'counseling', 'records'];
let reportSections = new Set(REPORT_SECTIONS);
let sortDirection = 'asc';
let charts = {};
let selectedChartItems = new Set(); // Track selected items for chart view
let chartSelectionInitialized = false;
let importStatusTimer = null;
let pendingRelayConflicts = [];

/* Display constants and helpers */
// Report palette: calm colours that still separate in a black-and-white photocopy.
// Repeated attempts use one teal ramp from light (first) to dark (latest).
const ATTEMPT_LIGHT = [167, 216, 210]; // #a7d8d2
const ATTEMPT_DARK = [17, 94, 89];     // #115e59
const LATEST_BORDER = '#0b3d3a';
const ATTEMPT_DARK_HEX = '#115e59';
// Separate series (OPA 1–3, core competencies, instruments) use these, in this order.
const SERIES_COLORS = ['#115e59', '#2563eb', '#b45309', '#64748b', '#9f1239', '#0e7490',
    '#4d7c0f', '#6d28d9', '#a16207', '#1e3a8a', '#7c2d12', '#be123c'];

// Legend text for a trend line: "醫學影像知識 L2 → L4", so overlapping lines can still be told apart.
function seriesRange(values, format) {
    const finite = values.filter(Number.isFinite);
    if (!finite.length) return '';
    if (finite.length === 1) return format(finite[0]);
    return `${format(finite[0])} → ${format(finite[finite.length - 1])}`;
}

function seriesRangeLabel(name, values, format) {
    const range = seriesRange(values, format);
    return range ? `${name} ${range}` : name;
}

// Legend as an aligned table: colour, name, first → latest. It sits beside the chart when there is room
// and wraps below it on narrow screens.
function legendTableHtml(datasets) {
    return `<table class="chart-legend"><tbody>${datasets.map(dataset => `<tr>
        <td><span class="chart-legend-swatch" style="background:${escapeAssessmentText(dataset.borderColor)}"></span></td>
        <th scope="row">${escapeAssessmentText(dataset.legendName ?? dataset.label)}</th>
        <td>${escapeAssessmentText(dataset.legendRange ?? '')}</td></tr>`).join('')}</tbody></table>`;
}

function attemptColor(index, total) {
    const t = total <= 1 ? 1 : index / (total - 1);
    const mix = ATTEMPT_LIGHT.map((light, channel) => Math.round(light + (ATTEMPT_DARK[channel] - light) * t));
    return `#${mix.map(value => value.toString(16).padStart(2, '0')).join('')}`;
}

// Each instrument keeps one colour across the whole report, given in order of first appearance.
const instrumentColorCache = new Map();
function instrumentColor(name) {
    const key = String(name || '');
    if (!instrumentColorCache.has(key)) instrumentColorCache.set(key, SERIES_COLORS[instrumentColorCache.size % SERIES_COLORS.length]);
    return instrumentColorCache.get(key);
}

/* Helper Functions */
function hexToRgba(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getGradeStyle(val) {
    if (!val) return 'bg-slate-50 text-slate-300';
    const v = val.toString().toUpperCase().trim().replace(/^L/, '');
    const styles = {
        '5': 'bg-indigo-600 text-white',
        '4': 'bg-emerald-500 text-white',
        '3': 'bg-sky-500 text-white',
        '3C': 'bg-sky-500 text-white',
        '3B': 'bg-blue-400 text-white',
        '3A': 'bg-cyan-400 text-slate-800',
        '2': 'bg-amber-500 text-white',
        '2B': 'bg-amber-500 text-white',
        '2A': 'bg-orange-300 text-slate-800',
        '1': 'bg-teal-500 text-white',
        'N/A': 'bg-slate-300 text-slate-600'
    };
    return styles[v] || 'bg-slate-100 text-slate-500';
}

/* Selection and import helpers */
function stableImportValue(value) {
    if (value === undefined) return 'undefined';
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableImportValue).join(',')}]`;
    return `{${Object.keys(value)
        .filter(key => key !== 'id' && key !== 'details' && key !== 'formCode')
        .sort()
        .map(key => `${JSON.stringify(key)}:${stableImportValue(value[key])}`)
        .join(',')}}`;
}

// formCode: where a form lives in e-Portfolio (formKey:refTable:refId). The bookmark skips forms that
// are already here and complete. A record without one keeps it once a bookmark import matches it.
function adoptFormCode(target, incoming) {
    if (incoming?.formCode && !target.formCode) target.formCode = incoming.formCode;
}

function isRecordComplete(record) {
    return isCumulativeRecord(record) ? unscoredReasons(record).length === 0 : !isPendingRecord(record);
}

// The codes among the given ones whose forms are all here and complete, so the bookmark need not read them.
function completeFormCodes(codes) {
    const wanted = new Set(codes);
    const byCode = groupBy(historyData.filter(record => wanted.has(record.formCode)), record => record.formCode);
    return Object.entries(byCode).filter(([, records]) => records.every(isRecordComplete)).map(([code]) => code);
}

function getRecordContentKey(record) {
    return stableImportValue(record);
}

function createImportedRecordId() {
    return `record_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function initializeChartSelection() {
    if (chartSelectionInitialized || historyData.length === 0) return;
    historyData.forEach(item => {
        if (item && item.id !== undefined && item.id !== null) selectedChartItems.add(item.id);
    });
    chartSelectionInitialized = true;
}

function addImportedRecordsToChartSelection(records) {
    if (!chartSelectionInitialized) initializeChartSelection();
    records.forEach(item => {
        if (item && item.id !== undefined && item.id !== null) selectedChartItems.add(item.id);
    });
}

function recordsFromImportResult(result) {
    const records = Array.isArray(result) ? result : [result];
    if (records.length === 0 || records.some(record => !record || typeof record !== 'object' || Array.isArray(record))) {
        throw new Error('檔案無可用評量資料');
    }
    return records;
}

function formatImportSummary(summary) {
    const parts = [];
    if (summary.added > 0) parts.push(`已匯入 ${summary.added} 筆`);
    else if (!summary.failedFiles.length && !summary.updated && !summary.conflicts) parts.push('本次無新增紀錄');
    if (summary.updated > 0) parts.push(`已更新 ${summary.updated} 筆`);
    if (summary.conflicts > 0) parts.push(`${summary.conflicts} 筆差異待選擇`);
    if (summary.duplicates > 0) parts.push(`略過 ${summary.duplicates} 筆相同或未增加內容的紀錄`);
    if (summary.skipped > 0) parts.push(`${summary.skipped} 張已完整的表單未重新讀取`);
    if (summary.failedFiles.length) {
        parts.push(`${summary.failedFiles.length} 個檔案匯入失敗（${summary.failedFiles.join('、')}）`);
    }
    return parts.join('，');
}

function getImportSummaryState(summary) {
    if (summary.failedFiles.length === 0) return 'success';
    return summary.added > 0 || summary.updated > 0 || summary.conflicts > 0 || summary.duplicates > 0 ? 'partial' : 'error';
}

function clearImportStatus() {
    if (importStatusTimer !== null) clearTimeout(importStatusTimer);
    importStatusTimer = null;
    const status = document.getElementById('importStatus');
    status.textContent = '';
    delete status.dataset.state;
    document.getElementById('dismissImportStatus').hidden = true;
    const retryButton = document.getElementById('retryImportButton');
    if (retryButton) {
        retryButton.hidden = true;
        retryButton.onclick = null;
    }
    const details = document.getElementById('importDetails');
    if (details) {
        details.hidden = true;
        details.open = false;
        const body = details.querySelector?.('.import-details-body');
        if (body) body.innerHTML = '';
    }
}

// 「查看明細」: which records were skipped as duplicates and why each failed file failed.
function renderImportDetails(summary) {
    const details = document.getElementById('importDetails');
    const body = details?.querySelector?.('.import-details-body');
    if (!details || !body) return;
    const duplicates = summary.duplicateRecords || [];
    const failed = summary.failedFiles || [];
    if (!duplicates.length && !failed.length) return;
    const section = (title, items) => items.length
        ? `<section><h4>${escapeAssessmentText(title)}（${items.length}）</h4><ul>${items.map(item => `<li>${escapeAssessmentText(item)}</li>`).join('')}</ul></section>`
        : '';
    body.innerHTML = section('略過的重複表單', duplicates.map(record => `${record.title}（${record.date}）`)) +
        section('匯入失敗', failed.map(name => `${name}：${summary.failedReasons?.[name] || '無法匯入'}`));
    details.hidden = false;
}

// persist: keep the result until 關閉 is pressed. retry: offers 「重試失敗的 N 張」 for e-Portfolio imports.
function showImportStatus(summary, { persist = false, retry = null, retryCount = 0, retried = false } = {}) {
    clearImportStatus();
    const status = document.getElementById('importStatus');
    status.textContent = (retried ? '重試結果：' : '') + formatImportSummary(summary);
    status.dataset.state = getImportSummaryState(summary);
    const retryButton = document.getElementById('retryImportButton');
    if (retry && retryButton) {
        retryButton.textContent = `重試失敗的 ${retryCount} 張`;
        retryButton.onclick = retry;
        retryButton.hidden = false;
    }
    renderImportDetails(summary);
    if (summary.failedFiles.length || summary.conflicts || pendingRelayConflicts.length || persist) {
        document.getElementById('dismissImportStatus').hidden = false;
    } else {
        importStatusTimer = setTimeout(clearImportStatus, 4000);
    }
}

function queueRelayConflict(incoming, candidates, fileName) {
    const candidateIds = candidates.map(record => record.id);
    const signature = JSON.stringify([getRelayIdentityKey(incoming), getRelayContentKey(incoming), [...candidateIds].sort()]);
    if (pendingRelayConflicts.some(conflict => conflict.signature === signature)) return;
    pendingRelayConflicts.push({id:createImportedRecordId(), incoming:JSON.parse(JSON.stringify(incoming)),
        candidateIds, targetId:candidateIds.length === 1 ? candidateIds[0] : '', fileName, signature});
}

function chooseRelayTarget(id, targetId) {
    const conflict = pendingRelayConflicts.find(item => item.id === id);
    if (conflict && conflict.candidateIds.includes(targetId)) conflict.targetId = targetId;
    renderRelayConflicts();
}

function relayChoiceKey(target, field) { return JSON.stringify([target.id,field.key]); }
function relayChoiceFingerprint(target, field) {
    return JSON.stringify([getRelayFields(target).get(field.key)?.text || '',field.text]);
}
function chooseRelayField(id, index, value) {
    const conflict = pendingRelayConflicts.find(item => item.id === id);
    const target = conflict && historyData.find(record => record.id === conflict.targetId);
    if (!target || !['existing','incoming'].includes(value)) return;
    const comparison = compareRelayRecords(target,conflict.incoming);
    const field = [...comparison.fills,...comparison.conflicts][index];
    if (!field) return;
    (conflict.choices ||= {})[relayChoiceKey(target,field)] = {value,fingerprint:relayChoiceFingerprint(target,field)};
}
function relayFieldChoice(conflict, target, field) {
    const choice = conflict.choices?.[relayChoiceKey(target,field)];
    return choice?.fingerprint === relayChoiceFingerprint(target,field) ? choice.value : 'existing';
}

function renderRelayConflicts() {
    const panel = document.getElementById('relayPanel');
    const container = document.getElementById('relayConflicts');
    if (!panel || !container) return;
    panel.hidden = !pendingRelayConflicts.length;
    const count = document.getElementById('relayConflictCount');
    if (count) count.textContent = String(pendingRelayConflicts.length);
    container.innerHTML = pendingRelayConflicts.map(conflict => {
        const candidates = conflict.candidateIds.map(id => historyData.find(record => record.id === id)).filter(Boolean);
        const target = candidates.find(record => record.id === conflict.targetId);
        const incoming = conflict.incoming;
        const identity = [incoming.studentName,incoming.date,incoming.teacherName].map(escapeAssessmentText).join(' · ');
        const selector = candidates.length > 1 || (!target && candidates.length) ? `<label>要更新哪筆原紀錄？<select onchange="chooseRelayTarget('${conflict.id}',this.value)">
            <option value="">請選擇原紀錄</option>${candidates.map((record,index) => `<option value="${escapeAssessmentText(record.id)}"${record === target ? ' selected' : ''}>${escapeAssessmentText([`原紀錄 ${index + 1}`,record.instrumentType || '未分類儀器',displayScore(record.scoreRaw) || '未評',relayStudentFeedback(record).slice(0,40) || '學生回饋空白'].join(' · '))}</option>`).join('')}</select></label>` : '';
        let differences = '';
        if (target) {
            const comparison = compareRelayRecords(target,incoming);
            const old = getRelayFields(target);
            differences = `<div class="relay-table-wrap"><table class="relay-table"><thead><tr><th>欄位</th><th>原有內容</th><th>本次匯入內容</th><th>採用</th></tr></thead><tbody>${[...comparison.fills,...comparison.conflicts].map((field,index) => {
                const conflicting = comparison.conflicts.includes(field);
                const choice = relayFieldChoice(conflict,target,field);
                return `<tr><th>${escapeAssessmentText(field.label)}</th><td>${escapeAssessmentText(old.get(field.key)?.value || '（空白）')}</td><td>${escapeAssessmentText(field.value)}</td><td>${conflicting ? `<select id="relay-choice-${conflict.id}-${index}" aria-label="${escapeAssessmentText(field.label)}採用內容" onchange="chooseRelayField('${conflict.id}',${index},this.value)"><option value="existing"${choice === 'existing' ? ' selected' : ''}>保留原有內容</option><option value="incoming"${choice === 'incoming' ? ' selected' : ''}>採用本次內容</option></select>` : '補入空白欄位'}</td></tr>`;
            }).join('')}</tbody></table></div>`;
            if (!comparison.fills.length && !comparison.conflicts.length) differences = '<p>本次沒有需要更新的欄位，原有內容會保留。</p>';
        }
        return `<section class="relay-conflict"><h3>${escapeAssessmentText(incoming.title)}</h3><p>${identity}</p><p class="relay-source">來源：${escapeAssessmentText(conflict.fileName)}</p>
            ${selector}${!candidates.length ? '<p>原紀錄已移除，可略過或另存為新紀錄。</p>' : ''}${differences}
            ${conflict.notice ? `<p role="status">${escapeAssessmentText(conflict.notice)}</p>` : ''}
            <div class="relay-actions"><button type="button" class="primary-btn" onclick="applyRelayConflict('${conflict.id}','merge')"${target ? '' : ' disabled'}>套用選擇</button>
            <button type="button" class="secondary-btn" onclick="applyRelayConflict('${conflict.id}','keep')">略過本次內容</button>
            <button type="button" class="secondary-btn" onclick="applyRelayConflict('${conflict.id}','separate')">另存為新紀錄</button></div></section>`;
    }).join('');
}

function applyRelayConflict(id, action, choices = null) {
    const conflict = pendingRelayConflicts.find(item => item.id === id);
    if (!conflict) return false;
    let added = 0, updated = 0;
    if (action === 'merge') {
        const target = historyData.find(record => record.id === conflict.targetId && conflict.candidateIds.includes(record.id));
        if (!target) return false;
        const comparison = compareRelayRecords(target, conflict.incoming);
        const changes = [...comparison.fills];
        comparison.conflicts.forEach((field,index) => {
            const choice = choices ? choices[field.key] : relayFieldChoice(conflict,target,field);
            if (choice === 'incoming') changes.push(field);
        });
        if (changes.length) { Object.assign(target,applyRelayChanges(target,changes)); updated = 1; }
        adoptFormCode(target, conflict.incoming);
    } else if (action === 'separate') {
        const record = {...conflict.incoming,id:createImportedRecordId()};
        historyData.push(record);
        addImportedRecordsToChartSelection([record]);
        added = 1;
    } else if (action !== 'keep') return false;
    pendingRelayConflicts = pendingRelayConflicts.filter(item => item.id !== id);
    fixBoneDensityRecords(historyData);
    updateFilterOptions();
    switchView('card');
    renderRelayConflicts();
    showImportStatus({added,updated,duplicates:0,conflicts:pendingRelayConflicts.length,failedFiles:[]}, {persist:true});
    return true;
}

/* Report helpers */
const CHART_FONT_FAMILY = "'Microsoft JhengHei', 'PingFang TC', 'Noto Sans TC', 'Segoe UI', sans-serif";
const CHART_FONT_SIZE = { screen: 12, print: 16 };
const PRINT_CHART_SIZE = { width: 1000, height: 420 };
// Types drawn as charts; every other type is printed as a text record.
const CHART_TYPES = new Set(['Milestone', 'EPA', 'DOPS', 'Mini-CEX', 'CbD', '筆試成績', '問卷調查']);
const SCORE_TYPES = new Set(['DOPS', 'Mini-CEX', 'CbD', '實習總評量表', '筆試成績', '問卷調查']);
const FEEDBACK_TYPES = ['DOPS', 'Mini-CEX', 'CbD', '實習總評量表'];
const OVERVIEW_TYPE_ORDER = ['Milestone', 'EPA', 'DOPS', 'Mini-CEX', 'CbD', '實習總評量表', '筆試成績', '問卷調查', '單站評量', '輔導紀錄'];

if (typeof Chart !== 'undefined' && Chart.defaults?.font) {
    Chart.defaults.font.family = CHART_FONT_FAMILY;
    Chart.defaults.color = '#334155';
}

function scoreOrNull(raw) {
    const text = String(raw ?? '').trim().replace(/\s*分$/, '');
    if (!text) return null;
    const value = Number(text);
    // 0 means the form has not been scored yet, so it is left out of averages and charts.
    return Number.isFinite(value) && value !== 0 ? value : null;
}

// A station or total that has not been scored: 未評, blank, -- or 0.
function isPendingValue(raw) {
    const text = String(raw ?? '').replace(/<[^>]*>/g, ' ').trim().replace(/\s*分$/, '');
    return !text || text === '--' || text === '未評' || Number(text) === 0;
}

function pendingBadge(text = '未評') {
    return `<span class="pending-badge"><i class="fas fa-circle-exclamation" aria-hidden="true"></i>${escapeAssessmentText(text)}</span>`;
}

function opaValue(raw) {
    const value = OPA_VALUE_MAP[String(raw ?? '').trim().toUpperCase()];
    return value === undefined ? null : value;
}

function averageOrNull(values) {
    const valid = values.filter(Number.isFinite);
    return valid.length ? Math.round(valid.reduce((sum, value) => sum + value, 0) / valid.length * 10) / 10 : null;
}

function milestoneLevel(record, index) {
    return parseFloat(record.milestoneLevels?.[TARGET_MILESTONES[index]]);
}

function milestoneCoreValues(record) {
    return CORE_COMPETENCIES.map(name => averageOrNull(CORE_MAP[name].map(index => milestoneLevel(record, index))));
}

function milestoneOverall(record) {
    return averageOrNull(TARGET_MILESTONES.map((_, index) => milestoneLevel(record, index)));
}

function isValidDate(date) {
    return /^\d{4}-\d{2}-\d{2}$/.test(date || '') && date !== '1900-01-01';
}

function shortDate(date) {
    return isValidDate(date) ? `${date.slice(5, 7)}/${date.slice(8, 10)}` : '日期未提供';
}

function byDate(a, b) {
    return String(a.date ?? '').localeCompare(String(b.date ?? ''));
}

function groupBy(items, keyOf) {
    const groups = {};
    items.forEach(item => {
        const key = keyOf(item);
        (groups[key] ||= []).push(item);
    });
    return groups;
}

function formatNumber(value) {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatScore(value) {
    return `${formatNumber(value)} 分`;
}

function formatLevel(value) {
    return `L${formatNumber(value)}`;
}

function formatOpa(value) {
    return OPA_LABEL_MAP[Math.round(value)] ?? formatNumber(value);
}

function formatChange(diff) {
    const rounded = Math.round(diff * 10) / 10;
    return rounded === 0 ? '持平' : `${rounded > 0 ? '+' : ''}${formatNumber(rounded)}`;
}

const VALUE_FORMATS = { number: formatNumber, level: formatLevel, opa: formatOpa };

function attemptName(index, record) {
    return `第 ${index + 1} 次（${shortDate(record.date)}）`;
}

// "第 N 次" labels; the date goes on a second line when every record of that attempt shares it.
function attemptLabels(groups) {
    const length = Math.max(0, ...groups.map(group => group.length));
    return Array.from({ length }, (_, index) => {
        const dates = new Set(groups.map(group => group[index]?.date).filter(Boolean));
        const [date] = dates;
        return dates.size === 1 && isValidDate(date) ? [`第 ${index + 1} 次`, shortDate(date)] : `第 ${index + 1} 次`;
    });
}

// Point labels show the score, plus the date when the axis label cannot carry it.
function scorePointLabels(records, axisLabels) {
    return records.map((record, index) => {
        const score = record ? scoreOrNull(record.scoreRaw) : null;
        if (score === null) return '';
        return Array.isArray(axisLabels?.[index]) ? formatNumber(score) : [formatNumber(score), shortDate(record.date)];
    });
}

function seriesEnds(records, getValue) {
    const points = records
        .map((record, index) => ({ record, index, value: getValue(record) }))
        .filter(point => point.value !== null && Number.isFinite(point.value));
    return points.length ? { first: points[0], last: points[points.length - 1], count: points.length } : null;
}

// Earlier attempts fade out so the newest outline stands out on radar charts.
function progressionStyle(index, total, color) {
    if (index === total - 1) {
        return { borderColor: color, backgroundColor: hexToRgba(color, 0.2), pointBackgroundColor: color, borderWidth: 3, pointRadius: 4, fill: true };
    }
    if (index === 0) {
        return { borderColor: '#94a3b8', backgroundColor: 'rgba(0, 0, 0, 0)', pointBackgroundColor: '#94a3b8', borderDash: [6, 4], borderWidth: 2, pointRadius: 2, fill: false };
    }
    const alpha = 0.3 + 0.4 * (index / (total - 1));
    return { borderColor: hexToRgba(color, alpha), backgroundColor: 'rgba(0, 0, 0, 0)', pointBackgroundColor: hexToRgba(color, alpha), borderWidth: 1.5, pointRadius: 2, fill: false };
}

// 實習總評量表 holds different forms (到職訓練評量表, 職前自我評估表 …); each form is its own item,
// so two forms on the same day are not shown as a 1st and 2nd attempt.
function reportGroupName(record) {
    if (record.type === '實習總評量表') return (record.title || '').replace(/\s*-\s*[^-]*科$/, '').trim() || getSmartGroupName(record);
    return getSmartGroupName(record);
}

// DOPS parts repeat across instruments (CT 胸腹部, MRI 胸腹部); the tables keep them apart like the charts do.
function reportItemName(record) {
    const name = reportGroupName(record);
    const inst = record.instrumentType || '';
    return record.type === 'DOPS' && inst && !name.includes(inst) ? `${inst} ${name}` : name;
}

// Splits a long axis label into short lines (at most 3) so it fits under one bar.
// Axis label under a vertical bar: a long name goes onto two lines and shows whole. It breaks at a
// natural point near the middle (「一般診斷攝影- / 第一季」), otherwise evenly.
function axisLabel(text, single = 8) {
    const name = String(text);
    if (name.length <= single) return name;
    const middle = name.length / 2;
    const breaks = [...name].map((char, index) => (/[-－–：:（(/、・\s]/.test(char) ? index : -1)).filter(index => index > 0);
    const best = breaks.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
    if (best !== undefined && Math.abs(best - middle) <= name.length / 6) {
        const cut = /[（(]/.test(name[best]) ? best : best + 1; // an opening bracket starts the second line
        return [name.slice(0, cut).trim(), name.slice(cut).trim()];
    }
    return wrapLabel(name, Math.ceil(middle), 2);
}

function wrapLabel(text, width = 12, maxLines = 3) {
    const lines = [];
    for (let rest = String(text); rest && lines.length < maxLines; rest = rest.slice(width)) lines.push(rest.slice(0, width));
    if (String(text).length > width * maxLines) lines[maxLines - 1] = lines[maxLines - 1].slice(0, width - 1) + '…';
    return lines;
}

// Long decimals from the source forms (80.83333129882812) are shown with one decimal.
// Some source forms put markup in the score (8/8 <span>通過</span>); only the text is shown.
function displayScore(raw) {
    const text = String(raw ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    return /^-?\d+\.\d{2,}$/.test(text) ? Number(text).toFixed(1) : text;
}

function renderSingleScoreGroups(studentName, type, records) {
    const groups = new Map();
    for (const record of records) {
        const detail = reportGroupName(record);
        const instrument = record.type === '實習總評量表' ? '' : (record.instrumentType || '');
        const key = JSON.stringify([detail, instrument]);
        if (!groups.has(key)) groups.set(key, { detail, instrument, records: [] });
        groups.get(key).records.push(record);
    }

    const singles = [];
    for (const group of groups.values()) {
        // Keep the existing before/after displays for assessments with a stage label.
        if (group.records.some(record => /學前|學後|前測|後測/.test(record.title))) continue;
        const scores = [];
        for (const record of group.records) {
            const score = scoreOrNull(record.scoreRaw);
            if (score !== null) scores.push({ record, score });
        }
        if (scores.length !== 1) continue;
        const label = [...new Set([group.detail, group.instrument].filter(Boolean))].join('／') || type;
        singles.push({ ...scores[0], label, group });
    }
    if (!singles.length) return records;

    const rendered = new Set(singles.flatMap(single => single.group.records));
    const top = Math.max(100, ...singles.map(single => single.score));
    const bottom = Math.min(0, ...singles.map(single => single.score));
    if (singles.length === 1) {
        const [{ record, score, label }] = singles;
        const title = `【${studentName}】${type} 評量分數${label !== type ? ` - ${label}` : ''}`;
        const dataset = { label: '評量分數', data: [score], backgroundColor: '#0f766e', maxBarThickness: 68 };
        createChart(title, 'bar', [['第 1 次', shortDate(record.date)]], [dataset], { y: { min: bottom, max: top } },
            { singleScore: true });
    } else {
        // Items assessed only once share one chart instead of one page each; the date sits with the score.
        const dataset = {
            label: '評量分數', data: singles.map(single => single.score), backgroundColor: '#0f766e', maxBarThickness: 56,
            valueLabels: scorePointLabels(singles.map(single => single.record))
        };
        createChart(`【${studentName}】${type} 評量分數`, 'bar', singles.map(single => axisLabel(single.label)), [dataset],
            { y: { min: bottom, max: top } }, { singleScore: true });
    }
    return records.filter(record => !rendered.has(record));
}

/* UI Logic */
function switchView(mode) {
    const hCont = document.getElementById('historyContainer');
    const cCont = document.getElementById('compareContainer');
    const chartCont = document.getElementById('chartContainer');
    const qaCont = document.getElementById('qaContainer');
    if (!hCont || !cCont || !chartCont) return;

    hCont.classList.add('hidden'); cCont.classList.add('hidden'); chartCont.classList.add('hidden'); qaCont?.classList.add('hidden');
    // The report is always in date order, so sorting only applies to the other two views.
    const sortButton = document.getElementById('sortButton');
    if (sortButton) sortButton.hidden = mode === 'chart' || mode === 'qa';
    if (mode !== 'chart') togglePresentationMode(false);
    updatePendingButton(mode);
    const btns = { card: 'cardModeBtn', compare: 'compareModeBtn', chart: 'chartModeBtn', qa: 'qaModeBtn' };
    Object.values(btns).forEach(id => { if (document.getElementById(id)) document.getElementById(id).classList.remove('mode-active'); });

    if (mode === 'card') { hCont.classList.remove('hidden'); document.getElementById('cardModeBtn').classList.add('mode-active'); renderCards(); }
    else if (mode === 'compare') { cCont.classList.remove('hidden'); document.getElementById('compareModeBtn').classList.add('mode-active'); generateCompareTables(); }
    else if (mode === 'chart') { chartCont.classList.remove('hidden'); document.getElementById('chartModeBtn').classList.add('mode-active'); setTimeout(() => { generateExhibitionDashboard(); }, 100); }
    else if (mode === 'qa' && qaCont) { qaCont.classList.remove('hidden'); document.getElementById('qaModeBtn')?.classList.add('mode-active'); renderQaView(); }
}

/* --- Common Functions --- */
function deleteItem(id) {
    if (confirm('確定要刪除此筆評量紀錄嗎？')) {
        historyData = historyData.filter(item => item.id !== id);
        selectedChartItems.delete(id);
        renderRelayConflicts();
        updateFilterOptions();
        switchView(currentViewMode());
    }
}

function resetData() {
    historyData = [];
    pendingRelayConflicts = [];
    renderRelayConflicts();
    selectedChartItems.clear();
    chartSelectionInitialized = false;
    currentFilter = 'all';
    currentTrainingFilter = currentInstrumentFilter = currentStudentFilter = 'all';
    pendingOnly = false;
    clearImportStatus();
    updateFilterOptions();
    document.getElementById('typeFilter').value = 'all';
}

function clearHistory() {
    closeImportMenu();
    if (!historyData.length) return;
    if (confirm('確定要清空所有資料嗎？此動作無法復原。')) {
        resetData();
        switchView('card');
    }
}

// Next student: pick the new folder first; the current data is cleared only once a folder is chosen,
// so cancelling the picker keeps everything as it was.
function startNextStudent() {
    closeImportMenu();
    const input = document.getElementById('folderImportInput');
    if (!input) return;
    input.dataset.replace = historyData.length ? '1' : '';
    input.click();
}

function closeImportMenu() {
    const menu = document.getElementById('importMenu');
    if (menu) menu.open = false;
}

// Header summary of what is loaded, e.g. "王小明 · 165 筆".
function updateDataSummary() {
    const summary = document.getElementById('dataSummary');
    if (!summary) return;
    const students = [...new Set(historyData.map(record => record.studentName).filter(Boolean))];
    summary.hidden = !historyData.length;
    summary.textContent = !historyData.length ? ''
        : `${students.length === 1 ? students[0] : `${students.length} 位學員`} · ${historyData.length} 筆`;
}

function setClass(element, className, on) {
    if (!element?.classList) return;
    if (on) element.classList.add(className);
    else element.classList.remove(className);
}

function setReportSection(key, checked) {
    if (checked) reportSections.add(key);
    else reportSections.delete(key);
    generateExhibitionDashboard({ refreshSelector: false });
}

/* Report SVGs are drawn as wide as the page shows them, so their text stays at its own size instead of
 * being scaled up on a wide window. Print and presentation keep the fixed 960 layout they were made for;
 * a narrower window also keeps 960 and shrinks it, as the panels need that much room. */
const REPORT_SVG_BASE = 960;
const REPORT_SVG_MAX = 2400;
let printingReport = false;
let reportSvgWidth = REPORT_SVG_BASE;
function currentReportSvgWidth() {
    if (printingReport || typeof document === 'undefined' || document.body?.classList?.contains('presenting')) return REPORT_SVG_BASE;
    const grid = document.getElementById('chartGrid');
    const width = Number(grid?.clientWidth) || 0;
    const cardPadding = 80; // .chart-card padding, 2.5rem on each side
    return Math.round(Math.min(REPORT_SVG_MAX, Math.max(REPORT_SVG_BASE, width - cardPadding)));
}

function generateExhibitionDashboard({ refreshSelector = true, reportRecords } = {}) {
    const grid = document.getElementById('chartGrid');
    reportSvgWidth = currentReportSvgWidth();
    Object.values(charts).forEach(chart => chart.destroy());
    charts = {};
    grid.innerHTML = '';
    const candidates = getFilteredData();
    initializeChartSelection();
    if (refreshSelector) populateChartItemSelector(candidates);
    const filtered = reportRecords ?? getIncludedRecords(candidates);
    const studentNamesInReport = [...new Set(filtered.map(record => record.studentName))];
    const studentCount = studentNamesInReport.length;
    const scope = document.getElementById('reportScopeCount');
    scope.textContent = studentCount > 1
        ? `含 ${studentCount} 位學員，請先在上方「學員」選擇一位（已納入 ${filtered.length} 筆）`
        : `${studentNamesInReport[0] ? `${studentNamesInReport[0]} · ` : ''}已納入 ${filtered.length} 筆（符合篩選 ${candidates.length} 筆）`;
    setClass(scope, 'needs-student', studentCount > 1);
    setClass(document.getElementById('printReportButton'), 'is-blocked', studentCount > 1 || !filtered.length);
    document.getElementById('chartSelectorPanel').hidden = candidates.length === 0;

    if (!filtered.length) {
        const message = !historyData.length ? '請先匯入資料'
            : !candidates.length ? '沒有符合目前篩選條件的紀錄'
            : '目前篩選結果尚未納入報告';
        grid.innerHTML = `<p class="record-empty">${message}</p>`;
        return;
    }

    // Report order per student: overview → charts → feedback tracking → text records.
    const studentGroups = groupBy(filtered, record => record.studentName);
    const studentNames = Object.keys(studentGroups).sort();
    studentNames.forEach(sName => {
        // 依日期從舊到新排序，「第 N 次」才會和評量順序一致
        const sData = [...studentGroups[sName]].sort(byDate);
        if (reportSections.has('overview')) createOverviewPage(sName, sData);
        if (reportSections.has('growth')) createGrowthOverviewPage(sName, sData);
        if (reportSections.has('charts')) renderDepartmentCharts(sName, sData);
        if (reportSections.has('feedback')) createFeedbackTrackingPage(sName, sData);
        const textRecords = sData.filter(record => !CHART_TYPES.has(record.type))
            .filter(record => reportSections.has(record.type === '輔導紀錄' ? 'counseling' : 'records'));
        // One page per form: every 全人照護教育紀錄表 together, in date order.
        Object.values(groupBy(textRecords, record => `${record.type}｜${record.title}`)).forEach(createRecordGroup);
    });
    if (studentNames.length > 1 && reportSections.has('charts')) renderAllSurveyOverview(filtered);
    if (!grid.children.length) grid.innerHTML = '<p class="record-empty">請在上方「報告內容」至少勾選一項</p>';

    const chartCards = grid.querySelectorAll('.chart-card');
    grid.className = (chartCards.length === 1) ? "grid grid-cols-1 gap-8" : "grid grid-cols-1 lg:grid-cols-2 gap-8";
}

// Charts per department (影像醫學科 → 放射腫瘤科 → 核子醫學科, in rotation order), each under its own heading.
// A student seen in a single department keeps the plain titles and no heading.
function renderDepartmentCharts(sName, sData) {
    const grid = document.getElementById('chartGrid');
    const firstDate = list => list.map(record => record.date).sort()[0] || '';
    const departments = groupBy(sData, reportDepartment);
    const names = Object.keys(departments).sort((a, b) => firstDate(departments[a]).localeCompare(firstDate(departments[b])));
    const split = names.length > 1;
    names.forEach(dept => {
        const data = departments[dept];
        const label = split ? `${sName}・${dept}` : sName;
        let heading = null;
        if (split) {
            heading = document.createElement('div');
            heading.className = 'report-dept-heading';
            heading.innerHTML = `<h2>${escapeAssessmentText(dept)}</h2><p>${escapeAssessmentText(sName)} · ${data.length} 筆紀錄</p>`;
            grid.appendChild(heading);
        }
        const before = grid.children.length;
        renderMilestoneCharts(label, data);
        renderEpaCharts(label, data);
        renderDopsCharts(label, data);
        ['Mini-CEX', 'CbD', '實習總評量表'].forEach(type =>
            renderSkillCharts(label, type, data.filter(record => record.type === type)));
        renderExamCharts(label, data);
        renderBasicCourseCharts(label, data);
        renderSurveyCharts(label, data);
        renderStageCharts(label, data);
        // A department with no charts (only text records) gets no empty heading.
        if (heading && grid.children.length === before) heading.remove();
    });
}

// Each rotation (instrument) starts its own Milestone series, so progress is read within a rotation.
// Left out when 成長總覽 is in the report: its Milestone curve, 5 competencies and sub-items cover them.
function renderMilestoneCharts(sName, sData) {
    const records = sData.filter(record => record.type === 'Milestone');
    if (!records.length || growthInReport()) return;
    const instGroups = groupBy(records, record => record.instrumentType || '未指定儀器');
    const instNames = Object.keys(instGroups);
    const suffix = inst => (instNames.length > 1 ? ` - ${inst}` : '');
    const radarOf = list => list.map((record, index) => ({
        label: attemptName(index, record),
        data: milestoneCoreValues(record),
        ...progressionStyle(index, list.length, ATTEMPT_DARK_HEX)
    }));
    const radarScale = { r: { min: 0, max: 5, ticks: { stepSize: 1 } } };
    if (instNames.length > 1) {
        createChartPanels(`【${sName}】Milestone 核心能力成長（各站）`, instNames.map(inst => ({
            subtitle: inst, type: 'radar', labels: CORE_COMPETENCIES, datasets: radarOf(instGroups[inst]), scales: radarScale, options: { height: 340 }
        })), { columns: instNames.length > 4 ? 3 : 2 });
    } else {
        createChart(`【${sName}】Milestone 核心能力成長`, 'radar', CORE_COMPETENCIES, radarOf(instGroups[instNames[0]]), radarScale);
    }
    instNames.forEach(inst => {
        const list = instGroups[inst];
        if (list.length < 2) return;
        const trend = CORE_COMPETENCIES.map((name, index) => {
            const lineColor = SERIES_COLORS[index % SERIES_COLORS.length];
            const values = list.map(record => milestoneCoreValues(record)[index]);
            return {
                label: seriesRangeLabel(name, values, formatLevel),
                legendName: name, legendRange: seriesRange(values, formatLevel),
                data: values,
                borderColor: lineColor, backgroundColor: lineColor,
                tension: 0.1, pointRadius: 5, spanGaps: true
            };
        });
        createChart(`【${sName}】Milestone 核心能力歷次趨勢${suffix(inst)}`, 'line', attemptLabels([list]), trend,
            { y: { min: 0, max: 5, ticks: { stepSize: 1 } } }, {
                // Table legend: one competency per line, first → latest levels in their own column.
                valueFormat: 'level', labelPoints: 'ends', tableLegend: true
            });
    });
}

// 成長總覽 shows Milestone and EPA per station already; its charts replace the ones below when it is in the report.
function growthInReport() {
    return reportSections.has('growth') && typeof computeStationGrowth === 'function';
}

function renderEpaCharts(sName, sData) {
    const records = sData.filter(record => record.type === 'EPA');
    if (!records.length || growthInReport()) return;
    const opaAxis = { min: 0, max: 8, ticks: { stepSize: 1, callback: value => OPA_LABEL_MAP[Math.round(value)] || '' } };
    const opaLabels = ['OPA 1', 'OPA 2', 'OPA 3'];
    const instGroups = groupBy(records, record => record.instrumentType || '未指定儀器');

    // 放射治療 EPAs rate the whole task once (kept in the OPA1 slot): one series named 整體任務.
    const wholeTask = inst => typeof isWholeTaskStation === 'function' && isWholeTaskStation(inst);
    const laneName = (j, whole) => (whole ? '整體任務' : `OPA ${j}`);
    // A trend needs two attempts: an instrument with a single EPA is shown only in the summary chart below.
    Object.entries(instGroups).filter(([, list]) => list.length > 1).forEach(([inst, list]) => {
        const trend = (wholeTask(inst) ? [1] : [1, 2, 3]).map(j => ({
            label: seriesRangeLabel(laneName(j, wholeTask(inst)), list.map(record => opaValue(record.opaScores?.[j])), formatOpa),
            legendName: laneName(j, wholeTask(inst)), legendRange: seriesRange(list.map(record => opaValue(record.opaScores?.[j])), formatOpa),
            data: list.map(record => opaValue(record.opaScores?.[j])),
            borderColor: SERIES_COLORS[j - 1], backgroundColor: SERIES_COLORS[j - 1],
            tension: 0.1, pointRadius: 5, spanGaps: true
        }));
        createChart(`【${sName}】EPA 信賴等級歷次趨勢 - ${inst}`, 'line', attemptLabels([list]), trend, { y: opaAxis }, {
            valueFormat: 'opa', labelPoints: 'ends', tableLegend: true
        });
    });

    // Summary: one chart per department (影像醫學科／放射腫瘤科／核子醫學科), each with the latest level of
    // its instruments in rotation order. A department whose only instrument has a trend chart is skipped.
    const firstDate = list => list.map(record => record.date).sort()[0] || '';
    const departments = groupBy(records, reportDepartment);
    const deptSuffix = dept => (Object.keys(departments).length > 1 ? ` - ${dept}` : '');
    Object.keys(departments)
        .sort((a, b) => firstDate(departments[a]).localeCompare(firstDate(departments[b])))
        .forEach(dept => {
            const groups = groupBy(departments[dept], record => record.instrumentType || '未指定儀器');
            const instNames = Object.keys(groups).sort((a, b) => firstDate(groups[a]).localeCompare(firstDate(groups[b])));
            if (instNames.length === 1 && groups[instNames[0]].length > 1) return;
            const latestOf = inst => [...groups[inst]].sort(byDate).pop();
            const labels = instNames.map(inst => [inst, `第 ${groups[inst].length} 次 ${shortDate(latestOf(inst).date)}`]);
            // Short rotations (some UGY/PGY stations) assess only OPA 1, so a blank OPA is not an unscored one:
            // it gets no bar and no gap (skipNull), and an OPA blank for every instrument is left out.
            const whole = instNames.every(wholeTask);
            const latest = (whole ? [1] : [1, 2, 3]).map(j => ({
                label: laneName(j, whole),
                data: instNames.map(inst => opaValue(latestOf(inst).opaScores?.[j])),
                backgroundColor: SERIES_COLORS[j - 1], borderColor: SERIES_COLORS[j - 1],
                borderWidth: 1, borderRadius: 5, maxBarThickness: 30, skipNull: true
            })).filter(dataset => dataset.data.some(value => value !== null));
            createChart(`【${sName}】EPA 各儀器最近一次信賴等級${deptSuffix(dept)}`, 'bar', labels, latest, { y: opaAxis }, { valueFormat: 'opa' });
        });
}

// Department a record belongs to in the report. The data calls radiation oncology 放射治療科 (the hospital
// name is 放射腫瘤科), and the cardiac cath lab rotation (2.1.5) is part of 影像醫學科's curriculum.
function reportDepartment(record) {
    const name = String(record?.trainingType || '').trim();
    if (!name || name === '未分類') return '未分類科別';
    if (name === '放射治療科') return '放射腫瘤科';
    if (name === '心導管室') return '影像醫學科';
    return name;
}

function renderAttemptBarChart(title, groups, options = {}) {
    const spec = attemptBarSpec(groups, options);
    if (spec) createChart(title, spec.type, spec.labels, spec.datasets, spec.scales, spec.options);
}

// The bars of every attempt per item, as { type, labels, datasets, scales, options } for createChart or a panel.
function attemptBarSpec(groups, { min = 60 } = {}) {
    const names = Object.keys(groups);
    if (!names.length) return null;
    const maxAttempts = Math.max(...Object.values(groups).map(list => list.length));
    // Every bar chart in the report is vertical. Score and date fit above up to three bars per group (and
    // when the bars are not crowded); otherwise only the score is shown.
    const withDates = maxAttempts <= 3 && names.length * maxAttempts <= 18;
    const datasets = Array.from({ length: maxAttempts }, (_, index) => {
        const color = attemptColor(index, maxAttempts);
        const latest = index === maxAttempts - 1;
        const items = names.map(name => groups[name][index]);
        return {
            label: `第 ${index + 1} 次`,
            data: items.map(record => (record ? scoreOrNull(record.scoreRaw) : null)),
            ...(withDates ? { valueLabels: scorePointLabels(items) } : {}),
            backgroundColor: color, borderColor: latest && maxAttempts > 1 ? LATEST_BORDER : color,
            borderWidth: latest && maxAttempts > 1 ? 2 : 1, borderRadius: 6, maxBarThickness: 30,
            // An item assessed fewer times keeps its bars centred instead of leaving empty slots.
            skipNull: true
        };
    });
    return { type: 'bar', labels: names.map(name => axisLabel(name)), datasets, scales: { y: { min, max: 100 } }, options: {} };
}

// Part chart: body parts (and 學中, the part-level work of instruments without part forms) only.
// 學前／學後 forms go to the 學前／學後對比 chart (renderStageCharts), so they are left out here.
function renderDopsCharts(sName, sData) {
    const records = sData.filter(record => record.type === 'DOPS' && getSmartGroupName(record) !== DOPS_STAGE_GROUP);
    const stations = Object.entries(groupBy(records, record => record.instrumentType || '未分類儀器'));
    if (stations.length === 1) {
        const [[inst, list]] = stations;
        renderAttemptBarChart(`【${sName}】DOPS 部位細項成績 - ${inst}`, groupBy(list, getSmartGroupName));
        return;
    }
    // Every station on one page, in rotation order.
    const firstDate = list => list.map(record => record.date).sort()[0] || '';
    stations.sort(([, a], [, b]) => firstDate(a).localeCompare(firstDate(b)));
    createChartPanels(`【${sName}】DOPS 部位細項成績（各站）`, stations.map(([inst, list]) => ({
        subtitle: inst, ...attemptBarSpec(groupBy(list, getSmartGroupName))
    })));
}

function renderSkillCharts(sName, type, records) {
    // Mini-CEX and CbD: one chart per type, every item and every attempt (items assessed once included).
    if (type !== '實習總評量表') {
        if (!records.length) return;
        const scores = records.map(record => scoreOrNull(record.scoreRaw)).filter(score => score !== null);
        const min = Math.min(60, Math.floor(Math.min(...scores, 60) / 10) * 10);
        renderAttemptBarChart(`【${sName}】${type} 細項成績`, groupBy(records, reportGroupName), { min });
        return;
    }
    const remaining = renderSingleScoreGroups(sName, type, records);
    if (!remaining.length) return;
    const groups = groupBy(remaining, reportGroupName);
    const names = Object.keys(groups);
    const labels = attemptLabels(Object.values(groups));
    const datasets = names.map(name => {
        const color = instrumentColor(name);
        return {
            label: name,
            data: groups[name].map(record => scoreOrNull(record.scoreRaw)),
            valueLabels: scorePointLabels(groups[name], labels),
            borderColor: color, backgroundColor: color,
            tension: 0.1, fill: false, pointRadius: 6, spanGaps: true
        };
    });
    // With many lines the point labels overlap; the scores are on the bar chart that follows.
    const crowded = names.length > 3;
    createChart(`【${sName}】${type} 成長曲線（細項／儀器互比）`, 'line', labels, datasets, { y: { min: 60, max: 100 } }, {
        labelPoints: crowded ? 'none' : 'all'
    });
    renderAttemptBarChart(`【${sName}】${type} 細項成績對照`, groups);
}

function examStage(record) {
    const text = `${record.title || ''} ${record.instrumentType || ''}`;
    if (text.includes('學前')) return '學前';
    if (text.includes('學後')) return '學後';
    return null;
}

function renderExamCharts(sName, sData) {
    const records = sData.filter(record => record.type === '筆試成績' && record.instrumentType !== '基礎課程');
    if (!records.length) return;
    const stages = ['學前', '學後'];
    const instStageMap = {};
    records.forEach(record => {
        // 規範化儀器名稱 (學前總評估 / 學後總評估 -> 總評估)
        let inst = record.instrumentType || '未分類儀器';
        if (inst.includes('總評估')) inst = '總評估';
        instStageMap[inst] ||= { 學前: [], 學後: [] };
        const stage = examStage(record);
        const score = scoreOrNull(record.scoreRaw);
        if (stage && score !== null) instStageMap[inst][stage].push({ record, score });
    });

    // Records are sorted by date, so the last entry of each stage is the latest attempt.
    const latest = (inst, stage) => instStageMap[inst][stage][instStageMap[inst][stage].length - 1] ?? null;
    const instruments = Object.keys(instStageMap);
    const datasets = stages.map((stage, index) => {
        const points = instruments.map(inst => latest(inst, stage));
        return {
            label: stage,
            data: points.map(point => point?.score ?? null),
            valueLabels: points.map(point => (point ? [formatNumber(point.score), shortDate(point.record.date)] : '')),
            backgroundColor: attemptColor(index, stages.length), borderColor: attemptColor(index, stages.length),
            borderWidth: 1, borderRadius: 6, maxBarThickness: 30
        };
    });
    createChart(`【${sName}】筆試成績：學前 vs 學後`, 'bar', instruments, datasets, { y: { min: 60, max: 100 } });
}

function basicCourseName(record) {
    return String(record.title || '').replace(/^基礎課程[：:]\s*/, '').replace(/-\d+$/, '').trim() || '基礎課程';
}

function renderBasicCourseCharts(sName, sData) {
    const records = sData.filter(record => record.type === '筆試成績' && record.instrumentType === '基礎課程');
    if (!records.length) return;
    renderAttemptBarChart(`【${sName}】基礎課程細項成績`, groupBy(records, basicCourseName));
}

// One chart for all satisfaction surveys: instruments side by side, attempts from light to dark.
function renderSurveyCharts(sName, sData) {
    const records = sData.filter(record => record.type === '問卷調查');
    if (!records.length) return;
    const groups = groupBy(records, record => record.instrumentType || '未分類儀器');
    renderAttemptBarChart(`【${sName}】學習滿意度調查`, groups, { min: 70 });
}

// 學前/學後 階段對比 (按評量類型分別做儀器互比)
function renderStageCharts(sName, sData) {
    FEEDBACK_TYPES.forEach(type => {
        const stageData = sData.filter(record => record.type === type && /學前|學後/.test(record.title || ''));
        if (!stageData.length) return;
        const instStageMap = {};
        stageData.forEach(record => {
            const inst = record.instrumentType || '未分類儀器';
            instStageMap[inst] ||= { 學前: [], 學後: [] };
            const score = scoreOrNull(record.scoreRaw);
            if (score !== null) instStageMap[inst][record.title.includes('學前') ? '學前' : '學後'].push(score);
        });
        const stages = ['學前', '學後'].filter(stage => Object.values(instStageMap).some(map => map[stage].length));
        if (!stages.length) return;
        const instruments = Object.keys(instStageMap);
        const averages = Object.fromEntries(instruments.map(inst => [inst, {
            學前: averageOrNull(instStageMap[inst].學前), 學後: averageOrNull(instStageMap[inst].學後)
        }]));
        const datasets = instruments.map(inst => ({
            label: inst,
            data: stages.map(stage => averages[inst][stage]),
            backgroundColor: instrumentColor(inst),
            borderColor: instrumentColor(inst),
            borderWidth: 1, borderRadius: 4, maxBarThickness: 40
        }));
        createChart(`【${sName}】${type} 學前／學後對比（儀器互比）`, 'bar', stages, datasets, { y: { min: 60, max: 100 } });
    });
}

// 全部學員問卷總覽：只在報告含多位學員時才有意義
function renderAllSurveyOverview(records) {
    const surveys = records.filter(record => record.type === '問卷調查').sort(byDate);
    if (!surveys.length) return;
    const labels = surveys.map(record => [record.studentName, shortDate(record.date)]);
    createChart('全部學員學習滿意度調查總覽（依日期排列）', 'bar', labels, [{
        label: '滿意度分數',
        data: surveys.map(record => scoreOrNull(record.scoreRaw)),
        backgroundColor: ATTEMPT_DARK_HEX,
        borderColor: ATTEMPT_DARK_HEX,
        borderWidth: 1, borderRadius: 6, maxBarThickness: 25
    }], { y: { min: 70, max: 100 } });
}

/* Overview and feedback pages */
function createReportPage(className, html, gridId = 'chartGrid') {
    const card = document.createElement('section');
    card.className = `chart-card record-summary report-page ${className}`;
    card.innerHTML = html;
    document.getElementById(gridId).appendChild(card);
    return card;
}

function overviewGroupName(record) {
    if (record.type === '筆試成績') {
        if (record.instrumentType === '基礎課程') return basicCourseName(record);
        const inst = record.instrumentType || '未分類儀器';
        return inst.includes('總評估') ? '總評估' : inst;
    }
    if (record.type === '問卷調查') return record.instrumentType || '學習滿意度';
    return reportItemName(record);
}

function overviewCell(point, format) {
    return point ? `第 ${point.index + 1} 次：${format(point.value)}（${shortDate(point.record.date)}）` : '—';
}

function seriesRow(type, item, records, getValue, format) {
    const ends = seriesEnds(records, getValue);
    const repeated = Boolean(ends && ends.count > 1);
    const pending = records.filter(record => {
        const value = getValue(record);
        return value === null || !Number.isFinite(value);
    }).length;
    return {
        type, item, count: records.length, pending,
        first: ends ? overviewCell(ends.first, format) : null,
        last: repeated ? overviewCell(ends.last, format) : '—',
        change: repeated ? formatChange(ends.last.value - ends.first.value) : '—'
    };
}

function buildOverviewRows(records) {
    const rows = [];
    const types = [...new Set([...OVERVIEW_TYPE_ORDER, ...records.map(record => record.type)])];
    types.forEach(type => {
        const list = records.filter(record => record.type === type);
        if (!list.length) return;
        if (type === 'Milestone') {
            const groups = groupBy(list, record => record.instrumentType || '未指定儀器');
            Object.entries(groups).forEach(([inst, group]) => rows.push(seriesRow(type,
                Object.keys(groups).length > 1 ? `${inst}（核心能力平均）` : '核心能力平均', group, milestoneOverall, formatLevel)));
        } else if (type === 'EPA') {
            Object.entries(groupBy(list, record => record.instrumentType || '未指定儀器')).forEach(([inst, group]) => {
                const describe = (record, index) => `第 ${index + 1} 次：${[1, 2, 3]
                    .map(j => `OPA${j} ${record.opaScores?.[j] || '-'}`).join('／')}（${shortDate(record.date)}）`;
                rows.push({
                    type, item: inst, count: group.length,
                    first: describe(group[0], 0),
                    last: group.length > 1 ? describe(group[group.length - 1], group.length - 1) : '—',
                    change: '—'
                });
            });
        } else if (SCORE_TYPES.has(type)) {
            Object.entries(groupBy(list, overviewGroupName)).forEach(([item, group]) =>
                rows.push(seriesRow(type, item, group, record => scoreOrNull(record.scoreRaw), formatScore)));
        } else {
            rows.push({ type, item: '文字紀錄', count: list.length, first: '—', last: '—', change: '—' });
        }
    });
    return rows;
}

function createOverviewPage(studentName, records) {
    const rows = buildOverviewRows(records);
    if (!rows.length) return;
    const esc = escapeAssessmentText;
    const period = getReportMetadata(records).period;
    createReportPage('report-overview', `<div class="record-summary-inner">
        <h3 class="adaptive-title">【${esc(studentName)}】評量總覽</h3>
        <p class="report-page-lead">共 ${records.length} 筆紀錄 · 期間 ${esc(period)} · 「第 N 次」依評量日期由舊到新排列</p>
        <div class="report-table-wrap"><table class="report-table">
            <thead><tr><th>評量類型</th><th>項目</th><th>次數</th><th>第 1 次</th><th>最近一次</th><th>變化</th></tr></thead>
            <tbody>${rows.map(row => `<tr><td>${esc(row.type)}</td><td>${esc(row.item)}</td>
                <td>${esc(row.count)}${row.pending ? ` ${pendingBadge(`${row.pending} 筆未評`)}` : ''}</td>
                <td>${row.first === null ? pendingBadge() : esc(row.first)}</td>${[row.last, row.change]
                .map(value => `<td>${esc(value)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div></div>`);
}

function growthLevel(value) {
    return value === null || value === undefined ? '—' : `L${formatNumber(value)}`;
}

function growthOpa(value) {
    if (value === null || value === undefined) return '—';
    return formatOpa(value);
}

function growthRange(first, last, formatter) {
    return `${formatter(first)} → ${formatter(last)}`;
}

function growthDelta(first, last, prefix = 'Δ ') {
    if (first === null || first === undefined || last === null || last === undefined) return '';
    const diff = Math.round((last - first) * 10) / 10;
    return `${prefix}${diff > 0 ? '+' : ''}${formatNumber(diff)}`;
}

function growthMilestoneHtml(milestone) {
    if (!milestone.first || !milestone.last) return '—';
    const overallFirst = averageOrNull(milestone.first.levels);
    const overallLast = averageOrNull(milestone.last.levels);
    const lines = [`<div>平均 ${growthRange(overallFirst, overallLast, growthLevel)}（${growthDelta(overallFirst, overallLast) || '—'}）</div>`];
    if (milestone.metCount !== null && milestone.metCount !== undefined && milestone.itemCount) {
        lines.push(`<div>最近一次達標 ${milestone.metCount}/${milestone.itemCount} 項（目標 L${formatNumber(milestone.target)}）</div>`);
    }
    if (milestone.count > 1) {
        const core = milestone.first.core.map((value, index) => `${escapeAssessmentText(CORE_COMPETENCIES[index])} ${growthDelta(value, milestone.last.core[index], '') || '—'}`).join(' · ');
        lines.push(`<small class="growth-core-values">核心能力 Δ：${core}</small>`);
    }
    return lines.join('');
}

// 放射治療 EPAs have one whole-task level (kept in the OPA1 slot), no OPA stages.
const growthEpaLanes = epa => (epa.wholeTask ? [[epa.opa[0], '整體任務']] : epa.opa.map((item, index) => [item, `OPA${index + 1}`]));

function growthEpaHtml(epa) {
    if (!epa.count) return '—';
    if (epa.wholeTask) return `<div>整體任務：${epa.opa[0].count ? growthRange(epa.opa[0].first, epa.opa[0].last, growthOpa) : '未評'}</div>`;
    return epa.opa.map((item, index) => `<div>OPA${index + 1}：${item.count ? growthRange(item.first, item.last, growthOpa) : '未評'}</div>`).join('');
}

function growthCrossedHtml(epa) {
    if (!epa.count) return '—';
    return growthEpaLanes(epa).map(([item, name]) => `<div>${name}：${!item.count ? '未評' : item.startedAbove
        ? '起點已在 3a 以上'
        : item.crossedAt
            ? `第 ${item.crossedAt.index} 次（${escapeAssessmentText(item.crossedAt.date)}）`
            : '尚未跨過'}</div>`).join('');
}

function growthStatusClass(status) {
    return {
        '持續達標': 'growth-status-success',
        '剛達標': 'growth-status-reached',
        '進步中未達標': 'growth-status-progress',
        '持平或下降': 'growth-status-plateau',
        '資料不足': 'growth-status-insufficient',
        '單次評量': 'growth-status-single',
        '未評': 'growth-status-insufficient',
        '進步': 'growth-status-progress',
        '下降': 'growth-status-plateau',
        '持平': 'growth-status-plateau'
    }[status] || 'growth-status-insufficient';
}

function growthJudgmentHtml(row) {
    const statuses = [`Milestone：${row.milestone.status}`];
    if (row.epa.count) growthEpaLanes(row.epa).forEach(([item, name]) => { if (item.count) statuses.push(`${name}：${item.status}`); });
    const reach = row.epa.count ? growthEpaLanes(row.epa).map(([item, name]) => item.count && item.reach ? `${name} ${item.reach}` : '').filter(Boolean) : [];
    return statuses.map(status => {
        const label = status.split('：')[1];
        return `<span class="growth-status ${growthStatusClass(label)}">${escapeAssessmentText(status)}</span>`;
    }).join('') + (reach.length ? `<div class="growth-reach">${escapeAssessmentText(reach.join('、'))}</div>` : '');
}

function growthFlagsHtml(row) {
    const flags = [];
    if (row.flags.teacherChange.changed) flags.push('<span class="growth-tag">換教師</span>');
    // Only Milestone is checked: EPA OPA1–3 are different stages, so one level for all three is ordinary.
    const uniformDates = row.flags.uniformScore.milestone;
    if (uniformDates.length) flags.push(`<span class="growth-tag" title="${escapeAssessmentText(uniformDates.join('、'))}">全項同分：Milestone ${uniformDates.length} 張</span>`);
    if (row.flags.plateauNotes.length) {
        const notes = row.flags.plateauNotes.map(note => `<p>${escapeAssessmentText(note)}</p>`).join('');
        flags.push(`<details class="growth-plateau"><summary class="growth-tag">持平：見 DOPS 建議</summary><div class="growth-plateau-notes">${notes}</div></details>`);
    }
    return flags.length ? flags.join(' ') : '—';
}

/* Growth charts: one column per station in rotation order; inside a column the attempts run from
 * light (first) to dark (latest), so a rise or a plateau is visible without reading numbers. */
const GROWTH_STATUS_COLORS = {
    '持續達標': ['#d1fae5', '#065f46'], '剛達標': ['#cffafe', '#155e75'], '進步中未達標': ['#fef3c7', '#92400e'],
    '持平或下降': ['#fee2e2', '#991b1b'], '資料不足': ['#e2e8f0', '#475569'], '進步': ['#fef3c7', '#92400e'],
    '下降': ['#fee2e2', '#991b1b'], '持平': ['#fee2e2', '#991b1b'],
    // UGY: one form per station is the expected amount, shown without judgement.
    '單次評量': ['#e0e7ff', '#3730a3'], '未評': ['#e2e8f0', '#475569']
};
const GROWTH_STATUS_SHORT = { '持續達標': '持續達標', '剛達標': '剛達標', '進步中未達標': '進步中', '持平或下降': '持平/下降', '資料不足': '資料不足', '進步': '進步', '下降': '下降', '持平': '持平', '單次評量': '單次評量', '未評': '未評' };

// The diagnostic EPAs split one examination into three stages, each rated on its own scale.
const OPA_STAGE_NAMES = { 1: '檢查前準備', 2: '執行檢查', 3: '檢查後處置' };

/* EPA: a grid of separate panels, one row per OPA stage and one column per station. EPA rates the
 * station's own examination and each OPA is its own stage, so no line ever runs from one panel to the
 * next: a lower start at a new station is expected, and only the climb inside a panel is read. */
// Stations with OPA1–3 (放射診斷, 核醫) share one grid; 放射治療 gets its own one-row grid for the whole task.
function growthEpaGridSvg(rows) {
    const rated = rows.filter(row => row.epa.count);
    return epaGridSvg(rated.filter(row => !row.epa.wholeTask), false)
        + epaGridSvg(rated.filter(row => row.epa.wholeTask), true);
}

function epaGridSvg(stations, wholeTask) {
    const esc = escapeAssessmentText;
    if (!stations.length) return '';
    const lanes = wholeTask ? [0] : [0, 1, 2];
    const W = reportSvgWidth, labelW = 104, gap = 12, headerH = 26, cellH = 112, rowGap = 14, right = 8;
    const cellW = (W - labelW - right - gap * (stations.length - 1)) / stations.length;
    const H = headerH + lanes.length * cellH + (lanes.length - 1) * rowGap + 8;
    const [min, max] = [0.5, 8.5];
    const pad = 16; // room for the latest value label above the highest point
    const parts = [];
    stations.forEach((row, column) => {
        const x0 = labelW + column * (cellW + gap);
        parts.push(`<text x="${x0 + cellW / 2}" y="${headerH - 9}" text-anchor="middle" class="growth-svg-station">${esc(row.station)}</text>`);
    });
    lanes.forEach(opaIndex => {
        const y0 = headerH + opaIndex * (cellH + rowGap);
        const y = value => y0 + pad + (cellH - pad - 4) * (1 - (value - min) / (max - min));
        const color = SERIES_COLORS[opaIndex];
        const laneName = wholeTask ? '整體任務' : `OPA${opaIndex + 1}`;
        parts.push(`<text x="0" y="${y0 + cellH / 2 - 4}" class="growth-svg-lane" fill="${color}">${laneName}</text>`);
        if (!wholeTask) parts.push(`<text x="0" y="${y0 + cellH / 2 + 12}" class="growth-svg-rowname">${OPA_STAGE_NAMES[opaIndex + 1]}</text>`);
        stations.forEach((row, column) => {
            const x0 = labelW + column * (cellW + gap);
            const item = row.epa.opa[opaIndex];
            // UGY only need 1 (僅隨側觀察): no supervision zone and no 3a line, the target line sits at 1.
            const ugy = row.program === 'UGY';
            const targetTitle = ugy ? 'UGY 最低要求 1（僅隨側觀察）' : `目標 ${formatOpa(item.target ?? 7)}（可獨立執行）`;
            parts.push(`<rect x="${x0}" y="${y0}" width="${cellW}" height="${cellH}" rx="6" fill="#fff" stroke="#cbd5e1"/>`);
            if (!ugy) parts.push(`<rect x="${x0 + 1}" y="${y(3.5)}" width="${cellW - 2}" height="${y0 + cellH - 1 - y(3.5)}" fill="#fee2e2" opacity="0.55"/>`);
            parts.push(`<line x1="${x0}" x2="${x0 + cellW}" y1="${y(item.target ?? 7)}" y2="${y(item.target ?? 7)}" stroke="${LATEST_BORDER}" stroke-dasharray="5 4" stroke-width="1.2"><title>${targetTitle}</title></line>`);
            // The official PGY minimum (3a), lighter than the target.
            if (!ugy) parts.push(`<line x1="${x0}" x2="${x0 + cellW}" y1="${y(4)}" y2="${y(4)}" stroke="#94a3b8" stroke-dasharray="2 3" stroke-width="1"><title>公版 PGY 最低要求 3a</title></line>`);
            if (column === 0) {
                [[7, '4'], [4, '3a'], [1, '1']].forEach(([value, label]) => {
                    parts.push(`<text x="${x0 - 4}" y="${y(value) + 4}" text-anchor="end" class="growth-svg-tick-small">${label}</text>`);
                });
            }
            const points = row.epa.series.map(entry => ({ date: entry.date, teacher: entry.teacher, value: entry.values[opaIndex] }))
                .filter(entry => entry.value !== null && entry.value !== undefined && entry.value > 0);
            if (!points.length) {
                parts.push(`<text x="${x0 + cellW / 2}" y="${y0 + cellH / 2 + 4}" text-anchor="middle" class="growth-svg-empty">未評</text>`);
                return;
            }
            const px = index => (points.length === 1 ? x0 + cellW / 2 : x0 + 14 + (cellW - 28) * index / (points.length - 1));
            points.forEach((entry, index) => {
                if (index > 0 && entry.teacher !== points[index - 1].teacher) {
                    const xm = (px(index) + px(index - 1)) / 2;
                    parts.push(`<line x1="${xm}" x2="${xm}" y1="${y0 + 4}" y2="${y0 + cellH - 4}" stroke="#b45309" stroke-dasharray="3 3"><title>換教師：${esc(points[index - 1].teacher)} → ${esc(entry.teacher)}</title></line>`);
                }
            });
            parts.push(`<path d="${points.map((entry, index) => `${index ? 'L' : 'M'}${px(index).toFixed(1)},${y(entry.value).toFixed(1)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="2"/>`);
            points.forEach((entry, index) => {
                const latest = index === points.length - 1;
                parts.push(`<circle cx="${px(index)}" cy="${y(entry.value)}" r="${latest ? 5.5 : 4}" fill="${attemptColor(index, points.length)}" stroke="${latest ? LATEST_BORDER : '#fff'}" stroke-width="${latest ? 2 : 1.2}"><title>${esc(`${row.station} ${entry.date} ${entry.teacher}：${laneName} ${formatOpa(entry.value)}`)}</title></circle>`);
                if (latest) parts.push(`<text x="${px(index)}" y="${y(entry.value) - 9}" text-anchor="middle" class="growth-svg-value-latest">${esc(formatOpa(entry.value))}</text>`);
            });
            // The reading of this panel, in its own corner.
            const [bg, fg] = GROWTH_STATUS_COLORS[item.status] || GROWTH_STATUS_COLORS['資料不足'];
            const label = GROWTH_STATUS_SHORT[item.status] || item.status;
            const w = label.length * 11 + 10;
            // Top left: above the target line, where only a level-5 point could sit.
            parts.push(`<rect x="${x0 + 4}" y="${y0 + 4}" width="${w}" height="17" rx="3" fill="${bg}"/>`);
            parts.push(`<text x="${x0 + 4 + w / 2}" y="${y0 + 16}" text-anchor="middle" class="growth-svg-badge" fill="${fg}">${esc(label)}</text>`);
            // Below the target, where the latest level stands against the 3a minimum.
            if (item.reach && item.status !== '持續達標' && item.status !== '剛達標') {
                const [rbg, rfg] = item.reach === '未達 3a' ? ['#fee2e2', '#991b1b'] : ['#f1f5f9', '#334155'];
                const rw = item.reach.length * 9 + 10;
                parts.push(`<rect x="${x0 + cellW - rw - 4}" y="${y0 + 4}" width="${rw}" height="17" rx="3" fill="${rbg}"/>`);
                parts.push(`<text x="${x0 + cellW - 4 - rw / 2}" y="${y0 + 16}" text-anchor="middle" class="growth-svg-badge" fill="${rfg}">${esc(item.reach)}</text>`);
            }
        });
    });
    const title = wholeTask ? '放射治療 EPA 信賴等級：整體任務（不分 OPA）' : 'EPA 信賴等級：各站、各 OPA 分開看';
    const ariaDetail = wholeTask ? '每格是一個放射治療 EPA 的整體任務' : '每格是一站的一個 OPA';
    return `<figure class="growth-chart"><figcaption>${title}</figcaption>
        <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}，${ariaDetail}，由第 1 次到最近一次" class="growth-svg">${parts.join('')}</svg></figure>`;
}

/* Milestone: items are mostly shared across stations, so the whole training is one curve. Each station
 * is a shaded band; the line is solid inside a station and dashed across a station change, where a
 * small dip is expected. */
function milestoneJourneySvg(journey) {
    const esc = escapeAssessmentText;
    if (!journey || journey.points.length < 2) return '';
    const W = reportSvgWidth, H = 300, left = 44, right = 58, top = 22, bottom = 52, gap = 10;
    const plotW = W - left - right, plotH = H - top - bottom;
    const [min, max] = [0.5, 5.5];
    const y = value => top + plotH - (value - min) / (max - min) * plotH;
    const segments = journey.segments;
    // Each station gets width in proportion to its forms, with a gap between stations.
    const slot = (plotW - gap * (segments.length - 1)) / journey.points.length;
    const parts = [];
    const xOf = new Map();
    let cursor = left;
    segments.forEach((segment, index) => {
        const width = slot * segment.count;
        parts.push(`<rect x="${cursor}" y="${top}" width="${width}" height="${plotH}" rx="4" fill="${index % 2 ? '#f1f5f9' : '#f8fafc'}" stroke="#e2e8f0"/>`);
        parts.push(`<text x="${cursor + width / 2}" y="${top + plotH + 20}" text-anchor="middle" class="growth-svg-station">${esc(segment.station)}</text>`);
        parts.push(`<text x="${cursor + width / 2}" y="${top + plotH + 38}" text-anchor="middle" class="growth-svg-flag">${esc(shortDate(segment.from))}–${esc(shortDate(segment.to))}</text>`);
        for (let i = segment.start; i <= segment.end; i++) xOf.set(i, cursor + slot * (i - segment.start + 0.5));
        cursor += width + gap;
    });
    [1, 2, 3, 4, 5].forEach(value => {
        parts.push(`<line x1="${left}" x2="${W - right}" y1="${y(value)}" y2="${y(value)}" stroke="#e2e8f0" stroke-opacity="0.8"/>`);
        parts.push(`<text x="${left - 8}" y="${y(value) + 4}" text-anchor="end" class="growth-svg-tick">L${value}</text>`);
    });
    // UGY have no Milestone target, so no target line.
    if (journey.target !== null && journey.target !== undefined) {
        parts.push(`<line x1="${left}" x2="${W - right}" y1="${y(journey.target)}" y2="${y(journey.target)}" stroke="${LATEST_BORDER}" stroke-dasharray="6 4" stroke-width="1.5"/>`);
        parts.push(`<text x="${W - right + 6}" y="${y(journey.target) - 2}" class="growth-svg-target">目標</text>`);
        parts.push(`<text x="${W - right + 6}" y="${y(journey.target) + 12}" class="growth-svg-target">L${journey.target}</text>`);
    }
    const { points } = journey;
    const coreAt = parts.length;
    segments.forEach((segment, index) => {
        const path = [];
        for (let i = segment.start; i <= segment.end; i++) path.push(`${path.length ? 'L' : 'M'}${xOf.get(i).toFixed(1)},${y(points[i].value).toFixed(1)}`);
        if (path.length > 1) parts.push(`<path d="${path.join(' ')}" fill="none" stroke="#1e293b" stroke-width="2.5"/>`);
        if (index > 0) {
            const change = journey.changes[index - 1];
            const x1 = xOf.get(segment.start - 1), x2 = xOf.get(segment.start);
            parts.push(`<path d="M${x1.toFixed(1)},${y(change.before.value).toFixed(1)} L${x2.toFixed(1)},${y(change.after.value).toFixed(1)}" fill="none" stroke="#475569" stroke-width="1.5" stroke-dasharray="4 4"><title>${esc(`換站 ${change.from} → ${change.to}：${change.change > 0 ? '+' : ''}${change.change}`)}</title></path>`);
        }
    });
    // The five core competencies, drawn the same way, sit in a group that stays hidden until the
    // viewer ticks 「顯示 5 項核心能力」 above the chart.
    const core = [];
    CORE_COMPETENCIES.forEach((name, coreIndex) => {
        const color = SERIES_COLORS[coreIndex % SERIES_COLORS.length];
        const value = i => points[i]?.core?.[coreIndex];
        segments.forEach((segment, index) => {
            const path = [];
            for (let i = segment.start; i <= segment.end; i++) {
                if (value(i) === null || value(i) === undefined) continue;
                path.push(`${path.length ? 'L' : 'M'}${xOf.get(i).toFixed(1)},${y(value(i)).toFixed(1)}`);
            }
            if (path.length > 1) core.push(`<path d="${path.join(' ')}" fill="none" stroke="${color}" stroke-width="1.8"/>`);
            const before = value(segment.start - 1);
            if (index > 0 && before !== null && before !== undefined && value(segment.start) !== null && value(segment.start) !== undefined) {
                core.push(`<path d="M${xOf.get(segment.start - 1).toFixed(1)},${y(before).toFixed(1)} L${xOf.get(segment.start).toFixed(1)},${y(value(segment.start)).toFixed(1)}" fill="none" stroke="${color}" stroke-width="1.2" stroke-dasharray="3 4" stroke-opacity="0.7"/>`);
            }
        });
        points.forEach((point, i) => {
            if (value(i) === null || value(i) === undefined) return;
            core.push(`<circle cx="${xOf.get(i)}" cy="${y(value(i))}" r="3" fill="${color}"><title>${esc(`${point.date} ${point.station}：${name} L${formatNumber(value(i))}`)}</title></circle>`);
        });
    });
    // Behind the average line and its points, so the average stays readable.
    parts.splice(coreAt, 0, `<g class="milestone-core">${core.join('')}</g>`);

    points.forEach((point, index) => {
        const latest = index === points.length - 1;
        const segmentEnd = segments.some(segment => segment.end === index);
        parts.push(`<circle cx="${xOf.get(index)}" cy="${y(point.value)}" r="${latest ? 7 : 5}" fill="${attemptColor(index, points.length)}" stroke="${latest ? LATEST_BORDER : '#fff'}" stroke-width="${latest ? 2 : 1.5}"><title>${esc(`${point.date} ${point.station} ${point.teacher}：L${formatNumber(point.value)}`)}</title></circle>`);
        // Each station's last level is labelled: it is what the next station starts from.
        if (segmentEnd) parts.push(`<text x="${xOf.get(index)}" y="${y(point.value) - 11}" text-anchor="middle" class="${latest ? 'growth-svg-value-latest' : 'growth-svg-value'}">L${esc(formatNumber(point.value))}</text>`);
    });
    const title = `Milestone 整個訓練期（12 項平均，L${formatNumber(journey.first)} → L${formatNumber(journey.last)}）`;
    const legend = CORE_COMPETENCIES.map((name, index) => `<span><i style="background:${SERIES_COLORS[index % SERIES_COLORS.length]}"></i>${esc(name)}</span>`).join('');
    // Hidden by default: whoever presents decides whether the five lines are shown (and printed).
    return `<figure class="growth-chart milestone-journey"><figcaption>${title}
            <label class="growth-toggle"><input type="checkbox" onchange="this.closest('figure').classList.toggle('show-core', this.checked)"> 顯示 5 項核心能力</label></figcaption>
        <div class="milestone-core-legend">${legend}<span class="milestone-core-average"><i></i>12 項平均</span></div>
        <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" class="growth-svg">${parts.join('')}</svg></figure>`;
}

/* Milestone items: the sub-items of each core competency as lines over the whole training, one small
 * chart per core (as CORE_MAP groups them). Drawn like the curve above: station bands, a solid line
 * within a station, a dashed link across a station change. Hidden until the viewer ticks 「顯示 12 個細項」. */
// The sub-competency names on the official 放射診斷 Milestone form (版本 1.1), in TARGET_MILESTONES order.
const MILESTONE_ITEM_NAMES = [
    '放射診斷造影相關知識能力', '儀器品保與輻射安全',
    '與其他專業團隊之有效溝通', '與病人及陪同者之妥善溝通',
    '放射診斷造影技術', '儀器設備異常狀況處理', '病人安全', '任務交接', '跨領域團隊合作照護',
    '提升本職技能',
    '專業價值', '責任擔當'
];

function milestoneCoreItemsSvg(journey, core) {
    const esc = escapeAssessmentText;
    const { points, segments } = journey;
    const items = CORE_MAP[core];
    const W = reportSvgWidth, H = 180, left = 44, right = 58, top = 10, bottom = 26, gap = 10;
    const plotW = W - left - right, plotH = H - top - bottom;
    const [min, max] = [0.5, 5.5];
    const y = value => top + plotH - (value - min) / (max - min) * plotH;
    const slot = (plotW - gap * (segments.length - 1)) / points.length;
    const parts = [];
    const xOf = new Map();
    let cursor = left;
    segments.forEach((segment, index) => {
        const width = slot * segment.count;
        parts.push(`<rect x="${cursor}" y="${top}" width="${width}" height="${plotH}" rx="4" fill="${index % 2 ? '#f1f5f9' : '#f8fafc'}" stroke="#e2e8f0"/>`);
        parts.push(`<text x="${cursor + width / 2}" y="${top + plotH + 18}" text-anchor="middle" class="growth-svg-tick-small">${esc(segment.station)}</text>`);
        for (let i = segment.start; i <= segment.end; i++) xOf.set(i, cursor + slot * (i - segment.start + 0.5));
        cursor += width + gap;
    });
    [1, 2, 3, 4, 5].forEach(value => {
        parts.push(`<line x1="${left}" x2="${W - right}" y1="${y(value)}" y2="${y(value)}" stroke="#e2e8f0" stroke-opacity="0.8"/>`);
        parts.push(`<text x="${left - 8}" y="${y(value) + 4}" text-anchor="end" class="growth-svg-tick">L${value}</text>`);
    });
    if (journey.target !== null && journey.target !== undefined) {
        parts.push(`<line x1="${left}" x2="${W - right}" y1="${y(journey.target)}" y2="${y(journey.target)}" stroke="${LATEST_BORDER}" stroke-dasharray="6 4" stroke-width="1.5"/>`);
        parts.push(`<text x="${W - right + 6}" y="${y(journey.target) + 4}" class="growth-svg-target">目標 L${journey.target}</text>`);
    }
    items.forEach((itemIndex, order) => {
        const color = SERIES_COLORS[order % SERIES_COLORS.length];
        const name = MILESTONE_ITEM_NAMES[itemIndex];
        // Sub-items often share a level; a small offset keeps every line visible (the tooltips give the exact level).
        const offset = (order - (items.length - 1) / 2) * 0.08;
        const value = i => points[i]?.levels?.[itemIndex];
        const at = i => `${xOf.get(i).toFixed(1)},${y(value(i) + offset).toFixed(1)}`;
        const rated = i => value(i) !== null && value(i) !== undefined;
        segments.forEach((segment, index) => {
            const path = [];
            for (let i = segment.start; i <= segment.end; i++) if (rated(i)) path.push(`${path.length ? 'L' : 'M'}${at(i)}`);
            if (path.length > 1) parts.push(`<path d="${path.join(' ')}" fill="none" stroke="${color}" stroke-width="2"/>`);
            if (index > 0 && rated(segment.start - 1) && rated(segment.start)) {
                const was = value(segment.start - 1), now = value(segment.start);
                parts.push(`<path d="M${at(segment.start - 1)} L${at(segment.start)}" fill="none" stroke="${color}" stroke-width="1.3" stroke-dasharray="4 4"><title>${esc(`換站 ${segments[index - 1].station} → ${segment.station}：${name} L${formatNumber(was)} → L${formatNumber(now)}`)}</title></path>`);
            }
        });
        points.forEach((point, i) => {
            if (!rated(i)) return;
            parts.push(`<circle cx="${xOf.get(i)}" cy="${y(value(i) + offset)}" r="3.5" fill="${color}" stroke="#fff" stroke-width="1"><title>${esc(`${point.date} ${point.station} ${point.teacher}：${name} L${formatNumber(value(i))}`)}</title></circle>`);
        });
    });
    const legend = items.map((itemIndex, order) => `<span><i style="background:${SERIES_COLORS[order % SERIES_COLORS.length]}"></i>${esc(MILESTONE_ITEM_NAMES[itemIndex])}</span>`).join('');
    return `<div class="milestone-item-panel"><div class="milestone-item-head"><strong>${esc(core)}</strong>${legend}</div>
        <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${core}的細項，整個訓練期`)}" class="growth-svg">${parts.join('')}</svg></div>`;
}

function milestoneItemsSvg(journey) {
    if (!journey || journey.points.length < 2) return '';
    const title = 'Milestone 5 項核心能力的細項';
    return `<figure class="growth-chart milestone-items"><figcaption>${title}
            <label class="growth-toggle"><input type="checkbox" onchange="this.closest('figure').classList.toggle('show-items', this.checked)"> 顯示 12 個細項</label></figcaption>
        <div class="milestone-items-body"><p class="growth-note">每張圖是一項核心能力，每條線是其中一個細項。同一站內為實線，換站處為虛線；同等級的線稍微錯開，滑鼠移到點上可看日期、教師與等級。</p>
        ${CORE_COMPETENCIES.map(core => milestoneCoreItemsSvg(journey, core)).join('')}</div></figure>`;
}

// The per-station numbers behind the growth charts. Shown only in 後台 (教學品質檢查), not in the report.
function growthDetailsHtml(rows) {
    const esc = escapeAssessmentText;
    if (!rows.length) return '<p class="consistency-empty">沒有 Milestone 或 EPA 紀錄。</p>';
    return `<details class="growth-details"><summary>詳細數據（OPA1–3 分項、核心能力、教師、DOPS 建議）</summary>
        <p class="growth-note">只列出有 Milestone 或 EPA 的站；期間與教師依直接觀察評量（Milestone、EPA、DOPS、Mini-CEX、CbD）計算。Milestone 起→終為各站內的變化。</p>
        <div class="report-table-wrap growth-table-wrap"><table class="report-table growth-table">
            <thead><tr><th>站別</th><th>期間</th><th>教師</th><th>Milestone 起→終<br><small>核心能力 5 項</small></th><th>EPA OPA1–3 起→終</th><th>跨 3a 的時間</th><th>判讀</th><th>標記</th></tr></thead>
            <tbody>${rows.map(row => `<tr>
                <th scope="row">${esc(row.station)}</th>
                <td>${esc(row.from)}<br>至 ${esc(row.to)}</td>
                <td>${row.teachers.map(esc).join('<br>')}</td>
                <td>${growthMilestoneHtml(row.milestone)}</td>
                <td>${growthEpaHtml(row.epa)}</td>
                <td>${growthCrossedHtml(row.epa)}</td>
                <td class="growth-judgment">${growthJudgmentHtml(row)}</td>
                <td>${growthFlagsHtml(row)}</td>
            </tr>`).join('')}</tbody>
        </table></div></details>`;
}

function createGrowthOverviewPage(studentName, records) {
    if (typeof computeStationGrowth !== 'function') return;
    const rows = computeStationGrowth(records);
    if (!rows.length) return;
    const esc = escapeAssessmentText;
    const journey = typeof computeMilestoneJourney === 'function' ? computeMilestoneJourney(records)[0] : null;
    const epaRows = rows.filter(row => row.epa.count);
    const allUgy = epaRows.length > 0 && epaRows.every(row => row.program === 'UGY');
    const someUgy = epaRows.some(row => row.program === 'UGY');
    const pgyLegend = `<span class="growth-legend-zone"></span>需直接監督（2b 以下）
            <span class="growth-legend-minimum"></span>公版 PGY 最低要求 3a`;
    const epaNote = allUgy
        ? 'EPA 評的是各站自己的檢查，每格是一站的一個 OPA，格與格之間不相連。UGY（實習生）的最低要求是 1（僅隨側觀察），深色虛線畫在 1；PGY 的 3a 最低要求與目標 4 不適用於 UGY。'
        : `EPA 評的是各站自己的檢查，每格是一站的一個 OPA，格與格之間不相連：換站後從較低等級開始是預期中的（OPA2 執行檢查、OPA3 檢查後處置多半是該站的專業），只看每格內最後是否達到目標。目標是 4（完訓時可獨立執行），淺色點線是公版 PGY 最低要求 3a；未達目標的格子在右上角標出「達 3a 未達 4」或「未達 3a」。${someUgy ? 'UGY 期間的站只要求 1（僅隨側觀察），這些格子的深色虛線畫在 1，不畫 3a。' : ''}`;
    const wholeTaskNote = epaRows.some(row => row.epa.wholeTask) ? '<p class="growth-note">放射治療的 EPA 依公版只評「整體任務」一個等級，不分 OPA，另列一張圖；核醫與放射診斷一樣分 OPA1–3，PET/CT 與 SPECT 各算一站。</p>' : '';
    createReportPage('report-growth', `<div class="record-summary-inner">
        <h3 class="adaptive-title">【${esc(studentName)}】成長總覽</h3>
        <p class="report-page-lead">點由淺到深是第 1 次到最近一次評量，加框的是最近一次；深色虛線為目標，橘色虛線為換教師的位置。</p>
        <div class="growth-legend" aria-hidden="true"><span class="growth-legend-dots">${[0, 1, 2, 3].map(index => `<i style="background:${attemptColor(index, 4)}"></i>`).join('')}</span>第 1 次 → 最近一次
            ${allUgy ? '' : pgyLegend}</div>
        ${growthEpaGridSvg(rows)}
        <p class="growth-note">${epaNote}</p>
        ${wholeTaskNote}
        ${milestoneJourneySvg(journey)}
        ${journey && journey.points.length > 1 ? `<p class="growth-note">Milestone 多為各站共同的項目，所以整個訓練期連成一條：同一站內為實線，換站處為虛線；換站時小幅下降再回升是合理的。各站的期間標在站名下方。${journey.program === 'UGY' ? 'UGY（實習生）的 Milestone 不設目標，只看變化，所以沒有目標線。' : ''}</p>` : ''}
        ${milestoneItemsSvg(journey)}
        <p class="growth-note">EPA 的 OPA1–3 是同一項檢查的三個階段，各自評定、各自與目標比較，不取最低或合併；未評的 OPA 不計入。Milestone 與 EPA 等級意義不同，不合併計分。</p>
    </div>`);
}

/* 教學品質檢查: its own view, kept out of the accreditation report and its print. Its button appears
 * only in 後台模式 (匯入資料 menu, or ?qa / #qa in the address). That keeps it out of sight on a shared
 * screen; it is not access control — anyone holding the data files can see everything. The mode is
 * not saved, so a reload always starts with it off. */
let backstageMode = false;
function qaRequested() {
    if (typeof location === 'undefined') return false;
    return /(?:^|[?&#])qa(?:[=&]|$)/i.test(`${location.search || ''}${location.hash || ''}`);
}

function setBackstageMode(on) {
    const wasOn = backstageMode;
    backstageMode = Boolean(on);
    if (typeof document === 'undefined') return;
    const button = document.getElementById('qaModeBtn');
    if (button) button.hidden = !backstageMode;
    const toggle = document.getElementById('backstageToggle');
    if (toggle) {
        toggle.classList[backstageMode ? 'add' : 'remove']('is-active');
        toggle.setAttribute?.('aria-pressed', String(backstageMode));
        const label = document.getElementById('backstageLabel');
        if (label) label.textContent = backstageMode ? '關閉後台模式' : '開啟後台模式';
        const hint = document.getElementById('backstageHint');
        if (hint) hint.textContent = backstageMode ? '隱藏「教學品質檢查」，回到評鑑報告' : '顯示「教學品質檢查」；重新整理頁面後自動關閉';
    }
    // Leaving the mode while looking at the checks returns to the report.
    if (wasOn && !backstageMode && currentViewMode() === 'qa') switchView('chart');
}

function toggleBackstageMode() {
    setBackstageMode(!backstageMode);
    closeImportMenu();
    if (backstageMode) switchView('qa');
}

function revealQaButton() {
    setBackstageMode(qaRequested());
}

// 教師 A, B, … in order of first appearance, for showing the pattern to outsiders without names.
// Names are shown by default: the view exists so the department can follow up with each teacher.
function anonymiseTeachers(records) {
    const aliases = new Map();
    const letter = index => (index < 26 ? '' : String.fromCharCode(65 + Math.floor(index / 26) - 1)) + String.fromCharCode(65 + index % 26);
    [...records].sort(byDate).forEach(record => {
        const name = String(record.teacherName || '').trim();
        if (name && name !== '未註明' && !aliases.has(name)) aliases.set(name, `教師 ${letter(aliases.size)}`);
    });
    return records.map(record => aliases.has(String(record.teacherName || '').trim())
        ? { ...record, teacherName: aliases.get(String(record.teacherName).trim()) } : record);
}

function renderQaView() {
    const grid = document.getElementById('qaGrid');
    if (!grid) return;
    grid.innerHTML = '';
    timelineClusters.length = 0;
    timelineClusters.timelines = 0;
    const nav = document.getElementById('qaNav');
    if (nav) { nav.innerHTML = ''; nav.hidden = true; }
    // Student and training filters choose who is checked; each trainee is then checked on all records.
    const names = [...new Set(getFilteredData().map(record => record.studentName).filter(Boolean))].sort();
    if (!names.length) {
        grid.innerHTML = `<p class="record-empty">${historyData.length ? '沒有符合目前篩選條件的學員' : '請先匯入資料'}</p>`;
        return;
    }
    const anonymise = document.getElementById('qaAnonymize')?.checked === true;
    const source = anonymise ? anonymiseTeachers(historyData) : historyData;
    const chosen = source.filter(record => names.includes(record.studentName));
    // Order for the programme director: the cohort by teacher first, then each trainee for the 導師.
    createTeacherReviewPage(chosen);
    names.forEach(name => createConsistencyPage(name, chosen.filter(record => record.studentName === name)));
    if (names.length > 1) createTeacherComparisonPage(chosen);
    buildQaNav(grid, nav);
}

// A bar that stays at the top while scrolling, with one link per page: the pages are long, and the
// trainee cards and the comparison sit far below the by-teacher page.
function buildQaNav(grid, nav) {
    if (!nav) return;
    const esc = escapeAssessmentText;
    const links = Array.from(grid.children || []).map((card, index) => {
        const title = (card.innerHTML.match(/<h3[^>]*>([^<]*)</) || [])[1] || '';
        const label = title.startsWith('依教師檢視') ? '依教師檢視'
            : title.startsWith('跨學員') ? '跨學員比較'
            : title.replace(/^【(.*)】一致性檢查$/, '$1');
        if (!label) return '';
        card.id = `qa-page-${index}`;
        if (card.dataset) card.dataset.qaLabel = label;
        return `<a href="#qa-page-${index}" onclick="return openQaPage(${index})"${index === 0 ? ' class="qa-nav-main"' : ''}>${esc(label)}</a>`;
    }).filter(Boolean);
    if (links.length < 2) return;
    nav.innerHTML = `<span class="qa-nav-label">跳到：</span>${links.join('')}`;
    nav.hidden = false;
}

// Trainee cards and the comparison start folded so the page stays short; the jump bar, or a trainee's
// name in the grids, unfolds the page and brings it into view.
const QA_FOLD_OPEN = false;
function openQaPage(index) {
    const card = document.getElementById(`qa-page-${index}`);
    if (!card) return true;
    const fold = card.querySelector('.qa-page-fold');
    if (fold) fold.open = true;
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return false;
}

function openQaStudent(name) {
    const cards = Array.from(document.getElementById('qaGrid')?.children || []);
    const index = cards.findIndex(card => card.dataset?.qaLabel === name);
    return index < 0 ? false : openQaPage(index);
}

// A bar in the teacher chart opens that teacher's section (closed by default) and brings it into view.
function openTeacherReview(index) {
    const block = document.getElementById(`teacher-review-${index}`);
    if (!block) return true;
    block.open = true;
    block.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return false;
}

revealQaButton();

/* Consistency checks: findings are prompts for a second look, never verdicts. */
const CONSISTENCY_COUNT_TYPES = ['DOPS', 'Mini-CEX', 'CbD', 'EPA', 'Milestone'];

function consistencyFindingRows(findings) {
    const esc = escapeAssessmentText;
    return findings.map(item => `<tr><td>${esc(item.date)}</td><td>${esc(item.station)}</td><td>${esc(item.type)}</td><td>${esc(item.teacher)}</td><td><span class="consistency-issue consistency-${esc(item.severity)}">${esc(item.issue)}</span></td><td>${esc(item.detail)}</td></tr>`).join('');
}

function consistencyFindingTable(findings, emptyText) {
    if (!findings.length) return `<p class="consistency-empty">${escapeAssessmentText(emptyText)}</p>`;
    return `<div class="report-table-wrap"><table class="report-table consistency-table">
        <thead><tr><th>日期</th><th>站別</th><th>表單</th><th>教師</th><th>問題</th><th>內容</th></tr></thead>
        <tbody>${consistencyFindingRows(findings)}</tbody></table></div>`;
}

function consistencyScoringHtml(findings) {
    if (!findings.length) return '<p class="consistency-empty">未發現評分內部矛盾。</p>';
    // Uniform forms are frequent, so they are summed per station and the forms folded away.
    const uniform = findings.filter(item => item.issue === '全項同分');
    const others = findings.filter(item => item.issue !== '全項同分');
    const byStation = groupBy(uniform, item => item.station);
    const uniformHtml = uniform.length ? `<details class="consistency-fold"><summary><span class="consistency-issue consistency-review">全項同分</span> 共 ${uniform.length} 張：${Object.entries(byStation).map(([station, list]) => `${escapeAssessmentText(station)} ${list.length}`).join('、')}（子項目分數完全相同，可能沒有逐項區分）</summary>${consistencyFindingTable(uniform, '')}</details>` : '';
    return uniformHtml + (others.length ? consistencyFindingTable(others, '') : '');
}

// Feedback findings: reuse is frequent, so those forms are summed per station and folded away like
// uniform scores; every other finding is listed.
function consistencyFeedbackHtml(findings) {
    if (!findings.length) return '<p class="consistency-empty">每張直接觀察表單都有具體回饋。</p>';
    const reused = findings.filter(item => item.issue === '重複使用相同回饋');
    const others = findings.filter(item => item.issue !== '重複使用相同回饋');
    const byStation = groupBy(reused, item => item.station);
    const reusedHtml = reused.length ? `<details class="consistency-fold"><summary><span class="consistency-issue consistency-review">重複使用相同回饋</span> 共 ${reused.length} 張：${Object.entries(byStation).map(([station, list]) => `${escapeAssessmentText(station)} ${list.length}`).join('、')}（與這位學員較早的回饋相同或幾乎相同）</summary>${consistencyFindingTable(reused, '')}</details>` : '';
    return reusedHtml + (others.length ? consistencyFindingTable(others, '') : '');
}

// The trainee's findings on one date axis, one lane per kind, with the stations as bands above: shows
// whether problems cluster at one station or teacher, or run through the whole training.
const TIMELINE_FEEDBACK_LANE = { key: 'feedback', label: '回饋問題' };
function findingTimelineHtml(result) {
    const esc = escapeAssessmentText;
    const categories = typeof FINDING_CATEGORIES !== 'undefined' ? FINDING_CATEGORIES : [];
    const laneOf = issue => categories.find(category => category.issues.includes(issue))?.key;
    const short = { comment: '評語與等級不符', gap: '評量間矛盾', uniform: '全項同分', jump: '等級跳動' };
    const lanes = [...categories.map(({ key, label }) => ({ key, label: short[key] || label, title: label })), TIMELINE_FEEDBACK_LANE];
    const points = [
        ...[...result.scoring, ...result.comment].map(item => ({ ...item, lane: laneOf(item.issue) })).filter(item => item.lane),
        ...result.feedback.filter(item => item.issue !== '只有優點、無改善建議').map(item => ({ ...item, lane: 'feedback' }))
    ];
    const stations = result.opportunity;
    if (!points.length || !stations.length) return '';
    const dates = [...stations.flatMap(row => [row.from, row.to]), ...points.map(item => item.date), result.latestDate].filter(Boolean).sort();
    const start = Date.parse(`${dates[0]}T00:00:00Z`);
    const end = Date.parse(`${dates[dates.length - 1]}T00:00:00Z`);
    const span = Math.max(1, end - start);
    const at = date => ((Date.parse(`${date}T00:00:00Z`) - start) / span * 100).toFixed(2);
    // Stations that overlap in time (一般攝影 often runs alongside the others) go on a second line.
    const levelEnds = [];
    const placed = stations.map(row => {
        const left = Number(at(row.from));
        const right = Math.max(left + 0.8, Number(at(row.to)));
        let level = levelEnds.findIndex(endAt => endAt <= left);
        if (level === -1) { level = levelEnds.length; levelEnds.push(right); } else levelEnds[level] = right;
        return { row, left, width: right - left, level };
    });
    const bandLevels = Math.max(1, levelEnds.length);
    const bands = placed.map(({ row, left, width, level }) => `<span class="timeline-band" style="left:${left}%;width:${width}%;top:${(level / bandLevels * 100).toFixed(2)}%;height:${(100 / bandLevels).toFixed(2)}%" title="${esc(row.station)}：${esc(row.from)} 至 ${esc(row.to)}">${esc(row.station)}</span>`).join('');
    const years = [];
    for (let year = Number(dates[0].slice(0, 4)) + 1; year <= Number(dates[dates.length - 1].slice(0, 4)); year += 1) years.push(year);
    const ticks = years.map(year => `<span class="timeline-tick" style="left:${at(`${year}-01-01`)}%">${year}</span>`).join('');
    // Points closer than TIMELINE_CLUSTER (share of the axis) merge into one marker with a count;
    // clicking a marker lists its findings under the timeline, so near dates are never ambiguous.
    const timelineId = timelineClusters.timelines = (timelineClusters.timelines || 0) + 1;
    const rows = lanes.map((lane, index) => {
        const list = points.filter(item => item.lane === lane.key).sort((a, b) => a.date.localeCompare(b.date));
        const clusters = [];
        list.forEach(item => {
            const position = Number(at(item.date));
            const last = clusters[clusters.length - 1];
            if (last && position - last.start <= TIMELINE_CLUSTER) last.items.push(item);
            else clusters.push({ start: position, items: [item] });
        });
        const dots = clusters.map(cluster => {
            const id = timelineClusters.push({ timelineId, lane: lane.title || lane.label, items: cluster.items }) - 1;
            const first = cluster.items[0].date;
            const lastDate = cluster.items[cluster.items.length - 1].date;
            const left = (Number(at(first)) + Number(at(lastDate))) / 2;
            const many = cluster.items.length > 1;
            const title = many ? `${cluster.items.length} 筆（${first}${first === lastDate ? '' : ` 至 ${lastDate}`}），點一下看內容` : `${first} ${cluster.items[0].station}・${cluster.items[0].teacher}：${cluster.items[0].issue}（點一下看內容）`;
            return `<button type="button" class="timeline-dot${many ? ' timeline-cluster' : ''}" style="left:${left.toFixed(2)}%;background:${SERIES_COLORS[index]}" title="${esc(title)}" onclick="showTimelineCluster(${id})">${many ? cluster.items.length : ''}</button>`;
        }).join('');
        return `<div class="timeline-row"><span class="timeline-label" title="${esc(lane.title || lane.label)}">${esc(lane.label)} <b>${list.length}</b></span><span class="timeline-lane">${dots}</span></div>`;
    }).join('');
    return `<h4 class="consistency-heading">問題時間軸</h4>
        <div class="finding-timeline">
            <div class="timeline-row timeline-stations"><span class="timeline-label">站別</span><span class="timeline-lane" style="height:${(1.6 * bandLevels).toFixed(1)}rem">${bands}</span></div>
            ${rows}
            <div class="timeline-row timeline-axis"><span class="timeline-label"></span><span class="timeline-lane"><span class="timeline-tick timeline-edge" style="left:0">${esc(dates[0])}</span>${ticks}<span class="timeline-tick timeline-edge timeline-end" style="left:100%">${esc(dates[dates.length - 1])}</span></span></div>
        </div>
        <div class="timeline-detail" id="timeline-detail-${timelineId}" hidden></div>
        <p class="growth-note">每個點是一筆提醒，日期相近的會合併成一個並標出筆數；點一下會在時間軸下方列出內容。回饋問題不含「只有優點、無改善建議」。完整清單在下方各節。</p>`;
}

const TIMELINE_CLUSTER = 1.5;
const timelineClusters = [];
function showTimelineCluster(id) {
    const cluster = timelineClusters[id];
    const panel = cluster && document.getElementById(`timeline-detail-${cluster.timelineId}`);
    if (!panel) return;
    const esc = escapeAssessmentText;
    panel.hidden = false;
    panel.innerHTML = `<div class="timeline-detail-head"><strong>${esc(cluster.lane)}・${cluster.items.length} 筆</strong><button type="button" onclick="this.closest('.timeline-detail').hidden = true">關閉</button></div>
        <div class="report-table-wrap"><table class="report-table consistency-table"><thead><tr><th>日期</th><th>站別</th><th>表單</th><th>教師</th><th>問題</th><th>內容</th></tr></thead>
        <tbody>${cluster.items.map(item => `<tr><td>${esc(item.date)}</td><td>${esc(item.station)}</td><td>${esc(item.type)}</td><td>${esc(item.teacher)}</td><td><span class="consistency-issue consistency-${esc(item.severity)}">${esc(item.issue)}</span></td><td>${esc(item.detail)}</td></tr>`).join('')}</tbody></table></div>`;
}

// Milestone forms with all 12 items at one level, as a share of each teacher's Milestone forms.
function uniformRateBarsHtml(teachers) {
    const esc = escapeAssessmentText;
    const rows = teachers.filter(row => row.milestoneForms);
    if (!rows.length) return '';
    return `<div class="teacher-review-chart uniform-bars">${rows.map(row => {
        const percent = Math.round(row.uniformRate * 100);
        const flagged = row.milestoneForms >= 4 && row.uniformRate >= 0.5;
        return `<div class="teacher-bar-row"><span class="teacher-bar-name">${esc(row.teacher)}</span><span class="teacher-bar-track">
            <span class="teacher-bar-segment" style="width:${(percent * 0.7).toFixed(1)}%;background:${flagged ? '#b91c1c' : '#94a3b8'}" title="${esc(row.teacher)}：${row.uniform}/${row.milestoneForms} 張全項同分"></span>
            <span class="teacher-bar-value">${percent}%（${row.uniform}/${row.milestoneForms} 張）${flagged ? '・列入校準建議' : ''}</span></span></div>`;
    }).join('')}</div>`;
}

// records: every imported record of this trainee (renderQaView passes them unfiltered), so a type
// filter or a deselected card never shows up as a missing form.
function createConsistencyPage(studentName, records, gridId = 'qaGrid') {
    if (typeof computeConsistency !== 'function') return;
    const result = computeConsistency(records)[0];
    if (!result) return;
    const esc = escapeAssessmentText;
    const opportunity = result.opportunity.filter(row => row.status !== '無基準');
    const unlisted = result.opportunity.filter(row => row.status === '無基準');
    const gaps = opportunity.filter(row => row.status === '缺漏');
    const running = opportunity.filter(row => row.status === '進行中');
    const feedbackIssues = result.feedback.filter(item => item.severity === 'gap');
    const feedbackQuality = result.feedback.filter(item => item.severity !== 'gap' && item.issue !== '只有優點、無改善建議');
    const statusClass = { '符合': 'growth-status-success', '進行中': 'growth-status-progress', '缺漏': 'growth-status-plateau' };
    // Each cell is a small progress bar of done against expected, so short stations stand out.
    const countCell = (row, type) => {
        const need = row.expected?.[type];
        const have = row.counts[type];
        if (need === undefined) return `<td>${have || '—'}</td>`;
        const ratio = need ? Math.min(100, Math.round(have / need * 100)) : 100;
        return `<td class="count-cell${have < need ? ' consistency-short' : ''}"><span class="count-bar"><i style="width:${ratio}%"></i></span>${have}/${need}</td>`;
    };
    const summary = [
        ['教學機會缺漏', `${gaps.length} 站${running.length ? `（另 ${running.length} 站進行中）` : ''}`, gaps.length],
        ['回饋缺漏', `${feedbackIssues.length} 張`, feedbackIssues.length],
        ['回饋重複或空泛', `${feedbackQuality.length} 項`, feedbackQuality.length],
        ['評分內部矛盾', `${result.scoring.length} 項`, result.scoring.length],
        ['分數與評語矛盾', `${result.comment.length} 項`, result.comment.length]
    ].map(([label, value, n]) => `<div class="consistency-chip${n ? ' has-issue' : ''}"><span>${label}</span><strong>${value}</strong></div>`).join('');

    createReportPage('report-consistency', `<div class="record-summary-inner"><details class="qa-page-fold"${QA_FOLD_OPEN ? ' open' : ''}>
        <summary><h3 class="adaptive-title">【${esc(studentName)}】一致性檢查</h3><span class="qa-fold-hint">點一下展開／收合</span>
        <div class="consistency-summary">${summary}</div></summary>
        <p class="report-page-lead">依這位學員全部匯入的紀錄自動篩出需要再確認的項目（不受類型篩選與報告選取影響），只檢查放射診斷五站（一般攝影、CT、MRI、Angio、Mammo），放射治療與核醫不納入；這些是提醒，不代表判定。</p>

        ${findingTimelineHtml(result)}

        <h4 class="consistency-heading">一、教學機會</h4>
        <div class="report-table-wrap"><table class="report-table consistency-table">
            <thead><tr><th>站別</th><th>期間</th>${CONSISTENCY_COUNT_TYPES.map(type => `<th>${type}</th>`).join('')}<th>狀態</th></tr></thead>
            <tbody>${opportunity.map(row => `<tr><th scope="row">${esc(row.station)}</th><td>${esc(row.from)}<br>至 ${esc(row.to)}</td>${CONSISTENCY_COUNT_TYPES.map(type => countCell(row, type)).join('')}<td><span class="growth-status ${statusClass[row.status]}">${esc(row.status)}</span></td></tr>`).join('')}</tbody>
        </table></div>
        <p class="growth-note">格內為「實際/預期」張數，進度條是完成比例，未達預期的格子標紅；預期為各站完成輪訓的最少張數（依現有學員紀錄推得，可在 analysis.js 的 EXPECTED_COUNTS 修改）。最後一張表單距資料最新日期 30 天內的站視為進行中。${unlisted.length ? `未設基準的站：${unlisted.map(row => esc(row.station)).join('、')}。` : ''}名冊以外、完全沒有紀錄的站無法偵測。</p>
        <h4 class="consistency-heading">回饋內容</h4>
        ${consistencyFeedbackHtml(result.feedback)}
        <p class="growth-note">逐欄檢查（表現良好、建議加強、OPA1–3 回饋），只用固定規則比對文字，不經過 AI：只寫「無」或「注意病人安全」「儀器操作熟練」等通用句為空泛欄位；只寫評量項目名稱（如「影像處理與品質保證」）；以「檢查項目：」「檢查目的：」開頭的貼上檢查單；同一欄同一點寫兩次；同一張表兩欄相同；與這位學員較早的回饋完全相同，或 15 字以上且相似度達 85%。回饋是否切題無法用規則判斷，請以這些提醒為線索再看原文。</p>

        <h4 class="consistency-heading">二、評分內部矛盾</h4>
        ${consistencyScoringHtml(result.scoring)}
        <p class="growth-note">DOPS 與 EPA 測的是不同的東西（單一操作的分數 vs. 整項任務可放手到什麼程度），不會一一對應；DOPS 觀察的是檢查操作本身，因此只與 EPA 的 OPA2（執行檢查）對照，只列出明顯落差：OPA2 升 3 級以上但 DOPS 前後 3 張平均變化不到 3 分，或 DOPS 最後 3 張平均 85 分以上但最近一次 OPA2 仍未達 3a（公版 PGY 最低要求）。已結束的站（最後一張表單距學員最新紀錄超過 30 天，且有 3 張以上 DOPS、2 張以上 Mini-CEX），DOPS 與 Mini-CEX 最後 3 張平均都在 85 分以上，最後一次 OPA2 卻停在 3a–3c，列為「高分但未放手」：3a、3b 為明顯未放手，3c 為接近獨立。OPA1–3 是不同階段，同一張表各階段等級不同、或三項同分都屬正常，不列為矛盾；換教師跳升以同一個 OPA 前後比較；Milestone 與 EPA 落差只在 EPA 各階段都指向相反方向時列出。UGY（實習生）的 EPA 最低要求是 1（僅隨側觀察），所以「DOPS 高分但 OPA2 未達 3a」「高分但未放手」「Milestone 已達目標、EPA 仍需直接監督」不套用在 UGY。</p>

        <h4 class="consistency-heading">三、分數與評語矛盾</h4>
        ${consistencyFindingTable(result.comment, '未發現分數或等級與評語相互矛盾的情形。')}
        <p class="growth-note">EPA：OPA 評語只用了其他等級的公版用語（2a 共同完成、2b 適時協助、3a 逐項確認、3b 重點確認、3c 無須確認、4 獨立執行、5 執行教學），比所給等級低，或高 2 級以上；評語同時有所給等級和其他等級的用語，是在逐項描述，不列出；寫未來期許的句子（「以期」「未來」「潛力」等）不算。3c 以上卻寫「需協助」「無法獨立」「不熟練」等，或寫「有時會漏」「偶爾忘記」「忙起來會漏」（「不會漏」不算）；2b 以下卻沒有任何改善建議。DOPS、Mini-CEX：有分數，但評語寫「還未操作」「未實際操作」等。</p>

        <h4 class="consistency-heading">四、各站成長數據</h4>
        ${growthDetailsHtml(typeof computeStationGrowth === 'function' ? computeStationGrowth(records).filter(row => typeof isDiagnosticStation !== 'function' || isDiagnosticStation(row.station)) : [])}
    </details></div>`, gridId);
}

function createTeacherComparisonPage(records, gridId = 'qaGrid') {
    if (typeof compareTeachers !== 'function') return;
    const result = compareTeachers(records);
    if (!result) return;
    const esc = escapeAssessmentText;
    const levelRange = (first, last) => first === null ? '—' : `L${formatNumber(first)} → L${formatNumber(last)}`;
    const epaRange = (first, last) => first ? `${first.join('/')} → ${last.join('/')}` : '—';
    const comparisonClass = text => text.startsWith('同一教師') ? 'growth-status-success' : text.startsWith('不同教師') ? 'growth-status-plateau' : 'growth-status-insufficient';
    createReportPage('report-teacher-comparison', `<div class="record-summary-inner"><details class="qa-page-fold"${QA_FOLD_OPEN ? ' open' : ''}>
        <summary><h3 class="adaptive-title">跨學員教師評分比較（${result.students.length} 位學員）</h3><span class="qa-fold-hint">點一下展開／收合</span>
        <p class="report-page-lead">不同教師評的是不同學員，平均高低不代表誰比較嚴；本頁只列出需要以共同影片校準的地方。</p></summary>

        <h4 class="consistency-heading">建議優先校準的教師</h4>
        ${result.calibration.length ? `<ul class="consistency-list">${result.calibration.map(item => `<li><strong>${esc(item.teacher)}</strong>：${item.reasons.map(esc).join('；')}</li>`).join('')}</ul>` : '<p class="consistency-empty">沒有需要優先校準的教師。</p>'}

        <h4 class="consistency-heading">各站比較</h4>
        <div class="report-table-wrap"><table class="report-table consistency-table">
            <thead><tr><th>站別</th><th>比較方式</th><th>學員</th><th>評分教師</th><th>EPA OPA1–3 起→終</th><th>Milestone 平均 起→終</th></tr></thead>
            <tbody>${result.stations.map(station => station.rows.map((row, index) => `<tr>
                ${index === 0 ? `<th scope="row" rowspan="${station.rows.length}">${esc(station.station)}</th><td rowspan="${station.rows.length}"><span class="growth-status ${comparisonClass(station.comparison)}">${esc(station.comparison)}</span></td>` : ''}
                <td>${esc(row.student)}</td><td>${row.teachers.map(esc).join('<br>')}${row.jumpAtChange ? ' <span class="growth-tag">換教師時跳升</span>' : ''}</td>
                <td>${esc(epaRange(row.epaFirst, row.epaLast))}</td><td>${esc(levelRange(row.milestoneFirst, row.milestoneLast))}</td></tr>`).join('')).join('')}</tbody>
        </table></div>

        <h4 class="consistency-heading">各教師的全項同分比例</h4>
        ${uniformRateBarsHtml(result.teachers)}
        <details class="consistency-fold"><summary>各教師評過的學員與站別</summary>
        <div class="report-table-wrap"><table class="report-table consistency-table">
            <thead><tr><th>教師</th><th>Milestone＋EPA 張數</th><th>Milestone 全項同分</th><th>比例</th><th>評過的學員</th><th>站別</th></tr></thead>
            <tbody>${result.teachers.map(row => `<tr><th scope="row">${esc(row.teacher)}</th><td>${row.forms}</td><td>${row.uniform}/${row.milestoneForms}</td><td class="${row.milestoneForms >= 4 && row.uniformRate >= 0.5 ? 'consistency-short' : ''}">${Math.round(row.uniformRate * 100)}%</td><td>${row.students.map(esc).join('、')}</td><td>${row.stations.map(esc).join('、')}</td></tr>`).join('')}</tbody>
        </table></div></details>
        <p class="growth-note">全項同分：Milestone 12 項給同一個等級（EPA 的 OPA1–3 是不同階段，三項同分屬正常，不計入）。比例偏高不代表評錯，但表示這些表單無法看出各能力之間的差異。Milestone 4 張以上且比例達 50% 者列入校準建議。</p>
    </details></div>`, gridId);
}

// One bar per teacher, stacked by kind of finding; a bar links to that teacher's section below.
// Built from HTML rather than SVG so the bars follow the window width while the text keeps the page's
// own size (an SVG viewBox scales its text with the window).
function teacherReviewChartHtml(review) {
    const esc = escapeAssessmentText;
    const rows = review.teachers.filter(row => row.total);
    if (!rows.length) return '';
    const max = Math.max(...rows.map(row => row.total));
    const BAR_SHARE = 70; // the longest bar takes this % of the track; the rest holds its label
    const bars = rows.map(row => {
        const index = review.teachers.indexOf(row);
        const segments = review.categories.map((category, k) => {
            const value = row.categories[category.key];
            return value ? `<span class="teacher-bar-segment" style="width:${(value / max * BAR_SHARE).toFixed(2)}%;background:${SERIES_COLORS[k]}" title="${esc(row.teacher)}：${esc(category.label)} ${value} 件"></span>` : '';
        }).join('');
        const rate = row.rate === null ? '' : `・每百張 ${formatNumber(row.rate)}（${row.forms} 張）`;
        return `<a class="teacher-bar-row" href="#teacher-review-${index}" onclick="return openTeacherReview(${index})"><span class="teacher-bar-name">${esc(row.teacher)}</span>
            <span class="teacher-bar-track">${segments}<span class="teacher-bar-value">${row.total} 件${rate}</span></span></a>`;
    }).join('');
    return `<div class="teacher-review-legend">${review.categories.map((category, k) => `<span><i style="background:${SERIES_COLORS[k]}"></i>${esc(category.label)} ${category.count}</span>`).join('')}</div>
        <div class="teacher-review-chart" role="img" aria-label="各教師逐筆列出的項目件數，依類別堆疊">${bars}</div>`;
}

const qaStudentLink = name => `<a href="#" class="qa-student-link" data-student="${escapeAssessmentText(name)}" onclick="return openQaStudent(this.dataset.student)" title="跳到這位學員的一致性檢查">${escapeAssessmentText(name)}</a>`;

// Trainee × station: OPA2 of the last EPA at each station, against the 3a minimum and the 4 target.
function releaseMatrixHtml(matrix) {
    const esc = escapeAssessmentText;
    if (!matrix.stations.length) return '';
    const band = level => level === null ? 'none' : level < 4 ? 'below' : level < 7 ? 'between' : 'reached';
    // UGY only need 1 (僅隨側觀察), so their cells are not coloured against 3a and 4.
    const cell = (item, ugy) => {
        if (!item) return '<td class="matrix-cell matrix-empty"></td>';
        const classes = ['matrix-cell', ugy && item.level !== null ? 'release-ugy' : `release-${band(item.level)}`, item.inProgress ? 'matrix-running' : ''].filter(Boolean).join(' ');
        if (item.level === null) return `<td class="${classes}" title="有輪訓紀錄，沒有評 OPA2 的 EPA">—</td>`;
        const tag = item.release ? `<span class="release-flag release-flag-${item.release}">${item.release === 'clear' ? '明顯未放手' : '接近獨立'}</span>` : '';
        const title = `最後一次 EPA：${item.date}，${item.teacher}；共 ${item.forms} 張${ugy ? '；UGY 最低要求 1，不判斷放手' : ''}${item.inProgress ? '；本站進行中' : ''}${item.release ? '；DOPS、Mini-CEX 高分但未放手' : ''}`;
        return `<td class="${classes}" title="${esc(title)}"><strong>${esc(item.label)}</strong>${item.inProgress ? '<small>進行中</small>' : ''}${tag}</td>`;
    };
    return `<div class="matrix-legend"><span><i class="release-below"></i>未達 3a</span><span><i class="release-between"></i>3a–3c</span><span><i class="release-reached"></i>達 4</span>${matrix.rows.some(row => row.program === 'UGY') ? '<span><i class="release-ugy"></i>UGY（最低要求 1，不判斷放手）</span>' : ''}<span><i class="matrix-running-key"></i>進行中</span><span><span class="release-flag release-flag-clear">明顯未放手</span><span class="release-flag release-flag-near">接近獨立</span> DOPS、Mini-CEX 高分但未放手</span></div>
        <div class="report-table-wrap"><table class="matrix-table">
        <thead><tr><th>學員</th>${matrix.stations.map(name => `<th>${esc(name)}</th>`).join('')}</tr></thead>
        <tbody>${matrix.rows.map(row => `<tr><th scope="row">${qaStudentLink(row.student)}</th>${matrix.stations.map(name => cell(row.cells[name], row.program === 'UGY')).join('')}</tr>`).join('')}</tbody></table></div>`;
}

// Trainee × station: forms done against the minimum for a completed rotation.
function opportunityMatrixHtml(matrix) {
    const esc = escapeAssessmentText;
    if (!matrix.stations.length) return '';
    const statusClass = { '符合': 'opportunity-ok', '進行中': 'opportunity-running', '缺漏': 'opportunity-gap', '無基準': 'opportunity-none' };
    const cell = item => {
        if (!item) return '<td class="matrix-cell matrix-empty"></td>';
        const total = Object.values(item.counts).reduce((sum, value) => sum + value, 0);
        const missing = item.missing.map(entry => `${entry.type} ${entry.have}/${entry.expected}`).join('、');
        const title = `${item.from} 至 ${item.to}；${item.status}${missing ? `；不足：${missing}` : ''}`;
        const body = item.ratio === null ? `<strong>${total} 張</strong><small>無基準</small>`
            : `<strong>${item.ratio}%</strong><span class="opportunity-bar"><i style="width:${item.ratio}%"></i></span>${missing ? `<small>${esc(missing)}</small>` : ''}`;
        return `<td class="matrix-cell ${statusClass[item.status] || ''}" title="${esc(title)}">${body}</td>`;
    };
    return `<div class="matrix-legend"><span><i class="opportunity-ok"></i>符合</span><span><i class="opportunity-running"></i>進行中</span><span><i class="opportunity-gap"></i>缺漏</span><span><i class="opportunity-none"></i>無基準</span></div>
        <div class="report-table-wrap"><table class="matrix-table">
        <thead><tr><th>學員</th>${matrix.stations.map(name => `<th>${esc(name)}</th>`).join('')}</tr></thead>
        <tbody>${matrix.rows.map(row => `<tr><th scope="row">${qaStudentLink(row.student)}</th>${matrix.stations.map(name => cell(row.cells[name])).join('')}</tr>`).join('')}</tbody></table></div>`;
}

// Teacher × kind of finding, per 100 forms. Each column is shaded against its own highest value,
// since the kinds differ a lot in how often they occur.
const HEATMAP_MIN_FORMS = 30;
function teacherHeatmapHtml(review) {
    const esc = escapeAssessmentText;
    const rows = review.heatmap;
    if (!rows.length) return '';
    const columns = review.heatmapColumns;
    const max = Object.fromEntries(columns.map(column => [column.key, Math.max(0, ...rows.filter(row => row.forms >= HEATMAP_MIN_FORMS).map(row => row.values[column.key] || 0))]));
    const scoreCount = columns.filter(column => !column.feedback).length;
    const cell = (row, column) => {
        const value = row.values[column.key];
        if (!value) return '<td class="heat-cell heat-zero">·</td>';
        const strength = max[column.key] ? Math.min(1, value / max[column.key]) : 0;
        const color = column.feedback ? '180, 83, 9' : '185, 28, 28';
        return `<td class="heat-cell" style="background:rgba(${color},${(0.08 + strength * 0.62).toFixed(2)});color:${strength > 0.6 ? '#fff' : '#0f172a'}" title="${esc(row.teacher)}：${esc(column.label)} ${row.counts[column.key]} 件／${row.forms} 張">${formatNumber(value)}</td>`;
    };
    return `<div class="report-table-wrap"><table class="matrix-table heat-table">
        <thead><tr><th rowspan="2">教師</th><th rowspan="2">表單</th><th colspan="${scoreCount}">評分一致性</th><th colspan="${columns.length - scoreCount}">回饋品質</th></tr>
        <tr>${columns.map(column => `<th>${esc(column.label)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(row => `<tr class="${row.forms < HEATMAP_MIN_FORMS ? 'heat-few' : ''}"><th scope="row">${esc(row.teacher)}</th><td>${row.forms}${row.forms < HEATMAP_MIN_FORMS ? '<small>張數少</small>' : ''}</td>${columns.map(column => cell(row, column)).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function teacherHabitsHtml(row) {
    const esc = escapeAssessmentText;
    const h = row.habits;
    const fold = (label, count, note, head, body) => `<details class="consistency-fold"><summary><span class="consistency-issue consistency-review">${label}</span> ${count}${note ? `：${note}` : ''}</summary>
        <div class="report-table-wrap"><table class="report-table consistency-table"><thead><tr>${head.map(cell => `<th>${cell}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div></details>`;
    const cut = (value, length = 80) => esc(value.replace(/\s+/g, ' ').slice(0, length)) + (value.length > length ? '…' : '');
    const items = [];
    if (h.sameText.length) items.push(fold('同一段評語給不同學員不同等級或分數', `${h.sameText.length} 段`, '',
        ['出現在', '內容'], h.sameText.map(item => `<tr><td>${item.uses.map(use => `${esc(use.student)} ${esc(use.date)} ${esc(use.station)} ${esc(use.rating)}`).join('<br>')}</td><td>${cut(item.text)}</td></tr>`).join('')));
    const sameDay = h.sameDay.filter(pair => pair.sameScore || pair.sameText);
    if (sameDay.length) {
        const sameText = h.sameDay.filter(pair => pair.sameText).length;
        const sameScore = h.sameDay.filter(pair => pair.sameScore).length;
        items.push(fold('同日 DOPS 與 Mini-CEX', `${h.sameDay.length} 對`, `${sameText} 對表現良好文字相同、${sameScore} 對同分`,
            ['學員', '日期', '站別', 'DOPS／Mini-CEX', '相同之處', '表現良好'], sameDay.map(pair => `<tr><td>${esc(pair.student)}</td><td>${esc(pair.date)}</td><td>${esc(pair.station)}</td><td>${pair.dops}／${pair.miniCex}</td><td>${[pair.sameText ? '文字相同' : '', pair.sameScore ? '同分' : ''].filter(Boolean).join('、')}</td><td>${cut(pair.text, 50)}</td></tr>`).join('')));
    }
    if (h.milestoneEpa.length) items.push(fold('一週內 Milestone 偏低、EPA 偏高', `${h.milestoneEpa.length} 次`, '',
        ['學員', '站別', 'Milestone', 'EPA OPA1–3'], h.milestoneEpa.map(item => `<tr><td>${esc(item.student)}</td><td>${esc(item.station)}</td><td>${esc(item.milestoneDate)} L${formatNumber(item.milestone)}</td><td>${esc(item.epaDate)} ${esc(item.epa)}</td></tr>`).join('')));
    if (h.lowPraise.length) items.push(fold('低分卻寫高度肯定', `${h.lowPraise.length} 張`, '',
        ['學員', '日期', '站別', '表單', '分數', '表現良好'], h.lowPraise.map(item => `<tr><td>${esc(item.student)}</td><td>${esc(item.date)}</td><td>${esc(item.station)}</td><td>${esc(item.type)}</td><td>${item.score}</td><td>${cut(item.text, 60)}</td></tr>`).join('')));
    if (h.copies.length) items.push(fold('跨學員一字不差的回饋', `${h.copies.length} 段`, '',
        ['出現在', '內容'], h.copies.map(item => `<tr><td>${item.uses.map(use => `${esc(use.student)} ${esc(use.date)} ${esc(use.type)} ${esc(use.field)}`).join('<br>')}</td><td>${cut(item.text)}</td></tr>`).join('')));
    return items.length ? items.join('') : '<p class="consistency-empty">沒有發現填寫習慣上的問題。</p>';
}

function teacherFindingTable(findings) {
    const esc = escapeAssessmentText;
    if (!findings.length) return '<p class="consistency-empty">沒有逐筆列出的項目。</p>';
    return `<div class="report-table-wrap"><table class="report-table consistency-table">
        <thead><tr><th>學員</th><th>日期</th><th>站別</th><th>表單</th><th>問題</th><th>內容</th></tr></thead>
        <tbody>${findings.map(item => `<tr data-category="${esc(item.category)}"><td>${esc(item.student)}</td><td>${esc(item.date)}</td><td>${esc(item.station)}</td><td>${esc(item.type)}</td><td><span class="consistency-issue consistency-${esc(item.severity)}">${esc(item.issue)}</span></td><td>${esc(item.detail)}</td></tr>`).join('')}</tbody></table></div>`;
}

function createTeacherReviewPage(records, gridId = 'qaGrid') {
    if (typeof computeTeacherReview !== 'function') return;
    const review = computeTeacherReview(records);
    if (!review.teachers.length) return;
    const esc = escapeAssessmentText;
    const summary = [
        ...review.categories.map(category => [category.label, `${category.count} 件`, category.count]),
        ['高分但未放手', `明顯 ${review.release.clear} 站、接近獨立 ${review.release.near} 站`, review.release.clear + review.release.near],
        ['進行中、未判斷', `${review.inProgress.length} 站`, 0]
    ].map(([label, value, n]) => `<div class="consistency-chip${n ? ' has-issue' : ''}"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('');
    const filter = `<label class="teacher-review-filter">只看：<select onchange="this.closest('.teacher-review').dataset.show = this.value">
        <option value="all">全部類別</option>${review.categories.map(category => `<option value="${esc(category.key)}">${esc(category.label)}</option>`).join('')}</select></label>`;
    const sections = review.teachers.map((row, index) => {
        const habitTotal = row.habitCount;
        return `<details class="consistency-fold teacher-review-block" id="teacher-review-${index}">
            <summary><strong>${esc(row.teacher)}</strong>　逐筆 ${row.total} 件${row.rate !== null ? `（每百張 ${formatNumber(row.rate)}）` : ''}・填寫習慣 ${habitTotal} 項・${row.forms} 張表單、${row.students.length} 位學員
                ${review.categories.filter(category => row.categories[category.key]).map(category => `<span class="teacher-review-tag" style="border-color:${SERIES_COLORS[review.categories.indexOf(category)]}">${esc(category.label)} ${row.categories[category.key]}</span>`).join('')}</summary>
            <h5 class="teacher-review-subhead">填寫習慣</h5>
            ${teacherHabitsHtml(row)}
            <h5 class="teacher-review-subhead">逐筆列出</h5>
            ${teacherFindingTable(row.findings)}
        </details>`;
    }).join('');
    const inProgress = review.inProgress.length ? `進行中、尚未判斷是否放手的站：${review.inProgress.map(item => `${esc(item.student)} ${esc(item.station)}`).join('、')}。` : '';

    createReportPage('report-teacher-review', `<div class="record-summary-inner teacher-review" data-show="all">
        <h3 class="adaptive-title">依教師檢視（${review.students.length} 位學員）</h3>
        <p class="report-page-lead">只檢查放射診斷五站。這些是需要再看原文的提醒，不代表判定；每位教師評的學員與站別不同，件數多寡也受表單張數影響，請同時看每百張的比例。</p>
        <div class="consistency-summary">${summary}</div>
        <h4 class="consistency-heading">放手程度：各站最後一次 EPA 的 OPA2</h4>
        ${releaseMatrixHtml(review.releaseMatrix)}
        <p class="growth-note">目標是 4（完訓時可獨立執行），3a 是公版 PGY 最低要求；UGY 的最低要求是 1（僅隨側觀察），以灰色顯示、不判斷放手。「—」是有輪訓紀錄但沒有評 OPA2 的 EPA；空白是沒有輪到這站。滑鼠移到格子上可看最後一次評量的日期與教師。</p>
        <h4 class="consistency-heading">教學機會：各站表單完成度</h4>
        ${opportunityMatrixHtml(review.opportunityMatrix)}
        <p class="growth-note">百分比是各類表單達到預期張數的比例（超過預期的不多算）；格內列出不足的表單。最後一張表單距學員最新紀錄 30 天內為進行中。</p>
        <h4 class="consistency-heading">各教師逐筆列出的件數</h4>
        ${teacherReviewChartHtml(review)}
        <h4 class="consistency-heading">各教師每百張表單的問題件數</h4>
        ${teacherHeatmapHtml(review)}
        <p class="growth-note">每一欄依該欄最高值上色，顏色越深表示這類問題在這位教師的表單裡越常見；回饋品質用橘色、評分一致性用紅色。表單少於 ${HEATMAP_MIN_FORMS} 張的教師比例不穩定，不參與上色基準。</p>
        <p class="growth-note">點長條可展開並跳到該教師的明細；明細預設收合，點教師名稱展開。「換教師或換站時等級跳動」記在跳動後的教師。填寫習慣不計入長條：同一段評語給不同學員不同等級（EPA OPA 評語 15 字以上，或 DOPS、Mini-CEX、CbD 兩欄合計 20 字以上、分數差 5 分以上）；同日同一位學員的 DOPS 與 Mini-CEX 表現良好文字相同（同分只列出，不計入，因為同日表現本來就可能相近）；同一週內 Milestone 平均 L2 以下、EPA 各階段卻都在 3b 以上；74 分以下卻寫「熟練」「獨立」「優異」等（學前評量不算）；15 字以上的回饋一字不差地出現在不同學員。${inProgress}</p>
        <h4 class="consistency-heading">各教師明細 ${filter}</h4>
        ${sections}
    </div>`, gridId);
}

function buildFeedbackRows(records) {
    const rows = [];
    FEEDBACK_TYPES.forEach(type => {
        const groups = groupBy(records.filter(record => record.type === type), reportItemName);
        Object.entries(groups).forEach(([item, list]) => {
            list.forEach((prev, index) => {
                const next = list[index + 1];
                if (next && String(prev.feedbackNeeds ?? '').trim()) rows.push({ type, item, index: index + 1, prev, next });
            });
        });
    });
    return rows;
}

function createFeedbackTrackingPage(studentName, records) {
    const rows = buildFeedbackRows(records);
    if (!rows.length) return;
    const esc = escapeAssessmentText;
    const head = (index, record) => {
        const score = scoreOrNull(record.scoreRaw);
        return `<div class="report-cell-head">第 ${index} 次（${esc(shortDate(record.date))}）${score !== null ? ` · ${esc(formatScore(score))}`
            : expectsScore(record) ? ` ${pendingBadge()}` : ''}</div>`;
    };
    const labelled = (label, tone, text) => `<div class="report-feedback-line"><span class="report-label ${tone}">${label}</span>${esc(text)}</div>`;
    createReportPage('report-feedback', `<div class="record-summary-inner">
        <h3 class="adaptive-title">【${esc(studentName)}】回饋與改善追蹤</h3>
        <p class="report-page-lead">左欄為教師在第 N 次提出的「建議加強」，右欄為同一項目下一次評量的結果。</p>
        <div class="report-table-wrap"><table class="report-table report-feedback-table">
            <thead><tr><th>評量／項目</th><th>第 N 次：建議加強</th><th>第 N+1 次：結果</th></tr></thead>
            <tbody>${rows.map(({ type, item, index, prev, next }) => `<tr>
                <td><strong>${esc(type)}</strong><br>${esc(item)}</td>
                <td>${head(index, prev)}${labelled('建議加強', 'needs', prev.feedbackNeeds)}</td>
                <td>${head(index + 1, next)}${next.feedbackGood ? labelled('表現良好', 'good', next.feedbackGood) : ''}${next.feedbackNeeds ? labelled('仍需加強', 'needs', next.feedbackNeeds) : ''}${!next.feedbackGood && !next.feedbackNeeds ? '<div class="report-feedback-line">未提供回饋</div>' : ''}</td>
            </tr>`).join('')}</tbody>
        </table></div></div>`);
}

function getIncludedRecords(candidates = getFilteredData()) {
    return candidates.filter(record => selectedChartItems.has(record.id));
}

function populateChartItemSelector(candidates = getFilteredData()) {
    const selector = document.getElementById('chartItemSelector');
    initializeChartSelection();
    const previousScrollTop = selector.scrollTop;
    selector.innerHTML = sortDataList([...candidates]).map(record => `
        <label class="chart-item-checkbox">
            <input type="checkbox" data-record-id="${escapeAssessmentText(record.id)}" ${selectedChartItems.has(record.id) ? 'checked' : ''}>
            <span class="record-type" data-type="${escapeAssessmentText(record.type)}">${escapeAssessmentText(record.type)}</span>
            <span>${escapeAssessmentText(record.title || '未命名評量')}</span>
            <span class="text-slate-600">${escapeAssessmentText(record.instrumentType || '未分類')} · ${escapeAssessmentText(record.date)}</span>
        </label>
    `).join('');
    selector.scrollTop = previousScrollTop;
    selector.onchange = ({ target }) => {
        if (!target.dataset.recordId) return;
        const id = target.dataset.recordId;
        if (target.checked) selectedChartItems.add(id);
        else selectedChartItems.delete(id);
        generateExhibitionDashboard({ refreshSelector: false });
    };
}

function selectAllChartItems(include) {
    initializeChartSelection();
    for (const record of getFilteredData()) {
        if (include) selectedChartItems.add(record.id);
        else selectedChartItems.delete(record.id);
    }
    generateExhibitionDashboard();
}

// Draws the value above each bar or point. A dataset may supply `valueLabels`
// (a string or [score, date] lines per point); otherwise the value is formatted.
const valueLabels = {
    id: 'valueLabels',
    afterDatasetsDraw(chart, _args, options) {
        const format = VALUE_FORMATS[options.format] || formatNumber;
        const size = options.fontSize || CHART_FONT_SIZE.screen;
        const smallSize = Math.round(size * 0.85);
        const isBar = chart.config.type === 'bar';
        const horizontal = chart.options.indexAxis === 'y';
        const { ctx } = chart;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = '#0f172a';
        // For 'ends' line labels: one label per spot. A value already labelled nearby at the same attempt is
        // skipped (the legend lists every series' first and latest value), and first-attempt labels sit to
        // the right of the point so they do not cover the axis numbers.
        const placed = new Map();
        const endLabels = options.labelPoints === 'ends' && !isBar;
        chart.data.datasets.forEach((dataset, datasetIndex) => {
            if (!chart.isDatasetVisible(datasetIndex)) return;
            const valid = dataset.data.map((value, index) => (Number.isFinite(value) ? index : -1)).filter(index => index >= 0);
            const ends = new Set([valid[0], valid[valid.length - 1]]);
            chart.getDatasetMeta(datasetIndex).data.forEach((point, index) => {
                const value = dataset.data[index];
                if (!Number.isFinite(value)) return;
                if (options.labelPoints === 'none') return;
                if (options.labelPoints === 'last' && index !== valid[valid.length - 1]) return;
                if (options.labelPoints === 'ends' && !ends.has(index)) return;
                const custom = dataset.valueLabels?.[index];
                const lines = custom === undefined ? [format(value)] : [].concat(custom);
                if (!lines[0]) return;
                if (horizontal) {
                    ctx.textAlign = 'left';
                    ctx.textBaseline = 'middle';
                    ctx.font = `700 ${size}px ${CHART_FONT_FAMILY}`;
                    ctx.fillText(lines.join(' '), point.x + 6, point.y);
                    return;
                }
                if (endLabels) {
                    const taken = placed.get(index) || [];
                    if (taken.some(y => Math.abs(y - point.y) < size + 4)) return;
                    placed.set(index, [...taken, point.y]);
                    ctx.font = `700 ${size}px ${CHART_FONT_FAMILY}`;
                    if (index === valid[0] && index === 0) {
                        ctx.textAlign = 'left';
                        ctx.textBaseline = 'middle';
                        ctx.fillText(lines[0], point.x + 10, point.y);
                    } else {
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'bottom';
                        ctx.fillText(lines[0], point.x, point.y - 8);
                    }
                    return;
                }
                ctx.textAlign = 'center';
                ctx.textBaseline = 'bottom';
                let y = isBar ? Math.min(point.y, point.base) - 4 : point.y - 8;
                for (let line = lines.length - 1; line >= 0; line--) {
                    const lineSize = line === 0 ? size : smallSize;
                    ctx.font = `${line === 0 ? 700 : 500} ${lineSize}px ${CHART_FONT_FAMILY}`;
                    ctx.fillText(lines[line], point.x, y);
                    y -= lineSize + 2;
                }
            });
        });
        ctx.restore();
    }
};

function createChart(title, type, labels, datasets, scales = {}, options = {}) {
    const { singleScore = false, height = null, tableLegend = false } = options;
    const id = `chart_${Math.random().toString(36).slice(2, 11)}`;
    const card = document.createElement('div');
    card.className = singleScore ? 'chart-card single-score-chart' : 'chart-card slide-up';
    card.innerHTML = `<div class="chart-card-inner"><h3 class="adaptive-title text-slate-800 mb-6 text-center">${escapeAssessmentText(title)}</h3><div class="chart-body${tableLegend ? ' has-legend' : ''}"><div class="chart-canvas-wrap w-full"${height ? ` style="height:${Math.round(height)}px"` : ''}><canvas id="${id}"></canvas></div>${tableLegend ? legendTableHtml(datasets) : ''}</div></div>`;
    document.getElementById('chartGrid').appendChild(card);
    mountChart(id, type, labels, datasets, scales, options);
}

// Several small charts on one page (one per station), so a reader compares them side by side instead of
// paging through them. panels: [{ subtitle, type, labels, datasets, scales, options }].
function createChartPanels(title, panels, { columns = 2 } = {}) {
    if (!panels.length) return;
    const ids = panels.map(() => `chart_${Math.random().toString(36).slice(2, 11)}`);
    const card = document.createElement('div');
    card.className = 'chart-card slide-up chart-panels-card';
    card.innerHTML = `<div class="chart-card-inner"><h3 class="adaptive-title text-slate-800 mb-6 text-center">${escapeAssessmentText(title)}</h3>
        <div class="chart-panels" style="--panel-columns:${Math.min(columns, panels.length)}">${panels.map((panel, index) => `<div class="chart-panel"><h4>${escapeAssessmentText(panel.subtitle)}</h4><div class="chart-canvas-wrap w-full" style="height:${Math.round(panel.options?.height || 300)}px"><canvas id="${ids[index]}"></canvas></div></div>`).join('')}</div></div>`;
    document.getElementById('chartGrid').appendChild(card);
    panels.forEach((panel, index) => mountChart(ids[index], panel.type, panel.labels, panel.datasets, panel.scales, panel.options));
}

function mountChart(id, type, labels, datasets, scales = {}, { singleScore = false, valueFormat = 'number', labelPoints = 'all', horizontal = false, legendPosition = 'bottom', tableLegend = false } = {}) {
    const font = { size: CHART_FONT_SIZE.screen, weight: 'bold' };
    const axes = type === 'radar' ? scales : { x: {}, ...(horizontal ? { y: {} } : {}), ...scales };
    // Category labels stay level and every one is shown; long ones are already split onto two lines.
    if (type === 'bar' && !horizontal) axes.x = { ...axes.x, ticks: { autoSkip: false, maxRotation: 0, ...axes.x.ticks } };
    charts[id] = new Chart(document.getElementById(id).getContext('2d'), {
        type,
        data: { labels, datasets },
        plugins: type === 'radar' ? [] : [valueLabels],
        options: {
            responsive: true,
            maintainAspectRatio: false,
            indexAxis: horizontal ? 'y' : 'x',
            devicePixelRatio: 2,
            barPercentage: 0.5, // 讓長條圖變細
            categoryPercentage: 0.8,
            layout: { padding: horizontal ? { top: 8, right: 96 } : { top: type === 'radar' ? 4 : 40 } },
            ...(singleScore ? { animation: false } : {}),
            plugins: {
                legend: { display: !singleScore && !tableLegend, position: legendPosition, labels: { font, padding: 12, boxWidth: 14 } },
                tooltip: { titleFont: font, bodyFont: font },
                valueLabels: { format: valueFormat, fontSize: CHART_FONT_SIZE.screen, labelPoints }
            },
            scales: Object.fromEntries(Object.entries(axes).map(([key, value]) => [key, {
                ...value,
                ticks: { ...value.ticks, font },
                ...(type === 'radar' ? { pointLabels: { font } } : {})
            }]))
        }
    });
}

// Larger text and a fixed landscape size so printed charts are readable and not stretched.
function prepareChartsForPrint() {
    const font = { size: CHART_FONT_SIZE.print, weight: 'bold' };
    Object.values(charts).forEach(chart => {
        const { options } = chart;
        options.animation = false;
        options.responsive = false;
        if (options.plugins?.legend?.labels) options.plugins.legend.labels.font = font;
        if (options.plugins?.valueLabels) options.plugins.valueLabels.fontSize = CHART_FONT_SIZE.print;
        Object.values(options.scales || {}).forEach(scale => {
            if (scale.ticks) scale.ticks.font = font;
            if (scale.pointLabels) scale.pointLabels.font = font;
        });
        // Chart.js caps the size at its container, which is a half-width column on screen.
        // Horizontal charts get a little more height per bar so wrapped names do not overlap.
        const rows = options.indexAxis === 'y' ? chart.data.labels.length : 0;
        const barsPerRow = Math.max(1, chart.data.datasets.length);
        const height = Math.max(PRINT_CHART_SIZE.height, Math.min(600, rows * (24 + 20 * barsPerRow)));
        // Labels beside thin horizontal bars stay a little smaller so stacked bars do not touch.
        if (rows && options.plugins?.valueLabels) options.plugins.valueLabels.fontSize = 13;
        const wrap = chart.canvas?.parentElement;
        // Leave room for a table legend beside the chart on the printed page; a chart sharing a page with
        // others (chart-panels) gets its column's width.
        const panels = wrap?.closest?.('.chart-panels');
        const columns = panels ? Math.min(2, Number(panels.style.getPropertyValue('--panel-columns')) || 2) : 1; // at most two per row on paper
        const width = panels ? Math.floor((PRINT_CHART_SIZE.width - 24 * (columns - 1)) / columns)
            : wrap?.parentElement?.classList?.contains('has-legend') ? 760 : PRINT_CHART_SIZE.width;
        if (wrap) {
            wrap.style.width = `${width}px`;
            wrap.style.height = `${height}px`;
        }
        chart.stop();
        chart.update('none');
        chart.resize(width, height);
    });
}

function renderCards() {
    const container = document.getElementById('historyContainer');
    if (!container) return;
    let filtered = getFilteredData();
    filtered.sort((a, b) => sortDirection === 'desc' ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date));
    if (filtered.length === 0) {
        container.innerHTML = historyData.length
            ? (pendingOnly
                ? '<div class="empty-start"><i class="fas fa-circle-check"></i><p class="empty-start-title">目前篩選範圍內沒有未完成的紀錄</p><p class="empty-start-hint">再按一次「只看未完成」可顯示全部紀錄。</p></div>'
                : '<div class="empty-start"><i class="fas fa-filter"></i><p class="empty-start-title">目前沒有符合篩選條件的紀錄</p><p class="empty-start-hint">請調整上方的評量類型、訓練別、儀器別或學員篩選。</p></div>')
            : emptyStartMarkup();
        return;
    }
    const showStudent = new Set(historyData.map(record => record.studentName)).size > 1;
    container.innerHTML = `<div class="record-grid">${filtered.map(d => recordCardHtml(d, showStudent)).join('')}</div>`;
    setupClampToggles(container);
}

const SCORED_TYPES = new Set(['DOPS', 'Mini-CEX', 'CbD', '實習總評量表', '筆試成績', '問卷調查', '單站評量', '基礎課程']);
// Forms filed as 單站評量 that never carry a score (case counts, care records, reflection reports).
const SCORELESS_TITLE = /案例數|Case\s*Log|全人照護|心得報告|跨領域/i;

function expectsScore(record) {
    return SCORED_TYPES.has(record.type) && !SCORELESS_TITLE.test(record.title || '');
}

const STUDENT_FEEDBACK_TYPES = new Set(['DOPS', 'Mini-CEX', 'CbD']);

function studentFeedbackText(record) {
    return [record.studentFeedback, ...(record.formFields || [])
        .filter(field => isStudentFeedbackLabel(field.label)).map(field => field.content)]
        .map(text => String(text ?? '').trim()).filter(Boolean).join('\n');
}

function isCumulativeRecord(record) {
    return /學期測驗|成績總評量表/.test(String(record.title || '').normalize('NFKC'));
}

function completionStatusHtml(record) {
    if (isCumulativeRecord(record)) {
        return unscoredReasons(record).length
            ? '<p class="cumulative-note">累計表：尚有未評項目（不計入未完成筆數）</p>' : '';
    }
    const reasons = pendingReasons(record);
    return reasons.length
        ? `<div class="record-completion" aria-label="未完成原因">${reasons.map(reason => pendingBadge(reason)).join('')}</div>` : '';
}
const TYPE_BADGE = {
    EPA: 'bg-blue-600', Milestone: 'bg-teal-600', DOPS: 'bg-purple-600', CbD: 'bg-emerald-600',
    'Mini-CEX': 'bg-orange-500', 筆試成績: 'bg-indigo-600', 問卷調查: 'bg-pink-500'
};
// Form fields that describe the case (skill, diagnosis) are shown before the feedback.
const CONTEXT_FIELD = /技能名稱|主要診斷|診斷|報告題目|討論項目/;

// One block in a card: a coloured label and text that collapses after four lines.
function recordSection(label, text, tone = 'other') {
    if (!String(text ?? '').trim()) return '';
    return `<section class="record-section tone-${tone}"><h4>${escapeAssessmentText(label)}</h4>
        <p class="clamp">${escapeAssessmentText(String(text).trim())}</p>
        <button type="button" class="clamp-toggle" data-clamp-toggle hidden>展開</button></section>`;
}

function stationRows(record) {
    const stations = String(record.stationDetails || '').split(';')
        .map(part => part.split(':')).filter(([label, value]) => label?.trim() && value !== undefined);
    if (!stations.length) return '';
    const pending = stations.filter(([, value]) => isPendingValue(value)).length;
    const summary = pending ? ` ${pendingBadge(`${pending}/${stations.length} 站未評`)}` : '';
    return `<section class="record-section tone-other"><h4>各站成績${summary}</h4><dl class="record-stations">${stations.map(([label, value]) =>
        isPendingValue(value)
            ? `<div class="is-pending"><dt>${escapeAssessmentText(label.trim())}</dt><dd>${pendingBadge()}</dd></div>`
            : `<div><dt>${escapeAssessmentText(label.trim())}</dt><dd>${escapeAssessmentText(value.trim())}</dd></div>`).join('')}</dl></section>`;
}

function recordScoreHtml(d) {
    if (d.type === 'EPA') {
        return `<div class="record-opa">${[1, 2, 3].map(i => `<span class="${getGradeStyle(d.opaScores?.[i])}"><small>OPA${i}</small>${escapeAssessmentText(d.opaScores?.[i] || '-')}</span>`).join('')}</div>`;
    }
    const score = displayScore(d.scoreRaw);
    if (!SCORED_TYPES.has(d.type)) return '';
    // Forms without a score (case logs, care records…) show a score when they have one, and no 未評 when not.
    if (isPendingValue(score)) return expectsScore(d) ? `<div class="record-score is-pending">${pendingBadge()}</div>` : '';
    if (!/^-?\d+(\.\d+)?$/.test(score)) return `<div class="record-score is-text">${escapeAssessmentText(score)}</div>`;
    return `<div class="record-score"><strong>${escapeAssessmentText(score)}</strong><span>分</span></div>`;
    return '';
}

function recordBodyHtml(d) {
    const fields = d.formFields || [];
    const context = fields.filter(field => CONTEXT_FIELD.test(field.label));
    const others = fields.filter(field => !CONTEXT_FIELD.test(field.label));
    const parts = [];
    if (['DOPS', 'Mini-CEX', 'CbD'].includes(d.type) && d.skillName && !context.length) parts.push(recordSection('項目', d.skillName, 'context'));
    context.forEach(field => parts.push(recordSection(field.label, field.content, 'context')));
    parts.push(recordSection('表現良好', d.feedbackGood, 'good'));
    parts.push(recordSection('建議加強', d.feedbackNeeds, 'needs'));
    parts.push(recordSection('學員回饋', d.studentFeedback, 'student'));
    if (d.type === 'EPA') {
        [1, 2, 3].forEach(i => { if (d.opaScores?.[i]) parts.push(recordSection(`OPA ${i}（${d.opaScores[i]}）`, d.opaFeedbacks?.[i] || '無具體建議', 'context')); });
    }
    others.forEach(field => parts.push(recordSection(field.label, field.content, 'other')));
    parts.push(stationRows(d));
    if (d.type === 'Milestone') {
        const levels = TARGET_MILESTONES.filter(target => d.milestoneLevels?.[target]);
        if (levels.length) parts.push(`<section class="record-section tone-other"><h4>Milestone 等級</h4><dl class="record-stations">${levels.map(target =>
            `<div><dt>${escapeAssessmentText(target)}</dt><dd><span class="level-chip ${getGradeStyle(d.milestoneLevels[target])}">L${escapeAssessmentText(d.milestoneLevels[target])}</span></dd></div>`).join('')}</dl></section>`);
    }
    return parts.join('');
}

function recordCardHtml(d, showStudent) {
    const sub = [`評量教師：${d.teacherName || '未註明'}`, d.trainingType ? `訓練別：${d.trainingType}` : '', showStudent ? `學員：${d.studentName}` : '']
        .filter(Boolean).map(escapeAssessmentText).join('<span aria-hidden="true"> · </span>');
    return `<article class="record-card slide-up">
        <div class="record-card-head">
            <div class="record-card-meta">
                <span class="record-type ${TYPE_BADGE[d.type] || 'bg-slate-600'}">${escapeAssessmentText(d.type)}</span>
                <span class="record-date"><i class="far fa-calendar-check" aria-hidden="true"></i> ${escapeAssessmentText(d.date)}</span>
            </div>
            ${recordScoreHtml(d)}
            <button type="button" onclick="deleteItem('${escapeAssessmentText(d.id)}')" aria-label="刪除這筆紀錄" title="刪除這筆紀錄" class="record-delete"><i class="fas fa-circle-xmark" aria-hidden="true"></i></button>
        </div>
        <h3 class="record-card-title">${escapeAssessmentText(d.title)}</h3>
        <p class="record-card-sub">${sub}</p>
        ${completionStatusHtml(d)}
        <div class="record-sections">${recordBodyHtml(d)}</div>
    </article>`;
}

// Shows "展開" only under text that is actually cut off at four lines.
function setupClampToggles(container) {
    if (!container?.querySelectorAll) return;
    container.querySelectorAll('[data-clamp-toggle]').forEach(button => {
        const text = button.previousElementSibling;
        if (text && text.scrollHeight > text.clientHeight + 1) button.hidden = false;
    });
}

if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('click', event => {
        const button = event.target?.closest?.('[data-clamp-toggle]');
        if (!button) return;
        const text = button.previousElementSibling;
        const open = text.classList.toggle('expanded');
        button.textContent = open ? '收合' : '展開';
    });
}

// 歷次對照表: one table per item (type + instrument/part), one column per attempt in date order.
const COMPARE_TYPES = ['Milestone', 'EPA', 'DOPS', 'Mini-CEX', 'CbD', '實習總評量表', '筆試成績', '問卷調查'];

function compareText(text) {
    if (!String(text ?? '').trim()) return '<span class="cmp-empty">—</span>';
    return `<p class="clamp">${escapeAssessmentText(String(text).trim())}</p><button type="button" class="clamp-toggle" data-clamp-toggle hidden>展開</button>`;
}

function compareRow(label, tone, cells) {
    return `<tr class="cmp-row cmp-${tone}"><th scope="row">${escapeAssessmentText(label)}</th>${cells.join('')}</tr>`;
}

function compareChange(type, chronological) {
    const value = type === 'Milestone' ? milestoneOverall : record => scoreOrNull(record.scoreRaw);
    if (type === 'EPA' || chronological.length < 2) return '';
    const ends = seriesEnds(chronological, value);
    if (!ends || ends.count < 2) return '';
    const diff = ends.last.value - ends.first.value;
    const tone = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
    return `<span class="cmp-change ${tone}">第 1 次 → 最近一次 ${escapeAssessmentText(formatChange(diff))}</span>`;
}

function compareGroupHtml(type, item, list, anchor) {
    const chronological = [...list].sort(byDate);
    const attempt = record => chronological.indexOf(record) + 1;
    const head = list.map(d => `<th scope="col"><span class="cmp-attempt">第 ${attempt(d)} 次</span><span class="cmp-date">${escapeAssessmentText(d.date)}</span><span class="cmp-teacher">${escapeAssessmentText(d.teacherName || '')}</span></th>`).join('');
    const rows = [];
    const has = getText => list.some(d => String(getText(d) ?? '').trim());
    if (has(completionStatusHtml)) rows.push(compareRow('完成狀態', 'other', list.map(d =>
        `<td>${completionStatusHtml(d) || '<span class="cmp-empty">—</span>'}</td>`)));
    if (type === 'Milestone') {
        rows.push(compareRow('核心能力平均', 'score', list.map(d => {
            const avg = milestoneOverall(d);
            return `<td class="cmp-score">${avg === null ? pendingBadge() : escapeAssessmentText(formatLevel(avg))}</td>`;
        })));
        TARGET_MILESTONES.forEach(target => rows.push(compareRow(target, 'level', list.map(d => {
            const level = d.milestoneLevels?.[target];
            return `<td>${level ? `<span class="level-chip ${getGradeStyle(level)}">L${escapeAssessmentText(String(level).replace(/^L/i, ''))}</span>` : '<span class="cmp-empty">—</span>'}</td>`;
        }))));
    } else if (type === 'EPA') {
        [1, 2, 3].forEach(i => {
            rows.push(compareRow(`OPA ${i} 等級`, 'score', list.map(d => `<td>${d.opaScores?.[i]
                ? `<span class="level-chip ${getGradeStyle(d.opaScores[i])}">${escapeAssessmentText(d.opaScores[i])}</span>` : '<span class="cmp-empty">—</span>'}</td>`)));
            if (has(d => d.opaFeedbacks?.[i])) rows.push(compareRow(`OPA ${i} 回饋`, 'other', list.map(d => `<td>${compareText(d.opaFeedbacks?.[i])}</td>`)));
        });
    } else {
        rows.push(compareRow('分數', 'score', list.map(d => {
            const score = displayScore(d.scoreRaw);
            const value = scoreOrNull(d.scoreRaw);
            const previous = chronological[attempt(d) - 2];
            const prevValue = previous ? scoreOrNull(previous.scoreRaw) : null;
            const delta = value !== null && prevValue !== null && value !== prevValue
                ? `<span class="cmp-delta ${value > prevValue ? 'up' : 'down'}">${escapeAssessmentText(formatChange(value - prevValue))}</span>` : '';
            return `<td class="cmp-score">${isPendingValue(score) ? pendingBadge() : `${escapeAssessmentText(score)}${delta}`}</td>`;
        })));
        const contextOf = d => (d.formFields || []).filter(field => CONTEXT_FIELD.test(field.label)).map(field => field.content).join('\n');
        if (has(contextOf)) rows.push(compareRow('評量內容', 'context', list.map(d => `<td>${compareText(contextOf(d))}</td>`)));
        if (has(d => d.feedbackGood)) rows.push(compareRow('表現良好', 'good', list.map(d => `<td>${compareText(d.feedbackGood)}</td>`)));
        if (has(d => d.feedbackNeeds)) rows.push(compareRow('建議加強', 'needs', list.map(d => `<td>${compareText(d.feedbackNeeds)}</td>`)));
        if (has(studentFeedbackText)) rows.push(compareRow('學員回饋', 'student', list.map(d => `<td>${compareText(studentFeedbackText(d))}</td>`)));
    }
    return `<section class="cmp-group" id="${anchor}">
        <header class="cmp-head">
            <span class="record-type ${TYPE_BADGE[type] || 'bg-slate-600'}">${escapeAssessmentText(type)}</span>
            <h3>${escapeAssessmentText(item)}</h3>
            <span class="cmp-count">${list.length} 次</span>
            ${compareChange(type, chronological)}
        </header>
        <div class="cmp-scroll"><table class="cmp-table"><thead><tr><th scope="col" class="cmp-corner">項目</th>${head}</tr></thead><tbody>${rows.join('')}</tbody></table></div>
    </section>`;
}

function generateCompareTables() {
    const container = document.getElementById('compareContainer');
    if (!container) return;
    const sorted = sortDataList([...getFilteredData()]);
    if (!sorted.length) {
        container.innerHTML = historyData.length
            ? '<div class="empty-start"><i class="fas fa-filter"></i><p class="empty-start-title">目前沒有符合篩選條件的紀錄</p></div>'
            : emptyStartMarkup();
        return;
    }
    const showStudent = new Set(historyData.map(record => record.studentName)).size > 1;
    const groups = [];
    COMPARE_TYPES.forEach(type => {
        const records = sorted.filter(record => record.type === type);
        // Milestone and EPA are compared within one rotation; other types per instrument and part.
        const itemOf = record => (type === 'Milestone' || type === 'EPA') ? (record.instrumentType || '未指定儀器') : reportItemName(record);
        Object.entries(groupBy(records, record => `${showStudent ? `${record.studentName}｜` : ''}${itemOf(record)}`))
            .forEach(([item, list]) => groups.push({ type, item, list }));
    });
    // Items assessed only once have nothing to compare; they stay in 逐筆紀錄.
    const singles = groups.filter(group => group.list.length < 2).length;
    groups.splice(0, groups.length, ...groups.filter(group => group.list.length >= 2));
    if (!groups.length) {
        container.innerHTML = '<div class="empty-start"><i class="fas fa-table"></i><p class="empty-start-title">目前篩選的紀錄沒有可對照的評量</p><p class="empty-start-hint">輔導紀錄、單站評量等文字紀錄請在「逐筆紀錄」查看。</p></div>';
        return;
    }
    const nav = COMPARE_TYPES.map(type => {
        const index = groups.findIndex(group => group.type === type);
        return index < 0 ? '' : `<a href="#cmp-${index}">${escapeAssessmentText(type)} <span>${groups.filter(group => group.type === type).length}</span></a>`;
    }).join('');
    container.innerHTML = `<div class="cmp-wrap">
        <div class="cmp-intro"><h2>歷次對照表</h2><p>同一項目的每次評量並排比較，欄位依日期排列；分數旁的 ± 為與前一次的差異。${singles ? `另有 ${singles} 個項目只評量過一次，請在「逐筆紀錄」查看。` : ''}</p><nav class="cmp-nav" aria-label="跳到評量類型">${nav}</nav></div>
        ${groups.map((group, index) => compareGroupHtml(group.type, group.item, group.list, `cmp-${index}`)).join('')}
    </div>`;
    setupClampToggles(container);
}

function setFilter(value) {
    currentFilter = value;
    switchView(currentViewMode());
}

function setTrainingFilter(val) { currentTrainingFilter = val; switchView(currentViewMode()); }
function setInstrumentFilter(value) {
    currentInstrumentFilter = value;
    switchView(currentViewMode());
}
function setStudentFilter(value) {
    currentStudentFilter = value;
    switchView(currentViewMode());
}

function emptyStartMarkup() {
    return `<div class="empty-start">
        <i class="fas fa-layer-group" aria-hidden="true"></i>
        <p class="empty-start-title">尚未匯入評量資料</p>
        <p class="empty-start-hint">選擇 e-Portfolio 匯出的 HTML 評量表或 CSV 檔，也可以直接把檔案或資料夾拖進視窗。</p>
        <div class="empty-start-actions">
            <button type="button" class="empty-start-primary" onclick="openFilePicker()"><i class="fas fa-file-arrow-up" aria-hidden="true"></i> 選擇檔案</button>
            <button type="button" class="empty-start-secondary" onclick="openFolderPicker()"><i class="fas fa-folder-open" aria-hidden="true"></i> 選擇資料夾</button>
        </div>
    </div>`;
}
function openFilePicker() {
    closeImportMenu();
    document.getElementById('fileInput')?.click();
}

function openFolderPicker() {
    closeImportMenu();
    const input = document.getElementById('folderImportInput');
    if (!input) return;
    input.dataset.replace = '';
    input.click();
}

function toggleSort() { sortDirection = sortDirection === 'desc' ? 'asc' : 'desc'; const icon = document.getElementById('sortIcon'); if (icon) icon.className = `fas fa-sort-amount-${sortDirection === 'desc' ? 'down' : 'up'} text-teal-500`; const txt = document.getElementById('sortText'); if (txt) txt.innerText = `日期：${sortDirection === 'desc' ? '新到舊' : '舊到新'}`; switchView(currentViewMode()); }
function currentViewMode() { if (document.getElementById('cardModeBtn')?.classList.contains('mode-active')) return 'card'; if (document.getElementById('compareModeBtn')?.classList.contains('mode-active')) return 'compare'; if (document.getElementById('qaModeBtn')?.classList.contains('mode-active')) return 'qa'; return 'chart'; }
function sortDataList(list) {
    return list.sort((a, b) => {
        const order = String(a.date ?? '').localeCompare(String(b.date ?? ''));
        return sortDirection === 'desc' ? -order : order;
    });
}

/* Initialization and Event Listeners */
const fileInput = document.getElementById('fileInput');
const folderImportInput = document.getElementById('folderImportInput');
let pendingImport = Promise.resolve();

function queuePortfolioImport(collectFiles, emptyLabel, options = {}) {
    // Start collecting immediately while the picker or drop still exposes the files.
    const filesReady = Promise.resolve(collectFiles()).then(files => ({ files }), error => ({ error }));
    pendingImport = pendingImport.catch(console.error).then(async () => {
        const { files, error } = await filesReady;
        if (error || (!files.length && emptyLabel)) {
            if (error) console.error('無法讀取拖放資料：', error);
            showImportStatus({ added: 0, duplicates: 0, failedFiles: [emptyLabel || '拖放的檔案'] });
            return;
        }
        return handleFiles(files, options);
    });
    return pendingImport;
}

// The whole window accepts dropped files and folders; an overlay shows while files are dragged over it.
let dragDepth = 0;
const dropOverlay = document.getElementById('dropOverlay');
const isFileDrag = event => Array.from(event.dataTransfer?.types || []).includes('Files');
const showDropOverlay = on => { if (dropOverlay) dropOverlay.hidden = !on; };
if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('dragenter', event => {
        if (!isFileDrag(event)) return;
        event.preventDefault();
        dragDepth += 1;
        showDropOverlay(true);
    });
    window.addEventListener('dragover', event => { if (isFileDrag(event)) event.preventDefault(); });
    window.addEventListener('dragleave', event => {
        if (!isFileDrag(event)) return;
        dragDepth = Math.max(0, dragDepth - 1);
        if (!dragDepth) showDropOverlay(false);
    });
    window.addEventListener('drop', event => {
        if (!isFileDrag(event)) return;
        event.preventDefault();
        dragDepth = 0;
        showDropOverlay(false);
        queuePortfolioImport(() => readPortfolioDrop(event.dataTransfer), '拖放項目中沒有可讀取的 HTML 或 CSV');
    });
}
if (typeof document !== 'undefined' && document.addEventListener) {
    // Clicking outside the import menu closes it.
    document.addEventListener('click', event => {
        const menu = document.getElementById('importMenu');
        if (menu?.open && !menu.contains(event.target)) menu.open = false;
    });
}
fileInput?.addEventListener('change', () => {
    const files = Array.from(fileInput.files);
    fileInput.value = '';
    queuePortfolioImport(() => files);
});
folderImportInput?.addEventListener('change', () => {
    const files = Array.from(folderImportInput.files);
    const supported = files.filter(file => PORTFOLIO_FILE_EXTENSION.test(file.name));
    const folderName = files[0]?.webkitRelativePath.split('/')[0] || '選取的資料夾';
    folderImportInput.value = '';
    if (folderImportInput.dataset.replace === '1' && files.length) resetData();
    folderImportInput.dataset.replace = '';
    queuePortfolioImport(() => supported, folderName);
});
folderImportInput?.addEventListener('cancel', () => { folderImportInput.dataset.replace = ''; });
initializeEPortfolioTransfer();

// silent: the caller shows the result itself (the e-Portfolio import adds its own failures and retry).
// codes: the e-Portfolio form code of each file, in the same order, when the bookmark read them.
async function handleFiles(files, { silent = false, codes = [] } = {}) {
    if (!files || files.length === 0) return;
    const summary = { added: 0, updated: 0, conflicts: 0, duplicates: 0, failedFiles: [], duplicateRecords: [], failedReasons: {} };
    const usedIds = new Set(historyData.map(item => item && item.id).filter(id => id !== undefined && id !== null));
    const overlay = typeof document !== 'undefined' ? document.getElementById('progressOverlay') : null;
    if (overlay) overlay.hidden = false;
    clearImportStatus();

    try {
        for (const [fileIndex, file] of Array.from(files).entries()) {
            const fileName = file && file.name ? file.name : '未命名檔案';
            try {
                if (!file || typeof file.text !== 'function' || !PORTFOLIO_FILE_EXTENSION.test(fileName)) {
                    throw new Error('僅支援 HTML 或 CSV 檔案');
                }

                const records = recordsFromImportResult(readPortfolioFile(await file.text(), fileName));
                const formCode = typeof codes[fileIndex] === 'string' ? codes[fileIndex] : '';
                if (formCode) records.forEach(record => { record.formCode = formCode; });
                // Match against the records present before this file. Repeated identities inside one
                // source file are not silently collapsed into the first row in that same file.
                const existing = [...historyData];
                const incomingGroups = groupBy(records, record => getRelayIdentityKey(record) || record.id);
                const addedRecords = [];
                records.forEach(record => {
                    const contentKey = getRecordContentKey(record);
                    const candidates = findRelayCandidates(existing, record);
                    const sameContent = candidates.some(candidate => getRelayContentKey(candidate) === getRelayContentKey(record));
                    const sameRecord = historyData.find(item => getRecordContentKey(item) === contentKey) ||
                        candidates.find(candidate => getRecordContentKey(candidate) === contentKey) ||
                        (sameContent ? candidates.find(candidate => getRelayContentKey(candidate) === getRelayContentKey(record)) : null);
                    if (sameRecord) {
                        adoptFormCode(sameRecord, record);
                        summary.duplicates += 1;
                        summary.duplicateRecords.push({ title: record.title, date: record.date, type: record.type });
                        return;
                    }

                    if (candidates.length) {
                        const key = getRelayIdentityKey(record);
                        const incomingSiblings = incomingGroups[key] || [];
                        const ambiguousIncoming = new Set(incomingSiblings
                            .filter(item => findRelayCandidates(existing,item).some(candidate => candidates.includes(candidate)))
                            .map(getRelayContentKey)).size > 1;
                        if (candidates.length > 1 || ambiguousIncoming) {
                            queueRelayConflict(record,candidates,fileName);
                            summary.conflicts += 1;
                            return;
                        }
                        const comparison = compareRelayRecords(candidates[0],record);
                        if (comparison.conflicts.length) {
                            // Hold the entire incoming version: skip/separate must leave the original untouched.
                            queueRelayConflict(record,candidates,fileName);
                            summary.conflicts += 1;
                        } else if (comparison.fills.length) {
                            Object.assign(candidates[0],applyRelayChanges(candidates[0],comparison.fills));
                            adoptFormCode(candidates[0], record);
                            summary.updated += 1;
                        } else {
                            adoptFormCode(candidates[0], record);
                            summary.duplicates += 1;
                        }
                        return;
                    }

                    if (record.id === undefined || record.id === null || usedIds.has(record.id)) {
                        record.id = createImportedRecordId();
                        while (usedIds.has(record.id)) record.id = createImportedRecordId();
                    }
                    usedIds.add(record.id);
                    historyData.push(record);
                    addedRecords.push(record);
                    summary.added += 1;
                });
                addImportedRecordsToChartSelection(addedRecords);
            } catch (error) {
                console.error(`匯入失敗（${fileName}）:`, error);
                summary.failedFiles.push(fileName);
                summary.failedReasons[fileName] = error?.message === '僅支援 HTML 或 CSV 檔案' ? error.message : '無法解析檔案內容';
            }
        }
    } finally {
        if (overlay) overlay.hidden = true;
        if (fileInput) fileInput.value = '';
    }

    // Separate HTML files of one rotation are only recognisable as bone density together.
    fixBoneDensityRecords(historyData);
    summary.conflicts = pendingRelayConflicts.length;
    updateFilterOptions();
    switchView('card');
    renderRelayConflicts();
    if (!silent) showImportStatus(summary);
    return summary;
}

function updateFilterOptions() {
    const trainings = [...new Set(historyData.map(record => record.trainingType))].sort();
    const instruments = [...new Set(historyData.map(record => record.instrumentType).filter(Boolean))].sort();
    if (!trainings.includes(currentTrainingFilter)) currentTrainingFilter = 'all';
    if (!instruments.includes(currentInstrumentFilter)) currentInstrumentFilter = 'all';
    const students = [...new Set(historyData.map(record => record.studentName).filter(Boolean))].sort();
    if (!students.includes(currentStudentFilter)) currentStudentFilter = 'all';
    // One report holds one student: with a single student the choice is made for the user and the
    // field stays hidden; it only appears when imported data mixes several students.
    if (students.length === 1) currentStudentFilter = students[0];
    const studentField = document.getElementById('studentFilterField');
    if (studentField) studentField.hidden = students.length < 2;
    updateDataSummary();
    setSelectOptions('studentFilter', ['all', '所有學員'], students, currentStudentFilter);
    setSelectOptions('trainingFilter', ['all', '所有訓練別'], trainings, currentTrainingFilter);
    setSelectOptions('instrumentFilter', ['all', '所有儀器別'], instruments, currentInstrumentFilter);
}

function setSelectOptions(id, defaultOption, values, selected) {
    const select = document.getElementById(id);
    select.innerHTML = '';
    for (const [value, label] of [defaultOption, ...values.map(value => [value, value])]) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        select.appendChild(option);
    }
    select.value = selected;
}

// Records left by the type, training, instrument and student filters (before 只看未完成).
function getBaseFilteredData() {
    let data = currentFilter === 'all' ? historyData : historyData.filter(d => d.type === currentFilter);
    if (currentTrainingFilter !== 'all') data = data.filter(d => d.trainingType === currentTrainingFilter);
    if (currentInstrumentFilter !== 'all') data = data.filter(d => d.instrumentType === currentInstrumentFilter);
    if (currentStudentFilter !== 'all') data = data.filter(d => d.studentName === currentStudentFilter);
    return data;
}

// 只看未完成 narrows the record cards and comparison tables; the report always uses every record.
function getFilteredData() {
    const data = getBaseFilteredData();
    return pendingOnly && currentViewMode() !== 'chart' ? data.filter(isPendingRecord) : data;
}

// What is still unscored on a record: its total, its stations, or (EPA/Milestone) every level.
// A blank OPA 2/3 is not counted: short rotations assess only OPA 1.
function unscoredReasons(record) {
    const reasons = [];
    if (record.type === 'EPA') {
        if (![1, 2, 3].some(i => String(record.opaScores?.[i] ?? '').trim())) reasons.push('OPA 未評');
        return reasons;
    }
    if (record.type === 'Milestone') {
        if (!Object.values(record.milestoneLevels || {}).some(level => String(level ?? '').trim())) reasons.push('等級未評');
        return reasons;
    }
    if (expectsScore(record) && isPendingValue(displayScore(record.scoreRaw))) reasons.push('總分未評');
    const stations = String(record.stationDetails || '').split(';')
        .map(part => part.split(':')).filter(([label, value]) => label?.trim() && value !== undefined);
    const pending = stations.filter(([, value]) => isPendingValue(value)).length;
    if (pending) reasons.push(`${pending}/${stations.length} 站未評`);
    return reasons;
}

function pendingReasons(record) {
    // Cumulative forms cannot be judged overdue without their training schedule.
    if (isCumulativeRecord(record)) return [];
    const reasons = unscoredReasons(record);
    if (STUDENT_FEEDBACK_TYPES.has(record.type) && !studentFeedbackText(record)) reasons.push('學生回饋未填');
    return reasons;
}

function isPendingRecord(record) {
    return pendingReasons(record).length > 0;
}

function togglePendingFilter() {
    pendingOnly = !pendingOnly;
    switchView(currentViewMode());
}

function updatePendingButton(mode) {
    const button = typeof document !== 'undefined' ? document.getElementById('pendingFilterButton') : null;
    if (!button) return;
    const count = getBaseFilteredData().filter(isPendingRecord).length;
    button.hidden = !historyData.length || mode === 'chart' || mode === 'qa';
    button.classList[pendingOnly ? 'add' : 'remove']('is-active');
    button.setAttribute?.('aria-pressed', String(pendingOnly));
    const label = document.getElementById('pendingFilterCount');
    if (label) label.textContent = String(count);
}

function createRecordSummary(item) {
    const card = document.createElement('section');
    card.className = 'chart-card record-summary';
    card.dataset.recordId = item.id;
    card.innerHTML = `<div class="record-summary-inner"><h3 class="adaptive-title">${escapeAssessmentText(item.type)}｜${escapeAssessmentText(item.title)}</h3>
        ${recordFieldsHtml(recordFields(item))}</div>`;
    document.getElementById('chartGrid').appendChild(card);
}

function recordFields(item, { withHeader = true } = {}) {
    return [
        ...(withHeader ? [['學員', item.studentName], ['評量日期', item.date], ['教師／主持人', item.teacherName]] : []),
        ['訓練別', item.trainingType],
        ['分數／結果', isPendingValue(displayScore(item.scoreRaw))
            ? (expectsScore(item) ? { html: pendingBadge() } : '') : displayScore(item.scoreRaw)], ['各站成績', item.stationDetails],
        ['表現良好項目', item.feedbackGood], ['建議加強項目', item.feedbackNeeds],
        ['學員回饋／紀錄內容', item.studentFeedback],
        ...(item.formFields || []).map(field => [field.label, field.content])
    ];
}

function recordFieldsHtml(fields) {
    return `<dl>${fields.filter(([, value]) => value !== undefined && value !== null && value !== '').map(([label, value]) =>
        `<div class="record-field"><dt>${escapeAssessmentText(label)}</dt><dd>${value?.html ?? escapeAssessmentText(value)}</dd></div>`).join('')}</dl>`;
}

// Several forms of the same kind on one page, each under its date and teacher.
function createRecordGroup(records) {
    if (records.length === 1) {
        createRecordSummary(records[0]);
        return;
    }
    const [first] = records;
    const esc = escapeAssessmentText;
    const filled = ([, value]) => value !== undefined && value !== null && value !== '';
    const fieldsOf = item => recordFields(item, { withHeader: false }).filter(filled);
    // Forms whose export carries no written content (only 訓練別 or a score) are listed as one table.
    const listOnly = records.every(item => fieldsOf(item).every(([label]) => label === '訓練別' || label === '分數／結果'));
    const card = document.createElement('section');
    card.className = 'chart-card record-summary record-group';
    const body = listOnly
        ? `<div class="report-table-wrap"><table class="report-table record-group-table"><thead><tr><th>份</th><th>評量日期</th><th>教師／主持人</th><th>訓練別</th><th>分數／結果</th></tr></thead>
            <tbody>${records.map((item, index) => {
                const value = label => fieldsOf(item).find(([name]) => name === label)?.[1];
                const cell = v => (v?.html ?? esc(v ?? '—'));
                return `<tr data-record-id="${esc(item.id)}"><td>第 ${index + 1} 份</td><td>${esc(item.date)}</td><td>${esc(item.teacherName || '—')}</td><td>${cell(value('訓練別'))}</td><td>${cell(value('分數／結果'))}</td></tr>`;
            }).join('')}</tbody></table></div><p class="growth-note">匯入的資料沒有這些表單的文字內容，只列出填寫紀錄。</p>`
        : records.map((item, index) => `<article class="record-group-item" data-record-id="${esc(item.id)}">
            <h4>第 ${index + 1} 份 · ${esc(item.date)}${item.teacherName ? ` · ${esc(item.teacherName)}` : ''}</h4>
            ${recordFieldsHtml(fieldsOf(item))}</article>`).join('');
    card.innerHTML = `<div class="record-summary-inner"><h3 class="adaptive-title">${esc(first.type)}｜${esc(first.title)}（${records.length} 份）</h3>${body}</div>`;
    document.getElementById('chartGrid').appendChild(card);
}

function getReportMetadata(records) {
    const dates = records.map(d => d.date).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d !== '1900-01-01').sort();
    const programs = new Set(records.map(record => normalizeTrainingProgram(record.trainingProgram)));
    let title = '醫事放射成果展示報告';
    if (!programs.has('')) {
        if (programs.size === 2) title = '醫事放射UGY／PGY成果展示報告';
        else if (programs.has('UGY')) title = '醫事放射UGY成果展示報告';
        else if (programs.has('PGY')) title = '醫事放射師PGY成果展示報告';
    }
    return {
        title,
        studentNames: [...new Set(records.map(d => d.studentName))].sort().join('、') || '未知學員',
        period: dates.length ? `${dates[0]} 至 ${dates[dates.length - 1]}` : '未提供',
        count: records.length
    };
}

// Cover page shared by the printout and presentation mode.
function buildReportCover(reportData) {
    const report = getReportMetadata(reportData);
    const cover = document.createElement('div');
    cover.className = 'print-header chart-card';
    cover.innerHTML = `
            <div class="print-header-inner">
                <img class="print-logo" src="logo.png" alt="輔仁大學附設醫院">
                <h1>${escapeAssessmentText(report.title)}</h1>
                <p>受評學員：${escapeAssessmentText(report.studentNames)}</p>
                <p>評量資料涵蓋期間：${escapeAssessmentText(report.period)}</p>
                <p>納入紀錄：${report.count} 筆</p>
                <p class="print-sub">評量展示助手 產出 | 本報告依目前篩選及勾選的評量紀錄產出</p>
            </div>
        `;
    return cover;
}

// Presentation mode hides every control so reviewers see only the report, one page per screen like
// slides: the page is enlarged to the screen width, ←/→ (or the buttons) change page, and PageDown /
// PageUp (what a presentation clicker sends) scroll a tall page first, then move on.
const PRESENT_BASE_WIDTH = 1200; // the width pages are laid out at; zoom enlarges from there
const PRESENT_MAX_ZOOM = 2;
let presentIndex = 0;

function presentPages() {
    const grid = document.getElementById('chartGrid');
    return [...(grid?.children || [])].filter(card => card.classList?.contains('chart-card'));
}

function presentScroller() {
    return document.getElementById('chartGrid')?.parentElement;
}

// Fit the page to the screen width; a page short enough to fit entirely is enlarged only as far as the
// screen height allows, so it is seen whole.
function fitPresentPage(card) {
    const scroller = presentScroller();
    if (!card || !scroller || typeof window === 'undefined') return;
    card.style.zoom = '1';
    const style = window.getComputedStyle?.(scroller);
    const padding = side => parseFloat(style?.[side]) || 0;
    const availableWidth = scroller.clientWidth - padding('paddingLeft') - padding('paddingRight');
    const availableHeight = scroller.clientHeight - padding('paddingTop') - padding('paddingBottom');
    const byWidth = availableWidth / PRESENT_BASE_WIDTH;
    const whole = availableHeight / Math.max(1, card.offsetHeight);
    // Slightly too tall: shrink a little so it is seen whole. Much too tall: keep the width and scroll.
    const zoom = whole >= byWidth ? byWidth : whole >= byWidth * 0.8 ? whole : byWidth;
    card.style.zoom = String(Math.max(0.5, Math.min(PRESENT_MAX_ZOOM, zoom)));
}

function showPresentPage(index) {
    const pages = presentPages();
    if (!pages.length) return;
    presentIndex = Math.max(0, Math.min(pages.length - 1, index));
    pages.forEach((card, i) => {
        card.classList.toggle('present-current', i === presentIndex);
        if (i !== presentIndex) card.style.zoom = '';
    });
    fitPresentPage(pages[presentIndex]);
    presentScroller()?.scrollTo?.({ top: 0 });
    const counter = document.getElementById('presentCounter');
    if (counter) counter.textContent = `${presentIndex + 1} / ${pages.length}`;
    const prev = document.getElementById('presentPrev');
    const next = document.getElementById('presentNext');
    if (prev) prev.disabled = presentIndex === 0;
    if (next) next.disabled = presentIndex === pages.length - 1;
}

function stepPresentPage(step) {
    if (!document.body?.classList?.contains('presenting')) return;
    showPresentPage(presentIndex + step);
}

// PageDown / PageUp: scroll within a tall page before turning it.
function scrollOrStepPresentPage(step) {
    const scroller = presentScroller();
    if (scroller) {
        const room = step > 0 ? scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop : scroller.scrollTop;
        if (room > 4) {
            scroller.scrollBy?.({ top: step * scroller.clientHeight * 0.85, behavior: 'smooth' });
            return;
        }
    }
    stepPresentPage(step);
}

function togglePresentationMode(force) {
    if (typeof document === 'undefined' || !document.body?.classList) return;
    const on = force ?? !document.body.classList.contains('presenting');
    if (on === document.body.classList.contains('presenting')) return;
    document.body.classList.toggle('presenting', on);
    if (currentReportSvgWidth() !== reportSvgWidth && currentViewMode() === 'chart') generateExhibitionDashboard({ refreshSelector: false });
    const exitButton = document.getElementById('exitPresentButton');
    if (exitButton) exitButton.hidden = !on;
    const nav = document.getElementById('presentNav');
    if (nav) nav.hidden = !on;
    const grid = document.getElementById('chartGrid');
    grid?.querySelectorAll?.('.presentation-cover').forEach(el => el.remove());
    if (on && grid) {
        const records = getIncludedRecords();
        if (records.length) {
            const cover = buildReportCover(records);
            cover.classList.add('presentation-cover');
            grid.insertBefore(cover, grid.firstChild);
        }
        showPresentPage(0);
    } else {
        presentPages().forEach(card => {
            card.classList.remove('present-current');
            card.style.zoom = '';
        });
    }
}

if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') togglePresentationMode(false);
        if (!document.body?.classList?.contains('presenting')) return;
        if (event.target?.closest?.('input, select, textarea')) return;
        const keys = {
            ArrowRight: () => stepPresentPage(1), ArrowLeft: () => stepPresentPage(-1),
            PageDown: () => scrollOrStepPresentPage(1), PageUp: () => scrollOrStepPresentPage(-1),
            ' ': () => scrollOrStepPresentPage(event.shiftKey ? -1 : 1),
            Home: () => showPresentPage(0), End: () => showPresentPage(presentPages().length - 1)
        };
        if (!keys[event.key]) return;
        event.preventDefault();
        keys[event.key]();
    });
}
if (typeof window !== 'undefined' && window.addEventListener) {
    let redrawTimer = null;
    window.addEventListener('resize', () => {
        if (document.body?.classList?.contains('presenting')) fitPresentPage(presentPages()[presentIndex]);
        // Redraw the report once the window settles, if its SVGs would now be noticeably wider or narrower.
        clearTimeout(redrawTimer);
        redrawTimer = setTimeout(() => {
            if (currentViewMode() !== 'chart' || printingReport || document.getElementById('printContainer')) return;
            if (Math.abs(currentReportSvgWidth() - reportSvgWidth) >= 40) generateExhibitionDashboard({ refreshSelector: false });
        }, 300);
    });
}

function printAccreditationReport() {
    if (historyData.length === 0) {
        alert('目前沒有資料可列印，請先匯入評量表單');
        return;
    }

    initializeChartSelection();
    const reportData = getIncludedRecords();
    if (!reportData.length) {
        alert('目前沒有納入可列印的紀錄。請調整篩選條件或報告勾選。');
        return;
    }
    if (!reportSections.size) {
        alert('請在「報告內容」至少勾選一項（評量總覽、圖表、回饋與改善追蹤、導師輔導紀錄或其他文字紀錄）。');
        return;
    }
    const studentCount = new Set(reportData.map(record => record.studentName)).size;
    if (studentCount > 1) {
        alert(`目前納入的紀錄包含 ${studentCount} 位學員。一份報告只放一位學員，請先在「學員」篩選選擇一位再列印。`);
        return;
    }

    togglePresentationMode(false);
    switchView('chart');

    // Wait for charts to render
    setTimeout(async () => {
        if (document.getElementById('printContainer')) return;
        const chartGrid = document.getElementById('chartGrid');
        if (!chartGrid) return;

        // 移除舊的 header / footer（避免重複）
        document.querySelectorAll('.print-header, .print-footer').forEach(el => el.remove());

        const printHeader = buildReportCover(reportData);

        // Wait for the large cover logo to decode while the current UI remains visible.
        const printLogo = printHeader.querySelector('.print-logo');
        if (printLogo) {
            try {
                if (typeof printLogo.decode === 'function') {
                    await printLogo.decode();
                } else if (!printLogo.complete) {
                    await new Promise((resolve, reject) => {
                        printLogo.addEventListener('load', resolve, { once: true });
                        printLogo.addEventListener('error', reject, { once: true });
                    });
                }
            } catch {
                printLogo.remove();
            }
        }

        if (document.getElementById('printContainer')) return;
        printingReport = true;
        generateExhibitionDashboard({ refreshSelector: false, reportRecords: reportData });
        prepareChartsForPrint();
        chartGrid.insertBefore(printHeader, chartGrid.firstChild);

        // === 核彈級做法：把 chartGrid 搬到 body 下面，隱藏其他所有東西 ===
        const originalParent = chartGrid.parentElement;
        const originalNext = chartGrid.nextSibling;

        // 隱藏 body 下所有直接子元素
        const bodyChildren = [...document.body.children];
        bodyChildren.forEach(el => { el.dataset.printHidden = el.style.display; el.style.display = 'none'; });

        // 建立一個乾淨的列印容器，直接放到 body
        const printContainer = document.createElement('div');
        printContainer.id = 'printContainer';
        printContainer.style.cssText = 'display:block;width:100%;margin:0;padding:0;background:white;';
        printContainer.appendChild(chartGrid);
        document.body.appendChild(printContainer);

        // 列印完畢後還原
        window.onafterprint = () => {
            // 把 chartGrid 搬回原本的位置
            if (originalNext) {
                originalParent.insertBefore(chartGrid, originalNext);
            } else {
                originalParent.appendChild(chartGrid);
            }
            // 移除列印容器
            printHeader.remove();
            printContainer.remove();
            // 還原 body 子元素
            bodyChildren.forEach(el => {
                el.style.display = el.dataset.printHidden || '';
                delete el.dataset.printHidden;
            });
            window.onafterprint = null;
            printingReport = false;
            if (currentViewMode() === 'chart') generateExhibitionDashboard();
        };

        // Trigger print
        window.print();
    }, 500);
}

