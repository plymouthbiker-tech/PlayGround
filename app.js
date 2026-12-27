
const $ = selector => document.querySelector(selector);
const canvas = $('#game');
const ctx = canvas.getContext('2d');
const mini = $('#minimap');
const mctx = mini.getContext('2d');
const TAU = Math.PI * 2;
let W = 0, H = 0, zBuffer = [];
let map = [], explored = [], entities = [], exitPos = { x: 1, y: 1 };
let level = 1, heroLevel = 1, score = 0, lives = 3, potions = 2;
let running = false, paused = false, gameOver = false;
let attackTimer = 0, flashTimer = 0, pathTimer = 0, lastTime = 0, worldClock = 0;
const player = { x: 1.5, y: 1.5, angle: 0, hp: 100, maxHp: 100 };
const keys = new Set();
const touch = { x: 0, y: 0, turn: 0 };
const joy = { id: null, cx: 0, cy: 0 };
const ui = {
  level: $('#level-label'), foes: $('#foe-count'), class: $('#class-label'),
  health: $('#health-fill'), healthValue: $('#health-value'), xp: $('#xp-fill'),
  score: $('#score-value'), heroLevel: $('#hero-level'), lives: $('#lives-value'),
  potions: $('#potions-value'), ammo: $('#ammo-label'), zone: $('#zone-name'),
  toast: $('#toast'), flash: $('.damage-flash'), start: $('#start-screen'),
  pause: $('#pause-screen'), over: $('#gameover-screen')
};
const enemyTypes = {
  ghost: { hp: 28, damage: 6, speed: .64, range: .55, color: '#91d7c6', name: 'GHOST' },
  grunt: { hp: 42, damage: 8, speed: .54, range: .58, color: '#c9a56d', name: 'GRUNT' },
  demon: { hp: 72, damage: 13, speed: .4, range: .68, color: '#d46b45', name: 'DEMON' },
  lobber: { hp: 36, damage: 10, speed: .44, range: 5.2, color: '#93b253', name: 'LOBBER' },
  sorcerer: { hp: 58, damage: 12, speed: .38, range: 6.2, color: '#bb75cd', name: 'SORCERER' },
  death: { hp: 180, damage: 20, speed: .52, range: .78, color: '#dc3546', name: 'DEATH' }
};
const zoneNames = ['THE FORGOTTEN KEEP', 'THE ASHEN CATACOMBS', 'THE SUNKEN SANCTUM', 'THE BLACK CITADEL', 'THE ENDLESS LABYRINTH'];
function resize() {
  const scale = Math.min(1, 900 / innerWidth);
  W = Math.max(480, Math.round(innerWidth * scale));
  H = Math.max(300, Math.round(innerHeight * scale));
  canvas.width = W; canvas.height = H; zBuffer = new Float32Array(W);
}
addEventListener('resize', resize);
resize();
function randInt(max) { return Math.floor(Math.random() * max); }
function isFloor(x, y) { return map[y]?.[x] === 0; }
function generateMaze(size) {
  const grid = Array.from({ length: size }, () => Array(size).fill(1));
  const stack = [[1, 1]]; grid[1][1] = 0;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const dirs = [[2,0],[-2,0],[0,2],[0,-2]].filter(([dx,dy]) => grid[y+dy]?.[x+dx] === 1);
    if (!dirs.length) { stack.pop(); continue; }
    const [dx,dy] = dirs[randInt(dirs.length)];
    grid[y+dy/2][x+dx/2] = 0; grid[y+dy][x+dx] = 0; stack.push([x+dx,y+dy]);
  }
  // Add small chambers so later floors feel less like a single corridor maze.
  for (let i = 0; i < Math.floor(size * .33); i++) {
    const x = 1 + randInt(size - 2), y = 1 + randInt(size - 2);
    if (grid[y][x] && ((grid[y][x-1] === 0 && grid[y][x+1] === 0) || (grid[y-1][x] === 0 && grid[y+1][x] === 0))) grid[y][x] = 0;
  }
  return grid;
}
function farthestFloor(sx, sy) {
  const q = [[sx,sy]], dist = new Map([[`${sx},${sy}`,0]]);
  for (let i = 0; i < q.length; i++) {
    const [x,y] = q[i];
    for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx=x+dx, ny=y+dy, k=`${nx},${ny}`;
      if (isFloor(nx,ny) && !dist.has(k)) { dist.set(k,dist.get(`${x},${y}`)+1); q.push([nx,ny]); }
    }
  }
  const [key] = [...dist].sort((a,b)=>b[1]-a[1])[0];
  const [x,y] = key.split(',').map(Number); return {x:x+.5,y:y+.5};
}
function spawnLevel(nextLevel) {
  level = nextLevel;
  const size = Math.min(31, 19 + Math.floor((level - 1) / 2) * 2);
  map = generateMaze(size); explored = Array.from({length:size},()=>Array(size).fill(false));
  entities = []; player.x = 1.5; player.y = 1.5; player.angle = 0;
  exitPos = farthestFloor(1,1);
  const floors = [];
  for (let y=1;y<size-1;y++) for(let x=1;x<size-1;x++) if(isFloor(x,y) && Math.hypot(x+.5-player.x,y+.5-player.y)>4 && Math.hypot(x+.5-exitPos.x,y+.5-exitPos.y)>1.5) floors.push({x:x+.5,y:y+.5});
  const enemyCount = Math.min(5 + level * 2, Math.floor(size * 1.3));
  const types = level < 2 ? ['ghost','grunt','grunt','lobber'] : level < 4 ? ['ghost','grunt','demon','lobber','sorcerer'] : ['ghost','grunt','demon','lobber','sorcerer','death'];
  for(let i=0;i<enemyCount && floors.length;i++) {
    const pos=floors.splice(randInt(floors.length),1)[0], type=types[randInt(types.length)], info=enemyTypes[type];
    entities.push({kind:'enemy',type,x:pos.x,y:pos.y,hp:info.hp+Math.max(0,level-1)*3,attack:1+Math.random()*1.5,stagger:0,waypoint:null});
  }
  if(level>1 && level%4===0) { const p=floors.splice(randInt(floors.length),1)[0]; if(p) entities.push({kind:'enemy',type:'death',x:p.x,y:p.y,hp:enemyTypes.death.hp+level*5,attack:2,stagger:0,waypoint:null}); }
  const pickupCount=Math.min(3+Math.floor(level/2),floors.length);
  for(let i=0;i<pickupCount;i++){const pos=floors.splice(randInt(floors.length),1)[0];if(pos)entities.push({kind:'pickup',type:Math.random()<.58?'potion':'food',x:pos.x,y:pos.y});}
  pathTimer=0; reveal(); updateHud(); drawMinimap();
}
function collides(x,y,r=.2) {
  return [[-r,-r],[r,-r],[-r,r],[r,r]].some(([dx,dy])=>map[Math.floor(y+dy)]?.[Math.floor(x+dx)] !== 0);
}
function lineClear(x1,y1,x2,y2) {
  const n=Math.ceil(Math.hypot(x2-x1,y2-y1)*12);
  for(let i=1;i<n;i++){const t=i/n;if(!isFloor(Math.floor(x1+(x2-x1)*t),Math.floor(y1+(y2-y1)*t)))return false;}
  return true;
}
function movePlayer(fwd,side,dt) {
  const speed=2.35, dx=(Math.cos(player.angle)*fwd-Math.sin(player.angle)*side)*speed*dt, dy=(Math.sin(player.angle)*fwd+Math.cos(player.angle)*side)*speed*dt;
  if(!collides(player.x+dx,player.y,.2))player.x+=dx;
  if(!collides(player.x,player.y+dy,.2))player.y+=dy;
}
function reveal() {
  const px=Math.floor(player.x),py=Math.floor(player.y),radius=7;
  for(let y=Math.max(0,py-radius);y<Math.min(map.length,py+radius+1);y++)for(let x=Math.max(0,px-radius);x<Math.min(map.length,px+radius+1);x++)if(Math.hypot(x+.5-player.x,y+.5-player.y)<radius && lineClear(player.x,player.y,x+.5,y+.5))explored[y][x]=true;
}
function updateHud() {
  ui.level.textContent=`LEVEL ${String(level).padStart(2,'0')}`; ui.foes.textContent=`${entities.filter(e=>e.kind==='enemy').length} FOES`;
  ui.health.style.width=`${Math.max(0,player.hp/player.maxHp*100)}%`;ui.healthValue.textContent=Math.max(0,Math.ceil(player.hp));
  ui.xp.style.width=`${Math.min(100,(score%500)/5)}%`;ui.score.textContent=String(score).padStart(4,'0');
  ui.heroLevel.textContent=String(heroLevel).padStart(2,'0');ui.lives.textContent=lives;ui.potions.textContent=potions;ui.zone.textContent=zoneNames[Math.min(zoneNames.length-1,Math.floor((level-1)/2))];
}
let toastTimer;
function showToast(message) { ui.toast.textContent=message;ui.toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>ui.toast.classList.remove('show'),1500); }
function collect(e) {
  if(e.type==='potion'){potions++;showToast('POTION FOUND');}else{player.hp=Math.min(player.maxHp,player.hp+30);showToast('FOOD RESTORED 30 HEALTH');}
  score+=25;entities.splice(entities.indexOf(e),1);updateHud();
}
function attack() {
  if(!running||paused||gameOver||attackTimer>0)return;
  attackTimer=.31;let target=null,best=Infinity;
  for(const e of entities){if(e.kind!=='enemy')continue;const dx=e.x-player.x,dy=e.y-player.y,d=Math.hypot(dx,dy),a=Math.atan2(dy,dx)-player.angle,angle=Math.atan2(Math.sin(a),Math.cos(a));
    if(d<6.2&&Math.abs(angle)<(d<1.6?.9:.2)&&lineClear(player.x,player.y,e.x,e.y)&&d<best){target=e;best=d;}}
  if(target){const damage=best<1.6?38:28;target.hp-=damage;target.stagger=.18;showToast(`${enemyTypes[target.type].name} STRUCK`);if(target.hp<=0){score+=target.type==='death'?500:100;entities.splice(entities.indexOf(target),1);showToast(`${enemyTypes[target.type].name} VANQUISHED`);if(score>=heroLevel*500){heroLevel++;player.maxHp+=10;player.hp=Math.min(player.maxHp,player.hp+15)}updateHud();}}
}
function usePotion() { if(potions>0&&player.hp<player.maxHp){potions--;player.hp=Math.min(player.maxHp,player.hp+45);showToast('HEALTH RESTORED');updateHud()}else showToast(potions?'HEALTH IS FULL':'NO POTIONS'); }
function interact() { if(Math.hypot(exitPos.x-player.x,exitPos.y-player.y)<1.25){score+=250;showToast('PORTAL OPEN — DESCENDING');setTimeout(()=>{if(running&&!gameOver){spawnLevel(level+1);player.hp=Math.min(player.maxHp,player.hp+15);updateHud();}},500);}else showToast('THE EXIT IS SOMEWHERE IN THE MAZE'); }
function castWorld() {
  const sky=ctx.createLinearGradient(0,0,0,H*.52);sky.addColorStop(0,'#171a1b');sky.addColorStop(1,'#48382c');ctx.fillStyle=sky;ctx.fillRect(0,0,W,H*.52);
  const ground=ctx.createLinearGradient(0,H*.48,0,H);ground.addColorStop(0,'#51402f');ground.addColorStop(1,'#17130f');ctx.fillStyle=ground;ctx.fillRect(0,H*.48,W,H*.52);
  const dirX=Math.cos(player.angle),dirY=Math.sin(player.angle),planeX=-dirY*.66,planeY=dirX*.66;
  for(let x=0;x<W;x++){
    const cameraX=2*x/W-1,rayX=dirX+planeX*cameraX,rayY=dirY+planeY*cameraX;
    let mx=Math.floor(player.x),my=Math.floor(player.y),deltaX=Math.abs(1/(rayX||1e-8)),deltaY=Math.abs(1/(rayY||1e-8)),stepX,stepY,sideX,sideY,side=0;
    if(rayX<0){stepX=-1;sideX=(player.x-mx)*deltaX}else{stepX=1;sideX=(mx+1-player.x)*deltaX}
    if(rayY<0){stepY=-1;sideY=(player.y-my)*deltaY}else{stepY=1;sideY=(my+1-player.y)*deltaY}
    let count=0;while(count++<80){if(sideX<sideY){sideX+=deltaX;mx+=stepX;side=0}else{sideY+=deltaY;my+=stepY;side=1}if(map[my]?.[mx]!==0)break;}
    let dist=side===0?(mx-player.x+(1-stepX)/2)/(rayX||1e-8):(my-player.y+(1-stepY)/2)/(rayY||1e-8);dist=Math.max(.08,dist*Math.cos(Math.atan(cameraX*.66)));zBuffer[x]=dist;
    const wallH=Math.min(H*2,H/dist),start=Math.max(0,(H-wallH)/2),end=Math.min(H,(H+wallH)/2);
    let tex=side===0?player.y+dist*rayY:player.x+dist*rayX;tex-=Math.floor(tex);
    const mortar=(Math.floor(tex*8)%2===0)?.82:1,shade=Math.max(.24,1-dist/13)*(side?.78:1)*mortar,flash=(Math.sin(tex*62+worldClock*1.6)>.992)?1.28:1;
    const base=side===0?[137,105,73]:[104,78,59],r=Math.min(255,base[0]*shade*flash),g=Math.min(255,base[1]*shade*flash),b=Math.min(255,base[2]*shade*flash);
    ctx.fillStyle=`rgb(${r|0},${g|0},${b|0})`;ctx.fillRect(x,start,1,end-start);
    if(Math.floor(tex*12)%12===0){ctx.fillStyle=`rgba(25,18,13,${Math.min(.5,.2+dist*.025)})`;ctx.fillRect(x,start,1,end-start)}
  }
  const horizon=H*.51+Math.sin(worldClock*1.4)*1.5;ctx.fillStyle='rgba(215,151,78,.04)';ctx.fillRect(0,horizon,W,1);
}
function drawSprites() {
  const dirX=Math.cos(player.angle),dirY=Math.sin(player.angle),planeX=-dirY*.66,planeY=dirX*.66;
  const sprites=[...entities,{kind:'exit',x:exitPos.x,y:exitPos.y}].map(e=>({...e,d:(e.x-player.x)**2+(e.y-player.y)**2})).sort((a,b)=>b.d-a.d);
  for(const e of sprites){const sx=e.x-player.x,sy=e.y-player.y,inv=1/(planeX*dirY-dirX*planeY),tx=inv*(dirY*sx-dirX*sy),depth=inv*(-planeY*sx+planeX*sy);if(depth<=.1)continue;
    const screenX=Math.floor(W/2*(1+tx/depth)),size=Math.min(H*1.3,H/depth*(e.kind==='exit'?.62:e.kind==='pickup'?.34:.78)),left=screenX-size/2,top=H/2-size*.52;
    if(e.kind==='enemy'||e.kind==='exit'||e.kind==='pickup'){
      const color=e.kind==='enemy'?enemyTypes[e.type].color:e.kind==='exit'?'#4ed9c6':e.type==='potion'?'#74c5ce':'#a7c574';
      const glow=ctx.createRadialGradient(screenX,top+size*.48,size*.04,screenX,top+size*.48,size*.63);glow.addColorStop(0,color+'99');glow.addColorStop(1,color+'00');
      for(let x=Math.max(0,left);x<Math.min(W,left+size);x++){if(depth>=zBuffer[x])continue;ctx.fillStyle=glow;ctx.fillRect(x,top,1,size);}
      if(e.kind==='enemy'&&size>8){ctx.save();ctx.globalAlpha=Math.max(.55,1-depth/13);ctx.fillStyle=color;ctx.shadowColor=color;ctx.shadowBlur=Math.min(24,size*.18);ctx.beginPath();ctx.ellipse(screenX,top+size*.5,size*.22,size*.31,0,0,TAU);ctx.fill();ctx.beginPath();ctx.ellipse(screenX,top+size*.26,size*.17,size*.18,0,0,TAU);ctx.fill();ctx.shadowBlur=0;ctx.fillStyle='#ffe9b0';ctx.fillRect(screenX-size*.09,top+size*.23,size*.045,Math.max(1,size*.035));ctx.fillRect(screenX+size*.045,top+size*.23,size*.045,Math.max(1,size*.035));ctx.fillStyle='#261c18';ctx.fillRect(screenX-size*.28,top+size*.85,size*.56,Math.max(2,size*.08));ctx.fillStyle='#d5b66e';ctx.fillRect(screenX-size*.28,top+size*.85,size*.56*Math.max(0,e.hp/enemyTypes[e.type].hp),Math.max(2,size*.08));ctx.restore();}
      else if(e.kind==='exit'){ctx.save();ctx.strokeStyle=color;ctx.lineWidth=Math.max(2,size*.08);ctx.shadowColor=color;ctx.shadowBlur=16;ctx.beginPath();ctx.ellipse(screenX,top+size*.5,size*.22,size*.48,0,0,TAU);ctx.stroke();ctx.restore();}
      else{ctx.fillStyle=color;ctx.beginPath();ctx.arc(screenX,top+size*.5,Math.max(3,size*.2),0,TAU);ctx.fill();}
    }
  }
}

