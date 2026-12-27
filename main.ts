import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

process.umask(0o022);

const inputName = readdirSync('/input')[0];
const id = inputName.slice(0, -'.in'.length);
const data = readFileSync(join('/input', inputName));
const bytes = new Uint8Array(data.buffer, data.byteOffset, data.length);
const size = bytes.length;

// A file whose only LF is the last byte is one line, so it is already its own
// answer. indexOf stops at the first LF, so this check is cheap on every input.
if (data.indexOf(10) === size - 1) {
  writeFileSync(join('/output', id + '.out'), data);
  process.exit(0);
}

function grow(array) {
  const next = new Int32Array(array.length * 2);
  next.set(array);
  return next;
}

// One pass over the raw bytes records where each line starts and a 32-bit
// FNV-1a hash of its bytes. Nothing is decoded, so lines stay byte-exact.
let starts = new Int32Array(1024);
let hashes = new Int32Array(1024);
let lineCount = 0;
let lineStart = 0;
let hash = 0x811c9dc5 | 0;

for (let i = 0; i < size; i++) {
  const byte = bytes[i];
  hash = Math.imul(hash ^ byte, 16777619);
  if (byte === 10) {
    if (lineCount === starts.length) {
      starts = grow(starts);
      hashes = grow(hashes);
    }
    starts[lineCount] = lineStart;
    hashes[lineCount] = hash;
    lineCount++;
    lineStart = i + 1;
    hash = 0x811c9dc5 | 0;
  }
}

// Walk the lines backwards. An open-addressed table of line numbers (plus one,
// so zero means empty) answers "has this exact line been seen?"; a hash match is
// confirmed with a byte comparison, so a collision can never merge two lines.
let capacity = 16;
while (capacity < lineCount * 2) capacity *= 2;
const slots = new Int32Array(capacity);
const mask = capacity - 1;
const kept = new Int32Array(lineCount);
let keptCount = 0;
let outputSize = 0;

for (let line = lineCount - 1; line >= 0; line--) {
  const start = starts[line];
  const end = line + 1 < lineCount ? starts[line + 1] - 1 : size - 1;
  const length = end - start;
  let slot = hashes[line] & mask;
  for (;;) {
    const entry = slots[slot];
    if (entry === 0) {
      slots[slot] = line + 1;
      kept[keptCount++] = line;
      outputSize += length + 1;
      break;
    }
    const other = entry - 1;
    const otherStart = starts[other];
    const otherEnd = other + 1 < lineCount ? starts[other + 1] - 1 : size - 1;
    if (otherEnd - otherStart === length) {
      let same = true;
      for (let k = 0; k < length; k++) {
        if (bytes[otherStart + k] !== bytes[start + k]) {
          same = false;
          break;
        }
      }
      if (same) break;
    }
    slot = (slot + 1) & mask;
  }
}

// Kept lines were found last-to-first, so write them out backwards to restore
// the order of their last occurrences.
const output = Buffer.allocUnsafe(outputSize);
let offset = 0;
for (let i = keptCount - 1; i >= 0; i--) {
  const line = kept[i];
  const start = starts[line];
  const end = line + 1 < lineCount ? starts[line + 1] - 1 : size - 1;
  if (end - start < 32) {
    for (let k = start; k < end; k++) output[offset++] = bytes[k];
  } else {
    data.copy(output, offset, start, end);
    offset += end - start;
  }
  output[offset++] = 10;
}

writeFileSync(join('/output', id + '.out'), output);
