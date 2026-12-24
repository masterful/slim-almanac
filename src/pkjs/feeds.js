var calendar = require('./calendar');
var palette = ['Green', 'Blue', 'Purple', 'Pink', 'Amber'];
var feeds = load();
var pending = [];

// Limit access to Google iCal endpoints, not sign-in, embed or sharing pages.
function valid(url) {
  return /^https:\/\/calendar\.google\.com\/calendar\/ical\/[a-z0-9_@+.%~-]+\/(private-[a-z0-9_-]+|public)\/basic\.ics$/i.test(url);
}

function validRow(item) {
  return item && typeof item.label === 'string' && typeof item.url === 'string' &&
    typeof item.color === 'number' && !!palette[item.color];
}

// A damaged calendar preference must not prevent weather or settings from starting.
function load() {
  var rows;
  try { rows = JSON.parse(localStorage.getItem('calendars') || '[]'); }
  catch (error) { return []; }
  if (!Array.isArray(rows) || rows.length > 4) return [];
  var ids = [];
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    if (!validRow(row) || !valid(row.url)) return [];
    if (row.id !== Math.floor(row.id) || row.id < 1 || row.id > 255 || ids.indexOf(row.id) >= 0) return [];
    ids.push(row.id);
  }
  return rows;
}

function save(values) {
  if (!Array.isArray(values) || values.length > 4) return false;
  var next = [], id = Number(localStorage.getItem('lastCalendarId')) & 255;
  for (var i = 0; i < values.length; i++) {
    var item = values[i];
    if (!validRow(item)) return false;
    var old = feeds.filter(function(f) { return f.id === item.id; })[0];
    var url = item.url.trim() || (old && old.url);
    if (!url || !valid(url) || next.some(function(f) { return f.url === url; })) return false;
    // IDs survive reordering but change when a URL is replaced. Never reuse a
    // previous account's busy bitmap while a new feed is being fetched.
    var unchanged = old && old.url === url;
    if (!unchanged) {
      do { id = id % 255 + 1; }
      while (feeds.concat(next).some(function(f) { return f.id === id; }));
    }
    next.push({id: unchanged ? old.id : id, label: item.label.trim().slice(0, 32),
               color: item.color, url: url});
  }
  var previous = pending;
  pending = [];
  previous.forEach(function(request) { if (request) request.abort(); });
  feeds = next;
  localStorage.setItem('lastCalendarId', id);
  localStorage.setItem('calendars', JSON.stringify(feeds));
  return true;
}

function list() {
  var result = [feeds.length];
  feeds.forEach(function(f) { result.push(f.id, f.color); });
  return result;
}

function refresh(send) {
  feeds.forEach(function(feed, i) {
    if (pending[i]) return;
    var request = pending[i] = new XMLHttpRequest();
    function failed() {
      if (pending[i] !== request) return;
      pending[i] = null;
      send({Calendar: [feed.id, 0]}, 2); // keep the last bitmap, marked stale
    }
    request.onerror = request.ontimeout = failed;
    request.onload = function() {
      if (pending[i] !== request) return;
      if (request.status !== 200) return failed();
      var now = Math.floor(Date.now() / 60000), bits;
      try { bits = calendar.busyMinutes(request.responseText, now); }
      catch (error) { return failed(); }
      pending[i] = null;
      var header = [feed.id, 1, now & 255, (now >>> 8) & 255, (now >>> 16) & 255, now >>> 24];
      send({Calendar: header.concat(bits)}, 2);
    };
    if (!valid(feed.url)) return failed();
    try {
      request.open('GET', feed.url, true);
      request.timeout = 30000;
      request.send();
    } catch (error) { failed(); }
  });
}

// The settings page receives labels and opaque IDs, never stored feed URLs.
function formScript() {
  var rows = feeds.map(function(f) { return {id: f.id, label: f.label, color: f.color}; });
  var data = JSON.stringify(rows).replace(/</g, '\\u003c');
  return 'var getFeeds=(' + require('./feed-form').toString() + ')(' + data + ',' +
    JSON.stringify(palette) + ',' + valid.toString() + ');';
}

module.exports = {formScript: formScript, save: save, refresh: refresh, list: list};
