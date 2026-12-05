// Anonymous fixtures for the exhibition/report charts, overview and feedback pages.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const nodes = {};
const makeNode = () => ({
    innerHTML: '', textContent: '', className: '', hidden: false, value: 'all', scrollTop: 0,
    children: [], dataset: {},
    classList: { add() {}, remove() {}, contains() { return false; } },
    addEventListener() {},
    appendChild(node) { node.parentNode = this; this.children.push(node); },
    remove() { const list = this.parentNode?.children; if (list) list.splice(list.indexOf(this), 1); },
    querySelectorAll() { return this.children; },
    getContext() { return {}; }
});
const document = {
    getElementById(id) { return nodes[id] ||= makeNode(); },
    createElement: makeNode,
    querySelectorAll() { return []; }
};
const configs = [];
const alerts = [];
function Chart(_ctx, config) { configs.push(config); this.destroy = () => {}; }
const context = vm.createContext({ document, console, window: {}, setTimeout, clearTimeout, alert: message => alerts.push(message), Chart });
for (const file of ['import.js', 'app.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
}
const run = code => vm.runInContext(code, context);
const hasChart = title => nodes.chartGrid.children.some(card => card.innerHTML.includes(title));
const canvasCount = card => (card.innerHTML.match(/<canvas/g) || []).length;
const chartTitled = title => {
    const index = nodes.chartGrid.children.findIndex(card => card.innerHTML.includes(title));
    assert.ok(index >= 0, `missing chart: ${title}`);
    const before = nodes.chartGrid.children.slice(0, index).reduce((sum, card) => sum + canvasCount(card), 0);
    const card = nodes.chartGrid.children[index];
    // A page of several charts (chart-panels): panel(subtitle) gives that chart's config.
    const subtitles = [...card.innerHTML.matchAll(/<div class="chart-panel"><h4>([^<]*)<\/h4>/g)].map(match => match[1]);
    const panel = subtitle => {
        assert.ok(subtitles.includes(subtitle), `missing panel: ${subtitle}`);
        return configs[before + subtitles.indexOf(subtitle)];
    };
    return { card, config: configs[before], subtitles, panel };
};

// Score parsing keeps missing values out of the charts.
assert.equal(run("scoreOrNull('85 分')"), 85);
assert.equal(run("scoreOrNull('')"), null);
assert.equal(run("scoreOrNull('未評')"), null);
console.log('PASS: scoreOrNull');

const base = { studentName: '測試學員', trainingType: 'PGY', teacherName: '老師', details: [], opaScores: {}, opaFeedbacks: {}, milestoneLevels: {} };
context.fixture = [
    { ...base, id: 'd1', type: 'DOPS', title: 'DOPS-胸腹部-影像醫學科', instrumentType: 'CT', date: '2026-03-15', scoreRaw: '78', feedbackNeeds: '擺位需再精準' },
    { ...base, id: 'd2', type: 'DOPS', title: 'DOPS-胸腹部-影像醫學科', instrumentType: 'CT', date: '2026-06-20', scoreRaw: '90', feedbackGood: '擺位正確' },
    { ...base, id: 'd3', type: 'DOPS', title: 'DOPS-學前', instrumentType: '', date: '2026-04-01', scoreRaw: '82' },
    { ...base, id: 'd4', type: 'DOPS', title: 'DOPS-胸腹部-影像醫學科', instrumentType: 'CT', date: '2026-07-01', scoreRaw: '' },
    { ...base, id: 'e1', type: '筆試成績', title: 'CT 學前測驗', instrumentType: 'CT', date: '2026-01-10', scoreRaw: '70' },
    { ...base, id: 'e2', type: '筆試成績', title: 'CT 學前測驗', instrumentType: 'CT', date: '2026-02-10', scoreRaw: '75' },
    { ...base, id: 'e3', type: '筆試成績', title: 'CT 學後測驗', instrumentType: 'CT', date: '2026-06-01', scoreRaw: '88' },
    { ...base, id: 'm1', type: 'Milestone', title: 'Milestone', instrumentType: '', date: '2026-02-01', milestoneLevels: { [run('TARGET_MILESTONES[0]')]: '2', [run('TARGET_MILESTONES[1]')]: '2' } },
    { ...base, id: 'm2', type: 'Milestone', title: 'Milestone', instrumentType: '', date: '2026-08-01', milestoneLevels: { [run('TARGET_MILESTONES[0]')]: '4', [run('TARGET_MILESTONES[1]')]: '3' } },
    { ...base, id: 'c1', type: '輔導紀錄', title: '輔導', instrumentType: '', date: '2026-05-01', studentFeedback: '紀錄內容' }
];
run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: fixture })');

