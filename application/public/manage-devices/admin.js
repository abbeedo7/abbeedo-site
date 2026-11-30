const $=id=>document.getElementById(id);
const path='/api/admin/managed-devices';
const statuses={active:'مفعّل',revoked:'مسحوب',expired:'انتهى'};
let cursor=null;
function notify(message,error=false){
  $('message').textContent=message;
  $('message').classList.toggle('error',error);
}
function signedIn(active){
  $('login-panel').hidden=active;
  $('dashboard').hidden=!active;
  if(!active){
    $('assignment').reset();
    $('devices').replaceChildren();
  }
}
async function request(url,method='GET',data){
  const response=await fetch(url,{method,cache:'no-store',
    ...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
  const value=await response.json();
  if(!response.ok){
    if(response.status===401&&url!=='/api/admin/login')signedIn(false);
    throw Error(value.error||'تعذّر تنفيذ الطلب.');
  }
  return value;
}
async function refresh(add=false){
  const current=add?cursor:null;
  if(!add)$('devices').replaceChildren();
  $('list-status').textContent='جارٍ تحميل الأجهزة…';
  $('next').hidden=true;
  try{
    const result=await request(path+(current?'?cursor='+encodeURIComponent(current):''));
    for(const device of result.devices){
      const row=document.createElement('li'),title=document.createElement('h3'),info=document.createElement('small'),code=document.createElement('code');
      title.textContent=device.name;
      code.textContent=device.code.match(/.{4}/g).join(' ');
      info.append(code,' · '+(statuses[device.status]||'—'));
      if(device.endsAt)info.append(' · '+new Date(device.endsAt).toLocaleString('ar-SA'));
      row.append(title,info);
      if(device.status!=='revoked'){
        const remove=document.createElement('button');
        remove.className='danger';
        remove.type='button';
        remove.textContent='سحب الاشتراك';
        remove.onclick=async()=>{
          if(!window.confirm('تأكيد سحب اشتراك الجهاز ومسح بياناته من لوحة التحكم؟'))return;
          remove.disabled=true;
          try{
            await request(path+'/'+device.code,'DELETE');
            notify('تم سحب الاشتراك. يقفل المشغّل عند تحديث صلاحية الجهاز.');
            await refresh();
          }catch(error){notify(error.message,true);}
          finally{remove.disabled=false;}
        };
        row.append(remove);
      }
      $('devices').append(row);
    }
    cursor=result.cursor;
    $('next').hidden=!cursor;
    $('list-status').textContent=$('devices').children.length?'':'ما فيه أجهزة مفعّلة إلى الآن.';
  }catch(error){$('list-status').textContent='';notify(error.message,true);}
}
$('login').onsubmit=async event=>{
  event.preventDefault();
  const form=event.currentTarget,submit=form.querySelector('button'),data=Object.fromEntries(new FormData(form));
  submit.disabled=true;
  try{
    await request('/api/admin/login','POST',data);
    form.reset();signedIn(true);notify('');
    await refresh();
  }catch(error){notify(error.message,true);}
  finally{submit.disabled=false;}
};
$('assignment').onsubmit=async event=>{
  event.preventDefault();
  const form=event.currentTarget,submit=form.querySelector('button'),data=Object.fromEntries(new FormData(form));
  const code=data.code.replace(/[\s-]/g,'').toUpperCase();
  if(!/^[0-9A-F]{16}$/.test(code)){notify('أدخل رمز الجهاز كاملًا كما يظهر عند العميل.',true);return;}
  delete data.code;
  data.minutes=Number(data.minutes);
  submit.disabled=true;
  try{
    await request(path+'/'+code,'PUT',data);
    form.reset();
    notify('تم تفعيل الجهاز. تظهر القنوات عند تحديث حالة التطبيق.');
    await refresh();
  }catch(error){notify(error.message,true);}
  finally{submit.disabled=false;}
};
$('logout').onclick=async()=>{
  try{await request('/api/admin/logout','POST');signedIn(false);notify('تم تسجيل الخروج.');}
  catch(error){notify(error.message,true);}
};
$('refresh').onclick=()=>refresh();
$('next').onclick=()=>refresh(true);
try{
  const {authenticated}=await request('/api/admin/session');
  signedIn(authenticated===true);
  if(authenticated)await refresh();
}catch(error){signedIn(false);notify(error.message,true);}
