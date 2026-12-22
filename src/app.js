import { initializeApp } from 'firebase/app';
import { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, collection, doc, addDoc, setDoc, updateDoc, deleteDoc, onSnapshot, writeBatch } from 'firebase/firestore';
import { firebaseConfig, LIST_ID } from './config.js';

const $ = id => document.getElementById(id);
const listEl = $('list'), statusEl = $('status');
let items = [], photoData = null, ready = false;
let me = '';
try { me = localStorage.getItem('lc-name') || ''; } catch {}

const app = initializeApp(firebaseConfig);
// Sin getAuth(): así no se descarga el código de inicio de sesión con Google, que no usamos
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
const fs = initializeFirestore(app, { localCache: persistentLocalCache() });
const col = collection(fs, 'lists', LIST_ID, 'items');


const CATS = [
  ['fruta', 'Fruta y verdura', 'manzana platano plátano melocoton melocotón nectarina cereza piña mango ciruela albaricoque mandarina pomelo frambuesa arandano arándano coliflor puerro alcachofa berenjena calabaza perejil naranja limon limón pera uva fresa melon melón sandia sandía kiwi tomate lechuga cebolla ajo patata pimiento zanahoria calabacin calabacín pepino aguacate fruta verdura espinaca brocoli brócoli champiñon champiñón judia judía'],
  ['pan', 'Panadería', 'pan barra baguette bolleria bollería magdalena croissant tostada picos'],
  ['carne', 'Carne y pescado', 'pollo carne ternera cerdo lomo filete filetes hamburguesa salchicha costilla chuleta solomillo secreto pluma panceta bacon beicon conejo cordero picada pescado merluza salmon salmón atun atún gamba gambas langostino sardina bacalao lubina dorada boqueron boquerón calamar sepia mejillon mejillón pulpo'],
  ['embutidos', 'Embutidos', 'embutido embutidos chorizo jamon jamón salchichon salchichón fuet longaniza mortadela salami sobrasada morcilla butifarra cecina pavo fiambre york chopped lacon lacón'],
  ['frescos', 'Lácteos y huevos', 'leche yogur yogurt yoghurt yogures queso quesos quesito quesitos mantequilla margarina nata natillas flan cuajada requeson requesón mozzarella burrata philadelphia actimel danone danonino petit huevo huevos batido kefir kéfir'],
  ['despensa', 'Despensa', 'arroz pasta macarrones espagueti lentejas garbanzos alubias harina azucar azúcar sal aceite vinagre tomate frito conserva cafe café cola cacao chocolate galletas cereales legumbre especias caldo'],
  ['bebida', 'Bebidas', 'agua cerveza vino refresco zumo coca fanta aquarius bebida'],
  ['congelados', 'Congelados', 'helado congelado congelados pizza guisantes nuggets hielo'],
  ['limpieza', 'Limpieza y hogar', 'lejia lejía detergente suavizante fregasuelos lavavajillas estropajo bayeta bolsas basura papel cocina servilletas limpiacristales friegaplatos jabon jabón'],
  ['higiene', 'Higiene', 'champu champú gel pasta dientes cepillo desodorante compresas tampones papel higienico higiénico pañales colonia maquinilla'],
  ['otros', 'Otros', ''],
];
const CAT_NAME = Object.fromEntries(CATS.map(c => [c[0], c[1]]));
const norm = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// Frases de varias palabras que mandan sobre las palabras sueltas
const PHRASES = [
  ['pasta de dientes', 'higiene'], ['pasta dental', 'higiene'], ['papel higienico', 'higiene'], ['cepillo de dientes', 'higiene'],
  ['papel de cocina', 'limpieza'], ['papel cocina', 'limpieza'], ['bolsas de basura', 'limpieza'],
  ['tomate frito', 'despensa'], ['tomate triturado', 'despensa'], ['tomate natural', 'despensa'], ['pan rallado', 'despensa'],
  ['coca cola', 'bebida'], ['coca-cola', 'bebida'],
  ['leche corporal', 'higiene'], ['leche hidratante', 'higiene'], ['leche limpiadora', 'higiene'], ['leche solar', 'higiene'],
  ['crema hidratante', 'higiene'], ['crema corporal', 'higiene'], ['crema de manos', 'higiene'], ['crema facial', 'higiene'], ['crema solar', 'higiene'], ['crema de afeitar', 'higiene'],
  ['crema de cacao', 'despensa'], ['crema de cacahuete', 'despensa'], ['mantequilla de cacahuete', 'despensa'], ['cafe con leche', 'despensa'],
  ['chocolate con leche', 'despensa'], ['arroz con leche', 'frescos'], ['crema de leche', 'frescos'], ['leche de', 'frescos'], ['pizza', 'congelados'],
  ['lomo embuchado', 'embutidos'], ['cinta de lomo', 'embutidos'], ['pechuga de pavo', 'embutidos'], ['pechuga de pollo', 'carne'], ['jamon de pavo', 'embutidos'],
  ['queso de cerdo', 'embutidos'],
];
function guessCat(name){
  const n = norm(name).replace(/\s+/g, ' ');
  for (const [p, id] of PHRASES) if (n.includes(p)) return id;
  // Si hay varias palabras conocidas, manda la que va primero: "zumo de naranja" es bebida
  let best = 'otros', pos = Infinity;
  for (const [id, , words] of CATS) for (const w of words.split(' ')) {
    if (!w) continue;
    const m = new RegExp('\\b' + norm(w) + '(s|es)?\\b').exec(n);
    if (m && m.index < pos) { pos = m.index; best = id; }
  }
  return best;
}

