// Slim Beat Torch
let camStream=null, camTrack=null, imageCapture=null, torchSupported=false;
let audioCtx=null, analyser=null, dataTime=null, dataFreq=null;
let srcNode=null, elementSource=null, preGain=null, comp=null, hp=null;
let beatLoopId=null, energyHist=[], bassHist=[], prevSpectrum=null, scoreHist=[];
let fileAudioEl=null, micStream=null, sourceType='none';
let mode='off', modeTimer=null;
const el=id=>document.getElementById(id);

async function setTorch(on){
  if(!camTrack) return;
  try{ await camTrack.applyConstraints({advanced:[{torch:!!on}]}); }
  catch(e){ console.warn('Torch failed',e); }
}
function pulseOnce(ms=100){
  setTorch(true).then(()=>setTimeout(()=>setTorch(false),ms));
}

async function startCamera(){
  try{
    camStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    camTrack=camStream.getVideoTracks()[0];
    const caps=camTrack.getCapabilities?camTrack.getCapabilities():{};
    torchSupported=!!caps.torch;
    el('torchCap').textContent='Torch:'+(torchSupported?'available':'not available');
    if(torchSupported){ imageCapture=new ImageCapture(camTrack); await setTorch(false); }
    const v=el('camPreview'); v.srcObject=camStream; v.play().catch(()=>{});
    el('btnStartTorch').disabled=true; el('btnStopTorch').disabled=false;
  }catch(e){ console.error(e); el('torchCap').textContent='Torch:error'; }
}
async function stopCamera(){ try{await setTorch(false);}catch(e){} if(camStream){camStream.getTracks().forEach(t=>t.stop());} camStream=null; el('btnStartTorch').disabled=false; el('btnStopTorch').disabled=true; el('torchCap').textContent='Torch:stopped';}

function ensureAudio(){ if(!audioCtx){audioCtx=new (window.AudioContext||window.webkitAudioContext)();} return audioCtx;}
async function resumeAudio(){ if(audioCtx && audioCtx.state==='suspended'){await audioCtx.resume();}}
function setupAnalyser(){ const ctx=ensureAudio(); analyser=ctx.createAnalyser(); analyser.fftSize=1024; analyser.smoothingTimeConstant=0.5; dataTime=new Float32Array(analyser.fftSize); dataFreq=new Float32Array(analyser.frequencyBinCount); }
function disconnect(){try{if(srcNode)srcNode.disconnect();}catch(_){} try{if(hp)hp.disconnect();}catch(_){} try{if(preGain)preGain.disconnect();}catch(_){} try{if(comp)comp.disconnect();}catch(_){} srcNode=hp=preGain=comp=null;}

function connectMic(stream){disconnect(); const ctx=ensureAudio(); const micSource=ctx.createMediaStreamSource(stream); hp=ctx.createBiquadFilter(); hp.type='highpass'; hp.frequency.value=30; preGain=ctx.createGain(); preGain.gain.value=1.2; micSource.connect(hp); hp.connect(preGain); preGain.connect(analyser); srcNode=micSource; sourceType='mic';}
function connectLocal(audioEl){disconnect(); const ctx=ensureAudio(); if(!elementSource||elementSource.mediaElement!==audioEl){elementSource=ctx.createMediaElementSource(audioEl);} hp=ctx.createBiquadFilter(); hp.type='highpass'; hp.frequency.value=40; preGain=ctx.createGain(); preGain.gain.value=1.8; comp=ctx.createDynamicsCompressor(); comp.threshold.value=-30; comp.ratio.value=3.5; comp.attack.value=0.003; comp.release.value=0.15; elementSource.connect(hp); hp.connect(preGain); preGain.connect(comp); comp.connect(analyser); analyser.connect(ctx.destination); srcNode=elementSource; sourceType='local';}

function hzToIndex(hz){const sr=audioCtx?audioCtx.sampleRate:44100;const binHz=sr/2/analyser.frequencyBinCount;return Math.round(hz/binHz);}
function median(a){const b=Array.from(a).sort((x,y)=>x-y);const n=b.length;if(!n)return 0;const m=Math.floor(n/2);return n%2?b[m]:(b[m-1]+b[m])/2;}
function drawVU(level){const c=el('vu'),g=c.getContext('2d'),w=c.width,h=c.height;g.clearRect(0,0,w,h);g.fillStyle='#0f0';g.fillRect(0,0,Math.max(1,Math.min(w,level*w)),h);}

