(() => {
 'use strict';
 const $=id=>document.getElementById(id),copy=v=>structuredClone(v);
 const templates={
  '4-4-2':[[1,'GK',90],[4,'DF',70],[4,'MF',44],[2,'FW',18]],
  '4-3-3':[[1,'GK',90],[4,'DF',70],[3,'MF',45],[3,'FW',18]],
  '4-2-3-1':[[1,'GK',91],[4,'DF',73],[2,'MF',54],[3,'MF',34],[1,'FW',13]],
  '3-5-2':[[1,'GK',90],[3,'DF',70],[5,'MF',44],[2,'FW',18]],
  '3-4-3':[[1,'GK',90],[3,'DF',70],[4,'MF',44],[3,'FW',18]],
  '5-4-1':[[1,'GK',90],[5,'DF',70],[4,'MF',44],[1,'FW',18]]
 };
 function blank(formation='4-4-2'){
  if(!templates[formation])throw Error('未対応のフォーメーションです');
  const slots=[];templates[formation].forEach(([count,role,y],row)=>{for(let i=0;i<count;i++)slots.push({id:'r'+row+'p'+i,role,x:count===1?50:count===2?32+36*i:count===3?23+27*i:12+76*i/(count-1),y,playerId:null});});
  return {formation,custom:false,slots};
 }
 function sync(team){if(team.lineup){const ids=new Set(team.lineup.slots.map(s=>s.playerId).filter(Boolean));team.players.forEach(p=>p.starter=ids.has(p.id));}}
 function derive(team,formation=team.lineup?.formation||'4-4-2'){
  const next=blank(formation),used=new Set();const candidates=team.lineup?team.lineup.slots.map(s=>team.players.find(p=>p.id===s.playerId)).filter(Boolean):team.players.filter(p=>p.starter);
  for(const slot of next.slots){const p=candidates.find(p=>!used.has(p.id)&&p.position===slot.role);if(p){slot.playerId=p.id;used.add(p.id);}}
  for(const slot of next.slots)if(!slot.playerId){const p=candidates.find(p=>!used.has(p.id));if(p){slot.playerId=p.id;used.add(p.id);}}
  return next;
 }
 function current(team){return team.lineup?copy(team.lineup):derive(team);}
 function reconcile(team){
  if(!team.lineup){team.lineup=derive(team);sync(team);return;}
  const ids=new Set(team.players.filter(p=>p.starter).map(p=>p.id));team.lineup.slots.forEach(s=>{if(!ids.has(s.playerId))s.playerId=null;});
  const used=new Set(team.lineup.slots.map(s=>s.playerId).filter(Boolean));
  for(const p of team.players.filter(p=>p.starter&&!used.has(p.id))){const slot=team.lineup.slots.find(s=>!s.playerId&&s.role===p.position)||team.lineup.slots.find(s=>!s.playerId);if(slot){slot.playerId=p.id;used.add(p.id);}}
  sync(team);
 }
 function validateTeam(team){
  if(team.libraryTeamId!==undefined&&(typeof team.libraryTeamId!=='string'||!team.libraryTeamId||team.libraryTeamId.length>80))throw Error('データベース参照が不正です');
  for(const p of team.players){if(p.profile!==undefined){const q=p.profile;if(!q||typeof q!=='object'||!['year','highSchool','statsLabel','databaseUpdatedAt'].every(k=>typeof q[k]==='string')||q.year.length>20||q.highSchool.length>80||q.statsLabel.length>100||q.databaseUpdatedAt.length>40||!Number.isInteger(q.goals)||q.goals<0||q.goals>9999||!(q.photoId===null||q.photoId===p.id))throw Error('選手プロフィールが不正です');}}
  const line=team.lineup;if(line===undefined)return;
  if(!line||!templates[line.formation]||typeof line.custom!=='boolean'||!Array.isArray(line.slots)||line.slots.length!==11)throw Error('配置データの形式が不正です');
  const slotIds=new Set(),players=new Set();for(const s of line.slots){if(!s||typeof s.id!=='string'||!s.id||s.id.length>30||slotIds.has(s.id)||!['GK','DF','MF','FW'].includes(s.role)||![s.x,s.y].every(n=>Number.isFinite(n)&&n>=0&&n<=100))throw Error('配置枠・座標が不正です');slotIds.add(s.id);if(s.playerId!==null){const p=team.players.find(p=>p.id===s.playerId);if(!p||players.has(s.playerId))throw Error('配置選手の重複、または名簿にない選手です');players.add(p.id);}}
  if(team.players.some(p=>p.starter!==players.has(p.id)))throw Error('先発区分とピッチの配置が一致しません');
 }
 window.LineupModel={blank,current,derive,reconcile,sync,validateTeam};
 let api,side='home',slotId='r0p0',library=null,loading=false,lastPhotoUrl,photoRequest=0,drag=null;
 const note=(text,error=false)=>{if($('lineup-status')){$('lineup-status').textContent=text;$('lineup-status').className=error?'error':'note';}};
 function draft(){return api.get();}
 function apply(next,text){api.set(next);if(text)note(text);}
 const libraryTeam=()=>library?.teams.find(t=>t.id===$('library-team').value);
 const dbPlayer=id=>library?.players.find(p=>p.id===id);
 function hydrate(p,starter=false){return {id:p.id,number:String(p.number),name:p.name,position:p.position,starter,profile:{year:p.year,highSchool:p.highSchool,goals:p.goals,statsLabel:library.statsLabel,photoId:p.photo?p.id:null,databaseUpdatedAt:library.updatedAt}};}
 function libraryCheck(value){
  if(!value||value.format!=='haishin-player-database'||value.version!==1||!Array.isArray(value.teams)||!Array.isArray(value.players)||value.teams.length>20||value.players.length>2000||typeof value.statsLabel!=='string'||value.statsLabel.length>100||typeof value.updatedAt!=='string'||value.updatedAt.length>40)throw Error('選手データベースの形式が不正です');
  const teams=new Set(),ids=new Set(),numbers=new Set();
  for(const t of value.teams){if(!t||typeof t.id!=='string'||!/^[-a-zA-Z0-9_]{1,80}$/.test(t.id)||teams.has(t.id)||typeof t.name!=='string'||!t.name.trim()||t.name.length>80||typeof t.shortName!=='string'||!t.shortName.trim()||t.shortName.length>20)throw Error('DBのチーム情報が不正です');teams.add(t.id);}
  for(const p of value.players){const key=p.teamId+':'+p.number;if(!p||typeof p.id!=='string'||!/^[-a-zA-Z0-9_]{1,80}$/.test(p.id)||ids.has(p.id)||!teams.has(p.teamId)||numbers.has(key)||!Number.isInteger(p.number)||p.number<0||p.number>999||typeof p.name!=='string'||!p.name.trim()||p.name.length>80||!['','GK','DF','MF','FW'].includes(p.position)||typeof p.year!=='string'||p.year.length>20||typeof p.highSchool!=='string'||p.highSchool.length>80||!Number.isInteger(p.goals)||p.goals<0||p.goals>9999)throw Error('DBの選手情報が不正です');ids.add(p.id);numbers.add(key);}
  return value;
 }
 function openLibrary(){return new Promise((resolve,reject)=>{const r=indexedDB.open('haishin-player-library');let absent=false;r.onupgradeneeded=()=>{absent=true;r.transaction.abort();};r.onerror=()=>reject(absent?Error('選手データベースがありません。同じブラウザーで選手管理ページに登録するか、写真付きZIPを読み込んでください'):r.error);r.onsuccess=()=>{const db=r.result;if(!db.objectStoreNames.contains('meta')||!db.objectStoreNames.contains('photos')){db.close();reject(Error('選手データベースの保存形式を確認してください'));}else resolve(db);};r.onblocked=()=>reject(Error('選手管理ページを閉じて再試行してください'));});}
 async function loadLibrary(){if(loading)return;loading=true;$('library-refresh').disabled=true;try{
  const db=await openLibrary();const value=await new Promise((resolve,reject)=>{const tx=db.transaction('meta'),r=tx.objectStore('meta').get('database');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);tx.oncomplete=()=>db.close();tx.onabort=()=>db.close();});
  const next=libraryCheck(value);library=next;const selected=$('library-team').value||draft()?.home.libraryTeamId;$('library-team').replaceChildren();for(const t of library.teams)$('library-team').add(new Option(t.name,t.id));if(library.teams.some(t=>t.id===selected))$('library-team').value=selected;else{const tokyo=library.teams.find(t=>t.name.includes('東京大学'));if(tokyo)$('library-team').value=tokyo.id;}
  $('library-notice').textContent=library.teams.length+'チーム・'+library.players.length+'名を読み込みました。「HOMEに使用」で選択方式へ切り替えます。更新は「選択済み選手をDBから更新」で反映します。';render(draft());
 }catch(e){$('library-notice').textContent=e.message;note(e.message,true);}finally{loading=false;$('library-refresh').disabled=false;}}
 function selectLibrary(){try{
  const team=libraryTeam();if(!team)throw Error('先に選手データベースを読み込んでください');const next=draft(),home=next.home;
  if(home.players.length&&home.libraryTeamId!==team.id&&!confirm('HOME名簿をDB選択方式に切り替えます。DBに同じIDがある選手は引き継ぎ、それ以外のHOME選手と配置は外します。時計・得点・AWAY名簿は変更しません。続けますか？'))return;
  const candidates=library.players.filter(p=>p.teamId===team.id),ids=new Set(candidates.map(p=>p.id));home.players=home.players.filter(p=>ids.has(p.id)).map(p=>hydrate(candidates.find(x=>x.id===p.id),p.starter));home.libraryTeamId=team.id;home.name=team.name;home.shortName=team.shortName;
  if(home.lineup)home.lineup.slots.forEach(s=>{if(!ids.has(s.playerId))s.playerId=null;});reconcile(home);side='home';apply(next,'HOMEをDB選択方式にしました。ピッチの枠を押して選手を選び、最後に「登録を確定」を押してください');
 }catch(e){note(e.message,true);}}
 function refreshSelected(){try{if(!library)throw Error('先にDBを再読込してください');const next=draft(),home=next.home;if(!home.libraryTeamId)throw Error('HOMEに使用するDBチームを選択してください');const missing=[];home.players=home.players.map(p=>{const source=dbPlayer(p.id);if(!source||source.teamId!==home.libraryTeamId){missing.push(p.name);return p;}return hydrate(source,p.starter);});apply(next,'選択済み選手の情報をDBから更新しました。'+(missing.length?'DBにない選手は試合保存データを保持：'+missing.join('、'):'')+'「登録を確定」で反映します');}catch(e){note(e.message,true);}}
 function candidates(team){if(side==='home'&&team.libraryTeamId&&library){const available=library.players.filter(p=>p.teamId===team.libraryTeamId);const ids=new Set(available.map(p=>p.id));return [...available,...team.players.filter(p=>!ids.has(p.id))];}return team.players;}
 function assign(id){try{
  const next=draft(),team=next[side];if(!team.lineup)team.lineup=derive(team);const target=team.lineup.slots.find(s=>s.id===slotId);if(!target)return;
  if(id&&!team.players.some(p=>p.id===id)){const source=dbPlayer(id);if(side!=='home'||!source||source.teamId!==team.libraryTeamId)throw Error('選手が見つかりません');if(team.players.length>=100)throw Error('各チーム100名までです');team.players.push(hydrate(source));}
  const other=team.lineup.slots.find(s=>s.id!==target.id&&s.playerId===id);if(id&&other)other.playerId=target.playerId;target.playerId=id||null;sync(team);apply(next,'配置を更新しました。「登録を確定」で試合データに反映します');
 }catch(e){note(e.message,true);}}
 async function showProfile(team,slot){const token=++photoRequest;if(lastPhotoUrl){URL.revokeObjectURL(lastPhotoUrl);lastPhotoUrl=null;}$('lineup-photo').hidden=true;$('lineup-photo').removeAttribute('src');const p=team.players.find(p=>p.id===slot?.playerId);if(!p){$('lineup-profile').textContent='この枠に割り当てる選手を選択してください';return;}
  const q=p.profile;$('lineup-profile').textContent=p.name+'　'+(q?[q.year||'学年未登録',q.highSchool||'出身高校未登録',q.goals+'ゴール'+(q.statsLabel?'（'+q.statsLabel+'）':'')].join(' / '):'追加情報なし（試合操作画面で登録した選手）');
  if(!q?.photoId)return;try{const db=await openLibrary();const blob=await new Promise((resolve,reject)=>{const tx=db.transaction('photos'),r=tx.objectStore('photos').get(q.photoId);r.onsuccess=()=>resolve(r.result?.blob);r.onerror=()=>reject(r.error);tx.oncomplete=()=>db.close();tx.onabort=()=>db.close();});if(token!==photoRequest||!blob)return;lastPhotoUrl=URL.createObjectURL(blob);$('lineup-photo').src=lastPhotoUrl;$('lineup-photo').hidden=false;}catch{/* 保存済みプロフィールは画像の有無に関わらず維持する。 */}}
 function render(teamDraft){if(!api||!teamDraft)return;const team=teamDraft[side],line=current(team),players=candidates(team).slice().sort((a,b)=>Number(a.number)-Number(b.number));if(!line.slots.some(s=>s.id===slotId))slotId=line.slots[0].id;
  $('lineup-side').value=side;$('lineup-formation').value=line.formation;$('lineup-team-name').textContent=team.name+'　↑ 攻撃方向';
  const assigned=line.slots.filter(s=>s.playerId).length;$('lineup-count').textContent='配置 '+assigned+' / 11名'+(line.custom?'・位置調整あり':'')+(team.lineup?'':'・旧名簿の先発から仮配置');
  $('lineup-pitch').replaceChildren();for(const slot of line.slots){const p=team.players.find(p=>p.id===slot.playerId),b=document.createElement('button');b.type='button';b.className='pitch-player'+(slot.id===slotId?' selected':'');b.dataset.slot=slot.id;if(line.slots.filter(s=>s.role===slot.role&&s.y===slot.y).length>=5)b.style.width='17%';b.style.left=slot.x+'%';b.style.top=slot.y+'%';b.setAttribute('aria-label',slot.role+' '+(p?p.number+' '+p.name:'未配置'));b.setAttribute('aria-pressed',String(slot.id===slotId));b.title=slot.role+' '+(p?p.number+' '+p.name:'未配置');
   const role=document.createElement('small');role.textContent=slot.role;const number=document.createElement('strong');number.textContent=p?String(p.number):'＋';const name=document.createElement('span');name.textContent=p?p.name:'選手を選択';b.append(role,number,name);b.onclick=()=>{if(drag?.moved)return;slotId=slot.id;render(draft());};b.onpointerdown=e=>{if(e.button!==0||!team.lineup)return;drag={id:slot.id,x:e.clientX,y:e.clientY,moved:false};};$('lineup-pitch').append(b);
  }
  const slot=line.slots.find(s=>s.id===slotId);$('lineup-slot-label').textContent=slot.role+'の選手';$('lineup-player').replaceChildren(new Option('未配置',''));for(const p of players){const source=team.players.some(x=>x.id===p.id);$('lineup-player').add(new Option((p.position||'未設定')+' / '+p.number+' / '+p.name+(!source&&side==='home'?'（DB）':''),p.id));}$('lineup-player').value=slot.playerId||'';$('lineup-x').value=slot.x;$('lineup-y').value=slot.y;showProfile(team,slot);
  const linked=!!teamDraft.home.libraryTeamId;if(linked)$('home-manual-editor').open=false;$('home-add-manual').hidden=linked;document.querySelectorAll('#home-rows input,#home-rows select,#home-rows button').forEach(el=>el.disabled=linked);
  const opt=$('bulk-team').querySelector('option[value=home]');opt.disabled=linked;if(linked&&$('bulk-team').value==='home'){$('bulk-team').value='away';$('bulk-team').dispatchEvent(new Event('input',{bubbles:true}));}
  $('library-use').disabled=!libraryTeam();$('library-update').disabled=!linked||!library;$('library-unlink').disabled=!linked;
  renderBench(teamDraft.home);
 }
 function renderBench(home){const host=$('library-bench');host.replaceChildren();if(!home.libraryTeamId){host.textContent='「HOMEに使用」を押すと、DBの選手を先発・控えに選べます。';return;}
  const available=library?.players.filter(p=>p.teamId===home.libraryTeamId)||[];if(!available.length){host.textContent='DBを再読込するか、選手管理ページで選手を登録してください。試合に保存済みの選手と配置は保持しています。';return;}
  for(const p of available.slice().sort((a,b)=>a.number-b.number)){const selected=home.players.find(x=>x.id===p.id),label=document.createElement('label'),box=document.createElement('input');label.className='bench-choice';box.type='checkbox';box.dataset.bench=p.id;box.checked=!!selected;box.disabled=!!selected?.starter;box.onchange=()=>{try{const next=draft(),team=next.home;if(box.checked){if(!team.players.some(x=>x.id===p.id))team.players.push(hydrate(p));}else team.players=team.players.filter(x=>x.id!==p.id);apply(next,'控えメンバーを変更しました。「登録を確定」で反映します');}catch(e){note(e.message,true);render(draft());}};label.append(box,document.createTextNode((selected?.starter?'先発 ':'控え ')+(p.position||'—')+' / '+p.number+' / '+p.name));host.append(label);}
 }
 function changePosition(){try{const next=draft(),team=next[side];if(!team.lineup)team.lineup=derive(team);const slot=team.lineup.slots.find(s=>s.id===slotId),x=Number($('lineup-x').value),y=Number($('lineup-y').value);if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>100||y<0||y>100)throw Error('座標は0〜100で入力してください');slot.x=x;slot.y=y;team.lineup.custom=true;sync(team);apply(next,'選手の位置を調整しました。「登録を確定」で保存します');}catch(e){note(e.message,true);}}
 window.LineupEditor={
  init(callbacks){api=callbacks;
   $('library-refresh').onclick=loadLibrary;$('library-team').onchange=()=>render(draft());$('library-use').onclick=selectLibrary;$('library-update').onclick=refreshSelected;
   $('library-unlink').onclick=()=>{if(confirm('DB選択方式を解除し、現在の試合名簿を手入力で編集できるようにしますか？DB本体は変更しません。')){const next=draft();delete next.home.libraryTeamId;apply(next,'DB連携を解除しました。試合に保存したプロフィールは保持しています');}};
   $('lineup-confirm').onclick=()=>document.querySelector('[data-action=registration]').click();
   $('lineup-side').onchange=()=>{side=$('lineup-side').value;render(draft());};$('lineup-player').onchange=()=>assign($('lineup-player').value);
   $('lineup-formation').onchange=()=>{try{const next=draft(),team=next[side];team.lineup=derive(team,$('lineup-formation').value);sync(team);apply(next,'フォーメーションを変更しました。選手の配置を確認し、「登録を確定」で保存してください');}catch(e){note(e.message,true);}};
   $('lineup-clear').onclick=()=>{if(confirm('選択中チームのピッチ配置を外し、全員を控えにしますか？名簿からは削除しません。')){const next=draft(),team=next[side];team.lineup=blank(current(team).formation);sync(team);apply(next,'配置を解除しました');}};
   $('lineup-x').onchange=changePosition;$('lineup-y').onchange=changePosition;
   document.addEventListener('pointermove',e=>{if(!drag)return;if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>6)drag.moved=true;});
   document.addEventListener('pointerup',e=>{const previous=drag;drag=null;if(!previous?.moved)return;const rect=$('lineup-pitch').getBoundingClientRect();if(!rect.width||!rect.height)return;const next=draft(),team=next[side],slot=team.lineup?.slots.find(s=>s.id===previous.id);if(!slot)return;slot.x=Math.max(12,Math.min(88,(e.clientX-rect.left)*100/rect.width));slot.y=Math.max(9,Math.min(91,(e.clientY-rect.top)*100/rect.height));team.lineup.custom=true;slotId=slot.id;apply(next,'ドラッグした位置を下書きに反映しました');});
   document.addEventListener('pointercancel',()=>{drag=null;});
   window.addEventListener('pagehide',()=>{if(lastPhotoUrl)URL.revokeObjectURL(lastPhotoUrl);});
   // 初回の読込は参照のみ。HOME名簿を変更するには明示的に「HOMEに使用」を押す。
   loadLibrary();
  },render,reconcile
 };
})();
