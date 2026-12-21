'use strict'

// Terrain, terraces, mantle, stations and conduits share the same depth buffer.
const vaneWorldShaders = (() => {
  const vs=`#version 300 es
    precision highp float;
    layout(location=0) in vec3 pos;
    layout(location=1) in vec2 texCoord;
    layout(location=2) in vec4 info;
    layout(location=3) in float seed;
    layout(location=4) in vec2 extra;
    uniform mat3 rotation;
    uniform vec3 pitch;
    uniform sampler2D terrain;
    uniform float focusLevel;
    uniform vec2 scale, pan;
    uniform float time,apart;
    uniform vec4 gates,pending,refused;
    uniform vec3 centers[24];
    out vec3 P, objectP, reliefNormal;
    out vec2 uv;
    out vec4 attr;
    out float material,buildingStyle;
    flat out float zone;
    void main(){
      vec3 local=pos;
      if(info.w<1.5)local-=normalize(pos)*dot(extra,vec2(1.-smoothstep(2.,3.,focusLevel),1.-smoothstep(3.,4.,focusLevel)));
      reliefNormal=vec3(0.);
      if(info.w<.5){
        vec3 radial=normalize(pos);
        local+=radial*(info.z*(1.-smoothstep(0.,1.,focusLevel))+seed*(1.-smoothstep(1.,2.,focusLevel)));
        #ifndef LIGHT_RENDER
        vec3 east=normalize(vec3(radial.z+.000001,0.,-radial.x));
        vec3 north=cross(radial,east);
        float mip=clamp(2.18-.97*min(2.,focusLevel),.0,2.2);
        vec2 stepUV=exp2(mip)/vec2(textureSize(terrain,0));
        float dx=textureLod(terrain,texCoord-vec2(stepUV.x,0.),mip).r-textureLod(terrain,texCoord+vec2(stepUV.x,0.),mip).r;
        float dy=textureLod(terrain,texCoord+vec2(0.,stepUV.y),mip).r-textureLod(terrain,texCoord-vec2(0.,stepUV.y),mip).r;
        float grad=.033/max(.0001,stepUV.x);
        reliefNormal=rotation*normalize(radial+grad*(east*dx/max(.24,length(radial.xz))+north*dy));
        #endif
      }
      if(info.w<1.5){
        vec3 center=centers[int(info.x+.5)];
        vec3 uvw=rotation*normalize(pos);
        vec4 flow=max(vec4(0.),vec4(dot(uvw,vec3(-.71,.4,.59)),dot(uvw,vec3(-.75,-.39,.53)),dot(uvw,vec3(.76,.42,.5)),dot(uvw,vec3(.76,-.43,.5))));
        flow*=flow;
        float motion=dot(flow*flow*flow,gates*-.014+pending*.009+refused*.046);
        local+=center*(apart*(.258+.069*sin(info.x*3.81+1.3)))+normalize(pos)*motion*exp(-max(0.,info.y)*15.);
      } else if(info.w>3.5){
        local+=centers[int(info.x+.5)]*(apart*(.258+.069*sin(info.x*3.81+1.3)));
        if(info.w<6.5)local-=normalize(pos)*(seed+.006)*(1.-smoothstep(1.1,1.89,focusLevel));
      } else if(info.w>2.5){
        float w=time*(.009+.011*seed);
        local.xy=mat2(cos(w),sin(w),-sin(w),cos(w))*local.xy;
        local*=1.+.016*sin(seed*195.+time*.22)+apart*.09;
      }
      buildingStyle=info.w>3.5?extra.y:0.;P=rotation*local;objectP=info.w==3.?pos:local;attr=info;uv=texCoord;material=seed;zone=info.x;
      float top=P.y*pitch.x+(P.z-pitch.z)*pitch.y;
      float front=-P.y*pitch.y+(P.z-pitch.z)*pitch.x+pitch.z;
      float depth=1.-front*.155;
      gl_Position=vec4(vec2(P.x,top)*scale+pan*depth,-front*.42,depth);
    }`
  const fs=`#version 300 es
    precision highp float;
    in vec3 P,objectP,reliefNormal;
    in vec2 uv;
    in vec4 attr;
    in float material,buildingStyle;
    flat in float zone;
    uniform sampler2D land,noiseTex;
    uniform vec3 pitch;
    uniform vec4 gates,phase,pending,refused;
    uniform float time,apart,marked,highlight,glow,exposure,maskUI,selectMode,rerouted,focusLevel;
    uniform vec2 viewport;
    out vec4 o;
    const vec3 key=vec3(-.692,.709,.128);
    float sat(float x){return clamp(x,0.,1.);}
    uniform vec3 districtInk[DISTRICT_COUNT];
    vec4 pickColor(float id){return vec4(id/255.,0.,0.,1.);}
    vec3 skyline(int kind, vec3 n, vec3 v, vec3 signal){
      // Allow light to graze the stepped roofs and give each city a distinct alloy.
      vec3 tint=districtInk[kind-7];
      float side=sat(dot(key,n)),edge=pow(1.-abs(dot(n,v)),3.);
      float sun=.31+.78*side,roof=smoothstep(.996,.9999,attr.z);
      float gloss=pow(sat(dot(reflect(-key,n),v)),26.);
      float patina=texture(noiseTex,objectP.xz*2.8+vec2(objectP.y*1.86,0.)).g;
      vec3 metal=vec3(.102,.137,.172)+.1*tint;
      vec3 gold=vec3(.91,.576,.217);
      vec3 light=tint*(1.04+.14*sin(time*1.8+float(kind)));
      int ink=int(attr.y+.5);
      vec3 albedo=metal,emission=vec3(0.);
      if(ink==1) albedo=vec3(.79,.81,.78)+tint*.08;
      if(ink==2) albedo=gold;
      if(ink==3) albedo=.41*tint+vec3(.048,.064,.108);
      if(ink==4) emission=light+.18*signal;
      if(ink==5 || ink==6){
        float u=fract(uv.x*(ink==6?4.:3.)),y=attr.z*11.;
        float bars=smoothstep(.08,.17,u)*(1.-smoothstep(.74,.88,u));
        float win=bars*smoothstep(.34,.45,fract(y))*(1.-smoothstep(.74,.85,fract(y)));
        float openPane=step(.33,fract(floor(uv.x*3.)*33.62+floor(y)*.73+floor(objectP.y*160.)*.28));
        float mid=mix(.31,win*(.24+.85*openPane),smoothstep(1.1,2.9,focusLevel));
        albedo=ink==6?vec3(.047,.143,.22)+.28*tint:metal*.64;
        vec3 lamps=mix(1.22*tint,vec3(1.,.54,.18),step(.5,fract(floor(objectP.x*137.)*.73)));
        emission=(.13*signal+lamps)*mid*(1.-roof)*smoothstep(.18,.52,attr.z);
        if(ink==6)emission+=.34*tint*edge;
      }
      if(ink==7)emission=vec3(1.45,.54,.093)*(1.+.28*patina);
      if(ink==8)albedo=vec3(.064,.068,.094);
      if(ink==9){
        albedo=vec3(.18,.217,.229);
        emission=tint*.33*step(.924,fract(uv.x*4.))*(1.-roof);
      }
      if(ink==10)albedo=vec3(.19,.57,.24)*(.68+.9*patina);
      vec3 outColor=albedo*sun*(.77+.42*patina)+emission;
      outColor+=tint*(.043+.044*patina)*smoothstep(1.,2.6,focusLevel);
      outColor+=gloss*(ink==2?gold:tint)*.76+edge*(.058+.18*side)*tint+.022*tint;
      if(abs(marked-46.-float(kind))<.1)outColor+=.26*highlight*tint;
      return outColor;
    }
    void main(){
      int kind=int(attr.w+.5);
      if(selectMode<-.5){
        float a=kind==1?.38:kind==0?.44:.29;
        o=vec4(kind==1?vec3(.96,.66,.32):kind==4?vec3(.96,.86,.51):vec3(.24,.98,.83),a);
        return;
      }
      float camDist=1.-pitch.z*.155;
      vec3 V=normalize(vec3(0.,-pitch.y*camDist,pitch.z*.155+pitch.x*camDist)-P*.155);
      vec3 R=normalize(P),N=normalize(cross(dFdx(P),dFdy(P)));
      bool inside=kind==0&&dot(R,V)<-.23;
      if(selectMode>.5){o=pickColor(inside?0.:kind>=2?49.+float(kind-2):zone+1.+24.*float(kind));return;}
      N=dot(N,V)<0.?-N:N;
      vec3 D=normalize(objectP);
      float lambert=dot(key,R),ndv=sat(abs(dot(R,V))),occlusion=.78+.22*ndv;
      float night=1.-smoothstep(-.34,.40,lambert);
      float light=smoothstep(-.36,.92,lambert);
      float h=attr.z,edge=exp(-abs(attr.y)*40.);
      float rr=max(.012,length(P.xy));
      vec2 ray=P.xy/rr;
      vec4 directions=vec4(-.866*ray.x+.50*ray.y,-.86*ray.x-.51*ray.y,.848*ray.x+.525*ray.y,.86*ray.x-.51*ray.y);
      vec4 cone=smoothstep(vec4(.37),vec4(.982),directions);
      vec4 port=pow(max(vec4(0.),directions),vec4(12.));
      vec3 noise=texture(noiseTex,uv*vec2(5.,3.)).rgb;
      float rough=texture(noiseTex,uv*vec2(21.,12.)).g;
      vec2 pg=gl_FragCoord.xy/viewport.xy;
      // For providers the wave travels from the lip into the core. The two
      // client fronts travel from the core to the left-facing exposed seams.
      float s=clamp(rr*.88+.18*(noise.r-.5),0.,1.);
      vec4 dist=vec4(s,s,1.-s,1.-s);
      vec4 lead=abs(fract(dist*.94-phase+.5)-.5);
      vec4 pulse=exp(-lead*lead*134.);
      vec4 fx=(.32+1.36*pulse)*gates*cone;
      vec4 standby=pending*port*(.63+.14*sin(time*2.4));
      vec4 damaged=refused*cone;
      float tintA=(1.-rerouted)*fx.x+fx.z,tintB=fx.y+fx.w+rerouted*fx.x;
      vec3 signal=(vec3(.22,1.,.68)*tintA+vec3(.17,.56,1.)*tintB+
          vec3(.72,.4,1.)*dot(standby,vec4(1.))*smoothstep(.53,.99,rr)+vec3(1.,.33,.068)*dot(damaged,vec4(1.)))*glow;
      float mark=abs(marked-(kind>=2?48.+float(kind-2):zone+24.*float(kind)))<.1?highlight:0.;
      float central=1.-smoothstep(.05,.63,length(pg-vec2(.5,.51))*2.4);
      float upFacing=max(dot(N,key),0.);
      vec3 color=vec3(0.);
      vec3 rim=vec3(.43,.87,1.);
      float lower=pow(1.-ndv,4.)*(.056+light*.87);
      if(inside){
        float reflected=pow(sat(noise.b*rough+.16),3.);
        color=vec3(.006,.011,.014)+vec3(.056,.13,.105)*reflected+signal*.012;
        color+=vec3(.25,.52,.68)*light*smoothstep(.78,1.01,rr)*.36;
      }else if(kind==0){
        float mid=smoothstep(.05,.97,focusLevel),close=smoothstep(1.02,1.99,focusLevel);
        vec3 ground=texture(land,uv,mix(-.12,-.60,mid)).rgb;
        ground=mix(ground,textureLod(land,uv,1.72).rgb,(1.-mid)*.15);
        vec3 smoothN=normalize(reliefNormal);
        float day=clamp(.76*lambert+.24*dot(smoothN,key)+.197,0.,1.);
        float gloss=max(0.,ground.b-ground.r-.08)*3.4;
        float glint=pow(max(dot(normalize(key+V),R),0.),38.)*gloss;
        float summit=smoothstep(1.,1.19,length(objectP));
        float detail=1.+(.13+.21*mid)*(rough-.5)+.21*(noise.g-.5);
        float water=smoothstep(.025,.188,ground.b-ground.r)*smoothstep(.076,.215,ground.g);
        float snow=smoothstep(.46,.84,ground.b)*smoothstep(.35,.61,ground.g);
        if(focusLevel>.015){
          vec2 uv1=uv*vec2(8.5,4.3)+.041*noise.rb;
          vec3 ridged=texture(noiseTex,uv1,-.53).rgb;
          vec3 grit=texture(noiseTex,uv1*2.94+ridged.rb*.089,-.65).rgb;
          float veins=pow(sat(1.-abs(ridged.r+.22*grit.b-.579)*5.35),2.5);
          float stone=1.-water*.93;
          float cliffLight=clamp((.83+1.06*ridged.g+.4*grit.b)*.64,.35,1.47);
          float sand=clamp(ground.r-ground.b,0.,.53)*1.8;
          ground*=mix(1.,cliffLight,mid*.65*stone);
          ground+=mid*(.046+.045*close)*veins*stone*vec3(.93,.92,.84);
          float shoal=water*smoothstep(.22,.61,ground.g)*(1.-snow);
          ground+=vec3(.046,.158,.143)*shoal*(.52+veins)*mid;
          if(focusLevel>1.){
            vec2 uv2=uv1*5.16+.067*ridged.br;
            vec3 sharp=texture(noiseTex,uv2,-.74).rgb;
            float grainDetail=dot(sharp-vec3(.5),vec3(.36,.82,.29));
            float high=(ridged.r-.5)*.67+(grit.b-.5)*.37+grainDetail*.35;
            vec2 rUV=uv*vec2(41.,16.)+vec2(uv.y*8.,uv.x*3.)+.025*ridged.br;
            vec3 sediment=texture(noiseTex,rUV,-.62).rgb;
            float coarse=dot(sediment,vec3(.24,.13,.42))+.12*high;
            float spine=pow(sat(1.-abs(coarse-.392)*7.),2.);
            float beds=fract(uv.y*131.+uv.x*43.+coarse*1.55+4.4*dot(smoothN,R));
            float seam=exp(-abs(beds-.5)*22.);
            float incline=1.-smoothstep(.56,.988,dot(smoothN,R));
            float slope=clamp(-.57*dFdy(spine)-.77*dFdx(spine),-.21,.25);
            day=clamp(day+close*stone*slope*(.43+.57*incline)*smoothstep(-.17,.61,lambert),0.,1.08);
            detail+=close*stone*(.18*(spine-.42)+incline*(.07-.26*seam));
            float wind=sin(uv1.y*153.+.7*noise.b+8.2*ridged.b+sharp.r*1.16);
            detail+=close*(stone*(.32*grainDetail+wind*sand*.089)+water*.105*(grit.r-.56));
            float fissure=exp(-abs(ridged.r+.16*grit.b+.07*sharp.r-.64)*72.);
            ground=mix(ground,vec3(.17,.38,.47),fissure*snow*close*.53);
            float surf=pow(sat(1.-abs(ground.g-.433)*7.7),3.)*water*(1.-snow)*smoothstep(.36,.66,grit.r);
            ground+=vec3(.19,.21,.19)*surf*close;
          }
        }
        vec3 weather=texture(noiseTex,uv*vec2(6.,8.)+vec2(time*.0013,0.)+noise.br*.11,-.34).rgb;
        float thin=smoothstep(.53,.845,weather.r*.72+weather.b*.28+.13*(rough-.5));
        float clouds=thin*(.16+gloss*.27+.32*weather.b)*smoothstep(.005,.105,attr.y)*(1.-close*.44);
        ground=mix(ground,vec3(.95,.976,1.),clouds);
        color=ground*(vec3(.054,.071,.093)+vec3(1.34,1.16,1.06)*day)*detail*occlusion;
        color*=.88+.20*light+.096*summit;
        color+=glint*vec3(.96,.80,.57)*.55+vec3(.017,.041,.072)*light;
        color+=vec3(.24,.49,.71)*pow(1.-ndv,2.8)*(.064+light*.73)+rim*lower*.53;
        color+=vec3(.25,.67,.97)*pow(1.-ndv,12.)*light*.34;
        float speck=smoothstep(.62,.765,rough)*smoothstep(.46,.64,noise.b);
        float towns=smoothstep(.46,.68,noise.r)*smoothstep(.34,.52,weather.g)*smoothstep(.12,.36,ground.r);
        float flicker=texture(noiseTex,uv*vec2(8.7,5.4),-.7).g;
        float lamps=.073*speck+smoothstep(.635,.81,flicker)*(.54+.89*speck);
        if(focusLevel>.03){
          float points=texture(noiseTex,uv*vec2(29.5,16.1)+.03*weather.br,-.39).g;
          float vein=smoothstep(.52,.795,noise.b)*exp(-abs(flicker-.53)*18.);
          lamps+=mid*smoothstep(.603,.83,points)*(.86+1.45*close)*vein;
        }
        color+=(lamps+.012)*vec3(1.,.493,.15)*night*towns*2.47;
        if(focusLevel>.045){
          vec2 pos=uv*vec2(1024.,512.);
          vec2 d=pos-vec2(611.,282.),e=pos-vec2(631.,272.),f=pos-vec2(641.,268.);
          float metro=exp(-dot(d,d)*.028)+exp(-dot(e,e)*.056)+exp(-dot(f,f)*.050);
          vec2 line=pos-vec2(600.,288.);
          float lengthway=dot(line,vec2(.894,-.447));
          float road=abs(dot(line,vec2(.447,.894))+.43*sin(lengthway*.73)+.38*sin(lengthway*.27)+.43*(flicker-.5));
          float route=exp(-road*6.3)*smoothstep(0.,9.,lengthway)*(1.-smoothstep(44.,55.,lengthway));
          vec3 lamp=vec3(1.,.48,.165);
          vec3 beacon=lamp*(.12*metro+route*.64)+signal*(.089*metro+.58*route);
          color+=night*mid*beacon*(.41+.81*rough);
        }
        if(focusLevel>2.){
          float deep=smoothstep(2.,3.4,focusLevel),micro=smoothstep(3.,4.,focusLevel);
          vec2 tile=vec2(uv.x*22.+uv.y*4.,uv.y*13.-uv.x*6.);
          vec3 valleys=texture(noiseTex,tile+.024*noise.rb,-.58).rgb;
          vec3 scree=texture(noiseTex,tile*3.37+.041*valleys.rb,-.68).rgb;
          vec3 grit=texture(noiseTex,tile*8.21+scree.rb*.033,-.61).rgb;
          float height=valleys.r+.51*scree.r+.21*grit.b;
          float ridge=1.-abs(fract(height*1.62+.42*valleys.g)-.5)*2.;
          float stone=1.-water*.98;
          float peak=pow(sat(ridge),3.2);
          float fine=dot(grit,vec3(.32,.57,.11))-.48;
          float steep=1.-sat(dot(R,smoothN));
          float face=clamp(.47+1.10*dot(normalize(.14*N+.86*smoothN),key),.14,1.04);
          float exposure2=smoothstep(.0,.31,day);
          float snowLine=(.7*snow+.6*smoothstep(.45,.62,abs(D.y))+.33*summit+.28*(height-.86)-.58*steep);
          float frost=smoothstep(.34,.86,snowLine)*stone;
          vec3 chalk=mix(vec3(.62,.75,.82),vec3(.98,.988,.996),face);
          float shadowRidge=clamp(.59-.48*dFdx(peak)-.62*dFdy(peak)+.14*valleys.g,.38,1.);
          float ravine=exp(-abs(valleys.r+.33*scree.r+.09*grit.r-.68)*86.);
          vec3 base=mix(ground,vec3(.25,.225,.211)*(1.13+valleys.r*.6),stone*.16);
          base=mix(base,chalk,frost*(.93-.35*ravine));
          float uplift=clamp(.04+1.03*day+.13*face,.08,1.16);
          float relief=.72+.38*shadowRidge+.29*(scree.r-.46)+.17*fine+.075*(valleys.g-.45);
          vec3 solid=base*relief*uplift*(.65+.44*face+.075*peak);
          color=mix(color,solid,deep*stone*(.43+.38*exposure2));
          float iceEdge=exp(-abs(valleys.b+.2*grit.b-.58)*114.);
          color+=vec3(.058,.105,.168)*frost*(1.-face)*deep;
          color*=1.-.28*iceEdge*frost*deep;
          color*=1.+deep*stone*(.38*fine+.08*(ridge-.45)+.53*(shadowRidge-.68)+micro*(.25*(grit.g-.46)+.38*(scree.g-.48)));
          vec2 tideUV=uv*vec2(31.,99.)+vec2(time*.0014,-time*.0047)+.08*valleys.br;
          float waves=texture(noiseTex,tideUV,-.76).g;
          float foam=water*(1.-snow)*smoothstep(.42,.72,ground.g)*smoothstep(.49,.72,waves)*.58;
          color+=deep*(vec3(.043,.119,.177)*water*(.54+waves)*day+vec3(.29,.43,.48)*foam);
          color+=deep*stone*vec3(.035,.047,.058)*steep;
          float atmospheric=deep*(.22+.65*pitch.y)*smoothstep(.01,.45,P.y)*smoothstep(.03,.79,snow+.45*water);
          color=mix(color,vec3(.38,.56,.69),atmospheric*.47);
          float fault=abs(valleys.r+grit.r*.11+noise.b*.10-.64);
          float channel=exp(-fault*43.)*frost;
          color+=frost*vec3(.123,.147,.166)*deep*(.51+.55*face)-deep*channel*vec3(.071,.049,.034);
        }
        float border=exp(-abs(attr.y)*145.);
        color=mix(color,color*vec3(.45,.56,.65),edge*.75);
        color+=vec3(.053,.18,.112)*(border*.57+edge*.13)*(.46+noise.g);
        color+=signal*(.11*edge+.64*border+.022+.67*speck*towns)*(.65+noise.r);
        color+=mark*(.31*ground+vec3(.18,.49,.38)*(edge+.14));
      }else if(kind==1){
        float cliff=uv.x*1.61+uv.y*.71;
        vec3 strata=texture(noiseTex,vec2(cliff*14.,h*.46)+D.xy*.45).rgb;
        vec3 crosscut=texture(noiseTex,vec2(uv.x*9.-uv.y*10.,h*1.55)+.21*strata.rb).rgb;
        float bands=pow(sat(1.-abs(crosscut.r-.42)*3.),4.);
        float fac=clamp(.24+.77*upFacing+.25*lambert,.12,1.);
        float basalt=(.21+.83*strata.g+.37*crosscut.r)*(.59+.31*bands);
        vec3 stone=mix(vec3(.086,.108,.117),vec3(.347,.314,.273),noise.b);
        color=stone*basalt*fac*(1.48-h*1.15)+vec3(.006,.012,.016);
        float layers=abs(fract(12.8*h+.26*strata.r+.17*crosscut.r)-.5);
        float cleave=pow(sat(1.-layers*5.4),2.);
        float columns=1.-smoothstep(.008,.086,abs(fract(cliff*192.+.7*strata.g+crosscut.g*.12)-.5));
        color*=1.+(.68*cleave-.43*columns+.23*(crosscut.g-.47));
        if(focusLevel>.01){
          vec2 stoneUV=vec2(uv.x*22.-uv.y*18.,h*1.4)+vec2(strata.b*.018,crosscut.r*.21);
          vec3 debris=texture(noiseTex,stoneUV,-.59).rgb;
          float schist=abs(fract(h*26.+strata.b*1.31+crosscut.r+debris.g*.175)-.5);
          float split=min(1.,exp(-schist*25.)*(.7+debris.r));
          float weight=smoothstep(.12,1.93,focusLevel);
          color+=vec3(.132,.114,.105)*(.36+fac)*debris.g*abs(debris.r+.36)*weight;
          color*=1.+weight*(.39*(debris.g-.5)-.57*split);
          color+=weight*split*signal*pow(debris.b,4.)*.65;
        }
        float cavity=smoothstep(.07,.94,h);
        float mineral=(strata.r*.48+crosscut.b*.7);
        float leak=pow(sat(mineral-.055),4.)*(.055+.83*cavity);
        color+=(vec3(.16,.63,.25)+.35*signal)*leak;
        color+=vec3(.041,.119,.072)*cavity*strata.g*(.7+bands+cleave*.41);
        color+=signal*(.024+.59*leak+.25*bands*strata.b+.92*exp(-h*23.))*(.42+strata.g);
        color+=vec3(.42,.57,.54)*exp(-h*24.)*(.25+light)*strata.r;
        if(focusLevel>2.){
          float local=smoothstep(2.,3.48,focusLevel);
          vec2 cutUV=vec2((uv.x-uv.y)*32.,h*2.7);
          vec3 shifts=texture(noiseTex,cutUV*.72+strata.br*.061,-.6).rgb;
          vec3 gravel=texture(noiseTex,cutUV*2.1+shifts.br*.026,-.81).rgb;
          float stoneBand=abs(fract(42.*h+2.43*strata.b+crosscut.r*.58+shifts.b*.51+gravel.r*.18)-.54);
          float quartz=smoothstep(.28,.47,stoneBand);
          float crevice=1.-smoothstep(.01,.128,stoneBand);
          float under=exp(-abs(fract((uv.x*1261.+uv.y*126.)+.8*gravel.b+.41*shifts.r+h*.41)-.49)*26.);
          float cut=.74+.27*shifts.r+.36*(gravel.g-.25)+.23*quartz-.36*crevice-.23*under;
          color*=mix(1.,cut,local);
          color+=local*vec3(.129,.118,.095)*quartz*(.18+fac)*gravel.g*(1.15-h);
          color+=local*vec3(.06,.34,.195)*cavity*pow(sat(1.05*shifts.b),4.)*(.12+under+crevice);
          color+=local*signal*(.12*quartz+.47*under)*pow(shifts.b,2.5);
        }
        color+=mark*vec3(.082,.57,.47)*(.3+leak);
      }else if(kind==2){
        vec2 v=uv*vec2(3.,1.5)+vec2(time*.0016,-time*.0022);
        vec3 billow=texture(noiseTex,v).rgb;
        vec3 filament=texture(noiseTex,v*2.+billow.rb*.106).rgb;
        float cloud=sat(.64*billow.r+.54*filament.b+.26*noise.b+.07*rough-.212);
        float plume=pow(cloud,2.2)*(.33+.67*ndv);
        float fiss=exp(-abs(billow.b+filament.r*.32-.65)*30.);
        float heat=smoothstep(.49,.81,cloud)*(.31+.83*filament.r);
        float lava=smoothstep(.36,.76,billow.b+.38*filament.g-.027);
        vec3 cold=vec3(.24,.54,.28),warm=vec3(.96,.56,.38);
        vec3 mantle=mix(cold,warm,smoothstep(.07,.84,lava)*.92);
        color=vec3(.049,.06,.054)+mantle*(.29*plume+.46*heat)+vec3(.084,.11,.105)*noise.g;
        color+=vec3(.124,.52,.124)*(plume+.31*fiss)*(.1+.68*noise.b)*smoothstep(.42,.84,filament.r);
        float level=smoothstep(.08,1.91,focusLevel);
        if(focusLevel>.01){
          vec3 fold=texture(noiseTex,uv*vec2(19.,9.)+.056*filament.br,-.55).rgb;
          float coreRock=sat(.84*fold.r+.24*noise.b+.23*rough-.11);
          float cracks=exp(-abs(coreRock-.49)*56.)*pow(sat(1.22*fold.g),2.);
          float crust=smoothstep(.55,.69,coreRock)*.58;
          color*=1.+level*(.45*(fold.g-.5)-crust);
          color+=level*(mantle+signal*.41)*(.19+.64*plume)*cracks;
        }
        color+=signal*(.11+.72*plume+.45*fiss)+vec3(.08,.23,.10)*dot(gates,vec4(.21))*cloud;
        if(focusLevel>2.){
          float amount=smoothstep(2.,3.94,focusLevel);
          vec3 caldera=texture(noiseTex,uv*vec2(39.,22.)+.12*noise.br,-.57).rgb;
          vec3 vein=texture(noiseTex,uv*vec2(98.,49.)+.02*caldera.rb,-.77).rgb;
          float fissure=exp(-abs(.32*vein.b+.69*caldera.r+.18*noise.r-.65)*115.);
          float basalt=smoothstep(.46,.67,.57*caldera.b+.42*noise.r+.19*vein.r);
          color*=1.+amount*(.38*(vein.g-.49)-.53*basalt+.22*(caldera.r-.5));
          color+=amount*(mantle+signal)*(.23+.27*cloud)*fissure;
        }
        color+=mark*vec3(.048,.19,.12)*(.43+.78*cloud);
        color*=.68+.32*ndv;
      }else if(kind>=7){
        vec3 viewRay=normalize(vec3(0.,-pitch.y,pitch.x)-P*.155);
        vec3 faceNormal=normalize(cross(dFdx(P),dFdy(P)));
        color=skyline(kind,faceNormal,viewRay,signal);
      }else if(kind>=5){
        bool primary=kind==5;
        float f=primary?phase.z:phase.w;
        float w=primary?gates.z:gates.w;
        float at=1.-uv.x;
        float flow=abs(fract(at-f+.5)-.5);
        float echo=abs(fract(at-f+.96)-.5);
        float pair=(primary?smoothstep(.85,.99,w):smoothstep(.80,.94,w));
        float peak=exp(-flow*flow*510.)+pair*.81*exp(-echo*echo*605.);
        float pendingState=primary?pending.z:pending.w;
        float denied=primary?refused.z:refused.w;
        vec3 pulse=primary?vec3(.15,.98,.68):vec3(.22,.63,1.);
        float span=attr.y;
        vec3 glowColor=pulse*w*(.47+peak*1.84)+vec3(.69,.38,1.)*pendingState*(.68+.24*sin(3.67*time));
        glowColor+=vec3(1.,.31,.05)*denied*(.29+.81*step(.53,fract(at*13.)));
        vec3 pipe=vec3(.12,.15,.17)*(.68+.18*cos(uv.x*243.)+.47*step(.7,span));
        vec3 border=vec3(.67,.43,.18)*(.25+.58*step(.84,fract(at*21.)));
        color=pipe+glow*glowColor*(.11+.89*max(0.,span))+.51*border*max(0.,span);
        color+=vec3(.34,.63,.51)*w*peak*max(0.,span)+vec3(.064,.11,.102)*step(.51,span);
        if(abs(marked-46.-float(kind))<.1)color+=vec3(.27,.78,.57)*highlight;
      }else if(kind==4){
        float deep=smoothstep(2.,3.,focusLevel),close=smoothstep(3.,4.,focusLevel);
        float noiseID=fract(attr.y*17.73);
        float roof=smoothstep(.997,.9999,h),foundation=1.-smoothstep(.27,.68,h);
        vec3 alloy=mix(vec3(.072,.105,.138),vec3(.31,.27,.223),noiseID);
        float lit=.38+.5*upFacing+.09*noise.g;
        float column=fract((uv.x*21341.+uv.y*19991.)*3.72);
        float segment=h*(6.+floor(attr.y*9.));
        float window=step(.59,fract(segment))*smoothstep(.08,.21,column)*(1.-smoothstep(.67,.83,column));
        float hot=step(.31,fract(134.98*noiseID+73.31*floor(segment)+.44*floor(column*4.)));
        float band=smoothstep(.81,.92,fract(segment));
        float strips=1.-smoothstep(.04,.145,abs(column-.21));
        float litPane=(.18+.72*window*hot+.50*band+.21*strips)*(1.-.92*foundation);
        float antenna=step(3.5,buildingStyle);
        vec3 lampColor=mix(vec3(1.,.54,.205),vec3(.44,.86,1.),step(.79,noiseID));
        float capLight=(.07+.34*noiseID)*(.5+.32*noise.r)+.17*strips;
        float flux=mix(litPane*mix(.17,1.,attr.y),capLight,roof);
        float pulse=.62+.38*cos(time*4.71+52.*attr.y);
        color=alloy*lit*(.61+.28*band+.23*roof)+lampColor*flux*(.44+.62*night);
        color+=deep*lampColor*(.15*band+.064*strips+.27*roof*noiseID)*night;
        color+=signal*(.059+.61*litPane+.21*roof+.31*strips)*(.54+.46*attr.y);
        color+=antenna*(vec3(1.,.49,.22)+signal)*(.56+.56*pulse)+mark*vec3(.48,.73,.57);
      }else{
        color=mix(vec3(.10,.139,.153),vec3(.47,.35,.23),material)*(.20+upFacing*.89)*(.66+.64*rough+.82*(noise.b-.5))+vec3(.017,.029,.034)+signal*.085+mark*vec3(.14,.42,.33);
        if(focusLevel>1.75){
          vec2 q=vec2(objectP.x+.62*objectP.z,objectP.y-.63*objectP.z);
          vec3 chip=texture(noiseTex,q*7.24,-.61).rgb;
          vec3 grit=texture(noiseTex,q*26.+.09*chip.rb,-.61).rgb;
          float split=1.-smoothstep(.012,.083,abs(.58*chip.b+.47*grit.r-.46));
          float crack=smoothstep(.4,.75,chip.r+.21*grit.g)*split;
          float deep=smoothstep(1.75,3.65,focusLevel);
          float glint=pow(1.-sat(dot(N,V)),2.2);
          color*=1.+deep*(.68*(chip.g-.42)+.57*(grit.g-.47)-.41*split);
          color+=deep*(.06+crack)*(vec3(.12,.36,.23)+signal*.35)*(.18+.79*glint);
        }
      }
      float quiet=maskUI*(.38*central+.10+.39*(1.-smoothstep(.08,.205,min(pg.y,1.-pg.y))));
      color*=exposure*(1.-quiet);
      color=color/(vec3(1.)+max(color-.78,vec3(0.))*.85);
      o=vec4(color,1.);
    }`
  // Software WebGL needs a smaller shader. Its relief mesh, camera, timeline,
  // picking pass and plate controls are identical to the main renderer.
  const fsLite=fs.slice(0,fs.indexOf('    void main()'))+`
    void main(){
      int kind=int(attr.w+.5);
      if(selectMode<-.5){
        float a=kind==1?.38:kind==0?.44:.29;
        o=vec4(kind==1?vec3(.96,.66,.32):kind==4?vec3(.96,.86,.51):vec3(.24,.98,.83),a);
        return;
      }
      vec3 R=normalize(P);
      float facingView=R.z*pitch.x-R.y*pitch.y;
      bool back=kind==0&&facingView<-.08;
      if(selectMode>.5){o=pickColor(back?0.:kind>=2?49.+float(kind-2):zone+1.+24.*float(kind));return;}
      float facing=dot(key,R),day=sat(facing+.18),t=attr.z;
      float r=length(P.xy)+.00001;
      vec2 dir=P.xy/r;
      vec4 ch=smoothstep(vec4(.48),vec4(.98),vec4(-.87*dir.x+.5*dir.y,-.86*dir.x-.51*dir.y,.85*dir.x+.53*dir.y,.86*dir.x-.51*dir.y));
      vec4 progress=abs(fract(vec4(r,r,1.-r,1.-r)*.86-phase+.5)-.5);
      vec4 speed=ch*gates*(.27+1.19*(1.-smoothstep(vec4(0.),vec4(.144),progress)));
      vec3 signal=(vec3(.19,1.,.68)*(speed.z+(1.-rerouted)*speed.x)+vec3(.14,.53,1.)*(speed.y+speed.w+rerouted*speed.x)
        +vec3(.65,.42,.98)*dot(pending,ch*ch)*smoothstep(.53,.91,r)*.81+vec3(1.,.31,.073)*dot(refused,ch))*glow;
      vec3 noise=texture(noiseTex,uv*vec2(5.,3.)).rgb;
      float focus=smoothstep(.12,1.86,focusLevel);
      vec3 color;
      if(back){
        color=vec3(.014,.03,.032)*(.45+noise.b)+vec3(.064,.174,.225)*day*smoothstep(.78,1.01,r);
      }else if(kind==0){
        vec3 ground=texture(land,uv,.13-.72*focus).rgb;
        vec3 rock=texture(noiseTex,uv*vec2(21.,11.)+noise.rb*.032).rgb;
        float horizon=1.-sat(abs(facingView-.15)),rim=horizon*horizon*horizon;
        float water=smoothstep(.07,.24,ground.b-ground.r);
        float edge=1.-smoothstep(.0,.053,attr.y),lip=edge*edge*edge*edge;
        float chips=.9+.20*rock.g+focus*(.53*(rock.r-.43)+.29*(rock.g-.5))*(1.-.67*water);
        vec3 ridge=texture(noiseTex,uv*vec2(9.,5.)+.017*rock.br).rgb;
        float valleys=1.-smoothstep(.02,.155,abs(rock.b+.23*ridge.b-.61));
        ground+=focus*(vec3(.058,.057,.056)*valleys+vec3(.012,.063,.079)*water*rock.g);
        color=ground*chips*(vec3(.056,.075,.098)+vec3(1.3,1.16,1.05)*day);
        color+=vec3(.51,.96,1.25)*rim*(.067+.86*day)+vec3(.016,.037,.063)*day;
        float dark=1.-smoothstep(-.33,.39,facing);
        float city=smoothstep(.43,.71,noise.r)*smoothstep(.15,.46,ground.r)*smoothstep(.6,.81,ridge.g)*smoothstep(.3,.59,rock.r);
        color+=vec3(1.,.47,.145)*dark*city*(2.5+focus*1.3);
        vec2 strip=uv*vec2(1024.,512.)-vec2(600.,288.);
        float local=dot(strip,vec2(.894,-.447));
        float way=abs(dot(strip,vec2(.447,.894))+.43*sin(local*.73)+.38*sin(local*.27));
        float road=(1.-smoothstep(.01,.32,way))*smoothstep(0.,9.,local)*(1.-smoothstep(44.,55.,local));
        color+=road*dark*focus*(vec3(.73,.38,.14)+signal*.43)*(.39+.76*rock.g);
        color*=1.-.34*edge;
        if(focusLevel>2.){
          float l=smoothstep(2.,3.38,focusLevel);
          vec3 g=texture(noiseTex,uv*vec2(66.,42.)+.045*rock.br,-.6).rgb;
          vec3 t=texture(noiseTex,uv*vec2(187.,94.)+.061*g.br,-.59).rgb;
          float light=max(0.,dot(key,normalize(cross(dFdx(P),dFdy(P)))));
          float white=smoothstep(.31,.68,abs(normalize(objectP).y)+.16*g.b)*smoothstep(.29,.58,ground.r);
          color=mix(color,vec3(.66,.83,.89)*(.24+.47*day+.35*light),white*l*.65);
          color*=1.+l*(.18*(g.b-.48)+.27*(g.g-.48)+.44*(t.g-.48)+.25*(light-.38));
        }
        color+=vec3(.043,.17,.084)*lip+signal*(.026+.09*edge+.65*lip+.5*city);
      }else if(kind==1){
        float side=max(0.,dot(normalize(cross(dFdx(P),dFdy(P))),key));
        vec3 stone=texture(noiseTex,vec2(uv.x*28.-uv.y*18.,t*1.3)).rgb;
        float band=abs(fract(15.*t+noise.r+.25*stone.b)-.5);
        float stratum=1.-smoothstep(.0,.17,band);
        float detail=.87+focus*(.21*stratum+.72*(stone.g-.35));
        color=vec3(.256,.237,.209)*(.38+side)*(.81+stone.r)*(1.-.76*t)*detail;
        color+=vec3(.04,.18,.07)*t*(.29+stone.g)+signal*(.041+.12*stone.r+.94*(1.-smoothstep(0.,.08,t))+.22*stratum);
      }else if(kind==2){
        vec3 a=texture(noiseTex,uv*vec2(3.,1.5)+vec2(.0014,-.002)*time).rgb;
        vec3 b=texture(noiseTex,uv*vec2(7.,4.)+.12*a.br).rgb;
        float cloud=sat(.68*a.r+.48*b.b+.32*noise.b-.23);
        float glowCloud=cloud*cloud;
        float fracture=1.-smoothstep(.01,.081,abs(noise.b+.19*b.r-.6));
        color=vec3(.041,.064,.058)+mix(vec3(.08,.45,.17),vec3(.74,.43,.23),smoothstep(.21,.75,a.b))*glowCloud;
        color*=.79+.51*noise.g+focus*(.64*(b.g-.5)+fracture*.41);
        color+=signal*(.15+.68*glowCloud+.17*fracture);
      }else if(kind>=7){
        vec3 viewRay=normalize(vec3(0.,-pitch.y,pitch.x)-P*.155);
        vec3 faceNormal=normalize(cross(dFdx(P),dFdy(P)));
        color=skyline(kind,faceNormal,viewRay,signal);
      }else if(kind>=5){
        bool primary=kind==5;
        float f=primary?phase.z:phase.w;
        float w=primary?gates.z:gates.w;
        float at=1.-uv.x;
        float flow=abs(fract(at-f+.5)-.5);
        float echo=abs(fract(at-f+.96)-.5);
        float pair=(primary?smoothstep(.85,.99,w):smoothstep(.80,.94,w));
        float peak=exp(-flow*flow*510.)+pair*.81*exp(-echo*echo*605.);
        float pendingState=primary?pending.z:pending.w;
        float denied=primary?refused.z:refused.w;
        vec3 pulse=primary?vec3(.15,.98,.68):vec3(.22,.63,1.);
        float span=attr.y;
        vec3 glowColor=pulse*w*(.47+peak*1.84)+vec3(.69,.38,1.)*pendingState*(.68+.24*sin(3.67*time));
        glowColor+=vec3(1.,.31,.05)*denied*(.29+.81*step(.53,fract(at*13.)));
        vec3 pipe=vec3(.12,.15,.17)*(.68+.18*cos(uv.x*243.)+.47*step(.7,span));
        vec3 border=vec3(.67,.43,.18)*(.25+.58*step(.84,fract(at*21.)));
        color=pipe+glow*glowColor*(.11+.89*max(0.,span))+.51*border*max(0.,span);
        color+=vec3(.34,.63,.51)*w*peak*max(0.,span)+vec3(.064,.11,.102)*step(.51,span);
        if(abs(marked-46.-float(kind))<.1)color+=vec3(.27,.78,.57)*highlight;
      }else if(kind==4){
        float lamps=attr.y*attr.y*smoothstep(.06,.96,t)*(.33+.81*step(.51,fract(t*10.)));
        if(buildingStyle>3.5)lamps=.97;
        color=vec3(.059,.073,.081)+vec3(1.,.54,.26)*lamps+signal*(.06+.44*t);
        color+=vec3(.073,.14,.18)*step(.65,fract(t*12.3));
      }else{
        float side=max(0.,dot(normalize(cross(dFdx(P),dFdy(P))),key));
        color=mix(vec3(.097,.146,.152),vec3(.44,.33,.23),material)*(.14+side)+signal*.052;
      }
      if(abs(marked-(kind>=2?48.+float(kind-2):zone+24.*float(kind)))<.1)color+=vec3(.083,.31,.213)*highlight*(kind==2?.38:1.);
      vec2 q=gl_FragCoord.xy/viewport;
      color*=exposure*(1.-maskUI*(.10+.33*(1.-smoothstep(0.,.25,length(q-.5)))+.37*(1.-smoothstep(.06,.2,min(q.y,1.-q.y)))));
      o=vec4(color/(vec3(1.)+max(color-.78,vec3(0.))*.85),1.);
    }`
  return {vs,fs,fsLite}
})()
