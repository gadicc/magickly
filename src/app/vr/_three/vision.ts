import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  SphereGeometry,
  TextureLoader,
} from "three";
import { room } from "@/app/gd/halls/_three/room";
import { ambience } from "./ambience";
import { assembly, paint, ramp, randomSource } from "./art";
import { cloudSky, clouds } from "./clouds";
import { cavern, saturn } from "./earth";
import { daylight, falls } from "./falls";
import { earth, type Study, squareA, squareC } from "./squares";
import { fieldPath, glyph } from "./studies";

const tau = 2 * Math.PI;
const metal = "#78401e #fff2ba #bc7837 #fee0a0 #89411d";
function disc(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill = false,
) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  if (fill) c.fill();
  else c.stroke();
}
function firmament() {
  const rand = randomSource();
  return paint(3072, 1024, (c) => {
    c.fillStyle = ramp(
      c.createLinearGradient(0, 180, 0, 520),
      "#070923 #151841 #362659 #b04456 #ff985b",
    );
    c.fillRect(0, 0, 3072, 1024);
    for (let i = 0; i < 2200; i++) {
      c.fillStyle = "rgba(244,224,206," + rand() + ")";
      disc(c, rand() * 3072, rand() * 418, 0.2 + rand() ** 6, true);
    }
    c.save();
    c.translate(2035, 455);
    c.scale(1.49, 1);
    const g = c.createRadialGradient(0, 0, 2, 0, 0, 310);
    g.addColorStop(0, "#fffad6");
    g.addColorStop(0.2, "#ffad4cba");
    g.addColorStop(0.5, "#ff5d1046");
    g.addColorStop(1, "#e4500600");
    c.fillStyle = g;
    c.fillRect(-310, -310, 620, 620);
    c.fillStyle = "#fff5cd";
    disc(c, 0, 0, 25, true);
    c.restore();
    for (let i = 0; i < 140; i++) {
      let x = rand() * 3072,
        y = 355 + rand() * 155;
      c.fillStyle = "rgba(255,200,157," + rand() * 0.16 + ")";
      c.beginPath();
      c.ellipse(x, y, rand() * 139, rand() ** 3 * 3 + 0.15, -0.035, 0, tau);
      c.fill();
    }
    for (let j = 0; j < 4; j++) {
      c.beginPath();
      c.moveTo(0, 538);
      let noise = 0;
      for (let i = 0; i <= 3072; i++) {
        noise = noise * 0.96 + 4 * (rand() - 0.5);
        const d = (i * tau) / 3072;
        c.lineTo(
          i,
          494 +
            j * 9 +
            (15 * Math.sin(d * 10 + j) + 11 * Math.cos(d * 21) + noise) *
              (1 + 0.5 * Math.cos(d * 4)) -
            28 * Math.sin(4 * d) ** 4,
        );
      }
      c.lineTo(3072, 560);
      c.closePath();
      c.fillStyle = ["#a64654", "#85374c", "#562645", "#301f3c"][j];
      c.fill();
    }
  });
}
function floor() {
  return paint(1024, 1024, (c) => {
    const rand = randomSource();
    c.translate(512, 512);
    c.fillStyle = ramp(
      c.createRadialGradient(0, 0, 0, 0, 0, 705),
      "#fff2ce #77543c #2d1f31 #1a1729 #0b1020 #262236",
    );
    c.fillRect(-512, -512, 1024, 1024);
    c.strokeStyle = "#0005";
    c.lineWidth = 2;
    for (let i = -3; i <= 3; i++) c.strokeRect(i * 170 - 85, -512, 170, 1024);
    for (let i = 0; i < 36000; i++) {
      c.fillStyle = rand() > 0.6 ? "#aaa6ac13" : "#0002";
      c.fillRect(rand() * 1024 - 512, rand() * 1024 - 512, rand() * 7, 1);
    }
    c.strokeStyle = ramp(c.createLinearGradient(-454, 180, 435, -245), metal);
    c.fillStyle = c.strokeStyle;
    for (const r of [74, 89, 95, 189, 194, 377, 389, 427, 430, 481]) {
      c.lineWidth = r === 377 ? 6 : 2;
      disc(c, 0, 0, r);
    }
    for (let i = 0; i < 144; i++) {
      c.rotate(tau / 144);
      c.fillRect(-1.5, 396, 3, i % 6 === 0 ? 25 : 8);
      if (i % 18 === 0) {
        disc(c, 0, 459, 11);
        disc(c, 0, 459, 4, true);
        c.save();
        c.translate(0, 277);
        c.scale(0.36, 1);
        c.rotate(Math.PI / 4);
        c.strokeRect(-57, -57, 114, 114);
        c.restore();
      }
    }
  });
}
// Both the painted ring and the symbol use the slant height of the face.
const a = 5,
  b = a * 0.25,
  h = 6;
