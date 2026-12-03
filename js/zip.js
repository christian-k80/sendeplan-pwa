// Minimaler ZIP-Writer (unkomprimiert), damit die App ohne externe
// Bibliotheken und damit vollständig offline funktioniert.

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

// Baut einen Header aus [Wert, Byte-Breite]-Paaren (Little Endian).
function record(fields) {
    const out = new Uint8Array(fields.reduce((sum, [, size]) => sum + size, 0));
    let offset = 0;
    for (const [value, size] of fields) {
        for (let i = 0; i < size; i++) out[offset++] = (value >>> (8 * i)) & 0xff;
    }
    return out;
}

export function createZip(files, now = new Date()) {
    const encoder = new TextEncoder();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

    const parts = [];
    const directory = [];
    let offset = 0;

    for (const file of files) {
        const name = encoder.encode(file.name);
        const data = encoder.encode(file.content);
        const common = [
            [20, 2], [0, 2], [0, 2], [dosTime, 2], [dosDate, 2],
            [crc32(data), 4], [data.length, 4], [data.length, 4],
            [name.length, 2], [0, 2]
        ];

        const local = record([[0x04034b50, 4], ...common]);
        parts.push(local, name, data);

        directory.push(
            record([[0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]),
            name
        );

        offset += local.length + name.length + data.length;
    }

    const directorySize = directory.reduce((sum, part) => sum + part.length, 0);
    const end = record([
        [0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2],
        [directorySize, 4], [offset, 4], [0, 2]
    ]);

    return new Blob([...parts, ...directory, end], { type: "application/zip" });
}