// DOPS: blank score is null (not 0), and the "其他項目" record is still drawn.
// Every station's DOPS parts share one page, in rotation order.
const dopsPage = chartTitled('DOPS 部位細項成績（各站）');
assert.deepEqual(dopsPage.subtitles, ['CT', '未分類儀器']);
assert.ok(!hasChart('DOPS 部位細項成績 - CT'), 'no page per station');
const dopsCT = dopsPage.panel('CT');
assert.deepEqual(Array.from(dopsCT.data.labels), ['胸腹部']);
assert.deepEqual(Array.from(dopsCT.data.datasets.map(ds => ds.data[0])), [78, 90, null]);
assert.equal(dopsCT.data.datasets[0].label, '第 1 次');
assert.deepEqual(Array.from(dopsCT.data.datasets[0].valueLabels[0]), ['78', '03/15']);
const dopsOther = dopsPage.panel('未分類儀器');
assert.deepEqual(Array.from(dopsOther.data.labels), ['其他項目']);
assert.equal(dopsOther.data.datasets[0].data[0], 82);
assert.doesNotMatch(dopsPage.card.innerHTML, /chart-caption|chart-note/);
console.log('PASS: DOPS missing scores, 其他項目, attempt labels, no text under the chart');

// Exam: the latest of two 學前 attempts is used, not whichever happened to overwrite.
const exam = chartTitled('筆試成績：學前 vs 學後');
assert.deepEqual(Array.from(exam.config.data.datasets.map(ds => ds.data[0])), [75, 88]);
assert.deepEqual(Array.from(exam.config.data.datasets[0].valueLabels[0]), ['75', '02/10']);
console.log('PASS: exam pre/post uses latest attempt');

// Milestone: every attempt stays on the radar, newest emphasized, plus a trend line.
const radar = chartTitled('Milestone 核心能力成長');
assert.equal(radar.config.data.datasets.length, 2);
assert.equal(radar.config.data.datasets[0].label, '第 1 次（02/01）');
assert.deepEqual(Array.from(radar.config.data.datasets[0].borderDash), [6, 4]);
assert.equal(radar.config.data.datasets[1].borderWidth, 3);
const trend = chartTitled('Milestone 核心能力歷次趨勢').config;
assert.deepEqual(Array.from(trend.data.labels, label => Array.from(label)),[['第 1 次', '02/01'], ['第 2 次', '08/01']]);
assert.deepEqual(Array.from(trend.data.datasets[0].data), [2, 3.5]);
console.log('PASS: Milestone radar progression and trend line');

// Overview first, then charts, feedback tracking, and text records last.
const cards = nodes.chartGrid.children;
assert.match(cards[0].innerHTML, /評量總覽/);
assert.match(cards[0].innerHTML, /胸腹部.*第 1 次：78 分（03\/15）.*第 2 次：90 分（06\/20）.*\+12/s);
assert.match(cards[0].innerHTML, /輔導紀錄.*文字紀錄/s);
const feedbackIndex = cards.findIndex(card => card.innerHTML.includes('回饋與改善追蹤'));
assert.ok(feedbackIndex > 0);
assert.match(cards[feedbackIndex].innerHTML, /第 1 次（03\/15）.*擺位需再精準.*第 2 次（06\/20）.*擺位正確/s);
assert.match(cards[cards.length - 1].innerHTML, /輔導紀錄｜輔導/);
console.log('PASS: overview, feedback tracking and page order');

// A report may contain only one student.
run(`historyData = [
    { ...fixture[0], id: 'p1', studentName: '甲' },
    { ...fixture[1], id: 'p2', studentName: '乙' }
]; chartSelectionInitialized = false; selectedChartItems.clear(); printAccreditationReport();`);
assert.equal(alerts.length, 1);
assert.match(alerts[0], /包含 2 位學員/);
console.log('PASS: printing is blocked for multiple students');

// CSV export: text that Excel would run as a formula gets a leading apostrophe; numbers stay as they are.
let exportedBlob;
context.Blob = function Blob(parts) { this.parts = parts; };
context.URL = { createObjectURL(blob) { exportedBlob = blob; return 'blob:test'; }, revokeObjectURL() {} };
const originalCreate = document.createElement;
document.createElement = () => ({ ...makeNode(), click() {} });
run(`historyData = [{ ...fixture[0], id: 'x1', feedbackNeeds: '=HYPERLINK("http://x")', feedbackGood: '-1', studentFeedback: '@SUM(A1)' }]; exportPortfolioCSV();`);
document.createElement = originalCreate;
const csvText = exportedBlob.parts[1];
assert.match(csvText, /"'=HYPERLINK\(""http:\/\/x""\)"/);
assert.match(csvText, /"'@SUM\(A1\)"/);
assert.match(csvText, /,"-1",/);
console.log('PASS: CSV export guards against formula injection');

