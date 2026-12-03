// Reine Logik ohne DOM-Zugriff: TXT einlesen, Woche planen, Dateien bauen.

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TRACK_MS = 4 * 60 * 60 * 1000;

// Akzeptiert "hh:mm:ss", "mm:ss" oder reine Sekunden, jeweils
// optional mit Nachkommastellen ("03:25,500" bzw. "205.5").
export function parseDuration(value) {
    const text = value.trim().replace(",", ".");
    if (!/^(\d+:){0,2}\d+(\.\d+)?$/.test(text)) return null;

    const parts = text.split(":").map(Number);
    if (parts.length > 1 && parts.slice(1).some(part => part >= 60)) return null;

    const ms = Math.round(parts.reduce((sum, part) => sum * 60 + part, 0) * 1000);
    return ms > 0 && ms <= MAX_TRACK_MS ? ms : null;
}

// "33africa_Cpg Zagreb_[92026002892].mp3" -> "92026002892"
// Die ID steht in eckigen Klammern am Ende, direkt vor der Endung.
export function extractId(fileName) {
    const match = fileName.trim().replace(/^"|"$/g, "")
        .match(/\[(\d{11})\](\.[A-Za-z0-9]{1,5})?$/);
    return match ? match[1] : null;
}

// Weihnachtstitel: Der Dateiname (ohne Pfad) beginnt mit "ZZW".
export function isChristmas(fileName) {
    const base = fileName.trim().replace(/^"|"$/g, "").split(/[\\/]/).pop();
    return /^ZZW/i.test(base);
}

// "…\\33africa_Cpg Zagreb_[92026002892].mp3" -> "33africa_Cpg Zagreb"
export function titleName(fileName) {
    const base = fileName.trim().replace(/^"|"$/g, "").split(/[\\/]/).pop();
    return base.replace(/[ _-]*\[\d{11}\](\.[A-Za-z0-9]{1,5})?$/, "");
}

export function parseTrackFile(text) {
    const tracks = [];
    const errors = [];
    const seen = new Set();
    let duplicates = 0;

    text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/).forEach((line, index) => {
        if (!line.trim()) return;

        const fields = line.split(";").map(field => field.trim());
        // Ein abschließendes Semikolon ist erlaubt.
        while (fields.length > 2 && fields[fields.length - 1] === "") fields.pop();

        const fail = reason => errors.push({ line: index + 1, text: line, reason });

        if (fields.length < 2) return fail("erwartet: Dateiname;Länge");

        // Die Länge ist das letzte Feld; Semikolons im Titel stören so nicht.
        const length = fields.pop();

        const fileName = fields.join(";");
        const id = extractId(fileName);
        if (!id) return fail("keine [11-stellige ID] am Ende des Dateinamens");

        const durationMs = parseDuration(length);
        if (!durationMs) return fail("Länge nicht lesbar");

        if (seen.has(id)) {
            duplicates += 1;
            return;
        }

        seen.add(id);
        tracks.push({ id, durationMs, name: titleName(fileName), christmas: isChristmas(fileName) });
    });

    return { tracks, errors, duplicates };
}

// Titelliste direkt aus MP3-Dateien; getDuration liefert Millisekunden.
export async function readTrackFiles(files, getDuration, onProgress = () => {}) {
    const mp3s = files.filter(file => /\.mp3$/i.test(file.name) && !file.name.startsWith("._"));
    const tracks = [];
    const errors = [];
    const seen = new Set();
    let duplicates = 0;

    for (const [index, file] of mp3s.entries()) {
        if (index % 25 === 0) onProgress(index, mp3s.length);

        const fail = reason => errors.push({ text: file.webkitRelativePath || file.name, reason });
        const id = extractId(file.name);

        if (!id) {
            fail("keine [11-stellige ID] am Ende des Dateinamens");
            continue;
        }
        if (seen.has(id)) {
            duplicates += 1;
            continue;
        }

        let durationMs = null;
        try {
            durationMs = await getDuration(file);
        } catch (error) {
            console.warn(file.name, error);
        }
        if (!durationMs || durationMs > MAX_TRACK_MS) {
            fail("Länge nicht lesbar");
            continue;
        }

        seen.add(id);
        tracks.push({ id, durationMs, name: titleName(file.name), christmas: isChristmas(file.name) });
    }

    return { tracks, errors, duplicates };
}

// Zufallszahl 0 <= n < max ohne Modulo-Verzerrung.
function randomInt(max) {
    const limit = Math.floor(0x100000000 / max) * max;
    const buffer = new Uint32Array(1);
    do {
        crypto.getRandomValues(buffer);
    } while (buffer[0] >= limit);
    return buffer[0] % max;
}

