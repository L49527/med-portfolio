/* analysis.js — growth overview and consistency checks, built on the imported records only.
 *
 * Growth: station-scoped Milestone and EPA comparisons (Milestone restarts at every station).
 * Consistency — four groups: teaching opportunity (counts against a station baseline, feedback gaps), internal
 * scoring contradictions, score–comment contradictions, and a cross-student teacher comparison.
 * Every finding is a prompt to look again, not a verdict: the page says so next to the results. */
(function exposeAnalysis(root) {
    const growth = (function createGrowthApi() {
    const TARGET_MILESTONES = [
        '一、醫學影像及放射科學知識 1', '一、醫學影像及放射科學知識 2',
        '二、醫病關係及團隊溝通能力 1', '二、醫病關係及團隊溝通能力 2',
        '三、病人照護 1', '三、病人照護 2', '三、病人照護 3',
        '三、病人照護 4', '三、病人照護 5', '四、提升本職技能 1',
        '五、專業素養 1', '五、專業素養 2'
    ];
    const CORE_COMPETENCIES = ['醫學影像知識', '團隊溝通能力', '病人照護核心', '本職技能提升', '專業素養表現'];
    const CORE_MAP = {
        '醫學影像知識': [0, 1],
        '團隊溝通能力': [2, 3],
        '病人照護核心': [4, 5, 6, 7, 8],
        '本職技能提升': [9],
        '專業素養表現': [10, 11]
    };
    const OPA_VALUE_MAP = { 'N/A': 0, '1': 1, '2A': 2, '2B': 3, '3A': 4, '3B': 5, '3C': 6, '4': 7, '5': 8 };
    const STATION_ALIASES = Object.freeze({
        'X-ray': '一般攝影',
        '一般診斷攝影-第一季': '一般攝影'
    });
    // EPA: the programme expects a PGY to finish able to work alone (4 = 7 on the OPA scale); the
    // official 放射診斷組 EPAs set 3a (4) as the PGY minimum, kept as a second reference. Targets
    // passed in options still take precedence over the default.
    const DEFAULT_TARGETS = Object.freeze({ milestone: 4, epa: 7 });
    const EPA_MINIMUM = 4;
    // UGY (實習生) only need to reach 1 (僅隨側觀察): the 3a minimum and the 4 target are for PGY.
    // UGY have no Milestone target at all: their Milestones are read as a change only.
    const UGY_EPA_TARGET = 1;
    const EPA_LEVEL_NAMES = Object.freeze({ 1: '1', 2: '2a', 3: '2b', 4: '3a', 5: '3b', 6: '3c', 7: '4', 8: '5' });
    // Where the latest level stands against the official minimum and the programme target.
    function epaReach(last, target) {
        if (last === null || last === undefined || target === null || target === undefined) return null;
        if (last >= target) return `達 ${EPA_LEVEL_NAMES[target]}`;
        if (target <= EPA_MINIMUM) return `未達 ${EPA_LEVEL_NAMES[target]}`;
        if (last >= EPA_MINIMUM) return `達 3a 未達 ${EPA_LEVEL_NAMES[target]}`;
        return '未達 3a';
    }
    // Only direct-observation forms describe a rotation. Counselling notes, surveys, written tests and
    // single-station exams carry other people's names and other dates, so they never set a station's
    // period or teachers. Rows exist only where Milestone or EPA can be compared.
    const OBSERVATION_TYPES = new Set(['Milestone', 'EPA', 'DOPS', 'Mini-CEX', 'CbD']);
    const ASSESSOR_TYPES = new Set(['Milestone', 'EPA']);
    const SUPERVISION_THRESHOLD = 4; // OPA 3a: supervision can be reduced.
    // In the diagnostic EPAs (official 放射診斷組 version) OPA1–3 are the three stages of one
    // examination, each rated on its own: one stage is never read through another, and the three are
    // never pooled into one value (no lowest, highest or "all the same" across OPAs).
    const OPA_STAGES = Object.freeze({ 1: '檢查前準備', 2: '執行檢查', 3: '檢查後處置' });

    const text = value => String(value ?? '').trim();
    const round1 = value => Math.round(value * 10) / 10;
    const average = values => {
        const valid = values.filter(value => value !== null && value !== undefined && Number.isFinite(value));
        return valid.length ? round1(valid.reduce((sum, value) => sum + value, 0) / valid.length) : null;
    };
    const validDate = value => {
        const date = text(value);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date === '1900-01-01') return false;
        const parsed = new Date(`${date}T00:00:00Z`);
        return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
    };
    const numericLevel = value => {
        const match = text(value).match(/(?:Level\s*|L\s*)?([0-5](?:\.\d+)?)/i);
        return match ? Number(match[1]) : null;
    };
    const opaValue = value => {
        const normalized = text(value).toUpperCase().replace(/\s+/g, '');
        if (Object.prototype.hasOwnProperty.call(OPA_VALUE_MAP, normalized)) return OPA_VALUE_MAP[normalized];
        return null;
    };
    const stationName = value => STATION_ALIASES[text(value)] || text(value);
    // 放射治療 EPAs (official 放射治療組 version) rate the whole task once, with no OPA stages; the export
    // puts that one level in the OPA1 column. The importer names their stations after the five EPAs.
    const WHOLE_TASK_STATIONS = Object.freeze(['放射治療', '模具製作', '模擬攝影', '放射治療品保', '放射治療計畫']);
    const isWholeTaskStation = value => WHOLE_TASK_STATIONS.includes(stationName(value));
    // 核醫 EPA1 (PET/CT) and EPA2 (SPECT) are both filed under 核醫造影, but they are different tasks:
    // each gets its own station so one is never read as a later attempt of the other.
    function growthStation(record) {
        const station = stationName(record?.instrumentType || record?.station);
        if (station !== '核醫造影' || recordType(record || {}) !== 'EPA') return station;
        const title = text(record.title).toUpperCase();
        if (title.includes('PET')) return 'PET/CT';
        if (title.includes('SPECT') || title.includes('單光子')) return 'SPECT';
        return station;
    }
    // The consistency tool checks the five 放射診斷 rotations only (一般攝影 includes its second
    // quarter): the targets and level readings were confirmed for these, not for 放射治療 or 核醫.
    const DIAGNOSTIC_STATIONS = Object.freeze(['一般攝影', '一般診斷攝影-第二季', 'CT', 'MRI', 'Angio', 'Mammo']);
    const isDiagnosticStation = value => DIAGNOSTIC_STATIONS.includes(stationName(value));
    const sameValue = values => values.length > 0 && values.every(value => value !== null && value === values[0]);

    // A trainee's programme from the 訓練類別 of the records: any PGY record makes it PGY (the stricter
    // reading), otherwise UGY when a record says so. Unmarked records are read as PGY, as before.
    function trainingProgram(records) {
        const programs = (Array.isArray(records) ? records : []).map(record => text(record?.trainingProgram).toUpperCase());
        if (programs.some(value => value.includes('PGY'))) return 'PGY';
        return programs.some(value => value.includes('UGY')) ? 'UGY' : 'PGY';
    }

    function recordType(record) {
        const type = text(record.type).toLowerCase();
        const title = text(record.title).toLowerCase();
        if (type === 'milestone' || title.includes('milestone') || title.includes('里程碑')) return 'Milestone';
        if (type === 'epa' || title.includes('epa')) return 'EPA';
        if (type === 'dops' || title.includes('dops')) return 'DOPS';
        if (type === 'mini-cex' || title.includes('mini-cex')) return 'Mini-CEX';
        if (type === 'cbd' || title.includes('cbd')) return 'CbD';
        return text(record.type);
    }

    function milestoneLevels(record) {
        const source = record.milestoneLevels || record.milestone || {};
        return TARGET_MILESTONES.map(key => numericLevel(source[key]));
    }

    function coreValues(levels) {
        return CORE_COMPETENCIES.map(name => average(CORE_MAP[name].map(index => levels[index])));
    }

    function milestoneSnapshot(record) {
        const levels = milestoneLevels(record);
        return { date: record.date, teacher: text(record.teacherName) || '未註明', levels, core: coreValues(levels) };
    }

    function opaLevels(record) {
        const source = record.opaScores || {};
        return [1, 2, 3].map(index => opaValue(source[index] ?? source[`opa${index}`]));
    }

    function targetFor(targets, station, kind) {
        const stationTargets = targets?.stations || {};
        const stationConfig = Object.prototype.hasOwnProperty.call(stationTargets, station)
            ? stationTargets[station]
            : Object.prototype.hasOwnProperty.call(targets || {}, station) ? targets[station] : undefined;
        if (stationConfig === null) return null;
        if (typeof stationConfig === 'number') return stationConfig;
        if (stationConfig && typeof stationConfig === 'object' && Object.prototype.hasOwnProperty.call(stationConfig, kind)) {
            return stationConfig[kind];
        }
        if (targets && Object.prototype.hasOwnProperty.call(targets, kind)) return targets[kind];
        return DEFAULT_TARGETS[kind];
    }

    // Short rotations write few forms by design, so one form is the expected amount, not a shortage: it
    // is read as 單次評量 (and a form without levels as 未評). Short means every UGY station, and for PGY
    // every station outside the five 放射診斷 ones (放射治療, 核醫 and the like). Only a PGY at a
    // diagnostic station with one form is 資料不足.
    const isShortRotation = station => station.program === 'UGY' || !isDiagnosticStation(station.name);
    function describeChange(values, target, short = false) {
        if (short && values.every(value => value === null || value === undefined)) return '未評';
        if (short && values.length === 1 && values[0] !== null) return '單次評量';
        if (values.length < 2) return '資料不足';
        const first = values[0];
        const last = values[values.length - 1];
        if (first === null || last === null) return '資料不足';
        if (target === null || target === undefined) {
            if (last > first) return '進步';
            if (last < first) return '下降';
            return '持平';
        }
        const lastTwo = values.slice(-2);
        if (lastTwo.length === 2 && lastTwo.every(value => value !== null && value >= target)) return '持續達標';
        // Reaching the target only at the latest attempt (also after dipping below it) still needs another look.
        if (last >= target) return '剛達標';
        if (last > first && last < target) return '進步中未達標';
        return '持平或下降';
    }

    function buildMilestone(records, station) {
        const list = records.filter(record => recordType(record) === 'Milestone');
        const snapshots = list.map(milestoneSnapshot);
        const summaryValues = snapshots.map(snapshot => average(snapshot.levels));
        const target = station.program === 'UGY' ? null : targetFor(station.targets, station.name, 'milestone');
        const last = snapshots[snapshots.length - 1] || null;
        const scored = last ? last.levels.filter(value => value !== null) : [];
        return {
            first: snapshots[0] || null,
            last,
            count: list.length,
            target,
            // Items at or above the target in the latest form, out of the items that were scored.
            metCount: target === null || target === undefined ? null : scored.filter(value => value >= target).length,
            itemCount: scored.length,
            // Every form in the station, for the chart: the 12-item average per attempt.
            series: snapshots.map((snapshot, index) => ({ date: snapshot.date, teacher: snapshot.teacher, value: summaryValues[index] })),
            status: describeChange(summaryValues, target, isShortRotation(station))
        };
    }

    function buildEpa(records, station) {
        const list = records.filter(record => recordType(record) === 'EPA');
        const values = list.map(opaLevels);
        const target = station.program === 'UGY' ? UGY_EPA_TARGET : targetFor(station.targets, station.name, 'epa');
        return {
            series: list.map((record, index) => ({ date: record.date, teacher: text(record.teacherName) || '未註明', values: values[index] })),
            // Each OPA is a stage of its own and is followed on its own line. A blank or N/A OPA
            // (short rotations rate OPA1 only) is left out of that stage, not read as a low level.
            opa: [0, 1, 2].map(index => {
                const rated = values.map((row, form) => ({ value: row[index], form })).filter(item => item.value !== null && item.value > 0);
                const series = rated.map(item => item.value);
                const first = series[0] ?? null;
                // A student who starts at 3a or above never crosses the line inside this station.
                const startedAbove = first !== null && first >= SUPERVISION_THRESHOLD;
                const crossedIndex = startedAbove ? -1 : series.findIndex(value => value >= SUPERVISION_THRESHOLD);
                return {
                    stage: OPA_STAGES[index + 1],
                    count: series.length,
                    first,
                    last: series[series.length - 1] ?? null,
                    startedAbove,
                    crossedAt: crossedIndex < 0 ? null : { index: rated[crossedIndex].form + 1, date: list[rated[crossedIndex].form].date },
                    target,
                    status: series.length ? describeChange(series, target, isShortRotation(station)) : '未評',
                    reach: series.length ? epaReach(series[series.length - 1], target) : null
                };
            }),
            count: list.length,
            wholeTask: isWholeTaskStation(station.name)
        };
    }

    function scoreJump(previous, current) {
        const previousType = recordType(previous);
        if (previousType !== recordType(current)) return false;
        if (previousType === 'Milestone') {
            const before = average(milestoneLevels(previous));
            const after = average(milestoneLevels(current));
            return before !== null && after !== null && after - before >= 1;
        }
        if (previousType === 'EPA') {
            const before = opaLevels(previous);
            const after = opaLevels(current);
            // Each OPA against the same OPA on the previous form; N/A (0) is not a level.
            return before.some((value, index) => value && after[index] && after[index] - value >= 1);
        }
        return false;
    }

    function flagsFor(records, milestone, epa) {
        // Only Milestone forms are checked for one level on every item: the three EPA OPAs are
        // different stages, and the same level for all three is an ordinary result.
        const uniformScore = { milestone: [] };
        for (const record of records) {
            if (recordType(record) === 'Milestone' && sameValue(milestoneLevels(record))) uniformScore.milestone.push(record.date);
        }

        // Teacher change is judged on the people who gave Milestone and EPA levels only.
        const assessed = records.filter(record => ASSESSOR_TYPES.has(recordType(record)));
        const changed = new Set(assessed.map(record => record.teacherName)).size > 1;
        let jumpAtChange = false;
        const previousByType = new Map();
        assessed.forEach(record => {
            const previousSameType = previousByType.get(recordType(record));
            if (previousSameType && record.teacherName !== previousSameType.teacherName && scoreJump(previousSameType, record)) {
                jumpAtChange = true;
            }
            previousByType.set(recordType(record), record);
        });

        const plateau = milestone.status === '持平或下降' || epa.opa.some(item => item.status === '持平或下降');
        const plateauNotes = plateau
            ? [...new Set(records.filter(record => recordType(record) === 'DOPS')
                .map(record => text(record.feedbackNeeds)).filter(Boolean))]
            : [];
        return { uniformScore, teacherChange: { changed, jumpAtChange }, plateauNotes };
    }

    function computeStationGrowth(records, options = {}) {
        const targets = options.targets || {};
        const groups = new Map();
        const skippedByStudent = new Map();

        (Array.isArray(records) ? records : []).forEach(record => {
            const student = text(record?.studentName || record?.student || record?.student_name);
            const station = growthStation(record);
            const type = recordType(record || {});
            if (!OBSERVATION_TYPES.has(type)) return;
            const key = `${student}\u0000${station}`;
            const requiredFieldsPresent = student && station && type && validDate(record?.date);
            if (!requiredFieldsPresent) {
                if (student) skippedByStudent.set(student, (skippedByStudent.get(student) || 0) + 1);
                return;
            }
            if (!groups.has(key)) groups.set(key, { student, station, records: [], targets });
            groups.get(key).records.push({ ...record, date: text(record.date), teacherName: text(record.teacherName) || '未註明' });
        });

        const rows = [...groups.values()].map(group => {
            const ordered = group.records
                .map((record, index) => ({ record, index }))
                .sort((a, b) => a.record.date.localeCompare(b.record.date) || a.index - b.index)
                .map(item => item.record);
            const program = trainingProgram(ordered);
            const station = { name: group.station, targets: group.targets, program };
            const milestone = buildMilestone(ordered, station);
            const epa = buildEpa(ordered, station);
            if (!milestone.count && !epa.count) return null;
            const assessors = ordered.filter(record => ASSESSOR_TYPES.has(recordType(record)));
            return {
                student: group.student,
                station: group.station,
                program,
                from: ordered[0].date,
                to: ordered[ordered.length - 1].date,
                teachers: [...new Set(assessors.map(record => record.teacherName))],
                milestone,
                epa,
                flags: flagsFor(ordered, milestone, epa),
                skipped: (skippedByStudent.get(group.student) || 0)
            };
        });
        return rows.filter(Boolean).sort((a, b) => a.student.localeCompare(b.student) || a.from.localeCompare(b.from) || a.station.localeCompare(b.station));
    }

    // Milestone items are mostly shared across stations, so a trainee's Milestones form one curve over
    // the whole training: a small dip on arriving at a new station, then a rise. (EPA is different: it
    // rates the station's own examination, so it is only ever compared inside one station.)
    const MILESTONE_STATION_DROP = 1; // a dip of a whole level or more at a station change is worth a look

    function computeMilestoneJourney(records, options = {}) {
        const pgyTarget = options.target ?? DEFAULT_TARGETS.milestone;
        const byStudent = new Map();
        const recordsByStudent = new Map();
        (Array.isArray(records) ? records : []).forEach((record, index) => {
            if (!record || recordType(record) !== 'Milestone' || !validDate(record.date)) return;
            const student = text(record.studentName || record.student || record.student_name);
            const station = stationName(record.instrumentType || record.station);
            const value = average(milestoneLevels(record));
            if (!student || !station || value === null) return;
            if (!byStudent.has(student)) { byStudent.set(student, []); recordsByStudent.set(student, []); }
            recordsByStudent.get(student).push(record);
            byStudent.get(student).push({ date: text(record.date), station, teacher: text(record.teacherName) || '未註明', value, levels: milestoneLevels(record), core: coreValues(milestoneLevels(record)), index });
        });
        return [...byStudent.entries()].map(([student, list]) => {
            const points = list.sort((a, b) => a.date.localeCompare(b.date) || a.index - b.index)
                .map(({ index, ...point }) => point);
            // Consecutive forms of one station make a segment; a station visited twice gets two.
            const segments = [];
            points.forEach((point, index) => {
                const current = segments[segments.length - 1];
                if (current && current.station === point.station) {
                    current.end = index;
                } else {
                    segments.push({ station: point.station, start: index, end: index });
                }
            });
            segments.forEach(segment => {
                segment.from = points[segment.start].date;
                segment.to = points[segment.end].date;
                segment.first = points[segment.start].value;
                segment.last = points[segment.end].value;
                segment.count = segment.end - segment.start + 1;
            });
            const changes = segments.slice(1).map((segment, i) => {
                const previous = segments[i];
                const before = points[previous.end];
                const after = points[segment.start];
                const change = Math.round((after.value - before.value) * 100) / 100;
                return {
                    from: previous.station, to: segment.station, before, after, change,
                    large: change <= -MILESTONE_STATION_DROP,
                    // Did the new station end at least where the previous one ended?
                    recovered: segment.last >= previous.last
                };
            });
            const values = points.map(point => point.value);
            const program = trainingProgram(recordsByStudent.get(student));
            const target = program === 'UGY' ? null : pgyTarget;
            return {
                student, program, target, points, segments, changes,
                first: values[0], last: values[values.length - 1],
                status: describeChange(values, target, program === 'UGY')
            };
        }).sort((a, b) => a.student.localeCompare(b.student));
    }

    // Shared with the consistency checks below so both read stations, form types and levels the same way.
    const helpers = {
        text, average, validDate, stationName, isDiagnosticStation, DIAGNOSTIC_ORDER: DIAGNOSTIC_STATIONS, recordType, milestoneLevels, opaLevels, targetFor, trainingProgram,
        OBSERVATION_TYPES, ASSESSOR_TYPES, SUPERVISION_THRESHOLD, DEFAULT_TARGETS, EPA_MINIMUM, OPA_STAGES, computeMilestoneJourney
    };
    return { computeStationGrowth, computeMilestoneJourney, MILESTONE_STATION_DROP, STATION_ALIASES, DIAGNOSTIC_STATIONS, isDiagnosticStation, WHOLE_TASK_STATIONS, isWholeTaskStation, TARGET_MILESTONES, CORE_COMPETENCIES, CORE_MAP, OPA_VALUE_MAP, OPA_STAGES, helpers };
})();
    const consistency = (function createConsistencyApi(h, computeStationGrowth) {
    const { text, average, validDate, stationName, isDiagnosticStation, DIAGNOSTIC_ORDER, recordType, milestoneLevels, opaLevels, targetFor, trainingProgram,
        OBSERVATION_TYPES, ASSESSOR_TYPES, SUPERVISION_THRESHOLD, EPA_MINIMUM, OPA_STAGES, computeMilestoneJourney } = h;

    // Minimum forms per completed rotation, read off two complete trainees' records (2025–2026).
    // Edit here when the department confirms its own list.
    const STANDARD = { DOPS: 14, 'Mini-CEX': 5, CbD: 3, EPA: 6, Milestone: 3 };
    const EXPECTED_COUNTS = Object.freeze({
        '一般攝影': STANDARD,
        CT: STANDARD,
        MRI: STANDARD,
        Angio: { DOPS: 10, 'Mini-CEX': 2, CbD: 2, EPA: 4, Milestone: 2 },
        Mammo: { DOPS: 5, 'Mini-CEX': 5, CbD: 3, EPA: 3, Milestone: 3 },
        BMD: { DOPS: 3, 'Mini-CEX': 3, CbD: 2 },
        Special: { DOPS: 2, 'Mini-CEX': 2, CbD: 1 },
        '影像學': { DOPS: 5, 'Mini-CEX': 2, CbD: 1 }
    });
    const COUNT_TYPES = ['DOPS', 'Mini-CEX', 'CbD', 'EPA', 'Milestone'];
    const FEEDBACK_TYPES = new Set(['DOPS', 'Mini-CEX', 'CbD', 'EPA']);
    // A station whose last form is this close to the newest record is still running.
    const IN_PROGRESS_DAYS = 30;
    // Feedback made only of these words says nothing the trainee can act on.
    const GENERIC_WORDS = /^(無|没有|沒有|很好|良好|不錯|佳|優|表現|繼續|保持|持續|加油|努力|ok|good|nice|great)+$/i;
    // Phrases that say the trainee still needs supervision; generic words such as 遺漏 or 錯誤 are left
    // out because feedback uses them to describe checks (「檢查有無遺漏」).
    const NEEDS_SUPERVISION = /需(?:要)?(?:協助|提醒|在旁|指導)|在旁(?:指導|協助)|無法獨立|尚無法|不熟(?:悉|練)|尚不熟|不夠熟/;
    const OPA_LABEL = { 1: '1', 2: '2a', 3: '2b', 4: '3a', 5: '3b', 6: '3c', 7: '4', 8: '5' };
    // The wording of each level in the official 放射診斷組 EPA scale (1 僅隨側觀察 … 5 可執行教學), as
    // teachers write it in OPA comments, with the levels it describes (2a = 2, … 5 = 8). 「教師監督」 and
    // 「在旁指導」 cover both 2a and 2b. A comment that uses only wording of other levels does not
    // explain the level given; one that mixes wording of the level given with others describes items of
    // the task one by one and is left alone, since the form rates the whole task once.
    const LEVEL_WORDING = [
        { min: 1, max: 1, pattern: /隨[側旁]觀察/ },
        { min: 2, max: 2, pattern: /共同完成/ },
        // 「適時協助病人上下檢查台」 is the trainee helping a patient, not a teacher helping the trainee.
        { min: 3, max: 3, pattern: /適時協助(?!病|患|家屬|受檢|醫師|護理)/ },
        { min: 2, max: 3, pattern: /(?:教師|導師|老師)監督|在旁(?:指導|協助(?!病|患|家屬|受檢|醫師|護理))|(?:在|於)(?:教師|導師|老師)?(?:的)?指導下|需(?:要)?指導/ },
        { min: 4, max: 4, pattern: /逐項確認/ },
        { min: 5, max: 5, pattern: /重點確認/ },
        { min: 6, max: 6, pattern: /(?:無須|無需|不需|不用)確認/ },
        { min: 7, max: 7, pattern: /(?<!無法|不能|未能)獨[立力](?:完成|執行|操作|作業|確認|擺位|判斷|處理|上下|衛教)|已能自行/ },
        { min: 8, max: 8, pattern: /執行教學|指導他人/ }
    ];
    // Sentences about the future (「以期在獨立作業與教學時…」) say where the trainee is heading, not
    // what the level given describes.
    const FUTURE_SENTENCE = /以期|期許|希望|未來|將來|潛力/;
    // DOPS and Mini-CEX observe a procedure being done; a comment saying it has not been done yet means
    // the score did not come from observing it (the official form offers 「NA 不足以評量」 for this).
    const NOT_PERFORMED = /(?:還|尚)未(?:開始)?(?:實際)?操作|未實際操作|沒有實際操作|未曾操作/;
    const OBSERVED_PROCEDURE_TYPES = new Set(['DOPS', 'Mini-CEX']);
    // 3c means no checking is needed afterwards; a comment saying steps are sometimes missed says
    // they still are. 「不會漏」「無疏漏」 are praise and are left out.
    const OCCASIONAL_SLIP = /(?<!不)(?<!無)(?:有時(?:候)?|偶[而爾]|忙起來|常常?)(?:會)?(?:忘記|疏漏|漏掉?|疏忽)/;
    // A whole field made of one stock phrase (「注意病人安全」「儀器操作熟練」) names an area but says
    // nothing the trainee did. Matched on the field with punctuation and spaces removed.
    const GENERIC_PHRASE = /^(?:開始|請|宜|可|可以|需|要)?多?(?:注意|落實|確實|加強|練習|熟悉|執行|重視)*(?:病人安全|儀器操作|影像品質|三讀五對|檢查流程|操作流暢度|流暢度|學習態度|學習狀態|態度)(?:熟練|良好|佳|很好|可以更流暢|更流暢|要注意|確認)?$/;
    // Item and competency names from the official 放射診斷組 EPA forms and the course map. A field that
    // only repeats one of them is a heading, not an observation.
    const TEMPLATE_ITEMS = [
        '執行品質保證作業', '確認醫囑與病人辨識', '檢查流程說明與病人安全確認', '感染管制', '輻射安全防護', '磁場安全防護',
        '檢查擺位與參數設定', '選擇線圈與檢查擺位', '依醫囑執行檢查', '依醫囑執行檢查及參數調整', '病人安全照護及處理', '異常事件之處置',
        '病人檢查後注意事項說明', '環境清潔與維護', '檢查設備復歸與維護', '影像品管與後處理', '影像品質確認與傳輸',
        '檢查流程說明及衛教', '詢問乳房相關病史與記錄', '病人安全確認', '感染管制及設備清潔', '影像品質校正',
        '確認醫囑病人辨識與病人檢查準備', '簡易檢查說明與病人安全確認', '依病人狀況採取輻射防護措施', '儀器設備確認', '擺位執行',
        '儀器操作設定', '依醫囑完成定位程序', '檢查中執行對比劑操作', '病人狀況詢問與處置', '病人簡易衛教說明', '儀器設備整理',
        '環境清潔與整理', '影像調整與上傳', '病人相關訊息交班', '影像處理與品質分析', '影像後處理與品質管理', '影像處理與品質管理',
        '檢查前準備', '執行造影檢查', '執行攝影檢查', '檢查後處置', '醫學影像及放射科學知識', '醫病關係及團隊溝通能力', '病人照護', '提升本職技能', '專業素養'
    ];
    // A field that opens with the order's own headings is a pasted examination order, not feedback.
    // Feedback that only mentions 檢查項目 in passing (「與病人說明檢查項目：…」) is left alone.
    const PASTED_ORDER = /^\s*檢查(?:項目|目的)\s*[:：]/;
    const SIMILAR = 0.85;          // character-pair similarity treated as "almost the same text"
    const REUSE_MIN = 6;           // shorter fields are too common to call a reuse
    const CROSS_STUDENT_MIN = 15;  // across trainees only longer passages count: short stock lines coincide
    // DOPS and EPA measure different things (one procedure's score vs. how far a teacher lets go of a
    // task), so only clear gaps between them are raised. DOPS observes the examination itself, so it is
    // set against OPA2 (執行檢查) only. Both rules compare the first and the last three DOPS of a
    // station with OPA2 of the first and last EPA that rated it.
    const DOPS_EPA = Object.freeze({
        window: 3,          // DOPS forms averaged at each end of the station
        flatDops: 3,        // DOPS change below this many points counts as flat
        epaJump: 3,         // EPA rise of this many steps or more (e.g. 2b → 3c) counts as a big jump
        highDops: 85        // DOPS average at or above this counts as high; set against the 3a minimum
    });
    // A finished station where DOPS and Mini-CEX both stayed high but the last OPA2 was still 3a–3c:
    // the teachers saw good examinations yet did not let the trainee work alone (the target is 4).
    const RELEASE = Object.freeze({ window: 3, minDops: 3, minMiniCex: 2, high: 85, from: 4, to: 6 });

    const days = (from, to) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000;
    const opaLabel = value => (value === null || value === undefined ? '—' : OPA_LABEL[value] || String(value));
    const opaFeedback = (record, index) => text(record.opaFeedbacks?.[index] ?? record.opaFeedbacks?.[`opa${index}`]);
    const compact = value => text(value).replace(/[\s。，、,.!！?？:：;；\-－…~～()（）0-9]/g, '');
    const sameValue = values => values.length > 0 && values.every(value => value !== null && value === values[0]);
    const dopsScore = record => {
        const value = Number(text(record.scoreRaw).replace(/\s*分$/, ''));
        return Number.isFinite(value) && value > 0 && value <= 100 ? value : null;
    };
    const mean = values => Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 10) / 10;
    const opaName = index => `OPA${index}（${OPA_STAGES[index]}）`;
    const ratedOpa = (record, index) => {
        const value = opaLevels(record)[index - 1];
        return value === null || value === 0 ? null : value;
    };

    // Only the diagnostic stations are checked; allStations keeps the rest so a diagnostic form can
    // still be matched against text reused from another station, and so a station is not judged as
    // still running while the trainee has already moved on to 放射治療 or 核醫.
    function prepare(records, allStations = false) {
        return (Array.isArray(records) ? records : [])
            .map((record, index) => ({ record, index }))
            .filter(({ record }) => record && validDate(record.date))
            .sort((a, b) => text(a.record.date).localeCompare(text(b.record.date)) || a.index - b.index)
            .map(({ record }) => ({
                ...record,
                date: text(record.date),
                student: text(record.studentName),
                station: stationName(record.instrumentType),
                kind: recordType(record),
                teacherName: text(record.teacherName) || '未註明'
            }))
            .filter(record => record.student && record.station && (allStations || isDiagnosticStation(record.station)));
    }

    function finding(record, issue, detail, severity = 'review') {
        return { date: record.date, station: record.station, type: record.kind, teacher: record.teacherName, issue, detail, severity };
    }

    /* 1. Teaching opportunity */
    function opportunityFor(records, latestDate) {
        const observed = records.filter(record => OBSERVATION_TYPES.has(record.kind));
        const byStation = new Map();
        observed.forEach(record => {
            if (!byStation.has(record.station)) byStation.set(record.station, []);
            byStation.get(record.station).push(record);
        });
        const rows = [...byStation.entries()].map(([station, list]) => {
            const counts = Object.fromEntries(COUNT_TYPES.map(type => [type, list.filter(record => record.kind === type).length]));
            const expected = EXPECTED_COUNTS[station] || null;
            const from = list[0].date;
            const to = list[list.length - 1].date;
            const missing = expected
                ? Object.entries(expected).filter(([type, need]) => counts[type] < need)
                    .map(([type, need]) => ({ type, have: counts[type], expected: need }))
                : [];
            const inProgress = days(to, latestDate) <= IN_PROGRESS_DAYS;
            const status = !expected ? '無基準' : !missing.length ? '符合' : inProgress ? '進行中' : '缺漏';
            return { station, from, to, counts, expected, missing, status };
        });
        return rows.sort((a, b) => a.from.localeCompare(b.from));
    }

    // Every feedback field of a form, labelled as the form shows it.
    function feedbackFields(record) {
        const fields = [['表現良好', text(record.feedbackGood)], ['建議加強', text(record.feedbackNeeds)]];
        if (record.kind === 'EPA') [1, 2, 3].forEach(index => fields.push([`OPA${index}`, opaFeedback(record, index)]));
        // Some exports keep HTML character references (&#034;); they are read as the characters they stand for.
        const decode = value => value.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
            .replace(/&quot;/g, '"').replace(/&amp;/g, '&');
        return fields.filter(([, value]) => value).map(([label, value]) => ({ label, value: decode(value), key: compact(decode(value)) }));
    }
    const pairs = value => {
        const set = new Set();
        for (let i = 0; i < value.length - 1; i++) set.add(value.slice(i, i + 2));
        return set;
    };
    const similarity = (a, b) => {
        const pa = pairs(a);
        const pb = pairs(b);
        if (!pa.size || !pb.size) return 0;
        let shared = 0;
        pa.forEach(pair => { if (pb.has(pair)) shared += 1; });
        return 2 * shared / (pa.size + pb.size);
    };
    const short = value => value.replace(/\s+/g, ' ').slice(0, 40) + (value.replace(/\s+/g, ' ').length > 40 ? '…' : '');
    const templateItem = key => TEMPLATE_ITEMS.find(item => key === item || (key.length <= item.length + 4 && similarity(key, item) >= 0.7));
    // The same point written twice inside one field (「1. 能理解 X 的用途 2. 能 X 的用途」). Only an
    // exact repeat, or one with up to three characters dropped, counts: parallel points such as
    // 「正面從 L5-S1…」「側面從 L5-S1…」 or 「two vessels」「over two vessels」 are different points.
    const isSubsequence = (shorter, longer) => {
        let i = 0;
        for (const char of longer) if (char === shorter[i]) i += 1;
        return i === shorter.length;
    };
    const samePoint = (a, b) => {
        const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
        return a === b || (shorter.length >= 10 && longer.length - shorter.length <= 3 && isSubsequence(shorter, longer));
    };
    const repeatedPoint = value => {
        // Digits are kept here: 「IC 下 2 指」 and 「IC 下 4-5 指」 are different points.
        const parts = value.split(/\d+\s*[.、．)）]|[。；;\n]/)
            .map(part => text(part).replace(/[\s，、,.!！?？:：…~～()（）"'「」-]/g, '')).filter(part => part.length >= 6);
        for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
            if (samePoint(parts[i], parts[j])) return parts[j];
        }
        return null;
    };

    function feedbackFor(records) {
        const findings = [];
        const seen = [];  // earlier fields of this trainee, for reuse across forms
        records.filter(record => FEEDBACK_TYPES.has(record.kind)).forEach(record => {
            const fields = feedbackFields(record);
            const before = findings.length;
            const good = text(record.feedbackGood);
            const improve = [text(record.feedbackNeeds), opaFeedback(record, 1), opaFeedback(record, 2), opaFeedback(record, 3)]
                .filter(Boolean).join('\n');
            if (!good && !improve) {
                findings.push(finding(record, '無回饋', '表現良好、建議加強與 OPA 回饋都是空白', 'gap'));
            } else if (improve && GENERIC_WORDS.test(compact(improve))) {
                findings.push(finding(record, '空泛回饋', `建議內容只有「${improve.replace(/\s+/g, ' ').slice(0, 30)}」`, 'gap'));
            } else if (!improve) {
                findings.push(finding(record, '只有優點、無改善建議', `表現良好：${good.replace(/\s+/g, ' ').slice(0, 40)}`, 'note'));
            }
            // A form already flagged as a whole (no feedback, stock words only, praise only) is not
            // flagged again field by field for the same thing.
            const wholeFormFlagged = findings.length > before;

            // Field by field: a form with one useful field can still carry empty or stock ones.
            if (!wholeFormFlagged) {
                const vague = fields.filter(field => GENERIC_WORDS.test(field.key) || GENERIC_PHRASE.test(field.key));
                if (vague.length) findings.push(finding(record, '空泛欄位', vague.map(field => `${field.label}「${short(field.value)}」`).join('、'), 'note'));
            }
            const headings = fields.map(field => ({ field, item: templateItem(field.key) })).filter(item => item.item);
            if (headings.length) findings.push(finding(record, '只寫項目名稱', headings.map(({ field }) => `${field.label}「${short(field.value)}」`).join('、') + '：只寫了評量項目的名稱，沒有寫出表現', 'note'));
            fields.filter(field => PASTED_ORDER.test(field.value)).forEach(field => {
                findings.push(finding(record, '貼上檢查單', `${field.label}是檢查單內容而非評語：${short(field.value)}`, 'review'));
            });
            fields.forEach(field => {
                const point = repeatedPoint(field.value);
                if (point) findings.push(finding(record, '同一欄重複', `${field.label}同一點寫了兩次：「${point.slice(0, 30)}」`, 'note'));
            });

            // The same text in two fields of one form, or again on a later form of this trainee.
            const usable = fields.filter(field => field.key.length >= REUSE_MIN && !GENERIC_WORDS.test(field.key));
            const inForm = [];
            usable.forEach((field, i) => usable.slice(i + 1).forEach(other => {
                if (field.key === other.key) inForm.push(`${field.label} 與 ${other.label}`);
            }));
            if (inForm.length) findings.push(finding(record, '同表各欄相同', `${inForm.join('、')}寫了一樣的內容：${short(usable[0].value)}`, 'review'));
            const reused = [];
            usable.forEach(field => {
                const match = seen.find(item => item.key === field.key)
                    || (field.key.length >= 15 ? seen.find(item => item.key.length >= 15 && similarity(item.key, field.key) >= SIMILAR) : null);
                if (match) reused.push(`${field.label}${match.key === field.key ? '與' : '幾乎同'} ${match.date} ${match.type} ${match.label}`);
            });
            if (reused.length) findings.push(finding(record, '重複使用相同回饋', reused.join('、'), 'review'));
            usable.forEach(field => seen.push({ ...field, date: record.date, type: record.kind }));
        });
        return findings;
    }

    // Long passages that appear word for word in more than one trainee's forms: specific observations
    // cannot be the same for two people, so the later copies say nothing about that trainee.
    function crossStudentCopies(prepared) {
        const byKey = new Map();
        prepared.filter(record => FEEDBACK_TYPES.has(record.kind)).forEach(record => {
            feedbackFields(record).filter(field => field.key.length >= CROSS_STUDENT_MIN).forEach(field => {
                if (!byKey.has(field.key)) byKey.set(field.key, { text: field.value, uses: [] });
                byKey.get(field.key).uses.push({ student: record.student, teacher: record.teacherName, station: record.station, date: record.date, type: record.kind, field: field.label });
            });
        });
        return [...byKey.values()]
            .filter(item => new Set(item.uses.map(use => use.student)).size > 1)
            .map(item => ({ ...item, teachers: [...new Set(item.uses.map(use => use.teacher))], students: [...new Set(item.uses.map(use => use.student))], stations: [...new Set(item.uses.map(use => use.station))] }))
            .sort((a, b) => a.uses[0].date.localeCompare(b.uses[0].date));
    }

    /* 2. Internal scoring contradictions. For UGY the rules that judge EPA against 3a or 4 are left
     * out: their minimum is 1 (僅隨側觀察), so needing direct supervision is what they are expected to show. */
    function scoringFor(records, latestDate, program = 'PGY') {
        const ugy = program === 'UGY';
        const findings = [];
        const assessed = records.filter(record => ASSESSOR_TYPES.has(record.kind));
        assessed.forEach(record => {
            if (record.kind === 'Milestone' && sameValue(milestoneLevels(record))) {
                findings.push(finding(record, '全項同分', `Milestone 12 項都是 L${milestoneLevels(record)[0]}`));
            }
            // EPA OPA1–3 are different stages: the same level for all three, or levels on both sides of
            // 3a, are ordinary results and are not raised.
        });

        // A jump of a level or more exactly where the assessing teacher changes. Milestone uses the
        // 12-item average; EPA compares each OPA with the same OPA on the previous form.
        const byStationType = new Map();
        assessed.forEach(record => {
            const key = `${record.station}\u0000${record.kind}`;
            const previous = byStationType.get(key);
            if (previous && previous.teacherName !== record.teacherName) {
                const change = text => findings.push(finding(record, '換教師時等級跳升',
                    `${text}：${previous.teacherName}（${previous.date}）→ ${record.teacherName}（${record.date}）`));
                if (record.kind === 'Milestone') {
                    const before = average(milestoneLevels(previous));
                    const after = average(milestoneLevels(record));
                    if (before !== null && after !== null && after - before >= 1) change(`Milestone L${before} → L${after}`);
                } else {
                    const jumps = [1, 2, 3].map(index => ({ index, before: ratedOpa(previous, index), after: ratedOpa(record, index) }))
                        .filter(item => item.before !== null && item.after !== null && item.after - item.before >= 1);
                    if (jumps.length) change(`EPA ${jumps.map(item => `OPA${item.index} ${opaLabel(item.before)} → ${opaLabel(item.after)}`).join('、')}`);
                }
            }
            byStationType.set(key, record);
        });

        // Milestone and EPA filled on the same day should not point opposite ways. A single stage
        // lagging is ordinary, so a gap is raised only when every rated OPA points the other way.
        const milestones = assessed.filter(record => record.kind === 'Milestone');
        milestones.forEach(milestone => {
            const epa = assessed.find(record => record.kind === 'EPA' && record.station === milestone.station && record.date === milestone.date);
            if (!epa) return;
            const level = average(milestoneLevels(milestone));
            const rated = [1, 2, 3].map(index => ({ index, value: ratedOpa(epa, index) })).filter(item => item.value !== null);
            if (level === null || !rated.length) return;
            const shown = rated.map(item => `OPA${item.index} ${opaLabel(item.value)}`).join('、');
            const target = targetFor({}, milestone.station, 'milestone');
            if (!ugy && level >= target && rated.every(item => item.value < SUPERVISION_THRESHOLD)) {
                findings.push(finding(milestone, 'Milestone 與 EPA 落差',
                    `同日 Milestone 平均 L${level} 已達目標，EPA 各階段卻都仍需直接監督（${shown}）`));
            } else if (level <= 2 && rated.every(item => item.value >= 7)) {
                findings.push(finding(milestone, 'Milestone 與 EPA 落差',
                    `同日 Milestone 平均僅 L${level}，EPA 各階段卻都可獨立執行（${shown}）`));
            }
        });
        findings.push(...dopsEpaGaps(records, ugy));
        if (!ugy) findings.push(...releaseGaps(records, latestDate));

        // Milestone items are mostly shared, so a station change should cost a little, not a level or
        // more. A large dip suggests the new station's teacher reads Milestone as a station-specific scale.
        const journey = computeMilestoneJourney(records.map(record => ({ ...record, studentName: record.student, instrumentType: record.station })))[0];
        (journey?.changes || []).filter(change => change.large).forEach(change => {
            const record = records.find(item => item.kind === 'Milestone' && item.station === change.to && item.date === change.after.date) || records[0];
            findings.push(finding(record, '換站時 Milestone 大幅下降',
                `${change.from} 最後 L${change.before.value}（${change.before.teacher}，${change.before.date}）→ ${change.to} 第一次 L${change.after.value}（${change.after.teacher}，${change.after.date}），降 ${Math.abs(change.change)} 級；Milestone 多為共同項目，請確認是否把它當成該站的專業評分`));
        });
        return findings.sort((a, b) => a.date.localeCompare(b.date));
    }

    // Two DOPS–EPA gaps per station: EPA jumps while DOPS stays flat (often a change of teacher or of
    // standard), and DOPS stays high while EPA is still at or below 3a (ask what keeps the teacher close).
    function dopsEpaGaps(records, ugy = false) {
        const findings = [];
        const stations = [...new Set(records.map(record => record.station))];
        stations.forEach(station => {
            const dops = records.filter(record => record.station === station && record.kind === 'DOPS')
                .map(record => ({ record, score: dopsScore(record) })).filter(item => item.score !== null);
            const epa = records.filter(record => record.station === station && record.kind === 'EPA')
                .map(record => ({ record, level: ratedOpa(record, 2) })).filter(item => item.level !== null);
            if (dops.length < DOPS_EPA.window || epa.length < 2) return;
            const firstDops = mean(dops.slice(0, DOPS_EPA.window).map(item => item.score));
            const lastDops = mean(dops.slice(-DOPS_EPA.window).map(item => item.score));
            const first = epa[0];
            const last = epa[epa.length - 1];
            const teachers = [...new Set(epa.map(item => item.record.teacherName))];
            const teacherText = teachers.length > 1 ? `；EPA 評分教師：${teachers.join('→')}` : '';
            if (last.level - first.level >= DOPS_EPA.epaJump && Math.abs(lastDops - firstDops) < DOPS_EPA.flatDops) {
                findings.push(finding(last.record, 'DOPS 與 EPA 落差',
                    `DOPS 平均 ${firstDops} → ${lastDops}（幾乎持平），EPA ${opaName(2)}卻從 ${opaLabel(first.level)} 升到 ${opaLabel(last.level)}${teacherText}`));
            }
            if (!ugy && lastDops >= DOPS_EPA.highDops && last.level < EPA_MINIMUM) {
                findings.push(finding(last.record, 'DOPS 與 EPA 落差',
                    `DOPS 最後 ${DOPS_EPA.window} 張平均 ${lastDops}（偏高），最近一次 EPA ${opaName(2)}仍為 ${opaLabel(last.level)}，未達 3a（公版 PGY 最低要求），可詢問教師執行檢查時是哪個環節還要直接監督`));
            }
        });
        return findings;
    }

    // Finished stations only: the last form is more than IN_PROGRESS_DAYS before the trainee's newest
    // record, with enough DOPS and Mini-CEX to average.
    function releaseGaps(records, latestDate) {
        const findings = [];
        [...new Set(records.map(record => record.station))].forEach(station => {
            const list = records.filter(record => record.station === station);
            if (!latestDate || days(list[list.length - 1].date, latestDate) <= IN_PROGRESS_DAYS) return;
            const scores = kind => list.filter(record => record.kind === kind).map(dopsScore).filter(value => value !== null);
            const dops = scores('DOPS');
            const miniCex = scores('Mini-CEX');
            if (dops.length < RELEASE.minDops || miniCex.length < RELEASE.minMiniCex) return;
            const epa = list.filter(record => record.kind === 'EPA' && ratedOpa(record, 2) !== null);
            if (!epa.length) return;
            const last = epa[epa.length - 1];
            const level = ratedOpa(last, 2);
            const dopsMean = mean(dops.slice(-RELEASE.window));
            const miniCexMean = mean(miniCex.slice(-RELEASE.window));
            if (dopsMean < RELEASE.high || miniCexMean < RELEASE.high || level < RELEASE.from || level > RELEASE.to) return;
            const grade = level === RELEASE.to ? '接近獨立' : '明顯未放手';
            findings.push(finding(last, 'DOPS、Mini-CEX 高分但未放手',
                `${grade}：本站已結束，DOPS 最後 ${Math.min(RELEASE.window, dops.length)} 張平均 ${dopsMean}、Mini-CEX 最後 ${Math.min(RELEASE.window, miniCex.length)} 張平均 ${miniCexMean}，最後一次 EPA ${opaName(2)}為 ${opaLabel(level)}，未達目標 4；可詢問教師還有哪個環節不放心讓學員獨立執行`));
        });
        return findings;
    }

    // The official level wording in an OPA comment, leaving out sentences about the future.
    function levelWording(comment) {
        const present = comment.split(/[。；;\n]/).filter(sentence => !FUTURE_SENTENCE.test(sentence)).join('。');
        return LEVEL_WORDING.map(item => ({ ...item, match: present.match(item.pattern) })).filter(item => item.match)
            .map(item => ({ min: item.min, max: item.max, words: item.match[0] }));
    }
    const levelRange = (min, max) => (min === max ? opaLabel(min) : `${opaLabel(min)}–${opaLabel(max)}`);

    /* 3. Score–comment contradictions */
    function commentFor(records) {
        const findings = [];
        records.filter(record => record.kind === 'EPA').forEach(record => {
            const opa = opaLevels(record);
            const needs = text(record.feedbackNeeds);
            opa.forEach((value, i) => {
                if (value === null || value === 0) return;
                const comment = opaFeedback(record, i + 1);
                const snippet = comment.replace(/\s+/g, ' ').slice(0, 50);
                const wording = levelWording(comment);
                const below = wording.length && wording.every(item => item.max < value);
                const above = wording.length && wording.every(item => item.min >= value + 2);
                if (below || above) {
                    const quoted = wording.map(item => `「${item.words}」（${levelRange(item.min, item.max)}）`).join('、');
                    findings.push(finding(record, below ? '評語用語低於所給等級' : '評語用語高於所給等級',
                        `${opaName(i + 1)}為 ${opaLabel(value)}，評語寫${quoted}：${snippet}`));
                }
                const hit = comment.match(NEEDS_SUPERVISION);
                // Already raised above when the supervision words are themselves level wording.
                if (value >= 6 && hit && !below) {
                    findings.push(finding(record, '高等級但評語指出仍需監督',
                        `${opaName(i + 1)}為 ${opaLabel(value)}，評語寫「${hit[0]}」：${comment.replace(/\s+/g, ' ').slice(0, 50)}`));
                } else if (value >= 6 && !below) {
                    const slip = comment.match(OCCASIONAL_SLIP);
                    if (slip) findings.push(finding(record, '高等級但評語指出有時會遺漏',
                        `${opaName(i + 1)}為 ${opaLabel(value)}，評語寫「${slip[0]}」：${snippet}；3c 以上表示事後無須確認`));
                }
                if (value < SUPERVISION_THRESHOLD && !comment && !needs) {
                    findings.push(finding(record, '低等級但沒有改善建議', `${opaName(i + 1)}為 ${opaLabel(value)}，OPA 回饋與建議加強都是空白`));
                }
            });
        });
        records.filter(record => OBSERVED_PROCEDURE_TYPES.has(record.kind) && dopsScore(record) !== null).forEach(record => {
            const field = [['表現良好', text(record.feedbackGood)], ['建議加強', text(record.feedbackNeeds)]]
                .find(([, value]) => NOT_PERFORMED.test(value));
            if (!field) return;
            const [label, value] = field;
            findings.push(finding(record, '有分數但評語說未實際操作',
                `${dopsScore(record)} 分，${label}寫「${value.match(NOT_PERFORMED)[0]}」：${value.replace(/\s+/g, ' ').slice(0, 50)}；未觀察到操作時，公版評量表可選「NA 不足以評量」`));
        });
        return findings.sort((a, b) => a.date.localeCompare(b.date));
    }

    function computeConsistency(records) {
        const byStudent = new Map();
        prepare(records, true).forEach(record => {
            if (!byStudent.has(record.student)) byStudent.set(record.student, []);
            byStudent.get(record.student).push(record);
        });
        return [...byStudent.entries()].map(([student, all]) => {
            const list = all.filter(record => isDiagnosticStation(record.station));
            if (!list.length) return null;
            const latestDate = all[all.length - 1].date;
            const program = trainingProgram(all);
            return {
                student,
                program,
                latestDate,
                opportunity: opportunityFor(list, latestDate),
                feedback: feedbackFor(all).filter(item => isDiagnosticStation(item.station)),
                scoring: scoringFor(list, latestDate, program),
                comment: commentFor(list)
            };
        }).filter(Boolean).sort((a, b) => a.student.localeCompare(b.student));
    }

    /* 4. Cross-student teacher comparison: descriptive only. Different teachers rated different
     * students, so a higher average never shows who is stricter. */
    function compareTeachers(records) {
        const prepared = prepare(records);
        const students = [...new Set(prepared.map(record => record.student))];
        if (students.length < 2) return null;
        const growthRows = computeStationGrowth(records).filter(row => isDiagnosticStation(row.station));
        const assessed = prepared.filter(record => ASSESSOR_TYPES.has(record.kind));

        const teachers = new Map();
        assessed.forEach(record => {
            if (!teachers.has(record.teacherName)) teachers.set(record.teacherName, { teacher: record.teacherName, forms: 0, milestoneForms: 0, uniform: 0, students: new Set(), stations: new Set() });
            const row = teachers.get(record.teacherName);
            row.forms += 1;
            row.students.add(record.student);
            row.stations.add(record.station);
            // Uniform rate counts Milestone only: EPA OPA1–3 are different stages.
            if (record.kind === 'Milestone') {
                row.milestoneForms += 1;
                if (sameValue(milestoneLevels(record))) row.uniform += 1;
            }
        });
        const teacherRows = [...teachers.values()].map(row => ({
            teacher: row.teacher, forms: row.forms, milestoneForms: row.milestoneForms, uniform: row.uniform,
            uniformRate: row.milestoneForms ? Math.round(row.uniform / row.milestoneForms * 100) / 100 : 0,
            students: [...row.students].sort(), stations: [...row.stations].sort()
        })).sort((a, b) => b.uniformRate - a.uniformRate || a.teacher.localeCompare(b.teacher));

        const stationNames = [...new Set(growthRows.map(row => row.station))];
        const stations = stationNames.map(station => {
            const rows = growthRows.filter(row => row.station === station).map(row => ({
                student: row.student,
                teachers: row.teachers,
                from: row.from,
                epaFirst: row.epa.count ? row.epa.opa.map(item => opaLabel(item.first)) : null,
                epaLast: row.epa.count ? row.epa.opa.map(item => opaLabel(item.last)) : null,
                milestoneFirst: row.milestone.first ? average(row.milestone.first.levels) : null,
                milestoneLast: row.milestone.last ? average(row.milestone.last.levels) : null,
                jumpAtChange: row.flags.teacherChange.jumpAtChange
            }));
            const allTeachers = [...new Set(rows.flatMap(row => row.teachers))];
            const sharedTeacher = rows.length > 1 && rows.every(row => row.teachers.length === 1 && row.teachers[0] === rows[0].teachers[0]);
            return {
                station, rows, teachers: allTeachers,
                comparison: rows.length < 2 ? '只有一位學員' : sharedTeacher ? '同一教師：起點差異可視為學員差異' : '不同教師：無法區分學員或教師差異'
            };
        });

        // Who to invite to a shared-video calibration first, with the reason for each.
        const priority = new Map();
        const add = (teacher, reason) => {
            if (!priority.has(teacher)) priority.set(teacher, new Set());
            priority.get(teacher).add(reason);
        };
        stations.filter(row => row.comparison.startsWith('不同教師')).forEach(row => row.teachers.forEach(teacher => add(teacher, `${row.station} 由不同教師評不同學員`)));
        growthRows.filter(row => row.flags.teacherChange.jumpAtChange).forEach(row => row.teachers.forEach(teacher => add(teacher, `${row.station} 換教師時等級跳升`)));
        const copies = crossStudentCopies(prepared);
        const copiesByTeacher = new Map();
        copies.forEach(item => item.teachers.forEach(teacher => copiesByTeacher.set(teacher, (copiesByTeacher.get(teacher) || 0) + 1)));
        copiesByTeacher.forEach((count, teacher) => add(teacher, `相同回饋出現在不同學員 ${count} 段`));
        teacherRows.filter(row => row.milestoneForms >= 4 && row.uniformRate >= 0.5).forEach(row => add(row.teacher, `Milestone 全項同分 ${row.uniform}/${row.milestoneForms} 張`));
        const calibration = [...priority.entries()].map(([teacher, reasons]) => ({ teacher, reasons: [...reasons] }))
            .sort((a, b) => b.reasons.length - a.reasons.length || a.teacher.localeCompare(b.teacher));

        return { students, teachers: teacherRows, stations, calibration, copies };
    }

    /* 5. By teacher: the programme director's view of a whole cohort. Listed findings are grouped
     * into four kinds; teacher habits are counted from patterns no single form shows. */
    const FINDING_CATEGORIES = Object.freeze([
        { key: 'comment', label: '評語與等級不符', issues: ['評語用語低於所給等級', '評語用語高於所給等級', '高等級但評語指出仍需監督', '高等級但評語指出有時會遺漏', '有分數但評語說未實際操作', '低等級但沒有改善建議'] },
        { key: 'gap', label: '不同評量互相矛盾', issues: ['DOPS、Mini-CEX 高分但未放手', 'DOPS 與 EPA 落差', 'Milestone 與 EPA 落差'] },
        { key: 'uniform', label: 'Milestone 全項同分', issues: ['全項同分'] },
        { key: 'jump', label: '換教師或換站時等級跳動', issues: ['換教師時等級跳升', '換站時 Milestone 大幅下降'] }
    ]);
    const categoryOf = issue => FINDING_CATEGORIES.find(item => item.issues.includes(issue))?.key || null;
    // Feedback quality per teacher, for the heat map only (each trainee's card lists the forms).
    const FEEDBACK_CATEGORIES = Object.freeze([
        { key: 'empty', label: '回饋空白', issues: ['無回饋'] },
        { key: 'generic', label: '回饋空泛', issues: ['空泛回饋', '空泛欄位', '只寫項目名稱', '貼上檢查單'] },
        { key: 'reused', label: '回饋重複', issues: ['重複使用相同回饋', '同一欄重複', '同表各欄相同'] }
    ]);
    const feedbackCategoryOf = issue => FEEDBACK_CATEGORIES.find(item => item.issues.includes(issue))?.key || null;
    const TEACHER_HABIT = Object.freeze({
        opaText: 15,        // OPA comments this long or longer, word for word, count as the same comment
        formText: 20,       // 表現良好 + 建議加強 of scored forms, likewise
        scoreGap: 5,        // the same comment with scores this far apart
        milestoneDays: 7,   // Milestone and EPA by the same teacher within this many days
        lowMilestone: 2,    // Milestone average at or below this…
        highEpa: 5,         // …while every rated OPA is 3b or above
        lowScore: 74        // a score at or below this with strong praise
    });
    const STRONG_PRAISE = /接近標準|純熟|優異|出色|值得|讚許|成熟|獨立|熟練/;
    const SCORED_TYPES = new Set(['DOPS', 'Mini-CEX', 'CbD']);

    // The same comment given to different trainees with different levels or scores.
    function sameTextDifferentRating(prepared) {
        const groups = new Map();
        const add = (key, use) => {
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(use);
        };
        prepared.forEach(record => {
            if (record.kind === 'EPA') {
                [1, 2, 3].forEach(index => {
                    const value = ratedOpa(record, index);
                    const comment = opaFeedback(record, index);
                    const key = compact(comment);
                    if (value !== null && key.length >= TEACHER_HABIT.opaText) {
                        add(`${record.teacherName}\u0000OPA${index}\u0000${key}`, { record, rating: value, shown: `OPA${index} ${opaLabel(value)}`, text: comment });
                    }
                });
            } else if (SCORED_TYPES.has(record.kind) && dopsScore(record) !== null) {
                const body = [text(record.feedbackGood), text(record.feedbackNeeds)].filter(Boolean).join(' ／ ');
                const key = compact(body);
                if (key.length >= TEACHER_HABIT.formText) add(`${record.teacherName}\u0000form\u0000${key}`, { record, rating: dopsScore(record), shown: `${record.kind} ${dopsScore(record)} 分`, text: body, scored: true });
            }
        });
        return [...groups.values()].filter(uses => {
            if (new Set(uses.map(use => use.record.student)).size < 2) return false;
            const ratings = uses.map(use => use.rating);
            const spread = Math.max(...ratings) - Math.min(...ratings);
            return uses[0].scored ? spread >= TEACHER_HABIT.scoreGap : spread >= 1;
        }).map(uses => ({
            teacher: uses[0].record.teacherName,
            text: uses[0].text,
            uses: uses.map(use => ({ student: use.record.student, date: use.record.date, station: use.record.station, type: use.record.kind, rating: use.shown }))
        }));
    }

    // DOPS and Mini-CEX by the same teacher, for the same trainee on the same day.
    function sameDayPairs(prepared) {
        const byDay = new Map();
        prepared.filter(record => OBSERVED_PROCEDURE_TYPES.has(record.kind) && dopsScore(record) !== null).forEach(record => {
            const key = `${record.teacherName}\u0000${record.student}\u0000${record.date}`;
            if (!byDay.has(key)) byDay.set(key, []);
            byDay.get(key).push(record);
        });
        const pairs = [];
        byDay.forEach(list => {
            list.filter(record => record.kind === 'DOPS').forEach(dops => list.filter(record => record.kind === 'Mini-CEX').forEach(miniCex => {
                const good = compact(dops.feedbackGood);
                pairs.push({
                    teacher: dops.teacherName, student: dops.student, date: dops.date, station: dops.station,
                    dops: dopsScore(dops), miniCex: dopsScore(miniCex),
                    sameScore: dopsScore(dops) === dopsScore(miniCex),
                    sameText: good.length >= REUSE_MIN && good === compact(miniCex.feedbackGood),
                    text: text(dops.feedbackGood)
                });
            }));
        });
        return pairs;
    }

    // Milestone ≤ L2 and EPA at 3b or above from the same teacher for the same trainee within a week.
    function milestoneEpaByTeacher(prepared) {
        const hits = [];
        const epa = prepared.filter(record => record.kind === 'EPA');
        prepared.filter(record => record.kind === 'Milestone').forEach(milestone => {
            const level = average(milestoneLevels(milestone));
            if (level === null || level > TEACHER_HABIT.lowMilestone) return;
            epa.filter(record => record.teacherName === milestone.teacherName && record.student === milestone.student && record.station === milestone.station
                && Math.abs(days(milestone.date, record.date)) <= TEACHER_HABIT.milestoneDays).forEach(record => {
                const rated = [1, 2, 3].map(index => ratedOpa(record, index)).filter(value => value !== null);
                if (!rated.length || !rated.every(value => value >= TEACHER_HABIT.highEpa)) return;
                hits.push({ teacher: milestone.teacherName, student: milestone.student, station: milestone.station, milestoneDate: milestone.date, milestone: level, epaDate: record.date, epa: [1, 2, 3].map(index => opaLabel(ratedOpa(record, index))).join('/') });
            });
        });
        return hits;
    }

    // A low score whose 表現良好 is strong praise. 學前 forms are left out: a low first score with
    // encouraging words is ordinary there.
    function lowScorePraise(prepared) {
        return prepared.filter(record => SCORED_TYPES.has(record.kind) && !/學前/.test(text(record.title))).map(record => ({ record, score: dopsScore(record) }))
            .filter(item => item.score !== null && item.score <= TEACHER_HABIT.lowScore && STRONG_PRAISE.test(text(item.record.feedbackGood)))
            .map(({ record, score }) => ({ teacher: record.teacherName, student: record.student, date: record.date, station: record.station, type: record.kind, score, text: text(record.feedbackGood), words: text(record.feedbackGood).match(STRONG_PRAISE)[0] }));
    }

    function computeTeacherReview(records) {
        const results = computeConsistency(records);
        const prepared = prepare(records);
        const teachers = new Map();
        const row = teacher => {
            if (!teachers.has(teacher)) {
                teachers.set(teacher, {
                    teacher, forms: 0, students: new Set(), findings: [],
                    categories: Object.fromEntries(FINDING_CATEGORIES.map(item => [item.key, 0])),
                    feedback: Object.fromEntries(FEEDBACK_CATEGORIES.map(item => [item.key, 0])),
                    habits: { sameText: [], sameDay: [], milestoneEpa: [], lowPraise: [], copies: [] }
                });
            }
            return teachers.get(teacher);
        };
        prepared.filter(record => OBSERVATION_TYPES.has(record.kind)).forEach(record => {
            const item = row(record.teacherName);
            item.forms += 1;
            item.students.add(record.student);
        });
        results.forEach(result => [...result.scoring, ...result.comment].forEach(item => {
            const category = categoryOf(item.issue);
            if (!category) return;
            const teacher = row(item.teacher);
            teacher.categories[category] += 1;
            teacher.findings.push({ ...item, student: result.student, category });
        }));
        results.forEach(result => result.feedback.forEach(item => {
            const category = feedbackCategoryOf(item.issue);
            if (category && teachers.has(item.teacher)) teachers.get(item.teacher).feedback[category] += 1;
        }));
        sameTextDifferentRating(prepared).forEach(item => row(item.teacher).habits.sameText.push(item));
        sameDayPairs(prepared).forEach(item => row(item.teacher).habits.sameDay.push(item));
        milestoneEpaByTeacher(prepared).forEach(item => row(item.teacher).habits.milestoneEpa.push(item));
        lowScorePraise(prepared).forEach(item => row(item.teacher).habits.lowPraise.push(item));
        crossStudentCopies(prepared).forEach(item => item.teachers.forEach(teacher => row(teacher).habits.copies.push(item)));

        const teacherRows = [...teachers.values()].map(item => {
            const total = Object.values(item.categories).reduce((sum, value) => sum + value, 0);
            const habits = item.habits;
            // Same-day pairs count only when the text is the same: a similar score on one day is ordinary.
            const habitCount = habits.sameText.length + habits.sameDay.filter(pair => pair.sameText).length
                + habits.milestoneEpa.length + habits.lowPraise.length + habits.copies.length;
            return {
                ...item, students: [...item.students].sort(), total, habitCount,
                rate: item.forms ? Math.round(total / item.forms * 1000) / 10 : null,
                findings: item.findings.sort((a, b) => a.date.localeCompare(b.date))
            };
        }).filter(item => item.total || item.habitCount)
            .sort((a, b) => b.total - a.total || b.habitCount - a.habitCount || a.teacher.localeCompare(b.teacher));

        const perHundred = (value, forms) => (forms ? Math.round(value / forms * 1000) / 10 : null);
        const heatmap = [...teachers.values()].filter(item => item.forms).map(item => ({
            teacher: item.teacher, forms: item.forms,
            values: Object.fromEntries([
                ...FINDING_CATEGORIES.map(category => [category.key, perHundred(item.categories[category.key], item.forms)]),
                ...FEEDBACK_CATEGORIES.map(category => [category.key, perHundred(item.feedback[category.key], item.forms)])
            ]),
            counts: { ...item.categories, ...item.feedback }
        })).sort((a, b) => b.forms - a.forms || a.teacher.localeCompare(b.teacher));

        // Trainee × station grids. Columns follow the official station order, keeping only stations
        // someone has rotated through.
        const station = (result, name) => result.opportunity.find(item => item.station === name);
        const stationsSeen = DIAGNOSTIC_ORDER.filter(name => results.some(result => station(result, name)));
        const releaseFindings = new Map();
        results.forEach(result => result.scoring.filter(item => item.issue === 'DOPS、Mini-CEX 高分但未放手')
            .forEach(item => releaseFindings.set(`${result.student}\u0000${item.station}`, item.detail.startsWith('明顯未放手') ? 'clear' : 'near')));
        const byStudent = new Map();
        prepared.forEach(record => {
            if (!byStudent.has(record.student)) byStudent.set(record.student, []);
            byStudent.get(record.student).push(record);
        });
        const releaseMatrix = {
            stations: stationsSeen.filter(name => prepared.some(record => record.station === name && record.kind === 'EPA')),
            rows: results.map(result => ({
                student: result.student,
                program: result.program,
                cells: Object.fromEntries(stationsSeen.map(name => {
                    const epa = (byStudent.get(result.student) || []).filter(record => record.station === name && record.kind === 'EPA' && ratedOpa(record, 2) !== null);
                    const row = station(result, name);
                    if (!epa.length) return [name, row ? { level: null, inProgress: days(row.to, result.latestDate) <= IN_PROGRESS_DAYS } : null];
                    const last = epa[epa.length - 1];
                    return [name, {
                        level: ratedOpa(last, 2), label: opaLabel(ratedOpa(last, 2)), date: last.date, teacher: last.teacherName, forms: epa.length,
                        inProgress: days(row.to, result.latestDate) <= IN_PROGRESS_DAYS,
                        release: releaseFindings.get(`${result.student}\u0000${name}`) || null
                    }];
                }))
            }))
        };
        const opportunityMatrix = {
            stations: stationsSeen,
            rows: results.map(result => ({
                student: result.student,
                cells: Object.fromEntries(stationsSeen.map(name => {
                    const row = station(result, name);
                    if (!row) return [name, null];
                    const need = row.expected ? Object.values(row.expected).reduce((sum, value) => sum + value, 0) : 0;
                    const have = row.expected ? Object.entries(row.expected).reduce((sum, [type, value]) => sum + Math.min(row.counts[type], value), 0) : 0;
                    return [name, { status: row.status, ratio: need ? Math.round(have / need * 100) : null, missing: row.missing, counts: row.counts, expected: row.expected, from: row.from, to: row.to }];
                }))
            }))
        };

        const allFindings = teacherRows.flatMap(item => item.findings);
        const release = allFindings.filter(item => item.issue === 'DOPS、Mini-CEX 高分但未放手');
        return {
            students: results.map(result => result.student),
            categories: FINDING_CATEGORIES.map(({ key, label }) => ({ key, label, count: allFindings.filter(item => item.category === key).length })),
            release: { clear: release.filter(item => item.detail.startsWith('明顯未放手')).length, near: release.filter(item => item.detail.startsWith('接近獨立')).length },
            inProgress: results.flatMap(result => result.opportunity.filter(item => days(item.to, result.latestDate) <= IN_PROGRESS_DAYS)
                .map(item => ({ student: result.student, station: item.station }))),
            teachers: teacherRows,
            heatmap,
            heatmapColumns: [...FINDING_CATEGORIES, ...FEEDBACK_CATEGORIES].map(({ key, label }) => ({ key, label, feedback: FEEDBACK_CATEGORIES.some(item => item.key === key) })),
            releaseMatrix,
            opportunityMatrix
        };
    }

    return { computeConsistency, compareTeachers, computeTeacherReview, FINDING_CATEGORIES, TEACHER_HABIT, EXPECTED_COUNTS, DOPS_EPA, RELEASE };
})(growth.helpers, growth.computeStationGrowth);
    const api = { ...growth, ...consistency };
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) {
        root.computeStationGrowth = api.computeStationGrowth;
        root.computeMilestoneJourney = api.computeMilestoneJourney;
        root.MILESTONE_STATION_DROP = api.MILESTONE_STATION_DROP;
        root.STATION_ALIASES = api.STATION_ALIASES;
        root.isDiagnosticStation = api.isDiagnosticStation;
        root.isWholeTaskStation = api.isWholeTaskStation;
        root.computeConsistency = api.computeConsistency;
        root.compareTeachers = api.compareTeachers;
        root.computeTeacherReview = api.computeTeacherReview;
        root.FINDING_CATEGORIES = api.FINDING_CATEGORIES;
        root.EXPECTED_COUNTS = api.EXPECTED_COUNTS;
    }
})(typeof globalThis === 'undefined' ? this : globalThis);