// Real-data cases: Milestones from different rotations are separate series;
// different 實習總評量表 forms on the same day are not 1st/2nd attempts of one item.
configs.length = 0; nodes.chartGrid.children.length = 0;
const M = i => run(`TARGET_MILESTONES[${i}]`);
context.fixture2 = [
    { ...base, id: 'r1', type: 'Milestone', title: 'Milestone', instrumentType: 'Angio', date: '2025-02-12', milestoneLevels: { [M(0)]: '3' } },
    { ...base, id: 'r2', type: 'Milestone', title: 'Milestone', instrumentType: 'MRI', date: '2025-04-18', milestoneLevels: { [M(0)]: '1' } },
    { ...base, id: 'r3', type: 'Milestone', title: 'Milestone', instrumentType: 'MRI', date: '2025-06-13', milestoneLevels: { [M(0)]: '3' } },
    { ...base, id: 't1', type: '實習總評量表', title: '到職訓練評量表-影像醫學科', instrumentType: 'X-ray', date: '2024-07-01', scoreRaw: '100' },
    { ...base, id: 't2', type: '實習總評量表', title: '職前自我評估表-影像醫學科', instrumentType: 'X-ray', date: '2024-07-01', scoreRaw: '73' }
];
run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: fixture2 })');
const titles2 = nodes.chartGrid.children.map(card => card.innerHTML);
const radars = chartTitled('Milestone 核心能力成長（各站）');
assert.deepEqual(radars.subtitles, ['Angio', 'MRI'], 'one radar per station, on one page');
assert.equal(radars.panel('MRI').data.datasets.length, 2);
assert.deepEqual(Array.from(chartTitled('Milestone 核心能力歷次趨勢 - MRI').config.data.datasets[0].data), [1, 3]);
const singles = chartTitled('實習總評量表 評量分數');
assert.deepEqual(Array.from(singles.config.data.datasets[0].data), [100, 73]);
assert.deepEqual(Array.from(singles.config.data.labels), ['到職訓練評量表', '職前自我評估表']);
assert.equal(singles.config.options.indexAxis, 'x');
assert.deepEqual(Array.from(singles.config.data.datasets[0].valueLabels[0]), ['100', '07/01'], 'the date sits with the score');
assert.ok(!titles2.some(html => /-27/.test(html)));
console.log('PASS: Milestone per rotation and 實習總評量表 per form');
assert.equal(run("reportGroupName({ type: '實習總評量表', title: '3-5放射線治療技術學_學生臨床實習學期測驗及評核成績紀錄表' })"), '3-5放射線治療技術學_學生臨床實習學期測驗及評核成績紀錄表');
assert.equal(run("reportGroupName({ type: '實習總評量表', title: '醫事放射實習生總評量表-影像醫學科' })"), '醫事放射實習生總評量表');
console.log('PASS: form names keep numbered prefixes');
assert.equal(run("displayScore('80.83333129882812')"), '80.8');
assert.equal(run("displayScore('85')"), '85');
console.log('PASS: long decimals are rounded for display');
assert.equal(run("reportItemName({ type: 'DOPS', title: 'DOPS-胸腹部-影像醫學科', instrumentType: 'MRI' })"), 'MRI 胸腹部');
assert.equal(run("reportItemName({ type: 'DOPS', title: 'DOPS-學前訓練-影像醫學科', instrumentType: 'CT' })").includes('CT'), true);
console.log('PASS: DOPS table items keep instruments apart');

// Report contents chosen by the user apply to the screen and the printout.
configs.length = 0; nodes.chartGrid.children.length = 0; alerts.length = 0;
run(`reportSections.delete('charts'); reportSections.delete('counseling');
     generateExhibitionDashboard({ refreshSelector: false, reportRecords: fixture });`);
let sectionCards = nodes.chartGrid.children.map(card => card.innerHTML);
assert.ok(!sectionCards.some(html => /<canvas/.test(html)), 'charts should be hidden');
assert.ok(sectionCards.some(html => html.includes('評量總覽')));
assert.ok(sectionCards.some(html => html.includes('回饋與改善追蹤')));
assert.ok(!sectionCards.some(html => html.includes('輔導紀錄｜')));
run(`reportSections.clear(); historyData = fixture.slice(0, 2); chartSelectionInitialized = false; selectedChartItems.clear(); printAccreditationReport();`);
assert.match(alerts[0], /至少勾選一項/);
run(`REPORT_SECTIONS.forEach(key => reportSections.add(key));`);
console.log('PASS: report sections can be left out');

