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

    // Milestone over the whole training: one curve in date order, split into station segments; each
    // station change records the dip, whether it is large (a level or more), and whether the new
    // station ended at least where the previous one did.
    {
        const { computeMilestoneJourney } = require('../analysis.js');
        const [journey] = computeMilestoneJourney([
            record({ date: '2025-01-01', instrumentType: 'X-ray', milestoneLevels: levels(2) }),
            record({ date: '2025-02-01', instrumentType: 'X-ray', milestoneLevels: levels(4) }),
            record({ date: '2025-03-01', instrumentType: 'CT', milestoneLevels: levels(3.5), teacherName: '教師乙' }),
            record({ date: '2025-04-01', instrumentType: 'CT', milestoneLevels: levels(4) }),
            record({ date: '2025-05-01', instrumentType: 'MRI', milestoneLevels: levels(1) }),
            record({ date: '2025-06-01', instrumentType: 'MRI', milestoneLevels: levels(3) }),
            record({ type: 'EPA', date: '2025-06-02', instrumentType: 'MRI', opaScores: { 1: '4', 2: '4', 3: '4' } })
        ]);
        assert.deepEqual(journey.segments.map(item => [item.station, item.first, item.last, item.count]),
            [['一般攝影', 2, 4, 2], ['CT', 3.5, 4, 2], ['MRI', 1, 3, 2]]);
        assert.deepEqual(journey.changes.map(item => [item.from, item.to, item.change, item.large, item.recovered]),
            [['一般攝影', 'CT', -0.5, false, true], ['CT', 'MRI', -3, true, false]]);
        assert.equal(journey.points[2].teacher, '教師乙');
        assert.equal(journey.points[0].core.length, 5);
        assert.equal(journey.first, 2);
        assert.equal(journey.last, 3);
    }

    console.log('PASS: station growth aliases, within-station comparisons, EPA crossing, flags, and skipped records');
}

