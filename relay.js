/* Relay import: match form identity and merge original assessment fields only. */
function relayIdentityText(value) {
    return String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
}

function getRelayIdentityKey(record) {
    const fields = ['studentName', 'date', 'type', 'title', 'teacherName'].map(key => relayIdentityText(record[key]));
    // Incomplete identities may be deduplicated by full content, but cannot safely update a form.
    if (fields.some(value => !value) || /^(未知|未知學員)$/.test(fields[0]) || fields[1] === '1900-01-01'
        || /^(Unknown|未分類)$/i.test(fields[2]) || /^(未定義表單|評量表)$/.test(fields[3])
        || /^(未註明|未知|未提供)$/.test(fields[4])) return null;
    return JSON.stringify(fields);
}

function relayText(value, scored = false) {
    let text = String(value ?? '').replace(/\r\n?/g, '\n').trim();
    if (scored) {
        text = text.replace(/<[^>]*>/g, ' ').trim().replace(/\s*分$/, '').trim();
        if (!text || text === '--' || text === '未評' || Number(text) === 0) return '';
        if (Number.isFinite(Number(text))) return String(Number(text));
    }
    return text;
}

function relayStudentFeedback(record) {
    return [...new Set([record.studentFeedback, ...(record.formFields || [])
        .filter(field => isStudentFeedbackLabel(field.label)).map(field => field.content)]
        .map(value => relayText(value)).filter(Boolean))].join('\n');
}

function relayStations(text) {
    const seen = new Map();
    return String(text || '').split(';').filter(part => part.trim()).map(part => {
        const colon = part.search(/[:：]/);
        const label = (colon < 0 ? part : part.slice(0, colon)).trim();
        const normalized = relayIdentityText(label);
        const occurrence = seen.get(normalized) || 0;
        seen.set(normalized, occurrence + 1);
        return {key: JSON.stringify([normalized, occurrence]), label, value: colon < 0 ? '' : part.slice(colon + 1).trim()};
    });
}

function relayUsesStationAverage(record) {
    return /學期測驗|成績紀錄表/.test(relayIdentityText(record.title)) && relayStations(record.stationDetails).length > 0;
}

function getRelayFields(record) {
    const fields = new Map();
    const add = (key, kind, label, value, extra = {}, scored = false) => fields.set(key,
        {key, kind, label, value: String(value ?? ''), text: relayText(value, scored), ...extra});
    for (const [key, label] of [['scoreRaw','總分'], ['skillName','操作項目'],
        ['trainingProgram','訓練類別'], ['trainingType','訓練別／科別'],
        ['feedbackGood','表現良好'], ['feedbackNeeds','建議加強']]) {
        if (key === 'scoreRaw' && relayUsesStationAverage(record)) continue;
        add(key, 'simple', label, record[key], {property:key}, key === 'scoreRaw');
        if (['trainingProgram','trainingType'].includes(key) && relayIdentityText(record[key]) === '未分類') fields.get(key).text = '';
    }
    add('studentFeedback', 'simple', '學生回饋', relayStudentFeedback(record), {property:'studentFeedback'});
    for (const [property, prefix] of [['opaScores','OPA 等級'], ['opaFeedbacks','OPA 回饋'], ['milestoneLevels','Milestone']]) {
        for (const [name, value] of Object.entries(record[property] || {})) {
            add(`${property}:${name}`, 'nested', `${prefix} ${name}`, value, {property,name});
        }
    }
    for (const station of relayStations(record.stationDetails)) {
        add(`station:${station.key}`, 'station', station.label, station.value, {name:station.key}, true);
    }
    const seen = new Map();
    for (const field of record.formFields || []) {
        if (isStudentFeedbackLabel(field.label)) continue; // Same response may live in a main CSV column or other fields.
        const label = relayIdentityText(field.label);
        const occurrence = seen.get(label) || 0;
        seen.set(label, occurrence + 1);
        add(`form:${JSON.stringify([label,occurrence])}`, 'form', field.label, field.content, {name:label,occurrence});
    }
    return fields;
}

function getRelayContentKey(record) {
    return JSON.stringify([...getRelayFields(record)].filter(([,field]) => field.text)
        .map(([key,field]) => [key,field.text]).sort(([a],[b]) => a.localeCompare(b)));
}

function compareRelayRecords(existing, incoming) {
    const old = getRelayFields(existing);
    const fills = [], conflicts = [];
    for (const [key, field] of getRelayFields(incoming)) {
        if (!field.text) continue; // An incoming blank never erases a previous answer.
        const previous = old.get(key);
        if (!previous?.text) fills.push(field);
        else if (previous.text !== field.text) conflicts.push({...field, previous:previous.value});
    }
    return {fills, conflicts};
}

function applyRelayChanges(record, changes) {
    const merged = JSON.parse(JSON.stringify(record));
    for (const field of changes) {
        if (field.kind === 'simple') {
            merged[field.property] = field.value;
            if (field.property === 'studentFeedback') {
                merged.formFields = (merged.formFields || []).filter(item => !isStudentFeedbackLabel(item.label));
            }
        } else if (field.kind === 'nested') {
            (merged[field.property] ||= {})[field.name] = field.value;
        } else if (field.kind === 'station') {
            const stations = relayStations(merged.stationDetails);
            const target = stations.find(station => station.key === field.name);
            if (target) target.value = field.value;
            else stations.push({label:field.label,value:field.value});
            merged.stationDetails = stations.map(station => `${station.label}:${station.value}`).join('; ');
        } else if (field.kind === 'form') {
            const fields = merged.formFields ||= [];
            const matches = fields.filter(item => relayIdentityText(item.label) === field.name);
            if (matches[field.occurrence]) matches[field.occurrence].content = field.value;
            else fields.push({label:field.label,content:field.value});
        }
    }
    if (relayUsesStationAverage(merged)) {
        const average = averageScoredStations(merged.stationDetails);
        if (average) merged.scoreRaw = average;
    }
    return merged;
}

function findRelayCandidates(existing, incoming) {
    const key = getRelayIdentityKey(incoming);
    if (!key) return [];
    const matches = existing.filter(record => getRelayIdentityKey(record) === key);
    if (matches.length < 2) return matches;
    const instrument = relayIdentityText(incoming.instrumentType);
    const instrumentMatches = instrument ? matches.filter(record => relayIdentityText(record.instrumentType) === instrument) : [];
    return instrumentMatches.length === 1 ? instrumentMatches : matches;
}