// A single student is selected automatically.
run(`currentStudentFilter = 'all'; historyData = fixture.slice(); updateFilterOptions();`);
assert.equal(run('currentStudentFilter'), '測試學員');
console.log('PASS: single student is selected automatically');

// Header summary and "換下一位學員": the folder picker opens first and data is only replaced after a folder is chosen.
run(`historyData = fixture.slice(); updateFilterOptions();`);
assert.equal(nodes.dataSummary.textContent, '測試學員 · 10 筆');
assert.equal(nodes.dataSummary.hidden, false);
let pickerOpened = 0;
nodes.folderImportInput.click = () => { pickerOpened += 1; };
run('startNextStudent()');
assert.equal(pickerOpened, 1);
assert.equal(nodes.folderImportInput.dataset.replace, '1');
assert.equal(run('historyData.length'), 10, 'data stays until a folder is chosen');
run('openFolderPicker()');
assert.equal(nodes.folderImportInput.dataset.replace, '');
run('resetData()');
assert.equal(nodes.dataSummary.hidden, true);
console.log('PASS: data summary and next-student import');

// Form text fields survive CSV export and import; an older CSV without the column still imports.
const fieldRecord = { ...base, id: 'f1', type: '輔導紀錄', title: '導師與學員雙向溝通紀錄表', date: '2024-07-01',
    scoreRaw: '', studentFeedback: '學員心得', formFields: [{ label: '導師意見', content: '多問多看' }, { label: '訪談記錄', content: '1.教材充足\n2.進度正常' }] };
context.Blob = function Blob(parts) { this.parts = parts; };
let roundBlob;
context.URL = { createObjectURL(blob) { roundBlob = blob; return 'blob:test'; }, revokeObjectURL() {} };
document.createElement = () => ({ ...makeNode(), click() {} });
context.fieldRecord = fieldRecord;
run('historyData = [fieldRecord]; exportPortfolioCSV();');
document.createElement = originalCreate;
const roundCsv = roundBlob.parts[1];
assert.match(roundCsv, /其他文字欄位/);
const reread = run(`analyzeCSV(${JSON.stringify(roundCsv)})`)[0];
assert.deepEqual(Array.from(reread.formFields, f => [f.label, f.content]), [['導師意見', '多問多看'], ['訪談記錄', '1.教材充足\n2.進度正常']]);
const oldCsv = '執行日期,學員姓名,教師/主持人,類型,表單標題,總分\n2024-07-01,測試學員,老師,DOPS,DOPS-胸腹部-影像醫學科,80';
assert.deepEqual(Array.from(run(`analyzeCSV(${JSON.stringify(oldCsv)})`)[0].formFields), []);
console.log('PASS: form text fields round-trip through CSV');

// Cards show every text block; the student name only appears when several students are loaded.
run(`historyData = [fieldRecord, { ...fixture[0], id: 'c2', stationDetails: '一般診斷攝影:85; 品德操守:80' }]; currentStudentFilter = 'all'; currentFilter = 'all'; currentTrainingFilter = 'all'; currentInstrumentFilter = 'all'; renderCards();`);
const cardsHtml = nodes.historyContainer.innerHTML;
assert.match(cardsHtml, /導師意見.*多問多看/s);
assert.match(cardsHtml, /訪談記錄/);
assert.match(cardsHtml, /學員回饋.*學員心得/s);
assert.match(cardsHtml, /各站成績.*一般診斷攝影.*85/s);
assert.doesNotMatch(cardsHtml, /學員：測試學員/);
console.log('PASS: cards show all text fields and station scores');
assert.equal(run(`displayScore('8/8 <span class="x">通過</span>')`), '8/8 通過');
console.log('PASS: markup in scores is stripped for display');

