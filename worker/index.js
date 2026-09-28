export default {
  async fetch(req, env) {
    const url = new URL(req.url);

    // =====================
    // UI
    // =====================
    if (url.pathname === "/") {
      return new Response(html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8"
        }
      });
    }

    // =====================
    // GET TITLE (STABLE FRONTMATTER)
    // =====================
    if (url.pathname === "/api/title") {
      const page = url.searchParams.get("url");

      try {
        const u = new URL(page);

        if (!u.hostname.includes("indexmod.press")) {
          return Response.json({ title: "Untitled" });
        }

        const slug = u.pathname.split("/").filter(Boolean).pop();
        if (!slug) {
          return Response.json({ title: "Untitled" });
        }

        const api = `${u.origin}/_get/${slug}`;
        const res = await fetch(api);

        if (!res.ok) {
          return Response.json({ title: "Untitled" });
        }

        const data = await res.json();
        const content = data?.content || "";

        const block = content.match(/---([\s\S]*?)---/);
        let title = null;

        if (block) {
          const t = block[1].match(/title:\s*([^\r\n]+)/i);
          if (t) title = t[1].trim();
        }

        return Response.json({
          title: title || data?.title || slug || "Untitled"
        });

      } catch {
        return Response.json({ title: "Untitled" });
      }
    }

    // =====================
    // LOAD
    // =====================
    if (url.pathname === "/api/load") {
      const raw = await env.MOSCOW_DB.get("state");
      return Response.json(raw ? JSON.parse(raw) : { cards: [] });
    }

    // =====================
    // SAVE
    // =====================
    if (url.pathname === "/api/save") {
      const data = await req.json();
      await env.MOSCOW_DB.put("state", JSON.stringify(data));
      return Response.json({ ok: true });
    }

    return new Response("not found", { status: 404 });
  }
};

const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Moscow</title>

<style>
:root{
  color-scheme:dark;
  --dot-size:clamp(12px,1.15vw,18px);
  --label-size:clamp(14px,1.65vw,22px);
}

*{
  box-sizing:border-box;
}

html,body{
  margin:0;
  width:100%;
  height:100%;
  overflow:hidden;
  background:#000;
  font-family:Arial,Helvetica,sans-serif;
}

body{
  overscroll-behavior:none;
}

/* Центральный шар — неподвижная система отсчёта всей карты. */
#sphere{
  position:fixed;
  left:50%;
  top:50%;
  width:clamp(112px,22vmin,260px);
  aspect-ratio:1;
  border-radius:50%;
  transform:translate(-50%,-50%);
  z-index:0;
  pointer-events:none;
  background:
    radial-gradient(circle at 31% 25%,rgba(255,255,255,.95) 0 1.5%,rgba(255,255,255,.34) 2%,transparent 12%),
    radial-gradient(circle at 38% 34%,#777 0,#303030 24%,#111 52%,#030303 76%,#000 100%);
  box-shadow:
    inset -2.5vmin -3vmin 5vmin rgba(0,0,0,.85),
    inset 1.2vmin 1vmin 2.8vmin rgba(255,255,255,.13),
    0 0 0 1px rgba(255,255,255,.24),
    0 0 8vmin rgba(255,255,255,.07);
}

#sphere::before,
#sphere::after{
  content:"";
  position:absolute;
  border:1px solid rgba(255,255,255,.34);
  border-radius:50%;
}

#sphere::before{
  inset:17% 7%;
  transform:rotate(-28deg);
}

#sphere::after{
  inset:7% 32%;
  transform:rotate(28deg);
}

#workspace{
  position:fixed;
  inset:0;
  z-index:1;
  touch-action:none;
}

.node{
  position:absolute;
  display:flex;
  align-items:center;
  gap:clamp(7px,1vw,12px);
  max-width:min(64vw,520px);
  transform:translateY(-50%);
  user-select:none;
  -webkit-user-select:none;
}

.node.flip{
  flex-direction:row-reverse;
  transform:translate(-100%,-50%);
}

.dot{
  flex:0 0 auto;
  width:var(--dot-size);
  height:var(--dot-size);
  border-radius:50%;
  background:#fff;
  cursor:grab;
  touch-action:none;
  box-shadow:0 0 18px currentColor;
}

.node.dragging{
  z-index:10;
}

.node.dragging .dot{
  cursor:grabbing;
  transform:scale(1.28);
}

.title{
  min-width:0;
  overflow:hidden;
  color:#fff;
  text-decoration:none;
  text-overflow:ellipsis;
  white-space:nowrap;
  font-size:var(--label-size);
  line-height:1.08;
  text-shadow:0 1px 6px #000,0 0 14px #000;
}

.del{
  flex:0 0 auto;
  color:#fff;
  cursor:pointer;
  opacity:.35;
  font-size:clamp(12px,1.15vw,16px);
  line-height:1;
  padding:8px 2px;
}

.del:hover,
.del:focus-visible{
  opacity:1;
}

@media (max-width:600px){
  .node{
    max-width:76vw;
  }

  .del{
    padding:10px 3px;
  }
}
</style>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='15' fill='black'/%3E%3Ccircle cx='11' cy='13' r='2' fill='white'/%3E%3Ccircle cx='21' cy='13' r='2' fill='white'/%3E%3Crect x='12' y='20' width='8' height='2' rx='1' fill='white'/%3E%3C/svg%3E">
</head>

<body>
<div id="sphere" aria-hidden="true"></div>
<div id="workspace"></div>

