(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const rows={'4-4-2':[[1,'GK'],[4,'DF'],[4,'MF'],[2,'FW']],'4-3-3':[[1,'GK'],[4,'DF'],[3,'MF'],[3,'FW']],'4-2-3-1':[[1,'GK'],[4,'DF'],[2,'MF'],[3,'MF'],[1,'FW']],'3-5-2':[[1,'GK'],[3,'DF'],[5,'MF'],[2,'FW']],'3-4-3':[[1,'GK'],[3,'DF'],[4,'MF'],[3,'FW']],'5-4-1':[[1,'GK'],[5,'DF'],[4,'MF'],[1,'FW']]};
 const positions=formation=>{if(!rows[formation])throw Error('未対応のフォーメーションです');const slots=[];rows[formation].forEach(([count,role],row)=>{for(let order=0;order<count;order++)slots.push({id:'r'+row+'p'+order,row,order,count,role});});return slots;};
 let config,session=null,pending=null,ackTimer,sessionTimer,displayTimer,lastSent=0,lastReceived=0;const seen=new Set();
 const notice=text=>{if(config?.control)$('formation-status').textContent=text;};
 function snapshot(side,direction){
  const state=config.getState(),team=state?.registration[side];if(!team)throw Error('チーム情報がありません');const formation=team.lineup?.formation||'4-4-2',slots=positions(formation),players=[];
  if(team.lineup){for(const [index,slot]of team.lineup.slots.entries()){const player=team.players.find(p=>p.id===slot.playerId);if(!player)continue;const canonical=slots.findIndex(p=>p.id===slot.id);players.push({slot:canonical<0?index:canonical,position:slot.role,name:player.name,year:player.year??player.profile?.year??''});}}
  else{const candidates=team.players.filter(p=>p.starter),used=new Set();for(let index=0;index<slots.length;index++){const player=candidates.find(p=>!used.has(p.id)&&p.position===slots[index].role)||candidates.find(p=>!used.has(p.id));if(player){used.add(player.id);players.push({slot:index,position:slots[index].role,name:player.name,year:player.year??player.profile?.year??''});}}}
  if(!players.length)throw Error('表示する選手がいません。配置を登録・確定してください');return {side,direction,team:team.name,formation,players};
 }
 function send(kind,body={},expiresAt=Date.now()+5000){
  if(!config.canSend())throw Error('通信接続後に「この画面で操作を開始」を押してください');const createdAt=Math.max(Date.now(),lastSent+1);lastSent=createdAt;if(expiresAt<=createdAt)return;
  const event={version:1,id:crypto.randomUUID(),kind,createdAt,expiresAt,...body};clearTimeout(ackTimer);pending=event.id;notice('フォーメーションを送信中…');
  config.send(config.topic,event,error=>{if(pending!==event.id)return;if(error){pending=null;clearTimeout(ackTimer);notice('フォーメーションを送信できませんでした。接続を確認してください');}else notice('送信しました。表示画面の受信を確認中…');});
  if(pending===event.id)ackTimer=setTimeout(()=>{if(pending===event.id)notice('表示画面の受信を確認できません。同じルームのOBS表示を開いてください');},5000);
 }
 function show(){try{if(config.hasChanges?.())throw Error('名簿・配置に未確定の変更があります。「登録を確定」を押してから表示してください');const side=$('formation-team').value,direction=$('formation-direction').value,duration=Number($('formation-duration').value);if(!['home','away'].includes(side)||!['left','right'].includes(direction)||![10000,15000,30000,60000].includes(duration))throw Error('表示設定が不正です');const body=snapshot(side,direction),expiresAt=Date.now()+duration;send('show',body,expiresAt);session={side,direction,expiresAt,fingerprint:JSON.stringify(body)};clearTimeout(sessionTimer);sessionTimer=setTimeout(()=>{session=null;},duration);}catch(e){notice(e.message);}}
 function hide(){try{send('hide');session=null;clearTimeout(sessionTimer);}catch(e){notice(e.message);}}
 function refresh(){if(!config?.control||!session||!config.canSend())return;if(session.expiresAt<=Date.now()){session=null;return;}try{const body=snapshot(session.side,session.direction),fingerprint=JSON.stringify(body);if(fingerprint===session.fingerprint)return;send('show',body,session.expiresAt);session.fingerprint=fingerprint;}catch(e){notice(e.message);}}
 function hideDisplay(){if(config.control)return;clearTimeout(displayTimer);$('formation-overlay').classList.remove('visible');document.body.classList.remove('formation-on');$('formation-overlay').setAttribute('aria-hidden','true');}
 function valid(event){
  const now=Date.now();if(!event||event.version!==1||typeof event.id!=='string'||!event.id||event.id.length>80||!['show','hide'].includes(event.kind)||!Number.isSafeInteger(event.createdAt)||!Number.isSafeInteger(event.expiresAt)||event.createdAt>now+5000||event.expiresAt<=now||event.expiresAt<=event.createdAt||event.expiresAt-event.createdAt>60000||event.createdAt<lastReceived||seen.has(event.id))return false;
  if(event.kind==='hide')return true;if(!['home','away'].includes(event.side)||!['left','right'].includes(event.direction)||typeof event.team!=='string'||!event.team.trim()||event.team.length>80||!rows[event.formation]||!Array.isArray(event.players)||event.players.length<1||event.players.length>11)return false;
  const ids=new Set();for(const p of event.players){if(!p||!Number.isInteger(p.slot)||p.slot<0||p.slot>10||ids.has(p.slot)||!['GK','DF','MF','FW'].includes(p.position)||typeof p.name!=='string'||!p.name.trim()||p.name.length>80||typeof p.year!=='string'||p.year.length>20)return false;ids.add(p.slot);}return true;
 }
 function draw(event){const root=$('formation-overlay'),host=$('formation-players'),layout=positions(event.formation);host.replaceChildren();root.dataset.direction=event.direction;root.dataset.team=event.side;root.dataset.formation=event.formation;$('formation-team-title').textContent=event.team;$('formation-arrow').textContent=event.direction==='left'?'←':'→';
  for(const p of event.players){const slot=layout[p.slot],groups=rows[event.formation].length,x=event.direction==='left'?86-slot.row*70/(groups-1):14+slot.row*70/(groups-1),y=slot.count===1?46:slot.count===2?28+36*slot.order:slot.count===3?20+26*slot.order:slot.count===4?17+19*slot.order:16+15*slot.order;
   const card=document.createElement('div');card.className='formation-player';card.style.left=x+'%';card.style.top=y+'%';card.style.width=(groups>=5?17:21)+'%';card.dataset.slot=String(p.slot);card.title=p.position+' '+p.name+(p.year?'（'+p.year+'）':'');
   const position=document.createElement('span');position.className='formation-position '+p.position.toLowerCase();position.textContent=p.position;const name=document.createElement('span');name.className='formation-name';name.textContent=p.name;const year=document.createElement('span');year.className='formation-year';year.textContent=p.year?'（'+p.year+'）':'';card.append(position,name,year);host.append(card);
  }
  root.classList.add('visible');document.body.classList.add('formation-on');root.setAttribute('aria-hidden','false');clearTimeout(displayTimer);displayTimer=setTimeout(hideDisplay,event.expiresAt-Date.now());
 }
 function receive(topic,message){if(message.length>12000)return;try{const event=JSON.parse(message.toString());if(topic===config.ackTopic){if(config.control&&event?.id===pending){pending=null;clearTimeout(ackTimer);notice('表示画面の受信を確認しました');}return;}if(config.control||!valid(event))return;lastReceived=event.createdAt;seen.add(event.id);if(seen.size>200)seen.delete(seen.values().next().value);if(event.kind==='hide')hideDisplay();else draw(event);config.send(config.ackTopic,{id:event.id},()=>{});}catch{/* 不正な表示データは無視する。 */}}
 window.FormationBroadcast={init(options){config=options;if(config.control){$('formation-show').onclick=show;$('formation-hide').onclick=hide;$('formation-team').onchange=()=>{$('formation-direction').value=$('formation-team').value==='home'?'left':'right';};}else hideDisplay();},receive,refresh};
})();
