export type Terrain = "plains" | "grassland" | "mountain";
export type Faction = "crimson" | "azure" | "border";

export interface HexCoord { q: number; r: number; }

export interface HexTile extends HexCoord {
  terrain: Terrain;
  faction: Faction;
  elevation: number;
  passable: boolean;
}

export const HEX_SIZE = 1.25;

export const TERRAIN_INFO: Record<Terrain, { name: string; detail: string }> = {
  plains: { name: "平原", detail: "可通行 · 食物 +1 · 生产力 +1" },
  grassland: { name: "草地", detail: "可通行 · 食物 +2" },
  mountain: { name: "山脉", detail: "不可通行 · 天然屏障" },
};

export const FACTION_INFO: Record<Faction, { name: string; color: string }> = {
  crimson: { name: "赤曜阵营", color: "#b85345" },
  azure: { name: "苍穹阵营", color: "#467ea5" },
  border: { name: "中立分界线", color: "#d5b766" },
};

function hash(q: number, r: number): number {
  const value = Math.sin(q * 127.1 + r * 311.7 + 823.17) * 43758.5453;
  return value - Math.floor(value);
}

// (q, r) 与 (-q, -r) 使用同一个随机值，使双方山脉中心对称。
function symmetricHash(q: number, r: number): number {
  const useOriginal = q > 0 || (q === 0 && r >= 0);
  return useOriginal ? hash(q, r) : hash(-q, -r);
}

// 曲线关于地图中心反对称，旋转 180° 后双方精确互换。
export function boundaryAt(r: number): number {
  return 1.65 * Math.sin(r * 0.42);
}

export function generateBoard(radius = 13): HexTile[] {
  const tiles: HexTile[] = [];

  for (let q = -radius; q <= radius; q += 1) {
    const rMin = Math.max(-radius, -q - radius);
    const rMax = Math.min(radius, -q + radius);

    for (let r = rMin; r <= rMax; r += 1) {
      const relativeX = q + r / 2 - boundaryAt(r);
      const faction: Faction = Math.abs(relativeX) < 0.38
        ? "border"
        : relativeX < 0 ? "crimson" : "azure";
      const terrainValue = symmetricHash(q, r);
      const terrain: Terrain = faction !== "border" && terrainValue > 0.76
        ? "mountain"
        : terrainValue < 0.38 ? "grassland" : "plains";

      tiles.push({
        q, r, faction, terrain,
        passable: terrain !== "mountain",
        elevation: 0.32,
      });
    }
  }

  return tiles;
}

export function hexToWorld({ q, r }: HexCoord): { x: number; z: number } {
  return {
    x: HEX_SIZE * Math.sqrt(3) * (q + r / 2),
    z: HEX_SIZE * 1.5 * r,
  };
}
