import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ── Config ──
const R = 5;
const BG = 0x040d21;
const FPS = 30;
const INTERVAL = 1000 / FPS;

// Land/water binary mask: clean continent shapes
const WATER_URL = 'https://cdn.jsdelivr.net/npm/three-globe@2.31.1/example/img/earth-water.png';

// ── Setup ──
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(BG);

const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 500);
camera.position.set(0, 2, 14);

const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.enablePan = false;
controls.minDistance = 8;
controls.maxDistance = 25;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.4;

let idleTimer;
controls.addEventListener('start', () => { controls.autoRotate = false; clearTimeout(idleTimer); });
controls.addEventListener('end', () => { idleTimer = setTimeout(() => controls.autoRotate = true, 4000); });

// ── Load texture then build ──
const loader = new THREE.TextureLoader();
loader.load(WATER_URL, (waterTex) => {
    buildGlobe(waterTex);
    document.getElementById('loading')?.classList.add('hidden');
});

function buildGlobe(waterTex) {
    // ── Step 1: Globe sphere with continent shapes ──
    // Ocean = bright blue, Land = lighter cyan (stands out)
    const globeMat = new THREE.ShaderMaterial({
        uniforms: {
            tWater: { value: waterTex },
            uOceanColor: { value: new THREE.Color(0x2e8ad4) },  // bright blue ocean
            uLandColor:  { value: new THREE.Color(0x5ec4f5) },  // lighter cyan land
        },
        vertexShader: `
            varying vec2 vUv;
            varying vec3 vNormal;
            varying vec3 vPosition;
            void main() {
                vUv = uv;
                vNormal = normalize(normalMatrix * normal);
                vPosition = (modelViewMatrix * vec4(position, 1.0)).xyz;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            uniform sampler2D tWater;
            uniform vec3 uOceanColor;
            uniform vec3 uLandColor;
            varying vec2 vUv;
            varying vec3 vNormal;
            varying vec3 vPosition;

            void main() {
                // earth-water.png: dark = land, bright = water
                float water = texture2D(tWater, vUv).r;
                float isLand = 1.0 - step(0.5, water);

                // Base color: ocean bright, land brighter
                vec3 color = mix(uOceanColor, uLandColor, isLand);

                // Fresnel: strong bright rim at globe edges (eliminates dark border)
                vec3 viewDir = normalize(-vPosition);
                float fresnel = 1.0 - dot(vNormal, viewDir);
                float rimSoft = pow(fresnel, 1.5) * 0.7;
                float rimHard = pow(fresnel, 4.0) * 1.2;
                color += vec3(0.25, 0.55, 0.85) * (rimSoft + rimHard);

                // Subtle top-down gradient
                float gradient = vNormal.y * 0.1 + 0.5;
                color *= (0.85 + gradient * 0.3);

                gl_FragColor = vec4(color, 1.0);
            }
        `,
    });

    scene.add(new THREE.Mesh(new THREE.SphereGeometry(R, 64, 48), globeMat));

    // ── Step 2: Low-poly wireframe mesh + vertex dots ──
    const icoGeo = new THREE.IcosahedronGeometry(R + 0.03, 4);

    // Wireframe lines
    const wireMat = new THREE.MeshBasicMaterial({
        color: 0x60c8ff,
        wireframe: true,
        transparent: true,
        opacity: 0.12,
    });
    scene.add(new THREE.Mesh(icoGeo, wireMat));

    // Dots at each vertex
    const verts = icoGeo.attributes.position;
    const seen = new Set();
    const dotPositions = [];
    for (let i = 0; i < verts.count; i++) {
        const x = verts.getX(i).toFixed(3);
        const y = verts.getY(i).toFixed(3);
        const z = verts.getZ(i).toFixed(3);
        const key = `${x},${y},${z}`;
        if (!seen.has(key)) {
            seen.add(key);
            dotPositions.push(parseFloat(x), parseFloat(y), parseFloat(z));
        }
    }
    const dotGeo = new THREE.BufferGeometry();
    dotGeo.setAttribute('position', new THREE.Float32BufferAttribute(dotPositions, 3));
    const dotMat = new THREE.PointsMaterial({
        color: 0x80d4ff,
        size: 0.08,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.7,
    });
    scene.add(new THREE.Points(dotGeo, dotMat));

    // ── Step 3: Atmosphere glow (1 sphere, BackSide, simple Fresnel) ──
    const atmosMat = new THREE.ShaderMaterial({
        vertexShader: `
            varying vec3 vNormal;
            void main() {
                vNormal = normalize(normalMatrix * normal);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            varying vec3 vNormal;
            void main() {
                float intensity = pow(0.65 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.0);
                gl_FragColor = vec4(0.25, 0.55, 0.85, 1.0) * intensity * 1.6;
            }
        `,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
        transparent: true,
    });
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.08, 32, 24), atmosMat));

    // ── Step 4: Stars ──
    const starGeo = new THREE.BufferGeometry();
    const starPos = new Float32Array(800 * 3);
    for (let i = 0; i < 800 * 3; i += 3) {
        const r2 = 60 + Math.random() * 100;
        const t = Math.random() * Math.PI * 2;
        const p = Math.acos(2 * Math.random() - 1);
        starPos[i]   = r2 * Math.sin(p) * Math.cos(t);
        starPos[i+1] = r2 * Math.sin(p) * Math.sin(t);
        starPos[i+2] = r2 * Math.cos(p);
    }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
    scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({
        color: 0xffffff, size: 0.35, sizeAttenuation: true,
    })));
}

// ── Resize ──
window.addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
});

// ── Animate (30fps) ──
let last = 0;
function animate(time) {
    requestAnimationFrame(animate);
    if (time - last < INTERVAL) return;
    last = time;
    controls.update();
    renderer.render(scene, camera);
}
animate(0);
