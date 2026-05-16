import * as THREE from 'three';
import { PointerLockControls } from 'https://unpkg.com/three@0.160.0/examples/jsm/controls/PointerLockControls.js';
import { Chunk } from '../world/Chunk.js';

// --- INITIALIZE ENGINE ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x72aee6); 
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
renderer.setSize(window.innerWidth, window.innerHeight);
document.getElementById('game-container').appendChild(renderer.domElement);
scene.add(new THREE.AmbientLight(0xffffff, 1.2));

// --- GAME STATE ---
let gameMode = 'creative';
let currentWorldId = null; 
let health = 10;
let activeSlot = 0;
const hotbarContents = [1, 2, 3, 4, 5, 0, 0, 0, 0];
const moveState = { w: false, a: false, s: false, d: false, jump: false, shift: false };
const velocity = new THREE.Vector3();
const instancedMeshes = {}; 
const instanceMapping = {}; 
const dummy = new THREE.Object3D();
const geometry = new THREE.BoxGeometry(1, 1, 1);
const controls = new PointerLockControls(camera, document.body);
let myChunk = new Chunk(64); 

// --- DEBUG UI DOM BINDINGS ---
const fpsEl = document.getElementById('val-fps');
const xEl = document.getElementById('val-x');
const yEl = document.getElementById('val-y');
const zEl = document.getElementById('val-z');
let fpsUpdateCounter = 0;

// --- DYNAMIC WHITE OUTLINE HIGHLIGHTER ---
const edgeGeo = new THREE.EdgesGeometry(geometry);
const lineMat = new THREE.LineBasicMaterial({ color: 0xffffff, linewidth: 2 });
const blockOutline = new THREE.LineSegments(edgeGeo, lineMat);
blockOutline.visible = false; 
scene.add(blockOutline);

