// Länge einer MP3-Datei (MPEG-1 Layer III) aus wenigen Bytes bestimmen,
// ohne sie zu dekodieren. Bei konstanter Bitrate ist das genau.

const BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const SAMPLE_RATES = [44100, 48000, 32000];
const SAMPLES_PER_FRAME = 1152;
const SCAN_BYTES = 64 * 1024;

const read = async (file, start, length) =>
    new Uint8Array(await file.slice(Math.max(0, start), Math.max(0, start) + length).arrayBuffer());

const ascii = (bytes, offset, length) =>
    String.fromCharCode(...bytes.subarray(offset, offset + length));

const uint32 = (bytes, offset, littleEndian = false) =>
    new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0, littleEndian);

function frameAt(bytes, i) {
    if (i + 4 > bytes.length || bytes[i] !== 0xff) return null;
    // 0xFA/0xFB = MPEG-1, Layer III (mit/ohne Prüfsumme)
    if ((bytes[i + 1] & 0xfe) !== 0xfa) return null;

    const bitrate = BITRATES[bytes[i + 2] >> 4] * 1000;
    const sampleRate = SAMPLE_RATES[(bytes[i + 2] >> 2) & 3];
    if (!bitrate || !sampleRate) return null;

    return {
        bitrate,
        sampleRate,
        length: Math.floor(144 * bitrate / sampleRate) + ((bytes[i + 2] >> 1) & 1),
        mono: (bytes[i + 3] >> 6) === 3,
        crc: (bytes[i + 1] & 1) === 0
    };
}

// Überspringt ID3v2-Tags am Anfang (auch große mit Cover-Bild).
async function audioStart(file) {
    let offset = 0;
    for (;;) {
        const head = await read(file, offset, 10);
        if (head.length < 10 || ascii(head, 0, 3) !== "ID3") return offset;
        const size = (head[6] << 21) | (head[7] << 14) | (head[8] << 7) | head[9];
        offset += 10 + size + (head[5] & 0x10 ? 10 : 0);
    }
}

// Zieht ID3v1- und APE-Tags am Dateiende ab.
async function audioEnd(file) {
    let end = file.size;
    if (ascii(await read(file, end - 128, 3), 0, 3) === "TAG") end -= 128;

    const footer = await read(file, end - 32, 32);
    if (footer.length === 32 && ascii(footer, 0, 8) === "APETAGEX") {
        const hasHeader = uint32(footer, 20, true) >>> 31;
        end -= uint32(footer, 12, true) + (hasHeader ? 32 : 0);
    }
    return end;
}

// Liefert die Länge in Millisekunden oder null, wenn kein MP3-Ton gefunden wird.
export async function mp3DurationMs(file) {
    const start = await audioStart(file);
    const bytes = await read(file, start, SCAN_BYTES);

    for (let i = 0; i < bytes.length - 4; i++) {
        const frame = frameAt(bytes, i);
        if (!frame) continue;
        // Zweiter Frame direkt dahinter schützt vor Zufallstreffern.
        if (!frameAt(bytes, i + frame.length)) continue;

        let audioBytes = await audioEnd(file) - (start + i);

        // Info-/Xing-Frame: enthält die Frame-Anzahl, aber keinen Ton.
        const info = i + 4 + (frame.crc ? 2 : 0) + (frame.mono ? 17 : 32);
        if (info + 12 <= bytes.length && ["Info", "Xing"].includes(ascii(bytes, info, 4))) {
            if (uint32(bytes, info + 4) & 1) {
                const frames = uint32(bytes, info + 8);
                if (frames) return Math.round(frames * SAMPLES_PER_FRAME / frame.sampleRate * 1000);
            }
            audioBytes -= frame.length;
        }

        return audioBytes > 0 ? Math.round(audioBytes * 8000 / frame.bitrate) : null;
    }
    return null;
}
