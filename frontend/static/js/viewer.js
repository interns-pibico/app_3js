import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';

// ===== DOM Elements =====
const container = document.getElementById('canvas-container');
const dropOverlay = document.getElementById('drop-overlay');
const loadingOverlay = document.getElementById('loading-overlay');
const welcomeMessage = document.getElementById('welcome-message');
const infoPanel = document.getElementById('info-panel');
const fileInput = document.getElementById('file-input');

// Toolbar buttons
const btnOpen = document.getElementById('btn-open');
const btnReset = document.getElementById('btn-reset');
const btnGrid = document.getElementById('btn-grid');
const btnWireframe = document.getElementById('btn-wireframe');
const btnInfo = document.getElementById('btn-info');

// ===== Scene Setup =====
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe8ecf1);

const camera = new THREE.PerspectiveCamera(
    45,
    container.clientWidth / container.clientHeight,
    0.01,
    1000
);
camera.position.set(5, 3, 5);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(container.clientWidth, container.clientHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

// ===== Controls =====
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 0.1;
controls.maxDistance = 500;
controls.target.set(0, 0, 0);

// ===== Lights =====
const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
scene.add(ambientLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 1.0);
dirLight.position.set(5, 10, 7);
dirLight.castShadow = true;
dirLight.shadow.mapSize.width = 2048;
dirLight.shadow.mapSize.height = 2048;
dirLight.shadow.camera.near = 0.1;
dirLight.shadow.camera.far = 50;
dirLight.shadow.camera.left = -10;
dirLight.shadow.camera.right = 10;
dirLight.shadow.camera.top = 10;
dirLight.shadow.camera.bottom = -10;
scene.add(dirLight);

const hemiLight = new THREE.HemisphereLight(0xb1e1ff, 0xb97a20, 0.3);
scene.add(hemiLight);

// ===== Grid =====
const gridHelper = new THREE.GridHelper(20, 20, 0x4682b4, 0xb0c4de);
gridHelper.material.opacity = 0.4;
gridHelper.material.transparent = true;
scene.add(gridHelper);

// ===== Loaders =====
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.167.0/examples/jsm/libs/draco/');

const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(dracoLoader);

const objLoader = new OBJLoader();
const mtlLoader = new MTLLoader();

// ===== State =====
let currentModel = null;
let wireframeEnabled = false;
let gridVisible = true;
let infoPanelVisible = false;

// ===== Functions =====

function showLoading(show) {
    loadingOverlay.classList.toggle('active', show);
}

function hideWelcome() {
    if (welcomeMessage) {
        welcomeMessage.style.display = 'none';
    }
}

function clearModel() {
    if (currentModel) {
        scene.remove(currentModel);
        currentModel.traverse((child) => {
            if (child.geometry) child.geometry.dispose();
            if (child.material) {
                if (Array.isArray(child.material)) {
                    child.material.forEach(m => m.dispose());
                } else {
                    child.material.dispose();
                }
            }
        });
        currentModel = null;
    }
}

function centerAndScaleModel(object) {
    const box = new THREE.Box3().setFromObject(object);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());

    // Center the model
    object.position.sub(center);

    // Scale to fit in a ~4 unit bounding sphere
    const maxDim = Math.max(size.x, size.y, size.z);
    if (maxDim > 0) {
        const scale = 4 / maxDim;
        object.scale.multiplyScalar(scale);
    }

    // Recalculate after centering/scaling
    const newBox = new THREE.Box3().setFromObject(object);
    const newSize = newBox.getSize(new THREE.Vector3());
    const newCenter = newBox.getCenter(new THREE.Vector3());

    // Position camera
    const maxNewDim = Math.max(newSize.x, newSize.y, newSize.z);
    const dist = maxNewDim * 2;
    camera.position.set(dist, dist * 0.6, dist);
    controls.target.copy(newCenter);
    controls.update();

    return { size: newSize, originalSize: size };
}

function enableShadows(object) {
    object.traverse((child) => {
        if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
        }
    });
}

