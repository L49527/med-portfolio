// Growth overview and consistency checks (analysis.js). Anonymous fixtures only: teacher and trainee names are placeholders.

// ===== Station growth calculations =====
{
    const assert = require('node:assert/strict');

    let computeStationGrowth;
    try {
        ({ computeStationGrowth } = require('../analysis.js'));
    } catch (error) {
        if (error.code !== 'MODULE_NOT_FOUND') throw error;
    }

    assert.equal(typeof computeStationGrowth, 'function', 'analysis.js must export computeStationGrowth');

    const milestoneKeys = [
        '一、醫學影像及放射科學知識 1', '一、醫學影像及放射科學知識 2',
        '二、醫病關係及團隊溝通能力 1', '二、醫病關係及團隊溝通能力 2',
        '三、病人照護 1', '三、病人照護 2', '三、病人照護 3',
        '三、病人照護 4', '三、病人照護 5', '四、提升本職技能 1',
        '五、專業素養 1', '五、專業素養 2'
    ];

    const levels = (value) => Object.fromEntries(milestoneKeys.map(key => [key, value]));
    const record = (overrides = {}) => ({
        date: '2026-01-01',
        studentName: '測試學員',
        type: 'Milestone',
        teacherName: '教師甲',
        instrumentType: 'CT',
        milestoneLevels: levels(2),
        opaScores: { 1: '', 2: '', 3: '' },
        feedbackNeeds: '',
        ...overrides
    });
    const findStation = (rows, station) => rows.find(row => row.station === station);

    // Milestone growth is calculated inside each station; moving from one station to another is not a decline.
    {
        const rows = computeStationGrowth([
            record({ date: '2025-01-01', instrumentType: 'X-ray', milestoneLevels: levels(2) }),
            record({ date: '2025-02-01', instrumentType: 'CT', milestoneLevels: levels(1) }),
            record({ date: '2025-03-01', instrumentType: 'X-ray', milestoneLevels: levels(4) })
        ]);
        const general = findStation(rows, '一般攝影');
        const ct = findStation(rows, 'CT');
        assert.equal(rows.length, 2);
        assert.equal(general.milestone.first.levels[0], 2);
        assert.equal(general.milestone.last.levels[0], 4);
        assert.equal(general.milestone.status, '剛達標');
        assert.equal(ct.milestone.status, '資料不足');
        assert.notEqual(ct.milestone.status, '持平或下降');
    }

    // X-ray and the exported general-radiography label resolve to one station.
    {
        const rows = computeStationGrowth([
            record({ date: '2025-01-01', instrumentType: 'X-ray' }),
            record({ date: '2025-02-01', instrumentType: '一般診斷攝影-第一季' })
        ]);
        const general = findStation(rows, '一般攝影');
        assert.equal(rows.length, 1);
        assert.equal(general.milestone.count, 2);
    }

    // The first OPA score at or above 3a is reported with a one-based assessment index.
    {
        const rows = computeStationGrowth([
            record({ type: 'EPA', date: '2025-01-01', opaScores: { 1: '2b', 2: '2b', 3: '2b' } }),
            record({ type: 'EPA', date: '2025-02-01', opaScores: { 1: '3a', 2: '3a', 3: '3a' } }),
            record({ type: 'EPA', date: '2025-03-01', opaScores: { 1: '4', 2: '4', 3: '4' } })
        ]);
        const epa = findStation(rows, 'CT').epa;
        assert.deepEqual(epa.opa[0].crossedAt, { index: 2, date: '2025-02-01' });
        assert.equal(epa.opa[0].first, 3);
        assert.equal(epa.opa[0].last, 7);
    }

    // One assessment is not enough to infer growth.
    {
        const rows = computeStationGrowth([record({ date: '2025-01-01' })]);
        assert.equal(rows[0].milestone.status, '資料不足');
        assert.equal(rows[0].milestone.count, 1);
    }

    // Only Milestone forms are checked for one level on every item: EPA OPA1–3 are different stages.
    {
        const rows = computeStationGrowth([
            record({ date: '2025-01-01', milestoneLevels: levels(3) }),
            record({ type: 'EPA', date: '2025-01-01', opaScores: { 1: '2b', 2: '2b', 3: '2b' } }),
            record({ type: 'EPA', date: '2025-02-01', opaScores: { 1: '2b', 2: '3a', 3: '2b' } })
        ]);
        assert.deepEqual(rows[0].flags.uniformScore, { milestone: ['2025-01-01'] });
    }

    // A student who starts at 3a or above has no crossing inside the station.
    {
        const rows = computeStationGrowth([
            record({ type: 'EPA', date: '2025-01-01', opaScores: { 1: '3a', 2: '2b', 3: '3b' } }),
            record({ type: 'EPA', date: '2025-02-01', opaScores: { 1: '4', 2: '3a', 3: '4' } })
        ]);
        const epa = rows[0].epa;
        assert.equal(epa.opa[0].startedAbove, true);
        assert.equal(epa.opa[0].crossedAt, null);
        assert.equal(epa.opa[1].startedAbove, false);
        assert.deepEqual(epa.opa[1].crossedAt, { index: 2, date: '2025-02-01' });
    }

    // Counselling notes, surveys and single-station exams set neither rows, period nor teachers.
    {
        const rows = computeStationGrowth([
            record({ type: '輔導紀錄', date: '2025-01-01', teacherName: '導師' }),
            record({ type: 'DOPS', date: '2025-01-05', teacherName: '教師甲' }),
            record({ date: '2025-01-20', teacherName: '教師甲', milestoneLevels: levels(2) }),
            record({ date: '2025-02-20', teacherName: '教師甲', milestoneLevels: levels(3) }),
            record({ type: '問卷調查', date: '2025-02-25', teacherName: '教師乙' }),
            record({ type: '單站評量', date: '2026-01-10', teacherName: '主考官' }),
            record({ type: 'DOPS', date: '2025-03-01', instrumentType: 'BMD', teacherName: '教師丙' }),
            record({ type: '輔導紀錄', date: '2025-03-02', instrumentType: '心導管', teacherName: '導師' })
        ]);
        assert.equal(rows.length, 1, 'stations without Milestone or EPA get no row');
        assert.equal(rows[0].from, '2025-01-05');
        assert.equal(rows[0].to, '2025-02-20');
        assert.deepEqual(rows[0].teachers, ['教師甲']);
        assert.equal(rows[0].flags.teacherChange.changed, false);
        assert.equal(rows[0].skipped, 0);
    }

    // Reaching the target again at the latest form after a dip is 剛達標, not 持平或下降.
    {
        const rows = computeStationGrowth([
            record({ date: '2025-01-01', milestoneLevels: levels(4) }),
            record({ date: '2025-02-01', milestoneLevels: levels(3) }),
            record({ date: '2025-03-01', milestoneLevels: { ...levels(4), '五、專業素養 2': 3 } })
        ]);
        assert.equal(rows[0].milestone.status, '持平或下降', 'average 3.9 stays below target 4');
        const reached = computeStationGrowth([
            record({ date: '2025-01-01', milestoneLevels: levels(4) }),
            record({ date: '2025-02-01', milestoneLevels: levels(3) }),
            record({ date: '2025-03-01', milestoneLevels: levels(4) })
        ]);
        assert.equal(reached[0].milestone.status, '剛達標');
        assert.equal(rows[0].milestone.metCount, 11);
        assert.equal(rows[0].milestone.itemCount, 12);
    }

    // A one-level jump that occurs with a teacher change is marked for review.
    {
        const rows = computeStationGrowth([
            record({ date: '2025-01-01', teacherName: '教師甲', milestoneLevels: levels(2) }),
            record({ date: '2025-02-01', teacherName: '教師乙', milestoneLevels: levels(4) })
        ]);
        assert.deepEqual(rows[0].teachers, ['教師甲', '教師乙']);
        assert.equal(rows[0].flags.teacherChange.changed, true);
        assert.equal(rows[0].flags.teacherChange.jumpAtChange, true);
    }

    // Plateau rows retain the original DOPS suggestion text.
    {
        const rows = computeStationGrowth([
            record({ date: '2025-01-01', milestoneLevels: levels(3) }),
            record({ date: '2025-02-01', milestoneLevels: levels(3) }),
            record({ type: 'DOPS', date: '2025-02-02', feedbackNeeds: '建議加強探頭定位與影像品質判讀。' })
        ]);
        assert.equal(rows[0].milestone.status, '持平或下降');
        assert.deepEqual(rows[0].flags.plateauNotes, ['建議加強探頭定位與影像品質判讀。']);
    }

    // Invalid dates or required blank fields are skipped instead of entering a station comparison.
    {
        const rows = computeStationGrowth([
            record({ date: 'not-a-date' }),
            record({ date: '2025-01-01', instrumentType: '' }),
            record({ date: '2025-02-01', milestoneLevels: levels(2) })
        ]);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].skipped, 2);
    }

    // A station without a target still describes direction rather than inventing attainment.
    {
        const rows = computeStationGrowth([
            record({ instrumentType: 'Angio', date: '2025-01-01', milestoneLevels: levels(2) }),
            record({ instrumentType: 'Angio', date: '2025-02-01', milestoneLevels: levels(3) })
        ], { targets: { stations: { Angio: null } } });
        assert.equal(rows[0].milestone.status, '進步');
    }

    // Chart series: every attempt in order with all three OPAs; each OPA is followed on its own and
    // nothing is pooled across OPAs. A blank OPA (short rotations rate OPA1 only) is left out of its stage.
    {
        const rows = computeStationGrowth([
            record({ type: 'EPA', date: '2025-01-01', teacherName: '教師甲', opaScores: { 1: '3a', 2: '2b', 3: '' } }),
            record({ type: 'EPA', date: '2025-02-01', teacherName: '教師乙', opaScores: { 1: '3b', 2: '3a', 3: '' } }),
            record({ date: '2025-01-15', milestoneLevels: levels(2) }),
            record({ date: '2025-02-15', milestoneLevels: levels(3) })
        ]);
        const { epa, milestone } = rows[0];
        assert.equal(epa.lowest, undefined, 'no lowest-OPA value: the OPAs are different stages');
        assert.deepEqual(epa.series.map(item => [item.teacher, item.values]), [['教師甲', [4, 3, null]], ['教師乙', [5, 4, null]]]);
        assert.deepEqual(epa.opa.map(item => item.stage), ['檢查前準備', '執行檢查', '檢查後處置']);
        assert.equal(epa.opa[0].startedAbove, true);
        assert.deepEqual(epa.opa[1].crossedAt, { index: 2, date: '2025-02-01' });
        assert.equal(epa.opa[2].count, 0);
        assert.equal(epa.opa[2].status, '未評');
        assert.deepEqual(milestone.series.map(item => item.value), [2, 3]);
    }

    console.log('PASS: station growth aliases, within-station comparisons, EPA crossing, flags, and skipped records');
}

