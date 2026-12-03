import { parseTrackFile, readTrackFiles, generateWeek, mondayOf, weekdayIndex, buildFileName } from "./scheduler.js";
import { createZip } from "./zip.js";
import { mp3DurationMs } from "./mp3.js";
import { previousWeek, saveWeek, hasHistory, clearHistory } from "./history.js";

const $ = id => document.getElementById(id);

let tracks = [];
let week = [];
// Verhindert, dass ein langsames Einlesen eine neuere Auswahl überschreibt.
let loadId = 0;

const weekdayFormat = new Intl.DateTimeFormat("de-DE", {
    weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC"
});

function formatDuration(ms) {
    const total = Math.round(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

function resetOutput() {
    week = [];
    $("output").hidden = true;
    $("day-list").replaceChildren();
    $("preview").replaceChildren();
}

function readSettings() {
    const startDate = $("start-date").value;
    const extension = $("extension").value.trim().toUpperCase();

    if (!startDate) throw new Error("Bitte ein Datum wählen.");

    const firstDay = weekdayIndex(startDate);
    const christmasIntervals = [...document.querySelectorAll(".christmas-interval")].map((input, day) => {
        // Tage vor dem Startdatum werden nicht erzeugt.
        if (day < firstDay) return null;
        const value = input.value.trim();
        if (value === "" && !input.validity.badInput) return null;
        if (!/^\d{1,3}$/.test(value)) {
            throw new Error(`${input.dataset.day}: ganze Zahl von 0 bis 999 oder leer lassen.`);
        }
        return Number(value);
    });
    if (!/^[A-Z0-9]{1,5}$/.test(extension)) throw new Error("Endung: 1–5 Buchstaben oder Ziffern.");

    return { startDate, extension, christmasIntervals };
}

function updateWeekHint() {
    const value = $("start-date").value;
    if (!value) {
        $("week-hint").textContent = "";
        return;
    }
    const monday = mondayOf(value);
    const sunday = new Date(monday.getTime() + 6 * 86400000);
    const start = new Date(`${value}T00:00:00Z`);
    const firstDay = weekdayIndex(value);
    const extension = $("extension").value.trim().toUpperCase();
    $("week-hint").textContent =
        `${weekdayFormat.format(start)} bis ${weekdayFormat.format(sunday)} (${firstDay === 6 ? "1 Playlist" : `${7 - firstDay} Playlisten`}) · ` +
        `erste Datei: ${buildFileName(start, extension)}`;
    document.querySelectorAll(".christmas-interval").forEach((input, day) => {
        input.disabled = day < firstDay;
    });
    updateHistoryHint();
}

const isoDay = date => date.toISOString().slice(0, 10);

function updateHistoryHint() {
    const value = $("start-date").value;
    const previous = value ? previousWeek(isoDay(mondayOf(value))) : null;
    $("history-hint").textContent = previous
        ? `Anschluss an die gespeicherte Woche ab ${weekdayFormat.format(new Date(previous.monday))}`
        : "Keine Vorwoche gespeichert. Der Stand wird beim Herunterladen gemerkt.";
    $("clear-history").hidden = !hasHistory();
}

// Erst ein Download macht die Woche zum Anschluss für die nächste.
function remember() {
    const saved = saveWeek(isoDay(mondayOf(isoDay(week[0].date))), week.state);
    $("generate-status").textContent = saved
        ? "Heruntergeladen. Stand für die Folgewoche gespeichert."
        : "Heruntergeladen. Der Stand konnte in diesem Browser nicht gespeichert werden.";
    updateHistoryHint();
}

async function readText(file) {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    // Manche Windows-Programme exportieren UTF-16.
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" :
        bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
    return new TextDecoder(encoding).decode(buffer);
}

function startLoading() {
    resetOutput();
    tracks = [];
    $("generate").disabled = true;
    $("generate-status").textContent = "";
    $("error-list").replaceChildren();
    return ++loadId;
}

async function loadFile(file) {
    if (!file) return;
    const id = startLoading();

    let result;
    try {
        result = parseTrackFile(await readText(file));
    } catch (error) {
        console.error(error);
        if (id === loadId) $("file-status").textContent = "Die Datei konnte nicht gelesen werden.";
        return;
    }
    if (id === loadId) showTracks(file.name, result);
}

async function loadFolder(files) {
    if (!files.length) return;
    const id = startLoading();
    const folder = files[0].webkitRelativePath.split("/")[0] || "Ordner";
    $("file-status").textContent = "MP3-Dateien werden gelesen …";

    const result = await readTrackFiles(files, mp3DurationMs, (done, total) => {
        if (id === loadId) $("file-status").textContent = `MP3-Dateien werden gelesen … ${done} von ${total}`;
    });
    if (id === loadId) showTracks(folder, result);
}

function showTracks(sourceName, result) {
    tracks = result.tracks;
    const totalMs = tracks.reduce((sum, track) => sum + track.durationMs, 0);

    let message = `${sourceName}: ${tracks.length} Titel`;
    const christmasTotal = tracks.filter(track => track.christmas).length;
    if (christmasTotal) message += ` (davon ${christmasTotal} Weihnachtstitel)`;
    if (tracks.length) {
        message += `, zusammen ${formatDuration(totalMs)}, im Schnitt ${formatDuration(totalMs / tracks.length)}`;
    }
    if (result.duplicates) message += ` · ${result.duplicates} Duplikat(e) ignoriert`;
    if (result.errors.length) message += ` · ${result.errors.length} Eintrag/Einträge übersprungen`;
    if (tracks.length && totalMs < 86400000) {
        message += ". Hinweis: Der Pool füllt keine 24 Stunden, Titel wiederholen sich am selben Tag.";
    }
    $("file-status").textContent = message;

    for (const error of result.errors.slice(0, 10)) {
        const item = document.createElement("li");
        item.textContent = error.line
            ? `Zeile ${error.line}: ${error.reason} („${error.text.slice(0, 80)}“)`
            : `${error.text}: ${error.reason}`;
        $("error-list").appendChild(item);
    }

    $("generate").disabled = tracks.length === 0;
}

function download(name, blob) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Verzögert freigeben, damit der Download sicher gestartet ist.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showPreview(day) {
    $("preview-title").textContent = `Vorschau: ${day.name}`;
    $("preview").replaceChildren(...day.entries.map(entry => {
        const row = document.createElement("li");
        row.className = entry.christmas ? "track track--christmas" : "track";

        const cell = (className, text) => {
            const element = document.createElement("span");
            element.className = className;
            element.textContent = text;
            return element;
        };

        const name = cell("track__name", entry.name || "(ohne Namen)");
        // Zusätzlich zur Farbe ein Zeichen, damit es auch ohne Farbsehen auffällt.
        if (entry.christmas) name.prepend(cell("track__badge", "🎄 "));

        row.append(cell("track__time", entry.time), name, cell("track__id", entry.id));
        return row;
    }));
    $("preview").scrollTop = 0;
}

function generate() {
    $("generate-status").textContent = "";
    try {
        const settings = readSettings();
        const previous = previousWeek(isoDay(mondayOf(settings.startDate)));
        week = generateWeek(tracks, { ...settings, previousState: previous?.state });
    } catch (error) {
        resetOutput();
        $("generate-status").textContent = error.message;
        return;
    }

    $("day-list").replaceChildren(...week.map(day => {
        const item = document.createElement("li");
        item.className = "day";

        const label = document.createElement("span");
        label.className = "day__label";
        label.textContent = `${weekdayFormat.format(day.date)} · ${day.name} · ${day.lines.length} Titel` +
            (day.christmasCount ? `, davon ${day.christmasCount} Weihnachten` : "");

        const view = document.createElement("button");
        view.type = "button";
        view.className = "small";
        view.textContent = "Ansehen";
        view.addEventListener("click", () => showPreview(day));

        const save = document.createElement("button");
        save.type = "button";
        save.className = "small";
        save.textContent = "Laden";
        save.addEventListener("click", () => {
            download(day.name, new Blob([day.content], { type: "application/octet-stream" }));
            remember();
        });

        item.append(label, view, save);
        return item;
    }));

    $("output").hidden = false;
    showPreview(week[0]);
    $("generate-status").textContent = `${week.length === 1 ? "1 Playlist" : `${week.length} Playlisten`} erstellt. Erneutes Klicken mischt neu.`;
}

function downloadAll() {
    if (!week.length) return;
    download(`Playlisten_${week[0].name.split(".")[0]}.zip`, createZip(week));
    remember();
}

function setup() {
    // Vorbelegung: nächster Montag (lokales Datum).
    const date = new Date();
    date.setDate(date.getDate() + ((8 - date.getDay()) % 7 || 7));
    $("start-date").value = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0")
    ].join("-");
    updateWeekHint();

    const zone = $("drop-zone");
    const input = $("file-input");

    const folderInput = $("folder-input");
    $("folder-button").addEventListener("click", () => folderInput.click());
    folderInput.addEventListener("change", async () => {
        const files = [...folderInput.files];
        folderInput.value = "";
        await loadFolder(files);
    });

    zone.addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
        await loadFile(input.files[0]);
        input.value = "";
    });

    // Verhindert, dass der Browser daneben abgelegte Dateien öffnet.
    for (const type of ["dragover", "drop"]) {
        window.addEventListener(type, event => event.preventDefault());
    }
    zone.addEventListener("dragover", () => zone.classList.add("drop-zone--active"));
    zone.addEventListener("dragleave", () => zone.classList.remove("drop-zone--active"));
    zone.addEventListener("drop", event => {
        zone.classList.remove("drop-zone--active");
        loadFile(event.dataTransfer?.files[0]);
    });

    for (const field of [$("start-date"), $("extension"), ...document.querySelectorAll(".christmas-interval")]) {
        field.addEventListener("input", () => {
            // Alte Ausgabe passt nicht mehr zu den Einstellungen.
            resetOutput();
            $("generate-status").textContent = "";
            updateWeekHint();
        });
    }

    $("generate").addEventListener("click", generate);
    $("download-all").addEventListener("click", downloadAll);
    $("clear-history").addEventListener("click", () => {
        if (!confirm("Gespeicherte Wochen löschen? Die Rotation beginnt dann von vorn.")) return;
        clearHistory();
        resetOutput();
        $("generate-status").textContent = "Verlauf gelöscht.";
        updateHistoryHint();
    });

    let installEvent = null;
    window.addEventListener("beforeinstallprompt", event => {
        event.preventDefault();
        installEvent = event;
        $("install").hidden = false;
    });
    $("install").addEventListener("click", async () => {
        await installEvent?.prompt();
        installEvent = null;
        $("install").hidden = true;
    });

    if ("serviceWorker" in navigator) setupUpdates();
}

// Eine neue Version wartet, bis auf "Neue Version laden" geklickt wird.
async function setupUpdates() {
    let requested = false;
    let waiting = null;

    const offer = worker => {
        waiting = worker;
        $("update").hidden = false;
    };

    $("update-button").addEventListener("click", () => {
        requested = true;
        $("update-button").disabled = true;
        waiting?.postMessage("SKIP_WAITING");
    });
    navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (requested) location.reload();
    });

    try {
        const registration = await navigator.serviceWorker.register("sw.js");
        // Ohne Controller ist es die Erstinstallation, kein Update.
        const watch = worker => worker?.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) offer(worker);
        });

        if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);
        watch(registration.installing);
        registration.addEventListener("updatefound", () => watch(registration.installing));

        // Auch ein lange offenes Fenster soll Updates bemerken.
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden) registration.update().catch(() => {});
        });
    } catch (error) {
        console.warn("Service Worker nicht registriert:", error);
    }
}

setup();
