import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEarcon } from './src/frontend/utils/sounds.js';

const kinds=['correct','incorrect','like','heart','question','review','victory'];

test('short, deterministic UI earcons have finite, bounded, faded PCM and distinct waveforms',()=>{
  const fingerprints=new Set();
  for(const kind of kinds) {
    for(const rate of [44100,48000]) {
      const samples=buildEarcon(kind,rate);
      assert.deepEqual(samples,buildEarcon(kind,rate));
      assert.ok(samples.length/rate>=.1 && samples.length/rate<.4);
      assert.equal(samples[0],0);
      assert.equal(samples.at(-1),0);
      let peak=0,sum=0;
      for(const value of samples) {
        assert.ok(Number.isFinite(value));
        peak=Math.max(peak,Math.abs(value));
        sum+=value*value;
      }
      assert.ok(peak>.06 && peak<.14,`unexpected ${kind} peak ${peak}`);
      assert.ok(Math.sqrt(sum/samples.length)>.008);
      if(rate===48000) fingerprints.add(Array.from(samples.slice(100,115)).join(','));
    }
  }
  assert.equal(fingerprints.size,kinds.length);
});

test('audio respects initial activation, limits overlapping stamps, and persists immediate mute',async()=>{
  const originalWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
  const originalNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  const activation={isActive:false};
  const stored=new Map();
  const events=new EventTarget();
  let context=null,created=0,resumed=0,started=0,stopped=0,source=null,writeFails=false;
  class MockContext {
    constructor(){context=this;created++;this.state='suspended';this.currentTime=0;this.sampleRate=48000;this.destination={};}
    resume(){resumed++;this.state='running';return Promise.resolve();}
    createGain(){return {gain:{value:1,cancelScheduledValues(){},setTargetAtTime(){}},connect(){}};}
    createBuffer(channels,length,rate){assert.equal(channels,1);assert.equal(rate,48000);const data=new Float32Array(length);return {getChannelData(){return data;}};}
    createBufferSource(){source={buffer:null,connect(){},disconnect(){},start(){started++;},stop(){stopped++;this.onended?.();}};return source;}
  }
  try{
    Object.defineProperty(globalThis,'window',{configurable:true,value:{
      AudioContext:MockContext,
      localStorage:{getItem:key=>stored.get(key)??null,setItem:(key,value)=>{if(writeFails)throw Error('Storage unavailable');stored.set(key,value);}},
      addEventListener:events.addEventListener.bind(events),removeEventListener:events.removeEventListener.bind(events),dispatchEvent:events.dispatchEvent.bind(events)
    }});
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{userActivation:activation}});
    const sound=await import('./src/frontend/utils/sounds.js?ui-audio-mock');
    sound.playReactionSound('👍');
    assert.equal(created,0,'remote event must not request autoplay on untouched device');
    activation.isActive=true;
    assert.equal(await sound.unlockSounds(),true);
    assert.equal(created,1);
    assert.equal(resumed,1);
    sound.playCorrectSound();
    assert.equal(started,1);
    assert.deepEqual(source.buffer.getChannelData(0),buildEarcon('correct',48000));
    sound.playWrongSound();
    assert.equal(started,1,'rapid feedback should not create a stack of voices');
    source.onended();
    context.currentTime=.23;
    activation.isActive=false;
    sound.playReactionSound('❓');
    assert.equal(started,2,'already unlocked remote reaction may play');
    assert.deepEqual(source.buffer.getChannelData(0),buildEarcon('question',48000));
    const states=[];
    const off=sound.subscribeSoundMuted(muted=>states.push(muted));
    sound.setSoundMuted(true);
    assert.equal(stopped,1);
    assert.equal(sound.getSoundMuted(),true);
    assert.equal(stored.get(sound.SOUND_MUTE_KEY),'1');
    assert.deepEqual(states,[true]);
    context.currentTime=.5;sound.playCorrectSound();assert.equal(started,2);
    const reloaded=await import('./src/frontend/utils/sounds.js?ui-audio-storage');
    assert.equal(reloaded.getSoundMuted(),true,'a fresh module/session reads the saved preference');
    sound.setSoundMuted(false);
    assert.equal(sound.getSoundMuted(),false);
    assert.deepEqual(states,[true,false]);
    activation.isActive=true;
    sound.playReactionSound('❤️');
    assert.equal(started,3);
    writeFails=true;
    sound.setSoundMuted(true);
    assert.equal(sound.getSoundMuted(),true,'storage failures must still mute this session');
    off();
  }finally{
    if(originalWindow)Object.defineProperty(globalThis,'window',originalWindow);else delete globalThis.window;
    if(originalNavigator)Object.defineProperty(globalThis,'navigator',originalNavigator);else delete globalThis.navigator;
  }
});
