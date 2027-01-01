(() => {
'use strict';
const TEST='https://onika-api-test-cvh-aniboom.support-onikaanime.workers.dev';
const PROD='https://onika-api-edge.support-onikaanime.workers.dev';
const $=id=>document.getElementById(id);
const log=(message)=>{$('lab-log').textContent=new Date().toLocaleTimeString()+'  '+message+'\n'+$('lab-log').textContent.slice(0,5000);};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function request(base,path){
 const url=new URL(path,base),started=performance.now();
 const response=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store'});
 const raw=await response.text();let data;
 try{data=JSON.parse(raw);}catch{throw new Error('Ответ не JSON, HTTP '+response.status);}
 const ms=Math.round(performance.now()-started);
 log(url.pathname+' → HTTP '+response.status+' · '+ms+' ms');
 if(!response.ok)throw new Error('HTTP '+response.status+' · '+(data.error||data.message||'ошибка источника'));
 return {data,ms,status:response.status};
}
function show(id,html){$(id).innerHTML=html;}
function status(text,kind='ok'){return '<span class="status '+kind+'">'+esc(text)+'</span>';}
function button(label,fn){const b=document.createElement('button');b.className='secondary';b.textContent=label;b.addEventListener('click',fn);return b;}
function resultList(target,items,makeTitle,actionLabel,action){
 const root=$(target);root.replaceChildren();
 if(!items.length){root.textContent='Поиск завершён: релизы не найдены.';return;}
 const summary=document.createElement('div');summary.textContent='Найдено релизов: '+items.length;root.append(summary);
 items.slice(0,15).forEach(item=>{const row=document.createElement('div');row.className='item';const title=document.createElement('span');title.textContent=makeTitle(item);row.append(title);if(action){const b=button(actionLabel,()=>action(item,row));row.append(b);}root.append(row);});
}
async function run(id,fn){const b=$(id);b.disabled=true;try{await fn();}catch(e){const detail=e instanceof TypeError?'Сетевая ошибка fetch: проверьте CORS, доступность Worker и соединение. Источник: '+id.replace('-run',''):e.message;log('ОШИБКА: '+detail);show(id.replace('-run','-result'),status(detail,'err'));}finally{b.disabled=false;}}
$('cvh-run').addEventListener('click',()=>run('cvh-run',async()=>{
 const id=$('cvh-id').value.trim();if(!/^\d{1,12}$/.test(id))throw new Error('CVH ID должен быть числовым');
 show('cvh-result',status('Запрашиваем плейлист…','pending'));
 const p=await request(TEST,'/api/test/cvh/playlist?id='+encodeURIComponent(id));
 const items=Array.isArray(p.data.items)?p.data.items:[];
 const root=$('cvh-result');root.replaceChildren(document.createTextNode('Плейлист: '+items.length+' элементов · HTTP '+p.status));
 items.slice(0,100).forEach(item=>{const row=document.createElement('div');row.className='item';const label=document.createElement('span');label.textContent='S'+item.season+' · E'+item.episode+' · '+item.voiceStudio+' '+item.voiceType+' · VK '+item.vkId;row.append(label);row.append(button('Проверить video ID',async()=>{
  try{const v=await request(TEST,'/api/test/cvh/video/'+encodeURIComponent(item.vkId));const n=Object.keys(v.data.sources||{}).length;label.textContent+=' · '+n+' видеоссылок';log('CVH video '+item.vkId+': '+n+' sources');}catch(e){label.textContent+=' · ошибка: '+e.message;log('CVH video error: '+e.message);}
 }));root.append(row);});
 if(!items.length)root.append(document.createTextNode(' Источник ответил корректно, но список пуст.'));
}));
$('aniboom-run').addEventListener('click',()=>run('aniboom-run',async()=>{
 const url=$('aniboom-url').value.trim();show('aniboom-result',status('Извлекаем данные плеера…','pending'));
 const p=await request(TEST,'/api/test/aniboom/extract?url='+encodeURIComponent(url));
 const streams=p.data.streams||{};const found=Object.entries(streams).filter(([,v])=>v);
 show('aniboom-result',status('Парсер ответил HTTP '+p.status)+'<div>Найдено потоков: '+found.length+'</div>'+found.map(([k,v])=>'<div class="item"><span>'+esc(k)+'</span><span>'+esc(new URL(v).hostname)+'</span></div>').join('')+'<p class="muted">Проверено извлечение URL. Фактическое воспроизведение зависит от доступности потока и заголовков Referer.</p>');
}));
async function searchProvider(inputId,resultId,_unused,base,endpoint,extract,titleFn,detailFn){
 const q=$(inputId).value.trim();if(q.length<2)throw new Error('Введите минимум 2 символа');
 show(resultId,status('Ищем релизы…','pending'));
 const p=await request(base,endpoint(q));const rows=extract(p.data);
 resultList(resultId,rows,titleFn,'Проверить серии',async(item,row)=>{
  try{const d=await detailFn(item);row.append(document.createTextNode(' · '+d));log('Плейлист успешно обработан: '+d);}catch(e){row.append(document.createTextNode(' · '+e.message));log('Ошибка плейлиста: '+e.message);}
 });
 log('Поиск завершён: '+rows.length+' результатов');
}
$('al-run').addEventListener('click',()=>run('al-run',()=>searchProvider('anime-title-al','al-result','',TEST,q=>'/api/aniliberty/search?query='+encodeURIComponent(q),d=>d.releases||d.data?.releases||d.data||[],x=>x.name?.main||x.name||x.alias||x.id,async x=>{
 const id=x.id||x.code||x.alias;if(!id)throw new Error('Нет ID релиза');const r=await request(TEST,'/api/aniliberty/release/'+encodeURIComponent(id));const candidates=[r.data?.episodes,r.data?.data?.episodes,r.data?.data?.items,r.data?.items,r.data?.data?.release?.episodes];const eps=candidates.find(Array.isArray);return 'ключи ответа: '+Object.keys(r.data||{}).join(', ')+' · серий: '+(eps?eps.length:'структура не распознана')+' (HTTP '+r.status+')';
})));
$('av-run').addEventListener('click',()=>run('av-run',()=>searchProvider('anime-title-av','av-result','',TEST,q=>'/api/animevost/search?query='+encodeURIComponent(q),d=>d.data||d.response||d.items||[],x=>x.title||x.name||x.anime_title||('Релиз '+x.id),async x=>{
 const id=x.id||x.anime_id;if(!id)throw new Error('Нет ID релиза');const r=await request(TEST,'/api/animevost/release/'+encodeURIComponent(id));const candidates=[r.data?.playlist,r.data?.episodes,r.data?.data?.playlist,r.data?.data?.episodes,r.data?.data,r.data?.response,r.data?.items];const eps=candidates.find(Array.isArray);return 'ключи ответа: '+Object.keys(r.data||{}).join(', ')+' · серий: '+(eps?eps.length:'структура не распознана')+' (HTTP '+r.status+')';
})));
$('dc-run').addEventListener('click',()=>run('dc-run',()=>searchProvider('anime-title-dc','dc-result','',TEST,q=>'/api/dreamerscast/search?query='+encodeURIComponent(q),d=>d.releases||[],x=>x.russian||x.original||x.url,async x=>{
 const path=x.url;if(!path)throw new Error('Нет URL релиза');const r=await request(TEST,'/api/dreamerscast/episodes?path='+encodeURIComponent(path));return 'серий: '+(r.data.episodes?.length||r.data.items?.length||r.data.length||'ответ получен')+' (HTTP '+r.status+')';
})));
$('kodik-run').addEventListener('click',()=>run('kodik-run',async()=>{
 const q=$('anime-title-kodik').value.trim();if(q.length<2)throw new Error('Введите название или Shikimori ID');
 show('kodik-result',status('Ищем в Kodik…','pending'));
 const numeric=/^[1-9]\\d{0,14}$/.test(q);
 const path='/api/kodik/search?'+(numeric?'shikimori_id='+encodeURIComponent(q):'query='+encodeURIComponent(q));
 const p=await request(TEST,path),rows=Array.isArray(p.data.results)?p.data.results:[];
 const groups=new Map();
 rows.forEach(item=>{const key=[item.title||item.title_orig,item.type].join('|');if(!groups.has(key))groups.set(key,{title:item.title||item.title_orig||item.id,items:[]});groups.get(key).items.push(item);});
 const root=$('kodik-result');root.replaceChildren();
 const summary=document.createElement('div');summary.textContent='Kodik: '+rows.length+' записей · '+groups.size+' групп · всего по API: '+(p.data.total||rows.length);root.append(summary);
 for(const group of groups.values()){
  const row=document.createElement('div');row.className='item';
  const label=document.createElement('span');label.textContent=group.title+' · '+group.items.length+' озвучек: '+group.items.map(x=>x.translation?.title||'не указана').join(', ');
  row.append(label);
  const open=button('Открыть Kodik',()=>window.open(group.items[0].link,'_blank','noopener,noreferrer'));row.append(open);root.append(row);
 }
 if(!rows.length)root.append(document.createTextNode(' Совпадений нет.'));
 log('Kodik: '+rows.length+' записей, '+groups.size+' групп');
}));
$('yummy-run').addEventListener('click',()=>run('yummy-run',async()=>{
 const q=$('anime-title-yummy').value.trim();if(q.length<2)throw new Error('Введите минимум 2 символа');
 show('yummy-result',status('Запрос к production API…','pending'));
 const p=await request(PROD,'/api/yummy/search?q='+encodeURIComponent(q));
 const rows=p.data.data||p.data.items||p.data.results||[];
 show('yummy-result',status('Ответ получен · HTTP '+p.status)+'<div>Структура: '+esc(Array.isArray(rows)?'список, элементов '+rows.length:Object.keys(p.data).join(', ')||'пусто')+'</div><p class="muted">Production API использован только для проверки YummyAnime. Тестовый Worker не содержит его секретов.</p>');
}));

async function resolveShikimoriInput(value){
 const numeric=/^[1-9]\\d{0,14}$/.test(value);
 const path=numeric?'/api/animes/'+encodeURIComponent(value):'/api/animes?search='+encodeURIComponent(value)+'&limit=5&order=popularity';
 const p=await request(TEST,path);
 const rows=Array.isArray(p.data)?p.data:(Array.isArray(p.data?.data)?p.data.data:[]);
 const anime=numeric?(p.data?.id? p.data : rows[0]):rows[0];
 if(!anime)throw new Error('Shikimori не нашёл аниме по этому запросу.');
 const title=anime.name||anime.russian||anime.english||value;
 return {title,id:String(anime.id||value),anime};
}
$('unified-run').addEventListener('click',()=>run('unified-run',async()=>{
 const input=$('unified-query').value.trim();
 if(input.length<2)throw new Error('Введи название или ID Shikimori.');
 show('unified-result',status('Определяем аниме через Shikimori…','pending'));
 let resolved;
 try{resolved=await resolveShikimoriInput(input);}
 catch(error){resolved={title:input,id:/^[1-9]\\d{0,14}$/.test(input)?input:null};log('Shikimori недоступен: '+error.message+'; продолжаю поиск по введённому значению.');}
 const title=resolved.title;
 show('unified-result',status('Найдено: '+title+' · Shikimori ID '+resolved.id)+'<p class="muted">Запускаю поисковые источники по единому названию. CVH и Aniboom будут отмечены отдельно, если для них нет автоматического сопоставления.</p>');
 const jobs=[
  ['AniLiberty','anime-title-al','al-run'],
  ['AnimeVost','anime-title-av','av-run'],
  ['DreamersCast','anime-title-dc','dc-run'],
  ['Kodik','anime-title-kodik','kodik-run'],
  ['YummyAnime','anime-title-yummy','yummy-run']
 ];
 jobs.forEach(([,field])=>$(field).value=title);
 const root=$('unified-result');
 for(const [name,field,buttonId] of jobs){
  const line=document.createElement('div');line.className='item';line.textContent=name+': поиск…';root.append(line);
  try{
   $(buttonId).click();
   line.textContent=name+': запрос запущен, смотри карточку источника ниже.';
  }catch(e){line.textContent=name+': '+e.message;}
 }
 const cvh=document.createElement('div');cvh.className='item';cvh.textContent='CVH: автоматический поиск пока невозможен без CVH ID из каталога CVH. Shikimori ID не является CVH ID.';root.append(cvh);
 const aniboom=document.createElement('div');aniboom.className='item';aniboom.textContent='Aniboom: автоматический поиск embed-ссылки пока невозможен без каталога/индекса ссылок. Случайные URL не генерируем.';root.append(aniboom);
 log('Единый поиск: '+title+' (Shikimori '+resolved.id+')');
}));
})();