function shuffle(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

// Rotation: Jeder Titel läuft einmal, bevor sich etwas wiederholt.
// Beim Neumischen dürfen die zuletzt gespielten Titel (halber Pool)
// nicht direkt wieder an den Anfang rutschen.
// "saved" ({ played, history } mit IDs) setzt den Stand der Vorwoche fort.
function createRotation(tracks, saved) {
    const gap = Math.floor(tracks.length / 2);
    const byId = new Map(tracks.map(track => [track.id, track]));
    const known = ids => (Array.isArray(ids) ? ids : []).filter(id => byId.has(id));
    const history = known(saved?.history).slice(-tracks.length);
    // IDs, die in der laufenden Runde schon dran waren.
    let played = new Set(known(saved?.played));

    // Mischt die offenen Titel; kürzlich gespielte kommen nicht nach vorn.
    function arrange(pool) {
        const recent = new Set(gap > 0 ? history.slice(-gap) : []);
        const fresh = shuffle(pool.filter(track => !recent.has(track.id)));
        const held = pool.filter(track => recent.has(track.id));
        return [...fresh.slice(0, gap), ...shuffle([...fresh.slice(gap), ...held])];
    }

    // Neue Titel gelten als noch nicht gespielt.
    let deck = arrange(tracks.filter(track => !played.has(track.id)));

    function next() {
        if (deck.length === 0) {
            played = new Set();
            deck = arrange(tracks);
        }

        const track = deck.shift();
        played.add(track.id);
        history.push(track.id);
        if (history.length > tracks.length) history.shift();
        return track;
    }

    // Ohne Titel dieser Gruppe bleibt der alte Stand erhalten.
    next.state = () => tracks.length ? { played: [...played], history: [...history] } : saved;
    return next;
}

const WEEKDAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

// intervals: je Wochentag die Anzahl anderer Titel vor einem Weihnachtstitel.
// 0 = nur Weihnachtstitel, null = keine Weihnachtstitel.
// Beide Gruppen rotieren getrennt über die ganze Woche.
function createSequence(tracks, intervals, saved, firstDay) {
    const christmas = tracks.filter(track => track.christmas);
    const others = tracks.filter(track => !track.christmas);

    intervals.forEach((interval, day) => {
        if (day < firstDay) return;

        if (interval === 0 && christmas.length === 0) {
            throw new Error(`${WEEKDAYS[day]}: 0 bedeutet nur Weihnachtstitel, es sind aber keine geladen.`);
        }
        if (interval === null && others.length === 0) {
            throw new Error(`${WEEKDAYS[day]}: Nur Weihnachtstitel geladen, das Feld darf nicht leer sein.`);
        }
    });

    const nextChristmas = createRotation(christmas, saved?.christmas);
    const nextOther = createRotation(others, saved?.others);
    // Andere Titel seit dem letzten Weihnachtstitel; läuft über Mitternacht weiter.
    let count = Number.isInteger(saved?.count) ? saved.count : 0;

    function next(dayIndex) {
        const interval = intervals[dayIndex];

        if (interval === null || christmas.length === 0) {
            count = 0;
            return nextOther();
        }
        if (others.length === 0 || count >= interval) {
            count = 0;
            return nextChristmas();
        }
        count += 1;
        return nextOther();
    }

    next.state = () => ({ count, christmas: nextChristmas.state(), others: nextOther.state() });
    return next;
}

// 0 = Montag ... 6 = Sonntag
export function weekdayIndex(isoDate) {
    return (new Date(`${isoDate}T00:00:00Z`).getUTCDay() + 6) % 7;
}

// Montag (UTC) der Woche, in der das Datum "JJJJ-MM-TT" liegt.
export function mondayOf(isoDate) {
    const date = new Date(`${isoDate}T00:00:00Z`);
    const offset = (date.getUTCDay() + 6) % 7;
    return new Date(date.getTime() - offset * DAY_MS);
}

const pad = number => String(number).padStart(2, "0");

export function buildFileName(date, extension) {
    return "M" +
        pad(date.getUTCFullYear() % 100) +
        pad(date.getUTCMonth() + 1) +
        pad(date.getUTCDate()) +
        "." + extension;
}

// Erzeugt Tagesdateien vom Startdatum bis Sonntag (1 = Montag ... 7 =
// Sonntag). Jeder Tag beginnt um 00:00; aufgenommen wird jeder Titel, der vor 24:00 startet.
export function generateWeek(tracks, { startDate, extension = "G324", christmasIntervals = Array(7).fill(5), previousState }) {
    if (tracks.length === 0) throw new Error("Keine gültigen Titel vorhanden.");

    const monday = mondayOf(startDate);
    const firstDay = weekdayIndex(startDate);
    const next = createSequence(tracks, christmasIntervals, previousState, firstDay);

    const days = Array.from({ length: 7 - firstDay }, (_, offset) => {
        const dayIndex = firstDay + offset;
        const date = new Date(monday.getTime() + dayIndex * DAY_MS);
        const lines = [];
        const entries = [];
        let christmasCount = 0;
        let position = 0;

        while (position < DAY_MS) {
            const track = next(dayIndex);
            const minutes = Math.floor(position / 60000);
            const hour = pad(Math.floor(minutes / 60));
            const minute = pad(minutes % 60);
            lines.push(`${dayIndex + 1};${hour};${minute};${track.id}`);
            entries.push({ time: `${hour}:${minute}`, name: track.name, id: track.id, christmas: track.christmas });
            position += track.durationMs;
            if (track.christmas) christmasCount += 1;
        }

        return {
            date,
            name: buildFileName(date, extension),
            christmasCount,
            lines,
            entries,
            content: lines.join("\r\n") + "\r\n",
            overhangMs: position - DAY_MS
        };
    });

    // Stand am Wochenende, damit die Folgewoche daran anschließen kann.
    days.state = next.state();
    return days;
}
