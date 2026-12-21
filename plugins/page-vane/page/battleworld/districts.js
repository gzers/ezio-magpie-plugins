'use strict'

// Local units are 1/1000 of the reference radius. East × north points out.
function vaneDistrictFrames(lattice){
  const {n,rows,stride,heights,zones,dist,splitDist}=lattice
  function at(u,v){
    const x=u*n/1024,y=v*rows/512,i=Math.floor(x),j=Math.floor(y),s=x-i,t=y-j,k=j*stride+i
    const r=s+t<=1?heights[k]*(1-s-t)+heights[k+1]*s+heights[k+stride]*t:
      heights[k+stride+1]*(s+t-1)+heights[k+stride]*(1-s)+heights[k+1]*(1-t)
    return {r,plate:zones[k],land:dist[k]>.014&&splitDist[k]>.003}
  }
  return vaneWorldDistricts.map((city,index)=>{
    const {u,v}=city,lon=(u-512)*Math.PI/512,lat=(256-v)*Math.PI/512
    const c=Math.cos(lon),s=Math.sin(lon),C=Math.cos(lat),S=Math.sin(lat)
    const normal=[C*s,S,C*c],east=[c,0,-s],north=[-S*s,C,-S*c]
    const {r,plate}=at(u,v)
    function point(x,y,z){
      const rad=r+.001*z
      return [normal[0]*rad+.001*(c*x-S*s*y),normal[1]*rad+.001*C*y,normal[2]*rad-.001*(s*x+S*c*y)]
    }
    // Sample the actual curved surface, including slope and the plate mask.
    function floor(x,y){
      const [a,b,d]=point(x,y,0),len=Math.hypot(a,b,d)
      const hit=at(512+Math.atan2(a,d)*512/Math.PI,256-Math.asin(b/len)*512/Math.PI)
      return {z:(Math.sqrt(Math.max(.1,hit.r**2-(x*x+y*y)*1e-6))-r)*1000,valid:hit.land&&hit.plate===plate}
    }
    const rgb=city.ink.slice(1).match(/../g).map(pair=>parseInt(pair,16)/255)
    return {...city,index,rgb,normal,east,north,point,floor,r,plate,kind:7+index}
  })
}