function updateModelInfo(object, filename, filesize) {
    let vertices = 0;
    let triangles = 0;
    let meshCount = 0;
    const materials = new Set();
    let textureCount = 0;

    object.traverse((child) => {
        if (child.isMesh) {
            meshCount++;
            const geo = child.geometry;
            if (geo.attributes.position) {
                vertices += geo.attributes.position.count;
            }
            if (geo.index) {
                triangles += geo.index.count / 3;
            } else if (geo.attributes.position) {
                triangles += geo.attributes.position.count / 3;
            }

            const mats = Array.isArray(child.material) ? child.material : [child.material];
            mats.forEach(m => {
                materials.add(m.name || m.uuid);
                ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'].forEach(key => {
                    if (m[key]) textureCount++;
                });
            });
        }
    });

    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3());

    const ext = filename.split('.').pop().toUpperCase();
    const sizeStr = filesize < 1024 * 1024
        ? (filesize / 1024).toFixed(1) + ' KB'
        : (filesize / (1024 * 1024)).toFixed(2) + ' MB';

    document.getElementById('info-filename').textContent = filename;
    document.getElementById('info-format').textContent = ext;
    document.getElementById('info-filesize').textContent = sizeStr;
    document.getElementById('info-vertices').textContent = vertices.toLocaleString();
    document.getElementById('info-triangles').textContent = Math.floor(triangles).toLocaleString();
    document.getElementById('info-meshes').textContent = meshCount;
    document.getElementById('info-width').textContent = size.x.toFixed(3);
    document.getElementById('info-height').textContent = size.y.toFixed(3);
    document.getElementById('info-depth').textContent = size.z.toFixed(3);
    document.getElementById('info-materials').textContent = materials.size;
    document.getElementById('info-textures').textContent = textureCount;
}

function applyWireframe(enabled) {
    if (!currentModel) return;
    currentModel.traverse((child) => {
        if (child.isMesh) {
            if (Array.isArray(child.material)) {
                child.material.forEach(m => { m.wireframe = enabled; });
            } else {
                child.material.wireframe = enabled;
            }
        }
    });
}

function loadModel(file) {
    const filename = file.name;
    const ext = filename.split('.').pop().toLowerCase();

    hideWelcome();
    showLoading(true);
    clearModel();

    const url = URL.createObjectURL(file);

    const onLoad = (object) => {
        currentModel = object;
        scene.add(currentModel);
        enableShadows(currentModel);
        centerAndScaleModel(currentModel);
        updateModelInfo(currentModel, filename, file.size);
        if (wireframeEnabled) applyWireframe(true);
        showLoading(false);
        URL.revokeObjectURL(url);
    };

    const onError = (error) => {
        console.error('Error loading model:', error);
        showLoading(false);
        URL.revokeObjectURL(url);
        alert('Error al cargar el modelo: ' + filename);
    };

    if (ext === 'glb' || ext === 'gltf') {
        gltfLoader.load(url, (gltf) => {
            onLoad(gltf.scene);
        }, undefined, onError);
    } else if (ext === 'obj') {
        objLoader.load(url, (obj) => {
            // Apply a default material if none exists
            obj.traverse((child) => {
                if (child.isMesh && !child.material.name) {
                    child.material = new THREE.MeshStandardMaterial({
                        color: 0x8899aa,
                        roughness: 0.6,
                        metalness: 0.2,
                    });
                }
            });
            onLoad(obj);
        }, undefined, onError);
    } else {
        showLoading(false);
        alert('Formato no soportado: .' + ext + '\nFormatos válidos: GLB, GLTF, OBJ');
    }
}

function resetCamera() {
    if (currentModel) {
        centerAndScaleModel(currentModel);
    } else {
        camera.position.set(5, 3, 5);
        controls.target.set(0, 0, 0);
        controls.update();
    }
}

// ===== Event Listeners =====

// Open file
btnOpen.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
        loadModel(e.target.files[0]);
        fileInput.value = '';
    }
});

// Reset camera
btnReset.addEventListener('click', resetCamera);

// Toggle grid
btnGrid.addEventListener('click', () => {
    gridVisible = !gridVisible;
    gridHelper.visible = gridVisible;
    btnGrid.classList.toggle('active', gridVisible);
});

// Toggle wireframe
btnWireframe.addEventListener('click', () => {
    wireframeEnabled = !wireframeEnabled;
    applyWireframe(wireframeEnabled);
    btnWireframe.classList.toggle('active', wireframeEnabled);
});

// Toggle info panel
btnInfo.addEventListener('click', () => {
    infoPanelVisible = !infoPanelVisible;
    infoPanel.classList.toggle('visible', infoPanelVisible);
    btnInfo.classList.toggle('active', infoPanelVisible);
});

// ===== Drag and Drop =====
let dragCounter = 0;

window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragCounter++;
    dropOverlay.classList.add('active');
});

window.addEventListener('dragover', (e) => {
    e.preventDefault();
});

window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragCounter--;
    if (dragCounter <= 0) {
        dragCounter = 0;
        dropOverlay.classList.remove('active');
    }
});

window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragCounter = 0;
    dropOverlay.classList.remove('active');

    const files = e.dataTransfer.files;
    if (files.length > 0) {
        loadModel(files[0]);
    }
});

// ===== Resize =====
window.addEventListener('resize', () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
});

// ===== Animation Loop =====
function animate() {
    requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
}

animate();
