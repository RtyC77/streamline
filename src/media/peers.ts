import type {MediaState,PeerMetric,RemoteScreen,ScreenMark,ScreenPoint,Signal,SignalBody,Snapshot,SwitchTiming} from '../types';
import {activeStreams} from '../types';
import {applyCaptureQuality,preferCodecs,tuneSender} from './capture';
import {defaultProfile,videoProfile,type CaptureProfile} from './profile';
import {validStill} from './still';
import {collectStats,type Counter} from './stats';
interface Peer {
 pc:RTCPeerConnection; id:string; outgoing:boolean; preview:boolean;
 connection:string; session:string; ice:RTCIceCandidateInit[]; pending:RTCIceCandidateInit[];
 iceTimer:ReturnType<typeof setTimeout>|null; counters:Map<string,Counter>;
 created:number; retries:number; restartAt:number; bitrate:number; negotiating:boolean; data:RTCDataChannel|null;
 timing:SwitchTiming;
 remote:MediaStream|null;
 frameTimer:ReturnType<typeof setTimeout>|null;
 economy:boolean; tuning:Promise<void>;
 poorSamples?: number;
 mark?: ScreenMark;
 videoSender?: RTCRtpSender;
 audioSender?: RTCRtpSender;
}
export class Peers {
 private peers=new Map<string,Peer>();
 private snapshot:Snapshot|null=null;
 private stream:MediaStream|null=null;
 private sourceChange: Promise<void> | null = null;
 private replacement: MediaStream | null = null;
 private localSession:string|null=null;
 private selected:string|null=null;
 private grid=false;
 private poster:string|null=null;
 private previews=new Set<string>();
 private profile:CaptureProfile=defaultProfile;
 private economy=false;
 private paused = false;
 private allowMarks = false;
 private lastRelayedMark = -Infinity;
 private lastSentMark = -Infinity;
 private qualityPending=false;
 private disposed=false;
 private queues=new Map<string,Promise<void>>();
 private failures=new Map<string,string>();
 private audio='Sem trilha';
 private statisticsRunning=false;
 private maintaining=false;
 private lastState:MediaState|null=null;
 constructor(private self:string,private clientId:string,private config:RTCConfiguration,
  private send:(s:Signal)=>Promise<void>,private update:(s:MediaState)=>void,
  private metrics:(m:PeerMetric[])=>void,private warn:(e:unknown)=>void,
  private preview:(session:string,image:string)=>void=()=>{}){}
 private key(id:string,outgoing:boolean){return `${outgoing?'out':'in'}:${id}`;}
 private incoming(session:string|null){
  return [...this.peers.values()].find(p=>!p.outgoing&&!p.preview&&p.session===session);
 }
 private watches(session:string){return this.grid||session===this.selected;}
 private emit(){
  const incoming=this.incoming(this.selected);
  const remote=incoming?.remote??null;
  const streams=this.snapshot?activeStreams(this.snapshot):[];
  const old=this.lastState;
  let connectionIssue=this.selected?this.failures.get(this.selected):undefined;
  if(incoming&&incoming.pc.connectionState!=='connected'&&(incoming.pc.connectionState==='failed'||Date.now()-incoming.created>=15_000)){
   const relay=this.config.iceServers?.some(s=>(Array.isArray(s.urls)?s.urls:[s.urls]).some(url=>/^turns?:/i.test(url)));
   connectionIssue=!incoming.pc.remoteDescription?'O transmissor ainda não respondeu à negociação. Confira a conexão dos dois participantes com a sala.':relay?'A conexão de mídia não foi estabelecida. Verifique o serviço TURN e a rede dos participantes.':'A conexão direta não foi estabelecida e esta sessão não tem TURN configurado. Algumas redes exigem TURN para assistir; atualizar a página não substitui essa configuração.';
  }
  let remoteScreens:MediaState['remoteScreens'];
  if(this.grid){
   const previous=old?.remoteScreens;
   const entries=streams.filter(s=>s.broadcaster_id!==this.self).map(({session_id:session})=>{
    const peer=this.incoming(session), before=previous?.[session];
    const screen:RemoteScreen={stream:peer?.remote??null,error:this.failures.get(session),mark:peer?.mark};
    return [session,before&&before.stream===screen.stream&&before.error===screen.error&&before.mark===screen.mark?before:screen] as const;
   });
   remoteScreens=previous&&Object.keys(previous).length===entries.length&&entries.every(([id,screen])=>previous[id]===screen)
    ?previous:Object.fromEntries(entries);
  }
  const state:MediaState={sharing:!!this.stream,selected:this.selected,remote,grid:this.grid,remoteScreens,captureAudio:this.audio,
   paused: this.paused,
   allowMarks: this.allowMarks,
   mark: incoming?.mark,
   suggestEconomy: !this.economy && [...this.peers.values()].some(p=>!p.outgoing&&!p.preview&&p.pc.connectionState==='connected'&&(p.poorSamples??0)>=2),
   suggestLowerQuality: !this.paused && (this.profile.resolution > 720 || this.profile.fps > 30) &&
    [...this.peers.values()].some(peer => peer.outgoing && !peer.economy &&
     peer.pc.connectionState === 'connected' && (peer.poorSamples ?? 0) >= 2),
   switching:!!this.selected&&!this.failures.has(this.selected)&&(incoming?incoming.frameTimer!==null:
    streams.some(s=>s.session_id===this.selected&&s.broadcaster_id!==this.self)),switchTiming:incoming?.timing,
   connectionIssue,
   audio:remote?(remote.getAudioTracks().some(track=>!track.muted)?'Trilha de áudio recebida':'Sem trilha de áudio'):this.audio,
   connections:[...this.peers.values()].filter(p=>p.outgoing&&!p.preview&&p.pc.connectionState==='connected').length,
   status:[...this.peers.values()].some(p=>!p.preview&&(p.pc.connectionState==='failed'||p.pc.connectionState==='disconnected'))?'Conexão perdida; tentando novamente':remote&&incoming?.pc.connectionState==='connected'?'Conexão de mídia estabelecida':this.stream?'Transmitindo':this.selected?'Conectando à tela':'Aguardando transmissão'};
  if(old&&Object.keys(state).every(k=>state[k as keyof MediaState]===old[k as keyof MediaState]))return;
  this.lastState=state;this.update(state);
 }
 configure(config:RTCConfiguration){this.config=config;for(const p of this.peers.values())p.pc.setConfiguration(config);}
 private close(key:string){
  const p=this.peers.get(key);if(!p)return;
  this.peers.delete(key);if(p.iceTimer)clearTimeout(p.iceTimer);
  this.cancelFrameTimer(p);
  p.remote?.getTracks().forEach(track=>track.stop());
  p.pc.ontrack=null;p.pc.onicecandidate=null;p.pc.onconnectionstatechange=null;p.pc.oniceconnectionstatechange=null;
  if(p.data){p.data.onopen=null;p.data.onmessage=null;p.data.onclose=null;p.data.close();}
  p.pc.close();this.balanceTracks();
 }
 private cancelFrameTimer(p:Peer){if(p.frameTimer!==null)clearTimeout(p.frameTimer);p.frameTimer=null;}
 private current(p:Peer){return !this.disposed&&this.peers.get(this.key(p.id,p.outgoing))===p;}
 private armSelection(p:Peer){
  this.cancelFrameTimer(p);
  p.frameTimer=setTimeout(()=>{if(this.current(p))this.failSelection(p);},25_000);
 }
 private failSelection(p:Peer){
  const relay=this.config.iceServers?.some(s=>(Array.isArray(s.urls)?s.urls:[s.urls]).some(url=>/^turns?:/i.test(url)));
  this.failures.set(p.session,!p.pc.remoteDescription?'O transmissor não respondeu. Escolha uma tela para tentar novamente.':!relay?'Não chegou imagem desta transmissão. Verifique a captura e a rede; esta sessão não tem TURN para redes que exigem relay. Escolha uma tela para tentar novamente.':'Não chegou imagem desta transmissão. Verifique a captura, a rede e o serviço TURN. Escolha uma tela para tentar novamente.');
  this.unwatch(p);this.emit();
 }
 private unwatch(p:Peer){
  void this.send(this.envelope(p,{kind:'unwatch'})).catch(this.warn);
  this.close(this.key(p.id,false));
 }
 requestSelect(session:string){
  if(this.disposed||(!this.grid&&this.lastState?.switching))return false;
  if(session===this.selected&&!this.failures.has(session))return false;
  if(!this.snapshot||!activeStreams(this.snapshot).some(s=>s.session_id===session))return false;
  this.select(session,true);this.connectWatched();this.emit();return true;
 }
 firstFrame(session:string,stream:MediaStream){
  const p=this.incoming(session);
  if(this.disposed||!p||stream!==p.remote||p.timing.firstFrameMs!==undefined)return;
  p.timing={...p.timing,firstFrameMs:Date.now()-p.created};this.cancelFrameTimer(p);this.emit();
 }
 private connectWatched(){
  if(this.disposed||!this.snapshot)return;
  for(const {broadcaster_id:id,session_id:session} of activeStreams(this.snapshot)){
   if(id===this.self||!this.watches(session)||this.failures.has(session))continue;
   const existing=this.peers.get(this.key(id,false));if(existing&&!existing.preview)continue;
   const p=this.create(id,crypto.randomUUID(),session,false);this.armSelection(p);
   void this.send(this.envelope(p,{kind:'watch',economy:this.economy})).catch(error=>{if(this.current(p)){this.failSelection(p);this.warn(error);}});
  }
 }
 setGrid(enabled:boolean){
  if(this.disposed||enabled===this.grid)return;
  this.grid=enabled;
  const streams=this.snapshot?activeStreams(this.snapshot):[];
  if(enabled&&!streams.some(s=>s.session_id===this.selected&&s.broadcaster_id!==this.self))
   this.selected=streams.find(s=>s.broadcaster_id!==this.self)?.session_id??this.selected;
  if(!enabled)this.closeUnwatched();
  this.connectWatched();this.emit();
 }
 private closeUnwatched(){
  for(const peer of this.peers.values())if(!peer.outgoing&&!peer.preview&&!this.watches(peer.session))this.unwatch(peer);
  for(const session of this.failures.keys())if(!this.watches(session))this.failures.delete(session);
 }
 setEconomy(enabled:boolean){
  this.economy=enabled;
  this.qualityPending=true;
  for (const peer of this.peers.values()) if (!peer.outgoing) peer.poorSamples = 0;
  this.emit();
 }
 private async sendQuality(){
  const incoming=[...this.peers.values()].filter(p=>!p.outgoing&&!p.preview);
  if(!incoming.length||!this.qualityPending)return;
  this.qualityPending=false;
  await Promise.all(incoming.map(p=>this.send(this.envelope(p,{kind:'viewer-quality',economy:this.economy}))
   .catch(()=>{if(this.current(p))this.qualityPending=true;})));
 }
 private outgoingProfile(p:Peer):CaptureProfile{
  return p.economy?{...this.profile,resolution:480,fps:24}:this.profile;
 }
 private bitrateLimits(p:Peer){
  const profile=videoProfile(this.outgoingProfile(p));
  return p.economy?{bitrate:800_000,minBitrate:400_000}:profile;
 }
 private tunePeer(p:Peer){
  p.tuning=p.tuning.then(async()=>{
   if(!this.current(p)||!p.pc.remoteDescription)return;
   await Promise.all(p.pc.getSenders().map(sender=>tuneSender(sender,p.bitrate,this.outgoingProfile(p))));
  }).catch(()=>{if(this.current(p))this.warn(new Error('O navegador não aceitou todos os limites do encoder. Confira o diagnóstico.'));});
  return p.tuning;
 }
 setSnapshot(snapshot:Snapshot){
  if(this.disposed)return;this.snapshot=snapshot;const streams=activeStreams(snapshot);
  for(const session of this.previews)if(!streams.some(s=>s.session_id===session))this.previews.delete(session);
  for(const session of this.failures.keys())if(!streams.some(s=>s.session_id===session))this.failures.delete(session);
  if(this.stream&&!streams.some(s=>s.broadcaster_id===this.self&&s.session_id===this.localSession))this.stopLocal();
  for(const [key,p]of this.peers)if(!snapshot.members.some(m=>m.user_id===p.id)||!streams.some(s=>s.session_id===p.session&&s.broadcaster_id===(p.outgoing?this.self:p.id)))this.close(key);
  if(!streams.some(s=>s.session_id===this.selected)||
   (this.grid&&streams.some(s=>s.broadcaster_id!==this.self)&&streams.some(s=>s.session_id===this.selected&&s.broadcaster_id===this.self)))
   this.select(streams.find(s=>s.broadcaster_id!==this.self)?.session_id??streams[0]?.session_id??null);
  this.balanceTracks();this.emit();
 }
 select(session:string|null,retry=false){
  if(this.disposed||(session===this.selected&&!retry))return;
  if(session&&(!this.snapshot||!activeStreams(this.snapshot).some(s=>s.session_id===session)))return;
  this.selected=session;
  if(retry&&session)this.failures.delete(session);
  this.closeUnwatched();this.emit();
 }
 rememberPreview(session:string){this.previews.add(session);}
 setLocal(stream:MediaStream,session:string,audio:string,profile:CaptureProfile=defaultProfile,poster:string|null=null){
  if(this.disposed){stream.getTracks().forEach(t=>t.stop());return;}
  if(this.stream)this.stopLocal();
  this.stream=stream;this.localSession=session;this.profile=profile;this.poster=poster;this.audio=audio;
  if(poster){this.previews.add(session);this.preview(session,poster);}
  this.balanceTracks();this.emit();
 }
 ownsTrack(track: MediaStreamTrack) {
  return this.stream?.getVideoTracks()[0] === track;
 }
 async changeQuality(profile: CaptureProfile) {
  const video = this.stream?.getVideoTracks()[0];
  if (!video) throw new Error('A transmissão foi encerrada.');
  await applyCaptureQuality(video, profile);
  if (!this.ownsTrack(video) || video.readyState !== 'live') throw new Error('A transmissão foi encerrada.');
  await this.updateProfile(profile);
  return video.getSettings();
 }
 private async updateProfile(profile: CaptureProfile) {
  this.profile = profile;
  this.emit();
  await Promise.all([...this.peers.values()].filter(p => p.outgoing && !p.preview).map(p => {
   p.bitrate = this.bitrateLimits(p).bitrate;
   return this.tunePeer(p);
  }));
 }
 async replaceLocal(stream: MediaStream, audio: string, profile: CaptureProfile, poster: string | null) {
  const previous = this.stream;
  const video = stream.getVideoTracks()[0];
  if (!previous || !video || this.sourceChange) throw new Error('A transmissão não está disponível para troca.');
  this.replacement = stream;
  const operation = this.replaceLocalTracks(previous, stream, video, audio, profile, poster);
  this.sourceChange = operation;
  try { await operation; }
  finally { this.sourceChange = null; this.replacement = null; }
 }
 private async replaceLocalTracks(previous: MediaStream, stream: MediaStream, video: MediaStreamTrack, audio: string, profile: CaptureProfile, poster: string | null) {
  if (this.paused) stream.getTracks().forEach(track => { track.enabled = false; });
  const changed: Array<{peer: Peer; sender: RTCRtpSender; track: MediaStreamTrack | null}> = [];
  try {
   for (const peer of [...this.peers.values()]) {
    if (!peer.outgoing || peer.preview || !this.current(peer)) continue;
    for (const [sender, next] of [[peer.videoSender, video], [peer.audioSender, stream.getAudioTracks()[0] ?? null]] as const) {
     if (!sender || !this.current(peer)) continue;
     const track = sender.track;
     try { await sender.replaceTrack(next); }
     catch (error) { if (this.current(peer)) throw error; else break; }
     changed.push({peer, sender, track});
    }
   }
   if (this.stream !== previous || video.readyState !== 'live') throw new Error('A captura foi encerrada durante a troca.');
  } catch (error) {
   await Promise.allSettled(changed.filter(({peer}) => this.current(peer)).map(({sender, track}) => sender.replaceTrack(track)));
   throw error;
  }
  this.stream = stream;
  this.audio = audio;
  this.poster = poster;
  if (poster && this.localSession) this.preview(this.localSession, poster);
  this.balanceTracks();
  previous.getTracks().forEach(track => track.stop());
  this.emit();
  await this.updateProfile(profile);
 }
 stopLocal(){
  this.paused = false;
  this.allowMarks = false;
  this.lastRelayedMark = -Infinity;
  this.stream?.getTracks().forEach(t=>t.stop());this.stream=null;this.localSession=null;this.poster=null;this.audio='Sem trilha';
  this.replacement?.getTracks().forEach(track => track.stop());
  for(const [key,p]of this.peers)if(p.outgoing)this.close(key);this.emit();
 }
 private balanceTracks(){
  const enabled=!this.paused&&[...this.peers.values()].some(p=>p.outgoing&&!p.preview);
  this.stream?.getTracks().forEach(t=>{if(t.enabled!==enabled)t.enabled=enabled;});
  this.replacement?.getTracks().forEach(track => { if (track.enabled !== enabled) track.enabled = enabled; });
 }
 setPaused(paused: boolean) {
  if (!this.stream) return false;
  this.paused = paused;
  if (paused) for (const peer of this.peers.values()) if (peer.outgoing) peer.poorSamples = 0;
  this.balanceTracks();
  this.emit();
  return true;
 }
 setAllowMarks(allow: boolean) {
  if (!this.stream) return false;
  this.allowMarks = allow;
  this.emit();
  return true;
 }
 markScreen(point: ScreenPoint,session=this.selected) {
  const peer = this.incoming(session);
  const now = Date.now();
  if (!peer?.remote || now - this.lastSentMark < 300) return;
  this.lastSentMark = now;
  void this.send(this.envelope(peer, {kind: 'screen-mark', ...point})).catch(this.warn);
 }
 private envelope(p:Peer,body:SignalBody):Signal{return {...body,to:p.id,session:p.session,connection:p.connection,client:this.clientId};}
 private flushIce(p:Peer){
  if(p.iceTimer)clearTimeout(p.iceTimer);p.iceTimer=null;
  if(!p.pending.length||this.peers.get(this.key(p.id,p.outgoing))!==p)return;
  const candidates=p.pending.splice(0,16);void this.send(this.envelope(p,{kind:'ice-batch',candidates})).catch(this.warn);
  if(p.pending.length)p.iceTimer=setTimeout(()=>this.flushIce(p),150);
 }
 private create(id:string,connection:string,session:string,outgoing:boolean,preview=false):Peer{
  const key=this.key(id,outgoing);this.close(key);const pc=new RTCPeerConnection(this.config);
  const p:Peer={pc,id,outgoing,preview,connection,session,ice:[],pending:[],iceTimer:null,counters:new Map(),created:Date.now(),retries:0,restartAt:0,bitrate:videoProfile(this.profile).bitrate,negotiating:false,data:null,timing:{requestedMs:0},remote:null,frameTimer:null,economy:false,tuning:Promise.resolve()};
  this.peers.set(key,p);
  pc.onicecandidate=e=>{
   if(this.peers.get(key)!==p)return;
   if(e.candidate){if(p.pending.length<64)p.pending.push(e.candidate.toJSON());if(!p.iceTimer)p.iceTimer=setTimeout(()=>this.flushIce(p),150);}
   else this.flushIce(p);
  };
  pc.ontrack=e=>{
   if(outgoing||preview||!this.current(p))return;
   p.remote??=new MediaStream();if(!p.remote.getTracks().some(t=>t.id===e.track.id))p.remote.addTrack(e.track);
   const updateAudio=()=>{if(this.current(p))this.emit();};
   if(e.track.kind==='audio'){
    e.track.addEventListener('mute',updateAudio);
    e.track.addEventListener('unmute',updateAudio);
   }
   updateAudio();
  };
  pc.onconnectionstatechange=()=>{
   if(!this.current(p))return;
   if(!outgoing&&!preview){
    if(pc.connectionState==='failed'){this.failSelection(p);return;}
    if(pc.connectionState==='connected'&&p.timing.connectedMs===undefined)p.timing={...p.timing,connectedMs:Date.now()-p.created};
    if(pc.connectionState==='disconnected'&&p.frameTimer===null)this.armSelection(p);
    if(pc.connectionState==='connected'&&p.timing.firstFrameMs!==undefined)this.cancelFrameTimer(p);
   }
   if(preview&&pc.connectionState==='failed')this.close(key);this.emit();
  };
  pc.oniceconnectionstatechange=()=>{if(this.peers.get(key)===p)this.emit();};
  if(preview){
   let received=false;
   const dc=pc.createDataChannel('still',{negotiated:true,id:0,ordered:true});p.data=dc;
   dc.onopen=()=>{if(outgoing&&this.peers.get(key)===p){try{dc.send((!this.paused && this.poster)||'unavailable');}catch{this.close(key);}}};
   dc.onmessage=e=>{
    if(this.peers.get(key)!==p)return;
    if(outgoing){if(e.data==='ack')this.close(key);return;}
    if(received)return;received=true;
    if(validStill(e.data)){this.previews.add(session);this.preview(session,e.data);}
    try{dc.send('ack');}catch{this.close(key);}
   };
   dc.onclose=()=>{if(this.peers.get(key)===p)this.close(key);};
  }else if(outgoing&&this.stream){
   const video=this.stream.getVideoTracks()[0], audio=this.stream.getAudioTracks()[0];
   if(video)p.videoSender=pc.addTrack(video,this.stream);
   p.audioSender=audio?pc.addTrack(audio,this.stream):pc.addTransceiver('audio',{direction:'sendonly'}).sender;
  }
  preferCodecs(pc);this.balanceTracks();return p;
 }
 private async offer(p:Peer,restart=false){
  if(p.negotiating||p.pc.signalingState!=='stable')return;p.negotiating=true;
  try{const offer=await p.pc.createOffer({iceRestart:restart});if(!this.current(p))return;await p.pc.setLocalDescription(offer);if(this.current(p)&&p.pc.localDescription?.sdp)await this.send(this.envelope(p,{kind:'offer',sdp:p.pc.localDescription.sdp}));}finally{p.negotiating=false;}
 }
 private async drain(p:Peer){for(const c of p.ice.splice(0))await p.pc.addIceCandidate(c);}
 receive(id:string,signal:Signal){
  const queueKey=`${id}:${signal.connection}`;
  const task=(this.queues.get(queueKey)??Promise.resolve()).then(async()=>{
   const snapshot=this.snapshot;if(this.disposed||!snapshot||!snapshot.members.some(m=>m.user_id===id&&m.client_id===signal.client))return;
   const streams=activeStreams(snapshot);
   if(signal.kind==='watch'){
    while(this.sourceChange) await this.sourceChange.catch(()=>{});
    const current=this.snapshot;
    if(this.disposed||!current?.members.some(m=>m.user_id===id&&m.client_id===signal.client))return;
    if(!this.stream||this.localSession!==signal.session||!activeStreams(current).some(s=>s.broadcaster_id===this.self&&s.session_id===signal.session))return;
    const existing=this.peers.get(this.key(id,true));
    if(existing?.connection===signal.connection||(signal.preview&&existing&&!existing.preview))return;
    const p=this.create(id,signal.connection,signal.session,true,signal.preview===true);
    p.economy=signal.economy===true;
    p.bitrate=this.bitrateLimits(p).bitrate;
    await this.offer(p);return;
   }
   if(signal.kind==='unwatch'){
    const p=this.peers.get(this.key(id,true));if(p?.connection===signal.connection&&p.session===signal.session)this.close(this.key(id,true));return;
   }
   const outgoing=signal.session===this.localSession;
   if(!streams.some(s=>s.session_id===signal.session&&s.broadcaster_id===(outgoing?this.self:id)))return;
   const p=this.peers.get(this.key(id,outgoing));if(!p||p.connection!==signal.connection||p.session!==signal.session)return;
   if (signal.kind === 'screen-mark') {
    if (p.preview) return;
    const point = {x: signal.x, y: signal.y};
    if (!outgoing) {
     p.mark = { ...point, expiresAt: Date.now() + 1800 };
     this.emit();
    } else if (outgoing && this.allowMarks && !this.paused && Date.now() - this.lastRelayedMark >= 300) {
     this.lastRelayedMark = Date.now();
     for (const viewer of this.peers.values())
      if (viewer.outgoing && !viewer.preview && viewer.session === p.session)
       void this.send(this.envelope(viewer, {kind: 'screen-mark', ...point})).catch(this.warn);
    }
   }else if(signal.kind==='viewer-quality'){
    if(outgoing&&!p.preview&&p.economy!==signal.economy){
     p.economy=signal.economy;
     p.bitrate=Math.min(p.bitrate,this.bitrateLimits(p).bitrate);
     await this.tunePeer(p);
    }
   }else if(signal.kind==='ice'||signal.kind==='ice-batch'){
    const candidates=signal.kind==='ice'?[signal.candidate]:signal.candidates;
    for(const c of candidates)if(p.pc.remoteDescription)await p.pc.addIceCandidate(c);else if(p.ice.length<64)p.ice.push(c);
   }else if(signal.kind==='offer'&&!outgoing){
    if(p.pc.signalingState!=='stable')return;
    p.timing={...p.timing,offerMs:Date.now()-p.created};this.emit();
    await p.pc.setRemoteDescription({type:'offer',sdp:signal.sdp});if(!this.current(p))return;await this.drain(p);if(!this.current(p))return;preferCodecs(p.pc);
    const answer=await p.pc.createAnswer();if(!this.current(p))return;
    await p.pc.setLocalDescription(answer);if(this.current(p)&&p.pc.localDescription?.sdp)await this.send(this.envelope(p,{kind:'answer',sdp:p.pc.localDescription.sdp}));
   }else if(signal.kind==='answer'&&outgoing&&p.pc.signalingState==='have-local-offer'){
    await p.pc.setRemoteDescription({type:'answer',sdp:signal.sdp});if(!this.current(p))return;await this.drain(p);if(!this.current(p))return;
    if(!p.preview)await this.tunePeer(p);
   }
  }).catch(e=>{if(!this.disposed)this.warn(e);});
  this.queues.set(queueKey,task);void task.then(()=>{if(this.queues.get(queueKey)===task)this.queues.delete(queueKey);});
 }
 async maintain(){
  if(this.disposed||!this.snapshot||this.maintaining)return;this.maintaining=true;
  try{
   const streams=activeStreams(this.snapshot);
   for(const [key,p]of this.peers)if(p.preview&&Date.now()-p.created>15_000)this.close(key);
   this.connectWatched();
   if(this.qualityPending)await this.sendQuality();
   // One temporary data-only connection at a time, once per unseen session.
   if(!this.grid&&![...this.peers.values()].some(p=>!p.outgoing&&p.preview)){
    const next=streams.find(s=>s.broadcaster_id!==this.self&&s.session_id!==this.selected&&!this.previews.has(s.session_id));
    if(next){this.previews.add(next.session_id);const p=this.create(next.broadcaster_id,crypto.randomUUID(),next.session_id,false,true);await this.send(this.envelope(p,{kind:'watch',preview:true}));}
   }
   for(const [key,p]of this.peers)if(p.outgoing&&!p.preview&&(p.pc.iceConnectionState==='failed'||p.pc.iceConnectionState==='disconnected')&&Date.now()-p.restartAt>10_000){
    if(p.retries>=3){this.close(key);continue;}p.restartAt=Date.now();p.retries++;await this.offer(p,true);
   }
   this.balanceTracks();this.emit();
  }finally{this.maintaining=false;}
 }
 departed(id:string){
  this.close(this.key(id,true));this.close(this.key(id,false));
  const stream=this.snapshot&&activeStreams(this.snapshot).find(s=>s.broadcaster_id===id);
  if(stream&&this.watches(stream.session_id))this.failures.set(stream.session_id,'O transmissor desconectou. Escolha uma tela para tentar novamente.');
  this.emit();
 }
 async sample(diagnostics=false){
  const peers = [...this.peers.values()].filter(p => !p.preview && (p.outgoing || diagnostics ||
    (!this.economy && p.pc.connectionState === 'connected' && p.timing.firstFrameMs !== undefined)));
  if(this.disposed||this.statisticsRunning||!peers.length)return;this.statisticsRunning=true;
  try{
   const metrics=await Promise.all(peers.map(async p=>{
    const m=await collectStats(p.pc,p.id,p.counters);
    m.connection=p.connection;
    if (!this.current(p)) return m;
    const connected = p.pc.connectionState === 'connected';
    const poor = connected && (p.outgoing
      ? !this.paused && m.limitation === 'bandwidth'
      : p.timing.firstFrameMs !== undefined && ((m.lossRate ?? 0) >= 0.05 || (m.rtt ?? 0) >= 0.45));
    p.poorSamples = poor ? Math.min(2, (p.poorSamples ?? 0) + 1) : 0;
    if(p.outgoing&&!this.paused&&connected){
     const target=this.bitrateLimits(p),congested=m.limitation==='bandwidth'||(m.rtt??0)>0.35;
     const next=congested?Math.max(target.minBitrate,p.bitrate-200_000):Math.min(target.bitrate,p.bitrate+100_000);
     if(next!==p.bitrate){p.bitrate=next;await this.tunePeer(p);}
    }return m;
   }));
   if (!this.disposed) {
    this.emit();
    if (diagnostics) this.metrics(metrics);
   }
  }catch{/* Closing peers can invalidate stats. */}finally{this.statisticsRunning=false;}
 }
 dispose(){this.disposed=true;this.stopLocal();for(const key of this.peers.keys())this.close(key);this.failures.clear();this.previews.clear();this.queues.clear();this.metrics([]);}
}
