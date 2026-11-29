import {ApiClient} from './app/core.js';
import {createPlayer} from './app/player.js';

const $ = id => document.getElementById('direct-' + id);
const video = $('video');
const login = $('login');
const start = $('start');
const resume = $('resume');
const retry = $('retry');
const api = new ApiClient();
const fragment = new URLSearchParams(location.hash.slice(1));
const id = fragment.get('id');
let ticket = fragment.get('token');
let invite = fragment.get('invite');
const endpoint = 'https://www.abbeedo.com/api/watch/rooms/' + id + '/direct';
const validTicket = value => /^[A-Za-z0-9_-]{40,1024}$/.test(value || '');
const validInvite = value => /^[A-Za-z0-9_-]{40,512}$/.test(value || '');
let nonce;
if (location.hash) history.replaceState(null, '', location.pathname);

let snapshot, account, sourceKey, sourceRequest, polling, stopped = false, sourceFailed = false, misses = 0;

function status(message, failure = false) {
  $('status').textContent = message;
  $('status').dataset.kind = failure ? 'error' : '';
}

const player = createPlayer({
  video,
  onStatus(message) {
    if (stopped || !account || sourceFailed) return;
    if (message === 'اضغط التشغيل لبدء المشاهدة.') resume.hidden = false;
    status(message);
  },
  onError(error) {
    if (!account || stopped) return;
    sourceFailed = true;
    retry.hidden = false;
    resume.hidden = true;
    status(error.message, true);
  },
});

function stopSource() {
  sourceRequest?.abort();
  sourceRequest = undefined;
  sourceKey = undefined;
  sourceFailed = false;
  retry.hidden = true;
  resume.hidden = true;
  player.stop();
}

function finish(message) {
  stopped = true;
  clearTimeout(polling);
  account = undefined;
  $('password').value = '';
  stopSource();
  login.hidden = true;
  $('player').hidden = true;
  status(message, true);
}

function position() {
  const state = snapshot.state;
  const elapsed = state.playing ? snapshot.age + performance.now() - snapshot.receivedAt : 0;
  return Math.max(0, (state.positionMs + Math.max(0, elapsed) * state.speed) / 1000);
}

function syncPlayer() {
  if (!account || !sourceKey || sourceFailed || !snapshot?.item || video.readyState < 1) return;
  const state = snapshot.state;
  if (snapshot.item.kind !== 'live') {
    const target = position();
    if (!video.seeking && Math.abs(video.currentTime - target) > 2) {
      try { player.seek(target); } catch (_) { /* The next sync checks readiness again. */ }
    }
    if (Math.abs(video.playbackRate - state.speed) > 0.01) player.setRate(state.speed);
  }
  if (!state.playing) {
    if (!video.paused) player.pause();
    resume.hidden = true;
  } else if (video.paused && resume.hidden) {
    player.resume().catch(error => { if (error.name === 'NotAllowedError') resume.hidden = false; });
  }
}

async function playSelection() {
  if (!account || !snapshot?.item) return;
  const {kind, id: providerId, extension} = snapshot.item;
  stopSource();
  const key = snapshot.mediaRevision + ':' + kind + ':' + providerId;
  sourceKey = key;
  const request = new AbortController();
  sourceRequest = request;
  let format = extension;
  if (kind === 'live' && account.formats.length) {
    const preferHLS = !!video.canPlayType('application/vnd.apple.mpegurl');
    const preferred = preferHLS ? 'm3u8' : extension;
    format = account.formats.includes(preferred) ? preferred : account.formats[0];
  }
  const item = {id: kind + ':' + providerId, kind, providerId, extension: format, name: snapshot.title};
  status('جارٍ فتح المحتوى من اشتراكك…');
  try {
    const source = await api.resolve(account, item, {signal: request.signal});
    if (request.signal.aborted || sourceKey !== key) return;
    const alternatives = kind === 'live' && account.formats.length
      ? source.alternatives.filter(value => account.formats.some(format => new URL(value.url).pathname.endsWith('.' + format)))
      : source.alternatives;
    await player.play(item, {...source, alternatives}, {
      position: kind === 'live' ? 0 : position(),
      rate: snapshot.state.speed,
    });
    if (!request.signal.aborted) syncPlayer();
  } catch (_) {
    if (request.signal.aborted) return;
    sourceFailed = true;
    retry.hidden = false;
    status('تعذّر فتح المحتوى باشتراكك. تحقق من أن المحتوى متاح عند مزودك ثم أعد المحاولة.', true);
  }
}

