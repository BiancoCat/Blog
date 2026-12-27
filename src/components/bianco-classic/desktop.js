// Loaded in the preview's head so Swup can register the element on entry.
if (!customElements.get("bianco-classic")) {
  customElements.define("bianco-classic", class extends HTMLElement {
    connectedCallback() {
      this.lifecycle = new AbortController();
      const { signal } = this.lifecycle;
      const listen = (target, type, fn) => target.addEventListener(type, fn, { signal });
      const q = selector => this.querySelector(selector);
      const dialog = q("dialog");
      const screen = q(".bc-crt");
      const os = q(".bc-os");
      const boot = q(".bc-boot");
      const sleep = q(".bc-sleep");
      const area = q(".bc-windows");
      const pop = q(".bc-pop");
      const compact = matchMedia("(max-width:740px),(max-height:600px)");
      const reduced = matchMedia("(prefers-reduced-motion:reduce)");
      const icons = [...q(".bc-os-icons").children];
      const docs = new Map([...this.querySelectorAll("template[data-doc]")].map(t => [t.dataset.doc,t]));
      const toys = makeToys(reduced, pixels => { openWindow("paint"); drawing.load(pixels); });
      const stack = [];
      const topWindow = () => stack.at(-1);
      let idle, bootTimer, drag, level = 0, menuButton, animation;
      let emptied = false, pats = 0, bootTarget = "me";
      let drawing;

      function tick() {
        const now = new Date();
        const time = [now.getHours(),now.getMinutes()].map(n => String(n).padStart(2,"0")).join(":");
        for (const clock of this.querySelectorAll(".bc-time")) {
          clock.textContent = time;
          clock.dateTime = time;
        }
        // Same local calendar day and start date as Footer.astro.
        const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
        const days = q("[data-days]");
        if (days) days.textContent = Math.floor((today-Date.UTC(2025,2,26))/86400000).toLocaleString("zh-CN");
      }
      const update = tick.bind(this);
      update();
      const clock = setInterval(update, 10000);
      function activity() {
        clearTimeout(idle);
        if (dialog.open && sleep.hidden && boot.hidden) idle = setTimeout(doze, 60000);
      }
      function hideMenu() {
        pop.hidden = true;
        menuButton?.setAttribute("aria-expanded","false");
        menuButton = null;
      }
      function doze() {
        if (!dialog.open) return;
        hideMenu();
        drag = null;
        clearTimeout(idle);
        os.inert = true;
        sleep.hidden = false;
        sleep.focus({preventScroll:true});
      }
      function wake() {
        sleep.hidden = true;
        os.inert = false;
        (topWindow()?.querySelector(".bc-page") || icons[0]).focus({preventScroll:true});
        activity();
      }
      function place(win, left, top) {
        win.style.left = Math.max(0,Math.min(left,area.clientWidth-win.offsetWidth-5))+"px";
        win.style.top = Math.max(0,Math.min(top,area.clientHeight-win.offsetHeight-5))+"px";
      }
      function raise(win) {
        if (win && win !== topWindow()) {
          const i = stack.indexOf(win);
          if (i >= 0) stack.splice(i,1);
          stack.push(win);
          win.style.zIndex = ++level;
        }
        for (const pane of stack) pane.toggleAttribute("data-front", pane===win);
        for (const icon of icons) icon.setAttribute("aria-pressed",String(icon.dataset.open===win?.dataset.id));
      }
      function closeWindow(win) {
        if (!win) return;
        stack.splice(stack.indexOf(win),1);
        win.remove();
        raise(topWindow());
        (topWindow()?.querySelector(".bc-page") || icons.find(b=>b.dataset.open===win.dataset.id) || icons[0]).focus({preventScroll:true});
      }
      function zoom(win) {
        if (!win) return;
        const expanded = win.toggleAttribute("data-zoom");
        win.querySelector("[data-cmd=zoom]").setAttribute("aria-label", expanded ? "还原窗口" : "放大窗口");
        if (!expanded) place(win,win.offsetLeft,win.offsetTop);
      }
      function trash() {
        q("[data-scraps]").hidden = emptied;
        q("[data-box]").hidden = !emptied;
      }
      function openWindow(id) {
        const doc = docs.get(id);
        if (!doc) return;
        let win = stack.find(w => w.dataset.id === id);
        if (!win) {
          win = q("#bc-frame").content.firstElementChild.cloneNode(true);
          win.dataset.id = id;
          win.setAttribute("aria-label",doc.dataset.title);
          win.querySelector(".bc-bar").dataset.drag = "";
          win.querySelector(".bc-bar b").textContent = doc.dataset.title;
          win.querySelector(".bc-page").append(doc.content.cloneNode(true));
          area.append(win);
          const offset = (stack.length%5)*22;
          raise(win);
          if (id === "paint") {
            drawing ??= makeStamp();
            drawing.mount(win);
          }
          if (id === "toys") toys.mount(win);
          if (id === "secret") toys.findDisk(win);
          if (id === "trash") trash();
          if (id === "system") update();
          const middle = (area.clientWidth-win.offsetWidth)/2;
          place(win, middle + offset + Math.min(55,area.clientWidth*.04),
            (area.clientHeight-win.offsetHeight)*.43 + offset);
          if (!reduced.matches) win.animate([{opacity:0,transform:"scale(.96)"},{opacity:1,transform:"none"}],{duration:135});
        } else raise(win);
        win.querySelector(".bc-page").focus({preventScroll:true});
      }
      function finishBoot() {
        if (boot.hidden || !dialog.open) return;
        animation?.finish();
        clearTimeout(bootTimer);
        boot.hidden = true;
        os.inert = false;
        openWindow(bootTarget);
        activity();
      }
      function start(id) {
        const first = !dialog.open;
        if (first) dialog.showModal();
        bootTarget = id;
        hideMenu();
        clearTimeout(idle);
        os.inert = true;
        boot.hidden = false;
        boot.focus({preventScroll:true});
        if (reduced.matches) return finishBoot();
        if (first) {
          const r = screen.getBoundingClientRect();
          const start = "translate("+r.x+"px,"+r.y+"px) scale("+r.width/dialog.clientWidth+","+r.height/dialog.clientHeight+")";
          animation = dialog.animate([{transform:start,borderRadius:"5%"},{transform:"none",borderRadius:0}],
            {duration:365,easing:"cubic-bezier(.24,.79,.2,1)"});
        }
        bootTimer = setTimeout(finishBoot,880);
      }
      function exit() {
        hideMenu();
        animation?.cancel();
        clearTimeout(idle);
        clearTimeout(bootTimer);
        drag = null;
        boot.hidden = sleep.hidden = true;
        os.inert = false;
        if (dialog.open) dialog.close();
      }
      function cycle(key, values) {
        const index = values.indexOf(dialog.dataset[key] || values[0]);
        dialog.dataset[key] = values[(index+1)%values.length];
      }
      function menu(btn) {
        const last = menuButton;
        hideMenu();
        if (last===btn) return;
        const groups = {
          file: [...icons.map(i=>[i.dataset.open,i.textContent.trim()]),["secret","读取软盘"],["close","关闭窗口"]],
          view: [["zoom",topWindow()?.hasAttribute("data-zoom")?"还原窗口":"放大窗口"],["pattern","更换桌布"],["scheme","切换屏幕色调"]],
          special: [["system","关于本机"],["spin","猫爪扭蛋机"],["pairs","猫窝翻翻乐"],["album","我的集邮册"],["paint","像素邮票工坊"],["sleep","让猫打个盹"],["restart","重新启动"],["exit","退出桌面"]]
        };
        pop.replaceChildren();
        for (const [id,label] of groups[btn.dataset.menu]) {
          if (!stack.length && ["close","zoom"].includes(id)) continue;
          const item = document.createElement("button");
          item.dataset[docs.has(id)?"open":"cmd"] = id;
          item.textContent = label;
          pop.append(item);
        }
        menuButton = btn;
        btn.setAttribute("aria-expanded","true");
        pop.hidden = false;
        pop.style.left = Math.max(2,Math.min(btn.offsetLeft,dialog.clientWidth-pop.offsetWidth-5))+"px";
      }
      const actions = {
        exit, wake, skip:finishBoot, sleep:doze,
        close:()=>closeWindow(topWindow()), zoom:()=>zoom(topWindow()),
        pattern:()=>cycle("pattern",["check","dots","plain"]),
        scheme:()=>cycle("scheme",["classic","mint","rose"]),
        restart:()=>{
          area.replaceChildren(); stack.length=0; level=0; pats=0;
          delete dialog.dataset.scheme; delete dialog.dataset.pattern;
          start("me");
        },
        spin:()=>{openWindow("toys"); toys.show("spin")},
        pairs:()=>{openWindow("toys"); toys.show("pairs")},
        album:()=>{openWindow("toys"); toys.show("album")},
        pet:()=>{
          pats++;
          const purr = q("[data-purr]");
          if (pats%3) purr.textContent = pats%3===1?"喵？":"呼噜，呼噜……";
          else {
            cycle("scheme",["classic","mint","rose"]);
            purr.textContent = "猫踩到了显示器的调色键。";
          }
        },
        empty:()=>{emptied=true;trash()},
        restore:()=>{emptied=false;trash()},
        undo:()=>drawing.undo(), clear:()=>drawing.clear(), save:()=>drawing.save()
      };
      listen(this,"click",e=>{
        const b = e.target.closest("button");
        if (!b) return hideMenu();
        if (b.dataset.menu) return menu(b);
        hideMenu();
        if (b.dataset.start) {
          const shortcut = b.classList.contains("bc-enter") && e.detail && [...screen.querySelectorAll("[data-shortcut]")].find(node => {
            const box = node.getBoundingClientRect();
            return e.clientX>=box.left && e.clientX<=box.right && e.clientY>=box.top && e.clientY<=box.bottom;
          });
          start(shortcut?.dataset?.shortcut || b.dataset.start);
        }
        else if (b.dataset.open) openWindow(b.dataset.open);
        else if (b.dataset.cmd) actions[b.dataset.cmd]?.();
      });
      listen(dialog,"cancel",e=>{
        e.preventDefault();
        if (!sleep.hidden) wake();
        else if (!boot.hidden) finishBoot();
        else if (!pop.hidden) hideMenu();
        else exit();
      });
      listen(dialog,"keydown",e=>{
        if (!sleep.hidden && e.key !== "Escape") {e.preventDefault();wake();return}
        if (e.key==="ArrowDown" && e.target.dataset.menu) {
          e.preventDefault();
          if (e.target!==menuButton) menu(e.target);
          pop.firstElementChild?.focus();
        }
      });
      listen(area,"focusin",e=>{const win=e.target.closest(".bc-window"); if(win) raise(win)});
      listen(area,"dblclick",e=>{if(e.target.closest(".bc-bar")&&!e.target.closest("button")) zoom(topWindow())});
      listen(area,"pointerdown",e=>{
        const win = e.target.closest(".bc-window");
        if (!win) return;
        raise(win);
        if (compact.matches || e.button!==0 || win.hasAttribute("data-zoom") || !e.target.closest(".bc-bar") || e.target.closest("button")) return;
        drag = {win, id:e.pointerId, x:e.clientX-win.offsetLeft, y:e.clientY-win.offsetTop};
        area.setPointerCapture(e.pointerId);
      });
      listen(area,"pointermove",e=>{
        if (drag?.id === e.pointerId) place(drag.win,e.clientX-drag.x,e.clientY-drag.y);
      });
      listen(area,"lostpointercapture",e=>{if (drag?.id===e.pointerId) drag=null});
      const resize = new ResizeObserver(()=>{
        if (dialog.open && !compact.matches) for (const win of stack) {
          if (!win.hasAttribute("data-zoom")) place(win,win.offsetLeft,win.offsetTop);
        }
      });
      resize.observe(area);
      for (const type of ["pointerdown","pointermove","keydown","wheel","scroll"]) listen(dialog,type,activity);
      signal.addEventListener("abort",()=>{
        clearInterval(clock); resize.disconnect(); exit();
      });
    }
    disconnectedCallback() {
      this.lifecycle?.abort();
    }
  });
}