let statusTimer;
const setStatus = (t, err) => {
  statusEl.textContent = t || ''; statusEl.className = err ? 'err' : '';
  // Los avisos de "no se pudo guardar" se quitan solos
  clearTimeout(statusTimer); if (t && t.startsWith('No se pudo guardar')) statusTimer = setTimeout(() => setStatus(''), 6000);
};
const okUrl = u => typeof u === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(u);

function fmtTime(ms){
  if (typeof ms !== 'number' || !ms) return '';
  const d = new Date(ms), now = new Date();
  const hm = d.toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'});
  return d.toDateString() === now.toDateString() ? 'hoy ' + hm : d.toLocaleDateString('es-ES',{day:'numeric',month:'short'}) + ' ' + hm;
}

// Cantidad: vacía = 1. "2" se ve "×2"; "2 kg" sube a "3 kg". Texto sin número no se suma.
const qtyNum = q => { const m = /^\s*(\d+)(.*)$/.exec(q || ''); return m ? [+m[1], m[2]] : null; };
// Peso: "200 g", "200g", "1 kg", "1,5 kg" -> gramos
const gramsOf = q => {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(g|gr|grs|gramos?|kg|kgs|kilos?)\.?\s*$/i.exec(q || '');
  if (!m) return null;
  const v = parseFloat(m[1].replace(',', '.'));
  return Math.round(/^k/i.test(m[2]) ? v * 1000 : v);
};
const fmtG = g => g >= 1000 ? String(g / 1000).replace('.', ',') + ' kg' : g + ' g';
const normQty = q => { const g = gramsOf(q); return g ? fmtG(g) : q; };
const STEP_G = 50;
// Productos que se suelen comprar al peso
const byWeight = it => it.cat === 'embutidos' || it.cat === 'carne' || /\bques(o|os|ito|itos)\b/.test(norm(it.name || '')) || gramsOf(it.qty) !== null;
function bump(q, add){
  const g = gramsOf(q);
  if (g !== null) return fmtG(Math.max(STEP_G, g + add * STEP_G));
  if (!q || !q.trim()) return add > 0 ? String(1 + add) : '';
  const m = qtyNum(q); if (!m) return null;
  const v = Math.max(1, m[0] + add);
  return v === 1 && !m[1].trim() ? '' : (v + m[1]).slice(0, 12);
}

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const icon = (d, s = 22) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const save = (it, data) => run(updateDoc(doc(col, it.id), data));

// "En el carro" se puede plegar (se recuerda en este móvil)
let folded = false; try { folded = !!localStorage.getItem('lc-fold'); } catch {}

function card(title, color, list, foldable){
  const s = el('section', 'card'); s.style.setProperty('--c', color);
  const h = el('h2', 'sec'), p = el('span', 'pill');
  p.append(el('span', 'dot'), title); h.append(p);
  const ul = el('ul'); ul.append(...list.map(itemEl));
  if (foldable) {
    const b = el('button', '', String(list.length)); b.type = 'button'; b.insertAdjacentHTML('beforeend', icon('M6 15l6-6 6 6', 20));
    b.setAttribute('aria-label', 'Mostrar u ocultar lo que está en el carro');
    const show = () => { b.setAttribute('aria-expanded', String(!folded)); ul.classList.toggle('hidden', folded); s.classList.toggle('fold', folded); };
    b.onclick = () => { folded = !folded; try { folded ? localStorage.setItem('lc-fold', '1') : localStorage.removeItem('lc-fold'); } catch {} show(); };
    show(); h.append(b);
  } else h.append(el('span', 'n', String(list.length)));
  s.append(h, ul);
  return s;
}

