import type { Faction, HexTile } from "../board";

export type PlayerId = Exclude<Faction, "border">;
export type DeploymentKind = "infantry" | "scout" | "artillery" | "flagBase" | "pit";
export type GamePhase = "deployment" | "playing" | "finished";

export interface CellForces {
  infantry: number;
  scouts: number;
  artillery: number;
  flagBase: boolean;
  hasFlag: boolean;
  pit: boolean;
}

export interface DeploymentTotals {
  infantry: number;
  scouts: number;
  artillery: number;
  flagBases: number;
  pits: number;
  flags: number;
}

export interface PlayerDeployment {
  cells: Map<string, CellForces>;
  ready: boolean;
}

export interface ReadyResult {
  phase: GamePhase;
  waitingFor?: PlayerId;
  deadline?: number;
}

export interface DeploymentSnapshot {
  player: PlayerId;
  ready: boolean;
  totals: DeploymentTotals;
  remaining: DeploymentTotals;
  cells: ReadonlyMap<string, Readonly<CellForces>>;
}

export class RuleViolation extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuleViolation";
  }
}

export const DEPLOYMENT_REQUIREMENTS: Readonly<DeploymentTotals> = {
  infantry: 12_000,
  scouts: 3,
  artillery: 2,
  flagBases: 2,
  pits: 3,
  flags: 1,
};

export const SECOND_PLAYER_DEPLOYMENT_TIME_MS = 180_000;

export function hexKey(q: number, r: number): string {
  return `${q},${r}`;
}

function emptyCell(): CellForces {
  return {
    infantry: 0,
    scouts: 0,
    artillery: 0,
    flagBase: false,
    hasFlag: false,
    pit: false,
  };
}

function emptyDeployment(): PlayerDeployment {
  return { cells: new Map(), ready: false };
}

function cloneCell(cell: CellForces): CellForces {
  return { ...cell };
}

function isCellEmpty(cell: CellForces): boolean {
  return cell.infantry === 0
    && cell.scouts === 0
    && cell.artillery === 0
    && !cell.flagBase
    && !cell.pit;
}

function totalsOf(deployment: PlayerDeployment): DeploymentTotals {
  const totals: DeploymentTotals = {
    infantry: 0,
    scouts: 0,
    artillery: 0,
    flagBases: 0,
    pits: 0,
    flags: 0,
  };

  for (const cell of deployment.cells.values()) {
    totals.infantry += cell.infantry;
    totals.scouts += cell.scouts;
    totals.artillery += cell.artillery;
    totals.flagBases += Number(cell.flagBase);
    totals.pits += Number(cell.pit);
    totals.flags += Number(cell.hasFlag);
  }

  return totals;
}

function remainingFrom(totals: DeploymentTotals): DeploymentTotals {
  return {
    infantry: DEPLOYMENT_REQUIREMENTS.infantry - totals.infantry,
    scouts: DEPLOYMENT_REQUIREMENTS.scouts - totals.scouts,
    artillery: DEPLOYMENT_REQUIREMENTS.artillery - totals.artillery,
    flagBases: DEPLOYMENT_REQUIREMENTS.flagBases - totals.flagBases,
    pits: DEPLOYMENT_REQUIREMENTS.pits - totals.pits,
    flags: DEPLOYMENT_REQUIREMENTS.flags - totals.flags,
  };
}

export class GameCore {
  readonly firstPlayer: PlayerId;
  phase: GamePhase = "deployment";
  deploymentDeadline?: number;
  winner?: PlayerId;
  finishReason?: "deployment-timeout";

  private readonly board: Map<string, HexTile>;
  private readonly deployments: Record<PlayerId, PlayerDeployment> = {
    crimson: emptyDeployment(),
    azure: emptyDeployment(),
  };

  constructor(tiles: readonly HexTile[], firstPlayer?: PlayerId) {
    this.board = new Map(tiles.map((tile) => [hexKey(tile.q, tile.r), tile]));
    this.firstPlayer = firstPlayer ?? (Math.random() < 0.5 ? "crimson" : "azure");
  }

