import { describe, expect, it } from "vitest";
import { generateBoard, type HexTile } from "../board";
import {
  GameCore,
  RuleViolation,
  SECOND_PLAYER_DEPLOYMENT_TIME_MS,
  hexKey,
  type PlayerId,
} from "./core";

const board = generateBoard(13);

function deploymentTiles(player: PlayerId): HexTile[] {
  return board.filter((tile) => tile.faction === player && tile.passable);
}

function completeDeployment(game: GameCore, player: PlayerId): void {
  const tiles = deploymentTiles(player);
  const keys = tiles.slice(0, 12).map((tile) => hexKey(tile.q, tile.r));

  for (const key of keys.slice(0, 6)) game.place(player, key, "infantry", 2_000);
  game.place(player, keys[0], "scout", 1);
  game.place(player, keys[1], "scout", 2);
  game.place(player, keys[6], "artillery", 2);
  game.place(player, keys[7], "flagBase");
  game.place(player, keys[8], "flagBase");
  game.selectFlag(player, keys[8]);
  game.place(player, keys[9], "pit");
  game.place(player, keys[10], "pit");
  game.place(player, keys[11], "pit");
}

describe("GameCore 部署规则", () => {
  it("接受一套完整且合法的部署", () => {
    const game = new GameCore(board, "crimson");
    completeDeployment(game, "crimson");

    expect(game.validationErrors("crimson")).toEqual([]);
    expect(game.snapshot("crimson").totals).toEqual({
      infantry: 12_000,
      scouts: 3,
      artillery: 2,
      flagBases: 2,
      pits: 3,
      flags: 1,
    });
  });

  it("拒绝越界、山地与超过两千人的步兵部署", () => {
    const game = new GameCore(board, "crimson");
    const enemy = deploymentTiles("azure")[0];
    const mountain = board.find((tile) => tile.faction === "crimson" && !tile.passable)!;
    const own = deploymentTiles("crimson")[0];

    expect(() => game.place("crimson", hexKey(enemy.q, enemy.r), "infantry", 1)).toThrow(RuleViolation);
    expect(() => game.place("crimson", hexKey(mountain.q, mountain.r), "infantry", 1)).toThrow(RuleViolation);
    expect(() => game.place("crimson", hexKey(own.q, own.r), "infantry", 2_001)).toThrow("每个地块最多部署 2,000 名步兵");
  });

  it("执行旗座、战坑、炮车和步兵的同格限制", () => {
    const tiles = deploymentTiles("crimson");
    const infantryKey = hexKey(tiles[0].q, tiles[0].r);
    const artilleryKey = hexKey(tiles[1].q, tiles[1].r);
    const pitKey = hexKey(tiles[2].q, tiles[2].r);
    const game = new GameCore(board, "crimson");

    game.place("crimson", infantryKey, "infantry", 500);
    game.place("crimson", infantryKey, "scout");
    expect(() => game.place("crimson", infantryKey, "artillery")).toThrow("炮车不能与步兵");

    game.place("crimson", artilleryKey, "artillery", 2);
    game.place("crimson", artilleryKey, "scout");
    expect(game.snapshot("crimson").cells.get(artilleryKey)?.artillery).toBe(2);

    game.place("crimson", pitKey, "pit");
    expect(() => game.place("crimson", pitKey, "scout")).toThrow("探马不能与旗座或战坑同格");
  });

  it("确认后锁定部署并为另一方启动三分钟倒计时", () => {
    const game = new GameCore(board, "crimson");
    completeDeployment(game, "crimson");
    const now = 1_000;
    const result = game.ready("crimson", now);

    expect(result.waitingFor).toBe("azure");
    expect(result.deadline).toBe(now + SECOND_PLAYER_DEPLOYMENT_TIME_MS);
    const tile = deploymentTiles("crimson")[0];
    expect(() => game.place("crimson", hexKey(tile.q, tile.r), "scout")).toThrow("部署已锁定");
  });

  it("另一方已有合法部署时在超时点自动确认并开始游戏", () => {
    const game = new GameCore(board, "azure");
    completeDeployment(game, "crimson");
    completeDeployment(game, "azure");
    const result = game.ready("crimson", 5_000);

    game.checkDeploymentTimeout(result.deadline);

    expect(game.phase).toBe("playing");
    expect(game.snapshot("azure").ready).toBe(true);
    expect(game.winner).toBeUndefined();
  });

  it("另一方超时仍未合法部署时判先完成方获胜", () => {
    const game = new GameCore(board, "crimson");
    completeDeployment(game, "crimson");
    const result = game.ready("crimson", 8_000);

    const winner = game.checkDeploymentTimeout(result.deadline);

    expect(winner).toBe("crimson");
    expect(game.phase).toBe("finished");
    expect(game.finishReason).toBe("deployment-timeout");
  });
});
