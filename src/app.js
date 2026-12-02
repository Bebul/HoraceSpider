const sceneList = document.querySelector('#scene-list');
const display = document.querySelector('#display');
const category = document.querySelector('#category');
const groups = document.querySelector('#groups');
const crt = document.querySelector('#crt');
const sceneNames = {
  titulek: 'Titulní obrazovka', hory: 'Horská cesta', propast: 'Propast', doupe: 'Pavoučí doupě',
};

function setCrt(enabled) {
  crt.checked = enabled;
  document.body.classList.toggle('crt-on', enabled);
}

try {
  setCrt(localStorage.getItem('horace.crt') !== 'off');
} catch {
  setCrt(true);
}
crt.addEventListener('change', () => {
  setCrt(crt.checked);
  try {
    localStorage.setItem('horace.crt', crt.checked ? 'on' : 'off');
  } catch {
    // The checkbox also works for local files when browser storage is disabled.
  }
});

for (const [id, label] of Object.entries(sceneNames)) {
  const button = document.createElement('button');
  button.className = 'scene';
  const thumbnail = document.createElement('canvas');
  thumbnail.width = 256;
  thumbnail.height = 192;
  thumbnail.setAttribute('aria-hidden', 'true');
  const bytes = Uint8Array.from(atob(screens[id]), c => c.charCodeAt(0));
  const frame = new ImageData(decodeScreen(bytes), 256, 192);
  thumbnail.getContext('2d').putImageData(frame, 0, 0);
  button.append(thumbnail, label);
  button.setAttribute('aria-pressed', 'false');
  sceneList.append(button);
  button.addEventListener('click', () => {
    for (const other of sceneList.children) other.setAttribute('aria-pressed', String(other === button));
    display.getContext('2d').putImageData(frame, 0, 0);
    document.querySelector('#caption').textContent = label;
    display.setAttribute('aria-label', label);
  });
  if (id === 'titulek') button.click();
}

for (const tab of document.querySelectorAll('nav button')) {
  tab.addEventListener('click', () => {
    for (const other of document.querySelectorAll('nav button')) {
      const selected = other === tab;
      other.setAttribute('aria-pressed', String(selected));
      document.getElementById(other.getAttribute('aria-controls')).hidden = !selected;
    }
  });
}

function spectrumColor(index) {
  return `rgb(${index & 2 ? 205 : 0}, ${index & 4 ? 205 : 0}, ${index & 1 ? 205 : 0})`;
}

function createTile(sheet, frame) {
  const figure = document.createElement('figure');
  const pixels = document.createElement('div');
  pixels.className = 'pixels';
  const canvas = document.createElement('canvas');
  canvas.width = frame.w;
  canvas.height = frame.h;
  canvas.style.width = (frame.w === 256 ? frame.w : frame.w * 3) + 'px';
  const ctx = canvas.getContext('2d');
  ctx.drawImage(sheet, frame.x, frame.y, frame.w, frame.h, 0, 0, frame.w, frame.h);
  for (const [col, attr] of frame.attrs.entries()) {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = spectrumColor(attr & 7);
    ctx.fillRect(col * 8, 0, 8, frame.h);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = spectrumColor((attr >> 3) & 7);
    ctx.fillRect(col * 8, 0, 8, frame.h);
  }
  const caption = document.createElement('figcaption');
  caption.textContent = '$' + frame.address.toString(16).toUpperCase();
  pixels.append(canvas);
  figure.append(pixels, caption);
  return figure;
}

for (const kind of new Set(atlas.map(group => group.category))) category.add(new Option(kind));
const sheet = new Image();
function showAtlas() {
  groups.replaceChildren();
  for (const group of atlas) {
    if (category.value !== 'Vše' && category.value !== group.category) continue;
    const block = document.createElement('section');
    block.className = group.category === 'Titulek' ? 'group wide' : 'group';
    const title = document.createElement('h2');
    title.textContent = group.category + ' · ' + group.name;
    const tiles = document.createElement('div');
    tiles.className = 'tile-list';
    for (const frame of group.frames) tiles.append(createTile(sheet, frame));
    block.append(title, tiles);
    groups.append(block);
  }
}
sheet.addEventListener('load', () => {
  showAtlas();
  category.addEventListener('change', showAtlas);
});
sheet.addEventListener('error', () => { groups.textContent = 'Soubor assets/sprites.png se nepodařilo načíst.'; });
sheet.src = 'assets/sprites.png';
