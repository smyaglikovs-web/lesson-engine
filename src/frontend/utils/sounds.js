// Original Paper Studio UI earcons. Short, inharmonic material sounds rather
// than musical notes, files, or external services. Every sample is generated here.
export const SOUND_MUTE_KEY = 'lesson-engine:ui-sounds-muted';
const MUTE_EVENT = 'lesson-engine:ui-sounds';
const TAU = Math.PI * 2;

// A tap is filtered paper noise plus a few quickly-damped, non-harmonic
// resonances. These parameters model a different physical gesture in each sound.
const tap = (offset, duration, attack, decay, low, high, noise, partials) =>
  ({ offset, duration, attack, decay, low, high, noise, partials });
const earcons = {
  correct: {
    duration: .185, peak: .125,
    taps: [
      tap(0,.12,.005,.033,430,2000,.40,[[385,.28],[718,.20],[1137,.12]]),
      tap(.018,.155,.009,.040,1450,4500,.23,[[927,.18],[1462,.09],[2147,.055]])
    ],
  },
  incorrect: {
    duration: .175, peak: .082,
    taps: [
      tap(0,.105,.007,.033,120,930,.42,[[216,.30],[373,.13]]),
      tap(.072,.095,.006,.027,140,1100,.29,[[198,.26],[351,.12]])
    ],
  },
  like: {
    duration: .135, peak: .105,
    taps: [tap(0,.127,.005,.029,330,2400,.43,[[425,.34],[813,.16],[1291,.075]])],
  },
  heart: {
    duration: .175, peak: .087,
    taps: [
      tap(0,.09,.007,.027,110,1100,.29,[[258,.39],[491,.12]]),
      tap(.069,.10,.009,.031,150,1250,.23,[[283,.27],[522,.12]])
    ],
  },
  question: {
    duration: .185, peak: .079,
    taps: [
      tap(0,.073,.006,.023,710,2900,.43,[[630,.15],[979,.09]]),
      tap(.078,.10,.007,.030,1000,3600,.38,[[685,.18],[1167,.10]])
    ],
  },
  review: {
    duration: .14, peak: .077,
    taps: [
      tap(0,.125,.006,.031,190,1300,.51,[[303,.28],[477,.13]]),
      tap(.022,.068,.004,.019,570,2300,.17,[[726,.06]])
    ],
  },
  victory: {
    duration: .365, peak: .13,
    taps: [
      tap(0,.095,.005,.023,520,2500,.36,[[414,.20],[754,.12]]),
      tap(.058,.10,.006,.025,740,2900,.28,[[556,.19],[893,.11]]),
      tap(.119,.095,.006,.024,900,3400,.26,[[689,.18],[1102,.11]]),
      tap(.110,.245,.016,.075,1200,4600,.17,[[1081,.13],[1743,.08],[2519,.045]])
    ],
  },
};

const reactionKinds = { '👍':'like', '❤️':'heart', '❤':'heart', '❓':'question', '❌':'review', '👎':'review' };

function fade(t, attack, release, duration) {
  // Raised cosine attack/release; starts and ends with zero slope.
  const a = Math.min(1,t/attack);
  const r = Math.min(1,Math.max(0,duration-t)/release);
  return (.5-.5*Math.cos(Math.PI*a))*(.5-.5*Math.cos(Math.PI*r));
}

/**
 * Deterministic mono UI-effect PCM for AudioBuffer and offline preview.
 * A quiet peak limit is baked into the samples; no clipping or musical sequence.
 * Public for verification/export, not needed by exercise components.
 */
