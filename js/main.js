// El Gran Millón · interfaz y flujo de la aplicación.
import {
  CATEGORIES, CAT_BY_ID, ROLES, BASE_ROLES, THEMES, AVATAR, HAT_UNLOCKS, SHOP, SHOP_KINDS, REACTIONS, QUICK_PHRASES, MAX_PLAYERS,
  TIME_OPTIONS, DIFFICULTIES, SAFE_MODES, LADDERS, safeLevels, fmtMoney, randomTeamName,
} from './config.js';
import { profile, saveProfile, isThemeUnlocked, isRoleUnlocked, isHatUnlocked, recordGame, getSeen, addSeen, myId, deviceId, isAccUnlocked, isOwned, buyItem } from './storage.js';
import { Bank, parseCustom, CUSTOM_MAX } from './questions.js';
import { Room, newCode, cleanCode, findPublicRooms, LobbyAd, submitFame, fetchFame, fameRank, reportQuestion, submitScore, fetchLeaderboard, nametagStatus } from './net.js';
import { Engine, defaultSettings, newRoomState } from './engine.js';
import { Stage } from './scene.js';
import { AvatarStudio } from './avatar.js';
import { audio } from './audio.js';
import { Voice } from './voice.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LETTERS = ['A', 'B', 'C', 'D'];
const FUN_NAMES = ['Búho Sabio', 'Llama Lista', 'Tucán Veloz', 'Gato Genio', 'Zorro Astuto', 'Panda Pro', 'Coyote Cool', 'Jaguar Joven', 'Delfín Feliz', 'Colibrí Rápido', 'Pulpo Listo', 'Erizo Épico', 'Quetzal Crack', 'Capibara Zen'];
const colorOf = av => AVATAR.colors[(av && av.color) % AVATAR.colors.length] || '#ffffff';

// El nombre es obligatorio y nunca se pone solo: borra los que versiones anteriores asignaban al azar.
if (!profile.nameOk && FUN_NAMES.includes(profile.name)) { profile.name = ''; saveProfile(); }
const me = { id: myId(), name: profile.name, av: { ...profile.avatar } };
const bank = new Bank();
const lobbyAd = new LobbyAd();
let stage = null;
let studio = null;
let voice = null;
const URLP = new URLSearchParams(location.search);
const FAKE_MIC = URLP.has('debug') && URLP.has('fakemic');

const S = {
  screen: 'home', room: null, engine: null, state: null, custom: { text: '', list: [] },
  lastEv: 0, recorded: null, overShown: null, seenSentTo: null, hostMissingSince: 0,
  deadline: 0, total: 0, finalAt: 0, lastTick: -1, lastFinal: -1, previewAnim: 'idle', previewUntil: 0,
  lastChat: 0, lastReact: 0, lastSay: 0, chatOpen: false, unlocks: [],
  waitKey: '', waitSince: 0, waitShown: false, waitIds: [],
};

// ====================================================================
// utilidades de interfaz
// ====================================================================
function toast(text, ms = 3200) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, ms);
}
function setLoader(text, soft = false) {
  const l = $('#loader');
  $('#loader-text').textContent = text;
  l.classList.toggle('soft', soft);
  l.classList.remove('hidden', 'fade');
}
function hideLoader() {
  const l = $('#loader');
  l.classList.add('fade');
  setTimeout(() => { if (l.classList.contains('fade')) l.classList.add('hidden'); }, 420);
}
let centerTimer = null;
function centerMsg(big, small = '', cls = '', ms = 1700) {
  const el = $('#center-msg');
  el.className = 'center-msg ' + cls;
  el.innerHTML = `${esc(big)}${small ? `<small>${esc(small)}</small>` : ''}`;
  void el.offsetWidth;
  clearTimeout(centerTimer);
  centerTimer = setTimeout(() => el.classList.add('hidden'), ms);
}
const thumbCache = new Map();
function thumb(av, size = 96, full = false) {
  const key = `${av?.color}.${av?.eyes}.${av?.mouth}.${av?.hat}.${av?.acc | 0}.${av?.pet | 0}.${size}${full ? 'f' : ''}`;
  if (thumbCache.has(key)) return thumbCache.get(key);
  let url = '';
  try { url = studio ? studio.thumb(av, size, full) : ''; } catch (e) { console.warn(e); }
  if (!url) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d'); g.fillStyle = colorOf(av); g.beginPath(); g.arc(size / 2, size / 2, size / 2.2, 0, Math.PI * 2); g.fill();
    url = c.toDataURL();
  }
  thumbCache.set(key, url);
  return url;
}
const imgThumb = (av, title = '', size = 96, cls = '') => `<img src="${thumb(av, size)}" alt="" title="${esc(title)}" class="${cls}" style="border-color:${colorOf(av)}">`;

function show(screen) {
  S.screen = screen;
  document.body.dataset.screen = screen;
  for (const id of ['home', 'lobby', 'game']) $('#' + id).classList.toggle('hidden', id !== screen);
  updateShopBadges();
}

function ensureName() {
  const input = $('#name-input');
  const n = (input.value || '').trim().slice(0, 16);
  if (n.length < 2) {
    if (S.screen !== 'home') goHome();
    input.classList.remove('need'); void input.offsetWidth; input.classList.add('need');
    $('#name-error').classList.remove('hidden');
    input.focus();
    audio.sfx('wrong');
    return false;
  }
  profile.name = n; profile.nameOk = true;
  saveProfile();
  me.name = n;
  me.av = { ...profile.avatar };
  return true;
}

function inviteUrl(code) { return `${location.origin}${location.pathname}?sala=${code}`; }

// ====================================================================
// inicio
// ====================================================================
const AM_ROWS = [
  { key: 'color', label: 'Color', icon: '🎨', names: AVATAR.colorNames },
  { key: 'eyes', label: 'Ojos', icon: '👀', names: AVATAR.eyeNames },
  { key: 'mouth', label: 'Boca', icon: '👄', names: AVATAR.mouthNames },
  { key: 'hat', label: 'Sombrero', icon: '🎩', names: AVATAR.hatNames },
  { key: 'acc', label: 'Accesorio', icon: '🎀', names: AVATAR.accNames },
  { key: 'pet', label: 'Mascota', icon: '🐾', names: AVATAR.petNames },
];
const isOptUnlocked = (key, v) => isOwned(key, v);
const npcs = Array.from({ length: 3 }, (_, i) => ({
  id: 'npc' + i, name: FUN_NAMES[(i * 5 + 3) % FUN_NAMES.length],
  av: { color: (i * 4 + 2) % 12, eyes: (i * 2 + 1) % 6, mouth: i % 6, hat: (i + 1) % 4 },
}));

// ---- Instalar como app (PWA) ----
let installPrompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; $('#btn-install')?.classList.remove('hidden'); });
addEventListener('appinstalled', () => { installPrompt = null; $('#btn-install')?.classList.add('hidden'); toast('📲 ¡Listo! El Gran Millón ya está en tu pantalla de inicio.', 4500); });
function initInstall() {
  const b = $('#btn-install');
  if (!b) return;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (!standalone && ios) b.classList.remove('hidden');
  b.addEventListener('click', async () => {
    if (installPrompt) { installPrompt.prompt(); await installPrompt.userChoice.catch(() => null); installPrompt = null; b.classList.add('hidden'); }
    else if (ios) openModal('<h2>📲 Instalar en iPhone</h2><p>En Safari, toca el botón <b>Compartir</b> (el cuadro con la flecha) y luego <b>«Agregar a inicio»</b>.</p>');
  });
}

// Avisa si el nombre ya lo reservó otra persona en el ranking (ligado a IP + dispositivo).
let nametagTimer = 0;
function checkNametagSoon() {
  clearTimeout(nametagTimer);
  nametagTimer = setTimeout(async () => {
    const n = (profile.name || '').trim();
    let hint = $('#name-tag');
    if (!hint) {
      hint = document.createElement('p');
      hint.id = 'name-tag'; hint.className = 'muted small hidden'; hint.setAttribute('aria-live', 'polite');
      $('#name-error').after(hint);
    }
    if (n.length < 2) { hint.classList.add('hidden'); return; }
    const st = await nametagStatus(n, deviceId());
    if ((profile.name || '').trim() !== n) return;
    hint.textContent = st === 'taken' ? `🏷️ «${n}» ya es de otro jugador en el ranking. Puedes jugar, pero tus ganancias no contarán hasta que uses otro nombre.` : '';
    hint.classList.toggle('hidden', st !== 'taken');
  }, 700);
}