  snapshot(player: PlayerId): DeploymentSnapshot {
    const deployment = this.deployments[player];
    const totals = totalsOf(deployment);
    const cells = new Map<string, Readonly<CellForces>>();
    for (const [key, cell] of deployment.cells) cells.set(key, cloneCell(cell));
    return {
      player,
      ready: deployment.ready,
      totals,
      remaining: remainingFrom(totals),
      cells,
    };
  }

  place(player: PlayerId, key: string, kind: DeploymentKind, amount = 1): void {
    this.assertCanEdit(player);
    const tile = this.requireDeploymentTile(player, key);
    const deployment = this.deployments[player];
    const current = deployment.cells.get(key) ?? emptyCell();
    const next = cloneCell(current);

    if (!Number.isInteger(amount) || amount <= 0) throw new RuleViolation("部署数量必须是正整数");

    switch (kind) {
      case "infantry":
        if (next.artillery > 0 || next.flagBase || next.pit) throw new RuleViolation("步兵不能与炮车、旗座或战坑同格");
        next.infantry += amount;
        if (next.infantry > 2_000) throw new RuleViolation("每个地块最多部署 2,000 名步兵");
        break;
      case "scout":
        if (next.flagBase || next.pit) throw new RuleViolation("探马不能与旗座或战坑同格");
        next.scouts += amount;
        break;
      case "artillery":
        if (next.infantry > 0 || next.flagBase || next.pit) throw new RuleViolation("炮车不能与步兵、旗座或战坑同格");
        next.artillery += amount;
        break;
      case "flagBase":
        if (!isCellEmpty(next)) throw new RuleViolation("旗座必须单独占据地块");
        if (amount !== 1) throw new RuleViolation("每次只能部署一个旗座");
        next.flagBase = true;
        break;
      case "pit":
        if (!isCellEmpty(next)) throw new RuleViolation("战坑必须单独占据地块");
        if (amount !== 1) throw new RuleViolation("每个地块最多部署一个战坑");
        next.pit = true;
        break;
      default:
        kind satisfies never;
    }

    const candidate = { ...deployment, cells: new Map(deployment.cells).set(key, next) };
    this.assertTotalsWithinLimit(totalsOf(candidate));
    deployment.cells.set(hexKey(tile.q, tile.r), next);
  }

  remove(player: PlayerId, key: string, kind: DeploymentKind, amount = 1): void {
    this.assertCanEdit(player);
    const deployment = this.deployments[player];
    const current = deployment.cells.get(key);
    if (!current) throw new RuleViolation("该地块没有可收回的部署");
    if (!Number.isInteger(amount) || amount <= 0) throw new RuleViolation("收回数量必须是正整数");
    const next = cloneCell(current);

    switch (kind) {
      case "infantry":
        if (amount > next.infantry) throw new RuleViolation("收回步兵人数超过当前部署");
        next.infantry -= amount;
        break;
      case "scout":
        if (amount > next.scouts) throw new RuleViolation("收回探马数量超过当前部署");
        next.scouts -= amount;
        break;
      case "artillery":
        if (amount > next.artillery) throw new RuleViolation("收回炮车数量超过当前部署");
        next.artillery -= amount;
        break;
      case "flagBase":
        if (!next.flagBase || amount !== 1) throw new RuleViolation("该地块没有旗座");
        next.flagBase = false;
        next.hasFlag = false;
        break;
      case "pit":
        if (!next.pit || amount !== 1) throw new RuleViolation("该地块没有战坑");
        next.pit = false;
        break;
      default:
        kind satisfies never;
    }

    if (isCellEmpty(next)) deployment.cells.delete(key);
    else deployment.cells.set(key, next);
  }

  selectFlag(player: PlayerId, key: string): void {
    this.assertCanEdit(player);
    const deployment = this.deployments[player];
    const target = deployment.cells.get(key);
    if (!target?.flagBase) throw new RuleViolation("军旗只能放在己方旗座上");
    for (const cell of deployment.cells.values()) cell.hasFlag = false;
    target.hasFlag = true;
  }