export function buildEarcon(kind, sampleRate = 48000) {
  const definition = earcons[kind] || earcons.like;
  const rate = Math.min(192000,Math.max(8000,Math.round(Number(sampleRate)||48000)));
  const samples = new Float32Array(Math.ceil(definition.duration*rate));
  let seed = 0x6a09e667;
  for (const c of String(kind)) seed = ((seed*33)^c.charCodeAt(0)) >>> 0;
  if (!seed) seed=1;

  for (const part of definition.taps) {
    const start=Math.round(part.offset*rate);
    const length=Math.min(samples.length-start,Math.ceil(part.duration*rate));
    const aSlow = 1-Math.exp(-TAU*Math.min(part.low,rate*.44)/rate);
    const aFast = 1-Math.exp(-TAU*Math.min(part.high,rate*.45)/rate);
    let slow=0,fast=0;
    for (let i=0;i<length;i++) {
      const t=i/rate;
      // Xorshift noise is generated locally and deterministically (no samples loaded).
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      const white=(seed>>>0)/2147483648-1;
      slow+=aSlow*(white-slow); fast+=aFast*(white-fast);
      let value=(fast-slow)*part.noise;
      for (let j=0;j<part.partials.length;j++) {
        const [frequency, strength] = part.partials[j];
        // Inharmonic damped resonances sound like paper/wood/glass taps,
        // not pitched melodies. Frequencies remain fixed within each tap.
        value += strength*Math.sin(TAU*Math.min(frequency,rate*.42)*t)
          * Math.exp(-t*(8+j*9));
      }
      const envelope=fade(t,part.attack,.022,part.duration)*Math.exp(-t/part.decay);
      samples[start+i]+=value*envelope;
    }
  }
  let peak=0;
  for (const value of samples) peak=Math.max(peak,Math.abs(value));
  const scale=peak>0?definition.peak/peak:0;
  // Guarantee a gentle fade-out at the composite boundary too.
  for(let i=0;i<samples.length;i++){
    const edge=Math.min(1,(samples.length-1-i)/(rate*.004));
    samples[i]*=scale*Math.max(0,edge);
  }
  samples[0]=0;
  samples[samples.length-1]=0;
  return samples;
}

let audioCtxInstance = null;
let master = null;
let localMuted = false;
let muteInitialized = false;
let lastStarted = -Infinity;
const sources = new Set();
const buffers = new Map();

export function getSoundMuted() {
  if(typeof window==='undefined'||muteInitialized) return localMuted;
  muteInitialized=true;
  try {
    const saved=window.localStorage.getItem(SOUND_MUTE_KEY);
    if(saved!==null) localMuted=saved==='1';
  }catch{}
  return localMuted;
}

function applyMuted(muted) {
  if (!audioCtxInstance || !master) return;
  const now=audioCtxInstance.currentTime;
  try {
    master.gain.cancelScheduledValues(now);
    master.gain.setTargetAtTime(muted?0:1,now,.004);
    if(muted) {
      // Silence in-flight feedback too. An unmute must not revive an old sound.
      for(const source of sources) {
        try{source.stop(now+.012);}catch{}
      }
    }
  }catch{}
}

export function setSoundMuted(value) {
  localMuted=Boolean(value);
  muteInitialized=true;
  if(typeof window!=='undefined'){
    try{window.localStorage.setItem(SOUND_MUTE_KEY,localMuted?'1':'0');}catch{}
    try{window.dispatchEvent(new CustomEvent(MUTE_EVENT,{detail:{muted:localMuted}}));}catch{}
  }
  applyMuted(localMuted);
  return localMuted;
}

export function subscribeSoundMuted(listener) {
  if(typeof window==='undefined') return ()=>{};
  const update=event=>{
    if(event.type==='storage' && event.key!==SOUND_MUTE_KEY && event.key!==null) return;
    if(event.type==='storage') {
      localMuted=event.newValue==='1';
      muteInitialized=true;
      applyMuted(localMuted);
    }
    listener(getSoundMuted());
  };
  window.addEventListener(MUTE_EVENT,update);
  window.addEventListener('storage',update);
  return ()=>{
    window.removeEventListener(MUTE_EVENT,update);
    window.removeEventListener('storage',update);
  };
}

