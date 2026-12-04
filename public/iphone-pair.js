'use strict';
(() => {
  const get = id => document.getElementById(id);
  addEventListener('hashchange', () => { if (location.hash) location.reload(); });
  const params = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
  const id = params.get('id'), token = params.get('token'), rawKey = params.get('key');
  const expires = Number(params.get('until'));
  const form = get('subscription'), confirmation = get('confirmation');
  const valid = (text, n) => typeof text === 'string' && text.length === n && /^[A-Za-z0-9_-]+$/.test(text);
  if (!valid(id, 22) || !valid(token, 43) || !valid(rawKey, 43) || !Number.isSafeInteger(expires)) return;
  const encode = bytes => btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const decode = text => Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0));
  let key, delivery, revision = 0;
  const message = text => { get('status').textContent = text; };
  function clearReply() {
    get('code').value = '';
    get('code').hidden = true;
    get('qr').replaceChildren();
    confirmation.hidden = true;
  }
  function expire() {
    revision++; delivery?.abort(); key = null; form.reset(); form.hidden = true; clearReply();
    message('انتهت جلسة الربط. أنشئ رمزًا جديدًا من التطبيق.');
  }
  const remaining = expires - Date.now();
  if (remaining <= 0 || remaining > 21 * 60000) { expire(); return; }
  setTimeout(expire, remaining);
  function fields() {
    const type = get('type').value;
    for (const [name, visible] of Object.entries({server:type !== 'provider',username:['xtream','provider'].includes(type),password:['xtream','provider'].includes(type),mac:type === 'stalker'})) {
      const field = get(name); field.disabled = !visible; field.required = visible;
      field.parentElement.hidden = !visible;
      if (!visible) field.value = '';
    }
  }
  get('type').onchange = fields;
  get('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(get('code').value); message('تم نسخ رمز التأكيد.'); }
    catch { get('code').hidden = false; get('code').select(); }
  };
  get('edit').onclick = () => {
    if (Date.now() >= expires) return expire();
    revision++; delivery?.abort(); form.querySelector('button').disabled = false; clearReply(); form.hidden = false; fields(); message('أدخل بيانات الاشتراك.');
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (Date.now() >= expires) return expire();
    if (!key || form.hidden || form.querySelector('button').disabled) return;
    const attempt = ++revision;
    const button = form.querySelector('button'); button.disabled = true;
    try {
      const sub = {type:get('type').value};
      for (const name of ['server','username','password','mac']) if (!get(name).disabled) sub[name] = name === 'password' ? get(name).value : get(name).value.trim();
      if (sub.server && !['https:','http:'].includes(new URL(sub.server).protocol)) throw Error();
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM',iv}, key, new TextEncoder().encode(JSON.stringify(sub)));
      if (attempt !== revision) return;
      const payload = {iv:encode(iv),ciphertext:encode(new Uint8Array(ciphertext))};
      const code = ['ABP1',id,payload.iv,payload.ciphertext].join('.');
      get('code').value = code;
      try {
        const qr = qrcode(0,'M'); qr.addData(code); qr.make();
        get('qr').innerHTML = qr.createSvgTag({cellSize:4,margin:16,scalable:true});
        get('long').hidden = true;
      } catch { get('long').hidden = false; }
      form.reset(); form.hidden = true; confirmation.hidden = false;
      message('رمز التأكيد جاهز.');
      delivery = new AbortController();
      const deadline = setTimeout(() => delivery.abort(), 6000);
      try {
        const response = await fetch('/api/device-pairings/'+id,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(payload),signal:delivery.signal,credentials:'omit',redirect:'error',cache:'no-store'});
        if (attempt === revision && response.ok) message('أُرسل الاشتراك. افتح شاشة الربط على الآيفون لإكمال الدخول.');
      } catch { /* The optical code is ready even when relay delivery is unavailable. */ }
      finally { clearTimeout(deadline); }
    } catch { if (attempt === revision) message('تعذّر إنشاء رمز التأكيد. تحقّق من الرابط والبيانات.'); }
    finally { button.disabled = false; }
  };
  addEventListener('pagehide',expire,{once:true});
  async function open() {
    try {
      key = await crypto.subtle.importKey('raw',decode(rawKey),'AES-GCM',false,['encrypt']);
      if (Date.now() >= expires) return expire();
      fields(); form.hidden = false; message('أدخل بيانات الاشتراك لإضافته على الآيفون.');
    } catch { message('افتح الرابط في متصفح حديث يدعم التشفير.'); }
  }
  open();
})();