function initHome() {
  initInstall();
  updateShopBadges();
  const input = $('#name-input');
  input.value = profile.name || '';
  input.addEventListener('input', () => {
    profile.name = input.value.trim().slice(0, 16);
    if (profile.name.length >= 2) { profile.nameOk = true; input.classList.remove('need'); $('#name-error').classList.add('hidden'); }
    saveProfile(); setHomePlayers();
    checkNametagSoon();
  });
  checkNametagSoon();
  const side = d => AM_ROWS.map(r => {
    const lbl = `${r.label} ${d < 0 ? 'anterior' : 'siguiente'}`;
    return `<button type="button" data-key="${r.key}" data-d="${d}" title="${lbl}" aria-label="${lbl}">${d < 0 ? '<b>◀</b>' : ''}<i>${r.icon}</i>${d > 0 ? '<b>▶</b>' : ''}</button>`;
  }).join('');
  $('#am-left').innerHTML = side(-1);
  $('#am-right').innerHTML = side(1);
  $('.avatar-maker').addEventListener('click', e => {
    const b = e.target.closest('button[data-key]');
    if (!b) return;
    const key = b.dataset.key;
    const row = AM_ROWS.find(r => r.key === key);
    const n = row.names.length;
    let v = profile.avatar[key] | 0;
    for (let k = 0; k < n; k++) {
      v = (v + Number(b.dataset.d) + n) % n;
      if (isOptUnlocked(key, v)) break;
    }
    profile.avatar[key] = v;
    saveProfile();
    audio.sfx('click');
    syncAvatarLabels(key);
    setHomePlayers();
    S.previewAnim = 'happy'; S.previewUntil = performance.now() + 900;
  });
  $('#avatar-random').addEventListener('click', () => {
    const r = n => Math.floor(Math.random() * n);
    const hats = AVATAR.hats.map((_, i) => i).filter(i => isHatUnlocked(i));
    const accs = AVATAR.accs.map((_, i) => i).filter(i => isAccUnlocked(i));
    const pets = AVATAR.pets.map((_, i) => i).filter(i => isOwned('pet', i));
    profile.avatar = { color: r(12), eyes: r(6), mouth: r(6), hat: hats[r(hats.length)], acc: accs[r(accs.length)], pet: pets[r(pets.length)] };
    saveProfile(); syncAvatarLabels(); setHomePlayers();
    audio.sfx('react');
    S.previewAnim = 'dance'; S.previewUntil = performance.now() + 1400;
  });
  $('#avatar-preview').addEventListener('click', () => { S.previewAnim = 'happy'; S.previewUntil = performance.now() + 1300; audio.sfx('react'); });
  syncAvatarLabels();

  $('#btn-play').addEventListener('click', () => {
    const code = $('#btn-play').dataset.code;
    if (code) enterRoom(code, 'join', { spec: $('#btn-play').dataset.spec === '1' }); else quickPlay();
  });
  $('#btn-create').addEventListener('click', () => enterRoom(newCode(), 'create', { pub: false }));
  $('#join-form').addEventListener('submit', e => {
    e.preventDefault();
    const code = cleanCode($('#code-input').value);
    if (code.length !== 5) { toast('El código de sala tiene 5 caracteres.'); return; }
    enterRoom(code, 'join');
  });
  $('#code-input').addEventListener('input', e => { e.target.value = cleanCode(e.target.value); });

  const canvas = $('#avatar-preview');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const fit = () => { const w = canvas.clientWidth || 170; canvas.width = Math.round(w * dpr); canvas.height = Math.round(w * dpr); };
  fit();
  window.addEventListener('resize', fit);
  const loop = (t) => {
    if (S.screen === 'home' && studio) {
      if (S.previewUntil && t > S.previewUntil) { S.previewAnim = 'idle'; S.previewUntil = 0; }
      try { studio.preview(profile.avatar, canvas, t / 1000, S.previewAnim); } catch (e) { /* ignore */ }
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

function syncAvatarLabels(key) {
  const row = AM_ROWS.find(r => r.key === key);
  $('#am-caption').textContent = row ? `${row.icon} ${row.label}: ${row.names[(profile.avatar[key] | 0) % row.names.length]}` : 'Usa las flechas para personalizar';
}

function setHomePlayers() {
  if (!stage || S.screen !== 'home') return;
  const list = [npcs[0], { id: 'me', name: profile.name || 'Tú', av: profile.avatar }, npcs[1], npcs[2]];
  stage.setPlayers(list);
  stage.setAnim('npc0', 'dance'); stage.setAnim('npc1', 'wave'); stage.setAnim('npc2', 'idle'); stage.setAnim('me', 'happy');
}

function goHome() {
  show('home');
  document.body.dataset.theme = isThemeUnlocked(profile.theme) ? profile.theme : 'gala';
  if (stage) {
    stage.setTheme(document.body.dataset.theme);
    stage.setMode('home');
    stage.hideConfetti();
    stage.setScreen({ top: '¡Bienvenidos a', big: 'EL GRAN MILLÓN', bottom: 'Preguntas en equipo' });
    setHomePlayers();
  }
  audio.setMusic('home');
  updateFraming();
  const qs = new URLSearchParams(location.search);
  const ver = cleanCode(qs.get('ver'));
  const sala = ver.length === 5 ? ver : cleanCode(qs.get('sala'));
  const banner = $('#invite-banner');
  if (sala.length === 5) {
    const spec = ver.length === 5;
    banner.textContent = spec ? `👀 Te invitaron a ver la sala ${sala} como espectador` : `🎟️ Te invitaron a la sala ${sala}`;
    banner.classList.remove('hidden');
    $('#btn-play').textContent = spec ? '👀 Ver la partida' : 'Entrar a la sala';
    $('#btn-play').dataset.code = sala;
    $('#btn-play').dataset.spec = spec ? '1' : '';
  } else {
    banner.classList.add('hidden');
    $('#btn-play').textContent = '¡Jugar!';
    delete $('#btn-play').dataset.code;
    delete $('#btn-play').dataset.spec;
  }
}

// ====================================================================
// salas
// ====================================================================
async function quickPlay() {
  if (!ensureName()) return;
  audio.unlock();
  setLoader('Buscando una sala abierta…', true);
  let rooms = [];
  try { rooms = await findPublicRooms(); } catch { rooms = []; }
  const open = rooms.filter(r => r.code && (r.n || 0) < MAX_PLAYERS)
    .sort((a, b) => (a.phase === 'lobby' ? 0 : 1) - (b.phase === 'lobby' ? 0 : 1) || (b.n || 0) - (a.n || 0));
  if (open.length) {
    const ok = await enterRoom(open[0].code, 'join', { quick: true });
    if (ok) return;
  }
  await enterRoom(newCode(), 'create', { pub: true });
  toast('Creamos una sala pública: entrará gente en cuanto alguien pulse «¡Jugar!». También puedes invitar con el link.', 5200);
}

async function enterRoom(code, intent, opts = {}) {
  if (!ensureName()) return false;
  if (S.room) await leaveRoom(true);
  audio.unlock();
  setLoader(intent === 'create' ? 'Preparando el estudio…' : 'Entrando a la sala…', true);
  const room = new Room(code, me, {
    onMembers: list => onMembers(room, list),
    onMessage: (ev, p, from) => onMessage(room, ev, p, from),
    spec: !!opts.spec,
  });
  S.spec = !!opts.spec;
  document.body.classList.toggle('spectating', S.spec);
  voice = new Voice({ meId: me.id, send: (ev, payload) => { if (S.room === room) room.send(ev, payload); }, onChange: renderVoice });
  S.voiceSet = new Set();
  Object.assign(S, {
    room, state: null, engine: null, custom: { text: '', list: [] }, lastEv: 0, recorded: null, overShown: null,
    seenSentTo: null, hostMissingSince: 0, unlocks: [], settingsBuilt: null,
  });
  clearChat();
  try {
    await room.connect();
  } catch (e) {
    console.warn(e);
    hideLoader();
    await leaveRoom(true);
    toast('No pudimos conectar con el servidor. Revisa tu internet e inténtalo de nuevo.', 4500);
    return false;
  }
  if (S.room !== room) return false;
  if (intent === 'create') {
    const theme = isThemeUnlocked(profile.theme) ? profile.theme : 'gala';
    becomeHost(newRoomState(me.id, { ...defaultSettings(), pub: !!opts.pub, theme, team: randomTeamName() }));
  } else {
    const ok = await waitForState(room, 5500);
    if (!ok) {
      hideLoader();
      await leaveRoom(true);
      if (!opts.quick) toast(`No encontramos la sala ${code}. Revisa el código o crea una nueva.`, 4500);
      return false;
    }
  }
  hideLoader();
  try { history.replaceState(null, '', S.spec ? `?ver=${code}` : `?sala=${code}`); } catch { /* ignore */ }
  addSys(S.spec ? `👀 Estás viendo la sala ${code} como espectador: puedes escuchar el chat de voz, pero no jugar ni hablar.` : `Entraste a la sala ${code}. ¡Invita a tus amigos con el link!`);
  return true;
}

function waitForState(room, ms) {
  return new Promise(res => {
    const t0 = Date.now();
    let lastHello = 0;
    const iv = setInterval(() => {
      if (S.room !== room) { clearInterval(iv); res(false); return; }
      if (S.state) { clearInterval(iv); res(true); return; }
      const now = Date.now();
      if (now - t0 > ms) { clearInterval(iv); res(false); return; }
      if (now - lastHello > 1500) { lastHello = now; room.send('hello', {}); }
    }, 100);
  });
}

async function leaveRoom(silent = false) {
  const room = S.room;
  S.room = null;
  S.spec = false;
  document.body.classList.remove('spectating');
  if (voice && voice.on) { voice.leave(); duckMusic(false); }
  closeVoicePanel();
  if (S.engine) { S.engine.destroy(); S.engine = null; }
  lobbyAd.stop();
  S.state = null;
  closeModal();
  $('#over').classList.add('hidden');
  if (room) await room.leave();
  try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ }
  if (!silent) goHome();
}

function membersWithMe(list) {
  return list.some(m => m.id === me.id) ? list : [...list, { id: me.id, name: me.name, av: me.av, joinedAt: S.room ? S.room.joinedAt : Date.now(), spec: !!S.spec }];
}

function becomeHost(st) {
  S.engine = new Engine({
    bank, meId: me.id,
    send: (ev, p) => { if (S.room) S.room.send(ev, p); },
    onLocal: st2 => applyState(st2),
    onOver: hostOver,
  });
  S.engine.custom = S.custom;
  S.engine.init(st);
  S.engine.setCustom(S.custom);
  S.engine.syncMembers(membersWithMe(S.room.members));
  S.engine.act(me.id, { t: 'seen', ids: getSeen() });
  if (S.custom.list.length) S.room.send('custom', S.custom);
}

function onMembers(room, list) {
  if (room !== S.room) return;
  if (voice) voice.sync(list);
  const now = new Set(list.filter(m => m.voice).map(m => m.id));
  for (const m of list) if (now.has(m.id) && !S.voiceSet.has(m.id) && m.id !== me.id) addSys(`🎙️ ${m.name} entró al chat de voz.`);
  for (const id of S.voiceSet) if (!now.has(id) && id !== me.id) { const m = list.find(x => x.id === id); if (m) addSys(`${m.name} salió del chat de voz.`); }
  S.voiceSet = now;
  renderVoice();
  if (S.engine) S.engine.syncMembers(membersWithMe(list));
  else if (S.state) checkHost();
}

function checkHost() {
  if (!S.room || !S.state || S.engine) return;
  const list = S.room.members;
  if (list.some(m => m.id === S.state.hostId)) { S.hostMissingSince = 0; return; }
  const now = Date.now();
  if (!S.hostMissingSince) { S.hostMissingSince = now; setTimeout(checkHost, 1700); return; }
  if (now - S.hostMissingSince < 1500) { setTimeout(checkHost, 600); return; }
  const players = new Set(S.state.players.map(p => p.id));
  const cands = membersWithMe(list).filter(m => players.has(m.id)).sort((a, b) => a.joinedAt - b.joinedAt || (a.id < b.id ? -1 : 1));
  const pick = cands[0];
  if (pick && pick.id === me.id) {
    addSys('El anfitrión se fue: ahora tú diriges la sala. 👑');
    S.hostMissingSince = 0;
    becomeHost(JSON.parse(JSON.stringify(S.state)));
  } else setTimeout(checkHost, 2000);
}

function onMessage(room, ev, p, from) {
  if (room !== S.room) return;
  switch (ev) {
    case 'hello':
      if (S.engine) { S.engine.push(); if (S.custom.list.length) room.send('custom', S.custom); }
      break;
    case 'state': {
      delete p._from;
      if (S.engine) {
        if (p.hostId === me.id) return;
        const other = room.members.find(m => m.id === p.hostId);
        if (other && (other.joinedAt < room.joinedAt || (other.joinedAt === room.joinedAt && other.id < me.id))) {
          S.engine.destroy(); S.engine = null; lobbyAd.stop();
          applyState(p);
        }
        return;
      }
      if (p.hostId !== from) return;
      applyState(p);
      break;
    }
    case 'custom':
      S.custom = { text: String(p.text || '').slice(0, 30000), list: Array.isArray(p.list) ? p.list.slice(0, CUSTOM_MAX) : [] };
      if (S.engine) S.engine.setCustom(S.custom);
      break;
    case 'act':
      if (S.engine) { delete p._from; S.engine.act(from, p); }
      break;
    case 'chat':
      addChat(p);
      audio.sfx('chat');
      break;
    case 'react':
      if (REACTIONS.includes(p.e) && stage) { stage.react(from, p.e); audio.sfx('react'); }
      break;
    case 'rtc':
      if (voice) voice.onSignal(from, p);
      break;
    case 'say': {
      const text = QUICK_PHRASES[p.k | 0];
      const who = S.state && S.state.players.find(x => x.id === from);
      if (!text || !who) break;
      showSay(who, text);
      break;
    }
    case 'kick':
      if (p.id === me.id) {
        const code = room.code;
        leaveRoom(false);
        if (p.reason === 'full') offerSpectate(code);
        else toast('El anfitrión te sacó de la sala.', 4500);
      }
      break;
    default: break;
  }
}

// Sala llena: ofrece entrar como espectador (mira la partida y escucha la voz sin hablar).
function offerSpectate(code) {
  openModal(`<h2>👀 La sala está llena</h2>
    <p>Ya hay 4 jugadores en la sala <b>${esc(code)}</b>. Puedes entrar como <b>espectador</b>: ves la partida, lees el chat y escuchas el chat de voz, pero no juegas ni hablas.</p>
    <div class="over-actions"><button class="btn btn-go" id="spec-go">👀 Entrar como espectador</button><button class="btn" id="spec-no">Ahora no</button></div>`, box => {
    $('#spec-go', box).onclick = () => { closeModal(); enterRoom(code, 'join', { spec: true }); };
    $('#spec-no', box).onclick = () => closeModal();
  });
}

function act(a) {
  if (!S.room) return;
  if (S.spec) { if (!['seen'].includes(a.t)) toast('👀 Estás de espectador: solo puedes mirar y escuchar.'); return; }
  if (S.engine) {
    const err = S.engine.act(me.id, a);
    if (err) toast(err, 4200);
  } else S.room.send('act', a);
}

function updateLobbyAd(st) {
  if (!S.engine || !st.settings.pub) { lobbyAd.stop(); return; }
  lobbyAd.set({
    code: S.room.code, n: st.players.filter(p => p.online).length,
    phase: st.phase === 'lobby' ? 'lobby' : 'playing', theme: st.settings.theme,
  }).catch(() => {});
}

// ====================================================================
// estado → pantalla
// ====================================================================
function applyState(st) {
  if (!S.room) return;
  const prev = S.state;
  S.state = st;
  const now = performance.now();
  const g = st.game;
  const tm = g && g.timer;
  S.deadline = tm && tm.left != null && st.phase === 'voting' ? now + tm.left : 0;
  S.total = tm && tm.total ? tm.total : 0;
  S.finalAt = tm && tm.final != null && st.phase === 'voting' ? now + tm.final : 0;
  const myComp = g && g.comp && g.comp.p[me.id];
  if (myComp && myComp.extra && S.deadline) { S.deadline += myComp.extra; S.total += myComp.extra; }
  if (!S.engine && S.seenSentTo !== st.hostId) { S.seenSentTo = st.hostId; act({ t: 'seen', ids: getSeen() }); }

  const theme = THEMES[st.settings.theme] ? st.settings.theme : 'gala';
  document.body.dataset.theme = theme;
  if (stage) {
    stage.setTheme(theme);
    stage.setPlayers(st.players.filter(p => p.online).slice(0, MAX_PLAYERS));
  }
  if (st.phase === 'lobby') {
    if (S.screen !== 'lobby') showLobby();
    renderLobby(st);
  } else {
    if (S.screen !== 'game') showGame();
    renderGame(st, prev);
  }
  processEvents(st, prev);
  updateLobbyAd(st);
  renderVoice();
}

function processEvents(st, prev) {
  const evs = st.evs || [];
  if (!prev) { S.lastEv = Math.max(0, ...evs.map(e => e.seq)); }
  else {
    for (const e of evs) {
      if (e.seq <= S.lastEv) continue;
      S.lastEv = e.seq;
      const who = st.players.find(p => p.id === e.by);
      const name = who ? who.name : 'Alguien';
      if (e.kind === 'join' && e.by !== me.id) {
        addSys(`${name} se unió a la sala.`);
        audio.sfx('join');
        if (stage) { stage.setAnim(e.by, 'wave'); setTimeout(() => stage && stage.setAnim(e.by, 'idle'), 2200); }
      } else if (e.kind === 'life' && ROLES[e.role] && st.game && st.game.comp && e.by !== me.id) {
        addSys(`${name} usó ${ROLES[e.role].icon} ${ROLES[e.role].power}.`);
      } else if (e.kind === 'retry') {
        if (e.by === me.id) { audio.sfx('wrong'); centerMsg('¡Uy, no era esa!', '🍀 Doble intento: elige otra', 'bad', 2000); }
      } else if (e.kind === 'sd') {
        const C = st.game && st.game.comp;
        const names = C && C.sd ? C.sd.map(id => (st.players.find(p => p.id === id) || {}).name || '?').join(' vs ') : '';
        audio.sfx('final');
        centerMsg('⚔️ ¡Empate!', `Muerte súbita: ${names}`, '', 2600);
        addSys(`⚔️ Muerte súbita: ${names}. Gana quien acierte cuando el otro falle.`);
      } else if (e.kind === 'life' && ROLES[e.role]) {
        const R = ROLES[e.role];
        addSys(`${name} usó ${R.icon} ${R.power}.`);
        audio.sfx({ influencer: 'poll', hacker: 'swap' }[e.role] || 'lifeline');
        centerMsg(`${R.icon} ${R.power}`, `${name} · ${R.name}`, '', 1500);
        if (stage) stage.setAnim(e.by, 'happy');
      } else if (e.kind === 'start') {
        audio.sfx('start');
      }
    }
  }
  // Avisos de salida
  if (prev) {
    for (const p of prev.players) {
      const now = st.players.find(x => x.id === p.id);
      if (p.online && (!now || !now.online)) { addSys(`${p.name} salió.`); audio.sfx('leave'); }
    }
  }
}

// ====================================================================
// sala de espera
// ====================================================================
function showLobby() {
  show('lobby');
  $('#chat-slot-lobby').appendChild($('#chat'));
  $('#over').classList.add('hidden');
  document.body.dataset.phase = '';
  $('.lobby-settings').classList.remove('open');
  if (stage) { stage.clearPodium?.(); stage.setMode('lobby'); stage.setAllAnim('idle'); stage.setMood('idle'); stage.setScreen({ top: 'Sala ' + S.room.code, big: 'EL GRAN MILLÓN', bottom: 'Esperando al equipo…' }); }
  audio.setMusic('lobby');
  S.settingsBuilt = null;
  updateFraming();
}

function renderLobby(st) {
  const isHost = st.hostId === me.id;
  const online = st.players.filter(p => p.online);
  $('#room-code').textContent = S.room.code;
  const nSpec = (st.specs || []).length;
  $('#lobby-count').textContent = `${online.length}/${MAX_PLAYERS}${nSpec ? ` · 👀 ${nSpec}` : ''}`;
  $('#lobby-count').title = nSpec ? 'Espectadores: ' + st.specs.map(x => x.name).join(', ') : '';
  $('#room-vis').textContent = st.settings.pub ? '🌎 Pública' : '🔒 Privada';
  $('#host-note').textContent = isHost ? '👑 Tú eliges los ajustes' : 'El anfitrión elige los ajustes';
  const slots = [];
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const p = online[i];
    if (!p) { slots.push(`<li class="player empty"><span class="thumb">➕</span><span class="p-info"><span class="p-name">Lugar libre</span></span></li>`); continue; }
    const R = p.role ? ROLES[p.role] : null;
    slots.push(`<li class="player ${p.id === me.id ? 'me' : ''}" data-id="${esc(p.id)}">
      ${imgThumb(p.av, p.name)}
      <div class="p-info"><div class="p-name">${esc(p.name)}${p.id === st.hostId ? ' <span class="crown" title="Anfitrión">👑</span>' : ''} <span class="v-ico"></span></div>
      <div class="p-role">${R ? `${R.icon} ${R.power}` : 'Eligiendo rol…'}</div></div>
      ${isHost && p.id !== me.id ? `<button class="kick" data-kick="${esc(p.id)}" title="Sacar de la sala" aria-label="Sacar a ${esc(p.name)}">✖</button>` : ''}
    </li>`);
  }
  $('#lobby-list').innerHTML = slots.join('');
  renderVoice();
  renderSettings(st, isHost);
  renderRoles(st);
  $('#btn-start').classList.toggle('hidden', !isHost);
  $('#wait-host').classList.toggle('hidden', isHost);
  $('#btn-start').disabled = !bank.loaded && st.settings.customMode !== 'only';
  if (stage) stage.setScreen({ top: 'Sala ' + S.room.code, big: 'EL GRAN MILLÓN', bottom: `${online.length} de ${MAX_PLAYERS} jugadores` });
}

function settingsSummary(s) {
  const t = THEMES[s.theme] || THEMES.gala;
  const cats = s.cats.length === CATEGORIES.length ? 'Todos los temas' : `${s.cats.length} temas`;
  return `${s.mode === 'comp' ? '⚔️ Competitivo' : '🤝 Cooperativo'} · ${s.len} preguntas · ${s.time ? s.time + ' s' : 'sin límite'} · ${(DIFFICULTIES.find(d => d.id === s.diff) || {}).name} · ${cats} · ${t.icon}`;
}

function renderSettings(st, isHost) {
  const form = $('#settings-form');
  const key = isHost ? 'host' : 'guest';
  if (S.settingsBuilt !== key) {
    S.settingsBuilt = key;
    const seg = (k, opts) => `<div class="seg" data-key="${k}">${opts.map(([v, l, tip]) => `<button type="button" data-v="${v}" ${tip ? `title="${esc(tip)}"` : ''}>${l}</button>`).join('')}</div>`;
    form.innerHTML = `
      <div class="field wide"><label for="f-team">Equipo</label>
        <div class="f-row"><input id="f-team" class="input" maxlength="28" autocomplete="off">${isHost ? '<button type="button" class="icon-btn" id="f-team-dice" title="Otro nombre al azar" aria-label="Otro nombre al azar">🎲</button>' : ''}</div></div>
      <div class="field wide"><span class="f-label">Modo</span>${seg('mode', [['coop', '🤝 Cooperativo', 'Votan juntos y suben la escalera en equipo'], ['comp', '⚔️ Competitivo', 'Cada quien responde por su lado y gana quien junte más']])}<small class="muted f-info" id="f-mode-info"></small></div>
      <div class="field"><span class="f-label">Preguntas</span>${seg('len', [[10, '10'], [15, '15'], [20, '20']])}</div>
      <div class="field"><span class="f-label">Tiempo</span>${seg('time', TIME_OPTIONS.map(t => [t, t ? `${t}s` : '∞', t ? `${t} segundos por pregunta` : 'Sin límite de tiempo']))}</div>
      <div class="field"><span class="f-label">Dificultad</span>${seg('diff', DIFFICULTIES.map(d => [d.id, d.name]))}</div>
      <div class="field" id="f-safe-field"><span class="f-label">Puntos seguros</span>${seg('safe', [['clasico', '2 🛡️', 'Dos puntos seguros'], ['uno', '1 🛡️', 'Un punto seguro'], ['ninguno', 'Ninguno', 'Todo o nada']])}</div>
      <div class="field"><span class="f-label">Temas</span><button type="button" class="btn btn-small pick-btn" id="f-cats-btn"></button></div>
      <div class="field"><span class="f-label">Estilo</span><div class="theme-dots" id="f-themes"></div></div>
      <div class="field"><span class="f-label">Sala</span>${seg('pub', [['false', '🔒 Privada', 'Solo entra quien tenga el link'], ['true', '🌎 Pública', 'Cualquiera puede entrar con «¡Jugar!»']])}</div>
      <div class="field"><span class="f-label">Con imagen</span>${seg('img', [['true', '🖼️ Sí', 'Mezcla preguntas de adivinar con emojis'], ['false', 'No', 'Solo preguntas de texto']])}</div>
      <div class="field"><span class="f-label">Preguntas propias</span><button type="button" class="btn btn-small pick-btn" id="f-custom"></button></div>`;
  }
  const s = st.settings;
  $('#settings-summary').textContent = settingsSummary(s) + '  ▾';
  for (const segEl of $$('.seg', form)) {
    const k = segEl.dataset.key;
    for (const b of $$('button', segEl)) {
      b.classList.toggle('on', String(s[k]) === b.dataset.v);
      b.disabled = !isHost;
    }
  }
  const comp = s.mode === 'comp';
  $('#f-safe-field').classList.toggle('hidden', comp);
  $('#f-mode-info').textContent = comp
    ? 'Cada quien responde por su lado: cada acierto paga su escalón y gana quien junte más. Empate: muerte súbita. Mínimo 2.'
    : 'Votan juntos la misma respuesta y suben la escalera en equipo.';
  const team = $('#f-team');
  if (document.activeElement !== team) team.value = s.team;
  team.disabled = !isHost;
  const nCats = s.cats.length;
  $('#f-cats-btn').textContent = nCats === CATEGORIES.length ? `🗂️ Todos (${CATEGORIES.length})` : nCats ? `🗂️ ${nCats} de ${CATEGORIES.length}` : '⚠️ Ninguno';
  $('#f-custom').textContent = s.customCount ? `✏️ ${s.customCount} · ${{ off: 'sin usar', mix: 'mezcladas', only: 'solo propias' }[s.customMode]}` : (isHost ? '✏️ Escribir' : '✏️ Ninguna');
  $('#f-custom').disabled = !isHost;
  $('#f-themes').innerHTML = Object.entries(THEMES).map(([id, t]) => {
    const locked = isHost ? !isThemeUnlocked(id) : false;
    const on = s.theme === id;
    const tip = locked ? `${t.name} · 🔒 ${t.unlock.text}` : `${t.name}: ${t.desc}`;
    return `<button type="button" class="theme-dot ${on ? 'on' : ''} ${locked ? 'locked' : ''}" data-theme="${id}" ${!isHost || locked ? 'disabled' : ''} title="${esc(tip)}" aria-label="${esc(tip)}">${t.icon}</button>`;
  }).join('');
}

const amHost = () => !!(S.state && S.state.hostId === me.id);
function bindSettings(form) {
  form.addEventListener('click', e => {
    if (e.target.closest('#f-cats-btn')) { openCatsModal(); return; }
    if (!amHost()) return;
    const segBtn = e.target.closest('.seg button');
    if (segBtn && !segBtn.disabled) {
      const k = segBtn.closest('.seg').dataset.key;
      let v = segBtn.dataset.v;
      if (k === 'len' || k === 'time') v = Number(v);
      if (k === 'pub' || k === 'img') v = v === 'true';
      act({ t: 'settings', patch: { [k]: v } });
      audio.sfx('click');
      return;
    }
    if (e.target.closest('#f-team-dice')) { act({ t: 'settings', patch: { team: randomTeamName() } }); audio.sfx('react'); return; }
    const th = e.target.closest('.theme-dot');
    if (th && !th.disabled) { act({ t: 'settings', patch: { theme: th.dataset.theme } }); profile.theme = th.dataset.theme; saveProfile(); audio.sfx('whoosh'); return; }
    if (e.target.closest('#f-custom')) openCustomModal();
  });
  let tmr = null;
  form.addEventListener('input', e => {
    if (e.target.id !== 'f-team' || !amHost()) return;
    clearTimeout(tmr);
    tmr = setTimeout(() => act({ t: 'settings', patch: { team: e.target.value.trim() } }), 350);
  });
  $('#settings-summary').addEventListener('click', () => {
    const box = $('.lobby-settings');
    box.classList.toggle('open');
    $('#settings-summary').setAttribute('aria-expanded', String(box.classList.contains('open')));
  });
}

function openCatsModal() {
  const host = amHost();
  const cur = new Set(S.state ? S.state.settings.cats : []);
  const paint = box => $$('.chip', box).forEach(c => c.classList.toggle('on', cur.has(c.dataset.cat)));
  openModal(`<h2>🗂️ Temas de las preguntas</h2>
    ${host ? '<div class="chip-tools"><button type="button" data-all="1">Todos</button><button type="button" data-all="0">Ninguno</button></div>' : '<p class="muted">El anfitrión elige los temas.</p>'}
    <div class="chips cats-grid">${CATEGORIES.map(c => `<button type="button" class="chip" data-cat="${c.id}" ${host ? '' : 'disabled'}>${c.icon} ${c.name}${bank.loaded ? ` <small>${bank.countFor([c.id])}</small>` : ''}</button>`).join('')}</div>
    <div class="over-actions"><button class="btn btn-go" id="cats-ok">Listo</button></div>`, box => {
    paint(box);
    box.addEventListener('click', e => {
      if (e.target.closest('#cats-ok')) { closeModal(); return; }
      if (!host) return;
      const all = e.target.closest('[data-all]');
      const chip = e.target.closest('.chip');
      if (all) { cur.clear(); if (all.dataset.all === '1') CATEGORIES.forEach(c => cur.add(c.id)); }
      else if (chip) { if (cur.has(chip.dataset.cat)) cur.delete(chip.dataset.cat); else cur.add(chip.dataset.cat); }
      else return;
      paint(box);
      audio.sfx('click');
      act({ t: 'settings', patch: { cats: CATEGORIES.map(c => c.id).filter(id => cur.has(id)) } });
    });
  });
}

function renderRoles(st) {
  const meP = st.players.find(p => p.id === me.id) || {};
  const myRole = meP.role;
  const ids = Object.keys(ROLES).filter(id => BASE_ROLES.includes(id) || isRoleUnlocked(id) || st.players.some(p => p.role === id && p.online));
  $('#role-picker').innerHTML = ids.map(id => {
    const R = ROLES[id];
    const owner = st.players.find(p => p.role === id && p.online);
    const mine = owner && owner.id === me.id;
    const taken = owner && !mine;
    const tip = `${R.name} · ${R.power}: ${R.desc}${taken ? ` (lo eligió ${owner.name})` : ''}`;
    return `<button type="button" class="role ${mine ? 'mine' : ''} ${taken ? 'taken' : ''}" data-role="${id}" ${taken ? 'disabled' : ''} title="${esc(tip)}" aria-label="${esc(tip)}">
      <span class="ri">${R.icon}</span><b>${R.power}</b><small>${R.name}</small>
      ${owner ? `<img class="owner" src="${thumb(owner.av, 64)}" alt="">` : ''}
    </button>`;
  }).join('');
  const R = myRole && ROLES[myRole];
  $('#role-hint').innerHTML = R
    ? `${R.icon} <b>${esc(R.name)}</b>: ${esc(R.desc)} Solo tú puedes usarlo, una vez.`
    : 'Elige un rol: su comodín será solo tuyo. Si no eliges, te toca uno al azar.';
}

// ====================================================================
// partida
// ====================================================================
function showGame() {
  show('game');
  $('#chat-slot-game').appendChild($('#chat'));
  $('#game-room').textContent = 'Sala ' + S.room.code;
  if (stage) stage.setMode('game');
  updateFraming();
  setTimeout(updateFraming, 60);
}

// En competitivo cada quien ve su propia pregunta, sus comodines y su respuesta: se arma una vista
// del estado con esos datos para reutilizar las mismas funciones de dibujo que el modo cooperativo.
function viewOf(st) {
  const g = st && st.game;
  if (!g || !g.comp) return st;
  const C = g.comp, P = C.p[me.id];
  const v = { ...g, safe: [], life: {}, sharedQ: g.q, me: P || null, playing: !!P && (!C.sd || C.sd.includes(me.id)) };
  if (P) {
    v.q = P.q || g.q;
    v.removed = P.removed; v.poll = P.poll; v.hint = P.hint; v.dbl = P.dbl;
    v.votes = P.o != null ? { [me.id]: { o: P.o, c: P.c } } : {};
    v.picked = P.o; v.result = P.res;
    v.answer = P.ans != null ? P.ans : g.answer;
  } else { v.votes = {}; v.picked = null; v.result = null; v.removed = []; v.poll = null; v.hint = null; v.dbl = false; }
  return { ...st, game: v };
}
function compPlace(g, id) {
  const C = g.comp;
  const sorted = g.roster.map(r => C.score[r.id] || 0).sort((a, b) => b - a);
  return sorted.indexOf(C.score[id] || 0) + 1;
}

function renderGame(st, prev) {
  st = viewOf(st); prev = prev && viewOf(prev);
  const g = st.game;
  if (!g) return;
  const pg = prev && prev.game;
  const newGame = !pg || pg.id !== g.id;
  const qChanged = newGame || !pg.q || !g.q || pg.q.id !== g.q.id;
  const phaseChanged = !prev || prev.phase !== st.phase || newGame;
  if (newGame) { $('#over').classList.add('hidden'); S.overShown = null; if (stage) { stage.hideConfetti(); stage.clearPodium?.(); } }
  document.body.dataset.phase = st.phase;

  const shownLevel = Math.min(g.n, g.len - 1);
  if (g.comp && st.phase === 'over') $('#level-pill').innerHTML = '🏁 <b>Fin de la partida</b>' + (g.me ? ` · Tú <b>${fmtMoney(g.comp.score[me.id] || 0)}</b>` : '');
  else if (g.comp && g.comp.sd) $('#level-pill').innerHTML = `⚔️ <b>Muerte súbita</b> · ronda ${g.comp.sdRound + 1}`;
  else $('#level-pill').innerHTML = `<span class="lp-word">Pregunta </span><b>${Math.min(g.n + 1, g.len)}</b>/${g.len} · <b>${fmtMoney(g.ladder[shownLevel])}</b>` + (g.comp && g.me ? ` · Tú <b>${fmtMoney(g.comp.score[me.id] || 0)}</b> (${compPlace(g, me.id)}.º)` : '');
  renderLadder(st);
  renderLifelines(st);
  renderQuestion(st, qChanged);
  renderVotes(st);
  renderStatus(st);
  if (stage) {
    stage.setLadder(g.len, g.n, g.safe);
    if (qChanged || phaseChanged) {
      const cat = g.q ? (g.q.cat === 'img' ? { name: 'Adivina con emojis', icon: '🖼️' } : CAT_BY_ID[g.q.cat] || { name: 'Personalizada', icon: '✏️' }) : null;
      stage.setScreen({ top: `PREGUNTA ${Math.min(g.n + 1, g.len)} DE ${g.len}`, big: fmtMoney(g.ladder[shownLevel]), bottom: cat ? `${cat.name}` : '' });
    }
  }
  if (phaseChanged || qChanged) onPhase(st, prev, qChanged);
  if (st.phase === 'over') renderOver(st);
  updateFraming();
}

function onPhase(st, prev, qChanged) {
  const g = st.game;
  const ph = st.phase;
  if (!stage) return;
  const online = st.players.filter(p => p.online);
  if (ph === 'intro') {
    if (qChanged) {
      audio.sfx('whoosh');
      if (g.comp && g.comp.sd) centerMsg('⚔️ Muerte súbita', `Ronda ${g.comp.sdRound + 1}`, '', 1500);
      else centerMsg(`Pregunta ${g.n + 1}`, `por ${fmtMoney(g.ladder[Math.min(g.n, g.len - 1)])}`, '', 1500);
    }
    audio.setMusic('think', g.n / Math.max(1, g.len - 1));
    stage.cameraShot('wide'); stage.setMood('idle');
    online.forEach(p => stage.setAnim(p.id, 'think'));
  } else if (ph === 'voting') {
    audio.setMusic('think', g.n / Math.max(1, g.len - 1));
    stage.cameraShot('wide'); stage.setMood('idle');
    if (S.tipShown !== g.id && (g.n === 0 || !S.tipShown)) {
      S.tipShown = g.id;
      centerMsg('👆 Toca dos veces', 'Un toque elige la respuesta y el segundo la confirma', '', 3400);
    }
  } else if (ph === 'locked') {
    audio.sfx('lock'); audio.setMusic('tension');
    stage.cameraShot('lock'); stage.setMood('tense');
    online.forEach(p => stage.setAnim(p.id, 'think'));
  } else if (ph === 'reveal' && g.comp) {
    stage.cameraShot('reveal');
    const P = g.me;
    const prize = g.ladder[Math.min(g.n, g.len - 1)];
    if (!P || !g.playing) {
      centerMsg('Respuesta', g.answer != null && g.q ? `Era la ${LETTERS[g.answer]}: ${g.q.opts[g.answer]}` : '', '', 2200);
    } else if (P.res === 'ok') {
      audio.sfx('correct'); audio.sfx('coin');
      stage.confetti(0.6); stage.setMood('cheer');
      centerMsg('¡Correcto!', g.comp.sd ? 'Sigues vivo en la muerte súbita' : `+${fmtMoney(prize)}`, 'good', 2400);
    } else {
      audio.sfx('wrong'); stage.shake(0.35); stage.setMood('tense');
      centerMsg(P.res === 'timeout' ? '⏰ ¡Sin tiempo!' : 'Incorrecto', g.q && g.answer != null ? `Era la ${LETTERS[g.answer]}: ${g.q.opts[g.answer]}` : '', 'bad', 2800);
    }
  } else if (ph === 'reveal') {
    stage.cameraShot('reveal');
    if (g.result === 'ok') {
      audio.sfx('correct'); audio.sfx('coin');
      stage.confetti(); stage.setMood('cheer'); stage.setAllAnim('happy');
      const safe = g.safe.includes(g.n);
      centerMsg('¡Correcto!', safe ? `🛡️ ¡Punto seguro! ${fmtMoney(g.ladder[g.n])} asegurados` : `Suben a ${fmtMoney(g.ladder[g.n])}`, 'good', 2600);
    } else if (g.result === 'retry') {
      audio.sfx('wrong');
      stage.shake(0.25); stage.setMood('tense');
      centerMsg('¡Uy, no era esa!', '🍀 El Suertudo les da otra oportunidad', 'bad', 2400);
    } else {
      audio.sfx('wrong');
      stage.shake(0.5); stage.setMood('sad'); stage.setAllAnim('sad');
      centerMsg(g.result === 'timeout' ? '⏰ ¡Se acabó el tiempo!' : 'Incorrecto', `Era la ${LETTERS[g.answer]}: ${g.q.opts[g.answer]}`, 'bad', 3200);
    }
  } else if (ph === 'over') {
    const kind = g.outcome && g.outcome.kind;
    const onlineIds = new Set(online.map(p => p.id));
    const ps = g.ps || {};
    const ranked = (g.comp && g.comp.rank ? g.comp.rank.map(r => r.id) : [...g.roster].sort((a, b) => ((ps[b.id] || {}).ok || 0) - ((ps[a.id] || {}).ok || 0)).map(r => r.id))
      .filter(id => onlineIds.has(id));
    if (stage.showPodium) { stage.showPodium(ranked); stage.cameraShot('podium'); } else stage.cameraShot('over');
    if (kind === 'comp') {
      const iWon = g.outcome.winner === me.id;
      audio.sfx(iWon ? 'win' : 'walk'); audio.setMusic(iWon ? 'win' : 'lobby');
      stage.fireworks(iWon ? 10 : 4); stage.confetti(iWon ? 1.4 : 0.6); stage.setMood('cheer');
      online.forEach(p => stage.setAnim(p.id, p.id === g.outcome.winner ? 'dance' : 'wave'));
    } else if (kind === 'win') {
      audio.sfx('win'); audio.setMusic('win');
      stage.fireworks(10); stage.confetti(1.4); stage.setMood('cheer'); stage.setAllAnim('dance');
    } else if (kind === 'walk') {
      audio.sfx('walk'); audio.setMusic('lobby');
      stage.setMood('idle'); stage.setAllAnim('wave');
      if (g.outcome.prize > 0) stage.confetti(0.6);
    } else {
      audio.setMusic('lose'); stage.setMood('sad');
    }
  }
}

function renderLadder(st) {
  const g = st.game;
  const html = g.ladder.map((amt, i) => {
    const cls = ['rung'];
    if (g.safe.includes(i)) cls.push('safe');
    if (i < g.n) cls.push('done');
    if (i === g.n && st.phase !== 'over') cls.push('cur');
    if (i === g.len - 1) cls.push('top');
    return `<div class="${cls.join(' ')}"><span class="rn">${i + 1}</span><span class="ra">${amt.toLocaleString('es-MX')}</span></div>`;
  }).join('');
  let board = '';
  if (g.comp) {
    const C = g.comp;
    const rows = g.roster.map(r => ({ ...r, score: C.score[r.id] || 0 })).sort((a, b) => b.score - a.score);
    board = `<div class="scoreboard"><div class="sb-title">${C.sd ? '⚔️ Muerte súbita' : 'Marcador'}</div>${rows.map((r, i) => `<div class="sb-row ${r.id === me.id ? 'me' : ''} ${C.sd && C.sd.includes(r.id) ? 'sd' : ''}"><span class="sb-pos">${i + 1}</span>${imgThumb(r.av, r.name, 48)}<span class="sb-name">${esc(r.name)}</span><span class="sb-money">${fmtMoney(r.score)}</span></div>`).join('')}</div>`;
  }
  const full = html + board;
  const el = $('#ladder');
  if (el.dataset.html !== full) { el.innerHTML = full; el.dataset.html = full; const cur = $('.rung.cur', el); if (cur) cur.scrollIntoView({ block: 'nearest' }); }
}

function renderLifelines(st) {
  const g = st.game;
  if (g.comp) {
    const P = g.me;
    const html = Object.keys(P ? P.life : {}).filter(role => ROLES[role]).map(role => {
      const R = ROLES[role];
      const used = !P || P.life[role];
      let can = !!P && !used && st.phase === 'voting' && g.playing && !P.c;
      if (role === 'crono' && !st.settings.time) can = false;
      if (role === 'suertudo' && P && P.dbl) can = false;
      const active = role === 'suertudo' && P && P.dbl;
      return `<button class="life mine ${used ? 'used' : ''} ${active ? 'active' : ''}" data-role="${role}" ${can ? '' : 'disabled'} title="${esc(R.desc)}">
        <span class="li">${R.icon}</span><span><b>${R.power}</b><small>${active ? '¡activo!' : used ? 'usado' : 'Tu comodín'}</small></span><span></span></button>`;
    }).join('');
    const el = $('#lifelines');
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
    return;
  }
  const html = Object.entries(g.life).map(([role, L]) => {
    const R = ROLES[role];
    if (!R) return '';
    const owner = st.players.find(p => p.id === L.owner);
    const ownerOnline = owner && owner.online;
    const mine = L.owner === me.id;
    let can = !L.used && st.phase === 'voting' && mine;
    if (role === 'crono' && !st.settings.time) can = false;
    if (role === 'suertudo' && g.dbl) can = false;
    const active = role === 'suertudo' && g.dbl;
    const tip = `${R.desc}${mine ? ' · Solo tú puedes usarlo' : owner ? ` · Solo lo puede usar ${owner.name}${ownerOnline ? '' : ' (desconectado)'}` : ''}`;
    return `<button class="life ${L.used ? 'used' : ''} ${active ? 'active' : ''} ${mine ? 'mine' : 'notmine'}" data-role="${role}" ${can ? '' : 'disabled'} title="${esc(tip)}">
      <span class="li">${R.icon}</span><span><b>${R.power}</b><small>${esc(owner ? (mine ? 'Tu comodín' : owner.name) : '')}${active ? ' · ¡activo!' : ''}</small></span>
      ${owner ? `<img src="${thumb(owner.av, 64)}" alt="">` : '<span></span>'}
    </button>`;
  }).join('');
  const el = $('#lifelines');
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}

function renderQuestion(st, qChanged) {
  const g = st.game;
  const q = g.q;
  const answersEl = $('#answers');
  if (!q) return;
  if (qChanged) {
    const cat = q.cat === 'img' ? { name: 'Adivina con emojis', icon: '🖼️' } : CAT_BY_ID[q.cat] || { name: 'Pregunta personalizada', icon: '✏️' };
    $('#q-meta').textContent = `${cat.icon} ${cat.name} · ${'★'.repeat(q.d)}${'☆'.repeat(5 - q.d)}`;
    $('#question').textContent = q.text;
    // La imagen se toma del banco local (nunca del estado que manda otro jugador).
    let qi = $('#q-img');
    if (!qi) { qi = document.createElement('div'); qi.id = 'q-img'; qi.className = 'q-img'; qi.setAttribute('aria-hidden', 'true'); $('#question').before(qi); }
    const im = q.cat === 'img' ? (bank.byId.get(q.id) || {}).img : null;
    if (im && im.e) { qi.textContent = im.e; qi.classList.remove('hidden'); }
    else if (im && im.svg) { qi.innerHTML = im.svg; qi.classList.remove('hidden'); }
    else { qi.textContent = ''; qi.classList.add('hidden'); }
    answersEl.classList.remove('intro');
    void answersEl.offsetWidth;
    if (st.phase === 'intro') answersEl.classList.add('intro');
  }
  // Al terminar la entrada se quita la clase para que puedan sonar las animaciones de acierto/fallo.
  if (st.phase !== 'intro') answersEl.classList.remove('intro');
  const myVote = g.votes[me.id];
  const isVoting = st.phase === 'voting';
  $$('.answer', answersEl).forEach((b, i) => {
    b.style.setProperty('--i', i);
    $('.txt', b).textContent = q.opts[i];
    const removed = g.removed.includes(i);
    b.classList.toggle('removed', removed);
    b.classList.toggle('mine', !!myVote && myVote.o === i && isVoting);
    b.classList.toggle('confirmed', !!myVote && myVote.o === i && myVote.c && isVoting);
    b.classList.toggle('picked', st.phase === 'locked' && g.picked === i);
    const revealed = (st.phase === 'reveal' || st.phase === 'over') && g.answer != null;
    b.classList.toggle('correct', revealed && g.answer === i);
    b.classList.toggle('wrong', (st.phase === 'reveal' && g.result === 'retry' && g.picked === i) || (revealed && g.picked === i && g.answer !== i));
    b.disabled = !isVoting || removed || (!!g.comp && (!g.playing || !!(g.me && g.me.c)));
    $('.pct', b).textContent = g.poll && !removed ? `${g.poll[i]}%` : '';
    const tap = $('.tap', b);
    const minePick = isVoting && !!myVote && myVote.o === i;
    tap.textContent = minePick ? (myVote.c ? '🔒 Confirmada' : '👆 Toca otra vez para confirmar') : '';
    tap.classList.toggle('ok', minePick && !!myVote.c);
    b.setAttribute('aria-label', `Respuesta ${LETTERS[i]}: ${q.opts[i]}`);
  });
  const extra = [];
  if (g.hint) extra.push(`📚 La Profesora: «Creo que es la ${LETTERS[g.hint.idx]}, estoy ${g.hint.conf}% segura».`);
  if (g.poll) extra.push('📱 Encuesta del público en pantalla.');
  if (g.dbl) extra.push(g.comp ? '🍀 Doble intento activo: si fallas, tienes otra oportunidad.' : '🍀 Doble intento activo: si fallan, tienen otra oportunidad.');
  if (g.comp && g.me && g.me.retry && st.phase === 'voting') extra.push('🍀 No era esa: elige otra.');
  if (g.comp && g.me && g.me.extra) extra.push(`⏱️ +${g.me.extra / 1000} s para ti.`);
  $('#q-extra').textContent = extra.join(' ');
  const walk = $('#btn-walk');
  const cur = g.n > 0 ? g.ladder[g.n - 1] : 0;
  const walkMine = isVoting && !!myVote && myVote.o === 4;
  $('.walk-txt', walk).textContent = walkMine ? (myVote.c ? '🔒 Confirmado: plantarse' : '👆 Toca otra vez para plantarse') : `🏳️ Plantarse con ${fmtMoney(cur)}`;
  walk.disabled = !isVoting;
  walk.classList.toggle('hidden', !!g.comp);
  walk.classList.toggle('mine', !!myVote && myVote.o === 4 && isVoting);
}

function renderVotes(st) {
  const g = st.game;
  const online = st.players.filter(p => p.online);
  if (g.comp) {
    const C = g.comp;
    const reveal = st.phase === 'reveal' || st.phase === 'over';
    const myQ = g.q && g.q.id;
    const by = { 0: [], 1: [], 2: [], 3: [] };
    for (const p of online) {
      const P = C.p[p.id];
      if (!P || P.o == null) continue;
      const theirQ = (P.q || g.sharedQ || {}).id;
      if (p.id === me.id || (reveal && theirQ === myQ)) by[P.o].push(p);
    }
    $$('.answer').forEach((b, i) => { $('.voters', b).innerHTML = by[i].map(p => imgThumb(p.av, p.name, 64)).join(''); });
    $('#btn-walk .voters').innerHTML = '';
    if (!stage) return;
    const inPlay = new Set(C.sd || g.roster.map(r => r.id));
    for (const p of online) {
      const P = C.p[p.id];
      if (!P || !inPlay.has(p.id)) { stage.setSign(p.id, null, colorOf(p.av)); continue; }
      if (st.phase === 'voting') {
        stage.setSign(p.id, P.c ? '✔' : null, colorOf(p.av)); stage.setAnim(p.id, P.c ? 'vote' : 'think');
        stage.setPodiumState?.(p.id, S.waitIds.includes(p.id) ? 'waiting' : P.c ? 'confirmed' : P.o != null ? 'voted' : 'idle');
      } else if (st.phase === 'locked') stage.setSign(p.id, '✔', colorOf(p.av));
      else if (st.phase === 'reveal') {
        stage.setSign(p.id, P.o != null ? LETTERS[P.o] : '⏰', colorOf(p.av));
        stage.setAnim(p.id, P.res === 'ok' ? 'happy' : 'sad');
        stage.setPodiumState?.(p.id, P.res === 'ok' ? 'correct' : 'wrong');
      } else { stage.setSign(p.id, null, colorOf(p.av)); if (st.phase === 'intro') stage.setPodiumState?.(p.id, 'idle'); }
    }
    return;
  }
  const showVotes = st.phase === 'voting' || st.phase === 'locked' || st.phase === 'reveal';
  const by = { 0: [], 1: [], 2: [], 3: [], 4: [] };
  if (showVotes) for (const p of online) { const v = g.votes[p.id]; if (v && by[v.o]) by[v.o].push(p); }
  const chip = p => { const v = g.votes[p.id]; return imgThumb(p.av, `${p.name}${v && v.c ? ' · confirmó' : ' · eligió, falta confirmar'}`, 64, v && v.c ? 'ok' : 'pending'); };
  $$('.answer').forEach((b, i) => { $('.voters', b).innerHTML = by[i].map(chip).join(''); });
  $('#btn-walk .voters').innerHTML = by[4].map(chip).join('');
  if (!stage) return;
  for (const p of online) {
    const v = showVotes ? g.votes[p.id] : null;
    stage.setSign(p.id, v ? (v.o === 4 ? '🏳️' : LETTERS[v.o]) + (v.c ? ' ✓' : '') : null, colorOf(p.av));
    if (st.phase === 'voting') {
      stage.setAnim(p.id, v ? 'vote' : 'think');
      stage.setPodiumState?.(p.id, S.waitIds.includes(p.id) ? 'waiting' : v ? (v.c ? 'confirmed' : 'voted') : 'idle');
    } else if (st.phase === 'reveal' && g.result !== 'retry' && g.answer != null) {
      stage.setPodiumState?.(p.id, v && v.o === g.answer ? 'correct' : 'wrong');
    } else if (st.phase === 'reveal' && g.result === 'retry') {
      stage.setPodiumState?.(p.id, v && v.o === g.picked ? 'wrong' : 'idle');
    } else if (st.phase === 'intro') stage.setPodiumState?.(p.id, 'idle');
  }
}

function renderStatus(st) {
  const g = st.game;
  const online = st.players.filter(p => p.online);
  if (g.comp) {
    const C = g.comp, P = g.me;
    const inPlay = online.filter(p => C.p[p.id] && (!C.sd || C.sd.includes(p.id)));
    const ready = inPlay.filter(p => C.p[p.id].c).length;
    let text = '';
    switch (st.phase) {
      case 'intro': text = C.sd ? '⚔️ Muerte súbita: lee bien…' : '👀 Lee bien la pregunta…'; break;
      case 'voting':
        if (!g.playing) text = C.sd ? '⚔️ Muerte súbita entre los empatados' : 'Estás viendo la partida';
        else if (P.c) text = '🔒 Confirmaste. Esperando a los demás…';
        else if (P.o != null) text = `👆 Elegiste la ${LETTERS[P.o]}: tócala otra vez para confirmar`;
        else text = 'Toca una respuesta y luego confírmala con otro toque';
        text += ` · ${ready}/${inPlay.length} confirmados`;
        break;
      case 'locked': text = '🥁 Respuestas fijadas…'; break;
      case 'reveal': text = !P || !g.playing ? '' : { ok: '🎉 ¡Correcto!', bad: '😢 Incorrecto', timeout: '⏰ Sin tiempo' }[P.res] || ''; break;
      case 'over': text = '🏁 Fin de la partida'; break;
      default: break;
    }
    $('#status-line').textContent = text;
    return;
  }
  const solo = online.length === 1;
  const v = g.votes[me.id];
  let text = '';
  switch (st.phase) {
    case 'intro': text = '👀 Lean bien la pregunta…'; break;
    case 'voting': {
      const confirmed = online.filter(p => g.votes[p.id] && g.votes[p.id].c).length;
      if (v && v.c) text = solo ? '🔒 Confirmada' : '🔒 Confirmaste. Esperando al equipo…';
      else if (v) text = `👆 Elegiste ${v.o === 4 ? 'plantarse' : 'la ' + LETTERS[v.o]}: tócala otra vez para confirmar`;
      else text = solo ? 'Toca una respuesta y luego confírmala con otro toque' : 'Toca una respuesta y confírmala con otro toque · gana la mayoría';
      if (!solo) text += ` · ${confirmed}/${online.length} confirmados`;
      break;
    }
    case 'locked': text = '🥁 Respuesta fijada…'; break;
    case 'reveal': text = { ok: '🎉 ¡Correcto!', retry: '🍀 ¡Otra oportunidad!', bad: '😢 Incorrecto', timeout: '⏰ Sin tiempo' }[g.result] || ''; break;
    case 'over': text = '🏁 Fin de la partida'; break;
    default: break;
  }
  $('#status-line').textContent = text;
}

function renderOver(st) {
  const g = st.game;
  const o = g.outcome;
  if (!o) return;
  if (o.kind === 'comp') { renderCompOver(st); return; }
  const isHost = st.hostId === me.id;
  const inRoster = g.roster.some(p => p.id === me.id);
  // Estadísticas y desbloqueos (una vez por partida)
  if (S.recorded !== g.id && inRoster) {
    S.recorded = g.id;
    S.unlocks = recordGame({ level: o.level, len: g.len, prize: o.prize, won: o.kind === 'win', walked: o.kind === 'walk', correct: g.correct, teamSize: g.roster.length });
    if (!g.custom) sendDailyScore(o.prize, 'coop');
    addSeen(g.asked);
    if (S.unlocks.length) setTimeout(() => audio.sfx('unlock'), 1800);
  }
  const titles = {
    win: '¡SON MILLONARIOS!',
    walk: 'Se plantaron',
    lose: o.level === 0 ? '¡Fuera a la primera!' : '¡Casi!',
  };
  const sub = {
    win: 'Subieron toda la escalera. ¡Leyendas!',
    walk: 'Decisión inteligente: se llevan lo ganado.',
    lose: o.prize > 0 ? 'El punto seguro los salvó.' : 'Esta vez no hubo premio.',
  };
  const ans = g.q && g.answer != null && o.kind !== 'win' ? `<p class="over-sub">La respuesta correcta era la <b>${LETTERS[g.answer]}</b>: ${esc(g.q.opts[g.answer])}</p>` : '';
  const eligible = !g.custom && o.prize > 0;
  const key = g.id + (isHost ? 'h' : 'g');
  if (S.overShown === key) return;
  S.overShown = key;
  const ps = g.ps || {};
  const ranked = [...g.roster].sort((a, b) => ((ps[b.id] || {}).ok || 0) - ((ps[a.id] || {}).ok || 0));
  const medal = i => ['🥇', '🥈', '🥉'][i] || '🏅';
  const el = $('#over');
  el.innerHTML = `<div class="over-box card">
    <div class="ob-head"><div><p class="over-sub">${esc(sub[o.kind])}</p><h2 class="over-title">${titles[o.kind]}</h2></div><div class="over-prize">${fmtMoney(o.prize)}</div></div>
    <p class="over-sub">${esc(g.team || '')} · superaron ${o.level} de ${g.len} preguntas</p>
    ${ans}
    <div class="team-rank" aria-label="Aciertos de cada jugador">${ranked.map((p, i) => `<div class="tr-item ${p.id === me.id ? 'me' : ''}"><span class="tr-medal">${medal(i)}</span>${imgThumb(p.av, p.name, 64)}<span class="tr-name">${esc(p.name)}</span><span class="tr-ok">✓ ${(ps[p.id] || {}).ok || 0}</span></div>`).join('')}</div>
    ${awardsHtml(g.roster, ps)}
    <div class="unlocks">${S.recorded === g.id ? S.unlocks.map((u, i) => `<div class="unlock" style="animation-delay:${1.2 + i * 0.3}s">🎁 ¡Desbloqueaste ${esc(u.kind.toLowerCase())}: ${u.icon} ${esc(u.name)}!</div>`).join('') : ''}</div>
    <p class="fame-note" id="fame-note">${eligible ? '' : (g.custom ? 'Las partidas con preguntas personalizadas no entran al Salón de la fama.' : '')}</p>
    <div class="over-actions">
      ${REMATCH_BTNS(isHost)}
      <button class="btn" id="btn-over-leave">Salir</button>
      <button class="btn btn-small shop-cta-over" data-open="shop">🛍️ Tienda · <b class="shop-wallet">${fmtMoney(profile.wallet)}</b><span class="shop-badge hidden">0</span></button>
      <button class="btn btn-ghost btn-small" id="btn-report">⚑ Reportar la última pregunta</button>
    </div>
  </div>`;
  el.classList.remove('hidden');
  const again = $('#btn-again', el);
  if (again) again.addEventListener('click', () => act({ t: 'lobby' }));
  bindRematch(el);
  $('#btn-over-leave', el).addEventListener('click', () => leaveRoom(false));
  updateShopBadges();
  $('#btn-report', el).addEventListener('click', () => openReportModal(g.q));
  if (eligible) {
    setTimeout(async () => {
      const rank = await fameRank(o.prize).catch(() => null);
      const note = $('#fame-note');
      if (note && rank) note.textContent = `🏆 Puesto #${rank} en el Salón de la fama`;
    }, 2200);
  }
}

// Premios del final de la partida en equipo, calculados con las estadísticas de cada jugador.
function awardsHtml(roster, ps) {
  const list = [];
  const stat = p => ps[p.id] || { ok: 0, n: 0, ms: 0, lone: 0 };
  const team = roster.length >= 2;
  if (team) {
    const fast = roster.filter(p => stat(p).ok >= 2).map(p => ({ p, avg: stat(p).ms / stat(p).ok })).filter(x => x.avg > 0).sort((a, b) => a.avg - b.avg)[0];
    if (fast) list.push({ icon: '⚡', title: 'El más rápido', p: fast.p, txt: `acertaba en ${(fast.avg / 1000).toFixed(1)} s de media` });
    const hero = roster.map(p => ({ p, n: stat(p).lone || 0 })).sort((a, b) => b.n - a.n)[0];
    if (hero && hero.n > 0) list.push({ icon: '🦸', title: 'Salvó al equipo', p: hero.p, txt: `fue el único que acertó ${hero.n === 1 ? 'una vez' : hero.n + ' veces'}` });
  }
  for (const p of roster) {
    const s = stat(p);
    if (s.n >= 3 && s.ok === s.n) list.push({ icon: '🎯', title: 'Puntería perfecta', p, txt: `${s.ok} de ${s.n} sin fallar` });
  }
  if (!list.length) return '';
  return `<div class="awards">${list.slice(0, 4).map((a, i) => `<div class="award ${a.p.id === me.id ? 'me' : ''}" style="animation-delay:${0.8 + i * 0.25}s">
    <span class="aw-ico">${a.icon}</span><span class="aw-txt"><b>${a.title}</b><small>${esc(a.p.name)} · ${a.txt}</small></span></div>`).join('')}</div>`;
}

// Revancha en un toque (anfitrión) o volver a la sala para cambiar ajustes.
const REMATCH_BTNS = isHost => isHost
  ? '<button class="btn btn-go btn-big" id="btn-rematch">⚡ Revancha</button><button class="btn" id="btn-again">Cambiar ajustes</button>'
  : '<p class="muted" style="width:100%">Esperando a que el anfitrión pida la revancha…</p>';
function bindRematch(el) {
  const b = $('#btn-rematch', el);
  if (b) b.addEventListener('click', () => { b.disabled = true; audio.sfx('click'); act({ t: 'rematch' }); });
}

// Suma lo ganado al ranking del día. El nombre queda reservado para este dispositivo (y su IP).
function sendDailyScore(prize, mode) {
  if (!(prize > 0) || !me.name) return;
  submitScore(me.name, deviceId(), prize, mode).then(r => {
    if (r === 'ok') setTimeout(() => toast(`📅 Sumaste ${fmtMoney(prize)} al ranking de hoy.`, 3500), 2600);
    else if (r === 'taken') setTimeout(() => toast(`🏷️ El nombre «${me.name}» ya es de otra persona: esta partida no cuenta en el ranking. Cambia tu nombre para aparecer.`, 7000), 2600);
  });
}

function renderCompOver(st) {
  const g = st.game, o = g.outcome, rank = (g.comp && g.comp.rank) || [];
  const isHost = st.hostId === me.id;
  const mine = rank.find(r => r.id === me.id);
  if (S.recorded !== g.id && mine) {
    S.recorded = g.id;
    S.unlocks = recordGame({ level: mine.correct, len: g.len, prize: mine.score, won: mine.correct >= g.len, walked: false, correct: mine.correct, teamSize: g.roster.length });
    if (!g.custom) sendDailyScore(mine.score, 'comp');
    addSeen(g.asked);
    if (S.unlocks.length) setTimeout(() => audio.sfx('unlock'), 1800);
  }
  const key = g.id + (isHost ? 'h' : 'g');
  if (S.overShown === key) return;
  S.overShown = key;
  const winner = rank[0];
  const iWon = winner && winner.id === me.id;
  const secs = ms => (ms / 1000).toFixed(1) + ' s';
  const medal = i => ['🥇', '🥈', '🥉'][i] || `${i + 1}.º`;
  const el = $('#over');
  el.innerHTML = `<div class="over-box card">
    <p class="over-sub">⚔️ Modo competitivo${o.sdRounds ? ` · se definió en muerte súbita (${o.sdRounds} ronda${o.sdRounds > 1 ? 's' : ''})` : ''}</p>
    <h2 class="over-title">${iWon ? '¡GANASTE!' : `¡Ganó ${esc(winner ? winner.name : '')}!`}</h2>
    <div class="over-prize">${fmtMoney(winner ? winner.score : 0)}</div>
    <div class="comp-rank">${rank.map((r, i) => `<div class="cr-row ${r.id === me.id ? 'me' : ''}"><span class="cr-pos">${medal(i)}</span>${imgThumb(r.av, r.name, 64)}<span class="cr-name">${esc(r.name)}</span><span class="cr-info">${r.correct}/${g.len} aciertos · ${secs(r.timeMs)}</span><span class="cr-money">${fmtMoney(r.score)}</span></div>`).join('')}</div>
    <div class="unlocks">${S.recorded === g.id ? S.unlocks.map((u, i) => `<div class="unlock" style="animation-delay:${1.2 + i * 0.3}s">🎁 ¡Desbloqueaste ${esc(u.kind.toLowerCase())}: ${u.icon} ${esc(u.name)}!</div>`).join('') : ''}</div>
    <p class="fame-note">Las partidas competitivas no entran al Salón de la fama.</p>
    <div class="over-actions">
      ${REMATCH_BTNS(isHost)}
      <button class="btn" id="btn-over-leave">Salir</button>
      <button class="btn btn-small shop-cta-over" data-open="shop">🛍️ Tienda · <b class="shop-wallet">${fmtMoney(profile.wallet)}</b><span class="shop-badge hidden">0</span></button>
      <button class="btn btn-ghost btn-small" id="btn-report">⚑ Reportar la última pregunta</button>
    </div>
  </div>`;
  el.classList.remove('hidden');
  const again = $('#btn-again', el);
  if (again) again.addEventListener('click', () => act({ t: 'lobby' }));
  bindRematch(el);
  $('#btn-over-leave', el).addEventListener('click', () => leaveRoom(false));
  updateShopBadges();
  $('#btn-report', el).addEventListener('click', () => openReportModal(g.q));
}

function hostOver(st) {
  const g = st.game;
  const o = g.outcome;
  if (!o || g.comp || g.custom || o.prize <= 0) return;
  submitFame({
    team_name: (g.team || 'Equipo').slice(0, 32),
    players: g.roster.slice(0, 4).map(p => ({ n: String(p.name).slice(0, 16), c: p.av.color, e: p.av.eyes, m: p.av.mouth, h: p.av.hat })),
    level_reached: o.level, ladder_length: g.len, prize: o.prize, difficulty: st.settings.diff, won: o.kind === 'win',
  }).catch(e => console.warn('Salón de la fama:', e));
}

// ====================================================================
// chat de voz
// ====================================================================
function duckMusic(on) {
  const st = profile.settings;
  S.ducked = !!on;
  audio.setVolumes({ music: on ? st.music * 0.3 : st.music, sfx: on ? st.sfx * 0.75 : st.sfx });
}
// La voz necesita internet (Wi-Fi o datos móviles). Sin conexión no hay voz.
const isOffline = () => typeof navigator.onLine === 'boolean' && !navigator.onLine;

function micErrorText(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return '🎧 No diste permiso al micrófono: estás en la voz solo escuchando. Puedes activarlo desde el candado junto a la dirección de la página.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return '🎧 No encontramos un micrófono: estás en la voz solo escuchando.';
  return '🎧 No pudimos usar tu micrófono: estás solo escuchando. Si abriste el link desde WhatsApp o Instagram, ábrelo en Chrome o Safari.';
}
async function joinVoice() {
  if (!S.room || !voice || voice.on || S.voiceJoining) return;
  if (!Voice.supported()) { toast('Tu navegador no permite chat de voz. Usa Chrome, Edge, Firefox o Safari actualizados.', 5000); return; }
  if (isOffline()) { toast('📵 Sin conexión a internet no hay chat de voz. Conéctate a Wi-Fi o activa tus datos móviles.', 5500); renderVoice(); return; }
  audio.unlock();
  S.voiceJoining = true;
  renderVoice();
  const r = await voice.join({ fake: FAKE_MIC, listen: !!S.spec });
  S.voiceJoining = false;
  if (!S.room) { voice.leave(); return; }
  await S.room.setMeta({ voice: true, muted: r.listenOnly });
  duckMusic(true);
  audio.sfx('join');
  if (S.spec) toast('🎧 Estás escuchando el chat de voz como espectador.', 4000);
  else if (r.listenOnly) toast(micErrorText(r.error), 7000);
  else toast('🎙️ Estás en el chat de voz. Con audífonos se escucha mejor y sin eco.', 4000);
  renderVoice();
}
function leaveVoice() {
  if (!voice || !voice.on) return;
  voice.leave();
  if (S.room) S.room.setMeta({ voice: false, muted: false });
  duckMusic(false);
  closeVoicePanel();
  audio.sfx('leave');
  renderVoice();
}
function toggleMute() {
  if (!voice || !voice.on) return;
  if (voice.listenOnly) { toast('No tienes un micrófono activo: estás solo escuchando.'); return; }
  voice.setMuted(!voice.muted);
  if (S.room) S.room.setMeta({ muted: voice.muted });
  audio.sfx('click');
}
function onVoiceButton(e) {
  e.stopPropagation();
  if (!voice || !voice.on) { joinVoice(); openVoicePanel(); return; }
  const panel = $('#voice-panel');
  if (panel.classList.contains('hidden')) openVoicePanel(); else closeVoicePanel();
}
function openVoicePanel() { $('#voice-panel').classList.remove('hidden'); renderVoicePanel(); }
function closeVoicePanel() { $('#voice-panel').classList.add('hidden'); }
function voiceMembers() { return (S.room ? S.room.members : []).filter(m => m.voice); }

function renderVoice() {
  const on = !!(voice && voice.on);
  const silent = on && (voice.muted || voice.listenOnly);
  const n = voiceMembers().length;
  const hud = $('#btn-voice');
  const lob = $('#btn-voice-lobby');
  for (const b of [hud, lob]) { b.classList.toggle('v-on', on && !silent); b.classList.toggle('v-muted', silent); }
  hud.textContent = silent ? '🔇' : '🎙️';
  hud.title = !on ? 'Unirse al chat de voz' : silent ? 'Chat de voz (silenciado)' : 'Chat de voz (te escuchan)';
  lob.textContent = S.voiceJoining ? '🎙️ Conectando…'
    : !on && isOffline() ? '📵 Sin internet: no hay voz'
    : !on ? `🎙️ Unirse a la voz${n ? ` (${n} dentro)` : ''}`
    : voice.listenOnly ? '🎧 En la voz · solo escuchas'
    : voice.muted ? '🔇 En la voz · silenciado' : '🎙️ En la voz · te escuchan';
  $('#voice-unlock').classList.toggle('hidden', !(on && voice.needsGesture));
  const members = S.room ? S.room.members : [];
  for (const li of $$('#lobby-list .player[data-id]')) {
    const m = members.find(x => x.id === li.dataset.id);
    const ico = $('.v-ico', li);
    if (ico) { ico.textContent = m && m.voice ? (m.muted ? '🔇' : '🎙️') : ''; ico.title = m && m.voice ? 'En el chat de voz' : ''; }
    li.classList.toggle('speaking', on && voice.isSpeaking(li.dataset.id));
  }
  if (stage) for (const m of members) stage.setSpeaking?.(m.id, on && voice.isSpeaking(m.id));
  if (!$('#voice-panel').classList.contains('hidden')) renderVoicePanel();
}

function renderVoicePanel() {
  const panel = $('#voice-panel');
  if (!voice) return;
  const on = voice.on;
  const stTxt = { connecting: 'conectando…', reconnecting: 'reconectando…', failed: 'sin conexión', connected: '', closed: '' };
  const rows = voiceMembers().map(m => {
    const isMe = m.id === me.id;
    const st = !on || isMe ? '' : stTxt[voice.peerState(m.id) || 'connecting'];
    const pm = voice.peerMuted(m.id);
    return `<li class="vp-row ${on && voice.isSpeaking(m.id) ? 'speaking' : ''}">${imgThumb(m.av, m.name, 64)}
      <span class="vp-name">${esc(m.name)}${isMe ? ' (tú)' : ''}<small>${m.muted ? '🔇 silenciado' : '🎙️ micrófono abierto'}${st ? ' · ' + st : ''}</small></span>
      <span class="vp-meter"><i data-mid="${esc(m.id)}"></i></span>
      ${isMe || !on ? '<span></span>' : `<button type="button" class="icon-btn small" data-pmute="${esc(m.id)}" title="${pm ? 'Volver a escucharle' : 'Silenciar solo para mí'}">${pm ? '🔈' : '🔊'}</button>`}</li>`;
  }).join('');
  const failed = on && [...voice.peers.values()].some(x => x.state === 'failed');
  panel.innerHTML = `<div class="vp-head"><b>🎙️ Chat de voz</b><button type="button" class="icon-btn small" data-vact="close" aria-label="Cerrar">✕</button></div>
    ${on ? '' : '<p class="muted small">Habla con tu equipo mientras juegan. Funciona entre PC y celular.</p>'}
    <ul class="vp-list">${rows || '<li class="muted small">Todavía no hay nadie en la voz.</li>'}</ul>
    ${isOffline() ? '<p class="vp-warn">📵 Sin conexión a internet: no hay chat de voz.</p>' : ''}
    ${failed ? '<p class="vp-warn">⚠️ No pudimos conectar con alguien. Revisen su conexión y vuelvan a entrar a la voz.</p>' : ''}
    <p class="vp-net">📶 La voz necesita internet: funciona con Wi-Fi o con datos móviles. Sin conexión no hay voz.</p>
    <div class="vp-actions">${on
      ? `<button type="button" class="btn btn-small" data-vact="mute">${voice.listenOnly ? '🎧 Solo escuchas' : voice.muted ? '🎙️ Activar micrófono' : '🔇 Silenciarme'}</button><button type="button" class="btn btn-small btn-ghost" data-vact="leave">Salir de la voz</button>`
      : `<button type="button" class="btn btn-small btn-go" data-vact="join">${S.voiceJoining ? 'Conectando…' : '🎙️ Unirme'}</button>`}</div>
    ${on ? '<p class="muted small vp-tip">Atajo: tecla M para silenciarte. 🎧 Con audífonos no hay eco.</p>' : ''}`;
  updateVoiceMeters();
}
function updateVoiceMeters() {
  if (!voice || !voice.on) return;
  for (const i of $$('#voice-panel [data-mid]')) {
    const id = i.dataset.mid;
    const muted = id === me.id ? voice.muted : false;
    i.style.width = muted ? '0%' : Math.min(100, Math.round(voice.level(id) * 900)) + '%';
  }
}
function initVoiceUI() {
  $('#btn-voice').addEventListener('click', onVoiceButton);
  $('#btn-voice-lobby').addEventListener('click', onVoiceButton);
  $('#voice-panel').addEventListener('click', e => {
    e.stopPropagation();
    const a = e.target.closest('[data-vact]');
    const pm = e.target.closest('[data-pmute]');
    if (a) {
      const k = a.dataset.vact;
      if (k === 'close') closeVoicePanel();
      else if (k === 'mute') toggleMute();
      else if (k === 'leave') leaveVoice();
      else if (k === 'join') joinVoice();
    } else if (pm && voice) voice.setPeerMuted(pm.dataset.pmute, !voice.peerMuted(pm.dataset.pmute));
  });
  document.addEventListener('click', e => {
    const panel = $('#voice-panel');
    if (!panel.classList.contains('hidden') && !e.target.closest('#voice-panel') && !e.target.closest('#btn-voice') && !e.target.closest('#btn-voice-lobby')) closeVoicePanel();
  });
  $('#voice-unlock').addEventListener('click', () => { if (voice) voice.resumeAudio(); });
  window.addEventListener('offline', () => {
    if (voice && voice.on) toast('📵 Se perdió la conexión a internet: el chat de voz se cortó.', 5000);
    renderVoice();
  });
  window.addEventListener('online', () => {
    if (voice && voice.on) toast('📶 Volvió la conexión. Si no escuchas a los demás, sal y vuelve a entrar a la voz.', 5500);
    renderVoice();
  });
  window.addEventListener('pointerdown', () => { if (voice && voice.needsGesture) voice.resumeAudio(); });
  document.addEventListener('keydown', e => {
    if (e.key.toLowerCase() !== 'm' || !voice || !voice.on) return;
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement && document.activeElement.tagName)) return;
    toggleMute();
  });
  setInterval(() => { if (!$('#voice-panel').classList.contains('hidden')) updateVoiceMeters(); }, 150);
}

