'use strict'

// A single particle atlas is shared by WebGL and the software depth renderer.
// All stamps are neutral masks. Each territory supplies its own color and path.
const vaneDomainStamps = (()=>{
  const tile=96,columns=4,rows=2,width=tile*columns,height=tile*rows
  let image
  function pixels(){
    if(image)return image
    const a=image=new Uint8Array(width*height*4)
    const {clamp}=vaneWorldMath
    for(let j=0;j<tile;j++)for(let i=0;i<tile;i++){
      const x=(i+.5)*2/tile-1,y=(j+.5)*2/tile-1,r=Math.hypot(x,y),edge=clamp((1-r)*5)
      const stamp=(n,R,G,B,A)=>{
        const k=((j+Math.floor(n/columns)*tile)*width+(n%columns)*tile+i)*4
        a[k]=Math.round(255*clamp(R));a[k+1]=Math.round(255*clamp(G));a[k+2]=Math.round(255*clamp(B));a[k+3]=Math.round(255*clamp(A))
      }
      stamp(0,1,1,1,edge*Math.exp(-r*r*5.7)) // soft radiance
      stamp(1,1,1,1,clamp(1.35-1.4*r))
      stamp(2,1,1,1,clamp((1-Math.abs(y))*1.45)*clamp(14*(1-Math.abs(x))))
      stamp(3,1,1,1,Math.exp(-y*y*5)*clamp((1-Math.abs(x))*3)*(.12+.83*(x+1)*.5))
      stamp(4,1,1,1,clamp(1-Math.abs(x)-Math.abs(y))) // glint
      stamp(5,1,1,1,edge*Math.exp(-r*r*3.7)) // mist
      stamp(6,1,1,1,clamp(1-Math.abs(y))**2*edge)
      stamp(7,1,1,1,clamp(1-Math.abs(y)*1.4)**2*clamp(1-Math.abs(x))**2)
    }
    return image
  }
  return {pixels,tile,columns,rows,width,height}
})()

