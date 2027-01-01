// Named RPC boundary: the Telegram-facing Worker never receives a D1 binding
// or the site's JWT/provider secrets. The existing HTTP Worker remains the
// default entrypoint and keeps its Node-testable module.
import {WorkerEntrypoint} from 'cloudflare:workers';
import worker from './worker.js';
import {ensureTables} from './db/schema.js';
import * as bridge from './api/telegramBridge.js';
export default worker;
const disabled=()=>({status:503,data:{success:false,error:'Telegram отключён.'}});
export class TelegramBridge extends WorkerEntrypoint {
  async claimUpdate(p){if(this.env.TELEGRAM_ENABLED!=='true')return {status:'done'};await ensureTables(this.env);return bridge.claimUpdate(this.env,p);}
  async finishUpdate(p){if(this.env.TELEGRAM_ENABLED!=='true')return {status:'done'};await ensureTables(this.env);return bridge.finishUpdate(this.env,p);}
  async claimPairing(p){if(this.env.TELEGRAM_ENABLED!=='true')return disabled();await ensureTables(this.env);return bridge.claimPairing(this.env,p);}
  async consentPairing(p){if(this.env.TELEGRAM_ENABLED!=='true')return disabled();await ensureTables(this.env);return bridge.consentPairing(this.env,p);}
  async getCabinet(p){if(this.env.TELEGRAM_ENABLED!=='true')return disabled();await ensureTables(this.env);return bridge.getCabinet(this.env,p);}
  async reserveHub(p){if(this.env.TELEGRAM_ENABLED!=='true')return disabled();await ensureTables(this.env);return bridge.reserveHub(this.env,p);}
  async recordHub(p){if(this.env.TELEGRAM_ENABLED!=='true')return disabled();await ensureTables(this.env);return bridge.recordHub(this.env,p);}
  async createWebHandoff(p){if(this.env.TELEGRAM_ENABLED!=='true')return disabled();await ensureTables(this.env);return bridge.createWebHandoff(this.env,p);}
  async getOrStartVocab(p){if(this.env.TELEGRAM_ENABLED!=='true')return disabled();await ensureTables(this.env);return bridge.getOrStartVocab(this.env,p);}
  async answerVocab(p){if(this.env.TELEGRAM_ENABLED!=='true')return disabled();await ensureTables(this.env);return bridge.answerVocab(this.env,p);}
  async advanceVocab(p){if(this.env.TELEGRAM_ENABLED!=='true')return disabled();await ensureTables(this.env);return bridge.advanceVocab(this.env,p);}
  async unlinkTelegram(p){if(this.env.TELEGRAM_ENABLED!=='true')return disabled();await ensureTables(this.env);return bridge.unlinkTelegram(this.env,p);}
}