// A small, local-only 24 × 16 pixel stamp editor.
function makeStamp() {
  const colors = stampColors();
  const pixels = new Uint8Array(24*16).fill(5);
  const history = [];
  let ink=0, canvas, ctx, cursor=0, pointer=null;
  const initial = ["100000000001","110000000011","101111111101","100000000001","100100001001","100100001001","120001100021","100010010001","011111111110"];
  initial.forEach((row,y)=>[...row].forEach((v,x)=>{if(+v) pixels[(y+4)*24+x+6]=+v-1}));
  function redraw() {
    ctx.clearRect(0,0,24,16);
    pixels.forEach((v,i)=>{
      if (colors[v]) {
        ctx.fillStyle=colors[v];ctx.fillRect(i%24,Math.floor(i/24),1,1);
      }
    });
    if (canvas.matches(":focus-visible")) {
      ctx.fillStyle=colors[pixels[cursor]===4?1:4];ctx.fillRect(cursor%24,Math.floor(cursor/24),1,1);
    }
    canvas.closest(".bc-page").querySelector("[data-cmd=undo]").disabled = !history.length;
  }
  function record() {
    history.push(pixels.slice());
    if (history.length>48) history.shift();
  }
  function draw(e) {
    const r=canvas.getBoundingClientRect();
    const x=Math.floor((e.clientX-r.x)*24/r.width),y=Math.floor((e.clientY-r.y)*16/r.height);
    if (x<0||x>=24||y<0||y>=16) return;
    const dx=x-cursor%24,dy=y-Math.floor(cursor/24);
    const steps=Math.max(1,Math.abs(dx),Math.abs(dy));
    for(let s=0;s<steps;s++) pixels[Math.round(y-dy*s/steps)*24+Math.round(x-dx*s/steps)]=ink;
    cursor=y*24+x;redraw();
  }
  return {
    mount(win) {
      canvas=win.querySelector("canvas");
      ctx=canvas.getContext("2d");pointer=null;
      const buttons=win.querySelectorAll("[data-paint]");
      buttons.forEach((b,i)=>{
        b.firstElementChild.style.background=colors[i]||"#fffaf1";
        b.setAttribute("aria-pressed", String(i===ink));
        b.onclick=()=>{
          ink=i;buttons.forEach(el=>el.setAttribute("aria-pressed",String(el===b)));
        };
      });
      canvas.onpointerdown=e=>{
        if(pointer!==null||e.button!==0) return;
        pointer=e.pointerId;canvas.setPointerCapture(pointer);record();
        const r=canvas.getBoundingClientRect();
        cursor=Math.floor((e.clientY-r.y)*16/r.height)*24+Math.floor((e.clientX-r.x)*24/r.width);
        draw(e);
      };
      canvas.onpointermove=e=>{if(pointer===e.pointerId)draw(e)};
      canvas.onlostpointercapture=()=>{pointer=null};
      canvas.onfocus=canvas.onblur=redraw;
      canvas.onkeydown=e=>{
        const steps={ArrowLeft:-1,ArrowRight:1,ArrowUp:-24,ArrowDown:24};
        if(e.key===" "){record();pixels[cursor]=ink}
        else if(steps[e.key]) cursor=(cursor+steps[e.key]+pixels.length)%pixels.length;
        else return;
        e.preventDefault();redraw();
      };
      redraw();
    },
    load(sprite){record();pixels.set(sprite);redraw();canvas.closest(".bc-page").scrollTop=0},
    undo(){if(history.length)pixels.set(history.pop());redraw()},
    clear(){record();pixels.fill(5);redraw()},
    save(){
      const stamp=document.createElement("canvas");stamp.width=648;stamp.height=516;
      const g=stamp.getContext("2d");
      g.fillStyle="#fff6de";g.fillRect(0,0,648,516);
      g.fillStyle="#312a29";g.fillRect(32,32,584,392);
      g.fillStyle="#fffaf1";g.fillRect(36,36,576,384);
      g.imageSmoothingEnabled=false;
      g.drawImage(canvas,36,36,576,384);
      g.fillStyle="#4c3932";g.font="italic 34px Georgia";g.fillText("Bianco Classic",36,476);
      g.font="bold 22px monospace";g.fillText("CAT POST",500,474);
      g.globalCompositeOperation="destination-out";
      for (let i=0;i<=648;i+=24) for(const [x,y] of [[i,0],[i,516],[0,i],[648,i]]) {
        g.beginPath();g.arc(x,y,7,0,2*Math.PI);g.fill();
      }
      const a=document.createElement("a");a.download="Bianco-Stamp.png";a.href=stamp.toDataURL();a.click();
    }
  };
}