// Store projected quads once. The geometry pass has already filled the same
// depth buffer, so buildings, mountains and the far hemisphere occlude light.
function vaneDomainLightPass(gl,shader){
  const atlas=vaneDomainStamps,bytes=atlas.pixels()
  const {tile,width,height,columns}=atlas
  const limit=1400,stride=13,batch=new Float32Array(limit*stride)
  let count=0
  function quad(ax,ay,az,bx,by,bz,hx,hy,frame,color,alpha){
    if(count===limit||alpha<.008)return
    const i=count++*stride
    batch[i]=ax;batch[i+1]=ay;batch[i+2]=az;batch[i+3]=bx;batch[i+4]=by;batch[i+5]=bz
    batch[i+6]=hx;batch[i+7]=hy;batch[i+8]=frame;batch[i+9]=color[0];batch[i+10]=color[1];batch[i+11]=color[2];batch[i+12]=alpha
  }
  function software(image,depth,W,H){
    const sx=image.width/W,sy=image.height/H,p=image.data
    for(let k=0;k<count*stride;k+=stride){
      const ax=batch[k]*sx,ay=batch[k+1]*sy,az=batch[k+2],ux=batch[k+3]*sx-ax,uy=batch[k+4]*sy-ay,uz=batch[k+5]-az
      const hx=batch[k+6]*sx,hy=batch[k+7]*sy,frame=batch[k+8],R=batch[k+9],G=batch[k+10],B=batch[k+11],opacity=batch[k+12]
      const left=Math.max(0,Math.floor(ax+Math.min(0,ux)-Math.abs(hx))),right=Math.min(image.width-1,Math.ceil(ax+Math.max(0,ux)+Math.abs(hx)))
      const top=Math.max(0,Math.floor(ay+Math.min(0,uy)-Math.abs(hy))),bottom=Math.min(image.height-1,Math.ceil(ay+Math.max(0,uy)+Math.abs(hy)))
      const det=ux*hy-uy*hx
      if(Math.abs(det)<.002)continue
      const inv=1/det,base=((frame%columns)+Math.floor(frame/columns)*width)*tile,absorb=frame===5?1:frame===4?.49:0
      for(let y=top;y<=bottom;y++){
        const dy=y-ay
        let s=((left-ax)*hy-dy*hx)*inv,t=(ux*dy-(left-ax)*uy)*inv
        for(let x=left;x<=right;x++,s+=hy*inv,t-=uy*inv){
          if(s<0||s>=1||Math.abs(t)>=1)continue
          const at=x+y*image.width
          if(depth[at]>az+uz*s)continue
          const j=4*(base+Math.floor(s*tile)+Math.floor((t+1)*.5*tile)*width)
          const alpha=bytes[j+3]*opacity/255
          if(alpha<.005)continue
          const q=at*4,m=1-alpha*Math.max(.26,absorb)
          p[q]=p[q]*m+alpha*bytes[j]*R;p[q+1]=p[q+1]*m+alpha*bytes[j+1]*G;p[q+2]=p[q+2]*m+alpha*bytes[j+2]*B
          p[q+3]=p[q+3]+(255-p[q+3])*Math.min(1,alpha)
        }
      }
    }
  }
  let submit
  if(gl){
    const g=gl,program=g.createProgram(),vao=g.createVertexArray(),buffer=g.createBuffer(),texture=g.createTexture()
    const vertex=`#version 300 es
      precision highp float;
      layout(location=0) in vec3 a;
      layout(location=1) in vec3 b;
      layout(location=2) in vec2 side;
      layout(location=3) in float frame;
      layout(location=4) in vec4 tint;
      uniform vec2 resolution;
      out vec2 uv;
      out vec4 color;
      flat out float absorb;
      void main(){
        float s=(gl_VertexID==1||gl_VertexID==3)?1.:0.;
        float t=gl_VertexID>=2?1.:0.;
        vec3 p=mix(a,b,s);
        p.xy+=side*(t*2.-1.);
        vec2 pos=(p.xy/resolution*2.-1.)*vec2(1.,-1.);
        gl_Position=vec4(pos,-p.z*.42/(1.-p.z*.155),1.);
        uv=(vec2(mod(frame,4.),floor(frame*.25))+.006+.988*vec2(s,t))/vec2(4.,2.);
        color=tint;absorb=frame==5.?1.:frame==4.?.49:0.;
      }`
    const fragment=`#version 300 es
      precision highp float;
      uniform sampler2D cloud;
      in vec2 uv;
      in vec4 color;
      flat in float absorb;
      out vec4 outColor;
      void main(){
        vec4 f=texture(cloud,uv)*color;
        outColor=vec4(f.rgb*f.a,max(.26,absorb)*f.a);
      }`
    for(const [type,src] of [[g.VERTEX_SHADER,vertex],[g.FRAGMENT_SHADER,fragment]]){
      const sh=shader(type,src);g.attachShader(program,sh);g.deleteShader(sh)
    }
    g.linkProgram(program);if(!g.getProgramParameter(program,g.LINK_STATUS))throw Error(g.getProgramInfoLog(program))
    const resolution=g.getUniformLocation(program,'resolution'),sampler=g.getUniformLocation(program,'cloud')
    g.bindVertexArray(vao);g.bindBuffer(g.ARRAY_BUFFER,buffer);g.bufferData(g.ARRAY_BUFFER,batch.byteLength,g.DYNAMIC_DRAW)
    for(const [id,offset,n] of [[0,0,3],[1,3,3],[2,6,2],[3,8,1],[4,9,4]]){
      g.enableVertexAttribArray(id);g.vertexAttribPointer(id,n,g.FLOAT,false,stride*4,offset*4);g.vertexAttribDivisor(id,1)
    }
    g.activeTexture(g.TEXTURE3);g.bindTexture(g.TEXTURE_2D,texture)
    g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR)
    g.texImage2D(g.TEXTURE_2D,0,g.RGBA,width,height,0,g.RGBA,g.UNSIGNED_BYTE,bytes)
    submit=(W,H,restore)=>{
      if(!count)return
      g.useProgram(program);g.bindVertexArray(vao);g.bindBuffer(g.ARRAY_BUFFER,buffer)
      g.bufferSubData(g.ARRAY_BUFFER,0,batch,0,count*stride);g.uniform2f(resolution,W,H);g.uniform1i(sampler,3)
      g.depthMask(false);g.enable(g.BLEND)
      g.blendFuncSeparate(g.ONE,g.ONE_MINUS_SRC_ALPHA,g.ONE,g.ONE_MINUS_SRC_ALPHA)
      g.drawArraysInstanced(g.TRIANGLE_STRIP,0,4,count)
      g.disable(g.BLEND);g.depthMask(true);g.useProgram(restore)
    }
  }
  return {quad,clear(){count=0},submit,software,get count(){return count}}
}

