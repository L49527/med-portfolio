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
})();