// 歷次對照表: one table per item; CT and MRI parts stay apart; attempts numbered by date.
run(`historyData = fixture.slice(); currentFilter = 'all'; generateCompareTables();`);
const cmpHtml = nodes.compareContainer.innerHTML;
assert.match(cmpHtml, /CT 胸腹部/);
assert.match(cmpHtml, /第 1 次.*2026-03-15.*第 2 次.*2026-06-20/s);
assert.match(cmpHtml, /cmp-delta up">\+12/);
assert.match(cmpHtml, /建議加強.*擺位需再精準/s);
assert.match(cmpHtml, /Milestone/);
console.log('PASS: comparison tables group by item and show change');

// Palette: attempts go from light to dark teal; an instrument keeps its colour; EPA has trends, no radar.
assert.equal(run('attemptColor(0, 3)'), '#a7d8d2');
assert.equal(run('attemptColor(2, 3)'), '#115e59');
assert.equal(run("instrumentColor('MRI')"), run("instrumentColor('MRI')"));
assert.notEqual(run("instrumentColor('CT')"), run("instrumentColor('MRI')"));
configs.length = 0; nodes.chartGrid.children.length = 0;
context.epaFixture = [
    { ...base, id: 'p1', type: 'EPA', title: 'EPA1-電腦斷層', instrumentType: 'CT', date: '2025-01-01', opaScores: { 1: '2A', 2: '2A', 3: '2B' } },
    { ...base, id: 'p2', type: 'EPA', title: 'EPA1-電腦斷層', instrumentType: 'CT', date: '2025-02-01', opaScores: { 1: '3B', 2: '3A', 3: '3C' } },
    { ...base, id: 'p3', type: 'EPA', title: 'EPA4-磁振造影', instrumentType: 'MRI', date: '2025-03-01', opaScores: { 1: '3A', 2: '3A', 3: '3A' } }
];
run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: epaFixture })');
assert.ok(!configs.some(config => config.type === 'radar'));
assert.ok(chartTitled('EPA 信賴等級歷次趨勢 - CT'));
assert.ok(!hasChart('EPA 信賴等級歷次趨勢 - MRI'), 'a single attempt has no trend chart');
const epaSummary = chartTitled('EPA 各儀器最近一次信賴等級').config;
assert.equal(epaSummary.type, 'bar');
assert.equal(epaSummary.data.labels.map(label => label[0]).join(','), 'CT,MRI');
console.log('PASS: report palette and EPA trends');

// One instrument, one EPA: no empty trend chart, the summary chart still shows it.
configs.length = 0; nodes.chartGrid.children.length = 0;
context.singleEpa = [{ ...base, id: 's1', type: 'EPA', title: 'EPA2-一般診斷攝影檢查', instrumentType: 'X-ray', date: '2025-07-31', opaScores: { 1: '2B', 2: '2A', 3: '' } }];
run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: singleEpa })');
assert.ok(!hasChart('EPA 信賴等級歷次趨勢'));
const single = chartTitled('EPA 各儀器最近一次信賴等級').config;
assert.equal(JSON.stringify(single.data.datasets.map(set => set.data[0])), '[3,2]', 'an OPA blank everywhere is left out');
// Radiotherapy EPA with only OPA 1 next to a full EPA: blanks leave no gap and no 未評.
configs.length = 0; nodes.chartGrid.children.length = 0;
context.mixedEpa = [context.singleEpa[0], { ...base, id: 's2', type: 'EPA', title: 'EPA5-放射治療計畫', instrumentType: '放射治療計畫', date: '2025-09-09', opaScores: { 1: '1', 2: '', 3: '' } }];
run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: mixedEpa })');
const mixed = chartTitled('EPA 各儀器最近一次信賴等級');
assert.equal(mixed.config.data.datasets.length, 2);
assert.ok(mixed.config.data.datasets.every(set => set.skipNull));
assert.doesNotMatch(mixed.card?.innerHTML || '', /未評/);
// One instrument with several attempts: the trend chart is enough, no one-bar summary.
configs.length = 0; nodes.chartGrid.children.length = 0;
run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: epaFixture.slice(0, 2) })');
assert.ok(chartTitled('EPA 信賴等級歷次趨勢 - CT'));
assert.ok(!hasChart('EPA 各儀器最近一次信賴等級'));
assert.equal(run(`analyzeCSV('執行日期,學員姓名,類型,表單標題,儀器別\\n"2026-07-31","測試學員","EPA","EPA2-一般診斷攝影檢查-放射診斷","一般攝影"')[0].instrumentType`), 'X-ray');
console.log('PASS: single EPA attempts go to the summary chart; 一般攝影 becomes X-ray');

