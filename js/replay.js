"use strict";

/* ============================================================
   리뷰 — 기록을 되감아 본다
   트럭만 되감는다. 세상(파렛트·보행자)은 끝난 시점 그대로 둔다.
   실제 트럭 메시를 그대로 움직이고, 들고 있던 파렛트는 따로 만든
   리뷰용 파렛트를 포크에 얹어 보여준다.
   ============================================================ */
const RP = {
  on:false, t:0, play:false, speed:1, dur:0,
  view:'orbit', orbit:0, pitch:0.55, zoom:1.0,
  pal:null, palProf:null,
  saved:null, sheet:'', prevView:'quarter', prevMode:'done',
  scrub:false, lastEv:-1, evCool:0, nearIdx:-1
};
const RP_VIEWS = ['orbit', 'cab', 'fork', 'top'];
const RP_VIEW_NAME = { orbit:'둘러보기', cab:'운전석', fork:'지겟발', top:'위에서' };
const RP_SPEEDS = [0.5, 1, 2];

function replayStart(t0){
  if(!recHas()) return;
  RP.prevMode = G.mode;
  RP.prevView = G.view;
  RP.sheet = GameLocale.sourceHTML(document.getElementById('sheet'));
  RP.saved = { x:truck.x, z:truck.z, h:truck.h, lift:truck.lift, reach:truck.reach, tilt:truck.tilt, steer:truck.steer, v:truck.v, carry:truck.carry, sway:G.sway };
  hideSheet();
  G.mode = 'replay'; G.running = false;
  G.gauge = null; G.place = null; G.risk = null; G.sway = 0; G.swayV = 0; G.alignShown = false;
  document.getElementById('alignL').style.display = 'none';
  document.getElementById('alignR').style.display = 'none';
  releaseLevers(); setPedal(false); G.throttle = 0;
  truck.carry = null;
  if(typeof driverReset === 'function') driverReset();
  document.getElementById('risk').style.display = 'none';
  document.getElementById('toast').className = '';
  document.body.classList.add('replay');

  RP.dur = recDur();
  RP.t = clamp(t0 || 0, 0, RP.dur);
  RP.play = true; RP.speed = 1; RP.scrub = false; RP.lastEv = -1; RP.nearIdx = -1;
  RP.view = 'orbit'; RP.pitch = 0.55; RP.zoom = 1.0;
  const f0 = REC.frames[Math.min(REC.frames.length - 1, Math.floor(RP.t*REC_HZ))];
  RP.orbit = f0 ? f0[2] + Math.PI : 0;

  // 들고 있던 파렛트 — 첫 pick 이벤트의 프로파일로 하나 만든다
  replayPalletFor(RP.t);
  replayBuildMarks();
  replayApply(0);
  camera.userData.tx = truck.x; camera.userData.tz = truck.z;
  replayCamera(1);
  replayPaint();
  const m = REC.meta || {};
  GameLocale.setText(document.getElementById('rpName'), (m.name || '리뷰') + (m.course ? ' · ' + m.course : ''));
}

function replayExit(){
  if(G.mode !== 'replay') return;
  document.body.classList.remove('replay');
  if(RP.pal){ removePallet(RP.pal); RP.pal = null; RP.palProf = null; }
  const s = RP.saved;
  if(s){
    truck.x = s.x; truck.z = s.z; truck.h = s.h; truck.lift = s.lift; truck.reach = s.reach;
    truck.tilt = s.tilt; truck.steer = s.steer; truck.v = 0; truck.carry = s.carry; G.sway = s.sway || 0;
  }
  G.view = RP.prevView;
  G.mode = RP.prevMode === 'replay' ? 'done' : RP.prevMode;
  sync(0.016);
  showSheet(RP.sheet);
  // innerHTML 로 되살린 캔버스는 비어 있다. 코스 지도는 다시 그린다
  if(typeof drawCourseMap === 'function') drawCourseMap();
  const ov = document.getElementById('overlay');
  if(ov) ov.scrollTop = 0;
}

/* t 시점에 들고 있던 파렛트의 프로파일 — 마지막 pick 이 그 파렛트다.
   프로파일이 바뀌면 리뷰용 파렛트를 다시 만든다. */
