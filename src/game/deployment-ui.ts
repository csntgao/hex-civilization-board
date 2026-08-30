import { FACTION_INFO, type HexTile } from "../board";
import {
  GameCore,
  RuleViolation,
  hexKey,
  type DeploymentKind,
  type PlayerId,
} from "./core";

type DeploymentTool = DeploymentKind | "flag";

const TOOL_HINTS: Record<DeploymentTool, string> = {
  infantry: "点击己方平原或草地放置步兵",
  scout: "探马可与步兵或炮车同格",
  artillery: "炮车可两辆同格，但不能与步兵同格",
  flagBase: "旗座必须单独占据地块",
  pit: "战坑必须单独占据地块",
  flag: "点击己方一个旗座插入军旗",
};

export class DeploymentController {
  currentPlayer: PlayerId;
  selectedKey?: string;

  private tool: DeploymentTool = "infantry";
  private readonly panel = requiredElement<HTMLElement>("deployment-panel");
  private readonly summary = requiredElement<HTMLElement>("deployment-summary");
  private readonly status = requiredElement<HTMLElement>("deployment-status");
  private readonly timer = requiredElement<HTMLElement>("deployment-timer");
  private readonly infantryInput = requiredElement<HTMLInputElement>("infantry-input");
  private readonly infantryWrap = requiredElement<HTMLElement>("infantry-input-wrap");
  private readonly removeButton = requiredElement<HTMLButtonElement>("remove-deployment");
  private readonly readyButton = requiredElement<HTMLButtonElement>("ready-deployment");
  private readonly phaseLabel = requiredElement<HTMLElement>("phase-label");
  private readonly firstPlayerLabel = requiredElement<HTMLElement>("first-player-label");

  constructor(
    readonly game: GameCore,
    private readonly onChange: () => void,
  ) {
    this.currentPlayer = game.firstPlayer;
    this.firstPlayerLabel.textContent = `${FACTION_INFO[game.firstPlayer].name}先手 · 双方秘密部署`;
    this.bindEvents();
    this.render();
    window.setInterval(() => this.tick(), 250);
  }

  handleTile(tile: HexTile): void {
    if (this.game.phase !== "deployment") return;
    this.selectedKey = hexKey(tile.q, tile.r);
    try {
      if (this.tool === "flag") {
        this.game.selectFlag(this.currentPlayer, this.selectedKey);
      } else {
        const amount = this.tool === "infantry" ? Number(this.infantryInput.value) : 1;
        this.game.place(this.currentPlayer, this.selectedKey, this.tool, amount);
      }
      this.setStatus("部署成功", "success");
    } catch (error) {
      this.showError(error);
    }
    this.update();
  }

  private bindEvents(): void {
    this.panel.querySelectorAll<HTMLButtonElement>("[data-player]").forEach((button) => {
      button.addEventListener("click", () => {
        const player = button.dataset.player as PlayerId;
        if (this.game.snapshot(player).ready) {
          this.setStatus("该阵营部署已锁定", "error");
          return;
        }
        this.currentPlayer = player;
        this.selectedKey = undefined;
        this.update();
      });
    });

    this.panel.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((button) => {
      button.addEventListener("click", () => {
        this.tool = button.dataset.tool as DeploymentTool;
        this.panel.querySelectorAll("[data-tool]").forEach((item) => item.classList.remove("is-active"));
        button.classList.add("is-active");
        this.setStatus(TOOL_HINTS[this.tool]);
        this.render();
      });
    });

    this.removeButton.addEventListener("click", () => this.removeSelectedCell());
    this.readyButton.addEventListener("click", () => this.confirmReady());
  }

