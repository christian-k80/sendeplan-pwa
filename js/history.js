// Speichert je Woche (Montag, "JJJJ-MM-TT") den Rotationsstand im Browser.

const KEY = "sendeplan.weeks";
const MAX_WEEKS = 12;

function readAll() {
    try {
        const data = JSON.parse(localStorage.getItem(KEY));
        return data && typeof data === "object" ? data : {};
    } catch {
        return {};
    }
}

// Jüngste gespeicherte Woche vor der Zielwoche. Die Zielwoche selbst zählt
// nicht, damit erneutes Erzeugen nicht an sich selbst anschließt.
export function previousWeek(monday) {
    const all = readAll();
    const key = Object.keys(all).filter(week => week < monday).sort().pop();
    return key ? { monday: key, state: all[key] } : null;
}

export function saveWeek(monday, state) {
    const all = readAll();
    all[monday] = state;
    const keep = Object.keys(all).sort().slice(-MAX_WEEKS);
    try {
        localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep.map(key => [key, all[key]]))));
        return true;
    } catch (error) {
        console.warn("Verlauf nicht gespeichert:", error);
        return false;
    }
}

export const hasHistory = () => Object.keys(readAll()).length > 0;

export function clearHistory() {
    try {
        localStorage.removeItem(KEY);
    } catch (error) {
        console.warn(error);
    }
}