const aspect = Math.hypot(h, a - b) / (2 * a);
function wall({ tint, element }: Study["sides"][number]) {
  return paint(768, 768, (c) => {
    const rand = randomSource();
    const path = (k: number) => {
      c.beginPath();
      c.moveTo(384 - 100 + k * 0.67, 22 + k);
      c.lineTo(384 + 100 - k * 0.67, 22 + k);
      c.lineTo(759 - k * 1.35, 755 - k);
      c.lineTo(9 + k * 1.35, 755 - k);
      c.closePath();
    };
    c.fillStyle = "#100d1c";
    c.fillRect(0, 0, 768, 768);
    c.fillStyle = ramp(
      c.createLinearGradient(0, 0, 20, 764),
      [
        "#ffcf82",
        tint,
        element === "air" ? "#ffe3a1" : "#14122a",
        tint,
        "#090b16",
      ].join(" "),
    );
    path(0);
    c.fill();
    for (let i = 0; i < 10000; i++) {
      c.fillStyle = "rgba(255,231,194," + rand() * 0.06 + ")";
      c.fillRect(rand() * 768, rand() * 768, rand() * 35, rand() * 2);
    }
    c.strokeStyle = ramp(c.createLinearGradient(0, 45, 120, 740), metal);
    for (const k of [0, 10, 17, 43, 50, 94]) {
      c.lineWidth = k === 10 ? 5 : 2;
      path(k);
      c.stroke();
    }
    c.translate(384, 398);
    c.scale(aspect, 1);
    c.lineWidth = 3;
    disc(c, 0, 0, 105);
    disc(c, 0, 0, 116);
    c.fillStyle = c.strokeStyle;
    for (let i = 0; i < 64; i++) {
      c.rotate(tau / 64);
      c.fillRect(-1, 122, 2, i % 8 === 0 ? 20 : 6);
    }
    c.fillStyle = ramp(
      c.createRadialGradient(0, 0, 8, 0, 0, 110),
      "#ffbc5533 #efa6691f #efa66900",
    );
    disc(c, 0, 0, 110, true);
  });
}

