// Serialized into the local Pebble configuration page. No network access needed.
module.exports = function(rows, colors, valid) {
  var list = document.getElementById('calendars');
  var add = document.getElementById('add');

  function order() {
    add.disabled = list.children.length >= 4;
    Array.prototype.forEach.call(list.children, function(row, i) {
      row.querySelector('legend').textContent = 'Priority ' + (i + 1);
      row.querySelector('.up').disabled = i === 0;
      row.querySelector('.down').disabled = i === list.children.length - 1;
    });
  }

  function append(item) {
    if (list.children.length >= 4) return;
    var row = document.createElement('fieldset');
    row.innerHTML = '<legend></legend><input type="text" maxlength="32" placeholder="Name, e.g. Work">' +
      '<input type="password" autocomplete="off"><label>Colour<select></select></label>' +
      '<div><button class="up">Up</button><button class="down">Down</button><button class="remove">Remove</button></div>';
    row.feedId = item.id;
    row.querySelector('input').value = item.label;
    row.querySelector('[type=password]').placeholder = item.id ? 'Leave blank to keep link' : 'Google iCal address';
    var select = row.querySelector('select');
    colors.forEach(function(name) { select.add(new Option(name)); });
    select.selectedIndex = item.color;
    row.querySelector('.up').onclick = function() {
      list.insertBefore(row, row.previousElementSibling);
      order();
    };
    row.querySelector('.down').onclick = function() {
      list.insertBefore(row.nextElementSibling, row);
      order();
    };
    row.querySelector('.remove').onclick = function() { list.removeChild(row); order(); };
    list.appendChild(row);
    order();
  }
  rows.forEach(append);
  add.onclick = function() { append({id: 0, label: '', color: list.children.length}); };

  return function() {
    var result = [], links = [];
    for (var i = 0; i < list.children.length; i++) {
      var row = list.children[i], url = row.querySelector('[type=password]').value.trim();
      if ((url || !row.feedId) && !valid(url)) {
        alert('Calendar ' + (i + 1) + ': use the Google iCal address ending in /basic.ics.');
        return null;
      }
      if (url && links.indexOf(url) !== -1) { alert('Duplicate calendar address.'); return null; }
      links.push(url);
      result.push({id: row.feedId, label: row.querySelector('input').value,
                   color: row.querySelector('select').selectedIndex, url: url});
    }
    return result;
  };
};