// ---- Frases rápidas: globo sobre el avatar + línea en el chat ----
function showSay(player, text) {
  if (stage) stage.say?.(player.id, text, colorOf(player.av));
  addChat({ name: player.name, c: player.av.color, text: '🗨️ ' + text });
  audio.sfx('chat');
}
function sendSay(k) {
  const text = QUICK_PHRASES[k];
  if (!text || !S.room || !S.state) return;
  const now = Date.now();
  if (now - S.lastSay < 1200) return;
  S.lastSay = now;
  S.room.send('say', { k });
  const mine = S.state.players.find(x => x.id === me.id) || { id: me.id, name: me.name, av: me.av };
  showSay(mine, text);
}
function initPhrases() {
  const panel = $('#phrases');
  panel.innerHTML = QUICK_PHRASES.map((t, k) => `<button type="button" class="chip" data-k="${k}" role="menuitem">${esc(t)}</button>`).join('');
  panel.addEventListener('click', e => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    sendSay(Number(b.dataset.k));
    panel.classList.add('hidden');
  });
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'say-btn';
  btn.title = 'Frases rápidas';
  btn.setAttribute('aria-label', 'Frases rápidas');
  btn.textContent = '🗨️';
  $('#reactions').prepend(btn);
  btn.addEventListener('click', e => { e.stopPropagation(); panel.classList.toggle('hidden'); });
  document.addEventListener('click', e => {
    if (!panel.classList.contains('hidden') && !e.target.closest('#phrases') && !e.target.closest('.say-btn')) panel.classList.add('hidden');
  });
}

