import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  Points,
  ShaderMaterial,
} from "three";
import { paint, ramp, randomSource } from "./art";

/** An original cirque around the spray in Flying Roll XXXIII. */
export function daylight() {
  return paint(3072, 1024, (c) => {
    c.fillStyle = ramp(
      c.createLinearGradient(0, 145, 0, 754),
      "#11384d #257799 #85ced3 #ffefc2 #8fd3c7 #296568",
    );
    c.fillRect(0, 0, 3072, 1024);
    c.translate(2080, 452);
    c.scale(1.49, 1);
    c.fillStyle = ramp(
      c.createRadialGradient(0, 0, 10, 0, 0, 277),
      "#ffffee #ffeba9b3 #ffd09733 #ffeba900",
    );
    c.fillRect(-278, -278, 556, 556);
    c.fillStyle = "#ffffef";
    c.beginPath();
    c.arc(0, 0, 18, 0, Math.PI * 2);
    c.fill();
    c.resetTransform();
    const rand = randomSource();
    for (let j = 0; j < 4; j++) {
      c.beginPath();
      c.moveTo(0, 650);
      let h = 0;
      for (let x = 0; x <= 3072; x++) {
        h = h * 0.94 + 5 * (rand() - 0.5);
        const a = (x * Math.PI) / 1536;
        c.lineTo(
          x,
          501 +
            j * 17 -
            (52 + 28 * Math.cos(9 * a + j) + h + 22 * Math.sin(23 * a + j)) *
              Math.sin(a * 4 + j * 0.23) ** 2,
        );
      }
      c.lineTo(3072, 650);
      c.fillStyle = ["#65979688", "#4c8988a8", "#2c6868c7", "#16454b"][j];
      c.fill();
    }
  });
}

export function falls() {
  const plane = new Group();
  const time = { value: 0 };
  const rand = randomSource();
  const cliff = new CylinderGeometry(27, 24, 59, 192, 1, true);
  const pos = cliff.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const a = 2 * Math.PI * cliff.attributes.uv.getX(i);
    const r = 1 + 0.085 * Math.sin(6 * a) + 0.045 * Math.sin(17 * a);
    pos.setXYZ(
      i,
      pos.getX(i) * r,
      pos.getY(i) - 27 + 1.7 * Math.sin(4 * a) + 0.47 * Math.cos(11 * a),
      pos.getZ(i) * r,
    );
  }
  const stone = new ShaderMaterial({
    side: BackSide,
    uniforms: { time },
    vertexShader: `varying vec2 st;
 void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 st;
 uniform float time;
 float hash(float x){return fract(sin(x)*4375.55);}
 float band(float x){float i=floor(x);return mix(hash(i),hash(i+1.),smoothstep(0.,1.,fract(x)));}
 void main(){
   float x=st.x*140.;
   float y=(1.-st.y)*59.;
   float split=band(x*.6)*.45+band(x*.19)*.55;
   float curtain=smoothstep(.29,.39,split+.16*sin(y*.25)*band(x*3.));
   float v=sqrt(y+1.)*5.-time*3.;
   float trail=band(x*1.7+v*.07)*.4+band(x*5.+v*.09)*.35+band(x*15.+v*.2)*.25;
   float foam=band(v+band(x*3.)*7.)*.24+trail*.8;
   vec3 water=mix(vec3(.008,.23,.25),vec3(.84,1.,.96),smoothstep(.12,.95,foam+.23*exp(-y*.9)));
   vec3 rock=mix(vec3(.008,.043,.06),vec3(.067,.155,.106),band(x*3.3)*band(y*.8+split));
   vec3 col=mix(rock,water,curtain);
   col=mix(col,vec3(.68,.93,.85),smoothstep(0.,27.,y));
   gl_FragColor=vec4(col,1.);
   #include <colorspace_fragment>
 }`,
  });
  plane.add(new Mesh(cliff, stone));
  const spray = new BufferGeometry(),
    seeds: number[] = [];
  for (let i = 0; i < 2900; i++) {
    const a = rand() * Math.PI * 2,
      r = 1.4 + rand() * 18;
    seeds.push(Math.cos(a) * r, rand() * 22, Math.sin(a) * r);
  }
  spray.setAttribute("position", new Float32BufferAttribute(seeds, 3));
  const mist = new ShaderMaterial({
    uniforms: { time },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: `uniform float time;
 varying vec3 hue;
 varying float fade;
 void main(){
 vec3 p=position;
 p.y=mod(p.y+time*(.45+fract(p.x)*1.5),22.)-11.;
 p.x+=sin(p.y*.47+position.z)*.55;
 vec4 eye=modelViewMatrix*vec4(p,1.);
 hue=.53+.47*cos(vec3(.0,2.09,4.19)+position.x*3.7);
 fade=(1.-smoothstep(6.,11.,abs(p.y)))*smoothstep(.5,2.,-eye.z);
 gl_Position=projectionMatrix*eye;
 gl_PointSize=clamp(50./max(.1,-eye.z),1.5,14.);
 }`,
    fragmentShader: `varying vec3 hue;
 varying float fade;
 void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(hue,fade*(1.-smoothstep(.12,1.,d)));}`,
  });
  const drops = new Points(spray, mist);
  drops.frustumCulled = false;
  plane.add(drops);
  return {
    plane,
    time,
    dispose() {
      for (const r of [stone, cliff, mist, spray]) r.dispose();
    },
  };
}
