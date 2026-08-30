import "./style.css";
import {
  ArcRotateCamera,
  Color3,
  Color4,
  Curve3,
  DirectionalLight,
  Engine,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  PointerEventTypes,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Vector3,
} from "@babylonjs/core";
import {
  boundaryAt,
  FACTION_INFO,
  generateBoard,
  HEX_SIZE,
  hexToWorld,
  TERRAIN_INFO,
  type Faction,
  type HexTile,
  type Terrain,
} from "./board";
import { DeploymentController } from "./game/deployment-ui";
import { GameCore, type CellForces } from "./game/core";

const canvas = document.querySelector<HTMLCanvasElement>("#game-canvas");
if (!canvas) throw new Error("找不到游戏画布");

const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
const scene = new Scene(engine);
scene.clearColor = new Color4(0.035, 0.075, 0.095, 1);

const camera = new ArcRotateCamera("camera", -Math.PI / 3.8, Math.PI / 3.25, 43, Vector3.Zero(), scene);
camera.lowerRadiusLimit = 12;
camera.upperRadiusLimit = 72;
camera.lowerBetaLimit = 0.48;
camera.upperBetaLimit = 1.2;
camera.wheelPrecision = 28;
camera.panningSensibility = 62;
camera.attachControl(canvas, true);

const skyLight = new HemisphericLight("sky", Vector3.Up(), scene);
skyLight.intensity = 1.35;
skyLight.groundColor = new Color3(0.12, 0.18, 0.2);

const sun = new DirectionalLight("sun", new Vector3(-0.65, -1, 0.45), scene);
sun.position = new Vector3(16, 24, -12);
sun.intensity = 1.8;
const shadows = new ShadowGenerator(1024, sun);
shadows.useBlurExponentialShadowMap = true;
shadows.blurKernel = 12;

const factionColors: Record<Faction, Record<Terrain, string>> = {
  crimson: { plains: "#9f684e", grassland: "#77834f", mountain: "#73574d" },
  azure: { plains: "#557f83", grassland: "#4d8069", mountain: "#4d626b" },
  border: { plains: "#9b8e64", grassland: "#78845b", mountain: "#756f5d" },
};
const materials = new Map<string, StandardMaterial>();

for (const faction of Object.keys(factionColors) as Faction[]) {
  for (const terrain of Object.keys(TERRAIN_INFO) as Terrain[]) {
    const material = new StandardMaterial(`${faction}-${terrain}`, scene);
    material.diffuseColor = Color3.FromHexString(factionColors[faction][terrain]);
    material.specularColor = new Color3(0.07, 0.07, 0.06);
    material.specularPower = terrain === "mountain" ? 20 : 10;
    materials.set(`${faction}-${terrain}`, material);
  }
}

const rockMaterial = new StandardMaterial("mountain-rock", scene);
rockMaterial.diffuseColor = Color3.FromHexString("#77736b");
rockMaterial.specularColor = new Color3(0.12, 0.12, 0.11);
rockMaterial.specularPower = 18;

const darkRockMaterial = new StandardMaterial("mountain-rock-dark", scene);
darkRockMaterial.diffuseColor = Color3.FromHexString("#575650");
darkRockMaterial.specularColor = new Color3(0.08, 0.08, 0.07);

const snowMaterial = new StandardMaterial("mountain-snow", scene);
snowMaterial.diffuseColor = Color3.FromHexString("#d9d8d0");
snowMaterial.specularColor = new Color3(0.25, 0.27, 0.28);
snowMaterial.specularPower = 32;

// 半径 13：547 个地块。
const board = generateBoard(13);
const tileMeshes = new Map<string, Mesh>();

for (const tile of board) {
  const { x, z } = hexToWorld(tile);
  const mesh = MeshBuilder.CreateCylinder(`hex-${tile.q}-${tile.r}`, {
    height: tile.elevation,
    diameter: HEX_SIZE * 1.94,
    tessellation: 6,
    subdivisions: 1,
  }, scene);
  mesh.position.set(x, tile.elevation / 2 - 0.2, z);
  mesh.rotation.y = Math.PI / 6;
  mesh.material = materials.get(`${tile.faction}-${tile.terrain}`)!;
  mesh.metadata = { tile };
  mesh.receiveShadows = true;
  tileMeshes.set(`${tile.q},${tile.r}`, mesh);

  if (tile.terrain === "mountain") addMountain(tile, x, z);
}