// --- PROCEDURAL TEXTURE GENERATOR ---
function createVoxelTexture(baseColor, noiseColor, patternType) {
    const canvas = document.createElement('canvas');
    canvas.width = 16; canvas.height = 16;
    const ctx = canvas.getContext('2d');
    
    for (let x = 0; x < 16; x++) {
        for (let y = 0; y < 16; y++) {
            ctx.fillStyle = Math.random() > 0.7 ? noiseColor : baseColor;
            if (patternType === 'brick' && (y % 4 === 0 || x % 4 === 0)) ctx.fillStyle = '#4a4a4a';
            if (patternType === 'wood' && (x === 0 || x === 15 || y === 0 || y === 15)) ctx.fillStyle = '#3e2723';
            if (patternType === 'leaves' && Math.random() > 0.5) ctx.fillStyle = '#1b5e20';
            if (patternType === 'creeper' && (x % 3 === 0 || y % 5 === 0)) ctx.fillStyle = '#003300';
            ctx.fillRect(x, y, 1, 1);
        }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    return new THREE.MeshLambertMaterial({ map: texture });
}

const materialMap = {
    1: createVoxelTexture('#4caf50', '#388e3c', 'grass'),
    2: createVoxelTexture('#8d6e63', '#5d4037', 'dirt'),
    3: createVoxelTexture('#9e9e9e', '#757575', 'stone'),
    4: createVoxelTexture('#a1887f', '#6d4c41', 'wood'),
    5: createVoxelTexture('#2e7d32', '#1b5e20', 'leaves')
};

// --- CREEPER ---
let creeperMesh;
let creeperHealth = 3;
let creeperFlashTimer = 0;
const creeperVelocity = new THREE.Vector3();

function spawnCreeper(x, y, z) {
    const creeperGeo = new THREE.BoxGeometry(0.8, 1.9, 0.8);
    const creeperMat = createVoxelTexture('#00cc44', '#009922', 'creeper');
    creeperMesh = new THREE.Mesh(creeperGeo, creeperMat);
    creeperMesh.position.set(x, y, z);
    scene.add(creeperMesh);
}

// --- COMPLEX HIGH-QUALITY TERRAIN GENERATOR ---
function generateWorld() {
    const layeredNoise = (x, z) => {
        const baseHills = Math.sin(x / 14) * Math.cos(z / 14) * 6;
        const roughDetail = Math.cos(x / 4) * Math.sin(z / 5) * 1.8;
        return baseHills + roughDetail + 16;
    };

    for (let x = 0; x < myChunk.size; x++) {
        for (let z = 0; z < myChunk.size; z++) {
            let surfaceHeight = Math.floor(layeredNoise(x, z));
            surfaceHeight = Math.max(2, Math.min(surfaceHeight, 45)); 

            for (let y = 0; y < 64; y++) {
                if (y < surfaceHeight - 4) {
                    myChunk.setBlock(x, y, z, 3); 
                } else if (y < surfaceHeight) {
                    myChunk.setBlock(x, y, z, 2); 
                } else if (y === surfaceHeight) {
                    myChunk.setBlock(x, y, z, 1); 
                    if (Math.random() > 0.982 && x > 4 && x < 60 && z > 4 && z < 60) {
                        spawnTree(x, y + 1, z);
                    }
                }
            }
        }
    }
}

function spawnTree(tx, ty, tz) {
    for (let i = 0; i < 5; i++) myChunk.setBlock(tx, ty + i, tz, 4);
    for (let x = -2; x <= 2; x++) 
        for (let y = 3; y <= 5; y++) 
            for (let z = -2; z <= 2; z++) 
                if (!myChunk.getBlock(tx + x, ty + y, tz + z)) myChunk.setBlock(tx + x, ty + y, tz + z, 5);
}

function getHighestBlock(x, z) {
    for (let y = 63; y >= 0; y--) {
        if (myChunk.getBlock(Math.floor(x), y, Math.floor(z)) > 0) return y;
    }
    return 16;
}

// --- LOCALSTORAGE PERSISTENT SAVING SYSTEM ---
function loadWorldList() {
    const listContainer = document.getElementById('world-list-container');
    listContainer.innerHTML = '';
    
    let worlds = JSON.parse(localStorage.getItem('ih_worlds') || '[]');
    
    if(worlds.length === 0) {
        listContainer.innerHTML = `<div style="text-align:center;color:#888;padding-top:70px;">No Worlds Found</div>`;
        toggleLaunchButtons(false);
        return;
    }

    worlds.forEach(w => {
        const row = document.createElement('div');
        row.className = `world-item ${currentWorldId === w.id ? 'selected' : ''}`;
        row.onclick = () => selectWorld(w.id);
        
        row.innerHTML = `
            <span>🏞️ ${w.name}</span>
            <button class="delete-btn" onclick="window.triggerWorldDeletion(event, '${w.id}')">DELETE</button>
        `;
        listContainer.appendChild(row);
    });
}

function selectWorld(id) {
    currentWorldId = id;
    loadWorldList(); 
    toggleLaunchButtons(true);
}

function toggleLaunchButtons(enabled) {
    document.getElementById('play-survival-btn').classList.toggle('disabled', !enabled);
    document.getElementById('play-creative-btn').classList.toggle('disabled', !enabled);
}

function saveWorldData() {
    if (!currentWorldId) return;
    const blockDataString = myChunk.exportToString();
    localStorage.setItem(`ih_data_${currentWorldId}`, blockDataString);
}

window.triggerWorldCreation = () => {
    const input = document.getElementById('world-name-input');
    const name = input.value.trim() || "New Horizon";
    const id = 'world_' + Date.now();
    
    let worlds = JSON.parse(localStorage.getItem('ih_worlds') || '[]');
    worlds.push({ id, name });
    localStorage.setItem('ih_worlds', JSON.stringify(worlds));
    
    // Auto-generate fresh procedural terrain for this new slot allocation
    myChunk = new Chunk(64);
    generateWorld();
    
    currentWorldId = id;
    saveWorldData(); // Write background generation string straight to disk
    
    input.value = '';
    selectWorld(id);
};

window.triggerWorldDeletion = (event, id) => {
    event.stopPropagation(); // Prevents selection tracking from picking up target instantly
    
    let worlds = JSON.parse(localStorage.getItem('ih_worlds') || '[]');
    worlds = worlds.filter(w => w.id !== id);
    localStorage.setItem('ih_worlds', JSON.stringify(worlds));
    
    localStorage.removeItem(`ih_data_${id}`);
    if (currentWorldId === id) currentWorldId = null;
    
    loadWorldList();
};

window.launchSelectedWorld = (mode) => {
    if(!currentWorldId) return;
    
    gameMode = mode;
    document.getElementById('home-page').style.display = 'none';
    document.getElementById('game-container').style.display = 'block';
    document.getElementById('debug-panel').style.display = 'block';
    
    if (mode === 'survival') {
        document.getElementById('hud').style.display = 'flex';
        updateHealthUI();
    }
    
    // Retrieve world binary save string block from localStorage disk
    const savedString = localStorage.getItem(`ih_data_${currentWorldId}`);
    if (savedString) {
        myChunk.importFromString(savedString);
    }
    
    updateWorldMesh();

    const spawnX = 32.5;
    const spawnZ = 32.5;
    const spawnY = getHighestBlock(spawnX, spawnZ) + 2.5; 
    
    camera.position.set(spawnX, spawnY, spawnZ);
    velocity.set(0, 0, 0); 

    spawnCreeper(32.5, spawnY, 37.5); 
    controls.lock();
};

function updateHealthUI() {
    const container = document.getElementById('health-bar');
    container.innerHTML = '';
    for (let i = 0; i < health; i++) container.innerHTML += '<span class="heart">❤</span>';
}

// --- PERFORMANCE INSTANCED MESHES ---
function updateWorldMesh() {
    Object.keys(instancedMeshes).forEach(type => {
        scene.remove(instancedMeshes[type]);
        delete instanceMapping[type];
    });
    
    const blockCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (let x = 0; x < myChunk.size; x++) {
        for (let y = 0; y < 64; y++) {
            for (let z = 0; z < myChunk.size; z++) {
                const t = myChunk.getBlock(x, y, z);
                if (t > 0) blockCounts[t]++;
            }
        }
    }

    Object.keys(blockCounts).forEach(type => {
        const count = blockCounts[type];
        if (count === 0) return;
        
        const instMesh = new THREE.InstancedMesh(geometry, materialMap[type], count);
        instanceMapping[type] = []; 
        let idx = 0;
        
        for (let x = 0; x < myChunk.size; x++) {
            for (let y = 0; y < 64; y++) {
                for (let z = 0; z < myChunk.size; z++) {
                    if (myChunk.getBlock(x, y, z) == type) {
                        dummy.position.set(x, y, z);
                        dummy.updateMatrix();
                        instMesh.setMatrixAt(idx, dummy.matrix);
                        instanceMapping[type][idx] = { x, y, z };
                        idx++;
                    }
                }
            }
        }
        instMesh.instanceMatrix.needsUpdate = true;
        scene.add(instMesh);
        instancedMeshes[type] = instMesh;
    });
}

function isInsideBlock(x, y, z) {
    if(x < 0 || x >= myChunk.size || y < 0 || y >= 64 || z < 0 || z >= myChunk.size) return false;
    return myChunk.getBlock(Math.floor(x), Math.floor(y), Math.floor(z)) > 0;
}

function checkCollision(pos) {
    const r = 0.22; const h = 1.6;
    const points = [
        {x: pos.x-r, y: pos.y-h, z: pos.z-r}, {x: pos.x+r, y: pos.y-h, z: pos.z-r},
        {x: pos.x-r, y: pos.y-h, z: pos.z+r}, {x: pos.x+r, y: pos.y-h, z: pos.z+r},
        {x: pos.x, y: pos.y-0.8, z: pos.z}, {x: pos.x, y: pos.y, z: pos.z}
    ];
    for(let p of points) if(isInsideBlock(p.x, p.y, p.z)) return true;
    return false;
}

// --- INTERACTION HANDLING ---
window.setItem = (id, emoji) => {
    hotbarContents[activeSlot] = id;
    document.getElementById(`slot-${activeSlot}`).innerText = emoji;
};

window.addEventListener('wheel', (e) => {
    activeSlot = (activeSlot + (e.deltaY > 0 ? 1 : -1) + 9) % 9;
    document.querySelectorAll('.hotbar-slot').forEach((s, i) => s.classList.toggle('active', i === activeSlot));
});

window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'e' && gameMode === 'creative') {
        window.isInvOpen = !window.isInvOpen;
        document.getElementById('inventory-overlay').style.display = window.isInvOpen ? 'flex' : 'none';
        if (window.isInvOpen) controls.unlock(); else controls.lock();
    }
    if (k === 'shift') moveState.shift = true;
    if (moveState.hasOwnProperty(k)) moveState[k] = true;
    if (k === ' ') moveState.jump = true;
});