function startBeatLoop(){cancelAnimationFrame(beatLoopId);energyHist=[];bassHist=[];prevSpectrum=null;scoreHist=[];el('beatCount').textContent='0';let beatCount=0,lastBeat=0;
 function loop(){analyser.getFloatTimeDomainData(dataTime);analyser.getFloatFrequencyData(dataFreq);
 let sum=0;for(let i=0;i<dataTime.length;i++)sum+=dataTime[i]*dataTime[i];const rms=Math.sqrt(sum/dataTime.length);
 const lo=hzToIndex(40),hi=hzToIndex(180);let bass=0;for(let i=lo;i<=hi;i++)bass+=Math.max(-140,dataFreq[i]);const bassNorm=(bass/(hi-lo+1)+140)/140;
 let flux=0;if(prevSpectrum){for(let i=0;i<dataFreq.length;i++){const d=dataFreq[i]-prevSpectrum[i];if(d>0)flux+=d;}flux=Math.max(0,flux/dataFreq.length);}prevSpectrum=Float32Array.from(dataFreq);
 energyHist.push(rms);if(energyHist.length>48)energyHist.shift();bassHist.push(bassNorm);if(bassHist.length>48)bassHist.shift();
 const meanE=energyHist.reduce((a,b)=>a+b,0)/energyHist.length||1e-6;const meanB=bassHist.reduce((a,b)=>a+b,0)/bassHist.length||1e-6;
 const score=(rms/meanE)+(0.9*(flux/0.5))+(bassNorm/meanB);scoreHist.push(score);if(scoreHist.length>64)scoreHist.shift();
 const med=median(scoreHist);const mad=median(scoreHist.map(s=>Math.abs(s-med)))||0.001;const k=(sourceType==='local')?2.0:2.6;const threshold=(med+k*mad)*1.3;
 const now=performance.now();if(score>threshold&&(now-lastBeat)>110){lastBeat=now;beatCount++;el('beatCount').textContent=beatCount;pulseOnce(95);}
 el('lvl').textContent=rms.toFixed(2);el('bass').textContent=bassNorm.toFixed(2);el('flux').textContent=flux.toFixed(2);drawVU(Math.min(1,rms*3));
 beatLoopId=requestAnimationFrame(loop);}loop();}

function setMode(newMode){mode=newMode;if(modeTimer){clearInterval(modeTimer);modeTimer=null;}if(mode==='off')return;if(mode==='calm'){const interval=800;modeTimer=setInterval(()=>pulseOnce(80),interval);}else if(mode==='strobe'){const hz=parseFloat(el('strobeHz').value||'8');const interval=Math.round(1000/hz);modeTimer=setInterval(()=>pulseOnce(50),interval);}}
function onSpeedChange(){if(mode==='calm')setMode('calm');}
function onStrobeHzChange(){if(mode==='strobe')setMode('strobe');}
let lastTap=0,taps=[];function tapTempo(){const now=performance.now();if(now-lastTap>2000)taps=[];lastTap=now;taps.push(now);if(taps.length>=2){const intervals=[];for(let i=1;i<taps.length;i++)intervals.push(taps[i]-taps[i-1]);const avg=intervals.reduce((a,b)=>a+b,0)/intervals.length;const bpm=Math.round(60000/avg);el('bpmOut').textContent=`BPM:${bpm}`;const hz=Math.max(1,Math.min(20,Math.round(bpm/60)));el('strobeHz').value=hz;if(mode==='strobe')setMode('strobe');}};

async function startMic(){try{if(fileAudioEl&&!fileAudioEl.paused){fileAudioEl.pause();}micStream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});setupAnalyser();connectMic(micStream);await resumeAudio();startBeatLoop();el('btnStartMic').disabled=true;el('btnStopMic').disabled=false;}catch(e){console.error('Mic error',e);alert('Mic permission denied');}}
function stopMic(){if(micStream){micStream.getTracks().forEach(t=>t.stop());}micStream=null;el('btnStartMic').disabled=false;el('btnStopMic').disabled=true;}
function handleFileAudio(file){if(!file)return;const url=URL.createObjectURL(file);fileAudioEl=el('filePlayer');fileAudioEl.src=url;}
async function useLocalAudio(){if(!fileAudioEl||!fileAudioEl.src){alert('Choose a file first');return;}stopMic();setupAnalyser();connectLocal(fileAudioEl);await resumeAudio();try{fileAudioEl.currentTime=0;await fileAudioEl.play();}catch(e){console.warn('Autoplay blocked',e);}startBeatLoop();}

window.addEventListener('DOMContentLoaded',()=>{
  el('btnStartTorch').addEventListener('click',startCamera);
  el('btnStopTorch').addEventListener('click',stopCamera);
  el('btnStartMic').addEventListener('click',startMic);
  el('btnStopMic').addEventListener('click',stopMic);
  el('fileInput').addEventListener('change',e=>handleFileAudio(e.target.files[0]));
  el('btnUseLocal').addEventListener('click',useLocalAudio);
  document.querySelectorAll('input[name="mode"]').forEach(r=>r.addEventListener('change',e=>setMode(e.target.value)));
  el('speedRange').addEventListener('input',onSpeedChange);
  el('strobeHz').addEventListener('change',onStrobeHzChange);
  el('tapTempo').addEventListener('click',tapTempo);
});
