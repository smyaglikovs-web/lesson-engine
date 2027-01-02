import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const url=new URL('./src/frontend/utils/bookingTime.js',import.meta.url).href;
const inZone=(TZ,values)=>JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',`import {localBookingEpoch} from ${JSON.stringify(url)}; console.log(JSON.stringify(${JSON.stringify(values)}.map(localBookingEpoch)))`],{env:{...process.env,TZ},encoding:'utf8'}));
const utc=u=>Date.parse(u)/1000;
test('booking local time: normal, missing spring time, repeated autumn time, half-hour DST and fixed zone',()=>{
 assert.deepEqual(inZone('Europe/Vilnius',['2027-03-28T02:30','2027-03-28T03:30','2027-03-28T04:30','2027-10-31T02:30','2027-10-31T03:30','2027-10-31T04:30']),[utc('2027-03-28T00:30:00Z'),null,utc('2027-03-28T01:30:00Z'),utc('2027-10-30T23:30:00Z'),null,utc('2027-10-31T02:30:00Z')]);
 assert.deepEqual(inZone('Australia/Lord_Howe',['2027-04-04T01:15','2027-04-04T01:45','2027-04-04T02:15','2027-10-03T02:15','2027-10-03T02:45']),[utc('2027-04-03T14:15:00Z'),null,utc('2027-04-03T15:45:00Z'),null,utc('2027-10-02T15:45:00Z')]);
 assert.deepEqual(inZone('Europe/Minsk',['2027-03-28T03:30','2027-10-31T03:30','2027-02-31T10:00','garbage']),[utc('2027-03-28T00:30:00Z'),utc('2027-10-31T00:30:00Z'),null,null]);
});
