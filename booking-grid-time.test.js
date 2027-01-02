import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bookingZone,bookingWallEpoch,weekMonday,weekBookingCells,civilDay,gridBookingSlot,validBookingSlot} from './src/bookingGridTime.js';
const epoch=s=>Date.parse(s)/1000;
test('six days, thirteen hourly slots, final 20:50, no Sunday',()=>{
 const zone='Europe/Minsk',monday='2027-01-04',cells=weekBookingCells(monday,zone);
 assert.equal(cells.length,78);assert.ok(cells.every(c=>c.slot&&validBookingSlot(c.slot.startsAt,c.slot.endsAt,zone)));
 assert.deepEqual(cells[0].slot,{startsAt:epoch('2027-01-04T05:00Z'),endsAt:epoch('2027-01-04T05:50Z')});
 assert.deepEqual(cells[77].slot,{startsAt:epoch('2027-01-09T17:00Z'),endsAt:epoch('2027-01-09T17:50Z')});
 assert.equal(gridBookingSlot('2027-01-10',8,zone),null);assert.equal(gridBookingSlot(monday,21,zone),null);
 assert.equal(gridBookingSlot(monday,7,zone),null);assert.equal(validBookingSlot(cells[0].slot.startsAt,cells[0].slot.endsAt+600,zone),false);
 assert.equal(weekMonday(epoch('2027-01-03T22:00Z'),zone),monday);
 assert.equal(civilDay('2027-01-31',1),'2027-02-01');assert.equal(civilDay('2027-02-30'),null);
});
test('teacher timezone anchored across DST; reject gaps, folds and non-hour starts',()=>{
 const z='Europe/Vilnius';assert.equal(bookingWallEpoch('2027-03-28',3,30,z),null);assert.equal(bookingWallEpoch('2027-10-31',3,30,z),null);
 assert.equal(gridBookingSlot('2027-03-27',8,z).startsAt,epoch('2027-03-27T06:00Z'));
 assert.equal(gridBookingSlot('2027-03-29',8,z).startsAt,epoch('2027-03-29T05:00Z'));
 assert.equal(bookingWallEpoch('2027-04-04',1,45,'Australia/Lord_Howe'),null);
 assert.equal(bookingWallEpoch('2027-10-03',2,15,'Australia/Lord_Howe'),null);
 assert.equal(validBookingSlot(epoch('2027-03-29T05:30Z'),epoch('2027-03-29T06:20Z'),z),false);
 assert.equal(bookingZone('not/a-zone'),null);assert.equal(bookingZone('+03:00'),null);
});
