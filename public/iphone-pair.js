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
  const tag = params.get('lang') || navigator.language || 'ar';
  let words, statusIndex = 1;
  function message(index) {
    statusIndex = index;
    get('status').textContent = words?.[index] ?? messages[index];
  }
  const messages = ["إضافة اشتراك للآيفون", "افتح هذه الصفحة بمسح الرمز من التطبيق.", "نوع الاشتراك", "اشتراك ابوناصر", "قائمة M3U", "رابط بث مباشر", "رابط الخادم أو البث", "اسم المستخدم", "كلمة المرور", "عنوان MAC", "إرسال الاشتراك", "رمز التأكيد", "إذا بقي الآيفون على شاشة الربط، اضغط «مسح رمز التأكيد» في التطبيق وامسح هذا الرمز.", "انسخ رمز التأكيد والصقه في شاشة الربط على الآيفون.", "نسخ رمز التأكيد", "تعديل بيانات الاشتراك", "انتهت جلسة الربط. أنشئ رمزًا جديدًا من التطبيق.", "تم نسخ رمز التأكيد.", "أدخل بيانات الاشتراك.", "رمز التأكيد جاهز.", "أُرسل الاشتراك. افتح شاشة الربط على الآيفون لإكمال الدخول.", "تعذّر إنشاء رمز التأكيد. تحقّق من الرابط والبيانات.", "أدخل بيانات الاشتراك لإضافته على الآيفون.", "افتح الرابط في متصفح حديث يدعم التشفير."];
  async function loadLanguage() {
    if (tag === 'ar') return;
    try {
      const catalog = await (await fetch('/iphone-pair-languages.json',{credentials:'omit',referrerPolicy:'no-referrer'})).json();
      const current = Intl.getCanonicalLocales(tag)[0];
      const options = [tag,current, new Intl.Locale(current).maximize().baseName.split('-').slice(0,2).join('-'),current.split('-')[0],'en'];
      const match = options.find(id => Array.isArray(catalog[id]));
      if (!match) return;
      words = catalog[match];
      document.documentElement.lang = match;
      const script = new Intl.Locale(match).maximize().script;
      document.documentElement.dir = ['Arab','Hebr','Thaa','Syrc','Nkoo','Adlm','Rohg'].includes(script) ? 'rtl' : 'ltr';
      document.querySelectorAll('[data-msg]').forEach(el => {el.textContent = words[Number(el.dataset.msg)];});
      document.title = words[0]+' · ابوناصر TV';
      get('code').setAttribute('aria-label',words[11]);
      message(statusIndex);
    } catch { /* The pairing form also works without downloading a translation. */ }
  }
  loadLanguage();
  if (!valid(id, 22) || !valid(token, 43) || !valid(rawKey, 43) || !Number.isSafeInteger(expires)) return;
  const encode = bytes => btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const decode = text => Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0));
  let key, delivery, revision = 0;
  function clearReply() {
    get('code').value = '';
    get('code').hidden = true;
    get('qr').replaceChildren();
    confirmation.hidden = true;
  }
  function expire() {
    revision++; delivery?.abort(); key = null; form.reset(); form.hidden = true; clearReply();
    message(16);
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
    try { await navigator.clipboard.writeText(get('code').value); message(17); }
    catch { get('code').hidden = false; get('code').select(); }
  };
  get('edit').onclick = () => {
    if (Date.now() >= expires) return expire();
    revision++; delivery?.abort(); form.querySelector('button').disabled = false; clearReply(); form.hidden = false; fields(); message(18);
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
      message(19);
      delivery = new AbortController();
      const deadline = setTimeout(() => delivery.abort(), 6000);
      try {
        const response = await fetch('/api/device-pairings/'+id,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(payload),signal:delivery.signal,credentials:'omit',redirect:'error',cache:'no-store'});
        if (attempt === revision && response.ok) message(20);
      } catch { /* The optical code is ready even when relay delivery is unavailable. */ }
      finally { clearTimeout(deadline); }
    } catch { if (attempt === revision) message(21); }
    finally { button.disabled = false; }
  };
  addEventListener('pagehide',expire,{once:true});
  async function open() {
    try {
      key = await crypto.subtle.importKey('raw',decode(rawKey),'AES-GCM',false,['encrypt']);
      if (Date.now() >= expires) return expire();
      fields(); form.hidden = false; message(22);
    } catch { message(23); }
  }
  open();
})();
