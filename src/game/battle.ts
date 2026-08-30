import type { PlayerId } from "./core";

export type BattleSide = "attacker" | "defender";
export type InfantryBattleWinner = BattleSide | "draw";

export interface InfantryBattleInput {
  attacker: PlayerId;
  defender: PlayerId;
  attackerInfantry: number;
  defenderInfantry: number;
}

export interface InfantryBattleResult extends InfantryBattleInput {
  winner: InfantryBattleWinner;
  winnerPlayer?: PlayerId;
  attackerSurvivors: number;
  defenderSurvivors: number;
  attackerCasualties: number;
  defenderCasualties: number;
  resultingOwner?: PlayerId;
}

export interface PlayerBattleReport {
  player: PlayerId;
  outcome: "victory" | "defeat" | "draw";
  ownSurvivors: number;
  kills?: number;
  resultingOwner?: PlayerId;
}

export function calculateWinnerSurvivors(winner: number, loser: number): number {
  assertInfantryCount(winner);
  assertInfantryCount(loser);
  if (winner <= loser) throw new Error("胜方人数必须大于败方人数");
  return Math.floor(Math.sqrt(winner ** 2 - loser ** 2));
}

export function resolveInfantryBattle(input: InfantryBattleInput): InfantryBattleResult {
  assertInfantryCount(input.attackerInfantry);
  assertInfantryCount(input.defenderInfantry);
  if (input.attacker === input.defender) throw new Error("进攻方与防守方不能是同一玩家");
  if (input.attackerInfantry === 0 || input.defenderInfantry === 0) throw new Error("步兵战斗双方人数必须大于零");

  if (input.attackerInfantry === input.defenderInfantry) {
    return {
      ...input,
      winner: "draw",
      attackerSurvivors: 0,
      defenderSurvivors: 0,
      attackerCasualties: input.attackerInfantry,
      defenderCasualties: input.defenderInfantry,
    };
  }

  if (input.attackerInfantry > input.defenderInfantry) {
    const survivors = calculateWinnerSurvivors(input.attackerInfantry, input.defenderInfantry);
    return {
      ...input,
      winner: "attacker",
      winnerPlayer: input.attacker,
      attackerSurvivors: survivors,
      defenderSurvivors: 0,
      attackerCasualties: input.attackerInfantry - survivors,
      defenderCasualties: input.defenderInfantry,
      resultingOwner: input.attacker,
    };
  }

  const survivors = calculateWinnerSurvivors(input.defenderInfantry, input.attackerInfantry);
  return {
    ...input,
    winner: "defender",
    winnerPlayer: input.defender,
    attackerSurvivors: 0,
    defenderSurvivors: survivors,
    attackerCasualties: input.attackerInfantry,
    defenderCasualties: input.defenderInfantry - survivors,
    resultingOwner: input.defender,
  };
}

export function createBattleReports(result: InfantryBattleResult): Record<PlayerId, PlayerBattleReport> {
  const draw = result.winner === "draw";
  const attackerWon = result.winner === "attacker";
  const defenderWon = result.winner === "defender";
  const attackerReport: PlayerBattleReport = {
    player: result.attacker,
    outcome: draw ? "draw" : attackerWon ? "victory" : "defeat",
    ownSurvivors: result.attackerSurvivors,
    kills: attackerWon ? result.defenderCasualties : undefined,
    resultingOwner: result.resultingOwner,
  };
  const defenderReport: PlayerBattleReport = {
    player: result.defender,
    outcome: draw ? "draw" : defenderWon ? "victory" : "defeat",
    ownSurvivors: result.defenderSurvivors,
    kills: defenderWon ? result.attackerCasualties : undefined,
    resultingOwner: result.resultingOwner,
  };

  return result.attacker === "crimson"
    ? { crimson: attackerReport, azure: defenderReport }
    : { crimson: defenderReport, azure: attackerReport };
}

function assertInfantryCount(value: number): void {
  if (!Number.isInteger(value) || value < 0) throw new Error("步兵人数必须是非负整数");
}