// Architecture uses the same vertices and depth test as the crust. Coarse
// levels keep silhouettes. Closer levels add roads, lit rims and individual roofs.
function* vaneBuildDistricts(frames,level,aim,device,storeV,triangle){
  const {tau}=vaneWorldMath
  for(const city of frames){
    const {normal,kind,plate,point,floor}=city
    const dot=aim?normal.reduce((v,n,i)=>v+n*aim[i],0):1
    const detail=dot<.80?0:dot<.94?Math.min(level,1):dot<.978?Math.min(level,2):level
    const near=detail>=2,close=detail>=3,fine=detail===4,fast=device!=='gl'
    const edges=near?(fast?16:32):detail?10:7
    const paint=city.index
    let seed=27359+city.u*37+city.v
    function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
    const polar=(angle,r)=>[Math.cos(angle)*r,Math.sin(angle)*r]
    const vertex=(x,y,z,finish,u=0,v=0)=>{
      const p=point(x,y,z)
      return storeV(p[0],p[1],p[2],u,v,plate,finish,v,kind,paint)
    }
    function connect(a,b){
      for(let k=0;k<4;k++){
        const n=(k+1)%4
        triangle(a+k,b+k,a+n);triangle(a+n,b+k,b+n)
      }
    }
    function cap(i){triangle(i,i+1,i+2);triangle(i,i+2,i+3)}
    // Tapered block, with a displaced top for buttresses, ribs and sails.
    function box(x,y,z,h,w,d,finish,az=0,shrink=1,dx=0,dy=0){
      const c=Math.cos(az),s=Math.sin(az)
      let start
      for(let j=0;j<8;j++){
        const side=j%4,t=j<4?0:1,q=(t?shrink:1)*.5
        const a=(side===0||side===3?-1:1)*w*q,b=(side<2?-1:1)*d*q
        const i=vertex(x+dx*t+c*a-s*b,y+dy*t+s*a+c*b,z+h*t,finish,side,t)
        if(!j)start=i
      }
      connect(start,start+4);cap(start+4)
      if(z>0)cap(start)
    }
    function tower(x,y,z,h,r,top,finish,sides=edges,az=0){
      let start,prev
      for(let j=0;j<=sides;j++){
        const a=j*tau/sides+az,c=Math.cos(a),s=Math.sin(a)
        const i=vertex(x+c*r,y+s*r,z,finish,j,0)
        vertex(x+c*top,y+s*top,z+h,finish,j,1)
        if(j){
          triangle(prev,i,prev+1);triangle(prev+1,i,i+1)
          if(j>1&&j<sides){triangle(start+1,prev+1,i+1);if(z>0)triangle(start,prev,i)}
        }else start=i
        prev=i
      }
    }
    // A swept rectangular beam in a tilted plane. The inner and outer rings
    // stay concentric when the camera passes through the opening.
    function ring(x,y,z,r,width,depth,finish,tilt=0,az=0,start=0,end=tau){
      const c=Math.cos(az),s=Math.sin(az),C=Math.cos(tilt),S=Math.sin(tilt)
      const segments=Math.max(3,Math.ceil(edges*(r>29&&near?1.5:1)*(end-start)/tau))
      let prev
      for(let j=0;j<=segments;j++){
        const a=start+j*(end-start)/segments,co=Math.cos(a),si=Math.sin(a)
        let first
        for(let b=0;b<4;b++){
          const R=r+(b===0||b===3?-.5:.5)*width,t=(b<2?-.5:.5)*depth
          const U=co*R,V=si*R*C-t*S
          const i=vertex(x+c*U-s*V,y+s*U+c*V,z+si*R*S+t*C,finish,j,b<2?0:1)
          if(!b)first=i
        }
        if(j)connect(prev,first)
        if(end-start<6.28&&(!j||j===segments))cap(first)
        prev=first
      }
    }
    function globe(x,y,z,r,finish){
      const steps=near?7:3
      for(let j=0;j<steps;j++){
        const a=Math.PI*(j/steps-.5),b=a+Math.PI/steps
        tower(x,y,z+r*Math.sin(a),r*(Math.sin(b)-Math.sin(a)),r*Math.cos(a),r*Math.cos(b),finish,near?edges/2:6)
      }
    }
    function radial(n,dist,fn,offset=0){
      for(let i=0;i<n;i++){
        const a=i*tau/n+offset,[x,y]=polar(a,dist)
        fn(x,y,a,i)
      }
    }
    const steel=0,ivory=1,brass=2,enamel=3,light=4,windows=5,glass=6,amber=7,stone=8,deck=9,leaf=10
    const {no}=city,pi=Math.PI,up=pi/2
    const roof=[2,4,7,8,9,11,12,14,15,18,19,20,26,27,29,33,35,36,41].includes(no)?brass:steel
    function needle(x,y,z,h,r,body=enamel,cap=brass,sides=6){
      tower(x,y,z,h*.7,r,r*.73,body,sides)
      tower(x,y,z+h*.7,h*.3,r*.82,.16,cap,sides)
      if(near){tower(x,y,z+h*.66,1.5,r*.85,r*.85,light,sides);tower(x,y,z+h*.61,2,r*.85,r*.86,roof,sides)}
    }
    function block(x,y,z,h,w,d,ink=windows,a=0){
      box(x,y,z,h,w,d,ink,a,.96)
      if(!near)return
      box(x,y,z+h-2,1.25,w*1.01,d*1.01,light,a)
      box(x,y,z+h,2.4,w*.76,d*.76,deck,a,.88)
      if(close){
        box(x,y,z+h+2,3.5,w*.4,d*.51,steel,a)
        if(fine)box(x+w*.21,y,z+h+1,11,.8,.8,amber,a,.5)
      }
    }
    function dais(x,y,z,r,sides=12,ink=stone){
      tower(x,y,-40,40+z,r+4,r,ink,sides)
      tower(x,y,z-2.8,2,r+1,r+1,roof,sides)
      if(near)tower(x,y,z-.9,1,r+.6,r+.6,light,sides)
      tower(x,y,z,.9,r,r,deck,sides)
    }
    function tree(x,y,z,h,leaves=leaf){
      tower(x,y,z,h*.63,h*.1,h*.066,stone,5)
      tower(x,y,z+h*.27,h*.73,h*.29,.3,leaves,6)
      if(close)tower(x,y,z+h*.17,h*.53,h*.36,.3,leaves,6)
    }
    function palace(x,y,z,w,h,ink=ivory){
      box(x,y,z,h,w,w*.6,ink)
      box(x,y,z+h,w*.19,w*1.08,w*.7,roof,0,.3)
      for(let s of [-1,1])for(let t of [-1,1])needle(x+s*w*.46,y+t*w*.27,z,h*1.69,w*.124,ink,enamel)
      if(near){
        for(let k=-3;k<=3;k++)box(x+k*w*.12,y-w*.308,z+h*.2,h*.62,w*.045,1.3,k?glass:light)
        for(let k=0;k<4;k++)box(x,y-w*.31-k*3,z-.3,4.2-k,w*.27,4,ivory)
      }
    }
    function arch(x,y,z,r,width,ink,angle=0){
      ring(x,y,z,r,width,width*1.6,ink,up,angle,0,pi)
      for(const s of [-1,1])box(x+s*r*Math.cos(angle),y+s*r*Math.sin(angle),-22,z+22,width,width*1.6,ink,angle)
    }
    function beam(a,b,w,ink){
      const [x,y,z]=a,dx=b[0]-x,dy=b[1]-y,dz=b[2]-z
      if(Math.abs(dz)<.3)box(x+dx/2,y+dy/2,z-w/2,w,Math.hypot(dx,dy)+w,w,ink,Math.atan2(dy,dx))
      else box(x,y,z,dz,w,w,ink,0,.78,dx,dy)
    }
    // All sites retain a readable silhouette at orbital distance. Place the
    // high-cost supporting architecture only on the visible side of the globe.
    if(detail===0&&no!==41){
      if([3,4,25].includes(no))tower(0,0,-18,88,59,9,enamel,no===25?8:4,.785)
      else if([18,29,35].includes(no)){ring(0,0,55,38,7,9,brass,up);tower(0,0,-10,52,21,13,enamel,6)}
      else if([10,20].includes(no)){tower(0,0,58,29,4,34,enamel,7);tower(0,0,87,27,20,6,ivory,6)}
      else if([6,17,24,28,31,38].includes(no))box(0,0,-20,50,50,24,steel)
      else {tower(0,0,-17,88,25,9,enamel,6);for(const x of [-27,27])tower(x,0,-9,55,11,4,steel,5)}
      tower(0,0,35,5,24,25,light,6)
      continue
    }
    switch(no){
      case 1: // Fluorescent geodes
        radial(11,42,(x,y,a,i)=>{
          const h=52+24*Math.sin(a)+i%3*12
          box(x,y,-17,h,16,19,enamel,a,.65,x*.35,y*.35)
          box(x*1.35,y*1.35,h-17,28,11,13,light,a,.02,x*.14,y*.14)
        })
        needle(0,3,-8,112,17,glass,light,5);break
      case 2:
        dais(0,0,15,55,10);tower(0,0,15,38,38,30,steel,10)
        radial(10,33,(x,y,a,i)=>box(x,y,28,50+i%2*20,13,14,brass,a,.08,x*.24,y*.24))
        ring(0,-32,54,24,5,6,brass,up);ring(0,-36,54,22,2,3,light,up);break
      case 3:case 4:{
        const desert=no===4
        const pyramid=(x,y,r,h)=>{
          for(let i=0;i<7;i++){
            const w=2*r*(1-i/8)
            box(x,y,9+i*h/7,h/7+.2,w,w,i===6?brass:desert?ivory:stone,0,.84)
            if(near)box(x,y,8+i*h/7,1.5,w+.45,w+.45,i%2?brass:enamel)
          }
        }
        dais(0,0,8,68,8)
        if(desert){for(const x of [-29,29])pyramid(x,3,24,39);arch(0,8,38,35,6,brass);ring(0,5,66,25,2.8,5,light,up)}
        else {pyramid(0,0,34,67);radial(4,58,(x,y)=>needle(x,y,4,82,8,steel,light,4),pi/4)}
        break
      }
      case 5:
        dais(0,0,14,57,12);tower(0,0,15,45,29,12,glass,12)
        radial(12,45,(x,y,a)=>box(x,y,12,26,15,12,steel,a,.56,-x*.12,-y*.12))
        for(let i=0;i<6;i++)arch(0,0,16,51,2.3,brass,i*pi/6)
        for(let i=0;i<4;i++)ring(0,0,16+12*i,Math.sqrt(51**2-(12*i)**2),2,2,enamel)
        break
      case 6:
        dais(0,0,8,50,8)
        for(const x of [-27,-9])for(const y of [-9,9])box(x,y,8,43,3,3,brass)
        tower(-18,0,51,22,17,17,steel,12);tower(-18,0,73,11,19,.1,brass,12)
        for(const z of [52,62,72])ring(-18,0,z,17.2,1.4,1,ivory)
        tower(25,0,6,48,5,2.4,steel,6);ring(25,-4,54,21,1.4,2,brass,up)
        for(const y of [-41,-35])box(0,y,8,2,155,1.8,steel)
        if(near)for(let i=-8;i<9;i++)box(i*8,-38,7,1.5,2,13,brass)
        break
      case 7:
        radial(8,54,(x,y,a)=>box(x,y,-15,93+13*Math.sin(a),11,15,stone,a,.12,x*.13,y*.13))
        tower(0,0,-15,65,28,14,glass,8);globe(0,0,53,16,enamel);break
      case 8:
        dais(0,0,9,48,8);block(0,0,8,91,25,25,stone,.785)
        for(const x of [-26,26])box(x,0,7,74,14,29,ivory,0,.44,-x*.3)
        for(const z of [31,56,82])ring(0,0,z,22,2,2.5,brass);break
      case 9:
        dais(0,0,9,46,8);palace(0,0,10,62,22,enamel);needle(0,-5,21,87,15,ivory,steel,4)
        ring(0,-17,63,13,3,4,brass,up);break
      case 10:
        for(const [x,y,z,r] of [[0,6,59,43],[-62,-12,37,20],[55,-21,44,19],[55,47,74,14],[-59,38,64,11]]){
          tower(x,y,z-r,r,3,r,stone,9);tower(x,y,z,3,r,r+2,leaf,9)
          if(!x)palace(0,9,z+3,45,27);else tree(x,y,z+3,r*1.2)
          if(near)radial(6,r*.83,(i,j,a,k)=>tree(x+i,y+j,z+3,6+k*2))
        }break
      case 11:
        dais(0,0,11,45,8);for(let i=0;i<6;i++){
          const r=32-i*3.6,z=12+i*14
          tower(0,0,z,9,r*.69,r*.64,ivory,8);tower(0,0,z+8,2,r,r+1,brass,8);tower(0,0,z+10,5,r,r*.45,steel,8)
          if(near)radial(8,r,(x,y)=>needle(x,y,z+9,5,1.7,brass,light,4))
        }
        needle(0,0,94,24,4,brass,light);break
      case 12:
        dais(0,0,14,51);tower(0,0,15,23,35,33,ivory,16);globe(0,0,39,29,brass)
        radial(12,43,(x,y)=>tower(x,y,14,28,3,3,ivory,6));globe(0,0,90,13,amber);break
      case 13:
        for(const [x,y,r] of [[-20,-5,29],[29,8,20],[7,38,17]]){
          dais(x,y,13,r,12);globe(x,y,15,r*.86,ivory);ring(x,y,19,r*.84,2,3,amber)
        }
        needle(24,-20,0,65,3.5,steel,amber);ring(24,-20,58,14,3,4,ivory,1.1);break
      case 14:
        dais(0,0,18,60,12);palace(0,2,19,52,29,enamel)
        for(const [x,y,h] of [[-46,0,91],[46,0,91],[0,37,117]]){
          tower(x,y,16,h-25,10,5,ivory,8);tower(x,y,h-10,9,6,10,brass,8)
          ring(x,y,h,10,1.7,3,light);needle(x,y,h,13,3,brass,light)
        }
        for(let i=0;i<9;i++)box(0,-20-i*5,5,16-i*1.4,28,5.1,ivory);break
      case 15:
        dais(0,0,13,53,10,ivory);palace(0,4,14,61,38);needle(0,11,44,58,12,ivory,enamel)
        for(const x of [-51,51])needle(x,-18,0,63,8,ivory,brass);break
      case 16:
        for(let i=-2;i<=2;i++)for(const y of [-17,28]){
          const h=58+23*Math.cos(2*i+y)
          block(i*33,y,-11,h+11,15,19,glass);needle(i*33,y,h,16,2,steel,light)
        }break
      case 17:
        for(const x of [-30,30]){tree(x,2,-5,95);box(x,-2,24,17,24,22,ivory);tower(x,-2,41,15,24,.2,x<0?enamel:brass,4,.785)}
        beam([-22,-12,23],[22,-12,23],4,brass);break
      case 18:
        dais(0,0,10,49,12);tower(0,0,10,15,35,25,ivory,12);tower(0,0,25,4,28,29,brass,12)
        for(const x of [-33,33])needle(x,0,11,43,6,ivory,brass)
        ring(0,1,69,44,5,8,brass,1.37);ring(0,1,69,41,1.4,6,light,1.37)
        for(const s of [-1,1])tower(0,0,69,s*13,1,8,glass,8)
        if(near)radial(24,45,(x,y,a)=>box(x,y*.2,68+y*.98,3,5,11,ivory,a));break
      case 19:{
        dais(0,0,16,62,10,ivory);palace(0,0,17,57,27);tower(0,6,34,43,14,7,brass,8)
        radial(10,49,(x,y,a,i)=>needle(x,y,16,32+21*Math.sin(a)+i%2*18,6,ivory,brass))
        radial(9,49,(x,y,a,i)=>{
          const z=97+13*Math.sin(a*3.2),u=x*.48,v=y*.48+6
          beam([0,6,55],[u,v,80],7,brass);beam([u,v,80],[x,y+6,z],4,brass)
          if(near){beam([u,v,80],[x*.68-y*.28,y*.68+x*.28+6,z+13],2.8,brass);beam([u,v,80],[x*.36,y*.36+6,z+18],3,ivory)}
          tower(x,y+6,z-5,7,7+i%3*3,12+i%3*3,enamel,7)
          tower(x,y+6,z+2,5,12+i%3*3,3,leaf,7)
        })
        needle(0,5,71,53,7,brass,light);break
      }
      case 20:{
        // Two independent skylines above a vaulted, exposed undercity.
        for(const s of [-1,1]){
          dais(s*37,0,27,34,8);box(s*37,0,26,3,60,64,steel)
          for(let j=0;j<19;j++){
            const x=s*(14+j%5*11),y=-21+Math.floor(j/5)*15
            const h=13+rand()*19+(j===12?36:0)+j%3*3
            block(x,y,29,h,8,10,s<0?windows:glass,s<0?0:.28)
          }
          if(near)for(let i=0;i<8;i++)needle(s*(5+4*i),-48+2*(i%3),0,16+7*Math.sin(i),3,stone,amber)
        }
        arch(0,-39,4,28,6,stone);arch(0,-42,4,24,1.4,light)
        box(0,-34,30,3,79,5,brass);box(0,29,30,3,79,5,brass)
        tower(0,7,89,15,7,32,ivory,12);tower(0,7,104,5,33,33,brass,12);ring(0,7,107,33,2,3,light)
        radial(7,21,(x,y,a)=>needle(x,y+7,109,13+6*Math.sin(a),4,ivory,brass));needle(0,7,109,32,8,ivory,light);break
      }
      case 21:
        radial(4,37,(x,y,a,i)=>{
          dais(x,y,10,27,[6,8,4,12][i]);block(x,y,11,35+i*8,15,15,[glass,ivory,windows,enamel][i],a)
          if(near)radial(6,17,(u,v,b)=>block(x+u,y+v,10,12+rand()*18,7,7,windows,b))
        },pi/4);break
      case 22:
        for(const s of [-1,1]){
          box(s*44,0,-31,52,58,104,stone,0,.86)
          for(let j=0;j<7;j++){
            const x=s*(31+j%2*20),y=12*j-38
            block(x,y,21,17+4*(j%5),13,16,s<0?glass:windows)
            box(s*19,y,21,2,3,11,s<0?light:amber)
          }
          box(s*13,0,20,2,12,8,ivory)
        }break
      case 23:
        for(const s of [-1,1]){
          box(0,s*32,-16,29,116,30,deck)
          for(let i=0;i<7;i++){
            const h=14+rand()*18,x=16*i-48
            box(x,s*32,13,h,13,21,i%3?enamel:ivory);box(x,s*32,h+13,8,16,24,i%2?brass:enamel,0,.49)
            box(x,s*20,17,4,11,3,i%2?amber:light)
          }
        }
        arch(0,0,12,21,4,brass,up);break
      case 24:
        for(let i=-3;i<=3;i++)box(0,i*7,-24,35,131,6.9,brass)
        for(let i=-2;i<=2;i++)for(let s of [-1,1])tower(27*i,s*24,-10,25,2,2,steel,5)
        tower(-34,5,10,62,4,1,ivory,6);box(13,6,9,22,42,22,stone);box(13,6,31,9,47,26,enamel,0,.38);break
      case 25:
        tower(0,0,-30,66,72,37,stone,13);tower(0,0,36,17,37,27,steel,13)
        ring(0,0,54,25,4,4,amber);tower(0,0,53,1,21,21,brass,16)
        radial(15,52,(x,y,a,i)=>tree(x,y,18,12+i%6*4));break
      case 26:
        dais(0,0,12,53,9);tower(0,0,14,49,12,6,steel,9)
        radial(9,40,(x,y,a,i)=>{
          const h=49+20*Math.sin(a)
          box(x,y,9,h,12,10,enamel,a,.69,-x*.43,-y*.43)
          box(x*.57,y*.57,h+9,13,8,7,brass,a,.78,x*.49,y*.49)
          box(x*1.06,y*1.06,h+22,4,9,7,light,a)
        });break
      case 27:
        dais(0,0,8,52,8);radial(10,33,(x,y,a,i)=>{
          const h=30+i%4*9+19*Math.sin(a)
          block(x,y,9,h,13,14,i%2?glass:windows,a)
          box(x,y,h+10,16,9,11,steel,a,.39,-3,-2)
        })
        block(0,0,8,95,20,23,glass);needle(0,0,99,34,5,ivory,light)
        for(let j=0;j<3;j++)ring(0,0,28+20*j,61-j*7,5,2.5,steel,.13*j,j);break
      case 28:
        box(0,0,-18,31,162,30,deck)
        for(const y of [-13,13])box(0,y,13,.6,158,1,ivory)
        for(let x=-72;x<=72;x+=12)box(x,0,13,.5,6,1.2,ivory)
        tower(-11,36,-12,60,9,6,ivory,8);tower(-11,36,48,11,13,15,glass,8);tower(-11,36,59,3,16,16,brass,8)
        for(let x=14;x<=56;x+=20)box(x,35,-8,32,18,23,steel,0,.77);break
      case 29:
        dais(0,0,10,52);palace(0,7,11,43,34,stone)
        ring(0,1,59,44,13,16,enamel,up,0,pi*.78,pi*2.22)
        for(const x of [-34,34]){needle(x,-2,21,67,9,brass,ivory);ring(x,-2,81,9,2,5,light)}break
      case 30:
        for(const x of [-38,0,38]){
          const h=x?58:88
          box(x,0,-13,h+13,22,21,steel,0,.65);box(x,0,h-15,18,26,22,enamel,0,.78)
          box(x,-12,h-7,3,18,3,light);box(x,0,h+2,4,18,16,stone)
        }break
      case 31:
        for(let i=-4;i<=4;i++)if(i!==0){
          const z=i<0?24:15+4*i
          box(i*21,0,-24,z+24,6,18,steel);box(i*21,0,z,4,21,24,deck)
          for(const y of [-11,11])box(i*21,y,z+4,1.7,21,1.7,brass)
        }break
      case 32:
        dais(0,0,9,53,12);radial(8,34,(x,y,a,i)=>{
          tower(x,y,10,22,13,8,i%2?ivory:glass,8);globe(x,y,32,9,i%2?leaf:enamel)
        })
        for(const a of [0,up])arch(0,0,24,39,2.6,brass,a);break
      case 33:
        dais(0,0,7,59,8);palace(0,0,8,42,29,ivory)
        for(const x of [-36,36]){box(x,0,8,20,27,21,enamel);box(x,0,28,9,32,23,steel,0,.56)}
        globe(0,0,44,11,brass);break
      case 34:
        dais(0,0,9,48,6);radial(3,27,(x,y,a)=>{
          box(x,y,6,78,18,25,stone,a,.61,-x*.36,-y*.36);box(x*.64,y*.64,84,17,10,14,glass,a,.06)
          if(near)box(x,y,4,74,2,28,light,a,.49,-x*.34,-y*.34)
        },up);break
      case 35:
        dais(0,0,9,50,12);tower(0,0,9,62,20,10,ivory,12);tower(0,0,71,11,13,13,light,12);tower(0,0,82,16,16,.4,brass,12)
        radial(7,36,(x,y,a)=>arch(x,y,20,14,3,ivory,a+up));break
      case 36:
        dais(0,0,10,48,6);radial(6,32,(x,y,a,i)=>{
          const h=44+Math.sin(a)*13
          tower(x,y,10,h,8,8,glass,6);tower(x,y,10+h,15,9,.4,enamel,6)
          if(near)for(let k=0;k<3;k++)tower(x,y,15+k*11,1.3,9,9,light,6)
        });break
      case 37:
        dais(0,0,9,48,8);needle(0,0,10,39,12,stone,light)
        tower(0,0,97,8,40,42,steel,8);ring(0,0,97,40,2,2,light)
        radial(8,31,(x,y,a,i)=>tower(x,y,98,-37-i%3*7,9,.24,enamel,5))
        tower(0,0,97,-38,18,.15,brass,6);break
      case 38:
        for(let i=0;i<24;i++){
          const a=i*2.4,r=16+rand()*47,[x,y]=polar(a,r),h=18+rand()*45
          box(x,y,-18,h+18,12,13,stone,a,.84,Math.cos(a)*h*.37,Math.sin(a)*h*.37)
          if(near)box(x,y,-12,h+16,9,8,steel,a,.74,Math.cos(a)*h*.42,Math.sin(a)*h*.42)
        }break
      case 39:
        for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){
          if(Math.abs(i+j)>2)continue
          const x=23*i+11.5*j,y=20*j,h=77-14*Math.max(Math.abs(i),Math.abs(j),Math.abs(i+j))
          tower(x,y,-12,h+12,12,12,steel,6,pi/6);tower(x,y,h,2,12,12,light,6,pi/6);tower(x,y,h+2,4,11,11,stone,6,pi/6)
        }break
      case 40:
        dais(0,0,11,45,6);needle(0,0,10,73,13,steel,brass)
        radial(5,32,(x,y,a,i)=>box(x,y,6,36+8*i,12,15,enamel,a,.33,-x*.47,-y*.47))
        for(let j=0;j<5;j++)ring(0,0,79,19,4,5,brass,1.3,0,j*tau/5,j*tau/5+.99);break
      case 41:
        for(let i=-6;i<=6;i++){
          const x=i*22,h=i%3?39:55
          box(x,0,-36,h+36,22,18,stone,0,.99);box(x,0,h-7,4,22,18.6,brass)
          box(x,0,h,2,22,19,ivory);box(x,0,h+2,1.3,21,2,light)
          if(!(i%3)){
            tower(x,0,h,12,12,12,steel,8);tower(x,0,h+12,3,12,12,amber,8);tower(x,0,h+15,8,15,2,brass,8)
          }
          if(near)for(let j=-2;j<=2;j++)for(const y of [-8,8])box(x+j*4,y,h+2,3,2,3,ivory)
        }break
    }
    yield
    if(!near||no===41)continue
    const natural=[1,6,10,11,13,15,17,24,25,31,32,33,35,38,40].includes(no)
    const count=fast?24:fine?86:close?65:39
    for(let j=0;j<count;j++){
      const a=2.39996*j+.01*no,d=68+8*(j%4)+rand()*5,[x,y]=polar(a,d),h=8+rand()**2*26,w=5+rand()*4,hit=floor(x,y)
      if(!hit.valid||Math.abs(hit.z)>38||y<0&&Math.abs(x)<32)continue
      const z=hit.z
      if(natural){
        if([1,13,31,38,40].includes(no))needle(x,y,z-7,h*.72,w*.6,stone,no===1?enamel:steel,5)
        else tree(x,y,z-3,h)
      }else if([4,9,14,18,19,29,37].includes(no))needle(x,y,z-9,h+9,w,ivory,enamel)
      else{
        box(x,y,z-9,12,w+5,w+6,deck,a)
        block(x,y,z+3,h,w,w*1.28,no%3?windows:glass,a)
      }
    }
    yield
  }
}