addFactionBoundary();

function createHighlight(name: string, color: Color3, alpha: number): Mesh {
  const highlight = MeshBuilder.CreateCylinder(name, {
    height: 0.035,
    diameter: HEX_SIZE * 1.82,
    tessellation: 6,
  }, scene);
  highlight.rotation.y = Math.PI / 6;
  highlight.isPickable = false;
  highlight.setEnabled(false);
  const material = new StandardMaterial(`${name}-material`, scene);
  material.diffuseColor = color;
  material.emissiveColor = color.scale(0.65);
  material.alpha = alpha;
  highlight.material = material;
  return highlight;
}

const hoverMarker = createHighlight("hover", new Color3(0.82, 0.93, 1), 0.55);
const selectionMarker = createHighlight("selection", new Color3(1, 0.72, 0.18), 0.82);

const deploymentMaterials = createDeploymentMaterials();
let deploymentMeshes: Mesh[] = [];
const game = new GameCore(board);
const deploymentController = new DeploymentController(game, renderDeployment);
renderDeployment();

function placeMarker(marker: Mesh, mesh: Mesh): void {
  const tile = (mesh.metadata as { tile: HexTile }).tile;
  marker.position.set(mesh.position.x, tile.elevation - 0.155, mesh.position.z);
  marker.setEnabled(true);
}

scene.onPointerObservable.add((pointerInfo) => {
  if (pointerInfo.type === PointerEventTypes.POINTERMOVE) {
    const picked = scene.pick(scene.pointerX, scene.pointerY, (mesh) => Boolean(mesh.metadata?.tile));
    if (picked?.hit && picked.pickedMesh) {
      placeMarker(hoverMarker, picked.pickedMesh as Mesh);
      canvas.style.cursor = "pointer";
    } else {
      hoverMarker.setEnabled(false);
      canvas.style.cursor = "grab";
    }
  }

  if (pointerInfo.type === PointerEventTypes.POINTERPICK && pointerInfo.pickInfo?.pickedMesh?.metadata?.tile) {
    const mesh = pointerInfo.pickInfo.pickedMesh as Mesh;
    const tile = (mesh.metadata as { tile: HexTile }).tile;
    placeMarker(selectionMarker, mesh);
    deploymentController.handleTile(tile);
    showTile(tile);
  }
});

function createDeploymentMaterials(): Record<string, StandardMaterial> {
  const result: Record<string, StandardMaterial> = {};
  const colors: Record<string, string> = {
    crimson: "#d96655",
    azure: "#57a1cf",
    infantry: "#e5d4b3",
    scout: "#e9c96e",
    artillery: "#525b5e",
    structure: "#d7b45f",
    pit: "#241d19",
  };
  for (const [name, color] of Object.entries(colors)) {
    const material = new StandardMaterial(`deployment-${name}`, scene);
    material.diffuseColor = Color3.FromHexString(color);
    material.emissiveColor = material.diffuseColor.scale(name === "crimson" || name === "azure" ? 0.45 : 0.18);
    material.specularColor = Color3.Black();
    if (name === "crimson" || name === "azure") material.alpha = 0.7;
    result[name] = material;
  }
  return result;
}

function renderDeployment(): void {
  for (const mesh of deploymentMeshes) mesh.dispose();
  deploymentMeshes = [];
  const snapshot = game.snapshot(deploymentController.currentPlayer);

  for (const [key, cell] of snapshot.cells) {
    const tileMesh = tileMeshes.get(key);
    if (!tileMesh) continue;
    const tile = (tileMesh.metadata as { tile: HexTile }).tile;
    const topY = tile.elevation - 0.2;
    const overlay = MeshBuilder.CreateCylinder(`occupied-${key}`, {
      height: 0.045,
      diameter: HEX_SIZE * 1.76,
      tessellation: 6,
    }, scene);
    overlay.position.set(tileMesh.position.x, topY + 0.025, tileMesh.position.z);
    overlay.rotation.y = Math.PI / 6;
    overlay.material = deploymentMaterials[deploymentController.currentPlayer];
    overlay.isPickable = false;
    deploymentMeshes.push(overlay);
    addDeploymentTokens(tileMesh.position.x, topY, tileMesh.position.z, cell, key);
  }
}