// ===== Consistency checks =====
{
    const assert = require('node:assert/strict');
    const { computeConsistency, compareTeachers, EXPECTED_COUNTS } = require('../analysis.js');
    const { TARGET_MILESTONES } = require('../analysis.js');

    const levels = value => Object.fromEntries(TARGET_MILESTONES.map(key => [key, value]));
    const form = (overrides = {}) => ({
        studentName: '學員甲', date: '2026-01-01', type: 'DOPS', title: '', teacherName: '教師甲', instrumentType: 'CT',
        feedbackGood: '擺位正確', feedbackNeeds: '注意影像品質', opaScores: { 1: '', 2: '', 3: '' },
        opaFeedbacks: { 1: '', 2: '', 3: '' }, milestoneLevels: {}, ...overrides
    });
    const repeat = (count, make) => Array.from({ length: count }, (_, index) => make(index));
    const day = index => `2026-01-${String(index + 1).padStart(2, '0')}`;
    const issues = (list, name) => list.filter(item => item.issue === name);

    // Teaching opportunity: a finished rotation below the baseline is a gap; a recent one is in progress.
    {
        const finished = [
            ...repeat(10, i => form({ date: day(i) })),
            ...repeat(5, i => form({ type: 'Mini-CEX', date: day(i) })),
            ...repeat(3, i => form({ type: 'CbD', date: day(i) })),
            ...repeat(6, i => form({ type: 'EPA', date: day(i), opaScores: { 1: '3a', 2: '3b', 3: '3a' }, opaFeedbacks: { 1: '核對確實', 2: '', 3: '' } })),
            ...repeat(3, i => form({ type: 'Milestone', date: day(i), milestoneLevels: { ...levels('3'), '五、專業素養 2': '4' } }))
        ];
        const running = repeat(2, i => form({ instrumentType: 'MRI', date: `2026-05-0${i + 1}` }));
        const [result] = computeConsistency([...finished, ...running]);
        const ct = result.opportunity.find(row => row.station === 'CT');
        const mri = result.opportunity.find(row => row.station === 'MRI');
        assert.equal(ct.status, '缺漏');
        assert.deepEqual(ct.missing, [{ type: 'DOPS', have: 10, expected: EXPECTED_COUNTS.CT.DOPS }]);
        assert.equal(mri.status, '進行中');
    }

    // Stations without a baseline are reported as such, and non-observation forms are not counted.
    {
        const [result] = computeConsistency([
            form({ instrumentType: '心導管' }),
            form({ type: '輔導紀錄', instrumentType: 'CT', feedbackGood: '', feedbackNeeds: '' })
        ]);
        assert.deepEqual(result.opportunity.map(row => [row.station, row.status]), [['心導管', '無基準']]);
    }

    // Feedback: empty, generic-only, and praise-only forms; a short but specific suggestion is fine.
    {
        const [result] = computeConsistency([
            form({ date: '2026-01-01', feedbackGood: '', feedbackNeeds: '' }),
            form({ date: '2026-01-02', type: 'EPA', feedbackGood: '', feedbackNeeds: '', opaScores: { 1: '3a', 2: '3a', 3: '3b' }, opaFeedbacks: { 1: '無', 2: '無', 3: '無' } }),
            form({ date: '2026-01-03', feedbackNeeds: '' }),
            form({ date: '2026-01-04', feedbackNeeds: '注意三讀五對的時機點' })
        ]);
        assert.deepEqual(result.feedback.map(item => [item.date, item.issue]), [
            ['2026-01-01', '無回饋'], ['2026-01-02', '空泛回饋'], ['2026-01-03', '只有優點、無改善建議']
        ]);
    }

    // Scoring: EPA OPA1–3 are different stages, so neither one level for all three nor levels on both
    // sides of 3a is raised; a teacher-change jump compares each OPA with itself; a same-day
    // Milestone/EPA gap needs every rated OPA to point the other way.
    {
        const [result] = computeConsistency([
            form({ type: 'EPA', date: '2026-01-01', teacherName: '教師甲', opaScores: { 1: '2b', 2: '3a', 3: '2b' }, opaFeedbacks: { 1: '需加強', 2: '可', 3: '需加強' } }),
            form({ type: 'EPA', date: '2026-02-01', teacherName: '教師乙', opaScores: { 1: '3c', 2: '3a', 3: '3c' }, opaFeedbacks: { 1: '流暢', 2: '', 3: '' } }),
            form({ type: 'Milestone', date: '2026-03-01', teacherName: '教師乙', milestoneLevels: levels('4') }),
            form({ type: 'EPA', date: '2026-03-01', teacherName: '教師乙', opaScores: { 1: '2b', 2: '3a', 3: '3a' }, opaFeedbacks: { 1: '仍需練習', 2: '', 3: '' } }),
            form({ type: 'Milestone', date: '2026-04-01', teacherName: '教師乙', milestoneLevels: levels('4') }),
            form({ type: 'EPA', date: '2026-04-01', teacherName: '教師乙', opaScores: { 1: '2b', 2: '2a', 3: '' }, opaFeedbacks: { 1: '仍需練習', 2: '需加強', 3: '' } })
        ]);
        assert.equal(issues(result.scoring, '全項同分').length, 2, 'only the two uniform Milestone forms');
        assert.equal(issues(result.scoring, 'OPA 跨監督界線').length, 0);
        const jump = issues(result.scoring, '換教師時等級跳升');
        assert.equal(jump.length, 1);
        assert.match(jump[0].detail, /EPA OPA1 2b → 3c、OPA3 2b → 3c：教師甲（2026-01-01）→ 教師乙（2026-02-01）/);
        assert.doesNotMatch(jump[0].detail, /OPA2/, 'OPA2 stayed at 3a');
        const gap = issues(result.scoring, 'Milestone 與 EPA 落差');
        assert.equal(gap.length, 1, 'only the form where every rated OPA is below 3a');
        assert.equal(gap[0].date, '2026-04-01');
        assert.match(gap[0].detail, /L4 已達目標，EPA 各階段卻都仍需直接監督（OPA1 2b、OPA2 2a）/);
    }

    // DOPS–EPA gaps: EPA jumps while DOPS stays flat; DOPS stays high while EPA is still at 3a.
    {
        const dops = (station, scores) => scores.map((score, i) => form({ instrumentType: station, date: `2026-0${i < 9 ? '1' : '2'}-${String((i % 9) + 1).padStart(2, '0')}`, scoreRaw: String(score) }));
        // OPA1 and OPA3 sit low on purpose: DOPS is set against OPA2 (執行檢查) only.
        const epa = (station, date, score, teacher = '教師甲') => form({ instrumentType: station, type: 'EPA', date, teacherName: teacher, opaScores: { 1: '1', 2: score, 3: '1' } });
        const [result] = computeConsistency([
            ...dops('MRI', [76, 75, 77, 78, 77, 78]),
            epa('MRI', '2026-01-02', '2a', '教師甲'), epa('MRI', '2026-02-05', '3c', '教師乙'),
            ...dops('CT', [84, 85, 86, 86, 87, 86]),
            epa('CT', '2026-01-02', '2b'), epa('CT', '2026-02-05', '3a'),
            // Both rise together: no finding.
            ...dops('Angio', [74, 78, 80, 84, 86, 88]),
            epa('Angio', '2026-01-02', '3a'), epa('Angio', '2026-02-05', '4')
        ]);
        const gaps = issues(result.scoring, 'DOPS 與 EPA 落差');
        assert.deepEqual(gaps.map(item => item.station).sort(), ['CT', 'MRI']);
        assert.match(gaps.find(item => item.station === 'MRI').detail, /DOPS 平均 76 → 77.7（幾乎持平），EPA OPA2（執行檢查）卻從 2a 升到 3c；EPA 評分教師：教師甲→教師乙/);
        assert.match(gaps.find(item => item.station === 'CT').detail, /DOPS 最後 3 張平均 86.3（偏高），最近一次 EPA OPA2（執行檢查）仍為 3a/);
    }

    // Too few DOPS or a single EPA gives no DOPS–EPA comparison.
    {
        const [result] = computeConsistency([
            form({ scoreRaw: '90' }), form({ scoreRaw: '90', date: '2026-01-02' }),
            form({ type: 'EPA', date: '2026-01-03', opaScores: { 1: '2b', 2: '2b', 3: '2b' } }),
            form({ type: 'EPA', date: '2026-01-04', opaScores: { 1: '3a', 2: '3a', 3: '3a' } })
        ]);
        assert.equal(issues(result.scoring, 'DOPS 與 EPA 落差').length, 0);
    }

    // Score–comment: a high OPA whose comment says supervision is still needed, and a low OPA with no advice.
    // Words that merely describe a check (「有無遺漏」) are not taken as criticism.
    {
        const [result] = computeConsistency([
            form({ type: 'EPA', date: '2026-01-01', feedbackNeeds: '', opaScores: { 1: '4', 2: '3c', 3: '2b' },
                opaFeedbacks: { 1: '擺位時仍需在旁指導', 2: '至 PACS 檢查有無遺漏', 3: '' } })
        ]);
        assert.deepEqual(result.comment.map(item => item.issue), ['高等級但評語指出仍需監督', '低等級但沒有改善建議']);
        assert.match(result.comment[0].detail, /OPA1（檢查前準備）為 4，評語寫「需在旁/);
        assert.match(result.comment[1].detail, /OPA3（檢查後處置）為 2b/);
    }

    // Cross-student comparison: needs two trainees; flags different-teacher stations and high uniform rates.
    {
        assert.equal(compareTeachers([form()]), null);
        const epa = (student, teacher, date, score) => form({ studentName: student, teacherName: teacher, type: 'EPA', date, opaScores: { 1: score, 2: score, 3: score } });
        const result = compareTeachers([
            epa('學員甲', '教師甲', '2026-01-01', '2b'), epa('學員甲', '教師甲', '2026-02-01', '3a'),
            epa('學員乙', '教師乙', '2026-01-01', '3a'), epa('學員乙', '教師乙', '2026-02-01', '3b'),
            epa('學員乙', '教師乙', '2026-03-01', '3c'), epa('學員乙', '教師乙', '2026-04-01', '4'),
            form({ studentName: '學員甲', teacherName: '教師丙', instrumentType: 'Angio', type: 'EPA', date: '2026-05-01', opaScores: { 1: '3a', 2: '3b', 3: '3a' } }),
            form({ studentName: '學員乙', teacherName: '教師丙', instrumentType: 'Angio', type: 'EPA', date: '2026-05-01', opaScores: { 1: '3b', 2: '3a', 3: '3b' } })
        ]);
        assert.deepEqual(result.students, ['學員甲', '學員乙']);
        const ct = result.stations.find(row => row.station === 'CT');
        const angio = result.stations.find(row => row.station === 'Angio');
        assert.match(ct.comparison, /^不同教師/);
        assert.match(angio.comparison, /^同一教師/);
        // EPA forms with one level for all three OPAs are not counted as uniform.
        const second = result.teachers.find(row => row.teacher === '教師乙');
        assert.equal(second.uniform, 0);
        assert.equal(second.uniformRate, 0);
        const reasons = Object.fromEntries(result.calibration.map(item => [item.teacher, item.reasons]));
        assert.ok(reasons['教師乙'].some(reason => reason.includes('CT 由不同教師')));
        assert.ok(!reasons['教師乙'].some(reason => reason.includes('全項同分')));
        assert.equal(reasons['教師丙'], undefined, 'a teacher who rated both trainees at one station is not flagged');
    }

    console.log('PASS: consistency checks for opportunity, feedback, scoring, score–comment and teacher comparison');
}