// ===== Consistency checks =====
{
    const assert = require('node:assert/strict');
    const { computeConsistency, compareTeachers, EXPECTED_COUNTS, isDiagnosticStation } = require('../analysis.js');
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

    // Only the five 放射診斷 stations are checked: other stations get no row and no finding, and
    // non-observation forms are not counted.
    {
        const [result] = computeConsistency([
            form({ instrumentType: '心導管', feedbackGood: '', feedbackNeeds: '' }),
            form({ instrumentType: '放射治療', feedbackGood: '', feedbackNeeds: '' }),
            form({ type: '輔導紀錄', instrumentType: 'CT', feedbackGood: '', feedbackNeeds: '' })
        ]);
        assert.deepEqual(result.opportunity, []);
        assert.deepEqual(result.feedback, []);
        assert.deepEqual(computeConsistency([form({ instrumentType: '核子醫學', feedbackGood: '' })]), [], 'a trainee with no diagnostic forms gets no result');
        assert.deepEqual(['X-ray', '一般診斷攝影-第一季', '一般診斷攝影-第二季', 'CT', 'MRI', 'Angio', 'Mammo', 'BMD', '放射治療', '核子醫學'].map(isDiagnosticStation),
            [true, true, true, true, true, true, true, false, false, false]);
    }

    // Text reused from another station still counts against the diagnostic form that repeats it.
    {
        const passage = '上檢查床前給予病患適時的衛教，檢查過程中告知切勿移動身體';
        const [result] = computeConsistency([
            form({ instrumentType: 'Special', type: 'Mini-CEX', date: '2026-01-01', feedbackGood: passage }),
            form({ instrumentType: 'Angio', type: 'Mini-CEX', date: '2026-02-01', feedbackGood: passage })
        ]);
        assert.deepEqual(issues(result.feedback, '重複使用相同回饋').map(item => item.station), ['Angio']);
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

    // A Milestone dip of a level or more at a station change goes to the QA view; a small dip does not.
    {
        const milestone = (station, date, level, teacher) => form({ type: 'Milestone', instrumentType: station, date, teacherName: teacher, milestoneLevels: levels(level) });
        const [result] = computeConsistency([
            milestone('CT', '2026-01-01', '3', '教師甲'), milestone('CT', '2026-02-01', '4', '教師甲'),
            milestone('MRI', '2026-03-01', '3.5', '教師乙'), milestone('MRI', '2026-04-01', '4', '教師乙'),
            milestone('Angio', '2026-05-01', '2', '教師丙'), milestone('Angio', '2026-06-01', '3', '教師丙')
        ]);
        const drops = issues(result.scoring, '換站時 Milestone 大幅下降');
        assert.equal(drops.length, 1);
        assert.equal(drops[0].station, 'Angio');
        assert.equal(drops[0].teacher, '教師丙');
        assert.match(drops[0].detail, /MRI 最後 L4（教師乙，2026-04-01）→ Angio 第一次 L2（教師丙，2026-05-01），降 2 級/);
    }

    // Feedback field by field: stock phrases and 「無」 in one field, a field that is only an item name,
    // a pasted order, one point written twice, two equal fields, and reuse on a later form.
    {
        const epa = (date, feedbacks) => form({ date, type: 'EPA', feedbackGood: '', feedbackNeeds: '', opaScores: { 1: '3a', 2: '3a', 3: '3a' }, opaFeedbacks: feedbacks });
        const [result] = computeConsistency([
            epa('2026-01-01', { 1: '無', 2: '若遇到儀器故障先安置病人再找組員協助', 3: '注意病人安全' }),
            epa('2026-01-02', { 1: '檢查項目： CT, Chest (With Contrast) 檢查目的： staging', 2: '擺位正確，bolus tracking ROI 位置適當', 3: '影像處理與品質保證' }),
            form({ date: '2026-01-03', feedbackGood: '1.能理解Spectrum image的用途 2.能Spectrum image的用途', feedbackNeeds: '1. 正面從L5-S1在片下緣，可以IC下2指對片下緣。2. 側面從L5-S1在片下緣，故可以IC下4-5指對片下緣。' }),
            form({ date: '2026-01-04', feedbackGood: '確實核對病人並說明吸氣閉氣', feedbackNeeds: '確實核對病人並說明吸氣閉氣' }),
            epa('2026-01-05', { 1: '無', 2: '擺位正確，bolus tracking ROI 位置適當', 3: '病人起身時協助並詢問有無頭暈' }),
            form({ date: '2026-01-06', feedbackGood: '能主動核對病人資料，詢問病人是否知道檢查項目，並確認同意書', feedbackNeeds: '解剖位置需再熟悉' }),
            form({ date: '2026-01-07', feedbackGood: '能主動核對病人資料，詢問病人是否知道檢查項目並確認同意書簽署。', feedbackNeeds: '解剖位置需再熟悉血管分支' })
        ]);
        const on = (date, name) => result.feedback.filter(item => item.date === date && item.issue === name);
        assert.match(on('2026-01-01', '空泛欄位')[0].detail, /OPA1「無」、OPA3「注意病人安全」/);
        assert.match(on('2026-01-02', '貼上檢查單')[0].detail, /^OPA1是檢查單內容/);
        assert.match(on('2026-01-02', '只寫項目名稱')[0].detail, /OPA3「影像處理與品質保證」/);
        assert.equal(on('2026-01-03', '同一欄重複').length, 1, 'parallel points with different numbers are not a repeat');
        assert.match(on('2026-01-03', '同一欄重複')[0].detail, /^表現良好同一點寫了兩次/);
        assert.match(on('2026-01-04', '同表各欄相同')[0].detail, /表現良好 與 建議加強/);
        assert.match(on('2026-01-05', '重複使用相同回饋')[0].detail, /OPA2與 2026-01-02 EPA OPA2/);
        assert.equal(on('2026-01-05', '重複使用相同回饋')[0].detail.includes('OPA1'), false, '「無」 is empty, not a reuse');
        assert.match(on('2026-01-07', '重複使用相同回饋')[0].detail, /表現良好幾乎同 2026-01-06 DOPS 表現良好/);
        assert.equal(on('2026-01-07', '重複使用相同回饋')[0].detail.includes('建議加強'), false, 'short fields need an exact match');
        assert.equal(on('2026-01-06', '重複使用相同回饋').length, 0);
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

    // Growth readings: the target is 4 and 3a is the official minimum; each OPA reports where its latest
    // level stands against both.
    {
        const { computeStationGrowth } = require('../analysis.js');
        const rows = computeStationGrowth([
            form({ type: 'EPA', date: '2026-01-01', opaScores: { 1: '2b', 2: '2b', 3: '3a' } }),
            form({ type: 'EPA', date: '2026-02-01', opaScores: { 1: '4', 2: '3c', 3: '2b' } })
        ]);
        const opa = rows[0].epa.opa;
        assert.deepEqual(opa.map(item => item.target), [7, 7, 7]);
        assert.deepEqual(opa.map(item => item.reach), ['達 4', '達 3a 未達 4', '未達 3a']);
        assert.deepEqual(opa.map(item => item.status), ['剛達標', '進步中未達標', '持平或下降']);
    }

    // DOPS–EPA gaps: EPA jumps while DOPS stays flat; DOPS stays high while EPA is still below the
    // official PGY minimum 3a, at every station. Being below the target 4 is not a contradiction.
    {
        const dops = (station, scores, student = '學員甲') => scores.map((score, i) => form({ studentName: student, instrumentType: station, date: `2026-0${i < 9 ? '1' : '2'}-${String((i % 9) + 1).padStart(2, '0')}`, scoreRaw: String(score) }));
        // OPA1 and OPA3 sit low on purpose: DOPS is set against OPA2 (執行檢查) only.
        const epa = (station, date, score, teacher = '教師甲', student = '學員甲') => form({ studentName: student, instrumentType: station, type: 'EPA', date, teacherName: teacher, opaScores: { 1: '1', 2: score, 3: '1' } });
        const results = computeConsistency([
            ...dops('MRI', [76, 75, 77, 78, 77, 78]),
            epa('MRI', '2026-01-02', '2a', '教師甲'), epa('MRI', '2026-02-05', '3c', '教師乙'),
            ...dops('CT', [84, 85, 86, 86, 87, 86]),
            epa('CT', '2026-01-02', '2a'), epa('CT', '2026-02-05', '2b'),
            ...dops('X-ray', [84, 85, 86, 86, 87, 86]),
            epa('X-ray', '2026-01-02', '3b'), epa('X-ray', '2026-02-05', '3c'),
            // Both rise together: no finding.
            ...dops('Angio', [74, 78, 80, 84, 86, 88]),
            epa('Angio', '2026-01-02', '3a'), epa('Angio', '2026-02-05', '4'),
            // CT at 3a has reached the minimum: no finding.
            ...dops('CT', [84, 85, 86, 86, 87, 86], '學員乙'),
            epa('CT', '2026-01-02', '2b', '教師甲', '學員乙'), epa('CT', '2026-02-05', '3a', '教師甲', '學員乙')
        ]);
        const result = results.find(item => item.student === '學員甲');
        const other = results.find(item => item.student === '學員乙');
        const gaps = issues(result.scoring, 'DOPS 與 EPA 落差');
        assert.deepEqual(gaps.map(item => item.station).sort(), ['CT', 'MRI']);
        assert.match(gaps.find(item => item.station === 'MRI').detail, /DOPS 平均 76 → 77.7（幾乎持平），EPA OPA2（執行檢查）卻從 2a 升到 3c；EPA 評分教師：教師甲→教師乙/);
        assert.match(gaps.find(item => item.station === 'CT').detail, /DOPS 最後 3 張平均 86.3（偏高），最近一次 EPA OPA2（執行檢查）仍為 2b，未達 3a（公版 PGY 最低要求）/);
        assert.equal(issues(other.scoring, 'DOPS 與 EPA 落差').length, 0);
    }

    // DOPS and Mini-CEX high at a finished station while OPA2 stays at 3a–3c: 3a/3b 明顯未放手,
    // 3c 接近獨立. A station still running, too few Mini-CEX, or OPA2 at 4 gives no finding.
    {
        const station = (name, student, opa2, { start = 1, miniCex = [86, 87, 88], dopsScores = [85, 86, 87] } = {}) => [
            ...dopsScores.map((score, i) => form({ studentName: student, instrumentType: name, type: 'DOPS', date: `2026-0${start}-0${i + 1}`, scoreRaw: String(score) })),
            ...miniCex.map((score, i) => form({ studentName: student, instrumentType: name, type: 'Mini-CEX', date: `2026-0${start}-1${i}`, scoreRaw: String(score) })),
            form({ studentName: student, instrumentType: name, type: 'EPA', date: `2026-0${start}-20`, opaScores: { 1: '3b', 2: opa2, 3: '3b' } })
        ];
        const results = computeConsistency([
            ...station('CT', '學員甲', '3a', { start: 1 }),
            ...station('MRI', '學員甲', '3c', { start: 3 }),
            ...station('Angio', '學員甲', '4', { start: 5 }),
            // Running: the last form is within 30 days of the trainee's newest record.
            ...station('Mammo', '學員甲', '3b', { start: 6 }),
            ...station('CT', '學員乙', '3b', { start: 1, miniCex: [90] }),
            ...station('MRI', '學員乙', '3b', { start: 3, miniCex: [84, 84, 84] }),
            form({ studentName: '學員乙', instrumentType: 'Angio', type: 'DOPS', date: '2026-06-01', scoreRaw: '80' })
        ]);
        const mine = issues(results.find(item => item.student === '學員甲').scoring, 'DOPS、Mini-CEX 高分但未放手');
        assert.deepEqual(mine.map(item => [item.station, item.detail.split('：')[0]]), [['CT', '明顯未放手'], ['MRI', '接近獨立']]);
        assert.match(mine[0].detail, /DOPS 最後 3 張平均 86、Mini-CEX 最後 3 張平均 87，最後一次 EPA OPA2（執行檢查）為 3a，未達目標 4/);
        assert.equal(issues(results.find(item => item.student === '學員乙').scoring, 'DOPS、Mini-CEX 高分但未放手').length, 0);
    }

    // UGY (實習生) only need EPA 1 (僅隨側觀察): growth reads against 1, and the rules that judge EPA
    // against 3a or 4 leave them out. The same records marked PGY still raise every finding.
    {
        const { computeStationGrowth, computeTeacherReview } = require('../analysis.js');
        const trainee = (student, program) => [
            ...[85, 86, 87, 86, 87, 88].map((score, i) => form({ studentName: student, trainingProgram: program, date: day(i), scoreRaw: String(score) })),
            ...[86, 87, 88].map((score, i) => form({ studentName: student, trainingProgram: program, type: 'Mini-CEX', date: day(i + 6), scoreRaw: String(score) })),
            form({ studentName: student, trainingProgram: program, type: 'Milestone', date: '2026-01-20', milestoneLevels: levels('4') }),
            form({ studentName: student, trainingProgram: program, type: 'EPA', date: '2026-01-10', opaScores: { 1: '1', 2: '2a', 3: '1' } }),
            form({ studentName: student, trainingProgram: program, type: 'EPA', date: '2026-01-20', opaScores: { 1: '2a', 2: '2b', 3: '2a' } }),
            // A later station so CT counts as finished.
            form({ studentName: student, trainingProgram: program, instrumentType: 'MRI', date: '2026-04-01', scoreRaw: '80' })
        ];
        const records = [...trainee('實習生', '醫事放射UGY'), ...trainee('新進人員', 'PGY')];
        const results = computeConsistency(records);
        const ugy = results.find(item => item.student === '實習生');
        const pgy = results.find(item => item.student === '新進人員');
        assert.equal(ugy.program, 'UGY');
        assert.equal(pgy.program, 'PGY');
        const raised = result => ['DOPS 與 EPA 落差', 'Milestone 與 EPA 落差'].map(name => issues(result.scoring, name).length);
        assert.deepEqual(raised(pgy), [1, 1]);
        assert.deepEqual(raised(ugy), [0, 0]);

        const growth = computeStationGrowth(records).filter(row => row.station === 'CT');
        const ugyRow = growth.find(row => row.student === '實習生');
        assert.equal(ugyRow.program, 'UGY');
        assert.deepEqual(ugyRow.epa.opa.map(item => item.target), [1, 1, 1]);
        assert.deepEqual(ugyRow.epa.opa.map(item => item.reach), ['達 1', '達 1', '達 1']);
        // UGY have no Milestone target: no items counted as reached, and the reading is a plain change.
        assert.equal(ugyRow.milestone.target, null);
        assert.equal(ugyRow.milestone.metCount, null);
        assert.equal(growth.find(row => row.student === '新進人員').milestone.target, 4);
        const { computeMilestoneJourney } = require('../analysis.js');
        const journeys = computeMilestoneJourney(records);
        assert.equal(journeys.find(item => item.student === '實習生').target, null);
        assert.equal(journeys.find(item => item.student === '新進人員').target, 4);
        assert.deepEqual(growth.find(row => row.student === '新進人員').epa.opa.map(item => item.reach), ['未達 3a', '未達 3a', '未達 3a']);
        // A trainee with no 訓練類別 is read as PGY, as before.
        assert.equal(computeStationGrowth(trainee('未標示', '')).find(row => row.station === 'CT').program, 'PGY');

        const matrix = computeTeacherReview(records).releaseMatrix;
        assert.equal(matrix.rows.find(row => row.student === '實習生').program, 'UGY');
    }

    // 放射治療 EPAs rate the whole task once (the export puts it in OPA1); 核醫 PET/CT and SPECT, both filed
    // under 核醫造影, are separate tasks and never one station's two attempts.
    {
        const { computeStationGrowth, isWholeTaskStation } = require('../analysis.js');
        const epa = (title, instrumentType, date, opaScores) => form({ type: 'EPA', title, instrumentType, date, trainingProgram: 'UGY', opaScores });
        const rows = computeStationGrowth([
            epa('EPA5-放射治療計畫-臺灣醫事放射職類可信賴專業活動評量表單(放射治療)', '放射治療計畫', '2026-09-09', { 1: '1', 2: '', 3: '' }),
            epa('EPA1-正子電腦斷層造影檢查(PET/CT)', '核醫造影', '2026-11-02', { 1: '2a', 2: '2a', 3: '2a' }),
            epa('EPA2-單光子斷層造影檢查(SPECT)', '核醫造影', '2026-11-03', { 1: '2a', 2: '2b', 3: '2a' }),
            form({ type: 'DOPS', instrumentType: '核醫造影', date: '2026-11-04', scoreRaw: '80', trainingProgram: 'UGY' })
        ]);
        const plan = rows.find(row => row.station === '放射治療計畫');
        assert.equal(plan.epa.wholeTask, true);
        assert.equal(plan.epa.opa[0].last, 1);
        assert.deepEqual(['PET/CT', 'SPECT'].map(name => rows.find(row => row.station === name).epa.count), [1, 1]);
        assert.equal(rows.find(row => row.station === 'PET/CT').epa.wholeTask, false);
        assert.ok(!rows.some(row => row.station === '核醫造影' && row.epa.count), 'no merged 核醫造影 EPA station');
        assert.deepEqual(['放射治療', '模具製作', '模擬攝影', '放射治療品保', '放射治療計畫', 'CT', '核醫造影'].map(isWholeTaskStation),
            [true, true, true, true, true, false, false]);
    }

    // UGY rotations are short: one form per station reads as 單次評量, not 資料不足; a form with no levels
    // is 未評. PGY with one form is still 資料不足.
    {
        const { computeStationGrowth } = require('../analysis.js');
        const station = program => [
            form({ type: 'EPA', instrumentType: 'MRI', trainingProgram: program, opaScores: { 1: '2b', 2: '2a', 3: '' } }),
            form({ type: 'Milestone', instrumentType: 'MRI', trainingProgram: program, milestoneLevels: levels('2') }),
            form({ type: 'Milestone', instrumentType: 'CT', trainingProgram: program, milestoneLevels: {} })
        ];
        const read = program => {
            const rows = computeStationGrowth(station(program));
            const mri = rows.find(row => row.station === 'MRI');
            return [mri.milestone.status, ...mri.epa.opa.map(item => item.status), rows.find(row => row.station === 'CT').milestone.status];
        };
        assert.deepEqual(read('UGY'), ['單次評量', '單次評量', '單次評量', '未評', '未評']);
        assert.deepEqual(read('PGY'), ['資料不足', '資料不足', '資料不足', '未評', '資料不足']);
        // PGY rotate through 放射治療 and 核醫 briefly too: one form there is 單次評量 as well.
        const short = computeStationGrowth([
            form({ type: 'EPA', title: 'EPA1-放射治療輔具製作(放射治療)', instrumentType: '模具製作', trainingProgram: 'PGY', opaScores: { 1: '3a', 2: '', 3: '' } }),
            form({ type: 'EPA', title: 'EPA1-正子電腦斷層造影檢查(PET/CT)', instrumentType: '核醫造影', trainingProgram: 'PGY', opaScores: { 1: '3a', 2: '3a', 3: '3a' } })
        ]);
        assert.deepEqual(short.map(row => row.epa.opa[0].status), ['單次評量', '單次評量']);
    }

    // Release gaps leave UGY out even when DOPS and Mini-CEX stay high and OPA2 stops at 3a–3c.
    {
        const station = (student, program) => [
            ...[85, 86, 87].map((score, i) => form({ studentName: student, trainingProgram: program, date: `2026-01-0${i + 1}`, scoreRaw: String(score) })),
            ...[86, 87, 88].map((score, i) => form({ studentName: student, trainingProgram: program, type: 'Mini-CEX', date: `2026-01-1${i}`, scoreRaw: String(score) })),
            form({ studentName: student, trainingProgram: program, type: 'EPA', date: '2026-01-20', opaScores: { 1: '3b', 2: '3a', 3: '3b' } }),
            form({ studentName: student, trainingProgram: program, instrumentType: 'MRI', date: '2026-04-01', scoreRaw: '80' })
        ];
        const results = computeConsistency([...station('實習生', 'UGY'), ...station('新進人員', 'PGY')]);
        const released = student => issues(results.find(item => item.student === student).scoring, 'DOPS、Mini-CEX 高分但未放手').length;
        assert.equal(released('新進人員'), 1);
        assert.equal(released('實習生'), 0);
    }

    // A 3c or higher OPA whose comment says steps are sometimes missed; 「不會漏」 is praise.
    {
        const [result] = computeConsistency([
            form({ type: 'EPA', date: '2026-01-01', opaScores: { 1: '3c', 2: '4', 3: '3b' },
                opaFeedbacks: { 1: '環境清潔有時候會疏漏', 2: '細節都不會漏掉', 3: '偶爾忘記歸位' } })
        ]);
        const slips = issues(result.comment, '高等級但評語指出有時會遺漏');
        assert.equal(slips.length, 1);
        assert.match(slips[0].detail, /OPA1（檢查前準備）為 3c，評語寫「有時候會疏漏」/);
    }

    // By teacher: listed findings grouped into four kinds, plus habits counted per teacher.
    {
        const { computeTeacherReview } = require('../analysis.js');
        const praise = '擺位熟練，能獨立完成檢查流程與衛教';
        const review = computeTeacherReview([
            // 教師甲: the same long OPA comment for two trainees at different levels.
            form({ studentName: '學員甲', teacherName: '教師甲', type: 'EPA', date: '2026-01-05', opaScores: { 1: '3a', 2: '3a', 3: '3a' }, opaFeedbacks: { 1: '能確認醫囑與病人辨識，說明檢查流程清楚', 2: '', 3: '' } }),
            form({ studentName: '學員乙', teacherName: '教師甲', type: 'EPA', date: '2026-01-06', opaScores: { 1: '3c', 2: '3a', 3: '3a' }, opaFeedbacks: { 1: '能確認醫囑與病人辨識，說明檢查流程清楚', 2: '', 3: '' } }),
            // 教師乙: same-day DOPS and Mini-CEX with the same text and score; a low score with praise.
            form({ studentName: '學員甲', teacherName: '教師乙', type: 'DOPS', date: '2026-01-10', scoreRaw: '80', feedbackGood: '表現良好，態度積極' }),
            form({ studentName: '學員甲', teacherName: '教師乙', type: 'Mini-CEX', date: '2026-01-10', scoreRaw: '80', feedbackGood: '表現良好，態度積極' }),
            form({ studentName: '學員甲', teacherName: '教師乙', type: 'DOPS', title: 'DOPS-學中', date: '2026-01-12', scoreRaw: '72', feedbackGood: praise }),
            form({ studentName: '學員甲', teacherName: '教師乙', type: 'DOPS', title: 'DOPS-學前', date: '2026-01-13', scoreRaw: '72', feedbackGood: praise }),
            // 教師丙: Milestone L2 and EPA 3b within a week; and a 3c comment with supervision words.
            form({ studentName: '學員乙', teacherName: '教師丙', instrumentType: 'MRI', type: 'Milestone', date: '2026-02-01', milestoneLevels: Object.fromEntries(TARGET_MILESTONES.map(name => [name, 2])) }),
            form({ studentName: '學員乙', teacherName: '教師丙', instrumentType: 'MRI', type: 'EPA', date: '2026-02-05', opaScores: { 1: '3b', 2: '3c', 3: '3b' }, opaFeedbacks: { 1: '', 2: '仍需協助', 3: '' } }),
            // Not checked: outside the five diagnostic stations.
            form({ studentName: '學員乙', teacherName: '教師丁', instrumentType: '放射治療', type: 'DOPS', date: '2026-02-06', scoreRaw: '70', feedbackGood: praise })
        ]);
        const by = name => review.teachers.find(row => row.teacher === name);
        assert.equal(by('教師甲').habits.sameText.length, 1);
        assert.deepEqual(by('教師甲').habits.sameText[0].uses.map(use => use.rating), ['OPA1 3a', 'OPA1 3c']);
        assert.deepEqual(by('教師乙').habits.sameDay.map(pair => [pair.sameScore, pair.sameText]), [[true, true]]);
        assert.deepEqual(by('教師乙').habits.lowPraise.map(item => item.date), ['2026-01-12'], '學前 forms are left out');
        assert.equal(by('教師丙').habits.milestoneEpa.length, 1);
        assert.equal(by('教師丙').categories.comment, 1);
        assert.equal(by('教師丙').findings[0].student, '學員乙');
        assert.equal(by('教師丁'), undefined);
        assert.deepEqual(review.categories.map(item => item.label), ['評語與等級不符', '不同評量互相矛盾', 'Milestone 全項同分', '換教師或換站時等級跳動']);
        assert.equal(review.teachers[0].teacher, '教師丙', 'teachers with listed findings come first');

        // Grids and heat map: station columns in the official order; the last OPA2 per station.
        assert.deepEqual(review.releaseMatrix.stations, ['CT', 'MRI']);
        const second = review.releaseMatrix.rows.find(row => row.student === '學員乙');
        assert.equal(second.cells.MRI.label, '3c');
        assert.equal(second.cells.MRI.teacher, '教師丙');
        assert.equal(second.cells.CT.label, '3a');
        assert.deepEqual(review.opportunityMatrix.stations, ['CT', 'MRI']);
        assert.equal(review.opportunityMatrix.rows.find(row => row.student === '學員甲').cells.MRI, null);
        assert.equal(typeof review.opportunityMatrix.rows[0].cells.CT.ratio, 'number');
        assert.deepEqual(review.heatmapColumns.map(column => column.label).slice(-3), ['回饋空白', '回饋空泛', '回饋重複']);
        const heat = review.heatmap.find(row => row.teacher === '教師丙');
        assert.equal(heat.values.comment, 50, '1 finding on 2 forms is 50 per 100');
        assert.equal(review.heatmap.find(row => row.teacher === '教師丁'), undefined);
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
                opaFeedbacks: { 1: '擺位時仍需協助', 2: '至 PACS 檢查有無遺漏', 3: '' } })
        ]);
        assert.deepEqual(result.comment.map(item => item.issue), ['高等級但評語指出仍需監督', '低等級但沒有改善建議']);
        assert.match(result.comment[0].detail, /OPA1（檢查前準備）為 4，評語寫「需協助/);
        assert.match(result.comment[1].detail, /OPA3（檢查後處置）為 2b/);
    }

    // Level wording from the official scale: only other levels' wording is raised (lower than the level
    // given, or two levels and more above it); mixed wording, the level's own wording and future
    // sentences are not.
    {
        const [result] = computeConsistency([
            form({ type: 'EPA', date: '2026-01-01', opaScores: { 1: '3b', 2: '3c', 3: '3c' },
                opaFeedbacks: { 1: '偶爾有漏，需要逐項確認。', 2: '學生在指導下能完成各部位檢查', 3: '影像後處理僅需重點確認' } }),
            form({ type: 'EPA', date: '2026-01-02', opaScores: { 1: '2a', 2: '2b', 3: '3a' },
                opaFeedbacks: { 1: '已可以獨立確認基本資料', 2: '仍須教師監督，適時協助', 3: '大部分常規的檢查都可獨力完成' } }),
            form({ type: 'EPA', date: '2026-01-03', opaScores: { 1: '3b', 2: '5', 3: '3a' },
                opaFeedbacks: { 1: '常規檢查可以獨立作業，少見檢查需逐項確認，整體而言重點確認', 2: '核心實務優異。以期在獨立作業與教學時更全面', 3: '尚無法獨立完成擺位' } })
        ]);
        const below = issues(result.comment, '評語用語低於所給等級');
        const above = issues(result.comment, '評語用語高於所給等級');
        assert.deepEqual(below.map(item => item.detail.slice(0, 18)), [
            'OPA1（檢查前準備）為 3b，評語寫「逐項確', 'OPA2（執行檢查）為 3c，評語寫「在指導下」', 'OPA3（檢查後處置）為 3c，評語寫「重點確'
        ].map(text => text.slice(0, 18)));
        assert.match(below[0].detail, /「逐項確認」（3a）/);
        assert.match(below[1].detail, /「在指導下」（2a–2b）/);
        assert.deepEqual(above.map(item => item.date), ['2026-01-02', '2026-01-02']);
        assert.match(above[0].detail, /OPA1（檢查前準備）為 2a，評語寫「獨立確認」（4）/);
        assert.match(above[1].detail, /OPA3（檢查後處置）為 3a，評語寫「獨力完成」（4）/);
        // 「在指導下」 at 3c is raised once, as level wording, not again as 「仍需監督」.
        assert.equal(issues(result.comment, '高等級但評語指出仍需監督').length, 0);
    }

    // 「適時協助病人」「在旁協助醫師」 describe the trainee helping someone, not the level; 「在老師指導下」
    // counts like 「在教師指導下」.
    {
        const [result] = computeConsistency([
            form({ type: 'EPA', date: '2026-01-01', opaScores: { 1: '3a', 2: '3c', 3: '3b' },
                opaFeedbacks: { 1: '有適時協助病人上下檢查台', 2: '在老師指導下完成檢查', 3: '能在旁協助醫師完成穿刺' } })
        ]);
        const below = issues(result.comment, '評語用語低於所給等級');
        assert.equal(below.length, 1);
        assert.match(below[0].detail, /OPA2（執行檢查）為 3c，評語寫「在老師指導下」（2a–2b）/);
    }

    // A DOPS or Mini-CEX score whose comment says the procedure has not been done; CbD discusses a case
    // and is not checked, nor is a form without a score.
    {
        const [result] = computeConsistency([
            form({ scoreRaw: '73', feedbackNeeds: '儀器操作端還未開始操作，需再熟悉操作流程' }),
            form({ type: 'Mini-CEX', scoreRaw: '73', date: '2026-01-02', feedbackNeeds: '因還未實際操作，臨床操作還需再熟練' }),
            form({ type: 'CbD', scoreRaw: '80', date: '2026-01-03', feedbackNeeds: '尚未操作過此檢查' }),
            form({ scoreRaw: '', date: '2026-01-04', feedbackNeeds: '還未操作' })
        ]);
        const notDone = issues(result.comment, '有分數但評語說未實際操作');
        assert.deepEqual(notDone.map(item => item.type), ['DOPS', 'Mini-CEX']);
        assert.match(notDone[0].detail, /^73 分，建議加強寫「還未開始操作」/);
        assert.match(notDone[1].detail, /「還未實際操作」/);
        assert.match(notDone[0].detail, /NA 不足以評量/);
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
        assert.deepEqual(result.copies, []);
    }

    // The same long passage in two trainees' forms is listed with its teacher; short stock lines are not.
    {
        const passage = '取栓的導管，雖知道導管擺放的地方，但還需再多熟悉名字';
        const result = compareTeachers([
            form({ studentName: '學員甲', teacherName: '教師丙', instrumentType: 'Angio', date: '2026-02-01', feedbackGood: passage, feedbackNeeds: '注意病人安全' }),
            form({ studentName: '學員乙', teacherName: '教師丙', instrumentType: 'Angio', date: '2026-05-01', feedbackGood: `${passage}。`, feedbackNeeds: '注意病人安全' })
        ]);
        assert.equal(result.copies.length, 1);
        assert.deepEqual(result.copies[0].students, ['學員甲', '學員乙']);
        assert.deepEqual(result.copies[0].uses.map(use => [use.date, use.field]), [['2026-02-01', '表現良好'], ['2026-05-01', '表現良好']]);
        const reasons = Object.fromEntries(result.calibration.map(item => [item.teacher, item.reasons]));
        assert.ok(reasons['教師丙'].includes('相同回饋出現在不同學員 1 段'));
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
    for (const file of ['import.js', 'analysis.js', 'app.js']) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
    }
    const run = code => vm.runInContext(code, context);
    const levels = value => Object.fromEntries(run('TARGET_MILESTONES').map(key => [key, value]));
    const base = { studentName: '測試學員', scoreRaw: '', opaFeedbacks: {}, formFields: [] };
    const fixture = [
        { ...base, type: 'Milestone', title: 'Milestone', instrumentType: 'CT', date: '2026-01-01', teacherName: '教師甲', milestoneLevels: levels('2') },
        { ...base, type: 'Milestone', title: 'Milestone', instrumentType: 'CT', date: '2026-02-01', teacherName: '教師乙', milestoneLevels: levels('4') },
        { ...base, type: 'EPA', title: 'EPA1-電腦斷層', instrumentType: 'CT', date: '2026-02-15', teacherName: '教師甲', opaScores: { 1: '2b', 2: '2b', 3: '2b' } },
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
    // 成長總覽 already draws Milestone and EPA per station, so their per-station chart pages are left out.
    assert.ok(!cards.some(card => /歷次趨勢|最近一次信賴等級/.test(card.innerHTML)), 'no repeated Milestone / EPA trend pages');
    assert.ok(!cards.some(card => card.innerHTML.includes('Milestone 核心能力成長')), 'no radar page either');

    const html = cards[growthIndex].innerHTML;
    assert.doesNotMatch(html, /詳細數據|growth-table/, 'the per-station table is backstage only');
    // The per-station table lives on the 後台 consistency page.
    run("createConsistencyPage('測試學員', fixture, 'qaGrid')");
    const qaPage = nodes.qaGrid.children.map(card => card.innerHTML).join('');
    assert.match(qaPage, /四、各站成長數據/);
    assert.match(qaPage, /<details class="growth-details"><summary>詳細數據/, 'folded on the consistency page');
    const details = run('growthDetailsHtml(computeStationGrowth(fixture))');
    assert.match(details, /站別/);
    assert.match(details, /Milestone 起→終/);
    assert.match(details, /EPA OPA1–3 起→終/);
    assert.match(details, /平均/);
    assert.match(details, /Δ/);
    assert.match(details, /達標.*12/);
    assert.match(details, /跨 3a/);
    assert.match(details, /核心能力 Δ/);
    assert.match(details, /最近一次達標 12\/12 項/);
    assert.match(details, /全項同分：Milestone 2 張/);
    assert.doesNotMatch(details, /起點已在 3a 以上/, 'a 2b start is reported as a crossing, not as already above');
    assert.match(details, /換教師/);
    assert.match(details, /全項同分/);
    assert.match(details, /持平：見 DOPS 建議/);
    assert.match(details, /建議加強血管解剖判讀。/);
    assert.match(html, /換站後從較低等級開始是預期中的/);
    assert.match(html, /公版 PGY 最低要求 3a/, 'the 3a minimum is drawn as a second reference line');
    assert.match(html, /Milestone 多為各站共同的項目，所以整個訓練期連成一條/);
    assert.match(details, /growth-status/);
    // Charts: an EPA grid (one panel per OPA and station, never joined) and one Milestone curve for the
    // whole training, with the five core competencies hidden until ticked.
    assert.equal((html.match(/<svg /g) || []).length, 7, 'EPA grid, Milestone curve, and one sub-item chart per core');
    const [epaSvg, milestoneSvg, ...itemSvgs] = html.match(/<svg [\s\S]*?<\/svg>/g);
    assert.match(html, /EPA 信賴等級：各站、各 OPA 分開看/);
    assert.doesNotMatch(html, /最低者|最低項/, 'no lowest-OPA reading anywhere on the page');
    assert.equal((epaSvg.match(/class="growth-svg-station"/g) || []).length, 1, 'only the station with EPA gets a column');
    assert.equal((epaSvg.match(/class="growth-svg-badge"[^>]*>剛達標</g) || []).length, 3, 'one reading per OPA panel');
    assert.equal((epaSvg.match(/<path /g) || []).length, 3, 'one line per panel, none across panels');
    assert.match(epaSvg, /<title>換教師：教師甲 → 教師乙<\/title>/, 'the teacher change is marked inside the panel');
    assert.match(html, /需直接監督（2b 以下）/);
    assert.match(html, /Milestone 整個訓練期（12 項平均，L2 → L3）/);
    assert.match(milestoneSvg, />CT</);
    assert.match(milestoneSvg, />Angio</);
    assert.match(milestoneSvg, /stroke-dasharray="4 4"><title>換站 CT → Angio：-1<\/title>/, 'the station change is a dashed link');
    assert.match(milestoneSvg, /class="growth-svg-target">目標</);
    assert.match(milestoneSvg, /<g class="milestone-core">/);
    assert.equal((milestoneSvg.match(/<title>[^<]*醫學影像知識 L/g) || []).length, 4, 'each competency has a point per form');
    assert.match(html, /<figure class="growth-chart milestone-journey">/, 'the five competencies start hidden');
    assert.match(html, /顯示 5 項核心能力/);
    // The sub-items as lines, one chart per core competency, hidden until ticked.
    assert.match(html, /<figure class="growth-chart milestone-items">/, 'the sub-items start hidden');
    assert.match(html, /顯示 12 個細項/);
    assert.equal(itemSvgs.length, 5);
    assert.match(html, /<strong>醫學影像知識<\/strong><span><i[^>]*><\/i>放射診斷造影相關知識能力<\/span><span><i[^>]*><\/i>儀器品保與輻射安全<\/span>/, 'each chart names its sub-items');
    assert.equal((itemSvgs[2].match(/<title>2026-01-01 /g) || []).length, 5, '病人照護核心 has five sub-item lines');
    assert.match(itemSvgs[0], /stroke-dasharray="4 4"><title>換站 CT → Angio：放射診斷造影相關知識能力 L4 → L3<\/title>/, 'a station change is a dashed link per sub-item');
    assert.match(itemSvgs[4], /責任擔當 L/);
    assert.match(html, new RegExp(`fill="${run('ATTEMPT_DARK_HEX')}"`, 'i'), 'the latest attempt uses the dark end of the ramp');

    // A UGY trainee: the line sits at 1 (僅隨側觀察), with no 3a line, no supervision zone and no PGY legend.
    context.ugyFixture = fixture.map(record => ({ ...record, studentName: '實習生', trainingProgram: 'UGY' }));
    run('generateExhibitionDashboard({ refreshSelector: false, reportRecords: ugyFixture })');
    const ugyHtml = nodes.chartGrid.children.find(card => card.innerHTML.includes('【實習生】成長總覽')).innerHTML;
    const [ugyEpaSvg] = ugyHtml.match(/<svg [\s\S]*?<\/svg>/g);
    assert.match(ugyEpaSvg, /<title>UGY 最低要求 1（僅隨側觀察）<\/title>/);
    assert.doesNotMatch(ugyEpaSvg, /公版 PGY 最低要求 3a|fill="#fee2e2" opacity/);
    assert.doesNotMatch(ugyHtml, /需直接監督（2b 以下）/);
    assert.match(ugyHtml, /UGY（實習生）的最低要求是 1（僅隨側觀察）/);
    assert.doesNotMatch(ugyHtml, /growth-svg-target/, 'no Milestone target line for UGY');
    assert.match(ugyHtml, /UGY（實習生）的 Milestone 不設目標，只看變化/);
    assert.doesNotMatch(run('growthDetailsHtml(computeStationGrowth(ugyFixture))'), /最近一次達標/);
    // 放射治療 gets its own one-row grid named 整體任務, with no OPA rows and no stage names.
    context.rtFixture = [
        { ...base, studentName: '實習生', trainingProgram: 'UGY', type: 'EPA', title: 'EPA1-放射治療輔具製作-臺灣醫事放射職類可信賴專業活動評量表單(放射治療)', instrumentType: '模具製作', date: '2026-09-04', teacherName: '教師甲', opaScores: { 1: '2b', 2: '', 3: '' } },
        { ...base, studentName: '實習生', trainingProgram: 'UGY', type: 'EPA', title: 'EPA2-一般診斷攝影檢查-放射診斷', instrumentType: 'X-ray', date: '2026-07-31', teacherName: '教師乙', opaScores: { 1: '2b', 2: '2a', 3: '2b' } }
    ];
    const rtGrid = run('growthEpaGridSvg(computeStationGrowth(rtFixture))');
    const [diagSvg, rtSvg] = rtGrid.match(/<figure[\s\S]*?<\/figure>/g);
    assert.match(rtSvg, /放射治療 EPA 信賴等級：整體任務（不分 OPA）/);
    assert.match(rtSvg, /class="growth-svg-lane"[^>]*>整體任務</);
    assert.doesNotMatch(rtSvg, /OPA[123]|檢查前準備|未評/);
    assert.match(diagSvg, />X-ray<|>一般攝影</);
    assert.doesNotMatch(diagSvg, /模具製作/);
    assert.match(run('growthEpaHtml(computeStationGrowth(rtFixture).find(row => row.station === "模具製作").epa)'), /整體任務：2b/);
    console.log('PASS: growth report section, station table, flags, plateau details, and explanatory note');
}