function addDeploymentTokens(x: number, y: number, z: number, cell: Readonly<CellForces>, key: string): void {
  const add = (mesh: Mesh, material: StandardMaterial): void => {
    mesh.material = material;
    mesh.isPickable = false;
    shadows.addShadowCaster(mesh);
    deploymentMeshes.push(mesh);
  };

  if (cell.infantry > 0) {
    const token = MeshBuilder.CreateCylinder(`infantry-${key}`, { height: 0.42, diameter: 0.42, tessellation: 10 }, scene);
    token.position.set(x - 0.28, y + 0.23, z);
    add(token, deploymentMaterials.infantry);
  }
  if (cell.scouts > 0) {
    const token = MeshBuilder.CreateSphere(`scout-${key}`, { diameter: 0.34, segments: 8 }, scene);
    token.position.set(x + 0.28, y + 0.28, z - 0.08);
    add(token, deploymentMaterials.scout);
  }
  if (cell.artillery > 0) {
    const token = MeshBuilder.CreateBox(`artillery-${key}`, { width: 0.55, height: 0.3, depth: 0.36 }, scene);
    token.position.set(x, y + 0.18, z + 0.13);
    add(token, deploymentMaterials.artillery);
  }
  if (cell.flagBase) {
    const base = MeshBuilder.CreateCylinder(`flag-base-${key}`, { height: 0.58, diameter: 0.36, tessellation: 8 }, scene);
    base.position.set(x, y + 0.3, z);
    add(base, deploymentMaterials.structure);
    if (cell.hasFlag) {
      const flag = MeshBuilder.CreateBox(`flag-${key}`, { width: 0.42, height: 0.22, depth: 0.04 }, scene);
      flag.position.set(x + 0.2, y + 0.52, z);
      add(flag, deploymentMaterials.scout);
    }
  }
  if (cell.pit) {
    const pit = MeshBuilder.CreateTorus(`pit-${key}`, { diameter: 0.7, thickness: 0.12, tessellation: 18 }, scene);
    pit.position.set(x, y + 0.08, z);
    add(pit, deploymentMaterials.pit);
  }
}

function mountainRandom(seed: number): number {
  const value = Math.sin(seed * 91.73 + 17.31) * 15731.743;
  return value - Math.floor(value);
}

function addMountain(tile: HexTile, x: number, z: number): void {
  // 对称坐标共用同一组参数，另一侧的偏移旋转 180°。
  const canonical = tile.q > 0 || (tile.q === 0 && tile.r >= 0);
  const cq = canonical ? tile.q : -tile.q;
  const cr = canonical ? tile.r : -tile.r;
  const mirror = canonical ? 1 : -1;
  const seed = cq * 37.1 + cr * 73.9;
  const groundY = tile.elevation - 0.2;

  const peaks = [
    { ox: 0, oz: 0, height: 1.85, width: 1.28 },
    { ox: -0.43, oz: 0.2, height: 1.15, width: 0.9 },
    { ox: 0.4, oz: 0.3, height: 0.92, width: 0.78 },
  ];

  peaks.forEach((peak, index) => {
    const jitterX = (mountainRandom(seed + index * 3) - 0.5) * 0.2;
    const jitterZ = (mountainRandom(seed + index * 5 + 1) - 0.5) * 0.2;
    const height = peak.height * (0.9 + mountainRandom(seed + index * 7 + 2) * 0.18);
    const width = peak.width * (0.9 + mountainRandom(seed + index * 11 + 4) * 0.2);
    const px = x + (peak.ox + jitterX) * mirror;
    const pz = z + (peak.oz + jitterZ) * mirror;

    const rock = MeshBuilder.CreateCylinder(`mountain-peak-${index}`, {
      height,
      diameterTop: index === 0 ? 0.08 : 0,
      diameterBottom: width,
      tessellation: 7 + index,
    }, scene);
    rock.position.set(px, groundY + height / 2, pz);
    rock.rotation.y = mountainRandom(seed + index * 13) * Math.PI + (mirror < 0 ? Math.PI : 0);
    rock.scaling.x = 0.82 + mountainRandom(seed + index * 17) * 0.25;
    rock.material = index === 1 ? darkRockMaterial : rockMaterial;
    rock.isPickable = false;
    shadows.addShadowCaster(rock);

    if (index === 0) {
      const snowHeight = height * 0.32;
      const snow = MeshBuilder.CreateCylinder("mountain-snow-cap", {
        height: snowHeight,
        diameterTop: 0.07,
        diameterBottom: width * 0.34,
        tessellation: 7,
      }, scene);
      snow.position.set(px, groundY + height - snowHeight / 2 + 0.015, pz);
      snow.rotation.y = rock.rotation.y + 0.12;
      snow.scaling.x = rock.scaling.x;
      snow.material = snowMaterial;
      snow.isPickable = false;
      shadows.addShadowCaster(snow);
    }
  });

  for (let index = 0; index < 4; index += 1) {
    const angle = mountainRandom(seed + 50 + index) * Math.PI * 2;
    const distance = 0.48 + mountainRandom(seed + 60 + index) * 0.3;
    const height = 0.18 + mountainRandom(seed + 70 + index) * 0.24;
    const scree = MeshBuilder.CreatePolyhedron(`mountain-scree-${index}`, {
      type: 1,
      size: 0.2 + height * 0.35,
    }, scene);
    scree.position.set(
      x + Math.cos(angle) * distance * mirror,
      groundY + height * 0.35,
      z + Math.sin(angle) * distance * mirror,
    );
    scree.scaling.set(1.25, height / 0.3, 0.85);
    scree.rotation.set(angle * 0.17, angle, angle * 0.09);
    scree.material = darkRockMaterial;
    scree.isPickable = false;
    shadows.addShadowCaster(scree);
  }
}