function replayPalletFor(t){
  let prof = null;
  for(const e of REC.events){ if(e.t > t) break; if(e.k === 'pick') prof = e.prof; else if(e.k === 'put') prof = null; }
  if(!prof){
    // 앞으로 나올 첫 파렛트라도 미리 만들어 둔다
    for(const e of REC.events) if(e.k === 'pick'){ prof = e.prof; break; }
  }
  if(!prof){ if(RP.pal){ removePallet(RP.pal); RP.pal = null; } RP.palProf = null; return; }
  const sig = JSON.stringify(prof);
  if(RP.pal && RP.palProf === sig) return;
  if(RP.pal) removePallet(RP.pal);
  RP.pal = createPallet({ kind:prof.kind, cargo:prof.cargo, seed:prof.seed, wrap:prof.wrap, stack:prof.stack || null }, { x:0, z:-50, y:0, yaw:0 });
  RP.pal.review = true;
  RP.pal.mesh.visible = false;
  RP.palProf = sig;
}
function replayProfAt(t){
  let prof = null;
  for(const e of REC.events){ if(e.t > t) break; if(e.k === 'pick') prof = e.prof; else if(e.k === 'put') prof = null; }
  return prof;
}

/* 프레임 보간 → 트럭 상태 */
function replayApply(dt){
  const fr = REC.frames, n = fr.length;
  const p = RP.t*REC_HZ;
  const i0 = clamp(Math.floor(p), 0, n - 1), i1 = Math.min(n - 1, i0 + 1);
  const a = fr[i0], b = fr[i1], u = clamp(p - i0, 0, 1);
  const lerp = (x, y)=> x + (y - x)*u;
  truck.x = lerp(a[0], b[0]); truck.z = lerp(a[1], b[1]);
  truck.h = a[2] + wrapPi(b[2] - a[2])*u;
  truck.lift = lerp(a[3], b[3]); truck.reach = lerp(a[4], b[4]);
  truck.tilt = lerp(a[5], b[5]);          // 기록은 실각. carry 가 없으니 forkAngle() 이 이 값 그대로다
  truck.steer = lerp(a[7], b[7]); truck.v = lerp(a[8], b[8]);
  const carry = (u < 0.5 ? a[6] : b[6]) === 1;
  // 파렛트 프로파일이 바뀌는 구간(놓았다가 다른 걸 든 경우)
  const prof = replayProfAt(RP.t);
  if(prof && JSON.stringify(prof) !== RP.palProf) replayPalletFor(RP.t);
  if(RP.pal){
    if(carry && prof){
      const pose = carryPose();
      RP.pal.x = pose.x; RP.pal.z = pose.z; RP.pal.y = truck.lift; RP.pal.yaw = truck.h; RP.pal.pitch = -truck.tilt;
      RP.pal.mesh.visible = true;
    }else{
      RP.pal.mesh.visible = false;
      RP.pal.x = 0; RP.pal.z = -50; RP.pal.y = 0;
    }
  }
  sync(dt);
}

function replayTick(dt){
  if(RP.play && !RP.scrub){
    RP.t += dt*RP.speed;
    if(RP.t >= RP.dur){ RP.t = RP.dur; RP.play = false; }
  }
  replayApply(dt);
  replayCamera(dt);
  replayPaint();
}

