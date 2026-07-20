import {
  AfterViewInit,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  ViewChild,
  signal,
} from "@angular/core";
import { ActivatedRoute } from "@angular/router";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { FRAGMENT_SHADER, VERTEX_SHADER } from "./black-hole-shader";

const SETTLE_SECONDS = 2.5; // zoom-out from the engulfed screen to deep space
const COLLAPSE_SECONDS = 3; // final evaporation
const ESC_HOLD_MS = 3000;

type Phase = "grow" | "settle" | "hold" | "collapse";

@Component({
  selector: "app-overlay",
  templateUrl: "./overlay.component.html",
  styleUrl: "./overlay.component.css",
})
export class OverlayComponent implements AfterViewInit, OnDestroy {
  @ViewChild("canvas", { static: true })
  canvasRef!: ElementRef<HTMLCanvasElement>;

  readonly showUi = signal(false);
  readonly countdown = signal("");
  readonly escProgress = signal(0);

  private breakSeconds = 300;
  private swallowSeconds = 30;

  private gl: WebGL2RenderingContext | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private rafHandle = 0;
  private startMs = 0;
  private lastUiUpdateMs = 0;
  private closing = false;
  private escDownSince: number | null = null;
  private hasScreen = 0;
  /** Random phases so the hole wanders a different path every break. */
  private readonly wanderPhase = Array.from(
    { length: 4 },
    () => Math.random() * Math.PI * 2,
  );

  private readonly onKeyDown = (ev: KeyboardEvent) => {
    ev.preventDefault();
    if (ev.key === "Escape" && this.escDownSince === null) {
      this.escDownSince = performance.now();
    }
  };

  private readonly onKeyUp = (ev: KeyboardEvent) => {
    if (ev.key === "Escape") {
      this.escDownSince = null;
      this.zone.run(() => this.escProgress.set(0));
    }
  };

  private readonly onResize = () => this.resizeCanvas();

  constructor(
    private readonly route: ActivatedRoute,
    private readonly zone: NgZone,
  ) {}