function addFactionBoundary(): void {
  const controlPoints: Vector3[] = [];
  for (let r = -13; r <= 13; r += 0.2) {
    const q = boundaryAt(r) - r / 2;
    const point = hexToWorld({ q, r });
    controlPoints.push(new Vector3(point.x, 0.42, point.z));
  }

  const path = Curve3.CreateCatmullRomSpline(controlPoints, 4, false).getPoints();
  const line = MeshBuilder.CreateTube("faction-boundary", {
    path,
    radius: 0.075,
    tessellation: 8,
    cap: Mesh.CAP_ALL,
  }, scene);
  line.isPickable = false;
  const material = new StandardMaterial("faction-boundary-material", scene);
  material.diffuseColor = Color3.FromHexString(FACTION_INFO.border.color);
  material.emissiveColor = material.diffuseColor.scale(0.75);
  material.specularColor = Color3.Black();
  line.material = material;
}

function showTile(tile: HexTile): void {
  const terrain = TERRAIN_INFO[tile.terrain];
  const faction = FACTION_INFO[tile.faction];
  const name = document.querySelector<HTMLElement>("#tile-name");
  const detail = document.querySelector<HTMLElement>("#tile-detail");
  const icon = document.querySelector<HTMLElement>("#tile-icon");
  const card = document.querySelector<HTMLElement>("#tile-card");
  if (!name || !detail || !icon || !card) return;
  name.textContent = `${terrain.name}  (${tile.q}, ${tile.r})`;
  const deployment = game.snapshot(deploymentController.currentPlayer).cells.get(`${tile.q},${tile.r}`);
  const forces = deployment ? describeDeployment(deployment) : "未部署";
  detail.textContent = `${faction.name} · ${terrain.detail} · ${forces}`;
  icon.style.color = faction.color;
  card.classList.add("is-active");
}

function describeDeployment(cell: Readonly<CellForces>): string {
  const parts: string[] = [];
  if (cell.infantry > 0) parts.push(`步兵 ${cell.infantry.toLocaleString("zh-CN")}`);
  if (cell.scouts > 0) parts.push(`探马 ${cell.scouts}`);
  if (cell.artillery > 0) parts.push(`炮车 ${cell.artillery}`);
  if (cell.flagBase) parts.push(cell.hasFlag ? "军旗旗座" : "空旗座");
  if (cell.pit) parts.push("战坑");
  return parts.join("、") || "未部署";
}

window.addEventListener("resize", () => engine.resize());
engine.runRenderLoop(() => scene.render());
