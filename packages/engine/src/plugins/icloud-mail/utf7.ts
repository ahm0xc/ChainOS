function encodeRun(run: string) {
  const bytes = new Uint8Array(run.length * 2);
  for (let index = 0; index < run.length; index++) {
    const unit = run.charCodeAt(index);
    bytes[index * 2] = unit >> 8;
    bytes[index * 2 + 1] = unit & 0xff;
  }
  return `&${Buffer.from(bytes).toString("base64").replace(/=+$/, "").replace(/\//g, ",")}-`;
}

export function encodeMailboxName(name: string) {
  let out = "";
  let run = "";
  for (let index = 0; index < name.length; index++) {
    const char = name[index] as string;
    const code = char.charCodeAt(0);
    if (code >= 0x20 && code <= 0x7e) {
      if (run) out += encodeRun(run);
      run = "";
      out += char === "&" ? "&-" : char;
    } else {
      run += char;
    }
  }
  return run ? out + encodeRun(run) : out;
}

function decodeRun(encoded: string) {
  if (!/^[A-Za-z0-9+,]+$/.test(encoded)) return null;
  const bytes = Buffer.from(encoded.replace(/,/g, "/"), "base64");
  if (bytes.length % 2 !== 0) return null;
  let out = "";
  for (let index = 0; index < bytes.length; index += 2) {
    out += String.fromCharCode(((bytes[index] as number) << 8) | (bytes[index + 1] as number));
  }
  return out;
}

export function decodeMailboxName(name: string) {
  let out = "";
  let from = 0;
  for (;;) {
    const start = name.indexOf("&", from);
    const end = start < 0 ? -1 : name.indexOf("-", start + 1);
    if (end < 0) return out + name.slice(from);
    const encoded = name.slice(start + 1, end);
    out +=
      name.slice(from, start) +
      (encoded === "" ? "&" : (decodeRun(encoded) ?? name.slice(start, end + 1)));
    from = end + 1;
  }
}