// The EPA summary is split by department, in rotation order; 放射治療科 is shown as 放射腫瘤科.
configs.length = 0; nodes.chartGrid.children.length = 0;
context.deptEpa = [
    { ...base, id: 'd1', type: 'EPA', title: 'EPA2-一般診斷', trainingType: '影像醫學科', instrumentType: 'X-ray', date: '2026-07-31', opaScores: { 1: '2B', 2: '2A', 3: '2B' } },
    { ...base, id: 'd2', type: 'EPA', title: 'EPA5-血管攝影', trainingType: '影像醫學科', instrumentType: 'Angio', date: '2026-08-28', opaScores: { 1: '2B', 2: '2B', 3: '2B' } },
    { ...base, id: 'd3', type: 'EPA', title: 'EPA5-放射治療計畫', trainingType: '放射治療科', instrumentType: '放射治療計畫', date: '2026-09-09', opaScores: { 1: '1' } },
    { ...base, id: 'd4', type: 'EPA', title: 'EPA1-正子', trainingType: '核子醫學科', instrumentType: 'PET/CT', date: '2026-11-02', opaScores: { 1: '2A', 2: '2A', 3: '2A' } }
];
run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: deptEpa })');
const headings = nodes.chartGrid.children.filter(card => card.className === 'report-dept-heading').map(card => card.innerHTML.match(/<h2>([^<]+)/)[1]);
assert.equal(headings.join(','), '影像醫學科,放射腫瘤科,核子醫學科');
assert.equal(chartTitled('【測試學員・影像醫學科】EPA 各儀器最近一次信賴等級').config.data.labels.map(label => label[0]).join(','), 'X-ray,Angio');
assert.ok(hasChart('【測試學員・放射腫瘤科】EPA 各儀器最近一次信賴等級'));
// 心導管室 belongs to 影像醫學科; a department without charts gets no empty heading.
configs.length = 0; nodes.chartGrid.children.length = 0;
context.deptMixed = [
    { ...base, id: 'm1', type: 'DOPS', title: 'DOPS-學後訓練', trainingType: '影像醫學科', instrumentType: 'X-ray', date: '2026-07-01', scoreRaw: '80' },
    { ...base, id: 'm2', type: 'DOPS', title: 'DOPS-學後訓練', trainingType: '心導管室', instrumentType: '心導管', date: '2026-10-09', scoreRaw: '82' },
    { ...base, id: 'm3', type: '輔導紀錄', title: '導師輔導', trainingType: '核子醫學科', date: '2026-10-12' }
];
run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: deptMixed })');
const mixedHeadings = nodes.chartGrid.children.filter(card => card.className === 'report-dept-heading').map(card => card.innerHTML.match(/<h2>([^<]+)/)[1]);
assert.equal(mixedHeadings.join(','), '影像醫學科', 'no empty 核子醫學科 heading; 心導管室 is not its own section');
assert.ok(!hasChart('心導管室'));
console.log('PASS: report charts split per department');

// DOPS part chart holds parts and 學中 only; 學前／學後 go to the 學前／學後 comparison chart.
configs.length = 0; nodes.chartGrid.children.length = 0;
context.dopsStages = [
    { ...base, id: 'q1', type: 'DOPS', title: 'DOPS-學前訓練-影像醫學科', instrumentType: 'CT', date: '2025-10-01', scoreRaw: '77' },
    { ...base, id: 'q2', type: 'DOPS', title: 'DOPS-胸腹部-影像醫學科', instrumentType: 'CT', date: '2025-10-10', scoreRaw: '81' },
    { ...base, id: 'q3', type: 'DOPS', title: 'DOPS-胸腹部-影像醫學科', instrumentType: 'CT', date: '2025-11-10', scoreRaw: '85' },
    { ...base, id: 'q4', type: 'DOPS', title: 'DOPS-學後訓練-影像醫學科', instrumentType: 'CT', date: '2025-12-30', scoreRaw: '88' },
    { ...base, id: 'q5', type: 'DOPS', title: 'DOPS-學中訓練-影像醫學科', instrumentType: 'Mammo', date: '2026-07-31', scoreRaw: '86' },
    { ...base, id: 'q6', type: 'DOPS', title: 'DOPS-學中訓練-影像醫學科', instrumentType: 'Mammo', date: '2026-08-04', scoreRaw: '86' }
];
run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: dopsStages })');
const partsPage = chartTitled('DOPS 部位細項成績（各站）');
const ctParts = partsPage.panel('CT');
assert.equal(JSON.stringify(ctParts.data.labels.flat()), JSON.stringify(['胸腹部']));
assert.ok(partsPage.panel('Mammo'));
assert.ok(chartTitled('DOPS 學前／學後對比'));
console.log('PASS: DOPS part charts leave out 學前／學後');