function render(){
  const sorted = [...items].sort((a,b) => (a.done - b.done) || (a.at - b.at));
  const pending = items.filter(i => !i.done).length, all = items.length > 0 && !pending;
  if (ready) $('count').textContent = items.length ? (pending ? `${pending === 1 ? 'Falta' : 'Faltan'} ${pending} de ${items.length}` : '¡Todo en el carro!') : 'Lista vacía';
  $('prog').style.transform = `scaleX(${items.length ? (items.length - pending) / items.length : 0})`;
  $('empty').classList.toggle('hidden', !ready || items.length > 0);
  $('finish').disabled = !items.length; $('finish').classList.toggle('all', all);
  const out = [];
  const urg = sorted.filter(i => i.urg && !i.done);
  if (urg.length) out.push(card('Urgente', '#e0412b', urg));
  for (const [cid, cname] of CATS) {
    const group = sorted.filter(i => i.cat === cid && !i.done && !i.urg);
    if (group.length) out.push(card(cname, COLORS[cid], group));
  }
  const got = sorted.filter(i => i.done);
  if (got.length) out.push(card('En el carro', '#2f7d4a', got, true));
  listEl.replaceChildren(...out);
  // Solo se anima lo nuevo: así la lista no parpadea con cada cambio
  if (ready) { for (const i of items) seen.add(i.id); firstPaint = false; }
}
const seen = new Set(); let firstPaint = true;

function itemEl(it){
  const li = el('li', it.done ? 'done' : '');
  if (!firstPaint && !seen.has(it.id)) li.classList.add('new');
  const chk = el('button', 'chk'); chk.setAttribute('aria-label', (it.done ? 'Desmarcar ' : 'Marcar como cogido: ') + it.name);
  chk.innerHTML = '<i><svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg></i>';
  chk.onclick = () => { if (!it.done) buzz(); save(it, { done: !it.done }); };

  const st = it.done ? null : stepper(it);
  // La cantidad va en los botones − / +; si no los hay (tachado o texto libre), junto al nombre
  const qty = it.qty && !st ? (/^\d+$/.test(it.qty) ? ` ×${it.qty}` : ` · ${it.qty}`) : '';
  const n = el('div', 'name', it.name + qty);
  n.onclick = () => chk.click();
  li.append(chk, n);
  if (!it.done) {
    const u = el('button', 'urgb' + (it.urg ? ' on' : '')); u.append(el('i', '', '!'));
    u.setAttribute('aria-label', (it.urg ? 'Quitar urgente: ' : 'Marcar urgente: ') + it.name); u.setAttribute('aria-pressed', String(it.urg));
    u.onclick = () => save(it, { urg: !it.urg });
    li.append(u);
  }
  const more = el('button', 'more'); more.setAttribute('aria-label', 'Más opciones de ' + it.name);
  more.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';
  more.onclick = () => openItem(it);
  li.append(more);

  const info = el('div', 'info'), m = el('div', 'meta');
  if (okUrl(it.photo)) {
    const b = el('button', 'ph'); b.setAttribute('aria-label', 'Ver foto');
    const im = el('img'); im.src = it.photo; im.alt = ''; b.append(im);
    b.onclick = () => { $('bigImg').src = it.photo; $('pic').showModal(); };
    info.append(b);
  }
  if (it.urg && !it.done) {
    const t = el('span', 'ctag ell', CAT_NAME[it.cat] || 'Otros'); t.style.setProperty('--c', COLORS[it.cat] || COLORS.otros);
    m.append(t);
  }
  if (it.by) m.append(el('span', 'who ell', it.by));
  m.append(el('span', 'ell', fmtTime(it.at)));
  info.append(m); if (st) info.append(st);
  li.append(info);
  swipe(li, () => removeItem(it));
  return li;
}

// Botones − cantidad +. En lo que va al peso, tocar la cantidad abre los gramos
function stepper(it){
  if (bump(it.qty, 1) === null) return null;
  const g = gramsOf(it.qty), q = qtyNum(it.qty), s = el('div', 'step');
  const btn = (text, label, add) => {
    const b = el('button', 'pm', text); b.setAttribute('aria-label', label + it.name);
    b.onclick = () => save(it, { qty: bump(it.qty, add) });
    return b;
  };
  if (g !== null ? g > STEP_G : q && q[0] > 1) s.append(btn('−', g !== null ? `Quitar ${STEP_G} g a ` : 'Uno menos de ', -1));
  const label = /^\d+$/.test(it.qty) ? '×' + it.qty : it.qty;
  if (byWeight(it)) {
    const b = el('button', 'g', label || 'gramos'); b.setAttribute('aria-label', 'Poner gramos a ' + it.name);
    b.onclick = () => gramsFor(it);
    s.append(b);
  } else if (label) s.append(el('b', 'ell', label));
  s.append(btn('+', g !== null ? `Añadir ${STEP_G} g a ` : 'Uno más de ', 1));
  return s;
}
const gramsFor = it => pickGrams(it.name, it.qty, q => save(it, { qty: q }));

