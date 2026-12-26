import { create, recover, readTrack, album, sign } from './identity-4f0ef6d04f8805953300.js';

const el = id => document.getElementById(id);
const show = (id, visible) => { el(id).hidden = !visible; };
const message = text => {
  el('status').textContent = text;
  el('status').scrollIntoView({ block: 'nearest' });
};
let identity, pending, reviewed, promptInstall;
let tracks = [];
let session = 0;
function download(name, data) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function display() {
  const active = Boolean(identity);
  show('setup', !active);
  show('unlock', false);
  show('active', active);
  show('album', active);
  if (active) el('info').textContent = 'Uitgever ' + identity.record.publisher + ' · Sleutel ' + identity.record.keyId;
  pending = reviewed = null;
  show('review', false);
  for (const id of ['code', 'pass', 'backup']) el(id).value = '';
}
function reset() { reviewed = null; show('review', false); }
function action(id, fn) {
  el(id).onclick = async () => {
    document.querySelectorAll('button').forEach(button => { button.disabled = true; });
    try { await fn(); }
    catch {
      message('Dit lukte niet. Controleer je bestanden en gebruik een actuele desktopbrowser.');
    } finally {
      document.querySelectorAll('button').forEach(button => { button.disabled = false; });
    }
  };
}
async function unlock(generate) {
  const turn = session;
  const made = generate ? await create(identity) : null;
  if (turn !== session) return;
  pending = made;
  show('setup', false);
  show('active', false);
  show('album', false);
  show('unlock', true);
  show('save', generate);
  el('unlockTitle').textContent = generate ? 'Reservekopie controleren' : 'Identiteit herstellen';
  el('code').value = pending?.code ?? '';
  message(generate ? 'Bewaar beide onderdelen voordat je verdergaat.' : 'Gebruik je bestaande herstelbestand en code.');
}
function clear() {
  // An operation that is still running must not reopen the session.
  session += 1;
  identity = undefined;
  tracks = [];
  el('tracks').replaceChildren();
  display();
  document.querySelectorAll('input, textarea').forEach(input => { input.value = ''; });
  for (const id of ['info', 'statement', 'summary']) el(id).textContent = '';
  message('Vergrendeld. Herstel je identiteit om verder te werken.');
}
function start() {
  if (location.origin !== 'https://catlin.perfectcoverradio.com' || !isSecureContext ||
      window.top !== window || !crypto.subtle || !crypto.randomUUID || !File.prototype.arrayBuffer) return;
  display();
  message('Je sleutel blijft alleen tijdens deze sessie geopend.');
  window.addEventListener('pagehide', clear);
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    promptInstall = event;
    show('install', true);
  });
  action('install', async () => {
    await promptInstall.prompt();
    show('install', false);
  });
  action('create', () => unlock(true));
  action('rotate', () => unlock(true));
  action('restore', () => unlock(false));
  action('cancel', () => { display(); message('Geannuleerd. Je eerdere bestanden blijven geldig.'); });
  action('download', () => {
    const name = 'catlin-proef-herstel-' + pending.keyId.slice(0, 12) + '.json';
    download(name, pending.file);
    message('Download gestart: ' + name + '. Meestal vind je het bestand in de map Downloads.');
  });
  action('copy', async () => {
    await navigator.clipboard.writeText(el('code').value);
    message('Herstelcode gekopieerd. Bewaar de code in je wachtwoordmanager, niet bij het herstelbestand.');
  });
  action('verify', async () => {
    const file = el('backup').files[0];
    const turn = session;
    try {
      if (!file || file.size > 16384) throw Error();
      const next = await recover(JSON.parse(await file.text()), el('pass').value, pending);
      if (turn !== session) return;
      identity = next;
      display();
      message('Herstel gelukt. Controleer de sleutel-ID bij registratie.');
    } catch {
      el('pass').value = '';
      message('Herstel mislukt. Controleer de code en het bijbehorende bestand. Er is niets vervangen.');
    }
  });
  action('lock', clear);
  action('register', () => download('catlin-proef-publiek-' + identity.record.keyId.slice(0, 12) + '.json', identity.record));
  el('album').addEventListener('input', reset);
  el('audio').onchange = async () => {
    const turn = session;
    const files = [...el('audio').files].sort((a, b) => a.name.localeCompare(b.name, 'nl', { numeric: true }));
    tracks = [];
    el('tracks').replaceChildren();
    el('preview').disabled = el('audio').disabled = true;
    let reading;
    try {
      const read = [];
      for (reading of files) {
        message('Track ' + (read.length + 1) + ' van ' + files.length + ' wordt gelezen…');
        read.push(await readTrack(reading));
        if (turn !== session) return;
      }
      tracks = read;
      for (const [index, track] of tracks.entries()) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.maxLength = 160;
        input.value = track.title;
        input.oninput = () => { track.title = input.value; };
        label.append('Titel track ' + (index + 1), input);
        el('tracks').append(label);
      }
      if (tracks.length) message(tracks.length + ' tracks gelezen. Controleer de titels.');
    } catch {
      if (turn === session) {
        el('audio').value = '';
        message('“' + reading.name + '” kan niet worden gelezen. Kies WAV-bestanden van 16-bit, 44,1 kHz, stereo.');
      }
    } finally { el('preview').disabled = el('audio').disabled = false; }
  };
  action('preview', () => {
    try {
      reviewed = album({ title: el('title').value, maker: el('maker').value, terms: el('terms').value,
        tracks: tracks.map(track => ({ ...track })) });
    } catch {
      reset();
      return message('Nog niet compleet. Kies de tracks, elk één keer, en vul alle velden in.');
    }
    const list = document.createElement('ol');
    for (const track of reviewed.tracks) list.append(Object.assign(document.createElement('li'), { textContent: track.title }));
    const line = text => Object.assign(document.createElement('p'), { textContent: text });
    el('summary').replaceChildren(line(reviewed.title + ' · ' + reviewed.maker), list, line(reviewed.terms));
    el('statement').textContent = JSON.stringify(reviewed, null, 2);
    show('review', true);
    el('review').scrollIntoView();
  });
  action('sign', async () => {
    if (!identity || !reviewed) return;
    const turn = session;
    const { length } = reviewed.tracks;
    const result = await sign(identity, reviewed);
    if (turn !== session) return;
    download('album.catlin-proef.json', result);
    message('Proefhandtekening gemaakt voor ' + length + (length === 1 ? ' track' : ' tracks') +
      '. Het bestand album.catlin-proef.json is gedownload. Er is niets geüpload.');
  });
}
start();