// ---- «Todos esperan a…»: cuando la mayoría ya confirmó y falta alguien ----
const WAIT_DELAY = 2500;
function pendingConfirm(st) {
  const g = st && st.game;
  if (!g || st.phase !== 'voting') return [];
  const online = st.players.filter(p => p.online);
  let all, isDone;
  if (g.comp) {
    const C = g.comp;
    all = online.filter(p => C.p[p.id] && (!C.sd || C.sd.includes(p.id)));
    isDone = p => C.p[p.id].c;
  } else {
    all = online;
    isDone = p => !!(g.votes[p.id] && g.votes[p.id].c);
  }
  const done = all.filter(isDone).length;
  if (all.length < 2 || done === 0 || done === all.length) return [];
  return all.filter(p => !isDone(p));
}
function updateWaiting(now) {
  if (S.screen !== 'game') { if (S.waitKey) { S.waitKey = ''; clearWaiting(); } return; }
  const pending = pendingConfirm(S.state);
  const key = pending.map(p => p.id).join(',');
  if (key !== S.waitKey) {
    const wasShown = S.waitShown;
    S.waitKey = key;
    S.waitShown = false;
    if (!key) { S.waitSince = 0; clearWaiting(); return; }
    // si ya se mostraba y alguien confirmó, se actualiza al instante
    S.waitSince = wasShown ? now - WAIT_DELAY : now;
  }
  if (key && !S.waitShown && now - S.waitSince >= WAIT_DELAY) { S.waitShown = true; showWaiting(pending); }
}
function showWaiting(pending) {
  S.waitIds = pending.map(p => p.id);
  const meWaiting = S.waitIds.includes(me.id);
  const others = pending.filter(p => p.id !== me.id).map(p => p.name);
  const list = n => n.length > 1 ? n.slice(0, -1).join(', ') + ' y ' + n[n.length - 1] : n[0];
  const text = meWaiting
    ? (others.length ? `⏳ Faltan tú y ${list(others)}: ¡confirmen!` : '⏳ ¡Todos te esperan! Toca otra vez tu respuesta para confirmar')
    : (pending.length === 1 ? `⏳ ¡Todos esperan a ${pending[0].name}!` : `⏳ Esperando a ${list(pending.map(p => p.name))}`);
  const el = $('#wait-banner');
  el.textContent = text;
  el.classList.toggle('me', meWaiting);
  el.classList.remove('hidden');
  if (meWaiting) { audio.sfx('tick'); try { navigator.vibrate && navigator.vibrate(140); } catch { /* sin vibración */ } }
  if (stage) stage.focus?.(pending.length === 1 ? pending[0].id : null);
  if (S.state && S.state.game) renderVotes(viewOf(S.state));
}
function clearWaiting() {
  const had = S.waitIds.length;
  S.waitIds = [];
  $('#wait-banner').classList.add('hidden');
  if (stage && had) stage.focus?.(null);
  if (had && S.state && S.state.game && S.screen === 'game') renderVotes(viewOf(S.state));
}

