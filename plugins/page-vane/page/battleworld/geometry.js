'use strict'

const vaneWorldMath = (()=>{
  const tau=2*Math.PI,degree=tau/360,clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),norm=a=>{const k=Math.hypot(...a)||1;return a.map(x=>x/k)}
  const interpolate=(a,b,f)=>a+(b-a)*f
  const quat=([x,y,z],a)=>{const s=Math.sin(a*.5);return [x*s,y*s,z*s,Math.cos(a*.5)]}
  const mul=([x,y,z,w],[X,Y,Z,W])=>norm([w*X+x*W+y*Z-z*Y,w*Y-x*Z+y*W+z*X,w*Z+x*Y-y*X+z*W,w*W-x*X-y*Y-z*Z])
  const qx=x=>quat([1,0,0],x),qy=y=>quat([0,1,0],y),qz=z=>quat([0,0,1],z)
  function rotation([x,y,z,w]){return [1-2*y*y-2*z*z,2*x*y+2*w*z,2*x*z-2*w*y,2*x*y-2*w*z,1-2*x*x-2*z*z,2*y*z+2*w*x,2*x*z+2*w*y,2*y*z-2*w*x,1-2*x*x-2*y*y]}
  function transformed(m,x,y,z){return [x*m[0]+y*m[3]+z*m[6],x*m[1]+y*m[4]+z*m[7],x*m[2]+y*m[5]+z*m[8]]}
  return {tau,degree,clamp,norm,interpolate,quat,mul,qx,qy,qz,rotation,transformed}
})()