function drawWeapon(){if(attackTimer<=0)return;let p=1-attackTimer/.31;ctx.save();ctx.translate(W*.81,H*.77);let swing=Math.sin(p*Math.PI)*42;ctx.rotate(-.42+swing*.012);ctx.shadowColor='#f4bf66';ctx.shadowBlur=18;ctx.fillStyle='#b9a17c';ctx.strokeStyle='#f0d7ab';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(-9,92);ctx.lineTo(3,-58);ctx.lineTo(15,92);ctx.closePath();ctx.fill();ctx.stroke();ctx.fillStyle='#805239';ctx.fillRect(-14,81,28,8);ctx.fillRect(-3,89,6,36);ctx.restore()}
function drawMinimap(){if(!map)return;let w=mini.width,h=mini.height;mctx.fillStyle='#0b0c0b';mctx.fillRect(0,0,w,h);let cell=Math.min(w/map[0].length,h/map.length),ox=(w-map[0].length*cell)/2,oy=(h-map.length*cell)/2;for(let y=0;y<map.length;y++)for(let x=0;x<map[0].length;x++){if(!explored[y]?.[x])continue;mctx.fillStyle=map[y][x]?'#574437':'#191a18';mctx.fillRect(ox+x*cell,oy+y*cell,Math.ceil(cell),Math.ceil(cell));if(map[y][x]){mctx.fillStyle='rgba(198,151,91,.13)';mctx.fillRect(ox+x*cell,oy+y*cell,cell,1)}}mctx.fillStyle='#56d8cc';mctx.shadowColor='#56d8cc';mctx.shadowBlur=8;mctx.beginPath();mctx.arc(ox+exitPos.x*cell,oy+exitPos.y*cell,Math.max(2,cell*.28),0,TAU);mctx.fill();mctx.shadowBlur=0;for(const e of entities){if(e.kind==='enemy'&&Math.hypot(e.x-player.x,e.y-player.y)<7&&explored[Math.floor(e.y)]?.[Math.floor(e.x)]){mctx.fillStyle='#d2614d';mctx.beginPath();mctx.arc(ox+e.x*cell,oy+e.y*cell,Math.max(1.3,cell*.18),0,TAU);mctx.fill()}}mctx.save();mctx.translate(ox+player.x*cell,oy+player.y*cell);mctx.rotate(player.angle);mctx.fillStyle='#f2d783';mctx.shadowColor='#ffd767';mctx.shadowBlur=8;mctx.beginPath();mctx.moveTo(cell*.46,0);mctx.lineTo(-cell*.32,-cell*.3);mctx.lineTo(-cell*.21,0);mctx.lineTo(-cell*.32,cell*.3);mctx.closePath();mctx.fill();mctx.restore()}
function computeWaypoint(e){let sx=Math.floor(e.x),sy=Math.floor(e.y),gx=Math.floor(player.x),gy=Math.floor(player.y);if(sx===gx&&sy===gy){e.waypoint={x:player.x,y:player.y};return}let q=[[sx,sy]],prev=new Map([[`${sx},${sy}`,null]]),found=false;for(let i=0;i<q.length&&!found;i++){let [x,y]=q[i];for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){let nx=x+dx,ny=y+dy,k=`${nx},${ny}`;if(map[ny]?.[nx]===0&&!prev.has(k)){prev.set(k,`${x},${y}`);if(nx===gx&&ny===gy){found=true;break}q.push([nx,ny])}}}if(!found){e.waypoint={x:player.x,y:player.y};return}let cur=`${gx},${gy}`,before=prev.get(cur);while(before&&before!==`${sx},${sy}`){cur=before;before=prev.get(cur)}let [wx,wy]=cur.split(',').map(Number);e.waypoint={x:wx+.5,y:wy+.5}}
function enemyStep(e,dt){const info=enemyTypes[e.type],dx=player.x-e.x,dy=player.y-e.y,d=Math.hypot(dx,dy);e.attack-=dt;e.stagger=Math.max(0,e.stagger-dt);if(e.attack<=0&&d<info.range&&lineClear(e.x,e.y,player.x,player.y)){if(e.type==='lobber'||e.type==='sorcerer'){// A visible ember marks a ranged strike; impact is delayed just enough to dodge.
let aimX=player.x,aimY=player.y;setTimeout(()=>{if(running&&!paused&&Math.hypot(player.x-aimX,player.y-aimY)<.62)hurt(info.damage)},430);e.attack=e.type==='sorcerer'?2.15:2.6;showToast(e.type==='sorcerer'?'ARCANE BOLT INCOMING':'GOBLIN BOMB INCOMING')}
else{hurt(info.damage);e.attack=e.type==='death'?1.65:1.35}}
if(e.stagger>0||d<info.range*.76)return;let speed=info.speed*(e.type==='ghost'?.88:1),target=e.waypoint||{x:player.x,y:player.y},vx=target.x-e.x,vy=target.y-e.y,wd=Math.hypot(vx,vy);if(wd<.15){target={x:player.x,y:player.y};vx=dx;vy=dy;wd=d}if(wd>.01){vx/=wd;vy/=wd;let nx=e.x+vx*speed*dt,ny=e.y+vy*speed*dt;if(!collides(nx,e.y,.17))e.x=nx;else if(!collides(e.x+vy*speed*dt,e.y,.17))e.x+=vy*speed*dt;if(!collides(e.x,ny,.17))e.y=ny;else if(!collides(e.x,e.y-vx*speed*dt,.17))e.y-=vx*speed*dt}}
function hurt(amount){if(!running||paused||gameOver)return;player.hp-=amount;flashTimer=.16;ui.flash.classList.add('hit');if(player.hp<=0){lives--;if(lives>0){showToast(`FALLEN — ${lives} LIVES REMAIN`);let hp=player.maxHp;spawnLevel(level);player.hp=hp;player.hp=Math.max(52,player.hp);updateHud()}else{gameOver=true;running=false;$('#end-title').textContent='FALLEN';$('#end-copy').textContent='The labyrinth claims another hero.';$('#final-score').textContent=String(score).padStart(4,'0');ui.over.classList.add('visible')}}updateHud()}
function update(dt){worldClock+=dt;attackTimer=Math.max(0,attackTimer-dt);if(flashTimer>0){flashTimer-=dt;if(flashTimer<=0)ui.flash.classList.remove('hit')}
let fwd=(keys.has('w')||keys.has('arrowup')?1:0)-(keys.has('s')||keys.has('arrowdown')?1:0)-touch.y,side=(keys.has('d')?1:0)-(keys.has('a')?1:0)+touch.x;let mag=Math.hypot(fwd,side);if(mag>1){fwd/=mag;side/=mag}movePlayer(fwd,side,dt);let turn=(keys.has('arrowright')?1:0)-(keys.has('arrowleft')?1:0);player.angle+=turn*2.15*dt+touch.turn*dt;touch.turn=0;
for(const e of entities){if(e.kind==='pickup'&&Math.hypot(e.x-player.x,e.y-player.y)<.47)collect(e)}pathTimer-=dt;if(pathTimer<=0){for(const e of entities)if(e.kind==='enemy')computeWaypoint(e);pathTimer=.82}for(const e of entities)if(e.kind==='enemy')enemyStep(e,dt);reveal();drawMinimap();const foeCount=entities.filter(e=>e.kind==='enemy').length;if(foeCount!==parseInt(ui.foes.textContent,10)){ui.foes.textContent=`${foeCount} FOES`}}
function render(){castWorld();drawSprites();drawWeapon()}
function frame(now){requestAnimationFrame(frame);let dt=Math.min(.04,(now-lastTime)/1000||0);lastTime=now;if(running&&!paused&&!gameOver)update(dt);render()}
spawnLevel(1);requestAnimationFrame(frame);
function requestPointerLock(){if(innerWidth>760&&canvas.requestPointerLock){const result=canvas.requestPointerLock();if(result?.catch)result.catch(()=>{});}}
function begin(){if(gameOver){score=0;lives=3;heroLevel=1;potions=2;player.hp=100;spawnLevel(1);gameOver=false;ui.over.classList.remove('visible')}running=true;paused=false;ui.start.classList.remove('visible');ui.pause.classList.remove('visible');ui.over.classList.remove('visible');updateHud();requestPointerLock()}
function pauseGame(){if(!running||gameOver)return;paused=!paused;ui.pause.classList.toggle('visible',paused);if(paused&&document.pointerLockElement)document.exitPointerLock();else if(!paused)requestPointerLock()}
$('#start-button').addEventListener('click',begin);$('#resume-button').addEventListener('click',pauseGame);$('#again-button').addEventListener('click',begin);$('#restart-button').addEventListener('click',()=>{score=0;lives=3;heroLevel=1;potions=2;spawnLevel(1);paused=false;running=true;ui.pause.classList.remove('visible');requestPointerLock()});$('#pause-button').addEventListener('click',pauseGame);
addEventListener('keydown',e=>{let k=e.key.toLowerCase();if([' ','arrowup','arrowdown','arrowleft','arrowright'].includes(k))e.preventDefault();keys.add(k);if(k==='escape'&&running&&!gameOver)pauseGame();if(k===' '&&!e.repeat)attack();if(k==='e'&&!e.repeat)interact();if(k==='q'&&!e.repeat)usePotion()});addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));
canvas.addEventListener('click',()=>{if(running&&!paused){attack();if(innerWidth>760&&!document.pointerLockElement)canvas.requestPointerLock?.()}});document.addEventListener('mousemove',e=>{if(running&&!paused&&document.pointerLockElement===canvas)player.angle+=e.movementX*.00235});
let dragLook=null;canvas.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'){dragLook={id:e.pointerId,x:e.clientX};canvas.setPointerCapture(e.pointerId)}});canvas.addEventListener('pointermove',e=>{if(dragLook?.id===e.pointerId){player.angle+=(e.clientX-dragLook.x)*.006;dragLook.x=e.clientX}});canvas.addEventListener('pointerup',e=>{if(dragLook?.id===e.pointerId)dragLook=null});
$('#touch-attack').addEventListener('pointerdown',e=>{e.preventDefault();attack()});$('#touch-use').addEventListener('pointerdown',e=>{e.preventDefault();interact()});$('#touch-potion').addEventListener('pointerdown',e=>{e.preventDefault();usePotion()});
const stick=$('#stick');stick.addEventListener('pointerdown',e=>{e.preventDefault();joy.id=e.pointerId;const r=stick.getBoundingClientRect();joy.cx=r.left+r.width/2;joy.cy=r.top+r.height/2;stick.setPointerCapture(e.pointerId);updateStick(e)});stick.addEventListener('pointermove',e=>{if(joy.id===e.pointerId)updateStick(e)});function updateStick(e){let dx=e.clientX-joy.cx,dy=e.clientY-joy.cy,len=Math.hypot(dx,dy),max=39;if(len>max){dx*=max/len;dy*=max/len}let knob=stick.querySelector('i');knob.style.transform=`translate(${dx}px,${dy}px)`;touch.x=dx/max;touch.y=dy/max}function resetStick(e){if(joy.id===e.pointerId){joy.id=null;touch.x=0;touch.y=0;stick.querySelector('i').style.transform=''}}stick.addEventListener('pointerup',resetStick);stick.addEventListener('pointercancel',resetStick);
$('#touch-attack').addEventListener('contextmenu',e=>e.preventDefault());