// Reloj de la pregunta.
function timerLoop() {
  if (S.screen === 'game' && S.state && S.state.game) {
    const now = performance.now();
    const ph = S.state.phase;
    const num = $('#timer-num');
    const bar = $('#timer-bar');
    const timer = $('#timer');
    if (ph === 'voting' && S.deadline) {
      const left = Math.max(0, S.deadline - now);
      const secs = Math.ceil(left / 1000);
      num.textContent = secs;
      bar.style.strokeDashoffset = String(276.46 * (1 - left / Math.max(1, S.total)));
      timer.classList.toggle('warn', secs <= 10 && secs > 5);
      timer.classList.toggle('danger', secs <= 5);
      if (secs <= 5 && secs > 0 && secs !== S.lastTick) { S.lastTick = secs; audio.sfx('tick'); }
    } else {
      num.textContent = ph === 'voting' ? '∞' : ph === 'intro' ? '…' : '·';
      bar.style.strokeDashoffset = '0';
      timer.classList.remove('warn', 'danger');
      S.lastTick = -1;
    }
  }
  requestAnimationFrame(timerLoop);
}

function initGameUI() {
  $('#answers').addEventListener('click', e => {
    const b = e.target.closest('.answer');
    if (!b || b.disabled) return;
    audio.sfx('vote');
    act({ t: 'vote', o: Number(b.dataset.i) });
  });
  $('#btn-walk').addEventListener('click', () => { audio.sfx('vote'); act({ t: 'vote', o: 4 }); });
  $('#lifelines').addEventListener('click', e => {
    const b = e.target.closest('.life');
    if (!b || b.disabled) return;
    act({ t: 'life', role: b.dataset.role });
  });
  $('#btn-ladder').addEventListener('click', () => $('#ladder').classList.toggle('open'));
  $('#btn-exit').addEventListener('click', () => {
    openModal(`<h2>¿Salir de la partida?</h2><p>Tu equipo seguirá jugando sin ti.</p>
      <div class="over-actions"><button class="btn" id="m-stay">Quedarme</button><button class="btn btn-alt" id="m-go">Salir</button></div>`, box => {
      $('#m-stay', box).onclick = closeModal;
      $('#m-go', box).onclick = () => { closeModal(); leaveRoom(false); };
    });
  });
  $('#reactions').innerHTML = REACTIONS.map(e => `<button type="button" data-e="${e}" aria-label="Reacción ${e}">${e}</button>`).join('');
  $('#reactions').addEventListener('click', e => {
    const b = e.target.closest('button[data-e]');
    if (!b || !S.room) return;
    const now = Date.now();
    if (now - S.lastReact < 500) return;
    S.lastReact = now;
    S.room.send('react', { e: b.dataset.e });
    if (stage) stage.react(me.id, b.dataset.e);
    audio.sfx('react');
  });
  document.addEventListener('keydown', e => {
    if (S.screen !== 'game' || !S.state || S.state.phase !== 'voting') return;
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement && document.activeElement.tagName)) return;
    const map = { 1: 0, 2: 1, 3: 2, 4: 3, a: 0, b: 1, c: 2, d: 3 };
    const k = e.key.toLowerCase();
    if (k in map) { const b = $$('.answer')[map[k]]; if (b && !b.disabled) b.click(); }
  });
  bindSettings($('#settings-form'));
  $('#btn-leave').addEventListener('click', () => leaveRoom(false));
  $('#btn-start').addEventListener('click', () => act({ t: 'start' }));
  $('#btn-copy').addEventListener('click', async () => {
    const url = inviteUrl(S.room.code);
    try { await navigator.clipboard.writeText(url); toast('🔗 Link copiado. ¡Compártelo con tus amigos!'); } catch { prompt('Copia este link:', url); }
  });
  $('#btn-copy-spec').addEventListener('click', async () => {
    const url = inviteUrl(S.room.code).replace('?sala=', '?ver=');
    try { await navigator.clipboard.writeText(url); toast('👀 Link de espectador copiado: quien lo abra mira y escucha, pero no juega ni habla.', 4500); } catch { prompt('Copia este link:', url); }
  });
  $('#lobby-list').addEventListener('click', e => {
    const b = e.target.closest('[data-kick]');
    if (b) act({ t: 'kick', id: b.dataset.kick });
  });
  $('#role-picker').addEventListener('click', e => {
    const b = e.target.closest('.role');
    if (!b || b.disabled) return;
    audio.sfx('click');
    act({ t: 'role', role: b.dataset.role });
  });
  const qa = $('#qa');
  new ResizeObserver(() => { document.body.style.setProperty('--qa-h', qa.offsetHeight + 'px'); updateFraming(); }).observe(qa);
  window.addEventListener('resize', updateFraming);
  requestAnimationFrame(timerLoop);
}

