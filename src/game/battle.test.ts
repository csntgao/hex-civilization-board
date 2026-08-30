import { describe, expect, it } from "vitest";
import { calculateWinnerSurvivors, createBattleReports, resolveInfantryBattle } from "./battle";

describe("平方差步兵战斗", () => {
  it.each([
    [2_000, 1_000, 1_732],
    [1_500, 1_000, 1_118],
    [1_200, 1_000, 663],
    [1_100, 1_000, 458],
    [1_001, 1_000, 44],
  ])("%i 对 %i 时胜方剩余 %i", (winner, loser, expected) => {
    expect(calculateWinnerSurvivors(winner, loser)).toBe(expected);
  });

  it("进攻方人数更多时占领目标地块", () => {
    const result = resolveInfantryBattle({
      attacker: "crimson",
      defender: "azure",
      attackerInfantry: 1_500,
      defenderInfantry: 1_000,
    });

    expect(result.winner).toBe("attacker");
    expect(result.attackerSurvivors).toBe(1_118);
    expect(result.defenderSurvivors).toBe(0);
    expect(result.resultingOwner).toBe("crimson");
  });

  it("防守方人数更多时继续占领目标地块", () => {
    const result = resolveInfantryBattle({
      attacker: "crimson",
      defender: "azure",
      attackerInfantry: 800,
      defenderInfantry: 1_200,
    });

    expect(result.winner).toBe("defender");
    expect(result.attackerSurvivors).toBe(0);
    expect(result.defenderSurvivors).toBe(894);
    expect(result.resultingOwner).toBe("azure");
  });

  it("人数相同则双方全灭且地块没有步兵归属", () => {
    const result = resolveInfantryBattle({
      attacker: "crimson",
      defender: "azure",
      attackerInfantry: 1_000,
      defenderInfantry: 1_000,
    });

    expect(result.winner).toBe("draw");
    expect(result.attackerSurvivors).toBe(0);
    expect(result.defenderSurvivors).toBe(0);
    expect(result.resultingOwner).toBeUndefined();
  });

  it("战报只向胜方提供斩杀人数", () => {
    const result = resolveInfantryBattle({
      attacker: "crimson",
      defender: "azure",
      attackerInfantry: 1_500,
      defenderInfantry: 1_000,
    });
    const reports = createBattleReports(result);

    expect(reports.crimson.kills).toBe(1_000);
    expect(reports.azure.kills).toBeUndefined();
    expect(reports.azure.ownSurvivors).toBe(0);
  });
});
