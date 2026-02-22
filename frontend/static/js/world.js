import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ===== Config =====
const ROOT_PATH = document.querySelector('script[src*="world.js"]')?.getAttribute('src')?.split('/static/')[0] || '';
const GEOJSON_URL = ROOT_PATH + '/static/models/asturias_concejos.geojson';
const ELEV_URL = ROOT_PATH + '/static/models/asturias_elevaciones.json';
const CAPITALES_URL = ROOT_PATH + '/static/models/asturias_capitales.json';

// Scale params
const MAP_SCALE = 8;          // World units for the map width
const HEIGHT_SCALE = 0.00024; // Base: meters → world units
const BASE_THICKNESS = 0.06;  // Minimum base thickness for coastal concejos

// ===== DOM =====
const container = document.getElementById('canvas-container');
const loading = document.getElementById('loading');
const tooltip = document.getElementById('tooltip');
const ttName = document.getElementById('tt-name');
const ttElev = document.getElementById('tt-elev');

const btnReset = document.getElementById('btn-reset');
const btnWireframe = document.getElementById('btn-wireframe');
const btnWater = document.getElementById('btn-water');
const btnBorders = document.getElementById('btn-borders');
const btnExaggerate = document.getElementById('btn-exaggerate');
const btnBeacons = document.getElementById('btn-beacons');

// Detail card DOM
const detailCard = document.getElementById('detail-card');
const dcClose = document.getElementById('dc-close');
const dcName = document.getElementById('dc-name');
const dcCapital = document.getElementById('dc-capital');
const dcComarca = document.getElementById('dc-comarca');
const dcPopulation = document.getElementById('dc-population');
const dcArea = document.getElementById('dc-area');
const dcElevation = document.getElementById('dc-elevation');
const dcDensity = document.getElementById('dc-density');
const dcHighlights = document.getElementById('dc-highlights');
const ttCapital = document.getElementById('tt-capital');
const ttPop = document.getElementById('tt-pop');

// ===== Scene =====
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdce4ed);

