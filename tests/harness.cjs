// Shared page stand-in for the tests: loads the app's scripts into a Node vm with just enough of a DOM.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

// One element type for every test: children are kept so pages and cards can be inspected afterwards.
function makeNode(initial = {}) {
    const classes = new Set();
    return {
        innerHTML: '', textContent: '', className: '', hidden: false, value: 'all', scrollTop: 0,
        children: [], dataset: {}, style: {},
        classList: {
            add: (...names) => names.forEach(name => classes.add(name)),
            remove: (...names) => names.forEach(name => classes.delete(name)),
            toggle: (name, force = !classes.has(name)) => (force ? classes.add(name) : classes.delete(name), force),
            contains: name => classes.has(name)
        },
        setAttribute() {}, addEventListener() {}, click() {},
        getContext() { return {}; },
        querySelector() { return null; },
        querySelectorAll() { return this.children; },
        appendChild(node) {
            if (node && typeof node === 'object') { node.parentNode = this; this.children.push(node); }
            return node;
        },
        remove() {
            const list = this.parentNode?.children;
            if (list && list.includes(this)) list.splice(list.indexOf(this), 1);
        },
        ...initial
    };
}

/* loadApp({ globals, nodes, files })
 *   globals: extra or replacement globals for the page (setTimeout, alert, Chart, crypto, Blob, URL, ...).
 *            Timers do nothing by default, so no test leaves one running.
 *   nodes:   starting properties for given element ids, e.g. { progressOverlay: { hidden: true } }.
 *   files:   scripts to load, in order; default import.js then app.js.
 * Returns { context, nodes, document, run }: run(code) evaluates code inside the page. */
function loadApp({ globals = {}, nodes: initialNodes = {}, files = ['import.js', 'app.js'] } = {}) {
    const nodes = {};
    for (const [id, initial] of Object.entries(initialNodes)) nodes[id] = makeNode(initial);
    const document = {
        body: { children: [], appendChild() {}, removeChild() {} },
        getElementById(id) { return nodes[id] ||= makeNode(); },
        createElement: () => makeNode(),
        querySelectorAll() { return []; }
    };
    const context = vm.createContext({
        document, console, window: {},
        setTimeout() { return 1; }, clearTimeout() {}, alert() {},
        ...globals
    });
    for (const file of files) {
        vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
    }
    return { context, nodes, document, run: code => vm.runInContext(code, context) };
}

module.exports = { loadApp, makeNode };
