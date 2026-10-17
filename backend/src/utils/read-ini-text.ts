import { readFileSync } from "node:fs";

const utf8Strict = new TextDecoder("utf-8", { fatal: true });

// Os .ini do cliente misturam encodings: linhas antigas em latin1 e linhas
// novas gravadas em UTF-8. Cada linha e decodificada separadamente: UTF-8
// estrito primeiro e, se a linha nao for UTF-8 valido, latin1.
export function decodeIniLine(bytes: Uint8Array) {
  try {
    return utf8Strict.decode(bytes);
  } catch {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
  }
}

export function decodeIniText(buffer: Buffer) {
  const lines: string[] = [];
  let start = 0;

  for (let i = 0; i <= buffer.length; i++) {
    if (i === buffer.length || buffer[i] === 0x0a) {
      lines.push(decodeIniLine(buffer.subarray(start, i)));
      start = i + 1;
    }
  }

  return lines.join("\n");
}

export function readIniText(filePath: string) {
  return decodeIniText(readFileSync(filePath));
}
