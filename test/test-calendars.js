// Synthetic iCal data only. No credentials, location, network or running emulator.
const assert = require('node:assert/strict');
const {busyMinutes} = require('../src/pkjs/calendar');
const base = Date.UTC(2026, 3, 4) / 60000;
const wrap = body => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}\r\nEND:VCALENDAR\r\n`;
const event = body => `BEGIN:VEVENT\n${body}\nEND:VEVENT`;
const busy = busyMinutes(wrap([
  event('UID:a\nDTSTART:20260403T235500Z\nDTEND:20260404T001500Z'),
  event('UID:b\nDTSTART:20260404T001000Z\nDURATION:PT10M'),
  event('UID:c\nDTSTART:20260404T002000Z\nDURATION:PT30M\nTRANSP:TRANSPARENT'),
  event('UID:d\nDTSTART:20260401T010000Z\nDURATION:PT15M\nRRULE:FREQ=DAILY'),
  event('UID:e\nDTSTART:20260401T020000Z\nDURATION:PT15M\nRRULE:FREQ=DAILY\nEXDATE:20260404T020000Z'),
  event('UID:f\nDTSTART:20260401T030000Z\nDURATION:PT15M\nRRULE:FREQ=DAILY'),
  event('UID:f\nRECURRENCE-ID:20260404T030000Z\nSTATUS:CANCELLED'),
  event('UID:g\nDTSTART:20260401T040000Z\nDURATION:PT15M\nRRULE:FREQ=DAILY'),
  event('UID:g\nRECURRENCE-ID:20260404T040000Z\nDTSTART:20260404T050000Z\nDURATION:PT15M'),
  'BEGIN:VFREEBUSY\nFREEBUSY:20260404T060000Z/PT15M\nFREEBUSY;FBTYPE=FREE:20260404T070000Z/PT1H\nEND:VFREEBUSY',
  'BEGIN:VTIMEZONE\nTZID:Example\nBEGIN:STANDARD\nDTSTART:19700101T000000\nTZOFFSETFROM:+0200\nTZOFFSETTO:+0200\nEND:STANDARD\nEND:VTIMEZONE',
  event('UID:h\nDTSTART;TZID=Example:20260404T100000\nDURATION:PT15M')
].join('\n')), base);
assert.equal(busy.length, 120);
for (let m = 0; m < 960; ++m) {
  const expected = m < 20 || [60, 300, 360, 480].some(t => t <= m && m < t+15);
  assert.equal(Boolean(busy[m >> 3] & (1 << (m % 8))), expected, 'minute ' + m);
}
assert.throws(() => busyMinutes('<html>login required</html>', base));
assert.throws(() => busyMinutes(wrap(event('UID:x\nDTSTART;TZID=Unknown:20260404T100000')), base));

// Half-open windows: round partial minutes outwards, but not zero-length events.
const edges = busyMinutes(wrap([
  event('UID:instant\nDTSTART:20260404T000030Z'),
  event('UID:partial\nDTSTART:20260404T000159Z\nDTEND:20260404T000201Z'),
  event('UID:last\nDTSTART:20260404T155959Z\nDURATION:PT1H'),
  event('UID:outside\nDTSTART:20260404T160000Z\nDURATION:PT1H')
].join('\n')), base);
assert.equal(edges[0], 0b110);
assert.equal(edges.at(-1), 0b10000000);
assert.throws(() => busyMinutes(wrap(event('UID:bad\nDTSTART:20260404T010000Z\n' +
  'RRULE:FREQ=DAILY\nEXDATE:20260405T010000Z\nEXDATE;TZID=Unknown:20260406T010000')), base), /VTIMEZONE/);

const stored = {calendars: 'not json'}, requests = [], packets = [];
global.localStorage = { getItem: key => stored[key], setItem: (key, value) => stored[key] = value };
global.XMLHttpRequest = class {
  open(method, url) { this.url = url; }
  send() { requests.push(this); }
  abort() { this.aborted = true; }
};
const feeds = require('../src/pkjs/feeds');
assert.deepEqual(feeds.list(), [0]);
const entries = [0,1,2,3].map(color => ({color, label: 'Calendar ' + color,
  url: `https://calendar.google.com/calendar/ical/test${color}%40example.org/private-example/basic.ics`}));
assert.equal(feeds.save(entries), true);
assert.deepEqual(feeds.list(), [4,1,0,2,1,3,2,4,3]);
assert.equal(feeds.save(entries.concat(entries[0])), false);
assert.equal(feeds.save([{...entries[0], url:'https://calendar.google.com.example.org/'}]), false);
assert.ok(!feeds.formScript().includes('private-example'));
feeds.refresh(packet => packets.push(packet));
assert.equal(requests.length, 4);
requests[2].status = 200;
requests[2].responseText = wrap('');
requests[2].onload();
requests[0].onerror();
assert.equal(packets[0].Calendar.length, 126);
assert.deepEqual(packets[0].Calendar.slice(0,2), [3,1]);
assert.deepEqual(packets[1].Calendar, [1,0]);
assert.equal(feeds.save([{id:4,label:'Last first',color:4,url:''}, {id:1,label:'Next',color:0,url:''}]), true);
assert.deepEqual(feeds.list(), [2,4,4,1,0]);
assert.equal(requests[3].aborted, true);
requests[3].onerror();
assert.equal(packets.length, 2);
// Changing the link must invalidate the old availability, even with the same label.
assert.equal(feeds.save([{...entries[2], id: 4}]), true);
assert.notEqual(feeds.list()[1], 4);
assert.equal(feeds.save([]), true);
assert.deepEqual(feeds.list(), [0]);
assert.equal(stored.calendars, '[]');
console.log('iCal expansion, filtering, ordering, colours, cancellation and removal passed');