// Hoja con el resto de opciones de un artículo
function openItem(it){
  const box = el('div', 'opts');
  const opt = (d, text, fn, note, cls = '') => {
    const b = el('button', 'opt ' + cls); b.type = 'button'; b.innerHTML = icon(d);
    b.append(text); if (note) b.append(el('small', 'ell', note));
    b.onclick = () => { catDlg.close(); fn(); };
    box.append(b);
  };
  opt('M4 20h4L19 9l-4-4L4 16zM13 7l4 4', 'Editar', () => openEdit(it));
  opt('M4 6h16M4 12h16M4 18h10', 'Cambiar sección', () => pickCat(it), CAT_NAME[it.cat]);
  if (!it.done && byWeight(it)) opt('M5 20h14l-2-11H7zM9.5 9a2.5 2.5 0 1 1 5 0', 'Poner gramos', () => gramsFor(it), gramsOf(it.qty) !== null ? it.qty : '');
  opt('M5 7h14M10 4h4M7 7l1 13h8l1-13', 'Borrar', () => removeItem(it), '', 'bad');
  catDlg.replaceChildren(el('h2', '', it.name), box);
  catDlg.showModal();
}
let editing = null;
function openEdit(it){
  editing = it; $('editName').value = it.name; $('editQty').value = it.qty;
  $('edit').showModal();
}
$('editNo').onclick = () => $('edit').close();
$('edit').addEventListener('click', e => { if (e.target === $('edit')) $('edit').close(); });
$('editF').onsubmit = e => {
  e.preventDefault();
  const name = $('editName').value.trim(); if (!name) { $('editName').focus(); return; }
  const qty = normQty($('editQty').value.trim());
  $('edit').close();
  if (name !== editing.name || qty !== editing.qty) save(editing, { name, qty });
};

// Vibración cortita al meter algo en el carro (solo en móviles que la tienen)
const buzz = () => { try { navigator.vibrate && navigator.vibrate(15); } catch {} };

// Deslizar un artículo hacia la izquierda para borrarlo
function swipe(li, onDelete){
  let x0 = 0, y0 = 0, dx = 0, id = null, on = false, gone = false;
  const reset = () => {
    li.classList.remove('swiping'); li.classList.add('swipe-back'); li.style.removeProperty('--sx'); li.style.background = '';
    setTimeout(() => li.classList.remove('swipe-back'), 220);
  };
  li.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;
    id = e.pointerId; x0 = e.clientX; y0 = e.clientY; dx = 0; on = false;
  });
  li.addEventListener('pointermove', e => {
    if (e.pointerId !== id || gone) return;
    const mx = e.clientX - x0, my = e.clientY - y0;
    if (!on) {
      if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { id = null; return; }
      if (mx > -12) return;
      on = true; li.classList.add('swiping');
      try { li.setPointerCapture(id); } catch {}
    }
    dx = Math.min(0, mx);
    li.style.setProperty('--sx', dx + 'px');
    const far = -dx > li.offsetWidth * .35;
    li.style.background = `linear-gradient(to left, ${far ? 'var(--red)' : 'var(--redsoft)'} ${-dx}px, transparent ${-dx}px)`;
  });
  const end = e => {
    if (e.pointerId !== id) return;
    id = null;
    if (!on) return;
    // Que el toque no cuente además como "marcar"
    const eat = ev => { ev.stopPropagation(); ev.preventDefault(); };
    li.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => li.removeEventListener('click', eat, { capture: true }), 350);
    if (-dx > li.offsetWidth * .35) {
      gone = true; buzz();
      li.style.setProperty('--sx', -li.offsetWidth + 'px'); li.classList.replace('swiping', 'swipe-back');
      setTimeout(onDelete, 180);
    } else reset();
  };
  li.addEventListener('pointerup', end);
  li.addEventListener('pointercancel', e => { if (e.pointerId === id) { id = null; if (on) reset(); } });
}

