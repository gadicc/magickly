import {
  BackSide,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RedFormat,
  RepeatWrapping,
  ShaderMaterial,
  SphereGeometry,
} from "three";
import { paint, ramp, randomSource } from "./art";

// The C account in Flying Roll XXXIII has both dark and sunlit cloud.
// The open centre and slow, turning banks are our interpretation.
export function cloudSky() {
  return paint(3072, 1024, (c) => {
    c.fillStyle = ramp(
      c.createLinearGradient(0, 0, 0, 745),
      "#0e1c3d #284977 #8dadcd #ffe6b5 #817599 #182348",
    );
    c.fillRect(0, 0, 3072, 1024);
    c.translate(2112, 417);
    c.scale(1.55, 1);
    c.fillStyle = ramp(
      c.createRadialGradient(0, 0, 15, 0, 0, 235),
      "#fffef2 #ffe8a8ba #fdb38355 #ffb99000",
    );
    c.fillRect(-240, -240, 480, 480);
    c.fillStyle = "#fffef5";
    c.beginPath();
    c.arc(0, 0, 17, 0, 2 * Math.PI);
    c.fill();
  });
}

// Bake the turbulence once. Each eye samples the same world-space shell.
// A single drifting layer and its shadow avoid a volume march on Quest.
function turbulence() {
  const size = 256,
    rand = randomSource();
  const field = new Float32Array(size * size);
  const mix = (a: number, b: number, t: number) =>
    a + (b - a) * t * t * (3 - 2 * t);
  for (let n = 8; n <= size; n *= 2) {
    const values = Float32Array.from({ length: n * n }, rand);
    const at = (x: number, y: number) => values[(y % n) * n + (x % n)];
    for (let i = 0; i < field.length; i++) {
      const u = ((i % size) * n) / size,
        v = (Math.floor(i / size) * n) / size;
      const x = Math.floor(u),
        y = Math.floor(v);
      field[i] +=
        mix(
          mix(at(x, y), at(x + 1, y), u - x),
          mix(at(x, y + 1), at(x + 1, y + 1), u - x),
          v - y,
        ) * Math.pow(8 / n, 0.68);
    }
  }
  const noise = new DataTexture(
    Uint8Array.from(field, (v) => Math.min(255, 102 * v)),
    size,
    size,
    RedFormat,
  );
  noise.wrapS = noise.wrapT = RepeatWrapping;
  noise.generateMipmaps = true;
  noise.minFilter = LinearMipmapLinearFilter;
  noise.magFilter = LinearFilter;
  noise.needsUpdate = true;
  return noise;
}

export function clouds() {
  const time = { value: 0 },
    mist = turbulence();
  const material = new ShaderMaterial({
    side: BackSide,
    transparent: true,
    depthWrite: false,
    uniforms: { time, mist: { value: mist } },
    vertexShader: `varying vec2 st;
  void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 st;
  uniform sampler2D mist;
  uniform float time;
  float billow(vec2 p){
    return texture2D(mist,p).r+.26*texture2D(mist,p*4.+vec2(0.,time*.003)).r;
  }
  void main(){
    vec2 uv=vec2(st.x*3.+.004*time,st.y*1.9);
    float h=st.y-.49;
    // The inside-out sky reverses X. At u=2112/3072 the sun
    // therefore meets this shell at .5-u, wrapped around its seam.
    vec2 delta=st-vec2(.8125,.593);
    delta.x-=floor(delta.x+.5);
    float sun=length(delta*vec2(1.94,1.));
    float light=exp(-7.*sun);
    float n=billow(uv);
    float cover=n-.4-h*1.92-.19*light;
    float edge=clamp((n-billow(uv+vec2(.006,.022)))*2.+.42,0.,1.);
    float alpha=smoothstep(-.04,.095,cover);
    vec3 dark=mix(vec3(.019,.026,.082),vec3(.19,.245,.395),edge);
    vec3 pearl=mix(vec3(.40,.46,.64),vec3(.96,.87,.81),edge);
    vec3 col=mix(dark,pearl,clamp(.78-2.1*cover+light,0.,1.));
    col+=vec3(1.,.58,.21)*light*(1.9-smoothstep(0.,.25,cover));
    col=mix(vec3(.028,.046,.125),col,smoothstep(-.49,-.18,h));
    gl_FragColor=vec4(col,alpha);
    #include <colorspace_fragment>
  }`,
  });
  const plane = new Mesh(new SphereGeometry(54, 64, 32), material);
  plane.renderOrder = -1;
  return {
    plane,
    time,
    dispose() {
      plane.geometry.dispose();
      material.dispose();
      mist.dispose();
    },
  };
}