export function vision(
  study: Study,
  latin: boolean,
  invalidate: () => void,
  failed: () => void,
  session: XRSession | null,
) {
  const rock = study === earth,
    airy = study === squareA,
    storm = study === squareC;
  const hall = room({ parts: [], dais: 0, door: undefined }, 3 / 8);
  hall.start = { x: 0, z: 2.55 };
  const { root, add, dispose } = assembly();
  const sky = add(
    new SphereGeometry(150, 64, 40),
    rock ? saturn() : storm ? cloudSky() : airy ? daylight() : firmament(),
  );
  sky.scale.x = -1;
  const landscape = rock
      ? cavern()
      : storm
        ? clouds()
        : airy
          ? falls()
          : tide(),
    pyramid = new Group();
  let outside = false,
    retired = false;
  root.add(landscape.plane, pyramid);
  landscape.plane.visible = false;
  add(new BoxGeometry(6, 0.45, 6), "#14131a", 0, -0.23, 0);
  add(new PlaneGeometry(6, 6), floor()).rotation.x = -Math.PI / 2;
  // A flush inlay, away from the ray. Only a deliberate selection crosses it.
  const gate = add(
    new PlaneGeometry(0.85, 0.85),
    paint(192, 192, (c) => {
      c.translate(96, 96);
      c.fillStyle = "#101521";
      disc(c, 0, 0, 92, true);
      c.strokeStyle = "#ffd48d";
      c.lineWidth = 3;
      disc(c, 0, 0, 89);
      disc(c, 0, 0, 78);
      c.lineWidth = 7;
      for (const y of [-16, 13]) {
        c.beginPath();
        c.moveTo(-41, y + 19);
        c.lineTo(0, y - 15);
        c.lineTo(41, y + 19);
        c.stroke();
      }
    }),
    1.52,
    0.006,
    0,
  );
  gate.rotation.x = -Math.PI / 2;
  gate.material.transparent = true;
  const ink = new Mesh(
    new PlaneGeometry(0.91, 0.91),
    new MeshBasicMaterial({
      color: "#371620",
      transparent: true,
      depthWrite: false,
    }),
  );
  root.add(ink);
  ink.position.y = 0.005;
  ink.rotation.x = -Math.PI / 2;
  function script(useLatin: boolean) {
    ink.material.map?.dispose();
    ink.material.map = glyph(
      study,
      useLatin,
      () => {
        if (!retired) invalidate();
      },
      () => {
        if (!retired) failed();
      },
    );
  }
  script(latin);
  // Clockwise from the top of the tablet.
  // One four-cell mask per study. Detail uses the same outlines as
  // the field, independently of the paper and trim resolution.
  const mask = new TextureLoader().load(
    fieldPath + study.asset + "-walls.webp",
    () => {
      if (!retired) invalidate();
    },
    undefined,
    () => {
      if (!retired) failed();
    },
  );
  mask.anisotropy = 4;
  const faces = study.sides.map((side, i) => {
    const geom = new PlaneGeometry(a * 2, h);
    const pos = geom.attributes.position;
    pos.setXYZ(0, -b, h, -b);
    pos.setXYZ(1, b, h, -b);
    pos.setXYZ(2, -a, 0, -a);
    pos.setXYZ(3, a, 0, -a);
    // Crop the rectangle to the wall so the diagonal between the
    // triangles doesn't bend the symbol. Read it from the visible side.
    const uv = geom.attributes.uv;
    for (let j = 0; j < 4; j++) uv.setX(j, 0.5 + pos.getX(j) / (2 * a));
    geom.rotateY((-Math.PI / 2) * i);
    const map = wall(side);
    const face = add(geom, map);
    pyramid.add(face);
    map.anisotropy = 4;
    face.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        symbols: { value: mask },
        cell: { value: i },
        pigment: { value: new Color(side.ink) },
      });
      shader.fragmentShader =
        `uniform sampler2D symbols;
        uniform float cell;
        uniform vec3 pigment;
        ` +
        shader.fragmentShader.replace(
          "#include <map_fragment>",
          `
        #include <map_fragment>
        vec2 q = (vMapUv - vec2(.5,370./768.)) * vec2(${3.2 / aspect}, 3.2) + .5;
        vec2 st = vec2((cell+clamp(q.x,.01,.99))*.25, q.y);
        float ink = texture2D(symbols,st).r;
        float inside = step(max(abs(q.x-.5),abs(q.y-.5)),.5);
        diffuseColor.rgb=mix(diffuseColor.rgb,pigment,ink*inside);`,
        );
    };
    return map;
  });
  const ground = add(new PlaneGeometry(11, 11), "#161224", 0, -0.012, 0);
  ground.rotation.x = -Math.PI / 2;
  // Fade across the ray for each eye. An opaque edge looks like a post.
  const intensity = { value: 0.38 };
  const beam = new Mesh(
    new CylinderGeometry(0.09, 0.32, 27, 48, 1, true),
    new ShaderMaterial({
      uniforms: { intensity },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: `
      varying float face;
      void main(){
        vec4 world=modelMatrix*vec4(position,1.);
        face=dot(normalize(cameraPosition.xz-world.xz),normal.xz)
            *smoothstep(.34,.65,length(cameraPosition.xz-modelMatrix[3].xz));
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
      fragmentShader: `
      varying float face;
      uniform float intensity;
      void main(){
        float f=max(0.,face);
        gl_FragColor=vec4(1.,.94,.82,intensity*(.35*f*f+.65*pow(f,18.)));
      }`,
    }),
  );
  beam.position.y = 13.5;
  root.add(beam);
  const motes = new BufferGeometry(),
    seeds = randomSource(),
    dust: number[] = [];
  for (let i = 0; i < 380; i++) {
    const theta = seeds() * tau,
      r = seeds() ** 2 * 3;
    dust.push(Math.sin(theta) * r, seeds() * 7, Math.cos(theta) * r);
  }
  motes.setAttribute("position", new Float32BufferAttribute(dust, 3));
  const flecks = new Points(
    motes,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { time: landscape.time },
      vertexShader: `uniform float time;
        varying float glow;
        void main(){
          vec4 eye = modelViewMatrix*vec4(position,1.);
          float d = -eye.z;
          float phase = position.y*26. + position.x*71.;
          float wave = .5+.5*sin(time*(1.3+fract(phase))+phase);
          glow=(.24+.68*wave*wave)*smoothstep(.36,1.25,d);
          gl_PointSize=clamp((14.+19.*wave)/max(.25,d),2.,24.);
          gl_Position=projectionMatrix*eye;
        }`,
      fragmentShader: `varying float glow;
        void main(){
          vec2 q=abs(gl_PointCoord*2.-1.);
          float r=length(q);
          float star=pow(max(0.,1.-min(q.x,q.y)),14.)*max(0.,1.-r);
          float core=1.-smoothstep(.04,.33,r);
          gl_FragColor=vec4(1.,.87,.56,glow*(core+.54*star+.12*max(0.,1.-r)));
        }`,
    }),
  );
  root.add(flecks);
  const sound = ambience(study.letter, session);
  let t = 0;
  return {
    root,
    hall,
    study,
    sound,
    name: study.tablet,
    gate,
    script,
    get outside() {
      return outside;
    },
    cross() {
      root.position.set(0, 0, 0);
      outside = !outside;
      sound.setOutside(outside);
      ground.visible = !outside;
      gate.rotation.z = outside ? Math.PI : 0;
      landscape.plane.visible = outside;
      if (outside) {
        pyramid.position.set(
          rock ? 6 : airy ? 5 : 4,
          rock ? -3.6 : airy ? -4 : storm ? -6 : -0.45,
          airy ? -13 : -26,
        );
        pyramid.scale.setScalar(airy ? 1.22 : 2);
        pyramid.rotation.y = rock ? 0.36 : -0.49;
      } else {
        pyramid.position.set(0, 0, 0);
        pyramid.scale.setScalar(1);
        pyramid.rotation.y = 0;
      }
      beam.position.set(pyramid.position.x, 13.5, pyramid.position.z);
      for (const map of faces) {
        map.offset.x = outside ? 1 : 0;
        map.repeat.x = outside ? -1 : 1;
      }
    },
    tick(dt: number) {
      t += dt;
      landscape.time.value = t;
      flecks.rotation.y = t * 0.065;
      intensity.value = 0.38 + 0.04 * Math.sin(t * 1.5);
    },
    dispose() {
      dispose();
      retired = true;
      sound.dispose();
      landscape.dispose();
      mask.dispose();
      ink.material.map?.dispose();
      ink.material.dispose();
      ink.geometry.dispose();
      beam.geometry.dispose();
      beam.material.dispose();
      motes.dispose();
      flecks.material.dispose();
    },
  };
}

function tide() {
  const time = { value: 0 };
  const material = new ShaderMaterial({
    uniforms: { time },
    vertexShader: `
 varying vec3 world;
 void main(){
  world=(modelMatrix*vec4(position,1.)).xyz;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
 }`,
    fragmentShader: `
 varying vec3 world;
 uniform float time;
 float hash(vec2 p){
  vec3 p3=fract(p.xyx*vec3(.1031,.1127,.13787));
  p3+=dot(p3,p3.yzx+19.19);
  return fract((p3.x+p3.y)*p3.z);
 }
 float noise(vec2 p){
  vec2 ip=floor(p),t=fract(p);t=t*t*(3.-2.*t);
  return mix(mix(hash(ip),hash(ip+vec2(1.,0.)),t.x),
  mix(hash(ip+vec2(0.,1.)),hash(ip+vec2(1.)),t.x),t.y);
 }
 void main(){
  vec3 ray=normalize(world-cameraPosition);
  vec2 q=world.xz*vec2(.94,6.);
  float a=noise(q+time*.26);
  float b=noise(q*1.9+vec2(-.22,.34)*time+a);
  float h=mix(a*.6+b*.3+.1*noise(q*4.8+time*.37),.5,smoothstep(.15,2.,length(fwidth(q))));
  float path=1.-clamp(length(ray.xz-vec2(-.525,-.851)),0.,1.);
  float depth=1.+ray.y;
  float horizon=smoothstep(.78,1.,depth);
  float fire=pow(path,6.)*h;
  vec3 col=mix(vec3(.004,.013,.061),vec3(.115,.038,.114),horizon);
  col+=vec3(.02,.128,.17)*smoothstep(.35,.95,h)*(1.-horizon);
  col+=vec3(.21,.078,.18)*h*h*h;
  col+=vec3(1.,.22,.034)*(fire*.87+smoothstep(.35,.57,fire)*2.);
  col+=vec3(.95,.74,.38)*smoothstep(.55,.72,fire);
  gl_FragColor=vec4(col,1.);
  #include <colorspace_fragment>
 }`,
  });
  const plane = new Mesh(new PlaneGeometry(230, 230), material);
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = -0.42;
  return {
    plane,
    time,
    dispose() {
      plane.geometry.dispose();
      material.dispose();
    },
  };
}
