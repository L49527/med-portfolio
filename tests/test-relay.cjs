const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const nodes = {};
const makeNode = () => ({innerHTML:'',textContent:'',value:'all',hidden:false,dataset:{},
    classList:{add(){},remove(){},contains(){return false;}},setAttribute(){},addEventListener(){},
    querySelector(){return null;},querySelectorAll(){return [];},appendChild(){}});
const context = vm.createContext({document:{getElementById(id){return nodes[id] ||= makeNode();},
    createElement:makeNode,querySelectorAll(){return [];}},window:{},console,
    setTimeout(){return 1;},clearTimeout(){},alert(){}});
for(const file of ['import.js','relay.js','app.js']) {
    const p=path.join(__dirname,'..',file);
    if(fs.existsSync(p)) vm.runInContext(fs.readFileSync(p,'utf8'),context,{filename:file});
}
const run = code => vm.runInContext(code,context);
run(`const base={id:'old',studentName:'甲',date:'2026-11-23',type:'DOPS',
    title:'DOPS-學後訓練-影像醫學科',teacherName:'老師',instrumentType:'Mammo',
    trainingType:'影像醫學科',scoreRaw:'70',studentFeedback:'',formFields:[]};`);
assert.equal(run("getRelayIdentityKey(base) === getRelayIdentityKey({...base,instrumentType:'BMD'})"),true);
assert.equal(run("getRelayIdentityKey(base) === getRelayIdentityKey({...base,studentName:'乙'})"),false);
assert.equal(run("getRelayIdentityKey({...base,teacherName:'未註明'})"),null,'a missing teacher is not a reliable identity');
assert.equal(run("getRelayIdentityKey({...base,title:'未定義表單'})"),null);
assert.equal(run("compareRelayRecords({...base,trainingProgram:'',trainingType:'未分類'}, {...base,trainingProgram:'PGY',trainingType:'影像醫學科'}).fills.length"),2);
assert.equal(run("compareRelayRecords(base,{...base,instrumentType:'BMD'}).conflicts.length"),0);
assert.equal(run("compareRelayRecords(base,{...base,studentFeedback:'已檢討'}).fills.length"),1);
assert.equal(run("compareRelayRecords({...base,studentFeedback:'已檢討'},base).fills.length"),0);
assert.equal(run("compareRelayRecords({...base,studentFeedback:'舊回答'},{...base,studentFeedback:'新回答'}).conflicts.length"),1);
assert.equal(run("compareRelayRecords({...base,scoreRaw:'0'},{...base,scoreRaw:'80.0'}).fills.length"),1);
run(`const stationOld={...base,stationDetails:'站一:80; 站二:0'};
const stationNew={...base,stationDetails:'站一:80.0; 站二:90'};
const stationMerge=applyRelayChanges(stationOld,compareRelayRecords(stationOld,stationNew).fills);`);
assert.match(run('stationMerge.stationDetails'),/站二:90/);
assert.equal(run('compareRelayRecords(stationOld,stationNew).conflicts.length'),0);
run(`const examOld={...base,title:'2.5 學期測驗成績紀錄表',scoreRaw:'80',stationDetails:'站一:80; 站二:0'};
const examNew={...examOld,scoreRaw:'90',stationDetails:'站一:0; 站二:90'};
const examDifference=compareRelayRecords(examOld,examNew);
const examMerged=applyRelayChanges(examOld,examDifference.fills);`);
assert.equal(run('examDifference.conflicts.length'),0,'derived station averages are not raw score conflicts');
assert.equal(run('examMerged.scoreRaw'),'85.0','merged stations determine the displayed and exported average');
assert.equal(run("compareRelayRecords({...base,studentFeedback:'',formFields:[{label:'受評者回饋意見',content:'已檢討'}]}, {...base,studentFeedback:'已檢討'}).fills.length"),0);
assert.equal(run("compareRelayRecords({...base,studentFeedback:'',formFields:[{label:'受評者回饋意見',content:'已檢討'}]}, {...base,studentFeedback:'已檢討'}).conflicts.length"),0);