function createVaneWorldGeometry(device, textureData, rockPattern) {
  const {tau,clamp,norm,interpolate,mul,qx,qy,qz,rotation,transformed}=vaneWorldMath
  const maxResolution=()=>device==='gl'?608:device==='lite'?240:192
  const plates=[[-.57,.68,.48],[.17,.84,.56],[.86,.25,.49],[.56,-.49,.65],[-.15,-.9,.42],[-.8,-.30,.51],[-.31,.10,.99],[-.8,.52,-.32],[.11,.78,-.6],[.95,.41,-.38],[.63,-.65,-.45],[-.08,-.94,-.41],[-.93,-.21,-.38],[-.45,.05,-1],[.33,-.25,-.93],[-.98,.09,.07],[.98,-.22,-.08],[-.28,.96,-.13],[.31,.22,.97],[-.34,-.48,.77],[.22,-.93,-.02],[.45,.82,-.21],[-.61,-.64,-.53],[.49,.4,-.81]].map(norm)
  const plateDirections=new Float32Array(plates.flat())
  let seed=0x2148
  function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  // One georeferenced lattice for every level. Cells cut by a fault retain
  // the same detailed rim, including where an edge crosses a zone boundary.
  let lattice=null,districts
  function makeLattice(field,n){
    const {data,width,height}=field,rows=n/2,stride=n+1,ct=stride*(rows+1),s=textureData
    const heights=new Float32Array(ct),dist=new Float32Array(ct),splitDist=new Float32Array(ct),zones=new Uint8Array(ct)
    const sx=new Float32Array(stride),sz=new Float32Array(stride),sy=new Float32Array(rows+1),cr=new Float32Array(rows+1)
    for(let i=0;i<=n;i++){const a=(i/n-.5)*tau;sx[i]=Math.sin(a);sz[i]=Math.cos(a)}
    for(let j=0;j<=rows;j++){
      const v=j/rows,phi=(.5-v)*Math.PI,py=clamp(v*height-.5,0,height-1),y=py|0,t=py-y
      sy[j]=Math.sin(phi);cr[j]=Math.cos(phi)
      const r0=y*width,r1=Math.min(y+1,height-1)*width,yy=Math.min(height-1,Math.floor(v*height))*width
      const ly=Math.min(s.height-1,Math.floor(v*s.height))*s.width
      for(let i=0;i<=n;i++){
        const u=j===0||j===rows?0:i/n,px=u*width-.5,ix=Math.floor(px),x=(ix+width)%width,x2=(ix+1)%width,a=px-ix
        const m=j*stride+i,j00=4*(r0+x),j01=4*(r0+x2),j10=4*(r1+x),j11=4*(r1+x2)
        const A=(1-a)*(1-t),B=a*(1-t),C=(1-a)*t,D=a*t
        const raw=A*data[j00]+B*data[j01]+C*data[j10]+D*data[j11]
        const clip=A*data[j00+1]+B*data[j01+1]+C*data[j10+1]+D*data[j11+1]
        const cut=A*data[j00+2]+B*data[j01+2]+C*data[j10+2]+D*data[j11+2]
        const id=4*(yy+(Math.floor(u*width)%width)),f=4*(ly+(Math.floor(u*s.width)%s.width))
        const bright=(s.data[f]+s.data[f+1]+s.data[f+2])/765
        const stone=clamp((s.data[f]-s.data[f+2]+53)/112)
        heights[m]=.64+raw/371+(bright-.366)*stone*.014
        dist[m]=(clip-93.2)/777;splitDist[m]=Math.min(dist[m],cut/2110-.014)
        zones[m]=clamp(Math.round((255-data[id+3])/4),0,23)
      }
    }
    return {n,rows,stride,heights,dist,splitDist,zones,sx,sz,sy,cr}
  }
  function* buildCrust(field,level,separated=false,aim=null){
    if(!lattice){
      lattice=makeLattice(field,maxResolution())
      districts=vaneDistrictFrames(lattice)
    }
    const {n,rows,stride,heights,dist,splitDist,zones,sx,sz,sy,cr}=lattice
    const D=separated?splitDist:dist,step=level===0?4:2,layers=(n>300?[3,5,9]:[2,3,6])[Math.min(level,2)],size=heights.length
    const tiles=n/4,full=new Uint8Array(tiles*tiles/2),anchor=new Uint8Array(size)
    const localRadii=[null,null,[1.075,.79,.44],[.88,.59,.37],[.72,.442,.285]][level]
    const near=aim?Math.cos(localRadii[0]):2,mid=aim?Math.cos(localRadii[0]+.38):2
    if(!lattice.markers)lattice.markers=[]
    const slot=Number(separated)
    if(!lattice.markers[slot]){
      const faults=new Uint8Array(full.length)
      for(let j=0;j<rows;j+=4){
        for(let i=0;i<n;i+=4){
          const a=j*stride+i,sign=D[a]>0
          let mixed=false
          for(let y=0;y<=4&&!mixed;y++)for(let x=0;x<=4;x++){
            const k=a+y*stride+x
            if((D[k]>0)!==sign||separated&&zones[k]!==zones[a]){mixed=true;break}
          }
          if(mixed){faults[(j/4)*tiles+i/4]=1;for(let y=0;y<=4;y++)anchor.fill(1,a+y*stride,a+y*stride+5)}
        }
        if((j&63)===0)yield
      }
      lattice.markers[slot]={faults,anchor}
    }
    const cells=lattice.markers[slot]
    if(cells.anchor!==anchor)anchor.set(cells.anchor)
    let nearTiles=0,midTiles=0
    for(let j=0;j<rows;j+=4){
      const y=sy[j+2],r=cr[j+2]
      for(let i=0;i<n;i+=4){
        const score=aim?y*aim[1]+r*(sx[i+2]*aim[0]+sz[i+2]*aim[2]):-2,tid=j/4*tiles+i/4
        const w=cells.faults[tid]?1:!aim?step:score>near?1:score>mid?2:4
        full[tid]=w;nearTiles+=Number(w===1);midTiles+=Number(w===2)
      }
    }
    let verts=new Float32Array((Math.ceil(size/(step*step))+n*layers*(separated?27:14)+512)*10)
    let index=new Uint32Array(Math.ceil(verts.length*.61)),vCount=0,iCount=0
    const vertexId=new Int32Array(size).fill(-1),edgeMap=new Map()
    let subfaces=0,add3=null
    function storeV(x,y,z,u,v,id,d,h,kind,offset){
      const k=vCount*10
      if(k>=verts.length){const more=new Float32Array(Math.ceil(verts.length*1.42/10)*10);more.set(verts);verts=more}
      if(add3&&2*vCount>=add3.length){const more=new Float32Array(2*Math.ceil((vCount+1)*1.45));more.set(add3);add3=more}
      verts[k]=x;verts[k+1]=y;verts[k+2]=z;verts[k+3]=u;verts[k+4]=v
      verts[k+5]=id;verts[k+6]=d;verts[k+7]=h;verts[k+8]=kind;verts[k+9]=offset
      return vCount++
    }
    function triangle(a,b,c){
      if(iCount+3>index.length){const more=new Uint32Array(Math.ceil(index.length*1.43));more.set(index);index=more}
      index[iCount++]=a;index[iCount++]=b;index[iCount++]=c
    }
    // The two signed offsets reproduce the parent triangle planes on a finer
    // mesh. A zoom transition introduces the remaining relief progressively.
    function parentHeight(i,j,w){
      const dx=i%w,dy=j%w,a=(j-dy)*stride+i-dx
      if(!dx&&!dy)return heights[a]
      if(!dx)return interpolate(heights[a],heights[a+w*stride],dy/w)
      if(!dy)return interpolate(heights[a],heights[a+w],dx/w)
      const b=a+w,c=a+w*stride
      return dx+dy<=w?heights[a]*(1-(dx+dy)/w)+heights[b]*dx/w+heights[c]*dy/w:
        heights[c+w]*((dx+dy)/w-1)+heights[c]*(1-dx/w)+heights[b]*(1-dy/w)
    }
    function vertex(k){
      if(vertexId[k]>=0)return vertexId[k]
      const j=(k/stride)|0,i=k-j*stride,H=heights[k],r=cr[j]*H
      let far=H,mid=H
      if(!anchor[k]){far=parentHeight(i,j,4);mid=parentHeight(i,j,2)}
      return vertexId[k]=storeV(sx[i]*r,sy[j]*H,sz[i]*r,i/n,j/rows,zones[k],D[k],far-mid,0,mid-H)
    }
    // Every top edge is paired with a real, terraced wall. Its endpoints stay
    // fixed while the number of visible ledges increases with the detail level.
    function clip(a,b){
      const name=Math.min(a,b)*size+Math.max(a,b)
      const cached=edgeMap.get(name);if(cached!==undefined)return cached
      const f=clamp(D[a]/(D[a]-D[b])),j=(a/stride)|0,i=a-j*stride,J=(b/stride)|0,I=b-J*stride
      const u=interpolate(i,I,f)/n,v=interpolate(j,J,f)/rows,inside=D[a]>0?a:b,id=zones[inside]
      const x=interpolate(sx[i]*cr[j],sx[I]*cr[J],f),y=interpolate(sy[j],sy[J],f),z=interpolate(sz[i]*cr[j],sz[I]*cr[J],f)
      const H=interpolate(heights[a],heights[b],f)
      const k=storeV(x*H,y*H,z*H,u,v,id,0,0,0,0)
      const floor=.698+.038*Math.sin(9*tau*u+13*v+2)+.021*Math.sin(119*v+9*tau*u)
      const stratum=.006*Math.cos(u*107*tau+v*116)+.004*Math.sin(u*35*tau+v*105)
      // Eroded ledges point into the valley. Project the smoothed gradient
      // onto the tangent plane and keep the common rim and base stationary.
      const gradI=clamp(Math.round(u*n),3,n-3),gradJ=clamp(Math.round(v*rows),3,rows-3),idx=gradJ*stride+gradI
      let U=D[idx-3]-D[idx+3],V=D[idx+stride*3]-D[idx-stride*3]
      const inv=1/(.009+Math.hypot(U,V));U*=inv;V*=inv
      const gx=U*sz[gradI]-V*sy[gradJ]*sx[gradI],gy=V*cr[gradJ],gz=-U*sx[gradI]-V*sy[gradJ]*sz[gradI]
      const broad=clamp(.56+.41*Math.sin(u*tau*28+v*93)+.27*Math.cos(19*tau*u-v*143))
      const escarp=(.008+.034*broad)*clamp(.91+12*stratum)
      for(let l=0;l<=layers;l++){
        const depth=(l/layers)**1.26,R=interpolate(H,floor,depth)
        const shift=(.007*Math.sin(u*tau*12+v*29+depth*14)+stratum)*Math.sin(depth*Math.PI)
        const bench=escarp*(clamp((depth-.24)*4.3)*clamp((.98-depth)*3.4)+.21*Math.sin(26*depth+stratum*45)*Math.sin(depth*Math.PI))
        storeV(x*R+z*shift+gx*bench,y*R+gy*bench,z*R-x*shift+gz*bench,u,v,id,0,depth,1,0)
      }
      edgeMap.set(name,k);return k
    }
    function tri(a,b,c){
      const A=D[a]>0,B=D[b]>0,C=D[c]>0
      if(A&&B&&C){
        if(separated&&(zones[a]!==zones[b]||zones[a]!==zones[c]))return
        triangle(vertex(a),vertex(b),vertex(c));return
      }
      if(!(A||B||C))return
      let first,second
      if(A===B){first=clip(b,c);second=clip(c,a)}
      else if(A===C){first=clip(a,b);second=clip(b,c)}
      else {first=clip(c,a);second=clip(a,b)}
      if(A&&!B&&!C)triangle(vertex(a),second,first)
      else if(B&&!A&&!C)triangle(vertex(b),second,first)
      else if(C&&!A&&!B)triangle(vertex(c),second,first)
      else {
        const p=!A?b:!B?c:a,q=!A?c:!B?a:b
        if(!separated||zones[p]===zones[q]){
          triangle(vertex(p),vertex(q),first);triangle(vertex(p),first,second)
        }
      }
      for(let i=1;i<=layers;i++){
        const p=first+i,q=second+i
        triangle(p,q,p+1);triangle(q,q+1,p+1)
      }
    }
    // The edge of a coarse cell next to a detailed tile is a fan with shared
    // vertices, so it never creates a T junction or exposes the sky.
    function fan(m,a,b,w,inc){
      if(!w){tri(m,a,b);return}
      for(let i=a;i!==b;i+=inc*w)tri(m,i,i+inc*w)
    }
    for(let j=0;j<rows;j+=4){
      for(let i=0;i<n;i+=4){
        const tile=j/4*tiles+i/4,w=full[tile]
        const left=full[tile+(i===0?tiles-1:-1)],right=full[tile+(i===n-4?1-tiles:1)]
        const top=full[tile-tiles]||4,bottom=full[tile+tiles]||4
        for(let y=j;y<j+4;y+=w)for(let x=i;x<i+4;x+=w){
          const a=y*stride+x,b=a+w,c=a+w*stride,d=c+w
          const L=left<w&&x===i?left:0,R=right<w&&x+w===i+4?right:0,T=top<w&&y===j?top:0,B=bottom<w&&y+w===j+4?bottom:0
          if(!(L||R||T||B)){tri(a,c,b);tri(c,d,b)}
          else {
            const center=a+(stride+1)*w/2
            fan(center,a,c,L,stride);fan(center,c,d,B,1);fan(center,d,b,R,-stride);fan(center,b,a,T,-1)
          }
        }
      }
      if((j&7)===0)yield
    }
    // Refine only shared edges under the moving camera. Every edge has a single
    // midpoint, including the two sides of a mixed-resolution triangle pair.
    const baseVertices=vCount,baseTriangles=iCount/3
    if(level>=3){
      const strength=n>300?1:1.25
      add3=new Float32Array(Math.ceil(vCount*(level===4?1.86:1.55))*2)
      const stone=textureData.data,tw=textureData.width,th=textureData.height
      const chisels=rockPattern.data,ts=rockPattern.width
      for(let pass=3;pass<=level;pass++){
        const limit=(pass===3?localRadii[1]:localRadii[2])*clamp(1.24-.5*Math.abs(aim[1])**3,.77,1)
        const cap=Math.cos(limit),faint=Math.cos(limit*.82),seen=new Map(),N=vCount
        const masks=new Uint8Array(N),fall=new Float32Array(N)
        for(let k=0;k<N;k++){
          const a=k*10,x=verts[a],y=verts[a+1],z=verts[a+2],f=(x*aim[0]+y*aim[1]+z*aim[2])/Math.sqrt(x*x+y*y+z*z)
          if(f>cap){masks[k]=1;fall[k]=clamp((f-cap)/(faint-cap))}
        }
        yield
        function midpoint(a,b){
          const name=Math.min(a,b)*N+Math.max(a,b),known=seen.get(name)
          if(known!==undefined)return known
          const A=a*10,B=b*10
          const x=.5*(verts[A]+verts[B]),y=.5*(verts[A+1]+verts[B+1]),z=.5*(verts[A+2]+verts[B+2])
          const u=(verts[A+3]+verts[B+3])*.5,v=(verts[A+4]+verts[B+4])*.5,zone=verts[A+5]
          const h=(verts[A+7]+verts[B+7])*.5,d=(verts[A+6]+verts[B+6])*.5,kind=verts[A+8]
          let amplitude=0
          const rim=kind===0&&d<.00003||kind===1&&(h<.0001||h>.9999)
          if(!rim&&v>.002&&v<.998){
            const scale=pass===3?1:2
            const tx=(Math.round(u*tw)%tw+Math.min(th-1,Math.round(v*th))*tw)*4
            const rx=(Math.floor((u*7+v*3)*ts*scale)%ts+ts*(Math.floor((v*5+u*3+h*Number(kind===1)*.69)*ts*scale)%ts))*4
            const dry=clamp((stone[tx]-stone[tx+2]+66)/112),rock=chisels[rx+1]/255-.49
            const fissure=.33-Math.abs(chisels[rx]/127-.92)
            const light=(stone[tx]+stone[tx+1]+stone[tx+2])/765
            let amp=kind===1?.013*(.76*rock+.36*fissure):.0108*dry*(.36*rock+.23*fissure+.58*(light-.441))
            amplitude=amp*strength*(pass===3?1:.55)*Math.min(fall[a],fall[b])
          }
          const len=Math.sqrt(x*x+y*y+z*z),factor=1+amplitude/Math.max(.01,len)
          const k=storeV(x*factor,y*factor,z*factor,u,v,zone,d,h,kind,(verts[A+9]+verts[B+9])*.5)
          add3[k*2]=.5*(add3[a*2]+add3[b*2])+(pass===3?amplitude:0)
          add3[k*2+1]=pass===4?amplitude:0
          seen.set(name,k);return k
        }
        const src=index,end=iCount
        index=new Uint32Array(Math.round(1.45*iCount));iCount=0
        for(let i=0;i<end;i+=3){
          const a=src[i],b=src[i+1],c=src[i+2],mask=masks[a]|(masks[b]<<1)|(masks[c]<<2)
          if(mask===7){
            const m=midpoint(a,b),q=midpoint(b,c),r=midpoint(c,a)
            triangle(a,m,r);triangle(m,b,q);triangle(r,q,c);triangle(m,q,r)
          }else if(mask===3){const m=midpoint(a,b);triangle(a,m,c);triangle(m,b,c)}
          else if(mask===6){const m=midpoint(b,c);triangle(a,b,m);triangle(a,m,c)}
          else if(mask===5){const m=midpoint(c,a);triangle(a,b,m);triangle(m,b,c)}
          else triangle(a,b,c)
          if(i%24576===0)yield
        }
        yield
      }
      subfaces=iCount/3-baseTriangles
    }
    // Small signal stations occupy patches of the night side. At orbit scale
    // only the pools of light are visible. Individual columns emerge up close.
    if(level>=2){
      const clusters=[[611,282,1.25],[631,272,.98],[602,292,.64],[641,268,.71],[609,257,.6],[657,261,.48],[508,264,.55],[557,216,.77],[442,315,.87],[745,323,1.25],[137,232,1.05],[97,165,.61],[932,191,1.16],[828,167,.82],[223,202,.94],[317,328,.81],[211,379,1.01],[475,132,.83],[406,221,1.12],[720,194,.67],[861,281,.77]]
      let salt=84522
      const dice=()=>{salt=Math.imul(salt,1664525)+1013904223|0;return (salt>>>0)/4294967296}
      for(const [longitude,latitude,amp] of clusters){
        const u0=longitude/1024,v0=latitude/512,rot=dice()*tau,c=Math.cos(rot),s=Math.sin(rot)
        const occupied=new Set(),count=Math.round((n>300?64:26)*amp)
        for(let it=0;it<count;it++){
          const px=Math.round((dice()+dice()-1)*7.9),py=Math.round((dice()+dice()-1)*4.8)
          const cell=(px+20)*64+py;if(occupied.has(cell))continue;occupied.add(cell)
          const scale=.00145+.00265*dice()**1.6,alt=.003+.011*amp*Math.pow(dice(),2.4)+.009*Math.exp(-.37*(px*px+py*py))
          const u=u0+(c*px+s*py+dice()*.6-.3)*.00081,v=v0+(s*px-c*py+dice()*.63-.315)*.00148,X=u*n,Y=v*rows,i=X|0,j=Y|0,idx=j*stride+i
          if(D[idx]<.013||D[idx+1]<.012||D[idx+stride+1]<.012||D[idx+stride]<.012)continue
          const dx=X-i,dy=Y-j
          const r=dx+dy<1?heights[idx]*(1-dx-dy)+heights[idx+1]*dx+heights[idx+stride]*dy:
            heights[idx+stride+1]*(dx+dy-1)+heights[idx+stride]*(1-dx)+heights[idx+1]*(1-dy)
          const lng=(u-.5)*tau,phi=(.5-v)*Math.PI,x=Math.cos(phi)*Math.sin(lng),y=Math.sin(phi),z=Math.cos(phi)*Math.cos(lng),eastX=Math.cos(lng),eastZ=-Math.sin(lng),nx=eastZ*y,ny=Math.cos(phi),nz=-eastX*y
          const light=dice(),id=zones[idx],score=x*aim[0]+y*aim[1]+z*aim[2]
          if(score<near-.23)continue
          const active=level>=3&&score>Math.cos(localRadii[1]),precision=level===4&&score>Math.cos(localRadii[2])
          const width=scale*(.89+.21*light),H=alt*(.78+light*.46)+(cell%23===0?.014:0)
          const az=Math.atan2(s,c)+.14*(light-.5),C=Math.cos(az),S=Math.sin(az)
          const offset=(ox,oy,up,level,face,part,uvS,uvT)=>{
            const e=C*ox-S*oy,q=S*ox+C*oy,rad=r+up
            const vtx=storeV(x*rad+eastX*e+nx*q,y*rad+ny*q,z*rad+eastZ*e+nz*q,u+uvS/2e4,v+uvT/2e4,id,light,level,4,Math.max(0,up+.012))
            if(add3){add3[vtx*2]=face;add3[vtx*2+1]=part}
            return vtx
          }
          const block=(ox,oy,bottom,top,X,Y,roof,part)=>{
            const start=vCount
            for(let j=0;j<8;j++){
              const cx=(j===0||j===3||j===4||j===7?-1:1)*X,cy=(j%4<2?-1:1)*Y,size=j<4?1:roof
              offset(ox+cx*size,oy+cy*size,j<4?bottom:top,j<4?0:1,j%4,part,j===0||j===3||j===4||j===7?0:1,j%4<2?0:1)
            }
            for(let j=0;j<4;j++){const a=start+j,b=start+((j+1)%4);triangle(a,b,a+4);triangle(b,b+4,a+4)}
            triangle(start+4,start+5,start+6);triangle(start+4,start+6,start+7)
          }
          block(0,0,-.016,H,width*.52,width*.61,.89,0)
          if(active){
            block(0,0,-.013,H*.38,width*.77,width*.8,1.,1)
            if(light>.23)block(0,0,H*.90,H+width*.89,width*.36,width*.36,.8,2)
          }
          if(precision){
            const facing=cell%2===0?-1:1
            if(light>.59){
              block(.09*width,0,H,H+.004+light*.004,width*.091,width*.091,.47,3)
              block(.09*width,0,H+.003+light*.004,H+.0044+light*.004,width*.108,width*.108,1.,4)
            }
            block(facing*width*.82,.11*width,-.014,H*.46,.21*width,.42*width,.97,1)
            block(-.2*width,facing*width*.92,-.011,H*.25,.35*width,.22*width,.97,1)
          }
        }
        yield
      }
    }
    // Two raised conduits trace stable world coordinates. They share their
    // progress and state with the provider paths on the Vane board.
    if(level>=2&&!separated){
      const sections=n>300?104:63
      function point(u,v){
        const a=u*n/1024,b=v*rows/512,i=Math.floor(a),j=Math.floor(b),k=i+j*stride,dx=a-i,dy=b-j
        const r=dx+dy<=1?heights[k]*(1-dx-dy)+heights[k+1]*dx+heights[k+stride]*dy:heights[k+stride+1]*(dx+dy-1)+heights[k+stride]*(1-dx)+heights[k+1]*(1-dy)
        const p=(u/1024-.5)*tau,q=(.5-v/512)*Math.PI
        return [Math.sin(p)*Math.cos(q),Math.sin(q),Math.cos(p)*Math.cos(q),r,zones[k]]
      }
      for(let lane=0;lane<2;lane++){
        const row=[]
        for(let j=0;j<=sections;j++){
          const t=j/sections,m=Math.sin(Math.PI*t),u=611+20*t+(lane?-.8:1)*m
          const v=282-10*t+(lane?5.6:-2.6)*m+.39*Math.sin(2*tau*t)*m
          const p=point(u,v),h=p[3]
          row.push({p,t,u,v,h,r:h})
        }
        for(let j=0;j<=sections;j++){
          const sample=row[j]
          let top=sample.h
          for(let z=0;z<=sections;z++)top=Math.max(top,row[z].h-.000028*(z-j)**2*(104/sections)**2)
          sample.r=top+.0046+.0048*Math.sin(Math.PI*sample.t)
        }
        const beam=(s,dx,dh,part)=>{
          const p=point(s.u+dx*.45,s.v+dx),R=s.r+dh
          return storeV(p[0]*R,p[1]*R,p[2]*R,s.t,lane,p[4],part,0,5+lane,0)
        }
        const deck=(left,right,top,bot,part)=>{
          let prev=-1
          for(const s of row){
            const a=beam(s,left,top,part);beam(s,right,top,part);beam(s,left,bot,part);beam(s,right,bot,part)
            if(prev!==-1)for(const [h,k] of [[0,1],[1,3],[2,0],[3,2]]){
              triangle(prev+h,prev+k,a+h);triangle(a+h,prev+k,a+k)
            }
            prev=a
          }
        }
        deck(-.27,.27,-.00013,-.00123,0)
        deck(-.15,.15,.00016,-.00016,1)
        if(level>=3){
          for(let j=4;j<sections;j+=n>300?7:5){
            const s=row[j],i=vCount
            for(let k=0;k<8;k++){
              const x=k%4<2?-.16:.16,y=k%4===0||k%4===3?-.108:.108
              const p=point(s.u+y,s.v+x),R=k<4?p[3]-.006:s.r-.00044
              storeV(p[0]*R,p[1]*R,p[2]*R,s.t,lane,p[4],-1,0,5+lane,0)
            }
            for(let k=0;k<4;k++){const a=i+k,b=i+(k+1)%4;triangle(a,b,a+4);triangle(b,b+4,a+4)}
          }
          deck(-.256,-.214,.00039,-.00014,.45);deck(.215,.256,.00039,-.00014,.45)
        }
      }
    }
    // A continuous southern rampart follows the local relief. A bridge section
    // spans each open fault. Hide these spans during the plate separation study.
    if(!separated){
      const wall=districts[40],lat=(256-wall.v)*Math.PI/512,C=Math.cos(lat),S=Math.sin(lat)
      const segments=n>300?512:256
      let last
      for(let j=0;j<=segments;j++){
        const u=j/segments,angle=(u-.5)*tau,y=Math.round(wall.v*n/1024),x=Math.round(u*n)
        const k=y*stride+x,r=dist[k]>.005?heights[k]:.922,zone=zones[k]
        const h=Math.max(.943,r+.024),c=Math.cos(angle),s=Math.sin(angle)
        function edge(offset,height,style){
          const rad=C*height-S*offset
          return storeV(rad*s,S*height+C*offset,rad*c,u,0,zone,style,1,wall.kind,0)
        }
        const start=edge(-.005,h-.065,8);edge(-.005,h,8);edge(.005,h,8);edge(.005,h-.065,8)
        edge(-.004,h+.001,7);edge(.004,h+.001,7)
        if(j)for(const a of [0,1,2,4]){
          triangle(last+a,start+a,last+a+1);triangle(start+a,last+a+1,start+a+1)
        }
        last=start
      }
    }
    yield* vaneBuildDistricts(districts,level,aim,device,storeV,triangle)
    const v=verts.slice(0,vCount*10),e=vCount>=65535?index.slice(0,iCount):new Uint16Array(index.subarray(0,iCount))
    const delta=add3?add3.slice(0,2*vCount):null
    return {verts:v,index:e,rims:edgeMap.size,delta,subfaces,baseVertices,nearTiles,midTiles,bytes:v.byteLength+e.byteLength+(delta?.byteLength||0)}
  }
  function makeCore(){
    const p=[],indices=[],n=device==='gl'?152:68,m=n/2
    for(let j=0;j<=m;j++)for(let i=0;i<=n;i++){
      const u=i/n,v=j/m,s=(u-.5)*tau,b=(.5-v)*Math.PI
      const r=.622+Math.cos(b)*(.036*Math.sin(7*s+5*b)*Math.cos(3*b-2*s)+.014*Math.sin(s*32+b*19)*Math.cos(21*b-17*s)+.006*Math.sin(s*72-b*47))
      p.push(r*Math.cos(b)*Math.sin(s),r*Math.sin(b),r*Math.cos(b)*Math.cos(s),u,v,0,0,1,2,0)
      if(i<n&&j<m){const a=j*(n+1)+i;indices.push(a,a+n+1,a+1,a+n+1,a+n+2,a+1)}
    }
    return {verts:new Float32Array(p),index:new Uint16Array(indices)}
  }
  // Individual stones are three-dimensional and participate in the depth test.
  function makeRubble(){
    const p=[],indices=[]
    // Leave an open sightline through the western debris belt to the obelisk.
    const axis=[[.88,.34,.32],[-.94,-.74,-.05],[.64,-.71,.25],[-.57,.83,.14],[.8,.45,-.46],[-.68,-.57,-.55],[.12,-.2,.98]]
    for(let i=0;i<235;i++){
      const a=axis[i%axis.length],angle=random()*tau,b=random()**.7*.36
      const direction=norm([a[0]+Math.sin(angle)*b,a[1]+Math.cos(angle)*b,a[2]+(random()-.5)*.65])
      const dist=1.08+random()*.37+(i%7===6?-.27:0),scale=(.0016+.021*random()**5+(i<6?.019:0))*(i%7===6?.65:1)
      const start=p.length/10,base=random(),sides=7
      const attitude=rotation(mul(qx(base*tau*9),mul(qy(angle*3.6),qz(base*tau*3.19))))
      const place=(x,y,z,v)=>{
        const q=transformed(attitude,x*(.65+base*.63),y*(1.25-base*.39),z*.8)
        p.push(direction[0]*dist+q[0]*scale,direction[1]*dist+q[1]*scale,direction[2]*dist+q[2]*scale,base+x*.016,v,0,0,0,3,base)
      }
      place(-.18,.92,.23,.23);place(.19,-.79,-.25,.76)
      for(let j=0;j<sides;j++){
        const w=j*tau/sides,r=.61+random()*.75
        place(Math.cos(w)*r,.09+random()*.51,Math.sin(w)*r*.87,.36)
        place(Math.cos(w+.37)*r*.77,-.56+random()*.35,Math.sin(w+.37)*r*.78,.64)
        const m=start+2+2*j,k=start+2+2*((j+1)%sides)
        indices.push(start,m,k,start+1,k+1,m+1,m,m+1,k,k,m+1,k+1)
      }
    }
    return {verts:new Float32Array(p),index:new Uint16Array(indices)}
  }
  return {buildCrust,makeCore,makeRubble,plates,plateDirections,get districts(){return districts}}
}
