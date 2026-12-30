(() => {
 'use strict';
 const $=id=>document.getElementById(id),copy=v=>structuredClone(v),uid=()=>crypto.randomUUID();
 const TYPES=['image/png','image/jpeg','image/webp'],POSITIONS=['','GK','DF','MF','FW'];
 const MAX_PHOTO=5*1024*1024,MAX_TOTAL=100*1024*1024;
 let db,data,teamId,playerId=null,dirty=false,teamDirty=false,statsDirty=false,busy=false,pendingPhoto,bulk=null,listGeneration=0,editorGeneration=0,previewUrl;
 const listUrls=[];
 const tell=(text,error=false)=>{$('message').textContent=text;$('message').className=error?'error':'';};
 const normalized=v=>String(v).normalize('NFKC').trim();
 const text=(v,max,label,required=false)=>{if(typeof v!=='string'||v.length>max||(required&&!v.trim()))throw Error(label+'を確認してください');return v.trim();};
 const identifier=v=>{if(typeof v!=='string'||!/^[-a-zA-Z0-9_]{1,80}$/.test(v))throw Error('IDの形式が不正です');return v;};
 const integer=(v,max,label)=>{if(!Number.isInteger(v)||v<0||v>max)throw Error(label+'は0〜'+max+'の整数で入力してください');return v;};
 const request=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
 function fresh(){const id=uid();return {format:'haishin-player-database',version:1,revision:0,updatedAt:new Date().toISOString(),statsLabel:'',teams:[{id,name:'東京大学',shortName:'東京大',color:'#3a99d6'}],players:[]};}
 function validate(value){
  if(!value||value.format!=='haishin-player-database'||value.version!==1||!Array.isArray(value.teams)||!Array.isArray(value.players))throw Error('未対応の選手データベース形式です');
  if(value.teams.length<1||value.teams.length>20||value.players.length>2000)throw Error('チームは1〜20件、選手は全体で2000名までです');
  const next={format:value.format,version:1,revision:integer(value.revision,Number.MAX_SAFE_INTEGER,'保存番号'),updatedAt:text(value.updatedAt,40,'保存日時',true),statsLabel:text(value.statsLabel,100,'集計対象'),teams:[],players:[]};
  if(!Number.isFinite(Date.parse(next.updatedAt)))throw Error('保存日時が不正です');
  const teams=new Set(),ids=new Set(),numbers=new Set(),counts=new Map();let total=0;
  for(const t of value.teams){const id=identifier(t?.id);if(teams.has(id))throw Error('チームIDが重複しています');teams.add(id);if(typeof t.color!=='string'||!/^#[a-f0-9]{6}$/i.test(t.color))throw Error('チームカラーが不正です');next.teams.push({id,name:text(t.name,80,'正式名称',true),shortName:text(t.shortName,20,'略称',true),color:t.color.toLowerCase()});}
  for(const p of value.players){
   const id=identifier(p?.id),tid=identifier(p.teamId);if(ids.has(id)||!teams.has(tid))throw Error('選手IDの重複、またはチームの参照が不正です');ids.add(id);
   const number=integer(p.number,999,'背番号'),key=tid+':'+number;if(numbers.has(key))throw Error('同じチーム内で背番号'+number+'が重複しています');numbers.add(key);
   counts.set(tid,(counts.get(tid)||0)+1);if(counts.get(tid)>100)throw Error('各チーム100名まで登録できます');
   if(!POSITIONS.includes(p.position)||typeof p.starter!=='boolean')throw Error('ポジション・先発区分が不正です');
   let photo=null;if(p.photo!==null){if(!p.photo||!TYPES.includes(p.photo.type))throw Error('写真の形式が不正です');const size=integer(p.photo.size,MAX_PHOTO,'写真サイズ');if(!size)throw Error('空の写真は登録できません');photo={type:p.photo.type,size,name:text(p.photo.name,200,'写真名')};total+=size;}
   next.players.push({id,teamId:tid,number,name:text(p.name,80,'選手名',true),position:p.position,year:text(p.year,20,'学年'),highSchool:text(p.highSchool,80,'出身高校'),goals:integer(p.goals,9999,'ゴール数'),starter:p.starter,photo});
  }
  if(total>MAX_TOTAL)throw Error('写真の合計は100MB以下にしてください');return next;
 }
 async function openDatabase(){return new Promise((resolve,reject)=>{const r=indexedDB.open('haishin-player-library',1);r.onupgradeneeded=()=>{r.result.createObjectStore('meta');r.result.createObjectStore('photos',{keyPath:'id'});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('別の管理ページを閉じてから再読み込みしてください'));});}
 function photo(id){return request(db.transaction('photos').objectStore('photos').get(id)).then(r=>r?.blob||null);}
 async function snapshot(){const tx=db.transaction(['meta','photos']);const [record,photos]=await Promise.all([request(tx.objectStore('meta').get('database')),request(tx.objectStore('photos').getAll())]);return {record,photos};}
 async function save(next,changes=[],replacePhotos=false){
  next=validate(next);next.revision=data.revision+1;next.updatedAt=new Date().toISOString();
  await new Promise((resolve,reject)=>{
   const tx=db.transaction(['meta','photos'],'readwrite');let problem;
   tx.oncomplete=resolve;tx.onabort=()=>reject(problem||tx.error||Error('保存に失敗しました。元の保存データは保持されています'));tx.onerror=()=>{};
   const store=tx.objectStore('meta'),read=store.get('database');read.onsuccess=()=>{
    const actual=read.result?.revision||0;if(actual!==data.revision){problem=Error('別のタブで更新されています。未保存の内容を控え、このページを再読み込みしてください');tx.abort();return;}
    store.put(next,'database');const images=tx.objectStore('photos');if(replacePhotos)images.clear();
    for(const change of changes){if(change.blob)images.put({id:change.id,blob:change.blob});else images.delete(change.id);}
   };
  });
  data=next;$('save-status').textContent='ブラウザーに保存済み · '+new Date(data.updatedAt).toLocaleString('ja-JP');
 }
 async function run(fn){if(busy)return;busy=true;$('workspace').inert=true;$('save-status').textContent='処理中…';tell('');try{await fn();}catch(e){console.error(e);tell(e.message||'処理に失敗しました',true);}finally{busy=false;$('workspace').inert=false;if(data)$('save-status').textContent='ブラウザーに保存済み · '+new Date(data.updatedAt).toLocaleString('ja-JP');}}
 function confirmDiscard(){return !(dirty||teamDirty)||confirm('未保存の編集を破棄しますか？保存済みデータは残ります。');}
 function markDirty(){dirty=true;$('dirty-status').textContent='未保存の変更があります';}
 function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function options(select,items,selected){select.replaceChildren();for(const t of items)select.add(new Option(t.name,t.id));if(items.some(t=>t.id===selected))select.value=selected;}
 function renderTeams(){
  if(!data.teams.some(t=>t.id===teamId))teamId=data.teams[0].id;
  const h=$('export-home').value,a=$('export-away').value;options($('team-select'),data.teams,teamId);options($('export-home'),data.teams,h||teamId);
  options($('export-away'),data.teams,a||data.teams.find(t=>t.id!==$('export-home').value)?.id);$('export-roster').disabled=data.teams.length<2;
  const t=data.teams.find(t=>t.id===teamId);$('team-name').value=t.name;$('team-short').value=t.shortName;$('team-color').value=t.color;teamDirty=false;
 }
 function invalidateBulk(){bulk=null;$('bulk-apply').disabled=true;$('bulk-preview').replaceChildren();}
 async function drawList(){
  const generation=++listGeneration;for(const url of listUrls)URL.revokeObjectURL(url);listUrls.length=0;
  const all=data.players.filter(p=>p.teamId===teamId),q=normalized($('search').value).toLowerCase(),position=$('position-filter').value;
  const players=all.filter(p=>(!position||p.position===position)&&(!q||normalized([p.number,p.name,p.highSchool].join(' ')).toLowerCase().includes(q))).sort((a,b)=>a.number-b.number);
  $('count').textContent=all.length+'名';$('empty-message').textContent=players.length?'':all.length?'条件に一致する選手がいません':'選手を追加するか、既存の名簿を取り込んでください';
  const body=$('player-rows');body.replaceChildren();
  for(const p of players){const row=body.insertRow();if(p.id===playerId)row.className='selected';const cell=row.insertCell();if(p.photo){const img=document.createElement('img');img.alt=p.name+'の写真';cell.append(img);photo(p.id).then(blob=>{if(!blob||generation!==listGeneration)return;const url=URL.createObjectURL(blob);listUrls.push(url);img.src=url;}).catch(()=>{});}else cell.textContent='—';
   for(const [i,v]of [p.position||'—',p.number,p.name,p.year||'—',p.highSchool||'—',p.goals].entries()){const td=row.insertCell();td.textContent=String(v);if(i===2)td.className='name';}
   const b=document.createElement('button');b.type='button';b.textContent='編集';b.dataset.edit=p.id;b.onclick=()=>run(async()=>{if(confirmDiscard()){renderTeams();invalidateBulk();await editPlayer(p);}});row.insertCell().append(b);
  }
 }
 function showPhoto(blob){if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=null;$('photo-preview').hidden=!blob;$('photo-placeholder').hidden=!!blob;if(blob){previewUrl=URL.createObjectURL(blob);$('photo-preview').src=previewUrl;}else $('photo-preview').removeAttribute('src');}
 async function editPlayer(player=null){const generation=++editorGeneration;playerId=player?.id||null;pendingPhoto=undefined;dirty=false;$('player-form').reset();$('dirty-status').textContent='';$('editor-title').textContent=player?'選手情報を編集':'選手を登録';$('delete-player').hidden=!player;
  $('number').value=player?.number??'';$('player-name').value=player?.name||'';$('position').value=player?.position||'';$('year').value=player?.year||'';$('high-school').value=player?.highSchool||'';$('goals').value=player?.goals??0;$('starter').checked=player?.starter||false;showPhoto(null);await drawList();
  if(player?.photo){const blob=await photo(player.id);if(generation===editorGeneration){showPhoto(blob);if(!blob)tell('写真データが見つかりません。バックアップから戻すか、写真を選び直してください',true);}}
 }
 async function inspectPhoto(blob){if(!TYPES.includes(blob.type)||!blob.size||blob.size>MAX_PHOTO)throw Error('写真はPNG／JPEG／WebP、1枚5MB以下にしてください');const bitmap=await createImageBitmap(blob);const okay=bitmap.width<=4096&&bitmap.height<=4096;bitmap.close();if(!okay)throw Error('写真の縦横は4096px以下にしてください');}
 const extension=type=>({'image/png':'png','image/jpeg':'jpg','image/webp':'webp'})[type];
 const photoPath=p=>'photos/'+p.id+'.'+extension(p.photo.type);
 async function backup(){
  const snap=await snapshot();if(snap.record.revision!==data.revision)throw Error('別のタブで更新されています。再読み込みしてからバックアップしてください');
  const zip=new JSZip();zip.file('database.json',JSON.stringify(snap.record,null,2));const images=new Map(snap.photos.map(p=>[p.id,p.blob]));
  for(const p of snap.record.players)if(p.photo){const blob=images.get(p.id);if(!blob)throw Error(p.name+'の写真が見つかりません。写真を選び直して保存してください');zip.file(photoPath(p),blob);}
  const blob=await zip.generateAsync({type:'blob',compression:'STORE'});download(blob,'player-database-'+new Date().toISOString().slice(0,10)+'.zip');tell('保存済みの選手情報と写真を書き出しました。'+((dirty||teamDirty||statsDirty)?'未保存の編集は含まれません。':''));
 }
 async function restore(file){
  if(file.size>105*1024*1024)throw Error('バックアップは105MB以下にしてください');
  const zip=await JSZip.loadAsync(file);const entries=Object.values(zip.files);if(entries.length>2101)throw Error('ファイル数が多すぎます');
  let expanded=0;for(const e of entries){const size=e._data?.uncompressedSize||0;expanded+=size;if(size>MAX_TOTAL||expanded>105*1024*1024)throw Error('バックアップの展開サイズが大きすぎます');}
  const json=zip.file('database.json');if(!json)throw Error('database.jsonがありません。この管理ページから保存したZIPを選択してください');
  const source=await json.async('string');if(source.length>5*1024*1024)throw Error('選手情報が大きすぎます');const next=validate(JSON.parse(source.replace(/^\uFEFF/,'')));const changes=[];
  for(const p of next.players)if(p.photo){const entry=zip.file(photoPath(p));if(!entry)throw Error(p.name+'の写真ファイルがありません');const bytes=await entry.async('uint8array');if(bytes.length!==p.photo.size)throw Error(p.name+'の写真サイズが一致しません');const blob=new Blob([bytes],{type:p.photo.type});await inspectPhoto(blob);changes.push({id:p.id,blob});}
  if(!confirm('現在の選手データベースを、'+next.teams.length+'チーム・'+next.players.length+'名のバックアップで置き換えます。未保存の編集も破棄します。よろしいですか？'))return;
  await save(next,changes,true);teamId=data.teams[0].id;renderTeams();$('stats-label').value=data.statsLabel;statsDirty=false;invalidateBulk();await editPlayer();tell('写真付きバックアップを読み込みました。試合操作画面のデータは変更していません');
 }
 function parseTSV(source){const rows=[];let row=[],cell='',quoted=false;for(let i=0;i<source.length;i++){const c=source[i];if(c==='"'){if(quoted&&source[i+1]==='"'){cell+='"';i++;}else if(quoted||cell==='')quoted=!quoted;else cell+=c;}else if(!quoted&&['\t','\r','\n'].includes(c)){row.push(cell);cell='';if(c!=='\t'){rows.push(row);row=[];if(c==='\r'&&source[i+1]==='\n')i++;}}else cell+=c;}if(quoted)throw Error('引用符が閉じられていません');row.push(cell);rows.push(row);return rows.filter(r=>r.some(c=>c.trim()));}
 function bulkCheck(){
  const rows=parseTSV($('bulk-text').value);if(rows.length&&/^(背番号|番号|number|no\.?)$/i.test(normalized(rows[0][0])))rows.shift();if(!rows.length||rows.length>100)throw Error('1〜100名分を貼り付けてください');
  const players=rows.map((cells,i)=>{if(cells.length<2||cells.length>7)throw Error((i+1)+'行目：2〜7列で貼り付けてください');const n=normalized(cells[0]),g=normalized(cells[5]||'0'),role=normalized(cells[6]||'').toLowerCase();if(!/^\d{1,3}$/.test(n)||!/^\d{1,4}$/.test(g))throw Error((i+1)+'行目：背番号・ゴール数は整数にしてください');if(!['','先発','控え','ベンチ','true','false','1','0','○','〇'].includes(role))throw Error((i+1)+'行目：先発または控えを指定してください');return {id:uid(),teamId,number:Number(n),name:cells[1].trim(),position:normalized(cells[2]||'').toUpperCase(),year:(cells[3]||'').trim(),highSchool:(cells[4]||'').trim(),goals:Number(g),starter:['先発','true','1','○','〇'].includes(role),photo:null};});
  const next=copy(data);next.players.push(...players);validate(next);bulk={teamId,players};$('bulk-preview').replaceChildren();const table=document.createElement('table'),head=table.createTHead().insertRow();for(const title of ['位置','番号','氏名','学年','出身高校','ゴール','区分']){const th=document.createElement('th');th.textContent=title;head.append(th);}const body=table.createTBody();for(const p of players){const tr=body.insertRow();for(const value of [p.position,p.number,p.name,p.year,p.highSchool,p.goals,p.starter?'先発':'控え'])tr.insertCell().textContent=String(value);}$('bulk-preview').append(table);$('bulk-apply').disabled=false;tell(players.length+'名を確認しました。まだ保存されていません');
 }
 function rosterTeam(id){const team=data.teams.find(t=>t.id===id);return {name:team.name,shortName:team.shortName,color:team.color,players:data.players.filter(p=>p.teamId===id).sort((a,b)=>a.number-b.number).map(p=>({id:p.id,number:p.number,name:p.name,position:p.position,starter:p.starter}))};}
 async function legacyImport(file){
  if(file.size>1000000)throw Error('名簿JSONは1MB以下にしてください');const source=JSON.parse((await file.text()).replace(/^\uFEFF/,''));if(source.format&&(source.format!=='haishin-roster'||source.version!==1))throw Error('未対応の名簿形式です');const registration=source.registration||source;
  if(!registration||!registration.home||!registration.away)throw Error('HOME・AWAYを含む既存の名簿JSONを選択してください');const next=copy(data);let added=0,updated=0;
  for(const side of ['home','away']){const incoming=registration[side];const name=text(incoming.name,80,'チーム名',true);if(!Array.isArray(incoming.players)||incoming.players.length>100)throw Error('各チーム100名以下の名簿を選択してください');let team=next.teams.find(t=>t.name===name);if(!team){team={id:uid(),name,shortName:incoming.shortName||name.slice(0,20),color:incoming.color||(side==='home'?'#3a99d6':'#f5d321')};next.teams.push(team);}
   const importedIds=new Set();for(const item of incoming.players){const id=typeof item.id==='string'&&/^[-a-zA-Z0-9_]{1,80}$/.test(item.id)?item.id:uid();if(importedIds.has(id))throw Error('取り込み名簿の選手IDが重複しています');importedIds.add(id);const existing=next.players.find(p=>p.id===id);if(existing&&existing.teamId!==team.id)throw Error('別チームの選手IDと重複しています');const player={...(existing||{year:'',highSchool:'',goals:0,photo:null}),id,teamId:team.id,number:item.number,name:item.name,position:item.position||'',starter:item.starter};if(existing){next.players[next.players.indexOf(existing)]=player;updated++;}else{next.players.push(player);added++;}}
  }
  validate(next);if(!confirm('選手'+added+'名を追加、'+updated+'名の基本情報を更新します。写真・学年・高校・ゴール数は保持します。続けますか？'))return;await save(next);renderTeams();invalidateBulk();await editPlayer();tell('既存名簿を取り込みました。新規選手の追加情報と写真を登録できます');
 }
 function bind(){
  $('team-select').onchange=()=>run(async()=>{if(!confirmDiscard()){$('team-select').value=teamId;return;}teamId=$('team-select').value;renderTeams();invalidateBulk();await editPlayer();});
  $('new-team').onclick=()=>run(async()=>{if(!confirmDiscard())return;const name=prompt('追加するチームの正式名称');if(!name?.trim())return;const next=copy(data),id=uid();next.teams.push({id,name:name.trim(),shortName:name.trim().slice(0,20),color:'#3a99d6'});await save(next);teamId=id;renderTeams();invalidateBulk();await editPlayer();$('team-details').open=true;tell('チームを追加しました');});
  $('team-form').oninput=()=>{teamDirty=true;};
  $('team-form').onsubmit=e=>{e.preventDefault();run(async()=>{const next=copy(data),t=next.teams.find(t=>t.id===teamId);Object.assign(t,{name:$('team-name').value,shortName:$('team-short').value,color:$('team-color').value});await save(next);renderTeams();tell('チーム情報を保存しました');});};
  $('delete-team').onclick=()=>run(async()=>{if(data.teams.length===1)throw Error('最後のチームは削除できません');if(data.players.some(p=>p.teamId===teamId))throw Error('選手が登録されています。先に対象選手を削除してください');if(!confirm('このチームを削除しますか？'))return;const next=copy(data);next.teams=next.teams.filter(t=>t.id!==teamId);await save(next);renderTeams();invalidateBulk();await editPlayer();tell('チームを削除しました');});
  $('stats-label').oninput=()=>{statsDirty=true;};$('stats-form').onsubmit=e=>{e.preventDefault();run(async()=>{const next=copy(data);next.statsLabel=$('stats-label').value;await save(next);statsDirty=false;tell('ゴール数の集計対象を保存しました');});};
  $('search').oninput=()=>drawList();$('position-filter').onchange=()=>drawList();
  $('new-player').onclick=()=>run(async()=>{if(confirmDiscard()){renderTeams();await editPlayer();}});$('cancel-player').onclick=()=>run(async()=>{if(confirmDiscard()){renderTeams();await editPlayer();}});
  $('player-form').oninput=e=>{if(e.target.id!=='photo-file')markDirty();};
  $('photo-file').onchange=e=>{const file=e.target.files[0];if(!file)return;run(async()=>{await inspectPhoto(file);pendingPhoto=new Blob([file],{type:file.type});pendingPhoto.originalName=file.name;showPhoto(pendingPhoto);markDirty();});};
  $('remove-photo').onclick=()=>{pendingPhoto=null;$('photo-file').value='';showPhoto(null);markDirty();};
  $('player-form').onsubmit=e=>{e.preventDefault();run(async()=>{
   const next=copy(data),id=playerId||uid(),existing=next.players.find(p=>p.id===id);const player={id,teamId,number:Number($('number').value),name:$('player-name').value,position:$('position').value,year:$('year').value,highSchool:$('high-school').value,goals:Number($('goals').value),starter:$('starter').checked,photo:existing?.photo||null};const changes=[];
   if(pendingPhoto===null){player.photo=null;changes.push({id});}else if(pendingPhoto){player.photo={type:pendingPhoto.type,size:pendingPhoto.size,name:pendingPhoto.originalName||'photo'};changes.push({id,blob:pendingPhoto});}
   if(existing)next.players[next.players.indexOf(existing)]=player;else next.players.push(player);await save(next,changes);invalidateBulk();await editPlayer(data.players.find(p=>p.id===id));tell('選手情報を保存しました');
  });};
  $('delete-player').onclick=()=>run(async()=>{const p=data.players.find(p=>p.id===playerId);if(!p||!confirm(p.name+'と写真を削除しますか？'))return;const next=copy(data);next.players=next.players.filter(p=>p.id!==playerId);await save(next,[{id:playerId}]);invalidateBulk();await editPlayer();tell('選手を削除しました');});
  $('bulk-text').oninput=invalidateBulk;$('bulk-check').onclick=()=>run(async()=>{invalidateBulk();bulkCheck();});$('bulk-apply').onclick=()=>run(async()=>{if(!bulk||bulk.teamId!==teamId)throw Error('取り込み内容を再確認してください');const next=copy(data);next.players.push(...bulk.players);await save(next);invalidateBulk();await drawList();tell('選手を一括追加しました');});
  $('backup').onclick=()=>run(backup);$('restore').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)run(()=>restore(file));};
  $('legacy-import').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)run(async()=>{if(!confirmDiscard())return;await legacyImport(file);});};
  $('export-roster').onclick=()=>run(async()=>{const home=$('export-home').value,away=$('export-away').value;if(home===away)throw Error('HOMEとAWAYは別のチームを選択してください');const roster={format:'haishin-roster',version:1,registration:{title:data.statsLabel,home:rosterTeam(home),away:rosterTeam(away)}};download(new Blob([JSON.stringify(roster,null,2)],{type:'application/json'}),'roster.json');tell('試合用の名簿を保存しました。追加プロフィールと写真は写真付きZIPで保存してください');});
  window.addEventListener('beforeunload',e=>{if(dirty||teamDirty||statsDirty){e.preventDefault();e.returnValue='';}});
  window.addEventListener('pagehide',()=>{if(previewUrl)URL.revokeObjectURL(previewUrl);for(const url of listUrls)URL.revokeObjectURL(url);});
 }
 (async()=>{try{if(!window.JSZip)throw Error('vendor/jszip.min.jsを読み込めません。配布ファイルをそろえてください');db=await openDatabase();db.onversionchange=()=>{db.close();$('workspace').inert=true;tell('別のページで保存領域が更新されました。再読み込みしてください',true);};const saved=await request(db.transaction('meta').objectStore('meta').get('database'));if(saved)data=validate(saved);else{data=fresh();await save(data);}teamId=data.teams[0].id;bind();renderTeams();$('stats-label').value=data.statsLabel;await editPlayer();$('save-status').textContent='ブラウザーに保存済み · '+new Date(data.updatedAt).toLocaleString('ja-JP');$('workspace').inert=false;window.PlayerDatabaseReady=true;}catch(e){console.error(e);tell('選手データベースを開けません：'+e.message+'。保存データは消していません。',true);$('save-status').textContent='保存領域を確認してください';}})();
})();