// ===== Growth overview report page =====
{
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const vm = require('node:vm');
    const path = require('node:path');

    const nodes = {};
    const makeNode = () => ({
        innerHTML: '', textContent: '', className: '', hidden: false, value: 'all', scrollTop: 0,
        children: [], dataset: {}, classList: { add() {}, remove() {}, contains() { return false; } },
        addEventListener() {}, appendChild(node) { node.parentNode = this; this.children.push(node); },
        remove() {}, querySelectorAll() { return this.children; }, getContext() { return {}; }
    });
    const document = {
        getElementById(id) { return nodes[id] ||= makeNode(); },
        createElement: makeNode,
        querySelectorAll() { return []; }
    };
    function Chart() { this.destroy = () => {}; }
    const context = vm.createContext({ document, console, window: {}, setTimeout, clearTimeout, alert() {}, Chart });
    for (const file of ['import.js', 'analysis.js', 'relay.js', 'app.js']) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
    }
    const run = code => vm.runInContext(code, context);
    const levels = value => Object.fromEntries(run('TARGET_MILESTONES').map(key => [key, value]));
    const base = { studentName: '測試學員', scoreRaw: '', opaFeedbacks: {}, formFields: [] };
    const fixture = [
        { ...base, type: 'Milestone', title: 'Milestone', instrumentType: 'CT', date: '2026-01-01', teacherName: '教師甲', milestoneLevels: levels('2') },
        { ...base, type: 'Milestone', title: 'Milestone', instrumentType: 'CT', date: '2026-02-01', teacherName: '教師乙', milestoneLevels: levels('4') },
        { ...base, type: 'EPA', title: 'EPA1-電腦斷層', instrumentType: 'CT', date: '2026-02-15', teacherName: '教師乙', opaScores: { 1: '2b', 2: '2b', 3: '2b' } },
        { ...base, type: 'EPA', title: 'EPA1-電腦斷層', instrumentType: 'CT', date: '2026-03-15', teacherName: '教師乙', opaScores: { 1: '4', 2: '4', 3: '4' } },
        { ...base, type: 'DOPS', title: 'DOPS-胸腹部', instrumentType: 'CT', date: '2026-02-02', teacherName: '教師乙', feedbackNeeds: '建議加強定位。' },
        { ...base, type: 'Milestone', title: 'Milestone', instrumentType: 'Angio', date: '2026-03-01', teacherName: '教師丙', milestoneLevels: levels('3') },
        { ...base, type: 'Milestone', title: 'Milestone', instrumentType: 'Angio', date: '2026-04-01', teacherName: '教師丙', milestoneLevels: levels('3') },
        { ...base, type: 'DOPS', title: 'DOPS-學後', instrumentType: 'Angio', date: '2026-04-02', teacherName: '教師丙', feedbackNeeds: '建議加強血管解剖判讀。' }
    ];
    context.fixture = fixture;

    assert.ok(run("REPORT_SECTIONS.includes('growth')"));
    run('reportSections = new Set(REPORT_SECTIONS); selectedChartItems.clear(); chartSelectionInitialized = false;');
    run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: fixture })');
    const cards = nodes.chartGrid.children;
    const overviewIndex = cards.findIndex(card => card.innerHTML.includes('評量總覽'));
    const growthIndex = cards.findIndex(card => card.innerHTML.includes('成長總覽'));
    assert.ok(overviewIndex >= 0);
    assert.ok(growthIndex > overviewIndex, 'growth overview follows the overview page');

    const html = cards[growthIndex].innerHTML;
    assert.match(html, /站別/);
    assert.match(html, /Milestone 起→終/);
    assert.match(html, /EPA OPA1–3 起→終/);
    assert.match(html, /平均/);
    assert.match(html, /Δ/);
    assert.match(html, /達標.*12/);
    assert.match(html, /跨 3a/);
    assert.match(html, /核心能力 Δ/);
    assert.match(html, /最近一次達標 12\/12 項/);
    assert.match(html, /全項同分：Milestone 2 張/);
    assert.doesNotMatch(html, /起點已在 3a 以上/, 'a 2b start is reported as a crossing, not as already above');
    assert.match(html, /換教師/);
    assert.match(html, /全項同分/);
    assert.match(html, /持平：見 DOPS 建議/);
    assert.match(html, /建議加強血管解剖判讀。/);
    assert.match(html, /Milestone 每站重新起算，只比較同站內的變化；Milestone 與 EPA 等級意義不同，不合併計分。/);
    assert.match(html, /growth-status/);
    assert.match(html, /<details[^>]*>/);
    // Charts: one EPA and one Milestone SVG, a column per station, light-to-dark attempts and the target line.
    assert.equal((html.match(/<svg /g) || []).length, 2);
    assert.match(html, /EPA 信賴等級（OPA1 檢查前準備、OPA2 執行檢查、OPA3 檢查後處置，各自比較）/);
    assert.doesNotMatch(html, /最低者|最低項/, 'no lowest-OPA reading anywhere on the page');
    assert.match(html, /class="growth-svg-empty">無 EPA</, 'a station without EPA shows one note, not three empty lanes');
    assert.equal((html.match(/class="growth-svg-lane"[^>]*>OPA1</g) || []).length, 1, 'an OPA1 lane only in the station with EPA');
    assert.match(html, />OPA3 剛達標</);
    assert.match(html, /Milestone 平均等級（12 項平均）/);
    assert.match(html, /需直接監督（2b 以下）/);
    assert.match(html, /class="growth-svg-target">目標</);
    assert.match(html, />CT</);
    assert.match(html, />Angio</);
    assert.match(html, /class="growth-svg-change">換教師</, 'the teacher change is marked inside the chart');
    assert.match(html, new RegExp(`fill="${run('ATTEMPT_DARK_HEX')}"`, 'i'), 'the latest attempt uses the dark end of the ramp');
    assert.match(html, /<details class="growth-details">/, 'the detail table is folded under the charts');
    console.log('PASS: growth report section, station table, flags, plateau details, and explanatory note');
}

