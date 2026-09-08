"use strict";

/* ============================================================
   기록 — 리뷰(리플레이)의 재료
   모든 모드에서 10Hz로 트럭 상태를 남기고, 사고·접촉·지적은
   시각과 위치를 붙여 이벤트로 남긴다.
   프레임: [x, z, 방향, 리프트, 리치, 지겟발 실각, 적재(0/1), 조향, 속도]
   ============================================================ */
const REC = { on:false, t:0, frames:[], events:[], meta:null, lastI:-1, carry:null, key:null };
const REC_HZ = 10;
const REC_MAX = 18000;            // 30분. 넘으면 앞을 버린다
const REC_KEY = 'forklift_rec_v1';

const r2 = v => Math.round(v*100)/100;
const r3 = v => Math.round(v*1000)/1000;

/* meta: { mode, name, course } — 결과 화면과 리뷰 머리에 쓴다 */
function recStart(meta){
  REC.on = true; REC.t = 0; REC.frames = []; REC.events = [];
  REC.meta = meta || {}; REC.lastI = -1; REC.carry = null;
  REC.key = meta && meta.save ? meta.save : null;
}
function recStop(){ REC.on = false; }
function recHas(){ return REC.frames.length > REC_HZ; }
function recDur(){ return Math.max(0, (REC.frames.length - 1) / REC_HZ); }

function recTick(dt){
  if(!REC.on) return;
  REC.t += dt;
  const i = Math.floor(REC.t*REC_HZ);
  if(i === REC.lastI) return;
  REC.lastI = i;
  /* 적재가 바뀌면 이벤트로 남긴다. 리플레이에서 같은 파렛트를 그리기 위해서다 */
  const c = truck.carry;
  if(c !== REC.carry){
    if(c) recEvent('pick', '', { prof:{ kind:c.kind, cargo:c.cargo, seed:c.seed, wrap:c.wrap, stack:c.stack ? { kind:c.stack.kind, off:c.stack.off } : null } });
    else recEvent('put', '');
    REC.carry = c;
  }
  REC.frames.push([r2(truck.x), r2(truck.z), r3(truck.h), r2(truck.lift), r2(truck.reach),
                   r3(forkAngle()), c ? 1 : 0, r2(truck.steer), r2(truck.v)]);
  if(REC.frames.length > REC_MAX){
    const cut = REC.frames.length - REC_MAX;
    REC.frames.splice(0, cut);
    const dtc = cut / REC_HZ;
    REC.t -= dtc; REC.lastI -= cut;
    REC.events = REC.events.filter(e=> e.t >= dtc).map(e=> Object.assign(e, { t: r2(e.t - dtc) }));
  }
}

/* 종류: line 검지선 · hit 구조물 접촉 · damage 파손/낙하 · fault 지적 · person 인명 · tip 전도 · pick/put 적재 */
function recEvent(kind, msg, opt){
  if(!REC.on) return null;
  const e = Object.assign({ t: r2(REC.t), k:kind, m: msg || '', x: r2(truck.x), z: r2(truck.z) }, opt || {});
  REC.events.push(e);
  return e;
}
/* 화면에 보여줄 이벤트만 — 적재 변화는 뺀다 */
function recShown(){ return REC.events.filter(e=> e.k !== 'pick' && e.k !== 'put'); }

const REC_KIND = {
  line:   { n:'검지선', col:'#E03B36' },
  hit:    { n:'접촉',   col:'#E03B36' },
  damage: { n:'파손',   col:'#B02722' },
  fault:  { n:'지적',   col:'#1A73E8' },
  person: { n:'인명',   col:'#7A1A6E' },
  tip:    { n:'전도',   col:'#B02722' }
};

/* ── 저장 — 연습장 코스만. 작업 모드는 길어서 세션 안에서만 본다 ── */
function recSaveKey(key){ return REC_KEY + ':' + key + ':' + (G.playerName || 'guest'); }
function recSave(){
  if(!REC.key || !recHas()) return;
  try{
    const s = JSON.stringify({ meta:REC.meta, frames:REC.frames, events:REC.events, date:todayStr() });
    if(s.length > 400000) return;
    window.localStorage.setItem(recSaveKey(REC.key), s);
  }catch(e){}
}
function recLoad(key){
  try{ const r = JSON.parse(window.localStorage.getItem(recSaveKey(key)) || 'null'); return r && r.frames && r.frames.length > REC_HZ ? r : null; }catch(e){ return null; }
}
/* 저장된 기록을 현재 기록으로 불러온다 (리뷰용) */
function recRestore(r){
  REC.on = false; REC.frames = r.frames; REC.events = r.events || []; REC.meta = r.meta || {};
  REC.t = recDur(); REC.lastI = REC.frames.length - 1; REC.carry = null; REC.key = null;
}

/* 결과 화면용 — 이벤트 목록. 줄을 누르면 그 3초 전부터 리뷰가 열린다 */
function reviewBlock(opt){
  opt = opt || {};
  if(!recHas()) return '';
  const ev = recShown();
  const rows = ev.length
    ? ev.slice(0, 40).map(e=>{
        const k = REC_KIND[e.k] || { n:e.k, col:'#5A6875' };
        return '<li data-rt="' + e.t + '"><span class="t">' + fmtTime(e.t) + '</span>' +
               '<span class="k" style="color:' + k.col + '">' + k.n + '</span>' +
               '<span class="m">' + esc(e.m) + '</span></li>';
      }).join('') + (ev.length > 40 ? '<li class="more">외 ' + (ev.length - 40) + '건</li>' : '')
    : '<li class="none">기록된 사고·접촉·지적이 없습니다</li>';
  return '<div class="review">' +
    '<div class="rvHead"><span>리뷰 · ' + fmtTime(recDur()) + '</span>' +
    '<button class="btn primary sm" data-act="review">처음부터 보기</button></div>' +
    (opt.map || '') +
    '<ul class="rvList">' + rows + '</ul>' +
    (ev.length ? '<div class="rvHint">줄을 누르면 그 장면 3초 전부터 재생됩니다</div>' : '') +
    '</div>';
}
