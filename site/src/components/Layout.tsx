import { useEffect, useRef, useState, type ReactNode } from "react";
import { QuickSearch } from "./QuickSearch";
import { Icon } from "./Icon";
import { DOCS, GITHUB, type Page } from "../pages";
import { url } from "../base";

function Mark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--ink)" />
      <path d="M10.5 9v14h4.5a7 7 0 0 0 0-14z" fill="none" stroke="var(--accent-strong)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function DocsIllustration() {
  return (
    <svg className="docs-illustration" viewBox="0 0 108 46" aria-hidden="true">
      <path className="art-line" d="m19 9-12 14 12 14M31 34l9-24" />
      <path className="art-line art-draw" d="M47 23h41m-9-9 9 9-9 9" />
      <circle className="art-node" cx="48" cy="23" r="3" />
      <circle className="art-node" cx="89" cy="23" r="3" />
      <circle className="art-runner" cx="70" cy="23" r="2.5" />
    </svg>
  );
}

type Theme = "light" | "dark" | "system";

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("duet-theme");
      if (saved === "light" || saved === "dark") setTheme(saved);
    } catch {
      /* storage off: the system's theme */
    }
  }, []);
  const next: Record<Theme, Theme> = { system: "dark", dark: "light", light: "system" };
  const choose = () => {
    const value = next[theme];
    setTheme(value);
    if (value === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = value;
    try {
      if (value === "system") localStorage.removeItem("duet-theme");
      else localStorage.setItem("duet-theme", value);
    } catch {
      /* not remembered */
    }
  };
  return (
    <button
      type="button"
      className="nav-icon"
      onClick={choose}
      aria-label={`Theme: ${theme}. Switch to ${next[theme]}`}
      title={`Theme: ${theme === "system" ? "auto" : theme}`}
    >
      <Icon name={theme === "dark" ? "moon" : theme === "light" ? "sun" : "monitor"} />
    </button>
  );
}

function ParticleBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const root = document.documentElement;
    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pointer = { x: 0, y: 0, targetX: 0, targetY: 0, active: false };
    let particles: { x: number; y: number; vx: number; vy: number }[] = [];
    let width = 0;
    let height = 0;
    let accent = "";
    let reducedMotion = motionPreference.matches;
    let frame = 0;
    let lastFrame = 0;

    const updateAccent = () => {
      accent = getComputedStyle(root).getPropertyValue("--accent").trim() || "#00a884";
    };

    const draw = () => {
      context.clearRect(0, 0, width, height);
      context.strokeStyle = accent;
      context.fillStyle = accent;
      context.lineWidth = 1;

      const linkDistance = 150;
      const linkDistanceSquared = linkDistance * linkDistance;
      for (let i = 0; i < particles.length; i++) {
        const particle = particles[i];
        for (let j = i + 1; j < particles.length; j++) {
          const other = particles[j];
          const dx = particle.x - other.x;
          const dy = particle.y - other.y;
          const distanceSquared = dx * dx + dy * dy;
          if (distanceSquared > linkDistanceSquared) continue;
          context.globalAlpha = (1 - Math.sqrt(distanceSquared) / linkDistance) * 0.16;
          context.beginPath();
          context.moveTo(particle.x, particle.y);
          context.lineTo(other.x, other.y);
          context.stroke();
        }
      }

      for (const particle of particles) {
        context.globalAlpha = 0.35;
        context.beginPath();
        context.arc(particle.x, particle.y, 1.5, 0, Math.PI * 2);
        context.fill();
      }

      if (pointer.active) {
        for (const particle of particles) {
          const dx = particle.x - pointer.x;
          const dy = particle.y - pointer.y;
          const distance = Math.hypot(dx, dy);
          if (distance > 175) continue;
          context.globalAlpha = (1 - distance / 175) * 0.3;
          context.beginPath();
          context.moveTo(pointer.x, pointer.y);
          context.lineTo(particle.x, particle.y);
          context.stroke();
        }
        context.globalAlpha = 0.65;
        context.beginPath();
        context.arc(pointer.x, pointer.y, 2, 0, Math.PI * 2);
        context.fill();
      }

      context.globalAlpha = 1;
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

      const count = Math.min(96, Math.max(20, Math.round((width * height) / 18000)));
      const columns = Math.max(2, Math.round(Math.sqrt((count * width) / height)));
      const rows = Math.ceil(count / columns);
      const cellWidth = width / columns;
      const cellHeight = height / rows;
      particles = [];
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          particles.push({
            x: (column + 0.5 + (Math.random() - 0.5) * 0.25) * cellWidth,
            y: (row + 0.5 + (Math.random() - 0.5) * 0.25) * cellHeight,
            vx: (Math.random() - 0.5) * 7,
            vy: (Math.random() - 0.5) * 7,
          });
        }
      }
      draw();
    };

    const animate = (time: number) => {
      const delta = lastFrame ? Math.min((time - lastFrame) / 1000, 0.04) : 0;
      lastFrame = time;
      pointer.x += (pointer.targetX - pointer.x) * 0.18;
      pointer.y += (pointer.targetY - pointer.y) * 0.18;

      for (const particle of particles) {
        particle.x += particle.vx * delta;
        particle.y += particle.vy * delta;
        if (particle.x < 0 || particle.x > width) particle.vx *= -1;
        if (particle.y < 0 || particle.y > height) particle.vy *= -1;

        if (pointer.active) {
          const dx = particle.x - pointer.x;
          const dy = particle.y - pointer.y;
          const distance = Math.hypot(dx, dy);
          if (distance > 0 && distance < 150) {
            const force = (1 - distance / 150) * 55 * delta;
            particle.x += (dx / distance) * force;
            particle.y += (dy / distance) * force;
          }
        }
      }

      draw();
      if (!document.hidden && !reducedMotion) frame = requestAnimationFrame(animate);
      else frame = 0;
    };

    const followPointer = (event: PointerEvent) => {
      if (reducedMotion || event.pointerType === "touch") return;
      pointer.targetX = event.clientX;
      pointer.targetY = event.clientY;
      pointer.active = true;
    };
    const clearPointer = () => {
      pointer.active = false;
    };
    const updateMotionPreference = () => {
      reducedMotion = motionPreference.matches;
      if (reducedMotion) {
        pointer.active = false;
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        draw();
      } else if (!reducedMotion && !document.hidden && !frame) {
        lastFrame = 0;
        frame = requestAnimationFrame(animate);
      }
    };
    const updateVisibility = () => {
      if (document.hidden && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else if (!document.hidden && !reducedMotion && !frame) {
        lastFrame = 0;
        frame = requestAnimationFrame(animate);
      }
    };
    const observer = new MutationObserver(() => {
      updateAccent();
      draw();
    });

    updateAccent();
    resize();
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", followPointer, { passive: true });
    window.addEventListener("blur", clearPointer);
    document.documentElement.addEventListener("pointerleave", clearPointer);
    document.addEventListener("visibilitychange", updateVisibility);
    motionPreference.addEventListener("change", updateMotionPreference);
    if (!reducedMotion) frame = requestAnimationFrame(animate);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", followPointer);
      window.removeEventListener("blur", clearPointer);
      document.documentElement.removeEventListener("pointerleave", clearPointer);
      document.removeEventListener("visibilitychange", updateVisibility);
      motionPreference.removeEventListener("change", updateMotionPreference);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={canvasRef} className="particle-background" aria-hidden="true" />;
}

