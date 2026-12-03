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

        const id = extractId(fields.join(";"));
        if (!id) return fail("keine [11-stellige ID] am Ende des Dateinamens");

        const durationMs = parseDuration(length);
        if (!durationMs) return fail("Länge nicht lesbar");

        if (seen.has(id)) {
            duplicates += 1;
            return;
        }

        seen.add(id);
        tracks.push({ id, durationMs });
    });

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
function createRotation(tracks) {
    const gap = Math.floor(tracks.length / 2);
    const history = [];
    let deck = [];

    return function next() {
        if (deck.length === 0) {
            const recent = new Set(gap > 0 ? history.slice(-gap) : []);
            const fresh = shuffle(tracks.filter(track => !recent.has(track)));
            const head = fresh.slice(0, gap);
            const tail = shuffle([...fresh.slice(gap), ...recent]);
            deck = [...head, ...tail];
        }

        const track = deck.shift();
        history.push(track);
        if (history.length > tracks.length) history.shift();
        return track;
    };
}

// Montag (UTC) der Woche, in der das Datum "JJJJ-MM-TT" liegt.
export function mondayOf(isoDate) {
    const date = new Date(`${isoDate}T00:00:00Z`);
    const offset = (date.getUTCDay() + 6) % 7;
    return new Date(date.getTime() - offset * DAY_MS);
}

const pad = number => String(number).padStart(2, "0");

export function buildFileName(date, prefix, extension) {
    return prefix +
        pad(date.getUTCFullYear() % 100) +
        pad(date.getUTCMonth() + 1) +
        pad(date.getUTCDate()) +
        "." + extension;
}

// Erzeugt 7 Tagesdateien (1 = Montag ... 7 = Sonntag). Jeder Tag
// beginnt um 00:00; aufgenommen wird jeder Titel, der vor 24:00 startet.
export function generateWeek(tracks, { startDate, prefix = "M", extension = "G324" }) {
    if (tracks.length === 0) throw new Error("Keine gültigen Titel vorhanden.");

    const monday = mondayOf(startDate);
    const next = createRotation(tracks);

    return Array.from({ length: 7 }, (_, dayIndex) => {
        const date = new Date(monday.getTime() + dayIndex * DAY_MS);
        const lines = [];
        let position = 0;

        while (position < DAY_MS) {
            const track = next();
            const minutes = Math.floor(position / 60000);
            lines.push(`${dayIndex + 1};${pad(Math.floor(minutes / 60))};${pad(minutes % 60)};${track.id}`);
            position += track.durationMs;
        }

        return {
            date,
            name: buildFileName(date, prefix, extension),
            lines,
            content: lines.join("\r\n") + "\r\n",
            overhangMs: position - DAY_MS
        };
    });
}