const COLORS = { fruta:'#3f9b4f', pan:'#c98a3a', carne:'#c8463d', embutidos:'#a8385f', frescos:'#4a8fd6', despensa:'#a7743f', bebida:'#2aa3a8', congelados:'#6fb8e6', limpieza:'#8b5cc7', higiene:'#d66ba0', otros:'#8a847d' };
const catDlg = document.createElement('dialog');
catDlg.className = 'sheet';
document.body.append(catDlg);
catDlg.addEventListener('click', e => { if (e.target === catDlg) catDlg.close(); });
function openCats(title, current, onPick, withAuto){
  catDlg.replaceChildren();
  const h = document.createElement('h2'); h.textContent = title;
  const grid = document.createElement('div'); grid.className = 'chips';
  const list = withAuto ? [['', 'Automática', ''], ...CATS] : CATS;
  for (const [cid, cname] of list) {
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'chip' + (cid === current ? ' on' : '');
    const dot = document.createElement('span'); dot.className = 'dot'; b.style.setProperty('--c', COLORS[cid] || 'var(--red)');
    b.append(dot, cname);
    b.onclick = () => { catDlg.close(); onPick(cid); };
    grid.append(b);
  }
  catDlg.append(h, grid);
  catDlg.showModal();
}
function pickCat(it){
  openCats('Sección de "' + it.name + '"', it.cat, cid => { if (cid !== it.cat) run(updateDoc(doc(col, it.id), { cat: cid })); });
}
const GRAMS = [100, 150, 200, 250, 300, 400, 500, 1000];
function pickGrams(name, current, onPick){
  catDlg.replaceChildren();
  const h = document.createElement('h2'); h.textContent = '¿Cuánto de "' + name + '"?';
  const grid = document.createElement('div'); grid.className = 'chips';
  const cur = gramsOf(current);
  const opts = GRAMS.map(g => [fmtG(g), fmtG(g)]);
  opts.push(['', 'Sin peso (unidades)']);
  for (const [val, label] of opts) {
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'chip' + ((val ? gramsOf(val) === cur : cur === null) ? ' on' : '');
    b.textContent = label;
    b.onclick = () => { catDlg.close(); onPick(val); };
    grid.append(b);
  }
  catDlg.append(h, grid);
  catDlg.showModal();
}
let newCat = '';
const showGramBtn = () => {
  const name = $('name').value.trim();
  const cat = newCat || (name ? guessCat(name) : '');
  $('gr').classList.toggle('hidden', !name || !byWeight({ name, cat, qty: $('qty').value }));
};
$('name').addEventListener('input', () => { showGramBtn(); showNewCat(); });
$('gr').onclick = () => pickGrams($('name').value.trim() || 'esto', $('qty').value, q => { $('qty').value = q; showGramBtn(); });
// Si no se elige sección, enseña la que se va a poner sola según lo que se escribe
function showNewCat(){
  const b = $('cat'), name = $('name').value.trim(), cat = newCat || (name ? guessCat(name) : '');
  b.style.setProperty('--c', COLORS[cat] || 'var(--mute)');
  b.replaceChildren(el('span', 'dot'), el('span', 'ell', cat ? CAT_NAME[cat] : 'Sección'));
  b.insertAdjacentHTML('beforeend', icon('M6 9l6 6 6-6', 18));
}
$('cat').onclick = () => openCats('¿En qué sección?', newCat, cid => { newCat = cid; showNewCat(); showGramBtn(); }, true);
showNewCat();

function shrink(file){
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let max = 900, q = .7, out;
      const c = document.createElement('canvas');
      for (let i = 0; i < 6; i++) {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        out = c.toDataURL('image/jpeg', q);
        if (out.length < 200000) break;
        max *= .8; q = Math.max(.45, q - .08);
      }
      res(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img')); };
    img.src = url;
  });
}

let authOk; const authReady = new Promise(r => authOk = r);
async function run(f){
  try { await authReady; await (typeof f === 'function' ? f() : f); } catch (e) { console.error(e); setStatus('No se pudo guardar. Revisa la conexión e inténtalo otra vez.', true); }
}



const toastEl = document.createElement('div'); toastEl.className = 'toast hidden'; toastEl.setAttribute('role','status');
document.body.append(toastEl);
let toastTimer;
function toast(text, btnText, onBtn, ms = 5000){
  clearTimeout(toastTimer);
  toastEl.replaceChildren();
  const t = document.createElement('span'); t.textContent = text; toastEl.append(t);
  if (btnText) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = btnText;
    b.onclick = () => { hideToast(); onBtn(); };
    toastEl.append(b);
  }
  toastEl.classList.remove('hidden');
  toastTimer = setTimeout(hideToast, ms);
}
function hideToast(){ clearTimeout(toastTimer); toastEl.classList.add('hidden'); }
// Con el teclado abierto, el aviso sube para quedar encima del teclado
const vv = window.visualViewport;
if (vv) {
  const place = () => {
    const kb = Math.max(0, innerHeight - vv.height - vv.offsetTop);
    toastEl.style.bottom = kb > 80 ? (kb + 12) + 'px' : '';
  };
  vv.addEventListener('resize', place); vv.addEventListener('scroll', place);
}