// 基礎課程 with many long course names: vertical like every bar chart, no empty slots, names on two lines.
configs.length = 0; nodes.chartGrid.children.length = 0;
const courses = ['醫事放射相關法規', '注射對比劑作業流程', '洗手五時機', '醫病關係與溝通技巧', '對比劑安全', '數位影像儲傳系統', '心理支援（如：後疫情之職場心理韌性/復原力）'];
context.courseFixture = courses.flatMap((name, i) => {
    const one = { ...base, id: `bc${i}`, type: '筆試成績', title: `基礎課程：${name}`, instrumentType: '基礎課程', date: `2025-08-${String(10 + i).padStart(2, '0')}`, scoreRaw: '100' };
    return i < 2 ? [{ ...one, id: `bc${i}a`, date: '2025-07-10', scoreRaw: '80' }, one] : [one];
});
run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: courseFixture })');
const course = chartTitled('基礎課程細項成績').config;
assert.equal(course.options.indexAxis, 'x', 'bar charts are all vertical');
assert.equal(course.options.scales.x.ticks.maxRotation, 0, 'labels stay level');
assert.deepEqual(Array.from(course.data.labels[6]), ['心理支援（如：後疫情之', '職場心理韌性/復原力）'], 'a long name shows whole on two lines');
assert.ok(course.data.datasets.every(ds => ds.skipNull === true));
assert.ok(course.data.labels.some(label => Array.isArray(label) && label.length === 2), 'long names wrap onto two lines');
assert.deepEqual(Array.from(course.data.datasets[0].valueLabels[0]), ['80', '07/10']);
assert.deepEqual(Array.from(run("axisLabel('一般診斷攝影-第一季')")), ['一般診斷攝影-', '第一季'], 'a long name breaks at a natural point');
assert.deepEqual(Array.from(run("axisLabel('頭頸部診斷攝影或治療(DSA)')")), ['頭頸部診斷攝影或治療', '(DSA)']);
assert.equal(run("axisLabel('醫事放射相關法規')"), '醫事放射相關法規', 'a short name stays on one line');
console.log('PASS: basic course chart is vertical with names on two lines');

// Import result: duplicates are listed, the result can stay, and failed e-Portfolio forms can be retried.
const detailsBody = makeNode();
nodes.importDetails = { ...makeNode(), hidden: true, open: false, querySelector: () => detailsBody };
nodes.retryImportButton = { ...makeNode(), hidden: true };
nodes.dismissImportStatus = { ...makeNode(), hidden: true };
nodes.importStatus = makeNode();
run(`historyData = []; selectedChartItems.clear(); chartSelectionInitialized = false;`);
const csvOnce = '執行日期,學員姓名,教師/主持人,類型,表單標題,總分\n2024-07-01,測試學員,老師,DOPS,DOPS-胸腹部-影像醫學科,80';
const dupSummary = run(`(async () => {
    await handleFiles([{ name: 'a.csv', text: async () => ${JSON.stringify(csvOnce)} }], { silent: true });
    return handleFiles([{ name: 'b.csv', text: async () => ${JSON.stringify(csvOnce)} }]);
})()`);
dupSummary.then(summary => {
    assert.equal(summary.duplicates, 1);
    assert.equal(summary.duplicateRecords[0].title, 'DOPS-胸腹部-影像醫學科');
    assert.match(detailsBody.innerHTML, /略過的重複表單（1）.*DOPS-胸腹部-影像醫學科（2024-07-01）/s);
    assert.equal(nodes.importDetails.hidden, false);

    let retried = 0;
    context.retryFn = () => { retried += 1; };
    run(`showImportStatus({ added: 9, duplicates: 0, failedFiles: ['表單 3.html', '表單 7.html'], duplicateRecords: [],
        failedReasons: { '表單 3.html': '讀取逾時（超過 20 秒）' } }, { persist: true, retry: retryFn, retryCount: 2 })`);
    assert.equal(nodes.retryImportButton.hidden, false);
    assert.equal(nodes.retryImportButton.textContent, '重試失敗的 2 張');
    nodes.retryImportButton.onclick();
    assert.equal(retried, 1);
    assert.match(detailsBody.innerHTML, /匯入失敗（2）.*表單 3\.html：讀取逾時/s);
    assert.equal(nodes.dismissImportStatus.hidden, false);
    assert.equal(run('importStatusTimer'), null, 'a kept result has no auto-hide timer');
    console.log('PASS: import details, kept result and retry button');
}).catch(error => { console.error(error); process.exitCode = 1; });

// Trend legends name each series' first and latest value, so lines that overlap can still be told apart.
assert.equal(run("seriesRangeLabel('病人照護核心', [1.8, 3, 4], formatLevel)"), '病人照護核心 L1.8 → L4');
assert.equal(run("seriesRangeLabel('OPA 1', [null, 4], formatOpa)"), 'OPA 1 3a');
console.log('PASS: trend legends show first and latest values');

