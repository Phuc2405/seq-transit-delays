// The small part of Protocol Buffers this project needs: field number -> list of raw values.
export function read(buf) {
  const out = {};
  let i = 0;
  const varint = () => {
    let r = 0n, s = 0n, c;
    do {
      if (i >= buf.length || s > 63n) throw new Error('broken feed');
      c = buf[i++]; r |= BigInt(c & 127) << s; s += 7n;
    } while (c > 127);
    return r;
  };
  while (i < buf.length) {
    const key = Number(varint()), field = key >> 3, wire = key & 7;
    let v;
    if (wire === 0) v = Number(BigInt.asIntN(64, varint()));
    else if (wire === 2) { const n = Number(varint()); if (i + n > buf.length) throw new Error('broken feed'); v = buf.subarray(i, i + n); i += n; }
    else if (wire === 5) { v = buf.readFloatLE(i); i += 4; }
    else if (wire === 1) { v = buf.readDoubleLE(i); i += 8; }
    else throw new Error('broken feed');
    (out[field] ||= []).push(v);
  }
  return out;
}
export const sub = (m, f) => (m[f] ? read(m[f][0]) : {});
export const text = (m, f) => (m[f] ? m[f][0].toString('utf8') : '');
export const num = (m, f) => m[f]?.[0];