function removeItem(it){
  const { id, ...rest } = it;
  const back = { name: rest.name, qty: rest.qty, cat: rest.cat, done: rest.done, urg: rest.urg, at: rest.at, by: rest.by };
  if (okUrl(it.photo)) back.photo = it.photo;
  run(deleteDoc(doc(col, id)));
  toast('Borrado: ' + it.name, 'Deshacer', () => run(() => setDoc(doc(col, id), back)));
}

function addItem(data){
  clearForm();
  run(() => addDoc(col, data));
}
function clearForm(){
  newCat = ''; $('name').value = ''; $('qty').value = '';
  showNewCat();
  showGramBtn();
  $('name').focus();
  setStatus('');
}

$('f').onsubmit = e => {
  e.preventDefault();
  const name = $('name').value.trim(); if (!name) { $('name').focus(); return; }
  const data = { name, qty: normQty($('qty').value.trim()), cat: newCat || guessCat(name), done: false, at: Date.now(), by: me };
  const key = t => norm(t).replace(/\s+/g, ' ').trim();
  const a = key(name);
  // Igual palabra a palabra, aceptando plural: "chocolates milka" = "chocolate milka"
  const w1 = (x, y) => x === y || x + 's' === y || y + 's' === x || x + 'es' === y || y + 'es' === x;
  const same = b => { const p = a.split(' '), q = b.split(' '); return p.length === q.length && p.every((x, i) => w1(x, q[i])); };
  const dup = items.find(i => !i.done && same(key(i.name))) || items.find(i => i.done && same(key(i.name)));
  if (dup) {
    clearForm();
    if (dup.done) {
      // Ya estaba en el carro: vuelve a la lista en vez de repetirse
      run(updateDoc(doc(col, dup.id), { done: false, qty: data.qty, at: Date.now(), by: me }));
      toast(`"${dup.name}" vuelve a la lista`);
      return;
    }
    const g1 = gramsOf(dup.qty), g2 = gramsOf(data.qty), n = qtyNum(data.qty);
    const nq = g1 !== null || g2 !== null ? (g1 !== null && g2 !== null ? fmtG(g1 + g2) : null) : bump(dup.qty, n ? n[0] : 1), prev = dup.qty;
    if (nq === null) { toast(`"${dup.name}" ya está en la lista`); return; }
    run(updateDoc(doc(col, dup.id), { qty: nq }));
    toast(`"${dup.name}" ya estaba: ahora ${gramsOf(nq) !== null ? nq : '×' + qtyNum(nq)[0]}`, 'Deshacer', () => run(updateDoc(doc(col, dup.id), { qty: prev })));
    return;
  }
  hideToast();
  addItem(data);
};