const camera = new THREE.PerspectiveCamera(
    50,
    container.clientWidth / container.clientHeight,
    0.01,
    200
);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(container.clientWidth, container.clientHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

// ===== Controls =====
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 1;
controls.maxDistance = 40;
controls.maxPolarAngle = Math.PI * 0.48;

// ===== Lights =====
scene.add(new THREE.AmbientLight(0xffffff, 0.55));

const dirLight = new THREE.DirectionalLight(0xfff4e6, 1.0);
dirLight.position.set(6, 10, 8);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(2048, 2048);
dirLight.shadow.camera.near = 0.1;
dirLight.shadow.camera.far = 40;
[-12, 12, 12, -12].forEach((v, i) => {
    const prop = ['left', 'right', 'top', 'bottom'][i];
    dirLight.shadow.camera[prop] = v;
});
scene.add(dirLight);

scene.add(new THREE.HemisphereLight(0x87ceeb, 0x556b2f, 0.3));

// ===== Water =====
const waterGeo = new THREE.PlaneGeometry(30, 30);
const waterMat = new THREE.MeshStandardMaterial({
    color: 0x4682b4,
    transparent: true,
    opacity: 0.55,
    roughness: 0.15,
    metalness: 0.3,
    side: THREE.DoubleSide,
});
const waterPlane = new THREE.Mesh(waterGeo, waterMat);
waterPlane.rotation.x = -Math.PI / 2;
waterPlane.position.y = 0.01;
scene.add(waterPlane);

// ===== State =====
let concejoMeshes = [];       // Array of { mesh, edges, name, elevation }
let bordersGroup = new THREE.Group();
scene.add(bordersGroup);

let wireframeEnabled = false;
let waterVisible = true;
let bordersVisible = true;
let beaconsVisible = true;
let capitalesData = {};       // Loaded from JSON
let beaconGroup = new THREE.Group();
let beaconMarkers = [];       // Array of { pin, ring, data, concejoName }
scene.add(beaconGroup);
let currentExaggeration = 0;
const exaggerationSteps = [
    { mult: 2, label: '2x' },
    { mult: 4, label: '4x' },
    { mult: 8, label: '8x' },
    { mult: 1, label: '1x' },
];
let heightMult = exaggerationSteps[0].mult;

// Raycaster for hover & click
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let hoveredConcejo = null;
let selectedConcejo = null; // Currently elevated concejo

// Selection animation
const GROW_FACTOR = 2;      // x2 elevation on click
const ANIM_SPEED = 0.06;    // Lerp speed

// ===== Elevation Color Ramp =====
function getElevationColor(elev, maxElev) {
    const h = Math.max(0, Math.min(1, elev / maxElev));

    const stops = [
        { t: 0.00, r: 45,  g: 106, b: 79  },
        { t: 0.10, r: 56,  g: 140, b: 83  },
        { t: 0.22, r: 82,  g: 183, b: 120 },
        { t: 0.35, r: 149, g: 200, b: 140 },
        { t: 0.48, r: 181, g: 170, b: 66  },
        { t: 0.62, r: 160, g: 110, b: 40  },
        { t: 0.78, r: 170, g: 145, b: 120 },
        { t: 0.90, r: 210, g: 210, b: 210 },
        { t: 1.00, r: 250, g: 250, b: 250 },
    ];

    let i = 0;
    while (i < stops.length - 1 && stops[i + 1].t < h) i++;
    if (i >= stops.length - 1) i = stops.length - 2;

    const a = stops[i], b = stops[i + 1];
    const f = (b.t > a.t) ? (h - a.t) / (b.t - a.t) : 0;

    return new THREE.Color(
        (a.r + (b.r - a.r) * f) / 255,
        (a.g + (b.g - a.g) * f) / 255,
        (a.b + (b.b - a.b) * f) / 255,
    );
}

// ===== GeoJSON → Three.js Shape =====
function projectCoord(lon, lat, bounds) {
    // Simple Mercator-like projection centered on Asturias
    const x = -(lon - bounds.cx) * bounds.scaleX; // Negate to fix mirror
    const z = -(lat - bounds.cy) * bounds.scaleY;
    return [x, z];
}

function ringToShape(ring, bounds) {
    const shape = new THREE.Shape();
    for (let i = 0; i < ring.length; i++) {
        const [x, z] = projectCoord(ring[i][0], ring[i][1], bounds);
        if (i === 0) shape.moveTo(x, z);
        else shape.lineTo(x, z);
    }
    shape.closePath();
    return shape;
}

function computeBounds(features) {
    let minLon = Infinity, maxLon = -Infinity;
    let minLat = Infinity, maxLat = -Infinity;

    for (const f of features) {
        const coords = f.geometry.type === 'MultiPolygon'
            ? f.geometry.coordinates.flat()
            : f.geometry.coordinates;
        for (const ring of coords) {
            for (const [lon, lat] of ring) {
                if (lon < minLon) minLon = lon;
                if (lon > maxLon) maxLon = lon;
                if (lat < minLat) minLat = lat;
                if (lat > maxLat) maxLat = lat;
            }
        }
    }

    const lonSpan = maxLon - minLon;
    const latSpan = maxLat - minLat;
    const cx = (minLon + maxLon) / 2;
    const cy = (minLat + maxLat) / 2;

    // Scale to fit in MAP_SCALE world units, preserving aspect ratio
    const aspect = lonSpan / latSpan;
    const scaleX = MAP_SCALE / lonSpan;
    const scaleY = scaleX; // Uniform scale to preserve shape

    return { minLon, maxLon, minLat, maxLat, cx, cy, scaleX, scaleY, lonSpan, latSpan };
}

// ===== Build Concejos =====
async function buildConcejos() {
    // Fetch data
    const [geojsonResp, elevResp, capResp] = await Promise.all([
        fetch(GEOJSON_URL),
        fetch(ELEV_URL),
        fetch(CAPITALES_URL),
    ]);
    const geojson = await geojsonResp.json();
    const elevData = await elevResp.json();
    const elevations = elevData.data;
    const capData = await capResp.json();
    capitalesData = capData.data;

    const features = geojson.features;
    const bounds = computeBounds(features);

    // Find max elevation for color mapping
    const maxElev = Math.max(...Object.values(elevations));
    const minElev = Math.min(...Object.values(elevations));

    let totalTriangles = 0;

    for (const feature of features) {
        const name = feature.properties.name || '?';
        const elevation = elevations[name] || 0;
        const extrudeHeight = elevation * HEIGHT_SCALE * heightMult + BASE_THICKNESS;

        // Build shapes from polygon rings
        let shapes = [];
        const geomType = feature.geometry.type;
        const coordsList = geomType === 'MultiPolygon'
            ? feature.geometry.coordinates
            : [feature.geometry.coordinates];

        for (const polygon of coordsList) {
            if (polygon.length === 0) continue;
            const outerRing = polygon[0];
            const shape = ringToShape(outerRing, bounds);

            // Add holes (inner rings)
            for (let h = 1; h < polygon.length; h++) {
                const holePath = new THREE.Path();
                const hole = polygon[h];
                for (let i = 0; i < hole.length; i++) {
                    const [x, z] = projectCoord(hole[i][0], hole[i][1], bounds);
                    if (i === 0) holePath.moveTo(x, z);
                    else holePath.lineTo(x, z);
                }
                shape.holes.push(holePath);
            }
            shapes.push(shape);
        }

        if (shapes.length === 0) continue;

        // Extrude geometry
        const extrudeSettings = {
            depth: extrudeHeight,
            bevelEnabled: false,
        };

        const geometry = new THREE.ExtrudeGeometry(shapes, extrudeSettings);

        // Rotate so extrusion goes up (Y axis)
        geometry.rotateX(-Math.PI / 2);

        // Material with elevation color
        const color = getElevationColor(elevation, maxElev);
        const material = new THREE.MeshStandardMaterial({
            color: color,
            flatShading: true,
            roughness: 0.75,
            metalness: 0.05,
        });

        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = { name, elevation };
        scene.add(mesh);

        // Edge lines for borders
        const edgesGeo = new THREE.EdgesGeometry(geometry, 30);
        const edgesMat = new THREE.LineBasicMaterial({
            color: 0x3A6F9A,
            opacity: 0.4,
            transparent: true,
        });
        const edges = new THREE.LineSegments(edgesGeo, edgesMat);
        bordersGroup.add(edges);

        // Count triangles
        const triCount = geometry.index
            ? geometry.index.count / 3
            : geometry.attributes.position.count / 3;
        totalTriangles += triCount;

        // Compute centroid from polygon coordinates (projected)
        let cx = 0, cz = 0, count = 0;
        for (const polygon of coordsList) {
            if (polygon.length === 0) continue;
            for (const [lon, lat] of polygon[0]) {
                const [px, pz] = projectCoord(lon, lat, bounds);
                cx += px;
                cz += pz;
                count++;
            }
        }
        if (count > 0) { cx /= count; cz /= count; }

        concejoMeshes.push({
            mesh, edges, name, elevation,
            targetScaleY: 1,
            centroidX: cx,
            centroidZ: cz,
        });
    }

    // Update info panel
    document.getElementById('info-max-elev').textContent = maxElev + ' m';
    document.getElementById('info-min-elev').textContent = minElev + ' m';
    document.getElementById('info-triangles').textContent =
        Math.round(totalTriangles).toLocaleString();

    // Build capital beacons
    buildBeacons();

    resetCamera();
    loading.classList.add('hidden');
}

// ===== Build Capital Beacons =====
function buildBeacons() {
    // Clear previous
    while (beaconGroup.children.length > 0) {
        const c = beaconGroup.children[0];
        if (c.geometry) c.geometry.dispose();
        if (c.material) c.material.dispose();
        beaconGroup.remove(c);
    }
    beaconMarkers = [];

    // Shared geometries
    const pinGeo = new THREE.CylinderGeometry(0.006, 0.006, 1, 6);
    const sphereGeo = new THREE.SphereGeometry(0.022, 8, 8);
    const ringGeo = new THREE.RingGeometry(0.015, 0.035, 12);

    for (const entry of concejoMeshes) {
        const cap = capitalesData[entry.name];
        if (!cap) continue;

        const pinHeight = entry.elevation * HEIGHT_SCALE * heightMult + BASE_THICKNESS + 0.015;
        const x = entry.centroidX;
        const z = -entry.centroidZ; // negate: shape Y becomes -Z after rotateX(-PI/2)

        // Vertical pin
        const pinMat = new THREE.MeshBasicMaterial({ color: 0xCB4154, transparent: true, opacity: 0.6 });
        const pin = new THREE.Mesh(pinGeo, pinMat);
        pin.scale.y = pinHeight;
        pin.position.set(x, pinHeight / 2, z);
        beaconGroup.add(pin);

        // Sphere on top
        const sphereMat = new THREE.MeshStandardMaterial({
            color: 0xCB4154,
            emissive: 0xCB4154,
            emissiveIntensity: 0.6,
            roughness: 0.3,
            metalness: 0.1,
        });
        const sphere = new THREE.Mesh(sphereGeo, sphereMat);
        sphere.position.set(x, pinHeight, z);
        sphere.userData = { isBeacon: true, concejoName: entry.name, ...cap };
        beaconGroup.add(sphere);

        // Pulse ring
        const ringMat = new THREE.MeshBasicMaterial({
            color: 0xCB4154,
            transparent: true,
            opacity: 0.4,
            side: THREE.DoubleSide,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.set(x, pinHeight, z);
        ring.rotation.x = -Math.PI / 2;
        beaconGroup.add(ring);

        beaconMarkers.push({
            pin, sphere, ring,
            concejoName: entry.name,
            data: cap,
            elevation: entry.elevation,
            baseY: pinHeight,
            phase: Math.random() * Math.PI * 2,
        });
    }
}

// ===== Camera =====
function resetCamera() {
    camera.position.set(0, 12, -4);
    controls.target.set(0, 0, 0.5);
    controls.update();
}

// ===== Rebuild heights on exaggeration change =====
function rebuildHeights() {
    // Remove old meshes
    for (const c of concejoMeshes) {
        scene.remove(c.mesh);
        c.mesh.geometry.dispose();
        c.mesh.material.dispose();
    }
    // Remove old edges
    while (bordersGroup.children.length > 0) {
        const child = bordersGroup.children[0];
        child.geometry.dispose();
        child.material.dispose();
        bordersGroup.remove(child);
    }
    concejoMeshes = [];
    // Beacons will be rebuilt inside buildConcejos

    // Rebuild
    buildConcejos();
}

// ===== Event Listeners =====
btnReset.addEventListener('click', resetCamera);

btnWireframe.addEventListener('click', () => {
    wireframeEnabled = !wireframeEnabled;
    for (const c of concejoMeshes) {
        c.mesh.material.wireframe = wireframeEnabled;
    }
    btnWireframe.classList.toggle('active', wireframeEnabled);
});

btnWater.addEventListener('click', () => {
    waterVisible = !waterVisible;
    waterPlane.visible = waterVisible;
    btnWater.classList.toggle('active', waterVisible);
});

btnBorders.addEventListener('click', () => {
    bordersVisible = !bordersVisible;
    bordersGroup.visible = bordersVisible;
    btnBorders.classList.toggle('active', bordersVisible);
});

btnBeacons.addEventListener('click', () => {
    beaconsVisible = !beaconsVisible;
    beaconGroup.visible = beaconsVisible;
    btnBeacons.classList.toggle('active', beaconsVisible);
});

dcClose.addEventListener('click', () => {
    detailCard.classList.remove('visible');
});

btnExaggerate.addEventListener('click', () => {
    currentExaggeration = (currentExaggeration + 1) % exaggerationSteps.length;
    const step = exaggerationSteps[currentExaggeration];
    heightMult = step.mult;
    btnExaggerate.querySelector('span').textContent = step.label;
    btnExaggerate.classList.toggle('active', step.mult !== 2);
    rebuildHeights();
});

// ===== Hover =====
container.addEventListener('mousemove', (e) => {
    const rect = container.getBoundingClientRect();
    mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);

    // Check beacons first (spheres)
    if (beaconsVisible) {
        const beaconSpheres = beaconMarkers.map(b => b.sphere);
        const beaconHits = raycaster.intersectObjects(beaconSpheres);

        if (beaconHits.length > 0) {
            const hit = beaconHits[0].object;
            const d = hit.userData;
            const cap = capitalesData[d.concejoName];
            const elev = cap ? (concejoMeshes.find(c => c.name === d.concejoName)?.elevation || 0) : 0;

            // Reset concejo hover
            if (hoveredConcejo) {
                hoveredConcejo.material.emissive.setHex(0x000000);
                hoveredConcejo = null;
            }

            ttName.textContent = d.concejoName;
            ttCapital.textContent = 'Capital: ' + d.capital;
            ttElev.textContent = 'Altitud: ' + elev + ' m';
            ttPop.textContent = 'Población: ' + (d.population || 0).toLocaleString() + ' hab.';
            tooltip.style.display = 'block';
            tooltip.style.left = e.clientX + 'px';
            tooltip.style.top = e.clientY + 'px';

            container.style.cursor = 'pointer';
            return;
        }
    }

    // Check concejos
    const meshes = concejoMeshes.map(c => c.mesh);
    const intersects = raycaster.intersectObjects(meshes);

    if (intersects.length > 0) {
        const hit = intersects[0].object;
        const data = hit.userData;

        if (hoveredConcejo !== hit) {
            if (hoveredConcejo) {
                hoveredConcejo.material.emissive.setHex(0x000000);
            }
            hoveredConcejo = hit;
            hit.material.emissive.setHex(0x222222);
        }

        ttName.textContent = data.name;
        ttCapital.textContent = '';
        ttElev.textContent = 'Altitud media: ' + data.elevation + ' m';
        ttPop.textContent = '';
        tooltip.style.display = 'block';
        tooltip.style.left = e.clientX + 'px';
        tooltip.style.top = e.clientY + 'px';
        container.style.cursor = 'default';
    } else {
        if (hoveredConcejo) {
            hoveredConcejo.material.emissive.setHex(0x000000);
            hoveredConcejo = null;
        }
        tooltip.style.display = 'none';
        container.style.cursor = 'default';
    }
});

container.addEventListener('mouseleave', () => {
    if (hoveredConcejo) {
        hoveredConcejo.material.emissive.setHex(0x000000);
        hoveredConcejo = null;
    }
    tooltip.style.display = 'none';
    container.style.cursor = 'default';
});

// ===== Click =====
container.addEventListener('click', (e) => {
    const rect = container.getBoundingClientRect();
    mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);

    // Check beacons first
    if (beaconsVisible) {
        const beaconSpheres = beaconMarkers.map(b => b.sphere);
        const beaconHits = raycaster.intersectObjects(beaconSpheres);

        if (beaconHits.length > 0) {
            // Beacon click just shows detail card, no elevation
            const hit = beaconHits[0].object;
            const d = hit.userData;
            const cap = capitalesData[d.concejoName];
            const entry = concejoMeshes.find(c => c.name === d.concejoName);
            if (cap) {
                showDetailCard(d.concejoName, cap, entry?.elevation || 0);
            }
            return;
        }
    }

    // Check concejos
    const meshes = concejoMeshes.map(c => c.mesh);
    const intersects = raycaster.intersectObjects(meshes);

    // Reset previous selection
    if (selectedConcejo) {
        const prev = concejoMeshes.find(c => c.mesh === selectedConcejo);
        if (prev) {
            prev.targetScaleY = 1;
            prev.mesh.material.emissive.setHex(0x000000);
        }
    }

    if (intersects.length > 0) {
        const hit = intersects[0].object;
        const data = hit.userData;

        // Toggle: click same one → deselect
        if (selectedConcejo === hit) {
            selectedConcejo = null;
            detailCard.classList.remove('visible');
            return;
        }

        selectedConcejo = hit;
        const entry = concejoMeshes.find(c => c.mesh === hit);
        if (entry) {
            entry.targetScaleY = GROW_FACTOR;
            hit.material.emissive.setHex(0x1a1a1a);

            // Show detail card if capital data exists
            const cap = capitalesData[data.name];
            if (cap) {
                showDetailCard(data.name, cap, data.elevation);
            }
        }
    } else {
        selectedConcejo = null;
        detailCard.classList.remove('visible');
    }
});

// ===== Detail Card =====
function showDetailCard(name, cap, elevation) {
    dcName.textContent = name;
    dcCapital.textContent = 'Capital: ' + cap.capital;
    dcComarca.textContent = cap.comarca;
    dcPopulation.textContent = cap.population.toLocaleString() + ' hab.';
    dcArea.textContent = cap.area + ' km\u00B2';
    dcElevation.textContent = elevation + ' m';
    dcDensity.textContent = (cap.population / cap.area).toFixed(1) + ' hab/km\u00B2';
    dcHighlights.textContent = cap.highlights;
    detailCard.classList.add('visible');
}

// ===== Resize =====
window.addEventListener('resize', () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
});