window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'shift') moveState.shift = false;
    if (moveState.hasOwnProperty(k)) moveState[k] = false;
    if (k === ' ') moveState.jump = false;
});

function getTargetedVoxel() {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera({ x: 0, y: 0 }, camera);
    const activeMeshes = Object.values(instancedMeshes);
    const hits = raycaster.intersectObjects(activeMeshes);
    
    if (hits.length > 0 && hits[0].distance < 6) {
        const hitMesh = hits[0].object;
        const instanceId = hits[0].instanceId;
        
        let blockType = null;
        Object.keys(instancedMeshes).forEach(type => {
            if (instancedMeshes[type] === hitMesh) blockType = type;
        });
        
        if (blockType && instanceMapping[blockType] && instanceMapping[blockType][instanceId]) {
            return {
                coords: instanceMapping[blockType][instanceId],
                normal: hits[0].face.normal,
                hit: hits[0]
            };
        }
    }
    return null;
}

// --- ATTACK, INTERACT, AND AUTO-SAVE TRIPPERS ---
document.addEventListener('mousedown', (e) => {
    if (!controls.isLocked) return;
    
    if (e.button === 0 && creeperMesh) {
        const attackRay = new THREE.Raycaster();
        attackRay.setFromCamera({ x: 0, y: 0 }, camera);
        const hits = attackRay.intersectObject(creeperMesh);
        
        if (hits.length > 0 && hits[0].distance < 4.5) {
            creeperHealth--;
            creeperFlashTimer = 0.15; 
            creeperMesh.material.color.setHex(0xff3333); 
            
            if (creeperHealth <= 0) {
                scene.remove(creeperMesh);
                creeperMesh = null;
            }
            return; 
        }
    }
    
    const target = getTargetedVoxel();
    if (target) {
        if (e.button === 0) {
            myChunk.setBlock(target.coords.x, target.coords.y, target.coords.z, 0);
            updateWorldMesh();
            saveWorldData(); // Instant persistent saving upon block destruction
        } else if (e.button === 2) {
            const placeX = target.coords.x + target.normal.x;
            const placeY = target.coords.y + target.normal.y;
            const placeZ = target.coords.z + target.normal.z;
            
            const chosenBlock = hotbarContents[activeSlot];
            if (chosenBlock > 0 && !isInsideBlock(placeX, placeY, placeZ) && placeY < 64) {
                myChunk.setBlock(placeX, placeY, placeZ, chosenBlock);
                updateWorldMesh();
                saveWorldData(); // Instant persistent saving upon block placement
            }
        }
    }
});

