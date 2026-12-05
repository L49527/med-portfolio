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
    assert.match(page, /回饋重複或空泛/);
    assert.match(page, /不經過 AI/);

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
    assert.match(comparison[0], /相同回饋出現在不同學員/);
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