  private removeSelectedCell(): void {
    if (!this.selectedKey) return;
    const cell = this.game.snapshot(this.currentPlayer).cells.get(this.selectedKey);
    if (!cell) return;
    try {
      if (cell.infantry > 0) this.game.remove(this.currentPlayer, this.selectedKey, "infantry", cell.infantry);
      if (cell.scouts > 0) this.game.remove(this.currentPlayer, this.selectedKey, "scout", cell.scouts);
      if (cell.artillery > 0) this.game.remove(this.currentPlayer, this.selectedKey, "artillery", cell.artillery);
      if (cell.flagBase) this.game.remove(this.currentPlayer, this.selectedKey, "flagBase");
      if (cell.pit) this.game.remove(this.currentPlayer, this.selectedKey, "pit");
      this.setStatus("已撤回该地块的部署", "success");
      this.selectedKey = undefined;
    } catch (error) {
      this.showError(error);
    }
    this.update();
  }

  private confirmReady(): void {
    const errors = this.game.validationErrors(this.currentPlayer);
    if (errors.length > 0) {
      this.setStatus(errors[0], "error");
      return;
    }
    if (!window.confirm("确认后部署将永久锁定，是否准备完成？")) return;

    try {
      const result = this.game.ready(this.currentPlayer);
      if (result.waitingFor) {
        this.currentPlayer = result.waitingFor;
        this.setStatus("另一方已锁定部署，请在三分钟内完成", "success");
      } else {
        this.setStatus("双方部署完成，战斗即将开始", "success");
      }
    } catch (error) {
      this.showError(error);
    }
    this.selectedKey = undefined;
    this.update();
  }

  private tick(): void {
    const deadline = this.game.deploymentDeadline;
    if (deadline === undefined || this.game.phase !== "deployment") return;
    const remaining = Math.max(0, deadline - Date.now());
    this.timer.textContent = `剩余 ${formatTime(remaining)}`;
    if (remaining === 0) {
      this.game.checkDeploymentTimeout();
      this.update();
    }
  }

  private update(): void {
    this.render();
    this.onChange();
  }

  private render(): void {
    const snapshot = this.game.snapshot(this.currentPlayer);
    const remaining = snapshot.remaining;
    this.summary.innerHTML = [
      ["步兵", remaining.infantry.toLocaleString("zh-CN")],
      ["探马", remaining.scouts],
      ["炮车", remaining.artillery],
      ["旗座", remaining.flagBases],
      ["战坑", remaining.pits],
      ["军旗", remaining.flags],
    ].map(([label, value]) => `<span><small>${label}</small><strong>${value}</strong></span>`).join("");

    this.panel.dataset.player = this.currentPlayer;
    this.panel.querySelectorAll<HTMLButtonElement>("[data-player]").forEach((button) => {
      const player = button.dataset.player as PlayerId;
      button.classList.toggle("is-active", player === this.currentPlayer);
      button.classList.toggle("is-locked", this.game.snapshot(player).ready);
    });

    this.infantryWrap.hidden = this.tool !== "infantry";
    const selectedCell = this.selectedKey ? snapshot.cells.get(this.selectedKey) : undefined;
    this.removeButton.disabled = snapshot.ready || !selectedCell;
    this.readyButton.disabled = snapshot.ready || this.game.phase !== "deployment";

    if (this.game.phase === "playing") {
      this.phaseLabel.textContent = "部署完成 · 战斗阶段待接入";
      this.panel.classList.add("is-complete");
      this.timer.textContent = "双方已就绪";
    } else if (this.game.phase === "finished") {
      this.phaseLabel.textContent = "游戏结束";
      this.panel.classList.add("is-complete");
      this.timer.textContent = `${FACTION_INFO[this.game.winner!].name}获胜`;
    } else if (this.game.deploymentDeadline === undefined) {
      this.timer.textContent = "等待首方完成";
    }
  }

  private setStatus(message: string, type: "normal" | "success" | "error" = "normal"): void {
    this.status.textContent = message;
    this.status.dataset.type = type;
  }

  private showError(error: unknown): void {
    this.setStatus(error instanceof RuleViolation ? error.message : "操作失败", "error");
  }
}

function requiredElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`找不到界面元素 #${id}`);
  return element as T;
}

function formatTime(milliseconds: number): string {
  const seconds = Math.ceil(milliseconds / 1_000);
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}
