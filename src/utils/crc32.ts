/** ZIP and PNG corruption check only; CRC does not authenticate untrusted data. */
const table = Uint32Array.from({ length: 256 }, (_, i) => { let n = i; for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0); return n >>> 0; });
export function crc32(bytes: Uint8Array): number { let crc = 0xffffffff; for (const byte of bytes) crc = (crc >>> 8) ^ table[(crc ^ byte) & 0xff]; return (crc ^ 0xffffffff) >>> 0; }
