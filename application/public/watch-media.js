/* Container compatibility helpers. This transmuxes supported codecs; it is not a video transcoder. */
(() => {
  'use strict';
  const mime = (value) => String(value || '').split(';')[0].trim().toLowerCase();
  const transportType = (value) => /^(?:video\/(?:mp2t|mpegts|x-mpegts|x-m2ts)|application\/mpegts)$/.test(mime(value)) ? 'mpegts'
    : /^(?:video\/(?:x-flv|flv)|application\/x-flv)$/.test(mime(value)) ? 'flv' : null;
  const isHls = (value) => mime(value) === 'hls' || /mpegurl/.test(mime(value));
  const knownType = (value) => isHls(value) || !!transportType(value) || /^(?:video|audio)\//.test(mime(value));
  async function errorDetails(response) {
    if (!response.body || !/application\/json/i.test(response.headers.get('Content-Type') || '')) return {};
    const reader = response.body.getReader(); let bytes = 0, text = '';
    try {
      for (;;) {
        const part = await reader.read(); if (part.done) break;
        bytes += part.value.byteLength; if (bytes > 4096) return {};
        for (const value of part.value) text += String.fromCharCode(value);
      }
      // Keep only protocol fields. Never display arbitrary provider output.
      const {code, upstreamStatus} = JSON.parse(text);
      if (!['SOURCE_HOST','SOURCE_URL','SOURCE','MEDIA','MANIFEST','RANGE','RATE','BUSY','CONFIG','ENDED','GUEST','TOKEN'].includes(code)) return {};
      return {code, ...(Number.isInteger(upstreamStatus) && upstreamStatus >= 400 && upstreamStatus <= 599 ? {upstreamStatus} : {})};
    } catch (_) { return {}; }
    finally { await reader.cancel().catch(() => {}); }
  }

  function externalLaunchUrl(mediaUrl, userAgent, origin = window.location.origin) {
    const url = new URL(mediaUrl, window.location.origin);
    if (url.origin !== origin || !/^\/api\/watch\/rooms\/[a-f0-9-]{36}\/media$/.test(url.pathname) || !url.searchParams.get('e') || url.username || url.password || url.hash) throw new Error('invalid_external_media');
    if (/Android/i.test(userAgent || '')) return 'intent://' + url.host + url.pathname + url.search + '#Intent;scheme=' + url.protocol.slice(0, -1) + ';action=android.intent.action.VIEW;package=org.videolan.vlc;type=video/*;end';
    if (/iPhone|iPad|iPod/i.test(userAgent || '')) return 'vlc-x-callback://x-callback-url/stream?url=' + encodeURIComponent(url.href);
    return 'vlc://' + url.href;
  }

  function createLoader(mpegts, allowed, crossOrigin = false) {
    return class WatchStreamLoader extends mpegts.BaseLoader {
      constructor() { super('watch-same-origin-stream'); this._needStash = true; this.controller = null; this.reader = null; this.timer = null; }
      abort() { if (this.controller) this.controller.abort(); this.controller = null; if (this.reader) this.reader.cancel().catch(() => {}); this.reader = null; if (this.timer !== null) clearTimeout(this.timer); this.timer = null; this._status = mpegts.LoaderStatus.kIdle; }
      destroy() { this.abort(); super.destroy(); }
      open(source, range) {
        this.abort();
        if (!allowed(source.url)) { this._status = mpegts.LoaderStatus.kError; if (this._onError) this._onError(mpegts.LoaderErrors.EXCEPTION, {code: -1, msg: 'Invalid media origin'}); return; }
        const controller = new AbortController(); this.controller = controller; this._status = mpegts.LoaderStatus.kConnecting;
        const from = Number.isSafeInteger(range.from) && range.from >= 0 ? range.from : 0;
        const to = Number.isSafeInteger(range.to) && range.to >= from ? range.to : -1;
        const headers = {}; if (from || to >= 0) headers.Range = 'bytes=' + from + '-' + (to >= 0 ? to : '');
        const arm = () => { if (this.timer !== null) clearTimeout(this.timer); this.timer = setTimeout(() => controller.abort(), 20000); };
        const fail = (code, kind = mpegts.LoaderErrors.EXCEPTION, details = {}) => {
          this._status = mpegts.LoaderStatus.kError;
          if (this._onError) this._onError(kind, {...details, watchCode: details.code, code, msg: 'Watch media transport failed'});
        };
        arm();
        fetch(source.url, {method: 'GET', headers, credentials: crossOrigin ? 'omit' : 'same-origin', mode: crossOrigin ? 'cors' : 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal}).then(async response => {
          if (this.controller !== controller) { await response.body?.cancel(); return; }
          if (!response.ok || (from > 0 && response.status !== 206)) {
            const details = await errorDetails(response);
            if (!response.body?.locked) await response.body?.cancel().catch(() => {});
            if (this.controller === controller) fail(response.status, mpegts.LoaderErrors.HTTP_STATUS_CODE_INVALID, details);
            return;
          }
          const length = Number(response.headers.get('Content-Length'));
          if (Number.isSafeInteger(length) && length > 0 && this._onContentLengthKnown) this._onContentLengthKnown(length);
          if (!response.body) { fail(-1); return; }
          this.reader = response.body.getReader(); let received = 0;
          while (this.controller === controller) {
            arm(); const part = await this.reader.read(); if (this.controller !== controller) return;
            if (part.done) {
              if (Number.isSafeInteger(length) && length > 0 && received < length) { fail(-1, mpegts.LoaderErrors.EARLY_EOF); return; }
              this._status = mpegts.LoaderStatus.kComplete; if (this._onComplete) this._onComplete(from, from + received - 1); return;
            }
            this._status = mpegts.LoaderStatus.kBuffering;
            const data = part.value; const start = from + received; received += data.byteLength;
            const bytes = data.byteOffset === 0 && data.byteLength === data.buffer.byteLength ? data.buffer : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
            if (this._onDataArrival) this._onDataArrival(bytes, start, received);
          }
        }).catch(() => { if (this.controller === controller) fail(-1); }).finally(() => { if (this.controller === controller && this.timer !== null) { clearTimeout(this.timer); this.timer = null; } });
      }
    };
  }
  window.WatchMedia = {mime, isHls, transportType, knownType, errorDetails, externalLaunchUrl, createLoader};
})();
