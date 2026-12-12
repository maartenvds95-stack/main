// Projecten: elk project bevat een tekening (met achtergrond), een begroting en een planning.
// De pagina's werken met een "werkkopie" (tekening in IndexedDB 'cadTekenen', budget en planning in localStorage).
// Het actieve project ís die werkkopie; bij wisselen wordt hij bewaard in 'bouwProjecten' en de nieuwe ingeladen.
(function () {
    const SCRIPT_SRC = document.currentScript ? document.currentScript.src : location.href;
    const ACTIVE = 'bouwActiefProject';
    const BUDGET = 'bouwBudget', PLANNING = 'bouwPlanning';

    function openDB(name, store) {
        return new Promise((res, rej) => {
            const r = indexedDB.open(name, 1);
            r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(store)) r.result.createObjectStore(store); };
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
        });
    }
    function tx(dbp, store, mode, fn) {
        return dbp.then(db => new Promise((res, rej) => {
            const t = db.transaction(store, mode), req = fn(t.objectStore(store));
            t.oncomplete = () => res(req && req.result);
            t.onerror = () => rej(t.error);
        }));
    }
    let pdb, cdb;
    const P = () => (pdb = pdb || openDB('bouwProjecten', 'projects'));
    const C = () => (cdb = cdb || openDB('cadTekenen', 'kv'));
    const proj = {
        get: id => tx(P(), 'projects', 'readonly', s => s.get(id)),
        put: rec => tx(P(), 'projects', 'readwrite', s => s.put(rec, rec.id)),
        del: id => tx(P(), 'projects', 'readwrite', s => s.delete(id)),
        all: () => tx(P(), 'projects', 'readonly', s => s.getAll())
    };
    const cad = {
        get: k => tx(C(), 'kv', 'readonly', s => s.get(k)),
        set: (k, v) => v == null ? tx(C(), 'kv', 'readwrite', s => s.delete(k)) : tx(C(), 'kv', 'readwrite', s => s.put(v, k))
    };
    const uid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const activeId = () => localStorage.getItem(ACTIVE);
    const parse = s => { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } };
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    async function readWorking() {
        let tekening = null, bg = null;
        try { tekening = await cad.get('state'); bg = await cad.get('bg'); } catch (e) {}
        if (!tekening) tekening = localStorage.getItem('cadDrawingState');
        return { tekening: tekening || null, bg: bg || null, budget: parse(localStorage.getItem(BUDGET)), planning: parse(localStorage.getItem(PLANNING)) };
    }
    async function writeWorking(rec) {
        await cad.set('state', rec.tekening || null);
        await cad.set('bg', rec.bg || null);
        localStorage.removeItem('cadDrawingState');
        rec.budget ? localStorage.setItem(BUDGET, JSON.stringify(rec.budget)) : localStorage.removeItem(BUDGET);
        rec.planning ? localStorage.setItem(PLANNING, JSON.stringify(rec.planning)) : localStorage.removeItem(PLANNING);
    }
    // Werkkopie bewaren in het actieve project
    async function snapshot() {
        if (window.bouwProjectFlush) { try { await window.bouwProjectFlush(); } catch (e) {} }
        const id = activeId();
        if (!id) return;
        const rec = await proj.get(id);
        if (!rec) return;
        const w = await readWorking();
        const before = JSON.stringify([rec.tekening, rec.bg && rec.bg.src && rec.bg.src.length, rec.budget, rec.planning]);
        Object.assign(rec, w);
        if (JSON.stringify([rec.tekening, rec.bg && rec.bg.src && rec.bg.src.length, rec.budget, rec.planning]) !== before) rec.updated = Date.now();
        await proj.put(rec);
    }
    function emptyProject(naam) {
        const now = Date.now();
        return {
            id: uid(), naam, created: now, updated: now, tekening: null, bg: null,
            budget: { project: { naam, budget: 0, onvoorzien: 10 }, posten: [] },
            planning: { project: { naam }, zoom: 12, taken: [] }
        };
    }
    async function ensure() {
        const list = await proj.all();
        if (!list.length) {
            // Eerste keer: het huidige werk wordt het eerste project
            const rec = Object.assign(emptyProject('Mijn project'), await readWorking(), { autoStart: true });
            await proj.put(rec);
            localStorage.setItem(ACTIVE, rec.id);
            return rec;
        }
        let cur = list.find(p => p.id === activeId());
        if (!cur) {
            cur = list.sort((a, b) => b.updated - a.updated)[0];
            await writeWorking(cur);
            localStorage.setItem(ACTIVE, cur.id);
            location.reload();
        }
        return cur;
    }
    async function openProject(id, skipSnapshot) {
        if (!skipSnapshot) await snapshot();
        const rec = await proj.get(id);
        if (!rec) return;
        window.bouwProjectSwitching = true;
        await writeWorking(rec);
        localStorage.setItem(ACTIVE, id);
        location.reload();
    }

    // ---------- Overzicht van gegevens per project ----------
    function stats(rec) {
        const out = [];
        const t = typeof rec.tekening === 'string' ? parse(rec.tekening) : rec.tekening;
        if (t && t.objects) {
            const walls = t.objects.filter(o => o.cadType === 'wall').length;
            let m2 = 0; t.objects.forEach(o => { if (o.symbolType === 'ruimte' && o.roomName) m2 += parseFloat(o.roomName.split('|')[1]) || 0; });
            if (walls || m2) out.push(`📐 ${walls} muren${m2 ? ' · ' + m2.toFixed(1).replace('.', ',') + ' m²' : ''}`);
            else if (t.objects.length) out.push(`📐 ${t.objects.length} objecten`);
        }
        if (rec.bg) out.push('🖼️ plattegrond');
        const b = rec.budget;
        if (b && b.posten && b.posten.length) {
            const n = v => typeof v === 'number' ? v : (parseFloat(String(v || '').replace(/\./g, '').replace(',', '.')) || 0);
            let s = 0; b.posten.forEach(p => p.items.forEach(it => s += n(it.aantal) * n(it.prijs) * (1 + n(it.btw) / 100)));
            out.push('💶 ' + new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(s));
        }
        if (rec.planning && rec.planning.taken && rec.planning.taken.length) out.push(`📅 ${rec.planning.taken.length} taken`);
        return out.length ? out.join(' · ') : 'Nog leeg';
    }
    const fmtDate = ms => new Date(ms).toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

    // ---------- Weergave ----------
    const css = `
    .pj-btn { display:inline-flex; align-items:center; gap:6px; max-width:240px; background: var(--btn, var(--btn-bg, #363d59)); color: var(--light, var(--text-light, #c0caf5)); border:1px solid var(--accent, #7aa2f7); padding:6px 12px; border-radius:6px; cursor:pointer; font-size:.85rem; font-weight:600; }
    .pj-btn span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .pj-btn:hover { background: var(--accent, #7aa2f7); color:#1a1b26; }
    .pj-modal { position:fixed; inset:0; background:rgba(0,0,0,.6); display:none; align-items:center; justify-content:center; z-index:2000; font-family:'Segoe UI',Tahoma,sans-serif; }
    .pj-modal.show { display:flex; }
    .pj-box { background: var(--side, var(--sidebar-bg, #24283b)); color: var(--text, var(--text-main, #a9b1d6)); border:1px solid var(--border, var(--border-color, #414868)); border-radius:10px; padding:18px 20px; width:min(680px, 94vw); max-height:86vh; display:flex; flex-direction:column; }
    .pj-box h2 { margin:0 0 4px; font-size:1.15rem; color: var(--light, var(--text-light, #c0caf5)); }
    .pj-hint { font-size:.8rem; opacity:.8; margin:0 0 12px; line-height:1.45; }
    .pj-top { display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px; }
    .pj-top input { flex:1; min-width:180px; }
    .pj-box button { background: var(--btn, var(--btn-bg, #363d59)); color: var(--light, var(--text-light, #c0caf5)); border:1px solid var(--border, var(--border-color, #414868)); padding:6px 11px; border-radius:5px; cursor:pointer; font-size:.82rem; }
    .pj-box button:hover { background: var(--accent, #7aa2f7); color:#1a1b26; }
    .pj-box button.pj-primary { background: var(--accent, #7aa2f7); color:#1a1b26; font-weight:bold; border-color: var(--accent, #7aa2f7); }
    .pj-box button.pj-danger:hover { background: var(--danger, #f7768e); }
    .pj-box input { background: var(--bg, var(--bg-dark, #1a1b26)); color: var(--light, var(--text-light, #c0caf5)); border:1px solid var(--border, var(--border-color, #414868)); border-radius:5px; padding:6px 9px; font-size:.88rem; }
    .pj-list { overflow:auto; display:flex; flex-direction:column; gap:8px; padding-right:2px; }
    .pj-item { border:1px solid var(--border, var(--border-color, #414868)); border-radius:8px; padding:10px 12px; background: var(--panel, var(--panel-bg, #2f354f)); }
    .pj-acct { border:1px solid var(--border, var(--border-color, #414868)); border-radius:8px; padding:10px 12px; background: var(--panel, var(--panel-bg, #2f354f)); margin-bottom:12px; }
    .pj-item.cur { border-color: var(--accent, #7aa2f7); box-shadow: 0 0 0 1px var(--accent, #7aa2f7) inset; }
    .pj-row { display:flex; align-items:center; gap:8px; }
    .pj-name { flex:1; font-weight:700; color: var(--light, var(--text-light, #c0caf5)); font-size:.95rem; }
    .pj-tag { font-size:.7rem; background: var(--accent, #7aa2f7); color:#1a1b26; border-radius:10px; padding:1px 8px; font-weight:bold; }
    .pj-meta { font-size:.76rem; opacity:.8; margin:4px 0 8px; }
    .pj-acts { display:flex; gap:6px; flex-wrap:wrap; }
    .pj-toast { position:fixed; bottom:20px; left:50%; transform:translateX(-50%); background: var(--side, var(--sidebar-bg, #24283b)); border:1px solid var(--accent, #7aa2f7); color: var(--light, var(--text-light, #c0caf5)); padding:9px 18px; border-radius:20px; font-size:.85rem; z-index:2100; font-family:'Segoe UI',Tahoma,sans-serif; }
    `;
    const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);

    const btn = document.createElement('button');
    btn.className = 'pj-btn'; btn.type = 'button';
    btn.title = 'Projecten: wisselen, nieuw, opslaan als bestand';
    btn.innerHTML = '📁 <span>Project</span> <i class="pj-cloud" style="font-style:normal"></i> ▾';
    const header = document.querySelector('header');
    const nav = header && header.querySelector('.nav');
    if (nav) nav.parentNode.insertBefore(btn, nav); else if (header) header.appendChild(btn);

    const modal = document.createElement('div');
    modal.className = 'pj-modal';
    modal.innerHTML = `<div class="pj-box">
        <h2>📁 Projecten</h2>
        <p class="pj-hint">Elk project heeft een eigen tekening, begroting en planning. Alles wordt automatisch bewaard in deze browser, en als je bent ingelogd ook online. Met ⬇️ Exporteren maak je een extra back-up als bestand.</p>
        <div id="pjAccount" class="pj-acct"></div>
        <div class="pj-top">
            <input id="pjNewName" placeholder="Naam nieuw project (bijv. Verbouwing Dorpsstraat 12)">
            <button class="pj-primary" id="pjNew">➕ Nieuw project</button>
            <button id="pjImport">📥 Importeren</button>
            <input type="file" id="pjFile" accept=".json,.bouwproject" style="display:none">
        </div>
        <div class="pj-list" id="pjList"></div>
        <div style="display:flex; justify-content:flex-end; margin-top:12px"><button id="pjClose">Sluiten</button></div>
    </div>`;
    document.body.appendChild(modal);
    const $ = s => modal.querySelector(s);

    function toast(msg) {
        const t = document.createElement('div'); t.className = 'pj-toast'; t.textContent = msg;
        document.body.appendChild(t); setTimeout(() => t.remove(), 2800);
    }
    function download(obj, name) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' }));
        a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    }
    const safeName = s => (String(s || 'project').replace(/[^\w\- ]+/g, '').trim() || 'project');

    async function renderList() {
        const list = (await proj.all()).sort((a, b) => (b.id === activeId()) - (a.id === activeId()) || b.updated - a.updated);
        $('#pjList').innerHTML = list.map(p => `<div class="pj-item ${p.id === activeId() ? 'cur' : ''}" data-id="${p.id}">
            <div class="pj-row"><span class="pj-name">${esc(p.naam)}</span>${p.id === activeId() ? '<span class="pj-tag">open</span>' : ''}</div>
            <div class="pj-meta">${stats(p)}<br>Laatst gewijzigd: ${fmtDate(p.updated)}</div>
            <div class="pj-acts">
                ${p.id === activeId() ? '' : '<button class="pj-primary" data-a="open">📂 Openen</button>'}
                <button data-a="rename">✏️ Hernoemen</button>
                <button data-a="dup">⧉ Dupliceren</button>
                <button data-a="export">⬇️ Exporteren</button>
                <button class="pj-danger" data-a="del">🗑️ Verwijderen</button>
            </div></div>`).join('');
    }
    async function show() {
        await snapshot();
        await renderList();
        renderAccount();
        modal.classList.add('show');
        if (user) sync(true);
    }
    function hide() { modal.classList.remove('show'); }
    async function refreshButton() {
        const rec = await proj.get(activeId());
        if (rec) { btn.querySelector('span').textContent = rec.naam; document.title = document.title.replace(/ – .*$/, '') + ' – ' + rec.naam; }
    }

    btn.addEventListener('click', show);
    $('#pjClose').onclick = hide;
    modal.addEventListener('click', e => { if (e.target === modal) hide(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal.classList.contains('show')) hide(); });
    $('#pjNew').onclick = async () => {
        const naam = $('#pjNewName').value.trim() || prompt('Naam van het nieuwe project:', 'Nieuw project');
        if (!naam) return;
        await snapshot();
        const rec = emptyProject(naam.trim());
        await proj.put(rec);
        await openProject(rec.id, true);
    };
    $('#pjNewName').addEventListener('keydown', e => { if (e.key === 'Enter') $('#pjNew').click(); });
    $('#pjImport').onclick = () => $('#pjFile').click();
    $('#pjFile').onchange = async e => {
        const f = e.target.files[0]; e.target.value = '';
        if (!f) return;
        let o;
        try { o = JSON.parse(await f.text()); } catch (err) { alert('Dit bestand kan niet gelezen worden.'); return; }
        if (o.type !== 'bouwproject') { alert('Dit is geen projectbestand. (Losse tekeningen, begrotingen en planningen open je met 📂 Openen op de pagina zelf.)'); return; }
        const rec = Object.assign(emptyProject(o.naam || 'Geïmporteerd project'), { tekening: o.tekening || null, bg: o.bg || null, budget: o.budget || null, planning: o.planning || null });
        const names = (await proj.all()).map(p => p.naam);
        if (names.includes(rec.naam)) rec.naam += ' (import)';
        await proj.put(rec);
        await renderList();
        sync(true);
        if (confirm(`Project "${rec.naam}" is geïmporteerd. Nu openen?`)) openProject(rec.id);
    };
    $('#pjList').addEventListener('click', async e => {
        const b = e.target.closest('[data-a]'); if (!b) return;
        const id = b.closest('.pj-item').dataset.id, rec = await proj.get(id);
        if (!rec) return;
        switch (b.dataset.a) {
            case 'open': await openProject(id); break;
            case 'rename': {
                const n = prompt('Nieuwe naam:', rec.naam); if (!n || !n.trim()) return;
                rec.naam = n.trim(); rec.updated = Date.now(); await proj.put(rec); await renderList(); refreshButton(); sync(true); break;
            }
            case 'dup': {
                const copy = JSON.parse(JSON.stringify(rec));
                Object.assign(copy, { id: uid(), naam: rec.naam + ' (kopie)', created: Date.now(), updated: Date.now() });
                delete copy.syncedUpdated;
                await proj.put(copy); await renderList(); toast('Kopie gemaakt.'); sync(true); break;
            }
            case 'export': {
                const { tekening, bg, budget, planning } = rec;
                download({ type: 'bouwproject', versie: 1, naam: rec.naam, geexporteerd: new Date().toISOString(), tekening, bg, budget, planning }, safeName(rec.naam) + '.bouwproject.json');
                break;
            }
            case 'del': {
                if (!confirm(`Project "${rec.naam}" definitief verwijderen? Tekening, begroting en planning van dit project zijn dan weg.\n\nTip: exporteer het eerst als back-up.`)) return;
                const others = (await proj.all()).filter(p => p.id !== id);
                await proj.del(id);
                if (rec.syncedUpdated) { setDeleted([...deletedIds(), id]); if (user) await sync(true); }
                if (id === activeId()) {
                    if (others.length) { others.sort((a, b) => b.updated - a.updated); await openProject(others[0].id, true); }
                    else { const fresh = emptyProject('Mijn project'); await proj.put(fresh); await openProject(fresh.id, true); }
                    return;
                }
                await renderList();
            }
        }
    });

    // Bewaar het werk in het project (en online) als je de pagina verlaat of wegklikt
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && !window.bouwProjectSwitching) (user ? sync(true) : snapshot()); });
    // Ander tabblad heeft van project gewisseld: deze pagina opnieuw laden
    window.addEventListener('storage', e => { if (e.key === ACTIVE && e.newValue && e.newValue !== e.oldValue) { window.bouwProjectSwitching = true; location.reload(); } });


    // ---------- Online opslaan (Firebase): zelfde projecten op al je apparaten ----------
    const FB_URL = new URL('firebase.js', SCRIPT_SRC).href;
    const CHUNK = 300000; // tekens per deel (Firestore-document max. 1 MiB)
    const DELETED = 'bouwProjectenVerwijderd';
    let fb = null, user = null, syncing = null, cloudState = 'uit', cloudMsg = '';
    const deletedIds = () => parse(localStorage.getItem(DELETED)) || [];
    const setDeleted = ids => localStorage.setItem(DELETED, JSON.stringify(ids));
    const isEmptyRec = r => {
        const t = typeof r.tekening === 'string' ? parse(r.tekening) : r.tekening;
        return !(t && t.objects && t.objects.length) && !r.bg && !(r.budget && r.budget.posten && r.budget.posten.length) && !(r.planning && r.planning.taken && r.planning.taken.length);
    };
    const projCol = () => fb.collection(fb.db, 'bouwProjecten', user.uid, 'projecten');
    const projDoc = id => fb.doc(fb.db, 'bouwProjecten', user.uid, 'projecten', id);
    const partCol = id => fb.collection(fb.db, 'bouwProjecten', user.uid, 'projecten', id, 'delen');

    function setCloud(state, msg) {
        cloudState = state; cloudMsg = msg || '';
        const icon = { uit: '', bezig: '⏳', ok: '☁️', fout: '⚠️' }[state];
        const el = btn.querySelector('.pj-cloud');
        el.textContent = icon;
        btn.title = state === 'uit' ? 'Projecten (niet ingelogd: alleen op dit apparaat)' : state === 'ok' ? 'Projecten · online opgeslagen' : state === 'bezig' ? 'Projecten · bezig met synchroniseren…' : 'Projecten · ' + (msg || 'synchroniseren mislukt');
        renderAccount();
    }
    async function upload(rec) {
        const payload = JSON.stringify({ tekening: rec.tekening || null, bg: rec.bg || null, budget: rec.budget || null, planning: rec.planning || null });
        const n = Math.max(1, Math.ceil(payload.length / CHUNK));
        const old = await fb.getDocs(partCol(rec.id));
        const batch = fb.writeBatch(fb.db);
        for (let i = 0; i < n; i++) batch.set(fb.doc(partCol(rec.id), String(i)), { d: payload.slice(i * CHUNK, (i + 1) * CHUNK) });
        old.docs.forEach(d => { if (+d.id >= n) batch.delete(d.ref); });
        batch.set(projDoc(rec.id), { naam: rec.naam, created: rec.created || Date.now(), updated: rec.updated, delen: n, grootte: payload.length, versie: 1 });
        await batch.commit();
        rec.syncedUpdated = rec.updated; rec.owner = user.uid;
        await proj.put(rec);
    }
    async function downloadCloud(id, meta) {
        const parts = await fb.getDocs(partCol(id));
        const pieces = parts.docs.map(d => [+d.id, d.data().d]).filter(([i]) => i < meta.delen).sort((a, b) => a[0] - b[0]);
        if (pieces.length !== meta.delen) throw new Error('onvolledig project ' + id);
        const data = JSON.parse(pieces.map(p => p[1]).join(''));
        return Object.assign({ id, naam: meta.naam, created: meta.created, updated: meta.updated, syncedUpdated: meta.updated, owner: user.uid }, data);
    }
    async function removeCloud(id) {
        const parts = await fb.getDocs(partCol(id));
        const batch = fb.writeBatch(fb.db);
        parts.docs.forEach(d => batch.delete(d.ref));
        batch.delete(projDoc(id));
        await batch.commit();
    }
    // Lokaal en online gelijktrekken. Nieuwste wint; bij een conflict blijven beide versies bewaard.
    function sync(quiet) {
        if (!user || !fb) return Promise.resolve();
        if (syncing) return syncing;
        syncing = (async () => {
            if (!quiet) setCloud('bezig');
            let reloadActive = false, switchTo = null;
            try {
                await snapshot();
                // eerst verwijderingen doorgeven
                const del = deletedIds();
                for (const id of del) { try { await removeCloud(id); } catch (e) { throw e; } }
                setDeleted([]);
                const cloud = await fb.getDocs(projCol());
                const metas = {}; cloud.docs.forEach(d => metas[d.id] = d.data());
                const locals = {}; (await proj.all()).forEach(r => locals[r.id] = r);
                const act = activeId();
                for (const [id, meta] of Object.entries(metas)) {
                    const loc = locals[id];
                    if (!loc) { await proj.put(await downloadCloud(id, meta)); continue; }
                    if (loc.owner && loc.owner !== user.uid) continue;
                    const dirty = loc.updated !== loc.syncedUpdated;
                    if (meta.updated > (loc.syncedUpdated || 0)) {
                        const remote = await downloadCloud(id, meta);
                        const same = ['tekening', 'bg', 'budget', 'planning'].every(k => JSON.stringify(remote[k] ?? null) === JSON.stringify(loc[k] ?? null));
                        if (dirty && same) { loc.syncedUpdated = loc.updated = meta.updated; loc.naam = meta.naam; await proj.put(loc); continue; }
                        if (dirty) {
                            // op beide apparaten gewijzigd: online versie als kopie bewaren, deze versie online zetten
                            const copy = Object.assign({}, remote, { id: uid(), naam: remote.naam + ' (versie ander apparaat)', syncedUpdated: undefined, updated: Date.now() });
                            await proj.put(copy); await upload(copy); await upload(loc);
                        } else {
                            await proj.put(remote);
                            if (id === act) reloadActive = true;
                        }
                    } else if (dirty || loc.naam !== meta.naam) {
                        await upload(loc);
                    }
                }
                const cloudHas = Object.keys(metas).length > 0;
                for (const loc of Object.values(locals)) {
                    if (metas[loc.id] || (loc.owner && loc.owner !== user.uid)) continue;
                    if (loc.syncedUpdated && loc.updated === loc.syncedUpdated) {
                        // op een ander apparaat verwijderd
                        await proj.del(loc.id);
                        if (loc.id === act) switchTo = true;
                    } else if (cloudHas && loc.autoStart && isEmptyRec(loc) && !loc.syncedUpdated) {
                        // leeg startproject op een nieuw apparaat: niet uploaden, maar je online projecten tonen
                        await proj.del(loc.id);
                        if (loc.id === act) switchTo = true;
                    } else {
                        await upload(loc);
                    }
                }
                setCloud('ok');
                if (switchTo) {
                    const rest = (await proj.all()).sort((a, b) => b.updated - a.updated);
                    if (rest.length) { sessionStorage.setItem('pjMsg', 'Je online projecten zijn geladen.'); await openProject(rest[0].id, true); return; }
                }
                if (reloadActive) {
                    sessionStorage.setItem('pjMsg', 'Dit project is bijgewerkt vanaf een ander apparaat.');
                    await openProject(act, true); return;
                }
                if (modal.classList.contains('show')) renderList();
                refreshButton();
            } catch (e) {
                console.warn('Synchroniseren mislukt', e);
                const code = (e && e.code) || '';
                setCloud('fout', code.includes('permission') ? 'geen toegang (Firestore-regels nog niet ingesteld?)' : navigator.onLine === false ? 'offline – wordt later bijgewerkt' : 'synchroniseren mislukt');
            } finally { syncing = null; }
        })();
        return syncing;
    }
    async function initCloud() {
        try { fb = await import(FB_URL); }
        catch (e) { console.warn('Firebase niet geladen', e); setCloud('uit'); renderAccount(); return; }
        fb.onAuthStateChanged(fb.auth, u => {
            user = u;
            if (u) sync(); else setCloud('uit');
            renderAccount();
        });
        setInterval(() => { if (user && document.visibilityState === 'visible') sync(true); }, 60000);
        let lastFocus = 0;
        window.addEventListener('focus', () => { if (user && Date.now() - lastFocus > 10000) { lastFocus = Date.now(); sync(true); } });
        window.addEventListener('online', () => user && sync());
    }
    function renderAccount() {
        const box = modal.querySelector('#pjAccount');
        if (!box) return;
        if (!fb) { box.innerHTML = `<span class="pj-hint" style="margin:0">☁️ Online opslaan is niet beschikbaar (geen verbinding met Firebase). Je projecten staan wel veilig in deze browser.</span>`; return; }
        if (!user) {
            box.innerHTML = `<div class="pj-hint" style="margin:0 0 6px"><b>☁️ Inloggen om je projecten op al je apparaten te gebruiken</b></div>
                <form id="pjLogin" class="pj-top" style="margin:0">
                    <input type="email" id="pjEmail" placeholder="E-mailadres" autocomplete="username" required>
                    <input type="password" id="pjPass" placeholder="Wachtwoord" autocomplete="current-password" required>
                    <button class="pj-primary" type="submit">Inloggen</button>
                    <button type="button" id="pjForgot">Wachtwoord vergeten</button>
                </form><div class="pj-hint" id="pjLoginMsg" style="margin:4px 0 0"></div>`;
            box.querySelector('#pjLogin').onsubmit = async e => {
                e.preventDefault();
                const msg = box.querySelector('#pjLoginMsg'); msg.textContent = 'Bezig met inloggen…';
                try { await fb.signInWithEmailAndPassword(fb.auth, box.querySelector('#pjEmail').value.trim(), box.querySelector('#pjPass').value); }
                catch (err) { msg.textContent = /invalid|wrong|not-found|credential/.test(err.code || '') ? 'E-mailadres of wachtwoord klopt niet.' : 'Inloggen mislukt: ' + (err.code || err.message); }
            };
            box.querySelector('#pjForgot').onclick = async () => {
                const email = box.querySelector('#pjEmail').value.trim();
                if (!email) { box.querySelector('#pjLoginMsg').textContent = 'Vul eerst je e-mailadres in.'; return; }
                try { await fb.sendPasswordResetEmail(fb.auth, email); box.querySelector('#pjLoginMsg').textContent = 'Er is een e-mail verstuurd om je wachtwoord opnieuw in te stellen.'; }
                catch (err) { box.querySelector('#pjLoginMsg').textContent = 'Versturen mislukt: ' + (err.code || err.message); }
            };
            return;
        }
        const st = { ok: '☁️ Alles staat online', bezig: '⏳ Bezig met synchroniseren…', fout: '⚠️ ' + cloudMsg, uit: '' }[cloudState];
        box.innerHTML = `<div class="pj-row" style="flex-wrap:wrap"><span class="pj-hint" style="margin:0; flex:1">Ingelogd als <b>${esc(user.email)}</b> · ${esc(st)}</span>
            <button id="pjSyncNow">🔄 Nu synchroniseren</button><button id="pjLogout">Uitloggen</button></div>`;
        box.querySelector('#pjSyncNow').onclick = () => sync();
        box.querySelector('#pjLogout').onclick = async () => {
            await sync();
            if (!confirm('Uitloggen? Je projecten blijven ook op dit apparaat staan. Op een gedeelde computer kun je ze daarna in het overzicht verwijderen (online blijven ze bewaard).')) return;
            await fb.signOut(fb.auth);
        };
    }

    // Nieuw project maken met een tekening en/of achtergrond, en dat meteen openen
    async function createWith(naam, data) {
        await snapshot();
        const rec = emptyProject((naam || 'Nieuw project').trim());
        if (data && data.tekening) rec.tekening = data.tekening;
        if (data && data.bg) rec.bg = data.bg;
        await proj.put(rec);
        await openProject(rec.id, true);
    }
    window.bouwProjects = { show, snapshot, sync, open: openProject, list: () => proj.all(), createWith };
    ensure().then(() => { refreshButton(); initCloud(); }).catch(err => console.warn('Projecten niet beschikbaar', err));
    const pjMsg = sessionStorage.getItem('pjMsg');
    if (pjMsg) { sessionStorage.removeItem('pjMsg'); setTimeout(() => toast(pjMsg), 600); }
})();
