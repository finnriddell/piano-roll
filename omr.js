/* On-device PDF -> MusicXML for digitally engraved piano scores (Sibelius "Opus" fonts).
   Port of the Python method used for Nuvole Bianche. No server. Exposes window.OMR / module.exports. */
(function (root) {
'use strict';
const SP = 5.67;
const LET = 'CDEFGAB';
const FLATS = 'BEADGCF', SHARPS = 'FCGDAEB';
const TY = {1:['16th',0],2:['eighth',0],3:['eighth',1],4:['quarter',0],6:['quarter',1],8:['half',0],12:['half',1],16:['whole',0],24:['whole',1]};
const VALID = [1,2,3,4,6,8,12,16,24];
const lowvalid = d => Math.max(1, ...VALID.filter(v => v <= d + 1e-9).slice(-1));
const isOpus = f => /Opus/i.test(f || '');

/* ---------- 1. read glyphs, lines and fills from a pdf.js page ---------- */
async function readPage(pdfjs, pg) {
  const OPS = pdfjs.OPS;
  const vp = pg.getViewport({ scale: 1 });
  const opl = await pg.getOperatorList();
  const mul = (m, n) => [m[0]*n[0]+m[2]*n[1], m[1]*n[0]+m[3]*n[1], m[0]*n[2]+m[2]*n[3], m[1]*n[2]+m[3]*n[3], m[0]*n[4]+m[2]*n[5]+m[4], m[1]*n[4]+m[3]*n[5]+m[5]];
  const ap = (m, x, y) => [m[0]*x+m[2]*y+m[4], m[1]*x+m[3]*y+m[5]];
  let ctm = [1,0,0,1,0,0], stack = [], lw = 1, path = [], cur = null, images = 0;
  const lines = [], curves = [], arcs = [];
  for (let i = 0; i < opl.fnArray.length; i++) {
    const f = opl.fnArray[i], a = opl.argsArray[i];
    if (f === OPS.save) stack.push(ctm.slice());
    else if (f === OPS.restore) ctm = stack.pop() || ctm;
    else if (f === OPS.transform) ctm = mul(ctm, a);
    else if (f === OPS.setLineWidth) lw = a[0];
    else if (f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject || f === OPS.paintImageMaskXObject) images++;
    else if (f === OPS.constructPath) {
      const ops = a[0], c = a[1]; let ci = 0;
      for (const o of ops) {
        if (o === OPS.moveTo) { cur = [[c[ci++], c[ci++]]]; path.push(cur); }
        else if (o === OPS.lineTo) { if (!cur) { cur = []; path.push(cur); } cur.push([c[ci++], c[ci++]]); }
        else if (o === OPS.rectangle) { const x=c[ci++],y=c[ci++],w=c[ci++],h=c[ci++]; cur = [[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]; path.push(cur); }
        else if (o === OPS.closePath) {}
        else { const k = o === OPS.curveTo ? 6 : 4; ci += k; if (!cur) { cur = []; path.push(cur); } cur.push(null); cur.end = [c[ci - 2], c[ci - 1]]; }
      }
    }
    else if (f === OPS.stroke || f === OPS.closeStroke) {
      for (const sp of path) {
        const p = sp.map(q => q && ap(ctm, q[0], q[1]));
        // a lone level arc is a tie (slurs join different heights)
        if (sp.length === 2 && p[0] && !p[1] && sp.end) { const e = ap(ctm, sp.end[0], sp.end[1]); if (Math.abs(e[1] - p[0][1]) < 1.6) arcs.push({ x0: p[0][0], x1: e[0], y: p[0][1] }); }
        for (let k = 0; k + 1 < p.length; k++) {
          if (!p[k] || !p[k+1]) continue;
          lines.push({ x0: Math.min(p[k][0], p[k+1][0]), x1: Math.max(p[k][0], p[k+1][0]), y0: Math.min(p[k][1], p[k+1][1]), y1: Math.max(p[k][1], p[k+1][1]) });
        }
      }
      path = []; cur = null;
    }
    else if (f === OPS.fill || f === OPS.eoFill || f === OPS.fillStroke || f === OPS.eoFillStroke || f === OPS.closeFillStroke) {
      for (const sp of path) {
        if (sp.some(q => q === null)) continue;
        const p = sp.map(q => ap(ctm, q[0], q[1]));
        const xs = p.map(q => q[0]);
        curves.push({ pts: p, n: p.length, x0: Math.min(...xs), x1: Math.max(...xs) });
      }
      path = []; cur = null;
    }
    else if (f === OPS.endPath) { path = []; cur = null; }
  }
  const tc = await pg.getTextContent({ disableCombineTextItems: true });
  const fonts = {};
  const chars = [], texts = [];
  for (const it of tc.items) {
    if (!(it.fontName in fonts)) { try { fonts[it.fontName] = pg.commonObjs.get(it.fontName).name || '?'; } catch (e) { fonts[it.fontName] = '?'; } }
    const fn = fonts[it.fontName], size = Math.hypot(it.transform[0], it.transform[1]);
    const x = it.transform[4], y = it.transform[5];
    if (isOpus(fn)) {
      // bbox bottom = origin - descent*size (Opus 0.373, OpusSpecial 0.328), same as the pdfminer numbers the method was tuned on
      for (const ch of it.str) chars.push({ g: ch, font: fn, special: /Special/i.test(fn), x0: x, x1: x + (it.width || 0), y0: y - (/Special/i.test(fn) ? 0.328 : 0.373) * size, oy: y, size });
    } else if (it.str.trim()) texts.push({ s: it.str, x, y, size, font: fn });
  }
  return { w: vp.width, h: vp.height, chars, lines, curves, arcs, texts, images };
}

/* ---------- 2. rhythm search for messy bars (voices that must tile the bar) ---------- */
function search(entries, L) {
  const ents = entries.slice().sort((a, b) => a.x - b.x);
  const cols = [];
  for (const e of ents) { const c = cols[cols.length-1]; if (c && Math.abs(e.x - c[0].x) < 4) c.push(e); else cols.push([e]); }
  const RD = [1,2,3,4,6,8,12];
  const opts = e => {
    if (e.dur == null) { const r = []; for (const v of [0,1]) for (const d of RD) r.push([v, d]); return r; }
    if (e.g === 'œ') { const ds = [...new Set([e.dur,1,2,3,4,6])].sort((a,b)=>a-b); const r = []; for (const v of [0,1]) for (const d of ds) r.push([v, d]); return r; }
    return [[0, e.dur], [1, e.dur]];
  };
  const memo = new Map(); let calls = 0, aborted = false;
  function product(lists) { let r = [[]]; for (const l of lists) { const n = []; for (const p of r) for (const x of l) n.push(p.concat([x])); r = n; } return r; }
  function rec(ci, tA, tB, last) {
    const key = ci + ',' + tA + ',' + tB + ',' + last;
    if (memo.has(key)) return memo.get(key);
    if (++calls > 300000) { aborted = true; return null; }
    if (ci === cols.length) {
      const r = (tA === L || tB === L) ? [(tA + tB) + (tA === L ? 100 : 0), 0, [], 0] : null;
      memo.set(key, r); return r;
    }
    const col = cols[ci]; let best = null;
    const combos = col.length > 5 ? [] : product(col.map(opts));
    for (const combo of combos) {
      const dv = [0,0], has = [false,false]; let pref = 0, devc = 0;
      col.forEach((e, k) => {
        const [v, d] = combo[k]; has[v] = true; dv[v] = Math.max(dv[v], d);
        if (e.dur != null && d !== e.dur) { pref -= 3; devc++; }
        if (e.dur != null) { if ((e.dir === 'up' && v === 0) || (e.dir === 'down' && v === 1)) pref += 1; }
      });
      let on = (has[0] && has[1]) ? Math.max(tA, tB) : (has[0] ? tA : tB);
      if (on <= last) on = last + 1;
      const nA = has[0] ? on + dv[0] : tA, nB = has[1] ? on + dv[1] : tB;
      if (nA > L || nB > L) continue;
      const gap = (has[0] ? (on - tA) * (tA > 0 ? 3 : .1) : 0) + (has[1] ? (on - tB) * (tB > 0 ? 3 : .1) : 0);
      let viol = 0;
      if (ci > 0 && last >= 0 && on > last) { const r = (col[0].x - cols[ci-1][0].x) / (on - last); if (r < 4.5 || r > 12.5) viol = 6; }
      const sub = rec(ci + 1, nA, nB, on);
      if (sub === null) continue;
      const pen = sub[3] + devc + (viol ? 1 : 0) + (((has[0] && tA > 0 && on > tA) || (has[1] && tB > 0 && on > tB)) ? 1 : 0);
      const cand = [sub[0] - gap - viol, sub[1] + pref, [[combo, on]].concat(sub[2]), pen];
      // fewest corrections first: a solution that needed none is the only kind solve() accepts
      if (best === null || cand[3] < best[3] || (cand[3] === best[3] && (cand[0] > best[0] || (cand[0] === best[0] && cand[1] > best[1])))) best = cand;
    }
    memo.set(key, best); return best;
  }
  const r = rec(0, 0, 0, -1);
  if (r === null || aborted) return null;
  const voices = { 0: [], 1: [], pen: r[3] };
  cols.forEach((col, ci) => { const [combo, on] = r[2][ci]; col.forEach((e, k) => { const [v, d] = combo[k]; voices[v].push(Object.assign({}, e, { dur: e.dur == null ? d : e.dur, on })); }); });
  return voices;
}

/* ---------- 3. decode all pages into measures ---------- */
function decode(pages, opts) {
  opts = opts || {};
  const measures = [], diag = [];
  let mnum = 0, prevL = opts.L0 || 16;
  const Lcands = opts.Lcands || [24, 16, 12, 8];
  let sysCount = 0, carry = [];   // carry: heights of notes tied over the line break
  pages.forEach((P, pi) => {
    const chars = P.chars.filter(c => !c.special), spc = P.chars.filter(c => c.special);
    const lines = P.lines;
    const ys = [...new Set(lines.filter(l => l.y1 - l.y0 < 0.01 && l.x1 - l.x0 > P.w * 0.6).map(l => Math.round(l.y0 * 10) / 10))].sort((a, b) => b - a);
    const staves = []; for (let i = 0; i + 4 < ys.length; i += 5) staves.push(ys.slice(i, i + 5));
    if (ys.length % 5 || staves.length % 2) { if (staves.length) throw unsupported('layout', 'Page ' + (pi + 1) + ' is not a piano grand staff (two staves per system).'); }
    const stems = lines.filter(l => l.x1 - l.x0 < 0.01 && l.y1 - l.y0 > 6 && l.y1 - l.y0 < 40);
    const barl = lines.filter(l => l.x1 - l.x0 < 0.01 && l.y1 - l.y0 >= 40);
    const beams = P.curves.filter(c => (c.n === 4 || c.n === 5) && (c.x1 - c.x0) > 3);
    const beamY = (b, x) => {
      const pts = b.pts, xa = Math.min(...pts.map(p => p[0])), xb = Math.max(...pts.map(p => p[0]));
      const A = pts.filter(p => p[0] === xa), B = pts.filter(p => p[0] === xb);
      const ya = A.reduce((s, p) => s + p[1], 0) / A.length, yb = B.reduce((s, p) => s + p[1], 0) / B.length;
      return xb === xa ? ya : ya + (yb - ya) * (x - xa) / (xb - xa);
    };
    const stemOf = (h, mate) => {
      const cy = h.y0 + 8.5; let stem = null, bestd = 1.3;
      for (const l of stems) for (const [dir, sx] of [['up', h.x1 - 1.9], ['down', h.x0 + 0.4]]) {
        const dd = Math.abs(l.x0 - sx);
        if (dd < bestd && Math.abs((dir === 'up' ? l.y0 : l.y1) - cy) < 2.5) { stem = [dir, l.x0, dir === 'up' ? l.y1 : l.y0]; bestd = dd; }
      }
      // inside a chord only the end head touches the stem, the others have it running past them
      if (!stem && !mate) for (const l of stems) if (l.y0 < cy && cy < l.y1) {
        if (Math.abs(l.x0 - h.x1 + 1.9) < 1.3) return ['up', l.x0, l.y1];
        if (Math.abs(l.x0 - h.x0 - 0.4) < 1.3) return ['down', l.x0, l.y0];
      }
      return stem;
    };
    for (let si = 0; si < staves.length; si += 2) {
      const T = staves[si], B = staves[si + 1], top = T[0], bot = B[4];
      const bl = [...new Set(barl.filter(l => Math.abs(l.y0 - bot) < 1.5 && Math.abs(l.y1 - top) < 1.5).map(l => Math.round(l.x0 * 10) / 10))].sort((a, b) => a - b);
      const xs = []; for (const x of bl) { if (xs.length && x - xs[xs.length-1] < 6) xs[xs.length-1] = x; else xs.push(x); }
      const heads = chars.filter(h => 'œ˙w'.includes(h.g) && bot - 22 <= h.y0 + 8.5 && h.y0 + 8.5 <= top + 22);
      const accs = chars.filter(h => (h.g === 'b' || h.g === '#' || h.g === 'n') && bot - 30 <= h.y0 && h.y0 <= top + 30);
      const rests = chars.filter(h => '‰U'.includes(h.g) && bot - 8 <= h.y0 && h.y0 <= top + 30);
      sysCount++;
      const sysFirst = Math.min(...heads.map(h => h.x0), 9999), sysTime = readTime(chars, T, B, sysFirst);
      const lineX = xs[xs.length - 1];
      const height = h => { const cy = h.y0 + 8.5, up = Math.abs(cy - (T[0] + T[4]) / 2) < Math.abs(cy - (B[0] + B[4]) / 2); return cy - (up ? T[4] : B[4]) + (up ? 1000 : 0); };
      const out = [];
      for (const a of P.arcs || []) {
        const near = (h, x, lo, hi) => Math.abs(a.y - h.y0 - 8.5) < 7 && x >= h.x0 + lo && x <= h.x1 + hi;
        const from = heads.filter(h => near(h, a.x0, 0, 14) && !heads.some(k => k.x0 > h.x1 && k.x0 < a.x0 && Math.abs(k.y0 - h.y0) < 30)), to = heads.filter(h => near(h, a.x1, -9, 0) && h.x0 > a.x0 - 1);
        const by = (h, k) => Math.abs(a.y - h.y0 - 8.5) - Math.abs(a.y - k.y0 - 8.5);
        let A = null, B = null;
        for (const h of from) for (const k of to) if (Math.abs(h.y0 - k.y0) < 0.6 && (!A || by(h, A) < 0)) { A = h; B = k; }
        if (A) { A.tieOut = B.tieIn = true; continue; }
        from.sort(by);
        if (from[0] && a.x1 > lineX - 3) { from[0].tieOut = true; out.push(height(from[0])); }
        else if (a.x0 < sysFirst && !from.length) {
          const k = heads.find(h => !h.tieIn && Math.abs(a.y - h.y0 - 8.5) < 14 && a.x1 >= h.x0 - 14 && a.x1 <= h.x1 && carry.some(c => Math.abs(c - height(h)) < 0.6));
          if (k) k.tieIn = true;
        }
      }
      carry = out;
      for (let mi = 0; mi + 1 < xs.length; mi++) {
        const xa = xs[mi], xb = xs[mi + 1];
        mnum++;
        const ev = {};   // 'staff,dir' -> events
        const push = (k, e) => (ev[k] = ev[k] || []).push(e);
        for (const h of heads) {
          if (!(xa < h.x0 && h.x0 < xb)) continue;
          const cy = h.y0 + 8.5;
          const staff = Math.abs(cy - (T[0] + T[4]) / 2) < Math.abs(cy - (B[0] + B[4]) / 2) ? 0 : 1;
          const st = staff === 0 ? T : B;
          const d = (staff === 0 ? 30 : 18) + Math.round((cy - st[4]) / (SP / 2));
          // a head pushed sideways because it is a step away from its neighbour: same column, and the neighbour's stem if it has none
          const mate = heads.find(k => k !== h && Math.abs(k.x0 - h.x0) > 5 && Math.abs(k.x0 - h.x0) < 9.5 && Math.abs(Math.abs(k.y0 - h.y0) - SP / 2) < 0.6);
          const own = stemOf(h, mate), stem = own || (mate && mate.g === h.g ? stemOf(mate, h) : null);
          const x = mate ? (own && !stemOf(mate, h) ? h.x0 : !own && stem ? mate.x0 : Math.min(h.x0, mate.x0)) : h.x0;
          // dots line up to the right of the widest head in the column
          const xr = Math.max(...heads.filter(k => Math.abs(k.x0 - h.x0) < 9.5 && Math.abs(k.y0 - h.y0) < 45).map(k => k.x1));
          const g = h.g; let base, dr;
          if (g === 'w') { base = 16; dr = 'none'; }
          else {
            dr = stem ? stem[0] : 'none';
            if (g === '˙') base = 8;
            else {
              let nb = 0;
              if (stem) {
                const sx = stem[1], end = stem[2], ysb = new Set();
                for (const b of beams) if (b.x0 - 1 <= sx && sx <= b.x1 + 1) { const by = beamY(b, sx); if (Math.abs(by - end) <= 9) ysb.add(Math.round(by / 1.2)); }
                nb = ysb.size;
                if (nb === 0) for (const f of chars) if ('jJ'.includes(f.g) && Math.abs(f.x0 - sx) < 3 && Math.abs(f.y0 - end) < 22) { nb = 1; break; }
              }
              base = g === 'œ' ? ({0:4,1:2,2:1,3:1})[Math.min(nb,3)] : 4;
            }
          }
          const dots = spc.filter(s => s.g === '™' && [h.x1, xr].some(x1 => s.x0 - x1 >= 1 && s.x0 - x1 <= 4) && (Math.abs(s.y0 - h.y0 - 1.0) < 0.7 || Math.abs(s.y0 - h.y0 - 3.8) < 0.7 || Math.abs(s.y0 - h.y0 + 1.8) < 0.7)).length;
          const dur = base * (dots ? 1.5 : 1);
          let alter = null;
          for (const f of accs) if (h.x0 - f.x1 >= -1 && h.x0 - f.x1 <= 4 && Math.abs(f.y0 - cy) <= 2.2) alter = f.g === 'b' ? -1 : f.g === '#' ? 1 : 0;
          push(staff + ',' + dr, { x, dur, d, alter, g, dir: dr, tieIn: h.tieIn, tieOut: h.tieOut });
        }
        for (const r of rests) {
          if (!(xa < r.x0 && r.x0 < xb)) continue;
          const staff = Math.abs(r.y0 - (T[0] + T[4]) / 2) < Math.abs(r.y0 - (B[0] + B[4]) / 2) + 10 ? 0 : 1;
          push(staff + ',rest', { x: r.x0, dur: null, d: null, alter: null, g: r.g, ry: r.y0 });
        }
        const solve = L => {
          const bad = [], final = {};
          const seqs = groups => {
            const res = {}; let ok = true;
            for (const k in groups) {
              const lst = groups[k].slice().sort((a, b) => a.x - b.x), cols = [];
              for (const e of lst) { const c = cols[cols.length-1]; if (c && Math.abs(e.x - c[0].x) < 4 && e.d != null && c[0].d != null) c.push(e); else cols.push([e]); }
              const known = cols.filter(c => c[0].dur != null).reduce((s, c) => s + Math.max(...c.map(e => e.dur)), 0);
              const nr = cols.filter(c => c[0].dur == null).length;
              let rd = 0;
              if (nr) { const each = (L - known) / nr; if (each <= 0 || ![1,2,3,4,6,8,12,16,24].includes(each)) ok = false; rd = each; }
              const seq = []; let t = 0;
              for (const c of cols) { const dur = c[0].dur != null ? Math.max(...c.map(e => e.dur)) : rd; seq.push([t, dur, c]); t += dur; }
              if (Math.abs(t - L) > 0.01) { if (t < L - 0.01 && !nr) seq.short = true; else ok = false; }
              res[k] = seq;
            }
            // a voice that enters late (no rest drawn): place it by the x of a column in a full voice
            for (const k in res) {
              const sq = res[k]; if (!sq.short) continue;
              const last = sq[sq.length-1], tot = last[0] + last[1], gap = L - tot;
              const x0 = sq[0][2][0].x; let st = null;
              for (const k2 in res) { if (k2 === k || res[k2].short) continue; for (const c of res[k2]) if (Math.abs(c[2][0].x - x0) < 4 && Math.abs(c[0] - gap) < 0.01) st = c[0]; }
              if (st == null) { ok = false; continue; }
              for (const e of sq) e[0] += st; sq.short = false;
            }
            return [res, ok];
          };
          for (const staff of [0, 1]) {
            const notes_ = [], rs = ev[staff + ',rest'] || [];
            const grp = {};
            for (const k in ev) { const [s, dr] = k.split(','); if (+s === staff && dr !== 'rest') { grp[k] = (grp[k] || []).concat(ev[k]); notes_.push(...ev[k]); } }
            if (!notes_.length && !rs.length) continue;
            const dirs = Object.keys(grp);
            for (const r of rs) {
              if (!dirs.length) { (grp[staff + ',rest-only'] = grp[staff + ',rest-only'] || []).push(r); continue; }
              const ups = dirs.filter(k => k.split(',')[1] === 'up'), dns = dirs.filter(k => k.split(',')[1] === 'down');
              let tgt = (ups[0] || dns[0] || dirs[0]);
              if (ups.length && dns.length) { const st = staff === 0 ? T : B, mid = (st[0] + st[4]) / 2; tgt = r.ry > mid - 8 ? ups[0] : dns[0]; }
              grp[tgt].push(r);
            }
            let [sp_, ok1] = seqs(grp);
            if (ok1) { Object.assign(final, mapKeys(sp_)); continue; }
            const merged = {}; merged[staff + ',all'] = notes_.concat(rs);
            const [mg, ok2] = seqs(merged);
            if (ok2) { Object.assign(final, mapKeys(mg)); continue; }
            const sol = search(notes_.concat(rs), L);
            if (sol && sol.pen === 0) {
              for (const v of [0, 1]) {
                const l = sol[v]; if (!l.length) continue;
                const byon = new Map();
                for (const e of l) { if (!byon.has(e.on)) byon.set(e.on, []); byon.get(e.on).push(e); }
                final[staff + '|v' + v] = [...byon].map(([on, c]) => [on, Math.max(...c.map(e => e.dur)), c]);
              }
              continue;
            }
            final[staff + '|repair'] = notes_.concat(rs).sort((a, b) => a.x - b.x).map(e => [0, e.dur || 0, [e]]);
            bad.push([pi + 1, mnum, staff + '|repair', 0, L]);
          }
          return [final, bad];
        };
        const mapKeys = o => { const r = {}; for (const k in o) r[k.replace(',', '|')] = o[k]; return r; };
        let best = null;
        const order = [prevL].concat(Lcands.filter(x => x !== prevL));
        for (const LL of order) {
          const [fin, bad] = solve(LL);
          if (!best || bad.length < best[1].length) best = [fin, bad, LL];
          if (!bad.length) break;
        }
        const [voices, bad, L] = best; prevL = L; diag.push(...bad);
        measures.push({ L, voices, time: mi === 0 ? sysTime : null, page: pi + 1, num: mnum, sys: sysCount, top, bot, xa, xb, repaired: bad.length > 0 });
      }
    }
  });
  return { measures, diag };
}

function readTime(chars, T, B, firstHead) {
  const dig = chars.filter(c => /[0-9]/.test(c.g) && c.y0 >= B[4] - 40 && c.y0 <= T[0] + 10 && c.x0 < firstHead - 1 && c.size > 20);
  if (!dig.length) return null;
  const mid = (T[0] + T[4]) / 2, up = dig.filter(c => c.y0 + 8.5 > mid).sort((a, b) => a.x0 - b.x0), dn = dig.filter(c => c.y0 + 8.5 <= mid && c.y0 + 8.5 >= T[4] - 2).sort((a, b) => a.x0 - b.x0);
  const n = +up.map(c => c.g).join(''), d = +dn.map(c => c.g).join('');
  return n > 0 && [1,2,4,8,16].includes(d) ? [n, d] : null;
}
function unsupported(code, msg) { const e = new Error(msg); e.code = code; e.unsupported = true; return e; }

/* ---------- 4. key, time, tempo, title from the page ---------- */
function readHeader(pages) {
  const P = pages[0];
  const chars = P.chars.filter(c => !c.special);
  const ys = [...new Set(P.lines.filter(l => l.y1 - l.y0 < 0.01 && l.x1 - l.x0 > P.w * 0.6).map(l => Math.round(l.y0 * 10) / 10))].sort((a, b) => b - a);
  const T = ys.slice(0, 5), B = ys.slice(5, 10);
  const firstHead = Math.min(...chars.filter(c => 'œ˙w'.includes(c.g) && c.y0 + 8.5 >= B[4] - 22 && c.y0 + 8.5 <= T[0] + 22).map(c => c.x0), 9999);
  // key signature: accidentals on the top staff before the first note
  const inT = chars.filter(c => c.y0 >= T[4] - 20 && c.y0 <= T[0] + 10 && c.x0 < firstHead - 1);
  const fl = inT.filter(c => c.g === 'b').length, sh = inT.filter(c => c.g === '#').length;
  const fifths = fl >= sh ? -Math.min(fl, 7) : Math.min(sh, 7);
  // time signature: digits between clef/key and the first note
  const time = readTime(chars, T, B, firstHead);
  // title and composer: biggest text above the first system
  const tx = P.texts.filter(t => t.y > T[0] + 8 && t.s.trim().length > 1 && /[A-Za-z]/.test(t.s));
  const rows = [];
  for (const t of tx) { const r = rows.find(r => Math.abs(r.y - t.y) < 2); if (r) r.items.push(t); else rows.push({ y: t.y, items: [t] }); }
  rows.forEach(r => { r.items.sort((a, b) => a.x - b.x); r.s = r.items.map(i => i.s).join('').replace(/\s+/g, ' ').trim(); r.size = Math.max(...r.items.map(i => i.size)); });
  rows.sort((a, b) => b.size - a.size || b.y - a.y);
  const title = rows[0] ? rows[0].s : '';
  const comp = rows.slice(1).find(r => r.s.length < 40 && /^[A-Z][^=0-9]*\s[A-Za-z'.-]+$/.test(r.s) && !/rit|cresc|dim|poco|molto|tempo|allegro|andante|adagio|moderato|http|©|arrang|transcrib|www/i.test(r.s));
  return { fifths, time, title, composer: comp ? comp.s : '', firstHead };
}

function readTempos(pages, measures) {
  const out = [];
  pages.forEach((P, pi) => {
    const rows = [];
    for (const t of P.texts) { const r = rows.find(r => Math.abs(r.y - t.y) < 2); if (r) r.items.push(t); else rows.push({ y: t.y, items: [t] }); }
    // quarter-note glyph before '=' is in an Opus text font, so only the number is matched
    const all = P.texts;
    for (const t of all) {
      const m = /=\s*(\d{2,3})\b/.exec(t.s) || (/^=?\s*$/.test(t.s) ? null : null);
      let bpm = null, x = t.x, y = t.y;
      if (m) bpm = +m[1];
      else if (/^\d{2,3}$/.test(t.s.trim())) {
        const eq = all.find(u => u !== t && Math.abs(u.y - t.y) < 2 && u.x < t.x && t.x - u.x < 25 && /=/.test(u.s));
        if (eq) bpm = +t.s.trim();
      }
      if (!bpm || bpm < 20 || bpm > 300) continue;
      // find the measure under it: the system just below the text, x inside the bar
      const cand = measures.filter(m => m.page === pi + 1 && m.top <= y + 30 && m.top > y - 60 && m.xa - 6 <= x && x < m.xb);
      cand.sort((a, b) => Math.abs(a.top - y) - Math.abs(b.top - y));
      if (cand[0]) out.push({ bar: cand[0].num, bpm });
    }
  });
  const seen = new Set();
  let lastBpm = null;
  return out.sort((a, b) => a.bar - b.bar).filter(t => !seen.has(t.bar) && seen.add(t.bar)).filter(t => { const keep = t.bpm !== lastBpm; lastBpm = t.bpm; return keep; });
}

/* ---------- 5. write MusicXML ---------- */
function timeFor(L, L0, time, mt, known) {
  if (known && known[L]) return known[L];
  if (mt && mt[0] * 16 / mt[1] === L) return mt;
  if (time && L === L0) return time;
  return ({ 4: [1,4], 8: [2,4], 12: [3,4], 16: [4,4], 20: [5,4], 24: [6,4], 32: [8,4] })[L] || [L, 16];
}
function writeXml(measures, hdr, tempos) {
  const L0 = hdr.time ? hdr.time[0] * 16 / hdr.time[1] : measures[0].L;
  const keyAlt = {}; if (hdr.fifths < 0) FLATS.slice(0, -hdr.fifths).split('').forEach(l => keyAlt[l] = -1); else if (hdr.fifths > 0) SHARPS.slice(0, hdr.fifths).split('').forEach(l => keyAlt[l] = 1);
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const out = ['<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><work><work-title>' + esc(hdr.title || 'Converted score') + '</work-title></work><identification>' + (hdr.composer ? '<creator type="composer">' + esc(hdr.composer) + '</creator>' : '') + '</identification><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">'];
  const uncertain = [];
  const tmap = new Map(tempos.map(t => [t.bar, t.bpm]));
  // ties whose two notes were written in different voices: MusicXML readers miss those, so the app joins them from this list
  const held = [], open = {}, SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let prevL = null; const knownT = {};
  if (hdr.time) knownT[hdr.time[0] * 16 / hdr.time[1]] = hdr.time;
  const interp = (anchors, x, L) => {
    if (!anchors.length) return 0;
    if (x <= anchors[0][0]) return anchors[0][1];
    for (let i = 0; i + 1 < anchors.length; i++) { const [x0, t0] = anchors[i], [x1, t1] = anchors[i+1]; if (x0 <= x && x <= x1) return x1 > x0 ? t0 + (t1 - t0) * (x - x0) / (x1 - x0) : t0; }
    let sl = []; for (let i = 0; i + 1 < anchors.length; i++) { const dt = anchors[i+1][1] - anchors[i][1]; if (dt > 0 && dt <= 4) sl.push((anchors[i+1][0] - anchors[i][0]) / dt); }
    sl.sort((a, b) => a - b); const s = sl.length ? sl[Math.floor(sl.length / 2)] : 8.5;
    const la = anchors[anchors.length - 1]; return Math.min(L, la[1] + (x - la[0]) / s);
  };
  const dedupe = a => { const r = []; for (const [x, t] of a) { if (r.length && Math.abs(x - r[r.length-1][0]) < 1) continue; r.push([x, t]); } return r; };
  for (const m of measures) {
    const L = m.L, n = m.num, V = {};   // key 'staff|name' -> [[onset,dur,[events]]]
    const keys = Object.keys(m.voices);
    const good = [];
    for (const k of keys) { if (k.endsWith('|repair')) continue; const seq = m.voices[k]; if ((seq.length && Math.abs(seq[seq.length - 1][0] + seq[seq.length - 1][1] - L) < 0.01) || /\|v[01]$/.test(k)) good.push(k); }
    const gAnch = dedupe([...new Map(good.flatMap(k => m.voices[k].map(([t, d, c]) => [Math.round(c[0].x * 10) / 10, t])).map(p => [p.join(), p])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]));
    let touched = false;
    for (const k of keys) {
      if (!k.endsWith('|repair')) continue;
      touched = true; const staff = +k[0], seq = m.voices[k];
      const anc = dedupe([...new Map(good.filter(kk => +kk[0] !== staff).flatMap(kk => m.voices[kk].map(([t, d, c]) => [Math.round(c[0].x * 10) / 10, t])).map(p => [p.join(), p])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]));
      const items = seq.map(q => q[2][0]).filter(e => e.d != null).sort((a, b) => a.x - b.x);
      const cols = []; for (const e of items) { const c = cols[cols.length-1]; if (c && Math.abs(e.x - c[0].x) < 4) c.push(e); else cols.push([e]); }
      const ons = cols.map(c => Math.round(interp(anc, c[0].x, L)));
      const flow = [], held = [];
      cols.forEach((c, i) => {
        const nxt = i + 1 < cols.length ? ons[i+1] : L, gap = Math.max(1, nxt - ons[i]);
        for (const e of c) {
          const g = e.dur; let d;
          if ('˙w'.includes(e.g) || Math.abs(g - Math.round(g)) > 0.01 || [3,6,12].includes(g)) d = Math.min(g, L - ons[i]); else d = Math.min(g, gap);
          (d <= gap ? flow : held).push([ons[i], d, [e]]);
        }
      });
      [['r0', flow], ['r1', held]].forEach(([name, lst]) => {
        if (!lst.length) return;
        const byon = new Map();
        for (const [on, d, c] of lst) { if (!byon.has(on)) byon.set(on, [0, []]); const o = byon.get(on); o[0] = Math.max(o[0], d); o[1].push(...c); }
        V[staff + '|' + name] = [...byon].map(([on, [dd, cc]]) => [on, dd, cc]);
      });
    }
    for (const k of keys) {
      if (k.endsWith('|repair')) continue;
      if (good.includes(k)) V[k] = m.voices[k].map(q => q.slice());
      else {
        touched = true;
        const evs = [];
        for (const [t, d, col] of m.voices[k]) { if (col[0].d == null) continue; evs.push([Math.round(interp(gAnch, col[0].x, L)), d, col]); }
        evs.sort((a, b) => a[0] - b[0]);
        evs.forEach((e, i) => { const nxt = i + 1 < evs.length ? evs[i+1][0] : L; e[1] = nxt > e[0] ? Math.min(e[1], nxt - e[0]) : Math.min(e[1], 1); e[1] = Math.min(e[1], L - e[0]); });
        V[k] = evs.filter(e => e[1] > 0);
      }
    }
    if (touched) uncertain.push(n);
    // pitches (accidentals persist to the barline, per staff and line/space)
    const st = {}, all = [];
    for (const k in V) for (const [t, d, col] of V[k]) all.push([t, k, col]);
    all.sort((a, b) => a[0] - b[0]);
    for (const [t, k, col] of all) for (const e of col) {
      if (e.d == null) continue;
      const letter = LET[e.d % 7], key = k[0] + ':' + e.d;
      if (e.alter != null) st[key] = e.alter;
      e.pitch = [letter, Math.floor(e.d / 7), key in st ? st[key] : (keyAlt[letter] || 0), e];
    }
    out.push('<measure number="' + n + '">');
    if (prevL !== L) {
      if (m.time) knownT[m.time[0] * 16 / m.time[1]] = m.time;
      const tm = timeFor(L, L0, hdr.time, m.time, knownT);
      let a = '<attributes><divisions>4</divisions>';
      if (prevL == null) a += '<key><fifths>' + hdr.fifths + '</fifths></key>';
      a += '<time><beats>' + tm[0] + '</beats><beat-type>' + tm[1] + '</beat-type></time>';
      if (prevL == null) a += '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>';
      out.push(a + '</attributes>');
    }
    if (tmap.has(n) || (prevL == null)) { const bpm = tmap.get(n) || 90; out.push('<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>' + bpm + '</per-minute></metronome></direction-type><sound tempo="' + bpm + '"/></direction>'); }
    prevL = L;
    const vnum = {}, cnt = [1, 5];
    const rank = { up: 0, all: 0, none: 1, down: 2 };
    Object.keys(V).sort((a, b) => (+a[0]) - (+b[0]) || (rank[a.slice(2)] ?? 3) - (rank[b.slice(2)] ?? 3)).forEach(k => { vnum[k] = cnt[+k[0]]++; });
    for (const [t, k, col] of all) for (const e of col) {
      if (e.d == null) continue;
      const key = k[0] + e.pitch.slice(0, 3).join(), v = vnum[k];
      if (e.tieIn && open[key] && open[key] !== v) held.push([n - 1, Math.round(t), 12 * (e.pitch[1] + 1) + SEMI[e.pitch[0]] + e.pitch[2]]);
      delete open[key]; if (e.tieOut) open[key] = v;
    }
    let first = true;
    for (const k of Object.keys(V).sort((a, b) => vnum[a] - vnum[b])) {
      if (!first) out.push('<backup><duration>' + L + '</duration></backup>');
      first = false;
      let pos = 0; const sg = +k[0] + 1, vn = vnum[k];
      const rest = g => { while (g > 0) { const r = lowvalid(g), [ty, dt] = TY[r]; out.push('<note><rest/><duration>' + r + '</duration><voice>' + vn + '</voice><type>' + ty + '</type>' + (dt ? '<dot/>' : '') + '<staff>' + sg + '</staff></note>'); g -= r; } };
      for (const [t0, d, col] of V[k].slice().sort((a, b) => a[0] - b[0])) {
        const t = Math.round(t0);
        if (t > pos) { rest(t - pos); pos = t; }
        if (t < pos) continue;
        const dd = lowvalid(Math.min(d, L - t)), [ty, dt] = TY[dd];
        const ps = col.filter(e => e.d != null).map(e => e.pitch);
        const uniq = [...new Map(ps.map(p => [p.slice(0, 3).join(), p])).values()].sort((a, b) => (a[1] * 7 + LET.indexOf(a[0])) - (b[1] * 7 + LET.indexOf(b[0])));
        if (!uniq.length) { rest(dd); pos = t + dd; continue; }
        uniq.forEach(([l, o, a, e], i) => out.push('<note>' + (i ? '<chord/>' : '') + '<pitch><step>' + l + '</step>' + (a ? '<alter>' + a + '</alter>' : '') + '<octave>' + o + '</octave></pitch><duration>' + dd + '</duration>' + (e.tieIn ? '<tie type="stop"/>' : '') + (e.tieOut ? '<tie type="start"/>' : '') + '<voice>' + vn + '</voice><type>' + ty + '</type>' + (dt ? '<dot/>' : '') + '<staff>' + sg + '</staff>' + (e.tieIn || e.tieOut ? '<notations>' + (e.tieIn ? '<tied type="stop"/>' : '') + (e.tieOut ? '<tied type="start"/>' : '') + '</notations>' : '') + '</note>'));
        pos = t + dd;
      }
      if (pos < L) rest(L - pos);
    }
    out.push('</measure>');
  }
  out.push('</part></score-partwise>');
  return { xml: out.join(''), uncertain, held };
}

/* ---------- 6. public entry ---------- */
async function convertPdf(pdfjs, doc, onProgress) {
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    if (onProgress) onProgress('Reading page ' + i + ' of ' + doc.numPages, i / (doc.numPages + 1));
    pages.push(await readPage(pdfjs, await doc.getPage(i)));
    await new Promise(r => setTimeout(r, 0));
  }
  const nOpus = pages.reduce((s, p) => s + p.chars.filter(c => 'œ˙w'.includes(c.g) && !c.special).length, 0);
  const hasText = pages.some(p => p.texts.length || p.chars.length);
  if (nOpus < 8) {
    if (!hasText || pages.every(p => p.images > 0 && !p.chars.length)) throw unsupported('scanned', 'This looks like a scan or a photo of the page. Reading notes from a picture needs a server, which this app does not have, so it can only show the PDF.');
    throw unsupported('font', "This PDF's music is not in a font I can read yet (only Sibelius-style Opus fonts so far, which is what Sibelius exports use). It can only show the PDF.");
  }
  if (onProgress) onProgress('Reading the notes', 0.7);
  await new Promise(r => setTimeout(r, 0));
  const hdr = readHeader(pages);
  const L0 = hdr.time ? hdr.time[0] * 16 / hdr.time[1] : 16;
  const { measures, diag } = decode(pages, { L0, Lcands: [L0, 16, 24, 12, 8].filter((v, i, a) => a.indexOf(v) === i) });
  if (measures.length < 2) throw unsupported('bars', 'I found the staves but not the bar lines, so I could not split the music into bars. It can only show the PDF.');
  const tempos = readTempos(pages, measures);
  const r = writeXml(measures, hdr, tempos);
  const notes = (r.xml.match(/<note>(?!<rest)/g) || []).length;
  return { xml: r.xml, uncertain: r.uncertain, held: r.held, bars: measures.length, notes, title: hdr.title, composer: hdr.composer, fifths: hdr.fifths, time: hdr.time, tempos, pages: pages.length };
}

const OMR = { version: 2, convertPdf, readPage, decode, readHeader, readTempos, writeXml };
if (typeof module !== 'undefined' && module.exports) module.exports = OMR; else root.OMR = OMR;
})(typeof window !== 'undefined' ? window : globalThis);