/* ── 카메라 ── */
const _rpEye = window.THREE && new THREE.Vector3(), _rpLook = window.THREE && new THREE.Vector3();
function replayCamera(dt){
  const v = RP.view;
  if(v === 'cab' || v === 'fork'){
    G.view = v;
    updateCamera(dt);
    return;
  }
  G.view = 'quarter';
  const W = window.innerWidth, H = window.innerHeight;
  if(v === 'top'){
    const h = 26 * RP.zoom;
    _rpEye.set(truck.x, h, truck.z + 0.01);
    _rpLook.set(truck.x, 0, truck.z);
    camera.up.set(0, 0, -1);
  }else{
    const d = 9.5 * RP.zoom;
    const y = 1.2 + Math.sin(RP.pitch) * d;
    const r = Math.cos(RP.pitch) * d;
    _rpEye.set(truck.x + Math.sin(RP.orbit)*r, y, truck.z + Math.cos(RP.orbit)*r);
    _rpLook.set(truck.x, 1.1, truck.z);
    camera.up.set(0, 1, 0);
  }
  const s2 = 1 - Math.exp(-11*(dt || 0.016));
  camera.position.lerp(_rpEye, s2);
  if(!camera.userData.look) camera.userData.look = _rpLook.clone();
  camera.userData.look.lerp(_rpLook, s2);
  camera.lookAt(camera.userData.look);
  G.fovNow += (44 - G.fovNow) * (1 - Math.exp(-6*(dt || 0.016)));
  camera.fov = G.fovNow;
  camera.aspect = W/H;
  // 아래 재생 바가 덮는 만큼 화면을 위로 밀어 트럭이 보이는 영역 가운데 오게 한다
  const bar = document.getElementById('rp');
  const pad = bar ? bar.offsetHeight + 12 : 0;
  G.padYNow = pad;
  if(pad > 2) camera.setViewOffset(W, H, 0, pad*0.5, W, H);
  else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  setSeeThrough(false);
  sunLight.position.set(truck.x + 9, 16, truck.z + 11);
  sunLight.target.position.set(truck.x, 0, truck.z);
  sunLight.target.updateMatrixWorld();
}
function replayDrag(dx, dy){
  if(RP.view === 'orbit'){
    RP.orbit -= dx*0.008;
    RP.pitch = clamp(RP.pitch + dy*0.005, 0.12, 1.35);
  }
}
function replayZoom(f){ RP.zoom = clamp(RP.zoom * f, 0.45, 3.0); }

/* ── 타임라인 ── */
function replayBuildMarks(){
  const box = document.getElementById('rpMarks');
  const ev = recShown();
  GameLocale.setHTML(box, ev.map((e, i)=>{
    const k = REC_KIND[e.k] || { col:'#5A6875' };
    return '<i data-i="' + i + '" style="left:' + (RP.dur > 0 ? e.t/RP.dur*100 : 0).toFixed(2) + '%;background:' + k.col + '" title="' + esc(e.m) + '"></i>';
  }).join(''));
}
function replayJumpEvent(dir){
  const ev = recShown();
  if(!ev.length) return;
  let idx = -1;
  if(dir > 0){ for(let i=0;i<ev.length;i++) if(ev[i].t > RP.t + 3.5){ idx = i; break; } if(idx < 0) idx = ev.length - 1; }
  else{ for(let i=ev.length-1;i>=0;i--) if(ev[i].t < RP.t - 0.5){ idx = i; break; } if(idx < 0) idx = 0; }
  replaySeek(Math.max(0, ev[idx].t - 3));
  RP.play = true;
}
function replaySeek(t){
  RP.t = clamp(t, 0, RP.dur);
  RP.nearIdx = -1;
  replayApply(0);
  camera.userData.tx = truck.x; camera.userData.tz = truck.z;
  replayCamera(1);      // 되감기는 카메라를 바로 옮긴다
}
function replayPaint(){
  const frac = RP.dur > 0 ? RP.t/RP.dur : 0;
  document.getElementById('rpFill').style.width = (frac*100).toFixed(2) + '%';
  document.getElementById('rpHead').style.left = (frac*100).toFixed(2) + '%';
  document.getElementById('rpTime').textContent = fmtTime(RP.t) + ' / ' + fmtTime(RP.dur);
  document.getElementById('rpPlay').textContent = RP.play ? '❚❚' : '▶';
  document.getElementById('rpSpeed').textContent = RP.speed + '×';
  GameLocale.setText(document.getElementById('rpView'), RP_VIEW_NAME[RP.view]);
  // 가까운 이벤트 — 3초 전부터 2초 뒤까지 보여준다
  const ev = recShown();
  let near = -1;
  for(let i=0;i<ev.length;i++){ const d = RP.t - ev[i].t; if(d >= -3.2 && d <= 2.0){ near = i; if(d >= 0) break; } }
  const el = document.getElementById('rpEv');
  if(near !== RP.nearIdx){
    RP.nearIdx = near;
    if(near < 0){ el.textContent = ''; el.className = 'rpEv'; }
    else{
      const e = ev[near], k = REC_KIND[e.k] || { n:e.k, col:'#5A6875' };
      GameLocale.setHTML(el, '<b style="color:' + k.col + '">' + k.n + '</b> ' + esc(e.m) + ' <span class="t">' + fmtTime(e.t) + '</span>');
      el.className = 'rpEv on';
    }
  }
  // 이벤트 순간 표시 — 트럭 위 링
  if(near >= 0 && Math.abs(RP.t - ev[near].t) < 0.6){
    replayRing(true, ev[near].x, ev[near].z);
  }else replayRing(false);
}
let _rpRing = null;
function replayRing(on, x, z){
  if(!_rpRing){
    _rpRing = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.45, 36), new THREE.MeshBasicMaterial({ color:0xE03B36, transparent:true, opacity:0.75, side:THREE.DoubleSide, depthTest:false }));
    _rpRing.rotation.x = -Math.PI/2; _rpRing.renderOrder = 7; _rpRing.visible = false; scene.add(_rpRing);
  }
  _rpRing.visible = on;
  if(on) _rpRing.position.set(x, 0.02, z);
}