export function Layout({ page, children }: { page: Page; children: ReactNode }) {
  const inDocs = page.path.startsWith("/docs");
  return (
    <>
      <ParticleBackground />
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top">
        <div className="wrap">
          <a className="brand" href={url("/")} aria-label="Duet home">
            <Mark />
            Duet
          </a>
          <nav className="nav" aria-label="Site">
            <QuickSearch />
            <a href={url("/studio")} aria-current={page.path === "/studio" ? "page" : undefined}>
              Studio
            </a>
            <a href={url("/templates")} aria-current={page.path === "/templates" ? "page" : undefined}>
              Templates
            </a>
            <a href={url("/docs")} aria-current={inDocs ? "page" : undefined}>
              Docs
            </a>
            <a className="wide" href={url("/docs/reference")} aria-current={page.path === "/docs/reference" ? "page" : undefined}>
              Reference
            </a>
            <a className="nav-icon" href={GITHUB} aria-label="Duet on GitHub" title="GitHub">
              <Icon name="github" />
            </a>
            <ThemeToggle />
          </nav>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className="foot">
        <div className="wrap">
          <span>Duet is open source, under the MIT license. Made by Upskale Labs.</span>
          <nav aria-label="Footer">
            <a href={url("/docs")}>Docs</a>
            <a href={url("/studio")}>Studio</a>
            <a href={url("/templates")}>Templates</a>
            <a href={url("/docs/cli")}>CLI</a>
            <a href={url("/docs/editors")}>VS Code</a>
            <a href={GITHUB}>
              <Icon name="github" />
              GitHub
            </a>
            <a href="https://github.com/iamsinyagepr/foreman">Foreman</a>
          </nav>
        </div>
      </footer>
    </>
  );
}

/** The docs' sidebar and the previous and next pages. */
export function DocsShell({ page, children }: { page: Page; children: ReactNode }) {
  const groups = [...new Set(DOCS.map((d) => d.group))];
  const at = DOCS.findIndex((d) => d.path === page.path);
  const prev = DOCS[at - 1];
  const next = DOCS[at + 1];
  return (
    <div className="wrap docs">
      <nav className="side" aria-label="Docs">
        {groups.map((group) => (
          <div key={group}>
            <h2>{group}</h2>
            <ul>
              {DOCS.filter((d) => d.group === group).map((d) => (
                <li key={d.path}>
                  <a href={url(d.path)} aria-current={d.path === page.path ? "page" : undefined}>
                    {d.nav}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <article className="prose">
        <DocsIllustration />
        {children}
        <nav className="pager" aria-label="Previous and next">
          {prev && (
            <a href={url(prev.path)}>
              <small>Previous</small>
              {prev.nav}
            </a>
          )}
          {next && (
            <a className="next" href={url(next.path)}>
              <small>Next</small>
              {next.nav}
            </a>
          )}
        </nav>
      </article>
    </div>
  );
}
