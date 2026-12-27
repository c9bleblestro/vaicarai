// Shared drawing primitives. Each card owns its canvas and its clip region.
export const mint='#16f8c3';
export const hex=(value,fallback)=>/^#[0-9a-f]{6}$/i.test(value)?value:fallback;
const channels=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));
export function mix(c,d,f){
  const b=channels(d);
  return '#'+channels(c).map((v,i)=>Math.round(v*(1-f)+b[i]*f).toString(16).padStart(2,'0')).join('');
}
function luminance(c){
  const rgb=channels(c).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
}
export function palette(panel,accent=mint){
  const dark=luminance(panel)<.18;
  const ink=dark?'#ffffff':'#06090e';
  function contrast(c,min){
    for(let n=0;n<=10;n++){
      const tone=mix(c,ink,n/10);
      const a=luminance(tone)+.05,b=luminance(panel)+.05;
      if(Math.max(a/b,b/a)>=min)return tone;
    }
    return ink;
  }
  return {ink,soft:contrast(mix(panel,ink,.65),4.5),accent:contrast(accent,4.5),border:mix(panel,ink,.14),panel};
}
export function box(ctx,x,y,w,h,r,fill,stroke){
  ctx.beginPath();ctx.roundRect(x,y,w,h,Math.min(w/2,h/2,r));
  if(fill){ctx.fillStyle=fill;ctx.fill();}
  if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.stroke();}
}
export function bar(ctx,x,y,w,h,ratio,p){
  box(ctx,x,y,w,h,h/2,p.border);
  if(ratio>0)box(ctx,x,y,Math.min(1,ratio)*w,h,h/2,p.accent);
}
export function coverImage(ctx,img,x,y,w,h){
  const k=Math.max(w/img.width,h/img.height);
  ctx.drawImage(img,x+(w-img.width*k)/2,y+(h-img.height*k)/2,img.width*k,img.height*k);
}
export function ribbon(ctx,x,y,w,h,accent,base,fade=false){
  ctx.save();ctx.translate(x,y);ctx.scale(w/800,h/200);
  const light=mix(accent,'#ffffff',.77);
  const shadow=mix(base,'#040619',.7);
  const bg=ctx.createLinearGradient(0,0,800,140);
  bg.addColorStop(0,base);bg.addColorStop(.65,mix(shadow,accent,.19));bg.addColorStop(1,shadow);
  ctx.fillStyle=bg;ctx.fillRect(0,0,800,200);
  const haze=ctx.createRadialGradient(540,66,0,540,66,280);
  haze.addColorStop(0,accent+'77');haze.addColorStop(1,accent+'00');
  ctx.fillStyle=haze;ctx.fillRect(0,0,800,200);
  for(let j=0;j<2;j++){
    for(let i=0;i<=108;i++){
      const t=i/108,s=t*2-1;
      const g=ctx.createLinearGradient(60,120,800,20);
      const a=mix(shadow,accent,.6+.38*Math.cos(4*t+j));
      const b=mix(shadow,light,.1+.9*Math.pow(Math.abs(s),4));
      for(const [k,c] of [[0,b],[.21,accent],[.38,shadow],[.57,a],[.7,b],[.78,accent],[.92,shadow],[1,light]])g.addColorStop(k,c);
      ctx.strokeStyle=g;ctx.lineWidth=i%6===0?1.5:.88;
      ctx.globalAlpha=(j?.84:.38)*(i%6===0?1:.74);
      ctx.beginPath();
      if(j){
        ctx.moveTo(-20,170-120*t);
        ctx.bezierCurveTo(180,-28+130*t,310,260-155*t,460,110+22*s);
        ctx.bezierCurveTo(645,-68+100*t,611,80+184*t,830,6+54*t);
      }else{
        ctx.moveTo(-20,48+80*t);
        ctx.bezierCurveTo(130,82+250*t,275,-62+75*t,412,72+30*t);
        ctx.bezierCurveTo(580,208+60*t,672,-60+120*t,826,106+160*t);
      }
      ctx.stroke();
    }
  }
  ctx.globalAlpha=1;
  if(fade){
    const f=ctx.createLinearGradient(0,0,800,0);
    f.addColorStop(0,base);f.addColorStop(.36,base+'fc');f.addColorStop(.68,base+'00');
    ctx.fillStyle=f;ctx.fillRect(0,0,800,200);
  }
  ctx.restore();
}