// ===== Animation =====
function animate() {
    requestAnimationFrame(animate);
    controls.update();

    if (waterPlane.visible) {
        waterPlane.position.y = 0.01 + Math.sin(Date.now() * 0.001) * 0.003;
    }

    // Animate beacons (pulse)
    const time = Date.now() * 0.001;
    for (const b of beaconMarkers) {
        const pulse = Math.sin(time * 2.5 + b.phase) * 0.5 + 0.5; // 0..1

        // Sphere glow pulse
        b.sphere.material.emissiveIntensity = 0.3 + pulse * 0.7;
        const s = 0.8 + pulse * 0.4;
        b.sphere.scale.set(s, s, s);

        // Ring expand & fade
        const ringScale = 1 + pulse * 2.5;
        b.ring.scale.set(ringScale, ringScale, 1);
        b.ring.material.opacity = 0.45 * (1 - pulse);
    }

    // Animate concejo scaleY (mountain emerge effect)
    for (const c of concejoMeshes) {
        const currentY = c.mesh.scale.y;
        const dy = c.targetScaleY - currentY;
        if (Math.abs(dy) > 0.001) {
            const newY = currentY + dy * ANIM_SPEED;
            c.mesh.scale.y = newY;
            c.edges.scale.y = newY;
        }
    }

    renderer.render(scene, camera);
}

// ===== Init =====
buildConcejos().catch(err => {
    console.error('Error building concejos:', err);
    loading.querySelector('p').textContent = 'Error cargando datos';
});

animate();
