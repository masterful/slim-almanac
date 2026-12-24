// All times on the wire are UTC minutes. No coordinates leave the phone for the watch.
var DAY = 1440;
var LIMIT = 14 * DAY;

// NOAA fractional-year approximation to apparent solar elevation. Sample at
// minute resolution so polar days/nights need no special sunrise sentinel.
function solar(now, lat, lon) {
  var rad = Math.PI / 180;
  var sinLat = Math.sin(lat * rad), cosLat = Math.cos(lat * rad);
  var sunrise = Math.sin(-0.833 * rad), civil = Math.sin(-6 * rad);
  var result = { light: false, marks: [] }, previous;
  var year = new Date(now * 60000).getUTCFullYear();
  var start = Date.UTC(year, 0, 1) / 60000;
  var length = Date.UTC(year + 1, 0, 1) / 60000 - start;
  var eq, decl;
  for (var i = 0; i <= 2 * DAY; i++) {
    if (i % 60 === 0) {
      var g = 2 * Math.PI * (now + i - start - 720) / length;
      eq = 229.18 * (0.000075 + 0.001868*Math.cos(g) - 0.032077*Math.sin(g)
           - 0.014615*Math.cos(2*g) - 0.040849*Math.sin(2*g));
      decl = 0.006918 - 0.399912*Math.cos(g) + 0.070257*Math.sin(g)
           - 0.006758*Math.cos(2*g) + 0.000907*Math.sin(2*g)
           - 0.002697*Math.cos(3*g) + 0.00148*Math.sin(3*g);
    }
    var angle = ((now + i) % DAY + eq + 4*lon - 720) * rad / 4;
    var altitude = sinLat*Math.sin(decl) + cosLat*Math.cos(decl)*Math.cos(angle);
    if (!i) result.light = altitude >= sunrise;
    else {
      if ((previous >= civil) !== (altitude >= civil)) result.marks.push(i);
      // High bit marks a sunrise/sunset rather than a civil boundary.
      if ((previous >= sunrise) !== (altitude >= sunrise)) result.marks.push(i | 0x8000);
    }
    previous = altitude;
  }
  return result;
}

function kind(code) {
  if (code >= 95) return 3;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 2;
  return 1;
}

function valid(n) { return typeof n === 'number' && isFinite(n); }

function precipitation(h, index, now) {
  var until = now;
  for (var i = index; i < h.time.length; i++) {
    var t = h.time[i] / 60;
    if (t - now >= LIMIT || t !== h.time[index] / 60 + (i-index)*60) break;
    var p = h.precipitation_probability[i], code = h.weather_code[i];
    if (!valid(p) || p < 0 || p > 100 || !valid(code) || code < 0 || code > 99) break;
    if (p > 0) {
      // Signed minutes retain the start of the current forecast hour.
      return [kind(code), Math.max(1, Math.round(p)), t - now];
    }
    if (code >= 51) break; // conflicting data is not dry
    until = Math.min(t + 60, now + LIMIT);
  }
  return [0, 0, until - now]; // zero duration means unknown
}

function encode(h, now, lat, lon) {
  var index = h.time.indexOf(Math.floor(now / 60) * 3600);
  if (index < 1) throw new Error('No hourly baseline');
  var sun = solar(now, lat, lon);
  var packet = [1, now & 255, (now >>> 8) & 255, (now >>> 16) & 255, now >>> 24, +sun.light];
  // 40 samples starting one UTC hour back for non-integral timezone offsets.
  for (var i = index - 1; i < index + 39; i++) {
    var temp = h.temperature_2m[i];
    var good = h.time[i] === h.time[index] + (i-index)*3600 && valid(temp) && Math.abs(temp) < 120;
    packet.push(good ? Math.round(temp) + 128 : 0);
  }
  var precip = precipitation(h, index, now);
  packet.push(precip[0], precip[1], precip[2] & 255, (precip[2] >> 8) & 255);
  sun.marks.forEach(function(mark) { packet.push(mark & 255, mark >> 8); });
  return packet;
}

module.exports = { encode: encode, solar: solar, precipitation: precipitation };
