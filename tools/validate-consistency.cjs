#!/usr/bin/env node
/* Validate consistency rules against real exports before a rule goes live.
 *
 *   node tools/validate-consistency.cjs <folder of CSV exports> [commit to compare with, default HEAD]
 *
 * Reads every .csv in the folder the same way the app imports it, runs the consistency checks and the
 * growth readings of the working copy and of the given commit, and prints what each version raises:
 * counts per rule, then every finding added or removed. Nothing is written anywhere: the old analysis.js
 * is read from git into memory, and the output goes to the terminal only.
 *
 * The exports hold real names and comments. Keep them outside the repository, or in validation-data/
 * (ignored by git). The repository's own tests use anonymous fixtures only. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const [folder, commit = 'HEAD'] = process.argv.slice(2);
if (!folder) {
    console.error('用法：node tools/validate-consistency.cjs <CSV 資料夾> [比較的 commit，預設 HEAD]');
    process.exit(2);
}

// The app's own CSV reader (import.js), with just enough of a page for it to load.
function loadImporter() {
    const node = () => ({ innerHTML: '', textContent: '', children: [], dataset: {}, style: {},
        classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, addEventListener() {},
        querySelectorAll() { return []; }, querySelector() { return null; }, appendChild() {} });
    const document = { getElementById: node, createElement: node, querySelectorAll() { return []; },
        querySelector() { return null; }, addEventListener() {} };
    const context = vm.createContext({ document, console, window: {}, setTimeout() {}, alert() {} });
    vm.runInContext(fs.readFileSync(path.join(root, 'import.js'), 'utf8'), context);
    return context;
}

function readRecords() {
    const importer = loadImporter();
    const files = fs.readdirSync(folder).filter(name => name.toLowerCase().endsWith('.csv')).sort();
    if (!files.length) throw new Error(`${folder} 沒有 CSV 檔`);
    const records = [];
    files.forEach(name => {
        importer.__text = fs.readFileSync(path.join(folder, name), 'utf8');
        const list = vm.runInContext('analyzeCSV(__text)', importer) || [];
        console.log(`讀入 ${name}：${list.length} 筆`);
        records.push(...list);
    });
    return records;
}

function loadAnalysis(source, name) {
    const mod = new Module(name);
    mod.filename = path.join(root, name);
    mod.paths = Module._nodeModulePaths(root);
    mod._compile(source, mod.filename);
    return mod.exports;
}

const findingLine = (student, item) => [student, item.date, item.station, item.type, item.teacher, item.issue, item.detail].join(' | ');

function run(api, records) {
    const lines = [];
    api.computeConsistency(records).forEach(result => {
        ['scoring', 'comment', 'feedback'].forEach(group => (result[group] || []).forEach(item => lines.push(findingLine(result.student, item))));
    });
    api.computeStationGrowth(records).forEach(row => {
        if (!row.epa.count || (api.isDiagnosticStation && !api.isDiagnosticStation(row.station))) return;
        row.epa.opa.forEach((item, index) => {
            if (item.count) lines.push([row.student, row.station, `EPA OPA${index + 1}`, item.status, item.reach || ''].join(' | '));
        });
    });
    return lines;
}

const records = readRecords();
const current = run(require(path.join(root, 'analysis.js')), records);
const oldSource = execFileSync('git', ['show', `${commit}:analysis.js`], { cwd: root, encoding: 'utf8' });
const previous = run(loadAnalysis(oldSource, `analysis.${commit}.js`), records);

const count = lines => lines.reduce((map, line) => {
    const parts = line.split(' | ');
    const key = parts[2].startsWith('EPA OPA') ? `成長判讀 ${parts[3]}${parts[4] ? `（${parts[4]}）` : ''}` : parts[5];
    map.set(key, (map.get(key) || 0) + 1);
    return map;
}, new Map());
const before = count(previous);
const after = count(current);
console.log(`\n== 各規則件數（${commit} → 工作中的版本）==`);
[...new Set([...before.keys(), ...after.keys()])].sort().forEach(key => {
    const a = before.get(key) || 0;
    const b = after.get(key) || 0;
    console.log(`${a === b ? ' ' : '*'} ${key}：${a} → ${b}`);
});

const previousSet = new Set(previous);
const currentSet = new Set(current);
const added = current.filter(line => !previousSet.has(line));
const removed = previous.filter(line => !currentSet.has(line));
console.log(`\n== 新增 ${added.length} 筆 ==`);
added.forEach(line => console.log(`+ ${line}`));
console.log(`\n== 減少 ${removed.length} 筆 ==`);
removed.forEach(line => console.log(`- ${line}`));