  validationErrors(player: PlayerId): string[] {
    const totals = totalsOf(this.deployments[player]);
    const errors: string[] = [];
    if (totals.infantry !== DEPLOYMENT_REQUIREMENTS.infantry) errors.push(`还需部署 ${DEPLOYMENT_REQUIREMENTS.infantry - totals.infantry} 名步兵`);
    if (totals.scouts !== DEPLOYMENT_REQUIREMENTS.scouts) errors.push(`还需部署 ${DEPLOYMENT_REQUIREMENTS.scouts - totals.scouts} 名探马`);
    if (totals.artillery !== DEPLOYMENT_REQUIREMENTS.artillery) errors.push(`还需部署 ${DEPLOYMENT_REQUIREMENTS.artillery - totals.artillery} 辆炮车`);
    if (totals.flagBases !== DEPLOYMENT_REQUIREMENTS.flagBases) errors.push(`还需部署 ${DEPLOYMENT_REQUIREMENTS.flagBases - totals.flagBases} 个旗座`);
    if (totals.pits !== DEPLOYMENT_REQUIREMENTS.pits) errors.push(`还需部署 ${DEPLOYMENT_REQUIREMENTS.pits - totals.pits} 个战坑`);
    if (totals.flags !== DEPLOYMENT_REQUIREMENTS.flags) errors.push("请选择一个旗座插入军旗");
    return errors;
  }

  ready(player: PlayerId, now = Date.now()): ReadyResult {
    if (this.phase !== "deployment") throw new RuleViolation("当前不在部署阶段");
    const deployment = this.deployments[player];
    if (deployment.ready) throw new RuleViolation("部署已经锁定");
    const errors = this.validationErrors(player);
    if (errors.length > 0) throw new RuleViolation(errors[0]);
    deployment.ready = true;

    const opponent = this.opponentOf(player);
    if (this.deployments[opponent].ready) {
      this.phase = "playing";
      this.deploymentDeadline = undefined;
      return { phase: this.phase };
    }

    this.deploymentDeadline = now + SECOND_PLAYER_DEPLOYMENT_TIME_MS;
    return { phase: this.phase, waitingFor: opponent, deadline: this.deploymentDeadline };
  }

  checkDeploymentTimeout(now = Date.now()): PlayerId | undefined {
    if (this.phase !== "deployment" || this.deploymentDeadline === undefined || now < this.deploymentDeadline) return undefined;
    const latePlayer = this.deployments.crimson.ready ? "azure" : "crimson";
    const errors = this.validationErrors(latePlayer);
    if (errors.length === 0) {
      this.deployments[latePlayer].ready = true;
      this.phase = "playing";
      this.deploymentDeadline = undefined;
      return undefined;
    }

    this.winner = this.opponentOf(latePlayer);
    this.finishReason = "deployment-timeout";
    this.phase = "finished";
    return this.winner;
  }

  private assertCanEdit(player: PlayerId): void {
    if (this.phase !== "deployment") throw new RuleViolation("当前不在部署阶段");
    if (this.deployments[player].ready) throw new RuleViolation("部署已锁定，不能继续修改");
  }

  private requireDeploymentTile(player: PlayerId, key: string): HexTile {
    const tile = this.board.get(key);
    if (!tile) throw new RuleViolation("目标地块不存在");
    if (tile.faction !== player) throw new RuleViolation("只能部署在己方初始区域");
    if (!tile.passable) throw new RuleViolation("不能部署在山地");
    return tile;
  }

  private assertTotalsWithinLimit(totals: DeploymentTotals): void {
    for (const key of Object.keys(DEPLOYMENT_REQUIREMENTS) as (keyof DeploymentTotals)[]) {
      if (totals[key] > DEPLOYMENT_REQUIREMENTS[key]) throw new RuleViolation("部署数量超过初始编制");
    }
  }

  private opponentOf(player: PlayerId): PlayerId {
    return player === "crimson" ? "azure" : "crimson";
  }
}