run('switchView=function(){}; updateFilterOptions=function(){};');
const headers=['執行日期','學員姓名','教師/主持人','類型','科別','表單標題','總分','學員回饋意見','儀器別','其他文字欄位'];
const csv = rows => [headers,...rows].map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\n');
const row=(feedback='',score='70',instrument='Mammo',student='甲',title='DOPS-學後訓練-影像醫學科')=>['2026-11-23',student,'老師','DOPS','影像醫學科',title,score,feedback,instrument,''];
async function load(rows){context.files=[{name:'fixture.csv',async text(){return csv(rows);}}];return run('handleFiles(files)');}
module.exports=(async()=>{
    await load([row()]);
    const id=run('historyData[0].id');
    run('selectedChartItems.clear()');
    let summary=await load([row('已檢討','70','BMD')]);
    assert.equal(summary.updated,1);
    assert.equal(run('historyData.length'),1);
    assert.equal(run('historyData[0].id'),id);
    assert.equal(run('selectedChartItems.size'),0,'updating does not reselect an excluded report record');
    assert.equal(run('isPendingRecord(historyData[0])'),false);
    summary=await load([row()]);
    assert.equal(run('historyData[0].studentFeedback'),'已檢討','older empty data cannot erase a response');
    assert.equal(summary.added,0);
    summary=await load([row('修改回答','80')]);
    assert.equal(summary.conflicts,1);
    assert.equal(run('historyData.length'),1,'conflicting incoming content is held, not duplicated');
    assert.match(nodes.relayConflicts.innerHTML,/修改回答/);
    assert.equal(run('historyData[0].scoreRaw'),'70');
    run("applyRelayConflict(pendingRelayConflicts[0].id,'merge',{scoreRaw:'incoming',studentFeedback:'existing'})");
    assert.equal(run('historyData[0].scoreRaw'),'80');
    assert.equal(run('historyData[0].studentFeedback'),'已檢討');
    assert.equal(run('pendingRelayConflicts.length'),0);
    await load([row('另一位','90','CT','乙')]);
    assert.equal(run('historyData.length'),2,'different students never merge');
    await load([row('已檢討','80','BMD')]);
    assert.equal(run('historyData.length'),2,'records absent from incoming are retained');

    run('historyData=[];pendingRelayConflicts=[];selectedChartItems.clear();chartSelectionInitialized=false;');
    await load([row('回答一','70','CT'),row('回答二','80','MRI')]);
    summary=await load([row('回答二','80','MRI')]);
    assert.equal(summary.conflicts,0);
    summary=await load([row('回答二','85','MRI')]);
    assert.equal(summary.conflicts,1,'instrument disambiguates before field conflicts are shown');
    assert.equal(run('pendingRelayConflicts[0].candidateIds.length'),1);
    run("applyRelayConflict(pendingRelayConflicts[0].id,'keep')");
    summary=await load([row('新回答','90','Echo')]);
    assert.equal(summary.conflicts,1,'unresolved identity requires a target choice');
    assert.equal(run('pendingRelayConflicts[0].candidateIds.length'),2);
    const saved=run('historyData.map(r=>r.scoreRaw).join()');
    run("applyRelayConflict(pendingRelayConflicts[0].id,'merge',{scoreRaw:'incoming'})");
    assert.equal(run('historyData.map(r=>r.scoreRaw).join()'),saved,'no implicit choice among multiple targets');
    run("applyRelayConflict(pendingRelayConflicts[0].id,'separate')");
    assert.equal(run('historyData.length'),3);
    assert.equal(run('pendingRelayConflicts.length'),0);

    // A held conflict must not change the old record before skip/separate/merge is selected.
    run('historyData=[];pendingRelayConflicts=[];selectedChartItems.clear();chartSelectionInitialized=false;');
    await load([row()]);
    await load([row('新增回答','80')]);
    assert.equal(run('historyData[0].studentFeedback'),'','fills are held when any field conflicts');
    run("applyRelayConflict(pendingRelayConflicts[0].id,'keep')");
    assert.equal(run('historyData[0].studentFeedback'),'','skip preserves the entire original');
    await load([row('新增回答','80')]);
    run("applyRelayConflict(pendingRelayConflicts[0].id,'separate')");
    assert.equal(run('historyData[0].studentFeedback'),'','separate does not backfill the original');
    assert.equal(run('historyData[1].studentFeedback'),'新增回答');

    // Instrument changes do not make two incoming rows safe to merge into one unique old record.
    run('historyData=[];pendingRelayConflicts=[];selectedChartItems.clear();chartSelectionInitialized=false;');
    await load([row()]);
    await load([row('回答甲','70','CT'),row('回答乙','70','MRI')]);
    assert.equal(run('historyData[0].studentFeedback'),'');
    assert.equal(run('pendingRelayConflicts.length'),2);

    // Choices on a second conflict survive resolving the first; deleting a target leaves a selector.
    run('historyData=[];pendingRelayConflicts=[];selectedChartItems.clear();chartSelectionInitialized=false;');
    await load([row('舊回答','70')]);
    await load([row('新回答一','80')]);
    await load([row('新回答二','90')]);
    run("chooseRelayField(pendingRelayConflicts[1].id,0,'incoming')");
    run("applyRelayConflict(pendingRelayConflicts[0].id,'keep')");
    assert.match(nodes.relayConflicts.innerHTML, /value="incoming" selected/);
    run("applyRelayConflict(pendingRelayConflicts[0].id,'merge')");
    assert.equal(run('historyData[0].scoreRaw'),'90');
    assert.equal(run('historyData[0].studentFeedback'),'舊回答');
    run('historyData=[];pendingRelayConflicts=[];selectedChartItems.clear();chartSelectionInitialized=false;');
    await load([row('一','70','CT'),row('二','80','MRI')]);
    await load([row('三','90','Echo')]);
    run('historyData.shift();renderRelayConflicts();');
    assert.match(nodes.relayConflicts.innerHTML,/請選擇原紀錄/,'remaining candidate is still selectable');
    run('chooseRelayTarget(pendingRelayConflicts[0].id,historyData[0].id);');
    assert.equal(run('pendingRelayConflicts[0].targetId === historyData[0].id'),true);
    console.log('PASS: relay fills, reverse import, identity, derived fields, station updates, conflicts and selection');
})();
