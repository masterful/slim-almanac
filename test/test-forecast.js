// Synthetic hourly data. No real network or location access.
const assert = require('node:assert/strict');
const forecast = require('../src/pkjs/forecast');
const now = Date.UTC(2026, 2, 20, 12) / 60000;
const h = {
  time: Array.from({length: 340}, (_, i) => (now + (i - 2) * 60) * 60),
  temperature_2m: Array(340).fill(-10),
  precipitation_probability: Array(340).fill(0),
  weather_code: Array(340).fill(0)
};
const next = () => forecast.precipitation(h, 2, now);
assert.deepEqual(next(), [0, 0, 14 * 1440]);
for (const code of [null, -1, 100, 61]) {
  h.weather_code[2] = code;
  assert.deepEqual(next(), [0, 0, 0], 'unknown or conflicting weather is not dry');
}
h.weather_code[2] = 0;
h.precipitation_probability[2] = 0.1;
assert.deepEqual(next(), [1, 1, 0]);
h.precipitation_probability[2] = 0;
h.time[3] += 60;
assert.deepEqual(next(), [0, 0, 60], 'stop at the first gap');
h.time[3] -= 60;
h.precipitation_probability[26] = null;
assert.deepEqual(next(), [0, 0, 1440]);
h.precipitation_probability[2] = null;
assert.deepEqual(next(), [0, 0, 0]);
h.precipitation_probability[2] = 0;
h.precipitation_probability[3] = 10;
h.precipitation_probability[4] = 90;
for (const [code, kind] of [[61, 1], [73, 2], [95, 3]]) {
  h.weather_code[3] = code;
  assert.deepEqual(next(), [kind, 10, 60]);
}
const packet = Buffer.from(forecast.encode(h, now + 70, 0, 0));
assert.equal(packet.readUInt32LE(1), now + 70);
assert.equal(packet[6], 118);
assert.equal(packet[46], 3);
assert.equal(packet.readInt16LE(48), -10);
const sun = forecast.solar(now, 0, 0);
assert.equal(sun.light, true);
assert.equal(sun.marks.length, 8);
assert.ok((sun.marks[0] & 0x8000) && (sun.marks[0] & 0x7fff) < 380);
assert.equal(forecast.solar(now + 720, 0, 0).light, false);
const summer = Date.UTC(2026, 5, 21) / 60000;
assert.deepEqual(forecast.solar(summer, 85, 0), {light: true, marks: []});
assert.deepEqual(forecast.solar(summer, -85, 0), {light: false, marks: []});

// Exercise the companion's permission boundary and cancelling an in-flight fetch.
const events = {}, sent = [];
let requests = 0, response;
global.Pebble = {
  addEventListener(name, fn) { events[name] = fn; },
  sendAppMessage(message, done) { sent.push(message); done(); }
};
global.localStorage = { getItem() { return null; }, setItem() {} };
Object.defineProperty(global, 'navigator', {value: {geolocation: {
  getCurrentPosition(fn) {
    requests++;
    fn({coords: {latitude: 10.1234, longitude: 20.5678}});
  }
}}});
global.XMLHttpRequest = class {
  open(method, url) { assert.match(url, /latitude=10.12&longitude=20.57/); }
  send() { response = this; }
};
require('../src/pkjs/index');
// Run the generated settings script with the callback CloudPebble appends.
let page;
Pebble.openURL = url => { page = decodeURIComponent(url.slice(url.indexOf(',') + 1)); };
events.showConfiguration();
for (const url of ['https://cloudpebble.repebble.com/ide/emulator/config?',
                   'http://localhost:1234/close?', 'https://example.org/', '', 'javascript:alert(1)']) {
  const fields = {mode: {}, weather: {}, feeds: {}, calendars: {children: []}, add: {}, save: {}};
  const context = {document: {getElementById: id => fields[id]}, URLSearchParams,
    location: {search: url && '?return_to=' + encodeURIComponent(url)}};
  require('node:vm').runInNewContext(page.split('<script>')[1].split('</script>')[0], context);
  fields.mode.selectedIndex = 1;
  fields.save.onclick();
  const external = url.startsWith('http');
  assert.equal(!!fields.feeds.hidden, external);
  assert.equal(decodeURIComponent(context.location.href),
    external ? url + '[1,false]' : 'pebblejs://close#[1,false,[]]');
}

events.ready();
assert.equal(requests, 0);
events.webviewclosed({response: '[1,true]'});
assert.equal(requests, 1);
events.webviewclosed({response: '[2,false]'});
assert.deepEqual(sent.at(-1), {Theme: 2, Enabled: 0, CalendarList: [0]});
response.onload();
assert.equal(sent.length, 3);

// A malformed settings response must not opt in. A failed request must allow retry.
events.webviewclosed({response: '{"0":0,"1":true}'});
assert.equal(requests, 1);
const location = navigator.geolocation;
navigator.geolocation = null;
events.webviewclosed({response: '[0,true]'});
navigator.geolocation = location;
events.appmessage({payload: {Refresh: 1}});
assert.equal(requests, 2);
response.ontimeout();
events.appmessage({payload: {Refresh: 1}});
assert.equal(requests, 3);
console.log('Forecast, solar and opt-in checks passed');
