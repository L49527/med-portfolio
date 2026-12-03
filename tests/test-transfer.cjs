// Cross-tab hand-off: the bookmark's new tab gives e-Portfolio forms to the tab that already holds data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { webcrypto } = require('node:crypto');

function makeTab() {
    const nodes = {};
    const makeNode = () => ({innerHTML:'',textContent:'',value:'all',hidden:false,dataset:{},
        classList:{add(){},remove(){},contains(){return false;}},setAttribute(){},addEventListener(){},
        querySelector(){return null;},querySelectorAll(){return [];},appendChild(){}});
    const context = vm.createContext({document:{getElementById(id){return nodes[id] ||= makeNode();},
        createElement:makeNode,querySelectorAll(){return [];}},window:{},console,crypto:webcrypto,
        setTimeout,clearTimeout,alert(){}});
    for (const file of ['import.js','relay.js','app.js']) {
        vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),context,{filename:file});
    }
    vm.runInContext('class File { constructor(parts, name) { this.name = name; } }', context);
    return { context, nodes, run: code => vm.runInContext(code, context) };
}

// A BroadcastChannel stand-in: delivers to every other member, asynchronously, cloned into its realm.
function makeHub() {
    const members = [];
    const clone = (data, context) => {
        const copy = JSON.parse(JSON.stringify({ ...data, files: undefined }));
        if (Array.isArray(data.files)) copy.files = data.files.map(file => file?.constructor?.name === 'File'
            ? vm.runInContext(`new File([], ${JSON.stringify(file.name)})`, context) : { ...file });
        return copy;
    };
    return {
        join(tab) {
            const listeners = new Set();
            const channel = {
                addEventListener(type, listener) { listeners.add(listener); },
                removeEventListener(type, listener) { listeners.delete(listener); },
                postMessage(data) {
                    for (const member of members) {
                        if (member.channel === channel) continue;
                        setImmediate(() => {
                            const cloned = clone(data, member.tab.context);
                            for (const listener of [...member.listeners]) listener({ data: cloned });
                        });
                    }
                }
            };
            members.push({ channel, listeners, tab });
            return channel;
        }
    };
}

