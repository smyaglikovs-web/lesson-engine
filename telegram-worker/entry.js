import {WorkerEntrypoint} from 'cloudflare:workers';
import {createTransport,refreshStudent,revokeHub,configureWebhook} from './transport.js';
export default createTransport();
export class TelegramTransport extends WorkerEntrypoint {
  async refreshStudent(ids){return refreshStudent(this.env,ids);}
  async revokeHub(ids){return revokeHub(this.env,ids);}
  async configureWebhook(){return configureWebhook(this.env);}
}
