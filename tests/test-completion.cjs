// Anonymous fixtures: missing student feedback, cumulative forms and CSV continuation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const nodes = {};
const makeNode = () => ({ innerHTML: '', textContent: '', children: [], dataset: {},
    classList: { add() {}, remove() {} }, setAttribute() {}, addEventListener() {},
    querySelectorAll() { return []; }, appendChild() {}, click() {} });
const document = { getElementById(id) { return nodes[id] ||= makeNode(); },
    createElement: makeNode, querySelectorAll() { return []; } };
let exportedBlob;
const context = vm.createContext({ document, console, window: {}, Blob,
    URL: { createObjectURL(blob) { exportedBlob = blob; return 'blob:fixture'; }, revokeObjectURL() {} },
    setTimeout() {}, alert() {} });
for (const file of ['import.js', 'relay.js', 'app.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
const run = code => vm.runInContext(code, context);

// A scored skills form must still appear when its student's own feedback is empty.
for (const type of ['DOPS', 'Mini-CEX', 'CbD']) {
    context.record = { type, title: `${type}-學後`, scoreRaw: '88', studentFeedback: ' \n ' };
    assert.equal(run('isPendingRecord(record)'), true, `${type}: a score alone is not complete`);
    assert.equal(run('pendingReasons(record).join()'), '學生回饋未填');
    context.record.studentFeedback = '下次會先確認擺位';
    assert.equal(run('isPendingRecord(record)'), false);
}

// Alternate student feedback labels count, while a teacher's interview does not.
for (const label of ['受評者回饋意見', '學生－回饋意見：', '學員-心得回饋意見']) {
    context.record = { type: 'DOPS', title: 'DOPS-胸腹部', scoreRaw: '88',
        formFields: [{ label, content: '已檢討操作流程' }] };
    assert.equal(run('isPendingRecord(record)'), false, label);
}
context.record = { type: 'DOPS', title: 'DOPS-胸腹部', scoreRaw: '88',
    formFields: [{ label: '訪談記錄：學員是否有相關需補充，可於回饋欄中記錄', content: '操作熟練' },
        { label: '教師回饋意見', content: '表現良好' }] };
assert.equal(run('isPendingRecord(record)'), true, 'teacher text cannot replace student feedback');
context.record.studentFeedback = '無';
assert.equal(run('isPendingRecord(record)'), false, 'an explicit answer is not an empty field');

// HTML's keyword extraction may shorten a teacher label; use original labels before deduplication.
run(`
const htmlBase = { type:'DOPS', title:'DOPS-胸腹部', date:'2026-01-01', scoreRaw:'88',
    studentName:'甲', department:'影像醫學科', instrument:'CT', stationScores:[] };
const interviewOnly = htmlFormReader.toRecord({ ...htmlBase,
    feedbacks:[{label:'學員回饋', content:'老師訪談內容'}],
    formFields:[{label:'訪談記錄：學員回饋', content:'老師訪談內容'}] });
const sharedText = htmlFormReader.toRecord({ ...htmlBase,
    feedbacks:[{label:'表現良好項目', content:'持續練習'}],
    formFields:[{label:'表現良好項目',content:'持續練習'}, {label:'學生回饋意見',content:'持續練習'}] });
`);
assert.equal(run('isPendingRecord(interviewOnly)'), true, 'shortened teacher label is not student feedback');
assert.equal(run('interviewOnly.formFields[0].content'), '老師訪談內容', 'teacher interview remains visible');
assert.equal(run('isPendingRecord(sharedText)'), false, 'same-text deduplication must not lose student feedback');
assert.equal(run('sharedText.studentFeedback'), '持續練習');

for (const type of ['輔導紀錄', '單站評量', '問卷調查', '筆試成績', '基礎課程']) {
    context.record = { type, title: '一般表單', scoreRaw: '88', studentFeedback: '' };
    assert.equal(run('isPendingRecord(record)'), false, `${type}: student feedback is not required`);
}
for (const [type, fields] of [
    ['EPA', { opaScores: { 1: '2b', 2: '', 3: '' } }],
    ['Milestone', { milestoneLevels: { '一、醫學影像及放射科學知識 1': '2' } }]
]) {
    context.record = { type, title: type, ...fields };
    assert.equal(run('isPendingRecord(record)'), false, `${type}: partial levels retain the existing rule`);
    context.record.opaScores = {};
    context.record.milestoneLevels = {};
    assert.equal(run('isPendingRecord(record)'), true, `${type}: all empty is incomplete`);
}

// All departments' cumulative forms remain visible, without inflating the completion count.
for (const title of ['2.5 學期測驗及實務操作評核成績紀錄表', '2.6 成績總評量表',
    '3-5 放射治療學期測驗', '3-6 放射治療成績總評量表',
    '4.5 核子醫學學期測驗', '4.6 核子醫學成績總評量表']) {
    context.record = { id: 'cumulative', type: '實習總評量表', title, date: '2026-01-01',
        scoreRaw: '', stationDetails: '站一:88; 站二:0; 站三:' };
    assert.equal(run('isPendingRecord(record)'), false, title);
    const card = run('recordCardHtml(record, false)');
    assert.match(card, /累計表：尚有未評項目/);
    assert.match(card, /2\/3 站未評/, 'empty station values must remain visible');
    context.record.scoreRaw = '88';
    context.record.stationDetails = '站一:88; 站二:90';
    assert.doesNotMatch(run('recordCardHtml(record, false)'), /累計表：尚有未評項目/);
}

context.record = { id: 'skill', type: 'DOPS', title: 'DOPS-胸腹部', date: '2026-01-01',
    scoreRaw: '', studentFeedback: '', stationDetails: '站一:0' };
assert.equal(run('pendingReasons(record).join()'), '總分未評,1/1 站未評,學生回饋未填');
assert.match(run('recordCardHtml(record, false)'), /學生回饋未填/);
assert.match(run("compareGroupHtml('DOPS', '胸腹部', [record], 'fixture')"), /學生回饋未填/);

run(`historyData = [record,
    { id:'complete', type:'DOPS', title:'DOPS-胸腹部', date:'2026-01-02', scoreRaw:'88', studentFeedback:'已檢討' },
    { id:'cumulative', type:'實習總評量表', title:'3-6 成績總評量表', date:'2026-01-02', scoreRaw:'0' }];
    pendingOnly = true; currentViewMode = () => 'card';`);
assert.equal(run('getFilteredData().map(r => r.id).join()'), 'skill');
run("updatePendingButton('card')");
assert.equal(nodes.pendingFilterCount.textContent, '1', 'one record with three reasons counts once');
run("currentViewMode = () => 'chart'");
assert.equal(run('getFilteredData().length'), 3, 'reports retain all records');

// Real export -> parser -> completion rule, including a feedback alias in other text fields.
run(`historyData = [record, { id:'alias', type:'CbD', title:'CbD-胸腹部', date:'2026-01-02',
    scoreRaw:'88', formFields:[{label:'受評者回饋意見', content:'下次先檢查影像'}] }];
    exportPortfolioCSV();`);
module.exports = (async () => {
    context.exportedCSV = await exportedBlob.text();
    assert.equal(run('analyzeCSV(exportedCSV).filter(isPendingRecord).length'), 1);
    assert.equal(run('analyzeCSV(exportedCSV)[1].formFields[0].content'), '下次先檢查影像');
    console.log('PASS: completion reasons, feedback aliases, cumulative forms, filter counts and CSV round-trip');
})();
