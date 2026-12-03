const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const nodes = {};
const makeNode = () => ({ innerHTML: '', children: [], dataset: {}, classList: { add() {}, remove() {} }, addEventListener() {}, querySelectorAll() { return this.children; }, appendChild(node) { this.children.push(node); } });
const document = { getElementById(id) { return nodes[id] ||= makeNode(); }, createElement: makeNode, querySelectorAll() { return []; } };
const context = vm.createContext({ document, console, window: {}, setTimeout, alert() {} });
for (const file of ['import.js', 'relay.js', 'app.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
vm.runInContext(`
const samples = [
 {id:'a',type:'實習總評量表',title:'總評量',date:'2024-07-01',studentName:'甲',scoreRaw:'85',studentFeedback:'原文'},
 {id:'b',type:'輔導紀錄',title:'輔導',date:'2025-12-29',studentName:'乙',studentFeedback:'<img src=x onerror=alert(1)>\\n第二行'},
 {id:'c',type:'單站評量',title:'單站',date:'2025-11-01',studentName:'乙',scoreRaw:''}
];
const metadata = getReportMetadata(samples);
const subset = getReportMetadata([samples[1]]);
samples.forEach(createRecordSummary);
`, context);
assert.equal(vm.runInContext('metadata.period', context), '2024-07-01 至 2025-12-29');
assert.equal(vm.runInContext('subset.studentNames', context), '乙');
assert.equal(vm.runInContext('subset.count', context), 1);
assert.equal(vm.runInContext('subset.period', context), '2025-12-29 至 2025-12-29');
assert.equal(nodes.chartGrid.children.length, 3);
assert.match(nodes.chartGrid.children[0].innerHTML, /85/);
assert.match(nodes.chartGrid.children[1].innerHTML, /&lt;img/);
assert.doesNotMatch(nodes.chartGrid.children[1].innerHTML, /<img/);
assert.match(nodes.chartGrid.children[2].innerHTML, /pending-badge[^]*未評/);
assert.equal(vm.runInContext("getReportMetadata([{date:'1900-01-01',studentName:'甲'}]).period",context), '未提供');
console.log('PASS: report dates, selected-person scope, record summaries, missing result, escaped text');

const parsedEmpty = vm.runInContext(`analyzeCSV('執行日期,學員姓名,類型,總分,各站成績\\n"2025-12-29","測試學員","單站評量","",""')`, context);
assert.equal(parsedEmpty[0].scoreRaw, '');
assert.equal(parsedEmpty[0].stationDetails, '');
const escapedQuote = vm.runInContext(`analyzeCSV('執行日期,學員姓名,類型,學員回饋意見\\n"2025-12-29","測試學員","輔導紀錄","回饋：""保留引號"""')`, context);
assert.equal(escapedQuote[0].studentFeedback, '回饋："保留引號"');
console.log('PASS: CSV quoted empty fields and escaped quotes');

vm.runInContext(`
const trainingRecords = readPortfolioFile(
    '執行日期,學員姓名,類型,訓練類別\\n2025-01-01,甲,單站評量,醫事放射ＵＧＹ\\n2025-01-02,乙,單站評量,醫事放射PGY',
    'records.csv'
);
const trainingTitles = [
    getReportMetadata([trainingRecords[0]]).title,
    getReportMetadata([trainingRecords[1]]).title,
    getReportMetadata(trainingRecords).title,
    getReportMetadata([trainingRecords[0], samples[0]]).title,
    getReportMetadata(samples).title
];
`, context);
assert.deepEqual(Array.from(vm.runInContext('trainingTitles', context)), [
    '醫事放射UGY成果展示報告',
    '醫事放射師PGY成果展示報告',
    '醫事放射UGY／PGY成果展示報告',
    '醫事放射成果展示報告',
    '醫事放射成果展示報告'
]);
console.log('PASS: report titles for UGY, PGY, mixed, and unclassified records');

// Unscored stations, bone density vs mammography, radiotherapy EPA labels.
{
    const H = '執行日期,學員姓名,類型,表單標題,總分,儀器別,各站成績,建議加強項目';
    const csv = [H,
        '"2026-01-05","測試學員","實習總評量表","2.5醫學影像技術學_學生臨床實習學期測驗及實務操作評核成績紀錄表","18.3","X-ray","討論(1):84.3; 討論(2):80; 討論(3):0; 筆試:0",""',
        '"2026-02-01","測試學員","Mini-CEX","mini-CEX-學前測驗","80","Mammo","","骨密不一定是痛那裡做那裡"',
        '"2026-02-02","測試學員","DOPS","DOPS-學後訓練","82","Mammo","",""',
        '"2026-02-03","測試學員","EPA","EPA3-遠隔放射治療-評量表單(放射治療)","","Mammo","",""',
        '"2026-02-04","另一學員","DOPS","DOPS-學後訓練","82","Mammo","","乳房攝影擺位"',
        '"2026-02-05","另一學員","DOPS","DOPS-學中訓練","82","Mammo","",""'
    ].join('\n');
    const rows = vm.runInContext(`analyzeCSV(${JSON.stringify(csv)})`, context);
    assert.equal(rows[0].scoreRaw, '82.2');
    assert.equal(rows[1].instrumentType, 'BMD');
    assert.equal(rows[2].instrumentType, 'BMD');
    assert.equal(rows[3].instrumentType, '放射治療');
    assert.equal(rows[4].instrumentType, 'Mammo');
    assert.equal(rows[5].instrumentType, 'Mammo');
    assert.equal(vm.runInContext("scoreOrNull('0')", context), null);
    assert.equal(vm.runInContext("isPendingValue('未評') && isPendingValue('0') && !isPendingValue('80')", context), true);
    const card = vm.runInContext(`stationRows({stationDetails:'1.法規:未評; 2.輻射:85'})`, context);
    assert.match(card, /1\/2 站未評/);
    assert.match(card, /class="is-pending"[^]*pending-badge/);
    console.log('PASS: unscored stations excluded, pending badges, BMD split, radiotherapy EPA');
}

// Case logs, care records and reflection reports have no score: no 未評 badge on them.
assert.equal(vm.runInContext("recordScoreHtml({type:'單站評量',title:'案例數Case Log_UGY磁振造影檢查',scoreRaw:''})", context), '');
assert.equal(vm.runInContext("recordScoreHtml({type:'單站評量',title:'全人照護教育紀錄表',scoreRaw:''})", context), '');
assert.match(vm.runInContext("recordScoreHtml({type:'單站評量',title:'2.1醫學影像技術學_學生臨床實習項目及實習成效評量(2.1.6 磁振造影與品保)',scoreRaw:'0'})", context), /未評/);
console.log('PASS: scoreless forms are not marked 未評');

// 只看未完成: cumulative forms are excluded; a fully completed skill includes student feedback.
vm.runInContext(`
historyData = [
  {id:'u1',type:'單站評量',title:'2.1.6 磁振造影與品保',scoreRaw:'0',studentName:'甲'},
  {id:'u2',type:'實習總評量表',title:'2.5 學期測驗',scoreRaw:'82.2',stationDetails:'討論(1):84.3; 筆試:0',studentName:'甲'},
  {id:'u3',type:'單站評量',title:'案例數Case Log_UGY磁振造影檢查',scoreRaw:'',studentName:'甲'},
  {id:'u4',type:'EPA',title:'EPA5-放射治療計畫',opaScores:{1:'1',2:'',3:''},studentName:'甲'},
  {id:'u5',type:'DOPS',title:'DOPS-學後',scoreRaw:'82',studentFeedback:'已檢討操作流程',studentName:'甲'},
  {id:'u6',type:'EPA',title:'EPA2-一般診斷',opaScores:{1:'',2:'',3:''},studentName:'甲'}
];
pendingOnly = true;
`, context);
assert.equal(vm.runInContext("pendingReasons(historyData[0]).join()", context), '總分未評');
assert.equal(vm.runInContext("pendingReasons(historyData[1]).join()", context), '');
assert.equal(vm.runInContext("unscoredReasons(historyData[1]).join()", context), '1/2 站未評');
assert.equal(vm.runInContext("historyData.filter(isPendingRecord).map(r => r.id).join()", context), 'u1,u6');
vm.runInContext("currentViewMode = () => 'card'", context);
assert.equal(vm.runInContext("getFilteredData().length", context), 2);
vm.runInContext("currentViewMode = () => 'chart'", context);
assert.equal(vm.runInContext("getFilteredData().length", context), 6, 'the report ignores 只看未完成');
vm.runInContext("pendingOnly = false; historyData = []", context);
console.log('PASS: 只看未完成 excludes cumulative forms, blank OPA 2/3 and case logs');

// PGY interdisciplinary learning record has no score.
vm.runInContext("pendingOnly = false", context);
assert.equal(vm.runInContext("recordScoreHtml({type:'單站評量',title:'跨領域課程訓練學習紀錄表_醫事放射師',scoreRaw:''})", context), '');
assert.equal(vm.runInContext("isPendingRecord({type:'單站評量',title:'跨領域課程訓練學習紀錄表_醫事放射師',scoreRaw:''})", context), false);
console.log('PASS: interdisciplinary learning records are not marked 未評');

// Radiotherapy forms are grouped by instrument, not by the hospital/department prefix of the title.
assert.equal(vm.runInContext("reportGroupName({type:'Mini-CEX',title:'輔大醫院放射腫瘤科_迷你臨床演練評估表(mini-CEX)',instrumentType:'放射治療'})", context), '放射治療');
assert.notEqual(vm.runInContext("getSmartGroupName({type:'EPA',title:'EPA9-測試',instrumentType:'放射治療'})", context), '放射治療', 'EPA keeps ignoring the exporter default');
console.log('PASS: radiotherapy forms grouped as 放射治療');

// A reflection report that does carry a score still shows it.
assert.match(vm.runInContext("recordScoreHtml({type:'單站評量',title:'心得報告-核子醫學科',scoreRaw:'90'})", context), /90/);
console.log('PASS: scoreless-type forms still show a real score');

// DOPS 學前／學後 forms are a training-stage group (not a body part named after the instrument); 學中 sits beside the parts.
assert.equal(vm.runInContext("getSmartGroupName({type:'DOPS',title:'DOPS-學前訓練-影像醫學科',instrumentType:'一般診斷攝影-第一季'})", context), '學前／學後');
assert.equal(vm.runInContext("getSmartGroupName({type:'DOPS',title:'DOPS-學中訓練-影像醫學科',instrumentType:'Mammo'})", context), '學中');
assert.equal(vm.runInContext("getSmartGroupName({type:'DOPS',title:'DOPS-胸腹部-影像醫學科',instrumentType:'CT'})", context), '胸腹部');
assert.equal(vm.runInContext("reportItemName({type:'DOPS',title:'DOPS-學後訓練-影像醫學科',instrumentType:'CT'})", context), 'CT 學前／學後');
assert.notEqual(vm.runInContext("getSmartGroupName({title:'DOPS-學前訓練-影像醫學科'})", context), '學前／學後', 'instrument guessing is unchanged');
console.log('PASS: DOPS stage forms grouped as 學前／學後 and 學中');