// ===== Consistency report pages =====
{
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const vm = require('node:vm');
    const path = require('node:path');

    const nodes = {};
    const makeNode = () => ({
        innerHTML: '', textContent: '', className: '', hidden: false, value: 'all', scrollTop: 0,
        children: [], dataset: {}, classList: { add() {}, remove() {}, contains() { return false; } },
        addEventListener() {}, appendChild(node) { node.parentNode = this; this.children.push(node); },
        remove() {}, querySelectorAll() { return this.children; }, getContext() { return {}; }
    });
    const document = {
        getElementById(id) { return nodes[id] ||= makeNode(); },
        createElement: makeNode,
        querySelectorAll() { return []; }
    };
    function Chart() { this.destroy = () => {}; }
    const context = vm.createContext({ document, console, window: {}, setTimeout, clearTimeout, alert() {}, Chart });
    for (const file of ['import.js', 'analysis.js', 'relay.js', 'app.js']) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
    }
    const run = code => vm.runInContext(code, context);
    const base = { scoreRaw: '', formFields: [], feedbackGood: '擺位正確', feedbackNeeds: '', opaFeedbacks: { 1: '', 2: '', 3: '' }, milestoneLevels: {} };
    const epa = (student, teacher, date, score, extra = {}) => ({ ...base, studentName: student, teacherName: teacher, type: 'EPA', title: 'EPA1-電腦斷層', instrumentType: 'CT', date, opaScores: { 1: score, 2: score, 3: score }, ...extra });
    const one = [
        epa('學員甲', '教師甲', '2026-01-01', '2b'),
        epa('學員甲', '教師乙', '2026-02-01', '3c', { opaFeedbacks: { 1: '仍需在旁指導', 2: '', 3: '' } }),
        { ...base, studentName: '學員甲', teacherName: '教師乙', type: 'DOPS', title: 'DOPS-胸腹部', instrumentType: 'CT', date: '2026-02-02', feedbackGood: '', feedbackNeeds: '' }
    ];
    const pages = id => (nodes[id]?.children || []).map(card => card.innerHTML);
    // The stub DOM keeps children when innerHTML is cleared, so each render starts from an empty grid.
    const renderReport = () => {
        if (nodes.chartGrid) nodes.chartGrid.children = [];
        run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: fixture })');
    };
    const renderQa = () => {
        if (nodes.qaGrid) nodes.qaGrid.children = [];
        run('historyData = fixture; renderQaView()');
    };

    // The accreditation report no longer carries the consistency pages.
    run('reportSections = new Set(REPORT_SECTIONS); selectedChartItems.clear(); chartSelectionInitialized = false;');
    assert.ok(!run("REPORT_SECTIONS.includes('consistency')"));
    context.fixture = one;
    renderReport();
    assert.ok(pages('chartGrid').some(html => html.includes('成長總覽')));
    assert.ok(!pages('chartGrid').some(html => html.includes('一致性檢查') || html.includes('跨學員教師評分比較')));

    // One trainee in the 教學品質檢查 view: teachers shown by name by default; no comparison page.
    renderQa();
    let cards = pages('qaGrid');
    assert.equal(cards.length, 1);
    const page = cards[0];
    assert.match(page, /【學員甲】一致性檢查/);
    assert.match(page, /教學機會缺漏/);
    assert.match(page, /一、教學機會/);
    assert.match(page, /consistency-short/, 'counts below the baseline are highlighted');
    assert.match(page, /無回饋/);
    assert.match(page, /換教師時等級跳升/);
    assert.match(page, /OPA1 2b → 3c.*：教師甲（2026-01-01）→ 教師乙（2026-02-01）/, 'teachers are named by default');
    assert.match(page, /高等級但評語指出仍需監督/);
    assert.match(page, /低等級但沒有改善建議/);
    assert.match(page, /這些是提醒，不代表判定/);
    assert.match(page, /DOPS 與 EPA 測的是不同的東西/);

    // Ticking the code option replaces names with 教師 A, B, … in order of first appearance.
    nodes.qaAnonymize = { ...nodes.qaAnonymize, checked: true };
    renderQa();
    assert.match(pages('qaGrid')[0], /：教師 A（2026-01-01）→ 教師 B（2026-02-01）/);
    assert.doesNotMatch(pages('qaGrid')[0], /教師甲|教師乙/);
    nodes.qaAnonymize.checked = false;

    // Two trainees: one comparison page with the calibration list and the per-teacher table.
    context.fixture = [...one, epa('學員乙', '教師丙', '2026-01-01', '3a'), epa('學員乙', '教師丙', '2026-02-01', '3b')];
    renderQa();
    cards = pages('qaGrid');
    const comparison = cards.filter(html => html.includes('跨學員教師評分比較'));
    assert.equal(comparison.length, 1);
    assert.match(comparison[0], /建議優先校準的教師/);
    assert.match(comparison[0], /不同教師：無法區分學員或教師差異/);
    assert.match(comparison[0], /各教師的全項同分比例/);
    assert.match(comparison[0], /平均高低不代表誰比較嚴/);
    assert.match(comparison[0], /教師丙/, 'the comparison names teachers by default');

    // The view button stays hidden unless the address asks for it.
    assert.equal(run('qaRequested()'), false);
    context.location = { search: '?qa', hash: '' };
    assert.equal(run('qaRequested()'), true);
    context.location = { search: '?quality=1', hash: '' };
    assert.equal(run('qaRequested()'), false);
    context.location = { search: '', hash: '#qa' };
    assert.equal(run('qaRequested()'), true);

    // 後台模式 from the import menu shows the button and opens the view; turning it off hides the
    // button and, if the checks were on screen, goes back to the report.
    context.location = { search: '', hash: '' };
    nodes.qaModeBtn = { hidden: true, classList: { add() {}, remove() {}, contains() { return false; } } };
    run('setBackstageMode(false)');
    assert.equal(nodes.qaModeBtn.hidden, true);
    run('setBackstageMode(true)');
    assert.equal(nodes.qaModeBtn.hidden, false);
    assert.equal(nodes.backstageLabel.textContent, '關閉後台模式');
    assert.match(nodes.backstageHint.textContent, /隱藏/);
    run('setBackstageMode(false)');
    assert.equal(nodes.qaModeBtn.hidden, true);
    assert.equal(nodes.backstageLabel.textContent, '開啟後台模式');
    console.log('PASS: 教學品質檢查 view kept out of the report, teacher names and optional codes, comparison page and ?qa switch');
}
