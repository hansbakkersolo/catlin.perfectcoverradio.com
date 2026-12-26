const web = crypto.subtle;
const utf8 = new TextEncoder();
const encode = data => btoa(String.fromCharCode(...new Uint8Array(data)));
const decode = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const curve = { name: 'ECDSA', namedCurve: 'P-256' };
const algorithm = { name: 'ECDSA', hash: 'SHA-256' };
const suite = 'ecdsa-p256-sha256-v1';
// Trial keys and signatures carry their own formats, so they can never pass for real ones.
const backup = 'catlin-trial-backup/1';
export const keyFormat = 'catlin-trial-key/1';
export const albumFormat = 'catlin-trial-album/1';
const random = size => crypto.getRandomValues(new Uint8Array(size));

export async function digest(bytes) {
  const hash = await web.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function secret(code, usage) {
  const bytes = decode(code.trim());
  if (bytes.length !== 32 || encode(bytes) !== code.trim()) throw Error();
  return web.importKey('raw', bytes, 'AES-GCM', false, [usage]);
}

function cipher(iv) {
  return { name: 'AES-GCM', iv, additionalData: utf8.encode(backup) };
}

export async function create(previous) {
  const keys = await web.generateKey(curve, true, ['sign', 'verify']);
  const publisher = previous?.record.publisher ?? crypto.randomUUID();
  const spki = await web.exportKey('spki', keys.publicKey);
  const keyId = await digest(spki);
  const code = encode(random(32));
  const iv = random(12);
  const clear = JSON.stringify({ publisher, spki: encode(spki),
    pkcs8: encode(await web.exportKey('pkcs8', keys.privateKey)) });
  const box = await web.encrypt(cipher(iv), await secret(code, 'encrypt'), utf8.encode(clear));
  return { code, publisher, keyId, file: { format: backup, iv: encode(iv), data: encode(box) } };
}

export async function recover(file, code, pending) {
  if (file.format !== backup || decode(file.iv).length !== 12) throw Error();
  const bytes = await web.decrypt(cipher(decode(file.iv)), await secret(code, 'decrypt'), decode(file.data));
  const { publisher, spki, pkcs8 } = JSON.parse(new TextDecoder().decode(bytes));
  const keyId = await digest(decode(spki));
  if (!/^[0-9a-f-]{36}$/.test(publisher) ||
      (pending && (pending.publisher !== publisher || pending.keyId !== keyId))) throw Error();
  const key = await web.importKey('pkcs8', decode(pkcs8), curve, false, ['sign']);
  const pub = await web.importKey('spki', decode(spki), curve, false, ['verify']);
  const challenge = random(32);
  if (!await web.verify(algorithm, pub, await web.sign(algorithm, key, challenge), challenge)) throw Error();
  return { key, record: { format: keyFormat, suite, publisher, keyId, spki } };
}

export async function sign(identity, statement) {
  const { publisher, keyId } = identity.record;
  const payload = JSON.stringify({ suite, publisher, keyId, ...statement });
  const signature = await web.sign(algorithm, identity.key, utf8.encode(payload));
  return { payload, signature: encode(signature) };
}

// Hash the samples as well as the file. A lossless copy, such as FLAC, decodes to the same samples.
export async function readTrack(file) {
  if (!file.size || file.size > 256 * 1024 * 1024) throw Error();
  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  const tag = at => String.fromCharCode(...new Uint8Array(buffer, at, 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw Error();
  let format, samples;
  for (let at = 12; at + 8 <= buffer.byteLength && !samples;) {
    const size = view.getUint32(at + 4, true);
    if (at + 8 + size > buffer.byteLength) throw Error();
    if (tag(at) === 'fmt ') {
      format = [view.getUint16(at + 8, true), view.getUint16(at + 10, true),
        view.getUint32(at + 12, true), view.getUint16(at + 22, true)];
    }
    if (tag(at) === 'data') samples = new Uint8Array(buffer, at + 8, size);
    at += 8 + size + size % 2;
  }
  if (!samples?.length || format?.join() !== '1,2,44100,16') throw Error();
  return { file: file.name, title: file.name.replace(/\.wav$/i, ''), sha256: await digest(buffer),
    samplesSha256: await digest(samples) };
}

export function album({ title, maker, terms, tracks }) {
  if (![title, maker, terms, ...tracks.map(track => track.title)].every(value => value.trim()) ||
      !tracks.length || new Set(tracks.map(track => track.sha256)).size !== tracks.length) throw Error();
  return { format: albumFormat, title, maker, terms, tracks };
}