function getAudioContext() {
  if(typeof window==='undefined'||getSoundMuted()) return null;
  try{
    if(!audioCtxInstance || audioCtxInstance.state==='closed'){
      const AudioCtx=window.AudioContext||window.webkitAudioContext;
      if(!AudioCtx) return null;
      audioCtxInstance=new AudioCtx();
      lastStarted=-Infinity;
      buffers.clear();
      sources.clear();
      master=audioCtxInstance.createGain();
      master.gain.value=1;
      master.connect(audioCtxInstance.destination);
    }
    return audioCtxInstance;
  }catch{return null;}
}

function hasActiveGesture() {
  // Older Safari lacks userActivation; its Web Audio implementation still
  // enforces autoplay policies. Never queue feedback for a later interaction.
  return typeof navigator==='undefined' || !navigator.userActivation || navigator.userActivation.isActive;
}

// Call from a trusted classroom interaction. The browser remains the authority.
export function unlockSounds() {
  if(!hasActiveGesture()) return Promise.resolve(false);
  const ctx=getAudioContext();
  if(!ctx) return Promise.resolve(false);
  if(ctx.state==='running') return Promise.resolve(true);
  try{return Promise.resolve(ctx.resume()).then(()=>ctx.state==='running',()=>false);}
  catch{return Promise.resolve(false);}
}

function playNow(kind, ctx) {
  if(getSoundMuted()||ctx.state!=='running') return;
  // Avoid a barrage of overlapping stamps when multiple checks fire together.
  // Local and remote correctness signals remain distinct, but never stack loudly.
  if(ctx.currentTime-lastStarted<.065 || sources.size>=2) return;
  let buffer=buffers.get(kind);
  if(!buffer){
    const samples=buildEarcon(kind,ctx.sampleRate);
    buffer=ctx.createBuffer(1,samples.length,ctx.sampleRate);
    buffer.getChannelData(0).set(samples);
    buffers.set(kind,buffer);
  }
  const source=ctx.createBufferSource();
  source.buffer=buffer;
  source.connect(master);
  source.onended=()=>{
    sources.delete(source);
    try{source.disconnect();}catch{}
  };
  sources.add(source);
  lastStarted=ctx.currentTime;
  try{source.start();}
  catch{sources.delete(source);try{source.disconnect();}catch{}}
}

function playEarcon(kind) {
  try{
    if(getSoundMuted()) return;
    // A remote reaction must never initiate an autoplay request on an untouched
    // device. Once audio is unlocked, remote feedback can be played normally.
    if(!audioCtxInstance&&!hasActiveGesture()) return;
    const ctx=getAudioContext();
    if(!ctx)return;
    if(ctx.state==='running'){playNow(kind,ctx);return;}
    if(!hasActiveGesture()) return;
    const requested=performance.now();
    unlockSounds().then(running=>{
      if(running&&performance.now()-requested<250&&!getSoundMuted()){
        try{playNow(kind,ctx);}catch{}
      }
    });
  }catch{}
}

export const playCorrectSound = () => playEarcon('correct');
export const playWrongSound = () => playEarcon('incorrect');
export const playVictorySound = () => playEarcon('victory');
export const playReactionSound = (emoji='👍') => playEarcon(reactionKinds[emoji]||'like');

export const triggerConfetti = () => {
  try {
    const canvas = document.createElement('canvas');
    canvas.style.position = 'fixed';
    canvas.style.top = '0';
    canvas.style.left = '0';
    canvas.style.width = '100vw';
    canvas.style.height = '100vh';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '9999';
    document.body.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const particles = Array.from({ length: 80 }).map(() => ({
      x: canvas.width / 2,
      y: canvas.height / 2,
      vx: (Math.random() - 0.5) * 18,
      vy: (Math.random() - 0.7) * 18,
      color: `hsl(${Math.random() * 360}, 90%, 60%)`,
      size: Math.random() * 8 + 4,
      alpha: 1
    }));

    let frame = 0;
    const animate = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      particles.forEach(p => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.4; // gravity
        p.alpha -= 0.015;
        ctx.fillStyle = p.color;
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.fillRect(p.x, p.y, p.size, p.size);
      });

      if (frame++ < 60) {
        requestAnimationFrame(animate);
      } else {
        canvas.remove();
      }
    };
    animate();
  } catch(e) {}
};
