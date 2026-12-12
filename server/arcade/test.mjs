// Tests for the game room's logic (room.js), run with: node server/arcade/test.mjs
import assert from 'node:assert/strict';
import { RoomCore, cleanName, cleanRoomId, newRoomId, newKey, MAX_PLAYERS } from './room.js';

let t = 0;
const room = new RoomCore({ now: () => t });
room.setKey('k'.repeat(32));
const car = [];
room.carOpen((l) => car.push(JSON.parse(l)), () => {});
const phone = () => { const s = { got: [], closed: null, send(x) { this.got.push(JSON.parse(x)); }, close(c) { this.closed = c; } }; return s; };

// the stream starts with hello
assert.equal(car[0].t, 'hello');

// four phones get slots 1..4, a fifth is told the room is full
const ph = [1, 2, 3, 4].map((i) => { const s = phone(); assert.equal(room.phoneOpen(s, 'pid' + i, 'P' + i), i); return s; });
const fifth = phone();
assert.equal(room.phoneOpen(fifth, 'pid5', 'Five'), 0);
assert.equal(fifth.got[0].t, 'full'); assert.equal(fifth.closed, 4001);
assert.equal(ph[0].got[0].t, 'you'); assert.equal(ph[0].got[0].p, 1);

// input reaches the car with the player's slot
room.phoneMessage(2, JSON.stringify({ t: 'in', d: { s: 1 } }));
assert.deepEqual(car[car.length - 1], { t: 'in', d: { s: 1 }, p: 2 });
// ping is answered by the room, not passed on
const before = car.length;
room.phoneMessage(1, JSON.stringify({ t: 'ping', c: 5 }));
assert.equal(car.length, before); assert.equal(ph[0].got[ph[0].got.length - 1].t, 'pong');
// junk is ignored
room.phoneMessage(1, 'not json'); room.phoneMessage(1, '[1,2]'); room.phoneMessage(1, JSON.stringify({ t: 'x'.repeat(40) }));
assert.equal(car.length, before);

// kept messages come back to a phone that reloads, and it gets its old slot
room.carSend([{ to: 0, t: 'mode', mode: 'lobby', keep: true }, { to: 3, t: 'mode', mode: 'draw', word: 'CAT', keep: true }]);
room.phoneClose(3, ph[2]);
assert.equal(car[car.length - 1].t, 'leave');
const again = phone();
assert.equal(room.phoneOpen(again, 'pid3'), 3);
assert.deepEqual(again.got.map((m) => m.mode || m.t), ['you', 'lobby', 'draw']);
assert.equal(again.got[0].name, 'P3');                           // the name it had
assert.equal(car[car.length - 1].back, true);

// a quiet slot (gone over a minute) goes to a newcomer when the room is full
room.phoneClose(4, ph[3]);
t += 61000;
const late = phone();
assert.equal(room.phoneOpen(late, 'pid6', 'Late'), 4);

// the car can take a player out
room.carDrop(2);
assert.equal(ph[1].got[ph[1].got.length - 1].t, 'bye');
assert.ok(!room.players[2]);

// the key
assert.ok(room.checkKey('k'.repeat(32))); assert.ok(!room.checkKey('nope')); assert.ok(!room.checkKey(undefined));

// names and ids
assert.equal(cleanName('  <b>Ali</b>  ', 1), 'bAli/b');
assert.equal(cleanName('', 3), 'Player 3');
assert.equal(cleanName('a'.repeat(30), 1).length, 12);
const r = (n) => Uint8Array.from({ length: n }, (_, i) => (i * 37) & 255);
assert.ok(cleanRoomId(newRoomId(r)));
assert.equal(cleanRoomId('abcd2345'), 'ABCD2345'); assert.equal(cleanRoomId('ABCD0O11'), null);
assert.equal(newKey(r).length, 32);
assert.equal(MAX_PLAYERS, 4);

// the car going away tells the phones; a new car stream replaces the old one
room.carGone(1);
assert.equal(late.got[late.got.length - 1].t, 'host');
assert.equal(late.got[late.got.length - 1].on, false);
let closed = 0;
room.carOpen(() => {}, () => { closed++; });
room.carOpen(() => {}, () => {});
assert.equal(closed, 1);

// idle: nobody for the time given
const idle = new RoomCore({ now: () => t });
t += 10;
assert.ok(!idle.idle(1000)); t += 2000; assert.ok(idle.idle(1000));

console.log('arcade room: all tests passed');
