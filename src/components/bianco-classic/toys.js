function stampColors() {
  return ["#282630","#c45750","#efb052","#689886","#638ab0",null];
}

// Same 24 × 16 grid and palette as the stamp editor. Dots are unpainted pixels.
function makeToys(reduced, edit) {
  const sprites = [
    ["橘子汽水", ".....000/....03330/...00000/..0222220/.02.222220/02.22222220/02222222220/02222222220/01222222210/.011222110/..0000000"],
    ["小鱼干", ".....00000/....0444440/0..044444440/00.0444444440/04044...0...0/04444...0...0/04044.......0/00.0444....0/0...0444440/.....00000"],
    ["猫爪印", "....00..00/...01100110/...01100110/.00.00..00.00/0110......0110/0110.0000.0110/.00.011110.00/...01111110/..0111111110/..0111111110/...000..000"],
    ["抹茶布丁", "....00000/...0111110/..033333330/..03.333330/..033333330/.03333333330/.03033330330/.03330033330/0333333333330/0000000000000/.04444444440/..000000000"],
    ["晴天来信", "....00.00/...0110110/...0111110/....01110/.....010/0000000000000/04....0....40/0.44.....44.0/0...44.44...0/0....444....0/0..44...44..0/044.......440/0000000000000"],
    ["夜航星", "......0/.....020/.....020/....02220/0000222220000/0222222222220/.02202220220/..022222220/...0221220/..022222220/..022000220/.0200...0020/.00.......00"],
    ["猫窝冠军", "..0....0....0/..020.020.020/..02222222220/...000000000/.00.........00/.0.000000000.0/.0...........0/0..0.......0..0/0..0...1...0..0/0.11..0.0..11.0/.0...........0/..00000000000"],
    ["软盘精灵", "000000000000/044......0440/044....0.0440/044....0.0440/0440000000440/0444444444440/0400000000040/040.......040/040.0...0.040/0401..0..1040/040.......040/0000000000000"],
  ].map(([name, drawing]) => {
    const rows = drawing.split("/");
    const x = Math.floor((24-Math.max(...rows.map(row=>row.length)))/2);
    const y = Math.floor((16-rows.length)/2);
    const pixels = new Uint8Array(384).fill(5);
    rows.forEach((row,j)=>[...row].forEach((c,i)=>{
      if (c !== ".") pixels[(j+y)*24+x+i] = Number(c);
    }));
    return { name, pixels };
  });
  const key = "bianco.classic.stamps.v1";
  const owned = new Set();
  let persistent = true;
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(saved)) for (const i of saved) {
      if (Number.isInteger(i) && sprites[i]) owned.add(i);
    }
  } catch { persistent = false }
  const palette = stampColors();
  let box, last, spinTimer, pairTimer;
  const q = s => box.querySelector(s);
  const stillInDrum = () => [0,1,2,3,4,5].filter(i=>!owned.has(i));
  function gift(i) {
    if (!owned.has(i)) {
      owned.add(i);
      try { localStorage.setItem(key,JSON.stringify([...owned])) }
      catch { persistent = false }
    }
    if (box?.isConnected) updateAlbum();
  }
  function art(i) {
    const c = document.createElement("canvas");
    c.width=24; c.height=16;
    c.setAttribute("aria-hidden","true");
    const ctx=c.getContext("2d");
    sprites[i].pixels.forEach((color,k)=>{
      if (palette[color]) {
        ctx.fillStyle=palette[color];
        ctx.fillRect(k%24,Math.floor(k/24),1,1);
      }
    });
    return c;
  }
  function stamp(i) {
    const el = document.createElement("button");
    el.className="toy-stamp";
    el.append(art(i),sprites[i].name);
    el.setAttribute("aria-label","在画板打开"+sprites[i].name);
    el.onclick=()=>edit(sprites[i].pixels);
    return el;
  }
  function updateAlbum() {
    q("[data-count]").textContent = owned.size + "/8";
    const album=q(".toy-album");
    album.replaceChildren();
    sprites.forEach((sprite,i)=>{
      if (owned.has(i)) album.append(stamp(i));
      else {
        const hole=document.createElement("div");
        hole.className="toy-missing";
        hole.textContent=i===6?"翻牌奖励":i===7?"隐藏款":"？";
        album.append(hole);
      }
    });
    const hint = !owned.has(6) ? "配齐六对，猫咪会送你一枚特别款。" :
      !owned.has(7) ? "听说机身右下角，有一张被遗忘的软盘。" :
      owned.size===8 ? "八枚都到齐了！" : "剩下的邮票藏在扭蛋机里。";
    q("[data-album-hint]").textContent=hint+" 点亮的邮票可以拿去画板改画。"+(persistent?"":" 此次收集只在当前页面保留。");
    const left=stillInDrum().length;
    q("[data-stock]").textContent=left ? "还差 "+left+" 枚集齐常规款" : "常规款已集齐";
  }
  function show(id) {
    for(const btn of box.querySelectorAll("[data-tab]")) btn.setAttribute("aria-pressed",String(btn.dataset.tab===id));
    for(const panel of box.querySelectorAll("[data-panel]")) panel.hidden=panel.dataset.panel!==id;
    box.closest(".bc-page").scrollTop=0;
  }
  function displayPrize(i) {
    const el=q(".toy-result");
    el.replaceChildren(stamp(i));
    const btn=document.createElement("button");
    btn.className="toy-edit";btn.textContent="拿去画板 →";
    btn.onclick=()=>edit(sprites[i].pixels);
    el.append(btn);
    q("[data-spin]").textContent="再转一颗";
  }
  function spin() {
    if (spinTimer) return;
    const pool=stillInDrum();
    if (!pool.length) for(let i=0;i<6;i++) if(i!==last) pool.push(i);
    const i=pool[Math.floor(Math.random()*pool.length)];
    const machine=q(".toy-machine");
    machine.classList.add("is-turning");
    q(".toy-result").textContent="咔哒……";
    spinTimer=setTimeout(()=>{
      spinTimer=null;
      if (!machine.isConnected) return;
      machine.classList.remove("is-turning");
      last=i;
      gift(i);
      displayPrize(i);
    },reduced.matches ? 0 : 490);
  }
  function resetPairs() {
    clearTimeout(pairTimer);
    const grid=q(".toy-cards"), status=q("[data-pair-score]"), prize=q(".toy-prize");
    grid.replaceChildren();
    let first=null, locked=false, matches=0, moves=0;
    const deck=[0,1,2,3,4,5,0,1,2,3,4,5];
    for(let k=deck.length-1;k>0;k--) {
      const j=Math.floor(Math.random()*(k+1));
      [deck[j],deck[k]]=[deck[k],deck[j]];
    }
    function score() {
      status.textContent = "配对 "+matches+"/6　·　"+moves+" 次";
    }
    score();
    prize.textContent="找出相同的两张牌，配齐六对有惊喜。";
    deck.forEach((i,n)=>{
      const card=document.createElement("button");
      const back=document.createElementNS("http://www.w3.org/2000/svg","svg");
      const face=art(i);
      const icon=document.createElementNS(back.namespaceURI,"use");
      icon.setAttribute("href","#bc-mini");
      back.append(icon);
      card.append(back,face);
      function flip(on) {
        back.style.display=on?"none":"block";
        face.hidden=!on;
        card.setAttribute("aria-label","第 "+(n+1)+" 张，"+(on?sprites[i].name:"未翻开"));
        card.toggleAttribute("data-up",on);
      }
      flip(false);
      card.onclick=()=>{
        if(locked || card.hasAttribute("data-up")) return;
        flip(true);
        if (!first) {first={i,flip,card};return}
        moves++;
        const other=first;first=null;
        if(other.i===i) {
          other.card.disabled=card.disabled=true;
          matches++;
          if (matches===6) {
            gift(6);
            const open=document.createElement("button");
            open.className="bc-action";open.textContent="领取「猫窝冠军」 →";
            open.onclick=()=>edit(sprites[6].pixels);
            prize.replaceChildren("全对了！ ",open);
          }
        } else {
          locked=true;
          pairTimer=setTimeout(()=>{other.flip(false);flip(false);locked=false},720);
        }
        score();
      };
      grid.append(card);
    });
  }
  return {
    mount(win) {
      clearTimeout(spinTimer);spinTimer=null;
      box=win.querySelector(".bc-toys");
      for (const btn of box.querySelectorAll("[data-tab]")) btn.onclick=()=>show(btn.dataset.tab);
      q("[data-spin]").onclick=q(".toy-machine").onclick=spin;
      q("[data-reset]").onclick=resetPairs;
      if (last===undefined) {
        const el=q(".toy-result");
        el.innerHTML="<strong>猫爪扭蛋机</strong><span>转一下，看看猫咪<br>给你藏了哪枚邮票。</span>";
      } else displayPrize(last);
      resetPairs();updateAlbum();
    },
    show,
    findDisk(win) {
      gift(7);
      const result=win.querySelector(".bc-found");
      const text=document.createElement("p");
      text.textContent="咔哒！软驱里住着一只软盘精灵。";
      const open=document.createElement("button");
      open.className="bc-action";open.dataset.cmd="album";open.textContent="打开集邮册 →";
      result.append(text,stamp(7),open);
    }
  };
}