// Ajusta el encuadre 3D para que los podios queden en la zona libre de la interfaz.
function updateFraming() {
  if (!stage) return;
  const w = window.innerWidth, h = window.innerHeight;
  if (S.screen === 'home') {
    if (w >= 1000) stage.setFraming(0.15, -0.07); else stage.setFraming(0, 0);
  } else if (S.screen === 'lobby') {
    stage.setFraming(0, 0);
  } else {
    const top = 84;
    const ob = S.state && S.state.phase === 'over' ? $('#over:not(.hidden) .over-box') : null;
    let bottom = ob ? ob.getBoundingClientRect().top : $('#qa').getBoundingClientRect().top;
    if (!ob && w < 1100) { const l = $('#lifelines').getBoundingClientRect(); if (l.height) bottom = Math.min(bottom, l.top); }
    const center = (top + bottom) / 2;
    stage.setFraming(0, Math.max(0, Math.min(0.42, (h / 2 - center) / h)));
  }
}

// ====================================================================
// chat
// ====================================================================
function initChat() {
  $('#chat-form').addEventListener('submit', e => {
    e.preventDefault();
    const input = $('#chat-input');
    const text = input.value.trim().slice(0, 140);
    if (!text || !S.room) return;
    const now = Date.now();
    if (now - S.lastChat < 700) { toast('Más despacio 🙂', 1200); return; }
    S.lastChat = now;
    const msg = { name: me.name, c: me.av.color, text };
    S.room.send('chat', msg);
    addChat(msg);
    input.value = '';
  });
  const btn = document.createElement('button');
  btn.className = 'icon-btn';
  btn.id = 'btn-chat';
  btn.title = 'Chat';
  btn.setAttribute('aria-label', 'Abrir chat');
  btn.textContent = '💬';
  $('.hud-right').insertBefore(btn, $('#btn-ladder'));
  btn.addEventListener('click', () => {
    const c = $('#chat-slot-game');
    c.classList.toggle('open');
    btn.classList.remove('unread');
    if (c.classList.contains('open')) $('#chat-input').focus();
  });
}
function clearChat() { $('#chat-log').innerHTML = ''; }
function initLobbyChatButton() {
  const btn = $('#btn-chat-lobby');
  btn.addEventListener('click', () => {
    const c = $('#chat-slot-lobby');
    c.classList.toggle('open');
    btn.classList.remove('unread');
    if (c.classList.contains('open')) $('#chat-input').focus();
  });
}
function pushChatLi(li) {
  const log = $('#chat-log');
  log.appendChild(li);
  while (log.children.length > 120) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
  if (S.screen === 'game' && !$('#chat-slot-game').classList.contains('open')) $('#btn-chat')?.classList.add('unread');
  if (S.screen === 'lobby' && !$('#chat-slot-lobby').classList.contains('open')) $('#btn-chat-lobby')?.classList.add('unread');
}
function addChat(m) {
  const li = document.createElement('li');
  const col = AVATAR.colors[(m.c | 0) % AVATAR.colors.length];
  li.innerHTML = `<b style="color:${col}">${esc(String(m.name || '').slice(0, 16))}:</b> ${esc(String(m.text || '').slice(0, 140))}`;
  pushChatLi(li);
}
function addSys(text, cls = '') {
  const li = document.createElement('li');
  li.className = 'sys ' + cls;
  li.textContent = text;
  pushChatLi(li);
}