async function clear(onlyDone){
  $('dlg').close();
  const todo = items.filter(i => !onlyDone || i.done);
  const batch = writeBatch(fs);
  todo.forEach(i => batch.delete(doc(col, i.id)));
  await run(batch.commit());
  setStatus(onlyDone ? 'Quitado lo tachado.' : 'Lista vaciada. ¡Buena compra!');
}
function listGroups(){
  const sorted = [...items].sort((a,b) => a.at - b.at);
  const groups = [];
  const urg = sorted.filter(i => i.urg && !i.done);
  if (urg.length) groups.push(['Urgente', '#e0412b', urg, true]);
  for (const [cid, cname] of CATS) {
    const g = sorted.filter(i => i.cat === cid && !i.done && !i.urg);
    if (g.length) groups.push([cname, COLORS[cid], g]);
  }
  const got = sorted.filter(i => i.done);
  if (got.length) groups.push([`En el carro (${got.length})`, '#2f7d4a', got]);
  return groups;
}
async function listImage(){
  try { await document.fonts.ready; } catch {}
  const W = 1080, P = 56, F = 'Rubik, system-ui, sans-serif', R = 36, ROW = 100;
  const groups = listGroups();
  const cardH = n => 118 + n * ROW + 20;
  const H = 300 + groups.reduce((h, g) => h + cardH(g[2].length) + 36, 0) + 90;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const rr = (X, Y, w, h, r) => { x.beginPath(); if (x.roundRect) x.roundRect(X, Y, w, h, r); else x.rect(X, Y, w, h); };
  const hex = (col, a) => { const n = parseInt(col.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
  x.fillStyle = '#f6f1ec'; x.fillRect(0, 0, W, H);
  const g0 = x.createLinearGradient(0, 0, W, 260); g0.addColorStop(0, '#e8503a'); g0.addColorStop(1, '#c93422');
  x.fillStyle = g0; rr(0, -40, W, 300, 48); x.fill();
  x.fillStyle = 'rgba(255,255,255,.08)'; x.beginPath(); x.arc(W - 90, 40, 170, 0, Math.PI * 2); x.fill();
  x.beginPath(); x.arc(W - 250, 230, 70, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#fff'; x.font = `700 84px ${F}`; x.fillText('La compra', P, 128);
  const d = new Date();
  const pending = items.filter(i => !i.done).length;
  let sub = d.toLocaleDateString('es-ES', { weekday:'long', day:'numeric', month:'long' });
  sub = sub.charAt(0).toUpperCase() + sub.slice(1);
  x.font = `400 36px ${F}`; x.fillStyle = 'rgba(255,255,255,.9)'; x.fillText(sub, P, 188);
  const pill = pending ? `Faltan ${pending}` : 'Todo cogido';
  x.font = `700 32px ${F}`; const pw = x.measureText(pill).width + 44;
  x.fillStyle = '#fff'; rr(W - P - pw, 150, pw, 56, 28); x.fill();
  x.fillStyle = '#c93422'; x.fillText(pill, W - P - pw + 22, 189);
  const fit = (t, max) => { if (x.measureText(t).width <= max) return t; while (t.length > 1 && x.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; };
  let y = 300;
  for (const [title, color, list, isUrg] of groups) {
    const h = cardH(list.length);
    x.save(); x.shadowColor = 'rgba(60,30,20,.10)'; x.shadowBlur = 28; x.shadowOffsetY = 8;
    x.fillStyle = '#fff'; rr(P, y, W - 2 * P, h, R); x.fill(); x.restore();
    x.save(); rr(P, y, W - 2 * P, h, R); x.clip(); x.fillStyle = color; x.fillRect(P, y, 12, h); x.restore();
    x.font = `700 34px ${F}`; const tw = x.measureText(title).width + 52;
    x.fillStyle = hex(color, .13); rr(P + 40, y + 34, tw, 58, 29); x.fill();
    x.fillStyle = color; x.beginPath(); x.arc(P + 62, y + 63, 8, 0, Math.PI * 2); x.fill();
    x.fillText(title, P + 80, y + 75);
    let iy = y + 118;
    list.forEach((it, k) => {
      const cy = iy + ROW / 2;
      if (k) { x.fillStyle = '#efe9e3'; x.fillRect(P + 40, iy, W - 2 * P - 80, 2); }
      const bx = P + 40;
      x.lineWidth = 4.5; x.strokeStyle = it.done ? '#2f7d4a' : hex(color, .7);
      rr(bx, cy - 26, 52, 52, 14);
      if (it.done) { x.fillStyle = '#2f7d4a'; x.fill(); }
      x.stroke();
      if (it.done) { x.strokeStyle = '#fff'; x.lineWidth = 6; x.lineCap = 'round'; x.lineJoin = 'round'; x.beginPath(); x.moveTo(bx + 13, cy); x.lineTo(bx + 23, cy + 10); x.lineTo(bx + 40, cy - 11); x.stroke(); }
      const tx = bx + 80;
      let byW = 0, tagW = 0;
      if (it.by) { x.font = `500 26px ${F}`; byW = x.measureText(it.by).width + 32; }
      const tag = isUrg ? (CAT_NAME[it.cat] || 'Otros') : '', tagC = COLORS[it.cat] || COLORS.otros;
      if (tag) { x.font = `600 24px ${F}`; tagW = x.measureText(tag).width + 28; }
      x.font = `500 42px ${F}`; x.fillStyle = it.done ? '#a39b93' : '#1d1a17';
      const right = W - P - 40;
      const shown = fit(it.name, right - tx - byW - (tag ? tagW + 12 : 0) - 24 - (it.qty ? 120 : 0));
      x.fillText(shown, tx, cy + 15);
      let ex = tx + x.measureText(shown).width;
      if (it.done) { x.fillRect(tx, cy - 1, ex - tx, 3); }
      if (it.qty) { x.font = `400 34px ${F}`; x.fillStyle = '#8a837c'; const q = fit(/^\d+$/.test(it.qty) ? '  ×' + it.qty : '  · ' + it.qty, 120); x.fillText(q, ex, cy + 13); }
      if (tag) {
        const tx0 = right - byW - (it.by ? 12 : 0) - tagW;
        x.fillStyle = hex(tagC, .14); rr(tx0, cy - 20, tagW, 40, 20); x.fill();
        x.font = `600 24px ${F}`; x.fillStyle = tagC; x.fillText(tag, tx0 + 14, cy + 8);
      }
      if (it.by) {
        x.fillStyle = '#f6f1ec'; rr(right - byW, cy - 22, byW, 44, 22); x.fill();
        x.font = `500 26px ${F}`; x.fillStyle = '#6e665f'; x.fillText(it.by, right - byW + 16, cy + 9);
      }
      iy += ROW;
    });
    y += h + 36;
  }
  x.font = `400 26px ${F}`; x.fillStyle = '#a39b93'; x.textAlign = 'center';
  x.fillText('Lista de la compra · ' + d.toLocaleTimeString('es-ES', { hour:'2-digit', minute:'2-digit' }), W / 2, H - 44);
  x.textAlign = 'left';
  return new Promise(r => c.toBlob(r, 'image/png'));
}
$('dl').onclick = async () => {
  if (!items.length) { toast('La lista está vacía, no hay nada que descargar.'); return; }
  const btn = $('dl'); btn.disabled = true;
  try {
    const blob = await listImage();
    const d = new Date(), pad = n => String(n).padStart(2, '0');
    const fname = `lista-compra-${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}.png`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = fname;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast('Lista guardada en tus descargas como imagen.');
  } catch (e) { console.error(e); toast('No se pudo crear la imagen.'); }
  btn.disabled = false;
};
$('finish').onclick = () => $('dlg').showModal();
$('clearAll').onclick = () => clear(false);
$('clearDone').onclick = () => clear(true);
$('cancel').onclick = () => $('dlg').close();
$('pic').onclick = () => $('pic').close();
$('dlg').addEventListener('click', e => { if (e.target === $('dlg')) $('dlg').close(); });

// Tu nombre: se puede cambiar tocándolo arriba; "Ahora no" deja de preguntarlo
const showMe = () => { $('meTxt').textContent = me || 'Tu nombre'; $('meBtn').setAttribute('aria-label', me ? `Apuntas como ${me}. Cambiar nombre` : 'Poner tu nombre'); };
const askName = () => { $('whoName').value = me; $('who').showModal(); };
$('meBtn').onclick = askName;
$('whoF').onsubmit = e => {
  e.preventDefault();
  me = $('whoName').value.trim().slice(0, 20);
  try { localStorage.setItem('lc-name', me); if (!me) localStorage.setItem('lc-skip', '1'); } catch {}
  $('who').close(); showMe();
};
$('whoSkip').onclick = () => { try { localStorage.setItem('lc-skip', '1'); } catch {} $('who').close(); };
let skipName = false; try { skipName = !!localStorage.getItem('lc-skip'); } catch {}
showMe();
if (!me && !skipName) askName();

// Modo súper: esconde el formulario para ver más lista (se recuerda en este móvil)
function setSuper(on, focus){
  $('f').classList.toggle('hidden', on); $('superBar').classList.toggle('hidden', !on);
  try { on ? localStorage.setItem('lc-super', '1') : localStorage.removeItem('lc-super'); } catch {}
  if (focus) $('name').focus();
}
$('hideF').onclick = () => { $('name').blur(); setSuper(true); };
$('showF').onclick = () => setSuper(false, true);
try { if (localStorage.getItem('lc-super')) setSuper(true); } catch {}

// Pantalla encendida mientras la app está abierta (en el súper no se apaga)
let lock = null;
async function keepAwake(){
  if (!('wakeLock' in navigator) || document.visibilityState !== 'visible' || lock) return;
  try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch {}
}
document.addEventListener('visibilitychange', keepAwake);
addEventListener('pointerdown', keepAwake, { passive: true });
keepAwake();

const timer = setTimeout(() => { if (!ready) setStatus('La lista tarda en cargar. ¿Tienes conexión?', true); }, 10000);
onAuthStateChanged(auth, user => {
  if (!user) return;
  authOk();
  onSnapshot(col, snap => {
    ready = true; clearTimeout(timer);
    if (statusEl.textContent.startsWith('La lista tarda')) setStatus('');
    items = snap.docs.map(d => { const x = d.data() || {}; return { id: d.id, name: String(x.name || ''), qty: String(x.qty || ''), done: !!x.done, urg: !!x.urg, at: Number(x.at) || 0, by: String(x.by || ''), cat: CAT_NAME[x.cat] ? x.cat : guessCat(String(x.name || '')), photo: x.photo }; });
    render();
  }, e => { console.error(e); setStatus('No se puede leer la lista ahora mismo.', true); });
});
signInAnonymously(auth).catch(e => { console.error(e); setStatus('No se pudo conectar con la lista.', true); });

const netUI = () => $('offline').classList.toggle('hidden', navigator.onLine);
addEventListener('online', netUI); addEventListener('offline', netUI); netUI();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
render();
