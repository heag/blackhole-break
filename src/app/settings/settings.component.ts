import { Component, OnDestroy, OnInit, computed, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { invoke } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";

interface BreakConfig {
  workMinutes: number;
  breakMinutes: number;
  swallowSeconds: number;
}

const CONFIG_KEY = "blackhole-break.config";

const DEFAULT_CONFIG: BreakConfig = {
  workMinutes: 50,
  breakMinutes: 5,
  swallowSeconds: 90,
};

type Status = "idle" | "working" | "break";

@Component({
  selector: "app-settings",
  imports: [FormsModule],
  templateUrl: "./settings.component.html",
  styleUrl: "./settings.component.css",
})
export class SettingsComponent implements OnInit, OnDestroy {
  workMinutes = DEFAULT_CONFIG.workMinutes;
  breakMinutes = DEFAULT_CONFIG.breakMinutes;
  swallowSeconds = DEFAULT_CONFIG.swallowSeconds;

  readonly status = signal<Status>("idle");
  readonly now = signal(Date.now());

  private deadline = 0;
  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private unlistenBreakFinished: UnlistenFn | null = null;
  /** Whether a work session should restart once the current break ends. */
  private resumeAfterBreak = false;

  readonly remainingLabel = computed(() => {
    this.now();
    const ms = Math.max(0, this.deadline - Date.now());
    const total = Math.round(ms / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  });

  async ngOnInit(): Promise<void> {
    this.loadConfig();
    this.tickHandle = setInterval(() => this.tick(), 500);
    this.unlistenBreakFinished = await listen("break-finished", () => {
      if (this.resumeAfterBreak) {
        this.startWork();
      } else {
        this.status.set("idle");
      }
    });
  }

  ngOnDestroy(): void {
    if (this.tickHandle !== null) clearInterval(this.tickHandle);
    this.unlistenBreakFinished?.();
  }

  start(): void {
    this.saveConfig();
    this.startWork();
  }

  stop(): void {
    this.status.set("idle");
    this.resumeAfterBreak = false;
  }

  summonNow(): void {
    this.saveConfig();
    this.resumeAfterBreak = this.status() === "working";
    this.triggerBreak();
  }

  onConfigChange(): void {
    this.saveConfig();
  }

  private startWork(): void {
    this.status.set("working");
    this.resumeAfterBreak = true;
    this.deadline = Date.now() + this.clampedWorkMinutes() * 60_000;
    this.now.set(Date.now());
  }

  private tick(): void {
    this.now.set(Date.now());
    if (this.status() === "working" && Date.now() >= this.deadline) {
      this.triggerBreak();
    }
  }

  private triggerBreak(): void {
    this.status.set("break");
    invoke("show_overlay", {
      breakSeconds: Math.round(this.clamp(this.breakMinutes, 0.5, 120) * 60),
      swallowSeconds: Math.round(this.clamp(this.swallowSeconds, 5, 300)),
    }).catch((err) => {
      console.error("failed to open overlay", err);
      this.status.set("idle");
    });
  }

  private clampedWorkMinutes(): number {
    return this.clamp(this.workMinutes, 1, 480);
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, Number(value) || min));
  }

  private loadConfig(): void {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (!raw) return;
      const cfg = { ...DEFAULT_CONFIG, ...JSON.parse(raw) } as BreakConfig;
      this.workMinutes = cfg.workMinutes;
      this.breakMinutes = cfg.breakMinutes;
      this.swallowSeconds = cfg.swallowSeconds;
    } catch {
      // corrupted config, keep defaults
    }
  }

  private saveConfig(): void {
    const cfg: BreakConfig = {
      workMinutes: this.workMinutes,
      breakMinutes: this.breakMinutes,
      swallowSeconds: this.swallowSeconds,
    };
    localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
  }
}