// --- FLUID PHYSICS ENGINE LOOP ---
let prevTime = performance.now();
function animate() {
    requestAnimationFrame(animate);
    const time = performance.now();
    const dt = Math.min((time - prevTime) / 1000, 0.04); 
    prevTime = time;

    if (controls.isLocked) {
        const oldPos = camera.position.clone();
        
        fpsUpdateCounter++;
        if (fpsUpdateCounter % 10 === 0) {
            fpsEl.innerText = Math.round(1 / dt);
            xEl.innerText = camera.position.x.toFixed(2);
            yEl.innerText = camera.position.y.toFixed(2);
            zEl.innerText = camera.position.z.toFixed(2);
        }

        const movementSpeed = (gameMode === 'creative') ? 12.0 : 6.5;

        if (moveState.w) controls.moveForward(movementSpeed * dt);
        if (moveState.s) controls.moveForward(-movementSpeed * dt);
        if (moveState.a) controls.moveRight(-movementSpeed * dt);
        if (moveState.d) controls.moveRight(movementSpeed * dt);

        if(checkCollision(camera.position)) {
            camera.position.x = oldPos.x;
            camera.position.z = oldPos.z;
        }

        if (gameMode === 'creative') {
            velocity.y = 0; 
            if (moveState.jump) camera.position.y += movementSpeed * dt;   
            if (moveState.shift) camera.position.y -= movementSpeed * dt;  
            
            if (checkCollision(camera.position)) {
                camera.position.y = oldPos.y;
            }
        } else {
            velocity.y -= 24 * dt; 
            camera.position.y += velocity.y * dt;

            if (checkCollision(camera.position)) {
                if(velocity.y < -13.5) {
                    health--; updateHealthUI();
                    if(health <= 0) location.reload();
                }
                camera.position.y = oldPos.y;
                velocity.y = 0;
                if(moveState.jump) velocity.y = 8.2; 
            }
        }

        if (camera.position.y < 1.0) {
            location.reload(); 
        }

        const targeted = getTargetedVoxel();
        if (targeted) {
            blockOutline.position.set(targeted.coords.x, targeted.coords.y, targeted.coords.z);
            blockOutline.visible = true;
        } else {
            blockOutline.visible = false;
        }

        if (creeperMesh) {
            if (creeperFlashTimer > 0) {
                creeperFlashTimer -= dt;
                if (creeperFlashTimer <= 0) creeperMesh.material.color.setHex(0xffffff); 
            }

            creeperVelocity.y -= 22 * dt;
            creeperMesh.position.y += creeperVelocity.y * dt;

            let groundY = Math.floor(creeperMesh.position.y - 0.95);
            if (isInsideBlock(creeperMesh.position.x, groundY, creeperMesh.position.z)) {
                creeperMesh.position.y = groundY + 1.95;
                creeperVelocity.y = 0;
            }

            if (gameMode === 'survival') {
                const mobOldPos = creeperMesh.position.clone();
                const dirToPlayer = new THREE.Vector3().subVectors(camera.position, creeperMesh.position);
                dirToPlayer.y = 0; 
                dirToPlayer.normalize();

                const mobSpeed = 2.2;
                creeperMesh.position.addScaledVector(dirToPlayer, mobSpeed * dt);

                if (isInsideBlock(creeperMesh.position.x, creeperMesh.position.y - 0.5, creeperMesh.position.z)) {
                    creeperMesh.position.x = mobOldPos.x;
                    creeperMesh.position.z = mobOldPos.z;
                    creeperVelocity.y = 5.5; 
                }

                if (creeperMesh.position.distanceTo(camera.position) < 1.4) {
                    health -= 2; updateHealthUI();
                    camera.position.x -= 2; 
                    if(health <= 0) location.reload();
                }
            }
        }
    }
    renderer.render(scene, camera);
}

// Initial structural boot load
loadWorldList();
animate();

window.addEventListener('click', () => {
    const homePage = document.getElementById('home-page');
    if (homePage && homePage.style.display === 'none' && !window.isInvOpen) {
        controls.lock();
    }
});