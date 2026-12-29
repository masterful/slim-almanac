var forecast = require('./forecast');
var feeds = require('./feeds');
var enabled = localStorage.getItem('weather') === 'yes';
var theme = Number(localStorage.getItem('theme'));
if (theme !== 1 && theme !== 2) theme = 0;
var generation = 0, running = false;

// Serialize calendar replies and weather through one AppMessage outbox.
var queue = [];
function flush() {
  var item = queue[0];
  if (!item) return;
  function next() { queue.shift(); flush(); }
  if (item.version !== generation) return next();
  Pebble.sendAppMessage(item.message, next, function() {
    if (item.retries-- > 0) setTimeout(flush, 1500);
    else next();
  });
}
function send(message, retries) {
  queue.push({message: message, retries: retries, version: generation});
  if (queue.length === 1) flush();
}

function coordinate(value, limit) {
  return typeof value === 'number' && Math.abs(value) <= limit;
}

function refresh() {
  if (!enabled || running) return;
  running = true;
  var version = generation;
  function failed() {
    if (version !== generation) return;
    running = false;
    console.log('Forecast unavailable; keeping cached data');
  }
  function located(position) {
    if (version !== generation) return;
    var coords = position && position.coords;
    if (!coords || !coordinate(coords.latitude, 90) || !coordinate(coords.longitude, 180)) return failed();
    var lat = +coords.latitude.toFixed(2), lon = +coords.longitude.toFixed(2);
    var request = new XMLHttpRequest();
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
      '&hourly=temperature_2m,precipitation_probability,weather_code&timeformat=unixtime&timezone=GMT' +
      '&past_hours=2&forecast_hours=338';
    request.onerror = request.ontimeout = failed;
    request.onload = function() {
      if (version !== generation) return;
      if (request.status !== 200) return failed();
      try {
        var packet = forecast.encode(JSON.parse(request.responseText).hourly,
                                     Math.floor(Date.now() / 60000), lat, lon);
        running = false;
        send({Theme: theme, Enabled: 1, Forecast: packet}, 2);
      } catch (error) { failed(); }
    };
    try {
      request.open('GET', url, true);
      request.timeout = 25000;
      request.send();
    } catch (error) { failed(); }
  }
  try {
    navigator.geolocation.getCurrentPosition(located, failed,
      {enableHighAccuracy: false, timeout: 20000, maximumAge: 15 * 60000});
  } catch (error) { failed(); }
}

function sync() {
  send({Theme: theme, Enabled: +enabled, CalendarList: feeds.list()}, 2);
  feeds.refresh(send);
  refresh();
}
Pebble.addEventListener('ready', sync);
Pebble.addEventListener('appmessage', function(e) {
  if (e.payload.Refresh & 1) refresh();
  if (e.payload.Refresh & 2) {
    send({CalendarList: feeds.list()}, 2);
    feeds.refresh(send);
  }
});

Pebble.addEventListener('showConfiguration', function() {
  var page = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light dark">' +
    '<style>:root{color-scheme:light dark;--paper:#fff;--ink:#181818}' +
    'html,body{background:var(--paper)}' +
    // Set text directly in the iOS web view rather than relying on root inheritance.
    'html,body,h2,h3,p,label,legend,summary,small{color:var(--ink);-webkit-text-fill-color:currentColor}' +
    'body{font:18px system-ui;max-width:32rem;margin:1.25rem auto;padding:0 1.25rem;line-height:1.4}' +
    'h2,h3{margin:0 0 .5rem}p,details{font-size:1rem;margin:.25rem 0 .75rem}summary{cursor:pointer}' +
    'section{margin-top:1.25rem;border-top:1px solid #888;padding-top:1rem}' +
    'select,button,input:not([type=checkbox]){font:inherit;padding:.5em;width:100%;box-sizing:border-box;margin:.2em 0;' +
    'background-color:#f2f2f2;color:inherit;border:1px solid #888;border-radius:.3em}' +
    'button:disabled{opacity:.5}input::placeholder{color:#606060;opacity:1}a{color:#064fb5}' +
    '@media (prefers-color-scheme:dark){:root{--paper:#121212;--ink:#f5f5f5}' +
    'select,button,input:not([type=checkbox]){background-color:#292929}' +
    'input::placeholder{color:#bbb}a{color:#93c5ff}}' +
    'fieldset{margin:1em 0;min-width:0}fieldset div{display:flex;gap:.3em}' +
    'fieldset button{font-size:.9em}#save{margin-top:1.5em}' +
    'small{display:block;text-align:center;color:#808080}</style>' +
    '<h2>slim almanac</h2><label>Watch theme<select id="mode"><option>Auto</option><option>Light</option>' +
    '<option>Dark</option></select></label><p>Auto is light from sunrise to sunset. Without solar times, it stays dark.</p>' +
    '<label><input id="weather" type="checkbox"> Weather and solar times</label>' +
    '<p>Uses your location for hourly forecasts from <a href="https://open-meteo.com/">Open-Meteo</a>.</p>' +
    '<details><summary>How location is used</summary><p>Your phone sends coordinates rounded to 0.01° to Open-Meteo each hour. ' +
    'Turning this off clears the forecast on your watch.</p></details>' +
    '<section id="feeds"><h3>Google calendars</h3><p>Up to four iCal feeds. When events overlap, the first calendar takes priority.</p>' +
    '<details><summary>Calendar privacy</summary><p>Anyone with an iCal link can read that calendar. ' +
    'Links stay on your phone. Only busy times and colours go to your watch.</p></details>' +
    '<div id="calendars"></div><button id="add">+ Add calendar</button></section>' +
    '<button id="save">Save</button><small>Settings v2</small><script>' +
    'var url=location.search&&new URLSearchParams(location.search).get("return_to");' +
    'if(!/^https?:\\/\\//i.test(url))url=null;' +
    'if(url){document.getElementById("feeds").hidden=true;}else{' + feeds.formScript() + '}' +
    'var m=document.getElementById("mode"),w=document.getElementById("weather");' +
    'm.selectedIndex=' + theme + ';w.checked=' + enabled + ';document.getElementById("save").onclick=function(){' +
    // Only the phone callback receives calendar data. Omitting it preserves saved feeds.
    'var settings=[m.selectedIndex,w.checked];' +
    'if(!url){var f=getFeeds();if(!f)return;settings.push(f);}' +
    'location.href=(url||"pebblejs://close#")+encodeURIComponent(JSON.stringify(settings));};</script>';
  Pebble.openURL('data:text/html;charset=utf-8,' + encodeURIComponent(page));
});
Pebble.addEventListener('webviewclosed', function(event) {
  if (!event.response) return;
  var settings;
  // Some phone clients already decoded the fragment. Preserve %40 in iCal paths.
  try { settings = JSON.parse(event.response); } catch (error) {
    try { settings = JSON.parse(decodeURIComponent(event.response)); } catch (invalid) { return; }
  }
  if (!Array.isArray(settings) || [0,1,2].indexOf(settings[0]) < 0 ||
      typeof settings[1] !== 'boolean') return;
  if (settings.length > 2 && !feeds.save(settings[2])) return;
  generation++;
  running = false;
  theme = settings[0];
  enabled = settings[1];
  localStorage.setItem('theme', theme);
  localStorage.setItem('weather', enabled ? 'yes' : 'no');
  sync();
});