  ngAfterViewInit(): void {
    const params = this.route.snapshot.queryParamMap;
    this.breakSeconds = this.readParam(params.get("break"), 300, 10, 7200);
    this.swallowSeconds = this.readParam(params.get("swallow"), 90, 5, 300);

    window.addEventListener("keydown", this.onKeyDown, true);
    window.addEventListener("keyup", this.onKeyUp, true);
    window.addEventListener("resize", this.onResize);
    window.addEventListener("contextmenu", (e) => e.preventDefault());

    this.zone.runOutsideAngular(() => {
      if (!this.initGl()) {
        // No WebGL2: don't trap the user behind a broken overlay.
        this.finish();
        return;
      }
      this.loadScreenTexture();
      this.startMs = performance.now();
      this.rafHandle = requestAnimationFrame(this.frame);
    });
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.rafHandle);
    window.removeEventListener("keydown", this.onKeyDown, true);
    window.removeEventListener("keyup", this.onKeyUp, true);
    window.removeEventListener("resize", this.onResize);
  }

  private readParam(
    raw: string | null,
    fallback: number,
    min: number,
    max: number,
  ): number {
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  private initGl(): boolean {
    const canvas = this.canvasRef.nativeElement;
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
    });
    if (!gl) return false;
    this.gl = gl;

    const compile = (type: number, src: string): WebGLShader | null => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        console.error(gl.getShaderInfoLog(shader));
        return null;
      }
      return shader;
    };

    const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) return false;

    const program = gl.createProgram();
    if (!program) return false;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error(gl.getProgramInfoLog(program));
      return false;
    }
    gl.useProgram(program);

    for (const name of [
      "u_res",
      "u_time",
      "u_radius",
      "u_dark",
      "u_fade",
      "u_center",
      "u_hasScreen",
      "u_screen",
    ]) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }
    gl.uniform1i(this.uniforms["u_screen"], 0);

    gl.disable(gl.BLEND);
    this.resizeCanvas();
    return true;
  }

  /** Uploads the pre-overlay desktop screenshot for the lensing effect. */
  private async loadScreenTexture(): Promise<void> {
    try {
      const dataUrl = await invoke<string | null>("get_screen_image");
      const gl = this.gl;
      if (!dataUrl || !gl) return;

      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("screenshot decode failed"));
        img.src = dataUrl;
      });

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.hasScreen = 1;
    } catch {
      // No capture (permission denied / other platform): the black hole
      // still renders, just without lensed screen content.
    }
  }

  private resizeCanvas(): void {
    const canvas = this.canvasRef.nativeElement;
    const w = window.innerWidth;
    const h = window.innerHeight;
    // The shader is heavy on big retina screens; cap the pixel count.
    let scale = Math.min(window.devicePixelRatio || 1, 2);
    const maxPixels = 3_200_000;
    if (w * h * scale * scale > maxPixels) {
      scale = Math.sqrt(maxPixels / (w * h));
    }
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    this.gl?.viewport(0, 0, canvas.width, canvas.height);
  }

  private readonly frame = (nowMs: number) => {
    const gl = this.gl;
    if (!gl || this.closing) return;

    // Holding Esc fast-forwards the timeline to the collapse phase.
    if (this.escDownSince !== null) {
      const held = nowMs - this.escDownSince;
      const progress = Math.min(1, held / ESC_HOLD_MS);
      this.updateUi(() => this.escProgress.set(progress), nowMs, 100);
      if (held >= ESC_HOLD_MS) {
        const collapseStart =
          this.swallowSeconds + SETTLE_SECONDS + this.breakSeconds;
        const t = (nowMs - this.startMs) / 1000;
        if (t < collapseStart) this.startMs = nowMs - collapseStart * 1000;
        this.escDownSince = null;
        this.zone.run(() => this.escProgress.set(0));
      }
    }

    const t = (nowMs - this.startMs) / 1000;
    const S = this.swallowSeconds;
    const B = this.breakSeconds;
    const total = S + SETTLE_SECONDS + B + COLLAPSE_SECONDS;

    const w = gl.canvas.width;
    const h = gl.canvas.height;
    const diag = Math.hypot(w, h);
    const rBig = 0.62 * diag; // fully covers the screen, disk included
    const rHold = 0.13 * Math.min(w, h);
    const rStart = 0.004 * diag;

    let phase: Phase;
    let radius: number;
    let dark: number;
    let fade = 1;

    if (t < S) {
      phase = "grow";
      const u = t / S;
      // Slow feeding growth that accelerates into the final engulfment,
      // with a subtle organic pulse as it swallows matter.
      radius = rStart + (rBig - rStart) * Math.pow(u, 3.4);
      radius *= 1 + 0.025 * Math.sin(1.3 * t) * (1 - u);
      dark = this.smoothstep(0.85, 0.95, u);
    } else if (t < S + SETTLE_SECONDS) {
      phase = "settle";
      const u = (t - S) / SETTLE_SECONDS;
      radius = rBig + (rHold - rBig) * this.easeInOut(u);
      dark = 1;
    } else if (t < S + SETTLE_SECONDS + B) {
      phase = "hold";
      radius = rHold * (1 + 0.012 * Math.sin(0.4 * t));
      dark = 1;
    } else if (t < total) {
      phase = "collapse";
      const u = (t - S - SETTLE_SECONDS - B) / COLLAPSE_SECONDS;
      radius = rHold * (1 - u * u * u);
      dark = 1;
      fade = 1 - this.easeInOut(u);
    } else {
      this.finish();
      return;
    }

    // The hole roams across the whole screen while it is small, gliding
    // back to the center for the final engulfment.
    let wander = 0;
    if (phase === "grow") wander = 1 - this.smoothstep(0.6, 0.95, t / S);
    const ampX = 0.38 * w * wander;
    const ampY = 0.34 * h * wander;
    const [p1, p2, p3, p4] = this.wanderPhase;
    const cx =
      w / 2 +
      ampX * (0.6 * Math.sin(0.19 * t + p1) + 0.4 * Math.sin(0.073 * t + p2));
    const cy =
      h / 2 +
      ampY * (0.6 * Math.sin(0.15 * t + p3) + 0.4 * Math.sin(0.094 * t + p4));

    gl.uniform2f(this.uniforms["u_res"]!, w, h);
    gl.uniform1f(this.uniforms["u_time"]!, t);
    gl.uniform1f(this.uniforms["u_radius"]!, radius);
    gl.uniform1f(this.uniforms["u_dark"]!, dark);
    gl.uniform1f(this.uniforms["u_fade"]!, fade);
    gl.uniform2f(this.uniforms["u_center"]!, cx, cy);
    gl.uniform1f(this.uniforms["u_hasScreen"]!, this.hasScreen);

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    this.updateUi(
      () => {
        const inHold = phase === "hold" || phase === "settle";
        this.showUi.set(inHold);
        if (inHold) {
          const remaining = Math.max(0, Math.ceil(S + SETTLE_SECONDS + B - t));
          const m = Math.floor(remaining / 60);
          const s = remaining % 60;
          this.countdown.set(`${m}:${s.toString().padStart(2, "0")}`);
        }
      },
      nowMs,
      250,
    );

    this.rafHandle = requestAnimationFrame(this.frame);
  };

  /** Runs UI signal updates inside the Angular zone, throttled. */
  private updateUi(fn: () => void, nowMs: number, intervalMs: number): void {
    if (nowMs - this.lastUiUpdateMs < intervalMs) return;
    this.lastUiUpdateMs = nowMs;
    this.zone.run(fn);
  }

  private finish(): void {
    if (this.closing) return;
    this.closing = true;
    this.zone.run(async () => {
      try {
        await emit("break-finished");
      } finally {
        await invoke("close_overlay").catch(() => window.close());
      }
    });
  }

  private smoothstep(a: number, b: number, x: number): number {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  }

  private easeInOut(u: number): number {
    return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  }
}