function bindReplay(){
  const bar = document.getElementById('rp');
  bar.addEventListener('click', e=>{
    const t = e.target.closest ? e.target.closest('[data-rp]') : null;
    if(!t) return;
    const a = t.getAttribute('data-rp');
    if(a === 'play'){ if(RP.t >= RP.dur - 0.05) RP.t = 0; RP.play = !RP.play; }
    else if(a === 'back') replaySeek(RP.t - 5);
    else if(a === 'fwd') replaySeek(RP.t + 5);
    else if(a === 'speed') RP.speed = RP_SPEEDS[(RP_SPEEDS.indexOf(RP.speed) + 1) % RP_SPEEDS.length];
    else if(a === 'view'){ RP.view = RP_VIEWS[(RP_VIEWS.indexOf(RP.view) + 1) % RP_VIEWS.length]; if(RP.view === 'orbit') RP.orbit = truck.h + Math.PI; }
    else if(a === 'prev') replayJumpEvent(-1);
    else if(a === 'next') replayJumpEvent(1);
    else if(a === 'zin') replayZoom(0.8);
    else if(a === 'zout') replayZoom(1.25);
    else if(a === 'exit') replayExit();
    replayPaint();
  });
  /* 두 손가락 벌리기 — 리뷰에서만 */
  const cv = document.getElementById('scene');
  let pinch0 = 0;
  cv.addEventListener('touchstart', e=>{ if(e.touches.length === 2) pinch0 = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); }, { passive:true });
  cv.addEventListener('touchmove', e=>{
    if(G.mode !== 'replay' || e.touches.length !== 2 || !pinch0) return;
    const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    if(d > 0){ replayZoom(pinch0 / d); pinch0 = d; }
  }, { passive:true });
  cv.addEventListener('touchend', ()=>{ pinch0 = 0; }, { passive:true });
  const track = document.getElementById('rpTrack');
  const seekAt = e=>{
    const r = track.getBoundingClientRect();
    replaySeek(clamp((e.clientX - r.left)/Math.max(r.width, 1), 0, 1) * RP.dur);
    replayPaint();
  };
  track.addEventListener('pointerdown', e=>{
    e.preventDefault();
    const m = e.target.closest ? e.target.closest('i[data-i]') : null;
    if(m){ const ev = recShown()[+m.getAttribute('data-i')]; if(ev){ replaySeek(Math.max(0, ev.t - 3)); RP.play = true; replayPaint(); } return; }
    RP.scrub = true; try{ track.setPointerCapture(e.pointerId); }catch(err){}
    seekAt(e);
  });
  track.addEventListener('pointermove', e=>{ if(RP.scrub){ e.preventDefault(); seekAt(e); } });
  const end = ()=>{ RP.scrub = false; };
  track.addEventListener('pointerup', end);
  track.addEventListener('pointercancel', end);
  track.addEventListener('lostpointercapture', end);
  /* 조작 키가 리뷰에서 지게차를 움직이면 안 된다. capture 로 먼저 받고 끊는다 */
  window.addEventListener('keydown', e=>{
    if(G.mode !== 'replay') return;
    if(e.target && e.target.tagName === 'INPUT') return;
    e.stopPropagation();
    if(e.key === ' '){ e.preventDefault(); RP.play = !RP.play; }
    else if(e.key === 'ArrowLeft'){ e.preventDefault(); replaySeek(RP.t - 5); }
    else if(e.key === 'ArrowRight'){ e.preventDefault(); replaySeek(RP.t + 5); }
    else if(e.key === 'Escape') replayExit();
    replayPaint();
  }, true);
  window.addEventListener('keyup', e=>{ if(G.mode === 'replay') e.stopPropagation(); }, true);
}