// The motion clock belongs to Vane. All geometry is expressed in the local
// tangent frame of a landmark, then projected with the terrain camera.
function createVanePhenomena(districts){
  const {tau,clamp,transformed}=vaneWorldMath,{sin,cos,PI}=Math
  const ice=[.52,.88,1.24],gold=[1.26,.82,.34],white=[1.25,1.26,1.22],mint=[.3,1.22,.79],violet=[.88,.52,1.32]
  const frac=x=>x-Math.floor(x),polar=(r,a,z)=>[r*cos(a),r*sin(a),z]
  let pass,s,clock=0,rate=1,power=.75,ca,sa,boost=0,favorite=0,flow=1
  function project(p){
    const q=transformed(s.camera,...p),h=q[2]-s.datum
    const z=ca*h-sa*q[1]+s.datum,k=s.size/(1-z*.155)
    return [s.cx+k*q[0],s.cy-k*(ca*q[1]+sa*h),z,k*.001]
  }
  function update(state,dt){
    s=state;pass.clear()
    if(s.hidden||s.aura==='off')return
    const linked=s.aura==='auto',held=linked&&s.phase==='429',retry=linked&&s.retry
    const moving=linked&&s.reply,waiting=linked&&s.waiting
    const response=s.active?1-Math.exp(-dt*5):0
    rate+=((held?.18:retry?1.35:moving?1.44*s.cadence:waiting?.63:1)-rate)*response
    power+=((held?.54:retry?1.21:moving?1.12:waiting?.86:.75)-power)*response
    flow+=((retry?-1:1)-flow)*response
    if(s.active){clock+=dt*rate*flow;boost=Math.max(0,boost-dt*.72)}
    ca=cos(s.pitch);sa=sin(s.pitch)
    const front=[]
    for(const city of districts){
      const q=project(city.point(0,0,city.lift)),x=q[0]-s.W/2,y=q[1]-s.H/2
      if(q[2]<.28||Math.abs(x)>s.W/2+q[3]*110||Math.abs(y)>s.H/2+q[3]*110)continue
      const distance=Math.hypot(x,y)/Math.max(.01,q[3]);front.push({city,q,distance})
    }
    front.sort((a,b)=>Number(b.city.id===s.site)-Number(a.city.id===s.site)||a.distance-b.distance)
    for(const [i,entry] of front.entries()){
      const {city,q,distance}=entry
      const detailed=s.zoom>=2.6&&i<(s.fast?2:4)&&distance<Math.max(248,480/s.zoom*3)
      const gain=(s.board?.68:1)*(power+(favorite===city.no?boost*.45:0))
      const t=clock+city.no*1.618
      const tint=city.rgb.map((v,j)=>held?v*.58+gold[j]*.42:retry?v*.59+ice[j]*.41:v)
      if(!detailed){
        const r=Math.max(2.5,q[3]*16),k=.47+.23*sin(t*1.3)
        dot(q,r*1.9,tint,gain*k*.59);dot(q,r*.36,tint,gain*k,1);continue
      }
      drawDomain(city,t,tint,gain,q[3])
    }
  }
  function dot(q,r,c,a,stamp=0,aspect=1){
    if(q[2]>.04)pass.quad(q[0]-r,q[1],q[2],q[0]+r,q[1],q[2],0,r*aspect,stamp,c,a)
  }
  function drawDomain(city,t,ink,gain,unit){
    const world=p=>project(city.point(...p))
    function glow(p,r,c=ink,a=.65,k=0,aspect=1){dot(world(p),Math.max(.7,r*unit),c,a*gain,k,aspect)}
    function star(p,r=2,c=ink,a=1){glow(p,r*4,c,.45*a);glow(p,r,c,a,1);glow(p,r*.5,white,a,1)}
    function line(x,y,w=.65,c=ink,a=.8,soft=false){
      const A=world(x),B=world(y),dx=B[0]-A[0],dy=B[1]-A[1],len=Math.hypot(dx,dy)
      if(len<.04)return
      const k=Math.max(.48,w*unit)/len
      pass.quad(...A.slice(0,3),...B.slice(0,3),-dy*k,dx*k,soft?6:2,c,a*gain)
    }
    function curve(fn,n,w,c,a){
      let p=fn(0)
      for(let i=1;i<=n;i++){const q=fn(i/n);line(p,q,w,c,a);p=q}
    }
    function loop(x,y,z,r,tilt=0,c=ink,a=.64,az=0){
      const path=f=>{const b=f*tau,u=r*cos(b),v=r*sin(b)*cos(tilt);return [x+u*cos(az)-v*sin(az),y+v*cos(az)+u*sin(az),z+r*sin(b)*sin(tilt)]}
      curve(path,s.fast?24:48,.57,c,a);return path
    }
    function lights(n,fn){for(let i=0;i<n;i++)fn(i,i/n,i*tau/n)}
    const mid=PI/2
    switch(city.no){
      case 1:
        lights(78,(i,f)=>{
          const x=f*192-96,y=6+30*sin(f*6+t*.46),z=78+14*sin(8*f+t)
          const h=37+19*cos(16*f+t*.8),c=i<38?mint:ice
          line([x,y,z],[x-7,y+3,z+h],2.4,c,.55*sin(f*PI),true)
          glow([x,y,z+8],15,c,.048)
        });break
      case 2:{
        const x=0,y=-38,z=54,r=20,angle=t*.7+sin(t*1.2)*1.45
        lights(12,(i,f,a)=>line([x+cos(a)*r*.8,y,z+sin(a)*r*.8],[x+cos(a)*r,y,z+sin(a)*r],.75,gold))
        for(const b of [angle,angle*.14+1.4])line([x,y,z],[r*.91*cos(b),y,z+r*.91*sin(b)],.81,ink,1)
        star([0,y,z]);break
      }
      case 3:
        lights(4,(i,f,a)=>{
          const path=q=>polar(58*Math.pow(1-q,.85),a+PI/4+q*1.52,86+18*sin(q*PI)+q*12)
          curve(path,18,.57,ink,.69);star(path(frac(t*.34+f)),2.6,white)
        });glow([0,0,98],19,ink,.42);break
      case 4:{
        const a=t*.53
        glow([0,3,66],38,gold,.72-.42*cos(a));glow([0,2,66],17,gold,.91,1)
        const x=38*sin(a);glow([x,-2,66],17,[.03,.06,.1],1.2,5);loop(x,-3,66,13,mid,ice,.89);break
      }
      case 5:
        lights(6,(j,f)=>lights(10,(i,g,a)=>{
          a+=j%2*.31;const b=f*1.35,r=54*cos(b),p=polar(r,a,16+54*sin(b))
          const k=.1+.9*frac(f-.23*t)
          curve(q=>[p[0]+8*cos(q*tau)*sin(a)+7*sin(q*tau)*cos(a)*sin(b),p[1]-8*cos(q*tau)*cos(a)+7*sin(q*tau)*sin(a)*sin(b),p[2]-8*sin(q*tau)*cos(b)],6,.68,ink,k)
          if(k>.83)glow(p,15,ink,.34)
        }));break
      case 6:
        lights(12,(i,f,a)=>{a+=t*.94;line([25,-7,54],[25+20*cos(a),-7,54+20*sin(a)],1.28,i%2?gold:white)})
        lights(15,(i,f)=>glow([f*154-77,-37,13],5,gold,frac(f-t*.28)));break
      case 7:
        lights(8,(i,f,a)=>{
          const web=(b,r)=>polar(61*r,b,57+(21+13*sin(b))*r)
          line(web(a,0),web(a,1),.54,white,.75)
          for(let j=1;j<6;j++)line(web(a,j/6),web(a+PI/4,j/6),.46,ink,.15+.79*frac(t*.27-j/6))
          star(web(a,frac(t*.4+f)),1.25)
        });break
      case 8:
        lights(15,(i,f)=>{const x=29*cos(t*.75+f*PI),y=-19-f*4;line([x,y,12],[x,y,89],.66,ink,.5)})
        line([-49,-26,12],[49,-26,12],1.4,ice,.55+.4*cos(1.5*t));break
      case 9:{
        const dial=loop(0,-21,63,12,mid,gold),phase=t*.115,arm=dial(phase)
        line([0,-21,63],arm,.78,gold);star(arm,1.8,white)
        const ecliptic=loop(0,0,87,32,.6,gold,.75,t*.14)
        star(ecliptic(-phase*.6),2.9,gold)
        lights(12,(i,f)=>{
          const p=dial(f),pulse=Math.pow(.5+.5*cos(tau*(phase-f)),65)
          glow(p,1.4,gold,1,1)
          const window=[(i%3-1)*9,-23,20+Math.floor(i/3)*8]
          glow(window,8,gold,pulse);glow(window,2,gold,pulse,1,1.6)
        });break
      }
      case 10:
        lights(64,(i,f)=>{
          const q=frac(f+t*.17),a=2.4*i,r=48-9*q+4*cos(a*6+q*2)
          const p=polar(r,a,-3+q*64);line(p,[p[0]+.5,p[1],p[2]+7],.75,ice,.62);glow(p,6,ice,.26)
        });glow([0,-13,11],64,mint,.38);break
      case 11:{
        const path=q=>polar(43-27*q,t*1.3+tau*q*2.6,13+99*q)
        curve(path,96,.9,gold,.61);lights(24,(i,f)=>star(path(frac(t*.23+f*.23)),2.4-f*1.8,mint));break
      }
      case 12:
        glow([0,0,90],32,gold,.61)
        lights(44,(i,f,a)=>{a+=.18*t;const r=22+6*sin(t*1.5+7*a);line([11*cos(a),0,90+11*sin(a)],[r*cos(a),0,90+r*sin(a)],1.2,gold,.79,true)});break
      case 13:
        lights(2,(i,f,a)=>lights(55,(j,g)=>{
          const b=t*2+g*25+a,r=3+14*g;glow([52*cos(a)+r*cos(b)+8*sin(t+g),r*sin(b)-25,12+62*g],6+4*g,gold,.27*(1-g*.5),5)
        }));break
      case 14:
        for(const [x,y,h,b] of [[-46,0,91,0],[46,0,91,1],[0,37,117,2]]){
          const k=.12+.88*Math.pow((1+sin(t*2-b*tau/3))*.5,4)
          glow([x,y,h+41],37,ice,.45,5,.45);glow([x,y,h],19,ice,k)
          curve(q=>[x+sin(17*q+Math.floor(t*5))*6*sin(q*PI),y+4*sin(q*13),h+11+34*q],12,.86,ice,k)
          star([x,-6+y,18+frac(-t*.54+b/3)*(h-14)],2.6,white,k)
        }break
      case 15:
        lights(6,(i,f)=>curve(q=>[(51+4*f)*cos(q*PI),-20,58+(37+13*f)*sin(q*PI)],40,.95,[ice,mint,gold,violet,ink,white][i],.52+.22*sin(t+f*2)))
        glow([0,-19,64],43,ice,.17,5);break
      case 16:
        for(const y of [-17,28])for(let i=-2;i<2;i++){
          const h=j=>74+23*cos(2*j+y),path=q=>[(i+q)*33,y,h(i)*(1-q)+h(i+1)*q-11*sin(q*PI)]
          curve(path,14,.6,white,.64);star(path(frac(t*.68+i*.1+y)),2.3,ice)
        }break
      case 17:
        lights(3,(i,f,a)=>{
          const x=35*cos(a)+16*sin(t*.58+a),y=5*cos(t+a),z=91+16*sin(t*.84+a)
          curve(q=>[x*q+4*sin(q*8+t),y,30+q*(z-30)],20,.37,white,.67)
          glow([x,y,z],10,[gold,ice,ink][i],1.42,4,1.45)
        });break
      case 18:
        for(let i=0;i<3;i++){
          const r=18+i*9.2,k=i===1?-1:1,path=loop(0,-4,69,r,1.37+.18*sin(t*.6+i),i===1?gold:mint,.92,.23*sin(t*.58+i))
          lights(18,(j,f)=>{
            const u=f+k*t*.074*(1-i*.21),p=path(u)
            line(p,[p[0]*.87,p[1],69+(p[2]-69)*.87],.78,j%3?ink:white,.96)
            if(j%6===0)star(p,2.1,gold)
          })
        }
        curve(q=>{const b=3*t+q*tau*2,r=10*Math.abs(q*2-1);return [r*cos(b),-9+r*sin(b),56+26*q]},38,.92,gold,.96)
        glow([0,0,69],35,mint,.55);break
      case 19:
        lights(9,(i,f,a)=>{
          const path=q=>[49*q*q*cos(a),6+49*q*q*sin(a),32+q*(65+13*sin(a*3.2))]
          const p=path(frac(t*.31+f));curve(path,14,.68,mint,.55);star(p,2.7,mint)
          const k=t*.42+a
          glow([54*cos(k),54*sin(k),111+12*sin(2*k+t)],34,mint,.22)
          curve(q=>polar(53*sin(q*PI),k,108+31*cos(q*PI)),21,.52,mint,.36)
        });star([0,6,124],4,gold);break
      case 20:
        for(const k of [-1,1]){
          const p=frac(k*t*.21),x=k*(9+52*p)
          glow([x,-23,49],27,k<0?ice:gold,.53);line([x,-34,34],[x,29,34],1.55,k<0?ice:gold,.74)
          curve(q=>[k*(42-30*q),6+16*sin(q*PI),34+61*q],22,.48,k<0?ice:gold,.51)
          star([k*(42-30*p),6+16*sin(p*PI),34+61*p],2)
        }
        star(loop(0,7,108,36,0,ice)(t*.16),3);glow([0,-47,12],18,gold,.46+.24*sin(t*2));break
      case 21:
        lights(4,(i,f,a)=>{
          const p=j=>polar(37,PI/4+j*mid,50+j*8),b=(i+1)%4
          line(p(i),p(b),.69,ink,.76);star(p(i),3.5,i%2?gold:ice,frac(f-t*.2))
        });break
      case 22:
        for(const k of [-1,1])lights(9,(i,f)=>{
          const y=88*frac(f+k*t*.21)-44
          line([18*k,y,25],[18*k,y+5,25],1.1,k<0?ice:gold);glow([18*k,y,25],6,k<0?ice:gold,.54)
        });break
      case 23:
        lights(6,(i,f)=>{const q=frac(t*.36+f);loop((i%3-1)*35,0,11,q*13,0,i%2?gold:ice,1-q)
          glow([(i%3-1)*35,5*sin(i+t),14],15,i%2?ink:ice,.35,0,.55)});break
      case 24:
        lights(4,(i,f)=>curve(q=>[-34+q*35,5+7*sin(q*6+t*1.5),72+4*f+2*sin(t+q*7)],25,.78,i%2?white:ink,.8))
        lights(14,(i,f)=>glow([frac(f+t*.14)*171-86,25*sin(f*22),33+27*f],24,ink,.24,5,.27));break
      case 25:
        glow([0,0,55],47,gold,.54)
        lights(77,(i,f,a)=>{const u=frac(f+t*.19),r=20+u*28;star(polar(r,a*13.7+t*.31,49+65*u),1.48,i%3?ink:mint,sin(u*PI))});break
      case 26:
        lights(9,(i,f,a)=>{
          const path=q=>polar(42*(1-q),a+q*1.63,79+20*sin(a)*(1-q)-15*q+18*sin(q*PI))
          curve(path,17,.7,mint,.68);star(path(frac(t*(.22+f*.15)+f)),2.2)
        });break
      case 27:
        for(let j=0;j<3;j++){
          const c=j===1?gold:ink,path=loop(0,0,30+20*j,61-j*7,.13*j,c,.54,j)
          lights(5+j,(i,f)=>{const a=t*(j===1?-.16:.125)+f;line(path(a),path(a+.017),1.48,c,1);glow(path(a),6,c,.43)})
        }break
      case 28:
        lights(21,(i,f)=>{const x=(f-.5)*146;for(const y of [-14,14])star([x,y,14],1.7,ice,frac(-t*.87+Math.abs(x)/74))})
        line([-11,36,63],[-11+22*cos(t),36+22*sin(t),63],1.4,gold);break
      case 29:
        lights(7,(i,f,a)=>{
          const path=q=>[34*cos(q*PI),38*sin(q*PI)*cos(a+t*.12),81+47*sin(q*PI)*sin(a+t*.12)]
          curve(path,29,.52,ink,.62)
          lights(3,(j,u)=>{const p=path(frac(t*.29+u+f));glow(p,4,white,1.19,4,.89);glow(p,8,violet,.3)})
        });break
      case 30:
        for(const x of [-38,0,38])lights(22,(i,f)=>{
          const a=.94*sin(.58*t+x)+.48*f
          line([x,-12,x?52:82],[x+78*sin(a),-80*cos(a),14],3,ink,.13,true)
        });break
      case 31:
        lights(39,(i,f)=>{const q=frac(t*.21+f);glow([184*q-92,23*sin(f*41),25+8*sin(q*10+i)],19,gold,.28*sin(PI*q),5,.27)});break
      case 32:
        for(const s of [-1,1]){
          const c=s===1?mint:ice,path=q=>[s*17*cos(11*q+t),s*17*sin(11*q+t),11+77*q]
          curve(path,54,1.1,c,.8);star(path(frac(.25*t)),2.7,c)
          lights(6,(i,f,a)=>{const r=15+8*sin(t);glow(polar(r,a+t*.11,88+s*6),11,c,.69,4)})
        }break
      case 33:
        lights(5,(i,f)=>{const q=frac(t*.24+f);loop(0,0,47-26*q,13+73*q,.08,ice,1-q)})
        star([0,0,54],4,ink);break
      case 34:
        lights(3,(i,f,a)=>{
          const b=a+t*.32,p=q=>polar(42,b+q*tau/3,61+29*sin(q*PI))
          curve(p,18,1,ink,.68);line(p(0),polar(32,b,12),1,ink,.6);star(p(frac(t*.37+f)),2.5)
        });break
      case 35:{
        const a=t*.69
        lights(23,(i,f)=>line([0,0,75],polar(99,a+.28*f,26),3,ice,.146,true))
        lights(34,(i,f,b)=>{const p=polar(73,b,16+4*sin(4*b+t));star(p,1.66,ink,.48+.47*cos(3*b-t*2))});break
      }
      case 36:
        for(const k of [0,1]){
          const path=q=>polar(14,t+k*PI+13*q,13+93*q)
          curve(path,70,1.27,k?ink:white,.89)
          lights(24,(i,f)=>{const p=path(f);if(k)line(p,[-p[0],-p[1],p[2]],.6,ink,.64);glow(p,7,ink,.41)})
        }break
      case 37:
        lights(54,(i,f,a)=>{
          const r=36+5*cos(6*a+t),z=12+76*frac(f*5-t*.26)
          line(polar(r,a,z),polar(r,a,z+24),1.9,violet,.58,true)
        });glow([0,0,55],24,violet,.49);break
      case 38:
        lights(44,(i,f,a)=>{const q=frac(f+t*.095);glow([q*165-83,59*cos(a*8),16+9*sin(a*5+t)],22,ink,.24*sin(PI*q),5,.52)})
        lights(16,(i,f,a)=>star(polar(50,a,28+16*cos(a*6)),1.2,ink,.45+.4*sin(6*f+t)));break
      case 39:
        for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){
          const d=Math.max(Math.abs(i),Math.abs(j),Math.abs(i+j));if(d>2)continue
          const x=23*i+11.5*j,y=20*j,z=84-14*d,q=frac(t*.42+d/3)
          const path=u=>[x+10*cos(u*tau+PI/6),y+10*sin(u*tau+PI/6),z]
          curve(path,6,.8,ink,q);glow([x,y,z],13,ink,.47*q);star(path(q),1.6)
        }break
      case 40:
        lights(s.fast?55:138,(i,f,a)=>{
          const r=39+12*cos(3*a+t)+11*sin(47*a),p=polar(r,a*2+t*.56,17+f*79+7*cos(a*56))
          glow(p,2.68,i%3?gold:white,.96,4,.54);if(!(i%5))glow(p,6,gold,.29)
        });glow([0,0,79],20,gold,.6);break
      case 41:
        for(let i=-6;i<=6;i++){
          const q=frac(t*.22-i/13),x=i*22,h=i%3?44:72
          glow([x,-5,h],21,gold,.1+.81*(1-q)**3)
          if(i%3===0)star([x,-3,74],3.7,white,1-q)
          line([x-10,-10,39],[x+10,-10,39],1,gold,.2+.75*(1-q))
        }break
    }
  }
  return {init(gl,shader){pass=vaneDomainLightPass(gl,shader)},update,
    focus(no){favorite=no;boost=1},
    submit(program){pass.submit(s.W,s.H,program)},
    software(image,depth){if(pass.count)pass.software(image,depth,s.W,s.H)},
    get animating(){return pass.count>0}}
}