// ====================================================================
// modales
// ====================================================================
function openModal(html, onMount) {
  $('#modal-body').innerHTML = html;
  $('#modal').classList.remove('hidden');
  if (onMount) onMount($('#modal-body'));
}
function closeModal() { $('#modal').classList.add('hidden'); $('#modal-body').innerHTML = ''; }

function initModals() {
  $('#modal-close').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-open]');
    if (!b) return;
    audio.unlock();
    audio.sfx('click');
    ({ howto: openHowto, fame: openFame, collection: openCollection, settings: openSettings, shop: openShop })[b.dataset.open]?.();
  });
}

function openHowto() {
  openModal(`<h2>❓ Cómo se juega</h2>
    <p><b>El Gran Millón</b> es un concurso de preguntas en equipo. Hasta 4 amigos suben juntos una escalera de 10, 15 o 20 preguntas, cada una más difícil, hasta el premio mayor de <b>$1,000,000</b>.</p>
    <h3>Responder</h3>
    <ul>
      <li>Cada pregunta trae 4 opciones (A, B, C, D). Todos votan y <b>gana la mayoría</b>.</li>
      <li>Si hay empate, gana la opción que llegó primero a ese número de votos.</li>
      <li><b>Doble toque:</b> el primer toque elige tu respuesta y el segundo la confirma. Cuando todos confirman, se fija la respuesta del equipo. Si se acaba el tiempo, cuentan los votos que haya.</li>
      <li>También pueden votar <b>🏳️ Plantarse</b> para llevarse lo ganado hasta ahora.</li>
      <li>Atajos: teclas 1-4 o A-D.</li>
    </ul>
    <h3>Chat de voz 🎙️</h3>
    <p>En la sala o durante la partida toca 🎙️ para hablar con tu equipo, desde PC o celular. Toca otra vez para silenciarte o salir (atajo: tecla M). Con audífonos se escucha mejor y sin eco.</p>
    <p class="muted">📶 La voz necesita internet: funciona con Wi-Fi o con datos móviles. Sin conexión no hay voz.</p>
    <h3>Puntos seguros 🛡️</h3>
    <p>Si fallan, se llevan el premio del último punto seguro que hayan pasado. En «Todo o nada» no hay red.</p>
    <h3>Roles y comodines</h3>
    <ul>${Object.values(ROLES).map(r => `<li>${r.icon} <b>${r.name}</b> · ${r.power}: ${r.desc}${r.unlock ? ` <i class="muted">(se desbloquea: ${r.unlock.text})</i>` : ''}</li>`).join('')}</ul>
    <p class="muted">Cada jugador tiene un solo comodín: el de su rol, y solo él puede usarlo, una vez por partida. Si no eliges rol, te toca uno al azar.</p>
    <h3>Desbloqueos 🎁</h3>
    <p>Jugando desbloqueas estilos visuales, sombreros y roles. Si eres el anfitrión, tus amigos ven la partida con el estilo que tú elijas.</p>`);
}

async function openFame() {
  const render = async (kind) => {
    const list = $('#fame-list');
    if (!list) return;
    list.innerHTML = '<li class="muted">Cargando…</li>';
    if (['day', 'week', '3m', 'all'].includes(kind)) {
      const sub = { day: 'Dinero ganado hoy (se reinicia a medianoche, hora de México)', week: 'Semana pasada, de lunes a domingo', '3m': 'Últimos 3 meses', all: 'Desde siempre' }[kind];
      try {
        const rows = await fetchLeaderboard(kind, 10);
        list.innerHTML = `<li class="muted small">${sub}. Cuenta lo que gana cada jugador en cualquier partida (sin preguntas personalizadas).</li>` + (rows.length
          ? rows.map((r, i) => `<li class="${r.name.toLowerCase() === String(me.name).toLowerCase() ? 'me' : ''}"><span class="rank">${i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</span>
            <span class="tm"><b>${esc(r.name)}</b><small>${r.games} partida${r.games == 1 ? '' : 's'}</small></span><span class="pz">${fmtMoney(r.total)}</span></li>`).join('')
          : '<li class="muted">Todavía nadie ha ganado dinero en este periodo. ¡Sé el primero!</li>');
      } catch { list.innerHTML = '<li class="muted">No se pudo cargar el ranking. Inténtalo más tarde.</li>'; }
      return;
    }
    try {
      const rows = await fetchFame(kind);
      if (!rows.length) { list.innerHTML = '<li class="muted">Todavía no hay equipos. ¡Sé el primero!</li>'; return; }
      list.innerHTML = rows.map((r, i) => {
        const dots = (Array.isArray(r.players) ? r.players : []).map(p => `<i style="background:${AVATAR.colors[(p.c | 0) % 12]}" title="${esc(p.n)}"></i>`).join('');
        const date = new Date(r.created_at).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
        return `<li><span class="rank">${kind === 'top' ? (i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1) : '•'}</span>
          <span class="tm"><b>${esc(r.team_name)} <span class="dots">${dots}</span></b>
          <small>${(Array.isArray(r.players) ? r.players : []).map(p => esc(p.n)).join(', ')} · pregunta ${r.level_reached}/${r.ladder_length} · ${esc(DIFFICULTIES.find(d => d.id === r.difficulty)?.name || '')} · ${date}</small></span>
          <span class="pz">${r.won ? '👑 ' : ''}${fmtMoney(r.prize)}</span></li>`;
      }).join('');
    } catch (e) {
      list.innerHTML = '<li class="muted">No se pudo cargar el ranking. Inténtalo más tarde.</li>';
    }
  };
  openModal(`<h2>🏆 Salón de la fama</h2>
    <div class="tabs seg fame-tabs"><button class="on" data-k="day">📅 Hoy</button><button data-k="week">Semana pasada</button><button data-k="3m">3 meses</button><button data-k="all">Global</button><button data-k="top">👥 Equipos</button><button data-k="recent">Recientes</button></div>
    <ul class="fame-list" id="fame-list"></ul>`, box => {
    box.querySelector('.tabs').addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      $$('.tabs button', box).forEach(x => x.classList.toggle('on', x === b));
      render(b.dataset.k);
    });
  });
  render('day');
}