// ===== Presentation mode: one page per screen =====
{
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const vm = require('node:vm');
    const path = require('node:path');

    const classes = () => {
        const set = new Set();
        return { add: c => set.add(c), remove: c => set.delete(c), contains: c => set.has(c),
            toggle(c, on = !set.has(c)) { if (on) set.add(c); else set.delete(c); return on; } };
    };
    const nodes = {};
    const makeNode = () => ({
        innerHTML: '', textContent: '', className: '', hidden: false, value: 'all', disabled: false,
        children: [], dataset: {}, style: {}, classList: classes(), offsetHeight: 600, clientWidth: 1848, clientHeight: 900,
        scrollHeight: 900, scrollTop: 0, addEventListener() {}, scrollTo() {}, scrollBy() {},
        appendChild(node) { node.parentElement = this; this.children.push(node); },
        insertBefore(node, ref) { node.parentElement = this; this.children.splice(Math.max(0, this.children.indexOf(ref)), 0, node); },
        remove() {}, querySelectorAll() { return []; }, getContext() { return {}; }
    });
    const listeners = {};
    const body = makeNode();
    const document = {
        body,
        getElementById(id) { return nodes[id] ||= makeNode(); },
        createElement: makeNode,
        querySelectorAll() { return []; },
        addEventListener(type, fn) { listeners[type] = fn; }
    };
    const context = vm.createContext({ document, console, window: {}, setTimeout, clearTimeout, alert() {}, Chart: function () { this.destroy = () => {}; } });
    for (const file of ['import.js', 'analysis.js', 'app.js']) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
    }
    const run = code => vm.runInContext(code, context);
    const grid = document.getElementById('chartGrid');
    makeNode().appendChild(grid); // the scrolling container
    for (let i = 0; i < 3; i++) {
        const card = makeNode();
        card.classList.add('chart-card');
        card.offsetHeight = 400;
        grid.appendChild(card);
    }
    run('getIncludedRecords = () => []');
    run('togglePresentationMode(true)');
    const current = () => grid.children.findIndex(card => card.classList.contains('present-current'));
    assert.equal(current(), 0, 'the first page is shown');
    assert.equal(grid.children.filter(card => card.classList.contains('present-current')).length, 1, 'one page at a time');
    assert.equal(nodes.presentCounter.textContent, '1 / 3');
    assert.equal(grid.children[0].style.zoom, String(1848 / 1200), 'a page that fits is enlarged to the screen width');
    const press = key => listeners.keydown({ key, target: {}, preventDefault() {} });
    press('ArrowRight');
    assert.equal(current(), 1);
    assert.equal(nodes.presentCounter.textContent, '2 / 3');
    press('PageDown');
    assert.equal(current(), 2, 'PageDown turns the page when there is nothing left to scroll');
    assert.equal(nodes.presentNext.disabled, true);
    press('ArrowRight');
    assert.equal(current(), 2, 'stays on the last page');
    press('Home');
    assert.equal(current(), 0);
    grid.children[1].offsetHeight = 640;
    press('ArrowRight');
    assert.equal(grid.children[1].style.zoom, String(900 / 640), 'a page slightly too tall shrinks a little to be seen whole');
    press('Home');
    grid.children[1].offsetHeight = 3000;
    press('ArrowRight');
    assert.equal(grid.children[1].style.zoom, String(1848 / 1200), 'a tall page keeps the screen width and scrolls');
    press('Escape');
    assert.equal(current(), -1, 'leaving restores the normal layout');
    assert.equal(nodes.presentNav.hidden, true);
    console.log('PASS: presentation mode shows one enlarged page at a time, with keys and buttons');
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
    for (const file of ['import.js', 'analysis.js', 'app.js']) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
    }
    const run = code => vm.runInContext(code, context);
    const base = { scoreRaw: '', formFields: [], feedbackGood: '擺位正確', feedbackNeeds: '', opaFeedbacks: { 1: '', 2: '', 3: '' }, milestoneLevels: {} };
    const epa = (student, teacher, date, score, extra = {}) => ({ ...base, studentName: student, teacherName: teacher, type: 'EPA', title: 'EPA1-電腦斷層', instrumentType: 'CT', date, opaScores: { 1: score, 2: score, 3: score }, ...extra });
    const one = [
        epa('學員甲', '教師甲', '2026-01-01', '2b'),
        epa('學員甲', '教師乙', '2026-02-01', '3c', { opaFeedbacks: { 1: '仍需協助', 2: '', 3: '' } }),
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

    // One trainee in the 教學品質檢查 view: the by-teacher page first, then the trainee card; teachers
    // shown by name by default; no comparison page.
    renderQa();
    let cards = pages('qaGrid');
    assert.equal(cards.length, 2);
    assert.match(cards[0], /依教師檢視（1 位學員）/);
    assert.match(cards[0], /teacher-review-chart/);
    assert.match(cards[0], /id="teacher-review-0"/);
    assert.match(cards[0], /只看：/);
    assert.match(cards[0], /放手程度：各站最後一次 EPA 的 OPA2/);
    assert.match(cards[0], /教學機會：各站表單完成度/);
    assert.match(cards[0], /class="matrix-table heat-table"/);
    const page = cards[1];
    assert.match(page, /【學員甲】一致性檢查/);
    assert.match(page, /教學機會缺漏/);
    assert.match(page, /一、教學機會/);
    assert.match(page, /consistency-short/, 'counts below the baseline are highlighted');
    assert.match(page, /class="count-bar"/, 'counts are drawn as progress bars');
    assert.match(page, /問題時間軸/);
    assert.match(page, /class="timeline-dot[^"]*"[^>]*onclick="showTimelineCluster\(\d+\)"/);
    assert.match(page, /<details class="qa-page-fold">/, 'trainee cards start folded');
    assert.match(page, /id="timeline-detail-\d+" hidden/);
    assert.match(page, /class="timeline-band"[^>]*>CT</);
    assert.match(page, /無回饋/);
    assert.match(page, /換教師時等級跳升/);
    assert.match(page, /OPA1 2b → 3c.*：教師甲（2026-01-01）→ 教師乙（2026-02-01）/, 'teachers are named by default');
    assert.match(page, /高等級但評語指出仍需監督/);
    assert.match(page, /低等級但沒有改善建議/);
    assert.match(page, /公版用語/);
    assert.match(page, /這些是提醒，不代表判定/);
    assert.match(page, /DOPS 與 EPA 測的是不同的東西/);
    assert.match(page, /回饋重複或空泛/);
    assert.match(page, /不經過 AI/);

    // Ticking the code option replaces names with 教師 A, B, … in order of first appearance.
    nodes.qaAnonymize = { ...nodes.qaAnonymize, checked: true };
    renderQa();
    assert.match(pages('qaGrid')[1], /：教師 A（2026-01-01）→ 教師 B（2026-02-01）/);
    assert.doesNotMatch(pages('qaGrid').join(''), /教師甲|教師乙/);
    nodes.qaAnonymize.checked = false;

    // Two trainees: one comparison page with the calibration list and the per-teacher table.
    context.fixture = [...one, epa('學員乙', '教師丙', '2026-01-01', '3a'), epa('學員乙', '教師丙', '2026-02-01', '3b')];
    renderQa();
    cards = pages('qaGrid');
    const comparison = cards.filter(html => html.includes('跨學員教師評分比較'));
    assert.equal(nodes.qaNav.hidden, false, 'the jump bar appears when there are several pages');
    assert.match(nodes.qaNav.innerHTML, /依教師檢視.*學員乙.*學員甲.*跨學員比較/);
    assert.match(cards[0], /onclick="return openTeacherReview\(0\)"/);
    assert.match(nodes.qaNav.innerHTML, /onclick="return openQaPage\(1\)"/);
    assert.match(cards[0], /class="qa-student-link" data-student="學員甲"/);
    assert.doesNotMatch(cards[0], /teacher-review-block"[^>]*open/, 'teacher sections start closed');
    assert.equal(comparison.length, 1);
    assert.match(comparison[0], /建議優先校準的教師/);
    assert.match(comparison[0], /不同教師：無法區分學員或教師差異/);
    assert.match(comparison[0], /各教師的全項同分比例/);
    assert.match(run("uniformRateBarsHtml([{ teacher: '教師甲', milestoneForms: 4, uniform: 2, uniformRate: 0.5 }, { teacher: '教師乙', milestoneForms: 2, uniform: 2, uniformRate: 1 }])"),
        /50%（2\/4 張）・列入校準建議.*100%（2\/2 張）<\/span>/s, 'only 4 or more forms at 50% are flagged');
    assert.doesNotMatch(comparison[0], /相同回饋出現在不同學員/, 'cross-trainee copies moved to the by-teacher page');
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