module.exports = (async () => {
    const hub = makeHub();
    const holder = makeTab();     // the tab where the user loaded a CSV
    const empty = makeTab();      // another open copy with nothing loaded
    const receiver = makeTab();   // the tab the bookmark opened

    holder.run(`historyData.push({id:'a',studentName:'甲'},{id:'b',studentName:'甲'});
        var received = []; var shown = null;
        queuePortfolioImport = async collect => { const files = collect(); received.push(...files.map(f => f.name));
            historyData.push({id:'c',studentName:'甲'});
            return {added:1,updated:2,conflicts:0,duplicates:3,failedFiles:[],duplicateRecords:[],failedReasons:{}}; };
        showImportStatus = (summary, options) => { shown = {summary, options}; };`);
    holder.context.holderChannel = hub.join(holder);
    holder.run(`listenForTabTransfers(holderChannel, 'holder-tab')`);
    empty.context.emptyChannel = hub.join(empty);
    empty.run(`listenForTabTransfers(emptyChannel, 'empty-tab')`);
    receiver.context.channel = hub.join(receiver);

    const tabs = await receiver.run('findDataTabs(channel, 50)');
    assert.equal(tabs.length, 1, 'only the tab that holds data answers');
    assert.equal(tabs[0].tabId, 'holder-tab');
    assert.equal(tabs[0].label, '甲・2 筆');

    const chosen = await receiver.run(`chooseTransferTarget([{tabId:'holder-tab',label:'甲・2 筆'}])`);
    assert.equal(chosen.tabId, 'holder-tab', 'a single tab with data is used without asking');
    assert.equal(await receiver.run('chooseTransferTarget([])'), null, 'no tab with data: import in the new tab');

    receiver.run(`var payload = {files:[new File([], 'DOPS-1.html'), new File([], 'CbD-2.html')],
        failedFiles:['Mini-CEX-3.html'], failedReasons:{'Mini-CEX-3.html':'讀取逾時（超過 20 秒）'}, retried:false}`);
    const result = await receiver.run(`deliverToTab(channel, 'holder-tab', payload)`);
    assert.equal(holder.run('received.join()'), 'DOPS-1.html,CbD-2.html', 'the forms reach the tab that holds the CSV');
    assert.equal(holder.run('historyData.length'), 3, 'they are merged into the existing data');
    assert.equal(result.updated, 2);
    assert.equal(result.duplicates, 3);
    assert.deepEqual([...result.failedFiles], ['Mini-CEX-3.html'], 'e-Portfolio failures are reported back');
    assert.equal(result.failedReasons['Mini-CEX-3.html'], '讀取逾時（超過 20 秒）');
    assert.equal(holder.run('shown.summary.failedFiles.join()'), 'Mini-CEX-3.html', 'the receiving tab shows the result too');

    assert.equal(await receiver.run(`deliverToTab(channel, 'closed-tab', payload, 50)`), null,
        'a tab that does not answer leaves the forms to the new tab');
    assert.equal(holder.run('received.length'), 2, 'forms addressed to another tab are ignored');

    holder.run(`received = []`);
    receiver.run(`channel.postMessage({type:'deliver', request:'x', to:'holder-tab', files:[{name:'fake.html'}], failedFiles:[]})`);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(holder.run('received.length'), 0, 'non-file payloads are rejected');

    console.log('PASS: cross-tab transfer finds the data tab, merges there, reports failures and falls back');

    // v2.15: forms already here and complete are not read again.
    holder.run(`historyData.length = 0;
        historyData.push(
            {id:'d1',type:'DOPS',title:'DOPS-學後',studentName:'甲',scoreRaw:'80',studentFeedback:'已檢討',formFields:[],formCode:'k1:t:1'},
            {id:'d2',type:'DOPS',title:'DOPS-學後',studentName:'甲',scoreRaw:'80',studentFeedback:'',formFields:[],formCode:'k1:t:2'},
            {id:'c1',type:'案例數',title:'Case Log',studentName:'甲',scoreRaw:'',formFields:[],formCode:'k2:t:3'},
            {id:'e1',type:'學期測驗',title:'2.5 學期測驗成績紀錄表',studentName:'甲',scoreRaw:'80',stationDetails:'站一:80; 站二:0',formFields:[],formCode:'k3:t:4'},
            {id:'n1',type:'DOPS',title:'DOPS-學前',studentName:'甲',scoreRaw:'90',studentFeedback:'好',formFields:[]});`);
    const known = await receiver.run(`askKnownCodes(channel, 'holder-tab', ['k1:t:1','k1:t:2','k2:t:3','k3:t:4','k9:t:9'])`);
    assert.deepEqual([...known].sort(), ['k1:t:1','k2:t:3'],
        'complete forms are skipped; missing feedback, unscored stations and unknown forms are read');
    assert.equal(await receiver.run(`askKnownCodes(channel, 'closed-tab', ['k1:t:1'], 50)`), null);
    holder.nodes.eportfolioRereadAll = { checked: true };
    assert.equal((await receiver.run(`askKnownCodes(channel, 'holder-tab', ['k1:t:1'])`)).length, 0, '全部重新讀取 skips nothing');
    assert.equal(holder.nodes.eportfolioRereadAll.checked, false, 'and applies to one import only');

    // The code is not content: the same form with and without a code is one record, and a match adopts the code.
    const plain = makeTab();
    plain.run(`switchView=function(){}; updateFilterOptions=function(){}; renderRelayConflicts=function(){};`);
    const headers = ['執行日期','學員姓名','教師/主持人','類型','科別','表單標題','總分','學員回饋意見','儀器別','表單代碼'];
    const csv = rows => [headers, ...rows].map(row => row.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\n');
    const row = (feedback, code = '') => ['2026-11-23','甲','老師','DOPS','影像醫學科','DOPS-學後訓練-影像醫學科','70',feedback,'Mammo',code];
    const load = (rows, codes) => { plain.context.files = [{ name: 'f.csv', async text() { return csv(rows); } }];
        plain.context.codes = codes; return plain.run('handleFiles(files, { silent: true, codes: codes || [] })'); };
    await load([row('')]);
    assert.equal(plain.run('historyData[0].formCode'), undefined);
    let summary = await load([row('')], ['k1:t:1']);
    assert.equal(summary.duplicates, 1, 'a code alone does not make a new record');
    assert.equal(plain.run('historyData.length'), 1);
    assert.equal(plain.run('historyData[0].formCode'), 'k1:t:1', 'the matched record keeps the e-Portfolio code');
    summary = await load([row('已檢討')], ['k1:t:1']);
    assert.equal(summary.updated, 1);
    assert.equal(plain.run('historyData[0].studentFeedback'), '已檢討');
    assert.equal(plain.run('completeFormCodes(["k1:t:1"]).join()'), 'k1:t:1');
    assert.equal(plain.run(`recordFromRow(${JSON.stringify(headers)}, ${JSON.stringify(row('', 'k5:t:7'))}).formCode`), 'k5:t:7',
        'the code is read back from this tool\'s CSV');
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'import.js'), 'utf8'), /OTHER_FIELDS_HEADER, '表單代碼'/, 'and exported');
    assert.equal(plain.run(`formatImportSummary({added:0,updated:0,conflicts:0,duplicates:0,failedFiles:[],skipped:160})`),
        '本次無新增紀錄，160 張已完整的表單未重新讀取');

    // The bookmark itself: lists its forms, waits for the skip list, then reads only the rest.
    const page = vm.createContext({ console, URL, URLSearchParams, AbortSignal, setTimeout, clearTimeout, alert(message) { page.alerted = message; } });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'import.js'), 'utf8'), page, { filename: 'import.js' });
    const link = (text, refId) => ({ innerText: text, getClientRects: () => [1],
        getAttribute: name => name === 'onclick' ? `showFillForm('fk', 'x', 'ref', '${refId}')` : null });
    const fetched = [];
    const sent = [];
    let listen;
    const port = { postMessage(message) {
        sent.push(message);
        if (message.type === 'form-list') setImmediate(() => port.onmessage({ data: { skip: ['fk:ref:1'] } }));
    } };
    const receiverWindow = { closed: false };
    Object.assign(page, {
        location: { origin: 'https://ep.example', protocol: 'https:' },
        document: { baseURI: 'https://ep.example/ep/list/page', querySelectorAll: () => [link('DOPS 一', '1'), link('DOPS 二', '2'), link('CbD 三', '3')] },
        window: { open: () => receiverWindow, addEventListener: (type, listener) => { listen = listener; }, removeEventListener() {} },
        fetch: async url => { fetched.push(new URL(url).searchParams.get('refId')); return { ok: true, text: async () => '<html></html>' }; },
        DOMParser: class { parseFromString() { return { querySelectorAll: () => [{ textContent: '訓練類別', nextElementSibling: { tagName: 'DD' } }] }; } },
        File: class { constructor(parts, name) { this.name = name; } }
    });
    const done = vm.runInContext(`sendEPortfolioForms('https://app.example/', 'key')`, page);
    await new Promise(resolve => setImmediate(resolve));
    listen({ source: receiverWindow, origin: 'https://app.example', data: { type: 'med-portfolio-ready', key: 'key' }, ports: [port] });
    await done;
    assert.equal(page.alerted, undefined);
    assert.deepEqual([...sent[0].codes], ['fk:ref:1', 'fk:ref:2', 'fk:ref:3'], 'the bookmark lists every form by its e-Portfolio code');
    assert.deepEqual(fetched, ['2', '3'], 'the skipped form is not fetched');
    const final = sent[sent.length - 1];
    assert.deepEqual([...final.codes], ['fk:ref:2', 'fk:ref:3'], 'each file carries its code');
    assert.deepEqual([...final.files].map(file => file.name), ['DOPS 二.html', 'CbD 三.html']);
    assert.equal(final.skipped, 1);

    console.log('PASS: complete forms are skipped by code; codes survive matching, CSV and the bookmark');
})();