<script>
const ws = document.getElementById("workspace");
let nodes = [];
let busy = false;
let savePromise = Promise.resolve();

const colorAnchors = [
  { x:0.5, y:0.5, color:[255,255,255] },
  { x:0,   y:0,   color:[255,59,48] },
  { x:1,   y:0,   color:[45,112,255] },
  { x:1,   y:1,   color:[255,149,0] },
  { x:0,   y:1,   color:[48,209,88] }
];

function clamp(value,min,max){
  return Math.min(max,Math.max(min,value));
}

function normalizedPosition(d){
  if(Number.isFinite(d.nx) && Number.isFinite(d.ny)){
    return {
      x:clamp(d.nx,0.015,0.985),
      y:clamp(d.ny,0.025,0.975)
    };
  }

  // Миграция старых данных, которые были сохранены в пикселях.
  const oldX = Number.isFinite(d.x) ? d.x : innerWidth/2;
  const oldY = Number.isFinite(d.y) ? d.y : innerHeight/2;

  if(oldX >= 0 && oldX <= 1 && oldY >= 0 && oldY <= 1){
    return { x:oldX, y:oldY };
  }

  return {
    x:clamp(oldX/innerWidth,0.015,0.985),
    y:clamp(oldY/innerHeight,0.025,0.975)
  };
}

function colorAt(x,y){
  let total = 0;
  const channels = [0,0,0];

  for(const anchor of colorAnchors){
    const distance = Math.hypot(x-anchor.x,y-anchor.y);
    const weight = 1/Math.pow(distance+0.065,3.35);
    total += weight;
    channels[0] += anchor.color[0]*weight;
    channels[1] += anchor.color[1]*weight;
    channels[2] += anchor.color[2]*weight;
  }

  return "rgb(" + channels.map(value=>Math.round(value/total)).join(",") + ")";
}

// =====================
// PASTE
// =====================
document.addEventListener("paste", async (e) => {
  const text = e.clipboardData.getData("text");

  if (!text.startsWith("http")) return;
  if (busy) return;

  busy = true;

  try {
    const r = await fetch("/api/title?url=" + encodeURIComponent(text));
    const meta = await r.json();

    const node = createNode({
      id: crypto.randomUUID(),
      title: meta.title || "Untitled",
      link: text,
      nx: 0.5,
      ny: 0.5
    });

    ws.appendChild(node.el);
    nodes.push(node);
    save();

  } finally {
    busy = false;
  }
});

// =====================
// NODE
// =====================
function createNode(d){
  const el = document.createElement("div");
  el.className = "node";

  const dot = document.createElement("div");
  dot.className = "dot";

  const a = document.createElement("a");
  a.className = "title";
  a.href = d.link;
  a.target = "_blank";
  a.textContent = d.title;

  const del = document.createElement("span");
  del.className = "del";
  del.textContent = "✖";

  el.appendChild(dot);
  el.appendChild(a);
  el.appendChild(del);

  const position = normalizedPosition(d);

  function render(){
    el.style.left = (position.x*innerWidth)+"px";
    el.style.top = (position.y*innerHeight)+"px";
    el.classList.toggle("flip",position.x>0.62);

    const color = colorAt(position.x,position.y);
    dot.style.backgroundColor = color;
    dot.style.color = color;
  }

  function moveTo(clientX,clientY,offsetX,offsetY){
    position.x = clamp((clientX-offsetX)/innerWidth,0.015,0.985);
    position.y = clamp((clientY-offsetY)/innerHeight,0.025,0.975);
    render();
  }

  del.onclick = () => {
    el.remove();
    nodes = nodes.filter(n => n.id !== d.id);
    save();
  };

  let drag = false;
  let offsetX = 0;
  let offsetY = 0;

  dot.addEventListener("pointerdown",e=>{
    e.preventDefault();
    drag = true;
    offsetX = e.clientX-position.x*innerWidth;
    offsetY = e.clientY-position.y*innerHeight;
    el.classList.add("dragging");
    dot.setPointerCapture(e.pointerId);
  });

  dot.addEventListener("pointermove",e=>{
    if(!drag) return;
    moveTo(e.clientX,e.clientY,offsetX,offsetY);
  });

  function finishDrag(e){
    if(!drag) return;
    drag = false;
    el.classList.remove("dragging");
    if(dot.hasPointerCapture(e.pointerId)){
      dot.releasePointerCapture(e.pointerId);
    }
    save();
  }

  dot.addEventListener("pointerup",finishDrag);
  dot.addEventListener("pointercancel",finishDrag);

  render();

  return {
    id:d.id,
    el,
    render,
    get:()=>({
      id:d.id,
      title:d.title,
      link:d.link,
      nx:Number(position.x.toFixed(6)),
      ny:Number(position.y.toFixed(6))
    })
  };
}

// =====================
// SAVE / LOAD
// =====================
async function save(){
  const body = JSON.stringify({ cards:nodes.map(n=>n.get()) });

  savePromise = savePromise
    .catch(()=>{})
    .then(()=>fetch("/api/save",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body
    }));

  return savePromise;
}

async function load(){
  const r = await fetch("/api/load");
  const d = await r.json();

  for(const i of (d.cards||[])){
    const n = createNode(i);
    ws.appendChild(n.el);
    nodes.push(n);
  }
}

window.addEventListener("resize",()=>{
  for(const node of nodes) node.render();
});

load();
</script>

</body>
</html>`;