// Trend charts use an aligned table legend (name | first → latest) instead of the wrapping canvas legend.
configs.length = 0; nodes.chartGrid.children.length = 0;
run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: fixture })');
const msTrend = chartTitled('Milestone 核心能力歷次趨勢');
assert.equal(msTrend.config.options.plugins.legend.display, false);
assert.match(msTrend.card.innerHTML, /class="chart-legend".*醫學影像知識<\/th>\s*<td>L2 → L3.5<\/td>/s);
console.log('PASS: trend charts use an aligned table legend');

// Mini-CEX / CbD: one chart per type with every item, items assessed once included.
configs.length = 0; nodes.chartGrid.children.length = 0;
context.skills = [
    { ...base, id: 's1', type: 'CbD', title: 'CbD-病例一-影像醫學科', instrumentType: 'CT', date: '2026-01-05', scoreRaw: '80' },
    { ...base, id: 's2', type: 'CbD', title: 'CbD-病例一-影像醫學科', instrumentType: 'CT', date: '2026-02-05', scoreRaw: '88' },
    { ...base, id: 's3', type: 'CbD', title: 'CbD-病例二-影像醫學科', instrumentType: 'MRI', date: '2026-03-05', scoreRaw: '55' },
    { ...base, id: 's4', type: 'Mini-CEX', title: 'Mini-CEX-溝通-影像醫學科', instrumentType: 'CT', date: '2026-01-06', scoreRaw: '85' }
];
run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: skills })');
const skillTitles = nodes.chartGrid.children.map(card => card.innerHTML).filter(html => html.includes('<canvas'));
assert.equal(skillTitles.filter(html => html.includes('CbD')).length, 1, 'one CbD page');
assert.equal(skillTitles.filter(html => html.includes('Mini-CEX')).length, 1, 'one Mini-CEX page');
assert.ok(!skillTitles.some(html => /成長曲線|細項成績對照|CbD 評量分數/.test(html)));
const cbd = chartTitled('CbD 細項成績').config;
assert.equal(cbd.data.labels.length, 2, 'the item assessed once is on the same chart');
assert.equal(cbd.options.scales.y.min, 50, 'the axis starts low enough for a score under 60');
console.log('PASS: Mini-CEX and CbD each on one chart');

// Text records of the same form share one page, in date order.
configs.length = 0; nodes.chartGrid.children.length = 0;
context.texts = [
    { ...base, id: 'w1', type: '單站評量', title: '全人照護教育紀錄表', date: '2026-01-10', teacherName: '老師甲', studentFeedback: '第一份內容' },
    { ...base, id: 'w2', type: '單站評量', title: '全人照護教育紀錄表', date: '2026-03-10', teacherName: '老師乙', studentFeedback: '第二份內容' },
    { ...base, id: 'w3', type: '單站評量', title: '心得報告', date: '2026-02-10', studentFeedback: '心得' }
];
run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: texts })');
const textPages = nodes.chartGrid.children.filter(card => /record-summary/.test(card.className) && !/report-page/.test(card.className));
assert.equal(textPages.length, 2, 'one page per form');
const holistic = textPages.find(card => card.innerHTML.includes('全人照護教育紀錄表'));
assert.match(holistic.innerHTML, /全人照護教育紀錄表（2 份）/);
assert.match(holistic.innerHTML, /第 1 份 · 2026-01-10 · 老師甲.*第一份內容.*第 2 份 · 2026-03-10 · 老師乙.*第二份內容/s);
assert.ok(textPages.some(card => /單站評量｜心得報告<\/h3>/.test(card.innerHTML)), 'a single form keeps its own page');
// Forms exported without written content are listed as one table.
configs.length = 0; nodes.chartGrid.children.length = 0;
context.bare = [
    { ...base, id: 'b1', type: '單站評量', title: '全人照護教育紀錄表', date: '2026-01-10', teacherName: '老師甲', trainingType: '影像醫學科' },
    { ...base, id: 'b2', type: '單站評量', title: '全人照護教育紀錄表', date: '2026-03-10', teacherName: '老師乙', trainingType: '影像醫學科' }
];
run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: bare })');
const barePage = nodes.chartGrid.children.find(card => card.innerHTML.includes('全人照護教育紀錄表（2 份）'));
assert.match(barePage.innerHTML, /record-group-table.*<td>第 1 份<\/td><td>2026-01-10<\/td><td>老師甲<\/td><td>影像醫學科<\/td>.*<td>第 2 份<\/td>/s);
assert.match(barePage.innerHTML, /沒有這些表單的文字內容/);
console.log('PASS: text records grouped by form');