// ---- Tienda: mascotas, sombreros y accesorios ----------------------------
let shopTab = 'pet';
function shopItemsHtml(kind) {
  const K = SHOP_KINDS.find(k => k.kind === kind);
  const list = AVATAR[K.list], names = AVATAR[K.names];
  return list.map((id, i) => [id, i]).filter(([id]) => SHOP[kind][id]).sort((a, b) => SHOP[kind][a[0]] - SHOP[kind][b[0]]).map(([id, i]) => {
    const owned = isOwned(kind, i);
    const price = SHOP[kind][id];
    const lock = kind === 'hat' && HAT_UNLOCKS[id];
    const on = (profile.avatar[kind] | 0) === i;
    const status = on ? '✓ Puesto' : owned ? 'Tuyo · toca para usar' : `${fmtMoney(price)}${lock ? ` <i>o ${esc(lock.text.toLowerCase())}</i>` : ''}`;
    const can = owned || profile.wallet >= price;
    const preview = { ...profile.avatar, [kind]: i };
    return `<button class="shop-item ${owned ? 'owned' : ''} ${on ? 'on' : ''} ${can ? '' : 'poor'}" data-item="${kind}:${i}">
      <img src="${thumb(preview, 128, true)}" alt="" style="border-color:${colorOf(preview)}"><b>${esc(names[i])}</b><small>${status}</small></button>`;
  }).join('');
}
function shopNewCount() {
  // Cuántas cosas que aún no tienes ya puedes comprar con tu monedero.
  let n = 0;
  for (const K of SHOP_KINDS) AVATAR[K.list].forEach((id, i) => { const p = SHOP[K.kind][id]; if (p && !isOwned(K.kind, i) && profile.wallet >= p) n++; });
  return n;
}
function updateShopBadges() {
  const n = shopNewCount();
  for (const el of $$('.shop-wallet')) el.textContent = fmtMoney(profile.wallet);
  for (const el of $$('.shop-badge')) { el.textContent = n; el.classList.toggle('hidden', !n); }
}
function openShop(tab) {
  if (tab) shopTab = tab;
  openModal(`<h2>🛍️ Tienda <span class="wallet">Monedero: <b class="shop-wallet">${fmtMoney(profile.wallet)}</b></span></h2>
    <p class="muted small">Gana dinero en las partidas y gástalo aquí. Toca algo tuyo para ponértelo o quitártelo.</p>
    <div class="tabs seg shop-tabs">${SHOP_KINDS.map(K => `<button data-tab="${K.kind}" class="${K.kind === shopTab ? 'on' : ''}">${K.icon} ${K.label}</button>`).join('')}</div>
    <div class="shop" id="shop-grid">${shopItemsHtml(shopTab)}</div>`, box => {
    box.querySelector('.shop-tabs').addEventListener('click', e => {
      const b = e.target.closest('[data-tab]');
      if (!b) return;
      shopTab = b.dataset.tab;
      $$('.shop-tabs button', box).forEach(x => x.classList.toggle('on', x === b));
      $('#shop-grid', box).innerHTML = shopItemsHtml(shopTab);
    });
    $('#shop-grid', box).addEventListener('click', e => {
      const b = e.target.closest('[data-item]');
      if (!b) return;
      const [kind, idx] = b.dataset.item.split(':');
      const i = Number(idx);
      const K = SHOP_KINDS.find(k => k.kind === kind);
      const id = AVATAR[K.list][i], name = AVATAR[K.names][i];
      const owned = isOwned(kind, i);
      if (!owned) {
        const price = SHOP[kind][id];
        if (profile.wallet < price) { toast(`Te faltan ${fmtMoney(price - profile.wallet)} para comprarlo. ¡Sigue jugando!`); audio.sfx('wrong'); return; }
        if (!buyItem(kind, id)) return;
        audio.sfx('coin');
        toast(`🛍️ ¡Compraste ${name}!`);
      }
      profile.avatar[kind] = (profile.avatar[kind] | 0) === i && owned ? 0 : i; // tocar lo que traes puesto te lo quita
      me.av = { ...profile.avatar };
      saveProfile();
      if (S.room) S.room.me.av = me.av;
      $('#shop-grid', box).innerHTML = shopItemsHtml(shopTab);
      updateShopBadges();
      if (S.screen === 'home') { setHomePlayers(); syncAvatarLabels(kind); }
    });
  });
}

function openCollection() {
  const s = profile.stats;
  const stat = (v, l) => `<div class="stat"><b>${v}</b>${l}</div>`;
  openModal(`<h2>🎁 Colección</h2>
    <div class="stats">
      ${stat(s.games, 'partidas')}${stat(s.wins, 'millones ganados')}${stat(s.correct, 'aciertos')}
      ${stat(s.bestLevel, 'mejor escalón')}${stat(fmtMoney(s.total), 'ganado en total')}${stat(s.teamGames, 'en equipo')}
    </div>
    <p><button class="btn btn-go" id="col-shop">🛍️ Ir a la tienda · ${fmtMoney(profile.wallet)}</button></p>
    <h3>Estilos visuales <span class="muted small">· toca uno para usarlo cuando seas anfitrión</span></h3>
    <div class="grid-unlock" id="col-themes">${Object.entries(THEMES).map(([id, t]) => {
      const ok = isThemeUnlocked(id);
      return `<button class="unl ${ok ? '' : 'locked'} ${profile.theme === id ? 'on' : ''}" data-theme="${id}" ${ok ? '' : 'disabled'}><b>${t.icon} ${t.name}</b><small>${ok ? t.desc : '🔒 ' + t.unlock.text}</small></button>`;
    }).join('')}</div>
    <h3>Roles</h3>
    <div class="grid-unlock">${Object.values(ROLES).map(r => {
      const ok = !r.unlock || r.unlock.test(profile);
      return `<div class="unl ${ok ? '' : 'locked'}"><b>${r.icon} ${r.name}</b><small>${ok ? r.power + ': ' + r.desc : '🔒 ' + r.unlock.text}</small></div>`;
    }).join('')}</div>`, box => {
    $('#col-shop', box).addEventListener('click', () => { closeModal(); openShop(); });
    $('#col-themes', box).addEventListener('click', e => {
      const b = e.target.closest('[data-theme]');
      if (!b || b.disabled) return;
      profile.theme = b.dataset.theme;
      saveProfile();
      $$('#col-themes .unl', box).forEach(x => x.classList.toggle('on', x === b));
      if (S.screen === 'home') { document.body.dataset.theme = profile.theme; stage && stage.setTheme(profile.theme); setHomePlayers(); }
      audio.sfx('whoosh');
    });
  });
}

function openSettings() {
  const st = profile.settings;
  openModal(`<h2>⚙️ Ajustes</h2>
    <label class="set-row">🎵 Música <input type="range" class="range" id="s-music" min="0" max="1" step="0.05" value="${st.music}"></label>
    <label class="set-row">🔊 Efectos <input type="range" class="range" id="s-sfx" min="0" max="1" step="0.05" value="${st.sfx}"></label>
    <div class="set-row">🖥️ Calidad gráfica
      <div class="seg" id="s-quality">${[['auto', 'Automática'], ['alta', 'Alta'], ['media', 'Media'], ['baja', 'Baja']].map(([v, l]) => `<button data-v="${v}" class="${st.quality === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <small class="muted">Si el juego va lento en tu celular, usa Baja.</small>
    </div>
    <label class="set-row" style="grid-template-columns:auto 1fr;align-items:center;display:grid;gap:8px"><input type="checkbox" id="s-motion" ${st.reduceMotion ? 'checked' : ''}> Reducir animaciones y destellos</label>`, box => {
    const save = () => { saveProfile(); duckMusic(!!S.ducked); };
    $('#s-music', box).addEventListener('input', e => { st.music = Number(e.target.value); save(); });
    $('#s-sfx', box).addEventListener('input', e => { st.sfx = Number(e.target.value); save(); });
    $('#s-sfx', box).addEventListener('change', () => audio.sfx('coin'));
    $('#s-quality', box).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      st.quality = b.dataset.v; save();
      $$('#s-quality button', box).forEach(x => x.classList.toggle('on', x === b));
      if (stage) { stage.setQuality(st.quality); if (S.state) stage.setPlayers(S.state.players.filter(p => p.online)); else setHomePlayers(); }
    });
    $('#s-motion', box).addEventListener('change', e => {
      st.reduceMotion = e.target.checked; save();
      document.body.classList.toggle('reduce-motion', st.reduceMotion);
      if (stage) stage.reduceMotion = st.reduceMotion;
    });
  });
}

function openCustomModal() {
  const example = '# Una pregunta por línea: Pregunta | Correcta | Incorrecta | Incorrecta | Incorrecta | dificultad (1-5, opcional)\n¿Quién llega siempre tarde al grupo? | Carlos | Ana | Luis | Sofía | 1\n¿En qué ciudad fue nuestro primer viaje juntos? | Cusco | Lima | Arequipa | Puno | 2';
  openModal(`<h2>✏️ Preguntas personalizadas</h2>
    <p class="muted">Escribe una pregunta por línea separando con <b>|</b>: pregunta, respuesta correcta, tres incorrectas y, opcional, la dificultad del 1 al 5. Máximo ${CUSTOM_MAX}.</p>
    <textarea class="input" id="c-text" placeholder="${esc(example)}" spellcheck="false">${esc(S.custom.text)}</textarea>
    <p class="muted small" id="c-count"></p>
    <div class="errors" id="c-errors"></div>
    <div class="over-actions"><button class="btn" id="c-clear">Borrar todo</button><button class="btn btn-go" id="c-save">Guardar</button></div>`, box => {
    const ta = $('#c-text', box);
    const check = () => {
      const { list, errors } = parseCustom(ta.value);
      $('#c-count', box).textContent = `${list.length} pregunta(s) válida(s).`;
      $('#c-errors', box).innerHTML = errors.slice(0, 8).map(esc).join('<br>');
      return list;
    };
    ta.addEventListener('input', check);
    check();
    $('#c-clear', box).onclick = () => { ta.value = ''; check(); };
    $('#c-save', box).onclick = () => {
      const list = check();
      S.custom = { text: ta.value.slice(0, 30000), list };
      if (S.engine) S.engine.setCustom(S.custom);
      if (S.room) S.room.send('custom', S.custom);
      if (list.length && S.state && S.state.settings.customMode === 'off') act({ t: 'settings', patch: { customMode: 'mix' } });
      closeModal();
      toast(list.length ? `✏️ ${list.length} pregunta(s) personalizada(s) listas.` : 'Preguntas personalizadas borradas.');
    };
  });
}

function openReportModal(q) {
  if (!q) return;
  if (q.custom) { toast('Las preguntas personalizadas las escribió el anfitrión: no se reportan.'); return; }
  const reasons = [['incorrecta', 'La respuesta es incorrecta'], ['confusa', 'Está confusa o tiene dos respuestas válidas'], ['repetida', 'Me salió repetida'], ['ofensiva', 'Es ofensiva'], ['otra', 'Otro motivo']];
  openModal(`<h2>⚑ Reportar pregunta</h2>
    <p><b>${esc(q.text)}</b></p>
    <div class="seg" id="r-reason">${reasons.map(([v, l], i) => `<button data-v="${v}" class="${i === 0 ? 'on' : ''}">${l}</button>`).join('')}</div>
    <p><textarea class="input" id="r-note" maxlength="300" placeholder="Cuéntanos qué está mal (opcional)" style="min-height:80px;font-family:inherit"></textarea></p>
    <div class="over-actions"><button class="btn btn-go" id="r-send">Enviar reporte</button></div>`, box => {
    let reason = 'incorrecta';
    $('#r-reason', box).addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      reason = b.dataset.v;
      $$('#r-reason button', box).forEach(x => x.classList.toggle('on', x === b));
    });
    $('#r-send', box).onclick = async () => {
      try { await reportQuestion(q.id, reason, $('#r-note', box).value.trim()); toast('¡Gracias! Revisaremos esa pregunta.'); closeModal(); }
      catch { toast('No se pudo enviar el reporte. Inténtalo más tarde.'); }
    };
  });
}

// ====================================================================
// arranque
// ====================================================================
async function boot() {
  document.body.classList.toggle('reduce-motion', !!profile.settings.reduceMotion);
  try {
    stage = new Stage($('#stage'), { quality: profile.settings.quality });
    stage.reduceMotion = !!profile.settings.reduceMotion;
  } catch (e) {
    console.error(e);
    toast('Tu navegador no pudo iniciar los gráficos 3D. El juego funciona igual, pero sin escenario.', 6000);
  }
  try { studio = new AvatarStudio(); } catch (e) { console.error(e); }
  if (new URLSearchParams(location.search).has('debug')) window.egm = { stage, S, me, get voice() { return voice; } };
  audio.setVolumes({ music: profile.settings.music, sfx: profile.settings.sfx });
  const unlock = () => audio.unlock();
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  bank.load().then(() => { if (S.state && S.state.phase === 'lobby') renderLobby(S.state); });
  initHome();
  initChat();
  initLobbyChatButton();
  initGameUI();
  initPhrases();
  initVoiceUI();
  setInterval(() => updateWaiting(performance.now()), 250);
  initModals();
  try { await Promise.race([document.fonts && document.fonts.ready, new Promise(r => setTimeout(r, 1500))]); } catch { /* ignore */ }
  goHome();
  if (stage) stage.setScreen({ top: '¡Bienvenidos a', big: 'EL GRAN MILLÓN', bottom: 'Preguntas en equipo' });
  setTimeout(hideLoader, 250);
  window.addEventListener('pagehide', () => { if (S.room) S.room.leave(); });
}

boot();