async function poll() {
  if (stopped) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const options = {credentials: 'omit', redirect: 'error', cache: 'no-store', signal: controller.signal};
    if (!ticket) {
      const claim = await fetch(endpoint, {
        ...options, method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({invite, nonce}),
      });
      if (stopped) return;
      if (claim.status === 409) {
        finish('رابط الدعوة مستخدم في متصفح آخر. اطلب دعوة جديدة من صاحب الجلسة.');
        return;
      }
      if ([400, 401, 403, 404, 410].includes(claim.status)) {
        finish('تعذّر فتح الدعوة. اطلب دعوة جديدة من صاحب الجلسة.');
        return;
      }
      if (!claim.ok) throw new Error('claim_unavailable');
      const result = await claim.json();
      if (!validTicket(result.token)) throw new Error('invalid_ticket');
      ticket = result.token;
      invite = nonce = undefined;
    }
    const response = await fetch(endpoint, {...options, headers: {Authorization: 'Bearer ' + ticket}});
    if (stopped) return;
    if ([401, 403, 404, 410].includes(response.status)) {
      finish('انتهت جلسة المشاهدة. اطلب دعوة جديدة من صاحبها.');
      return;
    }
    if (!response.ok) throw new Error('session_unavailable');
    const data = await response.json();
    if (stopped) return;
    const {item, state, serverNow, mediaRevision} = data;
    if (!state || !Number.isInteger(mediaRevision) || !Number.isFinite(serverNow) ||
        !Number.isFinite(state.updatedAt) || !Number.isFinite(state.positionMs) ||
        !Number.isFinite(state.speed) || typeof state.playing !== 'boolean') throw new Error('invalid_session');
    const reconnecting = misses >= 2;
    misses = 0;
    snapshot = {...data, receivedAt: performance.now(), age: Math.max(0, serverNow - state.updatedAt)};
    $('title').textContent = typeof data.title === 'string' ? data.title : 'المشاهدة المشتركة';
    if (!item) {
      if (sourceKey) stopSource();
      start.disabled = true;
      status('انتظر اختيار محتوى من اشتراك ابوناصر يدعم المشاهدة المباشرة.');
    } else if (!account) {
      if (login.hidden) status('سجّل باشتراكك لمتابعة نفس المحتوى.');
      login.hidden = false;
      if (login.dataset.busy !== '1') start.disabled = false;
    } else if (sourceKey !== mediaRevision + ':' + item.kind + ':' + item.id) {
      void playSelection();
    } else {
      if (reconnecting && !sourceFailed) status('');
      syncPlayer();
    }
  } catch (_) {
    if (!stopped && ++misses >= 2) {
      status('تعذّر مزامنة الجلسة مؤقتًا. جارٍ إعادة الاتصال…', true);
    }
  } finally {
    clearTimeout(timeout);
    if (!stopped) polling = setTimeout(poll, 2000);
  }
}

login.addEventListener('submit', async event => {
  event.preventDefault();
  if (stopped || !snapshot?.item || start.disabled) return;
  const proposed = {mode: 'provider', username: $('user').value.trim(), password: $('password').value};
  if (!proposed.username || !proposed.password) return;
  login.dataset.busy = '1';
  start.disabled = true;
  $('password').value = '';
  status('جارٍ التحقق من اشتراكك…');
  try {
    const details = await api.authenticate(proposed);
    if (stopped) return;
    const available = details.userInfo?.allowed_output_formats;
    const formats = Array.isArray(available) ? available.filter(format => ['ts', 'm3u8'].includes(format)) : [];
    account = {...proposed, formats};
    $('user').value = '';
    login.hidden = true;
    $('player').hidden = false;
    await playSelection();
  } catch (error) {
    if (stopped) return;
    $('player').hidden = true;
    status(error.code === 'ACCOUNT_REJECTED' ? 'بيانات الاشتراك غير صحيحة أو الاشتراك غير نشط.'
      : 'تعذّر التحقق من الاشتراك عند المزود. جرّب مرة أخرى.', true);
  } finally {
    delete login.dataset.busy;
    if (!stopped && snapshot?.item) start.disabled = false;
  }
});

resume.addEventListener('click', () => {
  if (!snapshot?.state.playing) return;
  player.resume().then(() => { resume.hidden = true; }).catch(() => {});
});
retry.addEventListener('click', () => { void playSelection(); });
video.addEventListener('loadedmetadata', syncPlayer);
video.addEventListener('playing', () => {
  resume.hidden = true;
  if (!snapshot?.state.playing) player.pause();
});
$('switch-account').addEventListener('click', () => {
  account = undefined;
  stopSource();
  $('player').hidden = true;
  login.hidden = false;
  status('أدخل بيانات الاشتراك الذي تريد استخدامه.');
});
$('leave').addEventListener('click', () => finish('غادرت جلسة المشاهدة.'));
window.addEventListener('pagehide', () => finish('غادرت جلسة المشاهدة.'));

if (location.protocol === 'http:' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id || '') &&
    fragment.size === 2 && ((validTicket(ticket) && !invite) || (validInvite(invite) && !ticket))) {
  if (invite) nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
  void poll();
} else finish('افتح رابط المشاهدة الذي أرسله صاحب الجلسة.');
